/* THE ULTRASOUND FILM'S EXAMS (not bundled: run it with node).

     node scripts/build-anim-us.mjs            # -> apps/web/public/anim/usx_*.png and usexams.json
     node scripts/build-anim-us.mjs belly      # one group (its manifest printed, not written)

   Each picture is a drawn plane of anatomy put through a pulse-echo scan: random scatterers of each
   tissue's strength (speckle), walls that return more the squarer the beam meets them, amplitude lost
   to every centimetre and at every stone, bone or gas (shadow) and kept by fluid (enhancement), the
   pulse's and the beam's own blur, the machine's TGC and a 60 dB grey scale. The levels are the
   textbook ones: liver the reference, kidney darker, sinus fat brighter, fluid black. */
import { bake } from './bake-sheets.mjs';
import { noise3 } from '../apps/web/src/core/pathology.js';

const len = Math.hypot, clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), nz = (x, z, cell, s = 1) => noise3([x, z, 0], cell, s);
let seed = 1; const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return (seed + 0.5) / 4294967296; };
const gauss = () => Math.sqrt(-2 * Math.log(rnd())) * Math.cos(2 * Math.PI * rnd());

/* tissues: [backscatter dB against liver, attenuation dB/cm/MHz] */
const TI = {
  liver: [0, 0.5], cortex: [-6, 0.6], medulla: [-10, 0.6], sinus: [9, 0.6], fluid: [-70, 0.02], blood: [-42, 0.1], clot: [-9, 0.4], muscle: [-7, 0.7], fascia: [8, 0.8], fat: [-9, 0.5],
  skin: [6, 0.8], thyroid: [3, 0.5], gland: [2, 0.6], nodule: [-9, 0.6], tumour: [-15, 2.2], stone: [16, 60], bone: [14, 40], gas: [18, 60], brain: [-9, 0.5], echo: [10, 0.6], myo: [-4, 0.5], placenta: [1, 0.5], tissue: [-2, 0.55], shadowless: [-70, 0.02],
};
/* scene(x, z) (cm; z down from the face) gives [tissue, wall 0..1, the wall's tilt (rad from level), extra dB].
   probe: { linear: width } or { R0, sector } ; f MHz; depth cm; focus cm. */
function scan(scene, { linear = 0, R0 = 0, sector = 0, f = 3.5, depth = 15, focus = null, W = 340, H = 300, gain = 0, haze = 0, looks = 1, clean = false, range = 60 }) {
  const nl = 220, ns = 900, ds = depth / ns, lam = 0.154 / f, sum = new Float32Array(nl * ns); focus = focus ?? depth * 0.55;
  for (let look = 0; look < looks; look++) {
    seed = 77 + look * 991; const re = new Float32Array(nl * ns), im = new Float32Array(nl * ns), steer = looks > 1 ? (look - (looks - 1) / 2) * 0.16 : 0;
    // down all the lines together, so that a steered look's losses can come from the line beside it
    let loss = new Float32Array(nl);
    for (let k = 0; k < ns; k++) {
      const r = k * ds, sh = linear ? Math.tan(steer) * ds / (linear / nl) : 0, now = new Float32Array(nl);
      for (let l = 0; l < nl; l++) {
        const q = l / (nl - 1) - 0.5, th = linear ? 0 : sector * q, x = linear ? linear * q : Math.sin(th) * (R0 + r), z = linear ? r : Math.cos(th) * (R0 + r) - R0, s = scene(x, z), t = TI[s[0]], i = l * ns + k;
        const m = clamp(l - sh, 0, nl - 1.001), m0 = Math.floor(m), db = loss[m0] * (1 - m + m0) + loss[m0 + 1] * (m - m0), A = 10 ** ((t[0] + (s[3] || 0) + db + f * r) / 20);
        re[i] = gauss() * A; im[i] = gauss() * A;
        if (s[1]) { const c = Math.abs(Math.cos((s[2] || 0) + th - steer)) ** 3, w = s[1] * (0.18 + 0.82 * c) * 10 ** ((13 + db + f * r) / 20) * 3; re[i] += w * (0.8 + 0.3 * gauss()); im[i] += w * 0.3 * gauss(); }
        if (haze) { const h = haze * 10 ** ((-14 - r * 1.1) / 20); re[i] += gauss() * h * (1 + Math.max(0, Math.sin(r * 9)) * 1.5); im[i] += gauss() * h; }
        now[l] = Math.max(-150, db - 2 * t[1] * f * ds);                     // there and back; the TGC gives back 2 x 0.5 dB/cm/MHz
      }
      loss = now;
    }
    // the pulse along the line, the beam across it
    const blur = (a, axial) => {
      const o = new Float32Array(a.length);
      if (axial) { const s = lam * 0.85 / ds / (clean ? 1.25 : 1), n = Math.ceil(2.5 * s), w = Array.from({ length: 2 * n + 1 }, (_, i) => Math.exp(-(((i - n) / s) ** 2))), W0 = Math.sqrt(w.reduce((p, v) => p + v * v, 0)); for (let l = 0; l < nl; l++) for (let k = 0; k < ns; k++) { let v = 0; for (let d = -n; d <= n; d++) { const j = k + d; if (j >= 0 && j < ns) v += a[l * ns + j] * w[d + n]; } o[l * ns + k] = v / W0; } return o; }
      for (let k = 0; k < ns; k++) { const r = k * ds, sp = linear ? linear / nl : (R0 + r) * sector / nl, bw = lam * (linear ? 2.1 : 2.6) * (1 + 0.8 * Math.abs(r - focus) / Math.max(1, focus)) * (clean ? 0.7 : 1), s = Math.max(0.6, bw / Math.max(sp, 1e-3) / 1.6), n = Math.min(14, Math.ceil(2.2 * s)); const w = []; let W0 = 0; for (let d = -n; d <= n; d++) { const v = Math.exp(-((d / s) ** 2)); w.push(v); W0 += v * v; } W0 = Math.sqrt(W0); for (let l = 0; l < nl; l++) { let v = 0; for (let d = -n; d <= n; d++) { const j = l + d; if (j >= 0 && j < nl) v += a[j * ns + k] * w[d + n]; } o[l * ns + k] = v / W0; } }
      return o; };
    const R = blur(blur(re, true), false), I = blur(blur(im, true), false); for (let i = 0; i < sum.length; i++) sum[i] += len(R[i], I[i]) / looks;
  }
  const g = new Uint8Array(W * H), halfW = linear ? linear / 2 : (R0 + depth) * Math.sin(sector / 2), z0 = linear ? 0 : R0 * Math.cos(sector / 2) - R0, sc = Math.min((W - 4) / (2 * halfW), (H - 4) / (depth - z0));
  const grey = (l, k) => { const v = sum[l * ns + k]; return clamp((20 * Math.log10(v + 1e-6) + gain + range * 0.55) / range); };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const X = (x + 0.5 - W / 2) / sc, Z = (y - 2) / sc + z0; let l, k;
    if (linear) { l = (X / linear + 0.5) * (nl - 1); k = Z / ds; } else { const r = len(X, Z + R0), a = Math.atan2(X, Z + R0); if (Math.abs(a) > sector / 2) continue; l = (a / sector + 0.5) * (nl - 1); k = (r - R0) / ds; }
    if (l < 0 || l > nl - 1.001 || k < 0 || k > ns - 1.001) continue;
    const a = Math.floor(l), b = Math.floor(k), p = l - a, q = k - b; g[y * W + x] = 9 + 244 * clamp((grey(a, b) * (1 - p) + grey(a + 1, b) * p) * (1 - q) + (grey(a, b + 1) * (1 - p) + grey(a + 1, b + 1) * p) * q) ** 1.15;
  }
  return { nx: W, ny: H, g };
}
// an ellipse: its level (0 at the middle, 1 on the edge), and the edge's tilt there
const ell = (x, z, cx, cz, a, b, rot = 0) => { const c = Math.cos(rot), s = Math.sin(rot), u = (x - cx) * c + (z - cz) * s, v = -(x - cx) * s + (z - cz) * c; return { d: len(u / a, v / b), t: Math.atan2(u / (a * a), v / (b * b)) - rot, u, v, m: Math.min(a, b) }; };
const on = (e, w = 0.06) => Math.abs(e.d - 1) * e.m < w;          // on its wall, w cm either side
const seg = (x, z, x0, z0, x1, z1) => { const dx = x1 - x0, dz = z1 - z0, t = clamp(((x - x0) * dx + (z - z0) * dz) / (dx * dx + dz * dz)); return len(x - x0 - dx * t, z - z0 - dz * t); };
// the strands in fat and in muscle: thin, broken, fainter than any fascia
const septa = (x, z, seedN = 8) => (Math.abs(nz(x, z * 3.4, 1, seedN)) < 0.018 && nz(x, z, 0.5, seedN + 3) > 0.05 ? 0.09 : 0);
const fibres = (x, z, k = 50) => (Math.sin(z * k + 6 * nz(x, z * 0.5, 1.6, 4) + 2.5 * nz(x, z, 0.4, 6)) > 0.93 && nz(x * 0.6, z * 2.2, 0.45, 12) > 0.08 ? 0.07 : 0);
// skin, fat and muscle down to a depth, with their fascias
const wall = (x, z, fat = 1.2, mus = 2.2) => { const w = 0.08 * nz(x, z, 2.5, 5); if (z < 0.18) return ['skin', 0, 0]; const f = fat + w, m = mus + w; if (z < f) return ['fat', septa(x, z), 0]; if (z < f + 0.05) return ['fascia', 0.4, 0]; if (z < m) return ['muscle', fibres(x, z, 34), 0]; if (z < m + 0.05) return ['fascia', 0.4, 0]; return null; };
const CURV = { R0: 5.5, sector: 1.12 };

/* The liver with its veins, and what lies on it. */
const liver = (x, z) => { for (const [a, b, c, d, r] of [[-4.5, 5, 0.5, 8.4, 0.3], [2.6, 4.6, 0.8, 8, 0.22], [-3.2, 9.6, -5.6, 7.2, 0.2]]) { const q = seg(x, z, a, b, c, d); if (q < r) return ['blood', 0, 0]; if (q < r + 0.05) return ['liver', 0.12, 0]; } return ['liver', 0, 0]; };
const kidney = (x, z, cx, cz, open = 0, rot = 0.12) => {                 // open: how far its middle is blown up with urine (0..1)
  const k = ell(x, z, cx, cz, 5.2, 2.35, rot); if (k.d > 1.05) return null; if (on(k, 0.05)) return ['fascia', 0.35, k.t];
  const s = ell(x, z, cx, cz, 3.1 + 0.3 * open, 1.0 + 0.35 * open, rot);
  if (open) { const p = ell(x, z, cx, cz, 2.5 * (0.5 + 0.5 * open), 0.95 * open, rot); let d = p.d; for (const q of [-2.5, -1.25, 0, 1.25, 2.5]) for (const w of [1, -1]) { const e = ell(x, z, cx + q * Math.cos(rot) - w * 0.95 * Math.sin(rot), cz + q * Math.sin(rot) + w * 0.95, 0.42 * open + 0.1, 0.62 * open, rot); d = Math.min(d, e.d); } if (d < 1) return ['fluid', 0, 0]; }
  if (s.d < 1 + 0.12 * nz(x, z, 0.9, 6)) return ['sinus', 0, 0, 2 * nz(x, z, 0.4, 9)];
  for (const q of [-3.4, -2.2, -0.9, 0.5, 1.9, 3.2]) for (const w of [1, -1]) if (ell(x, z, cx + q * Math.cos(rot) - w * 1.35 * Math.sin(rot), cz + q * Math.sin(rot) + w * 1.35, 0.46, 0.42, rot).d < 1) return ['medulla', 0, 0];
  return ['cortex', 0, 0];
};

const GROUPS = {
  belly() {
    const o = { ...CURV, f: 3.5, depth: 15 }, tiles = {};
    const gb = (stone) => (x, z) => { const w = wall(x, z); if (w) return w; const g = ell(x, z, 0.8, 7.2, 3.6, 1.55, 0.22); if (stone) { const s = ell(x, z, 1.9, 8.55, 0.62, 0.42, 0.2); if (s.d < 1) return ['stone', s.d > 0.55 && z < 8.6 ? 0.9 : 0, s.t]; } if (g.d < 1) return ['fluid', 0, 0]; if (g.d < 1.09) return ['fascia', 0.45, g.t]; return z > 12.6 + 0.4 * Math.sin(x * 0.5) ? ['tissue', 0, 0, -3] : liver(x, z); };
    tiles.gall = scan(gb(true), o);
    tiles.plain = scan(gb(true), { ...o, haze: 5.5 }); tiles.harmonic = scan(gb(true), { ...o, clean: true });
    const kid = (open, fluid) => (x, z) => { const w = wall(x, z); if (w) return w; const k = kidney(x, z, 1.2, 9, open); if (k) return k; const e = ell(x, z, 1.2, 9, 5.2, 2.35, 0.12); if (fluid && e.d < 1.22 + 0.07 * nz(x, z, 1.5, 3) && z < 9 + (x - 1.2) * 0.12 && x > -4.6) return ['fluid', 0, 0]; if (e.d < 1.09 && z < 9) return ['fascia', 0.3, e.t]; if (z > 9 && e.d < 1.6 || z > 12) return ['tissue', 0, 0, -2]; if (fluid && e.d < 1.24 && z < 9) return ['fascia', 0.25, e.t]; return liver(x, z); };
    tiles.kidney = scan(kid(0), o); tiles.hydro = scan(kid(1), o); tiles.fast = scan(kid(0, true), o);
    return tiles;
  },
  // small parts and vessels, on a linear probe
  small() {
    const tiles = {}, neck = { linear: 5, f: 10, depth: 4.2 };
    const thyroid = (nod) => (x, z) => {
      if (z < 0.14) return ['skin', 0, 0]; if (z < 0.42) return ['fat', 0, 0]; if (z < 0.46) return ['fascia', 0.4, 0];
      const tr = ell(x, z, 0, 2.35, 1.0, 1.0); if (tr.d < 1 && z > 2.3) return ['shadowless', 0, 0]; if (tr.d < 1) { if (tr.d > 0.86) return ['muscle', 0.12, tr.t, -8]; if (tr.d > 0.8) return ['shadowless', z < 2 ? 0.7 : 0, tr.t]; const e = z - 1.55, w = Math.exp(-e * 1.6); return ['muscle', Math.abs(((e / 0.24) % 1) - 0.5) < 0.12 ? 0.07 * w : 0, 0, -17 - 12 * e]; }
      const ca = ell(x, z, 2.05, 1.95, 0.34, 0.34); if (ca.d < 1) return ['blood', 0, 0]; if (ca.d < 1.12) return ['muscle', 0.3, ca.t, 6]; const ju = ell(x, z, 2.35, 1.1, 0.3, 0.16, 0.3); if (ju.d < 1) return ['blood', 0, 0];
      const cl = ell(x, z, -2.05, 1.95, 0.34, 0.34); if (cl.d < 1) return ['blood', 0, 0]; if (cl.d < 1.12) return ['muscle', 0.3, cl.t, 6];
      if (nod) { const n = ell(x, z, 1.18 + 0.05 * nz(x, z, 0.3, 2), 1.42, 0.36, 0.42); const r = n.d + 0.16 * nz(x, z, 0.22, 7); if (r < 1) { for (const [a, b] of [[1.1, 1.3], [1.28, 1.5], [1.15, 1.6], [1.3, 1.25], [1.05, 1.5]]) if (len(x - a, z - b) < 0.035) return ['echo', 0.5, 0, 8]; return ['nodule', 0, 0, -3]; } }
      if (Math.abs(x) < 0.95 && z > 2.35) return ['shadowless', 0, 0]; const L = ell(x, z, 1.05, 1.5, 0.98, 0.72, 0.1), R = ell(x, z, -1.05, 1.5, 0.98, 0.72, -0.1); if (L.d < 1 || R.d < 1 || (Math.abs(x) < 0.9 && z > 1.12 && z < 1.38)) return ['thyroid', 0, 0]; if (on(L, 0.03) || on(R, 0.03)) return ['fascia', 0.25, 0];
      return ['muscle', fibres(x, z, 62), 0, -3]; };
    tiles.thyroid = scan(thyroid(false), neck); tiles.nodule = scan(thyroid(true), neck);
    // the groin: artery and vein side by side, at rest, pressed on, and with a clot
    const groin = { linear: 4, f: 8, depth: 3.6 }, vein = (press, clot) => (x, z) => { const k = press ? 0.82 : 1; if (z < 0.14) return ['skin', 0, 0]; if (z < 0.75 * k) return ['fat', septa(x, z), 0]; if (z < 0.75 * k + 0.04) return ['fascia', 0.45, 0];
      const a = ell(x, z, 0.82, 1.62 * k, 0.4, 0.4 * (press ? 0.92 : 1)); if (a.d < 1) return ['blood', 0, 0]; if (a.d < 1.1) return ['muscle', a.d < 1.05 ? 0.3 : 0.1, a.t, 6];
      const v = clot ? ell(x, z, -0.35, 1.74 * k, 0.58, press ? 0.47 : 0.5) : ell(x, z, -0.35, 1.74 * k + (press ? 0.12 : 0), press ? 0.62 : 0.56, press ? 0.05 : 0.42); if (v.d < 1) return clot ? ['clot', 0, 0, 2 * nz(x, z, 0.2, 5)] : ['blood', 0, 0]; if (v.d < (press && !clot ? 1.6 : 1.06)) return ['muscle', 0.16, v.t, 4];
      return ['muscle', fibres(x, z), 0, -1]; };
    tiles['vein.rest'] = scan(vein(false, false), groin); tiles['vein.press'] = scan(vein(true, false), groin); tiles['clot.rest'] = scan(vein(false, true), groin); tiles['clot.press'] = scan(vein(true, true), groin);
    // the breast: a cyst, and a cancer
    const br = { linear: 4.6, f: 10, depth: 4 }, breast = (f) => (x, z) => { if (z < 0.16) return ['skin', 0, 0]; if (z < 0.8 + 0.12 * Math.sin(x * 2.2)) return ['fat', septa(x, z), 0]; const q = f(x, z); if (q) return q; if (z > 3.2 + 0.05 * Math.sin(x * 3)) return z < 3.26 ? ['fascia', 0.5, 0] : ['muscle', fibres(x, z), 0]; return ['gland', septa(x, z, 21), 0, 3 * nz(x, z, 0.5, 6)]; };
    tiles.cyst = scan(breast((x, z) => { const e = ell(x, z, 0.1, 1.75, 0.85, 0.58); return e.d < 1 ? ['fluid', 0, 0] : e.d < 1.06 ? ['fascia', 0.4, e.t] : null; }), br);
    const mass = (x, z) => { const a = Math.atan2(z - 1.75, x), sp = 1 + 0.16 * Math.sin(a * 5 + 1) + 0.12 * Math.sin(a * 9) + 0.25 * nz(x, z, 0.25, 4); return ell(x, z, 0, 1.75, 0.55, 0.72).d / sp; };
    tiles.mass = scan(breast((x, z) => { const d = mass(x, z); return d < 1 ? ['tumour', 0, 0] : d < 1.12 ? ['echo', 0, 0, -3] : null; }), br); tiles.compound = scan(breast((x, z) => { const d = mass(x, z); return d < 1 ? ['tumour', 0, 0] : d < 1.12 ? ['echo', 0, 0, -3] : null; }), { ...br, looks: 5 });
    // its stiffness: 0 soft .. 1 hard, over a box
    { const W = 340, H = 300, sc = Math.min((W - 4) / 4.6, (H - 4) / 4), g = new Uint8Array(W * H); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const X = (x + 0.5 - W / 2) / sc, Z = (y - 2) / sc; if (Math.abs(X) > 1.5 || Z < 0.7 || Z > 3) continue; const d = mass(X, Z), v = 0.9 / (1 + Math.exp((d - 1.12) * 9)) + 0.14 + 0.09 * nz(X, Z, 0.35, 8); g[y * W + x] = 20 + 230 * clamp(v); } tiles.stiff = { nx: W, ny: H, g }; }
    return tiles;
  },
  // the inner side of the upper arm (the IV film's): the basilic vein, the artery with its two veins, the nerve; across, and along the vein
  access() {
    const tiles = {}, o = { linear: 3.8, f: 11, depth: 3.2 }, skin = (x, z) => (z < 0.13 ? ['skin', 0, 0] : z < 0.85 ? ['fat', septa(x, z), 0] : z < 0.89 ? ['fascia', 0.4, 0] : null);
    const tube = (x, z, cx, cz, a, b, w = 1.08) => { const e = ell(x, z, cx, cz, a, b); return e.d < 1 ? ['blood', 0, 0] : e.d < w ? ['muscle', 0.25, e.t, 5] : null; };
    const across = (tip) => (x, z) => { if (tip) { const d = len(x + 0.25, z - 1.18); if (d < 0.05) return ['echo', 1.6, 0, 12]; for (const q of [0.16, 0.3, 0.44]) if (Math.abs(x + 0.25) < 0.05 && Math.abs(z - 1.18 - q) < 0.02) return ['echo', 0.35 - q * 0.4, 0]; } const s = skin(x, z); if (s) return s;
      const v = tube(x, z, -0.25, 1.22, 0.36, tip ? 0.3 : 0.32, 1.05) || tube(x, z, 0.85, 1.95, 0.23, 0.23, 1.18) || tube(x, z, 0.5, 2.1, 0.12, 0.08) || tube(x, z, 1.2, 2.1, 0.13, 0.09); if (v) return v; const n = ell(x, z, 0.98, 1.5, 0.22, 0.13); if (n.d < 1) return Math.abs(nz(x, z, 0.09, 4)) < 0.13 ? ['echo', 0, 0, -2] : ['nodule', 0, 0]; if (n.d < 1.15) return ['fascia', 0.12, n.t]; if (z < 1.62 && x < 0.6) return ['fat', septa(x, z), 0]; return ['muscle', fibres(x, z), 0, -1]; };
    tiles.across = scan(across(false), o); tiles.tip = scan(across(true), o);
    tiles.along = scan((x, z) => { const s = skin(x, z); if (s && z < 0.85) return s; const c = 1.26 + 0.04 * Math.sin(x * 1.4), d = Math.abs(z - c); if (d < 0.32) return ['blood', 0, 0]; if (d < 0.35) return ['muscle', 0.4, 0, 5]; if (z < 1.8) return ['fat', septa(x, z), 0]; return ['muscle', fibres(x, z), 0, -1]; }, o);
    return tiles;
  },
  // a fetal head at 20 weeks, across: the skull, the midline, the box in front of it, the ventricle
  baby() {
    const tiles = {}, rot = -0.12, a = 3.05, b = 2.4, cx = 0.1, cz = 5.35;                    // about 4.8 cm across, 6.1 cm long (skull, outer)
    const S = (x, z) => { const w = wall(x, z, 0.8, 1.4); if (w) return w; if (z < 2.3 + 0.15 * Math.sin(x)) return ['muscle', 0, 0, 2]; if (z < 2.36 + 0.15 * Math.sin(x)) return ['fascia', 0.3, 0];
      const h = ell(x, z, cx, cz, a, b, rot); if (h.d < 1.0 && h.d > 0.945) return ['bone', 0.9, h.t, -15]; if (h.d <= 0.945) { const { u, v } = h; if (Math.abs(v) < 0.035 && !(u > 1.0 && u < 1.75)) return ['echo', 0.75, -rot]; if (u > 1.0 && u < 1.75 && Math.abs(v) < 0.26) return Math.abs(v) > 0.2 || u < 1.06 || u > 1.69 ? ['echo', 0.5, -rot] : ['fluid', 0, 0]; for (const w of [1, -1]) { const t = ell(u, v, -0.15, 0.62 * w, 0.78, 0.42, 0.12 * w); if (t.d < 1) return ['brain', 0, 0, -5]; const n = ell(u, v, -1.55, 1.05 * w, 0.8, 0.3, 0.3 * w); if (n.d < 0.8 && w > 0) return ell(u, v, -1.7, 1.1, 0.42, 0.17, 0.3).d < 1 ? ['echo', 0, 0] : ['fluid', 0, 0]; if (Math.abs(n.d - 0.9) < 0.1 && w > 0) return ['echo', 0.35, 0]; } return ['brain', 0, 0, 3 * nz(x, z, 0.5, 4)]; }
      if (h.d < 1.07) return ['tissue', 0, 0]; if (z > 8.5 + 0.3 * Math.sin(x * 0.7)) return ['placenta', 0, 0]; return ['fluid', 0, 0]; };
    // the skull is thin: it does not shadow all behind it
    const keep = TI.bone; TI.bone = [14, 0.9]; tiles.head = scan(S, { ...CURV, f: 4, depth: 10 }); TI.bone = keep;
    return tiles;
  },
  // the heart from its tip, four chambers, through a beat (phase 0: full; the ventricles smallest at 3)
  heart() {
    const tiles = {}, N = 8;
    for (let p = 0; p < N; p++) {
      const s = p < 4 ? Math.sin(p / 3.4 * Math.PI / 2) : Math.max(0, Math.cos((p - 3.4) / 3.2 * Math.PI / 2)), sys = p >= 1 && p <= 3, open = p >= 5 ? 1 : p === 0 || p === 4 ? 0.35 : 0;
      const zv = 8.6 - 1.0 * s;                                                            // the valve plane comes toward the tip as it squeezes
      const S = (x0, z) => { if (z < 0.5) return ['muscle', 0, 0]; const x = x0 + 0.05;
        const L = ell(x, z, 1.45, 5.7, 1.75 * (1 - 0.32 * s), 3.8 * (1 - 0.13 * s), -0.2), R = ell(x, z, -1.6, 6.2, 1.35 * (1 - 0.24 * s), 3.0 * (1 - 0.1 * s), 0.24), LA = ell(x, z, 1.75, 10.9, 1.75 + 0.2 * s, 1.95 + 0.25 * s, 0), RA = ell(x, z, -1.75, 10.9, 1.7 + 0.2 * s, 1.85 + 0.2 * s, 0), wl = 0.95 + 0.5 * s;
        for (const [cx, w] of [[1.75, 1.45], [-1.75, 1.2]]) for (const q of [1, -1]) { const hx = cx + q * w * (1 - 0.1 * s), tx = cx + q * (0.12 + open * 0.95), tz = zv - 0.35 - open * 1.25 + (sys ? 0.35 : 0); if (seg(x, z, hx, zv, tx, tz) < 0.09) return ['echo', 0.55, 0.3]; }
        if (z < zv && Math.abs(x + 0.06) < 0.34 + 0.12 * s && z > 2.2) return ['myo', 0, 0, 2]; if (z >= zv && z < 12.7 && Math.abs(x) < 0.13) return ['myo', 0, 0, 5]; if (z < zv && L.d < 1) return ['blood', 0, 0]; if (z < zv && R.d < 1) return ['blood', 0, 0]; if (z >= zv && LA.d < 1) return ['blood', 0, 0]; if (z >= zv && RA.d < 1) return ['blood', 0, 0]; if (z >= zv && z < zv + 1.4 && (Math.abs(x - 1.75) < 1.35 || Math.abs(x + 1.75) < 1.15)) return ['blood', 0, 0];
        if (z < zv && (L.d - 1) * 1.9 < wl && L.d > 1 && x > -0.35) return ['myo', L.d < 1.05 || (L.d - 1) * 1.9 > wl - 0.1 ? 0.25 : 0, L.t]; if (z < zv && R.d < 1.3) return ['myo', 0, 0]; if (z >= zv - 0.2 && (LA.d < 1.14 || RA.d < 1.14)) return ['myo', 0, 0, 3];
        return ['tissue', 0, 0, z > 13 ? 3 : -9 + 9 * clamp((Math.abs(x) - 4) / 1.2)]; };
      tiles['p' + p] = scan(S, { R0: 0.6, sector: 1.45, f: 2.8, depth: 14.5, W: 280, H: 270 });
    }
    return tiles;
  },
};
await bake(import.meta.url, GROUPS, { prefix: 'usx', manifest: 'usexams.json' });
