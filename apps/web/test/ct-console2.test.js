// The Cannon console's rules (core/ctConsole2.js): what the scan settings come to, what the scanner is
// handed, when the contrast monitor starts the scan, and whether every protocol can be run as written.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as C from '../src/core/ctConsole2.js';
import * as Con from '../src/core/ctConsole.js';

const near = (a, b, e, m) => assert.ok(Math.abs(a - b) <= e, `${m || ''} ${a} is not ${b}`);
const hel = (o = {}) => C.mkElement({ mode: 'Helical', start: 'P', s: 0, e: 370, cfov: 'L', kv: 120, rot: 0.5, rows: 80, rowMM: 0.5, exp: { preset: 'Quality', sd: 10, max: 600, min: 10, thk: 5 }, ...o });

test('a helical scan: pitch, speed, time, images, mA and dose', () => {
  const e = hel();
  near(C.hpOf(e), 65.04, 0.01); near(C.couchSpeed(e), 65.04, 0.01); near(C.scanTime(e), 6.3, 0.02); assert.equal(C.estMA(e), 160);
  near(C.ctdiOf(e), 9.94, 0.01); near(C.dlpOf(e, C.ctdiOf(e)), 407.5, 0.3); assert.equal(C.imagesOf(e, { ...e.recons.a1, thk: 1, int: 0.8 }), 463);
  near(80 * C.pfOf(80, 'Detail'), 50.96, 0.01); near(80 * C.pfOf(80, 'Fast'), 111.04, 0.01);
});

test('half the SD is four times the mA, inside the limits', () => {
  const at = (sd, o = {}) => C.estMA(hel({ exp: { sd, max: 600, min: 10, thk: 5, ...o } }));
  near(at(10) / at(20), 4, 0.01); assert.equal(at(1), 600); assert.equal(at(10, { max: 100 }), 100); assert.equal(at(90, { min: 40 }), 40);
});

test('the scanner is handed the same scan: positions, direction and pitch', () => {
  const e = hel({ s: -55, e: 290 }), g = C.scanGroup(e);
  assert.equal(g.start, 55); assert.equal(g.end, -290); near(g.pitch, e.pf, 1e-9);
  
  const v = C.scanGroup(C.mkElement({ mode: 'Volume', start: 'P', s: -20, e: 120, rows: 280, rowMM: 0.5, cfov: 'S' }));
  assert.equal(v.type, 'Axial'); near(Math.abs(v.end - v.start) + v.thk, 140, 1e-6, 'covered');
});

test('the scan start key: dark, blinking, lit', () => {
  const k = (o) => C.keyState({ armed: true, zeroed: true, here: false, busy: false, waiting: false, ...o });
  assert.equal(k(), 'blink'); assert.equal(k({ here: true }), 'lit');
  for (const o of [{ armed: false }, { zeroed: false }, { busy: true }]) assert.equal(k({ here: true, ...o }), 'dark');
  assert.equal(k({ here: true, busy: true, waiting: true }), 'lit');
});

test('one press runs the element and every A after it, but never from the scanograms into the scan', () => {
  const e = (mode, start) => ({ mode, start }), L = [e('DualScano', 'P'), e('DualScano', 'A'), e('S&V', 'P'), e('SureStart', 'P'), e('Helical', 'A'), e('Helical', 'A'), e('Helical', 'P')];
  assert.deepEqual(C.runOf(L, 0), [0, 1]); assert.deepEqual(C.runOf(L, 2), [2]); assert.deepEqual(C.runOf(L, 3), [3, 4, 5]);
  assert.deepEqual(C.runOf([L[0], L[1], e('Helical', 'A')], 0), [0, 1]);
});

test('the contrast monitor: one vessel, either, both, held back, and manual', () => {
  const on = (o, ...hu) => C.trips(C.mkSure({ thr: [180, 150], ...o }), { start: hu, hold: o.now }, { hold: 40 });
  assert.equal(on({}, 179), false); assert.equal(on({}, 180), true);
  assert.equal(on({ rois: 2, logic: 'OR' }, 100, 151), true); assert.equal(on({ rois: 2, logic: 'AND' }, 200, 149), false); assert.equal(on({ rois: 2, logic: 'AND' }, 200, 150), true);
  assert.equal(on({ hold: true, holdBy: 30, now: 90 }, 300), false); assert.equal(on({ hold: true, holdBy: 30, now: 60 }, 300), true);
  assert.equal(on({ auto: false }, 400), false); assert.equal(on({ rois: 0 }, 400), false);
});

test('every protocol can be scanned as written, inside its own scanograms, and takes the time and dose the console says', () => {
  const nos = new Set(), places = new Set();
  for (const p of C.LIBRARY) {
    const at = [p.pop, p.region, p.group, p.slot].join(); assert.ok(!nos.has(p.no) && !places.has(at), `${p.no} ${p.name}`); nos.add(p.no); places.add(at);
    assert.ok(C.POPS.includes(p.pop) && C.REGIONS.includes(p.region) && C.GROUPS.includes(p.group) && p.ref, p.name);
    const L = p.els.map((e) => C.mkElement(e)), s = L.filter(C.isScano), lo = Math.min(...s.flatMap((e) => [e.s, e.e])), hi = Math.max(...s.flatMap((e) => [e.s, e.e]));
    assert.ok(s.length && L.some(C.isMain), p.name);
    for (const e of L.filter((q) => !C.isScano(q))) {
      if (e.mode !== 'SureStart') assert.ok(Math.min(e.s, e.e) >= lo && Math.max(e.s, e.e) <= hi, `${p.no} ${p.name}: ${e.mode} ${e.s} to ${e.e} is outside ${lo} to ${hi}`);
      assert.ok(C.KVS.includes(e.kv) && C.ROTS.includes(e.rot), `${p.name}: ${e.kv} ${e.rot}`); if (!C.isMain(e)) continue;
      assert.ok(C.collOf(e).some(([r, w]) => r === e.rows && w === e.rowMM), `${p.name}: ${e.rows} x ${e.rowMM}`); assert.ok(C.maxRange(e) >= C.rangeOf(e), `${p.name}: too long for the tube`);
      for (const q of C.scanRecons(e)) assert.ok(C.FCS.includes(q.kernel), `${p.name}: ${q.kernel}`); assert.equal(C.scanRecons(e)[0].plane, 'axial', p.name);
      const g = C.scanGroup(e, { hr: p.hr || 62 }); assert.ok(Number.isFinite(g.start + g.end + g.thk) && g.thk > 0, p.name);
      if (!(e.flags.ecg && C.isVol(e))) near(Con.acquisition(g).total, C.scanTime(e), 0.02, `${p.name}: seconds`);
      near(Con.dlpOf(g, 10), C.dlpOf(e, 10), 0.5, `${p.name}: dose length`);
    }
    const i = L.findIndex((e) => e.mode === 'SureStart'); if (i >= 0) { assert.equal(L[i - 1].mode, 'S&V', p.name); assert.ok(C.isMain(L[i + 1]) && L[i + 1].start === 'A', p.name); assert.ok(p.ce, `${p.name}: no injection`); }
  }
});

test('a saved protocol gets a place of its own, in the next group when its own is full', () => {
  const chest = C.LIBRARY.find((p) => p.no === 96), copy = { ...chest, no: 500, slot: 0 }, at = C.freePlace(C.LIBRARY, copy);
  assert.equal(C.protocolPage(C.LIBRARY, 'Adult', 'Chest', 'A').filter(Boolean).length, C.SLOTS); assert.deepEqual(at, { group: 'B', slot: 1 });
  assert.deepEqual(C.freePlace([...C.LIBRARY, { ...copy, ...at }], { ...copy, no: 501 }), { group: 'B', slot: 2 });
  assert.deepEqual(C.freePlace([...C.LIBRARY, { ...copy, ...at }], { ...copy, ...at }), at);                    // saved again, it stays
  assert.deepEqual(C.freePlace(C.LIBRARY, chest), { group: 'A', slot: chest.slot });
});

// The head and neck model stops above the heart, so it is timed from the chest's solved circulation.
test('the head and neck model has a place on the borrowed timeline for every vessel voxel', () => {
  const dir = new URL('../public/models/', import.meta.url), read = (f) => readFileSync(new URL(f, dir));
  const h = JSON.parse(read('headneck/headneck.model.json')), mat = read('headneck/headneck.mat.bin'), arc = read(`headneck/${h.arclen}`), s = new Uint16Array(arc.buffer.slice(arc.byteOffset, arc.byteOffset + arc.length));
  const t = JSON.parse(readFileSync(new URL(h.contrast, new URL('headneck/', dir)))), [nx, ny, nz] = h.dims, span = {}; let k = 0;
  for (let i = 0; i < mat.length; i++) { const id = mat[i]; if (id < 29 || id > 46) continue; const v = s[k++] / 65535, z = Math.floor(i / (nx * ny)); (span[id] ||= []).push([z, v]); }
  assert.equal(k, s.length); assert.equal(mat.length, nx * ny * nz);
  for (const id in span) { assert.ok(t.vessels[id], `no timeline for ${id}`); }
  for (const [id, up] of [[38, 1], [39, 1], [40, -1], [41, -1]]) { const L = span[id].sort((a, b) => a[0] - b[0]), m = (q) => q.reduce((a, [, v]) => a + v, 0) / q.length, n = L.length >> 3; assert.ok(up * (m(L.slice(-n)) - m(L.slice(0, n))) > 0.4, `vessel ${id} fills from the wrong end`); }
});
