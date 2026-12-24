/* DXA: THE ZONES A STUDY IS MEASURED IN, and what a person may do to them (pure: no three, no page).
   A scan (`sc`: dxa.js) carries
     sc.zones   what can be dragged. Spine: { cuts, labels, x0, x1 }, the lines between the vertebrae
                from the pelvis up and the box's two sides. Hip: { neck, cut } (core/dxaFemur.js).
                Forearm: { ra, rb }, the band across the radius.
     sc.paint   what was painted by hand, a byte a pixel: 0 as found, INC counted, EXC left out
     sc.out     the vertebrae left out of the spine's result, by name
   and from the two, zoneRois() makes what the numbers are made of: for every zone, the pixels counted. */
import { findLevels } from './dxaSpine.js';
import { placeHip, hipZones, femurBone, trochanterShown, headOf, medialOf, BONE } from './dxaFemur.js';

export const INC = 1, EXC = 2;
/* The vertebrae a spine's result is made of, as a report names them: L1–L4, L1–L3, or L1, L2, L4. */
export const LEVELS = ['L1', 'L2', 'L3', 'L4'];
export function spineSpan(labels) {
  const l = labels.slice().sort(), n = l.length; if (n < 2) return l[0] || '';
  return +l[n - 1][1] - +l[0][1] === n - 1 ? `${l[0]}–${l[n - 1]}` : l.join(', ');
}
export const counted = (rois) => rois.filter((r) => !r.out);
const isHip = (r) => r === 'hipL' || r === 'hipR';
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/* The bone in the picture, as the machine finds it: everything past the edge of bone, and the holes
   wholly inside it (a thin vertebra is mottled, and its marrow is still vertebra). */
export function boneMap(sc, bmd) {
  if (sc.bone) return sc.bone;
  const { nx, nz } = sc, n = nx * nz, out = new Uint8Array(n).fill(1), stack = [];
  const open = (k) => { if (out[k] && !(bmd[k] > BONE)) { out[k] = 0; stack.push(k); } };
  for (let c = 0; c < nx; c++) { open(c); open((nz - 1) * nx + c); }
  for (let r = 0; r < nz; r++) { open(r * nx); open(r * nx + nx - 1); }
  while (stack.length) { const k = stack.pop(), c = k % nx; if (c > 0) open(k - 1); if (c < nx - 1) open(k + 1); if (k >= nx) open(k - nx); if (k + nx < n) open(k + nx); }
  // (a gap bigger than a few millimetres is a gap, not marrow: two ribs can close a ring round soft tissue)
  const seen = new Uint8Array(n), most = 0.15 / (sc.px * sc.px);
  for (let k0 = 0; k0 < n; k0++) {
    if (seen[k0] || !out[k0] || bmd[k0] > BONE) continue;
    const hole = [k0]; seen[k0] = 1;
    for (let q = 0; q < hole.length; q++) { const k = hole[q], c = k % nx; for (const m of [c > 0 ? k - 1 : -1, c < nx - 1 ? k + 1 : -1, k - nx, k + nx]) if (m >= 0 && m < n && !seen[m] && out[m] && !(bmd[m] > BONE)) { seen[m] = 1; hole.push(m); } }
    if (hole.length > most) for (const k of hole) out[k] = 0;
  }
  return (sc.bone = out);
}

/* THE VERTEBRAE'S OWN BONE. The ribs, the transverse processes, the iliac crests and the sacrum's wings are
   bone too, and join on to the column at the sides; counted, they made BMD a matter of how wide the box
   was drawn (1.22 g/cm2 with it close to the spine, 1.13 with it as wide as the picture). So the column's
   two edges are followed row by row, and a row that sticks out past its neighbours is cut back to them,
   with a few millimetres' grace: the edge of a real one is not a ruler's. The box's sides then change
   nothing until they are moved into the vertebrae themselves. */
const GRACE = 0.3, NEAR = 1.6, GAP = 0.9;                            // cm: past the neighbours; how far they reach; a hole that is still the column (a screw seen end on)
export function vertebrae(sc, bmd) {
  if (sc.vert) return sc.vert;
  const { nx, nz, px } = sc, bone = boneMap(sc, bmd), m = Math.round(middle(sc, bmd)), gap = Math.round(GAP / px), L = new Array(nz).fill(null), R = new Array(nz).fill(null);
  for (let r = 0; r < nz; r++) {
    const run = (d) => { let last = null, miss = 0; for (let c = m; c >= 0 && c < nx && miss <= gap; c += d) if (bone[r * nx + c]) { last = c; miss = 0; } else miss++; return last; };
    const a = run(-1), b = run(1); if (a == null || b == null) continue;
    // (a row that runs off the picture is the pelvis or a rib, and says nothing about the column)
    if (a > 0) L[r] = a; if (b < nx - 1) R[r] = b;
  }
  const usual = (e) => { const w = Math.round(NEAR / px), at = (r) => { for (let h = w; h < nz + w; h += w) { const v = []; for (let k = Math.max(0, r - h); k <= Math.min(nz - 1, r + h); k++) if (e[k] != null) v.push(e[k]); if (v.length > w) { v.sort((p, q) => p - q); return v[v.length >> 1]; } } return m; }; return e.map((_, r) => at(r)); };
  const a = usual(L), b = usual(R), more = Math.round(GRACE / px), out = new Uint8Array(nx * nz);
  for (let r = 0; r < nz; r++) for (let c = Math.max(0, a[r] - more); c <= Math.min(nx - 1, b[r] + more); c++) out[r * nx + c] = bone[r * nx + c];
  return (sc.vert = out);
}

/* What the machine finds for itself. */
export function autoZones(sc, bmd) {
  if (sc.region === 'spine') {
    const lv = findLevels(sc, bmd), r = lv.rois; if (!r.length) return null;
    // the box: a centimetre of soft tissue either side of the widest vertebra
    const side = Math.round(1 / sc.px), v = vertebrae(sc, bmd), top = r[r.length - 1].b; let a = lv.col[0], b = lv.col[1];
    for (let k = r[0].a * sc.nx; k < top * sc.nx; k++) if (v[k]) { const c = k % sc.nx; if (c < a) a = c; if (c > b) b = c; }
    return { cuts: [r[0].a, ...r.map((q) => q.b)], labels: r.map((q) => q.label), x0: Math.max(0, a - side), x1: Math.min(sc.nx - 1, b + side) };
  }
  if (isHip(sc.region)) return placeHip(sc, bmd);
  return null;
}
export const cloneZones = (z) => (z ? JSON.parse(JSON.stringify(z)) : z);

/* The pixels each zone covers, and in it the ones counted. */
export function zoneRois(sc, bmd) {
  const { nx, nz, zones: Z, paint } = sc, bone = boneMap(sc, bmd), out = [];
  if (!Z) return out;
  const add = (label, site, area, found, more = {}) => {
    const mask = new Uint8Array(nx * nz); let hand = 0, was = 0;
    for (let k = 0; k < mask.length; k++) {
      if (!area[k]) continue;
      const p = paint ? paint[k] : 0, v = p === INC ? 1 : p === EXC ? 0 : found[k];
      mask[k] = v; was += found[k]; if (v !== found[k]) hand++;
    }
    out.push({ label, site, zone: area, mask, hand: hand / Math.max(1, was), ...more });
  };
  if (sc.region === 'spine') {
    for (let i = 0; i < Z.labels.length; i++) {
      const area = new Uint8Array(nx * nz), a = Z.cuts[i], b = Z.cuts[i + 1];
      for (let r = Math.max(0, a); r < Math.min(nz, b); r++) area.fill(1, r * nx + Z.x0, r * nx + Z.x1 + 1);
      add(Z.labels[i], Z.labels[i], area, vertebrae(sc, bmd), { a, b, x0: Z.x0, x1: Z.x1, out: !!sc.out?.includes(Z.labels[i]) });
    }
  } else if (isHip(sc.region)) {
    const z = hipZones(sc, Z);
    const femur = femurBone(sc, bmd, Z, z.total);
    for (let k = 0; k < femur.length; k++) if (z.total[k] && bone[k] && !femur[k] && k > nx && k < femur.length - nx && femur[k - 1] + femur[k + 1] + femur[k - nx] + femur[k + nx] >= 3) femur[k] = 1;
    add('Neck', 'neck', z.neck, femur); add('Total', 'total', z.total, femur);
  } else {
    const med = sc.forearm.med >= 0 ? 1 : -1, area = new Uint8Array(nx * nz), found = new Uint8Array(nx * nz), pad = Math.round(0.4 / sc.px);
    for (let r = Math.max(0, Z.ra); r < Math.min(nz, Z.rb); r++) {
      const runs = forearmRuns(sc, bmd, r); if (!runs.length) continue;
      const q = runs.reduce((p, s) => (med * (p.a + p.b) <= med * (s.a + s.b) ? p : s)), o = runs.find((s) => s !== q);
      // (toward the ulna no further than half way to it)
      const gap = o ? Math.max(0, Math.floor(((med > 0 ? o.a - q.b : q.a - o.b) - 1) / 2)) : pad, a = q.a - (med > 0 ? pad : Math.min(pad, gap)), b = q.b + (med > 0 ? Math.min(pad, gap) : pad);
      for (let c = Math.max(0, a); c <= Math.min(nx - 1, b); c++) { area[r * nx + c] = 1; if (c >= q.a && c <= q.b) found[r * nx + c] = 1; }
    }
    add('Radius 33%', 'radius33', area, found);
  }
  return out;
}
/* The runs of bone across one row of a forearm. */
const FA_BONE = 0.12;                                                // g/cm2 of HA: bone, not the soft tissue's floor
export function forearmRuns(sc, bmd, r) {
  const { nx, px } = sc, out = []; let a = -1;
  for (let i = 0; i <= nx; i++) { const on = i < nx && bmd[r * nx + i] > FA_BONE; if (on && a < 0) a = i; else if (!on && a >= 0) { if ((i - a) * px >= 0.25) out.push({ a, b: i - 1 }); a = -1; } }
  return out;
}

/* PAINT. A round brush, in pixels of the scan; how = INC, EXC or 0 (as found again). Returns whether
   anything changed. */
export function brush(sc, c, r, rad, how) {
  const { nx, nz } = sc; sc.paint ||= new Uint8Array(nx * nz);
  let did = false;
  for (let y = Math.max(0, Math.ceil(r - rad)); y <= Math.min(nz - 1, Math.floor(r + rad)); y++) for (let x = Math.max(0, Math.ceil(c - rad)); x <= Math.min(nx - 1, Math.floor(c + rad)); x++) {
    if ((x - c) ** 2 + (y - r) ** 2 > rad * rad) continue;
    const k = y * nx + x; if (sc.paint[k] !== how) { sc.paint[k] = how; did = true; }
  }
  return did;
}
/* A POLYGON: every pixel whose middle lies inside the closed line through the points (col, row). A line
   that crosses itself still fills all it goes round. */
export function fillPolygon(sc, pts, how) {
  const { nx, nz } = sc, n = pts.length; if (n < 3) return false; sc.paint ||= new Uint8Array(nx * nz);
  let did = false; const lo = Math.max(0, Math.ceil(Math.min(...pts.map((p) => p[1])))), hi = Math.min(nz - 1, Math.floor(Math.max(...pts.map((p) => p[1]))));
  for (let r = lo; r <= hi; r++) {
    const x = []; for (let i = 0; i < n; i++) { const a = pts[i], b = pts[(i + 1) % n]; if ((a[1] <= r) !== (b[1] <= r)) x.push([a[0] + (r - a[1]) / (b[1] - a[1]) * (b[0] - a[0]), b[1] > a[1] ? 1 : -1]); }
    x.sort((p, q) => p[0] - q[0]); let w = 0;
    for (let i = 0; i + 1 < x.length; i++) { w += x[i][1]; if (!w) continue; for (let c = Math.max(0, Math.ceil(x[i][0])); c <= Math.min(nx - 1, Math.floor(x[i + 1][0])); c++) { const k = r * nx + c; if (sc.paint[k] !== how) { sc.paint[k] = how; did = true; } } }
  }
  return did;
}
// a stroke: the brush drawn along a line, so a quick hand leaves no gaps
export function stroke(sc, from, to, rad, how) {
  const n = Math.max(1, Math.ceil(Math.hypot(to[0] - from[0], to[1] - from[1]) / Math.max(0.5, rad / 2)));
  let did = false; for (let i = 0; i <= n; i++) did = brush(sc, from[0] + (to[0] - from[0]) * i / n, from[1] + (to[1] - from[1]) * i / n, rad, how) || did;
  return did;
}

/* DRAGGING. The grips of a scan's zones, each with where it is (col, row); dragZone() moves one to a
   point. Neighbours share a line, and a line stops 3 rows short of the next, so no zone can turn
   inside out. */
const across = (n, med) => [n[1] * med, -n[0] * med];
export function grips(sc) {
  const Z = sc.zones; if (!Z) return [];
  if (sc.region === 'spine') {
    const m = (Z.x0 + Z.x1) / 2, mid = (Z.cuts[0] + Z.cuts[Z.cuts.length - 1]) / 2;
    return [...Z.cuts.map((r, i) => ({ id: `cut${i}`, at: [m, r - 0.5], line: 'h' })), { id: 'x0', at: [Z.x0 - 0.5, mid], line: 'v' }, { id: 'x1', at: [Z.x1 + 0.5, mid], line: 'v' }];
  }
  if (isHip(sc.region)) {
    const N = Z.neck, q = across(N.n, medialOf(sc.region)), P = (a, b) => [N.c[0] + N.n[0] * a + q[0] * b, N.c[1] + N.n[1] * a + q[1] * b];
    return [{ id: 'turn', at: P(0, N.wid / 2 + 9) }, { id: 'up', at: P(0, N.wid / 2) }, { id: 'down', at: P(0, -N.wid / 2) }, { id: 'near', at: P(-N.len / 2, 0) }, { id: 'far', at: P(N.len / 2, 0) },
      { id: 'cut', at: [clamp(N.c[0] + N.n[0] * 22, 8, sc.nx - 9), clamp(Z.cut - 0.5, 0.5, sc.nz)], line: 'h' }, { id: 'neck', at: N.c.slice(), body: true }];
  }
  const c = sc.nx / 2; return [{ id: 'ra', at: [c, Z.ra - 0.5], line: 'h' }, { id: 'rb', at: [c, Z.rb - 0.5], line: 'h' }, { id: 'band', at: [c, (Z.ra + Z.rb) / 2 - 0.5], body: true }];
}
/* `was`: the zones as they were when the drag began, and `from` where it began. */
export function dragZone(sc, id, to, was, from) {
  const Z = sc.zones, [c, r] = to;
  if (sc.region === 'spine') {
    if (id === 'x0') Z.x0 = clamp(Math.round(c + 0.5), 0, Z.x1 - 6);
    else if (id === 'x1') Z.x1 = clamp(Math.round(c - 0.5), Z.x0 + 6, sc.nx - 1);
    else { const i = +id.slice(3); Z.cuts[i] = clamp(Math.round(r + 0.5), i ? Z.cuts[i - 1] + 3 : 0, i < Z.cuts.length - 1 ? Z.cuts[i + 1] - 3 : sc.nz); }
  } else if (isHip(sc.region)) {
    const N = Z.neck, med = medialOf(sc.region), W = was.neck, q = across(W.n, med), d = [c - W.c[0], r - W.c[1]], a = d[0] * W.n[0] + d[1] * W.n[1], b = d[0] * q[0] + d[1] * q[1];
    const grow = (lo, hi, axis, sign, key) => { const size = clamp(hi - lo, key === 'len' ? 5 : 12, key === 'len' ? 40 : 60), mid = sign > 0 ? lo + size / 2 : hi - size / 2; N[key] = size; N.c = [W.c[0] + axis[0] * mid, W.c[1] + axis[1] * mid]; };
    if (id === 'neck') N.c = [clamp(W.c[0] + c - from[0], 0, sc.nx - 1), clamp(W.c[1] + r - from[1], 0, sc.nz - 1)];
    else if (id === 'up') grow(-W.wid / 2, b, q, 1, 'wid');
    else if (id === 'down') grow(b, W.wid / 2, q, -1, 'wid');
    else if (id === 'far') grow(-W.len / 2, a, W.n, 1, 'len');
    else if (id === 'near') grow(a, W.len / 2, W.n, -1, 'len');
    else if (id === 'cut') Z.cut = clamp(r + 0.5, 0, W.c[1] - 12);
    else if (id === 'turn') { const L = Math.hypot(...d) || 1, u = [d[0] / L, d[1] / L], n = [-u[1] * med, u[0] * med]; if (n[0] * W.n[0] + n[1] * W.n[1] > 0.3) N.n = n; }
  } else {
    const h = was.rb - was.ra;
    if (id === 'band') { Z.ra = clamp(Math.round(was.ra + r - from[1]), 0, sc.nz - h); Z.rb = Z.ra + h; }
    else if (id === 'ra') Z.ra = clamp(Math.round(r + 0.5), 0, Z.rb - 4); else Z.rb = clamp(Math.round(r + 0.5), Z.ra + 4, sc.nz);
  }
}
/* The grip under a point: the nearest within `reach` pixels, small ones before the body of a box. */
export function gripAt(sc, p, reach) {
  let best = null, d0 = reach;
  const Z = sc.zones, G = grips(sc);
  for (const g of G) {
    if (g.body) continue;
    let d = Math.hypot(p[0] - g.at[0], p[1] - g.at[1]);
    // (a spine's line can be taken anywhere along it, as can the hip's distal line and the forearm's)
    if (g.line === 'h' && sc.region === 'spine' && p[0] > Z.x0 - 3 && p[0] < Z.x1 + 3) d = Math.min(d, Math.abs(p[1] - g.at[1]));
    if (g.line === 'v' && p[1] > Z.cuts[0] - 3 && p[1] < Z.cuts[Z.cuts.length - 1] + 3) d = Math.min(d, Math.abs(p[0] - g.at[0]) + 0.5);
    if (g.line === 'h' && sc.region !== 'spine') d = Math.min(d, Math.abs(p[1] - g.at[1]) + 0.5);
    if (d < d0) { d0 = d; best = g; }
  }
  if (best) return best;
  for (const g of G) {
    if (!g.body) continue;
    if (isHip(sc.region)) { const N = Z.neck, q = across(N.n, medialOf(sc.region)), d = [p[0] - N.c[0], p[1] - N.c[1]]; if (Math.abs(d[0] * N.n[0] + d[1] * N.n[1]) <= N.len / 2 && Math.abs(d[0] * q[0] + d[1] * q[1]) <= N.wid / 2) return g; } else if (p[1] >= Z.ra && p[1] <= Z.rb) return g;
  }
  return null;
}
/* The outline of the neck's box, corner by corner. */
export function neckCorners(sc) {
  const N = sc.zones.neck, q = across(N.n, medialOf(sc.region)), P = (a, b) => [N.c[0] + N.n[0] * a + q[0] * b, N.c[1] + N.n[1] * a + q[1] * b], l = N.len / 2, w = N.wid / 2;
  return [P(-l, w), P(l, w), P(l, -w), P(-l, -w)];
}

/* IS ANYTHING CUT OFF? What the study needs and the picture has not got, each with the side it ran out
   of: the reason to put the arm right and scan again. */
export function cutOff(sc, bmd) {
  const out = [], Z = sc.zones, { nx, nz, px } = sc, bone = boneMap(sc, bmd);
  if (sc.region === 'spine') {
    const has = new Set(Z?.labels || []);
    if (!has.size) return [{ side: 'top', text: 'No lumbar levels in the image' }];
    const top = Z.cuts[Z.cuts.length - 1], low = ['L4', 'L3', 'L2', 'L1'].filter((l) => !has.has(l));
    const above = low.filter((l) => l < Z.labels[Z.labels.length - 1]), below = low.filter((l) => l > Z.labels[0]);
    if (above.length) out.push({ side: 'top', text: `${above.sort().join(' and ')} cut off at the top` });
    else if ((nz - top) * px < 0.6) out.push({ side: 'top', text: 'No T12 above L1 to count from' });
    if (below.length) out.push({ side: 'bottom', text: `${below.sort().join(' and ')} cut off at the bottom` });
    else if (Z.cuts[0] * px < 0.6) out.push({ side: 'bottom', text: 'No L5 below L4 to count from' });
    let a = 0, b = 0; for (let r = Z.cuts[0]; r < top; r++) { a += bone[r * nx]; b += bone[r * nx + nx - 1]; }
    const h = (top - Z.cuts[0]) * 0.4;
    if (Z.x0 <= 1 && a > h) out.push({ side: 'right', text: 'The spine is cut off at the side' });
    if (Z.x1 >= nx - 2 && b > h) out.push({ side: 'left', text: 'The spine is cut off at the side' });
  } else if (isHip(sc.region)) {
    if (!Z) return [{ side: 'top', text: 'The femoral neck is not in the image' }];
    const med = medialOf(sc.region), H = headOf(sc), lat = med > 0 ? 0 : nx - 1, side = med > 0 ? 'right' : 'left';
    if (Z.neck.c[1] - 4.4 / px < 0) out.push({ side: 'bottom', text: 'The shaft below the lesser trochanter is cut off' });
    const total = femurBone(sc, bmd, Z, hipZones(sc, { neck: Z.neck, cut: -1 }).total);
    let n = 0; for (let r = 0; r < nz; r++) n += total[r * nx + lat];
    if (n * px > 0.5) out.push({ side, text: 'The greater trochanter is cut off at the side' });
    if (H.c[1] + H.r * 0.75 > nz - 1) out.push({ side: 'top', text: 'The femoral head is cut off at the top' });
    const inner = H.c[0] + med * H.r * 0.7; if (inner < 0 || inner > nx - 1) out.push({ side: med > 0 ? 'left' : 'right', text: 'The femoral head is cut off at the side' });
  } else if (sc.axes?.why) out.push({ side: sc.forearm?.up >= 0 ? 'bottom' : 'top', text: sc.axes.why.replace(/^./, (c) => c.toUpperCase()) });
  return out;
}

/* CAN TWO STUDIES BE COMPARED? BMD is mineral over AREA, so a zone drawn longer or wider than last time
   changes the number with no change in the bone. The zones have to match first.
     length     within 3 pixels: one bone-density centre's rule for the whole spine zone, in the ISCD
                DXA Atlas (which says it is not a consensus)
     area       within 5 %: the same atlas, from other centres
     levels     the same vertebrae: one left out of either study is left out of both
     rotation   the hip: the same amount of lesser trochanter showing (its size, shape and place are
                what the leg's turn is judged by at follow-up); no published figure, so the limit here
                is the simulator's: about 7 degrees of leg turn
     painting   not more than 5 % of a zone's bone changed by hand (the CLSA study's rule)
   What cannot be put right by moving a zone needs the patient positioned again. */
export const LIMIT = { len: 3, area: 5, hand: 0.05, shown: 0.35, turn: 6 };
export function compareZones(cur, prev, sameLoss = null) {
  const by = (s, l) => s.rois.find((r) => r.label === l), rows = [], checks = [], fix = [];
  const pc = (a, b) => (b > 0 ? 100 * (a / b - 1) : 0), Zc = cur.zones, Zp = prev.zones;
  if (!Zc || !Zp || !cur.rois.length) return { rows, checks, ok: false, fix: ['No zones to compare'], rescan: true };
  let rescan = false;
  const row = (label, len, c, p, sum) => { const area = pc(c.area, p.area), r = { label, len, area, bmd: pc(c.bmd, p.bmd), bmdCur: c.bmd, bmdPrev: p.bmd, lenOk: len == null || Math.abs(len) <= LIMIT.len, areaOk: Math.abs(area) <= LIMIT.area, sum }; rows.push(r); return r; };
  const spell = (n, big, small) => `${Math.abs(n)} px ${n > 0 ? big : small}`;
  if (cur.region === 'spine') {
    const shared = LEVELS.filter((l) => by(cur, l) && by(prev, l) && !by(cur, l).out && !by(prev, l).out), lost = prev.rois.filter((r) => !r.out && !by(cur, r.label)).map((r) => r.label);
    const tot = (s) => { let area = 0, bmc = 0, len = 0; for (const l of shared) { const r = by(s, l); area += r.area; bmc += r.bmc; len += r.b - r.a; } return { area, bmd: area > 0 ? bmc / area : 0, len }; };
    for (const l of shared) { const c = by(cur, l), p = by(prev, l), r = row(l, (c.b - c.a) - (p.b - p.a), c, p); if (!r.lenOk) fix.push(`${l} is ${spell(r.len, 'longer', 'shorter')}`); else if (!r.areaOk) fix.push(`${l}: area ${r.area > 0 ? '+' : ''}${r.area.toFixed(0)} %`); }
    if (shared.length) { const c = tot(cur), p = tot(prev), r = row(spineSpan(shared), c.len - p.len, c, p, true); if (!r.lenOk) fix.unshift(`The whole zone is ${spell(r.len, 'longer', 'shorter')}`); }
    checks.push({ label: 'Same levels', ok: !lost.length && shared.length > 1, value: lost.length ? `${lost.sort().join(', ')} missing` : spineSpan(shared) || 'none' }); if (shared.length < 2 && !lost.length) fix.unshift('Fewer than two vertebrae to compare');
    if (lost.length) { rescan = true; fix.unshift(`${lost.join(', ')} missing from this image`); }
  } else if (isHip(cur.region)) {
    const N = Zc.neck, M = Zp.neck, dl = Math.round(N.len - M.len), dw = Math.round(N.wid - M.wid), cutC = N.c[1] - Zc.cut, cutP = M.c[1] - Zp.cut, dc = Math.round(cutC - cutP);
    const n = row('Neck', dl, by(cur, 'Neck'), by(prev, 'Neck')), t = row('Total', dc, by(cur, 'Total'), by(prev, 'Total'), true);
    if (!n.lenOk) fix.push(`The neck box is ${spell(dl, 'longer', 'shorter')}`); if (!n.areaOk) fix.push(`Femoral neck: area ${n.area > 0 ? '+' : ''}${n.area.toFixed(0)} %`);
    if (!t.lenOk && dc < 0 && Zc.cut <= 1) { rescan = true; fix.push('The image ends above last time\'s distal line'); } else if (!t.lenOk) fix.push(`The total hip zone is ${spell(dc, 'longer', 'shorter')}`); else if (!t.areaOk) fix.push(`Total hip: area ${t.area > 0 ? '+' : ''}${t.area.toFixed(0)} %`);
    checks.push({ label: 'Neck box width', ok: Math.abs(dw) <= LIMIT.len, value: `${dw > 0 ? '+' : ''}${dw} px` }); if (Math.abs(dw) > LIMIT.len) fix.push(`The neck box is ${spell(dw, 'wider', 'narrower')}`);
    const turn = (Math.atan2(N.n[1], Math.abs(N.n[0])) - Math.atan2(M.n[1], Math.abs(M.n[0]))) * 180 / Math.PI; checks.push({ label: 'Neck box angle', ok: Math.abs(turn) <= LIMIT.turn, value: `${turn > 0 ? '+' : ''}${turn.toFixed(0)}°` }); if (Math.abs(turn) > LIMIT.turn) fix.push('The neck box lies at another angle');
    const a = trochanterShown(cur, cur.bmdMap, Zc), b = trochanterShown(prev, prev.bmdMap, Zp), known = a != null && b != null, same = known && Math.abs(a - b) <= LIMIT.shown;
    checks.push({ label: 'Lesser trochanter', ok: same, value: !known ? 'not in the image' : same ? 'the same' : a > b ? 'shows more' : 'shows less' });
    if (!same) { rescan = true; fix.unshift(!known ? 'The lesser trochanter is not in the image' : `The leg is turned ${a > b ? 'less' : 'further'} in than last time`); }
  } else {
    const c = by(cur, 'Radius 33%'), p = by(prev, 'Radius 33%'), up = (s) => Math.round((s.zones.ra + s.zones.rb) / 2 - (s.axes?.styloidRow ?? 0)) * (s.forearm.up >= 0 ? 1 : -1), dh = (Zc.rb - Zc.ra) - (Zp.rb - Zp.ra), ds = up(cur) - up(prev);
    const r = row('Radius 33%', dh, c, p, true); if (!r.lenOk) fix.push(`The zone is ${spell(dh, 'longer', 'shorter')}`); else if (!r.areaOk) fix.push(`Area ${r.area > 0 ? '+' : ''}${r.area.toFixed(0)} %`);
    checks.push({ label: 'From the styloid', ok: Math.abs(ds) <= LIMIT.len, value: `${ds > 0 ? '+' : ''}${ds} px` }); if (Math.abs(ds) > LIMIT.len) fix.push(`The zone is ${spell(ds, 'too far up', 'too far down')}`);
  }
  const hand = Math.max(0, ...counted(cur.rois).map((r) => r.hand || 0)); checks.push({ label: 'Painted by hand', ok: hand <= LIMIT.hand, value: `${(100 * hand).toFixed(1)} %` }); if (hand > LIMIT.hand) fix.push('Too much painted by hand');
  return { rows, checks, fix, rescan, ok: !fix.length };
}

/* THE PREVIOUS STUDY'S ZONES, laid on this picture: the same sizes, put where the same bone is now. */
export function copyZones(sc, bmd, prev) {
  const Z = cloneZones(prev.zones); if (!Z) return null;
  let dc = 0, dr = 0;
  if (sc.region === 'spine') {
    // the crest says roughly where; the picture itself, where exactly (never a whole vertebra out)
    const g = Math.round(((sc.crestCm - sc.z0) - (prev.crestCm - prev.z0)) / sc.px), m = slide(sc, bmd, prev, [Math.round(((Z.x0 + Z.x1) / -2) + middle(sc, bmd)), g], 10, 11); dc = m[0]; dr = m[1];
    Z.cuts = Z.cuts.map((r) => clamp(r + dr, 0, sc.nz)); Z.x0 = clamp(Z.x0 + dc, 0, sc.nx - 8); Z.x1 = clamp(Z.x1 + dc, Z.x0 + 6, sc.nx - 1);
    // (a level the picture has not got all of is left off it)
    while (Z.labels.length && Z.cuts[1] - Z.cuts[0] < 12) { Z.cuts.shift(); Z.labels.shift(); }
    while (Z.labels.length && Z.cuts[Z.cuts.length - 1] - Z.cuts[Z.cuts.length - 2] < 12) { Z.cuts.pop(); Z.labels.pop(); }
    if (!Z.labels.length) return null;
  } else if (isHip(sc.region)) {
    const a = placeHip(sc, bmd), b = placeHip(prev, prev.bmdMap); if (!a || !b) return null;
    const m = slide(sc, bmd, prev, [Math.round(a.neck.c[0] - b.neck.c[0]), Math.round(a.neck.c[1] - b.neck.c[1])], 6, 6); dc = m[0]; dr = m[1];
    Z.neck.c = [Z.neck.c[0] + dc, Z.neck.c[1] + dr]; Z.cut = Math.max(0, Z.cut + dr);
  } else {
    dr = Math.round((sc.axes?.styloidRow ?? 0) - (prev.axes?.styloidRow ?? 0)); const h = Z.rb - Z.ra; Z.ra = clamp(Z.ra + dr, 0, sc.nz - h); Z.rb = Z.ra + h;
  }
  let paint = null;
  if (prev.paint) { paint = new Uint8Array(sc.nx * sc.nz); for (let r = 0; r < sc.nz; r++) for (let c = 0; c < sc.nx; c++) { const x = c - dc, y = r - dr; if (x >= 0 && y >= 0 && x < prev.nx && y < prev.nz) paint[r * sc.nx + c] = prev.paint[y * prev.nx + x]; } }
  // (left out of either: a level spoilt since is no more use today for having been sound last time)
  const out = LEVELS.filter((l) => prev.out?.includes(l) || sc.out?.includes(l)); return { zones: Z, paint, out: out.length && out.length < 4 ? out : null };
}
function middle(sc, bmd) { const b = boneMap(sc, bmd); let s = 0, n = 0; const col = new Float32Array(sc.nx); for (let r = 0; r < sc.nz; r++) for (let c = 0; c < sc.nx; c++) col[c] += b[r * sc.nx + c]; let m = 0; for (const v of col) m = Math.max(m, v); for (let c = 0; c < sc.nx; c++) if (col[c] > m * 0.8) { s += c; n++; } return n ? s / n : sc.nx / 2; }
/* The shift that lays one picture on the other best, looked for round a first guess: the mean difference
   in bone mineral over what they share, each scaled to its own (the bone may have thinned). */
function slide(sc, bmd, prev, guess, rx, ry) {
  const A = bmd, B = prev.bmdMap, mean = (m) => { let s = 0; for (const v of m) s += v; return s / m.length || 1; }, ka = 1 / mean(A), kb = 1 / mean(B);
  const cost = (dc, dr) => {
    let s = 0, n = 0;
    for (let r = Math.max(0, dr); r < Math.min(sc.nz, prev.nz + dr); r += 2) for (let c = Math.max(0, dc); c < Math.min(sc.nx, prev.nx + dc); c += 2) { s += Math.min(3, Math.abs(A[r * sc.nx + c] * ka - B[(r - dr) * prev.nx + c - dc] * kb)); n++; }
    return n > 400 ? s / n : Infinity;
  };
  let best = [guess[0], guess[1]], m = Infinity;
  for (let y = -ry; y <= ry; y++) for (let x = -rx; x <= rx; x++) { const v = cost(guess[0] + x, guess[1] + y); if (v < m) { m = v; best = [guess[0] + x, guess[1] + y]; } }
  return best;
}
