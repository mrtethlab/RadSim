/* ============================================================================
   X-RAY ROOM: the table, the wall stand, the ceiling-mounted tube
   ============================================================================
   One room with everything in it, for four set-ups of the same radiography physics (app.js setRoom):
     table     the patient lies on a floating tabletop; the receptor is in the bucky tray under it
     wall      the patient stands at the wall stand, feet on the floor; the receptor is in the upright
               bucky, which rides up and down the column to the anatomy
     detector  a free detector lying on the table's foot end, the patient on it
     seated    the wall stand's bucky tilted flat, the patient on a stool beside it with the limb on the
               cover: the hand, the wrist, the forearm and the elbow (and, tilted off level, the
               superoinferior axial shoulder and the seated Merchant skyline)
   The physics frame never changes: the receptor is the plane y = 0, the beam comes down -y, the patient's
   long axis is +z. The room is laid round it (core/xrayRoom.js, which holds the plan and the distances),
   so everything here is modelled in the ROOM's own frame: cm, the floor at y = 0, the middle of the table
   at x = z = 0 with its head end at +z, the operator's side at +x, the wall stand past the foot end.
   The walls, the doors, the light and the floor are xrayBay.js, fetched when the x-ray room is opened.
   Modelled after a modern ceiling-suspended DR room: a thin floating tabletop on a three-tier pedestal, a
   brushed column with a lit crown, a white carriage on an aluminium frame, and a tube with a touchscreen
   in a frame of handles. */
import * as THREE from 'three';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { rbox, cord, roundRect } from './anim/kit/form.js';
import { mesh, cyl, canvasTex, decal, loft, lathe } from './solids.js';
import { ROOM, TOP, STAND, CARRIAGE, HEAD, PLATE, layRoom, standPose } from './core/xrayRoom.js';
export { ROOM_GAP, TABLE_FLOOR, WALL_FLOOR, SEATED_FLOOR } from './core/xrayRoom.js';

const FONT = '"Barlow Condensed", Arial, sans-serif';
function mats() {
  const std = (color, roughness = 0.5, metalness = 0, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
  return {
    std,
    white: std(0xf0f2f3, 0.36), shell: std(0xe1e5e8, 0.42), pale: std(0xcfd5da, 0.48), grey: std(0x9da5ac, 0.5, 0.05), dark: std(0x3a4046, 0.5, 0.05), black: std(0x14171a, 0.38),
    steel: std(0xc6ccd1, 0.34, 0.55), alu: std(0xb4bbc1, 0.42, 0.45), hose: std(0xe9ecee, 0.55),
    glow: (color, k = 1.3) => std(0x0c2a30, 0.4, 0, { emissive: color, emissiveIntensity: k }),
  };
}
/* An upright post: a rounded rectangle w (x) by d (z) from y = 0 to h, its corners rounded to r and its
   ends eased by b. */
function post(w, d, h, r, b = 0.4) {
  const s = roundRect(w - 2 * b, d - 2 * b, Math.max(0.1, r - b));
  const g = new THREE.ExtrudeGeometry(s, { depth: h - 2 * b, bevelEnabled: b > 0, bevelSize: b, bevelThickness: b, bevelSegments: 3, curveSegments: 10 });
  g.translate(0, 0, b); g.rotateX(-Math.PI / 2); return toCreasedNormals(g, 0.6);
}
// every part of the room casts and takes shadows: the collimator's light stops on the patient and
// the tabletop (or the stand's cover), as light does, and never shows through on the base or floor
function shade(g) { g.traverse((o) => { if (o.isMesh && !o.material.isMeshBasicMaterial) { o.castShadow = true; o.receiveShadow = true; } }); return g; }

/* The app's own badge, where a maker's would be. */
function badge(r, M) {
  const g = new THREE.Group(); g.add(mesh(cyl(r, r, 0.6, 'z', 44), M.steel));
  const d = decal(canvasTex(160, 160, (c, w) => {
    c.fillStyle = '#274e86'; c.beginPath(); c.arc(w / 2, w / 2, w * 0.46, 0, 7); c.fill(); c.strokeStyle = '#eef3f8'; c.lineWidth = 7; c.beginPath(); c.arc(w / 2, w / 2, w * 0.37, 0, 7); c.stroke();
    c.fillStyle = '#eef3f8'; c.font = `800 ${w * 0.42}px ${FONT}`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('RS', w / 2, w * 0.53);
  }), r * 1.9, r * 1.9); d.position.z = 0.32; g.add(d); return g;
}

/* ---------------------------------------------------------------- the table */
function buildTable(M) {
  const g = new THREE.Group(), lift = new THREE.Group(); g.add(lift);          // (lift: all that rides up and down, y = 0 at the usual height)
  const T = TOP.high;
  // the floating tabletop (it pans with the patient: app.js roomSync): thin, pale, edged in aluminium
  const deck = new THREE.Group(); lift.add(deck);
  deck.add(mesh(post(TOP.w - 1.6, TOP.l - 1.6, 2.2, 3.4), M.std(0xe9edef, 0.45), 0, T - 2.2, 0), mesh(post(TOP.w, TOP.l, 1.5, 4), M.alu, 0, T - 2.05, 0));
  const face = mesh(new THREE.PlaneGeometry(TOP.w - 4, TOP.l - 4).rotateX(-Math.PI / 2), M.std(0xffffff, 0.5, 0, { map: canvasTex(456, 1416, (c, w, h) => {
    c.fillStyle = '#eef1f2'; c.fillRect(0, 0, w, h); c.strokeStyle = '#c3cace'; c.lineWidth = 2; c.strokeRect(14, 14, w - 28, h - 28);
    c.strokeStyle = '#d2d8db'; for (const y of [0.25, 0.5, 0.75]) { c.beginPath(); c.moveTo(14, h * y); c.lineTo(34, h * y); c.moveTo(w - 34, h * y); c.lineTo(w - 14, h * y); c.stroke(); }
  }) }), 0, T + 0.03, 0); deck.add(face);
  for (const s of [-1, 1]) { deck.add(mesh(rbox(1.1, 1.3, TOP.l - 26, 0.5), M.steel, s * (TOP.w / 2 + 0.4), T - 1.3, 0)); for (const z of [-1, 1]) deck.add(mesh(rbox(3, 1.7, 5, 0.6), M.pale, s * (TOP.w / 2 - 1), T - 1.3, z * (TOP.l / 2 - 5))); }
  // the frame under it: a white hull narrowing to the pedestal, a block at each end that the top runs on,
  // and between them the open well with its two rails
  lift.add(mesh(loft([[T - 16, 0, 22, 58], [T - 14.6, 0, 24.6, 63], [T - 10.6, 0, 30.2, 82], [T - 9.2, 0, 31, 84.6], [T - 8.4, 0, 30.6, 84.2]], 9, 96), M.white));
  lift.add(mesh(rbox(48, 0.8, 146, 0.3), M.dark, 0, T - 8.2, 0));
  for (const s of [-1, 1]) {
    lift.add(mesh(rbox(59, 6.4, 10, 1.4), M.shell, 0, T - 5.7, s * 78.4), mesh(rbox(2.2, 2.6, 147, 0.5), M.steel, s * 27.4, T - 6.8, 0), mesh(rbox(0.5, 3.4, 6, 0.2), M.grey, 29.6, T - 5.6, s * 78.4));
    lift.add(mesh(cyl(1.5, 1.5, 1.2, 'x', 24), M.std(0xc4302a, 0.4), 30, T - 5.6, s * 78.4 - s * 1));
  }
  // the bucky's tray, which the receptor rides in: it runs along the rails to follow the tube
  // (app.js roomSync), its white front and handle out on the operator's side
  const tray = new THREE.Group(); lift.add(tray); tray.position.y = T - 5;                          // (y = 0 the receptor)
  tray.add(mesh(rbox(50, 4, 52, 0.8), M.dark, 0, -1.3, 0), mesh(rbox(6, 1.6, 50, 0.6), M.pale, 28, -1.6, 0), mesh(rbox(1.8, 4.2, 54, 0.8), M.white, 32, -1.4, 0));
  tray.add(mesh(cord([[32.4, -1.4, -13], [35.6, -1.4, -12], [36.2, -1.4, -8], [36.2, -1.4, 8], [35.6, -1.4, 12], [32.4, -1.4, 13]], 0.75, false, 60), M.grey));
  // the pedestal: three tiers, each drawn up inside the one above it
  const upper = mesh(post(46, 104, 21, 9, 0.8), M.white), mid = mesh(post(42, 98, 23, 8, 0.7), M.shell), base = mesh(post(38, 92, 31, 7, 0.6), M.steel, 0, 3, 0); g.add(upper, mid, base);
  const mark = badge(3.4, M); mark.rotation.y = Math.PI / 2; mark.position.x = 23.1; g.add(mark);
  // the foot plate and its four pedals
  g.add(mesh(post(50, 104, 3.4, 12, 0.8), M.grey), mesh(post(56, 108, 1.4, 14, 0.4), M.dark));
  for (let i = 0; i < 4; i++) { const z = (i - 1.5) * 21; g.add(mesh(rbox(10, 1.4, 18.6, 0.6), M.steel, 27, 4, z), mesh(rbox(6.4, 0.4, 13, 0.2), M.dark, 27.6, 4.8, z)); }
  // how high the tabletop stands
  const setTop = (h) => {
    lift.position.y = h - T; const t = h - 15.4, m = 13 + (t - 34) * 0.42;
    upper.position.y = t - 21; mid.position.y = Math.max(3.4, Math.min(t - 23, m)); mark.position.y = t - 10.5;
  };
  setTop(T); shade(g);
  return { g, deck, tray, setTop };
}

/* The bucky's printed cover: border, centring cross and the AEC chambers, as they are seen upright
   (physics x and z are the plane's -x and +y). */
function coverTex(aecCells, W) {
  return canvasTex(640, 640, (c, w) => {
    const k = w / W, m = w / 2; c.fillStyle = '#eff2f3'; c.fillRect(0, 0, w, w);
    c.strokeStyle = '#b9c1c7'; c.lineWidth = 3; c.beginPath(); c.roundRect(30, 30, w - 60, w - 60, 26); c.stroke(); c.strokeStyle = '#cfd5d9'; c.lineWidth = 2; c.beginPath(); c.roundRect(m - 21.5 * k, m - 21.5 * k, 43 * k, 43 * k, 8); c.stroke();
    c.strokeStyle = '#858e96'; c.lineWidth = 3; c.beginPath(); c.moveTo(m, m - 60); c.lineTo(m, m + 60); c.moveTo(m - 60, m); c.lineTo(m + 60, m); c.stroke();
    c.lineWidth = 2.5; c.strokeStyle = '#a3abb2'; for (const p of Object.values(aecCells)) { c.beginPath(); c.arc(m - p.x * k, m - p.z * k, 2.9 * k, 0, 7); c.stroke(); }
  });
}

/* ---------------------------------------------------------------- the wall stand
   A brushed column on an oval foot, a white band that rides up and down it carrying an arm, and on the
   arm's end the bucky, turned on a level axis behind it: upright at the wall, flat for the seated
   set-up, or anywhere between. */
function buildStand(M, aecCells) {
  const g = new THREE.Group(), H = 218, X = STAND.x, Z = STAND.z, col = M.std(0xc3c9ce, 0.38, 0.6);
  col.map = canvasTex(256, 64, (c, w, h) => { c.fillStyle = '#fff'; c.fillRect(0, 0, w, h); let s = 5; for (let x = 0; x < w; x++) { s = (s * 16807) % 2147483647; c.fillStyle = `rgba(${s % 2 ? '255,255,255' : '96,108,118'},${0.04 + 0.08 * (s / 2147483647)})`; c.fillRect(x, 0, 1, h); } });
  col.map.wrapS = col.map.wrapT = THREE.RepeatWrapping; col.map.repeat.set(0.05, 0.05);                          // (its brushing runs up the column)
  g.add(mesh(post(37, 21, H - 9, 7, 0.3), col, X, 5, Z), mesh(rbox(0.7, H - 14, 9, 0.3), M.black, X - 18.4, H / 2, Z - 2), mesh(rbox(0.7, H - 14, 9, 0.3), M.black, X + 18.4, H / 2, Z - 2));
  g.add(mesh(post(37.6, 21.6, 1.7, 7.2, 0.3), M.glow(0x3fe6b4, 1.5), X, H - 4.4, Z), mesh(post(38, 22, 3, 7.4, 1), M.white, X, H - 2.6, Z));
  g.add(mesh(loft([[0, X, 33, 22], [2.6, X, 33, 22], [4.4, X, 31, 20.4], [5, X, 29, 19]], 2.6, 72), M.grey, 0, 0, Z + 3));
  // the small display near the top: how far the tube is
  const cv = document.createElement('canvas'); cv.width = 176; cv.height = 224; const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
  g.add(mesh(rbox(12.6, 16, 1.2, 1), M.black, X, H - 21, Z + 10.4), mesh(new THREE.PlaneGeometry(11, 14), M.std(0xffffff, 0.3, 0, { map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.7 }), X, H - 21, Z + 11.05));
  let sid = null;
  const setSid = (v) => {
    v = Math.round(v); if (v === sid) return; sid = v; const c = cv.getContext('2d'); c.fillStyle = '#071319'; c.fillRect(0, 0, 176, 224); c.textAlign = 'center';
    c.fillStyle = '#5fe3b9'; c.beginPath(); c.arc(88, 34, 9, 0, 7); c.fill(); c.fillStyle = '#8fc6d6'; c.font = `600 30px ${FONT}`; c.fillText('SID', 88, 84); c.fillStyle = '#eafcff'; c.font = `700 74px ${FONT}`; c.fillText(v, 88, 150); c.fillStyle = '#8fc6d6'; c.font = `600 30px ${FONT}`; c.fillText('cm', 88, 192); tex.needsUpdate = true;
  }; setSid(180);
  // the band round the column and its arm, in two lengths
  const car = new THREE.Group(); car.position.set(X, 130, Z); g.add(car);
  car.add(mesh(post(42, 26, 27, 8, 0.8), M.white, 0, -13.5, 0), mesh(rbox(17, 19, 27, 2.4), M.white, 0, 0, 24), mesh(rbox(0.4, 14, 9, 0.2), M.pale, 8.6, 0, 27), mesh(rbox(0.4, 14, 9, 0.2), M.pale, -8.6, 0, 27));
  for (const s of [-1, 1]) for (const y of [-7.4, 7.4]) car.add(mesh(cyl(0.5, 0.5, 0.4, 'x', 14), M.grey, s * 8.6, y, 35.4));
  car.add(mesh(cord([[-9, 6.6, 20], [-12.4, 6.2, 20.6], [-13, 3, 21], [-12.8, -5, 21], [-9, -6.6, 20]], 0.9, false, 40), M.pale));                                       // the grip that lets it go
  const slide = new THREE.Group(); car.add(slide); slide.add(mesh(rbox(13.6, 14.6, 25, 1.6), M.pale, 0, 0, -12), mesh(cyl(6.4, 6.4, 15.4, 'x', 36), M.shell), mesh(cyl(3.4, 3.4, 16.4, 'x', 28), M.grey));
  // the bucky, its own +z the way it faces, turned about the middle of the receptor inside it
  const bucky = new THREE.Group(); g.add(bucky); const F = 3;
  bucky.add(mesh(rbox(64, 64, 9.4, 3.4, 5), M.white, 0, 0, F - 4.7), mesh(post(64.16, 64.16, 0.5, 3.5, 0.1).rotateX(Math.PI / 2), M.pale, 0, 0, F - 5.6));
  bucky.add(mesh(loft([[0, 0, 26, 26], [1.4, 0, 25.4, 25.4], [5, 0, 17, 16], [7.4, 0, 12.4, 11], [8.4, 0, 11.6, 10]], 5, 64).rotateX(-Math.PI / 2), M.shell, 0, 0, F - 9.2));
  const cover = mesh(new THREE.PlaneGeometry(58, 58), M.std(0xffffff, 0.55, 0, { map: coverTex(aecCells, 58) }), 0, 0, F + 0.04); bucky.add(cover);
  // two curved handles behind it to tilt it by, each on a spoke
  for (const s of [-1, 1]) {
    const arc = []; for (let i = 0; i <= 12; i++) { const a = (i / 12 - 0.5) * 2; arc.push([s * 18.5, 21 * Math.sin(a), 2.6 - 21 * Math.cos(a)]); }
    bucky.add(mesh(cord(arc, 1.25, false, 48), M.pale), mesh(cord([[s * 13, 0, F - 11], [s * 15.4, 0, F - 15], [s * 18.5, 0, -18.2]], 1.5, false, 24), M.pale));
  }
  shade(g);
  /* c, n: the receptor's middle and the way it faces, in the room; seated: the cover's print is the
     physics frame's, a quarter turn from the bucky's when it lies flat */
  const pose = (c, n, seated) => {
    const p = standPose(c, n); car.position.y = p.y; slide.position.z = p.reach;
    bucky.position.set(...c); bucky.rotation.x = p.turn; cover.rotation.z = seated ? -Math.PI / 2 : 0;
  };
  pose([X, 130, Z + STAND.upright], [0, 0, 1], false);
  return { g, pose, setSid };
}

/* The stool: a round padded seat on a gas column and a five-star base. */
function buildStool(M) {
  const g = new THREE.Group();
  g.add(mesh(lathe([[0, 46], [16, 46], [18.6, 47.4], [19.2, 50], [18.4, 52.6], [14, 53.6], [0, 53.8]]), M.std(0x2f4a5c, 0.6)), mesh(cyl(17, 15, 1.6), M.dark, 0, 45.4, 0), mesh(cyl(2.6, 2.6, 24, 'y', 24), M.steel, 0, 33, 0), mesh(cyl(3.8, 4.4, 14, 'y', 28), M.dark, 0, 15, 0));
  for (let i = 0; i < 5; i++) { const a = i * 2 * Math.PI / 5, l = mesh(rbox(25, 2.8, 4, 1.2), M.steel, 12 * Math.cos(a), 7.6, 12 * Math.sin(a)); l.rotation.set(0, -a, -0.1); g.add(l, mesh(cyl(2.6, 2.6, 2.6, 'x', 24), M.black, 23.4 * Math.cos(a), 2.7, 23.4 * Math.sin(a))); }
  return shade(g);
}

/* ---------------------------------------------------------------- hoses
   A ribbed hose from place to place, moved without being made again. */
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
function buildHose(M, r, rings, rib = 0.16) {
  const NU = 12, NV = rings * 4, pos = new Float32Array((NU + 1) * (NV + 1) * 3), nor = new Float32Array(pos.length), idx = [], g = new THREE.BufferGeometry();
  for (let j = 0; j < NV; j++) for (let i = 0; i < NU; i++) { const a = j * (NU + 1) + i, b = a + NU + 1; idx.push(a, a + 1, b, b, a + 1, b + 1); }
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setIndex(idx);
  const o = new THREE.Mesh(g, M.hose), T = V(), N = V(), B = V(); o.castShadow = o.receiveShadow = true; o.frustumCulled = false;
  const path = (pts) => {
    const c = new THREE.CatmullRomCurve3(pts, false, 'centripetal'); c.arcLengthDivisions = 80; const P = c.getSpacedPoints(NV), d = c.getLength() / NV;
    for (let j = 0; j <= NV; j++) {
      T.subVectors(P[Math.min(NV, j + 1)], P[Math.max(0, j - 1)]).normalize(); if (!j) { N.set(0, 1, 0); if (Math.abs(T.y) > 0.9) N.set(1, 0, 0); } N.addScaledVector(T, -N.dot(T)).normalize(); B.crossVectors(T, N);
      const w = j * Math.PI / 2, R = r * (1 + rib * Math.cos(w)), k = r * rib * Math.sin(w) * (Math.PI / 2) / d * 0.6, L = Math.hypot(1, k);
      for (let i = 0; i <= NU; i++) {
        const a = i / NU * 2 * Math.PI, cs = Math.cos(a), sn = -Math.sin(a), q = (j * (NU + 1) + i) * 3, x = N.x * cs + B.x * sn, y = N.y * cs + B.y * sn, z = N.z * cs + B.z * sn;
        pos[q] = P[j].x + R * x; pos[q + 1] = P[j].y + R * y; pos[q + 2] = P[j].z + R * z; nor[q] = (x + k * T.x) / L; nor[q + 1] = (y + k * T.y) / L; nor[q + 2] = (z + k * T.z) / L;
      }
    }
    g.attributes.position.needsUpdate = g.attributes.normal.needsUpdate = true;
  };
  return { o, path };
}

/* ---------------------------------------------------------------- the ceiling suspension
   A frame of aluminium rails, a bridge across it, and on the bridge a white carriage that the column
   comes down from: five sections drawn out of one another, the last with the bracket the tube turns on. */
function buildSuspension(M) {
  const g = new THREE.Group(), over = new THREE.Group(), H = ROOM.H, X0 = -190, X1 = 112, Z0 = -284, Z1 = 216, xm = (X0 + X1) / 2, zm = (Z0 + Z1) / 2; g.add(over);
  for (const x of [X0, X1]) over.add(mesh(rbox(9, 9, Z1 - Z0, 1), M.alu, x, H - 4.8, zm), mesh(rbox(3.4, 1, Z1 - Z0 - 8, 0.3), M.dark, x, H - 9.4, zm));
  for (const z of [Z0 + 4, Z1 - 4]) over.add(mesh(rbox(X1 - X0, 7, 8, 1), M.alu, xm, H - 4, z));
  const bridge = new THREE.Group(); over.add(bridge);
  for (const z of [-17, 17]) bridge.add(mesh(rbox(X1 - X0 + 4, 8, 6, 0.8), M.alu, xm, H - 13.6, z), mesh(rbox(X1 - X0 - 10, 1.4, 2, 0.3), M.dark, xm, H - 13.6, z + Math.sign(z) * 3));
  for (const x of [X0, X1]) bridge.add(mesh(rbox(13, 8, 48, 1.4), M.shell, x, H - 13.6, 0));
  // the carriage: a white housing narrowing downward, a line of blue light on its front (+x), a dark
  // collar round the column, and beside it the long trough its cables run in
  const car = new THREE.Group(), y0 = H - CARRIAGE; over.add(car);
  car.add(mesh(loft([[y0, 0, 26, 24], [y0 + 1.6, 0, 29, 27], [y0 + 14, 0, 32.4, 30.4], [y0 + 20.4, 0, 33, 31], [y0 + 22, 0, 32, 30]], 7, 88), M.white), mesh(rbox(0.7, 13, 1.1, 0.3), M.glow(0x2f8dff, 1.7), 31.9, y0 + 11.6, 0));
  car.add(mesh(new THREE.TorusGeometry(16.4, 1.5, 12, 56).rotateX(Math.PI / 2), M.grey, 0, y0 - 0.2, 0), mesh(cyl(15.6, 15.6, 1.6, 'y', 48), M.dark, 0, y0 - 0.1, 0));
  const tr = new THREE.Shape([[-9, 10], [-9, -8], [-6, -11], [6, -11], [9, -8], [9, 10], [7.4, 10], [7.4, -7.2], [5.2, -9.4], [-5.2, -9.4], [-7.4, -7.2], [-7.4, 10]].map((p) => new THREE.Vector2(...p)));
  car.add(mesh(new THREE.ExtrudeGeometry(tr, { depth: 122, bevelEnabled: false }), M.white, 20, H - 17, 27), mesh(rbox(17, 19, 1.4, 0.6), M.shell, 20, H - 18, 149), mesh(rbox(0.8, 4, 74, 0.4), M.pale, 29.2, H - 15, 104));
  { const s = roundRect(66, 7, 3.4); s.holes.push(roundRect(61, 3.6, 1.7, 0, 0, THREE.Path)); car.add(mesh(new THREE.ExtrudeGeometry(s, { depth: 1, bevelEnabled: false, curveSegments: 10 }).rotateY(Math.PI / 2), M.pale, 29, H - 21.6, 66)); }
  // the column, turned with the tube
  const col = new THREE.Group(); g.add(col);
  const W = [[24, 21], [22, 19], [20, 17], [18, 15], [16, 13]], secs = W.map(([w, d], i) => { const s = new THREE.Group(), body = mesh(post(w, d, 1, 2.4, 0), i % 2 ? M.shell : M.pale), lip = mesh(post(w + 0.7, d + 0.7, 1.6, 2.6, 0.3), M.white), side = [-1, 1].map((q) => mesh(new THREE.BoxGeometry(0.3, 1, d * 0.42), M.grey, q * (w / 2 + 0.06), 0, -d * 0.12)); s.add(body, lip, ...side); col.add(s); return { s, body, lip, side }; });
  // the bracket on its lower end, a dark slot down its back, a cheek each side
  const foot = new THREE.Group(); col.add(foot);
  foot.add(mesh(rbox(20, 26, 4, 1.4), M.white, 0, -1, 7.4), mesh(rbox(20.4, 6, 17, 1.4), M.white, 0, -12.6, 0), mesh(rbox(5, 17, 0.8, 0.3), M.black, 0, 0, -6.7), mesh(cyl(7.2, 7.2, 3, 'z', 44), M.pale, 0, 0, 10));
  for (const s of [-1, 1]) foot.add(mesh(rbox(2.6, 27, 17, 1), M.shell, s * 9.4, -1, 0));
  const clamp = new THREE.Group(); col.add(clamp); clamp.add(mesh(rbox(27, 7, 5, 1.4), M.shell, 0, 0, -7.4)); for (const s of [-1, 1]) clamp.add(mesh(cyl(3.3, 3.3, 5.4, 'y', 28), M.pale, s * 14, 0, -7.4));
  clamp.add(mesh(cyl(3.3, 3.3, 5.4, 'y', 28), M.pale, 0, 1, -12), mesh(rbox(7, 5, 7, 1.2), M.shell, 0, 0, -9));
  shade(g);
  const hoses = [buildHose(M, 2.3, 74), buildHose(M, 2.3, 74), buildHose(M, 2.5, 112, 0.1)]; for (const h of hoses) g.add(h.o);
  /* The column down to the tube head (buildTubeHead's return), wherever that is and however it is turned. */
  const p = V(), f = V(), a = V(), b = V(), q = new THREE.Quaternion(); let key = '';
  const place = (head) => {
    g.updateWorldMatrix(true, false); head.mount.getWorldPosition(p); g.worldToLocal(p); g.getWorldQuaternion(q).invert(); head.mount.getWorldDirection(f).applyQuaternion(q);
    const yaw = Math.abs(f.x) + Math.abs(f.z) < 1e-3 ? col.rotation.y : Math.atan2(f.x, f.z), ends = head.ports.map((o) => g.worldToLocal(o.getWorldPosition(V())));
    const k = [p.x, p.y, p.z, yaw, ...ends.flatMap((e) => e.toArray())].map((v) => v.toFixed(2)).join(); if (k === key) return; key = k;
    bridge.position.z = p.z; car.position.set(p.x, 0, p.z); col.position.set(p.x, 0, p.z); col.rotation.y = yaw; foot.position.y = p.y;
    const low = p.y + 6, L = Math.max(20, y0 - low), n = secs.length;
    secs.forEach(({ s, body, lip, side }, i) => { const t = y0 + 1 - i * 0.2, e = y0 - L * (i + 1) / n, h = t - e; s.position.y = e; body.scale.y = h; lip.visible = i < n - 1; for (const m of side) { m.scale.y = Math.max(0.1, h - 6); m.position.y = h / 2 + 2; } });
    const cy = Math.min(p.y + 40, y0 - 14); clamp.position.y = cy;
    const at = (x, y, z) => V(x * Math.cos(yaw) + z * Math.sin(yaw) + p.x, y, -x * Math.sin(yaw) + z * Math.cos(yaw) + p.z);          // (the column's own frame)
    ends.forEach((e, i) => { // out of the head to its side, down, and up to the clamp
      const s = i ? 1 : -1; head.shell.localToWorld(a.set(s * 27, 5, -15)); g.worldToLocal(a); head.shell.localToWorld(b.set(s * 31, -3, -20)); g.worldToLocal(b);
      hoses[i].path([e, a.clone(), b.clone(), at(s * 27, p.y + 6, -9), at(s * 19, cy - 14, -8), at(s * 14, cy - 2, -7.4)]);
    });
    // and from the clamp up the back to the carriage, hanging out by what it has to spare
    const drop = y0 - cy, out = 9 + Math.max(0, 90 - drop) * 0.22; hoses[2].path([at(0, cy + 2, -12), at(0, cy + Math.min(10, drop * 0.3), -13), at(4, (cy + y0) / 2 - Math.max(0, 60 - drop) * 0.3, -13 - out), V(p.x - 22, y0 - Math.min(12, drop * 0.25), p.z - 18), V(p.x - 21, y0 + 2, p.z - 17)]);
  };
  return { g, over, place };
}

/* ---------------------------------------------------------------- the tube head
   Built into the tube group's shell (origin = focal spot, -y toward the patient, +z = the operator's
   side, where the touchscreen faces). The housing's long axis (x) is the anode-cathode axis; the head
   turns on the column's bracket behind it (mount), about z. Returns the touchscreen's canvas (drawn by
   drawTubeScreen), the mount, the hoses' ends, and the collimator box, which turns with its field. */
export function buildTubeHead(tube) {
  const M = mats(), shell = new THREE.Group(); shell.rotation.x = Math.PI; tube.add(shell);
  const cy = 4.6;
  // the housing: a wide drum with dished ends, and the hub it turns on
  shell.add(mesh(lathe([[0, -22.4], [9.4, -22.4], [10.2, -23.4], [12, -23.6], [13, -22.6], [13.2, -20], [12.5, -9], [12.5, 9], [13.2, 20], [13, 22.6], [12, 23.6], [10.2, 23.4], [9.4, 22.4], [0, 22.4]], 'x', 72), M.white, 0, cy, 0));
  for (const s of [-1, 1]) shell.add(mesh(new THREE.TorusGeometry(12.92, 0.16, 8, 72).rotateY(Math.PI / 2), M.grey, s * 18.4, cy, 0), mesh(cyl(3.4, 3.4, 0.5, 'x', 32), M.pale, s * 22.6, cy, 0));
  shell.add(mesh(rbox(24, 19, 8, 2.4), M.shell, 0, cy, -10.6), mesh(cyl(6.4, 6.4, 6, 'z', 44), M.grey, 0, cy, -15.4));
  const mount = new THREE.Object3D(); mount.position.set(0, cy, -HEAD.back); shell.add(mount);
  // the hose elbows, one each side at the back
  const ports = [-1, 1].map((s) => { shell.add(mesh(cord([[s * 10, cy + 3, -9], [s * 14.6, cy + 4, -13], [s * 18.6, cy + 3.4, -14.6], [s * 22, cy + 2, -15]], 3, false, 28), M.white), mesh(cyl(3.5, 3.5, 2.4, 'x', 28), M.pale, s * 21.6, cy + 2.1, -14.9)); const o = new THREE.Object3D(); o.position.set(s * 22.6, cy + 1.9, -15); shell.add(o); return o; });
  // the body in front of it, with rows of vents, up to the screen
  shell.add(mesh(rbox(28, 21, 23, 3.2, 5), M.white, 0, cy - 0.4, 12.5), mesh(post(28.1, 23.1, 0.35, 3.2, 0.06), M.pale, 0, cy - 1, 12.5));
  const vent = canvasTex(256, 256, (c, w) => { c.clearRect(0, 0, w, w); c.fillStyle = '#59636b'; for (const y0 of [34, 146]) for (let r = 0; r < 5; r++) for (let i = 0; i < 6; i++) { c.beginPath(); c.roundRect(24 + i * 36 + (r % 2) * 9, y0 + r * 16, 25, 6, 3); c.fill(); } });
  for (const s of [-1, 1]) { const v = decal(vent, 13, 16); v.position.set(s * 14.04, cy - 0.6, 12); v.rotation.y = s * Math.PI / 2; shell.add(v); }
  // the touchscreen, in a white frame with a handle over it, one under it and a wing of buttons each side
  const front = new THREE.Group(); front.position.set(0, cy - 0.4, 25.4); shell.add(front);
  const hole = (w, h, r) => roundRect(w, h, r, 0, 0, THREE.Path), frame = roundRect(32, 20.4, 3); frame.holes.push(hole(25, 15.6, 1.2));
  const ext = (s, d, b) => toCreasedNormals(new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: true, bevelSize: b, bevelThickness: b, bevelOffset: -b, bevelSegments: 4, curveSegments: 12 }), 0.6);
  front.add(mesh(ext(frame, 1.8, 0.7), M.white, 0, 0, -1.4), mesh(rbox(27, 17.6, 2.6, 1), M.black, 0, 0, -0.6));
  const cv = document.createElement('canvas'); cv.width = 960; cv.height = 600; const tex = new THREE.CanvasTexture(cv); tex.anisotropy = 8; tex.colorSpace = THREE.SRGBColorSpace;
  front.add(mesh(new THREE.PlaneGeometry(24.4, 15.25), M.std(0x101418, 0.28, 0, { emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.95 }), 0, 0, 0.74));
  front.add(mesh(cord([[-15, 7, 0], [-15.4, 12.6, 0.2], [-12.4, 15.6, 0.6], [-6, 16.4, 0.9], [0, 16.5, 1], [6, 16.4, 0.9], [12.4, 15.6, 0.6], [15.4, 12.6, 0.2], [15, 7, 0]], 1.25, false, 90), M.white));
  front.add(mesh(cord([[-17.6, -4, 0], [-17.9, -10.6, 0.4], [-15, -14, 0.9], [-7, -14.6, 1.3], [0, -14.7, 1.4], [7, -14.6, 1.3], [15, -14, 0.9], [17.9, -10.6, 0.4], [17.6, -4, 0]], 1.3, false, 90), M.white));
  front.add(mesh(rbox(17, 0.9, 1.4, 0.4), M.glow(0x5cf08a, 1.5), 0, 10.6, -0.2));
  for (const s of [-1, 1]) { front.add(mesh(rbox(5.4, 14.6, 2.6, 1.3), M.white, s * 17.2, 1.4, -0.3)); for (let i = 0; i < 3; i++) front.add(mesh(cyl(1.5, 1.5, 0.5, 'z', 28), M.pale, s * 17.4, 5.4 - i * 4.2, 1.1), mesh(new THREE.TorusGeometry(1.5, 0.14, 8, 28), M.grey, s * 17.4, 5.4 - i * 4.2, 1.35)); }
  // the port and the collimator box: the box, with its keys and knobs, turns on the port about the
  // central ray (the shell's y axis); the housing above it stays put
  shell.add(mesh(cyl(8.6, 9.2, 1.8, 'y', 48), M.dark, 0, -8, 0)); const coll = new THREE.Group(); shell.add(coll);
  coll.add(mesh(rbox(27, 10.6, 25, 1.6, 4), M.white, 0, -14.2, 0), mesh(rbox(25.4, 0.8, 23.4, 0.3), M.pale, 0, -8.8, 0), mesh(post(27.1, 25.1, 0.35, 1.6, 0.06), M.pale, 0, -18, 0));
  const lcd = document.createElement('canvas'); lcd.width = 512; lcd.height = 64; const ltex = new THREE.CanvasTexture(lcd); ltex.anisotropy = 8; ltex.colorSpace = THREE.SRGBColorSpace;
  coll.add(mesh(rbox(16.4, 2.7, 0.6, 0.3), M.dark, 0, -11.2, 12.4), mesh(new THREE.PlaneGeometry(15.4, 1.93), M.std(0x05080c, 0.3, 0, { emissive: 0xffffff, emissiveMap: ltex, emissiveIntensity: 0.9 }), 0, -11.2, 12.74));
  for (const x of [-6.6, -2.2, 2.2, 6.6]) coll.add(mesh(cyl(0.85, 0.85, 0.5, 'z', 22), M.grey, x, -13.9, 12.6));
  for (const s of [-1, 1]) coll.add(mesh(cyl(1.75, 1.95, 1.9, 'z', 32), M.grey, s * 8.2, -16.7, 13.2), mesh(rbox(0.4, 2.4, 0.4, 0.1), M.white, s * 8.2, -16.7, 14.2));
  coll.add(mesh(cyl(1.1, 1.1, 0.7, 'z', 28), M.dark, 0, -16.7, 12.7));
  // underneath: the window the light comes through, and the rails that hold a filter
  coll.add(mesh(new THREE.BoxGeometry(13, 0.3, 13), M.black, 0, -19.5, 0)); for (const s of [-1, 1]) coll.add(mesh(rbox(1.7, 1.5, 22, 0.4), M.grey, s * 10, -20, 0), mesh(rbox(1.7, 1.5, 3, 0.4), M.grey, s * 10, -20, 11.6));
  const head = { cv, tex, lcd, ltex, last: '', mount, coll, shell, ports }; drawTubeScreen(head); return head;
}
/* What the touchscreen and the collimator's strip read. side: the head hangs on its side (a level beam),
   1 or -1 for which: the page is laid out tall and turned to stay upright. */
export function drawTubeScreen(head, { proj = 'Chest AP', part = 'Radiography', place = 'Table', kv = 80, mas = 10, fx = 25, fz = 30, sid = 100, rot = '0°', angle = '0°', ready = 'Ready', side = 0 } = {}) {
  const c = head.cv.getContext('2d'), W = side ? 600 : 960, H = side ? 960 : 600, LAB = '#8ea3b1';
  const t = (s, x, y, px, col, al = 'left', w = 600, most) => { c.font = `${w} ${px}px ${FONT}`; c.fillStyle = col; c.textAlign = al; c.fillText(s, x, y, most); };
  const box = (x, y, w, h, col = '#1a2229') => { c.fillStyle = col; c.beginPath(); c.roundRect(x, y, w, h, 10); c.fill(); };
  const row = (label, v, x, y, w, px, col = '#fff') => { t(label, x + 24, y, 30, LAB); t(v, x + w - 22, y + 4, px, col, 'right', 700, w - 48 - label.length * 14); };
  c.setTransform(1, 0, 0, 1, 0, 0); if (side) { c.translate(480, 300); c.rotate(side * Math.PI / 2); c.translate(-300, -480); }
  c.fillStyle = '#12181e'; c.fillRect(0, 0, W, H); c.fillStyle = '#1d262e'; c.fillRect(0, 0, W, 84); t(part, 30, 36, 26, LAB); t(proj, 30, 72, 38, '#f4fafd', 'left', 700, W - 200); c.fillStyle = '#2fcf78'; c.beginPath(); c.arc(W - 128, 44, 9, 0, 7); c.fill(); t(ready, W - 108, 55, 32, '#bfeed2');
  // the technique, the geometry, the set-up in use, and the keys
  const tech = side ? [24, 104, 552, 206] : [24, 104, 400, 252], geo = side ? [24, 330, 552, 252] : [444, 104, 492, 252];
  box(...tech); if (side) { t('kV', 48, 150, 32, LAB); t(kv, 286, 270, 96, '#fff', 'right', 700); c.fillStyle = '#2a353e'; c.fillRect(300, 128, 2, 158); t('mAs', 324, 150, 32, LAB); t(mas, 554, 270, 96, '#fff', 'right', 700, 220); }
  else { t('kV', 48, 158, 32, LAB); t(kv, 400, 172, 84, '#fff', 'right', 700); c.fillStyle = '#2a353e'; c.fillRect(48, 226, 352, 2); t('mAs', 48, 290, 32, LAB); t(mas, 400, 312, 84, '#fff', 'right', 700); }
  const [gx, gy, gw, gh] = geo; box(gx, gy, gw, gh); t('Field', gx + 24, gy + 50, 30, LAB); t(`${fx} × ${fz}`, gx + gw - 72, gy + 66, 72, '#ffd873', 'right', 700); t('cm', gx + gw - 22, gy + 66, 30, LAB, 'right'); c.fillStyle = '#2a353e'; c.fillRect(gx + 24, gy + 100, gw - 48, 2);
  row('SID', `${sid} cm`, gx, gy + 150, gw, 46); row('Tube angle', angle, gx, gy + 222, gw, 46);
  const kw = side ? 176 : 142, y1 = side ? 602 : 384; ['Wall', 'Table', 'Detector'].forEach((n, i) => { const on = n === place, x = 24 + i * (kw + 12); box(x, y1, kw, 84, on ? '#1f78d0' : '#232d35'); t(n, x + kw / 2, y1 + 54, 34, on ? '#fff' : '#a9b8c2', 'center', on ? 700 : 600); });
  const cb = side ? [24, 706, 552, 74] : [496, 384, 440, 84]; box(...cb); row('Collimator', rot, cb[0], cb[1] + cb[3] / 2 + 11, cb[2], 42);
  for (let i = 0; i < 6; i++) {
    const w = side ? 176 : 142, h = side ? 66 : 82, x = 24 + (side ? i % 3 : i) * (w + 12), y = side ? 800 + (i > 2 ? 78 : 0) : 494; box(x, y, w, h); c.save(); c.translate(x + w / 2, y + h / 2); c.strokeStyle = '#9fb4c1'; c.lineWidth = 5; c.beginPath(); // (a field, the light, the grid, a turn, up and down, the lock)
    if (i === 0) c.rect(-22, -18, 44, 36); if (i === 1) { c.arc(0, 0, 10, 0, 7); for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4; c.moveTo(16 * Math.cos(a), 16 * Math.sin(a)); c.lineTo(25 * Math.cos(a), 25 * Math.sin(a)); } }
    if (i === 2) for (let k = -2; k < 3; k++) { c.moveTo(k * 10, -20); c.lineTo(k * 10, 20); } if (i === 3) { c.arc(0, 0, 19, -2.4, 2.2); c.moveTo(-26, -4); c.lineTo(-14, -14); c.lineTo(-6, 0); } if (i === 4) { c.moveTo(-14, -6); c.lineTo(0, -22); c.lineTo(14, -6); c.moveTo(-14, 6); c.lineTo(0, 22); c.lineTo(14, 6); } if (i === 5) { c.rect(-17, -3, 34, 23); c.moveTo(-10, -3); c.arc(0, -8, 10, Math.PI, 0); c.lineTo(10, -3); }
    c.stroke(); c.restore();
  }
  head.tex.needsUpdate = true;
  const s = head.lcd.getContext('2d'); s.fillStyle = '#1c50b4'; s.fillRect(0, 0, 512, 64); s.font = '600 40px "IBM Plex Mono", monospace'; s.fillStyle = '#eaf3ff'; s.textAlign = 'left'; s.fillText(`${fx}x${fz}`, 16, 46); s.textAlign = 'right'; s.fillText(`SID ${sid}`, 496, 46); head.ltex.needsUpdate = true;
}

/* ---------------------------------------------------------------- the foam under a turned plate
   A block from the tabletop up to the free detector's underside, or to a patient who lies above it. */
function buildFoam(M) {
  const g = new THREE.BufferGeometry(), pos = new Float32Array(72), o = new THREE.Mesh(g, M.std(0x5d86a6, 0.92)), F = [[4, 5, 6, 7], [3, 2, 1, 0], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]], idx = []; F.forEach((_, f) => idx.push(f * 4, f * 4 + 1, f * 4 + 2, f * 4, f * 4 + 2, f * 4 + 3));
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setIndex(idx); o.castShadow = o.receiveShadow = true; o.frustumCulled = false; o.visible = false;
  // P: the four corners of what lies on it, [x, y, z] going round anticlockwise from above; y: the tabletop
  const fit = (P, y) => { o.visible = !!P && P.some((p) => p[1] - y > 0.5); if (!o.visible) return; const C = [...P.map((p) => [p[0], y, p[2]]), ...P.map((p) => [p[0], Math.max(y + 0.05, p[1]), p[2]])]; F.forEach((f, i) => f.forEach((v, j) => pos.set(C[v], (i * 4 + j) * 3))); g.attributes.position.needsUpdate = true; g.computeVertexNormals(); };
  return { o, fit };
}

/* ---------------------------------------------------------------- the room */
export function buildRoom(scene, { aecCells }) {
  const M = mats(), group = new THREE.Group(); group.name = 'xrayRoom'; scene.add(group);
  const table = buildTable(M), stand = buildStand(M, aecCells), hang = buildSuspension(M), stool = buildStool(M), foam = buildFoam(M), pad = buildFoam(M);
  const floor = mesh(new THREE.CircleGeometry(420, 64).rotateX(-Math.PI / 2), M.std(0x1b2027, 0.95)); floor.receiveShadow = true;    // (until the room's own is in)
  group.add(table.g, stand.g, hang.g, stool, foam.o, pad.o, floor); for (const o of [table.g, stand.g, hang.g, stool, floor]) o.visible = false;
  const v = V(), q = new THREE.Quaternion(), local = (p) => group.worldToLocal(v.set(...p)).toArray(); let L = null;
  /* The room round the physics frame for a set-up (core/xrayRoom.js layRoom). */
  const lay = (kind, o) => {
    L = layRoom(kind, o); group.position.set(...L.at); group.rotation.y = L.quarter ? -Math.PI / 2 : 0; group.updateMatrixWorld(true); table.setTop(L.top);
    // the stool: beside the flat bucky, half past 4 with the stand at 12; else out of the way
    const s = L.quarter ? local([-48, 0, 48]) : [ROOM.x0 + 40, 0, 172]; stool.position.set(s[0], 0, s[2]); return L;
  };
  // the bucky's receptor: its middle and the way it faces, in the world (none: parked upright)
  const poseStand = (c, n) => { if (!c) return stand.pose([STAND.x, 130, STAND.z + STAND.upright], [0, 0, 1], false); const N = v.set(...n).applyQuaternion(group.getWorldQuaternion(q).invert()).toArray(); stand.pose(local(c), N, L.quarter); };
  // (what lies on the tabletop keeps to it: an arm reaches past the foot end, the foam under it does not)
  const onTop = ([x, y, z]) => [Math.max(3 - TOP.w / 2, Math.min(TOP.w / 2 - 3, x)), y, Math.max(3 - TOP.l / 2, Math.min(TOP.l / 2 - 3, z))];
  const under = (f, P) => f.fit(P && P.map(local).map(onTop), L.top);
  lay('table');
  return { group, lay, table: table.g, deck: table.deck, tray: table.tray, stand: stand.g, poseStand, setWallSid: stand.setSid, stool, column: hang.g, over: hang.over, placeColumn: hang.place, floor, foam: (P) => under(foam, P), pad: (P) => under(pad, P) };
}
export { PLATE };
