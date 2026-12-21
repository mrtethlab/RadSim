/* ============================================================================
   THE MR WORKERS AND THEIR QUEUE. load(name) gives every worker the volume; ask(job, priority)
   returns a promise of the answer, the highest priority first; drop(tag) forgets what is waiting.
   ============================================================================ */
const N = Math.max(1, Math.min(3, (navigator.hardwareConcurrency || 4) - 2));
let workers = null, queue = [], ids = 0, loaded = null, loading = null; const waiting = new Map();

function pump() {
  for (const w of workers) {
    if (w.busy) continue;
    let best = -1; for (let i = 0; i < queue.length; i++) { const j = queue[i]; if (j.model && j.model !== w.model) continue; if (best < 0 || j.pr > queue[best].pr) best = i; }
    if (best < 0) continue;
    const j = queue.splice(best, 1)[0]; w.busy = j; waiting.set(j.id, j); w.w.postMessage({ ...j.msg, id: j.id });
  }
}
function start() {
  if (workers) return;
  workers = Array.from({ length: N }, () => {
    const w = { w: new Worker(new URL('./mri-worker.js', import.meta.url), { type: 'module' }), busy: null, model: null };
    w.w.onmessage = (e) => { const j = waiting.get(e.data.id); waiting.delete(e.data.id); w.busy = null; if (j) { if (e.data.error) j.no(new Error(e.data.error)); else j.ok(e.data); } pump(); };
    w.w.onerror = (e) => { const j = w.busy; w.busy = null; if (j) { waiting.delete(j.id); j.no(new Error(e.message || 'worker')); } pump(); };
    return w;
  });
}
export function ask(msg, { pr = 0, tag = '', model = loaded && loaded.name } = {}) {
  start(); return new Promise((ok, no) => { queue.push({ id: ++ids, msg, pr, tag, model: msg.kind === 'sound' ? null : model, ok, no }); pump(); });
}
export function drop(tag) { const out = queue.filter((j) => j.tag === tag); queue = queue.filter((j) => j.tag !== tag); for (const j of out) j.no(new Error('dropped')); }
export const waitingFor = (tag) => queue.filter((j) => j.tag === tag).length;

async function unzip(r) {
  if (!r.ok) throw new Error(r.status + ' ' + r.url); const ab = await r.arrayBuffer(), u = new Uint8Array(ab, 0, 2);
  return u[0] === 31 && u[1] === 139 ? new Response(new Blob([ab]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer() : ab;
}
export function load(name) {
  if (loaded && loaded.name === name) return Promise.resolve(loaded);
  if (loading && loading.name === name) return loading.p;
  start();
  const p = (async () => {
    const base = `${import.meta.env.BASE_URL}models/${name}/`, j = await fetch(base + name + '.mr.json').then((r) => { if (!r.ok) throw new Error(r.status + ' ' + name); return r.json(); });
    const [v, b] = await Promise.all([fetch(base + j.volume).then(unzip), j.b0map ? fetch(base + j.b0map.file).then((r) => r.arrayBuffer()) : null]);
    if (!loading || loading.name !== name) throw new Error('superseded');
    const { landmarks, discs, title, source, notice } = j;
    for (const w of workers) {
      const vol = { data: new Uint8Array(v.slice(0)), dims: j.dims, spacing: j.spacing, origin: j.origin, codes: j.codes, b0map: b ? { ...j.b0map, data: new Int8Array(b.slice(0)) } : null };
      w.w.postMessage({ kind: 'volume', vol, id: 0 }, [vol.data.buffer]); w.model = name;
    }
    loaded = { name, dims: j.dims, spacing: j.spacing, origin: j.origin, landmarks, discs, title, source, notice }; loading = null; pump(); return loaded;
  })();
  loading = { name, p }; p.catch(() => { if (loading && loading.name === name) loading = null; });
  return p;
}
/* Leaving the room: the workers and their volumes go. */
export function stop() { if (!workers) return; for (const w of workers) w.w.terminate(); workers = null; for (const j of [...queue, ...waiting.values()]) j.no(new Error('dropped')); queue = []; waiting.clear(); loaded = null; loading = null; }
