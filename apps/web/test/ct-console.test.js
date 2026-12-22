// The vendor console's arithmetic and rules (src/core/ctConsole.js), against the reference screens' numbers.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../src/core/ctConsole.js';

const cta = C.mkGroup({ start: 50, end: -250, thk: 0.625, interval: 0.625, rot: 0.6, cov: 40, pitch: 63 / 64 });
const near = (a, b, e = 0.006) => assert.ok(Math.abs(a - b) <= e, `${a} is not ${b}`);
test('a helical group: images, speed, time and DLP', () => {
  assert.equal(C.imagesOf(cta), 481); assert.deepEqual(C.thickText(cta), ['0.625', '39.37', '0.984:1']); near(C.speedSec(cta), 65.625);
  near(C.exposureS(cta), 5.28); near(C.dlpOf(cta, 11.53), 383.9, 0.06); near(C.doseEfficiency(cta), 92.6, 0.01);
  const b = C.mkGroup({ ...cta, end: -100 }); assert.equal(C.imagesOf(b), 241); near(C.exposureS(b), 2.99); near(C.dlpOf(b, 11.53), 211, 0.06);
  assert.deepEqual(C.PITCHES.map((p) => C.trunc2(p * 40)), ['20.62', '39.37', '55.00', '61.25']);
  assert.deepEqual(C.imageSpans([481, 241, 241, 241]), ['1–481', '482–722', '723–963', '964–1204']);
});
test('an axial group: images, rotations, time and DLP; typing the images moves the end', () => {
  const v = C.mkGroup({ type: 'Axial', cov: 20, thk: 5, rot: 1, start: -50, end: -145 });
  assert.equal(C.imagesOf(v), 20); assert.equal(C.rotationsPerPass(v), 5); assert.equal(C.exposureS(v), 5); near(C.dlpOf(v, 55.86), 558.6, 0.01);
  assert.deepEqual(C.thickText(v), ['5.0', '4i']); assert.equal(C.endForImages(v, 11), -100); assert.equal(C.endForImages(cta, 241), -100);
});
test('axial rotations wait for the interscan delay and for the breath', () => {
  const v = C.mkGroup({ type: 'Axial', cov: 20, thk: 5, rot: 1, start: -50, end: -145, isd: 1 });
  assert.deepEqual([...C.axialSchedule(v)], [0, 2, 4, 6, 8]);
  const s = C.axialSchedule({ ...v, hold: 5, breathe: 7 }); assert.deepEqual([...s], [0, 2, 4, 12, 14]); assert.equal(s.breaths, 1);
});
test('cine and shuttle: one place or one range, over and over', () => {
  const c = C.mkGroup({ type: 'Cine', cov: 40, thk: 5, rot: 1, cineDur: 8, start: -60, end: 200 });
  assert.equal(c.end, -25); assert.equal(C.imagesOf(c), 64); assert.equal(C.exposureS(c), 8);
  const s = C.mkGroup({ ...cta, shuttle: true, passes: 3 }); assert.equal(C.imagesOf(s), 3 * 481);
});
test('automatic mA: the middle of the range at the reference noise, the square of the noise, the limits, the patient', () => {
  const m = { auto: true, smart: false, ni: 13.8, ref: 13.8, min: 120, max: 620, manual: 200 };
  assert.equal(C.meanMA(m), 370); near(C.meanMA({ ...m, ni: 13.8 * Math.SQRT2 }), 185, 0.01); assert.equal(C.meanMA({ ...m, ni: 3 }), 620); assert.equal(C.meanMA({ ...m, ni: 90 }), 120);
  assert.ok(C.autoMA(m, 32) > C.autoMA(m, 24)); assert.equal(C.meanMA({ ...m, auto: false }), 200); near(C.dosePct({ ...m, ni: C.niForDose(13.8, -20) }), -20, 1e-6);
});
test('the greyed rules', () => {
  assert.equal(C.rotationAllowed({ type: 'Helical' }, 0.35), false); assert.equal(C.rotationAllowed({ type: 'Cardiac' }, 0.35), true); assert.equal(C.rotationAllowed({ type: 'Axial' }, 0.4), true);
  assert.deepEqual(C.prepRange(cta, true), [0, 300]); assert.deepEqual(C.prepRange(cta, false), [5, 600]);
  const m = C.menuState({ exam: true }); assert.ok(m.new && m.daily); assert.ok(!m.retro && !m.protocols && !m.utilities);
  const x = C.menuState({ exam: true, scanning: true, xray: true }); assert.deepEqual(Object.keys(x).filter((k) => !x[k]), ['recon']);
});
test('Confirm: same-plane scans, Dose Check and the dose efficiency', () => {
  const row = { v: cta, eff: 92, ctdi: 11, nv: 50, dlp: 300, dlpNV: null }, kinds = (o) => C.confirmWarnings(o).map((w) => w.kind);
  assert.deepEqual(kinds({ rows: [row] }), []); assert.deepEqual(kinds({ rows: [row], prep: true }), ['plane']);
  assert.deepEqual(kinds({ rows: [{ ...row, ctdi: 60 }] }), ['notify']); assert.deepEqual(kinds({ rows: [{ ...row, eff: 60 }] }), ['eff']); assert.deepEqual(kinds({ rows: [row], peak: 1200 }), ['alert']);
});
test('locations, retro numbers, ages and pediatric zones', () => {
  assert.equal(C.fmtLoc(-50), 'S50.000'); assert.equal(C.fmtLoc(400, 2), 'I400.00'); assert.equal(C.fmtLoc(0, 2), 'S0.00'); assert.equal(C.parseLoc('S12.5'), -12.5); assert.equal(C.parseLoc('i40'), 40); assert.equal(C.parseLoc('', 7), 7);
  assert.equal(C.retroNumber(4, [], false), 104); assert.equal(C.retroNumber(4, [301], true), 302);
  assert.equal(C.ageYears('2015-09-12', new Date(2026, 8, 11)), 10); assert.equal(C.PED_ZONES[C.zoneForKg(20)].name, 'Blue'); assert.equal(C.PED_ZONES[C.zoneForKg(12)].name, 'Yellow');
});
test('every reference protocol can be scanned as written, inside its scout', () => {
  const keys = new Set();
  for (const p of C.LIBRARY) {
    const k = C.libKey(p); assert.ok(!keys.has(k), k); keys.add(k); assert.ok(C.REFS[p.ref] && p.region, k);
    for (const s of p.series) { const q = C.mkSeries({ ref: p.ref, ...s }); assert.ok(q.groups.length <= 4 && q.recons.length <= 10, k);
      for (const g of q.groups) { assert.ok(C.SFOVS.some(([n]) => n === g.sfov) && C.KVS.includes(g.kv) && C.rotationAllowed(g, g.rot), `${k}: ${g.sfov} ${g.kv} ${g.rot}`); assert.ok(Math.min(g.start, g.end) >= p.scout[0] && Math.max(g.start, g.end) <= p.scout[1], `${k}: outside the scout`); assert.ok(C.imagesOf(g) <= 1024, `${k}: ${C.imagesOf(g)} images`); }
      for (const r of q.recons) assert.ok([...C.KERNELS, ...C.HD_KERNELS].includes(r.kernel), `${k}: ${r.kernel}`); }
  }
  assert.equal(C.LIBRARY.filter((p) => p.emergency).length, 4); for (const s of C.SCHEDULE) { assert.ok(keys.has(s.protocol), s.protocol); assert.match(s.name, /GENERATED NAME/); }
});
test('recon 2 on says D: it has recon 1\'s field and centre until it is given its own', () => {
  const s = C.mkSeries({ groups: [{ start: 0, end: 100, thk: 5, interval: 5 }], recons: [{ dfov: 38, ap: -10 }, { kernel: 'Lung', thk: 2.5, interval: 2.5 }, { dfov: 20 }] }), [a, b, c] = s.recons;
  assert.deepEqual([a.dup, b.dup, c.dup], [undefined, { dfov: true, rl: true, ap: true }, { dfov: false, rl: true, ap: true }]);
  assert.deepEqual([b.dfov, b.ap, c.dfov, c.ap], [38, -10, 20, -10]);
  a.dfov = 30; a.rl = 5; C.followR1(s.recons); assert.deepEqual([b.dfov, b.rl, c.dfov, c.rl], [30, 5, 20, 5]);
  for (const p of C.LIBRARY) for (const q of p.series) for (const r of C.mkSeries({ ref: p.ref, ...q }).recons.slice(1)) assert.ok(r.dup.dfov && r.dup.rl && r.dup.ap, `${p.id} R${r.slot}`);
});
test('a later recon: enabled from recon 1, put away and brought back, over its own part of the scan', () => {
  const s = C.mkSeries({ groups: [{ start: -30, end: 260, thk: 5, interval: 5 }], recons: [{ dfov: 38, kernel: 'Bone' }] }), v = s.groups[0];
  assert.equal(C.reconAt(s, 3).on, false); C.enableRecon(s, 3, true); const r = C.reconAt(s, 3).r; assert.deepEqual([C.reconAt(s, 3).on, r.kernel, r.dfov, r.dup.dfov], [true, 'Bone', 38, true]);
  assert.deepEqual(C.reconRange(v, 3), { from: -30, to: 260 }); C.setReconRange(v, 3, { from: -10 }); C.setReconRange(v, 3, { to: 90 }); assert.equal(C.reconImages(v, r), 21);
  v.end = 50; assert.deepEqual(C.reconRange(v, 3), { from: -10, to: 50 }); v.end = -20; assert.deepEqual(C.reconRange(v, 3), { from: -30, to: -20 });
  r.kernel = 'Lung'; C.enableRecon(s, 3, false); assert.deepEqual([s.recons.length, C.reconAt(s, 3).r.kernel], [1, 'Lung']); C.enableRecon(s, 1, false); assert.equal(s.recons.length, 1);
});
test('the scan data is as fine as the finest recon, whichever that is', () => {
  const v = C.mkGroup({ start: -30, end: 260, thk: 5, interval: 5 }), n = (g, r) => C.acquisition(C.finest(g, r)).positions.length;
  assert.equal(n(v, [{ thk: 5, interval: 5 }]), 59); assert.equal(n(v, [{ thk: 5, interval: 5 }, { thk: 2.5, interval: 2.5 }]), 117);
  const a = C.mkGroup({ type: 'Axial', cov: 20, thk: 5, rot: 1, start: 20, end: -115 }), f = C.finest(a, [{ thk: 5, interval: 5 }, { thk: 2.5, interval: 2.5 }]); assert.equal(C.acquisition(f).positions.length, 55); assert.equal(C.rotationsPerPass(f), C.rotationsPerPass(a));
});
test('the protocol list: fifteen numbered places to a page', () => {
  const chest = C.LIBRARY.filter((p) => p.region === 'Chest' && p.pop === 'Adult'), g = C.protocolPage(chest, 'Chest'); assert.equal(g.rows.length, 15); assert.equal(g.pages, 1); assert.equal(g.rows[11].p.name, 'Cardiac CTA'); assert.equal(g.rows[4].p, null);
  const many = Array.from({ length: 15 }, (_, i) => ({ id: `1.${i + 1}` })); assert.equal(C.protocolPage(many, 'Head', 0, true).pages, 2); assert.equal(C.protocolPage(many, 'Head', 9, true).rows[0].id, '1.16'); assert.equal(C.freePlace(many, 'Head'), '1.16'); assert.equal(C.freePlace(chest, 'Chest'), '5.4');
});
