// MRI: slice geometry, the safety form, and the sound worked out from the gradients.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stack, turnOn, moveOn, project, orientText, posText, edgeLetter, rotation, toModel, toScanner, sliceCentre, dot, PLANES } from '../src/core/mrGeom.js';
import { makePatient, resolve, QUESTIONS, ACTIONS } from '../src/core/mrSafety.js';
import { render } from '../src/core/mrSound.js';
import { EXAMS, protocolOf } from '../src/core/mrProtocols.js';

const near = (a, b, e = 1e-6) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < e, `${a} / ${b}`));

test('images are hung the standard way: right on the left, front on top or on the left, head up', () => {
  const L = (o) => { const s = stack(o, [0, 0, 0]), m = (v) => v.map((x) => -x); return [edgeLetter(m(s.r)), edgeLetter(s.r), edgeLetter(m(s.q)), edgeLetter(s.q)].join(''); };
  assert.equal(L('ax'), 'RLAP'); assert.equal(L('cor'), 'RLHF'); assert.equal(L('sag'), 'APHF');
  assert.equal(edgeLetter([0.8, 0.6, 0]), 'LP');
});

test('orientation and position are written the way the console writes them', () => {
  assert.equal(orientText(stack('ax', [0, 0, 0])), 'Transversal'); assert.match(orientText(turnOn(stack('ax', [0, 0, 0]), PLANES.sag, 12)), /^T > C -?12\.0$/);
  assert.equal(posText([3.2, -12, 45.1]).replace(/\s+/g, ' '), 'L 3.2 A 12.0 H 45.1'); assert.match(posText([-1, 1, -1]), /^R.*P.*F/);
});

test('a stack dragged and turned on a localizer is drawn where it was dragged to', () => {
  const view = { c: [0, 0, 0], ...PLANES.sag }, st = { ...stack('ax', [0, 0, 0]), slices: 9, thk: 4, gap: 0.25 }, a = project(st, view, 220), b = project(moveOn(st, view, 6, -15), view, 220);
  assert.equal(a.kind, 'lines'); assert.equal(a.lines.length, 9);
  const mid = (p) => { const l = p.lines[4]; return [(l[0] + l[2]) / 2, (l[1] + l[3]) / 2]; }; near(mid(b).map((v, i) => v - mid(a)[i]), [6, -15], 1e-6);
  const gap = (p) => Math.abs((p.lines[1][1] + p.lines[1][3]) / 2 - (p.lines[0][1] + p.lines[0][3]) / 2); assert.ok(Math.abs(gap(a) - 5) < 1e-6, `slices 5 mm apart, ${gap(a)}`);
  const t = turnOn(st, view, 20); for (const [u, v] of [[t.r, t.q], [t.r, t.n], [t.q, t.n]]) assert.ok(Math.abs(dot(u, v)) < 1e-9);
  const l = project(t, view, 220).lines[4], ang = Math.abs(Math.atan2(l[3] - l[1], l[2] - l[0]) * 180 / Math.PI); assert.ok(Math.abs(Math.min(ang, 180 - ang) - 20) < 1e-6, `${ang}`);
  assert.equal(project(st, { c: [0, 0, 0], ...PLANES.ax }, 220).kind, 'face');
  near(sliceCentre(st, 4), [0, 0, 0]); near(sliceCentre(st, 5), [0, 0, 5]);
});

test('the patient lies a little crooked: scanner to model and back is where it started', () => {
  const pose = { R: rotation(7, -4, 5), o: [3, -8, 21] }; for (const p of [[0, 0, 0], [40, -25, 60], [-90, 70, -110]]) near(toScanner(pose, toModel(pose, p)), p, 1e-9);
});

test('screening: every yes has a right action, the wrong ones say why, and a hold stops the exam', () => {
  for (const q of QUESTIONS) for (const y of q.yes) {
    assert.ok(y.act.length && y.act.every((a) => ACTIONS[a]), `${q.id}: ${y.act}`); assert.ok(y.a && y.then, q.id);
    for (const a of Object.keys(ACTIONS)) { const r = resolve({ yes: y }, a); assert.equal(r.ok, y.act.includes(a)); assert.ok(r.text, `${q.id} ${a}`); if (r.ok) assert.equal(r.stop, !!y.stop); }
    if (y.stop) assert.ok(!y.act.includes('note'), `${q.id}: a hold may not also be waved through`);
  }
});

test('patients: named as generated, the contrast questions only with contrast, and some must not be scanned', () => {
  let stops = 0; for (let s = 1; s <= 400; s++) { const exam = Object.keys(EXAMS)[s % 4], p = makePatient(s, exam, { contrast: s % 2 === 0 }); assert.equal(p.tag, '(GENERATED NAME)'); assert.ok(p.form.some((f) => f.yes)); assert.deepEqual(makePatient(s, exam, { contrast: s % 2 === 0 }), p);
    const gd = QUESTIONS.filter((q) => q.gd).map((q) => q.id); assert.equal(p.form.some((f) => gd.includes(f.id)), s % 2 === 0); if (p.form.some((f) => f.yes?.stop)) stops++; assert.ok(p.kg > 40 && p.kg < 130); }
  assert.ok(stops > 15 && stops < 200, `${stops} of 400 held`); for (let s = 1; s < 100; s++) assert.ok(!makePatient(s, 'brain', { clear: true }).form.some((f) => f.yes?.stop));
});

/* the strongest pitch between lo and hi in a sound, by brute force */
function pitch({ data, rate }, lo, hi) { let best = 0, f0 = 0; const n = Math.min(data.length, rate); for (let f = lo; f <= hi; f += 2) { let a = 0, b = 0; for (let i = 0; i < n; i++) { const w = 2 * Math.PI * f * i / rate; a += data[i] * Math.cos(w); b += data[i] * Math.sin(w); } const m = a * a + b * b; if (m > best) { best = m; f0 = f; } } return f0; }

test('the sound is the gradients: the EPI rings at its readout, loud, and louder at 3 T', () => {
  const P = (exam, name, b0 = 3) => protocolOf(exam, EXAMS[exam].steps.find((s) => s.name === name), b0), epi = P('brain', 'ep2d_diff_3scan_trace_tra'), s = render(epi, 3, { spanMs: 1200 });
  const f = pitch(s, 350, 1500), esp = 1000 / epi.bw + 0.26, tone = 500 / esp; assert.ok([1, 2, 3].some((h) => Math.abs(f / (tone * h) - 1) < 0.05), `${f} Hz, readout ${tone.toFixed(0)} Hz`);
  assert.ok(s.db > 100 && s.db < 122, `${s.db} dB(A)`); assert.ok(render(epi, 1.5, { spanMs: 1200 }).db < s.db - 4);
  const dbs = Object.entries(EXAMS).flatMap(([e, E]) => E.steps.map((st) => [st.name, render(protocolOf(e, st, 3), 3, { spanMs: 900 }).db])); for (const [n, d] of dbs) assert.ok(d > 75 && d < 122, `${n} ${d}`);
  let pk = 0; for (const v of s.data) { assert.ok(Number.isFinite(v)); pk = Math.max(pk, Math.abs(v)); } assert.ok(pk > 0.05 && pk <= 1);
});

test('the compressor recording loops without a click: each end of the file repeats the other end of the loop', () => {
  const src = (f) => readFileSync(new URL(`../${f}`, import.meta.url)), file = src('src/audio/sound.js').toString().match(/coldHead: '([^']+)'/)[1], w = src(`public/${file}`);
  assert.equal(w.toString('latin1', 0, 4) + w.toString('latin1', 8, 12), 'RIFFWAVE'); const ch = w.readUInt16LE(22), rate = w.readUInt32LE(24), n = w.readUInt32LE(40) / 2 / ch, at = (i, c = 0) => w.readInt16LE(44 + (i * ch + c) * 2);
  const pad = Math.round(+src('src/mriAudio.js').toString().match(/COLD_PAD = ([\d.]+)/)[1] * rate), L = n - 2 * pad; assert.ok(L / rate > 3 && L / rate < 6, `${L / rate} s`);
  let pk = 0; for (let i = 0; i < n; i++) pk = Math.max(pk, Math.abs(at(i))); assert.ok(pk > 6000 && pk < 32000, `peak ${pk}`);
  for (let c = 0; c < ch; c++) for (let i = 0; i < 2 * pad; i++) assert.ok(Math.abs(at(i, c) - at(i + L, c)) <= 3, `channel ${c}, sample ${i}`);
});
