/* MRI FILM, chapter 4: locating the signal. Every proton sings the same note, so the coil hears one
   signal for the whole head; the gradients make each place sing its own. Slice selection on the head
   made of its own slices (the z gradient's slope of frequency, a pulse of one narrow band lighting
   one slice, the band moving and widening); any plane (the three planes and an oblique one, the
   patient unmoved); frequency encoding (columns precessing at their own rates, the chord the coil
   hears, the Fourier transform splitting it into the picture's column sums); phase encoding (rows
   twisted by a brief gradient, a different twist every TR: each a stripe pattern laid over the
   picture); between them, why.js: why Y cannot be a second frequency, and why it takes a TR a line. */
import * as THREE from 'three';
import { backdrop, arrow, plot } from './draw.js';
import { codeSignals, render, wave } from './signal.js';
import { greyCanvas, layout } from './hires.js';
import { encodeSteps } from './timeline.js';
import { whySteps } from './why.js';

const PIX = { view: 'pixel' };
const N = 256;

export function encoding(api, S) {
  const { px, span, lerp, sfx } = api, H = S.H, P = S.P, HD = S.head;
  // the brain, T2-weighted, worked from its tissue codes (noise free: the arithmetic shows plainly)
  const T2 = render(P.labels, codeSignals(P.codes, { tr: 4000, te: 90 }));
  { let hi = 0; for (const v of T2) if (v > hi) hi = v; for (let i = 0; i < T2.length; i++) T2[i] = Math.min(1, T2[i] / (hi * 0.8)); }
  S.T2 = T2;
  const T2cv = greyCanvas(T2, N, N);
  // the picture's mean, as one flat grey: what one signal for everything amounts to
  let mean = 0; for (const v of T2) mean += v; mean /= T2.length;
  const flat = greyCanvas(new Float32Array(16).fill(mean * 2.2), 4, 4);

  const head = (o = {}) => { S.show({ room: false, head: true }); for (const m of HD.stack) { m.material.opacity = 0.55; m.visible = true; } for (const k in HD.three) { HD.three[k].visible = false; HD.three[k].material.opacity = 0; } HD.sel.visible = false; Object.assign(HD.group.rotation, { x: 0, y: 0, z: 0 }); return o; };
  const zOfSlice = (m) => m.userData.z;
  // the slice nearest a height (mm), and the stack lit round it: those within half a width bright
  function light(zc, width, a = 1) {
    let best = null;
    for (const m of HD.stack) {
      const d = Math.abs(zOfSlice(m) - zc), on = d <= width / 2 + 0.01;
      m.material.opacity = on ? 1 : 0.12 * a + 0.43 * (1 - a);
      if (!best || d < Math.abs(zOfSlice(best) - zc)) best = m;
    }
    HD.sel.visible = a > 0.05; HD.sel.position.set(0, zc / 10, -1.2); HD.sel.rotation.set(Math.PI / 2, 0, 0); HD.sel.material.opacity = a;
    return best;
  }
  const V = new THREE.Vector3(), P3 = (x, y, z) => api.toPx(V.set(x, y, z));
  // the field's slope up the head: arrows beside it, longer toward the top, and the frequencies
  function zRamp(t, a = 1, band = null) {
    const x = -16, n = 13;
    for (let i = 0; i < n; i++) {
      const y = -9 + (i / (n - 1)) * 18, L = 2.2 + 1.6 * (i / (n - 1));
      const [x0, y0, ok] = P3(x, y, -L / 2), [x1, y1] = P3(x, y, L / 2);
      if (ok) arrow(px, x0, y0, x1, y1, i > 6 ? 'orange' : i < 6 ? 'blue' : 'white', a, 2);
    }
    const [tx, ty] = P3(x, 10.5, 0), [bx, by] = P3(x, -10.5, 0);
    px.text('+38 kHz', tx - 14, ty - 8, 'orange', a); px.text('-38 kHz', bx - 14, by + 3, 'blue', a);
    if (band) {
      const [b0x, b0y] = P3(x + 3, band[0] / 10, 0), [b1x, b1y] = P3(x + 3, band[1] / 10, 0);
      px.rect(Math.min(b0x, b1x) - 1, Math.min(b0y, b1y), 3, Math.max(2, Math.abs(b1y - b0y)), 'yellow', a);
    }
  }
  // the camera round the head
  const orbit = (t, r = 46, y = 6) => ({ pos: [r * Math.sin(0.7 + t * 0.05), y + 8, r * Math.cos(0.7 + t * 0.05)], look: [0, 0.5, 0], fov: 38 });

  // ---------------------------------------------------------------- one signal
  function oneSignal(t) {
    const W = px.W, Hh = px.H, wide = W > Hh, sz = wide ? Math.min(Hh - 76, W * 0.42) : Math.min(W - 20, Hh * 0.45);
    const ib = wide ? [W * 0.08, 12, sz, sz] : [(W - sz) / 2, 10, sz, sz];
    backdrop(px, [ib]);
    const k = span(t, 6, 9);
    H.image('one', T2cv, ib, { a: 1 - k });
    if (k > 0) H.image('flat', flat, ib, { a: k, smooth: true, frame: null });
    // every point sending the same wave to the coil
    const coil = wide ? [ib[0] + sz + 40, ib[1] + sz / 2] : [W / 2, ib[1] + sz + 22];
    for (let i = 0; i < 14; i++) {
      const r = api.rng(40 + i), x = ib[0] + sz * (0.25 + r() * 0.5), y = ib[1] + sz * (0.2 + r() * 0.6), f = ((t * 0.6 + r()) % 1);
      px.rect(lerp(x, coil[0], f), lerp(y, coil[1], f), 2, 2, 'lime', span(t, 1, 2) * 0.9);
    }
    px.circle(coil[0], coil[1], 6, 'gold'); px.circle(coil[0], coil[1], 4, 'gold', 0.6);
    const bw = wide ? W - coil[0] - 24 : W - 40, box = wide ? [coil[0] + 12, coil[1] - 14, bw, 28] : [20, coil[1] + 12, bw, 24];
    if (t > 2.5) plot(px, box, [{ f: (x) => Math.cos(x * 40) * Math.exp(-x / 2), c: 'lime' }], { xmax: 3, lo: -1, hi: 1, upto: (t - 2.5) * 0.8 });
    api.keepOut(box);
  }
  // ---------------------------------------------------------------- frequency encoding
  const NC = 6;
  // the brain's column sums in NC bands, and in 64 (its projection)
  const proj = new Float32Array(64), bands = new Float32Array(NC);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { proj[x >> 2] += T2[y * N + x]; bands[Math.floor(x * NC / N)] += T2[y * N + x]; }
  { const m = Math.max(...proj), b = Math.max(...bands); for (let i = 0; i < 64; i++) proj[i] /= m; for (let i = 0; i < NC; i++) bands[i] /= b; }
  const COLS = ['blue', 'cyan', 'lime', 'yellow', 'orange', 'red'];
  function frequency(t) {
    const W = px.W, Hh = px.H, wide = W > Hh * 1.1, sz = wide ? Math.min(Hh - 80, W * 0.36) : Math.min(W - 24, Hh * 0.36);
    const ib = wide ? [W * 0.06, 10, sz, sz] : [(W - sz) / 2, 8, sz, sz];
    backdrop(px, [ib]);
    H.image('freq', T2cv, ib);
    const g = span(t, 1, 2);
    // the columns, tinted, with their spins turning at their own rates
    for (let c = 0; c < NC; c++) {
      const x0 = ib[0] + (c / NC) * sz, w = sz / NC;
      px.rect(x0, ib[1] + sz + 2, w - 1, 2, COLS[c], g);
      const cx = x0 + w / 2, cy = ib[1] + sz + 14, ph = t * (2 + g * (c - 2.5) * 0.9);
      px.circle(cx, cy, 5, 'dkgrey'); arrow(px, cx, cy, cx + 5 * Math.cos(ph), cy + 5 * Math.sin(ph), COLS[c], 1, 2);
    }
    // the chord: the sum of the columns' waves, each as loud as its column
    const ox = wide ? ib[0] + sz + 26 : 16, ow = wide ? W - ox - 14 : W - 32;
    const box1 = wide ? [ox, 18, ow, 30] : [ox, ib[1] + sz + 28, ow, 22];
    if (t > 4) {
      plot(px, box1, [{ f: (x) => { let s = 0; for (let c = 0; c < NC; c++) s += bands[c] * Math.cos(x * (6 + 3 * c)); return s / NC * 1.6; }, c: 'lime' }], { xmax: 6, lo: -1, hi: 1, upto: (t - 4) * 2 });
      px.text('SIGNAL', box1[0], box1[1] - 7, 'lime');
      api.keepOut(box1);
    }
    // the transform: how loud each frequency is, the column sums of the picture
    const box2 = wide ? [ox, 70, ow, 40] : [ox, box1[1] + box1[3] + 14, ow, 30];
    if (t > 9) {
      const a = span(t, 9, 10.5), bw = box2[2] / 64;
      for (let i = 0; i < 64; i++) { const h = proj[i] * box2[3] * a; px.rect(box2[0] + i * bw, box2[1] + box2[3] - h, Math.max(1, bw - 0.4), h, COLS[Math.floor(i * NC / 64)], 0.9); }
      px.line(box2[0], box2[1] + box2[3], box2[0] + box2[2], box2[1] + box2[3], 'mid');
      px.text('FOURIER', box2[0], box2[1] - 7, 'white', a);
      api.keepOut(box2);
      if (t > 11) api.mark(box2, 'yellow', t);
    }
  }
  // ---------------------------------------------------------------- phase encoding
  const PH = [0, 1, 2, -1, 3, -3, 6];
  const patt = new Map();
  function stripe(ky) {
    if (!patt.has(ky)) { const w = wave(N, 0, ky), o = new Float32Array(N * N); for (let i = 0; i < N * N; i++) o[i] = T2[i] * (0.15 + 0.85 * w[i]); patt.set(ky, greyCanvas(o, N, N)); }
    return patt.get(ky);
  }
  function phase(t) {
    const W = px.W, Hh = px.H, wide = W > Hh * 1.1, R = 6, n = 6;
    const k = Math.min(PH.length - 1, Math.floor(Math.max(0, t - 1) / 2.2)), ky = PH[k], tin = Math.max(0, t - 1) % 2.2;
    const blip = Math.min(1, tin / 0.7);
    // the grid: rows twisted by the blip, ky turns from bottom to top
    const gs = Math.min(16, (wide ? W * 0.4 : W - 20) / n), gx = wide ? W * 0.08 : (W - gs * n) / 2, gy = 16;
    const sz = wide ? Math.min(Hh - 76, W * 0.4) : Math.min(W - 30, Hh - gy - gs * n - 90);
    const ib = wide ? [W - sz - W * 0.06, 12, sz, sz] : [(W - sz) / 2, gy + gs * n + 18, sz, sz];
    backdrop(px, [ib]);
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
      const x = gx + c * gs + gs / 2, y = gy + r * gs + gs / 2, ph = -Math.PI / 2 + blip * ky * ((n - 1 - r) / n) * 2 * Math.PI;
      px.circle(x, y, R, 'dkgrey'); arrow(px, x, y, x + R * Math.cos(ph), y + R * Math.sin(ph), 'yellow', 1, 2);
    }
    px.text(`TR ${k + 1}`, gx, gy + gs * n + 4, 'white');
    px.text(`TWIST ${ky}`, gx + gs * n, gy + gs * n + 4, 'yellow', 1, 1, 'right');
    api.keepOut([gx - 2, gy - 2, gs * n + 4, gs * n + 12]);
    H.image('phase', stripe(k ? PH[k - 1] : ky), ib, { a: span(t, 1.5, 2.5), mix: k ? [stripe(ky), blip] : null });
    if (t > 9) api.mark(ib, 'yellow', t);
  }

  const why = whySteps(api, S, T2cv);
  const steps = [
    {
      title: 'One signal from everywhere', dur: 12, ...PIX, scale: '10 cm', frame: oneSignal,
      caption: [
        { from: 0.5, to: 6, text: 'Every proton in the head sings at the same frequency, so the coil hears <b>one signal</b> for all of it.' },
        { from: 6, to: 12, text: 'On its own that signal is one number: the whole head\'s brightness. To make a picture, each place must sound different.' },
      ],
    },
    {
      title: 'Slice selection', dur: 18, scale: '10 cm', bg: 0x05070b,
      enter() { head(); },
      cam: (t) => orbit(t),
      frame(t) {
        const a = span(t, 0.8, 2.5);
        if (t < 4.5) { for (const m of HD.stack) m.material.opacity = 0.55; HD.sel.visible = false; zRamp(t, a); return; }
        // the band: at the ventricles, then moving up and down, then wider
        const zc = t < 9 ? 20 : t < 14 ? 20 + 40 * Math.sin((t - 9) * 1.1) : 20, w = t < 14 ? 2 : lerp(2, 24, span(t, 14, 16));
        light(zc, w, span(t, 4.5, 5.5));
        zRamp(t, 1, [zc - Math.max(4, w / 2), zc + Math.max(4, w / 2)]);
        api.mark(HD.sel, 'yellow', t, { live: true });
      },
      cues: [[1, () => sfx.click()], [4.8, () => sfx.tone(880, 880, 0.3, 'sine', 0.2)]],
      caption: [
        { from: 0.6, to: 4.5, text: 'With the <b>z gradient</b> on, the field rises from the feet to the head, and the frequency with it.' },
        { from: 4.5, to: 9, text: 'A pulse holding only a narrow band of frequencies tips over only the protons where they match: <b>one slice</b>.' },
        { from: 9, to: 14, text: 'Change the pulse\'s frequency, and the slice moves.' },
        { from: 14, to: 18, text: 'Widen its band, or soften the gradient, and the slice is thicker.' },
      ],
    },
    {
      title: 'Any plane', dur: 16, scale: '10 cm', bg: 0x05070b,
      enter() { head(); },
      cam: (t) => orbit(t + 18, 50),
      frame(t) {
        const order = [['ax', 0.5, 'AXIAL'], ['sag', 4.5, 'SAGITTAL'], ['cor', 8.5, 'CORONAL'], ['obl', 12, 'OBLIQUE']];
        for (const m of HD.stack) m.material.opacity = 0.55 - 0.45 * span(t, 0, 1.5);
        let cur = null;
        for (const [k, t0, lab] of order) {
          const on = span(t, t0, t0 + 1) * (k === 'obl' ? 1 : 1 - span(t, t0 + 3.4, t0 + 4));
          HD.three[k].visible = on > 0.01; HD.three[k].material.opacity = on;
          if (on > 0.5) cur = [k, lab];
        }
        if (cur) { api.mark(HD.three[cur[0]], 'yellow', t, { live: true }); const [x, y] = P3(0, 14.5, 0); px.text(cur[1], x, y, 'yellow', 1, 1, 'center'); }
      },
      caption: [
        { from: 0.5, to: 8.5, text: 'Swap the gradient and the slice turns: <b>axial</b>, <b>sagittal</b>…' },
        { from: 8.5, to: 12, text: '…<b>coronal</b>.' },
        { from: 12, to: 16, text: 'Mix two gradients and it tilts to any angle. The patient never moves.' },
      ],
    },
    {
      title: 'Frequency encoding', dur: 16, ...PIX, scale: '10 cm', frame: frequency,
      caption: [
        { from: 0.5, to: 4, text: 'While the echo is read, a gradient across the slice is on: each column precesses at its own frequency.' },
        { from: 4, to: 9, text: 'The coil hears them all at once, a <b>chord</b>.' },
        { from: 9, to: 16, text: 'A <b>Fourier transform</b> splits the chord into its notes: how much signal each column holds.' },
      ],
    },
    why.both,
    {
      title: 'Phase encoding', dur: 17, ...PIX, scale: '10 cm', frame: phase,
      cues: PH.map((_, k) => [1 + k * 2.2, () => sfx.thud()]),
      caption: [
        { from: 0.5, to: 5, text: 'So up and down is marked by phase. Before each echo a brief gradient twists every row a little further than the one below.' },
        { from: 5, to: 10, text: 'Each repetition (TR) uses a different twist, and so measures the picture laid over a different <b>stripe pattern</b>.' },
        { from: 10, to: 17, text: 'For 256 rows, 256 twists, one after another: that is why a scan takes minutes.' },
      ],
    },
    why.rows, why.sweep,
  ];
  return { title: 'Locating the signal', steps: [...steps, ...encodeSteps(api, S)] };
}
