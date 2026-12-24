// The CT film's contrast, heart and two-energy chapters: the arithmetic behind the pictures says what
// their captions say, and every chapter's steps can be drawn.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { aorta, peak, above, reaches, fluidAt, DEAD_ML } from '../src/anim/films/ct/bolus.js';
import { TILE, SCAN_N, squeeze, coronary, speed, travel, restful, timeOf, pctOf, heartAt, scanHeart, endSystole } from '../src/anim/films/ct/heart.js';
import { iodineAt, monoGrey, light } from '../src/anim/films/ct/dsct.js';
import { beam, meanOf, shared, stops } from '../src/anim/films/ct/beams.js';
import { arrival, signal, THRESHOLD } from '../src/anim/films/ct/direct.js';
import { hit, shareOut } from '../src/anim/films/xray/direct.js';
import { ORDER } from '../src/anim/films/xray/order.js';
import { rng } from '../src/anim/pixel.js';

test('a bolus: a faster one peaks higher and sooner, a larger one higher, later and for longer', () => {
  const slow = peak({ ml: 100, rate: 3 }), fast = peak({ ml: 100, rate: 5 }), little = peak({ ml: 60, rate: 4 }), much = peak({ ml: 120, rate: 4 });
  assert.ok(fast.hu > slow.hu * 1.2 && fast.t < slow.t - 5);
  assert.ok(much.hu > little.hu && much.t > little.t + 5);
  const len = (q) => { const [a, b] = above(200, q); return b - a; };
  assert.ok(len({ ml: 120, rate: 4 }) > 2 * len({ ml: 60, rate: 4 }));
  const usual = peak({ ml: 100, rate: 4 }); assert.ok(usual.hu > 250 && usual.hu < 350 && usual.t > 25 && usual.t < 40, JSON.stringify(usual));
  assert.equal(aorta(5, {}), 0);
  const trial = peak({ ml: 20, rate: 4 }); assert.ok(trial.hu > 80 && trial.t < usual.t);            // a test bolus: small, and before the main one's peak
});

test('saline behind the contrast: without it the last of it stays in the arm', () => {
  assert.equal(reaches({ ml: 100, saline: 0 }), 100 - DEAD_ML); assert.equal(reaches({ ml: 100, saline: 40 }), 100);
  assert.ok(peak({ ml: 100, rate: 4, saline: 0 }).hu < peak({ ml: 100, rate: 4 }).hu);
  const only = [['saline', 60], ['contrast', 100]], both = [...only, ['saline', 40]];
  assert.equal(fluidAt(5, only), 'contrast'); assert.equal(fluidAt(5, both), 'saline'); assert.equal(fluidAt(DEAD_ML, both), 'saline'); assert.equal(fluidAt(45, both), 'contrast'); assert.equal(fluidAt(300, both), 'blood');
});

test('the beat: the artery rests at about 75%, and briefly at the end of the squeeze', () => {
  assert.ok(travel('RCA', timeOf(75)) < 0.2); assert.ok(travel('RCA', timeOf(40)) < 2); assert.ok(travel('RCA', timeOf(20)) > 5); assert.ok(travel('RCA', timeOf(55)) > 5);
  assert.ok(Math.abs(pctOf(timeOf(63, 80), 80) - 63) < 1e-9);
  const [a, b] = [coronary('RCA', 0), coronary('RCA', 1)]; assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) > 10);       // "a centimetre or more"
  assert.ok(speed('RCA', timeOf(75)) < 2 && speed('RCA', timeOf(20)) > 40);
  for (const hr of [50, 60, 75, 90]) assert.ok(Math.abs(squeeze(0, hr) - squeeze(60 / hr - 1e-6, hr)) < 0.01, `${hr}: the beats join`);
});

test('a fast heart loses its rest, not its work', () => {
  const rest = (hr) => Math.max(0, ...restful(hr).filter(([a]) => pctOf(a, hr) > 58).map(([a, b]) => b - a));
  assert.ok(rest(60) > 0.1 && rest(60) > rest(70) && rest(90) === 0, `${rest(60)} ${rest(70)} ${rest(90)}`);
  assert.ok(endSystole(60) - endSystole(90) < 0.4 * (1 - 60 / 90));
  assert.ok(travel('RCA', timeOf(54, 90), 90) < travel('RCA', timeOf(75, 90), 90) / 2);
});

test('the simulated scan: a dot in the rest, a smear in motion', () => {
  const v = new Float32Array(TILE.w * TILE.h).fill(0.1), k = SCAN_N / TILE.w;
  const top = (p) => { const im = scanHeart(v, p, { NA: 90 }), [x, y] = coronary('RCA', squeeze(timeOf(p))); let m = 0; for (let j = -8; j <= 8; j++) for (let i = -8; i <= 8; i++) m = Math.max(m, im[Math.round(y * k + j) * SCAN_N + Math.round(x * k + i)]); return m; };
  const rest = top(75), moving = top(55); assert.ok(rest > 0.7, `${rest}`); assert.ok(moving < rest * 0.75, `${moving} / ${rest}`);
  const still = heartAt(v, 0), [x, y] = coronary('RCA', 0); assert.ok(still[Math.floor(y) * TILE.w + Math.floor(x)] > 0.9);
});

test('two energies: iodine blazes at 40 keV, is unchanged at 65 and fades above; its light is gone in time', () => {
  assert.ok(iodineAt(40) > 2 && Math.abs(iodineAt(65) - 1) < 1e-9 && iodineAt(120) < 0.4);
  assert.ok(monoGrey(0.4, 0.5, 40) > monoGrey(0.4, 0.5, 70)); assert.equal(monoGrey(0.4, 0, 40), monoGrey(0.4, 0, 130));
  assert.ok(light(4 - 1e-6, 0.03) < 0.001 && light(4 - 1e-6, 0.34) > 0.3);
});

test('dual-spectral CT: tin parts the two beams, gold and tin differ, and the layers sort by energy', () => {
  const low = beam(80), high = beam(140), tin = beam(140, { tin: 0.05 });
  assert.ok(meanOf(high) > meanOf(low) + 15 && meanOf(tin) > meanOf(high) + 15); assert.ok(shared(low, tin) < shared(low, high) / 2);
  assert.ok(meanOf(beam(120, { tin: 0.06 })) > meanOf(beam(120, { gold: 0.005 })) + 12);
  assert.ok(stops(45, 0) > 0.75 && stops(100, 0) < 0.25 && stops(100, 1) > 0.5);
});

test('counting photons: every pulse clears the threshold, by its energy, and the noise never does', () => {
  let top = 0; for (let T = 0; T < 40; T += 0.003) top = Math.max(top, signal([], T)); assert.ok(top < THRESHOLD * 0.7, `noise ${top}`);
  for (let k = 0; k < 60; k++) { const p = arrival(rng, k), v = signal([p], p.lands); assert.ok(p.lands > p.stop && p.stop > p.at && v > THRESHOLD && Math.abs(v - p.E) < 10, `${k}: ${p.E} read ${v}`); }
});

test('x-ray: a direct element keeps its signal in one pixel, an indirect one loses a little to each side; selenium stops fewer', () => {
  assert.deepEqual(shareOut('se', 2, 6), [[2, 1]]);
  const s = shareOut('csi', 2, 6); assert.deepEqual(s.map(([i]) => i), [1, 2, 3]); assert.ok(Math.abs(s.reduce((a, [, v]) => a + v, 0) - 1) < 1e-9 && s[1][1] > 0.6);
  assert.equal(shareOut('csi', 0, 6).length, 2);
  let a = 0, b = 0; for (let k = 0; k < 300; k++) { const h = hit(rng, k); a += h.csi; b += h.se; } assert.ok(a > b * 1.2);
  const det = ORDER.find(([t]) => t === 'The detector')[1]; assert.equal(det.indexOf('Indirect and direct'), det.indexOf('Light, then charge') + 1);
  for (const f of ['detector', 'direct']) assert.ok(!/photon.count/i.test(readFileSync(new URL(`../src/anim/films/xray/${f}.js`, import.meta.url), 'utf8')), f);
});

/* Every caption of the new chapters: short, plain, and following on from the one before. */
test('the new chapters\' captions are short and follow one another', () => {
  for (const f of ['contrast', 'cardiac', 'dsct']) {
    const src = readFileSync(new URL(`../src/anim/films/ct/${f}.js`, import.meta.url), 'utf8').replace(/\r/g, '');
    const steps = src.slice(src.indexOf('const steps = [')).split(/\n\s+title: /).slice(1); assert.ok(steps.length >= 6);
    for (const s of steps) {
      const dur = +s.match(/dur: ([\d.]+)/)[1]; let last = 0;
      for (const m of s.matchAll(/\{ from: ([\d.]+), to: ([\d.]+), text: (['`])(.*?[^\\])\3/g)) {
        const [, a, b, , t] = m, n = t.replace(/<[^>]+>/g, '').split(/\s+/).length;
        assert.ok(+a >= last && +b <= dur && +b > +a, `${f}: ${t}`); assert.ok(n <= 45 && n / (b - a) <= 5.2, `${f}: ${n} words in ${(b - a).toFixed(1)} s: ${t}`); last = +b;
      }
      assert.ok(dur - last < 0.6, `${f}: ${s.slice(0, 40)} ends without a caption`);
    }
  }
});
