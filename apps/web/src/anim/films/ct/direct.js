/* CT FILM: the photon-counting detector element, in section, in the same frame as the scintillator's
   (scanner.js): the same septa above, then one slab of cadmium telluride with a high voltage across it,
   small electrodes under it, and the pulses that one element gives, each as high as its photon's energy. */
import { electron, keVColor } from '../../kit/micro.js';
import { beam, drawE } from './beams.js';

export const THRESHOLD = 25;                              // keV: a pulse under it is not counted
// both sections' places on the layer: n elements ew wide from x0, and the rows of each part
export function elementGeo(px) {
  const n = 9, ew = Math.floor(Math.min(28, (px.W - 30) / n));
  return { n, ew, x0: Math.round((px.W - ew * n) / 2), sTop: 34, sBot: 86, scTop: 88, scBot: 128, pdTop: 130, pdBot: 140, barTop: 150, barH: 34 };
}
const V = 150, DRIFT = 70, GAP = 0.36, MID = 4;           // photon and charge speeds (units a second, slowed), seconds between photons, the element followed
const spec = beam(120);
/* The k-th photon: when it sets out, its element, where it stops, its energy, when its charge lands. */
export function arrival(rng, k) {
  const r = rng(6100 + k), at = k * GAP + r() * 0.2, el = r() < 0.5 ? MID : Math.floor(r() * 9), f = 0.12 + r() * 0.76, depth = 0.08 + 0.7 * r() ** 1.5, E = Math.max(32, drawE(spec, r, 120));
  const stop = at + (98 + depth * 40) / V; return { at, el, f, depth, E, stop, lands: stop + (1 - depth) * 40 / DRIFT };
}
// the signal of the element followed at time T (keV): its pulses, over the electronics' own noise
export const signal = (pulses, T) => { let v = 5 + 3 * Math.sin(T * 41) + 2.5 * Math.sin(T * 67 + 1) + 2 * Math.sin(T * 103 + 2); for (const p of pulses) { const d = (T - p.lands) / 0.055; if (d * d < 12) v += (p.E - 5) * Math.exp(-d * d); } return v; };

export function directScene(api, t, a = 1) {
  const { px, rng } = api, G = elementGeo(px), { n, ew, x0, sTop, sBot, scTop, scBot, pdTop, pdBot, barTop, barH } = G, w = n * ew, SUB = 3;
  px.rect(0, 0, px.W, px.H, 'ink', a); const was = px.alpha; px.alpha = was * a;
  for (let k = 0; k <= n; k++) px.rect(x0 + k * ew - 1, sTop, 2, sBot - sTop, 'lead');
  // the slab, whole from end to end; the electrode over it; the field's lines, straight down
  px.rect(x0, scTop - 1, w, 2, 'gold'); px.rect(x0, scTop + 1, w, scBot - scTop, 'plum', 0.42);
  const sw = ew / SUB; for (let i = 0; i < n * SUB; i++) { for (let y = scTop + 3 + ((t * 9) % 8); y < scBot; y += 8) px.rect(x0 + (i + 0.5) * sw - 0.3, y, 0.6, 2.4, 'lav', 0.5); px.rect(x0 + i * sw + 1, pdTop, sw - 2, 4, 'grey'); }
  px.rect(x0, pdTop + 7, w, 5, 'slate');
  // photons: stopped in the slab, their charge drawn straight down to the electrode beneath
  const K = Math.floor(t / GAP), all = []; for (let k = 0; k <= K; k++) all.push(arrival(rng, k));
  for (let k = Math.max(0, K - 8); k <= K; k++) {
    const e = all[k], x = x0 + (e.el + e.f) * ew, y = scTop + e.depth * 40, c = keVColor(e.E); if (t < e.at) continue;
    if (t < e.stop) { px.photon(x, -10 + (t - e.at) * V, 0, 1, 7, c, 1, t * 30 + k); continue; }
    if (t < e.stop + 0.25) px.glow(x, y, 5, 'white', 0.9, k);
    if (t < e.lands) for (let j = 0; j < 9; j++) px.px(x + ((j % 3) - 1) * 1.3, y + (t - e.stop) * DRIFT + Math.floor(j / 3) * 1.3 - 1, 'cyan', 0.95);
    else if (t < e.lands + 0.35) electron(px, x, pdTop + 2, 1 - (t - e.lands) / 0.35);
  }
  // the element followed: its pulses along a sweep, the threshold, and the count
  const mine = all.filter((e) => e.el === MID), SW = 9, from = Math.floor(t / SW) * SW, X = (T) => x0 + 1 + (T - from) / SW * (w - 2), Y = (v) => barTop + barH - 2 - v / 125 * (barH - 4), near = mine.filter((e) => e.lands > from - 1 && e.lands < t + 1);
  px.frame(x0 + MID * ew, scTop - 1, ew, pdTop + 6 - scTop, 'cyan', 0.8); px.frame(x0, barTop, w, barH, 'dkgrey');
  px.line(x0 + 1, Y(THRESHOLD), x0 + w - 2, Y(THRESHOLD), 'orange', 0.9, 2);
  let last = null; for (let T = from; T <= t; T += 0.012) { const q = [X(T), Y(Math.min(122, signal(near, T)))]; if (last) px.line(last[0], last[1], q[0], q[1], 'cyan', 1, 0, 0.8); last = q; }
  for (const e of near) if (e.lands <= t && e.lands >= from) px.circle(X(e.lands), Y(e.E), 1.3, keVColor(e.E), 1, true);
  const count = mine.filter((e) => e.lands <= t).length;
  px.text(`COUNT ${count}`, x0 + w, barTop + barH + 4, 'lime', 1, 1, 'right'); px.text('THRESHOLD', x0, barTop + barH + 4, 'orange');
  px.alpha = was;
  api.keepOut([x0 - 2, sTop, w + 4, pdBot + 4 - sTop]); api.keepOut([x0, barTop, w, barH + 12]);
  return { ...G, w, slab: [x0 - 2, scTop - 3, w + 4, scBot - scTop + 6], mid: [x0 + MID * ew - 2, scTop - 3, ew + 4, pdTop + 10 - scTop], pulses: [x0 - 2, barTop - 2, w + 4, barH + 4], count };
}
