// The animations' shared 2D layer: where captions go and how long they stay, sprites and tissue maps
// drawn finer than their data, round fields cut round, and the baked pictures the films name.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { boxOf, overlap, apart, alike, homeOf, findSpot, filled, planCaption, runCaptions, clearCaptions } from '../src/anim/captions.js';
import { smoothPixels, INK } from '../src/anim/pixel.js';
import { roundOf, layout } from '../src/anim/kit/picture.js';
import { arrange } from '../src/anim/films/xray/order.js';
import { RATE, average, stopMas } from '../src/anim/films/xray/aec.js';
import { gridStop } from '../src/anim/films/xray/grid.js';
import { tissueAt, tissueSmooth } from '../src/anim/films/surg/geom.js';

const W = 1280, H = 600, sizes = [{ w: 420, h: 66 }, { w: 330, h: 88 }, { w: 260, h: 110 }];
const spot = (o) => { const s = findSpot({ W, H, sizes, ...o }); return { ...s, box: boxOf(s.x, s.y, sizes[s.i].w, sizes[s.i].h) }; };

test('a caption goes just under its picture, touching neither it nor the one beside it', () => {
  const A = boxOf(200, 60, 400, 400), B = boxOf(660, 60, 400, 400);
  for (const home of [A, B]) {
    const s = spot({ home, avoid: [{ ...A, w: 1 }, { ...B, w: 1 }] });
    assert.equal(overlap(s.box, A) + overlap(s.box, B), 0);
    assert.ok(s.box.t >= home.b && s.box.t - home.b <= 24, `under it: ${s.box.t} from ${home.b}`);
    assert.ok(Math.abs((s.box.l + s.box.r) / 2 - (home.l + home.r) / 2) < 40, 'and in line with it');
  }
});

test('with no room under it a caption goes beside, still close and clear of the captions already up', () => {
  const A = boxOf(440, 20, 400, 570), taken = [spot({ home: A, avoid: [{ ...A, w: 1 }] }).box];     // one is up already, in the best place
  const s = spot({ home: A, avoid: [{ ...A, w: 1 }], taken });
  assert.equal(overlap(s.box, A), 0); assert.equal(overlap(s.box, taken[0]), 0);
  assert.ok(apart(s.box, A) <= 30, `${apart(s.box, A)} px away`);
});

test('what is pointed at belongs to the picture round it; a box of its own is its own subject', () => {
  const A = boxOf(100, 100, 300, 300), B = boxOf(500, 100, 300, 300);
  assert.equal(homeOf(boxOf(560, 200, 40, 40), [A, B], W, H), B);
  assert.equal(homeOf(boxOf(900, 200, 40, 40), [A, B], W, H), null);
  assert.ok(alike(A, A) === 1 && alike(A, B) === 0);
  // small drawing is weighed: two filled cells of a 4 x 4 grid of 10 px cells
  const f = filled(Uint8Array.from([0, 1, 1, 0, ...Array(12).fill(0)]), 4, 4, 10, 10);
  assert.equal(f(boxOf(0, 0, 40, 40)), 200); assert.equal(f(boxOf(0, 10, 40, 30)), 0);
});

// a stage without a browser: a caption's box from its longest line and its width
function stage() {
  const els = [];
  globalThis.document = { createElement: () => {
    const c = new Set(), e = { style: {}, innerHTML: '', classList: { add: (k) => c.add(k), remove: (k) => c.delete(k), contains: (k) => c.has(k) }, up: true,
      remove() { e.up = false; }, get offsetWidth() { return Math.min(parseFloat(e.style.maxWidth) || 420, 28 + e.innerHTML.length * 7); }, get offsetHeight() { return 22 + 22 * Math.ceil(e.innerHTML.length * 7 / (e.offsetWidth - 27)); } };
    els.push(e); return e;
  } };
  const px = { W: 320, H: 150, shown: [], said: [], inkW: Math.ceil(320 / INK), ink: new Uint8Array(Math.ceil(320 / INK) * Math.ceil(150 / INK)), line() {}, circle() {} };
  const p = { dom: { stage: { clientWidth: 1280, clientHeight: 600, append() {} } }, px, keep: [], marks: [], caps: new Map() };
  return { p, els, up: () => els.filter((e) => e.up && e.classList.contains('show')) };
}
const box = (e) => boxOf(parseFloat(e.style.left), parseFloat(e.style.top), e.offsetWidth, e.offsetHeight);

test('the first picture\'s words stay under it while the second\'s come up under its own; the step\'s end clears both', () => {
  const { p, up } = stage(), one = [40, 12, 100, 100], two = [180, 12, 100, 100], px4 = (b) => boxOf(...b.map((v) => v * 4));
  const st = { view: 'pixel', dur: 12, caption: [{ from: 0.5, to: 5, text: 'T1: fat bright, fluid dark' }, { from: 5, to: 12, text: 'T2: fluid bright, and most disease' }] };
  const run = (a, b) => { for (let t = a; t < b; t += 0.05) { p.keep = t < 5 ? [one] : [one, two]; runCaptions(p, st, t); } };
  run(0, 5); assert.equal(up().length, 1);
  const was = box(up()[0]);
  run(5, 11.9);
  assert.equal(up().length, 2, 'both are up');
  const [a, b] = up().map(box);
  assert.ok(apart(a, was) < 1 && a.t >= px4(one).b && a.t - px4(one).b < 30, 'the first where it was, under the first picture');
  assert.ok(b.t >= px4(two).b && b.t - px4(two).b < 30 && Math.abs((b.l + b.r) / 2 - (px4(two).l + px4(two).r) / 2) < 60, 'the second under the second');
  assert.equal(overlap(a, b), 0);
  assert.ok(up()[0].classList.contains('past') && !up()[1].classList.contains('past'));
  clearCaptions(p); assert.equal(up().length, 0);
});

test('words go when the picture they are about goes, and when they are told to', () => {
  for (const [keepB, keep, want] of [[true, true, 2], [false, true, 1], [true, false, 1]]) {
    const { p, up } = stage(), one = [40, 12, 100, 100], two = [180, 12, 100, 100];
    const st = { view: 'pixel', dur: 9, caption: [{ from: 0, to: 4, text: 'about the first', keep }, { from: 4, to: 9, text: 'about the second' }] };
    for (let t = 0; t < 8; t += 0.05) { p.keep = t < 4 ? [one] : keepB ? [one, two] : [two]; runCaptions(p, st, t); }
    assert.equal([...p.caps.values()].length, want, `picture ${keepB ? 'stays' : 'goes'}, keep ${keep}`); assert.ok(up().length <= want);
  }
});

test('a caption looks ahead: it goes where what it names will be, and stays there while it is read', () => {
  // two pictures; what the words are about is marked, on the second, only 2 s after they come up; then a third picture slides in over the obvious spot
  const one = [20, 12, 80, 80], two = [110, 12, 80, 80], late = [110, 100, 80, 20], from = 1, run = (ahead) => {
    const { p, up } = stage(), st = { view: 'pixel', dur: 9, caption: [{ from, to: 8, text: 'the bright spot in the second one' }] }, seen = [];
    const at = (t) => { p.keep = [one, two, ...(t > 5 ? [late] : [])]; p.marks = t > 3 ? [[140, 40, 12, 12]] : []; };
    let last = 0;
    for (let t = 0; t < 8; t += 0.05) {
      if (ahead) planCaption(p, st, t, (T, read) => { at(T); return read(); });
      at(t); runCaptions(p, st, t); const c = up()[0]; if (!c) continue;
      seen.push(box(c)); last = t;
    }
    const far = Math.max(...seen.map((b) => apart(b, seen[0]))), move = Math.max(...seen.map((b) => Math.hypot(b.l - seen[0].l, b.t - seen[0].t)));
    return { p, seen, move, far, last };
  };
  const A = run(true), px4 = (b) => boxOf(...b.map((v) => v * 4));
  assert.ok(A.seen.length > 120, 'it comes up on time');
  assert.equal(Math.round(A.move), 0, 'and never moves');
  assert.ok(apart(A.seen[0], px4(two)) <= 24, 'beside the second picture from the first');
  for (const b of [one, two, late]) assert.equal(overlap(A.seen[0], px4(b)), 0);
  assert.ok(run(false).move > 60, 'without looking it would have moved');
});

test('words that have been read do not stay on top of a picture', () => {
  const { p } = stage(), all = [2, 2, 200, 146];                    // a picture (under 70% of the stage) and no room beside it for both
  const st = { view: 'pixel', dur: 9, caption: [{ from: 0, to: 4, text: 'about the first' }, { from: 4, to: 9, text: 'about the second' }] };
  for (let t = 0; t < 3.9; t += 0.05) { p.keep = [all]; runCaptions(p, st, t); }
  const r = p.caps.get(0); r.box = boxOf(100, 100, 300, 60); r.spot = { x: 100, y: 100, i: 0 };          // as on a phone: over it
  for (let t = 4; t < 6; t += 0.05) runCaptions(p, st, t);
  assert.ok(!p.caps.has(0) && p.caps.has(1));
});

test('words that have been read stay where they are while drawing sweeps under them; drawing that comes to stay moves them once', () => {
  const run = (sweeps, lands, chases, first = 9) => {
    const { p, els } = stage(), one = [40, 12, 100, 60], two = [180, 12, 100, 60], seen = new Set(), m = p.px.inkW;
    const st = { view: 'pixel', dur: 14, caption: [{ from: 0, to: 4, text: 'about the first' }, { from: 4, to: 14, text: 'about the second' }] };
    let b = null, gone = null;
    for (let t = 0; t < 13; t += 0.05) {
      // ink through the caption's place: on and off every half second, or come to stay
      p.px.ink.fill(0); if (chases) b = p.caps.get(0)?.box || b; if (b && ((sweeps && t > 4.5 && Math.floor(t * 2) % 2) || (lands && t > first))) for (let y = b.t; y < b.b; y += 4) for (let x = b.l; x < b.r; x += 4) p.px.ink[Math.floor(y / 4 / INK) * m + Math.floor(x / 4 / INK)] = 1;
      p.keep = [one, two];
      runCaptions(p, st, t); const r = p.caps.get(0);
      if (r) { if (!b) b = { ...r.box }; if (t > 4.2) seen.add(`${Math.round(r.box.l)},${Math.round(r.box.t)}`); } else if (b) gone ??= t;
    }
    return { places: seen.size, gone, els };
  };
  assert.deepEqual([run(true, false).places, run(true, false).gone], [1, null]);
  const l = run(false, true); assert.deepEqual([l.places, l.gone], [2, null], 'one step aside, and it is still up');
  const c = run(false, true, true); assert.ok(c.places === 2 && c.gone > 10, `followed by the drawing it goes, rather than move again: ${c.places} places, gone ${c.gone}`);
});

test('sprites are smoothed: a stair becomes a slope, a solid block keeps its shape', () => {
  const n = 6, v = Array.from({ length: n * n }, (_, i) => (i % n >= Math.floor(i / n) ? 'r' : null)), o = smoothPixels(v, n, n), N = n * 4;
  assert.equal(o.length, N * N);
  // along the edge no step is as tall as an old pixel (4 rows)
  const edge = Array.from({ length: N }, (_, y) => { let x = 0; while (x < N && !o[y * N + x]) x++; return x; });
  const jumps = edge.slice(1, N - 4).map((e, y) => Math.abs(e - edge[y]));
  assert.ok(Math.max(...jumps) < 4, `${jumps}`);
  const b = smoothPixels(Array(16).fill('b'), 4, 4), hole = b.map((c, i) => (c ? -1 : i)).filter((i) => i >= 0);
  assert.ok(hole.length <= 20 && hole.every((i) => [i % 16, Math.floor(i / 16)].every((q) => q < 3 || q > 12)), 'only its four corners are rounded');
});

test('a section\'s tissue edges run between the voxels, and agree with them at their centres', () => {
  const dims = [8, 8, 3], data = new Uint8Array(192); for (let k = 0; k < 3; k++) for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) data[i + 8 * (j + 8 * k)] = i > j ? 2 : 1;
  const C = { dims, data, voxel: 0.15, origin: [0, 0, 0] };
  for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) assert.equal(tissueSmooth(C, i * 0.15, j * 0.15, 0.15), tissueAt(C, [i * 0.15, j * 0.15, 0.15]), `${i},${j}`);
  assert.equal(tissueSmooth(C, -1, 0, 0), -1); assert.equal(tissueAt(C, [-1, 0, 0]), -1);
  // the diagonal edge: never more than a quarter of a voxel's step at a time, sampled finely
  const at = (f, y) => { let x = 0; while (x < 1.05 && f(x, y) === 1) x += 0.005; return x; };
  const step = (f) => { let m = 0, last = null; for (let y = 0.2; y < 0.8; y += 0.005) { const x = at(f, y); if (last != null) m = Math.max(m, Math.abs(x - last)); last = x; } return m; };
  const rough = step((x, y) => tissueAt(C, [x, y, 0.15])), fine = step((x, y) => tissueSmooth(C, x, y, 0.15));
  assert.ok(rough > 0.14 && fine < rough / 2, `steps of ${rough.toFixed(3)} and ${fine.toFixed(3)} cm`);
});

test('a round fluoroscopy field is known for one, a square or a shuttered one is not', () => {
  const n = 64, f = (on) => Float32Array.from({ length: n * n }, (_, i) => (on((i % n + 0.5) / n * 2 - 1, (Math.floor(i / n) + 0.5) / n * 2 - 1) ? 0.5 : -1));
  assert.ok(Math.abs(roundOf(f((u, v) => u * u + v * v <= 1), n) - 32) <= 1);
  assert.ok(Math.abs(roundOf(f((u, v) => u * u + v * v <= 0.64), n) - 25.6) <= 1.5);
  assert.equal(roundOf(f(() => true), n), 0);
  assert.equal(roundOf(f((u, v) => Math.abs(u) < 0.7 && Math.abs(v) < 0.7), n), 0);
  assert.equal(roundOf(f((u, v) => u * u + v * v <= 1 && Math.abs(v) < 0.5), n), 0);
});

test('stacked pictures leave room for each one\'s label', () => {
  for (const [w, h] of [[134, 200], [100, 220], [422, 200]]) {
    const b = layout({ W: w, H: h }, 4, {});
    for (const p of b) for (const q of b) if (q[1] > p[1]) assert.ok(q[1] - 7 >= p[1] + p[3] + 3, `${w} x ${h}`);
    for (const p of b) assert.ok(p[0] >= 0 && p[0] + p[2] <= w && p[1] + p[3] <= h);
  }
});

const SHEETS = [['ct/exams.js', 'ctexams'], ['dxa/exams.js', 'dxaexams'], ['fluoro/c6exams.js', 'fluoroexams'], ['mammo/signs.js', 'mammosigns'], ['us/ch6.js', 'usexams'], ['xray/exams.js', 'xray'], ['surg/around.js', 'mri', 'ctexams', 'xray']];

test('every baked picture a film names is in its sheet', () => {
  const root = new URL('../src/anim/films/', import.meta.url), man = (n) => JSON.parse(readFileSync(new URL(`../public/anim/${n}.json`, import.meta.url), 'utf8'));
  let n = 0;
  for (const [f, ...sheets] of SHEETS) {
    const M = sheets.map(man);
    for (const m of M) for (const g of Object.values(m)) if (g.file) assert.ok(existsSync(new URL(`../public/anim/${g.file}`, import.meta.url)), g.file);
    for (const [, g, name] of readFileSync(new URL(f, root), 'utf8').matchAll(/\bT\('(\w+)', '([\w.]+)'\)/g)) {
      const S = M.find((m) => m[g]); assert.ok(S, `${f}: ${g}`); assert.ok(name in S[g].tiles, `${f}: ${g} / ${name}`); n++;
    }
  }
  assert.ok(n > 60, `${n} named`);
});

test('the X-ray film: every step is shown once, grouped by subject', () => {
  const titles = readdirSync(new URL('../src/anim/films/xray/', import.meta.url)).filter((f) => f !== 'order.js')
    .flatMap((f) => [...readFileSync(new URL(`../src/anim/films/xray/${f}`, import.meta.url), 'utf8').matchAll(/^\s+title: '([^']+)', (?:minW: \d+, )?dur:/gm)].map((m) => m[1]));
  const film = arrange(titles.map((title) => ({ title })));
  assert.equal(film.reduce((n, c) => n + c.steps.length, 0), titles.length);
  const where = (t) => film.findIndex((c) => c.steps.some((s) => s.title === t));
  assert.equal(where('Penumbra'), where('Elongation')); assert.equal(where('mA and time'), where('kV and contrast'));
  assert.throws(() => arrange([...titles.map((title) => ({ title })), { title: 'Another' }]), /left out/);
  assert.throws(() => arrange(titles.slice(1).map((title) => ({ title }))), /no step/);
});

test('a grid: straight down a gap gets through; at a slant past h/D the photon ends on a strip\'s face', () => {
  for (const ratio of [6, 12]) {
    const G = { x0: 10, pitch: 8, w: 2, n: 9, top: 50, h: ratio * 6 }, face = (x) => [0, 2].some((e) => Math.abs((x - 10 - e) / 8 - Math.round((x - 10 - e) / 8)) < 1e-9);
    assert.equal(gridStop(G, 15, 0, 0), null); assert.deepEqual(gridStop(G, 11, 0, 0), [11, 50]);
    for (const d of [-1, 1]) {
      const into = d > 0 ? 28.01 : 33.99, steep = 1 / ratio;                    // in at one corner of a gap, across to the other
      assert.equal(gridStop(G, into - d * steep * 0.98 * 50, 0, d * steep * 0.98), null);
      const s = gridStop(G, into - d * steep * 1.1 * 50, 0, d * steep * 1.1); assert.ok(s && s[1] > 50 && s[1] <= 50 + G.h);
      for (const tan of [0.2, 0.5, 0.9]) { const q = gridStop(G, 30 - d * tan * 50, 0, d * tan); assert.ok(q && face(q[0]) && q[1] > 50 && q[1] < 50 + G.h, `${q}`); }
    }
    assert.equal(gridStop(G, 200, 0, 0), null);
  }
});

test('the AEC film: the exposure ends on the average of the chambers, as the console\'s own did', () => {
  // the console's PA chest on each selection, mAs (app.js, AEC on, 320 mAs backup)
  for (const [sel, mas] of [['LR', 4.498], ['LC', 7.133], ['LCR', 5.847], ['C', 14.611]]) assert.ok(Math.abs(stopMas([...sel]) - mas) < 0.01, `${sel}: ${stopMas([...sel])}`);
  const T = stopMas(['L', 'C']); assert.ok(Math.abs(average(['L', 'C'], T) - 1) < 1e-9);
  assert.ok(RATE.L * T > 1.4 && RATE.C * T < 0.6);                    // past the first to fill, well before the last
});
