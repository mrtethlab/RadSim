/* CT FILM: contrast. The power injector; saline before (is the vein good?) and after (nothing left lying
   in the arm); what a faster and a larger injection do to the aorta (bolus.js); when to scan: tracking the
   bolus, or a small test bolus first, and the two side by side; the arterial and portal venous phases on
   the model's own slice (the enhancement curves in slice.js). */
import { setOpacity } from '../../kit/stage.js';
import { ENH, huTable, drawSlice } from './slice.js';
import { PZ } from './rig.js';
import { hud, box } from './kit.js';
import { aorta, peak, above, fluidAt, DEAD_ML } from './bolus.js';

const PIX = { view: 'pixel', scale: null, minW: 170 };

export function contrast(api, S) {
  const { px, sfx, span, clamp01 } = api, A = S.img.ax_abd, COUCH = 75;
  const wideNow = () => px.W > px.H * 1.1;
  const roomBase = (o = {}) => {
    S.view({ inside: false, shell: 1, patient: true, injector: true, ...o });
    S.rig.couch.visible = S.rig.couchBase.visible = true;
    setOpacity(S.rig.couch, 1); setOpacity(S.rig.couchBase, 1);
    S.setCouch(COUCH, 0); S.setLasers(0); S.setAngle(0); S.setBeam(4, false);
    S.chamber.position.set(0, 0, 0);
  };
  // where the line meets the patient: the left side of the upper chest, where an arm would lie
  const lineEnd = () => [21, S.ISO_Y + 3, COUCH + PZ - 29];
  let lineCurve = null;

  // ---------------------------------------------------------------- the aorta on the slice
  const aortaPx = (() => {
    let sx = 0, sy = 0, n = 0;
    for (let y = 0; y < A.h; y++) for (let x = 0; x < A.w; x++) if (A.ids[y * A.w + x] === 29) { sx += x; sy += y; n++; }
    return n ? [sx / n, sy / n] : [A.w / 2, A.h / 2];
  })();
  const liverPx = (() => {
    let sx = 0, sy = 0, n = 0;
    for (let y = 0; y < A.h; y++) for (let x = 0; x < A.w; x++) if (A.ids[y * A.w + x] === 11) { sx += x; sy += y; n++; }
    return n ? [sx / n, sy / n] : [A.w / 3, A.h / 2];
  })();
  // ---------------------------------------------------------------- saline before and after
  /* The line and the arm vein as one long pipe, 60 mL from the syringe to the heart's door; what lies at
     each place is worked out from what has been pushed in. */
  const COL = { blood: 'dkred', saline: 'cyan', contrast: 'orange' }, PIPE = 52, NEEDLE = 11;
  // the arm and the trunk the pipe runs into: w units of pipe from x0 at height y, r half the arm's thickness
  function body(y, x0, w, h, r, a = 1) {
    const g = px.g, X = (ml) => x0 + ml / PIPE * w, m = y + h / 2, sh = X(DEAD_ML); g.save(); g.globalAlpha = a * px.alpha;
    g.beginPath(); g.moveTo(X(4), m + r * 0.75); g.lineTo(X(4), m - r * 0.75); g.quadraticCurveTo(X(NEEDLE), m - r * 1.05, sh - 4, m - r * 1.15); g.quadraticCurveTo(sh + 6, m - r * 1.5, sh + 14, m - r * 1.7);
    g.lineTo(X(PIPE) + 30, m - r * 1.7); g.lineTo(X(PIPE) + 30, m + r * 1.7); g.lineTo(sh + 12, m + r * 1.7); g.lineTo(sh + 6, m + r * 1.25); g.quadraticCurveTo(X(NEEDLE), m + r * 1.1, X(4), m + r * 0.75); g.closePath();
    g.fillStyle = '#5a3f38'; g.fill(); g.strokeStyle = '#a67a66'; g.lineWidth = 0.8; g.stroke(); g.restore();
  }
  function pipe(y, parts, { lab, x0, w, h = 9, r = 13, a = 1 }) {
    const N = x0 + w * NEEDLE / PIPE; body(y, x0, w, h, r, a);
    // what lies along it, a run of one fluid at a time; thinner before the needle (tubing) than after it (vein)
    for (const [u, v, k] of [[0, NEEDLE, 0.45], [NEEDLE, PIPE, 1]]) {
      const X0 = x0 + u / PIPE * w, X1 = x0 + v / PIPE * w, hh = h * k, yy = y + (h - hh) / 2; let from = X0, f = fluidAt(u + 0.01, parts);
      for (let x = X0 + 0.5; x < X1; x += 0.5) { const q = fluidAt((x - x0) / w * PIPE, parts); if (q !== f) { px.rect(from, yy, x - from, hh, COL[f], a); from = x; f = q; } }
      px.rect(from, yy, X1 - from, hh, COL[f], a);
      px.frame(X0 - 1, yy - 1, X1 - X0 + 2, hh + 2, k < 1 ? 'white' : 'black', 0.7 * a);
    }
    px.line(N - 5, y - 4, N + 2, y + h / 2, 'white', a, 0, 1.6);                      // the cannula going in
    // the syringe that feeds it
    const last = parts.length ? parts[parts.length - 1][0] : 'saline', sy = y + h / 2; px.rect(x0 - 24, sy - 5, 20, 10, 'dkgrey', a); px.rect(x0 - 23, sy - 4, 18, 8, COL[last], a); px.frame(x0 - 24, sy - 5, 20, 10, 'white', 0.8 * a); px.rect(x0 - 4, sy - 1.4, 4, 2.8, 'white', 0.8 * a);
    if (lab) px.text(lab, x0 - 24, y - r - 11, 'white', a);
  }
  // the push of a list of [fluid, mL, mL/s] by time u
  const pushed = (seq, u) => { const o = []; for (const [f, ml, r] of seq) { const v = Math.max(0, Math.min(ml, u * r)); if (v > 0) o.push([f, v]); u -= ml / r; if (u <= 0) break; } return o; };
  const heartIcon = (x, y, r, k, a = 1) => { const s = r * (1 + 0.06 * Math.sin(k * 7)); px.circle(x - s * 0.45, y - s * 0.2, s * 0.6, 'red', a, true); px.circle(x + s * 0.45, y - s * 0.2, s * 0.6, 'red', a, true); for (let i = 0; i <= s; i++) px.rect(x - (s - i) * 0.98, y + i * 0.95, 2 * (s - i) * 0.98, 1.2, 'red', a); };
  function saline(t) {
    px.fillAll('ink');
    const wide = wideNow(), x0 = wide ? px.W * 0.16 : 34, w = wide ? px.W * 0.6 : px.W - 76, X = (ml) => x0 + ml / PIPE * w, hx = X(PIPE) + 14;
    if (t < 8) {
      const y = 64, h = 13, r = 26; pipe(y, pushed([['saline', 40, 9]], t - 1.6), { x0, w, h, r }); heartIcon(hx, y + 5, 10, t);
      px.text('SALINE 20 mL', x0 - 24, y - 12, 'cyan'); px.text('ARM', X(20), y - 16, 'peach', 1, 1, 'center'); px.text('CHEST', X(43), y - 26, 'peach', 1, 1, 'center');
      // the place to watch: over the tip of the cannula
      const ok = span(t, 5.6, 6.2); if (ok > 0) { const cx = X(NEEDLE + 4), cy = y + h + 9; px.circle(cx, cy, 4.6, 'lime', ok); px.line(cx - 2.4, cy, cx - 0.8, cy + 2.4, 'lime', ok, 0, 1.4); px.line(cx - 0.8, cy + 2.4, cx + 2.8, cy - 2.4, 'lime', ok, 0, 1.4); px.text('NO SWELLING', cx + 9, cy - 2, 'lime', ok); }
      api.keepOut([x0 - 26, y - r * 1.7 - 4, w + 58, r * 3.4 + 18]); api.mark([X(NEEDLE) - 9, y - 9, X(14) - X(0), h + 18], 'cyan', t); return;
    }
    const u = (t - 8.6) * 7 / 4, yA = 40, yB = 106, ml = Math.round(Math.min(100, Math.max(0, u * 6.4)));
    const FIRST = ['saline', 60, 1e6], INJ = ['contrast', 100, 6.4];
    pipe(yA, pushed([FIRST, INJ], u), { x0, w, lab: 'CONTRAST ONLY' }); pipe(yB, pushed([FIRST, INJ, ['saline', 40, 6.4]], u), { x0, w, lab: 'SALINE BEHIND IT' }); heartIcon(hx, yA + 4, 8, t); heartIcon(hx, yB + 4, 8, t);
    px.text(`${ml} mL IN`, X(DEAD_ML) - 2, yA - 24, 'orange', 1, 1, 'right');
    const done = span(t, 18.4, 19.2); if (done > 0) { px.text(`${DEAD_ML} mL LEFT BEHIND`, X(20), yA + 13, 'orange', done, 1, 'center'); px.text('ALL OF IT ON ITS WAY', X(20), yB + 13, 'cyan', done, 1, 'center'); }
    for (const y of [yA, yB]) api.keepOut([x0 - 26, y - 25, w + 58, 53]);
    if (t > 18.4) api.mark([x0 - 3, yA - 4, X(DEAD_ML) - x0 + 5, 17], 'orange', t); else if (t > 17.2) api.mark([x0 - 3, yB - 4, w * 0.4, 17], 'cyan', t);
  }

  // ---------------------------------------------------------------- how fast, how much
  const AO = { x: aortaPx[0] - 34, y: aortaPx[1] - 30, w: 68, h: 54 };                // the part of the slice round the aorta
  const crop = (() => { const ids = new Uint8Array(AO.w * AO.h); for (let y = 0; y < AO.h; y++) for (let x = 0; x < AO.w; x++) ids[y * AO.w + x] = A.ids[(Math.round(AO.y) + y) * A.w + Math.round(AO.x) + x]; return { w: AO.w, h: AO.h, ids }; })();
  const lit = new Map(), litBy = (hu) => { const k = Math.round(hu / 5) * 5; if (!lit.has(k)) { const tb = Float32Array.from(huTable(26)); for (const id of [29, 35, 36, 37, 38, 39, 43, 44]) tb[id] = 45 + k; lit.set(k, tb); } return lit.get(k); };
  /* Two injections compared: their curves drawn together against time, each one's push along the axis, and
     the aorta as bright as each makes it at this moment. */
  function versus(t, [P, Q], { a0 = 1.5, b0 = 7, note }) {
    px.fillAll('ink');
    const wide = wideNow(), z = wide ? Math.min(96, px.W * 0.22) : 62, zh = z * AO.h / AO.w, g = wide ? [30, 22, px.W - z - 74, 92] : [24, 18, px.W - 40, 84], X = (s) => g[0] + s / 70 * g[2], Y = (hu) => g[1] + g[3] - hu / 420 * g[3];
    px.line(g[0], g[1], g[0], g[1] + g[3], 'mid'); px.line(g[0], g[1] + g[3], g[0] + g[2], g[1] + g[3], 'mid'); px.text('HU', g[0] - 3, g[1] - 2, 'mid', 1, 1, 'right');
    for (const s of [0, 20, 40, 60]) px.text(s ? String(s) : '0 s', X(s), g[1] + g[3] + 17, 'grey', 1, 1, 'center');
    [P, Q].forEach((q, i) => {
      const at = i ? b0 : a0, s = Math.max(0, (t - at) * 14), a = span(t, at - 0.4, at); if (a <= 0) return;
      const T = q.ml / q.rate; px.rect(X(0), g[1] + g[3] + 3 + i * 6, Math.max(0, X(Math.min(T, s)) - X(0)), 4, q.c, 0.9);
      let last = null; for (let v = 0; v <= Math.min(70, s); v += 0.5) { const p = [X(v), Y(aorta(v, q))]; if (last) px.line(last[0], last[1], p[0], p[1], q.c, 1, 0, 1.3); last = p; }
      const pk = peak(q); if (s > pk.t + 4) { px.text(`${Math.round(pk.hu / 10) * 10} HU`, X(pk.t), Y(pk.hu) - 9, q.c, 1, 1, 'center'); px.circle(X(pk.t), Y(pk.hu), 2, q.c, 1, true); }
      const bx = wide ? [px.W - z - 14, 22 + i * (zh + 16), z, zh] : [px.W / 2 + (i ? 6 : -z - 6), g[1] + g[3] + 36, z, zh], hu = s > 70 ? pk.hu : aorta(Math.min(s, pk.t), q);
      drawSlice(px, crop, bx[0], bx[1], z / AO.w, { table: litBy(hu), L: 170, W: 620, sigma: 7, seed: 5, a }); px.frame(bx[0] - 1, bx[1] - 1, bx[2] + 2, bx[3] + 2, q.c, a); px.text(q.lab, bx[0] + z / 2, bx[1] - 7, q.c, a, 1, 'center'); api.keepOut([bx[0] - 1, bx[1] - 8, bx[2] + 2, bx[3] + 10]);
    });
    api.keepOut([g[0] - 8, g[1] - 9, g[2] + 14, g[3] + 34]);
    note?.(t, X, Y, g);
  }
  const SLOW = { ml: 100, rate: 3, c: 'cyan', lab: '3 mL/s' }, FAST = { ml: 100, rate: 5, c: 'orange', lab: '5 mL/s' }, LITTLE = { ml: 60, rate: 4, c: 'cyan', lab: '60 mL' }, MUCH = { ml: 120, rate: 4, c: 'orange', lab: '120 mL' };
  const long = (t, X, Y, g) => { const a = span(t, 13.6, 14.4); if (a <= 0) return; px.line(g[0], Y(200), g[0] + g[2], Y(200), 'grey', a, 2); [LITTLE, MUCH].forEach((q, i) => { const [u, v] = above(200, q), y = Y(200) + 5 + i * 9; px.rect(X(u), y, (X(v) - X(u)) * a, 3, q.c, 0.95); px.text(`${Math.round(v - u)} s`, X(v) + 3, y - 1, q.c, a); }); };

  // ---------------------------------------------------------------- bolus tracking
  // monitoring scans: every 1.5 s of the injection's clock from 8 s; the HU tables kept by time
  const tables = new Map();
  const tableAt = (ts) => { const k = Math.round(ts * 10) / 10; let tb = tables.get(k); if (!tb) { tb = huTable(k); tables.set(k, tb); } return tb; };
  const aortaHU = (ts) => 45 + ENH.aorta(ts);
  const MON = []; for (let ts = 8; ts < 40; ts += 1.5) MON.push(ts);
  const THR = 150, DELAY = 7;
  const TRIG = MON.find((ts) => aortaHU(ts) >= THR);
  const SCAN = TRIG + DELAY;

  // ---------------------------------------------------------------- a test bolus
  const TEST = { ml: 20, rate: 4 }, MAIN = { ml: 100, rate: 4 }, TP = peak(TEST), ADD = 8, GO = Math.round(TP.t + ADD);
  function testBolus(t) {
    px.fillAll('ink');
    const wide = wideNow(), z = wide ? Math.min(96, px.W * 0.22) : 60, zh = z * AO.h / AO.w, g = wide ? [30, 22, px.W - z - 74, 96] : [24, 18, px.W - 40, 88], X = (s) => g[0] + s / 60 * g[2], Y = (hu) => g[1] + g[3] - hu / 340 * g[3];
    const main = t > 11, s = main ? (t - 11.5) * 7 : (t - 1.5) * 4.2, q = main ? MAIN : TEST;
    px.line(g[0], g[1], g[0], g[1] + g[3], 'mid'); px.line(g[0], g[1] + g[3], g[0] + g[2], g[1] + g[3], 'mid'); px.text('HU', g[0] - 3, g[1] - 2, 'mid', 1, 1, 'right');
    for (const v of [0, 20, 40, 60]) px.text(v ? String(v) : '0 s', X(v), g[1] + g[3] + 10, 'grey', 1, 1, 'center');
    if (s > 0) px.rect(X(0), g[1] + g[3] + 2, X(Math.min(q.ml / q.rate, s)) - X(0), 5, 'orange', 0.9);
    // the test: a scan every two seconds, each a point
    const ts = main ? 60 : s, dim = main ? 0.4 : 1; let lit0 = 0;
    for (let v = 8; v <= Math.min(36, ts); v += 2) { const hu = aorta(v, TEST); lit0 = hu; px.circle(X(v), Y(hu), 1.8, 'yellow', dim, true); }
    if (ts > 36) { let last = null; for (let v = 8; v <= 36; v += 0.5) { const p = [X(v), Y(aorta(v, TEST))]; if (last) px.line(last[0], last[1], p[0], p[1], 'yellow', 0.5 * dim); last = p; } px.line(X(TP.t), Y(TP.hu) - 4, X(TP.t), g[1] + g[3], 'yellow', dim, 2); px.text(`PEAK ${Math.round(TP.t)} s`, X(TP.t), Y(TP.hu) - 13, 'yellow', dim, 1, 'center'); }
    if (main) {
      let last = null; for (let v = 0; v <= Math.min(60, s); v += 0.5) { const p = [X(v), Y(aorta(v, MAIN))]; if (last) px.line(last[0], last[1], p[0], p[1], 'orange', 1, 0, 1.3); last = p; }
      const a = span(t, 11.2, 12); px.line(X(TP.t), g[1] + g[3] - 6, X(GO), g[1] + g[3] - 6, 'lime', a); px.text(`+${ADD}`, (X(TP.t) + X(GO)) / 2, g[1] + g[3] - 14, 'lime', a, 1, 'center');
      if (s > GO) { const w = X(GO + 7) - X(GO), k = Math.min(1, (s - GO) / 7); px.rect(X(GO), g[1], w * k, g[3], 'lime', 0.25); px.frame(X(GO), g[1], w, g[3], 'lime'); px.text(`SCAN AT ${GO} s`, X(GO) + w / 2, g[1] - 8, 'lime', 1, 1, 'center'); }
    }
    const hu = main ? (s > GO ? aorta(Math.min(s, GO + 7), MAIN) : aorta(Math.max(0, s), MAIN)) : lit0, bx = wide ? [px.W - z - 14, 34, z, zh] : [px.W / 2 - z / 2, g[1] + g[3] + 32, z, zh];
    drawSlice(px, crop, bx[0], bx[1], z / AO.w, { table: litBy(hu), L: 170, W: 620, sigma: main && s > GO ? 7 : 18, seed: 5 }); px.frame(bx[0] - 1, bx[1] - 1, bx[2] + 2, bx[3] + 2, 'dkgrey'); px.text(main ? '100 mL' : '20 mL', bx[0] + z / 2, bx[1] - 7, main ? 'orange' : 'yellow', 1, 1, 'center');
    api.keepOut([bx[0] - 1, bx[1] - 8, bx[2] + 2, bx[3] + 10]); api.keepOut([g[0] - 8, g[1] - 9, g[2] + 14, g[3] + 28]);
    if (t < 9) api.mark([bx[0] - 2, bx[1] - 2, z + 4, zh + 4], 'yellow', t); else if (t < 11) api.mark([X(TP.t) - 8, Y(TP.hu) - 6, 16, 12], 'yellow', t); else if (s > GO) api.mark([X(GO) - 2, g[1] - 2, X(GO + 7) - X(GO) + 4, g[3] + 4], 'lime', t);
  }

  // ---------------------------------------------------------------- the two side by side
  // each a row of blocks along the same clock (s): [from, to, colour, what]
  const RUNS = [
    ['BOLUS TRACKING', [[0, 25, 'orange', '100 mL'], [25, 35, 'cyan', ''], [27, 34, 'lime', 'SCAN']], [10, 12, 14, 16, 18, 20], 'yellow'],
    ['TEST BOLUS', [[0, 5, 'orange', '20'], [5, 12, 'cyan', ''], [70, 95, 'orange', '100 mL'], [95, 105, 'cyan', ''], [70 + GO, 77 + GO, 'lime', 'SCAN']], [8, 10, 12, 14, 16, 18, 20, 22, 24, 26, 28], 'yellow'],
  ];
  function which(t) {
    px.fillAll('ink');
    const wide = wideNow(), x0 = wide ? 30 : 12, w = px.W - 2 * x0, X = (s) => x0 + s / 110 * w;
    RUNS.forEach(([lab, blocks, shots, c], i) => {
      const at = i ? 7 : 0.8, a = span(t, at - 0.3, at + 0.3), now = (t - at) * (i ? 16 : 7), y = 32 + i * (wide ? 54 : 70); if (a <= 0) return;
      px.text(lab, x0, y - 10, 'white', a); px.line(x0, y + 24, x0 + w, y + 24, 'dkgrey', a);
      for (const [u, v, col, s] of blocks) { const e = Math.min(v, now); if (e <= u) continue; const scan = col === 'lime', yy = scan ? y + 14 : y; px.rect(X(u), yy, X(e) - X(u), 9, col, 0.9 * a); if (s && now > u + 3 && X(v) - X(u) > s.length * 3.4) px.text(s, (X(u) + X(v)) / 2, yy + 2, 'ink', a, 1, 'center'); else if (s && now > v) px.text(s, X(v) + 3, yy + 2, col, a); }
      for (const s of shots) if (now > s) px.rect(X(s), y + 15, 1.4, 7, c, a);
      api.keepOut([x0, y - 12, w, 38]);
    });
    if (t > 1 && t < 6.6) api.mark([X(9), 32 + 12, X(36) - X(9), 13], 'yellow', t); else if (t > 7.4) { const y = 32 + (wide ? 54 : 70); api.mark([X(0) - 2, y - 2, X(30) - X(0) + 4, 28], 'yellow', t); }
  }

  const steps = [
    {
      title: 'The power injector', dur: 12, fadeIn: 0.5, scale: '10 cm',
      enter() { roomBase(); S.setSyringe(0, 1); S.setSyringe(1, 1); lineCurve = S.setLine(lineEnd()); },
      cam: [[0, [290, 120, 300], [24, -10, 40], 38], [12, [225, 90, 235], [26, -6, 40], 36]],
      frame(t) {
        const a = span(t, 2, 9, api.ease.linear), b = span(t, 9.4, 11.4, api.ease.linear);
        S.setSyringe(0, 1 - a); S.setSyringe(1, 1 - 0.4 * b);
        S.sync();
        // the bolus along the line: contrast (amber), then saline (clear) behind it
        if (lineCurve && t > 2 && t < 11.8) for (let i = 0; i < 18; i++) {
          const f = ((t * 0.45 + i / 18) % 1), p = lineCurve.getPoint(f);
          const [x, y, ok] = api.toPx(p);
          const sal = t > 9.4 && f < (t - 9.4) * 0.45;
          if (ok && (t < 9.4 || f < 1)) px.rect(x - 1, y - 1, 2, 2, sal ? 'white' : 'orange', 0.9);
        }
        const ml = Math.round(100 * a), sec = (25 * a + 10 * b).toFixed(1);
        hud(api, [['mL/s', '4.0', 'yellow'], ['mL', String(ml), 'orange'], ['s', sec, 'white']], { w: 56 });
        if (t > 1 && t < 6.5) api.mark(S.injHead, 'orange', t);
        if (t > 6.5) api.mark(S.injHead, 'cyan', t);
      },
      cues: [[2, () => sfx.power()]],
      caption: [
        { from: 1, to: 6.5, text: 'Intravenous <b>iodinated contrast</b> comes from a <b>power injector</b>: a set volume at a set rate, here 100 mL at 4 mL/s into an arm vein.' },
        { from: 6.5, to: 12, text: 'The second syringe holds <b>saline</b>. It goes in before the contrast, and again behind it.' },
      ],
    },
    {
      title: 'Saline before, saline after', dur: 25, ...PIX, frame: saline,
      cues: [[1.6, () => sfx.power()], [5.8, () => sfx.ping(1320)], [8.6, () => sfx.power()]],
      caption: [
        { from: 0.5, to: 8, text: '<b>Saline first</b>, at the full rate. If the vein is going to burst, it does it now, and only salt water goes under the skin. Watch and feel the arm.' },
        { from: 8, to: 17.2, text: 'Then the contrast. When the pump stops, whatever is still in the line and the arm vein <b>stays there</b>...' },
        { from: 17.2, to: 25, text: '...unless <b>saline follows</b>. It pushes the last of it to the heart, so less contrast is needed. It also rinses the vein by the heart, where thick contrast makes streaks.' },
      ],
    },
    {
      title: 'How fast: the rate', dur: 19, ...PIX, frame: (t) => versus(t, [SLOW, FAST], {}),
      caption: [
        { from: 0.6, to: 6.6, text: 'The same 100 mL, slowly: 3 mL a second. The aorta rises gently, and late.' },
        { from: 6.6, to: 12.5, text: 'At 5 mL a second it is <b>brighter, sooner</b>, and over sooner. More iodine goes in each second, so more is in each millilitre of blood.' },
        { from: 12.5, to: 19, text: 'Arteries want a fast rate, 4 to 6 mL/s, and so a good vein and a wide cannula. A liver scan can go slower.' },
      ],
    },
    {
      title: 'How much: the volume', dur: 20, ...PIX, frame: (t) => versus(t, [LITTLE, MUCH], { note: long }),
      caption: [
        { from: 0.6, to: 6.6, text: 'Now the same rate, 4 mL a second, but only 60 mL. The peak comes early and is soon over.' },
        { from: 6.6, to: 13.4, text: 'With 120 mL the pump runs twice as long. The peak is a little higher, but above all it <b>lasts longer</b>.' },
        { from: 13.4, to: 20, text: 'So <b>rate</b> sets how bright, and <b>volume</b> how long. The bolus must outlast the scan. The liver takes up iodine by the total, so there the volume follows the patient\'s weight.' },
      ],
    },
    {
      title: 'Bolus tracking', dur: 16, view: 'pixel', scale: '10 cm',
      cues: [...MON.filter((ts) => ts <= TRIG).map((ts) => [(ts - 6) / 1.6, () => sfx.tick()]), [(TRIG - 6) / 1.6 + 0.05, () => sfx.chime()], [(SCAN - 6) / 1.6, () => sfx.zap()]],
      frame(t) {
        px.fillAll('ink');
        const ts = 6 + 1.6 * Math.min(t, 15.5);                   // the injection's clock (s)
        const done = MON.filter((m) => m <= Math.min(ts, TRIG));
        const scanned = ts >= SCAN;
        const last = scanned ? SCAN : done.length ? done[done.length - 1] : null;
        const s = Math.min(0.62, (px.W - 20) / 2 / A.w), ox = 6, oy = 24;
        if (last != null) drawSlice(px, A, ox, oy, s, { table: tableAt(last), L: 50, W: 400, sigma: scanned ? 8 : 22, seed: 13 });
        else px.rect(ox, oy, A.w * s, A.h * s, 'black');
        // the ROI on the aorta
        const [ax, ay] = aortaPx, R = 5 * s;
        px.circle(ox + ax * s, oy + ay * s, Math.max(3, R + 2), 'yellow');
        // the HU-time plot
        const gx = Math.round(ox + A.w * s + 12), gw = px.W - gx - 6, gy = 20, gh = 120;
        box(api, gx, gy, gw, gh);
        const X = (tt) => gx + 4 + (tt / 40) * (gw - 8), Y = (hu) => gy + gh - 4 - clamp01(hu / 400) * (gh - 8);
        px.line(gx + 4, Y(THR), gx + gw - 4, Y(THR), 'red', 0.9, 2);
        px.text(String(THR), gx + 3, Y(THR) - 7, 'red');
        for (const m of done) { const v = aortaHU(m); px.rect(X(m) - 1, Y(v) - 1, 3, 3, v >= THR ? 'yellow' : 'cyan'); }
        if (ts >= TRIG) { px.rect(X(TRIG), gy + 3, 1, gh - 6, 'yellow', 0.5); }
        if (scanned) { px.rect(X(SCAN), gy + 3, 2, gh - 6, 'lime', 0.9); }
        px.rect(X(Math.min(40, ts)), gy + gh - 4, 1, 3, 'white');
        px.text('s', gx + gw - 3, gy + gh + 2, 'mid', 1, 1, 'right');
        px.text('HU', gx + 3, gy + 3, 'mid');
        const roi = last != null ? Math.round(aortaHU(last)) : 45;
        hud(api, [['ROI', roi + ' HU', roi >= THR ? 'yellow' : 'cyan'], ['s', ts.toFixed(1), 'white']], { x: gx, y: gy + gh + 10, w: gw });
        if (t < 6) api.mark([ox + ax * s - R - 4, oy + ay * s - R - 4, 2 * R + 8, 2 * R + 8], 'yellow', t);
        else api.mark([gx, gy, gw, gh], 'yellow', t);
      },
      caption: [
        { from: 0.8, to: 6, text: '<b>Bolus tracking</b>: a low-dose scan repeated at one level as the contrast travels, a <b>region of interest</b> on the aorta.' },
        { from: 6, to: 10.5, text: 'When the aorta’s value crosses the set <b>threshold</b>, here 150 HU, the scan is triggered...' },
        { from: 10.5, to: 16, text: '...after a short delay for the breath-hold instruction and for the couch to reach the start: the arterial phase.' },
      ],
    },
    {
      title: 'Test bolus', dur: 22, ...PIX, frame: testBolus,
      cues: [[1.5, () => sfx.power()], [9.6, () => sfx.ping(990)], [11.5, () => sfx.power()], [11.5 + GO / 7, () => sfx.zap()]],
      caption: [
        { from: 0.6, to: 6, text: 'Or ask first. A <b>test bolus</b>: only 20 mL, at the same rate, with saline behind it, and one level scanned every two seconds.' },
        { from: 6, to: 11, text: `Its peak tells how long <b>this patient\'s</b> blood takes to get there: here ${Math.round(TP.t)} seconds.` },
        { from: 11, to: 22, text: `Then the full injection. It takes longer to go in, so it peaks later: a few seconds are added, and the scan starts by the clock, at ${GO} s.` },
      ],
    },
    {
      title: 'Track it, or test it', dur: 19, ...PIX, frame: which,
      caption: [
        { from: 0.6, to: 7, text: '<b>Tracking</b>: one injection, and the scan starts itself. Quick, and it suits most exams.' },
        { from: 7, to: 13, text: '<b>Testing</b>: two injections, some more contrast and a few minutes. But the time is known beforehand.' },
        { from: 13, to: 19, text: 'It also shows that the vein holds and the timing works, before the one that counts. Many use it for the coronary arteries.' },
      ],
    },
    {
      title: 'Arterial and portal venous phases', dur: 14, view: 'pixel', scale: '10 cm',
      frame(t) {
        px.fillAll('ink');
        const s = Math.min(0.56, (px.W - 18) / 2 / A.w), w = A.w * s, h = A.h * s, x0 = 6, x1 = px.W - 6 - w, y0 = 8;
        drawSlice(px, A, x0, y0, s, { table: tableAt(28), L: 50, W: 400, sigma: 8, seed: 21 });
        drawSlice(px, A, x1, y0, s, { table: tableAt(70), L: 50, W: 400, sigma: 8, seed: 21, a: span(t, 6.5, 7.5) });
        // the enhancement curves over the first 90 s: aorta, portal vein, liver
        const gx = 10, gy = Math.round(y0 + h + 12), gw = px.W - 20, gh = px.H - gy - 6;
        box(api, gx, gy, gw, gh);
        const X = (tt) => gx + 4 + (tt / 90) * (gw - 8), Y = (hu) => gy + gh - 3 - clamp01(hu / 320) * (gh - 6);
        for (const [f, c] of [[ENH.aorta, 'red'], [ENH.portal, 'violet'], [ENH.liver, 'brown']]) {
          let lx = null, ly = null;
          for (let tt = 0; tt <= 90; tt += 1) { const xx = X(tt), yy = Y(f(tt)); if (lx != null) px.line(lx, ly, xx, yy, c); lx = xx; ly = yy; }
        }
        for (const [tt, c] of [[28, 'yellow'], [70, 'cyan']]) { px.rect(X(tt), gy + 2, 1, gh - 4, c, 0.8); px.text(String(tt), X(tt), gy + 3, c, 1, 1, 'center'); }
        api.keepOut([gx, gy, gw, gh]);
        if (t > 0.8 && t < 7) api.mark([x0 + aortaPx[0] * s - 6, y0 + aortaPx[1] * s - 6, 12, 12], 'yellow', t);
        if (t > 7) api.mark([x1 + liverPx[0] * s - 14, y0 + liverPx[1] * s - 14, 28, 28], 'cyan', t);
      },
      caption: [
        { from: 0.8, to: 7, text: 'At about 25–30 s, the <b>arterial phase</b> (left): the aorta and its branches bright, the kidneys lit, the liver barely enhanced yet.' },
        { from: 7, to: 14, text: 'At about 70 s, the <b>portal venous phase</b> (right): the portal vein and the whole liver enhanced, the arteries fading toward the blood’s mean.' },
      ],
    },
  ];
  return { title: 'Contrast', steps };
}
