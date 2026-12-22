/* X-RAY FILM: which AEC chambers are selected, and when the exposure ends. The generator averages the
   selected chambers (app.js aecCellDose) and stops when the average reaches the set level: not at the
   first to reach it, nor when all have. */
import { show } from '../../kit/picture.js';

/* What each chamber gathers per mAs, as a share of the level that ends the exposure: this app's own PA
   chest (120 kV, 180 cm, grid), metered on one chamber at a time: 4.72, 14.61 and 4.30 mAs. */
export const RATE = { L: 1 / 4.718, C: 1 / 14.611, R: 1 / 4.297 };
export const average = (sel, mas) => sel.reduce((s, k) => s + RATE[k], 0) / sel.length * mas;
export const stopMas = (sel) => 1 / average(sel, 1);
const MA = 400, ms = (mas) => mas / MA * 1000, charge = (k, T) => RATE[k] * T * MA / 1000;
export const stopMs = (sel) => ms(stopMas(sel));

// where they lie on the film: middle (fractions of it), and half their size; the patient's left on the right
const AT = { L: [0.703, 0.321], C: [0.5, 0.594], R: [0.297, 0.321] }, HW = 0.068, HH = 0.098, COL = { L: 'cyan', C: 'orange', R: 'blue' };

export function chambers(api, S) {
  const { px, sfx, span, lerp } = api, im = S.pics.tile('chest', 'pa'), ar = im.height / im.width;
  const LIN = api.ease.linear, first = ms(1 / RATE.L);
  // each run: its chambers, and the beam's time (ms) at a moment of the step
  const RUNS = [
    { sel: ['L', 'R'], t0: 0, on: 1.5, off: 4, name: 'L+R' },
    { sel: ['C'], t0: 7, on: 8, off: 12.5, name: 'C' },
    { sel: ['L', 'C'], t0: 15.5, on: 17, off: 25, name: 'L+C', wait: [19.5, 23] },         // held as L passes the level
  ];
  for (const r of RUNS) r.end = stopMs(r.sel);
  const beam = (r, t) => (r.wait ? (t < r.wait[1] ? first * span(t, r.on, r.wait[0], LIN) : lerp(first, r.end, span(t, r.wait[1], r.off, LIN))) : r.end * span(t, r.on, r.off, LIN));

  function frame(t) {
    px.fillAll('ink');
    const wide = px.W > px.H, i = t < RUNS[1].t0 ? 0 : t < RUNS[2].t0 ? 1 : 2, run = RUNS[i], T = beam(run, t), done = t >= run.off, live = t > run.on && !done;
    if (live) sfx.hold('beam', 300, 0.03, 'sawtooth'); else sfx.stop('beam');
    // the chest, and the chambers behind it: how full each selected one is, 100 % being the level
    const w = wide ? Math.min(150, Math.round(px.W * 0.42)) : Math.min(px.W - 24, 84), h = Math.round(w * ar);
    const gw = wide ? Math.min(150, px.W - w - 62) : px.W - 34, gh = wide ? 96 : 48, bx = wide ? Math.round((px.W - w - gw - 34) / 2) : Math.round((px.W - w) / 2);
    const B = [bx, 18, w, h]; show(api, im, B);
    for (const k of ['R', 'C', 'L']) {
      const on = run.sel.includes(k), [fx, fy] = AT[k], cw = Math.round(2 * HW * w), ch = Math.round(2 * HH * h), x = Math.round(B[0] + fx * w - cw / 2), y = Math.round(B[1] + fy * h - ch / 2), q = charge(k, T);
      if (on) { const f = Math.min(1, q) * (ch - 2); px.rect(x + 1, y + 1, cw - 2, ch - 2, 'ink', 0.55); px.rect(x + 1, y + ch - 1 - f, cw - 2, f, COL[k], 0.75); }
      px.frame(x, y, cw, ch, on ? COL[k] : 'mid', on ? 1 : 0.6);
      px.text(k, x + cw / 2, y - 7, on ? COL[k] : 'mid', on ? 1 : 0.7, 1, 'center');
      if (on) { px.rect(x + cw / 2 - 10, y + ch + 1, 20, 7, 'ink', 0.7); px.text(Math.round(q * 100) + '%', x + cw / 2, y + ch + 2, 'white', 1, 1, 'center'); }
    }
    // charge against time: each selected chamber, their average, and the level it must reach
    const gx = wide ? bx + w + 34 : 24, gy = wide ? 30 : B[1] + h + 14, X = (v) => gx + v / 41 * gw, Y = (q) => gy + gh - q / 1.65 * gh;
    px.line(gx, gy, gx, gy + gh, 'mid'); px.line(gx, gy + gh, gx + gw, gy + gh, 'mid'); px.text('ms', gx + gw + 1, gy + gh + 4, 'mid', 1, 1, 'right');
    px.line(gx, Y(1), gx + gw, Y(1), 'red', 1, 2); px.text('STOP', gx - 2, Y(1) - 3, 'red', 1, 1, 'right');
    RUNS.forEach((r, j) => {                                                          // where each ended
      if (j > i || (j === i && !done)) return;
      const c = j === i ? 'yellow' : 'grey'; px.line(X(0), Y(0), X(r.end), Y(1), c, j === i ? 0 : 0.5);
      px.line(X(r.end), Y(1), X(r.end), gy + gh, c, 0.8, 2); px.rect(X(r.end) - 1, Y(1) - 1, 3, 3, c);
      px.rect(X(r.end) - r.name.length * 2 - 1, gy + gh - 11, r.name.length * 4 + 1, 8, 'ink'); px.text(r.name, X(r.end), gy + gh - 10, c, 1, 1, 'center'); px.text(String(Math.round(r.end)), X(r.end), gy + gh + 4, c === 'grey' ? 'white' : c, 1, 1, 'center');
    });
    for (const k of run.sel) if (T > 0) { px.line(X(0), Y(0), X(T), Y(charge(k, T)), COL[k]); px.text(k, X(T) + 4, Y(charge(k, T)) - (k === 'R' ? 7 : 2), COL[k]); }
    if (run.sel.length > 1 && T > 0) { const a = Y(average(run.sel, T * MA / 1000)); for (const d of [-0.4, 0.4]) px.line(X(0), Y(0) + d, X(T), a + d, 'yellow'); if (i === 2) px.text('AVERAGE', X(T) + 4, a - 2, 'yellow'); }
    px.text(live ? 'BEAM ON' : done ? 'STOPPED' : 'READY', gx + 4, gy - 8, live ? 'yellow' : done ? 'red' : 'mid');
    px.text(Math.round(T) + ' ms', gx + gw, gy - 8, 'white', 1, 1, 'right');
    api.keepOut([gx - 18, gy - 9, gw + 20, gh + 20]);
    if (i === 2 && t > run.wait[0] && t < run.wait[1]) { const [fx, fy] = AT.L; api.mark([B[0] + (fx - HW) * w - 3, B[1] + (fy - HH) * h - 3, 2 * HW * w + 6, 2 * HH * h + 6], 'cyan', t); }
    if (done) api.mark([X(run.end) - 4, Y(1) - 4, 9, 9], 'yellow', t);
  }

  return {
    title: 'Choosing the chambers', dur: 33, view: 'pixel', frame,
    cues: RUNS.map((r) => [r.off, () => sfx.blip(440)]),
    caption: [
      { from: 0.4, to: 7, text: 'A PA chest is metered on the two <b>outer chambers</b>, behind the lungs. They fill almost together, and the exposure is short.' },
      { from: 7, to: 15.5, text: 'The <b>centre chamber</b> lies behind the spine and heart, where few photons arrive. On its own it takes three times as long, and the lungs get three times the exposure.' },
      { from: 15.5, to: 19.5, text: 'Now one of each. Does the exposure stop when the first is full, or wait for both?' },
      { from: 19.5, to: 25, text: 'Neither. The lung’s chamber is full, and the beam stays <b>on</b>: the generator goes by the <b>average</b> of the chambers selected.' },
      { from: 25, to: 33, text: 'The average reaches the level and the beam stops: one chamber is well past it, the other only half full. The time falls <b>between</b> the two.' },
    ],
  };
}
