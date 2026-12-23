/* The ECG monitor of the CT room: its own screen, drawn once and shown both on the machine (ctRoom.js) and
   in the panel, and the panel itself: on, the cable to the scanner, the four pads and the impedance check. */
import * as E from './core/ecg.js';

const W = 480, H = 264, NS = 'http://www.w3.org/2000/svg', clamp = (v, a, z) => Math.max(a, Math.min(z, v));
const WORD = { ok: 'OK', high: 'HIGH', swap: 'WRONG SITE', site: 'WRONG SITE', off: 'NO PAD' };

/* o = { state: () => the ECG, rate: () => beats a minute, changed: () => {} } */
export function makeEcgPanel({ $, state, rate, changed }) {
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const g = cv.getContext('2d');
  let testing = 0;                                       // the check is running until then
  const now = () => performance.now() / 1000;
  const X = {
    canvas: cv,
    ready: () => E.ready(state()),
    // what the scanner is sent: null without a good signal
    signal: () => (X.ready() ? { hr: E.rateAt(now(), rate()), rate: rate(), k: E.gain(state()) } : null),
    trace: (c, x, y, w, h, o = {}) => { const s = X.ready(), e = state(); E.drawTrace(c, x, y, w, h, { t: now(), hr: rate(), k: s ? E.gain(e) : null, hum: 0, color: '#38e07a', ...o }); },
    clear() { E.clearPads(state()); testing = 0; render(); changed(); },
    tick, render,
  };
  function screen() {
    const e = state(); g.fillStyle = '#05080a'; g.fillRect(0, 0, W, H); if (!e.on) return;
    const k = E.gain(e), t = now(), mono = '"Barlow Condensed", Arial, sans-serif'; g.textBaseline = 'alphabetic'; g.textAlign = 'left';
    g.fillStyle = '#7fe6a4'; g.font = `600 22px ${mono}`; g.fillText('LEAD II', 14, 28); g.textAlign = 'right'; g.fillStyle = e.linked ? '#8fc7ff' : '#5d6b75'; g.fillText(e.linked ? 'SCANNER' : 'NO SCANNER', W - 14, 28);
    g.textAlign = 'left'; g.fillStyle = '#55e38a'; g.font = `700 66px ${mono}`; g.fillText(k == null || testing ? '--' : String(Math.round(E.rateAt(t, rate()))), 14, 92); g.font = `600 20px ${mono}`; g.fillText('BPM', 92, 92);
    if (testing) { g.fillStyle = '#ffd23e'; g.font = `700 34px ${mono}`; g.textAlign = 'center'; g.fillText('IMPEDANCE CHECK', W / 2, 170); g.fillStyle = '#3a4650'; g.fillRect(90, 192, W - 180, 10); g.fillStyle = '#ffd23e'; g.fillRect(90, 192, (W - 180) * clamp(1 - (testing - t) / 1.6, 0, 1), 10); return; }
    // the four leads: what the last check read
    E.LEADS.forEach((q, i) => { const z = e.z?.find((r) => r.id === q.id), x = 176 + i * 76; g.fillStyle = q.hex; g.strokeStyle = '#8b98a2'; g.lineWidth = 1.5; g.beginPath(); g.arc(x, 62, 8, 0, 7); g.fill(); g.stroke(); g.fillStyle = '#c4ced6'; g.font = `600 20px ${mono}`; g.fillText(q.id, x + 14, 69); g.fillStyle = !z ? '#5d6b75' : z.is === 'ok' ? '#55e38a' : '#ff6b5e'; g.fillText(!z ? '--' : z.kohm == null ? 'OFF' : z.kohm + ' kΩ', x - 8, 93); });
    g.strokeStyle = '#12211a'; g.lineWidth = 1; for (let x = 0; x <= W; x += 24) { g.beginPath(); g.moveTo(x, 108); g.lineTo(x, H); g.stroke(); } for (let y = 108; y <= H; y += 24) { g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
    E.drawTrace(g, 0, 112, W, H - 118, { t, hr: rate(), k, hum: E.noise(e), sec: 4, color: '#55e38a', line: 2.5, marks: k > 0.6 ? '#ffffff' : null });
    if (k == null) { g.fillStyle = '#ff6b5e'; g.font = `700 30px ${mono}`; g.textAlign = 'center'; g.fillText('LEADS OFF', W / 2, 158); }
  }
  let shown = 0;
  function tick() {
    if (testing && now() >= testing) { testing = 0; E.check(state()); render(); changed(); }
    const t = now(); if (t - shown < 1 / 22) return false; shown = t; screen(); const p = $('ecgScreen'); if (p?.offsetParent) p.getContext('2d').drawImage(cv, 0, 0, p.width, p.height); return true;
  }

  /* ---- the panel */
  const root = $('ecgPanel'); if (!root) return X;
  const fig = $('ecgFig'), tray = $('ecgTray'), pads = {}, el = (t, a = {}) => { const n = document.createElementNS(NS, t); for (const k in a) n.setAttribute(k, a[k]); return n; };
  let held = null, drag = null;
  for (const q of E.LEADS) {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'ecg-pad'; b.dataset.lead = q.id; b.style.setProperty('--pad', q.hex); b.title = `${q.color} (${q.id})`; b.setAttribute('aria-label', `${q.color} pad`); b.innerHTML = '<i></i>'; tray.append(b);
    const n = pads[q.id] = el('g', { class: 'pad', 'data-lead': q.id }); n.append(el('circle', { r: 17, class: 'foam' }), el('circle', { r: 8, class: 'snap', fill: q.hex })); fig.append(n);
  }
  const toFig = (e) => { const r = fig.getScreenCTM().inverse(), p = new DOMPoint(e.clientX, e.clientY).matrixTransform(r); return [p.x, p.y]; };
  const lay = (id, x, y) => { const s = state(); if (E.onTrunk(x, y)) E.setPad(s, id, Math.round(x), Math.round(y)); else E.takePad(s, id); held = null; render(); changed(); };
  // drag a pad from the tray, or on the body; or press it and then press the place
  root.addEventListener('pointerdown', (e) => {
    if (!state().on || testing) return; const id = e.target.closest?.('[data-lead]')?.dataset.lead;
    if (id) { e.preventDefault(); drag = { id, x: e.clientX, y: e.clientY, moved: false }; try { root.setPointerCapture(e.pointerId); } catch { /* a synthetic pointer */ } }
    else if (held && e.target.closest?.('#ecgFig')) { const p = toFig(e); lay(held, ...p); }
  });
  root.addEventListener('pointermove', (e) => { if (!drag) return; if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 5) return; drag.moved = true; const [x, y] = toFig(e), n = pads[drag.id]; n.style.display = ''; n.setAttribute('transform', `translate(${x} ${y})`); n.classList.toggle('no', !E.onTrunk(x, y)); });
  const drop = (e) => { if (!drag) return; const d = drag; drag = null; if (d.moved) lay(d.id, ...toFig(e)); else { held = held === d.id ? null : d.id; render(); } };
  root.addEventListener('pointerup', drop); root.addEventListener('pointercancel', () => { drag = null; render(); });
  root.addEventListener('click', (e) => { const f = e.target.closest?.('[data-fresh]')?.dataset.fresh; if (f) { E.freshPad(state(), f); render(); changed(); } });
  $('ecgTab').addEventListener('click', () => { root.classList.toggle('open'); document.body.classList.toggle('lflyout', !!document.querySelector('.ctrst.open:not(#ctrstPanel)')); });
  $('ecgOn').addEventListener('click', () => { const s = state(); s.on = !s.on; s.z = null; testing = 0; held = null; render(); changed(); });
  $('ecgLink').addEventListener('click', () => { const s = state(); s.linked = !s.linked; render(); changed(); });
  $('ecgTest').addEventListener('click', () => { const s = state(); if (!s.on || testing) return; s.z = null; testing = now() + 1.6; render(); changed(); });
  function render() {
    const s = state(), on = s.on; root.classList.toggle('armed', on); root.classList.toggle('dead', !on);
    $('ecgOn').textContent = on ? 'ON' : 'OFF'; $('ecgOn').classList.toggle('on', on); $('ecgOn').setAttribute('aria-pressed', on);
    if (X.ready()) $('ecgTab').dataset.live = 'iodine'; else if (on) $('ecgTab').dataset.live = 'idle'; else delete $('ecgTab').dataset.live;
    $('ecgLink').textContent = s.linked ? 'Connected to scanner' : 'Connect to scanner'; $('ecgLink').classList.toggle('on', s.linked); $('ecgLink').setAttribute('aria-pressed', s.linked);
    $('ecgTest').disabled = !on || !!testing;
    for (const q of E.LEADS) {
      const p = s.pads[q.id], n = pads[q.id], z = s.z?.find((r) => r.id === q.id), t = tray.querySelector(`[data-lead="${q.id}"]`); n.style.display = p ? '' : 'none'; if (p) n.setAttribute('transform', `translate(${p.x} ${p.y})`); n.classList.remove('no'); n.classList.toggle('bad', !!z && z.is !== 'ok'); n.classList.toggle('held', held === q.id);
      t.classList.toggle('gone', !!p); t.classList.toggle('held', held === q.id); t.disabled = !on;
      const r = $('ecg' + q.id); r.className = 'ecg-row' + (z ? (z.is === 'ok' ? ' ok' : ' bad') : ''); r.innerHTML = `<i style="background:${q.hex}"></i><b>${q.color} <small>(${q.id})</small></b><span>${z?.kohm != null ? z.kohm + ' kΩ' : '--'}</span><em>${z ? WORD[z.is] : ''}</em>${z?.is === 'high' ? `<button type="button" data-fresh="${q.id}">New pad</button>` : ''}`;
    }
  }
  render();
  return X;
}
