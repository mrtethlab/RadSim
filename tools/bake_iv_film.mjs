/* The flush's sleeve, simulated (apps/web/src/core/ivFilm.js) and written for ivKit.js to show:
       node tools/bake_iv_film.mjs
   -> apps/web/public/models/ivkit/film.bin.gz: every frame's points, int16, 1/2000 cm, each less the
   frame before it (the first less the point before it), low bytes then high bytes. */
import { gzipSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { SLEEVE, clearOf, simulate } from '../apps/web/src/core/ivFilm.js';

const t0 = Date.now(), F = simulate(), n = F[0].length, all = new Int16Array(n * F.length), S = 2000;
F.forEach((f, k) => { for (let i = 0; i < n; i++) all[k * n + i] = Math.round(f[i] * S); });
const d = new Int16Array(all.length);
for (let k = 0; k < F.length; k++) for (let i = 0; i < n; i++) d[k * n + i] = all[k * n + i] - (k ? all[(k - 1) * n + i] : i >= 3 ? all[i - 3] : 0);
const b = new Uint8Array(d.length * 2); for (let i = 0; i < d.length; i++) { b[i] = d[i] & 255; b[d.length + i] = (d[i] >> 8) & 255; }
const dir = new URL('../apps/web/public/models/ivkit/', import.meta.url); mkdirSync(dir, { recursive: true });
const gz = gzipSync(b, { level: 9 }); writeFileSync(new URL('film.bin.gz', dir), gz);
let low = 9; F.slice(0, -1).forEach((f) => { for (let i = 0; i < n; i += 3) low = Math.min(low, clearOf(f[i], f[i + 1], f[i + 2])); });
console.log(`${F.length} frames of ${n / 3} points (${SLEEVE.nu} x ${SLEEVE.nv}) in ${Date.now() - t0} ms; nearest the syringe ${low.toFixed(3)} cm; ${gz.length >> 10} KB`);
