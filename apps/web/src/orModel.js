/* ============================================================================
   THE OPERATING ROOM the C-arm works in: the room, its lights and what stands in it
   ============================================================================
   A theatre of about 7 x 6.8 m: wipeable panelled walls with a steel rail, a welded vinyl floor, clean
   air coming down through a canopy over the table with the light panels round it, two surgical lights
   hung from the ceiling; the scrub window, the double doors with the X-RAY IN USE lamp over them, glazed
   cupboards and lead aprons on the walls. The floor holds the table alone: the C-arm and its workstation
   are what the room is for.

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
export const SOLID = [[-32, 32, -130, 110], [-390, -340, 55, 255], [260, 310, -70, 170], [-282, -138, 280, 330]];
const FONT = '"Barlow Condensed", Arial, sans-serif';

function mats(renderer) {
  const e = { envMap: environment(renderer), envMapIntensity: 0.45 };
  const std = (color, roughness = 0.5, metalness = 0, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness, metalness, ...e, ...extra });
  const gloss = (color, extra = {}) => new THREE.MeshPhysicalMaterial({ color, roughness: 0.34, metalness: 0, clearcoat: 0.6, clearcoatRoughness: 0.22, ...e, ...extra });
  return {
    std, gloss, white: gloss(0xe6eaec), grey: std(0x98a3ab, 0.5, 0.1), dark: std(0x24292e, 0.45), pad: std(0x20262c, 0.62), steel: std(0xc2c9ce, 0.3, 0.8, { envMapIntensity: 0.9 }), rubber: std(0x1b1e21, 0.9),
    ceil: std(0xe7ecee, 0.95), frame: std(0x7d8992, 0.4, 0.5), lit: new THREE.MeshBasicMaterial({ color: 0xf7fbff }),
    glass: new THREE.MeshBasicMaterial({ color: 0x86a9b5, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false }),
  };
}

const panel = (draw, w, h, px = 512, extra = {}) => decal(canvasTex(px, Math.round(px * h / w), draw), w, h, { transparent: false, ...extra });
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

  // the ceiling: the canopy, its light panels, the surgical lights
  const over = new THREE.Group(); g.add(over); { const c = new THREE.Mesh(new THREE.PlaneGeometry(W, D).rotateX(Math.PI / 2), M.ceil); c.position.set(xm, top, zm); over.add(c); }
  { const c = new THREE.Mesh(new THREE.PlaneGeometry(230, 270).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ map: canvasTex(690, 810, (q, w, h) => { q.fillStyle = '#dfe7ea'; q.fillRect(0, 0, w, h); q.fillStyle = 'rgba(110,132,142,.5)'; for (let y = 6; y < h; y += 12) for (let x = 6; x < w; x += 12) q.fillRect(x, y, 4, 4); q.strokeStyle = '#aebbc1'; q.lineWidth = 8; for (const k of [0, 1 / 3, 2 / 3, 1]) { q.beginPath(); q.moveTo(k * w, 0); q.lineTo(k * w, h); q.moveTo(0, k * h); q.lineTo(w, k * h); q.stroke(); } }) })); c.position.set(0, top - 6.1, 0); over.add(mesh(rbox(238, 6, 278, 2), M.white, 0, top - 3, 0), c); }
  for (const [x, z, w, d] of [[-150, 0, 34, 270], [150, 0, 34, 270], [0, 168, 230, 30], [0, -168, 230, 30], [-290, -150, 60, 120], [-290, 150, 60, 120], [240, -200, 60, 120], [240, 200, 60, 120]]) { const l = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(Math.PI / 2), M.lit); l.position.set(x, top - 0.5, z); over.add(l); }
  over.add(lamp(M, 20, 96, -0.2, 62, 134, [0, 0, 20]), lamp(M, 20, -96, 0.35, 66, 128, [0, 0, -14]));

  // light: soft from the ceiling, one from over the table that casts, the glow under the surgical lights
  const hemi = new THREE.HemisphereLight(0xf6fbff, 0x7d8d94, 0.8), sun = new THREE.DirectionalLight(0xffffff, 1.15); sun.position.set(150, 330, 190); sun.target.position.set(-30, -40, 0); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -300, right: 300, top: 300, bottom: -300, near: 20, far: 900 }); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 1.2; sun.shadow.radius = 5; g.add(hemi, sun, sun.target);
  g.traverse((o) => { if (o.isMesh && !o.material.isMeshBasicMaterial) { o.receiveShadow = true; o.castShadow = o !== floor && o.geometry.type !== 'PlaneGeometry'; } }); over.traverse((o) => { o.castShadow = false; }); for (const w of walls) w.at.traverse((o) => { o.castShadow = false; });

  // what hangs on a wall the camera is behind goes with it (and the ceiling, seen from above)
  floor.onBeforeRender = (r, sc, cam) => { const c = cam.matrixWorld.elements; for (const w of walls) w.at.visible = (c[12] - w.p[0]) * w.n[0] + (c[14] - w.p[1]) * w.n[1] > 0; over.visible = c[13] < top - 8; };
  return { group: g, xray: (on) => { const [off, lit] = g.userData.lamp; off.visible = !on; lit.visible = !!on; } };
}
