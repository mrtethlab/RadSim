// The blood drawn back into the flush (src/core/ivBlood.js): a fluid simulation, held to the physics it claims.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createBarrel } from '../src/core/ivBlood.js';

const area = (B) => B.L * B.H, each = (B, f) => { for (const x of B.c) f(x); };
// the plunger moved to L cm from the tip over some seconds, 60 frames each
const move = (B, secs, L, o = {}) => { const n = Math.round(secs * 60), a = B.L; for (let i = 1; i <= n; i++) B.step(1 / 60, a + (L - a) * i / n, o); return B; };
const sum = (B, pick) => { let s = 0; for (let i = 0; i < B.nx; i++) for (let j = 0; j < B.ny; j++) if (pick(i, j)) s += B.c[i * B.ny + j]; return s; };

test('the blood in the barrel is what the plunger drew in, to rounding, and it never leaves 0..1', () => {
  const B = createBarrel(); move(B, 1.5, 4.6);
  assert.ok(Math.abs(B.blood() - (4.6 - 2.75) * B.H) < 1e-9, `${B.blood()} cm² drawn in`);
  each(B, (x) => assert.ok(x >= -1e-9 && x <= 1 + 1e-9, `c = ${x}`));
  const was = B.blood(); move(B, 4, B.L); assert.ok(Math.abs(B.blood() - was) < 1e-9, 'held still, none is lost');
  assert.ok(B.divergence() < 1e-9, `the liquid is neither made nor lost: ${B.divergence()}`);
});

test('saline drawn into saline stays saline, and a barrel of blood stays blood, as the plunger moves', () => {
  const S = move(createBarrel(), 1, 4.5, { inlet: 0 }); each(S, (x) => assert.equal(x, 0));
  const B = createBarrel(); B.c.fill(1); move(B, 0.8, 4.2); move(B, 0.8, 1.5); each(B, (x) => assert.ok(Math.abs(x - 1) < 1e-9, `c = ${x}`));
});

test('it comes in as a jet from the tip: narrow, well ahead of where the drawn volume alone would reach', () => {
  const B = createBarrel({ sink: 0 }), drawn = 0.35; move(B, 0.4, 2.75 + drawn);
  let far = 0; for (let i = 0; i < B.nx; i++) for (let j = 0; j < B.ny; j++) if (B.c[i * B.ny + j] > 0.5) far = Math.max(far, (i + 1) * B.L / B.nx);
  assert.ok(far > 2 * drawn, `the front is ${far.toFixed(2)} cm in, ${drawn} cm drawn`);
  const mid = sum(B, (i, j) => Math.abs(j + 0.5 - B.ny / 2) < B.ny / 4), all = sum(B, () => true); assert.ok(mid / all > 0.75, `${(mid / all).toFixed(2)} of it along the middle`);
  assert.ok(sum(B, (i) => i > B.nx * 0.8) < 1e-3, 'none at the plunger yet');
});

test('left alone the blood sinks to the lower side, whichever that is, and evens out', () => {
  const down = move(move(createBarrel(), 1, 4), 4, 4), up = move(move(createBarrel(), 1, 4, { g: [0, 1] }), 4, 4, { g: [0, 1] });
  assert.ok(down.mean()[1] < 0.42 * down.H, `down: ${down.mean()[1].toFixed(2)}`); assert.ok(up.mean()[1] > 0.58 * up.H, `up: ${up.mean()[1].toFixed(2)}`);
  const spread = (B) => { const m = B.blood() / area(B); let s = 0; each(B, (x) => { s += (x - m) ** 2; }); return Math.sqrt(s / B.c.length); };
  const B = move(createBarrel({ sink: 0 }), 1, 4), was = spread(B); move(B, 8, 4); assert.ok(spread(B) < 0.6 * was, `${spread(B).toFixed(3)} from ${was.toFixed(3)}`);
});

test('pushed, it goes back out of the tip: less of it left, and none made', () => {
  const B = move(createBarrel(), 1.2, 4.6), was = B.blood(), inn = B.inMl; move(B, 1.5, 2.2); assert.ok(B.blood() < was * 0.7, `${B.blood()} of ${was}`);
  assert.ok(Math.abs(B.blood() - B.inMl) < 1e-9 && B.inMl < inn); move(B, 1.5, 0.05); assert.ok(B.blood() < 0.1 * was);
  assert.ok(Math.abs(B.blood() - B.inMl) < 1e-9); each(B, (x) => assert.ok(x >= -1e-9 && x <= 1 + 1e-9));
});

test('a frame of it is quick, however fast the plunger is pulled', () => {
  const B = createBarrel(), t = performance.now(); move(B, 0.25, 5.5); move(B, 0.25, 0.2); move(B, 0.5, 4);
  assert.ok((performance.now() - t) / 60 < 14, `${((performance.now() - t) / 60).toFixed(1)} ms a frame`);
});
