// The injector and the bolus it gives: what the programme comes to, the blood carrying it, and how the
// iodine lies inside the vessels and organs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import * as I from '../src/core/injector.js';
import { solveBolus } from '../src/core/hemo.js';
import { decodeTimeline, buildSVolume, buildConcLUT, NS } from '../src/core/contrast.js';
import { buildFlowVolume, buildFlowLUT, noteArrivals, organGain, buildView, drawView } from '../src/core/contrastFlow.js';

const file = (p) => readFileSync(new URL('../public/models/' + p, import.meta.url)), json = (p) => JSON.parse(file(p));
const P = { volume_ml: 100, rate_ml_s: 4, volume2_ml: 0, rate2_ml_s: 2, conc_mgi_ml: 350, saline_ml: 40, saline_rate_ml_s: 4, delay_s: 0, site: 'basilic' };
const near = (a, b, e, m) => assert.ok(Math.abs(a - b) <= e, `${m || ''} ${a} is not ${b} ± ${e}`);

test('a programme: its phases, its length, and what has gone in', () => {
  const ph = I.phases({ ...P, delay_s: 5, volume2_ml: 30 });
  assert.deepEqual(ph.map((p) => p.kind), ['delay', 'cm', 'cm2', 'nacl']); near(I.seconds(ph), 5 + 25 + 15 + 10, 1e-9);
  assert.equal(I.stateAt(ph, 3).on, false); assert.equal(I.stateAt(ph, 3).kind, 'delay');
  const s = I.stateAt(ph, 5 + 25 + 5); assert.equal(s.kind, 'cm2'); near(s.given.cm, 100, 1e-9); near(s.given.cm2, 10, 1e-9); assert.equal(s.given.nacl, 0);
  const cut = I.stateAt(ph, 60, 15); assert.ok(cut.over); near(cut.given.cm, 40, 1e-9, 'stopped at 15 s'); assert.equal(cut.given.nacl, 0);
  assert.equal(I.stateAt(ph, null).f, 0); near(I.iodineG({ ...P, volume2_ml: 30 }), 45.5, 1e-9); assert.equal(I.clock(75.9), '01:15');
});

test('the pressure limit slows a flow the line will not take, and the volume still goes in', () => {
  const fine = I.phases(P, { limit: 17, gauge: 20 }); assert.equal(I.slowed(fine), undefined); assert.equal(fine[1].rate, 4);
  const ph = I.phases({ ...P, rate_ml_s: 10 }, { limit: 10, gauge: 22 }), q = ph[1];
  assert.equal(I.slowed(ph), q); assert.ok(q.rate < 10 && q.bar <= 10 + 1e-9); near(q.t * q.rate, 100, 1e-9); assert.equal(I.toSolve({ ...P, rate_ml_s: 10 }, { limit: 10, gauge: 22 }).rate_ml_s, q.rate);
  assert.ok(I.pressureBar(4, 350, 22) > I.pressureBar(4, 350, 18)); assert.ok(I.pressureBar(4, 400, 20) > I.pressureBar(4, 300, 20)); assert.ok(I.pressureBar(4, 0, 20) < I.pressureBar(4, 300, 20));
  const tr = I.pressureTrace(fine); near(tr[200], fine[1].bar, 0.05, 'settled'); assert.ok(tr.at(-1) < 0.1);
});

test('every saved programme fits the bottles and the fields', () => {
  for (const p of I.PROGRAMS) {
    assert.ok(p.volume_ml + p.volume2_ml <= I.BOTTLES.cm && p.saline_ml <= I.BOTTLES.nacl, p.name); assert.deepEqual(I.PROGRAM_KEYS.filter((k) => !Number.isFinite(p[k])), [], p.name);
    for (const f of Object.values(I.FIELDS).flat()) assert.ok(p[f[0]] >= f[3] && p[f[0]] <= f[4], `${p.name}: ${f[0]}`);
  }
});

// the solver was written in Python first; what that one worked out for the models is still shipped with them
test('the bolus is the one the first solver worked out', () => {
  for (const f of ['chest/chest.contrast', 'chest/chest.contrast.femoral', 'chestabdopelvis/chestabdopelvis.contrast.central']) {
    const j = json(f + '.json'), T = decodeTimeline(j), R = solveBolus(json(f.replace(/\.contrast.*/, '.vessels.json')), { ...j.injection, ...j.patient, delay_s: 0 }); let worst = 0;
    for (const [k, a] of [...T.vessels, ...T.organs]) { const b = R.vessels.get(k) || R.organs.get(k); assert.equal(b?.length, a.length, `${f}: ${k}`); for (let i = 0; i < a.length; i++) worst = Math.max(worst, Math.abs(a[i] - b[i])); }
    assert.ok(worst < 0.0075, `${f}: ${worst} mgI/mL apart`); assert.ok(Math.abs(R.audit.error) < 0.02);
  }
});
const V = json('chest/chest.vessels.json'), mean = (f, nS, t) => { let s = 0; for (let k = 0; k < nS; k++) s += f[t * nS + k]; return s / nS; }, peak = (R, id) => { const f = R.vessels.get(id); let b = [0, 0]; for (let t = 0; t < R.nT; t++) { const v = mean(f, R.nS, t); if (v > b[0]) b = [v, t]; } return b; };
test('flow, heart and an early stop change the bolus the way they should', () => {
  const go = (o) => solveBolus(V, { ...P, ...o }, { seconds: 90 }), a = go({}), [pa, tpa] = peak(a, 30), [ao, tao] = peak(a, 29);
  assert.ok(tpa < tao, 'the lung artery peaks first'); assert.ok(ao > 5 && pa > 5);
  assert.ok(peak(go({ rate_ml_s: 6 }), 29)[0] > ao, 'faster is brighter'); assert.ok(peak(go({ delay_s: 10 }), 29)[1] >= tao + 9, 'a delay is a delay');
  const cut = go({ stop_s: 8 }); assert.ok(peak(cut, 29)[0] < ao * 0.8, 'stopped early is less'); assert.ok(peak(go({ cardiac_output_l_min: 3 }), 29)[1] > tao, 'a weak heart is later');
});

/* ---- how it lies inside things: the chest, whole */
const H = json('chestabdopelvis/chestabdopelvis.model.json'), buf = (p, T) => { const b = file(p); return new T(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)); };
const mat = buf('chestabdopelvis/chestabdopelvis.mat.bin', Uint8Array), W = json('chestabdopelvis/chestabdopelvis.vessels.json'), sVol = buildSVolume(mat, buf('chestabdopelvis/chestabdopelvis.arclen.bin', Uint16Array));
const F = buildFlowVolume(mat, H.dims, H.spacing, sVol, W), T = noteArrivals(solveBolus(W, P)), plain = (t) => buildConcLUT(T, t), at = (lut, id, keep = () => true) => { let s = 0, n = 0; for (let i = 0; i < mat.length; i += 1) if (mat[i] === id && keep(F.vol[i])) { s += lut[id * NS + F.vol[i]]; n++; } return s / n; };
test('an organ’s average is what the solver said, however the iodine lies in it', () => {
  for (const t of [20, 35, 70]) { const lut = buildFlowLUT(T, t, F), q = plain(t); for (const id of [11, 12, 13]) near(at(lut, id), q[id * NS], 0.02 * Math.max(0.05, q[id * NS]), `material ${id} at ${t} s`); }
});
test('the right heart fills before the left, and its muscle takes up less', () => {
  const side = (t, f) => at(buildFlowLUT(T, t, F), 15, f), R = (b) => b < 32, L = (b) => b >= 192 && b < 224, M = (b) => b >= 224;
  assert.ok(side(9, R) > 4 * side(9, L), 'early: right only'); assert.ok(side(40, L) > side(40, R) * 0.9, 'later: left as well'); assert.ok(side(28, M) < 0.5 * side(28, L), 'the muscle');
});
test('the kidney’s cortex is bright before its middle, and evens out', () => {
  const r = (t) => { const l = buildFlowLUT(T, t, F); return at(l, 13, (b) => b < 40) / at(l, 13, (b) => b > 215); }; assert.ok(r(30) > 2, `${r(30)}`); assert.ok(r(120) < 1.25, `${r(120)}`);
  assert.ok(organGain(13, 0, 5) > organGain(13, 1, 5));
});
test('the stream leads the wall in a vessel, and nothing jumps from one half second to the next', () => {
  const l = buildFlowLUT(T, 15, F); assert.ok(l[29 * NS + 80 + 7] > l[29 * NS + 80], 'rising: the middle first');
  let worst = 0; for (let t = 5; t < 60; t += 0.5) { const a = buildFlowLUT(T, t, F), b = buildFlowLUT(T, t + 0.5, F); for (let k = 0; k < NS; k++) worst = Math.max(worst, Math.abs(a[29 * NS + k] - b[29 * NS + k])); }
  assert.ok(worst < 3, `${worst} mgI/mL in half a second`); assert.ok(l.every(Number.isFinite));
});
test('the picture from the front lights where the iodine is', () => {
  const v = buildView(mat, H.dims, H.spacing, F.vol, 60), a = new Uint8ClampedArray(v.w * v.h * 4), b = new Uint8ClampedArray(a.length), sum = (x) => { let s = 0; for (let i = 0; i < x.length; i += 4) s += x[i]; return s; };
  drawView(v, null, a); drawView(v, buildFlowLUT(T, 28, F), b); assert.ok(sum(b) > 1.3 * sum(a)); assert.equal(a[3], 255);
});

test('only the injector writes the map that places the iodine', () => {
  const dir = new URL('../src/', import.meta.url), bad = [];
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.js') && n !== 'injector.js')) if (/(?:\bC|contrast)\.sVol\s*=[^=]/.test(readFileSync(new URL(f, dir), 'utf8'))) bad.push(f);
  assert.deepEqual(bad, [], 'the guidewire and the colour box keep their own (C.arcVol)');
});
