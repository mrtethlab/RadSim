// The CT room's sounds are made in the browser; what can be checked here is what they are made from.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { noiseLoop, GANTRY } from '../src/audio/ctSounds.js';

test('the noise loops without a seam and always comes out at the same level', () => {
  for (const colour of [0, 1, 2]) {
    const n = 44100, x = noiseLoop(n, colour), step = (i) => Math.abs(x[(i + 1) % n] - x[i]);
    assert.ok(Math.abs(Math.sqrt(x.reduce((s, v) => s + v * v, 0) / n) - 0.25) < 0.02, `colour ${colour}`);
    let most = 0; for (let i = 0; i < n - 1; i++) most = Math.max(most, step(i)); assert.ok(step(n - 1) <= most, `a click where colour ${colour} joins`);
  }
});

test('the gantry is louder and higher the faster it turns', () => {
  for (const k of ['air', 'rumble', 'hum', 'whine', 'brush']) { let was = -1; for (const v of [0, 0.5, 1, 2]) { const a = GANTRY[k](v); assert.ok(a >= was, k); was = a; } assert.equal(GANTRY[k](0), 0, `${k} is silent at rest`); }
  for (const k of ['airHz', 'rumbleHz', 'humHz', 'whineHz']) assert.ok(GANTRY[k](2) > GANTRY[k](1), k);
});
