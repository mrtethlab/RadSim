/* MAMMOGRAPHY FILM, chapter 6: what is found, and what is done about it. Masses, distortion and
   calcifications, by shape; the extra views that settle a doubt (spot compression, magnification, the
   implant pushed back); contrast mammography; the biopsy found by two angled views, its cores and its
   clip; the report's seven categories; a thousand women screened. The pictures:
   scripts/build-anim-mammosigns.mjs. */
import { gallery, table } from '../../kit/gallery.js';

export function signsChapter(api, S) {
  const { px, span, lerp, sfx } = api, T = (g, n) => S.signs.tile(g, n);

  /* Two views 15 degrees either side: the target's shadow lands in two places, and how far apart gives
     its height. Then the needle, down the measured depth. */
  function stereo(t) {
    px.fillAll('ink');
    const W = px.W, wide = W > px.H, det = wide ? 116 : 128, k = wide ? 13 : 11, cx = Math.round(W / 2), th = 4.5 * k, top = det - 4 - th, half = Math.min(W * 0.28, 74);
    px.rect(cx - half, top, half * 2, th, 'fat', 0.16); px.frame(cx - half, top, half * 2, th, 'fat', 0.5);
    px.rect(cx - half - 6, top - 3, half - 8, 2, 'cyan', 0.7); px.rect(cx + 14, top - 3, half - 8, 2, 'cyan', 0.7);      // the paddle, and the window in it
    px.rect(cx - half - 6, det, half * 2 + 12, 3, 'blue');
    const hT = 2.8, X = cx, Y = det - hT * k, a15 = 15 * Math.PI / 180, L = det - 12;
    const seen = [span(t, 0.8, 1.6), span(t, 4, 4.8)], at = [-1, 1].map((s) => X - s * Math.tan(a15) * hT * k);
    [-1, 1].forEach((s, i) => {
      if (seen[i] <= 0) return;
      const sx = X + s * Math.tan(a15) * (Y - (det - L)), sy = det - L, on = i === 0 ? t < 4 : t < 7.5, a = seen[i] * (on ? 1 : 0.35);
      px.circle(sx, sy, 4, on ? 'yellow' : 'mid', a, true); if (on) px.glow(sx, sy, 7, 'yellow', a * 0.6, i);
      px.line(sx, sy, at[i], det, i ? 'orange' : 'yellow', a * 0.85, 2); px.rect(at[i] - 2, det + 5, 5, 4, i ? 'orange' : 'yellow', seen[i]);
      px.text(s < 0 ? '-15' : '+15', sx, sy - 11 < 1 ? sy + 8 : sy - 11, 'grey', a, 1, 'center');
    });
    px.circle(X, Y, 3, 'white', 1, true); px.circle(X, Y, 5, 'pink', 0.8);
    const m = span(t, 7.5, 8.5);
    if (m > 0) {
      px.line(at[0], det + 13, at[1], det + 13, 'white', m); px.text('SHIFT 15 mm', cx, det + 17, 'white', m, 1, 'center');
      const g = cx - half - 12; px.line(g, det, g, lerp(det, Y, m), 'lime', m); px.line(g, Y, X - 6, Y, 'lime', 0.5 * m, 3); px.text('28 mm', g - 3, (det + Y) / 2 - 2, 'lime', m, 1, 'right');
    }
    const d = span(t, 11, 13.6); if (d > 0) { const tip = lerp(top - 30, Y + 4, d); px.rect(X - 1, Math.max(2, tip - 62), 3, Math.min(62, tip - 2), 'grey'); px.rect(X, Math.max(2, tip - 62), 1, Math.min(62, tip - 2), 'white'); px.rect(X + 1, tip - 7, 1, 5, 'ink'); }
    if (t > 14) { const n = Math.min(6, Math.floor((t - 14) / 0.55)); for (let i = 0; i < n; i++) { const a = i / 6 * 2 * Math.PI; px.rect(X + Math.cos(a) * 5 - 1, Y + Math.sin(a) * 5 - 1, 2, 2, 'red'); } }
    api.keepOut([cx - half - 40, 0, half * 2 + 80, det + 26]);
  }

  // a thousand women, each a dot; those called back, sampled, and found with cancer picked out among them
  const order = (() => { const r = api.rng ? api.rng(5) : Math.random, a = Array.from({ length: 1000 }, (_, i) => i); for (let i = 999; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } const o = new Array(1000); a.forEach((v, i) => { o[v] = i; }); return o; })();
  function thousand(t) {
    px.fillAll('ink');
    const wide = px.W > px.H, cols = wide ? 50 : 25, rows = 1000 / cols, s = Math.max(2, Math.floor(Math.min((px.W - 20) / cols, (px.H - (wide ? 96 : 110)) / rows))), x0 = Math.round((px.W - cols * s) / 2), y0 = 12;
    const n = [[3.5, 5.5, 100, 'yellow'], [7.5, 9, 20, 'orange'], [11, 12, 5, 'red']];
    for (let i = 0; i < 1000; i++) {
      const o = order[i], x = x0 + (i % cols) * s, y = y0 + Math.floor(i / cols) * s; let c = 'mid', a = span(t, 0.2 + (i / 1000) * 1.6, 0.4 + (i / 1000) * 1.6), w = s > 3 ? s - 2 : 1;
      n.forEach(([t0, t1, m, col], q) => { if (o < m && t > t0 + (o / m) * (t1 - t0)) { c = col; if (q === 2) w = s; } });
      if (c === 'mid') a *= t > 3.5 ? 0.55 : 0.9; px.rect(x, y, w, w, c, a);
    }
    const y = y0 + rows * s + 6, tab = [['1000 SCREENED', 'grey', 0.6], ['100 CALLED BACK', 'yellow', 3.5], ['20 BIOPSIED', 'orange', 7.5], ['5 CANCERS', 'red', 11]];
    if (wide) { const w = tab.reduce((p, v) => p + v[0].length * 4 + 14, -14); let x = Math.round((px.W - w) / 2); for (const [s1, c, t0] of tab) { px.text(s1, x, y, c, span(t, t0, t0 + 0.6)); x += s1.length * 4 + 14; } }
    else tab.forEach(([s1, c, t0], i) => px.text(s1, px.W / 2, y + i * 8, c, span(t, t0, t0 + 0.6), 1, 'center'));
    api.keepOut([x0, y0, cols * s, rows * s + (wide ? 14 : 38)]);
  }

  return {
    title: 'What is found', steps: [
      gallery(api, {
        title: 'Masses', dur: 19, scale: '1 cm', fadeIn: 0.4,
        pics: [{ src: T('masses', 'round'), label: 'SMOOTH', c: 'lime' }, { src: T('masses', 'star'), label: 'SPICULATED', c: 'red', at: 5.5 }, { src: T('masses', 'pulled'), label: 'DISTORTION', c: 'orange', at: 11.5 }],
        marks: [[0.8, 5.5, 0, [0.24, 0.3, 0.52, 0.4], 'lime'], [6, 11.5, 1, [0.28, 0.27, 0.46, 0.46], 'red'], [12, 19, 2, [0.36, 0.36, 0.28, 0.28], 'orange']],
        caption: [
          { from: 0.4, to: 5.5, text: '<b>Smooth</b> and oval, its edge clear all the way round: it has pushed the tissue aside. A cyst or a fibroadenoma, most often.' },
          { from: 5.5, to: 11.5, text: 'Dense, its edge drawn out in fine <b>spikes</b>: it is growing into the tissue. Cancer until shown otherwise.' },
          { from: 11.5, to: 19, text: 'No mass at all, only strands pulled to a point: <b>architectural distortion</b>, the easiest sign to miss, and the one tomosynthesis shows best.' },
        ],
      }),
      gallery(api, {
        title: 'Calcifications', dur: 24, scale: '5 mm',
        pics: [{ src: T('calcs', 'popcorn'), label: 'POPCORN', c: 'lime' }, { src: T('calcs', 'artery'), label: 'ARTERY', c: 'lime', at: 5 }, { src: T('calcs', 'mixed'), label: 'MIXED', c: 'orange', at: 10 }, { src: T('calcs', 'cast'), label: 'BRANCHING', c: 'red', at: 16.5 }],
        marks: [[0.8, 5, 0, [0.16, 0.18, 0.68, 0.64], 'lime'], [5.5, 10, 1, [0.02, 0.32, 0.96, 0.38], 'lime'], [10.5, 16.5, 2, [0.22, 0.34, 0.5, 0.34], 'orange'], [17, 24, 3, [0.14, 0.18, 0.76, 0.6], 'red']],
        caption: [
          { from: 0.4, to: 5, text: 'Big and coarse, like popcorn: an old fibroadenoma. Harmless.' },
          { from: 5, to: 10, text: 'Two tracks side by side: the walls of an <b>artery</b>. Harmless here, a hint about the heart’s.' },
          { from: 10, to: 16.5, text: 'Tiny, crowded, no two alike in shape or brightness: <b>pleomorphic</b>. Suspicious, and biopsied.' },
          { from: 16.5, to: 24, text: 'Fine rods laid along a duct and its <b>branches</b>: casts of dying cells filling it. Most prove to be cancer, often still inside the duct, where it can be cured.' },
        ],
      }),
      gallery(api, {
        title: 'Spot compression', dur: 13, scale: '1 cm',
        pics: [{ src: T('masses', 'overlap'), label: 'WHOLE PADDLE', c: 'orange' }, { src: T('masses', 'spread'), label: 'SMALL PADDLE', c: 'lime', at: 5 }],
        marks: [[1, 5, 0, [0.3, 0.36, 0.38, 0.26], 'orange'], [6, 13, 1, [0.3, 0.36, 0.38, 0.26], 'lime']],
        caption: [
          { from: 0.4, to: 5, text: 'A white patch. A mass, or only two folds of gland crossing?' },
          { from: 5, to: 13, text: 'Press just that place with a <b>small paddle</b>. The folds slide apart and it is gone: nothing there. A real mass would have stayed.' },
        ],
      }),
      gallery(api, {
        title: 'Magnification', dur: 13, scale: '2 mm',
        pics: [{ src: T('calcs', 'contact'), label: 'CONTACT', c: 'orange' }, { src: T('calcs', 'mag'), label: 'RAISED: 1.8 x', c: 'lime', at: 4.5 }],
        marks: [[1, 4.5, 0, [0.22, 0.3, 0.5, 0.46], 'orange'], [5.5, 13, 1, [0.04, 0.3, 0.68, 0.46], 'lime']],
        caption: [
          { from: 0.4, to: 4.5, text: 'Specks at the limit of the pixels. How many, and what shape?' },
          { from: 4.5, to: 13, text: 'Raise the breast on a stand, halfway to the tube: each speck spreads over more <b>pixels</b>, and the air gap does the grid’s work. It needs the 0.1 mm focal spot, a longer exposure, and a woman holding her breath.' },
        ],
      }),
      gallery(api, {
        title: 'With an implant', dur: 14, scale: '10 cm',
        pics: [{ src: T('views', 'implant'), label: 'IMPLANT IN' }, { src: T('views', 'displaced'), label: 'PUSHED BACK', c: 'lime', at: 5 }],
        marks: [[1, 5, 0, [0.02, 0.28, 0.54, 0.6]], [6, 14, 1, [0.14, 0.26, 0.5, 0.52], 'lime']],
        caption: [
          { from: 0.4, to: 5, text: 'An implant stops nearly every photon, and hides a good part of the breast behind it.' },
          { from: 5, to: 14, text: 'So each view is taken twice: once with it, pressed gently, by hand-set exposure; then with the implant <b>eased back</b> against the chest wall and the breast drawn forward under the paddle. Eight pictures, not four.' },
        ],
      }),
      gallery(api, {
        title: 'Contrast mammography', dur: 17, scale: '10 cm',
        pics: [{ src: T('views', 'low'), label: 'LOW ENERGY' }, { src: T('views', 'recomb'), label: 'IODINE ONLY', c: 'lime', at: 7 }],
        marks: [[2, 7, 0, [0.12, 0.26, 0.5, 0.52]], [8, 17, 1, [0.31, 0.55, 0.16, 0.16], 'lime']],
        caption: [
          { from: 0.4, to: 7, text: 'A dense breast. White on white: is anything in it? Iodine is injected, and two minutes later two exposures are taken a moment apart, one below iodine’s <b>K-edge</b> of 33 keV, one above.' },
          { from: 7, to: 17, text: 'Subtract them so that gland and fat cancel, and what remains is <b>iodine</b>: in the new, leaky vessels a cancer grows. The same idea as MRI with contrast, on a mammography unit.' },
        ],
      }),
      {
        title: 'Finding it with a needle', minW: 175, dur: 19, view: 'pixel', scale: '1 cm', frame: stereo,
        cues: [[0.9, () => sfx.blip(700)], [4.1, () => sfx.blip(700)], [13.6, () => sfx.blip(990)], ...Array.from({ length: 6 }, (_, i) => [14.55 + i * 0.55, () => sfx.tick()])],
        caption: [
          { from: 0.5, to: 7.5, text: 'Specks too small to feel or to see on ultrasound still have to be sampled. Two pictures, from <b>15°</b> either side: the same target casts its shadow in two places.' },
          { from: 7.5, to: 11, text: 'How far apart gives its <b>height</b>: shift ÷ (2 × tan 15°).' },
          { from: 11, to: 19, text: 'The needle goes down to that depth, through a window in the paddle, and a vacuum draws in one <b>core</b> after another as it turns.' },
        ],
      },
      gallery(api, {
        title: 'The cores and the clip', dur: 14, scale: null,
        pics: [{ src: T('calcs', 'cores'), label: 'THE CORES, X-RAYED' }, { src: T('calcs', 'clip'), label: 'LEFT BEHIND', c: 'cyan', at: 6 }],
        marks: [[1, 6, 0, [0.2, 0.56, 0.52, 0.28]], [7, 14, 1, [0.42, 0.42, 0.16, 0.16], 'cyan']],
        caption: [
          { from: 0.4, to: 6, text: 'The cores are x-rayed before the needle leaves: the <b>specks</b> are in two of them. The right place was sampled.' },
          { from: 6, to: 14, text: 'A titanium <b>clip</b>, 3 mm, marks the spot: for the surgeon if it is cancer, for every mammogram after if it is not.' },
        ],
      }),
      table(api, {
        title: 'The report: BI-RADS', dur: 17, every: 1.3, page: 7,
        rows: [['0', ['NOT FINISHED: MORE VIEWS'], 'grey'], ['1', ['NOTHING TO REPORT'], 'lime'], ['2', ['BENIGN'], 'lime'], ['3', ['2 % OR LESS: LOOK IN 6 MONTHS'], 'yellow'], ['4', ['2 TO 95 %: BIOPSY'], 'orange'], ['5', ['95 % OR MORE: BIOPSY'], 'red'], ['6', ['ALREADY PROVEN'], 'violet']],
        caption: [{ from: 0.5, to: 17, text: 'Every mammogram ends in a number, its chance of <b>cancer</b> and what to do next, so that whoever reads the report, anywhere, does the same thing.', corner: true }],
      }),
      {
        title: 'A thousand women', dur: 18, view: 'pixel', scale: null, frame: thousand,
        cues: [[3.5, () => sfx.blip(660)], [7.5, () => sfx.blip(770)], [11, () => sfx.blip(990)]],
        caption: [
          { from: 0.5, to: 3.5, text: 'A thousand women, screened once, in a typical American programme.' },
          { from: 3.5, to: 11, text: 'About a hundred are <b>called back</b>; for most, a few more views and it is over. Some twenty have a biopsy.' },
          { from: 11, to: 18, text: '<b>Five</b> have cancer, usually too small to feel. One or so more is missed: why it is done again, and why a new lump matters even after a clear mammogram.' },
        ],
      },
    ],
  };
}
