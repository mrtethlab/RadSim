/* CT FILM: a contrast bolus as arithmetic (unit-tested; nothing of the screen). What the aorta does with an
   injection: the flow of iodine into the vein, spread out by the trip through the heart and lungs, and
   the contrast that comes round again. A faster injection makes a taller, earlier, shorter peak; a
   larger one a taller, later, longer one. Typical adult values. */
const ARRIVE = 9, PEAK = 15, SHAPE = 3, PER_RATE = 62, PER_ML = 1.05, DEAD = 30;          // s, s, -, HU per mL/s, HU per mL gone round, mL from the needle to the chest
const gv = (t) => { if (t <= ARRIVE) return 0; const x = (t - ARRIVE) / (PEAK - ARRIVE); return x ** SHAPE * Math.exp(SHAPE * (1 - x)); };
const AREA = (() => { let s = 0; for (let t = 0; t < 120; t += 0.05) s += gv(t) * 0.05; return s; })();
export const DEAD_ML = DEAD;
/* What reaches the chest: the injection, less what is left lying in the arm vein unless saline follows it
   (`saline` mL, at the same rate). */
export const reaches = ({ ml, saline = 40 }) => ml - Math.max(0, Math.min(ml, DEAD) - saline);
// the aorta's rise (HU) t seconds after an injection of ml at rate begins
export function aorta(t, { ml = 100, rate = 4, saline = 40 } = {}) {
  const T = reaches({ ml, saline }) / rate, dt = 0.25; let s = 0;
  for (let u = 0; u < T; u += dt) { const w = Math.min(dt, T - u); s += gv(t - u - w / 2) * w; }
  const got = Math.max(0, Math.min(T, t - 22)) * rate;                               // gone once round and mixed
  return PER_RATE * rate * s / AREA + PER_ML * got * (t > 22 ? 1 - Math.exp(-(t - 22) / 12) : 0);
}
// its highest point: { t, hu }, and how long it stays over a level
export function peak(inj) { let b = { t: 0, hu: 0 }; for (let t = 0; t < 90; t += 0.25) { const hu = aorta(t, inj); if (hu > b.hu) b = { t, hu }; } return b; }
export function above(level, inj) { let a = null, z = null; for (let t = 0; t < 120; t += 0.25) if (aorta(t, inj) >= level) { a ??= t; z = t; } else if (a != null) break; return a == null ? [0, 0] : [a, z]; }
/* What lies along the line and the arm vein, x mL downstream of the syringe, once the parts so far have
   been injected: [['saline', 20], ['contrast', 100], ...]. 'blood' beyond the front. */
export function fluidAt(x, parts) { let v = 0; for (let i = parts.length - 1; i >= 0; i--) { v += parts[i][1]; if (x < v) return parts[i][0]; } return 'blood'; }
