/* THE C-ARM MOVED BY HAND (fluoroscopy). Each place it is taken hold of moves one
   joint and no other: a machine's brakes are let off one at a time.

     the receptor, its side toward the head or the feet   tilt (cranial / caudal)
     the receptor, its side across the table              orbital
     the rails by the control panel                       wig-wag
     the top of the column                                lift
     the back end of the cross-arm                        extend
     the handles at the back of the cart                  the cart along the patient's long axis
     the workstation                                      over the floor

   The joint moves by how far the pointer has gone since it was taken hold of, along the way the
   held point moves on screen: never to where the pointer is, which jumped. No three.js here. */
import { partPoint } from './carmPose.js';

// key: the joint; at: the handle's middle in its part's frame (cm); r: the size of its mark
export const LIMITS = { orbital: [-95, 95], tilt: [-45, 45], lift: [0, 30], ext: [-10, 10], wig: [-10, 10], long: [-20, 20] };
export const NAMES = { orbital: 'Orbital', tilt: 'Tilt', lift: 'Lift', ext: 'Extend', wig: 'Wig-wag', long: 'Long axis', tower: 'Workstation' };
export const GRABS = [
  { key: 'tilt', part: 'c', at: [0, 47, 18], r: 8 }, { key: 'tilt', part: 'c', at: [0, 47, -18], r: 8 },
  { key: 'orbital', part: 'c', at: [18, 47, 0], r: 8 }, { key: 'orbital', part: 'c', at: [-18, 47, 0], r: 8 },
  { key: 'wig', part: 'boom', at: [20.7, 25, 16.4], r: 7 }, { key: 'wig', part: 'boom', at: [20.7, 25, -16.4], r: 7 },
  { key: 'lift', part: 'column', at: [-17, 43, 0], r: 8.5 },
  { key: 'ext', part: 'boom', at: [-65, 30, 0], r: 7.5 },
  { key: 'long', part: 'base', at: [-104, 85, 0], r: 9.5 },
];
/* Which joint a point on the receptor's housing moves: the side it is on, seen down the beam. */
export const receptorSide = ([x, , z]) => (Math.abs(z) > Math.abs(x) ? 'tilt' : 'orbital');

/* How far the held point moves on screen (pixels, [x, y]) for one degree or one centimetre of its
   joint, about where it is now. grab { key, part, p }: p the point held, in its part's frame;
   px(point) the room to the screen. Worked out once, as it is taken hold of. */
export function dragRate(grab, q, px, base, larm, floor) {
  const [lo, hi] = LIMITS[grab.key], v = q[grab.key] || 0, a = Math.max(lo, v - 1), b = Math.min(hi, v + 1);
  const [p0, p1] = [a, b].map((u) => px(partPoint(grab.part, grab.p, { ...q, [grab.key]: u }, base, larm, floor)));
  return [(p1[0] - p0[0]) / (b - a), (p1[1] - p0[1]) / (b - a)];
}
/* The joint after a drag of (dx, dy) pixels from where it was taken hold of, at `from`. A point
   moving nearly straight at the eye hardly moves on screen: MIN_RATE keeps a small drag from
   becoming a large swing there. To the nearest half degree or half centimetre. */
export const MIN_RATE = 1.6;
export function dragBy(key, rate, from, dx, dy) {
  const [lo, hi] = LIMITS[key], n = Math.hypot(...rate), u = n > 0.15 ? [rate[0] / n, rate[1] / n] : [1, 0];
  return Math.round(2 * Math.max(lo, Math.min(hi, from + (dx * u[0] + dy * u[1]) / Math.max(n, MIN_RATE)))) / 2;
}

/* The workstation on the floor: p [x, z] kept inside the room and out of what stands in it.
   room { x0, x1, z0, z1 }; solid: rectangles [x0, x1, z0, z1]; r its own radius. */
export function onFloor([x, z], room, solid, r) {
  const cl = (v, a, b) => Math.max(a, Math.min(b, v)), inside = () => { x = cl(x, room.x0 + r, room.x1 - r); z = cl(z, room.z0 + r, room.z1 - r); };
  inside();
  for (let pass = 0; pass < 4; pass++) for (const [a, b, c, d] of solid) {
    if (x <= a - r || x >= b + r || z <= c - r || z >= d + r) continue;
    // out by the nearest side that leaves it in the room
    const out = [[a - r - x, 0], [b + r - x, 0], [0, c - r - z], [0, d + r - z]].filter(([u, v]) => x + u >= room.x0 + r - 1e-6 && x + u <= room.x1 - r + 1e-6 && z + v >= room.z0 + r - 1e-6 && z + v <= room.z1 - r + 1e-6)
      .sort((p, q) => Math.hypot(...p) - Math.hypot(...q))[0];
    if (out) { x += out[0]; z += out[1]; } inside();
  }
  return [x, z];
}
