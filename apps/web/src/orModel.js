/* ============================================================================
   THE OPERATING ROOM the C-arm works in: the room, its lights and what stands in it
   ============================================================================
   A theatre of about 7 x 6.8 m: wipeable panelled walls with a steel rail, a welded vinyl floor, clean
   air coming down through a canopy over the table with the light panels round it, two surgical lights
   and an equipment boom hung from the ceiling; the scrub window, the double doors with the X-RAY IN
   USE lamp over them, glazed cupboards, the anaesthetic machine at the head, the instrument table, the
   diathermy, bins and lead aprons.

   Frame, as fluoro.js: cm, the tabletop at y = 0, the floor at y = -90, the patient's long axis z (head
   +z), the C-arm's cart on the -x side. The walls are seen only from inside, so the room can be looked
   into from anywhere, and what hangs on a wall (or from the ceiling) is hidden with it. */
import * as THREE from 'three';
import { environment } from './studio.js';
import { rbox, limb, cord, sheet } from './anim/kit/form.js';
import { mesh, cyl, canvasTex, decal, slab, lathe, round } from './solids.js';

export const FLOOR = -90;
export const ROOM = { x0: -390, x1: 310, z0: -350, z1: 330, top: 205 };
// what stands on the floor, as rectangles [x0, x1, z0, z1]: the workstation is steered round it
export const SOLID = [[-32, 32, -130, 110], [-142, -42, 160, 272], [160, 254, -160, 4], [94, 152, -128, -66], [-262, -198, 118, 182], [-28, 20, 212, 260], [-390, -340, 55, 255], [260, 310, -70, 170], [-282, -138, 280, 330], [-60, 20, -350, -298], [230, 274, 246, 290]];
const FONT = '"Barlow Condensed", Arial, sans-serif';

function mats(renderer) {
  const e = { envMap: environment(renderer), envMapIntensity: 0.45 };
  const std = (color, roughness = 0.5, metalness = 0, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness, metalness, ...e, ...extra });
  const gloss = (color, extra = {}) => new THREE.MeshPhysicalMaterial({ color, roughness: 0.34, metalness: 0, clearcoat: 0.6, clearcoatRoughness: 0.22, ...e, ...extra });
  return {
    std, gloss, white: gloss(0xe6eaec), grey: std(0x98a3ab, 0.5, 0.1), dark: std(0x24292e, 0.45), pad: std(0x20262c, 0.62), steel: std(0xc2c9ce, 0.3, 0.8, { envMapIntensity: 0.9 }), rubber: std(0x1b1e21, 0.9),
    drape: std(0x3f7f9f, 0.95, 0, { side: THREE.DoubleSide }), ceil: std(0xe7ecee, 0.95), frame: std(0x7d8992, 0.4, 0.5), lit: new THREE.MeshBasicMaterial({ color: 0xf7fbff }),
    glass: new THREE.MeshBasicMaterial({ color: 0x86a9b5, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false }),
  };
}
const castors = (M, g, x, z, r = 4) => { for (const a of [-1, 1]) for (const b of [-1, 1]) g.add(mesh(cyl(r, r, 2.6, 'x', 24), M.rubber, a * x, FLOOR + r, b * z), mesh(cyl(r * 0.6, r * 0.6, 2.9, 'x', 20), M.white, a * x, FLOOR + r, b * z)); };
const panel = (draw, w, h, px = 512, extra = {}) => decal(canvasTex(px, Math.round(px * h / w), draw), w, h, { transparent: false, ...extra });
// a round button of numbers and traces, for the screens in the room
function monitor(rows) {
  return (c, w, h) => {
    c.fillStyle = '#05080b'; c.fillRect(0, 0, w, h); const H = h / rows.length;
    rows.forEach(([col, val, f, unit], i) => {
      c.strokeStyle = c.fillStyle = col; c.lineWidth = 3; c.beginPath(); for (let x = 8; x < w * 0.68; x += 2) c.lineTo(x, H * (i + 0.62) - H * 0.42 * f(((x - 8) / (w * 0.2)) % 1)); c.stroke();
      c.font = `700 ${H * 0.62}px ${FONT}`; c.textAlign = 'right'; c.textBaseline = 'middle'; c.fillText(val, w - 12, H * (i + 0.5)); c.font = `500 ${H * 0.2}px ${FONT}`; c.textAlign = 'left'; c.fillText(unit, w * 0.7, H * (i + 0.22));
    });
  };
}
const bump = (u, a, s) => Math.exp(-(((u - a) / s) ** 2)), ecg = (u) => 0.9 * bump(u, 0.3, 0.025) - 0.22 * bump(u, 0.36, 0.025) + 0.24 * bump(u, 0.58, 0.06) + 0.12 * bump(u, 0.14, 0.04), pleth = (u) => 0.9 * bump(u, 0.3, 0.12) + 0.35 * bump(u, 0.56, 0.1), cap = (u) => (u > 0.18 && u < 0.62 ? 0.8 : u >= 0.62 ? 0.8 * bump(u, 0.62, 0.04) : 0.8 * bump(u, 0.18, 0.05));

/* ---------------------------------------------------------------- the operating table */
/* An imaging table: the top a carbon-fibre board cantilevered from a column at the foot, so the C
   passes under it from the shoulders to the thighs; jointed pads on it, a steel rail down either side. */
export function buildTable(renderer) {
  const M = mats(renderer), g = new THREE.Group();
  for (const [z0, z1] of [[63, 104.4], [-38.6, 62.4], [-104.4, -39.2]]) g.add(mesh(rbox(54, 2.4, z1 - z0, 1.1, 5), M.pad, 0, -1.6, (z0 + z1) / 2));
  g.add(mesh(rbox(55, 1, 209, 0.4), M.dark, 0, -3.3, 0));
  for (const s of [-1, 1]) { g.add(mesh(rbox(0.9, 3, 186, 0.35), M.steel, s * 29.6, -3.4, -4)); for (const z of [-88, -44, 0, 44, 80]) g.add(mesh(rbox(3, 1.4, 3, 0.4), M.steel, s * 28.2, -3.4, z)); }
  g.add(mesh(rbox(47, 6.4, 72, 2), M.white, 0, -7.4, -76), mesh(rbox(40, 5, 46, 2), M.grey, 0, -12.4, -88));
  for (let k = 0; k < 11; k++) g.add(mesh(rbox(31 + 0.3 * k, 4.6, 24 + 0.3 * k, 2), k % 2 ? M.grey : M.dark, 0, -17 - k * 4.8, -98));              // the column in its bellows
  g.add(mesh(slab([[-124, FLOOR + 4, 2], [-124, FLOOR + 13, 4], [-108, FLOOR + 19, 6], [-86, FLOOR + 19, 6], [-58, FLOOR + 10, 5], [-52, FLOOR + 4, 2]].map(([z, y, r]) => [-z, y, r]), 50, 2.6).rotateY(Math.PI / 2), M.white));
  g.add(mesh(rbox(54, 2.4, 78, 1), M.steel, 0, FLOOR + 3.4, -88));
  for (const a of [-1, 1]) for (const z of [-118, -58]) g.add(mesh(cyl(3.2, 3.2, 3, 'x', 20), M.rubber, a * 20, FLOOR + 3.2, z));
  // the hand control hooked on the rail, its cable to the column
  const hc = new THREE.Group(); hc.position.set(31.4, -9, -78); hc.add(mesh(rbox(2.6, 15, 6.4, 1), M.dark), mesh(rbox(0.5, 11, 4.6, 0.2), M.grey, 1.3, 0.4, 0)); g.add(hc);
  g.add(mesh(cord([[31.4, -16.6, -78], [32, -34, -80], [25, -48, -92], [15.6, -40, -98]], 0.5), M.dark));
  g.traverse((o) => { if (o.isMesh) { o.castShadow = o.receiveShadow = true; } }); return g;
}

/* ---------------------------------------------------------------- what is wheeled about in it */
function anaesthetic(M) {
  const g = new THREE.Group();
  g.add(mesh(rbox(74, 12, 62, 4), M.white, 0, FLOOR + 14, 0)); castors(M, g, 31, 25, 5);
  g.add(mesh(rbox(70, 52, 56, 3), M.white, 0, FLOOR + 46, -2), mesh(rbox(74, 4, 62, 1.8), M.grey, 0, FLOOR + 74, 0)); for (const y of [32, 46, 60]) g.add(mesh(rbox(40, 12, 1.4, 0.8), M.gloss(0xd5dcdf), -11, FLOOR + y, 26.4), mesh(rbox(16, 1.4, 2, 0.6), M.grey, -11, FLOOR + y + 3, 27.6));
  g.add(mesh(rbox(70, 56, 18, 3), M.white, 0, FLOOR + 104, -20));
  // the vaporisers on their rail, the flow meters, the bellows in its dome
  for (const [x, c] of [[-24, 0xe0b92c], [-11, 0x3b6fc4]]) g.add(mesh(rbox(10, 18, 10, 1.6), M.gloss(0xd8dee1), x, FLOOR + 100, -6), mesh(cyl(4.2, 4.6, 4.4), M.std(c, 0.5), x, FLOOR + 111, -6));
  for (const [x, c] of [[4, 0xe9eef0], [8.6, 0x3b6fc4], [13.2, 0x2b2f33]]) g.add(mesh(cyl(0.9, 0.9, 20, 'y', 14), M.glass, x, FLOOR + 101, -9.4), mesh(cyl(1.5, 1.5, 1.6, 'y', 16), M.std(c, 0.5), x, FLOOR + 89, -9.4));
  for (let k = 0; k < 7; k++) g.add(mesh(new THREE.TorusGeometry(6.2, 1.1, 10, 32).rotateX(Math.PI / 2), M.rubber, 24, FLOOR + 79 + k * 2.1, 10));
  g.add(mesh(lathe([[8.4, 0], [8.4, 18], [7, 21.6], [3.4, 23.6], [0, 24]]), M.glass, 24, FLOOR + 76.2, 10));
  for (const [x, z] of [[22, 30], [30, 27]]) g.add(mesh(cord([[x, FLOOR + 70, 24], [x + 4, FLOOR + 62, 40], [x + 14, FLOOR + 76, 62], [x + 8, FLOOR + 92, 84 - z * 0.2]], 1.5, false, 70), M.std(0xa9c3cf, 0.6)));
  g.add(mesh(limb([[24, FLOOR + 40, 34], [24, FLOOR + 50, 34], [24, FLOOR + 60, 34], [24, FLOOR + 66, 33]], round([5.2, 6.4], 0.5, 0.35), { nu: 24, nv: 24, up: [0, 0, 1] }), M.std(0x2f6f8f, 0.8)));                 // the breathing bag
  const scr = (w, h, x, y, rows) => { const q = new THREE.Group(); q.position.set(x, y, -8); q.rotation.set(-0.12, x < 0 ? 0.16 : -0.16, 0); q.add(mesh(rbox(w + 3, h + 3, 4, 1.2), M.dark)); const p = panel(monitor(rows), w, h); p.position.z = 2.03; q.add(p); g.add(q); };
  scr(38, 28, -17, FLOOR + 150, [['#4fe07a', '72', ecg, 'ECG'], ['#ff5d52', '118/74', pleth, 'ART'], ['#4fd8ff', '99', pleth, 'SpO₂'], ['#f0d34a', '36', cap, 'CO₂']]); scr(28, 21, 20, FLOOR + 146, [['#4fd8ff', '18', cap, 'Paw'], ['#4fe07a', '480', pleth, 'Vt'], ['#f2f5f7', '12', cap, 'Rate']]);
  for (const x of [-17, 20]) g.add(mesh(cyl(2, 2, 10, 'y', 18), M.grey, x, FLOOR + 134, -14));
  return g;
}
function instruments(M) {
  const g = new THREE.Group(), T = FLOOR + 92;
  // a drape over the table, falling in folds to a hand over the floor
  g.add(mesh(sheet(120, 24, (u, v) => {
    const t = u * 2 * Math.PI, c = Math.cos(t), s = Math.sin(t), pw = (q) => Math.sign(q) * Math.abs(q) ** 0.22, k = Math.min(1, v / 0.22), d = Math.max(0, (v - 0.22) / 0.78), f = d * (1.7 * Math.sin(t * 17) + 0.9 * Math.sin(t * 29 + 1)), n = Math.hypot(c, s);
    return [pw(c) * (72 * k + d * 3) + c / n * f, T + 0.5 - d * 66, pw(s) * (34 * k + d * 3) + s / n * f];
  }, { closeU: true }), M.drape));
  g.add(mesh(rbox(60, 1.2, 38, 0.5), M.steel, -36, T + 1.4, 2)); { const rim = mesh(cord([[-65, 0, -16], [-7, 0, -16], [-7, 0, 20], [-65, 0, 20]].map(([x, , z]) => [x, T + 2.6, z]), 0.6, true, 90), M.steel); g.add(rim); }
  for (let k = 0; k < 9; k++) { const x = -60 + k * 6, L = 22 + (k * 7) % 9; g.add(mesh(rbox(0.9, 0.6, L, 0.25), M.steel, x, T + 2.5, 2)); if (k > 3) for (const s of [-1, 1]) g.add(mesh(new THREE.TorusGeometry(1.3, 0.3, 8, 20).rotateX(Math.PI / 2), M.steel, x + s * 1.4, T + 2.5, 3 + L / 2)); }
  g.add(mesh(lathe([[0, 0], [5, 0.2], [8.4, 5], [8.8, 6.4], [8.2, 6.2], [4.8, 0.9], [0, 0.7]]), M.steel, 14, T + 0.8, -12), mesh(lathe([[0, 0], [5, 0.2], [8.4, 5], [8.8, 6.4], [8.2, 6.2], [4.8, 0.9], [0, 0.7]]), M.steel, 33, T + 0.8, -14));
  for (const [x, z, w, d, c] of [[16, 14, 24, 16, 0xe9eef0], [48, 10, 26, 34, 0x4f93b4], [48, -20, 20, 12, 0xe9eef0]]) g.add(mesh(rbox(w, 3.4, d, 1.2), M.std(c, 0.95), x, T + 2.3, z));
  return g;
}
function mayo(M) {
  const g = new THREE.Group(), T = FLOOR + 102;
  g.add(mesh(rbox(4, 4, 56, 1.4), M.steel, -10, FLOOR + 5, 0), mesh(rbox(40, 4, 4, 1.4), M.steel, 8, FLOOR + 5, -24), mesh(cyl(1.7, 1.7, 94, 'y', 20), M.steel, -10, FLOOR + 52, -24), mesh(rbox(30, 1.6, 3, 0.6), M.steel, 3, T - 2.4, -24), mesh(rbox(48, 1, 34, 0.4), M.steel, 12, T - 1, -8));
  g.add(mesh(rbox(49, 1.2, 35, 0.5), M.drape, 12, T + 0.2, -8)); for (let k = 0; k < 6; k++) g.add(mesh(rbox(0.9, 0.6, 18, 0.25), M.steel, -4 + k * 6, T + 1.2, -8)); return g;
}
function diathermy(M) {
  const g = new THREE.Group(); g.add(mesh(rbox(46, 5, 46, 2), M.grey, 0, FLOOR + 12, 0)); castors(M, g, 19, 19, 4.2);
  for (const s of [-1, 1]) g.add(mesh(rbox(3, 74, 40, 1.2), M.white, s * 20.5, FLOOR + 50, 0)); for (const y of [40, 64, 88]) g.add(mesh(rbox(42, 2.4, 42, 1), M.white, 0, FLOOR + y, 0));
  g.add(mesh(rbox(37, 15, 34, 1.6), M.gloss(0xdde3e6), 0, FLOOR + 97.2, 0)); const f = panel((c, w, h) => {
    c.fillStyle = '#dfe5e8'; c.fillRect(0, 0, w, h); [['#e8c21f', 'CUT', '40'], ['#2f74d0', 'COAG', '35'], ['#2f74d0', 'BIPOLAR', '20']].forEach(([col, t, v], i) => { const x = 14 + i * 166; c.fillStyle = col; c.fillRect(x, 14, 152, 28); c.fillStyle = '#0a0f12'; c.fillRect(x, 48, 152, 82); c.fillStyle = col; c.font = '400 74px "Share Tech Mono", monospace'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(v, x + 76, 92); c.fillStyle = '#15191c'; c.font = `700 24px ${FONT}`; c.fillText(t, x + 76, 29); c.fillStyle = '#59646c'; c.beginPath(); c.arc(x + 76, 162, 18, 0, 7); c.fill(); });
  }, 34, 12.6); f.position.set(0, FLOOR + 97.4, 17.05); g.add(f);
  g.add(mesh(rbox(26, 9, 30, 1.4), M.std(0x4b555d, 0.6), 0, FLOOR + 69.8, 0), mesh(rbox(24, 8, 26, 2), M.std(0x3a6f8c, 0.9), 0, FLOOR + 45.3, 0)); for (const [x, c] of [[-10, 0xe8c21f], [2, 0x2f74d0]]) g.add(mesh(cord([[x, FLOOR + 92, 17.4], [x, FLOOR + 84, 24], [x - 8, FLOOR + 62, 26], [x - 18, FLOOR + 78, 23], [x - 14, FLOOR + 90, 21]], 0.45, false, 60), M.std(c, 0.6))); return g;
}
const bin = (M, c, w = 34, h = 58) => { const g = new THREE.Group(); g.add(mesh(rbox(w, h, w * 0.85, 4, 5), M.std(0xdfe4e7, 0.6), 0, FLOOR + h / 2 + 2, 0), mesh(rbox(w + 2, 5, w * 0.85 + 2, 2), M.std(c, 0.55), 0, FLOOR + h + 3, 0), mesh(rbox(w * 0.5, 2, 4, 0.8), M.dark, 0, FLOOR + 5, w * 0.45)); return g; };
function stool(M) { const g = new THREE.Group(); g.add(mesh(lathe([[0, 0], [16.5, 0], [17.6, 1.6], [17.6, 5], [16, 6.6], [0, 7]]), M.std(0x2d5468, 0.7), 0, FLOOR + 50, 0), mesh(cyl(2.4, 2.4, 40, 'y', 20), M.steel, 0, FLOOR + 30, 0)); for (let k = 0; k < 5; k++) { const a = k / 5 * 2 * Math.PI, x = Math.cos(a), z = Math.sin(a); g.add(mesh(limb([[0, FLOOR + 12, 0], [x * 12, FLOOR + 11, z * 12], [x * 25, FLOOR + 8, z * 25]], () => [1.7, 1.5], { nu: 12, nv: 8 }), M.steel), mesh(new THREE.SphereGeometry(3, 16, 12), M.rubber, x * 25, FLOOR + 3, z * 25)); } return g; }
function drip(M) { const g = new THREE.Group(); for (let k = 0; k < 5; k++) { const a = k / 5 * 2 * Math.PI, x = Math.cos(a), z = Math.sin(a); g.add(mesh(limb([[0, FLOOR + 10, 0], [x * 14, FLOOR + 9, z * 14], [x * 27, FLOOR + 6, z * 27]], () => [1.3, 1.1], { nu: 10, nv: 8 }), M.steel), mesh(new THREE.SphereGeometry(2.6, 14, 10), M.rubber, x * 27, FLOOR + 2.6, z * 27)); }
  g.add(mesh(cyl(1.1, 1.1, 196, 'y', 16), M.steel, 0, FLOOR + 106, 0), mesh(cord([[-14, FLOOR + 201, 0], [-13, FLOOR + 198, 0], [0, FLOOR + 203, 0], [13, FLOOR + 198, 0], [14, FLOOR + 201, 0]], 0.5), M.steel)); const bag = M.std(0xdfeaf0, 0.25, 0, { transparent: true, opacity: 0.7 }); g.add(mesh(rbox(11, 20, 3.4, 1.6), bag, -13, FLOOR + 186, 0), mesh(rbox(13, 16, 12, 2), M.white, 0, FLOOR + 126, 5)); const f = panel(monitor([['#4fe07a', '125', () => 0, 'mL/h']]), 9, 5); f.position.set(0, FLOOR + 128, 11.05); g.add(f, mesh(cord([[-13, FLOOR + 176, 0], [-13, FLOOR + 160, 2], [-6, FLOOR + 140, 6], [-6, FLOOR + 118, 8], [-18, FLOOR + 92, 12], [-34, FLOOR + 96, 14]], 0.35, false, 70), M.std(0xdcebf2, 0.4))); return g; }

/* ---------------------------------------------------------------- what hangs from the ceiling */
function lamp(M, x, z, turn, reach, y, look) {
  // a hub on the ceiling, an arm out from it, a spring arm down, the yoke and the head
  const g = new THREE.Group(), T = ROOM.top, a = new THREE.Vector3(x, T - 24, z), d = new THREE.Vector3(Math.cos(turn), 0, Math.sin(turn)), b = a.clone().addScaledVector(d, reach), h = new THREE.Vector3(...look).sub(b).setY(0).normalize(), c = b.clone().addScaledVector(h, 46); c.y = y + 22;
  g.add(mesh(lathe([[0, 0], [15, 0], [15, -2], [9, -8], [4, -10], [4, -26], [0, -26]].reverse()), M.white, x, T, z));
  const rod = (p, q, r0, r1) => { const m = mesh(limb([p, p.clone().lerp(q, 0.33), p.clone().lerp(q, 0.66), q].map((v) => v.toArray()), round([r0, r1], 0.06, 0.06), { nu: 20, nv: 30 }), M.white); g.add(m); };
  rod(a, b, 3.6, 4.4); g.add(mesh(cyl(4.6, 4.6, 12), M.grey, b.x, b.y, b.z)); const b2 = b.clone(); b2.y -= 8; rod(b2, c, 3.2, 4); g.add(mesh(new THREE.SphereGeometry(4.4, 24, 18), M.grey, c.x, c.y, c.z));
  const e = c.clone(); e.y -= 22; g.add(mesh(cyl(1.8, 1.8, 24), M.white, c.x, c.y - 11, c.z));
  const head = new THREE.Group(); head.position.copy(e); head.lookAt(...look); g.add(head);                                 // (its +z toward the wound)
  head.add(mesh(lathe([[0, 5.4], [9, 5.2], [22, 3.6], [29.6, 1], [31, -1], [30, -2.6], [0, -2.6]].reverse()).rotateX(-Math.PI / 2), M.white, 0, 0, 0));
  const led = new THREE.MeshBasicMaterial({ color: 0xfffaf0 }), rim = M.std(0x4b5660, 0.4, 0.2); head.add(mesh(cyl(28.4, 28.4, 0.6, 'z', 56), rim, 0, 0, 2.6));
  for (const [n, r] of [[1, 0], [6, 9.6], [12, 20.4]]) for (let k = 0; k < n; k++) { const t = (k + (n === 12 ? 0.5 : 0)) / n * 2 * Math.PI; head.add(new THREE.Mesh(new THREE.CircleGeometry(n === 12 ? 4.2 : 3.8, 24), led).translateX(r * Math.cos(t)).translateY(r * Math.sin(t)).translateZ(2.96)); }
  head.add(mesh(cyl(1.7, 2, 13, 'z', 20), M.gloss(0x9fb8c4), 0, 0, 9)); for (const s of [-1, 1]) head.add(mesh(cord([[s * 27, -8, -1], [s * 34, -8, 0], [s * 36, 0, 0], [s * 34, 8, 0], [s * 27, 8, -1]], 1.1, false, 40), M.grey));
  return g;
}
function boom(M, x, z, look) {
  const g = new THREE.Group(), T = ROOM.top; g.add(mesh(cyl(17, 17, 6), M.white, x, T - 3, z), mesh(cyl(6.4, 6.4, 26), M.white, x, T - 16, z), mesh(rbox(104, 13, 17, 4), M.white, x + 40, T - 34, z), mesh(cyl(6.4, 6.4, 40), M.white, x + 82, T - 56, z));
  const h = new THREE.Group(); h.position.set(x + 82, 0, z); h.rotation.y = look; g.add(h); h.add(mesh(rbox(26, 112, 24, 4), M.white, 0, T - 126, 0));
  for (let i = 0; i < 6; i++) h.add(mesh(cyl(2.1, 2.1, 2, 'z', 20), M.std([0xe9eef0, 0x2b2f33, 0xf0c83a, 0x3b6fc4, 0xe9eef0, 0xf0c83a][i], 0.5), -7 + (i % 3) * 7, T - 88 - Math.floor(i / 3) * 8, 12.4)); for (let i = 0; i < 4; i++) h.add(mesh(rbox(4.6, 4.6, 0.8, 0.4), M.std(i < 2 ? 0xc53a30 : 0xf2f4f5, 0.5), -8 + i * 5.3, T - 108, 12.2));
  for (const y of [T - 132, T - 158]) h.add(mesh(rbox(46, 2.4, 40, 1), M.white, 0, y, 12), mesh(cord([[-22, y + 5, 30], [-22, y + 1, 32], [22, y + 1, 32], [22, y + 5, 30]], 0.7, false, 40), M.steel)); h.add(mesh(rbox(32, 12, 26, 1.6), M.dark, 0, T - 124.6, 14), mesh(rbox(30, 9, 24, 1.6), M.gloss(0xd5dcdf), 0, T - 152.2, 14)); const f = panel(monitor([['#4fd8ff', '12', pleth, 'mmHg']]), 24, 8); f.position.set(0, T - 124.6, 27.05); h.add(f); return g;
}

/* ---------------------------------------------------------------- the room */
export function buildOR(renderer) {
  const M = mats(renderer), g = new THREE.Group(), { x0, x1, z0, z1, top } = ROOM, W = x1 - x0, D = z1 - z0, H = top - FLOOR, xm = (x0 + x1) / 2, zm = (z0 + z1) / 2, ym = (top + FLOOR) / 2; g.name = 'orRoom';
  let s = 11; const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  // the floor: welded vinyl, a darker border, the clean field under the canopy marked out
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, D).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ roughness: 0.5, metalness: 0.02, envMap: environment(renderer), envMapIntensity: 0.25, map: canvasTex(1400, 1360, (c, w, h) => {
    const k = w / W, X = (x) => (x - x0) * k, Z = (z) => (z - z0) * k; c.fillStyle = '#5f757f'; c.fillRect(0, 0, w, h); c.fillStyle = '#8a9da5'; c.fillRect(X(x0 + 26), Z(z0 + 26), (W - 52) * k, (D - 52) * k); c.fillStyle = '#93a6ad'; c.fillRect(X(-150), Z(-175), 300 * k, 350 * k);
    for (let i = 0; i < 9000; i++) { c.fillStyle = `rgba(${rnd() < 0.5 ? '255,255,255' : '30,48,58'},${0.03 + 0.06 * rnd()})`; c.fillRect(rnd() * w, rnd() * h, 2, 2); }
    c.strokeStyle = 'rgba(50,72,82,.35)'; c.lineWidth = 2; for (const x of [-190, 10, 210]) { c.beginPath(); c.moveTo(X(x), 0); c.lineTo(X(x), h); c.stroke(); } c.strokeStyle = 'rgba(46,92,110,.55)'; c.lineWidth = 4; c.strokeRect(X(-150), Z(-175), 300 * k, 350 * k);
  }) })); floor.position.set(xm, FLOOR, zm); floor.receiveShadow = true; g.add(floor);
  // the walls: wipeable panels, a coved skirting and a steel rail; each a group with what hangs on it
  const face = (w) => new THREE.MeshStandardMaterial({ roughness: 0.75, envMap: environment(renderer), envMapIntensity: 0.3, map: canvasTex(Math.round(w * 2), Math.round(H * 2), (c, cw, ch) => { c.fillStyle = '#cbd8d5'; c.fillRect(0, 0, cw, ch); c.fillStyle = '#b7cac8'; c.fillRect(0, ch * 0.66, cw, ch * 0.34); c.fillStyle = '#5f757f'; c.fillRect(0, ch - 26, cw, 26); c.strokeStyle = 'rgba(70,95,100,.28)'; c.lineWidth = 2; for (let x = 240; x < cw - 60; x += 240) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, ch - 26); c.stroke(); } }) });
  const walls = [], wall = (w, x, z, ry) => { const q = new THREE.Group(); q.position.set(x, 0, z); q.rotation.y = ry; const m = new THREE.Mesh(new THREE.PlaneGeometry(w, H), face(w)); m.position.y = ym; m.receiveShadow = true; const at = new THREE.Group(); q.add(m, at); g.add(q); at.add(mesh(rbox(w - 4, 9, 2.4, 1), M.steel, 0, FLOOR + 92, 1.3)); walls.push({ at, n: [Math.sin(ry), Math.cos(ry)], p: [x, z] }); return at; };       // (its own +z into the room)
  const back = wall(W, xm, z0, 0), left = wall(D, x0, zm, Math.PI / 2), right = wall(D, x1, zm, -Math.PI / 2), front = wall(W, xm, z1, Math.PI);
  // at the foot end: the double doors with their lamp, the big screen, the clock
  { const d = new THREE.Group(); d.position.x = 210; back.add(d); const h = 190, w = 156; d.add(mesh(rbox(w + 16, h + 9, 4, 1), M.frame, 0, FLOOR + (h + 9) / 2, 1.6)); for (const k of [-1, 1]) { d.add(mesh(rbox(w / 2 - 1.4, h, 4, 0.6), M.gloss(0x6f97a3), k * w / 4, FLOOR + h / 2, 3.4), mesh(rbox(26, 44, 1, 3), M.frame, k * w / 4, FLOOR + 142, 5.3), mesh(rbox(21, 39, 1, 2), M.std(0x243b46, 0.15), k * w / 4, FLOOR + 142, 5.7), mesh(rbox(w / 2 - 6, 30, 0.8, 0.3), M.steel, k * w / 4, FLOOR + 18, 5.5), mesh(rbox(3, 40, 4, 1.4), M.steel, k * 7, FLOOR + 100, 7)); }
    const box = mesh(rbox(66, 17, 9, 2), M.dark, 0, FLOOR + h + 24, 4.6); d.add(box); const draw = (on) => (c, w2, h2) => { c.fillStyle = on ? '#d3241c' : '#3a1513'; c.fillRect(0, 0, w2, h2); c.fillStyle = on ? '#fff' : '#7b4a47'; c.font = `800 ${h2 * 0.66}px ${FONT}`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('X-RAY IN USE', w2 / 2, h2 / 2 + 3); };
    g.userData.lamp = [false, true].map((on) => { const p = panel(draw(on), 62, 13); p.position.set(0, FLOOR + h + 24, 9.2); p.visible = !on; d.add(p); return p; }); }
  { const q = new THREE.Group(); q.position.set(-60, FLOOR + 162, 0); back.add(q); q.add(mesh(rbox(148, 86, 6, 2), M.dark, 0, 0, 4)); const p = panel((c, w, h) => { c.fillStyle = '#0a1116'; c.fillRect(0, 0, w, h); c.fillStyle = '#12303a'; c.fillRect(0, 0, w, 44); c.fillStyle = '#9fd4e6'; c.font = `600 28px ${FONT}`; c.textBaseline = 'middle'; c.fillText('THEATRE 2', 20, 24); c.textAlign = 'right'; c.fillText('ORTHOPAEDICS', w - 20, 24); c.textAlign = 'left'; ['Sign in', 'Time out', 'Sign out'].forEach((t, i) => { const x = 24 + i * 334; c.fillStyle = '#16232c'; c.fillRect(x, 66, 314, h - 90); c.fillStyle = '#e6f2f6'; c.font = `700 34px ${FONT}`; c.fillText(t, x + 18, 98); for (let r = 0; r < 7; r++) { const y = 142 + r * 52; c.strokeStyle = '#5aa9bd'; c.lineWidth = 3; c.strokeRect(x + 18, y, 26, 26); if (i === 0 || (i === 1 && r < 5)) { c.strokeStyle = '#57e08f'; c.beginPath(); c.moveTo(x + 23, y + 13); c.lineTo(x + 30, y + 21); c.lineTo(x + 42, y + 4); c.stroke(); } c.fillStyle = '#3f5562'; c.fillRect(x + 58, y + 8, 130 + (r * 53 + i * 31) % 100, 10); } }); }, 142, 80, 1024); p.position.z = 7.05; q.add(p); }
  { const q = panel((c, w, h) => { c.fillStyle = '#0a0c0d'; c.fillRect(0, 0, w, h); c.fillStyle = '#ff4b3a'; c.font = '400 128px "Share Tech Mono", monospace'; c.textBaseline = 'middle'; c.textAlign = 'center'; c.fillText('09:42', w / 2, h * 0.36); c.font = '400 58px "Share Tech Mono", monospace'; c.fillStyle = '#4fe07a'; c.fillText('00:38:15', w / 2, h * 0.78); }, 46, 24); q.position.set(72, FLOOR + 214, 5.2); back.add(mesh(rbox(50, 28, 5, 1.4), M.dark, 72, FLOOR + 214, 2.6), q); }
  // behind the cart: the scrub window and the taps' steel, glazed cupboards
  { const q = new THREE.Group(); q.position.x = 90; left.add(q); q.add(mesh(rbox(176, 96, 5, 1), M.frame, 0, FLOOR + 154, 1.6)); const p = panel((c, w, h) => { const l = c.createLinearGradient(0, 0, 0, h); l.addColorStop(0, '#6f8d99'); l.addColorStop(1, '#3c5561'); c.fillStyle = l; c.fillRect(0, 0, w, h); c.fillStyle = '#a9bfc8'; c.fillRect(0, h * 0.7, w, h * 0.3); for (let i = 0; i < 3; i++) { c.fillStyle = '#d4dde1'; c.fillRect(40 + i * 170, h * 0.58, 130, 60); c.strokeStyle = '#eef3f5'; c.lineWidth = 8; c.beginPath(); c.moveTo(105 + i * 170, h * 0.58); c.lineTo(105 + i * 170, h * 0.36); c.lineTo(125 + i * 170, h * 0.36); c.stroke(); } c.strokeStyle = 'rgba(255,255,255,.22)'; c.lineWidth = 26; c.beginPath(); c.moveTo(90, h); c.lineTo(230, 0); c.moveTo(330, h); c.lineTo(470, 0); c.stroke(); }, 166, 86, 540); p.position.set(0, FLOOR + 154, 4.3); q.add(p, mesh(rbox(3, 90, 3, 0.6), M.frame, 0, FLOOR + 154, 5)); }
  const cupboard = (at, x, w) => { const q = new THREE.Group(); q.position.x = x; at.add(q); const d = 42; q.add(mesh(rbox(w, 84, d, 1.4), M.white, 0, FLOOR + 48, d / 2 + 3), mesh(rbox(w + 3, 3.4, d + 3, 1), M.steel, 0, FLOOR + 92, d / 2 + 3.4), mesh(rbox(w, 98, 30, 1.4), M.white, 0, FLOOR + 168, 18.4)); const n = Math.round(w / 48), dw = w / n;
    for (let i = 0; i < n; i++) { const X = -w / 2 + dw * (i + 0.5); for (let r = 0; r < 3; r++) q.add(mesh(rbox(dw - 3, 24, 1.6, 0.6), M.gloss(0xcfdadc), X, FLOOR + 23 + r * 27, d + 3.4), mesh(rbox(dw * 0.4, 1.4, 2.4, 0.6), M.steel, X, FLOOR + 30 + r * 27, d + 5.2)); q.add(mesh(rbox(dw - 5, 90, 1, 0.3), M.std(0x4d626b, 0.8), X, FLOOR + 168, 33.2));
      for (let r = 0; r < 4; r++) { q.add(mesh(rbox(dw - 5, 1, 1.6, 0.3), M.steel, X, FLOOR + 126 + r * 22, 34)); for (let b = 0; b < 4; b++) { const bw = (dw - 10) / 4, bh = 9 + rnd() * 8; q.add(mesh(rbox(bw - 1, bh, 1.4, 0.4), M.std([0xe9eef0, 0x6fa7bd, 0xb7d3c4, 0xe6d9a8, 0x4f8fae][Math.floor(rnd() * 5)], 0.8), X - dw / 2 + 5 + bw * (b + 0.5), FLOOR + 126.6 + r * 22 + bh / 2, 34.4)); } } q.add(mesh(rbox(dw - 4, 91, 0.6, 0.2), M.glass, X, FLOOR + 168, 36), mesh(rbox(1.4, 20, 2, 0.6), M.steel, X + dw / 2 - 6, FLOOR + 150, 37.2)); }
    return q; };
  cupboard(left, -165, 192); cupboard(right, 60, 240);
  // on the right: lead aprons on their rail, gas outlets, sharps
  { const q = new THREE.Group(); q.position.x = -160; right.add(q); q.add(mesh(rbox(120, 3, 3, 1.2), M.steel, 0, FLOOR + 150, 14)); for (const x of [-56, 56]) q.add(mesh(rbox(3, 3, 14, 1), M.steel, x, FLOOR + 150, 7)); [0x3a5f8a, 0x7a3f58, 0x3f6f5a, 0x4b4f7e].forEach((c, i) => { const X = -42 + i * 28; q.add(mesh(sheet(40, 24, (u, v) => { const t = u * 2 * Math.PI, w = 9.5 + 4.5 * v ** 0.6 + 0.7 * Math.sin(t * 5) * v, k = Math.min(1, v * 12); return [w * k * Math.cos(t), -v * 96 + 4 * (1 - k), 4.6 * k * Math.sin(t) * (0.8 + 0.3 * v)]; }, { closeU: true }), M.std(c, 0.8, 0, { side: THREE.DoubleSide }), X, FLOOR + 146, 14), mesh(cord([[X, FLOOR + 153, 14], [X + 2, FLOOR + 156, 14], [X, FLOOR + 157, 14]], 0.4, false, 16), M.steel)); }); }
  front.add(mesh(rbox(70, 26, 4, 1.4), M.steel, -60, FLOOR + 132, 2)); [0xe9eef0, 0x2b2f33, 0xf0c83a, 0x3b6fc4, 0xe9eef0].forEach((c, i) => front.add(mesh(cyl(4, 4, 3, 'z', 24), M.std(c, 0.5), -84 + i * 12, FLOOR + 132, 5))); cupboard(front, 170, 144); front.add(mesh(rbox(24, 30, 14, 2), M.std(0xe7c93a, 0.55), 40, FLOOR + 122, 8.4), mesh(rbox(22, 6, 12, 2), M.std(0xc53a30, 0.55), 40, FLOOR + 138, 8.4));

  // the ceiling: the canopy, its light panels, the surgical lights and the boom
  const over = new THREE.Group(); g.add(over); { const c = new THREE.Mesh(new THREE.PlaneGeometry(W, D).rotateX(Math.PI / 2), M.ceil); c.position.set(xm, top, zm); over.add(c); }
  { const c = new THREE.Mesh(new THREE.PlaneGeometry(230, 270).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ map: canvasTex(690, 810, (q, w, h) => { q.fillStyle = '#dfe7ea'; q.fillRect(0, 0, w, h); q.fillStyle = 'rgba(110,132,142,.5)'; for (let y = 6; y < h; y += 12) for (let x = 6; x < w; x += 12) q.fillRect(x, y, 4, 4); q.strokeStyle = '#aebbc1'; q.lineWidth = 8; for (const k of [0, 1 / 3, 2 / 3, 1]) { q.beginPath(); q.moveTo(k * w, 0); q.lineTo(k * w, h); q.moveTo(0, k * h); q.lineTo(w, k * h); q.stroke(); } }) })); c.position.set(0, top - 6.1, 0); over.add(mesh(rbox(238, 6, 278, 2), M.white, 0, top - 3, 0), c); }
  for (const [x, z, w, d] of [[-150, 0, 34, 270], [150, 0, 34, 270], [0, 168, 230, 30], [0, -168, 230, 30], [-290, -150, 60, 120], [-290, 150, 60, 120], [240, -200, 60, 120], [240, 200, 60, 120]]) { const l = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(Math.PI / 2), M.lit); l.position.set(x, top - 0.5, z); over.add(l); }
  over.add(lamp(M, 20, 96, -0.2, 62, 134, [0, 0, 20]), lamp(M, 20, -96, 0.35, 66, 128, [0, 0, -14]), boom(M, -210, 236, -2.5));

  // on the floor
  const put = (o, x, z, ry = 0) => { o.position.set(x, 0, z); o.rotation.y = ry; g.add(o); return o; };
  put(anaesthetic(M), -92, 214, 2.62); put(instruments(M), 206, -78, Math.PI / 2 + 0.12); put(mayo(M), 124, -96, 0.9); put(diathermy(M), -230, 150, 1.9); put(stool(M), -4, 236); put(drip(M), -58, 132, 0.4); put(bin(M, 0xd8b52a), -40, -318); put(bin(M, 0x2f74a8), 0, -318); put(bin(M, 0xb5332c, 30, 50), 252, 268, -1.2);
  { const k = new THREE.Group(); k.add(mesh(lathe([[0, 0], [13, 0], [17.5, 22], [18.4, 23], [17.6, 23.4], [12.6, 1], [0, 1]]), M.steel, 0, FLOOR + 7, 0)); for (let i = 0; i < 4; i++) k.add(mesh(new THREE.SphereGeometry(2.8, 14, 10), M.rubber, 13 * Math.cos(i * 1.571 + 0.7), FLOOR + 3, 13 * Math.sin(i * 1.571 + 0.7))); put(k, 132, 52); }

  // light: soft from the ceiling, one from over the table that casts, the glow under the surgical lights
  const hemi = new THREE.HemisphereLight(0xf6fbff, 0x7d8d94, 0.8), sun = new THREE.DirectionalLight(0xffffff, 1.15); sun.position.set(150, 330, 190); sun.target.position.set(-30, -40, 0); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -300, right: 300, top: 300, bottom: -300, near: 20, far: 900 }); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 1.2; sun.shadow.radius = 5; g.add(hemi, sun, sun.target);
  g.traverse((o) => { if (o.isMesh && !o.material.isMeshBasicMaterial) { o.receiveShadow = true; o.castShadow = o !== floor && o.geometry.type !== 'PlaneGeometry'; } }); over.traverse((o) => { o.castShadow = false; }); for (const w of walls) w.at.traverse((o) => { o.castShadow = false; });

  // what hangs on a wall the camera is behind goes with it (and the ceiling, seen from above)
  floor.onBeforeRender = (r, sc, cam) => { const c = cam.matrixWorld.elements; for (const w of walls) w.at.visible = (c[12] - w.p[0]) * w.n[0] + (c[14] - w.p[1]) * w.n[1] > 0; over.visible = c[13] < top - 8; };
  return { group: g, xray: (on) => { const [off, lit] = g.userData.lamp; off.visible = !on; lit.visible = !!on; } };
}
