/* MRI FILM: pictures at the screen's own resolution. An MR image is the point of the film, and the
   8-bit layer would blur a microbleed away, so the images and k-space are drawn on canvases of their
   own, placed in the 8-bit layer's coordinates over the 3D view and under the 8-bit layer (whose
   frames, marks and arrows stay on top). Each panel is kept by a key and hidden on the first frame
   no step draws it (as the surgical films' monitor inset). Never fill the 8-bit layer under one. */
const DARK = '#04060a';

export function hires(api) {
  const { px } = api, pool = new Map();
  api.onDispose(() => { for (const p of pool.values()) p.cv.remove(); pool.clear(); });

  function slot(key) {
    const host = px.cv.parentElement;
    let p = pool.get(key);
    if (!p || p.cv.parentElement !== host) {
      const cv = document.createElement('canvas'); cv.className = 'anim-hires';
      host.insertBefore(cv, px.cv);
      p = { cv, n: 0 }; pool.set(key, p);
    }
    return p;
  }
  /* A panel at box [x, y, w, h] (8-bit pixels): paint(g, W, H) draws it at device pixels. */
  function panel(key, box, paint, { a = 1 } = {}) {
    if (!px.cv.parentElement || a <= 0.01) return;
    const p = slot(key), k = px.cv.clientHeight / px.H, dpr = devicePixelRatio || 1;
    const [x, y, w, h] = box, W = Math.max(1, Math.round(w * k * dpr)), H = Math.max(1, Math.round(h * k * dpr));
    if (p.cv.width !== W || p.cv.height !== H) { p.cv.width = W; p.cv.height = H; }
    Object.assign(p.cv.style, { left: `${x * k}px`, top: `${y * k}px`, width: `${w * k}px`, height: `${h * k}px`, opacity: a, display: 'block' });
    const g = p.cv.getContext('2d');
    g.setTransform(1, 0, 0, 1, 0, 0);
    paint(g, W, H);
    const f = ++p.n;
    requestAnimationFrame(() => requestAnimationFrame(() => { if (f === p.n) p.cv.style.display = 'none'; }));
  }
  /* An image (a canvas or image element) into the box, its crop [sx, sy, sw, sh] if given; a frame
     round it on the 8-bit layer; the box kept out of the caption's way. */
  function image(key, src, box, { a = 1, crop = null, smooth = true, frame = 'dkgrey', bg = DARK, keep = true, over = null } = {}) {
    panel(key, box, (g, W, H) => {
      g.fillStyle = bg; g.fillRect(0, 0, W, H);
      g.imageSmoothingEnabled = smooth; g.imageSmoothingQuality = 'high';
      const [sx, sy, sw, sh] = crop || [0, 0, src.width, src.height];
      g.drawImage(src, sx, sy, sw, sh, 0, 0, W, H);
      over?.(g, W, H);
    }, { a });
    if (frame) px.frame(Math.round(box[0]) - 1, Math.round(box[1]) - 1, Math.round(box[2]) + 2, Math.round(box[3]) + 2, frame, a);
    if (keep) api.keepOut([box[0] - 1, box[1] - 1, box[2] + 2, box[3] + 2]);
  }
  return { panel, image };
}

/* A float picture (n x m) as a canvas through a window lo..hi (gamma: <1 lifts the darks), cached on
   the canvas given. rgb(v) may colour it ([r, g, b] 0..255 from v 0..1). */
export function greyCanvas(vals, w, h, { lo = 0, hi = 1, gamma = 1, rgb = null, cv = null } = {}) {
  cv = cv || document.createElement('canvas');
  if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
  const g = cv.getContext('2d'), id = g.createImageData(w, h), d = id.data, s = 1 / (hi - lo || 1);
  for (let i = 0; i < w * h; i++) {
    let v = Math.max(0, Math.min(1, (vals[i] - lo) * s));
    if (gamma !== 1) v = v ** gamma;
    if (rgb) { const c = rgb(v); d[i * 4] = c[0]; d[i * 4 + 1] = c[1]; d[i * 4 + 2] = c[2]; }
    else d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = Math.round(v * 255);
    d[i * 4 + 3] = 255;
  }
  g.putImageData(id, 0, 0);
  return cv;
}
// a level of a float array (for windowing): its q-th quantile from every 7th value
export function quantile(vals, q) {
  const s = []; for (let i = 0; i < vals.length; i += 7) s.push(vals[i]);
  s.sort((a, b) => a - b); return s[Math.floor(q * (s.length - 1))];
}

/* n panels of aspect ar (h / w) laid out to be as large as fit: in a row on a wide screen, in a
   column or a grid on a tall one. top / below: rows kept clear above and under (the caption's).
   Returns their boxes, left to right then down, centred. */
export function layout(px, n, { ar = 1, top = 12, below = 58, gap = 6, side = 8, max = 999, cols: force = null } = {}) {
  let best = null;
  for (let cols = 1; cols <= n; cols++) {
    if (force && cols !== force) continue;
    const rows = Math.ceil(n / cols);
    const w = Math.min(max, (px.W - 2 * side - (cols - 1) * gap) / cols, ((px.H - top - below - (rows - 1) * gap) / rows) / ar);
    if (!best || w > best.w) best = { cols, rows, w };
  }
  const { cols, rows } = best, w = Math.floor(best.w), h = Math.floor(w * ar);
  const x0 = Math.round((px.W - (cols * w + (cols - 1) * gap)) / 2), y0 = Math.round(top + Math.max(0, (px.H - top - below - (rows * h + (rows - 1) * gap)) / 2));
  return Array.from({ length: n }, (_, i) => {
    const r = Math.floor(i / cols), c = i % cols, inRow = Math.min(cols, n - r * cols);
    const off = Math.round(((cols - inRow) * (w + gap)) / 2);                      // a short last row, centred
    return [x0 + off + c * (w + gap), y0 + r * (h + gap), w, h];
  });
}
// a label centred over a box
export function title(px, b, str, c = 'grey', a = 1) { px.text(str, b[0] + b[2] / 2, b[1] - 7, c, a, 1, 'center'); }
