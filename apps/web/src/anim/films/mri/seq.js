/* MRI FILM: the spin-echo sequence as arithmetic (unit-tested; nothing of the screen). One repetition,
   0..1 of its picture: what each coil does and when. Each gradient is [start, end, strength]. */
export const RAMP = 0.012;
export const SEQ = {
  rf90: 0.10, rf180: 0.42, echo: 0.74,                                            // the echo as long after the 180 as that is after the 90
  slice: [[0.04, 0.16, 0.7], [0.17, 0.236, -0.7], [0.37, 0.47, 0.7]],            // on with each pulse; after the first, half of it back
  phase: [0.18, 0.28],
  read: [[0.18, 0.306, 0.6], [0.62, 0.86, 0.6]],                                 // half a push first, which the 180 turns round: so the echo peaks mid-recording
};
// a gradient's strength at x, and its area (what it has twisted) up to x
export const trapAt = ([a, b, g], x) => (x <= a || x >= b ? 0 : g * Math.min(1, (x - a) / RAMP, (b - x) / RAMP));
export function areaTo([a, b, g], x) {
  const u = Math.max(0, Math.min(x, b) - a), L = b - a, r = RAMP;
  const s = u < r ? u * u / (2 * r) : u < L - r ? u - r / 2 : L - r - (L - u) ** 2 / (2 * r);
  return g * s;
}
/* How far a column (x from -1 to 1 across the slice) is out of step because of the read gradient; a row (y)
   because of the phase gradient. The 180 turns both over. */
export const readPhase = (x, t) => x * (t < SEQ.rf180 ? areaTo(SEQ.read[0], t) : areaTo(SEQ.read[1], t) - areaTo(SEQ.read[0], 1));
export const blipPhase = (y, t, g) => (t < SEQ.rf180 ? 1 : -1) * y * areaTo([...SEQ.phase, g], t);
// a proton w faster than the rest, t after the 90 with the 180 at half: how far ahead it is
export const ahead = (w, t, half) => (t <= half ? w * t : w * (t - 2 * half));

// scan time, ms: every line waits a TR, `turbo` of them recorded in each; in `passes` groups of slices
export const scanMs = (tr, { lines = 256, turbo = 1, passes = 1 } = {}) => tr * Math.ceil(lines / turbo) * passes;
export const mmss = (ms) => { const s = Math.round(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
export const slicesIn = (tr, each) => Math.floor(tr / each);
