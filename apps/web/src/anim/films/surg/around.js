/* THE SURGICAL FILMS' LAST CHAPTER: why it is done, when it is not, what comes of it. One for each
   procedure, in the same shapes: a picture of the reason, the samples read, the pain followed over the
   weeks after, a table of what to check and what to ring about. The pictures are the other films' own. */
import { gallery, table, bars } from '../../kit/gallery.js';
import { loadSheets } from '../../kit/picture.js';
import { plot } from '../mri/draw.js';

/* A row of tubes: [name, colour of the fluid, how cloudy 0..1, specks' colour or null, [answers]], filling one after
   another; the answers under each, a line to a question. */
function tubes(api, { rows, ask, every = 2.2, ...step }) {
  const { px, span, rng } = api;
  return {
    view: 'pixel', ...step,
    frame(t) {
      px.fillAll('ink');
      const n = rows.length, wide = px.W > px.H, lab = wide ? 38 : 0, cw = Math.min(62, (px.W - 12 - lab) / n), x0 = Math.round((px.W - lab - cw * n) / 2) + lab, y = 16, h = wide ? 44 : 50, w = 15;
      rows.forEach(([name, col, cloud, speck, out], i) => {
        const t0 = 0.5 + i * every, a = span(t, t0, t0 + 0.5), f = span(t, t0 + 0.2, t0 + 1.3), cx = Math.round(x0 + cw * (i + 0.5)); if (a <= 0) return;
        px.text(name, cx, y - 9, 'white', a, 1, 'center');
        const top = y + 8 + (1 - f) * (h - 10), R = rng(3 + i); px.rect(cx - w / 2 + 1, top, w - 2, y + h - top, col, a * 0.85);
        for (let k = 0; k < 90 * cloud; k++) { const u = R(), v = R(), yy = y + h - 1 - v * (h - 10) + Math.sin(t * 0.9 + k) * 1.2; if (yy > top) px.rect(cx - w / 2 + 2 + u * (w - 5), yy, 1, 1, speck, a * 0.9); }
        px.frame(cx - w / 2, y, w, h + 1, 'grey', a); px.rect(cx - w / 2 - 1, y - 1, w + 2, 3, 'cyan', a);
        out.forEach(([s, c], q) => px.text(s, cx, y + h + 8 + q * (wide ? 10 : 9), c || 'grey', span(t, t0 + 1 + q * 0.25, t0 + 1.4 + q * 0.25), 1, 'center'));
      });
      if (wide) ask.forEach((s, q) => px.text(s, x0 - 4, y + h + 8 + q * 10, 'mid', 1, 1, 'right'));
      api.keepOut([0, 4, px.W, h + 26 + ask.length * 10]);
    },
  };
}

/* Pain against time, the time axis a list of ticks evenly spaced (hours, then weeks, then months). curves: [{ label, c, pts: pain at each tick }]. */
function pain(api, { ticks, curves, from = 0.6, to = 9, note = null, ...step }) {
  const { px, span, ease } = api, n = ticks.length - 1;
  const at = (P) => (x) => { const i = Math.min(n - 1, Math.floor(x)), f = x - i, k = f * f * (3 - 2 * f); return P[i] + (P[i + 1] - P[i]) * k; };
  return {
    view: 'pixel', ...step,
    frame(t) {
      px.fillAll('ink');
      const w = Math.min(210, px.W - 70), h = Math.min(74, px.H - 100), b = [Math.round((px.W - w - 16) / 2), 20, w, h], up = span(t, from, to, ease.linear) * n;
      const P = plot(px, b, curves.map((c) => ({ f: at(c.pts), c: c.c, label: up >= n ? c.label : null })), { xmax: n, lo: 0, hi: 10, upto: up });
      ticks.forEach((s, i) => { px.rect(P.X(i), b[1] + h, 1, 3, 'mid'); px.text(s, P.X(i), b[1] + h + 6, 'grey', 1, 1, 'center'); });
      px.text('PAIN', b[0] - 4, b[1] - 9, 'grey'); px.text('10', b[0] - 4, b[1], 'mid', 1, 1, 'right'); px.text('0', b[0] - 4, b[1] + h - 5, 'mid', 1, 1, 'right');
      if (up < n) for (const c of curves) px.circle(P.X(up), P.Y(at(c.pts)(Math.min(n - 1e-6, up))), 2, 'white');
      note?.(t, P, b); api.keepOut([b[0] - 14, 8, w + 54, h + 28]);
    },
  };
}

export async function around(api, kind) {
  const { px, span, lerp, sfx } = api, W = 'white';
  const need = { lp: [['mri.json', 'spine'], ['ctexams.json', 'head']], hip: [['xray.json', 'pelvis']], epidural: [['mri.json', 'spine']], rfa: [] }[kind];
  const got = await Promise.all(need.map(([m, g]) => loadSheets(m, [g]).then((s) => [g, s]))), T = (g, n) => got.find((q) => q[0] === g)[1].tile(g, n);
  // a needle drawn over a picture, fractions of it, going in from t0 to t1
  const needle = (t, b, P, Q, t0, t1, c = 'yellow') => { if (t < t0) return; const k = span(t, t0, t1), X = (p) => b[0] + p[0] * b[2], Y = (p) => b[1] + p[1] * b[3], e = [lerp(P[0], Q[0], k), lerp(P[1], Q[1], k)]; for (const d of [0, 1]) px.line(X(P), Y(P) + d, X(e), Y(e) + d, d ? 'orange' : c); px.rect(X(e) - 1, Y(e) - 1, 3, 3, 'white'); };

  const CH = {
    lp: () => [
      gallery(api, {
        title: 'Why there', dur: 15, scale: '5 cm', fadeIn: 0.4, pics: [{ src: T('spine', 'normal.t2s'), label: 'MRI, FROM THE SIDE' }],
        marks: [[1, 7, 0, [0.53, 0.02, 0.13, 0.22], 'cyan'], [7, 15, 0, [0.48, 0.42, 0.14, 0.26]]], draw: (t, [b]) => needle(t, b, [0.8, 0.6], [0.575, 0.53], 9, 12),
        cues: [[12, () => sfx.blip(880)]],
        caption: [
          { from: 0.4, to: 7, text: 'The white is <b>CSF</b>, the fluid the brain and cord float in. The grey band in it is the cord, and it stops high up.' },
          { from: 7, to: 15, text: 'Below, only loose nerve roots, which drift aside from a needle: so the fluid that has washed the brain is sampled from the <b>small of the back</b>.' },
        ],
      }),
      gallery(api, {
        title: 'Not yet', dur: 15, scale: '5 cm', pics: [{ src: T('head', 'normal'), label: 'SAFE', c: 'lime' }, { src: T('head', 'epidural'), label: 'NOT SAFE', c: 'red', at: 5 }],
        marks: [[1, 5, 0, [0.36, 0.3, 0.28, 0.36], 'lime'], [6, 15, 1, [0.36, 0.26, 0.32, 0.42], 'red']],
        caption: [
          { from: 0.4, to: 5, text: 'Drowsy, a seizure, weak on one side, or swollen optic discs? A <b>CT</b> of the head first. Here the ventricles sit in the middle.' },
          { from: 5, to: 15, text: 'Here something pushes the brain across. Let fluid out below, and it could be driven <b>down</b> through the base of the skull. If meningitis is feared, antibiotics do not wait for the scan.' },
        ],
      }),
      tubes(api, {
        title: 'Reading the tubes', dur: 21, every: 2.8, scale: null, ask: ['CELLS', 'SUGAR', 'PROTEIN'],
        rows: [['NORMAL', '#9fd8e8', 0, W, [['0-5', 'lime'], ['OK', 'lime'], ['OK', 'lime']]], ['BACTERIAL', '#d8dcc0', 1, W, [['1000s', 'red'], ['LOW', 'red'], ['HIGH', 'red']]], ['VIRAL', '#a6d8e0', 0.12, W, [['10-500', 'orange'], ['OK', 'lime'], ['A BIT UP', 'yellow']]], ['BLEED', '#e8cf5a', 0.5, 'red', [['RED CELLS', 'red'], ['OK', 'lime'], ['HIGH', 'orange']]], ['GUILLAIN-B.', '#a8dbe6', 0, W, [['0-10', 'lime'], ['OK', 'lime'], ['HIGH', 'red']]]],
        caption: [
          { from: 0.5, to: 6.2, text: 'Clear as water, nearly no cells. <b>Cloudy</b> is an emergency: bacteria, and the white cells come to eat them; between them they use up the sugar.' },
          { from: 6.2, to: 11.8, text: 'A <b>virus</b>: some cells, sugar untouched. A <b>bleed</b> too small for the CT: hours later the fluid is yellow, from red cells breaking down.' },
          { from: 11.8, to: 21, text: 'Protein high with almost no cells: <b>Guillain-Barré</b>. Special tests look for multiple sclerosis, cancer cells, the proteins of Alzheimer’s.' },
        ],
      }),
      {
        title: 'The pressure', minW: 160, dur: 15, view: 'pixel', scale: null, cues: [[4.5, () => sfx.blip(660)], [11, () => sfx.down()]],
        frame(t) {
          px.fillAll('ink');
          const cx = Math.round(px.W / 2), y1 = Math.min(120, px.H - 74), y0 = 10, Y = (v) => y1 - v / 40 * (y1 - y0);
          px.rect(cx - 22, Y(25), 13, Y(6) - Y(25), 'green', 0.55); px.text('NORMAL', cx - 26, Y(16), 'lime', 1, 1, 'right');
          px.rect(cx - 4, y0, 9, y1 - y0, 'black'); px.frame(cx - 5, y0 - 1, 11, y1 - y0 + 2, 'grey'); for (let v = 0; v <= 40; v += 5) { px.rect(cx + 6, Y(v), v % 10 ? 3 : 5, 1, 'grey'); if (v % 10 === 0) px.text(String(v), cx + 14, Y(v) - 2, 'grey'); } px.text('CM H2O', cx + 26, y0, 'mid');
          const v = (t < 7 ? 15 * span(t, 0.8, 4.5) : lerp(15, 34, span(t, 7.5, 11))) + 0.7 * Math.sin(t * 6.6) + 0.9 * Math.sin(t * 1.5); px.rect(cx - 4, Y(Math.max(0, v)), 9, y1 - Y(Math.max(0, v)), v > 25 ? 'orange' : 'cyan', 0.85);
          px.line(cx, y1 + 1, cx, y1 + 7, 'grey'); px.line(cx, y1 + 7, cx + 60, y1 + 7, 'grey'); px.rect(cx + 60, y1 + 5, 10, 5, 'pink'); api.keepOut([cx - 60, 4, 140, y1 + 8]);
        },
        caption: [
          { from: 0.5, to: 7, text: 'A tall thin tube on the hub: the fluid climbs until its weight balances the <b>opening pressure</b>, and quivers with each heartbeat and breath. Measured with the patient on one side, legs eased straight.' },
          { from: 7, to: 15, text: '<b>High</b>: infection, a clot in the brain’s veins, or raised pressure for no cause found, which threatens sight and is eased by letting some fluid go.' },
        ],
      },
      {
        ...pain(api, { title: 'The headache afterwards', dur: 17, scale: null, ticks: ['DAY 1', '2', '3', '4', '5'], curves: [{ label: 'HEAD', c: 'orange', pts: [1, 6.5, 8, 1, 0.5] }], to: 11, note: (t, P, b) => { const a = span(t, 7, 7.8); if (a > 0) { px.line(P.X(2.35), b[1], P.X(2.35), b[1] + b[3], 'red', a, 2); px.text('BLOOD PATCH', P.X(2.35) + 4, b[1] + 2, 'red', a); } } }),
        caption: [
          { from: 0.5, to: 7, text: 'A day or two on, a headache that comes on <b>sitting up</b> and goes lying down: fluid is still leaking from the hole. A thin, pencil-point needle makes it several times rarer.' },
          { from: 7, to: 17, text: 'Most stop within a week. If not, a <b>blood patch</b>: some of the patient’s own blood into the epidural space, where it clots over the hole. Often better within the hour.' },
        ],
      },
    ],
    hip: () => [
      gallery(api, {
        title: 'What it is for', dur: 16, scale: '10 cm', fadeIn: 0.4, pics: [{ src: T('pelvis', 'normal'), label: 'ITS OWN HIP' }, { src: T('pelvis', 'tha'), label: 'REPLACED', c: 'cyan', at: 7 }], marks: [[1, 7, 0, [0.1, 0.42, 0.24, 0.32]], [8, 16, 1, [0.08, 0.34, 0.28, 0.6], 'cyan']],
        caption: [
          { from: 0.4, to: 7, text: 'Groin pain can come from the hip, the back or a tendon. An injection into the joint answers <b>which</b>, and treats it too.' },
          { from: 7, to: 16, text: 'In worn joints it buys time before a <b>replacement</b>. But not in the three months before the operation: steroid left in the joint makes infection of the new one likelier.' },
        ],
      }),
      {
        ...pain(api, { title: 'A pain diary', dur: 18, scale: null, ticks: ['BEFORE', '1 H', '6 H', '2 D', '1 W', '1 M', '3 M'], curves: [{ label: 'HIP', c: 'orange', pts: [7, 1.2, 6, 6.5, 2.6, 2, 5.4] }], to: 13, note: (t, P, b) => { const s = (n, x0, x1, c, t0) => { const a = span(t, t0, t0 + 0.6); if (a > 0) { px.rect(P.X(x0), b[1] - 3, P.X(x1) - P.X(x0), 2, c, a); px.text(n, (P.X(x0) + P.X(x1)) / 2, b[1] - 10, c, a, 1, 'center'); } }; s('LIDOCAINE', 0.3, 2, 'cyan', 3); s('STEROID', 3.2, 6, 'lime', 8.5); } }),
        caption: [
          { from: 0.5, to: 6, text: 'Within the hour the <b>lidocaine</b> takes the pain away: it was the joint’s. That is the diagnosis, so the patient writes it down.' },
          { from: 6, to: 18, text: 'By night it is back, sometimes worse for a day. Then the <b>steroid</b> begins, over days, and lasts weeks to a few months.' },
        ],
      },
      tubes(api, {
        title: 'Or draw fluid out', dur: 16, every: 3, scale: null, ask: ['WHITE CELLS', 'PER uL'],
        rows: [['NORMAL', '#e6dc9a', 0, W, [['UNDER 200', 'lime']]], ['WORN', '#e2d27a', 0.08, W, [['TO 2 000', 'lime']]], ['GOUT, RA', '#d9cc86', 0.5, W, [['TO 50 000', 'orange']]], ['INFECTED', '#cfcfa0', 1, W, [['OVER 50 000', 'red']]]],
        caption: [{ from: 0.5, to: 16, text: 'The same needle, the other way: a hot, stiff hip is <b>aspirated</b>, nothing injected. Bacteria can ruin a joint within days, so pus goes to surgery the same day. The numbers overlap: the culture decides.' }],
      }),
      table(api, {
        title: 'The same needle, other uses', dur: 12, rows: [['MR ARTHROGRAM', ['GADOLINIUM, 1 PART IN 200', 'TORN LABRUM'], 'cyan'], ['CT ARTHROGRAM', ['IODINE', 'WHEN MRI CANNOT BE DONE'], 'yellow'], ['ANAESTHETIC ONLY', ['IS IT THE JOINT?'], 'lime'], ['ASPIRATE', ['INFECTION', 'CRYSTALS'], 'orange']],
        caption: [{ from: 0.5, to: 12, text: 'Swell the joint with dilute contrast before a scan, and it seeps into <b>tears</b> of the labrum that are otherwise closed and hidden.', corner: true }],
      }),
      table(api, {
        title: 'What to tell the patient', dur: 15, page: 3, rows: [['TODAY', ['THIGH MAY BE NUMB OR WEAK', 'NO DRIVING'], 'yellow'], ['DIABETES', ['SUGAR UP FOR A WEEK'], 'orange'], ['FLUSHED FACE', ['A DAY OR TWO, HARMLESS'], 'pink'], ['AGAIN?', ['NOT WITHIN 3 MONTHS'], 'cyan'], ['FEVER, HOT HIP', ['COME BACK TODAY'], 'red']],
        caption: [{ from: 0.5, to: 15, text: 'Infection is <b>rare</b>, about one in many thousands, and the one thing not to miss.', corner: true }],
      }),
    ],
    epidural: () => [
      gallery(api, {
        title: 'What it is for', dur: 20, scale: '5 cm', fadeIn: 0.4, pics: [{ src: T('spine', 'sick.t2s'), label: 'FROM THE SIDE' }, { src: T('spine', 'normal.t2a'), label: 'A HEALTHY DISC', c: 'lime', at: 6 }, { src: T('spine', 'sick.t2a'), label: 'A SLIPPED ONE', c: 'orange', at: 11 }],
        marks: [[1, 6, 0, [0.48, 0.64, 0.16, 0.14]], [6.6, 11, 1, [0.4, 0.44, 0.19, 0.18], 'lime'], [11.6, 20, 2, [0.42, 0.42, 0.19, 0.2], 'orange']],
        caption: [
          { from: 0.4, to: 6, text: 'An older patient’s back on MRI, with pain down one leg. One disc has dried out dark and <b>bulges</b> into the white of the canal.' },
          { from: 6, to: 11, text: 'Across a healthy one: a plump grey disc, and behind it the canal, round and full.' },
          { from: 11, to: 20, text: 'Across the bad one: a piece of the disc pushes out and pinches a <b>nerve root</b>. It hurts as much from inflammation as from pressure: that is what the steroid calms.' },
        ],
      }),
      gallery(api, {
        title: 'Three ways in', dur: 19, scale: '5 cm', focus: false, pics: [{ src: T('spine', 'sick.t2a'), label: 'ACROSS' }, { src: T('spine', 'sick.t2s'), label: 'FROM THE SIDE', at: 11 }],
        draw(t, B) { needle(t, B[0], [0.49, 0.93], [0.497, 0.665], 1.5, 4, 'yellow'); needle(t, B[0], [0.86, 0.86], [0.6, 0.55], 6.5, 9, 'lime'); needle(t, B[1], [0.79, 0.97], [0.655, 0.91], 12.5, 15, 'pink'); const s = (n, x, y, c, t0) => px.text(n, B[0][0] + x * B[0][2], B[0][1] + y * B[0][3], c, span(t, t0, t0 + 0.6)); s('1', 0.43, 0.88, 'yellow', 1.5); s('2', 0.87, 0.78, 'lime', 6.5); const b = B[1]; px.text('3', b[0] + 0.83 * b[2], b[1] + 0.9 * b[3], 'pink', span(t, 12.5, 13)); },
        caption: [
          { from: 0.4, to: 5.8, text: '<b>Between the laminae</b>, as in this film: the back of the space, spreading to both sides.' },
          { from: 5.8, to: 11, text: '<b>Through the foramen</b>, alongside the root itself: less drug, right where the disc presses. Only clear, non-particulate steroid here: grains in the root’s little artery can block it.' },
          { from: 11, to: 19, text: '<b>Caudal</b>, up through the opening at the tail of the sacrum: the farthest from the dura, and useful after back surgery.' },
        ],
      }),
      {
        ...pain(api, { title: 'What it buys', dur: 16, scale: null, ticks: ['BEFORE', '2 WK', '6 WK', '3 MO', '6 MO', '1 YR'], curves: [{ label: 'WITHOUT', c: 'grey', pts: [7.5, 6.8, 5.4, 4, 2.9, 2.2] }, { label: 'WITH', c: 'lime', pts: [7.5, 3.8, 3.4, 3.3, 2.7, 2] }], to: 10 }),
        caption: [{ from: 0.5, to: 16, text: 'Most slipped discs <b>shrink</b> and settle by themselves within the year. The injection does not change where it ends; it makes the first weeks bearable, enough to move and work, and spares some an operation.' }],
      },
      table(api, {
        title: 'Before', dur: 13, page: 3, rows: [['BLOOD THINNERS', ['STOPPED IN TIME, EACH ITS OWN'], 'red'], ['INFECTION', ['WAIT UNTIL IT HAS CLEARED'], 'orange'], ['CONTRAST ALLERGY', ['PREPARE, OR GO WITHOUT', 'NEVER GADOLINIUM'], 'yellow'], ['DIABETES', ['SUGAR WILL RISE FOR DAYS'], 'cyan'], ['LAST MRI', ['LOOK AT THE LEVEL FIRST'], 'lime']],
        caption: [{ from: 0.5, to: 13, text: 'The one to fear is a <b>bleed</b> in a closed canal: it presses on the nerves, and there is no way to press on it.', corner: true }],
      }),
      table(api, {
        title: 'Ring at once', dur: 14, page: 4, rows: [['LEGS', ['WEAKER BY THE HOUR'], 'red'], ['SADDLE', ['NUMB WHERE YOU SIT'], 'red'], ['BLADDER', ['CANNOT PASS WATER'], 'red'], ['FEVER', ['WITH NEW BACK PAIN'], 'orange'], ['HEADACHE', ['ONLY WHEN UPRIGHT'], 'yellow']],
        caption: [{ from: 0.5, to: 14, text: 'The first three mean the nerves are being <b>crushed</b>: an MRI and a surgeon within hours, or the damage stays. Fever may be an abscess, days later. The last is a small leak of CSF.', corner: true }],
      }),
    ],
    rfa: () => [
      {
        title: 'Is it this nerve?', dur: 16, view: 'pixel', scale: null, fadeIn: 0.4, cues: [[0.8, () => sfx.blip(520)], [5, () => sfx.blip(740)], [8.5, () => sfx.blip(880)]],
        frame(t) {
          px.fillAll('ink'); const w = Math.min(230, px.W - 20), x = Math.round((px.W - w) / 2), rows = [['BEFORE', 8, '8', 'orange', 0.8], ['TEST BLOCK 1', 1, '1', 'lime', 5], ['TEST BLOCK 2', 1.5, '1.5', 'lime', 8.5]];
          rows.forEach((r, i) => bars(api, [x, 26 + i * 18, w, 18], [r.slice(0, 4)], t, { max: 10, t0: r[4], lab: 54 }));
          px.text('PAIN OUT OF 10', x + 54, 16, 'grey'); px.text('80 % BETTER, TWICE', px.W / 2, 88, 'yellow', span(t, 11, 11.7), px.W > 200 ? 2 : 1, 'center'); api.keepOut([x, 10, w, 92]);
        },
        caption: [
          { from: 0.4, to: 5, text: 'Back pain has many causes, and the worn facet joints on a scan often are not it. So before anything is burned, a <b>test</b>.' },
          { from: 5, to: 16, text: 'A few drops of anaesthetic on the same nerves, on two separate days. Only if the pain all but goes, <b>both times</b>, is this the right treatment.' },
        ],
      },
      {
        ...pain(api, { title: 'The year after', dur: 18, scale: null, ticks: ['BEFORE', '1 WK', '3 WK', '3 MO', '6 MO', '9 MO', '1 YR'], curves: [{ label: 'BACK', c: 'orange', pts: [7.5, 8.2, 3, 2, 2.2, 4, 6.4] }], to: 11, note: (t, P, b) => { const a = span(t, 12, 13); if (a > 0) px.text('AGAIN', P.X(6) - 2, b[1] + 3, 'lime', a, 1, 'right'); } }),
        caption: [
          { from: 0.5, to: 7, text: 'Sore for a week or two, from the burn itself. Then the quiet: the nerve is cut off from its cell, and carries nothing.' },
          { from: 7, to: 18, text: 'It <b>regrows</b>, about a millimetre a day at best, along its old sheath. Six months to a year or so later the pain is back, and the same can be done again.' },
        ],
      },
      table(api, {
        title: 'Before', dur: 14, page: 3, rows: [['PACEMAKER', ['ITS CLINIC FIRST', 'PAD FAR FROM IT'], 'red'], ['NERVE STIMULATOR', ['SWITCHED OFF'], 'orange'], ['METAL SCREWS', ['TIP KEPT CLEAR: THEY HEAT'], 'yellow'], ['INFECTION', ['WAIT'], 'pink'], ['PREGNANT', ['NOT NOW'], 'violet']],
        caption: [{ from: 0.5, to: 14, text: 'The current runs from the bare tip through the body to the <b>pad</b>: anything electronic or metal in between is in its path.', corner: true }],
      }),
      table(api, {
        title: 'Afterwards', dur: 13, page: 3, rows: [['TODAY', ['NO DRIVING'], 'cyan'], ['1 TO 2 WEEKS', ['SORE, LIKE SUNBURN'], 'yellow'], ['WEEKS', ['A NUMB OR ITCHY PATCH'], 'pink'], ['THEN', ['MOVE: THE MUSCLES NEED IT'], 'lime'], ['WEAK LEG, FEVER', ['RING AT ONCE'], 'red']],
        caption: [{ from: 0.5, to: 13, text: 'The nerve burned is a small one: it moves one deep muscle of the back and feels the joint. Nothing in the arm or leg should <b>change</b>.', corner: true }],
      }),
    ],
  };
  return { title: 'Why, and what next', steps: CH[kind]() };
}
