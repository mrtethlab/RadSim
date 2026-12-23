/* What the two vendor consoles have in common: the voice instructions, how a slice is painted, and
   which model on the couch will do for a protocol. */
import { LANGUAGES } from './core/ctConsole.js';

// a protocol written for one model can be run on a larger one that contains it
export const FITS = { chest: ['chest', 'chestabdopelvis', 'wholebody'], chestabdopelvis: ['chestabdopelvis', 'wholebody'], skull: ['skull', 'headneck', 'wholebody'], headneck: ['headneck', 'wholebody'], hand: ['hand', 'upperextremity'], upperextremity: ['upperextremity'], lowerextremity: ['lowerextremity'] };
export const fits = (subject, on) => (FITS[subject] || [subject]).includes(on);

/* The recorded breathing instruction in English, the browser's own voice in the other languages, or a
   message recorded at the console. cfg = { lang, custom: [{ s, url }], delay: { msg: s } }. A voice
   { msg, pre, post, delay } may leave out either end. */
export function makeVoice(cfg, Sound) {
  const synth = window.speechSynthesis;
  return {
    text: (v, part) => LANGUAGES.find(([k]) => k === cfg.lang)[v.msg + 1]?.[part === 'pre' ? 0 : 1],
    std: (v) => v.msg === 1 && cfg.lang === 'en',
    seconds(v, part) {
      if (!v || v.msg == null || v[part] === false) return 0; const wait = part === 'pre' ? cfg.delay[v.msg] || v.delay || 0 : 0;
      if (v.msg > 3) return wait + (part === 'pre' ? cfg.custom[v.msg - 4]?.s || 0 : 0);
      return wait + (this.std(v) ? Sound.duration(part === 'pre' ? 'breathIn' : 'breathNormal') || 2 : Math.min(4.5, 1.2 + (this.text(v, part) || '').length * 0.065));
    },
    play(v, part) {
      if (!v || v.msg == null || v[part] === false) return; const c = cfg.custom[v.msg - 4]; if (c) { if (part === 'pre') new Audio(c.url).play().catch(() => {}); return; }
      if (this.std(v)) { Sound.play(part === 'pre' ? 'breathIn' : 'breathNormal'); return; }
      if (!synth) return; synth.cancel(); const u = new SpeechSynthesisUtterance(this.text(v, part)); u.lang = cfg.lang; synth.speak(u);
    },
    hush: () => synth?.cancel(),
  };
}

/* A slice (attenuation, NaN = nothing there) into a canvas through a window. */
export function paintData(c, im, muW, w, l) {
  if (c.width !== im.w || c.height !== im.h) { c.width = im.w; c.height = im.h; }
  const g = c.getContext('2d'), out = g.createImageData(im.w, im.h), lo = l - w / 2;
  for (let i = 0; i < im.data.length; i++) { const hu = 1000 * (im.data[i] - muW) / muW, v = isNaN(hu) ? 0 : 255 * (hu - lo) / w; out.data[i * 4] = out.data[i * 4 + 1] = out.data[i * 4 + 2] = v; out.data[i * 4 + 3] = 255; }
  g.putImageData(out, 0, 0);
}
// a reconstruction as it comes has its bottom row first
export function flipMu(mu, N) { const d = new Float32Array(N * N); for (let y = 0; y < N; y++) d.set(mu.subarray((N - 1 - y) * N, (N - y) * N), y * N); return { data: d, w: N, h: N }; }
