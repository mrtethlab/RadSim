/* The vendor console's second monitor: the localizers with the scan boxes on them, the slice in the
   gantry, and the finished images. It lies over the console, or floats beside it (Pop out). */
import { esc } from './ctConsoleScreens.js';
import { paintData, flipMu } from './ctConsoleShared.js';

export function makeMonitor(A) {
  const { st, b, C } = A, TABS = [['loc', 'Localizer'], ['live', 'Live'], ['img', 'Images']];
  const el = document.createElement('div'); el.className = 'cc-mon';
  el.innerHTML = `<div class="cc-mb">${TABS.map(([k, t]) => `<button data-m="${k}">${t}</button>`).join('')}<span></span><button data-m="pop"></button><button data-m="shut"></button></div>
<div class="cc-mv" data-p="loc"><div class="none">No localizers</div></div>
<div class="cc-mv" data-p="live"><canvas style="margin:auto;max-width:100%;max-height:100%" width="1400" height="700"></canvas></div>
<div class="cc-mv" data-p="img"><div class="cc-tree"></div><div class="cc-img"><div class="cv"><canvas width="512" height="512"></canvas><div class="ov" data-o="tl" style="left:10px;top:8px"></div><div class="ov" data-o="tr" style="right:10px;top:8px;text-align:right"></div><div class="ov" data-o="bl" style="left:10px;bottom:8px"></div><div class="ov" data-o="br" style="right:10px;bottom:8px;text-align:right"></div><div class="cc-spl"><i></i></div><div class="cc-hv ap"><i></i></div></div><div class="ct2"><span>Image</span><input type="range" min="0" max="0" value="0" data-r="k" aria-label="Image"><span>WW</span><input type="range" min="1" max="4000" data-r="ww" aria-label="Window width"><span>WL</span><input type="range" min="-1000" max="2000" data-r="wl" aria-label="Window level"></div></div></div>`;
  A.fit.append(el);
  const $ = (q) => el.querySelector(q), pane = (k) => $(`[data-p="${k}"]`), tree = $('.cc-tree'), imgBox = $('.cc-img'), cv = imgBox.querySelector('canvas'), liveCv = pane('live').querySelector('canvas');
  const M = { shown: false, popped: false, tab: 'loc', auto: false };
  let sel = null, k = 0, ww = 400, wl = 40, hold = false;     // the recon on view, its image and window

  /* ---- where the localizers live: beside the console, or on this monitor's first page; in the bay when the console is shut */
  const scouts = document.getElementById('ctScouts'), home = document.createComment('ctScouts'); scouts.before(home);
  function lodge() {
    const big = pane('loc'), host = !st.open ? null : M.shown && M.tab === 'loc' ? big : A.dl, sp = !!st.sp;
    if (host && scouts.parentElement !== host) { host.append(scouts); requestAnimationFrame(() => b.layoutScouts()); } else if (!host && scouts.parentElement !== home.parentElement) home.after(scouts);
    for (const p of [big, A.dl]) { const at = p === host; const was = p.className, none = !b.ct.scoutsReady; p.classList.toggle('ax', at && sp); p.classList.toggle('nos', none); if (was !== p.className && at && !sp && !none) requestAnimationFrame(() => b.layoutScouts());   // (laid out while hidden, they have no size)
      p.querySelector('.none').textContent = at && !sp && !b.ct.scoutsReady ? (st.scanning ? 'Scanning' : 'No localizers') : ''; }
    if (host && sp) { if (A.axial.el.parentElement !== host) host.append(A.axial.el); A.axial.paint(); } else A.axial.el.remove();      // Smart Prep: the axial slice in their place
  }

  /* ---- the level Smart Prep watches: a line on the AP scout, dragged while its window is open */
  const line = document.createElement('div'); line.className = 'cc-spl'; line.title = 'Monitor location'; line.innerHTML = '<i></i>'; document.getElementById('fitAP').append(line);
  line.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); try { line.setPointerCapture(e.pointerId); } catch { /* a synthetic pointer */ } line.onpointermove = (ev) => { const r = line.parentElement.getBoundingClientRect(); level = Math.round(b.ct.scanStart + Math.max(0, Math.min(1, (ev.clientY - r.top) / r.height)) * b.ct.scanLen); place(); onLevel?.(level); }; line.onpointerup = line.onpointercancel = () => { line.onpointermove = null; }; });
  let level = null, onLevel = null;
  function place() { const s = A.cur?.(), show = level ?? (s?.kind === 'rx' && s.prep.on && !s.scanned ? s.prep.loc : null), f = show == null ? -1 : (show - b.ct.scanStart) / b.ct.scanLen; line.style.display = f >= 0 && f <= 1 ? 'block' : 'none'; line.style.pointerEvents = level == null ? 'none' : ''; line.style.top = f * 100 + '%'; line.firstChild.textContent = show == null ? '' : C.fmtLoc(show, 0); }
  M.pickLevel = (mm, cb) => { level = mm; onLevel = cb; place(); };

  /* ---- the slice under the cursor, on either localizer */
  for (const v of ['AP', 'LAT']) {
    const fit = document.getElementById('fit' + v), tip = document.createElement('div'); tip.className = `cc-hv ${v.toLowerCase()}`; tip.innerHTML = '<i></i>'; fit.append(tip);
    fit.addEventListener('pointermove', (e) => { if (!st.open) return; const r = fit.getBoundingClientRect(), f = v === 'AP' ? (e.clientY - r.top) / r.height : (e.clientX - r.left) / r.width; tip.style.display = f >= 0 && f <= 1 ? 'block' : 'none'; tip.style[v === 'AP' ? 'top' : 'left'] = f * 100 + '%'; tip.firstChild.textContent = C.fmtLoc(b.ct.scanStart + f * b.ct.scanLen, 0); }); fit.addEventListener('pointerleave', () => { tip.style.display = 'none'; });
  }

  /* ---- pictures */
  M.paintData = paintData;
  const small = document.createElement('canvas');
  // (a reconstruction as it comes, bottom row first, scaled into a canvas)
  M.paintMu = (c, mu, N, muW, w, l) => { paintData(small, flipMu(mu, N), muW, w, l); const g = c.getContext('2d'); g.imageSmoothingEnabled = true; g.drawImage(small, 0, 0, c.width, c.height); };

  /* ---- the images: exam, series, recon */
  const exams = () => [...(st.exam ? [st.exam] : []), ...st.exams];
  const job = (e, r) => st.queue.find((j) => j.scan === e.id && j.recon === r);
  function items(x) {
    const out = []; for (const s of [...x.series.filter((q) => q.kind !== 'dose'), { kind: 'tracks' }, ...x.series.filter((q) => q.kind === 'dose')]) {
      if (s.kind === 'tracks') { (x.tracks || []).forEach((q, i) => out.push({ key: `${x.number}/track${i}`, t: `${q.n} Smart Prep`, x, s, pic: q.cv })); continue; }
      if (s.kind === 'dose') { out.push({ key: `${x.number}/${s.number}`, t: `${s.number} ${s.desc}`, x, s }); continue; }
      (s.scouts || []).forEach((q, i) => { const d = A.shots.get(q); if (d) out.push({ key: `${x.number}/scout${i}`, t: `${s.number} Scout <small>${d.lat ? 'LAT' : 'AP'}</small>`, x, s, d, q }); });
      for (const id of s.scans || []) { const e = b.scanOf(id); if (e) for (const r of e.recons) { const n = r.series || s.number; out.push({ key: `${id}/${r.id}`, t: `${n} ${r.series ? r.name.replace(/^\d+ /, '') : s.desc} <small>${s.groups.length > 1 && !r.mpr ? `G${e.group} ` : ''}${r.mpr ? 'RFMT' : r.series ? 'Retro' : 'R' + (r.slot || 1)}</small>`, x, s, e, r }); } }
    }
    return out.sort((p, q) => (p.r?.series || 0) - (q.r?.series || 0));   // the series made from the scans come after them
  }
  const have = (i) => { const n = b.reconSpan(i.e, i.r).count, j = job(i.e, i.r); return j && j.status !== 'Done' ? Math.floor(j.done) : n; };
  const list = () => exams().flatMap(items);
  function drawTree() { const h = exams().map((x) => { const l = items(x); return l.length ? `<b>${x.number} ${esc(x.patient.name)}</b>${l.map((i) => `<div class="${sel === i.key ? 'on' : ''}" data-k="${i.key}">${i.t}</div>`).join('')}` : ''; }).join(''); if (tree._h !== h) { tree._h = h; tree.innerHTML = h || '<b>No images</b>'; } }
  function pick(i) { sel = i.key; if (i.d) { ww = i.q.ww; wl = i.q.wl; k = 0; } if (i.r) { ww = i.r.ww || 400; wl = i.r.wl ?? 40; k = Math.min(k, Math.max(0, have(i) - 1)); } }
  function drawImg() {
    drawTree(); const L = list(); let i = L.find((q) => q.key === sel); if (!i && L.length) { i = L.find((q) => q.r) || L[0]; k = 0; pick(i); drawTree(); }
    const rep = pane('img').querySelector('.cc-rep'), paper = i && !i.r && !i.d; if (!paper) rep?.remove(); imgBox.style.display = paper ? 'none' : '';
    if (paper) { if (rep?.dataset.k !== i.key) { rep?.remove(); const d = document.createElement('div'); d.className = 'cc-rep'; d.dataset.k = i.key; if (i.pic) { d.classList.add('pic'); d.append(i.pic); } else d.innerHTML = report(i); pane('img').append(d); } return; }
    const g = cv.getContext('2d'), ov = (q, t) => { $(`[data-o="${q}"]`).textContent = t; }, n = i?.r ? have(i) : 0, sl = $('[data-r="k"]');
    marks(i?.d ? i : null); if (i?.d) { b.paintScout(cv, i.d, ww, wl); sl.max = 0; if (!hold) { $('[data-r="ww"]').value = ww; $('[data-r="wl"]').value = wl; } ov('tl', `${i.x.patient.name}\nID ${i.x.patient.id}\nEx ${i.x.number}  Se ${i.s.number}\nIm ${i.s.scouts.indexOf(i.q) + 1}/${i.s.scouts.length}`); ov('tr', `${i.s.desc}\n${i.d.lat ? 'LAT' : 'AP'} ${i.q.plane}°`); ov('bl', `${i.q.kv} kV  ${i.q.ma} mA\n${C.fmtLoc(i.d.z0)} – ${C.fmtLoc(i.d.z0 + i.d.len)}`); ov('br', `WW ${Math.round(ww)}\nWL ${Math.round(wl)}`); return; }
    if (!n) { g.clearRect(0, 0, cv.width, cv.height); for (const q of ['tl', 'tr', 'bl', 'br']) ov(q, ''); sl.max = 0; return; }
    k = Math.max(0, Math.min(k, n - 1)); const im = b.reconImage(i.e, i.r, k); M.paintData(cv, im, i.e.muWater, ww, wl); const v = i.e.v;
    if (!hold) { sl.max = n - 1; sl.value = k; $('[data-r="ww"]').value = ww; $('[data-r="wl"]').value = wl; }
    const pln = i.r.plane === 'coronal' || i.r.plane === 'sagittal', cap = (t) => t[0].toUpperCase() + t.slice(1), at0 = i.e.recons[0], place = !i.r.mpr ? (pln ? cap(i.r.plane) : C.fmtLoc(im.pos, 2)) : `${i.r.name.replace(/^\d+ /, '')}\n${i.r.plane === 'coronal' ? C.fmtSigned(im.pos + (at0.ap || 0), 'A', 'P') : i.r.plane === 'sagittal' ? C.fmtSigned(-im.pos - (at0.rl || 0), 'R', 'L') : i.r.plane === 'axial' ? C.fmtLoc(im.pos, 2) : Math.round(im.pos) + '°'}`;
    ov('tl', `${i.x.patient.name}\nID ${i.x.patient.id}\nEx ${i.x.number}  Se ${i.r.series || i.s.number}\nIm ${k + 1}/${n}`); ov('tr', `${i.s.desc}\n${place}${im.t != null && (v.type === 'Cine' || v.passes > 1 && v.shuttle) ? `\n${im.t.toFixed(1)} s` : ''}`);
    ov('bl', `${v.gsi ? 'GSI 70 keV' : v.kv + ' kV'}  ${Math.round(i.e.params?.ma || 0)} mA\n${C.num(i.r.thk)} mm  ${v.rot} s\n${i.r.kernel || ''}${i.r.asir ? ` SS${i.r.asir}` : ''}${v.tilt ? `\nTilt ${C.fmtSigned(v.tilt, 'S', 'I')}` : ''}${i.r.phase != null ? `\n${i.r.phase} % R-R` : ''}`); ov('br', `WW ${Math.round(ww)}\nWL ${Math.round(wl)}`);
  }
  // on a scout: the slice under the cursor, and the level Smart Prep watches on the AP one
  let over = null; const onScout = () => { const r = cv.getBoundingClientRect(), h = Math.min(r.height, r.width * cv.height / cv.width), w = h * cv.width / cv.height, o = stage.getBoundingClientRect(); return { x: r.left - o.left + (r.width - w) / 2, y: r.top - o.top + (r.height - h) / 2, w, h, top: r.top + (r.height - h) / 2 }; };
  function marks(i) {
    const s = st.exam?.series.find((q) => q.kind === 'rx' && q.prep.on && !q.scanned), mine = i && st.exam && i.x === st.exam && !i.d.lat, lv = mine ? level ?? s?.prep.loc : null, put = (e, mm) => { const f = mm == null || !i ? -1 : (mm - i.d.z0) / i.d.len; e.style.display = f >= 0 && f <= 1 ? 'block' : 'none'; if (f < 0 || f > 1) return; const T = onScout(); e.style.left = T.x + 'px'; e.style.width = T.w + 'px'; e.style.top = T.y + f * T.h + 'px'; e.firstChild.textContent = C.fmtLoc(mm, 0); };
    put($('.cc-img .cc-spl'), lv); put($('.cc-img .cc-hv'), over);
  }
  const report = ({ x, s }) => `<b style="font-size:18px">Dose Report</b><div style="margin-top:8px">${esc(x.patient.name)} &nbsp; ID ${esc(x.patient.id)} &nbsp; Exam ${x.number}<br>${esc(x.protocol.id)} ${esc(x.protocol.name)} &nbsp; ${new Date(x.date).toLocaleString()}</div><table><tr><th>Series</th><th>Type</th><th>Scan range (mm)</th><th>CTDIvol (mGy)</th><th>DLP (mGy·cm)</th><th>Phantom (cm)</th></tr>${s.rows.map((r) => r.d.rows.map((q) => `<tr><td>${r.s}</td><td>${q.v.type}</td><td>${C.fmtLoc(q.v.start)} – ${C.fmtLoc(q.v.end)}</td><td>${q.ctdi.toFixed(2)}</td><td>${q.dlp.toFixed(2)}</td><td>${q.ph === 'head' ? 'Head 16' : 'Body 32'}</td></tr>`).join('') + (r.d.prep ? `<tr><td>${r.s}</td><td>Smart Prep</td><td></td><td>${r.d.prep.ctdi.toFixed(2)}</td><td>${r.d.prep.dlp.toFixed(2)}</td><td></td></tr>` : '')).join('')}<tr><th colspan="4">Total exam DLP</th><th>${s.dlp.toFixed(2)}</th><th></th></tr></table>`;

  /* ---- showing it */
  function draw() {
    el.classList.toggle('show', st.open && M.shown); el.classList.toggle('pop', M.popped); lodge(); if (!M.shown || !st.open) return;
    for (const [t] of TABS) { $(`[data-m="${t}"]`).classList.toggle('on', M.tab === t); pane(t).classList.toggle('on', M.tab === t); }
    $('[data-m="pop"]').textContent = M.popped ? 'Dock' : 'Pop out'; $('[data-m="shut"]').textContent = M.popped ? 'Close' : 'Back to console'; place();
    if (M.tab === 'img') drawImg(); else if (M.tab === 'live') liveDraw();
  }
  // Live: the tube's view of the patient, and beside it the image being made
  function liveDraw() { const sc = st.armed?.kind === 'scout' ? st.armed.s.scouts[st.run?.i] : null, f = document.getElementById(sc ? (sc.plane % 180 ? 'scoutLAT' : 'scoutAP') : 'film'), g = liveCv.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, 1400, 700); g.drawImage(A.feed, 0, 0, 695, 700); if (!f?.width) return; const s = Math.min(695 / f.width, 700 / f.height); g.drawImage(f, 705 + (695 - f.width * s) / 2, (700 - f.height * s) / 2, f.width * s, f.height * s); }
  setInterval(() => { if (st.open && M.shown && M.tab === 'live') liveDraw(); }, 100);
  M.show = (tab, front) => { M.tab = tab; if (front && !M.shown) { M.shown = true; M.auto = true; } A.dirty(); draw(); };
  M.toggle = (on = !M.shown || M.popped) => { if (M.popped) M.dock(); M.shown = on; if (on && M.tab === 'loc' && !b.ct.scoutsReady && list().length) M.tab = 'img'; A.dirty(); draw(); };
  M.popOut = () => { if (M.popped) { M.dock(); M.shown = false; } else { M.popped = M.shown = true; A.root.append(el); const w = Math.min(760, innerWidth * 0.55), h = Math.min(430, innerHeight * 0.55), edge = Math.min(innerWidth, A.fit.getBoundingClientRect().right) - 14; el.style.cssText = `left:${Math.max(0, edge - w)}px;top:24px;width:${w}px;height:${h}px`; } A.dirty(); draw(); requestAnimationFrame(() => b.layoutScouts()); };
  M.dock = () => { if (M.popped) { M.popped = false; el.style.cssText = ''; A.fit.append(el); M.shown = false; } draw(); };
  M.refresh = draw; M.layout = () => { draw(); if (scouts.parentElement !== home.parentElement) b.layoutScouts(); };
  // the console closes: the localizers go back to the bay
  M.away = () => { home.after(scouts); requestAnimationFrame(() => b.layoutScouts()); };
  const itemOf = (j) => list().find((i) => i.e?.id === j.scan && i.r === j.recon);
  M.open = (j) => { const i = itemOf(j); if (!i) return; k = 0; pick(i); M.show('img', true); };
  M.following = (j) => { if (!M.shown || M.tab !== 'img' || !st.open) return; const i = itemOf(j); if (!i || !have(i)) return; if (M.live !== j.id) { M.live = j.id; if (j.slot === 'R1' || j.type === 'Retro' && j.view) pick(i); } if (sel === i.key) { k = have(i) - 1; drawImg(); } };
  M.finished = (j) => { if (j.view) M.open(j); };

  /* ---- its own controls */
  el.addEventListener('click', (e) => { const m = e.target.closest('[data-m]')?.dataset.m, key = e.target.closest('[data-k]')?.dataset.k; if (m) { e.target.blur(); if (m === 'pop') M.popOut(); else if (m === 'shut') { if (M.popped) M.popOut(); else M.toggle(false); } else { M.tab = m; draw(); } } else if (key && e.target.closest('.cc-tree')) { const i = list().find((q) => q.key === key); if (i) { k = 0; pick(i); M.live = null; drawImg(); } } });
  el.addEventListener('input', (e) => { const r = e.target.dataset.r; if (!r) return; hold = true; if (r === 'k') k = +e.target.value; else if (r === 'ww') ww = +e.target.value; else wl = +e.target.value; drawImg(); hold = false; });
  const stage = $('.cv'); stage.addEventListener('wheel', (e) => { e.preventDefault(); k += e.deltaY > 0 ? 1 : -1; drawImg(); }, { passive: false });
  stage.addEventListener('pointerdown', (e) => { const s = { x: e.clientX, y: e.clientY, ww, wl, k }; stage.setPointerCapture(e.pointerId); stage.onpointermove = (ev) => { if (e.button === 2) { ww = Math.max(1, s.ww + (ev.clientX - s.x) * 3); wl = s.wl + (ev.clientY - s.y) * 2; } else k = s.k + Math.round((ev.clientY - s.y) / 6); drawImg(); }; stage.onpointerup = stage.onpointercancel = () => { stage.onpointermove = null; }; }); stage.addEventListener('contextmenu', (e) => e.preventDefault());
  stage.addEventListener('pointermove', (e) => { const i = list().find((q) => q.key === sel); if (!i?.d) { over = null; return; } const T = onScout(), f = (e.clientY - T.top) / T.h; over = f >= 0 && f <= 1 ? i.d.z0 + f * i.d.len : null; marks(i); }); stage.addEventListener('pointerleave', () => { over = null; $('.cc-img .cc-hv').style.display = 'none'; });
  $('.cc-mb').addEventListener('pointerdown', (e) => { if (!M.popped || e.target.closest('button')) return; const r = el.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top, mv = (ev) => { el.style.left = Math.max(0, Math.min(innerWidth - 80, ev.clientX - dx)) + 'px'; el.style.top = Math.max(0, Math.min(innerHeight - 40, ev.clientY - dy)) + 'px'; }, up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); }; addEventListener('pointermove', mv); addEventListener('pointerup', up); });
  new ResizeObserver(() => { if (M.shown && scouts.parentElement === pane('loc')) b.layoutScouts(); }).observe(el);
  new ResizeObserver(() => { if (scouts.parentElement === A.dl) b.layoutScouts(); }).observe(A.dl);
  return M;
}
