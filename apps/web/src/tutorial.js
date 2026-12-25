// ============================================================================
//  Guided tutorials — a walk through one mode, control by control.
//
//  A tutorial is a list of steps. Each step points at a real control, dims
//  the other controls, explains what that control does, and (usually) asks the
//  learner to actually use it before moving on. The engine here knows nothing
//  about radiography; the step lists in tutorial-content.js carry all of that.
//
//  Four decisions worth stating, because they shape the whole thing:
//
//  * The highlighted control stays LIVE. The dim sheet is cut open over it, and
//    a cut opening passes clicks as well as light, so the control behaves
//    exactly as it does outside the tutorial. A tour that makes you watch
//    instead of do teaches very little.
//  * The picture is never dimmed. A setting is learnt by watching what it does
//    to the room or the image, so the sheet is cut open over those too (VIEWS),
//    nothing is ever blurred, and the card is put where it covers neither.
//  * The sheet is there to find the control by. Once the step's goal is met it lifts, so whatever that
//    brought up (the patient list, a new page) can be seen and used at once.
//  * Every step can be skipped. A goal is how the step would like to end, not a
//    gate — NEXT always advances. Some controls (the compute engine, the vendor
//    theme) have no sensible goal at all and are explanation-only.
// ============================================================================

import { XRAY_STEPS, CT_STEPS, EDITOR_STEPS, BARIUM_STEPS, CONTRAST_STEPS, FLUORO_STEPS,
         IV_STEPS, IV_END, MAMMO_STEPS, US_STEPS, DXA_STEPS, MRI_STEPS, MRI_END, CONSOLE_STEPS, CONSOLE2_STEPS, CONSOLE_END, CONSOLE2_END, ECG_STEPS, ECG_END } from './tutorial-content.js';
import { sheetPath, sheetRects, joinNear, bestSpot } from './core/cardPlace.js';

let ctx = null;
let T = null;            // the running tutorial, or null
let tickTimer = null;

const $ = (id) => document.getElementById(id);
const PAD = 6;           // breathing room between the ring and the control
const CARD_WIDTHS = [340, 300, 262];   // the narrowest fits over one settings column
const TICK = 220;        // goal poll + rect re-measure, ms

export function initTutorial(context) {
  ctx = context;
  // The welcome message opens and closes in place. It stays collapsed by default so the mode
  // cards are the first thing on screen, but the button sits directly under the title where a
  // first-time visitor will actually see it.
  const wb = $('welcomeBtn'), wm = $('welcomeMsg');
  if (wb && wm) {
    wb.addEventListener('click', () => {
      const open = wm.hidden;
      wm.hidden = !open;
      wb.setAttribute('aria-expanded', String(open));
      wb.querySelector('.wb-t').textContent = open ? 'Hide the welcome message'
                                                   : 'Welcome: read this first';
      if (open) wm.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    });
  }
  document.querySelectorAll('#homeScreen .hc-tut').forEach((b) => {
    b.addEventListener('click', (e) => { e.stopPropagation(); if (b.dataset.tut === 'vendor') askVendor(b); else startTutorial(b.dataset.tut); });
  });
  $('tutNext').addEventListener('click', () => go(T ? T.i + 1 : 0));
  $('tutPrev').addEventListener('click', () => go(T ? T.i - 1 : 0));
  $('tutExit').addEventListener('click', endTutorial);
  // (a popup's own Escape can have closed it before the listener below looks: ask first)
  let popup = false;
  addEventListener('keydown', () => { popup = !!T && !!openModal(); }, true);
  document.addEventListener('keydown', (e) => {
    if (!T) return;
    // Escape belongs to whatever popup is open — it is the cancel key on the value entry and
    // the protocol chooser. Stealing it would quit the entire tutorial from a routine cancel.
    if (e.key === 'Escape') { if (!popup && !openModal()) endTutorial(); return; }
    // Arrows belong to whatever the learner is typing in or dragging. A slider takes arrow
    // keys to nudge its value; jumping to the next step instead would be maddening.
    const f = document.activeElement;
    if (f && (f.matches('input, select, textarea') || f.isContentEditable)) return;
    if (openModal()) return;
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    // ...and to whatever room uses them: fluoro drives the table with the arrows, and the image
    // bay steps through the image history. Both claim the key with preventDefault, but they
    // listen after this does, so look once the event has finished dispatching. Before this, one
    // press moved the table (or the image) AND turned the tutorial page.
    const step = e.key === 'ArrowRight' ? 1 : -1;
    setTimeout(() => { if (T && !e.defaultPrevented) go(T.i + step); }, 0);
  });
  addEventListener('resize', () => { if (T) T.dragged = false; tick(); });
  $('tutCard').addEventListener('pointerdown', dragCard);
  // The room stays live under the tutorial, and its HOME button with it: that is leaving the tutorial.
  $('homeBtn')?.addEventListener('click', (e) => { if (T) { e.stopImmediatePropagation(); endTutorial(); } }, true);
  let due = 0;                             // the lit region follows a page scrolled under it
  addEventListener('scroll', () => {
    if (T && !due) due = requestAnimationFrame(() => { due = 0; if (T && !T.opening) paint(); });
  }, { capture: true, passive: true });
}

const STEPS = { xray: XRAY_STEPS, ct: CT_STEPS, editor: EDITOR_STEPS, barium: BARIUM_STEPS,
                contrast: CONTRAST_STEPS, console: CONSOLE_STEPS, console2: CONSOLE2_STEPS, ecg: ECG_STEPS,
                fluoro: FLUORO_STEPS, iv: IV_STEPS, mammo: MAMMO_STEPS, us: US_STEPS, dxa: DXA_STEPS,
                mri: MRI_STEPS };
// A tutorial does not have to be a mode of its own: the barium walkthrough is a set of
// steps that happens to run inside x-ray mode, because fluoroscopy IS x-ray with a clock;
// the contrast walkthrough likewise runs inside CT.
// what the closing card says, where there is more to say than that every control has been shown
const END = { iv: IV_END, mri: MRI_END, console: CONSOLE_END, console2: CONSOLE2_END, ecg: ECG_END };
const TUT_MODE = { barium: 'xray', contrast: 'ct', console: 'ct', console2: 'ct', ecg: 'ct' };
// the CT walkthroughs are each written for one interface; whichever was in use comes back afterwards
const TUT_IFACE = { ct: 'radsim', contrast: 'radsim', console: 'vendor', console2: 'vendor', ecg: 'vendor' };
// and each vendor console belongs to one scanner
const TUT_VENDOR = { console: 'electrons', console2: 'cannon', ecg: 'electrons' };

// The vendor interface has a walkthrough for each scanner: ask which one
function askVendor(from) {
  const d = document.createElement('dialog'); d.className = 'tut-ask'; d.setAttribute('aria-labelledby', 'tutAskT');
  d.innerHTML = '<div class="ta"><h2 id="tutAskT">Vendor Interface Tutorial</h2><p>Which scanner?</p><div>'
    + Object.entries(TUT_VENDOR).filter(([k]) => k !== 'ecg').map(([k, v]) => `<button data-go="${k}">${document.querySelector(`#ctVendorSeg [data-vendor="${v}"]`).textContent}</button>`).join('')
    + '</div><button class="tut-x" data-go="">Cancel</button></div>';
  let go = '';
  d.addEventListener('click', (e) => { const b = e.target.closest('[data-go]'); if (b) go = b.dataset.go; if (b || e.target === d) d.close(); });
  d.addEventListener('close', () => { d.remove(); if (go) startTutorial(go); else from.focus(); });
  document.body.append(d); d.showModal();
}

export async function startTutorial(mode) {
  const steps = STEPS[mode];
  if (!steps) return;
  await ctx.openMode(TUT_MODE[mode] || mode);     // the tutorial runs inside the real mode
  T = { mode, steps, i: -1, met: false, opening: true };
  const mine = T;
  if (TUT_IFACE[mode]) { T.iface = ctx.ctIface(); T.vendor = ctx.ctVendor(); try { if (TUT_VENDOR[mode]) await ctx.setCtVendor(TUT_VENDOR[mode]); await ctx.setCtIface(TUT_IFACE[mode]); } catch (err) { console.error(err); } if (T !== mine) return; }
  document.body.classList.add('tut-on');
  tickTimer = setInterval(tick, TICK);
  setTimeout(() => go(0), 420);              // let the mode finish laying itself out
}

export function endTutorial() {
  if (!T) return;
  clearInterval(tickTimer); tickTimer = null;
  const { iface, vendor } = T;
  T = null;
  document.body.classList.remove('tut-on');
  document.documentElement.classList.remove('tut-pic');
  if (iface) { ctx.setCtIface(iface); if (vendor !== ctx.ctVendor()) ctx.setCtVendor(vendor); }
  ctx.applyMode('home');
}

/* Move to a step. Out of range at either end closes the tutorial (at the top it
   just clamps — walking backwards off step 1 should not quit). */
async function go(i) {
  if (!T) return;
  if (i < 0) return;
  if (openModal()) { const from = T.i, mine = T; await putAway(); if (T !== mine || T.i !== from) return; }
  if (i >= T.steps.length) { finish(); return; }
  T.i = i; T.met = false; T.done = false; T.opening = true; T.dragged = false;
  const s = T.steps[i];
  show(viewFor(s));
  // Let the click that brought us here finish propagating first. The bay drop-downs close
  // themselves on any document click, so a `before` that opens one during the same dispatch
  // gets shut again the moment the event reaches the document.
  if (s.before) {
    await new Promise((r) => setTimeout(r, 0));
    // most are done at once; one that has to run a scan first says that it is working
    const slow = setTimeout(working, 250);
    try { await s.before(); } catch (err) { /* a setup step that cannot run is not fatal */ }
    clearTimeout(slow);
    if (!T || T.i !== i) return;     // (exited, or moved on, while it ran)
  }
  // A goal already satisfied when the step opens is not a goal — it would tick
  // green before the learner did anything. Steps that can start satisfied say so
  // with `armed`, which snapshots the starting value and asks for a change.
  T.armVal = null;
  if (s.goal && s.goal.arm) { try { T.armVal = s.goal.arm(); } catch (err) { T.armVal = null; } }
  T.opening = false;
  render();
  paint();
  scrollTargetIntoView(s);
  // Some targets need a beat before they have a rect — a drawer sliding open, a table being
  // re-rendered. Re-measure a couple of times rather than declaring the step target-less.
  const mine = T.i;
  [260, 700].forEach((d) => setTimeout(() => { if (T && T.i === mine) paint(); }, d));
  T.settle = { until: performance.now() + 6000, at: whereLit(s) };
}

/* A patient can still be loading when a step opens, and the rows it brings push the lit control away from
   where the page was scrolled to: until the learner touches something, it is followed. */
// (where it is in its column, not on the screen: a scroll is not the page moving)
const whereLit = (s) => {
  const e = target(s)?.[0], p = e && scroller(e); if (!p) return '';
  const q = e.getBoundingClientRect(); return Math.round(q.top - p.getBoundingClientRect().top + p.scrollTop) + ':' + Math.round(q.height);
};
function settle() {
  const K = T.settle, s = T.steps[T.i]; if (!K || T.met || openModal()) return;
  if (performance.now() > K.until) { T.settle = null; return; }
  const at = whereLit(s); if (at === K.at) return;
  scrollTargetIntoView(s); K.at = whereLit(s);
}
for (const e of ['pointerdown', 'wheel', 'touchmove', 'keydown']) addEventListener(e, () => { if (T && !T.opening) T.settle = null; }, { capture: true, passive: true });

/* A pop-up still open when the learner moves on is put away, the way its own Cancel does it: it would be
   lit in place of what the next step points at. (Not the bolus tracking window, which is the scan itself,
   nor the exams' own forms, which steps are written about.) */
async function putAway() {
  for (let n = 0; n < 5; n++) {
    const el = openModal(); if (!el || el.closest('#ctBtrk, #dxModal, #mrModal')) return;
    if (el.closest('#ctPop')) document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    else {
      const b = el.closest('#protoPop') ? $('protoPopClose') : el.closest('#kpad') ? $('kpadCancel')
        : [...el.querySelectorAll('.mf button')].filter((q) => /^(cancel|close)$/i.test(q.textContent.trim())).pop();
      if (!b) return; b.click();
    }
    await new Promise((r) => setTimeout(r, 60));       // (the consoles draw again a moment after)
  }
}

/* What the room's pane shows: the room while the part is positioned, the image once there is one. */
function show(view) {
  const b = view && document.querySelector(`#contentSeg button[data-c="${view}"]`);
  if (b && !b.disabled && !b.classList.contains('on')) b.click();
  if (view === 'image' && onPhone() && getComputedStyle($('bignote')).display !== 'none') show('3d');   // (nothing taken yet)
}
/* On a phone the live modes' monitor is a page of its own, so the room's pane shows it instead while
   one of their settings is lit; `phone` names the steps that move the machine and not the image ('page': no pane, the page needs the screen). */
const LIVE = ['us', 'fluoro', 'mammo', 'dxa'];
const viewFor = (s) => s.view || (onPhone() && LIVE.includes(T.mode) ? s.phone || ([].concat(s.sel).includes('.bay') ? '3d' : 'image') : null);

/* ...and the pane itself is pinned over the page the lit control is on (styles.css, html.tut-pic). */
let pinning = false;
function pin() {
  const page = onPhone() && T && !T.done ? document.querySelector('.mpage-on:not(.bay)') : null;
  const on = !!page && !openModal() && T.steps[T.i].phone !== 'page' && (target(T.steps[T.i]) || []).some((e) => page.contains(e) || $('mdock')?.contains(e));
  const root = document.documentElement.classList;
  if (pinning || root.contains('tut-pic') === on) return;
  root.toggle('tut-pic', on);
  // (a resize paints, and so comes back here: with a dialog of the room's open that went round for ever, since
  // unpinning the room hid the dialog that had unpinned it)
  pinning = true; try { dispatchEvent(new Event('resize')); } finally { pinning = false; }
}

function working() {
  $('tutCard').querySelectorAll('.tut-nav button').forEach((b) => { b.disabled = true; });
  const n = $('tutNext2'); if (n) n.textContent = 'One moment';
}

function finish() {
  T.done = true;                     // stop the poll repainting the last step's ring over this
  pin();
  const card = $('tutCard');
  card.innerHTML = '<div class="tut-hd"><span class="tut-n">DONE</span>'
    + '<button class="tut-x" id="tutExitEnd">Close</button></div>'
    + '<div class="tut-t">' + (END[T.mode]?.title || 'That is the whole workflow') + '</div>'
    + '<div class="tut-p">' + (END[T.mode]?.text || 'You have seen every control in this mode. Now try it on your own. '
    + 'Change one thing at a time, and watch what it does to the image.') + '</div>';
  $('tutExitEnd').addEventListener('click', endTutorial);
  hideMask();
  card.classList.remove('small', 'up');
  if (onPhone()) return;             // (docked already: centring it pushed half of it off the side)
  card.style.left = '50%'; card.style.top = '50%';
  card.style.transform = 'translate(-50%,-50%)';
}

/* ---- the dim sheet + rings -----------------------------------------------
   One sheet, cut open over the lit controls and over every picture. Where it is
   cut it is not there at all, so what is underneath stays fully interactive. The
   rest absorbs clicks (that is the "isolate" part) unless the step opts out with
   block:false: some steps, like dragging a scan box across a scout, need the
   whole region live. */
function paint() {
  if (!T || T.done) return;
  const s = T.steps[T.i]; if (!s) return;
  pin();
  // A goal that moves the exam on (`leaves`) takes its own controls off the screen. The step is
  // finished: nothing is lit any more, and the card stays where it is.
  if (T.met && s.leaves) { hideMask(); clearPending(); return; }
  // A popup opened by this step takes over as the lit region: that is where the goal is met.
  const modal = openModal();
  const lit = litBoxes(modal ? [modal] : target(s) || []);
  if (!lit.length) {
    // The control does not exist yet — almost always because an earlier goal was skipped
    // (no scouts, so no scan-group table). Say which, rather than leaving a blank ring.
    hideMask(); showPending(s); placeCard([], pictures()); return;
  }
  clearPending();
  const pics = modal ? [] : pictures().concat(litBoxes(target({ sel: s.also }) || []));
  const mask = $('tutMask'), up = T.met && !modal;
  mask.style.display = 'block';
  mask.classList.toggle('up', up);
  block(up || s.block === false ? null : lit.concat(pics));
  const cut = `path("${sheetPath(innerWidth, innerHeight, lit.concat(pics))}")`;
  if (mask.style.clipPath !== cut) mask.style.clipPath = cut;
  rings(lit);
  placeCard(lit, pics);
}

function rings(boxes) {
  const host = $('tutRings');
  while (host.children.length < boxes.length) { const d = document.createElement('div'); d.className = 'tut-ring'; host.append(d); }
  [...host.children].forEach((d, i) => {
    const b = boxes[i];
    d.style.display = b ? 'block' : 'none';
    if (b) Object.assign(d.style, { left: b.l + 'px', top: b.t + 'px', width: b.w + 'px', height: b.h + 'px' });
  });
}

/* What has to stay in sight: the room and the pictures over it, the film in the console, the graphs
   that follow the sliders, the IV attempt's timer and list of steps. A vendor console covers the room, so its own pictures count instead. */
const VIEWS = '.bay, .monitor, .scr2mon, .histcanvas, .pump canvas, #ivRun .ivrow, #ivChecklistWrap';
const CONSOLES = '#ccRoot.show, #c2Root.show';
function pictures() {
  const con = document.querySelector(CONSOLES);
  const els = con ? [...con.querySelectorAll('canvas')] : [...document.querySelectorAll(VIEWS)];
  const out = [];
  for (const e of els) {
    const b = inSight(e);
    if (b && b.w >= 60 && b.h >= 40) out.push(b);
  }
  return out;
}

/* The part of an element that is really on screen: a film scrolled half under its column's header
   is only lit where it shows. */
function inSight(e) {
  const q = e.getBoundingClientRect();
  if (!q.width || !q.height) return null;
  let l = Math.max(0, q.left), t = Math.max(0, q.top), r = Math.min(innerWidth, q.right), b = Math.min(innerHeight, q.bottom);
  for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) {
    if (getComputedStyle(p).overflowY === 'visible') continue;
    const c = p.getBoundingClientRect();
    l = Math.max(l, c.left); t = Math.max(t, c.top); r = Math.min(r, c.right); b = Math.min(b, c.bottom);
  }
  return r > l && b > t ? { l, t, w: r - l, h: b - t } : null;
}

/* One box round controls that sit together (a slider and its stepper), a box each when they do not. */
function litBoxes(els) {
  const rs = [];
  for (const e of els) {
    const q = e.getBoundingClientRect();
    if (q.width || q.height) rs.push({ left: q.left, top: q.top, width: q.width, height: q.height });
  }
  return joinNear(rs).map((r) => {
    const l = Math.max(0, r.left - PAD), t = Math.max(0, r.top - PAD);
    return { l, t, w: Math.max(0, r.left + r.width + PAD - l), h: Math.max(0, r.top + r.height + PAD - t) };
  });
}

function showPending(s) {
  const card = $('tutCard');
  if (card.querySelector('.tut-pending')) return;
  const note = document.createElement('div');
  note.className = 'tut-goal read tut-pending';
  note.innerHTML = '<span class="tut-tick">!</span><span>'
    + (s.needs || 'This is not on screen yet. Go back and finish the step before it.')
    + '</span>';
  card.insertBefore(note, card.querySelector('.tut-nav'));
}

function clearPending() {
  const n = $('tutCard').querySelector('.tut-pending');
  if (n) n.remove();
}

/* What keeps presses to the lit part: plain rectangles all round it. The dim sheet is only a picture. It took the
   presses itself once, and a browser counts a sheet with holes cut in it as whole when it looks for what to scroll:
   the column under a hole could not be scrolled by the wheel or a finger. */
let blocked = '';
function block(holes) {
  const R = holes ? sheetRects(innerWidth, innerHeight, holes) : [], key = R.join(';'); if (key === blocked) return; blocked = key;
  const host = $('tutBlock'); while (host.children.length < R.length) host.append(document.createElement('i'));
  [...host.children].forEach((d, i) => { const q = R[i]; d.style.display = q ? 'block' : 'none'; if (q) Object.assign(d.style, { left: q[0] + 'px', top: q[1] + 'px', width: q[2] - q[0] + 'px', height: q[3] - q[1] + 'px' }); });
}
function hideMask() {
  block(null);
  $('tutMask').style.display = 'none';
  rings([]);
}

/* A step can name one selector or several: a slider and its stepper, or a control and the button
   that has to be pressed after it. */
function target(s) {
  if (!s.sel) return null;
  const sels = Array.isArray(s.sel) ? s.sel : [s.sel];
  const els = [];
  for (const q of sels) {
    try { const e = document.querySelector(q); if (e && !shut(e)) els.push(e); } catch (err) { /* bad selector */ }
  }
  return els.length ? els : null;
}

/* A control in a closed side panel still has a rect, past the edge of the window. */
// (and the injector's terminal has pages, of which one shows)
const shut = (e) => !!e.closest('.ctrst:not(.open) .ctrst-body') || (!!e.closest('.pump') && !e.getClientRects().length);

function unionRect(els) {
  let l = Infinity, t = Infinity, r = -Infinity, b = -Infinity;
  for (const e of els) {
    const q = e.getBoundingClientRect();
    if (!q.width && !q.height) continue;
    l = Math.min(l, q.left); t = Math.min(t, q.top);
    r = Math.max(r, q.right); b = Math.max(b, q.bottom);
  }
  if (l === Infinity) return null;
  return { left: l, top: t, width: r - l, height: b - t };
}

/* Popups the app opens on top of everything — the protocol chooser, the value/station entry,
   the injector keypad, the bolus-tracking window. Several goals can only be met INSIDE one of
   these, so while one is open it becomes the lit region: the mask reshapes around it instead
   of around the control that opened it, and the dimming carries on doing its job. */
const MODALS = [
  ['#protoPop.show', '.protopop-card'],
  ['#ctPop.show', '.ctpop-inner'],
  ['#kpad.open', '.kpad-win'],
  ['#ctBtrk.show', null],
  ['#dxModal.show', '.dxm-card'],          // the DXA exam's intake form and its intro
  ['#ccRoot.show', '.mv:last-of-type .md'],   // the vendor consoles' own pop-ups
  ['#c2Root.show', '.mv:last-of-type .md'],
  ['#mrModal.show', '.mrd-card'],          // MRI: the alarm ball, the quench warning, the review
];

function openModal() {
  for (const [host, inner] of MODALS) {
    const h = document.querySelector(host);
    if (!h) continue;
    const el = inner ? h.querySelector(inner) : h;
    if (!el) continue;
    const q = el.getBoundingClientRect();
    if (q.width && q.height) return el;
  }
  return null;
}

/* The blurb sits beside the control it describes, not in a fixed corner: read the text, look 2 cm
   left, there is the thing it is talking about. It never covers that control, and it covers as
   little of the picture as the window allows (core/cardPlace.js). It stays put while the step is
   open unless what it has to avoid moves, and it can be dragged out of the way by its top line. */
function placeCard(lit, pics) {
  const card = $('tutCard');
  card.style.transform = '';
  if (onPhone()) { dockCard(card, lit.length ? around(lit) : null); return; }
  if (T.dragged) return;
  const key = [T.i, innerWidth, innerHeight, card.innerHTML.length].join();
  if (T.sizeKey !== key) {                              // how tall the card is at each width
    T.sizeKey = key;
    T.sizes = CARD_WIDTHS.map((w) => { card.style.width = w + 'px'; return { w, h: card.offsetHeight || 200 }; });
  }
  const p = bestSpot(T.sizes, lit, pics, { W: innerWidth, H: innerHeight }, T.spotOf === T.i ? T.spot : null);
  T.spot = p; T.spotOf = T.i;
  card.style.width = p.w + 'px'; card.style.left = Math.round(p.l) + 'px'; card.style.top = Math.round(p.t) + 'px';
}
function around(boxes) {
  const l = Math.min(...boxes.map((b) => b.l)), t = Math.min(...boxes.map((b) => b.t));
  return { l, t, w: Math.max(...boxes.map((b) => b.l + b.w)) - l, h: Math.max(...boxes.map((b) => b.t + b.h)) - t };
}
function dragCard(e) {
  const card = $('tutCard');
  if (!T || onPhone() || e.button || !e.target.closest('.tut-hd') || e.target.closest('button')) return;
  e.preventDefault();
  const r = card.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top;
  card.style.transform = '';
  const move = (m) => {
    if (T) T.dragged = true;
    card.style.left = Math.min(Math.max(0, m.clientX - dx), innerWidth - r.width) + 'px';
    card.style.top = Math.min(Math.max(0, m.clientY - dy), innerHeight - r.height) + 'px';
  };
  const up = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); };
  addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', up);
}

/* On a phone the card is docked: across the bottom, above the tab bar (and above the exposure dock
   when the step uses it), or across the top when what is lit is down there and leaves the room. */
const onPhone = () => document.body.classList.contains('mobile');
function phoneFloor() {
  const used = (target(T.steps[T.i]) || []).some((e) => $('mdock')?.contains(e));
  const tops = [used && 'mdock', 'mtabs'].map((id) => id && $(id)?.getBoundingClientRect()).filter((r) => r && r.height).map((r) => r.top);
  return Math.min(innerHeight, ...tops) - 8;
}
function dockCard(card, box) {
  const floor = phoneFloor(), h = card.offsetHeight;
  card.style.setProperty('--tut-floor', Math.round(innerHeight - floor) + 'px');
  card.classList.toggle('up', !!box && !document.documentElement.classList.contains('tut-pic') && box.t + box.h > floor - h && box.t > h + 16);
  // (the IV room ends where the card begins: its tray and its touch pad are along the bottom)
  document.documentElement.style.setProperty('--tut-room', Math.round(innerHeight - floor + h + 8) + 'px');
}
/* ...and the page under it is scrolled until the lit controls are clear of the card. */
function clearOfCard(els) {
  let p = els[0].parentElement;
  while (p && !(p.scrollHeight > p.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(p).overflowY))) p = p.parentElement;
  if (!p) return;
  let r = unionRect(els.filter((e) => p.contains(e)));
  if (!r) return;
  const pad = parseFloat(getComputedStyle(p).paddingTop) || 0, stuck = headOf(p, els[0]);
  // (a side panel is a sheet that starts part-way down the screen)
  const free = phoneFloor() - $('tutCard').offsetHeight - 12, top = Math.max(0, p.getBoundingClientRect().top) + pad + stuck + 12;
  const all = r.height <= free - top;
  if (!all) r = unionRect([keyOf(els)]);  // more than fits: the control the step is about, at the top
  const down = !all || r.top < top ? r.top - top : Math.min(r.top - top, Math.max(0, r.top + r.height - free));
  if (Math.abs(down) > 1) p.scrollTop += down;
}

function scrollTargetIntoView(s) {
  const els = target(s);
  if (!els) return;
  const el = els[0];
  // On the mobile pager the target may live on another PAGE entirely — bring that page to
  // the front first (no-op on desktop). The step's first paint ran before this and saw a
  // hidden target (zero rect), so a repaint is owed whether or not a scroll follows.
  const hadNoRect = !el.getBoundingClientRect().width;
  window.__mobilePageFor?.(el);
  if (hadNoRect) setTimeout(paint, 60);
  if (onPhone()) clearOfCard(els); else reveal(els);
  // a column of a wide table (the scan groups' delay, kV, pitch) can sit off to the side inside its
  // own horizontal scroller, on screen vertically and still out of sight
  const r = el.getBoundingClientRect();
  for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
    if (p.scrollWidth <= p.clientWidth + 1 || !/auto|scroll/.test(getComputedStyle(p).overflowX)) continue;
    const pr = p.getBoundingClientRect();
    if (r.left < pr.left || r.right > pr.right) p.scrollLeft += r.left < pr.left || r.width > pr.width ? r.left - pr.left - 8 : r.right - pr.right + 8;
  }
  paint();
}

/* Each column that holds lit controls is scrolled so that all of them show, clear of its own header;
   if they are more than fit, the one the step is about is put at the top. */
/* The control a block is named by: '.grp:has(#usFreq)' is the probe's whole panel, for its frequency. */
function keyOf(els) {
  for (const q of [].concat(T.steps[T.i].sel)) {
    const id = q.match(/:has\((#[\w-]+)\)/)?.[1], e = id && document.querySelector(id);
    if (e && e !== els[0] && els[0].contains(e)) return e.closest('.row') || (e.previousElementSibling?.matches('.row') ? e.previousElementSibling : e);
  }
  return els[0];
}
const scroller = (e) => { let p = e.parentElement; while (p && !(p.scrollHeight > p.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(p).overflowY))) p = p.parentElement; return p; };
// how much of a column its header covers (each column holds every mode's header: the one on show counts)
const headOf = (p, but) => Math.max(0, ...[...p.children].filter((e) => e !== but && getComputedStyle(e).position === 'sticky').map((e) => e.offsetHeight));
function reveal(els) {
  const cols = new Map();
  for (const e of els) { const p = scroller(e); if (p) cols.set(p, [...(cols.get(p) || []), e]); }
  for (const [p, own] of cols) {
    const pr = p.getBoundingClientRect(), top = Math.max(0, pr.top) + headOf(p) + 12, bottom = Math.min(innerHeight, pr.bottom) - 12;
    let r = unionRect(own); if (!r) continue;
    const fits = r.height <= bottom - top;
    if (!fits) r = unionRect([keyOf(own)]) || r;
    if (!fits) p.scrollTop += r.top - top;
    else if (r.top < top || r.top + r.height > bottom) p.scrollTop += r.top + r.height / 2 - (top + bottom) / 2;
    if (scroller(p)) reveal([p]);
  }
}

/* ---- the card ---------------------------------------------------------- */
/* A goal is only offered when it can actually be met. Some controls are locked by the state
   the app happens to be in — the injector protocol is fixed when the timeline is the shipped
   preset rather than a live solve — and asking for a change that the UI will not accept is
   worse than asking for nothing. `when` decides; `unless` says why not. */
function goalLive(s) {
  if (!s.goal) return false;
  if (!s.goal.when) return true;
  try { return !!s.goal.when(); } catch (err) { return false; }
}

function render() {
  const s = T.steps[T.i];
  const card = $('tutCard');
  T.live = goalLive(s);
  const goal = T.live
    ? '<div class="tut-goal" id="tutGoal"><span class="tut-tick">○</span><span>' + s.goal.label + '</span></div>'
    : '<div class="tut-goal read"><span class="tut-tick">·</span><span>'
      + (s.goal ? s.goal.unless : 'Nothing to do here. Press Next when you are ready.') + '</span></div>';
  card.innerHTML =
    '<div class="tut-hd"><span class="tut-n">' + (T.i + 1) + ' / ' + T.steps.length + '</span>'
    + '<button class="tut-x tut-fold" id="tutFold">Hide text</button><button class="tut-x" id="tutExit2">Exit</button></div>'
    + '<div class="tut-t">' + s.title + '</div>'
    + '<div class="tut-p">' + (onPhone() && s.touch || s.text) + '</div>'
    + goal
    + '<div class="tut-nav">'
    + '<button id="tutPrev2"' + (T.i === 0 ? ' disabled' : '') + '>Back</button>'
    + '<button id="tutNext2" class="pri">' + (T.i === T.steps.length - 1 ? 'Finish' : 'Next') + '</button>'
    + '</div>';
  $('tutExit2').addEventListener('click', endTutorial);
  // on a phone the text can be folded away, to use what is lit with more of it in sight
  card.classList.remove('small');
  $('tutFold').addEventListener('click', (e) => { e.target.textContent = card.classList.toggle('small') ? 'Show text' : 'Hide text'; paint(); });
  $('tutPrev2').addEventListener('click', () => go(T.i - 1));
  $('tutNext2').addEventListener('click', () => go(T.i + 1));
  card.style.display = 'block';
}

/* Poll rather than listen: the goals watch application state (a value changed, a
   scan stored, a mode reached), and state here is mutated from a dozen places
   that do not all emit events. A 220 ms poll is cheap and never misses. */
function tick() {
  if (!T || T.opening) return;     // (a step still being set up is not judged by the last one's start values)
  settle(); check(); paint();        // (the goal first: meeting it can take its own control off the screen)
}
function check() {
  const s = T.steps[T.i]; if (!s || !s.goal || T.met) return;
  // The lock can lift while the step is open — start the compute service and the injector
  // protocol becomes editable — so re-check and redraw the card if the answer changed.
  if (goalLive(s) !== T.live) { render(); return; }
  if (!T.live) return;
  let ok = false;
  try { ok = !!s.goal.done(T.armVal); } catch (err) { ok = false; }
  if (!ok) return;
  T.met = true;
  const g = $('tutGoal');
  if (g) { g.classList.add('met'); g.querySelector('.tut-tick').textContent = '✓'; }
  const n = $('tutNext2');
  if (n) n.classList.add('ready');
  show(s.then || (onPhone() ? viewFor(s) : null));      // (an exposure is over: bring its image up)
  // `see`: on a phone what the step changed can be on another page than what changed it: that page is brought up
  const e = onPhone() && s.see && document.querySelector(s.see);
  if (e) { window.__mobilePageFor?.(e); clearOfCard([e]); }
}
