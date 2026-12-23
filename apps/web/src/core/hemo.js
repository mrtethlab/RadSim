/* THE BOLUS THROUGH THE CIRCULATION: from what the injector is told to the iodine in every vessel and
   organ, second by second. The same model as the compute service's (services/compute/app/
   contrast_solver.py, where each choice is explained and referenced), so any injection can be solved in
   the browser: each vessel a line that carries and spreads the bolus, the heart, lungs and arm mixing
   chambers, each organ two compartments, and the loop closed. Pure: no page, no scene. */
const NS_OUT = 64;                                               // places kept along a vessel
const GFR = 2;                                                   // mL/s, the only way iodine leaves
/* Where the needle is. An arterial site crosses the limb before it can return: a bed that smears it and a
   run that delays it. */
export const SITES = { basilic: {}, central: {}, radial: { bed: 80, delay: 5, base: 1.2, join: 'svc' }, femoral: { bed: 150, delay: 8, base: 3.5, join: 'ivc' } };
// name, share of cardiac output, blood mL, interstitium mL, exchange mL/s, portal share, whole mL, material
const ORGANS = [['liver', 0.065, 300, 300, 15, 0.2, 1500, 11], ['spleen', 0.035, 55, 40, 6, 0, 200, 12], ['kidney', 0.19, 90, 150, 25, 0, 300, 13], ['pancreas', 0.01, 12, 25, 8, 0, 100, 14]];
const HEAD_ARM = 0.19, GUT = 0.2, LOWER = 0.31, SUB_F = 0.15, CAR_F = 0.35;

// the programme as phases of [seconds, mL/s, mgI/mL], after the start delay
export function phasesOf(P) {
  return [[P.volume_ml, P.rate_ml_s, P.conc_mgi_ml], [P.volume2_ml || 0, P.rate2_ml_s || 0, P.conc_mgi_ml], [P.saline_ml || 0, P.saline_rate_ml_s || 0, 0]]
    .filter(([v, r]) => v > 0 && r > 0).map(([v, r, c]) => [v / r, r, c]);
}

const median = (a) => { const s = Float64Array.from(a.filter((v) => v > 0)).sort(), n = s.length; return n ? (n % 2 ? s[n >> 1] : (s[n / 2 - 1] + s[n / 2]) / 2) : 1; };
/* A vessel: carried by tracing each place back to where its blood was, spread by an implicit step. Both
   are stable at any step, and both depend only on the flow, so they are worked out once. */
class Line {
  constructor(lengthMM, areaMM2, scale) {
    const a = areaMM2.map((v) => v / 100 * scale * scale), med = median(a), n = this.n = a.length;
    this.area = Float64Array.from(a, (v) => Math.max(0.5 * med, Math.min(3 * med, v))); this.dx = lengthMM / 10 / n;
    this.c = new Float64Array(n); this.s = new Float64Array(n);
  }
  flow(q, dt) {
    const { n, dx, area } = this, D = Float64Array.from(area, (A) => q / A * Math.sqrt(A / Math.PI)), r = dt / (dx * dx);
    this.i0 = new Int32Array(n); this.w = new Float64Array(n);
    for (let i = 0; i < n; i++) { const x = i - q / area[i] * dt / dx, f = Math.floor(x); this.i0[i] = f; this.w[i] = x - f; }
    // (I - dt L) c = c*, as the two sweeps of its factors
    const up = new Float64Array(n), lo = this.lo = new Float64Array(n), dg = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const P = i < n - 1 ? 0.5 * (D[i] * area[i] + D[i + 1] * area[i + 1]) / area[i] : 0, M = i ? 0.5 * (D[i - 1] * area[i - 1] + D[i] * area[i]) / area[i] : 0;
      up[i] = -r * P; lo[i] = -r * M; dg[i] = 1 + r * (P + M);
    }
    this.cp = new Float64Array(n); this.inv = new Float64Array(n);
    for (let i = 0; i < n; i++) { const m = dg[i] - (i ? lo[i] * this.cp[i - 1] : 0); this.inv[i] = 1 / m; this.cp[i] = up[i] / m; }
  }
  step(cin) {
    const { n, c, s, i0, w, lo, cp, inv } = this; let prev = 0;
    for (let i = 0; i < n; i++) { const a = i0[i], u = a < 0 ? cin : c[a], b = a + 1, v = b < 0 ? cin : c[b < n ? b : n - 1]; prev = (u + w[i] * (v - u) - lo[i] * prev) * inv[i]; s[i] = prev; }
    c[n - 1] = Math.max(0, s[n - 1]); let x = s[n - 1];
    for (let i = n - 2; i >= 0; i--) { x = s[i] - cp[i] * x; c[i] = x > 0 ? x : 0; }
  }
  get out() { return this.c[this.n - 1]; }
  mass() { let m = 0; for (let i = 0; i < this.n; i++) m += this.c[i] * this.area[i]; return m * this.dx; }
}
class Mixer { constructor(v) { this.v = v; this.c = 0; } step(dt, mgi, q) { this.c = Math.max(0, this.c + dt * (mgi - q * this.c) / this.v); } }
class Bed {
  constructor(f, iv, ees, ps, portal = 0, total = iv + ees) { Object.assign(this, { f, iv, ees, ps, portal, total, c: 0, e: 0 }); }
  step(dt, q, ca, gfr = 0, qp = 0, cp = 0) { const x = this.ps * (this.c - this.e), c = this.c + dt * (q * ca + qp * cp - (q + qp + gfr) * this.c - x) / this.iv; this.e = Math.max(0, this.e + dt * x / this.ees); this.c = Math.max(0, c); }
  mean() { return (this.c * this.iv + this.e * this.ees) / this.total; }
  mass() { return this.c * this.iv + this.e * this.ees; }
}

/* vessels: the model's own (<name>.vessels.json). P: the injector's and the patient's numbers, as S.contrast
   .params holds them. Returns the timeline the renderer reads (core/contrast.js): one sample a second. */
export function solveBolus(vessels, P, { seconds = 90, dt = 0.01 } = {}) {
  const M = vessels.vessels, sc = P.vessel_scale || 1, line = (m) => new Line(m.lengthMM, m.areaMM2, sc);
  const V = {}; for (let k = 30; k <= 46; k++) if (M[k]) V[k] = line(M[k]);
  for (const [k, n] of [[29, 'aorta'], [30, 'pulmonary artery'], [31, 'pulmonary vein'], [32, 'superior vena cava'], [33, 'inferior vena cava']]) if (!M[k]) throw new Error(`this model cannot carry contrast: no ${n}`);
  // the aorta in two, at the arch, where its branches leave
  const am = M[29], cut = Math.max(4, Math.floor(am.areaMM2.length / 8)), fr = cut / am.areaMM2.length;
  const prox = line({ lengthMM: am.lengthMM * fr, areaMM2: am.areaMM2.slice(0, cut) }), dist = line({ lengthMM: am.lengthMM * (1 - fr), areaMM2: am.areaMM2.slice(cut) });
  const CO = (P.cardiac_output_l_min || 5) * 1000 / 60, BV = P.blood_volume_ml || 5000, qArmR = 0.03 * CO;
  const right = new Mixer(150), lungs = new Mixer(150), left = new Mixer(150), arm = new Mixer(30);
  const upper = new Bed(HEAD_ARM, 0.12 * BV, 3000, 5), gut = new Bed(GUT, 0.14 * BV, 1500, 4), lower = new Bed(LOWER, 0.16 * BV, 4500, 8);
  const ps = Math.min(2, Math.max(0.05, P.perfusion_scale ?? 1)), organs = ORGANS.map((o) => new Bed(o[1] * ps, o[2], o[3], o[4], o[5], o[6])), kidney = organs[2];
  const shift = ORGANS.reduce((a, o) => a + o[1], 0) * (ps - 1), qUp = HEAD_ARM * CO, qLow = (LOWER - shift) * CO;
  const key = SITES[P.site] ? P.site : 'basilic', site = SITES[key], viaArm = key === 'basilic' || key === 'radial';
  const qSvc = qUp + (viaArm ? P.rate_ml_s : 0), qIvc = qLow + (site.join === 'ivc' ? P.rate_ml_s : 0), qDir = Math.max(0, qUp - qArmR), qApp = 0.05 * CO;
  const Q = { 30: CO, 31: CO, 32: qSvc, 33: qIvc, 34: GUT * CO, 35: 0.5 * qUp, 36: SUB_F * qUp, 37: SUB_F * qUp, 38: CAR_F * qUp, 39: CAR_F * qUp, 40: 0.5 * qDir, 41: 0.5 * qDir, 42: qApp, 43: 0.5 * qLow, 44: 0.5 * qLow, 45: 0.5 * qLow, 46: 0.5 * qLow };
  for (const k in V) V[k].flow(Math.max(Q[k], 1e-6), dt);
  prox.flow(CO, dt); dist.flow(Math.max(CO - qUp, 1e-6), dt);
  const limb = site.bed ? new Mixer(site.bed) : null, run = limb ? new Float64Array(Math.round(site.delay / dt)) : null; let ri = 0;

  const phases = phasesOf(P), t0 = P.delay_s || 0, stop = P.stop_s ?? Infinity, at = (t) => { let u = t - t0; if (u < 0 || t >= stop) return null; for (const p of phases) { if (u < p[0]) return p; u -= p[0]; } return null; };
  const nT = seconds + 1, every = Math.round(1 / dt), steps = Math.ceil(seconds / dt), frames = new Map(), org = new Map(), ch = { right: new Float32Array(nT), left: new Float32Array(nT), renal: new Float32Array(nT) };
  const names = Object.keys(V).map(Number); for (const k of [29, ...names]) frames.set(k, new Float32Array(nT * NS_OUT)); for (const o of ORGANS) org.set(o[7], new Float32Array(nT)); org.set(15, new Float32Array(nT));
  const nA = prox.n + dist.n, aortaAt = (i) => (i < prox.n ? prox.c[i] : dist.c[i - prox.n]);
  const keep = (n) => {
    for (const [k, f] of frames) { const N = k === 29 ? nA : V[k].n, c = k === 29 ? aortaAt : (i) => V[k].c[i]; for (let j = 0; j < NS_OUT; j++) { const x = j / (NS_OUT - 1) * (N - 1), a = Math.min(N - 2, Math.floor(x)), w = x - a; f[n * NS_OUT + j] = c(a) * (1 - w) + c(a + 1) * w; } }
    ORGANS.forEach((o, i) => { org.get(o[7])[n] = organs[i].mean(); }); ch.right[n] = right.c; ch.left[n] = left.c; ch.renal[n] = kidney.c; org.get(15)[n] = (right.c + left.c) / 2;
  };
  let injected = 0, excreted = 0;
  for (let k = 0; k <= steps; k++) {
    const p = at(k * dt), qInj = p ? p[1] : 0, flux = p ? p[1] * p[2] : 0; let limbFlux = 0;
    if (limb) { const q = qInj + site.base; limb.step(dt, flux, q); limbFlux = run[ri]; run[ri] = limb.c * q; ri = (ri + 1) % run.length; }
    const qArm = qArmR + (viaArm ? qInj : 0); arm.step(dt, (key === 'basilic' ? flux : site.join === 'svc' ? limbFlux : 0) + qArmR * upper.c, qArm);
    let ret = 0; for (const v of [40, 41]) { if (V[v]) V[v].step(upper.c); ret += (V[v] ? V[v].out : upper.c) * 0.5 * qDir; }
    V[32].step((arm.c * qArm + ret) / qSvc);
    let ven = site.join === 'ivc' ? limbFlux : 0; for (const v of [45, 46]) { if (V[v]) V[v].step(lower.c); ven += (V[v] ? V[v].out : lower.c) * 0.5 * qLow; }
    V[33].step(ven / qIvc); V[34]?.step(gut.c);
    let rh = V[32].out * qSvc + (key === 'central' ? flux : 0) + V[33].out * qIvc; for (const o of organs) rh += o.c * (o.f + o.portal) * CO;
    right.step(dt, rh, CO); V[30].step(right.c); lungs.step(dt, V[30].out * CO, CO); V[31].step(lungs.c);
    if (V[42]) { left.step(dt, V[31].out * CO + V[42].out * qApp, CO + qApp); V[42].step(left.c); } else left.step(dt, V[31].out * CO, CO);
    prox.step(left.c); const arch = prox.out; V[35]?.step(arch); const bct = V[35] ? V[35].out : arch; let art = 0;
    for (const [v, f, c] of [[36, SUB_F, bct], [37, SUB_F, arch], [38, CAR_F, bct], [39, CAR_F, arch]]) { if (V[v]) V[v].step(c); art += (V[v] ? V[v].out : c) * f * qUp; }
    upper.step(dt, qUp, art / qUp); dist.step(arch); const ao = dist.out, por = V[34] ? V[34].out : gut.c;
    for (const o of organs) o.step(dt, o.f * CO, ao, o === kidney ? GFR : 0, o.portal * CO, por);
    gut.step(dt, GUT * CO, ao);
    let il = 0; for (const v of [43, 44]) { if (V[v]) V[v].step(ao); il += (V[v] ? V[v].out : ao) * 0.5 * qLow; } lower.step(dt, qLow, il / qLow);
    injected += flux * dt; excreted += GFR * kidney.c * dt; if (k % every === 0) keep(k / every);
  }
  let stored = 0; for (const v of [...Object.values(V), prox, dist]) stored += v.mass(); for (const m of [right, lungs, left, arm, limb]) if (m) stored += m.c * m.v; if (run) for (const f of run) stored += f * dt; for (const b of [...organs, upper, gut, lower]) stored += b.mass();
  return { nS: NS_OUT, nT, times: Array.from({ length: nT }, (_, i) => i), vessels: frames, organs: org, chambers: ch, audit: { injected, excreted, stored, error: (stored + excreted - injected) / Math.max(injected, 1e-9) } };
}
