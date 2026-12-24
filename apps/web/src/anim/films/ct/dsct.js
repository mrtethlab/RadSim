/* CT FILM: two energies, dual-spectral CT (DSCT). Iodine and calcium against the photon energy; the
   ways to get a pair of energies: two scans, two tubes, one tube flipping its kV (General Electrons'
   Gemstone Spectral Imaging, GSI) and the fast detector that needs, a filter split along the patient, a
   detector in two layers, and one that counts photon by photon; then the same scan shown as if made at
   any single energy, and the iodine on its own, or taken away. The mixtures are of the model's own slice,
   the mu's are the simulator's (core/materials.js) and the beams are worked out in beams.js. */
import { BodyMaterials } from '../../../core/materials.js';
import { gallery } from '../../kit/gallery.js';
import { greyCanvas, painter, show } from '../../kit/picture.js';
import { electron } from '../../kit/micro.js';
import { plot } from '../mri/draw.js';
import { drawGrey, drawSlice, huTable, parallelSinogram } from './slice.js';
import { grids } from './simct.js';
import { beam, drawE, stops } from './beams.js';
import { guard, ROW, ROWS, sideGeo } from './rows.js';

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

export function dsct(api, S) {
  const { px, span, lerp, sfx, ease, rng } = api, P = S.pics, T = (g, n) => P.tile(g, n), A = S.img.ax_abd;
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

  // ---------------------------------------------------------------- one scan, then another
  /* The two pictures laid over each other, the first in cyan and the second in red: grey where they
     agree, coloured at every edge where the patient has moved (dx, dy pixels of the picture). */
  const laid = painter(); let laidAt = null, laidCv = null;
  const overlay = (one, two, dx, dy) => {
    const key = `${one}|${two}|${dx}|${dy}`; if (key === laidAt) return laidCv; laidAt = key;
    const v = P.greys('abdomen', 'de.mix'), c = T('abdomen', 'de.mix'), w = c.width, h = c.height;
    laidCv = laid(w, h, (i) => { const x = i % w - dx, y = Math.floor(i / w) - dy, a = one ? 255 * v[i] : 0, b = two && x >= 0 && y >= 0 && x < w && y < h ? 255 * v[y * w + x] : 0; return [b, a, a]; });
    return laidCv;
  };
  function twice(t) {
    px.fillAll('ink');
    const wide = wideNow(), R = wide ? 44 : 32, c = wide ? [px.W * 0.22, 66] : [px.W / 2, 44], u = 2 * span(t, 0.8, 5.6, ease.linear), second = u >= 1, ar = T('abdomen', 'de.mix').height / T('abdomen', 'de.mix').width;
    gantry(c[0], c[1], R, [{ at: u * 2 * Math.PI, c: second ? HIGH : LOW, on: u > 0 && u < 2 ? 1 : 0 }]);
    api.keepOut([c[0] - R - 2, c[1] - R - 2, 2 * R + 4, 2 * R + 4]);
    if (wide) { const b = [c[0] - 38, c[1] + R + 10, 80, 16]; kvTrace(b, 2, u); api.keepOut([b[0] - 14, b[1] - 3, b[2] + 16, b[3] + 6]); }
    const w = wide ? Math.min(px.W * 0.5, 122 / ar) : Math.min(px.W - 24, 96 / ar), b = [wide ? px.W * 0.44 : (px.W - w) / 2, wide ? 16 : 94, w, w * ar], m = span(t, 6.8, 8);
    if (u >= 1) show(api, overlay(true, u >= 2, Math.round(5 * m), Math.round(7 * m)), b, { label: u < 2 ? '80 kV' : m > 0 ? 'THE TWO, LAID TOGETHER' : 'BOTH', c: u < 2 ? LOW : 'yellow' }); else px.frame(b[0] - 1, b[1] - 1, b[2] + 2, b[3] + 2, 'dkgrey');
    if (t > 8) api.mark([b[0] - 2, b[1] - 2, b[2] + 4, b[3] + 4], 'red', t); else if (t < 6) api.mark([c[0] - R - 2, c[1] - R - 2, 2 * R + 4, 2 * R + 4], 'yellow', t);
  }

  // ---------------------------------------------------------------- two tubes, and what tin does
  // beams as filled curves in a box, 20 to 150 keV, each { f, c, a, name, at } as high as the others at its top
  function spectra(b, list) {
    const [x, y, w, h] = b, X = (E) => x + (E - 20) / 130 * w;
    for (const q of list) {
      let top = 0; for (let E = 25; E < 150; E++) top = Math.max(top, q.f(E));
      let last = null; for (let i = 0; i <= w; i++) { const v = Math.min(1, q.f(20 + i / w * 130) / top) * (h - 3); px.rect(x + i, y + h - v, 1, v, q.c, 0.34 * q.a); const p = [x + i, y + h - v]; if (last) px.line(last[0], last[1], p[0], p[1], q.c, q.a, 0, 1); last = p; }
      px.text(q.name, X(q.at), y - 7, q.c, q.a, 1, 'center');
    }
    px.line(x, y + h, x + w, y + h, 'mid'); for (const e of [40, 80, 120]) px.text(String(e), X(e), y + h + 3, 'grey', 1, 1, 'center'); px.text('keV', x + w, y + h + 3, 'mid', 1, 1, 'right');
    api.keepOut([x - 3, y - 9, w + 6, h + 20]); return X;
  }
  const lowBeam = beam(80), highBeam = beam(140), tinBeam = beam(140, { tin: 0.05 }), goldHalf = beam(120, { gold: 0.005 }), tinHalf = beam(120, { tin: 0.06 }), ONE = beam(120);
  function twoTubes(t) {
    px.fillAll('ink');
    const wide = wideNow(), R = wide ? 50 : 36, c = wide ? [px.W * 0.23, 70] : [px.W / 2, 48], turn = t * 0.8, k = span(t, 7.4, 9);
    gantry(c[0], c[1], R, [{ at: turn, c: HIGH }, { at: turn + 1.65, c: LOW, fan: 0.3 }], span(t, 0.3, 0.9));
    api.keepOut([c[0] - R - 4, c[1] - R - 4, 2 * R + 8, 2 * R + 8]);
    // the sheet of tin, in front of the high tube
    if (k > 0) { const q = turn + Math.PI, d = [Math.sin(q), -Math.cos(q)], s = [c[0] + Math.sin(turn) * R * 0.86 + d[0] * R * 0.26, c[1] - Math.cos(turn) * R * 0.86 + d[1] * R * 0.26], n = [-d[1] * R * 0.17, d[0] * R * 0.17]; px.line(s[0] - n[0], s[1] - n[1], s[0] + n[0], s[1] + n[1], 'white', k, 0, 2.4); }
    const b = wide ? [px.W * 0.46, 26, px.W * 0.46, 88] : [20, 108, px.W - 40, 62];
    const X = spectra(b, [{ f: lowBeam, c: LOW, a: 1, name: '80 kV', at: 48 }, { f: (E) => lerp(highBeam(E), tinBeam(E) * 2.2, k), c: HIGH, a: 1, name: k > 0.5 ? '140 kV + TIN' : '140 kV', at: k > 0.5 ? 106 : 84 }]);
    if (t < 6) api.mark([c[0] - R - 3, c[1] - R - 3, 2 * R + 6, 2 * R + 6], 'yellow', t); else api.mark([X(30), b[1] - 1, X(80) - X(30), b[3] + 2], 'yellow', t);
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

  // ---------------------------------------------------------------- a filter in two halves
  function split(t) {
    px.fillAll('ink');
    const g = sideGeo(px), { fy, dy, iy, cx, X } = g, jy = fy + 24, half = ROWS / 2 * ROW, pass = 5, z = -30 + 60 * ((Math.max(0, t - 6.2) % pass) / pass), show2 = t > 6.2;
    [[-1, LOW, 'gold', 'GOLD'], [1, HIGH, 'grey', 'TIN']].forEach(([s, c, m, lab]) => {
      const a = span(t, s < 0 ? 1.6 : 2.6, s < 0 ? 2.4 : 3.4), e = X(s * half, jy) - cx;
      for (let y = fy + 1; y < dy; y++) { const x1 = X(s * half, y); px.rect(Math.min(cx, x1), y, Math.abs(x1 - cx) + 0.5, 1, y > jy + 4 && a > 0 ? c : 'violet', 0.24); }
      px.rect(Math.min(cx, cx + e * 1.15) + (s > 0 ? 0.6 : 0), jy, Math.abs(e * 1.15) - 0.6, 5, m, a); px.text(lab, cx + e * 1.15 + s * 4, jy, m, a, 1, s < 0 ? 'right' : 'left');
      for (let k = 0; k < ROWS / 2; k++) { const z0 = s < 0 ? -half + k * ROW : k * ROW; px.rect(X(z0, dy), dy, Math.max(1, X(z0 + ROW, dy) - X(z0, dy) - 1), 7, a > 0.5 ? c : 'teal', 0.9); }
    });
    px.glow(cx, fy, 3, 'yellow', 1, 1); px.rect(cx - 1, fy - 1, 3, 3, 'white');
    // the patient lying along z, sliding through; one slice of them, and which halves it has had
    const x0 = X(-34, iy), x1 = X(34, iy), hh = 15; px.rect(x0, iy - hh, x1 - x0, 2 * hh, 'muscle', 0.4); px.line(x0, iy - hh, x1, iy - hh, 'peach', 0.7); px.line(x0, iy + hh, x1, iy + hh, 'peach', 0.7);
    if (show2) { const x = X(z, iy), had = [z > -half, z > 0]; px.line(x, iy - hh, x, iy + hh, 'yellow', 1, 0, 2.2); [[LOW, -5], [HIGH, 1]].forEach(([c, d], i) => { px.rect(x + d, iy - hh - 8, 5, 5, had[i] ? c : 'dkgrey'); px.frame(x + d, iy - hh - 8, 5, 5, 'white', 0.8); }); api.mark([x - 8, iy - hh - 11, 17, 2 * hh + 14], 'yellow', t, { live: true }); }
    // what each metal lets through
    if (wideNow() && show2) spectra([px.W * 0.7, 26, px.W * 0.26, 46], [{ f: goldHalf, c: LOW, a: 1, name: 'GOLD', at: 52 }, { f: tinHalf, c: HIGH, a: 1, name: 'TIN', at: 100 }]);
    guard(api, g); api.keepOut([x0, iy - hh - 10, x1 - x0, 2 * hh + 12]); api.keepOut([cx - 46, jy - 3, 92, 11]);
    if (t > 1.6 && !show2) api.mark([X(-half * 1.2, jy) - 3, jy - 3, X(half * 1.2, jy) - X(-half * 1.2, jy) + 6, 11], 'yellow', t);
  }

  // ---------------------------------------------------------------- a detector in two layers
  const RATE = 7;
  /* The k-th photon through it: its energy, its element, and the layer it stops in (2: through both). */
  const landed = (k) => once('ly' + k, () => { const r = rng(8200 + k), E = drawE(ONE, r, 120), el = r(), f = r(), a = r(), b = r(), d = r(); return { E, el, f, in: a < stops(E, 0) ? 0 : b < stops(E, 1) ? 1 : 2, d }; });
  function layers(t) {
    px.fillAll('ink');
    const n = 7, ew = Math.floor(Math.min(34, (px.W - 30) / n)), w = n * ew, x0 = Math.round((px.W - w) / 2), L = [[36, 16], [60, 48]], k1 = Math.floor(t * RATE), Vp = 130;
    L.forEach(([y, h], i) => { for (let k = 0; k < n; k++) { px.rect(x0 + k * ew + 1, y, ew - 2, h, i ? 'blue' : 'teal', i ? 0.4 : 0.6); px.rect(x0 + k * ew, y, 1, h, 'white', 0.5); } px.rect(x0, y + h + 1, w, 3, 'slate'); });
    const got = [[0, 0], [0, 0]];
    for (let k = 0; k <= k1; k++) {
      const p = landed(k), age = t - k / RATE, x = x0 + (Math.floor(p.el * n) + 0.15 + 0.7 * p.f) * ew, c = p.E < 65 ? LOW : HIGH, end = p.in === 2 ? 132 : L[p.in][0] + 2 + p.d * (L[p.in][1] - 4), y = -10 + age * Vp;
      if (y < end) { px.photon(x, y, 0, 1, 7, c, p.in === 2 ? 0.9 * (1 - span(y, 112, 130)) : 1, t * 30 + k); continue; }
      if (p.in < 2) { got[p.in][c === HIGH ? 1 : 0]++; const q = age - (end + 10) / Vp; if (q < 0.5) px.glow(x, end, 6, c, 0.9 * (1 - q / 0.5), k); }
    }
    // each layer's reading: how much of it was low, how much high
    const by = 142, full = Math.max(60, ...got.map(([a, b]) => a + b));
    [['TOP', 0], ['BOTTOM', 1]].forEach(([lab, i]) => { const y = by + i * 13, s = (w - 34) / full, [a, b] = got[i]; px.text(lab, x0 + 28, y + 1.5, i ? 'blue' : 'white', 1, 1, 'right'); px.rect(x0 + 33, y, a * s, 8, LOW, 0.9); px.rect(x0 + 33 + a * s, y, b * s, 8, HIGH, 0.9); });
    api.keepOut([x0 - 2, L[0][0] - 2, w + 4, 80]); api.keepOut([x0 - 2, by - 3, w + 4, 28]);
    if (t < 6.5) { if (t > 1) api.mark([x0 - 3, L[0][0] - 3, w + 6, 82], 'yellow', t); } else if (t < 12) { const i = t < 9.2 ? 0 : 1; api.mark([x0 - 3, L[i][0] - 3, w + 6, L[i][1] + 7], i ? HIGH : LOW, t); } else api.mark([x0 - 3, by - 3, w + 6, 27], 'yellow', t);
  }

  // ---------------------------------------------------------------- each photon into its bin
  const CR = 9, FALL = 0.45, FLY = 0.6;
  function bins(t) {
    px.fillAll('ink');
    const wide = wideNow(), four = t > 11, cuts = four ? [25, 50, 65, 90, 125] : [25, 65, 125], cols = four ? [LOW, 'lime', 'orange', HIGH] : [LOW, HIGH], colour = (E) => cols[cuts.findIndex((c, i) => E < cuts[i + 1])] || HIGH;
    const s = wide ? [26, 52, 74, 52] : [24, 24, px.W - 48, 34], b = wide ? [132, 26, px.W - 156, 96] : [20, 96, px.W - 40, 70], X = (E) => b[0] + (E - 20) / 105 * b[2], n = 5, ew = s[2] / n;
    px.rect(s[0], s[1] - 2, s[2], 2, 'gold'); px.rect(s[0], s[1], s[2], s[3], 'plum', 0.42); for (let i = 0; i < n; i++) px.rect(s[0] + i * ew + 1.5, s[1] + s[3] + 2, ew - 3, 4, 'grey'); px.rect(s[0], s[1] + s[3] + 9, s[2], 4, 'slate');
    const H = new Array(21).fill(0), yb = b[1] + b[3], unit = b[3] / 26;
    for (let k = 0; k <= t * CR; k++) {
      const p = once('bn' + k, () => { const r = rng(9100 + k); return { E: Math.max(27, drawE(ONE, r, 120)), el: Math.floor(r() * n), f: 0.2 + 0.6 * r(), d: 0.1 + 0.6 * r() }; }), age = t - k / CR, x = s[0] + (p.el + p.f) * ew, y = s[1] + p.d * s[3], t1 = (y + 10) / 150, c = colour(p.E), i = Math.floor((p.E - 20) / 5);
      if (age < t1) { px.photon(x, -10 + age * 150, 0, 1, 7, c, 1, t * 30 + k); continue; }
      const u = (age - t1) / FALL, v = u - 1 < 0 ? 0 : (age - t1 - FALL) / FLY, ye = s[1] + s[3] + 4;
      if (u < 1) { electron(px, x, lerp(y, ye, u), 1); continue; }
      const xe = X(20 + (i + 0.5) * 5), yt = yb - (H[i] + 1) * unit;
      if (v < 1) { const e = v * v * (3 - 2 * v); px.rect(lerp(x, xe, e) - 1, lerp(ye, yt, e) - Math.sin(Math.PI * v) * 14 - 1, 2.4, 2.4, c); continue; }
      H[i]++;
    }
    const tall = Math.max(24, ...H), un = b[3] / (tall + 2);
    H.forEach((v, i) => { if (v) px.rect(X(20 + i * 5) + 0.5, yb - v * un, X(25) - X(20) - 1, v * un, colour(22 + i * 5), 0.9); });
    px.line(b[0], yb, b[0] + b[2], yb, 'mid'); for (const e of wide ? [40, 80, 120] : [40, 80]) px.text(String(e), X(e), yb + 3, 'grey', 1, 1, 'center'); px.text('keV', b[0] + b[2] + 2, yb + 3, 'mid', 1, 1, wide ? 'left' : 'right');
    cuts.slice(0, -1).forEach((e, i) => { px.line(X(e), b[1] - 2, X(e), yb, 'white', 0.8, 2); px.text(`BIN ${i + 1}`, (X(e) + X(cuts[i + 1])) / 2, b[1] - 9, cols[i], 1, 1, 'center'); });
    api.keepOut([s[0] - 2, s[1] - 4, s[2] + 4, s[3] + 18]); api.keepOut([b[0] - 2, b[1] - 10, b[2] + 14, b[3] + 20]);
    if (t < 6) api.mark([s[0] - 3, s[1] - 4, s[2] + 6, s[3] + 19], 'yellow', t); else api.mark([b[0] - 2, b[1] - 11, b[2] + 4, b[3] + 13], 'yellow', t);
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
        { from: 7, to: 15, text: 'So scan at <b>two energies</b>: dual-spectral CT, or <b>DSCT</b>. Iodine climbs much faster than calcium as the energy falls, and the pair of numbers tells them apart.', corner: true },
      ],
    },
    {
      title: 'Two scans', dur: 16, ...PIX, frame: twice,
      cues: [[0.8, () => sfx.blip(440)], [3.2, () => sfx.blip(880)], [6.8, () => sfx.thud()]],
      caption: [
        { from: 0.5, to: 6.6, text: 'The simplest way: scan at <b>80 kV</b>, then scan again at <b>140 kV</b>. Any scanner can do it.' },
        { from: 6.6, to: 16, text: 'But in between the patient breathes and the contrast flows on. Wherever the two do not <b>match</b>, here in colour, the answer is wrong. The other ways close that gap.' },
      ],
    },
    {
      title: 'Two tubes', dur: 16, ...PIX, frame: twoTubes,
      caption: [
        { from: 0.5, to: 6, text: '<b>Dual source</b>: two tubes in one gantry, nearly at a right angle. One runs at a low kV and one at a high kV, both at once.' },
        { from: 6, to: 16, text: 'Each tube has its own filter. <b>Tin</b> in the high beam takes out its low energies, so the two beams overlap less and are easier to tell apart.' },
      ],
    },
    {
      title: 'One tube, flipping', dur: 21, ...PIX, frame: flipping,
      cues: Array.from({ length: 8 }, (_, i) => [1 + i / 1.6, () => sfx.blip(i % 2 ? 880 : 440)]),
      caption: [
        { from: 0.5, to: 6, text: '<b>Fast kV switching</b>: one tube, one view at <b>80 kV</b>, the next at <b>140 kV</b>, and so on. Here it is slowed down.' },
        { from: 6, to: 12.5, text: 'The views are dealt out into <b>two sinograms</b>, one for each energy, filled in the same half turn.' },
        { from: 12.5, to: 21, text: 'Neighbouring views are a fraction of a millisecond apart, so the two sets match. This is General Electrons\' version of DSCT: Gemstone Spectral Imaging, <b>GSI</b>.' },
      ],
    },
    {
      title: 'A detector fast enough', dur: 17, ...PIX, frame: gem,
      caption: [
        { from: 0.5, to: 6, text: 'Switching that fast needs a fast <b>detector</b>. Each flash of light must be gone before the next view.' },
        { from: 6, to: 11, text: 'If it still glows, the last view\'s light <b>leaks</b> into this one, and the two energies are mixed.' },
        { from: 11, to: 17, text: 'So GSI uses a <b>gemstone</b>: a garnet, like the stone in a ring. Its light dies almost at once.' },
      ],
    },
    {
      title: 'A split filter', dur: 17, ...PIX, frame: split,
      caption: [
        { from: 0.5, to: 6.2, text: 'One tube at one kV, with a <b>split filter</b>: gold over half of the beam, tin over the other, side by side along the patient.' },
        { from: 6.2, to: 17, text: 'Gold leaves the lower energies, tin the higher ones. As the couch moves, every slice of the patient passes through <b>both halves</b>, one just after the other.' },
      ],
    },
    {
      title: 'Two layers', dur: 18, ...PIX, frame: layers,
      caption: [
        { from: 0.5, to: 6.5, text: 'Or leave the beam alone and split the <b>detector</b>: a thin layer on top, a thick one under it.' },
        { from: 6.5, to: 12, text: 'Low-energy x-rays mostly stop in the <b>top</b> layer. High-energy ones mostly go on to the <b>bottom</b>.' },
        { from: 12, to: 18, text: 'Both readings are of the same ray at the same instant, and every scan has them, planned or not.' },
      ],
    },
    {
      title: 'Counting by energy', dur: 18, ...PIX, frame: bins,
      caption: [
        { from: 0.5, to: 6, text: 'A <b>photon-counting</b> detector measures the energy of each x-ray by itself, one at a time.' },
        { from: 6, to: 11, text: 'Each one is counted in a <b>bin</b>, low or high. One tube at one kV gives both.' },
        { from: 11, to: 18, text: 'And it need not stop at two: with more thresholds, the same scan is sorted into <b>more energies</b>.' },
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
  return { title: 'Two energies: DSCT', steps };
}
