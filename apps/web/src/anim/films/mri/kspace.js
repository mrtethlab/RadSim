/* MRI FILM, chapter 5: k-space. The brain's T2 picture (worked from its tissue codes) and its Fourier
   transform, computed in the film (signal.js): the sequence writing k-space a line each TR while the
   picture forms from what is there; one point of k-space and the stripe pattern it stands for; the
   waves added from the centre out; centre against edges; lines spaced wider (a smaller field of view,
   and wrap); lines and averages against time and noise; the turbo spin echo's train; echo-planar's
   zig-zag; parallel imaging (lines skipped, the picture folded, unfolded by the coils' differing
   views of it, solved pixel by pixel). */
import { backdrop, arrow, sequence, sinc, trap } from './draw.js';
import { toK, fromK, kLog, wave } from './signal.js';
import { greyCanvas, layout, title } from './hires.js';
import { gaussian } from '../../../core/mrRecon.js';

const PIX = { view: 'pixel' };
const N = 256;

export function kspace(api, S) {
  const { px, span, sfx } = api, H = S.H, T2 = S.T2;
  const K = S.K || (S.K = toK(T2, N)), KL = kLog(K), KLcv = greyCanvas(KL, N, N);
  const imgCv = greyCanvas(T2, N, N);
  const win = (v, cv) => greyCanvas(v, N, N, { lo: 0, hi: 1, cv });
  // a cache of computed pictures by key
  const memo = new Map();
  const once = (k, f) => { if (!memo.has(k)) memo.set(k, f()); return memo.get(k); };
  // k-space with only some of its rows shown (the rest black), as a canvas
  const kRows = (rows, cv, tint = null) => {
    const o = new Float32Array(N * N);
    for (let y = 0; y < N; y++) if (rows(y)) for (let x = 0; x < N; x++) o[y * N + x] = KL[y * N + x];
    return greyCanvas(o, N, N, { cv, rgb: tint });
  };
  // two panels side by side (k-space, picture), or one above the other on a tall screen
  const pair = (below = 60) => layout(px, 2, { below, top: 14 });
  const three = (below = 60) => layout(px, 3, { below, top: 14 });

  // ---------------------------------------------------------------- filling k-space
  const fill = { n: -1, k: null, i: null, kcv: null, icv: null };
  function filling(t, { train = 1, T = 14 } = {}) {
    const W = px.W, Hh = px.H, wide = W > Hh * 1.1;
    const lines = Math.min(N, Math.floor(Math.max(0, t - 2) / T * N)), step = train > 1 ? 4 : 8;
    const shown = Math.min(N, Math.ceil(lines / step) * step);
    if (shown !== fill.n) {
      fill.n = shown;
      fill.kcv = kRows((y) => y < shown, fill.kcv);
      fill.icv = win(shown ? fromK(K, { keep: (y) => y < shown }) : new Float32Array(N * N), fill.icv);
    }
    const sb = wide ? [W * 0.1, 10, W * 0.8, 46] : [30, 8, W - 40, 46];
    const bx = layout(px, 2, { top: sb[1] + sb[3] + 12, below: 56 });
    backdrop(px, bx);
    // the sequence, one TR at a time (the phase blip's height steps with the line)
    const tr = (t * 2.2) % 1, ky = (lines / N) * 2 - 1;
    const rows = [
      { label: 'RF', f: (x) => sinc(x, 0.08, 0.02) + (train > 1 ? [0.3, 0.45, 0.6, 0.75].reduce((s, c) => s + 0.7 * sinc(x, c, 0.015), 0) : 0.7 * sinc(x, 0.3, 0.015)), c: 'yellow' },
      { label: 'PHASE', f: (x) => trap(x, 0.14, 0.22, -ky), c: 'blue' },
      { label: 'READ', f: (x) => (train > 1 ? [0.375, 0.525, 0.675, 0.825].reduce((s, c) => s + trap(x, c - 0.05, c + 0.05, 0.6), 0) : trap(x, 0.46, 0.66, 0.6)), c: 'red' },
      { label: 'ECHO', f: (x) => (train > 1 ? [0.375, 0.525, 0.675, 0.825].reduce((s, c) => s + Math.exp(-(((x - c) / 0.02) ** 2)) * Math.cos((x - c) * 300), 0) : Math.exp(-(((x - 0.56) / 0.03) ** 2)) * Math.cos((x - 0.56) * 220)), c: 'lime' },
    ];
    sequence(px, sb, rows, { T: 1, upto: tr });
    api.keepOut([sb[0] - 26, sb[1], sb[2] + 26, sb[3]]);
    H.image('kfill', fill.kcv, bx[0]); H.image('ifill', fill.icv, bx[1]);
    title(px, bx[0], 'K-SPACE', 'yellow'); title(px, bx[1], 'IMAGE', 'white');
    px.text(`LINE ${lines} / ${N}`, bx[0][0], bx[0][1] + bx[0][3] + 3, 'grey');
    api.keepOut([bx[0][0], bx[0][1] + bx[0][3] + 1, bx[1][0] + bx[1][2] - bx[0][0], 9]);
    // the line being written
    if (lines < N) { const y = bx[0][1] + (lines / N) * bx[0][3]; px.line(bx[0][0], y, bx[0][0] + bx[0][2], y, 'yellow', 0.9); }
    if (lines > N * 0.4 && lines < N * 0.6) api.mark(bx[1], 'white', t);
  }
  // ---------------------------------------------------------------- one point, one pattern
  const PTS = [[0, 0], [0, 3], [5, 0], [8, 6], [-14, 20], [40, -28], [90, 70]];
  const wcv = new Map();
  function point(t) {
    const bx = pair(), i = Math.min(PTS.length - 1, Math.floor(Math.max(0, t - 0.8) / 2.1)), [kx, ky] = PTS[i];
    backdrop(px, bx);
    H.image('kpt', KLcv, bx[0]);
    if (!wcv.has(i)) wcv.set(i, greyCanvas(wave(N, kx, ky), N, N));
    H.image('wpt', wcv.get(i), bx[1]);
    const [x, y, w] = bx[0], cx = x + (0.5 + kx / N) * w, cy = y + (0.5 + ky / N) * w;
    px.line(cx - 5, cy, cx + 5, cy, 'red'); px.line(cx, cy - 5, cx, cy + 5, 'red');
    api.mark([cx - 4, cy - 4, 8, 8], 'red', t);
    title(px, bx[0], 'K-SPACE', 'yellow'); title(px, bx[1], 'ITS PATTERN', 'white');
  }
  // ---------------------------------------------------------------- adding the waves
  const add = { r: -1, kcv: null, icv: null };
  function adding(t) {
    const bx = pair(), r = Math.round(Math.min(128, 1.5 + (Math.max(0, t - 1) / 11) ** 2.2 * 128));
    backdrop(px, bx);
    if (r !== add.r) {
      add.r = r;
      const m = (kx, ky) => (kx * kx + ky * ky <= r * r ? 1 : 0);
      const o = new Float32Array(N * N); for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) o[y * N + x] = KL[y * N + x] * (m(x - N / 2, y - N / 2) ? 1 : 0.15);
      add.kcv = greyCanvas(o, N, N, { cv: add.kcv });
      add.icv = win(fromK(K, { w: m }), add.icv);
    }
    H.image('kadd', add.kcv, bx[0]); H.image('iadd', add.icv, bx[1]);
    title(px, bx[0], 'K-SPACE USED', 'yellow'); title(px, bx[1], 'THE SUM', 'white');
    const [x, y, w] = bx[0]; px.circle(x + w / 2, y + w / 2, (r / N) * w, 'yellow', 0.8);
  }
  // ---------------------------------------------------------------- centre and edges
  function centreEdges(t) {
    const bx = layout(px, 4, { below: 60, top: 14, cols: px.W > px.H * 1.3 ? 4 : 2 });
    backdrop(px, bx);
    const R = 14;
    const c = once('c', () => ({ k: kRowsMask((kx, ky) => kx * kx + ky * ky <= R * R), i: win(fromK(K, { w: (kx, ky) => (kx * kx + ky * ky <= R * R ? 1 : 0) })) }));
    const e = once('e', () => { const v = fromK(K, { w: (kx, ky) => (kx * kx + ky * ky > R * R ? 1 : 0) }); let hi = 0; for (const q of v) hi = Math.max(hi, q); return { k: kRowsMask((kx, ky) => kx * kx + ky * ky > R * R), i: greyCanvas(v, N, N, { hi: hi * 0.6 }) }; });
    const a2 = span(t, 6, 7);
    H.image('kc', c.k, bx[0]); H.image('ic', c.i, bx[1]);
    H.image('ke', e.k, bx[2], { a: a2 }); H.image('ie', e.i, bx[3], { a: a2 });
    title(px, bx[0], 'CENTRE', 'yellow'); title(px, bx[1], 'CONTRAST', 'white');
    if (a2 > 0) { title(px, bx[2], 'EDGES', 'yellow', a2); title(px, bx[3], 'DETAIL', 'white', a2); }
    api.mark(t < 6 ? bx[1] : bx[3], 'white', t);
  }
  function kRowsMask(m) { const o = new Float32Array(N * N); for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) o[y * N + x] = KL[y * N + x] * (m(x - N / 2, y - N / 2) ? 1 : 0.08); return greyCanvas(o, N, N); }
  // ---------------------------------------------------------------- field of view and wrap (lines spaced twice as wide, down)
  function wrap(t) {
    const bx = pair(), a = span(t, 5, 6.5);
    backdrop(px, bx);
    const half = once('half', () => {
      const v = fromK(K, { w: (kx, ky) => ((ky & 1) === 0 ? 2 : 0) });
      // the smaller field: the middle half, front to back (what lies outside it folded in)
      const o = v.slice((N / 4) * N, (3 * N / 4) * N);
      const kk = new Float32Array(N * N); for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) kk[y * N + x] = (y - N / 2) & 1 ? 0 : KL[y * N + x];
      return { i: greyCanvas(o, N, N / 2, { lo: 0, hi: 1 }), k: greyCanvas(kk, N, N) };
    });
    H.image('kw', a > 0.5 ? half.k : KLcv, bx[0]);
    H.image('iw', imgCv, bx[1], { a: 1 - a, keep: true });
    if (a > 0) { const [x, y, w, h] = bx[1]; H.image('iw2', half.i, [x, y + h / 4, w, h / 2], { a, frame: null }); }
    // the field of view drawn on the full picture: half its height
    if (a < 0.5) { const [x, y, w] = bx[1]; px.frame(x, y + w / 4, w, w / 2, 'orange', span(t, 2, 3)); }
    title(px, bx[0], a > 0.5 ? 'EVERY 2ND LINE' : 'K-SPACE', 'yellow'); title(px, bx[1], a > 0.5 ? 'WRAPPED' : 'IMAGE', 'white');
    if (a > 0.9) { const [x, y, w, h] = bx[1]; api.mark([x, y + h / 4, w, h / 2], 'orange', t); }
  }
  // ---------------------------------------------------------------- lines, averages, time
  function resolution(t) {
    const bx = three(64);
    backdrop(px, bx);
    const make = (key, lines, nex) => once(key, () => {
      // noise in every sample of k-space: in the picture, its size over N (the transform's scaling)
      const g = gaussian(77 + nex), s = 11 / Math.sqrt(nex), re = new Float32Array(K.re), im = new Float32Array(K.im);
      for (let i = 0; i < N * N; i++) { re[i] += g() * s; im[i] += g() * s; }
      return win(fromK({ re, im, n: N }, { keep: (y) => Math.abs(y - N / 2) < lines / 2 }));
    });
    const P = [[make('r128', 128, 1), '128 LINES', '1:04'], [make('r256', 256, 1), '256 LINES', '2:08'], [make('r2', 256, 2), '256 X 2', '4:16']];
    P.forEach(([cv, lab, time], i) => {
      const a = span(t, i * 2.2, i * 2.2 + 1);
      H.image('res' + i, cv, bx[i], { a });
      title(px, bx[i], lab, 'white', a);
      px.text(time, bx[i][0] + bx[i][2] / 2, bx[i][1] + bx[i][3] + 4, 'yellow', a, 1, 'center');
    });
    api.keepOut([0, bx[0][1] + bx[0][3], px.W, 12]);
  }
  // ---------------------------------------------------------------- echo-planar
  const epi = { n: -1, kcv: null };
  function echoPlanar(t) {
    const bx = pair(), k = Math.min(1, Math.max(0, t - 1.5) / 7), rows = 32;
    backdrop(px, bx);
    const n = Math.floor(k * rows);
    if (n !== epi.n) { epi.n = n; epi.kcv = kRows((y) => Math.floor(y / (N / rows)) < n, epi.kcv); }
    H.image('kepi', epi.kcv, bx[0]);
    H.image('iepi', imgCv, bx[1], { a: span(t, 8.5, 9.5) });
    // the path: across, up a step, back across
    const [x, y, w] = bx[0], seg = k * rows;
    for (let i = 0; i < Math.min(rows, Math.ceil(seg)); i++) {
      const yy = y + (i + 0.5) / rows * w, f = Math.min(1, seg - i), l2r = i % 2 === 0;
      const xa = l2r ? x + 2 : x + w - 2, xb = l2r ? x + 2 + (w - 4) * f : x + w - 2 - (w - 4) * f;
      px.line(xa, yy, xb, yy, 'yellow', 0.95);
      if (f >= 1 && i < rows - 1) px.line(xb, yy, xb, yy + w / rows, 'cyan', 0.95);
    }
    title(px, bx[0], 'ONE SHOT', 'yellow'); title(px, bx[1], '0.1 S', 'white', span(t, 8.5, 9.5));
  }
  // ---------------------------------------------------------------- parallel imaging
  const coils = [[-1, 0], [1, 0], [0, -1], [0, 1]];
  const sens = coils.map(([cx, cy]) => { const s = new Float32Array(N * N); for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const dx = (x / N - 0.5) - cx * 0.55, dy = (y / N - 0.5) - cy * 0.55; s[y * N + x] = Math.exp(-(dx * dx + dy * dy) / 0.13); } return s; });
  const par = once('par', () => {
    const img = sens.map((s) => T2.map((v, i) => v * s[i]));
    const fold = img.map((v) => fromK(toK(v, N), { w: (kx, ky) => ((ky & 1) === 0 ? 2 : 0) }));
    // unfolding: each pixel of the folded field holds y and y + N/2; four coils, two unknowns, least squares
    const out = new Float32Array(N * N);
    for (let y = 0; y < N / 2; y++) for (let x = 0; x < N; x++) {
      const a = [y, y + N / 2].map((q) => q * N + x);
      let s11 = 0, s12 = 0, s22 = 0, b1 = 0, b2 = 0;
      for (let c = 0; c < 4; c++) { const p = sens[c][a[0]], q = sens[c][a[1]], f = fold[c][a[0]]; s11 += p * p; s12 += p * q; s22 += q * q; b1 += p * f; b2 += q * f; }
      const det = s11 * s22 - s12 * s12 || 1e-9;
      out[a[0]] = (s22 * b1 - s12 * b2) / det; out[a[1]] = (s11 * b2 - s12 * b1) / det;
    }
    const mx = (v) => { let h = 0; for (const q of v) h = Math.max(h, q); return h; };
    return { img: img.map((v) => greyCanvas(v, N, N, { hi: mx(v) })), fold: fold.map((v) => greyCanvas(v, N, N, { hi: mx(v) })), out: win(out) };
  });
  function parallel(t) {
    const wide = px.W > px.H * 1.1;
    // the four coils' pictures (folded after t 5), then the result
    const st = t < 5 ? 'img' : t < 10 ? 'fold' : 'out';
    if (st !== 'out') {
      const bx = layout(px, 4, { below: 60, top: 14, cols: wide ? 4 : 2 });
      backdrop(px, bx);
      bx.forEach((b, i) => { H.image('pc' + i, par[st][i], b); title(px, b, `COIL ${i + 1}`, 'grey'); });
      if (st === 'fold') api.mark(bx[0], 'orange', t);
    } else {
      const bx = layout(px, 1, { below: 60, top: 14 });
      backdrop(px, bx);
      H.image('pout', par.out, bx[0]); title(px, bx[0], 'UNFOLDED', 'lime'); api.mark(bx[0], 'lime', t);
    }
  }

  const steps = [
    {
      title: 'Filling k-space', dur: 17, ...PIX, scale: '10 cm', frame: (t) => filling(t),
      caption: [
        { corner: true, from: 0.5, to: 7, text: 'Each echo, recorded, fills one line of <b>k-space</b>: the raw data, one TR at a time.' },
        { corner: true, from: 7, to: 12, text: 'It is not yet a picture. The picture is what k-space adds up to, and it only appears as the middle lines go in.' },
        { corner: true, from: 12, to: 17, text: 'When every line is in, a 2D <b>Fourier transform</b> turns k-space into the image.' },
      ],
    },
    {
      title: 'One point, one pattern', dur: 16, ...PIX, scale: '10 cm', frame: point,
      caption: [
        { from: 0.5, to: 5, text: 'Every point of k-space stands for one <b>stripe pattern</b>. The middle: no stripes, just overall brightness.' },
        { from: 5, to: 10, text: 'Further out, finer stripes. Where the point is says which way they run and how close together.' },
        { from: 10, to: 16, text: 'How bright the point is says how much of that pattern the picture holds.' },
      ],
    },
    {
      title: 'Adding the waves', dur: 14, ...PIX, scale: '10 cm', frame: adding,
      caption: [
        { from: 0.5, to: 6, text: 'Add the patterns up, each in its own amount, from the middle outward…' },
        { from: 6, to: 14, text: '…and the picture sharpens, line by fine line.' },
      ],
    },
    {
      title: 'Centre and edges', dur: 12, ...PIX, scale: '10 cm', frame: centreEdges,
      caption: [
        { from: 0.5, to: 6, text: 'The <b>centre</b> of k-space holds the brightness and contrast, but no detail.' },
        { from: 6, to: 12, text: 'The <b>edges</b> hold the detail: the outlines, without the shading.' },
      ],
    },
    {
      title: 'Field of view and wrap', dur: 13, ...PIX, scale: '10 cm', frame: wrap,
      caption: [
        { from: 0.5, to: 5, text: 'The spacing of k-space\'s lines sets the <b>field of view</b>: the width of the picture.' },
        { from: 5, to: 13, text: 'Space them twice as wide and the field is half as wide. Whatever lies outside it <b>wraps</b> round onto the other side.' },
      ],
    },
    {
      title: 'Detail, noise and time', dur: 14, ...PIX, scale: '10 cm', frame: resolution,
      caption: [
        { from: 0.5, to: 5, text: 'Scan time is <b>TR × lines × averages</b>. Here a T1 spin echo, TR 500 ms.' },
        { from: 5, to: 9, text: 'More lines: finer detail, a longer scan.' },
        { from: 9, to: 14, text: 'Averaging two: less noise, twice the time again. Every protocol is a trade between the three.' },
      ],
    },
    {
      title: 'Turbo spin echo', dur: 14, ...PIX, scale: '10 cm', frame: (t) => filling(t * 2.6, { train: 4, T: 14 }),
      caption: [
        { from: 0.5, to: 7, text: '<b>Turbo spin echo</b>: after each 90°, a train of 180° pulses, each echo a different line.' },
        { from: 7, to: 14, text: 'A train of 16 echoes fills k-space 16 times sooner. Most T2 scans are made this way.' },
      ],
    },
    {
      title: 'Echo-planar imaging', dur: 12, ...PIX, scale: '10 cm', frame: echoPlanar,
      cues: [[1.5, () => sfx.tone(1100, 1100, 2.5, 'square', 0.05)]],
      caption: [
        { from: 0.5, to: 7, text: '<b>Echo-planar imaging</b> zig-zags through all of k-space after a single pulse.' },
        { from: 7, to: 12, text: 'A whole slice in a tenth of a second: fast enough for diffusion and for the brain at work, at the cost of some distortion.' },
      ],
    },
    {
      title: 'Parallel imaging', dur: 15, ...PIX, scale: '10 cm', frame: parallel,
      caption: [
        { from: 0.5, to: 5, text: 'A coil array: each element hears most strongly what is near it.' },
        { from: 5, to: 10, text: 'Skip every other line to halve the time, and each coil\'s picture <b>folds</b> over on itself.' },
        { from: 10, to: 15, text: 'But each coil sees the overlap with different weights. From their differences the scanner <b>unfolds</b> it.' },
      ],
    },
  ];
  return { title: 'k-space', steps };
}
