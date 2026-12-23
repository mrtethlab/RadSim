/* THE POWER INJECTOR AS ARITHMETIC: the programme as phases, the pressure it takes to push them, and what
   has gone in at a moment. The terminal (injector.js), the injector in the scan room and the solver
   (hemo.js) all read it from here. Pure: no page, no scene. */

export const BOTTLES = { cm: 500, cm2: 500, nacl: 1000 };        // mL: two of contrast, one of saline
export const LIMITS = [2, 17];                                   // bar, what the pressure limit can be set to
export const GAUGES = { 18: 0.47, 20: 0.4, 22: 0.3, 24: 0.25 };  // the cannula: inner radius, mm

// what each phase is set by: [the parameter, its name, unit, least, most, decimals]
export const FIELDS = {
  delay: [['delay_s', 'Delay', 's', 0, 60, 0]],
  cm: [['volume_ml', 'Volume', 'ml', 1, 200, 0], ['rate_ml_s', 'Flow', 'ml/s', 0.1, 10, 1]],
  cm2: [['volume2_ml', 'Volume', 'ml', 0, 200, 0], ['rate2_ml_s', 'Flow', 'ml/s', 0.1, 10, 1]],
  nacl: [['saline_ml', 'Volume', 'ml', 0, 100, 0], ['saline_rate_ml_s', 'Flow', 'ml/s', 0.1, 10, 1]],
};
export const NAMES = { delay: 'Delay', cm: 'CM', cm2: 'CM', nacl: 'NaCl' };

const prog = (name, volume_ml, rate_ml_s, saline_ml, more = {}) => ({ name, volume_ml, rate_ml_s, volume2_ml: 0, rate2_ml_s: 2, saline_ml, saline_rate_ml_s: more.rate2_ml_s && more.volume2_ml ? more.rate2_ml_s : rate_ml_s, delay_s: 0, ...more });
export const PROGRAMS = [
  prog('CTA aorta', 80, 5, 40), prog('Pulmonary embolism', 60, 5, 40), prog('Coronary CTA', 65, 5.5, 50), prog('Head and neck CTA', 60, 4.5, 40),
  prog('Abdomen, portal venous', 100, 3, 30), prog('Liver, three phases', 110, 4.5, 40), prog('Trauma, split bolus', 65, 2, 20, { volume2_ml: 35, rate2_ml_s: 3.5 }), prog('Test bolus', 20, 5, 40),
];
export const PROGRAM_KEYS = ['volume_ml', 'rate_ml_s', 'volume2_ml', 'rate2_ml_s', 'saline_ml', 'saline_rate_ml_s', 'delay_s'];

/* The pressure in the line: Poiseuille through 2.5 m of tubing and the cannula, the agent at body
   temperature. The radius counts to the fourth power, so the cannula matters most. */
const ETA = [[0, 0.0007], [240, 0.003], [300, 0.0049], [350, 0.008], [400, 0.012]];
export function viscosity(conc) {
  const i = Math.max(1, ETA.findIndex(([c]) => conc <= c)), [a, b] = [ETA[i - 1], ETA[i]], f = Math.min(1, (conc - a[0]) / (b[0] - a[0]));
  return conc >= 400 ? 0.012 : a[1] + (b[1] - a[1]) * f;
}
export function pressureBar(rate, conc, gauge = 20) {
  const seg = (L, r) => 8 * viscosity(conc) * L * rate * 1e-6 / (Math.PI * r ** 4);
  return (seg(2.5, 0.75e-3) + seg(0.032, (GAUGES[gauge] || 0.4) * 1e-3)) / 1e5;
}
// the fastest an agent can go without passing the limit
export const fastest = (conc, { limit = 17, gauge = 20 } = {}) => limit / pressureBar(1, conc, gauge);

/* The programme as it will run: [{ kind, t (seconds), ml, rate, set (the rate asked for), conc, bar }].
   A rate the pressure limit will not allow is slowed to the one it will, and takes longer. Every phase is
   there even when empty, so that it can be given a volume. */
export function phases(P, pump = {}) {
  const row = (kind, ml, set, conc) => { const rate = Math.min(Math.max(set, 0.1), fastest(conc, pump)); return { kind, ml, set, rate, conc, t: ml / rate, bar: pressureBar(rate, conc, pump.gauge) }; };
  return [{ kind: 'delay', t: P.delay_s || 0, ml: 0, rate: 0, set: 0, conc: 0, bar: 0 }, row('cm', P.volume_ml, P.rate_ml_s, P.conc_mgi_ml), row('cm2', P.volume2_ml || 0, P.rate2_ml_s || 0.1, P.conc_mgi_ml), row('nacl', P.saline_ml || 0, P.saline_rate_ml_s || 0.1, 0)];
}
export const seconds = (ph) => ph.reduce((a, p) => a + p.t, 0);
export const slowed = (ph) => ph.find((p) => p.ml > 0 && p.rate < p.set - 0.05);

/* What the injector is doing t seconds after START (null: not started), ended early at `cut`.
   { kind: the phase, i, on: something is flowing, over, rate, f: 0..1 of the whole, given: { cm, cm2, nacl } } */
export function stateAt(ph, t, cut = Infinity) {
  const total = seconds(ph), given = { cm: 0, cm2: 0, nacl: 0 }; let left = Math.min(t ?? 0, cut), at = null;
  ph.forEach((p, i) => { const d = Math.max(0, Math.min(left, p.t)); if (p.ml) given[p.kind] += d * p.rate; if (!at && t != null && left < p.t) at = { kind: p.kind, i, rate: p.rate }; left -= p.t; });
  const over = t != null && (t >= total || t >= cut); if (over) at = null;
  return { kind: at?.kind ?? null, i: at?.i ?? -1, rate: at?.rate ?? 0, on: !!at && at.kind !== 'delay', over, f: t == null ? 0 : Math.min(t, cut, total) / Math.max(total, 0.1), given };
}
// the pressure over the injection, every 0.1 s: it takes about half a second to build and to fall
export function pressureTrace(ph, span = seconds(ph) + 3) {
  const out = new Float32Array(Math.ceil(span * 10) + 1); let p = 0, i = 0, end = ph[0].t;
  for (let n = 0; n < out.length; n++) { const t = n / 10; while (i < ph.length && t >= end) end += ph[++i]?.t ?? Infinity; p += ((ph[i]?.bar ?? 0) - p) * (1 - Math.exp(-0.1 / 0.45)); out[n] = p; }
  return out;
}
/* The programme for the solver: the rates as they will run, and where it was stopped. */
export function toSolve(P, pump, cut = null) {
  const [, a, b, c] = phases(P, pump); return { ...P, rate_ml_s: a.rate, rate2_ml_s: b.rate, saline_rate_ml_s: c.rate, stop_s: cut };
}
export const clock = (s) => { const t = Math.max(0, Math.floor(s || 0)); return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`; };
export const iodineG = (P) => (P.volume_ml + (P.volume2_ml || 0)) * P.conc_mgi_ml / 1000;
