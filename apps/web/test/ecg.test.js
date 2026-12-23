// The ECG for a gated CT scan: which pad goes where, what the impedance check says, when the scanner
// gets a wave, and the picture a bolus-tracked scan leaves behind.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as E from '../src/core/ecg.js';
import { trackAxes } from '../src/ctTrackShot.js';

const src = (f) => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
const good = () => 0.9;                                  // a pad that sticks
const worn = (rnd = good) => { const e = E.makeEcg(); e.on = e.linked = true; for (const q of E.LEADS) E.setPad(e, q.id, q.x, q.y, rnd); return e; };
const is = (e) => E.measure(e).map((q) => q.is).join();

test('white and black at the shoulders, green and red low, white and green on the right', () => {
  const at = Object.fromEntries(E.LEADS.map((q) => [q.color, q]));
  assert.deepEqual(E.LEADS.map((q) => `${q.color} ${q.id}`), ['White RA', 'Black LA', 'Green RL', 'Red LL']);
  assert.ok(at.White.x < 0 && at.Green.x < 0 && at.Black.x > 0 && at.Red.x > 0, 'x is toward the left of the patient');
  assert.ok(at.White.y < 100 && at.Black.y < 100 && at.Green.y > 200 && at.Red.y > 200);
  for (const q of E.LEADS) { assert.ok(E.onTrunk(q.x, q.y), q.id); assert.equal(E.siteAt(q.x, q.y), q.id); }
});

test('the scanner has a wave only with the monitor on, connected, and the check passed', () => {
  const e = worn(); assert.ok(!E.ready(e), 'not before the check'); E.check(e); assert.ok(E.ready(e));
  e.linked = false; assert.ok(!E.ready(e), 'no cable'); e.linked = true; e.on = false; assert.ok(!E.ready(e), 'off');
  assert.equal(E.check(e), null, 'nothing to measure with the monitor off');
});

test('a pad moved, replaced or taken off voids the check', () => {
  for (const f of [(e) => E.setPad(e, 'RA', -90, 45, good), (e) => E.takePad(e, 'LL'), (e) => E.freshPad(e, 'RL', good), E.clearPads]) { const e = worn(); E.check(e); assert.ok(E.passed(e)); f(e); assert.ok(!E.passed(e)); }
  // two bad pads: a new one for the first leaves the second still reading HIGH, with its own New pad key
  const e = worn(() => 0.1); E.check(e); E.freshPad(e, 'RA', good); assert.deepEqual(e.z.map((q) => `${q.id} ${q.is}`), ['LA high', 'RL high', 'LL high']);
});

test('the trace is written left to right over the last one', () => {
  const sec = 4, t = 10 * sec + 1, p = E.penAt(t, sec); assert.ok(Math.abs(p - 0.25) < 1e-9); assert.ok(E.penAt(t + 0.1, sec) > p, 'the pen goes right');
  assert.ok(Math.abs(E.sweepTime(p, t, sec) - t) < 1e-9, 'now is at the pen');
  for (const f of [0, 0.1, 0.2]) assert.ok(Math.abs(E.sweepTime(f, t, sec) - E.sweepTime(f, t + 0.1, sec)) < 1e-9, 'what is written stays where it is');
  assert.equal(E.sweepTime(p + E.GAP / 2, t, sec), null, 'wiped ahead of the pen');
  assert.ok(Math.abs(E.sweepTime(0.9, t, sec) - (t - 0.35 * sec)) < 1e-9, 'beyond it, the sweep before');
});

test('the check names a missing pad, a swapped pair, a stray pad and poor contact', () => {
  const e = worn(); E.takePad(e, 'LA'); assert.equal(is(e), 'ok,off,ok,ok');
  const s = worn(), [ra, la] = [s.pads.RA, s.pads.LA]; s.pads.RA = la; s.pads.LA = ra; assert.equal(is(s), 'swap,swap,ok,ok');
  const m = worn(); E.setPad(m, 'LL', 0, 160, good); assert.equal(is(m), 'ok,ok,ok,site');
  const d = worn(() => 0.1); assert.equal(is(d), 'high,high,high,high'); assert.ok(E.measure(d).every((q) => q.kohm > E.LIMIT)); assert.ok(E.noise(d) > 0);
  for (const q of E.LEADS) E.freshPad(d, q.id, () => 0.1); assert.equal(is(d), 'ok,ok,ok,ok'); assert.equal(E.noise(d), 0);
  assert.equal(E.setPad(d, 'RA', -300, 40, good), false); assert.equal(is(d), 'off,ok,ok,ok', 'off the body is off');
});

test('lead II stands up, and turns over with white and red changed', () => {
  const e = worn(); assert.ok(Math.abs(E.gain(e) - 1) < 1e-9); const [a, b] = [e.pads.RA, e.pads.LL]; e.pads.RA = b; e.pads.LL = a; assert.ok(E.gain(e) < -0.9);
  E.takePad(e, 'RL'); assert.equal(E.gain(e), null, 'no reference, no wave');
  let top = 0; for (let p = 0; p < 1; p += 0.001) if (E.wave(p) > E.wave(top)) top = p; assert.ok(Math.abs(top - E.R_AT) < 0.002);
});

test('the beats come at the heart rate', () => {
  const n = E.beats(7 * 2 * Math.PI * 10, 72) - E.beats(0, 72); assert.ok(Math.abs(n - 72 * 7 * 2 * Math.PI * 10 / 60) < 1e-6);
  for (let t = 0; t < 60; t += 0.5) assert.ok(Math.abs((E.beats(t + 0.01, 72) - E.beats(t, 72)) / 0.01 * 60 - E.rateAt(t, 72)) < 0.05);
});

test('the graph of a tracked scan holds every sample, the threshold and the trigger', () => {
  for (const [pts, thr, fired] of [[[[0, 40], [6, 60], [8, 160]], [110], 8], [[[0, -700], [30, -690]], [100], 41], [[[2, 900]], [], null]]) {
    const a = trackAxes({ curves: [{ pts }], thr, fired }); for (const [t, v] of pts) assert.ok(t <= a.t && v >= a.lo && v < a.hi, `${t}, ${v}`);
    for (const v of thr) assert.ok(v > a.lo && v < a.hi); assert.ok(a.t >= (fired ?? 0)); assert.ok((a.hi - a.lo) / a.dv <= 11 && a.t / a.dt <= 9.5, 'not too many lines');
  }
});

test('all three interfaces keep the picture, and none saves its screen by itself', () => {
  for (const f of ['ct.js', 'ctConsolePrep.js', 'ctConsole2.js']) assert.match(src(f), /trackShot\(\{/, f);
  for (const f of ['ctConsole.js', 'ctConsoleMonitor.js', 'ctConsoleScreens.js']) assert.doesNotMatch(src(f), /'shot'|Screen Save/, f);
});

test('the pads come off with the patient on both consoles', () => { for (const f of ['ctConsole.js', 'ctConsole2.js']) assert.match(src(f), /b\.newExam\(\); mute = false; b\.ecg\.clear\(\)/, f); });
