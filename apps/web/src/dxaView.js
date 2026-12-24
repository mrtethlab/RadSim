/* DXA: A STUDY DRAWN. The bone map with its zones on it, the same for the small film, the Image view
   and the report's page. A scan's rows run up the patient and its columns with room x; a study is hung
   head up and read as if facing the patient, so both turn over on the way to the screen (toScreen,
   toScan), and nothing else needs to know it. */
import { INC, EXC, grips, neckCorners } from './core/dxaZones.js';

const GREEN = [70, 226, 130], BLUE = [104, 190, 255], css = (c, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
const toneOf = (label) => (label === 'Total' ? BLUE : GREEN);
export const NAME = { Neck: 'Femoral neck', Total: 'Total hip' };

// where a scan lies on a surface W x H: as large as fits, in the middle
export function place(sc, W, H) { const s = Math.min(W / sc.nx, H / sc.nz); return { s, ox: (W - sc.nx * s) / 2, oy: (H - sc.nz * s) / 2 }; }
export const toScreen = (v, sc, c, r) => [(sc.nx - 0.5 - c) * v.s + v.ox, (sc.nz - 0.5 - r) * v.s + v.oy];
export const toScan = (v, sc, x, y) => [sc.nx - 0.5 - (x - v.ox) / v.s, sc.nz - 0.5 - (y - v.oy) / v.s];

const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
/* The bone map as a picture, a pixel a pixel. `part`: a scan still running, only what the fan has
   crossed. The window is a percentile and not the peak: at the hip one ray can run end-on through
   ilium, socket and femur and come back five times the femur, and would squeeze it into the dark. */
export function boneImage(sc, src, part = null) {
  const { nx, nz } = sc, rows = part ? part.r1 : nz, n = Math.min(nz, part ? Math.max(rows, part.traced || 0) : nz) * nx;
  if (!part && sc.pic?.src === src) return sc.pic.cv;
  const s = Float32Array.from(src.subarray(0, n)).sort(), hi = s[Math.min(n - 1, Math.floor(n * 0.99))] || 1, cv = part ? (sc.cvPart ||= canvas(nx, nz)) : canvas(nx, nz), g = cv.getContext('2d'), im = g.createImageData(nx, nz);
  for (let dy = 0; dy < nz; dy++) {
    const r = nz - 1 - dy;
    for (let dx = 0; dx < nx; dx++) {
      const c = nx - 1 - dx, seen = r < rows && (!part || r < part.r0 || (c >= part.c0 && c < part.c1)), v = seen ? Math.min(1, src[r * nx + c] / hi) ** 0.7 * 255 : 0, k = (dy * nx + dx) * 4;
      im.data[k] = im.data[k + 1] = im.data[k + 2] = v; im.data[k + 3] = 255;
    }
  }
  g.putImageData(im, 0, 0); if (!part) sc.pic = { src, cv };
  return cv;
}
/* What is counted, as a tint over the bone; what was painted, stronger. */
let tintCv = null;
function tint(sc, strong) {
  const { nx, nz, paint } = sc; if (!tintCv || tintCv.width !== nx || tintCv.height !== nz) tintCv = canvas(nx, nz);
  const g = tintCv.getContext('2d'), im = g.createImageData(nx, nz), put = (k, c, a) => { const r = (k / nx) | 0, q = ((nz - 1 - r) * nx + nx - 1 - (k - r * nx)) * 4; im.data[q] = c[0]; im.data[q + 1] = c[1]; im.data[q + 2] = c[2]; im.data[q + 3] = a; };
  // (the total hip first: the neck lies on it)
  for (const R of sc.rois.slice().sort((a, b) => (b.label === 'Total') - (a.label === 'Total'))) {
    const c = toneOf(R.label), a = strong ? 74 : 34;
    for (let k = 0; k < R.mask.length; k++) {
      if (!R.zone[k]) continue; const p = paint ? paint[k] : 0;
      if (p === EXC) put(k, [255, 72, 58], 120); else if (p === INC) put(k, [255, 214, 74], 120); else if (R.mask[k]) put(k, c, a);
    }
  }
  g.putImageData(im, 0, 0); return tintCv;
}
// the edge of a mask, as a path along its pixels
function outline(g, sc, v, m) {
  const { nx, nz } = sc, at = (c, r) => c >= 0 && r >= 0 && c < nx && r < nz && m[r * nx + c], L = (c0, r0, c1, r1) => { g.moveTo(...toScreen(v, sc, c0, r0)); g.lineTo(...toScreen(v, sc, c1, r1)); };
  g.beginPath();
  for (let r = 0; r < nz; r++) for (let c = 0; c < nx; c++) { if (!m[r * nx + c]) continue; if (!at(c - 1, r)) L(c - 0.5, r - 0.5, c - 0.5, r + 0.5); if (!at(c + 1, r)) L(c + 0.5, r - 0.5, c + 0.5, r + 0.5); if (!at(c, r - 1)) L(c - 0.5, r - 0.5, c + 0.5, r - 0.5); if (!at(c, r + 1)) L(c - 0.5, r + 0.5, c + 0.5, r + 0.5); }
  g.stroke();
}

/* o: { map, part, zones, strong (paint shown strongly), grips, hot (the grip under the hand), cut: [{ side }], k (line weight) } */
export function drawStudy(g, sc, v, o = {}) {
  const { nx, nz } = sc, W = nx * v.s, H = nz * v.s, k = o.k || 1, S = (c, r) => toScreen(v, sc, c, r);
  g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'; g.drawImage(boneImage(sc, o.map || sc.bmdMap, o.part), v.ox, v.oy, W, H);
  g.save(); g.beginPath(); g.rect(v.ox, v.oy, W, H); g.clip(); g.lineJoin = 'round';
  const text = (t, x, y, col, size = 11, align = 'left') => { g.font = `600 ${size * k}px ui-monospace, monospace`; g.textAlign = align; g.lineWidth = 3 * k; g.strokeStyle = 'rgba(0,0,0,.75)'; g.strokeText(t, x, y); g.fillStyle = col; g.fillText(t, x, y); };
  if (o.zones && sc.region.startsWith('forearm') && sc.axes?.styloidRow != null) {
    g.save(); g.setLineDash([5 * k, 4 * k]); g.lineWidth = k;
    for (const [row, t, col] of [[sc.axes.styloidRow, 'ulnar styloid', '#ffcf3a'], [sc.axes.siteRow, '1/3', '#8dffc0']]) { if (!(row >= 0 && row <= nz)) continue; const y = S(0, row)[1]; g.strokeStyle = col; g.beginPath(); g.moveTo(v.ox, y); g.lineTo(v.ox + W, y); g.stroke(); text(t, v.ox + 4 * k, y - 4 * k, col, 10); }
    g.restore();
  }
  const Z = o.zones ? sc.zones : null;
  if (Z && sc.rois?.length && sc.rois[0].zone) {
    g.imageSmoothingEnabled = v.s < 6; g.drawImage(tint(sc, o.strong), v.ox, v.oy, W, H);
    g.lineWidth = 1.5 * k; g.strokeStyle = css(GREEN, 0.95);
    if (sc.region === 'spine') {
      const [xb, ya] = S(Z.x0 - 0.5, Z.cuts[Z.cuts.length - 1] - 0.5), [xa, yb] = S(Z.x1 + 0.5, Z.cuts[0] - 0.5); g.strokeRect(xa, ya, xb - xa, yb - ya);
      g.beginPath(); for (const r of Z.cuts.slice(1, -1)) { const y = S(0, r - 0.5)[1]; g.moveTo(xa, y); g.lineTo(xb, y); } g.stroke();
      Z.labels.forEach((l, i) => text(l, xb + 5 * k, S(0, (Z.cuts[i] + Z.cuts[i + 1]) / 2 - 0.5)[1] + 4 * k, '#a9ffd0', 12));
    } else if (Z.neck) {
      const T = sc.rois.find((r) => r.label === 'Total'), N = neckCorners(sc).map((p) => S(...p));
      if (T) { g.strokeStyle = css(BLUE, 0.95); outline(g, sc, v, T.mask); }
      g.strokeStyle = css(GREEN, 0.95); g.beginPath(); N.forEach((p, i) => (i ? g.lineTo(...p) : g.moveTo(...p))); g.closePath(); g.stroke();
      const top = N.reduce((a, b) => (b[1] < a[1] ? b : a)); text('Neck', top[0], top[1] - 7 * k, '#a9ffd0', 12, 'center');
      if (T) { let x = 0, y = 0, n = 0; for (let i = 0; i < T.mask.length; i++) if (T.mask[i]) { x += i % nx; y += (i / nx) | 0; n++; } if (n) { const p = S(x / n, y / n); text('Total', p[0], p[1] + 16 * k, '#c4e4ff', 12, 'center'); } }
      if (o.grips) { g.strokeStyle = css(BLUE, 0.9); g.setLineDash([6 * k, 4 * k]); g.beginPath(); const y = S(0, Z.cut - 0.5)[1]; g.moveTo(v.ox, y); g.lineTo(v.ox + W, y); g.stroke(); g.setLineDash([]); }
    } else if (Z.ra != null) { const y0 = S(0, Z.rb - 0.5)[1], y1 = S(0, Z.ra - 0.5)[1]; g.strokeStyle = css(GREEN, 0.9); outline(g, sc, v, sc.rois[0].zone); text('1/3', v.ox + W - 6 * k, (y0 + y1) / 2 + 4 * k, '#a9ffd0', 12, 'right'); }
    if (o.grips) {
      const G = grips(sc), turn = G.find((q) => q.id === 'turn');
      if (turn) { const a = S(...G.find((q) => q.id === 'up').at), b = S(...turn.at); g.strokeStyle = css(GREEN, 0.8); g.lineWidth = 1.2 * k; g.beginPath(); g.moveTo(...a); g.lineTo(...b); g.stroke(); }
      for (const q of G) {
        if (q.body) continue; const [x, y] = S(...q.at), hot = o.hot === q.id, R = (hot ? 6.5 : 5) * k; g.fillStyle = hot ? '#ffffff' : '#c9ffe1'; g.strokeStyle = '#0b2a19'; g.lineWidth = 1.4 * k; g.beginPath();
        if (q.id === 'turn') g.arc(x, y, R, 0, 7); else if (q.line === 'h') g.roundRect(x - 1.9 * R, y - R * 0.62, 3.8 * R, 1.24 * R, 3 * k); else if (q.line === 'v') g.roundRect(x - R * 0.62, y - 1.9 * R, 1.24 * R, 3.8 * R, 3 * k); else g.rect(x - R * 0.8, y - R * 0.8, 1.6 * R, 1.6 * R);
        g.fill(); g.stroke();
      }
    }
  }
  // the side the picture ran out on
  for (const q of o.cut || []) {
    const d = 26 * k, [x0, y0, x1, y1, X, Y, w, h] = q.side === 'top' ? [0, 0, 0, d, 0, 0, W, d] : q.side === 'bottom' ? [0, H, 0, H - d, 0, H - d, W, d] : q.side === 'left' ? [0, 0, d, 0, 0, 0, d, H] : [W, 0, W - d, 0, W - d, 0, d, H];
    const l = g.createLinearGradient(v.ox + x0, v.oy + y0, v.ox + x1, v.oy + y1); l.addColorStop(0, 'rgba(255,74,52,.8)'); l.addColorStop(1, 'rgba(255,74,52,0)'); g.fillStyle = l; g.fillRect(v.ox + X, v.oy + Y, w, h);
  }
  g.restore();
}
/* The study as one picture, for its page and its thumbnail. */
export function studyImage(sc, zones = true) {
  const s = sc.nz > 150 ? 4 : 6, cv = canvas(sc.nx * s, sc.nz * s); drawStudy(cv.getContext('2d'), sc, { s, ox: 0, oy: 0 }, { zones, k: 1.5 }); return cv.toDataURL('image/png');
}
