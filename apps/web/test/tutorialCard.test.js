// The tutorial's dim sheet and card (core/cardPlace.js): the picture a setting changes stays in
// sight, whatever is lit, and the card covers neither the control nor the middle of the picture.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { sheetPath, sheetRects, joinNear, bestSpot, overlap } from '../src/core/cardPlace.js';

// is a point under the sheet? (the path is a list of M x y H x V y H x Z boxes)
const under = (d, x, y) => [...d.matchAll(/M(\d+) (\d+)H(\d+)V(\d+)H\d+Z/g)].some(([, a, b, c, e]) => x > +a && x < +c && y > +b && y < +e);

test('the sheet is open over every hole, overlapping ones too, and shut everywhere else', () => {
  const holes = [{ l: 0, t: 0, w: 980, h: 900 }, { l: 800, t: 700, w: 300, h: 120 }, { l: 1290, t: 370, w: 290, h: 80 }];
  const d = sheetPath(1600, 900, holes);
  for (let x = 5; x < 1600; x += 17) for (let y = 5; y < 900; y += 13) {
    const inHole = holes.some((h) => x > h.l && x < h.l + h.w && y > h.t && y < h.t + h.h);
    assert.equal(under(d, x, y), !inHole, `${x},${y}`);
  }
  // the rectangles that stop presses are the same area
  const R = sheetRects(1600, 900, holes), on = (x, y) => R.some(([a, b, c, e]) => x > a && x < c && y > b && y < e);
  for (let x = 5; x < 1600; x += 41) for (let y = 5; y < 900; y += 37) assert.equal(on(x, y), under(d, x, y), `${x},${y}`);
  assert.ok(!under(sheetPath(800, 600, [{ l: -10, t: -10, w: 900, h: 700 }]), 400, 300), 'a hole larger than the window');
});

test('a slider and its stepper are one box, two controls apart are two', () => {
  const box = (left, top, width, height) => ({ left, top, width, height });
  assert.equal(joinNear([box(1290, 380, 280, 30), box(1290, 430, 280, 10)]).length, 1);
  assert.equal(joinNear([box(1000, 100, 240, 200), box(1290, 700, 280, 60)]).length, 2);
  assert.equal(joinNear([box(0, 0, 10, 10), box(60, 0, 10, 10), box(20, 0, 30, 10)]).length, 1, 'joined through the one between');
});

// the app's own layout at common window sizes: the room, the settings column, the console column
const SIZES = [{ w: 340, h: 300 }, { w: 300, h: 330 }, { w: 262, h: 380 }];
for (const [W, H] of [[1280, 720], [1440, 900], [1600, 900], [1920, 1080]]) {
  test(`the card covers neither the control nor the room at ${W}x${H}`, () => {
    const room = { l: 0, t: 0, w: W - 620, h: H };
    for (const l of [W - 610, W - 320]) for (let t = 50; t < H - 120; t += 60) {
      const lit = { l, t, w: 290, h: 90 }, p = bestSpot(SIZES, [lit], [room], { W, H });
      assert.equal(overlap(p, lit), 0, `on the control at ${l},${t}`);
      assert.ok(overlap(p, room) < 0.1 * p.w * p.h, `on the room at ${l},${t}`);
      assert.ok(p.l >= 0 && p.t >= 0 && p.l + p.w <= W && p.t + p.h <= H, 'inside the window');
    }
  });
}

test('the card stays where it is while the page moves a little, and gives way when it is in the way', () => {
  const win = { W: 1600, H: 900 }, room = { l: 0, t: 0, w: 980, h: 900 }, lit = { l: 1290, t: 300, w: 290, h: 90 };
  const a = bestSpot(SIZES, [lit], [room], win);
  const b = bestSpot(SIZES, [{ ...lit, t: 288 }], [room], win, a);
  assert.deepEqual([b.l, b.t, b.w], [a.l, a.t, a.w]);
  const c = bestSpot(SIZES, [{ l: a.l, t: a.t, w: 290, h: 90 }], [room], win, a);
  assert.equal(overlap(c, { l: a.l, t: a.t, w: 290, h: 90 }), 0);
});

test('nothing in the tutorial blurs the page, and the pictures are never under the sheet', () => {
  const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8'), js = readFileSync(new URL('../src/tutorial.js', import.meta.url), 'utf8');
  const rule = css.match(/\.tut-mask\{[^}]*\}/)[0];
  assert.ok(!/blur/.test(rule), 'the sheet blurs what is under it');
  // (a sheet with holes cut in it still stops the wheel and a finger over the holes: it must not take presses)
  assert.match(css, /\.tut-mask\{pointer-events:none\}/);
  assert.ok(!/mask\.style\.pointerEvents/.test(js), 'the dim sheet takes the presses again');
  assert.match(js, /VIEWS = '\.bay, \.monitor/);
  assert.match(js, /sheetPath\(innerWidth, innerHeight, lit\.concat\(pics\)\)/);
});
