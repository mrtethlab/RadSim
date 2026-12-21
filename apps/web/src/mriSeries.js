/* ============================================================================
   A SERIES: what one measurement leaves behind. Its slices are worked out by the workers, the ones
   being looked at first; its sets are what one measurement gives more than one of (b-values, echoes),
   and what is reckoned from them afterwards (the ADC map).

   ser = { id, name, kind: '2d'|'3d'|'loc'|'mpr'|'mip', p, b0, st (stack in the scanner's frame), phase, pose,
           model, opt, sets: [{ name, im: [ {u, k, n} | undefined ] }], count, win: {w, l}, fov }
   ============================================================================ */
import { apply, toModel, sliceCentre, stack } from './core/mrGeom.js';
import { derive, THREE_D, tissueSignal } from './core/mrSequence.js';
import { gdAt } from './core/mrTissue.js';
import { ask, drop } from './mriEngine.js';

let nid = 0; const watch = new Set();
export const onSlice = (f) => { watch.add(f); return () => watch.delete(f); };
const tell = (s, i) => { for (const f of watch) f(s, i); };

export function newSeries({ name, p, b0, st, phase, pose, model, opt = {}, kind, label = '' }) {
  const d3 = THREE_D.has(p.type), S = { id: ++nid, name, label, p, b0, st, phase, pose, model, opt, count: st.slices, kind: kind || (d3 ? '3d' : '2d'), fov: p.fov, d: derive(p, b0), asked: new Map(), cts: new Map(), done: 0, win: null, at: st.slices >> 1 };
  const names = p.echoes ? p.echoes.map((t) => `TE ${t}`) : p.type === 'epi' && p.b ? p.b.map((b) => `b ${b}`) : [''];
  S.sets = names.map((n) => ({ name: n, im: new Array(S.count) }));
  if (p.type === 'epi' && p.b && p.b.length > 1) S.sets.push({ name: 'ADC', im: new Array(S.count), adc: 1 });
  return S;
}
/* The geometry of slice i in the model's own millimetres. */
export function geomOf(S, i) {
  const R = S.pose.R, a = (v) => apply(R, v); return { c: toModel(S.pose, sliceCentre(S.st, i)), r: a(S.st.r), q: a(S.st.q), n: a(S.st.n), phase: S.phase };
}
/* The slice's picture(s): the promise resolves when they are in. pr: how badly they are wanted. */
export function want(S, i, pr = 5) {
  if (S.kind === 'mip' || i < 0 || i >= S.count) return Promise.resolve(); const was = S.asked.get(i); if (was) return was;
  const geom = geomOf(S, i), runs = S.p.echoes ? S.p.echoes.map((te) => ({ ...S.p, te })) : [S.p], tag = 's' + S.id;
  const job = Promise.all(runs.map((p) => ask({ kind: 'slice', p, b0: S.b0, geom, opt: { ...S.opt, seed: S.id * 977 + i * 31, ...(S.d.d3 ? { out: 256 } : {}) } }, { pr, tag, model: S.model }))).then((rs) => {
    const ims = rs.flatMap((r) => r.images.map((im) => ({ ...im, n: r.n }))); ims.forEach((im, v) => { S.sets[v].im[i] = im; });
    if (S.sets.at(-1).adc) S.sets.at(-1).im[i] = adc(ims, S.p.b); if (rs[0].thumb) S.thumb = rs[0].thumb; S.done++; tell(S, i);
  });
  S.asked.set(i, job); job.catch(() => S.asked.delete(i)); return job;
}
/* All of them, from the middle out. */
export function wantAll(S, pr = 1) { const m = S.count >> 1, js = []; for (let k = 0; k < S.count; k++) { const i = m + (k & 1 ? (k + 1) >> 1 : -(k >> 1)); if (i >= 0 && i < S.count) js.push(want(S, i, pr - k * 1e-3)); else { const o = k & 1 ? m - ((k + 1) >> 1) : m + (k >> 1); if (o >= 0 && o < S.count) js.push(want(S, o, pr - k * 1e-3)); } } return Promise.allSettled(js); }
export const forget = (S) => drop('s' + S.id);

/* The apparent diffusion coefficient from the lowest and highest b, in um2/s, where there is signal. */
function adc(ims, b) {
  const A = ims[0], B = ims[ims.length - 1], db = b[b.length - 1] - b[0], o = new Uint16Array(A.u.length); let hi = 0; for (let i = 0; i < A.u.length; i += 7) hi = Math.max(hi, A.u[i] * A.k);
  for (let i = 0; i < o.length; i++) { const s0 = A.u[i] * A.k, s1 = Math.max(1e-9, B.u[i] * B.k); if (s0 > 0.045 * hi) o[i] = Math.max(0, Math.min(4000, Math.log(s0 / s1) / db * 1e6)); } return { u: o, k: 1, n: A.n };
}
/* A window that suits a picture: from the background to all but its brightest parts. */
export function autoWindow(S, set = 0) {
  if (S.sets[set]?.adc) return { w: 2800, l: 1400 };
  const im = S.sets[set]?.im; let P = im && (im[S.count >> 1] || im.find(Boolean)); if (!P) return null;
  const a = []; for (let i = 0; i < P.u.length; i += 5) if (P.u[i]) a.push(P.u[i]); a.sort((x, y) => x - y); const at = (f) => a[Math.min(a.length - 1, Math.floor(f * a.length))] * P.k, top = at(S.kind === 'mip' ? 0.9992 : 0.994), lo = S.kind === 'mip' ? at(0.55) : 0;
  // ordinary tissue sits in the middle greys: where nothing outshines it (FLAIR, diffusion), white is kept above it
  let hi = top; if (S.kind !== 'mip') { const t = a.filter((v) => v * P.k > 0.14 * top); hi = Math.max(top, 1.75 * t[t.length >> 1] * P.k); if (S.p.type === 'tse' && S.p.fatsat !== 'none' && S.p.te < 60) hi = Math.max(hi, 0.85 * tissueSignal(S.p, S.b0, 'synovial')); }                  // (PD fat sat, STIR: white is fluid, however thin a film of it there is)
  // the liver: one window for all the phases, so that what enhances is seen to; and fluid let go white, so that the liver is not black
  if (S.p.type === 'vibe' && S.kind !== 'mip') hi = 1.3 * tissueSignal(S.p, S.b0, 'liver', { cp: gdAt(68) }); if (S.p.type === 'haste') hi = Math.min(hi, 4.2 * tissueSignal(S.p, S.b0, 'liver'));
  if (!S.unit) S.unit = [20, 50, 100, 200, 500, 1000, 2000, 5000, 1e4, 2e4, 5e4].find((u) => u * hi > 380) || 1e5; return { w: Math.max(1e-6, hi - lo), l: (hi + lo) / 2 };
}
export function windowOf(S, set = 0) { const w = S.win && S.win[set]; if (w) return w; const a = autoWindow(S, set); if (a) (S.win = S.win || {})[set] = a; return a; }

/* The same slice from CT: HU, on a square of the same field of view. */
export function ctOf(S, i) {
  const was = S.cts.get(i); if (was) return was; const e = { im: null }; S.cts.set(i, e);
  ask({ kind: 'ct', geom: geomOf(S, i), fov: S.fov, n: 384, thk: Math.max(1, S.st.thk) }, { pr: 8, tag: 's' + S.id, model: S.model }).then((r) => { e.im = r; tell(S, i); }).catch(() => S.cts.delete(i)); return e;
}
/* A 3D volume cut in another plane. The voxel is a cube, so it is as sharp as the scan itself. */
export function reformat(S, orient) {
  const n = orient === 'ax' ? 200 : 210, st = { ...stack(orient, S.st.c), slices: n, thk: 1, gap: 0 }; return newSeries({ name: `${S.name}_mpr_${{ ax: 'tra', cor: 'cor', sag: 'sag' }[orient]}`, p: S.p, b0: S.b0, st, phase: orient === 'sag' ? S.phase : 'r', pose: S.pose, model: S.model, opt: S.opt, kind: 'mpr' });
}
/* A maximum intensity projection through a stack of transversals: seen from above, then turning
   about the head from the front. Bright vessels are kept, everything dimmer is hidden behind them. */
export async function project3d(S, turns = 12) {
  await wantAll(S, 3); const im = S.sets[0].im, n = im[0].n, m = S.count, zmm = S.st.thk, px = S.fov / n, H = Math.min(n, Math.round(m * zmm / px)), out = [];
  const mk = () => new Float32Array(n * n), axial = mk(); for (const s of im) for (let i = 0; i < axial.length; i++) { const v = s.u[i] * s.k; if (v > axial[i]) axial[i] = v; } out.push(axial);
  const step = 1.25;
  for (let t = 0; t < turns; t++) {
    const a = t / turns * Math.PI, ca = Math.cos(a), sa = Math.sin(a), pic = mk(), y0 = (n - H) >> 1, R = n * 0.46;
    for (let r = 0; r < H; r++) { const s = im[Math.max(0, Math.min(m - 1, Math.round((H - 1 - r) * px / zmm)))]; for (let c = 0; c < n; c++) { const u = c - n / 2; let best = 0; for (let w = -R; w < R; w += step) { const x = Math.round(n / 2 + u * ca - w * sa), y = Math.round(n / 2 + u * sa + w * ca); if (x < 0 || y < 0 || x >= n || y >= n) continue; const v = s.u[y * n + x]; if (v > best) best = v; } pic[(y0 + r) * n + c] = best * s.k; } }
    out.push(pic); await new Promise((ok) => setTimeout(ok, 0));
  }
  const M = newSeries({ name: S.name + '_MIP', p: S.p, b0: S.b0, st: { ...S.st, slices: out.length }, phase: S.phase, pose: S.pose, model: S.model, opt: S.opt, kind: 'mip' });
  M.sets[0].im = out.map((f) => { let h = 1e-9; for (const v of f) if (v > h) h = v; const u = new Uint16Array(f.length); for (let i = 0; i < u.length; i++) u[i] = f[i] / h * 65000; return { u, k: h / 65000, n }; }); M.done = out.length; M.at = 1; return M;
}

/* ---------------------------------------------------------------- drawing */
const pool = new Map();
function scratch(n) { let c = pool.get(n); if (!c) { c = document.createElement('canvas'); c.width = c.height = n; c.x = c.getContext('2d'); c.d = c.x.createImageData(n, n); pool.set(n, c); } return c; }
/* A picture, windowed, into a square of a canvas. */
export function paint(g, im, win, x, y, size, { zoom = 1, pan = [0, 0] } = {}) {
  const c = scratch(im.n), d = c.d.data, lo = win.l - win.w / 2, f = 255 / win.w, src = im.u || im.hu, k = im.u ? im.k : 1;
  for (let i = 0, j = 0; i < src.length; i++, j += 4) { const v = (src[i] * k - lo) * f; d[j] = d[j + 1] = d[j + 2] = v; d[j + 3] = 255; }
  c.x.putImageData(c.d, 0, 0); g.save(); g.beginPath(); g.rect(x, y, size, size); g.clip(); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'; const s = size * zoom; g.drawImage(c, x + (size - s) / 2 + pan[0] * size, y + (size - s) / 2 + pan[1] * size, s, s); g.restore();
}
