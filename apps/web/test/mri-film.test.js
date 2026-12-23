// The MRI film: the contrast and k-space arithmetic behind its live pictures, the disease it paints
// into the models, and the baked pictures it shows.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { mz, spinEcho, tissueSignal, toK, fromK, kLog, wave, inversion, nullTI, relax, rowsBack, colsBack } from '../src/anim/films/mri/signal.js';
import { SEQ, trapAt, areaTo, readPhase, blipPhase, ahead, scanMs, mmss, slicesIn, TSE, tseLine, pushFor, tsePhase, tseTwist, EPI, epiAt } from '../src/anim/films/mri/seq.js';
import { hires } from '../src/anim/films/mri/hires.js';
import { fastPlaces } from '../src/anim/films/mri/fast.js';
import { tallPair } from '../src/anim/films/mri/kspace.js';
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

test('the spin echo on a timeline: everything is back in step at the echo, and only there', () => {
  // the echo is as long after the 180 as that is after the 90, and every pace is home by then
  assert.ok(Math.abs((SEQ.echo - SEQ.rf180) - (SEQ.rf180 - SEQ.rf90)) < 1e-9);
  for (const w of [-3, -0.4, 0, 1, 2.5]) { assert.ok(Math.abs(ahead(w, 90, 45)) < 1e-9); assert.ok(Math.abs(ahead(w, 45, 45) - w * 45) < 1e-9); assert.ok(Math.abs(ahead(w, 45.001, 45) + w * 45) < 0.01, 'the one ahead is behind by as much'); }
  // each gradient's area, added up slowly, is what areaTo says
  for (const q of [...SEQ.slice, ...SEQ.read]) { let s = 0; const d = 1e-4; for (let x = 0; x < 1; x += d) s += trapAt(q, x + d / 2) * d; assert.ok(Math.abs(s - areaTo(q, 1)) < 1e-4, `${q}`); }
  // half the slice gradient is undone after the 90; half the readout is given before it
  assert.ok(Math.abs(areaTo(SEQ.slice[1], 1) + areaTo(SEQ.slice[0], 1) - areaTo(SEQ.slice[0], SEQ.rf90)) < 0.002);
  assert.ok(Math.abs(areaTo(SEQ.read[0], 1) - areaTo(SEQ.read[1], 1) / 2) < 0.001);
  for (const x of [-1, 0.5, 1]) { assert.ok(Math.abs(readPhase(x, SEQ.echo)) < 0.001, 'the columns are in step at the echo'); assert.ok(Math.abs(readPhase(x, SEQ.echo - 0.08)) > 0.02 && Math.abs(readPhase(x, SEQ.echo + 0.08)) > 0.02); }
  // the rows keep their twist, by how hard the push was; nothing overlaps a pulse but the slice's own gradient
  assert.ok(Math.abs(blipPhase(1, SEQ.echo, 0.6)) > 0.03 && blipPhase(1, 0.9, 0.6) === 2 * blipPhase(1, 0.9, 0.3) && Math.abs(blipPhase(1, SEQ.echo, 0)) === 0);
  for (const p of [SEQ.rf90, SEQ.rf180]) { assert.ok(SEQ.slice.some((q) => trapAt(q, p) > 0)); for (const q of [[...SEQ.phase, 1], ...SEQ.read]) assert.equal(trapAt(q, p), 0); }
});

test('TR, turbo factor, passes and slices: the times and counts the console step says', () => {
  assert.equal(mmss(scanMs(500)), '2:08'); assert.equal(mmss(scanMs(4000)), '17:04'); assert.equal(mmss(scanMs(4000, { turbo: 16 })), '1:04');
  assert.equal(scanMs(500, { turbo: 2, passes: 2 }), 2 * scanMs(500, { turbo: 2 }));
  assert.equal(slicesIn(500, 25), 20); assert.equal(slicesIn(700, 25), 28);
  // what the film shows as T1, PD and T2 weighting, at its own numbers
  const s = (n, tr, te) => tissueSignal(n, { tr, te });
  assert.ok(s('wm', 500, 12) > s('gm', 500, 12) && s('gm', 500, 12) > s('csf', 500, 12));
  assert.ok(s('csf', 4000, 100) > s('gm', 4000, 100) && s('gm', 4000, 100) > s('wm', 4000, 100));
});

test('the inverse transform in two halves, lines then columns, is the picture', () => {
  const back = colsBack(rowsBack(toK(img, N)));
  for (let i = 0; i < N * N; i++) assert.ok(Math.abs(back[i] - img[i]) < 1e-4, `pixel ${i}`);
});

test('turbo spin echo: every push undone before the next 180, each echo on its own line, every line once', () => {
  const lines = 64, seen = new Set();
  for (let tr = 0; tr < lines / TSE.n; tr++) {
    const own = TSE.rf180.map((_, e) => tseLine(tr, e, lines)), g = own.map((l) => pushFor(l, lines));
    own.forEach((l) => seen.add(l));
    assert.equal(new Set(own).size, TSE.n);
    for (let e = 0; e < TSE.n; e++) {
      assert.ok(Math.abs(tseTwist(TSE.rf180[e], g)) < 1e-9, `TR ${tr}: untwisted at 180 number ${e + 1}`);
      assert.ok(Math.abs(tseTwist(TSE.echo[e], g) - g[e]) < 1e-9, `TR ${tr}: echo ${e + 1} has its own push`);
      // the frequency gradient is on, and the phase gradient off, while the echo is read
      for (const x of [TSE.read[e][0], TSE.echo[e], TSE.read[e][1]]) assert.equal(tsePhase(x, g), 0);
    }
  }
  assert.equal(seen.size, lines); assert.ok(Math.min(...seen) === 0 && Math.max(...seen) === lines - 1);
  assert.ok(TSE.undo.at(-1)[1] < 1);
});

test('echo-planar: to the corner, then a line each way in turn, a blip down between them', () => {
  const [x0, y0] = epiAt(EPI.t0);
  assert.ok(Math.abs(x0 + 0.5) < 1e-9 && Math.abs(y0) < 0.51, `starts at the corner: ${x0}, ${y0}`);
  for (let i = 0; i < EPI.n; i++) {
    const at = (f) => epiAt(EPI.t0 + (i + f) * EPI.L), [a, row] = at(0.5), dir = i % 2 ? -1 : 1;
    assert.ok(Math.abs(a) < 1e-9, `line ${i}: the echo peaks as it crosses the middle`);
    assert.ok(Math.abs(row - i) < 1e-6, `line ${i} is row ${row}`);
    assert.ok((at(0.8)[0] - at(0.2)[0]) * dir > 0.5, `line ${i} runs ${dir > 0 ? 'right' : 'left'}`);
  }
});

test('a picture never flashes: a pass that only plans a caption draws none, and one not drawn is hidden at once', () => {
  const kids = [], host = { insertBefore: (c) => { c.parentElement = host; kids.push(c); } }, ctx = new Proxy({}, { get: () => () => {}, set: () => true });
  globalThis.document = { createElement: () => ({ style: {}, getContext: () => ctx, remove() {} }) };
  try {
    const px = { cv: { parentElement: host, clientHeight: 400 }, H: 200, after: new Set(), unseen: false }, H = hires({ px, onDispose() {} });
    const frame = (keys, planned = []) => {
      if (planned.length) { px.unseen = true; planned.forEach((k) => H.panel(k, [0, 0, 9, 9], () => {})); px.unseen = false; }
      keys.forEach((k) => H.panel(k, [0, 0, 9, 9], () => {})); for (const f of px.after) f();
      return kids.filter((c) => c.style.display === 'block').length;
    };
    assert.equal(frame(['a']), 1);
    assert.equal(frame(['a'], ['later']), 1, 'the moment looked ahead to does not show');
    assert.equal(kids.length, 1);
    assert.equal(frame(['b']), 1, 'the old picture is gone in the frame the new one comes');
  } finally { delete globalThis.document; }
});

test('turbo, echo-planar and the inverse transform have room for their pictures in every shape of window', () => {
  for (let w = 340; w <= 2000; w += 20) for (let h = 360; h <= 1400; h += 20) {
    if (h / w > 2.3 || w / h > 2.4) continue;
    const H = Math.max(200, Math.ceil(170 * h / w)), W = Math.round(H * w / h), css = h / H, { wide, kb, sb } = fastPlaces(W, H, css), at = `${w}x${h}: ${kb} ${sb}`;
    assert.ok(kb[2] >= 65 && kb[2] === kb[3], 'k-space is large enough to read: ' + at);
    assert.ok(sb[2] >= 85 && sb[3] >= 70, 'and so is the diagram: ' + at);
    assert.ok(kb[0] >= 0 && kb[0] + kb[2] <= W && kb[1] + kb[3] <= H - 14, 'k-space is on the screen: ' + at);
    assert.ok(wide ? sb[0] + sb[2] + 20 <= kb[0] : sb[1] + sb[3] + 16 <= kb[1], 'and clear of the diagram: ' + at);
    if (W <= H * 1.1) { const z = tallPair(W, H, 38, css); assert.ok(z >= 60 && 14 + 2 * z + 38 <= H - 14, `the pair: ${z} at ${w}x${h}`); }
  }
});
