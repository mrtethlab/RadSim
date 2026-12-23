/* A WINDOW FLOATING OVER THE ROOM (the fluoroscopy monitors and control panel, the contrast
   injector): moved by its bar, kept inside its parent, its place remembered on this machine.

   win: the window; bar: its title bar; key: where its place is stored; size: false for a window
   that is not resized. Returns { state (what was stored, or null),
   save(more: anything else to keep), inside() (back into its parent) }. */
export function floatWin(win, bar, key, { size = true } = {}) {
  let state = null, extra = {};
  try { state = JSON.parse(localStorage.getItem(key) || 'null'); } catch (_) { /* per-viewer convenience only */ }
  if (state) {
    if (size && state.w) { win.style.width = state.w; win.style.height = state.h; }
    if (state.l) Object.assign(win.style, { left: state.l, top: state.t, right: 'auto', bottom: 'auto' });
  }
  const save = (more) => {
    Object.assign(extra, more);
    try { localStorage.setItem(key, JSON.stringify({ ...extra, w: win.style.width, h: win.style.height, l: win.style.left || null, t: win.style.top || null })); } catch (_) { /* fine without it */ }
  };
  // (its parent may be smaller than when the place was stored)
  const inside = () => {
    const p = win.parentElement?.getBoundingClientRect(), r = win.getBoundingClientRect(); if (!p?.width || !r.width || !win.style.left) return;
    win.style.left = Math.max(0, Math.min(p.width - Math.min(r.width, p.width), parseFloat(win.style.left))) + 'px';
    win.style.top = Math.max(0, Math.min(p.height - 24, parseFloat(win.style.top))) + 'px';
  };
  bar?.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button')) return;
    const p = win.parentElement.getBoundingClientRect(), r = win.getBoundingClientRect(), ox = e.clientX - r.left, oy = e.clientY - r.top;
    try { bar.setPointerCapture(e.pointerId); } catch (_) { /* capture is a nicety */ }
    const mv = (ev) => {
      Object.assign(win.style, { left: Math.max(0, Math.min(p.width - r.width, ev.clientX - p.left - ox)) + 'px', top: Math.max(0, Math.min(p.height - 24, ev.clientY - p.top - oy)) + 'px', right: 'auto', bottom: 'auto' });
    };
    const up = () => { bar.removeEventListener('pointermove', mv); save(); };
    bar.addEventListener('pointermove', mv);
    bar.addEventListener('pointerup', up, { once: true });
    bar.addEventListener('pointercancel', up, { once: true });
  });
  return { state, save, inside };
}
