/* MRI FILM: pictures at the screen's own resolution. An MR image is the point of the film, and the
   8-bit layer would blur a microbleed away, so the images and k-space are drawn on canvases of their
   own, placed in the 8-bit layer's coordinates over the 3D view and under the 8-bit layer (whose
   frames, marks and arrows stay on top). Each panel is kept by a key and hidden in the very frame that
   does not draw it; a pass run only to plan a caption (px.unseen) leaves them all alone. Never fill the 8-bit layer under one. */
const DARK = '#04060a';

export function hires(api) {
  const { px } = api, pool = new Map();
  const settle = () => { for (const p of pool.values()) { if (!p.drawn) p.cv.style.display = 'none'; p.drawn = false; } };
  px.after.add(settle);
  api.onDispose(() => { px.after.delete(settle); for (const p of pool.values()) p.cv.remove(); pool.clear(); });

  function slot(key) {
    const host = px.cv.parentElement;
    let p = pool.get(key);
    if (!p || p.cv.parentElement !== host) {
      const cv = document.createElement('canvas'); cv.className = 'anim-hires';
      host.insertBefore(cv, px.cv);
      p = { cv, drawn: false }; pool.set(key, p);
    }
    return p;
  }
  /* A panel at box [x, y, w, h] (8-bit pixels): paint(g, W, H) draws it at device pixels. */
  function panel(key, box, paint, { a = 1 } = {}) {
    if (!px.cv.parentElement || a <= 0.01 || px.unseen) return;
    const p = slot(key), k = px.cv.clientHeight / px.H, dpr = globalThis.devicePixelRatio || 1;
    const [x, y, w, h] = box, W = Math.max(1, Math.round(w * k * dpr)), H = Math.max(1, Math.round(h * k * dpr));
    if (p.cv.width !== W || p.cv.height !== H) { p.cv.width = W; p.cv.height = H; }
    Object.assign(p.cv.style, { left: `${x * k}px`, top: `${y * k}px`, width: `${w * k}px`, height: `${h * k}px`, opacity: a, display: 'block' });
    const g = p.cv.getContext('2d');
    g.setTransform(1, 0, 0, 1, 0, 0);
    paint(g, W, H);
    p.drawn = true;
  }
  /* An image (a canvas or image element) into the box, its crop [sx, sy, sw, sh] if given; on its way to
     another of the same size, mix [that one, 0..1] (never a hard cut between two pictures); a frame
     round it on the 8-bit layer; the box kept out of the caption's way. */
  function image(key, src, box, { a = 1, crop = null, smooth = true, frame = 'dkgrey', bg = DARK, keep = true, over = null, mix = null } = {}) {
    panel(key, box, (g, W, H) => {
      g.fillStyle = bg; g.fillRect(0, 0, W, H);
      g.imageSmoothingEnabled = smooth; g.imageSmoothingQuality = 'high';
      const [sx, sy, sw, sh] = crop || [0, 0, src.width, src.height];
      g.drawImage(src, sx, sy, sw, sh, 0, 0, W, H);
      if (mix && mix[1] > 0) { g.globalAlpha = mix[1]; g.drawImage(mix[0], sx, sy, sw, sh, 0, 0, W, H); g.globalAlpha = 1; }
      over?.(g, W, H);
    }, { a });
    if (frame) px.frame(Math.round(box[0]) - 1, Math.round(box[1]) - 1, Math.round(box[2]) + 2, Math.round(box[3]) + 2, frame, a);
    if (keep) api.keepOut([box[0] - 1, box[1] - 1, box[2] + 2, box[3] + 2]);
  }
  return { panel, image };
}

export { greyCanvas, quantile, layout, title } from '../../kit/picture.js';
