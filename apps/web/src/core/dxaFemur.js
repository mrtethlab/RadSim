/* DXA: THE PROXIMAL FEMUR'S TWO ZONES, the femoral neck and the total hip (pure: no three, no page).
   A diagnosis is made at these two and at no other part of the hip, so they are the only ones drawn.

   The femur cannot be cut out of the image by its brightness: a ray through the hip crosses ilium,
   acetabulum, head and ischium stacked on each other. What can be found is THE NARROWEST PART OF THE
   NECK: the one place where a line square to the bone runs from soft tissue to soft tissue over
   nothing but neck. It is looked for over every angle a neck can lie at, and it gives the neck's
   middle, its axis and its width together, so nothing is hung on an assumed neck-shaft angle or on a
   shaft that may hardly be in the picture.

   Coordinates are (col, row): +row superior, +col +x in the room. Everything a person can move is in
   `hip`: the neck's box and the distal line. The masks are made from it (hipZones), by the finder and
   by the hand that drags it alike. */
export const NECK_LEN = 1.5;           // cm along the neck: the General Electrons Loonar's neck box
export const NECK_SIDE = 0.4;          // cm of soft tissue the box takes in either side of the neck
export const CUT_BELOW = 5;          // cm down from the neck's middle to the distal line: 1 cm past the lesser trochanter
export const BONE = 0.5;               // g/cm2 (uncalibrated): the edge of bone
const VALLEY = 0.15;                   // cm: how much wider than the narrowest line still counts as nearly as narrow
const CLEAR = 0.7;                     // cm out from there: the narrowest line runs along the ball of the head, and none of the head is scored

const at = (sc, m, c, r) => { const i = Math.round(c), j = Math.round(r); return i < 0 || j < 0 || i >= sc.nx || j >= sc.nz ? NaN : m[j * sc.nx + i]; };
// between pixels, so a width does not go in steps
function smooth(sc, m, c, r) {
  if (c < 0 || r < 0 || c > sc.nx - 1 || r > sc.nz - 1) return NaN;
  const i = Math.min(sc.nx - 2, c | 0), j = Math.min(sc.nz - 2, r | 0), p = c - i, q = r - j, o = j * sc.nx + i;
  return (m[o] * (1 - p) + m[o + 1] * p) * (1 - q) + (m[o + sc.nx] * (1 - p) + m[o + sc.nx + 1] * p) * q;
}
// from a point in bone, out along (dx, dy) to the edge: its distance, or null if the picture ends first
function edge(sc, m, c, r, dx, dy, far) {
  let was = null;
  for (let t = 0; t <= far; t += 0.5) {
    const v = smooth(sc, m, c + dx * t, r + dy * t);
    if (Number.isNaN(v)) return null;
    if (v <= BONE) return was == null ? null : t - 0.5 * (BONE - v) / Math.max(1e-6, was - v);
    was = v;
  }
  return null;
}

export const medialOf = (region) => (region === 'hipL' ? 1 : -1);      // columns rise toward the midline for a left hip

/* The head's middle, from the landmark the arm was driven by (the largest ball in the joint, which
   settles up in the socket's roof: 1.2 cm above and 0.8 medial of the head's own). */
export function headOf(sc) {
  const med = medialOf(sc.region);
  return { c: [(sc.headX - sc.x0) / sc.px - 0.5 - med * 0.75 / sc.px, (sc.trochZ - sc.z0) / sc.px - 0.5 - 1.15 / sc.px],
    r: Math.min(2.6, Math.max(1.7, sc.headR || 2.2)) / sc.px };
}

export function findNeck(sc, bmd) {
  if (sc.headX == null || sc.trochZ == null) return null;
  const { px } = sc, med = medialOf(sc.region), H = headOf(sc).c, all = [];
  let min = Infinity;
  for (let deg = 20; deg <= 56; deg += 2) {
    const a = deg * Math.PI / 180, n = [-med * Math.cos(a), -Math.sin(a)], q = across(n, med);
    for (let t = 1.4 / px; t <= 5 / px; t += 1) for (const o of [-0.8, 0, 0.8]) {
      const c = H[0] + n[0] * t + q[0] * o / px, r = H[1] + n[1] * t + q[1] * o / px;
      const up = edge(sc, bmd, c, r, q[0], q[1], 4 / px); if (up == null) continue;
      const dn = edge(sc, bmd, c, r, -q[0], -q[1], 4 / px); if (dn == null) continue;
      const w = up + dn; if (w * px < 1.8 || w * px > 5) continue;
      all.push({ w, deg, c: [c + q[0] * (up - dn) / 2, r + q[1] * (up - dn) / 2] }); min = Math.min(min, w);
    }
  }
  if (!all.length) return null;
  /* The valley round the narrowest line is flat: over ten degrees the width changes by a pixel, so the
     single narrowest line jumped about from scan to scan and took the neck's density with it (9 %).
     Its middle is the average of every line nearly as narrow, and holds still. */
  let W = 0, D = 0, x = 0, y = 0;
  for (const k of all) { const g = Math.exp(-(k.w - min) * px / VALLEY); W += g; D += g * k.deg; x += g * k.c[0]; y += g * k.c[1]; }
  const deg = D / W, a = deg * Math.PI / 180, n = [-med * Math.cos(a), -Math.sin(a)], q = across(n, med), c = [x / W + n[0] * CLEAR / px, y / W + n[1] * CLEAR / px];
  // (neither side reaches past the neck's own: a leg turned out has the greater trochanter right behind it)
  const most = min / 2 + 0.5 / px, [up, dn] = [1, -1].map((s) => { const e = edge(sc, bmd, c[0], c[1], s * q[0], s * q[1], 4 / px); return e && Math.min(e, most); });
  return { w: up != null && dn != null ? up + dn : min, deg, n, q, c: up != null && dn != null ? [c[0] + q[0] * (up - dn) / 2, c[1] + q[1] * (up - dn) / 2] : c };
}
// square to the neck, toward the head end
const across = (n, med) => [n[1] * med, -n[0] * med];

/* The zones as they can be moved: the neck's box (its middle, the direction of the neck, its length
   along the neck and its width across it) and the distal line, level across the picture as a console
   draws it. (Laid square to the shaft instead, it swung with every rotation of the leg: the lesser
   trochanter standing out of the shaft tilted the fit by 14 degrees.) */
export function placeHip(sc, bmd) {
  const { px } = sc;
  let n = findNeck(sc, bmd);
  if (!n) {                              // (a leg turned far out shows no neck to find: a box where one would be, to be dragged)
    if (sc.headX == null || sc.trochZ == null) return null;
    const med = medialOf(sc.region), H = headOf(sc).c, a = 43 * Math.PI / 180, v = [-med * Math.cos(a), -Math.sin(a)];
    n = { c: [H[0] + v[0] * 2.4 / px, H[1] + v[1] * 2.4 / px], n: v, w: 3.8 / px, deg: 43, guessed: true };
    if (n.c[0] < 0 || n.c[1] < 0 || n.c[0] >= sc.nx || n.c[1] >= sc.nz) return null;
  }
  return { neck: { c: n.c.slice(), n: n.n.slice(), len: NECK_LEN / px, wid: n.w + 2 * NECK_SIDE / px }, cut: n.c[1] - CUT_BELOW / px, width: n.w * px, deg: n.deg };
}
/* Which pixels lie in the neck's box, and which in the total hip: the box, and all of the femur out past
   its far edge, down to the distal line. Nothing on the head's side of the box is ever in it. */
export function hipZones(sc, hip) {
  const { nx, nz } = sc, neck = new Uint8Array(nx * nz), total = new Uint8Array(nx * nz), N = hip.neck;
  const q = across(N.n, medialOf(sc.region)), hl = N.len / 2, hw = N.wid / 2;
  for (let r = 0; r < nz; r++) for (let c = 0; c < nx; c++) {
    const a = (c - N.c[0]) * N.n[0] + (r - N.c[1]) * N.n[1], b = (c - N.c[0]) * q[0] + (r - N.c[1]) * q[1], k = r * nx + c;
    if (Math.abs(a) <= hl && Math.abs(b) <= hw) { neck[k] = total[k] = 1; continue; }
    if (r < hip.cut) continue;
    // past the box; and above it, the trochanter's tip leaning back over the neck
    if (a > hl || (a > -hl && b > hw)) total[k] = 1;
  }
  return { neck, total };
}
/* The femur's own bone in a zone: what hangs together with the neck's middle. (The ischium lies in the
   same rows, and is another bone.) */
export function femurBone(sc, bmd, hip, zone) {
  const { nx, nz } = sc, out = new Uint8Array(nx * nz), stack = [], [c0, r0] = hip.neck.c.map(Math.round);
  const add = (c, r) => { const k = r * nx + c; if (c >= 0 && r >= 0 && c < nx && r < nz && !out[k] && zone[k] && bmd[k] > BONE) { out[k] = 1; stack.push(k); } };
  for (let d = -2; d <= 2; d++) for (let e = -2; e <= 2; e++) add(c0 + d, r0 + e);
  while (stack.length) { const k = stack.pop(), c = k % nx, r = (k / nx) | 0; add(c - 1, r); add(c + 1, r); add(c, r - 1); add(c, r + 1); }
  return out;
}

/* HOW FAR THE LEG IS TURNED IN, as it is judged from the picture: by how much of the lesser trochanter
   stands out of the femur's inner border (cm2 past the straight line from the neck to the shaft).
   Turned in 20 degrees it hides behind the shaft; with the leg straight it shows. A follow-up is only
   the same picture if it shows the same. */
export function trochanterShown(sc, bmd, hip) {
  const { nx, nz, px } = sc, med = medialOf(sc.region), N = hip.neck, bone = femurBone(sc, bmd, hip, hipZones(sc, { neck: N, cut: -1 }).total);
  const inner = (r) => { for (let i = 0; i < nx; i++) { const c = med > 0 ? nx - 1 - i : i; if (bone[r * nx + c]) return c * med; } return null; };
  const r1 = Math.round(N.c[1] - 1.6 / px), r0 = Math.max(1, Math.round(N.c[1] - 5.4 / px));
  if (r1 <= r0 || r1 >= nz || N.c[1] - 4.2 / px < 0) return null;       // (the shaft is not in the picture)
  const e0 = inner(r0), e1 = inner(r1); if (e0 == null || e1 == null) return null;
  let n = 0; for (let r = r0; r <= r1; r++) { const e = inner(r); if (e != null) n += Math.max(0, e - (e0 + (e1 - e0) * (r - r0) / (r1 - r0))); }
  return n * px * px;
}
