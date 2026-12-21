// The MRI film: the contrast and k-space arithmetic behind its live pictures, the disease it paints
// into the models, and the baked pictures it shows.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { mz, spinEcho, tissueSignal, toK, fromK, kLog, wave, inversion, nullTI, relax } from '../src/anim/films/mri/signal.js';
import { TISSUES } from '../src/core/mrTissue.js';
import { LESIONS, LESION_CODE, register } from '../../../scripts/build-anim-mri-lesions.mjs';

const SE = (tr, te, ti = 0) => (n) => tissueSignal(n, { tr, te, ti });

test('T1 weighting: fat > white > grey > fluid; T2: fluid > grey > white; PD: little between them', () => {
  const t1 = SE(500, 12), t2 = SE(4000, 100), pd = SE(4000, 12);
  assert.ok(t1('fat') > t1('wm') && t1('wm') > t1('gm') && t1('gm') > t1('csf'), 'T1');
  assert.ok(t2('csf') > t2('gm') && t2('gm') > t2('wm'), 'T2');
  assert.ok(t2('csf') > 3 * t2('wm'), 'fluid is the brightest thing on T2 by far');
  assert.ok(Math.abs(pd('gm') - pd('wm')) / pd('gm') < 0.25 && pd('csf') > pd('wm'), 'PD');
});

test('inversion recovery: the fluid nulls at T1 ln 2, and the FLAIR picture there has dark fluid', () => {
  const csf = relax('csf');
  assert.ok(Math.abs(inversion(csf.t1, nullTI(csf.t1))) < 1e-9);
  assert.ok(Math.abs(nullTI(csf.t1) - 2980) < 30, `${nullTI(csf.t1)}`);            // 3 T: 4300 ms x 0.693
  // a long TR: |Mz| at the null of CSF is ~0 for it and well above it for the brain
  const ti = nullTI(csf.t1), tr = 1e6;
  assert.ok(mz(csf.t1, tr, ti) < 0.01 && mz(relax('wm').t1, tr, ti) > 0.5);
  // STIR: an inversion at fat's null takes fat out
  const fat = relax('fatpure');
  assert.ok(mz(fat.t1, 1e6, nullTI(fat.t1)) < 0.01);
  assert.ok(spinEcho(1000, 100, { tr: 1e6, te: 0 }) > 0.99);
});

const N = 32;
const rand = (s) => () => ((s = (s * 16807) % 2147483647) / 2147483647);
const img = (() => { const r = rand(7), v = new Float32Array(N * N); for (let i = 0; i < N * N; i++) v[i] = r(); return v; })();

test('k-space: to it and back is the picture; its centre holds the whole picture\'s sum', () => {
  const K = toK(img, N), back = fromK(K);
  for (let i = 0; i < N * N; i++) assert.ok(Math.abs(back[i] - img[i]) < 1e-4, `pixel ${i}`);
  const sum = img.reduce((s, v) => s + v, 0), c = (N / 2) * N + N / 2;
  assert.ok(Math.abs(Math.hypot(K.re[c], K.im[c]) - sum) < 1e-2);
  const L = kLog(K);
  assert.equal(Math.max(...L), 1); assert.ok(Math.min(...L) >= 0);
});

test('one point of k-space is one stripe pattern: a stripe pattern\'s k-space is that point (and its mirror)', () => {
  const kx = 3, ky = -5, K = toK(wave(N, kx, ky), N);
  const mag = (x, y) => Math.hypot(K.re[y * N + x], K.im[y * N + x]);
  const peaks = [];
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (!(x === N / 2 && y === N / 2) && mag(x, y) > 1) peaks.push([x - N / 2, y - N / 2]);
  assert.deepEqual(peaks.sort(), [[-kx, -ky], [kx, ky]].sort());
});

test('every other line of k-space: half the field of view, what lies outside it wraps onto the other side', () => {
  const half = fromK(toK(img, N), { w: (kx, ky) => ((ky & 1) === 0 ? 2 : 0) });
  // the picture repeats every N/2 rows: each row is its own sum with the row half a field away
  for (let y = 0; y < N / 2; y++) for (let x = 0; x < N; x++) {
    assert.ok(Math.abs(half[y * N + x] - half[(y + N / 2) * N + x]) < 1e-4);
    assert.ok(Math.abs(half[y * N + x] - (img[y * N + x] + img[(y + N / 2) * N + x])) < 1e-3, `(${x},${y})`);
  }
});

test('the centre of k-space is the contrast, its edges the detail', () => {
  const K = toK(img, N), R = 4;
  const low = fromK(K, { w: (kx, ky) => (kx * kx + ky * ky <= R * R ? 1 : 0) });
  const mean = img.reduce((s, v) => s + v, 0) / (N * N), lowMean = low.reduce((s, v) => s + v, 0) / (N * N);
  const sd = (v, m) => Math.sqrt(v.reduce((s, q) => s + (q - m) ** 2, 0) / v.length);
  assert.ok(Math.abs(lowMean - mean) < 0.05, 'the centre keeps the brightness');
  assert.ok(sd(low, lowMean) < 0.5 * sd(img, mean), 'and loses the fine variation');
});

test('the painted disease: codes the models leave blank, sane relaxation, and the contrast each scan finds it by', () => {
  const codes = Object.values(LESION_CODE);
  assert.equal(new Set(codes).size, codes.length);
  assert.ok(Math.min(...codes) >= 234 && Math.max(...codes) <= 255, `${Math.min(...codes)}..${Math.max(...codes)}`);
  for (const m of ['mrbrain', 'mrknee', 'mrtrunk']) {
    const c = JSON.parse(readFileSync(new URL(`../public/models/${m}/${m}.mr.json`, import.meta.url), 'utf8')).codes;
    for (const k of codes) assert.deepEqual(c[k], { t: 'air' }, `${m} code ${k} is free`);
  }
  for (const [n, t] of Object.entries(LESIONS)) for (const i of [0, 1]) assert.ok(t.t2s[i] <= t.t2[i] && t.t2[i] <= t.t1[i], `${n}`);
  const T = structuredClone(TISSUES); register(T);
  const se = (n, tr, te) => T[n].pd * spinEcho(T[n].t1[1], T[n].t2[1], { tr, te });
  // a stroke an hour old: T2 and FLAIR hardly changed, its water's diffusion half of normal or less
  assert.ok(Math.abs(se('infarctg', 9000, 90) / se('gm', 9000, 90) - 1) < 0.15 && T.infarctg.adc <= 0.5 * T.gm.adc);
  // an active plaque takes up gadolinium, an old one hardly; a tumour's rim far more than brain
  assert.ok(T.plaqueact.gd > 5 * T.plaque.gd && T.tumour.gd > 10 * T.wm.gd);
  // a microbleed is ordinary brain but for T2*
  assert.equal(T.iron.t1[1], T.wm.t1[1]); assert.ok(T.iron.t2s[1] < 0.1 * T.wm.t2s[1] && T.ironhalo.t2[1] === T.wm.t2[1]);
  // registering is on the table it is given: the app's own is untouched
  assert.equal(TISSUES.infarctg, undefined); assert.notEqual(TISSUES.iron?.t2s?.[1], 2);
});

test('the baked pictures: every sheet there, big enough for its tiles, and every tile the film asks for', () => {
  const dir = new URL('../public/anim/', import.meta.url), man = JSON.parse(readFileSync(new URL('mri.json', dir), 'utf8'));
  for (const [g, e] of Object.entries(man)) {
    const f = new URL(e.file, dir);
    assert.ok(existsSync(f), e.file);
    const b = readFileSync(f), W = b.readUInt32BE(16), H = b.readUInt32BE(20);
    const tw = e.w || e.n, th = e.h || e.n, n = g === 'labels' ? 8 : Object.keys(e.tiles).length;
    assert.equal(W, tw * e.cols, `${g} width`);
    assert.ok(H >= Math.ceil(n / e.cols) * th, `${g} holds ${n} tiles`);
    for (const i of Object.values(e.tiles)) assert.ok(i < n);
  }
  const has = (g, ...names) => names.forEach((t) => assert.ok(t in man[g].tiles, `${g}/${t}`));
  for (const d of ['normal', 'stroke', 'ms', 'tumour', 'bleed']) has('brain', ...['t1', 't2', 'flair', 'dwi', 'adc', 't2s', 't1gd'].map((s) => `${d}.${s}`));
  for (const d of ['normal', 'sick']) { has('spine', `${d}.t1s`, `${d}.t2s`, `${d}.stir`, `${d}.t2a`); has('knee', `${d}.pd`, `${d}.pdfs`); }
  has('liver', 'normal.t2', 'sick.t2', 'fat.in', 'fat.opp', 'dyn.pre', 'dyn.art', 'dyn.pv', 'dyn.del');
  has('bile', 'mrcp', 'thin'); has('planes', 'sag', 'cor', 'ax', 'obl', 'z56');
  has('mra', ...Array.from({ length: man.mra.views }, (_, i) => `r${i}`));
  has('heart', ...Array.from({ length: man.heart.phases }, (_, i) => `p${i}`));
});
