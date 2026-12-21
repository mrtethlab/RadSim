/* ============================================================================
   MR SEQUENCES — from the numbers on the parameter cards to what each tissue gives back.

   A protocol p is what the console edits:
     type    'se' | 'tse' | 'haste' | 'gre' | 'mprage' | 'vibe' | 'trufi' | 'epi' | 'tof'
     tr te ti (ms)  fa (deg)  refFa (deg, refocusing)  etl (turbo factor)  nex (averages)
     base (read matrix)  phRes  phFov  phOS (fractions)  fov (read, mm)  thk gap (mm, fraction)
     slices  bw (Hz/pixel)  pat (acceleration)  pf (partial Fourier)  conc (concatenations)
     fatsat  'none' | 'fs' | 'spair' | 'stir' | 'we'      b  [s/mm2]  dirs   (diffusion)
     slabs / partitions for a 3D: `slices` of `thk`, sliceOS its oversampling
   derive(p, b0) works out everything the scanner would: matrix, echo spacing, shots, the time.
   signalTable(p, b0, codes, ...) is the physics: one row a voxel code.

   THE TWO CLOCKS. TR sets how much magnetisation has recovered before the next pulse (T1
   contrast, short TR); TE how much has decayed before it is read (T2 contrast, long TE).
   A FAST SPIN ECHO reads many lines of k-space from one excitation, each at its own echo time:
   the line at the centre of k-space sets the contrast (the effective TE), the rest set the blur.
   So the table is not one number a tissue but its amplitude on a few T2 nodes, and the image is
   put together in k-space, line by line, at each line's own echo time (core/mrRecon.js).
   ============================================================================ */
import { TISSUES, FAT, relaxation, fieldIndex, fatShiftHz } from './mrTissue.js';

const DEG = Math.PI / 180;
export const SPIN_ECHO = new Set(['se', 'tse', 'haste']);
export const THREE_D = new Set(['mprage', 'vibe', 'tof']);

// what the hardware needs round a readout, ms: the pulses, their slice gradients and the crushers
const T_EXC = 2.6, T_REF = 2.6, T_CRUSH = 2.0, T_RAMP = 0.35, T_SPOIL = 1.4, T_FATSAT = 12, T_SAT = 8, T_INV = 12;
export const REF_LINES = 24;            // the fully sampled centre a parallel acquisition calibrates on
const EVEN = (v) => 2 * Math.round(v / 2);

export function derive(p, b0 = 3) {
  const read = 1000 / p.bw;                                              // one line's readout, ms
  const nx = p.base, nyFov = Math.max(16, EVEN(p.base * (p.phFov ?? 1) * (p.phRes ?? 1)));
  const ny = EVEN(nyFov * (1 + (p.phOS || 0)));                          // lines over the oversampled field
  const pf = p.pf || 1, pat = p.pat || 1;
  const kept = Math.ceil(ny * pf);
  const lines = pat > 1 ? Math.ceil((kept - REF_LINES) / pat) + REF_LINES : kept;
  const d3 = THREE_D.has(p.type);
  const parts = d3 ? Math.ceil(p.slices * (1 + (p.sliceOS || 0)) * (p.slicePF || 1)) : 1;
  const conc = p.conc || 1, nex = p.nex || 1;
  const fatT = p.fatsat === 'fs' || p.fatsat === 'spair' ? T_FATSAT : 0;
  const sats = (p.sats || 0) * T_SAT;
  const o = { read, nx, ny, nyFov, lines, parts, d3, pf, pat, conc, nex,
    pxRead: p.fov / nx, pxPhase: p.fov * (p.phFov ?? 1) / nyFov, thk: p.thk,
    fovPhase: p.fov * (p.phFov ?? 1), shots: lines, esp: 0, etd: 0, teEff: p.te, dummies: 0 };
  o.voxel = o.pxRead * o.pxPhase * o.thk;
  let ta = 0;                                                             // ms
  if (p.type === 'tse' || p.type === 'haste') {
    // echo spacing: a refocusing pulse, its crushers, and the readout between the ramps
    o.esp = read + T_REF + T_CRUSH + (p.type === 'haste' ? 0.2 : 2 * T_RAMP + 1.2);
    o.etl = p.type === 'haste' ? lines : Math.max(1, Math.min(p.etl, lines));
    o.effEcho = Math.max(1, Math.min(o.etl, Math.round(p.te / o.esp)));
    o.teEff = o.effEcho * o.esp;
    o.etd = o.etl * o.esp;
    // the centre of k-space can be the first echo at the earliest (a single shot has half of it to read first), the last at the latest
    o.teMin = p.type === 'haste' ? Math.max(1, Math.round((pf - 0.5) * ny / pat)) * o.esp : o.esp; o.teMax = o.etl * o.esp;
    o.shots = Math.ceil(lines / o.etl);
    o.tSlice = T_EXC + o.etd + T_SPOIL + fatT + sats;
    o.dummies = p.type === 'haste' ? 0 : 1;
    if (p.ti) {
      // an inversion's wait is filled with the other slices: a block of inversions, then a block
      // of readouts, as many slices as fit in TI, and as many such pairs as fit in TR
      const one = o.tSlice + T_INV, need = Math.ceil(p.slices / conc), fit = Math.max(1, Math.floor(p.ti / one));
      const block = (n) => p.ti + n * one;
      o.maxSlices = fit * Math.floor(p.tr / block(fit)) || Math.max(1, Math.floor((p.tr - p.ti) / one));
      o.trIR = need <= fit ? block(need) : block(fit) * Math.ceil(need / fit);
    } else o.maxSlices = Math.max(p.type === 'haste' ? 999 : 1, Math.floor(p.tr / o.tSlice));
    o.trMin = p.ti ? o.trIR : o.tSlice * Math.ceil(p.slices / conc);
    ta = p.type === 'haste' ? p.tr * p.slices * nex : p.tr * (o.shots * nex + o.dummies) * conc;
  } else if (p.type === 'se') {
    o.teMin = read + T_REF + T_EXC / 2 + T_CRUSH + 2 * T_RAMP;
    o.tSlice = T_EXC / 2 + p.te + read / 2 + T_SPOIL + fatT + sats;
    o.maxSlices = Math.max(1, Math.floor(p.tr / o.tSlice));
    o.trMin = o.tSlice * Math.ceil(p.slices / conc); o.etl = 1;
    ta = p.tr * (lines * nex + 2) * conc;
  } else if (p.type === 'gre') {
    // a wide bandwidth's echo is read off centre, with a short pulse: how in and opposed phase fit
    o.teMin = p.bw > 600 ? 0.55 + read * 0.25 + T_RAMP : 0.9 + read / 2 + T_RAMP; o.etl = 1;
    o.tSlice = 1.0 + p.te + read / 2 + T_SPOIL + fatT + sats;
    o.maxSlices = Math.max(1, Math.floor(p.tr / o.tSlice));
    o.trMin = o.tSlice * Math.ceil(p.slices / conc);
    // a short-TR 2D gradient echo takes its slices one after another
    ta = (p.sequential ? p.tr * lines * nex * p.slices : p.tr * (lines * nex + 2) * conc);
  } else if (p.type === 'trufi') {
    o.teMin = 0.6 + read / 2; o.etl = 1; o.tSlice = p.tr; o.maxSlices = 999; o.trMin = 2 * (0.7 + read / 2 + T_RAMP);
    ta = p.slices * (p.tr * lines * nex + 60);
  } else if (p.type === 'mprage') {
    // one inversion a line: the whole partition direction is read behind each inversion
    o.esp = p.te * 2 + 1.2 + read * 0.15; o.etl = parts; o.etd = parts * o.esp; o.teMin = 0.8 + read * 0.36 + T_RAMP;
    o.trMin = p.ti + o.etd / 2 + 20; o.maxSlices = 999; o.tiMin = o.etd / 2 + 15;
    ta = p.tr * (lines * nex + 1);
  } else if (p.type === 'vibe' || p.type === 'tof') {
    o.teMin = 0.65 + read * 0.25 + T_RAMP; o.trMin = p.te + read / 2 + 1.1; o.etl = 1; o.maxSlices = 999;
    const groups = p.type === 'vibe' && fatT ? 1 + T_FATSAT / (p.tr * 40) : 1;       // one fat pulse to 40 lines
    ta = p.tr * lines * parts * nex * groups * (p.nslabs || 1);
  } else if (p.type === 'epi') {
    // the whole slice after one excitation: the readout gradient swings back and forth
    o.esp = read + 2 * 0.13; o.etl = Math.ceil(kept / pat); o.etd = o.etl * o.esp; o.shots = 1;
    o.bwPhase = 1000 / (o.esp / pat * ny);                                            // Hz a pixel, phase
    o.teMin = 48 + (pf - 0.5) * ny * o.esp / pat;                                     // the diffusion lobes and the early half
    o.tSlice = T_EXC + p.te + o.etd / 2 + T_FATSAT + 6;
    o.maxSlices = Math.max(1, Math.floor(p.tr / o.tSlice)); o.trMin = o.tSlice * p.slices;
    const vols = (p.b || [0]).reduce((n, b) => n + (b > 0 ? (p.dirs || 3) : 1) * nex, 0);
    o.volumes = vols; ta = p.tr * (vols + (pat > 1 ? 2 : 1));
  }
  o.taMs = ta;
  // ---- deposited power. Each pulse heats with the square of its flip angle and of the field
  const perTR = (f, n) => (f / 180) ** 2 * n, slicesTR = d3 ? 1 : Math.ceil(p.slices / conc);
  let e = 0, span = p.tr;                                                              // (FA/180)^2 a TR, over span ms
  if (p.type === 'tse') e = (perTR(90, 1) + perTR(p.refFa || 150, o.etl) + (p.ti ? 1.6 : 0)) * slicesTR;
  else if (p.type === 'haste') e = perTR(90, 1) + perTR(p.refFa || 150, o.etl);
  else if (p.type === 'se') e = (perTR(90, 1) + 1) * slicesTR;
  else if (p.type === 'mprage') e = 1.6 + perTR(p.fa, parts);
  else if (p.type === 'epi') e = (perTR(90, 1) + 1) * slicesTR;
  else e = perTR(p.fa, 1) * (p.type === 'gre' && !p.sequential ? slicesTR : 1) * (p.type === 'trufi' ? 1.6 : 1);
  if (fatT) e += perTR(110, 1) * (d3 ? p.tr / (p.tr * 40) : slicesTR);
  o.rfRate = e / (span / 1000);
  o.pns = pnsPercent(p, o);
  return o;
}

/* SAR, W/kg, against the IEC 60601-2-33 operating modes. Doubling the field quadruples it, and so
   does doubling a flip angle: a 3 T fast spin echo with full 180s is what runs into the limit.
   The coefficient is set so that a 3 T brain T2 (25 slices, a train of 16 at 180 degrees, TR 5 s)
   sits just under the head limit, as it does on a scanner. region: 'head' | 'body' | 'limb'. */
export const SAR_LIMIT = { head: { normal: 3.2, first: 3.2, what: 'Head' }, body: { normal: 2, first: 4, what: 'Whole body' },
  limb: { normal: 10, first: 20, what: 'Local (limb)' } };
export function sarOf(p, b0, region = 'head', weightKg = 75, d = derive(p, b0)) {
  const k = { head: 0.034, body: 0.026 * (75 / Math.max(30, weightKg)) ** 0.35, limb: 0.06 }[region];
  const sar = k * (b0 / 3) ** 2 * d.rfRate, lim = SAR_LIMIT[region];
  return { sar, pct: 100 * sar / lim.normal, mode: sar <= lim.normal ? 'normal' : sar <= lim.first ? 'first' : 'over', limit: lim };
}

/* PERIPHERAL NERVE STIMULATION: a gradient that swings fast enough induces a current that twitches
   a nerve. The switch of a readout over its ramp, dB/dt at a trunk radius, against the IEC
   threshold 20 (1 + 0.36/t) T/s, t in ms. 80 % is the normal mode's ceiling. */
export function pnsPercent(p, d) {
  const G = p.bw * p.base / (42.577e6 * p.fov / 1000);                                 // T/m the readout needs
  const swing = p.type === 'epi' || p.type === 'trufi' ? 2 * G : G, t = p.type === 'epi' ? 0.3 : p.type === 'trufi' ? 0.45 : 0.5;
  return Math.min(140, 100 * (swing * 0.25 / (t / 1000)) / (20 * (1 + 0.36 / t)));
}

/* WHAT THE CONSOLE REFUSES, and what it offers instead. A scanner will not start a protocol its
   hardware or the safety limits cannot run: it opens a list of the changes that would make it fit.
   Returns [{ id, block, title, text, fixes: [{ label, set }] }]; block: it cannot be measured as is. */
export function conflicts(p, b0, region = 'head', weightKg = 75, { hold = 22 } = {}) {
  const d = derive(p, b0), out = [], r5 = (v) => Math.ceil(v / 10) * 10, need = Math.ceil(p.slices / d.conc);
  const same = (t) => { const e = derive({ ...p, ...t }, b0); return Math.ceil((t.slices ?? p.slices) / (t.conc ?? d.conc)) <= e.maxSlices; };
  const train = p.type === 'tse' || p.type === 'haste', te = train ? Math.ceil(d.teMin * 10) / 10 : Math.ceil(d.teMin * 100) / 100;       // (an echo train's TE is to the nearest echo)
  if (train && p.te > d.teMax + d.esp / 2) { const n = Math.ceil(p.te / d.esp), long = Math.floor(d.teMax * 10) / 10;
    out.push({ id: 'te', block: true, title: 'TE too long', text: `The train of ${d.etl} echoes ends at ${long} ms`, fixes: [{ label: `TE ${long} ms`, set: { te: long } }, ...(p.type === 'tse' && n <= 60 ? [{ label: `Turbo factor ${n}`, set: { etl: n } }] : [])] }); }
  if (d.teMin && p.te < d.teMin - (train ? 0.45 * d.esp : 0.005)) out.push({ id: 'te', block: true, title: 'TE too short', text: `Shortest TE at ${p.bw} Hz/Px is ${te.toFixed(2)} ms`,
    fixes: [{ label: `TE ${te.toFixed(2)} ms`, set: { te } }, ...(p.type !== 'epi' ? [{ label: `Bandwidth ${Math.min(2000, p.bw * 2)} Hz/Px`, set: { bw: Math.min(2000, p.bw * 2) } }] : [])] });
  if (d.tiMin && p.ti < d.tiMin) out.push({ id: 'ti', block: true, title: 'TI too short', text: `The partitions read behind each inversion need ${r5(d.tiMin)} ms`,
    fixes: [{ label: `TI ${r5(d.tiMin)} ms`, set: { ti: r5(d.tiMin) } }] });
  if (d.d3 || p.type === 'trufi') {
    if (d.trMin && p.tr < d.trMin - 0.01) { const tr = d.trMin > 50 ? r5(d.trMin) : Math.ceil(d.trMin * 100) / 100;
      out.push({ id: 'tr', block: true, title: 'TR too short', text: `Shortest TR for this readout is ${tr} ms`, fixes: [{ label: `TR ${tr} ms`, set: { tr } }] }); }
  } else if (!p.sequential && need > d.maxSlices) {
    const fixes = [], tr = r5(d.trMin);
    if (same({ tr })) fixes.push({ label: `TR ${tr} ms`, set: { tr } });
    if (p.type !== 'epi') for (let c = d.conc + 1; c <= 8; c++) if (same({ conc: c })) { fixes.push({ label: `Concatenations ${c}`, set: { conc: c } }); break; }
    fixes.push({ label: `Slices ${d.maxSlices * d.conc}`, set: { slices: d.maxSlices * d.conc } });
    out.push({ id: 'slices', block: true, title: 'Slices do not fit in TR', text: `TR ${p.tr} ms has room for ${d.maxSlices * d.conc} of ${p.slices} slices`, fixes });
  }
  if (d.pns > 100) out.push({ id: 'pns', block: true, title: 'Stimulation limit', text: `Predicted ${Math.round(d.pns)} % of the nerve stimulation threshold`,
    fixes: [{ label: `Bandwidth ${Math.floor(p.bw * 95 / d.pns / 10) * 10} Hz/Px`, set: { bw: Math.floor(p.bw * 95 / d.pns / 10) * 10 } }] });
  const s = sarOf(p, b0, region, weightKg, d);
  if (s.mode === 'over' || (s.mode === 'first' && !p.firstLevel)) {
    const lim = s.mode === 'over' ? s.limit.first : s.limit.normal, k = lim / s.sar, fixes = [];
    if (SPIN_ECHO.has(p.type) && p.refFa) { let f = p.refFa; while (f > 60 && sarOf({ ...p, refFa: f }, b0, region, weightKg).sar > lim) f -= 5; if (f > 60) fixes.push({ label: `Flip angle ${f}°`, set: { refFa: f } }); }
    else if (p.fa > 10) fixes.push({ label: `Flip angle ${Math.floor(p.fa * Math.sqrt(k))}°`, set: { fa: Math.floor(p.fa * Math.sqrt(k)) } });
    fixes.push({ label: `TR ${r5(p.tr / k)} ms`, set: { tr: r5(p.tr / k) } });
    if (s.mode === 'first') fixes.push({ label: 'First level mode', set: { firstLevel: 1 } });
    out.push({ id: 'sar', block: true, title: 'SAR limit', text: `Predicted ${s.sar.toFixed(1)} W/kg, ${s.limit.what.toLowerCase()} limit ${lim.toFixed(1)} W/kg`, fixes });
  }
  if (p.resp === 'hold') {
    const per = d.taMs / 1000 / d.conc / (p.holds || 1);
    if (per > hold) { const fixes = [];
      if ((p.pat || 1) < 3 && !['epi'].includes(p.type)) fixes.push({ label: `PAT ${(p.pat || 1) + 1}`, set: { pat: (p.pat || 1) + 1 } });
      if (!d.d3 && p.type !== 'haste' && p.type !== 'trufi') fixes.push({ label: `Concatenations ${d.conc + 1}`, set: { conc: d.conc + 1 } });
      if (p.type === 'haste' || p.type === 'trufi') fixes.push({ label: `Breath-holds ${(p.holds || 1) + 1}`, set: { holds: (p.holds || 1) + 1 } });
      fixes.push({ label: `Phase resolution ${Math.round((p.phRes - 0.1) * 100)} %`, set: { phRes: +(p.phRes - 0.1).toFixed(2) } });
      out.push({ id: 'hold', block: false, title: 'Long breath-hold', text: `${Math.round(per)} s in one breath`, fixes }); }
  }
  return out;
}

/* The echo each line of k-space is read at, for a fast spin echo: kn runs -1..1 across k-space.
   The effective echo sits on the centre; the earlier echoes run out one way, the later the other. */
export function echoAt(kn, d) {
  const c = d.effEcho, n = d.etl;
  return kn >= 0 ? c + (n - c) * Math.min(1, kn) : c - (c - 1) * Math.min(1, -kn);
}

// the T2 nodes a train's decay is put together from; a tissue lands between two of them
export const T2_NODES = [12, 28, 48, 75, 110, 260, 1500];
export function nodeWeights(t2, te) {
  const N = T2_NODES, w = new Array(N.length).fill(0);
  if (t2 <= N[0]) { w[0] = Math.exp(-te / t2 + te / N[0]); return w; }
  if (t2 >= N[N.length - 1]) { w[N.length - 1] = Math.exp(-te / t2 + te / N[N.length - 1]); return w; }
  let i = 0; while (t2 > N[i + 1]) i++;
  const f = Math.log(t2 / N[i]) / Math.log(N[i + 1] / N[i]);
  // exact at the effective echo, whatever the blend does to either side of it
  const fix = Math.exp(-te / t2) / ((1 - f) * Math.exp(-te / N[i]) + f * Math.exp(-te / N[i + 1]));
  w[i] = (1 - f) * fix; w[i + 1] = f * fix;
  return w;
}

/* Longitudinal magnetisation at the excitation, as a fraction of equilibrium. */
export function mzOf(p, d, t1) {
  const E = (t) => Math.exp(-Math.max(0, t) / t1);
  switch (p.type) {
    case 'se': return 1 - 2 * E(p.tr - p.te / 2) + E(p.tr);
    case 'tse': case 'haste': {
      // the train leaves nothing along the field: recovery starts where it ends
      const tr = p.type === 'haste' ? Math.max(p.tr * p.slices, 1e5) : p.tr;
      if (!p.ti) return 1 - E(tr - d.etd);
      const mi = 1 - E(tr - p.ti - d.etd);                               // before the inversion
      return 1 - (1 + mi * INV_EFF) * E(p.ti);
    }
    case 'epi': return p.ti ? 1 - (1 + (1 - E(p.tr - p.ti)) * INV_EFF) * E(p.ti) : 1 - E(p.tr);
    case 'mprage': {
      const c = Math.cos(p.fa * DEG), n = d.etl, e = E(d.esp), before = p.ti - n / 2 * d.esp, after = p.tr - p.ti - n / 2 * d.esp;
      let m = 1, centre = 0;
      for (let k = 0; k < 8; k++) {
        m = 1 - (1 + m * INV_EFF) * E(before);
        for (let i = 0; i < n; i++) { if (i === n >> 1) centre = m; m = 1 - (1 - m * c) * e; }
        m = 1 - (1 - m) * E(after);
      }
      return centre;
    }
    default: {                                                            // the spoiled steady state
      const c = Math.cos(p.fa * DEG), e = E(p.tr);
      return (1 - e) / (1 - c * e);
    }
  }
}
const INV_EFF = 0.96;

/* A balanced steady state (true FISP): the transverse magnetisation is refocused and reused, so the
   signal goes as T2/T1 — fluid and blood bright, everything solid much the same. */
function bssfp(p, t1, t2) {
  const a = p.fa * DEG, e1 = Math.exp(-p.tr / t1), e2 = Math.exp(-p.tr / t2);
  return Math.sin(a) * (1 - e1) * Math.sqrt(e2) / (1 - (e1 - e2) * Math.cos(a) - e1 * e2);
}

/* FLOW. Moving blood breaks the assumption that a spin gets every pulse.
     spin echo     it leaves the slice between the 90 and the 180 and gives nothing: the FLOW VOID
     gradient echo it arrives fresh, unsaturated by the pulses before it: INFLOW brightening
     3D time of flight: how many pulses it has had is how far into the slab it has come
   Returns { mz, keep }: the magnetisation to use, and the share that survives dephasing. */
export function flowOf(p, d, t, t1, mzStill) {
  const v = t.flow / 100;                                                 // mm/ms
  if (!v) return { mz: mzStill, keep: 1 };
  if (SPIN_ECHO.has(p.type)) {
    const te = p.type === 'se' ? p.te : d.teEff, thk = Math.max(3, p.thk);
    return { mz: mzStill, keep: Math.max(0, 1 - v * te / 2 / thk) * Math.exp(-v * te / 1.3) };
  }
  if (p.type === 'epi') return { mz: mzStill, keep: Math.exp(-v * 40) };
  if (p.type === 'trufi') return { mz: mzStill, keep: 1 };
  if (p.type === 'mprage') {
    // most of the arterial blood comes up from below the inversion; the veins were in it
    const fresh = t.kind === 'artery' ? 0.16 : 0.02;
    return { mz: fresh + (1 - fresh) * Math.abs(mzStill), keep: 0.75 };
  }
  if (p.type === 'tof') {
    if (t.kind === 'vein' && p.satSup) return { mz: 0.02, keep: 1 };      // saturated above the slab on its way down
    const n = 28 / (v * p.tr), c = Math.cos(p.fa * DEG), e = Math.exp(-p.tr / t1);
    let m = 1; const ss = (1 - e) / (1 - c * e);
    m = ss + (1 - ss) * (c * e) ** n;
    return { mz: m, keep: Math.exp(-v * p.te / 9) };                      // (velocity compensated)
  }
  const f = Math.min(1, v * p.tr / p.thk) * (THREE_D.has(p.type) ? 0.3 : 1);
  return { mz: f + (1 - f) * mzStill, keep: Math.exp(-v * p.te / (p.flowComp ? 25 : 6)) };
}

/* THE SIGNAL TABLE. codes: a model's palette, one entry a voxel value: { t: 'wm' } or a mixture
   { mix: { wm: 0.4, gm: 0.6 }, pd: 1.03 } (core/mrModel.js). Returns, for K T2 nodes,
     water[code * K + k]   the water pool's amplitude on node k
     fat[code]             the fat pool's, before any suppression
     dw[b][code * K + k]   for a diffusion scan, water at each b-value
     r2p[code]             how fast it dephases beyond T2, 1/ms (for a spin echo EPI's blur)
   cp: gadolinium in the plasma, mM, or a function (tissue name, tissue) giving the level each sees. */
export function signalTable(p, b0, codes, { cp = 0, d = derive(p, b0) } = {}) {
  const K = p.type === 'tse' || p.type === 'haste' ? T2_NODES.length : 1, n = codes.length, f = fieldIndex(b0);
  const water = new Float32Array(n * K), fat = new Float32Array(n), art = new Float32Array(n);
  const bvals = p.type === 'epi' ? (p.b || [0]) : null, dw = bvals ? bvals.map(() => new Float32Array(n)) : null;
  const sinA = Math.sin((p.fa || 90) * DEG), se = SPIN_ECHO.has(p.type), te = se && p.type !== 'se' ? d.teEff : p.te;
  // fat, the same wherever it is
  const fMz = Math.abs(mzOf(p, d, FAT.t1[f]));
  const fT2 = p.type === 'tse' || p.type === 'haste' ? FAT.t2fse[f] : FAT.t2[f];
  const fatUnit = FAT.pd * (p.type === 'trufi' ? bssfp(p, FAT.t1[f], FAT.t2[f])
    : fMz * (se || p.type === 'epi' ? Math.exp(-te / fT2) : sinA * Math.exp(-te / FAT.t2s[f])));
  const one = {};
  const unit = (name) => {
    if (one[name]) return one[name];
    const t = TISSUES[name], r = relaxation(t, b0, typeof cp === 'function' ? cp(name, t) : cp), fl = flowOf(p, d, t, r.t1, mzOf(p, d, r.t1));
    const amp = t.pd * (1 - t.ff) * Math.abs(fl.mz) * fl.keep, w = new Float32Array(K);
    if (K > 1) { const nw = nodeWeights(r.t2, te); for (let k = 0; k < K; k++) w[k] = amp * nw[k]; }
    else if (p.type === 'trufi') w[0] = t.pd * (1 - t.ff) * bssfp(p, r.t1, r.t2);
    else if (p.type === 'se' || p.type === 'epi') w[0] = amp * Math.exp(-te / r.t2);
    else w[0] = amp * sinA * Math.exp(-te / r.t2s);
    return (one[name] = { w, fat: t.pd / FAT.pd * t.ff * fatUnit, adc: t.adc, art: t.kind === 'artery' ? 1 : 0 });
  };
  codes.forEach((c, i) => {
    const mix = c.mix || { [c.t]: 1 }, g = c.pd ?? 1;
    for (const [name, q] of Object.entries(mix)) {
      const u = unit(name);
      for (let k = 0; k < K; k++) water[i * K + k] += g * q * u.w[k];
      fat[i] += g * q * u.fat; art[i] += q * u.art;
      if (dw) bvals.forEach((b, j) => { dw[j][i] += g * q * u.w[0] * Math.exp(-b * u.adc / 1000); });
    }
  });
  return { K, water, fat, art, dw, fatNode: fT2 };
}

/* ONE TISSUE'S SIGNAL, for the contrast preview and the tests: magnitude, water and fat together. */
export function tissueSignal(p, b0, name, opt = {}) {
  const t = signalTable(p, b0, [{ t: name }], opt); let w = 0;
  const d = opt.d || derive(p, b0), te = p.type === 'tse' || p.type === 'haste' ? d.teEff : 0;
  for (let k = 0; k < t.K; k++) w += t.water[k] * (t.K > 1 ? Math.exp(-te / T2_NODES[k]) : 1);
  return w + t.fat[0] * (p.fatsat === 'fs' || p.fatsat === 'spair' || p.fatsat === 'we' ? 0.05 : 1);
}
// the inversion time that nulls a T1: TI = T1 (ln 2 - ln(1 + e^(-TR/T1))), the train's length allowed for
export function nullTI(t1, tr, etd = 0) {
  return t1 * (Math.log(1 + INV_EFF) - Math.log(1 + INV_EFF * Math.exp(-(tr - etd) / t1)));
}

/* RELATIVE SIGNAL TO NOISE, the console's figure: the voxel's volume and the square root of the time
   spent reading it, against the protocol as it was opened. */
export function snrFactor(p, b0, d = derive(p, b0)) {
  const lines = p.type === 'epi' ? d.etl : d.lines, g = 1 + 0.12 * ((p.pat || 1) - 1);
  const tAcq = (p.nex || 1) * lines * d.parts / p.bw;                                 // s of readout behind each voxel
  return b0 / 3 * d.voxel * Math.sqrt(tAcq) / g;
}
export function fmtTA(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
export { fatShiftHz };
