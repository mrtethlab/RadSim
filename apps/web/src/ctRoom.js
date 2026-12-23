/* ============================================================================
   THE CT ROOM: the walls, the light, the power injector and the ECG monitor
   ============================================================================
   A scan room of about 6.4 x 6.6 m round the scanner (ctModel.js): a welded floor with an inlaid field
   under the machine, a timber feature wall behind the gantry, the control room's lead-glass window and
   the staff door in the left wall, the patients' double door at the foot end, an X-RAY ON lamp over each,
   handrails, and a ceiling of light panels with a lit sky over the couch. The contrast
   injector stands on the patient's right and the ECG monitor for gated scans on the left, each on its own
   stand; the ECG's pads and leads are laid on the patient.

   Frame, as ct.js: cm, the bore along z with the couch at +z, the isocentre at (0, 6, 0), the floor at
   y = -94. The walls are seen only from inside, so the room can be looked into from anywhere, and what
   hangs on a wall (or from the ceiling) is hidden with it. Loaded when CT is opened (ct.js). */
import * as THREE from 'three';
import { environment } from './studio.js';
import { rbox, cord } from './anim/kit/form.js';
import { mesh, cyl, canvasTex, decal, slab, lathe } from './solids.js';

export const FLOOR = -94;
export const ROOM = { x0: -300, x1: 330, z0: -230, z1: 430, top: 192 };
// where the injector stands: at the patient's right, by the couch's head end, turned to the room
export const INJECTOR_AT = { x: -128, z: 118, turn: 0.72 };
// and the ECG monitor: across the couch from it
export const ECG_AT = { x: 124, z: 116, turn: -0.74 };
const FONT = '"Barlow Condensed", Arial, sans-serif';

function mats(renderer) {
  const e = { envMap: environment(renderer), envMapIntensity: 0.45 };
  const std = (color, roughness = 0.5, metalness = 0, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness, metalness, ...e, ...extra });
  const gloss = (color, extra = {}) => new THREE.MeshPhysicalMaterial({ color, roughness: 0.34, metalness: 0, clearcoat: 0.6, clearcoatRoughness: 0.22, ...e, ...extra });
  return { std, gloss, white: gloss(0xeceff1), grey: std(0x99a2a9, 0.5, 0.05), greyD: std(0x4c565e, 0.5, 0.1), dark: std(0x22272c, 0.45), steel: std(0xc6ccd1, 0.28, 0.8, { envMapIntensity: 0.9 }), rubber: std(0x202326, 0.85), frame: std(0x8b959c, 0.4, 0.5) };
}
const panel = (draw, w, h, px = 512, extra = {}) => decal(canvasTex(px, Math.round(px * h / w), draw), w, h, { transparent: false, ...extra });

/* ---------------------------------------------------------------- the power injector */
/* A roller-pump injector on a wheeled stand: a round base on four casters with a bin on it, a leaning
   column, the pump behind a blue cover shaped like a fan with its small display, a ring to push it by,
   and over it the head: two shaded holders for contrast and a clear bottle of saline between them, each
   over its own valve. Its front is +z; the floor is y = 0. */
export function buildInjector(renderer) {
  const M = mats(renderer), g = new THREE.Group(); g.name = 'ctInjector';
  const blue = new THREE.MeshPhysicalMaterial({ color: 0x1160aa, roughness: 0.26, clearcoat: 0.5, clearcoatRoughness: 0.2, transparent: true, opacity: 0.8, envMap: environment(renderer), envMapIntensity: 0.45, side: THREE.DoubleSide, depthWrite: false });
  const clear = new THREE.MeshPhysicalMaterial({ color: 0xf1f6fa, roughness: 0.2, clearcoat: 1, transparent: true, opacity: 0.5, envMap: environment(renderer), envMapIntensity: 0.7, side: THREE.DoubleSide, depthWrite: false });
  const arm = M.std(0xa3a7ad, 0.48, 0.05), bowl = M.std(0x7d848b, 0.55, 0.05), black = M.std(0x17191c, 0.6);
  // the base: a white disc over a grey bowl, four grey legs and their twin casters, the bin
  g.add(mesh(lathe([[0, 9], [17, 9], [21.4, 12], [23.4, 21], [0, 21]]), bowl), mesh(lathe([[0, 20.6], [25.4, 20.6], [26.6, 21.8], [26.4, 26], [24.8, 28.4], [17.4, 29.8], [0, 29.8]]), M.white), mesh(lathe([[0, 29.6], [16.6, 29.6], [16.2, 30.3], [0, 30.3]]), M.grey));
  for (const [a, k] of [[0.74, 1], [-0.74, 1], [Math.PI - 0.74, 1], [Math.PI + 0.74, 1]]) {
    const l = new THREE.Group(); l.rotation.y = a; g.add(l);                                                     // (its own +z outward)
    l.add(mesh(slab([[14, 28.8, 3], [27, 28.6, 5], [38.6, 24.6, 4], [38.6, 17.4, 2], [27, 18.4, 2], [15, 19.4, 2]], 13.6, 2).rotateY(-Math.PI / 2), arm));
    const c = new THREE.Group(); c.position.set(0, 0, 33.4); c.rotation.y = k * 0.5 - a * 0.4; l.add(c);
    c.add(mesh(cyl(2.4, 2.8, 5.4), arm, 0, 15.6, 0), mesh(slab([[-2.6, 13.8, 1.6], [2.4, 13.8, 1.6], [5.4, 6.2, 2], [2.6, 5, 1], [-3.2, 10, 2]], 3, 1).rotateY(-Math.PI / 2), M.white));
    for (const s of [-1, 1]) c.add(mesh(cyl(6.4, 6.4, 2.6, 'x', 40), black, s * 3, 6.4, 3), mesh(cyl(4.7, 4.7, 0.5, 'x', 36), arm, s * 4.3, 6.4, 3));
  }
  g.add(mesh(lathe([[0, 30.4], [11.6, 30.4], [13.4, 61.4], [13.7, 62.2], [13, 62.2], [12.7, 61.2], [11, 31.6], [0, 31.6]]), M.std(0xb4b9be, 0.42), 0, 0, 6.6));
  const mark = (x, y, z) => { const p = panel((c, w, h) => { c.fillStyle = '#eef0f1'; c.fillRect(0, 0, w, h); c.strokeStyle = '#c8303a'; c.lineWidth = 9; for (const q of [0.28, 0.72]) { c.beginPath(); c.arc(w * q, h / 2, h * 0.3, 0, 7); c.stroke(); c.beginPath(); c.moveTo(w * q - h * 0.2, h / 2 + h * 0.2); c.lineTo(w * q + h * 0.2, h / 2 - h * 0.2); c.stroke(); } }, 8, 3, 256); p.position.set(x, y, z); return p; };
  g.add(mark(0, 23.8, 26.62)); for (const x of [-1.5, 1.5]) g.add(mesh(cyl(0.6, 0.6, 0.3, 'z', 16), black, x, 21.4, 25.6)); g.add(mesh(rbox(5.4, 1, 0.5, 0.3), black, 0, 19.4, 22.6));
  // the column: upright from the back of the base, then leaning forward to carry the pump
  g.add(mesh(slab([[-17, 29, 2], [-5, 29, 2], [-5.6, 66, 6], [3.4, 82, 8], [4.6, 118, 6], [-1, 131, 4], [-13, 131, 4], [-16.6, 96, 10]], 19.4, 3).rotateY(-Math.PI / 2), M.white));
  g.add(mesh(rbox(0.5, 12, 3.4, 0.2), M.grey, -9.7, 60, -11), mesh(rbox(19.8, 0.5, 9, 0.2), M.grey, 0, 71, -9));
  // the side tray and the hook the patient line hangs on
  g.add(mesh(rbox(17, 1.4, 12, 0.6), M.white, 16, 108, -8), mesh(rbox(17, 4.4, 1, 0.5), M.white, 16, 110, -13.6), mesh(rbox(1, 4.4, 12, 0.5), M.white, 24, 110, -8));
  g.add(mesh(rbox(7.4, 12.4, 3.4, 1.2), M.white, -17.6, 97, -4), mesh(rbox(5, 1.2, 0.6, 0.3), M.steel, -17.6, 100, -2.2), mesh(rbox(5, 5, 2.4, 0.8), M.white, -12, 97, -6));
  // the pump, tilted back: the white housing, the rotor and its rollers, the lines, all behind the cover
  const pump = new THREE.Group(); pump.position.set(0, 96, 9.6); pump.rotation.x = -0.36; g.add(pump);
  const fan = (k) => { const s = new THREE.Shape(), w1 = 15.6 * k, w0 = 9 * k, t = 21.4 * k, b = -21.6 * k; s.moveTo(-w0 + 3, b); s.quadraticCurveTo(0, b - 1.6, w0 - 3, b); s.quadraticCurveTo(w0, b + 0.6, w0 + 0.6, b + 4); s.lineTo(w1, t - 5); s.quadraticCurveTo(w1 + 0.4, t - 2, w1 - 2.4, t - 1); s.quadraticCurveTo(0, t + 5, -w1 + 2.4, t - 1); s.quadraticCurveTo(-w1 - 0.4, t - 2, -w1, t - 5); s.lineTo(-w0 - 0.6, b + 4); s.quadraticCurveTo(-w0, b + 0.6, -w0 + 3, b); return s; };
  const ext = (sh, d, bev) => new THREE.ExtrudeGeometry(sh, { depth: d, bevelEnabled: true, bevelThickness: bev, bevelSize: bev, bevelOffset: -bev, bevelSegments: 5, curveSegments: 24 });
  pump.add(mesh(ext(fan(0.985), 7, 1.6), M.white, 0, 0, -7.6), mesh(ext(fan(0.94), 0.8, 0.4), M.std(0xcdd6dc, 0.5), 0, 0, 0.8));
  const rotor = new THREE.Group(); rotor.position.set(0, -9.6, 2.6); pump.add(rotor); pump.add(mesh(cyl(8.6, 8.6, 1.2, 'z', 56), black, 0, -9.6, 2.2), mesh(new THREE.TorusGeometry(8.7, 0.7, 10, 56), M.std(0x6b747b, 0.4, 0.4), 0, -9.6, 2.8));
  rotor.add(mesh(cyl(5.4, 5.4, 1.6, 'z', 40), M.std(0xd6dade, 0.35, 0.3), 0, 0, 0.9), mesh(cyl(1.6, 1.6, 2.6, 'z', 24), M.steel, 0, 0, 1.4)); for (let i = 0; i < 6; i++) { const a = i / 6 * 2 * Math.PI; rotor.add(mesh(cyl(1.7, 1.7, 2.4, 'z', 22), M.std(0xe8ebed, 0.3, 0.2), 5.6 * Math.cos(a), 5.6 * Math.sin(a), 1.4)); }
  const line = M.std(0xe7edf0, 0.3, 0, { transparent: true, opacity: 0.9 });
  for (const s of [-1, 0, 1]) pump.add(mesh(cord([[s * 9.6, 20, 2.6], [s * 8, 13, 3.4], [s * 4, 6, 3.6], [s * 2.6, 0.6, 3.4]], 0.42, false, 40), line)); pump.add(mesh(cord([[8.4, -9.6, 4.6], [9.6, -3, 4], [11.6, 4, 3], [15, 7, 0]], 0.42, false, 40), line), mesh(rbox(9, 5, 2.4, 0.8), M.white, 0, 1.6, 2.4));
  const cover = mesh(ext(fan(1), 5.4, 2.4), blue, 0, 0, 1.4); cover.renderOrder = 3; pump.add(cover);
  // the display: a pale oval set in the cover, two rows of keys, the screen between (drawn by sync)
  const oval = new THREE.Shape(); oval.absellipse(0, 0, 11, 3.9, 0, 2 * Math.PI); const op = mesh(ext(oval, 1.2, 0.6), M.white, 0, 9.4, 8.9); op.renderOrder = 4; pump.add(op);
  const cv = document.createElement('canvas'); cv.width = 384; cv.height = 96; const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; const scr = decal(tex, 13, 3.25, { transparent: false }); scr.position.set(0, 10, 10.76); scr.renderOrder = 5; pump.add(scr);
  for (const [x, c] of [[-4.4, 0x9aa4ab], [-1.6, 0x9aa4ab], [1.2, 0xe04a2f], [4, 0x9aa4ab]]) { const k = mesh(cyl(0.72, 0.72, 0.5, 'z', 20), M.std(c, 0.4), x, 7.1, 10.7); k.renderOrder = 5; pump.add(k); } for (const s of [-1, 1]) { const k = mesh(cyl(0.6, 0.6, 0.4, 'z', 18), M.grey, s * 8.8, 10, 10.6); k.renderOrder = 5; pump.add(k); }
  const word = decal(canvasTex(512, 160, (c, w, h) => { c.fillStyle = 'rgba(240,248,255,.92)'; c.textAlign = 'center'; c.font = `700 78px ${FONT}`; c.fillText('allrich INJECT', w / 2, 70); c.font = `600 44px ${FONT}`; c.fillText('CT motion', w / 2, 128); }), 10, 3.1); word.position.set(0, -17.4, 9.26); word.renderOrder = 5; pump.add(word);
  // the ring: brushed grey, round the lower half of the pump, on two studs
  const ring = mesh(new THREE.TorusGeometry(20.6, 1.75, 18, 96), M.std(0xaab0b5, 0.36, 0.45), 0, -5, -1.4); pump.add(ring); for (const s of [-1, 1]) pump.add(mesh(cyl(1.5, 1.5, 9, 'x', 20), M.grey, s * 16, 4.8, -3));
  // the head: a white bar with three valves let into it, a bottle over each
  const head = new THREE.Group(); head.position.set(0, 131.4, -5); g.add(head); head.add(mesh(slab([[-6.4, -9, 3], [5.4, -9, 3], [8.2, -2, 4], [6.6, 8, 3], [-6.4, 8, 3]], 39, 2).rotateY(-Math.PI / 2), M.white));
  head.add(mesh(rbox(36, 24, 2.2, 1), M.white, 0, 17, -5.6));
  const stations = [-12.4, 0, 12.4].map((x, i) => {
    const q = new THREE.Group(); q.position.set(x, 0, 0); head.add(q); const door = new THREE.Group(); door.position.set(0, -0.6, 7.2); door.rotation.x = 0.1; q.add(door);
    door.add(mesh(rbox(9.4, 13.6, 1.8, 1), M.std(0xb9bfc4, 0.42, 0.15)), mesh(cyl(3, 3.1, 1.4, 'z', 32), M.std(0x7f888f, 0.4, 0.3), 0, 1.6, 1.3), mesh(rbox(1.3, 5.4, 1.4, 0.5), M.std(0x596269, 0.4, 0.3), 0, 1.6, 2.3), mesh(cyl(0.9, 0.9, 0.3, 'z', 18), M.std([0x4fa65c, 0x3f7fc0, 0x4fa65c][i], 0.4), 2.6, -4.4, 1));
    q.add(mesh(cyl(1.5, 1.9, 5, 'y', 24), M.std(0x8d969d, 0.4, 0.2), 0, 9.2, 3.4), mesh(lathe([[0, 11], [2.6, 11], [3, 13.4], [0, 13.4]]), M.grey, 0, 0, 3.4));
    // the bottle, neck down; what is left in it stands lower as it is drawn
    const R = i === 1 ? 3.6 : 4.5, H = i === 1 ? 13 : 15.4, B = 13.4, glass = lathe([[0, B], [1.5, B], [1.6, B + 2], [R, B + 5], [R, B + H - 1.4], [R - 1.2, B + H], [0, B + H]]);
    const b = mesh(glass, i === 1 ? clear : M.std(0xd9e6ee, 0.2, 0, { transparent: true, opacity: 0.55, depthWrite: false }), 0, 0, 3.4); b.renderOrder = 1; q.add(b);
    const fill = mesh(cyl(R - 0.4, R - 0.4, 1, 'y', 36), M.std(i === 1 ? 0xcfe4f2 : 0xe9eef0, 0.3), 0, 0, 3.4); fill.userData = { y: B + 5, h: H - 6.6 }; q.add(fill);
    if (i !== 1) {   // the shaded holder: a deep cup open at the front seam, its lugs
      const cup = mesh(lathe([[6, 11.6], [6.4, 12.6], [6.5, 31.6], [5.9, 33.4], [3, 34.2], [0, 34.4]]), blue, 0, 0, 3.4); cup.renderOrder = 3; cup.castShadow = false; q.add(cup);
      for (const s of [-1, 1]) for (const y of [15, 28.6]) { const l = mesh(rbox(1.6, 2, 1.8, 0.5), M.std(0x1a5b98, 0.3), s * 6.9, y, 3.4); q.add(l); }
    } else for (const s of [-1, 1]) q.add(mesh(cord([[s * 4.9, 10, 2], [s * 5.2, 17, 3], [s * 4.4, 22, 6.4], [s * 3.9, 23, 7]], 0.4, false, 30), M.grey));
    return fill;
  });
  // the line to the patient: coiled on its hook, or run to the couch when an injection is set up
  const hang = mesh(cord([[-17.6, 91, -1.8], [-18.4, 74, -1.4], [-17.2, 52, -1], [-14.6, 43, -0.6], [-12.6, 54, -1], [-13.6, 78, -1.6], [-15.4, 92, -2]], 0.32, false, 90), line); g.add(hang);
  g.traverse((o) => { if (o.isMesh && !o.material.isMeshBasicMaterial) { o.receiveShadow = true; if (!o.material.transparent) o.castShadow = true; } });

  let drawn = '';
  /* s: { on, text, sub, left: [contrast, saline, contrast] (0..1 of a full bottle), turning, dt } */
  function sync(s) {
    stations.forEach((f, i) => { const k = Math.max(0.02, Math.min(1, s.left?.[i] ?? 1)), { y, h } = f.userData; f.scale.y = h * k; f.position.y = y + h * k / 2; });
    if (s.turning) rotor.rotation.z -= (s.dt || 0.016) * (1.2 + 1.3 * s.turning);
    const key = [s.on, s.text, s.sub].join('|'); if (key === drawn) return; drawn = key;
    const c = cv.getContext('2d'); c.fillStyle = s.on ? '#8ed0f5' : '#3b5a6d'; c.fillRect(0, 0, 384, 96); c.fillStyle = s.on ? '#0b2740' : '#1a2c38'; c.textBaseline = 'middle'; c.font = `700 44px ${FONT}`; c.fillText(s.text || 'STANDBY', 16, 34); c.font = `600 30px ${FONT}`; c.fillText(s.sub || '', 16, 74); tex.needsUpdate = true;
  }
  sync({ on: false });
  return { group: g, sync };
}

/* ---------------------------------------------------------------- the ECG monitor */
/* A gating monitor on a roll stand: five feet on casters, a steel post with a basket, and the monitor, tilted
   up a little, its screen (the canvas ctEcg.js draws) in a dark front over a row of keys, the lead socket on
   its side. The cable to the scanner runs from its back along the floor. Its front is +z; the floor is y = 0. */
const SOCKET = [-16.6, 119, 1.5];
export function buildEcg(renderer, screen) {
  const M = mats(renderer), g = new THREE.Group(); g.name = 'ctEcg'; const black = M.std(0x17191c, 0.6), hub = M.std(0xb7bdc2, 0.4, 0.1);
  g.add(mesh(lathe([[0, 9], [6.2, 9], [6.8, 10], [6.4, 14.4], [3.6, 16.4], [0, 16.4]]), hub));
  for (let i = 0; i < 5; i++) {
    const l = new THREE.Group(); l.rotation.y = i / 5 * 2 * Math.PI + 0.2; g.add(l); l.add(mesh(slab([[4, 9.4, 1], [4, 13.6, 2], [24, 10.4, 2], [28.4, 10, 2], [28.4, 7.6, 1.4]], 4.6, 1).rotateY(-Math.PI / 2), hub));
    const c = new THREE.Group(); c.position.set(0, 0, 26); c.rotation.y = 0.6 + i * 0.9; l.add(c); c.add(mesh(cyl(1.1, 1.1, 3, 'y', 18), M.steel, 0, 7.4, 0)); for (const s of [-1, 1]) c.add(mesh(cyl(3.4, 3.4, 1.7, 'x', 30), black, s * 1.5, 3.4, 1.4), mesh(cyl(2.1, 2.1, 0.3, 'x', 24), hub, s * 2.4, 3.4, 1.4));
  }
  g.add(mesh(cyl(1.7, 1.7, 92, 'y', 28), M.steel, 0, 60, 0), mesh(cyl(2.6, 2.6, 5, 'y', 28), black, 0, 64, 0), mesh(cyl(2.5, 2.9, 4, 'y', 28), hub, 0, 104.4, 0));
  // the push handle, and the wire basket with a packet of pads in it
  g.add(mesh(cord([[-13, 97, 7], [-13, 97, -1], [-8, 97, -3.4], [0, 97, -3.4], [8, 97, -3.4], [13, 97, -1], [13, 97, 7]], 1.05, false, 60), M.std(0x596269, 0.5)), mesh(rbox(6, 4, 6, 1), black, 0, 97, -1));
  { const w = 26, d = 17, y0 = 72, h = 10, wire = (p, r = 0.22) => g.add(mesh(cord(p, r, false, 30), M.steel)), z = 9.6; for (const y of [y0, y0 + h / 2, y0 + h]) { wire([[-w / 2, y, z - d / 2], [w / 2, y, z - d / 2]]); wire([[-w / 2, y, z + d / 2], [w / 2, y, z + d / 2]]); for (const s of [-1, 1]) wire([[s * w / 2, y, z - d / 2], [s * w / 2, y, z + d / 2]]); }
    for (let i = 0; i <= 8; i++) { const x = -w / 2 + i * w / 8; wire([[x, y0 + h, z - d / 2], [x, y0, z - d / 2], [x, y0, z + d / 2], [x, y0 + h, z + d / 2]], 0.16); } g.add(mesh(rbox(5, 3, 4, 0.8), black, 0, y0 + h, 0.6));
    const pack = mesh(rbox(15, 11, 1.4, 0.5), M.std(0xe6ecef, 0.5), -3, 78, 9); pack.rotation.set(-0.3, 0.2, 0.06); g.add(pack); const roll = mesh(cyl(3.4, 3.4, 5, 'x', 30), M.white, 7.6, 76, 12); g.add(roll); }
  // the monitor
  const m = new THREE.Group(); m.position.set(0, 119, 1); m.rotation.x = -0.16; g.add(m);
  m.add(mesh(rbox(33, 25, 13, 2.2), M.white), mesh(rbox(31, 23, 1.4, 1), M.std(0x20272c, 0.5), 0, 0, 6.5), mesh(rbox(12, 5, 8, 1), hub, 0, -13.6, -0.6));
  const tex = new THREE.CanvasTexture(screen); tex.colorSpace = THREE.SRGBColorSpace; const scr = decal(tex, 26.4, 14.52, { transparent: false }); scr.position.set(0, 2.7, 7.26); m.add(scr);
  for (let i = 0; i < 5; i++) m.add(mesh(rbox(3.6, 1.7, 0.6, 0.3), M.std(i === 4 ? 0x3f9f62 : 0x6d7880, 0.5), -9 + i * 4.5, -7.2, 7.2));
  const led = mesh(cyl(0.5, 0.5, 0.4, 'z', 16), new THREE.MeshBasicMaterial({ color: 0x33413a }), 13, -7.2, 7.2); m.add(led);
  const word = decal(canvasTex(512, 64, (c, w, h) => { c.fillStyle = '#e6edf0'; c.textBaseline = 'middle'; c.font = `700 46px ${FONT}`; c.fillText('ivorie', 6, h / 2); c.font = `600 34px ${FONT}`; c.textAlign = 'right'; c.fillText('CARDIAC TRIGGER 78', w - 6, h / 2 + 2); }), 25, 3.1); word.position.set(0, -10.1, 7.26); m.add(word);
  m.add(mesh(cord([[-9, 12, -1], [-9, 16.4, -1], [-6, 17.6, -1], [6, 17.6, -1], [9, 16.4, -1], [9, 12, -1]], 0.95, false, 50), M.std(0x596269, 0.5)));
  // the lead socket on its side, and the leads hung on their hook while nobody wears them
  g.add(mesh(cyl(2.1, 2.1, 2.4, 'x', 26), M.std(0x2f8f55, 0.4), ...SOCKET), mesh(cyl(0.5, 0.5, 5, 'x', 14), M.steel, -4, 92, 2));
  const wire = M.std(0x9aa5ac, 0.5), hung = new THREE.Group(); g.add(hung); hung.add(mesh(cord([[SOCKET[0] - 1, SOCKET[1], SOCKET[2]], [-22, 112, 3], [-19, 96, 3], [-7, 91.6, 2.4]], 0.42, false, 50), wire));
  LEAD_HEX.forEach((c, i) => { const x = -6.4 - i * 0.7, y = 62 + i * 3.4, z = 2 + (i - 1.5) * 1.6; hung.add(mesh(cord([[-6.4, 92.4, 2], [x, 84, z], [x - 0.8, y + 6, z], [x, y, z]], 0.24, false, 40), wire), mesh(rbox(1.5, 3, 0.9, 0.4), M.std(c, 0.45), x, y - 1, z)); });
  // the cable to the scanner, in the room's frame
  const back = new THREE.Group(); back.position.set(ECG_AT.x, 0, ECG_AT.z); back.rotation.y = ECG_AT.turn; back.updateMatrix(); const P = (p) => new THREE.Vector3(...p).applyMatrix4(back.matrix).toArray();
  const link = mesh(cord([P([3, 116, -6]), P([5, 104, -11]), P([3.6, 60, -7]), P([4, 8, -8]), P([6, 0.9, -14]), [118, 0.9, 84], [112, 0.9, 52], [103, 0.9, 30], [97, 4, 21], [94, 12, 14], [94, 12, -9]], 0.62, false, 180), black), plug = mesh(cyl(1.3, 1.5, 2.2, 'z', 20), black, 94, 12, 17); link.add(plug);   // (one base stands further forward)
  g.traverse((o) => { if (o.isMesh && !o.material.isMeshBasicMaterial) { o.receiveShadow = true; if (!o.material.transparent) o.castShadow = true; } });
  return { group: g, hung, link, plug, tex, led };
}
/* The pads on the patient and their leads: each pad lies on the skin (a height map of the model that is on the
   couch), its lead runs over the body to the block where the four join, and one cable goes on to the monitor. */
const LEAD_HEX = [0xf4f6f7, 0x1a1d20, 0x2f9f52, 0xd4342c];
export function buildLeads(renderer) {
  const M = mats(renderer), g = new THREE.Group(), on = new THREE.Group(), wire = M.std(0x9aa5ac, 0.5), foam = M.std(0xf0f2f3, 0.7), caps = LEAD_HEX.map((c) => M.std(c, 0.4)), skins = new Map(); g.add(on); let key = '', run = null, runAt = '', yoke = null;
  // the top of the body over each square centimetre, in the patient's own frame (cm)
  function skinOf(body, name) {
    if (skins.has(name)) return skins.get(name); const N = 56, L = 100, h = new Float32Array(N * L).fill(-1e3), v = new THREE.Vector3(), up = body.parent, m = new THREE.Matrix4(); up.updateWorldMatrix(true, true); const inv = up.matrixWorld.clone().invert();
    body.traverse((o) => { if (!o.isMesh) return; let q = o, vis = true; for (; q && q !== up; q = q.parent) vis &&= q === body || q.visible; if (!vis) return; const p = o.geometry.attributes.position; m.multiplyMatrices(inv, o.matrixWorld); for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(m); const x = Math.round(v.x + N / 2), z = Math.round(v.z + L / 2); if (x >= 0 && z >= 0 && x < N && z < L && v.y > h[z * N + x]) h[z * N + x] = v.y; } });
    const at = (x, z) => { let s = 0, w = 0; for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) { const a = Math.round(x + N / 2) + i, c = Math.round(z + L / 2) + j; if (a < 0 || c < 0 || a >= N || c >= L) continue; const q = h[c * N + a]; if (q > -999) { const k = 1 / (0.4 + i * i + j * j); s += k * q; w += k; } } return w ? s / w : null; };
    skins.set(name, at); return at;
  }
  const drop = (grp) => { for (const c of [...grp.children]) { grp.remove(c); c.traverse((o) => o.geometry?.dispose()); } };
  /* s = { pads: [{ i (which lead), x, z } in the patient's frame, cm], yoke: [x, z], body, name, pos (the patient's place), to: the socket, side (the couch's edge and top) } */
  function sync(s) {
    const k = s ? JSON.stringify([s.pads, s.name, s.look]) : ''; if (k !== key) {
      key = k; drop(on); yoke = null; runAt = ''; if (s?.pads.length) {
        const top = skinOf(s.body, s.name + s.look), Y = (x, z, up = 0.35) => (top(x, z) ?? 0) + up, up = new THREE.Vector3(0, 1, 0); yoke = [s.yoke[0], Y(...s.yoke, 0.9), s.yoke[1]];
        on.add(mesh(rbox(3.6, 1.5, 5.4, 0.6), M.std(0x5c666d, 0.5), ...yoke));
        for (const p of s.pads) {
          const y = top(p.x, p.z); if (y == null) continue; const n = new THREE.Vector3((Y(p.x - 1.5, p.z) - Y(p.x + 1.5, p.z)) / 3, 1, (Y(p.x, p.z - 1.5) - Y(p.x, p.z + 1.5)) / 3).normalize(), d = new THREE.Group(); d.position.set(p.x, y + 0.1, p.z); d.quaternion.setFromUnitVectors(up, n); on.add(d);
          d.add(mesh(lathe([[0, 0], [2.3, 0], [2.4, 0.1], [2.2, 0.3], [0, 0.36]]), foam), mesh(cyl(1, 1.1, 0.7, 'y', 24), caps[p.i], 0, 0.6, 0), mesh(cyl(0.45, 0.45, 0.25, 'y', 16), M.steel, 0, 1, 0));
          const e = [yoke[0] + (p.x < 0 ? -1.6 : 0.6), yoke[2] + (p.z < yoke[2] ? -2.6 : 2.6)], L = [[p.x, y + 0.8, p.z]]; for (let i = 1; i < 8; i++) { const f = i / 8, x = p.x + (e[0] - p.x) * f, z = p.z + (e[1] - p.z) * f + Math.sin(f * Math.PI) * (p.i % 2 ? 1.4 : -1.6); L.push([x, Y(x, z, 0.5), z]); } L.push([e[0], yoke[1], e[1]]); on.add(mesh(cord(L, 0.2, false, 70), wire));
        }
        on.traverse((o) => { if (o.isMesh) { o.castShadow = o.receiveShadow = true; } });
      }
    }
    g.visible = !!yoke; if (!yoke) return; on.position.set(...s.pos); const at = s.pos.map((v) => Math.round(v * 2)).join(); if (at === runAt) return; runAt = at;
    if (run) { g.remove(run); run.geometry.dispose(); } const a = [yoke[0] + s.pos[0], yoke[1] + s.pos[1], yoke[2] + s.pos[2]], [ex, ey] = s.side, t = s.to, z = a[2] + 3;
    run = mesh(cord([[a[0] + 1.6, a[1], a[2]], [ex - 7, Math.max(ey + 5, a[1] - 5), z], [ex + 1, ey + 1, z + 1], [ex + 5, ey - 14, z + 2], [(ex + t[0]) / 2 + 4, Math.min(ey, t[1]) - 34, (z + t[2]) / 2], [t[0] - 7, t[1] - 16, t[2] + 1], [t[0] - 4, t[1] - 1, t[2] + 1], t], 0.42, false, 120), wire); run.castShadow = true; g.add(run);
  }
  return { group: g, sync };
}

/* ---------------------------------------------------------------- the room */
export function buildCTRoom(renderer, { frame, ecgScreen } = {}) {
  const M = mats(renderer), g = new THREE.Group(), { x0, x1, z0, z1, top } = ROOM, W = x1 - x0, D = z1 - z0, H = top - FLOOR, xm = (x0 + x1) / 2, zm = (z0 + z1) / 2, ym = (top + FLOOR) / 2; g.name = 'ctRoom';
  let s = 7; const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  // the floor: welded vinyl, a darker border and a paler field under the scanner
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, D).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ roughness: 0.46, metalness: 0.02, envMap: environment(renderer), envMapIntensity: 0.28, map: canvasTex(1536, Math.round(1536 * D / W), (c, w, h) => {
    const k = w / W, X = (x) => (x - x0) * k, Z = (z) => (z - z0) * k; c.fillStyle = '#6c7780'; c.fillRect(0, 0, w, h); c.fillStyle = '#a7afb1'; c.fillRect(X(x0 + 24), Z(z0 + 24), (W - 48) * k, (D - 48) * k);
    c.fillStyle = '#b8bfbf'; c.beginPath(); c.roundRect(X(-176), Z(-130), 352 * k, 470 * k, 60 * k); c.fill(); c.strokeStyle = 'rgba(64,104,124,.7)'; c.lineWidth = 7; c.stroke();
    for (let i = 0; i < 14000; i++) { c.fillStyle = `rgba(${rnd() < 0.5 ? '255,255,255' : '40,52,60'},${0.03 + 0.07 * rnd()})`; c.fillRect(rnd() * w, rnd() * h, 2, 2); }
    c.strokeStyle = 'rgba(58,72,80,.28)'; c.lineWidth = 2; for (const x of [-200, 0, 200]) { c.beginPath(); c.moveTo(X(x), 0); c.lineTo(X(x), h); c.stroke(); }
  }) })); floor.position.set(xm, FLOOR, zm); floor.receiveShadow = true; g.add(floor);
  // the walls: painted panels over a darker dado, a coved skirting, a handrail
  const paint = (w, timber) => new THREE.MeshStandardMaterial({ roughness: 0.78, envMap: environment(renderer), envMapIntensity: 0.3, map: canvasTex(Math.round(w * 2), Math.round(H * 2), (c, cw, ch) => {
    c.fillStyle = '#dcdfdc'; c.fillRect(0, 0, cw, ch); c.fillStyle = '#9fb0b7'; c.fillRect(0, ch - 200, cw, 200); c.fillStyle = 'rgba(70,86,94,.45)'; c.fillRect(0, ch - 202, cw, 3); c.fillStyle = 'rgba(80,92,98,.16)'; for (let x = 0; x < cw; x += 240) c.fillRect(x, 0, 2, ch);
    if (!timber) return; const a = cw * 0.16, b = cw * 0.84, n = 26, bw = (b - a) / n;                 // the feature wall: battens of pale oak
    for (let i = 0; i < n; i++) { const t = rnd(); c.fillStyle = `rgb(${186 + 16 * t | 0},${150 + 14 * t | 0},${110 + 12 * t | 0})`; c.fillRect(a + i * bw, 0, bw, ch); c.strokeStyle = `rgba(110,78,48,${0.1 + 0.08 * rnd()})`; c.lineWidth = 1.4; for (let q = 0; q < 6; q++) { const x = a + (i + rnd()) * bw; c.beginPath(); c.moveTo(x, 0); c.bezierCurveTo(x + 5 * (rnd() - 0.5), ch * 0.3, x + 5 * (rnd() - 0.5), ch * 0.7, x, ch); c.stroke(); } c.fillStyle = 'rgba(70,46,26,.5)'; c.fillRect(a + i * bw, 0, 2.4, ch); }
  }) });
  const walls = [], wall = (w, x, z, ry, timber = false, rail = true) => {
    const q = new THREE.Group(); q.position.set(x, 0, z); q.rotation.y = ry; const m = new THREE.Mesh(new THREE.PlaneGeometry(w, H), paint(w, timber)); m.position.y = ym; m.receiveShadow = true; const at = new THREE.Group(); q.add(m, at); g.add(q);
    at.add(mesh(rbox(w, 11, 2, 0.8), M.std(0x5e6a72, 0.6), 0, FLOOR + 5.5, 0.6)); if (rail) at.add(mesh(rbox(w - 4, 13, 2.2, 1), M.std(0xc4b8a4, 0.55), 0, FLOOR + 88, 1));
    walls.push({ at, p: [x, z], n: [Math.sin(ry), Math.cos(ry)] }); return at;
  };
  const back = wall(W, xm, z0, 0, true, false), left = wall(D, x0, zm, Math.PI / 2, false, false), right = wall(D, x1, zm, -Math.PI / 2), front = wall(W, xm, z1, Math.PI, false, false);
  // (a place along the left wall by its z: that wall's own x runs toward -z)
  const onLeft = (z) => zm - z, lamps = [];
  const lamp = (at, x, y, z = 3) => {
    at.add(mesh(rbox(52, 15, 7, 1.6), M.dark, x, y, z)); const draw = (on) => (c, w, h) => { c.fillStyle = on ? '#d3241c' : '#371614'; c.fillRect(0, 0, w, h); c.fillStyle = on ? '#fff' : '#7d4e4a'; c.font = `800 ${h * 0.66}px ${FONT}`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('X-RAY ON', w / 2, h * 0.55); };
    lamps.push([false, true].map((on) => { const p = panel(draw(on), 48, 11.4); p.position.set(x, y, z + 3.62); p.visible = !on; at.add(p); return p; }));
  };
  // the control room behind its lead glass: a dim room, the desk, its lit screens
  { const x = onLeft(66), w = 214, h = 104, y = FLOOR + 152; left.add(mesh(rbox(w + 15, h + 15, 6, 1.6), M.frame, x, y, 1.4), mesh(rbox(w + 24, 4, 13, 1.4), M.white, x, y - h / 2 - 8, 6));
    const view = panel((c, cw, ch) => {
      const l = c.createLinearGradient(0, 0, 0, ch); l.addColorStop(0, '#48565f'); l.addColorStop(0.62, '#36434b'); l.addColorStop(1, '#222b31'); c.fillStyle = l; c.fillRect(0, 0, cw, ch);
      c.fillStyle = '#7d8b92'; c.fillRect(0, ch * 0.05, cw, ch * 0.03); c.fillStyle = 'rgba(255,246,222,.75)'; for (const q of [0.2, 0.62]) c.fillRect(cw * q, ch * 0.09, cw * 0.16, ch * 0.03);
      c.fillStyle = '#2b353b'; c.fillRect(cw * 0.7, ch * 0.3, cw * 0.2, ch * 0.6); c.fillStyle = '#566771'; c.fillRect(cw * 0.715, ch * 0.33, cw * 0.17, ch * 0.5);
      c.fillStyle = '#5a676e'; c.fillRect(0, ch * 0.82, cw, ch * 0.18); c.fillStyle = '#6d7b82'; c.fillRect(0, ch * 0.8, cw, ch * 0.03);
      // two screens on the desk, turned to the operator: from the room, their backs, and their light on what is behind them
      const mon = (x0, glow) => {
        const mw = cw * 0.15, mh = mw * 0.66, y0 = ch * 0.8 - mh - ch * 0.055, X = x0 + mw / 2, Y = y0 + mh / 2;
        const g = c.createRadialGradient(X, Y, mw * 0.3, X, Y, mw * 0.95); g.addColorStop(0, glow); g.addColorStop(1, 'rgba(150,180,215,0)'); c.fillStyle = g; c.fillRect(x0 - mw, y0 - mh, mw * 3, ch * 0.8 - y0 + mh);
        c.fillStyle = '#0f1417'; c.beginPath(); c.roundRect(X - mw * 0.2, ch * 0.8 - ch * 0.014, mw * 0.4, ch * 0.02, 5); c.fill();        // foot
        const b = c.createLinearGradient(0, y0, 0, y0 + mh); b.addColorStop(0, '#2b3338'); b.addColorStop(1, '#161b1f'); c.fillStyle = b; c.beginPath(); c.roundRect(x0, y0, mw, mh, 9); c.fill(); c.strokeStyle = '#3d484e'; c.lineWidth = 2; c.stroke();
        c.fillStyle = '#20272b'; c.beginPath(); c.roundRect(x0 + mw * 0.2, y0 + mh * 0.2, mw * 0.6, mh * 0.6, 10); c.fill();                // the thicker middle
        c.fillStyle = '#0e1215'; for (let i = 0; i < 9; i++) c.fillRect(x0 + mw * (0.31 + i * 0.043), y0 + mh * 0.27, mw * 0.018, mh * 0.1);      // vents
        c.fillStyle = '#181e22'; c.fillRect(X - mw * 0.06, y0 + mh * 0.45, mw * 0.12, ch * 0.8 - y0 - mh * 0.45); c.fillStyle = '#2f383d'; c.beginPath(); c.arc(X, y0 + mh * 0.52, mw * 0.075, 0, 7); c.fill();
        c.strokeStyle = '#0b0e10'; c.lineWidth = 4; c.beginPath(); c.moveTo(X + mw * 0.16, y0 + mh * 0.78); c.quadraticCurveTo(X + mw * 0.2, y0 + mh * 1.1, X + mw * 0.05, ch * 0.79); c.stroke();      // its cable
      };
      mon(cw * 0.14, 'rgba(176,196,232,.5)'); mon(cw * 0.33, 'rgba(150,170,180,.32)');
      const gl = c.createLinearGradient(0, 0, cw, ch); gl.addColorStop(0.1, 'rgba(210,232,240,.16)'); gl.addColorStop(0.32, 'rgba(210,232,240,.03)'); gl.addColorStop(0.6, 'rgba(210,232,240,.12)'); gl.addColorStop(0.72, 'rgba(210,232,240,0)'); c.fillStyle = gl; c.fillRect(0, 0, cw, ch);
    }, w, h, 1400); view.position.set(x, y, 4.6); left.add(view); lamp(left, x, y + h / 2 + 24); }
  const door = (at, x, w, leaves) => {
    const h = 206; at.add(mesh(rbox(w + 18, h + 9, 5, 1.2), M.frame, x, FLOOR + (h + 9) / 2, 1.6));
    for (let i = 0; i < leaves; i++) { const lw = w / leaves, X = x - w / 2 + lw * (i + 0.5), hinge = leaves === 1 ? 1 : i ? -1 : 1; at.add(mesh(rbox(lw - 0.8, h, 4.4, 0.7), M.gloss(0xb99c78, { roughness: 0.5 }), X, FLOOR + h / 2, 2.6), mesh(rbox(lw - 14, 24, 0.8, 0.4), M.steel, X, FLOOR + 14, 5), mesh(rbox(2, 28, 4, 0.9), M.steel, X + hinge * (lw / 2 - 11), FLOOR + 102, 7.2)); }
  };
  door(left, onLeft(292), 100, 1); lamp(left, onLeft(292), FLOOR + 230); door(front, -96, 168, 2); lamp(front, -96, FLOOR + 230);
  // the radiation signs by the doors, the emergency stop, sockets
  const sign = (at, x, y) => { const p = panel((c, w, h) => { c.fillStyle = '#f4d23c'; c.fillRect(0, 0, w, h); c.fillStyle = '#1d1d1d'; c.save(); c.translate(w / 2, h * 0.4); c.beginPath(); c.arc(0, 0, w * 0.06, 0, 7); c.fill(); for (let i = 0; i < 3; i++) { c.beginPath(); c.moveTo(0, 0); c.arc(0, 0, w * 0.33, (-120 + i * 120) * Math.PI / 180, (-60 + i * 120) * Math.PI / 180); c.closePath(); c.fill(); } c.fillStyle = '#f4d23c'; c.beginPath(); c.arc(0, 0, w * 0.095, 0, 7); c.fill(); c.fillStyle = '#1d1d1d'; c.beginPath(); c.arc(0, 0, w * 0.06, 0, 7); c.fill(); c.restore(); c.font = `800 ${w * 0.13}px ${FONT}`; c.textAlign = 'center'; c.fillText('CAUTION', w / 2, h * 0.8); c.font = `700 ${w * 0.085}px ${FONT}`; c.fillText('RADIATION AREA', w / 2, h * 0.91); }, 24, 29, 384); p.position.set(x, y, 1.4); at.add(mesh(rbox(26, 31, 1, 0.4), M.white, x, y, 0.7), p); };
  sign(left, onLeft(212), FLOOR + 156); sign(front, 28, FLOOR + 156);
  left.add(mesh(rbox(9, 9, 3, 1), M.std(0xf2c230, 0.5), onLeft(212), FLOOR + 118, 1.6), mesh(cyl(2.9, 2.9, 3, 'z', 28), M.std(0xc42a26, 0.4), onLeft(212), FLOOR + 118, 4.4));
  for (const [at, x] of [[back, -190], [back, 208], [right, 140], [right, -170]]) at.add(mesh(rbox(24, 9, 1.8, 0.8), M.white, x, FLOOR + 42, 0.9), mesh(rbox(6.4, 5.4, 0.6, 0.6), M.grey, x - 5.6, FLOOR + 42, 1.7), mesh(rbox(6.4, 5.4, 0.6, 0.6), M.grey, x + 5.6, FLOOR + 42, 1.7));

  // the ceiling: tiles, light panels, air grilles, and a lit sky over the couch
  const over = new THREE.Group(); g.add(over);
  { const c = new THREE.Mesh(new THREE.PlaneGeometry(W, D).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ roughness: 0.95, envMap: environment(renderer), envMapIntensity: 0.3, map: canvasTex(1260, Math.round(1260 * D / W), (q, w, h) => { q.fillStyle = '#eceeed'; q.fillRect(0, 0, w, h); q.strokeStyle = 'rgba(120,130,134,.55)'; q.lineWidth = 2; for (let x = 0; x < w; x += 120) { q.beginPath(); q.moveTo(x, 0); q.lineTo(x, h); q.stroke(); } for (let y = 0; y < h; y += 120) { q.beginPath(); q.moveTo(0, y); q.lineTo(w, y); q.stroke(); } for (let i = 0; i < 9000; i++) { q.fillStyle = 'rgba(120,128,130,.2)'; q.fillRect(rnd() * w, rnd() * h, 2, 2); } }) })); c.position.set(xm, top, zm); over.add(c); }
  const lit = (x, z, w, d, map) => { const l = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial(map ? { map } : { color: 0xf8fbff })); l.position.set(x, top - 1.4, z); over.add(mesh(rbox(w + 5, 2.4, d + 5, 0.8), M.frame, x, top - 0.6, z), l); };
  for (const x of [-196, 210]) for (const z of [-130, 60, 250]) lit(x, z, 58, 118);
  lit(6, 176, 176, 236, canvasTex(704, 944, (q, w, h) => {
    const l = q.createLinearGradient(0, 0, 0, h); l.addColorStop(0, '#4f9ad6'); l.addColorStop(1, '#a9d3ee'); q.fillStyle = l; q.fillRect(0, 0, w, h); for (let k = 0; k < 9; k++) { const cx = rnd() * w, cy = rnd() * h, r = 40 + rnd() * 70; for (let i = 0; i < 26; i++) { const a = rnd() * 7, d = rnd() * r * 1.6, rr = r * (0.3 + 0.5 * rnd()), X = cx + Math.cos(a) * d * 1.4, Y = cy + Math.sin(a) * d * 0.5, f = q.createRadialGradient(X, Y, 0, X, Y, rr); f.addColorStop(0, 'rgba(255,255,255,.34)'); f.addColorStop(1, 'rgba(255,255,255,0)'); q.fillStyle = f; q.fillRect(X - rr, Y - rr, 2 * rr, 2 * rr); } }
    q.strokeStyle = '#8b959c'; q.lineWidth = 7; for (const x of [w / 3, 2 * w / 3]) { q.beginPath(); q.moveTo(x, 0); q.lineTo(x, h); q.stroke(); } for (const y of [h / 4, h / 2, 3 * h / 4]) { q.beginPath(); q.moveTo(0, y); q.lineTo(w, y); q.stroke(); }
  }));
  for (const [x, z] of [[-90, -160], [110, -160], [6, 356]]) { over.add(mesh(rbox(58, 1.6, 58, 0.6), M.white, x, top - 0.8, z)); for (let i = 0; i < 7; i++) over.add(mesh(rbox(50, 0.6, 2.4, 0.2), M.grey, x, top - 1.8, z - 21 + i * 7)); }

  const injector = buildInjector(renderer); injector.group.position.set(INJECTOR_AT.x, FLOOR, INJECTOR_AT.z); injector.group.rotation.y = INJECTOR_AT.turn; g.add(injector.group);
  const ecg = buildEcg(renderer, ecgScreen), leads = buildLeads(renderer); ecg.group.position.set(ECG_AT.x, FLOOR, ECG_AT.z); ecg.group.rotation.y = ECG_AT.turn; ecg.link.position.y = FLOOR; g.add(ecg.group, ecg.link);   // (the leads go with the patient: ct.js puts them in the scene)
  ecg.group.updateMatrixWorld(true); ecg.socket = new THREE.Vector3(SOCKET[0] - 1, SOCKET[1], SOCKET[2]).applyMatrix4(ecg.group.matrixWorld).toArray(); ecg.leads = leads;

  // light: soft from the ceiling, one from over the couch that casts
  const hemi = new THREE.HemisphereLight(0xf8fbff, 0x868d90, 0.8), sun = new THREE.DirectionalLight(0xfffdf8, 1.05); sun.position.set(150, 360, 260); sun.target.position.set(0, -40, 60); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -310, right: 310, top: 310, bottom: -310, near: 20, far: 900 }); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 1.2; sun.shadow.radius = 5; g.add(hemi, sun, sun.target);
  over.traverse((o) => { o.castShadow = false; }); for (const w of walls) w.at.traverse((o) => { if (o.isMesh && !o.material.isMeshBasicMaterial) o.receiveShadow = true; });

  // what hangs on a wall the camera is behind goes with it (and the ceiling, seen from above)
  floor.onBeforeRender = (r, sc, cam) => { const c = cam.matrixWorld.elements; for (const w of walls) w.at.visible = (c[12] - w.p[0]) * w.n[0] + (c[14] - w.p[1]) * w.n[1] > 0; over.visible = c[13] < top - 8; frame?.(injector); };
  return { group: g, injector, ecg, xray: (on) => { for (const [off, l] of lamps) { off.visible = !on; l.visible = !!on; } } };
}
/* The scanner's covers were drawn to carry their own light in a dark bay: in the room they take the
   room's, with something to reflect. */
export function dress(renderer, ...groups) {
  const env = environment(renderer);
  for (const g of groups) g.traverse((o) => { const m = o.material; if (!m || !m.isMeshStandardMaterial || m.userData.dressed) return; m.userData.dressed = true; m.envMap = env; m.envMapIntensity = m.metalness > 0.4 ? 0.95 : 0.45; if (!m.emissiveMap && m.emissiveIntensity === 1 && m.emissive.getHex()) m.emissiveIntensity = 0.1; if (m.emissiveMap) m.color.setHex(0x0c0c0c); else m.color.multiplyScalar(0.94); m.needsUpdate = true; });
}
