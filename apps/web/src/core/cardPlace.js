// ============================================================================
//  Where the tutorial's dim sheet is cut, and where its card goes. Pure geometry:
//  boxes are { l, t, w, h } in window pixels, nothing here touches the page.
// ============================================================================

const M = 12;                       // the card's margin to the window and to what it describes
const NEAR = 26;                    // controls closer than this are lit as one

/* The sheet as an SVG path: the window without its openings. The openings may overlap (a control
   inside the room is both), which an even-odd path would fill in again, so the window is divided
   along every edge and the covered cells are written out, joined into runs. */
export const sheetPath = (W, H, holes) => sheetRects(W, H, holes).map(([x0, y0, x1, y1]) => `M${x0} ${y0}H${x1}V${y1}H${x0}Z`).join('') || 'M0 0Z';
// the same as rectangles, [x0, y0, x1, y1] each: what is not cut out
export function sheetRects(W, H, holes) {
  const R = holes.map((h) => ({
    x0: clamp(Math.round(h.l), 0, W), y0: clamp(Math.round(h.t), 0, H),
    x1: clamp(Math.round(h.l + h.w), 0, W), y1: clamp(Math.round(h.t + h.h), 0, H),
  })).filter((r) => r.x1 > r.x0 && r.y1 > r.y0);
  const xs = edges([0, W, ...R.flatMap((r) => [r.x0, r.x1])]), ys = edges([0, H, ...R.flatMap((r) => [r.y0, r.y1])]);
  const d = [];
  for (let j = 0; j < ys.length - 1; j++) {
    let from = null;
    for (let i = 0; i < xs.length; i++) {
      const covered = i < xs.length - 1 && !R.some((r) => r.x0 <= xs[i] && r.x1 >= xs[i + 1] && r.y0 <= ys[j] && r.y1 >= ys[j + 1]);
      if (covered && from === null) from = xs[i];
      if (!covered && from !== null) { d.push([from, ys[j], xs[i], ys[j + 1]]); from = null; }
    }
  }
  return d;
}

/* Rects { left, top, width, height } that all but touch become one. */
export function joinNear(rects, near = NEAR) {
  const out = rects.map((r) => ({ ...r }));
  for (let again = true; again;) {
    again = false;
    for (let i = 0; i < out.length && !again; i++) for (let j = i + 1; j < out.length; j++) {
      const a = out[i], b = out[j];
      const gx = Math.max(a.left, b.left) - Math.min(a.left + a.width, b.left + b.width);
      const gy = Math.max(a.top, b.top) - Math.min(a.top + a.height, b.top + b.height);
      if (gx > near || gy > near) continue;
      const left = Math.min(a.left, b.left), top = Math.min(a.top, b.top);
      out[i] = { left, top, width: Math.max(a.left + a.width, b.left + b.width) - left, height: Math.max(a.top + a.height, b.top + b.height) - top };
      out.splice(j, 1); again = true; break;
    }
  }
  return out;
}

/* The card's place: every sensible spot round the lit boxes and in the corners, at each width it can
   have, is priced. Covering the control costs most, then the middle of a picture (where the patient
   is), then its edge, then being far from the control. `now` is where the card stands: it stays there
   unless somewhere else is clearly better, so that it does not hop about while a slider is dragged. */
export function bestSpot(sizes, lit, pics, win, now = null) {
  const cost = (c) => {
    let k = 0;
    for (const b of lit) k += 30 * overlap(c, grow(b, 4));
    for (const p of pics) k += overlap(c, p) + 3 * overlap(c, grow(p, -0.2 * Math.min(p.w, p.h)));
    if (lit.length) k += 60 * Math.min(...lit.map((b) => gap(c, b)));
    return k;
  };
  let best = null;
  for (const { w, h } of sizes) {
    const ls = [M, win.W - w - M], ts = [M, win.H - h - M];
    for (const b of lit.concat(pics)) {
      ls.push(b.l - M - w, b.l + b.w + M, b.l + b.w / 2 - w / 2);
      ts.push(b.t - M - h, b.t + b.h + M, b.t + b.h / 2 - h / 2);
    }
    for (const l0 of ls) for (const t0 of ts) {
      const c = { l: clamp(l0, M, Math.max(M, win.W - w - M)), t: clamp(t0, M, Math.max(M, win.H - h - M)), w, h };
      c.cost = cost(c) + (sizes[0].w - w) * 8;          // (the wide card reads better, all else equal)
      if (!best || c.cost < best.cost) best = c;
    }
  }
  if (now) {
    const s = sizes.find((q) => q.w === now.w);
    if (s) {
      const c = { l: now.l, t: clamp(now.t, M, Math.max(M, win.H - s.h - M)), w: s.w, h: s.h };
      c.cost = cost(c) + (sizes[0].w - s.w) * 8;
      if (c.l + c.w <= win.W && c.cost <= best.cost + 6000) return c;
    }
  }
  return best;
}

const clamp = (v, a, b) => Math.min(Math.max(v, a), b);
const edges = (a) => [...new Set(a)].sort((p, q) => p - q);
const grow = (b, d) => ({ l: b.l - d, t: b.t - d, w: Math.max(0, b.w + 2 * d), h: Math.max(0, b.h + 2 * d) });
export const overlap = (a, b) => Math.max(0, Math.min(a.l + a.w, b.l + b.w) - Math.max(a.l, b.l)) * Math.max(0, Math.min(a.t + a.h, b.t + b.h) - Math.max(a.t, b.t));
const gap = (a, b) => Math.hypot(Math.max(0, Math.max(a.l, b.l) - Math.min(a.l + a.w, b.l + b.w)), Math.max(0, Math.max(a.t, b.t) - Math.min(a.t + a.h, b.t + b.h)));
