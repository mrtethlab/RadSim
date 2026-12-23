/* HOW THE IODINE LIES INSIDE THINGS. The solver (hemo.js) gives one number for each place along a vessel
   and one for each organ. Drawn so, a vessel is a flat disc and a kidney one even grey, and they change in
   blocks. Here each voxel also has a place of its own within its vessel or organ, worked out once a model:
     vessels: the middle of the stream runs ahead of the wall, and streams that have just met have not mixed;
     the heart: its right side fills before its left, and its muscle takes up less;
     the kidneys: the cortex before the medulla; the spleen in bands, then even; the liver a little unevenly.
   That place and the place along the vessel share one byte, so the ray-casters look the iodine up as
   before: conc[material * NS + byte]. An organ's mean is kept what the solver said it was. Pure. */
import { BodyMaterials } from './materials.js';
import { NS } from './contrast.js';

const AORTA = 29, PA = 30, PV = 31, SVC = 32, IVC = 33, HEART = 15, KIDNEY = 13, SPLEEN = 12, LIVER = 11, PANCREAS = 14;
const ORGANS = [LIVER, SPLEEN, KIDNEY, PANCREAS], isVessel = (id) => id >= 29 && id <= 46, taken = (id) => isVessel(id) || (id >= LIVER && id <= HEART);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), smooth = (a, b, v) => { const x = clamp((v - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
const MUSCLE = 224;                                              // the heart's bytes from here on are its wall

// smooth noise in -1..1 at a point, features about one unit across
const hash = (x, y, z) => { let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1274126177); h = Math.imul(h ^ (h >>> 13), 1103515245); return ((h ^ (h >>> 16)) >>> 0) / 2147483648 - 1; };
export function noise(x, y, z) {
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z), f = x - i, g = y - j, h = z - k, u = f * f * (3 - 2 * f), v = g * g * (3 - 2 * g), w = h * h * (3 - 2 * h), m = (a, b, q) => a + (b - a) * q;
  return m(m(m(hash(i, j, k), hash(i + 1, j, k), u), m(hash(i, j + 1, k), hash(i + 1, j + 1, k), u), v), m(m(hash(i, j, k + 1), hash(i + 1, j, k + 1), u), m(hash(i, j + 1, k + 1), hash(i + 1, j + 1, k + 1), u), v), w);
}

/* The byte for every voxel. mat: material ids; dims; sp: mm a voxel each way; s: the place along its vessel
   for every voxel (core/contrast.js buildSVolume); vessels: the model's vessels.json, for each one's width.
   Returns { vol, hist: { organ: how many voxels have each byte }, renal: where the renal veins join the
   vena cava (0..1 along it, or null) }. */
export function buildFlowVolume(mat, dims, sp, s, vessels = null) {
  const [nx, ny, nz] = dims, nxy = nx * ny, N = mat.length, vol = new Uint8Array(N), mm = Math.cbrt(sp[0] * sp[1] * sp[2]);
  // how deep each lies in its own part, in voxels, layer by layer from its surface
  const depth = new Uint8Array(N), side = [1, -1, nx, -nx, nxy, -nxy]; let edge = [], total = {};
  const cen = {};
  for (let i = 0; i < N; i++) {
    const id = mat[i]; if (!taken(id)) continue; const x = i % nx, y = Math.floor(i / nx) % ny, z = Math.floor(i / nxy);
    const c = cen[id] ||= [0, 0, 0, 0]; c[0] += x; c[1] += y; c[2] += z; c[3]++;
    if (!x || !y || !z || x === nx - 1 || y === ny - 1 || z === nz - 1) { depth[i] = 1; edge.push(i); continue; }
    for (const d of side) if (mat[i + d] !== id) { depth[i] = 1; edge.push(i); break; }
  }
  for (const id in cen) { const c = cen[id]; total[id] = c[3]; for (let k = 0; k < 3; k++) c[k] /= c[3]; }
  const deepest = Math.ceil(16 / mm);
  for (let d = 2; d <= deepest && edge.length; d++) { const next = []; for (const i of edge) { const id = mat[i]; for (const o of side) { const j = i + o; if (j >= 0 && j < N && mat[j] === id && !depth[j]) { depth[j] = d; next.push(j); } } } edge = next; }

  const R = {}; for (const k in vessels?.vessels || {}) R[k] = Math.sqrt((vessels.vessels[k].meanAreaMM2 || 100) / Math.PI);
  // the heart: from its right to its left, across the septum; the signs of the axes from the vessels round it
  let heart = null;
  if (cen[HEART] && cen[AORTA] && cen[SVC]) {
    const c = cen[HEART], sg = (v) => (v < 0 ? -1 : 1); let low = [0, 0];
    for (let i = 0; i < N; i++) if (mat[i] === AORTA && Math.floor(i / nxy) * sg(cen[SVC][2] - c[2]) < c[2] * sg(cen[SVC][2] - c[2])) { low[0] += Math.floor(i / nx) % ny; low[1]++; }
    const dir = [0.62 * sg(cen[AORTA][0] - cen[SVC][0]), 0.72 * sg((low[1] ? low[0] / low[1] : cen[AORTA][1]) - c[1]), 0.3 * sg(cen[SVC][2] - c[2])], n = Math.hypot(...dir), up = sg(cen[SVC][2] - c[2]);
    const at = (i) => ((i % nx - c[0]) * sp[0] * dir[0] + (Math.floor(i / nx) % ny - c[1]) * sp[1] * dir[1] + (Math.floor(i / nxy) - c[2]) * sp[2] * dir[2]) / n;
    const bins = new Uint32Array(400); let m = 0; for (let i = 0; i < N; i++) if (mat[i] === HEART) bins[clamp(Math.round(at(i)) + 200, 0, 399)]++;
    let half = 0; while (half < 399 && (m += bins[half]) < total[HEART] * 0.5) half++;
    heart = { at, mid: half - 200, up, z: c[2] };
  }
  const hist = {}; for (const o of [...ORGANS, HEART]) hist[o] = new Uint32Array(256); let ren = [0, 0];
  for (let i = 0; i < N; i++) {
    const id = mat[i]; if (!taken(id)) continue;
    const X = i % nx * sp[0], Y = Math.floor(i / nx) % ny * sp[1], zi = Math.floor(i / nxy), Z = zi * sp[2], deep = depth[i] ? (depth[i] - 0.5) * mm : deepest * mm; let b;
    if (isVessel(id)) {
      const r = Math.max(2.5, R[id] || 5), mix = clamp(0.75 * (2 * Math.min(1, deep / (0.8 * r)) - 1) + 0.7 * noise(X / (0.8 * r), Y / (0.8 * r), Z / (1.8 * r)), -1, 1);
      const along = clamp(Math.floor((s[i] + 5 * hash(i % nx, Math.floor(i / nx) % ny, zi)) / 8), 0, 31);
      b = along * 8 + clamp(Math.floor((mix + 1) * 4), 0, 7); if (id === IVC && cen[KIDNEY] && Math.abs(zi - cen[KIDNEY][2]) < 2) { ren[0] += s[i] / 255; ren[1]++; }
    } else if (id === HEART && heart) {
      const u = heart.at(i) - heart.mid, h = (zi - heart.z) * sp[2] * heart.up, atria = smooth(5, 25, h), wall = u > 0 ? 9.5 - 7 * atria : 3.5 - 1.5 * atria, sept = 4.5 - 3 * atria, n = noise(X / 14, Y / 14, Z / 14);
      const muscle = Math.max(smooth(wall + 1.5, wall - 1.5, deep + n), smooth(sept + 1.5, sept - 1.5, Math.abs(u + 3 * n)));
      b = muscle > 0.5 ? MUSCLE + clamp(Math.floor((n + 1) * 16), 0, 31) : clamp(Math.floor(smooth(-9, 9, u + 5 * n) * 27.99), 0, 27) * 8 + clamp(Math.floor((clamp(n + 0.6 * noise(X / 6, Y / 6, Z / 6), -1, 1) + 1) * 4), 0, 7);
    } else {
      const n = noise(X / 11, Y / 11, Z / 11);
      b = id === KIDNEY ? 255 * smooth(4, 11, deep + 3.5 * n) : id === SPLEEN ? 127.5 * (1 + Math.sin(0.55 * deep + 5 * n)) : 127.5 * (1 + clamp(1.3 * noise(X / 22, Y / 22, Z / 22), -1, 1));
    }
    vol[i] = b; if (hist[id]) hist[id][vol[i]]++;
  }
  return { vol, hist, has: Object.keys(cen).map(Number), renal: ren[1] ? ren[0] / ren[1] : null };
}

const at1 = (f, t) => { const n = f.length, x = clamp(t, 0, n - 1), a = Math.floor(x), b = Math.min(n - 1, a + 1); return f[a] + (f[b] - f[a]) * (x - a); };
const arrival = (f) => { let m = 0; for (const v of f) if (v > m) m = v; for (let i = 0; i < f.length; i++) if (f[i] > m * 0.08) return i; return 0; };
// how much brighter than its organ's mean a voxel at place x (0..1) is, `age` seconds after the bolus came
export function organGain(id, x, age) {
  const a = Math.max(0, age);
  if (id === KIDNEY) { const e = Math.exp(-((a / 45) ** 2)); return x < 0 ? 1 : (1 + 0.45 * e) * (1 - x) + (1 - 0.72 * e) * x; }
  return 1 + (2 * x - 1) * (id === SPLEEN ? 0.5 * Math.exp(-((a / 22) ** 2)) : 0.07 * Math.exp(-a / 30));
}
/* The iodine for every [material][byte] at a time: the same table as contrast.js buildConcLUT, for the
   bytes above. */
export function buildFlowLUT(tl, t, flow) {
  const lut = new Float32Array(BodyMaterials.count * NS); if (!tl) return lut;
  for (const [id, f] of tl.vessels) {
    if (id >= BodyMaterials.count) continue;
    const row = id * NS, nS = tl.nS, stream = id === SVC ? 0.5 : id === PA ? 0.14 : id === IVC ? 0.3 : 0.05;
    for (let m = 0; m < 8; m++) {
      const x = (m + 0.5) / 4 - 1, T = clamp(t + 0.9 * x, 0, tl.nT - 1), i = Math.floor(T), j = Math.min(tl.nT - 1, i + 1), w = T - i, g = 1 + stream * x, q = id === IVC && flow.renal != null && tl.chambers ? at1(tl.chambers.renal, t) : 0;
      for (let k = 0; k < 32; k++) {
        const y = k / 31 * (nS - 1), a = Math.floor(y), b = Math.min(nS - 1, a + 1), h = y - a, v = (n) => f[n * nS + a] * (1 - h) + f[n * nS + b] * h; let c = v(i) * (1 - w) + v(j) * w;
        if (q) { const e = smooth(flow.renal - 0.03, flow.renal + 0.06, k / 31); c += e * clamp(0.38 + 0.36 * x, 0, 1) * Math.max(0, q - c); }
        lut[row + k * 8 + m] = c * g;
      }
    }
  }
  for (const [id, f] of tl.organs) {
    if (id >= BodyMaterials.count) continue; const row = id * NS, mean = at1(f, t);
    if (id === HEART && tl.chambers) {
      const r = at1(tl.chambers.right, t), l = at1(tl.chambers.left, t), wall = 0.3 * at1(tl.chambers.left, t - 2.5);
      for (let b = 0; b < NS; b++) { if (b >= MUSCLE) lut[row + b] = wall * (0.9 + 0.2 * (b - MUSCLE) / 31); else { const u = (b >> 3) / 27, x = ((b & 7) + 0.5) / 4 - 1; lut[row + b] = r * (1 + 0.4 * x) * (1 - u) + l * (1 + 0.06 * x) * u; } }
      continue;
    }
    const h = flow.hist[id], age = t - (tl.came?.get(id) ?? 0); let n = 0, s = 0;
    for (let b = 0; b < NS; b++) { const g = organGain(id, b / 255, age); lut[row + b] = g; if (h) { n += h[b]; s += h[b] * g; } }
    const k = mean * (n ? n / s : 1); for (let b = 0; b < NS; b++) lut[row + b] *= k;
  }
  return lut;
}
// when the bolus reaches each organ: worked out once a timeline
export function noteArrivals(tl) { tl.came = new Map([...tl.organs].map(([id, f]) => [id, arrival(f)])); return tl; }

/* THE BOLUS FROM THE FRONT: which materials and bytes lie behind each point of a small picture of the
   patient, so that the iodine there at any time is a sum over a table (drawView). Head up, the patient's
   right on the left, whichever way round the model is stored. */
const RIGHT = [36, 38, 40, 32], LEFT = [37, 39, 41], TOP = [38, 39, 32], LOW = [29, 33];
export function buildView(mat, dims, sp, vol, width = 150) {
  const [nx, ny, nz] = dims, nxy = nx * ny, sum = {}; let z0 = nz, z1 = 0;
  for (let i = 0; i < mat.length; i++) { const id = mat[i]; if (isVessel(id)) { const c = sum[id] ||= [0, 0, 0], z = Math.floor(i / nxy); c[0] += i % nx; c[1] += z; c[2]++; if (id !== 44 && id !== 43 && id !== 45 && id !== 46) { if (z < z0) z0 = z; } if (z > z1) z1 = z; } }
  const mean = (ids, k) => { let s = 0, n = 0; for (const id of ids) if (sum[id]) { s += sum[id][k]; n += sum[id][2]; } return n ? s / n : 0; };
  const flipX = mean(RIGHT, 0) > mean(LEFT, 0), up = mean(TOP, 1) >= mean(LOW, 1);
  const pad = Math.round(25 / sp[2]); z0 = Math.max(0, z0 - pad); z1 = Math.min(nz - 1, z1 + pad); if (z1 - z0 < nz / 2) { z0 = 0; z1 = nz - 1; }    // (the vessels of a head are only in its neck)
  const w = width, h = Math.round(width * (z1 - z0 + 1) * sp[2] / (nx * sp[0])), start = new Uint32Array(w * h + 1), body = new Uint8Array(w * h), keys = [], counts = [], n = new Map();
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const X = Math.floor((x + 0.5) / w * nx), i0 = (flipX ? nx - 1 - X : X) + nxy * Math.round(up ? z1 - (y + 0.5) / h * (z1 - z0) : z0 + (y + 0.5) / h * (z1 - z0)); let mu = 0; n.clear();
    for (let j = 0, i = i0; j < ny; j++, i += nx) { const id = mat[i]; if (!id) continue; mu += Math.max(0, (BodyMaterials.LIST[id]?.hu ?? 0) + 1000) * sp[1]; if (taken(id)) { const k = id * NS + vol[i]; n.set(k, (n.get(k) || 0) + 1); } }
    for (const [k, c] of n) { keys.push(k); counts.push(c); } start[y * w + x + 1] = keys.length; body[y * w + x] = Math.min(255, mu / 1200);
  }
  return { w, h, start, keys: Uint16Array.from(keys), counts: Uint16Array.from(counts), body, mm: sp[1] };
}
// the picture at a time: the patient faint, the iodine bright over it. rgba: Uint8ClampedArray(w * h * 4)
export function drawView(view, lut, rgba) {
  const { start, keys, counts, body, mm } = view;
  for (let p = 0, e = 0; p < body.length; p++) {
    let c = 0; if (lut) for (const end = start[p + 1]; e < end; e++) c += lut[keys[e]] * counts[e];
    const v = 1 - Math.exp(-c * mm / 620), b = body[p] * 0.3 * (1 - v), o = p * 4;
    rgba[o] = b * 0.75 + Math.sqrt(v) * 255; rgba[o + 1] = b * 0.95 + v * 250; rgba[o + 2] = b * 1.25 + v * v * 235; rgba[o + 3] = 255;
  }
}
