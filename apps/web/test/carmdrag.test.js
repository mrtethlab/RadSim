// The C-arm moved by hand: which joint each handle moves, and that it goes by how far the pointer went.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { carmBeam, carmIso, partPoint } from '../src/core/carmPose.js';
import { dragBy, dragRate, GRABS, LIMITS, MIN_RATE, onFloor, receptorSide } from '../src/core/carmDrag.js';

const base = [0, 6, 0], L = 125, near = (a, b, e = 1e-9) => a.every((v, i) => Math.abs(v - b[i]) < e);
// a camera at `eye` looking at the isocentre: the room -> the screen, px
const camera = (eye, f = 1100) => {
  const n = (v) => { const l = Math.hypot(...v); return v.map((x) => x / l); }, x = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const w = n(base.map((v, i) => v - eye[i])), r = n(x(w, [0, 1, 0])), u = x(r, w);
  return (p) => { const d = p.map((v, i) => v - eye[i]), z = dot(d, w); return [f * dot(d, r) / z, -f * dot(d, u) / z]; };
};
const EYES = [[190, 200, 240], [-260, 160, 220], [120, 90, -300]];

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

test('a drag starts from where the joint is: no pointer movement, no movement of the machine', () => {
  for (const eye of EYES) for (const g of GRABS) for (const from of [-7, 0, 6.5]) {
    const v = g.key === 'lift' ? Math.abs(from) : from, hold = { ...g, p: g.at }, rate = dragRate(hold, { [g.key]: v }, camera(eye), base, L);
    assert.equal(dragBy(g.key, rate, v, 0, 0), v, g.key);
  }
});

test('the joint goes in even steps with the pointer: no jump anywhere along a drag, and back again', () => {
  for (const eye of EYES) for (const g of GRABS) {
    const [lo, hi] = LIMITS[g.key], v0 = (lo + hi) / 2, rate = dragRate({ ...g, p: g.at }, { [g.key]: v0 }, camera(eye), base, L);
    let was = v0;
    for (let px = 0; px <= 400; px += 4) { const v = dragBy(g.key, rate, v0, px, px / 3); assert.ok(Math.abs(v - was) <= 4.3 / MIN_RATE + 0.5, `${g.key} from ${eye}: ${was} -> ${v}`); assert.ok(v >= lo && v <= hi); was = v; }
    assert.equal(dragBy(g.key, rate, v0, 0, 0), v0);
  }
});

test('the held point goes the way it is dragged', () => {
  for (const eye of EYES) for (const g of GRABS) {
    const [lo, hi] = LIMITS[g.key], v0 = (lo + hi) / 2, px = camera(eye), at = (v) => px(partPoint(g.part, g.at, { [g.key]: v }, base, L)), rate = dragRate({ ...g, p: g.at }, { [g.key]: v0 }, px, base, L);
    if (Math.hypot(...rate) < MIN_RATE) continue;                 // (moving at the eye: slowed on purpose)
    const a = at(v0), goal = v0 + 5, b = at(goal);
    assert.ok(Math.abs(dragBy(g.key, rate, v0, b[0] - a[0], b[1] - a[1]) - goal) <= 1, `${g.key} from ${eye}`);
  }
});

test('the side of the receptor taken hold of picks the joint: head or feet tilts, across the table orbits', () => {
  assert.equal(receptorSide([3, 50, 17]), 'tilt'); assert.equal(receptorSide([-4, 50, -17]), 'tilt'); assert.equal(receptorSide([17, 50, 6]), 'orbital'); assert.equal(receptorSide([-17, 44, -2]), 'orbital');
});

test('the workstation stays in the room and out of the table', () => {
  const room = { x0: -390, x1: 310, z0: -350, z1: 330 }, solid = [[-30, 30, -130, 110], [-230, -30, -40, 40]], r = 40;
  assert.deepEqual(onFloor([55, -165], room, [], r), [55, -165]); assert.deepEqual(onFloor([900, 0], room, solid, r), [270, 0]);
  for (let x = -400; x <= 320; x += 23) for (let z = -360; z <= 340; z += 23) { const [a, b] = onFloor([x, z], room, solid, r); assert.ok(a >= room.x0 + r - 1e-6 && a <= room.x1 - r + 1e-6 && b >= room.z0 + r - 1e-6 && b <= room.z1 - r + 1e-6); for (const [p, q, s, t] of solid) assert.ok(a <= p - r + 1e-6 || a >= q + r - 1e-6 || b <= s - r + 1e-6 || b >= t + r - 1e-6, `${x},${z} -> ${a},${b}`); }
});
