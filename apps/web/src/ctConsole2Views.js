/* The images on the Cannon console: the scanograms with the plan drawn on them, the monitored slice
   with its ROIs, and the reconstructed images; paging, windows, zoom, measuring. Every canvas on the
   screen says what it shows (data-c) and is painted from here; positions are in mm throughout. */
import { paintData, flipMu } from './ctConsoleShared.js';

const YEL = '#ffe14a', CYAN = '#2fd3f0', RED = '#ff7b62';
const clamp = (v, a, z) => Math.max(a, Math.min(z, v)), one = (v) => (Math.abs(v) < 0.05 ? 0 : v).toFixed(1);

export function makeViews(A) {
  const { st, b, C } = A, V = { sel: 'slice', auto: true, scano: null, tool: null, marks: [], win: {} };
  const DEF = { lat: [650, 50], ap: [650, 50], slice: [400, 40], sv: [400, 40] };
  let pick = null, k = 0;                                   // the reconstruction on view, and its image
  const vs = {}, view = (c) => (vs[c] ||= { ww: DEF[c][0], wl: DEF[c][1], zoom: 1, px: 0, py: 0 });
  V.reset = () => { for (const c in vs) delete vs[c]; pick = null; k = 0; V.marks = []; V.tool = null; V.auto = true; V.sel = 'slice'; };
  const kind = (c) => (c === 'last' ? (lastScano() || 'ap') : c);
  const lastScano = () => { const L = A.els().filter(C.isScano), r = st.run; const e = r && !r.elOf && C.isScano(r.el) ? (/^AP/.test(b.$('ctHint')?.textContent || '') ? L.find((q) => q.plane === 0) : L.find((q) => q.plane === 90)) || r.el : L.filter((q) => q.done).at(-1); return e && (e.plane % 180 ? 'lat' : 'ap'); };

  /* ---------------------------------------------------------------- what there is to look at */
  const exams = () => [...(st.exam ? [st.exam] : []), ...st.exams.filter((x) => x !== st.exam)];
  V.items = (x = st.exam || st.last) => (x?.scans || []).flatMap((id) => { const e = b.scanOf(id); return e ? e.recons.map((r) => ({ x, e, r, key: `${id}/${r.id}` })) : []; });
  const jobOf = (i) => st.queue.find((j) => j.scan === i.e.id && j.recon === i.r), have = (i) => { const n = b.reconSpan(i.e, i.r).count, j = jobOf(i); return j ? Math.floor(j.done) : i.r.computed === false && !i.r.lazy ? n : n; };
  V.item = () => pick; V.index = () => k; V.count = () => (pick ? have(pick) : 0);
  V.show = (key, at = 0) => { for (const x of exams()) { const i = V.items(x).find((q) => q.key === key); if (i) { pick = i; k = at; const v = view('slice'); v.ww = i.r.ww; v.wl = i.r.wl; v.zoom = 1; v.px = v.py = 0; V.auto = false; V.marks = V.marks.filter((m) => m.c !== 'slice'); V.paint(); return true; } } return false; };
  V.page = (d) => { if (!pick) return; k = d === 'first' ? 0 : d === 'last' ? have(pick) - 1 : clamp(k + d, 0, Math.max(0, have(pick) - 1)); V.auto = false; V.paint(); };
  V.follow = () => { V.auto = true; };                      // a new scan: show its images as they come
  V.newest = (j, done) => { if (!V.auto) return; const e = b.scanOf(j.scan); if (!e || (j.recon !== e.recons[0] && !j.retro)) return; if (pick?.key !== `${e.id}/${j.recon.id}`) { V.show(`${e.id}/${j.recon.id}`); V.auto = true; } k = Math.max(0, Math.floor(j.done) - 1); if (done) k = j.total - 1; };
  const scanning = () => !!(st.run?.elOf && st.run.t0 && st.main.live);

  /* ---------------------------------------------------------------- painting */
  const off = document.createElement('canvas'); let offKey = '';
  function frame(cv) { const W = cv.clientWidth, H = cv.clientHeight, s = clamp((A.k || 1) * devicePixelRatio, 0.75, 2), w = Math.round(W * s), h = Math.round(H * s); if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; } const g = cv.getContext('2d'); g.setTransform(s, 0, 0, s, 0, 0); g.fillStyle = '#000'; g.fillRect(0, 0, W, H); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'; g.font = '14px Arial'; g.textBaseline = 'alphabetic'; return { g, W, H }; }
  const text = (g, L, x, y, right, col = '#f2f3fa') => { g.textAlign = right ? 'right' : 'left'; L.forEach((t, i) => { const [s, c] = Array.isArray(t) ? t : [t, col]; g.fillStyle = '#000'; g.fillText(s, x + 1, y + i * 17.5 + 1); g.fillStyle = c; g.fillText(s, x, y + i * 17.5); }); g.textAlign = 'left'; };
  // what stands at the top: the study on the left, the name and the technique on the right, a line down if the two would meet
  const top = (g, l, r, W) => { const w = (t) => g.measureText(Array.isArray(t) ? t[0] : t || '').width; text(g, l, 6, 18); text(g, r, W - 8, w(l[0]) + w(r[0]) > W - 26 ? 35.5 : 18, true); };
  const head = (x, acc) => `${x?.pt.id || ''} ${A.caseOf(x, acc).toUpperCase()}`.trim().slice(0, 34);
  // as far as the couch can carry the patient either way: a scan can be planned anywhere in it, scouted or not
  V.limits = () => { const [a, z] = b.reach(); return { lo: C.mm(z), hi: C.mm(a) }; };
  /* What the two planning views reach from and to: the scanogram with some room round it, and as far as
     any scan is planned past it. It stays as it is while a scan is being dragged. */
  let held = null;
  function span() {
    const s = V.scano || { hi: 0, lo: -100 }; if (st.view === 'gantry') return s; if (drag?.plan && held) return held;
    const m = Math.max(25, (s.hi - s.lo) * 0.06), P = A.els().filter((e) => !C.isScano(e) && !e.done && (C.isMain(e) || e.mode === 'S&V')).flatMap((e) => [e.s, e.e]);
    return (held = { hi: Math.max(s.hi + m, ...P.map((p) => p + 20)), lo: Math.min(s.lo - m, ...P.map((p) => p - 20)) });
  }
  // the scanogram's place on its canvas: along the couch, and across it. In planning the largest Calib-FOV always fits in
  function placeOf(c, W, H) {
    const s = V.scano || { hi: 0, lo: -100 }, q = span(), room = q === s ? 0 : 10, sf = b.scoutFov(), v = view(c), L = s.hi - s.lo, lat = c === 'lat', L1 = q.hi - q.lo, S1 = q === s ? sf : Math.max(sf, C.DFOV.max) + 2 * room, k0 = Math.min(W / (lat ? L1 : S1), H / (lat ? S1 : L1)) * v.zoom, ox = W / 2 + v.px, oy = H / 2 + v.py, mid = (q.hi + q.lo) / 2;
    return { k: k0, lat, sf, L, s, x: lat ? (p) => ox + (mid - p) * k0 : (q) => ox + q * k0, y: lat ? (q) => oy - q * k0 : (p) => oy + (mid - p) * k0, pos: (px, py) => mid - (lat ? px - ox : py - oy) / k0, across: (px, py) => (lat ? (oy - py) / k0 : (px - ox) / k0) };
  }
  // a point (along, across) in either view
  const pt = (T, p, q) => (T.lat ? [T.x(p), T.y(q)] : [T.x(q), T.y(p)]);
  function scano(cv, c, plan) {
    const { g, W, H } = frame(cv), T = placeOf(c, W, H), src = document.getElementById(c === 'lat' ? 'scoutLAT' : 'scoutAP'), e = A.els().find((q) => C.isScano(q) && (q.plane % 180 ? 'lat' : 'ap') === c), x = st.exam || st.last;
    const taken = e && (e.done || st.run?.idx.some((i) => st.exam.els[i] === e)); if (V.scano && src?.width && taken) { const [x0, y0] = pt(T, T.s.hi, T.lat ? T.sf / 2 : -T.sf / 2); g.drawImage(src, x0, y0, (T.lat ? T.L : T.sf) * T.k, (T.lat ? T.sf : T.L) * T.k); }
    if (!taken) return; if (plan) plan(g, T, W, H); const v = view(c);
    top(g, [head(x, x && A.accOf(e, x)), ...(x && plan !== drawPlan ? [A.accOf(e, x)] : [])], [x?.name, ...(plan === drawPlan ? [] : [`${e.kv}kV/ ${e.ma}mA`, `${C.scanTime(e).toFixed(1)}s/2.0mm/1.0x2`])], W);
    text(g, [`WL= ${Math.round(v.wl)}`, `WW= ${Math.round(v.ww)}`], 6, H - 26); text(g, [T.lat ? 'H' : 'R'], 6, H / 2 + 5); g.textAlign = 'center'; g.fillStyle = '#f2f3fa'; g.fillText(T.lat ? 'P' : 'F', W / 2, H - 8); g.textAlign = 'left'; marks(g, c, (m) => pt(T, m[0], m[1]), 1);
  }
  const boxOf = (e) => { const f = (e.dfov ?? C.cfovMM(e.cfov)) / 2; return { s: e.s, e: e.e, a: e.cx - f, b: e.cx + f, la: e.cy - f, lb: e.cy + f, lean: Math.tan((e.tilt || 0) * Math.PI / 180) }; };
  // the four corners in one view; on the lateral a tilted scan leans
  function corners(e, T) { const q = boxOf(e), lo = T.lat ? q.la : q.a, hi = T.lat ? q.lb : q.b, mid = (q.la + q.lb) / 2, sh = (c) => (T.lat ? -(c - mid) * q.lean : 0); return [[q.s, lo], [q.s, hi], [q.e, hi], [q.e, lo]].map(([p, c]) => pt(T, p + sh(c), c)); }
  const poly = (g, L, close = true) => { g.beginPath(); L.forEach((p, i) => (i ? g.lineTo(...p) : g.moveTo(...p))); if (close) g.closePath(); g.stroke(); };
  const gem = (g, [x, y], r, fill) => { g.beginPath(); g.moveTo(x, y - r); g.lineTo(x + r, y); g.lineTo(x, y + r); g.lineTo(x - r, y); g.closePath(); if (fill) g.fill(); else { g.save(); g.fillStyle = '#000'; g.fill(); g.restore(); g.stroke(); } };
  function drawPlan(g, T, W, H) {
    // the green lines: the Calib-FOV, which is as wide as a D-FOV can be before the next one up is needed
    const cur = A.cur(), F = C.cfovMM((cur && C.isMain(cur) ? cur : A.els().find((e) => C.isMain(e) && !e.done))?.cfov || 'L') / 2; g.setLineDash([3, 5]); g.lineWidth = 1.5; g.strokeStyle = '#5cc486'; for (const q of [-F, F]) { const [p0, p1] = T.lat ? [[0, T.y(q)], [W, T.y(q)]] : [[T.x(q), 0], [T.x(q), H]]; poly(g, [p0, p1], false); } g.setLineDash([]);
    if (st.grid) { g.strokeStyle = '#ffffff2e'; for (let p = Math.ceil(T.s.lo / 50) * 50; p <= T.s.hi; p += 50) poly(g, [pt(T, p, -T.sf / 2), pt(T, p, T.sf / 2)], false); for (let q = -250; q <= 250; q += 50) poly(g, [pt(T, T.s.lo, q), pt(T, T.s.hi, q)], false); }
    const no = new Map(A.rows().map(({ e }, n) => [e, n + 1]));
    if (st.scannedPos) for (const e of st.exam?.els || []) if (e.done && !C.isScano(e)) { g.fillStyle = '#2fd3f033'; if (C.isMain(e)) { g.beginPath(); corners(e, T).forEach((p, i) => (i ? g.lineTo(...p) : g.moveTo(...p))); g.fill(); } else { g.strokeStyle = '#2fd3f0'; g.setLineDash([5, 4]); poly(g, [pt(T, e.s, -F), pt(T, e.s, F)], false); g.setLineDash([]); } }
    for (const { e } of A.rows()) { if (e === cur || e.done || C.isScano(e) || (e.mode === 'SureStart' && !e.known)) continue; ref(g, T, e, no.get(e)); }
    if (!cur || C.isScano(cur) || cur.done) return; g.strokeStyle = g.fillStyle = YEL; g.lineWidth = 2;
    if (!C.isMain(cur)) { if (cur.mode === 'SureStart' && !cur.known) return; const f = lineHalf(cur); poly(g, [pt(T, cur.s, -f), pt(T, cur.s, f)], false); gem(g, pt(T, cur.s, 0), 7, true); label(g, one(cur.s), pt(T, cur.s, T.lat ? -f : f), T.lat ? 16 : 0, T.lat ? 0 : 8); return; }
    const L = corners(cur, T), mx = (L[0][0] + L[2][0]) / 2, my = (L[0][1] + L[2][1]) / 2; poly(g, L); for (const [x, y] of L) { gem(g, [x + 9 * Math.sign(x - mx), y], 5, true); gem(g, [x, y + 9 * Math.sign(y - my)], 5, true); }
    const [s0, , , e0] = L; label(g, one(cur.s), T.lat ? s0 : [Math.min(L[0][0], L[1][0]), L[0][1]], T.lat ? 20 : cur.s > cur.e ? 18 : -8, T.lat ? -14 : 7); label(g, one(cur.e), T.lat ? e0 : [Math.min(L[3][0], L[2][0]), L[3][1]], T.lat ? 20 : cur.s > cur.e ? -8 : 18, T.lat ? -14 : 7);
    if (T.lat) { const h = handle(cur, T); gem(g, h, 9, false); g.textAlign = 'center'; g.font = 'bold 13px Arial'; g.fillStyle = '#fff'; g.fillText(`${one(cur.tilt)}deg.`, h[0], h[1] < 76 ? h[1] + 24 : h[1] - 16); g.textAlign = 'left'; g.font = '14px Arial'; }
    if (st.wave && T.lat && cur.exp.on) wave(g, T, W, H, cur);
  }
  const lineHalf = (e) => (A.els().find((q) => C.isMain(q) && !q.done)?.dfov ?? 240) / 2;
  const handle = (e, T) => { const L = corners(e, T); return [(L[1][0] + L[2][0]) / 2, (L[1][1] + L[2][1]) / 2]; };
  function ref(g, T, e, n) { g.strokeStyle = g.fillStyle = CYAN; g.lineWidth = 2; if (C.isMain(e)) { poly(g, corners(e, T)); const c = pt(T, (e.s + e.e) / 2, T.lat ? e.cy : e.cx); gem(g, c, 5, true); if (n) label(g, n, c, 5, 10); return; } const f = lineHalf(e); poly(g, [pt(T, e.s, -f), pt(T, e.s, f)], false); const c = pt(T, e.s, 0); g.beginPath(); g.arc(c[0], c[1], 5, 0, 7); g.fill(); if (n) label(g, n, pt(T, e.s, f), T.lat ? -6 : 5, T.lat ? 0 : 18); }
  const label = (g, t, [x, y], dy, dx) => { g.font = 'bold 13px Arial'; g.fillStyle = '#000'; g.fillText(t, x + dx + 1, y + dy + 1); g.fillStyle = '#fff'; g.fillText(t, x + dx, y + dy); g.font = '14px Arial'; };
  // where the couch is, over the scans still to come
  function drawCouch(g, T, W, H) {
    g.setLineDash([2, 4]); g.strokeStyle = '#d5d7e6'; g.lineWidth = 1; for (const { e } of A.rows()) if (C.isMain(e)) poly(g, corners(e, T)); g.setLineDash([]);
    const m = st.sv && A.els().find((e) => e.mode === 'SureStart'); if (m && !st.mon) { g.fillStyle = CYAN; const c = pt(T, st.sv.pos, 0); g.beginPath(); g.arc(c[0], c[1], 5, 0, 7); g.fill(); }
    if (!b.ct.isocentred) return; const p = st.mon ? st.sv.pos : -(b.ct.tablePos || 0); g.fillStyle = YEL; if (T.lat) g.fillRect(T.x(p) - 3, 30, 6, H - 72); else g.fillRect(30, T.y(p) - 3, W - 60, 6); g.font = 'bold 15px Arial'; g.textAlign = 'center'; if (T.lat) g.fillText(one(p), clamp(T.x(p), 100, W - 26), H - 26); else g.fillText(one(p), W - 50, T.y(p) - 8); g.textAlign = 'left'; g.font = '14px Arial';
  }

  /* ---- a slice */
  const fovOf = (i) => (i.r.plane === 'coronal' || i.r.plane === 'sagittal' ? i.e.fovMM : i.r.dfov || i.e.fovMM);
  function fitIn(W, H, w, h, v) { const s = Math.min(W / w, H / h) * v.zoom; return { s, x: (W - w * s) / 2 + v.px, y: (H - h * s) / 2 + v.py }; }
  const place = {};                                        // where each slice was last drawn, for the pointer: px per mm, and its centre
  function drawImg(g, im, muW, v, W, H, mmPx, c, key) { const ok = key + v.ww + '/' + v.wl; if (offKey !== ok) { paintData(off, im, muW, v.ww, v.wl); offKey = ok; } const f = fitIn(W, H, im.w, im.h, v); g.drawImage(off, f.x, f.y, im.w * f.s, im.h * f.s); place[c] = { k: f.s / mmPx, x: f.x + im.w * f.s / 2, y: f.y + im.h * f.s / 2, im, muW, mmPx }; }
  const eText = (e, ma, r) => [`${C.isDE(e) ? '135/80' : e.kv}kV/ ${Math.round(ma)}mA`, `${e.rot}s/${(+r.thk).toFixed(1)}mm/${e.rowMM}x${e.rows}`, ...(C.isHel(e) ? [`HP${C.hpOf(e).toFixed(1)}`] : [])];
  function slice(cv, c) {
    const { g, W, H } = frame(cv), v = view('slice');
    if (scanning()) { const f = document.getElementById('film'), e = st.run.el; if (f?.width) { const s = Math.min(W / f.width, H / f.height); g.drawImage(f, (W - f.width * s) / 2, (H - f.height * s) / 2, f.width * s, f.height * s); } const p = -(b.ct.tablePos || 0); top(g, [head(st.exam, A.accOf(e)), A.accOf(e)], [st.exam.name, ['Not for Diagnosis', YEL], ...eText(e, st.run.plan?.ma || 0, e.recons.a1)], W); text(g, [`S:(${one(p)})`, ...(e.flags.ce ? ['CE'] : [])], 6, H - 26); place.slice = null; return; }
    if (!pick || !have(pick)) { place.slice = null; return; } k = clamp(k, 0, have(pick) - 1); paintSlice(g, W, H, pick, k, v, 'slice'); marks(g, 'slice', toPx('slice'), 1);
  }
  // seen from the head instead of the feet, an axial image is turned left for right
  function turned(im, on) { if (!on) return im; if (im.vfh) return im.vfh; const d = new Float32Array(im.data.length); for (let y = 0; y < im.h; y++) for (let x = 0; x < im.w; x++) d[y * im.w + x] = im.data[y * im.w + im.w - 1 - x]; return (im.vfh = { ...im, data: d }); }
  function paintSlice(g, W, H, i, n, v, c) {
    const im = turned(b.reconImage(i.e, i.r, n), i.r.viewing === 'VFH'), e = i.e.e, pl = i.r.plane === 'coronal' || i.r.plane === 'sagittal' ? i.r.plane : null; drawImg(g, im, i.e.muWater, v, W, H, fovOf(i) / im.w, c, `${i.key}/${n}/`);
    top(g, [head(i.x, i.e.acc), ...(i.e.acc ? [i.e.acc] : []), `Img ${n + 1}/${b.reconSpan(i.e, i.r).count}`], [i.x.name, ...(jobOf(i) && c === 'slice' ? [['Not for Diagnosis', YEL]] : []), ...eText(e, i.e.sentMA, i.r), ...(e.flags.ecg ? [`${Math.round((e.phase[0] + e.phase[1]) / 2)}% R-R`] : [])], W);
    text(g, [`${i.r.kernel || ''} ${i.r.aidr && i.r.aidr !== 'OFF' ? 'AIDR 3D ' + i.r.aidr : ''}`.trim(), pl ? pl[0].toUpperCase() + pl.slice(1) : `S:(${one(-im.pos)})`, `WL= ${Math.round(v.wl)}`, `WW= ${Math.round(v.ww)}`, ...(e.flags.ce ? ['CE'] : [])], 6, H - 78); text(g, [pl === 'sagittal' ? 'A' : i.r.viewing === 'VFH' ? 'L' : 'R'], 6, H / 2 + 5);
  }
  // an image on its own canvas, for a film or a saved screen
  V.still = (i, n, size) => { const cv = document.createElement('canvas'); cv.width = cv.height = size; const g = cv.getContext('2d'); g.scale(size / 520, size / 520); g.fillStyle = '#000'; g.fillRect(0, 0, 520, 520); g.font = '14px Arial'; const k0 = offKey; paintSlice(g, 520, 520, i, n, { ww: i.r.ww, wl: i.r.wl, zoom: 1, px: 0, py: 0 }, 'film'); offKey = k0 === offKey ? offKey : ''; return cv; };

  /* ---- the monitored slice and its ROIs */
  // mm from the middle of the image, the first one on the vessel this protocol watches
  V.startROIs = () => { const s = st.sv?.mono.spot(st.exam.protocol.vessel), F = st.sv?.fov, x = s ? (s.x - 0.5) * F : 0, y = s ? (s.y - 0.5) * F : 0; return { start: [{ x, y }, { x: x + 25, y }], hold: { x, y: y - 40 }, voice: { x: x - 25, y } }; };
  const list = () => { const q = st.sure, R = st.roi; if (!q || !R) return []; return [...R.start.slice(0, q.rois).map((r, i) => ({ r, name: `${i + 1}`, col: '#fff', of: (v) => v.start[i] })), ...(q.hold ? [{ r: R.hold, name: 'H', col: CYAN, of: (v) => v.hold }] : []), ...(q.voiceRoi ? [{ r: R.voice, name: 'V', col: '#ffb347', of: (v) => v.voice }] : [])]; };
  V.trackROIs = () => list().map((q, i) => (i === 1 && q.name === '2' ? { ...q, col: '#7cc4ff' } : q));
  let flat = null, flatOf = null; const svIm = () => { if (flatOf !== st.sv.img) { flatOf = st.sv.img; flat = flipMu(st.sv.img, st.sv.mono.N); } return flat; };
  function stats(im, muW, mmPx, test, box) { let n = 0, s = 0, s2 = 0; for (let y = Math.max(0, Math.floor(box[1])); y <= Math.min(im.h - 1, box[3]); y++) for (let x = Math.max(0, Math.floor(box[0])); x <= Math.min(im.w - 1, box[2]); x++) { if (!test(x, y)) continue; const q = im.data[y * im.w + x]; if (Number.isNaN(q)) continue; const hu = 1000 * (q - muW) / muW; n++; s += hu; s2 += hu * hu; } return n ? { mean: s / n, sd: Math.sqrt(Math.max(0, s2 / n - s * s / n / n)), n } : null; }
  function measure(im, muW, mmPx, r, size, shape = 'Circle') { const cx = im.w / 2 + r.x / mmPx, cy = im.h / 2 - r.y / mmPx, R = Math.max(0.8, size / 2 / mmPx); return stats(im, muW, mmPx, (x, y) => (shape === 'Circle' ? (x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 <= R * R : true), [cx - R, cy - R, cx + R, cy + R]); }
  V.roi = (r) => (st.sv ? measure(svIm(), st.sv.mono.muW, st.sv.fov / svIm().w, r, st.sure.size, st.sure.shape) : null);
  V.readROIs = () => { const q = st.sure, R = st.roi, f = (r) => V.roi(r)?.mean ?? null; return { start: R.start.slice(0, q.rois).map(f), hold: q.hold ? f(R.hold) : null, voice: q.voiceRoi ? f(R.voice) : null }; };
  V.nudge = (d) => { const R = st.roi, L = list(); if (!L.length || (st.sure.lock && !st.mon)) return; const s = { up: [0, 2], down: [0, -2], left: [-2, 0], right: [2, 0] }[d], r = L.find((q) => q.r === V.held)?.r || R.start[0]; r.x += s[0]; r.y += s[1]; };
  function sv(cv) {
    const { g, W, H } = frame(cv); if (!st.sv) return; const v = view('sv'), im = svIm(), e = st.sv.el; drawImg(g, im, st.sv.mono.muW, v, W, H, st.sv.fov / im.w, 'sv', `sv${st.sv.pos}/${(st.sv.n = flatOf === st.sv.last ? st.sv.n : (st.sv.n || 0) + 1)}/`); st.sv.last = flatOf; const T = place.sv;
    if (st.roi && (st.view === 'sure' || st.view === 'mon')) for (const { r, name, col } of list()) { const R = Math.max(3, st.sure.size / 2 * T.k), x = T.x + r.x * T.k, y = T.y - r.y * T.k; g.strokeStyle = col; g.lineWidth = 2; g.beginPath(); if (st.sure.shape === 'Circle') g.arc(x, y, R, 0, 7); else g.rect(x - R, y - R, 2 * R, 2 * R); g.stroke(); if (list().length > 1) { g.fillStyle = col; g.fillText(name, x + R + 4, y - R + 4); } }
    top(g, [head(st.exam, A.accOf(e)), A.accOf(e)], [st.exam?.name, `${e.kv}kV/ ${e.ma}mA`, `${e.rot}s/2.0mm/0.5x4`], W); text(g, ['R'], 6, H / 2 + 5); text(g, [`S:(${one(st.sv.pos)})`, `WL= ${Math.round(v.wl)}`, `WW= ${Math.round(v.ww)}`, ...(st.sv.ce ? ['CE'] : [])], 6, H - (st.sv.ce ? 61 : 43)); marks(g, 'sv', toPx('sv'), 1);
  }
  // the CT value against time
  function graph(cv) {
    const { g, W, H } = frame(cv), q = st.sure, m = st.mon; if (!q || !m) return; g.fillStyle = '#0a0a10'; g.fillRect(0, 0, W, H); const x0 = 74, x1 = W - 30, y0 = 40, y1 = H - 80, top = Math.max(q.graph[1], ...m.pts.flatMap((p) => p.v.start.map((v) => v + 20))), lo = q.graph[0], X = (t) => x0 + t / q.max * (x1 - x0), Y = (v) => y1 - (clamp(v, lo, top) - lo) / (top - lo) * (y1 - y0);
    g.font = 'bold 13px Arial'; g.fillStyle = '#fff'; g.fillText('CT_value (HU)', 20, 28); g.textAlign = 'right'; const dv = top - lo > 420 ? 100 : top - lo > 220 ? 40 : 20; for (let v = lo; v <= top + 1e-6; v += dv) g.fillText(v, x0 - 8, Y(v) + 5); g.textAlign = 'center'; const dt = q.max > 60 ? 10 : 4; for (let t = 0; t <= q.max; t += dt) g.fillText(t, X(t), y1 + 18); g.fillText('Scan time (Sec)', (x0 + x1) / 2, y1 + 42); g.textAlign = 'left'; g.strokeStyle = '#fff'; g.lineWidth = 1.5; g.strokeRect(x0, y0, x1 - x0, y1 - y0);
    g.setLineDash([3, 4]); g.lineWidth = 1; for (let i = 0; i < q.rois; i++) if (m.auto) poly(g, [[x0, Y(q.thr[i])], [x1, Y(q.thr[i])]], false); g.setLineDash([]); g.lineWidth = 2; const L = [...Array(q.rois).keys()].map((i) => [(p) => p.v.start[i], i ? '#7cc4ff' : '#fff']); if (q.hold) L.push([(p) => p.v.hold, CYAN]); if (q.voiceRoi) L.push([(p) => p.v.voice, '#ffb347']);
    for (const [f, col] of L) { g.strokeStyle = col; poly(g, m.pts.filter((p) => f(p) != null).map((p) => [X(p.t), Y(f(p))]), false); } if (m.fired != null) { g.strokeStyle = RED; poly(g, [[X(m.fired), y0], [X(m.fired), y1]], false); }
  }
  // the ECG monitor's signal, while a gated scan is in the plan
  function ecg(cv) { const { g, W, H } = frame(cv), q = b.ecg.signal(); g.fillStyle = '#0a0a10'; g.fillRect(0, 0, W, H); b.ecg.trace(g, 0, 0, W, H, { sec: 4, color: '#7dff9a' }); g.font = 'bold 13px Arial'; g.fillStyle = q ? '#7dff9a' : RED; g.fillText(q ? `ECG  II   ${Math.round(q.hr)} bpm` : 'ECG  No signal', 8, 17); }
  setInterval(() => { if (st.open) for (const cv of A.scr.querySelectorAll('canvas[data-c="ecg"]')) ecg(cv); }, 45);
  // the tube current along the scan as the scanner will modulate it, over the lateral scanogram
  function wave(g, T, W, H, e) {
    const i = A.slotOf(e), P = (i >= 0 && b.profile(i)) || [C.estMA(e), C.estMA(e)], top = Math.ceil(Math.max(e.exp.max, ...P) / 100) * 100, y0 = 62, y1 = H - 62, Y = (m) => y1 - m / top * (y1 - y0), x0 = 58;
    g.font = 'bold 13px Arial'; g.lineWidth = 1; g.strokeStyle = '#ffffffb0'; g.setLineDash([4, 5]); for (let m = 0; m <= top; m += 100) poly(g, [[x0, Y(m)], [W - 8, Y(m)]], false); g.setLineDash([]);
    g.textAlign = 'right'; for (let m = 0; m <= top; m += 100) label(g, m, [x0 - 6, Y(m)], 5, 0); label(g, 'mA', [x0 - 6, y0], -12, 0); g.textAlign = 'left';
    // from the first slice to the last, smooth between the levels it was measured at
    const Q = e.e < e.s ? P : [...P].reverse(), S = 80, L = Array.from({ length: S + 1 }, (_, j) => { const f = j / S * (Q.length - 1), a = Math.floor(f), z = Math.min(Q.length - 1, a + 1), u = f - a; return [T.x(e.s + (e.e - e.s) * j / S), Y(Q[a] + (Q[z] - Q[a]) * u * u * (3 - 2 * u))]; });
    g.lineJoin = 'round'; g.strokeStyle = '#000a'; g.lineWidth = 5; poly(g, L, false); g.strokeStyle = YEL; g.lineWidth = 2.5; poly(g, L, false); g.lineJoin = 'miter';
  }

  /* ---- measuring: points in mm on the image they were made on */
  const toPx = (c) => (m) => { const T = place[c]; return T ? [T.x + m[0] * T.k, T.y - m[1] * T.k] : [-99, -99]; };
  const tag = (c) => (c === 'slice' ? (pick ? `${pick.key}/${k}` : '') : c), need = { dist: 2, angle: 3, circ: 2, rect: 2, point: 1, vari: 2 };
  function marks(g, c, px, w) {
    const L = [...V.marks.filter((m) => m.c === c && m.at === tag(c)), ...(V.tool?.c === c && V.tool.pts.length ? [V.tool] : [])];
    for (const m of L) { const P = m.pts.map(px); g.strokeStyle = g.fillStyle = m.kind === 'vari' ? YEL : '#7dff9a'; g.lineWidth = 1.6 * w; const [a, z] = [P[0], P.at(-1)], mm = (i, j) => Math.hypot(m.pts[i][0] - m.pts[j][0], m.pts[i][1] - m.pts[j][1]); let t = '';
      if (m.kind === 'dist') { poly(g, P, false); if (P[1]) t = `${mm(0, 1).toFixed(1)} mm`; } else if (m.kind === 'angle') { poly(g, P, false); if (P[2]) { const u = [m.pts[0][0] - m.pts[1][0], m.pts[0][1] - m.pts[1][1]], q = [m.pts[2][0] - m.pts[1][0], m.pts[2][1] - m.pts[1][1]]; t = `${(Math.acos(clamp((u[0] * q[0] + u[1] * q[1]) / (Math.hypot(...u) * Math.hypot(...q) || 1), -1, 1)) * 180 / Math.PI).toFixed(1)} deg`; } }
      else if (m.kind === 'point') { g.beginPath(); g.moveTo(a[0] - 6, a[1]); g.lineTo(a[0] + 6, a[1]); g.moveTo(a[0], a[1] - 6); g.lineTo(a[0], a[1] + 6); g.stroke(); const s = value(c, m); t = s ? `${Math.round(s.mean)} HU` : ''; }
      else if (P[1]) { g.beginPath(); if (m.kind === 'circ') g.arc((a[0] + z[0]) / 2, (a[1] + z[1]) / 2, Math.hypot(a[0] - z[0], a[1] - z[1]) / 2, 0, 7); else g.rect(Math.min(a[0], z[0]), Math.min(a[1], z[1]), Math.abs(a[0] - z[0]), Math.abs(a[1] - z[1])); g.stroke(); const s = m.kind !== 'vari' && value(c, m); if (s) t = `${s.mean.toFixed(1)} HU  SD ${s.sd.toFixed(1)}`; }
      if (t) { g.font = 'bold 13px Arial'; label(g, t, z, 16, 8); } }
  }
  function value(c, m) { const T = place[c]; if (!T?.im) return null; const { im, muW, mmPx } = T, q = m.pts.map(([x, y]) => [im.w / 2 + x / mmPx, im.h / 2 - y / mmPx]), [a, z] = [q[0], q.at(-1)]; if (m.kind === 'point') return stats(im, muW, mmPx, () => true, [a[0], a[1], a[0] + 0.01, a[1] + 0.01]); const cx = (a[0] + z[0]) / 2, cy = (a[1] + z[1]) / 2, R = Math.hypot(a[0] - z[0], a[1] - z[1]) / 2; return m.kind === 'circ' ? stats(im, muW, mmPx, (x, y) => (x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 <= R * R, [cx - R, cy - R, cx + R, cy + R]) : stats(im, muW, mmPx, () => true, [Math.min(a[0], z[0]), Math.min(a[1], z[1]), Math.max(a[0], z[0]), Math.max(a[1], z[1])]); }
  V.measure = (kind) => { V.tool = kind ? { kind, pts: [], c: null } : null; }; V.clear = () => { V.marks = []; V.tool = null; };

  V.paint = () => { for (const cv of A.scr.querySelectorAll('canvas[data-c]')) { const c = cv.dataset.c, box = cv.closest('[data-v]'); if (box) box.classList.toggle('sel', kind(c) === V.sel || c === V.sel); ({ lat: () => scano(cv, 'lat', st.view === 'plan' ? drawPlan : st.view === 'gantry' ? null : drawCouch), ap: () => scano(cv, 'ap', st.view === 'plan' ? drawPlan : null), last: () => { const w = lastScano(); if (w) scano(cv, w); else frame(cv); }, slice: () => slice(cv), sv: () => sv(cv), graph: () => graph(cv), ecg: () => ecg(cv) })[c]?.(); } };

  /* ---------------------------------------------------------------- windows, zoom */
  const applyWin = (c) => { const v = view(c); if (c === 'lat' || c === 'ap') b.windowScouts(v.ww, v.wl, c === 'lat' ? 'scoutLAT' : 'scoutAP'); };
  V.window = (dw, dl, c = V.sel) => { const v = view(c); v.ww = clamp(v.ww + dw, 1, 4000); v.wl = clamp(v.wl + dl, -1500, 3000); applyWin(c); V.paint(); };
  V.preset = (ww, wl) => { const v = view('slice'); v.ww = ww; v.wl = wl; V.paint(); };
  V.zoom = (f) => { const v = view(V.sel); v.zoom = clamp(v.zoom * f, 0.5, 6); V.paint(); };
  V.home = () => { const c = V.sel, v = view(c), d = c === 'slice' && pick ? [pick.r.ww, pick.r.wl] : DEF[c]; Object.assign(v, { ww: d[0], wl: d[1], zoom: 1, px: 0, py: 0 }); applyWin(c); V.paint(); };
  V.select = (c) => { V.sel = c; };

  /* ---------------------------------------------------------------- the pointer */
  let drag = null; const local = (cv, e) => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) / r.width * cv.clientWidth, (e.clientY - r.top) / r.height * cv.clientHeight]; };
  const near = (p, q, d = 13) => Math.hypot(p[0] - q[0], p[1] - q[1]) <= d;
  const inside = (p, L) => { let s = false; for (let i = 0, j = 3; i < 4; j = i++) if ((L[i][1] > p[1]) !== (L[j][1] > p[1]) && p[0] < (L[j][0] - L[i][0]) * (p[1] - L[i][1]) / (L[j][1] - L[i][1]) + L[i][0]) s = !s; return s; };
  const mmAt = (c, cv, p) => { if (c === 'lat' || c === 'ap') { const T = placeOf(c, cv.clientWidth, cv.clientHeight); return [T.pos(...p), T.across(...p)]; } const T = place[c]; return T && [(p[0] - T.x) / T.k, (T.y - p[1]) / T.k]; };
  // the plan under the pointer: a corner, the tilt handle, the box itself, or another scan
  function grab(c, cv, p) {
    const T = placeOf(c, cv.clientWidth, cv.clientHeight), cur = A.cur(), free = (e) => e && !e.done && !C.isScano(e), onLine = (e) => Math.abs((T.lat ? p[0] - T.x(e.s) : p[1] - T.y(e.s))) < 9 && Math.abs(T.across(...p)) < lineHalf(e) + 8;
    if (free(cur) && C.isMain(cur)) { if (T.lat && near(p, handle(cur, T), 16)) return { how: 'tilt', e: cur, T }; const L = corners(cur, T), i = L.findIndex((q) => near(p, q, 18)); if (i >= 0) return { how: 'size', edge: i < 2 ? 's' : 'e', side: i === 0 || i === 3 ? -1 : 1, e: cur, T }; const j = L.findIndex((q, n) => onEdge(p, q, L[(n + 1) % 4])); if (j >= 0) return { how: 'size', edge: ['s', null, 'e', null][j], side: [0, 1, 0, -1][j], e: cur, T }; if (inside(p, L)) return { how: 'move', e: cur, T }; }
    else if (free(cur) && cur.mode === 'S&V' && onLine(cur)) return { how: 'move', e: cur, T };
    const L = A.rows().filter(({ e }) => free(e) && e !== cur && !(e.mode === 'SureStart')); const hit = L.find(({ e }) => !C.isMain(e) && onLine(e)) || L.find(({ e }) => C.isMain(e) && inside(p, corners(e, T))); if (hit) { A.select(hit.i); return { how: 'move', e: hit.e, T }; } return null;
  }
  const onEdge = (p, a, z) => { const L = Math.hypot(z[0] - a[0], z[1] - a[1]) || 1, t = clamp(((p[0] - a[0]) * (z[0] - a[0]) + (p[1] - a[1]) * (z[1] - a[1])) / (L * L), 0, 1); return near(p, [a[0] + t * (z[0] - a[0]), a[1] + t * (z[1] - a[1])], 7); };
  V.targets = (e) => (st.all && C.isMain(e) ? A.els().filter((q) => C.isMain(q) && !q.done) : [e]);
  // a change of plan by (along, across) mm from where the drag began
  function apply(d, dp, dc) {
    if (st.move === 'along') dc = 0; if (st.move === 'across') dp = 0; const r1 = (v) => Math.round(v), s = d.limits;
    for (const [e, o] of d.from) {
      if (d.how === 'move') { const w = clamp(r1(dp), s.lo - Math.min(o.s, o.e), s.hi - Math.max(o.s, o.e)); e.s = o.s + w; e.e = o.e + w; if (C.isMain(e)) e[d.T.lat ? 'cy' : 'cx'] = clamp(r1(o[d.T.lat ? 'cy' : 'cx'] + dc), -200, 200); }
      else if (!d.edge) { const F = C.cfovMM(e.cfov); if (dc) e.dfov = clamp(r1((o.dfov ?? F) + 2 * d.side * dc), C.DFOV.min, C.DFOV.max); }
      else { const F = C.cfovMM(e.cfov), p = clamp(r1(o[d.edge] + dp), s.lo, s.hi), other = o[d.edge === 's' ? 'e' : 's'], up = o.e >= o.s, a = d.edge === 's' ? (up ? Math.min(p, other - 1) : Math.max(p, other + 1)) : up ? Math.max(p, other + 1) : Math.min(p, other - 1); e.s = o.s; e.e = o.e;
        if (C.isVol(e) || C.isDyn(e)) { if (d.edge === 's') { e.s = o.e; e.e = a; C.settle(e); [e.s, e.e] = [e.e, e.s]; } else e.e = a; } else e[d.edge] = a; if (dc && d.side) e.dfov = clamp(r1((o.dfov ?? F) + 2 * d.side * dc), C.DFOV.min, C.DFOV.max); }
    }
  }
  A.root.addEventListener('pointerdown', (e) => {
    const cv = e.target.closest?.('canvas[data-c]'), knob = e.target.closest?.('[data-knob]'); if (knob) { e.preventDefault(); drag = { knob: knob.dataset.knob, x: e.clientX, y: e.clientY }; return; } if (!cv || ['graph', 'ecg'].includes(cv.dataset.c)) return;
    const c = kind(cv.dataset.c), p = local(cv, e); e.preventDefault(); document.activeElement?.blur?.(); V.sel = c; drag = { c, cv: cv.dataset.c, p, x: e.clientX, y: e.clientY, ww: view(c).ww, wl: view(c).wl, k, px: view(c).px, py: view(c).py };
    if (e.button === 2) { drag.how = 'win'; } else if (V.tool) { const t = V.tool; t.c ||= c; if (t.c === c) { const q = mmAt(c, cv, p); if (q) { t.at = tag(c); if (t.kind === 'angle') { t.pts.push(q); if (t.pts.length === 3) finish(t); drag.how = 'none'; } else if (t.kind === 'point') { t.pts = [q]; finish(t); drag.how = 'none'; } else { t.pts = [q, q]; drag.how = 'mark'; } } } }
    else if (c === 'sv' && st.roi && ['sure', 'mon'].includes(st.view)) { const T = place.sv, m = T && list().find(({ r }) => near(p, [T.x + r.x * T.k, T.y - r.y * T.k], Math.max(16, st.sure.size / 2 * T.k + 8))); if (m && !(st.sure.lock && st.view === 'sure')) { drag.how = 'roi'; drag.r = m.r; drag.o = { ...m.r }; V.held = m.r; } }
    else if (st.view === 'plan' && (c === 'lat' || c === 'ap')) { if (st.run) return; const h = grab(c, cv, p); if (h) { Object.assign(drag, h, { plan: true, limits: V.limits(), from: V.targets(h.e).map((q) => [q, { s: q.s, e: q.e, cx: q.cx, cy: q.cy, dfov: q.dfov, tilt: q.tilt }]) }); } else drag.how = 'pan'; }
    else drag.how = c === 'slice' ? 'page' : 'pan'; A.live();
  });
  const finish = (t) => { if (t.kind === 'vari') { V.tool = null; A.dlg.vari(t.pts); } else { V.marks.push({ ...t }); V.tool = { kind: t.kind, pts: [], c: null }; } };
  addEventListener('pointermove', (e) => {
    if (!drag) return; const u = 1 / (A.k || 1), dx = (e.clientX - drag.x) * u, dy = (e.clientY - drag.y) * u;
    if (drag.knob) { const n = (dx - dy) * 2; drag.x = e.clientX; drag.y = e.clientY; if (drag.knob === 'ww') V.window(n, 0); else V.window(0, n); return; }
    const cv = [...A.scr.querySelectorAll(`canvas[data-c="${drag.cv}"]`)].at(-1); if (!cv) return;
    if (drag.how === 'win') { const v = view(drag.c); v.ww = clamp(drag.ww + dx * 3, 1, 4000); v.wl = drag.wl + dy * 2; applyWin(drag.c); V.paint(); } else if (drag.how === 'page') { const n = drag.k + Math.round(dy / 6); if (pick && n !== k) { k = clamp(n, 0, Math.max(0, have(pick) - 1)); V.auto = false; V.paint(); } } else if (drag.how === 'pan') { const v = view(drag.c); if (v.zoom > 1) { v.px = drag.px + dx; v.py = drag.py + dy; V.paint(); } }
    else if (drag.how === 'mark') { V.tool.pts[1] = mmAt(drag.c, cv, local(cv, e)); V.paint(); } else if (drag.how === 'roi') { const T = place.sv; drag.r.x = drag.o.x + dx / T.k; drag.r.y = drag.o.y - dy / T.k; A.live(); }
    else if (drag.plan) {
      drag.moved = true; const T = drag.T; if (drag.how === 'tilt') { for (const [q, o] of drag.from) { const h = (q.dfov ?? C.cfovMM(q.cfov)) / 2 * T.k; q.tilt = clamp(Math.round((Math.atan(Math.tan(o.tilt * Math.PI / 180) + dx / h) * 180 / Math.PI) * 2) / 2, -C.TILT, C.TILT); } } else apply(drag, T.lat ? -dx / T.k : -dy / T.k, T.lat ? -dy / T.k : dx / T.k);
      st.armed = false; for (const [q] of drag.from) C.settle(q); A.dirty();
    }
  });
  const up = () => { if (!drag) return; const d = drag; drag = null; if (d.how === 'mark') { const t = V.tool; if (t && Math.hypot(t.pts[0][0] - t.pts[1][0], t.pts[0][1] - t.pts[1][1]) > 2) finish(t); else if (t) t.pts = []; } if (d.plan && d.moved) A.edited(d.e); else A.dirty(); };
  addEventListener('pointerup', up); addEventListener('pointercancel', up);
  A.root.addEventListener('contextmenu', (e) => { if (e.target.closest('canvas')) e.preventDefault(); });
  A.root.addEventListener('wheel', (e) => { const cv = e.target.closest?.('canvas[data-c]'), knob = e.target.closest?.('[data-knob]'), d = e.deltaY > 0 ? 1 : -1; if (knob) { e.preventDefault(); if (knob.dataset.knob === 'ww') V.window(-10 * d, 0); else V.window(0, -10 * d); } else if (cv?.dataset.c === 'slice') { e.preventDefault(); V.sel = 'slice'; V.page(d); } }, { passive: false });
  return V;
}
