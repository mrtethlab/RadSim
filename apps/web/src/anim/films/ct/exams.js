/* CT FILM, chapter 7: the exams. One machine, many examinations: the head in an emergency and its
   perfusion, the lungs at high resolution, contrast timed to the pulmonary arteries and to the aorta,
   projections and 3D renderings, a tumour through the phases, trauma, stones; and what each exam costs in dose. The pictures are the shipped models in Hounsfield units, a disease painted into the
   tissue (scripts/build-anim-ct.mjs). */
import { gallery, bars } from '../../kit/gallery.js';
import { greyCanvas, layout, show, point } from '../../kit/picture.js';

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
      title: 'What it costs', dur: 13, fadeOut: 1.2, view: 'pixel',
      frame(t) { px.fillAll('ink'); const w = Math.min(px.W - 12, 330); bars(api, [Math.round((px.W - w) / 2), 18, w, 112], DOSE, t, { max: 20, lab: 78, every: 0.6 }); },
      caption: [
        { from: 0.5, to: 6.5, text: 'Typical <b>effective doses</b>. CT is a small part of all x-ray exams and more than half of their dose.', corner: true },
        { from: 6.5, to: 13, text: 'So: is it needed, is there an answer without x-rays, how few phases, how short a range, and a protocol sized to the patient, above all to a child.', corner: true },
      ],
    },
  ];
  void point;
  return { title: 'The exams', steps };
}
