/* The picture on the gantry panel (ctConsole2Screens.js): a body on a sheet of light going into a solid
   gantry, seen from above its far end. It is a small scene drawn once for each of the eight ways a patient
   can lie, and kept as pictures. The body is one smooth surface run over a few rounded solids. */
import * as THREE from 'three';
import { edgeTable, triTable } from 'three/addons/objects/MarchingCubes.js';

/* ---- the body, cm: x to the side, y to the front, z to the head; the hips at z = 0 */
const round = (a, b, r1, r2) => { const d = b.map((v, i) => v - a[i]), L = d.reduce((s, v) => s + v * v, 0); return (x, y, z) => { const t = Math.max(0, Math.min(1, ((x - a[0]) * d[0] + (y - a[1]) * d[1] + (z - a[2]) * d[2]) / L)); return Math.hypot(x - a[0] - d[0] * t, y - a[1] - d[1] * t, z - a[2] - d[2] * t) - r1 - (r2 - r1) * t; }; };
const egg = (c, r) => { const m = Math.min(...r); return (x, y, z) => (Math.hypot((x - c[0]) / r[0], (y - c[1]) / r[1], (z - c[2]) / r[2]) - 1) * m; };
const both = (f) => [f(1), f(-1)];
const TRUNK = [egg([0, 0.5, 82], [7.4, 9.2, 11]), round([0, 5.5, 75], [0, 6.5, 73], 3.6, 2.6), round([0, -1.5, 58], [0, -0.5, 73], 5.8, 5.2), egg([0, 0, 43], [15.5, 10.6, 18]), round([-13, -1, 54], [13, -1, 54], 6.3, 6.3), egg([0, 0, 24], [13.6, 9.4, 17]), egg([0, -0.5, 6], [16.4, 10.2, 13])];
const LIMBS = [
  ...both((s) => round([s * 18.5, -1, 54], [s * 24, -2, 28], 5.4, 4)), ...both((s) => round([s * 24, -2, 28], [s * 27, 0.5, 5], 4, 2.7)), ...both((s) => round([s * 27, 0.5, 4], [s * 28, 1.5, -5], 2.9, 2.6)), ...both((s) => round([s * 28, 1.5, -5], [s * 27.6, 1, -12], 2.3, 1.4)),
  ...both((s) => round([s * 8.6, 0, 0], [s * 9.6, 0.6, -40], 8.7, 5.6)), ...both((s) => round([s * 9.6, 0.4, -40], [s * 10.2, -1.6, -80], 5.4, 3.5)), ...both((s) => egg([s * 9.9, -2, -54], [5.2, 5.6, 13])), ...both((s) => round([s * 10.2, -3, -83], [s * 12.4, 12.5, -86], 3.9, 2.7)),
];
const blend = (list, k) => (x, y, z) => { let d = 1e3; for (const f of list) { const e = f(x, y, z), h = Math.max(k - Math.abs(d - e), 0) / k; d = Math.min(d, e) - h * h * k / 4; } return d; };
const trunk = blend(TRUNK, 6), limbs = blend(LIMBS, 2.2), body = (x, y, z) => { const a = trunk(x, y, z), b = limbs(x, y, z), k = 3.2, h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k / 4; };

function skin(f, lo, hi, s) {
  const n = lo.map((v, i) => Math.ceil((hi[i] - v) / s) + 1), [nx, ny] = n, F = new Float32Array(n[0] * n[1] * n[2]), at = (i, k) => lo[k] + i * s; let q = 0;
  for (let k = 0; k < n[2]; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) F[q++] = f(at(i, 0), at(j, 1), at(k, 2));
  const C = [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], [0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]], E = [[0, 1], [1, 2], [3, 2], [0, 3], [4, 5], [5, 6], [7, 6], [4, 7], [0, 4], [1, 5], [2, 6], [3, 7]], pos = [], nor = [];
  for (let k = 0; k < n[2] - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const v = C.map(([a, b, c]) => F[((k + c) * ny + j + b) * nx + i + a]); let id = 0; for (let c = 0; c < 8; c++) if (v[c] > 0) id |= 1 << c; if (!edgeTable[id]) continue;
    for (let t = id * 16; triTable[t] !== -1; t++) { const [a, b] = E[triTable[t]], w = v[a] / (v[a] - v[b]), p = [i, j, k].map((o, x) => at(o + C[a][x] + (C[b][x] - C[a][x]) * w, x)); pos.push(...p); const g = [0, 1, 2].map((x) => { const u = [...p], l = [...p]; u[x] += 0.6; l[x] -= 0.6; return f(...u) - f(...l); }), L = Math.hypot(...g) || 1; nor.push(...g.map((o) => o / L)); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); return g;
}

/* ---- the gantry: a ring with rounded shoulders and a mouth that narrows inwards, on a block */
function gantry() {
  const mat = new THREE.MeshStandardMaterial({ color: 0xb0a6d2, roughness: 0.62, metalness: 0.04 }), g = new THREE.Group(), P = [], arc = (cx, cz, r, a, b) => { for (let i = 0; i <= 8; i++) { const t = a + (b - a) * i / 8; P.push(new THREE.Vector2(cx + r * Math.cos(t), cz + r * Math.sin(t))); } };
  P.push(new THREE.Vector2(37, 0)); arc(47, 20, 11, Math.PI, Math.PI / 2); arc(76, 19, 12, Math.PI / 2, 0); arc(76, -19, 12, 0, -Math.PI / 2); arc(47, -20, 11, -Math.PI / 2, -Math.PI); P.push(new THREE.Vector2(37, 0));
  const ring = new THREE.Mesh(new THREE.LatheGeometry(P, 96), mat); ring.rotation.x = Math.PI / 2; ring.material.side = THREE.DoubleSide; g.add(ring);
  const s = new THREE.Shape(); s.moveTo(-62, -126); s.lineTo(62, -126); s.lineTo(78, -34); s.quadraticCurveTo(40, -52, 0, -52); s.quadraticCurveTo(-40, -52, -78, -34); s.closePath();
  const base = new THREE.Mesh(new THREE.ExtrudeGeometry(s, { depth: 40, bevelEnabled: true, bevelSize: 4, bevelThickness: 4, bevelSegments: 4 }), mat); base.position.z = -20; g.add(base);
  const lip = new THREE.Mesh(new THREE.TorusGeometry(50, 0.7, 8, 96), new THREE.MeshStandardMaterial({ color: 0x7d74a8, roughness: 0.7 })); lip.position.z = 31; g.add(lip); return g;
}

const FULL = [714, 628], VIEW = [-12, 6, 700, 688];   // the whole picture, and the part of it the panel shows (2 dots to a pixel)
/* Every way of lying: { 'SU HF': url, ... }. SU and PR on the back and the front; LL and RL with that side down. */
export async function poses() {
  const cv = document.createElement('canvas'), r = new THREE.WebGLRenderer({ canvas: cv, alpha: true, antialias: true, preserveDrawingBuffer: true }); r.setSize(VIEW[2], VIEW[3], false); r.outputColorSpace = THREE.SRGBColorSpace;
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(24, FULL[0] / FULL[1], 10, 2000); cam.setViewOffset(...FULL, ...VIEW); cam.position.set(330, 340, 400); cam.lookAt(0, -14, 66);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x54518a, 1.5)); const sun = new THREE.DirectionalLight(0xffffff, 2.1); sun.position.set(60, 220, 160); scene.add(sun); const side = new THREE.DirectionalLight(0xbfc8ff, 0.7); side.position.set(300, 40, 60); scene.add(side);
  scene.add(gantry());
  const G = skin(body, [-33, -14.5, -93], [33, 17.5, 96], 1.5), man = new THREE.Group(), first = new THREE.Mesh(G, new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide })), flesh = new THREE.Mesh(G, new THREE.MeshStandardMaterial({ color: 0xf4f7ff, emissive: 0x6f7fae, emissiveIntensity: 0.32, roughness: 0.75, transparent: true, opacity: 0.66, side: THREE.DoubleSide })); first.renderOrder = 1; flesh.renderOrder = 2; man.add(first, flesh); scene.add(man);
  // the sheet of light it lies on
  const sheet = new THREE.Group(), pane = new THREE.PlaneGeometry(74, 236), glass = new THREE.Mesh(pane, new THREE.MeshBasicMaterial({ color: 0xdfe6ff, transparent: true, opacity: 0.2, side: THREE.DoubleSide, depthWrite: false })), rim = new THREE.LineSegments(new THREE.EdgesGeometry(pane), new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.5 })); sheet.add(glass, rim); sheet.rotation.x = -Math.PI / 2; sheet.position.z = 92; sheet.renderOrder = 3; glass.renderOrder = 3; scene.add(sheet);
  const out = {}, turn = { SU: 0, LL: Math.PI / 2, PR: Math.PI, RL: -Math.PI / 2 };
  for (const [k, a] of Object.entries(turn)) for (const hf of [true, false]) {
    man.rotation.set(0, hf ? Math.PI : 0, 0); first.rotation.z = flesh.rotation.z = a;         // rolled first, then head or feet to the gantry
    man.position.set(0, k === 'SU' ? 0 : k === 'PR' ? 2 : 18, hf ? 92 : 94); sheet.position.y = -11.5; r.render(scene, cam);
    out[`${k} ${hf ? 'HF' : 'FF'}`] = URL.createObjectURL(await new Promise((ok) => cv.toBlob(ok, 'image/png')));
  }
  G.dispose(); r.dispose(); r.forceContextLoss(); return out;
}
