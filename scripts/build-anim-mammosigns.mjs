/* THE MAMMOGRAPHY FILM'S SIGNS (not bundled: run it with node).

     node scripts/build-anim-mammosigns.mjs            # -> apps/web/public/anim/mx_*.png and mammosigns.json
     node scripts/build-anim-mammosigns.mjs calcs      # one group (its manifest printed, not written)

   Close-ups of a mammogram: a projected thickness of gland (fractal texture, strands running to the
   nipple) in fat, with a finding added as its own thickness, then the detector's blur and noise and the
   reader's grey scale. And whole views: a breast with an implant, and a contrast pair. */
import { bake } from './bake-sheets.mjs';
import { noise3 } from '../apps/web/src/core/pathology.js';

const len = Math.hypot, clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), nz = (x, y, cell, s = 1) => noise3([x, y, 0], cell, s), smooth = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
let seed = 7; const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return (seed + 0.5) / 4294967296; };
const gauss = () => Math.sqrt(-2 * Math.log(rnd())) * Math.cos(2 * Math.PI * rnd());
const fbm = (x, y, s, top = 1.6) => { let v = 0, a = 1; for (let c = top, i = 0; i < 6; i++, c /= 2, a *= 0.56) v += a * nz(x, y, c, s + i * 7); return v; };

/* Gland at a point (cm), 0..1: lobules and strands. dir: where the nipple is, the way the strands run. */
function gland(x, y, s, dense, dir = 0) {
  const c = Math.cos(dir), d = Math.sin(dir), wx = x + 0.35 * nz(x, y, 1.3, s + 50), wy = y + 0.35 * nz(x, y, 1.3, s + 60), u = wx * c + wy * d, v = -wx * d + wy * c;
  const ridge = (cell, k, seedN, w) => { const n = nz(u * k, v, cell, seedN); return Math.exp(-((n / w) ** 2)); };
  return clamp(dense + 0.34 * fbm(wx, wy, s) + 0.17 * ridge(1.1, 0.3, s + 80, 0.05) + 0.1 * ridge(0.55, 0.35, s + 90, 0.06), 0, 1.15);
}
// blur n px (box, three times), noise, grey
function finish(W, H, f, { blur = 1, noise = 0.012, lo = 0, hi = 1.25, gamma = 1 } = {}) {
  let a = new Float32Array(W * H); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) a[y * W + x] = f(x, y);
  for (let k = 0; k < blur; k++) { const b = new Float32Array(a.length); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let s = 0, n = 0; for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const X = x + i, Y = y + j; if (X >= 0 && Y >= 0 && X < W && Y < H) { const w = (2 - Math.abs(i)) * (2 - Math.abs(j)); s += w * a[Y * W + X]; n += w; } } b[y * W + x] = s / n; } a = b; }
  const g = new Uint8Array(W * H); for (let i = 0; i < g.length; i++) g[i] = 6 + 246 * clamp((a[i] + gauss() * noise - lo) / (hi - lo)) ** gamma; return { nx: W, ny: H, g };
}
const patch = (cm, add, { s = 3, dense = 0.36, N = 320, dir = 0.5, warp = null, ...o } = {}) => finish(N, N, (i, j) => { let x = ((i + 0.5) / N - 0.5) * cm, y = ((j + 0.5) / N - 0.5) * cm; const g = warp ? gland(...warp(x, y), s, dense, dir) : gland(x, y, s, dense, dir); return g + add(x, y); }, o);
// a lump's projected thickness, its edge e cm soft
const ball = (d, r, e = 0.03) => (d >= r + e ? 0 : Math.sqrt(Math.max(0, 1 - (d / (r + e)) ** 2)) * smooth(r + e, r - e, d) ** 0.4);

const spic = (x0, y0, r = 0.6, n = 22, long = 1.5, s = 11) => {                       // a star: a dense heart, straight strands out of it
  const far = smooth(0.1, 1.2, len(x0, y0)), x = x0 + 0.2 * far * nz(x0, y0, 0.8, s + 3), y = y0 + 0.2 * far * nz(x0, y0, 0.8, s + 4), d = len(x, y), a = Math.atan2(y, x);
  let v = 0.46 * ball(d * (1 + 0.34 * nz(Math.cos(a) * 2, Math.sin(a) * 2, 0.8, s)), r, 0.2) * (0.92 + 0.3 * nz(x, y, 0.35, s + 9));
  for (let k = 0; k < n; k++) { const h = (q) => { const z = Math.sin((k + 1) * 12.9898 * q + s) * 43758.5453; return z - Math.floor(z); }, th = (k + 0.7 * h(1)) / n * 2 * Math.PI, L = r + long * (0.35 + 0.65 * h(2)); let da = Math.atan2(Math.sin(a - th - 0.12 * d * (h(3) - 0.5)), Math.cos(a - th - 0.12 * d * (h(3) - 0.5))); if (Math.abs(da) < 0.9 && d < L) v += (0.05 + 0.17 * h(5) ** 1.5) * Math.exp(-((d * da / (0.022 + 0.03 * h(4))) ** 2)) * smooth(0, r * 0.7, d) * (1 - d / L) ** 0.8; }
  return v;
};
// grains: [x, y, radius, how bright]
const grains = (list) => (x, y) => { let v = 0; for (const [a, b, r, k] of list) { const d = len(x - a, y - b); if (d < r * 1.8) v += k * ball(d, r, r * 0.35); } return v; };
const cluster = (n, spread, r0, r1, s, bright = 0.75) => { seed = s; const l = []; while (l.length < n) { const a = gauss() * spread, b = gauss() * spread * 0.75; if (len(a, b) < 2.3 * spread) l.push([a, b, r0 + (r1 - r0) * rnd(), bright * (0.5 + 0.6 * rnd())]); } return l; };

const GROUPS = {
  masses() {
    const t = {};
    t.round = patch(5, (x, y) => { const d = len(x / 1.15, y / 0.85); const halo = -0.05 * Math.exp(-(((d - 1.02) / 0.05) ** 2)); return 0.62 * ball(d, 0.95, 0.02) + halo; }, { s: 3, dense: 0.3 });
    t.star = patch(5, (x, y) => spic(x, y, 0.62, 34, 1.5), { s: 23, dense: 0.3 });
    // no lump at all: the strands themselves drawn to a point
    t.pulled = patch(5, (x, y) => { const d = len(x, y); return 0.75 * spic(x, y, 0.1, 34, 2.1, 31) + 0.05 * Math.exp(-((d / 0.5) ** 2)) + 0.2 * Math.exp(-((d / 0.09) ** 2)); }, { s: 37, dense: 0.34, warp: (x, y) => { const d = len(x, y) + 1e-6, k = 1 + 0.75 * Math.exp(-((d / 1.1) ** 2)); return [x * k, y * k]; } });
    // two thicknesses of gland crossing, that look like a lump; pressed flat, they slide apart
    const cross = (k) => (x, y) => { const A = Math.exp(-(((y - 0.25 * Math.sin(x * 1.3) + 0.95 * k) / (0.42 - 0.1 * k)) ** 2)) * smooth(2.4, 1.0, Math.abs(x + 0.5 * k)), B = Math.exp(-(((x * 0.75 + y * 0.6 - 1.05 * k) / (0.42 - 0.1 * k)) ** 2)) * smooth(2.6, 1.0, Math.abs(y - 0.3 * k)); return (0.3 + 0.35 * A * B) * (A + B) * (1 - 0.1 * k) * (0.85 + 0.4 * nz(x, y, 0.5, 5 + (k > 0.5 ? 0 : 0))); };
    t.overlap = patch(5, cross(0), { s: 45, dense: 0.24 }); t.spread = patch(5, cross(1), { s: 45, dense: 0.24 });
    return t;
  },
  calcs() {
    const t = {}, o = { s: 53, dense: 0.34, blur: 1 };
    { const l = cluster(16, 0.42, 0.1, 0.26, 91, 0.8); const g = grains(l); t.popcorn = patch(3, (x, y) => 0.3 * ball(len(x, y), 1.0, 0.03) + Math.min(1, g(x, y)), o); }
    // two lines of it, the walls of an artery
    t.artery = patch(3, (x, y) => { const c = 0.32 * Math.sin(x * 2.1 + 0.4) + 0.12 * Math.sin(x * 4.7), sl = 0.67 * Math.cos(x * 2.1 + 0.4) + 0.56 * Math.cos(x * 4.7), d = Math.abs((y - c) / Math.sqrt(1 + sl * sl)); return 0.14 * ball(d, 0.13, 0.02) + 0.62 * Math.exp(-(((d - 0.115) / 0.022) ** 2)) * clamp(0.55 + 1.6 * nz(x * 3, y > c ? 1 : 5, 0.35, 8)); }, o);
    { const l = cluster(30, 0.26, 0.016, 0.05, 143, 0.85); const g = grains(l); t.mixed = patch(3, (x, y) => g(x * (1 + 0.5 * nz(x, y, 0.12, 3)), y), { ...o, s: 61 }); }
    { // casts of a duct and its branches
      const B = [[-1.0, 0.55, -0.35, 0.18], [-0.35, 0.18, 0.2, 0.1], [0.2, 0.1, 0.75, -0.3], [0.2, 0.1, 0.8, 0.38], [-0.35, 0.18, -0.05, -0.42], [-0.05, -0.42, 0.35, -0.85], [0.8, 0.38, 1.1, 0.75]]; seed = 211; const l = [];
      const rods = []; for (const [a, b, c, d] of B) { const L = len(c - a, d - b); for (let q = 0.02; q < L; q += 0.07 + 0.09 * rnd()) { const n = 0.03 + 0.1 * rnd(); rods.push([a + (c - a) * q / L + 0.02 * gauss(), b + (d - b) * q / L + 0.02 * gauss(), (c - a) / L, (d - b) / L, n, 0.014 + 0.016 * rnd(), 0.4 + 0.5 * rnd()]); q += n; } }
      void l; t.cast = patch(3, (x, y) => { let v = 0; for (const [a, b, ux, uy, n, r, k] of rods) { const dx = x - a, dy = y - b, p = clamp(dx * ux + dy * uy, 0, n), d = len(dx - ux * p, dy - uy * p); if (d < r * 2) v = Math.max(v, k * ball(d, r, r * 0.4)); } return v; }, { ...o, s: 71 }); }
    // the same cluster at contact and enlarged 1.8 times: the same pixels, so finer at the breast
    { const l = cluster(26, 0.15, 0.006, 0.019, 143, 1.0), g = grains(l), S = (cm, blur, noise, px) => { const N = 320, base = (x, y) => gland(x, y, 83, 0.34, 0.5) + g(x * (1 + 0.5 * nz(x, y, 0.1, 3)), y); const n = Math.round(cm / px), a = new Float32Array(n * n); for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { let v = 0; for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) v += base(((x + (i + 0.5) / 4) / n - 0.5) * cm, ((y + (j + 0.5) / 4) / n - 0.5) * cm); a[y * n + x] = v / 16 + gauss() * noise; } return finish(N, N, (x, y) => { const X = clamp((x + 0.5) / N * n - 0.5, 0, n - 1.001), Y = clamp((y + 0.5) / N * n - 0.5, 0, n - 1.001), i = X | 0, j = Y | 0, p = X - i, q = Y - j; return (a[j * n + i] * (1 - p) + a[j * n + i + 1] * p) * (1 - q) + (a[(j + 1) * n + i] * (1 - p) + a[(j + 1) * n + i + 1] * p) * q; }, { blur, noise: 0 }); };
      t.contact = S(1.1, 1, 0.055, 0.0125); t.mag = S(1.1, 1, 0.03, 0.0056); }
    // the cores taken, under x-ray: the specks are in one of them; and the clip left behind
    t.cores = finish(320, 320, (i, j) => { const x = (i / 320 - 0.5) * 6, y = (j / 320 - 0.5) * 6; let v = 0.05; for (let k = 0; k < 6; k++) { const a = k / 6 * 2 * Math.PI + 0.3, cx = 1.7 * Math.cos(a), cy = 1.7 * Math.sin(a), th = a + 1.5, u = (x - cx) * Math.cos(th) + (y - cy) * Math.sin(th), w = -(x - cx) * Math.sin(th) + (y - cy) * Math.cos(th) - 0.1 * Math.sin(u * 2.4 + k); if (Math.abs(u) < 0.95) v = Math.max(v, 0.05 + ball(Math.abs(w), 0.16 + 0.03 * nz(u, k, 0.4, 7), 0.03) * smooth(0.95, 0.8, Math.abs(u)) * (0.42 + 0.3 * nz(x, y, 0.3, 9 + k))); if (k === 1 || k === 2) for (let q = 0; q < 7; q++) { const h = Math.sin(q * 12.9 + k * 4.1) * 43758.5, r = h - Math.floor(h); if (len(u - (r - 0.5) * 1.1, w - 0.07 * Math.sin(q * 5)) < 0.03 + 0.012 * r) v += 0.75; } } return v; });
    t.clip = patch(3, (x, y) => { const s = (a, b, c, d) => { const p = clamp(((x - a) * (c - a) + (y - b) * (d - b)) / ((c - a) ** 2 + (d - b) ** 2)); return len(x - a - (c - a) * p, y - b - (d - b) * p); }; return Math.min(s(-0.12, -0.1, 0, 0.12), s(0, 0.12, 0.12, -0.1), s(-0.07, 0.0, 0.07, 0.0)) < 0.022 ? 1.2 : -0.1 * Math.exp(-((len(x, y) / 0.3) ** 2)); }, { ...o, s: 61 });
    return t;
  },
  views() {
    const t = {}, W = 260, H = 380, cm = 0.05;                                       // chest wall on the left edge, nipple to the right
    /* one mediolateral oblique; put: the implant's [depth, height, how far in from the wall] ; hot: the contrast picture */
    const mlo = ({ implant = null, dense = 0.4, reach = 9.3, half = 7.6, lesion = null, hot = false }) => finish(W, H, (i, j) => {
      const x = i * cm, y = (j - 210) * cm, e = 1 - Math.abs(y / half) ** 2.3 * (y < 0 ? 0.82 : 1), edge = e <= 0 ? 0 : reach * e ** 0.62 + 0.35 * Math.exp(-((y / 0.32) ** 2));
      const d = edge - x; if (d <= 0) return 0.0; const thick = Math.sqrt(clamp(d / 1.6)), skin = Math.exp(-((d / 0.09) ** 2)) * 0.12, pec = smooth(0.12, -0.12, x - (3.9 - (y + 10.5) * 0.36));
      const cone = smooth(0.4, 2.2, d) * smooth(6.6, 3.4, len(y * 1.05, (x - reach * 0.52) * 1.0)), dir = Math.atan2(-y, reach - x), g = gland(x, y, 17, dense, dir) * (0.18 + 0.95 * cone);
      let v = thick * (0.16 + 0.62 * g) + skin + 0.36 * pec * (0.9 + 0.1 * nz(x, y * 3, 0.6, 4));
      if (hot) v = 0.22 * thick + 0.05 * fbm(x, y, 5) * thick + 0.05 * skin + 0.07 * pec;
      if (implant) { const [ix, iy, a, b] = implant, q = len((x - ix) / a, (y - iy) / b); if (q < 1) v = Math.max(v, 0.98 + 0.16 * Math.sqrt(1 - q * q)); else if (q < 1.02) v += 0.1; }
      if (lesion) { const [lx, ly, r, k] = lesion; v += hot ? k * spic(x - lx, y - ly, r, 16, 0.7, 5) : 0.12 * spic(x - lx, y - ly, r, 16, 0.7, 5); }
      return v;
    }, { blur: 1, hi: 1.15 });
    t.implant = mlo({ implant: [2.6, 0.5, 4.6, 5.3], reach: 9.6 });
    t.displaced = mlo({ implant: [-2.3, 0.5, 3.2, 5.0], reach: 8.4, half: 7.2 });
    t.low = mlo({ dense: 0.72, lesion: [5.1, 1.4, 0.62, 0] }); t.recomb = mlo({ hot: true, lesion: [5.1, 1.4, 0.62, 0.95] });
    return t;
  },
};
await bake(import.meta.url, GROUPS, { prefix: 'mx', manifest: 'mammosigns.json' });
