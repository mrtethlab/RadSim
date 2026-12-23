/* ============================================================================
   THE CONTRAST INJECTOR: its terminal, its clock, and the bolus it sends
   ============================================================================
   A 12-inch touch screen in a window of its own, over the room or over a scanner's console: it is a
   separate machine from another maker, so it looks the same with either. Three pages (programs, the
   injection, settings) and a keypad for a phase's numbers. The arithmetic is core/injector.js.

   What it is told goes to the solver (hemo-worker.js), which answers in about a fifth of a second, so
   the enhancement follows every change. The scan delay is not a number to set here: START runs the clock,
   and an image shows what the bolus had reached when it was taken. */
import './pump.css';
import { floatWin } from './floatWin.js';
import * as I from './core/injector.js';
import { buildConcLUT } from './core/contrast.js';
import { buildFlowLUT, drawView } from './core/contrastFlow.js';
import { BodyMaterials } from './core/materials.js';
import { makeAsk } from './askHelp.js';
import { PUMP_HELP } from './injectorHelp.js';

const SECONDS = 180, SHOW = 120, KEY = 'radsim.injector.programs';
// what the enhancement graph can follow: [material, name, colour]
const SERIES = [[30, 'Lung artery', '#7dc4ff'], [29, 'Aorta', '#ff8d85'], [38, 'Carotid', '#ffd06b'], [34, 'Portal vein', '#c79bff'], [11, 'Liver', '#e0b48c'], [13, 'Kidney', '#8fe08f']];
const KP = { ...I.FIELDS, limit: [['limit', 'Limit', 'bar', I.LIMITS[0], I.LIMITS[1], 0]] };

export function initInjector({ S, $, Sound, changed }) {
  const C = S.contrast, R = C.run, P = C.params, panel = $('ctrstPanel'), win = $('pump'), glass = win.querySelector('.pm-glass');
  document.body.append(win);                                     // over a console as well as over the room
  const place = floatWin(win, $('pumpBar'), 'radsim.injector.win', { size: false }); floatWin(win, $('pumpChin'), 'radsim.injector.win', { size: false });
  let graph = 'enh', page = 'inject', saved = []; try { saved = JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { /* a refused store only forgets them */ }

  /* ---------------------------------------------------------------- the solver */
  let worker = null, nextId = 0, sent = null, bodies = new WeakMap(), want = false, busy = false; const waiting = new Map();
  function ask(msg, transfer) {
    if (!worker) { worker = new Worker(new URL('./hemo-worker.js', import.meta.url), { type: 'module' }); worker.onmessage = ({ data: m }) => { const w = waiting.get(m.id); waiting.delete(m.id); if (m.error) w.no(new Error(m.error)); else w.ok(m.out); }; }
    return new Promise((ok, no) => { waiting.set(++nextId, { ok, no }); worker.postMessage({ ...msg, id: nextId }, transfer || []); });
  }
  // the iodine's place in every voxel of this patient: once a model
  function body(vm) {
    if (!bodies.has(vm)) bodies.set(vm, (async () => {
      const [arclen, vessels] = await Promise.all([vm.loadArclen(), vm.loadVessels()]), mat = vm.data.slice(), arc = arclen.slice();
      const flow = await ask({ op: 'flow', mat, arclen: arc, dims: vm.dims, spacing: vm.spacingMM, vessels }, [mat.buffer, arc.buffer]); sent = vessels; return { flow, vessels };
    })());
    return bodies.get(vm);
  }
  async function solve() {
    const vm = S.voxelModel, why = blocked(); C.error = null; if (why) { C.error = why; return false; }
    try {
      const { flow, vessels } = await body(vm), tl = await ask({ op: 'solve', params: I.toSolve(P, C.pump, R.cut), seconds: SECONDS, vessels: vessels === sent ? null : vessels }); sent = vessels;
      if (S.voxelModel !== vm) return false; Object.assign(C, { timeline: tl, flow, sVol: flow.vol, lut: null, lutT: null }); return true;
    } catch (e) { bodies.delete(vm); if (S.voxelModel === vm) C.error = 'The blood flow could not be worked out: ' + e.message; return false; }
  }
  // solve again for what is set now; a change made meanwhile is solved next, and nothing in between
  async function queue() {
    if (!C.on) return; want = true; if (busy) return; busy = true; status();
    while (want) { want = false; const good = await solve(); if (!want && !good && C.on && C.error) C.on = false; }
    busy = false; apply(); if (due != null) { const t = due; due = null; start(t); } changed();
  }

  /* ---------------------------------------------------------------- the iodine at a time */
  const flowing = () => C.on && C.timeline && (R.t0 != null || R.latched != null);
  // one table for each moment. `plain`: by the place along the vessel alone, as the compute service's own volume is
  function lut(t = C.scanTime, plain = false) {
    if (!flowing()) return null; if (plain) return buildConcLUT(C.timeline, t);
    if (t !== C.scanTime) return buildFlowLUT(C.timeline, t, C.flow);
    if (!C.lut || C.lutT !== t) { C.lut = buildFlowLUT(C.timeline, t, C.flow); C.lutT = t; } return C.lut;
  }
  const at = (f, t, n) => { const x = Math.max(0, Math.min(n - 1, t)), a = Math.floor(x), b = Math.min(n - 1, a + 1); return [a, b, x - a]; };
  // iodine in a vessel (its brightest place, as an ROI would be put) or an organ
  function conc(id, t) {
    const tl = C.timeline; if (!tl) return 0; const o = tl.organs.get(id), v = tl.vessels.get(id), [a, b, w] = at(null, t, tl.nT); if (o) return o[a] * (1 - w) + o[b] * w; if (!v) return 0;
    let m = 0; for (let k = 0; k < tl.nS; k++) m = Math.max(m, v[a * tl.nS + k] * (1 - w) + v[b * tl.nS + k] * w); return m;
  }
  const HU = BodyMaterials.huPerMgIml(70), vesselHU = (id, t) => conc(id, t) * HU;

  /* ---------------------------------------------------------------- the clock */
  const clock = () => (R.t0 == null ? null : (performance.now() - R.t0) / 1000), last = () => (C.timeline ? C.timeline.nT - 1 : SECONDS);
  const now = () => { const t = clock(), ph = I.phases(P, C.pump); return { t, ph, ...I.stateAt(ph, t, R.cut ?? Infinity) }; };
  const scanAt = (t) => { C.scanTime = Math.min(t, last()); C.lut = null; C.lutT = null; };
  // (a scan may switch the injector on and start it at once: it starts then, and shows it when the blood flow is worked out)
  let due = null;
  function start(at) {
    if (R.t0 != null || !C.on || short()) return; const t = typeof at === 'number' ? at : performance.now(); if (!C.timeline) { if (!C.error) due ??= t; return; } R.t0 = t; R.latched = null; R.cut = null; scanAt(0); if (!R.timer) R.timer = setInterval(tick, 50); draw();
  }
  function reset() {
    due = null;
    if (R.t0 != null) take(now().given); clearInterval(R.timer); const redo = R.cut != null; Object.assign(R, { timer: null, t0: null, latched: null, cut: null }); scanAt(0); draw(); if (redo) queue();
  }
  // STOP: nothing more goes in, and the clock runs on with what has
  function halt() { const n = now(); if (n.t == null || n.over) { reset(); return; } R.cut = n.t; draw(); queue(); }
  function tick() { const t = clock(); if (t == null) return; if (R.latched == null) scanAt(t); if (t > last() + 5) { clearInterval(R.timer); R.timer = null; } draw(); }
  /* The time an image is taken at: now, when the tube fires (latch), or a simulated time (a scan with several
     groups fires each at its own moment, whatever the page spent reconstructing). Images read C.scanTime. */
  function takeAt(t) { if (t == null || R.t0 == null) return null; scanAt(t); R.latched = C.scanTime; draw(); return R.latched; }
  const latch = () => takeAt(clock());

  /* ---------------------------------------------------------------- the bottles */
  const drain = (B, g) => { const cm = g.cm + g.cm2, a = Math.min(B.cm, cm); return { cm: B.cm - a, cm2: Math.max(0, B.cm2 - (cm - a)), nacl: Math.max(0, B.nacl - g.nacl) }; };
  const take = (g) => { C.bottles = drain(C.bottles, g); };
  const short = () => { const B = C.bottles; return B.cm + B.cm2 < P.volume_ml + P.volume2_ml ? 'Not enough contrast: change a bottle' : B.nacl < P.saline_ml ? 'Not enough saline: change the bottle' : null; };

  /* ---------------------------------------------------------------- the screen */
  const blocked = () => (!S.voxelModel?.hasVessels || !S.voxelModel.data ? 'This patient model has no vessels' : null);
  const txt = (id, v) => { const e = $(id); if (e.textContent !== v) e.textContent = v; };
  function status() {
    const n = now(), slow = I.slowed(n.ph), why = blocked(), e = $('ctrstStatus'); let s = '', cls = '';
    if (why) s = why; else if (C.error) { s = C.error; cls = 'err'; } else if (!C.on) s = 'Off'; else if (!C.timeline) { s = 'Starting…'; cls = 'busy'; }
    else if (n.t == null) { s = short() || (slow ? `Pressure limit: flow held to ${slow.rate.toFixed(1)} ml/s` : 'Ready'); cls = short() ? 'err' : slow ? 'busy' : ''; }
    else s = R.cut != null && n.over ? 'Stopped' : n.over ? 'Injection complete' : n.kind === 'delay' ? 'Delay' : `Injecting ${n.kind === 'nacl' ? 'saline' : 'contrast'}, ${n.rate.toFixed(1)} ml/s`;
    if (e.textContent !== s) e.textContent = s; e.className = 'pm-status ' + cls;
  }
  let barKey = '';
  function bar(n) {
    const key = JSON.stringify([n.ph, C.on, n.t != null]); if (key === barKey) return; barKey = key;
    $('ctrstBar').innerHTML = n.ph.map((p) => (p.kind === 'delay' && !p.t ? '' : `<button class="pm-ph ${p.kind}${p.ml || p.t ? '' : ' none'}" data-kp="${p.kind}" ${C.on && n.t == null ? '' : 'disabled'} style="flex-grow:${p.t.toFixed(2)}"><b>${p.kind === 'delay' ? I.clock(p.t) : `${p.ml} ml`}</b><small>${p.kind === 'delay' ? 'Delay' : p.ml ? `${p.rate.toFixed(1)} ml/s · ${p.t.toFixed(0)} s` : `+ ${I.NAMES[p.kind]}`}</small></button>`)).join('');
  }
  function bottles(n) {
    const B = drain(C.bottles, n.given), low = { cm: B.cm + B.cm2 < P.volume_ml + P.volume2_ml, nacl: B.nacl < P.saline_ml }; low.cm2 = low.cm;
    const h = [['cm', 'CM 1'], ['cm2', 'CM 2'], ['nacl', 'NaCl']].map(([k, t]) => `<button class="pm-bt ${k === 'nacl' ? 'nacl' : ''}${n.t == null && low[k] ? ' low' : ''}" data-bottle="${k}" ${C.on && n.t == null ? '' : 'disabled'} title="Change the bottle"><i style="height:${(B[k] / I.BOTTLES[k] * 100).toFixed(1)}%"></i><span><small>${t}</small></span><span><b>${Math.round(B[k])}</b> ml</span></button>`).join('');
    const e = $('pumpBottles'); if (e._h !== h && !e.matches(':active')) { e._h = h; e.innerHTML = h; }
  }
  const pct = (v, d) => Math.max(0, Math.min(d, v * d));
  function draw() {
    const n = now(), t = n.t; Sound.ct.injector(n.on && S.mode === 'ct');
    win.classList.toggle('on', C.on); panel.classList.toggle('armed', C.on); if (!panel.classList.contains('open')) return;
    bar(n); $('ctrstBar').querySelectorAll('.pm-ph').forEach((e) => e.classList.toggle('now', e.dataset.kp === n.kind)); $('ctrstProg').style.width = pct(n.f, 100) + '%';
    txt('ctrstTotal', `${P.volume_ml + P.volume2_ml + P.saline_ml} ml`); txt('ctrstDur', I.clock(I.seconds(n.ph))); txt('pumpName', C.program || '');
    txt('pumpNa', String(Math.round(n.given.nacl))); txt('pumpCm', String(Math.round(n.given.cm + n.given.cm2)));
    txt('pumpDelay', I.clock(n.kind === 'delay' ? n.ph[0].t - t : P.delay_s)); txt('pumpLimit', `max ${C.pump.limit}`);
    const tr = trace(n.ph), pr = t == null || (R.cut != null && t > R.cut + 1) ? 0 : tr[Math.round(t * 10)] || 0; txt('ctrstPress', pr.toFixed(1) + ' bar');
    txt('pumpInj', I.clock(t == null ? 0 : Math.min(t, R.cut ?? Infinity, I.seconds(n.ph)))); txt('ctrstElapsed', I.clock(t));
    const go = $('ctrstGo'), st = $('ctrstReset'), run = t != null && !n.over; go.classList.toggle('run', run); txt2(go, run ? 'INJECTING' : 'START'); go.disabled = t != null || !C.on || !C.timeline || !!short();
    st.disabled = t == null; st.classList.toggle('new', t != null && n.over); txt2(st, t != null && n.over ? 'NEW' : 'STOP');
    win.querySelectorAll('.pm-tile').forEach((b) => { b.disabled = !C.on || t != null; });
    bottles(n); status();
    if (page === 'inject') { (graph === 'bar' ? drawPressure : drawCurve)($('ctrstCurve'), n); picture(t); } else if (page === 'setup') drawCurve($('pumpSmall'), n);
  }
  const txt2 = (b, v) => { const e = b.querySelector('span'); if (e.textContent !== v) e.textContent = v; };
  let traced = null, traceOf = ''; const trace = (ph) => { const k = JSON.stringify(ph); if (k !== traceOf) { traceOf = k; traced = I.pressureTrace(ph); } return traced; };

  // the patient from the front, the iodine where it has got to
  let im = null;
  function picture(t) {
    const cv = $('pumpView'), v = C.on && C.flow?.view, g = cv.getContext('2d'); if (!v) { g.clearRect(0, 0, cv.width, cv.height); return; }
    if (cv.width !== v.w || cv.height !== v.h) { cv.width = v.w; cv.height = v.h; im = null; } im ||= g.createImageData(v.w, v.h);
    drawView(v, t == null || !C.timeline ? null : t === C.scanTime ? lut() : buildFlowLUT(C.timeline, Math.min(t, last()), C.flow), im.data); g.putImageData(im, 0, 0);
  }

  /* ---- the graphs */
  function axes(cv, top, step, unit, span) {
    const k = Math.min(2, devicePixelRatio || 1), W = cv.clientWidth, H = cv.clientHeight, g = cv.getContext('2d'); if (cv.width !== Math.round(W * k) || cv.height !== Math.round(H * k)) { cv.width = Math.round(W * k); cv.height = Math.round(H * k); }
    g.setTransform(k, 0, 0, k, 0, 0); g.clearRect(0, 0, W, H); const x0 = 34, y0 = 10, w = W - x0 - 10, h = H - y0 - 20, X = (t) => x0 + t / span * w, Y = (v) => y0 + h - Math.min(1.04, v / top) * h;
    g.font = '11px Arial'; g.lineWidth = 1; g.strokeStyle = '#17304a'; g.fillStyle = '#7f9ab4'; g.textAlign = 'right';
    for (let v = 0; v <= top + 1e-6; v += step) { g.beginPath(); g.moveTo(x0, Y(v)); g.lineTo(x0 + w, Y(v)); g.stroke(); g.fillText(v ? String(v) : unit, x0 - 5, Y(v) + 4); }
    g.textAlign = 'center'; const every = span > 100 ? 20 : span > 50 ? 10 : 5; for (let t = every; t < span; t += every) { g.beginPath(); g.moveTo(X(t), y0); g.lineTo(X(t), y0 + h); g.stroke(); g.fillText(t + ' s', X(t), y0 + h + 15); }
    return { g, X, Y, x0, y0, w, h };
  }
  const has = (id) => C.flow?.has.includes(id), series = () => SERIES.filter(([id]) => (id === 38 ? has(38) && !has(30) : has(id)));
  let curves = { of: null };
  function drawCurve(cv, n) {
    if (!cv.clientWidth) return; const tl = C.on && C.timeline; if (tl && curves.of !== tl) { const L = series().map(([id, name, col]) => ({ id, name, col, v: Array.from({ length: SHOW + 1 }, (_, t) => vesselHU(id, t)) })); curves = { of: tl, L, top: Math.max(200, Math.ceil(Math.max(...L.flatMap((q) => q.v)) / 100) * 100) }; }
    const top = tl ? curves.top : 400, A = axes(cv, top, top > 800 ? 200 : 100, 'HU', SHOW), { g, X, Y } = A;
    let t0 = 0; for (const p of n.ph) { g.fillStyle = { delay: '#3a4c60', cm: '#46b848', cm2: '#349b3a', nacl: '#3c95dd' }[p.kind]; g.fillRect(X(t0), A.y0 + A.h - 3, Math.max(0, X(t0 + p.t) - X(t0)), 3); t0 += p.t; }
    if (tl) for (const q of curves.L) {
      const path = (m) => { g.beginPath(); g.moveTo(X(0), Y(q.v[0])); for (let t = 1; t <= m; t++) g.lineTo(X(t), Y(q.v[t])); if (m % 1) g.lineTo(X(m), Y(vesselHU(q.id, m))); };
      g.strokeStyle = q.col; g.lineWidth = 2; g.lineJoin = 'round'; g.globalAlpha = n.t == null ? 1 : 0.35; path(SHOW); g.stroke(); g.globalAlpha = 1;
      if (n.t != null) { const m = Math.min(n.t, SHOW); g.lineWidth = 2.6; path(Math.floor(m)); g.lineTo(X(m), Y(vesselHU(q.id, m))); g.stroke(); g.fillStyle = q.col; g.beginPath(); g.arc(X(m), Y(vesselHU(q.id, m)), 3.6, 0, 7); g.fill(); }
    }
    if (n.t != null && n.t <= SHOW) { g.strokeStyle = '#ffffff90'; g.lineWidth = 1; g.beginPath(); g.moveTo(X(n.t), A.y0); g.lineTo(X(n.t), A.y0 + A.h); g.stroke(); }
    if (R.latched != null) { g.strokeStyle = g.fillStyle = '#ff9d2e'; g.lineWidth = 1.6; const x = X(Math.min(R.latched, SHOW)); g.beginPath(); g.moveTo(x, A.y0); g.lineTo(x, A.y0 + A.h); g.stroke(); g.beginPath(); g.moveTo(x, A.y0 + 7); g.lineTo(x - 5, A.y0 - 2); g.lineTo(x + 5, A.y0 - 2); g.fill(); }
    const h = tl ? curves.L.map((q) => `<span style="color:${q.col}">${q.name}${n.t == null ? '' : ` ${Math.round(vesselHU(q.id, n.t))}`}</span>`).join('') : ''; if (page === 'inject') key(h);
  }
  const key = (h) => { const e = $('pumpKey'); if (e._h !== h) { e._h = h; e.innerHTML = h; } };
  function drawPressure(cv, n) {
    if (!cv.clientWidth) return; const tr = trace(n.ph), span = Math.max(20, Math.ceil((tr.length - 1) / 10 / 5) * 5), { g, X, Y, x0, w } = axes(cv, 20, 5, 'bar', span), end = n.t == null ? 0 : Math.min(tr.length - 1, Math.round(Math.min(n.t, R.cut ?? Infinity) * 10));
    const path = (m) => { g.beginPath(); g.moveTo(X(0), Y(0)); for (let i = 0; i <= m; i++) g.lineTo(X(i / 10), Y(tr[i])); };
    g.strokeStyle = '#ffd06b'; g.lineWidth = 2; g.globalAlpha = n.t == null ? 0.8 : 0.3; path(tr.length - 1); g.stroke(); g.globalAlpha = 1; if (end) { g.lineWidth = 3; path(end); if (R.cut != null) g.lineTo(X(end / 10 + 0.4), Y(0)); g.stroke(); }
    g.strokeStyle = '#ff6d5a'; g.setLineDash([6, 4]); g.lineWidth = 1.5; g.beginPath(); g.moveTo(x0, Y(C.pump.limit)); g.lineTo(x0 + w, Y(C.pump.limit)); g.stroke(); g.setLineDash([]);
    key(`<span style="color:#ff6d5a">Limit ${C.pump.limit} bar</span>`);
  }

  /* ---------------------------------------------------------------- settings, programs, keypad */
  const SL = { conc: 'ctrstConc', hr: 'ctrstHr', sv: 'ctrstSv', cal: 'ctrstCal', perf: 'ctrstPerf' };
  function readUI() {
    const v = (k) => +$(SL[k]).value, ph = I.phases(P, C.pump);
    Object.assign(P, { conc_mgi_ml: v('conc'), cardiac_output_l_min: v('hr') * v('sv') / 1000, vessel_scale: v('cal'), perfusion_scale: v('perf') });
    txt('ctrstConcV', P.conc_mgi_ml + ' mgI/ml'); txt('ctrstHrV', v('hr') + ' bpm'); txt('ctrstSvV', v('sv') + ' ml'); txt('ctrstCalV', P.vessel_scale.toFixed(2) + '×'); txt('ctrstPerfV', P.perfusion_scale.toFixed(2) + '×'); txt('pumpCo', P.cardiac_output_l_min.toFixed(1) + ' L/min');
    txt('pumpIodine', I.iodineG(P).toFixed(1) + ' g'); txt('pumpIdr', (ph[1].rate * P.conc_mgi_ml / 1000).toFixed(2) + ' g/s'); txt('pumpPeak', Math.max(...I.phases(P, C.pump).filter((p) => p.ml).map((p) => p.bar)).toFixed(1) + ' bar');
    for (const b of $('pumpGauge').children) b.classList.toggle('on', +b.dataset.g === C.pump.gauge);
  }
  // any change: a new injection, worked out afresh
  function programmed() { if (R.t0 != null) reset(); readUI(); queue(); draw(); }
  function programs() {
    const row = (p, i, own) => `<div class="pm-pg${C.program === p.name ? ' on' : ''}"><button class="use" data-prog="${own ? 'own' : 'std'}:${i}"><b>${p.name}</b><small>${p.volume_ml} ml at ${p.rate_ml_s}${p.volume2_ml ? `, ${p.volume2_ml} ml at ${p.rate2_ml_s}` : ''} ml/s · NaCl ${p.saline_ml} ml</small></button>${own ? `<button class="del" data-del="${i}" title="Delete this program">×</button>` : ''}</div>`;
    $('pumpPrograms').innerHTML = I.PROGRAMS.map((p, i) => row(p, i)).join('') + saved.map((p, i) => row(p, i, true)).join('');
  }
  const esc = (s) => s.replace(/[<>&"]/g, '');
  function store() { try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch { /* kept for this visit */ } programs(); }
  function show(p) { page = p; glass.dataset.page = p; for (const b of win.querySelectorAll('[data-to]')) b.classList.toggle('on', b.dataset.to === p); if (p === 'list') programs(); shutPad(); draw(); }

  let pad = null;                                                // { phase, sel, same, fields: [{ spec, text, fresh }] }
  const from = (k) => (k === 'limit' ? C.pump : P);
  function openPad(phase) {
    pad = { phase, sel: 0, same: false, fields: KP[phase].map((spec) => ({ spec, text: String(+from(spec[0])[spec[0]].toFixed(spec[5])), fresh: true })) };       // the first digit typed replaces what was there
    txt('kpadTitle', { limit: 'Pressure limit', cm2: 'CM, second phase' }[phase] || I.NAMES[phase]); drawPad(); $('kpad').className = `kpad open ${phase}`;
  }
  function shutPad() { $('kpad').className = 'kpad'; pad = null; }
  function drawPad() {
    const [a, b] = pad.fields.map((f) => parseFloat(f.text));
    $('kpadFields').innerHTML = pad.fields.map((f, i) => { const [, name, unit, lo, hi] = f.spec; return `<button class="kpad-f${i === pad.sel ? ' sel' : ''}" data-f="${i}"><span>${name}</span><span class="fv">${f.text || '–'} <small>${unit}</small></span><span class="fm">Min ${lo}<br>Max ${hi}</span></button>`; }).join('')
      + (b != null ? `<div class="kpad-f dur"><span>Duration</span><span class="fv">${b > 0 && a >= 0 ? (a / b).toFixed(1) : '–'} <small>s</small></span><span></span></div><label class="kpad-same"><input type="checkbox" id="kpadSame" ${pad.same ? 'checked' : ''}>Same flow for all boli</label>` : '');
  }
  function type(k) {
    if (!pad) return; const f = pad.fields[pad.sel]; if (k === 'bs') f.text = ''; else if (k === '.') { if (f.fresh) f.text = ''; if (f.spec[5] && !f.text.includes('.')) f.text = (f.text || '0') + '.'; } else { const t = f.fresh || f.text === '0' ? '' : f.text; if (t.length < 5) f.text = t + k; } f.fresh = false; drawPad();
  }
  function done() {
    if (!pad) return; for (const { spec: [k, , , lo, hi], text } of pad.fields) { const v = parseFloat(text); from(k)[k] = isFinite(v) ? Math.max(lo, Math.min(hi, v)) : lo; }
    if (pad.same) P.rate_ml_s = P.rate2_ml_s = P.saline_rate_ml_s = P[KP[pad.phase][1][0]]; if (pad.phase !== 'limit') C.program = ''; shutPad(); programmed();
  }

  /* ---------------------------------------------------------------- opening, power, the patient */
  function open(on = !panel.classList.contains('open')) { if (on && blocked()) return; panel.classList.toggle('open', on); if (on) { place.inside(); readUI(); show(page); } else { shutPad(); help.off(); } }
  // after anything that changes whether contrast can be given: the patient, the power
  function apply() {
    const why = blocked(); panel.classList.toggle('blocked', !!why); $('ctrstTab').title = why || 'Contrast injector'; if (why) { C.on = false; if (panel.classList.contains('open')) open(false); }
    const b = $('ctrstOn'); b.disabled = !!why; b.classList.toggle('on', C.on); txt2(b, C.on ? 'ON' : 'OFF'); if (!C.on && R.t0 != null) reset();
    for (const e of win.querySelectorAll('[data-is=setup] :is(input,select,button), [data-is=list] :is(input,button)')) e.disabled = !C.on; draw(); status();
  }
  async function power(on = !C.on) { due = null; C.on = on; C.error = null; C.lut = null; apply(); if (on) await queue(); else changed(); return C.on; }
  // another patient, or another room: nothing given
  function clear() { due = null; if (R.t0 != null) take(now().given); clearInterval(R.timer); Object.assign(R, { timer: null, t0: null, latched: null, cut: null }); Object.assign(C, { on: false, timeline: null, flow: null, sVol: null, lut: null, lutT: null, error: null }); apply(); }
  // the injection written at a scanner's console; false when it cannot be given
  function program(p) { if (blocked()) return false; Object.assign(P, p); C.program = ''; programmed(); return true; }
  // what is flowing, for the tab: 'iodine', 'saline', 'idle', or null when it is off
  const live = () => { if (!C.on) return null; const n = now(); return !n.on ? 'idle' : n.kind === 'nacl' ? 'saline' : 'iodine'; };

  const help = makeAsk({ host: glass, button: () => $('pumpAsk'), text: PUMP_HELP, shown: (on) => $('pumpAsk').setAttribute('aria-pressed', on) });
  $('ctrstTab').addEventListener('click', () => open()); $('pumpShut').addEventListener('click', () => open(false)); $('pumpAsk').addEventListener('click', () => help.toggle());
  $('ctrstOn').addEventListener('click', () => power()); $('ctrstGo').addEventListener('click', start); $('ctrstReset').addEventListener('click', halt);
  win.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (b && e.detail) b.blur(); if (!b) return; const d = b.dataset;       // (a key pressed next is the scanner's, not this button's)
    if (d.to) show(d.to); else if (d.kp) openPad(d.kp); else if (d.graph) { graph = d.graph; for (const q of win.querySelectorAll('[data-graph]')) q.classList.toggle('on', q === b); draw(); }
    else if (d.k) type(d.k); else if (d.f) { pad.sel = +d.f; pad.fields[pad.sel].fresh = true; drawPad(); } else if (d.g) { C.pump.gauge = +d.g; programmed(); }
    else if (d.bottle) { C.bottles[d.bottle] = I.BOTTLES[d.bottle]; draw(); } else if (d.del) { saved.splice(+d.del, 1); store(); }
    else if (d.prog) { const [w, i] = d.prog.split(':'), p = (w === 'own' ? saved : I.PROGRAMS)[+i]; for (const k of I.PROGRAM_KEYS) P[k] = p[k]; C.program = p.name; show('inject'); programmed(); }
  });
  win.addEventListener('change', (e) => { if (e.target.id === 'kpadSame') pad.same = e.target.checked; else if (e.target.id === 'ctrstSite') { P.site = e.target.value; programmed(); } });
  for (const id of Object.values(SL)) $(id).addEventListener('input', programmed);
  $('pumpSave').addEventListener('click', () => { const f = $('pumpSaveAs'), name = esc(f.value.trim()) || `Program ${saved.length + 1}`; saved = saved.filter((p) => p.name !== name); saved.push({ name, ...Object.fromEntries(I.PROGRAM_KEYS.map((k) => [k, P[k]])) }); if (saved.length > 100) saved.shift(); f.value = ''; C.program = name; store(); });
  $('kpadDel').addEventListener('click', () => type('bs')); $('kpadOk').addEventListener('click', done); $('kpadCancel').addEventListener('click', shutPad);
  addEventListener('keydown', (e) => {
    if (e.target.id === 'pumpSaveAs') { if (e.key === 'Enter') $('pumpSave').click(); e.stopImmediatePropagation(); return; }
    if (!pad) return; const k = e.key; if (k === 'Escape') shutPad(); else if (k === 'Enter') done(); else if (/^[0-9.]$/.test(k)) type(k); else if (k === 'Backspace') type('bs'); else if (k === 'Tab') { pad.sel = (pad.sel + 1) % pad.fields.length; pad.fields[pad.sel].fresh = true; drawPad(); } else return;
    e.preventDefault(); e.stopImmediatePropagation();                // not the scanner's keys while a number is typed
  }, true);
  addEventListener('resize', () => { if (panel.classList.contains('open')) { place.inside(); draw(); } });
  readUI(); show('inject'); apply();
  return { clock, start, reset, halt, latch, takeAt, lut, vesselHU, apply, clear, power, open, show, program, live, now, bottles: () => drain(C.bottles, now().given), running: () => clock() != null, ready: () => !!(C.on && C.timeline) };
}
