/* DirectMPR on the vendor console (Auto Apps): reformats made as soon as a recon is finished. The
   windows that set a session up, the session as the scan runs, and Batch Rx, where a reformat that
   was not made by itself is prescribed. The rules and the planes are core/ctConsole.js. */
import { esc, bv } from './ctConsoleScreens.js';

export function makeMPR(A) {
  const { st, b, C } = A, { push, pop, ask, dirty } = A, W = 400;
  const TOP = { x: 250, y: 6, cls: 'lt' };                 // over the top half of the page: the table below stays in sight
  const on = (v) => (v ? 'y' : ''), btn = (t, a, w, o = {}) => bv(t, a, { w, h: 34, f: 14, ...o });

  /* ------------------------------------------------ setting it up */
  // Auto Apps, from the recon tab's cell: i = a group, or 'all'
  function open(i, slot) {
    const s = A.cur(), g = s.groups, k = i === 'all' ? 0 : +i, was = g[k].mpr?.[slot]; if (!C.canReformat(g[k])) { ask('Auto Apps', 'DirectMPR needs a helical or axial group with more than one image.', ['Close']); return; }
    const d = { on: !!was };
    push({ title: 'Auto Apps', w: 560, h: 340, ...TOP, body: () => `<div class="bx" style="margin:16px 20px 0;flex:1;padding:22px">${btn('DirectMPR', 'd.app', 130, { h: 58, c: on(d.on) })}</div>`, foot: () => btn('OK', 'd.ok', 110, { dis: !d.on }) + btn('Cancel', 'd.cancel', 110),
      act: { app: () => { d.on = !d.on; if (!d.on && was) { pop(); apply(s, i, slot, null); } }, ok: () => { pop(); session(s, i, slot); } } });
  }
  function apply(s, i, slot, q) {
    const list = i === 'all' ? s.groups.map((_, k) => k) : [+i];
    for (const k of list) { const v = s.groups[k]; if (v.done) continue; v.mpr = { ...v.mpr }; if (!q || !C.canReformat(v)) delete v.mpr[slot]; else { v.mpr[slot] = C.copy(q); if (i === 'all' && k && C.mprCombines(s.groups, k, slot)) v.mpr[slot] = { session: 'combine', batch: [] }; } }
    A.edited();
  }
  function session(s, i, slot) {
    const g = s.groups, k = i === 'all' ? 0 : +i, was = g[k].mpr?.[slot], q = { session: was?.session || 'off', batch: C.copy(was?.batch || []) }, can = i !== 'all' && k > 0 && C.mprCombines(g, k, slot);
    // a combined group has the protocols of the session it goes on with
    const list = () => (q.session === 'combine' ? C.mprSession(g, k - 1, slot).batch : q.batch), live = () => q.session === 'new';
    const cell = (t, a, w, o) => `<div style="width:${w}px;display:flex;justify-content:center">${btn(t, a, w - 14, { h: 30, f: 13, ...o })}</div>`;
    push({ title: 'DirectMPR', w: 780, h: 366, ...TOP, body: () => { const L = list(); return `<div style="text-align:center;font-weight:700;padding:8px 0 6px">Session Selection</div><div style="display:flex;gap:10px;justify-content:center;padding-bottom:10px;border-bottom:1px solid #8a8fa8;margin:0 16px">${btn('Start<br>New', 'd.s:new', 104, { h: 46, c: on(q.session === 'new') })}${btn('Combine<br>Current', 'd.s:combine', 104, { h: 46, c: on(q.session === 'combine'), dis: !can })}${btn('Off', 'd.s:off', 104, { h: 46, c: on(q.session === 'off') })}</div>
<div style="padding:8px 16px 0;font-size:13px"><div style="display:flex;font-weight:700;text-align:center;padding-bottom:4px"><span style="width:270px;${live() ? '' : 'color:#8a8fa8'}">Batch Protocol</span><span style="width:92px"></span><span style="width:24px"></span>${['Filming', 'Auto Batch', 'Auto Store'].map((t) => `<span style="width:112px">${t}</span>`).join('')}</div>
${Array.from({ length: C.MPR_BATCHES }, (_, n) => { const p = L[n], off = !p || !live(); return `<div style="display:flex;align-items:center;height:32px"><div style="width:270px">${btn(p ? esc(p.name) : 'Unused', `d.pick:${n}`, 258, { h: 29, f: 13, dis: !live() })}</div>${cell('Setup', `d.setup:${n}`, 92, { dis: off })}<span style="width:24px"></span>${['film', 'auto', 'store'].map((f) => cell(p?.[f] ? 'On' : 'Off', `d.t:${f}:${n}`, 112, { dis: off, c: on(p?.[f]) })).join('')}</div>`; }).join('')}</div>`; },
      foot: () => `<span style="flex:1"></span>${btn('OK', 'd.ok', 110)}<span style="flex:1"></span>${btn('Cancel', 'd.cancel', 110)}`,
      act: { s: (x) => { q.session = x; }, pick: () => pick(q), setup: (n) => setup(q.batch[+n]), t: (a) => { const [f, n] = a.split(':'); q.batch[+n][f] = !q.batch[+n][f]; },
        ok: () => { const r = C.reconAt(s, slot).r, first = q.session === 'combine' ? C.mprSession(g, k - 1, slot).first : k, n = q.session === 'off' ? 0 : C.mprMembers(g, first, slot).filter((x) => x < k).reduce((a, x) => a + C.reconImages(g[x], r), 0) + C.reconImages(g[k], r);
          if (n > C.MPR_IMAGES) { ask('DirectMPR', `A session holds at most ${C.MPR_IMAGES} images. This one has ${n}.`, ['Close']); return; }
          pop(); apply(s, i, slot, q.session === 'off' ? null : { session: q.session, batch: q.session === 'new' ? q.batch : [] }); } } });
  }
  // the list: any number of lines, up to the five places, in the order they are picked
  function pick(q) {
    const sel = q.batch.map((p) => p.name);
    push({ title: 'Batch Protocol List', w: 420, h: 420, x: 430, y: 30, cls: 'lt', body: () => `<div class="ls mo" style="margin:14px 18px 0">${C.BATCH.map((p, n) => `<div class="${sel.includes(p.name) ? 'on' : ''}" data-a="d.n:${n}">${esc(p.name)}</div>`).join('')}</div>`, foot: () => `<span style="flex:1"></span>${btn('OK', 'd.ok', 110)}<span style="flex:1"></span>${btn('Cancel', 'd.cancel', 110)}`,
      act: { n: (n) => { const t = C.BATCH[+n].name, i = sel.indexOf(t); if (i >= 0) sel.splice(i, 1); else if (sel.length < C.MPR_BATCHES) sel.push(t); }, ok: () => { pop(); q.batch = sel.map((t) => q.batch.find((p) => p.name === t) || C.mkBatch(t)); } } });
  }
  // Setup: where the reformats are filmed, and how
  function setup(p) {
    const d = { ...p }, pickOne = (list, key, w) => list.map((x) => { const [v, t] = Array.isArray(x) ? x : [x, x]; return btn(t, `d.v:${key}:${v}`, w, { h: 30, f: 13, c: on(String(d[key]) === String(v)) }); }).join(''), row = (t, h) => `<div class="mr"><span class="ml">${t}</span><div style="display:flex;gap:6px;flex-wrap:wrap;flex:1">${h}</div></div>`;
    push({ title: `Filming: ${esc(p.name)}`, w: 520, h: 300, x: 390, y: 60, cls: 'lt', body: () => row('Camera', pickOne(['film1', 'film2', 'paper'], 'camera', 76)) + row('Images per film', pickOne(['1', '4', '6', '9', '12', '20'], 'format', 48)) + row('Copies', pickOne([1, 2, 3], 'copies', 48)) + row('Sheet', pickOne([['new', 'Start New'], ['same', 'Continue Same']], 'sheet', 130)),
      act: { v: (a) => { const [k, v] = a.split(':'); d[k] = k === 'copies' ? +v : v; }, ok: () => { pop(); Object.assign(p, d); } } });
  }

  /* ------------------------------------------------ the sessions as the scan runs */
  // a group's images are in: they join their session. jobs = the recons of this group in the queue
  function stored(s, gi, entry, jobs) {
    for (const r of entry.recons) { const q = C.mprSession(s.groups, gi, r.slot); if (!q) continue;
      let S = st.sessions.find((z) => z.s === s && z.slot === r.slot && z.first === q.first && !z.vol); if (!S) st.sessions.push(S = { s, exam: st.exam, slot: r.slot, first: q.first, batch: C.copy(q.batch), parts: [], jobs: [], rx: [] });
      S.parts.push({ e: entry, r }); S.jobs.push(jobs.find((j) => j.recon === r)); }
  }
  // each tick: a session whose recons are all finished is made into a volume, and its reformats begin
  function tick() {
    if (st.sessions.some((S) => S.vol && !S.parts.every((p) => b.scanOf(p.e.id)))) st.sessions = st.sessions.filter((S) => !S.vol || S.parts.every((p) => b.scanOf(p.e.id)));   // its scan data is gone
    for (const S of st.sessions) {
      if (S.vol || !S.jobs.every((j) => j.status === 'Done' || j.status === 'Failed') || !(S.s.scanned || S.parts.length >= C.mprMembers(S.s.groups, S.first, S.slot).length)) continue;
      S.vol = b.joinScans(S.parts.map((p) => p.e)); const r = S.parts[0].r; S.box = b.outline(S.vol, Math.max(-700, Math.min(300, (r.wl ?? 40) - (r.ww || 400) / 2)));
      for (const p of S.batch) if (p.auto) series(S, p, C.BATCH.find((q) => q.name === p.name)); S.rx = S.batch.filter((p) => !p.auto); S.wait = !!S.rx.length || !S.batch.length; dirty();
    }
    const S = st.sessions.find((q) => q.wait && q.exam === st.exam); if (S && st.open && !st.armed && !st.dialogs.length && !st.edit && A.screenName() === 'rx') batchRx(S);
  }
  // one reformat series: a recon of the first group's scan data, made through the session's whole volume
  function series(S, p, q) {
    const e = S.parts[0].e, r = S.parts[0].r, x = S.exam, plan = C.reformatPlan(q, S.box), n = C.reformatNumber(S.s.number, [...x.series.map((z) => z.number), ...(x.retro || []).map((z) => z.number)]);
    const rec = { id: e.nextReconId++, series: n, name: `${n} ${q.name}`, plane: q.plane, pane: { coronal: 'coronal', sagittal: 'sagittal' }[q.plane] || 'axial', algo: C.RENDER[q.mode], mode: 'Full', thk: q.thk, interval: q.spacing, minThk: r.minThk, kernel: r.kernel, asir: r.asir, ww: r.ww, wl: r.wl, mar: r.mar, subTop: 0, subBot: 1, fov: q.fov || null, at: plan.at, mpr: { from: plan.from, step: plan.step, count: plan.count }, vol: S.vol, computed: false };
    e.recons.push(rec); (x.retro ||= []).push({ number: n, desc: q.name }); const [j] = A.enqueue(e, { number: n, flags: {} }, x, 'DMPR', [rec]);
    A.log(`Series ${n} ${q.name}: ${plan.count} images`, 'DirectMPR'); if (p.film) A.log(`Series ${n} to ${p.camera}, ${p.format} on a film${p.copies > 1 ? `, ${p.copies} copies` : ''}`, 'Filming'); if (p.store) A.log(`Series ${n} archived`, 'Auto Store'); return j;
  }

  /* ------------------------------------------------ Batch Rx: the reformats prescribed by hand */
  function batchRx(S) {
    S.wait = false; if (A.mon.shown && !A.mon.popped) A.mon.toggle(false);
    const list = S.rx.length ? S.rx : S.batch.length ? S.batch : C.BATCH.map((q) => C.mkBatch(q.name)), saved = new Set(), src = S.parts[0].r, v = { k: 0 }; let q, plan, sel = 0, pic = null, loc = null, grab = null;
    const cur = () => list[sel], axis = () => ({ coronal: 'y', sagittal: 'x', axial: 'z' }[q.plane]);
    const view = () => ({ axial: 'coronal', rotate: 'sagittal' }[q.plane] || 'axial'), look = { kernel: src.kernel, asir: src.asir };
    const plot = () => { plan = C.reformatPlan(q, S.box); v.k = Math.min(v.k, plan.count - 1); pic = null; Object.assign(v, { thk: q.thk, spacing: q.spacing, count: plan.count, fov: +((q.fov || S.vol.fovMM) / 10).toFixed(1) }); };
    const load = (n) => { sel = n; q = { ...C.BATCH.find((p) => p.name === cur().name) }; plot(); v.k = Math.floor(plan.count / 2); const mid = view() === 'axial' ? (S.box.z[0] + S.box.z[1]) / 2 : (S.box[view() === 'coronal' ? 'y' : 'x'][0] + S.box[view() === 'coronal' ? 'y' : 'x'][1]) / 2; loc = b.reformat(S.vol, { ...look, plane: view(), thk: 3, algo: 'standard' }, mid); };
    const img = () => (pic ||= b.reformat(S.vol, { ...look, plane: q.plane, thk: q.thk, algo: C.RENDER[q.mode], fov: q.fov, at: plan.at }, plan.from + v.k * plan.step));
    // a place on the localizer, mm to pixels and back; the picture is centred, at one scale both ways
    const zc = () => (S.box.z[0] + S.box.z[1]) / 2, ext = () => S.box.z[1] - S.box.z[0], sc = () => W / Math.max(S.vol.fovMM, view() === 'axial' ? 0 : ext()), H = (y) => W / 2 - y * sc(), Z = (z) => W / 2 + (z - zc()) * sc(), X = (x) => W / 2 + x * sc();
    const fitTo = (g, im, w, h) => { const c = document.createElement('canvas'); A.mon.paintData(c, im, S.vol.muWater, src.ww, src.wl); g.fillStyle = '#000'; g.fillRect(0, 0, W, W); g.imageSmoothingEnabled = true; g.drawImage(c, (W - w) / 2, (W - h) / 2, w, h); };
    const paint = (cv) => { const g = cv.getContext('2d'), F = S.vol.fovMM;
      if (cv.dataset.draw === 'rfmt') { const im = img(), wide = q.plane === 'axial' || q.plane === 'rotate', f = q.fov || F, k = W / Math.max(f, wide ? 0 : ext()); fitTo(g, im, f * k, (wide ? f : ext()) * k); return; }
      fitTo(g, loc, F * sc(), (view() === 'axial' ? F : ext()) * sc()); g.lineWidth = 1;
      const line = (n, main) => { const p = plan.from + n * plan.step; g.strokeStyle = main ? '#f4e7a8' : 'rgba(75,155,224,.75)'; g.lineWidth = main ? 2 : 1; g.beginPath(); if (q.plane === 'rotate') { const a = p * Math.PI / 180, x = H(plan.at[1]), y = W / 2, L = W * 0.46; g.moveTo(x - Math.sin(a) * L, y - Math.cos(a) * L); g.lineTo(x + Math.sin(a) * L, y + Math.cos(a) * L); } else if (q.plane === 'sagittal') { g.moveTo(X(p), 0); g.lineTo(X(p), W); } else { const y = q.plane === 'axial' ? Z(p) : H(p); g.moveTo(0, y); g.lineTo(W, y); } g.stroke(); };
      const every = Math.max(1, Math.round(plan.count / 30)); for (let n = 0; n < plan.count; n += every) line(n); line(0, 1); line(plan.count - 1, 1); g.setLineDash([5, 4]); line(+v.k, 1); g.setLineDash([]); };
    const again = () => { for (const cv of A.scr.querySelectorAll('canvas[data-draw="rfmt"],canvas[data-draw="rloc"]')) paint(cv); const t = A.scr.querySelector('#ccRk'); if (t) t.textContent = `${+v.k + 1} of ${plan.count}`; };
    const num = (k, w = 74) => `<input class="in" data-i="dv:${k}" type="number" step="any" min="0" value="${v[k]}" ${q.plane === 'rotate' && k === 'count' ? 'disabled' : ''} style="width:${w}px">`, tag = (t, h) => `<div style="display:flex;align-items:center;gap:8px"><span style="width:150px">${t}</span>${h}</div>`;
    load(0);
    push({ title: `Direct MPR BatchRx: series ${S.s.number}`, w: 1180, h: 640, x: 50, y: 30, cls: 'lt', val: v, paint, onval: (k) => { if (k === 'k') { v.k = Math.max(0, Math.min(plan.count - 1, Math.round(+v.k) || 0)); pic = null; again(); } },
      val1: (k) => { const n = +v[k]; if (k === 'thk') q.thk = Math.max(src.minThk || 0.625, Math.min(100, n || q.thk)); else if (k === 'fov') q.fov = Math.max(50, Math.min(S.vol.fovMM, n * 10 || S.vol.fovMM)); else if (k === 'spacing') { q.spacing = Math.max(0.5, Math.min(q.plane === 'rotate' ? 90 : 100, n || q.spacing)); if (q.range) delete q.count; } else if (k === 'count') { q.range = [plan.from, plan.from + (plan.count - 1) * plan.step].sort((a, z) => a - z); q.count = Math.max(1, Math.min(C.MPR_IMAGES, Math.round(n) || plan.count)); } else return; plot(); },
      body: () => `<div style="display:flex;gap:16px;padding:12px 16px 0"><div style="display:flex;flex-direction:column;gap:10px;width:300px;font-size:13px"><b>Protocols</b><div class="ls mo" style="height:150px;flex:none">${list.map((p, n) => `<div class="${n === sel ? 'on' : ''}" data-a="d.p:${n}">${saved.has(p.name) ? '✓ ' : ''}${esc(p.name)}</div>`).join('')}</div>${tag('Mode', `<b>${q.plane === 'rotate' ? 'Rotation' : 'Oblique'}</b>`)}<div style="display:flex;gap:6px">${Object.keys(C.RENDER).map((m) => btn(m, `d.m:${m}`, 94, { h: 32, f: 13, c: on(q.mode === m) })).join('')}</div>${tag('Slice Thickness (mm)', num('thk'))}${tag(q.plane === 'rotate' ? 'Angle Between Views (°)' : 'Spacing Between Views (mm)', num('spacing'))}${tag('FOV (cm)', num('fov'))}${tag('Number of Views', num('count'))}</div>
<div style="width:${W}px"><b>Range</b><canvas data-draw="rloc" id="ccRloc" width="${W}" height="${W}" style="display:block;margin-top:6px;touch-action:none;cursor:${q.plane === 'rotate' ? 'default' : 'move'}"></canvas></div><div style="width:${W}px"><div style="display:flex;justify-content:space-between"><b>Preview</b><span id="ccRk">${v.k + 1} of ${plan.count}</span></div><canvas data-draw="rfmt" width="${W}" height="${W}" style="display:block;margin-top:6px"></canvas><input type="range" data-i="dv:k" min="0" max="${plan.count - 1}" value="${v.k}" aria-label="Preview image" style="width:100%;margin-top:8px"></div></div>`,
      foot: () => `${btn('Film', 'd.f:film', 90, { c: on(cur().film) })}${btn('Store', 'd.f:store', 90, { c: on(cur().store) })}<span style="flex:1"></span>${btn('Save', 'd.save', 120)}${btn('Back', 'd.cancel', 120)}`,
      act: { p: (n) => load(+n), m: (m) => { q.mode = m; pic = null; }, f: (k) => { cur()[k] = !cur()[k]; }, save: () => { const p = cur(); series(S, p, q); saved.add(p.name); S.rx = S.rx.filter((z) => z !== p); const n = list.findIndex((z) => !saved.has(z.name)); if (S.batch.length && n < 0) { off(); pop(); A.mon.show('img', true); } else if (n >= 0) load(n); }, cancel: () => { off(); pop(); } } });
    // the two outer lines set the range, anything between them moves it
    const spot = (e) => { const c = document.getElementById('ccRloc')?.getBoundingClientRect(); return c && { x: (e.clientX - c.left) / c.width * W, y: (e.clientY - c.top) / c.height * W }; };
    const mm = (m) => (q.plane === 'sagittal' ? (m.x - W / 2) / sc() : q.plane === 'axial' ? zc() + (m.y - W / 2) / sc() : (W / 2 - m.y) / sc());
    const down = (e) => { if (e.target.id !== 'ccRloc' || q.plane === 'rotate') return; const at = mm(spot(e)), a = plan.from, z = plan.from + (plan.count - 1) * plan.step, near = 18 / sc(); grab = { end: Math.abs(at - a) < near ? 'a' : Math.abs(at - z) < near ? 'z' : 'm', at, r: [a, z] }; };
    const move = (e) => { if (!grab) return; const m = spot(e); if (!m) return; const lim = axis() === 'z' ? S.box.z : [-S.vol.fovMM / 2, S.vol.fovMM / 2], c = (x) => Math.max(lim[0], Math.min(lim[1], x)), at = mm(m); let [a, z] = grab.r; if (grab.end === 'a') a = c(at); else if (grab.end === 'z') z = c(at); else { const d = Math.max(lim[0] - Math.min(a, z), Math.min(lim[1] - Math.max(a, z), at - grab.at)); a += d; z += d; } delete q.count; q.range = [Math.min(a, z), Math.max(a, z)]; plot(); dirty(); };
    const up = () => { grab = null; }, off = () => { A.scr.removeEventListener('pointerdown', down); removeEventListener('pointermove', move); removeEventListener('pointerup', up); }; A.scr.addEventListener('pointerdown', down); addEventListener('pointermove', move); addEventListener('pointerup', up);
  }
  // the Auto Apps cell of a scanned group goes back to its session
  const review = (s, i, slot) => { const q = C.mprSession(s.groups, i === 'all' ? 0 : +i, slot), S = q && st.sessions.find((z) => z.s === s && z.slot === slot && z.first === q.first); if (S?.vol) batchRx(S); };
  return { open, stored, tick, review };
}
