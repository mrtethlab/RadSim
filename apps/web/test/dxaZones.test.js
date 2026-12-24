// The DXA zones on the real torso, through the full tracer: found, moved, painted, compared.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { VoxelPhantom, eulerMatrix } from '../src/core/voxelPhantom.js';
import { segmentFemur, poseFemurs } from '../src/core/limbPose.js';
import { scanPhantom, decompose, analyse, measure, findLandmarks, rezone, score } from '../src/dxa.js';
import { autoZones, boneMap, brush, compareZones, copyZones, cutOff, dragZone, gripAt, grips, stroke, zoneRois, INC, EXC, LIMIT } from '../src/core/dxaZones.js';
import { medialOf, headOf } from '../src/core/dxaFemur.js';
import { priorVisit, makeIntake } from '../src/dxaIntake.js';

const dir = new URL('../public/models/chestabdopelvis/chestabdopelvis', import.meta.url);
const hdr = JSON.parse(readFileSync(new URL(dir.href + '.model.json'), 'utf8'));
const CAP = { dims: hdr.dims, vs: hdr.spacing.map((s) => s / 10), data: new Uint8Array(readFileSync(new URL(dir.href + '.mat.bin'))) };
const LM = JSON.parse(readFileSync(new URL('../src/data/landmarks.json', import.meta.url), 'utf8')).chestabdopelvis;
const femurs = [LM.femoralHeadL, LM.femoralHeadR].map((h) => segmentFemur(CAP, h)), posed = { 0: CAP.data };
const legs = (deg) => (posed[deg] ||= poseFemurs(CAP, femurs, deg, LM.femoralHeadL.anteriorY || 1));
const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} vs ${b}`);

/* A study as the console makes it, `dz` and `dx` off the mark, the patient turned by `yaw`. */
function study(region, { dz = 0, dx = 0, yaw = 0, deg = 20, loss = 0 } = {}) {
  const hip = region !== 'spine', ph = new VoxelPhantom({ ...CAP, data: legs(hip ? deg : 0) }, [0, 0, 0], [false, false, false], yaw ? eulerMatrix(0, yaw * Math.PI / 180, 0) : null);
  const lm = findLandmarks(ph), t = hip && lm.troch[region === 'hipL' ? 'L' : 'R'], lat = hip ? (region === 'hipL' ? -1 : 1) * (t.x + 2.54) : 0;
  const z = hip ? t.zCm - lm.dirSup * 3.5 * 2.54 : lm.crestCm - lm.dirSup * (7 - 2.54);
  const sc = scanPhantom(ph, { region, loss, headZ: z + dz, crossX: lat + dx });
  sc.bmdMap = decompose(sc).bmd; sc.rois = measure(sc, sc.bmdMap, analyse(sc, sc.bmdMap).rois);
  return score(sc, { sex: 'f', age: 60 });
}
const roi = (sc, l) => sc.rois.find((r) => r.label === l);

// ---------------------------------------------------------------- the lumbar levels
// the discs, measured in the volume itself on the mid-line (cm from its middle): L4-5 up to T12-L1
const DISCS = { L4: [-5.3, -1.8], L3: [-1.8, 1.8], L2: [1.8, 5.6], L1: [5.6, 9.1] };
test('L1-L4: wherever the laser is within its tolerance, every line falls on its disc', () => {
  // stepping down from the top at one spacing, the boxes slid by up to 22 mm: 53 of 126 positions
  let worst = 0;
  for (const dz of [-2, -1, 0, 1, 2]) for (const dx of [-2, 0, 2]) for (const yaw of [-2, 2]) {
    const sc = study('spine', { dz, dx, yaw });
    assert.deepEqual(sc.zones.labels, ['L4', 'L3', 'L2', 'L1'], `laser ${dz}, ${dx} cm, turned ${yaw}`);
    for (const r of sc.rois) for (const [row, want] of [[r.a, DISCS[r.label][0]], [r.b, DISCS[r.label][1]]]) worst = Math.max(worst, Math.abs(sc.z0 + row * sc.px - want));
  }
  assert.ok(worst < 0.4, `the worst line is ${(worst * 10).toFixed(1)} mm off its disc`);
});
test('a vertebra out of the picture is missed out, not another one called by its name', () => {
  const sc = study('spine', { dz: 6 });
  assert.deepEqual(sc.zones.labels, ['L3', 'L2', 'L1']);
  near(sc.z0 + roi(sc, 'L3').a * sc.px, DISCS.L3[0], 0.4, 'L3 is still L3');
  assert.match(cutOff(sc, sc.bmdMap)[0].text, /L4 cut off at the bottom/);
  assert.deepEqual(cutOff(study('spine'), study('spine').bmdMap), [], 'and on the mark nothing is cut off');
  assert.match(cutOff(study('spine', { dz: -8 }), study('spine', { dz: -8 }).bmdMap).map((c) => c.text).join(), /L1.*cut off at the top/);
});

// ---------------------------------------------------------------- the hip
test('the hip has the femoral neck and the total hip, and no other zone', () => {
  for (const side of ['hipL', 'hipR']) assert.deepEqual(study(side).rois.map((r) => r.label), ['Neck', 'Total']);
});
test('the total hip is the neck and everything out past it: the head is never in it', () => {
  for (const side of ['hipL', 'hipR']) {
    const sc = study(side), N = sc.zones.neck, T = roi(sc, 'Total').mask, n = roi(sc, 'Neck').mask, ball = side === 'hipL' ? LM.femoralHeadL : LM.femoralHeadR, H = headOf(sc);
    near(sc.x0 + (H.c[0] + 0.5) * sc.px, ball.x, 0.3, 'the head, found from the arm\'s landmark'); near(sc.z0 + (H.c[1] + 0.5) * sc.px, ball.z, 0.3, 'and its height');
    for (let k = 0; k < T.length; k++) {
      if (n[k]) assert.ok(T[k], 'the neck is part of the total');
      if (!T[k]) continue;
      const c = k % sc.nx, r = (k / sc.nx) | 0, along = (c - N.c[0]) * N.n[0] + (r - N.c[1]) * N.n[1];
      assert.ok(along >= -N.len / 2 - 1e-6, 'nothing on the head side of the neck box');
      // (the ball itself, off the volume: 2.2 cm in radius about the measured centre. The box's edge may
      // graze its rim, by under half a centimetre; it used to run 8 mm into it)
      assert.ok(Math.hypot(sc.x0 + (c + 0.5) * sc.px - ball.x, sc.z0 + (r + 0.5) * sc.px - ball.z) > ball.r - 0.45, `${side}: nothing of the head`);
    }
    // adults: a neck box of about 5 cm2, a total hip of 30 to 45
    assert.ok(roi(sc, 'Neck').area > 4.5 && roi(sc, 'Neck').area < 6.8 && roi(sc, 'Total').area > 32 && roi(sc, 'Total').area < 46, `${side}: ${roi(sc, 'Neck').area.toFixed(1)}, ${roi(sc, 'Total').area.toFixed(1)}`);
    assert.ok(Math.sign(N.n[0]) === -medialOf(side), 'the neck runs outward');
  }
});
test('scanned again within the tolerance, the neck repeats to 3 % and the total hip to 2 %', () => {
  const a = study('hipL');
  for (const o of [{ dz: -1 }, { dz: 1 }, { dx: 1 }, { dx: -2, dz: -2 }, { yaw: 2 }, { yaw: -2 }, { deg: 17 }, { deg: 23 }]) {
    const b = study('hipL', o);
    assert.ok(Math.abs(roi(b, 'Neck').bmd / roi(a, 'Neck').bmd - 1) < 0.03, `${JSON.stringify(o)}: neck ${roi(b, 'Neck').bmd.toFixed(3)} vs ${roi(a, 'Neck').bmd.toFixed(3)}`);
    assert.ok(Math.abs(roi(b, 'Total').bmd / roi(a, 'Total').bmd - 1) < 0.02, `${JSON.stringify(o)}: total ${roi(b, 'Total').bmd.toFixed(3)} vs ${roi(a, 'Total').bmd.toFixed(3)}`);
  }
});
test('a hip scan that runs out of picture says on which side', () => {
  const say = (o) => { const sc = study('hipL', o); return cutOff(sc, sc.bmdMap).map((c) => c.side); };
  assert.deepEqual(say({}), []);
  assert.ok(say({ dz: 3 }).includes('bottom'), 'the shaft');
  assert.ok(say({ dz: -4 }).includes('top'), 'the head');
  assert.ok(say({ dx: 3 }).includes('right'), "the greater trochanter, on the patient's left hip, at the outer edge");
});

// ---------------------------------------------------------------- moving and painting
test('a line can be dragged as far as its neighbour and no further', () => {
  const sc = study('spine'), was = JSON.parse(JSON.stringify(sc.zones)), n = sc.zones.cuts.length;
  dragZone(sc, 'cut1', [50, 5000], was, [50, was.cuts[1]]); assert.equal(sc.zones.cuts[1], was.cuts[2] - 3);
  dragZone(sc, 'cut1', [50, -50], was, [50, was.cuts[1]]); assert.equal(sc.zones.cuts[1], was.cuts[0] + 3);
  dragZone(sc, 'x0', [500, 0], was, [0, 0]); assert.ok(sc.zones.x0 < sc.zones.x1);
  assert.equal(sc.zones.cuts.length, n);
});
test('dragging one side of the neck box leaves its other side where it was', () => {
  const sc = study('hipL'), N = sc.zones.neck, was = JSON.parse(JSON.stringify(sc.zones)), far = grips(sc).find((g) => g.id === 'far').at, near0 = grips(sc).find((g) => g.id === 'near').at;
  dragZone(sc, 'far', [far[0] + N.n[0] * 5, far[1] + N.n[1] * 5], was, far);
  near(sc.zones.neck.len, was.neck.len + 5, 1e-9, 'longer by the drag');
  const n1 = grips(sc).find((g) => g.id === 'near').at; near(n1[0], near0[0], 1e-9, 'col'); near(n1[1], near0[1], 1e-9, 'row');
});
test('every grip can be taken where it is drawn', () => {
  for (const r of ['spine', 'hipL', 'hipR']) { const sc = study(r); for (const g of grips(sc)) assert.equal(gripAt(sc, g.at, 3)?.id, g.id, `${r}: ${g.id}`); }
});
test('painting: out leaves bone out, in counts what was not bone, and the eraser gives it back', () => {
  const sc = study('spine'), a = roi(sc, 'L3').area, r = roi(sc, 'L3'), c = [(r.x0 + r.x1) / 2, (r.a + r.b) / 2];
  brush(sc, c[0], c[1], 4, EXC); rezone(sc);
  const cut = a - roi(sc, 'L3').area; assert.ok(cut > 0.5 && cut <= Math.PI * 4.5 ** 2 * sc.px ** 2, `${cut.toFixed(2)} cm2 left out`);
  assert.ok(roi(sc, 'L3').hand > 0.02 && roi(sc, 'L2').hand === 0, 'and the share changed by hand is known, zone by zone');
  brush(sc, c[0], c[1], 5, 0); rezone(sc); near(roi(sc, 'L3').area, a, 1e-9, 'erased'); assert.equal(roi(sc, 'L3').hand, 0);
  const bone = boneMap(sc, sc.bmdMap); let k = -1; for (let i = r.a * sc.nx + r.x0; i < r.b * sc.nx; i++) if (r.zone[i] && !bone[i]) { k = i; break; }
  brush(sc, k % sc.nx, Math.floor(k / sc.nx), 0.4, INC); rezone(sc); near(roi(sc, 'L3').area - a, sc.px ** 2, 1e-9, 'one pixel in');
});
test('a quick stroke leaves no gaps', () => {
  const sc = { nx: 100, nz: 40, paint: null }; stroke(sc, [10, 20], [90, 20], 2, EXC);
  for (let c = 10; c <= 90; c++) assert.equal(sc.paint[20 * 100 + c], EXC, `column ${c}`);
});
test('the painted share is of the bone found, so the 5 % rule can be broken', () => {
  const sc = study('spine'), r = roi(sc, 'L2'); stroke(sc, [r.x0, (r.a + r.b) / 2], [r.x1, (r.a + r.b) / 2], 3, EXC); rezone(sc);
  assert.ok(roi(sc, 'L2').hand > LIMIT.hand);
});

// ---------------------------------------------------------------- against the study before
test('the same bone in the same zones is comparable; a line moved is not, and it says which', () => {
  const a = study('spine'), b = study('spine', { loss: 0.05 });
  const c = compareZones(b, a); assert.ok(c.ok, c.fix.join('; ')); near(c.rows.find((r) => r.sum).bmd, -5, 1, 'the bone lost, %');
  b.zones.cuts[4] += 5; rezone(b); const d = compareZones(b, a);
  assert.ok(!d.ok); assert.match(d.fix.join('; '), /L1 is 5 px longer/); assert.equal(d.rows.find((r) => r.label === 'L1').lenOk, false); assert.equal(d.rescan, false, 'the zones can be put right without scanning');
});
test('the same length but another area is not comparable either', () => {
  const a = study('spine'), b = { ...a, rois: a.rois.map((r) => (r.label === 'L2' ? { ...r, area: r.area * 1.08, bmc: r.bmc * 1.02 } : r)) }, c = compareZones(b, a), l2 = c.rows.find((r) => r.label === 'L2');
  assert.ok(l2.lenOk && !l2.areaOk && !c.ok); assert.match(c.fix.join('; '), /L2: area \+8 %/);
  assert.ok(compareZones({ ...a, rois: a.rois.map((r) => (r.label === 'L2' ? { ...r, area: r.area * 1.03 } : r)) }, a).ok, '3 % is within the limit');
});
test('last time\'s zones copied onto this picture make the two comparable, wherever the patient lay', () => {
  for (const [r, o] of [['spine', { dz: 1.4, dx: -1.2, yaw: 1 }], ['hipL', { dz: 1, dx: 0.8, yaw: -1 }], ['hipR', { dz: -1, dx: 0.6 }]]) {
    const a = study(r), b = study(r, { ...o, loss: 0.08 });
    if (r === 'spine') { a.zones.x0 -= 4; a.zones.x1 += 3; a.zones.cuts[2] += 3; } else { a.zones.neck.len += 4; a.zones.cut += 5; }
    rezone(a); assert.ok(!compareZones(b, a).ok, `${r}: as found, they differ`);
    const c = copyZones(b, b.bmdMap, a); b.zones = c.zones; rezone(b); const m = compareZones(b, a);
    assert.ok(m.ok, `${r}: ${m.fix.join('; ')}`); near(m.rows.find((q) => q.sum).bmd, -8, 1.2, `${r}: the change in the bone, %`);
  }
  const low = study('hipL', { dz: -2 }), high = study('hipL', { dz: 1.5 }); low.zones.cut -= 4; rezone(low);
  const c = copyZones(high, high.bmdMap, low); high.zones = c.zones; rezone(high); assert.ok(compareZones(high, low).rescan, 'a picture that ends too soon cannot be put right by its zones');
});
test('a leg turned another way needs a rescan: no zone puts it right', () => {
  const c = compareZones(study('hipL', { deg: 0 }), study('hipL', { deg: 20 }));
  assert.ok(!c.ok && c.rescan); assert.match(c.fix[0], /turned less in/);
  for (const deg of [17, 23]) assert.ok(!compareZones(study('hipL', { deg }), study('hipL')).rescan, `the foot holder's own ${deg} degrees is the same`);
});
test('a level missing from today\'s picture cannot be compared', () => {
  const c = compareZones(study('spine', { dz: 6 }), study('spine')); assert.ok(c.rescan); assert.match(c.fix[0], /L4 missing/);
  assert.equal(c.rows.find((r) => r.sum).label, 'L1–L3', 'the sum is of the levels both have');
});

// ---------------------------------------------------------------- the visit before
test('a patient who says they were scanned before has that visit, and one who does not has none', () => {
  assert.equal(priorVisit('No, this is my first one'), null);
  assert.equal(priorVisit('Yes, 3 years ago, at this clinic').years, 3);
  near(priorVisit('Yes, about 9 months ago').years, 0.75, 1e-9, 'years');
  let had = 0; for (let s = 1; s <= 200; s++) { const P = makeIntake(s * 7919); const yes = /^Yes/.test(P.fields.find((f) => f.key === 'previous').a); assert.equal(!!P.prior, yes); had += yes; if (P.prior) assert.ok(Math.abs(P.prior.change) < 0.12); }
  assert.ok(had > 80 && had < 160);
});
