/* ============================================================================
   FLUOROSCOPY ROOM: the mobile C-arm and its workstation
   ============================================================================
   Two versions of one machine, after the General Electrons OEK family, switched by setReceptor (the
   machine) and tower.setFlat (its workstation):
     the image intensifier   the 9800: the flared drum under its cap, the coned tube housing with its
                             spacer, a membrane control panel, two screens side by side in one case
     the flat panel          the Elite: a slim square panel under the C's own end, a low tube, a
                             touch tablet, one wide display on a slim stand

   Every moving part is its own group with its pivot at its local origin, so fluoro.js poses
   the machine joint by joint, exactly as the beam is computed (fluoro.js beamFrame):
     base     the cart and its base, still. Origin: the column's axis on the floor.
     column   the inner column and the control head: rises with lift. Origin as the base's.
     boom     the cross-arm and the L-arm on its end: yaws with wig-wag about the column, slides out
              with extend, rises with lift. Origin on the column's axis at the isocentre's height;
              the isocentre is at (LARM, 0, 0) along it.
     holder   the pivot and the shoe that grips the C: turned by flip-flop and by tilt about the
              line from the L-arm to the isocentre (x). Origin: the isocentre.
     c        the C, the receptor and the tube: inside the holder, turned by the orbital angle about
              the holder's z (the C slides through it). Origin: the isocentre.
     cable    the hoses from the C and the L-arm, re-hung by flex(parts) once the rest is posed.
   Units: cm. Local frames: +x from the column toward the patient, +y up, the beam up the C's
   +y (the focal spot at -SRC_ISO, the receptor's face at SID - SRC_ISO), the C in its x-y
   plane, open toward +x.

   WHAT THE SHOE SWEEPS. The C slides 95 degrees either way, so the shoe passes over all of it, the
   receptor's end and the tube's as well: nothing on the C may stand further out than r = 72.6 where
   the shoe is (|z| < 9.2). The cap and the tube's housing are cheeks either side of that track. */
import * as THREE from 'three';
import { environment } from './studio.js';
import { rbox, limb, cord } from './anim/kit/form.js';
import { mesh, cyl, canvasTex, decal, ringSeg, slab, loft, lathe, round } from './solids.js';

// The machine's own dimensions (cm). RC: the C's centreline radius about the isocentre; LARM:
// the column's axis to the beam's (the wig-wag radius); ARC: the C's span, degrees either side of
// its back (the holder's side, 180 in the C's frame); SHOE: the holder's grip on it. The C
// stays in the holder while |orbital| <= ARC - SHOE (fluoro's slider stops short of that).
export const CARM = { RC: 72, LARM: 125, ARC: 110, SHOE: 14, HUB: 92 };
const D2R = Math.PI / 180;

function mats(renderer) {
  const env = environment(renderer), e = env ? { envMap: env, envMapIntensity: 0.5 } : {};
  const std = (color, roughness = 0.5, metalness = 0.05, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness, metalness, ...e, ...extra });
  const gloss = (color, extra = {}) => new THREE.MeshPhysicalMaterial({ color, roughness: 0.38, metalness: 0, clearcoat: 0.5, clearcoatRoughness: 0.28, ...e, ...extra });
  return {
    // (self-lit a little: the fluoroscopy room is dim, and the shells should still read white)
    shell: gloss(0xeceae4, { emissive: 0x3c3b38 }), shell2: gloss(0xdedcd6, { emissive: 0x343330 }),
    lav: gloss(0xa5a2c8, { emissive: 0x262440 }), lavDark: gloss(0x8683ad, { emissive: 0x1e1c34 }),
    grey: std(0x9aa0a8, 0.5, 0.15), dark: std(0x33383e, 0.55, 0.2), black: std(0x101316, 0.3, 0.2), rubber: std(0x1d2024, 0.85, 0),
    steel: std(0xb9bfc4, 0.3, 0.8), hose: std(0xd3d1cb, 0.7, 0, { emissive: 0x24241f }), disc: gloss(0xe6e4de, { emissive: 0x2c2b28 }), green: std(0x2fae6b, 0.5, 0, { emissive: 0x0d4a2a }),
    clear: new THREE.MeshPhysicalMaterial({ color: 0xdfe9ee, transparent: true, opacity: 0.26, roughness: 0.06, metalness: 0, clearcoat: 1, side: THREE.DoubleSide, depthWrite: false, ...e }), std, gloss,
  };
}
const text = (s, w, h, px, fg = '#74729a', style = 'italic 700') => canvasTex(w, h, (g) => {
  g.fillStyle = fg; g.font = `${style} ${px}px "Barlow Condensed", Arial, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(s, w / 2, h / 2 + 2);
});
// the round emblem on the cart's flank (a swirl in a ring, no lettering)
const emblem = () => canvasTex(256, 256, (g) => {
  g.fillStyle = '#b3b1cf'; g.beginPath(); g.arc(128, 128, 118, 0, 7); g.fill();
  g.strokeStyle = '#eceef0'; g.lineWidth = 7; g.beginPath(); g.arc(128, 128, 98, 0, 7); g.stroke(); g.lineWidth = 10; g.lineCap = 'round';
  for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2; g.beginPath(); g.arc(128 + 46 * Math.cos(a), 128 + 46 * Math.sin(a), 30, a + 0.63, a + 4.08); g.stroke(); }
});

// a hand rail: the ends turned in to what they are fixed to
const rail = (M, pts, r = 1.35, seg = 48) => new THREE.Mesh(cord(pts, r, false, seg), M.lav);
const polar = (r, deg, z = 0) => [r * Math.cos(deg * D2R), r * Math.sin(deg * D2R), z];
function wheel(M, r, w, x, z, y = r) {
  const g = new THREE.Group();
  g.add(mesh(lathe([[0, -w / 2], [r - 1, -w / 2], [r, -w / 2 + 1], [r, w / 2 - 1], [r - 1, w / 2], [0, w / 2]]).rotateX(Math.PI / 2), M.rubber), mesh(cyl(r * 0.74, r * 0.74, w + 0.5, 'z', 32), M.disc), mesh(cyl(r * 0.2, r * 0.2, w + 1, 'z', 20), M.grey));
  g.position.set(x, y, z); return g;
}
const only = (o, k) => { o.userData.rec = k; return o; };      // shown with one receptor only: 'ii' | 'fp'
const swap = (list, flat) => { for (const o of list) o.visible = o.userData.rec === (flat ? 'fp' : 'ii'); };
const shaded = (g) => g.traverse((o) => { if (o.isMesh && !o.material.transparent && !o.material.isMeshBasicMaterial) { o.castShadow = true; o.receiveShadow = true; } });

/* ---------------------------------------------------------------- the C-arm */
export function buildCarm(SID, SRC_ISO, { renderer = null } = {}) {
  const M = mats(renderer), { RC, LARM, ARC, SHOE, HUB } = CARM, DET = SID - SRC_ISO, ty = -SRC_ISO;    // DET: the isocentre to the receptor's face
  const parts = { base: new THREE.Group(), column: new THREE.Group(), boom: new THREE.Group(), holder: new THREE.Group(), c: new THREE.Group(), cable: new THREE.Group() };
  const rec = [];                                              // what belongs to one receptor's version
  const add = (g, k, name, ...o) => { const q = only(new THREE.Group(), k); q.name = name; if (o.length) q.add(...o); rec.push(q); g.add(q); return q; };

  /* ---- the C: its arc, its rails and its scale ---- */
  const C = parts.c, a0 = (180 - ARC) * D2R, a1 = (180 + ARC) * D2R;
  const arc = ringSeg(RC - 4.5, RC + 4.5, 7, a0, a1, 1.8, 110, M.shell); arc.name = 'arc'; C.add(arc);
  const marks = canvasTex(2048, 2048, (g, w) => {
    const k = w / (2 * (RC + 5)), at = (r, d) => [w / 2 + k * r * Math.cos(d * D2R), w / 2 - k * r * Math.sin(d * D2R)];
    g.strokeStyle = '#4c5058'; g.fillStyle = '#4c5058'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `600 ${2.7 * k}px "Barlow Condensed", Arial`;
    for (let d = -90; d <= 90; d += 5) {
      const big = d % 15 === 0; g.lineWidth = (big ? 0.34 : 0.2) * k; g.beginPath(); g.moveTo(...at(RC + 1.4, 180 + d)); g.lineTo(...at(RC + (big ? -0.6 : 0.3), 180 + d)); g.stroke();
      if (big) { const [x, y] = at(RC - 2.4, 180 + d); g.save(); g.translate(x, y); g.rotate(-d * D2R); g.fillText(String(Math.abs(d)), 0, 0); g.restore(); }
    }
  });
  for (const s of [-1, 1]) {
    C.add(Object.assign(ringSeg(RC + 2.2, RC + 3.5, 0.16, a0 + 0.02, a1 - 0.02, 0.1, 110, M.steel), { name: 'arc' })); C.children.at(-1).position.z = s * 7.1;
    const face = new THREE.Mesh(new THREE.PlaneGeometry(2 * (RC + 5), 2 * (RC + 5)), new THREE.MeshBasicMaterial({ map: marks, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
    face.position.z = s * 7.03; if (s < 0) { face.rotation.y = Math.PI; face.scale.x = -1; face.material.side = THREE.BackSide; } face.name = 'arc'; C.add(face);
  }
  // the hand rails inside its curve
  for (const [a, b] of [[122, 148], [212, 238]]) {
    const p = [polar(RC - 4.8, a)]; for (let k = 0; k <= 6; k++) p.push(polar(RC - 8.6, a + 2 + (b - a - 4) * k / 6)); p.push(polar(RC - 4.8, b)); C.add(Object.assign(rail(M, p, 1.25), { name: 'rail' }));
  }
  // the socket its hose goes into
  const SOCK = { a: 165, r: 69.6 }, sock = mesh(lathe([[0, 0], [2.9, 0], [2.9, 2.2], [2.3, 3], [2.3, 6], [0, 6]]).rotateX(-Math.PI / 2), M.lavDark, ...polar(SOCK.r, SOCK.a, -7)); C.add(sock);

  /* ---- the receptor: the image intensifier under its cap... ---- */
  const ii = add(C, 'ii', 'ii');
  ii.add(mesh(cyl(15.4, 15.4, 0.4, 'y', 64), M.dark, 0, DET + 0.2, 0));                                 // the input face
  ii.add(mesh(lathe([[15.5, 0], [17.7, 0], [17.7, 1.9], [15.5, 1.9]], 'y', 72), M.steel, 0, DET, 0));  // its metal ring
  ii.add(mesh(lathe([[15, 1.7], [17.1, 1.7], [17.5, 2.1], [17.5, 11.6], [17.3, 12.6], [16.6, 13.6], [14.9, 15.4], [14.4, 16.6], [14.4, 23]], 'y', 72), M.shell, 0, DET, 0));
  { // the lavender rail round its neck, open toward the C
    const p = [[-15, 18.6, 8]]; for (let k = 0; k <= 10; k++) { const t = (150 - 30 * k) * D2R; p.push([18.6 * Math.cos(t), 18.6, 18.6 * Math.sin(t)]); } p.push([-15, 18.6, -8]);
    const r = new THREE.Mesh(cord(p.map((q) => [q[0], 0, q[2]]), 1.7, false, 80), M.lav); r.scale.y = 0.8; r.position.y = DET + 18.6; ii.add(r);
  }
  const cap = new THREE.Group(); cap.name = 'cap'; ii.add(cap);
  cap.add(mesh(rbox(39, 9.6, 35, 2.6, 5), M.shell, 0, DET + 25.6, 0));
  for (const s of [-1, 1]) {
    cap.add(mesh(slab([[-19.5, 22, 2.6], [19.5, 22, 2.6], [19.5, 31.4, 2], [13, 36.6, 2.4], [-14.5, 36.6, 3], [-19.5, 32.4, 3]], 8, 1.6), M.shell, 0, DET, s * 13.5));
    const b = decal(text('OEK', 256, 96, 70), 10, 3.75); b.position.set(4, DET + 30.5, s * 17.53); if (s < 0) b.rotation.y = Math.PI; cap.add(b);
  }
  cap.add(Object.assign(mesh(rbox(39.5, 0.9, 35.5, 0.4), M.lavDark, 0, DET + 22.4, 0), { name: 'trim' }));
  /* ---- ...or a flat panel (setReceptor): slim and square, under a hood that follows the C ---- */
  const fpd = add(C, 'fp', 'fpd');
  fpd.add(mesh(new THREE.BoxGeometry(30, 0.3, 30), M.dark, 0, DET + 0.15, 0), mesh(rbox(33.6, 3.2, 33.6, 1.1, 5), M.black, 0, DET + 1.9, 0), mesh(rbox(34.6, 3, 34.6, 1.4, 5), M.shell, 0, DET + 4.8, 0));
  fpd.add(mesh(rbox(25, 4, 25, 1.4), M.shell2, 0, DET + 7.4, 0), mesh(rbox(39, 2.2, 37, 1.1, 5), M.lav, 0, DET + 9.8, 0), mesh(rbox(30, 3, 29, 1.4), M.shell, 0, DET + 12, 0));
  fpd.add(mesh(loft([[DET + 12, 0, 13, 11], [DET + 15, 0, 13, 11], [DET + 18, -0.5, 13.5, 11.6], [DET + 24, -1, 17, 13], [DET + 26.5, -1, 17, 13]], 4.5), M.shell));
  for (const s of [-1, 1]) { const h = ringSeg(RC - 9.5, RC + 3.6, 2.1, 71 * D2R, 116 * D2R, 1.6, 40, M.shell); h.position.z = s * 11.6; fpd.add(h); const b = decal(text('OEK', 256, 96, 70), 8, 3); b.position.set(6, DET + 30, s * 13.75); if (s < 0) b.rotation.y = Math.PI; fpd.add(b); }
  fpd.add(ringSeg(RC - 9.5, RC - 1, 11.6, 73 * D2R, 114 * D2R, 1.2, 40, M.shell));
  for (const s of [-1, 1]) fpd.add(mesh(rbox(0.6, 1.2, 5, 0.25), M.green, s * 17.2, DET + 4.8, 0));       // the laser's windows

  /* ---- the tube and collimator housing under the patient ---- */
  const tube = new THREE.Group(); tube.name = 'tube'; C.add(tube);
  const cheeks = (g, pts, zMid, w) => { for (const s of [-1, 1]) g.add(mesh(slab(pts, w, 1.6), M.shell, 0, ty, s * zMid)); };
  const t2 = add(tube, 'ii', 'tubeII');
  t2.add(mesh(loft([[ty - 1, 7, 29, 18.4], [ty + 1.4, 7, 29, 18.4], [ty + 3.4, 6.2, 27, 17.4], [ty + 11, 0.6, 12.4, 12.2], [ty + 13.4, 0, 10.2, 10.6], [ty + 14.4, 0, 9.2, 9.6]], 5), M.shell));       // the cone over the beam
  t2.add(mesh(cyl(7.3, 7.3, 1.2), M.grey, 0, ty + 14.8, 0), mesh(cyl(6.2, 6.2, 0.2), M.dark, 0, ty + 15.45, 0));
  t2.add(mesh(new THREE.CylinderGeometry(6.8, 6.8, 11, 44, 1, true), M.clear, 0, ty + 20.6, 0), mesh(new THREE.TorusGeometry(6.8, 0.18, 8, 44).rotateX(Math.PI / 2), M.clear, 0, ty + 26, 0));                // the clear spacer that keeps the skin off the tube
  t2.add(mesh(rbox(62, 3.4, 40, 1.6, 5), M.lav, 8, ty - 2.4, 0));                                                                                                                                        // the bumper
  cheeks(t2, [[-20, -3.6, 1], [35, -3.6, 1], [35, -10.4, 4], [28, -15.6, 4], [-14, -15.6, 4], [-20, -11, 4]], 13.6, 8.2);
  t2.add(mesh(rbox(52, 5.6, 21, 1), M.shell, 7.5, ty - 5.4, 0));
  for (const s of [-1, 1]) { for (let k = 0; k < 6; k++) t2.add(mesh(rbox(0.7, 6.2, 0.6, 0.2), M.dark, 22 + k * 1.7, ty - 9.4, s * 17.66)); const l = decal(text('⌀ 0.3 / 0.6', 320, 64, 38, '#6a6e76', '500'), 12, 2.4); l.position.set(2, ty - 9, s * 17.73); if (s < 0) l.rotation.y = Math.PI; t2.add(l); }
  const tf = add(tube, 'fp', 'tubeFP');
  tf.add(mesh(loft([[ty - 1, 5, 28, 18], [ty + 0.6, 5, 28, 18], [ty + 2.4, 4.4, 26, 16.8], [ty + 7, 1.6, 17, 13.6], [ty + 10, 0.4, 12, 11.4], [ty + 11.6, 0, 10, 10]], 4), M.shell));
  tf.add(mesh(cyl(7.3, 7.3, 1), M.grey, 0, ty + 11.9, 0), mesh(cyl(6.2, 6.2, 0.2), M.dark, 0, ty + 12.45, 0), mesh(rbox(60, 2.2, 38.5, 1.05, 5), M.lav, 6, ty - 1.8, 0));
  cheeks(tf, [[-21, -2.6, 1], [33, -2.6, 1], [33, -8, 7], [24, -15.2, 9], [-12, -15.2, 9], [-21, -9, 7]], 13.4, 8);
  tf.add(mesh(rbox(50, 5.4, 21, 1), M.shell, 6, ty - 4.6, 0), mesh(rbox(5, 0.8, 0.6, 0.3), M.green, 24, ty + 1.6, 15.6));

  /* ---- the holder: the shoe the C slides in and the pivot it turns on ---- */
  const H = parts.holder, back = Math.PI, half = SHOE * D2R;
  H.add(ringSeg(RC + 5.1, RC + 12.5, 9, back - half, back + half, 2, 24, M.shell2));
  for (const s of [-1, 1]) { const lip = ringSeg(RC + 1.4, RC + 7, 0.75, back - half * 0.98, back + half * 0.98, 0.5, 24, M.shell2); lip.position.z = s * 8.25; H.add(lip); }
  for (const s of [-1, 1]) H.add(ringSeg(RC + 5, RC + 12.8, 9.3, back + s * half - 0.022, back + s * half + 0.022, 0.8, 6, M.lavDark));                                 // the wipers at its ends
  H.add(mesh(lathe([[0, 0], [10.6, 0], [11.4, 0.8], [12.2, HUB - RC - 13.4], [11.8, HUB - RC - 11.6], [0, HUB - RC - 11.6]].map(([r, y]) => [r, y]), 'x').rotateY(Math.PI), M.shell, -(RC + 12), 0, 0));
  const knob = (g, col, r, axis, x, y, z) => { const k = new THREE.Group(); k.add(mesh(cyl(r, r, 1.8, axis, 28), M.shell2), mesh(cyl(r * 0.72, r * 0.72, 2.3, axis, 28), M.std(col, 0.5, 0, { emissive: new THREE.Color(col).multiplyScalar(0.2) }))); k.position.set(x, y, z); g.add(k); };
  for (const s of [-1, 1]) { knob(H, 0xd6a628, 2.5, 'z', ...polar(RC + 9, 180 - 7), 0); H.children.at(-1).position.z = s * 9.7; }                                          // the orbital brake

  /* ---- the cross-arm, and the L-arm that hangs from its end ---- */
  const B = parts.boom, armEnd = LARM - HUB, Y = 30;                                                                                                                         // Y: the cross-arm over the isocentre's height
  B.add(mesh(rbox(80, 6.4, 8, 1.2), M.grey, -24, Y, 0), mesh(rbox(5, 7.4, 9.2, 1.6), M.lav, -65, Y, 0));
  for (const s of [-1, 1]) {
    B.add(mesh(rbox(30, 1.5, 0.5, 0.2), M.dark, -46, Y + 1.2, s * 4.0));
    const sc = decal(canvasTex(512, 48, (g, w, h) => { g.fillStyle = '#23272c'; g.font = '600 24px Arial'; g.textAlign = 'center'; for (let i = 0; i <= 20; i++) { const x = 12 + i * (w - 24) / 20; g.fillRect(x - 1.5, 0, 3, i % 5 ? 10 : 18); if (i % 5 === 0) g.fillText(String(i), x, 42); } }), 28, 2.6); sc.position.set(-46, Y - 1.4, s * 4.03); if (s < 0) sc.rotation.y = Math.PI; B.add(sc);
  }
  B.add(mesh(limb([[20.5, Y + 9, 0], [20.4, Y + 2, 0], [20.6, Y - 9, 0], [21.6, 12, 0], [22.4, 2, 0], [22.8, -11, 0]], round([8.4, 10.2], 0.15, 0.13), { nu: 40, nv: 56, up: [0, 0, 1] }), M.shell));
  B.add(mesh(lathe([[0, 0], [10.4, 0], [11.6, 1.4], [12, armEnd - 24], [11.8, armEnd - 22.4], [0, armEnd - 22.4]], 'x'), M.shell, 22, 0, 0));                                    // the pivot it turns the holder on
  B.add(mesh(cyl(12.3, 12.3, 1.5, 'x', 48), M.lav, armEnd - 0.9, 0, 0));
  for (const s of [-1, 1]) {
    knob(B, 0x3f74c4, 2.7, 'z', 23.5, 1, s * 11.4);                                                                                                                           // the tilt brake
    B.add(rail(M, [[20.5, Y + 3, s * 7], [20.5, Y + 2, s * 15], [20.6, Y - 3, s * 16.4], [21, 14, s * 16.4], [21.2, 9.4, s * 15], [21.4, 8.6, s * 8]], 1.25));                      // the rails it is steered by
  }
  B.add(rail(M, [[13.4, Y - 1, 0], [11.6, Y + 9, 0], [14, Y + 13.5, 0], [21, Y + 14.4, 0], [27.6, Y + 11, 0], [28.4, Y + 1, 0]], 1.35));
  knob(B, 0x46a36a, 2.4, 'x', 29.6, Y - 6, 0);                                                                                                                                  // the wig-wag brake

  /* ---- the column and its control head ---- */
  const K = parts.column, CX = -14;
  K.add(mesh(rbox(12.5, 102, 15, 1.6), M.grey, CX, -33, 0), mesh(rbox(17, 4, 19, 1.4), M.shell2, CX, 17.2, 0));
  for (const s of [-1, 1]) { const sc = decal(canvasTex(96, 512, (g, w, h) => { g.fillStyle = '#23272c'; g.font = '600 30px Arial'; for (let i = 0; i <= 30; i++) { const y = 10 + i * (h - 20) / 30; g.fillRect(0, y - 1.5, i % 5 ? 20 : 34, 3); if (i % 10 === 0) g.fillText(String(i), 42, y + 10); } }), 5.6, 30); sc.position.set(CX, -2, s * 7.53); if (s < 0) sc.rotation.y = Math.PI; K.add(sc); }
  // the head's section across: its faces lean back so the panels look up at whoever stands beside them
  const headBox = (w, x, top, foot, crown) => { const g = slab([[foot, 18.6, 3], [-foot, 18.6, 3], [-crown, top, 3], [crown, top, 3]], w, 1.8); g.rotateY(Math.PI / 2); return mesh(g, M.shell, x, 0, 0); };
  const LEAN = (f, c, top) => Math.atan2(f - c, top - 18.6);
  const onHead = (f, c, top, y, s, o, out = 0.12) => { const a = LEAN(f, c, top), z = f - (f - c) * (y - 18.6) / (top - 18.6); o.position.set(-17, y + out * Math.sin(a), s * (z + out * Math.cos(a))); o.rotation.order = 'YXZ'; o.rotation.set(-a, s > 0 ? 0 : Math.PI, 0); return o; };
  const h2 = add(K, 'ii', 'head'); h2.add(headBox(29, -17, 43, 16.5, 11.5));
  const keys = canvasTex(640, 400, (g, w, h) => {
    g.fillStyle = '#c9c9c4'; g.fillRect(0, 0, w, h); g.fillStyle = '#0a1014'; g.fillRect(16, 14, w - 32, 78);
    g.font = '700 50px "Share Tech Mono", monospace'; g.textBaseline = 'middle'; g.fillStyle = '#4fd8ff'; g.fillText('75 kVp', 40, 55); g.fillText('2.1 mA', 250, 55); g.fillText('0:42', 480, 55);
    const col = ['#6fae86', '#8b7fc0', '#c98fb0', '#7fa6c9', '#d9d8d2'];
    [[16, 108, 190, 276, 0], [218, 108, 200, 276, 2], [430, 108, 194, 276, 1]].forEach(([x, y, a, b, c]) => {
      g.fillStyle = col[c]; g.globalAlpha = 0.5; g.fillRect(x, y, a, b); g.globalAlpha = 1;
      for (let j = 0; j < 4; j++) for (let i = 0; i < 3; i++) {
        const kw = (a - 40) / 3, X0 = x + 10 + i * (kw + 10), Y0 = y + 12 + j * 66; g.fillStyle = (i + j + c) % 4 === 1 ? col[(c + 3) % 5] : '#eceae4'; g.fillRect(X0, Y0, kw, 52); g.strokeStyle = '#6b6f76'; g.lineWidth = 2; g.strokeRect(X0, Y0, kw, 52);
        g.fillStyle = '#4b5058'; g.fillRect(X0 + kw * 0.25, Y0 + 24, kw * 0.5, 5); if ((i * 3 + j * 5 + c) % 5 === 0) { g.fillStyle = '#4fe07a'; g.fillRect(X0 + kw - 12, Y0 + 6, 7, 7); }
      }
    });
  });
  for (const s of [-1, 1]) h2.add(onHead(16.5, 11.5, 43, 31.2, s, mesh(rbox(26, 18, 0.7, 0.3), M.dark), 0.1), onHead(16.5, 11.5, 43, 31.2, s, new THREE.Mesh(new THREE.PlaneGeometry(24.4, 15.2), new THREE.MeshBasicMaterial({ map: keys, color: 0xd8d8d8 })), 0.5));
  h2.add(mesh(rbox(9, 1.6, 7, 0.7), M.dark, -20, 43.4, 0));
  const hf = add(K, 'fp', 'headFP'); hf.add(headBox(27, -17, 39, 13.5, 10.5));
  for (const s of [-1, 1]) hf.add(onHead(13.5, 10.5, 39, 34.4, s, mesh(rbox(22, 1, 0.5, 0.2), M.green), 0.1));
  hf.add(mesh(cyl(1.9, 2.4, 14, 'y', 24), M.shell2, -17, 45, 0), mesh(rbox(7, 7, 6, 2), M.shell2, -17, 53, 0.4));
  const tab = new THREE.Group(); tab.position.set(-17, 60, -1.6); tab.rotation.set(0.24, Math.PI, 0, 'YXZ'); tab.rotation.x = -0.24; hf.add(tab);
  tab.add(mesh(rbox(39, 26.5, 2.6, 1.2, 4), M.black));
  tab.add(mesh(new THREE.PlaneGeometry(36, 23.6), new THREE.MeshBasicMaterial({ map: canvasTex(768, 504, (g, w, h) => {
    g.fillStyle = '#12161b'; g.fillRect(0, 0, w, h); g.fillStyle = '#000'; g.fillRect(16, 60, 396, 396);
    const q = g.createRadialGradient(214, 258, 30, 214, 258, 210); q.addColorStop(0, '#9aa4ac'); q.addColorStop(0.7, '#59636c'); q.addColorStop(1, '#1b2026'); g.fillStyle = q; g.fillRect(28, 72, 372, 372);
    g.fillStyle = '#1f2a33'; g.fillRect(0, 0, w, 46); g.font = '600 26px "Barlow Condensed", Arial'; g.fillStyle = '#cfe3f3'; g.textBaseline = 'middle'; g.fillText('AUTO  PULSE 15', 18, 24); g.fillText('75 kVp   2.1 mA', 440, 24);
    const c = ['#2a7f8c', '#3c4854', '#3c4854', '#5a4f86', '#3c4854', '#2f7a52', '#3c4854', '#3c4854', '#8a5a2a', '#3c4854', '#3c4854', '#2a7f8c'];
    c.forEach((f, i) => { g.fillStyle = f; g.fillRect(432 + (i % 3) * 108, 64 + Math.floor(i / 3) * 100, 98, 88); g.fillStyle = '#e8eef2'; g.beginPath(); g.arc(481 + (i % 3) * 108, 102 + Math.floor(i / 3) * 100, 14, 0, 7); g.fill(); g.fillRect(462 + (i % 3) * 108, 130 + Math.floor(i / 3) * 100, 38, 4); });
  }) }), 0, 0, 1.34));

  /* ---- the cart and its base (still) ---- */
  const S = parts.base;
  S.add(mesh(slab([[-27, 11, 2], [-27, 73, 3], [-1.5, 73, 4], [2, 44, 16], [11, 24, 18], [32, 16.6, 12], [90, 12.6, 3], [90, 8.4, 2]], 33, 3), M.shell));       // the column's housing running down into the long front leg
  S.add(mesh(slab([[76, 14.6, 1], [92, 13, 3.4], [94, 8, 2], [76, 8, 1]], 37, 1.6), M.lav));                                                                              // its toe
  for (const s of [-1, 1]) S.add(wheel(M, 4.4, 3.2, 83, s * 14.2), mesh(rbox(7, 4, 6, 1.4), M.shell2, 83, 8.6, s * 14.4));
  S.add(mesh(slab([[-96, 13, 4], [-96, 60, 9], [-88, 71, 8], [-31, 79, 5], [-24, 72, 4], [-24, 13, 2]], 49, 3), M.shell), mesh(slab([[-97, 9.6, 1.6], [-97, 16, 1.6], [-23, 16, 1.6], [-23, 9.6, 1.6]], 51, 1.4), M.lav));   // the cabinet
  S.add(mesh(slab([[-86, 18, 2], [-86, 58, 5], [-30, 66, 4], [-30, 18, 2]], 49.8, 0.9), M.shell2));                                                                          // its side panels, a step proud
  for (const s of [-1, 1]) {
    S.add(wheel(M, 11, 5.4, -13, s * 27.5), mesh(slab([[-27, 17, 2], [-27, 31, 6], [-20, 34, 4], [-5, 34, 5], [1, 24, 4], [1, 17, 2]], 12, 2), M.lav, 0, 0, s * 23.5), mesh(rbox(20, 12, 10, 3), M.shell2, -13, 13, s * 19));     // the steered wheel in its fairing
    S.add(wheel(M, 5, 3.4, -84, s * 19));
    S.add(mesh(limb([[-54, 72, s * 19], [-60, 82, s * 20], [-74, 88, s * 21], [-92, 88.5, s * 21.5], [-104, 85, s * 21.5]], round([2.5, 1.9], 0.08, 0.1), { nu: 18, nv: 40 }), M.lav));                                                    // the handles it is pushed by
    const e = decal(emblem(), 27, 27); e.position.set(-58, 40, s * 24.95); if (s < 0) e.rotation.y = Math.PI; S.add(e);
    for (const [k, t] of [['ii', 'OEK 9800'], ['fp', 'OEK ELITE']]) { const p = decal(text(t, 384, 80, 56), 20, 4.2); p.position.set(-46, 60.4, s * 24.95); p.rotation.set(0, s > 0 ? 0 : Math.PI, s * 0.14, 'YXZ'); rec.push(only(p, k)); S.add(p); }
  }
  S.add(rail(M, [[-100, 86, -21], [-105, 84.6, -14], [-106, 84.4, 0], [-105, 84.6, 14], [-100, 86, 21]], 1.7));
  // the hand switch in its rest, on its coiled cord
  S.add(mesh(rbox(5, 7, 3, 1), M.shell2, -9, 60, -18), mesh(rbox(3.4, 11, 3.2, 1.4), M.shell2, -9, 66, -20.4), mesh(cyl(1, 1, 1.4), M.green, -9, 72, -20.4));
  {
    const path = new THREE.CatmullRomCurve3([[-9, 60, -20.6], [-8, 44, -21.4], [-4, 26, -30.5], [-14, 25, -37], [-26, 30, -36], [-31, 44, -28], [-32, 52, -25]].map((p) => new THREE.Vector3(...p))), F = path.computeFrenetFrames(900, false);
    class Coil extends THREE.Curve { getPoint(t, o = new THREE.Vector3()) { const i = Math.round(t * 900), k = Math.min(1, Math.min(t, 1 - t) * 14), a = t * 2 * Math.PI * 78; return path.getPointAt(t, o).addScaledVector(F.normals[i], Math.cos(a) * 0.95 * k).addScaledVector(F.binormals[i], Math.sin(a) * 0.95 * k); } }
    S.add(new THREE.Mesh(new THREE.TubeGeometry(new Coil(), 900, 0.26, 5), M.hose));
  }

  /* ---- the hoses: from the C round its back to the L-arm, from the L-arm and the head to the cart ---- */
  const hoses = [M.hose, M.hose, M.hose].map((m) => { const o = new THREE.Mesh(new THREE.BufferGeometry(), m); parts.cable.add(o); return o; }), radii = [1.7, 1.7, 1.3];
  parts.cable.userData.flex = () => {
    const at = (g, p) => new THREE.Vector3(...p).applyQuaternion(g.quaternion).add(g.position), q = H.quaternion.clone().invert();
    const sk = at(C, polar(SOCK.r, SOCK.a, -13)).sub(H.position).applyQuaternion(q); let th = Math.atan2(sk.y, sk.x) / D2R; if (th < -60) th += 360;
    // along the C's side in the holder's frame, as far as below the shoe, then off it
    const end = 207, a = [at(C, polar(SOCK.r, SOCK.a, -12)), at(H, polar(67, th, -17.5))], n = Math.ceil(Math.abs(end - th) / 16);
    for (let k = 1; k < n; k++) a.push(at(H, polar(65.5, th + (end - th) * k / n, -17.5)));
    a.push(at(H, polar(72, end, -17)), at(H, polar(93, 199, -15)), at(B, [24, -22, -9]), at(B, [21, -11, -5]));
    const floor = S.position.y + 20, dip = (p, r, d) => { const m = p.clone().add(r).multiplyScalar(0.5); m.y = Math.max(floor, Math.min(p.y, r.y) - d); return m; };
    const b0 = at(B, [20, 8, 8]), b1 = at(B, [16, -6, 17]), b3 = at(S, [4, 40, 18]), b4 = at(S, [-4, 52, 15]), b2 = dip(b1, b3, 14); b2.z += 5;
    const c0 = at(K, [-6, 22, -13]), c1 = at(K, [2, 8, -20]), c3 = at(S, [3, 30, -20]), c4 = at(S, [-8, 40, -15]), c2 = dip(c1, c3, 6); c2.z -= 4;
    [a, [b0, b1, b2, b3, b4], [c0, c1, c2, c3, c4]].forEach((p, i) => { hoses[i].geometry.dispose(); hoses[i].geometry = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(p, false, 'centripetal'), i ? 40 : 90, radii[i], 10); });
  };
  for (const g of Object.values(parts)) shaded(g);
  for (const g of Object.values(parts)) g.userData.rec = rec;
  setReceptor(parts, false);
  return parts;
}
/* The hoses hung again from wherever the machine now stands: after every change of pose. */
export const flex = (parts) => parts.cable.userData.flex();
/* The receptor at the top of the C, and the machine that comes with it: the round image
   intensifier, or the square flat panel. */
export const setReceptor = (parts, flat) => swap(parts.c.userData.rec, flat);

/* ------------------------------------------------------- the workstation */
/* The screens are canvases fluoro.js draws into (the live image, the reference), returned with the
   group: side by side in one case, or on the one wide display (setFlat). Origin: the floor under its
   middle; it faces +x, so its left as you face it is +z. */
export function buildTower({ renderer = null } = {}) {
  const M = mats(renderer), g = new THREE.Group(), rec = [], screens = [0, 1].map(() => { const cv = document.createElement('canvas'); cv.width = 512; cv.height = 400; const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return { canvas: cv, texture: t }; });
  const side = (k) => { const q = only(new THREE.Group(), k); rec.push(q); g.add(q); return q; };
  const across = (pts, w, bevel) => slab(pts, w, bevel);
  const screen = (k, w, h, x, y, z) => { const s = mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: screens[k].texture, toneMapped: false }), x, y, z); s.rotation.y = Math.PI / 2; s.name = 'screen' + k; return s; };
  const castors = (o, x, z, r) => { for (const a of [-1, 1]) for (const b of [-1, 1]) { const w = wheel(M, r, 4, a * x, b * z); w.rotation.y = 0.3 * a * b; o.add(w, mesh(rbox(6, 5, 6, 1.6), M.shell2, a * x, 2 * r + 0.6, b * z)); } };
  const coil = (o, x, y, z, s) => { for (let k = 0; k < 4; k++) { const p = []; for (let i = 0; i < 12; i++) { const t = i / 12 * 2 * Math.PI; p.push([x + (6 + k * 0.5) * Math.sin(t), y - 15 + (17 + k * 1.1) * Math.cos(t), z + s * (1.4 + k * 1.1)]); } o.add(new THREE.Mesh(cord(p, 0.62, true, 72), M.hose)); } };

  /* ---- with the image intensifier: the tall white cabinet, two tubes in one case ---- */
  const A = side('ii');
  A.add(mesh(rbox(72, 9, 62, 3.6, 5), M.lav, 0, 20, 0), mesh(rbox(54, 6, 40, 2), M.shell2, 0, 13, 0)); castors(A, 29, 25, 6.4);
  A.add(mesh(rbox(48, 4, 47, 1), M.shell, 0, 26, 0));
  A.add(mesh(rbox(46, 25, 47, 1.6), M.shell, 0, 39.5, 0));                                                          // the lower body, a bay in its face, the open shelf over it
  for (const s of [-1, 1]) A.add(mesh(rbox(46, 66, 4, 1.4), M.shell, 0, 82, s * 21.5));
  A.add(mesh(rbox(3, 66, 41, 0.8), M.shell2, -21.4, 82, 0), mesh(rbox(45, 8, 41, 1), M.shell, 0.4, 54, 0), mesh(rbox(45, 3, 41, 0.8), M.shell, 0.4, 82.5, 0), mesh(rbox(45.6, 4, 41, 1), M.shell, 0, 113, 0));
  A.add(mesh(new THREE.BoxGeometry(1, 22, 40), M.dark, -19.2, 69.6, 0), mesh(new THREE.BoxGeometry(1, 27, 40), M.dark, -19.2, 97.6, 0));
  A.add(mesh(rbox(30, 7, 33, 0.8), M.shell2, 5, 61.7, 0), mesh(rbox(1, 1, 26, 0.3), M.dark, 20.4, 62.4, 0));                                                                                                                    // the printer in the bay
  A.add(mesh(rbox(24, 3.4, 27, 0.4), M.std(0xe6e4dc, 0.7), 7, 85.9, 3), mesh(rbox(26, 5.4, 32, 0.4), M.std(0xb5332c, 0.6), 7, 90.5, 1));                                                                                               // two binders on the shelf
  A.add(mesh(across([[-10, 114.6, 1], [-10, 119.4, 2], [22, 120.4, 2], [41, 116.4, 2.6], [41, 113.2, 2], [22, 113, 1]], 74, 1.4), M.shell));                                                                                              // the keyboard's shelf
  { const kb = mesh(new THREE.PlaneGeometry(62, 15), new THREE.MeshBasicMaterial({ color: 0xc8c8c8, polygonOffset: true, polygonOffsetFactor: -2, map: canvasTex(1024, 248, (c, w, h) => {
      c.fillStyle = '#d6d4cc'; c.fillRect(0, 0, w, h); c.fillStyle = '#7f86a8'; c.fillRect(20, 16, 230, 216); c.fillStyle = '#5da58a'; c.fillRect(34, 60, 84, 70); c.fillStyle = '#c28fae'; c.fillRect(132, 60, 104, 70);
      for (let r = 0; r < 6; r++) for (let i = 0; i < (r === 5 ? 1 : 17); i++) { c.fillStyle = r === 0 ? '#8d92a4' : '#efeee8'; c.fillRect(280 + i * 42 + (r === 5 ? 160 : 0), 18 + r * 36, r === 5 ? 280 : 36, 29); }
    }) })); kb.rotation.set(-Math.PI / 2, 0, Math.PI / 2, 'YXZ'); const h = new THREE.Group(); h.add(kb); h.position.set(31, 118.95, 0); h.rotation.z = -0.207; A.add(h); }
  { const caseG = new THREE.Group(); caseG.position.set(2, 146, 0); caseG.rotation.z = 0.035; A.add(caseG);
    caseG.add(mesh(rbox(24, 47, 92, 2.6, 5), M.shell, 9, 0, 0), mesh(loft([[-14, 0, 21, 42], [0, 0, 21, 42], [8, 0, 18, 36], [16, 0, 13, 28], [18, 0, 11, 26]], 6).rotateZ(Math.PI / 2), M.shell2, -3, 0, 0));
    caseG.add(mesh(rbox(1, 38.6, 85, 0.4), M.shell2, 21, 1.6, 0));
    for (const [k, z] of [[0, 21.4], [1, -21.4]]) caseG.add(mesh(rbox(1, 35, 41, 1.6, 4), M.black, 21.5, 1.6, z), screen(k, 38.4, 30, 22.06, 1.6, z));
    caseG.add(mesh(rbox(0.8, 1.6, 2, 0.3), M.green, 21.6, -20.4, -41), mesh(cyl(0.9, 0.9, 1, 'x', 16), M.dark, 21.1, 21.9, 0));
    const l = decal(text('OEK WORKSTATION', 512, 64, 40), 22, 2.75); l.position.set(21.06, 21.9, 31); l.rotation.y = Math.PI / 2; caseG.add(l);
  }
  for (const s of [-1, 1]) { A.add(rail(M, [[-14, 100, s * 23], [-14, 101, s * 30], [-10, 102, s * 31.5], [8, 102, s * 31.5], [12, 101, s * 30], [12, 100, s * 23]], 1.7)); A.add(mesh(rbox(4, 3, 7, 1), M.lav, -1, 92, s * 26)); coil(A, -1, 92, s * 24, s); }

  /* ---- with the flat panel: a slim white stand, one wide display ---- */
  const B = side('fp');
  B.add(mesh(rbox(64, 7, 60, 3.2, 5), M.lav, 0, 19, 0), mesh(rbox(46, 9, 34, 2), M.dark, 0, 11.6, 0)); castors(B, 26, 25, 6.4);
  B.add(mesh(rbox(48, 33, 46, 6, 6), M.shell, 0, 38.5, 0)); { const e = decal(emblem(), 11, 11); e.position.set(24.06, 38, 0); e.rotation.y = Math.PI / 2; B.add(e); }
  for (const s of [-1, 1]) B.add(mesh(rbox(9, 60, 4.4, 2), M.shell, -10, 78, s * 20.6), mesh(rbox(34, 25, 3, 1.2), M.shell, 0, 93.4, s * 21));
  B.add(mesh(rbox(36, 5, 45, 2.2), M.shell, 0, 106, 0), mesh(rbox(36, 3.4, 45, 1.6), M.shell, 0, 81, 0), mesh(new THREE.BoxGeometry(1, 23, 41), M.dark, -15, 93.4, 0), mesh(new THREE.BoxGeometry(27, 1.1, 38.8), M.dark, 0.5, 83, 0), mesh(rbox(20, 6, 26, 1), M.black, 2, 86.6, 0));
  B.add(mesh(cord([[-4, 107, -15.5], [-4, 117, -14], [-4, 123.4, -7], [-4, 124.4, 0], [-4, 123.4, 7], [-4, 117, 14], [-4, 107, 15.5]], 3.1, false, 60), M.shell), mesh(rbox(9, 8, 12, 2), M.lavDark, -3, 126, 0), mesh(rbox(5, 14, 7, 2), M.dark, -3.6, 134, 0));
  for (const s of [-1, 1]) { B.add(rail(M, [[-12, 101, s * 22], [-11, 102, s * 31], [-4, 103, s * 34], [10, 103.6, s * 34], [15, 102, s * 31], [15, 100, s * 22]], 1.9), rail(M, [[4, 103.4, s * 34], [5, 97, s * 34.6], [5, 92, s * 30], [5, 91, s * 22]], 1.5), mesh(rbox(4, 3, 7, 1), M.lav, -8, 76, s * 25)); coil(B, -8, 76, s * 22.6, s); }
  { const d = new THREE.Group(); d.position.set(2, 152, 0); d.rotation.z = 0.02; B.add(d);
    d.add(mesh(rbox(3.4, 45, 76, 1, 4), M.black), mesh(rbox(5, 30, 50, 2), M.dark, -3, 0, 0), mesh(rbox(1.6, 1.4, 3, 0.5), M.dark, 0, 23, 0)); d.add(screen(0, 35.6, 27.8, 1.76, 3.4, 18), screen(1, 35.6, 27.8, 1.76, 3.4, -18));
    const strip = (y, h, draw) => { const p = mesh(new THREE.PlaneGeometry(71.6, h), new THREE.MeshBasicMaterial({ map: canvasTex(1432, Math.round(20 * h), draw), toneMapped: false }), 1.76, y, 0); p.rotation.y = Math.PI / 2; d.add(p); };
    strip(19.1, 3, (c, w, h) => { c.fillStyle = '#17212a'; c.fillRect(0, 0, w, h); c.fillStyle = '#9fd4e6'; c.font = '600 34px "Barlow Condensed", Arial'; c.textBaseline = 'middle'; ['IMAGE', 'REVIEW', 'MEASURE', 'ANNOTATE', 'EXAM', 'SETUP'].forEach((s, i) => c.fillText(s, 26 + i * 190, h / 2)); });
    strip(-15.4, 9.2, (c, w, h) => { c.fillStyle = '#10171d'; c.fillRect(0, 0, w, h); for (let i = 0; i < 7; i++) { c.fillStyle = '#05080a'; c.fillRect(20 + i * 130, 16, 118, h - 32); const q = c.createRadialGradient(79 + i * 130, h / 2, 6, 79 + i * 130, h / 2, 62); q.addColorStop(0, '#828c94'); q.addColorStop(1, '#12171c'); c.fillStyle = q; c.fillRect(28 + i * 130, 24, 102, h - 48); } for (let i = 0; i < 6; i++) { c.fillStyle = i === 1 ? '#2a7f8c' : '#2c3741'; c.fillRect(946 + (i % 3) * 160, 16 + Math.floor(i / 3) * 78, 148, 68); } });
  }
  shaded(g); const setFlat = (flat) => swap(rec, flat); setFlat(false);
  return { group: g, live: screens[0], ref: screens[1], setFlat };
}
