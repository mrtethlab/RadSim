/* Pictures for the films: clinical images made as canvases, laid out, and shown at the screen's own
   resolution (PixelLayer.picture) with their frame and label on the 8-bit layer over them. */

/* A float picture (w x h) as a canvas through a window lo..hi (gamma: <1 lifts the darks), cached on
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
/* A canvas to paint again and again, a pixel at a time: paint(f) with f(i) a grey 0..1, or an
   [r, g, b] 0..255; null leaves the pixel clear. */
export function painter() {
  const cv = document.createElement('canvas'), g = cv.getContext('2d');
  let id = null;
  return (w, h, f) => {
    if (!id || cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; id = g.createImageData(w, h); }
    const d = id.data;
    for (let i = 0, o = 0; i < w * h; i++, o += 4) {
      const v = f(i);
      if (v == null) { d[o + 3] = 0; continue; }
      if (typeof v === 'number') d[o] = d[o + 1] = d[o + 2] = v * 255; else { d[o] = v[0]; d[o + 1] = v[1]; d[o + 2] = v[2]; }
      d[o + 3] = 255;
    }
    g.putImageData(id, 0, 0);
    return cv;
  };
}
// a level of a float array (for windowing): its q-th quantile from every 7th value
export function quantile(vals, q) {
  const s = []; for (let i = 0; i < vals.length; i += 7) s.push(vals[i]);
  s.sort((a, b) => a - b); return s[Math.floor(q * (s.length - 1))];
}

/* n panels of aspect ar (h / w) laid out to be as large as fit: in a row on a wide screen, in a
   column or a grid on a tall one. top / below: rows kept clear above and under (the caption's).
   Returns their boxes, left to right then down, centred. */
export function layout(px, n, { ar = 1, top = 12, below = 58, gap = 6, row = 12, side = 8, max = 999, cols: force = null } = {}) {   // row: between rows, room for the labels
  let best = null;
  for (let cols = 1; cols <= n; cols++) {
    if (force && cols !== force) continue;
    const rows = Math.ceil(n / cols);
    const w = Math.min(max, (px.W - 2 * side - (cols - 1) * gap) / cols, ((px.H - top - below - (rows - 1) * row) / rows) / ar);
    if (!best || w > best.w) best = { cols, rows, w };
  }
  const { cols, rows } = best, w = Math.floor(best.w), h = Math.floor(w * ar);
  const x0 = Math.round((px.W - (cols * w + (cols - 1) * gap)) / 2), y0 = Math.round(top + Math.max(0, (px.H - top - below - (rows * h + (rows - 1) * row)) / 2));
  return Array.from({ length: n }, (_, i) => {
    const r = Math.floor(i / cols), c = i % cols, inRow = Math.min(cols, n - r * cols);
    const off = Math.round(((cols - inRow) * (w + gap)) / 2);                      // a short last row, centred
    return [x0 + off + c * (w + gap), y0 + r * (h + row), w, h];
  });
}
// a label centred over a box
export function title(px, b, str, c = 'grey', a = 1) { px.text(str, b[0] + b[2] / 2, b[1] - 7, c, a, 1, 'center'); }

// a picture in its box: framed, named above, and kept clear of the caption
export function show(api, src, b, { label = null, c = 'grey', a = 1, frame = 'dkgrey', crop = null, smooth = true, clip = null } = {}) {
  const { px } = api;
  px.picture(src, b[0], b[1], b[2], b[3], { a, crop, smooth, clip });
  if (frame) px.frame(b[0] - 1, b[1] - 1, b[2] + 2, b[3] + 2, frame, a);
  if (label) title(px, b, label, c, a);
  api.keepOut([b[0] - 1, b[1] - (label ? 8 : 1), b[2] + 2, b[3] + (label ? 9 : 2)]);
}
/* Point at a place on a shown picture: box [x, y, w, h] in fractions of the picture. */
export function point(api, b, f, t, c = 'yellow') {
  api.mark([b[0] + f[0] * b[2], b[1] + f[1] * b[3], f[2] * b[2], f[3] * b[3]], c, t);
}
/* A baked set of pictures (a scripts/build-anim-*.mjs sheet): { file, cols, w, h, tiles: { name: index } }
   per group in the manifest. tile(group, name) is its canvas, made once. only: just these groups. */
export async function loadSheets(manifest, only = null) {
  const base = import.meta.env.BASE_URL + 'anim/', man = await (await fetch(base + manifest)).json(), im = {}, cv = new Map();
  for (const e of Object.values(man)) if (e.n) { e.w = e.w || e.n; e.h = e.h || e.n; }            // (the MRI film's are square)
  await Promise.all(Object.entries(man).filter(([g]) => !only || only.includes(g)).map(async ([g, e]) => { const i = new Image(); i.src = base + e.file; await i.decode(); im[g] = i; }));
  const tile = (g, name) => {
    const key = g + '/' + name; let c = cv.get(key);
    if (!c) {
      const e = man[g], k = e.tiles[name]; if (k == null) throw new Error(`no picture ${key}`);
      c = document.createElement('canvas'); c.width = e.w; c.height = e.h;
      c.getContext('2d').drawImage(im[g], (k % e.cols) * e.w, Math.floor(k / e.cols) * e.h, e.w, e.h, 0, 0, e.w, e.h);
      cv.set(key, c);
    }
    return c;
  };
  const greys = (g, name) => { const c = tile(g, name), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; return Float32Array.from({ length: c.width * c.height }, (_, i) => d[i * 4] / 255); };
  return { man, tile, greys, ar: (g) => man[g].h / man[g].w };
}

/* A fluoroscopy frame (n x n, 0..1, negative outside the field) onto a canvas. A round field is cut as a
   true circle at three times the resolution: cut by the pixel, its edge shows as steps when enlarged. */
export function roundOf(lum, n) {
  const m = Math.floor(n / 2), on = (x, y) => lum[Math.round(y) * n + Math.round(x)] >= 0;
  if (on(0, 0) || on(n - 1, 0) || !on(m, m)) return 0;
  let x0 = 0; while (!on(x0, m)) x0++;
  const R = n / 2 - x0, c = n / 2 - 0.5;
  for (let k = 0; k < 16; k++) { const a = k * Math.PI / 8, u = Math.cos(a), v = Math.sin(a), out = R + 2; if (!on(c + u * (R - 2), c + v * (R - 2)) || (c + u * out >= 0 && c + u * out <= n - 1 && c + v * out >= 0 && c + v * out <= n - 1 && on(c + u * out, c + v * out))) return 0; }
  return R;
}
export function fieldCanvas() {
  const off = document.createElement('canvas'), og = off.getContext('2d'), fine = document.createElement('canvas'), fg = fine.getContext('2d');
  return (lum, n, { tint = null, bg = [4, 6, 9], cool = 0 } = {}) => {
    if (off.width !== n) { off.width = off.height = n; fine.width = fine.height = n * 3; }
    const id = og.createImageData(n, n), d = id.data, R = roundOf(lum, n), c = n / 2 - 0.5;
    for (let k = 0; k < n * n; k++) {
      let v = lum[k];
      if (v < 0 && R) {                                               // just past the edge: the edge's own grey, so the circle cuts through image, not background
        const x = k % n - c, y = Math.floor(k / n) - c, r = Math.hypot(x, y);
        if (r < R + 3) { const q = (R - 1.2) / r; v = lum[Math.round(c + y * q) * n + Math.round(c + x * q)]; }
      }
      const o = k * 4; d[o + 3] = 255;
      if (v < 0) { d[o] = bg[0]; d[o + 1] = bg[1]; d[o + 2] = bg[2]; continue; }
      const g = Math.round(Math.max(0, Math.min(1, v)) * 255);
      d[o] = tint ? g * tint[0] : g; d[o + 1] = tint ? g * tint[1] : g; d[o + 2] = tint ? g * tint[2] : Math.min(255, g + cool);
    }
    og.putImageData(id, 0, 0);
    if (!R) return off;
    const N = n * 3; fg.save(); fg.fillStyle = `rgb(${bg})`; fg.fillRect(0, 0, N, N);
    fg.beginPath(); fg.arc(N / 2, N / 2, (R + 0.2) * 3, 0, Math.PI * 2); fg.clip();
    fg.imageSmoothingEnabled = true; fg.imageSmoothingQuality = 'high'; fg.drawImage(off, 0, 0, N, N); fg.restore();
    return fine;
  };
}
