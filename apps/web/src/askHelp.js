/* THE ? KEY: press it, then press any button, setting or picture to read what it does. A clear sheet lies
   over the machine while it is on, so nothing under it is pressed; what the pointer is over is outlined if
   there is something to say about it.

   host: the screen the sheet covers; button(): the ? key (it stays live under the sheet, and closes it);
   text: [[selector, title or null (its own label), sentence]], tried in order at each element from the one
   pressed outwards; shown(on): told when it comes and goes. Returns { toggle, off, on() }. */
import './askHelp.css';

const hit = (e, text) => { for (const [sel, title, body] of text) if (e.matches(sel)) return { el: e, title, body }; return null; };
export function lookUp(el, text, host) {
  // a label stands for the box beside it
  const by = hit(el, text) || !el.matches('label,span') ? null : el.nextElementSibling, q = by && (hit(by, text) || [...by.querySelectorAll('input,select,button,textarea')].map((e) => hit(e, text)).find(Boolean)); if (q) return q;
  for (let e = el; e && e !== host.parentElement; e = e.parentElement) { const h = hit(e, text); if (h) return h; }
  // a figure in a table is what its column says
  const td = el.closest('td'), th = td && td.closest('table').querySelector('thead tr')?.children[td.cellIndex], col = th && [th, ...th.querySelectorAll('*')].map((e) => hit(e, text)).find(Boolean);
  return col ? { ...col, el: td } : null;
}
const label = (e) => (e.getAttribute('aria-label') || e.title || e.querySelector('.lb,label,b')?.textContent || e.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 44);

export function makeAsk({ host, button, text, shown = () => {} }) {
  let sheet = null;
  function find(x, y) {
    for (const e of document.elementsFromPoint(x, y)) { if (e === sheet || sheet.contains(e) || !host.contains(e)) continue; if (button()?.contains(e)) return { key: true }; const q = lookUp(e, text, host); if (q) return q; if (e === host) break; }
    return null;
  }
  const put = (box, q) => { const h = sheet.getBoundingClientRect(), k = h.width / sheet.offsetWidth || 1, r = q.el.getBoundingClientRect(); Object.assign(box.style, { left: (r.left - h.left) / k - 3 + 'px', top: (r.top - h.top) / k - 3 + 'px', width: r.width / k + 6 + 'px', height: r.height / k + 6 + 'px' }); box.hidden = false; };
  function on() {
    if (sheet) return; sheet = document.createElement('div'); sheet.className = 'ask'; sheet.innerHTML = '<i hidden></i><i class="sel" hidden></i><div class="ask-card first" role="status"><b>Help</b><p>Press any button or setting to see what it does. Press ? again to finish.</p></div>'; host.append(sheet);
    const [over, sel] = sheet.querySelectorAll('i'), card = sheet.querySelector('.ask-card');
    sheet.addEventListener('pointermove', (e) => { if (e.target.closest('.ask-card')) return; const q = find(e.clientX, e.clientY); sheet.style.cursor = q ? 'help' : 'default'; if (q?.el) put(over, q); else over.hidden = true; });
    sheet.addEventListener('click', (e) => {
      e.stopPropagation(); if (e.target.closest('.ask-card')) return; const q = find(e.clientX, e.clientY); if (!q) return; if (q.key) { off(); return; }
      put(sel, q); card.classList.remove('first'); card.querySelector('b').textContent = q.title || label(q.el) || 'This'; card.querySelector('p').textContent = q.body;
      // beside what was pressed, never over it
      const h = sheet.getBoundingClientRect(), k = h.width / sheet.offsetWidth || 1, r = q.el.getBoundingClientRect(), W = sheet.offsetWidth, H = sheet.offsetHeight, w = card.offsetWidth, c = card.offsetHeight, b = { l: (r.left - h.left) / k, t: (r.top - h.top) / k, r: (r.right - h.left) / k, b: (r.bottom - h.top) / k };
      const x = Math.max(8, Math.min(W - w - 8, (b.l + b.r) / 2 - w / 2)), y = Math.max(8, Math.min(H - c - 8, (b.t + b.b) / 2 - c / 2));
      const [X, Y] = b.b + c + 14 < H ? [x, b.b + 10] : b.t - c - 14 > 0 ? [x, b.t - c - 10] : b.r + w + 14 < W ? [b.r + 10, y] : b.l - w - 14 > 0 ? [b.l - w - 10, y] : [W - w - 12, H - c - 12];
      Object.assign(card.style, { left: X + 'px', top: Y + 'px', right: 'auto', bottom: 'auto', transform: 'none' });
    });
    addEventListener('keydown', esc, true); shown(true);
  }
  const esc = (e) => { if (e.key === 'Escape') off(); else if (e.code !== 'Space' && e.key !== 'Enter' && e.key.toLowerCase() !== 'm') return; e.preventDefault(); e.stopImmediatePropagation(); };      // no scan is started from under it
  function off() { if (!sheet) return; sheet.remove(); sheet = null; removeEventListener('keydown', esc, true); shown(false); }
  return { toggle: () => (sheet ? off() : on()), off, on: () => !!sheet };
}

/* The consoles name every button by what it does (data-a, or data-i for a field), so their help is a table of
   those names: a name covers itself and everything after it ('cl:kv' is the kV of every group). A window is
   found by its title. The longest name is tried first. */
export function byName(names, windows, rest = []) {
  const q = (s) => s.replace(/["\\]/g, '\\$&'), at = (k) => ['a', 'i', 'm', 'h'].flatMap((d) => [`[data-${d}="${q(k)}"]`, `[data-${d}^="${q(k)}:"]`]).join(',');
  return [...Object.entries(names).sort((a, b) => b[0].length - a[0].length).map(([k, [t, s]]) => [at(k), t, s]),
    ...Object.entries(windows).map(([t, s]) => [`[role=dialog][aria-label^="${q(t)}"]`, t, s]),
    ['[role=dialog]', null, 'Answer this window to carry on. OK or Save keeps the change; Cancel leaves things as they were.'], ...rest];
}
