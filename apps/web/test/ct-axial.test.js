// The wide-cone AXIAL scan: one gantry rotation with the couch standing still, its beam opened
// to the narrowest 40 / 80 / 120 / 160 mm station that covers the range. The numbers the scan
// table shows for it — collimation, rows, exposure time, dose — and the scout an Axial plan takes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AXIAL_COVERAGE_MM, AXIAL_STATIONS_MM, axialCollimationMM, axialRows, axialExposureS,
  axialScoutRange, axialWindow, fitAxialRange } from '../src/core/ctAxial.js';
import { axialDose, groupDose, ctdiVol } from '../src/core/ctDose.js';

const near = (a, b, tol = 1e-9) => Math.abs(a - b) <= tol * Math.max(1, Math.abs(b));

test('the collimation is the narrowest station that covers the range', () => {
  assert.deepEqual(AXIAL_STATIONS_MM, [40, 80, 120, 160]);
  assert.equal(axialCollimationMM(10), 40);
  assert.equal(axialCollimationMM(40), 40, 'a range of exactly one station fits it');
  assert.equal(axialCollimationMM(40.5), 80);
  assert.equal(axialCollimationMM(80), 80);
  assert.equal(axialCollimationMM(100), 120);
  assert.equal(axialCollimationMM(121), 160);
  assert.equal(axialCollimationMM(AXIAL_COVERAGE_MM), 160);
  // and the rows it opens, at the 0.625 mm detector element: 256 rows is the 160 mm cone
  assert.deepEqual(AXIAL_STATIONS_MM.map((s) => axialRows(s)), [64, 128, 192, 256]);
});

test('an axial group is exposed in one rotation, however long its range', () => {
  for (const rot of [0.25, 0.5, 1.0]) assert.equal(axialExposureS(rot), rot);
});

test('axial dose: CTDIvol at a pitch-equivalent of 1, DLP over the collimation', () => {
  const g = { kv: 120, ma: 300, rotSpeed: 0.5, pitch: 1.375, sfovMM: 500, beamColl: 160 };
  const d = axialDose(g, { coverageMM: 160 });
  const ctdi = ctdiVol({ kv: 120, ma: 300, rotS: 0.5, pitch: 1, phantom: 'body' });
  assert.ok(near(d.ctdiVol, ctdi), 'the helical pitch the group once had does not enter');
  assert.ok(near(d.dlp, ctdi * 16), 'DLP = CTDIvol x 16 cm');
  assert.ok(near(axialDose({ ...g, beamColl: 80 }).dlp, ctdi * 8), 'the collimation is the default coverage');
  assert.equal(d.effMAs, 150);
  // the same 160 mm helically at pitch 1 irradiates an extra rotation's feed at the ends
  const h = groupDose({ ...g, pitch: 1 }, { scanLenMM: 160, feedMMPerRot: 40 });
  assert.ok(near(h.ctdiVol, d.ctdiVol) && h.dlp > d.dlp);
  // the head phantom for a head field, as for every CT dose
  assert.equal(axialDose({ ...g, sfovMM: 250 }).phantom, 'head');
});

test('the wide-cone scout is the 16 cm centred on the landmark, and it is the whole window', () => {
  assert.deepEqual(axialScoutRange(), { start: -80, len: 160 });
  const r = axialScoutRange();
  assert.deepEqual(axialWindow(r.start, r.len), { lo: 0, hi: 1 });
  // on a long helical scout (S120 -> I520) the cone at the landmark is a narrow band
  const w = axialWindow(-120, 640);
  assert.ok(near(w.lo, 40 / 640) && near(w.hi, 200 / 640));
  // a cone parked elsewhere moves its band with it
  const w2 = axialWindow(-120, 640, 100);
  assert.ok(near(w2.lo, 140 / 640) && near(w2.hi, 300 / 640));
});

test('a range fitted to the cone keeps its place: shortened about its centre, slid back inside', () => {
  const maxLen = 160 / 640;                                 // the cone on a 640 mm scout
  // a 320 mm range: cut to 160 mm about its centre
  const a = fitAxialRange(0.25, 0.75, { maxLen });
  assert.ok(near(a.bot - a.top, maxLen) && near((a.top + a.bot) / 2, 0.5));
  // a short range inside the cone is left exactly as it was
  assert.deepEqual(fitAxialRange(0.1, 0.2, { maxLen }), { top: 0.1, bot: 0.2 });
  // in an Axial plan the window is the scout: a range hanging off the end slides back whole
  const b = fitAxialRange(0.8, 1.1, { maxLen: 1, lo: 0, hi: 1 });
  assert.ok(near(b.top, 0.7) && near(b.bot, 1));
  const c = fitAxialRange(-0.2, 0.3, { maxLen: 1, lo: 0, hi: 1 });
  assert.ok(near(c.top, 0) && near(c.bot, 0.5));
  // never longer than the window itself
  const d = fitAxialRange(-0.5, 1.5, { maxLen: 5, lo: 0, hi: 1 });
  assert.ok(near(d.top, 0) && near(d.bot, 1));
});

test('the axial couch stands still: no feed, every slice in the same rotation, photons at pitch 1', async () => {
  const { couchSpeedMMps, sliceTime, photonsFor } = await import('../src/ct.js');
  const base = { ma: 300, rotSpeed: 0.5, pitch: 1.375, kv: 120, beamColl: 160, detRows: 256, recons: [{ thk: 5 }] };
  const axial = { ...base, scanType: 'axial' }, helical = { ...base, scanType: 'helical' };
  const pos = [-80, -40, 0, 40, 80];
  assert.equal(couchSpeedMMps(axial), 0);
  assert.deepEqual(pos.map((_, i) => sliceTime(axial, pos, i, 12.5)), [12.5, 12.5, 12.5, 12.5, 12.5]);
  // the helical group with the same settings still travels: 1.375 x 160 mm per 0.5 s rotation
  assert.ok(near(couchSpeedMMps(helical), 440));
  assert.ok(near(sliceTime(helical, pos, 4, 12.5), 12.5 + 160 / 440));
  // the noise follows the dose: an axial rotation's photons are pitch 1's, whatever pitch it carries
  const geo = { m: { nAngles: 288 } };
  assert.ok(near(photonsFor(axial, geo), photonsFor({ ...helical, pitch: 1 }, geo)));
});
