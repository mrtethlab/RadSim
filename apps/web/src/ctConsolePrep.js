/* Smart Prep as it runs. Start Scan takes the baseline, one axial slice at the monitor location. It takes
   the scouts' place beside the console, Monitor Phase readies the series, and regions are placed on it;
   Start Scan then gives the contrast and takes the same slice over and over until the first region reaches
   the threshold, or Scan Phase is pressed. The timeline and both keys are on the progress screen. */
import { trackShot } from './ctTrackShot.js';

export const PREP_ROT = 0.5;                             // one turn for each image
const COL = ['#ff6b5e', '#5ec8ff', '#7be07a'], W = 380, GH = 190;

export function makePrep(A) {
  const { st, b, C } = A, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  // the least time from Scan Phase to the exposure: the couch, the breathing instruction and any message before it
  A.minDelay = (s) => Math.max(3, Math.ceil(10 * (Math.max(0.7, Math.abs(s.groups[0].start - s.prep.loc) / b.moveSpeed()) + 0.7 + A.voice.seconds(s.groups[0].voice, 'pre') + (s.prep.voice ? A.voice.seconds({ msg: s.prep.msg }, 'pre') : 0))) / 10);

  /* ---- the axial localizer: the slice with its regions, their values, and the curve */
  const el = document.createElement('div'); el.className = 'cc-ax';
  el.innerHTML = `<div class="axh"><b></b><span></span></div><canvas class="axi" width="${W}" height="${W}" aria-label="Axial localizer"></canvas><div class="axv"></div><canvas class="axg" width="${W}" height="${GH}" aria-label="Enhancement"></canvas><div class="axk"><button data-a="rebase">Repeat Baseline</button><button data-a="clearroi">Clear ROIs</button></div>`;
  const q = (s) => el.querySelector(s), pic = q('.axi'), graph = q('.axg');
  const hu = (R, img, o) => b.roiHU(img, R.mono.N, R.mono.muW, { x: o.x, y: 1 - o.y, r: o.r });
  function paint() {
    const R = st.sp; if (!R || !el.isConnected) return; const g = pic.getContext('2d'), img = R.img || R.base, p = R.s.prep;
    q('.axh b').textContent = C.fmtLoc(p.loc, 1); q('.axh span').textContent = R.t0 == null ? 'Baseline' : `${R.n} of ${C.RANGES.monMax}`; pic.style.cursor = placing(R) ? 'crosshair' : '';
    if (!img) { g.fillStyle = '#000'; g.fillRect(0, 0, W, W); } else A.mon.paintMu(pic, img, R.mono.N, R.mono.muW, 400, 50);
    R.rois.forEach((o, k) => { g.strokeStyle = COL[k]; g.lineWidth = 2.5; g.beginPath(); g.arc(o.x * W, o.y * W, o.r * W, 0, 7); g.stroke(); g.fillStyle = COL[k]; g.font = 'bold 18px Arial'; g.fillText(k + 1, o.x * W + o.r * W + 4, o.y * W); });
    q('.axv').innerHTML = `<span>Time <b>${(R.t0 == null ? 0 : now(R)).toFixed(1)} s</b></span>${img ? R.rois.map((o, k) => `<span><i style="background:${COL[k]}"></i><b>${Math.round(R.pts.length ? R.pts.at(-1).v[k] : hu(R, R.base, o))} HU</b></span>`).join('') : ''}<span>Threshold <b>${p.threshold}</b></span>`;
    for (const k of el.querySelectorAll('.axk button')) k.disabled = !placing(R) || (k.dataset.a === 'clearroi' && !R.rois.length); curve(R);
  }
  function curve(R) {
    const g = graph.getContext('2d'), thr = R.s.prep.threshold, T = Math.max(30, Math.ceil((R.t0 == null ? 0 : now(R)) / 10) * 10 + 5), vals = R.pts.flatMap((o) => o.v), hi = Math.max(thr * 1.5, 200, ...vals), lo = Math.min(-50, ...vals), X = (t) => 44 + t / T * (W - 54), Y = (v) => GH - 24 - (v - lo) / (hi - lo) * (GH - 34), dv = hi - lo > 900 ? 200 : hi - lo > 400 ? 100 : 50, dt = T > 50 ? 20 : 10;
    g.fillStyle = '#0c0d12'; g.fillRect(0, 0, W, GH); g.font = '14px Consolas'; g.fillStyle = '#9aa6cc'; g.strokeStyle = '#262b3d'; g.lineWidth = 1;
    for (let v = Math.ceil(lo / dv) * dv; v <= hi; v += dv) { g.beginPath(); g.moveTo(44, Y(v)); g.lineTo(W - 10, Y(v)); g.stroke(); g.fillText(v, 6, Y(v) + 5); } for (let t = 0; t <= T; t += dt) g.fillText(t, X(t) - 6, GH - 6);
    g.strokeStyle = '#f4e7a8'; g.lineWidth = 2; g.beginPath(); g.moveTo(44, Y(thr)); g.lineTo(W - 10, Y(thr)); g.stroke();
    R.rois.forEach((_, k) => { g.strokeStyle = g.fillStyle = COL[k]; g.beginPath(); R.pts.forEach((o) => g.lineTo(X(o.t), Y(o.v[k]))); g.stroke(); R.pts.forEach((o) => { g.beginPath(); g.arc(X(o.t), Y(o.v[k]), 3, 0, 7); g.fill(); }); });
    if (R.t0 != null) { g.strokeStyle = '#4b9be0'; g.lineWidth = 1; g.beginPath(); g.moveTo(X(now(R)), 8); g.lineTo(X(now(R)), GH - 24); g.stroke(); }
  }
  // a press places a region (up to three), a drag moves it
  const placing = (R) => ['rois', 'ready'].includes(R.stage) && !st.hold, spot = (e) => { const r = pic.getBoundingClientRect(), k = (v) => Math.max(0.03, Math.min(0.97, v)); return { x: k((e.clientX - r.left) / r.width), y: k((e.clientY - r.top) / r.height) }; };
  pic.addEventListener('pointerdown', (e) => {
    const R = st.sp; if (!R || !placing(R)) return; e.preventDefault(); const m = spot(e), i = R.rois.findIndex((o) => Math.hypot(o.x - m.x, o.y - m.y) < o.r * 1.5); let on = R.rois[i];
    if (!on) { if (R.rois.length > 2) return; on = { ...m, r: 0.026 }; R.rois.push(on); } try { pic.setPointerCapture(e.pointerId); } catch { /* a synthetic pointer */ }
    pic.onpointermove = (ev) => { Object.assign(on, spot(ev)); paint(); }; pic.onpointerup = pic.onpointercancel = () => { pic.onpointermove = null; settle(R); }; settle(R);
  });

  /* ---- the run */
  const now = (R) => ((R.over ?? performance.now()) - R.t0) / 1000;
  // Start Scan is live once Monitor Phase has been pressed and there is a region to watch
  const settle = (R) => { if (['rois', 'ready'].includes(R.stage)) R.stage = R.go && R.rois.length ? 'ready' : 'rois'; A.dirty(); paint(); };
  A.prepRun = (s, mono, alive, first) => new Promise((resolve) => {
    const p = s.prep, R = { s, mono, stage: 'baseline', go: false, rois: [], base: null, img: null, pts: [], t0: null, n: 0 }, T = st.run.mon = { base: false, t0: null, times: [], end: null }; st.sp = R; let timer = null, busy = false, over = false;
    // what the exam keeps of it: the slice the scan was started from, its regions, and their curve
    const keep = () => {
      const x = st.exam, img = R.img || R.base; if (!x || !img || !R.rois.length) return; const at = R.pts.at(-1), auto = p.dynamic && at && at.v[0] >= p.threshold;
      (x.tracks ||= []).push({ n: s.number, cv: trackShot({ img, N: mono.N, muW: mono.muW, ww: 400, wl: 50, rois: R.rois.map((o, k) => ({ ...o, col: COL[k], name: `${k + 1}` })), curves: R.rois.map((_, k) => ({ col: COL[k], pts: [...(R.base ? [[0, hu(R, R.base, R.rois[k])]] : []), ...R.pts.map((o) => [o.t, o.v[k]])] })), thr: [p.threshold], fired: at && auto ? at.t : now(R), how: auto ? 'Trigger' : 'Scan Phase',
        tl: [x.patient.name, `ID ${x.patient.id}`, `Ex ${x.number}  Se ${s.number}`], tr: ['Smart Prep', C.fmtLoc(p.loc, 1)], bl: [`${s.groups[0].kv} kV`, `Im ${R.n}`], br: ['WW 400', 'WL 50'] }) });
    };
    const end = (how) => {
      if (over) return; over = true; if (how === 'scan') keep(); clearTimeout(timer); clearInterval(beat); T.end = R.t0 == null ? null : now(R); if (st.sp === R) st.sp = null;
      if (how === 'scan') { first.delay = Math.max(0, Math.round(p.diag - A.minDelay({ ...s, prep: { ...p, voice: false } }))); if (p.voice) A.voice.play({ msg: p.msg }, 'pre'); }   // what the travel and the breathing instruction leave of the delay
      A.dirty(); resolve(how);
    }; R.end = end;
    const shoot = async () => { if (!alive() || over) return null; st.xray = true; A.dirty(); b.Sound.startScan(b.ct.scanSound, PREP_ROT); await sleep(420); b.Sound.stopScan(); st.xray = false; if (over || !alive()) return null; s.monScans++; return mono.sample(); };
    const baseline = async () => { R.stage = 'baseline'; T.base = false; A.dirty(); b.gantry(PREP_ROT, 2); await b.glide(p.loc); while (alive() && !over && !b.spun()) await sleep(80); const img = await shoot(); if (!img) return; R.base = img; T.base = true; R.stage = 'rois'; settle(R); };
    const monitor = async () => {
      if (over || busy || st.hold || R.stage !== 'monitor') return; busy = true; const t = now(R); T.times.push(t); const img = await shoot(); busy = false; if (!img) return;
      R.img = img; R.n++; R.pts.push({ t, v: R.rois.map((o) => hu(R, img, o)) });
      if (R.stage === 'monitor') { if (p.dynamic && R.pts.at(-1).v[0] >= p.threshold) R.scan(); else if (R.n >= C.RANGES.monMax) R.stage = 'full'; else if (!st.hold) timer = setTimeout(monitor, p.isd * 1000); } A.dirty(); paint();
    };
    R.again = () => { R.rois = []; R.go = false; R.img = null; baseline(); };
    R.begin = () => { if (R.stage !== 'ready') return; R.stage = 'monitor'; R.t0 = performance.now(); T.t0 = Date.now(); if (b.contrast.on && !b.ctx().contrastRunning?.()) b.ctx().contrastStart?.(); timer = setTimeout(monitor, p.delay * 1000); A.dirty(); };
    R.scan = () => { if (!['monitor', 'full'].includes(R.stage)) return; clearTimeout(timer); R.stage = 'fired'; A.dirty(); setTimeout(() => end('scan'), 500); };
    // Pause: the image being taken is finished, and the next waits
    R.hold = (on) => { clearTimeout(timer); if (!on && R.stage === 'monitor') timer = setTimeout(monitor, Math.max(0, (T.times.length ? 0 : p.delay - now(R)) * 1000)); };
    const beat = setInterval(() => { if (!alive()) end('abort'); else paint(); }, 200);
    baseline();
  });
  A.axial = { el, paint };
  A.settlePrep = settle;
}
