// DXA analysis. Every rule here was got wrong at least once and corrected against a reading
// from a technologist: these tests are those corrections, written down.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scores, diagnosis, classify, priorScan, ageMean, REF, hipDiagnosis, findLevels, scanPlan, SCAN, REGIONS, previousOf, seriesOf, headline } from '../src/dxa.js';

// ---------------------------------------------------------------- scoring
test('T compares against a young adult, so it does not depend on age', () => {
  for (const site of ['spine', 'neck', 'total']) {
    const a = scores(0.9, site, 'f', 35).T, b = scores(0.9, site, 'f', 80).T;
    assert.equal(a, b, `${site}: T at 35 vs 80`);
  }
});

test('Z equals T until bone loss begins, then sits above it', () => {
  assert.equal(scores(0.9, 'spine', 'f', 35).Z, scores(0.9, 'spine', 'f', 35).T);
  const old = scores(0.8, 'spine', 'f', 75);
  assert.ok(old.Z > old.T, `at 75 the age-matched mean is lower, so Z ${old.Z.toFixed(2)} > T ${old.T.toFixed(2)}`);
  assert.ok(ageMean('spine', 'f', 75) < REF.spine.f.yMean);
});

test('WHO bands: normal >= -1.0, osteopenia -1.0..-2.5, osteoporosis <= -2.5', () => {
  assert.equal(diagnosis(-1.0), 'Normal');
  assert.equal(diagnosis(-1.01), 'Osteopenia');
  assert.equal(diagnosis(-2.49), 'Osteopenia');
  assert.equal(diagnosis(-2.5), 'Osteoporosis');
});

test('the hip has two zones, each scored against its own reference', () => {
  assert.ok(REF.total.f.yMean > REF.neck.f.yMean, 'the neck is the thinner of the two');
  assert.deepEqual(Object.keys(REF).sort(), ['hip', 'neck', 'radius33', 'spine', 'total'], 'and no other part of the hip is scored');
});

// ---------------------------------------------------------------- hip diagnosis
const bmdForT = (site, T, sex = 'f') => REF[site][sex].yMean + T * REF[site][sex].ySD;
const hipRois = (neckT, totalT) => [
  { label: 'Neck', bmd: bmdForT('neck', neckT), area: 5, bmc: 4 },
  { label: 'Total', bmd: bmdForT('total', totalT), area: 38, bmc: 33 },
];

test('hip: a low neck decides, even when the total hip is normal', () => {
  // the exact case measured on a real scan at 4 % mineral loss — the old code said Normal
  const h = hipDiagnosis(hipRois(-1.10, -0.93), 'f', 62);
  assert.equal(h.site, 'femoral neck');
  assert.equal(h.dx, 'Osteopenia');
  assert.ok(Math.abs(h.T + 1.10) < 1e-9);
  assert.ok(Math.abs(h.totT + 0.93) < 1e-9, 'the total row keeps its own T');
});

test('hip: when the total hip is lower, it decides', () => {
  const h = hipDiagnosis(hipRois(-0.5, -2.7), 'f', 62);
  assert.equal(h.site, 'total hip');
  assert.equal(h.dx, 'Osteoporosis');
});

test('hip: the headline area and BMD stay on the total hip, whichever site decides', () => {
  const h = hipDiagnosis(hipRois(-2.0, -0.5), 'f', 62);
  assert.equal(h.area, 38);
  assert.ok(Math.abs(h.mean - bmdForT('total', -0.5)) < 1e-12);
});

test('under 50 the report classifies on Z, per ISCD; from 50 on T', () => {
  // a 40-year-old with T -2.7 was being called osteoporotic on T alone
  const young = classify(-2.7, -1.5, 40);
  assert.equal(young.by, 'Z');
  assert.equal(young.label, 'Within expected range for age');
  assert.equal(classify(-2.7, -2.0, 40).label, 'Below expected range for age');
  assert.equal(classify(-2.7, -1.99, 49).label, 'Within expected range for age');
  const old = classify(-2.7, -1.5, 50);
  assert.equal(old.by, 'T');
  assert.equal(old.label, 'Osteoporosis');
});

test('hip under 50: the deciding site is the lower Z, and the banner is Z-based', () => {
  const h = hipDiagnosis(hipRois(-0.5, -2.7), 'f', 35);
  assert.equal(h.site, 'total hip');
  assert.ok(/expected range for age/.test(h.dx), h.dx);
});

// ---------------------------------------------------------------- serial scans
test('serial change compares with the previous scan of the same site', () => {
  // newest first: spine, femur, spine. The newest spine was showing no change at all because
  // the scan filed just before it was a femur.
  const list = [{ region: 'spine', mean: 0.95 }, { region: 'femur', mean: 0.80 }, { region: 'spine', mean: 1.00 }];
  assert.equal(priorScan(list, 0), list[2]);
  assert.equal(priorScan(list, 1), null);
  assert.equal(priorScan(list, 2), null);
});
test('and of the same patient', () => {
  const list = [{ region: 'spine', who: 'A' }, { region: 'spine', who: 'B' }, { region: 'spine', who: 'A' }];
  assert.equal(priorScan(list, 0), list[2]);
  assert.equal(priorScan(list, 1), null);
});

test('the study compared with is the last one of the same patient at the same site', () => {
  const st = (region, id) => ({ region, patient: { id } }), list = [st('spine', 'A'), st('hipL', 'A'), st('spine', 'B'), st('spine', 'A')], [now, hip, other, old] = list;
  assert.equal(previousOf(now, list), old); assert.equal(previousOf(other, list), null); assert.equal(previousOf(hip, list), null); assert.deepEqual(seriesOf(now, list), [now, old]);
});

// ---------------------------------------------------------------- L1-L4 on a synthetic spine
/* A lumbar window built to contain each trap the old finder fell into:
   - bodies 3.6 cm apart with lucent discs, but POSTERIOR ELEMENTS either side that are
     continuous through the disc level (they filled the dips when integrated across);
   - a head-to-foot taper bigger than the disc modulation;
   - a bone floor across the whole field (ribs/iliac wings) that blew out a 45 %-of-peak column;
   - L5 inside the window below L4, so counting four up from the bottom mislabels everything.
   The crest is placed at the L4/L5 disc, as anatomy places it. */
function syntheticSpine() {
  const px = 0.12, nx = 117, nz = 200, z0 = -17.16;
  const mid = 58, period = 30, discs = [10, 40, 70, 100, 130, 160, 190];
  const bmd = new Float32Array(nx * nz);
  for (let r = 0; r < nz; r++) {
    const taper = 1.3 - 0.5 * r / nz;
    const inDisc = discs.some((d) => Math.abs(r - d) <= 2);
    for (let c = 0; c < nx; c++) {
      const dx = Math.abs(c - mid);
      // the lateral floor: iliac wings low in the window, ribs high, nothing at the waist —
      // which is the real shape (and how the crest is found). Present on ~55 % of rows — the
      // off-landmark case where the floor rose past a flat 45 %-of-peak cut and the "spine
      // column" grew to the whole field.
      const lateralBone = r < 60 || r > 150;
      let v = lateralBone ? 0.35 : 0.05;
      if (dx < 15) v = inDisc ? 0.30 : 1.25;                // vertebral body, lucent disc
      else if (dx < 27) v = 0.85;                           // posterior elements: NO disc dip
      bmd[r * nx + c] = v * taper;
    }
  }
  const crestRow = 40;
  const sc = { nx, nz, px, z0, x0: -7, region: 'spine', dirSup: 1, crestCm: z0 + (crestRow + 0.5) * px };
  return { sc, bmd, discs, period };
}

test('L1-L4: cuts land on the disc spaces and L4 sits above the crest', () => {
  const { sc, bmd } = syntheticSpine();
  const lv = findLevels(sc, bmd);
  const byLabel = Object.fromEntries(lv.rois.map((r) => [r.label, r]));
  const expect = { L4: [40, 70], L3: [70, 100], L2: [100, 130], L1: [130, 160] };
  for (const [lab, [a, b]] of Object.entries(expect)) {
    assert.ok(byLabel[lab], `${lab} found`);
    assert.ok(Math.abs(byLabel[lab].a - a) <= 2 && Math.abs(byLabel[lab].b - b) <= 2,
      `${lab} ${byLabel[lab].a}->${byLabel[lab].b}, expected ${a}->${b}`);
  }
});

test('L1-L4: the spine column does not blow out to the whole field', () => {
  const { sc, bmd } = syntheticSpine();
  const [a, b] = findLevels(sc, bmd).col;
  const widthCm = (b - a + 1) * sc.px;
  assert.ok(widthCm < 8, `column ${widthCm.toFixed(2)} cm wide — the field is 14`);
});

test('L1-L4: the period is found once, from all the discs together', () => {
  const { sc, bmd } = syntheticSpine();
  assert.ok(Math.abs(findLevels(sc, bmd).period * sc.px - 3.6) < 0.15);
});

// (the hip's zones, on a real hip: dxaZones.test.js)
test('the scan runs as the Loonar does: 2.4 cm steps between passes, 30 s a site', () => {
  for (const r of ['spine', 'hipL', 'hipR']) {
    const p = scanPlan(r);
    assert.ok(Math.abs(p.passes * p.passS - 30) < 1e-9, `${r}: ${p.passes} passes of ${p.passS} s`);
    assert.ok(Math.abs(p.stepCm * p.passes - REGIONS[r].wz) < 1e-9, `${r}: the passes cover the field`);
    assert.ok(Math.abs(p.stepCm - SCAN.STEP_CM) < 0.3, `${r}: steps of about the fan's footprint: ${p.stepCm}`);
  }
  assert.equal(scanPlan('spine').passes, 10);
  // the 4.5 degree fan, some 35 cm from the focus at the patient, is 2.75 cm long: the steps overlap it
  assert.ok(SCAN.STEP_CM < 2 * 35 * Math.tan((4.5 / 2) * Math.PI / 180));
});

test('a hip\'s BMD is never written beside the other site\'s T-score', () => {
  const h = hipDiagnosis(hipRois(-2.7, -0.5), 'f', 62), line = headline(h);
  assert.equal(h.site, 'femoral neck'); assert.ok(h.T < -2.6);              // the neck classifies it
  assert.equal(line.bmd, h.mean); assert.ok(Math.abs(line.T - scores(h.mean, 'total', 'f', 62).T) < 1e-9);
  assert.deepEqual(headline({ mean: 0.8, T: -2, Z: -1 }), { bmd: 0.8, T: -2, Z: -1 });   // a spine has the one
});
