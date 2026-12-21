/* ============================================================================
   THE SAME SLICE, AS CT WOULD SHOW IT.

   CT measures one thing, how much a tissue attenuates x-rays, and puts every scanner on one scale:
   Hounsfield units, water 0, air -1000. The MR models carry a tissue in every voxel, so the CT
   picture of any MR slice is a lookup away, and putting the two side by side shows what each sees:
   bone white on one and black on the other, grey and white matter 7 HU apart on one and plain on
   the other.
   ============================================================================ */
// Hounsfield units at 120 kVp, unenhanced
export const HU = {
  air: -1000, lung: -840, fat: -100, glandular: 10, marrow: -40, redmarrow: 150, trabecular: 220, cortical: 1250, water: 0,
  csf: 6, gm: 37, wm: 29, gmiron: 39, cord: 35, nerve: 32, dura: 55, pituitary: 42, vitreous: 8, lens: 80,
  muscle: 55, skin: 60, mucosa: 40, gland: 55, tendon: 95, ligament: 85, meniscus: 110, cartilage: 95, synovial: 12, nucleus: 85, annulus: 95,
  arterial: 44, venous: 44, sinus: 52, smallves: 44, liver: 58, spleen: 48, kidcortex: 34, kidmedulla: 32, pancreas: 42, heart: 45,
  bile: 8, urine: 6, gastric: 15, chyme: 28, stool: 20, gutwall: 42, soft: 45, clot: 70, plastic: 100, metal: 3000,
};
export const CT_WINDOW = { mrbrain: { w: 80, l: 38 }, mrknee: { w: 420, l: 60 }, mrtrunk: { w: 380, l: 45 } };

export function huTable(codes) {
  return Float32Array.from(codes, (e) => {
    if (!e) return HU.air; if (e.t) return HU[e.t] ?? 40;
    let v = 0; for (const k in e.mix) v += (HU[k] ?? 40) * e.mix[k]; return v;
  });
}
/* geom { c, r, q, n } in the model's mm; a square of `fov` mm, `n` pixels a side, `thk` mm thick.
   Returns HU, with the noise of an ordinary scan smoothed by its kernel. */
export function ctSlice(vol, geom, fov, n = 384, { thk = 3, noise = 5, seed = 3 } = {}) {
  const { data, dims: [nx, ny, nz], spacing: s, origin: o } = vol, hu = huTable(vol.codes), out = new Float32Array(n * n), step = fov / n;
  const sub = Math.max(1, Math.min(5, Math.round(thk / Math.min(...s)))), { c, r, q } = geom, N = geom.n, at = (i, j, k) => (i < 0 || j < 0 || k < 0 || i >= nx || j >= ny || k >= nz ? -1000 : hu[data[(k * ny + j) * nx + i]]);
  for (let w = 0; w < sub; w++) {
    const t = ((w + 0.5) / sub - 0.5) * thk;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const u = (i + 0.5 - n / 2) * step, v = (j + 0.5 - n / 2) * step;
      const x = (c[0] + r[0] * u + q[0] * v + N[0] * t - o[0]) / s[0], y = (c[1] + r[1] * u + q[1] * v + N[1] * t - o[1]) / s[1], z = (c[2] + r[2] * u + q[2] * v + N[2] * t - o[2]) / s[2];
      const a = Math.floor(x), b = Math.floor(y), k = Math.floor(z), f = x - a, g = y - b, h = z - k;
      if (a < -1 || b < -1 || k < -1 || a >= nx || b >= ny || k >= nz) { out[j * n + i] -= 1000 / sub; continue; }
      const L = (jj, kk) => at(a, jj, kk) * (1 - f) + at(a + 1, jj, kk) * f;
      out[j * n + i] += ((L(b, k) * (1 - g) + L(b + 1, k) * g) * (1 - h) + (L(b, k + 1) * (1 - g) + L(b + 1, k + 1) * g) * h) / sub;
    }
  }
  // quantum noise with a soft kernel's grain
  let m = (seed * 48271) >>> 0; const rnd = () => (m = (Math.imul(m, 1664525) + 1013904223) >>> 0) / 4294967296, g0 = new Float32Array(n * n);
  for (let i = 0; i < g0.length; i++) g0[i] = (rnd() + rnd() + rnd() + rnd() - 2) * 1.73;
  for (let j = 1; j < n - 1; j++) for (let i = 1; i < n - 1; i++) { const p = j * n + i; out[p] += noise * 1.9 * (0.25 * g0[p] + 0.125 * (g0[p - 1] + g0[p + 1] + g0[p - n] + g0[p + n]) + 0.0625 * (g0[p - n - 1] + g0[p - n + 1] + g0[p + n - 1] + g0[p + n + 1])); }
  return out;
}
