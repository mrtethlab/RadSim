/* MRI FILM: its pictures. scripts/build-anim-mri.mjs scanned them with the app's own simulator into public/anim:
   mri.json (each group's sheet, tile size, columns and tile names) and the sheets, 8-bit grey. A tile
   comes back as a canvas (to draw) or its grey levels (to compute with); the label slice's layers
   come back as the tissue codes themselves. */
const BASE = () => import.meta.env.BASE_URL + 'anim/';

export async function loadPictures() {
  const man = await (await fetch(BASE() + 'mri.json')).json();
  const sheets = {};
  await Promise.all(Object.entries(man).map(async ([g, e]) => {
    const im = new Image(); im.src = BASE() + e.file;
    await im.decode();
    sheets[g] = im;
  }));
  const cv = new Map(), grey = new Map();
  const size = (g) => { const e = man[g]; return [e.w || e.n, e.h || e.n]; };
  const where = (g, name) => {
    const e = man[g], k = typeof name === 'number' ? name : e.tiles[name];
    if (k == null) throw new Error(`no picture ${g}.${name}`);
    const [w, h] = size(g);
    return [(k % e.cols) * w, Math.floor(k / e.cols) * h, w, h];
  };
  const P = {
    man,
    has: (g, name) => !!man[g] && (typeof name === 'number' || man[g].tiles[name] != null),
    size,
    // a tile as a canvas of its own
    tile(g, name) {
      const key = `${g}/${name}`;
      let c = cv.get(key);
      if (!c) {
        const [x, y, w, h] = where(g, name);
        c = document.createElement('canvas'); c.width = w; c.height = h;
        c.getContext('2d').drawImage(sheets[g], x, y, w, h, 0, 0, w, h);
        cv.set(key, c);
      }
      return c;
    },
    // its grey levels, 0..255
    grey(g, name) {
      const key = `${g}/${name}`;
      let a = grey.get(key);
      if (!a) {
        const c = P.tile(g, name), d = c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, c.width, c.height).data;
        a = new Uint8Array(c.width * c.height);
        for (let i = 0; i < a.length; i++) a[i] = d[i * 4];
        grey.set(key, a);
      }
      return a;
    },
  };
  /* Where two pictures of the same slice differ (a disease painted into one): the boxes, in the
     tile's pixels, of the clusters of difference on a coarse grid, largest first. */
  P.diff = (g, a, b, { thr = 30, cell = 4, min = 2 } = {}) => {
    const A = P.grey(g, a), B = P.grey(g, b), [w, h] = size(g), gw = Math.ceil(w / cell), gh = Math.ceil(h / cell), m = new Uint8Array(gw * gh);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (Math.abs(A[y * w + x] - B[y * w + x]) > thr) m[Math.floor(y / cell) * gw + Math.floor(x / cell)]++;
    const seen = new Uint8Array(gw * gh), out = [];
    for (let i = 0; i < m.length; i++) {
      if (m[i] < min || seen[i]) continue;
      const q = [i]; seen[i] = 1; let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1, n = 0;
      while (q.length) {
        const j = q.pop(), x = j % gw, y = Math.floor(j / gw); n += m[j];
        x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const X = x + dx, Y = y + dy, k = Y * gw + X;
          if (X >= 0 && Y >= 0 && X < gw && Y < gh && !seen[k] && m[k] >= min) { seen[k] = 1; q.push(k); }
        }
      }
      out.push({ box: [x0 * cell, y0 * cell, (x1 - x0 + 1) * cell, (y1 - y0 + 1) * cell], n });
    }
    return out.sort((p, q) => q.n - p.n).map((o) => o.box);
  };
  // the live slice: eight layers of tissue codes and the palette they index
  P.labels = Array.from({ length: 8 }, (_, k) => P.grey('labels', k));
  P.codes = man.labels.codes;
  return P;
}
