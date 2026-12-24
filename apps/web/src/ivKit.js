/* ============================================================================
   THE IV ROOM'S THINGS — the closed-system catheter, the flush, the supplies in their packets, the table
   they lie on, the sharps container, the gloved hands. Used by the room (iv.js) and by the film
   (anim/films/iv/room.js), which place and move them; everything here is a shape and the ways it can be
   changed. Loaded when either is opened.

   loadParts()               what has to be fetched first: the hand (ivHand.js), the sleeve's frames
   buildThings(opts)         every model, in one group: the names the room and the film know them by

   Frames, cm. The kit: +x to the catheter's tip (0), +y out of the skin, z across. The table: X along it,
   Y up from its top (0), Z toward the patient. The syringe: +x to its tip (0).
   ============================================================================ */
import * as THREE from 'three';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { mesh, cyl, canvasTex, lathe, slab, loft } from './solids.js';
import { rbox, sheet, smooth, limb, cord } from './anim/kit/form.js';
import { environment } from './studio.js';
import { materials, liquid, crumple } from './ivStuff.js';
import { loadHand, makeHand, gloveMaterial } from './ivHand.js';
import { SLEEVE as FILM, LAID } from './core/ivFilm.js';
import { createBarrel } from './core/ivBlood.js';
import { v3 } from './core/ivGeometry.js';
import { liftToClear } from './core/skinField.js';
import cfg from './data/iv.json';

const P = cfg.procedure;
export const FLUSH = { front: 0.5, perML: 0.55, barrel: P.flush.barrelML };        // the liquid starts 0.5 behind the tip; 0.55 cm to the mL
// where each thing lies on the table
export const AT = { swab: [-13, 0, 4], pack: [6, 0, -4], kitInPack: [5.2, 0.45, 0.78], sharps: [-10, 0, -7], flush: [-2.5, 0, 6], tega: [10.5, 0, 6.5], cap: [16, 0, -6], gauze: [17, 0, 4], tq: [-2, 0, 11.4] };
export const SLEEVE = { L: FILM.L, W: FILM.W };
export const LID = { L: 13.6, W: 7.4, x0: -6.8, nx: 88, nz: 22, y: 1.25, curl: 0.42, tab: 1.1 };

let film = null, coming = null;
export function loadParts(base = import.meta.env?.BASE_URL || '/') {
  coming ||= Promise.all([loadHand(base), fetch(`${base}models/ivkit/film.bin.gz`).then((r) => r.arrayBuffer()).then(async (ab) => {
    const u = new Uint8Array(ab), raw = u[0] === 31 && u[1] === 139 ? await new Response(new Blob([ab]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer() : ab;
    const b = new Uint8Array(raw), n = b.length / 2, per = 3 * (FILM.nu + 1) * (FILM.nv + 1), q = new Int16Array(n);
    for (let i = 0; i < n; i++) { const d = b[i] | (b[n + i] << 8); q[i] = d + (i >= per ? q[i - per] : i >= 3 ? q[i - 3] : 0); }
    film = Array.from({ length: n / per }, (_, k) => Float32Array.from(q.subarray(k * per, (k + 1) * per), (v) => v / 2000));
  })]).catch((e) => { coming = null; throw e; });
  return coming;
}

const V = (p) => new THREE.Vector3(...p);
const add = (g, ...m) => { g.add(...m); return g; };
const shade = (o, cast = true) => { o.traverse((m) => { if (!m.isMesh) return; const see = [].concat(m.material).some((x) => x.transparent); m.castShadow = cast && !see; m.receiveShadow = !see; }); return o; };
// a flat strap along a path of points, w wide (across: a direction), t thick
export function strap(points, w, t, across = [0, 0, 1], seg = 120, taper = null) {
  const c = new THREE.CatmullRomCurve3(points.map(V), false, 'centripetal'), a = V(across).normalize(), T = new THREE.Vector3(), N = new THREE.Vector3(), O = new THREE.Vector3(), rows = [];
  for (let i = 0; i <= seg; i++) { c.getPointAt(i / seg, O); c.getTangentAt(i / seg, T); N.crossVectors(a, T).normalize(); rows.push([O.toArray(), N.toArray()]); }
  // (round the section: over the top, round the edge, back beneath)
  const sec = []; for (let k = 0; k < 20; k++) { const u = k / 20 * 2 * Math.PI, p = (v, e) => Math.sign(v) * Math.abs(v) ** e; sec.push([p(Math.cos(u), 0.16) * w / 2, p(Math.sin(u), 0.7) * t / 2]); }
  return sheet(20, seg, (u, v) => { const [p, n] = rows[Math.round(v * seg)], [x, y] = sec[Math.round(u * 20) % 20], k = taper ? taper(v) : 1; return [0, 1, 2].map((q) => p[q] + a.getComponent(q) * x * k + n[q] * y); }, { closeU: true });
}

/* ---------------------------------------------------------------- the catheter kit */
/* A tube cut on a slant at its +y end, hollow: the needle. The point is on the +x side, which in the kit is
   toward the skin: the bevel faces up. */
function cut(r, h, bev, r0 = r, seg = 24) {
  const g = new THREE.CylinderGeometry(r0, r0, h, seg, 1, true), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) if (p.getY(i) > h / 2 - 1e-4) p.setY(i, h / 2 - bev * (r - p.getX(i)) / (2 * r));
  p.needsUpdate = true; g.computeVertexNormals(); return g;
}
/* The needle's grey grip and safety housing: waisted where the fingers hold it, a ribbed push-off tab on top,
   a vent plug behind, the flash chamber in front (its first child: the film finds it there). */
function buildHousing(M) {
  const g = new THREE.Group();
  const chamber = mesh(lathe([[0.1, 0], [0.165, -0.03], [0.17, -0.5], [0.1, -0.56]], 'x', 28), M.clear(0xffffff, 0.16, 0.6));
  const body = slab([[-0.5, 0.16, 0.06], [-0.86, 0.27, 0.16], [-1.5, 0.2, 0.3], [-2.1, 0.24, 0.3], [-2.75, 0.35, 0.3], [-3.6, 0.3, 0.3], [-3.92, 0.13, 0.16], [-3.92, -0.15, 0.16], [-3.4, -0.27, 0.3], [-1.1, -0.27, 0.3], [-0.5, -0.16, 0.06]], 0.8, 0.2);
  { const p = body.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i); p.setZ(i, p.getZ(i) * (1 - 0.2 * Math.exp(-(((x + 1.6) / 0.55) ** 2)) - 0.16 * smooth(-0.9, -0.5, x) - 0.1 * smooth(-3.3, -3.9, x))); } }
  add(g, chamber, mesh(toCreasedNormals(body, 0.8), M.grey));
  // the seam where its halves meet, and the ribs the finger and thumb sit on
  add(g, mesh(rbox(2.9, 0.014, 0.815, 0.006, 1), M.std(0x7e858c, 0.7), -2.35, 0.0, 0));
  for (const s of [-1, 1]) for (let i = 0; i < 7; i++) add(g, mesh(rbox(0.045, 0.26, 0.05, 0.02, 2), M.greyL, -1.24 - i * 0.13, -0.02, s * (0.325 + 0.0125 * Math.abs(i - 3) ** 1.4)));
  add(g, mesh(slab([[-0.72, 0.3, 0.05], [-0.8, 0.42, 0.06], [-1.02, 0.33, 0.1], [-2.0, 0.32, 0.1], [-2.0, 0.22, 0.03], [-0.72, 0.22, 0.03]], 0.44, 0.05), M.greyL));
  for (let i = 0; i < 5; i++) add(g, mesh(rbox(0.05, 0.05, 0.36, 0.02, 2), M.greyL, -1.18 - i * 0.16, 0.345, 0));
  add(g, mesh(cyl(0.13, 0.13, 0.34, 'x', 20), M.clear(0xffffff, 0.3, 0.5), -4.06), mesh(cyl(0.1, 0.1, 0.16, 'x', 16), M.white, -4.08));
  return g;
}
function buildKit(M, gauge) {
  const kit = new THREE.Group(), tint = new THREE.Color(P.gauges[gauge].color), G = M.gloss(tint, { roughness: 0.4, side: THREE.DoubleSide }), Gc = M.clear(tint, 0.55, 0.4);
  const needle = mesh(cut(0.045, 3.2, 0.17), M.needle); needle.rotation.z = -Math.PI / 2; needle.position.x = -1.6;
  const lumen = mesh(cut(0.045, 3.19, 0.17, 0.033), new THREE.MeshBasicMaterial({ color: 0x1a0c0e, side: THREE.BackSide })); needle.add(lumen);
  // the catheter, along its own +y: it narrows to its tip
  const cathM = mesh(lathe([[0.05, -1.25], [0.069, -1.25], [0.067, 0.6], [0.061, 1.1], [0.05, 1.25], [0.046, 1.25]], 'y', 24), M.clear(0xf6f8fa, 0.5, 0.45)); cathM.rotation.z = -Math.PI / 2; cathM.position.x = -1.4;

  // the hub: a clear cone on a coloured core, two collars, the elbow the tubing leaves by, a soft platform beneath
  const hub = new THREE.Group();
  add(hub, mesh(lathe([[0.07, 0.42], [0.095, 0.44], [0.135, 0.28], [0.165, 0.06], [0.215, -0.02], [0.235, -0.1], [0.235, -0.36], [0.2, -0.42], [0.14, -0.42]], 'x', 32), M.clear(0xf2f7fb, 0.3, 0.55)));
  add(hub, mesh(lathe([[0, 0.33], [0.06, 0.32], [0.12, 0.02], [0.13, -0.3], [0, -0.3]], 'x', 24), G));
  for (const x of [-0.12, -0.32]) add(hub, mesh(lathe([[0.2, x - 0.035], [0.262, x - 0.025], [0.262, x + 0.025], [0.2, x + 0.035]], 'x', 32), M.clear(0xf4f8fb, 0.4, 0.5)));
  add(hub, mesh(limb([[-0.02, -0.01, -0.12], [-0.12, 0, -0.2], [-0.32, 0, -0.27]], () => 0.125, { nu: 16, nv: 12 }), Gc));
  // the wings: a rounded blade each side, ribbed on top, soft enough to lie down on the skin
  const wings = [];
  for (const sd of [1, -1]) {
    const nu = 48, nv = 22, geo = sheet(nu, nv, (u, v) => {
      const s = v, z = 0.1 + 0.98 * (1 - (1 - s) ** 1.35), f = 0.34 - 0.5 * smooth(0.1, 0.75, z) - 0.42 * smooth(0.55, 1.1, z), b = -0.58 - 0.17 * smooth(0.3, 0.95, z) + 0.06 * smooth(0.95, 1.1, z), end = Math.sqrt(Math.max(0, 1 - Math.max(0, (s - 0.8) / 0.2) ** 2));
      const c = Math.cos(u * 2 * Math.PI), t = Math.sin(u * 2 * Math.PI), pw = (q, e) => Math.sign(q) * Math.abs(q) ** e, hc = (f - b) / 2 * Math.max(0.05, end), x = (f + b) / 2 + hc * pw(c, 0.35);
      const rib = t > 0.05 ? 0.018 * smooth(0.4, 0.55, z) * smooth(1.04, 0.95, z) * (0.5 + 0.5 * Math.cos((x + 0.1) * 46)) * smooth(0.02, 0.14, Math.min(f - x, x - b)) : 0;
      return [x, -0.17 + 0.034 * pw(t, 0.55) + rib + 0.03 * smooth(0.35, 0.1, z), sd * z];
    }, { closeU: true });
    if (sd < 0) { const ix = geo.index.array; for (let i = 0; i < ix.length; i += 3) { const t = ix[i]; ix[i] = ix[i + 1]; ix[i + 1] = t; } geo.computeVertexNormals(); }
    const w = mesh(geo, G); w.frustumCulled = false; const rest = geo.attributes.position.array.slice();
    w.userData = { rest, over: Float32Array.from({ length: rest.length / 3 }, (_, i) => rest[3 * i + 1] + 0.204) }; hub.add(w); wings.push(w);
  }
  add(hub, mesh(slab([[0.3, -0.08, 0.05], [-0.56, -0.08, 0.05], [-0.56, -0.19, 0.04], [0.26, -0.19, 0.04]], 0.34, 0.05), G));

  const housing = buildHousing(M);
  // (filled from the needle's end back: its shape runs from its own 0 along -y)
  const flashFill = mesh(new THREE.CylinderGeometry(0.135, 0.135, 0.47, 20).translate(0, -0.235, 0), new THREE.MeshStandardMaterial({ color: 0x9a0a12, roughness: 0.25, envMap: M.env, envMapIntensity: 0.4 }));
  flashFill.rotation.z = -Math.PI / 2; flashFill.position.x = -0.05; housing.add(flashFill);

  // the sheath over the needle until it is used
  const sheath = new THREE.Group();
  add(sheath, mesh(lathe([[0.2, -2.08], [0.225, -2.08], [0.225, -1.92], [0.185, -1.88], [0.16, 0.1], [0.125, 0.62], [0.05, 0.7], [0, 0.7]], 'x', 32), M.clear(0xe2eef8, 0.2, 0.6)));
  for (let i = 0; i < 8; i++) { const a = i / 8 * 2 * Math.PI; add(sheath, mesh(rbox(0.5, 0.035, 0.03, 0.01, 1), M.clear(0xe2eef8, 0.45, 0.4), -1.62, Math.cos(a) * 0.185, Math.sin(a) * 0.185)); }

  // the extension set: tubing with the blood in it, a pinch clip, the port at its end under a vented cap
  // (as it hangs from the hub: the clip and the port beyond a dressing's edge; packed, it is bent short)
  const rest = { curve: [[-0.3, 0, -0.26], [-1.1, 0.05, -1.35], [-2.2, 0.05, -2.35], [-3.4, 0.05, -2.95], [-4.75, 0.05, -3.2], [-5.7, 0.05, -3.25], [-6.65, 0.05, -3.25]], clamp: [-4.75, 0.12, -3.2], port: [-8.5, 0.05, -3.25], clip: 4 };
  const packed = { curve: [[-0.3, 0, -0.26], [-0.7, 0.2, -1.3], [-1.3, 0.3, -2.0], [-2.1, 0.12, -2.35], [-2.9, 0.05, -2.4], [-3.7, 0.05, -2.4], [-4.45, 0.05, -2.4]], clamp: [-2.9, 0.12, -2.4], port: [-6.3, 0.05, -2.4], clip: 4 };
  // (and laid on the skin, once the needle is out of its way: straight back, out by a dressing's notch)
  const laid = { curve: [[-0.3, 0, -0.26], [-0.85, 0.05, -0.5], [-1.7, 0.05, -0.2], [-3.4, 0.05, -0.05], [-5.25, 0.05, -0.1], [-6.15, 0.05, -0.1], [-7.05, 0.05, -0.1]], clamp: [-5.25, 0.12, -0.1], port: [-8.9, 0.05, -0.1], clip: 4 };
  const tubing = mesh(new THREE.BufferGeometry(), M.clear(0xf6fafc, 0.2, 0.6)), bloodTube = mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial({ color: 0x7c0b14, roughness: 0.3, envMap: M.env, envMapIntensity: 0.4 }));
  tubing.frustumCulled = bloodTube.frustumCulled = false;
  const clampM = new THREE.Group(), pivot = new THREE.Group(); pivot.position.set(-0.52, -0.12, 0);
  add(clampM, mesh(slab([[-0.6, -0.21, 0.05], [0.56, -0.21, 0.1], [0.7, -0.08, 0.1], [0.68, 0.3, 0.08], [0.54, 0.42, 0.06], [0.36, 0.38, 0.05], [0.4, 0.3, 0.03], [0.52, 0.26, 0.04], [0.54, -0.02, 0.06], [0.42, -0.115, 0.05], [-0.6, -0.115, 0.04]], 0.52, 0.05), M.navy), pivot);
  add(pivot, mesh(cyl(0.085, 0.085, 0.5, 'z', 18), M.navy, 0, 0.0), mesh(slab([[-0.05, -0.05, 0.04], [0.03, 0.13, 0.1], [0.24, 0.31, 0.12], [0.62, 0.3, 0.08], [1.0, 0.36, 0.06], [1.06, 0.31, 0.04], [0.98, 0.23, 0.05], [0.72, 0.21, 0.05], [0.6, 0.135, 0.05], [0.46, 0.21, 0.05], [0.26, 0.2, 0.08], [0.12, 0.06, 0.06], [0.08, -0.05, 0.03]], 0.5, 0.05), M.navy));
  for (let i = 0; i < 4; i++) add(pivot, mesh(rbox(0.04, 0.035, 0.4, 0.015, 1), M.navy, 0.72 + i * 0.075, 0.325 + i * 0.013, 0));
  const port = new THREE.Group(), R = [[0.115, 1.95], [0.16, 1.86], [0.2, 1.7], [0.265, 1.4], [0.31, 0.95], [0.31, 0.5], [0.28, 0.12], [0.235, -0.08], [0.215, -0.2], [0, -0.2]];
  const rAt = (x) => { let i = 0; while (i < R.length - 2 && x < R[i + 1][1]) i++; const [r0, a] = R[i], [r1, b] = R[i + 1], t = (a - x) / (a - b); return r0 + (r1 - r0) * t; };
  // (its waist fluted for the fingers)
  add(port, mesh(sheet(80, 48, (u, v) => { const x = 1.95 - 2.15 * v, a = -u * 2 * Math.PI, r = Math.max(0.001, rAt(x) * (1 - 0.05 * smooth(0.3, 0.6, x) * smooth(1.45, 1.1, x) * (0.5 + 0.5 * Math.cos(a * 12)))); return [x, r * Math.cos(a), r * Math.sin(a)]; }, { closeU: true }), M.navy));
  add(port, mesh(lathe([[0.17, 1.72], [0.225, 1.7], [0.235, 1.52], [0.21, 1.42]], 'x', 32), G));
  const portTip = mesh(lathe([[0.1, -0.6], [0.155, -0.6], [0.165, -0.56], [0.185, -0.2], [0, -0.2]], 'x', 28), M.gloss(0xf2f6f9, { roughness: 0.25 })); add(port, portTip);
  for (const a of [0, Math.PI]) { const lug = mesh(rbox(0.07, 0.05, 0.16, 0.02, 2), portTip.material, -0.53, Math.cos(a) * 0.185, 0); add(port, lug); }
  const portCap = new THREE.Group(); portCap.position.x = -0.85; port.add(portCap);
  add(portCap, mesh(sheet(72, 14, (u, v) => { const a = -u * 2 * Math.PI, x = 0.36 - 0.72 * v, r = (0.228 - 0.012 * v) * (1 + 0.05 * (0.5 + 0.5 * Math.cos(a * 14)) * smooth(0, 0.15, v)); return [x, r * Math.cos(a), r * Math.sin(a)]; }, { closeU: true }), M.clear(0xf3f6f8, 0.34, 0.5)), mesh(lathe([[0, -0.4], [0.17, -0.4], [0.215, -0.36], [0.215, -0.28], [0, -0.28]], 'x', 28), M.white));
  const ext = add(new THREE.Group(), tubing, bloodTube, clampM, port);
  shade(add(kit, needle, cathM, hub, housing, ext, sheath)); kit.visible = false;
  return { kit, needle, needleLumen: lumen, cathM, hub, housing, flashFill, ext, clampM, clampJaw: pivot, wings, sheath, port, portCap, portTip, bloodTube, tubing, extRest: rest, extPack: packed, extLaid: laid, extAt: rest, drapeKey: '' };
}

/* ---------------------------------------------------------------- the flush */
let label = null;
function flushLabel() {
  if (label) return label;
  label = canvasTex(512, 2048, (c, W, H) => {
    const s = W / 256; c.scale(s, s); W = 256; H = 1024;
    c.fillStyle = 'rgba(250,250,248,0.95)'; c.fillRect(0, 0, W, H);
    // the scale, 1 to 10 mL from the tip back, a tick each half mL
    c.fillStyle = '#2a2d31'; c.font = 'bold 24px Arial, sans-serif';
    for (let i = 1; i <= 20; i++) { const y = i * FLUSH.perML / 2 / 5.6 * H; c.fillRect(196, y - 1.5, i % 2 ? 26 : 50, 3); if (i % 2 === 0) c.fillText(String(i / 2), 150, y + 9); }
    c.font = 'bold 22px Arial, sans-serif'; c.fillText('mL', 150, 1000);
    // the print, read from the stopper's end toward the tip, upright as the syringe lies
    c.save(); c.translate(56, 990); c.rotate(-Math.PI / 2);
    c.fillStyle = '#d24f26'; c.font = 'bold 34px Arial, sans-serif'; c.fillText('BeeDee PosiFlusher SP Syringe', 0, 0);
    c.font = 'bold 28px Arial, sans-serif'; c.fillText(`0.9% Sodium Chloride (0.9% NaCl) ${P.flush.volumeML} mL`, 0, 38);
    c.fillStyle = '#4b5056'; c.font = '20px Arial, sans-serif'; c.fillText('FOR FLUSHING ONLY \u00b7 STERILE FLUID PATH', 0, 72);
    c.restore();
    c.fillStyle = '#1e2124'; for (let k = 0; k < 9; k++) c.fillRect(20 + k * 22, 1004, 12, 8);
  });
  label.userData.shared = true; return label;
}
let scale = null;
function flushScale() {
  if (scale) return scale;
  scale = canvasTex(192, 2048, (c, W, H) => { c.clearRect(0, 0, W, H); c.fillStyle = '#24272b'; c.font = 'bold 50px Arial, sans-serif'; c.textAlign = 'right'; for (let i = 1; i <= 50; i++) { const y = i * FLUSH.perML / 5 / 5.6 * H, big = i % 5 === 0; c.fillRect(big ? 100 : 136, y - 3, big ? 92 : 56, 5); if (big) c.fillText(String(i / 5), 90, y + 18); } });
  scale.userData.shared = true; return scale;
}
/* A 10 mL saline flush, after BeeDee's PosiFlusher, part filled: a clear barrel in its printed label, the luer
   tip in its threaded collar, grips that are flat above and below, a grey stopper on a cross-ribbed rod. */
function buildSyringe(M) {
  const g = new THREE.Group(), wall = M.clear(0xf6fafc, 0.1, 0.62);
  add(g, mesh(lathe([[0.2, -0.36], [0.44, -0.37], [0.6, -0.4], [0.735, -0.47], [0.765, -0.56], [0.765, -6.8], [0.745, -6.84]], 'x', 56), wall));
  // the liquid first (it is behind the wall and the label)
  const saline = mesh(new THREE.CylinderGeometry(0.722, 0.722, 1, 48, 1).rotateZ(-Math.PI / 2).translate(-0.5, 0, 0), liquid(96, 24)); saline.position.x = -FLUSH.front; saline.frustumCulled = false; saline.renderOrder = 1; g.add(saline);
  const lab = mesh(new THREE.CylinderGeometry(0.772, 0.772, 5.6, 40, 1, true, 1.5 * Math.PI - 1.15, 2.3), M.std(0xffffff, 0.5, 0, { map: flushLabel(), transparent: true, side: THREE.DoubleSide })); lab.rotation.z = -Math.PI / 2; lab.position.x = -3.3; lab.renderOrder = 3; g.add(lab);
  // the scale again, on the clear side of it
  const sc = mesh(new THREE.CylinderGeometry(0.771, 0.771, 5.6, 12, 1, true, 1.5 * Math.PI - 1.85, 0.6), M.std(0xffffff, 0.5, 0, { map: flushScale(), transparent: true, depthWrite: false })); sc.rotation.z = -Math.PI / 2; sc.position.x = -3.3; sc.renderOrder = 3; g.add(sc);
  // the luer: the tapered tip in its collar
  add(g, mesh(lathe([[0.085, 0.4], [0.15, 0.4], [0.165, 0.37], [0.2, -0.36]], 'x', 28), M.clear(0xf4f8fb, 0.45, 0.5)));
  add(g, mesh(sheet(96, 10, (u, v) => { const a = -u * 2 * Math.PI, x = 0.2 - 0.56 * v, r = 0.45 + 0.012 * v + 0.016 * (0.5 + 0.5 * Math.cos(a * 20)) * smooth(0, 0.2, v); return [x, r * Math.cos(a), r * Math.sin(a)]; }, { closeU: true }), M.clear(0xf4f8fb, 0.3, 0.5)));
  for (let i = 0; i < 3; i++) add(g, mesh(new THREE.TorusGeometry(0.38, 0.022, 6, 32).rotateY(Math.PI / 2), M.clear(0xf4f8fb, 0.35, 0.4), 0.1 - i * 0.13));
  // the finger grips: wide to the sides, flat above and below
  { const s = new THREE.Shape(); for (let i = 0; i <= 64; i++) { const a = i / 64 * 2 * Math.PI, x = 1.3 * Math.cos(a), y = Math.max(-0.775, Math.min(0.775, 0.98 * Math.sin(a))); if (i) s.lineTo(x, y); else s.moveTo(x, y); }
    add(g, mesh(new THREE.ExtrudeGeometry(s, { depth: 0.1, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.03, bevelSegments: 2 }).rotateY(Math.PI / 2), M.gloss(0xeff3f6), -6.98)); }
  const plunger = new THREE.Group();
  add(plunger, mesh(lathe([[0, 0.05], [0.3, 0.03], [0.62, -0.06], [0.722, -0.1], [0.722, -0.19], [0.672, -0.23], [0.672, -0.38], [0.722, -0.42], [0.722, -0.54], [0.66, -0.6], [0, -0.6]], 'x', 48), M.rubber));
  add(plunger, mesh(rbox(6.2, 0.09, 1.12, 0.03, 1), M.rod, -3.68), mesh(rbox(6.2, 1.12, 0.09, 0.03, 1), M.rod, -3.68));
  for (const x of [-0.7, -2.5, -4.4, -6.3]) add(plunger, mesh(cyl(0.6, 0.6, 0.07, 'x', 32), M.rod, x));
  add(plunger, mesh(lathe([[0, -6.95], [0.42, -6.95], [0.5, -6.985], [0.66, -6.985], [0.74, -6.96], [0.775, -6.9], [0.775, -6.8], [0.72, -6.74], [0, -6.74]], 'x', 48), M.gloss(0xeff3f6)));
  g.add(plunger);
  // the white tip cap, ribbed
  const cap = new THREE.Group(); cap.position.x = 0.75; g.add(cap);
  add(cap, mesh(sheet(96, 18, (u, v) => { const a = -u * 2 * Math.PI, x = 0.5 - 1.0 * v, e = Math.sqrt(Math.max(0, 1 - Math.max(0, 1 - v / 0.1) ** 2)), r = (0.27 + 0.04 * v) * e * (1 + 0.1 * smooth(0.12, 0.24, v) * Math.max(0, Math.cos(a * 8)) ** 0.7); return [x, r * Math.cos(a), r * Math.sin(a)]; }, { closeU: true }), M.white), mesh(cyl(0.31, 0.31, 0.02, 'x', 32), M.white, -0.49));
  shade(g);
  return { group: g, saline, plunger, cap };
}

/* How much is in the barrel (mL), and what is in the liquid: the two simulated sections, or nothing. down: the
   way down across the barrel, in its own frame (y, z). */
export function fillSyringe(syr, ml, flow = null, down = [-1, 0]) {
  const L = Math.max(0.02, ml * FLUSH.perML), u = syr.saline.material.uniforms;
  syr.plunger.position.x = -FLUSH.front - L; u.uL.value = L; u.uDown.value.set(...down);
  const m = syr.saline.material.userData;
  if (flow) { flow.up.paint(m.data, 0, 4); flow.level.paint(m.data, 1, 4); m.tex.needsUpdate = true; m.clean = false; } else if (!m.clean) { m.data.fill(0); m.tex.needsUpdate = true; m.clean = true; }
}
/* The blood and the saline in it. step(dt, mL, inlet 0..1, down across, toward the plunger): on to that many mL. */
export function makeFlow(ml = P.flush.volumeML) {
  const o = { L: ml * FLUSH.perML, sink: 10, wobble: 0.5, swirl: 4 }, up = createBarrel(o), level = createBarrel({ ...o, sink: 0, seed: 4 });
  const F = { up, level, ml, reset(m = P.flush.volumeML) { F.ml = m; up.reset(Math.max(0.02, m * FLUSH.perML)); level.reset(Math.max(0.02, m * FLUSH.perML)); return F; },
    step(dt, m, inlet = 1, tilt = 0) { F.ml = m; const L = m * FLUSH.perML; up.step(dt, L, { inlet, g: [tilt, Math.sqrt(1 - tilt * tilt)] }); level.step(dt, L, { inlet, g: [tilt, 0] }); return F; }, blood: () => up.blood() / up.H / FLUSH.perML };
  return F;
}

/* ---------------------------------------------------------------- the cap after the flush */
// a needleless connector, along +y out of the port: ribbed collar, clear body, its white valve inside
function buildLuer(M, axis = 'y') {
  const g = new THREE.Group(), lav = M.clear(0xcbc3ef, 0.42, 0.5), solid = M.gloss(0xf4f4f8);
  add(g, mesh(sheet(96, 12, (u, v) => { const a = -u * 2 * Math.PI, y = 0.3 * v, r = 0.33 + 0.022 * Math.max(0, Math.cos(a * 11)) * smooth(0, 0.15, v) * smooth(1, 0.85, v); return [r * Math.sin(a), y, r * Math.cos(a)]; }, { closeU: true }), lav));
  add(g, mesh(lathe([[0.33, 0.3], [0.3, 0.34], [0.255, 0.4], [0.235, 0.62], [0.215, 0.7], [0.215, 0.78], [0.235, 0.8], [0.235, 0.88], [0.2, 0.92]], 'y', 40), lav), mesh(lathe([[0, 0.1], [0.1, 0.1], [0.12, 0.3], [0.16, 0.42], [0.15, 0.7], [0.165, 0.86], [0.15, 0.925], [0.03, 0.915], [0, 0.9]], 'y', 32), solid));
  if (axis === 'x') g.rotation.z = -Math.PI / 2;
  return shade(g);
}

/* ---------------------------------------------------------------- the table and what lies on it */
const print = { font: (c, s, w = 'bold') => { c.font = `${w} ${s}px Arial, sans-serif`; } };
/* The swab's paper packet: puffed over the pad, crimped round, its edge cut in teeth. The strip across its
   top tears off from the notch, left to right, curling away; the mouth left behind gapes. */
function buildSwab(M) {
  const g = new THREE.Group(); g.position.set(...AT.swab);
  const tex = canvasTex(768, 768, (c, w) => {
    c.scale(3, 3); c.fillStyle = '#f7f8fa'; c.fillRect(0, 0, 256, 256);
    c.strokeStyle = '#ccd2d8'; c.lineWidth = 1; for (let i = 4; i < 254; i += 4) { c.beginPath(); c.moveTo(i, 0); c.lineTo(i, 10); c.moveTo(i, 246); c.lineTo(i, 256); c.moveTo(0, i); c.lineTo(10, i); c.moveTo(246, i); c.lineTo(256, i); c.stroke(); }
    c.fillStyle = '#2f74c0'; c.fillRect(26, 74, 204, 90); c.fillStyle = '#fff'; c.textAlign = 'center'; print.font(c, 34); c.fillText('ALCOHOL', 128, 114); c.fillText('SWAB', 128, 152);
    c.fillStyle = '#2f74c0'; print.font(c, 15); c.fillText('70% Isopropyl Alcohol', 128, 190); c.fillStyle = '#4c5a68'; print.font(c, 12, ''); c.textAlign = 'left'; c.fillText('\u2022 For external use only', 40, 214); c.fillText('\u2022 Sterile', 40, 230);
    c.fillStyle = '#8f99a3'; c.beginPath(); c.moveTo(0, 32); c.lineTo(12, 42); c.lineTo(0, 52); c.closePath(); c.fill();
    c.strokeStyle = '#a7b0b9'; c.setLineDash([3, 4]); c.lineWidth = 1.5; c.beginPath(); c.moveTo(14, 42); c.lineTo(254, 42); c.stroke(); c.setLineDash([]); c.fillStyle = '#8f99a3'; print.font(c, 13); c.fillText('TEAR \u2192', 18, 32);
  });
  const foil = M.std(0xffffff, 0.34, 0.12, { map: tex, side: THREE.DoubleSide, normalMap: crumple('paper'), normalScale: new THREE.Vector2(0.45, 0.45) }), plain = M.std(0xe9ecef, 0.5, 0.15, { side: THREE.DoubleSide, normalMap: crumple('paper'), normalScale: new THREE.Vector2(0.4, 0.4) });
  // x across, q up the printed face (-2.75 the bottom edge, 2.75 the top), lying flat: the face's q is the table's -z
  const S = 2.75, TEAR = 1.85, teeth = (x, q) => (Math.abs(q) > S - 0.01 ? 0.05 * Math.sign(q) * (Math.round((x + S) * 7) % 2) : 0);
  const puff = (x, q) => { const a = Math.max(0, 1 - ((x / 2.35) ** 2) ** 2), b = Math.max(0, 1 - (((q + 0.35) / 2.2) ** 2) ** 2), e = Math.min(S - Math.abs(x), S - Math.abs(q)); return 0.21 * Math.sqrt(a * b) + 0.022 * smooth(0.05, 0.5, e) * Math.sin(x * 5.1 + Math.sin(q * 3)) * Math.sin(q * 4.3 + 1) + 0.016 * smooth(0.7, 0.2, e) * Math.sin((Math.abs(x) > Math.abs(q) ? q : x) * 9); };
  let mouth = 0;
  const faceAt = (x, q) => { const up = mouth * smooth(TEAR - 1.5, TEAR, q) * Math.max(0, 1 - (x / 2.62) ** 2); return [x, 0.05 + puff(x, q) + 0.42 * up, -(q + teeth(x, q)) + 0.12 * up]; };
  const NX = 78, NQ = 44, uvs = (geo, f) => { const p = [], n = geo.attributes.uv; for (let i = 0; i < n.count; i++) { const [x, q] = f(n.getX(i), n.getY(i)); p.push((x + S) / (2 * S), (q + S) / (2 * S)); } geo.setAttribute('uv', new THREE.Float32BufferAttribute(p, 2)); };
  const fq = (v) => -S + (TEAR + S) * v, face = mesh(sheet(NX, NQ, (u, v) => faceAt(-S + 2 * S * u, fq(v))), foil); uvs(face.geometry, (u, v) => [-S + 2 * S * u, fq(v)]);
  const back = mesh(sheet(NX, 30, (u, v) => { const x = -S + 2 * S * u, q = -S + (TEAR + S) * v; return [x, 0.02 + 0.006 * Math.sin(x * 4 + q * 3), -(q + teeth(x, q))]; }), plain);
  const stripGeo = sheet(NX, 8, (u, v) => { const x = -S + 2 * S * u, q = TEAR + (S - TEAR) * v; return [x, 0.05 + puff(x, q), -(q + teeth(x, q))]; }); uvs(stripGeo, (u, v) => [-S + 2 * S * u, TEAR + (S - TEAR) * v]);
  const strip = mesh(stripGeo, foil), stripRest = stripGeo.attributes.position.array.slice();
  // the pad, folded; it slides out through the mouth, damp and a little limp
  const pad = mesh(sheet(30, 30, (u, v) => [4 * (u - 0.5), 0, 4 * (v - 0.5)]), M.pad), padG = add(new THREE.Group(), pad), pads = [0.055, -0.03].map((y) => { const m = mesh(pad.geometry, M.pad); m.position.y = y; return m; }); pad.visible = false; add(padG, ...pads);
  padG.position.set(0, 0.105, 0.6);
  shade(add(g, back, face, strip, padG));
  function setStrip(t) {
    const p = stripGeo.attributes.position, xf = -S + 2 * S * t, r = 0.42, gape = smooth(0.02, 1, t);
    for (let i = 0; i < p.count; i++) {
      const x = stripRest[3 * i], y = stripRest[3 * i + 1], z = stripRest[3 * i + 2], d = Math.max(0, xf - x);
      if (!d) { p.setXYZ(i, x, y, z); continue; }
      // torn free, it rolls up off the packet and leans away from it
      const a = Math.min(d / r, 2.5), X = xf - r * Math.sin(a) + (d > 2.5 * r ? (d - 2.5 * r) * 0.8 : 0), Y = r * (1 - Math.cos(a)) + (d > 2.5 * r ? (d - 2.5 * r) * 0.6 : 0);
      p.setXYZ(i, X, y + Y, z - 0.16 * d * (0.4 + 0.6 * Math.min(1, d / 2)) - 0.1 * Y);
    }
    p.needsUpdate = true; stripGeo.computeVertexNormals(); stripGeo.computeBoundingSphere();
    if (Math.abs(gape - mouth) > 1e-3) { mouth = gape; const f = face.geometry.attributes.position; for (let j = 0; j <= NQ; j++) for (let i = 0; i <= NX; i++) f.setXYZ(j * (NX + 1) + i, ...faceAt(-S + 2 * S * i / NX, fq(j / NQ))); f.needsUpdate = true; face.geometry.computeVertexNormals(); face.geometry.boundingSphere = null; }
  }
  // limp: 0 flat in the packet .. 1 held by one edge
  function bendPad(k) { const p = pad.geometry.attributes.position; for (let j = 0; j <= 30; j++) for (let i = 0; i <= 30; i++) { const x = 4 * (i / 30 - 0.5), z = 4 * (j / 30 - 0.5), s = (z + 2) / 4; p.setXYZ(j * 31 + i, x * (1 - 0.06 * k * s), -k * (1.5 * s * s + 0.16 * Math.sin(x * 1.7) * s) + 0.012 * Math.sin(x * 5) * Math.sin(z * 4), z * (1 - 0.18 * k * s)); } p.needsUpdate = true; pad.geometry.computeVertexNormals(); }
  bendPad(0);
  return { group: g, strip, stripGeo, stripRest, pad: padG, setStrip, bendPad };
}

/* The IV's pack: a clear moulded tray, a printed paper lid sealed to its rim, peeled back from the corner by the
   triangle: it folds over itself along a line that swings square as it goes, and hangs off the far end. */
function buildPack(M, gauge) {
  const g = new THREE.Group(); g.position.set(...AT.pack);
  const pw = (v, e) => Math.sign(v) * Math.abs(v) ** e, path = [[6.8, 3.7, 1.2], [6.8, 3.7, 1.235], [6.35, 3.25, 1.235], [6.24, 3.14, 1.16], [6.12, 3.02, 0.62], [6.06, 2.96, 0.58], [5.98, 2.88, 0.12], [5.86, 2.76, 0.03], [3, 1.4, 0.03], [0.01, 0.01, 0.03]];
  add(g, mesh(sheet(144, path.length - 1, (u, v) => { const [a, b, y] = path[Math.round(v * (path.length - 1))], t = u * 2 * Math.PI, in1 = a < 6.3 && a > 5.9 ? 0.035 * Math.cos(t * 36) : 0; return [(a + in1) * pw(Math.cos(t), 0.2), y, (b + in1) * pw(Math.sin(t), 0.24)]; }, { closeU: true }), M.clear(0xe6f1f9, 0.13, 0.5)));
  const lc = document.createElement('canvas'); lc.width = 1536; lc.height = 836; const ltex = new THREE.CanvasTexture(lc); ltex.colorSpace = THREE.SRGBColorSpace; ltex.anisotropy = 8;
  const { nx, nz, x0, L, W, curl: r, tab } = LID, lidGeo = sheet(nz, nx, (u, v) => [x0 + L * v, LID.y, W * (u - 0.5)]), rest = [], uv = [];
  for (let j = 0; j <= nx; j++) for (let i = 0; i <= nz; i++) { rest.push([x0 + L * j / nx, W * (i / nz - 0.5)]); uv.push(j / nx, 1 - i / nz); }
  lidGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  const paper = (c, x) => M.std(c, 0.86, 0, { normalMap: crumple('paper'), normalScale: new THREE.Vector2(0.16, 0.16), ...x });
  const lid = mesh(lidGeo, paper(0xffffff, { map: ltex })), lidBack = mesh(lidGeo, paper(0xf1f2f0, { side: THREE.BackSide })); add(g, lid, lidBack); shade(g);
  function setLid(t) {
    const p = lidGeo.attributes.position, f = 0.62 * (1 - smooth(0.05, 0.55, t)), c = Math.cos(f), s = Math.sin(f), h = t * (L * c + W * s + 1.0), END = 6.95;
    rest.forEach(([x, z], i) => {
      const u = (x - x0) * c + (W / 2 - z) * s; let X = x, Z = z, Y = 0;
      if (u < h && t > 0) {
        const d = h - u, a = Math.min(d / r, Math.PI), n = h - r * Math.sin(a) + Math.max(0, d - Math.PI * r); Y = r * (1 - Math.cos(a)) + 0.05 * Math.max(0, d - Math.PI * r) * (1 + 0.5 * Math.sin(z * 1.3));
        X = x + (n - u) * c; Z = z - (n - u) * s;
        // past the pack's end nothing holds it up: it bends down to the table
        const o = X - END; if (o > 0) { const R = 2.6, b = Math.min(o / R, 1.25), over = Math.max(0, o - 1.25 * R); X = END + R * Math.sin(b) + over * Math.cos(1.25); Y -= R * (1 - Math.cos(b)) + over * Math.sin(1.25); if (Y < 0.05 - LID.y) { X += (0.05 - LID.y - Y) * 0.9; Y = 0.05 - LID.y + 0.03 * Math.sin(z); } }
      } else if (t === 0) { const cu = 1 - (x - x0) / tab, cz = 1 - (W / 2 - z) / tab; if (cu > 0 && cz > 0) Y = 0.26 * Math.min(cu, cz); }
      p.setXYZ(i, X, LID.y + Y, Z);
    });
    p.needsUpdate = true; lidGeo.computeVertexNormals(); lidGeo.computeBoundingSphere();
  }
  const paintLid = (G = gauge) => { drawLid(lc, P.gauges[G]); ltex.needsUpdate = true; };
  return { group: g, lid, lidBack, lidGeo, rest, lc, ltex, setLid, paintLid };
}
// the lid's label, after the real one: the gauge's band in its colour
function drawLid(cv, gauge) {
  const c = cv.getContext('2d'), k = cv.width / 1024, W = 1024, H = 557; c.setTransform(k, 0, 0, k, 0, 0);
  c.fillStyle = '#eef1f4'; c.fillRect(0, 0, W, H); c.fillStyle = '#f8fafb'; c.strokeStyle = '#d3d9df'; c.lineWidth = 3; c.beginPath(); c.roundRect(70, 26, W - 100, H - 52, 30); c.fill(); c.stroke();
  // the tab's mark: a triangle by the corner, under the band
  c.strokeStyle = '#8f979f'; c.lineWidth = 7; c.lineJoin = 'miter'; c.beginPath(); c.moveTo(96, 478); c.lineTo(96, 540); c.lineTo(156, 540); c.closePath(); c.stroke();
  c.fillStyle = '#5c636b'; c.textAlign = 'left'; print.font(c, 48, '600'); c.fillText('BeeDee Nexivo Diffuzics', 130, 104); print.font(c, 24, ''); c.fillText('Closed IV Catheter System.', 130, 142);
  // the line drawing: the catheter in its box
  c.strokeStyle = '#6c737b'; c.lineWidth = 3; c.strokeRect(130, 166, 190, 168);
  c.beginPath(); c.moveTo(150, 300); c.lineTo(250, 220); c.lineTo(262, 236); c.lineTo(162, 316); c.closePath(); c.moveTo(250, 220); c.lineTo(290, 196); c.lineTo(270, 246); c.closePath(); c.moveTo(286, 200); c.lineTo(312, 178); c.moveTo(150, 260); c.quadraticCurveTo(210, 190, 300, 230); c.stroke();
  print.font(c, 30, ''); c.fillText('REF', 132, 368); c.fillStyle = '#b4bcc4'; for (let i = 0; i < 7; i++) c.fillRect(350, 176 + i * 22, 470 - (i % 3) * 70, 8);
  c.fillStyle = '#7b838c'; c.beginPath(); c.roundRect(660, 300, 220, 46, 18); c.fill(); c.fillStyle = '#f8fafb'; print.font(c, 20); c.fillText('BeeDee Diffuzics', 705, 330);
  c.fillStyle = gauge.pack; c.fillRect(70, 392, W - 100, 66); c.fillStyle = '#29505d'; print.font(c, 50); c.fillText(gauge.label, 130, 443);
  c.fillStyle = '#b4bcc4'; for (let i = 0; i < 4; i++) c.fillRect(150, 478 + i * 16, 420, 7);
  c.fillStyle = '#8c949c'; for (let i = 0; i < 12; i++) for (let j = 0; j < 12; j++) if (((i * 7 + j * 13 + i * j) % 5) < 2) c.fillRect(640 + i * 6, 472 + j * 6, 6, 6);
}

// the sharps container's label: a biohazard mark, the warnings, the fill line
function drawSharps(c, W, H) {
  c.fillStyle = '#f7da55'; c.strokeStyle = '#3a3a2a'; c.lineWidth = 4; c.beginPath(); c.roundRect(10, 10, W - 20, H - 20, 60); c.fill(); c.stroke();
  for (let i = 0; i < 4; i++) { c.strokeStyle = '#3a3a2a'; c.lineWidth = 3; c.strokeRect(90, 70 + i * 95, 120, 80); c.fillStyle = '#e9ce48'; c.fillRect(104, 92 + i * 95, 92, 36); }
  const bx = 470, by = 230; c.strokeStyle = '#111'; c.lineWidth = 6; c.strokeRect(bx - 95, by - 105, 190, 230); c.lineWidth = 12;
  for (let k = 0; k < 3; k++) { const a = -Math.PI / 2 + k * 2 * Math.PI / 3; c.beginPath(); c.arc(bx + Math.cos(a) * 34, by + Math.sin(a) * 34, 36, 0, 2 * Math.PI); c.stroke(); }
  c.beginPath(); c.arc(bx, by, 20, 0, 2 * Math.PI); c.stroke();
  c.fillStyle = '#111'; c.textAlign = 'center'; print.font(c, 28); c.fillText('BIOHAZARD', bx, by + 100); print.font(c, 30); c.fillText('Caution : Waste Sharps', bx, by + 168); print.font(c, 54); c.fillStyle = '#3d6f3a'; c.fillText('Sharps', bx, 110);
  c.fillStyle = '#111'; print.font(c, 22); c.fillText('\u2193 DO NOT FILL ABOVE THIS LEVEL \u2193', 800, 230); c.lineWidth = 3; c.beginPath(); c.moveTo(640, 244); c.lineTo(960, 244); c.stroke();
  print.font(c, 40); c.fillText('\u2191\u2191', 800, 340); print.font(c, 20, ''); c.fillText('THIS WAY UP', 800, 372);
}
/* The sharps container: a moulded yellow tub under a snapped-on lid; in the lid a black tray hinged at the back,
   tipped up to drop what lies on it inside. */
function buildSharps(M) {
  const g = new THREE.Group(); g.position.set(...AT.sharps); const yel = M.gloss(0xf0be12, { roughness: 0.4 }), blk = M.gloss(0x1a1c1f, { roughness: 0.5 });
  add(g, mesh(loft([[0, 0, 7.1, 3.8], [0.25, 0, 7.45, 4.1], [1.2, 0, 7.6, 4.2], [8.3, 0, 7.95, 4.45], [8.9, 0, 7.95, 4.45]], 9), yel));
  for (const y of [1.6, 7.7]) add(g, mesh(loft([[y - 0.12, 0, 7.72 + y * 0.03, 4.3 + y * 0.02], [y, 0, 7.8 + y * 0.03, 4.38 + y * 0.02], [y + 0.12, 0, 7.72 + y * 0.03, 4.3 + y * 0.02]], 9), yel));
  add(g, mesh(loft([[8.7, 0, 8.25, 4.75], [8.85, 0, 8.35, 4.85], [10.0, 0, 8.35, 4.85], [10.32, 0, 8.2, 4.7], [10.4, 0, 7.9, 4.4]], 9), yel));
  const lab = mesh(new THREE.PlaneGeometry(11.6, 5.8), M.std(0xffffff, 0.45, 0, { map: canvasTex(1024, 512, drawSharps), transparent: true })); lab.position.set(-0.9, 4.65, 4.47); lab.rotation.x = -0.035; add(g, lab);
  const win = mesh(rbox(0.9, 4.6, 0.2, 0.09), M.clear(0x5a1418, 0.6, 0.3)); win.position.set(6.45, 4.7, 4.34); win.rotation.x = -0.035; add(g, win);
  // the mouth: a dark well under the tray, a raised lip round it
  add(g, mesh(rbox(7.7, 0.12, 5.9, 0.05), M.std(0x0d0e10, 0.95), 0, 10.38, 0.3));
  add(g, mesh(cord([[-3.95, 10.45, -2.6], [3.95, 10.45, -2.6], [4.05, 10.45, -2.5], [4.05, 10.45, 3.2], [3.95, 10.45, 3.3], [-3.95, 10.45, 3.3], [-4.05, 10.45, 3.2], [-4.05, 10.45, -2.5]], 0.16, true, 160), yel));
  for (const s of [-1, 1]) add(g, mesh(slab([[0, 8.4, 0.1], [0.45, 8.5, 0.1], [0.45, 10.1, 0.15], [0.05, 10.2, 0.1], [0.05, 9.0, 0.1]], 1.8, 0.1).rotateY(s > 0 ? 0 : Math.PI), blk, s * 8.25, 0, 0));
  add(g, mesh(rbox(2.3, 1.7, 0.35, 0.14), blk, 0, 9.35, 4.85)); for (let i = 0; i < 5; i++) add(g, mesh(rbox(0.1, 1.35, 0.1, 0.04, 1), M.std(0x34383c, 0.6), -0.7 + i * 0.35, 9.35, 5.03));
  const trayPivot = new THREE.Group(); trayPivot.position.set(0, 10.55, -2.4); g.add(trayPivot);
  const dish = (x, z) => 0.1 + 0.3 * ((z - 2.7) / 2.7) ** 4 + 0.42 * smooth(3.1, 3.55, Math.abs(x)) + 0.35 * smooth(4.9, 5.35, z);
  const tray = mesh(sheet(48, 40, (u, v) => { const x = 7.2 * (u - 0.5), z = 5.45 * v; return [x, dish(x, z), z]; }), M.gloss(0x1a1c1f, { roughness: 0.5, side: THREE.DoubleSide })); add(trayPivot, tray, mesh(cyl(0.14, 0.14, 7.4, 'x', 16), blk, 0, 0.05, 0));
  for (let i = 0; i < 7; i++) add(trayPivot, mesh(rbox(0.09, 0.07, 3.6, 0.03, 1), M.std(0x2c3034, 0.6), -2.55 + i * 0.85, 0.13, 2.65));
  add(trayPivot, mesh(rbox(2.6, 0.12, 0.7, 0.05), blk, 0, 0.72, 5.6));
  shade(g); return { group: g, trayPivot };
}
/* The needle as it comes out: the same housing, the bare needle, the shield clipped shut over its tip. */
function buildSpent(M) {
  const g = new THREE.Group(); g.visible = false; const h = buildHousing(M); h.position.x = -1.9; add(g, h);
  const n = mesh(cut(0.045, 4.4, 0.17), M.needle); n.rotation.z = -Math.PI / 2; n.position.x = 0.15; add(g, n);
  add(g, mesh(lathe([[0, 3.3], [0.14, 3.28], [0.24, 3.14], [0.27, 2.9], [0.27, 2.5], [0.2, 2.36], [0.05, 2.34]], 'x', 32), M.white));
  for (const s of [1, -1]) add(g, mesh(slab([[2.45, 0.06, 0.03], [2.4, 0.22, 0.06], [1.75, 0.4, 0.05], [1.7, 0.33, 0.04], [2.3, 0.06, 0.04]], 0.4, 0.04).rotateX(s > 0 ? 0 : Math.PI), M.white));
  return shade(g);
}

function buildTable(M) {
  const g = new THREE.Group(), W = 40, D = 26;
  add(g, mesh(rbox(W + 0.4, 0.5, D + 0.4, 0.2), M.steel, 0, -0.33, 0));
  { const pts = [], hx = W / 2 + 0.1, hz = D / 2 + 0.1, r = 1.1; for (const [cx, cz, a0] of [[hx - r, hz - r, 0], [-hx + r, hz - r, 1], [-hx + r, -hz + r, 2], [hx - r, -hz + r, 3]]) for (let i = 0; i <= 4; i++) { const a = (a0 + i / 4) * Math.PI / 2; pts.push([cx + r * Math.cos(a), 0.22, cz + r * Math.sin(a)]); }
    add(g, mesh(cord(pts, 0.32, true, 280), M.steel)); }
  // the paper-backed drape on it, its folds still in it
  const fold = (x) => { const d = Math.abs(((x + 60) % 9.4) - 4.7); return 0.05 * Math.exp(-((d / 0.22) ** 2)); };
  add(g, mesh(sheet(150, 60, (u, v) => { const x = (W - 1.6) * (u - 0.5), z = (D - 1.6) * (v - 0.5); return [x, -0.055 + fold(x) + 0.05 * Math.exp(-((z / 0.25) ** 2)), -z]; }), M.std(0x5f93b4, 0.93, 0, { bumpMap: crumple('paper'), bumpScale: 0.6, side: THREE.DoubleSide })));
  return shade(g);
}

/* The rest of the supplies, laid out. */
function buildRest(M) {
  const out = {};
  // the tourniquet: a latex strip folded back on itself twice
  out.tq = mesh(strap([[-11.6, 0.06, 0], [-6, 0.06, 0], [2, 0.06, 0], [10.4, 0.07, 0], [11.7, 0.22, 0], [11.9, 0.5, 0], [11.2, 0.72, 0], [9.6, 0.5, 0], [6, 0.24, 0], [0, 0.18, 0], [-6, 0.2, 0], [-9.3, 0.42, 0], [-10.6, 0.7, 0], [-10.9, 1.0, 0], [-10.1, 1.16, 0], [-8, 0.8, 0], [-4.4, 0.36, 0], [0.5, 0.31, 0], [3.4, 0.31, 0]], 2.5, 0.09, [0, 0, 1], 260), M.latex); out.tq.position.set(...AT.tq);
  // the dressing's packet
  const tex = canvasTex(512, 576, (c) => {
    c.scale(2, 2); const w = 256, h = 288; c.fillStyle = '#f9fafb'; c.fillRect(0, 0, w, h); c.fillStyle = '#1f5fae'; c.fillRect(0, 0, w, 64); c.fillStyle = '#fff'; c.textAlign = 'center'; print.font(c, 30); c.fillText('Teggaderm I.V.', w / 2, 42);
    c.strokeStyle = '#8fa3b8'; c.lineWidth = 4; c.beginPath(); c.roundRect(58, 96, 140, 150, 14); c.stroke(); c.strokeStyle = '#9fc0dc'; c.beginPath(); c.roundRect(84, 122, 88, 70, 8); c.stroke(); c.fillStyle = '#5c6670'; print.font(c, 16, ''); c.fillText('Transparent film dressing', w / 2, 272);
  });
  out.tega = new THREE.Group(); out.tega.position.set(...AT.tega);
  const flat = (k) => (u, v) => { const x = 8 * (u - 0.5), z = -9 * (v - 0.5), e = Math.min(4 - Math.abs(x), 4.5 - Math.abs(z)); return [x, k * (0.1 * smooth(0.1, 1.1, e)) + 0.03 + 0.012 * Math.sin(x * 2 + z) + 0.3 * smooth(6.4, 8.4, x - z) * (k ? 1 : 0.96), z]; };
  add(out.tega, mesh(sheet(40, 44, flat(1)), M.std(0xffffff, 0.6, 0, { map: tex, side: THREE.DoubleSide, normalMap: crumple('paper'), normalScale: new THREE.Vector2(0.18, 0.18) })), mesh(sheet(40, 44, flat(0)), M.std(0xeef1f4, 0.7, 0, { side: THREE.DoubleSide })));
  // the needleless cap in its blister
  const cap = new THREE.Group(); cap.position.set(...AT.cap); out.capIn = new THREE.Group(); out.capIn.position.y = 0.38;
  const lu = buildLuer(M, 'x'); lu.position.x = -0.45; out.capIn.add(lu);
  add(cap, mesh(loft([[0.02, 0, 1.75, 1.35], [0.05, 0, 1.75, 1.35]], 7), M.std(0xf4f6f8, 0.7)), out.capIn, mesh(loft([[0.05, 0, 1.45, 1.05], [0.1, 0, 1.4, 1.0], [0.72, 0, 1.18, 0.78], [0.82, 0, 1.06, 0.66]], 5), M.clear(0xe9f3fa, 0.12, 0.6)));
  // a stack of gauze, not quite square
  out.gz = new THREE.Group(); out.gz.position.set(...AT.gauze);
  for (let i = 0; i < 4; i++) { const q = mesh(gauzePad(5, 5, 0.11, i * 3 + 1), M.gauze); q.position.y = 0.07 + i * 0.115; q.rotation.y = [0.02, -0.07, 0.1, -0.03][i]; out.gz.add(q); }
  for (const m of [out.tq, out.tega, cap, out.gz]) shade(m);
  out.cap = cap; return out;
}
// folded gauze: soft at its edges, a crease each way where it was folded
export function gauzePad(w, d, h, seed = 1) {
  const g = rbox(w, h, d, h * 0.48, 4), n = 26, s = sheet(4 * n, 9, (u, v) => {
    const a = u * 2 * Math.PI, c = Math.cos(a), t = Math.sin(a), pw = (q, e) => Math.sign(q) * Math.abs(q) ** e, ring = [0, 0.5, 0.86, 0.97, 1, 1, 0.97, 0.86, 0.5, 0][Math.round(v * 9)], y = [1, 1, 1, 0.8, 0.3, -0.3, -0.8, -1, -1, -1][Math.round(v * 9)];
    const x = pw(c, 0.16) * w / 2 * ring, z = pw(t, 0.16) * d / 2 * ring, k = 1 + 0.012 * Math.sin(a * 23 + seed) + 0.012 * Math.sin(a * 41 + 2 * seed);
    return [x * k, y * h / 2 - 0.02 * Math.exp(-((x / 0.12) ** 2)) - 0.02 * Math.exp(-((z / 0.12) ** 2)) + 0.012 * Math.sin(x * 2.1 + seed) * Math.sin(z * 1.7), z * k];
  }, { closeU: true }); g.dispose();
  const p = s.attributes.position, uv = []; for (let i = 0; i < p.count; i++) uv.push(p.getX(i) / 1.6, p.getZ(i) / 1.6); s.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); return s;
}

/* The flush in its sleeve: the simulated film (core/ivFilm.js), printed, looked through. */
function buildFlush(M) {
  const g = new THREE.Group(); g.position.set(...AT.flush);
  const tex = canvasTex(1024, 1024, (c, W, H) => {
    // (u is round the tube, v along it: the print runs along)
    c.fillStyle = 'rgba(240,244,248,0.5)'; c.fillRect(0, 0, W, H); c.save(); c.translate(W, 0); c.rotate(Math.PI / 2); c.scale(1, 1);
    const line = 'BeeDee PosiFlusher SP Syringe    0.9% Sodium Chloride    5 mL    '; c.fillStyle = 'rgba(52,58,66,1)'; print.font(c, 22);
    for (let r = 0; r < 9; r++) { c.globalAlpha = r % 2 ? 0.55 : 0.9; c.fillText(line + line, -r * 170 % 340 - 40, 62 + r * 112); } c.restore(); c.globalAlpha = 1;
    c.fillStyle = 'rgba(150,156,164,.9)'; for (const y0 of [0, H - 34]) for (let x = 0; x < W; x += 12) c.fillRect(x, y0, 6, 34);
  });
  const mat = M.film(tex, { alphaMap: null }); mat.normalMap.repeat?.set?.(1, 1);
  const { nu, nv } = FILM, geo = sheet(nu, nv, () => [0, 0, 0]), p = geo.attributes.position, skin = mesh(geo, mat); skin.renderOrder = 4; skin.frustumCulled = false;
  const syr = buildSyringe(M), rest = [LAID.x, LAID.y, 0]; syr.group.position.set(...rest); fillSyringe(syr, P.flush.volumeML);
  add(g, syr.group, skin);
  let last = '';
  // t: torn, 0 to 1; gone: the syringe taken out of it, 0 to 1
  function setSleeve(t, gone = 0) {
    const key = t.toFixed(4) + gone.toFixed(3); if (key === last || !film) return; last = key;
    const n = FILM.frames - 1, f = Math.max(0, Math.min(1, t)) * n, i = Math.min(n - 1, f | 0), k = f - i, A = film[i], B = film[i + 1], C = film[n + 1], a = p.array;
    for (let q = 0; q < a.length; q++) { const v = A[q] + (B[q] - A[q]) * k; a[q] = gone ? v + (C[q] - v) * gone : v; }
    p.needsUpdate = true; geo.computeVertexNormals(); geo.boundingSphere = null;
    // (one surface across the tear while it is still whole)
    const N = geo.attributes.normal, whole = Math.floor(t * (nv + 1)); for (let j = Math.max(0, whole); j <= nv; j++) { const x = j * (nu + 1), y = x + nu, m = [0, 1, 2].map((q) => N.array[3 * x + q] + N.array[3 * y + q]), s = Math.hypot(...m) || 1; m.forEach((v, q) => { N.array[3 * x + q] = N.array[3 * y + q] = v / s; }); }
  }
  setSleeve(0);
  return { group: g, skin, syr: syr.group, wcap: syr.cap, syringe: syr, rest, setSleeve, topGeo: geo };
}

/* ---------------------------------------------------------------- all of it */
const orient = (o, at, X, Y) => { const x = V(X).normalize(), z = new THREE.Vector3().crossVectors(x, V(Y)).normalize(), y = new THREE.Vector3().crossVectors(z, x); o.matrix.makeBasis(x, y, z).setPosition(...at); o.matrixAutoUpdate = false; o.matrixWorldNeedsUpdate = true; };
export { orient };

// a padded, wipeable cushion, as big as whoever lays an arm on it says: userData.size(w, h, d)
export function armBoard(M) { const b = new THREE.Group(); b.userData.size = (w, h, d) => { b.clear(); add(b, mesh(rbox(w, h * 0.72, d, 0.9, 5), M.std(0x34506f, 0.62, 0, { bumpMap: crumple('paper'), bumpScale: 0.5 }), 0, h * 0.14, 0), mesh(rbox(w - 1.6, h * 0.3, d - 1.6, 0.3), M.std(0x23272c, 0.7), 0, -h * 0.35, 0)); shade(b); }; return b; }
export function buildThings({ renderer = null, gauge = '20' } = {}) {
  const M = materials(environment(renderer)), group = new THREE.Group(); group.name = 'ivThings';
  const K = { group, M, ...buildKit(M, gauge) };
  // the arm board: a padded, wipeable cushion (scaled by whoever lays the arm on it)
  K.board = armBoard(M);
  // the flush once it is on the line, and the cap that follows it
  const syr = buildSyringe(M); syr.cap.visible = false; syr.group.visible = false; K.syr = syr; K.syringe = syr.group; K.saline = syr.saline; K.plunger = syr.plunger;
  K.luer = buildLuer(M); K.luer.visible = false;
  // blood out of an open port: a bead that grows
  K.leak = mesh(lathe([[1, 0], [0.98, 0.05], [0.8, 0.14], [0.45, 0.2], [0, 0.22]], 'y', 32), M.blood); K.leak.visible = false;
  // the swab and the gauze under the fingers
  K.swab = add(new THREE.Group(), mesh(gauzePad(2.4, 2.4, 0.16, 5), M.pad)); K.swab.visible = false;
  K.gauze = add(new THREE.Group(), mesh(gauzePad(4.2, 4.2, 0.3, 2), M.gauze), mesh(gauzePad(4.2, 4.2, 0.22, 7).rotateY(0.09), M.gauze, 0, 0.2, 0)); K.gauze.visible = false;
  K.band = new THREE.Group(); K.band.visible = false;
  // two gloved hands in scrub sleeves; and the pair that breaks the seal, a pinch on the hub and one on the housing
  const glove = gloveMaterial(M.env), cloth = M.std(0x2f5f79, 0.92, 0, { bumpMap: crumple('paper'), bumpScale: 0.5 }), knit = M.std(0x274f66, 0.95);
  K.glove = glove; K.right = makeHand(glove, null, 1, null, { pads: [0, 2], near: 7.4, far: 11.5 }); K.left = makeHand(glove, null, -1, null, { pads: [4], near: 5, far: 9.5 }); K.finger = K.right.group; K.thumb = K.left.group; K.finger.visible = K.thumb.visible = false;
  const onHub = makeHand(glove, cloth, 1, knit), onHousing = makeHand(glove, cloth, -1, knit); K.sealHands = [onHub, onHousing]; K.hands = [onHub.group, onHousing.group];
  onHub.pose('pinchWide'); onHousing.pose('pinchWide'); K.hub.add(onHub.group); K.housing.add(onHousing.group);
  onHub.grip([0.05, 0.02, 0.5], [0, -1, 0], [-0.8, -0.1, -0.6]); onHousing.grip([-2.6, 0.0, 0.1], [0, -1, 0], [0.8, -0.1, -0.6]);
  for (const h of K.hands) h.visible = false;
  add(group, K.board, K.kit, K.syringe, K.luer, K.leak, K.swab, K.gauze, K.band, K.finger, K.thumb);
  shade(K.luer); shade(K.syringe); shade(K.swab); shade(K.gauze);

  const g = new THREE.Group(); group.add(g);
  const swab = buildSwab(M), pack = buildPack(M, gauge), sharps = buildSharps(M), flush = buildFlush(M), sup = buildRest(M), spent = buildSpent(M);
  add(g, buildTable(M), swab.group, pack.group, sharps.group, flush.group, spent, sup.tq, sup.tega, sup.cap, sup.gz);
  K.prep = { group: g, swab, pack, sharps, flush, sup, spent };
  Object.assign(K, { setLid: pack.setLid, paintLid: pack.paintLid, setStrip: swab.setStrip, setSleeve: flush.setSleeve });
  pack.paintLid(); pack.setLid(0); swab.setStrip(0); layTube(K, K.extRest.curve); layPort(K, K.extRest);
  return K;
}
export function dropThings(K) {
  K.group.traverse((o) => { if (!o.geometry?.userData.shared) o.geometry?.dispose?.(); for (const m of [].concat(o.material || [])) { for (const k of ['map', 'normalMap', 'bumpMap']) if (m[k] && !m[k].userData.shared) m[k].dispose(); m.userData.tex?.dispose?.(); m.dispose?.(); } });
}

/* ---------------------------------------------------------------- the ways the kit is placed */
export function layTube(K, points) {
  const c = new THREE.CatmullRomCurve3(points.map(V)), dr = K.bloodTube.userData.k || 0;
  K.tubing.geometry.dispose(); K.tubing.geometry = new THREE.TubeGeometry(c, 90, 0.115, 12, false); K.bloodTube.geometry.dispose(); K.bloodTube.geometry = new THREE.TubeGeometry(c, 200, 0.07, 8, false); K.tubing.userData.curve = c; lineBlood(K, dr);
}
// blood in the tubing, from the hub as far as it has come (0..1)
export function lineBlood(K, k) { K.bloodTube.userData.k = k; K.bloodTube.geometry.setDrawRange(0, Math.floor(Math.max(0, Math.min(1, k)) * 200) * 48); K.bloodTube.visible = k > 0; }
function layPort(K, at) { K.clampM.position.set(...at.clamp); K.port.position.set(...at.port); K.clampM.rotation.set(0, 0, 0); K.port.rotation.set(0, 0, 0); K.extAt = at; }
/* The extension set: as it is held (skin null), or lying on the skin (skin: { settle(world, height) }), the
   tubing, clip and port each at its own height on it. */
export function drape(K, skin, hubX, tilt = 0, mix = 1, swing = 1) {
  const between = (A, B, k) => ({ curve: A.curve.map((p, i) => p.map((v, q) => v + (B.curve[i][q] - v) * k)), clamp: A.clamp.map((v, q) => v + (B.clamp[q] - v) * k), port: A.port.map((v, q) => v + (B.port[q] - v) * k), clip: A.clip }), X = skin && swing > 0 ? between(K.extRest, K.extLaid, swing) : K.extRest, held = skin ? 1 : Math.min(1, Math.max(0, mix)), key = skin ? K.kit.matrix.elements.map((v) => v.toFixed(3)).join() + hubX.toFixed(2) + tilt.toFixed(3) + mix.toFixed(2) + swing.toFixed(2) : 'rest' + held.toFixed(2);
  if (key === K.drapeKey) return; K.drapeKey = key;
  if (!skin) { const q = between(K.extPack, X, held); layTube(K, q.curve); layPort(K, q); return; }
  const Mx = K.kit.matrix, inv = Mx.clone().invert(), q = new THREE.Vector3(), up = new THREE.Vector3();
  const drop = (p, h) => { q.set(p[0] + hubX, p[1], p[2]).applyMatrix4(Mx); const w = q.toArray(), s = skin.settle(skin.onTop ? skin.onTop(w, smooth(3.4, 8.5, -p[0])) : w, h); q.set(...s).applyMatrix4(inv); return [q.x - hubX, q.y, q.z]; };
  const normal = (p) => { const w = new THREE.Vector3(p[0] + hubX, p[1], p[2]).applyMatrix4(Mx).toArray(), g = [0, 1, 0]; skin.dist(w, g); return up.set(...g).transformDirection(inv).toArray(); };
  skin.lead?.(new THREE.Vector3(X.port[0] + hubX, X.port[1], X.port[2]).applyMatrix4(Mx).toArray());
  // the port lies along the skin: both its ends dropped onto it; turned up by `tilt` about the end the tubing joins
  const a = drop([X.port[0] + 1.95, X.port[1], X.port[2]], 0.3), b = drop([X.port[0] - 0.6, X.port[1], X.port[2]], 0.3), n = normal(a), d = V(a).sub(V(b)).normalize(); K.lies = { a, d: d.toArray(), n };
  if (tilt) { const ax = new THREE.Vector3().crossVectors(V(n), d).normalize(); d.applyAxisAngle(ax, tilt); }
  const y = V(n).addScaledVector(d, -V(n).dot(d)).normalize(), z = new THREE.Vector3().crossVectors(d, y);
  K.port.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(d, y, z)); K.port.position.copy(V(a)).addScaledVector(d, -1.95);
  const c = drop(X.clamp, 0.23), pts = X.curve.map((p, i) => (i ? drop(p, 0.125) : p)); pts.pop(); pts.push(V(a).addScaledVector(d, 0.55).toArray(), V(a).addScaledVector(d, -0.1).toArray());
  // (the tubing passes through the clip, a little up off the skin)
  pts[X.clip] = c.map((v, i) => v + (i === 1 ? -0.02 : 0));
  // part of the way down: between how it is held and how it lies
  const ends = [...X.curve.slice(0, -1), [X.port[0] + 1.95 - 0.55, X.port[1], X.port[2]], [X.port[0] + 1.95 + 0.1, X.port[1], X.port[2]]], part = (p, q) => p.map((v, i) => v + (q[i] - v) * mix);
  layTube(K, mix < 1 ? pts.map((p, i) => part(ends[Math.min(i, ends.length - 1)], p)) : pts);
  const t = K.tubing.userData.curve.getTangent(X.clip / (pts.length - 1)).negate(), cn = V(normal(c)), cy = cn.addScaledVector(t, -cn.dot(t)).normalize();
  K.clampM.position.set(...c); K.clampM.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(t, cy, new THREE.Vector3().crossVectors(t, cy)));
  if (mix < 1) { const o = new THREE.Quaternion(); K.port.position.lerpVectors(V(X.port), K.port.position, mix); K.clampM.position.lerpVectors(V(X.clamp), K.clampM.position, mix); K.port.quaternion.slerpQuaternions(o, K.port.quaternion.clone(), mix); K.clampM.quaternion.slerpQuaternions(o, K.clampM.quaternion.clone(), mix); }
  K.extAt = { clamp: c, port: K.port.position.toArray() };
}
// where the port lies when nothing holds it up: its end at the tubing, the way out of it, the way off the skin
export function portLies(K, hubX) { const M = K.kit.matrix, { a, d, n } = K.lies, dir = (v, s) => V(v).multiplyScalar(s).transformDirection(M).toArray(); return { at: V([a[0] + hubX, a[1], a[2]]).applyMatrix4(M).toArray(), out: dir(d, -1), up: dir(n, 1) }; }
/* A pad under the fingers: every part of it at its own height over the skin, as cloth lies. at: its middle on
   the skin, n the way out, u the way its x runs, lift: how far off the skin its middle is. */
export function layPad(g, skin, at, n, u, lift = 0) {
  g.matrixAutoUpdate = false; g.matrix.identity(); g.matrixWorldNeedsUpdate = true; const N = V(n).normalize(), U = V(u).addScaledVector(N, -V(u).dot(N)).normalize(), W = new THREE.Vector3().crossVectors(U, N), o = V(at);
  for (const m of g.children) {
    const p = m.geometry.attributes.position, rest = m.userData.rest ||= p.array.slice(), y0 = m.position.y || m.userData.y || 0; if (m.position.y) { m.userData.y = m.position.y; m.position.set(0, 0, 0); } m.frustumCulled = false;
    if (!m.userData.half) { let h = 0; for (let i = 1; i < rest.length; i += 3) h = Math.max(h, rest[i]); m.userData.half = h; }
    for (let i = 0; i < p.count; i++) { const x = rest[3 * i], y = rest[3 * i + 1], z = rest[3 * i + 2]; p.setXYZ(i, ...skin.settle([o.x + U.x * x + W.x * z, o.y + U.y * x + W.y * z, o.z + U.z * x + W.z * z], lift + y0 + y + m.userData.half)); }
    p.needsUpdate = true; m.geometry.computeVertexNormals();
  }
}
// points on what a dressing would lie over: the hub, the wings, the catheter, the tubing near them
export function cover(K) {
  K.kit.updateMatrixWorld(true); const out = [], v = new THREE.Vector3();
  const take = (o, every) => o.traverse((m) => { if (!m.isMesh || !m.visible || !m.geometry.attributes.position) return; const p = m.geometry.attributes.position; for (let i = 0; i < p.count; i += every) { v.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld); out.push([v.x, v.y, v.z, 0]); } });
  for (const o of K.hub.children) if (!K.hands.includes(o)) take(o, 5); take(K.cathM, 7);
  const c = K.tubing.userData.curve; for (let i = 0; i <= 34; i++) { v.copy(c.getPointAt(i / 50)).applyMatrix4(K.tubing.matrixWorld); out.push([v.x, v.y, v.z, 0.115]); }
  return out;
}
/* The wings are soft. Wherever they would sink into the skin they lie on it instead; flat, they lie down on it
   all over. lift: how far off the skin their undersides are. */
export function conform(K, skin, flat, lift = 0.02) {
  if (!skin) { if (K.wingsRest) return; for (const w of K.wings) { w.geometry.attributes.position.array.set(w.userData.rest); w.geometry.attributes.position.needsUpdate = true; w.geometry.computeVertexNormals(); } K.wingsRest = true; return; }
  K.wingsRest = false; K.kit.updateMatrixWorld(true); const v = new THREE.Vector3(), g = [0, 0, 0];
  for (const w of K.wings) {
    const pos = w.geometry.attributes.position, { rest, over } = w.userData, m = w.matrixWorld, inv = m.clone().invert();
    for (let i = 0; i < pos.count; i++) {
      v.set(rest[3 * i], rest[3 * i + 1], rest[3 * i + 2]).applyMatrix4(m); const h = skin.dist([v.x, v.y, v.z], g), want = lift + over[i], to = flat ? want : Math.max(h, want);
      if (to !== h) { v.x += g[0] * (to - h); v.y += g[1] * (to - h); v.z += g[2] * (to - h); } v.applyMatrix4(inv); pos.setXYZ(i, v.x, v.y, v.z);
    }
    pos.needsUpdate = true; w.geometry.computeVertexNormals();
  }
}
/* The kit where its needle is: `at` the point, `dir` the way it points, `up` out of the skin. flat 0..1: how far
   the hub (hubX, along the kit) has gone down onto what it lies on, the catheter left in the vein. */
export function setKit(K, { at, dir, up, hubX, flat = 0, lying }) {
  const k = K.kit; orient(k, at, dir, up); if (!(flat > 0)) return;
  const kd = v3.norm(v3.sub(dir, v3.mul(up, v3.dot(dir, up)))), low = v3.sub(lying.settle(v3.add(at, v3.mul(dir, hubX)), 0.215), v3.mul(kd, hubX));
  if (flat >= 1) { orient(k, low, kd, up); return; }
  const a = new THREE.Vector3(), q = new THREE.Quaternion(), z = new THREE.Vector3(), b = new THREE.Vector3(), q1 = new THREE.Quaternion();
  k.matrix.decompose(a, q, z); orient(k, low, kd, up); k.matrix.decompose(b, q1, z); k.matrix.compose(a.lerp(b, flat), q.slerp(q1, flat), z.set(1, 1, 1));
}
// how far (radians) the port must be turned up off the skin for a syringe on it to clear the limb
export function tiltClear(K, lying, hubX) { const q = portLies(K, hubX); return liftToClear(lying, q.at, q.out, q.up, TOOL, { max: 0.6 }); }
// the port's cap, drawn off it and turned as it comes: k 0..1
export function uncap(K, k) { K.portCap.position.x = -0.85 - 1.8 * k; K.portCap.rotation.x = -3 * k; K.portCap.visible &&= k < 0.99; }

/* ---------------------------------------------------------------- the gloved hands at the site */
// (two fingers out, level over the skin, the others folded away; from the foot of the picture, a little to its right)
const FEELING = { f: [[20, 24, 12], [22, 27, 13], [28, 96, 60], [30, 98, 62]], thumb: [30, 30, 35], spread: 0 };
const skinDir = (G, a, l, tan) => v3.norm(v3.sub(G.worldAt(a + tan[0] * 0.3, l + tan[1] * 0.3), G.worldAt(a, l)));
const reach = (G, a, l, n) => { const f = skinDir(G, a, l, [1, 0]); return v3.norm(v3.add(v3.mul(f, 0.88), v3.mul(v3.cross(f, n), -0.47))); };
/* Each puts its hand to the skin at (a, l) and says what it does to it: { p, R, d }, for ivArm.js pressed().
   feel: two fingertips sunk in `down`; scrub: the swab under them; pressPad: the gauze, held 0..1; holdTaut: the
   other hand's thumb, 3 cm below the mark, drawing the skin back, u 0..1. */
export function feel(K, G, { a, l }, down) {
  const n = G.normalAt(a, l), p = v3.sub(G.worldAt(a, l), v3.mul(n, down)); K.right.pose(FEELING); K.right.place([0, 1], p, reach(G, a, l, n), n); K.finger.visible = true; return { p, R: 0.62, d: Math.max(0, down) };
}
export function scrub(K, G, skin, { a, l }) {
  const n = G.normalAt(a, l), f = reach(G, a, l, n), p = G.worldAt(a, l); layPad(K.swab, skin, p, n, f, -0.05); K.right.pose(FEELING); K.right.place([0, 1], v3.add(p, v3.mul(n, 0.1)), f, n); K.finger.visible = true; return { p, R: 1.1, d: 0.09 };
}
export function pressPad(K, G, skin, { a, l }, held) {
  const n = G.normalAt(a, l), f = reach(G, a, l, n), p = G.worldAt(a, l), d = 0.16 * held; layPad(K.gauze, skin, p, n, f, 0.03 - d);
  if (held > 0) { K.right.pose(FEELING); K.right.place([0, 1], v3.add(p, v3.mul(n, 0.36 - d + 1.6 * (1 - held))), f, n); K.finger.visible = true; } return { p, R: 1.5, d };
}
export function holdTaut(K, G, mark, u) {
  const s = 2.7 + 0.4 * u, a = mark.a - mark.tan[0] * s, l = mark.l - mark.tan[1] * s, n = G.normalAt(a, l), f = skinDir(G, a, l, mark.tan), p = v3.add(G.worldAt(a, l), v3.mul(n, 1.2 * (1 - u) - 0.16 * u));
  K.left.pose('thumb'); K.left.place(4, p, v3.norm(v3.sub(f, v3.mul(n, 0.3))), n); K.thumb.visible = u > 0.02; return { p, R: 0.85, d: 0.16 * u };
}

/* The kit's moving parts, cm along it: thr the catheter's advance, off the seal's slide, back the needle's
   withdrawal; settled: the hub lying flat, the catheter dipping in at its nose. */
export function layKit(K, { thr = 0, off = 0, back = 0, settled = false, dip = 1, needle = true, cath = true, inLumen = false, line = 0, flash = 0, artery = false, clampOpen = true, portCap = true, sheath = false, hands = false } = {}) {
  const hubX = -0.15 - 2.5 - 0.45 + thr + off;
  K.needle.position.set(-1.6 - back, 0, 0); K.needle.visible = needle; K.housing.position.set(-0.15 - 2.5 - 0.9 - back, 0, 0); K.housing.visible = needle;
  K.cathM.visible = cath; K.cathM.position.set(-0.15 - 1.25 + thr + off, 0, 0); K.cathM.rotation.z = -Math.PI / 2;
  if (settled || dip > 0 && dip < 1) { const a = dip * 30 * Math.PI / 180, nose = hubX + 0.4; K.cathM.rotation.z = -Math.PI / 2 - a; K.cathM.position.set(nose + Math.cos(a) * 1.25, -Math.sin(a) * 1.25, 0); }
  K.hub.position.set(hubX, 0, 0); K.ext.position.set(hubX, 0, 0);
  K.cathM.material.color.setHex(inLumen ? 0xc9404c : 0xf6f8fa); lineBlood(K, line); K.portTip.material.color.setHex(line >= 1 ? 0x9a1822 : 0xf2f6f9);
  K.flashFill.scale.set(1, Math.max(0.01, flash), 1); K.flashFill.material.color.setHex(artery ? 0xe01822 : 0x8a0a12); K.flashFill.visible = needle && flash > 0.01;
  K.clampJaw.rotation.z = -0.03 + 0.45 * +clampOpen; K.portCap.visible = portCap; K.sheath.visible = sheath; K.sheath.position.x = 0; for (const h of K.hands) h.visible = hands;
  return hubX;
}
// the port's end, in the world, and the way out of it
export function portFrame(K) { K.kit.updateMatrixWorld(true); const a = new THREE.Vector3(-0.6, 0, 0).applyMatrix4(K.port.matrixWorld), b = new THREE.Vector3(-1.6, 0, 0).applyMatrix4(K.port.matrixWorld), y = new THREE.Vector3(0, 1, 0).transformDirection(K.port.matrixWorld); return { at: a.toArray(), out: b.sub(a).normalize().toArray(), up: y.toArray() }; }
const ROLL = 62;
/* The syringe on the port, turned `twist` degrees about itself; the cap, likewise. The way down across the
   barrel comes back, for the blood to sink. */
export function laySyringe(K, { on = false, twist = 0, roll = ROLL, cap = false, capTwist = 0, back = 0 } = {}) {
  K.syringe.visible = on; K.luer.visible = cap; if (!on && !cap) return null;
  const f = portFrame(K), at = (d) => f.at.map((v, i) => v + f.out[i] * d), D = Math.PI / 180;
  if (cap) { orient(K.luer, at(-0.1 + back), f.out, f.up); K.luer.matrix.multiply(new THREE.Matrix4().makeRotationZ(-Math.PI / 2)).multiply(new THREE.Matrix4().makeRotationY(capTwist * D)); }
  if (!on) return null;
  // (locked, its label is turned away: at that roll the clear side is up, and what is in it shows against the label's back)
  orient(K.syringe, at(0.14 + back), f.out.map((v) => -v), f.up); K.syringe.matrix.multiply(new THREE.Matrix4().makeRotationX((twist + roll) * D));
  const inv = K.syringe.matrix.clone().invert(), d = new THREE.Vector3(0, -1, 0).transformDirection(inv), m = Math.hypot(d.y, d.z) || 1;
  return { down: [d.y / m, d.z / m], tilt: Math.max(-1, Math.min(1, -d.x)) };
}
// what the port and the syringe on it take up, from the end the tubing joins: [how far along, radius]
export const TOOL = [[0.4, 0.2], [1.0, 0.31], [1.6, 0.31], [2.3, 0.27], [2.75, 0.46], [3.3, 0.77], [4.6, 0.77], [6.2, 0.77], [7.8, 0.77], [9.3, 0.79], [9.65, 0.79], [11, 0.6], [12.6, 0.79]];
