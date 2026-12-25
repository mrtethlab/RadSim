/* THE X-RAY ROOM'S PLAN: where everything stands, and how the room is laid round the physics.
   The physics frame never changes: the receptor is the plane y = 0 at the origin, the beam comes down
   -y, the patient's long axis is +z. The room is one place with a table, a wall stand and a tube on
   ceiling rails; each set-up (app.js setRoom) puts that room round the frame so that the receptor in
   use is at the origin. Pure: no page, no scene.

   The room's own frame, cm: y = 0 the floor, the table's middle at x = z = 0, its head end at +z, the
   operator's side at +x. The wall stand is past the table's foot, to its left, its cover facing +z, clear
   of the table so that the tube can come down to a standing patient's feet. */

// receptor to patient surface (cm): real geometry, not decoration. The patient rests that far above the
// receptor (the tabletop and bucky, the stand's cover), so it is object-to-image distance in the image
export const ROOM_GAP = { detector: 0, table: 5, wall: 3, seated: 3 };
export const TABLE_FLOOR = -80;                                 // the tabletop 85 cm above the floor
export const WALL_FLOOR = -130;                                 // the receptor centre 130 cm up (the bucky at 0)
export const SEATED_FLOOR = -72;                                // the flat bucky at a seated patient's elbow height

export const ROOM = { x0: -265, x1: 205, z0: -300, z1: 235, H: 310 };
export const TOP = { w: 80, l: 240, high: ROOM_GAP.table - TABLE_FLOOR, low: 48 };  // the tabletop, and how low the pedestal takes it
export const STAND = { x: -100, z: -281, upright: 66, flat: 50, knuckle: 16 };      // the column's axis; receptor from it, upright and flat; receptor to the knuckle it turns on
export const PLATE = 1.2;                                       // the free detector's thickness
export const HEAD = { above: 18, back: 27 };                    // the tube head over its focal spot, and its column behind it
export const CARRIAGE = 30;                                     // the ceiling rails, the bridge and the carriage under the ceiling

/* The free detector lies on the table's foot end: this far (cm) from the foot edge to the receptor's
   middle. Limbs are taken at the very end (the patient sits there with an arm on the table, or lies with
   the foot there); a patient who lies on the plate is on the table to the end of them. half: the model's
   half length. */
const AT_END = ['hand', 'upperextremity', 'metalphantom', 'linepair', 'breast', 'breastdense', 'acrphantom'];
export function footMargin(subject, half, level = false) {
  if (level) return Math.max(60, Math.min(75, 2 * half + 6));   // (a level beam: the patient lies on the foot end, the tube stands past it)
  return AT_END.includes(subject) ? 32 : Math.max(32, Math.min(TOP.l / 2, half + 6));
}
/* How high the tabletop stands under the free detector: its usual height, or as low as it takes for the
   tube to fit under the ceiling. rise: from the tabletop to the focal spot. */
export const topHeight = (rise) => Math.max(TOP.low, Math.min(TOP.high, ROOM.H - CARRIAGE - HEAD.above - rise));

/* The room round the frame: a point r of the room is at turn(r) + at of the world, turn a quarter turn
   about the vertical when `quarter` (the room's +z to the world's -x). `top`: the tabletop's height.
   o, for the free detector: { subject, half, level, top: the tabletop's y in the world, sid }. */
export function layRoom(kind, o = {}) {
  if (kind === 'wall') return { at: [-STAND.x, WALL_FLOOR, -(STAND.z + STAND.upright)], quarter: false, top: TOP.high };
  if (kind === 'seated') return { at: [STAND.z + STAND.flat, SEATED_FLOOR, -STAND.x], quarter: true, top: TOP.high };
  if (kind === 'detector') {
    const y = o.top ?? -PLATE, top = topHeight((o.sid ?? 100) - y);
    return { at: [0, y - top, TOP.l / 2 - footMargin(o.subject, o.half ?? 0, o.level)], quarter: false, top };
  }
  return { at: [0, TABLE_FLOOR, 0], quarter: false, top: TOP.high };
}
export const toWorld = (L, [x, y, z]) => (L.quarter ? [-z + L.at[0], y + L.at[1], x + L.at[2]] : [x + L.at[0], y + L.at[1], z + L.at[2]]);
export const toRoom = (L, [x, y, z]) => { const a = x - L.at[0], b = y - L.at[1], c = z - L.at[2]; return L.quarter ? [c, b, -a] : [a, b, c]; };

/* The wall stand's bucky for a receptor turned to face n (a unit vector in the room, across the stand's
   own level axis): how high the carriage goes, and how far out its arm. c: the receptor's centre. */
export function standPose(c, n) {
  const k = STAND.knuckle;
  return { y: c[1] - k * n[1], reach: c[2] - k * n[2] - STAND.z, turn: Math.atan2(-n[1], n[2]) };
}

/* How far the tube head turns about its own beam so that the axis it swings on stays level, as a head on a
   ceiling column must. fore: the way its screen faces when it is squared to the field, down: the beam, both
   unit vectors in the world. 0 for a head that is already level; eased in, so that a small angle does not
   swing it round. Radians, right-handed about -down. */
export function headTurn(fore, down) {
  const slope = Math.abs(fore[1]); if (slope < 0.08) return 0;
  const h = [down[2], 0, -down[0]], L = Math.hypot(h[0], h[2]); if (L < 1e-4) return 0;
  h[0] /= L; h[2] /= L; let c = fore[0] * h[0] + fore[2] * h[2];
  if (c < 0 || (Math.abs(c) < 1e-6 && h[2] < 0)) { h[0] *= -1; h[2] *= -1; c = -c; }          // (the nearer of the two; the same one from either side)
  const x = [fore[1] * h[2] - fore[2] * h[1], fore[2] * h[0] - fore[0] * h[2], fore[0] * h[1] - fore[1] * h[0]];
  const s = -(x[0] * down[0] + x[1] * down[1] + x[2] * down[2]), k = Math.min(1, (slope - 0.08) / 0.3);
  return Math.atan2(s, c) * k * k * (3 - 2 * k);
}
