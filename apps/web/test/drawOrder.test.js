import { test } from 'node:test';
import assert from 'node:assert/strict';
import { drawOrder } from '../src/drawOrder.js';

const item = (id, z, o = {}) => ({ id, z, groupOrder: 0, renderOrder: 0, ...o });
const ids = (...a) => a.sort(drawOrder).map((i) => i.id);

test('see-through objects: farthest first; a set order comes before depth', () => {
  assert.deepEqual(ids(item(1, 10), item(2, 30), item(3, 20)), [2, 3, 1]);
  assert.deepEqual(ids(item(1, 10, { renderOrder: 0 }), item(2, 30, { renderOrder: 2 })), [1, 2]);
  assert.deepEqual(ids(item(1, 30, { groupOrder: 1 }), item(2, 10)), [2, 1]);
});

test('see-through objects sharing a centre keep one order whatever the rounding (no flicker)', () => {
  const orders = new Set();
  for (let k = 0; k < 400; k++) {
    const z = 40 + Math.sin(k) * 25, r = () => (Math.sin(k * 7.3) * 1e-13);
    orders.add(ids(item(7, z + r()), item(4, z - r())).join());
  }
  assert.deepEqual([...orders], ['4,7']);
});

test('see-through objects a real distance apart, however close, are still drawn by depth', () => {
  let wrong = 0;
  for (let k = 0; k < 2000; k++) { const z = 12 + k * 0.000137; if (ids(item(1, z + 1e-4), item(2, z)).join() !== '1,2' || ids(item(1, z), item(2, z + 1e-4)).join() !== '2,1') wrong++; }
  assert.equal(wrong, 0);
});
