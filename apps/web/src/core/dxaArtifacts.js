/* DXA: WHAT LIES OVER THE BONE THAT IS NOT BONE, AND BONE THAT IS NOT AS IT WAS (pure).
   Two kinds. What stays: rods and screws, cement, a crushed vertebra, arthritis. The level it is in is left
   out of the result. And what can be taken away: a buckle, a piercing, coins, or a tablet or barium that a
   few days will clear. Then the scan is made again without it.
   Everything here goes into the RAYS, as so many centimetres of a material at (x, z), or, for a crushed
   vertebra, as bone packed into less height. The solve and the analysis are the usual ones, so a wrong
   number on the report is wrong for the reason it is in a clinic: metal in the beam is solved as bone. */
import { BodyMaterials as M } from './materials.js';

/* NIST mass attenuation, cm2/g, at the two effective energies (40 and 70 keV; 70 read off between 60 and 80
   on log axes). Titanium is the app's own. */
const IRON = [3.629, 0.826], CALCITE = [0.881, 0.298];                                    // CaCO3 by its elements
const lin = (m, rho) => m.map((v) => v * rho);
const MATS = {
  titanium: () => [M.muById(M.idByName.Titanium, 40), M.muById(M.idByName.Titanium, 70)],
  steel: () => lin(IRON, 7.9), coin: () => lin(IRON, 10.5),                               // (cupronickel: denser, and stops a little more)
  tablet: () => lin(CALCITE, 2.1),
  // bone cement: PMMA with barium sulphate in it so that it shows, 0.28 g of barium to the cm3
  cement: () => [0.25 + 280 * M.muBariumPerConc(40), 0.21 + 280 * M.muBariumPerConc(70)],
  barium: () => [55 * M.muBariumPerConc(40), 55 * M.muBariumPerConc(70)],
  // new bone: the edges and joints of an arthritic level
  bone: () => [M.muById(M.idByName['Cortical bone'], 40), M.muById(M.idByName['Cortical bone'], 70)],
};
/* The detector's reach, in attenuation lengths: past it nothing arrives at either energy, the two channels
   read the same, and the solve gives no bone at all. So a screw seen end on is BLACK, and a rod lying across
   the beam white. */
export const REACH = 14;
export const SQUASH = 0.76;                                                                // a crushed body's height, of what it was

/* The parts, in centimetres about the spine: `at(level, f)` is the height a fraction f of the way up a level
   (0 its lower disc, 1 its upper), x is across from the spine's middle (+ toward the patient's right). */
const rods = (at) => [-1, 1].flatMap((s) => [
  { k: 'rod', x0: s * 1.75, z0: at('L4', 0.72), x1: s * 1.95, z1: at('L4', -0.62), r: 0.3, m: 'titanium' },
  ...[at('L4', 0.56), at('L4', -0.44)].flatMap((z) => [{ k: 'disc', x: s * 1.8, z, r: 0.36, t: 4.4, m: 'titanium' }, { k: 'disc', x: s * 1.8, z, r: 0.68, t: 0.7, m: 'titanium' }])]);
const cement = (at) => [[-0.95, 0.5, 1.15, 0.95], [0.85, 0.46, 1.2, 0.85], [0.05, 0.36, 0.8, 0.55], [1.5, 0.66, 0.45, 0.4]].map(([x, f, rx, rz]) => ({ k: 'ell', x, z: at('L1', f), rx, rz, t: 0.62, m: 'cement' }));
const joints = (at) => [-1, 1].flatMap((s) => [
  { k: 'ell', x: s * 1.75, z: at('L3', 0.12), rx: 0.95, rz: 1.0, t: 1.5, m: 'bone' }, { k: 'ell', x: s * 1.7, z: at('L3', 0.8), rx: 0.85, rz: 0.75, t: 1.25, m: 'bone' },
  { k: 'ell', x: s * 2.2, z: at('L3', 0.03), rx: 0.75, rz: 0.32, t: 1.1, m: 'bone' }]).concat({ k: 'ell', x: 0, z: at('L3', 0.05), rx: 2.3, rz: 0.24, t: 0.7, m: 'bone' });
/* levels: whose number it spoils. off: it can be taken away. say: as the exam's panel names it. */
export const ARTIFACTS = {
  rods: { label: 'Rods and screws, L4–L5', say: 'screws', levels: ['L4'], parts: rods },
  cement: { label: 'Cement in L1', say: 'cement', levels: ['L1'], parts: cement },
  crush: { label: 'Compression fracture of L1', say: 'a compression fracture', levels: ['L1'], squash: 'L1' },
  arthritis: { label: 'Arthritis at L3', say: 'arthritis', levels: ['L3'], parts: joints },
  buckle: { label: 'Belt buckle', say: 'a belt buckle', off: true, levels: ['L4'], parts: (at) => [{ k: 'frame', x: 0.4, z: at('L4', 0.1), w: 4.4, h: 3.4, b: 0.42, t: 0.3, m: 'steel' }, { k: 'rod', x0: -1.6, z0: at('L4', 0.1), x1: 2.5, z1: at('L4', 0.14), r: 0.17, m: 'steel' }] },
  piercing: { label: 'Navel piercing', say: 'a navel piercing', off: true, levels: ['L3'], parts: (at) => [{ k: 'rod', x0: -0.2, z0: at('L3', 0.52), x1: -0.05, z1: at('L3', 0.22), r: 0.1, m: 'steel' }, { k: 'ell', x: -0.2, z: at('L3', 0.56), rx: 0.27, rz: 0.27, t: 0.54, m: 'steel' }, { k: 'ell', x: -0.04, z: at('L3', 0.17), rx: 0.42, rz: 0.42, t: 0.6, m: 'steel' }] },
  coins: { label: 'Coins in the left pocket', say: 'coins', off: true, many: true, hip: 'hipL', levels: ['Total'], parts: (at, tr) => (tr ? [{ k: 'disc', x: tr.x - 5.7, z: tr.z - tr.up * 3.5, r: 1.2, t: 0.19, m: 'coin' }, { k: 'disc', x: tr.x - 5.3, z: tr.z - tr.up * 5.7, r: 0.95, t: 0.17, m: 'coin' }] : []) },
  tablets: { label: 'Calcium tablets in the bowel', say: 'calcium tablets', off: true, many: true, levels: ['L3', 'L2'], parts: (at) => [{ k: 'ell', x: 1.2, z: at('L3', 0.6), rx: 0.95, rz: 0.5, t: 0.8, m: 'tablet' }, { k: 'ell', x: 0.1, z: at('L2', 0.25), rx: 0.5, rz: 0.95, t: 0.8, m: 'tablet' }] },
  barium: { label: 'Barium in the bowel', say: 'barium', off: true, levels: ['L3', 'L4'], parts: (at) => [[-5.6, 'L2', 0.4, 1.0, 1.3], [-5.2, 'L3', 0.5, 0.95, 1.2], [-4.2, 'L4', 0.95, 1.2, 0.8], [-2.4, 'L4', 0.8, 1.2, 0.85], [-0.4, 'L3', 0.05, 1.25, 0.8], [1.7, 'L3', 0.2, 1.2, 0.85], [3.7, 'L3', 0.35, 1.15, 0.9], [5.3, 'L3', 0.8, 0.95, 1.3]].map(([x, l, f, rx, rz]) => ({ k: 'ell', x, z: at(l, f), rx, rz, t: 2.1, m: 'barium' })) },
};

// how much of a part a ray at (x, z) goes through, cm
function through(p, x, z) {
  if (p.k === 'disc') return (x - p.x) ** 2 + (z - p.z) ** 2 <= p.r * p.r ? p.t : 0;
  if (p.k === 'ell') { const q = 1 - ((x - p.x) / p.rx) ** 2 - ((z - p.z) / p.rz) ** 2; return q > 0 ? p.t * Math.sqrt(q) : 0; }
  if (p.k === 'frame') { const a = Math.abs(x - p.x), b = Math.abs(z - p.z); return a <= p.w / 2 && b <= p.h / 2 && (a >= p.w / 2 - p.b || b >= p.h / 2 - p.b) ? p.t : 0; }
  const dx = p.x1 - p.x0, dz = p.z1 - p.z0, t = Math.max(0, Math.min(1, ((x - p.x0) * dx + (z - p.z0) * dz) / (dx * dx + dz * dz))), d2 = (x - p.x0 - t * dx) ** 2 + (z - p.z0 - t * dz) ** 2;
  return d2 < p.r * p.r ? 2 * Math.sqrt(p.r * p.r - d2) : 0;
}
/* Where the ones that can be seen on the patient lie, for the room to show: { k, x, z }. */
export function seen(keys, L) {
  const at = (l, f) => (L[l] ? L[l][0] + (L[l][1] - L[l][0]) * f : NaN);
  return keys.filter((k) => k === 'buckle' || k === 'piercing').map((k) => { const p = ARTIFACTS[k].parts(at).find((q) => q.k !== 'rod'); return { k, x: p.x, z: p.z }; }).filter((p) => Number.isFinite(p.z));
}
/* What a study counts that it should not: the artifacts whose levels are still in its result. */
export function spoils(e) {
  const l = new Set((e?.rois || []).filter((r) => !r.out).map((r) => r.label));
  return (e?.art || []).map((k) => ({ k, ...ARTIFACTS[k] })).filter((a) => (a.hip || 'spine') === e.region).map((a) => ({ k: a.k, say: a.say, off: !!a.off, many: !!a.many, levels: a.levels.filter((q) => l.has(q)) })).filter((a) => a.levels.length);
}
/* What a list of them does to a scan. L: the levels as measured on this patient, { L4: [lower, upper], ... },
   heights in the patient's own frame, with `up` (+1 or -1) the way to the head; tr: the left trochanter.
     over(x, z)   the attenuation they add, [low, high], or null
     from(z)      the height the ray at z really passes through (a crushed body brings down all above it)
     gain(z)      how much more bone there is in it for that */
export function overlay(keys, L, up, tr = null) {
  const list = keys.map((k) => ARTIFACTS[k]).filter(Boolean); if (!list.length) return null;
  const at = (l, f) => (L[l] ? L[l][0] + (L[l][1] - L[l][0]) * f : NaN), sq = list.find((a) => a.squash)?.squash, S = sq && L[sq], h = S ? Math.abs(S[1] - S[0]) : 0;
  // (what is in the patient comes down with the bone; what lies on them does not know)
  const parts = list.flatMap((a) => (a.parts ? a.parts(at, tr) : [])).filter((p) => Number.isFinite(p.z ?? p.z0)).map((p) => ({ ...p, mu: MATS[p.m]() }));
  const v = (z) => up * (z - S[0]);
  return {
    parts,
    from: S ? (z) => { const d = v(z); return d <= 0 ? z : S[0] + up * (d < SQUASH * h ? d / SQUASH : d + (1 - SQUASH) * h); } : (z) => z,
    gain: S ? (z) => { const d = v(z); return d > 0 && d < SQUASH * h ? 1 / SQUASH : 1; } : () => 1,
    over(x, z) { let lo = 0, hi = 0; for (const p of parts) { const t = through(p, x, z); if (t) { lo += t * p.mu[0]; hi += t * p.mu[1]; } } return lo ? [lo, hi] : null; },
  };
}
