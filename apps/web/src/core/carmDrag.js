/* THE C-ARM MOVED BY HAND (fluoroscopy's Move equipment). Each place it is taken hold of moves one
   joint and no other: a machine's brakes are let off one at a time.

     the receptor, its side toward the head or the feet   tilt (cranial / caudal)
     the receptor, its side across the table              orbital
     the rails by the control panel                       wig-wag
     the top of the column                                lift
     the back end of the cross-arm                        extend
     the handles at the back of the cart                  the cart along the patient's long axis
     the workstation                                      over the floor

   The point taken hold of is followed: the joint goes to the angle or the distance that brings it
   nearest the line of sight through the pointer. No three.js here. */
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

// how far p is off the ray (o, d: a unit vector), against its distance along it
function off(p, { o, d }) {
  const v = [p[0] - o[0], p[1] - o[1], p[2] - o[2]], t = Math.max(1, v[0] * d[0] + v[1] * d[1] + v[2] * d[2]);
  return Math.hypot(v[0] - t * d[0], v[1] - t * d[1], v[2] - t * d[2]) / t;
}
/* The joint's new value: q the machine's pose now, grab { key, part, p } (p the point held, in its
   part's frame), ray the pointer's line of sight. Looked for near where it is, so an arc seen edge
   on does not jump to its other half; to the nearest half degree or half centimetre. */
export function dragJoint(grab, ray, q, base, larm, floor) {
  const [lo, hi] = LIMITS[grab.key], W = (hi - lo) / 6, now = q[grab.key] || 0, f = (v) => off(partPoint(grab.part, grab.p, { ...q, [grab.key]: v }, base, larm, floor), ray);
  let a = Math.max(lo, now - W), b = Math.min(hi, now + W), best = now, fb = f(now);
  for (let k = 0; k <= 40; k++) { const v = a + (b - a) * k / 40, y = f(v); if (y < fb) { fb = y; best = v; } }
  a = Math.max(lo, best - W / 20); b = Math.min(hi, best + W / 20);
  for (let k = 0; k < 30; k++) { const m = a + (b - a) / 3, n = b - (b - a) / 3; if (f(m) < f(n)) b = n; else a = m; }
  return Math.round((a + b)) / 2;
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
