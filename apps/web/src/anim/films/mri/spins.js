/* MRI FILM, chapters 2 and 3: protons, then relaxation and contrast. All small things, so all on the
   8-bit layer: water and its hydrogen; spins every which way, then lining up in B0 with the tiny
   excess that is the signal; precession at the Larmor frequency; resonance (the pulse at the wrong
   frequency does nothing, at the right one tips M over); the signal in the coil. Then T1 recovery
   and T2 decay of fat, white matter and fluid (their curves at 3 T, core/mrTissue.js); the spin
   echo; TR and TE; and weighting, worked live on a slice of the brain (its tissue codes, each at
   its own T1 and T2, signal.js) as TR and TE move. */
import { backdrop, arrow, view3, plot, sequence, sinc, ellipse, key } from './draw.js';
import { codeSignals, render, relax, recovery, decay } from './signal.js';
import { greyCanvas, quantile } from './hires.js';
import { GAMMA_MHZ } from '../../../core/mrTissue.js';

const PIX = { view: 'pixel' };
const TIS = [['FAT', 'fatpure', 'yellow'], ['WHITE (BRAIN)', 'wm', 'pink'], ['FLUID', 'csf', 'cyan']];

export function protons(api, S) {
  const { px, span, ease, lerp, rng, sfx } = api;
  // a seeded set of directions (unit vectors) for n spins
  const dirs = (n, seed) => Array.from({ length: n }, (_, i) => { const r = rng(seed + i * 7); const z = r() * 2 - 1, a = r() * 2 * Math.PI, s = Math.sqrt(1 - z * z); return [s * Math.cos(a), z, s * Math.sin(a)]; });
  const norm = (v) => { const l = Math.hypot(...v) || 1; return v.map((q) => q / l); };
  const B0 = (P, x, y0, y1, a = 1) => { arrow(px, x, y0, x, y1, 'cyan', a, 4); px.text('B0', x + 4, y1, 'cyan', a); };
  const size = () => Math.min(px.W, px.H);

  // ---------------------------------------------------------------- water
  function water(t) {
    backdrop(px);
    const W = px.W, H = px.H, z = (span(t, 5, 8)), cx = W / 2, cy = H * 0.42;
    // molecules drifting (fading as the zoom comes in)
    for (let i = 0; i < 26; i++) {
      const r = rng(300 + i), x = ((r() * W + t * (r() - 0.5) * 8) % W + W) % W, y = 14 + r() * (H - 70), a0 = r() * 6.28 + t * (r() - 0.5);
      const d = Math.hypot(x - cx, y - cy), a = (1 - z) * (d < 20 ? 0 : 1);
      if (a < 0.02) continue;
      px.circle(x, y, 4, 'red', a, true);
      for (const s of [-0.91, 0.91]) px.circle(x + 6 * Math.cos(a0 + s), y + 6 * Math.sin(a0 + s), 2, 'white', a, true);
    }
    // the one in the middle, growing, then its hydrogen nucleus
    const k = 1 + z * 2.2, a1 = 1 - span(t, 8.5, 10);
    if (a1 > 0) {
      px.circle(cx, cy, 4 * k, 'red', a1, true); px.text('O', cx - 1, cy - 2, 'white', a1);
      for (const s of [-0.91, 0.91]) { const hx = cx + 6 * k * Math.cos(-1.57 + s), hy = cy + 6 * k * Math.sin(-1.57 + s); px.circle(hx, hy, 2 * k, 'white', a1, true); }
      if (t > 2 && t < 5) api.mark([cx - 12, cy - 14, 24, 22], 'yellow', t);
    }
    // the proton: a spinning ball, and the magnet it makes
    const a2 = span(t, 8.5, 10);
    if (a2 > 0) {
      const R = size() * 0.11, ph = t * 4;
      px.circle(cx, cy, R, 'pink', a2, true); px.circle(cx, cy, R, 'peach', a2);
      for (let i = 0; i < 6; i++) { const u = ph + i * 1.047; if (Math.sin(u) > 0) px.rect(cx + R * Math.cos(u) - 1, cy + R * 0.25 * Math.sin(u) - 1, 2, 2, 'white', a2); }
      ellipse(px, cx, cy, R * 1.25, R * 0.32, 'white', a2 * 0.6);
      const sp = span(t, 10.5, 12);
      arrow(px, cx, cy + R * 1.9, cx, cy - R * 1.9, 'yellow', sp, 4);
      px.text('N', cx + 4, cy - R * 1.9, 'yellow', sp); px.text('S', cx + 4, cy + R * 1.6, 'yellow', sp);
      api.mark([cx - R - 4, cy - R * 2 - 4, 2 * R + 8, R * 4 + 8], 'yellow', t);
    }
  }
  // ---------------------------------------------------------------- lining up
  const N = 48, D0 = dirs(N, 900);
  function lineUp(t) {
    backdrop(px);
    const W = px.W, H = px.H, cols = 8, s = Math.min(W / (cols + 3), (H - 70) / 7), P = view3(W / 2 + s * 0.6, H * 0.38, s, 0.5, 0.3);
    const on = span(t, 4, 9), net = span(t, 11, 14);
    if (t > 3.6) B0(P, Math.max(10, W / 2 - s * 5.6), H * 0.62, H * 0.14, span(t, 3.6, 4.4));
    for (let i = 0; i < N; i++) {
      const r = rng(1500 + i), up = i % 2 === 0 || i === 47;          // one more up than down (the real excess: a few per million)
      let d = D0[i];
      // tumbling while there is no field; in the field, settling into a cone round it, up or down
      const tw = t * (0.4 + r() * 0.5);
      d = norm([d[0] * Math.cos(tw) - d[2] * Math.sin(tw), d[1], d[0] * Math.sin(tw) + d[2] * Math.cos(tw)]);
      const ang = r() * 6.28 + t * 2.2, cone = [0.55 * Math.cos(ang), up ? 0.84 : -0.84, 0.55 * Math.sin(ang)];
      d = norm(d.map((q, k) => lerp(q, cone[k], ease.inOut(on))));
      const gx = (i % cols) - (cols - 1) / 2, gz = Math.floor(i / cols) - 2.5;
      const o = [gx * 1.1, -0.2, gz * 1.1];
      P.arrow(px, o, d.map((q) => q * 0.8), up && on > 0.5 ? 'orange' : !up && on > 0.5 ? 'blue' : 'peach', 1 - net * 0.6, 2);
    }
    if (on > 0.5) key(px, 6, H - 76, [['WITH', 'orange'], ['AGAINST', 'blue']], span(t, 6, 7));
    if (t > 7.5 && t < 11) {
      const a = span(t, 7.5, 8.5);
      px.text('PER MILLION AT 3 T:', W / 2, 12, 'grey', a, 1, 'center');
      px.text('500 005 WITH  499 995 AGAINST', W / 2, 20, 'white', a, 1, 'center');
    }
    if (net > 0) { P.arrow(px, [0, -1.6, 0], [0, 3.2 * ease.inOut(net), 0], 'yellow', net, 5); const [x, y] = P(0, -1.6 + 3.2 * ease.inOut(net), 0); px.text('M', x + 4, y, 'yellow', net); api.mark([x - 8, y - 4, 16, 60 * ease.inOut(net)], 'yellow', t); }
  }
  // ---------------------------------------------------------------- precession
  function precess(t) {
    backdrop(px);
    const W = px.W, H = px.H, s = size() * 0.28, P = view3(W / 2, H * 0.46, s, 0.4, 0.42);
    const B = t < 9 ? 3 : 1.5, w = (t < 9 ? 2.4 : 1.2), ph = t * w, tilt = 0.5;
    B0(P, W / 2 - s * 1.6, H * 0.7, H * 0.12);
    P.ring(px, [0, 0, 0], Math.cos(tilt), Math.sin(tilt), 'dkgrey', 1, 2);
    // the trail
    for (let k = 1; k < 18; k++) { const u = ph - k * 0.12, [x, y] = P(Math.sin(tilt) * Math.cos(u), Math.cos(tilt), Math.sin(tilt) * Math.sin(u)); px.rect(x, y, 1, 1, 'orange', 1 - k / 18); }
    P.arrow(px, [0, 0, 0], [Math.sin(tilt) * Math.cos(ph), Math.cos(tilt), Math.sin(tilt) * Math.sin(ph)], 'orange', 1, 4);
    const f = (GAMMA_MHZ * B).toFixed(1);
    if (t > 3.5) {
      const a = span(t, 3.5, 4.5);
      px.text(`${GAMMA_MHZ} MHz/T x ${B} T`, W / 2, H * 0.78 - 30, 'grey', a, 1, 'center');
      px.text(`= ${f} MHz`, W / 2, H * 0.78 - 21, 'yellow', a, 1, 'center');
      api.mark([W / 2 - 40, H * 0.78 - 33, 80, 20], 'yellow', t);
    }
  }
  // ---------------------------------------------------------------- resonance
  function resonance(t) {
    backdrop(px);
    const W = px.W, H = px.H, s = size() * 0.27, P = view3(W / 2, H * 0.44, s, 0.45, 0.4);
    B0(P, W / 2 - s * 1.7, H * 0.72, H * 0.1);
    P.ring(px, [0, 0, 0], 0, 1, 'dkgrey', 1, 2);
    const wrong = t < 5.2, w = 3, ph = t * w;
    // the pulse's field, B1, turning in the plane: at the wrong rate (it slips round M) or the right
    const rate = wrong ? w * 1.9 : w, b1 = rate * t, on = wrong ? span(t, 1, 1.5) * (1 - span(t, 4.6, 5.2)) : span(t, 5.8, 6.2) * (1 - span(t, 11.2, 11.6));
    if (on > 0) { P.arrow(px, [0, 0, 0], [0.7 * Math.cos(b1), 0, 0.7 * Math.sin(b1)], wrong ? 'red' : 'lime', on, 3); const [bx, by] = P(0.8 * Math.cos(b1), 0, 0.8 * Math.sin(b1)); px.text('B1', bx + 2, by, wrong ? 'red' : 'lime', on); }
    // M: a wobble only at the wrong rate; at the right one, down in a spiral to the plane (90°)
    let th = wrong ? 0.12 * on * Math.abs(Math.sin((rate - w) * t * 0.5)) : (Math.PI / 2) * (span(t, 6, 11));
    for (let k = 0; k < 120 && !wrong; k++) {
      const tk = t - k * 0.04; if (tk < 6) break;
      const a = (Math.PI / 2) * (span(tk, 6, 11)), u = tk * w, [x, y] = P(Math.sin(a) * Math.cos(u), Math.cos(a), Math.sin(a) * Math.sin(u));
      px.rect(x, y, 1, 1, 'yellow', 0.6 * (1 - k / 120));
    }
    P.arrow(px, [0, 0, 0], [Math.sin(th) * Math.cos(ph), Math.cos(th), Math.sin(th) * Math.sin(ph)], 'yellow', 1, 5);
    const lab = wrong ? '100 MHz' : '127.7 MHz';
    if (on > 0) px.text(lab, W / 2, H * 0.78 - 18, wrong ? 'red' : 'lime', on, 1, 'center');
    if (t > 11.2) { px.text('90°', W / 2 + s * 0.9, H * 0.44 - 8, 'yellow', span(t, 11.2, 12)); }
  }
  // ---------------------------------------------------------------- the signal
  /* M as a bar magnet turning in the plane, its field's loops turning with it; a loop of wire standing
     beside it, facing it. The field through the loop goes as cos(wt), so the voltage goes as sin(wt):
     the charges in the wire are pushed one way, then the other, and the trace is drawn as they go. */
  const W0 = 2.4, FADE = 14, envOf = (t) => (t < FADE ? 1 : Math.exp(-(t - FADE) / 2.6)), volt = (t) => (t < 1 ? 0 : envOf(t) * Math.sin(t * W0) * span(t, 1, 1.8));
  function signal(t) {
    backdrop(px);
    const W = px.W, H = px.H, wide = W > H, s = wide ? Math.min(W * 0.115, H * 0.19) : W * 0.17, cy = wide ? H * 0.31 : H * 0.24, P = view3(W / 2 - s * 1.35, cy, s, 0.28, 0.55);
    const env = envOf(t), ph = t * W0, cx3 = 2.75, R = 1.0, cur = volt(t), up = Math.sqrt(Math.max(0, 1 - env * env));
    P.ring(px, [0, 0, 0], 0, 1.05, 'dkgrey', 1, 2);
    // the magnet's field: loops from its north pole round to its south, in the plane it turns in, dots running along them
    const f = env * span(t, 0.6, 1.8);
    for (const side of [-1, 1]) for (const r0 of [0.95, 1.5, 2.2, 3.1]) {
      let last = null;
      const at = (u) => { const r = r0 * Math.sin(u) ** 2, a = ph + side * u; return P(r * Math.cos(a), 0, r * Math.sin(a)); };
      for (let k = 0; k <= 40; k++) { const q = at(0.06 + (Math.PI - 0.12) * k / 40); if (last) px.line(last[0], last[1], q[0], q[1], 'cyan', f * (0.62 - r0 * 0.12), 0, 0.7); last = q; }
      for (let k = 0; k < 3; k++) { const q = at(0.3 + 2.5 * ((t * 0.35 + k / 3 + r0) % 1)); px.circle(q[0], q[1], 0.6, 'white', f * 0.8, true); }
    }
    // the magnetisation
    const d = [env * Math.cos(ph), up * 0.95, env * Math.sin(ph)];
    const p0 = P(-d[0] * 0.55, -d[1] * 0.55, -d[2] * 0.55), pm = P(0, 0, 0), p1 = P(d[0] * 0.8, d[1] * 0.8, d[2] * 0.8);
    px.line(p0[0], p0[1], pm[0], pm[1], 'blue', 1, 0, 3.4); px.line(pm[0], pm[1], pm[0] + (p1[0] - pm[0]) * 0.72, pm[1] + (p1[1] - pm[1]) * 0.72, 'red', 1, 0, 3.4); arrow(px, pm[0], pm[1], p1[0], p1[1], 'yellow', 1, 5);
    px.text('M', p1[0] + 5 * Math.sign(p1[0] - pm[0] || 1), p1[1] - 6, 'yellow', 1, 1, 'center');
    // the wire: a loop across the field's path, its two ends down to the meter
    const loop = (a) => P(cx3, R * Math.sin(a), R * Math.cos(a)), glowW = Math.abs(cur), N0 = 72, gap = 0.16;
    const col = `rgb(${Math.round(lerp(150, 255, glowW))},${Math.round(lerp(105, 215, glowW))},${Math.round(lerp(40, 90, glowW))})`, A = (k) => -Math.PI / 2 + gap + (2 * Math.PI - 2 * gap) * k;
    for (let k = 0; k < N0; k++) { const q = loop(A(k / N0)), r = loop(A((k + 1) / N0)); px.line(q[0], q[1], r[0], r[1], col, 1, 0, 3); }
    // the flux through it: arrows along its axis, as long and as sure as cos(wt)
    const flux = env * Math.cos(ph) * span(t, 4, 5);
    for (const [y, z] of [[0, 0], [0.45, 0], [-0.45, 0], [0, 0.5], [0, -0.5]]) if (Math.abs(flux) > 0.06) { const q = P(cx3 - flux * 0.45, y, z), r = P(cx3 + flux * 0.45, y, z); arrow(px, q[0], q[1], r[0], r[1], 'cyan', 0.35 + 0.6 * Math.abs(flux), 2.5); }
    // the charges in the wire, pushed to and fro (their place is the current's sum so far), and arrows for the way they go
    const shift = -env * Math.cos(ph) * 0.075 * span(t, 1, 1.8);
    for (let k = 0; k < 18; k++) { const u = ((k + 0.5) / 18 + shift + 1) % 1, q = loop(A(u)); px.circle(q[0], q[1], 1.1, 'white', 1, true); px.circle(q[0], q[1], 0.7, 'blue', 1, true); }
    if (glowW > 0.12) for (const u of [0.18, 0.5, 0.82]) { const q = P(cx3, 1.28 * R * Math.sin(A(u)), 1.28 * R * Math.cos(A(u))), r = P(cx3, 1.28 * R * Math.sin(A(u) + 0.5 * cur), 1.28 * R * Math.cos(A(u) + 0.5 * cur)); arrow(px, q[0], q[1], r[0], r[1], 'yellow', glowW, 3); }
    // the trace, with the leads into it
    const bw = Math.min(W - 40, 250), box = [(W - bw) / 2, wide ? H * 0.63 : H * 0.5, bw, wide ? 34 : 40], e0 = loop(A(0)), e1 = loop(A(1)), jx = Math.max(e0[0], e1[0]);
    const pr = plot(px, box, [{ f: volt, c: 'lime' }, { f: (x) => (x > FADE ? envOf(x) : null), c: 'mid' }], { xmax: 21, lo: -1.1, hi: 1.1, upto: t, zero: true });
    for (const q of [e0, e1]) { px.line(q[0], q[1], q[0], box[1] - 9, col, 1, 0, 1.6); }
    px.rect(Math.min(e0[0], e1[0]) - 4, box[1] - 10, Math.abs(e0[0] - e1[0]) + 9, 6, 'dkgrey'); px.frame(Math.min(e0[0], e1[0]) - 4, box[1] - 10, Math.abs(e0[0] - e1[0]) + 9, 6, 'mid');
    if (t < 21) { const x = pr.X(Math.min(21, t)), y = pr.Y(volt(t)); px.glow(x, y, 4, 'lime', 0.8); px.circle(x, y, 1.2, 'white', 1, true); px.line(jx, box[1] - 4, x, y, 'lime', 0.25, 1.5, 0.6); }
    px.text('CURRENT IN THE LOOP', box[0], box[1] - 8, 'lime', span(t, 1, 2));
    const lp = [P(cx3, 0, 0)[0] - s * 0.75, cy - s * 1.45, s * 1.5, s * 2.75], mg = [pm[0] - s * 1.15, pm[1] - s * 0.95, s * 2.3, s * 1.9];
    api.keepOut(box); api.keepOut(lp); api.keepOut([pm[0] - s * 1.6, pm[1] - s * 1.25, s * 3.2, s * 2.5]);
    if (t < 5) api.mark(mg, 'yellow', t); else if (t < 11) api.mark(lp, 'gold', t); else api.mark(box, 'lime', t);
  }

  const steps = [
    {
      title: 'Hydrogen', dur: 13, ...PIX, fadeIn: 0.6, scale: '1 nm',
      frame: water,
      caption: [
        { from: 0.6, to: 5, text: 'The body is mostly <b>water</b>, and every water molecule carries two hydrogen atoms.' },
        { from: 5, to: 10, text: 'The heart of a hydrogen atom is a single <b>proton</b>.' },
        { from: 10, to: 13, text: 'It spins, and a spinning charge is a tiny <b>magnet</b>.' },
      ],
    },
    {
      title: 'Lining up', dur: 15, ...PIX, scale: '1 µm',
      frame: lineUp,
      cues: [[4, () => sfx.power()]],
      caption: [
        { from: 0.5, to: 4, text: 'With no field, the little magnets point every which way. Together, they add up to nothing.' },
        { from: 4, to: 7.5, text: 'In B0 they line up: some <b>with</b> the field, some <b>against</b> it, while wobbling round it.' },
        { from: 7.5, to: 11, text: 'Very nearly half and half. At 3 T only about 10 in a million more go with the field.' },
        { from: 11, to: 15, text: 'Those few add up to the <b>net magnetisation, M</b>: all that MRI can see.' },
      ],
    },
    {
      title: 'Precession', dur: 14, ...PIX, scale: '1 µm',
      frame: precess,
      caption: [
        { from: 0.5, to: 3.5, text: 'Each one wobbles round the field like a spinning top: <b>precession</b>.' },
        { from: 3.5, to: 9, text: 'How fast is set by the field: the <b>Larmor frequency</b>. 128 million turns a second at 3 T, a radio frequency.' },
        { from: 9, to: 14, text: 'Half the field, half the frequency: 64 MHz at 1.5 T.' },
      ],
    },
    {
      title: 'Resonance', dur: 15, ...PIX, scale: '1 µm',
      frame: resonance,
      cues: [[1, () => sfx.tone(700, 700, 3.4, 'sine', 0.06)], [5.8, () => sfx.tone(520, 520, 5.2, 'sine', 0.08)]],
      caption: [
        { from: 0.6, to: 5.2, text: 'A radio pulse at the wrong frequency drifts past M and leaves it be.' },
        { from: 5.2, to: 11.2, text: 'At exactly the Larmor frequency it keeps in step, and tips M over: <b>resonance</b>.' },
        { from: 11.2, to: 15, text: 'A <b>90° pulse</b> lays M flat. Still precessing, it now sweeps round sideways.' },
      ],
    },
    {
      title: 'The signal', dur: 21, ...PIX, scale: null, minW: 170,
      frame: signal, cues: [[1, () => sfx.tone(440, 440, 12, 'sine', 0.05)]],
      caption: [
        { from: 0.5, to: 5, text: 'Tipped over, <b>M</b> is a magnet turning on its side. Its magnetic field sweeps round with it.' },
        { from: 5, to: 11, text: 'Beside it, a loop of wire. The field through the loop keeps <b>changing</b>, and that pushes the charges in the wire: one way, then the other.' },
        { from: 11, to: 15, text: 'A moving magnet has made an electric <b>current</b>. This alternating current is the MRI signal.' },
        { from: 15, to: 21, text: 'It fades within a fraction of a second, as M grows back along the field: the protons <b>relax</b>.' },
      ],
    },
  ];
  return { title: 'Protons', steps };
}

export function relaxation(api, S) {
  const { px, span, ease, lerp, rng } = api, H = S.H, P = S.P;
  const R = Object.fromEntries(TIS.map(([, n]) => [n, relax(n)]));
  const plotBox = (y0) => { const W = px.W, w = Math.min(W - 44, 230); return [Math.round((W - w) / 2) - 8, y0, w, 52]; };
  // three magnetisation arrows, one a tissue, side by side (dir(name) -> [x, y, z])
  function trio(t, y, dir, a = 1) {
    const W = px.W, s = Math.min(26, W / 9);
    TIS.forEach(([lab, n, c], i) => {
      const cx = W / 2 + (i - 1) * Math.min(W / 3.2, 70), Pv = view3(cx, y, s, 0.5, 0.35);
      Pv.ring(px, [0, 0, 0], 0, 1, 'dkgrey', a * 0.7, 3);
      Pv.arrow(px, [0, 0, 0], dir(n), c, a, 3);
      px.text(lab, cx, y + s * 0.8 + 6, c, a, 1, 'center');
    });
  }
  // ---------------------------------------------------------------- T1
  function t1(t) {
    backdrop(px);
    const ms = Math.max(0, t - 2) * 450, W = px.W, Hh = px.H;
    trio(t, Hh * 0.27, (n) => { const m = t < 2 ? 0 : recovery(R[n].t1, ms); return [Math.sqrt(Math.max(0, 1 - m * m)) * 0.9, m * 0.9, 0]; });
    const box = plotBox(Hh * 0.47);
    const pl = plot(px, box, TIS.map(([lab, n, c]) => ({ f: (x) => recovery(R[n].t1, x), c, label: lab })), { xmax: 5000, lo: 0, hi: 1, upto: ms, cursor: ms });
    px.text(`${Math.round(ms)} ms`, box[0] + box[2] / 2, box[1] + box[3] + 4, 'white', 1, 1, 'center');
    px.text('Mz', box[0] - 12, box[1], 'grey'); px.text('5 s', box[0] + box[2] - 8, box[1] + box[3] + 3, 'grey');
    api.keepOut([box[0] - 14, box[1] - 2, box[2] + 40, box[3] + 10]);
    if (t > 8) { const x = pl.X(R.fatpure.t1), y = pl.Y(1 - Math.exp(-1)); api.mark([x - 3, y - 3, 6, 6], 'yellow', t); px.text('T1', x + 4, y + 2, 'yellow'); }
  }
  // ---------------------------------------------------------------- T2
  const NS = 14, CAU = Array.from({ length: NS }, (_, i) => Math.tan(Math.PI * ((i + 0.5) / NS - 0.5)));
  function t2(t) {
    backdrop(px);
    const ms = Math.max(0, t - 1.5) * 45, W = px.W, Hh = px.H, s = Math.min(24, W / 10);
    TIS.forEach(([lab, n, c], i) => {
      const cx = W / 2 + (i - 1) * Math.min(W / 3.2, 70), cy = Hh * 0.28;
      ellipse(px, cx, cy, s, s * 0.5, 'dkgrey', 1, 3);
      // each spin a phase spread round the circle: Lorentzian offsets give the exponential decay
      let sx = 0, sy = 0;
      for (const q of CAU) { const ph = Math.max(-40, Math.min(40, q * ms / R[n].t2)); const x = Math.cos(ph), y = Math.sin(ph); sx += x; sy += y; px.line(cx, cy, cx + x * s * 0.9, cy + y * s * 0.45, c, 0.35); }
      arrow(px, cx, cy, cx + sx / NS * s, cy + sy / NS * s * 0.5, 'white', 1, 3);
      px.text(lab, cx, cy + s * 0.5 + 6, c, 1, 1, 'center');
    });
    const box = plotBox(Hh * 0.47);
    plot(px, box, TIS.map(([lab, n, c]) => ({ f: (x) => decay(R[n].t2, x), c, label: lab })), { xmax: 400, lo: 0, hi: 1, upto: ms, cursor: ms });
    px.text(`${Math.round(ms)} ms`, box[0] + box[2] / 2, box[1] + box[3] + 4, 'white', 1, 1, 'center');
    px.text('Mxy', box[0] - 14, box[1], 'grey'); px.text('400 ms', box[0] + box[2] - 16, box[1] + box[3] + 3, 'grey');
    api.keepOut([box[0] - 16, box[1] - 2, box[2] + 42, box[3] + 10]);
  }
  // ---------------------------------------------------------------- the spin echo
  const TE = 8;                                  // shown in seconds of the step: the 180 at TE/2
  function echoScene(t) {
    backdrop(px);
    const W = px.W, Hh = px.H, cx = W / 2, cy = Hh * 0.27, s = Math.min(34, W / 5), t0 = 1.5, tt = Math.max(0, t - t0);
    ellipse(px, cx, cy, s, s * 0.5, 'dkgrey', 1, 3);
    // spins at slightly different speeds (an uneven field); flipped at TE/2, so the fast ones are behind
    let sx = 0, sy = 0;
    const flip = tt > TE / 2;
    CAU.forEach((q, i) => {
      const w = Math.max(-3, Math.min(3, q * 0.35));
      const ph = flip ? w * (TE / 2) * -1 + w * (tt - TE / 2) : w * tt;
      const x = Math.cos(ph), y = Math.sin(ph); sx += x; sy += y;
      const c = w > 0.2 ? 'orange' : w < -0.2 ? 'blue' : 'white';
      arrow(px, cx, cy, cx + x * s, cy + y * s * 0.5, c, 0.9, 2);
    });
    if (Math.abs(tt - TE / 2) < 0.35) { px.text('180°', cx + s + 4, cy - 4, 'red'); px.glow(cx, cy, s * 0.6, 'red', 0.5, 3); }
    const box = plotBox(Hh * 0.47), T2s = 0.9, T2 = 14;
    const sig = (x) => { const u = x - t0; return u < 0 ? 0 : Math.exp(-u / T2) * Math.exp(-Math.abs(u < TE / 2 ? u : u - TE) / T2s); };
    plot(px, box, [{ f: sig, c: 'lime' }, { f: (x) => (x > t0 ? Math.exp(-(x - t0) / T2) : null), c: 'dkgrey' }], { xmax: t0 + TE * 1.5, lo: 0, hi: 1, upto: t, cursor: Math.min(t, t0 + TE * 1.5) });
    const X = (u) => box[0] + ((t0 + u) / (t0 + TE * 1.5)) * (box[2] - 1);
    px.text('90°', X(0) - 4, box[1] - 7, 'yellow'); if (tt > TE / 2) px.text('180°', X(TE / 2) - 6, box[1] - 7, 'red');
    if (tt > TE) { px.text('ECHO', X(TE) - 7, box[1] - 7, 'lime'); px.line(X(0), box[1] + box[3] + 4, X(TE), box[1] + box[3] + 4, 'white'); px.text('TE', (X(0) + X(TE)) / 2 - 3, box[1] + box[3] + 6, 'white'); api.mark([X(TE) - 5, box[1] - 2, 10, box[3]], 'lime', t); }
    api.keepOut([box[0] - 4, box[1] - 9, box[2] + 8, box[3] + 20]);
  }
  // ---------------------------------------------------------------- TR and TE
  function timing(t) {
    backdrop(px);
    const W = px.W, Hh = px.H, w = Math.min(W - 40, 260), box = [(W - w) / 2 + 8, Hh * 0.2, w, 60], T = 2.4;
    const rf = (x) => sinc(x, 0.15, 0.04) + 0.75 * sinc(x, 0.45, 0.03) + sinc(x, 1.35, 0.04) + 0.75 * sinc(x, 1.65, 0.03);
    const sg = (x) => Math.exp(-(((x - 0.75) / 0.04) ** 2)) * Math.cos((x - 0.75) * 90) + Math.exp(-(((x - 1.95) / 0.04) ** 2)) * Math.cos((x - 1.95) * 90);
    sequence(px, box, [{ label: 'RF', f: rf, c: 'yellow' }, { label: 'ECHO', f: sg, c: 'lime' }], { T, upto: Math.min(T, (t / 3) * T) });
    const X = (x) => box[0] + x / T * box[2];
    const a1 = span(t, 2, 3), a2 = span(t, 5, 6);
    if (a1) { const y = box[1] + box[3] + 6; px.line(X(0.15), y, X(0.75), y, 'lime', a1); px.text('TE', (X(0.15) + X(0.75)) / 2 - 3, y + 3, 'lime', a1); api.mark([X(0.15) - 2, y - 3, X(0.75) - X(0.15) + 4, 12], 'lime', t); }
    if (a2) { const y = box[1] - 6; px.line(X(0.15), y, X(1.35), y, 'orange', a2); px.text('TR', (X(0.15) + X(1.35)) / 2 - 3, y - 7, 'orange', a2); if (t > 5) api.mark([X(0.15) - 2, y - 9, X(1.35) - X(0.15) + 4, 12], 'orange', t); }
    api.keepOut([box[0] - 26, box[1] - 18, box[2] + 30, box[3] + 30]);
  }
  // ---------------------------------------------------------------- weighting, live
  const STOPS = [{ tr: 500, te: 12, lab: 'T1' }, { tr: 4000, te: 12, lab: 'PD' }, { tr: 4000, te: 100, lab: 'T2' }];
  const live = { cv: null, key: '' }, sig = new Float32Array(256 * 256);
  function liveImage(tr, te, ti = 0) {
    const k = `${Math.round(tr)}|${Math.round(te)}|${Math.round(ti)}`;
    if (k !== live.key) {
      render(P.labels, codeSignals(P.codes, { tr, te, ti }), sig);
      live.cv = greyCanvas(sig, 256, 256, { lo: 0, hi: quantile(sig, 0.997) * 1.02, cv: live.cv });
      live.key = k;
    }
    return live.cv;
  }
  S.liveImage = liveImage;
  function weighting(t) {
    const W = px.W, Hh = px.H, wide = W > Hh * 1.2;
    // where the settings are: held at each stop, gliding between
    const seg = [[0, 0, 5], [0, 1, 8], [1, 1, 12], [1, 2, 15], [2, 2, 99]];
    let tr = 500, te = 12, lab = 'T1';
    let prev = 0;
    for (const [a, b, end] of seg) { if (t < end) { const k = a === b ? 1 : (span(t, prev, end)); tr = lerp(STOPS[a].tr, STOPS[b].tr, k); te = lerp(STOPS[a].te, STOPS[b].te, k); lab = k > 0.5 ? STOPS[b].lab : STOPS[a].lab; break; } prev = end; }
    const isz = wide ? Math.min(Hh - 70, W * 0.5) : Math.min(W - 16, Hh - 120), ib = wide ? [W / 2 - isz - 6, 10, isz, isz] : [(W - isz) / 2, 8, isz, isz];
    const cb = wide ? [W / 2 + 22, 22, Math.min(110, W / 2 - 40), 70] : [(W - 100) / 2 + 10, ib[1] + isz + 14, 100, 46];
    backdrop(px, [ib]);
    H.image('weight', liveImage(tr, te), ib);
    // the chart: TR across, TE up; the three corners
    const X = (v) => cb[0] + (v / 5000) * cb[2], Y = (v) => cb[1] + cb[3] - (v / 150) * cb[3];
    px.frame(cb[0], cb[1], cb[2], cb[3], 'dkgrey');
    px.text('TR', cb[0] + cb[2] - 8, cb[1] + cb[3] + 3, 'grey'); px.text('TE', cb[0] - 10, cb[1], 'grey');
    for (const st of STOPS) px.text(st.lab, X(st.tr) + 3, Y(st.te) - 6, st.lab === lab ? 'yellow' : 'mid');
    px.rect(X(tr) - 1, Y(te) - 1, 3, 3, 'yellow');
    px.text(`TR ${Math.round(tr)}  TE ${Math.round(te)}`, cb[0] + cb[2] / 2, cb[1] + cb[3] + 11, 'white', 1, 1, 'center');
    api.keepOut([cb[0] - 12, cb[1] - 8, cb[2] + 24, cb[3] + 22]);
    api.mark(ib, lab === 'T1' ? 'yellow' : lab === 'PD' ? 'peach' : 'cyan', t);
  }

  const steps = [
    {
      title: 'T1: growing back', dur: 14, ...PIX, scale: '1 µm', frame: t1,
      caption: [
        { from: 0.5, to: 2, text: 'Just after a 90° pulse, M lies flat.' },
        { from: 2, to: 8, text: 'Then it grows back along the field, each tissue at its own pace.' },
        { from: 8, to: 14, text: 'The time it takes is <b>T1</b>. Fat recovers quickly; free water, like the fluid round the brain, slowly.' },
      ],
    },
    {
      title: 'T2: fading', dur: 13, ...PIX, scale: '1 µm', frame: t2,
      caption: [
        { from: 0.5, to: 6.5, text: 'Meanwhile, side by side, the spins drift out of step with one another. Their sum, the signal, fades.' },
        { from: 6.5, to: 13, text: 'That fading is <b>T2</b>. Fluid keeps in step longest: its T2 is long.' },
      ],
    },
    {
      title: 'The spin echo', dur: 16, ...PIX, scale: '1 µm', frame: echoScene,
      cues: [[1.5, () => api.sfx.blip(660)], [5.5, () => api.sfx.blip(990)], [9.5, () => api.sfx.ping(1320)]],
      caption: [
        { from: 0.5, to: 5.5, text: 'Small unevenness in the field makes them drift apart much faster (<b>T2*</b>): some spins run ahead, some lag.' },
        { from: 5.5, to: 9.5, text: 'A <b>180° pulse</b> flips them over. Now the fast ones are behind, and catching up.' },
        { from: 9.5, to: 16, text: 'They come back together: an <b>echo</b>, at the echo time, <b>TE</b>. Only the true T2 loss remains.' },
      ],
    },
    {
      title: 'TR and TE', dur: 10, ...PIX, scale: '1 s', frame: timing,
      caption: [
        { from: 0.5, to: 5, corner: true, text: 'The <b>echo time, TE</b>: from the pulse to the echo that is recorded.' },
        { from: 5, to: 10, corner: true, text: 'The <b>repetition time, TR</b>: from one 90° pulse to the next. The two set the contrast.' },
      ],
    },
    {
      title: 'T1, PD and T2 weighting', minW: 145, dur: 19, ...PIX, scale: '10 cm', frame: weighting,
      caption: [
        { from: 0.5, to: 5, text: 'Short TR, short TE: <b>T1-weighted</b>. Tissue with a short T1 has grown back, so fat is bright and fluid dark.' },
        { from: 5, to: 12, text: 'Long TR, short TE: <b>proton density</b>. Everything has grown back; what is left is how much hydrogen each holds.' },
        { from: 12, to: 19, text: 'Long TR, long TE: <b>T2-weighted</b>. Fluid is bright. Most disease holds extra water, so it shows up.' },
      ],
    },
  ];
  return { title: 'Relaxation and contrast', steps };
}
