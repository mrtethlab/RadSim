// The flush's loose sleeve as it ships (public/models/ivkit/film.bin.gz, tools/bake_iv_film.mjs)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { SLEEVE, LAID, clearOf, filmAt, pack, unpack } from '../src/core/ivFilm.js';

const raw = new Uint8Array(gunzipSync(readFileSync(new URL('../public/models/ivkit/film.bin.gz', import.meta.url))));
const F = unpack(raw), { nu, nv, L, W, frames } = SLEEVE, at = (f, i, j) => { const q = 3 * (j * (nu + 1) + i); return [f[q], f[q + 1], f[q + 2]]; };
const far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

test('the file holds every frame of the tear and the empty sleeve after it, and packs back to itself', () => {
  assert.equal(F.length, frames + 1); assert.deepEqual(pack(F), raw);
});
test('the film stays off the table and out of the syringe, in the frames and all the way between them', () => {
  const p = new Float32Array(F[0].length), n = 4 * (frames - 1);
  for (let k = 0; k <= n; k++) {
    filmAt(F, k / n, 0, p); let low = 9, y = 9;
    for (let q = 0; q < p.length; q += 3) { y = Math.min(y, p[q + 1]); low = Math.min(low, clearOf(p[q], p[q + 1], p[q + 2])); }
    assert.ok(y > 0.02, `at ${k / 4}: ${y} cm over the table`); assert.ok(low > -0.02, `at ${k / 4}: ${low} cm from the syringe`);
  }
  filmAt(F, 1, 1, p); assert.ok(p.every((v, q) => Math.abs(v - F[frames][q]) < 1e-6));
});
test('it is a film: hardly a thread of it stretches, but where the fingers draw on it, and none once it is let go', () => {
  F.forEach((f, k) => {
    let n = 0, long = 0;
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) for (const [di, dj, l] of [[1, 0, 2 * W / nu], [0, 1, L / nv]]) if (i + di <= nu && j + dj <= nv) { n++; long += far(at(f, i, j), at(f, i + di, j + dj)) > 1.125 * l; }
    assert.ok(long <= (k < frames - 1 ? 0.03 * n : 0), `frame ${k}: ${long} of ${n}`);
  });
});
test('whole at first and loose on the syringe; torn open from one end to the other', () => {
  const gap = (f, j) => far(at(f, 0, j), at(f, nu, j));
  for (let j = 0; j <= nv; j++) assert.ok(gap(F[0], j) < 0.01);
  // (loose: along the barrel its sides stand well off it, and not evenly, as a box's would)
  for (const i of [nu / 4, 3 * nu / 4]) { const o = []; for (let j = 0; j <= nv; j++) { const p = at(F[0], i, j); if (p[0] > LAID.x - 6 && p[0] < LAID.x - 1) o.push(clearOf(...p)); } assert.ok(Math.min(...o) > 0.4 && Math.max(...o) - Math.min(...o) > 0.12, `${Math.min(...o)}..${Math.max(...o)}`); }
  const open = F.slice(0, frames).map((f) => { let n = 0; for (let j = 0; j <= nv; j++) n += gap(f, j) > 0.4; return n; });
  for (let k = 1; k < frames; k++) assert.ok(open[k] >= open[k - 1] - 2, open.join());
  assert.ok(open.at(-1) > 0.9 * nv, open.join());
});
