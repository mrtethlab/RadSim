// ============================================================================
//  Guided tutorials — a walk through one mode, control by control.
//
//  A tutorial is a list of steps. Each step points at a real control, dims
//  everything else, explains what that control does, and (usually) asks the
//  learner to actually use it before moving on. The engine here knows nothing
//  about radiography; the step lists in tutorial-content.js carry all of that.
//
//  Two decisions worth stating, because they shape the whole thing:
//
//  * The highlighted control stays LIVE. The dimming is four panels laid around
//    the target rather than one sheet with a hole punched in it, so the target
//    is not covered by anything and behaves exactly as it does outside the
//    tutorial. A tour that makes you watch instead of do teaches very little.
//  * Every step can be skipped. A goal is how the step would like to end, not a
//    gate — NEXT always advances. Some controls (the compute engine, the vendor
//    theme) have no sensible goal at all and are explanation-only.
// ============================================================================

import { XRAY_STEPS, CT_STEPS, EDITOR_STEPS, BARIUM_STEPS, CONTRAST_STEPS, FLUORO_STEPS,
         MAMMO_STEPS, US_STEPS, DXA_STEPS, MRI_STEPS, MRI_END, CONSOLE_STEPS, CONSOLE2_STEPS, CONSOLE_END, CONSOLE2_END, ECG_STEPS, ECG_END } from './tutorial-content.js';

let ctx = null;
let T = null;            // the running tutorial, or null
let tickTimer = null;

const $ = (id) => document.getElementById(id);
const PAD = 6;           // breathing room between the ring and the control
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
  addEventListener('resize', tick);
  let due = 0;                             // the lit region follows a page scrolled under it
  addEventListener('scroll', () => {
    if (T && !due) due = requestAnimationFrame(() => { due = 0; if (T && !T.opening) paint(); });
  }, { capture: true, passive: true });
}

const STEPS = { xray: XRAY_STEPS, ct: CT_STEPS, editor: EDITOR_STEPS, barium: BARIUM_STEPS,
                contrast: CONTRAST_STEPS, console: CONSOLE_STEPS, console2: CONSOLE2_STEPS, ecg: ECG_STEPS,
                fluoro: FLUORO_STEPS, mammo: MAMMO_STEPS, us: US_STEPS, dxa: DXA_STEPS,
                mri: MRI_STEPS };
// A tutorial does not have to be a mode of its own: the barium walkthrough is a set of
// steps that happens to run inside x-ray mode, because fluoroscopy IS x-ray with a clock;
// the contrast walkthrough likewise runs inside CT.
// what the closing card says, where there is more to say than that every control has been shown
const END = { mri: MRI_END, console: CONSOLE_END, console2: CONSOLE2_END, ecg: ECG_END };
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
  ctx.applyMode(TUT_MODE[mode] || mode);     // the tutorial runs inside the real mode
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
  if (iface) { ctx.setCtIface(iface); if (vendor !== ctx.ctVendor()) ctx.setCtVendor(vendor); }
  ctx.applyMode('home');
}

/* Move to a step. Out of range at either end closes the tutorial (at the top it
   just clamps — walking backwards off step 1 should not quit). */
async function go(i) {
  if (!T) return;
  if (i < 0) return;
  if (i >= T.steps.length) { finish(); return; }
  T.i = i; T.met = false; T.done = false; T.opening = true;
  const s = T.steps[i];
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
}

function working() {
  $('tutCard').querySelectorAll('.tut-nav button').forEach((b) => { b.disabled = true; });
  const n = $('tutNext2'); if (n) n.textContent = 'One moment';
}

function finish() {
  T.done = true;                     // stop the poll repainting the last step's ring over this
  const card = $('tutCard');
  card.innerHTML = '<div class="tut-hd"><span class="tut-n">DONE</span>'
    + '<button class="tut-x" id="tutExitEnd">Close</button></div>'
    + '<div class="tut-t">' + (END[T.mode]?.title || 'That is the whole workflow') + '</div>'
    + '<div class="tut-p">' + (END[T.mode]?.text || 'You have been through every control this mode offers. Nothing is '
    + 'locked off now — go back through it at your own pace, and change one thing at a time so '
    + 'you can see what each control actually does to the image.') + '</div>';
  $('tutExitEnd').addEventListener('click', endTutorial);
  hideMask();
  card.classList.remove('small', 'up');
  if (onPhone()) return;             // (docked already: centring it pushed half of it off the side)
  card.style.left = '50%'; card.style.top = '50%';
  card.style.transform = 'translate(-50%,-50%)';
}

/* ---- the dim mask + ring -------------------------------------------------
   Four panels around the target, so the target itself is covered by nothing and
   stays fully interactive. The panels absorb clicks (that is the "isolate" part)
   unless the step opts out with block:false — some steps, like dragging a scan
   box across a scout, need the whole region live. */
function paint() {
  if (!T || T.done) return;
  const s = T.steps[T.i]; if (!s) return;
  // A goal that moves the exam on (`leaves`) takes its own controls off the screen. The step is
  // finished: nothing is lit any more, and the card stays where it is.
  if (T.met && s.leaves) { hideMask(); clearPending(); return; }
  // A popup opened by this step takes over as the lit region: that is where the goal is met.
  const modal = openModal();
  const el = modal ? [modal] : target(s);
  const r = el && unionRect(el);
  if (!r || (!r.width && !r.height)) {
    // The control does not exist yet — almost always because an earlier goal was skipped
    // (no scouts, so no scan-group table). Say which, rather than leaving a blank ring.
    hideMask(); placeCard(null); showPending(s); return;
  }
  clearPending();
  const box = { l: r.left - PAD, t: r.top - PAD, w: r.width + PAD * 2, h: r.height + PAD * 2 };
  const W = innerWidth, H = innerHeight;
  const px = (n) => Math.max(0, n) + 'px';
  const set = (id, l, t, w, h) => {
    const d = $(id);
    d.style.display = 'block';
    d.style.left = px(l); d.style.top = px(t); d.style.width = px(w); d.style.height = px(h);
    d.style.pointerEvents = (s.block === false) ? 'none' : 'auto';
  };
  set('tutMaskT', 0, 0, W, box.t);
  set('tutMaskB', 0, box.t + box.h, W, H - box.t - box.h);
  set('tutMaskL', 0, box.t, box.l, box.h);
  set('tutMaskR', box.l + box.w, box.t, W - box.l - box.w, box.h);
  const ring = $('tutRing');
  ring.style.display = 'block';
  ring.style.left = px(box.l); ring.style.top = px(box.t);
  ring.style.width = px(box.w); ring.style.height = px(box.h);
  placeCard(box);
}

function showPending(s) {
  const card = $('tutCard');
  if (card.querySelector('.tut-pending')) return;
  const note = document.createElement('div');
  note.className = 'tut-goal read tut-pending';
  note.innerHTML = '<span class="tut-tick">!</span><span>'
    + (s.needs || 'This control is not on screen yet — go back and complete the earlier step that brings it up.')
    + '</span>';
  card.insertBefore(note, card.querySelector('.tut-nav'));
}

function clearPending() {
  const n = $('tutCard').querySelector('.tut-pending');
  if (n) n.remove();
}

function hideMask() {
  ['tutMaskT', 'tutMaskB', 'tutMaskL', 'tutMaskR', 'tutRing'].forEach((id) => {
    const d = $(id); if (d) d.style.display = 'none';
  });
}

/* A step can name one selector or several; several are lit as one region, which is how the
   stepper buttons stay reachable alongside the slider they belong to. */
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
const shut = (e) => !!e.closest('.ctrst:not(.open) .ctrst-body');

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

/* The blurb sits beside the control it describes, not in a fixed corner: read
   the text, look 2 cm left, there is the thing it is talking about. Preference
   is left/right first because the settings columns are tall and narrow. */
function placeCard(box) {
  const card = $('tutCard');
  card.style.transform = '';
  if (onPhone()) { dockCard(card, box); return; }
  const W = innerWidth, H = innerHeight, M = 12, WIDE = 340, MIN = 250;
  card.style.width = WIDE + 'px';
  if (!box) {
    card.style.left = px(W - WIDE - 24); card.style.top = px(H - card.offsetHeight - 24); return;
  }
  // Never sit on top of the lit region — that region is what the learner has to use, and a
  // wide popup (the protocol chooser is 680px) would otherwise be half-covered by the blurb.
  // Shrink the card to whatever margin is left before giving up and overlaying.
  const gapL = box.l - M * 2, gapR = W - (box.l + box.w) - M * 2;
  const gap = Math.max(gapL, gapR);
  let cw = WIDE;
  if (gap < WIDE && gap >= MIN) { cw = Math.floor(gap); card.style.width = cw + 'px'; }
  const ch = card.offsetHeight || 200;
  let l, t;
  if (gapL >= cw) l = box.l - M - cw;                               // left of it
  else if (gapR >= cw) l = box.l + box.w + M;                       // right of it
  else {                                                            // no room either side
    l = Math.min(Math.max(M, box.l + box.w / 2 - cw / 2), W - cw - M);
    t = (box.t - M - ch >= M) ? box.t - M - ch                      // above
      : (box.t + box.h + M + ch <= H - M) ? box.t + box.h + M       // below
      : H - ch - M;                                                 // last resort: bottom edge
    card.style.left = px(l); card.style.top = px(Math.max(M, t));
    return;
  }
  t = box.t + box.h / 2 - ch / 2;                                   // vertically centred on it
  card.style.left = px(Math.min(Math.max(M, l), W - cw - M));
  card.style.top = px(Math.min(Math.max(M, t), H - ch - M));
  function px(n) { return Math.round(n) + 'px'; }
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
  card.classList.toggle('up', !!box && box.t + box.h > floor - h && box.t > h + 16);
}
/* ...and the page under it is scrolled until the lit controls are clear of the card. */
function clearOfCard(els) {
  let p = els[0].parentElement;
  while (p && !(p.scrollHeight > p.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(p).overflowY))) p = p.parentElement;
  if (!p) return;
  let r = unionRect(els.filter((e) => p.contains(e)));
  if (!r) return;
  const pad = parseFloat(getComputedStyle(p).paddingTop) || 0, stuck = [...p.children].find((e) => e !== els[0] && getComputedStyle(e).position === 'sticky');
  // (a side panel is a sheet that starts part-way down the screen)
  const free = phoneFloor() - $('tutCard').offsetHeight - 12, top = Math.max(0, p.getBoundingClientRect().top) + pad + (stuck?.offsetHeight || 0) + 12;
  const all = r.height <= free - top;
  if (!all) r = unionRect([els[0]]);      // more than fits: the first one named, at the top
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
  if (onPhone()) { clearOfCard(els); paint(); return; }
  const r = el.getBoundingClientRect();
  // a column of a wide table (the scan groups' delay, kV, pitch) can sit off to the side
  // inside its own horizontal scroller, on screen vertically and still out of sight; and a block
  // can be part-way under the header of the panel it scrolls in
  let clipped = false;
  for (let p = el.parentElement; p && p !== document.body && !clipped; p = p.parentElement) {
    const st = getComputedStyle(p), pr = p.getBoundingClientRect();
    if (p.scrollWidth > p.clientWidth + 1 && st.overflowX !== 'visible') clipped = r.left < pr.left || r.right > pr.right;
    if (p.scrollHeight > p.clientHeight + 1 && /auto|scroll/.test(st.overflowY)) clipped = clipped || r.top < pr.top || r.bottom > pr.bottom;
  }
  const onScreen = r.top >= 0 && r.bottom <= innerHeight;
  if (onScreen && !clipped) return;
  el.scrollIntoView({ block: onScreen ? 'nearest' : 'center', inline: 'nearest', behavior: 'smooth' });
  setTimeout(paint, 380);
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
      + (s.goal ? s.goal.unless : 'Nothing to change here — read on when ready.') + '</span></div>';
  card.innerHTML =
    '<div class="tut-hd"><span class="tut-n">' + (T.i + 1) + ' / ' + T.steps.length + '</span>'
    + '<button class="tut-x tut-fold" id="tutFold">Hide text</button><button class="tut-x" id="tutExit2">Exit</button></div>'
    + '<div class="tut-t">' + s.title + '</div>'
    + '<div class="tut-p">' + s.text + '</div>'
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
  check(); paint();        // (the goal first: meeting it can take its own control off the screen)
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
}
