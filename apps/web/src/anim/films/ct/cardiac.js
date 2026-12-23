/* CT FILM: the heart. Why it is hard (its arteries, a few millimetres wide, moving a centimetre a beat);
   the beat in per cent of the way from R wave to R wave, and where in it the heart rests; what a fast
   rate does to the rest; prospective gating (the beam on in one moment, a slab every other beat) and
   retrospective (the beam on throughout, any moment picked afterwards); what a coronary artery caught
   moving looks like; and slabs from beats that did not match. The beat and the scans of it are heart.js. */
import { wave, R_AT } from '../../../core/ecg.js';
import { greyCanvas, show, layout } from '../../kit/picture.js';
import { huTable, win } from './slice.js';
import { TILE, SCAN_N, HALF_TURN, squeeze, coronary, speed, restful, timeOf, heartAt, CORONARY } from './heart.js';

const PIX = { view: 'pixel', scale: null, minW: 170 };
const ecg = (p) => wave(((p + R_AT) % 1 + 1) % 1);                     // the wave with its R at 0
export const PHASES = Array.from({ length: 20 }, (_, i) => i * 5);

export function cardiac(api, S) {
  const { px, span, sfx } = api, V = S.img.heart.v;
  const wideNow = () => px.W > px.H * 1.1;
  const memo = new Map(), once = (k, f) => { if (!memo.has(k)) memo.set(k, f()); return memo.get(k); };
  // the heart now, squeezed by c
  const buf = new Float32Array(TILE.w * TILE.h), live = document.createElement('canvas');
  const beating = (c) => greyCanvas(heartAt(V, c, { out: buf }), TILE.w, TILE.h, { cv: live });
  // a scan of it, by its job's name, the picture's own part of the square field
  const scanned = (k) => once(k, () => { const n = SCAN_N, m = Math.floor(n * TILE.h / TILE.w); return greyCanvas(S.art(k).img.subarray(0, n * m), n, m); });
  const phase = (p) => scanned('heart' + p);

  /* An ECG strip in a box over [a, b] seconds at a rate, up to `to`: returns X(t). beats: the R waves in it. */
  function strip(b, [t0, t1], hr, { to = t1, c = 'lime', amp = null } = {}) {
    const RR = 60 / hr, X = (t) => b[0] + (t - t0) / (t1 - t0) * b[2], base = b[1] + b[3] * 0.78, A = amp ?? b[3] * 0.62; let last = null;
    for (let i = 0; i <= b[2] * 2; i++) { const t = t0 + i / (b[2] * 2) * (t1 - t0); if (t > to) break; const q = [X(t), base - A * ecg(t / RR)]; if (last) px.line(last[0], last[1], q[0], q[1], c); last = q; }
    api.keepOut([b[0], b[1], b[2], b[3]]); return X;
  }

  // ---------------------------------------------------------------- a moving target
  function target(t) {
    px.fillAll('ink');
    const wide = wideNow(), w = wide ? Math.min(px.W * 0.46, (px.H - 74) * TILE.w / TILE.h) : px.W - 30, h = w * TILE.h / TILE.w, b = wide ? [px.W * 0.07, 16, w, h] : [15, 14, w, h], k = w / TILE.w, u = t * 0.55, c = squeeze(u);
    show(api, beating(c), b, { label: null });
    const box = wide ? [b[0] + w + 26, b[1] + h * 0.5, px.W - b[0] - w - 50, 34] : [16, b[1] + h + 34, px.W - 32, 28];
    for (const [name, col, at] of [['RCA', 'yellow', 1.5], ['LAD', 'cyan', 6.5]]) {
      const a = span(t, at, at + 0.6); if (a <= 0) continue;
      let last = null; for (let i = 0; i <= 60; i++) { const [x, y] = coronary(name, i / 60), q = [b[0] + x * k, b[1] + y * k]; if (last) px.line(last[0], last[1], q[0], q[1], col, 0.55 * a); last = q; }
      const [x, y] = coronary(name, c); px.circle(b[0] + x * k, b[1] + y * k, 5, col, a);
      px.text(name === 'RCA' ? 'RIGHT CORONARY' : 'LEFT CORONARY', b[0] + x * k, b[1] + CORONARY[name].at[1] * k + (name === 'RCA' ? -24 : 12) * Math.max(1, k * 0.8), col, a, 1, 'center');
    }
    strip(box, [u - 2.4, u], 60); px.text('ECG', box[0], box[1] - 8, 'lime');
    const v = speed('RCA', u), r = [box[0], box[1] - (wide ? 40 : 24), box[2], 7];
    px.text('SPEED OF THE ARTERY', r[0], r[1] - 8, 'grey'); px.frame(r[0], r[1], r[2], r[3], 'dkgrey'); px.rect(r[0] + 1, r[1] + 1, Math.max(0, (r[2] - 2) * Math.min(1, v / 120)), r[3] - 2, v < 12 ? 'lime' : v < 50 ? 'orange' : 'red');
    px.text(`${Math.round(v / 10)} cm/s`, r[0] + r[2], r[1] - 8, 'white', 1, 1, 'right'); api.keepOut([r[0], r[1] - 9, r[2], 18]);
    if (t > 1.5 && t < 6.5) { const [x, y] = coronary('RCA', 0.5); api.mark([b[0] + x * k - 13, b[1] + y * k - 13, 26, 26], 'yellow', t); } else if (t >= 6.5) api.mark(box, 'lime', t);
  }

  // ---------------------------------------------------------------- the beat in per cent
  const top = Math.max(...Array.from({ length: 200 }, (_, i) => speed('RCA', i / 200)));
  // the artery's speed over one beat in a box, coloured by whether it rests
  function speedCurve(b, hr, { to = 100, sec = null, a = 1 } = {}) {
    const RR = 60 / hr, W = sec ? b[2] * RR / sec : b[2]; let last = null;
    for (let i = 0; i <= W; i++) { const p = i / W * 100; if (p > to) break; const v = speed('RCA', timeOf(p, hr), hr) / top, q = [b[0] + i, b[1] + b[3] - 1 - v * (b[3] - 3)]; if (last) px.line(last[0], last[1], q[0], q[1], v < 0.12 ? 'lime' : v < 0.45 ? 'orange' : 'red', a, 0, 1.3); last = q; }
    px.line(b[0], b[1] + b[3], b[0] + W, b[1] + b[3], 'mid', a); return W;
  }
  function percent(t) {
    px.fillAll('ink');
    const wide = wideNow(), w = wide ? Math.min(px.W * 0.36, (px.H - 80) * TILE.w / TILE.h) : px.W * 0.62, h = w * TILE.h / TILE.w, b = wide ? [16, 24, w, h] : [(px.W - w) / 2, 14, w, h];
    const p = t < 10 ? 100 * span(t, 1, 9.6, api.ease.linear) : t < 15 ? 75 : 75 - 35 * span(t, 15, 16.4), c = squeeze(timeOf(Math.min(99.99, p)));
    show(api, beating(c), b, { label: `${Math.round(p)}%`, c: 'white' });
    const k = w / TILE.w, [x, y] = coronary('RCA', c); px.circle(b[0] + x * k, b[1] + y * k, 4.5, 'yellow');
    const e = wide ? [b[0] + w + 40, 22, px.W - b[0] - w - 62, 46] : [22, b[1] + h + 14, px.W - 40, 34], s = [e[0], e[1] + e[3] + 14, e[2], wide ? 34 : 26];
    const X = strip(e, [0, 1], 60);
    px.text('R', X(0), e[1] - 5, 'lime', 1, 1, 'center'); px.text('R', X(1), e[1] - 5, 'lime', 1, 1, 'center');
    px.text('ARTERY SPEED', s[0], s[1] - 8, 'grey'); speedCurve(s, 60, { to: t < 10 ? p : 100 });
    for (let q = 0; q <= 100; q += 20) px.text(q === 100 ? '100%' : String(q), X(q / 100), s[1] + s[3] + 3, 'grey', 1, 1, 'center');
    for (const [q, d, at] of [[75, 9, 10], [40, 4, 15.4]]) { const a = span(t, at, at + 0.6); if (a > 0) { px.rect(X((q - d) / 100), e[1], X((q + d) / 100) - X((q - d) / 100), s[1] + s[3] - e[1], 'cyan', 0.2 * a); px.text(`${q}%`, X(q / 100), e[1] + 1, 'cyan', a, 1, 'center'); } }
    px.line(X(p / 100), e[1], X(p / 100), s[1] + s[3], 'white', 0.8, 2);
    api.keepOut([e[0] - 6, e[1] - 6, e[2] + 14, s[1] + s[3] - e[1] + 16]);
    if (t > 10) { const q = t < 15.4 ? 75 : 40; api.mark([X(q / 100) - 12, s[1] - 2, 24, s[3] + 4], 'cyan', t); }
  }

  // ---------------------------------------------------------------- a fast heart
  function fast(t) {
    px.fillAll('ink');
    const wide = wideNow(), rows = [[60, 75, 'heart75', 0.8], [90, 75, 'fast75', 7]], im = wide ? 72 : 56, ih = im * 0.8;
    rows.forEach(([hr, , key, at], i) => {
      const a = span(t, at, at + 0.7); if (a <= 0) return;
      const y = 22 + i * (wide ? 66 : 84), b = [wide ? 62 : 12, y + (wide ? 0 : 14), px.W - im - (wide ? 100 : 28), wide ? 40 : 34], RR = 60 / hr, late = i === 1 ? span(t, 15.5, 16.8) : 0, pct = 75 + (54 - 75) * late;
      px.text(`${hr}`, wide ? 34 : 12, y + (wide ? 6 : -6), i ? 'orange' : 'lime', a, 2, wide ? 'center' : 'left'); px.text('A MINUTE', wide ? 34 : 34, y + (wide ? 20 : -2), 'grey', a, 1, wide ? 'center' : 'left');
      const W = speedCurve(b, hr, { sec: 1.0, a }), X = (s) => b[0] + s * b[2];
      px.text('R', b[0], b[1] + b[3] + 3, 'lime', a, 1, 'center'); px.text('R', b[0] + W, b[1] + b[3] + 3, 'lime', a, 1, 'center');
      for (const [u, v] of restful(hr, 2)) if (v - u > 0.03) { px.rect(X(u - HALF_TURN / 2), b[1] + b[3] + 1, X(v + HALF_TURN / 2) - X(u - HALF_TURN / 2), 2, 'lime', a); }
      const s = timeOf(pct, hr); px.rect(X(s - HALF_TURN / 2), b[1], HALF_TURN * b[2], b[3], 'cyan', 0.28 * a); px.frame(X(s - HALF_TURN / 2), b[1], HALF_TURN * b[2], b[3], 'cyan', a); px.text('140 ms', X(s), b[1] - 7, 'cyan', a, 1, 'center');
      const ib = [px.W - im - 12, y - 2, im, ih]; show(api, scanned(key), ib, { a }); if (late > 0.5) show(api, scanned('fast54'), ib, { a: span(late, 0.5, 1) });
      api.keepOut([b[0] - 4, y - 8, b[2] + 8, b[3] + 20]);
      const [cx, cy] = coronary('RCA', squeeze(s, hr)), q = im / TILE.w; if (t > at + 2 && (i || t < 7)) api.mark([ib[0] + cx * q - 9, ib[1] + cy * q - 9, 18, 18], i && late < 0.5 ? 'orange' : 'yellow', t);
    });
  }

  // ---------------------------------------------------------------- the heart from the front, in slabs
  /* The model's coronal slice round the heart, its blood bright and its wall grey, the left coronary painted
     down its border. shift(row): how far that row's slab is out of place (2 mm pixels). */
  const CO = { x: 72, y: 82, w: 92, h: 74 };
  const front = once('front', () => {
    const I = S.img.cor, tb = huTable(28), v = new Float32Array(CO.w * CO.h), id = (x, y) => I.ids[(CO.y + y) * I.w + CO.x + x], heart = (x, y) => id(x, y) === 15;
    for (let y = 0; y < CO.h; y++) for (let x = 0; x < CO.w; x++) {
      let hu = tb[id(x, y)];
      if (heart(x, y)) { let d = 9; for (let j = -4; j <= 4; j++) for (let i = -4; i <= 4; i++) if (x + i >= 0 && y + j >= 0 && x + i < CO.w && y + j < CO.h && !heart(x + i, y + j)) d = Math.min(d, Math.hypot(i, j)); hu = d > 3.6 ? 330 : 110; }
      v[y * CO.w + x] = win(hu, 160, 700);
    }
    { const o = Float32Array.from(v); for (let y = 1; y < CO.h - 1; y++) for (let x = 1; x < CO.w - 1; x++) { let s = 0; for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) s += o[(y + j) * CO.w + x + i] * (i ? 1 : 2) * (j ? 1 : 2); v[y * CO.w + x] = s / 16; } }
    // the artery: along the heart's left border
    for (let y = 26; y < 62; y++) { let e = -1; for (let x = CO.w - 1; x > 0; x--) if (heart(x, y)) { e = x; break; } if (e < 0) continue; for (const [o, a] of [[0, 0.6], [1, 1], [2, 0.7]]) v[y * CO.w + e + o] = Math.max(v[y * CO.w + e + o], a); }
    return v;
  });
  const slabRows = CO.h / 3, slabOf = (y) => Math.min(2, Math.floor(y / slabRows));
  const shifted = (key, sh) => once(key, () => { const o = new Float32Array(CO.w * CO.h); for (let y = 0; y < CO.h; y++) for (let x = 0; x < CO.w; x++) { const f = Math.max(0, 1 - Math.max(0, Math.abs(x - 46) - 40) / 14), X = x - sh[slabOf(y)] * f, a = Math.max(0, Math.min(CO.w - 2, Math.floor(X))), q = X - a; o[y * CO.w + x] = front[y * CO.w + a] * (1 - q) + front[y * CO.w + a + 1] * q; } return greyCanvas(o, CO.w, CO.h); });
  const whole = () => shifted('whole', [0, 0, 0]);

  // ---------------------------------------------------------------- prospective
  const T0 = 2, BEAT = 2.1, HOT = 0.75;                                              // film seconds a beat
  function prospective(t) {
    px.fillAll('ink');
    const wide = wideNow(), n = 5, u = Math.max(0, (t - T0) / BEAT), e = [wide ? 24 : 12, 20, px.W - (wide ? 48 : 24), 36], X = strip(e, [0, n], 60, { to: u });
    const slabAt = (i) => i * 2 + HOT;
    for (let i = 0; i < 3; i++) { const c = slabAt(i), on = u > c - 0.07, a = u > c - 0.75 ? span(u, c - 0.75, c - 0.5) : 0; if (a > 0) { px.rect(X(c - 0.07), e[1] - 4, X(0.14) - X(0), e[3] + 6, 'cyan', on ? 0.45 : 0.12); px.frame(X(c - 0.07), e[1] - 4, X(0.14) - X(0), e[3] + 6, 'cyan', a, on ? 1 : 0.7); } if (u > c + 0.4 && i < 2) px.text('COUCH STEPS', X(i * 2 + 1.55), e[1] - 5, 'orange', span(u, c + 0.4, c + 0.6) * (1 - span(u, c + 1.3, c + 1.5)), 1, 'center'); }
    const y0 = e[1] + e[3] + 14, h = Math.min(wide ? px.H - y0 - 58 : 96, 100), w = h * CO.w / CO.h, b = [wide ? px.W * 0.3 - w / 2 : px.W / 2 - w / 2, y0, w, h], sh = h / 3;
    px.rect(b[0], b[1], w, h, 'black');
    for (let i = 0; i < 3; i++) { const a = span(u, slabAt(i), slabAt(i) + 0.15); if (a > 0) px.picture(whole(), b[0], b[1], w, h, { a, clip: [b[0], b[1] + i * sh, w, sh] }); if (Math.abs(u - slabAt(i)) < 0.1) px.rect(b[0] - 6, b[1] + i * sh, w + 12, sh, 'cyan', 0.35); }
    px.frame(b[0] - 1, b[1] - 1, w + 2, h + 2, 'dkgrey'); for (let i = 1; i < 3; i++) px.line(b[0], b[1] + i * sh, b[0] + w, b[1] + i * sh, 'cyan', 0.35, 2);
    api.keepOut([b[0] - 7, b[1] - 2, w + 14, h + 4]);
    dose(t, 3 * Math.min(3, [0, 1, 2].reduce((s, i) => s + Math.max(0, Math.min(1, (u - slabAt(i) + 0.07) / 0.14)), 0)) / 3, wide ? [px.W * 0.6, y0 + h / 2 - 8, px.W * 0.3, 8] : [20, b[1] + h + 16, px.W - 60, 8]);
    if (t > 1 && u < 0.6) api.mark([X(HOT - 0.07) - 3, e[1] - 6, X(0.14) - X(0) + 6, e[3] + 10], 'cyan', t); else if (u < n) api.mark([b[0] - 3, b[1] + sh * Math.min(2, Math.floor(u / 2)) - 1, w + 6, sh + 2], 'cyan', t);
  }
  // the dose so far, on a scale to 12 mSv
  function dose(t, v, b) { px.text('DOSE', b[0], b[1] - 8, 'grey'); px.frame(b[0], b[1], b[2], b[3], 'dkgrey'); px.rect(b[0] + 1, b[1] + 1, Math.max(0, (b[2] - 2) * v / 12), b[3] - 2, v > 5 ? 'orange' : 'lime'); px.text(`${v.toFixed(0)} mSv`, b[0] + b[2], b[1] - 8, 'white', 1, 1, 'right'); api.keepOut([b[0], b[1] - 9, b[2], b[3] + 10]); }

  // ---------------------------------------------------------------- retrospective
  function retrospective(t) {
    px.fillAll('ink');
    const wide = wideNow(), n = 5, u = Math.min(n, Math.max(0, (t - 1.2) / 1.35)), e = [wide ? 24 : 12, 20, px.W - (wide ? 48 : 24), 32], X = strip(e, [0, n], 60, { to: u });
    // the tube current: full throughout, or full only in the rest
    const mod = span(t, 22, 23), g = [e[0], e[1] + e[3] + 3, e[2], 9], full = (v) => { const p = (v % 1) * 100; return p > 62 && p < 88 ? 1 : 1 - 0.8 * mod; };
    for (let i = 0; i < g[2]; i++) { const v = i / g[2] * n; if (v > u) break; const h = g[3] * full(v); px.rect(g[0] + i, g[1] + g[3] - h, 1.1, h, 'orange'); }
    px.text('X-RAYS', g[0], g[1] + g[3] + 2, 'orange'); api.keepOut([g[0], g[1], g[2], g[3] + 8]);
    const y0 = g[1] + g[3] + 16, h = Math.min(wide ? px.H - y0 - 54 : 92, 96), w = h * TILE.w / TILE.h, b = [wide ? px.W * 0.32 - w / 2 : px.W / 2 - w / 2, y0, w, h];
    if (t > 8.2) {
      // the chosen per cent: 75, then back through the beat, then all of them as a film
      const p = t < 11 ? 75 : t < 15.5 ? PHASES[Math.max(0, 15 - Math.floor((t - 11) / 0.5))] : PHASES[Math.floor((t - 15.5) * 12) % 20], cine = t >= 15.5, a = span(t, 8.2, 9);
      if (!cine) for (let i = 0; i < n; i++) { px.rect(X(i + p / 100 - 0.06), e[1] - 4, X(0.12) - X(0), e[3] + 18, 'cyan', 0.35 * a); }
      else px.rect(e[0], e[1] - 4, e[2], e[3] + 18, 'cyan', 0.12);
      show(api, phase(p), b, { label: cine ? 'EVERY PHASE' : `${p}%`, c: 'cyan', a });
    }
    dose(t, 10 * u / n * (1 - 0.35 * mod), wide ? [px.W * 0.6, y0 + h / 2 - 8, px.W * 0.3, 8] : [20, b[1] + h + 14, px.W - 60, 8]);
    if (t < 8) api.mark([g[0] - 2, g[1] - 2, g[2] + 4, g[3] + 4], 'orange', t); else if (t < 21.6) api.mark([b[0] - 2, b[1] - 2, w + 4, h + 4], 'cyan', t); else api.mark([g[0] - 2, g[1] - 2, g[2] + 4, g[3] + 4], 'orange', t);
  }

  // ---------------------------------------------------------------- caught moving
  const ZOOM = [44, 18, 44, 44];                                                     // mm of the picture round the right coronary
  const near = (p) => once('near' + p, () => { const n = SCAN_N, s = n / TILE.w, [x, y, w, h] = ZOOM.map((q) => Math.round(q * s)), o = new Float32Array(w * h), im = S.art('heart' + p).img; for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) o[j * w + i] = im[(y + j) * n + x + i]; return greyCanvas(o, w, h, { lo: 0, hi: 1.05 }); });
  function caught(t) {
    px.fillAll('ink');
    const L = [[75, 'SHARP', 'lime', 0.4], [55, 'MOVING', 'orange', 5], [20, 'MOVING', 'orange', 6.2], [40, 'SHARP AGAIN', 'lime', 13]], B = layout(px, 4, { top: 16, below: 62, cols: wideNow() ? 4 : 2, gap: 8 });
    L.forEach(([p, lab, c, at], i) => {
      const a = span(t, at, at + 0.7); if (a <= 0) return; show(api, near(p), B[i], { label: `${p}%: ${lab}`, c, a });
      const [x, y] = coronary('RCA', squeeze(timeOf(p))), k = B[i][2] / ZOOM[2], on = [[0.6, 5, 0], [5.6, 9.5, 1], [9.5, 13, 2], [13.6, 99, 3]].find((q) => t >= q[0] && t < q[1])?.[2];
      if (on === i) api.mark([B[i][0] + (x - ZOOM[0]) * k - 15, B[i][1] + (y - ZOOM[1]) * k - 15, 30, 30], c === 'lime' ? 'lime' : 'yellow', t);
    });
  }
  // ---------------------------------------------------------------- slabs that do not meet
  function stairs(t) {
    px.fillAll('ink');
    const B = layout(px, 2, { ar: CO.h / CO.w, top: 16, below: 62, cols: wideNow() ? 2 : 1 });
    show(api, whole(), B[0], { label: 'STEADY BEATS', c: 'lime' });
    const a = span(t, 2.6, 3.3); if (a > 0) { show(api, shifted('steps', [0, 6, -4]), B[1], { label: 'ONE BEAT EARLY', c: 'orange', a }); const b = B[1]; for (let i = 1; i < 3; i++) { const y = b[1] + b[3] * i / 3; px.line(b[0] - 5, y, b[0], y, 'orange', a, 0, 1.4); px.line(b[0] + b[2], y, b[0] + b[2] + 5, y, 'orange', a, 0, 1.4); } if (t > 4) api.mark([b[0] + b[2] * 0.6, b[1] + b[3] * 2 / 3 - 12, b[2] * 0.34, 24], 'yellow', t); }
  }

  const steps = [
    {
      title: 'A moving target', dur: 14, ...PIX, frame: target,
      caption: [
        { from: 0.6, to: 6.4, text: 'The <b>coronary arteries</b> feed the heart itself. They are only 2 to 4 mm wide, and with each beat the right one swings a centimetre or more.' },
        { from: 6.4, to: 14, text: 'So the scan is tied to the <b>ECG</b>. It tells the scanner where in the beat the heart is, and so when it is nearly still.' },
      ],
    },
    {
      title: 'The beat, in per cent', dur: 21, ...PIX, frame: percent,
      cues: [[1, () => sfx.blip(880)], [9.6, () => sfx.blip(880)]],
      caption: [
        { from: 0.5, to: 5, text: 'One beat runs from one <b>R wave</b> to the next. Call that 0 to 100%, and every moment of it has a number.' },
        { from: 5, to: 10, text: 'The heart squeezes, then fills. Each time, the artery is swept along.' },
        { from: 10, to: 15, text: 'The long rest comes at about <b>75%</b>. Most coronary pictures are taken there.' },
        { from: 15, to: 21, text: 'A shorter one comes at about <b>40%</b>, when the squeeze has just ended.' },
      ],
    },
    {
      title: 'A fast heart', dur: 22, ...PIX, frame: fast,
      caption: [
        { from: 0.8, to: 7, text: 'One picture takes half a turn of the tube, here <b>140 ms</b>. At 60 beats a minute the rest is long enough for it.' },
        { from: 7, to: 15, text: 'At 90, the squeeze takes almost as long as before. It is the <b>rest</b> that has gone, and the artery smears.' },
        { from: 15, to: 22, text: 'So the heart is slowed first, often with a <b>beta blocker</b>. If it stays fast, the end of the squeeze is the better moment.' },
      ],
    },
    {
      title: 'Prospective gating', dur: 21, ...PIX, frame: prospective,
      cues: [0, 1, 2].map((i) => [T0 + (i * 2 + HOT - 0.05) * BEAT, () => sfx.zap()]),
      caption: [
        { from: 0.5, to: 5, text: '<b>Prospective</b>: from the last few beats, the scanner works out when the next rest will come, and fires only then.' },
        { from: 5, to: 9.4, text: 'Next beat, no x-rays: the couch steps on. Then it fires again, one level lower.' },
        { from: 9.4, to: 14, text: 'Three or four steps cover the heart. A very wide detector needs only <b>one beat</b>.' },
        { from: 14, to: 21, text: 'The dose is low. But only that one moment was recorded, so an uneven pulse can spoil it.' },
      ],
    },
    {
      title: 'Retrospective gating', dur: 28, ...PIX, frame: retrospective,
      cues: [[1.2, () => sfx.tone(240, 240, 6.7, 'sawtooth', 0.03)]],
      caption: [
        { from: 0.5, to: 8, text: '<b>Retrospective</b>: the beam stays on, and the couch creeps so slowly that every level is seen at every moment of the beat.' },
        { from: 8, to: 15.3, text: 'The moment is picked <b>afterwards</b>. The data from 75% of each beat make one picture; the data from another per cent, another.' },
        { from: 15.3, to: 21.6, text: 'All of them in turn are a film of the beat, so how well the heart pumps can be measured too.' },
        { from: 21.6, to: 28, text: 'The price is dose, about three times as much. Turning the <b>mA down</b> outside the rest saves part of it.' },
      ],
    },
    {
      title: 'An artery caught moving', dur: 19, ...PIX, frame: caught,
      caption: [
        { from: 0.4, to: 5, text: 'The right coronary, taken in its rest: a small round dot.' },
        { from: 5, to: 13, text: 'Taken while it moves, each view finds it somewhere else. The dot smears into a <b>crescent</b> with dark tails, which can hide a narrowing or look like one.' },
        { from: 13, to: 19, text: 'If one per cent is bad, try the others. Here <b>40%</b> is sharp again.' },
      ],
    },
    {
      title: 'Slabs that do not meet', dur: 16, ...PIX, frame: stairs,
      caption: [
        { from: 0.5, to: 9, text: 'Each slab comes from a different beat. If one beat comes early, or the patient breathes, the slabs do not meet. The artery is cut into <b>steps</b>.' },
        { from: 9, to: 16, text: 'What helps: a slow, steady pulse, a breath-hold practised before the scan, and as few slabs as possible.' },
      ],
    },
  ];
  return { title: 'The heart', steps };
}
