/* ============================================================================
   THE CANNON CONSOLE: the exam, the scan start key and the scanner
   ============================================================================
   The other scanner's console: a scan list of elements that is confirmed as a whole and then run with
   one key. The key is dark when there is nothing to do, blinks when the couch has to move, and is lit
   when a press will scan; an element marked A follows the one before it by itself.
   This file holds the exam and runs it. ctConsole2Screens.js draws the screens, ctConsole2Views.js the
   images and what is drawn on them, ctConsole2Dialogs.js the pop-ups. The arithmetic is
   core/ctConsole2.js, and everything that reaches the scanner goes through ct.js's bridge (`b`). */
import './ctConsole2.css';
import * as C from './core/ctConsole2.js';
import { copy, ageYears, LANGUAGES, SCHEDULE } from './core/ctConsole.js';
import { landDepth } from './core/ctLand.js';
import { fits, makeVoice } from './ctConsoleShared.js';
import { makeAsk } from './askHelp.js';
import { HELP } from './ctConsole2Help.js';
import { trackShot } from './ctTrackShot.js';
import { makeScreens } from './ctConsole2Screens.js';
import { makeViews } from './ctConsole2Views.js';
import { makeDialogs } from './ctConsole2Dialogs.js';

const LS = 'radsim.ctconsole2.';
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(LS + k)) ?? d; } catch { return d; } };
const save = (k, v) => { try { localStorage.setItem(LS + k, JSON.stringify(v)); } catch { /* storage may be refused */ } };
const at = (h, m) => { const d = new Date(); d.setHours(h, m, 0, 0); return +d; };
export const newPatient = () => ({ id: '', last: '', first: '', middle: '', dob: '', age: '', sex: '', kg: '', lang: 'en', comment: ['', ''], contrast: ['None', ''], cm: '', other: '', ward: '', infection: 'None', preg: '', note: '', alert: '', temp: false });
const newStudy = () => ({ tab: 'SPS', pos: 'SU', ins: 'HF', radiologist: '', tech: '', acc: '', date: new Date().toLocaleDateString('sv-SE').replace(/-/g, '.'), from: '', to: '', minute: '30', sid: '', ref: '', dept: '', proto: '', desc: '' });

export function initConsole(b) {
  const st = {
    screen: 'reg', view: 'gantry', dialogs: [], pt: newPatient(), study: newStudy(), pop: 'Adult', region: 'Chest', group: 'A', lib: 'User', badId: false, schedule: C.worklist(SCHEDULE),
    exam: null, exams: [], nextStudy: C.FIRST_STUDY, edit: null, user: load('user', {}), sel: 0, tab: 'Protocol', rtab: 'a1', seq: 'scan', move: 'free', all: false, scannedPos: false, tilt: 0,
    armed: false, run: null, busy: '', hint: '', xray: false, notice: '', going: false, sure: null, mon: null, roi: null, sv: null, hr: 62, spin: false, wave: false,
    env: { dest: 'PACS', autoTransfer: true, max: 40, thr: 180, name: true, ...load('env', {}) }, main: { film: false, mpr: null, protect: false, live: true, summary: true },
    disk: { vol: 127600, img: 196163 }, queue: [], xfer: [], film: [], heat: 8, sys: { warm: at(7, 36), cal: at(7, 44), slices: 1284310, turns: 402118, run: null }, voice: { lang: 'en', custom: [], delay: {} }, open: false, log: load('alerts', []),
  };
  const root = document.createElement('div'); root.className = 'c2'; root.id = 'c2Root'; root.innerHTML = '<div class="c2-fit"><div class="c2-scr"></div></div>'; document.body.append(root);
  const fit = root.querySelector('.c2-fit'), scr = root.querySelector('.c2-scr'), A = { st, b, C, root, scr, fit, save };
  A.voice = makeVoice(st.voice, b.Sound);
  A.help = makeAsk({ host: root, button: () => scr.querySelector('.ask-key'), text: HELP, shown: () => dirty() });      // the Help key: what any button or setting does

  /* ---------------------------------------------------------------- the elements */
  const book = () => st.edit || st.exam, els = () => book()?.els || [], cur = () => els()[st.sel];
  const vs = new WeakMap(), vOf = (e) => { if (!vs.has(e)) vs.set(e, {}); return vs.get(e); };   // each element's scan group, one object for as long as the element lives
  const mains = () => (st.exam?.els || []).filter((e) => C.isMain(e) && !e.done), slotOf = (e) => mains().indexOf(e);
  const next = () => { const i = (st.exam?.els || []).findIndex((e) => !e.done); return i; };
  const scanosDone = () => { const s = els().filter(C.isScano); return !!s.length && s.every((e) => e.done); };
  // the rows on the list: what is finished leaves it when the exam moves on a screen
  const rows = () => { const L = els().map((e, i) => ({ e, i })); return st.edit ? L : L.filter(({ e, i }) => i >= (st.exam.from || 0) || !e.done); };
  let mute = false;
  function reload() {                                       // the elements still to be scanned, as the scanner's groups
    if (!st.exam || st.run || !b.scoutReady) return; const M = mains(); if (!M.length) return;
    mute = true; b.load(M.map((e) => ({ v: C.scanGroup(e, { hr: st.hr }, vOf(e)), ma: C.tubeCurrent(e), recons: C.scanRecons(e) })), [], Math.max(0, slotOf(cur()))); mute = false;
  }
  // after any change: the values made consistent, the scanner told, and the plan to be confirmed again
  function edited(e = cur()) {
    for (const q of els()) if (!q.done) C.raiseCFOV(q); C.chain(els()); if (e) C.settle(e); if (st.exam && !st.edit) { if (!st.run) st.armed = false; const s = st.exam.els.find((q) => C.isScano(q) && !q.done); if (s && !b.scoutReady) b.setScout(C.mm(Math.max(s.s, s.e)), C.mm(Math.min(s.s, s.e))); reload(); } dirty();
  }
  const select = (i) => { st.sel = i; if (!st.edit && slotOf(cur()) >= 0 && b.scoutReady && !st.run) b.setActive(slotOf(cur())); dirty(); };

  // the order an element's images belong to: its accession number, and what was ordered under it
  const accs = (x = st.exam) => C.accessions(x?.study.acc), accOf = (e, x = st.exam) => C.accOf(e, accs(x)), caseOf = (x, acc) => x?.study.cases?.find((q) => q.acc === acc)?.desc || x?.study.desc || '';

  /* ---------------------------------------------------------------- dose: what is planned, what has been given */
  function doseOf(e) {
    if (e.dose) return e.dose; const nv = book().protocol.notify || {};
    if (C.isScano(e)) return { ctdi: 0.1, dlp: C.scanoDLP(e), nv: {} };
    if (e.mode === 'S&V') { const c = C.spotCTDI(e); return { ctdi: c, dlp: c * 0.2, nv: {} }; }
    if (e.mode === 'SureStart') { const q = st.sure, c = C.spotCTDI(e, st.env.max, q?.intermittent ? q.every : 0); return { ctdi: c, dlp: c * 0.2, nv: {} }; }
    const i = st.edit || !b.scoutReady ? -1 : slotOf(e), d = i >= 0 && b.groupOf(vOf(e)) ? b.dose(i) : null, ctdi = d ? d.ctdiVol : C.ctdiOf(e, C.estMA(e), st.hr);
    return { ctdi, dlp: d ? d.dlp : C.dlpOf(e, ctdi), ma: d ? b.ma(i) : C.estMA(e), nv };
  }
  const maOf = (e) => doseOf(e).ma ?? C.estMA(e);
  function totals() {                                       // the planned total until the monitor or the main scan starts, then what has been given
    if (!book()) return null; const given = st.exam && !st.edit && (st.mon || st.exam.els.some((e) => e.done && !C.isScano(e) && e.mode !== 'S&V'));
    return els().reduce((a, e) => { const d = given ? (e.done ? e.dose : e === st.run?.el ? live(e) : null) : doseOf(e); return d ? { ctdi: a.ctdi + d.ctdi, dlp: a.dlp + d.dlp } : a; }, { ctdi: 0, dlp: 0 });
  }
  // an element while it runs: counted up with the scan
  const live = (e) => { if (e.mode === 'SureStart' && st.mon) { const c = C.spotCTDI(e) * st.mon.turns; return { ctdi: c, dlp: c * 0.2 }; } if (!st.run?.t0) return null; const f = Math.min(1, (Date.now() - st.run.t0) / 1000 / st.run.s), d = st.run.plan; return d && { ctdi: d.ctdi * f, dlp: d.dlp * f }; };
  const heat = (e, ma, s) => { st.heat = Math.min(100, st.heat + C.heatOf(e.kv, ma, s)); st.sys.turns += Math.ceil(s / e.rot); };

  /* ---------------------------------------------------------------- the scan start key */
  const targetOf = (e) => (!e ? null : C.isMain(e) ? (slotOf(e) >= 0 && b.groupOf(vOf(e)) ? b.startOf(slotOf(e)) : C.mm(e.s)) : C.mm(e.s));
  const armedEl = () => (st.armed ? st.exam?.els[next()] : null);
  function keyNow() {
    const e = armedEl(); if (st.sys.run && !st.sys.run.going) return 'lit';
    const k = C.keyState({ armed: !!e, zeroed: b.ct.isocentred, here: !!e && b.near(targetOf(e)), busy: !!st.run || !!st.sys.run || !!st.busy || b.moving() || !!st.dialogs.length });
    return k === 'lit' && !C.isScano(e) && !b.spun() ? 'dark' : k;                             // not before the gantry is up to speed
  }
  function message() {
    if (st.busy) return st.busy; if (st.sys.run?.going) return `${st.sys.run.name}  ${Math.round(st.sys.run.f * 100)} %`;
    if (b.moving() && !st.run) return 'Couch moving to the start position.'; const k = keyNow();
    if (k === 'blink') return 'Press the blinking key to move the couch.'; if (k === 'lit') return 'Press the scan start key.';
    if (st.exam && !st.edit && !b.ct.isocentred) return `Set the couch zero: ${st.exam.protocol.ref}.`;
    if (st.mon) { const m = st.mon; return m.fired ? 'Trigger. The main scan is starting.' : m.full ? 'Maximum time reached. Select Next Scan.' : m.t0 == null ? `Monitoring starts in ${Math.ceil(m.left)} s` : ''; }
    if (st.run) return st.hint || (st.run.el && !st.run.t0 && els().indexOf(st.run.el) > 0 ? 'The next scan starts automatically.' : 'Wait until the scan start key lights.');
    if (st.notice) return st.notice; if (complete()) return st.spin ? 'Every scan is finished. Select Stop Rotate.' : 'Select Next Patient.'; if (st.exam && st.view === 'gantry' && scanosDone() && !st.edit) return 'Scanograms complete. Select ScanPlan.';
    return st.armed ? 'Wait until the scan start key lights.' : '';
  }
  function key(k) {
    b.Sound.resume(); if (k === 'stop') { stopAll(); return; }
    if (k === 'couch') { const e = cur(); if (st.exam && !st.edit && b.ct.isocentred && !st.run && !b.moving() && e && !e.done) glideTo(targetOf(e)); return; }
    const n = keyNow(); if (n === 'dark') return; if (st.sys.run && !st.sys.run.going) { A.dlg.start(); return; }
    if (n === 'blink') glideTo(targetOf(armedEl())); else start(next());
  }
  const glideTo = (mm) => { st.notice = ''; const p = b.glide(mm); dirty(); return p.then(() => { idleSpin(); dirty(); }); };
  // from Confirm the gantry turns, ready for the scan (not for a scanogram)
  const idleSpin = () => { const e = armedEl(); if (e && !C.isScano(e) && !st.run) { st.spin = true; b.gantry(e.rot, 5); setTimeout(dirty, 5050); } };
  const stopSpin = () => { b.keepTurning(false); if (st.spin) { st.spin = false; b.gantry(0); } };
  // every element scanned: Stop Rotate, then Next Patient, which closes the exam
  const complete = () => !!st.exam && !st.edit && !st.run && next() < 0;
  function stopAll() {
    const was = !!st.run || b.moving() || st.sys.run?.going; if (st.sys.run?.going) A.dlg.abort(); st.mon?.end('abort'); st.run = null; st.mon = null; b.stop(); A.voice.hush(); stopSpin(); st.armed = false; st.xray = false; st.hint = ''; st.busy = '';
    if (was) { st.notice = 'Aborted. Select Confirm to continue.'; if (st.exam && ['mon', 'main'].includes(st.view)) { const e = st.exam.els[next()]; st.view = e?.mode === 'SureStart' && st.sv ? 'sure' : 'plan'; } } reload(); dirty();
  }

  /* ---------------------------------------------------------------- Confirm */
  async function confirm() {
    if (st.run || !st.exam) return; st.notice = ''; const i = next(), e = st.exam.els[i];
    if (!e) { st.notice = 'Every scan is finished. Select Add Scan.'; dirty(); return; }
    if (!b.ct.isocentred) { st.notice = ''; await A.ask('Couch position', 'The couch zero has not been set.', ['Close']); return; }
    if (C.isScano(e)) { st.sel = i; b.setScout(C.mm(Math.max(e.s, e.e)), C.mm(Math.min(e.s, e.e))); st.armed = true; dirty(); return; }
    if (!scanosDone()) { await A.ask('Confirm', 'The scanograms have not been scanned.', ['Close']); return; }
    if (st.view === 'gantry') { A.toPlan(); return; }
    if (e.mode === 'SureStart' && st.sv && st.view !== 'sure') { if (!st.sure || !st.roi) watch(e); st.view = 'sure'; st.sel = i; dirty(); return; }
    if (e.mode === 'SureStart' && !st.sv) { await A.ask(C.FN.sure, 'Scan the monitoring level (S&V) first.', ['Close']); return; }
    if (e.mode !== 'SureStart' && !(await A.dlg.beforeScan())) return;
    st.sel = i; const target = targetOf(e);
    if (e.mode !== 'SureStart' && !b.near(target) && !(await A.dlg.couch(-target))) return;
    st.armed = true; idleSpin(); dirty();
  }

  /* ---------------------------------------------------------------- running it */
  async function start(i) {
    const E = st.exam.els, idx = C.runOf(E, i), run = { idx, el: E[i], t0: null, s: 1 }; st.run = run; st.notice = ''; st.hint = ''; st.sel = i; if (!C.isScano(E[i])) { st.spin = true; b.keepTurning(true); } const hhmm = new Date().toTimeString().slice(0, 8); E[i].startTime = hhmm; dirty();
    const ce = E[i].flags.ce || E[i].mode === 'SureStart', inject = () => { const x = b.ctx(); if (st.exam.ce?.sync && b.contrast.on && !x.contrastRunning?.()) x.contrastStart?.(); };
    let good = false;
    try {
      if (C.isScano(E[i])) good = await scanos(run); else if (E[i].mode === 'S&V') good = await viewSlice(run); else { if (ce) inject(); good = await scans(run); }
    } catch (err) { console.error(err); }
    if (st.run !== run) return; st.run = null; st.xray = false; st.hint = ''; st.mon = null; if (!good) { st.armed = false; reload(); dirty(); return; }
    const n = next(); if (n < 0) { st.armed = false; st.view = 'main'; dirty(); return; }
    const e = st.exam.els[n]; st.sel = n;
    if (C.isScano(E[i])) { st.armed = false; if (C.isScano(e)) st.armed = true; else { reload(); st.exam.from = 0; } }
    else if (E[i].mode === 'S&V' && e.mode === 'SureStart') { st.armed = false; st.view = 'sure'; reload(); }
    else { reload(); if (e.mode === 'SureStart' && !st.sv) st.armed = false; if (st.armed && e.start === 'A') { await glideTo(targetOf(e)); idleSpin(); while (st.armed && !st.run && !b.spun()) await wait(100); if (st.armed && !st.run && keyNow() === 'lit') start(n); return; } idleSpin(); }
    dirty();
  }
  async function scanos(run) {
    const E = st.exam.els, L = run.idx.map((i) => E[i]), hi = Math.max(L[0].s, L[0].e), lo = Math.min(L[0].s, L[0].e); b.setScout(C.mm(hi), C.mm(lo)); A.views.scano = { hi, lo };
    const shots = L.map((e) => ({ el: e, plane: e.plane, kv: e.kv, ma: e.ma, back: e.e > e.s, voice: voiceOf(e) })); shots.here = true; shots.more = false;
    const good = await b.scouts(shots); if (st.run !== run || !good) return false;
    for (const e of L) { e.done = true; e.dose = doseOf({ ...e, dose: null }); heat(e, e.ma, C.scanTime(e)); st.disk.img--; } return true;
  }
  const voiceOf = (e) => (e.voice.on ? { msg: e.voice.pre || 1, pre: !!e.voice.pre, post: !!e.voice.post, delay: e.voice.delay, lights: true, countdown: true } : null);
  // one low-dose slice at a level, kept as the place to put the ROI
  async function viewSlice(run) {
    const e = run.el, m = st.exam.els.find((q) => C.isMain(q) && !q.done), F = m || e, mono = b.monitor(C.mm(e.s), { sfovMM: C.cfovMM(F.cfov), dfovMM: F.dfov ?? C.cfovMM(F.cfov), rl: F.cx, ap: F.cy });
    st.hint = 'Scanning'; expose(true); await wait(Math.max(400, e.rot * 1000)); expose(false); if (st.run !== run) return false;
    st.sv = { mono, img: mono.sample(), pos: e.s, el: e, fov: F.dfov ?? C.cfovMM(F.cfov), ce: false }; heat(e, e.ma, e.rot); e.done = true; e.dose = doseOf({ ...e, dose: null }); st.disk.img--;
    const s = st.exam.els.find((q) => q.mode === 'SureStart' && !q.done); if (s) watch(s);
    st.view = s ? 'sure' : 'sv'; return true;
  }
  // the monitor set up on the slice that was taken for it
  function watch(s) { s.s = s.e = st.sv.pos; s.known = true; st.sure = C.mkSure({ thr: [s.thr ?? st.env.thr, s.thr ?? st.env.thr], max: st.env.max, ...st.sure, pos: undefined }); st.roi = A.views.startROIs(); }
  const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
  function expose(on) { st.xray = on; if (on) b.Sound.startScan?.(b.ct.scanSound); else b.Sound.stopScan(); dirty(); }
  // the main scans, with the monitor before them if there is one
  async function scans(run) {
    const E = st.exam.els, sure = run.el.mode === 'SureStart' ? run.el : null, M = run.idx.map((i) => E[i]).filter(C.isMain), groups = M.map((e) => b.groupOf(vOf(e))); if (!groups.length) { if (sure) await A.dlg.none(); return false; }
    const elOf = (g) => M[groups.indexOf(g)]; run.elOf = elOf; run.plans = new Map(M.map((e) => [e, doseOf(e)])); if (!sure) toMain();
    if (sure) { groups[0].delay = 0; st.sv.mono.g.monScans = 0; }
    return b.run({ groups: sure ? [st.sv.mono.g, ...groups] : groups,
      track: async (g, alive) => { const how = await monitor(sure, st.sv.mono, alive, groups[0]); if (how !== 'scan') return how; sure.done = true; const c = C.spotCTDI(sure) * run.turns; sure.dose = { ctdi: c, dlp: c * 0.2, nv: {} }; st.mon = null; toMain(); return how; },
      wait: async (g, gi, alive) => { if (g.monitor) return true; const e = elOf(g); run.el = e; run.t0 = null; st.sel = E.indexOf(e); e.startTime ||= new Date().toTimeString().slice(0, 8); b.tilt(e.tilt); dirty(); return alive(); } });
  }
  function toMain() { st.view = 'main'; const f = st.exam.els.findIndex((e) => !e.done && C.isMain(e)); st.exam.from = Math.max(st.exam.from || 0, f); st.sel = f; dirty(); }

  /* ---- the contrast monitor: one level, over and over, against the threshold */
  function monitor(e, mono, alive, first) {
    return new Promise((resolve) => {
      const q = st.sure, m = { pts: [], t0: null, turns: 0, fired: null, full: false, auto: q.auto, base: null, now: null, left: +e.wait || 0, spoke: false }; let timer = null; st.mon = m; st.view = 'mon'; const from = performance.now(), run = st.run, first0 = st.exam.els.find((x) => C.isMain(x) && !x.done);
      const say = () => { if (m.spoke || !first.v.voice) return; m.spoke = true; setTimeout(() => A.voice.play(first.v.voice, 'pre'), (q.voiceDelay || 0) * 1000); m.said = performance.now() + (q.voiceDelay || 0) * 1000; };
      m.t = () => (m.t0 == null ? 0 : Math.min(q.max, ((m.stopped || performance.now()) - m.t0) / 1000));
      // kept with the study: the slice the scan was started from, its ROIs, and their curves
      const keep = () => {
        const x = st.exam, F = st.sv.fov, at = m.pts.at(-1); if (!x || !at) return; const L = A.views.trackROIs(), auto = C.trips({ ...q, auto: m.auto }, at.v, m.base);
        (x.shots ||= []).push({ t: new Date().toTimeString().slice(0, 8), cv: trackShot({ img: st.sv.img, N: mono.N, muW: mono.muW, ww: 400, wl: 40, rois: L.map(({ r, name, col }) => ({ x: 0.5 + r.x / F, y: 0.5 - r.y / F, r: q.size / 2 / F, square: q.shape !== 'Circle', col, name })), curves: L.map(({ of, col }) => ({ col, pts: m.pts.filter((p) => of(p.v) != null).map((p) => [p.t, of(p.v)]) })), thr: m.auto ? q.thr.slice(0, q.rois) : [], fired: m.fired ?? m.t(), how: auto ? 'Trigger' : 'Manual',
          tl: [`${x.pt.id} ${(x.study.desc || '').toUpperCase()}`, x.name], tr: [C.FN.sure, `S:(${st.sv.pos})`], bl: [`${e.kv}kV/ ${e.ma}mA`], br: ['WW= 400', 'WL= 40'] }) }); st.disk.img--;
      };
      m.end = (how) => {
        if (m.over) return; m.over = true; if (how === 'scan') keep(); clearTimeout(timer); clearInterval(beat); expose(false); run.turns = m.turns; heat(e, e.ma, m.turns * e.rot);
        if (how === 'scan') {                                // from the trigger: the couch travels, the voice speaks, and at least the set delay passes
          const travel = Math.max(0.7, Math.abs(targetOf(first0) - C.mm(e.s)) / b.moveSpeed()), V = first.v.voice, spoken = m.spoke ? Math.max(0, (m.said - performance.now()) / 1000) + A.voice.seconds(V, 'pre') : 0;
          if (m.spoke) first.v.voice = { ...V, pre: false }; first.delay = Math.ceil(Math.max(0, Math.max(q.delay, spoken) - travel - 0.7 - (m.spoke ? 0 : A.voice.seconds(V, 'pre'))));
        } resolve(how);
      };
      m.fire = () => { if (m.fired || m.over) return; m.fired = m.t(); m.stopped = performance.now(); clearTimeout(timer); expose(false); if (q.voiceTiming) say(); dirty(); setTimeout(() => m.end('scan'), 700); };
      m.manual = () => { m.auto = !m.auto; dirty(); };
      const shoot = () => {
        if (m.over || m.fired) return; if (!alive()) { m.end('abort'); return; } const t = m.t(); if (t >= q.max) { m.full = true; m.stopped = performance.now(); expose(false); dirty(); return; }
        st.sv.img = mono.sample(); st.sv.ce = true; const v = A.views.readROIs(); m.now = v; m.base ||= v; m.pts.push({ t, v }); const slow = q.intermittent && !(v.start[0] >= q.cont);
        if (st.run) b.groupOf && (mono.g.monScans = m.pts.length);
        m.turns = slow ? m.turns + 1 : Math.max(m.turns + 1e-3, m.turns + (t - (m.last ?? t)) / e.rot); m.last = t; if (slow !== !st.xray) { /* the beam is on only for the turn */ st.xray = !slow; }
        if (q.voiceRoi && v.voice >= q.voiceThr) say(); if (C.trips({ ...q, auto: m.auto }, v, m.base)) { m.fire(); return; }
        timer = setTimeout(shoot, slow ? q.every * 1000 : 160); A.live();
      };
      const beat = setInterval(() => { if (!alive() && !m.over) m.end('abort'); else if (m.t0 == null) { m.left = (+e.wait || 0) - (performance.now() - from) / 1000; if (m.left <= 0) { m.t0 = performance.now(); expose(true); shoot(); } A.live(); } }, 200);
      dirty();
    });
  }

  /* ---------------------------------------------------------------- the scanner talking back */
  function hook(type, d) {
    if (type === 'xray') { st.xray = d; dirty(); }
    else if (type === 'hint') {
      if (!st.run) return; const t = String(d), n = t.match(/starting in (\d+)/);
      st.hint = n ? `The next scan starts in ${n[1]} s.` : /breathe in and hold/.test(t) ? (st.run.el?.voice.on && st.run.el.voice.pre ? C.PRE.find(([k]) => k === st.run.el.voice.pre)[1] : 'Wait until the scan start key lights.') : /acquiring|scanning/.test(t) ? 'Scanning' : /reconstructing/.test(t) ? 'Reconstructing' : ''; A.live?.();
    } else if (type === 'scan') { const r = st.run; if (r?.elOf) { r.el = r.elOf(d.g); r.t0 = Date.now(); r.s = d.s; r.plan = r.plans.get(r.el); A.views.follow(); dirty(); } }
    else if (type === 'ecg') { const q = b.ecg.signal(); if (q && st.exam && !st.run) { st.hr = q.rate; reload(); } dirty(); }
    else if (type === 'stored') stored(d);
    else if (type === 'table') { if (!st.run && st.open) A.live(); if (b.ct.isocentred && st.exam) document.getElementById('ctConsoleOpen')?.classList.add('flash'); }
    else if (((type === 'reset' && !mute) || type === 'rezero') && st.exam) {          // another patient, or another zero, in the room: the scanograms go with it
      if (type === 'rezero') { if (st.run) stopAll(); stopSpin(); }
      for (const e of st.exam.els) if (C.isScano(e)) { e.done = false; e.dose = null; } st.run = null; st.mon = null; st.sv = null; st.armed = false; st.view = 'gantry'; st.exam.from = 0; st.sel = 0; const s = st.exam.els.find(C.isScano); setTimeout(() => { if (st.exam && s) b.setScout(C.mm(Math.max(s.s, s.e)), C.mm(Math.min(s.s, s.e))); }, 0); dirty();
    }
  }
  function stored({ entry, g }) {
    const r = st.run, e = r?.elOf?.(g); if (!e) return; const x = st.exam, no = x.els.indexOf(e) + 1, ma = g.ma;
    e.done = true; e.dose = { ...r.plans.get(e) }; heat(e, ma, C.scanTime(e, st.hr)); r.t0 = null;
    Object.assign(entry, { exam: x.no, el: no, acc: accOf(e, x), v: copy(g.v), e: copy(e), label: `${x.no} · ${no} ${e.mode}`, reserved: st.main.protect, sentMA: ma }); entry.recons.forEach((q, i) => { Object.assign(q, { iqName: g.recons[i].iqName, aidr: g.recons[i].aidr, tab: g.recons[i].name, viewing: g.recons[i].viewing }); });
    (x.scans ||= []).push(entry.id); st.disk.vol -= Math.ceil(C.scanTime(e, st.hr) * 12); enqueue(entry, entry.recons, x); b.renderStorage(); dirty();
  }

  /* ---------------------------------------------------------------- reconstruction, transfer and filming, each a queue */
  let jobId = 0;
  function enqueue(entry, recons, x, retro = false) { return recons.map((r) => { const total = b.reconSpan(entry, r).count, j = { id: ++jobId, exam: x.no, acc: entry.acc, name: x.name, scan: entry.id, recon: r, t: `${entry.el} ${entry.e.mode}  ${r.tab || r.name}`, total, done: 0, state: 'wait', retro }; st.queue.push(j); return j; }); }
  const send = (j) => { st.xfer.push({ id: ++jobId, t: j.t, exam: j.exam, acc: j.acc, name: j.name, total: j.total, done: 0, dest: st.env.dest, state: 'wait' }); };
  const film = (o) => { st.film.push({ id: ++jobId, done: 0, state: 'wait', ...o }); };
  let last = Date.now(), beat = 0;
  setInterval(() => {
    const now = Date.now(), dt = Math.min(1, (now - last) / 1000); last = now; st.heat = C.cooled(st.heat, dt); if (!st.open && !st.queue.length && !st.xfer.length) return;
    const q = st.queue.find((j) => j.state !== 'done'); if (q) {
      if (!b.scanOf(q.scan)) q.state = 'done'; else { q.state = 'run'; q.done = Math.min(q.total, q.done + 30 * dt); if (st.main.live || q.retro) A.views.newest(q); if (q.done >= q.total) { q.state = 'done'; q.recon.computed = true; st.disk.img -= q.total; st.sys.slices += q.total; if (st.env.autoTransfer) send(q); if (st.main.film) film({ t: q.t, n: 1 }); A.views.newest(q, true); dirty(); } }
    } st.queue = st.queue.filter((j) => j.state !== 'done');
    const s = st.xfer.find((j) => j.state === 'wait' || j.state === 'run'); if (s) { s.state = 'run'; s.done = Math.min(s.total, s.done + 45 * dt); if (s.done >= s.total) s.state = 'done'; }
    const f = st.film.find((j) => j.state !== 'done'); if (f) { f.done += dt / 6; if (f.done >= 1) f.state = 'done'; }
    A.dlg.tick(dt); if (st.open && (st.run || ++beat % 3 === 0 || q)) A.live();
  }, 160);

  /* ---------------------------------------------------------------- the exam */
  const protocols = () => (st.lib === 'User' ? C.LIBRARY.map((p) => st.user[p.no] || p).filter((p) => !p.gone).concat(Object.values(st.user).filter((p) => p.own)) : st.lib === 'Default' ? C.LIBRARY : []);
  async function openExam(p) {
    st.busy = 'Loading the exam plan.'; mute = true; dirty();
    try { await b.prepare(!fits(p.subject, b.S.subject) && p.subject, p.ref); } finally { mute = false; st.busy = ''; }
    const pt = st.pt, name = [pt.last, pt.first].filter(Boolean).join(', ') || pt.id; Object.assign(st.voice, { lang: pt.lang }); st.hr = b.ecg.signal()?.rate ?? p.hr ?? 62;
    st.exam = { no: st.nextStudy++, date: Date.now(), name, pt, study: { ...st.study, pos: st.study.pos, ins: st.study.ins, desc: st.study.desc || p.name }, protocol: p, els: C.chain(p.els.map((e) => C.mkElement({ ...e, note: e.note || C.noteFor(p, e) }))), ce: p.ce && { sync: true, conc: 350, ...p.ce }, from: 0, shots: [], scans: [] };
    Object.assign(st, { screen: 'scan', view: 'gantry', sel: 0, tab: 'Protocol', rtab: 'a1', armed: false, run: null, mon: null, sv: null, roi: null, sure: null, notice: '', edit: null }); st.main.mpr = null; A.views.reset();
    const s = st.exam.els.find(C.isScano); if (s) b.setScout(C.mm(Math.max(s.s, s.e)), C.mm(Math.min(s.s, s.e))); b.gantryName(st.env.name ? name.replace(/ \(GENERATED NAME\)/, '').slice(0, 24) : '', { name: p.name, ref: p.ref });
    inject(!!st.exam.ce); program(); dirty();
  }
  // the room's injector takes the programme written here, where the model's bolus can be worked out afresh
  const canEnhance = () => !document.getElementById('ctrstOn')?.disabled;
  function inject(on) { if (b.contrast.on !== on && canEnhance()) document.getElementById('ctrstOn').click(); }
  function program() { const c = st.exam?.ce; if (c && b.contrast.on) c.fixed = b.ctx().contrastProgram?.({ volume_ml: c.vol, rate_ml_s: c.rate, saline_ml: c.saline, saline_rate_ml_s: c.rate, volume2_ml: 0 }) === false; }
  function quitExam() {
    if (st.run) stopAll(); const x = st.exam; x.els = x.els.filter((e) => e.done); x.ended = Date.now(); x.total = x.els.reduce((a, e) => ({ ctdi: a.ctdi + e.dose.ctdi, dlp: a.dlp + e.dose.dlp }), { ctdi: 0, dlp: 0 });
    const got = new Set(x.els.filter((e) => !C.isScano(e)).map((e) => accOf(e, x))); for (const r of st.schedule) if (r.id === x.pt.id && got.has(r.accession || '')) r.status = 'C'; if (x.els.length) st.exams.unshift(x); if (st.exams.length > 20) st.exams.pop();
    if (x.els.length && st.main.summary && st.env.autoTransfer) st.xfer.push({ id: ++jobId, t: 'Exposure summary', exam: x.no, name: x.name, total: 1, done: 0, dest: st.env.dest, state: 'wait' });
    st.last = x; st.exam = null; st.armed = false; st.sv = null; st.mon = null; stopSpin(); b.ctx().contrastReset?.(); inject(false); mute = true; b.newExam(); mute = false; b.ecg.clear(); b.gantryName(''); st.dialogs = []; st.screen = 'reg'; st.quit = true; dirty();
  }
  const nextPatient = () => { if (st.exam) quitExam(); st.pt = newPatient(); st.study = newStudy(); st.quit = false; st.badId = false; st.screen = 'reg'; st.last = null; A.views.reset(); dirty(); };

  /* ---------------------------------------------------------------- drawing it */
  let queued = false, pressed = false, late = false;
  function dirty() { if (queued) return; queued = true; setTimeout(() => { queued = false; if (st.open) draw(); }, 0); }
  root.addEventListener('pointerdown', (e) => { pressed = !!e.target.closest('[data-a]'); }, true);          // a button being pressed is not drawn over: its click would be lost
  const freed = () => { if (pressed) { pressed = false; setTimeout(() => { if (late) { late = false; dirty(); } }, 0); } }; addEventListener('pointerup', freed, true); addEventListener('pointercancel', freed, true);
  function draw() {
    if (pressed) { late = true; return; } const a = document.activeElement, field = scr.contains(a) && a.dataset?.i;
    if (field && a.tagName === 'SELECT' && draw.sel === a) { late = true; return; }                          // nor a list that is open
    const typing = field ? { i: a.dataset.i, v: a.value, s: a.type === 'text' ? [a.selectionStart, a.selectionEnd] : null } : null, keep = [...scr.querySelectorAll('[data-keep]')].map((e) => [e.dataset.keep, e.scrollTop]);
    scr.innerHTML = A.screens.render() + st.dialogs.map((d, i) => `<div class="mv${d.clear ? ' clear' : ''}${d.menu ? ' menu' : ''}" style="z-index:${3 + i}"><div class="md" role="dialog" aria-label="${d.title}" data-d="${i}" style="left:${d.x ?? (1280 - d.w) / 2}px;top:${d.y ?? Math.max(20, (950 - (d.h || 300)) / 2)}px;width:${d.w}px;${d.h ? `height:${d.h}px` : ''}">${d.bare ? '' : `<div class="mh">${d.title}</div>`}<div class="mb">${d.body(d)}</div>${d.foot === null ? '' : `<div class="mf">${(d.foot || (() => okCancel))(d)}</div>`}</div></div>`).join('');
    for (const [k, y] of keep) { const e = scr.querySelector(`[data-keep="${k}"]`); if (e) e.scrollTop = y; }
    if (typing) { const f = scr.querySelector(`[data-i="${typing.i}"]`); if (f) { if (f.tagName !== 'SELECT') f.value = typing.v; f.focus(); if (typing.s) f.setSelectionRange(...typing.s); } }
    A.live();
  }
  const okCancel = '<button class="b" data-a="d.ok">OK</button><button class="b" data-a="d.cancel">Cancel</button>';
  // what changes by itself: the readouts marked data-l, and the images
  A.live = () => { if (!st.open) return; for (const el of scr.querySelectorAll('[data-l]')) { const h = A.screens.readout(el.dataset.l); if (el._h !== h) { el._h = h; el.innerHTML = h; } } const k = keyNow(), ks = scr.querySelector('[data-key]'); if (ks && ks.dataset.key !== k) { ks.dataset.key = k; ks.className = 'start ' + k; } A.views.paint(); };
  const push = (d) => { st.dialogs.push({ act: {}, ...d }); dirty(); return st.dialogs.at(-1); }, drop = (d) => { const i = st.dialogs.indexOf(d); if (i >= 0) st.dialogs.splice(i, 1); dirty(); };
  const ask = (title, html, buttons = ['OK', 'Cancel'], o = {}) => new Promise((res) => { const d = push({ title, w: o.w || 460, body: () => `<div style="font-size:16px;line-height:1.45;padding:6px 2px">${html}</div>`, foot: () => buttons.map((t, i) => `<button class="b ${i ? '' : 'c'}" data-a="d.b:${i}">${t}</button>`).join(''), act: { b: (i) => { if (o.check && !o.check(+i)) return; drop(d); res(buttons[i]); }, cancel: () => { if (o.check || buttons.length < 2) { if (buttons.length < 2) { drop(d); res(buttons[0]); } return; } drop(d); res(buttons.at(-1)); } } }); });

  /* ---------------------------------------------------------------- opening, closing, keys */
  function size() { if (!st.open) return; const narrow = innerWidth <= 900, k = narrow ? Math.max(0.6, (innerWidth - 16) / 1280) : Math.min((innerWidth - 24) / 1280, (innerHeight - 24) / 1136); scr.style.transform = `scale(${k})`; fit.style.width = 1280 * k + 'px'; fit.style.height = 1136 * k + 'px'; A.k = k; A.views.paint(); }
  function open() { st.open = true; root.classList.add('show'); document.body.classList.add('cc-open'); document.getElementById('ctConsoleOpen')?.classList.remove('flash'); draw(); size(); }
  function close() { A.help.off(); st.open = false; root.classList.remove('show'); document.body.classList.remove('cc-open'); }
  addEventListener('resize', size);
  addEventListener('keydown', (e) => {
    if (!st.open || e.repeat) return; const top = st.dialogs.at(-1), typing = e.target.closest?.('input,textarea,select');
    if (typing) { if (e.key === 'Enter' && e.target.tagName !== 'TEXTAREA') { e.target.blur(); if (top?.enter) { e.preventDefault(); top.enter(); } } else if (e.key === 'Escape') { e.stopPropagation(); e.target.blur(); } return; }
    if (e.code === 'Escape') { e.preventDefault(); e.stopPropagation(); if (st.run || b.moving() || st.sys.run?.going) key('stop'); else if (top) { if (top.act.cancel) top.act.cancel('', top); else drop(top); } return; }
    if (e.code === 'Space') { e.preventDefault(); e.stopPropagation(); if (!top) key('start'); }
  }, true);
  root.addEventListener('click', (e) => {
    const el = e.target.closest('[data-a]'); if (!el || el.disabled || el.classList.contains('dis')) return; if (el.tagName === 'BUTTON') el.blur(); const [name, ...rest] = el.dataset.a.split(':'), arg = rest.join(':');
    if (name.startsWith('d.')) { const d = st.dialogs[+(el.closest('[data-d]')?.dataset.d ?? st.dialogs.length - 1)], n = name.slice(2); if (d.act[n]) d.act[n](arg, d, el); else if (n === 'cancel' || n === 'ok') drop(d); dirty(); return; }
    const fn = A.actions[name]; if (fn) { fn(arg, el, e); dirty(); } else console.warn('console: no action', name);
  });
  root.addEventListener('dblclick', (e) => { const el = e.target.closest('[data-dbl]'); if (el) { const [n, ...r] = el.dataset.dbl.split(':'); A.actions[n](r.join(':'), el, e); dirty(); } });
  root.addEventListener('focusout', (e) => { if (e.target.tagName === 'SELECT') { draw.sel = null; if (late) { late = false; dirty(); } } }); root.addEventListener('mousedown', (e) => { const s = e.target.closest('select'); if (s) draw.sel = s; });
  const input = (e) => { const el = e.target.closest('[data-i]'); if (!el) return; if (el.tagName === 'SELECT') { draw.sel = null; if (e.type === 'input') return; } const [name, ...rest] = el.dataset.i.split(':'); A.inputs[name]?.(rest.join(':'), el.type === 'checkbox' ? el.checked : el.value, el, e.type); if (e.type === 'change') { if (el.tagName === 'SELECT') el.blur(); dirty(); } };
  root.addEventListener('change', input); root.addEventListener('input', input);

  Object.assign(A, { els, cur, rows, accs, accOf, caseOf, book, next, mains, slotOf, edited, select, reload, doseOf, maOf, totals, targetOf, armedEl, keyNow, message, key, glideTo, stopAll, stopSpin, complete, confirm, start, protocols, openExam, quitExam, nextPatient, newStudy, inject, program, canEnhance, scanosDone, enqueue, send, film, dirty, push, drop, ask, open, vOf, age: (iso) => ageYears(iso, new Date()), LANGUAGES,
    close: () => { close(); b.ctx().setContent('3d'); }, toPlan: () => { if (!scanosDone()) return; st.view = 'plan'; const f = els().findIndex((e) => !C.isScano(e)); st.exam.from = f < 0 ? 0 : f; const n = els().findIndex((e) => !e.done && C.isMain(e)); st.sel = n < 0 ? f : n; st.notice = ''; reload(); dirty(); },
    bringTo: (mm = landDepth(b.S.subject, st.exam?.protocol.ref) ?? 0) => b.layAt(mm), clearTable: () => { if (!st.exam) { mute = true; b.newExam(); mute = false; dirty(); } }, actions: {}, inputs: {} });
  import('./ctConsole2Figure.js').then((m) => m.poses()).then((p) => { A.poses = p; dirty(); }).catch((e) => console.warn(e));      // the pictures of the patient on the couch
  A.views = makeViews(A); A.screens = makeScreens(A); A.dlg = makeDialogs(A);
  // the scan room's own keys: Start works from there only for a scan set to start at the gantry (GantrySW)
  const fromRoom = (k) => { if (k === 'move') { if (keyNow() === 'blink') key('start'); else if (!st.open) open(); } else if (k === 'start') { if (st.open || armedEl()?.flags.gantry) key('start'); else open(); } else key('stop'); };
  return { key: fromRoom, open, state: st, app: A, start() { b.attach(hook, A.voice); },
    leave() { if (st.run || b.moving()) stopAll(); if (st.exam) { if (st.exam.els.some((e) => e.done)) { st.exam.ended = Date.now(); st.exam.els = st.exam.els.filter((e) => e.done); st.exam.total = { ctdi: 0, dlp: 0 }; for (const e of st.exam.els) { st.exam.total.ctdi += e.dose.ctdi; st.exam.total.dlp += e.dose.dlp; } st.exams.unshift(st.exam); } } Object.assign(st, { exam: null, edit: null, armed: false, sv: null, mon: null, dialogs: [], hint: '', notice: '', view: 'gantry' }); stopSpin(); nextPatient(); close(); b.gantryName(undefined); } };
}
