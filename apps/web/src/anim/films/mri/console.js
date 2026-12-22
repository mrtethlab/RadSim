/* MRI FILM: setting the contrast, from the technologist's side. The protocol card's TR, TE and turbo factor
   clicked up while the timeline, the picture (worked live) and the scan time answer; the ranges each weighting
   lives in; and TR as the room it gives for slices. The numbers are seq.js's. */
import { backdrop } from './draw.js';
import { codeSignals, render } from './signal.js';
import { greyCanvas, quantile } from './hires.js';
import { scanMs, mmss, slicesIn } from './seq.js';

const PIX = { view: 'pixel' };

export function consoleSteps(api, S) {
  const { px, span, sfx } = api, H8 = S.H, P = S.P;
  const cursor = (x, y, down) => { const g = px.g; g.globalAlpha = 1; g.fillStyle = px.col('white'); g.strokeStyle = px.col('ink'); g.lineWidth = 0.7; g.beginPath(); g.moveTo(x, y); for (const [a, b] of [[0, 8], [2, 6.3], [3.4, 9.3], [4.9, 8.6], [3.5, 5.7], [6, 5.6]]) g.lineTo(x + a, y + b); g.closePath(); g.fill(); g.stroke(); if (down) px.circle(x, y, 3.5, 'yellow', 0.9); };

  // ---------------------------------------------------------------- the card
  // clicks: from, to (step time), the box, its values
  const TRS = [500, 1000, 1500, 2000, 2500, 3000, 3500, 4000], TURBOS = [1, 2, 4, 8, 16], TES = [12, 23, 34, 45, 56, 67, 78, 89, 100];
  const RUNS = [['tr', TRS, 7.5, 11.5], ['turbo', TURBOS, 17.5, 20], ['te', TES, 24.5, 29]];
  const valueAt = (k, t) => { const [, v, a, b] = RUNS.find((r) => r[0] === k); return v[t < a ? 0 : Math.min(v.length - 1, 1 + Math.floor((t - a) / (b - a) * (v.length - 1)))]; };
  const clicks = RUNS.flatMap(([, v, a, b]) => v.slice(1).map((_, i) => a + i * (b - a) / (v.length - 1)));
  function card(t) {
    const W = px.W, H = px.H, wide = W > H, tr = valueAt('tr', t), te = valueAt('te', t), turbo = valueAt('turbo', t), ms = scanMs(tr, { turbo });
    const z = wide ? 112 : 96, ib = wide ? [W - z - 26, 18, z, z] : [W - z - 6, 18, z, z], cw = wide ? 118 : W - z - 18, cb = [wide ? 26 : 6, 18, cw, wide ? 84 : 92];
    backdrop(px, [ib]);
    const lab = tr < 1500 ? 'T1' : te < 45 ? 'PD' : te > 75 ? 'T2' : '';
    H8.image('console', S.liveImage(tr, te), ib);
    px.text(lab ? `${lab}-WEIGHTED` : 'IN BETWEEN', ib[0] + z / 2, ib[1] - 8, lab ? 'yellow' : 'mid', 1, 1, 'center');
    // the card, as a console lays it out
    px.rect(...cb, 'navy', 0.7); px.frame(...cb, 'mid'); px.rect(cb[0], cb[1], cw, 11, 'slate', 0.9); px.text('CONTRAST', cb[0] + 4, cb[1] + 3, 'white');
    const at = {};
    [['TR', 'tr', tr, 'ms'], ['TE', 'te', te, 'ms'], ['TURBO', 'turbo', turbo, '']].forEach(([l, k, v, unit], i) => {
      const y = cb[1] + 17 + i * 15, run = RUNS.find((r) => r[0] === k), on = t > run[2] - 1.5 && t < run[3] + 0.6, bx = cb[0] + cw - (wide ? 52 : 42);
      px.text(l, cb[0] + 4, y + 3, on ? 'yellow' : 'grey'); px.rect(bx, y, 28, 11, 'ink'); px.frame(bx, y, 28, 11, on ? 'yellow' : 'mid'); px.text(String(v), bx + 25, y + 3, on || v !== run[1][0] ? 'yellow' : 'white', 1, 1, 'right');
      px.frame(bx + 29, y, 9, 11, on ? 'yellow' : 'mid'); px.line(bx + 31.5, y + 6.5, bx + 33.5, y + 3.5, 'white'); px.line(bx + 33.5, y + 3.5, bx + 35.5, y + 6.5, 'white');
      if (wide && unit) px.text(unit, bx + 41, y + 3, 'mid'); at[k] = [bx + 33, y + 6];
    });
    const ty = cb[1] + cb[3] - 13, long = ms > 6e5; px.line(cb[0] + 3, ty - 4, cb[0] + cw - 3, ty - 4, 'dkgrey'); px.text(wide ? 'SCAN TIME' : 'TIME', cb[0] + 4, ty, 'grey'); px.text(mmss(ms), cb[0] + cw - 5, ty, long ? 'red' : 'lime', 1, 1, 'right');
    api.keepOut(cb);
    // the pointer: to each arrow as its time comes
    const way = [[0, [cb[0] + cw * 0.5, cb[1] + cb[3] + 6]], [5.8, at.tr], [15.6, at.turbo], [22.6, at.te]]; let p = way[0][1];
    for (let i = 1; i < way.length; i++) { const k = span(t, way[i][0], way[i][0] + 1.3); p = [p[0] + (way[i][1][0] - p[0]) * k, p[1] + (way[i][1][1] - p[1]) * k]; }
    cursor(p[0], p[1], clicks.some((c) => t >= c && t < c + 0.14));
    // what the two numbers do: two waits, each on its own scale
    const lx = wide ? 26 : 8, lw = wide ? W - 52 : W - 16, y0 = wide ? ib[1] + z + 12 : 134, half = wide ? (lw - 26) / 2 : lw;
    const bar = (x, y, w, name, v, max, end, c, mid) => {
      const L = Math.max(8, v / max * (w - 30)); px.text(name, x, y - 9, c);
      px.line(x, y + 4, x + w, y + 4, 'dkgrey', 1, 2); px.rect(x, y, L, 8, c, 0.3); px.frame(x, y, L, 8, c); px.rect(x - 1, y - 2, 2, 12, 'yellow'); px.rect(x + L - 1, y - 2, 2, 12, end === 'ECHO' ? 'lime' : 'yellow');
      if (mid) { px.rect(x + L / 2 - 1, y - 2, 2, 12, 'red'); } px.text(end, x + L + 4, y + 2, end === 'ECHO' ? 'lime' : 'yellow');
      api.keepOut([x - 2, y - 10, w + 2, 21]); return [x, y - 3, L, 14];
    };
    const b1 = bar(lx, y0 + 10, half, wide ? 'TR: WAIT TO REPEAT' : 'TR: WAIT TO REPEAT', tr, 4000, 'NEXT 90°', 'orange'), b2 = bar(wide ? lx + half + 26 : lx, wide ? y0 + 10 : y0 + 36, half, 'TE: WAIT FOR THE ECHO', te, 100, 'ECHO', 'cyan', true);
    if (t < 6) api.mark([cb[0] - 2, cb[1] - 2, cw + 4, cb[3] + 4], 'yellow', t); else if (t < 13) api.mark(b1, 'orange', t); else if (t < 22) api.mark([cb[0] + 1, ty - 3, cw - 2, 14], long ? 'red' : 'lime', t); else api.mark(b2, 'cyan', t);
  }

  // ---------------------------------------------------------------- the ranges
  const ROWS = [['T1', 500, 12, [400, 800], [8, 20], 'yellow', '400 - 800', 'UNDER 20'], ['PD', 4000, 12, [2500, 5000], [8, 35], 'peach', 'OVER 2500', 'UNDER 35'], ['T2', 4000, 100, [3000, 5000], [80, 120], 'cyan', 'OVER 3000', '80 - 120']];
  let thumbs = null;
  function ranges(t) {
    if (!thumbs) thumbs = ROWS.map(([, tr, te]) => { const v = render(P.labels, codeSignals(P.codes, { tr, te })); return greyCanvas(v, 256, 256, { lo: 0, hi: quantile(v, 0.997) * 1.02 }); });
    const W = px.W, H = px.H, wide = W > H, z = wide ? 41 : 44, dy = z + 9, x0 = wide ? Math.round((W - 330) / 2) : 6, y0 = 26, sx = x0 + z + 20, sw = (Math.min(W - 6, x0 + 330) - sx - 18) / 2;
    const B = ROWS.map((_, i) => [x0, y0 + i * dy, z, z]); backdrop(px, B);
    px.text('TR', sx + sw / 2, y0 - 9, 'orange', 1, 1, 'center'); px.text('TE', sx + sw + 18 + sw / 2, y0 - 9, 'cyan', 1, 1, 'center');
    ROWS.forEach(([lab, , , r, e, c, rt, et], i) => {
      const a = span(t, 0.5 + i * 3.6, 1.3 + i * 3.6), y = y0 + i * dy + z / 2; if (a <= 0.01) return;
      H8.image('rng' + i, thumbs[i], B[i], { a }); px.text(lab, x0 + z + 4, y - 3, c, a);
      for (const [x, max, [lo, hi], txt] of [[sx, 5000, r, rt], [sx + sw + 18, 120, e, et]]) {
        const X = (v) => x + v / max * sw, k = span(t, 0.8 + i * 3.6, 2 + i * 3.6);
        px.rect(x, y - 1, sw, 2, 'dkgrey', a); px.rect(X(lo), y - 4, (X(hi) - X(lo)) * k, 8, c, 0.75 * a); px.text(txt, Math.max(x + txt.length * 2, Math.min(x + sw - txt.length * 2, X((lo + hi) / 2))), y + 7, 'white', a, 1, 'center');
      }
      api.keepOut([x0, y0 + i * dy - 2, sx + 2 * sw + 18 - x0, z + 4]);
      if (t > 0.5 + i * 3.6 && t < 0.5 + (i + 1) * 3.6) api.mark(B[i], c, t);
    });
  }

  // ---------------------------------------------------------------- room for the slices
  const EACH = 25, NEED = 28;
  function slices(t) {
    const W = px.W, H = px.H, wide = W > H, mode = t < 15 ? 0 : t < 22 ? 1 : 2, tr = mode === 1 ? Math.round((500 + 200 * span(t, 15.5, 17)) / 25) * 25 : 500, fits = slicesIn(tr, EACH), z = wide ? 104 : 84;
    const ib = wide ? [40, 20, z, z] : [(W - z) / 2, 20, z, z]; backdrop(px, [ib]);
    H8.image('slc', P.tile('planes', 'sag'), ib);
    // one TR's worth of slots, played through again and again; the slices they cover on the head
    const x0 = wide ? ib[0] + z + 40 : 12, bw = W - x0 - (wide ? 34 : 12), y0 = wide ? 44 : ib[1] + z + 26, per = 2.6, T0 = 1.5, u = Math.max(0, (t - T0) / per), pass = mode === 2 ? Math.floor((t - 22) / per) % 2 : 0, f = mode === 2 ? ((t - 22) / per) % 1 : u % 1, X = (v) => x0 + v / 720 * bw;
    const now = t < T0 ? -1 : Math.floor(f * fits), ofPass = mode === 2 ? NEED / 2 : Math.min(fits, NEED), seen = (k) => (mode === 2 ? (k % 2 === pass ? Math.floor(k / 2) <= now : pass === 1) : (k < ofPass && (k <= now || u >= 1)));
    for (let k = 0; k < NEED; k++) { const y = ib[1] + z * (0.12 + 0.62 * (k + 0.5) / NEED), hot = mode === 2 ? k % 2 === pass && Math.floor(k / 2) === now : k === now, miss = !mode && k >= fits && t > 8; px.rect(ib[0], y, z, 1.2, miss ? 'red' : hot ? 'white' : seen(k) ? 'yellow' : 'mid', miss ? 0.8 : hot ? 1 : seen(k) ? 0.75 : 0.3); }
    px.text(mode === 2 ? `PASS ${pass + 1} OF 2` : 'ONE TR', x0, y0 - 14, 'orange'); px.text(`TR ${tr}`, X(tr), y0 - 14, 'yellow', 1, 1, 'right');
    px.rect(X(0) - 1, y0 - 4, 2, 24, 'yellow'); px.rect(X(tr) - 1, y0 - 4, 2, 24, 'yellow');
    for (let k = 0; k < (mode === 2 ? ofPass : Math.max(ofPass, t > 8 ? NEED : 0)); k++) { const miss = k >= fits, x = X(k * EACH); px.rect(x + 0.7, y0, X(EACH) - X(0) - 1.2, 16, miss ? 'red' : k === now ? 'white' : k < now || u >= 1 ? 'yellow' : 'dkgrey', miss ? 0.6 : k === now ? 1 : 0.6); }
    px.text('EACH SLOT: ONE SLICE', x0, y0 + 24, 'mid');
    const short = !mode && t > 8, ry = y0 + 40; px.text('SLICES WANTED', x0, ry, 'grey'); px.text(String(NEED), x0 + bw, ry, 'white', 1, 1, 'right');
    px.text(mode === 2 ? 'FIT, IN TWO PASSES' : 'FIT IN ONE TR', x0, ry + 9, 'grey'); px.text(String(mode === 2 ? NEED : fits), x0 + bw, ry + 9, short ? 'red' : 'lime', 1, 1, 'right');
    px.text('SCAN TIME', x0, ry + 18, 'grey'); px.text(mmss(scanMs(tr, { turbo: 2, passes: mode === 2 ? 2 : 1 })), x0 + bw, ry + 18, mode === 2 ? 'orange' : 'white', 1, 1, 'right');
    api.keepOut([x0 - 2, y0 - 15, bw + 4, 76]);
    api.mark(short ? [X(500), y0 - 3, X(700) - X(500), 22] : mode === 2 ? [x0 - 2, ry + 15, bw + 4, 11] : [x0 - 3, y0 - 6, X(tr) - x0 + 6, 28], short ? 'red' : mode === 2 ? 'orange' : 'yellow', t);
  }

  return [
    {
      title: 'TR and TE at the console', dur: 38, ...PIX, scale: null, minW: 178, frame: card,
      cues: clicks.map((c) => [c, () => sfx.click()]),
      caption: [
        { from: 0.4, to: 6, text: 'The technologist picks a <b>protocol</b>: a saved card of numbers for each scan of the exam. This one is T1. TR and TE are two boxes on it.' },
        { from: 6, to: 13, text: 'Click <b>TR</b> up and the scanner waits longer before its next 90° pulse. Now even the slow fluid has mostly grown back: little T1 contrast is left, and it is a PD scan.' },
        { from: 13, to: 22, text: 'But all 256 lines wait for a TR: 17 minutes. The <b>turbo factor</b> records several lines in each TR and brings it back to about one.' },
        { from: 22, to: 31, text: 'Click <b>TE</b> up and the 180° and the recording come later. Most tissue has faded by then, and fluid has not: T2.' },
        { from: 31, to: 38, text: 'So T1, PD and T2 are not three machines or three buttons. They are three pairs of <b>waiting times</b>.' },
      ],
    },
    {
      title: 'Which numbers for which', dur: 18, ...PIX, scale: null, minW: 178, frame: ranges,
      caption: [
        { from: 0.5, to: 11, text: 'The usual ranges for a spin echo at 3 T, in <b>milliseconds</b>. The protocol starts inside them, and the technologist keeps it there.' },
        { from: 11, to: 18, text: 'Short TR with a long TE is not used: little signal grows back, and most of that fades. The picture is dark, and neither T1 nor T2.' },
      ],
    },
    {
      title: 'Why a technologist changes TR', dur: 30, ...PIX, scale: null, minW: 170, frame: slices,
      caption: [
        { from: 0.4, to: 8, text: 'While one slice waits for its next pulse, the scanner measures the others. A TR of 500 has <b>room for 20</b>.' },
        { from: 8, to: 15, text: 'This head needs 28. The last eight do not fit, and the console will not start the scan.' },
        { from: 15, to: 22, text: 'Raise TR to 700 and they fit. It is still T1, but a little less so: past about 800 it would stop being one.' },
        { from: 22, to: 30, text: 'Or keep TR and split the slices into <b>two passes</b> (concatenations). The contrast stays, and the scan takes twice as long.' },
      ],
    },
  ];
}
