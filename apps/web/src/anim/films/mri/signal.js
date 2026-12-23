/* MRI FILM: the arithmetic behind its live pictures, with nothing of the screen in it (unit-tested).

   contrast   how bright each tissue is for a TR, TE (and TI): the spin-echo signal of a proton
              density with its T1 and T2 at 3 T (core/mrTissue.js), fat at its own T1 and T2, mixed
              in the proportions the models' palette gives. A slice of tissue codes (eight samples to
              a pixel) becomes a picture by looking each up.
   k-space    a picture's two-dimensional Fourier transform and back (core/mrRecon.js's fft), with
              the centre of k-space in the middle; pictures from some of its lines only.
   curves     T1 recovery, T2 decay, inversion recovery: the plots.                                     */
import { TISSUES, FAT } from '../../../core/mrTissue.js';
import { fft } from '../../../core/mrRecon.js';

const F = 1;                                       // the [1.5 T, 3 T] pairs' index: the film is at 3 T

/* Longitudinal magnetisation after a train of pulses TR apart; with an inversion TI before each
   readout (|Mz|, as a magnitude image shows it). */
export const mz = (t1, tr, ti = 0) => (ti ? Math.abs(1 - 2 * Math.exp(-ti / t1) + Math.exp(-tr / t1)) : 1 - Math.exp(-tr / t1));
export const spinEcho = (t1, t2, { tr, te, ti = 0 }) => mz(t1, tr, ti) * Math.exp(-te / t2);
/* One tissue's signal: its water at its own T1 and T2, its fat at fat's (the fast spin echo's T2). */
export function tissueSignal(name, p) {
  const t = TISSUES[name]; if (!t) return 0;
  return t.pd * ((1 - t.ff) * spinEcho(t.t1[F], t.t2[F], p) + t.ff * spinEcho(FAT.t1[F], FAT.t2fse[F], p));
}
/* Every code of a palette: { t } a tissue, { mix: { a: w, b: w } } a partial volume, pd a scale. */
export function codeSignals(codes, p, out = new Float32Array(256)) {
  out.fill(0);
  codes.forEach((c, i) => {
    if (!c) return;
    const mix = c.mix || (c.t ? { [c.t]: 1 } : {});
    let s = 0;
    for (const [n, q] of Object.entries(mix)) s += q * tissueSignal(n, p);
    out[i] = s * (c.pd ?? 1);
  });
  return out;
}
// a picture from layers of codes (each a sample of every pixel) and a code -> signal table
export function render(layers, table, out = new Float32Array(layers[0].length)) {
  const L = layers.length, n = out.length;
  for (let i = 0; i < n; i++) { let s = 0; for (let k = 0; k < L; k++) s += table[layers[k][i]]; out[i] = s / L; }
  return out;
}

// ------------------------------------------------------------------ k-space
/* The 2D transform of an n x n picture (n a power of two), centred: k-space's middle (the zero
   frequency) at (n/2, n/2). The picture is modulated by (-1)^(x+y) first, which moves it there. */
export function toK(img, n) {
  const re = new Float32Array(n * n), im = new Float32Array(n * n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) re[y * n + x] = img[y * n + x] * ((x + y) & 1 ? -1 : 1);
  fft2(re, im, n, false);
  return { re, im, n };
}
/* Back to a picture (its magnitude) from the lines of k-space keep(row) says to keep (null: all),
   weighted by w(kx, ky) if given (kx, ky from the centre, in lines). */
export function fromK(K, { keep = null, w = null, out = new Float32Array(K.n * K.n) } = {}) {
  const { n } = K, re = new Float32Array(n * n), im = new Float32Array(n * n);
  for (let y = 0; y < n; y++) {
    if (keep && !keep(y)) continue;
    for (let x = 0; x < n; x++) {
      const o = y * n + x, g = w ? w(x - n / 2, y - n / 2) : 1;
      re[o] = K.re[o] * g; im[o] = K.im[o] * g;
    }
  }
  fft2(re, im, n, true);
  const s = 1 / (n * n);
  for (let i = 0; i < n * n; i++) out[i] = Math.hypot(re[i], im[i]) * s;
  return out;
}
/* Half way back: the inverse transform along each line only. Left to right it is a picture; up and down it
   is still k-space. colsBack finishes the job, giving the picture. */
export function rowsBack(K) {
  const { n } = K, re = new Float32Array(K.re), im = new Float32Array(K.im);
  for (let y = 0; y < n; y++) fft(re.subarray(y * n, (y + 1) * n), im.subarray(y * n, (y + 1) * n), true);
  return { re, im, n };
}
export function colsBack({ re, im, n }) {
  const r = new Float32Array(n), q = new Float32Array(n), out = new Float32Array(n * n);
  for (let x = 0; x < n; x++) {
    for (let y = 0; y < n; y++) { r[y] = re[y * n + x]; q[y] = im[y * n + x]; }
    fft(r, q, true);
    for (let y = 0; y < n; y++) out[y * n + x] = Math.hypot(r[y], q[y]) / (n * n);
  }
  return out;
}
export function fft2(re, im, n, inverse) {
  const r = new Float32Array(n), q = new Float32Array(n);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) { r[x] = re[y * n + x]; q[x] = im[y * n + x]; }
    fft(r, q, inverse);
    for (let x = 0; x < n; x++) { re[y * n + x] = r[x]; im[y * n + x] = q[x]; }
  }
  for (let x = 0; x < n; x++) {
    for (let y = 0; y < n; y++) { r[y] = re[y * n + x]; q[y] = im[y * n + x]; }
    fft(r, q, inverse);
    for (let y = 0; y < n; y++) { re[y * n + x] = r[y]; im[y * n + x] = q[y]; }
  }
}
// k-space as it is usually shown: the log of its magnitude, 0..1
export function kLog(K) {
  const { n } = K, out = new Float32Array(n * n);
  let hi = 0;
  for (let i = 0; i < n * n; i++) { out[i] = Math.log1p(Math.hypot(K.re[i], K.im[i])); if (out[i] > hi) hi = out[i]; }
  const lo = hi * 0.12;
  for (let i = 0; i < n * n; i++) out[i] = Math.max(0, (out[i] - lo) / (hi - lo));
  return out;
}
/* The stripe pattern one point of k-space stands for: cos(2 pi (kx x + ky y) / n + phase). */
export function wave(n, kx, ky, phase = 0, out = new Float32Array(n * n)) {
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) out[y * n + x] = 0.5 + 0.5 * Math.cos(2 * Math.PI * (kx * x + ky * y) / n + phase);
  return out;
}

// ------------------------------------------------------------------ curves
export const recovery = (t1, t) => 1 - Math.exp(-t / t1);
export const decay = (t2, t) => Math.exp(-t / t2);
export const inversion = (t1, t) => 1 - 2 * Math.exp(-t / t1);
// the TI at which a tissue's recovering magnetisation passes through zero (long TR)
export const nullTI = (t1) => t1 * Math.LN2;
// T1 and T2 at 3 T of a named tissue (fat: its own)
export const relax = (name) => (name === 'fatpure' ? { t1: FAT.t1[F], t2: FAT.t2fse[F] } : { t1: TISSUES[name].t1[F], t2: TISSUES[name].t2[F] });
