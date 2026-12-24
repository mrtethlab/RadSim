/* DXA: THE IMAGE VIEW. The scan in hand with its zones on it, to move and to paint, and beside it the
   same patient's previous study, so that the same zones can be made again; under or next to them, how
   well the two match while the hand is still moving. The zones themselves are core/dxaZones.js's, the
   drawing dxaView.js's, and the study's numbers and report dxa.js's. */
import { brush, cloneZones, copyZones, counted, cutOff, dragZone, fillPolygon, gripAt, stroke, INC, EXC, LIMIT } from './core/dxaZones.js';
import { drawStudy, place, toScan, toScreen, NAME } from './dxaView.js';
import { registerEditor, shown, previousOf, edited, canRescan, score, scores, lscFor, changeVs, oddLevels, judge, dxa } from './dxa.js';
import { fmtDate } from './dxaReport.js';

const $ = (id) => document.getElementById(id), HOW = { inc: INC, exc: EXC, era: 0 }, MOST = 60;
const E = { tool: 'move', shape: 'brush', pts: [], rad: 3, prev: true, e: null, p: null, view: null, hot: null, drag: null, at: null, wait: 0 };
let S = null, root = null;

const btn = (a, t, more = '') => `<button type="button" ${a} ${more}>${t}</button>`;
function build() {
  root = $('dxEdit'); if (!root || root.firstChild) return;
  root.innerHTML = `<div class="dxed-bar" id="dxEdBar">
      <div class="dxed-seg" id="dxEdTools">${btn('data-t="move"', 'Move zones')}${btn('data-t="inc"', '<i class="inc"></i>Include')}${btn('data-t="exc"', '<i class="exc"></i>Exclude')}${btn('data-t="era"', 'Erase')}</div>
      <div class="dxed-seg" id="dxEdShape">${btn('data-s="brush"', 'Brush')}${btn('data-s="poly"', 'Polygon')}</div>
      <label class="dxed-size" id="dxEdSize">Size <input type="range" id="dxEdRad" min="0.5" max="12" step="0.5" value="3"><b id="dxEdRadV"></b></label>
      <div class="dxed-seg">${btn('data-a="undo"', 'Undo')}${btn('data-a="redo"', 'Redo')}${btn('data-a="clear"', 'Clear paint')}</div>
      <div class="dxed-seg" id="dxEdPrevSeg">${btn('data-a="prev"', 'Previous scan')}${btn('data-a="copy" id="dxEdCopy"', 'Copy previous zones')}</div>
      <div class="dxed-seg dxed-mob">${btn('data-dx="auto"', 'Auto-detect zones')}${btn('data-dx="regen"', 'Regenerate Report')}</div>
      <div class="dxed-seg">${btn('data-dx="rescan" id="dxEdRescan"', 'Rescan')}</div></div>
    <div class="dxed-main" id="dxEdMain">
      <figure class="dxed-fig"><figcaption id="dxEdCap"></figcaption><canvas id="dxEdCur"></canvas></figure>
      <figure class="dxed-fig" id="dxEdPrevFig"><figcaption id="dxEdPrevCap"></figcaption><canvas id="dxEdPrev"></canvas></figure>
      <div class="dxed-side" id="dxEdSide"></div></div>`;
  root.addEventListener('click', (ev) => { const b = ev.target.closest('button'); if (!b || b.disabled) return; if (b.dataset.t) { E.tool = b.dataset.t; E.hot = null; E.pts = []; sync(); }
    else if (b.dataset.s) { E.shape = b.dataset.s; E.pts = []; if (E.tool === 'move') E.tool = 'exc'; sync(); } else if (b.dataset.lv) level(b.dataset.lv); else if (b.dataset.a) act(b.dataset.a); });
  $('dxEdRad').addEventListener('input', (ev) => { E.rad = +ev.target.value; if (E.tool === 'move') E.tool = 'exc'; sync(); });
  const cv = $('dxEdCur');
  cv.addEventListener('pointerdown', down); cv.addEventListener('pointermove', move); cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  cv.addEventListener('pointerleave', () => { if (!E.drag) { E.at = null; E.hot = null; soon(); } }); cv.addEventListener('contextmenu', (ev) => { if (E.pts.length) ev.preventDefault(); });
  new ResizeObserver(() => { if (root.clientWidth) { layout(); draw(); } }).observe(root);
  document.addEventListener('keydown', (ev) => {
    if (!E.pts.length || !root.classList.contains('show')) return;
    if (ev.key === 'Enter') close(); else if (ev.key === 'Escape') { E.pts = []; sync(); } else if (ev.key === 'Backspace' || ev.key === 'Delete') { E.pts.pop(); sync(); } else return; ev.preventDefault(); ev.stopPropagation();
  }, true);
  document.addEventListener('keydown', (ev) => { if (!(ev.ctrlKey || ev.metaKey) || !root.classList.contains('show') || /^(INPUT|TEXTAREA|SELECT)$/.test(ev.target.tagName) && ev.target.type !== 'range') return; const k = ev.key.toLowerCase(); if (k === 'z' || k === 'y') { ev.preventDefault(); act(k === 'y' || ev.shiftKey ? 'redo' : 'undo'); } });
}
const phone = () => document.body.classList.contains('mobile');

/* ---- what can be taken back ---- */
const snap = (sc) => ({ zones: cloneZones(sc.zones), paint: sc.paint ? sc.paint.slice() : null, out: sc.out ? sc.out.slice() : null });
function keep(sc, was = snap(sc)) { (sc.undo ||= []).push(was); if (sc.undo.length > MOST) sc.undo.shift(); sc.redo = []; }
function swap(from, to) { const sc = E.e?.sc, l = sc?.[from]; if (!l?.length) return; (sc[to] ||= []).push(snap(sc)); Object.assign(sc, l.pop()); change(); }
function change() { edited(E.e.sc); sync(); }
function act(a) {
  const sc = E.e?.sc; if (!sc) return;
  // (a point put down is the last thing done)
  if (a === 'undo' && E.pts.length) { E.pts.pop(); sync(); return; } E.pts = [];
  if (a === 'undo') swap('undo', 'redo'); else if (a === 'redo') swap('redo', 'undo');
  else if (a === 'clear') { if (sc.paint?.some(Boolean)) { keep(sc); sc.paint = null; change(); } }
  else if (a === 'prev') { E.prev = !E.prev; layout(); sync(); }
  else if (a === 'copy' && E.p) { const c = copyZones(sc, sc.bmdMap, E.p.sc); if (c) { keep(sc); sc.zones = c.zones; sc.paint = c.paint; if (sc.region === 'spine') sc.out = c.out; change(); } else dxa.setStatus('The previous zones do not fit this image: rescan.'); }
}

/* A vertebra left out of the result, or put back. (The last one stays.) */
function level(l) {
  const sc = E.e?.sc; if (!sc || locked()) return; const out = new Set(sc.out || []); if (out.has(l)) out.delete(l); else if (counted(sc.rois).length > 1) out.add(l); else return;
  keep(sc); sc.out = out.size ? [...out].sort() : null; change();
}

/* ---- the hand on the image ---- */
/* The polygon: a point for each press, and the line closed on the first of them (or by pressing twice, or
   Enter); then all that is inside is painted. */
const painting = () => E.tool !== 'move', poly = () => painting() && E.shape === 'poly', near = (p, q, d) => Math.hypot(p[0] - q[0], p[1] - q[1]) <= d;
function close() { const sc = E.e.sc, was = snap(sc), pts = E.pts; E.pts = []; if (pts.length > 2 && fillPolygon(sc, pts, HOW[E.tool])) { keep(sc, was); change(); } else sync(); }
function corner(p, d) { const P = E.pts; if (P.length > 2 && (near(p, P[0], d) || near(p, P[P.length - 1], d * 0.5))) close(); else if (!P.length || !near(p, P[P.length - 1], d * 0.3)) { P.push(p); sync(); } }
const point = (ev) => { const b = $('dxEdCur').getBoundingClientRect(), k = $('dxEdCur').width / b.width; return toScan(E.view, E.e.sc, (ev.clientX - b.left) * k, (ev.clientY - b.top) * k); };
const reach = (ev) => (ev.pointerType === 'touch' ? 22 : 11) * (devicePixelRatio || 1) / E.view.s;
const locked = () => !E.e?.sc?.zones || !!E.e.loose || dxa.isScanning();
function down(ev) {
  if (!E.view || locked() || ev.button > 0) return;
  const sc = E.e.sc, p = point(ev), was = snap(sc); ev.preventDefault();
  if (E.tool === 'move') { const g = gripAt(sc, p, reach(ev)); if (!g) return; E.drag = { id: g.id, from: p, was, off: g.body ? [0, 0] : [g.at[0] - p[0], g.at[1] - p[1]] }; E.hot = g.id; }
  else if (poly()) { E.at = p; corner(p, reach(ev)); return; }
  else { E.drag = { last: p, was, did: brush(sc, p[0], p[1], E.rad, HOW[E.tool]) }; if (E.drag.did) edited(sc); }
  $('dxEdCur').setPointerCapture(ev.pointerId); E.at = p; soon();
}
function move(ev) {
  if (!E.view || !E.e) return;
  const sc = E.e.sc, p = point(ev), d = E.drag, cv = $('dxEdCur'); E.at = p;
  if (!d) { E.hot = E.tool === 'move' && !locked() ? gripAt(sc, p, reach(ev)) : null; const g = E.hot; E.hot = g?.id || null; cv.style.cursor = locked() ? 'default' : poly() ? 'crosshair' : painting() ? 'none' : !g ? 'default' : g.line === 'h' ? 'ns-resize' : g.line === 'v' ? 'ew-resize' : g.id === 'turn' ? 'grab' : 'move'; soon(); return; }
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
  const k = Math.min(devicePixelRatio || 1, 2), zones = dxa.D.showRois, paint = painting(), ink = E.tool === 'inc' ? '#46e282' : E.tool === 'exc' ? '#ff5a46' : '#ffffff';
  const one = (id, st, o) => { const c = $(id), g = c.getContext('2d'), v = place(st.sc, c.width, c.height); g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height); drawStudy(g, st.sc, v, { zones, k, ...o }); return v; };
  E.view = one('dxEdCur', q, { grips: !paint && !locked(), hot: E.hot, strong: paint, cut: E.cut });
  if (poly() && E.pts.length) {
    const g = $('dxEdCur').getContext('2d'), P = E.pts.map((p) => toScreen(E.view, q.sc, ...p)), to = E.at && toScreen(E.view, q.sc, ...E.at), shut = P.length > 2 && E.at && near(E.at, E.pts[0], 11 * (devicePixelRatio || 1) / E.view.s);
    g.save(); g.lineJoin = 'round'; g.beginPath(); P.forEach((p, i) => (i ? g.lineTo(...p) : g.moveTo(...p))); if (to && !shut) g.lineTo(...to); g.globalAlpha = 0.22; g.fillStyle = ink; g.fill(); g.globalAlpha = 1; g.lineWidth = 1.6 * k; g.strokeStyle = ink; if (shut) g.closePath(); g.stroke();
    if (to && !shut && P.length > 1) { g.setLineDash([4 * k, 4 * k]); g.globalAlpha = 0.6; g.beginPath(); g.moveTo(...to); g.lineTo(...P[0]); g.stroke(); g.setLineDash([]); g.globalAlpha = 1; }
    P.forEach((p, i) => { const r = (i ? 3 : shut ? 7 : 5) * k; g.beginPath(); g.arc(...p, r, 0, 7); g.fillStyle = i ? '#fff' : ink; g.fill(); g.lineWidth = 1.3 * k; g.strokeStyle = i ? '#10201a' : '#fff'; g.stroke(); }); g.restore();
  } else if (paint && !poly() && E.at && !locked()) { const g = $('dxEdCur').getContext('2d'), [x, y] = toScreen(E.view, q.sc, ...E.at); g.lineWidth = 1.5 * k; g.strokeStyle = ink; g.beginPath(); g.arc(x, y, (E.rad + 0.25) * E.view.s, 0, 7); g.stroke(); }
  if (!quick && E.prev && E.p) one('dxEdPrev', E.p, {});
}
const pc = (v, d = 1) => `${v > 0 ? '+' : ''}${v.toFixed(d)}`, mark = (ok) => `<i class="${ok ? 'ok' : 'no'}">${ok ? '&#10003;' : '&#10005;'}</i>`;
function side() {
  const el = $('dxEdSide'), q = E.e, sc = q.sc, p = E.p; E.cut = cutOff(sc, sc.bmdMap);
  const again = canRescan(q), cut = E.cut.length ? `<div class="dxed-cut">${E.cut.map((c) => `<div>${c.text}</div>`).join('')}${again ? '<button type="button" data-dx="rescan">Rescan</button>' : ''}</div>` : '';
  let body = '';
  const spine = sc.region === 'spine', one = counted(sc.rois || []).length < 2, who = q.sex ? q : dxa.D, odd = spine ? oddLevels(sc.rois || [], who.sex, who.age) : null;
  const name = (r) => (spine && r.zone ? `<button type="button" class="dxed-lv${r.out ? '' : ' on'}" data-lv="${r.label}" ${locked() || (one && !r.out) ? 'disabled' : ''} aria-pressed="${!r.out}" title="${r.out ? 'Count' : 'Leave out'} ${r.label}"><i></i>${r.label}</button>` : NAME[r.label] || r.label);
  const step = odd && !one ? `<div>${mark(!odd.odd.length)}<span>Levels within 1.0 T</span><b>${odd.odd.length ? odd.odd.join(', ') + ' ' : ''}${odd.most.toFixed(1)}</b></div>` : '';
  if (!sc.rois?.length) body = '<div class="dxed-v no">No zones</div>';
  else if (p) {
    const c = judge(sc, p.sc, who.sex, who.age), t = c.rows.find((r) => r.sum), l = lscFor(sc.region, dxa.D.precision), h = t && changeVs(p.sc.rois.length ? t.bmdPrev : 0, t.bmdCur, l);
    body = `<div class="dxed-v ${c.ok ? 'ok' : 'no'}" id="dxEdVerdict"><b>${c.ok ? 'Comparable' : 'Not comparable'}</b><span>${c.ok ? `with ${fmtDate(p.when)}` : c.fix[0]}</span></div>`
      + `<table class="dxed-t cmp" id="dxEdTable"><tr><th>Zone</th><th>Length<small>&plusmn;${LIMIT.len} px</small></th><th>Area<small>&plusmn;${LIMIT.area} %</small></th><th>BMD<small>g/cm²</small></th><th>Change<small>%</small></th></tr>`
      // (a level that is not compared keeps its place among the others)
      + (spine ? [...c.rows.filter((r) => !r.sum), ...sc.rois.filter((r) => !c.rows.some((w) => w.label === r.label)).map((r) => ({ label: r.label, alone: r }))].sort((a, b) => a.label.localeCompare(b.label)).concat(c.rows.filter((r) => r.sum)) : c.rows).map((r) => (r.alone ? `<tr class="out"><td>${name(r.alone)}</td><td>&ndash;</td><td>&ndash;</td><td>${r.alone.bmd.toFixed(3)}</td><td>&ndash;</td></tr>` : `<tr class="${r.sum ? 'sum' : ''}"><td>${r.sum ? NAME[r.label] || r.label : name(sc.rois.find((w) => w.label === r.label) || r)}</td><td class="${r.lenOk ? 'ok' : 'no'}">${r.len == null ? '&ndash;' : pc(r.len, 0)}</td><td class="${r.areaOk ? 'ok' : 'no'}">${pc(r.area)}</td><td>${r.bmdCur.toFixed(3)}</td><td>${pc(r.bmd)}</td></tr>`)).join('') + '</table>'
      + `<div class="dxed-c">${c.checks.map((k) => `<div>${mark(k.ok)}<span>${k.label}</span><b>${k.value}</b></div>`).join('')}${step}`
      + (t ? `<div class="lsc"><i>&Delta;</i><span>${pc(h.d, 3)} g/cm² <small>LSC ${l.abs != null ? l.abs.toFixed(3) : l.pct + ' %'}</small></span><b>${h.sig ? 'exceeds LSC' : 'within LSC'}</b></div>` : '') + '</div>';
  } else {
    const sum = spine ? score({ ...sc }, who) : null;
    body = `<table class="dxed-t" id="dxEdTable"><tr><th>Zone</th><th>Area<small>cm²</small></th><th>BMD<small>g/cm²</small></th><th>T</th></tr>`
      + sc.rois.slice().sort((a, b) => a.label.localeCompare(b.label)).map((r) => `<tr class="${r.out ? 'out' : ''}"><td>${name(r)}</td><td>${r.area.toFixed(1)}</td><td>${r.bmd.toFixed(3)}</td><td class="${odd?.odd.includes(r.label) ? 'no' : ''}">${scores(r.bmd, r.site, who.sex, who.age).T.toFixed(1)}</td></tr>`).join('')
      + (spine ? `<tr class="sum"><td>${sum.span}</td><td>${sum.areaT.toFixed(1)}</td><td>${sum.mean.toFixed(3)}</td><td>${sum.T.toFixed(1)}</td></tr>` : '') + '</table>';
    const hand = Math.max(0, ...counted(sc.rois).map((r) => r.hand || 0)); body += `<div class="dxed-c"><div>${mark(hand <= LIMIT.hand)}<span>Painted by hand</span><b>${(100 * hand).toFixed(1)} %</b></div>${step}</div>`;
  }
  el.innerHTML = cut + body;
}
function sync() {
  if (!E.e || !root) return;
  const sc = E.e.sc, lock = locked();
  for (const b of root.querySelectorAll('[data-t]')) { b.classList.toggle('on', b.dataset.t === E.tool); b.disabled = lock; }
  for (const b of root.querySelectorAll('[data-s]')) { b.classList.toggle('on', painting() && b.dataset.s === E.shape); b.disabled = lock; }
  $('dxEdRadV').textContent = `${(E.rad * 2 * sc.px * 10).toFixed(0)} mm`; $('dxEdSize').classList.toggle('off', !painting() || poly());
  const on = (a, v) => { root.querySelector(`[data-a="${a}"]`).disabled = !v; };
  on('undo', E.pts.length || sc.undo?.length); on('redo', sc.redo?.length); on('clear', !lock && sc.paint?.some(Boolean)); on('copy', E.p && !lock); on('prev', E.p);
  $('dxEdPrevSeg').hidden = !E.p; root.querySelector('[data-a="prev"]').classList.toggle('on', E.prev); $('dxEdRescan').disabled = !canRescan(E.e);
  const cap = (q, t) => `<b>${t}</b> ${fmtDate(q.when)} &middot; ${Number(q.age).toFixed(0)} y`;
  $('dxEdCap').innerHTML = cap(E.e, E.e.prior ? 'Previous scan' : E.e.regionLabel); if (E.p) $('dxEdPrevCap').innerHTML = cap(E.p, 'Previous');
  side(); draw();
}
function open() {
  build(); if (!root) return false;
  const q = shown(); if (!q?.sc?.bmdMap) return false;
  if (E.e !== q) { E.drag = null; E.hot = null; E.at = null; E.pts = []; }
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
