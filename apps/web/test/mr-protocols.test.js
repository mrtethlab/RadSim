// MRI: every protocol runs at both fields, what the console refuses, and that its fixes fix it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { derive, conflicts, sarOf, fmtTA, THREE_D } from '../src/core/mrSequence.js';
import { EXAMS, protocolOf, idealStack, program } from '../src/core/mrProtocols.js';
import { judge } from '../src/core/mrGeom.js';

const ALL = []; for (const [exam, E] of Object.entries(EXAMS)) for (const step of E.steps) for (const b0 of [1.5, 3]) ALL.push({ exam, E, step, b0, p: protocolOf(exam, step, b0), id: `${exam} ${step.name} ${b0} T` });

test('every protocol opens without a conflict, inside the heating and stimulation limits', () => {
  for (const { E, p, b0, id } of ALL) {
    assert.deepEqual(conflicts(p, b0, E.region, 75).map((c) => `${c.title}: ${c.text}`), [], id);
    const d = derive(p, b0); assert.ok(sarOf(p, b0, E.region, 75, d).mode === 'normal' && d.pns < 100, id);
  }
});

test('scan times are what they are on a scanner', () => {
  const ta = (exam, name, b0 = 3) => derive(protocolOf(exam, EXAMS[exam].steps.find((s) => s.name === name), b0), b0).taMs / 1000;
  assert.ok(ta('brain', 't1_mprage_sag_iso') > 240 && ta('brain', 't1_mprage_sag_iso') < 400); assert.ok(ta('brain', 'ep2d_diff_3scan_trace_tra') < 90);
  assert.ok(ta('brain', 't2_tirm_tra_dark-fluid') > 120 && ta('brain', 't2_tirm_tra_dark-fluid') < 260);
  for (const { p, b0, id } of ALL) { const s = derive(p, b0).taMs / 1000; assert.ok(s > 5 && s < 420, `${id} ${s}`); if (p.resp === 'hold') assert.ok(s / (p.conc || 1) / (p.holds || 1) <= 22, `${id} breath-hold ${s}`); }
  assert.equal(fmtTA(83000), '1:23'); assert.equal(fmtTA(0), '0:00');
});

test('time: averages double it, turbo factor and PAT cut it, thickness costs nothing', () => {
  const p = protocolOf('brain', EXAMS.brain.steps.find((s) => s.name === 't2_tse_tra_4mm'), 3), t = (o) => derive({ ...p, ...o }, 3).taMs;
  assert.ok(t({ nex: 2 }) > 1.8 * t({ nex: 1 }) && t({ pat: 1 }) > 1.4 * t({ pat: 2 }) && t({ etl: 7 }) > 1.7 * t({ etl: 14 })); assert.equal(t({ thk: 8 }), t({}));
});

test('the console refuses what the scanner cannot do', () => {
  const p = protocolOf('brain', EXAMS.brain.steps.find((s) => s.name === 't2_tse_tra_4mm'), 3), ids = (o, b = 3) => conflicts({ ...p, ...o }, b, 'head', 75).map((c) => c.id);
  assert.ok(ids({ te: 5 }).includes('te'), 'an echo before the first echo');
  assert.ok(ids({ te: 400 }).includes('te'), 'an echo after the last');
  assert.ok(ids({ tr: 1200 }).includes('slices')); assert.ok(ids({ slices: 80 }).includes('slices'));
  assert.ok(ids({ refFa: 180, tr: 3000, slices: 40, conc: 2, etl: 24 }).includes('sar'));
  assert.ok(!ids({ refFa: 180, tr: 3000, slices: 40, conc: 2, etl: 24 }, 1.5).includes('sar'), 'the same pulses at half the field heat a quarter');
  const v = protocolOf('abdomen', EXAMS.abdomen.steps.find((s) => s.id === 'pre'), 3); assert.ok(conflicts({ ...v, te: 0.4 }, 3, 'body').some((c) => c.id === 'te')); assert.ok(conflicts({ ...v, pat: 1, nex: 2 }, 3, 'body').some((c) => c.id === 'hold'));
});

test('the changes it offers do resolve what it refused, from any protocol', () => {
  const spoil = [{ te: 1 }, { te: 300 }, { tr: 300 }, { slices: 90 }, { refFa: 180, fa: 170 }, { bw: 1800 }, { thk: 1, base: 512 }, { fatsat: 'fs', tr: 500 }]; let n = 0;
  for (const { E, p, b0, id } of ALL) for (const s of spoil) {
    let q = { ...p }; for (const k in s) if (k in p) q[k] = s[k];
    for (let i = 0; i < 12; i++) { const c = conflicts(q, b0, E.region, 75).find((x) => x.block); if (!c) break; assert.ok(c.fixes.length, `${id} ${c.title}: nothing offered`); q = { ...q, ...c.fixes[0].set }; n++; if (i === 11) assert.fail(`${id} ${JSON.stringify(s)} still refused: ${c.title} ${c.text}`); }
  }
  assert.ok(n > 60, `${n} fixes tried`);
});

test('each ideal stack covers its anatomy square on, and the off-plane one is caught', () => {
  for (const { exam, step, p, id } of ALL) {
    if (!step.at) continue; const st = { ...idealStack(exam, step), slices: p.slices, thk: p.thk, gap: p.gap || 0 }, E = EXAMS[exam], fp = p.fov * (p.phFov || 1);
    const j = judge(st, { n: idealStack(exam, step).n, cover: step.cover || E.cover }, p.fov, fp, p.phase || 'r'); assert.ok(j.angle < 0.01, id);
    const c = Math.cos(0.3), s = Math.sin(0.3), t = { ...st, n: st.n.map((v, i) => v * c + st.r[i] * s) }; assert.ok(judge(t, { n: st.n, cover: [] }, p.fov, fp, 'r').angle > 15, id);
  }
});

test('optional steps join the program only when they are asked for', () => {
  const n = (o) => program('brain', o).map((s) => s.name); assert.ok(!n({}).some((x) => /tof|_gd/.test(x)) && n({ angio: true }).some((x) => /tof/.test(x)) && n({ contrast: true }).some((x) => /_gd/.test(x)));
  assert.ok(program('abdomen', { contrast: true }).filter((s) => s.gd).length === 3); for (const E of Object.values(EXAMS)) assert.match(E.steps[0].name, /localizer/);
  for (const { step, p } of ALL) if (THREE_D.has(p.type)) assert.ok(p.slices >= 40, step.name);
});
