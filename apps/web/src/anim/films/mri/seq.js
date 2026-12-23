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
export const trapAt = ([a, b, g], x, r = RAMP) => (x <= a || x >= b ? 0 : g * Math.min(1, (x - a) / r, (b - x) / r));
export function areaTo([a, b, g], x, r = RAMP) {
  const u = Math.max(0, Math.min(x, b) - a), L = b - a;
  const s = u < r ? u * u / (2 * r) : u < L - r ? u - r / 2 : L - r - (L - u) ** 2 / (2 * r);
  return g * s;
}
/* How far a column (x from -1 to 1 across the slice) is out of step because of the read gradient; a row (y)
   because of the phase gradient. The 180 turns both over. */
export const readPhase = (x, t) => x * (t < SEQ.rf180 ? areaTo(SEQ.read[0], t) : areaTo(SEQ.read[1], t) - areaTo(SEQ.read[0], 1));
export const blipPhase = (y, t, g) => (t < SEQ.rf180 ? 1 : -1) * y * areaTo([...SEQ.phase, g], t);
// a proton w faster than the rest, t after the 90 with the 180 at half: how far ahead it is
export const ahead = (w, t, half) => (t <= half ? w * t : w * (t - 2 * half));

/* Turbo spin echo, one repetition 0..1: a 90, then four 180s, an echo after each. The phase gradient pushes
   after every 180, by a different amount each time, and as much the other way once the echo is read: so the
   next 180 finds the rows untwisted, and the next push sets a line of its own. */
export const TSE = (() => {
  const n = 4, gap = 0.215, rf90 = 0.04, rf180 = Array.from({ length: n }, (_, i) => rf90 + gap * (i + 0.5)), echo = rf180.map((c) => c + gap / 2);
  return { n, gap, rf90, rf180, echo, pre: [0.07, 0.116, 0.6], read: echo.map((c) => [c - 0.04, c + 0.04, 0.6]), push: rf180.map((c) => [c + 0.024, c + 0.056]), undo: echo.map((c) => [c + 0.05, c + 0.082]) };
})();
// the line of k-space echo e of repetition tr writes, of `lines`: each echo has a band of its own, one line further
// on every TR, from the band's middle round to it again (so no push of the first TR is too small to see)
export const tseLine = (tr, e, lines) => { const m = lines / TSE.n; return e * m + (tr + m / 2) % m; };
// the push that sets a line: the strongest one way for the first, the other way for the last
export const pushFor = (line, lines) => 1 - 2 * line / (lines - 1);
// the phase gradient's strength at x, and the twist standing at x, for the lines of this repetition
export const tsePhase = (x, pushes) => pushes.reduce((s, g, i) => s + trapAt([...TSE.push[i], g], x) - trapAt([...TSE.undo[i], g], x), 0);
export const tseTwist = (x, pushes) => pushes.reduce((s, g, i) => s + areaTo([...TSE.push[i], g], x) - areaTo([...TSE.undo[i], g], x), 0) / areaTo([...TSE.push[0], 1], 1);

/* Echo-planar, one shot 0..1: a pulse, one push of each gradient to k-space's corner, then the frequency
   gradient back and forth, an echo each way, a small push of the phase gradient at every turn. */
export const EPI = (() => {
  const n = 16, r = 0.008, t0 = 0.13, L = 0.053, g = 0.8, blip = 0.45, w = 0.016, area = g * (L - r), step = blip * (w - r), P = [0.06, 0.112], pl = P[1] - P[0] - r;
  const read = Array.from({ length: n }, (_, i) => [t0 + i * L, t0 + (i + 1) * L, i % 2 ? -g : g]), blips = read.slice(1).map(([a]) => [a - w / 2, a + w / 2, blip]);
  return { n, r, rf: 0.03, t0, L, area, step, end: t0 + n * L, read, blips, preX: [...P, -area / 2 / pl], preY: [...P, -step * (n - 1) / 2 / pl] };
})();
const sum = (list, f, x) => list.reduce((s, q) => s + f(q, x, EPI.r), 0);
export const epiRead = (x) => sum([EPI.preX, ...EPI.read], trapAt, x);
export const epiPhase = (x) => sum([EPI.preY, ...EPI.blips], trapAt, x);
// where in k-space the signal is at x: across -0.5..0.5, and down in lines 0..n-1 (the areas so far)
export const epiAt = (x) => [sum([EPI.preX, ...EPI.read], areaTo, x) / EPI.area, sum([EPI.preY, ...EPI.blips], areaTo, x) / EPI.step + (EPI.n - 1) / 2];

// scan time, ms: every line waits a TR, `turbo` of them recorded in each; in `passes` groups of slices
export const scanMs = (tr, { lines = 256, turbo = 1, passes = 1 } = {}) => tr * Math.ceil(lines / turbo) * passes;
export const mmss = (ms) => { const s = Math.round(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
export const slicesIn = (tr, each) => Math.floor(tr / each);
