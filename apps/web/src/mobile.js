/* ============================================================================
   MOBILE PAGER
   Same program, different layout (docs/mobile-view.md). Everything here keys off ONE flag,
   body.mobile, set from a media query — the CSS re-hangs the three desktop columns as
   pages behind a bottom tab bar, and this module does the handful of things CSS cannot:
   switch pages, move the exposure controls into a thumb-reach dock, keep the tab bar in
   step with the mode, and tell the tutorial which page a target lives on.

   Desktop is untouched: with body.mobile absent, every rule and every element this module
   owns is inert, and the dock contents sit in their original console positions.
   ============================================================================ */

const MQ = '(max-width: 820px), ((pointer: coarse) and (max-width: 1024px))';

// page name -> the element that becomes that page. conGen/conView are the two halves of
// the desktop console column, wrapped in index.html for exactly this purpose.
const PAGES = { bay: '.bay', setup: '.app > .col:not(#consoleCol)', console: '#conGen', image: '#conView' };
// The Setup page is the mode's own column where it has one: IV's setup and checklist, the
// Trainer's chooser and verdicts (both replace the usual columns, as on desktop).
const pageSel = (name) => {
  if (document.body.classList.contains('mode-mri')) return { setup: '#mrCol', console: '#mrCon' }[name] || PAGES[name];
  if (name !== 'setup') return PAGES[name];
  if (document.body.classList.contains('mode-iv')) return '#ivCol';
  if (document.body.classList.contains('trainer')) return '#trainerCol';
  return PAGES.setup;
};

let ctx = null;
let active = 'bay';

const $ = (id) => document.getElementById(id);
const q = (sel) => document.querySelector(sel);
const isMobile = () => document.body.classList.contains('mobile');

/* Which pager page an element lives on, or null (fixed overlays, home screen). */
export function mobilePageFor(el) {
  if (!el || !el.closest) return null;
  for (const name of Object.keys(PAGES)) {
    const page = q(pageSel(name));
    if (page && (el === page || page.contains(el))) return name;
  }
  return null;
}

/* Bring an element's page to the front (tutorial targets, mostly). No-op on desktop. */
export function mobileShowPageFor(el) {
  if (!isMobile()) return;
  const page = mobilePageFor(el);
  if (page && page !== active) setPage(page);
}

function setPage(name) {
  active = name;
  document.querySelectorAll('.mpage-on').forEach((el) => el.classList.remove('mpage-on'));
  q(pageSel(name))?.classList.add('mpage-on');
  document.querySelectorAll('#mtabs button').forEach((b) =>
    b.classList.toggle('on', b.dataset.mpage === name));
  // the bay page owns the live 3D viewport; leaving it pauses the render loop (app.js
  // checks mpage-on), returning needs one resize in case the viewport changed
  window.dispatchEvent(new Event('resize'));
}

/* The exposure controls belong under the thumb on every page, so the REAL button blocks —
   listeners and all — are reparented into the dock rather than duplicated. Their original
   slots are remembered so leaving mobile puts them back exactly where they were. */
const docked = [];   // {el, sel, home, next}
function dockControls() {
  const dock = $('mdock');
  if (!dock) return;
  const want = [];
  const mode = document.body.classList.contains('mode-ct') ? 'ct'
    : document.body.classList.contains('mode-xray') ? 'xray'
    : document.body.classList.contains('mode-fluoro') ? 'fluoro'
    : document.body.classList.contains('mode-mammo') ? 'mammo'
    : document.body.classList.contains('mode-us') ? 'us'
    : document.body.classList.contains('mode-dxa') ? 'dxa'
    : document.body.classList.contains('mode-mri') ? 'mri' : null;
  // a row already in the dock is no longer under its column, so it is looked for there first:
  // without that, every change of a body class took it out and the next one put it back
  const row = (sel) => { const el = docked.find((d) => d.sel === sel)?.el || q(sel); if (el) want.push({ el, sel }); };
  if (mode === 'xray') {
    row('#consoleCol .btns2');        // ROTOR + EXPOSE
  } else if (mode === 'fluoro') {
    row('#flPedalRow');               // the pedal lives under the thumb
  } else if (mode === 'mammo') {
    row('#mmExposeRow');              // one press, one exposure
  } else if (mode === 'ct') {
    row('#ctConsole .ctbtns');        // MOVE TO SCAN / START / STOP row
  } else if (mode === 'us') {
    row('#usScanRow');                // freeze: the only button that must be
                                      // reachable while the other hand scans
  } else if (mode === 'mri') {
    row('#mrCon .ctbtns');            // stop, start, end the exam
  } else if (mode === 'dxa') {
    row('#dxScanRow');                // SCAN, and the progress under it
  }
  // put back anything docked that is no longer wanted (mode switch, or leaving mobile)
  for (let i = docked.length - 1; i >= 0; i--) {
    const d = docked[i];
    if (isMobile() && want.some((w) => w.el === d.el)) continue;
    d.home.insertBefore(d.el, d.next);
    docked.splice(i, 1);
  }
  if (!isMobile()) return;
  for (const { el, sel } of want) {
    if (docked.some((d) => d.el === el)) continue;
    docked.push({ el, sel, home: el.parentNode, next: el.nextSibling });
    dock.appendChild(el);
  }
  dock.classList.toggle('has', dock.children.length > 0);
}

/* Re-evaluate everything that depends on (mobile x mode): tab bar visibility, which page
   is showing, what sits in the dock. Called on the media query, on every mode switch, and
   once at boot. */
function sync() {
  const inMode = document.body.classList.contains('mode-xray')
    || document.body.classList.contains('mode-ct')
    || document.body.classList.contains('mode-fluoro')
    || document.body.classList.contains('mode-mammo')
    || document.body.classList.contains('mode-us')
    || document.body.classList.contains('mode-dxa')
    || document.body.classList.contains('mode-iv')
    || document.body.classList.contains('mode-mri');
  // (at boot the home screen sits over the default x-ray room: both classes are on)
  const show = isMobile() && inMode && !document.body.classList.contains('mode-home');
  $('mtabs')?.classList.toggle('show', show);
  // (IV and the Trainer have no Console or Image page: from one of those, back to the room)
  const own = document.body.classList.contains('mode-iv') || document.body.classList.contains('trainer');
  const mr = document.body.classList.contains('mode-mri');              // (MRI's pictures are in the bay)
  if (show) setPage((own && (active === 'console' || active === 'image')) || (mr && active === 'image') ? 'bay' : active);
  else document.querySelectorAll('.mpage-on').forEach((el) => el.classList.remove('mpage-on'));
  dockControls();
}

export function initMobile(context) {
  ctx = context;
  const mm = window.matchMedia(MQ);
  const apply = () => {
    document.body.classList.toggle('mobile', mm.matches);
    if (mm.matches) active = 'bay';    // entering mobile always lands on the room
    sync();
  };
  mm.addEventListener('change', apply);
  document.querySelectorAll('#mtabs button').forEach((b) =>
    b.addEventListener('click', () => setPage(b.dataset.mpage)));
  // the mode classes are owned by ct.js applyMode; watching them here keeps that file's
  // involvement to nothing at all
  new MutationObserver(sync).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  // a dialog of the room's (DXA's and MRI's forms, bolus tracking) opened from another page: the room comes to
  // the front for it, and the page it was opened from after it (unseen there, it could not be answered)
  let back = null;
  const dialogs = ['ctBtrk', 'dxModal', 'mrModal'].map($).filter(Boolean);
  const front = new MutationObserver(() => {
    if (!isMobile() || !$('mtabs')?.classList.contains('show')) { back = null; return; }
    const open = dialogs.some((d) => d.classList.contains('show'));
    if (open && active !== 'bay') { back = active; setPage('bay'); }
    else if (!open && back) { const to = back; back = null; if (active === 'bay') setPage(to); }
  });
  dialogs.forEach((d) => front.observe(d, { attributes: true, attributeFilter: ['class'] }));
  // what sits above the dock (the panel chips and their sheets) needs its height: each mode's differs
  const dock = $('mdock');
  if (dock) new ResizeObserver(() => document.documentElement.style.setProperty('--dock-h', dock.offsetHeight + 'px')).observe(dock);
  apply();
  // the tutorial needs these without importing us (avoids a cycle)
  window.__mobilePageFor = mobileShowPageFor;
  // a mode that knows which page its next step is on (IV's setup, the Trainer's chooser)
  // (called mid mode-switch the tab bar may not show yet: the page is remembered for sync)
  window.__mobileSetPage = (name) => {
    if (!isMobile()) return;
    active = name;
    if ($('mtabs')?.classList.contains('show')) setPage(name);
  };
}
