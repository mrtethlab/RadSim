/* ============================================================================
   MRI MODE — one patient through the magnet, start to finish.
   ============================================================================
   Six steps, in the order an MR department works, each one gated on the last:

     request    the order, the scanner, two identifiers                          zone II
     screen     the MR safety form: every yes is dealt with before anyone moves   zone II
     prep       gown, pockets, cannula, the ferromagnetic detector, the way in    zone II -> III
     position   the coil, the way round, ears, alarm ball, padding                zone IV
     landmark   the laser on the skin mark, SET, ISO, out of the room, door shut  zone IV
     console    localizer, plan, prescan, measure, look, next                     zone III

   What does the work: core/mrSafety (the form), core/mrProtocols (the program), core/mrSequence
   (what may run, and for how long), core/mrRecon by way of mriEngine (the pictures), core/mrSound by
   way of mriAudio. mriDesk.js is the prescription, mriViewer.js the pictures, mriModel.js the room.
   The scan runs on a clock of its own: 1x is real time, and it can be hurried or skipped.
   docs/mri.md has the whole of it.
   ============================================================================ */
import { apply, applyT, judge, rotation, stack, toScanner, unit } from './core/mrGeom.js';
import { EXAMS, idealStack, program, protocolOf } from './core/mrProtocols.js';
import { conflicts, derive, fmtTA, sarOf } from './core/mrSequence.js';
import { ACTIONS, FORGOTTEN, makePatient, POCKETS, resolve } from './core/mrSafety.js';
import { buildMRRoom, MAG } from './mriModel.js';
import { ask, load, stop as stopWorkers } from './mriEngine.js';
import { forget, newSeries, project3d, reformat, want, wantAll, windowOf, paint } from './mriSeries.js';
import { MRSound } from './mriAudio.js';
import { makePractice } from './mriPractice.js';
import { makeDesk } from './mriDesk.js';
import { makeViewer } from './mriViewer.js';
import { Sound } from './audio/sound.js';
import { during } from './loading.js';

const $ = (id) => document.getElementById(id);
const STAGES = [['request', 'Request', 'II'], ['screen', 'Screening', 'II'], ['prep', 'Preparation', 'II'], ['position', 'Position', 'IV'], ['landmark', 'Landmark', 'IV'], ['console', 'Scan', 'III']];
const COILS = { head: 'Head 20', knee: 'Knee 15', spine: 'Spine 32', body: 'Body 18' };
const ORDER = STAGES.map((s) => s[0]), idx = (s) => ORDER.indexOf(s);
const HOLD_MAX = 22;                                       // seconds this patient holds a breath without moving

let tutor = null, ctx = null, room = null, building = null, desk = null, viewer = null, loop = 0, last = 0, X = null, seed = 1 + Math.floor(Math.random() * 9000), cold = null, prepTone = null;

/* ---------------------------------------------------------------- the state of one exam */
function fresh(o = {}) {
  const exam = o.exam || 'brain', gd = exam === 'abdomen' || !!o.gd;
  return { stage: 'request', exam, b0: o.b0 || 3, angio: !!o.angio && exam === 'brain', gd, pt: makePatient(seed, exam, { contrast: gd }), ids: false, res: {}, open: null, signed: false,
    prep: { gown: false, pockets: {}, told: false, iv: false, breath: false, forgot: true, gate: '', chair: null }, pos: { coil: null, plug: false, dir: null, on: {}, arms: null }, tab: { y: MAG.YDOWN, z: MAG.HOME, goal: null, jog: null }, laser: false, lm: { set: false, err: 0, iso: false },
    door: 0, doorGoal: 0, steps: [], cur: null, run: null, clock: 0, sed: 0, inj: null, adjusted: false, log: [], view: 'room', speed: 1, series: [], alarmAt: null, field: true, ended: false, over: false };
}
const E = () => EXAMS[X.exam], short = (x) => { const t = x.title.replace('MRI ', ''); return t[0].toUpperCase() + t.slice(1); };
const slip = (where, text) => { if (!X.log.some((l) => l.text === text)) X.log.push({ where, text }); };
const zoneNow = () => (X.stage === 'position' || X.stage === 'landmark' ? 'IV' : X.stage === 'console' ? 'III' : X.stage === 'prep' && X.prep.gate === 'ok' ? 'III' : 'II');
const bodyPlace = () => room.places[E().landmark.body];

/* ---------------------------------------------------------------- what is left to do at a step */
const NEED = {
  request: () => [!X.ids && 'Check two identifiers'],
  screen: () => [X.pt.form.some((f) => f.yes && !X.res[f.id]?.ok) && 'Deal with every yes', !X.signed && 'Sign the form'],
  prep: () => [!X.prep.gown && 'Gown', POCKETS.some((p) => !X.prep.pockets[p]) && 'Empty the pockets', X.gd && !X.prep.iv && 'Cannula', E().breath && !X.prep.breath && 'Practise the breath-hold', !X.prep.told && 'Explain the scan', X.prep.gate !== 'ok' && 'Metal detector', X.prep.chair !== 'mr' && X.prep.chair !== 'walk' && 'Way into the room'],
  position: () => [!X.pos.dir && 'Direction', X.pos.coil !== E().coil && 'Coil', !X.pos.plug && 'Plug the coil in', !(X.pos.on.plugs && X.pos.on.phones) && 'Ear protection', !X.pos.on.ball && 'Alarm ball', X.pos.arms !== 'sides' && 'Arms', !X.pos.on.pads && 'Padding', E().breath && !X.pos.on.belt && 'Respiratory belt'],
  landmark: () => [X.tab.y < MAG.YUP - 0.05 && 'Table up', !X.lm.set && 'Set the landmark', !X.lm.iso && 'Move to the isocentre', X.doorGoal && 'Close the door'],
  console: () => [],
};
const need = (s = X.stage) => NEED[s]().filter(Boolean);

/* ---------------------------------------------------------------- the left column */
const btn = (act, label, o = {}) => `<button type="button" class="mrb ${o.cls || ''}${o.on ? ' on' : ''}" data-act="${act}"${o.v != null ? ` data-v="${o.v}"` : ''}${o.dis ? ' disabled' : ''}${o.title ? ` title="${o.title}"` : ''}>${label}</button>`;
const grp = (t, inner, side = '') => `<div class="grp"><div class="lab">${t}${side ? `<em>${side}</em>` : ''}</div><div class="bod">${inner}</div></div>`;
const seg = (act, list, cur, cls = '') => `<div class="mrseg ${cls}">${list.map(([v, t]) => `<button type="button" data-act="${act}" data-v="${v}" class="${String(v) === String(cur) ? 'on' : ''}">${t}</button>`).join('')}</div>`;
const task = (act, t, done, o = {}) => `<button type="button" class="mrtask${done ? ' done' : ''}${o.hot ? ' hot' : ''}" data-act="${act}"${o.v != null ? ` data-v="${o.v}"` : ''}${o.dis ? ' disabled' : ''}><i></i><span>${t}${o.sub ? ` <small>${o.sub}</small>` : ''}</span></button>`;
const next = (label, act = 'next') => { const n = need(); return `<button type="button" class="mrnext${n.length ? '' : ' go'}" data-act="${act}" data-at="${X.stage}">${label}</button>${btn('scan', 'Skip to scanning', { cls: 'wide ghost mrtoscan' })}`; };
const ICON = {
  brain: '<path d="M16 26c-6-2-8-8-6-13S18 4 25 5s12 6 11 13c0 4 3 5 2 7l-3 2c0 5-2 7-7 6v5H16z"/>', lspine: '<path d="M20 4h9v6h-9zM19 12h9v6h-9zM19 20h9v6h-9zM20 28h9v6h-9zM22 36h8l-2 6h-5z"/>',
  knee: '<path d="M17 3h13v13l3 5-3 5v15H18V26l-3-5 2-5zM13 18a4 5 0 0 0 0 7"/>', abdomen: '<path d="M8 15c9-6 23-6 31-2 1 7-5 10-13 11-6 1-9 9-15 8-4-4-5-12-3-17z"/>',
};

function patientCard() {
  const p = X.pt;
  return `<div class="mrcard"><b>${p.name}</b><small>${p.tag}</small><div><span>ID <i>${p.id}</i></span><span><i>${p.age} ${p.sex}</i></span><span><i>${p.kg} kg</i></span><span><i>${p.cm} cm</i></span></div></div>`;
}
const VIEW = {
  request() {
    const e = E();
    return grp('Examination', `<div class="mrexams">${Object.entries(EXAMS).map(([k, x]) => `<button type="button" data-act="exam" data-v="${k}" class="${k === X.exam ? 'on' : ''}"><svg viewBox="0 0 48 46" aria-hidden="true">${ICON[k]}</svg>${short(x)}</button>`).join('')}</div>${X.exam === 'brain' ? `<div class="mradd">${btn('angio', 'Angiogram <small>time of flight</small>', { on: X.angio })}${btn('gd', 'Gadolinium', { on: X.gd })}</div>` : ''}`)
      + grp('Scanner', seg('b0', [[1.5, '1.5 T'], [3, '3 T']], X.b0))
      + grp('Request', `${patientCard()}<div class="mrorder"><b>${e.order}${X.gd && X.exam === 'brain' ? '' : ''}</b><span>${e.reason}</span></div><div class="mrpair">${task('ids', 'Name and ID match the wristband', X.ids)}${btn('newpt', '↻ Next patient', { cls: 'ghost' })}</div>`)
      + next('Call the patient in');
  },
  screen() {
    const stopped = X.pt.form.find((f) => X.res[f.id]?.stop);
    const rows = X.pt.form.map((f) => {
      const r = X.res[f.id], yes = f.yes;
      const act = yes && X.open === f.id && !r?.ok ? `<div class="mracts">${Object.entries(ACTIONS).map(([k, t]) => btn('act', t, { v: `${f.id}:${k}` })).join('')}</div>` : '';
      return `<div class="mrq${yes ? ' yes' : ''}${r?.ok ? (r.stop ? ' stop' : ' ok') : ''}"><button type="button" data-act="q" data-v="${f.id}"${yes && !r?.ok ? '' : ' disabled'}><span>${f.q}</span><b>${yes ? 'YES' : 'NO'}</b></button>${yes ? `<p>${yes.a}</p>` : ''}${r && !r.ok ? `<p class="no">${r.text}</p>` : ''}${r?.ok ? `<p class="then">${r.text}</p>` : ''}${act}</div>`;
    }).join('');
    return grp('MR safety form', rows, 'zone II') + (stopped ? `<div class="mrstop"><b>NOT SCANNED TODAY</b></div><button type="button" class="mrnext go" data-act="newpt">Next patient</button>`
      : grp('Weight and height', `<div class="row"><div class="rl">Measured <small>sets the SAR limit</small></div><span class="valchip">${X.pt.kg} kg · ${X.pt.cm} cm</span></div>${task('sign', 'Patient and technologist sign', X.signed, { dis: X.pt.form.some((f) => f.yes && !X.res[f.id]?.ok) })}`) + next('To the changing room'));
  },
  prep() {
    const p = X.prep;
    return grp('Changing room', `${task('gown', 'Into a gown', p.gown, { sub: 'no metal thread, no pockets' })}${POCKETS.map((t) => task('pocket', t, p.pockets[t], { v: t, sub: 'locker' })).join('')}`, 'zone II')
      + grp('Before the scan', `${task('told', 'Explain', p.told, { sub: 'noise, stillness, how long, the ball' })}${X.gd ? task('iv', 'Cannula, 20 G', p.iv, { sub: 'flushed with saline' }) : ''}${E().breath ? task('breath', 'Practise the breath-hold', p.breath) : ''}`)
      + grp('Metal detector', `<div class="mrgate ${p.gate}">${p.gate === 'alarm' ? `ALARM: ${FORGOTTEN[X.pt.seed % FORGOTTEN.length]}` : p.gate === 'ok' ? 'CLEAR' : 'READY'}</div>${p.gate === 'alarm' ? btn('unforget', 'Take it off', { cls: 'wide hot' }) : btn('gate', 'Walk through', { cls: 'wide', dis: p.gate === 'ok' || !p.gown })}`, 'zone III')
      + grp('Into the room', `<div class="mrpair3">${[['walk', 'On foot'], ['mr', 'Aluminium chair <em class="cond">MR Conditional</em>'], ['ward', 'Ward wheelchair <em class="unsafe">MR Unsafe</em>']].map(([v, t]) => btn('chair', t, { v, on: p.chair === v, dis: p.gate !== 'ok' })).join('')}</div>`)
      + next('Into the magnet room');
  },
  position() {
    const p = X.pos;
    return grp('Direction', seg('dir', [['HFS', 'Head first'], ['FFS', 'Feet first']], p.dir), 'supine')
      + grp('Coil', `<div class="mrcoils">${Object.entries(COILS).map(([k, t]) => btn('coil', t, { v: k, on: p.coil === k })).join('')}</div>${task('plug', 'Plug in, cable straight', p.plug, { dis: !p.coil, sub: 'no loops' })}`)
      + grp('Hearing', task('ear', 'Ear plugs', p.on.plugs, { v: 'plugs' }) + task('ear', 'Headphones', p.on.phones, { v: 'phones' }))
      + grp('Comfort and burns', `${task('put', 'Alarm ball in the hand', p.on.ball, { v: 'ball' })}<div class="row"><div class="rl">Arms</div>${seg('arms', [['belly', 'Hands clasped'], ['sides', 'At the sides']], p.arms, 'sm')}</div>${task('put', 'Pads: skin to skin, skin to bore', p.on.pads, { v: 'pads' })}${X.exam !== 'knee' ? task('put', 'Wedge under the knees', p.on.wedge, { v: 'wedge' }) : task('put', 'Pads round the knee', p.on.kneepads, { v: 'kneepads' })}${task('put', 'Blanket', p.on.sheet, { v: 'sheet' })}${E().breath ? task('put', 'Respiratory belt', p.on.belt, { v: 'belt' }) : ''}`)
      + next('To the landmark');
  },
  landmark() {
    const up = X.tab.y > MAG.YUP - 0.05, busy = !!X.tab.goal, l = X.lm;
    return grp('Landmark', `<div class="mrmark">${E().landmark.name}</div>${btn('laser', 'Laser', { on: X.laser, cls: 'wide laser', dis: l.set })}<div class="mrlook">Eyes closed</div>`)
      + grp('Table', `<div class="mrtable"><output id="mrTabRo">----</output><button type="button" data-jog="up" ${busy || l.iso ? 'disabled' : ''}>▲<small>Up</small></button><button type="button" data-jog="down" ${busy || l.set ? 'disabled' : ''}>▼<small>Down</small></button><button type="button" data-jog="in" ${!up || busy || l.set ? 'disabled' : ''}>In</button><button type="button" data-jog="out" ${!up || busy || l.set ? 'disabled' : ''}>Out</button><button type="button" data-jog="in1" ${!up || busy || l.set ? 'disabled' : ''}>In<small>1 mm</small></button><button type="button" data-jog="out1" ${!up || busy || l.set ? 'disabled' : ''}>Out<small>1 mm</small></button></div><div class="row"><div class="rl">Laser</div><span class="valchip" id="mrLas">—</span></div>`)
      + grp('Centre', `<div class="mrpair">${btn('set', '⌖ Set', { cls: 'big red', dis: !X.laser || !up || busy || l.set })}${btn('iso', 'ISO', { cls: 'big green', dis: !l.set || busy || l.iso })}</div>${l.set && !l.iso ? btn('unset', 'Clear', { cls: 'wide ghost', dis: busy }) : ''}`)
      + grp('Leave the room', task('door', 'Close the door', !X.doorGoal, { dis: !l.iso, sub: 'the room is a radio shield' }), 'zone III')
      + next('To the console');
  },
  console() {
    const rows = X.steps.map((s, i) => { const run = X.run?.s === s; return `<div class="mrstep ${s.status}${s === X.cur ? ' cur' : ''}${run ? ' run' : ''}" data-act="pick" data-v="${i}" role="button" tabindex="0"><i></i><span>${s.name}<small>${s.def.gd ? (s.def.gd < 100 || s.def.gd === 180 ? `+${s.def.gd} s ` : '+5 min ') : ''}${s.def.want ? s.def.want.split(':')[0] : 'Three planes'}</small></span><em>${fmtTA(derive(s.p, X.b0).taMs)}</em></div>`; }).join('');
    const c = X.cur;
    return grp('Program', `<div class="mrprog">${rows}</div><div class="mrpair">${btn('again', 'Repeat', { dis: !c, title: 'Add this measurement again' })}${btn('drop', 'Remove', { dis: !c || c.status !== 'todo' || X.run?.s === c })}</div>`, `${fmtTA(X.steps.filter((s) => s.status === 'todo').reduce((a, s) => a + derive(s.p, X.b0).taMs, 0))} left`)
      + (c ? grp('Open', `<div class="mropen"><b>${c.name}</b><span>${c.def.want || 'Three planes through the isocentre'}</span>${c.def.at ? `<b class="pl">Slices</b><span>${c.def.plan || E().plan[c.def.at[0]]}</span>` : ''}</div>`) : '');
  },
};
function column() {
  const el = $('mrCol'); if (!el || !X) return; const k = idx(X.stage), pad = el.querySelector('.pad'), top = pad.scrollTop;
  $('mrZone').textContent = `ZONE ${zoneNow()}`; $('mrZone').className = 'u z' + zoneNow(); $('mrColT').innerHTML = X.stage === 'console' ? '<b>PROGRAM</b> / MR' : '<b>PROCEDURE</b> / MR';
  $('mrSteps').innerHTML = STAGES.map(([id, t], i) => `<li class="${i < k ? 'done' : i === k ? 'cur' : ''}"><i>${i < k ? '✓' : i + 1}</i><span>${t}</span></li>`).join('');
  $('mrBody').innerHTML = VIEW[X.stage](); pad.scrollTop = top;
}
function flash(list) { const n = $('mrToast'); n.innerHTML = list; n.classList.remove('show'); void n.offsetWidth; n.classList.add('show'); clearTimeout(flash.t); flash.t = setTimeout(() => n.classList.remove('show'), 4200); }

// (the tutorial can come back here from the console: another scanner or program starts the list again)
function restep() { if (!X.steps.length) return; X.steps = []; X.cur = null; X.series = []; viewer.clear(); desk.clear(); }

/* ---------------------------------------------------------------- the buttons */
const DO = {
  exam(v) { if (v === X.exam) return; const o = { exam: v, b0: X.b0 }; X = fresh(o); reset3d(); volume().catch(() => {}); },
  b0(v) { if (+v !== X.b0) restep(); X.b0 = +v; }, angio() { restep(); X.angio = !X.angio; }, gd() { X = Object.assign(fresh({ exam: X.exam, b0: X.b0, angio: X.angio, gd: !X.gd }), { ids: X.ids }); },
  newpt() { seed++; X = fresh({ exam: X.exam, b0: X.b0, angio: X.angio, gd: X.gd && X.exam === 'brain' }); reset3d(); go('request'); viewer.clear(); desk.clear(); },
  ids() { X.ids = !X.ids; }, q(v) { X.open = X.open === v ? null : v; },
  act(v) { const [id, a] = v.split(':'), r = resolve(X.pt.form.find((f) => f.id === id), a); X.res[id] = r; if (!r.ok) slip('Screening', `${X.pt.form.find((f) => f.id === id).q}: “${ACTIONS[a]}”. ${r.text}.`); else { X.open = null; if (r.noGd && X.gd) { X.gd = false; flash('No gadolinium for this patient'); } } },
  sign() { X.signed = !X.signed; }, gown() { X.prep.gown = !X.prep.gown; }, pocket(v) { X.prep.pockets[v] = !X.prep.pockets[v]; }, told() { X.prep.told = !X.prep.told; }, iv() { X.prep.iv = !X.prep.iv; },
  breath() { X.prep.breath = !X.prep.breath; if (X.prep.breath) { Sound.play('breathIn'); setTimeout(() => X?.stage === 'prep' && Sound.play('breathNormal'), 1000 * (Sound.duration('breathIn') || 4) + 3000); } },
  gate() { const p = X.prep, left = POCKETS.some((k) => !p.pockets[k]); if (left) { MRSound.beep(1250, 0.16, 5); slip('Metal detector', 'Walked up to the detector with things still in the pockets.'); flash('ALARM: empty the pockets first'); return; } if (p.forgot) { p.gate = 'alarm'; MRSound.beep(1250, 0.16, 5); } else { p.gate = 'ok'; MRSound.beep(660, 0.22, 1, 'sine'); } },
  unforget() { X.prep.forgot = false; X.prep.gate = ''; },
  chair(v) { if (v === 'ward') { X.prep.chair = null; MRSound.beep(1250, 0.16, 5); slip('Zone IV', 'A steel ward wheelchair was taken to the magnet room door. It would fly into the bore.'); flash('Stopped at the door: steel'); } else X.prep.chair = v; },
  dir(v) { X.pos.dir = v; if (!E().dir.includes(v)) flash(`${E().title}: ${E().dir[0] === 'HFS' ? 'head' : 'feet'} first`); }, coil(v) { X.pos.coil = v; X.pos.plug = false; if (v !== E().coil) slip('Coil', `${COILS[v]} put on for ${E().title}.`); }, plug() { X.pos.plug = !X.pos.plug; if (X.pos.plug) MRSound.beep(990, 0.09, 1, 'sine'); },
  ear(v) { X.pos.on[v] = !X.pos.on[v]; }, put(v) { X.pos.on[v] = !X.pos.on[v]; }, arms(v) { X.pos.arms = v; if (v === 'belly') { slip('Burns', 'Hands clasped: the arms and trunk make a loop that can carry current.'); flash('Clasped hands close a loop: burns'); } },
  laser() { X.laser = !X.laser; if (X.laser) flash('Laser on: eyes closed'); },
  set() { X.lm.err = room.bodyZ(MAG.LASER - X.tab.z) - bodyPlace()[2]; X.lm.set = true; X.laser = false; MRSound.beep(1100, 0.12, 1, 'sine'); }, unset() { X.lm.set = false; X.lm.iso = false; X.laser = true; },
  iso() { X.tab.goal = { z: X.tab.z - MAG.LASER, then: () => { X.lm.iso = true; } }; }, door() { X.doorGoal = X.doorGoal ? 0 : 1; },
  pick(v) { X.cur = X.steps[+v]; desk.refresh(); hud(); }, again() { const s = X.cur; if (!s) return; const n = makeStep(s.def, s); n.name = s.name.replace(/(_r\d+)?$/, (m) => `_r${m ? +m.slice(2) + 1 : 2}`); X.steps.splice(X.steps.indexOf(s) + 1, 0, n); X.cur = n; desk.refresh(); }, drop() { const i = X.steps.indexOf(X.cur); X.steps.splice(i, 1); X.cur = X.steps[Math.min(i, X.steps.length - 1)] || null; desk.refresh(); },
  // straight to the console, for whoever came to scan: the rest of the procedure done, and done right. The
  // safety form is a no throughout (a yes could stop the exam, drop the contrast, or squeeze the ball in the magnet)
  async scan() {
    if (tutor.busy) return; tutor.busy = true;
    X.pt.form = X.pt.form.map((f) => ({ ...f, yes: null })); X.res = {}; X.open = null;
    try { await tutor.bring('loc'); } finally { tutor.busy = false; }
  },
  next() {
    const n = need(); if (n.length) { flash(`<b>First</b> ${n.join(' · ')}`); document.querySelectorAll('#mrBody .mrtask:not(.done):not(:disabled), #mrBody .mrseg:not(:has(.on)), #mrBody .mrcoils').forEach((e) => { e.classList.add('miss'); setTimeout(() => e.classList.remove('miss'), 1600); }); return; }
    if (X.stage === 'position' && !E().dir.includes(X.pos.dir)) { flash(`${E().title}: ${E().dir[0] === 'HFS' ? 'head' : 'feet'} first`); slip('Position', 'Put on the table the wrong way round.'); return; }
    if (X.stage === 'landmark' && Math.abs(X.lm.err) > 60) { flash('The part is outside the even field: set the landmark again'); slip('Landmark', `The laser was ${Math.round(Math.abs(X.lm.err))} mm off the mark.`); X.lm.set = X.lm.iso = false; X.doorGoal = 1; X.laser = true; X.tab.goal = { z: X.tab.z + MAG.LASER }; return; }
    go(ORDER[idx(X.stage) + 1]);
  },
};
function onClick(e) {
  const b = e.target.closest('[data-act]'); if (!b || b.disabled || !X) return; const f = DO[b.dataset.act]; if (!f) return; f(b.dataset.v); column(); mriSyncScene(); hud();
}

/* ---------------------------------------------------------------- moving through the exam */
const ORBIT = { request: [1.12, 0.26, 455, [0, -22, 70]], screen: [-0.22, 0.14, 330, [-330, 6, 372]], prep: [-0.22, 0.14, 330, [-330, 6, 372]], position: null, landmark: [0.72, 0.52, 235, [0, -8, 104]], console: [1.18, 0.40, 300, [0, -10, 60]] };
let glide = null;
function lookAt(o) { const t = ctx.three; if (!o) return; const a = t.getOrbit(), c = $('view'), w = Math.max(1, Math.min(1.5, 0.9 * c.clientHeight / Math.max(1, c.clientWidth))); glide = { a: [a.az, a.el, a.rad, ...a.t], b: [o[0], o[1], o[2] * w, ...o[3]], t: 0 }; const d = glide.b[0] - glide.a[0]; glide.a[0] += Math.round(d / (2 * Math.PI)) * 2 * Math.PI; }
function stageView() {
  if (X.stage !== 'position') return lookAt(ORBIT[X.stage]);
  const z = room ? X.tab.z + room.zOf(bodyPlace()[2], X.pos.dir || 'HFS') : 180; lookAt([0.86, 0.62, 250, [0, -40, X.pos.dir ? z + (X.pos.dir === 'HFS' ? 12 : -12) : 200]]);
}
function go(stage) {
  X.stage = stage; $('mrToast').classList.remove('show');
  if (stage === 'prep' || stage === 'position') X.doorGoal = 1;
  if (stage === 'console' && !X.steps.length) openConsole();
  setView(stage === 'console' ? 'console' : 'room'); stageView(); column(); hud(); mriSyncScene();
}
function setView(v) {
  if (v !== 'room' && X.stage !== 'console') return; X.view = v; const b = document.body; b.classList.toggle('mr-desk', v === 'console'); b.classList.toggle('mr-view', v === 'images');
  $('mrDesk').hidden = v !== 'console'; $('mrView').hidden = v !== 'images'; desk.open(v === 'console'); viewer.open(v === 'images');
  document.querySelectorAll('#mrTabs button').forEach((x) => { x.classList.toggle('on', x.dataset.v === v); x.disabled = x.dataset.v !== 'room' && X.stage !== 'console'; }); place(); listen();
}
/* The 3D view in its corner of the console: the camera on the patient. */
function place() {
  const c = $('view'); if (!c) return; if (!X || X.view !== 'console') { for (const k of ['left', 'top', 'width', 'height']) c.style[k] = ''; return; }
  const r = desk.camBox(), b = c.parentElement.getBoundingClientRect(); if (r.width < 8) return; c.style.left = r.left - b.left + 1 + 'px'; c.style.top = r.top - b.top + 1 + 'px'; c.style.width = r.width - 2 + 'px'; c.style.height = r.height - 2 + 'px';
}
function listen() { if (!X) return; MRSound.set({ place: X.listen || (X.view === 'room' && X.stage !== 'console' ? 'room' : X.view === 'room' ? 'room' : 'control') }); }

function makeStep(def, from) {
  const e = E(), src = def.copyOf ? X.steps.find((s) => s.def.id === def.copyOf) : null, p = from ? { ...from.p } : src ? { ...src.p } : protocolOf(X.exam, def, X.b0), s = { def, name: def.name, p, p0: { ...p }, phase: def.phase || 'r', sat: def.sat || null, status: 'todo', series: [] };
  if (def.loc) s.st = stack(e.loc.planes[0], [0, 0, 0]); else if (from) { s.st = { ...from.st }; s.phase = from.phase; s.sat = from.sat; } else { const w = idealStack(X.exam, def), lm = e.landmark.o; s.st = stack(def.at[0], w.c.map((v, i) => v - lm[i])); }
  if (p.resp == null && e.region === 'body') { p.resp = 'off'; s.p0.resp = 'off'; } s.st0 = { ...s.st }; s.phase0 = s.phase; s.sat0 = s.sat; return s;
}
function openConsole() {
  const e = E(), a = X.pt.pose, lm = e.landmark.o; X.pose = { R: rotation(a[0] * e.pose[0], a[1] * e.pose[1], a[2] * e.pose[2]), o: [lm[0] + a[1] * 4, lm[1] + a[2] * 4, lm[2] + X.lm.err] };
  X.steps = []; for (const d of program(X.exam, { angio: X.angio, contrast: X.gd })) { if (d.gd && !X.gd) continue; X.steps.push(makeStep(d)); } X.cur = X.steps[0]; X.t0 = X.clock;
  if (X.pt.form.some((f) => f.id === 'claus' && f.yes)) X.alarmAt = X.steps.find((s) => !s.def.loc);
  load(e.model).then(() => hud()).catch(() => flash('The anatomy did not load: check the connection')); viewer.clear();
}
/* What a stack is meant to be, in the scanner's frame. */
function wanted(s) { const w = s.def.at ? idealStack(X.exam, s.def) : null; if (!w) return null; const R = X.pose.R; return { orient: w.orient, c: toScanner(X.pose, w.c), r: unit(applyT(R, w.r)), q: unit(applyT(R, w.q)), n: unit(applyT(R, w.n)), cover: E().cover.map((p) => toScanner(X.pose, p)) }; }
function align(s) { const w = wanted(s); if (w) { const { cover, ...g } = w; void cover; s.st = g; } }
const satBand = () => { const c = toScanner(X.pose, [0, -75, 0]); return { c, n: applyT(X.pose.R, [0, 1, 0]), thk: 70 }; };

/* ---------------------------------------------------------------- measuring */
/* The parts of a measurement in time: tune, wait for the contrast, tell the patient, scan, let them breathe. */
function timeline(s) {
  const d = derive(s.p, X.b0), parts = [], tr = Math.max(1000, 1000 * (Sound.duration('breathIn') || 4.2)), hold = s.p.resp === 'hold', n = hold ? (s.p.holds || 1) * (d.conc || 1) : 1, add = (k, ms, text, o = {}) => parts.push({ k, ms, text, ...o });
  add('adjust', X.adjusted ? (s.p.fatsat === 'fs' || s.p.fatsat === 'spair' || s.p.type === 'epi' ? 4200 : 2200) : 15000, X.adjusted ? 'Adjusting' : 'Adjusting: coil, frequency, transmitter, shim');
  if (s.def.gd) {
    const now = X.clock + parts[0].ms, lead = hold ? tr : 0; let inj = X.inj; if (inj == null) { inj = now; s.injects = true; }
    const wait = s.def.gd * 1000 - (now - inj) - lead - d.taMs * 0.4; if (wait > 0) add('wait', wait, s.def.gd < 100 ? 'Contrast running' : 'Waiting for the contrast'); s.gdT = Math.max(0, (now + Math.max(0, wait) + lead + d.taMs * 0.4 - inj) / 1000); s.injAt = inj;
  }
  for (let i = 0; i < n; i++) { if (hold) add('cmd', tr, 'Breathe in, hold', { say: 'breathIn' }); add('scan', d.taMs / n, hold ? 'Hold' : 'Measuring', { hold }); if (hold) add('rest', i < n - 1 ? 7000 : 2500, 'Breathe', { say: 'breathNormal' }); }
  return { parts, d, total: parts.reduce((a, x) => a + x.ms, 0), perHold: d.taMs / n / 1000, hold };
}
function options(s, T) {
  const e = E(), o = { coil: { ...e.coilGeom } }; if (s.sat && e.region === 'body') { const b = satBand(); o.sats = [{ c: [0, -75, 0], n: [0, 1, 0], thk: b.thk }]; } if (s.def.gd) o.gd = Math.round(s.gdT); else if (X.inj != null) o.gd = Math.round((X.clock - X.inj) / 1000);
  if (e.region === 'body' && s.p.type !== 'haste' && s.p.type !== 'trufi') { const free = X.exam === 'abdomen' ? 9 : 4, resp = s.p.resp === 'hold' ? (T.perHold > HOLD_MAX ? 4 : 0) : s.p.resp === 'trig' ? 0.8 : free; if (resp) o.motion = { resp, y0: -60, y1: 50 }; }
  return o;
}
function begin() {
  const s = X.cur; if (!s || X.run || X.over) return;
  if (s.status === 'done') { DO.again(); column(); return begin(); }
  if (X.doorGoal) { flash('The door is open: radio noise gets in'); return; }
  if (!s.def.loc && !X.steps.some((x) => x.def.loc && x.status === 'done')) { flash('Localizer first: there is nothing to plan on'); return; }
  const c = conflicts(s.p, X.b0, E().region, X.pt.kg).filter((x) => x.block); if (c.length) { setView('console'); flash(`<b>${c[0].title}</b> ${c[0].text}`); return; }
  s.touched = true; const T = timeline(s), d = T.d, opt = options(s, T), mk = (o) => newSeries({ b0: X.b0, pose: X.pose, model: E().model, opt, phase: s.phase, p: s.p, ...o });
  s.series = s.def.loc ? E().loc.planes.map((o, k) => { const x = mk({ name: `${s.name}_${{ ax: 'tra', sag: 'sag', cor: 'cor' }[o]}`, st: { ...stack(o, [0, 0, 0]), slices: 3, thk: s.p.thk, gap: s.p.gap }, kind: 'loc', phase: 'r' }); x.vp = k; return x; }) : [mk({ name: s.name, st: { ...s.st, slices: s.p.slices, thk: s.p.thk, gap: s.p.gap } })];
  const wants = s.series.map((x) => (x.d.d3 ? Promise.allSettled([-2, -1, 0, 1, 2].map((k) => want(x, (x.count >> 1) + k, 30))) : wantAll(x, 10)));
  s.status = 'run'; X.run = { s, T, t: 0, i: -1, phase: '', sar: sarOf(s.p, X.b0, E().region, X.pt.kg, d), ready: false, scanMs: 0 }; const run = X.run; load(E().model).catch(() => { if (X.run === run) { halt(); flash('The anatomy did not load: check the connection'); } });
  Promise.all(wants).then(() => { run.ready = true; }); ask({ kind: 'sound', p: s.p, b0: X.b0 }, { pr: 50 }).then((w) => { run.tone = w; if (run.phase === 'scan' && X.run === run) MRSound.scan(w); }).catch(() => {});
  column(); desk.refresh(); hud();
}
function skip() { const r = X?.run; if (!r || r.phase === 'recon') return; r.skip = true; X.alarmAt = null; r.alarmT = null; if (X.inj == null && r.s.injects) X.inj = r.s.injAt; MRSound.stop(); advance(r.T.total - r.t + 1); hud(); }
function halt() { const r = X.run; if (!r) return; r.s.status = 'todo'; r.s.series.forEach(forget); r.s.series = []; X.run = null; MRSound.stop(); if (r.s.injects && X.inj == null) r.s.injects = false; column(); desk.refresh(); hud(); }
/* The run's clock moved on by ms: into the next part, or to the end. */
function advance(ms) {
  const r = X.run; if (!r || r.alarm) return; let left = ms;
  while (left > 0 || r.i < 0) {
    if (r.i < 0 || r.pt >= r.T.parts[r.i].ms) {
      r.i++; r.pt = 0; const p = r.T.parts[r.i]; if (!p) { r.i = r.T.parts.length; r.phase = 'recon'; MRSound.stop(); break; }
      r.phase = p.k; if (r.s.injects && X.inj == null && p.k !== 'adjust') { X.inj = X.clock; $('mrInj')?.classList.add('go'); } const slow = X.speed <= 1 && !r.skip;
      if (p.k === 'scan') { if (r.tone && !r.skip) MRSound.scan(r.tone); } else if (p.k === 'adjust') { if (prepTone && !r.skip) MRSound.scan(prepTone); } else MRSound.stop(); if (p.say && slow) Sound.play(p.say); column();
      if (X.alarmAt === r.s && p.k === 'scan' && !r.skip) r.alarmT = p.ms * 0.35;
    }
    const p = r.T.parts[r.i], k = Math.min(left, p.ms - r.pt); if (r.alarmT != null && r.pt + k >= r.alarmT) { r.alarmT = null; X.alarmAt = null; r.alarm = true; MRSound.stop(); MRSound.beep(520, 0.4, 6); modal('ball'); }
    r.pt += k; r.t += k; X.clock += k; left -= k; if (p.k === 'scan') { r.scanMs += k; X.sed += r.sar.sar * k / 1e6; } if (r.alarm) break; if (left <= 0) break;
  }
}
function finish() {
  const r = X.run, s = r.s; X.run = null; X.adjusted = true; s.status = 'done'; MRSound.stop(); MRSound.beep(880, 0.1, 2, 'sine', 0.06); X.series.push(...s.series);
  for (const x of s.series) if (x.kind === '3d') { if (x.p.type === 'tof') { project3d(x).then((m) => { if (X && X.series.includes(x)) { X.series.push(m); viewer.refresh(); desk.refresh(); hud(); } }).catch(() => {}); } else { const o = Math.abs(x.st.n[0]) > 0.7 ? ['ax', 'cor'] : Math.abs(x.st.n[2]) > 0.7 ? ['cor', 'sag'] : ['ax', 'sag']; for (const k of o) { const m = reformat(x, k); X.series.push(m); want(m, m.count >> 1, 2); } wantAll(x, 0.1); } }
  const n = X.steps.find((q, i) => i > X.steps.indexOf(s) && q.status === 'todo'); X.cur = n || s; if (n && n.def.copyOf && !n.touched) { const src = X.steps.find((q) => q.def.id === n.def.copyOf); if (src) { n.st = { ...src.st }; n.phase = src.phase; n.p = { ...src.p }; } }
  if (!s.def.loc && s.series[0]) viewer.show(s.series[0], 0); column(); desk.refresh(); viewer.refresh(); hud();
  if (s.def.gd && s.def.gd < 170 && n?.def.gd && !X.over) begin();                                  // the dynamic phases run on by themselves
}

/* ---------------------------------------------------------------- the console column */
function consoleHtml() {
  return `<div class="hdr"><div class="t"><b>CONSOLE</b> / MR1</div><div class="u" id="mrClock">0:00</div></div><div class="pad">
    <div class="warn" id="mrWarn"><span class="lamp rdy"></span><span class="wt" id="mrStat">STANDBY</span></div>
    <div class="ctbtns"><button class="ctbtn abort" id="mrStop" type="button" title="Stop"><svg viewBox="0 0 24 24"><rect class="stroke" x="6" y="6" width="12" height="12" rx="1.5"/></svg></button><button class="ctbtn start" id="mrStart" type="button" title="Start"><svg viewBox="0 0 24 24"><path class="stroke" d="M8 5l11 7-11 7z"/></svg></button><button class="ctbtn table" id="mrEnd" type="button" title="End the exam and bring the table out"><svg viewBox="0 0 24 24"><path class="stroke" d="M4 15h11M4 11h11v4M18 8l4 4-4 4M15 12h7"/></svg></button></div>
    <div class="ctbtns-lab"><span>Stop</span><span>Start</span><span>End exam</span></div>
    <div class="grp"><div class="lab">Measurement<em id="mrName">—</em></div><div class="bod"><div class="mrbig"><output id="mrLeft">0:00</output><span id="mrPhase">—</span></div><div class="mrbar"><i id="mrBar"></i></div>
      <div class="mrlive"><figure><canvas id="mrK" width="128" height="128"></canvas><figcaption>k-space</figcaption></figure><figure><canvas id="mrLive" width="256" height="256"></canvas><figcaption>Last image</figcaption></figure></div>
      <div class="row"><div class="rl">Speed</div><div class="mrseg sm" id="mrSpeed">${[1, 2, 5, 10].map((v) => `<button type="button" data-v="${v}" class="${v === 1 ? 'on' : ''}">${v}×</button>`).join('')}</div></div><button class="mrskip" id="mrSkip" type="button" disabled>Skip to the images</button></div></div>
    <div class="grp"><div class="lab">Limits</div><div class="bod mrlim">${[['Sar', 'SAR', 'heating'], ['Pns', 'Stimulation', 'nerves'], ['Db', 'Sound', 'in the bore']].map(([k, t, s]) => `<div class="mrm"><span>${t} <small>${s}</small></span><output id="mr${k}V">—</output><div><i id="mr${k}B"></i></div></div>`).join('')}<div class="row"><div class="rl">Energy <small>this exam</small></div><span class="valchip" id="mrSed">0.00 kJ/kg</span></div></div></div>
    <div class="grp mrinj" id="mrInj" hidden><div class="lab">Injector<em>gadolinium</em></div><div class="bod"><div class="row"><div class="rl">Dose <small>0.1 mmol/kg</small></div><span class="valchip" id="mrDose">—</span></div><div class="row"><div class="rl">Flow, flush</div><span class="valchip">2 mL/s · 20 mL</span></div><div class="row"><div class="rl">Since injection</div><span class="valchip cyanlit" id="mrSince">—</span></div></div></div>
    <div class="grp"><div class="lab">Listen</div><div class="bod"><div class="mrseg sm" id="mrListen"><button type="button" data-v="control" class="on">Control room</button><button type="button" data-v="room">In the room</button><button type="button" data-v="ears">Patient</button></div><div class="mrvol"><button type="button" id="mrMute" aria-label="Mute">♪</button><input type="range" id="mrVol" min="0" max="100" value="50" aria-label="Volume"></div></div></div>
    <div class="grp mremer"><div class="lab">Emergency</div><div class="bod mrpair"><button type="button" class="mrb red" id="mrTabStop">Table out</button><button type="button" class="mrb quench" id="mrQuench">Quench</button></div></div></div>`;
}
const set = (id, t) => { const e = $(id); if (e && e.textContent !== t) e.textContent = t; };
function hud() {
  if (!X || !$('mrStat')) return; const r = X.run, c = X.cur, on = X.stage === 'console' && !X.over, p = r ? r.s.p : c?.p;
  const w = $('mrWarn'); w.className = 'warn' + (r ? ' live' : on && c ? ' ready' : ''); const part = r && r.T.parts[Math.max(0, r.i)];
  set('mrStat', X.over ? 'EXAM CLOSED' : !on ? 'NO PATIENT' : r ? (r.phase === 'recon' ? 'RECONSTRUCTING' : r.alarm ? 'PAUSED' : r.phase === 'scan' ? 'MEASURING' : r.phase === 'adjust' ? 'ADJUSTING' : r.phase === 'wait' ? 'CONTRAST DELAY' : 'BREATHING') : c?.status === 'done' && !X.steps.some((s) => s.status === 'todo') ? 'PROGRAM COMPLETE' : 'READY');
  set('mrName', r ? r.s.name : c && on ? c.name : '—'); set('mrPhase', r ? (r.phase === 'recon' ? `Images ${r.s.series.reduce((a, s) => a + s.done, 0)} of ${r.s.series.reduce((a, s) => a + s.count, 0)}` : part?.text || '') : on && c ? (c.status === 'done' ? 'Done' : 'Ready to start') : '—');
  const total = r ? r.T.total : c && on ? derive(c.p, X.b0).taMs : 0, left = r ? Math.max(0, total - r.t) : total; set('mrLeft', fmtTA(left)); $('mrBar').style.width = r ? `${100 * r.t / r.T.total}%` : '0'; $('mrBar').className = r ? r.phase : '';
  $('mrStart').disabled = !on || !!r; $('mrStop').disabled = !r; $('mrEnd').disabled = !on || !!r; $('mrSkip').disabled = !r || r.phase === 'recon' || !!r.alarm; $('mrStart').classList.toggle('flash', on && !r && c?.status === 'todo'); $('mrEnd').classList.toggle('flash', on && !r && X.steps.length > 0 && !X.steps.some((s) => s.status === 'todo'));
  set('mrClock', fmtTA(X.clock)); set('mrSed', `${X.sed.toFixed(2)} kJ/kg`);
  if (on && p) {
    const d = derive(p, X.b0), s = sarOf(p, X.b0, E().region, X.pt.kg, d), m = (k, v, f, warn) => { set(`mr${k}V`, v); const b = $(`mr${k}B`); b.style.width = `${Math.max(2, Math.min(100, 100 * f))}%`; b.className = warn > 1 ? 'r' : warn > 0.8 ? 'a' : ''; };
    m('Sar', `${s.sar.toFixed(s.sar < 0.1 ? 2 : 1)} W/kg`, s.pct / 100, s.pct / 100); m('Pns', `${Math.round(d.pns)} %`, d.pns / 100, d.pns / 100); const db = r?.tone?.db ?? c?.db; m('Db', db ? `${Math.round(db)} dB(A)` : '—', db ? (db - 60) / 70 : 0, 0);
  } else for (const k of ['Sar', 'Pns', 'Db']) { set(`mr${k}V`, '—'); $(`mr${k}B`).style.width = '2%'; $(`mr${k}B`).className = ''; }
  $('mrInj').hidden = !X.gd || !on; if (X.gd) { set('mrDose', `${(X.pt.kg * 0.1).toFixed(1)} mL`); set('mrSince', X.inj == null ? 'Armed' : fmtTA(X.clock - X.inj)); }
  if (r && r.tone) r.s.db = r.tone.db;
}
/* The live pictures: lines of k-space going in, and the picture they make. */
function live() {
  const r = X.run, k = $('mrK'); if (!k || k.offsetParent === null) return; const s = (r ? r.s : X.steps.filter((q) => q.status === 'done').at(-1))?.series?.[0], g = k.getContext('2d'); if (!s) { g.fillStyle = '#000'; g.fillRect(0, 0, 128, 128); if (live.key !== 'none') { live.key = 'none'; const b = $('mrLive').getContext('2d'); b.fillStyle = '#000'; b.fillRect(0, 0, 256, 256); } return; }
  const f = r ? (r.phase === 'recon' ? 1 : r.scanMs / Math.max(1, r.T.d.taMs)) : 1, type = s.p.type; if (s.thumb) {
    const im = g.createImageData(128, 128), a = s.thumb, etl = type === 'tse' ? Math.max(2, Math.min(24, s.d.etl)) : 1, blk = Math.ceil(128 / etl), n = type === 'epi' || type === 'haste' || type === 'gre' && s.p.sequential ? (f * s.count) % 1 : f;
    for (let y = 0; y < 128; y++) { const got = f >= 1 || (etl > 1 ? (y % blk) / blk < n : y / 128 < n); for (let x = 0; x < 128; x++) { const q = (y * 128 + x) * 4, v = got ? a[y * 128 + x] : 9; im.data[q] = v * 0.86; im.data[q + 1] = v; im.data[q + 2] = v; im.data[q + 3] = 255; } } g.putImageData(im, 0, 0);
  } else { g.fillStyle = '#05080a'; g.fillRect(0, 0, 128, 128); }
  const L = $('mrLive'), h = L.getContext('2d'), i = r ? Math.min(s.count - 1, Math.floor(f * s.count)) : s.count >> 1, pic = r && f <= 0 ? null : s.sets[0].im[i], w = windowOf(s, 0); if (pic && w) { if (live.key !== s.id + ':' + i) { live.key = s.id + ':' + i; paint(h, pic, w, 0, 0, 256); } } else if (r && live.key !== 'x') { live.key = 'x'; h.fillStyle = '#000'; h.fillRect(0, 0, 256, 256); }
}

/* ---------------------------------------------------------------- dialogs */
function modal(k) {
  const m = $('mrModal'); if (!k) { m.classList.remove('show'); m.innerHTML = ''; return; } let h = '';
  if (k === 'ball') h = '<div class="mrd-card"><h3 class="a">ALARM BALL</h3><p>The patient has squeezed the ball. The scan has stopped.</p><div class="mrpair"><button type="button" class="mrb go" data-m="talk">Speak on the intercom</button><button type="button" class="mrb red" data-m="out">Bring the table out</button></div></div>';
  if (k === 'talked') h = '<div class="mrd-card"><h3>INTERCOM</h3><p>“It got loud all of a sudden, I was not ready. I am all right to go on.”</p><div class="mrpair"><button type="button" class="mrb go" data-m="resume">Go on</button><button type="button" class="mrb red" data-m="out">Bring the table out</button></div></div>';
  if (k === 'quench') h = '<div class="mrd-card"><h3 class="r">QUENCH</h3><p>The helium boils off up the pipe and the field is gone in about half a minute. The magnet is out of use for days. For someone pinned to the magnet, or a fire that has to be fought in the room. Not for a patient who is unwell: they come out of the room first.</p><div class="mrpair"><button type="button" class="mrb go" data-m="close">Leave the field on</button><button type="button" class="mrb quench" data-m="quench">Quench</button></div></div>';
  if (k === 'end') h = debrief(); m.innerHTML = h; m.classList.add('show'); window.__mobilePageFor?.(m);       // (on a phone it is on the room's page)
}
function onModal(e) {
  if (e.target === $('mrModal') && e.target.querySelector('.wide')) return modal(null); const b = e.target.closest('[data-m]'); if (!b) return; const k = b.dataset.m;
  if (k === 'close') modal(null); if (k === 'talk') modal('talked'); if (k === 'resume') { modal(null); if (X.run) { X.run.alarm = false; if (X.run.tone) MRSound.scan(X.run.tone); } } if (k === 'out') { modal(null); halt(); endExam('The patient asked to come out.'); }
  if (k === 'quench') { halt(); X.field = false; MRSound.leave(); slip('Quench', 'The magnet was quenched with no one pinned and no fire.'); endExam('The field is down.'); } if (k === 'new') { modal(null); X.over = false; DO.newpt(); column(); } if (k === 'images') { modal(null); setView('images'); }
}
function verdict(s) {
  const w = wanted(s); if (!w) return ''; const st = { ...s.st, slices: s.p.slices, thk: s.p.thk, gap: s.p.gap }, j = judge(st, w, s.p.fov, s.p.fov * (s.p.phFov ?? 1), s.phase), three = derive(s.p, X.b0).d3 && s.p.type !== 'tof';
  const a = three ? 'g' : j.angle <= 4 ? 'g' : j.angle <= 9 ? 'a' : 'r', c = s.def.id === 'mra' || X.exam === 'lspine' && s.def.at[0] === 'ax' ? null : j.cover > 0.95 ? 'g' : j.cover > 0.75 ? 'a' : 'r'; return `<em class="${a}">${j.angle.toFixed(0)}° off plane</em>${c ? `<em class="${c}">${Math.round(100 * j.cover)} % covered</em>` : ''}`;
}
function debrief() {
  const done = X.steps.filter((s) => s.status === 'done'), rows = X.steps.map((s) => `<li class="${s.status}"><b>${s.name}</b><span>${s.status === 'done' ? (s.def.loc ? '' : verdict(s)) : '<em class="r">not done</em>'}</span></li>`).join(''), scan = done.reduce((a, s) => a + derive(s.p, X.b0).taMs, 0);
  const lm = Math.abs(X.lm.err), slips = X.log.slice(); if (lm > 15) slips.push({ where: 'Landmark', text: `Set ${lm.toFixed(0)} mm off the mark.` }); if (!X.pos.on.sheet) slips.push({ where: 'Comfort', text: 'No blanket: the room is kept cold.' }); if (X.exam !== 'knee' && !X.pos.on.wedge) slips.push({ where: 'Comfort', text: 'No wedge under the knees.' });
  return `<div class="mrd-card wide"><h3>${E().title} <small>${X.pt.name} ${X.pt.tag}</small></h3>${X.why ? `<p class="why">${X.why}</p>` : ''}<div class="mrstats"><div><b>${fmtTA(X.clock - (X.t0 || 0))}</b><span>in the magnet</span></div><div><b>${fmtTA(scan)}</b><span>measuring</span></div><div><b>${X.sed.toFixed(2)}</b><span>kJ/kg of radio energy</span></div><div><b>${X.series.reduce((n, s) => n + s.count, 0)}</b><span>images</span></div></div><div class="mrdeb"><div><h4>Measurements</h4><ul>${rows}</ul></div><div><h4>Safety and set-up</h4><ul>${slips.length ? slips.map((l) => `<li class="slip"><b>${l.where}</b><span>${l.text}</span></li>`).join('') : '<li class="done"><b>Nothing to note</b></li>'}</ul></div></div><div class="mrpair end">${X.series.length ? '<button type="button" class="mrb" data-m="images">Images</button>' : ''}<button type="button" class="mrb go" data-m="new">Next patient</button></div></div>`;
}
function endExam(why = '') { if (X.over) return; X.over = true; X.why = why; X.doorGoal = 1; X.tab.goal = { z: MAG.HOME, slow: false }; setView(X.view === 'images' ? 'images' : 'room'); stageView(); lookAt(ORBIT.request); modal('end'); column(); hud(); }

/* ---------------------------------------------------------------- the room, every frame */
function sheetFor() { return X.exam === 'knee' ? 'sheetUp' : X.exam === 'abdomen' ? 'sheetLow' : 'sheetFull'; }
function roomState() {
  const lying = idx(X.stage) >= 3 && !!X.pos.dir, on = {}; if (lying) { for (const k of ['plugs', 'phones', 'ball', 'wedge', 'pads', 'belt', 'kneepads']) on[k] = !!X.pos.on[k]; if (X.pos.on.sheet) on[sheetFor()] = true; }
  if (X.pos.coil && lying) on[X.pos.coil] = true; if (X.pos.coil === 'body') on.spine = true; if (on.head) on.plugs = false; if (on.sheetFull || on.sheetLow) on.wedge = false;       // (under the blanket)
  return { patient: lying, dir: X.pos.dir || (E().dir[0]), on, y: X.tab.y, z: X.tab.z, laser: X.laser, door: X.door, detector: X.stage === 'prep' ? (X.prep.gate === 'alarm' ? 'alarm' : 'ok') : 'ok', injector: X.gd, glow: !X.field ? 0x5a1a18 : X.run?.phase === 'scan' ? 0x4fd08a : X.run ? 0xffb23e : 0x7fe6f2 };
}
export function mriSyncScene() {
  if (!ctx) return; const { S, three } = ctx, on = S.mode === 'mri'; if (room) room.group.visible = on; three.rig.visible = !on; if (!on) return;
  three.lamp.intensity = three.amb.intensity = three.key.intensity = 0;                              // the room is lit by its own lamps
  if (room && X) room.sync(roomState());
}
let scr = 0;
function frame(t) {
  loop = requestAnimationFrame(frame); if (!X) return; const dt = Math.min(0.1, (t - (last || t)) / 1000); last = t; const T = X.tab; let moving = false;
  if (glide) { glide.t = Math.min(1, glide.t + dt / 0.9); const e = glide.t * glide.t * (3 - 2 * glide.t), v = glide.a.map((a, i) => a + (glide.b[i] - a) * e); ctx.three.setOrbit({ az: v[0], el: v[1], rad: v[2], t: v.slice(3) }); if (glide.t >= 1) glide = null; }
  if (T.goal) { const d = T.goal.z - T.z, k = Math.min(Math.abs(d), 26 * dt * Math.min(1, Math.abs(d) / 6 + 0.12)); T.z += Math.sign(d) * k; moving = true; if (Math.abs(T.goal.z - T.z) < 0.02) { T.z = T.goal.z; const f = T.goal.then; T.goal = null; f?.(); if (X.over) T.goalY = MAG.YDOWN; column(); } }       // (every arrival redraws the buttons: they are off while the table moves)
  else if (T.goalY != null) { T.y = Math.max(T.goalY, T.y - 11 * dt); moving = true; if (T.y <= T.goalY) T.goalY = null; }
  else if (T.jog) { T.v = Math.min(1, (T.v || 0.12) + dt * 0.9); if (T.jog === 'up') T.y = Math.min(MAG.YUP, T.y + 11 * dt); if (T.jog === 'down') T.y = Math.max(MAG.YDOWN, T.y - 11 * dt); if (T.jog === 'in') T.z = Math.max(20, T.z - 34 * dt * T.v); if (T.jog === 'out') T.z = Math.min(MAG.HOME, T.z + 34 * dt * T.v); moving = true; if (T.jog === 'up' && T.y >= MAG.YUP) { T.y = MAG.YUP; T.jog = null; column(); } }
  if (moving !== !!frame.motor) { frame.motor = moving; if (moving) Sound.startTableSound(T.jog === 'up' || T.jog === 'down' ? 0.8 : 1.05, 0.35); else Sound.stopTableSound(); }
  if (X.door !== X.doorGoal) { const d = X.doorGoal - X.door; X.door += Math.sign(d) * Math.min(Math.abs(d), dt / 0.9); moving = true; if (X.door === 0) MRSound.beep(140, 0.12, 1, 'triangle', 0.2); }
  if (X.run) { const r = X.run; if (r.phase === 'recon') { if (r.ready) finish(); } else advance(1000 * dt * X.speed); hud(); } else if (X.stage === 'console' && !X.over) { X.clock += 1000 * dt; set('mrClock', fmtTA(X.clock)); if (X.inj != null) set('mrSince', fmtTA(X.clock - X.inj)); }
  if (moving || frame.dirty) { frame.dirty = false; if (room) room.sync(roomState()); }
  if (X.stage === 'landmark' && room) { set('mrTabRo', `${(MAG.HOME - T.z) * 10 >= 0 ? '+' : ''}${((MAG.HOME - T.z) * 10).toFixed(0)} mm`); if (X.laser) { const e = room.bodyZ(MAG.LASER - T.z) - bodyPlace()[2]; const l = $('mrLas'); set('mrLas', Math.abs(e) < 1 ? 'On the mark' : `${Math.abs(e).toFixed(0)} mm to the ${e > 0 ? 'head' : 'feet'}`); l?.classList.toggle('cyanlit', Math.abs(e) < 5); } else set('mrLas', X.lm.set ? 'Set' : 'Laser off'); }
  scr += dt; if (scr > 0.16) { scr = 0; live(); if (room) screens(t / 1000); }
}
function screens(t) {
  const lying = idx(X.stage) >= 3 && X.pos.dir, r = X.run, up = X.tab.y > MAG.YUP - 0.05; room.screens({ field: X.b0, t, hold: r?.phase === 'scan' && r.T.hold, name: idx(X.stage) >= 3 ? X.pt.name : '', right: lying ? `${X.pos.dir}   ${X.pt.kg} kg` : '', key: X.tab.jog === 'in1' ? 'in' : X.tab.jog === 'out1' ? 'out' : X.tab.jog || (X.tab.goal ? 'iso' : ''),
    line1: !lying ? '' : !X.pos.coil ? 'No coil' : X.pos.plug ? `${COILS[X.pos.coil]} connected` : `${COILS[X.pos.coil]}: plug in`, line2: r ? `${r.s.name}  ${fmtTA(Math.max(0, r.T.total - r.t))}` : X.lm.iso ? 'At the isocentre' : X.lm.set ? 'Landmark set' : X.laser ? 'Laser on' : lying ? (up ? 'Laser, then SET' : 'Table up') : '', warn: !!r && !!r.alarm || !!X.pos.coil && !X.pos.plug, table: idx(X.stage) >= 4 ? (((MAG.HOME - X.tab.z) * 10) | 0).toString() : '----' });
}
function reset3d() { frame.dirty = true; stageView(); }

// the volume that is scanned, under the loading screen
const volume = () => during('Loading the patient', load(E().model));
/* ---------------------------------------------------------------- in and out */
async function buildRoom() {
  if (room) return; building = building || during('Loading the MRI room', buildMRRoom(ctx.three.renderer)); try { const r = await building; if (room) return; room = r; ctx.three.scene.add(room.group); room.group.visible = ctx.S.mode === 'mri'; mriSyncScene(); if (X && ctx.S.mode === 'mri') stageView(); } catch (e) { building = null; console.warn('MR room', e); flash('The room did not load: check the connection'); }
}
export function mriApplyMode(on) {
  if (!ctx) return; const { three } = ctx;
  if (on) {
    X = fresh(); viewer.clear(); desk.clear(); modal(null); setView('room'); column(); hud(); buildRoom(); volume().catch(() => {}); const o = ORBIT.request; three.setOrbit?.({ az: o[0] + 0.25, el: o[1] + 0.08, rad: o[2] + 90, t: o[3] }); lookAt(o); last = 0; cancelAnimationFrame(loop); loop = requestAnimationFrame(frame);
    MRSound.enter(cold); if (!cold) Sound.sample('coldHead').then((s) => { cold = s; if (X) MRSound.enter(s); }); if (!prepTone) ask({ kind: 'sound', p: PREP, b0: 3 }, { pr: 40 }).then((s) => { prepTone = s; }).catch(() => {}); listen();
  } else if (X) {
    cancelAnimationFrame(loop); loop = 0; if (X.run) halt(); MRSound.leave(); Sound.stopTableSound(true); frame.motor = false; X = null; glide = null; document.body.classList.remove('mr-desk', 'mr-view'); place(); desk.open(false); viewer.open(false); modal(null); stopWorkers(); if (room) room.group.visible = false;
  }
  mriSyncScene();
}
// what the tuning before a measurement sounds like: a slow gradient echo, in clicks
const PREP = { type: 'gre', tr: 160, te: 5, fa: 20, base: 64, fov: 400, thk: 12, gap: 0, slices: 2, bw: 260, phRes: 1 };

export function initMRI(context) {
  ctx = context; $('mrCon').innerHTML = consoleHtml();
  viewer = makeViewer($('mrView'), () => ({ series: X ? X.series : [], patient: X ? X.pt : {}, exam: X?.exam }));
  desk = makeDesk($('mrDesk'), { cur: () => X?.cur || null, env: () => ({ b0: X.b0, region: E().region, kg: X.pt.kg, dir: X.pos.dir, coilName: COILS[X.pos.coil] || '—' }), series: () => (X ? X.series : []), busy: (s) => X.over || s.status !== 'todo', onChange: (s) => { s.touched = true; hud(); const t = fmtTA(derive(s.p, X.b0).taMs); if (t !== s.shown) { s.shown = t; column(); } }, satBand,
    align, reset: (s) => { s.p = { ...s.p0 }; s.st = { ...s.st0 }; s.phase = s.phase0; s.sat = s.sat0; }, copyFrom: (s) => X.steps.filter((o) => o !== s && !o.def.loc) });
  $('mrCol').addEventListener('click', onClick); $('mrCol').addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('.mrstep')) { e.preventDefault(); e.target.click(); } });
  const unjog = () => { if (X && X.tab.jog) { X.tab.jog = null; X.tab.v = 0; } };
  $('mrCol').addEventListener('pointerdown', (e) => { const b = e.target.closest('[data-jog]'); if (!b || b.disabled) return; const k = b.dataset.jog; if (k === 'in1' || k === 'out1') { X.tab.z = Math.max(20, Math.min(MAG.HOME, X.tab.z + (k === 'in1' ? -0.1 : 0.1))); frame.dirty = true; } else { X.tab.jog = k; X.tab.v = 0; } e.preventDefault(); });
  for (const k of ['pointerup', 'pointercancel', 'blur']) window.addEventListener(k, unjog);
  $('mrTabs').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b && X && !b.disabled) { setView(b.dataset.v); if (b.dataset.v === 'room') lookAt(X.stage === 'console' ? [1.0, 0.34, 360, [0, -16, 70]] : ORBIT[X.stage] || null); } });
  $('mrModal').addEventListener('click', onModal); $('mrStart').addEventListener('click', begin); $('mrStop').addEventListener('click', () => { halt(); flash('Stopped: the measurement starts again from the beginning'); }); $('mrEnd').addEventListener('click', () => endExam());
  $('mrSkip').addEventListener('click', skip);
  $('mrSpeed').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; X.speed = +b.dataset.v; $('mrSpeed').querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b)); });
  $('mrListen').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; X.listen = b.dataset.v; $('mrListen').querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b)); listen(); });
  $('mrVol').addEventListener('input', (e) => MRSound.set({ vol: +e.target.value / 100, muted: false })); $('mrMute').addEventListener('click', (e) => { const m = !MRSound.get().muted; MRSound.set({ muted: m }); e.currentTarget.classList.toggle('off', m); });
  $('mrTabStop').addEventListener('click', () => { if (!X || X.stage !== 'console' || X.over) return; halt(); endExam('The table was brought out.'); }); $('mrQuench').addEventListener('click', () => { if (X && !X.over) modal('quench'); });
  document.addEventListener('keydown', (e) => { if (!X || ctx.S.mode !== 'mri') return; if (e.key === 'Escape' && $('mrModal').querySelector('.mrd-card [data-m=close]')) { modal(null); return; } if (X.view === 'images' && viewer.key(e)) e.preventDefault(); });
  new ResizeObserver(place).observe($('mrDesk')); window.addEventListener('resize', place);
  tutor = makePractice({ X: () => X, exam: () => E(), room: () => room, ready: buildRoom, go, begin, skip, halt, setView, align, act: (v) => DO.act(v), close: () => modal(null), wake: () => MRSound.enter(cold), redraw: () => { column(); desk.refresh(); hud(); mriSyncScene(); },
    restart(s) { const o = { exam: 'brain', b0: X.b0, angio: X.angio }, own = seed; if (X.run) halt(); seed = s; X = fresh(o); seed = own; reset3d(); volume().catch(() => {}); viewer.clear(); desk.clear(); go('request'); } });
  if (typeof window !== 'undefined') window.radsimMR = { ...tutor, state: () => X, room: () => room, go, DO, begin, desk: () => desk, viewer: () => viewer, column, setView, wanted, apply };
}
