/* DXA: THE IMAGE VIEW. The scan in hand with its zones on it, to move and to paint, and beside it the
   same patient's previous study, so that the same zones can be made again; under or next to them, how
   well the two match while the hand is still moving. The zones themselves are core/dxaZones.js's, the
   drawing dxaView.js's, and the study's numbers and report dxa.js's. */
import { brush, cloneZones, compareZones, copyZones, cutOff, dragZone, gripAt, stroke, INC, EXC, LIMIT } from './core/dxaZones.js';
import { drawStudy, place, toScan, toScreen, NAME } from './dxaView.js';
import { registerEditor, shown, previousOf, edited, canRescan, scores, lscFor, changeVs, dxa } from './dxa.js';
import { fmtDate } from './dxaReport.js';

const $ = (id) => document.getElementById(id), HOW = { inc: INC, exc: EXC, era: 0 }, MOST = 60;
const E = { tool: 'move', rad: 3, prev: true, e: null, p: null, view: null, hot: null, drag: null, at: null, wait: 0 };
let S = null, root = null;

const btn = (a, t, more = '') => `<button type="button" ${a} ${more}>${t}</button>`;
function build() {
  root = $('dxEdit'); if (!root || root.firstChild) return;
  root.innerHTML = `<div class="dxed-bar" id="dxEdBar">
      <div class="dxed-seg" id="dxEdTools">${btn('data-t="move"', 'Move zones')}${btn('data-t="inc"', '<i class="inc"></i>Include')}${btn('data-t="exc"', '<i class="exc"></i>Exclude')}${btn('data-t="era"', 'Erase paint')}</div>
      <label class="dxed-size" id="dxEdSize">Brush <input type="range" id="dxEdRad" min="0.5" max="12" step="0.5" value="3"><b id="dxEdRadV"></b></label>
      <div class="dxed-seg">${btn('data-a="undo"', 'Undo')}${btn('data-a="redo"', 'Redo')}${btn('data-a="clear"', 'Clear paint')}</div>
      <div class="dxed-seg" id="dxEdPrevSeg">${btn('data-a="prev"', 'Previous scan')}${btn('data-a="copy" id="dxEdCopy"', 'Copy previous zones')}</div>
      <div class="dxed-seg dxed-mob">${btn('data-dx="auto"', 'Auto-detect zones')}${btn('data-dx="regen"', 'Regenerate Report')}</div>
      <div class="dxed-seg">${btn('data-dx="rescan" id="dxEdRescan"', 'Rescan')}</div></div>
    <div class="dxed-main" id="dxEdMain">
      <figure class="dxed-fig"><figcaption id="dxEdCap"></figcaption><canvas id="dxEdCur"></canvas></figure>
      <figure class="dxed-fig" id="dxEdPrevFig"><figcaption id="dxEdPrevCap"></figcaption><canvas id="dxEdPrev"></canvas></figure>
      <div class="dxed-side" id="dxEdSide"></div></div>`;
  root.addEventListener('click', (ev) => { const b = ev.target.closest('button'); if (!b || b.disabled) return; if (b.dataset.t) { E.tool = b.dataset.t; E.hot = null; sync(); } else if (b.dataset.a) act(b.dataset.a); });
  $('dxEdRad').addEventListener('input', (ev) => { E.rad = +ev.target.value; if (E.tool === 'move') E.tool = 'exc'; sync(); });
  const cv = $('dxEdCur');
  cv.addEventListener('pointerdown', down); cv.addEventListener('pointermove', move); cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  cv.addEventListener('pointerleave', () => { if (!E.drag) { E.at = null; E.hot = null; soon(); } });
  new ResizeObserver(() => { if (root.clientWidth) { layout(); draw(); } }).observe(root);
  document.addEventListener('keydown', (ev) => { if (!(ev.ctrlKey || ev.metaKey) || !root.classList.contains('show') || /^(INPUT|TEXTAREA|SELECT)$/.test(ev.target.tagName) && ev.target.type !== 'range') return; const k = ev.key.toLowerCase(); if (k === 'z' || k === 'y') { ev.preventDefault(); act(k === 'y' || ev.shiftKey ? 'redo' : 'undo'); } });
}
const phone = () => document.body.classList.contains('mobile');

/* ---- what can be taken back ---- */
const snap = (sc) => ({ zones: cloneZones(sc.zones), paint: sc.paint ? sc.paint.slice() : null });
function keep(sc, was = snap(sc)) { (sc.undo ||= []).push(was); if (sc.undo.length > MOST) sc.undo.shift(); sc.redo = []; }
function swap(from, to) { const sc = E.e?.sc, l = sc?.[from]; if (!l?.length) return; (sc[to] ||= []).push(snap(sc)); Object.assign(sc, l.pop()); change(); }
function change() { edited(E.e.sc); sync(); }
function act(a) {
  const sc = E.e?.sc; if (!sc) return;
  if (a === 'undo') swap('undo', 'redo'); else if (a === 'redo') swap('redo', 'undo');
  else if (a === 'clear') { if (sc.paint?.some(Boolean)) { keep(sc); sc.paint = null; change(); } }
  else if (a === 'prev') { E.prev = !E.prev; layout(); sync(); }
  else if (a === 'copy' && E.p) { const c = copyZones(sc, sc.bmdMap, E.p.sc); if (c) { keep(sc); sc.zones = c.zones; sc.paint = c.paint; change(); } else dxa.setStatus('The previous zones do not fit this image: rescan.'); }
}

/* ---- the hand on the image ---- */
const point = (ev) => { const b = $('dxEdCur').getBoundingClientRect(), k = $('dxEdCur').width / b.width; return toScan(E.view, E.e.sc, (ev.clientX - b.left) * k, (ev.clientY - b.top) * k); };
const reach = (ev) => (ev.pointerType === 'touch' ? 22 : 11) * (devicePixelRatio || 1) / E.view.s;
const locked = () => !E.e?.sc?.zones || !!E.e.loose || dxa.isScanning();
function down(ev) {
  if (!E.view || locked() || ev.button > 0) return;
  const sc = E.e.sc, p = point(ev), was = snap(sc); ev.preventDefault();
  if (E.tool === 'move') { const g = gripAt(sc, p, reach(ev)); if (!g) return; E.drag = { id: g.id, from: p, was, off: g.body ? [0, 0] : [g.at[0] - p[0], g.at[1] - p[1]] }; E.hot = g.id; }
  else { E.drag = { last: p, was, did: brush(sc, p[0], p[1], E.rad, HOW[E.tool]) }; if (E.drag.did) edited(sc); }
  $('dxEdCur').setPointerCapture(ev.pointerId); E.at = p; soon();
}
function move(ev) {
  if (!E.view || !E.e) return;
  const sc = E.e.sc, p = point(ev), d = E.drag, cv = $('dxEdCur'); E.at = p;
  if (!d) { E.hot = E.tool === 'move' && !locked() ? gripAt(sc, p, reach(ev)) : null; const g = E.hot; E.hot = g?.id || null; cv.style.cursor = locked() ? 'default' : E.tool !== 'move' ? 'none' : !g ? 'default' : g.line === 'h' ? 'ns-resize' : g.line === 'v' ? 'ew-resize' : g.id === 'turn' ? 'grab' : 'move'; soon(); return; }
  if (d.id) { dragZone(sc, d.id, [p[0] + d.off[0], p[1] + d.off[1]], d.was.zones, d.from); d.did = true; } else { d.did = stroke(sc, d.last, p, E.rad, HOW[E.tool]) || d.did; d.last = p; }
  soon(true);
}
function up() { const d = E.drag; if (!d) return; E.drag = null; if (d.did && JSON.stringify(d.was.zones) + (d.was.paint || '') !== JSON.stringify(E.e.sc.zones) + (E.e.sc.paint || '')) keep(E.e.sc, d.was); change(); }
function soon(dirty = false) { E.dirty ||= dirty; if (E.wait) return; E.wait = requestAnimationFrame(() => { E.wait = 0; if (E.dirty) { E.dirty = false; edited(E.e.sc); side(); } draw(true); }); }

/* ---- the page ---- */
/* The pictures as large as they can be: the table at their side or under them, whichever leaves more. */
function layout() {
  const m = $('dxEdMain'), sd = $('dxEdSide'); if (!m || !E.e) return;
  const two = E.prev && !!E.p; $('dxEdPrevFig').hidden = !two;
  const W = m.clientWidth, H = m.clientHeight, sc = E.e.sc, n = two ? 2 : 1, cap = 20, gap = 10; if (!W || !H) return;
  const fit = (w, h) => Math.min(((w - gap * (n - 1)) / n) / sc.nx, (h - cap) / sc.nz);
  const sw = Math.min(268, W * 0.42); m.classList.remove('under'); sd.style.width = W + 'px'; m.classList.add('under'); const sh = sd.scrollHeight;
  const beside = fit(W - sw - gap, H), below = fit(W, H - Math.min(sh, H * 0.45) - gap), under = below > beside, s = Math.max(1, under ? below : beside);
  m.classList.toggle('under', under); sd.classList.toggle('slim', !under && sw < 230); sd.style.width = under ? '' : sw + 'px'; sd.style.maxHeight = under ? `${H - (s * sc.nz + cap) - gap}px` : '';
  const dpr = devicePixelRatio || 1;
  for (const [id, q] of [['dxEdCur', E.e], ['dxEdPrev', E.p]]) { if (!q) continue; const c = $(id); c.parentElement.style.width = c.style.width = `${Math.floor(s * sc.nx)}px`; c.style.height = `${Math.floor(s * sc.nz)}px`; c.width = Math.floor(s * sc.nx * dpr); c.height = Math.floor(s * sc.nz * dpr); }
}
function draw(quick = false) {
  const q = E.e; if (!q || !root.clientWidth) return;
  const k = Math.min(devicePixelRatio || 1, 2), zones = dxa.D.showRois, paint = E.tool !== 'move';
  const one = (id, st, o) => { const c = $(id), g = c.getContext('2d'), v = place(st.sc, c.width, c.height); g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height); drawStudy(g, st.sc, v, { zones, k, ...o }); return v; };
  E.view = one('dxEdCur', q, { grips: !paint && !locked(), hot: E.hot, strong: paint, cut: E.cut });
  if (paint && E.at && !locked()) { const g = $('dxEdCur').getContext('2d'), [x, y] = toScreen(E.view, q.sc, ...E.at); g.lineWidth = 1.5 * k; g.strokeStyle = E.tool === 'inc' ? '#ffd64a' : E.tool === 'exc' ? '#ff5a46' : '#fff'; g.beginPath(); g.arc(x, y, (E.rad + 0.25) * E.view.s, 0, 7); g.stroke(); }
  if (!quick && E.prev && E.p) one('dxEdPrev', E.p, {});
}
const pc = (v, d = 1) => `${v > 0 ? '+' : ''}${v.toFixed(d)}`, mark = (ok) => `<i class="${ok ? 'ok' : 'no'}">${ok ? '&#10003;' : '&#10005;'}</i>`;
function side() {
  const el = $('dxEdSide'), q = E.e, sc = q.sc, p = E.p; E.cut = cutOff(sc, sc.bmdMap);
  const again = canRescan(q), cut = E.cut.length ? `<div class="dxed-cut">${E.cut.map((c) => `<div>${c.text}</div>`).join('')}${again ? '<button type="button" data-dx="rescan">Rescan</button>' : ''}</div>` : '';
  let body = '';
  if (!sc.rois?.length) body = '<div class="dxed-v no">No zones</div>';
  else if (p) {
    const c = compareZones(sc, p.sc), t = c.rows.find((r) => r.sum), l = lscFor(sc.region, dxa.D.precision), h = t && changeVs(p.sc.rois.length ? t.bmdPrev : 0, t.bmdCur, l);
    body = `<div class="dxed-v ${c.ok ? 'ok' : 'no'}" id="dxEdVerdict"><b>${c.ok ? 'Comparable' : 'Not comparable'}</b><span>${c.ok ? `with ${fmtDate(p.when)}` : c.fix[0]}</span></div>`
      + `<table class="dxed-t cmp" id="dxEdTable"><tr><th>Zone</th><th>Length<small>&plusmn;${LIMIT.len} px</small></th><th>Area<small>&plusmn;${LIMIT.area} %</small></th><th>BMD<small>g/cm²</small></th><th>Change<small>%</small></th></tr>`
      + c.rows.map((r) => `<tr class="${r.sum ? 'sum' : ''}"><td>${NAME[r.label] || r.label}</td><td class="${r.lenOk ? 'ok' : 'no'}">${r.len == null ? '&ndash;' : pc(r.len, 0)}</td><td class="${r.areaOk ? 'ok' : 'no'}">${pc(r.area)}</td><td>${r.bmdCur.toFixed(3)}</td><td>${pc(r.bmd)}</td></tr>`).join('') + '</table>'
      + `<div class="dxed-c">${c.checks.map((k) => `<div>${mark(k.ok)}<span>${k.label}</span><b>${k.value}</b></div>`).join('')}`
      + (t ? `<div class="lsc"><i>&Delta;</i><span>${pc(h.d, 3)} g/cm² <small>LSC ${l.abs != null ? l.abs.toFixed(3) : l.pct + ' %'}</small></span><b>${h.sig ? 'exceeds LSC' : 'within LSC'}</b></div>` : '') + '</div>';
  } else {
    const who = q.sex ? q : dxa.D;
    body = `<table class="dxed-t" id="dxEdTable"><tr><th>Zone</th><th>Area<small>cm²</small></th><th>BMD<small>g/cm²</small></th><th>T</th></tr>`
      + sc.rois.slice().sort((a, b) => a.label.localeCompare(b.label)).map((r) => `<tr><td>${NAME[r.label] || r.label}</td><td>${r.area.toFixed(1)}</td><td>${r.bmd.toFixed(3)}</td><td>${scores(r.bmd, r.site, who.sex, who.age).T.toFixed(1)}</td></tr>`).join('') + '</table>';
    const hand = Math.max(0, ...sc.rois.map((r) => r.hand || 0)); body += `<div class="dxed-c"><div>${mark(hand <= LIMIT.hand)}<span>Painted by hand</span><b>${(100 * hand).toFixed(1)} %</b></div></div>`;
  }
  el.innerHTML = cut + body;
}
function sync() {
  if (!E.e || !root) return;
  const sc = E.e.sc, lock = locked();
  for (const b of root.querySelectorAll('[data-t]')) { b.classList.toggle('on', b.dataset.t === E.tool); b.disabled = lock; }
  $('dxEdRadV').textContent = `${(E.rad * 2 * sc.px * 10).toFixed(0)} mm`; $('dxEdSize').classList.toggle('off', E.tool === 'move');
  const on = (a, v) => { root.querySelector(`[data-a="${a}"]`).disabled = !v; };
  on('undo', sc.undo?.length); on('redo', sc.redo?.length); on('clear', !lock && sc.paint?.some(Boolean)); on('copy', E.p && !lock); on('prev', E.p);
  $('dxEdPrevSeg').hidden = !E.p; root.querySelector('[data-a="prev"]').classList.toggle('on', E.prev); $('dxEdRescan').disabled = !canRescan(E.e);
  const cap = (q, t) => `<b>${t}</b> ${fmtDate(q.when)} &middot; ${Number(q.age).toFixed(0)} y`;
  $('dxEdCap').innerHTML = cap(E.e, E.e.prior ? 'Previous scan' : E.e.regionLabel); if (E.p) $('dxEdPrevCap').innerHTML = cap(E.p, 'Previous');
  side(); draw();
}
function open() {
  build(); if (!root) return false;
  const q = shown(); if (!q?.sc?.bmdMap) return false;
  if (E.e !== q) { E.drag = null; E.hot = null; E.at = null; }
  E.e = q; E.p = previousOf(q); if (phone() && E.first === undefined) { E.first = true; E.prev = false; }
  root.classList.add('show');                           // (it has no size to lay out in while hidden)
  sync(); layout(); draw();
  return true;
}
export function initDxaEdit(c) {
  S = c.S; build();
  registerEditor({ open, sync: () => { if (E.e && root.classList.contains('show')) open(); }, keep });
  if (typeof window !== 'undefined') window.__dxaEdit = () => ({ E, act, sync, S });
}
