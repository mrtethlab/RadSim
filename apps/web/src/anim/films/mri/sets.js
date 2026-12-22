/* MRI FILM: the 3D sets. The app's own scanner room (mriModel.js buildMRRoom: the magnet, the table,
   the patient, the coils, the shielded room); the magnet cut open to show what is under its covers,
   layer inside layer; a head made of its own slices (the T1 pictures, glowing), for the slices and
   planes. Units cm; the bore runs along z, its middle (the isocentre) at the origin, the table at +z. */
import * as THREE from 'three';
import { buildMRRoom, MAG } from '../../../mriModel.js';
import { std, mesh, setOpacity } from '../../kit/stage.js';

export const HOME = { patient: true, dir: 'HFS', on: { head: true, phones: true, sheetUp: true, pads: true }, y: MAG.YUP, z: MAG.HOME, door: 0, detector: 'ok', laser: false };

export async function buildSets(api, P) {
  const { scene } = api, S = {};
  S.room = await buildMRRoom(api.renderer);
  scene.add(S.room.group);
  S.magnet = S.room.group.children[0];
  S.room.group.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  S.strays = [];
  S.state = { ...HOME, on: { ...HOME.on } };
  S.sync = (o = {}) => { Object.assign(S.state, o); S.room.sync(S.state); };
  S.sync();
  S.screens = (t = 0) => S.room.screens({ field: '3', name: 'PATIENT', right: 'HEAD', line1: 'BRAIN ROUTINE', line2: 'READY', t });
  S.screens();
  // the cradle's position that puts a level of the body (mm, head first) at the isocentre
  S.isoZ = (bodyZ) => -S.room.zOf(bodyZ, 'HFS');
  // the head coil: the rider's second child (mriModel.js puts the patient first, then the coils)
  S.headCoil = S.room.patient.group.parent.children[1];
  // see-through one inside another, and seen square on, where none is nearer: drawn from the inside out
  { let n = 1; for (const g of [S.room.patient.group, S.headCoil]) g.traverse((o) => { if (o.isMesh) o.renderOrder = n++; }); }
  S.cut = cutaway();
  scene.add(S.cut.group);
  S.head = sliceHead(P);
  scene.add(S.head.group);
  S.show = ({ room = true, magnet = true, cut = false, head = false } = {}) => {
    S.room.group.visible = room; S.magnet.visible = room && magnet;
    S.cut.group.visible = cut; S.head.group.visible = head;
    for (const o of S.strays) o.visible = false;             // a step's own props (the cylinder, the field's line) never outlive it
    S.bare(false);
  };
  // only the patient (and the head coil) of the room, or all of it again
  const hidden = [];
  S.bare = (on) => {
    for (const o of hidden.splice(0)) o.visible = true;
    if (!on) return;
    const keep = (o) => { for (let q = o; q; q = q.parent) if (q === S.room.patient.group || q === S.headCoil) return true; return false; };
    S.room.group.traverse((o) => { if ((o.isMesh || o.isLine) && o.visible && !keep(o)) { o.visible = false; hidden.push(o); } });
  };
  return S;
}

/* ---------------------------------------------------------------- the magnet, cut open
   Real proportions for a 3 T wide-bore magnet, outside in: the vacuum vessel (to 100 cm), the
   radiation shields, the helium vessel with the main coils and the shielding coils in it, the
   passive shims, the gradient coil (the x and y saddles, the z pairs), the RF body coil (a birdcage)
   and the bore liner. A quarter is cut away, toward the viewer and up. */
function cutaway() {
  // the open wedge: from angle A0 (round the bore from +x toward +y) for OPEN; the lathe's angle is the
  // bore's plus a quarter turn (its points at (r sin ph, -r cos ph) once laid along z)
  const g = new THREE.Group(), A0 = -0.3, OPEN = Math.PI * 0.62, S0 = A0 + OPEN, PH0 = S0 + Math.PI / 2, PHL = 2 * Math.PI - OPEN;
  const parts = {};
  // a shell r0..r1, z0..z1, round the bore but for the open wedge (lathe of its section)
  const shell = (r0, r1, z0, z1, mat) => {
    const pts = [new THREE.Vector2(r0, z0), new THREE.Vector2(r1, z0), new THREE.Vector2(r1, z1), new THREE.Vector2(r0, z1), new THREE.Vector2(r0, z0)];
    const m = new THREE.Mesh(new THREE.LatheGeometry(pts, 96, PH0, PHL), mat);
    m.rotation.x = Math.PI / 2;               // the lathe's axis (y) along the bore (z)
    const grp = new THREE.Group(); grp.add(m);
    // the cut faces
    for (const ph of [PH0, PH0 + PHL]) {
      const f = new THREE.Mesh(new THREE.PlaneGeometry(r1 - r0, z1 - z0), mat), r = (r0 + r1) / 2;
      const rad = new THREE.Vector3(Math.sin(ph), -Math.cos(ph), 0), Z = new THREE.Vector3(0, 0, 1), n = new THREE.Vector3().crossVectors(rad, Z);
      f.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(rad, Z, n));
      f.position.set(r * rad.x, r * rad.y, (z0 + z1) / 2);
      grp.add(f);
    }
    return grp;
  };
  const M = (c, o = {}) => std(c, 0.5, 0.25, { side: THREE.DoubleSide, transparent: true, opacity: 1, ...o });
  parts.vessel = shell(92, 100, -84, 84, M(0xb9c1c8, { metalness: 0.6, roughness: 0.35 }));
  parts.shield = shell(86, 88, -80, 80, M(0xd08a4a, { metalness: 0.5 }));
  parts.helium = shell(60, 84, -76, 76, M(0x6fd3ff, { opacity: 0.28, roughness: 0.15, depthWrite: false, emissive: 0x0b3a4f }));
  parts.shim = shell(56, 58, -70, 70, M(0x8a96a2));
  parts.grad = shell(44, 54, -66, 66, M(0x2d3640, { opacity: 0.35, depthWrite: false }));
  parts.rf = new THREE.Group();
  parts.liner = shell(35, 36.2, -84, 84, M(0xe9edf1, { opacity: 0.9 }));
  for (const k of Object.keys(parts)) g.add(parts[k]);
  // the main coils: bands of wire in the helium; two larger shielding coils outside them
  const copper = std(0xc87533, 0.35, 0.8, { emissive: 0x000000 });
  const band = (r, z, w, t, mat) => {
    const m = new THREE.Mesh(new THREE.LatheGeometry([new THREE.Vector2(r, z - w / 2), new THREE.Vector2(r + t, z - w / 2), new THREE.Vector2(r + t, z + w / 2), new THREE.Vector2(r, z + w / 2), new THREE.Vector2(r, z - w / 2)], 96, PH0, PHL), mat);
    m.rotation.x = Math.PI / 2; return m;
  };
  parts.coils = new THREE.Group();
  for (const [z, w] of [[-60, 12], [-36, 10], [-12, 8], [12, 8], [36, 10], [60, 12]]) parts.coils.add(band(64, z, w, 6, copper));
  for (const z of [-62, 62]) parts.coils.add(band(78, z, 10, 4, copper));
  g.add(parts.coils);
  // the gradient coils: z, two loops each side wound opposite ways; x and y, four saddles each
  const wire = (pts, c) => {
    const curve = new THREE.CatmullRomCurve3(pts, true), m = new THREE.Mesh(new THREE.TubeGeometry(curve, 160, 0.9, 6, true), std(c, 0.4, 0.3, { emissive: c, emissiveIntensity: 0.15 }));
    return m;
  };
  const arc = (r, z, a0, a1, n = 24) => Array.from({ length: n + 1 }, (_, i) => { const a = a0 + (a1 - a0) * i / n; return new THREE.Vector3(r * Math.cos(a), r * Math.sin(a), z); });
  const cutOK = (a) => (((a - S0) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI) < PHL - 0.02;
  parts.gz = new THREE.Group(); parts.gx = new THREE.Group(); parts.gy = new THREE.Group();
  for (const z of [-46, -38, 38, 46]) {
    // a loop, but where the wedge is open (its two ends joined by nothing: an open curve)
    const pts = []; for (let i = 0; i <= 90; i++) { const a = i / 90 * 2 * Math.PI; if (cutOK(a)) pts.push(new THREE.Vector3(52 * Math.cos(a), 52 * Math.sin(a), z)); }
    const curve = new THREE.CatmullRomCurve3(pts, false);
    parts.gz.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 120, 0.9, 6, false), std(0x00e436, 0.4, 0.2, { emissive: 0x00e436, emissiveIntensity: 0.15 })));
  }
  // a saddle: an arc at each end joined along the bore, centred on angle c, radius r
  const saddle = (r, c, half, z0, z1) => [...arc(r, z0, c - half, c + half), ...arc(r, z1, c + half, c - half)];
  for (const [grp, c0, col, r] of [[parts.gx, 0, 0xff004d, 48], [parts.gy, Math.PI / 2, 0x29adff, 50]]) {
    for (const c of [c0, c0 + Math.PI]) for (const [z0, z1] of [[6, 52], [-52, -6]]) {
      const pts = saddle(r, c, 1.05, z0, z1).filter((p) => cutOK(Math.atan2(p.y, p.x)));
      if (pts.length > 8) grp.add(wire(pts, col));
    }
  }
  g.add(parts.gz, parts.gx, parts.gy);
  // the birdcage: two end rings and sixteen rungs
  const rfm = std(0xe8b830, 0.3, 0.8, { emissive: 0xe8b830, emissiveIntensity: 0.12 });
  for (const z of [-28, 28]) {
    const pts = []; for (let i = 0; i <= 90; i++) { const a = i / 90 * 2 * Math.PI; if (cutOK(a)) pts.push(new THREE.Vector3(39 * Math.cos(a), 39 * Math.sin(a), z)); }
    parts.rf.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, false), 120, 0.8, 6, false), rfm));
  }
  for (let k = 0; k < 16; k++) {
    const a = k / 16 * 2 * Math.PI; if (!cutOK(a)) continue;
    const rung = mesh(new THREE.CylinderGeometry(0.7, 0.7, 56, 6), rfm, 39 * Math.cos(a), 39 * Math.sin(a), 0); rung.rotation.x = Math.PI / 2; parts.rf.add(rung);
  }
  // a set of parts lit up (emissive) or dimmed, the rest as they are
  const glow = (obj, on, c = 0xffec27) => obj.traverse((o) => { if (o.isMesh && o.material.emissive) { o.material.emissive.setHex(on ? c : 0x000000); o.material.emissiveIntensity = on ? 0.6 : 0.15; } });
  const fade = (obj, a) => setOpacity(obj, a);
  return { group: g, parts, glow, fade, A0, OPEN };
}

/* ---------------------------------------------------------------- the head, from its slices
   The T1 slices of the planes sheet: the axial stack every 8 mm as glowing planes, and the three
   planes through the middle and an oblique one, each a texture of its picture (black clear). In the
   model's millimetres: +x the patient's left, +y back, +z up; shown upright here: world x = model x,
   world y = model z, world z = -model y (the face toward +z). 1 world unit = 1 cm. */
function sliceHead(P) {
  const g = new THREE.Group(), e = P.man.planes, fov = (e.fov || 256) / 10;
  const tex = (name) => { const t = new THREE.CanvasTexture(P.tile('planes', name)); t.colorSpace = THREE.SRGBColorSpace; return t; };
  const plane = (name, opacity = 0.5) => {
    const t = tex(name), m = new THREE.MeshBasicMaterial({ map: t, alphaMap: t, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
    return new THREE.Mesh(new THREE.PlaneGeometry(fov, fov), m);
  };
  const W = (x, y, z) => new THREE.Vector3(x / 10, z / 10, -y / 10);
  const stack = [];
  for (const name of Object.keys(e.tiles)) {
    if (!/^z-?\d+$/.test(name)) continue;
    const [, c] = e.at[name], m = plane(name, 0.55);
    m.rotation.x = Math.PI / 2;             // the picture's top (the front of the head) toward +z
    m.position.copy(W(c[0], c[1], c[2]));
    m.userData.z = c[2];
    g.add(m); stack.push(m);
  }
  const three = {};
  for (const name of ['ax', 'sag', 'cor', 'obl']) {
    const [pl, c, tilt] = e.at[name], m = plane(name, 0);
    m.position.copy(W(c[0], c[1], c[2]));
    if (pl === 'ax') m.rotation.x = Math.PI / 2;
    if (pl === 'sag') m.rotation.y = Math.PI / 2;          // its left (the face) toward +z
    if (pl === 'cor' && tilt) m.rotation.x = (tilt.tilt || 0) * Math.PI / 180;
    m.visible = false; g.add(m); three[name] = m;
  }
  // a frame round a slice: what is selected
  const sel = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.PlaneGeometry(fov, fov)), new THREE.LineBasicMaterial({ color: 0xffec27, transparent: true }));
  sel.visible = false; g.add(sel);
  return { group: g, stack, three, sel, W, fov };
}
