/* THE X-RAY FILM'S RADIOGRAPHS, cast by the app's own ray-caster (not bundled: run it with node).

     node scripts/build-anim-xray.mjs            # -> apps/web/public/anim/xr_*.png and xray.json (about a minute)
     node scripts/build-anim-xray.mjs hand       # one group (its manifest printed, not written)

   Each picture is a shipped voxel model, with the Protocol Trainer's own pathology (core/pathology.js)
   stamped into its tissue where there is any, cast at a real exam's kV and SID through the console's
   spectrum, detector noise, automatic rescaling and display curve. Each group is one sheet of equal
   tiles, 8-bit grey, and an entry in xray.json: { file, cols, w, h, tiles: { name: index } }. */
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { png } from './build-anim-mri-tools.mjs';
import { VoxelPhantom, muOverBins } from '../apps/web/src/core/voxelPhantom.js';
import { Spectrum } from '../apps/web/src/core/spectrum.js';
import { computeRescale } from '../apps/web/src/core/displayWindow.js';
import { boxBlurMasked, latitudeImage, equalisedSignal } from '../apps/web/src/core/equalise.js';
import { makeCtx, stampPathology, undoPathology } from '../apps/web/src/core/pathology.js';

const APP = new URL('../apps/web/', import.meta.url), OUT = new URL('public/anim/', APP);
const json = (f) => JSON.parse(readFileSync(new URL(`src/data/${f}.json`, APP), 'utf8'));
const LM = json('landmarks'), CP = json('centring'), JT = json('joints'), LUTS = json('luts').luts;
const ROLLED = new Set(['chestabdopelvis', 'headneck']);          // app.js ROLLED_180

// seeded unit Gaussian noise: the same film every bake
let seed = 1;
const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return (seed + 0.5) / 4294967296; };
const gauss = () => Math.sqrt(-2 * Math.log(rnd())) * Math.cos(2 * Math.PI * rnd());

export function open(sub) {
  const h = JSON.parse(readFileSync(new URL(`public/models/${sub}/${sub}.model.json`, APP), 'utf8'));
  const vol = { data: new Uint8Array(readFileSync(new URL(`public/models/${sub}/${h.volume}`, APP))), dims: h.dims, spacingMM: h.spacing };
  const ctx = makeCtx(sub, vol, { landmarks: LM[sub] || {}, centring: CP[sub] || {}, joints: JT[sub] || {}, flips: ROLLED.has(sub) ? [false, false, false] : [true, true, false] });
  const half = h.dims.map((n, a) => n * h.spacing[a] / 20);
  // the volume in its own frame, its middle at the origin (cm)
  const ph = new VoxelPhantom({ dims: h.dims, vs: h.spacing.map((s) => s / 10), data: vol.data });
  return { sub, vol, ctx, half, ph, at: (name) => ctx.point(name).map((v, a) => v - half[a]) };
}
const add = (a, b, k = 1) => a.map((v, i) => v + k * b[i]);
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => { const l = Math.hypot(...a); return a.map((v) => v / l); };

/* A film. c: the point the central ray goes through (cm, volume frame); beam: its direction, tube to
   receptor; up: the top of the picture; size [w, h] cm at the receptor; n: pixels across. right: which
   way the picture's right is, when it is not beam x up's (a film hung as if facing the patient).
   gap: from c to the receptor. photons: per open-field pixel (the noise). */
export function film(M, { c, beam, up, right = null, size, n, sid = 100, gap = 5, kv = 60, photons = 40000, lut = 'bone', noise = true, win = null, raw = false }) {
  const d = unit(beam), U = right ? unit(right) : unit(cross(d, up)), V = unit(up);      // U: the picture's right
  const nx = n, ny = Math.round(n * size[1] / size[0]), px = size[0] / nx;
  const det = add(c, d, gap), src = add(det, d, -sid), sp = Spectrum.make(kv), mu = muOverBins(sp.bins), nm = mu.length;
  const E = sp.bins, sig = new Float32Array(nx * ny), T = new Float32Array(nx * ny), mask = new Uint8Array(nx * ny).fill(1);
  const ids = new Int32Array(nm), len = new Float64Array(nm);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const p = add(add(det, U, (i + 0.5 - nx / 2) * px), V, (ny / 2 - j - 0.5) * px), v = p.map((q, a) => q - src[a]), L = Math.hypot(...v), dir = v.map((q) => q / L);
    const path = M.ph.trace(src, dir, L); let k = 0, t = 0;
    for (let m = 1; m < nm; m++) if (path[m]) { ids[k] = m; len[k++] = path[m]; }
    for (let b = 0; b < E.length; b++) { let e = 0; for (let q = 0; q < k; q++) e += mu[ids[q]][b] * len[q]; t += E[b].w * Math.exp(-e); }
    T[j * nx + i] = t * (sid / L) ** 2;
  }
  for (let k = 0; k < T.length; k++) { const N = T[k] * photons; sig[k] = noise ? Math.max(0, N + gauss() * Math.sqrt(N + 1 + 225)) / photons : T[k]; }
  if (raw) return { nx, ny, sig: T };
  return develop(sig, nx, ny, mask, lut, win);
}
/* The console's display (app.js renderRadiograph): the log tone with its detail or its equalisation,
   rescaled to the anatomy, through the exam's curve. win: another film's window (a pair to compare). */
function develop(sig, nx, ny, mask, name, win) {
  const lut = LUTS[name], a = 40, den = Math.log(1 + a); let mx = 0; for (const s of sig) mx = Math.max(mx, s);
  const lat = lut.latitude, eq = lat?.voi ? null : lat;
  const rs = win || computeRescale(eq ? equalisedSignal(sig, nx, ny, mask, null, eq) : sig, mask, lut, {}, nx, eq ? mx : 0);
  let base;
  if (eq) base = latitudeImage(sig, nx, ny, mask, mx, eq, null);
  else {
    base = Float32Array.from(sig, (s) => 1 - Math.log(1 + a * s / mx) / den);
    if (lut.detail !== false) {
      const R = Math.max(nx, ny), B1 = boxBlurMasked(base, mask, nx, ny, Math.max(1, Math.round(0.006 * R))), B2 = boxBlurMasked(base, mask, nx, ny, Math.max(2, Math.round(0.03 * R)));
      base = base.map((v, k) => B2[k] + 1.9 * (B1[k] - B2[k]) + 0.5 * (v - B1[k]));
    }
  }
  // (its two ends brought to black and white, as the film hangs beside others here)
  const f = (x) => 1 / (1 + Math.exp(-4 * (x - lut.center) / lut.width)), f0 = f(0), f1 = f(1);
  const g = new Uint8Array(nx * ny);
  for (let k = 0; k < g.length; k++) { const x = Math.max(0, Math.min(1, (base[k] - rs.lo) / (rs.hi - rs.lo))); g[k] = Math.round(255 * (f(x) - f0) / (f1 - f0)); }
  return { nx, ny, g, rs };
}
// the model with a lesion in it, for one film (or several), then as it was
function withLesion(M, id, opts, f) {
  const u = id ? stampPathology(M.vol, id, M.ctx, { force: true, ...opts }) : null;
  try { return f(u); } finally { if (u) undoPathology(M.vol, u); }
}
// where the lesion lies: the middle of the voxels it changed, volume frame
function middle(M, u) {
  const [nx, ny] = M.vol.dims, s = [0, 0, 0]; let n = 0;
  for (let q = 0; q < u.idx.length; q += 3) { const o = u.idx[q]; s[0] += o % nx; s[1] += Math.floor(o / nx) % ny; s[2] += Math.floor(o / (nx * ny)); n++; }
  return s.map((v, a) => (v / n + 0.5) * M.vol.spacingMM[a] / 10 - M.half[a]);
}
// the trunk's own directions: L the patient's left, A anterior, S up
const trunk = (M) => { const t = M.ctx.trunk(); return { L: t.right.map((v) => -v), A: t.ant, S: [0, 0, 1], P: t.ant.map((v) => -v) }; };

const GROUPS = {
  // the hand: its own bones for the image chapter, and a wrist fracture that one view hides
  hand() {
    const M = open('hand'), up = [0, 0, 1], PA = [0, 1, 0], pal = [1, 0, 0];           // -i radial, -j dorsal: the beam enters the back of the hand
    const tiles = {}, w = M.at('radiocarpal' in (CP.hand || {}) ? 'radiocarpal' : 'midcarpal');
    const c = [w[0] + 0.3, w[1], w[2] - 0.2], o = { c, size: [8, 9.4], n: 280, kv: 58, lut: 'hand', photons: 30000 };
    const pa = film(M, { ...o, beam: PA, up, right: pal }), lat = film(M, { ...o, beam: [1, 0, 0], up, right: [0, 1, 0] });
    tiles['wrist.pa'] = pa; tiles['wrist.lat'] = lat;
    withLesion(M, 'distalRadiusFx', {}, () => { tiles['colles.pa'] = film(M, { ...o, beam: PA, up, right: pal, win: pa.rs }); tiles['colles.lat'] = film(M, { ...o, beam: [1, 0, 0], up, right: [0, 1, 0], win: lat.rs }); });
    withLesion(M, 'castWrist', {}, () => { tiles['cast.pa'] = film(M, { ...o, beam: PA, up, right: pal }); tiles['cast.lat'] = film(M, { ...o, beam: [1, 0, 0], up, right: [0, 1, 0] }); });
    return tiles;
  },
  // (and, for the image chapter, the whole hand's attenuation as it left the detector: -ln of what got
  //  through, 0 to its 99.8th percentile, no processing: hand_pa.png)
  handfull() {
    const M = open('hand'), up = [0, 0, 1], o = { c: [0, 0, 1.2], size: [15.6, 22.4], n: 312, kv: 55, lut: 'hand', beam: [0, 1, 0], up, right: [1, 0, 0], photons: 30000 }, tiles = {};
    const n = film(M, o); tiles.normal = n;
    handRaw(M);
    withLesion(M, 'raHand', {}, () => { tiles.ra = film(M, { ...o, win: n.rs }); });
    // the same hand at an eighth of the exposure and at four times it (the exposure index's story)
    tiles.under = film(M, { ...o, photons: 260 }); tiles.right = film(M, { ...o, photons: 2100 }); tiles.over = film(M, { ...o, photons: 17000 });
    return tiles;
  },
  chest() {
    const M = open('chest'), { L, A, S, P } = trunk(M), tiles = {};
    const c = [0, M.at('T7')[1], M.at('T7')[2] - 1.4], o = { c, size: [37, 33], n: 408, kv: 120, lut: 'chest', photons: 60000, up: S, right: L };
    const PA = { ...o, beam: A, sid: 180, gap: M.half[1] }, LAT = { ...o, beam: L, right: A, sid: 180, gap: M.half[0] };
    const n = film(M, PA); tiles.pa = n; tiles.lat = film(M, LAT);
    // hung with the patient's left on the viewer's right, whichever way the beam ran
    withLesion(M, 'pneumonia', {}, () => { tiles.pneumonia = film(M, { ...PA, win: n.rs }); });
    withLesion(M, 'pneumothorax', { posture: 'erect' }, () => { tiles.pneumothorax = film(M, { ...PA, win: n.rs }); });
    withLesion(M, 'effusion', { posture: 'erect' }, () => { tiles.effusion = film(M, { ...PA, win: n.rs }); });
    withLesion(M, 'effusion', { posture: 'supine' }, () => { tiles.effusionSupine = film(M, { ...PA, beam: P, sid: 100, win: n.rs }); });
    tiles.ap = film(M, { ...o, beam: P, sid: 100, gap: M.half[1], win: n.rs });
    tiles.lowkv = film(M, { ...PA, kv: 60, lut: 'bone' });
    return tiles;
  },
  abdomen() {
    const M = open('chestabdopelvis'), { L, A, S, P } = trunk(M), tiles = {}, z = M.at('crest')[2];
    const o = { c: [0, M.at('crest')[1], z + 1], size: [35, 43], n: 350, kv: 78, lut: 'abdomen', up: S, right: L, beam: P, gap: M.half[1], photons: 600000 };
    const n = film(M, o); tiles.supine = n;
    withLesion(M, 'sbo', { posture: 'supine' }, () => { tiles.sboSupine = film(M, { ...o, win: n.rs }); });
    withLesion(M, 'sbo', { posture: 'erect' }, () => { tiles.sboErect = film(M, { ...o, win: n.rs }); });
    return tiles;
  },
  pelvis() {
    const M = open('chestabdopelvis'), { L, S, P } = trunk(M), tiles = {};
    const hip = M.ctx.point('hipR') || null, z = (LM.chestabdopelvis && M.at('crest')[2] - 13);
    const o = { c: [0, 0, hip ? hip[2] - M.half[2] : z], size: [40, 32], n: 400, kv: 80, lut: 'bone', up: S, right: L, beam: P, gap: M.half[1], photons: 600000 };
    const n = film(M, o); tiles.normal = n;
    withLesion(M, 'hipArthroplasty', {}, () => { tiles.tha = film(M, { ...o, win: n.rs }); });
    return tiles;
  },
  // the long bones: each fracture across it, and a joint that has worn
  limb() {
    const tiles = {}, W = [14, 18], N = 252, U = open('upperextremity'), G = open('lowerextremity');
    for (const [k, M, id, kv] of [['forearm', U, 'forearmShaftFx', 60], ['tibia', G, 'tibialShaftFx', 62], ['femur', G, 'femurShaftFx', 72], ['patella', G, 'patellaFx', 65]])
      withLesion(M, id, {}, (u) => { const m = middle(M, u); for (const [v, beam, right] of [['ap', [0, 1, 0], [1, 0, 0]], ['lat', [1, 0, 0], [0, 1, 0]]]) tiles[`${k}.${v}`] = film(M, { c: m, beam, right, up: [0, 0, 1], size: W, n: N, kv, lut: 'limb', gap: 8, photons: 30000 }); });
    const o = { c: G.at('patellofemoral'), beam: [0, 1, 0], right: [1, 0, 0], up: [0, 0, 1], size: W, n: N, kv: 65, lut: 'limb', gap: 8, photons: 30000 };
    tiles['knee.ap'] = film(G, o);
    return tiles;
  },
  // a child of 11 against the adult: the growth plates
  child() {
    const M = open('pediatric'), tiles = {}, o = { beam: [0, 1, 0], right: [1, 0, 0], up: [0, 0, 1], kv: 58, lut: 'limb', gap: 7, photons: 60000 };
    for (const [k, q, size] of [['knee', 'kneeR', [14, 18]]]) tiles[k] = film(M, { ...o, c: M.at(q), size, n: 252 });
    return tiles;
  },
};
function handRaw(M) {
  const r = film(M, { c: [0, 0, 0], size: [16.55, 24.45], n: 288, kv: 55, beam: [0, 1, 0], up: [0, 0, 1], right: [1, 0, 0], raw: true });
  const a = r.sig.map((t) => -Math.log(Math.max(1e-6, t))), s = Float32Array.from(a).sort(), lo = s[Math.floor(s.length * 0.02)], hi = s[Math.floor(s.length * 0.998)];
  png(new URL('hand_pa.png', OUT), r.nx, r.ny, Uint8Array.from(a, (v) => Math.round(255 * Math.max(0, Math.min(1, (v - lo) / (hi - lo))))));
}
const COLS = 4;
function pack(group, tiles) {
  const names = Object.keys(tiles), w = Math.max(...names.map((k) => tiles[k].nx)), h = Math.max(...names.map((k) => tiles[k].ny)), cols = Math.min(COLS, names.length), rows = Math.ceil(names.length / cols);
  const o = new Uint8Array(cols * w * rows * h);
  names.forEach((k, i) => { const t = tiles[k], x0 = (i % cols) * w, y0 = Math.floor(i / cols) * h; for (let y = 0; y < t.ny; y++) o.set(t.g.subarray(y * t.nx, (y + 1) * t.nx), (y0 + y) * cols * w + x0); });
  png(new URL(`xr_${group}.png`, OUT), cols * w, rows * h, o);
  return { file: `xr_${group}.png`, cols, w, h, tiles: Object.fromEntries(names.map((k, i) => [k, i])) };
}
const me = fileURLToPath(import.meta.url);
if (process.argv[1] && fileURLToPath(new URL(`file:///${process.argv[1].replace(/\\/g, '/')}`)) === me) {
  const one = process.argv[2];
  if (one) { const e = pack(one, GROUPS[one]()); console.log('@@' + JSON.stringify(e)); }
  else {
    // a process a group: they share nothing
    const names = Object.keys(GROUPS), out = await Promise.all(names.map((g) => new Promise((res, rej) => {
      const p = spawn(process.execPath, [me, g], { stdio: ['ignore', 'pipe', 'inherit'] }); let s = '';
      p.stdout.on('data', (b) => { s += b; });
      p.on('close', (code) => (code ? rej(new Error(`${g}: exit ${code}`)) : res([g, JSON.parse(s.split('@@')[1])])));
    })));
    writeFileSync(new URL('xray.json', OUT), JSON.stringify(Object.fromEntries(out)));
    for (const [g, e] of out) console.log(g, Object.keys(e.tiles).join(' '));
  }
}
