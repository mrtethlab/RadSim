/* A step that shows pictures side by side: what an exam is for, a normal beside a disease, one
   setting beside another. The pictures are laid out as large as the screen allows, come in one after
   another, and are pointed at in turn while the caption says what to look at. Also a table of
   questions and answers for a film's last word, and bars that grow. */
import { layout, show, point } from './picture.js';

/* pics: [{ src (a canvas, or f(t) giving one), label, c, at (when it comes in), over: { src, from, to }
     (a second picture faded in over it: the same place, changed) }]
   marks: [[from, to, picture, [x, y, w, h] in fractions of it, colour]]
   With three or more on a wide screen, the one being pointed at is brought up large and the others wait
   in a column beside it (focus: [[from, picture or null for all]], taken from the marks when not given;
   false: always side by side).
   draw(t, boxes): anything drawn over them. The rest is the step's own (title, dur, caption...). */
export function gallery(api, { pics, marks = [], draw = null, ar = null, cols = null, max = 999, top = 14, below = 56, gap = 6, focus = null, ...step }) {
  const { px, span } = api, src = (s, t) => (typeof s === 'function' ? s(t) : s);
  const F = focus ?? (pics.length > 2 ? [[0, 0], ...marks.filter((m, i) => !i || m[2] !== marks[i - 1][2]).map((m) => [m[0], m[2]])] : []);
  // the boxes with picture k large and the rest beside it (null: all alike)
  const boxes = (k, r) => {
    const all = layout(px, pics.length, { ar: r, top, below, gap, max, cols: px.W > px.H ? cols : null });
    if (k == null) return all;
    const n = pics.length - 1, lab = 8, h = px.H - top - below, th = Math.floor((h - (n - 1) * (gap + lab)) / n), tw = Math.floor(Math.min(th / r, (px.W - 24) * 0.28)), tH = Math.floor(tw * r);
    const side = Math.max(10, Math.ceil((Math.max(...pics.map((p) => (p.label || '').length)) * 4 - tw) / 2) + 5);        // room for the longest name over a small picture
    const w = Math.floor(Math.min(h / r, px.W - 24 - tw - 2 * side)), H = Math.floor(w * r), x = Math.round((px.W - w - tw - side) / 2);
    let j = 0;
    return pics.map((_, i) => (i === k ? [x, top + Math.round((h - H) / 2), w, H] : [x + w + side, top + j * (th + gap + lab) + (j++, 0), tw, tH]));
  };
  return {
    view: 'pixel', ...step,
    frame(t) {
      px.fillAll('ink');
      const first = src(pics[0].src, 0), wide = px.W > px.H, r = ar || first.height / first.width;
      let B = boxes(null, r);
      if (wide && F && F.length) {
        let i = -1; while (i + 1 < F.length && t >= F[i + 1][0]) i++;
        const now = boxes(i < 0 ? null : F[i][1], r), was = boxes(i < 1 ? null : F[i - 1][1], r), k = i < 0 ? 1 : span(t, F[i][0], F[i][0] + 0.6);
        B = now.map((b, q) => b.map((v, a) => Math.round(was[q][a] + (v - was[q][a]) * k)));
      }
      pics.forEach((p, i) => {
        const a = p.at ? span(t, p.at, p.at + 0.7) : 1; if (a <= 0.01) return;
        show(api, src(p.src, t), B[i], { label: p.label, c: p.c || 'grey', a });
        if (p.over && t > p.over.from) show(api, src(p.over.src, t), B[i], { a: span(t, p.over.from, p.over.to ?? p.over.from + 1.2) });
      });
      for (const [from, to, i, f, c] of marks) if (t >= from && t < to) point(api, B[i], f, t, c || 'yellow');
      draw?.(t, B);
    },
  };
}

/* A table: rows [question, answer, colour] coming in one after another; an answer is an array of
   words kept whole. On a narrow screen: pages of `page` rows, the answers wrapped. */
export function table(api, { rows, page = 4, every = 0.9, ...step }) {
  const { px, span } = api;
  const wrap = (words, max) => { const out = []; let l = ''; for (const w of words) { if (l && (l + '  ' + w).length > max) { out.push(l); l = w; } else l = l ? l + '  ' + w : w; } out.push(l); return out; };
  return {
    view: 'pixel', ...step,
    frame(t) {
      px.fillAll('ink');
      const W = px.W, H = px.H, L = Math.max(...rows.map((r) => r[0].length)), R = Math.max(...rows.map((r) => r[1].join('  ').length));
      if ((L + R + 4) * 4 < W - 12) {
        const lh = Math.min(15, Math.floor((H - 78) / rows.length)), y0 = Math.max(18, Math.round((H - 58 - rows.length * lh) / 2)), x = Math.round((W - (L + R + 3) * 4) / 2) + L * 4;
        rows.forEach(([q, seq, c], i) => { const a = span(t, 0.5 + i * every, 1.2 + i * every); px.text(q, x, y0 + i * lh, c, a, 1, 'right'); px.text(seq.join('  '), x + 12, y0 + i * lh, 'white', a); });
        api.keepOut([0, y0 - 4, W, rows.length * lh + 4]);
        return;
      }
      const n = Math.ceil(rows.length / page), per = step.dur / n, k = Math.min(n - 1, Math.floor(t / per)), max = Math.floor((W - 18) / 4);
      let y = 20;
      rows.slice(k * page, (k + 1) * page).forEach(([q, seq, c], i) => {
        const a = span(t, k * per + 0.4 + i * 0.7, k * per + 1 + i * 0.7);
        px.text(q, 8, y, c, a); y += 8;
        for (const l of wrap(seq, max)) { px.text(l, 12, y, 'white', a); y += 7; }
        y += 6;
      });
      api.keepOut([0, 16, W, y - 16]);
    },
  };
}

/* Bars that grow: rows [label, value, text, colour], against max, in a box, from t0. log: a log scale
   from its low end (a chest film beside a CT). */
export function bars(api, box, rows, t, { max, log = null, t0 = 0.5, every = 0.5, lab = 60 } = {}) {
  const { px, span } = api, [x, y, w, h] = box, lh = h / rows.length, bw = w - lab - 44;
  rows.forEach(([l, v, s, c], i) => {
    const k = span(t, t0 + i * every, t0 + 0.9 + i * every), f = log ? Math.log(v / log) / Math.log(max / log) : v / max, yy = Math.round(y + i * lh + lh / 2);
    if (k <= 0) return;
    px.text(l, x + lab - 4, yy - 2, 'grey', k, 1, 'right');
    px.rect(x + lab, yy - 3, Math.max(1, bw * f * k), 7, c, 0.95);
    px.text(s, x + lab + Math.max(1, bw * f * k) + 4, yy - 2, c, k);
  });
  api.keepOut([x, y, w, h]);
}
