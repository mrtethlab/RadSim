// MRI: what each weighting shows, gadolinium, and the picture made through k-space.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TISSUES, FAT, MR_OF_MATERIAL, FIELDS, fatShiftHz, gdAt, plasmaGd, relaxation } from '../src/core/mrTissue.js';
import { derive, tissueSignal, nullTI, snrFactor } from '../src/core/mrSequence.js';
import { simulateSlice, fft } from '../src/core/mrRecon.js';
import { EXAMS, protocolOf } from '../src/core/mrProtocols.js';
import { HU, ctSlice } from '../src/core/mrAsCT.js';
import { stack } from '../src/core/mrGeom.js';

const proto = (exam, name, b0 = 3) => protocolOf(exam, EXAMS[exam].steps.find((s) => s.name === name), b0);
const S = (p, b0, o) => (t) => tissueSignal(p, b0, t, o);

test('every tissue has sane relaxation: T2* <= T2 <= T1, and T1 longer at 3 T', () => {
  for (const [n, t] of Object.entries(TISSUES)) for (const i of [0, 1]) {
    if (!t.pd) continue;
    assert.ok(t.t2s[i] <= t.t2[i] + 1e-9 && t.t2[i] <= t.t1[i], `${n} at ${FIELDS[i]} T: ${t.t2s[i]} ${t.t2[i]} ${t.t1[i]}`);
    assert.ok(t.t1[1] >= t.t1[0], `${n} T1 ${t.t1}`);
  }
});

test('every tissue the CT and x-ray models use is mapped to an MR tissue, and every MR tissue to an HU', () => {
  for (const m of MR_OF_MATERIAL) if (m) for (const k of typeof m === 'string' ? [m] : Object.keys(m.mix || { [m.t]: 1 })) assert.ok(TISSUES[k], k);
  for (const k of Object.keys(TISSUES)) assert.ok(HU[k] !== undefined, `${k} has no HU`);
});

for (const b0 of FIELDS) {
  test(`brain contrast at ${b0} T: T1 white over grey over CSF, T2 the other way, FLAIR with the CSF gone`, () => {
    const t1 = S(proto('brain', 't1_mprage_sag_iso', b0), b0), t2 = S(proto('brain', 't2_tse_tra_4mm', b0), b0), fl = S(proto('brain', 't2_tirm_tra_dark-fluid', b0), b0);
    assert.ok(t1('wm') > 1.15 * t1('gm') && t1('gm') > 2 * t1('csf'), `T1 ${t1('wm')} ${t1('gm')} ${t1('csf')}`);
    assert.ok(t2('csf') > 1.5 * t2('gm') && t2('gm') > 1.1 * t2('wm'), `T2 ${t2('csf')} ${t2('gm')} ${t2('wm')}`);
    assert.ok(fl('csf') < 0.15 * fl('gm') && fl('gm') > fl('wm'), `FLAIR ${fl('csf')} ${fl('gm')} ${fl('wm')}`);
  });
  test(`body contrast at ${b0} T: fat out and fluid white on PD fat sat and STIR`, () => {
    const pd = S(proto('knee', 'pd_tse_fs_sag', b0), b0), st = S(proto('lspine', 't2_tirm_sag', b0), b0), t1 = S(proto('knee', 't1_tse_cor', b0), b0);
    assert.ok(pd('synovial') > pd('cartilage') && pd('cartilage') > 2 * pd('fat') && pd('meniscus') < 0.35 * pd('cartilage'));
    assert.ok(st('csf') > 3 * st('muscle') && st('fat') < 0.5 * st('muscle'), `STIR csf ${st('csf')} muscle ${st('muscle')} fat ${st('fat')}`);
    assert.ok(t1('fat') > 1.5 * t1('muscle') && t1('synovial') < t1('muscle'));
  });
}

test('cortical bone is white on CT and black on MR', () => {
  const t2 = S(proto('lspine', 't2_tse_sag'), 3);
  assert.ok(HU.cortical > 1000 && t2('cortical') < 0.1 * t2('csf'));
});

test('opposed phase: fat and water in one voxel cancel at 1.15 ms and add at 2.3 ms at 3 T', () => {
  const T = 1000 / fatShiftHz(3); assert.ok(Math.abs(T - 2.3) < 0.05); assert.ok(Math.abs(1000 / fatShiftHz(1.5) - 4.6) < 0.1);
  for (const b0 of FIELDS) { const e = protocolOf('abdomen', EXAMS.abdomen.steps.find((s) => /opp-in/.test(s.name)), b0).echoes, t = 1000 / fatShiftHz(b0); assert.ok(Math.abs(e[0] - t / 2) < 0.15 && Math.abs(e[1] - t) < 0.3, `${b0} T ${e}`); }
});

test('gadolinium: arteries first, then the portal vein and liver; it shortens T1', () => {
  const at = (t, n) => gdAt(t)(n, TISSUES[n]);
  assert.equal(gdAt(null)('liver', TISSUES.liver), 0);
  assert.ok(at(25, 'arterial') > 3 * at(25, 'liver') && at(25, 'arterial') > 3 * at(25, 'venous'));
  assert.ok(at(68, 'venous') > 2 * at(25, 'venous') && at(68, 'liver') > 2 * at(25, 'liver'));
  assert.ok(plasmaGd(1) > plasmaGd(10) && plasmaGd(10) > plasmaGd(60));
  assert.ok(relaxation('arterial', 3, 2).t1 < 0.3 * relaxation('arterial', 3).t1);
  // the liver is brightest in the portal venous phase; the spleen in the arterial
  const v = proto('abdomen', 't1_vibe_fs_tra_bh_pre'), s = (n, t) => tissueSignal(v, 3, n, { cp: t ? gdAt(t) : 0 });
  assert.ok(s('liver', 68) > 1.6 * s('liver', 0) && s('liver', 68) > 1.6 * s('liver', 25) && s('liver', 68) > s('liver', 180));
  assert.ok(s('spleen', 25) > s('spleen', 68) && s('arterial', 25) > 2 * s('liver', 25));
  // no gadolinium reaches a healthy brain past its barrier
  const change = (n) => 1 - relaxation(n, 3, at(300, n)).t1 / relaxation(n, 3).t1; assert.ok(change('gm') < 0.12 && change('muscle') < change('liver') && change('arterial') > 0.6, `${change('gm')} ${change('arterial')}`);
});

test('an inversion nulls what it is set to: fat near 190 and 250 ms, CSF near 2.5 s in a long TR', () => {
  assert.ok(Math.abs(nullTI(FAT.t1[0], 5400) - 190) < 15 && Math.abs(nullTI(FAT.t1[1], 5800) - 250) < 15); assert.ok(nullTI(4200, 9000) > 2200 && nullTI(4200, 9000) < 2800);
});

test('SNR: thinner slices and lower field cost it, averages earn the square root', () => {
  const p = proto('brain', 't2_tse_tra_4mm'), f = (o, b = 3) => snrFactor({ ...p, ...o }, b), near = (a, b) => assert.ok(Math.abs(a / b - 1) < 0.02, `${a} ${b}`);
  near(f({ thk: p.thk / 2 }) / f({}), 0.5); near(f({ nex: 4 * (p.nex || 1) }) / f({}), 2); near(f({}, 1.5) / f({}), 0.5); near(f({ bw: p.bw * 4 }) / f({}), 0.5);
});

test('fft and its inverse return what went in', () => {
  const n = 64, re = Float64Array.from({ length: n }, (_, i) => Math.sin(i * 0.7) + i % 5), im = new Float64Array(n), a = re.slice(); fft(re, im); fft(re, im, true);
  const k = Math.abs(re[7] / a[7] - 1) < 1e-6 ? 1 : n; for (let i = 0; i < n; i++) assert.ok(Math.abs(re[i] / k - a[i]) < 1e-6 && Math.abs(im[i] / k) < 1e-6);
});

/* ---- a phantom: a box of muscle holding a tube of fluid and a rod of fat ---- */
const CODES = [{ t: 'air' }, { t: 'muscle' }, { t: 'synovial' }, { t: 'fat' }, { t: 'cortical' }];
function phantom(half = 80) {
  const n = 128, s = 2, data = new Uint8Array(n * n * 24);
  for (let k = 0; k < 24; k++) for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = (i - n / 2 + 0.5) * s, y = (j - n / 2 + 0.5) * s; let c = 0;
    if (Math.abs(x) < half && Math.abs(y) < 60) c = 1;
    if (Math.hypot(x + 40, y) < 14) c = 2; if (Math.hypot(x - 40, y) < 14) c = 3; if (Math.hypot(x, y - 35) < 10) c = 4;
    data[(k * n + j) * n + i] = c;
  }
  return { data, dims: [n, n, 24], spacing: [s, s, s], origin: [-(n / 2 - 0.5) * s, -(n / 2 - 0.5) * s, -23], codes: CODES };
}
const P = { type: 'tse', tr: 3500, te: 33, etl: 8, refFa: 150, base: 128, phRes: 1, phFov: 1, fov: 240, thk: 4, gap: 0.1, slices: 5, bw: 240, nex: 1, fatsat: 'none' };
const shot = (p, vol = phantom(), phase = 'r', o = {}) => { const g = { ...stack('ax', [0, 0, 0]), phase }; return simulateSlice(vol, g, p, 3, { seed: 5, noise: 0, ...o }); };
const at = (r, x, y, fov = 240) => { const n = r.n, i = Math.round(n / 2 + x * n / fov - 0.5), j = Math.round(n / 2 + y * n / fov - 0.5), im = r.images[0]; let s = 0; for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) s += im[(j + b) * n + i + a]; return s / 25; };

test('the picture comes out the right way round and with the contrast the signals say', () => {
  const r = shot(P), sig = S(P, 3), m = at(r, 0, -30);
  assert.ok(Math.abs(at(r, -40, 0) / m - sig('synovial') / sig('muscle')) < 0.2 * sig('synovial') / sig('muscle'), `${at(r, -40, 0) / m} ${sig('synovial') / sig('muscle')}`);
  assert.ok(at(r, 0, 35) < 0.12 * m, 'cortical bone is black'); assert.ok(at(r, -105, 0) < 0.03 * m, 'air is black');
});

test('fat saturation takes the fat away and leaves the water', () => {
  const a = shot(P), b = shot({ ...P, fatsat: 'fs' });
  assert.ok(at(b, 40, 0) < 0.15 * at(a, 40, 0)); assert.ok(at(b, -40, 0) > 0.85 * at(a, -40, 0));
});

test('fat lands off its place along the readout, further with a narrow bandwidth', () => {
  // where the rod's middle comes out along x, the readout, with the phase running down the picture
  const cx = (r) => { let s = 0, w = 0; for (let x = 18; x < 66; x += 1) { const v = at(r, x, 0) - 0; const e = Math.max(0, v - 1.15 * at(r, 0, -30)); s += x * e; w += e; } return s / w; };
  const wide = shot({ ...P, bw: 600 }, phantom(), 'q'), narrow = shot({ ...P, bw: 110 }, phantom(), 'q');
  const mm = (bw) => fatShiftHz(3) / bw * 240 / 128, d = Math.abs(cx(narrow) - cx(wide)), want = mm(110) - mm(600);
  assert.ok(Math.abs(d - want) < 0.35 * want, `moved ${d.toFixed(1)} mm for ${want.toFixed(1)}`);
});

test('what lies outside the field folds over along the phase direction, and oversampling stops it', () => {
  const small = { ...P, fov: 120 }, big = phantom(100);           // 200 mm wide, a 120 mm field
  const wrap = shot(small, big, 'r'), read = shot(small, big, 'q'), over = shot({ ...small, phOS: 0.8 }, big, 'r');
  const m = (r) => at(r, 0, -30, 120), edge = (r) => at(r, 52, -30, 120) / m(r);
  assert.ok(edge(wrap) > 1.6, `folded: twice the signal at the edge, ${edge(wrap).toFixed(2)}`);
  assert.ok(edge(read) < 1.2, `along the readout it is filtered out, ${edge(read).toFixed(2)}`);
  assert.ok(edge(over) < 1.2, `oversampled, ${edge(over).toFixed(2)}`);
});

test('noise follows the SNR: four averages halve it', () => {
  const sd = (p) => { const r = shot(p, phantom(), 'r', { noise: 1, coil: { kind: 'none' } }), n = r.n, v = []; for (let j = Math.round(n * 0.03); j < n * 0.15; j++) for (let i = Math.round(n * 0.05); i < n * 0.95; i++) v.push(r.images[0][j * n + i]); return Math.sqrt(v.reduce((a, b) => a + b * b, 0) / v.length); };
  const a = sd({ ...P, bw: 500 }), b = sd({ ...P, bw: 500, nex: 4 }); assert.ok(Math.abs(a / b - 2) < 0.25, `${a / b}`);
});

test('the CT of the same slice: bone white, fat below water, muscle about 55 HU', () => {
  const n = 256, o = ctSlice(phantom(), stack('ax', [0, 0, 0]), 240, n, { noise: 0 }), v = (x, y) => o[Math.round(n / 2 + y * n / 240) * n + Math.round(n / 2 + x * n / 240)];
  assert.ok(v(0, 35) > 1000 && Math.abs(v(40, 0) + 100) < 5 && Math.abs(v(0, -30) - 55) < 5 && v(-105, 0) < -990);
});
