// Where a person, the ceiling shield and the table skirt go round the C-arm.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BODY, carmBalls, HEAD_Y, PANE, shieldAt, skirtStrips, standBeside, TABLE } from '../src/core/carmSpace.js';
import { carmIso } from '../src/core/carmPose.js';

const base = [0, 16.5, 0], L = 125;
const POSES = [{}, { orbital: 90 }, { orbital: -90 }, { tilt: 40 }, { tilt: -40 }, { over: true, orbital: 30 }, { wig: 10, ext: 8, long: 15, lift: 20 }];

test('a person beside the table is in neither the machine nor the table, on either side', () => {
  for (const q of POSES) for (const sx of [1, -1]) for (const d of [40, 60, 100, 160]) {
    const iso = carmIso(q, base, L), p = standBeside(iso, sx, d, q, base, L), name = `${JSON.stringify(q)} ${sx} ${d}`;
    assert.ok(Math.sign(p.x - iso[0]) === sx, name);
    assert.ok(Math.abs(Math.hypot(p.x - iso[0], p.z - iso[2]) - p.dist) < 1e-6 && p.dist >= d, name);
    assert.ok(p.x > TABLE[1] + BODY - 1e-6 || p.x < TABLE[0] - BODY + 1e-6 || p.z < TABLE[2] - BODY || p.z > TABLE[3] + BODY, `${name}: in the table`);
    for (const b of carmBalls(q, base, L)) if (b[1] - b[3] < HEAD_Y) assert.ok(Math.hypot(p.x - b[0], p.z - b[2]) >= BODY + b[3] - 1e-6, `${name}: in the C-arm`);
  }
});

test('on the open side the chosen distance is kept, straight across from the beam', () => {
  const p = standBeside(base, 1, 80, {}, base, L); assert.deepEqual([p.x, p.z, p.dist], [80, 0, 80]);
});

test('the shield hangs clear of the C, on the side the operator is', () => {
  for (const q of POSES) for (const op of [{ x: 80, z: 0 }, { x: -145, z: -54 }]) {
    const iso = carmIso(q, base, L), s = shieldAt(iso, op, q, base, L); assert.equal(s.sx, Math.sign(op.x));
    for (const b of carmBalls(q, base, L)) if (b[1] + b[3] > PANE.y0 && b[1] - b[3] < PANE.y1) assert.ok(Math.abs(b[0] - s.x) > b[3] || Math.abs(b[2] - s.z) > b[3] + PANE.half - 1, JSON.stringify(q));
  }
});

test('the skirt is whole on the open side, and drawn aside where the C passes under the table', () => {
  const box = { n: 10, w: 9, z0: -51, x: 31.2, drop: 62 };
  assert.ok(skirtStrips(1, box, {}, base, L).every(Boolean));
  const s = skirtStrips(-1, box, {}, base, L); assert.ok(s.some((v) => !v) && s.filter(Boolean).length >= 5, String(s));
});
