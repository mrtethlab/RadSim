/* THE CT FILM'S EXAMS, cut from the shipped models in Hounsfield units (not bundled: run it with node).

     node scripts/build-anim-ct.mjs            # -> apps/web/public/anim/ctx_*.png and ctexams.json (under a minute)
     node scripts/build-anim-ct.mjs head       # one group (its manifest printed, not written)

   Each picture is a slice, a slab or a maximum projection through a voxel model whose tissues carry
   their CT numbers, unenhanced or some seconds after a contrast injection (films/ct/slice.js huTable),
   with a disease painted into the tissue where there is one, a scan's noise, and the window that exam
   is read in. Sheets of equal tiles, 8-bit grey, as build-anim-xray.mjs makes them. The 3D rendering's
   tiles hold a class (bone, vessel, kidney) and a shade in each byte. */
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { png, loadVol, fork, paint } from './build-anim-mri-tools.mjs';
import { HU as HUMR, ctSlice } from '../apps/web/src/core/mrAsCT.js';
import { huTable } from '../apps/web/src/anim/films/ct/slice.js';
import { noise3 } from '../apps/web/src/core/pathology.js';

const APP = new URL('../apps/web/', import.meta.url), OUT = new URL('public/anim/', APP);
// the trunk models: which way the patient's left, front and head lie in the volume
const DIR = { chest: { L: [1, 0, 0], A: [0, -1, 0], S: [0, 0, 1] }, chestabdopelvis: { L: [-1, 0, 0], A: [0, 1, 0], S: [0, 0, 1] } };
function open(sub) {
  const h = JSON.parse(readFileSync(new URL(`public/models/${sub}/${sub}.model.json`, APP), 'utf8'));
  const V = { sub, dims: h.dims, s: h.spacing[0], data: new Uint8Array(readFileSync(new URL(`public/models/${sub}/${h.volume}`, APP))), ...DIR[sub] };
  if (sub === 'chestabdopelvis') smallArteries(V);
  return V;
}
/* The trunk was segmented from a scan with contrast, and its small arteries, as bright as bone, came
   out as bone: loose specks and threads of it far from the skeleton. Any piece of bone too small to be
   one is given back to the arteries (id 214). */
function smallArteries(V) {
  const d = V.data, [nx, ny] = V.dims, seen = new Uint8Array(d.length), off = [];
  for (let c = -1; c <= 1; c++) for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) if (a || b || c) off.push((c * ny + b) * nx + a);
  for (let q = 0; q < d.length; q++) {
    if (seen[q] || (d[q] !== 17 && d[q] !== 18)) continue;
    const part = [q]; seen[q] = 1;
    for (let h = 0; h < part.length; h++) for (const o of off) { const p = part[h] + o; if (p >= 0 && p < d.length && !seen[p] && (d[p] === 17 || d[p] === 18)) { seen[p] = 1; part.push(p); } }
    if (part.length < 700) for (const p of part) d[p] = 214;
  }
  // and those that touch the spine: whatever is bright in front of it, between the ribs
  for (let k = 200; k < 266; k++) for (let j = 88; j < 126; j++) for (let i = 62; i < 147; i++) { const p = (k * ny + j) * nx + i; if (d[p] === 17 || d[p] === 18) d[p] = 214; }
}
/* The CT numbers t seconds after the injection, the small arteries with the large, and the heart's one
   label, which in these models is the blood in its chambers. */
const table = (t) => { const a = Float32Array.from(huTable(t)); a[214] = a[29]; a[15] = t > 0 ? 0.55 * a[29] + 0.45 * a[30] : 42; return a; };
const copy = (V) => ({ ...V, data: V.data.slice() });
const neg = (a) => a.map((v) => -v), len = Math.hypot;

// ---------------------------------------------------------------- a slice, a slab, a projection
function noiseField(n, seed) {
  let m = (seed * 48271) >>> 0; const rnd = () => (m = (Math.imul(m, 1664525) + 1013904223) >>> 0) / 4294967296;
  return Float32Array.from({ length: n }, () => (rnd() + rnd() + rnd() + rnd() - 2) * 1.73);
}
/* V: a model; hu: CT number by id. at: the centre, in voxels; U, D: the picture's right and down; size
   [w, h] mm; n: pixels across; thk mm; mode mean (a slice), max (a MIP) or min. */
function cut(V, hu, { at, U, D, size, n, thk = 2, mode = 'mean', noise = 8, seed = 3 }) {
  const { data, dims: [nx, ny, nz], s } = V, ny0 = Math.round(n * size[1] / size[0]), px = size[0] / n / s, out = new Float32Array(n * ny0);
  const N = [U[1] * D[2] - U[2] * D[1], U[2] * D[0] - U[0] * D[2], U[0] * D[1] - U[1] * D[0]];
  const v = (i, j, k) => (i < 0 || j < 0 || k < 0 || i >= nx || j >= ny || k >= nz ? -1000 : hu[data[(k * ny + j) * nx + i]]);
  const m = Math.max(1, Math.round(thk / s * (mode === 'mean' ? 2 : 1.4)));
  for (let r = 0; r < ny0; r++) for (let c = 0; c < n; c++) {
    let acc = mode === 'mean' ? 0 : mode === 'max' ? -2000 : 9000;
    for (let q = 0; q < m; q++) {
      const a = (c + 0.5 - n / 2) * px, b = (r + 0.5 - ny0 / 2) * px, t = ((q + 0.5) / m - 0.5) * thk / s;
      const x = at[0] + U[0] * a + D[0] * b + N[0] * t, y = at[1] + U[1] * a + D[1] * b + N[1] * t, z = at[2] + U[2] * a + D[2] * b + N[2] * t;
      const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z), f = x - i, g = y - j, h = z - k;
      const L = (jj, kk) => v(i, jj, kk) * (1 - f) + v(i + 1, jj, kk) * f;
      const w = (L(j, k) * (1 - g) + L(j + 1, k) * g) * (1 - h) + (L(j, k + 1) * (1 - g) + L(j + 1, k + 1) * g) * h;
      if (mode === 'mean') acc += w / m; else acc = mode === 'max' ? Math.max(acc, w) : Math.min(acc, w);
    }
    out[r * n + c] = acc;
  }
  if (mode === 'mean') for (const st of [1, n]) { const g = out.slice(); for (let q = st; q < out.length - st; q++) out[q] = 0.25 * g[q - st] + 0.5 * g[q] + 0.25 * g[q + st]; }      // the scanner's own blur
  if (noise) {                                                   // a soft kernel's grain
    const g0 = noiseField(out.length, seed), src = out.slice();
    for (let r = 1; r < ny0 - 1; r++) for (let c = 1; c < n - 1; c++) { const p = r * n + c; out[p] = src[p] + noise * 1.9 * (0.25 * g0[p] + 0.125 * (g0[p - 1] + g0[p + 1] + g0[p - n] + g0[p + n]) + 0.0625 * (g0[p - n - 1] + g0[p - n + 1] + g0[p + n - 1] + g0[p + n + 1])); }
  }
  return { nx: n, ny: ny0, v: out };
}
const win = (im, W, L) => ({ nx: im.nx, ny: im.ny, g: Uint8Array.from(im.v, (h) => Math.round(255 * Math.max(0, Math.min(1, (h - L + W / 2) / W)))) });
const AX = (V) => ({ U: V.L, D: neg(V.A) }), COR = (V) => ({ U: V.L, D: neg(V.S) }), SAG = (V) => ({ U: neg(V.A), D: neg(V.S) });
// paint voxels in a box [[i0, i1], ...]: f(i, j, k, id) gives the new id, or null
function brush(V, box, f) {
  const [nx, ny, nz] = V.dims, d = V.data, lim = [nx, ny, nz], b = box.map(([a, z], q) => [Math.max(0, Math.floor(a)), Math.min(lim[q] - 1, Math.ceil(z))]); let n = 0;
  for (let k = b[2][0]; k <= b[2][1]; k++) for (let j = b[1][0]; j <= b[1][1]; j++) for (let i = b[0][0]; i <= b[0][1]; i++) { const o = (k * ny + j) * nx + i, c = f(i, j, k, d[o]); if (c != null && c !== d[o]) { d[o] = c; n++; } }
  return n;
}
const nz = (cell, seed) => (i, j, k) => noise3([i, j, k], cell, seed);          // -1..1 or 0..1, whichever: used about its mean
// the diseases' own ids
const ID = { CLOT: 200, FLAP: 201, FALSE: 202, HOLE: 203, WALL: 204, CYST: 205, NODULE: 206, TUMOUR: 207, RIM: 208, URINE: 209, STONE: 210, LAC: 211, BLOOD: 212, CALC: 213 };
const withIds = (t, o) => { const a = Float32Array.from(t); for (const k in o) a[ID[k]] = o[k]; return a; };

const GROUPS = {
  // the head: unenhanced, four emergencies; a brain perfusion's maps
  head() {
    const v0 = loadVol('mrbrain'), tiles = {}, at = { c: [0, 14, 20], r: [1, 0, 0], q: [0, 1, 0], n: [0, 0, 1] }, N = 300, FOV = 212;
    Object.assign(HUMR, { infarct: 19, haem: 64, core: 0, pen: 0 });
    const base = v0.codes.length, C = { infarct: 240, haem: 241, core: 242, pen: 243 };
    const mk = () => { const v = fork(v0); for (const k in C) v.codes[C[k]] = { t: k }; return v; };
    void base;
    const isBrain = (c) => c >= 17 && c <= 64;
    const n1 = (x, y, z) => noise3([x, y, z], 13, 3), n2 = (x, y, z) => noise3([x, y, z], 5, 9);
    const mca = (v, w, code) => paint(v, [[14, 90], [-66, 76], [8, 32]], (x, y, z, c) => {
      if (!isBrain(c)) return null; const a = Math.atan2(y - 10, x - 14) * 180 / Math.PI, r = len(x - 14, y - 10), q = n1(x, y, z) * 9 + n2(x, y, z) * 3;
      return a < -36 * w + q || a > 32 * w + q || r < 21 / w + q * 0.7 ? null : code; });
    // the skull's inner face at each angle, from the middle of the head
    const O = [0, 14], inner = Array.from({ length: 360 }, (_, a) => { const t = a * Math.PI / 180; for (let r = 40; r < 110; r += 0.4) { const x = O[0] + r * Math.cos(t), y = O[1] + r * Math.sin(t), g = [x, y, 20].map((q, k) => Math.round((q - v0.origin[k]) / v0.spacing[k])); const c = v0.codes[v0.data[(g[2] * v0.dims[1] + g[1]) * v0.dims[0] + g[0]]]; if (c && (c.t === 'cortical' || c.t === 'marrow' || c.t === 'trabecular')) return r; } return 200; });
    const smooth = inner.map((_, a) => { const s = []; for (let q = -16; q <= 16; q++) s.push(inner[(a + q + 360) % 360]); s.sort((x, y) => x - y); return s[13]; });
    /* Blood between the skull and the brain, f(angle from the side, deg) thick: the brain is squeezed
       along each radius to make room, and its middle pushed across. */
    const under = (f, push) => {
      const a0 = ctSlice(S.normal, at, FOV, N, { thk: 4, noise: 0 }), o = new Float32Array(N * N), g = noiseField(N * N, 5), mm = FOV / N;
      const get = (x, y) => { const u = x / mm + N / 2 - 0.5, v = (y - 14) / mm + N / 2 - 0.5, i = Math.floor(u), j = Math.floor(v), p = u - i, q = v - j, A = (b, c) => a0[Math.max(0, Math.min(N - 1, c)) * N + Math.max(0, Math.min(N - 1, b))]; return (A(i, j) * (1 - p) + A(i + 1, j) * p) * (1 - q) + (A(i, j + 1) * (1 - p) + A(i + 1, j + 1) * p) * q; };
      for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
        const x = (i + 0.5 - N / 2) * mm, y = (j + 0.5 - N / 2) * mm + 14, dx = x - O[0], dy = y - O[1], r = len(dx, dy), a = Math.atan2(dy, dx) * 180 / Math.PI, A = (Math.round(a) + 360) % 360, R = smooth[A], d = f(a);
        let h;
        if (r >= R) h = get(x, y);
        else if (r > R - d) h = 66 - 3 * Math.sin(x * 0.3) * Math.cos(y * 0.23);
        else { const k = R / (R - d), sh = push * Math.exp(-(((dx - 8) / 42) ** 2) - ((dy - 4) / 46) ** 2) * (1 - (r / R) ** 4); h = get(O[0] + dx * (1 + (k - 1) * (r / (R - d)) ** 2) + sh, O[1] + dy * (1 + (k - 1) * (r / (R - d)) ** 2)); }
        o[j * N + i] = h + 2.9 * g[j * N + i] * 0.7;
      }
      return { nx: N, ny: N, v: o };
    };
    const S = { normal: mk(), stroke: mk(), bleed: mk() };
    mca(S.stroke, 1, C.infarct);
    paint(S.bleed, [[-60, 0], [-20, 50], [2, 40]], (x, y, z, c) => (isBrain(c) && len((x + 28) * 1.15, (y - 14) * 0.8, z - 20) < 14 + n2(x, y, z) * 3 ? C.haem : null));
    for (const k in S) tiles[k] = win({ nx: N, ny: N, v: ctSlice(S[k], at, FOV, N, { thk: 4, noise: 2.6, seed: 5 }) }, 80, 38);
    tiles.subdural = win(under((a) => (Math.abs(a) < 80 ? 11 * Math.sqrt(1 - (a / 80) ** 2) : 0), 7), 80, 38);
    tiles.epidural = win(under((a) => { const b = (a + 6) / 32; return Math.abs(b) < 1 ? 21 * (1 - b * b) ** 0.75 : 0; }, 6), 80, 38);
    // perfusion: blood flow (0-90 mL/100 g/min) and the delay to the tissue (0-12 s), tissue by tissue
    const P = mk(); mca(P, 0.72, C.core); mca(P, 1.28, C.pen);
    const T = (flow) => { const o = {}; for (const k of Object.keys(HUMR)) { o[k] = HUMR[k]; HUMR[k] = 0; } HUMR.air = 0; Object.assign(HUMR, flow); const im = ctSlice(P, at, FOV, N, { thk: 6, noise: 0, seed: 5 }); Object.assign(HUMR, o); return im; };
    const soft = (v, r = 2) => { const o = new Float32Array(v.length); for (let j = r; j < N - r; j++) for (let i = r; i < N - r; i++) { let s = 0; for (let b = -r; b <= r; b++) for (let a = -r; a <= r; a++) s += v[(j + b) * N + i + a]; o[j * N + i] = s / (2 * r + 1) ** 2; } return o; };
    const inBrain = T({ gm: 1, wm: 1, gmiron: 1, core: 1, pen: 1, csf: 0 });
    const flow = { nx: N, ny: N, v: soft(T({ gm: 62, wm: 26, gmiron: 55, core: 5, pen: 17 })) }, late = { nx: N, ny: N, v: soft(T({ gm: 1.6, wm: 2, gmiron: 1.6, core: 10.5, pen: 7.6 })) };
    for (let i = 0; i < N * N; i++) if (inBrain[i] < 0.5 - 1000) { flow.v[i] = 0; late.v[i] = 0; }
    tiles.flow = win(flow, 80, 40); tiles.late = win(late, 12, 6);
    return tiles;
  },
  // the chest's vessels: contrast in the pulmonary arteries, then in the aorta
  chest() {
    const V = open('chest'), tiles = {}, o = { ...AX(V), size: [330, 250], n: 396, thk: 2, noise: 9 };
    const tPA = withIds(table(14), { CLOT: 45 }), at = [206, 158, 216]; tPA[30] = 360;
    brush(V, [[60, 340], [60, 260], [198, 260]], (i, j, k, id) => (id === 15 ? 30 : null));        // above the chambers, the heart's label is the pulmonary trunk and its two branches
    tiles.pa = win(cut(V, tPA, { ...o, at }), 700, 160);
    // clots: lodged where the arteries divide, contrast still slipping round them
    const E = copy(V), q = nz(9, 4), OFF = []; for (let c = -3; c <= 3; c++) for (let b = -3; b <= 3; b++) for (let a = -3; a <= 3; a++) if (len(a, b, c) <= 3) OFF.push([a, b, c, len(a, b, c)]);
    const depth = (i, j, k) => { let m = 4; for (const [a, b, c, l] of OFF) if (l < m && V.data[((k + c) * V.dims[1] + j + b) * V.dims[0] + i + a] !== 30) m = l; return m; };
    brush(E, [[60, 340], [60, 256], [204, 228]], (i, j, k, id) => {
      if (id !== 30) return null; const d = depth(i, j, k) + 0.9 * q(i, j, k);
      return (i < 184 && d > 2.6) || (i > 236 && j > 150 && d > 2.8) || ((i < 132 || i > 262) && d > 1.4) ? ID.CLOT : null; });
    tiles.pe = win(cut(E, tPA, { ...o, at }), 700, 160);
    // the aorta: whole, and split down its length by a flap
    const tA = withIds(table(28), { FLAP: 60, FALSE: 210, CALC: 900 }), D = copy(V), aoc = {};
    for (let k = 0; k < 250; k++) { let a = 0, b = 0, n = 0; for (let j = 150; j < 215; j++) for (let i = 175; i < 235; i++) if (V.data[(k * V.dims[1] + j) * V.dims[0] + i] === 29) { a += i; b += j; n++; } if (n) aoc[k] = [a / n, b / n]; }
    brush(D, [[175, 235], [150, 215], [0, 249]], (i, j, k, id) => {
      if (id !== 29 || !aoc[k]) return null; const th = 0.5 + k * 0.012, x = i - aoc[k][0], y = j - aoc[k][1], u = x * Math.cos(th) + y * Math.sin(th), w = -x * Math.sin(th) + y * Math.cos(th), d = u + 1.5 - 0.03 * w * w;
      return Math.abs(d) < 0.9 ? ID.FLAP : d > 0 ? ID.FALSE : null; });
    const L = [206, 158, 176];
    tiles.aorta = win(cut(V, tA, { ...o, at: L }), 600, 160); tiles.dissection = win(cut(D, tA, { ...o, at: L }), 600, 160);
    const sg = { ...SAG(V), size: [330, 250], n: 396, thk: 3, noise: 8, at: [209, 158, 172] };
    tiles.dissectionSag = win(cut(D, tA, sg), 600, 160);
    return tiles;
  },
  // the lung at high resolution: 1 mm slices, a sharp kernel, the lung window
  lung() {
    const V = open('chest'), tiles = {}, K = 214, at = [206, 158, K], o = { ...AX(V), size: [330, 250], n: 396, thk: 1.2, noise: 24 }, t = withIds(table(), { HOLE: -995, WALL: -250, CYST: -930, NODULE: 35 });
    t[1] = -830;
    const pic = (v, a = at) => win(cut(v, t, { ...o, at: a }), 1500, -600);
    tiles.normal = pic(V);
    const a = nz(11, 5), E = copy(V), hash = (x, y, z, q) => { const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7 + q * 53.3) * 43758.5453; return s - Math.floor(s); };
    // emphysema: round holes, each at the middle of a lobule, some run together
    const hole = (i, j, k) => { const C = 10, cx = Math.floor(i / C), cy = Math.floor(j / C), cz = Math.floor(k / C); for (let z = -1; z <= 1; z++) for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) { const X = cx + x, Y = cy + y, Z = cz + z; if (hash(X, Y, Z, 5) > 0.72) continue; if (len(i - (X + hash(X, Y, Z, 1)) * C, j - (Y + hash(X, Y, Z, 2)) * C, k - (Z + hash(X, Y, Z, 3)) * C) < 2.4 + 4.6 * hash(X, Y, Z, 4) + a(i, j, k)) return true; } return false; };
    brush(E, [[0, 389], [0, 296], [K - 4, K + 4]], (i, j, k, id) => (id === 1 && hole(i, j, k) ? ID.HOLE : null));
    tiles.emphysema = pic(E);
    // fibrosis: cysts with walls, stacked under the pleura, thickest at the back of the bases
    const F = copy(V), KF = 150, [nx, ny] = V.dims, dist = new Float32Array(nx * ny).fill(99);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const id = V.data[(KF * ny + j) * nx + i]; if (id !== 1 && id !== 30 && id !== 31) dist[j * nx + i] = 0; }
    for (const s of [1, -1]) for (let q = 0; q < nx * ny; q++) { const p = s > 0 ? q : nx * ny - 1 - q, i = p % nx, j = (p / nx) | 0; for (const [x, y, w] of [[-s, 0, 1], [0, -s, 1], [-s, -s, 1.414], [s, -s, 1.414]]) { const ii = i + x, jj = j + y; if (ii >= 0 && jj >= 0 && ii < nx && jj < ny) dist[p] = Math.min(dist[p], dist[jj * nx + ii] + w); } }
    const CELL = 6.5;
    brush(F, [[0, 389], [0, 296], [KF - 4, KF + 4]], (i, j, k, id) => {
      if (id !== 1) return null; const d = dist[j * nx + i], depth = 7 + 15 * Math.max(0, (j - 120) / 120) + 6 * a(i, j, k); if (d > depth) return null;
      let d1 = 99, d2 = 99; const cx = Math.floor(i / CELL), cy = Math.floor(j / CELL), cz = Math.floor(k / CELL);
      for (let z = -1; z <= 1; z++) for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) { const X = cx + x, Y = cy + y, Z = cz + z, r = len(i - (X + hash(X, Y, Z, 1)) * CELL, j - (Y + hash(X, Y, Z, 2)) * CELL, k - (Z + hash(X, Y, Z, 3)) * CELL); if (r < d1) { d2 = d1; d1 = r; } else if (r < d2) d2 = r; }
      return d2 - d1 < 1.5 ? ID.WALL : ID.CYST; });
    tiles.fibrosisBase = pic(V, [206, 158, KF]); tiles.fibrosis = pic(F, [206, 158, KF]);
    const M = copy(V), c = [118, 120, K];
    brush(M, [[c[0] - 16, c[0] + 16], [c[1] - 16, c[1] + 16], [K - 12, K + 12]], (i, j, k, id) => { if (id !== 1) return null; const x = i - c[0], y = j - c[1], z = k - K, r = len(x, y, z), f = Math.atan2(y, x), sp = 5 + 1.5 * a(i, j, k) + 5.5 * Math.max(0, Math.cos(f * 7 + 1.3 * Math.sin(f * 2))) ** 14; return r < sp ? ID.NODULE : null; });
    tiles.nodule = pic(M);
    return tiles;
  },
  // the abdomen: a liver tumour through the phases; a stone; an injured spleen; a blocked bowel
  abdomen() {
    const V = open('chestabdopelvis'), tiles = {}, o = { ...AX(V), size: [380, 290], n: 380, thk: 4, noise: 7 };
    const T = copy(V), c = [160, 92, 244], q = nz(5, 3);
    brush(T, [[142, 178], [74, 110], [232, 256]], (i, j, k, id) => { if (id !== 11) return null; const r = len(i - c[0], j - c[1], k - c[2]) - q(i, j, k) * 1.4; return r < 8.2 ? ID.TUMOUR : r < 9.4 ? ID.RIM : null; });
    // a hepatocellular carcinoma: fed by the artery, so bright first and washed out after
    const HCC = { none: [-1, 42, 46], arterial: [31, 150, 90], portal: [70, 88, 118], delayed: [240, 72, 122] };
    for (const [k, [t, tum, rim]] of Object.entries(HCC)) tiles['liver.' + k] = win(cut(T, withIds(table(t), { TUMOUR: tum, RIM: rim }), { ...o, at: [104, 80, 244], seed: 3 + t }), 300, 70);
    // a stone stuck in the right ureter, the kidney above it swollen with urine (unenhanced, low dose)
    const K = copy(V); let kc = [0, 0, 0], n = 0;
    brush(K, [[105, 160], [40, 100], [185, 250]], (i, j, k, id) => { if (id === 13) { kc[0] += i; kc[1] += j; kc[2] += k; n++; } return null; });
    kc = kc.map((v) => v / n);
    const hil = [kc[0] - 6, kc[1] + 1, kc[2] - 1], stone = [kc[0] - 14, kc[1] + 5, kc[2] - 27];
    const seg = (p, a, b) => { const d = b.map((v, i) => v - a[i]), t = Math.max(0, Math.min(1, p.reduce((s, v, i) => s + (v - a[i]) * d[i], 0) / d.reduce((s, v) => s + v * v, 0))); return len(...p.map((v, i) => v - a[i] - d[i] * t)); };
    const cal = [[2, 0, 9], [3, 0, 1], [2, 0, -8]].map((v) => v.map((w, i) => w + kc[i]));
    brush(K, [[85, 160], [40, 110], [150, 250]], (i, j, k, id) => {
      const p = [i, j, k]; if (len(...p.map((v, a) => v - stone[a])) < 2.1) return ID.STONE;
      if (seg(p, hil, [stone[0], stone[1], stone[2] + 1]) < 2.2 + 1.2 * Math.max(0, (k - stone[2]) / 30) && id !== 18 && id !== 17) return ID.URINE;
      if (len((i - hil[0]) / 7, (j - hil[1]) / 6, (k - hil[2]) / 9) < 1 || cal.some((q) => len(...p.map((v, a) => v - q[a])) < 4.2 || seg(p, hil, q) < 2)) return id === 17 || id === 18 ? null : ID.URINE;
      return null; });
    const tK = withIds(table(), { URINE: 4, STONE: 1000 });
    tiles['stone.cor'] = win(cut(K, tK, { ...COR(V), size: [380, 290], n: 380, thk: 5, noise: 13, at: [104, (hil[1] + stone[1]) / 2, kc[2] - 14] }), 260, 30);
    tiles['stone.ax'] = win(cut(K, tK, { ...o, noise: 13, at: [104, 80, stone[2]] }), 260, 30);
    // a torn spleen, blood round it and the liver
    const S = copy(V), f = nz(6, 7), spl = [52, 68, 252];
    brush(S, [[24, 90], [30, 112], [222, 282]], (i, j, k, id) => {
      if (id === 12) { const w = Math.abs((j - spl[1]) * 0.8 + (i - spl[0]) * 0.5 + 4 * f(i, j, k)); return w < 2.4 + 1.6 * f(i, j, k) || Math.abs((j - spl[1] - 12) * 0.9 - (i - spl[0]) * 0.4 + 3 * f(i, j, k)) < 1.5 ? ID.LAC : null; }
      if (id === 2 || id === 1) for (let b = -4; b <= 4; b++) for (let a = -4; a <= 4; a++) if (len(a, b) <= 3.4 + f(i, j, k) && V.data[(k * V.dims[1] + j + b) * V.dims[0] + i + a] === 12) return ID.BLOOD;
      return null; });
    const tS = withIds(table(70), { LAC: 48, BLOOD: 42 });
    tiles['spleen.normal'] = win(cut(V, tS, { ...o, at: [104, 80, 252] }), 350, 60); tiles['spleen.torn'] = win(cut(S, tS, { ...o, at: [104, 80, 252] }), 350, 60);
    // the model's own aneurysm of the abdominal aorta
    tiles.aneurysm = win(cut(V, table(30), { ...o, at: [104, 80, 204] }), 450, 110);
    // dual energy: the same slice's iodine alone, and the slice with it taken away
    const a0 = cut(V, table(), { ...o, noise: 0, at: [104, 80, 238] }), a1 = cut(V, table(40), { ...o, noise: 0, at: [104, 80, 238] }), g = noiseField(a0.v.length, 9);
    tiles['de.mix'] = win({ ...a1, v: a1.v.map((v, i) => v + 6 * g[i] * 0.6) }, 400, 60);
    tiles['de.water'] = win({ ...a0, v: a0.v.map((v, i) => v + 9 * g[i] * 0.6) }, 400, 60);
    tiles['de.iodine'] = win({ ...a0, v: a1.v.map((v, i) => v - a0.v[i] + 5 * g[i] * 0.6) }, 260, 120);
    return tiles;
  },
  // maximum projections and a 3D rendering of the arterial phase
  mip() {
    const V = open('chestabdopelvis'), t = Float32Array.from(table(28)), tiles = {}, o = { ...COR(V), size: [260, 390], n: 240, noise: 5 }, at = [104, 82, 222];
    tiles.slice = win(cut(V, t, { ...o, at, thk: 2 }), 600, 180); tiles.mip = win(cut(V, t, { ...o, at: [104, 88, 222], thk: 40, mode: 'max' }), 700, 230);
    const nb = Float32Array.from(t); for (const id of [15, 16, 17, 18]) nb[id] = 40;
    tiles.noBone = win(cut(V, nb, { ...o, at, thk: 200, mode: 'max', noise: 0 }), 330, 215);
    return tiles;
  },
  vr() {
    const V = open('chestabdopelvis'), [nx, ny, nz3] = V.dims, CLS = new Uint8Array(256), F = new Float32Array(V.data.length), tiles = {};
    for (const id of [17, 18]) CLS[id] = 1; for (const id of [29, 35, 36, 37, 38, 39, 43, 44, 214]) CLS[id] = 2; CLS[13] = 3;
    // each class's own presence, smoothed, so that the 2 mm steps do not show
    for (let q = 0; q < F.length; q++) F[q] = CLS[V.data[q]] ? 1 : 0;
    const blur = (st) => { const g = F.slice(); for (let q = st; q < F.length - st; q++) F[q] = 0.25 * g[q - st] + 0.5 * g[q] + 0.25 * g[q + st]; };
    blur(1); blur(nx); blur(nx * ny);
    const n = 200, h = 300, FR = 12, px = 380 / 200 / 2 * 1.02, K0 = 218, val = (x, y, z) => { const i = x | 0, j = y | 0, k = z | 0; if (x < 1 || y < 1 || z < 1 || i >= nx - 2 || j >= ny - 2 || k >= nz3 - 2) return 0; const f = x - i, g = y - j, w = z - k, o = (k * ny + j) * nx + i, L = (p) => F[p] * (1 - f) + F[p + 1] * f; return (L(o) * (1 - g) + L(o + nx) * g) * (1 - w) + (L(o + nx * ny) * (1 - g) + L(o + nx * ny + nx) * g) * w; };
    for (let fr = 0; fr < FR; fr++) {
      const a = fr / FR * 2 * Math.PI, U = [-Math.cos(a), -Math.sin(a), 0], D = [Math.sin(a), -Math.cos(a), 0], g = new Uint8Array(n * h);        // from the front, turning
      for (let r = 0; r < h; r++) for (let c = 0; c < n; c++) {
        const s = (c + 0.5 - n / 2) * px, z = K0 + (h / 2 - r - 0.5) * px; if (z < 1 || z > nz3 - 3) continue;
        for (let d = -130; d < 130; d += 0.7) {
          const x = 104 + U[0] * s + D[0] * d, y = 80 + U[1] * s + D[1] * d; if (x < 1 || y < 1 || x > nx - 3 || y > ny - 3) continue;
          if (val(x, y, z) > 0.42) {
            const e = 1.2, N = [val(x - e, y, z) - val(x + e, y, z), val(x, y - e, z) - val(x, y + e, z), val(x, y, z - e) - val(x, y, z + e)], l = len(...N) || 1;
            const lit = [-D[0] * 0.8 - U[0] * 0.45, -D[1] * 0.8 - U[1] * 0.45, 0.42], sh = Math.max(0, (N[0] * lit[0] + N[1] * lit[1] + N[2] * lit[2]) / l);
            let cls = 0, best = 9; for (let kk = -1; kk <= 2; kk++) for (let jj = -1; jj <= 2; jj++) for (let ii = -1; ii <= 2; ii++) { const X = (x | 0) + ii, Y = (y | 0) + jj, Z = (z | 0) + kk, q = CLS[V.data[(Z * ny + Y) * nx + X]], w = len(X - x, Y - y, Z - z); if (q && w < best) { best = w; cls = q; } }
            g[r * n + c] = cls * 64 + Math.min(63, Math.round(63 * (0.16 + 0.84 * sh) * (1 - 0.35 * (d + 60) / 160))); break;
          }
        }
      }
      tiles['f' + fr] = { nx: n, ny: h, g };
    }
    return tiles;
  },
};
function pack(group, tiles) {
  const names = Object.keys(tiles), w = Math.max(...names.map((k) => tiles[k].nx)), h = Math.max(...names.map((k) => tiles[k].ny)), cols = Math.min(4, names.length), rows = Math.ceil(names.length / cols), o = new Uint8Array(cols * w * rows * h);
  names.forEach((k, i) => { const t = tiles[k], x0 = (i % cols) * w, y0 = Math.floor(i / cols) * h; for (let y = 0; y < t.ny; y++) o.set(t.g.subarray(y * t.nx, (y + 1) * t.nx), (y0 + y) * cols * w + x0); });
  png(new URL(`ctx_${group}.png`, OUT), cols * w, rows * h, o);
  return { file: `ctx_${group}.png`, cols, w, h, tiles: Object.fromEntries(names.map((k, i) => [k, i])) };
}
const me = fileURLToPath(import.meta.url), one = process.argv[2];
if (one) console.log('@@' + JSON.stringify(pack(one, GROUPS[one]())));
else {
  const out = await Promise.all(Object.keys(GROUPS).map((g) => new Promise((res, rej) => {
    const p = spawn(process.execPath, [me, g], { stdio: ['ignore', 'pipe', 'inherit'] }); let s = '';
    p.stdout.on('data', (b) => { s += b; }); p.on('close', (code) => (code ? rej(new Error(`${g}: exit ${code}`)) : res([g, JSON.parse(s.split('@@')[1])])));
  })));
  writeFileSync(new URL('ctexams.json', OUT), JSON.stringify(Object.fromEntries(out)));
  for (const [g, e] of out) console.log(g, Object.keys(e.tiles).join(' '));
}
