// Fluoroscopy's Move equipment: which joint each handle moves, and that the hand is followed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { carmBeam, carmIso, partPoint } from '../src/core/carmPose.js';
import { dragJoint, GRABS, LIMITS, onFloor, receptorSide } from '../src/core/carmDrag.js';

const base = [0, 6, 0], L = 125, near = (a, b, e = 1e-9) => a.every((v, i) => Math.abs(v - b[i]) < e);
const ray = (o, p) => { const d = p.map((v, i) => v - o[i]), n = Math.hypot(...d); return { o, d: d.map((v) => v / n) }; };

test('the parts stand where the beam does: the focal spot and the receptor are on it', () => {
  for (const q of [{}, { orbital: 40, tilt: -20, wig: 7, ext: 5, lift: 12, long: -15 }, { orbital: -95, over: true, tilt: 30, long: 20 }]) {
    const iso = carmIso(q, base, L), b = carmBeam(q); for (const s of [-60, 39]) assert.ok(near(partPoint('c', [0, s, 0], q, base, L), iso.map((v, i) => v + s * b[i])));
    assert.ok(near(partPoint('boom', [L, 0, 0], q, base, L), iso), 'the cross-arm ends at the isocentre');
  }
});

test('long axis: the whole machine along the table, and nothing else', () => {
  const a = carmIso({ long: 0 }, base, L), b = carmIso({ long: 15 }, base, L); assert.deepEqual(b.map((v, i) => v - a[i]), [0, 0, 15]);
  for (const p of ['c', 'boom', 'column', 'base']) assert.ok(near(partPoint(p, [3, 4, 5], { long: 15 }, base, L).map((v, i) => v - partPoint(p, [3, 4, 5], {}, base, L)[i]), [0, 0, 15]), p);
  assert.deepEqual(carmBeam({ long: 15 }), carmBeam({}));
});

test('every handle, taken from anywhere and moved, brings its own joint to where the hand went', () => {
  for (const eye of [[190, 200, 240], [-260, 160, 220], [120, 90, -300]]) for (const g of GRABS) for (const from of [0, 0.3]) {
    const [lo, hi] = LIMITS[g.key], q = { orbital: 0, tilt: 0, wig: 0, ext: 0, lift: 0, long: 0, [g.key]: lo + (hi - lo) * (0.4 + from) }, hold = { ...g, p: g.at };
    const goal = Math.round(lo + (hi - lo) * 0.72); let v = q[g.key];
    for (let k = 1; k <= 12; k++) { const t = q[g.key] + (goal - q[g.key]) * k / 12; v = dragJoint(hold, ray(eye, partPoint(g.part, g.at, { ...q, [g.key]: t }, base, L)), { ...q, [g.key]: v }, base, L); }
    assert.ok(Math.abs(v - goal) <= 1, `${g.key} from ${eye}: ${v}, not ${goal}`);
  }
});

test('a drag past the end of the travel stops there', () => {
  for (const g of GRABS) { const [lo, hi] = LIMITS[g.key]; let v = (lo + hi) / 2; for (let k = 0; k < 20; k++) { const p = partPoint(g.part, g.at, { [g.key]: v }, base, L); v = dragJoint({ ...g, p: g.at }, ray([150, 220, 260], partPoint(g.part, g.at, { [g.key]: hi + (hi - lo) * 0.1 }, base, L)), { [g.key]: v }, base, L); assert.ok(p && v >= lo && v <= hi); } assert.ok(v >= hi - 1, `${g.key} ${v}`); }
});

test('the side of the receptor taken hold of picks the joint: head or feet tilts, across the table orbits', () => {
  assert.equal(receptorSide([3, 50, 17]), 'tilt'); assert.equal(receptorSide([-4, 50, -17]), 'tilt'); assert.equal(receptorSide([17, 50, 6]), 'orbital'); assert.equal(receptorSide([-17, 44, -2]), 'orbital');
});

test('the workstation stays in the room and out of the table', () => {
  const room = { x0: -390, x1: 310, z0: -350, z1: 330 }, solid = [[-30, 30, -130, 110], [-230, -30, -40, 40]], r = 40;
  assert.deepEqual(onFloor([55, -165], room, [], r), [55, -165]); assert.deepEqual(onFloor([900, 0], room, solid, r), [270, 0]);
  for (let x = -400; x <= 320; x += 23) for (let z = -360; z <= 340; z += 23) { const [a, b] = onFloor([x, z], room, solid, r); assert.ok(a >= room.x0 + r - 1e-6 && a <= room.x1 - r + 1e-6 && b >= room.z0 + r - 1e-6 && b <= room.z1 - r + 1e-6); for (const [p, q, s, t] of solid) assert.ok(a <= p - r + 1e-6 || a >= q + r - 1e-6 || b <= s - r + 1e-6 || b >= t + r - 1e-6, `${x},${z} -> ${a},${b}`); }
});
