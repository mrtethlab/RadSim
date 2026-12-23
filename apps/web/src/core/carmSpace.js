/* THE ROOM ROUND THE C-ARM (fluoroscopy): where a person, a ceiling shield and a table skirt can be
   without standing in the machine. The C is a set of balls strung along its parts, posed as the
   beam is (carmPose.js); the cart and the table are rectangles on the floor. No three.js here. */
import { partPoint } from './carmPose.js';

const D = Math.PI / 180;
export const TABLE = [-32, 32, -130, 110];                     // on the floor, cm: x0, x1, z0, z1
export const BODY = 22, HEAD_Y = 88;                           // a person: their radius, the top of their head

/* The machine as balls [x, y, z, r]: the C's arc, the receptor, the tube, the shoe and the arm. */
export function carmBalls(q, base, larm) {
  const at = (part, p, r) => [...partPoint(part, p, q, base, larm), r], out = [];
  for (let a = 72; a <= 288; a += 6) out.push(at('c', [72 * Math.cos(a * D), 72 * Math.sin(a * D), 0], 9));
  for (const y of [42, 54, 66]) out.push(at('c', [0, y, 0], 20));
  for (const y of [-46, -58, -70, -80]) out.push(at('c', [0, y, 0], 17));
  for (let x = 0; x <= larm - 72; x += 9) out.push(at('boom', [x, 0, 0], 15));
  return out;
}
const cart = (q, base, larm) => { const x = base[0] - larm, z = base[2] + (q.long || 0); return [x - 107, x + 91, z - 34, z + 34]; };
const inRect = (x, z, [a, b, c, d], r) => x > a - r && x < b + r && z > c - r && z < d + r;

/* Beside the table on one side (sx: +1 or -1 in x), `dist` from the beam's axis. Straight across from
   it if nothing is there; else round it, still `dist` away, toward the feet (-z) first; further out
   only if no place at that distance is clear. The C-arm's own side is always the second case. */
export function standBeside(iso, sx, dist, q, base, larm, more = []) {
  const balls = carmBalls(q, base, larm).filter((b) => b[1] - b[3] < HEAD_Y), rects = [TABLE, cart(q, base, larm)];
  const clear = (x, z) => !rects.some((r) => inRect(x, z, r, BODY)) && !balls.some((b) => Math.hypot(x - b[0], z - b[2]) < BODY + b[3]) && !more.some(([mx, mz, r]) => Math.hypot(x - mx, z - mz) < BODY + r);
  for (let d = dist; d <= dist + 160; d += 1) for (let a = 0; a <= 80; a += 2) for (const s of a ? [-1, 1] : [1]) {
    const x = iso[0] + sx * d * Math.cos(a * D), z = iso[2] + s * d * Math.sin(a * D);
    if (clear(x, z)) return { x, z, dist: d };
  }
  return { x: iso[0] + sx * dist, z: iso[2], dist };
}

/* Where the shield's pane hangs: over the table's edge on the operator's side, as near the line from
   the beam to their face as the C leaves room for. Its half-width and its height above the table. */
export const PANE = { half: 38, y0: 15, y1: 90, x: 36 };
export function shieldAt(iso, op, q, base, larm) {
  const sx = Math.sign(op.x - iso[0]) || 1, x = iso[0] + sx * PANE.x, k = PANE.x / Math.max(1, Math.abs(op.x - iso[0])), want = iso[2] + (op.z - iso[2]) * k;
  const balls = carmBalls(q, base, larm).filter((b) => b[1] + b[3] > PANE.y0 && b[1] - b[3] < PANE.y1);
  const clear = (z) => balls.every((b) => Math.abs(b[0] - x) > b[3] + 3 || Math.abs(b[2] - z) > b[3] + PANE.half);
  for (let d = 0; d <= 110; d += 2) for (const s of [-1, 1]) if (clear(want + s * d)) return { x, z: want + s * d, sx };
  return { x, z: want - 70, sx };
}

/* The skirt hangs in strips from the rail on the operator's side; one the C is passing through is
   drawn aside. n strips of `w` cm, the first at z0: true where a strip hangs. */
export function skirtStrips(sx, { n, w, z0, x, drop }, q, base, larm) {
  const balls = carmBalls(q, base, larm).map(([x, y, z, r]) => [x, y, z, r * 0.6]);      // (cloth: it may brush the machine)
  return Array.from({ length: n }, (_, i) => { const z = z0 + (i + 0.5) * w; return !balls.some((b) => Math.abs(b[0] - sx * x) < b[3] + 1 && Math.abs(b[2] - z) < b[3] + w / 2 && b[1] + b[3] > -3 - drop && b[1] - b[3] < -3); });
}
