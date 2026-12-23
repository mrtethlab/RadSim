/* Where the anatomic landmarks lie on each patient model, and how each one is laid on the couch.
   Measured on the models' own volumes, in mm. Pure: no scene, no page. */

// from the top of the model down to the landmark
export const LAND = {
  skull: { OM: 135 },
  headneck: { SN: 345, OM: 112 },
  chest: { SN: 22 },
  chestabdopelvis: { SN: 70, XY: 240, IC: 464 },
  wholebody: { SN: 88, XY: 250, IC: 450 },
  pediatric: { OM: 110, SN: 264, XY: 395 },
  hand: { AJ: 177 },
  upperextremity: { AJ: 337 },
  lowerextremity: { KN: 548 },
  foot: { AJ: 103, MM: 103 },
};
const NAMES = { 'Orbitomeatal line': 'OM', 'Sternal notch': 'SN', Xiphoid: 'XY', 'Iliac crest': 'IC', 'Knee joint': 'KN', 'Ankle joint': 'AJ', 'Radiocarpal joint': 'AJ', 'Elbow joint': 'AJ' };
// the two letters of a landmark, from them or from its full name
export const short = (ref) => NAMES[ref] || ref || '';
export const landDepth = (subject, ref) => LAND[subject]?.[short(ref)] ?? null;

/* From the middle of the model's box to the middle of the body, over the part that is scanned: x along the
   rows of the volume, y towards the back. The patient is laid on the couch with the body, not the box, in the
   middle of the bore. The models that are not here are within 15 mm. */
const REST = { chest: { x: 8, y: 16 }, headneck: { x: 0, y: 18 }, hand: { x: 8, y: 4 }, upperextremity: { x: -10, y: 40 }, lowerextremity: { x: 11, y: 48 }, foot: { x: 13, y: 33 } };
export const restOf = (subject) => REST[subject] || { x: 0, y: 0 };
