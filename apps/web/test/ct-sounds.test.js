// The CT room's sounds are made in the browser; what can be checked here is what they are made from.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { noiseLoop, GANTRY, SCAN_SOUND, WARBLE, warble } from '../src/audio/ctSounds.js';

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

test('the Cannon warbles at 2.2 to 2.3 kHz, ten times a second, and loops without a seam', () => {
  const sr = 44100, x = warble(sr), n = x.length, step = WARBLE.every * sr; assert.ok(Math.abs(n / sr - WARBLE.every * WARBLE.pulses) < 1e-4);
  const loud = (a, b) => { let s = 0; for (let i = Math.round(a); i < Math.round(b); i++) s += x[((i % n) + n) % n] ** 2; return Math.sqrt(s / (b - a)); }, tops = [];
  for (let p = 0; p < WARBLE.pulses; p++) { const m = (p + 0.5) * step, w = 0.004 * sr, top = loud(m - w, m + w); tops.push(top); for (const ms of [-45, -17, 17, 48]) assert.ok(loud(m + ms * sr / 1000 - w, m + ms * sr / 1000 + w) < top * 0.6, `pulse ${p} stands out at ${ms} ms`); }
  assert.ok(Math.max(...tops) / Math.min(...tops) > 1.04 && Math.max(...tops) / Math.min(...tops) < 1.4, 'no two pulses quite alike');
  let up = 0; for (let i = 0; i < n; i++) if (x[i] < 0 && x[(i + 1) % n] >= 0) up++; const hz = up / (n / sr); assert.ok(hz > 2200 && hz < 2320, `${hz} Hz`);
  let most = 0; for (let i = 0; i < n - 1; i++) most = Math.max(most, Math.abs(x[i + 1] - x[i])); assert.ok(Math.abs(x[0] - x[n - 1]) <= most); assert.ok(x.every((v) => Math.abs(v) < 0.6));
});

test('each CT system has a scan sound, it is on the list to pick from, and the player knows it', () => {
  const page = readFileSync(new URL('../index.html', import.meta.url), 'utf8'), player = readFileSync(new URL('../src/audio/sound.js', import.meta.url), 'utf8');
  const systems = [...page.matchAll(/data-vendor="(\w+)"/g)].map((m) => m[1]); assert.ok(systems.length >= 2);
  for (const v of systems) { assert.ok(SCAN_SOUND[v], v); assert.ok(page.includes(`data-snd="${SCAN_SOUND[v]}"`), v); assert.ok(player.includes(`'${SCAN_SOUND[v]}'`), v); }
  assert.equal(new Set(systems.map((v) => SCAN_SOUND[v])).size, systems.length);
});
