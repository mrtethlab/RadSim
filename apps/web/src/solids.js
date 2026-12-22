/* SOLIDS for the rooms' models: boxes and shells with rounded edges, profiles drawn out, rings, and
   the canvases put on them. (Soft forms, for cloth and limbs: anim/kit/form.js.) Units: cm. */
import * as THREE from 'three';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { sheet } from './anim/kit/form.js';

export const mesh = (geo, mat, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); return m; };
export const cyl = (r0, r1, h, axis = 'y', seg = 40) => { const g = new THREE.CylinderGeometry(r0, r1, h, seg); if (axis === 'x') g.rotateZ(-Math.PI / 2); if (axis === 'z') g.rotateX(Math.PI / 2); return g; };
export function canvasTex(w, h, draw) {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  draw(cv.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(cv); t.anisotropy = 8; t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
export const decal = (tex, w, h, extra = {}) => new THREE.Mesh(new THREE.PlaneGeometry(w, h),
  new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, ...extra }));
/* A segment of a ring about the z axis: a rounded-rectangle section (radial r0..r1, z -d..d,
   corner radius cr) swept from angle a0 to a1 (radians, from +x toward +y), closed at its ends. */
export function ringSeg(r0, r1, d, a0, a1, cr = 2, seg = 64, mat = null) {
  const pts = [], c = Math.max(0.01, Math.min(cr, (r1 - r0) / 2 - 0.01, d - 0.01));
  const arc = (cx, cy, s) => { for (let i = 0; i <= 5; i++) { const t = s + Math.PI / 2 * i / 5; pts.push(new THREE.Vector2(cx + c * Math.cos(t), cy + c * Math.sin(t))); } };
  arc(r1 - c, -d + c, -Math.PI / 2); arc(r1 - c, d - c, 0); arc(r0 + c, d - c, Math.PI / 2); arc(r0 + c, -d + c, Math.PI);
  // LatheGeometry sweeps about +y, a vertex at (r sin phi, h, r cos phi); turned a quarter about
  // x that is (r sin phi, -r cos phi, h): about +z, at the angle phi - 90 degrees from +x
  const g = toCreasedNormals(new THREE.LatheGeometry([...pts, pts[0].clone()], seg, a0 + Math.PI / 2, a1 - a0).rotateX(Math.PI / 2), 0.6);
  if (!mat) return g;
  const o = new THREE.Group(); o.add(new THREE.Mesh(g, mat));
  const face = new THREE.ShapeGeometry(new THREE.Shape(pts));                          // (its x radial, its y along z)
  for (const [a, s] of [[a0, 1], [a1, -1]]) {
    const cap = new THREE.Mesh(s > 0 ? face : flipped(face), mat), m = new THREE.Matrix4().makeBasis(
      new THREE.Vector3(Math.cos(a), Math.sin(a), 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(Math.sin(a), -Math.cos(a), 0));
    cap.applyMatrix4(m); o.add(cap);
  }
  return o;
}
function flipped(g) {
  const q = g.clone(), ix = q.index.array; for (let i = 0; i < ix.length; i += 3) { const t = ix[i]; ix[i] = ix[i + 1]; ix[i + 1] = t; }
  const n = q.attributes.normal; for (let i = 0; i < n.count; i++) n.setXYZ(i, -n.getX(i), -n.getY(i), -n.getZ(i)); return q;
}
/* A side profile ([x, y, corner radius], going round either way) drawn out w wide across z, its edges rounded. */
export function slab(pts, w, bevel = 1.4) {
  const P = pts.map(([x, y, r = 0.6]) => ({ x, y, r })), n = P.length, s = new THREE.Shape();
  P.forEach((p, i) => {
    const a = P[(i + n - 1) % n], b = P[(i + 1) % n], la = Math.hypot(a.x - p.x, a.y - p.y), lb = Math.hypot(b.x - p.x, b.y - p.y), r = Math.min(p.r, la * 0.48, lb * 0.48);
    const s0 = [p.x + (a.x - p.x) * r / la, p.y + (a.y - p.y) * r / la], s1 = [p.x + (b.x - p.x) * r / lb, p.y + (b.y - p.y) * r / lb];
    if (i) s.lineTo(...s0); else s.moveTo(...s0); s.quadraticCurveTo(p.x, p.y, ...s1);
  });
  s.closePath();
  const bv = Math.min(bevel, w / 2 - 0.05), g = new THREE.ExtrudeGeometry(s, { depth: w - 2 * bv, bevelEnabled: true, bevelSize: bv, bevelOffset: -bv, bevelThickness: bv, bevelSegments: 4, curveSegments: 8 });
  g.translate(0, 0, bv - w / 2); return toCreasedNormals(g, 0.7);
}
/* A shell through level sections [y, middle x, half length, half width], its plan a squared-off
   ellipse (n), flat on top and below. */
export function loft(secs, n = 5, nu = 72) {
  const rows = [[secs[0][0], secs[0][1], 0, 0], ...secs, [secs.at(-1)[0], secs.at(-1)[1], 0, 0]], e = 2 / n, pw = (v) => Math.sign(v) * Math.abs(v) ** e;
  const g = sheet(nu, rows.length - 1, (u, v) => { const [y, cx, a, b] = rows[Math.round(v * (rows.length - 1))], t = -u * 2 * Math.PI; return [cx + a * pw(Math.cos(t)), y, b * pw(Math.sin(t))]; }, { closeU: true });
  return toCreasedNormals(g, 0.75);
}
export const lathe = (pts, axis = 'y', seg = 56) => {
  const g = new THREE.LatheGeometry(pts.map((p) => new THREE.Vector2(...p)), seg); if (axis === 'x') g.rotateZ(-Math.PI / 2); return toCreasedNormals(g, 0.6);
};
export const round = (r, t0, t1) => (t) => { const a = Math.min(1, t / t0), b = Math.min(1, (1 - t) / t1), k = Math.sqrt(Math.max(1e-4, 1 - (1 - a) ** 2)) * Math.sqrt(Math.max(1e-4, 1 - (1 - b) ** 2)); return [r[0] * k, r[1] * k]; };
