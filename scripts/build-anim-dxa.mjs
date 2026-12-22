/* THE DXA FILM'S OTHER EXAMS (not bundled: run it with node).

     node scripts/build-anim-dxa.mjs            # -> apps/web/public/anim/dx_*.png and dxaexams.json
     node scripts/build-anim-dxa.mjs side       # one group (its manifest printed, not written)

   Bone mineral projected through the shipped models, as the scanner would solve it: the spine from the
   side (and with a vertebra wedged, hollowed or crushed), the forearm, the whole body in bone, fat and
   lean; and trabeculae, whole and broken, with what the scanner sees of each. */
import { bake } from './bake-sheets.mjs';
import { open, gauss } from './build-anim-xray.mjs';

const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), len = Math.hypot, smooth = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const MIN = new Float32Array(256); MIN[17] = 0.16; MIN[18] = 0.7; MIN[19] = 0.7; [0.13, 0.2, 0.28, 0.4, 0.52, 0.68, 0.88, 1.1].forEach((v, i) => { MIN[54 + i] = v; });       // g of mineral per cm3
// mineral summed along one axis: a (nu x nv) map, u and v the other two in order, g/cm2
function project(M, axis, w = MIN) {
  const [nx, ny, nz] = M.vol.dims, d = M.vol.data, vs = M.vol.spacingMM[0] / 10, U = axis === 0 ? ny : nx, V = axis === 2 ? ny : nz, a = new Float32Array(U * V);
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const m = w[d[i + nx * (j + ny * k)]]; if (m) a[(axis === 2 ? j : k) * U + (axis === 0 ? j : i)] += m * vs; }
  return { a, U, V, vs };
}
const at = (P, u, v) => { u = clamp(u, 0, P.U - 1.001); v = clamp(v, 0, P.V - 1.001); const i = u | 0, j = v | 0, p = u - i, q = v - j, o = j * P.U + i; return (P.a[o] * (1 - p) + P.a[o + 1] * p) * (1 - q) + (P.a[o + P.U] * (1 - p) + P.a[o + P.U + 1] * p) * q; };
const pic = (W, H, f, noise = 0.012) => { const g = new Uint8Array(W * H); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) g[y * W + x] = 255 * clamp(f(x + 0.5, y + 0.5) + gauss() * noise); return { nx: W, ny: H, g }; };

const GROUPS = {
  side() {
    const M = open('chestabdopelvis'), P = project(M, 0), t = {}, W = 220, H = 380;       // the front to the right
    const L1 = [206, 224], h = L1[1] - L1[0], front = (j) => clamp((j - 46) / 24);      // L1's lower and upper ends, slices; 0 at its back, 1 at its front
    const base = (j, k) => clamp(at(P, j, k) / 3.4) ** 0.75;
    // shape: how much of L1's height is left at each place, front to back; everything above comes down with it
    const view = (shape, [j0, k0, s], hollow = 0) => pic(W, H, (x, y) => {
      const j = j0 + x * s, k = k0 + (H - y) * s, f = front(j);
      if (hollow) {                                                                     // each end bowed in, its disc swelling after it (mid-discs at 206 and 225)
        const d = hollow * h * Math.sin(Math.PI * f) ** 1.2, E0 = 208.0, E1 = 222.6, M0 = 206.2, M1 = 224.8;
        if (k <= M0 || k >= M1) return base(j, k); if (k < E0 + d) return base(j, M0 + (k - M0) * (E0 - M0) / (E0 + d - M0)); if (k > E1 - d) return base(j, M1 - (M1 - k) * (M1 - E1) / (M1 - E1 + d));
        const q = (E1 - E0) / (E1 - E0 - 2 * d); return clamp(base(j, E0 + (k - E0 - d) * q) * q ** 0.45);
      }
      if (!shape) return base(j, k);
      const r = shape(f), top = L1[0] + h * r; if (k <= L1[0]) return base(j, k); if (k < top) return clamp(base(j, L1[0] + (k - L1[0]) / r) * (1 / r) ** (0.45 * f)); return base(j, k + h * (1 - r));
    });
    const far = [12, 140, 0.5], near = [24, 164, 0.27];
    t.whole = view(null, far); t.near = view(null, near); t.wedge = view((f) => 1 - 0.38 * smooth(0, 1, f), near); t.hollow = view(null, near, 0.19); t.crush = view(() => 0.52, near);
    return t;
  },
  arm() {
    const M = open('upperextremity'), P = project(M, 1), W = 220, H = 380, s = 0.52;
    return { fore: pic(W, H, (x, y) => clamp(at(P, 72 + (x - W / 2) * s, 98 + (H - y) * s) / 1.5) ** 0.7) };
  },
  // the body from the front: bone mineral, and in each line how much is fat (0..1) and how thick it is
  body() {
    const M = open('wholebody'), fat = new Float32Array(256), lean = new Float32Array(256); fat[2] = 0.92; for (let m = 3; m <= 15; m++) lean[m] = 1.05; lean[16] = 1.1; lean[23] = 1.05; lean[17] = 0.95; lean[18] = 0.9; lean[1] = 0.25;
    { // contrast in the heart and a neck vein was dense enough to be labelled bone: thick lumps where no bone is thick; and crumbs
      const [nx, ny, nz] = M.vol.dims, d = M.vol.data, ix = (i, j, k) => i + nx * (j + ny * k), bone = (o) => d[o] === 17 || d[o] === 18, R = 3, D = 6;
      for (const [i0, i1, j0, j1, k0, k1] of [[84, 170, 97, 130, 516, 560], [138, 176, 56, 122, 636, 678]]) {
        const core = []; for (let k = k0; k < k1; k++) for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) { let all = true; for (let c = -R; c <= R && all; c++) for (let b = -R; b <= R && all; b++) for (let a = -R; a <= R; a++) if (!bone(ix(i + a, j + b, k + c))) { all = false; break; } if (all) core.push([i, j, k]); }
        const kill = new Set(); for (const [i, j, k] of core) for (let c = -D; c <= D; c++) for (let b = -D; b <= D; b++) for (let a = -D; a <= D; a++) if (j + b >= j0) kill.add(ix(i + a, j + b, k + c)); for (const o of kill) if (bone(o)) d[o] = 8;
      }
      for (let k = 285; k < 365; k++) for (let j = 0; j < ny; j++) for (let i = 106; i < 128; i++) if (bone(ix(i, j, k))) d[ix(i, j, k)] = 0;      // a monitoring lead between the knees
      const seen = new Uint8Array(d.length), st = []; for (let o = 0; o < d.length; o++) if (!seen[o] && bone(o)) { const c = [o]; seen[o] = 1; st.push(o); while (st.length) { const p = st.pop(); for (const q of [p - 1, p + 1, p - nx, p + nx, p - nx * ny, p + nx * ny]) if (q >= 0 && q < d.length && !seen[q] && bone(q)) { seen[q] = 1; st.push(q); c.push(q); } } if (c.length < 260) for (const p of c) d[p] = 2; }
    }
    const B = project(M, 1), F = project(M, 1, fat), L = project(M, 1, lean), W = 200, H = Math.round(200 * B.V / B.U), s = B.U / W, q = (P, f) => pic(W, H, (x, y) => f(at(P, x * s, B.V - 1 - y * s), x, y), 0);
    const sum = (P) => P.a.reduce((p, v) => p + v, 0) * P.vs * P.vs / 1000; console.error('kg: bone', sum(B).toFixed(2), 'fat', sum(F).toFixed(1), 'lean', sum(L).toFixed(1));
    return { bone: q(B, (v) => clamp(v / 2.2) ** 0.8), fat: q(F, (f, x, y) => { const l = at(L, x * s, B.V - 1 - y * s); return f + l > 0.4 ? 0.02 + 0.98 * f / (f + l) : 0; }), mass: q(F, (f, x, y) => clamp((f + at(L, x * s, B.V - 1 - y * s)) / 26)) };
  },
  // a 16 mm square of trabeculae, whole and thinned to broken struts, at the same mineral overall; and through the scanner's 1 mm beam
  texture() {
    const N = 320, t = {}, h = (a, b, c) => { const z = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453; return z - Math.floor(z); };
    const net = (cell, r, lose, s) => { const G = Math.ceil(N / cell) + 2, p = (i, j) => [(i - 0.5 + 0.55 * (h(i, j, s) - 0.5)) * cell, (j - 0.5 + 0.55 * (h(i, j, s + 1) - 0.5)) * cell], S = []; for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) { const a = p(i, j); if (h(i, j, s + 2) > lose * 1.35) S.push([...a, ...p(i + 1, j), r * (0.7 + 0.4 * h(i, j, s + 4))]); if (h(i, j, s + 3) > lose * 0.65) S.push([...a, ...p(i, j + 1), r * (0.9 + 0.5 * h(i, j, s + 5))]); }
      const o = new Float32Array(N * N); for (const [a, b, c, d, w] of S) { const x0 = Math.max(0, Math.floor(Math.min(a, c) - w - 2)), x1 = Math.min(N - 1, Math.ceil(Math.max(a, c) + w + 2)), y0 = Math.max(0, Math.floor(Math.min(b, d) - w - 2)), y1 = Math.min(N - 1, Math.ceil(Math.max(b, d) + w + 2)); for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const q = clamp(((x - a) * (c - a) + (y - b) * (d - b)) / ((c - a) ** 2 + (d - b) ** 2)), e = len(x - a - (c - a) * q, y - b - (d - b) * q); o[y * N + x] = Math.max(o[y * N + x], smooth(w + 1, w - 1, e)); } } return o; };
    const good = net(17, 2.1, 0, 3), poor = net(27, 4.3, 0.24, 11), mean = (a) => a.reduce((p, v) => p + v, 0) / a.length, mg = mean(good), mp = mean(poor);
    const seen = (a, m) => { const c = 20, n = N / c, v = new Float32Array(n * n); for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) v[((y / c) | 0) * n + ((x / c) | 0)] += a[y * N + x] / (c * c); return pic(N, N, (x, y) => 0.5 + 1.1 * (v[((y / c) | 0) * n + ((x / c) | 0)] - m), 0); };
    console.error('texture means', mg.toFixed(3), mp.toFixed(3)); t.good = pic(N, N, (x, y) => 0.06 + 0.86 * good[(y | 0) * N + (x | 0)]); t.poor = pic(N, N, (x, y) => 0.06 + 0.86 * poor[(y | 0) * N + (x | 0)]); t['good.seen'] = seen(good, mg); t['poor.seen'] = seen(poor, mp);
    return t;
  },
};
await bake(import.meta.url, GROUPS, { prefix: 'dx', manifest: 'dxaexams.json' });
