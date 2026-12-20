/* ============================================================================
   THE TURNED DETECTOR — the receptor's plane when it is angled (Detector · Angle).

   The plate turns about its centre in the central ray's own senses (app.js tubeFrame): a detector
   angle equal to the CR angle keeps the plate square to the beam, so its axes and normal are built
   exactly as the collimator's width and length axes and the source's direction are. It turns on
   its support and drops by `drop` so that its highest edge stays at the receptor plane (y = 0),
   where the patient lies or stands: the far edge goes away from them.

   detectorFrame(ccDeg, lmDeg, W, H) -> { U, V, N, C, drop, tilted }
     U   the receptor's across axis (its columns), V its long axis (its rows), N its normal, toward
         the tube; a cell (u, v) is at C + u U + v V
     C   its centre, [0, -drop, 0]
   ============================================================================ */
export function detectorFrame(ccDeg, lmDeg, W, H) {
  const cc = ccDeg * Math.PI / 180, lm = lmDeg * Math.PI / 180;
  const scc = Math.sin(cc), ccc = Math.cos(cc), slm = Math.sin(lm), clm = Math.cos(lm);
  const U = [clm, slm, 0], V = [scc * slm, -scc * clm, ccc], N = [-ccc * slm, ccc * clm, scc];
  const drop = (W / 2) * Math.abs(slm) + (H / 2) * Math.abs(scc * clm);
  return { U, V, N, C: [0, -drop, 0], drop, tilted: !!(cc || lm) };
}
