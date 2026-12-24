/* DXA: THE LUMBAR LEVELS, FOUND IN THE SCAN'S OWN IMAGE (pure: tested in node without three).
   No region map and no CT to consult: a densitometer segments the bone out of its own scan, and so
   does this. Rows run along the spine; which way is the head is sc.dirSup. */

const boxcar = (src, rad) => {                   // moving average over rows
  const n = src.length, out = new Float32Array(n);
  for (let r = 0; r < n; r++) {
    let s = 0, k = 0;
    for (let j = Math.max(0, r - rad); j <= Math.min(n - 1, r + rad); j++) { s += src[j]; k++; }
    out[r] = s / k;
  }
  return out;
};

/* THE SPINE COLUMN. Count the rows carrying bone at each x and take the run around the peak. The
   threshold is measured from the field's own FLOOR, not from zero: ribs, transverse processes and
   the iliac wings put bone in every column of an abdominal window, and off the landmark that floor
   rises past any flat cut, at which point the "spine" is the whole abdomen. */
export function spineColumn(sc, bmd) {
  const { nx, nz } = sc, BONE = 0.25;            // g/cm2 of HA: present, not noise
  const hit = new Float32Array(nx);
  for (let r = 0; r < nz; r++) for (let i = 0; i < nx; i++) if (bmd[r * nx + i] > BONE) hit[i]++;
  let best = 0, at = nx >> 1, floor = Infinity;
  for (let i = 0; i < nx; i++) { if (hit[i] > best) { best = hit[i]; at = i; } if (hit[i] < floor) floor = hit[i]; }
  const cut = floor + (best - floor) * 0.45;
  let a = at, b = at;
  while (a > 0 && hit[a - 1] > cut) a--;
  while (b < nx - 1 && hit[b + 1] > cut) b++;
  return [a, b];
}

/* HOW MUCH EACH ROW LOOKS LIKE A DISC. A disc space is a narrow dip between two bright endplates, so a
   row scores by how far it lies below the brightest row a few millimetres above it AND the brightest a
   few below. A mottled body has dips too, but not with an endplate on both sides. The rows are averaged
   over the bodies only (the facets at the sides are continuous bone through a disc), once with the
   middle and once without it, since a spinous process hangs across the disc below.
   Metal, barium, a tablet or a worn joint is no endplate, and it is far brighter than one: nothing counts for
   more than MOST times the spine's usual bone. (Over 270 scans of this spine with each of them on it, turned
   and off the mark, a line was more than 6 mm off its disc in 66 without this and in 12 with it.) */
const MOST = 1.4;
export function discScore(sc, bmd, col) {
  const { nx, nz, px } = sc, mid = (col[0] + col[1]) / 2, half = Math.max(2, (col[1] - col[0]) / 2);
  const all = new Float32Array(nz), sides = new Float32Array(nz), bone = [];
  for (let r = 0; r < nz; r += 2) for (let i = col[0]; i <= col[1]; i += 2) if (bmd[r * nx + i] > 0.25) bone.push(bmd[r * nx + i]);
  const most = MOST * (bone.sort((p, q) => p - q)[bone.length >> 1] || Infinity);
  for (let r = 0; r < nz; r++) {
    let s = 0, n = 0, q = 0, m = 0;
    for (let i = Math.max(0, Math.ceil(mid - 0.7 * half)); i <= Math.min(nx - 1, Math.floor(mid + 0.7 * half)); i++) {
      const u = Math.abs(i - mid) / half, v = Math.min(most, bmd[r * nx + i]);
      if (u <= 0.55) { s += v; n++; }
      if (u >= 0.3) { q += v; m++; }
    }
    all[r] = n ? s / n : 0; sides[r] = m ? q / m : 0;
  }
  // against the long average: mineral falls away steadily toward the ribs, by more than a disc's dip
  const flat = (f) => { const t = boxcar(f, Math.max(2, Math.round(1.8 / px))), g = boxcar(f, 1); return g.map((v, r) => (t[r] > 1e-6 ? v / t[r] : 1)); };
  const A = flat(all), B = flat(sides), prof = new Float32Array(nz), score = new Float32Array(nz);
  for (let r = 0; r < nz; r++) prof[r] = (A[r] + B[r]) / 2;
  const near = Math.max(1, Math.round(0.25 / px)), far = Math.max(near + 1, Math.round(1.0 / px));
  for (let r = 0; r < nz; r++) {
    let up = 0, dn = 0;
    for (let k = near; k <= far; k++) { if (r + k < nz) up = Math.max(up, prof[r + k]); if (r - k >= 0) dn = Math.max(dn, prof[r - k]); }
    // (within half a centimetre of the picture's edge one side is missing: no disc can be told there)
    score[r] = r < near + 2 || r > nz - 3 - near ? 0 : Math.max(0, Math.min(up, dn) - prof[r]) * 0.6 + Math.max(0, (up + dn) / 2 - prof[r]) * 0.4;
  }
  return { score: boxcar(score, 1), prof };
}

/* THE CHAIN OF DISCS. Neighbouring vertebrae are nearly the same height but not equal: here 28, 31, 32
   and 29 rows. Stepping down the spine at ONE spacing, and letting each step slide to its own dip, was
   what put the boxes a third of a body low as soon as the arm was a centimetre off the mark: the steps
   drifted out of the dips' reach. So every chain of rows is scored instead, each spacing free within
   what a vertebra can be and paying for the difference from the one before it; the best chain is found
   exactly (dynamic programming over row and spacing). */
const BODY = [2.5, 4.4];                         // cm, disc to disc, T11 to L5
export function discChain(sc, score) {
  const { nz, px } = sc, lo = Math.max(3, Math.round(BODY[0] / px)), hi = Math.round(BODY[1] / px), nd = hi - lo + 1;
  let peak = 0; for (const v of score) peak = Math.max(peak, v);
  if (!(peak > 0)) return { dips: [], period: lo };
  const typical = 3.6 / px, gain = (r) => score[r] / peak - 0.12;      // (a row with no dip costs a little)
  const val = new Float32Array(nz * nd).fill(-1e9), from = new Int32Array(nz * nd).fill(-1);
  let best = -1e9, end = -1;
  for (let r = 0; r < nz; r++) for (let d = 0; d < nd; d++) {
    const p = r - lo - d; if (p < 0) continue;
    // the chain begins with this pair, or goes on from one that ended at p with another spacing
    let v = gain(p) - 0.6 * ((lo + d - typical) / typical) ** 2, f = -1;
    for (let e = 0; e < nd; e++) { const w = val[p * nd + e]; if (w < -1e8) continue; const c = w - 9 * ((d - e) / typical) ** 2; if (c > v) { v = c; f = e; } }
    v += gain(r); val[r * nd + d] = v; from[r * nd + d] = f;
    if (v > best) { best = v; end = r * nd + d; }
  }
  const dips = [];
  for (let k = end; k >= 0;) { const r = (k / nd) | 0, d = k % nd, f = from[k]; dips.unshift(r); if (f < 0) { dips.unshift(r - lo - d); break; } k = (r - lo - d) * nd + f; }
  // the usual height of a body: the middle one of the spacings
  const gaps = dips.slice(1).map((r, i) => r - dips[i]).sort((a, b) => a - b);
  return { dips, period: gaps.length ? gaps[gaps.length >> 1] : lo };
}

/* WHICH ONE IS L4. Counting the bodies is not naming them, and the window opens at L5-S1, so the lowest
   body in it is L5. What settles it is what a technologist reads off a plain film: THE SUMMIT OF THE
   ILIAC CREST LIES AT THE L4-L5 DISC. The crest is measured on the patient for positioning (sc.crestCm).
   If the picture starts above it, the levels are counted up from where it would be, so a scan begun too
   high says which level it has lost instead of calling L3 "L4". */
const LABELS = ['L4', 'L3', 'L2', 'L1'];
export function findLevels(sc, bmd) {
  const col = spineColumn(sc, bmd), { score, prof } = discScore(sc, bmd, col), { dips, period } = discChain(sc, score);
  const up = (sc.dirSup ?? 1) >= 0, order = up ? dips : dips.slice().reverse(), sgn = up ? 1 : -1;   // discs, from the pelvis up
  let first = 0;                                 // how many bodies above the L4-L5 disc the lowest disc found is
  if (sc.region === 'spine' && sc.crestCm != null && order.length) {
    const crest = (sc.crestCm - sc.z0) / sc.px - 0.5;
    let k = 0; for (let i = 1; i < order.length; i++) if (Math.abs(order[i] - crest) < Math.abs(order[k] - crest)) k = i;
    const beyond = k === 0 ? Math.max(0, Math.round(sgn * (order[0] - crest) / period)) : 0;
    first = beyond - k;
  }
  const rois = [];
  for (let i = 0; i + 1 < order.length; i++) {
    const n = first + i; if (n < 0 || n > 3) continue;
    rois.push({ label: LABELS[n], a: Math.min(order[i], order[i + 1]), b: Math.max(order[i], order[i + 1]), x0: col[0], x1: col[1] });
  }
  return { rois, col, prof, dips, period };
}
