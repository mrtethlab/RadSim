/* THE LEAD THAT HANGS IN THE ROOM, for the fluoroscopy films (suite.js) and the fluoroscopy room
   (fluoro.js): the table skirt on its rail and the ceiling-suspended shield. cm; the tabletop y = 0. */
import * as THREE from 'three';
import { std, mesh } from '../../kit/stage.js';
import { rbox, cord, limb, sheet } from '../../kit/form.js';

// a lead drape hung in soft pleats: w across, h down, its middle the origin (facing +z)
const pleats = (w, h) => sheet(150, 20, (u, v) => [(u - 0.5) * w, (v - 0.5) * h, (0.5 + 0.9 * (1 - v)) * Math.sin(u * Math.PI * 2 * w / 6 + 0.5 * Math.sin(u * 9))]);

/* The skirt, on the +x side: `n` strips over 90 cm along the rail (userData.strips), one whole drape
   for the film. userData.box: where they are, for core/carmSpace.js skirtStrips. */
export function buildSkirt(n = 1) {
  const skirt = new THREE.Group(), W = 90, H = 62, X = 31.2, Z = -6, w = W / n;
  const cv = document.createElement('canvas'); cv.width = 64; cv.height = 64;
  const c = cv.getContext('2d'); c.fillStyle = '#3c4a5c'; c.fillRect(0, 0, 64, 64);
  c.fillStyle = '#334052'; for (let i = 0; i < 64; i += 8) c.fillRect(i, 0, 4, 64);         // its folds
  const t = new THREE.CanvasTexture(cv); t.wrapS = THREE.RepeatWrapping; t.repeat.set(6 / n, 1); t.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.MeshStandardMaterial({ map: t, roughness: 0.8, side: THREE.DoubleSide });
  const strips = Array.from({ length: n }, (_, i) => { const dr = mesh(pleats(w, H), mat, X, -3 - H / 2, Z - W / 2 + (i + 0.5) * w); dr.rotation.y = Math.PI / 2; skirt.add(dr); return dr; });
  skirt.add(mesh(rbox(1.4, 2, W + 2, 0.5), std(0x9aa1a8, 0.4, 0.4), 30.6, -3, Z));
  skirt.userData = { strips, box: { n, w, z0: Z - W / 2, x: X, drop: H } };
  return skirt;
}

/* The shield: an arm from the ceiling, a lead-acrylic pane (userData.pane) facing x, its middle over
   the group's origin. */
export function buildShield() {
  const ceiling = new THREE.Group();
  const arm = std(0xd8dcdf, 0.45, 0.2, { emissive: 0x2a2d31 }), dark = std(0x3a4047, 0.55, 0.2);
  // the ceiling column, a spring arm down to the yoke, its joints
  ceiling.add(mesh(new THREE.CylinderGeometry(2.4, 2.4, 70, 24), arm, 26, 175, 0), mesh(new THREE.CylinderGeometry(3.6, 3.6, 5, 24), dark, 26, 139, 0));
  ceiling.add(new THREE.Mesh(limb([[26, 139, 0], [13, 121, 0], [0, 103, 0]], (t) => 2.5 - 0.7 * t, { nu: 20, nv: 10 }), arm));
  const knuckle = mesh(new THREE.CylinderGeometry(3, 3, 5, 24), dark, 0, 102, 0); knuckle.rotation.x = Math.PI / 2; ceiling.add(knuckle);
  ceiling.add(mesh(new THREE.CylinderGeometry(1.4, 1.4, 12, 18), arm, 0, 96, 0), mesh(rbox(5, 4, 9, 1), arm, 0, 91.6, 0));
  const pane = mesh(rbox(1.2, 61, 75, 0.4), new THREE.MeshPhysicalMaterial({ color: 0xc9a86a, transparent: true, opacity: 0.32,
    roughness: 0.08, metalness: 0, clearcoat: 1, depthWrite: false }), 0, 58, 0);
  ceiling.add(pane);
  ceiling.add(new THREE.Mesh(cord([[-37.8, 27.5], [-37.8, 86], [-35, 89], [35, 89], [37.8, 86], [37.8, 27.5]].map(([z, y]) => [0, y, z]), 1.15, false, 160), arm));     // the frame
  for (const s of [-1, 1]) ceiling.add(new THREE.Mesh(cord([[1.2, 52, s * 30], [6, 53, s * 30], [6, 63, s * 30], [1.2, 64, s * 30]], 0.7), dark));       // a handle each side
  // the cut-out that fits round the patient: lead-rubber strips along its lower edge
  ceiling.add(mesh(rbox(2.2, 3, 77, 0.8), dark, 0, 26.6, 0));
  for (let i = 0; i < 9; i++) ceiling.add(mesh(rbox(0.9, 11, 8.5, 0.35), std(0x3c4a5c, 0.8, 0.0), (i % 2) * 1.05 - 0.5, 20.4, -33.6 + i * 8.4));
  ceiling.userData.pane = pane;
  return ceiling;
}
