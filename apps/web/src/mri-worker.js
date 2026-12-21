/* ============================================================================
   MR IMAGE WORKER: one slice, one picture (core/mrRecon.js), off the main thread.
   Each worker keeps one volume. A slice takes a few tenths of a second, so mriEngine.js runs two or
   three of these. Pictures go back as 16-bit integers with a scale, and are transferred.
   ============================================================================ */
import { simulateSlice } from './core/mrRecon.js';
import { signalTable, derive } from './core/mrSequence.js';
import { gdAt } from './core/mrTissue.js';
import { ctSlice } from './core/mrAsCT.js';
import { render, coldHead } from './core/mrSound.js';

let vol = null, tab = { key: '', T: null };
const u16 = (im) => { let m = 1e-9; for (let i = 0; i < im.length; i++) if (im[i] > m) m = im[i]; const k = 65000 / m, o = new Uint16Array(im.length); for (let i = 0; i < o.length; i++) o[i] = im[i] * k; return { u: o, k: 1 / k }; };

self.onmessage = (e) => {
  const m = e.data;
  try {
    if (m.kind === 'volume') { vol = m.vol; tab.key = ''; self.postMessage({ id: m.id }); return; }
    if (m.kind === 'sound') { const s = m.p ? render(m.p, m.b0) : coldHead(); self.postMessage({ id: m.id, ...s }, [s.data.buffer]); return; }
    if (m.kind === 'ct') { const h = ctSlice(vol, m.geom, m.fov, m.n, { thk: m.thk }), o = Int16Array.from(h); self.postMessage({ id: m.id, hu: o, n: m.n }, [o.buffer]); return; }
    const { p, b0, geom, opt } = m, d = derive(p, b0), key = JSON.stringify([p, b0, opt.gd]);
    if (tab.key !== key) tab = { key, T: signalTable(p, b0, vol.codes, { cp: opt.gd == null ? 0 : gdAt(opt.gd), d }) };
    const r = simulateSlice(vol, geom, p, b0, { ...opt, d, table: tab.T }), images = r.images.map(u16), k = r.k ? new Uint8Array(r.k) : null;
    self.postMessage({ id: m.id, images, n: r.n, px: r.px, sigma: r.sigma, thumb: k }, [...images.map((i) => i.u.buffer), ...(k ? [k.buffer] : [])]);
  } catch (err) { self.postMessage({ id: m.id, error: String(err && err.stack || err) }); }
};
