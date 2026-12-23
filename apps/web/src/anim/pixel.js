/* THE FILMS' 2D LAYER. Small things (atoms, electrons, photons, light, a detector's pixels, the numbers
   a pixel becomes), words, plots, marks and pictures are drawn here, over the 3D view or alone for the
   scenes that are all small things. Coordinates are its own units: 200 rows (more on a narrow screen
   for a step that asks: minW), W columns to fill the frame's width. The canvas under them has k
   pixels to a unit, at least the screen's own, so lines, letters and sprites are sharp. */

// one palette for every film (a warm NES/PICO-8 cast), by name
export const PAL = {
  black: '#000000', ink: '#0d1220', navy: '#1d2b53', plum: '#7e2553', green: '#008751',
  brown: '#ab5236', slate: '#5f574f', grey: '#c2c3c7', white: '#fff1e8', red: '#ff004d',
  orange: '#ffa300', yellow: '#ffec27', lime: '#00e436', blue: '#29adff', lav: '#83769c',
  pink: '#ff77a8', peach: '#ffccaa', teal: '#1a8f8f', cyan: '#7ff6ff', dkred: '#7a1020',
  dkblue: '#0f3a6b', dkgrey: '#33363d', mid: '#83878f', bone: '#e8dcc0', fat: '#d9b26a',
  muscle: '#a8483e', lead: '#6a7380', gold: '#e8b830', violet: '#b06cff',
};

/* Sprites as text: one character a pixel, '.' clear, any other character a palette key from the
   map given. Parsed once. */
const spriteCache = new Map();
export function sprite(rows, map) {
  const key = rows.join('|') + JSON.stringify(map);
  let s = spriteCache.get(key);
  if (!s) {
    const h = rows.length, w = rows[0].length, px = [];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const c = rows[y][x];
      if (c !== '.' && map[c]) px.push(x, y, PAL[map[c]] || map[c]);
    }
    s = { w, h, px };
    spriteCache.set(key, s);
  }
  return s;
}

/* A sprite's picture at four times its pixels: Scale2x twice (a corner is filled where its two
   neighbours agree), so its slopes and curves come out smooth. Kept by its tint. */
const twice = (v, w, h) => {
  const o = new Array(w * h * 4), at = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? null : v[y * w + x]);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const p = at(x, y), a = at(x, y - 1), b = at(x + 1, y), c = at(x - 1, y), d = at(x, y + 1), k = (2 * y) * 2 * w + 2 * x;
    o[k] = c === a && c !== d && a !== b ? a : p; o[k + 1] = a === b && a !== c && b !== d ? b : p;
    o[k + 2 * w] = d === c && d !== b && c !== a ? c : p; o[k + 2 * w + 1] = b === d && b !== a && d !== c ? d : p;
  }
  return o;
};
export function smoothPixels(v, w, h) { return twice(twice(v, w, h), 2 * w, 2 * h); }
function spriteCanvas(s, tint) {
  const m = s.cvs || (s.cvs = new Map()), key = tint || '';
  if (!m.has(key)) {
    const v = new Array(s.w * s.h).fill(null); for (let i = 0; i < s.px.length; i += 3) v[s.px[i + 1] * s.w + s.px[i]] = tint || s.px[i + 2];
    const o = smoothPixels(v, s.w, s.h), W = s.w * 4, cv = document.createElement('canvas'); cv.width = W; cv.height = s.h * 4;
    const g = cv.getContext('2d'); o.forEach((c, i) => { if (c) { g.fillStyle = c; g.fillRect(i % W, Math.floor(i / W), 1, 1); } });
    m.set(key, cv);
  }
  return m.get(key);
}
// a soft disc of one colour, for glows
const glows = new Map();
function glowCanvas(c) {
  if (!glows.has(c)) {
    const cv = document.createElement('canvas'); cv.width = cv.height = 64;
    const g = cv.getContext('2d'), r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    r.addColorStop(0, 'rgba(0,0,0,.95)'); r.addColorStop(0.3, 'rgba(0,0,0,.55)'); r.addColorStop(0.65, 'rgba(0,0,0,.14)'); r.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = r; g.fillRect(0, 0, 64, 64); g.globalCompositeOperation = 'source-in'; g.fillStyle = c; g.fillRect(0, 0, 64, 64);
    glows.set(c, cv);
  }
  return glows.get(c);
}
// is a colour dark (its text then takes no dark edge)?
const darks = new Map();
const isDark = (c) => { if (!darks.has(c)) { const m = /^#(..)(..)(..)$/.exec(c); darks.set(c, !!m && parseInt(m[1], 16) * 0.3 + parseInt(m[2], 16) * 0.59 + parseInt(m[3], 16) * 0.11 < 70); } return darks.get(c); };
const FACE = "'Barlow Condensed', 'Arial Narrow', sans-serif";
// the layer's face, before a film draws with it (a canvas does not wait for a font)
export const loadFace = () => Promise.all([document.fonts?.load(`600 24px ${FACE}`)]).catch(() => {});

export const INK = 6;
export class PixelLayer {
  constructor(canvas, rows = 200) {
    this.cv = canvas;
    this.g = canvas.getContext('2d');
    this.H = this.rows = rows; this.minW = 0;
    this.W = rows; this.k = 1;
    this.alpha = 1;
    this.ink = new Uint8Array(1); this.inkW = 1;                // which cells (INK units a side) this frame has drawn small things in
    this.unseen = false; this.after = new Set();             // this pass is only for planning a caption; what to do once a frame is drawn (panels no one drew, hidden)
    this.unseen = false; this.after = new Set();             // this pass is only for planning a caption; what to do once a frame is drawn (panels no one drew, hidden)
    this.said = []; this.shown = [];                         // the boxes of this frame's words, and of its pictures: a caption keeps off them
  }
  // `rows` tall, or taller where that would leave it narrower than minW (finer detail, all of the picture)
  resize(cssW, cssH, minW = 0) {
    this.minW = minW; this.H = Math.max(this.rows, Math.ceil(minW * cssH / Math.max(1, cssW)));
    this.W = Math.max(1, Math.round(this.H * cssW / Math.max(1, cssH))); this.css = cssH / this.H;      // css: page pixels to a unit
    // k: a whole number of canvas pixels to a unit (so areas drawn a unit at a time have no seams), at or over the screen's own
    const dpr = Math.min(2, globalThis.devicePixelRatio || 1);
    this.k = Math.max(2, Math.min(12, Math.ceil(cssH * dpr * (dpr > 1.4 ? 1 : 1.6) / this.H)));
    this.cv.width = this.W * this.k; this.cv.height = this.H * this.k;
    this.g.setTransform(this.k, 0, 0, this.k, 0, 0);
    this.inkW = Math.ceil(this.W / INK); this.ink = new Uint8Array(this.inkW * Math.ceil(this.H / INK));
  }
  spot(x, y) { const i = Math.floor(x / INK), j = Math.floor(y / INK); if (i >= 0 && j >= 0 && i < this.inkW) this.ink[j * this.inkW + i] = 1; }
  spots(x, y, w, h) { if (w * h > this.W * this.H * 0.2) return; for (let b = Math.max(0, y); b < Math.min(this.H, y + h + INK - 1); b += INK) for (let a = Math.max(0, x); a < Math.min(this.W, x + w + INK - 1); a += INK) this.spot(Math.min(a, x + w), Math.min(b, y + h)); }
  clear() { this.g.clearRect(0, 0, this.W, this.H); this.said.length = this.shown.length = 0; this.ink.fill(0); }
  /* A picture: src (a canvas or image) into the box (x, y, w, h); crop [sx, sy, sw, sh] of it;
     smooth: false keeps its pixels square (where the pixels are the point); clip: a box to show it
     through; rot (radians) and flipH turn it about its middle. */
  picture(src, x, y, w, h, { crop = null, a = 1, smooth = true, clip = null, rot = 0, flipH = false } = {}) {
    if (!(w > 0 && h > 0) || a <= 0) return;
    const [sx, sy, sw, sh] = crop || [0, 0, src.width, src.height], g = this.g;
    if (!(sw > 0 && sh > 0)) return;
    g.save(); if (clip) { g.beginPath(); g.rect(...clip); g.clip(); }
    g.globalAlpha = a * this.alpha; g.imageSmoothingEnabled = smooth; g.imageSmoothingQuality = 'high';
    g.translate(x + w / 2, y + h / 2); if (rot) g.rotate(rot); if (flipH) g.scale(-1, 1);
    g.drawImage(src, sx, sy, sw, sh, -w / 2, -h / 2, w, h);
    g.restore();
    if (a * this.alpha > 0.15 && w * h < this.W * this.H * 0.5) this.shown.push(clip || [x, y, w, h]);
  }
  fillAll(color) { this.g.fillStyle = PAL[color] || color; this.g.fillRect(0, 0, this.W, this.H); }
  col(c) { return PAL[c] || c; }
  // to the nearest canvas pixel: edges are sharp, and boxes that touch have no seam between them
  snap(v) { return Math.round(v * this.k) / this.k; }
  px(x, y, c, a = 1) {
    const g = this.g; g.globalAlpha = a * this.alpha; g.fillStyle = this.col(c); if (a > 0.2) this.spot(x, y);
    g.fillRect(this.snap(x), this.snap(y), 1, 1); g.globalAlpha = 1;
  }
  rect(x, y, w, h, c, a = 1) {
    const g = this.g, x0 = this.snap(x), y0 = this.snap(y); g.globalAlpha = a * this.alpha; g.fillStyle = this.col(c); if (a > 0.2 && c !== 'ink' && c !== 'black') this.spots(x, y, w, h);
    g.fillRect(x0, y0, this.snap(x + w) - x0, this.snap(y + h) - y0); g.globalAlpha = 1;
  }
  frame(x, y, w, h, c, a = 1) {
    const g = this.g, l = this.snap(0.6), x0 = this.snap(x), y0 = this.snap(y), x1 = this.snap(x + w), y1 = this.snap(y + h);
    g.globalAlpha = a * this.alpha; g.fillStyle = this.col(c);
    g.fillRect(x0, y0, x1 - x0, l); g.fillRect(x0, y1 - l, x1 - x0, l); g.fillRect(x0, y0 + l, l, y1 - y0 - 2 * l); g.fillRect(x1 - l, y0 + l, l, y1 - y0 - 2 * l);
    g.globalAlpha = 1;
  }
  // a line, optionally dashed (on/off lengths), w thick
  line(x0, y0, x1, y1, c, a = 1, dash = 0, w = 0.85) {
    const g = this.g, len = Math.hypot(x1 - x0, y1 - y0); g.globalAlpha = a * this.alpha;
    if (a > 0.2) for (let q = 0, n = Math.ceil(len / (INK * 0.7)); q <= n; q++) this.spot(x0 + (x1 - x0) * q / (n || 1), y0 + (y1 - y0) * q / (n || 1));
    if (len < 0.3) { g.fillStyle = this.col(c); g.fillRect(x0, y0, 1, 1); g.globalAlpha = 1; return; }
    g.strokeStyle = this.col(c); g.lineWidth = w; g.lineCap = dash ? 'butt' : 'round';
    if (dash) g.setLineDash([dash, dash]);
    g.beginPath(); g.moveTo(x0 + 0.5, y0 + 0.5); g.lineTo(x1 + 0.5, y1 + 0.5); g.stroke();
    if (dash) g.setLineDash([]);
    g.globalAlpha = 1;
  }
  circle(cx, cy, r, c, a = 1, fill = false) {
    if (a > 0.2) this.spots(cx - r, cy - r, 2 * r, 2 * r);
    const g = this.g; g.globalAlpha = a * this.alpha;
    g.beginPath(); g.arc(cx + 0.5, cy + 0.5, Math.max(0, r) + (fill ? 0.5 : 0), 0, Math.PI * 2);
    if (fill) { g.fillStyle = this.col(c); g.fill(); } else { g.strokeStyle = this.col(c); g.lineWidth = 0.85; g.stroke(); }
    g.globalAlpha = 1;
  }
  sprite(s, x, y, a = 1, scale = 1, tint = null) {
    const g = this.g, w = s.w * scale, h = s.h * scale; g.globalAlpha = a * this.alpha; if (a > 0.2) this.spots(x - w / 2, y - h / 2, w, h);
    g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
    g.drawImage(spriteCanvas(s, tint), x - w / 2, y - h / 2, w, h);
    g.globalAlpha = 1;
  }
  // a wavy photon: a short sine squiggle along a direction, its colour its energy, fading behind its head
  photon(x, y, dx, dy, len, c, a = 1, phase = 0) {
    const L = Math.hypot(dx, dy) || 1, ux = dx / L, uy = dy / L, g = this.g;
    const at = (i) => { const w = Math.sin(i * 1.6 + phase) * 1.2; return [x + 0.5 - ux * i - uy * w, y + 0.5 - uy * i + ux * w]; };
    g.strokeStyle = this.col(c); g.lineWidth = 0.8; g.lineCap = 'round';
    for (let i = 0; i < len; i++) {
      g.globalAlpha = a * this.alpha * (1 - i / (len + 1)); g.beginPath(); g.moveTo(...at(i));
      for (let k = 1; k <= 4; k++) g.lineTo(...at(i + k / 4));
      g.stroke();
    }
    g.globalAlpha = a * this.alpha; g.fillStyle = PAL.white; g.beginPath(); g.arc(...at(0), 0.75, 0, Math.PI * 2); g.fill(); g.globalAlpha = 1;
  }
  /* Words and numbers, capitals 5 units tall (times scale), 4 units allowed to a character; a dark
     edge keeps them legible over a picture. Gives the width allowed for. */
  text(str, x, y, c = 'white', a = 1, scale = 1, align = 'left') {
    str = String(str);
    const w = str.length * 4 * scale - scale; if (a * this.alpha <= 0.01 || !str.trim()) return w;
    const g = this.g, col = this.col(c), ty = y + 5.1 * scale;
    g.globalAlpha = a * this.alpha; g.font = `600 ${7.3 * scale}px ${FACE}`; g.textAlign = align; g.textBaseline = 'alphabetic';
    const wide = w + 1.5 * scale;
    if (!isDark(col)) { g.strokeStyle = 'rgba(6,9,15,.8)'; g.lineWidth = 1.3 * Math.sqrt(scale); g.lineJoin = 'round'; g.strokeText(str, x, ty, wide); }
    g.fillStyle = col; g.fillText(str, x, ty, wide); g.globalAlpha = 1;
    if (a * this.alpha > 0.15) this.said.push([align === 'center' ? x - w / 2 - 1 : align === 'right' ? x - w - 1 : x - 1, y - 1, w + 2, 5 * scale + 2]);
    return w;
  }
  // corner brackets round a box: the film's one way of pointing at something
  brackets(x, y, w, h, c = 'yellow', a = 1, arm = 4) {
    const g = this.g; g.globalAlpha = a * this.alpha; g.strokeStyle = this.col(c); g.lineWidth = 0.9; g.lineCap = 'round'; g.lineJoin = 'round';
    g.beginPath();
    for (const [bx, by, sx, sy] of [[x, y, 1, 1], [x + w, y, -1, 1], [x, y + h, 1, -1], [x + w, y + h, -1, -1]]) {
      g.moveTo(bx + sx * arm + 0.5, by + 0.5); g.lineTo(bx + 0.5, by + 0.5); g.lineTo(bx + 0.5, by + sy * arm + 0.5);
    }
    g.stroke(); g.globalAlpha = 1;
  }
  // a disc of glow (heat, light), falling off with radius; seed makes it shimmer
  glow(cx, cy, r, c, a = 1, seed = 0) {
    r = Math.max(1, r) * (1 + 0.05 * Math.sin(seed * 2.4));
    const g = this.g; g.globalAlpha = a * this.alpha; g.imageSmoothingEnabled = true;
    g.drawImage(glowCanvas(this.col(c)), cx + 0.5 - r * 1.1, cy + 0.5 - r * 1.1, r * 2.2, r * 2.2); g.globalAlpha = 1;
  }
}

// deterministic random numbers: the same seed gives the same field of atoms every loop
export function rng(seed) {
  let s = (seed * 2654435761) >>> 0 || 1;
  return () => {
    s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}
