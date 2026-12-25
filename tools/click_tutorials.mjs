/* THE TUTORIALS, CLICKED THROUGH. Every tutorial is walked from its button on the home page to its closing
   card with the browser's own mouse, wheel and keyboard, at places on the screen, as a learner would. The
   page is only ever read: nothing is set by script, so whatever stops a learner stops this too (a control
   under the dim sheet, under the card, off the screen, not there).

     npm run dev                                   (in another window)
     node tools/click_tutorials.mjs                all of them, at 1440 x 860
     node tools/click_tutorials.mjs console mri    some of them
     options: --size 1280x720   --at 4 (the step to start at, by NEXT)   --to 9 (the last)   --jobs 3   --shots <folder>   --url <address>

   It needs Edge or Chrome, and installs nothing: it speaks to the browser over its debugging port. */
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ACTS } from './click_tutorials_acts.mjs';

const arg = process.argv.slice(2), opt = (k, d) => { const i = arg.indexOf('--' + k); if (i < 0) return d; return arg.splice(i, 2)[1]; };
const [W, H] = opt('size', '1440x860').split('x').map(Number), START = +opt('at', 0), TO = +opt('to', 999), JOBS = +opt('jobs', 3), SHOTS = opt('shots', ''), URL_ = opt('url', 'http://localhost:5173/'), PHONE = W < 700;
const ALL = { xray: 'XRAY', ct: 'CT', console: 'CONSOLE', console2: 'CONSOLE2', ecg: 'ECG', contrast: 'CONTRAST', editor: 'EDITOR', barium: 'BARIUM', fluoro: 'FLUORO', iv: 'IV', mammo: 'MAMMO', us: 'US', dxa: 'DXA', mri: 'MRI' };
const odd = arg.filter((a) => !ALL[a]), todo = arg.length ? arg : Object.keys(ALL);
if (odd.length) { console.error(`no such tutorial: ${odd.join(', ')} (there are ${Object.keys(ALL).join(', ')})`); process.exit(2); }
const LIST = !!process.env.LIST;                      // say what else was lit where a goal was not met
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

/* ---- the browser ---- */
const EXE = [process.env.BROWSER, 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find((p) => p && existsSync(p));
if (!EXE) { console.error('No Edge or Chrome found. Set BROWSER to one.'); process.exit(2); }
const profile = mkdtempSync(join(tmpdir(), 'radsim-tut-'));
const browser = spawn(EXE, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, `--window-size=${W},${H}`, '--no-first-run', '--no-default-browser-check', '--mute-audio',
  '--disable-renderer-backgrounding', '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows', '--disable-extensions', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
const wsUrl = await new Promise((ok, no) => { let s = ''; browser.stderr.on('data', (d) => { s += d; const m = s.match(/ws:\/\/\S+/); if (m) ok(m[0]); }); setTimeout(() => no(new Error('The browser did not start')), 20000); });
const sock = new WebSocket(wsUrl), wait = new Map(), ears = new Set(); let seq = 0;
await new Promise((r) => { sock.onopen = r; });
sock.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && wait.has(m.id)) { const [ok, no] = wait.get(m.id); wait.delete(m.id); m.error ? no(new Error(m.error.message)) : ok(m.result); } else for (const f of ears) f(m); };
const send = (method, params = {}, sessionId) => new Promise((ok, no) => { const id = ++seq; wait.set(id, [ok, no]); sock.send(JSON.stringify({ id, method, params, sessionId })); });

/* ---- a pair of eyes and a hand on one page ---- */
async function openPage() {
  const { browserContextId } = await send('Target.createBrowserContext');
  const { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId, width: W, height: H });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  const cdp = (m, p) => send(m, p, sessionId), errors = [];
  ears.add((m) => { if (m.sessionId === sessionId && m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description?.split('\n').slice(0, 4).map((l) => l.trim()).join(' < ') || m.params.exceptionDetails.text); });
  await cdp('Page.enable'); await cdp('Runtime.enable');
  await cdp('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: PHONE });
  if (PHONE) { await cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 }); await cdp('Emulation.setUserAgentOverride', { userAgent: 'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36' }); }
  const read = async (f, ...a) => { const r = await cdp('Runtime.evaluate', { expression: `(${f})(...${JSON.stringify(a)})`, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
  let at = [W / 2, H / 2];
  const mouse = (type, x, y, more = {}) => cdp('Input.dispatchMouseEvent', { type, x, y, button: 'none', ...more });
  const P = {
    cdp, read, errors, phone: PHONE,
    async move(x, y, n = 5) { const [a, b] = at; for (let i = 1; i <= n; i++) await mouse('mouseMoved', a + (x - a) * i / n, b + (y - b) * i / n); at = [x, y]; },
    async press(x, y) { if (PHONE) return P.touch('touchStart', x, y); await P.move(x, y); await mouse('mousePressed', x, y, { button: 'left', buttons: 1, clickCount: 1 }); },
    async lift(x, y) { if (PHONE) return P.touch('touchEnd'); await mouse('mouseReleased', x, y, { button: 'left', buttons: 0, clickCount: 1 }); },
    touch: (type, x, y) => cdp('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] }),
    async tap(x, y) { await P.press(x, y); await sleep(40); await P.lift(x, y); },
    async drag(x0, y0, x1, y1, { n = 14, hold = 0 } = {}) { await P.press(x0, y0); for (let i = 1; i <= n; i++) { const x = x0 + (x1 - x0) * i / n, y = y0 + (y1 - y0) * i / n; if (PHONE) await P.touch('touchMove', x, y); else await mouse('mouseMoved', x, y, { button: 'left', buttons: 1 }); await sleep(16); } if (hold) await sleep(hold); await P.lift(x1, y1); at = [x1, y1]; },
    async wheel(x, y, dy) { await P.move(x, y); await mouse('mouseWheel', x, y, { deltaX: 0, deltaY: dy }); await sleep(120); },
    async key(key, { hold = 30, text } = {}) { const code = key === ' ' ? 'Space' : key.length === 1 ? 'Key' + key.toUpperCase() : key, vk = { ArrowDown: 40, ArrowUp: 38, ArrowLeft: 37, ArrowRight: 39, Enter: 13, Escape: 27, Tab: 9, Backspace: 8, Home: 36, End: 35, ' ': 32 }[key] ?? key.toUpperCase().charCodeAt(0); const t = text ?? (key === 'Enter' ? '\r' : key.length === 1 ? key : undefined); await cdp('Input.dispatchKeyEvent', { type: t ? 'keyDown' : 'rawKeyDown', key, code, windowsVirtualKeyCode: vk, text: t }); await sleep(hold); await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: vk }); },
    async write(s) { for (const c of s) await P.key(c, { hold: 5 }); },
    async shot(name) { if (!SHOTS) return; const { data } = await cdp('Page.captureScreenshot', { format: 'jpeg', quality: 70 }); writeFileSync(join(SHOTS, name.replace(/[^\w.-]+/g, '_') + '.jpg'), Buffer.from(data, 'base64')); },
    /* Where something is, and what a press there would really hit. `has`: part of its text; `nth`: which one. */
    look: (sel, o = {}) => read((sel, { has, nth = 0, fx = 0.5, fy = 0.5, lit = false } = {}) => {
      const seen = (e) => { const q = e.getBoundingClientRect(); return q.width > 0 && q.height > 0 && getComputedStyle(e).visibility !== 'hidden'; };
      const all = [...document.querySelectorAll(sel)].filter((e) => seen(e) && (!has || (e.textContent + ' ' + (e.title || '') + ' ' + (e.getAttribute('aria-label') || '')).toLowerCase().includes(has.toLowerCase())));
      const e = all[nth]; if (!e) return { none: true, sel, has };
      const q = e.getBoundingClientRect(), x = q.left + q.width * fx, y = q.top + q.height * fy, off = x < 0 || y < 0 || x > innerWidth || y > innerHeight;
      const hit = off ? null : document.elementFromPoint(x, y), reach = !!hit && (hit === e || e.contains(hit) || hit.contains(e) && !hit.closest('#tutBlock, #tutCard'));
      const name = (h) => h ? (h.id ? '#' + h.id : h.closest('#tutCard') ? 'the tutorial card' : h.closest('#tutBlock') ? '#tutBlock (outside what is lit)' : h.tagName.toLowerCase() + '.' + String(h.className.baseVal ?? h.className).split(' ').slice(0, 2).join('.')) : 'nothing';
      return { x, y, w: q.width, h: q.height, off, reach, by: off ? 'off the screen' : reach ? '' : name(hit), tag: e.tagName, type: e.type || '', disabled: !!e.disabled || e.getAttribute('aria-disabled') === 'true', text: e.textContent.trim().slice(0, 40), min: +e.min, max: +e.max, value: e.value, sel };
    }, sel, o),
    /* Bring something onto the screen by the wheel over the column it is in; true once a press would reach it. */
    async reach(sel, o = {}) {
      let v = await P.look(sel, o);
      if (/veil/.test(v.by || '')) { await P.until(() => !document.querySelector('#veil.on'), 60000); await sleep(300); v = await P.look(sel, o); }      // (loading: wait, as anyone would)
      // (the dimming follows what opens a moment later: a person's reaction time, no more)
      for (let i = 0; i < 12 && !v.none && !v.reach && /tutBlock/.test(v.by || ''); i++) { await sleep(200); v = await P.look(sel, o); }
      // (on a phone the card lies along the bottom: "Hide text" folds it away)
      const fold = async () => { if (!PHONE || !/tutorial card|#tut(?!Block)/.test(v.by || '') || await read(() => document.getElementById('tutCard').classList.contains('small'))) return; const b = await P.look('#tutFold'); if (b.reach) { await P.tap(b.x, b.y); await sleep(260); v = await P.look(sel, o); } };
      await fold();
      for (let i = 0; i < 14 && !v.none && !v.reach; i++) {
        const c = await read((sel, { has, nth = 0 }) => { const all = [...document.querySelectorAll(sel)].filter((e) => { const q = e.getBoundingClientRect(); return q.width && q.height && (!has || e.textContent.toLowerCase().includes(has.toLowerCase())); }); const e = all[nth]; let p = e?.parentElement; while (p && !(p.scrollHeight > p.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(p).overflowY))) p = p.parentElement; if (!p) return null; const q = p.getBoundingClientRect(), r = e.getBoundingClientRect(), t = Math.max(0, q.top), k = document.getElementById('tutCard').getBoundingClientRect(), b = Math.min(innerHeight, q.bottom, k.height && k.width > 0.8 * innerWidth && k.top > 200 ? k.top : 1e9); if (r.top >= t && r.bottom <= b) return null;
          // a point of the column where the wheel is not on the card or the sheet
          for (let fy = 0.5; fy < 0.98; fy += 0.08) for (const y of [t + (b - t) * fy, t + (b - t) * (1 - fy)]) for (const fx of [0.5, 0.15, 0.85, 0.97]) { const x = q.left + q.width * fx, h = document.elementFromPoint(x, y); if (h && p.contains(h)) return { x, y, dy: r.top < t ? -120 : 120 }; } return { stuck: true }; }, sel, o);
        if (!c || c.stuck) break; if (PHONE) { await P.drag(c.x, c.y, c.x, c.y - c.dy, { n: 8 }); await sleep(120); } else await P.wheel(c.x, c.y, c.dy); v = await P.look(sel, o); await fold();
      }
      return v;
    },
    async click(sel, o = {}) { const v = await P.reach(sel, o); if (v.none) throw new Error(`nothing on screen for ${sel}${o.has ? ` "${o.has}"` : ''}`); if (!v.reach) throw new Error(`${sel}${o.has ? ` "${o.has}"` : ''} (${v.text || v.type}) cannot be clicked: ${v.by} is in the way`); if (v.disabled) throw new Error(`${sel} (${v.text}) is disabled`); await P.tap(v.x, v.y); await P.settle(o.wait ?? 40); return v; },
    // a slider, dragged from where its handle is
    async slide(sel, to = null, o = {}) { const v = await P.reach(sel, o); if (v.none || !v.reach) throw new Error(`${sel} cannot be dragged: ${v.none ? 'not there' : v.by}`); const f = (+v.value - v.min) / ((v.max - v.min) || 1), left = v.x - v.w / 2 + 8, w = v.w - 16, g = to ?? (f > 0.55 ? f - 0.3 : f + 0.3); await P.drag(left + w * f, v.y, left + w * Math.max(0, Math.min(1, g)), v.y); await sleep(160); },
    async choose(sel, by = 1, o = {}) { await P.click(sel, { ...o, wait: 220 }); for (let i = 0; i < Math.abs(by); i++) await P.key(by > 0 ? 'ArrowDown' : 'ArrowUp'); await P.key('Enter'); await sleep(200); },
    // a list, opened by a press and moved through with the arrow keys to the line that says `has`
    async pick(sel, has, o = {}) { const n = await read((sel, has) => { const e = [...document.querySelectorAll(sel)].find((e) => e.getClientRects().length); if (!e) return null; const on = [...e.options].filter((q) => !q.disabled), k = on.findIndex((q) => q.textContent.toLowerCase().startsWith(has.toLowerCase())), j = k < 0 ? on.findIndex((q) => q.textContent.toLowerCase().includes(has.toLowerCase())) : k; return [j, on.indexOf(e.selectedOptions[0])]; }, sel, has); if (!n || n[0] < 0) throw new Error(`${sel} has no line "${has}"`); await P.choose(sel, n[0] - n[1], o); },
    async type(sel, text, o = {}) { const v = await P.click(sel, o); await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: v.x, y: v.y, button: 'left', buttons: 1, clickCount: 3 }); await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: v.x, y: v.y, button: 'left', clickCount: 3 }); await P.write(text); await P.key('Enter'); await sleep(200); },
    // the page has drawn what the last press did, the goal has been looked at since, no loading screen is up
    settle: async (ms = 300) => { await cdp('Runtime.evaluate', { expression: `new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, ${ms}))))`, awaitPromise: true }).catch(() => 0); await P.until(() => { const v = document.getElementById('veil'); return !v || getComputedStyle(v).display === 'none' || getComputedStyle(v).pointerEvents === 'none' || +getComputedStyle(v).opacity < 0.05; }, 60000); },
    until: async (f, ms = 8000, ...a) => { const t = Date.now(); let v; while (!(v = await read(f, ...a))) { if (Date.now() - t > ms) return false; await sleep(120); } return v; },
    met: (ms = 1500) => P.until(() => !!document.querySelector('#tutGoal.met'), ms),
    close: () => send('Target.closeTarget', { targetId }),
  };
  return P;
}

const card = (P) => P.read(() => { const c = document.getElementById('tutCard'), n = c?.querySelector('.tut-n')?.textContent || ''; if (!c || getComputedStyle(c).display === 'none' || !document.body.classList.contains('tut-on')) return null; const m = n.match(/(\d+) \/ (\d+)/); return { i: m ? +m[1] : 0, of: m ? +m[2] : 0, end: /DONE/.test(n), title: c.querySelector('.tut-t')?.textContent, goal: c.querySelector('#tutGoal')?.textContent.replace(/^\W+/, '') || '', met: !!c.querySelector('#tutGoal.met'), pending: c.querySelector('.tut-pending')?.textContent || '', next: c.querySelector('#tutNext2')?.textContent, ready: !c.querySelector('#tutNext2')?.disabled }; });
// what the step lights that can be used, in the order the page has it
const usable = (P) => P.read(() => {
  const rings = [...document.querySelectorAll('.tut-ring')].filter((d) => d.style.display !== 'none').map((d) => d.getBoundingClientRect()), out = [];
  document.querySelectorAll('[data-robot]').forEach((e) => { delete e.dataset.robot; });
  for (const e of document.querySelectorAll('button, select, input, [role=button], [data-a], a[href], summary')) { if (e.closest('#homeBtn, .modebar, #modeSeg')) continue;
    const q = e.getBoundingClientRect(); if (!q.width || !q.height || e.disabled || e.closest('#tutCard')) continue; const x = q.left + q.width / 2, y = q.top + q.height / 2;
    if (!rings.some((r) => x > r.left && x < r.right && y > r.top && y < r.bottom)) continue; const h = document.elementFromPoint(x, y); if (!h || !(h === e || e.contains(h))) continue;
    e.dataset.robot = out.length; out.push({ k: out.length, tag: e.tagName, type: e.type, on: /\bon\b|active|sel/.test(e.className), text: e.textContent.trim().slice(0, 24) });
  } return out.slice(0, 40);
});
async function anything(P) {                       // a step with nothing written for it: use what is lit until its goal is met
  const tried = [];
  for (const u of await usable(P)) {
    const s = `[data-robot="${u.k}"]`; if (u.on || u.type === 'file' || u.type === 'text' || /^(exit|cancel|close|quit)$/i.test(u.text)) continue; tried.push(u.text || u.type);
    try { if (u.type === 'range') await P.slide(s); else if (u.tag === 'SELECT') { await P.choose(s, 1); if (!await P.met(500)) await P.choose(s, -1); } else if (u.type === 'number') { await P.click(s); await P.key('ArrowUp'); } else await P.click(s); } catch { continue; }
    await P.settle(); if (await P.met(300)) return tried;
  }
  return tried;
}
/* What a learner would call broken about a step as it stands: the card over what it points at, a lit
   control out of sight, a card that cannot be got past. */
const faults = (P) => P.read((phone) => {
  const out = [], c = document.getElementById('tutCard').getBoundingClientRect(), n = document.getElementById('tutNext2')?.getBoundingClientRect();
  if (n) { const h = document.elementFromPoint(n.left + n.width / 2, n.top + n.height / 2); if (h?.id !== 'tutNext2') out.push('Next cannot be pressed'); }
  const rings = [...document.querySelectorAll('.tut-ring')].filter((d) => d.style.display !== 'none').map((d) => d.getBoundingClientRect());
  for (const r of rings) { const w = Math.min(r.right, c.right) - Math.max(r.left, c.left), h = Math.min(r.bottom, c.bottom) - Math.max(r.top, c.top); if (!phone && w > 8 && h > 8 && w * h > 0.03 * r.width * r.height) out.push(`the card covers ${Math.round(100 * w * h / (r.width * r.height))}% of what is lit`); }
  // (a phone shows the first of several and the rest is scrolled to; a window has to show them all)
  const off = rings.filter((r) => r.top > innerHeight - 8 || r.bottom < 8 || r.left > innerWidth - 8 || r.right < 8).length;
  if (off && (!phone || off === rings.length)) out.push('what is lit is off the screen');
  if (!rings.length && !document.querySelector('.tut-pending')) out.push('nothing is lit'); return out;
}, PHONE);

async function walk(name) {
  const P = await openPage(), log = [], t0 = Date.now(), say = (k, s) => { log.push([k, s]); if (k !== '✔' || process.env.ALL) console.log(`${k} ${name} ${s}`); };
  try {
    await P.cdp('Page.navigate', { url: URL_ }); await P.until(() => document.readyState === 'complete' && !document.getElementById('veil')?.classList.contains('boot'), 40000); await sleep(400);
    const vendor = { console: 'Electrons', console2: 'Cannon' }[name], b = `#homeScreen .hc-tut[data-tut="${vendor ? 'vendor' : name}"]`; await P.read((b) => document.querySelector(b)?.scrollIntoView({ block: 'center' }), b); await sleep(200);
    if (!(await P.read((b) => !!document.querySelector(b), b))) { say('✖', `no such tutorial at ${URL_}`); return { name, log, bad: 1, n: 0 }; }
    await P.click(b); if (vendor) { await sleep(300); await P.click('.tut-ask [data-go]', { has: vendor }); }
    if (!await P.until(() => /1 \//.test(document.querySelector('#tutCard .tut-n')?.textContent || '') && document.body.classList.contains('tut-on'), 60000)) throw new Error('the tutorial did not open');
    let c = await card(P), n = 0;
    while (c && !c.end && c.i <= Math.min(c.of, TO)) {
      // (a step being set up has its Next off)
      await P.until(() => { const b = document.getElementById('tutNext2'); return !b || (!b.disabled && b.textContent !== 'One moment'); }, 90000); await sleep(c.i === 1 ? 900 : 450); c = await card(P); if (!c || c.end) break;
      const key = `${c.i} ${c.title}`; n++;
      if (c.i > START) {
        // (a patient the step has asked for is still coming: anyone would wait for the loading screen to go)
        await P.until(() => !document.querySelector('#veil.on'), 60000);
        await P.settle(0); const f = await faults(P); if (c.pending) f.push(`says: ${c.pending.replace(/^\W+/, '')}`); const act = ACTS[name]?.[c.title]; let how = '';
        await P.shot(`${name}-${String(c.i).padStart(2, '0')}-a`);
        if (c.goal && !c.met) {
          try { if (act) { await act(P); how = 'as told'; } else how = 'used ' + (await anything(P)).slice(0, 6).join(', '); } catch (e) { f.push(e.message); }
          await P.settle(); const now = await card(P); if (now && now.i === c.i && !now.met && !await P.met(act ? 5000 : 1500)) { f.push(`GOAL NOT MET (${c.goal})`); if (LIST) f.push('lit: ' + (await usable(P)).map((u) => u.text || u.type || u.tag).join(' | ')); }
        } else if (c.goal) f.push('the goal was met before anything was done');
        await P.shot(`${name}-${String(c.i).padStart(2, '0')}-b`);
        say(f.length ? '✖' : '✔', `${key}${how ? `  [${how}]` : ''}${f.length ? '\n        ' + f.join('\n        ') : ''}`);
      }
      const before = c.i, now = await card(P); if (!now) { say('✖', `${key}: the tutorial closed`); break; }
      if (now.i === before && !now.end) { try { await P.click('#tutNext2', { wait: 60 }); } catch (e) { say('✖', `${key}: ${e.message}`); break; } }
      if (!await P.until((b) => { const n = document.querySelector('#tutCard .tut-n')?.textContent || ''; return /DONE/.test(n) || +n.split('/')[0] !== b; }, 60000, before)) { say('✖', `${key}: Next did nothing`); break; }
      c = await card(P);
    }
    if (c?.end) { await P.shot(`${name}-end`); await P.click('#tutExitEnd'); if (!await P.until(() => document.body.classList.contains('mode-home') || getComputedStyle(document.getElementById('homeScreen')).display !== 'none', 8000)) say('✖', 'closing it did not go back to the menu'); }
    else if (TO === 999) say('✖', 'the closing card was not reached');
    for (const e of [...new Set(P.errors)]) say('✖', 'error: ' + e);
    return { name, log, n, bad: log.filter((l) => l[0] === '✖').length, s: (Date.now() - t0) / 1000 };
  } catch (e) { say('✖', e.message); await P.shot(`${name}-stop`).catch(() => 0); return { name, log, n: 0, bad: log.filter((l) => l[0] === '✖').length, s: (Date.now() - t0) / 1000 }; } finally { await P.close().catch(() => 0); }
}

let bad = 0, done = 0; const queue = [...todo];
const gone = () => new Promise((r) => { if (browser.exitCode != null) r(); else { browser.once('exit', r); setTimeout(r, 4000); } });
await Promise.all(Array.from({ length: Math.min(JOBS, queue.length) }, async () => { while (queue.length) { const r = await walk(queue.shift()); bad += r.bad; done += r.n; console.log(`== ${r.name}: ${r.n} steps, ${r.bad} at fault, ${r.s?.toFixed(0) ?? 0} s`); } }));
await send('Browser.close').catch(() => 0); await gone();
try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* (still held for a moment on Windows) */ }
// (a run that opened nothing has shown nothing: it fails too)
console.log(`\n${bad ? bad + ' steps at fault' : done ? `every step can be done (${done})` : 'NOTHING WAS CHECKED'}`); process.exit(bad || !done ? 1 : 0);
