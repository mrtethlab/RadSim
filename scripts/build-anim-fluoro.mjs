/* THE FLUOROSCOPY FILM'S PROCEDURES (not bundled: run it with node).

     node scripts/build-anim-fluoro.mjs          # -> apps/web/public/anim/fl_*.png and fluoroexams.json
     node scripts/build-anim-fluoro.mjs vessels  # one group (its manifest printed, not written)

   The patient is a radiograph of the shipped trunk (build-anim-xray.mjs film); the contrast is laid over
   it, ray by ray: the length of each ray inside the bowel, a vessel, the bladder or a duct, taken from
   that organ's own voxels as a smooth surface, so that a lumen can be narrowed, coated, stented or
   refilled. Dark is dense, as on a fluoroscope's screen; a subtracted run is the contrast alone. */
import { bake } from './bake-sheets.mjs';
import { open as openCT } from './build-anim-ct.mjs';
import { open as openXR, film, withLesion, trunk, gauss } from './build-anim-xray.mjs';
import { bileVol } from './build-anim-mri.mjs';
import { noise3 } from '../apps/web/src/core/pathology.js';

const len = Math.hypot, clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
/* How deep each voxel of an organ lies under its surface (voxels), smoothed: a field whose level d
   is the organ shrunk by d all round. */
function depthField(V, ids) {
  const [nx, ny, nz] = V.dims, D = new Float32Array(V.data.length), IN = new Uint8Array(256); for (const i of ids) IN[i] = 1;
  for (let q = 0; q < D.length; q++) D[q] = IN[V.data[q]] ? 99 : 0;
  const N = []; for (let c = -1; c <= 0; c++) for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const o = (c * ny + b) * nx + a; if (o < 0) N.push([o, len(a, b, c)]); }
  for (let q = 0; q < D.length; q++) if (D[q]) for (const [o, w] of N) { const v = q + o >= 0 ? D[q + o] + w : 0; if (v < D[q]) D[q] = v; }
  for (let q = D.length - 1; q >= 0; q--) if (D[q]) for (const [o, w] of N) { const v = q - o < D.length ? D[q - o] + w : 0; if (v < D[q]) D[q] = v; }
  for (const st of [1, nx, nx * ny]) { const g = D.slice(); for (let q = st; q < D.length - st; q++) D[q] = 0.25 * g[q - st] + 0.5 * g[q] + 0.25 * g[q + st]; }
  return (x, y, z) => { const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z); if (i < 0 || j < 0 || k < 0 || i > nx - 2 || j > ny - 2 || k > nz - 2) return 0; const f = x - i, g = y - j, h = z - k, o = (k * ny + j) * nx + i, L = (p) => D[p] * (1 - f) + D[p + 1] * f; return (L(o) * (1 - g) + L(o + nx) * g) * (1 - h) + (L(o + nx * ny) * (1 - g) + L(o + nx * ny + nx) * g) * h; };
}
/* The length (cm) each ray of a picture spends inside, inside(x, y, z) being 0..1 at a voxel position.
   An AP projection of the trunk: the rays run front to back, spreading from a focal spot 100 cm from
   the receptor, as the film under it (o: its c, size, n). */
function lengths(V, inside, { at, size, n, sid = 100, gap = 14, rows = null, box = null }) {
  const ny = rows || Math.round(n * size[1] / size[0]), out = new Float32Array(n * ny), s = V.s / 10, px = size[0] / n, half = V.dims.map((q) => q / 2), step = 0.5;
  const Lx = V.L[0], Ay = V.A[1];                       // the axes the patient's left and front lie on
  const y0 = box ? box[0] : 0, y1 = box ? box[1] : V.dims[1];
  for (let r = 0; r < ny; r++) for (let c = 0; c < n; c++) {
    const u = (c + 0.5 - n / 2) * px, w = (ny / 2 - r - 0.5) * px; let t = 0;
    for (let y = y0; y < y1; y += step) {
      const ant = (y - half[1]) * Ay * s - at[1], m = (sid - gap - ant) / sid;                             // how far down the beam this depth lies: the rays' spread there
      const x = half[0] + (at[0] + u * m) * Lx / s, z = half[2] + (at[2] + w * m) / s, v = inside(x, y, z); if (v > 0) t += v;
    }
    out[r * n + c] = t * step * s * len(1, u / sid, w / sid);
  }
  return { nx: n, ny, t: out };
}
const G = (v) => Math.round(255 * clamp(v));
// the patient under the contrast: a film's transmission through the trunk, as a screen shows it
function under(M, { at, size, n, kv = 80 }) {
  const { L, S, P } = trunk(M), T = film(M, { c: [L[0] * at[0], P[1] * -at[1], at[2]], beam: P, up: S, right: L, size, n, sid: 100, gap: 14, kv, raw: true });
  const a = T.sig.map((v) => Math.log(Math.max(1e-7, v))), q = Float32Array.from(a).sort(); return { nx: T.nx, ny: T.ny, a, lo: q[Math.floor(q.length * 0.01)], hi: q[Math.floor(q.length * 0.97)] };
}
const live = (U, add, { noise = 0.035, deep = 0.75 } = {}) => ({ nx: U.nx, ny: U.ny, g: Uint8Array.from(U.a, (v, i) => { const g = 0.2 + 0.68 * clamp((v - U.lo) / (U.hi - U.lo)); return G(g * (1 - deep) + deep * g * Math.exp(-add(i)) + gauss() * noise * (0.4 + g * 0.6)); }) });
const dsa = (add, nx, ny, noise = 0.022) => ({ nx, ny, g: Uint8Array.from({ length: nx * ny }, (_, i) => G(0.08 + 0.74 * Math.exp(-add(i)) + gauss() * noise)) });
// a smooth step across a surface
const edge = (d) => clamp(d + 0.5);

const GROUPS = {
  bowel() {
    const V = openCT('chestabdopelvis'), M = openXR('chestabdopelvis'), tiles = {}, o = { at: [0, 0, 1.4], size: [35, 35], n: 350 }, U = under(M, o);
    const sm = depthField(V, [50, 51]), st = depthField(V, [49]), co = depthField(V, [52]);
    const plicae = (x, y, z) => { const d = sm(x, y, z); if (d < 0.3) return 0; const f = Math.sin(x * 1.25 + y * 0.8 + z * 1.1 + 5 * noise3([x, y, z], 9, 6)); return edge(d - 0.7) * (0.34 + 0.9 * clamp((2.6 - d) / 1.6) * clamp(0.5 + 0.9 * f)); };          // thin barium, and the folds it lies between
    const small = lengths(V, plicae, o), stom = lengths(V, (x, y, z) => edge(st(x, y, z) - 0.8), o);
    tiles.small = live(U, (i) => 0.75 * small.t[i] + 0.25 * stom.t[i]);
    // the colon: full of barium; then coated with it and blown up with gas; then with a cancer's stricture
    const full = lengths(V, (x, y, z) => edge(co(x, y, z) - 0.8), o); tiles.colon = live(U, (i) => 0.8 * full.t[i]);
    const coat = lengths(V, (x, y, z) => { const d = co(x, y, z); return edge((d - 0.7) * 1.4) * edge((1.9 - d) * 1.4); }, o), gas = lengths(V, (x, y, z) => edge(co(x, y, z) - 1.6), o);
    tiles.double = live(U, (i) => 0.62 * coat.t[i] - 0.17 * gas.t[i]);
    // where: the middle of the descending colon (the patient's left is low i)
    let c = [0, 0, 0], n = 0; for (let k = 172; k < 178; k++) for (let j = 0; j < V.dims[1]; j++) for (let i = 30; i < 66; i++) if (V.data[(k * V.dims[1] + j) * V.dims[0] + i] === 52) { c[0] += i; c[1] += j; c[2] += k; n++; }
    c = c.map((v) => v / n);
    const choke = (x, y, z) => { const r = Math.abs(z - c[2]), near = len(x - c[0], y - c[1]) < 26 ? 1 : 0; return near * clamp((9.5 - r) / 2.2); };
    const nar = (x, y, z) => { const k = choke(x, y, z), d = co(x, y, z); return k <= 0 ? d : d * (1 - k) + k * (2.1 + 0.8 * noise3([x, y, z], 3, 4) - len(x - c[0] - 1.5 * Math.sin(z * 0.5), y - c[1])) ; };
    const coat2 = lengths(V, (x, y, z) => { const d = nar(x, y, z); return edge((d - 0.7) * 1.4) * edge((1.9 - d) * 1.4); }, o), gas2 = lengths(V, (x, y, z) => edge(nar(x, y, z) - 1.6), o);
    tiles.cancer = live(U, (i) => 0.62 * coat2.t[i] - 0.17 * gas2.t[i]);
    console.error('stricture at', c.map((v) => v.toFixed(0)).join());
    return tiles;
  },
  // the arteries, subtracted: the aneurysm and its stent graft; an iliac narrowing, opened and stented
  vessels() {
    const V = openCT('chestabdopelvis'), tiles = {}, AR = [29, 43, 44], a = depthField(V, AR), o = { at: [0, 0, -2.5], size: [24, 30], n: 288 }, [nx, ny] = V.dims;
    const kid = depthField(V, [13]), twig = depthField(V, [214]);
    const rest = lengths(V, (x, y, z) => 0.10 * edge(kid(x, y, z) - 0.7) + 0.8 * edge((twig(x, y, z) - 0.35) * 2), o);
    // centres of the artery's pieces, level by level
    const piece = (k, ids, side) => { let s = [0, 0], m = 0; for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) if (ids.includes(V.data[(k * ny + j) * nx + i]) && (!side || (side > 0 ? i > 105 : i <= 105))) { s[0] += i; s[1] += j; m++; } return m ? [s[0] / m, s[1] / m, k, m] : null; };
    const whole = lengths(V, (x, y, z) => edge(a(x, y, z) - 0.6), o);
    tiles.aneurysm = dsa((i) => 0.42 * whole.t[i] + rest.t[i], whole.nx, whole.ny);
    // the graft: from the neck, through the sac, a leg into each iliac
    const neck = piece(226, [29]), fork = 186, R = piece(172, [43]), L = piece(172, [44]);
    console.error('neck', neck, 'legs', R, L);
    const P = [[neck[0], neck[1], 232], [neck[0] * 0.55 + (R[0] + L[0]) * 0.225, (neck[1] + R[1] + L[1]) / 3, fork + 14]];
    const seg = (p, q, w) => { const d = w.map((v, i) => v - q[i]), t = clamp(p.reduce((s, v, i) => s + (v - q[i]) * d[i], 0) / d.reduce((s, v) => s + v * v, 0)); return len(...p.map((v, i) => v - q[i] - d[i] * t)); };
    const legs = [[P[1], [R[0], R[1], 172]], [P[1], [L[0], L[1], 172]]];
    const graft = (x, y, z) => Math.max((z < 232 && z > fork ? 7 + 4.6 * clamp((z - fork - 14) / 32) : -9) - seg([x, y, z], P[0], P[1]), 4 - Math.min(seg([x, y, z], ...legs[0]), seg([x, y, z], ...legs[1])));
    const lumen = (x, y, z) => (z > 231 || z < 172 ? a(x, y, z) - 0.6 : graft(x, y, z));
    const gl = lengths(V, (x, y, z) => edge(lumen(x, y, z)), o), wires = lengths(V, (x, y, z) => { if (z > 232 || z < 172) return 0; const g = graft(x, y, z); if (Math.abs(g + 0.2) > 0.7) return 0; const th = Math.atan2(y - 82, x - (z > fork + 10 ? P[1][0] : x > (R[0] + L[0]) / 2 ? R[0] : L[0])), zig = Math.abs(((th * 5 / Math.PI) % 2 + 2) % 2 - 1), f = ((z / 5.5 + zig * 0.85) % 1 + 1) % 1; return f < 0.16 ? 1 : 0; }, o);
    tiles.graft = dsa((i) => 0.42 * gl.t[i] + rest.t[i] + 1.1 * wires.t[i], gl.nx, gl.ny);
    return tiles;
  },
  // the artery of the thigh, 6 mm across, narrowed by a plaque: a balloon, then a stent. (Drawn as its own
  // geometry, 13 x 16 cm: smoother than the model's 2 mm voxels.)
  thigh() {
    const n = 260, h = 320, mm = 0.5, tiles = {}, y0 = 150, T = (f) => { const o = new Float32Array(n * h); for (let r = 0; r < h; r++) for (let c = 0; c < n; c++) o[r * n + c] = f(c, r); return o; };
    const cx = (y) => 128 + 9 * Math.sin(y / 95 + 0.4) + 2.5 * Math.sin(y / 31), chord = (d, r) => (d < r ? 2 * Math.sqrt(r * r - d * d) * mm / 10 : 0);
    // the main artery's half-width at a height (px), its plaque eating in from one side
    const R = (y, w) => (6.2 - y * 0.0045) * (1 - w * (0.86 * Math.exp(-(((y - y0) / 13) ** 2)) + 0.25 * Math.exp(-(((y - y0 - 34) / 9) ** 2)))), off = (y, w) => w * 3.2 * Math.exp(-(((y - y0) / 15) ** 2));
    const sl = (y) => Math.sqrt(1 + ((cx(y + 1) - cx(y - 1)) / 2) ** 2);
    const main = (w) => T((x, y) => chord(Math.abs(x + 0.5 - cx(y) - off(y, w)) / sl(y), R(y, w)));
    // branches: [start on the artery, then points], width; the thin ones are the body's own way round
    const B = [[2.4, [cx(28), 28], [104, 60], [84, 120], [70, 200], [62, 310]], [1.3, [cx(70), 70], [156, 92], [178, 140], [196, 190], [205, 260]], [1.1, [88, 110], [66, 132], [48, 168], [40, 220]], [1, [cx(112), 112], [156, 128], [161, 152], [154, 176], [cx(196), 194]], [0.9, [cx(228), 228], [152, 250], [160, 300]], [0.8, [cx(118), 118], [108, 134], [104, 156], [110, 178], [cx(190), 188]], [1, [cx(262), 262], [104, 284], [98, 318]]];
    const near = (x, y, P) => { let m = 1e9; for (let i = 0; i + 1 < P.length; i++) { const [a, b] = [P[i], P[i + 1]], dx = b[0] - a[0], dy = b[1] - a[1], t = clamp(((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy)); m = Math.min(m, len(x - a[0] - dx * t, y - a[1] - dy * t)); } return m; };
    const curve = (P) => { const o = []; for (let i = 0; i + 1 < P.length; i++) for (let k = 0; k < 8; k++) { const t = k / 8, g = (q) => P[Math.max(0, Math.min(P.length - 1, i + q))], C = (a) => 0.5 * (2 * g(0)[a] + (g(1)[a] - g(-1)[a]) * t + (2 * g(-1)[a] - 5 * g(0)[a] + 4 * g(1)[a] - g(2)[a]) * t * t + (3 * g(0)[a] - g(-1)[a] - 3 * g(1)[a] + g(2)[a]) * t ** 3); o.push([C(0), C(1)]); } o.push(P[P.length - 1]); return o; };
    const CB = B.map(([r, ...P]) => [r, curve(P)]), side = T((x, y) => { let t = 0; for (const [r, P] of CB) t = Math.max(t, chord(near(x + 0.5, y + 0.5, P), r)); return t; });
    const run = (A, extra = null) => { const o = T((x, y) => Math.max(A[y * n + x], side[y * n + x] * 0.9) * 3.4 + (extra ? extra[y * n + x] : 0)); return dsa((i) => o[i], n, h); };
    const shut = main(1), open = main(0.07); tiles.narrow = run(shut); tiles.open = run(open);
    const saw = (v) => Math.abs((((v % 1) + 1) % 1) - 0.5) * 2, mesh = T((x, y) => { const u = (x + 0.5 - cx(y)) / sl(y) / 6.4; if (Math.abs(u) > 1 || Math.abs(y - y0 - 8) > 46) return 0; const a = Math.asin(u) / Math.PI * 2.5; return (saw(y / 10 + a) < 0.17 ? 0.5 : 0) + (saw(y / 10 - a) < 0.17 ? 0.5 : 0) + (Math.abs(u) > 0.9 ? 0.25 : 0); });
    tiles.stent = run(open, mesh);
    const wire = (x, y) => (Math.abs(x + 0.5 - cx(y)) < 0.9 ? 0.55 : 0), bal = T((x, y) => { const e = Math.abs(y - y0 - 4), r = e < 34 ? 6.1 : 6.1 - (e - 34) * 0.55, d = Math.abs(x + 0.5 - cx(y)); return chord(d, Math.max(0, r)) * 2.6 + wire(x, y) + (Math.abs(e - 34) < 2 && d < 1.6 ? 1.2 : 0); });
    tiles.balloon = dsa((i) => bal[i], n, h);
    return tiles;
  },
  // the bladder filled, and what should not happen: contrast running back up to the kidney
  bladder() {
    const V = openCT('chestabdopelvis'), M = openXR('chestabdopelvis'), tiles = {}, o = { at: [0, 0, -6.5], size: [32, 38], n: 288 }, U = under(M, o), b = depthField(V, [5]), k = depthField(V, [13]);
    const full = lengths(V, (x, y, z) => edge(b(x, y, z) - 0.7), o); tiles.full = live(U, (i) => 0.42 * full.t[i]);
    // up the left ureter: a tube from the bladder's corner to the kidney's middle, and the calyces
    let c = [0, 0, 0], n = 0; for (let z = 185; z < 250; z++) for (let y = 40; y < 100; y++) for (let x = 48; x < 100; x++) if (V.data[(z * V.dims[1] + y) * V.dims[0] + x] === 13) { c[0] += x; c[1] += y; c[2] += z; n++; } c = c.map((v) => v / n);
    const path = [[92, 78, 121], [84, 72, 130], [76, 74, 145], [80, 78, 165], [78, 76, 185], [c[0] + 12, c[1] + 2, c[2] - 12], [c[0] + 7, c[1], c[2]]], cal = [[2, 0, 11], [-1, 2, 5], [-2, -2, -3], [1, 0, -10]].map((q) => q.map((v, i) => v + c[i])), hil = [c[0] + 6, c[1], c[2]];
    const seg = (p, q, w) => { const d = w.map((v, i) => v - q[i]), t = clamp(p.reduce((s, v, i) => s + (v - q[i]) * d[i], 0) / d.reduce((s, v) => s + v * v, 0)); return len(...p.map((v, i) => v - q[i] - d[i] * t)); };
    const up = lengths(V, (x, y, z) => { if (x > 100 || z < 112) return 0; const p = [x, y, z]; let d = -9; for (let i = 0; i + 1 < path.length; i++) d = Math.max(d, 1.5 + 0.35 * Math.sin(z * 0.35) - seg(p, path[i], path[i + 1])); d = Math.max(d, 1 - len((x - hil[0]) / 5, (y - hil[1]) / 3.6, (z - hil[2]) / 7) > 0 ? 1 : -9); for (const q of cal) d = Math.max(d, 1.3 - seg(p, hil, q), 2.7 - len(...p.map((v, i) => v - q[i]))); return edge(d); }, { ...o, box: [40, 110] });
    void k; tiles.reflux = live(U, (i) => 0.42 * full.t[i] + 1.0 * up.t[i]);
    return tiles;
  },
  // the bile ducts, contrast run in through an endoscope: stones show as gaps in it
  ducts() {
    const v = bileVol(), [nx, ny, nz] = v.dims, s = v.spacing, n = 280, fov = 190, out = new Float32Array(n * n), c = [-52, 92], tiles = {};
    const at = (x, z) => { let t = 0; const i = (x - v.origin[0]) / s[0], k = (z - v.origin[2]) / s[2], a = Math.floor(i), b = Math.floor(k), f = i - a, g = k - b; if (a < 0 || b < 0 || a > nx - 2 || b > nz - 2) return 0;
      for (let j = 0; j < ny; j++) for (const [p, q, w] of [[a, b, (1 - f) * (1 - g)], [a + 1, b, f * (1 - g)], [a, b + 1, (1 - f) * g], [a + 1, b + 1, f * g]]) if (v.data[(q * ny + j) * nx + p] === 95) t += w; return t * s[1] / 10; };
    for (let r = 0; r < n; r++) for (let q = 0; q < n; q++) out[r * n + q] = at(c[0] + (q + 0.5 - n / 2) * fov / n, c[1] - (r + 0.5 - n / 2) * fov / n);
    const bl = (a, st) => { const g = a.slice(); for (let i = st; i < a.length - st; i++) a[i] = 0.25 * g[i - st] + 0.5 * g[i] + 0.25 * g[i + st]; }; bl(out, 1); bl(out, n);
    const M = openXR('chestabdopelvis'), U = under(M, { at: [-5, 0, 3], size: [19, 19], n, kv: 80 });
    tiles.stones = live(U, (i) => 1.7 * out[i]);
    return tiles;
  },
  // a broken shin: seen, pulled straight, and held with a nail
  nail() {
    const M = openXR('lowerextremity'), tiles = {}, half = M.half, [nx, ny] = M.vol.dims, s = M.vol.spacingMM.map((v) => v / 10), d = M.vol.data;
    // the tibia level by level: the largest piece of bone in the slice, within the leg
    const kn = M.ctx.point('knee'), an = M.ctx.point('ankle'), K0 = Math.round((an[2] + 2) / s[2]), K1 = Math.round((kn[2] - 4) / s[2]), ax = [];
    for (let k = K0; k <= K1; k++) {
      const seen = new Uint8Array(nx * ny); let best = null;
      for (let q = 0; q < nx * ny; q++) { const id = (p) => d[k * nx * ny + p]; if (seen[q] || (id(q) !== 17 && id(q) !== 18)) continue; const part = [q]; seen[q] = 1; for (let h = 0; h < part.length; h++) for (const o of [1, -1, nx, -nx]) { const p = part[h] + o; if (p >= 0 && p < nx * ny && !seen[p] && (id(p) === 17 || id(p) === 18)) { seen[p] = 1; part.push(p); } } if (!best || part.length > best.length) best = part; }
      if (!best) continue; let x = 0, y = 0; for (const p of best) { x += p % nx; y += Math.floor(p / nx); } ax.push([(x / best.length + 0.5) * s[0], (y / best.length + 0.5) * s[1], (k + 0.5) * s[2], best]);
    }
    const mid = an[2] + 0.38 * (kn[2] - an[2]), near = ax.reduce((a, b) => (Math.abs(b[2] - mid) < Math.abs(a[2] - mid) ? b : a)), c = [near[0] - half[0], near[1] - half[1], (an[2] + kn[2]) / 2 - half[2] + 1];
    const o = { c, beam: [1, 0, 0], right: [0, 1, 0], up: [0, 0, 1], size: [16, 40], n: 176, kv: 64, lut: 'limb', gap: 10, photons: 9000 }, inv = (t) => ({ nx: t.nx, ny: t.ny, g: t.g.map((v) => 238 - Math.round(v * 0.86)) });
    const n0 = film(M, o); withLesion(M, 'tibialShaftFx', {}, () => { tiles.broken = inv(film(M, { ...o, win: n0.rs })); });
    // straight again: a line across the bone; then the nail down its middle, a screw at each end
    const slope = 0.7, keep = d.slice();
    for (const [x, , z, part] of ax) for (const p of part) for (const k of [Math.round(z / s[2] - 0.5)]) { const X = (p % nx + 0.5) * s[0]; if (Math.abs(z - mid - slope * (X - x)) < 0.09) d[k * nx * ny + p] = 10; }
    tiles.straight = inv(film(M, { ...o, win: n0.rs }));
    const T = 25, top = ax[ax.length - 1], low = ax[Math.round(1.5 / s[2])];
    for (const [x, y, z] of ax) if (z > low[2]) { const k = Math.round(z / s[2] - 0.5); for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) if (len((i + 0.5) * s[0] - x, (j + 0.5) * s[1] - y) < 0.5) d[k * nx * ny + j * nx + i] = T; }
    for (const [q, w] of [[low, 1.4], [low, 3.2], [top, -1.2], [top, -3]]) { const z = q[2] + w, a = ax.reduce((m, b) => (Math.abs(b[2] - z) < Math.abs(m[2] - z) ? b : m)); let x0 = 1e9, x1 = 0; for (const p of a[3]) { const X = (p % nx + 0.5) * s[0]; x0 = Math.min(x0, X); x1 = Math.max(x1, X); } for (let k = 0; k < M.vol.dims[2]; k++) { if (Math.abs((k + 0.5) * s[2] - z) > 0.25) continue; for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const X = (i + 0.5) * s[0]; if (X > x0 - 0.3 && X < x1 + 0.3 && len((j + 0.5) * s[1] - a[1], (k + 0.5) * s[2] - z) < 0.24) d[k * nx * ny + j * nx + i] = T; } } }
    tiles.nailed = inv(film(M, { ...o, win: n0.rs })); d.set(keep);
    return tiles;
  },
};
await bake(import.meta.url, GROUPS, { prefix: 'fl', manifest: 'fluoroexams.json' });
