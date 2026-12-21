/* ============================================================================
   THE SOUND OF A SCAN — worked out from the gradients, not recorded.

   The noise is the gradient coil. Every time its current changes, the wires push against the main
   field (Lorentz force: current x field), the former flexes and the whole barrel rings. So the
   sound of a sequence IS its gradient timing: a spin echo thumps once a slice, a fast spin echo
   knocks at its echo spacing, a fast gradient echo buzzes at 1 / TR, and an echo-planar readout,
   swinging the gradient back and forth at a kilohertz or so, is a loud pure tone. Louder with the
   field and with the gradient's strength.

   events()   the gradient switches of a stretch of the sequence: [ms, size, axis]
   render()   those as impulses on the barrel's resonances -> samples, and a level in dB(A)
   Both pure: the player (src/mriAudio.js) loops the result.
   ============================================================================ */
import { derive } from './mrSequence.js';

/* The coil's modes, Hz, with how sharply each rings (Q) and how loud it is on each axis (x and y
   gradients bend the barrel, z breathes it), measured spectra being a few broad peaks between 500
   Hz and 2.5 kHz over a duller body of sound below. */
const MODES = [
  { f: 92, q: 3.0, g: [0.55, 0.50, 0.95] }, { f: 215, q: 4.5, g: [0.50, 0.45, 0.62] }, { f: 372, q: 7, g: [0.55, 0.62, 0.50] },
  { f: 588, q: 13, g: [0.95, 0.85, 0.42] }, { f: 742, q: 16, g: [0.62, 0.95, 0.30] }, { f: 1046, q: 20, g: [0.90, 0.80, 0.72] },
  { f: 1318, q: 22, g: [0.55, 0.62, 1.00] }, { f: 1790, q: 24, g: [0.42, 0.36, 0.52] }, { f: 2460, q: 24, g: [0.22, 0.26, 0.30] },
];
const AX = { read: 0, phase: 1, slice: 2 };

/* The switches of `span` ms. Sizes are gradient steps in mT/m, signed. Returns { ev, period }: the
   stretch is a whole number of the sequence's own periods, so it loops without a seam. */
export function events(p, b0 = 3, spanMs = 2400) {
  const d = derive(p, b0), ev = [], G = (bw, base, fov) => bw * base / (42.577e6 * fov / 1000) * 1000;    // mT/m
  const gr = G(p.bw, p.base, p.fov), gs = p.thk ? Math.min(28, 1600 / (42.577 * p.thk)) : 8, gp = Math.min(20, gr * 1.1);
  const step = (t, g, ax) => { ev.push([t, g, ax], [t + 0.12, g * 0.6, ax]); };       // a ramp: two pushes a tenth of a ms apart
  const pulse = (t, len, g, ax) => { step(t, g, ax); step(t + len, -g, ax); };
  const slicePulse = (t, g = gs) => { pulse(t, 2.4, g, 2); pulse(t + 2.5, 1.0, -g * 0.8, 2); };
  let period, count;
  if (p.type === 'tse' || p.type === 'haste' || p.type === 'se') {
    const etl = p.type === 'se' ? 1 : d.etl, esp = p.type === 'se' ? p.te : d.esp;
    const fat = p.fatsat === 'fs' || p.fatsat === 'spair';
    const nSl = Math.ceil(p.slices / d.conc);
    period = p.type === 'haste' ? Math.min(p.tr, 1600) : Math.max(d.tSlice + 1, p.tr / nSl);
    if (p.ti && nSl > 1) period = Math.max(d.tSlice + 12, p.tr / nSl);
    count = Math.max(1, Math.round(spanMs / period));
    for (let k = 0; k < count; k++) {
      let t = k * period + 1;
      if (p.ti) { slicePulse(t, gs * 0.6); t += 11; }
      if (fat) { pulse(t + 5, 3, 18, 2); pulse(t + 5, 3, 18, 0); t += 11; }
      if (p.sats) { slicePulse(t, gs * 0.7); pulse(t + 4, 2.6, 16, 1); t += 8; }
      slicePulse(t); pulse(t + 3, d.read * 0.5, gr, 0);
      for (let e = 0; e < etl; e++) {
        const c = t + 1.3 + (e + 0.5) * esp;                                           // the refocusing pulse, between its crushers
        pulse(c - 2.3, 1.0, 20, 2); pulse(c - 1.2, 2.4, gs * 0.8, 2); pulse(c + 1.3, 1.0, 20, 2);
        const r = c + esp / 2 - d.read / 2, ph = gp * (1 - 2 * ((e * 0.618 + k * 0.37) % 1));
        pulse(r - 1.0, 0.8, ph, 1); pulse(r, d.read, gr, 0); pulse(r + d.read + 0.2, 0.8, -ph, 1);
      }
      pulse(t + etl * esp + 3, 2.2, 22, 2);
    }
  } else if (p.type === 'epi') {
    const nSl = p.slices, tone = d.etl;
    period = Math.max(d.tSlice, p.tr / nSl); count = Math.max(1, Math.round(spanMs / period));
    const diff = Math.max(...(p.b || [0])) > 0 ? 38 : 0;
    for (let k = 0; k < count; k++) {
      let t = k * period + 1;
      pulse(t + 4, 3, 20, 2); pulse(t + 4, 3, 20, 1); t += 11; slicePulse(t);
      if (diff) for (const s of [0, 1]) { const w = p.te * 0.26, a = t + 5 + s * (w + 9); for (const x of [0, 1, 2]) if (x === k % 3 || k % 4 === 3) pulse(a, w, diff, x); }
      slicePulse(t + p.te / 2, gs * 0.8);
      const r0 = t + p.te - tone * d.esp * 0.4;
      for (let e = 0; e < tone; e++) { const s = e & 1 ? -1 : 1; pulse(r0 + e * d.esp, d.esp - 0.13, s * gr * 1.1, 0); pulse(r0 + e * d.esp - 0.05, 0.1, gp * 0.25, 1); }
      pulse(r0 + tone * d.esp + 1, 3, 24, 2);
    }
  } else if (p.type === 'mprage') {
    // the inversion, a silence, then the whole partition train: a buzz that comes and goes
    period = p.tr; count = Math.max(1, Math.round(spanMs / period));
    for (let k = 0; k < count; k++) {
      const t0 = k * period + 2; pulse(t0 + 9, 4, 22, 2); pulse(t0 + 9, 4, 22, 0);
      const s = t0 + p.ti - d.etd / 2;
      for (let e = 0; e < d.etl; e++) { const t = s + e * d.esp; pulse(t, 1.2, 9, 2); pulse(t + 1.3, 0.8, gp * (1 - 2 * ((e / d.etl) % 1)), 1); pulse(t + 1.3, 0.8, -gr, 0); pulse(t + 2.1, Math.min(d.read, d.esp - 2.6), gr, 0); }
    }
  } else {
    // gradient echoes: everything once a TR (or once a slice, where they are interleaved)
    const nSl = p.type === 'gre' && !p.sequential ? Math.ceil(p.slices / d.conc) : 1;
    period = p.tr / nSl; count = Math.max(4, Math.round(spanMs / period));
    const fat = p.fatsat === 'spair' || p.fatsat === 'fs';
    for (let k = 0; k < count; k++) {
      const t = k * period, ph = gp * (1 - 2 * ((k * 0.031) % 1)), a = p.type === 'gre' ? gs * 0.8 : 12;
      if (fat && k % 40 === 0) pulse(t, 2.5, 20, 2);
      pulse(t, 0.9, a, 2); pulse(t + 0.95, 0.5, -a * 0.8, 2); pulse(t + 0.95, 0.5, ph, 1); pulse(t + 0.95, 0.5, -gr, 0);
      const r = Math.max(t + 1.5, t + 0.5 + p.te - d.read / 2); pulse(r, Math.min(d.read, period - 1.7), gr, 0);
      if (p.type !== 'trufi') pulse(t + Math.min(period - 0.7, p.te + d.read / 2 + 0.6), 0.6, 18, 2);
      else pulse(t + period - 0.6, 0.5, -a * 0.8, 2);
    }
  }
  return { ev, period, span: period * count, d };
}

/* The barrel rung by those switches. rate: samples a second. Returns { data, rate, seconds, db }. */
export function render(p, b0 = 3, { rate = 22050, spanMs = 2400 } = {}) {
  const { ev, span } = events(p, b0, spanMs), n = Math.max(1, Math.round(span / 1000 * rate)), out = new Float64Array(n);
  const drive = [0, 1, 2].map(() => new Float64Array(n));
  for (const [t, g, ax] of ev) {
    const s = t / 1000 * rate, i = Math.floor(s), f = s - i;                              // between two samples: a switch is not on the clock
    const a = ((i % n) + n) % n; drive[ax][a] += g * (1 - f); drive[ax][(a + 1) % n] += g * f;
  }
  for (const m of MODES) {
    // a two-pole resonator, run round twice so that the ring of the end carries into the start
    const w = 2 * Math.PI * m.f / rate, r = Math.exp(-w / (2 * m.q)), a1 = 2 * r * Math.cos(w), a2 = -r * r, b = Math.sin(w) * r;
    let y1 = 0, y2 = 0;
    for (let pass = 0; pass < 2; pass++) for (let i = 0; i < n; i++) {
      const x = drive[0][i] * m.g[0] + drive[1][i] * m.g[1] + drive[2][i] * m.g[2], y = x * b + a1 * y1 + a2 * y2;
      y2 = y1; y1 = y; if (pass) out[i] += y;
    }
  }
  let e = 0, pk = 0; for (let i = 0; i < n; i++) { e += out[i] * out[i]; pk = Math.max(pk, Math.abs(out[i])); }
  const rms = Math.sqrt(e / n) * b0 / 3, db = 20 * Math.log10(Math.max(1e-6, rms)) + REF_DB;
  const data = new Float32Array(n); for (let i = 0; i < n; i++) data[i] = Math.tanh(1.15 * out[i] / (pk || 1));
  return { data, rate, seconds: n / rate, db, rms };
}
// set so that a 3 T diffusion EPI sits near 113 dB(A), where scanners of that class are measured
const REF_DB = 73;

/* The cold head: the helium refrigerator's piston, a chirp a little over once a second, day and
   night, scan or no scan. */
export function coldHead(rate = 22050) {
  const T = 1 / 1.17, n = Math.round(T * rate), out = new Float32Array(n); let a = 7 >>> 0, lp = 0, lp2 = 0;
  const noise = () => { a = (Math.imul(a, 1664525) + 1013904223) >>> 0; return a / 2147483648 - 1; };
  for (let i = 0; i < 2 * n; i++) {
    const t = (i % n) / rate; let v = 0;
    for (const [at, amp, f, dur] of [[0.02, 1, 1250, 0.10], [0.44, 0.62, 860, 0.13]]) {
      const u = t - at; if (u > 0 && u < dur * 4) v += amp * Math.exp(-u / dur * 2.6) * (0.75 * noise() + 0.35 * Math.sin(2 * Math.PI * f * u * (1 - 0.6 * u)));
    }
    lp += 0.28 * (v - lp); lp2 += 0.05 * (lp - lp2); if (i >= n) out[i - n] = 0.9 * (lp - lp2) + 0.02 * Math.sin(2 * Math.PI * 58.5 * (i - n) / rate);
  }
  return { data: out, rate, seconds: n / rate };
}
