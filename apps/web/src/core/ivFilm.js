/* ============================================================================
   THE FLUSH'S SLEEVE — a loose plastic film round the syringe, as a cloth (tools/bake_iv_film.mjs runs it;
   ivKit.js shows what it wrote)

   A tube of thin film, sealed flat at both ends, lies on the table with the syringe in it. It is a net of
   points held apart by its threads (position-based dynamics): it stretches little, bends a little less
   easily than cloth does, falls, and stays out of the syringe and off the table's inside. Torn from its
   left end along the top, thread by thread, its edge lifted as it goes, it falls open to either side.

   Frame: x along the sleeve (the syringe's tip toward +x), y up from the table, z across. Units: cm.
   ============================================================================ */

export const SLEEVE = { L: 15.5, W: 4.3, nu: 36, nv: 64, frames: 15, seal: 0.55 };
/* The syringe in it: its axis at this height, its tip at this x, and along it the half height and half width
   of whatever is widest there. [x from the tip, half height, half width] */
export const LAID = { x: 5.35, y: 0.8 };
export const PROFILE = [[1.35, 0.05, 0.05], [1.25, 0.33, 0.33], [0.35, 0.37, 0.37], [0.2, 0.46, 0.46], [-0.42, 0.48, 0.48], [-0.5, 0.76, 0.76], [-6.8, 0.77, 0.77], [-6.84, 0.78, 1.28], [-7.02, 0.78, 1.28], [-7.1, 0.5, 0.52], [-10.05, 0.5, 0.52], [-10.1, 0.78, 0.8], [-10.3, 0.78, 0.8], [-10.4, 0.1, 0.1]];
export function girth(x) {
  const s = x - LAID.x, P = PROFILE;
  if (s > P[0][0] || s < P.at(-1)[0]) return null;
  let i = 0; while (i < P.length - 2 && s < P[i + 1][0]) i++;
  const [a, h0, w0] = P[i], [b, h1, w1] = P[i + 1], t = (a - s) / (a - b || 1);
  return [h0 + (h1 - h0) * t, w0 + (w1 - w0) * t];
}
// how far a point is outside the syringe (negative inside), near enough for a film lying on it
export function clearOf(x, y, z) {
  const g = girth(x); if (!g) return 9;
  const k = Math.hypot((y - LAID.y) / g[0], z / g[1]);
  return (k - 1) * Math.min(g[0], g[1]);
}

/* The frames as they are kept in the file: int16, 1/2000 cm, each less the frame before it (the first less the
   point before it), low bytes then high bytes. */
export function pack(F) {
  const n = F[0].length, q = new Int16Array(n * F.length), d = new Int16Array(q.length), b = new Uint8Array(2 * q.length);
  F.forEach((f, k) => f.forEach((v, i) => { q[k * n + i] = Math.round(v * 2000); }));
  for (let i = 0; i < q.length; i++) { d[i] = q[i] - (i >= n ? q[i - n] : i >= 3 ? q[i - 3] : 0); b[i] = d[i] & 255; b[q.length + i] = (d[i] >> 8) & 255; }
  return b;
}
export function unpack(b) {
  const n = b.length / 2, per = 3 * (SLEEVE.nu + 1) * (SLEEVE.nv + 1), q = new Int16Array(n);
  for (let i = 0; i < n; i++) q[i] = (b[i] | (b[n + i] << 8)) + (i >= per ? q[i - per] : i >= 3 ? q[i - 3] : 0);
  return Array.from({ length: n / per }, (_, k) => Float32Array.from(q.subarray(k * per, (k + 1) * per), (v) => v / 2000));
}

/* The film at a moment t (0 whole, 1 torn open) between its frames, into `out`: a point that would go straight
   through a corner of the syringe goes round it. gone: the syringe taken out of it, 0 to 1. */
export function filmAt(F, t, gone, out) {
  const n = SLEEVE.frames - 1, f = Math.max(0, Math.min(1, t)) * n, i = Math.min(n - 1, f | 0), k = f - i, A = F[i], B = F[i + 1], C = F[n + 1];
  for (let q = 0; q < out.length; q++) { const v = A[q] + (B[q] - A[q]) * k; out[q] = gone ? v + (C[q] - v) * gone : v; }
  if (!gone && k) for (let q = 0; q < out.length; q += 3) {
    const g = girth(out[q]); if (!g) continue;
    const m = Math.hypot((out[q + 1] - LAID.y) / g[0], out[q + 2] / g[1]);
    if (m < 1) { const s = 1.02 / Math.max(m, 1e-3); out[q + 1] = Math.max(0.03, LAID.y + (out[q + 1] - LAID.y) * s); out[q + 2] *= s; }
  }
  return out;
}

export function simulate({ settle = 260, per = 26, rest = 150, sub = 14, skin = 0.035, onFrame = null } = {}) {
  const { L, W, nu, nv, frames, seal } = SLEEVE, per1 = nu + 1, N = per1 * (nv + 1), P = new Float64Array(3 * N), Q = new Float64Array(3 * N), w = new Float64Array(N).fill(1);
  const I = (i, j) => j * per1 + i, du = 2 * W / nu, dv = L / nv;
  let sd = 7; const rnd = () => { sd = (sd * 16807) % 2147483647; return sd / 2147483647 - 0.5; };
  // laid out round the syringe: a flattened tube, the tear along its top (u 0 and 1), drawn in to a flat seal at each end
  const sealed = (j) => Math.min(j * dv, L - j * dv) < seal;
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
    const v = j / nv, x = (v - 0.5) * L * 0.978, end = Math.min(1, Math.max(0, (Math.min(j * dv, L - j * dv) - seal) / 2.2)), k = end * end * (3 - 2 * end), a = 2 * Math.PI * i / nu;
    // (flat: along the top to the near edge, back underneath, up over the far edge)
    const s = i / nu * 2 * W, flat = s < W / 2 ? [0.07, s] : s < 1.5 * W ? [0.03, W - s] : [0.07, s - 2 * W];
    const y = (0.86 + 0.98 * Math.cos(a)) * k + flat[0] * (1 - k), z = 1.66 * Math.sin(a) * k + flat[1] * (1 - k), q = 3 * I(i, j);
    P[q] = x + (k ? rnd() * 0.05 : 0); P[q + 1] = Math.max(0.03, y + (k ? rnd() * 0.12 : 0)); P[q + 2] = z + (k ? rnd() * 0.12 : 0);
    if (sealed(j)) w[I(i, j)] = 0;
  }
  Q.set(P);
  // the threads: [a, b, length, how firmly held, the row it leaves loose when torn]
  const E = [], add = (a, b, l, k) => E.push([a, b, l, k]);
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
    if (i < nu) add(I(i, j), I(i + 1, j), du, 1);
    if (j < nv) add(I(i, j), I(i, j + 1), dv, 1);
    if (i < nu && j < nv) { const l = Math.hypot(du, dv); add(I(i, j), I(i + 1, j + 1), l, 0.35); add(I(i + 1, j), I(i, j + 1), l, 0.35); }
    if (i < nu - 1) add(I(i, j), I(i + 2, j), 2 * du, 0.05);
    if (j < nv - 1) add(I(i, j), I(i, j + 2), 2 * dv, 0.06);
  }
  const ea = Int32Array.from(E, (e) => 3 * e[0]), eb = Int32Array.from(E, (e) => 3 * e[1]), el = Float64Array.from(E, (e) => e[2]), ek = Float64Array.from(E, (e) => e[3]);
  let torn = -1, hand = null, empty = false;
  const collide = () => {
    for (let q = 0; q < 3 * N; q += 3) {
      if (!w[q / 3]) continue;
      if (P[q + 1] < 0.03) { P[q + 1] = 0.03; Q[q] += (P[q] - Q[q]) * 0.6; Q[q + 2] += (P[q + 2] - Q[q + 2]) * 0.6; }
      if (empty) continue;
      const g = girth(P[q]); if (!g) continue;
      const y = (P[q + 1] - LAID.y) / (g[0] + skin), z = P[q + 2] / (g[1] + skin), m = Math.hypot(y, z);
      if (m < 1) {
        const s = 1 / Math.max(m, 1e-3); P[q + 1] = LAID.y + (P[q + 1] - LAID.y) * s; P[q + 2] *= s;
        for (const k of [0, 1, 2]) Q[q + k] += (P[q + k] - Q[q + k]) * 0.5;
        if (P[q + 1] < 0.03) P[q + 1] = 0.03;
      }
    }
  };
  const step = (drag) => {
    for (let q = 0; q < 3 * N; q++) { const i = (q / 3) | 0; if (!w[i]) { Q[q] = P[q]; continue; } const v = (P[q] - Q[q]) * drag; Q[q] = P[q]; P[q] += v - (q % 3 === 1 ? 0.0055 : 0); }
    for (let it = 0; it < sub; it++) {
      for (let e = 0; e < ea.length; e++) {
        const a = ea[e], b = eb[e], wa = w[a / 3], wb = w[b / 3], ws = wa + wb; if (!ws) continue;
        const x = P[b] - P[a], y = P[b + 1] - P[a + 1], z = P[b + 2] - P[a + 2], l = Math.sqrt(x * x + y * y + z * z) || 1e-9;
        // (a bend's thread only holds apart: the film folds back over itself no closer than it can)
        if (ek[e] < 0.1 && l > el[e] * 0.93) continue;
        const f = (l - el[e] * (ek[e] < 0.1 ? 0.93 : 1)) / l * ek[e] / ws;
        P[a] += x * f * wa; P[a + 1] += y * f * wa; P[a + 2] += z * f * wa; P[b] -= x * f * wb; P[b + 1] -= y * f * wb; P[b + 2] -= z * f * wb;
      }
      // the top of the tube still whole: its two edges one
      for (let j = 0; j <= nv; j++) if (j > torn) {
        const a = 3 * I(0, j), b = 3 * I(nu, j); if (!w[a / 3]) continue;
        for (let k = 0; k < 3; k++) { const m = (P[a + k] + P[b + k]) / 2; P[a + k] = P[b + k] = m; }
      }
      if (hand) for (const [q, to] of hand) for (let k = 0; k < 3; k++) P[q + k] += (to[k] - P[q + k]) * 0.5;
      collide();
    }
  };
  const out = [], keep = () => { out.push(Float32Array.from(P)); onFrame?.(out.length); };
  for (let i = 0; i < settle; i++) step(i < settle * 0.7 ? 0.96 : 0.8);
  keep();
  for (let f = 1; f < frames; f++) {
    for (let s = 1; s <= per; s++) {
      const t = (f - 1 + s / per) / (frames - 1), was = torn; torn = Math.floor(t * (nv + 1.001)) - 1;
      // (the seal gives way with it: along the tear, and a little to each side)
      for (let j = Math.max(0, was); j <= torn; j++) if (sealed(j)) for (let i = 0; i <= nu; i++) if (i < nu * 0.24 || i > nu * 0.76) w[I(i, j)] = 1;
      // the torn edges, eased apart; the near one's corner in the fingers, drawn along and up
      const p = Math.min(1, t * 1.08), lift = Math.sin(Math.PI * Math.min(1, p * 0.94 + 0.04));
      hand = t > 0.93 ? null : [0, 1, 2].map((j) => [3 * I(0, j), [-L / 2 + 0.2 + p * L * 0.46 + j * dv * 0.7, 0.35 + 2.5 * lift, 0.5 + 2.2 * p - j * 0.05]]);
      for (let j = 0; j <= torn; j++) for (let i = 0; i < 4; i++) { P[3 * I(i, j) + 2] += 0.004; P[3 * I(nu - i, j) + 2] -= 0.007; }
      step(0.9);
    }
    if (f === frames - 1) { hand = null; for (let i = 0; i < rest; i++) step(0.92); }
    keep();
  }
  // the syringe lifted out: what is left settles
  empty = true; for (let i = 0; i < rest; i++) step(0.94); keep();
  return out;
}
