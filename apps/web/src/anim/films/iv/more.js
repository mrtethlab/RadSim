/* IV FILM, chapter 5: harder veins, longer lines, and what comes after. The needle guided by
   ultrasound; the lines that end in the chest, on a radiograph, and what each is for; contrast in the
   wrong place; a reaction, told from a faint; the kidneys; the catheter out. The ultrasound pictures:
   scripts/build-anim-us.mjs; the radiographs: scripts/build-anim-xray.mjs. */
import { gallery, table } from '../../kit/gallery.js';

export function moreLines(api, S) {
  const { px, span, lerp, clamp01, sfx, rng } = api, us = (n) => S.us.tile('access', n);

  /* A line drawn on the chest film (fractions of it), radio-opaque, the film printed darker so that it shows over the
     heart, and only its upper part, FR of it, kept. port: its chamber. */
  const FR = [0.9, 0.68], inFR = ([x, y, w, h]) => [x / FR[0], y / FR[1], w / FR[0], h / FR[1]];
  const chest = (path, port = null) => {
    const im = S.xr.tile('chest', 'pa'), k = 3, out = document.createElement('canvas'), cv = document.createElement('canvas'); cv.width = im.width * k; cv.height = im.height * k;
    const g = cv.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(im, 0, 0, cv.width, cv.height); g.fillStyle = 'rgba(0,0,0,.36)'; g.fillRect(0, 0, cv.width, cv.height); g.lineCap = g.lineJoin = 'round';
    const P = path.map(([x, y]) => [x * cv.width, y * cv.height]), run = () => { g.beginPath(); g.moveTo(...P[0]); for (let i = 1; i < P.length - 1; i++) g.quadraticCurveTo(...P[i], (P[i][0] + P[i + 1][0]) / 2, (P[i][1] + P[i + 1][1]) / 2); g.lineTo(...P[P.length - 1]); g.stroke(); };
    g.strokeStyle = 'rgba(0,0,0,.55)'; g.lineWidth = 13; run(); g.strokeStyle = '#fff'; g.lineWidth = 7; run();
    if (port) { const [x, y] = [port[0] * cv.width, port[1] * cv.height]; g.fillStyle = 'rgba(0,0,0,.4)'; g.beginPath(); g.arc(x, y, 38, 0, 7); g.fill(); g.fillStyle = 'rgba(255,255,255,.8)'; g.beginPath(); g.arc(x, y, 33, 0, 7); g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 6; g.stroke(); g.fillStyle = 'rgba(120,120,120,.55)'; g.beginPath(); g.arc(x, y, 20, 0, 7); g.fill(); }
    out.width = Math.round(cv.width * FR[0]); out.height = Math.round(cv.height * FR[1]); out.getContext('2d').drawImage(cv, 0, 0);
    return out;
  };
  const TIP = [0.475, 0.475], SVC = [0.462, 0.3];
  const picc = chest([[0.0, 0.2], [0.08, 0.1], [0.2, 0.085], [0.36, 0.13], [0.45, 0.2], SVC, TIP]), jug = chest([[0.4, 0.0], [0.42, 0.1], [0.452, 0.2], SVC, TIP]),
    port = chest([[0.255, 0.265], [0.3, 0.18], [0.36, 0.1], [0.41, 0.075], [0.446, 0.18], SVC, TIP], [0.235, 0.29]), stray = chest([[0.0, 0.2], [0.08, 0.1], [0.2, 0.085], [0.33, 0.12], [0.41, 0.13], [0.42, 0.06], [0.4, 0.0]]);

  /* Contrast let loose at the elbow: a cloud in the soft tissue, white over the film. */
  const pool = (() => {
    const im = S.xr.tile('limb', 'elbow.ap'), cv = document.createElement('canvas'); cv.width = im.width; cv.height = im.height; const g = cv.getContext('2d'); g.drawImage(im, 0, 0);
    const id = g.getImageData(0, 0, cv.width, cv.height), r = rng(4), B = Array.from({ length: 26 }, () => { const a = r() * 6.3, d = Math.sqrt(r()); return [0.5 + 0.17 * d * Math.cos(a), 0.55 + 0.2 * d * Math.sin(a), 0.03 + 0.055 * r(), 0.35 + 0.65 * r()]; });
    for (let y = 0; y < cv.height; y++) for (let x = 0; x < cv.width; x++) { const u = x / cv.width, v = y / cv.height; let s = 0; for (const [a, b, w, k] of B) { const d = Math.hypot(u - a, (v - b) * cv.height / cv.width) / w; if (d < 2.6) s += k * Math.exp(-d * d); } const o = (y * cv.width + x) * 4, body = Math.min(1, id.data[o] / 26), q = clamp01(1 - Math.exp(-1.15 * s)) * body; for (let c = 0; c < 3; c++) id.data[o + c] += (246 - id.data[o + c]) * q; }
    g.putImageData(id, 0, 0); return cv;
  })();

  /* Two patients who have just turned pale: pulse and pressure of each, running. */
  function pale(t) {
    px.fillAll('ink');
    const wide = px.W > px.H, W = wide ? Math.min(150, (px.W - 30) / 2) : px.W - 20, h = wide ? 40 : 30, x0 = wide ? Math.round(px.W / 2 - W - 8) : 10;
    const one = (x, y, name, c, hr, bp, signs, t0) => {
      const a = span(t, t0, t0 + 0.7); if (a <= 0) return;
      px.text(name, x, y - 9, c, a); px.rect(x, y, W, h, 'black', 0.8 * a); px.frame(x, y, W, h, 'dkgrey', a);
      const sweep = ((t - t0) * 30) % W, beat = 60 / hr * 30; let l = null;                  // 30 px a second
      for (let i = 0; i < W - 1; i++) { if (i > sweep && i < sweep + 8) { l = null; continue; } const q = (i % beat) / beat * (60 / hr), s = (d, w, k) => k * Math.exp(-(((q - d) / w) ** 2)); const v = s(0.1, 0.025, 2.5) + s(0.185, 0.008, -3) + s(0.21, 0.011, h * 0.62) + s(0.235, 0.009, -5) + s(0.33, 0.04, 4), yy = y + h * 0.76 - v; if (l != null) px.line(x + i, l, x + i + 1, yy, c, a); l = yy; }
      px.text(String(hr), x + W - 3, y + 3, c, a, 2, 'right'); px.text(bp, x, y + h + 5, 'white', a, 2);
      signs.forEach((s, i) => px.text(s, x + (wide ? 0 : 58), y + h + (wide ? 21 : 4) + i * 8, 'grey', span(t, t0 + 1.2 + i * 0.7, t0 + 1.7 + i * 0.7)));
    };
    const y = wide ? 24 : 16; one(x0, y, 'A FAINT', 'cyan', 44, '80/50', ['PALE  SWEATING', 'SKIN CLEAR', 'CHEST CLEAR'], 0.4);
    if (wide) one(x0 + W + 16, y, 'ANAPHYLAXIS', 'red', 138, '70/40', ['HIVES  SWELLING', 'WHEEZE  HOARSE', 'GETTING WORSE'], 5); else one(x0, y + h + 40, 'ANAPHYLAXIS', 'red', 138, '70/40', ['HIVES  SWELLING', 'WHEEZE  HOARSE', 'GETTING WORSE'], 5);
    if (t > 10.5) api.mark(wide ? [x0 + W + 14, y - 11, W + 4, h + 57] : [x0 - 2, y + h + 29, W + 4, h + 38], 'red', t);
    api.keepOut([x0, 4, wide ? W * 2 + 16 : W, wide ? h + 68 : 2 * h + 74]);
  }

  /* Kidney function from 120 down to 0, and where contrast becomes a question. */
  function kidneys(t) {
    px.fillAll('ink');
    const W = Math.min(px.W - 24, 240), x = Math.round((px.W - W) / 2), y = 44, X = (v) => x + (120 - v) / 120 * W;
    for (const [a, b, c] of [[120, 45, 'green'], [45, 30, 'gold'], [30, 0, 'dkred']]) px.rect(X(a), y, (X(b) - X(a)) * span(t, 0.4, 1.4), 16, c);
    for (const v of [120, 90, 60, 45, 30, 0]) { px.rect(X(v), y + 16, 1, 4, 'mid'); px.text(String(v), X(v), y + 23, 'grey', 1, 1, 'center'); }
    px.text('eGFR, mL/min', x, y - 9, 'grey');
    const v = t < 5 ? lerp(95, 62, span(t, 1.5, 4.5)) : lerp(62, 24, span(t, 6, 9)), bad = v < 30; px.line(X(v), y - 5, X(v), y + 16, 'white'); px.rect(X(v) - 2, y - 7, 5, 4, 'white');
    px.text(v >= 45 ? 'GO AHEAD' : v >= 30 ? 'USUALLY FINE' : 'WEIGH IT UP', px.W / 2, y + 42, bad ? 'red' : v >= 45 ? 'lime' : 'yellow', 1, 2, 'center');
    if (t > 9.4) ['SALINE BEFORE AND AFTER', 'LEAST CONTRAST THAT WILL DO', 'METFORMIN HELD 48 H'].forEach((s, i) => px.text(s, px.W / 2, y + 62 + i * 9, 'white', span(t, 9.4 + i * 0.8, 10 + i * 0.8), 1, 'center'));
    api.keepOut([x - 6, y - 12, W + 12, 108]);
  }

  /* The catheter drawn out, a finger's pressure over it, and platelets closing the hole. */
  function out(t) {
    px.fillAll('ink');
    const W = px.W, ys = 40, yv = 76, r = 13, k = span(t, 1, 4), press = span(t, 4, 5) * (1 - span(t, 12, 13)), dy = press * 4, hx = W * 0.42;
    px.rect(0, ys + dy * 0.6, W, 4, 'peach'); px.rect(0, ys + 4 + dy * 0.6, W, yv - r - ys - 4, 'fat', 0.32); px.rect(0, yv - r - 3 + dy, W, 3, 'plum'); px.rect(0, yv - r + dy, W, 2 * r - dy, 'dkred'); px.rect(0, yv + r, W, 3, 'plum'); px.rect(0, yv + r + 3, W, 34, 'muscle', 0.25);
    const R = rng(9); for (let i = 0; i < 70; i++) { const u = R(), v = R() * 2 - 1, sp = 26 * (1 - v * v * 0.8), xx = (u * W + t * sp) % W; px.rect(xx, yv + dy / 2 + v * (r - 3 - dy / 2), 3, 2, 'red', 0.85); }
    // the catheter: from the hub outside, down through skin and wall, along the lumen
    if (k < 1) {
      const A = [hx - 64, ys - 14], B = [hx, yv - 2], ab = Math.hypot(B[0] - A[0], B[1] - A[1]), u = [(B[0] - A[0]) / ab, (B[1] - A[1]) / ab], L = ab + 62, back = k * L, n = Math.ceil(L);
      // a point s along it from the hub; as it comes out the hub goes back up its own line
      for (let i = 0; i <= n; i += 1) { const q = i - back, p = q < ab ? [A[0] + u[0] * q, A[1] + u[1] * q] : [B[0] + (q - ab), B[1] + (q - ab) * 0.04]; px.rect(Math.round(p[0]), Math.round(p[1]) - 1, 2, 3, i % 9 < 1 ? 'grey' : 'white'); }
      const h = [A[0] - u[0] * back, A[1] - u[1] * back]; px.rect(h[0] - 11, h[1] - 6, 13, 9, 'pink'); px.rect(h[0] - 14, h[1] - 4, 4, 5, 'white');
    }
    if (press > 0) { const gy = ys - 9 + dy; px.rect(hx - 20, gy, 40, 7, 'white', press); px.rect(hx - 20, gy + 6, 40, 1, 'grey', press); px.rect(hx - 9, gy - 26, 18, 26, '#d9a07a', press); px.rect(hx - 9, gy - 8, 18, 1, '#b87d5a', press); }
    // the hole in the wall: open, then plugged
    if (t > 3.4) { const plug = span(t, 6, 11); px.rect(hx - 6, yv - r - 3 + dy, 7, 3, 'red', 1 - plug); const N = Math.floor(26 * plug), Q = rng(3); for (let i = 0; i < N; i++) px.rect(hx - 8 + Q() * 11, yv - r - 4 + dy + Q() * 6, 2, 2, i % 3 ? 'gold' : 'white'); if (t > 5.6 && t < 12) api.mark([hx - 14, yv - r - 8 + dy, 22, 14], 'yellow', t); }
    api.keepOut([0, 0, W, yv + r + 10]);
  }

  return {
    title: 'Harder veins, longer lines', steps: [
      gallery(api, {
        title: 'When no vein shows', dur: 23, scale: '1 cm', fadeIn: 0.4,
        pics: [{ src: us('across'), label: 'ACROSS' }, { src: us('tip'), label: 'THE TIP', c: 'yellow', at: 9 }, { src: us('along'), label: 'ALONG', c: 'cyan', at: 15 }],
        marks: [[1, 5, 0, [0.32, 0.25, 0.23, 0.23], 'cyan'], [5, 9, 0, [0.58, 0.38, 0.29, 0.3], 'red'], [9.6, 15, 1, [0.37, 0.29, 0.13, 0.2]], [15.6, 23, 2, [0.3, 0.22, 0.4, 0.3], 'cyan']],
        draw(t, B) { const b = B[2]; if (t < 16.5) return; const k = span(t, 16.5, 20), P = [0.02, 0.0], Q = [0.55, 0.36], x = lerp(P[0], Q[0], k), y = lerp(P[1], Q[1], k); px.line(b[0] + P[0] * b[2], b[1] + P[1] * b[3], b[0] + x * b[2], b[1] + y * b[3], 'white'); px.line(b[0] + P[0] * b[2], b[1] + P[1] * b[3] + 1, b[0] + x * b[2], b[1] + y * b[3] + 1, 'grey'); px.rect(b[0] + x * b[2] - 1, b[1] + y * b[3] - 1, 3, 3, 'yellow'); },
        cues: [[9.6, () => sfx.blip(880)], [20, () => sfx.blip(990)]],
        caption: [
          { from: 0.4, to: 5, text: 'Nothing to see, nothing to feel: use <b>ultrasound</b>. Inside the upper arm, the basilic vein: big, and it closes when pressed.' },
          { from: 5, to: 9, text: 'Beside it, what to stay out of: the <b>artery</b>, which does not, and the speckled <b>nerve</b>.' },
          { from: 9, to: 15, text: 'Across the vein, the needle is only a dot. Slide the probe on until the dot is gone, advance until it is back: that is the <b>tip</b>, followed down into the dark of the lumen.' },
          { from: 15, to: 23, text: 'Along the vein, the whole needle shows. A deep vein needs a <b>longer</b> catheter: half of it at least should lie inside, or it works loose.' },
        ],
      }),
      gallery(api, {
        title: 'Lines that end in the chest', dur: 26, scale: '10 cm',
        pics: [{ src: picc, label: 'PICC' }, { src: jug, label: 'JUGULAR', at: 7 }, { src: port, label: 'PORT', at: 12 }, { src: stray, label: 'GONE ASTRAY', c: 'red', at: 19 }],
        marks: [[1, 3.8, 0, inFR([0.0, 0.05, 0.3, 0.17])], [3.8, 7, 0, inFR([0.42, 0.4, 0.11, 0.13]), 'lime'], [7.6, 12, 1, inFR([0.36, 0.0, 0.14, 0.24])], [12.6, 19, 2, inFR([0.16, 0.2, 0.15, 0.17])], [19.6, 26, 3, inFR([0.35, 0.0, 0.14, 0.18]), 'red']],
        caption: [
          { from: 0.4, to: 7, text: 'A <b>PICC</b>: in at the upper arm, and on to where the great vein meets the heart. Blood rushes past the tip there, so harsh drugs are diluted at once. Weeks to months.' },
          { from: 7, to: 12, text: 'In at the <b>neck</b>, for the operating room and intensive care: several channels, fast. Days.' },
          { from: 12, to: 19, text: 'A <b>port</b>: a chamber under the skin, reached with a needle when it is wanted, nothing outside between times. Years of chemotherapy.' },
          { from: 19, to: 26, text: 'The film taken afterwards is to see the <b>tip</b>. This one has turned up into the neck. Not to be used until it is moved.' },
        ],
      }),
      table(api, {
        title: 'Which line for contrast?', dur: 15, page: 5,
        rows: [['20 G, ELBOW', ['5 mL/s'], 'pink'], ['22 G, FOREARM', ['3 mL/s'], 'blue'], ['PICC, PORT', ['ONLY IF MARKED FOR POWER', 'TO ITS LIMIT'], 'violet'], ['JUGULAR LINE', ['ITS LABEL, ITS LARGEST CHANNEL'], 'yellow'], ['DIALYSIS LINE', ['LEAVE IT ALONE'], 'red'], ['FISTULA ARM', ['NEVER'], 'red']],
        caption: [{ from: 0.5, to: 15, text: 'An injector can push past 300 psi, enough to burst a line not made for it. <b>Power-injectable</b> ones say so, on the line or on the patient’s card, with the fastest rate allowed. Always blood back first, and a flush.', corner: true }],
      }),
      gallery(api, {
        title: 'Contrast in the arm', dur: 16, scale: '5 cm',
        pics: [{ src: S.xr.tile('limb', 'elbow.ap'), label: 'BEFORE' }, { src: pool, label: 'AFTER', c: 'orange', at: 3 }],
        marks: [[4, 16, 1, [0.26, 0.36, 0.48, 0.4], 'orange']],
        caption: [
          { from: 0.4, to: 8, text: 'The scan shows nothing white where it should be. The contrast is all here: <b>extravasation</b>, in about one injection in two hundred.' },
          { from: 8, to: 16, text: 'Most settle with the arm raised and a cold pack. Watch for tight swelling, blisters, numb or cold <b>fingers</b>: then a surgeon, at once. It is why someone feels the site for the first seconds.' },
        ],
      }),
      {
        title: 'Pale and clammy', dur: 19, view: 'pixel', scale: null, frame: pale,
        cues: [...Array.from({ length: 4 }, (_, i) => [0.6 + i * 1.36, () => sfx.blip(520)]), ...Array.from({ length: 30 }, (_, i) => [5.4 + i * 0.435, () => sfx.tick()])],
        caption: [
          { from: 0.4, to: 5, text: 'Two patients, minutes after contrast. This one’s pulse is <b>slow</b>: a faint. Legs up, and it passes.' },
          { from: 5, to: 10.5, text: 'This one’s is <b>racing</b>, with hives and a tight chest: an allergic-like reaction, severe in about 1 in 2,500.' },
          { from: 10.5, to: 19, text: '<b>Adrenaline</b>, 0.3 mg into the outer thigh, now; then help, oxygen, fluids. Most begin within 5 minutes, nearly all within 20: so nobody is sent home before.' },
        ],
      },
      {
        title: 'And the kidneys', dur: 16, view: 'pixel', scale: null, frame: kidneys,
        caption: [
          { from: 0.4, to: 6, text: 'Contrast leaves through the <b>kidneys</b>, half of it within two hours. Working well, or even half well, they are not troubled by it.' },
          { from: 6, to: 16, text: 'Under <b>30</b>, or failing suddenly, there may be a risk. Not a ban: a needed scan is still done, with care taken.' },
        ],
      },
      {
        title: 'Out', dur: 16, view: 'pixel', scale: '1 cm', frame: out, fadeOut: 1, cues: [[1, () => sfx.whoosh()], [4.4, () => sfx.click()]],
        caption: [
          { from: 0.4, to: 5, text: 'After the watching time, out it comes: straight back along its own line, and the <b>tip</b> looked at. Whole, or part of it is still in there.' },
          { from: 5, to: 16, text: 'Firm pressure for two or three minutes, longer on blood thinners, the arm straight. <b>Platelets</b> close the hole. A bent elbow only opens it again, and makes the bruise.' },
        ],
      },
    ],
  };
}
