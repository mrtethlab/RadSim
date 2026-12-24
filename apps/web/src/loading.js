/* THE LOADING SCREEN. While a scene or a model is on its way the whole screen is blurred, with a ring, what
   is loading and, where the size is known, how far it has come. One screen for the whole app, whoever asks:

     const job = begin('Loading the arm');  job.progress(0.4);  job.done();
     during('Loading the CT room', import('./ctRoom.js'));          // for as long as a promise takes
     await opening('Opening CT', () => applyMode('ct'));            // shown first, then the work that blocks

   Several jobs overlap (a room and its patient): the screen stays up until the last is done, and says the
   newest. A job over in a blink shows nothing; one that is shown stays long enough to be read. It goes only
   when the scene behind it has been drawn, since a new room's first picture is itself a halt.
   (The ring turns by a transform alone, which the browser goes on turning while the page is busy.) */

export const WAIT = 140, LEAST = 420;      // ms: before it shows, and that it then stays at least

// the count of what is loading, apart from the page it is shown on
export function tally({ show, hide, say, painted = (f) => f(), later = (f, ms) => setTimeout(f, ms), stop = (h) => clearTimeout(h), now = () => performance.now() }) {
  const jobs = new Set(); let timer = null, up = false, since = 0, turn = 0;
  const newest = () => [...jobs].pop();
  const tell = () => { const j = newest(); if (j && up) say(j.label, j.k); };
  const raise = () => { stop(timer); timer = null; if (!up) { up = true; since = now(); show(); } tell(); };
  function settle() {
    if (jobs.size) return tell();
    stop(timer); timer = null; if (!up) return;
    const mine = ++turn;                   // (a job begun meanwhile keeps the screen up)
    painted(() => later(() => { if (mine === turn && !jobs.size && up) { up = false; hide(); } }, Math.max(0, since + LEAST - now())));
  }
  return {
    begin(label, { at = 'soon' } = {}) {
      const j = { label, k: null }; jobs.add(j); turn++;
      if (up || at === 'once') raise(); else if (timer == null) timer = later(raise, WAIT);
      return { progress: (k) => { if (jobs.has(j)) { j.k = Math.max(0, Math.min(1, k)); if (j === newest()) tell(); } }, done: () => { if (jobs.delete(j)) settle(); } };
    },
    get up() { return up; }, get count() { return jobs.size; },
  };
}

/* ---------------------------------------------------------------- on the page */
const has = typeof document !== 'undefined', el = (id) => (has ? document.getElementById(id) : null);
// after the picture behind has been drawn twice, or a quarter of a second where nothing is being drawn (a hidden tab)
const painted = (f) => {
  let done = false; const go = () => { if (!done) { done = true; f(); } };
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => requestAnimationFrame(go)); setTimeout(go, 250);
};
const screen = tally({
  painted,
  show() { const v = el('veil'); if (v) { v.classList.add('on'); v.setAttribute('aria-busy', 'true'); } },
  hide() { const v = el('veil'); if (v) { v.classList.remove('on', 'known'); v.removeAttribute('aria-busy'); } },
  say(label, k) {
    const v = el('veil'), t = el('veilText'), b = el('veilBar'); if (!v) return;
    if (t && t.textContent !== label) t.textContent = label;
    v.classList.toggle('known', k != null); if (b && k != null) b.style.transform = `scaleX(${k.toFixed(3)})`;
  },
});
export const begin = (label, o) => (has ? screen.begin(label, o) : { progress() {}, done() {} });
export function during(label, promise, o) {
  const j = begin(label, o); return Promise.resolve(promise).finally(j.done);
}
/* Work that blocks the page (a room built, a mode laid out): the screen first, drawn, then the work. */
export function opening(label, work) {
  const j = begin(label, { at: 'once' });
  return new Promise((ok, no) => painted(() => { try { Promise.resolve(work()).then(ok, no).finally(j.done); } catch (e) { j.done(); no(e); } }));
}
/* The page itself: index.html draws the screen over the menu until the app has started. */
export const started = () => el('veil')?.classList.remove('boot');

if (typeof window !== 'undefined' && import.meta.env?.DEV) window.radsimLoading = { begin, during, opening, state: () => ({ up: screen.up, count: screen.count }) };
