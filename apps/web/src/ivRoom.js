/* ============================================================================
   THE TREATMENT ROOM: where the IV is placed (iv.js; loaded with it)
   ============================================================================
   The patient lies on a stretcher under a blanket, in a gown; the arm the app has scanned comes out of the
   gown's sleeve and lies on a padded board at the stretcher's side, the supplies on a stand beside it. Round
   them a room of about 4.6 x 4.2 m: the headwall with its gas outlets, lamp and monitor, a drip stand, a
   counter with a hand basin, the glove boxes and the hand rub by the door, a cubicle curtain, a window.

   The room's own frame, cm: the shoulder at x 0, z 0; +z into the stretcher, from the hand toward the
   heart; +x toward the patient's head; y as the app's (0 the board's top). place() turns it so that this
   holds for whichever arm and way up the site has. The walls are seen only from inside, and what hangs on a
   wall is hidden with it. */
import * as THREE from 'three';
import { environment } from './studio.js';
import { rbox, cord, sheet, smooth } from './anim/kit/form.js';
import { mesh, cyl, canvasTex, decal, slab, lathe } from './solids.js';
import { loadPatient, drape } from './mriModel.js';
import { orient } from './ivKit.js';
import { buildPillow } from './ivArm.js';
import { v3 } from './core/ivGeometry.js';
import { withFloor } from './core/skinField.js';

const FLOOR = -86, ROOM = { x0: -245, x1: 175, z0: -270, z1: 118, top: FLOOR + 262 };
const BED = { x0: -158, x1: 56, z: 20, w: 68, top: -0.6 };          // the mattress
const FONT = '"Barlow Condensed", Arial, sans-serif';
const SHOULDER = [-5, 9.6, 3];                                        // the middle of the patient's own, in the room's frame
const SUN = [0.3, 0.86, -0.3];                                        // the way to the light, in the room's frame

function mats(renderer) {
  const e = { envMap: environment(renderer), envMapIntensity: 0.34 }, std = (color, roughness = 0.5, metalness = 0, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness, metalness, ...e, ...extra });
  return { e, std, white: std(0xeef0f0, 0.42), grey: std(0x9aa3a9, 0.5, 0.05), greyD: std(0x505a62, 0.5, 0.1), dark: std(0x23282d, 0.45), steel: std(0xc6ccd1, 0.28, 0.8, { envMapIntensity: 0.9 }), frame: std(0x8b959c, 0.4, 0.5), wood: std(0xb99c78, 0.5), black: std(0x17191c, 0.6),
    pad: std(0x3c5a78, 0.6), linen: std(0xf1f2f0, 0.93, 0, { side: THREE.DoubleSide }), blanket: std(0xa9c3cf, 0.95, 0, { side: THREE.DoubleSide }), clear: std(0xeaf3f8, 0.12, 0, { transparent: true, opacity: 0.34, depthWrite: false }),
    skin: std(0xc99878, 0.62), gown: std(0x7fa6b8, 0.92, 0, { side: THREE.DoubleSide }), sleeve: std(0x7fa6b8, 0.92, 0, { side: THREE.DoubleSide }), hair: std(0x3a2c22, 0.75), sock: std(0x9fb2bb, 0.95) };
}
// a mesh's mean vertex colour
const tone = (m) => m.userData.tone ||= (() => { const c = m.geometry.attributes.color, s = [0, 0, 0]; let n = 0; for (let i = 0; i < c.count; i += 11, n++) for (let k = 0; k < 3; k++) s[k] += c.getComponent(i, k); return s.map((v) => v / n); })();
const panel = (draw, w, h, px = 512) => decal(canvasTex(px, Math.round(px * h / w), draw), w, h, { transparent: false });
const caster = (M, x, z, r = 6) => { const g = new THREE.Group(); g.add(mesh(cyl(r, r, 3.2, 'x', 26), M.black, 0, r, 0), mesh(cyl(r * 0.45, r * 0.45, 3.5, 'x', 18), M.steel, 0, r, 0), mesh(rbox(4.6, r * 1.1, r * 1.5, 1.2), M.greyD, 0, r * 1.55, 0)); g.position.set(x, FLOOR, z); return g; };

/* ---------------------------------------------------------------- the stretcher and who is on it */
function stretcher(M) {
  const g = new THREE.Group(), { x0, x1, z, w, top } = BED, L = x1 - x0, xm = (x0 + x1) / 2;
  g.add(mesh(rbox(L, 9, w, 3.6, 5), M.pad, xm, top - 4.7, z), mesh(rbox(L + 4, 3.4, w + 3, 1.4), M.greyD, xm, top - 11, z), mesh(rbox(L - 30, 7, w - 22, 2), M.grey, xm, top - 16, z));
  g.add(mesh(sheet(40, 24, (u, v) => { const a = (u - 0.5) * (L + 2), b = (v - 0.5) * (w + 3), e = Math.max(0, Math.abs(b) - w / 2 + 2.6); return [xm + a, top + 0.16 - 0.5 * e * e + 0.1 * Math.sin(a * 0.31 + b * 0.2) * Math.sin(b * 0.27), z - b]; }), M.linen));
  for (const x of [xm - 48, xm + 48]) g.add(mesh(cyl(6.4, 6.4, 46, 'y', 28), M.steel, x, FLOOR + 42, z), mesh(cyl(8.6, 8.6, 20, 'y', 28), M.greyD, x, FLOOR + 27, z));
  g.add(mesh(rbox(L - 34, 9, 40, 3.4), M.white, xm, FLOOR + 21, z)); for (const x of [x0 + 24, x1 - 24]) for (const s of [-1, 1]) g.add(caster(M, x, z + s * 26, 7.4));
  // the far rail up, the near one folded away under the edge
  const rail = (zr, y, lie) => { const r = new THREE.Group(); r.add(mesh(cord([[-62, 0, 0], [-58, 30, 0], [-50, 34, 0], [50, 34, 0], [58, 30, 0], [62, 0, 0]], 1.25, false, 140), M.steel)); for (let i = -3; i <= 3; i++) r.add(mesh(cyl(0.7, 0.7, 33, 'y', 12), M.steel, i * 14, 17, 0)); r.position.set(xm - 6, y, zr); r.rotation.x = lie; return r; };
  g.add(rail(z + w / 2 + 3, top - 8, 0), rail(z - w / 2 - 3, top - 13, Math.PI * 0.98));
  // the head end's push bar, and a pillow
  g.add(mesh(cord([[x1 + 1, top - 10, z - 26], [x1 + 8, top + 6, z - 26], [x1 + 9, top + 9, z - 22], [x1 + 9, top + 9, z + 22], [x1 + 8, top + 6, z + 26], [x1 + 1, top - 10, z + 26]], 1.4, false, 120), M.steel));
  return g;
}
const pillow = (M) => mesh(sheet(48, 24, (u, v) => { const a = u * 2 * Math.PI, b = (v - 0.5) * Math.PI, p = (q, e) => Math.sign(q) * Math.abs(q) ** e, r = p(Math.cos(b), 0.42), x = 17 * r * p(Math.cos(a), 0.45), z = 27 * r * p(Math.sin(a), 0.45), dent = Math.exp(-((x / 10) ** 2) - ((z / 11) ** 2)); return [x, 4.4 * p(Math.sin(b), 0.8) * (1 - (b > 0 ? 0.55 * dent : 0)), -z]; }, { closeU: true }), M.linen);

/* ---------------------------------------------------------------- the furniture */
function dripStand(M) {
  const g = new THREE.Group(); for (let i = 0; i < 5; i++) { const q = new THREE.Group(); q.rotation.y = i / 5 * 2 * Math.PI; q.add(mesh(slab([[2, 10, 1], [27, 6.4, 1.2], [27, 4.6, 1], [2, 6, 1]], 4, 0.9).rotateY(-Math.PI / 2), M.greyD), mesh(cyl(2.5, 2.5, 4, 'x', 20), M.black, 0, 2.5, 25)); g.add(q); }
  g.add(mesh(cyl(1.5, 1.5, 120, 'y', 20), M.steel, 0, 66), mesh(cyl(1.05, 1.05, 90, 'y', 20), M.steel, 0, 160), mesh(rbox(5, 5, 5, 1.6), M.dark, 0, 124, 0));
  for (const a of [0, 1, 2, 3]) { const c = Math.cos(a * Math.PI / 2), s = Math.sin(a * Math.PI / 2); g.add(mesh(cord([[0, 203, 0], [c * 7, 206, s * 7], [c * 12, 204, s * 12], [c * 13, 208, s * 13]], 0.55, false, 30), M.steel)); }
  // a bag of saline, two thirds full, its chamber and line
  const bag = new THREE.Group(); bag.position.set(12, 188, 0); g.add(bag);
  const at = (u, v, k) => { const a = u * 2 * Math.PI, y = 13 - 27 * v, e = Math.sin(Math.PI * Math.min(1, Math.max(0, 0.06 + 0.9 * v))) ** 0.35; return [6.4 * k * Math.cos(a) * (0.8 + 0.2 * e), y, (1 + 1.7 * smooth(0.1, 0.7, v) * e) * k * Math.sin(a)]; };
  bag.add(mesh(sheet(40, 24, (u, v) => at(u, v, 1), { closeU: true }), M.clear), mesh(sheet(40, 20, (u, v) => at(u, 0.34 + 0.64 * v, 0.95), { closeU: true }), M.std(0xdcebf2, 0.1, 0, { transparent: true, opacity: 0.4, depthWrite: false })));
  const lab = decal(canvasTex(256, 384, (c, w, h) => { c.clearRect(0, 0, w, h); c.fillStyle = '#23507a'; c.textAlign = 'center'; c.font = '700 34px Arial'; c.fillText('0.9% Sodium', w / 2, 60); c.fillText('Chloride', w / 2, 100); c.font = '500 26px Arial'; c.fillText('500 mL', w / 2, 140); for (let i = 0; i < 5; i++) { c.fillRect(30, 180 + i * 38, 46, 4); c.fillText(String(i + 1), 100, 190 + i * 38); } }), 9, 13); lab.position.set(0, 0, -2.75); lab.rotation.y = Math.PI; bag.add(lab);
  bag.add(mesh(cyl(1.0, 0.8, 6, 'y', 20), M.clear, 0, -18.5, 0), mesh(cord([[0, -14, 0], [0, -16, 0]], 0.4, false, 4), M.white), mesh(cord([[0, -21.5, 0], [0.4, -48, 1], [-4, -72, 3], [-9, -62, 2], [-11.4, -54, 0]], 0.26, false, 90), M.clear));
  return g;
}
function counter(M) {
  const g = new THREE.Group(), W = 170, D = 56, H = 88;
  g.add(mesh(rbox(W, H - 14, D - 5, 0.8), M.white, 0, 10 + (H - 14) / 2, 0), mesh(rbox(W - 6, 10, D - 12, 0.6), M.dark, 0, 5, 1), mesh(rbox(W + 3, 3.4, D + 2, 1.3), M.std(0xd9d6cf, 0.4), 0, H, 0));
  for (let i = 0; i < 4; i++) { const x = -W / 2 + (i + 0.5) * W / 4; g.add(mesh(rbox(W / 4 - 1.4, H - 17, 1.8, 0.6), M.std(0xe4e8e8, 0.45), x, 10 + (H - 14) / 2, D / 2 - 1.8), mesh(cyl(0.6, 0.6, 12, 'y', 12), M.steel, x + (i % 2 ? -1 : 1) * 16, 62, D / 2 + 0.8)); }
  // the basin and its tap
  g.add(mesh(lathe([[0, 0.2], [15, 0.4], [17.4, 3], [18.4, 12], [20.6, 13], [20.6, 13.8], [17.6, 13.8], [16.6, 12.4], [15.6, 3.6], [0, 2]], 'y', 48), M.white, 44, H - 11.4, 0), mesh(cyl(1.5, 1.7, 8, 'y', 20), M.steel, 44, H + 5, -19), mesh(cord([[44, H + 8, -19], [44, H + 24, -19], [44, H + 30, -14], [44, H + 29, -6], [44, H + 24, -4]], 1.1, false, 60), M.steel), mesh(slab([[43, H + 9.4, 0.4], [44, H + 11, 0.4], [54, H + 13.4, 0.5], [54, H + 12.2, 0.4]], 2.4, 0.4).translate(0, 0, -19), M.steel));
  // on it: a box of tissues, a stack of trays, a jar
  g.add(mesh(rbox(23, 8, 12, 1), M.std(0x7fb0c0, 0.7), -50, H + 5.8, -8), mesh(sheet(12, 10, (u, v) => { const a = u * 6.283; return [-50 + (3.4 - 1.4 * v) * Math.cos(a) * (1 + 0.3 * Math.sin(3 * a)), H + 9.6 + 5 * v, -8 + 2.2 * (1 - 0.4 * v) * Math.sin(a)]; }, { closeU: true }), M.linen));
  for (let i = 0; i < 4; i++) g.add(mesh(rbox(26, 1.6, 18, 0.7), M.std(0xb9c4c9, 0.55), -14, H + 2.6 + i * 1.7, -10));
  // the cupboards over it
  g.add(mesh(rbox(W, 62, 34, 0.8), M.white, 0, 176, -11)); for (let i = 0; i < 4; i++) { const x = -W / 2 + (i + 0.5) * W / 4; g.add(mesh(rbox(W / 4 - 1.4, 60, 1.8, 0.6), M.std(0xe4e8e8, 0.45), x, 176, 6.6), mesh(cyl(0.6, 0.6, 12, 'y', 12), M.steel, x + (i % 2 ? -1 : 1) * 16, 155, 8.4)); }
  return g;
}
function stool(M) {
  const g = new THREE.Group(); for (let i = 0; i < 5; i++) { const q = new THREE.Group(); q.rotation.y = i / 5 * 2 * Math.PI; q.add(mesh(slab([[2, 10, 1], [25, 7, 1.4], [25, 5, 1], [2, 6, 1]], 4.6, 1).rotateY(-Math.PI / 2), M.steel), mesh(cyl(2.6, 2.6, 4.2, 'x', 20), M.black, 0, 2.6, 24)); g.add(q); }
  g.add(mesh(cyl(2.4, 2.8, 32, 'y', 24), M.steel, 0, 26), mesh(lathe([[0, 42], [16, 42], [19, 43.5], [19.6, 47], [18.6, 50], [14, 51.2], [0, 50.6]], 'y', 48), M.dark)); return g;
}
/* The stand the supplies are on: a post off to one side under the tray, on a wheeled foot. In the tray's own frame,
   its top at y 0; drop: how far to the floor. */
function stand(M, drop) {
  const g = new THREE.Group(), y = -drop; g.add(mesh(rbox(37, 1.4, 1.8, 0.5), M.steel, 0, -1.4, -9), mesh(rbox(37, 1.4, 1.8, 0.5), M.steel, 0, -1.4, 9), mesh(rbox(1.8, 1.4, 20, 0.5), M.steel, -15, -1.4, 0));
  g.add(mesh(cyl(1.3, 1.3, drop * 0.55, 'y', 20), M.steel, -15, -1 - drop * 0.27, 0), mesh(cyl(1.9, 1.9, drop * 0.55, 'y', 20), M.steel, -15, y + 7 + drop * 0.27, 0), mesh(rbox(5.4, 4.6, 5.4, 1.4), M.dark, -15, -drop * 0.5, 0));
  g.add(mesh(cord([[17, y + 6, -17], [-13, y + 6, -17], [-16.5, y + 6, -14], [-16.5, y + 6, 14], [-13, y + 6, 17], [17, y + 6, 17]], 1.5, false, 120), M.steel)); for (const [x, z] of [[16, -17], [16, 17], [-15, -16], [-15, 16]]) g.add(mesh(cyl(2.3, 2.3, 3, 'x', 20), M.black, x, y + 2.3, z)); return g;
}

/* ---------------------------------------------------------------- the room */
const TILE = (q, w, h) => { q.fillStyle = '#eeefec'; q.fillRect(0, 0, w, h); q.strokeStyle = 'rgba(120,130,134,.5)'; q.lineWidth = 2; for (let x = 0; x < w; x += 120) { q.beginPath(); q.moveTo(x, 0); q.lineTo(x, h); q.stroke(); } for (let y = 0; y < h; y += 120) { q.beginPath(); q.moveTo(0, y); q.lineTo(w, y); q.stroke(); } };
function vitals(c, w, h) {
  c.fillStyle = '#05080b'; c.fillRect(0, 0, w, h); const row = (y, col, name, val, f) => { c.strokeStyle = col; c.lineWidth = 3; c.beginPath(); for (let x = 0; x < w * 0.72; x++) { const v = y - f((x % 118) / 118) * h * 0.13; if (x) c.lineTo(x, v); else c.moveTo(x, v); } c.stroke(); c.fillStyle = col; c.font = `600 22px ${FONT}`; c.fillText(name, w * 0.76, y - h * 0.1); c.font = `600 62px ${FONT}`; c.fillText(val, w * 0.76, y + h * 0.05); }, b = (u, a, s) => Math.exp(-(((u - a) / s) ** 2));
  row(h * 0.26, '#5ee27b', 'HR', '72', (u) => 0.14 * b(u, 0.2, 0.03) - 0.12 * b(u, 0.3, 0.012) + b(u, 0.33, 0.012) - 0.22 * b(u, 0.36, 0.014) + 0.24 * b(u, 0.58, 0.05)); row(h * 0.56, '#58c7ff', 'SpO\u2082', '98', (u) => 0.9 * b(u, 0.38, 0.1) + 0.34 * b(u, 0.62, 0.09)); row(h * 0.86, '#ffd65c', 'Resp', '14', (u) => 0.4 + 0.35 * Math.sin(u * 6.283));
}
export function buildRoom(renderer) {
  const M = mats(renderer), g = new THREE.Group(), { x0, x1, z0, z1, top } = ROOM, W = x1 - x0, D = z1 - z0, H = top - FLOOR, xm = (x0 + x1) / 2, zm = (z0 + z1) / 2, env = { envMap: environment(renderer), envMapIntensity: 0.25 };
  const put = (o, x, y, z, turn = 0) => { o.position.set(x, y, z); o.rotation.y = turn; g.add(o); return o; };
  const floor = mesh(new THREE.PlaneGeometry(W, D).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ roughness: 0.62, ...env, map: canvasTex(1024, 1024, (c, w, h) => { c.fillStyle = '#b9b6ad'; c.fillRect(0, 0, w, h); for (let i = 0; i < 9000; i++) { const v = 150 + Math.random() * 70; c.fillStyle = `rgba(${v},${v - 4},${v - 14},.35)`; c.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 4, 1 + Math.random() * 3); } }) }), xm, FLOOR, zm); floor.receiveShadow = true; g.add(floor);
  // the walls: each a plane that faces in, with what hangs on it
  const walls = [], wall = (n, p, w, turn) => { const at = new THREE.Group(); at.position.set(...p); at.rotation.y = turn; g.add(at); walls.push({ at, n, p: [p[0], p[2]] });
    at.add(mesh(new THREE.PlaneGeometry(w, H), M.std(0xf0efe9, 0.9)), mesh(new THREE.PlaneGeometry(w, 104), M.std(0xb5cdd0, 0.8), 0, -H / 2 + 52, 0.15), mesh(rbox(w, 9, 2.2, 0.8), M.std(0x8c9aa0, 0.6), 0, -H / 2 + 4.5, 0.6), mesh(rbox(w, 11, 3, 1.3), M.wood, 0, -H / 2 + 104, 1)); return at; };
  const head = wall([0, -1], [xm, FLOOR + H / 2, z1], W, Math.PI), foot = wall([1, 0], [x0, FLOOR + H / 2, zm], D, Math.PI / 2), side = wall([-1, 0], [x1, FLOOR + H / 2, zm], D, -Math.PI / 2), front = wall([0, 1], [xm, FLOOR + H / 2, z0], W, 0), lift = (y) => y - H / 2;
  // over the stretcher's far side: the service panel, its outlets, the monitor on its arm, the lamp. (On the wall, x runs the other way.)
  const hx = (x) => -(x - xm);
  head.add(mesh(rbox(210, 26, 6, 2), M.white, hx(-40), lift(142), 3)); for (const [i, c] of [0x2f9b54, 0xf2c230, 0xe8e9ea, 0x2f9b54].entries()) head.add(mesh(cyl(3.6, 3.6, 2.4, 'z', 28), M.std(c, 0.5), hx(20 - i * 13), lift(142), 6.8), mesh(cyl(1.6, 1.8, 3.4, 'z', 20), M.steel, hx(20 - i * 13), lift(142), 8));
  for (let i = 0; i < 4; i++) head.add(mesh(rbox(8, 12, 1.4, 0.5), M.std(0xdfe4e5, 0.4), hx(-60 - i * 13), lift(142), 6.4));
  const mon = new THREE.Group(); mon.add(mesh(rbox(48, 34, 5, 2), M.dark)); { const s = decal(canvasTex(960, 640, vitals), 44, 29.4, { transparent: false }); s.position.z = 2.6; mon.add(s); } mon.position.set(hx(-28), lift(186), 24); mon.rotation.set(0.14, 0.12, 0); head.add(mon, mesh(cord([[hx(-28), lift(186), 21], [hx(-28), lift(184), 9], [hx(-28), lift(184), 1]], 1.8, false, 30), M.greyD));
  { const l = new THREE.Group(); l.position.set(hx(44), lift(168), 0); l.add(mesh(rbox(9, 16, 5, 2), M.white, 0, 0, 2.5), mesh(cord([[0, 4, 5], [4, 30, 20], [0, 42, 44], [-6, 34, 60]], 1.2, false, 80), M.steel), mesh(lathe([[2, 5], [5, 4], [11, -3], [11.6, -5.4], [10.8, -5.4], [4, 2], [0, 2]], 'y', 40).rotateX(0.45), M.white, -6, 31, 62)); head.add(l); }
  // gloves, three sizes, and the hand rub; the needles' own bin; a poster
  { const b = new THREE.Group(); b.position.set(hx(-196), lift(150), 0); for (const [i, s] of ['S', 'M', 'L'].entries()) { b.add(mesh(rbox(25, 13, 9, 0.8), M.std(0xe9edf0, 0.6), 0, (1 - i) * 15, 5)); const f = panel((c, w, h) => { c.fillStyle = ['#4d79b8', '#3b9c86', '#b8677a'][i]; c.fillRect(0, 0, w, h); c.fillStyle = '#f7f8f9'; c.beginPath(); c.ellipse(w * 0.38, h / 2, w * 0.24, h * 0.24, 0, 0, 7); c.fill(); c.fillStyle = '#3d68bd'; c.beginPath(); c.ellipse(w * 0.38, h / 2, w * 0.18, h * 0.13, 0, 0, 7); c.fill(); c.fillStyle = '#fff'; c.font = `700 ${h * 0.6}px Arial`; c.fillText(s, w * 0.74, h * 0.72); }, 24, 12, 256); f.position.set(0, (1 - i) * 15, 9.7); b.add(f); } b.add(mesh(rbox(28, 47, 1.6, 0.6), M.clear, 0, 0, 1)); head.add(b); }
  { const s = new THREE.Group(); s.position.set(hx(-160), lift(136), 0); s.add(mesh(rbox(12, 26, 10, 3), M.white, 0, 0, 5.5), mesh(rbox(9.4, 9, 1, 0.8), M.std(0x8fc3d6, 0.3), 0, 4, 10.6), mesh(rbox(5, 2.2, 5, 0.9), M.greyD, 0, -13, 8)); head.add(s); }
  { const c = decal(canvasTex(256, 256, (q, w) => { q.clearRect(0, 0, w, w); const r = w / 2; q.fillStyle = '#fbfbf9'; q.beginPath(); q.arc(r, r, r - 4, 0, 7); q.fill(); q.strokeStyle = '#23282d'; q.lineWidth = 9; q.stroke(); for (let i = 0; i < 12; i++) { const a = i / 6 * Math.PI; q.lineWidth = i % 3 ? 4 : 8; q.beginPath(); q.moveTo(r + Math.sin(a) * 92, r - Math.cos(a) * 92); q.lineTo(r + Math.sin(a) * 106, r - Math.cos(a) * 106); q.stroke(); } q.lineCap = 'round'; for (const [a, l, k] of [[5.27, 56, 9], [0.94, 84, 6]]) { q.lineWidth = k; q.beginPath(); q.moveTo(r, r); q.lineTo(r + Math.sin(a) * l, r - Math.cos(a) * l); q.stroke(); } }), 31, 31); c.position.set(hx(-120), lift(208), 1); head.add(c); }
  // the window, its blinds half down
  { const w = new THREE.Group(); w.position.set(60, lift(150), 0); const sky = panel((c, a, b) => { const q = c.createLinearGradient(0, 0, 0, b); q.addColorStop(0, '#cfe3f3'); q.addColorStop(0.62, '#eef4f5'); q.addColorStop(0.63, '#b9c7b4'); q.addColorStop(1, '#93a58d'); c.fillStyle = q; c.fillRect(0, 0, a, b); }, 130, 104, 256); sky.material = new THREE.MeshBasicMaterial({ map: sky.material.map }); sky.position.z = 0.6; w.add(sky);
    for (const [a, b, x, y] of [[138, 6, 0, 53], [138, 6, 0, -53], [6, 108, -66, 0], [6, 108, 66, 0], [4, 104, 0, 0]]) w.add(mesh(rbox(a, b, 5, 1.2), M.white, x, y, 2)); for (let i = 0; i < 15; i++) w.add(mesh(rbox(126, 0.5, 4, 0.2).rotateX(0.55), M.white, 0, 49 - i * 3.6, 5)); side.add(w); }
  // the door
  { const d = new THREE.Group(); d.position.set(-96, lift(104), 0); d.add(mesh(rbox(108, 212, 5, 1), M.greyD, 0, 1, 1), mesh(rbox(98, 206, 4, 0.8), M.std(0xcdb592, 0.55), 0, -1, 3), mesh(rbox(15, 60, 1, 0.4), M.std(0x9fb8c4, 0.15), 30, 32, 5.4), mesh(cord([[-38, -4, 5], [-38, -4, 9], [-26, -4, 9.6]], 1, false, 24), M.steel)); foot.add(d); }
  put(counter(M), x0 + 30, FLOOR, zm + 96, Math.PI / 2);
  // the cubicle's curtain, drawn back at the foot of the stretcher
  { const pts = 120, at = (u) => [-196 + 3.2 * Math.sin(u * 62), 0, 104 - 92 * u]; const c = mesh(sheet(pts, 12, (u, v) => { const [x, , z] = at(u); return [x * 1 + (1 - v) * 0, top - 24 - 178 * v, z + 0.8 * Math.cos(u * 62) * (0.6 + v)]; }), M.std(0xbfd4cf, 0.95, 0, { side: THREE.DoubleSide })); g.add(c, mesh(cyl(1.1, 1.1, 224, 'z', 14), M.steel, -196, top - 21, z1 - 112)); for (const z of [z1 - 40, z1 - 200]) g.add(mesh(cyl(0.7, 0.7, 20, 'y', 10), M.steel, -196, top - 10, z)); }
  g.add(stretcher(M)); put(dripStand(M), 74, FLOOR, 74, -0.4); put(stool(M), -74, FLOOR, -92);
  // the ceiling: tiles and light panels
  const over = new THREE.Group(); g.add(over);
  { const c = mesh(new THREE.PlaneGeometry(W, D).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ roughness: 0.95, ...env, map: canvasTex(840, Math.round(840 * D / W), TILE) }), xm, top, zm); over.add(c); for (const x of [-140, 70]) for (const z of [-170, 0]) { const l = new THREE.Mesh(new THREE.PlaneGeometry(58, 118).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xfbfaf4 })); l.position.set(x, top - 1.4, z); over.add(l, mesh(rbox(63, 2.4, 123, 0.8), M.frame, x, top - 0.6, z)); } }

  // the light: soft from all over, one lamp that casts, kept to the arm and the table so its shadows are fine
  const hemi = new THREE.HemisphereLight(0xfbfaf6, 0x9a938a, 0.5), sun = new THREE.DirectionalLight(0xfff8ef, 0.88); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -72, right: 72, top: 72, bottom: -72, near: 40, far: 420 }); sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.06; sun.shadow.radius = 4;
  g.add(hemi, sun, sun.target);
  g.traverse((o) => { if (o.isMesh && !o.material.isMeshBasicMaterial && o !== floor) { o.receiveShadow = true; if (!o.material.transparent && !o.geometry.type.startsWith('Plane')) o.castShadow = true; } }); over.traverse((o) => { o.castShadow = false; });

  // who is on the stretcher: laid with their shoulder where the arm's is, under a blanket, the head on a pillow
  const who = new THREE.Group(); g.add(who); let sleeve = null, base = null, arms = null, trayAt = new THREE.Group(); g.add(trayAt);
  // (only what the blanket leaves to be seen of the body: services/compute/app/build_iv_patient.py)
  const patient = loadPatient(M, 'ivpatient').then((P) => {
    // (body mm: x to its left, z to its head, -y up; on the stretcher its head is to +x and its right arm to -z)
    const lie = new THREE.Group(); lie.add(P.group, mesh(drape(P, -742, 486, { half: 320, nz: 120, thick: 1.4 }), M.blanket)); lie.rotation.set(Math.PI / 2, 0, 0, 'XYZ'); who.add(lie);
    P.group.traverse((o) => { if (o.isMesh) o.castShadow = o.receiveShadow = true; }); api.lie = lie; api.P = P; lay();
    who.add(api.pillow = pillow(M)); api.pillow.position.set(27, 3.2, BED.z); return P;
  });
  function lay() { const { lie, P } = api; if (!lie) return; const m = new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, -1, 0), new THREE.Vector3(1, 0, 0)); lie.quaternion.setFromRotationMatrix(m); lie.position.set(-69, BED.top + 0.4 + P.j.rest / 10, BED.z); }

  // what hangs on a wall the camera is behind goes with it (and the ceiling, seen from above)
  const inv = new THREE.Matrix4(), eye = new THREE.Vector3();
  floor.onBeforeRender = (r, sc, cam) => { eye.setFromMatrixPosition(cam.matrixWorld).applyMatrix4(inv.copy(g.matrixWorld).invert()); for (const w of walls) w.at.visible = (eye.x - w.p[0]) * w.n[0] + (eye.z - w.p[1]) * w.n[1] > 0; over.visible = eye.y < top - 8; };
  const api = { group: g, sun: SUN, env: M.e, ready: patient, M,
    /* where everything is this time, in the world: shoulder: the arm's end, [x, y, z], y the board's
       top; along: the way to the heart
       (level); table: { at, X, Z }; target: what the lamp is on; skin: the arm's mean colour, which the patient takes;
       sleeve(to): rings [[x, y, z] ...] of the gown's sleeve, up to the shoulder's middle */
    place({ shoulder, along, table, board, target, skin, sleeve: make }) {
      g.position.set(...shoulder); g.rotation.y = Math.atan2(along[0], along[2]); g.updateMatrixWorld(true); const q = g.matrixWorld.clone().invert();
      const s = new THREE.Vector3(...target).applyMatrix4(q); sun.target.position.copy(s); sun.position.copy(s).add(new THREE.Vector3(...SUN).multiplyScalar(200));
      api.sun = new THREE.Vector3(...SUN).transformDirection(g.matrixWorld).toArray(); api.look = target;
      if (base) { trayAt.remove(base); base.traverse((o) => o.geometry?.dispose()); }
      base = stand(M, table.at[1] - shoulder[1] - FLOOR - 0.3); trayAt.add(base); base.traverse((o) => { o.castShadow = o.receiveShadow = true; });
      const X = new THREE.Vector3(...table.X), Z = new THREE.Vector3(...table.Z), Y = new THREE.Vector3(0, 1, 0); base.matrixAutoUpdate = false; base.matrix.makeBasis(X, Y, Z).setPosition(...table.at).premultiply(q);
      // the arm board's brackets, from the stretcher's frame
      if (arms) { g.remove(arms); arms.traverse((o) => o.geometry?.dispose()); } arms = new THREE.Group(); g.add(arms);
      { const c = new THREE.Vector3(board.x, 0, board.z).applyMatrix4(q), L = board.d * 0.72, z = BED.z - BED.w / 2 + 3 - L / 2; for (const k of [-0.27, 0.27]) arms.add(mesh(rbox(3, 1.6, L, 0.6), M.steel, c.x + k * board.w, -board.h - 0.9, z)); arms.add(mesh(rbox(board.w * 0.7, 3, 4, 1), M.greyD, c.x, -board.h - 3, BED.z - BED.w / 2 - 1)); arms.traverse((o) => { o.castShadow = o.receiveShadow = true; }); }
      if (sleeve) { g.remove(sleeve); sleeve.geometry.dispose(); sleeve = null; }
      if (skin && api.P) for (const m of api.P.group.children) if (['head', 'body'].includes(m.name)) m.material.color.setRGB(...skin.map((v, i) => v / tone(m)[i]));
      const rings = make?.(new THREE.Vector3(...SHOULDER).applyMatrix4(g.matrixWorld).toArray());
      if (api.P) M.sleeve.color.setRGB(...tone(api.P.group.children.find((m) => m.name === 'gown')));
      if (rings) { const n = rings[0].length; sleeve = mesh(sheet(n, rings.length - 1, (u, v) => rings[Math.round(v * (rings.length - 1))][Math.round(u * n) % n], { closeU: true }).applyMatrix4(q), M.sleeve); sleeve.castShadow = sleeve.receiveShadow = true; g.add(sleeve); }
    },
    // the whole room, for the set-up page: from the foot of the board, over the supplies
    view() { const m = g.matrixWorld, p = (x, y, z) => new THREE.Vector3(x, y, z).applyMatrix4(m).toArray(); return { pos: p(-84, 84, -168), target: p(4, 2, -8), up: [0, 1, 0] }; } };
  return api;
}

/* ---------------------------------------------------------------- the arm laid in it */
const TRAY_HALF = 22;                 // the supply table, half its length
/* The limb on its board, the table beside it on its lateral side (the pack lying along the limb), and the room
   round them so that the patient's shoulder is where the limb comes from. K: ivKit.js buildThings; box: the
   limb's. Into K: limits (s: which way along z the patient is; cut: where the limb is shown to; bed: the
   mattress's edge, which the board runs to), lying (the skin and the board, to be kept out of), boardBox, bbox
   (for an overview), pillow, prep's own axes. */
export function layOut(K, G, limb, room, box) {
  const c = box.getCenter(new THREE.Vector3()), sz = box.getSize(new THREE.Vector3());
  // An arm is shown as far as it is an arm (its scan runs on into the chest), and lies on the lowest of that.
  const wrist = !G.wrap, s = Math.sign(G.turn(G.Ax)[2]) || 1, end = box[s > 0 ? 'max' : 'min'].z, tip = box[s > 0 ? 'min' : 'max'].z, cut = end - (wrist ? 0.6 : 14) * s, bed = end + (wrist ? 30 : -21) * s;
  limb.trim(wrist ? null : (z) => (z - cut) * s > 0);
  let top = Infinity, x0 = Infinity, x1 = -Infinity; for (const p of limb.parts) for (let i = 0; i < p.W.length; i += 3) if ((p.W[i + 2] - cut) * s < 0) { top = Math.min(top, p.W[i + 1]); x0 = Math.min(x0, p.W[i]); x1 = Math.max(x1, p.W[i]); }
  const w = x1 - x0 + 14, d = Math.abs(bed - tip) + 5, x = (x0 + x1) / 2, z = bed - s * d / 2;
  K.limits = { s, end, cut, tip, bed, wrist }; K.lying = { ...withFloor(limb.skin, top), onTop: G.onTop, lead: G.lead };
  K.boardBox = { x, z, w, d, top, h: 3.2 };
  K.board.userData.size(w, 3.2, d); K.board.position.set(x, top - 1.6, z);
  K.bbox = { c: [x, c.y, (tip + cut) / 2], span: Math.max(sz.x, Math.abs(cut - tip) + 8, 30) };
  if (!wrist) { K.pillow = buildPillow(K.M, limb, { z0: tip + 3 * s, z1: -5 * s, top }); if (K.pillow) K.group.add(K.pillow); }

  const s0 = G.worldAt(0, 0), o = G.toWorld(G.O), flat = (v) => v3.norm([v[0], 0, v[2]]);
  const X = flat(v3.sub(G.toWorld(v3.add(G.O, G.Ax)), o)), Y = [0, 1, 0]; let side = v3.cross(Y, X);
  if (v3.dot(side, flat(v3.sub(G.toWorld(v3.add(G.O, G.L)), o))) < 0) side = v3.mul(side, -1);
  let half = 0; for (const cx of [box.min.x, box.max.x]) for (const cz of [box.min.z, box.max.z]) half = Math.max(half, v3.dot(v3.sub([cx, s0[1], cz], s0), side));
  // (clear of the mattress: its end nearest the patient stops short of the edge)
  const over = Math.max(0, (s0[2] - bed) * s + TRAY_HALF + 2), at = v3.add([s0[0], top - 1.5, s0[2]], v3.add(v3.mul(side, half + 19), v3.mul(X, -over)));
  // (the table's +Z runs back toward the patient: X x Y)
  const P = K.prep; orient(P.group, at, X, Y); P.group.updateMatrixWorld(true); Object.assign(P, { X, Y, Z: v3.cross(X, Y), O: at });
  // who it belongs to; past a hand's wrist the sleeve goes on alone
  limb.light(room.env);
  room.place({ shoulder: [s0[0] + X[0] * 10, top, bed + 14 * s], along: X, table: { at, X, Z: P.Z }, board: K.boardBox, target: v3.add(s0, v3.mul(side, 14)), skin: limb.tone, sleeve: (to) => sleeveRings(K, limb, to) });
}
// Rings of points for the gown's sleeve: a cloth's width off the limb as far as the limb is shown (cut), then
// on to the shoulder it hangs from.
function sleeveRings(K, limb, to) {
  const { cut, s, wrist } = K.limits, N = 56, rings = [], TAU = 2 * Math.PI, ring = (z) => { const c = middleAt(K, limb, z); return { c, r: Array.from({ length: N }, (_, i) => { const t = i / N * TAU, p = limb.caster.skinPoint(c, [Math.cos(t), Math.sin(t), 0]); return Math.hypot(p[0] - c[0], p[1] - c[1]); }) }; };
  const from = cut - (wrist ? 1.2 : 4) * s, last = ring(cut - 0.6 * s), len = (to[2] - cut) * s, n = 34, lerp = (a, b, k) => a + (b - a) * k;
  for (let k = 0; k <= n; k++) {
    const z = from + (to[2] - from) * k / n, past = Math.max(0, (z - cut) * s / len), q = past > 0 ? last : ring(z), e = past ** 1.3;
    rings.push(q.r.map((r, i) => { const t = i / N * TAU, folds = (0.25 + 0.5 * Math.min(1, k / 9)) * (0.3 * Math.sin(3 * t + z * 0.42) + 0.24 * Math.sin(5 * t - z * 0.3 + 1) + 0.2 * Math.sin(z * 0.8 + 2 * Math.sin(t)));
      const R = lerp(r + (k < 1 ? 0.35 : 0.65), Math.hypot(8.4 * Math.cos(t), 6.4 * Math.sin(t)), e) + folds; return [lerp(q.c[0], to[0], past) + R * Math.cos(t), Math.max(K.boardBox.top - 0.2, lerp(q.c[1], to[1], past) + R * Math.sin(t)), z]; }));
  }
  return rings;
}
// the middle of the limb at a height z of the world: from the mean of the skin there, cast across it
function middleAt(K, limb, z) {
  let x = 0, y = 0, n = 0; for (const p of limb.parts) for (let i = 0; i < p.W.length; i += 3) if (Math.abs(p.W[i + 2] - z) < 0.4) { x += p.W[i]; y += p.W[i + 1]; n++; }
  let c = n ? [x / n, y / n, z] : [K.bbox.c[0], K.bbox.c[1], z];
  for (let k = 0; k < 2; k++) for (const [a, b] of [[[1, 0, 0], [-1, 0, 0]], [[0, 1, 0], [0, -1, 0]]]) { const p = limb.caster.skinPoint(c, a), r = limb.caster.skinPoint(c, b); c = [(p[0] + r[0]) / 2, (p[1] + r[1]) / 2, z]; }
  return c;
}
