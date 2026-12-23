/* Where the circle that watches for contrast starts: the middle of the widest part of the vessel in that slice,
   found from the anatomy of the patient. Pure: the caller says what tissue is at each place. */
export const PA = 30, AORTA = 29;
export const WATCH = { PA: [PA, AORTA], aorta: [AORTA, 35, 38, 39, 43, 44] };       // the first of these in the slice (after the aorta: brachiocephalic, carotids, iliacs)

/* The largest circle that fits in one tissue. idAt(u, v) is the tissue at a place on the picture, both 0 to 1.
   Returns { id, u, v, r } in the same measure, or null when none of `wanted` has a radius of `least`. */
export function widest(idAt, wanted, { n = 256, least = 0.006 } = {}) {
  const ids = new Uint8Array(n * n); for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) ids[j * n + i] = idAt((i + 0.5) / n, (j + 0.5) / n);
  for (const id of wanted) {
    // each cell's distance to the nearest one outside: nearest-edge offsets carried over the grid, down and back up
    const D = new Float32Array(n * n).fill(1e9), X = new Int16Array(n * n), Y = new Int16Array(n * n);
    for (let k = 0; k < n * n; k++) if (ids[k] !== id) D[k] = 0;
    const take = (i, j, di, dj) => { const a = i + di, b = j + dj, k = j * n + i; if (!D[k]) return; if (a < 0 || b < 0 || a >= n || b >= n) return; const q = b * n + a; if (D[q] >= 1e9) return; const x = X[q] + di, y = Y[q] + dj, d = Math.hypot(x, y); if (d < D[k]) { D[k] = d; X[k] = x; Y[k] = y; } };
    for (let j = 0; j < n; j++) { for (let i = 0; i < n; i++) for (const [a, b] of [[-1, 0], [0, -1], [-1, -1], [1, -1]]) take(i, j, a, b); for (let i = n - 1; i >= 0; i--) take(i, j, 1, 0); }
    for (let j = n - 1; j >= 0; j--) { for (let i = n - 1; i >= 0; i--) for (const [a, b] of [[1, 0], [0, 1], [1, 1], [-1, 1]]) take(i, j, a, b); for (let i = 0; i < n; i++) take(i, j, -1, 0); }
    let m = -1; for (let k = 0; k < n * n; k++) if (D[k] < 1e9 && D[k] > 0 && (m < 0 || D[k] > D[m])) m = k;
    if (m >= 0 && (D[m] - 0.5) / n >= least) return { id, u: (m % n + 0.5) / n, v: (Math.floor(m / n) + 0.5) / n, r: (D[m] - 0.5) / n };
  }
  return null;
}
