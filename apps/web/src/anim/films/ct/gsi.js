/* CT FILM: two energies. Iodine and calcium against the photon energy; the two ways to get a pair of
   energies (two tubes at once, or one tube flipping its kV: Gemstone Spectral Imaging, GSI); the flipping,
   view by view, into two sinograms; why the detector's light must die at once; the same scan shown as if
   made at any single energy; and the iodine on its own, or taken away. The mixtures are of the model's
   own slice and the mu's are the simulator's (core/materials.js). */
import { BodyMaterials } from '../../../core/materials.js';
import { gallery } from '../../kit/gallery.js';
import { greyCanvas, show } from '../../kit/picture.js';
import { plot } from '../mri/draw.js';
import { drawGrey, drawSlice, huTable, parallelSinogram } from './slice.js';
import { grids } from './simct.js';

const PIX = { view: 'pixel', scale: null, minW: 170 }, LOW = 'cyan', HIGH = 'pink';
const muI = (E) => BodyMaterials.muIodinePerConc(E), muW = (E) => BodyMaterials.muWater(E), muB = (E) => BodyMaterials.muById(18, E) - muW(E);
// both scaled to 300 HU at 65 keV (about a 120 kV beam's mean)
const hu = (f) => (E) => 300 * (f(E) / muW(E)) / (f(65) / muW(65));
/* How bright iodine is at E keV, against the ordinary picture; and the grey a pixel then has: what is
   left without iodine, and its iodine at that strength (the baked iodine map is 0.56 of the picture's grey). */
export const iodineAt = (E) => hu(muI)(E) / 300;
export const monoGrey = (water, iodine, E) => water + 0.56 * iodine * iodineAt(E);
// the detector's light at time u (in views) with a glow lasting `tau` views: each view's own, and what is left of the one before
export const light = (u, tau, on = 0.7) => { const g = (n) => { const s = u - n; if (s < 0) return 0; const a = n % 2 ? 1 : 0.45; return a * (s < on ? 1 - Math.exp(-s / 0.03) : Math.exp(-(s - on) / tau)); }; let v = 0; for (let n = Math.max(0, Math.floor(u) - 6); n <= u; n++) v += g(n); return v; };

export function gsi(api, S) {
  const { px, span, lerp, sfx, ease } = api, P = S.pics, T = (g, n) => P.tile(g, n), A = S.img.ax_abd;
  const memo = new Map(), once = (k, f) => { if (!memo.has(k)) memo.set(k, f()); return memo.get(k); };
  const wideNow = () => px.W > px.H * 1.1;
  const iodine = () => once('iod', () => { const g = P.greys('abdomen', 'de.iodine'), t = T('abdomen', 'de.iodine'); return greyCanvas(g, t.width, t.height, { lo: 0.02, hi: 0.95, gamma: 0.75, rgb: (v) => [255 * Math.min(1, v * 1.7), 255 * Math.max(0, v * 1.5 - 0.35), 255 * Math.max(0, v * 3 - 2)] }); });

  // ---------------------------------------------------------------- iodine and bone against the energy
  function energies(t) {
    px.fillAll('ink');
    const w = Math.min(210, px.W - 60), x = Math.round((px.W - w) / 2) - 4, y = 24, h = 100, E0 = 40, up = 40 + 100 * span(t, 0.6, 4, ease.linear);
    const pl = plot(px, [x, y, w, h], [{ f: (e) => (e + E0 <= up ? hu(muI)(e + E0) : null), c: 'orange', label: 'IODINE' }, { f: (e) => (e + E0 <= up ? hu(muB)(e + E0) : null), c: 'bone', label: 'CALCIUM' }], { xmax: 100, lo: 0, hi: 900 });
    px.text('HU', x - 3, y - 2, 'mid', 1, 1, 'right'); for (const e of [40, 80, 120]) px.text(String(e), pl.X(e - E0), y + h + 3, 'grey', 1, 1, 'center'); px.text('keV', x + w + 3, y + h + 3, 'mid');
    if (t > 7) for (const [e, c, s] of [[52, LOW, '80 kV'], [70, HIGH, '140 kV']]) { const a = span(t, e < 60 ? 7 : 8, e < 60 ? 7.6 : 8.6); px.line(pl.X(e - E0), y, pl.X(e - E0), y + h, c, a, 2); px.text(s, pl.X(e - E0) + 3, y + 2 + (e < 60 ? 0 : 9), c, a); for (const [f, k] of [[muI, 'orange'], [muB, 'bone']]) px.circle(pl.X(e - E0), pl.Y(hu(f)(e)), 3, k, a); }
    api.keepOut([x - 14, y - 6, w + 50, h + 18]);
    if (t < 7) { if (t > 4) api.mark([pl.X(65 - E0) - 9, pl.Y(300) - 9, 18, 18], 'yellow', t); } else if (t > 9) api.mark([pl.X(52 - E0) - 8, pl.Y(hu(muI)(52)) - 6, 16, pl.Y(hu(muB)(52)) - pl.Y(hu(muI)(52)) + 12], 'yellow', t);
  }

  // ---------------------------------------------------------------- a gantry, seen from the couch's end
  /* The tubes at angles (0: the top), each { at, c, on }, with its fan to the detector across from it. */
  function gantry(cx, cy, R, tubes, a = 1) {
    px.circle(cx, cy, R, 'mid', a); px.circle(cx, cy, R * 0.66, 'dkgrey', a);
    const w = R * 1.02, h = w * A.h / A.w; drawSlice(px, A, cx - w / 2, cy - h / 2, w / A.w, { table: huTable(30), L: 60, W: 420, sigma: 0, a: 0.9 * a });
    for (const { at, c, on = 1, fan = 0.42, det = null } of tubes) {
      const sx = cx + Math.sin(at) * R * 0.86, sy = cy - Math.cos(at) * R * 0.86, g = px.g, P2 = (f) => { const q = at + Math.PI + f; return [sx + Math.sin(q) * R * 1.68, sy - Math.cos(q) * R * 1.68]; };
      if (on > 0) { g.save(); g.globalAlpha = 0.26 * a * on * px.alpha; g.fillStyle = px.col(c); g.beginPath(); g.moveTo(sx, sy); for (let i = -8; i <= 8; i++) g.lineTo(...P2(i / 8 * fan)); g.closePath(); g.fill(); g.restore(); }
      let last = null; for (let i = -8; i <= 8; i++) { const q = P2(i / 8 * fan); if (last) px.line(last[0], last[1], q[0], q[1], det || c, a, 0, 2.6); last = q; }
      px.circle(sx, sy, R * 0.09 + 1, 'white', a, true); px.circle(sx, sy, R * 0.06 + 0.6, on > 0 ? c : 'dkgrey', a, true);
    }
  }
  // the kV over [0, n) views up to u, in a box
  function kvTrace(b, n, u, mode = 'flip', c = null) {
    const Y = (v) => b[1] + b[3] - (v - 60) / 90 * b[3], X = (v) => b[0] + v / n * b[2];
    for (const v of [80, 140]) px.text(String(v), b[0] - 3, Y(v) - 2, v === 80 ? LOW : HIGH, 1, 1, 'right');
    if (mode !== 'flip') { px.line(X(0), Y(mode), X(Math.min(u, n)), Y(mode), c, 1, 0, 1.4); return X; }
    for (let i = 0; i < n && i < u; i++) { const v = i % 2 ? 140 : 80, e = Math.min(i + 1, u); px.line(X(i), Y(v), X(e), Y(v), i % 2 ? HIGH : LOW, 1, 0, 1.4); if (i) px.line(X(i), Y(80), X(i), Y(140), 'grey', 0.8); }
    return X;
  }
  function ways(t) {
    px.fillAll('ink');
    const wide = wideNow(), R = wide ? 45 : 32, B = wide ? [[px.W * 0.27, 66], [px.W * 0.73, 66]] : [[px.W / 2, 46], [px.W / 2, 136]], turn = t * 0.8;
    const label = (i, s, c) => px.text(s, B[i][0], B[i][1] - R - 10, c, 1, 1, 'center'), tr = (i) => (wide ? [B[i][0] - 40, B[i][1] + R + 8, 84, 13] : null);
    const a0 = span(t, 0.3, 0.9), a1 = span(t, 6.6, 7.2);
    label(0, 'TWO TUBES', t < 6.6 ? 'yellow' : 'grey'); gantry(...B[0], R, [{ at: turn, c: HIGH }, { at: turn + 1.65, c: LOW, fan: 0.3 }], a0);
    if (wide) { const b = tr(0); kvTrace(b, 12, 12, 80, LOW); px.line(b[0], b[1] + b[3] - 80 / 90 * b[3], b[0] + b[2], b[1] + b[3] - 80 / 90 * b[3], HIGH, 1, 0, 1.4); api.keepOut([b[0] - 14, b[1] - 3, b[2] + 16, b[3] + 5]); }
    if (a1 > 0) { const n = Math.floor(t * 5) % 2; label(1, 'ONE TUBE, FLIPPING: GSI', 'yellow'); gantry(...B[1], R, [{ at: turn, c: n ? HIGH : LOW, det: 'lime' }], a1); if (wide) { const b = tr(1), u = (t - 6.6) * 5; kvTrace(b, 12, Math.min(12, u)); api.keepOut([b[0] - 14, b[1] - 3, b[2] + 16, b[3] + 5]); } }
    B.forEach((b) => api.keepOut([b[0] - R - 4, b[1] - R - 11, 2 * R + 8, 2 * R + 14]));
    const m = t < 6.6 ? 0 : 1; api.mark([B[m][0] - R - 3, B[m][1] - R - 3, 2 * R + 6, 2 * R + 6], 'yellow', t);
  }

  // ---------------------------------------------------------------- the flipping, into two sinograms
  // the same slice's line integrals at each beam's mean energy, contrast in its blood
  const sino = () => once('sino', () => {
    const io = {}; for (const id of [29, 35, 36, 37, 38, 39, 13, 43, 44]) io[id] = 12;
    const N = 128, G = grids(A, N, { iodine: io }), at = (E) => { const mu = new Float32Array(N * N); for (let i = 0; i < mu.length; i++) mu[i] = G.w[i] * muW(E) + G.b[i] * BodyMaterials.muById(18, E) + G.i[i] * muI(E); return parallelSinogram({ N, d: G.d, mu }, 96); };
    const lo = at(52), hi = at(70); return { lo, hi, max: Math.max(...lo.p) };
  });
  const NV = 96;
  function flipping(t) {
    px.fillAll('ink');
    const wide = wideNow(), R = wide ? 42 : 30, c = wide ? [px.W * 0.17, 64] : [44, 46], slow = t < 6, u = slow ? Math.max(0, t - 1) * 1.6 : 8 + (t - 6) * 14, n = Math.floor(u), hot = n % 2 ? HIGH : LOW;
    gantry(c[0], c[1], R, [{ at: Math.min(u, 2 * NV) / (2 * NV) * Math.PI, c: hot, det: 'lime' }]);
    const k = wide ? [c[0] - R + 8, c[1] + R + 12, 2 * R - 6, 14] : [c[0] + R + 30, 26, px.W - c[0] - R - 44, 30], n0 = Math.max(0, Math.floor(u) - 9);
    // the last ten views of the trace
    { const Y = (v) => k[1] + k[3] - (v - 60) / 90 * k[3], X = (v) => k[0] + (v - n0) / 10 * k[2]; for (const v of [80, 140]) px.text(String(v), k[0] - 3, Y(v) - 2, v === 80 ? LOW : HIGH, 1, 1, 'right'); for (let i = n0; i < u; i++) { const v = i % 2 ? 140 : 80, e = Math.min(i + 1, u); px.line(X(i), Y(v), X(e), Y(v), i % 2 ? HIGH : LOW, 1, 0, 1.4); if (i > n0) px.line(X(i), Y(80), X(i), Y(140), 'grey', 0.7); } px.text('kV', k[0] + k[2] + 3, k[1] + 2, 'grey'); api.keepOut([k[0] - 14, k[1] - 3, k[2] + 28, k[3] + 6]); }
    const D = sino(), w = wide ? Math.min(118, px.W * 0.27) : (px.W - 34) / 2, h = wide ? 108 : 92, x = wide ? px.W * 0.36 : 12, y = wide ? 20 : 100, gap = wide ? 20 : 10, B = [[x, y, w, h], [x + w + gap, y, w, h]];
    [[D.lo, LOW, '80 kV'], [D.hi, HIGH, '140 kV']].forEach(([s, col, lab], i) => {
      const b = B[i], rows = Math.max(0, Math.min(NV, Math.ceil((u - i) / 2))); px.rect(b[0], b[1], w, h, 'black');
      if (rows > 0) drawGrey(px, 128, NV, b[0], b[1], 1, (q) => (q / 128 < rows ? s.p[q] / D.max : 0), { scaleXY: [w / 128, h / NV] });
      px.frame(b[0] - 1, b[1] - 1, w + 2, h + 2, col, u < 2 * NV && n % 2 === i ? 1 : 0.4); px.text(lab, b[0] + w / 2, b[1] - 8, col, 1, 1, 'center');
      if (rows < NV && n % 2 === i) px.rect(b[0], b[1] + (rows - 0.5) / NV * h - 0.6, w, 1.8, col, 0.9);
      api.keepOut([b[0] - 1, b[1] - 9, w + 2, h + 11]);
    });
    if (t < 6) api.mark([k[0] - 2, k[1] - 3, k[2] + 4, k[3] + 6], 'yellow', t); else if (t > 7) api.mark([B[0][0] - 3, y - 3, 2 * w + gap + 6, h + 6], 'yellow', t);
  }

  // ---------------------------------------------------------------- the light must be gone
  function gem(t) {
    px.fillAll('ink');
    const wide = wideNow(), x = wide ? 96 : 34, w = px.W - x - 20, n = 7, u = Math.min(n, Math.max(0, (t - 0.8) * 0.62)), rows = [['ORDINARY', 0.34, 'orange', 24], ['GEMSTONE', 0.03, 'lime', wide ? 84 : 92]], h = 42;
    rows.forEach(([lab, tau, c, y], r) => {
      const X = (v) => x + v / n * w, Y = (v) => y + h - v / 1.35 * h, on = u < n ? light(u, tau) : 0;
      for (let i = 0; i < n; i++) px.rect(X(i), y, X(0.7) - X(0), h, i % 2 ? HIGH : LOW, 0.13);
      let last = null; for (let v = 0; v <= u; v += 0.02) { const q = [X(v), Y(light(v, tau))]; if (last) px.line(last[0], last[1], q[0], q[1], c, 1, 0, 1.2); last = q; }
      px.line(X(0), y + h, X(n), y + h, 'mid');
      if (wide) { const g = [28, y + 8, 28, 28]; px.glow(g[0] + 14, g[1] + 14, 26, c, 0.8 * Math.min(1, on), 0); px.rect(...g, 'dkgrey'); px.rect(...g, c, 0.15 + 0.75 * Math.min(1, on)); px.frame(...g, 'white', 0.8); px.text(lab, 42, y + h + 1, c, 1, 1, 'center'); } else px.text(lab, x, y + h + 3, c);
      if (r === 0) for (let i = 1; i < n; i++) if (u > i + 0.02) { const lft = light(i - 1e-6, tau); px.rect(X(i), Y(lft), 2.4, y + h - Y(lft), 'red', 0.9); }
      api.keepOut([wide ? 26 : x, y - 9, px.W - 40, h + 18]);
    });
    const X = (v) => x + v / n * w; for (let i = 0; i < n; i++) px.text(i % 2 ? '140' : '80', X(i + 0.35), 14, i % 2 ? HIGH : LOW, 1, 1, 'center');
    if (t > 6 && t < 11) api.mark([X(3.7), 22, X(1) - X(0.4), h + 6], 'red', t); else if (t >= 11) api.mark([X(3.7), rows[1][3] - 2, X(1) - X(0.4), h + 6], 'lime', t);
  }

  // ---------------------------------------------------------------- one energy at a time
  const cv = document.createElement('canvas'); let shown = null;
  const mono = (E) => {
    const w = P.greys('abdomen', 'de.water'), i = P.greys('abdomen', 'de.iodine'), t = T('abdomen', 'de.water'), k = 2 * Math.round(E / 2);
    if (shown !== k) { shown = k; const o = once('buf', () => new Float32Array(w.length)); for (let q = 0; q < o.length; q++) o[q] = monoGrey(w[q], i[q] > 0.1 ? i[q] : 0, k); greyCanvas(o, t.width, t.height, { cv }); }
    return cv;
  };
  function dial(t) {
    px.fillAll('ink');
    const wide = wideNow(), t0 = T('abdomen', 'de.water'), ar = t0.height / t0.width, w = wide ? Math.min(px.W * 0.5, 126 / ar) : px.W - 24, b = [wide ? 20 : 12, 16, w, w * ar];
    const E = t < 6 ? 70 : t < 13 ? lerp(70, 40, span(t, 6, 9.5)) : lerp(40, 130, span(t, 13, 18));
    show(api, mono(E), b, { label: `${Math.round(E)} keV`, c: 'yellow' });
    const g = wide ? [b[0] + w + 34, 30, px.W - b[0] - w - 76, 84] : [28, b[1] + b[3] + 14, px.W - 66, 42], pl = plot(px, g, [{ f: (e) => hu(muI)(e + 40), c: 'orange' }], { xmax: 100, lo: 0, hi: 900, cursor: E - 40 });
    px.text('IODINE', pl.X(24), pl.Y(hu(muI)(58)) - 8, 'orange'); for (const e of [40, 70, 100, 130]) px.text(String(e), pl.X(e - 40), g[1] + g[3] + 3, 'grey', 1, 1, 'center'); px.text('keV', g[0] + g[2] + 3, g[1] + g[3] + 3, 'mid'); px.text('HU', g[0] - 3, g[1] - 2, 'mid', 1, 1, 'right');
    px.circle(pl.X(E - 40), pl.Y(hu(muI)(E)), 2.6, 'yellow', 1, true); api.keepOut([g[0] - 12, g[1] - 4, g[2] + 28, g[3] + 16]);
    if (t > 1) api.mark([pl.X(E - 40) - 8, pl.Y(hu(muI)(E)) - 8, 16, 16], 'yellow', t);
  }

  const steps = [
    {
      title: 'Two energies', dur: 15, view: 'pixel', frame: energies,
      caption: [
        { from: 0.5, to: 7, text: 'In an ordinary scan, contrast and calcium can have exactly the <b>same HU</b>. But they do not change alike when the x-ray energy does.', corner: true },
        { from: 7, to: 15, text: 'So scan at <b>two energies</b>. Iodine climbs much faster than calcium as the energy falls, and the pair of numbers tells them apart.', corner: true },
      ],
    },
    {
      title: 'Two tubes, or one', dur: 16, ...PIX, frame: ways,
      caption: [
        { from: 0.5, to: 6.6, text: '<b>Dual source</b>: two tubes in one gantry, nearly at a right angle. One runs at a low kV and one at a high kV, both at once.' },
        { from: 6.6, to: 16, text: '<b>Gemstone Spectral Imaging</b>, GSI, on General Electrons scanners, needs only <b>one tube</b>. It flips between 80 and 140 kV thousands of times a second.' },
      ],
    },
    {
      title: 'GSI: every other view', dur: 21, ...PIX, frame: flipping,
      cues: Array.from({ length: 8 }, (_, i) => [1 + i / 1.6, () => sfx.blip(i % 2 ? 880 : 440)]),
      caption: [
        { from: 0.5, to: 6, text: 'One view at <b>80 kV</b>, the next at <b>140 kV</b>, and so on round the turn. Here it is slowed down.' },
        { from: 6, to: 13.5, text: 'The views are dealt out into <b>two sinograms</b>, one for each energy, filled in the same half turn.' },
        { from: 13.5, to: 21, text: 'Neighbouring views are a fraction of a millisecond apart. The patient has no time to move, so the two sets <b>match</b>.' },
      ],
    },
    {
      title: 'Why a gemstone', dur: 17, ...PIX, frame: gem,
      caption: [
        { from: 0.5, to: 6, text: 'The detector turns x-rays into a flash of light. Each flash must be read before the next view.' },
        { from: 6, to: 11, text: 'If it still glows, the last view\'s light <b>leaks</b> into this one, and the two energies are mixed.' },
        { from: 11, to: 17, text: 'The <b>gemstone</b> detector is a garnet, like the stone in a ring. Its light dies almost at once.' },
      ],
    },
    {
      title: 'Any energy you like', dur: 21, ...PIX, scale: '10 cm', frame: dial,
      caption: [
        { from: 0.5, to: 6, text: 'From the pair, the computer works out the picture that a beam of <b>one single energy</b> would have made. At 70 keV it looks like an ordinary scan.' },
        { from: 6, to: 13, text: 'Turn it down to <b>40 keV</b> and the contrast blazes. A weak injection can be rescued, or less contrast given.' },
        { from: 13, to: 21, text: 'Turn it up and the contrast fades. High energies also calm the streaks beside <b>metal</b>.' },
      ],
    },
    gallery(api, {
      title: 'Taking the contrast out', dur: 18, scale: '10 cm',
      pics: [{ src: T('abdomen', 'de.mix'), label: 'WITH CONTRAST' }, { src: iodine, label: 'IODINE ALONE', at: 3.5 }, { src: T('abdomen', 'de.water'), label: 'IODINE REMOVED', at: 9 }],
      marks: [[4, 9, 1, [0.08, 0.1, 0.8, 0.72], 'orange'], [9.5, 18, 2, [0.08, 0.1, 0.8, 0.72], 'cyan']],
      caption: [
        { from: 0.4, to: 3.5, text: 'One scan, with contrast...' },
        { from: 3.5, to: 9, text: '...yields a map of the <b>iodine</b> alone: which tissue is fed, and which is not.' },
        { from: 9, to: 18, text: 'And the same slice with the iodine taken away: a <b>virtual unenhanced</b> scan that never had to be made. The same trick can name a stone\'s mineral or find gout.' },
      ],
    }),
  ];
  return { title: 'Two energies: GSI', steps };
}
