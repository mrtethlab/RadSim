import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectorFrame } from '../src/core/detTilt.js';

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const near = (a, b, e = 1e-9) => Math.abs(a - b) < e;

test('a flat detector is the receptor plane as it always was', () => {
  const F = detectorFrame(0, 0, 43, 43);
  assert.deepEqual([F.U, F.V, F.N, F.C, F.drop, F.tilted], [[1, 0, 0], [0, -0, 1], [-0, 1, 0], [0, -0, 0], 0, false]);
});

test('a turned detector: an orthonormal, right-handed plane, square to a CR at the same angles', () => {
  for (const [cc, lm] of [[30, 0], [0, -25], [-45, 45], [12, 33]]) {
    const { U, V, N } = detectorFrame(cc, lm, 35, 43);
    for (const [a, b] of [[U, V], [U, N], [V, N]]) assert.ok(near(dot(a, b), 0), `${cc},${lm}`);
    for (const a of [U, V, N]) assert.ok(near(dot(a, a), 1));
    const x = [U[1] * N[2] - U[2] * N[1], U[2] * N[0] - U[0] * N[2], U[0] * N[1] - U[1] * N[0]];
    assert.ok(near(dot(x, V), 1), 'U x N = V');
    // the source direction at the same CR angles (app.js tubeFrame): the plate's normal
    const c = cc * Math.PI / 180, l = lm * Math.PI / 180;
    assert.ok(near(dot(N, [-Math.cos(c) * Math.sin(l), Math.cos(c) * Math.cos(l), Math.sin(c)]), 1));
  }
});

test('it drops so its highest edge stays at the receptor plane, and no further', () => {
  for (const [cc, lm, W, H] of [[30, 0, 43, 43], [0, 20, 24, 30], [-40, 15, 35, 43]]) {
    const F = detectorFrame(cc, lm, W, H);
    const ys = [];
    for (const u of [-W / 2, W / 2]) for (const v of [-H / 2, H / 2]) ys.push(F.C[1] + u * F.U[1] + v * F.V[1]);
    assert.ok(near(Math.max(...ys), 0), `${cc},${lm}: top edge ${Math.max(...ys)}`);
    assert.ok(F.drop > 0 && F.tilted);
  }
  // 45 degrees head to foot on a 43 cm plate: its centre 15.2 cm down
  assert.ok(near(detectorFrame(45, 0, 43, 43).drop, 21.5 * Math.SQRT1_2));
});
