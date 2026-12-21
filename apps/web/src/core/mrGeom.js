/* ============================================================================
   SLICE GEOMETRY — where a stack of slices lies, and how it is drawn and dragged.

   Two frames. The SCANNER's: DICOM's patient axes with the isocentre at the origin (+x the patient's
   left, +y posterior, +z superior), which is what the operator prescribes in. The MODEL's: the
   volume's own millimetres. A patient never lies perfectly straight, so the two differ by a small
   turn as well as a shift: pose = { o, R }, x_model = o + R x_scanner.

   A stack is { c, r, q, n, slices, thk, gap }: its centre, the image's right and down, its normal.
   ============================================================================ */
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const add = (a, b, k = 1) => [a[0] + k * b[0], a[1] + k * b[1], a[2] + k * b[2]];
export const len = (a) => Math.hypot(a[0], a[1], a[2]);
export const unit = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const DEG = Math.PI / 180;

/* A vector turned about a unit axis, degrees. */
export function turn(v, k, deg) {
  const c = Math.cos(deg * DEG), s = Math.sin(deg * DEG), d = dot(v, k) * (1 - c), x = cross(k, v);
  return [v[0] * c + x[0] * s + k[0] * d, v[1] * c + x[1] * s + k[1] * d, v[2] * c + x[2] * s + k[2] * d];
}
export const apply = (R, v) => [dot(R[0], v), dot(R[1], v), dot(R[2], v)];
export const applyT = (R, v) => [R[0][0] * v[0] + R[1][0] * v[1] + R[2][0] * v[2], R[0][1] * v[0] + R[1][1] * v[1] + R[2][1] * v[2], R[0][2] * v[0] + R[1][2] * v[1] + R[2][2] * v[2]];
/* pitch about x (nodding), yaw about z (looking aside), roll about y (ear to shoulder), degrees */
export function rotation(pitch = 0, yaw = 0, roll = 0) {
  const col = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map((v) => turn(turn(turn(v, [1, 0, 0], pitch), [0, 0, 1], yaw), [0, 1, 0], roll));
  return [0, 1, 2].map((i) => [col[0][i], col[1][i], col[2][i]]);
}
export const toModel = (pose, x) => add(pose.o, apply(pose.R, x));
export const toScanner = (pose, x) => applyT(pose.R, add(x, pose.o, -1));

/* The three standard planes as images are hung: axial and coronal with the patient's right on the
   viewer's left, sagittal with the front of the patient on the left. */
export const PLANES = {
  ax: { r: [1, 0, 0], q: [0, 1, 0], n: [0, 0, 1], name: 'Transversal', letter: 'T' },
  sag: { r: [0, 1, 0], q: [0, 0, -1], n: [-1, 0, 0], name: 'Sagittal', letter: 'S' },
  cor: { r: [1, 0, 0], q: [0, 0, -1], n: [0, 1, 0], name: 'Coronal', letter: 'C' },
};
export function stack(orient, c, o = {}) {
  const P = PLANES[orient]; let { r, q, n } = P;
  if (o.tilt) { q = turn(q, r, o.tilt); n = turn(n, r, o.tilt); }          // about the image's horizontal
  if (o.turn) { r = turn(r, q, o.turn); n = turn(n, q, o.turn); }          // about its vertical
  if (o.spin) { r = turn(r, n, o.spin); q = turn(q, n, o.spin); }          // in its own plane
  return { orient, c: [...c], r, q, n };
}
export const pitchOf = (s) => s.thk * (1 + (s.gap || 0));
export const extentOf = (s) => (s.slices - 1) * pitchOf(s) + s.thk;
/* the centre of slice i (0 at the first; the stack runs along +n) */
export const sliceCentre = (s, i) => add(s.c, s.n, (i - (s.slices - 1) / 2) * pitchOf(s));

/* How the console writes an orientation: the plane it is nearest, then how far it leans and where.
   "T > C -12.0" is a transversal tipped 12 degrees toward coronal. */
export function orientText(g) {
  const n = g.n.map((v) => v), a = n.map(Math.abs), L = ['S', 'C', 'T'], i = a.indexOf(Math.max(...a));
  const s = Math.sign(n[i]) || 1, rest = [0, 1, 2].filter((k) => k !== i).sort((p, q) => a[q] - a[p]);
  const t1 = Math.atan2(s * n[rest[0]], a[i]) / DEG, t2 = Math.asin(Math.max(-1, Math.min(1, s * n[rest[1]]))) / DEG;
  const nm = { S: 'Sagittal', C: 'Coronal', T: 'Transversal' }[L[i]];
  if (Math.abs(t1) < 0.05) return nm;
  let o = `${L[i]} > ${L[rest[0]]} ${t1.toFixed(1)}`;
  if (Math.abs(t2) >= 0.05) o += ` > ${L[rest[1]]} ${t2.toFixed(1)}`;
  return o;
}
/* A position off the isocentre, as the console writes it: L 3.2 P 12.0 H 45.1 */
export function posText(c) {
  const f = (v, p, m) => `${v >= 0 ? p : m} ${Math.abs(v).toFixed(1)}`;
  return `${f(c[0], 'L', 'R')}  ${f(c[1], 'P', 'A')}  ${f(c[2], 'H', 'F')}`;
}
/* The letters at an image's edges: which way the patient is along a direction. */
export function edgeLetter(v) {
  const a = v.map(Math.abs), order = [0, 1, 2].sort((p, q) => a[q] - a[p]), N = [['R', 'L'], ['A', 'P'], ['F', 'H']];
  return order.filter((k, i) => a[k] > (i ? 0.26 : 0)).slice(0, 2).map((k) => N[k][v[k] > 0 ? 1 : 0]).join('');
}

/* A STACK DRAWN ON ANOTHER IMAGE. view: { c, r, q, n } of the image shown. Returns, in millimetres on
   the view (u to its right, v down from its centre):
     { kind: 'lines', lines: [[u0, v0, u1, v1] a slice], edge: the box round the lot, dir }  when the
       slices cut the view, or { kind: 'face', poly } when they lie nearly in it. */
export function project(st, view, fov, fovPhase = fov, phase = 'r') {
  const uv = (p) => { const d = add(p, view.c, -1); return [dot(d, view.r), dot(d, view.q)]; };
  const hr = (phase === 'r' ? fovPhase : fov) / 2, hq = (phase === 'q' ? fovPhase : fov) / 2;
  const cosn = Math.abs(dot(st.n, view.n));
  if (cosn > 0.8) {                                                     // face on: the field's rectangle
    const cs = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => uv(add(add(st.c, st.r, a * hr), st.q, b * hq)));
    return { kind: 'face', poly: cs };
  }
  // where slice planes cross the view: the line along n x view.n, as long as the field is that way
  const d = unit(cross(st.n, view.n));
  const half = Math.min(hr / Math.max(1e-6, Math.abs(dot(d, st.r))), hq / Math.max(1e-6, Math.abs(dot(d, st.q))));
  const lines = [], w = view.n, m = unit(cross(d, w));                   // m: in the view, across the slices
  for (let i = 0; i < st.slices; i++) {
    const c = sliceCentre(st, i), t = dot(add(view.c, c, -1), w);        // move within the slice to the view's plane
    const k = add(w, st.n, -dot(w, st.n)), kk = dot(k, w);
    const p = kk > 1e-6 ? add(c, k, t / kk) : c;
    const a = uv(add(p, d, -half)), b = uv(add(p, d, half)); lines.push([...a, ...b]);
  }
  return { kind: 'lines', lines, dir: [dot(d, view.r), dot(d, view.q)], across: [dot(m, view.r), dot(m, view.q)], half };
}
/* The same stack moved by (du, dv) mm on a view, or turned about the view's normal. */
export const moveOn = (st, view, du, dv) => ({ ...st, c: add(add(st.c, view.r, du), view.q, dv) });
export function turnOn(st, view, deg) {
  return { ...st, r: unit(turn(st.r, view.n, deg)), q: unit(turn(st.q, view.n, deg)), n: unit(turn(st.n, view.n, deg)) };
}

/* HOW WELL A STACK SUITS WHAT IT WAS FOR. want: { c, n, cover: [[x, y, z] ...] } in the scanner's
   frame: the reference plane and the anatomy that has to be inside. Returns the angle between the
   planes (degrees) and the share of the anatomy the stack holds. */
export function judge(st, want, fov, fovPhase, phase) {
  const angle = Math.acos(Math.min(1, Math.abs(dot(st.n, want.n)))) / DEG;
  const h = extentOf(st) / 2 + 0.6 * st.thk, hr = (phase === 'r' ? fovPhase : fov) / 2, hq = (phase === 'q' ? fovPhase : fov) / 2;
  const inside = want.cover.filter((p) => { const d = add(p, st.c, -1); return Math.abs(dot(d, st.n)) <= h && Math.abs(dot(d, st.r)) <= hr && Math.abs(dot(d, st.q)) <= hq; });
  return { angle, cover: want.cover.length ? inside.length / want.cover.length : 1 };
}
