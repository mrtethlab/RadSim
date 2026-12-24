import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { vesselPath, nearest, buildGeometry, ringAt, STEP } from '../src/core/ivGeometry.js';
import { makeCaster } from '../src/core/skinField.js';

const cfg = JSON.parse(readFileSync(new URL('../src/data/iv.json', import.meta.url), 'utf8'));
const off = (path, p) => { let m = Infinity; for (let i = 0; i < path.length - 1; i++) { const [a, b] = [path[i], path[i + 1]], d = [b[0] - a[0], b[1] - a[1]], t = Math.max(0, Math.min(1, ((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1]) / (d[0] ** 2 + d[1] ** 2))); m = Math.min(m, Math.hypot(a[0] + d[0] * t - p[0], a[1] + d[1] * t - p[1])); } return m; };

test('a vessel runs through every point of its data, near the line between them, in even steps', () => {
  for (const s of Object.values(cfg.sites)) for (const [i, v] of s.veins.entries()) {
    const pts = vesselPath(v.path, 1.3 + i * 2.1);
    for (const p of v.path) assert.ok(Math.min(...pts.map((q) => Math.hypot(q[0] - p[0], q[1] - p[1]))) <= STEP / 2 + 0.03, `${v.id} misses ${p}`);
    for (const q of pts) assert.ok(off(v.path, q) < 0.42, `${v.id} strays ${off(v.path, q).toFixed(2)} cm at ${q.map((x) => x.toFixed(1))}`);
    for (let k = 1; k < pts.length - 1; k++) { const d = Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]); assert.ok(d > STEP * 0.9 && d < STEP * 1.02, `${v.id} step ${d}`); }
    // no kinks: the direction turns by less than 25 degrees from one step to the next
    for (let k = 2; k < pts.length - 1; k++) { const a = Math.atan2(pts[k][1] - pts[k - 1][1], pts[k][0] - pts[k - 1][0]) - Math.atan2(pts[k - 1][1] - pts[k - 2][1], pts[k - 1][0] - pts[k - 2][0]); assert.ok(Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) < 0.44, `${v.id} kinks`); }
  }
});

// a straight limb of radius 4 along z, for the coordinates
const T = []; { const at = (i, j) => [4 * Math.cos(i / 96 * 2 * Math.PI), 4 * Math.sin(i / 96 * 2 * Math.PI), -20 + j]; for (let j = 0; j < 40; j++) for (let i = 0; i < 96; i++) T.push(...at(i, j), ...at(i + 1, j), ...at(i + 1, j + 1), ...at(i, j), ...at(i + 1, j + 1), ...at(i, j + 1)); }
const G = buildGeometry({ subject: 'arm', frame: { origin: [0, 0, 0], along: [0, 0, 1], lateral: [1, 0, 0], outward: [0, 1, 0] }, veins: [{ id: 'v', path: [[-5, 1], [5, 1]], valves: [[2, 1.05]] }] }, 'x', makeCaster(Float32Array.from(T)), {});

test('(a, l) to the skin and back; the normal points out; a valve sits on its vein', () => {
  for (const [a, l] of [[0, 0], [3, 2.5], [-6, -4]]) {
    const w = G.worldAt(a, l), q = G.paramOf(G.fromWorld(w)), n = G.normalAt(a, l);
    assert.ok(Math.abs(q.a - a) < 1e-6 && Math.abs(q.l - l) < 0.01, `${q.a} ${q.l}`);
    assert.ok(Math.abs(w[0] - 4 * Math.sin(l / 4)) < 0.01 && n[0] * w[0] + n[1] * w[1] > 3.98);
  }
  const v = G.feats[0]; assert.ok(v.pts.some((p) => p === v.valves[0])); assert.ok(nearest(v, 2, 1).dist < 0.12);
});
test('a ring round the limb touches the skin all round', () => {
  const r = ringAt(G, 6); for (let i = 0; i < 12; i++) { const { p } = r.at(i / 12 * 2 * Math.PI, 0.5); assert.ok(Math.abs(Math.hypot(p[0], p[1]) - 4) < 0.01 && Math.abs(p[2] - 6.5) < 1e-6); }
});
test('a line laid from the site keeps to the top of a round limb, and where it is held it is left alone', () => {
  for (const l of [-9, -5, 0, 3, 5.5, 9]) { const w = G.worldAt(-8, l), q = G.onTop(w), p = G.paramOf(G.fromWorld(q)); assert.ok(Math.abs(p.l) <= 0.55 * 4 + 0.02, `${l} -> ${p.l}`); assert.ok(p.l * l >= 0 && Math.abs(p.a + 8) < 1e-6); assert.ok(q[1] > 3); assert.deepEqual(G.onTop(w, 0), w); }
});
test('on a limb that tapers a straight line down it stays straight: no step from one half centimetre to the next', () => {
  // (a cone, as a forearm is: 5 cm at the elbow's end, 2.6 at the wrist's)
  const C = [], r = (z) => 3.8 + 0.06 * z, at = (i, j) => [r(j - 20) * Math.cos(i / 192 * 2 * Math.PI), r(j - 20) * Math.sin(i / 192 * 2 * Math.PI), j - 20];
  for (let j = 0; j < 40; j++) for (let i = 0; i < 192; i++) C.push(...at(i, j), ...at(i + 1, j), ...at(i + 1, j + 1), ...at(i, j), ...at(i + 1, j + 1), ...at(i, j + 1));
  const K = buildGeometry({ subject: 'arm', frame: { origin: [0, 0, 0], along: [0, 0, 1], lateral: [1, 0, 0], outward: [0, 1, 0] }, veins: [] }, 'x', makeCaster(Float32Array.from(C)), {});
  for (const l of [-3, 1.5, 4]) {
    const phi = []; for (let a = -8; a <= 8; a += 0.05) { const w = K.worldAt(a, l); phi.push(Math.atan2(w[0], w[1])); }
    const step = phi.slice(1).map((p, i) => (p - phi[i]) * 3.8), most = Math.max(...step.map(Math.abs));
    assert.ok(most < 0.01, `${l} cm round: a step of ${(10 * most).toFixed(2)} mm in half a millimetre`);
    const q = K.paramOf(K.fromWorld(K.worldAt(2.23, l))); assert.ok(Math.abs(q.l - l) < 0.01);
  }
});
