// DXA: only the bone is counted, and what happens when something else lies over it. The real torso, the
// real tracer: metal, cement, a crushed vertebra, arthritis, tablets and barium, on their levels.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { VoxelPhantom, eulerMatrix } from '../src/core/voxelPhantom.js';
import { segmentFemur, poseFemurs } from '../src/core/limbPose.js';
import { skinPoint } from '../src/core/palpation.js';
import { scanPhantom, decompose, analyse, measure, findLandmarks, rezone, score, scores, refOf, spineSite, oddLevels, pairOf, judge, ageMean, REF, ARTIFACTS, ONE } from '../src/dxa.js';
import { boneMap, compareZones, copyZones, fillPolygon, spineSpan, vertebrae, INC, EXC } from '../src/core/dxaZones.js';
import { REACH, overlay, seen, spoils } from '../src/core/dxaArtifacts.js';
import { makeIntake, WORN } from '../src/dxaIntake.js';

const dir = new URL('../public/models/chestabdopelvis/chestabdopelvis', import.meta.url);
const hdr = JSON.parse(readFileSync(new URL(dir.href + '.model.json'), 'utf8'));
const CAP = { dims: hdr.dims, vs: hdr.spacing.map((s) => s / 10), data: new Uint8Array(readFileSync(new URL(dir.href + '.mat.bin'))) };
const json = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url), 'utf8'));
const LM = json('../src/data/landmarks.json').chestabdopelvis, PALP = json('../src/data/palpation.json');
let turned = null; const legs = () => (turned ||= poseFemurs(CAP, [LM.femoralHeadL, LM.femoralHeadR].map((h) => segmentFemur(CAP, h)), 20, LM.femoralHeadL.anteriorY || 1));
const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} vs ${b}`);
const WHO = { sex: 'f', age: 60 };
function study(region, { art = null, dz = 0, dx = 0, yaw = 0, loss = 0.2 } = {}) {
  const hip = region !== 'spine', ph = new VoxelPhantom({ ...CAP, data: hip ? legs() : CAP.data }, [0, 0, 0], [false, false, false], yaw ? eulerMatrix(0, yaw * Math.PI / 180, 0) : null);
  const lm = findLandmarks(ph), t = hip && lm.troch.L, z = hip ? t.zCm - lm.dirSup * 8.89 : lm.crestCm - lm.dirSup * 4.46;
  const sc = scanPhantom(ph, { region, loss, headZ: z + dz, crossX: (hip ? -(t.x + 2.54) : 0) + dx, art });
  sc.bmdMap = decompose(sc).bmd; sc.rois = measure(sc, sc.bmdMap, analyse(sc, sc.bmdMap).rois); return score(sc, WHO);
}
const roi = (sc, l) => sc.rois.find((r) => r.label === l), without = (sc, ...l) => { sc.out = l.length ? l : null; rezone(sc); return score(sc, WHO); };
const clean = study('spine');

// ---------------------------------------------------------------- only the bone
test('the sides of the box can stand anywhere off the spine: the BMD does not change', () => {
  // the box's width used to matter: at full width, ribs and the iliac wings brought 1.222 down to 1.127
  for (const loss of [0, 0.2, 0.35]) {
    const sc = study('spine', { loss }), was = sc.mean, area = sc.areaT, { x0, x1 } = sc.zones;
    for (const d of [-6, 4, 12, 200]) { sc.zones.x0 = Math.max(0, x0 - d); sc.zones.x1 = Math.min(sc.nx - 1, x1 + d); rezone(sc); score(sc, WHO); near(sc.mean, was, 1e-9, `BMD, ${d} px wider, loss ${loss}`); near(sc.areaT, area, 1e-9, 'area'); }
    sc.zones.x0 = x0 + 25; rezone(sc); score(sc, WHO); assert.ok(sc.areaT < area - 3, 'a side moved into the bone does cut it');
  }
});
test('what is counted is bone, in one piece with its vertebra: no rib, no transverse process, no iliac wing', () => {
  const bone = boneMap(clean, clean.bmdMap), V = vertebrae(clean, clean.bmdMap);
  for (const r of clean.rois) for (let row = r.a; row < r.b; row++) {
    let a = Infinity, b = -1, n = 0; for (let c = 0; c < clean.nx; c++) if (r.mask[row * clean.nx + c]) { a = Math.min(a, c); b = Math.max(b, c); n++; assert.ok(bone[row * clean.nx + c] && V[row * clean.nx + c]); }
    const w = (b - a + 1) * clean.px; assert.ok(w > 3 && w < 6.6, `${r.label}, row ${row}: ${w.toFixed(1)} cm across`);
  }
});
test('four vertebrae of a plausible size, each near its own reference', () => {
  for (const r of clean.rois) assert.ok(r.area > 13 && r.area < 23, `${r.label} ${r.area}`);
  assert.deepEqual(oddLevels(clean.rois, 'f', 60).odd, []); assert.ok(oddLevels(clean.rois, 'f', 60).most < 0.7);
});

// ---------------------------------------------------------------- the references of the levels
test('the four levels\' references make the one of L1-L4, and a subset has its own', () => {
  for (const s of ['f', 'm']) {
    near(refOf('L1,L2,L3,L4', s).yMean, REF.spine[s].yMean, 1e-9, s); assert.equal(spineSite(['L1', 'L2', 'L3', 'L4']), 'spine');
    assert.ok(refOf('L2,L3,L4', s).yMean > REF.spine[s].yMean && refOf('L1,L2', s).yMean < REF.spine[s].yMean);
    assert.ok(refOf('L1', s).yMean < refOf('L2', s).yMean && refOf('L3', s).yMean < refOf('L4', s).yMean);
  }
  near(ageMean('L1,L2,L4', 'f', 70) / refOf('L1,L2,L4', 'f').yMean, ageMean('spine', 'f', 70) / REF.spine.f.yMean, 0.02, 'and falls with age as the whole does');
});
test('leaving a sound vertebra out hardly moves the T-score, though it moves the BMD', () => {
  const all = clean.T;
  for (const l of ['L1', 'L4']) { without(clean, l); assert.ok(Math.abs(clean.T - all) < 0.25, `${l}: ${clean.T.toFixed(2)} vs ${all.toFixed(2)}`); assert.ok(Math.abs(scores(clean.mean, 'spine', 'f', 60).T - clean.T) > 0.2, 'against L1-L4 it would be wrong'); }
  without(clean);
});
test('the levels are named as a report names them', () => {
  assert.equal(spineSpan(['L3', 'L1', 'L2']), 'L1–L3'); assert.equal(spineSpan(['L4', 'L1', 'L2']), 'L1, L2, L4'); assert.equal(spineSpan(['L2']), 'L2'); assert.equal(spineSpan([]), '');
  assert.equal(without(clean, 'L3').span, 'L1, L2, L4'); assert.equal(without(clean).span, 'L1–L4');
});
test('one vertebra is no diagnosis; two are', () => {
  const sc = study('spine'); assert.equal(without(sc, 'L1', 'L2', 'L3').dx, ONE); assert.ok(sc.nodx); assert.notEqual(without(sc, 'L1', 'L2').dx, ONE); assert.equal(sc.nodx, false);
});

// ---------------------------------------------------------------- what lies over it
const SPINE = Object.keys(ARTIFACTS).filter((k) => !ARTIFACTS[k].hip);
test('each lies on its own levels however the patient lies, and the lines stay on the discs', () => {
  for (const o of [{}, { dz: 1.5, dx: -1.5, yaw: 2 }, { dz: -1.5, dx: 1.5 }, { yaw: -2 }]) {
    const ref = study('spine', o);
    for (const k of SPINE) {
      const sc = study('spine', { ...o, art: [k] }), on = ARTIFACTS[k].levels; assert.deepEqual(sc.zones.labels, ['L4', 'L3', 'L2', 'L1'], k);
      for (const r of sc.rois) { const c = roi(ref, r.label), ch = r.bmd / c.bmd - 1; if (on.includes(r.label)) continue; assert.ok(Math.abs(ch) < 0.03, `${k} ${JSON.stringify(o)}: ${r.label} is not its level and changed by ${(100 * ch).toFixed(1)} %`); }
      assert.ok(on.some((l) => roi(sc, l).bmd / roi(ref, l).bmd > 1.05), `${k}: it raises its own level`);
      if (k !== 'crush') ref.zones.cuts.forEach((c, i) => assert.ok(Math.abs(sc.zones.cuts[i] - c) <= 4, `${k}: line ${i} moved ${sc.zones.cuts[i] - c} px`));
    }
  }
});
test('turned as well as off the mark, the lines are seldom wrong', () => {
  // 10 of 96; before bright things were capped it was 33, arthritis among them
  let bad = 0, n = 0; for (const yaw of [2, -2, 4, -4]) for (const dz of [0, 1.5, -1.5]) for (const k of SPINE) { const sc = study('spine', { yaw, dz, dx: dz * yaw / 4, loss: 0.3, art: [k] }); n++; bad += clean.zones.cuts.slice(0, k === 'crush' ? 3 : 5).some((c, i) => Math.abs(sc.zones.cuts[i] - (c - dz / sc.px)) > 5); }
  assert.ok(bad <= 0.12 * n, `${bad} of ${n}`);
});
test('it reads too dense, and left out the rest is as it was', () => {
  for (const k of ['rods', 'cement', 'crush', 'arthritis', 'buckle', 'piercing']) {
    const sc = study('spine', { art: [k] }), with_ = sc.T, truth = without(clean, ...ARTIFACTS[k].levels).T; assert.ok(with_ > clean.T - 0.4);
    assert.deepEqual(oddLevels(sc.rois, 'f', 60).odd, ARTIFACTS[k].levels, `${k}: the 1.0 T rule finds it`);
    assert.ok(Math.abs(without(sc, ...ARTIFACTS[k].levels).T - truth) < 0.12, `${k}: ${sc.T.toFixed(2)} vs ${truth.toFixed(2)}`); assert.deepEqual(oddLevels(sc.rois, 'f', 60).odd, []);
  }
  without(clean);
});
test('with two of them spoilt, it is those two that are named, not the sound ones between', () => {
  for (const [art, want] of [[['cement', 'piercing'], ['L1', 'L3']], [['rods', 'cement'], ['L1', 'L4']], [['crush', 'piercing'], ['L1', 'L3']], [['rods', 'buckle'], ['L4']]]) assert.deepEqual(oddLevels(study('spine', { art }).rois, 'f', 60).odd.sort(), want, art.join(' and '));
  const r = (...T) => ['L1', 'L2', 'L3', 'L4'].map((label, i) => ({ label, site: label, bmd: refOf(label, 'f').yMean + T[i] * refOf(label, 'f').ySD })), odd = (...T) => oddLevels(r(...T), 'f', 60).odd;
  assert.deepEqual(odd(0, 0.9, 1.8, 2.7), [], 'a steady rise is within the rule'); assert.deepEqual(odd(0, 0, 3, 3), ['L3', 'L4'], 'the denser half'); assert.deepEqual(odd(-3, 0, 0, 0), ['L1']); assert.deepEqual(oddLevels([], 'f', 60).odd, []);
});
test('a crushed vertebra is shorter and denser, with the mineral it had', () => {
  const sc = study('spine', { art: ['crush'] }), a = roi(clean, 'L1'), b = roi(sc, 'L1');
  near((b.b - b.a) / (a.b - a.a), 0.8, 0.12, 'height'); assert.ok(b.bmd / a.bmd > 1.12); near(b.bmc / a.bmc, 1.1, 0.13, 'mineral');
});
test('a screw seen end on is past the detector\'s reach, and black; the rod between them is white', () => {
  const sc = study('spine', { art: ['rods'] }), max = Math.max(...roi(clean, 'L4').mask.reduce((l, m, k) => (m ? [Math.max(l[0], clean.bmdMap[k])] : l), [0]));
  let black = 0, white = 0; for (let k = 0; k < sc.over.length; k++) if (sc.over[k]) { if (sc.bmdMap[k] < 0.05) { black++; assert.equal(sc.lo[k], REACH); assert.ok(sc.hi[k] > 11); } else if (sc.bmdMap[k] > max) white++; }
  assert.ok(black > 60 && white > 150, `${black} black, ${white} white`); assert.ok(Math.max(...clean.lo) < REACH, 'a patient alone is within it'); assert.equal(clean.over, null);
});
test('coins in the pocket are over the hip and not over the spine; the neck is clear of them', () => {
  const a = study('hipL'), b = study('hipL', { art: ['coins'] }); near(roi(b, 'Neck').bmd / roi(a, 'Neck').bmd, 1, 0.01, 'neck'); assert.ok(roi(b, 'Total').bmd > 1.5 * roi(a, 'Total').bmd);
  assert.equal(study('spine', { art: ['coins'] }).over.some(Boolean), false);
});
test('what a study still counts that it should not', () => {
  const e = (art, out = []) => ({ region: 'spine', art, rois: ['L1', 'L2', 'L3', 'L4'].map((label) => ({ label, out: out.includes(label) })) }), s = (...a) => spoils(e(...a)).map((x) => `${x.k} ${x.levels}`);
  assert.deepEqual(s(['rods', 'buckle']), ['rods L4', 'buckle L4']); assert.deepEqual(s(['rods'], ['L4']), []); assert.deepEqual(s(['coins']), []); assert.deepEqual(s(null), []);
  assert.deepEqual(spoils({ region: 'hipL', art: ['coins', 'rods'], rois: [{ label: 'Neck' }, { label: 'Total' }] }).map((x) => x.k), ['coins']);
});
test('where they are drawn on the patient is where the scan finds them', () => {
  const L = { L4: [0, 3], L3: [3, 7], L2: [7, 11], L1: [11, 14] };
  for (const up of [1, -1]) { const l = up > 0 ? L : Object.fromEntries(Object.entries(L).map(([k, v]) => [k, v.map((q) => -q)])); for (const k of ['buckle', 'piercing']) { const [p] = seen([k], l), o = overlay([k], l, up); assert.ok(k === 'buckle' ? o.over(p.x - 2, p.z) : o.over(p.x, p.z), k); } }
  assert.deepEqual(seen(['rods', 'coins'], L), [], 'nothing is shown of what cannot be seen'); assert.equal(overlay([], L, 1), null);
});

// ---------------------------------------------------------------- comparing without a level
test('a level left out of either study is left out of the comparison', () => {
  const a = study('spine', { loss: 0.1 }), b = study('spine', { loss: 0.15, art: ['rods'] }); assert.ok(compareZones(b, a).rows.find((r) => r.sum).bmd > 5, 'the screws read as a gain');
  without(b, 'L4'); const c = compareZones(b, a), sum = c.rows.find((r) => r.sum); assert.equal(sum.label, 'L1–L3'); const z = without(study('spine', { loss: 0.15 }), 'L4'); near(sum.bmd, compareZones(z, a).rows.find((r) => r.sum).bmd, 0.15, 'the bone lost, as without the screws'); assert.ok(sum.bmd < -4); assert.ok(c.checks.find((k) => k.label === 'Same levels').ok && !c.rescan);
  const e = (s) => ({ region: 'spine', mean: s.mean, span: s.span, rois: s.rois }), p = pairOf(e(b), e(a)); assert.equal(p.span, 'L1–L3'); assert.equal(p.same, false); near(100 * (p.cur / p.prev - 1), sum.bmd, 1e-6, 'and the report says the same');
  assert.equal(pairOf(e(a), e(a)).same, true); without(a, 'L1', 'L2', 'L3'); assert.equal(pairOf(e(b), e(a)), null, 'nothing in common');
  assert.ok(!compareZones(b, a).ok); without(a, 'L1', 'L2'); assert.equal(pairOf(e(b), e(a)), null, 'L3 alone is no comparison'); assert.ok(!compareZones(b, a).ok);
});
test('zones of the same size are not comparable while screws are counted in one of them', () => {
  const a = study('spine', { loss: 0.1 }), b = study('spine', { loss: 0.12, art: ['rods'] }); assert.ok(compareZones(b, a).ok, 'by their sizes alone they are');
  for (const [x, y] of [[b, a], [a, b]]) { const c = judge(x, y, 'f', 60); assert.equal(c.ok, false); assert.deepEqual(c.fix, ['Leave L4 out']); }
  without(b, 'L4'); assert.ok(judge(b, a, 'f', 60).ok && judge(a, b, 'f', 60).ok);
  const h = study('hipL'); assert.ok(judge(h, h, 'f', 60).ok, 'a hip has no levels');
});
test('copying the last zones leaves out what either study left out', () => {
  const a = without(study('spine'), 'L1'), b = without(study('spine', { dz: 0.5 }), 'L4'); assert.deepEqual(copyZones(b, b.bmdMap, a).out, ['L1', 'L4']); b.out = null; a.out = null; assert.equal(copyZones(b, b.bmdMap, a).out, null);
});

// ---------------------------------------------------------------- the polygon
const grid = (nx = 40, nz = 30) => ({ nx, nz, paint: null }), count = (s, h) => s.paint.reduce((n, v) => n + (v === h), 0);
test('a polygon fills everything inside it, whichever way it is drawn', () => {
  const s = grid(); assert.ok(fillPolygon(s, [[4.5, 4.5], [14.5, 4.5], [14.5, 9.5], [4.5, 9.5]], INC)); assert.equal(count(s, INC), 50); assert.equal(s.paint[5 * 40 + 5], INC); assert.equal(s.paint[10 * 40 + 5], 0);
  const t = grid(); fillPolygon(t, [[4.5, 9.5], [14.5, 9.5], [14.5, 4.5], [4.5, 4.5]], INC); assert.deepEqual([...t.paint], [...s.paint]);
  // a C: the notch stays out
  const c = grid(); fillPolygon(c, [[2, 2], [20, 2], [20, 6], [8, 6], [8, 14], [20, 14], [20, 18], [2, 18]], EXC); assert.equal(c.paint[10 * 40 + 14], 0); assert.equal(c.paint[10 * 40 + 5], EXC); assert.equal(c.paint[4 * 40 + 14], EXC);
});
test('it erases too, runs off the picture without harm, and needs three points', () => {
  const s = grid(); fillPolygon(s, [[-10, -10], [60, -10], [60, 60], [-10, 60]], EXC); assert.equal(count(s, EXC), 1200); fillPolygon(s, [[0, 0], [10, 0], [0, 10]], 0); assert.ok(count(s, EXC) < 1160 && s.paint[41] === 0);
  assert.equal(fillPolygon(grid(), [[1, 1], [9, 9]], INC), false); assert.equal(fillPolygon(s, [[20, 20], [30, 20], [30, 29]], EXC), false, 'nothing changed: nothing to undo');
  // a star drawn in one line fills to its middle
  const star = grid(60, 60); fillPolygon(star, [0, 2, 4, 1, 3].map((k) => [30 + 24 * Math.sin(k * 1.2566), 30 + 24 * Math.cos(k * 1.2566)]), INC); assert.equal(star.paint[30 * 60 + 30], INC);
});
test('on a scan: excluded bone is not counted, included area is', () => {
  const sc = study('spine'), r = roi(sc, 'L2'), a = r.area, box = [[r.x0 + 20, r.a + 5], [r.x0 + 40, r.a + 5], [r.x0 + 40, r.b - 5], [r.x0 + 20, r.b - 5]]; fillPolygon(sc, box, EXC); rezone(sc); assert.ok(roi(sc, 'L2').area < a - 2); fillPolygon(sc, box, 0); rezone(sc); near(roi(sc, 'L2').area, a, 1e-9, 'given back');
  fillPolygon(sc, [[r.x0, r.a + 5], [r.x0 + 5, r.a + 5], [r.x0 + 5, r.b - 5], [r.x0, r.b - 5]], INC); rezone(sc); assert.ok(roi(sc, 'L2').area > a + 1 && roi(sc, 'L2').bmd < r.bmd, 'soft tissue counted brings the BMD down');
});

// ---------------------------------------------------------------- who has them
test('the form says what is in the bone, and nobody writes down a belt', () => {
  const n = {}; for (let s = 1; s <= 3000; s++) {
    const P = makeIntake(s * 7919), a = Object.fromEntries(P.fields.map((f) => [f.key, f.a])); for (const { k, years } of P.art) { n[k] = (n[k] || 0) + 1; assert.ok(ARTIFACTS[k] && years >= 0, k); }
    const has = (k) => P.art.some((q) => q.k === k), text = JSON.stringify(P.fields) + P.verdict.why.join();
    assert.equal(has('crush'), /compression fracture of L1/.test(a.fracture)); assert.equal(has('rods'), /rods and screws/.test(a.surgery)); assert.equal(has('cement'), /cement injected into L1/.test(a.surgery)); assert.equal(has('arthritis'), /steoarthritis/.test(a.conditions));
    assert.equal(has('tablets'), /^Yes/.test(a.calcium)); if (has('barium')) assert.ok(P.verdict.delay); assert.ok(!/belt|buckle|piercing|coin/i.test(text)); assert.ok(P.art.filter((q) => WORN.includes(q.k)).length <= 1);
  }
  for (const k of Object.keys(ARTIFACTS)) assert.ok(n[k] > 40, `${k}: ${n[k]} of 3000`);
});
test('a short fusion leaves enough of the spine to report; a long one does not', () => {
  const s = makeIntake(5, { delay: null, forearm: null, bone: 'rods' }), l = makeIntake(5, { delay: null, forearm: 'fusion', bone: null }); assert.deepEqual(s.verdict.plan, ['spine', 'hip']); assert.match(s.verdict.why.join(), /Screws in L4: leave it out/);
  assert.deepEqual(l.verdict.plan, ['hip', 'forearm']); assert.match(l.verdict.why.join(), /cannot be interpreted/);
  for (const [b, re] of [['cement', /Cement in L1/], ['arthritis', /more than 1\.0 T/]]) assert.match(makeIntake(5, { delay: null, forearm: null, bone: b }).verdict.why.join(), re);
});
test('the patients a seed made before are the same people', () => {
  const P = makeIntake(7919); assert.equal(P.fields.length, 15); assert.equal(makeIntake(7919).name, P.name); for (const o of [{ bone: null, worn: null }, { bone: 'cement', worn: 'coins' }]) { const Q = makeIntake(7919, o); assert.deepEqual([Q.name, Q.id, Q.age, Q.weight, Q.loss, Q.prior], [P.name, P.id, P.age, P.weight, P.loss, P.prior]); }
});

// ---------------------------------------------------------------- the crest's mark
test('the iliac crest is marked at the height of the bone, in the x-ray room and here', () => {
  // coming at it from above, the mark on the skin was 5 cm up the waist
  const vm = (h, d) => ({ dims: h.dims, spacingMM: h.spacing, data: d });
  for (const [k, v] of Object.entries(PALP.chestabdopelvis)) if (/^iliacCrest/.test(k)) { const p = skinPoint(vm(hdr, CAP.data), [false, false, false], [v.x, v.y, v.z], v.dir); near(p[2], v.z, 0.5, k); assert.ok(p[1] > v.y + 2 && Math.abs(p[0]) > Math.abs(v.x) + 2, `${k}: on the front of the flank`); }
  for (const k of ['iliacCrestR', 'iliacCrestL']) assert.equal(PALP.pediatric[k].dir[2], 0, `${k}, the child`);
});
