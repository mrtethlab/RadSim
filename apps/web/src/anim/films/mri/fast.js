/* MRI FILM: filling k-space faster. The turbo spin echo, its phase gradient pushed again after every 180
   and by a different amount, so each echo of the train writes a line of its own; and echo-planar, the
   frequency gradient back and forth and the phase gradient's small blips, with the path they trace. The
   timings, and where in k-space each moment is, are seq.js's. */
import { backdrop, sequence, sinc } from './draw.js';
import { TSE, tseLine, pushFor, tsePhase, EPI, epiRead, epiPhase, epiAt, trapAt } from './seq.js';
import { title } from './hires.js';

const PIX = { view: 'pixel' };
const clock = (K, t) => { if (t <= K[0][0]) return K[0][1]; for (let i = 1; i < K.length; i++) if (t < K[i][0]) { const [a, u] = K[i - 1], [b, v] = K[i]; return u + (v - u) * (t - a) / (b - a); } return K[K.length - 1][1]; };

/* Where the diagram (sb) and k-space (kb) go: side by side where both have the width, or else the diagram
   above. css: page pixels to a unit. The words go beside k-space where they fit, or else under it. */
export function fastPlaces(W, H, css) {
  const side = Math.min(122, H - 78, W - 216);
  if (side >= 80) return { wide: true, kb: [W - side - 22, 20, side, side], sb: [78, 20, W - side - 126, side] };
  const dh = Math.min(88, Math.round(H * 0.36)), top = dh + 30, most = Math.min(108, W - 60, H - top - 18);
  const z = (W - most) / 2 * css >= 300 ? most : Math.max(68, Math.min(most, H - top - Math.min(92, Math.round(190 / css))));
  return { wide: false, kb: [Math.round((W - z) / 2), top, z, z], sb: [44, 12, W - 54, dh] };
}

export function fastSteps(api, S, KLcv, imgCv) {
  const { px, span, sfx } = api, H = S.H;
  const places = () => fastPlaces(px.W, px.H, px.css);
  // the image k-space gives, in the diagram's place once the lines are all in
  function result(t, t0, { wide, kb, sb }) {
    const a = span(t, t0, t0 + 1); if (a <= 0) return 0;
    const z = wide ? kb[2] : sb[3] - 2, ib = wide ? [sb[0] + (sb[2] - z) / 2 - 20, kb[1], z, z] : [(px.W - z) / 2, 14, z, z];
    px.g.globalAlpha = a; px.g.clearRect(...ib.map(Math.round)); px.g.globalAlpha = 1;
    H.image('fastimg', imgCv, ib, { a }); title(px, ib, 'IMAGE', 'white', a);
    return a;
  }

  // ---------------------------------------------------------------- turbo spin echo
  const LINES = 64, TRS = LINES / TSE.n, ECHO = ['yellow', 'orange', 'pink', 'cyan'], RGBA = ['255,236,39', '255,163,0', '255,119,168', '127,246,255'];
  const Q = [[1.2, 0], [2.4, TSE.rf180[0]], [4.2, TSE.push[0][1] + 0.004], [6, TSE.echo[0] + 0.045], [7.2, TSE.undo[0][1]], [9, TSE.push[1][1]], [10.4, TSE.undo[1][1]], [14, 1]], T1 = 14, LOOP = 0.5, END = T1 + LOOP * (TRS - 1);
  function turbo(t) {
    const P = places(), { wide, kb, sb } = P, tr = t < T1 ? 0 : Math.min(TRS - 1, 1 + Math.floor((t - T1) / LOOP)), x = t < T1 ? clock(Q, t) : t >= END ? 1 : ((t - T1) % LOOP) / LOOP;
    const show = 1 - span(t, END + 0.4, END + 1), pushes = TSE.rf180.map((_, e) => pushFor(tseLine(tr, e, LINES), LINES));
    backdrop(px, [kb]);
    const got = (e, i) => i < tr || (i === tr && x >= TSE.echo[e] + 0.04);          // this echo's line of repetition i is in
    H.image('ktse', KLcv, kb, { over: (g, w, h) => {
      const rh = h / LINES;
      for (let e = 0; e < TSE.n; e++) for (let i = 0; i < TRS; i++) {
        const y = tseLine(i, e, LINES) * rh, now = i === tr && x > TSE.echo[e] - 0.04 && x < TSE.echo[e] + 0.04 ? (x - TSE.echo[e] + 0.04) / 0.08 : 0;
        if (got(e, i)) { if (show > 0) { g.fillStyle = `rgba(${RGBA[e]},${(i === tr ? 0.55 : 0.16) * show})`; g.fillRect(0, y, w, rh + 0.5); } } else { g.fillStyle = '#0a0f1c'; g.fillRect(w * now, y, w * (1 - now), rh + 0.5); if (now) { g.fillStyle = `rgba(${RGBA[e]},0.55)`; g.fillRect(0, y, w * now, rh + 0.5); } }
      }
    } });
    title(px, kb, 'K-SPACE', 'yellow');
    if (show > 0) {
      sequence(px, sb, [
        { label: 'RF', f: (v) => 0.5 * sinc(v, TSE.rf90, 0.007) + TSE.rf180.reduce((s, c) => s + 0.95 * sinc(v, c, 0.007), 0), c: 'white' },
        { label: 'PHASE ENCODING', f: (v) => 0.95 * tsePhase(v, pushes), cAt: (v) => ECHO[TSE.push.findIndex((p, i) => v > p[0] - 0.02 && v < TSE.undo[i][1] + 0.02)] || 'cyan', c: 'cyan' },
        { label: 'FREQUENCY ENCODING', f: (v) => trapAt(TSE.pre, v) + TSE.read.reduce((s, q) => s + trapAt(q, v), 0), c: 'red' },
        { label: 'SIGNAL', f: (v) => TSE.echo.reduce((s, c, i) => s + Math.exp(-(((v - c) / 0.017) ** 2)) * Math.cos((v - c) * 420) * 0.9 ** i, 0), cAt: (v) => ECHO[Math.max(0, Math.min(3, Math.floor((v - TSE.rf180[0]) / TSE.gap)))], c: 'lime' },
      ], { T: 1, upto: x, cursor: x < 1 ? x : null, ghost: 0.28, a: show });
      const X = (v) => sb[0] + v * sb[2], rh = sb[3] / 4;
      px.text('90', X(TSE.rf90), sb[1] - 5, 'grey', show, 1, 'center'); TSE.rf180.forEach((c) => px.text('180', X(c), sb[1] - 5, 'grey', show, 1, 'center'));
      px.text(`TR ${tr + 1}`, sb[0], sb[1] + sb[3] + 2, 'white', show);
      api.keepOut([2, sb[1] - 6, sb[0] + sb[2], sb[3] + 15]);
      // the push being made, and the line it leads to
      const e = TSE.rf180.findIndex((c, i) => x >= c && x < TSE.undo[i][1] + 0.01);
      if (t < T1 && e >= 0) {
        if (x < TSE.push[e][1] + 0.006) api.mark([X(TSE.push[e][0]) - 3, sb[1] + rh + 1, (TSE.push[e][1] - TSE.push[e][0]) * sb[2] + 6, rh - 2], ECHO[e], t);
        const ly = kb[1] + (tseLine(0, e, LINES) + 0.5) / LINES * kb[3]; px.line(kb[0] - 7, ly, kb[0] - 2, ly, ECHO[e], 1, 0, 1.6);
      }
    }
    const a = result(t, END + 0.8, P); if (a > 0.5) api.mark(kb, 'yellow', t);
  }

  // ---------------------------------------------------------------- echo-planar
  const n = EPI.n, E = [[1, 0], [2, 0.05], [4.4, 0.122], [5.2, EPI.t0], [7.6, EPI.t0 + EPI.L], [8.2, EPI.t0 + EPI.L * 1.02], [10.2, EPI.t0 + EPI.L * 2], [13, EPI.t0 + EPI.L * 4], [17, EPI.end]], EEND = 17;
  const PATH = Array.from({ length: 1201 }, (_, i) => { const x = i / 1200 * EPI.end; return [x, ...epiAt(x)]; });
  const lobeAt = (x) => Math.floor((x - EPI.t0) / EPI.L), way = (v) => (lobeAt(v) & 1 ? 'orange' : 'red');
  function planar(t) {
    const P = places(), { wide, kb, sb } = P, x = clock(E, t), show = 1 - span(t, EEND + 0.4, EEND + 1), [kx, ky] = epiAt(x), row = x < EPI.t0 ? -1 : lobeAt(x);
    backdrop(px, [kb]);
    H.image('kepi', KLcv, kb, { over: (g, w, h) => {
      const rh = h / n; g.fillStyle = '#0a0f1c';
      for (let i = Math.max(0, row); i < n; i++) { const f = i === row ? Math.max(0, Math.min(1, (x - EPI.t0) / EPI.L - i)) : 0; g.fillRect(i % 2 ? 0 : w * f, i * rh, w * (1 - f), rh + 0.5); }
    } });
    title(px, kb, 'K-SPACE', 'yellow');
    const K = (a, b) => [kb[0] + (0.5 + a * 0.94) * kb[2], kb[1] + (b + 0.5) / n * kb[3]];
    if (show > 0) {
      let last = null;
      for (const [v, a, b] of PATH) { if (v > x) break; const q = K(a, b); if (last && v > 0.06) px.line(last[0], last[1], q[0], q[1], v < EPI.t0 ? 'mid' : Math.abs(epiPhase(v)) > 0.05 ? 'cyan' : way(v), show, 0, 1.2); last = q; }
      const [cx, cy] = K(kx, ky); px.circle(cx, cy, 2.4, 'white', show, true);
      sequence(px, sb, [
        { label: 'RF', f: (v) => 0.9 * sinc(v, EPI.rf, 0.009), c: 'white' },
        { label: 'PHASE ENCODING', f: (v) => epiPhase(v) * 1.15, c: 'cyan' },
        { label: 'FREQUENCY ENCODING', f: (v) => epiRead(v) * 1.1, cAt: (v) => (v < EPI.t0 ? 'mid' : way(v)), c: 'red' },
        { label: 'SIGNAL', f: (v) => { const i = lobeAt(v); if (i < 0 || i >= n) return 0; const c = EPI.t0 + (i + 0.5) * EPI.L; return Math.exp(-(((v - c) / 0.012) ** 2)) * Math.cos((v - c) * 520) * 0.94 ** i; }, c: 'lime' },
      ], { T: 1, upto: x, cursor: x < EPI.end ? x : null, ghost: 0.28, a: show });
      api.keepOut([2, sb[1] - 6, sb[0] + sb[2], sb[3] + 10]);
      const X = (v) => sb[0] + v * sb[2], rh = sb[3] / 4, mk = (a, b, r, c) => api.mark([X(a) - 2, sb[1] + r * rh + 1, (b - a) * sb[2] + 4, rh - 2], c, t);
      if (t > 2.4 && t < 5) mk(EPI.preX[0], EPI.preX[1], 1, 'white');
      else if (t >= 5 && t < 9.8) mk(EPI.t0 + EPI.L * Math.max(0, row), EPI.t0 + EPI.L * (Math.max(0, row) + 1), 2, way(x));
      else if (t >= 9.8 && t < 13.4) { const b = EPI.blips[Math.max(0, Math.min(n - 2, Math.round((x - EPI.t0) / EPI.L) - 1))]; mk(b[0], b[1], 1, 'cyan'); }
    }
    const a = result(t, EEND + 0.8, P); if (a > 0) title(px, [kb[0], kb[1] + kb[3] + 10, kb[2], 0], '0.1 S', 'white', a);
    if (a > 0.5) api.mark(kb, 'yellow', t);
  }

  return {
    turbo: {
      title: 'Turbo spin echo', dur: 27, ...PIX, scale: null, minW: 170, frame: turbo,
      cues: [[1.6, () => sfx.blip(660)], [2.4, () => sfx.blip(990)], [3.6, () => sfx.thud()], [8.4, () => sfx.thud()], [11, () => sfx.thud()], [13, () => sfx.thud()]],
      caption: [
        { from: 0.5, to: 2.6, text: '<b>Turbo</b> (or fast) <b>spin echo</b>: one 90°, then a train of 180° pulses, an echo after each.' },
        { from: 2.6, to: 7.2, text: 'After the first 180° the phase gradient pushes, and the echo writes <b>that push\'s line</b>. Then an equal push back undoes it.' },
        { from: 7.2, to: T1, text: 'After the next 180° it pushes again, <b>by a different amount</b>, so the next echo writes a different line. Four echoes, four pushes, four lines.' },
        { from: T1, to: END + 0.6, text: 'Next TR, every push is <b>a little different</b> again, and four more lines go in.' },
        { from: END + 0.6, to: 27, text: 'Four lines a TR: a quarter of the time. Trains of 16 or more are common, and most T2 scans are made this way.' },
      ],
    },
    planar: {
      title: 'Echo-planar imaging', dur: 24, ...PIX, scale: null, minW: 170, frame: planar,
      cues: [[1.4, () => sfx.blip(660)], [2.6, () => sfx.thud()], [13, () => sfx.tone(1100, 1100, 4, 'square', 0.05)]],
      caption: [
        { from: 0.5, to: 5, text: '<b>Echo-planar imaging</b> (EPI): one pulse, then a push of both gradients, out to the corner of k-space.' },
        { from: 5, to: 9.8, text: 'Now the <b>frequency gradient flips</b> back and forth. Each flip makes an echo, so one line is read left to right and the next right to left.' },
        { from: 9.8, to: 13.4, text: 'At every turn, the same small <b>phase blip</b> steps down one line. The blips add up, one on another.' },
        { from: 13.4, to: 17.6, text: 'Back, forth, blip: the whole of k-space after a <b>single pulse</b>.' },
        { from: 17.6, to: 24, text: 'A slice in a tenth of a second: fast enough for diffusion and for the brain at work, at the cost of some distortion.' },
      ],
    },
  };
}
