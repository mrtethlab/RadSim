/* CT FILM: a beating heart as arithmetic (unit-tested; nothing of the screen). One curve says how far
   the heart is squeezed at each moment of its beat; it moves the chest picture's own heart and the coronary
   arteries painted on it, and the simulated scans are made of the same moving picture: each view of a
   half turn sees the heart where it then is. Times in seconds from the R wave. */
import { fbp } from './simct.js';

const S01 = (x) => { const k = Math.max(0, Math.min(1, x)); return k * k * (3 - 2 * k); };
export const HALF_TURN = 0.14;                            // a half turn of a 0.28 s rotation: what one picture takes
// the end of the squeeze: nearly the same time whatever the rate, so a fast heart loses its rest, not its work
export const endSystole = (hr) => 0.4 - 0.0018 * (hr - 60);
export function squeeze(t, hr = 60) {
  const RR = 60 / hr, u = ((t % RR) + RR) % RR, e = endSystole(hr);
  return Math.max(0, S01((u - 0.05) / (e - 0.05)) * (1 - 0.78 * S01((u - e - 0.08) / 0.14)) - 0.22 * S01((u - RR + 0.14) / 0.12));
}
// a time in the beat, as the per cent of the way from one R wave to the next, and back
export const pctOf = (t, hr = 60) => { const RR = 60 / hr; return (((t % RR) + RR) % RR) / RR * 100; };
export const timeOf = (pct, hr = 60) => pct / 100 * 60 / hr;

/* The picture: 150 x 118 mm of the chest slice at the aorta's root, 1 mm a pixel. */
export const TILE = { x: 116, y: 34, w: 150, h: 118 };
const C = [84, 70], IN = 48, OUT = 70, SHRINK = 0.1;
export const CORONARY = { RCA: { at: [63, 45], move: [8, -13], r: 2 }, LAD: { at: [129, 55], move: [-2, 3], r: 2 } };
const fall = (r) => 1 - S01((r - IN) / (OUT - IN));
// where a coronary artery is (mm on the picture) when the heart is squeezed by c, and how fast it is going (mm/s)
export function coronary(name, c) { const { at, move } = CORONARY[name], k = 1 - SHRINK * c; return [C[0] + (at[0] - C[0]) * k + move[0] * c, C[1] + (at[1] - C[1]) * k + move[1] * c]; }
export function speed(name, t, hr = 60) { const d = 0.004, a = coronary(name, squeeze(t - d, hr)), b = coronary(name, squeeze(t + d, hr)); return Math.hypot(a[0] - b[0], a[1] - b[1]) / (2 * d); }
// how far it goes during a picture centred on t
export function travel(name, t, hr = 60, win = HALF_TURN) { let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; for (let i = 0; i <= 24; i++) { const [x, y] = coronary(name, squeeze(t + (i / 24 - 0.5) * win, hr)); x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } return Math.hypot(x1 - x0, y1 - y0); }
/* The stretches of the beat where a picture could be taken without the right coronary moving more than
   `mm`: [from, to] of the moments the picture could be centred on. */
export function restful(hr = 60, mm = 1, win = HALF_TURN) {
  const RR = 60 / hr, out = []; let a = null;
  for (let t = 0; t <= RR + 1e-9; t += 0.005) { const ok = travel('RCA', t, hr, win) <= mm; if (ok && a == null) a = t; if (!ok && a != null) { out.push([a, t - 0.005]); a = null; } }
  if (a != null) out.push([a, RR]); return out;
}

/* The heart squeezed by c, onto an n-wide grid (1 / scale mm a cell): grey v (0..1) of the still picture. */
export function heartAt(v, c, { n = TILE.w, m = TILE.h, scale = 1, out = new Float32Array(n * m), vessels = true } = {}) {
  const { w, h } = TILE, k = SHRINK * c;
  for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) {
    const x = (i + 0.5) / scale, y = (j + 0.5) / scale, dx = x - C[0], dy = y - C[1], s = 1 - k * fall(Math.hypot(dx, dy)), X = C[0] + dx / s - 0.5, Y = C[1] + dy / s - 0.5;
    const a = Math.floor(X), b = Math.floor(Y), f = X - a, g = Y - b;
    if (a < 0 || b < 0 || a >= w - 1 || b >= h - 1) { out[j * n + i] = y < h && x < w ? v[Math.max(0, Math.min(h - 1, b)) * w + Math.max(0, Math.min(w - 1, a))] : 0; continue; }
    const o = b * w + a; out[j * n + i] = (v[o] * (1 - f) + v[o + 1] * f) * (1 - g) + (v[o + w] * (1 - f) + v[o + w + 1] * f) * g;
  }
  if (vessels) for (const name in CORONARY) {
    const [x, y] = coronary(name, c), r = CORONARY[name].r, q = Math.ceil((r + 1) * scale);
    for (let j = Math.floor(y * scale) - q; j <= y * scale + q; j++) for (let i = Math.floor(x * scale) - q; i <= x * scale + q; i++) {
      if (i < 0 || j < 0 || i >= n || j >= m) continue;
      const cover = Math.max(0, Math.min(1, r * scale - Math.hypot(i + 0.5 - x * scale, j + 0.5 - y * scale) + 0.5)), o = j * n + i; out[o] += (0.95 - out[o]) * cover;
    }
  }
  return out;
}
/* The heart as a half turn starting before and ending after `pct` of its beat records it: NA views,
   each of the heart as it is then, filtered and back-projected. An N x N picture, TILE.w mm wide. */
export const SCAN_N = 160;
export function scanHeart(v, pct, { hr = 60, win = HALF_TURN, NA = 120, N = SCAN_N } = {}) {
  const scale = N / TILE.w, p = new Float32Array(NA * N), now = new Float32Array(N * N), t0 = timeOf(pct, hr);
  for (let a = 0; a < NA; a++) {
    heartAt(v, squeeze(t0 + (a / (NA - 1) - 0.5) * win, hr), { n: N, m: N, scale, out: now });
    const ph = a / NA * Math.PI, dx = Math.sin(ph), dy = Math.cos(ph), ux = dy, uy = -dx;
    for (let b = 0; b < N; b++) {
      const ox = N / 2 + ux * (b + 0.5 - N / 2), oy = N / 2 + uy * (b + 0.5 - N / 2); let s = 0;
      for (let t = -N * 0.71; t < N * 0.71; t += 0.8) { const x = ox + dx * t - 0.5, y = oy + dy * t - 0.5, i = Math.floor(x), j = Math.floor(y); if (i < 0 || j < 0 || i >= N - 1 || j >= N - 1) continue; const f = x - i, g = y - j, o = j * N + i; s += (now[o] * (1 - f) + now[o + 1] * f) * (1 - g) + (now[o + N] * (1 - f) + now[o + N + 1] * f) * g; }
      p[a * N + b] = s * 0.8;
    }
  }
  return fbp({ NA, NB: N, p, full: false }, 1, 'sharp');
}
