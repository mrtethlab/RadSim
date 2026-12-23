/* ============================================================================
   THE VENDOR CONSOLE: the exam, the keys and the monitors
   ============================================================================
   A whole scanner console over the room: one exam at a time from patient entry through the scouts
   and each series to the dose report. This file holds the exam and runs it; ctConsoleScreens.js draws
   its screens and ctConsoleDialogs.js its pop-ups, all from the one state object here. The arithmetic
   is core/ctConsole.js, and everything that reaches the scanner goes through ct.js's bridge (`b`):
   a series on this screen IS the scanner's scan groups. */
import './ctConsole.css';
import * as C from './core/ctConsole.js';
import { landDepth } from './core/ctLand.js';
import { fits } from './ctConsoleShared.js';
import { makeAsk } from './askHelp.js';
import { HELP } from './ctConsoleHelp.js';
import { makeScreens } from './ctConsoleScreens.js';
import { makeDialogs } from './ctConsoleDialogs.js';
import { makeMonitor } from './ctConsoleMonitor.js';
import { makeMPR } from './ctConsoleMPR.js';
import { makePrep, PREP_ROT } from './ctConsolePrep.js';

const LS = 'radsim.ctconsole.';
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(LS + k)) ?? d; } catch { return d; } };
const save = (k, v) => { try { localStorage.setItem(LS + k, JSON.stringify(v)); } catch { /* storage may be refused */ } };
const at = (h, m) => { const d = new Date(); d.setHours(h, m, 0, 0); return +d; };
const hhmm = (t) => new Date(t).toTimeString().slice(0, 5);

export function initConsole(b) {
  const st = {
    screen: 'new', over: [], dialogs: [], exam: null, exams: [], nextExam: C.FIRST_EXAM, tab: 'timing', slot: 1, sel: 0, ssel: 0,
    draft: null, schedule: C.copy(C.SCHEDULE), schedSel: [], prefs: { auto: true, sort: 'Time', keep: 3 },
    lib: { tab: 'ref', pop: 'Adult', region: 'Chest', sel: null, zone: null, slot: null }, clip: null, defaults: load('defaults', {}), user: load('user', []), recent: [], edit: null,
    queue: [], paused: false, qsel: null, qpanel: null, retro: null, rsel: { exam: null, series: null }, autoView: true,
    sys: { warm: at(7, 42), cal: at(7, 50), boot: at(7, 30), qa: false, run: null, calRuns: 0 }, messages: [], notifyLog: load('doselog', []), alert: load('alert', 1000), notify: load('notify', {}),
    voice: { lang: 'en', custom: [], delay: {}, rec: null }, ecg: { based: 'Live', tab: 'Live', rec: null, variation: 5, phases: '75', trace: true }, gantryInfo: true,
    doseCols: { ctdi: true, dlp: true, eff: true, ph: true }, armed: null, scanning: false, xray: false, hint: '', prog: { scan: null, recon: null, t0: null, t: 0 }, sp: null, open: false, busy: '', hold: null, run: null, after: null, sessions: [],
  };
  const root = document.createElement('div'); root.className = 'cc'; root.id = 'ccRoot';
  root.innerHTML = '<div class="cc-fit"><div class="cc-scr"></div></div><div class="cc-desk"><div class="cc-dk"></div><div class="cc-dl"><div class="none"></div></div><div class="cc-dk"></div></div>'; document.body.append(root);
  const fit = root.querySelector('.cc-fit'), scr = root.querySelector('.cc-scr'), desk = root.querySelector('.cc-desk'), [deskTop, deskEnd] = desk.querySelectorAll('.cc-dk');
  const feed = document.createElement('canvas'); feed.width = feed.height = 400;                     // the room as the tube sees it
  const A = { st, b, C, root, scr, fit, save, hhmm, dl: desk.querySelector('.cc-dl'), feed, shots: new WeakMap() };
  const log = (text, src = 'Scanner') => { st.messages.unshift({ t: Date.now(), src, text }); st.messages.length = Math.min(st.messages.length, 200); };

  /* ---------------------------------------------------------------- what is on screen */
  const cur = () => (st.edit || st.exam)?.series[(st.edit || st.exam).cur];                // the series on view (of the exam, or of a protocol being edited)
  const examOpen = () => !!st.exam;
  const screenName = () => st.over.at(-1) || st.screen;
  let queued = false;
  function dirty() { if (queued) return; queued = true; setTimeout(() => { queued = false; if (st.open) draw(); }, 0); }
  let pressed = false;                                     // a button being pressed is not drawn over: its click would be lost
  root.addEventListener('pointerdown', (e) => { pressed = !!e.target.closest('[data-a]'); }, true);
  addEventListener('pointerup', () => { if (pressed) { pressed = false; setTimeout(() => { if (late) { late = false; dirty(); } }, 0); } }, true); addEventListener('pointercancel', () => { pressed = false; }, true);
  let late = false;
  function draw() {
    if (pressed) { late = true; return; }
    const a = document.activeElement, typing = scr.contains(a) && a.dataset?.i ? { i: a.dataset.i, v: a.value, s: a.type === 'number' || a.type === 'date' ? null : [a.selectionStart, a.selectionEnd] } : null, why = scr.querySelector('#ccWhy');
    const keep = [...scr.querySelectorAll('[data-keep]')].map((e) => [e.dataset.keep, e.scrollTop]);
    scr.innerHTML = A.screens.render() + st.dialogs.map((d, i) => `<div class="mv" style="z-index:${3 + i}"><div class="md ${d.cls || ''}" role="dialog" aria-label="${d.title}" data-d="${i}" style="left:${d.x ?? (1280 - d.w) / 2}px;top:${d.y ?? Math.max(20, (900 - d.h) / 2)}px;width:${d.w}px;height:${d.h}px"><div class="mh">${d.title}</div>${d.body(d)}<div class="mf">${(d.foot || ok)(d)}</div></div></div>`).join('');
    for (const [k, y] of keep) { const e = scr.querySelector(`[data-keep="${k}"]`); if (e) e.scrollTop = y; }
    for (const cv of scr.querySelectorAll('canvas[data-draw]')) A.screens.canvas(cv);
    if (typing) { const f = scr.querySelector(`[data-i="${typing.i}"]`); if (f) { f.value = typing.v; f.focus(); if (typing.s) f.setSelectionRange(...typing.s); } }
    const ent = scr.querySelector(`[data-d="${st.dialogs.length - 1}"] #ccEnt`); if (ent && document.activeElement !== ent) ent.focus();
    if (why) { const f = scr.querySelector('#ccWhy'); if (f) { f.value = why.value; if (why === a) f.focus(); } }
    drawDesk(); A.mon.refresh();
  }
  const ok = () => '<button class="bv" data-a="d.ok">OK</button><button class="bv" data-a="d.cancel">Cancel</button>';
  const push = (d) => { st.dialogs.push({ act: {}, ...d }); dirty(); return st.dialogs.at(-1); };
  const pop = () => { st.dialogs.pop(); dirty(); };
  // a notice with buttons: resolves with the one pressed
  const ask = (title, html, buttons = ['Continue', 'Cancel'], o = {}) => new Promise((res) => {
    const d = push({ title, w: 520, h: 210 + (o.extra || 0), body: () => `<div style="padding:16px 18px;font-size:14px;line-height:1.4;overflow:auto">${html}</div>`, foot: () => buttons.map((t, i) => `<button class="bv" data-a="d.b:${i}">${t}</button>`).join(''),
      act: { b: (i, d2) => { if (o.check && !o.check(+i, d2)) { dirty(); return; } st.dialogs.splice(st.dialogs.indexOf(d), 1); dirty(); res(buttons[i]); } }, val: {} });
  });

  /* ---------------------------------------------------------------- the desk: keys, table, monitors */
  const armedTarget = () => { const m = st.armed; if (!m || m.kind !== 'rx') return null; return m.gi === 0 && m.s.prep.on && !m.spDone ? m.s.prep.loc : b.startOf(m.gi); };
  function keys() {
    const m = st.armed, iso = b.ct.isocentred, k = { move: false, start: false, stop: st.scanning || !!st.sys.run?.going || b.moving() };
    if (st.sys.run && !st.sys.run.going && A.screenName() === 'daily') { k.start = true; return k; }
    if (st.hold) return k;
    if (st.sp?.stage === 'ready') { k.start = true; return k; }
    if (!m || !iso || b.moving() || m.running) return k;
    if (m.kind === 'scout') k.start = true;
    else { const here = b.near(armedTarget()); k.move = !here; k.start = here && b.spun(); }
    return k;
  }
  // the scan room's own keys, flashing when it is their turn
  const ck = (c, k, t, svg, lit) => `<button class="ctbtn ${c} ${lit ? 'flash' : ''}" data-a="key:${k}" title="${t}">${svg}</button>`;
  let lit = false;
  function drawDesk() {
    const k = keys(), c = b.ct, t = c.tablePos || 0, C2 = b.contrast, clock = b.ctx().contrastClock?.();
    if (k.start && !lit) b.Sound.ct.ready(); lit = k.start;
    deskTop.innerHTML = `<div class="rw"><button class="db ${A.mon.shown && !A.mon.popped ? 'on' : ''}" data-a="mon">${A.mon.shown && !A.mon.popped ? 'Console' : 'Image monitor'}</button><button class="db ${A.mon.popped ? 'on' : ''}" data-a="monpop">${A.mon.popped ? 'Dock' : 'Pop out'}</button></div>
<div class="ky"><div class="ctbtns">${ck('abort', 'stop', 'Stop scan (Esc)', b.sym.abort)}${ck('start', 'start', 'Start scan (Space)', b.sym.start, k.start)}${ck('table mv2' + (b.electrons ? ' pill' : ''), 'move', 'Move to scan (M)', b.sym.moveScan, k.move)}</div><div class="ctbtns-lab"><span>Abort</span><span>Start</span><span>Move to Scan</span></div></div>
<div class="rd"><span>Table</span><b>${c.isocentred ? C.fmtLoc(t, 1) : '—'}</b><span>Tilt</span><b>${(c.gantryTilt || 0).toFixed(1)}°</b><span>Landmark</span><b class="${c.isocentred ? '' : 'wr2'}">${c.isocentred ? A.screens.refCode() : 'not set'}</b>${C2.on ? `<span>Injector</span><b>${clock == null ? 'ready' : clock.toFixed(1) + ' s'}</b>` : ''}</div>
<canvas id="ccLive" width="256" height="256"></canvas>
<div class="msg ${st.xray ? 'wr2' : ''}">${st.busy || (st.xray ? 'X-RAY ON' : '') || st.hint || (st.hold === 'held' ? 'Scan paused' : '') || (examOpen() && !c.isocentred ? 'Set the landmark in the scan room' : st.armed ? (k.move ? 'Press Move to Scan' : k.start ? 'Press Start Scan' : '') : '') || ({ baseline: 'Baseline', rois: st.sp?.go ? 'Place an ROI on the vessel' : 'Press Monitor Phase', monitor: 'Monitoring', full: 'Press Scan Phase' }[st.sp?.stage]) || (examOpen() && A.cur()?.stage !== 'done' ? 'Prescribing' : 'Ready')}</div>
${C2.on && b.ctx().contrastReady?.() && !A.linked() ? `<button class="db ${clock != null ? 'on' : ''}" data-a="inject">${clock != null ? 'Reset injector' : 'Start injector'}</button>` : ''}`;
    deskEnd.innerHTML = `<div class="rw"><button class="db ask-key" data-a="ask" aria-label="Help" aria-pressed="${help.on()}">?</button><button class="db" data-a="pump" ${canEnhance() ? '' : 'disabled title="This patient model has no vessels"'}>Injector</button><button class="db ${examOpen() && !c.isocentred ? 'on' : ''}" data-a="close">Scan room</button></div>`;
    live();
  }
  // the live picture: from the tube, from above or from the side for a lateral scout
  function live() {
    const m = st.armed, sc = m?.kind === 'scout' && st.scanning ? m.s.scouts[st.run?.i] : null, cv = desk.querySelector('#ccLive');
    b.feed(st.open && examOpen() ? feed : null, sc?.plane % 180 ? 'lat' : 'ap', !st.scanning && !b.moving()); if (cv && examOpen()) cv.getContext('2d').drawImage(feed, 0, 0, 256, 256);
  }
  function key(k) {
    const lit = keys(); if (!lit[k]) { if (k !== 'stop' && !st.open) open(); return; }
    b.Sound.resume();
    if (k === 'stop') { stopAll(); return; }
    if (k === 'move') { const m = st.armed; b.glide(armedTarget()).then(() => { if (st.armed === m) dirty(); }); dirty(); return; }
    if (st.sys.run && !st.sys.run.going && A.screenName() === 'daily') { A.prep.go(); return; }
    if (st.sp?.stage === 'ready') { st.sp.begin(); return; }
    const m = st.armed; if (m.release) { m.release(true); return; }
    if (m.kind === 'scout') runScouts(m); else runSeries(m);
  }
  // whatever is running ends, and the series can be changed again; the scouts and groups already taken are kept
  function halt() {
    const s = st.armed?.s; st.armed?.release?.(false); if (st.sys.run?.going) A.prep.stop();
    st.sp?.end?.('abort'); st.sp = null; b.stop(); st.scanning = false; st.xray = false; st.armed = null; st.after = null; st.prog.scan = null; st.busy = ''; st.hint = ''; st.hold = null; st.run = null;
    if (s) { s.stage = s.scanned && s.scouts?.every((r) => r.taken) ? 'done' : 'rx'; finished(s); } if (cur()?.kind === 'rx') { st.sel = Math.max(0, cur().groups.findIndex((v) => !v.done)); push2(); } dirty();
  }
  function stopAll() { halt(); log('Scan stopped'); }
  // Pause: a scan under way finishes and the next one waits; before the first, it waits at once
  function pause() {
    const m = st.armed; if (!m) return; const on = !st.hold; if (st.sp) { st.hold = on ? 'held' : null; st.sp.hold(on); log(on ? 'Scan paused' : 'Scan resumed'); return; } st.hold = on ? (m.running ? 'asked' : 'held') : null; b.pause(on); log(on ? 'Scan paused' : 'Scan resumed');
  }
  // Jump the Fence: from a pause, back to the scouts or the series to change what has not been scanned
  function fence() { if (st.hold !== 'held') return; const s = st.armed.s; halt(); if (cur() !== s && !st.edit) show(st.exam.series.indexOf(s)); log(`Back to series ${s.number}`); }

  /* ---------------------------------------------------------------- the exam */
  const findProtocol = (k) => [...C.LIBRARY, ...st.user].find((p) => C.libKey(p) === k), findAny = (k) => findProtocol(k) || st.recent.find((p) => C.libKey(p) === k);
  // a protocol written out as series: the scouts, then each prescription
  const seriesOf = (p) => [{ kind: 'scout', number: 1, desc: 'Scout', scouts: p.scouts ? C.copy(p.scouts) : [C.mkScout({ start: p.scout[0], end: p.scout[1], plane: 0 }), C.mkScout({ start: p.scout[0], end: p.scout[1], plane: 90 })], ref: p.ref, flags: { autoScan: false, seriesTransfer: false }, stage: 'rx', scanned: false },
    ...p.series.map((s, i) => ({ kind: 'rx', number: i + 2, ...(s.recons?.[0]?.film ? C.copy(s) : C.mkSeries({ ref: p.ref, ...s })), stage: 'rx', scanned: false }))];
  async function startExam(p, patient, from = null) {
    st.busy = 'Loading patient…'; dirty(); mute = true;
    try { await b.prepare(!fits(p.subject, b.S.subject) && p.subject, p.ref); } finally { mute = false; st.busy = ''; }
    st.exam = { number: st.nextExam++, date: Date.now(), patient, protocol: p, from, series: seriesOf(p), cur: 0, dlp: 0, cardiac: p.series.some((s) => s.groups?.some((g) => g.type === 'Cardiac')) };
    takeRate(); st.screen = 'rx'; st.over = []; st.armed = st.after = null; st.sel = 0; st.slot = 1; b.setScout(p.scout[0], p.scout[1]); showName(); show(0);
    if (!st.recent.some((q) => C.libKey(q) === C.libKey(p))) st.recent.unshift(C.copy(p)); st.recent.length = Math.min(st.recent.length, 12);
    log(`Exam ${st.exam.number} started: ${p.id} ${p.name}`);
  }
  // the gated series still to be scanned follow the heart rate the ECG monitor sends
  function takeRate() { const q = b.ecg.signal(); if (q && st.exam) for (const s of st.exam.series) if (s.kind === 'rx' && !s.scanned) for (const v of s.groups) if (v.type === 'Cardiac' && !v.done) v.hr = A.screens.hrNow(); }
  // an added protocol for another part of the body: its own patient model where it needs one, landmark and scouts
  async function newLocalizers(p) {
    const x = st.exam, s0 = x.series[0]; st.busy = 'Loading patient…'; dirty(); mute = true; const other = !fits(p.subject, b.S.subject); try { await b.prepare(other && p.subject, p.ref, other || s0.ref === p.ref); } finally { mute = false; st.busy = ''; }
    x.part = p; s0.scouts = seriesOf(p)[0].scouts; s0.ref = p.ref; s0.scanned = false; s0.stage = 'rx'; st.armed = null; st.ssel = 0; b.setScout(p.scout[0], p.scout[1]); showName(); show(0);
  }
  // on the gantry's display: the procedure and its landmark, and the patient unless that was turned off
  const showName = () => { const x = st.exam, p = x && (x.part || x.protocol); b.gantryName(x && st.gantryInfo ? x.patient.name.replace(/ \(GENERATED NAME\)/, '').slice(0, 24) : '', p && { name: p.name, land: p.ref }); };
  // put a series on the console and on the scanner
  function show(i) {
    const e = st.edit || st.exam; e.cur = Math.max(0, Math.min(e.series.length - 1, i)); st.sel = 0; const s = cur();
    if (s.kind === 'rx') { st.slot = s.recons[0].slot; push2(); }
    if (!st.edit) st.armed = st.after = null; dirty();
  }
  const push2 = () => { const s = cur(); if (!s || s.kind !== 'rx' || st.scanning) return; mute = true; const order = [...s.recons].sort((x, y) => x.slot - y.slot); b.load(s.groups, order, Math.min(st.sel, s.groups.length - 1)); mute = false; };
  // after any change to the prescription
  function edited(reload = false) {
    const s = cur(); if (s.kind === 'rx') { s.groups.forEach((v, i) => C.settle(v, i === 0)); C.settleMPR(s.groups); if (s.stage !== 'rx') { s.stage = 'rx'; st.armed = null; } if (reload) push2(); else b.sync(); } else { if (s.stage !== 'rx') { s.stage = 'rx'; st.armed = null; } if (!st.edit) b.setScout(s.scouts[0].start, s.scouts[0].end); }
    dirty();
  }
  const select = (i) => { st.sel = i; b.setActive(i); dirty(); };
  const linked = () => { const s = cur(); return !!(s?.flags?.injector && b.contrast.on); };
  // contrast for the series: the room's own injector, where the patient on the couch has vessels to follow
  const canEnhance = () => !document.getElementById('ctrstOn')?.disabled;
  function setContrast(on) { if (b.contrast.on !== on && canEnhance()) document.getElementById('ctrstOn').click(); }

  /* ---- dose: what each row, the series and the exam come to */
  function doseRows(s) {
    const rows = s.groups.map((v, i) => { const d = b.dose(i), n = noteFor(d.phantom); return { v, ctdi: d.ctdiVol, dlp: d.dlp, eff: C.doseEfficiency(v), ph: d.phantom, nv: n.ctdi, dlpNV: n.dlp }; });
    let prep = null; if (s.prep.on) { const v = s.groups[0], q = b.monitorDose({ kv: v.kv, ma: s.prep.ma, rotSpeed: 0.5, beamColl: 5, sfovMM: C.SFOVS.find(([k]) => k === v.sfov)[1] }, 1), n = s.monScans || 10; prep = { ctdi: q.ctdiVol * n, dlp: q.dlp * n }; }
    const peak = b.peak() + (prep && s.groups.some((v) => Math.min(v.start, v.end) - 17 <= s.prep.loc && Math.max(v.start, v.end) + 17 >= s.prep.loc) ? prep.ctdi : 0);
    return { rows, prep, peak: Math.max(peak, prep?.ctdi || 0), total: rows.reduce((a, r) => a + r.dlp, 0) + (prep?.dlp || 0), got: rows.reduce((a, r) => a + (r.v.done ? r.dlp : 0), 0) + (s.monScans ? prep?.dlp || 0 : 0) };
  }
  const noteFor = (ph) => { const p = (st.edit || st.exam)?.protocol, own = p && (st.notify[C.libKey(p)] || p.notify); return { ctdi: own?.ctdi || (ph === 'head' ? 80 : 50), dlp: own?.dlp || null }; };

  /* ---------------------------------------------------------------- Confirm */
  async function confirm() {
    if (cur().kind === 'rx') { const g = cur().groups.filter((v) => !v.done), out = g.findIndex((v) => C.isStepped(v) && C.imagesOf(v) > 1024 || C.imagesPerPass(v) > 1024); g.forEach((v) => { v.setS = v.setE = true; });
      if (out >= 0) { ask('Confirm', `Group ${cur().groups.indexOf(g[out]) + 1} has more than 1024 images. Increase the interval or shorten the range.`, ['Close']); return; } }
    const s = cur(), cap = A.dlg.maxMA(), over = (s.groups || []).filter((v) => !v.done && !v.gsi && (v.ma.auto ? v.ma.max : v.ma.manual) > cap);
    if (over.length && s.kind === 'rx') { if (await ask('Tube Warm-Up', `The tube has not been warmed up. Until it is, the mA is limited to ${cap}.`) === 'Cancel') return; over.forEach((v) => { v.ma.max = Math.min(cap, v.ma.max); v.ma.min = Math.min(cap, v.ma.min); v.ma.manual = Math.min(cap, v.ma.manual); }); b.sync(); }
    if (s.kind === 'scout') { arm({ kind: 'scout', s }); return; }
    if (!st.exam.series[0].scanned) { await ask('Confirm', 'The scouts have not been scanned.', ['Close']); return; }
    if (s.groups.some((v) => v.type === 'Cardiac' && !v.done) && !b.ecg.signal() && !(st.ecg.based === 'Recorded' && st.ecg.rec) && await ask('ECG &amp; Gating', `There is no ECG signal. The series will be scanned at ${A.screens.hrNow()} BPM.`) === 'Cancel') return;
    takeRate(); const d = doseRows(s), warn = C.confirmWarnings({ rows: d.rows.filter((r) => !r.v.done), peak: d.peak, alert: st.alert });
    for (const w of warn) {
      if (w.kind === 'alert') {
        const val = { why: '' };
        const r = await ask('Dose Check: alert value exceeded', `${w.text}<div style="margin:14px 0 6px">Diagnostic reason <small>(at most 64 characters)</small></div><input class="in" id="ccWhy" maxlength="64" style="width:100%">`, ['Confirm', 'Cancel'], { extra: 60, check: (i) => { val.why = document.getElementById('ccWhy')?.value.trim() || ''; return i === 1 || !!val.why; } });
        if (r === 'Cancel') return; st.notifyLog.unshift({ t: Date.now(), exam: st.exam.number, series: s.number, value: Math.round(d.peak), why: val.why }); save('doselog', st.notifyLog.slice(0, 100)); log('Dose Check alert confirmed');
      } else if (await ask(w.kind === 'notify' ? 'Dose Check: notification value exceeded' : 'Confirm', w.text) === 'Cancel') return;
    }
    const gi = s.groups.findIndex((v) => !v.done); arm({ kind: 'rx', s, gi }); b.setActive(gi); b.tilt(s.groups[gi].tilt);
  }
  // confirmed: the progress screen takes the place of the prescription, and the gantry sets off. Start Scan
  // is lit when it is up to speed and the couch is in place (a scout is taken with the tube standing still)
  const SPIN_S = 5;
  function arm(m) {
    if (m.kind === 'rx') { b.gantry(m.gi === 0 && m.s.prep.on ? PREP_ROT : m.s.groups[m.gi].rot, SPIN_S); m.turning = true; }
    m.s.stage = 'confirmed'; st.armed = m; st.hold = null; st.run = { i: m.kind === 'rx' ? m.gi : Math.max(0, m.s.scouts.findIndex((r) => !r.taken)), stage: 'wait', t0: Date.now(), s: 0, delay: {}, first: m.gi ?? 0 }; st.after = null;
    if (A.mon.shown && !A.mon.popped) A.mon.toggle(false); dirty();
  }
  // a series whose every scout or group has been taken is complete, however it came to be
  function finished(s) {
    if (s.scanned) return true;
    if (s.kind === 'scout') { if (!s.scouts.every((r) => r.taken)) return false; s.scanned = true; s.stage = 'done'; return true; }
    if (!s.groups.every((v) => v.done)) return false; close_(s); return true;
  }
  const push3 = (s) => { mute = true; b.load(s.groups, [...s.recons].sort((x, y) => x.slot - y.slot), 0); mute = false; };
  function close_(s) { s.groups = s.groups.filter((v) => v.done); push3(s); s.scanned = true; s.stage = 'done'; s.dose = doseRows(s); st.exam.dlp += s.dose.total; log(`Series ${s.number} complete`, `Series ${s.number}`); }
  // a series left with only some of its groups scanned is closed on those
  const closePartial = () => { const part = st.exam.series.filter((s) => s.kind === 'rx' && !s.scanned && s.groups.some((v) => v.done)); part.forEach(close_); if (part.length && cur()?.kind === 'rx') push2(); };

  /* ---------------------------------------------------------------- scanning */
  const begin = (m) => { m.running = true; st.scanning = true; st.prog = { scan: 0, recon: null, t0: Date.now(), t: 0 }; dirty(); };
  // the scan is over. Its progress screen stays (`after`) until the operator moves on
  const over = (m) => { st.after = m; st.run = { ...st.run, i: -1, stage: 'over' }; dirty(); };
  const done = () => { b.pause(false); st.hold = null; st.scanning = false; st.xray = false; st.hint = ''; st.prog.scan = null; st.prog.recon = null; dirty(); };
  async function runScouts(m) {
    const s = m.s, rows = s.scouts.filter((r) => !r.taken).map((r) => ({ ...r, src: r })); if (!rows.length) { s.scouts.forEach((r) => { r.taken = false; }); return runScouts(m); }
    rows.more = s.scouts.some((r) => r.taken); m.order = rows.map((r) => s.scouts.indexOf(r.src)); begin(m);
    if (!rows.more) b.setScout(s.scouts[0].start, s.scouts[0].end);
    const good = await b.scouts(rows); if (st.armed !== m) return;
    done(); st.armed = null; if (!good) { s.stage = 'rx'; dirty(); return; }
    over(m); s.scanned = true; s.stage = 'done'; b.windowScouts(s.scouts[0].ww, s.scouts[0].wl); log('Scouts complete', 'Series 1'); b.Sound.ct.done(); prime();
  }
  // the next series goes on the scouts, so that its box can be seen (and moved) once Next Series is pressed
  const prime = () => { const q = st.exam.series.find((r) => r.kind === 'rx' && !r.scanned); if (q) { mute = true; b.load(q.groups, [...q.recons].sort((x, y) => x.slot - y.slot), 0); mute = false; } };
  async function runSeries(m) {
    const s = m.s, first = m.gi, group0 = s.groups[first]; begin(m); if (s.iv) setContrast(true);
    const watch = s.prep.on && first === 0; if (linked() && !watch && !b.ctx().contrastRunning?.()) b.ctx().contrastStart?.();
    if (!first) s.monScans = 0; const mono = watch ? b.monitor(s.prep.loc, { sfovMM: C.SFOVS.find(([k]) => k === group0.sfov)[1], dfovMM: s.recons[0].dfov * 10, rl: s.recons[0].rl, ap: s.recons[0].ap }) : null;
    const eng = b.ct.groups.filter((g) => g.on && g.v && !g.v.done); if (mono) eng[0].delay = 0;
    const good = await b.run({ groups: mono ? [mono.g, ...eng] : eng, track: (g, alive) => A.prepRun(s, mono, alive, eng[0]),
      wait: async (g, gi, alive) => {
        if (g.monitor || gi === first) { m.spDone = true; return true; }
        m.gi = gi; b.setActive(gi); b.tilt(g.v.tilt); st.run = { ...st.run, i: gi, stage: 'wait', t0: Date.now() }; if (s.flags.autoScan) return alive();
        b.gantry(g.v.rot, SPIN_S); m.running = false; st.scanning = false; const go = await new Promise((r) => { m.release = r; dirty(); }); m.release = null; if (!go) return false; m.running = true; st.scanning = true; dirty(); return alive();
      } });
    if (st.armed !== m) return; done(); st.armed = null; b.tilt(0);
    if (!good) { s.stage = 'rx'; dirty(); return; }
    close_(s); over(m);
  }

  /* ---------------------------------------------------------------- the recon queue: 20 images a second */
  // kind: false for the recons of the scan itself, or 'Retro', or 'DMPR'
  function enqueue(entry, s, exam, kind = false, recons = entry.recons) {
    const jobs = recons.map((r) => ({ id: ++jobId, exam: exam.number, series: s.number, scan: entry.id, recon: r, slot: kind || 'R' + (r.slot || r.id), type: kind || 'Prospective', done: 0, total: b.reconSpan(entry, r).count, status: 'Queued', priority: !!s.flags?.priority }));
    if (s.flags?.priority) { const i = st.queue.findIndex((j) => j.status === 'Queued' && !j.priority); st.queue.splice(i < 0 ? st.queue.length : i, 0, ...jobs); } else st.queue.push(...jobs); return jobs;
  }
  let jobId = 0, last = Date.now(), turning = false;
  setInterval(() => {
    const now = Date.now(), dt = Math.min(1, (now - last) / 1000); last = now; if (!st.exams.length && !st.exam && !st.sys.run && !st.open) return;
    let j = st.queue.find((q) => q.status === 'Reconstructing');
    if (!j && !st.paused && (j = st.queue.find((q) => q.status === 'Queued'))) { j.status = 'Reconstructing'; dirty(); }
    if (j) {
      if (!b.scanOf(j.scan)) { j.status = 'Failed'; log(`Recon ${j.exam}/${j.series}/${j.slot} failed: no scan data`, 'Recon'); }
      else { j.done = Math.min(j.total, j.done + 20 * dt); if (j.watch !== false) A.mon.following(j); if (j.done >= j.total) { j.done = j.total; j.status = 'Done'; j.recon.computed = true; A.mon.finished(j); } }
      if (j.status === 'Done' || ['recon', 'rlist'].includes(screenName())) dirty();
    }
    if (turning && !st.armed) b.gantry(0); turning = !!st.armed?.turning;                       // no scan left to turn for
    A.prep?.tick(dt); A.mpr.tick();
    if (st.open) { if (st.prog.t0 && st.scanning) st.prog.t = (now - st.prog.t0) / 1000; A.screens.strip(); live(); tickDesk(); }
  }, 200);
  let deskT = 0; const tickDesk = () => { if (++deskT % 3 === 0 && !desk.matches(':active')) { const k = JSON.stringify([keys(), b.ct.tablePos, b.ctx().contrastClock?.()?.toFixed(0), st.hint, st.hold]); if (k !== tickDesk.k) { tickDesk.k = k; drawDesk(); } } };

  /* ---------------------------------------------------------------- ending the exam */
  function endExam(mpps) {
    if (st.scanning || st.armed) stopAll(); closePartial();
    const e = st.exam, scans = e.series.filter((s) => s.kind === 'rx' && s.scanned);
    e.mpps = mpps; e.ended = Date.now(); e.series.push({ kind: 'dose', number: 997, desc: 'Dose Report', scanned: true, rows: scans.map((s) => ({ s: s.number, desc: s.desc, d: s.dose })), dlp: e.dlp });
    if (e.from) { const q = st.schedule.find((r) => r.id === e.from); if (q) q.status = mpps === 'DEFER' ? 'N' : 'C'; }
    st.exams.unshift(e); if (st.exams.length > 20) { const old = st.exams.pop(); st.sessions = st.sessions.filter((q) => q.exam !== old); for (const s of b.storage().filter((x) => x.exam === old.number && !x.reserved)) b.drop(s.id); }
    st.exam = null; st.armed = st.after = null; st.screen = 'new'; st.over = []; st.dialogs = []; st.draft = null; mute = true; b.newExam(); mute = false; b.ecg.clear(); b.gantryName(''); setContrast(false); A.mon.show('img'); if (A.mon.shown && !A.mon.popped) A.mon.toggle(); log(`Exam ${e.number} ended${mpps ? ': ' + mpps : ''}`); dirty();
  }

  /* ---------------------------------------------------------------- the scanner talking back */
  let mute = false;
  function hook(type, d) {
    if (type === 'xray') { st.xray = d; dirty(); } else if (type === 'hint') { st.hint = st.scanning || st.exam ? String(d).replace(/^G(\d)/, 'Group $1') : ''; if (!st.scanning) st.hint = ''; }
    else if (type === 'scan') { st.prog.scan = 0; st.prog.s = d.s; st.prog.from = Date.now(); dirty(); }
    else if (type === 'progress') { const m = st.armed, r = st.run; if (!m || !r) return; const i = m.kind === 'scout' ? m.order?.[d.i] ?? d.i : d.i; if (d.stage === 'delay') r.delay[i] = d.s; Object.assign(r, { i, stage: d.stage, s: d.s || 0, t0: Date.now(), at: null }); if (d.stage === 'done' && m.kind === 'scout') m.s.scouts[i].taken = true; dirty(); }
    else if (type === 'ecg') { if (st.exam && !st.armed && !st.scanning) { takeRate(); if (cur()?.kind === 'rx' && !cur().scanned) A.edited(); } dirty(); }
    else if (type === 'scout') A.shots.set(d.row, d.shot);
    else if (type === 'hold') { if (st.run) st.run.at = d ? (Date.now() - st.run.t0) / 1000 : null; if (d) st.hold = 'held'; dirty(); }
    else if (type === 'recon') { st.prog.scan = null; st.prog.recon = d.f; }
    else if (type === 'stored') { const s = st.armed?.s; if (s) { Object.assign(d.entry, { exam: st.exam.number, series: s.number, group: d.i + 1, desc: s.desc, v: C.copy(d.g.v), ref: s.ref }); (s.scans ||= []).push(d.entry.id); d.entry.label = `${st.exam.number}/${s.number} · ${s.desc}` + (s.groups.length > 1 ? ' · G' + (d.i + 1) : ''); const jobs = enqueue(d.entry, s, st.exam); A.mpr.stored(s, d.i, d.entry, jobs); d.g.v.done = true; b.renderStorage(); if (A.mon.popped) A.mon.show('img'); } }
    else if (type === 'drag') { const s = cur(); d.g.v.setS = d.g.v.setE = true; if (s?.kind === 'rx') { if (s.stage !== 'rx') { s.stage = 'rx'; st.armed = null; } dirty(); } }
    else if (type === 'table') { if (st.open && !st.scanning) dirty(); if (b.ct.isocentred && examOpen()) document.getElementById('ctConsoleOpen')?.classList.add('flash'); }
    else if (((type === 'reset' && !mute) || type === 'rezero') && st.exam) {   // another patient, or another zero, in the room: the localizers go with it
      if (type === 'rezero' && st.armed) halt();
      st.exam.series[0].scanned = false; st.exam.series[0].stage = 'rx'; st.exam.series[0].scouts.forEach((r) => { r.taken = false; }); st.armed = st.after = null; st.scanning = false; st.sp = null; st.hold = null; st.run = null; st.exam.cur = 0; setTimeout(() => { const s = st.exam?.series[0]; if (s) b.setScout(s.scouts[0].start, s.scouts[0].end); }, 0); dirty();
    }
  }

  /* ---------------------------------------------------------------- opening, closing, sizing */
  function size() {
    if (!st.open) return; const narrow = innerWidth <= 900, W = narrow ? innerWidth - 16 : innerWidth - 16 - 12 - 262 - 16, H = innerHeight - 32, k = narrow ? Math.max(0.6, W / 1280) : Math.min(W / 1280, H / 1024);
    scr.style.transform = `scale(${k})`; fit.style.width = 1280 * k + 'px'; fit.style.height = 1024 * k + 'px'; A.k = k; A.mon.layout();
  }
  function open() { st.open = true; root.classList.add('show'); document.body.classList.add('cc-open'); document.getElementById('ctConsoleOpen')?.classList.remove('flash'); size(); draw(); }
  // the Help key: what any button or setting does (askHelp.js)
  const help = makeAsk({ host: root, button: () => deskEnd.querySelector('.ask-key'), text: HELP, shown: () => drawDesk() });
  function close() { help.off(); st.open = false; b.feed(null); A.mon.dock(); A.mon.away(); root.classList.remove('show'); document.body.classList.remove('cc-open'); }
  addEventListener('resize', size);
  addEventListener('keydown', (e) => {
    if (!st.open || e.repeat) return; if (e.target.closest?.('input,textarea,select')) { const d = e.target.id === 'ccEnt' && st.dialogs.at(-1); if (d && (e.key === 'Enter' || e.key === 'Escape')) { e.preventDefault(); e.stopPropagation(); if (e.key === 'Enter') d.act.enter('', d, e.target); else pop(); dirty(); } else if (e.key === 'Enter') e.target.blur(); return; }
    const top = st.dialogs.at(-1); if (top?.key) { if (top.key(e)) { e.preventDefault(); e.stopPropagation(); return; } }
    if (top) { if (e.key === 'Escape') { e.stopPropagation(); if (top.act.cancel) top.act.cancel('', top); else if (!top.act.b) pop(); } if (e.code === 'Space') { e.preventDefault(); e.stopPropagation(); } return; }
    const k = { KeyM: 'move', Space: 'start', Escape: 'stop' }[e.code]; if (k) { e.preventDefault(); e.stopPropagation(); key(k); }
  }, true);
  root.addEventListener('click', (e) => {
    const el = e.target.closest('[data-a]'); if (!el || el.disabled || el.classList.contains('dis')) return; if (el.tagName === 'BUTTON') el.blur();
    const [name, ...rest] = el.dataset.a.split(':'), arg = rest.join(':');
    if (name.startsWith('d.')) { const d = st.dialogs[+(el.closest('[data-d]')?.dataset.d ?? st.dialogs.length - 1)], n = name.slice(2); if (d.act[n]) d.act[n](arg, d, el); else if (n === 'cancel' || n === 'ok') { st.dialogs.splice(st.dialogs.indexOf(d), 1); } dirty(); return; }
    const fn = A.actions[name]; if (fn) { fn(arg, el, e); dirty(); } else console.warn('console: no action', name);
  });
  root.addEventListener('dblclick', (e) => { const el = e.target.closest('[data-dbl]'); if (el) { const [n, ...r] = el.dataset.dbl.split(':'); A.actions[n](r.join(':'), el, e); dirty(); } });
  const input = (e) => { const el = e.target.closest('[data-i]'); if (!el) return; const [name, ...rest] = el.dataset.i.split(':'); A.inputs[name]?.(rest.join(':'), el.type === 'checkbox' ? el.checked : el.value, el, e.type); if (e.type === 'change') dirty(); };
  root.addEventListener('change', input); root.addEventListener('input', input);

  Object.assign(A, { help, pause, fence, finished, closePartial, newLocalizers, close: () => { close(); b.ctx().setContent('3d'); }, log, cur, examOpen, screenName, dirty, push, pop, ask, keys, key, stopAll, startExam, show, showName, edited, select, linked, canEnhance, setContrast, doseRows, noteFor, confirm, enqueue, bringTo: (mm = landDepth(b.S.subject, (st.exam?.part || st.exam?.protocol)?.ref) ?? 0) => b.layAt(mm), clearTable: () => { if (!st.exam) { mute = true; b.newExam(); mute = false; dirty(); } }, endExam, findProtocol, findAny, seriesOf, open, reload: push2,
    actions: { ask: () => help.toggle(), pump: () => b.ctx().injectorOpen(true), close: () => A.close(), key, mon: () => A.mon.toggle(), monpop: () => A.mon.popOut(), inject: () => { const x = b.ctx(); if (x.contrastRunning?.()) x.contrastReset(); else x.contrastStart(); } }, inputs: {} });
  makePrep(A); A.mpr = makeMPR(A); A.dlg = makeDialogs(A); A.mon = makeMonitor(A); A.screens = makeScreens(A);
  return { key, open, state: st, app: A, start() { b.attach(hook, A.voice); }, leave() { if (st.scanning) stopAll(); if (st.exam) { st.exams.unshift(st.exam); st.exam.ended = Date.now(); } st.exam = null; st.edit = null; st.armed = st.after = null; st.draft = null; st.hint = ''; st.screen = 'new'; st.over = []; st.dialogs = []; A.mon.toggle(false); close(); b.gantryName(undefined); } };
}
