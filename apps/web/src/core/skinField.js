/* ============================================================================
   THE SKIN, FOR THINGS THAT TOUCH IT (the IV room and its film)

   makeCaster(tris): rays against a limb's skin mesh, its triangles sorted into a grid of small cells
   which a ray walks through, testing only the ones it comes by: where the skin is along a direction.

   makeField(pos, nrm, tris, opts): how far any point is from the skin, positive outside, on a grid
   filled round the mesh from its own vertices and normals: what keeps a finger, a syringe or a strap
   out of the arm. Good to a few hundredths of a centimetre within `band` of the skin; farther out it
   says `band`.

   Pure numbers, no three.js. Units: the caller's (cm).
   ============================================================================ */

// how far along the ray (o, d) the triangle at q is crossed, or -1
const crossing = (T) => (q, o, d) => {
  const e1x = T[q + 3] - T[q], e1y = T[q + 4] - T[q + 1], e1z = T[q + 5] - T[q + 2], e2x = T[q + 6] - T[q], e2y = T[q + 7] - T[q + 1], e2z = T[q + 8] - T[q + 2];
  const px = d[1] * e2z - d[2] * e2y, py = d[2] * e2x - d[0] * e2z, pz = d[0] * e2y - d[1] * e2x, det = e1x * px + e1y * py + e1z * pz;
  if (Math.abs(det) < 1e-9) return -1;
  const inv = 1 / det, sx = o[0] - T[q], sy = o[1] - T[q + 1], sz = o[2] - T[q + 2], u = (sx * px + sy * py + sz * pz) * inv;
  if (u < 0 || u > 1) return -1;
  const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x, v = (d[0] * qx + d[1] * qy + d[2] * qz) * inv;
  return v < 0 || u + v > 1 ? -1 : (e2x * qx + e2y * qy + e2z * qz) * inv;
};
export function makeCaster(T, cell = 0.5) {
  const cross = crossing(T);
  const nt = T.length / 9, lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < T.length; i++) { const k = i % 3, v = T[i]; if (v < lo[k]) lo[k] = v; if (v > hi[k]) hi[k] = v; }
  const o0 = lo.map((v) => v - 1e-3), N = lo.map((v, k) => Math.max(1, Math.ceil((hi[k] - v + 2e-3) / cell)) || 1), [nx, ny, nz] = N, count = new Int32Array(nx * ny * nz + 1);
  const at = (v, k) => Math.max(0, Math.min(N[k] - 1, Math.floor((v - o0[k]) / cell))), r = new Int32Array(6);
  const span = (i) => { for (let k = 0; k < 3; k++) { const a = T[i * 9 + k], b = T[i * 9 + 3 + k], c = T[i * 9 + 6 + k]; r[k] = at(Math.min(a, b, c) - 1e-4, k); r[k + 3] = at(Math.max(a, b, c) + 1e-4, k); } };
  const cells = (i, f) => { span(i); for (let x = r[0]; x <= r[3]; x++) for (let y = r[1]; y <= r[4]; y++) for (let z = r[2]; z <= r[5]; z++) f((x * ny + y) * nz + z); };
  for (let i = 0; i < nt; i++) cells(i, (c) => { count[c + 1]++; });
  for (let c = 0; c < nx * ny * nz; c++) count[c + 1] += count[c];
  const list = new Int32Array(count[nx * ny * nz]), fill = count.slice(), seen = new Int32Array(nt); let ray = 0;
  for (let i = 0; i < nt; i++) cells(i, (c) => { list[fill[c]++] = i; });

  // every crossing of the segment from o along d (unit) up to len: distances, sorted. From cell to cell along it
  const c = [0, 0, 0], step = [0, 0, 0], next = [0, 0, 0], per = [0, 0, 0];
  function hits(o, d, len = 30) {
    const out = []; let t0 = 0, t1 = len; ray++;
    for (let k = 0; k < 3; k++) {
      const a = o0[k], b = o0[k] + N[k] * cell; if (Math.abs(d[k]) < 1e-12) { if (o[k] < a || o[k] > b) return out; continue; }
      const p = (a - o[k]) / d[k], q = (b - o[k]) / d[k]; t0 = Math.max(t0, Math.min(p, q)); t1 = Math.min(t1, Math.max(p, q));
    }
    if (t0 > t1) return out;
    for (let k = 0; k < 3; k++) {
      c[k] = at(o[k] + d[k] * t0, k); step[k] = d[k] > 0 ? 1 : -1; const still = Math.abs(d[k]) < 1e-12; per[k] = still ? Infinity : cell / Math.abs(d[k]);
      next[k] = still ? Infinity : (o0[k] + (c[k] + (d[k] > 0 ? 1 : 0)) * cell - o[k]) / d[k];
    }
    for (;;) {
      const at0 = (c[0] * ny + c[1]) * nz + c[2];
      for (let k = count[at0]; k < count[at0 + 1]; k++) { const i = list[k]; if (seen[i] !== ray) { seen[i] = ray; const t = cross(i * 9, o, d); if (t > 1e-4 && t < len) out.push(t); } }
      const k = next[0] < next[1] ? (next[0] < next[2] ? 0 : 2) : (next[1] < next[2] ? 1 : 2);
      if (next[k] > t1) break; c[k] += step[k]; next[k] += per[k]; if (c[k] < 0 || c[k] >= N[k]) break;
    }
    out.sort((a, b) => a - b);
    const u = [];
    for (const t of out) if (!u.length || t - u[u.length - 1] > 1e-4) u.push(t);
    return u;
  }
  /* From a point inside the limb outward along d: the skin where it leaves. From a point outside (an even
     count of crossings tells): the point itself, as "nothing found". */
  function skinPoint(o, d) {
    const h = hits(o, d, 30);
    return h.length % 2 === 0 ? [o[0], o[1], o[2]] : [o[0] + d[0] * h[0], o[1] + d[1] * h[0], o[2] + d[2] * h[0]];
  }
  return { hits, skinPoint };
}

export function makeField(pos, nrm, { h = 0.4, band = 2, box = null } = {}) {
  const n = pos.length / 3, lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) { const v = pos[3 * i + k]; if (v < lo[k]) lo[k] = v; if (v > hi[k]) hi[k] = v; }
  if (box) for (let k = 0; k < 3; k++) { lo[k] = Math.max(lo[k], box[0][k]); hi[k] = Math.min(hi[k], box[1][k]); }
  const pad = band + h, o = lo.map((v) => v - pad), N = lo.map((v, k) => Math.ceil((hi[k] - v + 2 * pad) / h) + 1);
  const [nx, ny, nz] = N, d = new Float32Array(nx * ny * nz).fill(NaN), near = new Float32Array(nx * ny * nz).fill(Infinity), I = (i, j, k) => (i * ny + j) * nz + k;
  // each vertex tells the cells round it how far they are from its own tangent plane; the nearest is believed
  const r = 2;
  for (let q = 0; q < n; q++) {
    const x = pos[3 * q], y = pos[3 * q + 1], z = pos[3 * q + 2], a = Math.round((x - o[0]) / h), b = Math.round((y - o[1]) / h), c = Math.round((z - o[2]) / h);
    if (a < r || b < r || c < r || a >= nx - r || b >= ny - r || c >= nz - r) continue;
    for (let i = a - r; i <= a + r; i++) for (let j = b - r; j <= b + r; j++) for (let k = c - r; k <= c + r; k++) {
      const dx = o[0] + i * h - x, dy = o[1] + j * h - y, dz = o[2] + k * h - z, m = dx * dx + dy * dy + dz * dz, id = I(i, j, k);
      if (m < near[id]) { near[id] = m; d[id] = dx * nrm[3 * q] + dy * nrm[3 * q + 1] + dz * nrm[3 * q + 2]; }
    }
  }
  /* Outward from those: the distance carried from cell to cell (the smallest of what the neighbours say plus
     the step), and what is walled off from the outside is inside. */
  const side = new Int8Array(d.length), stack = [];                                   // 1 outside
  const seed = (i, j, k) => { const id = I(i, j, k); if (!side[id] && !(d[id] < 0)) { side[id] = 1; stack.push(id); } };
  for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) { seed(i, j, 0); seed(i, j, nz - 1); }
  for (let i = 0; i < nx; i++) for (let k = 0; k < nz; k++) { seed(i, 0, k); seed(i, ny - 1, k); }
  for (let j = 0; j < ny; j++) for (let k = 0; k < nz; k++) { seed(0, j, k); seed(nx - 1, j, k); }
  while (stack.length) {
    const id = stack.pop(), k = id % nz, j = ((id - k) / nz) % ny, i = (id - k - j * nz) / (ny * nz);
    if (i) seed(i - 1, j, k); if (i < nx - 1) seed(i + 1, j, k); if (j) seed(i, j - 1, k); if (j < ny - 1) seed(i, j + 1, k); if (k) seed(i, j, k - 1); if (k < nz - 1) seed(i, j, k + 1);
  }
  const u = new Float32Array(d.length);
  for (let id = 0; id < d.length; id++) u[id] = Number.isNaN(d[id]) ? band * 4 : Math.min(Math.abs(d[id]), band * 4);
  const S = [ny * nz, nz, 1], steps = [];
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) { const s = a * S[0] + b * S[1] + c; if (s < 0) steps.push([a, b, c, s, Math.hypot(a, b, c) * h]); }
  const sweep = (dir) => {
    for (let ii = 1; ii < nx - 1; ii++) for (let jj = 1; jj < ny - 1; jj++) for (let kk = 1; kk < nz - 1; kk++) {
      const id = dir > 0 ? I(ii, jj, kk) : I(nx - 1 - ii, ny - 1 - jj, nz - 1 - kk);
      if (!Number.isNaN(d[id])) continue;
      let v = u[id]; for (const s of steps) { const w = u[id + dir * s[3]] + s[4]; if (w < v) v = w; } u[id] = v;
    }
  };
  sweep(1); sweep(-1);
  for (let id = 0; id < d.length; id++) { const s = Number.isNaN(d[id]) ? (side[id] ? 1 : -1) : Math.sign(d[id]) || 1; d[id] = s * Math.min(band, u[id]); }

  const g = [0, 0, 0];
  // the distance at p, and (in the array given) the way out of the skin there
  function dist(p, grad = null) {
    const fx = (p[0] - o[0]) / h, fy = (p[1] - o[1]) / h, fz = (p[2] - o[2]) / h, i = Math.floor(fx), j = Math.floor(fy), k = Math.floor(fz);
    if (i < 0 || j < 0 || k < 0 || i >= nx - 1 || j >= ny - 1 || k >= nz - 1) { if (grad) { grad[0] = 0; grad[1] = 1; grad[2] = 0; } return band; }
    const x = fx - i, y = fy - j, z = fz - k, a = I(i, j, k), X = S[0], Y = S[1];
    const c00 = d[a] * (1 - x) + d[a + X] * x, c01 = d[a + 1] * (1 - x) + d[a + X + 1] * x, c10 = d[a + Y] * (1 - x) + d[a + X + Y] * x, c11 = d[a + Y + 1] * (1 - x) + d[a + X + Y + 1] * x;
    if (grad) {
      const e = (q) => d[q + X] - d[q];
      grad[0] = (e(a) * (1 - y) + e(a + Y) * y) * (1 - z) + (e(a + 1) * (1 - y) + e(a + Y + 1) * y) * z;
      grad[1] = (c10 - c00) * (1 - z) + (c11 - c01) * z; grad[2] = (c01 - c00) * (1 - y) + (c11 - c10) * y;
      const m = Math.hypot(grad[0], grad[1], grad[2]) || 1; grad[0] /= m; grad[1] /= m; grad[2] /= m;
    }
    return (c00 * (1 - y) + c10 * y) * (1 - z) + (c01 * (1 - y) + c11 * y) * z;
  }
  // p, moved out of the skin until a ball of radius rad round it clears it
  function push(p, rad = 0) {
    const q = [p[0], p[1], p[2]];
    for (let it = 0; it < 6; it++) { const v = dist(q, g); if (v >= rad - 1e-3) break; const s = rad - v; q[0] += g[0] * s; q[1] += g[1] * s; q[2] += g[2] * s; }
    return q;
  }
  // p put a height above the skin, from either side of it (within the band)
  function settle(p, height = 0) {
    const q = [p[0], p[1], p[2]];
    for (let it = 0; it < 6; it++) { const s = height - dist(q, g); if (Math.abs(s) < 1e-3) break; q[0] += g[0] * s; q[1] += g[1] * s; q[2] += g[2] * s; }
    return q;
  }
  return { dist, push, settle, band, h, dims: N, origin: o };
}

/* The skin and the board it lies on, as one thing to keep out of: nothing goes below y = top either. */
export function withFloor(skin, top) {
  const dist = (p, g = null) => { const d = skin.dist(p, g), f = p[1] - top; if (f < d) { if (g) { g[0] = 0; g[1] = 1; g[2] = 0; } return f; } return d; }, g = [0, 1, 0];
  const move = (p, h, only) => { const q = [p[0], p[1], p[2]]; for (let it = 0; it < 8; it++) { const s = h - dist(q, g); if (Math.abs(s) < 1e-3 || (only && s < 0)) break; q[0] += g[0] * s; q[1] += g[1] * s; q[2] += g[2] * s; } return q; };
  return { ...skin, dist, push: (p, r = 0) => move(p, r, true), settle: (p, h = 0) => move(p, h, false) };
}

/* The least turn (radians, 0..max) that lifts a straight tool clear of the skin: the tool runs from `at` along
   `along` (unit), turned toward `up`; balls: [[distance along it, radius], ...]. */
export function liftToClear(field, at, along, up, balls, { max = 0.9, gap = 0.02, steps = 24 } = {}) {
  const hit = (t) => { const c = Math.cos(t), s = Math.sin(t), d = [0, 1, 2].map((k) => along[k] * c + up[k] * s);
    return balls.some(([l, r]) => field.dist([at[0] + d[0] * l, at[1] + d[1] * l, at[2] + d[2] * l]) < r + gap); };
  if (!hit(0)) return 0;
  let a = 0, b = max;
  for (let i = 1; i <= steps; i++) { const t = max * i / steps; if (!hit(t)) { b = t; a = max * (i - 1) / steps; break; } if (i === steps) return max; }
  for (let i = 0; i < 12; i++) { const m = (a + b) / 2; if (hit(m)) a = m; else b = m; }
  return b;
}
