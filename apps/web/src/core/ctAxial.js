/* ============================================================================
   CT WIDE-CONE AXIAL — one gantry rotation with the couch standing still.

   A wide-cone scanner opens its beam along z far enough to take an organ in a single
   rotation: 256 rows of the 0.625 mm detector element is 160 mm at the isocentre. An AXIAL
   group is exposed that way — no table feed, so no helix and no pitch — which fixes the rest:
     · the BEAM COLLIMATION opens only as far as the range needs, in the scanner's 40 / 80 /
       120 / 160 mm stations: the smallest station that covers the planned length;
     · the range can never be longer than the cone itself (160 mm);
     · the EXPOSURE TIME is one rotation, however long the range;
     · the dose is one rotation's (axialDose, core/ctDose.js).
   The scout planner's Axial mode builds the whole examination round ONE cone position: both
   scouts are taken through the cone with the couch parked at the landmark, so the scout is
   the 16 cm centred there, and every group is kept inside it.

   Ranges here are in the scan box's normalised units, as ct.js stores them: 0 is the scout's
   superior edge, 1 its inferior edge, so a length in mm is (bot - top) x the scout length.
   ============================================================================ */

export const AXIAL_COVERAGE_MM = 160;                // 256 rows x 0.625 mm at the isocentre
export const AXIAL_STATIONS_MM = [40, 80, 120, 160];  // the collimation stations, narrowest first
// The wide-cone scout is one stationary exposure through the cone, not a couch sweep: short,
// whatever the 16 cm holds.
export const AXIAL_SCOUT_S = 0.5;

// The narrowest station that covers the range. A range longer than the cone cannot be taken in
// one rotation — the caller keeps ranges inside it (fitAxialRange) — so one reads the widest.
export function axialCollimationMM(lenMM) {
  const need = Math.max(0, lenMM) - 1e-6;              // a range of exactly 80 mm fits the 80 mm station
  return AXIAL_STATIONS_MM.find((s) => s >= need) ?? AXIAL_COVERAGE_MM;
}
// Detector rows the collimation opens: collimation / detector element (64 / 128 / 192 / 256).
export function axialRows(collMM, delMM = 0.625) {
  return Math.round(collMM / delMM);
}
// One rotation, whatever the length: the whole range is in the beam at once.
export function axialExposureS(rotS) {
  return rotS;
}
// The wide-cone scout's range: the cone's coverage, centred on the landmark (table 0). As
// scout start + length, landmark-relative mm, the way the planner stores a scout.
export function axialScoutRange(coverageMM = AXIAL_COVERAGE_MM) {
  return { start: -coverageMM / 2, len: coverageMM };
}
// Where a cone centred on table position centreMM falls on a scout, in normalised units. With
// the wide-cone scout (axialScoutRange) and the couch at the landmark, that is the whole scout.
export function axialWindow(scoutStartMM, scoutLenMM, centreMM = 0, coverageMM = AXIAL_COVERAGE_MM) {
  const L = Math.max(1, scoutLenMM);
  return { lo: (centreMM - coverageMM / 2 - scoutStartMM) / L, hi: (centreMM + coverageMM / 2 - scoutStartMM) / L };
}
// Fit a range to an axial group: no longer than maxLen (the cone, in normalised units), then
// inside [lo, hi]. It is shortened about its own centre and slid back inside, so a range that
// grew too long (a longer scout re-scales every box) keeps its place on the anatomy. A range
// that already fits comes back exactly as it was (it is re-fitted every time the plan is drawn).
export function fitAxialRange(top, bot, { maxLen, lo = -Infinity, hi = Infinity }) {
  let t = Math.min(top, bot), b = Math.max(top, bot);
  const len = Math.max(0, Math.min(maxLen, hi - lo));
  if (b - t > len) { const mid = (t + b) / 2; t = mid - len / 2; b = mid + len / 2; }
  if (t < lo) { b += lo - t; t = lo; }
  if (b > hi) { t -= b - hi; b = hi; }
  return { top: t, bot: b };
}
