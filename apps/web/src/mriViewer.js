/* ============================================================================
   THE IMAGE VIEWER: the series that have been acquired, one to four at a time, each with its
   window, its slice and its burned-in text; and the same slice as CT would show it beside it.
   Wheel: through the slices. Drag: window (across) and level (up and down).
   ============================================================================ */
import { edgeLetter, orientText, project, sliceCentre } from './core/mrGeom.js';
import { CT_WINDOW } from './core/mrAsCT.js';
import { want, windowOf, autoWindow, paint, ctOf, onSlice } from './mriSeries.js';

export function makeViewer(root, info) {
  // info: () => ({ series: [...], patient, exam })
  root.innerHTML = `<div class="mrv-strip" role="listbox" aria-label="Series"></div>
    <div class="mrv-bar"><div class="mrseg mrv-lay" role="group" aria-label="Layout"><button data-n="1" class="on" type="button">1</button><button data-n="2" type="button">2</button><button data-n="4" type="button">4</button></div>
      <button class="mrtgl mrv-ct" type="button" title="The same slice as CT would show it">CT | MR</button><button class="mrtgl mrv-lines on" type="button">Reference lines</button><button class="mrtgl mrv-auto" type="button">Auto window</button><div class="mrseg mrv-sets"></div></div>
    <div class="mrv-grid"></div><div class="mrv-none">NO IMAGES ACQUIRED</div>`;
  const q = (s) => root.querySelector(s), strip = q('.mrv-strip'), grid = q('.mrv-grid'), sets = q('.mrv-sets');
  const V = { n: 1, act: 0, ct: false, lines: true, panes: [{}, {}, {}, {}], open: false }; let raf = 0, els = [];

  function build() {
    const n = V.ct ? 2 : V.n; grid.className = 'mrv-grid g' + n; grid.innerHTML = ''; els = [];
    for (let k = 0; k < n; k++) {
      const d = document.createElement('div'); d.className = 'mrv-pane'; d.innerHTML = '<canvas></canvas><input class="mrv-sl" type="range" min="0" max="0" value="0" aria-label="Slice">'; grid.appendChild(d); const c = d.querySelector('canvas'), sl = d.querySelector('input'); els.push({ d, c, sl }); const pane = () => V.panes[V.ct ? 0 : k];
      const go = (i) => { const P = pane(); if (!P.s) return; P.i = Math.max(0, Math.min(P.s.count - 1, i)); P.s.at = P.i; near(P); draw(); };
      d.addEventListener('pointerdown', () => { if (!V.ct && V.act !== k) { V.act = k; bar(); draw(); } }); sl.addEventListener('input', () => go(+sl.value)); c.addEventListener('wheel', (e) => { e.preventDefault(); go((pane().i || 0) + Math.sign(e.deltaY)); }, { passive: false });
      let at = null; c.addEventListener('pointerdown', (e) => { const P = pane(); if (!P.s || V.ct && k === 1) return; const w = windowOf(P.s, P.v); if (!w) return; at = { x: e.clientX, y: e.clientY, w: { ...w } }; try { c.setPointerCapture(e.pointerId); } catch { /* a synthetic pointer */ } });
      c.addEventListener('pointermove', (e) => { if (!at) return; const P = pane(), W = (P.s.win = P.s.win || {}), f = Math.exp((e.clientX - at.x) / 160); W[P.v] = { w: Math.max(1e-4, at.w.w * f), l: at.w.l + at.w.w * (e.clientY - at.y) / 260 }; draw(); });
      const up = () => { at = null; }; c.addEventListener('pointerup', up); c.addEventListener('pointercancel', up); c.addEventListener('dblclick', () => { const P = pane(); if (P.s) { P.s.win[P.v] = autoWindow(P.s, P.v); draw(); } });
    }
    bar(); draw();
  }
  function near(P) { if (!P.s) return; want(P.s, P.i, 20); for (let k = 1; k <= 6; k++) { want(P.s, P.i + k, 12 - k); want(P.s, P.i - k, 12 - k); } }
  function show(s, k = V.act) { const P = V.panes[k]; P.s = s; P.v = Math.min(P.v || 0, s.sets.length - 1); if (s.kind === '2d' && s.p.type === 'epi' && s.sets.length > 2) P.v = s.sets.length - 2; else P.v = 0; P.i = Math.min(s.count - 1, s.at); near(P); bar(); draw(); strips(); }
  function bar() {
    root.querySelectorAll('.mrv-lay button').forEach((b) => b.classList.toggle('on', +b.dataset.n === V.n && !V.ct)); q('.mrv-ct').classList.toggle('on', V.ct); q('.mrv-lines').classList.toggle('on', V.lines);
    const P = V.panes[V.ct ? 0 : V.act], s = P.s; sets.innerHTML = s && s.sets.length > 1 ? s.sets.map((x, i) => `<button type="button" data-v="${i}" class="${i === P.v ? 'on' : ''}">${x.name}</button>`).join('') : '';
    els.forEach((e, k) => e.d.classList.toggle('act', !V.ct && V.n > 1 && k === V.act));
  }
  function strips() {
    const { series } = info(), cur = new Set((V.ct ? [V.panes[0]] : V.panes.slice(0, V.n)).map((p) => p.s)); q('.mrv-none').hidden = series.length > 0; grid.style.visibility = series.length ? '' : 'hidden';
    if (strip.childElementCount !== series.length) { strip.innerHTML = ''; for (const s of series) { const b = document.createElement('button'); b.type = 'button'; b.innerHTML = '<canvas width="112" height="112"></canvas><span></span>'; b.addEventListener('click', () => show(s)); strip.appendChild(b); } }
    series.forEach((s, i) => { const b = strip.children[i], c = b.querySelector('canvas'), im = s.sets[0].im[s.kind === 'mip' ? 1 : s.count >> 1]; b.classList.toggle('on', cur.has(s)); b.querySelector('span').textContent = s.name; b.title = s.name; if (im && !b.dataset.ok) { const w = windowOf(s, 0); if (w) { paint(c.getContext('2d'), im, w, 0, 0, 112); b.dataset.ok = 1; } } });
  }
  function draw() { if (!V.open || raf) return; raf = requestAnimationFrame(() => { raf = 0; els.forEach(one); }); }
  function one(e, k) {
    const P = V.panes[V.ct ? 0 : k], { c, sl, d } = e, dpr = Math.min(2, window.devicePixelRatio || 1), W = c.clientWidth, H = c.clientHeight; if (!W || !H) return; if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); }
    const g = c.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.fillStyle = '#000'; g.fillRect(0, 0, W, H); const s = P.s; sl.style.visibility = s && s.count > 1 ? '' : 'hidden'; if (!s) return; sl.max = s.count - 1; if (+sl.value !== P.i) sl.value = P.i;
    const size = Math.min(W, H), x = (W - size) / 2, y = (H - size) / 2, ct = V.ct && k === 1, fs = Math.max(10, Math.min(13, size / 34)), T = (t, px, py, al = 'left', col = '#dfe8f0') => { g.textAlign = al; g.fillStyle = 'rgba(0,0,0,.85)'; g.fillText(t, px + 1, py + 1); g.fillStyle = col; g.fillText(t, px, py); };
    let ok = false, win = null; if (ct) { const h = ctOf(s, P.i); win = CT_WINDOW[s.model]; if (h.im) { paint(g, h.im, win, x, y, size); ok = true; } } else { const im = s.sets[P.v].im[P.i]; win = windowOf(s, P.v); if (im && win) { paint(g, im, win, x, y, size); ok = true; } else want(s, P.i, 20); }
    g.font = `${fs}px "Share Tech Mono", monospace`; g.textBaseline = 'top'; if (!ok) { T('RECONSTRUCTING', W / 2, H / 2, 'center', '#7f8c99'); }
    const { patient: pt } = info(), p = s.p, L = fs * 1.28, tl = [pt.name, pt.tag, `ID ${pt.id}`], tr = ct ? ['CT, the same slice', '120 kV', `${Math.max(1, s.st.thk)} mm`] : [s.name, s.kind === 'mip' ? 'Maximum intensity projection' : `TR ${+p.tr.toFixed(1)}  TE ${p.echoes ? p.echoes[P.v] : +p.te.toFixed(2)}${p.ti ? '  TI ' + p.ti : ''}`, s.sets[P.v].name || `${s.b0} T`]; tl.forEach((t, i) => T(t, 8, 8 + i * L)); tr.forEach((t, i) => T(t, W - 8, 8 + i * L, 'right', ct && !i ? '#ffb23e' : undefined));
    const cc = sliceCentre(s.st, P.i), n = s.st.n, a = n.map(Math.abs), ax = a.indexOf(Math.max(...a)), pos = `${'RAF'[ax] && (cc[ax] >= 0 ? 'LPH' : 'RAF')[ax]}${Math.abs(cc[ax]).toFixed(1)}`; const bl = s.kind === 'mip' ? [`${P.i + 1} / ${s.count}`] : [`${P.i + 1} / ${s.count}   ${pos}`, orientText(s.st)]; bl.forEach((t, i) => T(t, 8, H - 8 - (bl.length - i) * L)); const f = (v) => Math.round(v * (s.sets[P.v].adc ? 1 : s.unit || 1000)); if (win) T(ct ? `W ${win.w}  L ${win.l} HU` : `W ${f(win.w)}  L ${f(win.l)}`, W - 8, H - 8 - L, 'right');
    if (s.kind !== 'mip') { g.textBaseline = 'middle'; T(edgeLetter(s.st.r.map((v) => -v)), x + 6, H / 2, 'left', '#35c6d6'); T(edgeLetter(s.st.r), Math.min(x + size - 6, W - 26), H / 2, 'right', '#35c6d6'); T(edgeLetter(s.st.q.map((v) => -v)), W / 2, y + 8 + fs / 2, 'center', '#35c6d6'); T(edgeLetter(s.st.q), W / 2, y + size - 8 - fs / 2, 'center', '#35c6d6'); g.textBaseline = 'top'; }
    // where the active pane's slice cuts this one
    if (V.lines && !V.ct && V.n > 1 && k !== V.act) { const A = V.panes[V.act]; if (A.s && A.s.kind !== 'mip' && s.kind !== 'mip') { const one_ = { ...A.s.st, c: sliceCentre(A.s.st, A.i), slices: 1 }, r = project(one_, { ...s.st, c: sliceCentre(s.st, P.i) }, A.s.fov); if (r.kind === 'lines') { const k2 = size / s.fov, [u0, v0, u1, v1] = r.lines[0]; g.save(); g.beginPath(); g.rect(x, y, size, size); g.clip(); g.strokeStyle = '#ffb23e'; g.lineWidth = 1.2; g.beginPath(); g.moveTo(x + size / 2 + u0 * k2, y + size / 2 + v0 * k2); g.lineTo(x + size / 2 + u1 * k2, y + size / 2 + v1 * k2); g.stroke(); g.restore(); } } }
    d.dataset.ready = ok ? 1 : 0;
  }
  root.querySelectorAll('.mrv-lay button').forEach((b) => b.addEventListener('click', () => { V.n = +b.dataset.n; V.ct = false; V.act = Math.min(V.act, V.n - 1); const { series } = info(); for (let k = 0; k < V.n; k++) if (!V.panes[k].s && series.length) { const s = series.filter((x) => !V.panes.some((p) => p.s === x)).at(-1) || series.at(-1); V.panes[k].s = s; V.panes[k].i = s.at; V.panes[k].v = 0; near(V.panes[k]); } build(); strips(); }));
  q('.mrv-ct').addEventListener('click', () => { V.ct = !V.ct; if (V.ct && V.act) V.panes[0] = { ...V.panes[V.act] }; V.act = 0; build(); strips(); }); q('.mrv-lines').addEventListener('click', () => { V.lines = !V.lines; bar(); draw(); }); q('.mrv-auto').addEventListener('click', () => { const P = V.panes[V.act]; if (P.s) { (P.s.win = P.s.win || {})[P.v] = autoWindow(P.s, P.v); draw(); } });
  sets.addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; V.panes[V.ct ? 0 : V.act].v = +b.dataset.v; bar(); draw(); });
  onSlice((s, i) => { if (!V.open) return; if (V.panes.some((p) => p.s === s && Math.abs(p.i - i) < 2)) draw(); if (i === s.count >> 1 || s.kind === 'mip') strips(); }); new ResizeObserver(() => draw()).observe(grid); build();
  return { V, show, open(on) { V.open = on; if (on) { const { series } = info(); if (!V.panes[0].s && series.length) show(series.at(-1), 0); strips(); draw(); } }, refresh() { if (V.open) { strips(); draw(); } }, clear() { V.panes = [{}, {}, {}, {}]; V.act = 0; V.ct = false; V.n = 1; strip.innerHTML = ''; build(); strips(); }, key(e) { const d = { ArrowUp: -1, ArrowLeft: -1, ArrowDown: 1, ArrowRight: 1 }[e.key]; const P = V.panes[V.ct ? 0 : V.act]; if (!d || !P.s || e.target.matches('input:not([type=range]),select')) return false; P.i = Math.max(0, Math.min(P.s.count - 1, P.i + d)); P.s.at = P.i; near(P); draw(); return true; } };
}
