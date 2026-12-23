/* MRI FILM: small 8-bit things its chapters share: an arrow, a little 3D view for spins (B0 up the
   screen), plots with their curves, a pulse-sequence diagram, a background with holes for the
   high-resolution panels to show through. */

// the ink background, with the boxes cut out (the hi-res panels lie under the 8-bit layer)
export function backdrop(px, holes = [], c = 'ink') {
  px.fillAll(c);
  for (const b of holes) px.g.clearRect(Math.round(b[0]), Math.round(b[1]), Math.round(b[2]), Math.round(b[3]));
}

export function arrow(px, x0, y0, x1, y1, c = 'yellow', a = 1, head = 3) {
  const L = Math.hypot(x1 - x0, y1 - y0); if (L < 1.5) { px.line(x0, y0, x1, y1, c, a); return; }
  const ux = (x1 - x0) / L, uy = (y1 - y0) / L, h = Math.min(head * 1.25, L * 0.6), b = h * 0.42, g = px.g;
  px.line(x0, y0, x1 - ux * h * 0.8, y1 - uy * h * 0.8, c, a);
  g.globalAlpha = a * px.alpha; g.fillStyle = px.col(c); g.beginPath(); g.moveTo(x1 + 0.5, y1 + 0.5);
  g.lineTo(x1 - ux * h - uy * b + 0.5, y1 - uy * h + ux * b + 0.5); g.lineTo(x1 - ux * h + uy * b + 0.5, y1 - uy * h - ux * b + 0.5); g.closePath(); g.fill(); g.globalAlpha = 1;
}

/* A view of a small 3D space (x right, y up the field, z toward the viewer), turned az about the
   field and tipped el toward the viewer, s pixels a unit, centred at (cx, cy). */
export function view3(cx, cy, s, az = 0.5, el = 0.35) {
  const ca = Math.cos(az), sa = Math.sin(az), ce = Math.cos(el), se = Math.sin(el);
  const P = (x, y, z) => { const X = x * ca - z * sa, Z = x * sa + z * ca; return [cx + s * X, cy - s * (y * ce + Z * se), Z * ce - y * se]; };
  P.arrow = (px, o, v, c, a = 1, head = 3) => { const [x0, y0] = P(...o), [x1, y1] = P(o[0] + v[0], o[1] + v[1], o[2] + v[2]); arrow(px, x0, y0, x1, y1, c, a, head); };
  // a circle round the field axis at height y, radius r, through o (dotted: dash 2)
  P.ring = (px, o, y, r, c, a = 1, dash = 2) => {
    let last = null;
    for (let k = 0; k <= 48; k++) {
      const th = k / 48 * 2 * Math.PI, q = P(o[0] + r * Math.cos(th), o[1] + y, o[2] + r * Math.sin(th));
      if (last && (!dash || k % dash === 0)) px.line(last[0], last[1], q[0], q[1], c, a);
      last = q;
    }
  };
  return P;
}

/* A plot: axes in a box, curves f(x) for x 0..xmax as values lo..hi up the box, a cursor at x. */
export function plot(px, box, curves, { xmax = 1, lo = 0, hi = 1, cursor = null, axis = 'mid', zero = false, upto = null, a = 1 } = {}) {
  const [x, y, w, h] = box, Y = (v) => y + h - 1 - (Math.max(lo, Math.min(hi, v)) - lo) / (hi - lo) * (h - 1);
  px.line(x, y, x, y + h - 1, axis, a); px.line(x, y + h - 1, x + w - 1, y + h - 1, axis, a);
  if (zero && lo < 0) px.line(x, Y(0), x + w - 1, Y(0), 'dkgrey', a, 2);
  const labs = [];
  for (const c of curves) {
    let last = null;
    const end = upto == null ? w : Math.max(1, Math.round(w * Math.min(1, upto / xmax)));
    for (let i = 0; i < end; i++) {
      const v = c.f((i / (w - 1)) * xmax); if (v == null || Number.isNaN(v)) { last = null; continue; }
      const q = [x + i, Y(v)];
      if (last) px.line(last[0], last[1], q[0], q[1], c.c, c.a ?? a);
      last = q;
    }
    if (c.label && last) labs.push({ s: c.label, y: last[1] - 2, c: c.c });
  }
  // the curves' names at their ends, nudged apart where they meet
  labs.sort((p, q) => p.y - q.y);
  for (let i = 1; i < labs.length; i++) labs[i].y = Math.max(labs[i].y, labs[i - 1].y + 7);
  for (const l of labs) px.text(l.s, Math.min(x + w + 2, px.W - 4 * l.s.length), l.y, l.c, a);
  if (cursor != null) { const cx = x + Math.min(w - 1, (cursor / xmax) * (w - 1)); px.line(cx, y, cx, y + h - 1, 'white', 0.5 * a, 2); }
  return { X: (v) => x + (v / xmax) * (w - 1), Y };
}

/* A pulse-sequence diagram: rows (RF, slice, phase, read, signal), time 0..T across the box, each a
   function of t giving -1..1, drawn up to `upto`; what is still to come drawn faintly (ghost), so that
   one repetition running into the next does not blink; a cursor. A label too long for the room left of
   the box goes on two lines. */
export function sequence(px, box, rows, { T = 1, upto = T, cursor = null, a = 1, ghost = 0 } = {}) {
  const [x, y, w, h] = box, rh = h / rows.length;
  rows.forEach((r, k) => {
    const y0 = y + k * rh + rh / 2;
    const two = r.label.length * 4 > x - 3 && r.label.includes(' '), at = r.label.indexOf(' ');
    if (two) { px.text(r.label.slice(0, at), x - 2, y0 - 5.5, r.c || 'grey', a, 1, 'right'); px.text(r.label.slice(at + 1), x - 2, y0 + 0.8, r.c || 'grey', a, 1, 'right'); }
    else px.text(r.label, x - 2, y0 - 2, r.c || 'grey', a, 1, 'right');
    px.line(x, y0, x + w - 1, y0, 'dkgrey', a);
    let last = null;
    const end = Math.round(w * Math.min(1, upto / T)), M = Math.max(1, Math.ceil(px.k / 3));               // (finer than a unit where the canvas is)
    for (let i = 0; i <= (ghost ? w : end) * M; i++) {
      const v = r.f((i / M / w) * T), q = [x + i / M, y0 - v * (rh / 2 - 1.5)];
      if (last) px.line(last[0], last[1], q[0], q[1], r.cAt?.((i / M / w) * T) || r.c || 'yellow', i / M <= end ? a : a * ghost);
      last = q;
    }
  });
  if (cursor != null) { const cx = x + (cursor / T) * w; px.line(cx, y, cx, y + h, 'white', 0.45 * a, 2); }
}
// pulse shapes for the diagrams: a sinc pulse, a trapezoid, an echo
export const sinc = (t, c, wd, amp = 1) => { const u = (t - c) / wd; if (Math.abs(u) > 3) return 0; return amp * (Math.abs(u) < 1e-6 ? 1 : Math.sin(Math.PI * u) / (Math.PI * u)); };
export const trap = (t, a, b, amp = 1, r = 0.012) => (t < a || t > b ? 0 : amp * Math.min(1, (t - a) / r, (b - t) / r));
export const echo = (t, c, wd, f = 60) => Math.exp(-(((t - c) / wd) ** 2)) * Math.cos((t - c) * f);

// a dotted ellipse (an orbit seen at an angle)
export function ellipse(px, cx, cy, rx, ry, c, a = 1, dash = 2) {
  for (let k = 0; k < 64; k++) {
    if (dash && k % dash) continue;
    const t0 = k / 64 * 2 * Math.PI, t1 = (k + 1) / 64 * 2 * Math.PI;
    px.line(cx + rx * Math.cos(t0), cy + ry * Math.sin(t0), cx + rx * Math.cos(t1), cy + ry * Math.sin(t1), c, a);
  }
}
// a key of coloured swatches and labels down from (x, y)
export function key(px, x, y, rows, a = 1) {
  rows.forEach(([lab, c], i) => { px.rect(x, y + i * 8, 5, 5, c, a); px.text(lab, x + 8, y + i * 8, c, a); });
}
