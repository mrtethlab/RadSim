// The tracking ROI is kept as a place on the picture, its y measured up from the bottom, and the first row
// of a reconstruction is the bottom of the picture. Read the wrong way up, a circle drawn on the aorta
// gives the HU of whatever is as far from the other edge, and the scan never triggers.
import { test } from 'node:test';
import assert from 'node:assert/strict';

test('the ROI reads the pixels it is drawn over', async () => {
  const { btrkROIMeanHU } = await import('../src/ct.js'), N = 100, mu = 0.02, img = new Float32Array(N * N).fill(mu);
  for (let y = 10; y < 30; y++) for (let x = 60; x < 80; x++) img[y * N + x] = mu * 1.3;                    // 300 HU, low on the picture
  assert.ok(Math.abs(btrkROIMeanHU(img, N, mu, { x: 0.7, y: 0.2, r: 0.05 }) - 300) < 1);
  assert.ok(Math.abs(btrkROIMeanHU(img, N, mu, { x: 0.7, y: 0.8, r: 0.05 })) < 1);
});

test('the ROI starts in the middle of the widest part of the vessel, and on the next one when that is not there', async () => {
  const { widest, WATCH, PA, AORTA } = await import('../src/core/ctWatch.js');
  const body = (u, v) => (Math.hypot(u - 0.4, v - 0.6) < 0.05 || (u > 0.4 && u < 0.7 && Math.abs(v - 0.6) < 0.015) ? PA : Math.hypot(u - 0.5, v - 0.3) < 0.03 ? AORTA : 1);
  const p = widest(body, WATCH.PA), a = widest(body, WATCH.aorta); assert.equal(p.id, PA); assert.equal(a.id, AORTA);
  assert.ok(Math.hypot(p.u - 0.4, p.v - 0.6) < 0.01 && Math.abs(p.r - 0.05) < 0.006, JSON.stringify(p)); assert.ok(Math.hypot(a.u - 0.5, a.v - 0.3) < 0.01, JSON.stringify(a));
  assert.equal(widest((u, v) => (body(u, v) === PA ? 1 : body(u, v)), WATCH.PA).id, AORTA); assert.equal(widest(() => 1, WATCH.PA), null);
});
