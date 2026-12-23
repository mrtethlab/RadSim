/* Every protocol is written from a landmark. These read the patient models themselves: is the landmark where
   ctLand says, and does each range, laid from it, hold the anatomy it is for. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as G from '../src/core/ctConsole.js';
import * as K from '../src/core/ctConsole2.js';
import { LAND, landDepth, restOf } from '../src/core/ctLand.js';

const cache = {};
function model(sub) {
  if (cache[sub]) return cache[sub];
  const dir = new URL(`../public/models/${sub}/`, import.meta.url), h = JSON.parse(readFileSync(new URL(`${sub}.model.json`, dir))), d = readFileSync(new URL(`${sub}.mat.bin`, dir));
  const [nx, ny, nz] = h.dims, [sx, sy, sz] = h.spacing, n = Array.from({ length: nz }, () => new Uint32Array(64));
  for (let z = 0, i = 0; z < nz; z++) for (let k = 0; k < nx * ny; k++, i++) if (d[i] < 64) n[z][d[i]]++;
  // mm from the top of the model, first and last slice holding at least `least` mm² of a tissue
  const span = (id, least = 60) => { const on = []; for (let z = 0; z < nz; z++) if (n[z][id] * sx * sy >= least) on.push((nz - 1 - z) * sz); return [Math.min(...on), Math.max(...on)]; };
  return (cache[sub] = { d, nx, ny, nz, sx, sy, sz, span, mm: nz * sz });
}
const LUNG = 1, HEART = 15, PA = 30, LIVER = 11, KIDNEY = 13, AORTA = 29;
// both consoles' ranges in mm below the landmark, top first
const gRange = (id, pop = 'Adult', k = 0) => { const p = G.LIBRARY.find((q) => q.id === id && q.pop === pop), g = p.series[0].groups[k], z = landDepth(p.subject, p.ref); return { p, z, top: z + Math.min(g.start, g.end), end: z + Math.max(g.start, g.end), scout: p.scout.map((v) => z + v) }; };
const kRange = (no) => { const p = K.LIBRARY.find((q) => q.no === no), z = landDepth(p.subject, p.ref), el = p.els.filter((e) => !K.isScano(e) && Math.abs(e.s - e.e) > 1).at(-1), s = p.els.find(K.isScano); return { p, z, top: z - Math.max(el.s, el.e), end: z - Math.min(el.s, el.e), scout: [z - Math.max(s.s, s.e), z - Math.min(s.s, s.e)] }; };
const holds = (r, [a, b], what) => { assert.ok(r.top <= a && r.end >= b, `${r.p.name}: ${what} lies ${a} to ${b} mm down, the scan ${r.top} to ${r.end}`); };

test('every protocol\'s landmark is known on its patient', () => {
  for (const p of [...G.LIBRARY, ...K.LIBRARY]) assert.ok(landDepth(p.subject, p.ref) != null, `${p.name}: ${p.ref} on ${p.subject}`);
  for (const [sub, marks] of Object.entries(LAND)) for (const mm of Object.values(marks)) assert.ok(mm > 0 && mm < model(sub).mm);
});

test('the sternal notch of the chest is at the top of the manubrium', () => {
  const { d, nx, ny, nz } = model('chest'), at = LAND.chest.SN, bone = (mm) => { let n = 0; const z = nz - 1 - mm; for (let y = 0; y < 140; y++) for (let x = 200; x < 212; x++) { const m = d[(z * ny + y) * nx + x]; if (m >= 16 && m <= 18) n++; } return n; };
  for (let mm = at + 3; mm < at + 30; mm += 3) assert.ok(bone(mm) > 60, `bone in the midline ${mm} mm down`);
  assert.ok(bone(at - 4) < 40, 'and none above it');
});

test('a chest scan holds the lungs, a pulmonary one the arteries, a cardiac one the heart', () => {
  const m = model('chest'), lung = m.span(LUNG, 300), heart = m.span(HEART), pa = m.span(PA);
  for (const r of [gRange('5.1'), gRange('5.2'), gRange('5.3'), kRange(96), kRange(97), kRange(98), kRange(99), kRange(102)]) holds(r, lung, 'the lung');
  for (const r of [gRange('5.3'), kRange(102)]) holds(r, pa, 'the pulmonary arteries');
  for (const r of [gRange('5.12'), kRange(104), kRange(105), kRange(106)]) { holds(r, heart, 'the heart'); assert.ok(r.end - r.top <= 160); }
  holds(gRange('5.1', 'Pediatric'), model('pediatric').span(LUNG, 400).map((v, i) => (i ? v : Math.max(v, 240))), 'the child\'s lung');
});

test('the abdomen, the pelvis and the head are held too', () => {
  const m = model('chestabdopelvis'), up = m.span(LIVER)[0], kid = m.span(KIDNEY)[1], sym = 690;
  for (const r of [gRange('6.1'), gRange('6.2'), kRange(120), kRange(123)]) holds(r, [up, kid], 'liver to kidneys');
  for (const r of [kRange(121), kRange(122), kRange(124)]) holds(r, [up, sym], 'liver to symphysis');
  for (const r of [gRange('6.3'), kRange(228), kRange(229), kRange(402)]) holds(r, [m.span(LUNG, 400)[0], sym], 'apices to symphysis');
  for (const r of [gRange('1.1'), gRange('1.2'), gRange('1.3'), kRange(1), kRange(2), kRange(3), kRange(12)]) holds(r, [r.p.subject === 'skull' ? 5 : 9, r.p.subject === 'skull' ? 135 : 155], 'the brain');
});

test('the scouts reach past every scan, and stay on the patient', () => {
  for (const p of G.LIBRARY) for (const s of p.series) for (const g of s.groups) assert.ok(Math.min(...p.scout) <= Math.min(g.start, g.end) && Math.max(...p.scout) >= Math.max(g.start, g.end), `${p.id} ${p.name}`);
  for (const p of K.LIBRARY) { const s = p.els.find(K.isScano); for (const e of p.els) assert.ok(Math.max(s.s, s.e) >= Math.max(e.s, e.e) && Math.min(s.s, s.e) <= Math.min(e.s, e.e), `${p.no} ${p.name}`); }
  for (const r of [...['5.1', '6.1', '7.1', '8.1'].map((i) => gRange(i)), ...[96, 120, 144, 216].map(kRange)]) assert.ok(r.top > -15 && r.end < model(r.p.subject).mm + 15, `${r.p.name}: ${r.top} to ${r.end}`);
});

test('the watching slice is on its vessel', () => {
  const on = (sub, mm, id, least) => { const { d, nx, ny, nz, sx, sy, sz } = model(sub), z = nz - 1 - Math.round(mm / sz); let n = 0; for (let k = 0; k < nx * ny; k++) if (d[z * ny * nx + k] === id) n++; assert.ok(n * sx * sy > least, `${sub} ${mm} mm down: ${n * sx * sy} mm² of ${id}`); };
  for (const p of G.LIBRARY) for (const s of p.series) if (s.prep?.on) on(p.subject, landDepth(p.subject, p.ref) + s.prep.loc, p.id === '5.3' ? PA : AORTA, 80);
  for (const p of K.LIBRARY) for (const e of p.els) if (/start|mon|prep/i.test(e.mode) && !K.isScano(e)) on(p.subject, landDepth(p.subject, p.ref) - e.s, p.vessel === 'PA' ? PA : AORTA, 80);
});

test('the chest lies with its middle in the middle of the bore', () => {
  const { d, nx, ny, nz } = model('chest'), off = [];
  for (let mm = 60; mm < 260; mm += 20) {              // the trunk: the widest run of tissue in each row and column
    const z = nz - 1 - mm; let x0 = nx, x1 = 0, y0 = ny, y1 = 0;
    for (let y = 0; y < ny; y++) { let n = 0; for (let x = 0; x < nx; x++) if (d[(z * ny + y) * nx + x]) n++; if (n > 60) { y0 = Math.min(y0, y); y1 = y; } }
    for (let x = 0; x < nx; x++) { let n = 0; for (let y = 0; y < ny; y++) if (d[(z * ny + y) * nx + x]) n++; if (n > 25) { x0 = Math.min(x0, x); x1 = x; } }
    off.push([(x0 + x1 + 1 - nx) / 2, (y0 + y1 + 1 - ny) / 2]);
  }
  const mid = (k) => off.map((o) => o[k]).sort((a, b) => a - b)[off.length >> 1], r = restOf('chest');
  assert.ok(Math.abs(mid(0) - r.x) < 5 && Math.abs(mid(1) - r.y) < 5, `middle at ${mid(0)}, ${mid(1)}`);
});

const src = (f) => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
test('choosing a protocol keeps the zero, and a new zero always has a way in', () => {
  const ct = src('ct.js'), reset = ct.slice(ct.indexOf('function resetCTSession('), ct.indexOf('let booted'));
  // everything that clears the zero is inside the branch a kept couch skips
  assert.match(reset, /if \(!keepCouch\) \{[^}]*isocentred = false;[^}]*\}/); assert.equal(reset.match(/isocentred = false/g).length, 1);
  assert.match(ct, /iso\.disabled = zeroLocked\(p\)/); assert.match(ct, /zeroLocked = \(p\) => \(vendorIface\(\) \? RUNNING\.has\(p\) : p !== 'idle'\)/);
  for (const p of ['idle', 'planning', 'done']) assert.ok(!ct.match(/const RUNNING = new Set\(\[(.*?)\]\)/)[1].includes(`'${p}'`), `${p} would lock the zero key`);
  for (const f of ['ctConsole.js', 'ctConsole2.js']) {
    const s = src(f), start = s.slice(s.indexOf(f === 'ctConsole.js' ? 'async function startExam' : 'async function openExam'));
    assert.match(start.slice(0, 500), /b\.prepare\(/, `${f}: the protocol is loaded without losing the zero`); assert.ok(!start.slice(0, 500).includes('b.newExam()'));
    assert.match(s, /type === 'rezero'/, `${f}: a new zero sends the localizers back`);
    assert.match(s, /b\.gantryName\([^\n]*\{ name: p\.name/, `${f}: the procedure is shown on the gantry`);
  }
  assert.match(src('styles.css'), /body\.ct-viface #ctConsole :is\(\.ctbtns,\.ctbtns-lab\)\{display:none!important\}/);
});
