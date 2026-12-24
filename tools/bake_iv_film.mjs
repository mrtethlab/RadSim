/* The flush's sleeve, simulated (apps/web/src/core/ivFilm.js) and written for ivKit.js to show:
       node tools/bake_iv_film.mjs
   -> apps/web/public/models/ivkit/film.bin.gz: every frame's points (pack, in the same file). */
import { gzipSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { SLEEVE, clearOf, pack, simulate } from '../apps/web/src/core/ivFilm.js';

const t0 = Date.now(), F = simulate(), n = F[0].length;
const dir = new URL('../apps/web/public/models/ivkit/', import.meta.url); mkdirSync(dir, { recursive: true });
const gz = gzipSync(pack(F), { level: 9 }); writeFileSync(new URL('film.bin.gz', dir), gz);
let low = 9; F.slice(0, -1).forEach((f) => { for (let i = 0; i < n; i += 3) low = Math.min(low, clearOf(f[i], f[i + 1], f[i + 2])); });
console.log(`${F.length} frames of ${n / 3} points (${SLEEVE.nu} x ${SLEEVE.nv}) in ${Date.now() - t0} ms; nearest the syringe ${low.toFixed(3)} cm; ${gz.length >> 10} KB`);
