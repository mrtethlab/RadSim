/* THE CROSS-SECTION: an inset of the tissue round a needle's tip, read from the model's own
   voxels (the tissue crops, images.js) in the plane of the needle, the needle drawn in and the
   tissue its tip is in named, one word or two. The skin is at the top: the panel's up runs back
   along the needle toward its hub (geom.js sectionAxes), so a needle always comes in from above. */
import { tissueAt, tissueSmooth, sectionAxes, v3 } from './geom.js';

// each tissue's colour and its name at the tip (null: not named)
export const TISSUE = {
  air: ['ink', null], skin: ['peach', 'SKIN'], fat: ['fat', 'FAT'], muscle: ['muscle', 'MUSCLE'], soft: ['plum', 'SOFT TISSUE'],
  cortex: ['white', 'BONE'], marrow: ['bone', 'BONE'], disc: ['cyan', 'DISC'], flavum: ['orange', 'LIGAMENTUM FLAVUM'],
  epidural: ['gold', 'EPIDURAL SPACE'], dura: ['lav', 'DURA'], csf: ['blue', 'CSF'], nerve: ['yellow', 'NERVE'],
  capsule: ['grey', 'JOINT CAPSULE'], joint: ['teal', 'JOINT SPACE'], vessel: ['red', 'VESSEL'], lung: ['navy', 'LUNG'],
};

/* The tissue map: FINE pixels to each of the layer's units, worked out again only when the plane or what
   is drawn in it changes. */
const FINE = 4, panels = new Map();
const rgbs = new Map();
const rgb = (c) => { if (!rgbs.has(c)) { const h = /^#(..)(..)(..)$/.exec(c), f = /(\d+)[, ]+(\d+)[, ]+(\d+)/.exec(c); rgbs.set(c, h ? [1, 2, 3].map((i) => parseInt(h[i], 16)) : f ? [+f[1], +f[2], +f[3]] : [0, 0, 0]); } return rgbs.get(c); };
function tissueMap(px, C, names, { c0, A, B, s, w, h, extras, fills }) {
  const W = w * FINE, H = h * FINE, id = `${C.dims}|${C.origin}|${w}|${h}`;
  let P = panels.get(id);
  if (!P) {
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const g = cv.getContext('2d');
    P = { cv, g, im: g.createImageData(W, H), codes: new Int8Array(W * H), base: '', key: '' }; panels.set(id, P);
  }
  const base = JSON.stringify([c0, A, B, s, extras], (k, v) => (typeof v === 'number' ? +v.toFixed(3) : v)), key = base + JSON.stringify(fills, (k, v) => (typeof v === 'number' ? +v.toFixed(3) : v));
  if (key === P.key) return P.cv;
  P.key = key;
  const q = s / FINE, at = (i, j, m) => c0[m] + A[m] * (i + 0.5 - W / 2) * q + B[m] * (H / 2 - j - 0.5) * q;
  if (base !== P.base) {
    P.base = base;
    const ex = extras.map((e) => [...e.at, e.r * e.r, names.indexOf(e.tissue)]);
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      const x = at(i, j, 0), y = at(i, j, 1), z = at(i, j, 2);
      let code = tissueSmooth(C, x, y, z);
      for (const e of ex) if ((x - e[0]) ** 2 + (y - e[1]) ** 2 + (z - e[2]) ** 2 <= e[3]) code = e[4];
      P.codes[j * W + i] = code;
    }
  }
  const ink = rgb(px.col('ink')), pal = names.map((n) => rgb(px.col(TISSUE[n][0]))), d = P.im.data;
  const fl = fills.map((f) => ({ x: f.at[0], y: f.at[1], z: f.at[2], r2: f.r * f.r, on: names.map((n) => !f.tissue || f.tissue.includes(n)), any: !f.tissue, c: rgb(px.col(f.color)), a: 1.4 * (f.a ?? 1) }));
  for (let j = 0, n = 0; j < H; j++) for (let i = 0; i < W; i++, n++) {
    const code = P.codes[n]; let [r, g, b] = code < 0 ? ink : pal[code];
    for (const f of fl) {
      if (code < 0 ? !f.any : !f.on[code]) continue;
      const k2 = ((at(i, j, 0) - f.x) ** 2 + (at(i, j, 1) - f.y) ** 2 + (at(i, j, 2) - f.z) ** 2) / f.r2; if (k2 > 1) continue;
      const m = Math.min(1, (1 - k2) * f.a); r += (f.c[0] - r) * m; g += (f.c[1] - g) * m; b += (f.c[2] - b) * m;
    }
    const o = n * 4; d[o] = r; d[o + 1] = g; d[o + 2] = b; d[o + 3] = 255;
  }
  P.g.putImageData(P.im, 0, 0);
  return P.cv;
}

/* Draw the panel on api.px. SI: the loaded images (images.js); crop: its tissue crop's name.
     x, y, w, h   the panel (8-bit pixels; a frame round it, kept clear of captions)
     tip, dir     the needle's tip (the patient's frame) and the way it points (into the body)
     hub          where its shaft starts (default 10 cm back): the shaft is drawn from there
     cm           cm per 8-bit pixel (the crop's voxel)
     across       a direction the panel's right should lie toward (geom.js sectionAxes)
     centre       the panel's centre (default the tip)
     fills        [{ at, r, color, tissue?: [names], a? }]: an injectate spreading: the voxels
                  within r cm of `at` (only of those tissues, if given) drawn in color, thinning to its edge
     extras       [{ at, r, tissue }]: a structure the crop does not hold (a medial branch, a
                  root in its foramen) painted in as that tissue
     probe        { from, to, color }: a second line (an RF probe in the cannula, a stylet)
     glow         { at, r, color, k }: heat (or a pulse) round a point, 0..1
     label        name the tissue at the tip (true)
   Returns the name of the tissue at the tip (null in air). */
export function drawSection(api, SI, crop, { x, y, w = 64, h = 56, tip, dir, hub = null, cm = null, across = null, centre = null,
  fills = [], extras = [], probe = null, glow = null, label = true, needleColor = 'grey', a = 1 } = {}) {
  const px = api.px, C = SI.crops[crop];
  if (!C) return null;
  const s = cm || C.voxel, names = SI.tissue;
  const { A, B } = sectionAxes(dir, across);
  const c0 = centre || tip;
  px.rect(x - 1, y - 1, w + 2, h + 2, 'black', a);
  px.picture(tissueMap(px, C, names, { c0, A, B, s, w, h, extras, fills }), x, y, w, h, { a });
  // the needle: from its hub (or the panel's edge) to the tip, two pixels' worth of steel
  const toPanel = (p) => {
    const q = v3.sub(p, c0);
    return [x + w / 2 + v3.dot(q, A) / s, y + h / 2 - v3.dot(q, B) / s];
  };
  const h0 = toPanel(hub || v3.sub(tip, v3.mul(v3.norm(dir), 12))), t0 = toPanel(tip);
  const clip = (p) => [Math.max(x, Math.min(x + w - 1, p[0])), Math.max(y, Math.min(y + h - 1, p[1]))];
  // drawn only inside the panel
  const line = (p, q, col, wide) => { px.g.save(); px.g.beginPath(); px.g.rect(x, y, w, h); px.g.clip(); px.line(p[0], p[1], q[0], q[1], col, a, 0, wide); px.g.restore(); };
  if (glow && glow.k > 0.01) {
    const g = toPanel(glow.at);
    px.glow(g[0], g[1], Math.max(1, glow.r / s), glow.color || 'orange', glow.k * a, 3);
  }
  // its edge darker: a needle reads as a rod, not a scratch
  line(h0, t0, 'black', 2.4); line(h0, t0, needleColor, 1.4);
  if (probe) line(toPanel(probe.from), toPanel(probe.to), probe.color || 'white', 0.9);
  const tp = clip(t0);
  px.circle(tp[0], tp[1], 0.6, 'white', a, true);
  px.frame(x - 1, y - 1, w + 2, h + 2, 'dkgrey', a);
  api.keepOut([x - 1, y - 1, w + 2, h + 2]);
  const code = tissueAt(C, tip);
  let name = code < 0 ? null : names[code];
  for (const e of extras) if (v3.len(v3.sub(tip, e.at)) <= e.r) name = e.tissue;
  const word = name ? TISSUE[name][1] : null;
  if (label && word) {
    const lw = word.length * 4 + 3;
    px.rect(x + (w - lw) / 2, y + h - 8, lw, 7, 'black', 0.75 * a);
    const c = TISSUE[name][0];
    px.text(word, x + w / 2, y + h - 7, ['ink', 'plum', 'navy', 'muscle', 'lav'].includes(c) ? 'white' : c, a, 1, 'center');
  }
  return name;
}
