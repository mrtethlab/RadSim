/* DXA FILM, chapter 5: the rest of what the scanner does. The spine from the side and the three ways a
   vertebra breaks; the forearm; what spoils a spine's number, worked on this patient's own scan; the
   texture under the number; the whole body in bone, fat and lean; the risk, not the density, being what
   is treated; who and when. The pictures: scripts/build-anim-dxa.mjs. */
import { gallery, table, bars } from '../../kit/gallery.js';
import { layout, show, point } from '../../kit/picture.js';

export function exams(api, S) {
  const { px, span, clamp01, sfx } = api, T = (g, n) => S.pics.tile(g, n), SP = S.J?.spine, REF = S.J?.ref?.spine || { yMean: 1.047, ySD: 0.11 };

  /* This patient's spine with something added, measured again the way the analysis does: mineral over
     area in L1 to L4 (or one of them). change(bmd, rois) edits both. */
  const again = (name, change = null, only = null) => {
    if (!SP) return { src: document.createElement('canvas'), label: name };
    const { nx, nz } = SP, b = Float32Array.from(SP.bmd), rois = SP.rois.map((r) => ({ ...r })), at = (row, c) => (nz - 1 - row) * nx + c;
    change?.(b, rois, at);
    let bmc = 0, n = 0; for (const r of rois) if (!only || r.label === only) for (let row = r.a; row < r.b; row++) for (let c = r.x0; c <= r.x1; c++) { const v = b[at(row, c)]; if (v > 0.02) { bmc += v; n++; } }
    const bmd = bmc / Math.max(1, n), t = (bmd - REF.yMean) / REF.ySD, k = 4, small = document.createElement('canvas'), cv = document.createElement('canvas'); small.width = nx; small.height = nz; cv.width = nx * k; cv.height = nz * k;
    const g0 = small.getContext('2d'), id = g0.createImageData(nx, nz), top = SP.max.bmd * 0.75;
    for (let r = 0; r < nz; r++) for (let c = 0; c < nx; c++) { const v = clamp01(b[r * nx + c] / top), o = (r * nx + nx - 1 - c) * 4; id.data[o] = 255 * Math.min(1, v * 1.2); id.data[o + 1] = 255 * Math.min(1, v * 1.05); id.data[o + 2] = 255 * Math.min(1, v * 0.9); id.data[o + 3] = 255; }
    g0.putImageData(id, 0, 0);
    const g = cv.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(small, 0, 0, nx * k, nz * k); g.strokeStyle = '#ffec27'; g.lineWidth = 2;
    for (const r of rois) if (!only || r.label === only) g.strokeRect((nx - 1 - r.x1) * k, (nz - r.b) * k, (r.x1 - r.x0 + 1) * k, (r.b - r.a) * k);
    return { src: cv, label: `${name}  T ${t < 0 ? '-' : '+'}${Math.abs(t).toFixed(1)}`, t, bmd };
  };
  const blob = (b, at, row, c, sr, sc, add) => { for (let y = Math.floor(row - 3 * sr); y <= row + 3 * sr; y++) for (let x = Math.floor(c - 3 * sc); x <= c + 3 * sc; x++) if (y >= 0 && x >= 0 && y < SP.nz && x < SP.nx) b[at(y, x)] += add * Math.exp(-(((y - row) / sr) ** 2) - (((x - c) / sc) ** 2)); };
  const plain = again('AS SCANNED');
  // bony spurs at the discs' edges, and dense worn joints behind
  const worn = again('ARTHRITIS', (b, rois, at) => { for (const l of ['L4', 'L3', 'L2']) { const r = rois.find((q) => q.label === l), w = r.x1 - r.x0; if (!r) continue; for (const row of [r.a + 1, r.b - 1]) { blob(b, at, row, r.x0 + w * 0.14, 3, 4.5, 0.75); blob(b, at, row, r.x1 - w * 0.14, 3, 4.5, 0.65); blob(b, at, row, (r.x0 + r.x1) / 2, 1.6, w * 0.3, 0.3); } blob(b, at, r.a + 5, r.x0 + w * 0.36, 5, 3.5, 0.6); blob(b, at, r.a + 5, r.x1 - w * 0.36, 5, 3.5, 0.6); } });
  // L2 crushed to half its height: the same mineral on half the area
  const squash = (b, rois, at) => { const r = rois.find((q) => q.label === 'L2'); if (!r) return; const old = b.slice(), h = r.b - r.a, f = 0.55, H = Math.round(h * f), lost = h - H; for (let row = r.a; row < SP.nz; row++) for (let c = 0; c < SP.nx; c++) { if (row < r.a + H) { const y = r.a + (row - r.a + 0.5) / f - 0.5, i = Math.floor(y); b[at(row, c)] = (old[at(i, c)] * (1 - y + i) + old[at(Math.min(SP.nz - 1, i + 1), c)] * (y - i)) / f; } else b[at(row, c)] = row + lost < SP.nz ? old[at(row + lost, c)] : old[at(SP.nz - 1, c)]; } r.b -= lost; const up = rois.find((q) => q.label === 'L1'); up.a -= lost; up.b -= lost; };
  const before = again('L2', null, 'L2'), crushed = again('L2 CRUSHED', squash, 'L2');
  const metal = again('SCREWS', (b, rois, at) => { const [r3, r4] = ['L3', 'L4'].map((l) => rois.find((q) => q.label === l)); if (!r3 || !r4) return; for (const q of [0.27, 0.73]) { const xc = r3.x0 + q * (r3.x1 - r3.x0); for (let row = r4.a + 8; row < r3.b - 8; row++) for (let c = Math.round(xc - 2); c <= xc + 2; c++) b[at(row, c)] = 2.6; for (const r of [r3, r4]) for (let c = -7; c <= 7; c++) for (let y = -2; y <= 2; y++) b[at(Math.round((r.a + r.b) / 2) + y, Math.round(xc + c))] = 2.6; } });

  // the body: lean red, fat yellow, as bright as it is thick, the bone white over it
  let body = null;
  const comp = () => {
    if (body) return body; const t = T('body', 'fat'), F = S.pics.greys('body', 'fat'), M = S.pics.greys('body', 'mass'), B = S.pics.greys('body', 'bone'); body = document.createElement('canvas'); body.width = t.width; body.height = t.height;
    const g = body.getContext('2d'), id = g.createImageData(t.width, t.height);
    for (let i = 0; i < F.length; i++) { const f = clamp01((F[i] - 0.08) / 0.8), m = F[i] > 0.012 ? 0.45 + 0.55 * clamp01(M[i] * 1.5) : 0, b = clamp01(B[i] * 1.1 - 0.1) * 0.8, c = [205 + 50 * f, 40 + 180 * f, 50 + 20 * f]; for (let k = 0; k < 3; k++) id.data[i * 4 + k] = c[k] * m * (1 - b) + 245 * b; id.data[i * 4 + 3] = 255; }
    g.putImageData(id, 0, 0); return body;
  };
  function whole(t) {
    px.fillAll('ink');
    const wide = px.W > px.H, ar = S.pics.ar('body'), B = layout(px, 2, { ar, top: 12, below: wide ? 52 : 116, gap: 8 });
    if (wide) B.forEach((b) => { b[0] -= 62; });
    show(api, T('body', 'bone'), B[0], { label: 'BONE' }); const a = span(t, 3.5, 4.6); if (a > 0) show(api, comp(), B[1], { label: 'LEAN AND FAT', c: 'yellow', a });
    if (t > 1 && t < 3.5) point(api, B[0], [0.02, 0.01, 0.96, 0.98], t);
    const x = wide ? B[1][0] + B[1][2] + 12 : 6, y = wide ? 34 : B[0][1] + B[0][3] + 8, w = wide ? Math.min(136, px.W - x - 6) : px.W - 12;
    if (t > 7) bars(api, [x, y, w, wide ? 48 : 36], [['LEAN', 44.4, '44 kg', 'red'], ['FAT', 31.3, '31 kg', 'yellow'], ['BONE', 2.2, '2.2 kg', 'white']], t, { max: 44.4, t0: 7.2, every: 0.6, lab: 24 });
    if (t > 10) px.text('40 % FAT', wide ? x + 24 : px.W / 2, y + (wide ? 56 : 38), 'yellow', span(t, 10, 10.6), wide ? 2 : 1, wide ? 'left' : 'center');
    if (wide) api.keepOut([x, y, w, 72]); else api.keepOut([0, y, px.W, 48]);
  }

  return {
    title: 'Beyond the T-score', steps: [
      gallery(api, {
        title: 'The spine from the side', dur: 21, scale: '5 cm', fadeIn: 0.4,
        pics: [{ src: T('side', 'whole'), label: 'FROM THE SIDE' }, { src: T('side', 'wedge'), label: 'WEDGED', c: 'orange', at: 6 }, { src: T('side', 'hollow'), label: 'HOLLOWED', c: 'orange', at: 11 }, { src: T('side', 'crush'), label: 'CRUSHED', c: 'red', at: 15 }],
        marks: [[0.8, 6, 0, [0.16, 0.02, 0.42, 0.7]], [6.5, 11, 1, [0.42, 0.4, 0.4, 0.2], 'orange'], [11.5, 15, 2, [0.42, 0.38, 0.4, 0.22], 'orange'], [15.5, 21, 3, [0.4, 0.46, 0.44, 0.15], 'red']],
        caption: [
          { from: 0.4, to: 6, text: 'Most broken vertebrae are never noticed: a sore back, a lost inch. The same scanner, its arm turned <b>sideways</b> or the patient on one side, finds them.' },
          { from: 6, to: 11, text: 'The front gives way: a <b>wedge</b>, and the spine above tips forward.' },
          { from: 11, to: 15, text: 'The ends cave in under the discs: hollowed on <b>both sides</b>.' },
          { from: 15, to: 21, text: 'The whole body <b>crushed</b>. A fifth of the height lost is a fracture, over two fifths a severe one. With no fall to explain it, that is osteoporosis, whatever the T-score.' },
        ],
      }),
      gallery(api, {
        title: 'The forearm', dur: 13, scale: '5 cm',
        pics: [{ src: T('arm', 'fore'), label: 'FOREARM' }], marks: [[4.5, 13, 0, [0.29, 0.45, 0.22, 0.09]]],
        caption: [
          { from: 0.4, to: 4.5, text: 'Spine and hips full of metal, or a patient too heavy for the table: scan the arm they write less with.' },
          { from: 4.5, to: 13, text: 'The <b>third of the way</b> up the radius is nearly all hard outer bone: the kind an overactive parathyroid takes first, while the spine still looks well.' },
        ],
      }),
      gallery(api, {
        title: 'What spoils the number', dur: 25, scale: '5 cm',
        pics: [{ src: plain.src, label: plain.label, c: 'cyan' }, { src: worn.src, label: worn.label, c: 'orange', at: 5 }, { src: crushed.src, label: crushed.label, c: 'orange', at: 11 }, { src: metal.src, label: metal.label, c: 'red', at: 18 }],
        marks: [[1, 5, 0, [0.22, 0.2, 0.56, 0.62], 'cyan'], [5.5, 11, 1, [0.22, 0.34, 0.56, 0.48], 'orange'], [11.5, 18, 2, [0.22, 0.42, 0.56, 0.12], 'orange'], [18.5, 25, 3, [0.22, 0.5, 0.56, 0.34], 'red']],
        caption: [
          { from: 0.4, to: 5, text: 'This patient’s own spine again, as it was measured.' },
          { from: 5, to: 11, text: 'Give it an old back’s <b>spurs</b> and worn joints: mineral in the box, but no strength. The number improves; the bone has not.' },
          { from: 11, to: 18, text: `Crush L2: the same mineral on half the area. Its own T-score goes from ${before.t?.toFixed(1).replace('-', '−')} to ${crushed.t < 0 ? '−' : '+'}${Math.abs(crushed.t ?? 0).toFixed(1)}: a <b>broken</b> vertebra reads as a better one.` },
          { from: 18, to: 25, text: 'Screws, bowel barium, a calcified aorta, a zip: look at the <b>picture</b> before the number. Bad vertebrae are left out; with fewer than two good ones, use the hip and the forearm.' },
        ],
      }),
      gallery(api, {
        title: 'Texture', dur: 17, scale: '2 mm',
        pics: [{ src: T('texture', 'good'), label: 'WHOLE', c: 'lime' }, { src: T('texture', 'good.seen'), label: 'AS SCANNED', c: 'lime', at: 6 }, { src: T('texture', 'poor'), label: 'BROKEN', c: 'orange', at: 3 }, { src: T('texture', 'poor.seen'), label: 'AS SCANNED', c: 'orange', at: 6 }], focus: false, below: 50,
        caption: [
          { from: 0.4, to: 6, text: 'Two pieces of spongy bone with the <b>same mineral</b>, so the same BMD. In one the struts are many and joined; in the other, few and broken through. It is far weaker.' },
          { from: 6, to: 17, text: 'The scan cannot see a strut, but its pixels vary: gently over the first, wildly over the second. That is the <b>trabecular bone score</b>, read from the spine scan already taken. Diabetes and steroids spoil it before the BMD.' },
        ],
      }),
      {
        title: 'The whole body', dur: 19, view: 'pixel', scale: '50 cm', frame: whole, cues: [[7.3, () => sfx.blip(660)], [7.9, () => sfx.blip(740)], [8.5, () => sfx.blip(880)]],
        caption: [
          { from: 0.4, to: 7, text: 'A few minutes, head to foot (the head left off here). Where there is no bone, the two energies are free to solve for something else: how much of the tissue is <b>lean</b>, how much <b>fat</b>.' },
          { from: 7, to: 19, text: 'Every kilogram, limb by limb. It follows athletes, wasting illness, growing children, and the patients on <b>weight-loss</b> drugs: is it fat they are losing, or muscle?' },
        ],
      },
      table(api, {
        title: 'From density to risk', dur: 18, every: 1.0, page: 5,
        rows: [['BONE', ['FEMORAL NECK BMD', 'OLD FRACTURE'], 'yellow'], ['BODY', ['AGE', 'SEX', 'WEIGHT', 'HEIGHT'], 'cyan'], ['FAMILY', ['A PARENT BROKE A HIP'], 'pink'], ['HABITS', ['SMOKING', '3 DRINKS A DAY'], 'orange'], ['ILLNESS', ['STEROIDS', 'RHEUMATOID ARTHRITIS'], 'violet'], ['RISK', ['HIP 3 %  OR ANY MAJOR 20 %: TREAT'], 'red']],
        caption: [
          { from: 0.5, to: 8, text: 'Half of the bones that break belong to people whose T-score never reached −2.5. Age and history count as much.', corner: true },
          { from: 8, to: 18, text: '<b>FRAX</b> puts them together: the chance of a fracture in the next ten years. In the United States, 3 % for the hip or 20 % for any major one is where treatment pays.', corner: true },
        ],
      }),
      table(api, {
        title: 'Who, and when', dur: 15, page: 6,
        rows: [['WOMEN', ['FROM 65', 'SOONER WITH RISKS'], 'pink'], ['MEN', ['FROM 70', 'SOONER WITH RISKS'], 'cyan'], ['BROKE A BONE?', ['AFTER 50, FROM A SIMPLE FALL'], 'orange'], ['STEROIDS', ['3 MONTHS OR MORE'], 'violet'], ['ON TREATMENT', ['AGAIN IN 1 TO 2 YEARS', 'SAME MACHINE'], 'lime'], ['CHILDREN', ['BODY AND SPINE', 'Z-SCORE ONLY'], 'yellow'], ['NOT NOW', ['PREGNANT', 'BARIUM OR CONTRAST THIS WEEK'], 'red']],
        caption: [{ from: 0.5, to: 15, text: 'A broken hip kills about one in five within the year. The scan that sees it coming costs less dose than <b>a day</b> of living.', corner: true }],
      }),
    ],
  };
}
