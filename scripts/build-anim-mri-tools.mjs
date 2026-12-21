/* Tools for the MRI film's bake (build-anim-mri.mjs): the MR models read from disk, a scan by the app's own
   engine, 8-bit PNG files. Not bundled; node only. */
import { readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync, deflateSync, crc32 } from 'node:zlib';
import { simulateSlice } from '../apps/web/src/core/mrRecon.js';
import { stack } from '../apps/web/src/core/mrGeom.js';

const pub = new URL('../apps/web/public/', import.meta.url);
export function loadVol(name) {
  const base = new URL(`models/${name}/`, pub), j = JSON.parse(readFileSync(new URL(`${name}.mr.json`, base), 'utf8'));
  const b = j.b0map ? readFileSync(new URL(j.b0map.file, base)) : null;
  return { name, data: new Uint8Array(gunzipSync(readFileSync(new URL(j.volume, base)))), dims: j.dims, spacing: j.spacing, origin: j.origin,
    codes: j.codes.map((c) => ({ ...c })), landmarks: j.landmarks, discs: j.discs,
    b0map: b ? { ...j.b0map, data: new Int8Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)) } : null };
}
// a copy whose voxels may be painted on without touching the first
export const fork = (v) => ({ ...v, data: v.data.slice(), codes: v.codes.map((c) => ({ ...c })) });
/* Paint: f(x, y, z, code) gives a voxel's new code (or null to leave it), over a box of the model's
   millimetres [[x0, x1], [y0, y1], [z0, z1]]. */
export function paint(v, box, f) {
  const [nx, ny, nz] = v.dims, r = box.map(([a, b], k) => [Math.max(0, Math.floor((a - v.origin[k]) / v.spacing[k])), Math.min(v.dims[k] - 1, Math.ceil((b - v.origin[k]) / v.spacing[k]))]);
  let n = 0;
  for (let k = r[2][0]; k <= r[2][1]; k++) for (let j = r[1][0]; j <= r[1][1]; j++) for (let i = r[0][0]; i <= r[0][1]; i++) {
    const o = (k * ny + j) * nx + i, c = f(v.origin[0] + i * v.spacing[0], v.origin[1] + j * v.spacing[1], v.origin[2] + k * v.spacing[2], v.data[o]);
    if (c != null && c !== v.data[o]) { v.data[o] = c; n++; }
  }
  return n;
}
export const codeAt = (v, x, y, z) => {
  const g = [x, y, z].map((q, k) => Math.round((q - v.origin[k]) / v.spacing[k]));
  return g.some((q, k) => q < 0 || q >= v.dims[k]) ? 0 : v.data[(g[2] * v.dims[1] + g[1]) * v.dims[0] + g[0]];
};
/* One slice by the app's scanner. at: [plane, centre, tilts] as in core/mrProtocols.js. */
export function scan(vol, at, p, { b0 = 3, phase = 'r', out = 256, ...opt } = {}) {
  const geom = { ...stack(at[0], at[1], at[2] || {}), phase };
  return simulateSlice(vol, geom, p, b0, { seed: 7, out, ...opt });
}

// ---------------------------------------------------------------- PNG, 8-bit grey
function chunk(type, data) {
  const o = Buffer.alloc(12 + data.length); o.writeUInt32BE(data.length, 0); o.write(type, 4, 'latin1'); data.copy(o, 8);
  o.writeUInt32BE(crc32(o.subarray(4, 8 + data.length)) >>> 0, 8 + data.length); return o;
}
export function png(path, w, h, grey) {
  const raw = Buffer.alloc((w + 1) * h);
  // each row by whichever filter (none, sub, up, average, Paeth) leaves the smallest residue
  const abs = (v) => (v < 128 ? v : 256 - v);
  for (let y = 0; y < h; y++) {
    let best = null, bs = Infinity, bf = 0;
    for (let f = 0; f < 5; f++) {
      const r = Buffer.alloc(w); let s = 0;
      for (let x = 0; x < w; x++) {
        const v = grey[y * w + x], a = x ? grey[y * w + x - 1] : 0, b = y ? grey[(y - 1) * w + x] : 0, c = x && y ? grey[(y - 1) * w + x - 1] : 0;
        const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        const q = f === 0 ? 0 : f === 1 ? a : f === 2 ? b : f === 3 ? (a + b) >> 1 : pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
        r[x] = (v - q) & 255; s += abs(r[x]);
      }
      if (s < bs) { bs = s; best = r; bf = f; }
    }
    raw[y * (w + 1)] = bf; best.copy(raw, y * (w + 1) + 1);
  }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 0;
  writeFileSync(path, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]));
}
/* An image to bytes: lo..hi, or 0 to its q-th percentile. */
export function grey(im, { lo = 0, hi = null, q = 0.995, gamma = 1 } = {}) {
  if (hi == null) { const s = Float32Array.from(im).sort(); hi = s[Math.floor(q * (s.length - 1))] || 1; }
  const o = new Uint8Array(im.length);
  for (let i = 0; i < o.length; i++) o[i] = Math.round(255 * Math.max(0, Math.min(1, (im[i] - lo) / (hi - lo))) ** gamma);
  return o;
}
// tiles (all n x n) into one sheet, cols wide
export function sheet(tiles, n, cols) {
  const rows = Math.ceil(tiles.length / cols), w = cols * n, h = rows * n, o = new Uint8Array(w * h);
  tiles.forEach((t, k) => { const x0 = (k % cols) * n, y0 = Math.floor(k / cols) * n; for (let y = 0; y < n; y++) o.set(t.subarray(y * n, y * n + n), (y0 + y) * w + x0); });
  return { w, h, data: o };
}
