/* WHERE THE PATIENT'S RIGHT IS ON THE SCREEN.

   Fluoroscopy orients its image electronically: the operator flips and turns the DISPLAY, the
   beam does not move. So the side annotation a fluoro image carries has to be worked out from the
   geometry, and it has to follow every flip — an image flipped left-for-right with its R still
   on the old side is the wrong-side error in electronic form.

   rightVec   the patient's right in the room (world), after any roll
   detU, detV the detector's column and row directions in the room: image columns run along +u,
              rows along +v, row 0 at the top (so +v is DOWN on the screen)
   flipH, flipV, rotDeg   the display transform, applied as the monitor draws it: flips first,
              then the rotation (canvas: rotate(rot) then scale(flips))

   Returns the screen direction [x right, y down] of the patient's right, unit length, or null
   when the beam runs through the patient's sides (a lateral view: right and left lie along the
   beam and neither has a side of the screen). */
export function rightOnScreen(rightVec, detU, detV, flipH, flipV, rotDeg) {
  let ax = rightVec[0] * detU[0] + rightVec[1] * detU[1] + rightVec[2] * detU[2];
  let ay = rightVec[0] * detV[0] + rightVec[1] * detV[1] + rightVec[2] * detV[2];
  const len = Math.hypot(ax, ay);
  if (len < 0.5) return null;                 // more than 60° off: call it lateral
  ax /= len; ay /= len;
  if (flipH) ax = -ax;
  if (flipV) ay = -ay;
  const t = rotDeg * Math.PI / 180, c = Math.cos(t), s = Math.sin(t);
  return [ax * c - ay * s, ax * s + ay * c];
}

/* Models stored rolled 180° about the long axis relative to the house convention.
   The house convention (chest, wholebody, upper/lower extremity, THR) is volume
   x=Left, y=Posterior, z=Superior. These models came out of their build with x=Right,
   y=Anterior instead — the patient lying the other way up — because the per-model
   --flip in build_model.py was set by eye and the source NIfTIs did not agree.
   Measured from the volumes themselves, not guessed:
     chestabdopelvis  iliac artery R vx 129.4 vs L 78.3, subclavian R 128.2 vs L 82.6,
                      liver 143.1 vs spleen 51.6  -> +x = patient RIGHT;
                      vertebral body vy 48.2 < thorax centroid 76.5 < heart 95.7
                      -> +y = ANTERIOR.
     headneck         nasal/sinus airway vy 206.7 vs head centroid 179.0 -> +y = ANTERIOR.
   Flipping x AND y rolls them back: a true rotation (chirality preserved), the patient
   turned over, never a mirror — a mirror would swap the patient's left and right.
   Left uncorrected this shows up as a mirrored image: with chestabdopelvis the heart
   landed on the viewer's LEFT, where a radiograph hung as if facing the patient must
   put it on the viewer's right. New models should be checked the same way.
   Checked and NOT on this list, so do not add them without re-measuring:
     hand             the metacarpal arch is convex toward -y and the thumb's metacarpal
                      lies palmar of the other four, so -y = dorsal; the thumb is at low x
                      (its digit falls 24 mm short of the fingers) and the radius and ulna
                      sit at low z. That is a RIGHT hand, and the house flips put the
                      dorsum toward the tube with the thumb to the image left — which is a
                      pronated right hand seen from above, i.e. a correct PA hand. */
export const ROLLED_180 = new Set(['chestabdopelvis','headneck']);
