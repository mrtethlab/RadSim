/* What the films' picture bakes share: each group of equal tiles packed into one 8-bit sheet with its
   manifest entry, { file, cols, w, h, tiles: { name: index } } (read back by kit/picture.js
   loadSheets), and a process to a group, since they share nothing. Not bundled; node only.
   A tile is { nx, ny, g: bytes }. */
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { png } from './build-anim-mri-tools.mjs';

export const OUT = new URL('../apps/web/public/anim/', import.meta.url);
function pack(file, tiles) {
  const names = Object.keys(tiles), w = Math.max(...names.map((k) => tiles[k].nx)), h = Math.max(...names.map((k) => tiles[k].ny)), cols = Math.min(4, names.length), rows = Math.ceil(names.length / cols);
  const o = new Uint8Array(cols * w * rows * h);
  names.forEach((k, i) => { const t = tiles[k], x0 = (i % cols) * w, y0 = Math.floor(i / cols) * h; for (let y = 0; y < t.ny; y++) o.set(t.g.subarray(y * t.nx, (y + 1) * t.nx), (y0 + y) * cols * w + x0); });
  png(new URL(file, OUT), cols * w, rows * h, o);
  return { file, cols, w, h, tiles: Object.fromEntries(names.map((k, i) => [k, i])) };
}
/* Run as a script (node <bake>): every group, and the manifest. With a group's name: that one, its
   entry printed and the manifest left alone. Imported by another bake: nothing. */
export async function bake(url, GROUPS, { prefix, manifest }) {
  if (!process.argv[1] || url !== pathToFileURL(process.argv[1]).href) return;
  const one = process.argv[2];
  if (one) { console.log('@@' + JSON.stringify(pack(`${prefix}_${one}.png`, GROUPS[one]()))); return; }
  const out = await Promise.all(Object.keys(GROUPS).map((g) => new Promise((res, rej) => {
    const p = spawn(process.execPath, [fileURLToPath(url), g], { stdio: ['ignore', 'pipe', 'inherit'] }); let s = '';
    p.stdout.on('data', (b) => { s += b; }); p.on('close', (code) => (code ? rej(new Error(`${g}: exit ${code}`)) : res([g, JSON.parse(s.split('@@')[1])])));
  })));
  writeFileSync(new URL(manifest, OUT), JSON.stringify(Object.fromEntries(out)));
  for (const [g, e] of out) console.log(g, Object.keys(e.tiles).join(' '));
}
