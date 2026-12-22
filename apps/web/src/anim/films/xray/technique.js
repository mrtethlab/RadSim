/* X-RAY FILM: the technique's steps (order.js places them). mA times time; a short time against motion; the
   focal spot's blur; what kV does to a chest; the exposure index, and why a digital image hides a
   wrong exposure; the dose of each exam. The pictures are the app's own films (scripts/build-anim-xray.mjs). */
import { gallery, bars } from '../../kit/gallery.js';
import { layout, show, painter } from '../../kit/picture.js';
import { arrow } from '../mri/draw.js';
import { chambers } from './aec.js';

export function technique(api, S) {
  const { px, sfx, span, lerp, clamp01 } = api, P = S.pics;
  const wide = () => px.W > px.H;

  // a picture smeared: along x by `len` of its pixels (motion), or all round by radius r (penumbra)
  const cache = new Map();
  const smear = (key, name, { len = 0, r = 0 }) => {
    if (cache.has(key)) return cache.get(key);
    const im = P.tile('hand', name), cv = document.createElement('canvas'); cv.width = im.width; cv.height = im.height;
    const g = cv.getContext('2d'), off = [];
    if (len) for (let i = 0; i < len * 2; i++) off.push([(i / (len * 2 - 1) - 0.5) * len, 0]);
    else for (let y = -r; y <= r; y += 0.5) for (let x = -r; x <= r; x += 0.5) if (Math.max(Math.abs(x), Math.abs(y)) <= r) off.push([x, y]);
    off.forEach(([x, y], i) => { g.globalAlpha = 1 / (i + 1); g.drawImage(im, x, y); });
    cache.set(key, cv); return cv;
  };

  // two exposures as areas: mA up, time across; equal areas, equal photons
  const EXP = [[200, 0.1, 'yellow'], [400, 0.05, 'cyan']];
  function areas(t) {
    px.fillAll('ink');
    const w = Math.min(200, px.W - 40), h = 88, x = Math.round((px.W - w) / 2) + 8, y = 24, X = (s) => x + s / 0.12 * w, Y = (ma) => y + h - ma / 450 * h;
    px.line(x, y, x, y + h, 'mid'); px.line(x, y + h, x + w, y + h, 'mid');
    px.text('mA', x - 4, y - 2, 'mid', 1, 1, 'right'); px.text('s', x + w + 4, y + h - 3, 'mid');
    for (const v of [200, 400]) px.text(String(v), x - 4, Y(v) - 2, 'grey', 1, 1, 'right');
    for (const v of [0.05, 0.1]) px.text(String(v), X(v), y + h + 4, 'grey', 1, 1, 'center');
    EXP.forEach(([ma, s, c], i) => {
      const k = span(t, 0.8 + i * 4, 3 + i * 4, api.ease.linear), gone = i === 0 && t > 5 ? 0.35 : 1;
      if (k <= 0) return;
      px.rect(x + 1, Y(ma), (X(s) - x) * k, y + h - Y(ma), c, 0.28 * gone); px.frame(x + 1, Y(ma), Math.max(1, (X(s) - x) * k), y + h - Y(ma), c, gone);
      if (k >= 1) px.text('20 mAs', i ? x + 6 : X(0.075), Y(ma) + (i ? 5 : 6), c, 1, 1, i ? 'left' : 'center');
    });
    // the photons each has made, counted below
    const by = y + h + 16;
    EXP.forEach(([, , c], i) => {
      const k = span(t, 0.8 + i * 4, 3 + i * 4, api.ease.linear), n = Math.floor(k * 100);
      for (let q = 0; q < n; q++) px.rect(x + q * Math.floor(w / 100) + 1, by + i * 6, 1, 3, c);
    });
    api.keepOut([x - 24, y - 6, w + 40, h + 40]);
  }

  // the focal spot's blur: rays from the spot's two edges past a small object onto the receptor
  function penumbra(t) {
    px.fillAll('ink');
    const W = wide(), k = span(t, 5, 8), f = lerp(3, 14, k), gx = W ? Math.round(px.W * 0.27) : Math.round(px.W / 2), top = 22, det = W ? px.H - 34 : 96, ob = lerp(top + (det - top) * 0.72, top + (det - top) * 0.72, k);
    const xs = [gx - f, gx + f], edge = gx, M = (det - top) / (ob - top), hit = xs.map((x) => x + (edge - x) * M);
    px.rect(gx - f, top - 3, 2 * f, 3, 'yellow');
    px.rect(edge, ob - 2, 26, 5, 'bone');
    for (let i = 0; i < 2; i++) px.line(xs[i], top, hit[i], det, 'yellow', 0.7);
    px.rect(gx - 62, det, 124, 3, 'slate');
    const [a, b] = [Math.min(...hit), Math.max(...hit)];
    for (let x = gx - 60; x < gx + 60; x++) { const v = clamp01((x - a) / Math.max(1, b - a)), g = Math.round(lerp(20, 225, v)); px.rect(x, det + 5, 1, 7, `rgb(${g},${g},${g})`); }
    api.mark([a - 2, det - 2, b - a + 4, 16], 'orange', t);
    api.keepOut([gx - 62, top - 6, 124, det - top + 20]);
    const im = P.tile('hand', 'wrist.pa'), ar = im.height / im.width, w = W ? Math.min((px.H - 66) / ar, px.W * 0.4) : Math.min((px.H - 116 - 58) / ar, px.W - 20);
    const bx = W ? [Math.round(px.W * 0.72 - w / 2), 16, w, w * ar] : [Math.round((px.W - w) / 2), 116, w, w * ar];
    show(api, k < 0.5 ? im : smear('spot', 'wrist.pa', { r: 2.5 }), bx, { label: k < 0.5 ? 'SMALL SPOT 0.6 mm' : 'LARGE SPOT 1.2 mm', c: k < 0.5 ? 'lime' : 'orange' });
  }

  // the exposure index: three exposures, the same grey on the screen; the index and the grain tell them apart
  const EI = [['under', 'TOO LITTLE', -9, 'orange'], ['right', 'RIGHT', 0, 'lime'], ['over', 'TOO MUCH', 9, 'red']];
  function index(t) {
    px.fillAll('ink');
    const B = layout(px, 3, { ar: 0.9, top: 14, below: 82, cols: wide() ? 3 : null });
    EI.forEach(([n, lab, di, c], i) => {
      const a = span(t, 0.3 + i * 0.8, 1 + i * 0.8), im = P.tile('handfull', n);
      show(api, im, B[i], { crop: [96, 150, 180, 162], label: lab, c, a });
      // the deviation index: 0 on target, each step of 1 about 26 % in dose
      const k = span(t, 6, 7.5), y = B[i][1] + B[i][3] + 5, w = B[i][2], x0 = B[i][0] + w / 2;
      px.rect(B[i][0], y + 2, w, 1, 'dkgrey', k); px.rect(x0, y, 1, 5, 'mid', k);
      px.rect(Math.min(x0, x0 + di / 10 * w / 2 * k), y, Math.abs(di / 10 * w / 2 * k) + 1, 5, c, k);
      px.text('DI ' + (di > 0 ? '+' : '') + di, x0, y + 8, c, k, 1, 'center');
    });
    const f = t < 6 ? 0 : t < 13 ? 0 : 2; if (t > 3 && t < 6 || t > 13) api.mark(B[f], EI[f][3], t);
    api.keepOut([0, 6, px.W, B[2][1] + B[2][3] + 12]);
  }

  // effective doses (mSv): Mettler et al., Radiology 2008; background 3 mSv a year
  const DOSE = [['HAND, FOOT', 0.001, '0.001', 'lime'], ['CHEST PA', 0.02, '0.02', 'lime'], ['SKULL', 0.1, '0.1', 'yellow'], ['PELVIS', 0.6, '0.6', 'orange'], ['ABDOMEN', 0.7, '0.7', 'orange'], ['L-SPINE', 1.5, '1.5', 'red'], ['BACKGROUND, 1 YEAR', 3, '3 mSv', 'blue']];

  const steps = [
    {
      title: 'mA and time', dur: 14, view: 'pixel', fadeIn: 0.4, frame: areas,
      cues: [[0.8, () => sfx.blip(660)], [4.8, () => sfx.blip(990)]],
      caption: [
        { from: 0.5, to: 4.8, text: 'The tube current (mA) sets how many electrons cross each second; the time, for how long. Together, the <b>mAs</b>: how many photons are made.', corner: true },
        { from: 4.8, to: 14, text: 'Twice the mA for half the time: the same mAs, the same photons, the same image. Double the mAs and there are twice as many.', corner: true },
      ],
    },
    gallery(api, {
      title: 'A short time stops motion', dur: 11, scale: '1 cm',
      pics: [{ src: P.tile('hand', 'wrist.pa'), label: 'STILL', c: 'lime' }, { src: () => smear('move', 'wrist.pa', { len: 9 }), label: 'MOVED 2.5 mm', c: 'orange', at: 2.5 }],
      marks: [[4, 11, 1, [0.12, 0.5, 0.55, 0.3], 'orange']],
      caption: [{ from: 0.4, to: 11, text: 'If the part moves while the beam is on, every edge is smeared along its path. High mA lets the time be <b>short</b>; a rested, supported limb and held breath do the rest.' }],
    }),
    {
      title: 'Penumbra', dur: 14, view: 'pixel', frame: penumbra,
      caption: [
        { from: 0.5, to: 5, text: 'The focal spot has a width, so an edge casts a soft shadow, the <b>penumbra</b>. A small spot keeps it narrow: the choice for hands and feet.', corner: true },
        { from: 5, to: 14, text: 'A large spot takes the heat of a big exposure, but blurs more. The blur is spot × OID ÷ SOD: a part close to the detector hides it.', corner: true },
      ],
    },
    gallery(api, {
      title: 'kV for the exam', dur: 13, scale: '10 cm',
      pics: [{ src: P.tile('chest', 'lowkv'), label: '60 kV', c: 'orange' }, { src: P.tile('chest', 'pa'), label: '120 kV', c: 'lime', at: 3 }],
      marks: [[0.5, 5, 0, [0.12, 0.25, 0.28, 0.5], 'orange'], [7, 13, 1, [0.38, 0.3, 0.26, 0.55], 'lime']],
      caption: [
        { from: 0.4, to: 5, text: 'A chest at 60 kV: the ribs stand out, over the lungs the image is for, and the middle is a white block.' },
        { from: 5, to: 13, text: 'At 120 kV bone fades: the lung shows between and behind the ribs, and the spine and vessels appear through the heart. Bone exams go the other way: low kV, for contrast.' },
      ],
    }),
    {
      title: 'The exposure index', dur: 19, view: 'pixel', scale: '1 cm', frame: index,
      caption: [
        { from: 0.4, to: 6, text: 'Rescaling gives all three the same brightness. Too few photons shows only as <b>noise</b>.', corner: true },
        { from: 6, to: 13, text: 'So the system reports an <b>exposure index</b>, and its <b>deviation index</b> (DI): 0 on target, −3 half the exposure wanted, +3 double it.', corner: true },
        { from: 13, to: 19, text: 'Eight times too much looks the best of all, and gives the patient eight times the dose for nothing. Read the index, not the grey.', corner: true },
      ],
    },
    chambers(api, S),
    {
      title: 'The dose', dur: 13, view: 'pixel',
      frame(t) { px.fillAll('ink'); const w = Math.min(px.W - 12, 330); bars(api, [Math.round((px.W - w) / 2), 18, w, 112], DOSE, t, { max: 3, log: 0.0004, lab: 78, every: 0.6 }); },
      caption: [
        { from: 0.5, to: 6, text: 'Typical <b>effective doses</b>, on a scale where each step is ten times the last: a chest film is about two or three days of natural background.', corner: true },
        { from: 6, to: 13, text: 'As low as reasonably achievable: the right exam, once, <b>collimated</b> to the part, at the exposure it needs. A repeat doubles it.', corner: true },
      ],
    },
  ];
  void arrow; void painter;
  return steps;
}
