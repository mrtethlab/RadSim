/* ULTRASOUND FILM, chapter 6: the exams. The probe for each; what harmonics and compounding do for the
   picture; stones, an obstructed kidney, blood in the belly; a thyroid nodule and the needle guided into
   it; a vein that will not close; a cyst and a cancer, and how stiff it is; a fetal head measured; the
   heart beating; bubbles as a contrast agent; what the sound does to tissue; which exam for which
   question. The pictures: scripts/build-anim-us.mjs. */
import { gallery, table } from '../../kit/gallery.js';
import { greyCanvas, layout, show } from '../../kit/picture.js';

export function exams(api, S) {
  const { px, span, lerp, clamp01, sfx } = api, T = (g, n) => S.pics.tile(g, n);
  const memo = new Map(), once = (k, f) => { if (!memo.has(k)) memo.set(k, f()); return memo.get(k); };
  // stiffness over the grey picture: blue soft, red hard
  const stiff = () => once('stiff', () => {
    const v = S.pics.greys('small', 'stiff'), g = S.pics.greys('small', 'compound'), t = T('small', 'stiff'), cv = greyCanvas(g, t.width, t.height), c = cv.getContext('2d'), id = c.getImageData(0, 0, t.width, t.height);
    for (let i = 0; i < v.length; i++) if (v[i] > 0.03) { const h = v[i], q = [255 * clamp01(3 * h - 1.1), 255 * clamp01(1.4 - Math.abs(h - 0.5) * 3.6), 255 * clamp01(1.5 - 3 * h)]; for (let k = 0; k < 3; k++) id.data[i * 4 + k] = id.data[i * 4 + k] * 0.45 + q[k] * 0.55; }
    c.putImageData(id, 0, 0); return cv;
  });
  // the heart: eight phases in a loop, 66 beats a minute, faded one into the next
  const beat = (t) => ((t / 0.91) % 1) * 8;
  function heart(t) {
    px.fillAll('ink');
    const wide = px.W > px.H, [b] = layout(px, 1, { ar: 270 / 280, top: 14, below: 56 }), f = beat(t), k = Math.floor(f);
    if (wide) b[0] -= 40;
    show(api, T('heart', 'p' + k), b, { label: 'FOUR CHAMBERS' }); show(api, T('heart', 'p' + ((k + 1) % 8)), b, { a: f - k, frame: null });
    const lab = (s, x, y, c, a) => px.text(s, b[0] + x * b[2], b[1] + y * b[3], c, a, 1, 'center');
    const a = span(t, 1, 1.8) * (1 - span(t, 7, 7.6)); if (a > 0) { lab('RV', 0.42, 0.27, 'cyan', a); lab('LV', 0.57, 0.24, 'red', a); lab('RA', 0.41, 0.55, 'cyan', a); lab('LA', 0.59, 0.55, 'red', a); }
    // the left ventricle's volume through the beat: 120 mL to 50 and back
    const e = span(t, 7.4, 8.2); if (e > 0) {
      const gx = wide ? b[0] + b[2] + 16 : 14, gy = wide ? 34 : 6, w = wide ? Math.min(90, px.W - gx - 8) : px.W - 28, h = wide ? 60 : 0;
      const vol = (p) => { const s = p < 4 ? Math.sin(p / 3.4 * Math.PI / 2) : Math.max(0, Math.cos((p - 3.4) / 3.2 * Math.PI / 2)); return 120 - 70 * s; };
      if (h) { px.line(gx, gy, gx, gy + h, 'mid', e); px.line(gx, gy + h, gx + w, gy + h, 'mid', e); let l = null; for (let i = 0; i < w; i++) { const y = gy + h - (vol((i / w) * 16 % 8) - 30) / 100 * h; if (l != null) px.line(gx + i - 1, l, gx + i, y, 'red', e); l = y; } const i = f / 16 * w; px.circle(gx + i, gy + h - (vol(f) - 30) / 100 * h, 2, 'white', e); px.text('LV mL', gx + 3, gy - 7, 'grey', e); px.text('120', gx - 3, gy + 4, 'grey', e, 1, 'right'); px.text('50', gx - 3, gy + h - 14, 'grey', e, 1, 'right'); px.text('EF 58 %', gx + 3, gy + h + 8, 'yellow', e, 2); }
      api.keepOut([gx - 14, gy - 8, w + 18, h + 32]);
    }
  }
  // microbubbles in a sound field: squeezed by the crests, swollen in the troughs, more than they are squeezed
  function bubbles(t) {
    px.fillAll('ink');
    const W = px.W, y0 = 20, h = px.H - 96, hard = t > 6.5, ph = (x) => Math.sin(x * 0.075 - t * 5);
    for (let x = 0; x < W; x += 2) { const v = ph(x); px.rect(x, y0, 2, h, v > 0 ? 'blue' : 'navy', 0.1 + 0.22 * Math.abs(v)); }
    const B = [[0.12, 0.3], [0.24, 0.68], [0.36, 0.38], [0.5, 0.62], [0.6, 0.24], [0.74, 0.52], [0.87, 0.34], [0.9, 0.78]];
    B.forEach(([fx, fy], i) => {
      const x = fx * W, y = y0 + fy * h, v = ph(x), r = hard ? 7 - v * (v < 0 ? 4.5 : 2) : 7 - v * 1.2; px.circle(x, y, Math.max(2, r), 'white'); px.circle(x, y, Math.max(2, r) + 1, 'peach', 0.8);
      const q = (t * 0.9 + i * 0.37) % 1; px.circle(x, y, 10 + q * 26, hard ? 'orange' : 'cyan', 0.55 * (1 - q)); if (hard) px.circle(x, y, 10 + ((q + 0.5) % 1) * 26, 'yellow', 0.5 * (1 - (q + 0.5) % 1));
    });
    px.text(hard ? 'IN AT f, OUT AT f AND 2f' : 'IN AT f, OUT AT f', W / 2, 9, hard ? 'yellow' : 'cyan', 1, 1, 'center');
    api.keepOut([0, 6, W, h + 16]);
  }

  // where things are on the pictures, in fractions of them
  const steps = [
    gallery(api, {
      title: 'The probe for the job', dur: 19, scale: null, fadeIn: 0.4,
      pics: [{ src: T('small', 'thyroid'), label: 'LINEAR 5-18 MHz', c: 'cyan' }, { src: T('belly', 'kidney'), label: 'CURVED 2-5 MHz', c: 'yellow', at: 5 }, { src: T('heart', 'p0'), label: 'PHASED 1-5 MHz', c: 'pink', at: 10 }],
      marks: [[0.1, 5, 0, [0.02, 0.01, 0.96, 0.96], 'cyan'], [5, 10, 1, [0.02, 0.01, 0.96, 0.8]], [10, 15, 2, [0.02, 0.01, 0.96, 0.76], 'pink'], [15, 19, null]].filter((m) => m[2] != null),
      focus: [[0, 0], [5, 1], [10, 2], [15, null]],
      caption: [
        { from: 0.4, to: 5, text: 'A flat <b>linear</b> face: a rectangle, fine and shallow. Neck, breast, vessels, tendons, veins for a needle.' },
        { from: 5, to: 10, text: 'A <b>curved</b> face: a wide fan, lower and deeper. The belly, the womb.' },
        { from: 10, to: 15, text: 'A small <b>phased</b> face steers its beam from one spot, to look out between two ribs: the heart.' },
        { from: 15, to: 19, text: 'And where the skin is too far away, probes made to go inside: vagina, rectum, oesophagus, even an artery.' },
      ],
    }),
    gallery(api, {
      title: 'Harmonics', dur: 14, scale: '10 cm',
      pics: [{ src: T('belly', 'plain'), label: 'FUNDAMENTAL', c: 'orange' }, { src: T('belly', 'harmonic'), label: 'HARMONIC', c: 'lime', at: 5 }],
      marks: [[1, 5, 0, [0.36, 0.31, 0.36, 0.22], 'orange'], [6, 14, 1, [0.36, 0.31, 0.36, 0.22], 'lime']],
      caption: [
        { from: 0.4, to: 5, text: 'Echoes rattle about in the belly wall and arrive late, a haze over everything: this gallbladder looks full of something.' },
        { from: 5, to: 14, text: 'Sound itself bends as it travels: crests run faster than troughs, and a <b>second harmonic</b>, at 2f, grows with depth. Listen only for that, and the haze, made near the skin, is left out. The bile is black.' },
      ],
    }),
    gallery(api, {
      title: 'Compounding', dur: 12, scale: '1 cm',
      pics: [{ src: T('small', 'mass'), label: 'ONE ANGLE', c: 'orange' }, { src: T('small', 'compound'), label: 'FIVE ANGLES', c: 'lime', at: 4 }],
      marks: [[5, 12, 1, [0.32, 0.2, 0.36, 0.44], 'lime']],
      caption: [{ from: 0.4, to: 12, text: 'Look from several <b>angles</b> and average: the speckle, different each time, evens out, and edges are met square-on by one beam or another. The price: a shadow, itself a clue, shrinks to a wedge.' }],
    }),
    gallery(api, {
      title: 'The gallbladder and the kidney', dur: 21, scale: '10 cm',
      pics: [{ src: T('belly', 'gall'), label: 'STONE' }, { src: T('belly', 'kidney'), label: 'KIDNEY', c: 'lime', at: 6 }, { src: T('belly', 'hydro'), label: 'BLOCKED', c: 'orange', at: 13 }],
      marks: [[1, 6, 0, [0.5, 0.42, 0.2, 0.4]], [7, 13, 1, [0.3, 0.36, 0.5, 0.29], 'lime'], [13.6, 21, 2, [0.36, 0.42, 0.38, 0.18], 'orange']],
      caption: [
        { from: 0.4, to: 6, text: 'Pain after a fatty meal: ultrasound comes first. The <b>stone</b> is bright, casts its shadow, and rolls when the patient turns.' },
        { from: 6, to: 13, text: 'A kidney beside the liver: its cortex a little darker, dark pyramids, and a bright centre of fat.' },
        { from: 13, to: 21, text: 'Blocked below, that centre fills with urine: black, branching, <b>hydronephrosis</b>. Seen in a minute, with no dose, even in pregnancy.' },
      ],
    }),
    gallery(api, {
      title: 'Blood in the belly', dur: 13, scale: '10 cm',
      pics: [{ src: T('belly', 'kidney'), label: 'NORMAL', c: 'lime' }, { src: T('belly', 'fast'), label: 'FREE FLUID', c: 'orange', at: 4 }],
      marks: [[5, 13, 1, [0.28, 0.34, 0.56, 0.2], 'orange']],
      caption: [
        { from: 0.4, to: 4, text: 'The trauma bay. The scanner comes to the patient.' },
        { from: 4, to: 13, text: 'A <b>black stripe</b> between liver and kidney is blood: lying down, this is where it pools. Four looks, round the heart, both flanks and the pelvis, in two minutes: the FAST scan.' },
      ],
    }),
    gallery(api, {
      title: 'The needle, watched', dur: 19, scale: '1 cm',
      pics: [{ src: T('small', 'nodule'), label: 'THYROID' }],
      marks: [[1, 9, 0, [0.63, 0.23, 0.2, 0.24]]],
      draw(t, [b]) {
        const k = span(t, 9.5, 13.5) - 0.14 * Math.max(0, Math.sin((t - 14) * 6)) * (t > 14 && t < 17 ? 1 : 0), X = (x) => b[0] + x * b[2], Y = (y) => b[1] + y * b[3], P0 = [0.985, 0.04], P1 = [0.745, 0.34];
        if (t > 9.5 && k > 0) { const x = lerp(P0[0], P1[0], k), y = lerp(P0[1], P1[1], k); px.line(X(P0[0]), Y(P0[1]), X(x), Y(y), 'white'); px.line(X(P0[0]), Y(P0[1]) + 1, X(x), Y(y) + 1, 'grey', 0.8); px.rect(X(x) - 1, Y(y) - 1, 3, 3, 'yellow'); }
      },
      cues: [[13.5, () => sfx.blip(990)]],
      caption: [
        { from: 0.4, to: 9, text: 'The butterfly of the <b>thyroid</b> over the windpipe. A nodule: darker than the gland, uneven, taller than wide, with bright grains of calcium. Each sign scores a point; enough points, and it is sampled.' },
        { from: 9, to: 19, text: 'The <b>needle</b> is slid in along the plane of the picture, its tip in sight all the way to the target. Biopsies, drains, nerve blocks and central lines are all done so.' },
      ],
    }),
    gallery(api, {
      title: 'The vein that will not close', dur: 20, scale: '1 cm',
      pics: [{ src: T('small', 'vein.rest'), label: 'HEALTHY' }, { src: T('small', 'vein.press'), label: 'PRESSED', c: 'lime', at: 4.5 }, { src: T('small', 'clot.rest'), label: 'CLOT', at: 9.5 }, { src: T('small', 'clot.press'), label: 'PRESSED', c: 'orange', at: 13 }],
      marks: [[0.8, 4.5, 0, [0.26, 0.34, 0.3, 0.28], 'cyan'], [5, 9.5, 1, [0.14, 0.36, 0.44, 0.14], 'lime'], [10, 13, 2, [0.24, 0.3, 0.32, 0.34]], [13.5, 20, 3, [0.24, 0.24, 0.32, 0.32], 'orange']],
      caption: [
        { from: 0.4, to: 4.5, text: 'The groin, across: the artery on the right, its <b>vein</b> beside it.' },
        { from: 4.5, to: 9.5, text: 'Press with the probe. The vein’s walls meet; the artery, under pressure, stays round.' },
        { from: 9.5, to: 13, text: 'Another leg, swollen since a long flight...' },
        { from: 13, to: 20, text: '...and the vein will not close: it is full of <b>clot</b>. The whole test for a deep vein thrombosis, repeated every few centimetres down the leg.' },
      ],
    }),
    gallery(api, {
      title: 'Fluid, solid, stiff', dur: 20, scale: '1 cm',
      pics: [{ src: T('small', 'cyst'), label: 'CYST', c: 'lime' }, { src: T('small', 'compound'), label: 'SOLID', c: 'orange', at: 5.5 }, { src: stiff, label: 'STIFFNESS', at: 12 }],
      marks: [[1, 5.5, 0, [0.3, 0.26, 0.42, 0.62], 'lime'], [6, 12, 1, [0.32, 0.2, 0.38, 0.44], 'orange'], [12.6, 20, 2, [0.16, 0.16, 0.68, 0.6], 'white']],
      caption: [
        { from: 0.4, to: 5.5, text: 'A breast lump. Black, smooth, bright behind: a <b>cyst</b>. Nothing more to do.' },
        { from: 5.5, to: 12, text: 'Dark but solid, its edge ragged, taller than wide, a shadow behind: suspicious, and biopsied.' },
        { from: 12, to: 20, text: '<b>Elastography</b>: a push of sound sends a shear wave sideways, faster through stiffer tissue. Red is hard. In the liver the same measure grades scarring without a needle.' },
      ],
    }),
    gallery(api, {
      title: 'The unborn child', dur: 18, scale: '1 cm',
      pics: [{ src: T('baby', 'head'), label: '20 WEEKS' }],
      marks: [[1, 5.5, 0, [0.3, 0.24, 0.42, 0.36], 'cyan']],
      draw(t, [b]) {
        // across the head from the outer near wall to the inner far one, and round it
        const c = [0.503, 0.432], r = -0.12, k = span(t, 6, 7.4), k2 = span(t, 9.5, 12.5, api.ease.linear), A = 0.197, B = 0.172 * 340 / 300;
        const at = (th, q = 1) => { const u = A * q * Math.cos(th), v = B * q * Math.sin(th) * 300 / 340; return [b[0] + (c[0] + u * Math.cos(r) - v * Math.sin(r)) * b[2], b[1] + (c[1] * 300 + (u * Math.sin(r) + v * Math.cos(r)) * 340) / 300 * b[3]]; };
        if (t > 6) { const p = at(-Math.PI / 2), q = at(Math.PI / 2), m = [lerp(p[0], q[0], k), lerp(p[1], q[1], k)]; px.line(p[0], p[1], m[0], m[1], 'yellow', 1, 2); for (const e of [p, m]) { px.line(e[0] - 2, e[1], e[0] + 2, e[1], 'yellow'); px.line(e[0], e[1] - 2, e[0], e[1] + 2, 'yellow'); } }
        if (t > 9.5) for (let i = 0; i < 90 * k2; i++) { const p = at(-Math.PI / 2 + i / 90 * 2 * Math.PI, 1.02); px.rect(p[0], p[1], 1, 1, 'lime'); }
        const x = b[0] + 3, y = b[1] + b[3] - 18; if (k >= 1) { px.rect(x - 1, y - 2, 50, 9, 'ink', 0.8); px.text('BPD 4.7 cm', x, y, 'yellow'); } if (k2 >= 1) { px.rect(x - 1, y + 6, 50, 9, 'ink', 0.8); px.text('HC 17.5 cm', x, y + 8, 'lime'); }
      },
      cues: [[7.4, () => sfx.blip(880)], [12.5, () => sfx.blip(990)]],
      caption: [
        { from: 0.4, to: 5.5, text: 'A fetal head afloat in its fluid, cut at the level where the midline, a small box near its front and the ventricles all show.' },
        { from: 5.5, to: 18, text: 'Its <b>width</b>, its <b>circumference</b>, then the belly and a thigh bone: together they date the pregnancy to within days early on, and weigh the baby later. Then every organ, one by one.' },
      ],
    }),
    {
      title: 'The heart', dur: 18, view: 'pixel', scale: '10 cm', frame: heart, cues: Array.from({ length: 19 }, (_, i) => [i * 0.91 + 0.05, () => sfx.tick()]),
      caption: [
        { from: 0.4, to: 7, text: '<b>Echocardiography</b>, from the heart’s tip: four chambers and two valves, live, forty frames and more a second.' },
        { from: 7, to: 18, text: 'How much of its blood the left ventricle throws out with each beat: the <b>ejection fraction</b>, normally over half. With Doppler: the leaks, the narrowings, the pressures.' },
      ],
    },
    {
      title: 'Bubbles', dur: 16, view: 'pixel', scale: '10 µm', frame: bubbles,
      caption: [
        { from: 0.5, to: 6.5, text: 'A contrast agent of its own: <b>microbubbles</b> of gas in a thin shell, smaller than a red cell, injected into a vein. In the sound they shrink and swell.', corner: true },
        { from: 6.5, to: 16, text: 'Driven a little harder they swell more than they shrink, and sing back at 2f as well. Tune to that: tissue goes black and only <b>blood</b> is left. No iodine, no kidneys to spare: they are breathed out.', corner: true },
      ],
    },
    table(api, {
      title: 'Is it safe?', dur: 15, every: 1.4,
      rows: [['TI', ['THERMAL INDEX', 'HOW MUCH IT MIGHT WARM'], 'orange'], ['MI', ['MECHANICAL INDEX', 'HOW HARD IT PULLS ON GAS'], 'cyan'], ['LIMIT', ['MI 1.9', 'EYE 0.23'], 'red'], ['FETUS', ['TI UNDER 0.7, AND BRIEF'], 'pink'], ['DOPPLER', ['HOTTEST: LEAVE IT TILL LAST'], 'yellow']],
      caption: [
        { from: 0.5, to: 8, text: 'No ionising radiation, and no harm shown in decades of use. But sound is energy, and two numbers on every screen keep watch on it.', corner: true },
        { from: 8, to: 15, text: 'As with x-rays, as low as will do: turn up the <b>gain</b> before the power, freeze when not looking.', corner: true },
      ],
    }),
    table(api, {
      title: 'The question and its scan', dur: 16,
      rows: [['PAIN AFTER MEALS?', ['LIVER, GALLBLADDER'], 'yellow'], ['LEG SWOLLEN?', ['VEINS, PRESSED'], 'cyan'], ['PREGNANT?', ['DATES', 'ANATOMY', 'GROWTH'], 'pink'], ['STROKE, WHY?', ['CAROTID DOPPLER'], 'red'], ['BREATHLESS?', ['HEART', 'LUNG SURFACE'], 'orange'], ['A LUMP?', ['CYST OR SOLID', 'BIOPSY'], 'lime'], ['SHOULDER, TENDON?', ['WHILE IT MOVES'], 'blue'], ['CHILD, BELLY PAIN?', ['APPENDIX, BOWEL'], 'peach'], ['A HARD VEIN?', ['GUIDE THE NEEDLE'], 'violet']],
      caption: [{ from: 0.5, to: 16, text: 'It sees soft tissue and movement, at the bedside, for the price of some gel. What it cannot do is look through <b>gas</b> or <b>bone</b>; and the picture is only as good as the hand that finds it.', corner: true }],
    }),
  ];
  return { title: 'The exams', steps };
}
