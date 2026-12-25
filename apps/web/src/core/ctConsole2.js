/* ============================================================================
   THE CANNON CONSOLE: its values, its rules and its protocol library
   ============================================================================
   Pure functions of a scan element (no DOM, no three). A protocol is a list of elements: scanograms,
   a view slice, the contrast monitor, and the scans. An element is what the operator sets; `scanGroup`
   writes it out as the scanner's own scan group (core/ctConsole.js), which is what is scanned.

   A position here is in millimetres from the couch zero, + towards the head, as this console shows it.
   The scanner keeps the opposite sign (+ inferior): `mm` turns one into the other. */
import { copy } from './ctConsole.js';

/* The function names, in one place. */
export const FN = { sure: 'SureStart', aec: 'SURE Exposure 3D', aecShort: 'Sure Exp. 3D', iq: 'SUREIQ', cardio: 'SURE Cardio', iter: 'AIDR 3D' };

/* ---------------------------------------------------------------- the settings */
// the scan mode menu, in its groups; `off` ones are listed but not fitted
export const MODES = [['S&S', 'S&V'], ['DE-Vol', 'DE-Hel'], ['Helical', 'vHP', 'GG-Hel', 'GR-Hel'], ['Volume', 'Dy-Volume'], ['SureStart']];
export const MODES_OFF = ['vHP'];
export const isScano = (e) => e.mode === 'DualScano' || e.mode === 'Scano';
export const isHel = (e) => ['Helical', 'GG-Hel', 'GR-Hel', 'DE-Hel'].includes(e.mode);
export const isVol = (e) => ['Volume', 'DE-Vol'].includes(e.mode);
export const isDyn = (e) => e.mode === 'Dy-Volume';
export const isDE = (e) => e.mode.startsWith('DE-');
export const isMain = (e) => isHel(e) || isVol(e) || isDyn(e) || e.mode === 'S&S';
export const KVS = [80, 100, 120, 135];
export const ROTS = [0.35, 0.375, 0.4, 0.45, 0.5, 0.6, 0.75, 1, 1.5, 2, 3];
export const GATED_ROTS = [0.35, 0.375, 0.4];
export const CFOVS = [['SS', 180], ['S', 240], ['M', 320], ['L', 400], ['LL', 500]];
export const cfovMM = (k) => CFOVS.find(([n]) => n === k)[1];
export const DFOV = { min: 50, max: CFOVS.at(-1)[1] };      // (no D-FOV is wider than the largest Calib-FOV)
// detector collimation: [rows, mm]. The helical pitch is the pitch factor times the rows.
export const COLL = { hel: [[160, 0.5], [100, 0.5], [80, 0.5], [64, 0.5], [40, 0.5], [32, 0.5], [32, 1]], vol: [[320, 0.5], [280, 0.5], [240, 0.5], [200, 0.5], [160, 0.5], [80, 0.5]], ss: [[4, 0.5], [4, 1], [4, 2], [4, 4], [4, 8]] };
export const collOf = (e) => (isHel(e) ? COLL.hel : isVol(e) || isDyn(e) ? COLL.vol : COLL.ss);
const PF = { 160: [0.869, 0.637, 1.388], 100: [0.81, 0.637, 1.388], 80: [0.813, 0.637, 1.388], 64: [0.828, 0.641, 1.484], 40: [0.825, 0.625, 1.4], 32: [0.844, 0.656, 1.406] };
export const PF_NAMES = ['Standard', 'Detail', 'Fast'];
export const pfOf = (rows, name) => (PF[rows] || PF[80])[PF_NAMES.indexOf(name)];
export const SD_LEVELS = [['High Quality', 7.5], ['Quality', 10], ['Standard', 12.5], ['Low Dose', 15]];
export const AIDR = [['OFF', 0, 2], ['WEAK', 25, 1.55], ['MILD', 40, 1.25], ['STD', 60, 1], ['STR', 80, 0.8]];   // name, blend %, the mA it asks for against STD
export const MA = { min: 10, max: 600 };
export const TILT = 30;
/* A reconstruction setting: the filter and the noise options that go together, and its windows. */
const W = { body: [400, 40], lung: [1600, -600], bone: [2500, 500], brain: [80, 40], cta: [450, 70], vess: [700, 150], ped: [350, 40] };
const iq = (fc, aidr, a, b, c) => ({ fc, aidr, ww: [a[0], b[0], c[0]], wl: [a[1], b[1], c[1]] });
export const IQS = {
  'Body Std.': iq('FC18', 'STD', W.body, W.lung, W.bone), 'Body Soft': iq('FC03', 'STD', W.body, W.lung, W.bone), 'Body Sharp': iq('FC14', 'STD', W.body, W.lung, W.bone),
  'Lung Std.': iq('FC52', 'STD', W.lung, W.body, W.bone), 'Lung Sharp': iq('FC56', 'MILD', W.lung, W.body, W.bone),
  Bone: iq('FC30', 'OFF', W.bone, W.body, W.lung), 'Bone Sharp': iq('FC81', 'OFF', W.bone, W.body, W.lung),
  'Head Brain': iq('FC26', 'STD', W.brain, W.bone, W.body), CTA: iq('FC43', 'STD', W.cta, W.body, W.bone), Cardiac: iq('FC05', 'STD', W.vess, W.body, W.lung), 'Ca Score': iq('FC12', 'OFF', W.body, W.lung, W.bone),
  'Pediatric Body': iq('FC03', 'STD', W.ped, W.lung, W.bone), 'Pediatric Brain': iq('FC26', 'STD', W.brain, W.bone, W.body), 'Pediatric Bone': iq('FC30', 'OFF', W.bone, W.brain, W.body),
};
export const FCS = ['FC03', 'FC05', 'FC12', 'FC14', 'FC18', 'FC26', 'FC30', 'FC43', 'FC52', 'FC56', 'FC81'];
export const RECON_TABS = [['a1', 'Axial-1'], ['a2', 'Axial-2'], ['a3', 'Axial-3'], ['a4', 'Axial-4'], ['mv', 'Multi View'], ['vol', 'Volume']];
export const PRE = [[1, 'Breathe In & Hold'], [2, 'Breathe Out & Hold'], [3, 'Do Not Swallow'], [0, 'OFF']], POST = [[1, 'Breathe Normally'], [0, 'OFF']];
export const POSES = [['SU', 'Supine'], ['LL', 'Left Lateral'], ['PR', 'Prone'], ['RL', 'Right Lateral']];
export const REGIONS = ['Head', 'Neck', 'Chest', 'Abdomen', 'Pelvis', 'Lower Extremity', 'Upper Extremity', 'Whole', 'Chest-Pelvis'];
export const POPS = ['Adult', 'Child', 'Trauma'], GROUPS = ['A', 'B', 'C'];
export const SURE = { max: 40, minDelay: 3, every: 0.083, limit: 100 };
export const COUCH_RANGE = 1820;
export const mm = (p) => (p ? -p : 0);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), EPS = 1e-6;

/* ---------------------------------------------------------------- one element */
export const mkVoice = (o = {}) => ({ on: true, pre: 1, post: 1, delay: 2, ...o });
export const mkRecon = (o = {}) => { const q = IQS[o.iq || 'Body Std.']; return { on: true, iq: 'Body Std.', fc: q.fc, aidr: q.aidr, viewing: 'VFF', osr: true, boost: false, interp: 'V-TCOT', auto: true, thk: 5, int: 5, dfov: null, ...o, ww: [...(o.ww || q.ww)], wl: [...(o.wl || q.wl)] }; };
const offRecon = (o) => mkRecon({ ...o, on: false });
const HEAD_CFOV = ['SS', 'S'];
export function mkElement(o = {}) {
  const e = { mode: 'Helical', start: 'P', wait: 0, s: 0, e: 0, kv: 120, rot: 0.5, rows: 80, rowMM: 0.5, pfName: 'Standard', pf: null, tilt: 0, cfov: 'L', dfov: null, cx: 0, cy: 0, dur: 10, note: '', comment: ['Non', ''],
    ma: 200, phase: [70, 80], ...copy(o) };
  e.exp = { preset: 'Standard', sd: 12.5, max: 500, min: 80, thk: 5, xy: true, ped: false, on: true, ...o.exp };
  e.voice = mkVoice(o.voice); e.flags = { ce: false, orbital: false, ecg: false, gantry: false, ...o.flags };
  if (isScano(e)) { e.ma = o.ma ?? 50; e.exp.on = false; }
  if (e.mode === 'S&V') { e.rows = 4; e.rowMM = 0.5; e.kv = o.kv ?? 100; e.ma = o.ma ?? 50; e.exp.on = false; e.e = e.s; }
  if (e.mode === 'SureStart') { e.kv = o.kv ?? 100; e.ma = o.ma ?? 50; e.exp.on = false; e.rows = 4; e.rowMM = 0.5; }
  e.recons = {}; const given = o.recons || {}, std = HEAD_CFOV.includes(e.cfov) ? 'Head Brain' : 'Body Std.';
  for (const [k] of RECON_TABS) e.recons[k] = k === 'mv' ? { ...mkRecon({ iq: given.a1?.iq || std, thk: 5, int: 5, ...given.mv, on: given.mv ? given.mv.on ?? true : false }), cor: given.mv?.cor ?? true, sag: given.mv?.sag ?? true }
    : given[k] ? mkRecon(given[k]) : k === 'a1' ? mkRecon({ iq: std }) : offRecon({ iq: k === 'vol' ? given.a1?.iq || std : std, ...(k === 'vol' ? { thk: 0.5, int: 0.5 } : {}) });
  return settle(e);
}
// an element made consistent after any edit: what its mode fixes, and what it no longer allows
export function settle(e) {
  if (isMain(e)) {
    const L = collOf(e); if (!L.some(([r, t]) => r === e.rows && t === e.rowMM)) [e.rows, e.rowMM] = isHel(e) ? [80, 0.5] : isVol(e) || isDyn(e) ? L.at(-1) : [4, 4];
    if (isHel(e) && e.pfName !== 'Other') e.pf = pfOf(e.rows, e.pfName);
    e.pf = isHel(e) ? clamp(e.pf || 0.813, 0.1, 1.6) : 1;
    if (!isHel(e) && !isVol(e)) e.flags.ecg = false;
    if (e.flags.ecg && !GATED_ROTS.includes(e.rot)) e.rot = 0.35;
  
    if (isVol(e) || isDyn(e)) fitVolume(e);
    if (isDyn(e)) e.exp.on = false;
  }
  const x = e.exp; x.min = clamp(x.min, MA.min, MA.max); x.max = clamp(x.max, x.min, MA.max); x.sd = clamp(x.sd || 12.5, 2, 40); e.ma = clamp(Math.round(e.ma / 10) * 10 || 10, MA.min, MA.max);
  e.tilt = clamp(e.tilt || 0, -TILT, TILT); if (e.dfov != null) e.dfov = clamp(e.dfov, DFOV.min, DFOV.max);
  for (const [k] of RECON_TABS) { const r = e.recons[k]; r.thk = clamp(r.thk, 0.5, 20); r.int = clamp(r.int, 0.1, 50); if (r.dfov != null) r.dfov = clamp(r.dfov, DFOV.min, DFOV.max); }
  if (isMain(e) && !reconsOf(e).length) e.recons.a1.on = true;
  return e;
}
/* The Calib-FOV has to hold the widest D-FOV: one set past it takes the next size up that does (never a
   smaller one than was chosen). It is not part of `settle`, which runs while a box is still being dragged. */
export const dfovOf = (e, r) => r?.dfov ?? e.dfov ?? cfovMM(e.cfov);
export function raiseCFOV(e) {
  if (!isMain(e)) return e; const F = cfovMM(e.cfov), need = Math.max(dfovOf(e), ...reconsOf(e).map((q) => dfovOf(e, q.r))); if (need <= F + EPS) return e;
  e.dfov ??= F; e.cfov = (CFOVS.find(([, w]) => w >= need - EPS) || CFOVS.at(-1))[0]; return e;
}
// a smaller Calib-FOV chosen by hand: nothing on the scan stays wider than it
export function setCFOV(e, k) { e.cfov = k; const F = cfovMM(k); if (e.dfov != null) e.dfov = Math.min(e.dfov, F); for (const [n] of RECON_TABS) { const r = e.recons[n]; if (r.dfov != null) r.dfov = Math.min(r.dfov, F); } return e; }
/* A single volume is as long as its rows: the cone is set to cover the range asked for. A range longer
   than the widest cone is taken as several volumes side by side (W-Volume). */
export const wide = (e) => isVol(e) && rangeOf(e) > 160 + EPS;
function fitVolume(e) {
  const L = COLL.vol.map(([r]) => r * 0.5), up = e.e >= e.s, len = rangeOf(e), w = Math.min(...L.filter((q) => q >= len - EPS), 160);
  if (len > 160 && isVol(e)) { e.rows = 320; const n = Math.ceil(len / 160 - EPS); e.e = +(e.s + (up ? 1 : -1) * n * 160).toFixed(1); } else { e.rows = w * 2; e.e = +(e.s + (up ? 1 : -1) * w).toFixed(1); }
}
export const reconsOf = (e) => RECON_TABS.filter(([k]) => e.recons[k].on).flatMap(([k, name]) => (k !== 'mv' ? [{ key: k, name, r: e.recons[k], plane: 'axial' }] : ['cor', 'sag'].filter((p) => e.recons.mv[p]).map((p) => ({ key: 'mv', name: p === 'cor' ? 'Coronal' : 'Sagittal', r: e.recons.mv, plane: p === 'cor' ? 'coronal' : 'sagittal' }))));

/* ---------------------------------------------------------------- geometry and time */
export const widthOf = (e) => e.rows * e.rowMM;
// a gated helix goes slowly enough to see every level through a whole heartbeat, whatever its pitch was set to
export const GATED_PF = 0.24, pitchOf = (e) => (isHel(e) && e.flags.ecg ? GATED_PF : e.pf);
export const hpOf = (e) => e.rows * pitchOf(e);
export const rangeOf = (e) => Math.abs(e.e - e.s);
export const couchSpeed = (e) => widthOf(e) * pitchOf(e) / e.rot;
export const stepsOf = (e) => (isHel(e) ? 1 : isDyn(e) ? Math.max(1, Math.round(e.dur / e.rot)) : Math.max(1, Math.ceil(rangeOf(e) / widthOf(e) - EPS)));
export const STEP_S = 1.4;
// how many beats a gated volume is gathered over: one (half a rotation) at a slow heart, more as it speeds up
export const beatsOf = (e, hr) => (!e.flags.ecg || isHel(e) ? 1 : hr <= 65 ? 1 : hr <= 75 ? 2 : 3);
export const timeRes = (e, hr) => +(e.rot * 1000 / 2 / beatsOf(e, hr)).toFixed(2);
export function scanTime(e, hr = 60) {
  if (isScano(e)) return rangeOf(e) / 100;
  if (e.mode === 'S&V') return e.rot; if (e.mode === 'SureStart') return SURE.max; if (isDyn(e)) return stepsOf(e) * e.rot;
  if (isHel(e)) return (rangeOf(e) + widthOf(e)) / couchSpeed(e);
  if (e.flags.ecg) return (beatsOf(e, hr) - 1) * 60 / hr + e.rot * (e.phase[1] - e.phase[0] > 20 ? 1.5 : 1) + (stepsOf(e) - 1) * 2;
  return stepsOf(e) * e.rot + (stepsOf(e) - 1) * STEP_S;
}
export const imagesOf = (e, r) => (isDyn(e) ? Math.max(1, Math.round(widthOf(e) / r.thk)) * stepsOf(e) : Math.floor(rangeOf(e) / Math.max(r.int, 0.1) + EPS) + 1);
export const directionOf = (e, ins = 'HF') => ((e.e >= e.s) === (ins === 'HF') ? 'OUT' : 'IN');
// when each scan starts, in seconds from the first: every wait, and the time each scan takes
export function timeline(els, hr = 60) { let t = 0; return els.map((e) => { t += e.start === 'A' || t ? +e.wait || 0 : 0; const at = t; t += isMain(e) && e.voice.on && e.voice.pre ? 3 : 0; t += scanTime(e, hr); return { at, end: t }; }); }

/* ---------------------------------------------------------------- tube current, dose, heat
   The body figure is the scanner's published CTDIw; the head figure is what its published head
   protocols come to. mGy per 100 mAs at 120 kV. */
export const CTDIW = { head: 25.3, body: 10.1 };
export const kvFactor = (kv) => Math.pow(kv / 120, 2.5);
export const aidrOf = (e) => AIDR.find(([n]) => n === (reconsOf(e)[0]?.r.aidr || 'STD')) || AIDR[3];
// the mA that gives this noise in an average patient; SURE Exposure takes AIDR 3D into account
export const baseMA = (e) => 160 * Math.pow(5 / e.exp.thk, 0.5) * (0.5 / e.rot) * (e.pf / 0.813) / kvFactor(e.kv) * aidrOf(e)[2] * (e.exp.ped ? 0.6 : 1) * (e.organ ? 0.85 : 1);
export const estMA = (e) => (e.exp.on ? clamp(Math.round(baseMA(e) * Math.pow(10 / e.exp.sd, 2) / 10) * 10, e.exp.min, e.exp.max) : e.ma);
export const ctdiOf = (e, ma = estMA(e), hr = 60) => CTDIW[HEAD_CFOV.includes(e.cfov) ? 'head' : 'body'] / 100 * ma * e.rot / (isHel(e) ? pitchOf(e) : 1) * kvFactor(e.kv) * doseTimes(e, hr);
export const doseTimes = (e, hr = 60) => (isDyn(e) ? stepsOf(e) : e.flags.ecg && !isHel(e) ? beatsOf(e, hr) * (e.phase[1] - e.phase[0] > 20 ? 1.4 : 0.75) : 1);
export const lengthOf = (e) => (isHel(e) ? rangeOf(e) + widthOf(e) : isDyn(e) ? widthOf(e) : stepsOf(e) * widthOf(e));
export const dlpOf = (e, ctdi) => ctdi * lengthOf(e) / 10;
// the low-dose rotations at one place: the view slice, and the monitor for `s` seconds (or every `every` s)
export const spotCTDI = (e, s = null, every = 0) => 0.01 * CTDIW[HEAD_CFOV.includes(e.cfov) ? 'head' : 'body'] * e.ma * e.rot * kvFactor(e.kv) * (s == null ? 1 : every > 0 ? Math.floor(s / every) + 1 : s / e.rot);
export const scanoDLP = (e) => 0.1 * rangeOf(e) / 10;
export const efficiency = (e) => 100 * widthOf(e) / (widthOf(e) + 3.2);
export const effMAs = (e, ma) => ma * e.rot / (isHel(e) ? pitchOf(e) : 1);
export const focusOf = (e, ma = estMA(e)) => (ma * e.kv / 1000 > 42 ? 'Large' : 'Small');
const CAPACITY_HU = 7.5e6;
export const heatOf = (kv, ma, s) => 100 * 1.35 * kv * ma * s / CAPACITY_HU;
export const cooled = (pct, s) => pct * Math.exp(-s / 420);
export const maxExposure = (e, heat = 0) => Math.min(SURE.limit, (100 - heat) / heatOf(e.kv, estMA(e), 1));
export const maxRange = (e, heat = 0) => (isHel(e) ? Math.min(COUCH_RANGE, Math.max(0, maxExposure(e, heat) * couchSpeed(e) - widthOf(e))) : COUCH_RANGE);

/* ---------------------------------------------------------------- the element as a scan group
   `v` is the scanner's prescription (core/ctConsole.js), kept as one object so that the scan that is
   stored can be told apart; `m` is its tube current. */
export function scanGroup(e, { hr = 60 } = {}, v = {}) {
  const L = reconsOf(e), a = L.find((q) => q.plane === 'axial')?.r || L[0].r, dir = e.e >= e.s ? -1 : 1, from = mm(e.s), gated = e.flags.ecg, W2 = widthOf(e), long = rangeOf(e);
  const finest = Math.min(...L.map((q) => Math.min(q.r.thk, q.r.int))), thk = isHel(e) ? a.thk : isDyn(e) ? Math.max(1, a.thk) : Math.min(a.thk, W2);
  Object.assign(v, { type: gated ? 'Cardiac' : isHel(e) ? 'Helical' : isDyn(e) ? 'Cine' : 'Axial', cardiac: gated ? (isHel(e) ? 'segment' : 'pulse') : null, rotLen: 'Full', rot: e.rot, cov: W2, rowMM: e.rowMM, thk, pitch: e.pf, gatedPitch: GATED_PF, interval: isHel(e) ? a.int : W2,
    start: from, end: mm(e.e), tilt: e.tilt, sfov: `${e.cfov} ${cfovMM(e.cfov)}`, sfovMM: cfovMM(e.cfov), kv: isDE(e) ? 120 : e.kv, gsi: isDE(e), hiRes: false, mar: false, shuttle: false, passes: 1, hr, prep: +e.wait || 0, isd: STEP_S, hold: 0, breathe: 0, cineDur: e.dur,
    ctdiw: CTDIW, times: gated ? doseTimes(e, hr) : 1, overMM: W2, minStep: Math.max(0.5, finest, long / 360), smooth: true, voice: e.voice.on ? { msg: e.voice.pre || 1, pre: !!e.voice.pre, post: !!e.voice.post, delay: e.voice.delay, lights: true, countdown: true } : null });
  if (!isHel(e)) {                                 // still couch: the images lie inside the cone, half a slice from its edge
    const n = Math.max(1, Math.round((isDyn(e) ? W2 : stepsOf(e) * W2) / thk)); v.start = from + dir * thk / 2; v.end = v.start + dir * (n - 1) * thk;
    if (isDyn(e)) { v.start = Math.min(from, mm(e.e)) + thk / 2; v.end = v.start + W2 - thk; }
  }
  return v;
}
export const tubeCurrent = (e) => (e.exp.on ? { auto: true, smart: false, ni: e.exp.sd, ref: 10, base: baseMA(e), min: e.exp.min, max: e.exp.max, manual: e.ma } : { auto: false, smart: false, ni: 10, ref: 10, min: MA.min, max: MA.max, manual: e.ma });
// the reconstructions as the scanner's: the first axial one leads
export const scanRecons = (e) => { const L = reconsOf(e), i = L.findIndex((q) => q.plane === 'axial'); if (i > 0) L.unshift(...L.splice(i, 1)); return L.map(({ key, name, r, plane }, k) => reconFor(e, r, { key, name, plane, slot: k + 1 })); };
export const reconFor = (e, r, o) => ({ ...o, dfov: (r.dfov ?? e.dfov ?? cfovMM(e.cfov)) / 10, rl: e.cx, ap: e.cy, kernel: r.fc, matrix: 512, mode: 'Full', iq: r.boost, asir: AIDR.find(([n]) => n === r.aidr)[1], ww: r.ww[0], wl: r.wl[0], thk: r.thk, interval: r.int, iqName: r.iq, aidr: r.aidr, viewing: r.viewing,
  apps: o.plane === 'coronal' ? 'Coronal' : o.plane === 'sagittal' ? 'Sagittal' : 'Off', film: { auto: false }, ...(e.flags.ecg ? { phase: Math.round((e.phase[0] + e.phase[1]) / 2) } : {}) });

/* ---------------------------------------------------------------- the monitor's trigger
   The values in the ROIs at one moment, against what was set. The start ROIs trip together (AND) or
   either alone (OR); the hold ROI keeps the scan back while it has drifted. */
export const mkSure = (o = {}) => ({ rois: 1, hold: false, voiceRoi: false, intermittent: false, every: 2, cont: 100, voiceTiming: true, voiceDelay: 1, lock: false, auto: true, thr: [180, 180], logic: 'OR', holdBy: 30, voiceThr: 100, max: 40, graph: [0, 200], shape: 'Circle', size: 10, delay: SURE.minDelay, ...o });
export function trips(q, cur, base = {}) {
  if (!q.auto || !q.rois) return false;
  if (q.hold && cur.hold != null && Math.abs(cur.hold - (base.hold ?? cur.hold)) > q.holdBy) return false;
  const hit = (i) => cur.start[i] != null && cur.start[i] >= q.thr[i];
  return q.rois === 1 ? hit(0) : q.logic === 'AND' ? hit(0) && hit(1) : hit(0) || hit(1);
}

/* ---------------------------------------------------------------- dose notification */
export const notified = (rows) => rows.filter((r) => (r.nv.ctdi && r.ctdi > r.nv.ctdi) || (r.nv.dlp && r.dlp > r.nv.dlp));
export const ALERT = 1000;

/* ---------------------------------------------------------------- the scan start key
   dark: nothing to do. blink: the couch has to move first. lit: a press starts the scan. */
export const keyState = ({ armed, zeroed, here, busy, waiting }) => (!armed || !zeroed || (busy && !waiting) ? 'dark' : here ? 'lit' : 'blink');
// the scan after a contrast monitor is the one its trigger starts, so it is always an A, and it is a scan with contrast,
// however it got onto the list
export const triggered = (els, i) => els[i - 1]?.mode === 'SureStart' && isMain(els[i]);
export const chain = (els) => { els.forEach((e, i) => { if (!e.done && e.start !== 'A' && triggered(els, i)) { e.start = 'A'; e.flags.ce = true; } }); return els; };
// the elements one press of the key runs: the next one, and every A that follows it
export function runOf(els, from) { const out = [from], kind = isScano(els[from]); for (let i = from + 1; i < els.length && (els[i].start === 'A' || triggered(els, i)) && isScano(els[i]) === kind; i++) out.push(i); return out; }

/* ---------------------------------------------------------------- the accession numbers of one exam
   Several orders of one patient can be scanned in one exam. They are written on one line, with commas;
   each scan element says which of them its images go to (the first, until another is chosen). */
export const accessions = (t) => [...new Set(String(t || '').split(',').map((q) => q.trim()).filter(Boolean))];
// the day's list: what the hospital sends, and a second order for the first patient
const ORDERS = [{ accession: 'A-20413', procedure: 'CT Abdomen/Pelvis without contrast', rp: 'RP-313', proto: 121 }];
export const worklist = (schedule) => [...copy(schedule).map((r) => ({ ...r, proto: 96 })), ...ORDERS.map((o) => ({ ...copy(schedule[0]), ...o }))];
export const accOf = (e, list) => (list.includes(e?.acc) ? e.acc : list[0] || '');

/* ---------------------------------------------------------------- the protocol comments
   What each element of a protocol is: the study in plain words, and from where to where it is scanned,
   in the order it is scanned. `SAYS` is [study, range] by protocol number; an element of its own wording
   has it in `note`. */
const VERTEX = 'Skull Base to Vertex', CHEST = 'Apices to Below Diaphragm', ABDO = 'Above Diaphragm to Iliac Crest', ABPEL = 'Above Diaphragm to Symphysis Pubis', CAP = 'Apices to Symphysis Pubis', CSP = 'Skull Base to Below T1', PELV = 'Iliac Crest to Below Symphysis Pubis';
export const SAYS = {
  1: ['Head without', VERTEX], 2: ['Head without', VERTEX], 3: ['Head without', VERTEX], 4: ['Orbits without', 'Orbital Floor to Above Orbital Roof'], 5: ['Sinuses without', 'Upper Teeth to Above Frontal Sinuses'],
  12: ['Stroke Brain without', VERTEX], 13: ['Stroke Brain Perfusion', `${VERTEX}, Start with the Injector`], 14: ['Stroke Carotids', 'Aortic Arch to Vertex'], 15: ['Post MT Brain Spectral', VERTEX],
  61: ['Neck without', 'Below Sternal Notch to Skull Base'], 62: ['Neck with', 'Below Sternal Notch to Skull Base'], 63: ['Carotid CTA', 'Aortic Arch to Vertex'], 64: ['C-Spine without', CSP],
  96: ['Chest without', CHEST], 97: ['Chest with', CHEST], 98: ['Chest with', CHEST], 99: ['HRCT Chest without', CHEST], 100: ['CT Bronchoscopy', 'Apices to Lung Bases'], 101: ['CT Fluoroscopy', 'Three Slices at the Needle'], 102: ['Pulmonary CTA', 'Below Diaphragm to Apices'], 103: ['Thoracic Aorta CTA', CHEST],
  104: ['Calcium Score', 'Carina to Below Heart'], 105: ['Cardiac CTA', 'Carina to Below Heart'], 106: ['Cardiac CTA', 'Carina to Below Heart'], 107: ['Bypass CTA', 'Apices to Below Heart'],
  120: ['Abdomen without', ABDO], 121: ['Abdomen/Pelvis without', ABPEL], 122: ['Abdomen/Pelvis with', ABPEL], 123: ['Liver', ABDO], 124: ['Abdominal Aorta CTA', ABPEL], 144: ['Pelvis without', PELV], 145: ['Pelvis Bone without', PELV], 146: ['L-Spine without', 'T12 to Sacrum'],
  168: ['Knee without', 'Distal Femur to Proximal Tibia'], 169: ['Ankle/Foot without', 'Distal Tibia to Below Foot'], 192: ['Wrist/Hand without', 'Fingertips to Distal Forearm'], 193: ['Elbow without', 'Distal Humerus to Proximal Forearm'],
  216: ['Whole Body without', 'Neck to Below Symphysis Pubis'], 228: ['Chest/Abdomen/Pelvis without', CAP], 229: ['Chest/Abdomen/Pelvis with', CAP],
  300: ['Child Head without', VERTEX], 320: ['Child Chest without', CHEST], 330: ['Child Abdomen/Pelvis without', ABPEL], 400: ['Trauma Head without', VERTEX], 401: ['Trauma C-Spine without', CSP], 402: ['Trauma Chest/Abdomen/Pelvis with', CAP], 403: ['Trauma Whole Body without', 'Neck to Below Symphysis Pubis'],
};
export function noteFor(p, e) {
  const [name, range] = p.says || SAYS[p.no] || [p.name, ''], at = p.vessel === 'PA' ? 'Pulmonary Artery' : 'Aorta';
  const what = isScano(e) ? `${e.plane % 180 ? 'Lateral' : 'AP'} Scanogram` : e.mode === 'S&V' ? `Monitoring Level, ${at}` : e.mode === 'SureStart' ? `Trigger at ${e.thr ?? 180} HU, ${at}` : range;
  return [name, what].filter(Boolean).join(' - ');
}

/* ---------------------------------------------------------------- the protocols
   Positions in mm from the couch zero on the model each is written for, + towards the head. */
const scano = (a, b, o = {}) => [{ mode: 'DualScano', start: 'P', s: a, e: b, plane: 90, ...o }, { mode: 'DualScano', start: 'A', s: b, e: a, plane: 0, ...o }];
const H = (s, e, o = {}) => ({ mode: 'Helical', start: 'P', s, e, ...o }), V = (s, e, o = {}) => ({ mode: 'Volume', start: 'P', s, e, ...o });
const R = (name, thk, int = thk, o = {}) => ({ iq: name, thk, int, ...o });
const aec = (min, max, sd = 12.5) => { const n = SD_LEVELS.find(([, v]) => v === sd); return { on: true, preset: n ? n[0] : 'Other', sd, min, max }; }, fixed = (ma) => ({ ma, exp: { on: false, preset: 'OFF' } });
// view slice, monitor: at `at` mm, to start the scan at `thr` HU
const monitor = (at, thr, o = {}, wait = 8) => [{ mode: 'S&V', start: 'P', s: at, e: at, flags: { ce: true }, ...o }, { mode: 'SureStart', start: 'P', wait, s: at, e: at, thr, voice: { on: true, pre: 0, post: 0 }, flags: { ce: true }, ...o }];
const body = { a1: R('Body Std.', 5), vol: R('Body Std.', 0.5, 0.5), mv: { iq: 'Body Std.', thk: 4, int: 4 } }, chest = { a1: R('Body Std.', 5), a2: R('Lung Std.', 5), vol: R('Body Std.', 0.5, 0.5) }, cta = { a1: R('CTA', 1, 0.8), a3: R('Body Std.', 3), vol: R('CTA', 0.5, 0.5) }, brain = { a1: R('Head Brain', 5), a2: R('Bone Sharp', 5), vol: R('Head Brain', 0.5, 0.5) }, boneR = { a1: R('Bone Sharp', 2), a2: R('Body Std.', 2), mv: { iq: 'Bone Sharp', thk: 2, int: 2 } };
const headVoice = { voice: { on: true, pre: 3, post: 0 } }, CE = { flags: { ce: true } }, A = (wait = 0) => ({ start: 'A', wait });
const headAxial = { cfov: 'S', rot: 0.75, dfov: 240, recons: brain, ...fixed(300), ...headVoice }, headHel = { cfov: 'S', rot: 0.75, rows: 32, pfName: 'Detail', dfov: 240, recons: brain, ...fixed(200), ...headVoice };
const P = (no, name, region, slot, subject, ref, els, o = {}) => ({ no, name, region, slot, subject, ref, els: els.map((e) => ({ ...e, note: e.note || noteFor({ no, ...o }, e) })), says: SAYS[no], group: 'A', pop: 'Adult', field: els.at(-1).cfov || 'L', pos: 'SU', ins: 'HF', notify: { ctdi: null, dlp: null }, ce: null, ...o });
const contrast = (vol, rate, saline = 40) => ({ ce: { vol, rate, saline, conc: 350, sync: true } });
const carotid = { cfov: 'M', dfov: 240, exp: aec(100, 440, 10), recons: { a1: R('CTA', 1, 0.8), a2: R('Head Brain', 1, 0.8), a3: R('Body Std.', 3), a4: R('Bone', 1, 0.8, { on: false }), vol: R('CTA', 0.5, 0.5) }, flags: { ce: true, orbital: true } };
const gated = { rot: 0.35, cfov: 'M', dfov: 220, exp: aec(100, 600, 10), flags: { ce: true, ecg: true }, recons: { a1: R('Cardiac', 0.5, 0.5), a2: R('Body Std.', 3), vol: R('Cardiac', 0.5, 0.5) } };
const S1 = [-80, 140], N1 = [-20, 350], C1 = [40, -300], AB = [50, -300], AP = [50, -480], T1 = [80, -640];
export const LIBRARY = [
  P(1, 'Head Routine', 'Head', 1, 'skull', 'Orbitomeatal line', [...scano(...S1, headVoice), V(-20, 135, headAxial)], { notify: { ctdi: 80, dlp: null } }),
  P(2, 'Head Helical', 'Head', 2, 'skull', 'Orbitomeatal line', [...scano(...S1, headVoice), H(-20, 135, headHel)], { notify: { ctdi: 80, dlp: null } }),
  P(3, 'Head S&S', 'Head', 3, 'skull', 'Orbitomeatal line', [...scano(...S1, headVoice), { mode: 'S&S', start: 'P', s: -20, e: 140, rows: 4, rowMM: 8, kv: 120, cfov: 'S', rot: 1, dfov: 240, recons: { a1: R('Head Brain', 8) }, ...fixed(220), ...headVoice }], { notify: { ctdi: 80, dlp: null } }),
  P(4, 'Orbits', 'Head', 4, 'skull', 'Orbitomeatal line', [...scano(...S1, headVoice), H(-25, 35, { ...headHel, dfov: 180, recons: { a1: R('Body Std.', 2), a2: R('Bone Sharp', 1), mv: { iq: 'Bone Sharp', thk: 2, int: 2 } }, ...fixed(150) })]),
  P(5, 'Sinuses', 'Head', 5, 'skull', 'Orbitomeatal line', [...scano(...S1, headVoice), H(-55, 45, { ...headHel, dfov: 180, recons: { a1: R('Bone Sharp', 1), mv: { iq: 'Bone Sharp', thk: 2, int: 2 } }, ...fixed(80) })]),
  P(12, '1. Stroke Workup Pre Brain', 'Head', 1, 'headneck', 'Sternal notch', [...scano(...N1, headVoice), V(180, 340, headAxial)], { group: 'B', notify: { ctdi: 80, dlp: null } }),
  P(13, '2. Stroke Brain Perfusion NI', 'Head', 2, 'headneck', 'Sternal notch', [...scano(...N1, headVoice), { mode: 'Dy-Volume', start: 'P', wait: 7, s: 195, e: 335, rows: 280, kv: 80, cfov: 'S', rot: 1, dur: 8, dfov: 240, recons: { a1: R('Head Brain', 5) }, ...fixed(100), ...headVoice, ...CE }], { group: 'B', notify: { ctdi: 600, dlp: null }, ...contrast(40, 6, 40) }),
  P(14, '3. Stroke Workup Carotids', 'Head', 3, 'headneck', 'Sternal notch', [...scano(...N1), ...monitor(-15, 180), H(-20, 340, { ...carotid, mode: 'GG-Hel', note: 'Stroke Carotids arterial - Aortic Arch to Vertex', ...A() }), H(-20, 340, { ...carotid, mode: 'GG-Hel', note: 'Stroke Carotids venous - Aortic Arch to Vertex', ...A(10.5) })], { group: 'B', notify: { ctdi: 50, dlp: null }, ...contrast(75, 4) }),
  P(15, '4. Stroke Post MT Brain Spectral', 'Head', 4, 'headneck', 'Sternal notch', [...scano(...N1, headVoice), { ...headAxial, mode: 'DE-Vol', start: 'P', s: 195, e: 335 }], { group: 'B', notify: { ctdi: 80, dlp: null } }),
  P(61, 'Neck Soft Tissue', 'Neck', 1, 'headneck', 'Sternal notch', [...scano(...N1), H(-20, 200, { cfov: 'M', dfov: 220, exp: aec(80, 400), recons: { a1: R('Body Std.', 3), a2: R('Bone', 2), vol: R('Body Std.', 0.5) } })]),
  P(62, 'Neck C+', 'Neck', 2, 'headneck', 'Sternal notch', [...scano(...N1), H(-20, 200, { cfov: 'M', dfov: 220, wait: 60, exp: aec(80, 400), ...CE, recons: { a1: R('Body Std.', 3), vol: R('Body Std.', 0.5) } })], contrast(80, 2)),
  P(63, 'Carotid CTA', 'Neck', 3, 'headneck', 'Sternal notch', [...scano(...N1), ...monitor(-15, 180), H(-20, 340, { ...carotid, flags: { ce: true }, ...A() })], contrast(75, 4)),
  P(64, 'C-Spine', 'Neck', 4, 'headneck', 'Sternal notch', [...scano(...N1), H(200, -20, { cfov: 'M', dfov: 180, rows: 80, pfName: 'Detail', exp: aec(100, 500, 10), recons: boneR })]),
  P(96, 'Chest C-', 'Chest', 1, 'chest', 'Sternal notch', [...scano(...C1), H(20, -270, { pfName: 'Fast', exp: aec(80, 500), recons: chest })]),
  P(97, 'Chest C+', 'Chest', 2, 'chest', 'Sternal notch', [...scano(...C1), H(20, -270, { pfName: 'Fast', wait: 50, exp: aec(80, 500), recons: chest, ...CE })], contrast(80, 2.5)),
  P(98, 'Chest +C SureStart', 'Chest', 3, 'chest', 'Sternal notch', [...scano(...C1), ...monitor(-95, 180, {}, 1), H(20, -270, { pfName: 'Fast', exp: aec(80, 500), recons: chest, ...CE, ...A() })], { ...contrast(80, 3), vessel: 'PA' }),
  P(99, 'HRCT', 'Chest', 4, 'chest', 'Sternal notch', [...scano(...C1), H(20, -270, { exp: aec(80, 500, 15), recons: { a1: R('Lung Sharp', 1), a2: R('Body Std.', 5), vol: R('Lung Sharp', 0.5) } })]),
  P(100, 'CT Bronchoscopy', 'Chest', 5, 'chest', 'Sternal notch', [...scano(...C1), H(20, -230, { exp: aec(40, 250, 15), recons: { a1: R('Lung Std.', 1, 0.8), mv: { iq: 'Lung Std.', thk: 2, int: 2 }, vol: R('Lung Std.', 0.5) } })]),
  P(101, 'CT Fluoroscopy', 'Chest', 6, 'chest', 'Sternal notch', [...scano(...C1), { mode: 'S&S', start: 'P', s: -90, e: -106, rows: 4, rowMM: 4, rot: 0.5, recons: { a1: R('Body Std.', 4) }, ...fixed(30) }]),
  P(102, 'Pulmonary CTA', 'Chest', 7, 'chest', 'Sternal notch', [...scano(...C1), ...monitor(-95, 150, {}, 1), H(-265, 15, { exp: aec(100, 500), recons: cta, ...CE, ...A() })], { ...contrast(70, 4), vessel: 'PA' }),
  P(103, 'T-Aorta CTA', 'Chest', 8, 'chest', 'Sternal notch', [...scano(...C1), ...monitor(-95, 180), H(20, -270, { exp: aec(100, 500), recons: cta, ...CE, ...A() })], contrast(90, 4)),
  P(104, 'Ca Score', 'Chest', 9, 'chest', 'Sternal notch', [...scano(...C1), V(-80, -220, { ...gated, cfov: 'M', flags: { ecg: true }, exp: { on: false, preset: 'OFF' }, ma: 150, recons: { a1: R('Ca Score', 3) } })]),
  P(105, 'Cardiac CTA/CFA', 'Chest', 10, 'chest', 'Sternal notch', [...scano(...C1), ...monitor(-95, 180), V(-80, -220, { ...gated, ...A() })], { notify: { ctdi: 50, dlp: null }, ...contrast(70, 5) }),
  P(106, 'Cardiac CTA/CFA HR 72', 'Chest', 11, 'chest', 'Sternal notch', [...scano(...C1), ...monitor(-95, 180), V(-80, -220, { ...gated, phase: [35, 80], ...A() })], { hr: 72, notify: { ctdi: 80, dlp: null }, ...contrast(70, 5) }),
  P(107, 'Cardiac Bypass/CABG', 'Chest', 12, 'chest', 'Sternal notch', [...scano(...C1), ...monitor(-95, 180), H(20, -240, { ...gated, rows: 64, cfov: 'L', dfov: 250, ...A() })], { notify: { ctdi: 80, dlp: null }, ...contrast(90, 5) }),
  P(120, 'Abdomen C-', 'Abdomen', 1, 'chestabdopelvis', 'Xiphoid', [...scano(...AB), H(30, -250, { exp: aec(80, 500), recons: body })]),
  P(121, 'Abdomen/Pelvis C-', 'Abdomen', 2, 'chestabdopelvis', 'Xiphoid', [...scano(...AP), H(30, -450, { exp: aec(80, 500), recons: body })]),
  P(122, 'Abdomen/Pelvis C+ Portal', 'Abdomen', 3, 'chestabdopelvis', 'Xiphoid', [...scano(...AP), H(30, -450, { wait: 65, exp: aec(80, 500), recons: body, ...CE })], contrast(100, 3)),
  P(123, 'Liver 3 Phase', 'Abdomen', 4, 'chestabdopelvis', 'Xiphoid', [...scano(...AB), H(30, -250, { exp: aec(80, 500), recons: body, note: `Liver without - ${ABDO}` }), ...monitor(-30, 150), H(30, -250, { exp: aec(80, 500), recons: body, note: `Liver arterial - ${ABDO}`, ...CE, ...A(10) }), H(30, -250, { exp: aec(80, 500), recons: body, note: `Liver portal venous - ${ABDO}`, ...CE, ...A(25) })], contrast(110, 4)),
  P(124, 'A-Aorta CTA', 'Abdomen', 5, 'chestabdopelvis', 'Xiphoid', [...scano(...AP), ...monitor(-30, 180), H(30, -450, { exp: aec(100, 500), recons: cta, ...CE, ...A() })], contrast(90, 4)),
  P(144, 'Pelvis C-', 'Pelvis', 1, 'chestabdopelvis', 'Iliac crest', [...scano(40, -260), H(10, -235, { exp: aec(80, 500), recons: body })]),
  P(145, 'Pelvis Bone', 'Pelvis', 2, 'chestabdopelvis', 'Iliac crest', [...scano(40, -260), H(10, -235, { exp: aec(100, 500, 10), recons: boneR })]),
  P(146, 'L-Spine', 'Pelvis', 3, 'chestabdopelvis', 'Iliac crest', [...scano(180, -120), H(150, -90, { dfov: 180, cy: -40, pfName: 'Detail', exp: aec(120, 600, 10), recons: boneR })]),
  P(168, 'Knee', 'Lower Extremity', 1, 'lowerextremity', 'Knee joint', [...scano(150, -150), H(60, -60, { cfov: 'M', dfov: 180, rows: 64, pfName: 'Detail', recons: boneR, ...fixed(120), voice: { on: false } })]),
  P(169, 'Ankle/Foot', 'Lower Extremity', 2, 'foot', 'Ankle joint', [...scano(120, -100), H(60, -90, { cfov: 'M', dfov: 220, rows: 64, pfName: 'Detail', recons: boneR, ...fixed(100), voice: { on: false } })]),
  P(192, 'Wrist/Hand', 'Upper Extremity', 1, 'hand', 'Radiocarpal joint', [...scano(190, -60), H(175, -40, { cfov: 'S', dfov: 140, rows: 64, pfName: 'Detail', recons: boneR, ...fixed(80), voice: { on: false } })]),
  P(193, 'Elbow', 'Upper Extremity', 2, 'upperextremity', 'Elbow joint', [...scano(150, -150), H(60, -60, { cfov: 'M', dfov: 160, rows: 64, pfName: 'Detail', recons: boneR, ...fixed(120), voice: { on: false } })]),
  P(216, 'Whole Body', 'Whole', 1, 'wholebody', 'Sternal notch', [...scano(100, -600), H(80, -580, { cfov: 'LL', dfov: 500, pfName: 'Fast', exp: aec(80, 500), recons: { a1: R('Body Std.', 5), a2: R('Bone', 3) } })]),
  P(228, 'Chest/Abdomen/Pelvis C-', 'Chest-Pelvis', 1, 'chestabdopelvis', 'Sternal notch', [...scano(...T1), H(40, -625, { pfName: 'Fast', exp: aec(80, 500), recons: { ...chest, vol: undefined, mv: { iq: 'Body Std.', thk: 4, int: 4 } } })]),
  P(229, 'Chest/Abdomen/Pelvis C+', 'Chest-Pelvis', 2, 'chestabdopelvis', 'Sternal notch', [...scano(...T1), H(40, -625, { pfName: 'Fast', wait: 65, exp: aec(80, 500), recons: { ...chest, vol: undefined }, ...CE })], contrast(100, 3)),
  P(300, 'Child Head', 'Head', 1, 'pediatric', 'Orbitomeatal line', [...scano(-90, 120, { ...headVoice, ma: 40 }), V(-20, 120, { ...headAxial, ...fixed(160), recons: { a1: R('Pediatric Brain', 5), a2: R('Pediatric Bone', 5), vol: R('Pediatric Brain', 0.5) } })], { pop: 'Child', notify: { ctdi: 60, dlp: null } }),
  P(320, 'Child Chest', 'Chest', 1, 'pediatric', 'Sternal notch', [...scano(60, -200, { ma: 40 }), H(25, -155, { kv: 80, rot: 0.35, cfov: 'M', dfov: 280, pfName: 'Fast', exp: { ...aec(40, 250), ped: true }, recons: { a1: R('Pediatric Body', 3), a2: R('Lung Std.', 3), vol: R('Pediatric Body', 0.5) } })], { pop: 'Child', notify: { ctdi: 10, dlp: null } }),
  P(330, 'Child Abdomen/Pelvis', 'Abdomen', 1, 'pediatric', 'Xiphoid', [...scano(60, -380, { ma: 40 }), H(45, -350, { kv: 100, rot: 0.4, cfov: 'M', dfov: 280, pfName: 'Fast', exp: { ...aec(40, 250), ped: true }, recons: { a1: R('Pediatric Body', 3), vol: R('Pediatric Body', 0.5) } })], { pop: 'Child', notify: { ctdi: 15, dlp: null } }),
  P(400, 'Trauma Head', 'Head', 1, 'skull', 'Orbitomeatal line', [...scano(...S1, headVoice), V(-20, 135, headAxial)], { pop: 'Trauma', notify: { ctdi: 80, dlp: null } }),
  P(401, 'Trauma C-Spine', 'Neck', 1, 'headneck', 'Sternal notch', [...scano(...N1), H(200, -20, { cfov: 'M', dfov: 180, exp: aec(100, 500, 10), recons: boneR })], { pop: 'Trauma' }),
  P(402, 'Trauma Chest/Abdomen/Pelvis', 'Chest-Pelvis', 1, 'chestabdopelvis', 'Sternal notch', [...scano(...T1), H(40, -625, { pfName: 'Fast', wait: 60, exp: aec(100, 600), recons: { a1: R('Body Std.', 5), a2: R('Lung Std.', 5), a3: R('Bone', 2) }, ...CE })], { pop: 'Trauma', ...contrast(100, 3) }),
  P(403, 'Trauma Whole Body', 'Whole', 1, 'wholebody', 'Sternal notch', [...scano(100, -600), H(80, -580, { cfov: 'LL', dfov: 500, pfName: 'Fast', exp: aec(100, 600), recons: { a1: R('Body Std.', 5), a2: R('Bone', 3) } })], { pop: 'Trauma' }),
];
export const SLOTS = 12;
// a page of the protocol list: twelve places, down the left and then the right
export const protocolPage = (list, pop, region, group) => Array.from({ length: SLOTS }, (_, i) => list.find((p) => p.pop === pop && p.region === region && p.group === group && p.slot === i + 1) || null);
// where a saved protocol goes: its own place if nothing else is there, or the first free one, in its group or the next with room
export function freePlace(list, p) {
  const rest = list.filter((q) => q.no !== p.no), i = Math.max(0, GROUPS.indexOf(p.group));
  if (p.slot && !protocolPage(rest, p.pop, p.region, p.group)[p.slot - 1]) return { group: p.group, slot: p.slot };
  for (const g of [...GROUPS.slice(i), ...GROUPS.slice(0, i)]) { const k = protocolPage(rest, p.pop, p.region, g).findIndex((q) => !q); if (k >= 0) return { group: g, slot: k + 1 }; }
  return null;
}
export const freeNumber = (list) => { let n = 500; while (list.some((p) => p.no === n)) n++; return n; };
export const FIRST_STUDY = 10042;
export const TEMP_NAME = 'EMERGENCY';
export const contrastPlan = (c) => ({ inject: +(c.vol / Math.max(c.rate, 0.1)).toFixed(1), iodine: +(c.rate * c.conc / 1000).toFixed(2) });
