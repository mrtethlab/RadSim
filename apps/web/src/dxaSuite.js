/* ============================================================================
   THE DENSITOMETRY ROOM: the walls, the light and the furniture round the table
   ============================================================================
   A room of about 4.2 x 5.4 m round the densitometer (dxaRoom.js). The beam is weak and narrow, so there
   is no lead-glass booth: the operator's desk stands in the room at the table's foot end, its monitor
   showing the study being scanned. Along the wall behind the arm are the rack the knee block and the foot
   holder come from, a wall chart and the scale the patient is measured on; at the head end a hand basin
   and, in the corner by the scale, a changing cubicle; a window with blinds on the right; a chair that comes to the table for a
   forearm; an X-RAY ON lamp over the door.

   Frame, as dxa.js: cm, the pad's surface at y = 0, the table along z (+z the head end), the arm's pillar
   on the -x side, the floor at LOONAR.FLOOR. The walls are seen only from inside, and what hangs on a wall
   (or from the ceiling) is hidden with it; so is the cubicle's curtain, from behind it. Loaded when densitometry is opened (dxa.js). */
import * as THREE from 'three';
import { environment, dress } from './studio.js';
export { dress };
import { rbox, cord, sheet } from './anim/kit/form.js';
import { mesh, cyl, canvasTex, decal, slab, lathe } from './solids.js';
import { LOONAR, buildBlock, buildHolder } from './dxaRoom.js';

const FLOOR = LOONAR.FLOOR;
export const ROOM = { x0: -168, x1: 252, z0: -306, z1: 236, top: FLOOR + 262 };
// the monitor's picture, in its own pixels
export const SCREEN = { W: 768, H: 480 };
const FONT = '"Barlow Condensed", Arial, sans-serif';

function mats(renderer) {
  const e = { envMap: environment(renderer), envMapIntensity: 0.45 };
  const std = (color, roughness = 0.5, metalness = 0, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness, metalness, ...e, ...extra });
  return { std, white: std(0xeceff0, 0.42), grey: std(0x99a2a9, 0.5, 0.05), greyD: std(0x4c565e, 0.5, 0.1), dark: std(0x22272c, 0.45), steel: std(0xc6ccd1, 0.28, 0.8, { envMapIntensity: 0.9 }),
    frame: std(0x8b959c, 0.4, 0.5), wood: std(0xb99c78, 0.5), woodD: std(0x94775a, 0.55), black: std(0x17191c, 0.6), cloth: std(0x4f7f86, 0.9), };
}
const panel = (draw, w, h, px = 512, extra = {}) => decal(canvasTex(px, Math.round(px * h / w), draw), w, h, { transparent: false, ...extra });

/* ---------------------------------------------------------------- the furniture */
/* A plain chair with arms, facing +z, its feet at y 0. */
function buildChair(M) {
  const g = new THREE.Group();
  g.add(mesh(rbox(47, 6, 46, 2.6), M.cloth, 0, 45, 1), mesh(rbox(45, 38, 5, 2.4).rotateX(-0.12), M.cloth, 0, 73, -22));
  for (const s of [-1, 1]) {
    g.add(mesh(cord([[s * 24, 1, 21], [s * 24, 42, 21], [s * 24, 62, 19], [s * 24, 65, 14], [s * 24, 65, -14], [s * 24, 62, -20], [s * 24, 40, -21], [s * 24, 1, -25]], 1.3, false, 90), M.steel), mesh(rbox(5, 2.4, 30, 1.1), M.woodD, s * 24, 66.4, 0));
    for (const z of [21, -25]) g.add(mesh(cyl(1.9, 2.1, 1.6, 'y', 18), M.black, s * 24, 0.8, z));
  }
  g.add(mesh(cyl(1.1, 1.1, 48, 'x', 16), M.steel, 0, 40, 18), mesh(cyl(1.1, 1.1, 48, 'x', 16), M.steel, 0, 40, -18));
  return g;
}
/* The operator's chair: a gas column on five casters, facing +z. */
function buildSeat(M) {
  const g = new THREE.Group();
  for (let i = 0; i < 5; i++) { const q = new THREE.Group(); q.rotation.y = i / 5 * 2 * Math.PI; g.add(q); q.add(mesh(slab([[2, 11, 1], [30, 7.6, 1.4], [30, 5.4, 1], [2, 6.4, 1]], 5, 1).rotateY(-Math.PI / 2), M.dark), mesh(cyl(2.7, 2.7, 4.4, 'x', 22), M.black, 0, 2.7, 28.6)); }
  g.add(mesh(cyl(2.6, 3, 34, 'y', 24), M.steel, 0, 26, 0), mesh(rbox(48, 7, 46, 3.4), M.dark, 0, 47, 0), mesh(rbox(9, 34, 2.4, 1), M.greyD, 0, 62, -23.4), mesh(rbox(43, 46, 6, 3).rotateX(-0.1), M.dark, 0, 82, -23));
  return g;
}
/* The step the patient gets onto the table by: two treads on a steel frame. */
function buildStep(M) {
  const g = new THREE.Group();
  for (const [x, y, d] of [[10, 13, 23], [-11, 26, 23]]) g.add(mesh(rbox(d, 2.4, 46, 1), M.greyD, x, y, 0), mesh(rbox(d - 3, 0.4, 43, 0.2), M.black, x, y + 1.3, 0));
  for (const z of [-21, 21]) for (const [x, y] of [[20, 13], [-2, 26], [-21, 26]]) g.add(mesh(cyl(1.2, 1.2, y, 'y', 16), M.steel, x, y / 2, z));
  return g;
}
/* The scale with its height rod, facing +z. */
function buildScale(M) {
  const g = new THREE.Group();
  g.add(mesh(rbox(38, 6, 42, 2), M.white, 0, 3.4, 6), mesh(rbox(33, 0.6, 35, 0.3), M.dark, 0, 6.6, 7), mesh(rbox(7, 124, 5, 1.8), M.white, 0, 66, -15), mesh(rbox(3, 92, 1.4, 0.5), M.steel, 0, 160, -13.4));
  const read = panel((c, w, h) => { c.fillStyle = '#20292e'; c.fillRect(0, 0, w, h); c.fillStyle = '#9fd8b0'; c.font = `700 ${h * 0.62}px ${FONT}`; c.textAlign = 'right'; c.textBaseline = 'middle'; c.fillText('0.0', w * 0.72, h * 0.54); c.font = `600 ${h * 0.34}px ${FONT}`; c.fillText('kg', w * 0.92, h * 0.62); }, 17, 6.4, 256);
  const head = new THREE.Group(); head.position.set(0, 130, -11); head.rotation.x = -0.42; g.add(head); head.add(mesh(rbox(24, 13, 4.4, 1.8), M.white), read); read.position.set(0, 1.4, 2.32);
  g.add(mesh(rbox(9, 5, 5, 1.4), M.greyD, 0, 176, -12.4), mesh(rbox(5, 1.4, 27, 0.6), M.steel, 0, 174, 2));
  return g;
}
/* The rack the positioning aids are kept on, against a wall at its back (z 0), 124 wide: two shelves between
   ends. The knee block and the foot holder leave their places when they are put on the table. */
function buildRack(M) {
  const g = new THREE.Group(), W = 124, D = 43;
  for (const s of [-1, 1]) g.add(mesh(rbox(2.6, 112, D, 0.8), M.white, s * (W / 2 - 1.3), 56, D / 2 + 0.4));
  for (const y of [6, 58, 110.8]) g.add(mesh(rbox(W - 5.4, 2.6, D, 0.6), M.wood, 0, y, D / 2 + 0.4));
  g.add(mesh(rbox(W - 5.4, 106, 1.2, 0.4), M.std(0xd9ddde, 0.6), 0, 58, 1));
  const block = buildBlock(), holder = buildHolder(); block.position.set(-30, 7.4, D / 2 + 1); holder.position.set(33, 7.4, D / 2 + 1); g.add(block, holder);
  // folded sheets and gowns, the pillow, gloves
  for (const [x, w, cs] of [[-42, 30, [0xe9ecee, 0xdfe6e8, 0xe9ecee, 0xdfe6e8]], [-6, 30, [0x9fc3c9, 0x8fb6bd, 0x9fc3c9]]]) cs.forEach((c, i) => g.add(mesh(rbox(w, 5.4, 31, 2.4), M.std(c, 0.92), x + (i % 2) * 0.8, 62.4 + i * 5.5, D / 2)));
  g.add(mesh(rbox(39, 13, 30, 6), M.std(0xeef1f3, 0.9), 35, 66.4, D / 2));
  [0x6f9fc4, 0x7bb08e, 0x6f9fc4].forEach((c, i) => { const x = -44 + i * 15; g.add(mesh(rbox(12.6, 7.6, 23, 0.8), M.std(c, 0.7), x, 116.2, D / 2), mesh(rbox(6, 0.6, 12, 0.3), M.std(0xf2f4f5, 0.9), x, 120, D / 2)); });
  // the spine phantom scanned each morning: an aluminium spine in a block of clear plastic
  const ph = new THREE.Group(); ph.position.set(32, 112.2, D / 2); g.add(ph); const alu = M.std(0xb9bec2, 0.35, 0.7);
  for (let i = 0; i < 4; i++) ph.add(mesh(rbox(4.6 + i * 0.25, 2.6, 3, 0.4), alu, -6.6 + i * 4.4, 5, 0).rotateY(Math.PI / 2));
  ph.add(mesh(rbox(23, 9, 15, 0.8), new THREE.MeshPhysicalMaterial({ color: 0xeaf4f8, roughness: 0.12, transparent: true, opacity: 0.34, depthWrite: false, envMap: M.white.envMap, envMapIntensity: 0.8 }), 0, 4.6, 0));
  return { group: g, block, holder };
}
/* The operator's desk against a wall at its back (z 0), its front +z: a worktop on drawers, the monitor,
   keyboard and mouse, the printer. */
function buildDesk(M, screen) {
  const g = new THREE.Group(), W = 176, D = 72, Y = 74;
  g.add(mesh(rbox(W, 3.4, D, 1.2), M.wood, 0, Y - 1.7, D / 2 + 1), mesh(rbox(W - 12, 42, 1.8, 0.5), M.white, 0, Y - 26, 5), mesh(rbox(3, Y - 3, D - 8, 0.8), M.white, -W / 2 + 6, (Y - 3) / 2, D / 2));
  g.add(mesh(rbox(44, Y - 4, D - 8, 1), M.white, W / 2 - 26, (Y - 4) / 2, D / 2)); for (let i = 0; i < 3; i++) g.add(mesh(rbox(40, 20, 1.4, 0.6), M.std(0xdfe3e5, 0.45), W / 2 - 26, 13.6 + i * 22, D - 3.6), mesh(rbox(15, 1.4, 2, 0.6), M.steel, W / 2 - 26, 19 + i * 22, D - 2.4));
  const tex = new THREE.CanvasTexture(screen); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  const mon = new THREE.Group(); mon.position.set(-20, Y, 26); mon.rotation.y = -0.2; g.add(mon);
  mon.add(mesh(cyl(12, 13, 1.4, 'y', 40), M.dark, 0, 0.7, 0), mesh(rbox(5, 20, 2.6, 1), M.dark, 0, 11, -3), mesh(rbox(62, 40, 3.4, 1.2), M.dark, 0, 35, 0));
  const scr = decal(tex, 58.4, 36.5, { transparent: false }); scr.position.set(0, 35.4, 1.76); mon.add(scr);
  g.add(mesh(rbox(44, 1.8, 14, 0.7), M.dark, -16, Y + 0.9, 53), mesh(rbox(41, 0.6, 11.6, 0.3), M.greyD, -16, Y + 1.9, 53), mesh(rbox(6, 3, 10, 1.4), M.dark, 14, Y + 1.4, 54));
  // the printer, a report in its tray; the patient's folder
  g.add(mesh(rbox(42, 23, 36, 2.4), M.white, 60, Y + 11.6, 26), mesh(rbox(34, 3, 26, 0.8), M.greyD, 60, Y + 21.6, 28), mesh(rbox(12, 0.6, 5, 0.2), M.dark, 72, Y + 23.2, 40));
  const sheetOf = (x, y, z, ry) => { const p = panel((c, w, h) => { c.fillStyle = '#fbfcfc'; c.fillRect(0, 0, w, h); c.fillStyle = '#2f5f78'; c.fillRect(w * 0.08, h * 0.05, w * 0.5, h * 0.035); c.fillStyle = '#15191c'; c.fillRect(w * 0.08, h * 0.14, w * 0.34, h * 0.32); c.fillStyle = '#c9d2d6'; for (let i = 0; i < 5; i++) c.fillRect(w * 0.48, h * (0.15 + i * 0.06), w * 0.42, h * 0.022); c.fillStyle = '#d9e5dc'; c.fillRect(w * 0.08, h * 0.54, w * 0.82, h * 0.09); c.fillStyle = '#eee3c2'; c.fillRect(w * 0.08, h * 0.63, w * 0.82, h * 0.08); c.fillStyle = '#ecccc4'; c.fillRect(w * 0.08, h * 0.71, w * 0.82, h * 0.09); }, 20, 27, 256); p.rotation.set(-Math.PI / 2, 0, ry); p.position.set(x, y, z); return p; };
  g.add(mesh(rbox(23, 0.8, 31, 0.3), M.std(0x3f7fa6, 0.6), -62, Y + 0.4, 46), sheetOf(-61, Y + 0.92, 46, 0.06), sheetOf(60, Y + 23.3, 27, 0));
  return { group: g, tex };
}

/* ---------------------------------------------------------------- the room */
export function buildSuite(renderer, { screen, frame } = {}) {
  const M = mats(renderer), g = new THREE.Group(), { x0, x1, z0, z1, top } = ROOM, W = x1 - x0, D = z1 - z0, H = top - FLOOR, xm = (x0 + x1) / 2, zm = (z0 + z1) / 2, ym = (top + FLOOR) / 2, env = { envMap: environment(renderer), envMapIntensity: 0.28 }; g.name = 'dxaSuite';
  let s = 11; const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  // the floor: vinyl planks of pale oak, laid along the table
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, D).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ roughness: 0.5, metalness: 0.02, ...env, map: canvasTex(1260, Math.round(1260 * D / W), (c, w, h) => {
    const k = w / W, pw = 18 * k, pl = 128 * k; for (let i = 0; i * pw < w; i++) for (let y = -rnd() * pl; y < h; y += pl) {
      const t = rnd(); c.fillStyle = `rgb(${158 + 20 * t | 0},${138 + 18 * t | 0},${114 + 16 * t | 0})`; c.fillRect(i * pw, y, pw, pl); c.strokeStyle = `rgba(96,74,52,${0.1 + 0.08 * rnd()})`; c.lineWidth = 1.3;
      for (let q = 0; q < 4; q++) { const x = (i + 0.1 + 0.8 * rnd()) * pw; c.beginPath(); c.moveTo(x, y); c.bezierCurveTo(x + 9 * (rnd() - 0.5), y + pl * 0.3, x + 9 * (rnd() - 0.5), y + pl * 0.7, x + 3 * (rnd() - 0.5), y + pl); c.stroke(); }
      c.fillStyle = 'rgba(70,54,40,.42)'; c.fillRect(i * pw, y, 1.6, pl); c.fillRect(i * pw, y, pw, 1.6); }
  }) })); floor.position.set(xm, FLOOR, zm); floor.receiveShadow = true; g.add(floor);
  // the walls: warm white, the one behind the arm a soft green, a skirting
  const walls = [], wall = (w, x, z, ry, color) => {
    const q = new THREE.Group(); q.position.set(x, 0, z); q.rotation.y = ry; const m = new THREE.Mesh(new THREE.PlaneGeometry(w, H), new THREE.MeshStandardMaterial({ color, roughness: 0.85, ...env })); m.position.y = ym; m.receiveShadow = true; const at = new THREE.Group(); q.add(m, at); g.add(q);
    at.add(mesh(rbox(w, 9, 1.8, 0.7), M.white, 0, FLOOR + 4.5, 0.6)); walls.push({ at, p: [x, z], n: [Math.sin(ry), Math.cos(ry)] }); return at;
  };
  // foot: behind the feet; side: behind the arm; window: across the table; head: behind the head.
  // Each has its own x along it, given by where a thing stands in the room
  const foot = wall(W, xm, z0, 0, 0xe4e3dc), side = wall(D, x0, zm, Math.PI / 2, 0xa9bdb1), win = wall(D, x1, zm, -Math.PI / 2, 0xe4e3dc), head = wall(W, xm, z1, Math.PI, 0xe4e3dc);
  const onFoot = (x) => x - xm, onSide = (z) => zm - z, onWin = (z) => z - zm, onHead = (x) => xm - x;

  // ---- the foot end: the door with its lamp and sign, and the operator's desk
  const lamps = [];
  { const x = onFoot(-88), w = 102, h = 206; foot.add(mesh(rbox(w + 16, h + 8, 5, 1.2), M.frame, x, FLOOR + (h + 8) / 2, 1.6), mesh(rbox(w, h, 4.4, 0.7), M.wood, x, FLOOR + h / 2, 2.6), mesh(rbox(w - 14, 22, 0.8, 0.4), M.steel, x, FLOOR + 13, 5), mesh(cyl(1.1, 1.1, 13, 'x', 18), M.steel, x + 38, FLOOR + 102, 8.6), mesh(cyl(1.1, 1.1, 5, 'z', 18), M.steel, x + 43.6, FLOOR + 102, 6.4));
    const y = FLOOR + 229; foot.add(mesh(rbox(48, 14, 6, 1.5), M.dark, x, y, 2.8)); const draw = (on) => (c, cw, ch) => { c.fillStyle = on ? '#d3241c' : '#371614'; c.fillRect(0, 0, cw, ch); c.fillStyle = on ? '#fff' : '#7d4e4a'; c.font = `800 ${ch * 0.66}px ${FONT}`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('X-RAY ON', cw / 2, ch * 0.55); };
    lamps.push([false, true].map((on) => { const p = panel(draw(on), 44, 10.4); p.position.set(x, y, 5.92); p.visible = !on; foot.add(p); return p; }));
    const sx = onFoot(-6), sign = panel((c, cw, ch) => { c.fillStyle = '#f4d23c'; c.fillRect(0, 0, cw, ch); c.fillStyle = '#1d1d1d'; c.save(); c.translate(cw / 2, ch * 0.4); for (let i = 0; i < 3; i++) { c.beginPath(); c.moveTo(0, 0); c.arc(0, 0, cw * 0.33, (-120 + i * 120) * Math.PI / 180, (-60 + i * 120) * Math.PI / 180); c.closePath(); c.fill(); } c.fillStyle = '#f4d23c'; c.beginPath(); c.arc(0, 0, cw * 0.095, 0, 7); c.fill(); c.fillStyle = '#1d1d1d'; c.beginPath(); c.arc(0, 0, cw * 0.06, 0, 7); c.fill(); c.restore(); c.font = `800 ${cw * 0.13}px ${FONT}`; c.textAlign = 'center'; c.fillText('CAUTION', cw / 2, ch * 0.8); c.font = `700 ${cw * 0.1}px ${FONT}`; c.fillText('X-RAYS', cw / 2, ch * 0.92); }, 20, 24, 320); sign.position.set(sx, FLOOR + 158, 1.4); foot.add(mesh(rbox(22, 26, 1, 0.4), M.white, sx, FLOOR + 158, 0.7), sign);
    foot.add(mesh(rbox(13, 22, 9, 2), M.white, sx, FLOOR + 118, 4.6), mesh(rbox(9, 5, 1, 0.5), M.std(0x5aa6c8, 0.4), sx, FLOOR + 112, 9.4)); }            // the hand gel
  const desk = buildDesk(M, screen); desk.group.position.set(150, FLOOR, z0 + 2); g.add(desk.group);
  const seat = buildSeat(M); seat.position.set(126, FLOOR, z0 + 112); seat.rotation.y = Math.PI - 0.5; g.add(seat);

  // ---- the arm's side: the rack, the wall chart, the scale
  const rack = buildRack(M); rack.group.position.set(onSide(-146), FLOOR, 1); side.add(rack.group);
  { const w = 84, h = 108, x = onSide(-34), y = FLOOR + 158, chart = panel((c, cw, ch) => {
      c.fillStyle = '#f3efe4'; c.fillRect(0, 0, cw, ch); c.fillStyle = '#2f5f78'; c.fillRect(0, 0, cw, ch * 0.085); c.fillStyle = '#fff'; c.font = `700 ${ch * 0.05}px ${FONT}`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('LUMBAR SPINE AND HIP', cw / 2, ch * 0.045);
      const bone = '#e2cfa8', edge = '#8a6f48', lab = (t, X, Y) => { c.fillStyle = '#2b3338'; c.font = `700 ${ch * 0.036}px ${FONT}`; c.fillText(t, X, Y); }; c.lineWidth = 3; c.strokeStyle = edge;
      // the spine, T12 to L5, on the left
      const X = cw * 0.34; ['T12', 'L1', 'L2', 'L3', 'L4', 'L5'].forEach((t, i) => { const y0 = ch * (0.13 + i * 0.112), hw = cw * (0.075 + i * 0.006), vh = ch * 0.082; c.fillStyle = bone;
        for (const q of [-1, 1]) { c.beginPath(); c.ellipse(X + q * hw * 1.5, y0 + vh * 0.42, hw * 0.75, vh * 0.17, q * -0.12, 0, 7); c.fill(); c.stroke(); }
        c.beginPath(); c.moveTo(X - hw, y0); c.quadraticCurveTo(X, y0 + 5, X + hw, y0); c.quadraticCurveTo(X + hw * 0.84, y0 + vh / 2, X + hw * 1.04, y0 + vh); c.quadraticCurveTo(X, y0 + vh - 5, X - hw * 1.04, y0 + vh); c.quadraticCurveTo(X - hw * 0.84, y0 + vh / 2, X - hw, y0); c.fill(); c.stroke();
        c.beginPath(); c.ellipse(X, y0 + vh * 0.62, hw * 0.16, vh * 0.36, 0, 0, 7); c.stroke(); lab(t, cw * 0.065, y0 + vh / 2); });
      c.fillStyle = bone; c.beginPath(); c.moveTo(X - cw * 0.13, ch * 0.81); c.quadraticCurveTo(X, ch * 0.79, X + cw * 0.13, ch * 0.81); c.lineTo(X + cw * 0.05, ch * 0.95); c.lineTo(X - cw * 0.05, ch * 0.95); c.closePath(); c.fill(); c.stroke(); lab('S1', cw * 0.065, ch * 0.85);
      // the top of a femur, on the right
      c.save(); c.translate(cw * 0.79, ch * 0.45); const u = cw * 0.0092; c.beginPath(); c.moveTo(-3 * u, 33 * u); c.bezierCurveTo(-3 * u, 20 * u, -6 * u, 12 * u, -8 * u, 7 * u); c.bezierCurveTo(-10 * u, 4 * u, -14 * u, 1 * u, -15 * u, -1 * u); c.arc(-15 * u, -9 * u, 7.4 * u, 1.9, 5.7); c.bezierCurveTo(-6 * u, -10 * u, -2 * u, -9 * u, 1 * u, -10 * u); c.bezierCurveTo(4 * u, -15 * u, 10 * u, -12 * u, 10 * u, -5 * u); c.bezierCurveTo(10 * u, 3 * u, 6 * u, 8 * u, 6 * u, 33 * u); c.closePath(); c.fillStyle = bone; c.fill(); c.stroke(); c.restore();
      lab('Head', cw * 0.65, ch * 0.295); lab('Neck', cw * 0.68, ch * 0.53); lab('Greater', cw * 0.87, ch * 0.265); lab('trochanter', cw * 0.87, ch * 0.3); lab('Shaft', cw * 0.91, ch * 0.64);
    }, w, h, 900); chart.position.set(x, y, 1.5); side.add(mesh(rbox(w + 4, h + 4, 1.4, 0.4), M.frame, x, y, 0.6), chart); }
  const scale = buildScale(M); scale.position.set(onSide(74), FLOOR, 26); side.add(scale);

  // ---- the window across the table, its blinds half open
  { const w = 214, h = 122, x = onWin(-70), y = FLOOR + 156, view = panel((c, cw, ch) => {
      const l = c.createLinearGradient(0, 0, 0, ch); l.addColorStop(0, '#9cc6e4'); l.addColorStop(0.62, '#dbeaf2'); l.addColorStop(1, '#cfd9cf'); c.fillStyle = l; c.fillRect(0, 0, cw, ch);
      for (let i = 0; i < 26; i++) { const X = rnd() * cw, r = ch * (0.08 + 0.12 * rnd()); c.fillStyle = `rgba(${112 + 40 * rnd() | 0},${142 + 30 * rnd() | 0},112,.75)`; c.beginPath(); c.arc(X, ch * 0.98, r, 0, 7); c.fill(); }
      for (let q = 0; q < ch; q += ch / 30) { c.fillStyle = 'rgba(246,247,245,.95)'; c.fillRect(0, q, cw, ch / 30 * 0.56); c.fillStyle = 'rgba(120,130,134,.4)'; c.fillRect(0, q + ch / 30 * 0.54, cw, 2); }
      c.fillStyle = 'rgba(236,238,236,1)'; for (const q of [0.08, 0.5, 0.92]) c.fillRect(cw * q, 0, 4, ch);
    }, w, h, 1280); win.add(mesh(rbox(w + 12, h + 12, 6, 1.4), M.white, x, y, 1.2), mesh(rbox(w + 20, 4, 15, 1.2), M.white, x, y - h / 2 - 7, 6)); view.position.set(x, y, 4.4); win.add(view); }
  // the patient's chair: by the window, or at the table for a forearm (sync)
  const chair = buildChair(M); g.add(chair);
  const step = buildStep(M); step.position.set(66, FLOOR, 46); g.add(step);

  // ---- the head end: a basin in a counter with cupboards over it, and the changing cubicle
  { const w = 146, x = onHead(150); head.add(mesh(rbox(w, 82, 54, 1), M.white, x, FLOOR + 45, 28), mesh(rbox(w + 3, 3.4, 58, 1), M.std(0x6d777c, 0.4), x, FLOOR + 87.6, 29), mesh(rbox(w, 58, 32, 1), M.white, x, FLOOR + 176, 17));
    for (let i = 0; i < 4; i++) for (const [y, h, z] of [[FLOOR + 45, 76, 55.4], [FLOOR + 176, 54, 33.4]]) { const X = x - w / 2 + (i + 0.5) * w / 4; head.add(mesh(rbox(w / 4 - 1, h, 1, 0.4), M.std(0xdfe3e5, 0.45), X, y, z), mesh(rbox(1.4, 12, 1.8, 0.6), M.steel, X + (i % 2 ? -1 : 1) * (w / 8 - 4), y + (z > 40 ? 26 : -16), z + 1)); }
    head.add(mesh(rbox(48, 1, 36, 8), M.steel, x + 30, FLOOR + 89.6, 30), mesh(rbox(43, 0.4, 31, 7), M.greyD, x + 30, FLOOR + 90.1, 30), mesh(cord([[x + 30, FLOOR + 89, 8], [x + 30, FLOOR + 112, 8], [x + 30, FLOOR + 118, 14], [x + 30, FLOOR + 115, 24], [x + 30, FLOOR + 110, 26]], 1.3, false, 50), M.steel)); }
  const nook = new THREE.Group(); g.add(nook);
  { // the curtain hangs from a rail round the corner, drawn half back
    const cx = -76, cz = 142, y1 = FLOOR + 204, y0 = FLOOR + 26, cloth = new THREE.MeshStandardMaterial({ color: 0x8fb3b6, roughness: 0.95, side: THREE.DoubleSide, ...env }), hang = (a, b, n) => sheet(n * 10, 6, (u, v) => { const f = Math.sin(u * n * 2 * Math.PI), x = a[0] + (b[0] - a[0]) * u, z = a[1] + (b[1] - a[1]) * u, L = Math.hypot(b[0] - a[0], b[1] - a[1]), k = 3.2 * f * (0.7 + 0.3 * (1 - v)); return [x + (b[1] - a[1]) / L * k, y0 + (y1 - y0) * v, z - (b[0] - a[0]) / L * k]; });
    nook.add(mesh(cord([[cx, y1 + 2, z1], [cx, y1 + 2, cz + 16], [cx - 5, y1 + 2, cz + 5], [cx - 16, y1 + 2, cz], [x0, y1 + 2, cz]], 1, false, 60), M.steel), mesh(hang([cx, z1 - 3], [cx, cz + 14], 8), cloth), mesh(hang([x0 + 3, cz], [cx - 58, cz], 5), cloth));
    head.add(mesh(rbox(64, 4, 34, 1.4), M.wood, onHead(-124), FLOOR + 46, 18), mesh(rbox(58, 44, 3, 0.8), M.white, onHead(-124), FLOOR + 22, 26)); for (const x of [-14, 14]) head.add(mesh(cyl(1, 1, 6, 'z', 14), M.steel, onHead(-124) + x, FLOOR + 168, 3), mesh(rbox(2, 7, 2, 0.8), M.steel, onHead(-124) + x, FLOOR + 166, 6)); }
  for (const [at, x] of [[foot, onFoot(30)], [side, onSide(150)], [win, onWin(90)]]) at.add(mesh(rbox(20, 9, 1.6, 0.8), M.white, x, FLOOR + 38, 0.9));

  // ---- the ceiling: tiles and four light panels
  const over = new THREE.Group(); g.add(over);
  { const c = new THREE.Mesh(new THREE.PlaneGeometry(W, D).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ roughness: 0.95, ...env, map: canvasTex(840, Math.round(840 * D / W), (q, w, h) => { q.fillStyle = '#eeefec'; q.fillRect(0, 0, w, h); q.strokeStyle = 'rgba(120,130,134,.5)'; q.lineWidth = 2; for (let x = 0; x < w; x += 120) { q.beginPath(); q.moveTo(x, 0); q.lineTo(x, h); q.stroke(); } for (let y = 0; y < h; y += 120) { q.beginPath(); q.moveTo(0, y); q.lineTo(w, y); q.stroke(); } }) })); c.position.set(xm, top, zm); over.add(c); }
  for (const x of [-62, 146]) for (const z of [-170, 70]) { const l = new THREE.Mesh(new THREE.PlaneGeometry(58, 118).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xfbfaf4 })); l.position.set(x, top - 1.4, z); over.add(mesh(rbox(63, 2.4, 123, 0.8), M.frame, x, top - 0.6, z), l); }

  // light: soft from the ceiling and the window, one from over the table that casts
  const hemi = new THREE.HemisphereLight(0xfbfaf6, 0x8d877d, 0.62), sun = new THREE.DirectionalLight(0xfffaf0, 0.95); sun.position.set(190, 380, 130); sun.target.position.set(10, -40, -30); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -290, right: 290, top: 290, bottom: -290, near: 20, far: 900 }); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 1.2; sun.shadow.radius = 5; g.add(hemi, sun, sun.target);
  dress(renderer, rack.block, rack.holder);
  g.traverse((o) => { if (o.isMesh && !o.material.isMeshBasicMaterial && o !== floor) { o.receiveShadow = true; if (!o.material.transparent && !o.geometry.type.startsWith('Plane')) o.castShadow = true; } }); over.traverse((o) => { o.castShadow = false; });

  // what hangs on a wall the camera is behind goes with it (and the ceiling, seen from above)
  floor.onBeforeRender = (r, sc, cam) => { const c = cam.matrixWorld.elements; for (const w of walls) w.at.visible = (c[12] - w.p[0]) * w.n[0] + (c[14] - w.p[1]) * w.n[1] > 0; over.visible = c[13] < top - 8; nook.visible = !(c[12] < -66 && c[14] > 132); frame?.(c); };
  /* prop: what is on the table ('block', 'holder' or null); sit: where the patient sits for a forearm,
     { x, z, turn }, or null when they lie on the table */
  function sync({ prop = null, sit = null } = {}) {
    rack.block.visible = prop !== 'block'; rack.holder.visible = prop !== 'holder';
    if (sit) { chair.position.set(sit.x, FLOOR, sit.z); chair.rotation.y = sit.turn; } else { chair.position.set(x1 - 44, FLOOR, 72); chair.rotation.y = -Math.PI / 2; }
    step.visible = !sit;
  }
  sync();
  return { group: g, sync, redraw: () => { desk.tex.needsUpdate = true; }, xray: (on) => { for (const [off, l] of lamps) { off.visible = !on; l.visible = !!on; } } };
}
