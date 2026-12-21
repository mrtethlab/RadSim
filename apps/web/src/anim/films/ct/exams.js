/* CT FILM, chapter 7: the exams. One machine, many examinations: the head in an emergency and its
   perfusion, the lungs at high resolution, contrast timed to the pulmonary arteries and to the aorta,
   projections and 3D renderings, a tumour through the phases, trauma, stones, two energies, the heart
   frozen by its ECG; who may not have contrast, what each exam costs in dose, and which CT answers
   which question. The pictures are the shipped models in Hounsfield units, a disease painted into the
   tissue (scripts/build-anim-ct.mjs). */
import { BodyMaterials } from '../../../core/materials.js';
import { gallery, table, bars } from '../../kit/gallery.js';
import { greyCanvas, layout, show, point } from '../../kit/picture.js';
import { plot } from '../mri/draw.js';

// a perfusion map's colours: black, blue, green, yellow, red
const RAMP = [[0, 0, 0], [40, 20, 120], [20, 90, 220], [20, 190, 120], [240, 220, 60], [230, 50, 30]];
const rainbow = (v) => { const x = Math.min(0.9999, v) * (RAMP.length - 1), i = Math.floor(x), f = x - i; return RAMP[i].map((c, k) => c + (RAMP[i + 1][k] - c) * f); };

export function exams(api, S) {
  const { px, span, lerp, sfx } = api, P = S.pics, T = (g, n) => P.tile(g, n);
  const memo = new Map(), once = (k, f) => { if (!memo.has(k)) memo.set(k, f()); return memo.get(k); };
  const map = (n) => () => once('map' + n, () => { const g = P.greys('head', n), t = T('head', n); return greyCanvas(g, t.width, t.height, { rgb: rainbow }); });
  // what is lost and what may be saved: flow under a third of normal, against delay beyond 6 s
  const mismatch = () => once('mis', () => {
    const f = P.greys('head', 'flow'), d = P.greys('head', 'late'), b = P.greys('head', 'normal'), t = T('head', 'flow'), W = t.width, cv = greyCanvas(b, W, t.height), g = cv.getContext('2d'), id = g.getImageData(0, 0, W, t.height);
    for (let i = 0; i < d.length; i++) if (d[i] > 0.5) { const c = f[i] < 0.14 ? [235, 60, 60] : [70, 210, 110]; for (let k = 0; k < 3; k++) id.data[i * 4 + k] = id.data[i * 4 + k] * 0.35 + c[k] * 0.65; }
    g.putImageData(id, 0, 0); return cv;
  });
  // the rendering's frames: a class and a shade in each byte
  const TINT = [[0, 0, 0], [240, 226, 196], [225, 60, 45], [205, 125, 85]];
  const vr = (k) => once('vr' + k, () => { const g = P.greys('vr', 'f' + k), t = T('vr', 'f' + k); return greyCanvas(Float32Array.from(g, (v) => Math.round(v * 255)), t.width, t.height, { lo: 0, hi: 255, rgb: (v) => { const q = Math.round(v * 255), c = TINT[q >> 6], s = (q & 63) / 63; return c.map((x) => x * s); } }); });
  const iodine = () => once('iod', () => { const g = P.greys('abdomen', 'de.iodine'), t = T('abdomen', 'de.iodine'); return greyCanvas(g, t.width, t.height, { lo: 0.02, hi: 0.95, gamma: 0.75, rgb: (v) => [255 * Math.min(1, v * 1.7), 255 * Math.max(0, v * 1.5 - 0.35), 255 * Math.max(0, v * 3 - 2)] }); });
  // the heart, sharp, and over a whole beat: its outline at several sizes on top of each other
  const HEART = [116, 34, 150, 118];
  const heart = (blur) => once('heart' + blur, () => {
    const im = T('chest', 'aorta'), k = 3, cv = document.createElement('canvas'); cv.width = HEART[2] * k; cv.height = HEART[3] * k; const g = cv.getContext('2d'), n = blur ? 10 : 1;
    for (let i = 0; i < n; i++) { const s = blur ? 1 + 0.13 * Math.sin(i / n * 2 * Math.PI) : 1, w = HEART[2] / s, h = HEART[3] / s; g.globalAlpha = 1 / (i + 1); g.drawImage(im, HEART[0] + (HEART[2] - w) / 2, HEART[1] + (HEART[3] - h) / 2, w, h, 0, 0, cv.width, cv.height); }
    return cv;
  });

  // ---------------------------------------------------------------- 3D: a slab's brightest, then a surface
  function render3d(t) {
    px.fillAll('ink');
    const wide = px.W > px.H, B = layout(px, 3, { ar: 1.5, top: 14, below: 56, cols: wide ? 3 : null });
    show(api, T('mip', 'slice'), B[0], { label: 'ONE SLICE' });
    if (t > 3) show(api, T('mip', 'mip'), B[1], { label: 'BRIGHTEST OF 40 mm', a: span(t, 3, 3.8), c: t < 9 ? 'yellow' : 'grey' });
    if (t > 9) { const f = (t - 9) * 2, k = Math.floor(f) % 12; show(api, vr(k), B[2], { label: '3D RENDERING', a: span(t, 9, 9.8), c: 'yellow' }); const m = f % 1; if (m > 0.01 && t > 10) show(api, vr((k + 1) % 12), B[2], { a: m }); }
  }
  // the aneurysm, measured across: the picture is 1 mm a pixel
  const AAA = [130, 94, 192, 157];                      // its left, top, right and bottom edges on the tile (px = mm)
  // ---------------------------------------------------------------- two energies: iodine and bone against kV
  const muI = (E) => BodyMaterials.muIodinePerConc(E), muB = (E) => BodyMaterials.muById(18, E) - BodyMaterials.muWater(E), w70 = (E) => BodyMaterials.muWater(E);
  // both scaled to 300 HU at 65 keV (about a 120 kV beam's mean)
  const hu = (f) => (E) => 300 * (f(E) / w70(E)) / (f(65) / w70(65));
  function energies(t) {
    px.fillAll('ink');
    const w = Math.min(210, px.W - 60), x = Math.round((px.W - w) / 2) - 4, y = 24, h = 100, E0 = 40, up = 40 + 100 * span(t, 0.6, 4, api.ease.linear);
    const pl = plot(px, [x, y, w, h], [{ f: (e) => (e + E0 <= up ? hu(muI)(e + E0) : null), c: 'orange', label: 'IODINE' }, { f: (e) => (e + E0 <= up ? hu(muB)(e + E0) : null), c: 'bone', label: 'CALCIUM' }], { xmax: 100, lo: 0, hi: 900 });
    px.text('HU', x - 3, y - 2, 'mid', 1, 1, 'right'); for (const e of [40, 80, 120]) px.text(String(e), pl.X(e - E0), y + h + 3, 'grey', 1, 1, 'center'); px.text('keV', x + w + 3, y + h + 3, 'mid');
    if (t > 5) for (const [e, c, s] of [[52, 'cyan', '80 kV'], [82, 'pink', '140 kV + TIN']]) { const a = span(t, e < 60 ? 5 : 6, e < 60 ? 5.6 : 6.6); px.line(pl.X(e - E0), y, pl.X(e - E0), y + h, c, a, 2); px.text(s, pl.X(e - E0) + 3, y + 2, c, a); for (const [f, k] of [[muI, 'orange'], [muB, 'bone']]) px.circle(pl.X(e - E0), pl.Y(hu(f)(e)), 3, k, a); }
    api.keepOut([x - 14, y - 6, w + 50, h + 18]);
  }
  // ---------------------------------------------------------------- the ECG and its window
  const ecg = (u) => { const g = (c, s, a) => a * Math.exp(-(((u - c) / s) ** 2)); return g(0.16, 0.025, 0.12) + g(0.272, 0.008, -0.12) + g(0.29, 0.009, 1) + g(0.31, 0.009, -0.22) + g(0.52, 0.045, 0.24); };
  function gating(t) {
    px.fillAll('ink');
    const W = px.W - 16, x0 = 8, y = 44, beats = px.W > 200 ? 4 : 2.6, on = t > 5.5;
    if (on) for (let b = -1; b < beats; b++) { const c = (b + 0.29 + 0.74) / beats * W + x0, w = 0.16 / beats * W, a = span(t, 5.5, 6.3); if (c - w / 2 > x0 && c + w / 2 < x0 + W) { px.rect(c - w / 2, 16, w, 36, 'cyan', 0.3 * a); px.frame(c - w / 2, 16, w, 36, 'cyan', a); } }
    else { const k = span(t, 1, 5, api.ease.linear); px.rect(x0, 50, W * k, 3, 'orange', 0.9); }
    let last = null; for (let i = 0; i < W; i++) { const u = (i / W * beats) % 1, yy = y - 24 * ecg(u); if (last != null) px.line(x0 + i - 1, last, x0 + i, yy, 'lime'); last = yy; }
    api.keepOut([0, 12, px.W, 44]);
    const B = layout(px, 2, { ar: HEART[3] / HEART[2], top: 68, below: 56, cols: px.W > px.H ? 2 : null });
    show(api, heart(1), B[0], { label: 'THE WHOLE BEAT', c: 'orange', a: span(t, 1, 2) });
    if (on) show(api, heart(0), B[1], { label: 'DIASTOLE ONLY', c: 'cyan', a: span(t, 6.3, 7.2) });
  }

  // typical effective doses, mSv
  const DOSE = [['LUNG SCREENING', 1.5, '1.5', 'lime'], ['HEAD', 2, '2', 'lime'], ['STONE, LOW DOSE', 3, '3', 'yellow'], ['CHEST', 6, '6', 'orange'], ['ABDOMEN, PELVIS', 8, '8', 'orange'], ['THREE PHASES', 20, '20', 'red'], ['BACKGROUND, 1 YEAR', 3, '3 mSv', 'blue']];

  const steps = [
    gallery(api, {
      title: 'The head, at once', dur: 27, scale: '10 cm', fadeIn: 0.4,
      pics: [{ src: T('head', 'normal'), label: 'NORMAL', c: 'lime' }, { src: T('head', 'bleed'), label: 'HAEMORRHAGE', at: 4 }, { src: T('head', 'epidural'), label: 'EPIDURAL', at: 9 }, { src: T('head', 'subdural'), label: 'SUBDURAL', at: 14.5 }, { src: T('head', 'stroke'), label: 'STROKE', at: 20 }],
      marks: [[4.5, 9, 1, [0.27, 0.38, 0.18, 0.24]], [9.5, 14.5, 2, [0.68, 0.24, 0.18, 0.44], 'orange'], [15, 20, 3, [0.68, 0.1, 0.18, 0.76], 'orange'], [20.5, 27, 4, [0.6, 0.31, 0.26, 0.32], 'cyan']],
      caption: [
        { from: 0.4, to: 4, text: 'Seconds long, no contrast, for any sudden trouble in the head. First question: is there blood?' },
        { from: 4, to: 9, text: 'Fresh blood is dense, 60 to 70 HU: <b>white</b>. Here it has burst into the brain itself.' },
        { from: 9, to: 14.5, text: '<b>Epidural</b>: an artery torn by a fracture, peeling the dura off the bone. A lens, stopped at the sutures.' },
        { from: 14.5, to: 20, text: '<b>Subdural</b>: torn veins, blood spread under the dura in a crescent. The brain is squeezed and its middle pushed across.' },
        { from: 20, to: 27, text: '<b>Stroke</b>: hours on, the starved territory turns dark. In the first hours the scan can look normal: its job then is to exclude blood, before a clot is dissolved.' },
      ],
    }),
    gallery(api, {
      title: 'Perfusion', dur: 22, scale: '10 cm',
      pics: [{ src: T('head', 'normal'), label: 'PLAIN CT' }, { src: map('flow'), label: 'BLOOD FLOW', at: 3.5 }, { src: map('late'), label: 'DELAY', at: 9 }, { src: mismatch, label: 'LOST, SAVEABLE', at: 14 }],
      marks: [[4, 9, 1, [0.6, 0.28, 0.24, 0.38], 'white'], [9.5, 14, 2, [0.6, 0.28, 0.24, 0.38], 'white'], [15, 22, 3, [0.6, 0.28, 0.24, 0.38], 'white']],
      caption: [
        { from: 0.4, to: 3.5, text: 'The same stroke, two hours in: nothing to see yet.' },
        { from: 3.5, to: 9, text: 'So the brain is scanned over and over for a minute as contrast washes through. From each voxel’s curve: its <b>blood flow</b>...' },
        { from: 9, to: 14, text: '...and how late the contrast <b>arrives</b>, by the long way round.' },
        { from: 14, to: 22, text: 'Almost no flow: already lost (red). Late, but still fed: it can be <b>saved</b> (green) if the clot is pulled out in time.' },
      ],
    }),
    gallery(api, {
      title: 'The lungs', dur: 23, scale: '10 cm',
      pics: [{ src: T('lung', 'normal'), label: 'NORMAL', c: 'lime' }, { src: T('lung', 'emphysema'), label: 'EMPHYSEMA', at: 4.5 }, { src: T('lung', 'fibrosis'), label: 'FIBROSIS', at: 10 }, { src: T('lung', 'nodule'), label: 'NODULE', at: 16 }],
      marks: [[5, 10, 1, [0.1, 0.16, 0.34, 0.5], 'cyan'], [10.5, 16, 2, [0.05, 0.6, 0.34, 0.34]], [16.5, 23, 3, [0.18, 0.26, 0.11, 0.17], 'orange']],
      caption: [
        { from: 0.4, to: 4.5, text: '<b>High-resolution</b> CT: slices about 1 mm thin, a sharp kernel, the lung window, a held breath. No contrast needed: air provides it.' },
        { from: 4.5, to: 10, text: '<b>Emphysema</b>: smoke has eaten the walls between the air sacs. Black holes, without walls of their own.' },
        { from: 10, to: 16, text: '<b>Fibrosis</b>: scarred lung, cysts with thick walls stacked under the pleura at the bases, like a honeycomb.' },
        { from: 16, to: 23, text: 'A <b>nodule</b> with spikes: suspect. Screening heavy smokers every year with a low-dose scan finds these while they can still be cut out.' },
      ],
    }),
    gallery(api, {
      title: 'Clots in the lungs', dur: 15, scale: '10 cm',
      pics: [{ src: T('chest', 'pa'), label: 'NORMAL', c: 'lime' }, { src: T('chest', 'pe'), label: 'EMBOLISM', at: 6, c: 'orange' }],
      marks: [[1.5, 6, 0, [0.4, 0.28, 0.26, 0.34], 'lime'], [7, 11, 1, [0.33, 0.42, 0.12, 0.14], 'orange'], [11, 15, 1, [0.57, 0.48, 0.1, 0.2], 'orange']],
      caption: [
        { from: 0.4, to: 6, text: 'CT <b>pulmonary angiography</b>: fired about 15 s after the injection starts, when the lung arteries are full and the aorta is not yet.' },
        { from: 6, to: 15, text: 'A clot from a leg vein has lodged where they divide: a grey plug, contrast slipping past in a thin <b>rim</b>. A scan of a few seconds for a disease that kills.' },
      ],
    }),
    gallery(api, {
      title: 'The torn aorta', dur: 19, scale: '10 cm',
      pics: [{ src: T('chest', 'aorta'), label: 'NORMAL', c: 'lime' }, { src: T('chest', 'dissection'), label: 'DISSECTION', at: 4.5 }, { src: T('chest', 'dissectionSag'), label: 'FROM THE SIDE', at: 11.5 }],
      marks: [[1, 4.5, 0, [0.48, 0.58, 0.1, 0.14], 'lime'], [5, 11.5, 1, [0.48, 0.58, 0.1, 0.14], 'orange'], [12, 19, 2, [0.52, 0.12, 0.24, 0.86], 'orange']],
      caption: [
        { from: 0.4, to: 4.5, text: 'CT <b>angiography</b>: about 25 s after the injection, when the aorta is at its brightest.' },
        { from: 4.5, to: 11.5, text: '<b>Dissection</b>: the inner lining has torn and blood has split the wall. A dark line, the <b>flap</b>, parts the true channel from the false one, which fills more slowly.' },
        { from: 11.5, to: 19, text: 'Reformatted along the vessel: how far down it runs, and where it starts. A tear in the ascending part means surgery tonight.' },
      ],
    }),
    {
      title: 'Seeing in depth', dur: 19, view: 'pixel', scale: '10 cm', frame: render3d,
      caption: [
        { from: 0.4, to: 3, text: 'A vessel winds in and out of any one slice.' },
        { from: 3, to: 9, text: 'Take a thick slab and keep only the <b>brightest</b> voxel along each line of sight: a maximum intensity projection, and the arteries join up.' },
        { from: 9, to: 19, text: 'Or colour the voxels by their HU, light their surfaces and turn them: a <b>3D rendering</b>, the surgeon’s map. This patient’s aorta is far too wide.' },
      ],
    },
    gallery(api, {
      title: 'The aneurysm', dur: 14, scale: '10 cm',
      pics: [{ src: T('abdomen', 'aneurysm'), label: 'AORTA AND KIDNEYS' }],
      draw(t, [b]) {
        const X = (x) => b[0] + x / 380 * b[2], Y = (y) => b[1] + y / 290 * b[3], k = span(t, 3, 4.4), y = (AAA[1] + AAA[3]) / 2; if (t < 3) return;
        px.line(X(AAA[0]), Y(y), X(lerp(AAA[0], AAA[2], k)), Y(y), 'red'); px.line(X(AAA[0]), Y(y) - 3, X(AAA[0]), Y(y) + 3, 'red');
        if (k >= 1) { px.line(X(AAA[2]), Y(y) - 3, X(AAA[2]), Y(y) + 3, 'red'); px.rect(X(AAA[2]) + 4, Y(AAA[1]) - 9, 34, 9, 'ink', 0.85); px.text(((AAA[2] - AAA[0]) / 10).toFixed(1) + ' cm', X(AAA[2]) + 6, Y(AAA[1]) - 7, 'yellow'); }
      },
      cues: [[4.4, () => sfx.blip(990)]],
      caption: [
        { from: 0.4, to: 5, text: 'Across it, the calipers. A normal abdominal aorta is about 2 cm wide; from 3 cm it is an <b>aneurysm</b>.' },
        { from: 5, to: 14, text: 'The wider, the likelier to burst: from about 5.5 cm it is repaired. The scan also measures the neck, the branches and the way in from the groin, to choose the stent.' },
      ],
    }),
    gallery(api, {
      title: 'A tumour through the phases', dur: 23, scale: '10 cm',
      pics: [{ src: T('abdomen', 'liver.none'), label: 'NO CONTRAST' }, { src: T('abdomen', 'liver.arterial'), label: 'ARTERIAL 30 s', at: 4 }, { src: T('abdomen', 'liver.portal'), label: 'PORTAL 70 s', at: 10 }, { src: T('abdomen', 'liver.delayed'), label: 'DELAYED 4 min', at: 15.5 }],
      marks: [[1, 4, 0, [0.12, 0.32, 0.18, 0.2], 'grey'], [4.5, 10, 1, [0.12, 0.32, 0.18, 0.2]], [10.5, 15.5, 2, [0.12, 0.32, 0.18, 0.2], 'orange'], [16, 23, 3, [0.12, 0.32, 0.18, 0.2], 'cyan']],
      caption: [
        { from: 0.4, to: 4, text: 'A liver without contrast: something, barely, in the right lobe.' },
        { from: 4, to: 10, text: 'The liver lives mostly on the portal vein; a <b>liver cancer</b> on the artery. In the arterial phase it lights up first.' },
        { from: 10, to: 15.5, text: 'Then the portal blood arrives and the liver overtakes it.' },
        { from: 15.5, to: 23, text: 'Later still, the tumour has <b>washed out</b>. Bright early, dark late: the pattern itself is the diagnosis. Each phase is another dose, so only as many as the question needs.' },
      ],
    }),
    gallery(api, {
      title: 'Trauma', dur: 14, scale: '10 cm',
      pics: [{ src: T('abdomen', 'spleen.normal'), label: 'NORMAL', c: 'lime' }, { src: T('abdomen', 'spleen.torn'), label: 'TORN SPLEEN', c: 'orange', at: 4 }],
      marks: [[5, 14, 1, [0.76, 0.42, 0.2, 0.36], 'orange']],
      caption: [
        { from: 0.4, to: 4, text: 'After a crash: head to thighs in under a minute, contrast in the vessels.' },
        { from: 4, to: 14, text: 'Living spleen takes up contrast; the <b>tears</b> across it do not, and blood lies round it. The scan settles who goes to theatre, who to the angiography suite and who can be watched.' },
      ],
    }),
    gallery(api, {
      title: 'The stone', dur: 15, scale: '10 cm',
      pics: [{ src: T('abdomen', 'stone.cor'), label: 'CORONAL' }, { src: T('abdomen', 'stone.ax'), label: 'AXIAL', at: 4 }],
      marks: [[1, 4, 0, [0.31, 0.53, 0.1, 0.12]], [4.5, 9, 1, [0.31, 0.45, 0.11, 0.16]], [9, 15, 0, [0.2, 0.26, 0.19, 0.3], 'cyan']],
      caption: [
        { from: 0.4, to: 9, text: 'Pain from flank to groin. Nearly every <b>stone</b> is white on CT, so contrast would only hide it, and so little detail is needed that a third of the usual dose will do.' },
        { from: 9, to: 15, text: 'Above the stone the urine backs up: the kidney’s middle is swollen and dark. Under 5 mm most pass by themselves.' },
      ],
    }),
    {
      title: 'Two energies', dur: 14, view: 'pixel', frame: energies,
      caption: [
        { from: 0.5, to: 5, text: 'At one kV, iodine and calcium can read exactly the same HU. But iodine’s K electrons make its attenuation climb much faster as the energy falls.', corner: true },
        { from: 5, to: 14, text: 'So scan at <b>two energies</b>, with two tubes, a tube switching kV, or a detector that sorts the photons: the pair of numbers tells them apart.', corner: true },
      ],
    },
    gallery(api, {
      title: 'Taking the contrast out', dur: 17, scale: '10 cm',
      pics: [{ src: T('abdomen', 'de.mix'), label: 'WITH CONTRAST' }, { src: iodine, label: 'IODINE ALONE', at: 3.5 }, { src: T('abdomen', 'de.water'), label: 'IODINE REMOVED', at: 9 }],
      marks: [[4, 9, 1, [0.08, 0.1, 0.8, 0.72], 'orange'], [9.5, 17, 2, [0.08, 0.1, 0.8, 0.72], 'cyan']],
      caption: [
        { from: 0.4, to: 3.5, text: 'One scan, with contrast...' },
        { from: 3.5, to: 9, text: '...yields a map of the <b>iodine</b> alone: which tissue is fed, and which is not.' },
        { from: 9, to: 17, text: 'And the same slice with the iodine subtracted: a <b>virtual unenhanced</b> scan that never had to be made. The same trick names a stone’s mineral, finds gout, and calms metal streaks.' },
      ],
    }),
    {
      title: 'Freezing the heart', dur: 18, view: 'pixel', scale: null, frame: gating,
      cues: [0.4, 1.6, 2.8, 4].map((s) => [s, () => sfx.blip(880)]),
      caption: [
        { from: 0.5, to: 5.5, text: 'Scanned right through its beat, the heart smears.', corner: true },
        { from: 5.5, to: 18, text: 'Tied to the <b>ECG</b>, the beam is on only in mid-diastole, when it is nearly still, a slice of each beat: sharp enough for arteries 3 mm wide. A slow, steady pulse helps.', corner: true },
      ],
    },
    table(api, {
      title: 'Before the contrast', dur: 15, every: 1.3,
      rows: [['PAST REACTION?', ['PREMEDICATE', 'ANOTHER TEST'], 'red'], ['KIDNEYS?', ['eGFR UNDER 30: WEIGH IT'], 'orange'], ['METFORMIN?', ['PAUSE IF eGFR UNDER 30'], 'yellow'], ['THYROID?', ['OVERACTIVE: ASK FIRST'], 'pink'], ['PREGNANT?', ['ONLY IF IT CANNOT WAIT'], 'violet'], ['THE VEIN?', ['20 G OR WIDER', 'TEST FLUSH'], 'cyan']],
      caption: [
        { from: 0.5, to: 8, text: 'Iodinated contrast is safe for nearly everyone. The questions find the few for whom it is not.', corner: true },
        { from: 8, to: 15, text: 'A warm flush and a metallic taste are normal. Hives, wheeze or a falling pressure are not: watch the patient, not only the screen.', corner: true },
      ],
    }),
    {
      title: 'What it costs', dur: 13, view: 'pixel',
      frame(t) { px.fillAll('ink'); const w = Math.min(px.W - 12, 330); bars(api, [Math.round((px.W - w) / 2), 18, w, 112], DOSE, t, { max: 20, lab: 78, every: 0.6 }); },
      caption: [
        { from: 0.5, to: 6.5, text: 'Typical <b>effective doses</b>. CT is a small part of all x-ray exams and more than half of their dose.', corner: true },
        { from: 6.5, to: 13, text: 'So: is it needed, is there an answer without x-rays, how few phases, how short a range, and a protocol sized to the patient, above all to a child.', corner: true },
      ],
    },
    table(api, {
      title: 'The question and its CT', dur: 16, fadeOut: 1.2,
      rows: [
        ['WORST HEADACHE EVER?', ['HEAD, PLAIN', 'THEN ANGIOGRAPHY'], 'yellow'], ['STROKE?', ['PLAIN', 'ANGIOGRAPHY', 'PERFUSION'], 'cyan'], ['BREATHLESS, CLOT?', ['PULMONARY ANGIOGRAPHY'], 'orange'], ['TEARING CHEST PAIN?', ['AORTA, ECG-GATED'], 'red'],
        ['LUNG SCARRING?', ['1 mm', 'NO CONTRAST'], 'lime'], ['FLANK PAIN?', ['LOW DOSE', 'NO CONTRAST'], 'pink'], ['BELLY PAIN, FEVER?', ['PORTAL PHASE'], 'peach'], ['CANCER, HOW FAR?', ['CHEST TO PELVIS', 'PORTAL PHASE'], 'violet'], ['BROKEN JOINT?', ['THIN, BONE KERNEL', '3D'], 'blue'],
      ],
      caption: [{ from: 0.5, to: 16, text: 'One machine, and an examination made by its <b>timing</b>, its slices, its kernel, its window and its dose, chosen for the question asked.', corner: true }],
    }),
  ];
  void point;
  return { title: 'The exams', steps };
}
