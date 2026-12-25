import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeCaster, makeField, liftToClear, withFloor } from '../src/core/skinField.js';

/* A limb for the tests: a tube of radius R along z, bent a little, closed at both ends, meshed as finely as the scans. */
const R = 4, LEN = 30, bend = (z) => 0.01 * (z - 15) ** 2;
function limb(nu = 96, nv = 120) {
  const p = [], n = [], T = [], at = (i, j) => [R * Math.cos(2 * Math.PI * i / nu) + bend(LEN * j / nv), R * Math.sin(2 * Math.PI * i / nu), LEN * j / nv];
  const tri = (a, b, c) => T.push(...a, ...b, ...c);
  for (let j = 0; j <= nv; j++) for (let i = 0; i < nu; i++) {
    const t = 2 * Math.PI * i / nu, s = 0.02 * (LEN * j / nv - 15), c = Math.cos(t), m = Math.hypot(1, s * c);
    p.push(...at(i, j)); n.push(c / m, Math.sin(t) / m, -s * c / m);
    if (j < nv) { tri(at(i, j), at(i + 1, j), at(i + 1, j + 1)); tri(at(i, j), at(i + 1, j + 1), at(i, j + 1)); }
  }
  for (const j of [0, nv]) for (let i = 0; i < nu; i++) tri([bend(LEN * j / nv), 0, LEN * j / nv], at(i, j), at(i + 1, j));
  // (the ends' own vertices, facing out)
  for (const [j, s] of [[0, -1], [nv, 1]]) for (let r = 0; r <= R; r += 0.25) for (let t = 0; t < 6.28; t += 0.25 / Math.max(0.25, r)) { p.push(bend(LEN * j / nv) + r * Math.cos(t), r * Math.sin(t), LEN * j / nv); n.push(0, 0, s); }
  return { p: Float32Array.from(p), n: Float32Array.from(n), T: Float32Array.from(T) };
}
const L = limb(), field = makeField(L.p, L.n, { h: 0.4, band: 2 }), caster = makeCaster(L.T);

test('a ray from inside finds the skin; from outside it finds nothing', () => {
  for (const z of [4, 15, 22.3]) for (const t of [0.3, 1.9, 4]) {
    const q = caster.skinPoint([bend(z), 0, z], [Math.cos(t), Math.sin(t), 0]);
    assert.ok(Math.abs(Math.hypot(q[0] - bend(z), q[1]) - R) < 0.02, `${Math.hypot(q[0] - bend(z), q[1])}`);
  }
  assert.deepEqual(caster.skinPoint([20, 0, 15], [0, 1, 0]), [20, 0, 15]);
});

test('the distance from the skin, inside and out, is good to a few tenths of a millimetre near it', () => {
  let worst = 0;
  for (const z of [6, 12.2, 15, 20.7, 24]) for (let t = 0; t < 6.2; t += 0.37) for (const d of [-0.6, -0.1, 0, 0.05, 0.3, 0.8]) {
    const n = 1 / Math.hypot(1, 0.02 * (z - 15) * Math.cos(t));                    // (the wall leans: the distance square to it is less)
    const v = field.dist([bend(z) + (R + d) * Math.cos(t), (R + d) * Math.sin(t), z]); worst = Math.max(worst, Math.abs(v - d * n));
  }
  assert.ok(worst < 0.03, `worst ${worst.toFixed(3)} cm`);
  assert.equal(field.dist([bend(15), 0, 15]) <= -1.9, true, 'the middle is deep inside');
  assert.equal(field.dist([200, 0, 15]), 2); assert.equal(field.dist([bend(15), R + 1.95, 15]) > 1.5, true);
});

test('what is pushed out is clear of the skin, and what is already clear is not moved', () => {
  for (const d of [-1.2, -0.3, 0.1]) { const q = field.push([bend(12) + (R + d) * 0.6, (R + d) * 0.8, 12], 0.5); assert.ok(Math.abs(field.dist(q) - 0.5) < 0.01); }
  const far = [bend(12) + R + 0.9, 0, 12]; assert.deepEqual(field.push(far, 0.5), far);
  const s = field.settle([bend(12) + R + 0.9, 0, 12], 0.12); assert.ok(Math.abs(Math.hypot(s[0] - bend(s[2]), s[1]) - R - 0.12) < 0.03);
});

test('a syringe lying along the limb is tilted just clear of it, and no farther', () => {
  const at = [bend(12) + R + 0.3, 0, 12], balls = [[0.5, 0.45], [3, 0.8], [6.9, 1.25], [10, 0.6]];
  const t = liftToClear(field, at, [0, 0, 1], [1, 0, 0], balls), low = (k) => Math.min(...balls.map(([l, r]) => field.dist([at[0] + Math.sin(k) * l, 0, at[2] + Math.cos(k) * l]) - r));
  assert.ok(t > 0.02 && t < 0.5, `tilt ${t}`); assert.ok(low(t) >= 0.015, `clear by ${low(t)}`); assert.ok(low(t - 0.03) < 0.02, 'no more than it needs');
  assert.equal(liftToClear(field, [bend(12) + R + 1.9, 0, 12], [0, 0, 1], [1, 0, 0], [[0, 0.2]]), 0);
});
test('with the board under it: what goes below the board comes up onto it, and the skin still counts above', () => {
  const f = withFloor(field, -3), side = [9, -5, 15];
  const up = f.push(side, 0.2); assert.ok(Math.abs(up[1] + 2.8) < 0.01 && Math.abs(up[0] - 9) < 0.01, up.join());
  const q = f.push([0, 3.5, 15], 0.1); assert.ok(field.dist(q) > 0.08 && q[1] > -3);
  const d = f.settle([9, 4, 15], 0.1); assert.ok(f.dist(d) > 0.08 && f.dist(d) < 0.12);
  assert.deepEqual(f.push([9, 0, 15], 0.1), [9, 0, 15]);
});

/* The grid a ray walks through leaves out only triangles it cannot meet: every crossing found by trying them all. */
test('a ray finds every crossing that testing each triangle finds', () => {
  const T = L.T, near = (o, d, len) => {
    const out = [];
    for (let q = 0; q < T.length; q += 9) {
      const s = (a, b) => [0, 1, 2].map((k) => T[q + a + k] - T[q + b + k]), x = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
      const e1 = s(3, 0), e2 = s(6, 0), p = x(d, e2), det = dot(e1, p); if (Math.abs(det) < 1e-9) continue;
      const r = [0, 1, 2].map((k) => o[k] - T[q + k]), u = dot(r, p) / det, w = x(r, e1), v = dot(d, w) / det, t = dot(e2, w) / det;
      if (u >= 0 && u <= 1 && v >= 0 && u + v <= 1 && t > 1e-4 && t < len) out.push(t);
    }
    return out.sort((a, b) => a - b).filter((t, i, a) => !i || t - a[i - 1] > 1e-4);
  };
  let sd = 5, found = 0; const r = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]; for (let i = 0; i < T.length; i++) { lo[i % 3] = Math.min(lo[i % 3], T[i]); hi[i % 3] = Math.max(hi[i % 3], T[i]); }
  for (let k = 0; k < 400; k++) {
    // (from inside, from outside, and straight along an axis)
    const o = lo.map((v, i) => v - 3 + r() * (hi[i] - v + 6)), d = k % 4 ? [r() - 0.5, r() - 0.5, r() - 0.5] : [[0, -1, 0], [1, 0, 0], [0, 0, 1]][(k / 4) % 3], m = Math.hypot(...d), n = d.map((v) => v / m), len = k % 3 ? 30 : 5;
    const a = near(o, n, len), b = caster.hits(o, n, len); found += a.length;
    assert.equal(b.length, a.length, `from ${o.map((v) => v.toFixed(2))} along ${n.map((v) => v.toFixed(2))}`); a.forEach((t, i) => assert.ok(Math.abs(t - b[i]) < 1e-5, `${t} against ${b[i]}`));
  }
  assert.ok(found > 150, `${found} crossings`);
});
