/* MRI FILM: the sequence on a timeline. Why the signal dies early (one voxel, its field uneven, each
   proton at its own pace: the sum worked from them); what the 180 degree pulse does (three protons, and three
   runners told to turn back); the coils, which sends and which listens; the three gradient coils in turn, with
   the rows and columns they twist; and the echo sampled into a line of k-space (the brain's own data). */
import { backdrop, arrow, view3, plot, sequence, sinc } from './draw.js';
import { toK, kLog, decay } from './signal.js';
import { SEQ, trapAt, readPhase, blipPhase, ahead } from './seq.js';
import { greyCanvas } from './hires.js';

const PIX = { view: 'pixel' };
// the film's clock: [step time, value] pairs, straight between them
const clock = (K, t) => { if (t <= K[0][0]) return K[0][1]; for (let i = 1; i < K.length; i++) if (t < K[i][0]) { const [a, u] = K[i - 1], [b, v] = K[i]; return u + (v - u) * (t - a) / (b - a); } return K[K.length - 1][1]; };
const mix = (a, b, k) => a.map((v, i) => Math.round(v + (b[i] - v) * k));
// weaker to stronger field: blue, grey, orange
const fieldCol = (v) => `rgb(${v < 0 ? mix([190, 200, 215], [40, 120, 255], -v) : mix([190, 200, 215], [255, 150, 20], v)})`;

export function echoSteps(api, S) {
  const { px, span, sfx } = api;

  // ---------------------------------------------------------------- why the signal dies early
  const n = 5, M = n * n, T2 = 80;
  // each cell's error: a normal spread, dealt so that neighbours are alike (a field bends smoothly)
  const spread = Array.from({ length: M }, (_, i) => { const p = (i + 0.5) / M, s = p < 0.5 ? -1 : 1, q = Math.sqrt(-2 * Math.log(p < 0.5 ? p : 1 - p)); return s * (q - (2.515517 + 0.802853 * q + 0.010328 * q * q) / (1 + 1.432788 * q + 0.189269 * q * q + 0.001308 * q ** 3)); });
  const shape = Array.from({ length: M }, (_, i) => { const x = i % n, y = Math.floor(i / n); return [i, Math.sin(x * 0.9 + 0.4) + 0.9 * Math.cos(y * 0.8 + x * 0.35)]; }).sort((a, b) => a[1] - b[1]);
  const off = new Float32Array(M); shape.forEach(([i], k) => { off[i] = spread[k]; });
  const RATE = 0.047;                                                             // radians a ms for one spread
  const sumAt = (ms) => { let x = 0, y = 0; for (const o of off) { x += Math.cos(o * RATE * ms); y += Math.sin(o * RATE * ms); } return Math.hypot(x, y) / M * decay(T2, ms); };
  function early(t) {
    backdrop(px);
    const W = px.W, H = px.H, wide = W > H, ms = Math.max(0, Math.min(100, (t - 5) * 14)), s = wide ? 21 : 17, gx = wide ? W * 0.12 : (W - n * s) / 2, gy = 20;
    const tint = span(t, 1, 2.5);
    for (let i = 0; i < M; i++) {
      const x = gx + (i % n) * s, y = gy + Math.floor(i / n) * s, c = fieldCol(Math.max(-1, Math.min(1, off[i] / 1.6))), cx = x + s / 2, cy = y + s / 2, a = off[i] * RATE * ms;
      px.rect(x, y, s - 1, s - 1, c, 0.28 * tint); px.circle(cx, cy, s * 0.36, 'dkgrey');
      arrow(px, cx, cy, cx + s * 0.36 * Math.cos(a), cy - s * 0.36 * Math.sin(a), tint > 0.5 ? c : 'white', 1, 2);
    }
    px.text('ONE VOXEL', gx + n * s / 2, gy - 8, 'grey', 1, 1, 'center');
    px.text('WEAKER', gx, gy + n * s + 3, fieldCol(-1), tint); px.text('STRONGER', gx + n * s - 1, gy + n * s + 3, fieldCol(1), tint, 1, 'right');
    api.keepOut([gx - 2, gy - 9, n * s + 4, n * s + 20]);
    const bw = wide ? W * 0.42 : W - 50, box = [wide ? gx + n * s + 48 : 24, wide ? 34 : gy + n * s + 28, bw, wide ? 76 : 50];
    const p = plot(px, box, [{ f: (x) => decay(T2, x), c: 'dkgrey' }, { f: sumAt, c: 'lime' }], { xmax: 100, upto: t < 5 ? 0 : ms, cursor: t > 5 ? ms : null });
    px.text('SIGNAL', box[0], box[1] - 8, 'lime'); px.text(`${Math.round(ms)} ms`, box[0] + box[2], box[1] - 8, 'white', 1, 1, 'right');
    if (ms > 40) { px.text('T2', p.X(38), p.Y(decay(T2, 38)) - 9, 'grey'); px.text('T2*', p.X(22), p.Y(0.24) - 2, 'lime', 1, 1, 'right'); }
    api.keepOut([box[0] - 3, box[1] - 9, box[2] + 6, box[3] + 12]);
    if (t < 5) api.mark([gx - 2, gy - 2, n * s + 3, n * s + 3], 'yellow', t); else api.mark(box, 'lime', t);
  }

  // ---------------------------------------------------------------- the 180
  const A = 1.6, B = 6.6, C = 10.2, D = B - A + C, HALF = B - A;                  // off at A, turned over from B to C, together again at D
  const TRIO = [['FASTER', 0.27, 'orange', 1], ['', 0, 'white', 0.76], ['SLOWER', -0.27, 'blue', 0.52]];
  function runner(x, y, dir, c, u, go) {
    const w = go ? Math.sin(u) * 3 : 1.2;
    px.circle(x + dir * 1.2, y - 9, 1.7, c, 1, true); px.line(x + dir, y - 7, x, y - 3.4, c, 1, 0, 1.4);
    px.line(x, y - 3.4, x + w, y, c, 1, 0, 1.2); px.line(x, y - 3.4, x - w, y, c, 1, 0, 1.2); px.line(x + dir * 0.7, y - 6, x + dir * 3, y - 5 + w * 0.4, c, 1, 0, 1);
  }
  function flip(t) {
    backdrop(px);
    const W = px.W, H = px.H, wide = W > H, s = wide ? 44 : 34, cx = wide ? W * 0.27 : W / 2, cy = wide ? 66 : 54, P = view3(cx, cy, s, 0, 0.62);
    const run = t < B ? Math.max(0, t - A) : t < C ? HALF : HALF + Math.min(HALF, t - C), th = Math.PI * span(t, B + 0.5, C - 0.5), turning = t > B && t < C;
    P.ring(px, [0, 0, 0], 0, 1, 'dkgrey', 1, 2);
    if (turning) { const a = P(-1.35, 0, 0), b = P(1.35, 0, 0); px.line(a[0], a[1], b[0], b[1], 'red', 0.8, 2); px.glow(cx, cy, s * 0.5, 'red', 0.28, 3); px.text('180°', b[0] + 3, b[1] - 3, 'red'); }
    const tips = TRIO.map(([lab, w, c]) => {
      // turned over about the axis they started on: what was ahead by so much is behind by as much
      const f = t < C ? ahead(w, Math.min(run, HALF), HALF) : ahead(w, run, HALF), z = t < C ? Math.sin(f) * Math.cos(th) : Math.sin(f), up = t < C ? Math.sin(f) * Math.sin(th) : 0;
      const q = [Math.cos(f), up, -z]; P.arrow(px, [0, 0, 0], q, c, 1, 4); return [lab, P(1.12 * q[0], 1.12 * q[1], 1.12 * q[2]), c];
    });
    if (run > 1.6 && run < 2 * HALF - 1.6 && !turning) for (const [lab, p, c] of tips) if (lab) px.text(lab, p[0] + 2, p[1] - 2, c);
    api.keepOut([cx - s * 1.4, cy - s, s * 3.1, s * 2]);
    // the runners: the same three, along a track
    const tw = wide ? W * 0.36 : W - 44, tx = wide ? W * 0.53 : 24, ty = wide ? 34 : 112;
    px.line(tx, ty - 8, tx, ty + 46, 'white', 0.9, 0, 1.4); px.text('START', tx, ty - 16, 'grey', 1, 1, 'center');
    TRIO.forEach(([, , c, v], i) => {
      const y = ty + 10 + i * 16, d = run <= HALF ? run / HALF : 2 - run / HALF, back = t > (B + C) / 2, go = !turning && run > 0 && run < 2 * HALF;
      px.line(tx, y + 1, tx + tw, y + 1, 'dkgrey', 1, 2); runner(tx + 3 + v * d * (tw - 8), y, back ? -1 : 1, c, t * 9 * v, go);
    });
    if (turning) px.text('TURN BACK', tx + tw / 2, ty - 16, 'red', 1, 1, 'center');
    if (t > D) px.text('ALL TOGETHER', tx + 24, ty - 16, 'lime');
    api.keepOut([tx - 10, ty - 17, tw + 14, 66]);
    // the clock under both: the two halves alike
    const bx = wide ? W * 0.27 - s : 24, bw = wide ? tx + tw - bx : W - 48, by = wide ? 126 : 184, X = (u) => bx + u / (2 * HALF) * bw;
    px.line(bx, by, bx + bw, by, 'mid'); px.line(bx, by, X(run), by, 'yellow', 1, 0, 1.6);
    for (const [u, lab, c, on] of [[0, '90°', 'yellow', t > A], [HALF, '180°', 'red', t > B], [2 * HALF, 'ECHO', 'lime', t > D]]) { px.line(X(u), by - 3, X(u), by + 3, on ? c : 'mid'); px.text(lab, X(u), by - 11, on ? c : 'mid', 1, 1, 'center'); }
    for (const k of [0, 1]) px.text('HALF OF TE', X(HALF * (k + 0.5)), by + 4, 'grey', k ? span(t, C, C + 0.5) : span(t, A, A + 0.5), 1, 'center');
    api.keepOut([bx - 8, by - 12, bw + 16, 24]);
    if (turning) api.mark([cx - s * 1.1, cy - s * 0.75, s * 2.2, s * 1.5], 'red', t); else if (t > D) api.mark([X(2 * HALF) - 9, by - 13, 18, 18], 'lime', t); else api.mark([cx - s * 1.1, cy - s * 0.75, s * 2.2, s * 1.5], t < B ? 'yellow' : 'lime', t);
  }

  // ---------------------------------------------------------------- the coils on a timeline
  const TE = 90, P0 = 8, TMAX = 122, NOW = [[1.5, 0], [6, 15], [10.5, 47], [14, 60], [17, 84], [23, 112]];
  const fid = (x) => (x < P0 + 3 ? 0 : 0.8 * Math.exp(-(x - P0 - 3) / 7) * Math.cos((x - P0) * 1.25)), back = (x) => 0.85 * Math.exp(-(((x - P0 - TE) / 6.5) ** 2)) * Math.cos((x - P0 - TE) * 1.25);
  const rf = (x) => 0.55 * sinc(x, P0, 1.7) + 0.95 * sinc(x, P0 + TE / 2, 1.7);
  function coils(t) {
    const W = px.W, H = px.H, wide = W > H, d = wide ? 78 : 54, cx = wide ? 68 : W / 2, cy = wide ? 74 : 55, b = [cx - d / 2, cy - d / 2, d, d], x = clock(NOW, t);
    backdrop(px, [[b[0] + 1, b[1] + 1, d - 2, d - 2]]);
    S.H.panel('coilhead', b, (g, w, h) => { g.fillStyle = px.col('ink'); g.fillRect(0, 0, w, h); g.save(); g.beginPath(); g.arc(w / 2, h / 2, w * 0.47, 0, 7); g.clip(); g.imageSmoothingQuality = 'high'; g.drawImage(S.P.tile('planes', 'ax'), 28, 28, 200, 200, 0, 0, w, h); g.restore(); });
    const send = Math.abs(x - P0) < 5 ? 1 : Math.abs(x - P0 - TE / 2) < 5 ? 2 : 0, hear = x > P0 + TE - 11 && x < P0 + TE + 11, r1 = d * 0.52, r2 = d * 0.68;
    // the body coil outside, the head coil close in: rungs of a cage, seen end on
    const cage = (r, m, c, a, z) => { px.circle(cx, cy, r, c, a * 0.5); for (let k = 0; k < m; k++) { const u = (k + 0.5) / m * 2 * Math.PI; px.circle(cx + r * Math.cos(u), cy + r * Math.sin(u), z, c, a, true); } };
    cage(r2, 16, send === 1 ? 'yellow' : send ? 'red' : 'mid', send ? 1 : 0.7, send ? 2 : 1.5); cage(r1, 12, hear ? 'lime' : 'mid', hear ? 1 : 0.7, hear ? 1.7 : 1.1);
    if (send) for (let k = 0; k < 3; k++) { const f = (t * 1.1 + k / 3) % 1; px.circle(cx, cy, r2 * (1 - f * 0.75), send === 1 ? 'yellow' : 'red', 0.7 * (1 - f)); }
    if (hear) for (let k = 0; k < 3; k++) { const f = (t * 1.1 + k / 3) % 1; px.circle(cx, cy, 4 + f * (r1 - 4), 'lime', 0.75 * (1 - f * 0.5)); }
    px.text('BODY COIL', cx, cy - r2 - 9, send ? (send === 1 ? 'yellow' : 'red') : 'grey', 1, 1, 'center');
    px.text(send ? `SENDS ${send === 1 ? 90 : 180}°` : hear ? 'HEAD COIL LISTENS' : 'BOTH WAIT', cx, cy + r2 + 5, send === 1 ? 'yellow' : send ? 'red' : hear ? 'lime' : 'mid', 1, 1, 'center');
    api.keepOut([cx - r2 - 3, cy - r2 - 10, 2 * r2 + 6, 2 * r2 + 22]);
    // the same on a timeline
    const ox = wide ? cx + r2 + 58 : 46, box = [ox, wide ? 30 : cy + r2 + 30, W - ox - 14, wide ? 84 : 58], X = (v) => box[0] + v / TMAX * box[2];
    const wx = [X(P0 + TE - 10), X(P0 + TE + 10)];
    px.rect(wx[0], box[1] + box[3] / 2, wx[1] - wx[0], box[3] / 2, 'lime', 0.12 + (hear ? 0.1 : 0));
    sequence(px, box, [{ label: 'BODY COIL', f: rf, c: 'yellow' }, { label: 'HEAD COIL', f: (v) => (v < P0 + TE / 2 ? fid(v) : back(v)), c: 'lime' }], { T: TMAX, upto: x, cursor: x });
    for (const [v, lab, c, at] of [[P0, '90°', 'yellow', P0 - 3], [P0 + TE / 2, '180°', 'red', P0 + TE / 2 - 3]]) if (x > at) px.text(lab, X(v), box[1] - 8, c, 1, 1, 'center');
    if (x > P0 + TE) px.text('RECORDED', (wx[0] + wx[1]) / 2, box[1] + box[3] / 2 - 7, 'lime', 1, 1, 'center');
    const ty = box[1] + box[3] + 4; for (const [v, m] of [[P0, 0], [P0 + TE / 2, 45], [P0 + TE, 90]]) { px.line(X(v), ty - 3, X(v), ty, 'mid'); px.text(m === 90 ? '90 ms' : String(m), X(v), ty + 2, 'grey', 1, 1, 'center'); }
    if (t > 23) { const y = ty + 13, a = span(t, 23, 24); px.line(X(P0), y, X(P0 + TE), y, 'white', a); px.text('TE', X(P0 + TE / 2), y + 3, 'white', a, 1, 'center'); }
    api.keepOut([box[0] - 40, box[1] - 9, box[2] + 44, box[3] + 32]);
    if (send) api.mark([X(send === 1 ? P0 : P0 + TE / 2) - 9, box[1] - 10, 18, box[3] / 2 + 8], send === 1 ? 'yellow' : 'red', t); else if (x < P0 + TE / 2) api.mark([X(P0) + 5, box[1] + box[3] / 2, 40, box[3] / 2], 'lime', t); else if (hear || t >= 23) api.mark([wx[0], box[1] + box[3] / 2, wx[1] - wx[0], box[3] / 2], 'lime', t);
  }

  return [
    {
      title: 'Why the signal dies early', dur: 17, ...PIX, scale: '1 mm', minW: 150, frame: early,
      caption: [
        { from: 0.5, to: 5, text: 'Look inside one voxel. The field is never perfectly even across it: here a touch weaker, there a touch <b>stronger</b>.' },
        { from: 5, to: 11, text: 'So each proton turns at a slightly different pace. They drift apart and cancel out: the signal is gone far sooner than T2 alone would take. That early fading is <b>T2*</b>.' },
        { from: 11, to: 17, text: 'But nothing is lost for good. Each one keeps its <b>own steady pace</b>, so the drift can be undone.' },
      ],
    },
    {
      title: 'What the 180° pulse does', dur: 20, ...PIX, scale: null, minW: 150, frame: flip,
      cues: [[A, () => sfx.blip(660)], [B + 0.5, () => sfx.blip(990)], [D, () => sfx.ping(1320)]],
      caption: [
        { from: 0.4, to: B, text: 'Three protons, and three runners. The faster one pulls <b>ahead</b>; the slower one falls behind.' },
        { from: B, to: C, text: 'The <b>180° pulse</b> turns them over like a pancake. The one that was ahead is now behind by just as much.' },
        { from: C, to: D, text: 'None has changed pace, so the fast one catches up. The runners were told to turn round: the fastest has the farthest to come back.' },
        { from: D, to: 20, text: 'They all arrive <b>together</b>, as long after the 180° as it came after the 90°. That is the echo, and why the 180° is sent.' },
      ],
    },
    {
    title: 'The coils on a timeline', dur: 29, ...PIX, scale: null, minW: 170, frame: coils,
    cues: [[3.6, () => sfx.tone(700, 700, 0.5, 'sine', 0.12)], [11.6, () => sfx.tone(700, 700, 0.7, 'sine', 0.16)], [18.5, () => sfx.tone(440, 440, 2, 'sine', 0.05)]],
    caption: [
      { from: 0.5, to: 6, text: 'Who does what, and when. The <b>body coil</b>, built into the bore, sends the 90° pulse. The head coil is switched off, or the pulse would swamp it.' },
      { from: 6, to: 10.5, text: 'The signal starts at once, but it is dying already, and it still has to be told apart from place to place. The scanner lets it go.' },
      { from: 10.5, to: 15, text: 'Half of TE later the body coil sends the <b>180°</b>, and falls silent.' },
      { from: 15, to: 23, text: 'Now the <b>head coil</b> listens. The echo swells and fades around TE, and only this window is recorded.' },
      { from: 23, to: 29, text: 'So the 180° buys time: to locate the signal, and to choose how long to wait. That wait is <b>TE</b>.' },
    ],
    },
  ];
}

export function encodeSteps(api, S) {
  const { px, span, sfx } = api, H8 = S.H, T2 = S.T2, N = 256;

  // ---------------------------------------------------------------- the gradients in turn
  const Q = [[1.5, 0.02], [7, 0.165], [8, 0.18], [14, 0.31], [15, 0.36], [19, 0.48], [20.5, 0.6], [27.5, 0.88], [28.5, 1]], T1 = 28.5, LOOP = 1.5, G = [0.62, 0.38, 0.14, -0.1, -0.34, -0.58];
  function gradients(t) {
    const W = px.W, H = px.H, wide = W > H, first = t < T1, k = first ? 0 : Math.min(G.length - 1, 1 + Math.floor((t - T1) / LOOP)), done = t >= T1 + LOOP * (G.length - 1);
    const x = first ? clock(Q, t) : done ? 1 : ((t - T1) % LOOP) / LOOP, g = G[k];
    const z = wide ? 60 : Math.min(48, (W - 30) / 3), gap = wide ? 34 : 7, x0 = (W - 3 * z - 2 * gap) / 2, y0 = 22, B = [0, 1, 2].map((i) => [x0 + i * (z + gap), y0, z, z]);
    backdrop(px, B);
    const now = { z: SEQ.slice.reduce((s, q) => s + trapAt(q, x), 0) / 0.7, y: trapAt([...SEQ.phase, g], x) / 0.62, x: SEQ.read.reduce((s, q) => s + trapAt(q, x), 0) / 0.6 };
    const cut = first ? span(t, 3.5, 5.5) : 1, pic = 0.25 + 0.75 * cut;
    H8.image('gz', S.P.tile('planes', 'sag'), B[0]); H8.image('gy', S.P.tile('planes', 'ax'), B[1], { a: pic }); H8.image('gx', S.P.tile('planes', 'ax'), B[2], { a: pic });
    // the field each coil adds: weaker to stronger along its own direction, as strong as its current
    const slope = (b, v, vert) => { if (Math.abs(v) < 0.02) return; const m = 12; for (let i = 0; i < m; i++) { const f = ((i + 0.5) / m * 2 - 1) * v * (vert ? -1 : 1), c = fieldCol(f), a = 0.5 * Math.min(1, Math.abs(v)); if (vert) px.rect(b[0], b[1] + i * b[3] / m, b[2], b[3] / m + 0.3, c, a); else px.rect(b[0] + i * b[2] / m, b[1], b[2] / m + 0.3, b[3], c, a); } };
    slope(B[0], now.z, true); slope(B[1], now.y, true); slope(B[2], now.x, false);
    // the slice (the plane the other two show), and the rows and columns as they are twisted
    if (cut > 0) { const y = B[0][1] + z * (0.5 - (20 - 4) / 256); px.rect(B[0][0], y - 1, z, 2, 'yellow', cut); }
    const dial = (cx, cy, a, c) => { px.circle(cx, cy, 3.4, 'ink', 0.8, true); px.circle(cx, cy, 3.4, 'dkgrey'); arrow(px, cx, cy, cx + 3.4 * Math.cos(a), cy - 3.4 * Math.sin(a), c, 1, 1.5); };
    if (cut > 0.5) for (let i = 0; i < 5; i++) { const u = (i - 2) / 2; dial(B[1][0] + z + 5, B[1][1] + z * (i + 0.5) / 5, Math.PI / 2 - blipPhase(u, x, g) * 42, 'cyan'); dial(B[2][0] + z * (i + 0.5) / 5, B[2][1] + z + 5, Math.PI / 2 + readPhase(u, x) * 62, 'red'); }
    for (const [i, lab, c, on] of [[0, 'SLICE  Z', 'yellow', now.z], [1, 'PHASE  Y', 'cyan', now.y], [2, 'FREQUENCY  X', 'red', now.x]]) px.text(lab, B[i][0] + z / 2, y0 - 8, Math.abs(on) > 0.05 ? c : 'mid', 1, 1, 'center');
    api.keepOut([x0 - 2, y0 - 10, 3 * z + 2 * gap + 12, z + 22]);
    // the timeline: the phase gradient's other strengths behind this one's
    const box = [wide ? 80 : 44, y0 + z + 16, wide ? W - 110 : W - 54, wide ? 62 : 96], rh = box[3] / 5, X = (v) => box[0] + v * box[2];
    for (let j = 0; j < k; j++) { let last = null; for (let i = 0; i <= 40; i++) { const v = SEQ.phase[0] - 0.01 + i / 40 * 0.12, q = [X(v), box[1] + 2.5 * rh - trapAt([...SEQ.phase, G[j]], v) * 1.45 * (rh / 2 - 1.5)]; if (last) px.line(last[0], last[1], q[0], q[1], 'cyan', 0.35); last = q; } }
    sequence(px, box, [
      { label: 'RF', f: (v) => 0.55 * sinc(v, SEQ.rf90, 0.018) + 0.95 * sinc(v, SEQ.rf180, 0.018), c: 'orange' },
      { label: 'SLICE', f: (v) => SEQ.slice.reduce((s, q) => s + trapAt(q, v), 0) * 1.2, c: 'yellow' },
      { label: 'PHASE ENCODING', f: (v) => trapAt([...SEQ.phase, g], v) * 1.45, c: 'cyan' },
      { label: 'FREQUENCY ENCODING', f: (v) => SEQ.read.reduce((s, q) => s + trapAt(q, v), 0) * 1.4, c: 'red' },
      { label: 'ECHO', f: (v) => Math.exp(-(((v - SEQ.echo) / 0.045) ** 2)) * Math.cos((v - SEQ.echo) * 190), c: 'lime' },
    ], { T: 1, upto: x, cursor: x, ghost: first ? 0 : 0.3 });
    px.text(`TR ${k + 1}`, box[0] + box[2], box[1] - 6, 'white', 1, 1, 'right');
    api.keepOut([box[0] - (wide ? 74 : 38), box[1] - 7, box[2] + (wide ? 76 : 40), box[3] + 8]);
    const mk = first ? (x < 0.17 ? [B[0], 'yellow'] : x < 0.33 ? [B[1], 'cyan'] : x < 0.5 ? [B[0], 'yellow'] : [B[2], 'red']) : [[X(SEQ.phase[0]) - 4, box[1] + 2 * rh, 0.1 * box[2] + 8, rh], 'cyan'];
    api.mark(mk[0], mk[1], t);
  }

  // ---------------------------------------------------------------- the echo recorded
  /* The brain's own k-space, its middle 64 x 64: a row of it is what the coil gives for one twist. */
  const n = 64, K = S.K || (S.K = toK(T2, N)), L = kLog(K), o = (N - n) / 2, re = new Float32Array(n * n), lg = new Float32Array(n * n), FIRST = 27;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { re[y * n + x] = K.re[(y + o) * N + x + o]; lg[y * n + x] = L[(y + o) * N + x + o]; }
  const top = (y) => { let m = 0; for (let x = 0; x < n; x++) m = Math.max(m, Math.abs(re[y * n + x])); return m; };
  const mine = top(FIRST), rowOf = (y, u) => { const i = Math.max(0, Math.min(n - 1.001, u)), a = Math.floor(i), f = i - a, m = Math.max(top(y), mine * 0.4); return (re[y * n + a] * (1 - f) + re[y * n + a + 1] * f) / m; };
  const kcv = { cv: null, y: -1 };
  function record(t) {
    const W = px.W, H = px.H, wide = W > H, z = wide ? 104 : 70, kb = wide ? [W - z - 34, 24, z, z] : [(W - z) / 2, 116, z, z];
    // the line being recorded, and how much of it: the first slowly, then on to the end
    const later = Math.max(0, t - 14.5), line = t < 14.5 ? FIRST : Math.min(n - 1, FIRST + 1 + Math.floor(later / 0.3)), u = t < 14.5 ? clock([[2.5, 0], [9.5, n]], t) : t > 14.5 + 0.3 * (n - 1 - FIRST) ? n : (later % 0.3) / 0.3 * n;
    const inK = t < 13 ? line : u >= n ? line + 1 : line;
    if (inK !== kcv.y) { kcv.y = inK; const v = new Float32Array(n * n); v.set(lg.subarray(0, inK * n)); kcv.cv = greyCanvas(v, n, n, { cv: kcv.cv }); }
    backdrop(px, [kb]);
    H8.image('krec', kcv.cv, kb, { smooth: false });
    px.text('K-SPACE', kb[0] + z / 2, kb[1] - 8, 'yellow', 1, 1, 'center'); px.text(`LINE ${line + 1} / ${n}`, kb[0] + z / 2, kb[1] + z + 3, 'grey', 1, 1, 'center');
    api.keepOut([kb[0], kb[1] - 9, z, z + 19]);
    const box = wide ? [26, 34, kb[0] - 62, 54] : [16, 28, W - 32, 44], X = (i) => box[0] + i / n * box[2], Y = (v) => box[1] + box[3] / 2 - v * (box[3] / 2 - 2);
    px.text('HEAD COIL', box[0], box[1] - 14, 'lime'); px.text('ECHO', box[0] + box[2], box[1] - 14, 'lime', 1, 1, 'right');
    px.rect(X(0), box[1] - 6, box[2] * u / n, 3, 'red', 0.8); if (wide) px.text('FREQUENCY ENCODING ON', box[0] + box[2] / 2, box[1] - 14, 'red', u > 0 && u < n ? 1 : 0.4, 1, 'center');
    px.line(box[0], Y(0), box[0] + box[2], Y(0), 'dkgrey', 1, 2);
    // the line before stays, faint, ahead of the one being written over it
    if (line > FIRST) { let was = null; for (let i = Math.floor(box[2] * u / n); i <= box[2]; i++) { const q = [box[0] + i, Y(rowOf(line - 1, i / box[2] * n))]; if (was) px.line(was[0], was[1], q[0], q[1], 'lime', 0.3); was = q; } }
    let last = null; for (let i = 0; i <= box[2] * u / n; i++) { const q = [box[0] + i, Y(rowOf(line, i / box[2] * n))]; if (last) px.line(last[0], last[1], q[0], q[1], 'lime'); last = q; }
    const m = Math.min(n, Math.floor(u)), cw = box[2] / n, sy = box[1] + box[3] + 14;
    for (let i = 0; i < m; i++) px.circle(X(i), Y(rowOf(line, i)), 0.9, 'white', 0.9, true);
    // each sample a number, each number a cell of the line
    px.frame(box[0] - 1, sy - 1, box[2] + 2, 9, 'mid');
    if (line > FIRST) for (let i = m; i < n; i++) { const v = Math.round(255 * lg[(line - 1) * n + i]); px.rect(X(i), sy, cw + 0.2, 7, `rgb(${v},${v},${v})`, 0.45); }
    for (let i = 0; i < m; i++) { const v = Math.round(255 * lg[line * n + i]); px.rect(X(i), sy, cw + 0.2, 7, `rgb(${v},${v},${v})`); }
    if (m > 0 && m < n && t < 14.5) { px.line(X(m - 1), Y(rowOf(line, m - 1)), X(m - 1), sy, 'yellow', 0.7, 1.5); px.text(String(Math.round(rowOf(line, m - 1) * 2047)), Math.min(X(m - 1), box[0] + box[2] - 12), sy + 11, 'yellow', 1, 1, 'center'); }
    api.keepOut([box[0] - 3, box[1] - 15, box[2] + 6, box[3] + 50]);
    // and the line goes to its place in k-space
    const ly = kb[1] + (line + 0.5) / n * z;
    if (t > 10 && t < 13) { const f = span(t, 10.3, 12.6), e = (a, b) => a + (b - a) * f, x = e(box[0], kb[0]), y = e(sy, ly - z / n / 2), w = e(box[2], z), h = e(7, z / n); for (let i = 0; i < n; i++) { const v = Math.round(255 * lg[line * n + i]); px.rect(x + i / n * w, y, w / n + 0.2, h, `rgb(${v},${v},${v})`); } px.frame(x - 1, y - 1, w + 2, h + 2, 'yellow'); }
    if (t > 12.6) px.line(kb[0], ly, kb[0] + z, ly, 'yellow', 0.7);
    if (t < 9.8) api.mark([box[0] - 2, box[1] - 2, box[2] + 4, box[3] + 4], 'lime', t); else api.mark(kb, 'yellow', t);
  }

  return [
    {
      title: 'The gradients in turn', dur: 38, ...PIX, scale: null, minW: 170, frame: gradients,
      cues: [[2.2, () => sfx.thud()], [8.6, () => sfx.thud()], [15.4, () => sfx.thud()], [21, () => sfx.thud()], ...G.slice(1).map((_, i) => [T1 + i * LOOP + 0.3, () => sfx.thud()])],
      caption: [
        { from: 0.5, to: 7.5, text: 'The three gradient coils on the same timeline. <b>Z</b> is on while the 90° pulse is sent, so only one slice is tipped.' },
        { from: 7.5, to: 14.5, text: 'Then a brief push of <b>Y</b>. The rows turn at different speeds while it lasts, and are left <b>twisted</b>. X gets half a push too, to be undone later.' },
        { from: 14.5, to: 20, text: 'The 180° pulse, with Z on again: the same slice is turned over.' },
        { from: 20, to: 28.5, text: 'The echo, with <b>X</b> on: each column turns at its <b>own frequency</b> while the head coil records. They come into step at its middle, the echo\'s peak.' },
        { from: 28.5, to: 38, text: 'One TR later, all of it again, with one change: <b>a different push of Y</b>. Slice, row, column: each has had its own coil and its own moment.' },
      ],
    },
    {
      title: 'Recording the echo', dur: 27, ...PIX, scale: null, minW: 160, frame: record,
      cues: [[2.5, () => sfx.tone(440, 440, 7, 'sine', 0.05)], [12.6, () => sfx.click()]],
      caption: [
        { from: 0.5, to: 5.5, text: 'The echo is a tiny voltage in the head coil. While X is on it is measured again and again: 64 times here, 256 or more in a real scan.' },
        { from: 5.5, to: 10, text: 'Each measurement, a <b>sample</b>, is stored as a number.' },
        { from: 10, to: 14.5, text: 'One echo gives one row of numbers: <b>one line of k-space</b>. How hard Y pushed says which line.' },
        { from: 14.5, to: 27, text: 'Next TR, next push, next line, until the table is full. These numbers are all the scanner ever records.' },
      ],
    },
  ];
}
