/* X-RAY FILM: the two kinds of detector element, in section and side by side, taking the same x-rays.
   Indirect: caesium iodide needles turn an x-ray to light, a photodiode turns the light to charge, and a
   little of the light gets out into the pixels beside it. Direct: a layer of amorphous selenium turns it
   to charge at once, and a high voltage draws that straight down to the electrode beneath. */
import { electron, keVColor } from '../../kit/micro.js';

export const LEAK = 0.13;                                 // the share of the light that reaches each neighbour
const RATE = 1.1, V = 130, HOLD = 3.2;                     // x-rays a second, their speed, how long a pixel's charge is shown
/* The k-th x-ray, the same one over both: where along the pixels, how deep, its energy, and whether
   each layer stops it (selenium, a lighter element, stops fewer at these energies). */
export function hit(rng, k) { const r = rng(5300 + k); return { at: k / RATE, u: 0.12 + 0.76 * r(), depth: 0.08 + 0.55 * r(), E: 42 + r() * 36, csi: r() < 0.8, se: r() < 0.55 }; }
// where an x-ray's signal ends up: [pixel, share] about pixel i of n
export const shareOut = (kind, i, n) => (kind === 'se' ? [[i, 1]] : [[i - 1, LEAK], [i, 1 - 2 * LEAK], [i + 1, LEAK]].filter(([j]) => j >= 0 && j < n));

// one panel in the box b: kind 'csi' or 'se'
function panel(api, t, b, kind, n) {
  const { px, rng, clamp01, lerp } = api, [x, y, w, h] = b, pw = w / n, se = kind === 'se', th = h * 0.56, bot = y + th, bar = h * 0.24, by = y + h - bar;
  px.text(se ? 'DIRECT' : 'INDIRECT', x + w / 2, y - 14, se ? 'pink' : 'cyan', 1, 1, 'center');
  if (se) {
    px.rect(x, y - 3, w, 2.4, 'gold'); px.rect(x, y, w, th, 'plum', 0.42);
    for (let i = 0; i < n * 3; i++) for (let v = 2 + ((t * 9) % 8); v < th - 2; v += 8) px.rect(x + (i + 0.5) * pw / 3 - 0.3, y + v, 0.6, 2.4, 'lav', 0.5);
  } else for (let i = 0; i < n * 3; i++) { const q = x + i * pw / 3; px.rect(q + 0.5, y, pw / 3 - 1, th, 'teal', 0.55); px.rect(q + 0.5, y, 0.6, th, 'cyan', 0.55); }
  for (let i = 0; i < n; i++) { px.rect(x + i * pw + 1.5, bot + 2, pw - 3, se ? 3 : 8, se ? 'grey' : 'blue', 0.9); px.frame(x + (i + 0.5) * pw - 4, by, 8, bar, 'mid'); }
  px.rect(x, bot + 12, w, 2.4, 'slate');
  const q = new Array(n).fill(0), K = Math.floor(t * RATE);
  for (let k = Math.max(0, K - 7); k <= K; k++) {
    const e = hit(rng, k), age = t - e.at, X = x + e.u * w, i = Math.min(n - 1, Math.floor(e.u * n)), on = se ? e.se : e.csi, Y = y + e.depth * th, end = on ? Y : y + h + 12, tIn = (end + 10) / V;
    if (age < tIn) { px.photon(X, -10 + age * V, 0, 1, 8, keVColor(e.E), on || age * V < bot ? 1 : 0.5, t * 30 + k); continue; }
    if (!on) continue;
    const d = age - tIn, f = clamp01(d / 0.8); if (d < 0.25) px.glow(X, Y, 6, se ? 'white' : 'yellow', 0.95, k);
    if (f < 1) {
      if (se) for (let j = 0; j < 12; j++) { const jx = X + ((j % 4) - 1.5) * 1.3, o = Math.floor(j / 4) * 1.4; px.px(jx, lerp(Y, bot, f) + o - 1, 'peach', 0.95); px.px(jx, lerp(Y, y, f) - o, 'cyan', 0.85); }
      else for (let j = 0; j < 40; j++) {
        // most of the light stays in its needle; a little crosses the walls, to the next pixel
        const r = rng(k * 60 + j), out = j % Math.round(1 / LEAK) < 2, side = j % 2 ? 1 : -1, nw = pw / 3, w0 = x + Math.floor((X - x) / nw) * nw, late = clamp01(f * (0.7 + 0.6 * r())), a = r() * 9;
        const lx = out ? lerp(X, x + (i + 0.5 + side * (0.7 + 0.5 * r())) * pw, late) : w0 + 1.5 + (nw - 3) * (0.5 + 0.5 * Math.sin(a + late * 9)); if (lx > x && lx < x + w) px.px(lx, lerp(Y, bot, late), 'yellow', 0.95);
      }
    } else if (f >= 1 && d < 1.2) electron(px, X, bot + 5, 1 - (d - 0.8) / 0.4);
    const s = clamp01((d - 0.7) / 0.4) * clamp01((HOLD - d) / 0.8); if (s > 0) for (const [j, v] of shareOut(kind, i, n)) q[j] += s * v;
  }
  q.forEach((v, i) => { const hh = Math.min(1, v / 1.5) * (bar - 2); px.rect(x + (i + 0.5) * pw - 3, by + bar - 1 - hh, 6, hh, 'cyan'); });
  api.keepOut([x - 3, y - 16, w + 6, h + 18]);
  return { all: [x - 4, y - 6, w + 8, h + 9], layer: [x - 3, y - 5, w + 6, th + 8], bars: [x - 3, by - 3, w + 6, bar + 6] };
}
export function pairScene(api, t) {
  const { px } = api; px.fillAll('ink');
  const wide = px.W > px.H * 1.1, h = wide ? 118 : Math.min(96, (px.H - 96) / 2), w = wide ? Math.min(150, px.W / 2 - 22) : Math.min(170, px.W - 24), x = wide ? px.W / 2 - w - 9 : (px.W - w) / 2, y = 30, n = 6;
  return [panel(api, t, [x, y, w, h], 'csi', n), panel(api, t, wide ? [px.W / 2 + 9, y, w, h] : [x, y + h + 26, w, h], 'se', n)];
}
