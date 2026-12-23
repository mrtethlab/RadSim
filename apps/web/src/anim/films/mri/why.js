/* MRI FILM: why up and down is not done like left and right. Two gradients on together only make one
   slanted gradient, so one note cannot carry two directions; two rows take two different pushes to tell
   apart (the sums worked out); and one echo with the frequency gradient on goes through every twist
   across the picture, while the rows keep the one twist they were given, so each line waits for its TR. */
import { backdrop, arrow, plot } from './draw.js';
import { toK, kLog } from './signal.js';
import { painter } from '../../kit/picture.js';

const PIX = { view: 'pixel' };
const COLS = ['blue', 'cyan', 'lime', 'yellow', 'orange', 'red'];
const RGB = [[41, 173, 255], [127, 246, 255], [0, 228, 54], [255, 236, 39], [255, 163, 0], [255, 0, 77]];

export function whySteps(api, S, T2cv) {
  const { px, span, sfx } = api, H = S.H, T2 = S.T2, N = 256;

  // ---------------------------------------------------------------- a second frequency gradient?
  // three places: A and C in one column, B and C on one slant (x across, u up; 0..1)
  const PTS = [['A', 0.35, 0.34], ['B', 0.67, 0.34], ['C', 0.35, 0.66]];
  const paint = painter(), freqAt = (x, u, gy) => (x + gy * u) / (1 + gy), bandOf = (f) => Math.max(0, Math.min(5, Math.floor(f * 6)));
  function both(t) {
    const W = px.W, Hh = px.H, wide = W > Hh * 1.1, sz = wide ? Math.min(Hh - 82, W * 0.34) : Math.min(W - 60, Hh * 0.34);
    const ib = wide ? [W * 0.12, 20, sz, sz] : [(W - sz) / 2, 18, sz, sz], gx = span(t, 0.6, 1.6), gy = span(t, 6.5, 8.5);
    backdrop(px, [ib]);
    H.image('why', T2cv, ib, { over: (g, w, h) => { const m = 120; g.globalAlpha = 0.42 * gx; g.drawImage(paint(m, m, (i) => RGB[bandOf(freqAt((i % m + 0.5) / m, 1 - (Math.floor(i / m) + 0.5) / m, gy))]), 0, 0, w, h); g.globalAlpha = 1; } });
    // the gradients that are on, along their own edges
    const [x0, y0] = ib;
    arrow(px, x0, y0 + sz + 6, x0 + sz, y0 + sz + 6, 'red', gx); px.text('X GRADIENT', x0 + sz / 2, y0 + sz + 9, 'red', gx, 1, 'center');
    if (gy > 0) { arrow(px, x0 - 6, y0 + sz, x0 - 6, y0 + sz * (1 - gy), 'cyan', gy); px.text('Y', x0 - 13, y0 + sz / 2, 'cyan', gy); }
    const f = PTS.map(([, x, u]) => freqAt(x, u, gy)), col = f.map((v) => COLS[bandOf(v)]), at = PTS.map(([, x, u]) => [x0 + x * sz, y0 + (1 - u) * sz]);
    at.forEach(([x, y], i) => { px.circle(x, y, 5.5, 'ink', 0.85, true); px.circle(x, y, 5.5, col[i]); px.text(PTS[i][0], x + 0.4, y - 2.4, 'white', 1, 1, 'center'); });
    api.keepOut([x0 - 14, y0 - 2, sz + 16, sz + 18]);
    // each one's own wave
    const ox = wide ? x0 + sz + 34 : 24, ow = wide ? W - ox - 30 : W - 48, oy = wide ? 20 : y0 + sz + 24, rh = wide ? 21 : 17;
    PTS.forEach(([lab], i) => { const y = oy + i * rh; px.text(lab, ox - 8, y + rh / 2 - 4, col[i]); plot(px, [ox, y, ow, rh - 5], [{ f: (x) => Math.cos(2 * Math.PI * (x * f[i] * 14 - t * f[i] * 1.2)), c: col[i] }], { lo: -1.15, hi: 1.15, axis: 'ink' }); });
    // the notes the transform finds: places that sound alike stand on one another
    const by = oy + 3 * rh + (wide ? 34 : 26), bh = wide ? 26 : 20, a = span(t, 2.2, 3.2), used = [];
    px.line(ox, by, ox + ow, by, 'mid', a); px.text('THE NOTES HEARD', ox, by + 3, 'grey', a);
    f.forEach((v, i) => { const under = used.filter((q) => Math.abs(q - v) < 0.03).length, x = ox + v * ow, h = bh / 2; used.push(v); px.rect(x - 5, by - (under + 1) * h * a, 10, h * a - 1, col[i], 0.85); px.text(PTS[i][0], x + 0.4, by - (under + 0.5) * h - 3, 'white', a, 1, 'center'); });
    api.keepOut([ox - 9, oy - 2, ow + 12, by - oy + 12]);
    // the pair that cannot be told apart
    const box = (i, j) => { const a0 = at[i], b0 = at[j], l = Math.min(a0[0], b0[0]) - 9, u = Math.min(a0[1], b0[1]) - 9; return [l, u, Math.abs(a0[0] - b0[0]) + 18, Math.abs(a0[1] - b0[1]) + 18]; };
    if (t > 3.5 && t < 6.5) api.mark(box(0, 2), 'white', t); else if (t > 9) api.mark(box(1, 2), 'white', t);
  }

  // ---------------------------------------------------------------- two rows, two pushes
  const TOP = 7, BOT = 3, GUESS = [[7, 3], [5, 5], [9, 1]];
  function twoRows(t) {
    const W = px.W, Hh = px.H, wide = W > Hh * 1.1, s = wide ? 44 : 36, x0 = wide ? W * 0.16 : W * 0.12, y0 = wide ? 26 : 22;
    backdrop(px);
    const known = span(t, 13, 14.2), push = span(t, 7, 8.4), rows = [[TOP, Math.PI * push, 'orange'], [BOT, 0, 'cyan']];
    rows.forEach(([v, turn, c], i) => {
      const y = y0 + i * (s + 3), q = Math.round(40 + known * (v * 21));
      px.rect(x0, y, s, s, known > 0 ? `rgb(${q},${q},${q})` : 'dkblue'); px.frame(x0, y, s, s, c);
      px.text(known > 0.5 ? String(v) : '?', x0 + s / 2, y + s / 2 - 5, known > 0.5 && v > 5 ? 'ink' : 'white', 1, 2, 'center');
      const cx = x0 + s + 20, cy = y + s / 2, r = 13, th = -Math.PI / 2 + turn;
      px.circle(cx, cy, r, 'dkgrey'); arrow(px, cx, cy, cx + r * Math.cos(th), cy + r * Math.sin(th), c, 1, 4);
    });
    if (t > 6.6 && t < 8.8) { const x = x0 - 9; arrow(px, x, y0 + 2 * s, x, y0, 'cyan', 1, 4); px.text('PUSH', x - 3, y0 + s, 'cyan', 1, 1, 'right'); }
    px.text('ONE COLUMN', x0 + s / 2, y0 - 9, 'grey', 1, 1, 'center');
    api.keepOut([x0 - 26, y0 - 10, s + 62, 2 * s + 14]);
    // the two echoes, each as tall as what the coil hears
    const ox = wide ? W * 0.45 : 26, ow = wide ? W * 0.46 : W - 46, oy = wide ? y0 + 4 : y0 + 2 * s + 24, gap = wide ? 47 : 42;
    [[TOP + BOT, 1.5, '+', 'TR 1: NO PUSH'], [TOP - BOT, 9, '-', 'TR 2: HALF A TURN']].forEach(([sum, t0, op, lab], i) => {
      const a = span(t, t0, t0 + 0.4); if (a <= 0) return;
      const y = oy + i * gap, h = 26, w = ow * 0.42;
      px.text(lab, ox, y - 5, 'grey', a);
      plot(px, [ox, y + 2, w, h], [{ f: (x) => Math.exp(-(((x - 0.5) / 0.17) ** 2)) * Math.cos((x - 0.5) * 60) * sum / 10, c: 'lime' }], { lo: -1, hi: 1, axis: 'ink', upto: (t - t0) * 0.7 });
      const b = span(t, t0 + 1.2, t0 + 1.6), ex = ox + w + 8, l = known > 0.5 ? [TOP, BOT] : ['?', '?'];
      px.text(String(l[0]), ex, y + 9, 'orange', b, 2); px.text(op, ex + 12, y + 9, 'white', b, 2); px.text(String(l[1]), ex + 24, y + 9, 'cyan', b, 2); px.text(`= ${sum}`, ex + 36, y + 9, 'lime', b, 2);
    });
    // what one sum alone would allow
    if (t > 3.6 && t < 6.6) { const k = Math.min(2, Math.floor(t - 3.6)), y = oy + gap + 4; GUESS.slice(0, k + 1).forEach(([p, q], j) => { const x = ox + j * ow / 3, m = 2.1; px.rect(x, y + 24 - p * m, 9, p * m, 'orange', 0.9); px.rect(x + 11, y + 24 - q * m, 9, q * m, 'cyan', 0.9); px.text(`${p}+${q}`, x + 10, y + 27, 'white', 1, 1, 'center'); }); }
    api.keepOut([ox - 2, oy - 7, ow + 4, 2 * gap]);
    if (t > 13) api.mark([x0 - 2, y0 - 2, s + 4, 2 * s + 7], 'yellow', t); else if (t > 9.5) api.mark([ox - 2, oy + gap - 7, ow + 4, gap - 6], 'lime', t);
  }

  // ---------------------------------------------------------------- one echo goes through every twist across
  const M = 8, L = kLog(S.K || (S.K = toK(T2, N))), cell = Array.from({ length: M * M }, (_, i) => L[(Math.floor(i / M) + N / 2 - M / 2) * N + i % M + N / 2 - M / 2]);
  { const lo = Math.min(...cell), hi = Math.max(...cell); cell.forEach((v, i) => { cell[i] = 0.18 + 0.82 * (v - lo) / (hi - lo); }); }
  const A = 3.5, B = 9.5, LOOP = 1.4;                                              // the first echo from A to B, then a TR each LOOP
  function sweep(t) {
    const W = px.W, Hh = px.H, wide = W > Hh * 1.1, line = t < B ? 0 : Math.min(M - 1, 1 + Math.floor((t - B) / LOOP)), done = t >= B + LOOP * (M - 1);
    const u = done ? 1 : ((t - B) % LOOP) / LOOP, push = t < B ? span(t, 1, 2.6) : done ? 1 : Math.min(1, u / 0.3), s = t < B ? M * Math.max(0, Math.min(1, (t - A) / (B - A - 0.5))) : done ? M : M * Math.max(0, Math.min(1, (u - 0.35) / 0.55));
    const on = s > 0 && s < M, z = 13, gx = wide ? W * 0.5 - 60 : (W - 8 * z) / 2, gy = 24, r = 5.2;
    backdrop(px);
    const dial = (x, y, a, c, al = 1) => { px.circle(x, y, r, 'dkgrey', al); arrow(px, x, y, x + r * Math.cos(a), y + r * Math.sin(a), c, al, 2); };
    for (let i = 0; i < M * M; i++) { const y = Math.floor(i / M), x = i % M, got = y < line || (y === line && x < s); px.rect(gx + x * z, gy + y * z, z - 1, z - 1, got ? `rgb(${Array(3).fill(Math.round(cell[i] * 255))})` : 'navy', got ? 1 : 0.6); }
    // rows: the twist the last push left. Columns: turning on for as long as their gradient is on
    const was = line ? line - 1 - M / 2 : 0, ky = was + (line - M / 2 - was) * push, kx = s - M / 2;
    for (let i = 0; i < M; i++) {
      const v = (i - (M - 1) / 2) / M;
      dial(gx - 12, gy + (i + 0.5) * z - 0.5, -Math.PI / 2 + 2 * Math.PI * v * ky, 'cyan');
      dial(gx + (i + 0.5) * z - 0.5, gy + M * z + 9, -Math.PI / 2 + 2 * Math.PI * v * (s > 0 ? kx : -M / 2 * push), 'red');
    }
    const pushing = push > 0 && push < 1;
    px.text('K-SPACE', gx + 4 * z, gy - 9, 'yellow', 1, 1, 'center'); px.text(`TR ${line + 1}`, gx + 8 * z + 5, gy + (line + 0.5) * z - 3, 'white');
    const ly = gy + M * z + 18;
    if (wide) { px.text('PHASE', gx - 22, gy + 4 * z - 7, pushing ? 'cyan' : 'mid', 1, 1, 'right'); px.text('ENCODING', gx - 22, gy + 4 * z, pushing ? 'cyan' : 'mid', 1, 1, 'right'); px.text(pushing ? 'ON' : 'OFF', gx - 22, gy + 4 * z + 7, pushing ? 'cyan' : 'mid', 1, 1, 'right'); }
    else px.text(`PHASE ${pushing ? 'ON' : 'OFF'}`, 6, gy - 9, pushing ? 'cyan' : 'mid');
    px.text(`FREQUENCY ENCODING ${on ? 'ON' : 'OFF'}`, gx + 4 * z, ly, on ? 'red' : 'mid', 1, 1, 'center');
    api.keepOut([gx - 20, gy - 10, 8 * z + 44, M * z + 36]);
    // the echo as it is recorded
    const eb = wide ? [gx + 8 * z + 34, gy + 26, W - gx - 8 * z - 56, 42] : [24, ly + 14, W - 48, 26];
    px.text('THE ECHO', eb[0], eb[1] - 8, 'lime');
    plot(px, eb, [{ f: (x) => Math.exp(-(((x - 0.5) / 0.2) ** 2)) * Math.cos((x - 0.5) * (44 + 3 * line)) * (0.55 + 0.45 * cell[line * M + M / 2]), c: 'lime' }], { lo: -1, hi: 1, axis: 'ink', upto: s / M });
    for (let i = 0; i < Math.floor(s); i++) px.rect(eb[0] + (i + 0.5) / M * eb[2] - 1, eb[1] + eb[3] + 2, 2, 3, 'white');
    api.keepOut([eb[0] - 2, eb[1] - 9, eb[2] + 4, eb[3] + 16]);
    if (t < A) api.mark([gx - 19, gy - 2, 14, M * z + 3], 'cyan', t); else if (t < B) api.mark([gx - 2, gy + M * z + 2, M * z + 3, 14], 'red', t); else api.mark([gx - 2, gy + line * z - 2, M * z + 3, z + 3], 'yellow', t);
  }

  return {
    both: {
      title: 'Why not X and Y together', dur: 19, ...PIX, scale: null, minW: 170, frame: both,
      cues: [[0.8, () => sfx.click()], [6.6, () => sfx.click()]],
      caption: [
        { from: 0.5, to: 6, text: 'With X on, every column has its own note. But <b>A</b> and <b>C</b> are in the same column, so they sound the same.' },
        { from: 6, to: 12.5, text: 'So why not a frequency gradient for Y too, at the same time? Because the two only add up to <b>one slanted gradient</b>. Now <b>B</b> and C sound the same.' },
        { from: 12.5, to: 19, text: 'A note is only one number, so it can only say how far <b>across</b>. How far up needs a different mark: <b>phase</b>.' },
      ],
    },
    rows: {
      title: 'Two rows, two pushes', dur: 23, ...PIX, scale: null, minW: 170, frame: twoRows,
      cues: [[1.5, () => sfx.click()], [7, () => sfx.thud()], [9, () => sfx.click()], [13.2, () => sfx.ping(1320)]],
      caption: [
        { from: 0.5, to: 6.6, text: 'Why so many pushes? Take one column with only <b>two rows</b>. One echo gives just their sum, 10. It could be 7 and 3, or 5 and 5, or 9 and 1.' },
        { from: 6.6, to: 12.8, text: 'Next TR, a push turns the top row half way round. Now it works <b>against</b> the bottom one, and the echo is 4.' },
        { from: 12.8, to: 17.5, text: 'Only 7 and 3 fit both echoes. Two unknown rows took <b>two different pushes</b>.' },
        { from: 17.5, to: 23, text: '256 unknown rows take 256 different pushes, each with an echo of its own.' },
      ],
    },
    sweep: {
      title: 'Why X needs only one', dur: 24, ...PIX, scale: null, minW: 170, frame: sweep,
      cues: [[1, () => sfx.thud()], [A, () => sfx.tone(440, 440, B - A - 0.5, 'sine', 0.05)], ...Array.from({ length: M - 1 }, (_, i) => [B + i * LOOP + 0.02, () => sfx.thud()])],
      caption: [
        { from: 0.5, to: A, text: 'The phase gradient is on <b>before</b> the echo, then off. The rows keep that one twist.' },
        { from: A, to: B, text: 'The frequency gradient stays <b>on while the echo is recorded</b>. The columns go on twisting, so every sample catches a different twist: all of them in one echo.' },
        { from: B, to: 16.5, text: 'All that time the rows had just one twist, so it is one line. Another twist takes another push: <b>another TR</b>.' },
        { from: 16.5, to: 24, text: 'Across: one gradient, one echo. Up and down: a new push for every line.' },
      ],
    },
  };
}
