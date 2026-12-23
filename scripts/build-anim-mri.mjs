/* THE MRI FILM'S PICTURES, scanned by the app's own simulator (not bundled: run it with node).

     node scripts/build-anim-mri.mjs     # -> apps/web/public/anim/mri_*.png and mri.json  (about a minute)
     node scripts/build-anim-mri.mjs brain   # one group, to look at (its manifest printed, not written)

   Every picture is core/mrRecon.js's simulateSlice() on a shipped MR model (public/models/mr*) with
   an exam's own protocol. Disease is painted into the anatomy as tissue (build-anim-mri-lesions.mjs), never onto a
   picture. Two things the models do not carry well enough to be the subject of a scan are painted in
   the same way: the arteries at the base of the brain and the bile ducts inside the liver.

   Each group gives one sheet of square tiles, 8-bit grey, and its entry in mri.json:
     { file, n (tile), cols, tiles: { name: index }, w, h (a tile, where it is not square) }          */
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadVol, fork, paint, codeAt, scan, png, grey } from './build-anim-mri-tools.mjs';
import { EXAMS, protocolOf } from '../apps/web/src/core/mrProtocols.js';
import { TISSUES, gdAt } from '../apps/web/src/core/mrTissue.js';
import { LESION_CODE as L, register, extend } from './build-anim-mri-lesions.mjs';

register(TISSUES);
const OUT = new URL('../apps/web/public/anim/', import.meta.url);
const P = (e, id, o = {}) => ({ ...protocolOf(e, EXAMS[e].steps.find((s) => s.id === id), 3), ...o });
const coil = (e) => EXAMS[e].coilGeom;
const open = (name) => { const v = loadVol(name); v.codes = extend(v.codes); return v; };
const pct = (im, q) => { const s = Float32Array.from(im).sort(); return s[Math.floor(q * (s.length - 1))]; };

// smooth noise in [-1, 1] over the millimetres: ragged edges for what is painted
function noise3(seed, size) {
  const h = (i, j, k) => {
    let a = (Math.imul(i, 374761393) + Math.imul(j, 668265263) + Math.imul(k, 1440662683) + Math.imul(seed, 974634777)) | 0;
    a = Math.imul(a ^ (a >>> 13), 1274126177); return ((a ^ (a >>> 16)) >>> 0) / 2147483648 - 1;
  };
  const s = (t) => t * t * (3 - 2 * t);
  return (x, y, z) => {
    x /= size; y /= size; z /= size;
    const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z), a = s(x - i), b = s(y - j), c = s(z - k);
    let r = 0;
    for (let q = 0; q < 8; q++) r += (q & 1 ? a : 1 - a) * (q & 2 ? b : 1 - b) * (q & 4 ? c : 1 - c) * h(i + (q & 1), j + ((q >> 1) & 1), k + (q >> 2));
    return r;
  };
}
/* A vessel or a duct: a smooth curve through the points [x, y, z, radius], painted where ok(code). */
function tubePaint(v, pts, code, ok = () => true) {
  const cr = (a, b, c, d, t) => 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
  const Q = [pts[0], ...pts, pts[pts.length - 1]], [sx, sy, sz] = v.spacing, [nx, ny, nz] = v.dims;
  for (let i = 0; i + 3 < Q.length; i++) {
    const len = Math.hypot(Q[i + 2][0] - Q[i + 1][0], Q[i + 2][1] - Q[i + 1][1], Q[i + 2][2] - Q[i + 1][2]), n = Math.max(2, Math.ceil(len / 0.35));
    for (let k = 0; k <= n; k++) {
      const [x, y, z, r] = [0, 1, 2, 3].map((q) => cr(Q[i][q], Q[i + 1][q], Q[i + 2][q], Q[i + 3][q], k / n));
      const gx = (x - v.origin[0]) / sx, gy = (y - v.origin[1]) / sy, gz = (z - v.origin[2]) / sz, m = Math.ceil(r / Math.min(sx, sy, sz)) + 1;
      for (let c = Math.floor(gz - m); c <= gz + m; c++) for (let b = Math.floor(gy - m); b <= gy + m; b++) for (let a = Math.floor(gx - m); a <= gx + m; a++) {
        if (a < 0 || b < 0 || c < 0 || a >= nx || b >= ny || c >= nz) continue;
        if (((a - gx) * sx) ** 2 + ((b - gy) * sy) ** 2 + ((c - gz) * sz) ** 2 > r * r) continue;
        const o = (c * ny + b) * nx + a; if (ok(v.data[o])) v.data[o] = code;
      }
    }
  }
}
const ball = (v, c, r, code, ok = () => true) =>
  paint(v, c.map((q) => [q - r, q + r]), (x, y, z, k) => (Math.hypot(x - c[0], y - c[1], z - c[2]) <= r && ok(k) ? code : null));

// ================================================================ the brain and its diseases
const ZB = 20;                                      // the level every brain picture is taken at: the bodies of the ventricles
const isBrain = (c) => c >= 17 && c <= 64, isWhite = (c) => c >= 50 && c <= 64;
function stroke(v0) {                               // the left middle cerebral artery's territory
  const v = fork(v0), n = noise3(3, 13), m = noise3(9, 5);
  paint(v, [[18, 90], [-62, 72], [-12, 58]], (x, y, z, c) => {
    if (!isBrain(c)) return null;
    const a = Math.atan2(y - 10, x - 14) * 180 / Math.PI, r = Math.hypot(x - 14, y - 10), q = n(x, y, z) * 9 + m(x, y, z) * 3;
    if (a < -36 + q || a > 32 + q || r < 21 + q * 0.7 || Math.abs(z - 22) > 30) return null;
    return c < 46 ? L.infarctg : L.infarctw;
  });
  return v;
}
function plaques(v0) {                              // multiple sclerosis: ovals standing out from the ventricles
  const v = fork(v0), n = noise3(5, 4);
  const E = [[-25, -14, 20, 7, 3.6, 5, 25], [24, -12, 21, 6.4, 3.3, 5, -28], [-30, 8, 21, 6.6, 3.2, 5, 8], [29, 14, 19, 8, 3.7, 6, -6],
    [-34, 40, 20, 8.4, 4, 6, -20], [35, 38, 21, 6.6, 3.6, 5, 24], [-47, -8, 19, 3.6, 3.2, 4, 0], [44, -26, 20, 3.4, 4.2, 4, 0],
    [-22, 27, 21, 5.4, 3, 5, -12], [41, 52, 20, 3.2, 3.6, 4, 0]];
  const active = new Set([29, -34]);                // two of them new: their barrier open, so they take up gadolinium
  for (const [cx, cy, cz, a, b, c, th] of E) {
    const t = th * Math.PI / 180, co = Math.cos(t), s = Math.sin(t);
    paint(v, [[cx - 12, cx + 12], [cy - 12, cy + 12], [cz - 9, cz + 9]], (x, y, z, k) => {
      if (!(k >= 33 && k <= 64)) return null;
      const u = (x - cx) * co + (y - cy) * s, w = -(x - cx) * s + (y - cy) * co;
      return (u / a) ** 2 + (w / b) ** 2 + ((z - cz) / c) ** 2 < 1 + 0.35 * n(x, y, z) ? (active.has(cx) ? L.plaqueact : L.plaque) : null;
    });
  }
  return v;
}
function tumour(v0) {                               // a high-grade tumour: dead middle, living rim, oedema along the white matter
  const v = fork(v0), c = [-37, 6, 21], n = noise3(12, 9), m = noise3(14, 4), f = noise3(17, 12);
  paint(v, [[-85, -8], [-45, 62], [-24, 66]], (x, y, z, k) => {
    const d = Math.hypot(x - c[0], (y - c[1]) * 0.92, z - c[2]), q = n(x, y, z) * 3.2 + m(x, y, z) * 1.1;
    if (d < 8.6 + q) return L.necrosis;
    if (d < 13.2 + q * 1.1) return L.tumour;
    if (isWhite(k) && d < 27 + f(x, y, z) * 11) return L.oedema;
    return null;
  });
  return v;
}
function bleed(v0) {                                // a lobar haemorrhage, and old microbleeds scattered through both sides
  const v = fork(v0), c = [36, 46, 21], n = noise3(21, 7), m = noise3(22, 3.5);
  paint(v, [[4, 70], [14, 78], [-8, 52]], (x, y, z, k) => {
    if (!isBrain(k)) return null;
    const d = Math.hypot(x - c[0], (y - c[1]) * 0.85, z - c[2]), q = n(x, y, z) * 2.6 + m(x, y, z) * 0.9;
    if (d < 8 + q) return L.bloodclot;
    if (d < 9.8 + q) return L.iron;
    return isWhite(k) && d < 15 + q * 1.8 ? L.oedema : null;
  });
  for (const p of [[-38, -28, 20], [-45, 22, 21], [-30, 50, 19], [-52, 2, 20], [32, -34, 20], [50, -12, 21], [-26, -44, 20], [-20, 68, 20], [27, 8, 20]]) {
    ball(v, p, 2.7, L.ironhalo, isBrain); ball(v, p, 1.0, L.iron, (k) => isBrain(k) || k === L.ironhalo);
  }
  return v;
}
const AX = ['ax', [0, 14, ZB]], BC = coil('brain');
const BP = { t1: P('brain', 't1mpr', { thk: 3, phFov: 0.8125, fov: 220, nex: 2 }), t2: P('brain', 't2'), flair: P('brain', 'flair'), dwi: P('brain', 'dwi'), t2s: P('brain', 't2s') };
function brainSet(v) {
  const g = (id, o) => scan(v, AX, BP[id], { coil: BC, phase: id === 'dwi' ? 'q' : 'r', ...o }).images, d = g('dwi');
  const thr = pct(d[0], 0.98) * 0.10;
  const adc = d[0].map((a, i) => (a > thr ? Math.max(0, Math.log(a / Math.max(1e-9, d[1][i]))) : 0));       // 1e-3 mm2/s, at b 1000
  return { t1: g('t1')[0], t2: g('t2')[0], flair: g('flair')[0], b0: d[0], dwi: d[1], adc, t2s: g('t2s')[0], t1gd: g('t1', { cp: gdAt(300) })[0] };
}
const BRAIN_SEQ = ['t1', 't2', 'flair', 'dwi', 'adc', 't2s', 't1gd'];
function brain() {
  const v0 = open('mrbrain'), sets = { normal: v0, stroke: stroke(v0), ms: plaques(v0), tumour: tumour(v0), bleed: bleed(v0) };
  const tiles = [], names = {}, put = (name, g) => { names[name] = tiles.length; tiles.push(g); }, hi = {};
  // each weighting has one window, taken from the healthy brain, so that a lesion is bright or dark against it
  for (const [who, v] of Object.entries(sets)) {
    const I = brainSet(v);
    if (who === 'normal') {
      Object.assign(hi, { t1: pct(I.t1, 0.995), t2: pct(I.t2, 0.985), flair: pct(I.flair, 0.99) * 1.35, dwi: pct(I.dwi, 0.985) * 1.75, adc: 2.2, t2s: pct(I.t2s, 0.985), b0: pct(I.b0, 0.985) });
      hi.t1gd = hi.t1 * 1.05;
      put('normal.b0', grey(I.b0, { hi: hi.b0 }));
    }
    for (const s of BRAIN_SEQ) put(`${who}.${s}`, grey(I[s], { hi: hi[s] }));
  }
  return { tiles, names, n: 256, cols: 6 };
}
/* The live slice: the tissue codes themselves, eight samples to a pixel (2 x 2 x 2 through a 4 mm
   slice), so that the film can work out the picture at any TR, TE or TI as it plays. */
function labels() {
  const v = open('mrbrain'), N = 256, fov = 220, px = fov / N, tiles = [];
  for (let s = 0; s < 8; s++) {
    const t = new Uint8Array(N * N), dx = (s & 1 ? 0.25 : -0.25) * px, dy = (s & 2 ? 0.25 : -0.25) * px, dz = s & 4 ? 1 : -1;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) t[j * N + i] = codeAt(v, (i + 0.5 - N / 2) * px + dx, 14 + (j + 0.5 - N / 2) * px + dy, ZB + dz);
    tiles.push(t);
  }
  return { tiles, names: {}, n: N, cols: 4, codes: v.codes.slice(0, 234), fov };
}
/* T1 slices through the head for the planes and the stack. at: where each lies, the model's millimetres. */
function planes() {
  const v = open('mrbrain'), p = P('brain', 't1mpr', { thk: 2, nex: 2 }), tiles = [], names = {}, at = {};
  const put = (name, a) => { const im = scan(v, a, p, { coil: BC }).images[0]; names[name] = tiles.length; at[name] = a; tiles.push(grey(im, { q: 0.994 })); };
  put('sag', ['sag', [1.5, 12, 4]]); put('cor', ['cor', [0, 22, 4]]); put('ax', ['ax', [0, 12, 20]]); put('obl', ['cor', [0, 22, 4], { tilt: 32 }]);
  for (let z = -56; z <= 72; z += 8) put(`z${z}`, ['ax', [0, 12, z]]);
  return { tiles, names, n: 256, cols: 6, fov: 256, at };
}

// ================================================================ the arteries, time of flight
/* The circle of Willis and what leaves it. Millimetres of the brain model (the anterior commissure at
   the origin, +x left, +y posterior, +z up), radii as in life: carotids 2.4 mm, M1 1.4, A1 1.1, the
   basilar 1.7, the posterior communicating 0.7. */
function arteries(v0) {
  const v = fork(v0), A = 70;
  // the atlas's own vessels are fragments: brain or fluid in their place
  paint(v, [[-95, 95], [-125, 125], [-138, 60]], (x, y, z, c) => (c === 70 || c === 72 ? 12 : null));
  for (const s of [-1, 1]) {
    const T = (...pts) => tubePaint(v, pts.map(([x, y, z, r]) => [s * x, y, z, r]), A), j = s < 0 ? 0 : 1.4;
    // the carotid and its siphon
    T([25, 24, -76, 2.5], [26, 21, -58, 2.5], [25, 17, -46, 2.4], [18, 8, -40, 2.4], [12.5, 4, -36, 2.4], [12, -7, -32, 2.4], [12.5, -11.5, -26, 2.3], [13, -5.5, -20.5, 2.2], [13.5, -1, -14.5, 2.0]);
    // the middle cerebral: M1, then its upper and lower trunks over the insula
    T([13.5, -1, -14.5, 1.6], [20, -2.5, -15 + j, 1.5], [27, -3, -14, 1.45], [33, -3, -14.5 + j, 1.4]);
    T([33, -3, -14.5 + j, 1.15], [38, -7, -8, 1.1], [41, -12, 1, 1.0], [45, -20, 9, 0.9], [52, -25, 15, 0.75], [58, -22, 23, 0.6]);
    T([41, -12, 1, 0.8], [43, -4, 10, 0.8], [50, 1, 17, 0.7], [58, 4, 27, 0.6]);
    T([33, -3, -14.5 + j, 1.15], [39, 3, -9, 1.1], [43, 12, -1, 1.0], [47, 24, 7, 0.9], [54, 34, 13, 0.75], [57, 46, 21, 0.6]);
    T([43, 12, -1, 0.8], [51, 14, 2, 0.75], [58, 22, 0, 0.65], [60, 34, -6, 0.55]);
    T([39, 3, -9, 0.75], [47, 2, -13, 0.7], [54, 8, -19, 0.6], [58, 18, -23, 0.5]);
    // the anterior cerebral: A1, then round the front of the corpus callosum
    T([13.5, -1, -14.5, 1.25], [9, -5, -12.5, 1.15], [3.2, -11, -11.5, 1.1]);
    T([3.2, -11, -11.5, 1.05], [2.2, -20, -10, 1.0], [2 + j / 3, -31, -2, 0.95], [1.8, -36, 9, 0.9], [2.4, -30, 21, 0.85], [2.6, -14, 29, 0.75], [2.8, 8, 34, 0.65]);
    T([2, -33, 2, 0.7], [3, -44, 10, 0.65], [5, -50, 24, 0.55]);
    // the posterior communicating, the posterior cerebral and the cerebellar arteries
    T([13, 0.5, -15.5, 0.75], [11.5, 9, -14, 0.7], [10.5, 17.5, -12.5, 0.75]);
    T([0, 17.5, -13.5, 1.2], [6, 18.5, -12.5, 1.15], [13, 20, -12, 1.1], [21, 28, -9.5, 1.05], [24, 40, -5, 0.95], [18, 58, 0, 0.8], [11, 74, 3, 0.7], [8, 88, 6, 0.55]);
    T([24, 40, -5, 0.7], [33, 50, -9, 0.6], [38, 62, -10, 0.5]);
    T([0, 17, -17, 0.8], [8, 20, -18, 0.75], [15, 29, -17, 0.7], [16, 42, -13, 0.6], [12, 56, -12, 0.5]);
    T([0, 15, -34, 0.7], [9, 17, -37, 0.65], [19, 26, -40, 0.6], [30, 36, -42, 0.5]);
    // the vertebral, one larger than the other as is usual
    T([s < 0 ? 13 : 16, 35, -76, 1.7], [12, 33, -68, s < 0 ? 1.7 : 1.4], [7, 28, -60, s < 0 ? 1.6 : 1.3], [0, 21, -50, 1.7]);
  }
  tubePaint(v, [[0, 21, -50, 1.8], [0.6, 16, -40, 1.75], [-0.5, 14, -28, 1.75], [0, 17.5, -13.5, 1.7]], A);     // the basilar
  tubePaint(v, [[-3.2, -11, -11.5, 0.8], [3.2, -11, -11.5, 0.8]], A);                                           // the anterior communicating
  // the aneurysm: at the fork of the right middle cerebral, blown out in the line of the flow
  tubePaint(v, [[-33.5, -3.2, -14, 1.5], [-36, -4.6, -14.5, 1.8]], A); ball(v, [-38.6, -6, -15.6], 3.6, A); ball(v, [-40.6, -7.6, -17], 2.2, A);
  return v;
}
function mra() {
  const v = arteries(open('mrbrain')), p = P('brain', 'mra', { thk: 1, slices: 90, fov: 200, base: 256, phRes: 1 }), N = 200, z0 = -56, nz = 88, V = new Float32Array(N * N * nz);
  for (let k = 0; k < nz; k++) {
    const r = scan(v, ['ax', [0, 12, z0 + k]], p, { coil: BC }), im = r.images[0];
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const u = (i + 0.5 - N / 2) / r.px + r.n / 2 - 0.5, w = (j + 0.5 - N / 2) / r.px + r.n / 2 - 0.5, a = Math.floor(u), b = Math.floor(w), f = u - a, g = w - b;
      if (a < 0 || b < 0 || a >= r.n - 1 || b >= r.n - 1) continue;
      const o = b * r.n + a; V[(k * N + j) * N + i] = (im[o] * (1 - f) + im[o + 1] * f) * (1 - g) + (im[o + r.n] * (1 - f) + im[o + r.n + 1] * f) * g;
    }
  }
  // the scalp and skull cut away, as the block is cropped before it is projected
  const keep = (x, y, z) => (x / 64) ** 2 + ((y - 14) / 92) ** 2 < 1 && (z > -12 || (x / 42) ** 2 + ((y - 12) / 60) ** 2 < 1);    // below the circle, only the middle: no orbits, no temporal bones
  const W = 176, H = 92, tiles = [], names = {}, views = 108, smp = []; for (let i = 0; i < V.length; i += 7) smp.push(V[i]);
  // the window's floor just above the brain itself, so that only what flows in is seen
  const hi = pct(smp, 0.9994), body = pct(smp.filter((q) => q > hi * 0.05), 0.75), look = { hi, lo: Math.min(hi * 0.4, body * 1.12), gamma: 0.9 };
  for (let q = 0; q < views; q++) {                                                          // round the head once, from the front first
    const th = q / views * 2 * Math.PI, c = Math.cos(th), s = Math.sin(th), im = new Float32Array(W * H);
    for (let r = 0; r < H; r++) {
      const kk = Math.min(nz - 1, Math.max(0, Math.floor(nz - (r + 0.5) * nz / H)));
      for (let i = 0; i < W; i++) {
        let m = 0; const u = i + 0.5 - W / 2;
        for (let t = -100; t < 100; t++) {
          const x = u * c + t * s, y = -u * s + t * c + 14; if (!keep(x, y, z0 + kk)) continue;
          const gx = x + N / 2 - 0.5, gy = y - 12 + N / 2 - 0.5, a = Math.floor(gx), b = Math.floor(gy); if (a < 0 || b < 0 || a >= N - 1 || b >= N - 1) continue;
          const f = gx - a, g = gy - b, o = (kk * N + b) * N + a, w = (V[o] * (1 - f) + V[o + 1] * f) * (1 - g) + (V[o + N] * (1 - f) + V[o + N + 1] * f) * g;
          if (w > m) m = w;
        }
        im[r * W + i] = m;
      }
    }
    names[`r${q}`] = tiles.length; tiles.push(grey(im, look));
  }
  // one of the slices it is made from, and the block seen from above
  const one = scan(v, ['ax', [0, 12, -14]], p, { coil: BC }).images[0], top = new Float32Array(N * N);
  for (let k = 0; k < nz; k++) for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) if (keep(i - N / 2, j - N / 2 + 12, z0 + k)) top[j * N + i] = Math.max(top[j * N + i], V[(k * N + j) * N + i]);
  return { tiles, names, w: W, h: H, cols: 6, views, extra: [['mri_mra2.png', { tiles: [grey(one, { hi }), pad(grey(top, look), N, 256)], names: { slice: 0, top: 1 }, n: 256, cols: 2 }]] };
}
const pad = (g, n, N) => { const o = new Uint8Array(N * N), d = (N - n) >> 1; for (let y = 0; y < n; y++) o.set(g.subarray(y * n, y * n + n), (y + d) * N + d); return o; };

// ================================================================ spine and knee
function spine() {
  const v0 = open('mrtrunk'), v = fork(v0), n = noise3(31, 7), m = noise3(33, 3), D = v0.discs.L4L5, S = 'lspine';
  const isDisc = (c) => c >= 196 && c <= 211, isMarrow = (c) => c >= 180 && c <= 195;
  // L4-L5: the disc worn, its middle squeezed out backward into the canal
  paint(v, [[D[0] - 35, D[0] + 35], [D[1] - 32, D[1] + 34], [D[2] - 13, D[2] + 13]], (x, y, z, c) => (isDisc(c) ? L.drydisc : null));
  const h = [D[0] + 4, D[1] + 20, D[2] - 1];       // (the back of the disc is 17 mm behind its centre, the sac 13 mm deep behind it)
  paint(v, [[h[0] - 11, h[0] + 11], [h[1] - 9, h[1] + 9], [h[2] - 9, h[2] + 9]], (x, y, z, c) => {
    if (c === 75 || isMarrow(c) || c === 0) return null;
    return ((x - h[0]) / 7.5) ** 2 + ((y - h[1]) / 6.5) ** 2 + ((z - h[2]) / 6) ** 2 < 1 + 0.2 * m(x, y, z) ? L.hernia : null;
  });
  // L1: a fracture that has not moved: its line, and water where the marrow's fat was
  const f = v0.landmarks.L1;
  paint(v, [[f[0] - 30, f[0] + 30], [f[1] - 24, f[1] + 24], [f[2] - 18, f[2] + 18]], (x, y, z, c) => {
    if (!isMarrow(c)) return null;
    if (Math.abs(z - f[2] - 6 - 0.08 * (y - f[1]) - n(x, y, z) * 1.6) < 1.0) return L.fracture;
    return z - f[2] > -7 + n(x, y, z) * 6 ? L.bruise : null;
  });
  const at = ['sag', [1.5, 8, 4]], hi = {}, tiles = [], names = {}, C = coil(S), put = (name, g) => { names[name] = tiles.length; tiles.push(g); };
  const one = (w, id, a = at) => { const im = scan(w, a, P(S, id), { coil: C, phase: 'q' }).images[0]; hi[id] = hi[id] || pct(im, 0.985); return grey(im, { hi: hi[id] }); };
  for (const [k, w] of [['normal', v0], ['sick', v]]) for (const id of ['t1s', 't2s', 'stir']) put(`${k}.${id}`, one(w, id));
  const ax = ['ax', [D[0], D[1] + 20, D[2]], { tilt: -4 }];
  put('normal.t2a', one(v0, 't2a', ax)); put('sick.t2a', one(v, 't2a', ax));
  return { tiles, names, n: 256, cols: 4 };
}
function knee() {
  const v0 = open('mrknee'), v = fork(v0), n = noise3(41, 8), C = coil('knee'), tiles = [], names = {}, put = (name, g) => { names[name] = tiles.length; tiles.push(g); };
  // a tear across the back of the inner meniscus, reaching its lower surface; the bone under it bruised
  paint(v, [[8, 40], [8, 40], [-16, 6]], (x, y, z, c) => (c === 87 && Math.abs((z + 3.6) * 0.80 - (y - 22) * 0.60) < 0.75 ? 88 : null));
  const fine = noise3(43, 3);
  paint(v, [[0, 48], [-10, 42], [-44, -2]], (x, y, z, c) => {
    if (!(c >= 172 && c <= 179)) return null;
    const d = Math.hypot(x - 24, (y - 14) * 0.9, (z + 14) * 1.1) / (15 + 5 * n(x, y, z));
    return d < 1 && fine(x, y, z) * 0.55 + 0.75 - d > 0.15 ? L.kneebruise : null;           // reticular, fading out at its edge
  });
  const at = ['sag', [23, 2, -2]], hi = {};
  const one = (w, p, key, a = at, phase = 'q') => { const im = scan(w, a, p, { coil: C, phase }).images[0]; hi[key] = hi[key] || pct(im, 0.99); return grey(im, { hi: hi[key] }); };
  const fs = P('knee', 'pds');
  for (const [k, w] of [['normal', v0], ['sick', v]]) for (const [id, p] of [['pd', { ...fs, fatsat: 'none' }], ['pdfs', fs], ['t1', P('knee', 't1c')]]) put(`${k}.${id}`, one(w, p, id, at, id === 't1' ? 'r' : 'q'));
  put('cor.pdfs', one(v, P('knee', 'pdc'), 'pdfsc', ['cor', [2, 8, -2]], 'r'));
  return { tiles, names, n: 256, cols: 4 };
}

// ================================================================ the liver and the bile ducts
function liver() {
  const v0 = open('mrtrunk'), C = coil('abdomen'), isLiver = (c) => c === 89, tiles = [], names = {}, z = 104, at = ['ax', [-10, -30, z]], n = noise3(51, 8);
  const sick = fork(v0), c = [-92, 6, z], fat = fork(v0), hi = {};
  paint(sick, [[-125, -60], [-30, 45], [z - 26, z + 26]], (x, y, w, k) => {
    const d = Math.hypot(x - c[0], y - c[1], w - c[2]) - 1.4 * n(x, y, w); return !isLiver(k) && k !== 73 && k !== 70 ? null : d < 15 ? L.hcc : d < 17 ? L.capsule : null;
  });
  const hm = [-70, -80, z], nod = noise3(53, 3.2);
  paint(sick, [[-86, -54], [-96, -64], [z - 16, z + 16]], (x, y, w, k) => {
    const d = Math.hypot(x - hm[0], y - hm[1], w - hm[2]) - 0.8 * n(x, y, w);
    return !isLiver(k) || d > 11 ? null : d > 7.6 && nod(x, y, w) > -0.05 ? L.haemnod : L.haemangioma;
  });
  paint(fat, [[-140, 70], [-130, 90], [-20, 190]], (x, y, w, k) => (isLiver(k) ? L.fattyliver : null));
  const win = (im, key, q = 0.99, k = 1) => { hi[key] = hi[key] || pct(im, q) * k; return grey(im, { hi: hi[key] }); };
  const put = (name, g) => { names[name] = tiles.length; tiles.push(g); }, one = (w, p, o) => scan(w, at, p, { coil: C, phase: 'q', ...o }).images;
  // in and opposed phase: a healthy liver and one with fat in its cells
  for (const [k, w] of [['normal', v0], ['fat', fat]]) for (const [e, te] of [['in', 2.3], ['opp', 1.15]]) put(`${k}.${e}`, win(one(w, P('abdomen', 'ip', { te }))[0], 'ip'));
  put('sick.t2', win(one(sick, P('abdomen', 'ha'))[0], 't2', 0.955)); put('sick.dwi', win(one(sick, P('abdomen', 'dwi'))[2], 'dwi', 0.992));
  put('normal.t2', win(one(v0, P('abdomen', 'ha'))[0], 't2'));                       // (for the film to find the lesions by)
  /* The dynamic: before, late arterial, portal venous, delayed. The cancer lives on the hepatic artery, so
     it fills with the arteries and empties while the liver, fed by the portal vein, is at its brightest;
     the haemangioma fills slowly and holds on. The level in the plasma each sees, mM. */
  const LV = { hcc: { 25: 3.4, 68: 0.62, 180: 0.30 }, capsule: { 25: 0.3, 68: 1.1, 180: 1.5 },
    haemnod: { 25: 3.0, 68: 2.2, 180: 1.9 }, haemangioma: { 25: 0.1, 68: 0.9, 180: 1.8 } };
  const dyn = [['pre', 0], ['art', 25], ['pv', 68], ['del', 180]].map(([k, t]) => {
    const g = t ? gdAt(t) : null, cp = t ? (nm, tis) => (LV[nm] ? LV[nm][t] : g(nm, tis)) : 0;
    return [k, one(sick, P('abdomen', 'pre'), { cp })[0]];
  });
  hi.dynpre = pct(dyn[3][1], 0.999) * 1.1;                                          // before: as the delayed phase
  for (const [k, im] of dyn) put(`dyn.${k}`, win(im, `dyn${k}`, 0.999, 1.1));       // each phase windowed on its own, as they are read
  return { tiles, names, n: 256, cols: 4 };
}
export function bileVol() {
  const v = open('mrtrunk'), B = 95, isLiver = (c) => c === 89, ok = (c) => isLiver(c) || c === 73 || c === 163 || (c >= 132 && c <= 162) || c === 212 || c === 230 || c === 93;
  // fasted, with a dose of pineapple juice (its manganese) so that the stomach and bowel are dark
  paint(v, [[-200, 200], [-160, 60], [-40, 190]], (x, y, z, c) => ((c >= 213 && c <= 227) || c === 229 || c === 97 ? 212 : null));
  const D = (...pts) => tubePaint(v, pts, B, ok), H = [-60, -47, 103];
  D([-57, -40, 69, 2.7], [-60, -43, 80, 2.8], [-64, -47, 90, 2.9], [-66, -49, 95, 2.9], [...H, 2.7]);            // the common hepatic duct, down to the model's own common duct
  // the pancreatic duct, along the gland from its tail to where it meets the common duct (bake: centred on the model's pancreas)
  D([78, -15, 67, 0.8], [64, -20, 73, 1.0], [48, -31, 81, 1.1], [32, -43, 85, 1.2], [16, -57, 86, 1.3], [0, -61, 81, 1.4], [-12, -56, 60, 1.5], [-24, -52, 46, 1.6], [-34, -46, 36, 1.6], [-41, -39, 29, 1.6]);
  D([...H, 2.2], [-70, -42, 112, 2.0], [-84, -34, 118, 1.6], [-100, -22, 122, 1.2], [-114, -8, 124, 0.8]);       // the right duct and its sections
  D([-70, -42, 112, 1.7], [-78, -46, 126, 1.4], [-88, -44, 141, 1.1], [-97, -36, 154, 0.7]);
  D([-84, -34, 118, 1.4], [-93, -20, 108, 1.1], [-104, -4, 98, 0.9], [-112, 8, 88, 0.7]);
  D([-88, -44, 141, 0.8], [-80, -52, 152, 0.7]); D([-100, -22, 122, 0.8], [-108, -30, 132, 0.7]);
  D([...H, 2.0], [-50, -52, 112, 1.8], [-37, -60, 119, 1.5], [-22, -66, 124, 1.1], [-8, -70, 128, 0.8]);         // the left
  D([-37, -60, 119, 1.1], [-32, -56, 131, 0.9], [-30, -50, 143, 0.7]); D([-22, -66, 124, 0.9], [-17, -74, 115, 0.7]);
  // the stones: two in the gallbladder, one stuck low in the common duct, which has widened above it.
  // (the model's common duct runs from the pancreas, z 27, up to z 69; bake: its centre is at (-43, -44) at z 49)
  const gb = v.landmarks.gallbladder, isBile = (c) => c === B, s = [-43, -44, 48.5];
  D([-43, -44, 51, 3.6], [-46, -43, 56, 4.1], [-51, -41, 61, 4.3], [-57, -40, 69, 4.0], [-61, -44, 82, 3.6], [-66, -49, 95, 3.3]);
  ball(v, [gb[0] - 3, gb[1] + 5, gb[2] - 5], 4.6, L.stone, isBile); ball(v, [gb[0] + 5, gb[1] + 1, gb[2] + 4], 3.3, L.stone, isBile);
  ball(v, s, 4.2, L.stone, isBile);
  return v;
}
function bile() {
  const v = bileVol(), gb = v.landmarks.gallbladder;
  const p = P('abdomen', 'hc', { te: 620, thk: 3, fov: 260, fatsat: 'fs', bw: 500, base: 256, pf: 0.6, phRes: 1 }), C = { ...coil('abdomen'), c: [-60, 0, 90] };
  let m = null;
  for (let y = -92; y <= 20; y += 3) { const im = scan(v, ['cor', [-52, y, 92]], p, { coil: C }).images[0]; m = m ? m.map((q, i) => Math.max(q, im[i])) : im.slice(); }
  const thin = scan(v, ['cor', [-52, gb[1] + 3, 92]], p, { coil: C }).images[0];          // one thin slice, through the gallbladder
  // the window from the gallbladder's own bile, so that the ducts and the bladder are white and what is
  // brighter still (the spinal fluid, the kidneys' urine) simply white too
  const gc = [Math.round(128 + (gb[0] + 52) / (260 / 256)), Math.round(128 - (gb[2] - 92) / (260 / 256))], box = [];
  for (let j = -5; j <= 5; j++) for (let i = -5; i <= 5; i++) box.push(m[(gc[1] + j) * 256 + gc[0] + i]);
  const g = pct(box, 0.9);
  return { tiles: [grey(m, { hi: g * 1.25, gamma: 0.85 }), grey(thin, { hi: g * 1.25, gamma: 0.85 })], names: { mrcp: 0, thin: 1 }, n: 256, cols: 2 };
}

// ================================================================ the beating heart
/* A four-chamber cine: the model's heart, still in the CT it came from, squeezed through one beat. Each
   ventricle's cavity shrinks toward its own long axis while its outer wall hardly moves, so the muscle
   between thickens, as it does; a balanced steady-state scan of each of the phases. */
function heart() {
  const v0 = open('mrtrunk'), z = 195, NPH = 20, tiles = [], names = {}, w = fork(v0), n = 128;
  const p = { type: 'trufi', tr: 3.2, te: 1.6, fa: 50, base: 256, phRes: 1, phFov: 0.85, phOS: 0, fov: 360, thk: 6, gap: 0, slices: 1, bw: 900, nex: 2, pat: 1, normalize: 1, fatsat: 'none' };
  const C = { ...coil('abdomen'), c: [0, 0, 200] };
  // each blood pool (bake: measured at this level): centre, long axis (degrees, from +x toward +y), half length and
  // width; how far its edge comes in across (k) and along (kl) at the end of systole; its outer wall, in its own widths
  const CAV = [{ c: [21.8, -61.6], a: 114, l: 36, w: 18, k: 0.46, kl: 0.14, wall: 1.65 }, { c: [-17.4, -71.8], a: 111, l: 45, w: 18.5, k: 0.32, kl: 0.08, wall: 1.35 }];
  let hi = 0;
  for (let f = 0; f < NPH; f++) {
    // how far squeezed: out in the first third of the beat, filled fast, a pause, topped up by the atria
    const t = f / NPH, S = (x) => Math.sin(Math.min(1, x) * Math.PI / 2) ** 2, s = t < 0.36 ? S(t / 0.36) : t < 0.62 ? 1 - 0.80 * S((t - 0.36) / 0.26) : 0.20 * (1 - S((t - 0.62) / 0.38));
    paint(w, [[-75, 85], [-130, -10], [z - 6, z + 6]], (x, y, zz) => {
      let X = x, Y = y;
      for (const V of CAV) {
        const a = V.a * Math.PI / 180, dx = X - V.c[0], dy = Y - V.c[1], u = (dx * Math.cos(a) + dy * Math.sin(a)) / V.l, q = (-dx * Math.sin(a) + dy * Math.cos(a)) / V.w, r = Math.hypot(u, q);
        if (r > 2.6 || r < 1e-6) continue;
        // where the ring now at r was at rest: the cavity's edge has come in by k, the outer wall by a tenth of that
        const cs = (q / r) ** 2, kk = V.k * cs + V.kl * (1 - cs), e1 = 1 - kk * s, e2 = V.wall - 0.12 * kk * s;
        const R = r < e1 ? r / e1 : r < e2 ? 1 + (r - e1) / (e2 - e1) * (V.wall - 1) : V.wall + (r - e2) / (2.6 - e2) * (2.6 - V.wall);
        X = V.c[0] + dx * R / r; Y = V.c[1] + dy * R / r;
      }
      return codeAt(v0, X, Y, zz);
    });
    const im = scan(w, ['ax', [-5, -30, z]], p, { coil: C, phase: 'q', seed: 60 + f }).images[0]; hi = hi || pct(im, 0.985);
    const g = grey(im, { hi }), o = new Uint8Array(n * n); for (let y = 0; y < n; y++) o.set(g.subarray((y + 38) * 256 + 72, (y + 38) * 256 + 72 + n), y * n);
    names[`p${f}`] = tiles.length; tiles.push(o);
  }
  return { tiles, names, n, cols: 5, phases: NPH };
}

const GROUPS = { brain, labels, planes, mra, spine, knee, liver, bile, heart };
function save(file, q) {
  const w = q.w || q.n, h = q.h || q.n, rows = Math.ceil(q.tiles.length / q.cols), W = w * q.cols, o = new Uint8Array(W * h * rows);
  q.tiles.forEach((t, k) => { const x0 = (k % q.cols) * w, y0 = Math.floor(k / q.cols) * h; for (let y = 0; y < h; y++) o.set(t.subarray(y * w, y * w + w), (y0 + y) * W + x0); });
  png(fileURLToPath(new URL(file, OUT)), W, h * rows, o);
  const { tiles, extra, names, ...rest } = q; return { file, tiles: names, ...rest };
}
function run(name) {
  const g = GROUPS[name](), entry = { [name]: save(`mri_${name}.png`, g) };
  for (const [file, q] of g.extra || []) entry[file.replace(/^mri_|\.png$/g, '')] = save(file, q);
  return entry;
}
const only = process.argv[2], main = import.meta.url === pathToFileURL(process.argv[1]).href;
if (!main);
else if (only) process.stdout.write('@@' + JSON.stringify(run(only)) + '\n');
else {
  // each group is a process of its own, four at a time: a volume and its forks are hundreds of megabytes
  const order = Object.keys(GROUPS), todo = [...order], parts = {}, one = (g) => new Promise((ok, no) => {
    const c = spawn(process.execPath, [fileURLToPath(import.meta.url), g], { stdio: ['ignore', 'pipe', 'inherit'] }); let s = '';
    c.stdout.on('data', (d) => { s += d; }); c.on('close', (code) => { const m = s.match(/@@(.*)/); if (code || !m) no(new Error(g)); else ok(JSON.parse(m[1])); });
  });
  await Promise.all([0, 1, 2, 3].map(async () => { while (todo.length) { const g = todo.shift(); parts[g] = await one(g); } }));
  // in the groups' own order, whichever finished first, so the same bake writes the same file
  writeFileSync(new URL('mri.json', OUT), JSON.stringify(Object.assign({}, ...order.map((g) => parts[g]))));
}
