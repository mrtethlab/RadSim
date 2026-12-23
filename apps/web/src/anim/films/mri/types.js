/* MRI FILM, chapter 6: kinds of scan, each with its pictures and what it is for. The pictures are the
   baked scans (scripts/build-anim-mri.mjs): the same slice of the brain healthy and with a stroke, multiple sclerosis, a
   tumour and a haemorrhage, in each weighting; the lumbar spine with a fracture and a herniated disc;
   the knee with a torn meniscus; the liver with a cancer, a haemangioma, fat; the bile ducts with
   stones; the arteries of the brain with an aneurysm; the heart beating. Where a disease is, the film
   finds by comparing the picture with the healthy one (pics.js diff), so the marks follow the bake. */
import { backdrop, arrow, plot } from './draw.js';
import { layout, title } from './hires.js';
import { TISSUES } from '../../../core/mrTissue.js';

const PIX = { view: 'pixel' };

export function types(api, S) {
  const { px, span, rng, lerp } = api, H = S.H, P = S.P;
  /* Pictures in a row (or a grid on a tall screen): each { g, name, lab, c, crop, a }. Returns their
     boxes; marks(i, tileBox) converts a box in tile pixels to the screen. */
  function panels(list, { below = 58, top = 14, cols = null, max = 999, ar = 1 } = {}) {
    const bx = layout(px, list.length, { below, top, cols, max, ar });
    backdrop(px, bx.filter((_, i) => (list[i].a ?? 1) > 0));
    list.forEach((p, i) => {
      if (p.a === 0) return;
      H.image(`${p.g}/${p.name}/${i}`, P.tile(p.g, p.name), bx[i], { a: p.a ?? 1, crop: p.crop });
      if (p.lab) title(px, bx[i], p.lab, p.c || 'grey', p.a ?? 1);
    });
    const to = (i, tb) => {
      const p = list[i], [w, h] = P.size(p.g), [cx, cy, cw, ch] = p.crop || [0, 0, w, h], b = bx[i];
      return [b[0] + ((tb[0] - cx) / cw) * b[2] - 2, b[1] + ((tb[1] - cy) / ch) * b[3] - 2, (tb[2] / cw) * b[2] + 4, (tb[3] / ch) * b[3] + 4];
    };
    return { bx, to };
  }
  // the boxes round what differs from the healthy picture (cached)
  const memo = new Map();
  const found = (g, a, b, o = {}) => { const k = `${g}|${a}|${b}`; if (!memo.has(k)) memo.set(k, P.diff(g, a, b, o)); return memo.get(k); };
  const B = (name, seq) => ({ g: 'brain', name: `${name}.${seq}` });

  // ---------------------------------------------------------------- T1 and T2
  function t1t2(t) {
    panels([{ ...B('normal', 't1'), lab: 'T1', c: 'yellow' }, { ...B('normal', 't2'), lab: 'T2', c: 'cyan', a: span(t, 5, 6) }]);
  }
  // ---------------------------------------------------------------- FLAIR
  const flairT = (n) => TISSUES[n].t1[1];
  function flair(t) {
    if (t < 8.5) {
      // inversion recovery, and the brain at that TI (worked live): CSF goes black at its null point
      const W = px.W, Hh = px.H, wide = W > Hh * 1.1, ti = Math.min(2980, Math.max(0, t - 1) / 6 * 2980);
      const sz = wide ? Math.min(Hh - 76, W * 0.4) : Math.min(W - 24, Hh * 0.42), ib = wide ? [W - sz - W * 0.07, 12, sz, sz] : [(W - sz) / 2, 10, sz, sz];
      const pb = wide ? [W * 0.08, 30, W - sz - W * 0.07 - W * 0.08 - 58, 70] : [26, ib[1] + sz + 18, W - 70, 46];
      backdrop(px, [ib]);
      H.image('flair-live', S.liveImage(9000, 90, ti), ib);
      const cs = [['CSF', 'csf', 'cyan'], ['GREY (BRAIN)', 'gm', 'lav'], ['WHITE (BRAIN)', 'wm', 'pink']];
      plot(px, pb, cs.map(([lab, n, c]) => ({ f: (x) => 1 - 2 * Math.exp(-x / flairT(n)), c, label: lab })), { xmax: 4000, lo: -1, hi: 1, cursor: ti, zero: true });
      px.text(`TI ${Math.round(ti)}`, pb[0] + pb[2] / 2, pb[1] + pb[3] + 4, 'white', 1, 1, 'center');
      px.text('Mz', pb[0] - 12, pb[1], 'grey');
      api.keepOut([pb[0] - 14, pb[1] - 2, pb[2] + 40, pb[3] + 14]);
      if (t > 7) api.mark(ib, 'cyan', t);
      return;
    }
    const L = [{ ...B('ms', 't2'), lab: 'T2' }, { ...B('ms', 'flair'), lab: 'FLAIR', c: 'cyan' }];
    const { to } = panels(L);
    if (t > 11) for (const b of found('brain', 'ms.flair', 'normal.flair').slice(0, 6)) api.mark(to(1, b), 'yellow', t);
  }
  // ---------------------------------------------------------------- diffusion
  function walkers(box, trapped, t, seed) {
    const [x, y, w, h] = box;
    px.frame(x, y, w, h, 'dkgrey');
    if (trapped) for (let i = 0; i < 6; i++) for (let j = 0; j < 4; j++) px.circle(x + (i + 0.5) * w / 6, y + (j + 0.5) * h / 4, Math.min(w / 6, h / 4) * 0.46, 'plum', 0.8);
    for (let k = 0; k < 14; k++) {
      const r = rng(seed + k);
      let cx = x + r() * w, cy = y + r() * h;
      const sp = trapped ? 0.14 : 1;
      // a random walk, made of a sum of slow sines (the same at any t: a pure function of time)
      for (let q = 0; q < 4; q++) { const a = r() * 6.28, f = 0.6 + r() * 1.6; cx += Math.cos(a) * Math.sin(t * f + r() * 6) * 9 * sp; cy += Math.sin(a) * Math.cos(t * f * 1.1 + r() * 6) * 9 * sp; }
      cx = Math.max(x + 2, Math.min(x + w - 3, cx)); cy = Math.max(y + 2, Math.min(y + h - 3, cy));
      px.rect(cx - 1, cy - 1, 2, 2, 'cyan');
    }
  }
  function diffusion(t) {
    if (t < 6) {
      backdrop(px);
      const W = px.W, Hh = px.H, wide = W > Hh, w = wide ? Math.min(120, W * 0.36) : W - 40, h = wide ? 70 : 52;
      const b1 = wide ? [W / 2 - w - 10, 30, w, h] : [20, 16, w, h], b2 = wide ? [W / 2 + 10, 30, w, h] : [20, 16 + h + 18, w, h];
      walkers(b1, false, t, 70); walkers(b2, true, t, 90);
      px.text('FREE', b1[0], b1[1] - 7, 'cyan'); px.text('TRAPPED', b2[0], b2[1] - 7, 'plum');
      api.keepOut(b1); api.keepOut(b2);
      if (t > 3) api.mark(b2, 'plum', t);
      return;
    }
    const L = [{ ...B('stroke', 'flair'), lab: 'FLAIR' }, { ...B('stroke', 'dwi'), lab: 'DWI', c: 'white', a: span(t, 6, 7) }, { ...B('stroke', 'adc'), lab: 'ADC', c: 'grey', a: span(t, 10, 11) }];
    const { to } = panels(L);
    const f = found('brain', 'stroke.dwi', 'normal.dwi')[0], g = found('brain', 'stroke.adc', 'normal.adc')[0];
    if (t > 7.5 && f) api.mark(to(1, f), 'yellow', t);
    if (t > 11.5 && g) api.mark(to(2, g), 'cyan', t);
  }
  // ---------------------------------------------------------------- susceptibility
  function susceptibility(t) {
    const L = [{ ...B('bleed', 't2'), lab: 'T2' }, { ...B('bleed', 't2s'), lab: 'T2*', c: 'orange', a: span(t, 4, 5) }];
    const { to } = panels(L);
    const f = found('brain', 'bleed.t2s', 'normal.t2s');
    if (t > 5.5 && f[0]) api.mark(to(1, f[0]), 'orange', t);
    if (t > 9) for (const b of f.slice(1, 9)) api.mark(to(1, b), 'yellow', t);
  }
  // ---------------------------------------------------------------- gadolinium
  function gadolinium(t) {
    const ms = t > 9;
    const L = ms ? [{ ...B('ms', 't1'), lab: 'T1' }, { ...B('ms', 't1gd'), lab: 'T1 + GD', c: 'lime' }] : [{ ...B('tumour', 't1'), lab: 'T1' }, { ...B('tumour', 't1gd'), lab: 'T1 + GD', c: 'lime', a: span(t, 3, 4.5) }];
    const { to } = panels(L);
    const f = found('brain', ms ? 'ms.t1gd' : 'tumour.t1gd', ms ? 'ms.t1' : 'tumour.t1', { thr: 40 });
    if (!ms && t > 5 && f[0]) api.mark(to(1, f[0]), 'lime', t);
    if (ms && t > 9.2) for (const b of f.slice(0, 2)) api.mark(to(1, b), 'lime', t);
  }
  // ---------------------------------------------------------------- the spine
  const SPC = [40, 0, 176, 256];                                     // the spine's sagittal pictures, cropped to the column
  function fatsup(t) {
    const L = [{ g: 'spine', name: 'sick.t1s', lab: 'T1', crop: SPC }, { g: 'spine', name: 'sick.t2s', lab: 'T2', crop: SPC, a: span(t, 3, 4) }, { g: 'spine', name: 'sick.stir', lab: 'STIR', c: 'cyan', crop: SPC, a: span(t, 6, 7) }];
    const { to } = panels(L, { ar: SPC[3] / SPC[2] });
    const f = found('spine', 'sick.stir', 'normal.stir').slice().sort((a, b) => a[1] - b[1])[0];
    if (t > 8.5 && f) { api.mark(to(2, f), 'cyan', t); api.mark(to(0, f), 'yellow', t); }
  }
  function disc(t) {
    const AXC = [48, 40, 160, 160];
    const L = [{ g: 'spine', name: 'sick.t2s', lab: 'T2', crop: SPC }, { g: 'spine', name: 'normal.t2a', lab: 'NORMAL', crop: AXC, a: span(t, 4, 5) }, { g: 'spine', name: 'sick.t2a', lab: 'L4-L5', c: 'orange', crop: AXC, a: span(t, 4, 5) }];
    const { to } = panels(L, { ar: 1.25 });
    const d = found('spine', 'sick.t2s', 'normal.t2s').slice().sort((a, b) => b[1] - a[1])[0], h = found('spine', 'sick.t2a', 'normal.t2a').slice().sort((a, b) => b[1] - a[1])[0];   // the part in the canal, behind the disc
    if (t > 1.5 && t < 8 && d) api.mark(to(0, d), 'orange', t);
    if (t > 8 && h) api.mark(to(2, h), 'orange', t);
  }
  function knee(t) {
    const KC = [24, 24, 208, 208];
    const L = [{ g: 'knee', name: 'sick.pd', lab: 'PD', crop: KC }, { g: 'knee', name: 'sick.pdfs', lab: 'PD FAT-SAT', c: 'cyan', crop: KC, a: span(t, 3, 4) }];
    const { to } = panels(L);
    const f = found('knee', 'sick.pdfs', 'normal.pdfs', { thr: 40 });
    if (t > 5 && f[0]) api.mark(to(1, f[0]), 'cyan', t);
    if (t > 9 && f[1]) api.mark(to(1, f[1]), 'yellow', t);
  }
  // ---------------------------------------------------------------- angiography
  function inflow(t) {
    backdrop(px);
    const W = px.W, Hh = px.H, w = Math.min(W - 40, 220), x = (W - w) / 2, y = Hh * 0.18, h = 70;
    // the slab: still tissue saturated (grey), the vessel through it: fresh blood (white) flowing up
    px.rect(x, y, w, h, 'slate', 0.5); px.frame(x, y, w, h, 'mid');
    px.text('SLAB', x + 2, y + 2, 'grey');
    const vx = x + w * 0.55;
    px.rect(vx - 5, y - 20, 10, h + 40, 'dkred', 0.6);
    for (let k = 0; k < 24; k++) {
      const r = rng(500 + k), yy = y + h + 18 - ((t * 26 + k * 7) % (h + 40)), inSlab = yy < y + h && yy > y;
      const age = (y + h - yy) / h, c = !inSlab ? 'white' : age < 0.7 ? 'white' : 'peach';
      px.rect(vx - 4 + r() * 7, yy, 2, 2, c);
    }
    for (let k = 0; k < 30; k++) { const r = rng(800 + k), sx = x + r() * w, sy = y + r() * h; if (Math.abs(sx - vx) > 7) px.rect(sx, sy, 2, 2, 'mid', 0.8); }
    api.keepOut([x - 4, y - 22, w + 8, h + 44]);
    if (t > 4) api.mark([vx - 7, y - 2, 14, h + 4], 'white', t);
  }
  function mra(t) {
    if (t < 6) return inflow(t);
    const e = P.man.mra, u = (t - 6) * e.views / 9, k = Math.floor(u) % e.views, [w, h] = P.size('mra');          // once round in nine seconds
    const bx = layout(px, 1, { ar: h / w, below: 56, top: 14 });
    backdrop(px, bx);
    H.image('mra', P.tile('mra', `r${k}`), bx[0], { mix: [P.tile('mra', `r${(k + 1) % e.views}`), u % 1] });
    // the aneurysm, where it turns to in this view (model mm: x -38.6, y -6, z -15.6)
    const th = (u / e.views) * 2 * Math.PI, col = w / 2 - 0.5 - 38.6 * Math.cos(th) + 20 * Math.sin(th), row = 49.3;
    if (t > 9) api.mark([bx[0][0] + (col / w) * bx[0][2] - 5, bx[0][1] + (row / h) * bx[0][3] - 5, 10, 10], 'yellow', t, { live: true });
  }
  // ---------------------------------------------------------------- the dynamic liver
  const LIV = [['dyn.pre', 'BEFORE', 0], ['dyn.art', 'ARTERIAL', 25], ['dyn.pv', 'PORTAL', 68], ['dyn.del', 'DELAYED', 180]];
  function liver(t) {
    const W = px.W, Hh = px.H, wide = W > Hh * 1.1;
    // each phase comes up with its caption: before, arterial, portal, delayed
    const AT = [1, 4.2, 10.6, 14], show = Math.max(0, AT.filter((s) => t >= s).length - 1);
    const L = LIV.map(([name, lab], i) => ({ g: 'liver', name, lab, c: i === show ? 'yellow' : 'grey', a: span(t, AT[i], AT[i] + 0.8) }));
    const { bx, to } = panels(L, { cols: wide ? 4 : 2, top: wide ? 36 : 14, below: wide ? 60 : 92 });
    const f = found('liver', 'sick.t2', 'normal.t2').slice().sort((a, b) => b[1] - a[1]);
    // the curves: how bright each is over the minutes after the injection
    const pb = [Math.max(24, W / 2 - 80), bx[bx.length - 1][1] + bx[0][3] + 10, Math.min(160, W - 60), 26];
    const cur = { aorta: [0, 1, 0.6, 0.4], liver: [0, 0.3, 0.75, 0.6], hcc: [0, 0.85, 0.4, 0.25], haem: [0, 0.2, 0.55, 0.8] };
    const at = (v, s) => { const T = [0, 25, 68, 180]; for (let i = 1; i < 4; i++) if (s <= T[i]) return lerp(v[i - 1], v[i], (s - T[i - 1]) / (T[i] - T[i - 1])); return v[3]; };
    plot(px, pb, [['ARTERY', cur.aorta, 'red'], ['LIVER', cur.liver, 'peach'], ['HCC', cur.hcc, 'yellow'], ['HAEM', cur.haem, 'cyan']].map(([lab, v, c]) => ({ f: (s) => at(v, s), c, label: lab })), { xmax: 180, lo: 0, hi: 1.05, cursor: LIV[show][2] });
    api.keepOut([pb[0] - 2, pb[1] - 2, pb[2] + 34, pb[3] + 6]);
    if (show >= 1 && f[0]) api.mark(to(show, f[0]), 'yellow', t);
    if (show >= 2 && t > 12 && f[1]) api.mark(to(show, f[1]), 'cyan', t);
  }
  // ---------------------------------------------------------------- in and opposed phase
  function chemical(t) {
    if (t < 7) {
      backdrop(px);
      const W = px.W, Hh = px.H, cx = W / 2, cy = Hh * 0.3, r = Math.min(30, W / 6), ms = Math.max(0, t - 0.8) * 0.45;
      // fat precesses 3.4 ppm slower: 434 Hz at 3 T, so a half turn behind every 1.15 ms
      const pw = ms / 2.3 * 2 * Math.PI;
      px.circle(cx, cy, r, 'dkgrey');
      arrow(px, cx, cy, cx + r * Math.cos(-1.57), cy + r * Math.sin(-1.57), 'cyan', 1, 3);
      arrow(px, cx, cy, cx + r * 0.8 * Math.cos(-1.57 + pw), cy + r * 0.8 * Math.sin(-1.57 + pw), 'yellow', 1, 3);
      px.text('WATER', cx - r - 26, cy - r, 'cyan'); px.text('FAT', cx + r + 4, cy - r, 'yellow');
      px.text(`TE ${ms.toFixed(2)} ms`, cx, cy + r + 6, 'white', 1, 1, 'center');
      const opp = Math.abs((ms % 2.3) - 1.15) < 0.12, inn = ms > 2 && Math.abs((ms % 2.3)) < 0.12;
      if (opp) px.text('OPPOSED', cx, cy + r + 14, 'orange', 1, 1, 'center');
      if (inn) px.text('IN PHASE', cx, cy + r + 14, 'lime', 1, 1, 'center');
      api.keepOut([cx - r - 30, cy - r - 4, 2 * r + 60, 2 * r + 30]);
      return;
    }
    const L = [{ g: 'liver', name: 'fat.in', lab: 'IN PHASE', c: 'lime' }, { g: 'liver', name: 'fat.opp', lab: 'OPPOSED', c: 'orange', a: span(t, 9, 10) }];
    const { bx } = panels(L);
    if (t > 11) api.mark(bx[1], 'orange', t);
  }
  // ---------------------------------------------------------------- MRCP
  function mrcp(t) {
    const C = [56, 40, 144, 176];
    const L = [{ g: 'bile', name: 'mrcp', lab: 'MRCP', c: 'cyan', crop: C }, { g: 'bile', name: 'thin', lab: 'ONE SLICE', crop: [60, 80, 112, 112], a: span(t, 8, 9) }];
    const { to } = panels(L, { ar: 1.2 });
    // (bake: the stone in the common duct at col 137, row 171 of the projection; the gallbladder at 99, 140)
    if (t > 4) api.mark(to(0, [131, 164, 12, 13]), 'yellow', t);
    if (t > 9.5) api.mark(to(1, [86, 126, 26, 26]), 'yellow', t);
  }
  // ---------------------------------------------------------------- the heart
  function heart(t) {
    const e = P.man.heart, beat = 1.0, u = ((t % beat) / beat) * e.phases, f = Math.floor(u);
    const bx = layout(px, 1, { below: 82, top: 12 });
    backdrop(px, bx);
    H.image('heart', P.tile('heart', `p${f}`), bx[0], { mix: [P.tile('heart', `p${(f + 1) % e.phases}`), u % 1] });
    // the ECG under it, its R wave at the start of each beat
    const pb = [bx[0][0], bx[0][1] + bx[0][3] + 6, bx[0][2], 18];
    const ecg = (s) => { const u = ((s % beat) + beat) % beat / beat; return Math.exp(-(((u - 0.02) / 0.012) ** 2)) * 1 - Math.exp(-(((u - 0.05) / 0.01) ** 2)) * 0.3 + Math.exp(-(((u - 0.35) / 0.05) ** 2)) * 0.3 + Math.exp(-(((u - 0.9) / 0.03) ** 2)) * 0.15; };
    plot(px, pb, [{ f: (s) => ecg(t - 3 + s), c: 'lime' }], { xmax: 3, lo: -0.4, hi: 1.1, axis: 'ink' });
    api.keepOut(pb);
    if (t > 5) api.mark(bx[0], 'red', t);
  }
  // ---------------------------------------------------------------- function and chemistry
  function beyond(t) {
    const W = px.W, Hh = px.H, wide = W > Hh * 1.1;
    const bx = layout(px, 2, { below: 64, top: 16, cols: wide ? 2 : 1 });
    backdrop(px, bx);
    // fMRI: the brain at work, its motor cortex lighting as the hand moves (blocks of 4 s)
    const on = Math.floor(t / 4) % 2 === 1;
    H.image('bold', P.tile('planes', 'z56'), bx[0], {
      over: (g, w, h) => { if (!on) return; for (const [x, y, r] of [[0.66, 0.4, 0.07], [0.62, 0.48, 0.05]]) { const gr = g.createRadialGradient(x * w, y * h, 0, x * w, y * h, r * w); gr.addColorStop(0, 'rgba(255,163,0,0.95)'); gr.addColorStop(1, 'rgba(255,0,77,0)'); g.fillStyle = gr; g.fillRect(0, 0, w, h); } },
    });
    title(px, bx[0], 'fMRI: HAND MOVING', on ? 'orange' : 'grey');
    // spectroscopy: the brain's chemicals by their own small frequency shifts
    const sb = bx[1], peaks = [[2.0, 1, 'NAA'], [3.0, 0.55, 'CR'], [3.2, 0.62, 'CHO'], [3.55, 0.3, 'MI']];
    px.frame(sb[0], sb[1], sb[2], sb[3], 'dkgrey');
    const a = span(t, 2, 4);
    plot(px, [sb[0] + 6, sb[1] + 10, sb[2] - 12, sb[3] - 24], [{ f: (x) => { const ppm = 4 - x; let s = 0; for (const [p, h] of peaks) s += h * Math.exp(-(((ppm - p) / 0.035) ** 2)); return s * a; }, c: 'lime' }], { xmax: 3, lo: 0, hi: 1.1 });
    for (const [p, h, lab] of peaks) { const x = sb[0] + 6 + ((4 - p) / 3) * (sb[2] - 12); px.text(lab, x - 5, sb[1] + 10 + (sb[3] - 24) * (1 - h * a) - 8, 'lime', a); }
    px.text('4    PPM    1', sb[0] + sb[2] / 2, sb[1] + sb[3] - 9, 'grey', 1, 1, 'center');
    title(px, sb, 'SPECTROSCOPY', 'lime');
    api.keepOut(sb);
    if (t > 8) api.mark(bx[on ? 0 : 1], on ? 'orange' : 'lime', t);
  }

  const steps = [
    {
      title: 'T1 and T2', dur: 12, ...PIX, scale: '10 cm', frame: t1t2,
      caption: [
        { from: 0.5, to: 5, text: '<b>T1-weighted</b>: fat bright, fluid dark, the brain\'s grey and white matter crisp. The anatomy, and the scan gadolinium shows on.' },
        { from: 5, to: 12, text: '<b>T2-weighted</b>: fluid bright. Swelling, cysts, inflammation: most disease holds extra water and shows here.' },
      ],
    },
    {
      title: 'FLAIR', dur: 18, ...PIX, scale: '10 cm', frame: flair,
      caption: [
        { from: 0.5, to: 7, text: 'An <b>inversion pulse</b> first turns M upside down. As it recovers, image at the moment the fluid\'s M passes through zero…' },
        { from: 7, to: 11, text: '…and the fluid is black: <b>FLAIR</b>, a T2 without the bright fluid.' },
        { from: 11, to: 18, text: 'Multiple sclerosis: plaques beside the ventricles, lost against bright fluid on T2, stand out on FLAIR.' },
      ],
    },
    {
      title: 'Diffusion', dur: 18, ...PIX, scale: '10 cm', frame: diffusion,
      caption: [
        { from: 0.5, to: 6, text: '<b>Diffusion</b>: strong gradient pulses dim the water that wanders. Water hemmed in by swollen cells stays bright.' },
        { from: 6, to: 10.5, text: 'A stroke an hour old: nothing on FLAIR yet, but bright on <b>DWI</b>…' },
        { from: 10.5, to: 18, text: '…and dark on the <b>ADC</b> map, which measures the wandering. Stroke is the scan\'s first question.' },
      ],
    },
    {
      title: 'Susceptibility', dur: 13, ...PIX, scale: '10 cm', frame: susceptibility,
      caption: [
        { from: 0.5, to: 5, text: 'A gradient echo without the 180° keeps T2*: iron disturbs the field round it.' },
        { from: 5, to: 9, text: 'So blood turns black on <b>T2*</b> (and on SWI, its sharper cousin): a haemorrhage…' },
        { from: 9, to: 13, text: '…and old microbleeds, invisible on T2, blooming larger than they are.' },
      ],
    },
    {
      title: 'Gadolinium', dur: 15, ...PIX, scale: '10 cm', frame: gadolinium,
      caption: [
        { from: 0.5, to: 4.5, text: '<b>Gadolinium</b>, injected, shortens T1: where it collects is bright on T1.' },
        { from: 4.5, to: 9, text: 'A healthy brain keeps it in the blood. A tumour\'s leaky rim takes it up: ring enhancement round a dead centre.' },
        { from: 9, to: 15, text: 'New multiple sclerosis plaques enhance too: a sign of disease that is active now.' },
      ],
    },
    {
      title: 'Fat suppression', dur: 15, ...PIX, scale: '10 cm', frame: fatsup,
      caption: [
        { from: 0.5, to: 6, text: 'Fat is bright on T1 and on fast T2, and the marrow of the bones is full of it. It can hide water.' },
        { from: 6, to: 10, text: '<b>STIR</b> (an inversion timed to null fat) or a fat-sat pulse switches it off.' },
        { from: 10, to: 15, text: 'L1: a fracture\'s bone-marrow oedema, dark on T1, bright on STIR.' },
      ],
    },
    {
      title: 'The spine', dur: 13, ...PIX, scale: '10 cm', frame: disc,
      caption: [
        { from: 0.5, to: 8, text: '<b>T2</b> of the lumbar spine: the discs\' water is bright. The L4-L5 disc is dark, dried out, and bulges backward.' },
        { from: 8, to: 13, text: 'Across it, axial T2: the disc has <b>herniated</b> into the canal, pressing on a nerve root.' },
      ],
    },
    {
      title: 'Joints', dur: 13, ...PIX, scale: '10 cm', frame: knee,
      caption: [
        { from: 0.5, to: 5, text: '<b>Proton density</b> with fat-sat is the joints\' workhorse: cartilage, ligaments, menisci, marrow.' },
        { from: 5, to: 9, text: 'Bright bone bruising in the tibia…' },
        { from: 9, to: 13, text: '…and a tear through the back of the meniscus: a bright line in the black wedge.' },
      ],
    },
    {
      title: 'Angiography', dur: 17, ...PIX, scale: '10 cm', frame: mra,
      caption: [
        { from: 0.5, to: 6, text: '<b>Time of flight</b>: rapid pulses wear down the still tissue\'s signal; blood flowing in fresh is bright. No contrast needed.' },
        { from: 6, to: 11, text: 'Slices stacked, their brightest points projected, turned: the arteries of the brain.' },
        { from: 11, to: 17, text: 'An <b>aneurysm</b> at the fork of the right middle cerebral artery.' },
      ],
    },
    {
      title: 'The dynamic liver', dur: 20, ...PIX, scale: '10 cm', frame: liver,
      caption: [
        { from: 0.5, to: 4.2, text: 'Gadolinium injected, then 3D T1 scans timed to its passage.' },
        { from: 4.2, to: 10.6, text: '<b>Arterial</b>: a liver cancer (HCC), fed by the hepatic artery, lights up first…' },
        { from: 10.6, to: 14, text: '…and in the <b>portal</b> phase washes out, darker than the liver round it.' },
        { from: 14, to: 20, text: 'A harmless <b>haemangioma</b> fills slowly from its edge and stays bright.' },
      ],
    },
    {
      title: 'In and opposed phase', dur: 15, ...PIX, scale: '10 cm', frame: chemical,
      caption: [
        { from: 0.5, to: 7, text: 'Fat precesses a little slower than water. Every 1.15 ms at 3 T they point opposite ways, then together again.' },
        { from: 7, to: 15, text: 'Read the echo when they are opposed and they cancel: a <b>fatty liver</b> darkens. Its fat can even be measured.' },
      ],
    },
    {
      title: 'MRCP', dur: 14, ...PIX, scale: '10 cm', frame: mrcp,
      caption: [
        { from: 0.5, to: 4, text: 'A very long TE: only still fluid keeps its signal. The bile ducts and gallbladder, with no contrast: <b>MRCP</b>.' },
        { from: 4, to: 8, text: 'Stones are black. One is stuck in the common duct, which has widened above it.' },
        { from: 8, to: 14, text: 'More in the gallbladder: hidden in the projection, plain on a single slice.' },
      ],
    },
    {
      title: 'The beating heart', dur: 12, ...PIX, scale: '10 cm', frame: heart,
      caption: [
        { from: 0.5, to: 5, text: 'A <b>balanced</b> gradient echo, fast, with blood bright, timed to the ECG over many beats.' },
        { from: 5, to: 12, text: 'Put together, a film of one beat: a <b>cine</b>. How well the heart pumps, its walls and valves.' },
      ],
    },
    {
      title: 'Function and chemistry', dur: 14, ...PIX, scale: '10 cm', frame: beyond,
      caption: [
        { from: 0.5, to: 7, text: '<b>fMRI</b>: working brain draws in oxygenated blood, which changes T2* a little. Fast EPI catches it as the hand moves.' },
        { from: 7, to: 14, text: '<b>Spectroscopy</b>: no picture, but the chemicals in one spot, each at its own small shift in frequency.' },
      ],
    },
  ];
  return { title: 'Kinds of scan', steps };
}
