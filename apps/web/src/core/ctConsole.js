/* ============================================================================
   THE VENDOR CONSOLE: its values, its rules and its protocol library
   ============================================================================
   Everything on the console's screens that is worked out rather than typed, as pure functions of the
   prescription (no DOM, no three): ctConsole.js (the screens) and ct.js (the scanner) both use these,
   so the number shown is the number scanned.

   A location is millimetres from the landmark along the table, + inferior and - superior, as the
   scanner keeps it; the console writes it S50.000 or I400.00. */
export const PITCHES = [33 / 64, 63 / 64, 88 / 64, 98 / 64];
export const COVERAGES = [20, 40];
export const THICKNESSES = [0.625, 1.25, 2.5, 3.75, 5];
export const ROTATIONS = [0.35, 0.37, 0.4, 0.42, 0.45, 0.47, 0.5, 0.6, 0.7, 0.8, 0.9, 1, 2];
export const CARDIAC_ONLY = [0.35, 0.37, 0.42, 0.45, 0.47];
export const KVS = [80, 100, 120, 140];
export const SCOUT_MAS = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100];
export const SCOUT_PLANES = [0, 90, 180, 270];
export const SFOVS = [['Small Head', 220], ['Head', 250], ['Small Body', 320], ['Medium Body', 420], ['Large Body', 500], ['Ped Head', 220], ['Ped Body', 300]];
export const KERNELS = ['Soft', 'Stnd', 'Detail', 'Chest', 'Lung', 'Bone', 'Bone Plus', 'Edge'];
export const HD_KERNELS = ['HD Stnd', 'HD Detail', 'HD Lung', 'HD Bone', 'HD Bone Plus', 'HD Ultra', 'HD Edge'];
export const REFS = { OM: 'Orbitomeatal baseline', SN: 'Sternoclavicular notch', XY: 'Xiphoid', IC: 'Iliac crest', KN: 'Knee', AJ: 'Ankle joint' };
export const POSITIONS = ['Supine', 'Prone', 'Left Decubitus', 'Right Decubitus'];
export const CARDIAC_MODES = [['segment', 'Snap Segment (Helical)'], ['burst', 'Snap Burst (Helical)'], ['burstplus', 'Snap Burst Plus (Helical)'], ['pulse', 'Snap Pulse (Cine)']];
export const RANGES = { prepFirst: [0, 300], prepLater: [1, 600], prepHelical: 5, isd: [1, 300], breathHoldAxial: [1, 120], breathHoldHelical: [1, 60], breathe: [1, 60], tilt: 30, monDelay: [0, 60], monISD: [1, 60], threshold: [0, 1000], diagDelay: [3, 60], monMax: 40 };
const OVERSCAN_S = 0.705, PENUMBRA_MM = 3.2, DEL = 0.625, EPS = 1e-6;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/* ---------------------------------------------------------------- writing values */
export const fmtLoc = (mm, d = 3) => { const v = +(+mm).toFixed(d); return (v > 0 ? 'I' : 'S') + Math.abs(v).toFixed(d); };
export function parseLoc(s, fallback = 0) {
  const m = String(s).trim().match(/^([SIsi+-]?)\s*(\d*\.?\d+)$/); if (!m) return fallback;
  return (/[Ss-]/.test(m[1]) ? -1 : 1) * parseFloat(m[2]) || 0;
}
export const fmtSigned = (v, pos, neg, d = 1) => (v < 0 ? neg : pos) + Math.abs(+v).toFixed(d);
export const trunc2 = (v) => (Math.floor(v * 100 + 1e-6) / 100).toFixed(2);
export const fmtPitch = (p) => p.toFixed(3) + ':1';
export const num = (v) => String(+(+v).toFixed(3));

/* ---------------------------------------------------------------- one group
   v = { type: 'Helical'|'Axial'|'Cine'|'Cardiac', cardiac, rotLen: 'Full'|'Segment', rot, cov, thk, pitch,
         start, end, interval, isd, hold, breathe, cineDur, shuttle, passes, hr } */
export const isHelical = (v) => v.type === 'Helical' || (v.type === 'Cardiac' && v.cardiac !== 'pulse');
export const isCine = (v) => v.type === 'Cine';
export const isStepped = (v) => v.type === 'Axial' || (v.type === 'Cardiac' && v.cardiac === 'pulse');
// a gated helix overlaps so far that every level is seen in 1, 2 or 4 beats: the pitch follows the heart
export const gatedPitch = (hr, rot, sectors) => clamp((hr / 60) * rot * (sectors === 1 ? 0.36 : sectors === 2 ? 0.34 : 0.32), 0.16, 0.3);
export const SECTORS = { segment: 1, burst: 2, burstplus: 4 };
export const pitchOf = (v) => (v.type === 'Cardiac' && isHelical(v) ? v.gatedPitch ?? gatedPitch(v.hr || 70, v.rot, SECTORS[v.cardiac] || 1) : v.pitch);
export const speedRot = (v) => (isHelical(v) ? pitchOf(v) * v.cov : 0);
export const speedSec = (v) => speedRot(v) / v.rot;
export const rangeMM = (v) => Math.abs(v.end - v.start);
export const perRotation = (v) => Math.max(1, Math.round(v.cov / v.thk));
export const passesOf = (v) => (v.shuttle ? Math.max(2, v.passes || 2) : 1);
export function imagesPerPass(v) {
  if (isCine(v)) return perRotation(v);
  if (isHelical(v)) return Math.round(rangeMM(v) / Math.max(v.interval, 0.1) + EPS) + 1;
  return Math.round(rangeMM(v) / v.thk + EPS) + 1;
}
export const cineRotations = (v) => Math.max(1, Math.round(v.cineDur / v.rot));
export const imagesOf = (v) => imagesPerPass(v) * (isCine(v) ? cineRotations(v) : passesOf(v));
export const rotationsPerPass = (v) => (isCine(v) ? cineRotations(v) : isStepped(v) ? Math.ceil(imagesPerPass(v) / perRotation(v) - EPS) : Math.max(1, rangeMM(v) / Math.max(speedRot(v), EPS)));
export function exposureS(v) {
  if (isHelical(v)) return (rangeMM(v) / Math.max(speedSec(v), EPS) + OVERSCAN_S) * passesOf(v);
  return rotationsPerPass(v) * v.rot * (isCine(v) ? 1 : passesOf(v));
}
// the end location that gives n images (typing a number of images moves the end)
export function endForImages(v, n) {
  const step = isHelical(v) ? v.interval : v.thk;
  return v.start + (v.end >= v.start ? 1 : -1) * Math.max(0, Math.round(n) - 1) * step;
}
export function irradiatedMM(v) { return isHelical(v) ? rangeMM(v) + (v.overMM ?? 33) : isCine(v) ? v.cov : rotationsPerPass(v) * v.cov; }
export const dlpOf = (v, ctdi) => ctdi * irradiatedMM(v) / 10;
export const doseEfficiency = (v) => 100 * v.cov / (v.cov + PENUMBRA_MM);
// (the other scanner's rows are 0.5 mm: its groups say so, and give their field in mm)
export const detector = (v, el = v.rowMM || DEL) => ({ rows: Math.round(v.cov / el), config: Math.round(v.cov / el) + ' × ' + el });
export const sfovOf = (v) => v.sfovMM || SFOVS.find(([n]) => n === v.sfov)[1];

/* When each rotation of a stepped group fires, seconds from the first: the interscan delay between them,
   and a pause to breathe whenever the next would run past the breath hold. */
export function axialSchedule(v) {
  const n = rotationsPerPass(v), out = []; let t = 0, held = 0;
  for (let k = 0; k < n; k++) {
    if (k) { const next = held + v.isd + v.rot; if (v.hold > 0 && next > v.hold) { const b = Math.max(v.isd, v.breathe || 0); t += b; held = 0; out.breaths = (out.breaths || 0) + 1; } else { t += v.isd; held += v.isd; } }
    out.push(+t.toFixed(4)); t += v.rot; held += v.rot;
  }
  out.total = +t.toFixed(4); return out;
}

/* ---------------------------------------------------------------- automatic mA
   m = { auto, smart, ni, ref, min, max, manual }. The middle of the range holds the reference noise in
   an average patient (or `base` does); a lower noise index needs its square more, and a thicker level more still. */
export const DW_REF = { head: 17, body: 28 };
export const niFactor = (m) => Math.pow(m.ref / Math.max(m.ni, 0.1), 2);
export function autoMA(m, dw = null, phantom = 'body') {
  const size = dw == null ? 1 : Math.exp(0.17 * (dw - DW_REF[phantom]));
  return clamp((m.base ?? (m.min + m.max) / 2) * niFactor(m) * size, m.min, m.max);
}
export const meanMA = (m, dws, phantom) => (!m.auto ? m.manual : dws && dws.length ? dws.reduce((a, d) => a + autoMA(m, d, phantom), 0) / dws.length : autoMA(m)) * (m.auto && m.smart ? 0.9 : 1);
export const niForDose = (ref, pct) => ref / Math.sqrt(Math.max(0.05, 1 + pct / 100));
export const dosePct = (m) => (niFactor(m) - 1) * 100;

/* ---------------------------------------------------------------- the rules */
export const rotationAllowed = (v, r) => v.type === 'Cardiac' || !CARDIAC_ONLY.includes(r);
export function prepRange(v, first) { const [a, b] = first ? RANGES.prepFirst : RANGES.prepLater; return [first ? a : Math.max(a, isHelical(v) ? RANGES.prepHelical : 1), b]; }
// a group made consistent after any edit: what its type fixes, and what it no longer allows
export function settle(v, first = true) {
  if (!THICKNESSES.includes(v.thk)) v.thk = 2.5;
  if (!rotationAllowed(v, v.rot)) v.rot = 0.4;
  if (v.type === 'Cardiac') { v.cardiac ||= 'segment'; v.cov = 40; if (v.cardiac === 'pulse') v.isd = +Math.max(1, 2 * 60 / (v.hr || 70) - v.rot).toFixed(1); }
  if (isCine(v)) { v.end = v.start + v.cov - v.thk; v.interval = 0; v.shuttle = false; }
  else if (isStepped(v)) v.interval = v.cov;
  else if (!(v.interval > 0)) v.interval = v.thk;
  const [a, b] = prepRange(v, first); v.prep = clamp(v.prep ?? a, a, b);
  v.isd = clamp(v.isd || 1, ...RANGES.isd); v.cineDur = Math.max(v.rot, v.cineDur || 2);
  if (v.hold > 0) v.hold = clamp(v.hold, ...(isHelical(v) ? RANGES.breathHoldHelical : RANGES.breathHoldAxial));
  return v;
}
export const typeText = (v) => [(v.type === 'Cardiac' ? 'Cardiac' : v.type) + (v.shuttle ? '-S' : ''), v.rotLen, num(v.rot) + (v.rot % 1 ? '' : '.0') + ' s'];
export const thickText = (v) => (isHelical(v) ? [num(v.thk), trunc2(speedRot(v)), fmtPitch(pitchOf(v))] : [v.thk % 1 ? num(v.thk) : v.thk.toFixed(1), perRotation(v) + 'i']);
export const imageSpans = (counts) => { let n = 1; return counts.map((c) => { const s = n + '–' + (n + c - 1); n += c; return s; }); };

// the warnings Confirm shows. rows: [{ v, eff, ctdi, nv, dlp, dlpNV }], peak = the CTDIvol gathered at one level
export function confirmWarnings({ rows, peak = 0, alert = 1000 }) {
  const out = [];
  if (rows.some((r) => isCine(r.v))) out.push({ kind: 'plane', text: 'Cine scans expose one location repeatedly.' });
  if (rows.some((r) => isStepped(r.v) && !r.v.interval)) out.push({ kind: 'plane', text: 'These axial scans have no table increment: they expose one location repeatedly.' });
  if (rows.some((r) => r.v.shuttle)) out.push({ kind: 'plane', text: 'Shuttle passes expose the same range repeatedly.' });
  rows.forEach((r, i) => {
    if (r.nv && r.ctdi > r.nv) out.push({ kind: 'notify', text: `Group ${i + 1}: CTDIvol ${r.ctdi.toFixed(2)} mGy is over the notification value of ${r.nv} mGy.` });
    if (r.dlpNV && r.dlp > r.dlpNV) out.push({ kind: 'notify', text: `Group ${i + 1}: DLP ${r.dlp.toFixed(2)} mGy·cm is over the notification value of ${r.dlpNV} mGy·cm.` });
    if (r.eff < 70) out.push({ kind: 'eff', text: `Group ${i + 1}: geometric dose efficiency in z is ${r.eff.toFixed(1)} %.` });
  });
  if (peak > alert) out.push({ kind: 'alert', text: `${Math.round(peak)} mGy would accumulate at one location, over the alert value of ${alert} mGy.` });
  return out;
}
// which tiles of the bottom menu may be pressed, and why not
export function menuState({ exam = false, scanning = false, xray = false }) {
  const end = 'End the current exam first', run = 'A scan is running';
  const m = { new: exam && end, emergency: exam && end, schedule: exam && end, protocols: false, retro: false, recon: false, daily: (scanning && run) || (exam && end), utilities: scanning && run };
  if (xray) for (const k in m) if (k !== 'recon') m[k] = 'X-rays are on';
  return m;
}
export const retroNumber = (series, used, wantNew) => { if (!wantNew) { let n = series + 100; while (used.includes(n)) n += 100; return n; } for (let n = 301; n < 400; n++) if (!used.includes(n)) return n; return 399; };
export const ageYears = (iso, now) => { const m = String(iso || '').match(/^(\d{4})-(\d\d)-(\d\d)/); if (!m) return null; const b = new Date(+m[1], m[2] - 1, +m[3]); let a = now.getFullYear() - b.getFullYear(); if (now.getMonth() < b.getMonth() || (now.getMonth() === b.getMonth() && now.getDate() < b.getDate())) a--; return a; };
export const PED_ZONES = [['Pink', 6, 7.5, '#f2a3bd'], ['Red', 7.5, 9.5, '#e4574f'], ['Purple', 9.5, 11.5, '#a77fc7'], ['Yellow', 11.5, 14.5, '#f0d048'], ['White', 14.5, 18.5, '#f6f6f6'], ['Blue', 18.5, 22.5, '#5b9fdc'], ['Orange', 22.5, 31.5, '#f19a3e'], ['Green', 31.5, 40.5, '#62b464'], ['Black', 40.5, 55, '#41454d']]
  .map(([name, lo, hi, color], i) => ({ name, lo, hi, color, lb: i === 0 }));   // the smallest zone is in pounds, as printed
export const zoneForKg = (kg) => { const z = PED_ZONES.findIndex((q) => (q.lb ? kg * 2.2046 : kg) >= q.lo && (q.lb ? kg * 2.2046 : kg) < q.hi); return z >= 0 ? z : kg < 3.5 ? 0 : kg < 14.5 && kg >= 11.5 ? 3 : kg < 11.5 ? 1 : 8; };

/* ---------------------------------------------------------------- building a prescription */
export const DEFAULT_V = { type: 'Helical', cardiac: null, rotLen: 'Full', rot: 0.6, cov: 40, thk: 2.5, pitch: 63 / 64, start: 0, end: 200, interval: 2.5, tilt: 0, sfov: 'Large Body', kv: 120, gsi: false, hiRes: false, mar: false, shuttle: false, passes: 2, hr: 70, prep: 0, isd: 1, hold: 0, breathe: 0, cineDur: 2, voice: { msg: 1, lights: true, countdown: true } };
export const DEFAULT_MA = { auto: true, smart: false, ni: 12, ref: 12, min: 100, max: 500, manual: 200 };
export const DEFAULT_R = { dfov: 36, rl: 0, ap: 0, kernel: 'Stnd', matrix: 512, mode: 'Full', iq: false, asir: 0, ww: 400, wl: 40, thk: 2.5, interval: 2.5, film: { auto: false, camera: 'film1', format: '12', ww: 400, wl: 40 } };
export const DEFAULT_PREP = { on: false, dynamic: true, loc: 0, ma: 40, delay: 8, isd: 2, threshold: 120, diag: 4.1, localizer: true, voice: false, msg: 1, minDelay: false };
export const copy = (o) => JSON.parse(JSON.stringify(o));
export const mkGroup = (o = {}) => { const { ma, ...v } = o; return settle({ ...copy(DEFAULT_V), ...copy(v), ma: { ...DEFAULT_MA, ...ma } }, true); };
/* R1 has a field of view and a centre of its own. Every later recon says D for each of them, and has
   R1's, until it is given one: `dup` holds which, and the numbers are kept in step with R1's. */
export const SAME = ['dfov', 'rl', 'ap'];
export const mkRecon = (slot, o = {}) => ({ ...copy(DEFAULT_R), ...copy(o), film: { ...DEFAULT_R.film, ...o.film }, ...(slot > 1 ? { dup: Object.fromEntries(SAME.map((k) => [k, o.dup ? !!o.dup[k] : o[k] == null])) } : {}), slot });
export function followR1(recons) { for (const r of recons.slice(1)) for (const k of SAME) if (r.dup?.[k]) r[k] = recons[0][k]; return recons; }
// recon `slot` as the console shows it: one that is not enabled has R1's settings to start from, or those it had
export function reconAt(s, slot) {
  const on = s.recons.find((q) => q.slot === slot); if (on) return { r: on, on: true };
  const { dfov, rl, ap, dup, ...a } = s.recons[0], r = s.parked?.[slot] || mkRecon(slot, a); followR1([s.recons[0], r]); return { r, on: false };
}
export function enableRecon(s, slot, yes) {
  const { r, on } = reconAt(s, slot); if (on === yes || slot === s.recons[0].slot) return;
  if (yes) { s.recons.push(r); if (s.parked) delete s.parked[slot]; } else { (s.parked ||= {})[slot] = r; s.recons = s.recons.filter((q) => q !== r); }
}
// the part of a group a later recon covers: all of it, or what it was given that the group still scans
export function reconRange(v, slot) {
  const q = v.rec?.[slot], lo = Math.min(v.start, v.end), hi = Math.max(v.start, v.end), all = { from: v.start, to: v.end }; if (!q || isCine(v)) return all;
  const from = clamp(q.from ?? v.start, lo, hi), to = clamp(q.to ?? v.end, lo, hi); return Math.abs(from - to) < 1e-6 ? all : { from, to };
}
export const setReconRange = (v, slot, q) => { (v.rec ||= {})[slot] = { ...v.rec[slot], ...q }; };
export const reconImages = (v, r) => { if (isCine(v) || passesOf(v) > 1) return imagesOf(v); const q = reconRange(v, r.slot); return Math.round(Math.abs(q.to - q.from) / Math.max(r.interval, 0.1) + EPS) + 1; };

/* ---------------------------------------------------------------- DirectMPR (Auto Apps)
   Reformats made from a group's recon without asking for them afterwards. A group is Off, starts a
   session (`new`) or goes on with the one before it (`combine`): v.mpr[slot] = { session, batch }. A
   session has up to five batch protocols, each { name, film, auto, store, ... }. */
const B = (name, plane, thk, spacing, mode = 'Average', o = {}) => ({ name, plane, thk, spacing, mode, ...o });
export const BATCH = [B('2MM AVG CORONAL', 'coronal', 2, 2), B('2MM AVG SAGITTAL', 'sagittal', 2, 2), B('20MM AXIAL MIP', 'axial', 20, 5, 'MIP'), B('20MM CORONAL MIP', 'coronal', 20, 5, 'MIP'), B('2MM CORONAL', 'coronal', 2, 1), B('2MM SAGITTAL', 'sagittal', 2, 1),
  B('10MM CORONAL MIP', 'coronal', 10, 5, 'MIP'), B('10MM SAGITTAL MIP', 'sagittal', 10, 5, 'MIP'), B('Paddle Wheel', 'rotate', 5, 10), B('CT Abdomen1 Cor 3 Avg', 'coronal', 3, 2), B('CT Abdomen2 Sag 5 Avg', 'sagittal', 5, 2.5), B('CT C Spine1 Cor 3 Avg', 'coronal', 3, 2)];
export const RENDER = { Average: 'standard', 'Min-IP': 'minip', MIP: 'mip' };
export const MPR_BATCHES = 5, MPR_IMAGES = 2000;
export const mkBatch = (name) => ({ name, film: false, auto: false, store: false, camera: 'film1', format: '12', copies: 1, sheet: 'new' });
// reformats need a volume: not cine, not shuttled, and more than one image
export const canReformat = (v) => !isCine(v) && passesOf(v) === 1 && imagesPerPass(v) > 1;
// the group whose session group i belongs to, and that session
export function mprSession(groups, i, slot) { for (let k = i; k >= 0; k--) { const q = groups[k].mpr?.[slot]; if (!q) return null; if (q.session === 'new') return { first: k, batch: q.batch }; } return null; }
export const mprMembers = (groups, first, slot) => { const out = [first]; for (let k = first + 1; k < groups.length && groups[k].mpr?.[slot]?.session === 'combine'; k++) out.push(k); return out; };
// a group can go on with the session before it when it was scanned the same way, end to end with it
export function mprCombines(groups, i, slot) {
  const v = groups[i], a = groups[i - 1]; if (!a || !mprSession(groups, i - 1, slot) || !canReformat(v) || ['type', 'thk', 'interval', 'sfov', 'rot', 'tilt'].some((k) => a[k] !== v[k])) return false;
  const [al, ah, bl, bh] = [Math.min(a.start, a.end), Math.max(a.start, a.end), Math.min(v.start, v.end), Math.max(v.start, v.end)], gap = Math.max(bl - ah, al - bh), step = isHelical(v) ? v.interval : v.thk; return gap <= step + 0.01 && gap >= -step - 0.01;
}
// after any edit: a session that can no longer hold is off
export function settleMPR(groups) { groups.forEach((v, i) => { for (const slot in v.mpr || {}) if (!canReformat(v) || (v.mpr[slot].session === 'combine' && !mprCombines(groups, i, slot))) delete v.mpr[slot]; }); }
export const mprImages = (groups, first, slot, r) => mprMembers(groups, first, slot).reduce((n, k) => n + reconImages(groups[k], r), 0);
/* The planes of one batch: across the patient's outline { x, y, z: [lo, hi] mm, fov } at the spacing, centred on
   it, front to back or right to left; a rotation turns through a half circle about the middle of the outline. */
export function reformatPlan(b, box) {
  if (b.plane === 'rotate') { const n = b.count || Math.max(1, Math.round(180 / b.spacing)); return { from: 0, step: b.spacing, count: n, at: [(box.x[0] + box.x[1]) / 2, (box.y[0] + box.y[1]) / 2, 0] }; }
  const [lo, hi] = b.range || box[{ coronal: 'y', sagittal: 'x', axial: 'z' }[b.plane]], n = b.count || Math.max(1, Math.floor((hi - lo) / b.spacing + EPS) + 1), half = (n - 1) * b.spacing / 2, mid = (lo + hi) / 2, dir = b.plane === 'coronal' ? -1 : 1;   // x runs to the patient's left
  return { from: +(mid - dir * half).toFixed(3), step: dir * b.spacing, count: n };
}
// a reformat series takes the hundreds of the series it was made from: 200, 201... from series 2
export const reformatNumber = (series, used) => { let n = series * 100; while (used.includes(n)) n++; return n; };

/* ---------------------------------------------------------------- what the operator types
   A number, with its letter in front or behind (S40, 40i) where the value has a direction: dirs = [negative, positive].
   No letter keeps the side the value is on. `word`: a letter accepted by itself. null = not a value. */
export function parseEntry(text, { dirs, word, now = 0 } = {}) {
  const t = String(text).trim().toUpperCase(); if (word && t === word) return word;
  const m = t.match(/^([A-Z]?)\s*([+-]?)(\d+\.?\d*|\.\d+)\s*([A-Z]?)$/); if (!m || (m[1] && m[4])) return null; const c = m[1] || m[4], n = parseFloat(m[3]);
  if (!dirs) return c || m[2] === '-' ? null : n; if (c && !dirs.includes(c) || c && m[2]) return null;
  return (c ? c === dirs[0] : m[2] ? m[2] === '-' : now < 0) ? -n || 0 : n;
}

/* ---------------------------------------------------------------- the progress screen
   One bar per scout or group: a thin part (delay and breathing instruction) and a thick one (the scan), s. The
   axis shows a minute at most and moves on with the scan. */
export const progressAxis = (rows, t = 0) => { const total = Math.max(10, ...rows.map((r) => r.prep + r.scan)), span = Math.min(60, Math.ceil(total / 10 - EPS) * 10), from = total > 60 ? clamp(Math.floor((t - 50) / 10 + EPS) * 10, 0, Math.ceil((total - 60) / 10) * 10) : 0; return { total, span, from }; };
// how far along its bar a row is, from the part it is in
export const progressAt = (r, stage, t) => (stage === 'delay' ? clamp(t, 0, Math.max(0, r.prep - r.breath)) : stage === 'breath' ? r.prep - r.breath + clamp(t, 0, r.breath) : stage === 'scan' ? r.prep + r.scan * clamp(t / (r.anim || r.scan), 0, 1) : stage === 'done' ? r.prep + r.scan : 0);
export function mkSeries(o = {}) {
  const groups = (o.groups || [{}]).map(mkGroup); groups.forEach((g, i) => settle(g, i === 0));
  const first = groups[0], recons = (o.recons || [{}]).map((r, i) => mkRecon(r.slot || i + 1, { thk: first.thk, interval: isHelical(first) ? first.interval : first.thk, ...r })); followR1(recons);
  return { desc: o.desc || 'Series', ref: o.ref || 'SN', orient: 'Head First', pos: 'Supine', groups, recons, prep: { ...DEFAULT_PREP, ...o.prep }, flags: { autoScan: false, priority: false, seriesTransfer: false, autoStore: true, autoTransfer: false, doseTransfer: false, localizer: true, injector: false, ...o.flags }, iv: o.iv || null, oral: o.oral || null };
}
export const mkScout = (o = {}) => ({ start: 0, end: 400, kv: 120, ma: 20, plane: 0, voice: { msg: 1, lights: true, countdown: true }, ww: 650, wl: 50, ...o });

/* ---------------------------------------------------------------- the reference protocols
   Region.slot numbers; ranges in mm from the landmark on the model each is written for. */
export const REGIONS = ['Head', 'Orbit', 'Neck', 'Upper Extremity', 'Chest', 'Abdomen', 'Pelvis', 'Spine', 'Lower Extremity'];
const H = (start, end, thk, o = {}) => ({ type: 'Helical', start, end, thk, interval: thk, ...o }), A = (start, end, thk, o = {}) => ({ type: 'Axial', cov: 20, rot: 1, start, end, thk, sfov: 'Head', ...o });
const P = (id, name, subject, ref, scout, series, o = {}) => ({ id, name, subject, ref, scout, series, region: REGIONS[+id.split('.')[0] - 1], pop: 'Adult', emergency: false, notify: { ctdi: null, dlp: null }, ...o });
const man = (manual) => ({ auto: false, manual }), auto = (min, max, ni, smart = false) => ({ min, max, ni, ref: ni, smart });
const brain = { kernel: 'Stnd', ww: 80, wl: 40, dfov: 25 }, bone = { kernel: 'Bone Plus', ww: 2500, wl: 480 }, lung = { kernel: 'Lung', ww: 1500, wl: -600 }, soft = { kernel: 'Stnd', ww: 400, wl: 40 };
const CTA = { ...soft, ww: 700, wl: 150, thk: 0.625, interval: 0.625, asir: 50, mode: 'Plus', iq: true };
export const LIBRARY = [
  P('1.1', 'Routine Head', 'skull', 'OM', [-150, 80], [{ desc: 'Routine Head', groups: [A(20, -140, 5, { ma: man(280) })], recons: [brain, { ...bone, slot: 2 }] }]),
  P('1.2', 'Head Helical', 'skull', 'OM', [-150, 80], [{ desc: 'Head Helical', groups: [H(20, -135, 2.5, { cov: 20, pitch: 33 / 64, rot: 0.8, sfov: 'Head', ma: man(220) })], recons: [brain, { ...bone, slot: 2 }] }]),
  P('1.3', 'Trauma Head', 'skull', 'OM', [-150, 80], [{ desc: 'Trauma Head', groups: [H(40, -135, 2.5, { cov: 20, pitch: 63 / 64, rot: 0.6, sfov: 'Head', ma: man(300) })], recons: [brain, { ...bone, slot: 2 }] }], { emergency: true }),
  P('1.4', 'Head Perfusion', 'skull', 'OM', [-150, 80], [{ desc: 'Head Perfusion', groups: [{ type: 'Cine', start: -60, end: -20, thk: 5, cov: 40, rot: 1, cineDur: 8, kv: 80, sfov: 'Head', ma: man(150), prep: 5 }], recons: [brain], iv: 'Iodinated 350' }]),
  P('2.1', 'Orbits', 'skull', 'OM', [-150, 80], [{ desc: 'Orbits', groups: [H(25, -35, 1.25, { cov: 20, pitch: 33 / 64, rot: 0.8, sfov: 'Head', ma: man(180) })], recons: [{ ...soft, dfov: 18 }, { ...bone, slot: 2 }] }]),
  P('3.1', 'Soft Tissue Neck', 'headneck', 'SN', [-270, 20], [{ desc: 'Soft Tissue Neck', groups: [H(-200, 20, 2.5, { sfov: 'Large Body', ma: auto(100, 400, 11.5) })], recons: [{ ...soft, dfov: 22 }] }]),
  P('3.4', 'Neck & Head CTA', 'headneck', 'SN', [-350, 20], [{ desc: 'Neck & Head CTA Phase 1 SS50', groups: [H(20, -340, 0.625, { sfov: 'Small Body', ma: auto(120, 620, 13.8) }), H(-185, -340, 0.625, { sfov: 'Small Body', ma: auto(100, 300, 14), prep: 5 }), H(-340, -185, 0.625, { sfov: 'Small Body', ma: auto(100, 300, 15.8), prep: 5 }), H(-185, -340, 0.625, { sfov: 'Small Body', ma: auto(100, 300, 15.8), prep: 5 })], recons: [{ ...CTA, dfov: 25 }, { ...soft, thk: 2.5, interval: 2.5, slot: 2 }], prep: { on: true, loc: 15, threshold: 100 }, iv: 'Iodinated 350', flags: { autoScan: true } }]),
  P('3.5', 'Trauma C-Spine', 'headneck', 'SN', [-270, 20], [{ desc: 'Trauma C-Spine', groups: [H(-200, 15, 1.25, { cov: 20, rot: 0.6, sfov: 'Large Body', ma: auto(100, 500, 14) })], recons: [{ ...bone, dfov: 18 }, { ...soft, slot: 2 }] }], { emergency: true }),
  P('4.1', 'Wrist and Hand', 'hand', 'AJ', [-190, 60], [{ desc: 'Wrist and Hand', groups: [H(-175, 40, 0.625, { cov: 20, pitch: 33 / 64, sfov: 'Small Head', ma: man(80) })], recons: [{ ...bone, dfov: 14 }, { ...soft, slot: 2 }] }]),
  P('4.2', 'Elbow', 'upperextremity', 'AJ', [-150, 150], [{ desc: 'Elbow', groups: [H(-60, 60, 0.625, { cov: 20, pitch: 33 / 64, sfov: 'Small Body', ma: man(120) })], recons: [{ ...bone, dfov: 16 }] }]),
  P('5.1', 'Routine Chest', 'chest', 'SN', [-40, 300], [{ desc: 'Routine Chest', groups: [H(-20, 270, 5, { pitch: 88 / 64, rot: 0.5, ma: auto(80, 400, 14) })], recons: [{ ...soft, dfov: 38 }, { ...lung, thk: 2.5, interval: 2.5, slot: 2 }] }]),
  P('5.2', 'Chest, High Resolution', 'chest', 'SN', [-40, 300], [{ desc: 'High Resolution Chest', groups: [H(-20, 270, 1.25, { rot: 0.5, hiRes: true, ma: auto(80, 400, 20) })], recons: [{ ...lung, kernel: 'HD Lung', dfov: 38 }] }]),
  P('5.3', 'Pulmonary Embolism CTA', 'chest', 'SN', [-40, 300], [{ desc: 'PE CTA', groups: [H(265, -15, 1.25, { rot: 0.5, ma: auto(120, 600, 14) })], recons: [{ ...CTA, thk: 1.25, interval: 1.25, dfov: 36 }, { ...lung, slot: 2 }], prep: { on: true, loc: 95, delay: 5, isd: 1.5, threshold: 120 }, iv: 'Iodinated 350', flags: { autoScan: true, injector: true } }]),
  P('5.12', 'Cardiac CTA', 'chest', 'SN', [-40, 300], [{ desc: 'Cardiac CTA', groups: [{ type: 'Cardiac', cardiac: 'segment', start: 80, end: 220, thk: 0.625, interval: 0.625, rot: 0.35, cov: 40, sfov: 'Medium Body', ma: man(550) }], recons: [{ ...CTA, dfov: 25 }], prep: { on: true, loc: 95, delay: 10, isd: 2, threshold: 110 }, iv: 'Iodinated 350', flags: { autoScan: true, injector: true } }]),
  P('6.1', 'Routine Abdomen', 'chestabdopelvis', 'XY', [-50, 300], [{ desc: 'Routine Abdomen', groups: [H(-30, 250, 5, { pitch: 88 / 64, ma: auto(100, 500, 12.5) })], recons: [{ ...soft, dfov: 40 }] }]),
  P('6.2', 'Abdomen, 3 Phase', 'chestabdopelvis', 'XY', [-50, 400], [{ desc: 'Abdomen 3 Phase', groups: [H(-30, 250, 2.5, { ma: auto(100, 500, 12.5) }), H(-30, 250, 2.5, { ma: auto(100, 500, 12.5), prep: 20 }), H(-30, 250, 2.5, { ma: auto(100, 500, 12.5), prep: 60 })], recons: [{ ...soft, dfov: 40 }], prep: { on: true, loc: 30, delay: 12, threshold: 120 }, iv: 'Iodinated 350', flags: { autoScan: true, injector: true } }]),
  P('6.3', 'Trauma Chest/Abd/Pelvis', 'chestabdopelvis', 'SN', [-80, 640], [{ desc: 'Trauma Chest/Abd/Pelvis', groups: [H(-40, 625, 2.5, { pitch: 88 / 64, rot: 0.5, ma: auto(120, 600, 13), prep: 60 })], recons: [{ ...soft, dfov: 42 }, { ...lung, slot: 2 }, { ...bone, slot: 3 }], iv: 'Iodinated 350', flags: { injector: true } }], { emergency: true }),
  P('7.1', 'Routine Pelvis', 'chestabdopelvis', 'IC', [-40, 260], [{ desc: 'Routine Pelvis', groups: [H(-10, 235, 5, { pitch: 88 / 64, ma: auto(100, 500, 13) })], recons: [{ ...soft, dfov: 40 }, { ...bone, slot: 2 }] }]),
  P('8.1', 'Lumbar Spine', 'chestabdopelvis', 'IC', [-180, 120], [{ desc: 'Lumbar Spine', groups: [H(-150, 90, 1.25, { cov: 20, rot: 0.8, ma: auto(120, 600, 15) })], recons: [{ ...bone, dfov: 18, ap: -40 }, { ...soft, slot: 2 }] }]),
  P('9.1', 'Knee', 'lowerextremity', 'KN', [-150, 150], [{ desc: 'Knee', groups: [H(-60, 60, 0.625, { cov: 20, pitch: 33 / 64, sfov: 'Small Body', ma: man(120) })], recons: [{ ...bone, dfov: 18 }, { ...soft, slot: 2 }] }]),
  P('9.2', 'Ankle and Foot', 'foot', 'AJ', [-120, 100], [{ desc: 'Ankle and Foot', groups: [H(-60, 90, 0.625, { cov: 20, pitch: 33 / 64, sfov: 'Small Body', ma: man(100) })], recons: [{ ...bone, dfov: 22 }] }]),
  P('8.2', 'Trauma Whole Spine', 'wholebody', 'SN', [-80, 540], [{ desc: 'Trauma Whole Spine', groups: [H(-70, 500, 2.5, { pitch: 63 / 64, rot: 0.5, ma: auto(120, 600, 13) })], recons: [{ ...bone, dfov: 22, ap: -40 }, { ...soft, slot: 2 }] }], { emergency: true }),
  P('5.1', 'Child Chest', 'pediatric', 'SN', [-60, 200], [{ desc: 'Child Chest', groups: [H(-25, 155, 2.5, { rot: 0.4, pitch: 88 / 64, kv: 80, sfov: 'Ped Body', ma: auto(90, 250, 10) })], recons: [{ ...soft, dfov: 28 }, { ...lung, slot: 2 }] }], { pop: 'Pediatric' }),
  P('6.1', 'Child Abdomen/Pelvis', 'pediatric', 'XY', [-60, 380], [{ desc: 'Child Abdomen/Pelvis', groups: [H(-45, 350, 2.5, { rot: 0.4, pitch: 88 / 64, kv: 100, sfov: 'Ped Body', ma: auto(90, 250, 10) })], recons: [{ ...soft, dfov: 28 }] }], { pop: 'Pediatric' }),
  P('1.1', 'Child Head', 'pediatric', 'OM', [-120, 90], [{ desc: 'Child Head', groups: [A(20, -95, 5, { rot: 0.5, sfov: 'Ped Head', kv: 100, ma: man(200) })], recons: [brain] }], { pop: 'Pediatric' }),
];
/* The protocol list: fifteen numbered places to a page, a protocol in the place its number says. A list
   that can be added to (`spare`) always has an empty place left. */
export const PER_PAGE = 15;
export const placeOf = (p) => +p.id.split('.')[1];
export function protocolPage(list, region, page = 0, spare = false) {
  const n = REGIONS.indexOf(region) + 1, top = Math.max(0, ...list.map(placeOf)), pages = Math.max(1, Math.ceil((top + (spare ? 1 : 0)) / PER_PAGE)), at = clamp(page, 0, pages - 1);
  return { page: at, pages, rows: Array.from({ length: PER_PAGE }, (_, i) => { const id = `${n}.${at * PER_PAGE + i + 1}`; return { id, p: list.find((q) => q.id === id) || null }; }) };
}
export function freePlace(list, region) { const n = REGIONS.indexOf(region) + 1; let i = 1; while (list.some((p) => p.id === `${n}.${i}`)) i++; return `${n}.${i}`; }
export const libKey = (p) => (p.pop === 'Pediatric' ? 'P' : '') + p.id + (p.user ? 'u' : '');

/* ---------------------------------------------------------------- the day's list: one patient, invented */
export const SCHEDULE = [
  ['7002', 'QUILL, MARLOW (GENERATED NAME)', 'A-20412', 'CT Chest without contrast', 'RP-312', '09:00', '1974-11-23', 'O', 82, 176, '5.1'],
].map(([id, name, acc, proc, rp, time, birth, sex, kg, cm, protocol]) => ({ id, name, accession: acc, procedure: proc, rp, time, birth, sex, kg, cm, protocol, status: 'N', his: true, referring: '', radiologist: '', history: '' }));
export const NEW_PATIENT = { id: '5', name: 'SIM, PATIENT', accession: '', description: '', birth: '', sex: 'O', kg: '', cm: '', referring: '', radiologist: '', operator: '', history: '' };
export const FIRST_EXAM = 44634;
export const traumaName = (d) => { const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}/${p(d.getMonth() + 1)}/${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())} CT1`; };
export const LANGUAGES = [['en', 'English', ['Breathe in and hold your breath', 'You may breathe'], ['Breathe out and hold your breath', 'You may breathe'], ['Do not move, do not swallow', 'You may relax']],
  ['fr', 'French', ['Inspirez et ne respirez plus', 'Respirez'], ['Expirez et ne respirez plus', 'Respirez'], ['Ne bougez pas, n’avalez pas', 'Relâchez']],
  ['es', 'Spanish', ['Tome aire y no respire', 'Respire'], ['Suelte el aire y no respire', 'Respire'], ['No se mueva, no trague', 'Relájese']],
  ['de', 'German', ['Einatmen und Luft anhalten', 'Weiteratmen'], ['Ausatmen und Luft anhalten', 'Weiteratmen'], ['Nicht bewegen, nicht schlucken', 'Entspannen']],
  ['it', 'Italian', ['Inspiri e trattenga il respiro', 'Respiri'], ['Espiri e trattenga il respiro', 'Respiri'], ['Non si muova, non deglutisca', 'Si rilassi']],
  ['pt', 'Portuguese', ['Inspire e prenda a respiração', 'Respire'], ['Expire e prenda a respiração', 'Respire'], ['Não se mexa, não engula', 'Relaxe']],
  ['pl', 'Polish', ['Wdech i nie oddychać', 'Oddychać'], ['Wydech i nie oddychać', 'Oddychać'], ['Nie ruszać się, nie połykać', 'Rozluźnić się']],
  ['ja', 'Japanese', ['息を吸って、止めてください', '楽にしてください'], ['息を吐いて、止めてください', '楽にしてください'], ['動かないでください', '楽にしてください']],
  ['zh', 'Chinese', ['吸气，屏住呼吸', '可以呼吸了'], ['呼气，屏住呼吸', '可以呼吸了'], ['请不要动', '可以放松了']]];

/* ---------------------------------------------------------------- when and where each image is taken
   positions (mm) and times (s from the first) of every image in the order they are acquired; the first
   `perPass` of them are one pass over the range. */
export function acquisition(v) {
  const n = imagesPerPass(v), dir = v.end >= v.start ? 1 : -1, positions = [], times = [], ipr = perRotation(v);
  const couch = [];
  if (isCine(v)) { for (let k = 0; k < cineRotations(v); k++) for (let i = 0; i < n; i++) { positions.push(v.start + i * v.thk); times.push(k * v.rot); couch.push(v.start + (v.cov - v.thk) / 2); } return { positions, times, couch, perPass: n, total: cineRotations(v) * v.rot }; }
  const helical = isHelical(v), sched = helical ? null : axialSchedule(v), lead = helical ? (v.overMM || 0) / 2 / Math.max(speedSec(v), EPS) : 0, one = helical ? rangeMM(v) / Math.max(speedSec(v), EPS) + 2 * lead : sched.total, turn = 1;   // lead: the run-up a scanner that says so counts in its scan time
  for (let p = 0; p < passesOf(v); p++) for (let j = 0; j < n; j++) {
    const i = p % 2 ? n - 1 - j : j, k = Math.floor(j / ipr);
    positions.push(v.start + dir * i * (helical ? v.interval : v.thk)); times.push(p * (one + turn) + (helical ? lead + j * v.interval / speedSec(v) : sched[k]));
    couch.push(helical ? positions.at(-1) : v.start + dir * ((p % 2 ? sched.length - 1 - k : k) * v.cov + (v.cov - v.thk) / 2));
  }
  return { positions, times, couch, perPass: n, total: passesOf(v) * one + (passesOf(v) - 1) * turn };
}
// the group as its scan data is kept: images as close and as thin as the finest recon asks for
export function finest(v, recons) {
  if (isCine(v) || passesOf(v) > 1) return v;
  const least = v.minStep || 0, thk = Math.max(least, Math.min(v.thk, ...recons.map((r) => r.thk))); return isHelical(v) ? { ...v, interval: Math.max(least, Math.min(v.interval, ...recons.map((r) => r.interval))) } : { ...v, thk, interval: v.cov };
}
/* ---------------------------------------------------------------- the image: kernel and iterative blend
   A kernel sharpens (or softens) against the local mean; the iterative blend takes out noise where a
   pixel is close to its neighbours and leaves an edge alone. Values are attenuation, NaN = no data. */
const SHARP = { Soft: -0.7, Stnd: 0, Detail: 0.35, Chest: 0.25, Lung: 1, Bone: 1.2, 'Bone Plus': 1.6, Edge: 2.2, 'HD Stnd': 0.3, 'HD Detail': 0.6, 'HD Lung': 1.3, 'HD Bone': 1.5, 'HD Bone Plus': 1.9, 'HD Ultra': 2.3, 'HD Edge': 2.6,
  FC03: -0.4, FC05: 0.5, FC12: 0, FC14: 0.4, FC18: 0, FC26: 0, FC30: 1.2, FC43: 0.25, FC52: 1, FC56: 1.5, FC81: 1.8 };
export function imageFilter(src, w, h, { kernel = 'Stnd', asir = 0 }, muW) {
  const a = SHARP[kernel] || 0; let out = src;
  if (asir) {
    const s2 = 2 * Math.pow(0.045 * muW * (1 + Math.max(0, a)), 2), q = new Float32Array(w * h), b = Math.min(1, asir / 100);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const v = src[y * w + x]; if (Number.isNaN(v)) { q[y * w + x] = NaN; continue; } let sum = 0, n = 0;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const yy = y + dy, xx = x + dx; if (yy < 0 || yy >= h || xx < 0 || xx >= w) continue; const u = src[yy * w + xx]; if (Number.isNaN(u)) continue; const k = Math.exp(-(u - v) * (u - v) / s2); sum += k * u; n += k; }
      q[y * w + x] = v + b * (sum / n - v);
    } out = q;
  }
  if (!a) return out;
  const r = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const v = out[y * w + x]; if (Number.isNaN(v)) { r[y * w + x] = NaN; continue; } let sum = 0, n = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const yy = y + dy, xx = x + dx; if (yy < 0 || yy >= h || xx < 0 || xx >= w) continue; const u = out[yy * w + xx]; if (!Number.isNaN(u)) { sum += u; n++; } }
    r[y * w + x] = v + a * (v - sum / n);
  } return r;
}
// the reconstructed volume that serves every recon of a group: centred on the first, wide enough for all
export function volumeFor(recons, sfovMM) {
  const a = recons[0]; let fov = a.dfov * 10;
  for (const r of recons) fov = Math.max(fov, 2 * Math.hypot(r.rl - a.rl, r.ap - a.ap) + r.dfov * 10);
  return { fov: Math.min(fov, sfovMM), rl: a.rl, ap: a.ap };
}

/* A side handle of the scan box dragged by d (low = the left or top one): both sides move about the centre, or
   with `one` only the side that is held. min and most limit half of the width. Returns the two sides. */
export function crossResize(l, r, low, d, { one = false, centre = (l + r) / 2, min = 0, most = Infinity } = {}) {
  const w = (r - l) / 2, clip = (h) => Math.max(min, Math.min(most, h));
  if (one) { const h = clip(w + (low ? -d : d) / 2); return low ? [r - 2 * h, r] : [l, l + 2 * h]; }
  const h = clip(low ? centre - (l + d) : r + d - centre); return [centre - h, centre + h];
}
