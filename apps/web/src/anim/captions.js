/* WHERE A CAPTION GOES. Close to what it explains, so the eye does not cross the screen between the
   two; under it where there is room, and never over it, over another picture, a number or another
   caption when anything else will do. Every spot on the stage is weighed, at a few widths, and the
   cheapest taken: what it would cover counts most, then how far it is from its subject.
   All boxes are { l, t, r, b } in the stage's CSS pixels. */

import { INK } from './pixel.js';

const FARMOVE = 180;                                                // px: a caption moved further than this fades across

const ASIDE = 0.8;                                                  // s: how long something must lie over a finished caption to move it
export const GAP = 10, EDGE = 10;

export const boxOf = (l, t, w, h) => ({ l, t, r: l + w, b: t + h });
const lerp = (a, b, k) => a + (b - a) * k;
const area = (o) => Math.max(0, o.r - o.l) * Math.max(0, o.b - o.t);
export const overlap = (p, q) => Math.max(0, Math.min(p.r, q.r) - Math.max(p.l, q.l)) * Math.max(0, Math.min(p.b, q.b) - Math.max(p.t, q.t));
// how alike two boxes are: their shared area over the area of both (1: the same box)
export const alike = (p, q) => { const o = overlap(p, q); return o / Math.max(1e-6, area(p) + area(q) - o); };
// the distance between two boxes' edges, 0 where they touch or overlap
export const apart = (p, q) => Math.hypot(Math.max(0, q.l - p.r, p.l - q.r), Math.max(0, q.t - p.b, p.t - q.b));

/* The picture a pointed-at box is part of: the smallest that holds its middle and most of it, and is not most
   of the stage. None: the box itself is the subject. */
export function homeOf(anchor, boxes, W, H) {
  if (!anchor) return null;
  const cx = (anchor.l + anchor.r) / 2, cy = (anchor.t + anchor.b) / 2;
  let best = null;
  for (const o of boxes) {
    if (cx < o.l || cx > o.r || cy < o.t || cy > o.b || area(o) > W * H * 0.7) continue;
    if (overlap(o, anchor) < area(anchor) * 0.6 || area(o) < area(anchor) * 0.7) continue;
    if (!best || area(o) < area(best)) best = o;
  }
  return best;
}

/* The best spot. sizes: [{ w, h }] the caption at each width; anchor: what it names; home: the picture
   that is in; avoid: [{ l, t, r, b, w }] what it should not cover, by weight; taken: captions still up,
   which it may not; ink(b): how much small drawing (px²) a box would cover, solid(b): how much of the
   3D objects; prefer: 'below' | 'above' | 'left' | 'right'; now: where it is (it moves only for
   something clearly better). Gives { x, y, i, cost, cover, far }, or null. */
export function findSpot({ W, H, sizes, anchor = null, home = null, avoid = [], taken = [], prefer = null, now = null, ink = null, solid = null }) {
  const subject = home || anchor, target = anchor || home;
  // another picture level with this one: the caption keeps to its own picture's width
  const beside = subject && avoid.some((o) => (o.l > subject.r - 4 || o.r < subject.l + 4) && Math.min(o.b, subject.b) - Math.max(o.t, subject.t) > (subject.b - subject.t) * 0.4);
  let best = null;
  sizes.forEach(({ w, h }, i) => {
    const X1 = W - EDGE - w, Y1 = H - EDGE - h; if (X1 < EDGE - 1 || Y1 < EDGE - 1) return;
    const xs = new Set([EDGE, X1, (W - w) / 2]), ys = new Set([EDGE, Y1]);
    for (let x = EDGE; x < X1; x += 18) xs.add(x);
    for (let y = EDGE; y < Y1; y += 14) ys.add(y);
    for (const o of [anchor, home, ...taken]) if (o) { xs.add((o.l + o.r - w) / 2); xs.add(o.l); xs.add(o.r - w); xs.add(o.r + GAP); xs.add(o.l - GAP - w); ys.add(o.b + GAP); ys.add(o.t - GAP - h); ys.add((o.t + o.b - h) / 2); ys.add(o.t); }
    if (now && now.i === i) { xs.add(now.x); ys.add(now.y); }
    for (const x of xs) {
      if (x < EDGE - 1 || x > X1 + 1) continue;
      for (const y of ys) {
        if (y < EDGE - 1 || y > Y1 + 1) continue;
        const b = { l: x, t: y, r: x + w, b: y + h };
        let hit = false; for (const o of taken) if (overlap(b, { l: o.l - 5, t: o.t - 5, r: o.r + 5, b: o.b + 5 }) > 0) { hit = true; break; }
        if (hit) continue;
        let cost = 0, far = 0;
        if (target) {
          far = apart(b, target); cost += home && anchor ? 0.3 * far + apart(b, home) : 1.4 * far;
          cost += 0.14 * Math.abs((b.l + b.r - subject.l - subject.r) / 2);
          const side = b.t >= subject.b - 1 ? 'below' : b.b <= subject.t + 1 ? 'above' : b.l >= subject.r - 1 ? 'right' : 'left';
          cost += { below: 0, right: 22, left: 24, above: 28 }[side] - (prefer === side ? 40 : 0);
          if (side === 'left' || side === 'right') cost += 0.14 * Math.abs((b.t + b.b - target.t - target.b) / 2);
          if (beside) cost += 0.7 * Math.max(0, w - (subject.r - subject.l));
        } else cost += Math.abs((b.l + b.r) / 2 - W / 2) * 0.5 + (Y1 - y) * 0.6;            // nothing named: low, in the middle
        cost += i * 6 + Math.max(0, h - w * 0.8) * 0.4;                                       // the widest that fits as well; not a column
        if (now && now.i === i && Math.abs(now.x - x) < 1 && Math.abs(now.y - y) < 1) cost -= 45;
        if (best && cost >= best.cost) continue;
        let cover = 0; for (const o of avoid) { const v = overlap(b, o); if (v > 0) { cover += v; cost += (v * (o.w ?? 1)) * 0.12 + 14; if (best && cost >= best.cost) break; } }
        if (ink && (!best || cost < best.cost)) { const v = ink(b); if (v > 0) cost += v * 0.05; }
        if (solid && (!best || cost < best.cost)) cost += solid(b) * 0.014;
        if (!best || cost < best.cost) best = { x, y, i, cost, cover, far };
      }
    }
  });
  return best;
}

/* ---- the captions of a step, on the stage ------------------------------------------------------
   One box each. When its time is up a caption stays, quieter, beside what it explained, while the next
   comes in by its own subject; it goes when its subject does (the picture changes, the camera moves on),
   when something new needs its place, and always at the end of the step. A caption may say otherwise
   itself: keep: false. */
const WIDTHS = [420, 330, 260, 210];
const strip = (b, sx, sy) => ({ l: b[0] * sx, t: b[1] * sy, r: (b[0] + b[2]) * sx, b: (b[1] + b[3]) * sy });

export function clearCaptions(p) { for (const r of p.caps?.values() || []) r.el.remove(); p.caps = new Map(); p.since = []; p.plan = null; }

function sizeAt(rec, max) {
  max = Math.round(max / 10) * 10;
  if (!rec.sizes.has(max)) { const was = rec.el.style.maxWidth; rec.el.style.maxWidth = max + 'px'; rec.sizes.set(max, { max, w: rec.el.offsetWidth + 1, h: rec.el.offsetHeight }); rec.el.style.maxWidth = was; }
  return rec.sizes.get(max);
}
// a caption whose time is up is put where it belongs, not left on its way there
function settle(r) {
  const long = r.pos && Math.hypot(r.spot.x - r.pos[0], r.spot.y - r.pos[1]) > FARMOVE;
  r.pos = [r.spot.x, r.spot.y]; r.el.style.transition = 'opacity .3s, border-color .3s, color .3s' + (long ? '' : ', left .35s, top .35s');
  r.el.style.left = Math.round(r.spot.x) + 'px'; r.el.style.top = Math.round(r.spot.y) + 'px';
  if (long) r.el.animate?.([{ opacity: 0 }, { opacity: 0, offset: 0.3 }, { opacity: 1 }], 600);
}
function drop(p, k) { const r = p.caps.get(k); p.caps.delete(k); r.el.classList.remove('show'); setTimeout(() => r.el.remove(), 320); }

// where the camera is, as what it shows: has the view changed since (enough to have moved a caption's subject)?
const viewOf = (cam) => { const e = cam.matrixWorld.elements; return [e[12], e[13], e[14], e[8], e[9], e[10], cam.fov]; };
function viewMoved(a, b, dist) {
  const turn = Math.acos(Math.max(-1, Math.min(1, a[3] * b[3] + a[4] * b[4] + a[5] * b[5]))) * 180 / Math.PI;
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) / dist * 57 / b[6] > 0.14 || turn / b[6] > 0.12 || Math.abs(a[6] - b[6]) / b[6] > 0.12;
}

// a grid of filled cells (n across, m down, cw x ch px each) as "how much of this box is filled", px²
export function filled(cells, n, m, cw, ch) {
  const S = new Int32Array((n + 1) * (m + 1));
  for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) S[(j + 1) * (n + 1) + i + 1] = (cells[j * n + i] ? 1 : 0) + S[j * (n + 1) + i + 1] + S[(j + 1) * (n + 1) + i] - S[j * (n + 1) + i];
  return (b) => {
    const x0 = Math.max(0, Math.floor(b.l / cw)), y0 = Math.max(0, Math.floor(b.t / ch)), x1 = Math.min(n, Math.ceil(b.r / cw)), y1 = Math.min(m, Math.ceil(b.b / ch));
    return x1 <= x0 || y1 <= y0 ? 0 : (S[y1 * (n + 1) + x1] - S[y0 * (n + 1) + x1] - S[y1 * (n + 1) + x0] + S[y0 * (n + 1) + x0]) * cw * ch;
  };
}
// the box round everything small drawn, if it is not most of the stage
function inkBox(px, sx, sy, whole) {
  const n = px.inkW, m = px.ink.length / n; let l = n, t = m, r = 0, b = 0;
  for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) if (px.ink[j * n + i]) { l = Math.min(l, i); r = Math.max(r, i + 1); t = Math.min(t, j); b = Math.max(b, j + 1); }
  const o = { l: l * INK * sx, t: t * INK * sy, r: r * INK * sx, b: b * INK * sy };
  return r > l && area(o) < whole * 0.6 ? o : null;
}

// what is on the stage in the frame just run: its pictures, marks and words, as boxes to keep off
function sceneOf(p, st, W, H) {
  const sx = W / p.px.W, sy = H / p.px.H, whole = W * H, on = (b) => b[0] < p.px.W && b[1] < p.px.H && b[0] + b[2] > 0 && b[1] + b[3] > 0 && b[2] > 0 && b[3] > 0;
  const things = [...p.keep, ...p.px.shown].filter(on).map((b) => strip(b, sx, sy)), marks = p.marks.filter(on).map((b) => strip(b, sx, sy));
  const words = p.px.said.filter(on).map((b) => strip(b, sx, sy)).filter((w) => !things.some((o) => overlap(o, w) > area(w) * 0.9));
  const room = (o, m = 4) => ({ ...o, l: o.l - m, t: o.t - m, r: o.r + m, b: o.b + m });
  const avoid = [...things.map((o) => ({ ...room(o), w: area(o) > whole * 0.7 ? 0.25 : 1 })), ...marks.map((o) => ({ ...o, w: area(o) > whole * 0.35 ? 0.6 : 2.2 })), ...words.slice(0, 40).map((o) => ({ ...o, w: 4 }))];
  if (st.scale) avoid.push({ l: W - 130, t: H - 34, r: W, b: H, w: 1.5 });
  let ink = filled(p.px.ink, p.px.inkW, p.px.ink.length / p.px.inkW, INK * sx, INK * sy);
  let drawn = 0; for (let i = 0; i < p.px.ink.length; i++) drawn += p.px.ink[i];
  if (drawn > p.px.ink.length * 0.35) { const f = ink; ink = (b) => f(b) * 0.4; }                             // particles all over: nothing in particular is covered
  return { things, marks, avoid, ink, sx, sy };
}
// what a caption is about: what it points at, the picture that is in, or the picture that came in with it
function subjectOf(p, st, cap, S, at, W, H, since) {
  const whole = W * H;
  let anchor = at ? strip([at[0] - 2, at[1] - 2, 4, 4], S.sx, S.sy) : null;
  if (!anchor && S.marks.length) anchor = S.marks[S.marks.length - 1];
  let home = homeOf(anchor, S.things, W, H);
  if (!anchor && S.things.length) {
    const s = since.filter((o) => area(o) < whole * 0.7 && area(o) > whole * 0.004), fresh = s.filter((o) => o.t0 > cap.from - 1 && o.t0 > 0.6), big = s.reduce((m, o) => Math.max(m, area(o)), 0) * 0.85;
    home = (fresh.length ? fresh : s.filter((o) => area(o) >= big)).sort((a, b) => b.t0 - a.t0 || area(b) - area(a))[0] || null;   // the newest; of those long in, the newest of the largest
  }
  if (!anchor && !home && st.view === 'pixel') home = inkBox(p.px, S.sx, S.sy, whole);
  return { anchor, home };
}
const captionAt = (st, t) => {
  const list = st.caption || []; let cur = list.findIndex((k) => t >= k.from && t < k.to);
  if (t >= st.dur) for (let i = list.length - 1; i >= 0; i--) if (list[i].from < st.dur) { cur = i; break; }          // held: its last caption stays
  return cur;
};
const sinceOf = (was, things, t) => things.map((o) => { const q = (was || []).find((v) => v.t0 <= t && alike(v, o) > 0.6); return { ...o, t0: q ? q.t0 : t }; });

/* Before a caption comes in: where its subject and everything else will be while it is up. look(T, read) runs
   the step at T and reads the stage: one look a frame, begun a little before the caption is due, so the film
   does not stop for it. The caption is placed by the plan, once, and need not move while it is being read. */
const AHEAD = 0.35;
export function planCaption(p, st, t, look) {
  const list = st.caption || [], stage = p.dom.stage, W = stage.clientWidth, H = stage.clientHeight; let cur = captionAt(st, t + AHEAD);
  if (cur < 0) cur = captionAt(st, t);
  if (cur < 0) return;
  let q = p.plan;
  if (!q || q.st !== st || q.cur !== cur || q.W !== W || q.H !== H) {
    if (p.caps.get(cur)?.w0 === W && p.caps.get(cur).h0 === H) return;                                  // already up
    const cap = list[cur], a = Math.max(t, cap.from + 0.3), b = Math.max(a, Math.min(cap.to, st.dur) - 0.3), next = cap.keep === false ? null : list[cur + 1];
    q = p.plan = { st, cur, W, H, at: b - a < 0.8 ? [b] : [a, a + (b - a) * 0.35, a + (b - a) * 0.7, b], views: [], ready: false };
    q.n = q.at.length; if (next && next.from < st.dur) q.at.push(lerp(next.from, Math.min(next.to, st.dur), 0.6));   // it stays on while the next one speaks
  }
  if (q.ready) return;
  const cap = list[cur], T = q.at[q.views.length];
  q.views.push(look(T, () => {
    const S = sceneOf(p, st, W, H);
    return { ...S, ...subjectOf(p, st, cap, S, cap.at?.(T), W, H, sinceOf(p.since, S.things, T)), solid: st.view === 'pixel' ? null : p.silhouette?.(W, H) || null };
  }));
  if (q.views.length < q.at.length) return;
  // its subject: as it is a third of the way in, or when it is first pointed at
  const views = q.views.slice(0, q.n), main = views[Math.min(1, q.n - 1)], S = main.anchor ? main : views.find((v) => v.anchor) || main;
  // what to keep off: everything there at any of those moments, once; and what comes in with the next caption, if it can
  const avoid = [], add = (o, k) => { const e = avoid.find((v) => alike(v, o) > 0.8); if (e) Object.assign(e, { l: Math.min(e.l, o.l), t: Math.min(e.t, o.t), r: Math.max(e.r, o.r), b: Math.max(e.b, o.b), w: Math.max(e.w, o.w * k), n: e.n + 1 }); else avoid.push({ ...o, w: o.w * k, n: 1 }); };
  for (const v of views) for (const o of v.avoid) add(o, 1);
  for (const o of avoid) if (o.n < q.n / 2) o.w *= 0.7;
  for (const o of q.views[q.n]?.avoid || []) add(o, 0.5);
  const mean = (k) => { const f = views.map((v) => v[k]).filter(Boolean); return f.length ? (b) => f.reduce((s, g) => s + g(b), 0) / q.n : null; };
  Object.assign(q, { anchor: S.anchor, home: S.home, avoid, ink: mean('ink'), solid: mean('solid'), subjects: views.map((v) => v.anchor || v.home).filter(Boolean), views: [], ready: true });
}

export function runCaptions(p, st, t, dist = 100) {
  const list = st.caption || [], stage = p.dom.stage, W = stage.clientWidth, H = stage.clientHeight, sx = W / p.px.W, sy = H / p.px.H;
  const cur = captionAt(st, t);
  if (!p.caps.size && cur < 0) return;
  const flat = st.view === 'pixel', now = sceneOf(p, st, W, H), { things, avoid, ink } = now;
  const coverOf = (b) => avoid.reduce((s, o) => s + overlap(b, o) * Math.min(1, o.w), 0);
  const onPicture = (b) => avoid.reduce((s, o) => s + (o.w >= 0.6 ? overlap(b, o) : 0), 0) > area(b) * 0.12;
  const view = flat ? null : viewOf(p.cam);
  let sil; const solid = () => (sil === undefined ? (sil = flat ? null : p.silhouette?.(W, H) || null) : sil);       // the 3D objects' outline, only when a caption needs placing
  // when each thing came in: a caption that points at nothing is about what came in with it
  p.since = sinceOf(p.since, things, t);

  // those whose time is up: do they stay? (moved aside, still by their subject, if something has come in under them)
  for (const [k, r] of [...p.caps]) {
    if (k === cur) continue;
    if (!r.past) { r.past = true; r.el.classList.add('past'); settle(r); r.ink0 = ink(r.box); }
    let there = list[k].keep !== false && r.w0 === W && r.h0 === H;
    if (there && onPicture(r.box)) there = false;                                                               // no room for it on a small screen: it has been read
    if (there && r.home) { const m = things.find((o) => alike(o, r.home) > 0.6); if (m) { r.home = m; r.gone = 0; } else r.gone = (r.gone || 0) + 1; there = !r.gone || r.gone < 6; }
    else if (there && flat && r.scene) there = r.scene.every((o) => things.some((q) => alike(o, q) > 0.6));
    if (there && view && viewMoved(view, r.view, dist)) there = false;
    // something has come in over it, to stay (not a line sweeping by): it steps aside, once; a second time it goes
    const over = there && (coverOf(r.box) > r.cover0 + area(r.box) * 0.06 || (flat && ink(r.box) > r.ink0 + area(r.box) * 0.25));
    if (!over) r.over = null; else if (r.over == null || t < r.over) r.over = t;
    if (over && r.aside && t - r.over > ASIDE) there = false;
    else if (over && !r.aside && t - r.over > ASIDE) {
      r.aside = true; r.over = null;
      const z = r.size, s = findSpot({ W, H, sizes: [z], anchor: r.anchor, home: r.home, avoid, ink, solid: solid(), taken: [...p.caps].filter(([q]) => q !== k).map(([, o]) => o.box) });
      if (s && s.cover < area(r.box) * 0.05 && s.far < 90) { Object.assign(r, { spot: { x: s.x, y: s.y, i: 0 }, box: boxOf(s.x, s.y, z.w, z.h), cover0: s.cover }); settle(r); r.ink0 = ink(r.box); } else there = false;
    }
    if (!there) drop(p, k);
  }
  if (cur < 0) return;
  const cap = list[cur];
  let rec = p.caps.get(cur);
  const mine = p.plan && p.plan.st === st && p.plan.cur === cur && p.plan.W === W && p.plan.H === H, plan = mine && p.plan.ready ? p.plan : null;
  if (!rec && !plan && (mine || (t - cap.from < 0.35 && t >= cap.from && t < st.dur))) return;                 // still looking ahead (or, with no plan, a moment for what it is about to come in)
  if (!rec) {
    const el = document.createElement('div'); el.className = 'anim-cap'; el.innerHTML = cap.text; stage.append(el);
    rec = { el, sizes: new Map(), spot: null, pos: null }; p.caps.set(cur, rec);
  }
  if (rec.past) { rec.past = false; rec.el.classList.remove('past'); rec.el.style.transition = ''; }
  const at = cap.at?.(t), { anchor, home } = subjectOf(p, st, cap, now, at, W, H, p.since);
  const far = anchor || home ? apart(rec.box || boxOf(0, 0, 1, 1), anchor || home) : 0;
  // is it in the way now, or left behind? A planned one moves only if that lasts (not for something passing), and once
  const off = rec.spot && (coverOf(rec.box) > rec.cover0 + area(rec.box) * (rec.planned ? 0.2 : 0.08) || far > rec.far + (rec.planned ? 160 : 80));
  if (!off) rec.off = null; else if (rec.off == null || t < rec.off) rec.off = t;
  const stale = !rec.spot || rec.w0 !== W || rec.h0 !== H
    || (rec.planned ? off && !rec.again && t - rec.off > 0.8 : (anchor && !rec.anchor && !rec.moved) || (off && Math.abs(t - rec.when) > 0.25));
  if (stale && rec.spot && rec.w0 === W && rec.h0 === H) rec.again = true;
  if (stale) {
    rec.moved = !!anchor; if (plan) rec.planned = true;
    if (rec.w0 !== W) rec.sizes.clear();
    const by = plan && (!rec.spot || rec.w0 !== W || rec.h0 !== H) ? plan : { anchor, home, avoid, ink, solid: solid() };                         // as planned; or, if it must move after all, by what is there now
    const hw = by.home ? by.home.r - by.home.l : 0, wide = [...WIDTHS, ...(hw > 190 && hw < 420 ? [hw] : [])].map((w) => Math.min(w, W - 2 * EDGE));
    const sizes = [...new Map(wide.sort((a, b) => b - a).map((w) => { const s = sizeAt(rec, w); return [s.w + 'x' + s.h, s]; })).values()];
    const old = [...p.caps].filter(([k]) => k !== cur), ask = { W, H, sizes, anchor: by.anchor, home: by.home, avoid: by.avoid, ink: by.ink, solid: by.solid, prefer: cap.place || null, now: rec.spot };
    let s = findSpot({ ...ask, taken: old.map(([, r]) => r.box) });
    if (old.length) { const free = findSpot(ask); if (!s || (free && s.cost > free.cost + 140)) { s = free; const b = free && boxOf(free.x, free.y, sizes[free.i].w, sizes[free.i].h); for (const [k, r] of old) if (!b || overlap(b, { l: r.box.l - 5, t: r.box.t - 5, r: r.box.r + 5, b: r.box.b + 5 }) > 0) drop(p, k); } }
    if (!s) s = { x: EDGE, y: Math.max(0, H - EDGE - sizes[0].h), i: 0, cover: 0, far: 0 };
    const z = sizes[s.i]; rec.el.style.maxWidth = z.max + 'px';
    Object.assign(rec, { size: z, spot: { x: s.x, y: s.y, i: s.i }, box: boxOf(s.x, s.y, z.w, z.h), when: t, w0: W, h0: H, far: Math.max(anchor || home ? apart(boxOf(s.x, s.y, z.w, z.h), anchor || home) : 0, ...(by.subjects || []).map((o) => apart(boxOf(s.x, s.y, z.w, z.h), o))) });
    rec.cover0 = Math.max(coverOf(rec.box), by === plan ? s.cover : 0);
  }
  rec.anchor = anchor; rec.home = home; rec.scene = things; rec.view = view;
  // to its spot, quickly, and settle there; a long way is not slid across the pictures: out here, in there
  if (!rec.pos) rec.pos = [rec.spot.x, rec.spot.y];
  if (Math.hypot(rec.spot.x - rec.pos[0], rec.spot.y - rec.pos[1]) > FARMOVE) {
    if (!rec.out) { rec.out = [t, performance.now()]; rec.el.classList.remove('show'); }
    if (Math.abs(t - rec.out[0]) < 0.3 && performance.now() - rec.out[1] < 300) return;
    rec.pos = [rec.spot.x, rec.spot.y];
  } else { rec.pos[0] += (rec.spot.x - rec.pos[0]) * 0.25; rec.pos[1] += (rec.spot.y - rec.pos[1]) * 0.25; }
  rec.out = null;
  rec.el.style.left = Math.round(rec.pos[0]) + 'px'; rec.el.style.top = Math.round(rec.pos[1]) + 'px';
  rec.el.classList.add('show');
  // a leader to a named point, or to a subject it could not sit beside
  const B = boxOf(rec.pos[0], rec.pos[1], rec.box.r - rec.box.l, rec.box.b - rec.box.t);
  const to = anchor && (at || apart(B, anchor) > 34) ? [Math.max(anchor.l, Math.min(anchor.r, (B.l + B.r) / 2)), Math.max(anchor.t, Math.min(anchor.b, (B.t + B.b) / 2))] : null;
  if (to && !(to[0] > B.l && to[0] < B.r && to[1] > B.t && to[1] < B.b)) {
    const from = [Math.max(B.l, Math.min(B.r, to[0])), Math.max(B.t, Math.min(B.b, to[1]))];
    p.px.line(from[0] / sx, from[1] / sy, to[0] / sx, to[1] / sy, 'yellow', at ? 0.75 : 0.4, 1.5, 0.6);
    if (at) p.px.circle(to[0] / sx, to[1] / sy, 1, 'yellow', 0.9, true);
  }
}
