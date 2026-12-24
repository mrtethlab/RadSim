/* SOFT FORMS for the films' models: a skin drawn through sections or along a path, so a body, a
   moulded tray or a cloth has one smooth surface instead of being put together from cylinders and
   boxes. Units: cm. */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

export const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const pw = (s, e) => Math.sign(s) * Math.abs(s) ** e;

// a box with rounded edges
export const rbox = (w, h, d, r = 0.5, seg = 3) => new RoundedBoxGeometry(w, h, d, seg, Math.max(0.01, Math.min(r, w / 2 - 1e-3, h / 2 - 1e-3, d / 2 - 1e-3)));

/* A sheet fn(u, v) -> [x, y, z], u and v 0..1, in nu x nv cells, its face the side dP/du x dP/dv
   points to. closeU: u 1 is u 0 again (a tube), its seam shaded as one surface. */
export function sheet(nu, nv, fn, { closeU = false, closeV = false } = {}) {
  const pos = [], uv = [], idx = [];
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { pos.push(...fn(closeU && i === nu ? 0 : i / nu, closeV && j === nv ? 0 : j / nv)); uv.push(i / nu, j / nv); }
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = j * (nu + 1) + i, c = a + nu + 1; idx.push(a, a + 1, c, c, a + 1, c + 1); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  if (closeU) {
    const n = g.attributes.normal, v = new THREE.Vector3(), w = new THREE.Vector3();
    for (let j = 0; j <= nv; j++) { const a = j * (nu + 1), b = a + nu; v.fromBufferAttribute(n, a).add(w.fromBufferAttribute(n, b)).normalize(); n.setXYZ(a, v.x, v.y, v.z); n.setXYZ(b, v.x, v.y, v.z); }
  }
  if (closeV) { const n = g.attributes.normal, v = new THREE.Vector3(), w = new THREE.Vector3(), e = nv * (nu + 1); for (let i = 0; i <= nu; i++) { v.fromBufferAttribute(n, i).add(w.fromBufferAttribute(n, e + i)).normalize(); n.setXYZ(i, v.x, v.y, v.z); n.setXYZ(e + i, v.x, v.y, v.z); } }
  return g;
}

/* Rows of numbers [y, a, b, ...] read at any y, smoothly (Catmull-Rom through the rows). */
export function table(rows) {
  return (y) => {
    const n = rows.length; let i = 0; while (i < n - 2 && y > rows[i + 1][0]) i++;
    const p1 = rows[i], p2 = rows[i + 1], p0 = rows[i - 1] || p1, p3 = rows[i + 2] || p2, t = Math.max(0, Math.min(1, (y - p1[0]) / (p2[0] - p1[0])));
    return p1.slice(1).map((_, k) => { const a = p0[k + 1], b = p1[k + 1], c = p2[k + 1], d = p3[k + 1];
      return 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t); });
  };
}
/* A point on an upright body's skin: sec(y) = [half width, half depth, z of its middle], turned
   phi from the front (+z) toward +x, e the section's squareness (2 an ellipse). */
export function onBody(sec, y, phi, e = 2.4, off = 0) {
  const [a, b, cz] = sec(y);
  return [(a + off) * pw(Math.sin(phi), 2 / e), y, cz + (b + off) * pw(Math.cos(phi), 2 / e)];
}
// an upright body drawn through its sections from y0 to y1
export const body = (sec, y0, y1, { nu = 64, nv = 40, e = 2.4, off = 0, wob = null, cx = 0 } = {}) => sheet(nu, nv, (u, v) => {
  const y = y0 + (y1 - y0) * v, phi = u * Math.PI * 2, p = onBody(sec, y, phi, e, off + (wob ? wob(phi, y) : 0)); p[0] += cx; return p;
}, { closeU: true });

/* A limb along a smooth path of points, r(t) its radius (or [across, up]) at t 0..1. */
export function limb(points, r, { nu = 20, nv = 30, up = [0, 1, 0] } = {}) {
  const c = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)), false, 'centripetal');
  const T = new THREE.Vector3(), N = new THREE.Vector3(), B = new THREE.Vector3(), P = new THREE.Vector3(), rows = [];
  for (let j = 0; j <= nv; j++) {
    c.getPointAt(j / nv, P); c.getTangentAt(j / nv, T);
    if (!j) { N.set(...up); if (Math.abs(N.dot(T)) > 0.95) N.set(0, 0, 1); }
    N.addScaledVector(T, -N.dot(T)).normalize(); B.crossVectors(T, N);
    rows.push([P.toArray(), N.toArray(), B.toArray()]);
  }
  return sheet(nu, nv, (u, v) => {
    const [p, n, b] = rows[Math.round(v * nv)], q = r(v), [ra, rb] = Array.isArray(q) ? q : [q, q], t = u * Math.PI * 2;
    return [0, 1, 2].map((k) => p[k] + rb * Math.cos(t) * n[k] + ra * Math.sin(t) * b[k]);
  }, { closeU: true });
}
// a cord along a path (piping, a strap's edge, a loop)
export const cord = (points, r, closed = false, seg = 64) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)), closed), seg, r, 8, closed);

// a rectangle with round corners as a Shape (or a hole's Path), its middle at (x, y)
export function roundRect(w, h, r, x = 0, y = 0, Kind = THREE.Shape) {
  const s = new Kind(), l = x - w / 2, b = y - h / 2;
  s.moveTo(l + r, b); s.lineTo(l + w - r, b); s.absarc(l + w - r, b + r, r, -Math.PI / 2, 0); s.lineTo(l + w, b + h - r); s.absarc(l + w - r, b + h - r, r, 0, Math.PI / 2);
  s.lineTo(l + r, b + h); s.absarc(l + r, b + h - r, r, Math.PI / 2, Math.PI); s.lineTo(l, b + r); s.absarc(l + r, b + r, r, Math.PI, Math.PI * 1.5);
  return s;
}
// how far a point is outside a rectangle with round corners (negative inside)
export function rectDist(x, z, [x0, x1, z0, z1, r]) {
  const qx = Math.abs(x - (x0 + x1) / 2) - (x1 - x0) / 2 + r, qz = Math.abs(z - (z0 + z1) / 2) - (z1 - z0) / 2 + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0) - r;
}
