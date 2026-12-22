/* A MEMBER OF STAFF for the fluoroscopy films: 1.75 m in teal scrubs, a cap and a mask, gloved
   hands held ready at the table, and the lead as pieces that go on one by one: a wrap-round apron,
   a thyroid collar with a dosimeter clipped to it, leaded glasses. Origin: the floor between the
   feet; it faces +z, its left toward +x.

   One smooth body (kit/form.js): the trunk is a table of sections, and what is worn over it (the
   apron, its shoulder straps) is the same table a little larger, so cloth follows the body and
   never lies in the same plane as it. */
import * as THREE from 'three';
import { std, mesh, fineCanvas } from '../../kit/stage.js';
import { sheet, table, onBody, body, limb, cord, rbox, smooth } from '../../kit/form.js';
import { gloveHand } from '../../kit/hand.js';

const TAU = Math.PI * 2, D = Math.PI / 180;
// the trunk in scrubs: height -> half width, half depth, how far forward its middle is
const TRUNK = table([[79, 18.2, 12.2, 0], [86, 17.6, 12, -0.2], [95, 16.8, 11.5, 0], [106, 15.6, 10.6, 0.5], [117, 16, 11, 0.6], [128, 17, 11.5, 0.3], [135, 17.3, 10.8, -0.2],
  [140, 16.2, 9.4, -0.7], [144, 13, 7.8, -1.1], [147, 9.4, 6.9, -1.3], [150, 7, 6.6, -1.1], [151.5, 6.7, 6.5, -1]]);
// the apron over it, down past the knee
const APRON = table([[50, 21, 16.2, 1], [64, 20.4, 15.6, 0.9], [80, 19.8, 14.6, 0.6], [95, 18.6, 13.4, 0.4], [106, 17.4, 12.5, 0.6], [117, 17.8, 12.9, 0.6], [128, 18.8, 13.2, 0.3], [135, 19, 12.4, -0.2],
  [140, 17.9, 11, -0.7], [144, 14.6, 9.4, -1.1], [147, 11, 8.4, -1.3], [150, 8.4, 7.9, -1.1], [152, 7.6, 7.6, -1]]);

const cloth = (w, h, paint, extra = {}) => {
  const { cv, g } = fineCanvas(w, h, 2); paint(g, w, h);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return new THREE.MeshStandardMaterial({ map: t, roughness: 0.85, metalness: 0, ...extra });
};
// a plain dyed cloth, its weave showing as a faint grain
const grain = (g, w, h, base, light, dark, n = 5000) => {
  g.fillStyle = base; g.fillRect(0, 0, w, h); let s = 7;
  const r = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  for (let i = 0; i < n; i++) { g.fillStyle = i % 2 ? light : dark; g.globalAlpha = 0.10; g.fillRect(r() * w, r() * h, 1 + r() * 2, 4 + r() * 18); }
  g.globalAlpha = 1;
};
const stitch = (g, pts, color, dash = [5, 4], lw = 1.6) => { g.strokeStyle = color; g.lineWidth = lw; g.setLineDash(dash); g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke(); g.setLineDash([]); };

/* The head's skin from its middle, turned az from the front toward +x and el up: a skull, narrower at
   the jaw, with a brow, sockets and a nose for the mask and the glasses to sit on. */
const HEAD = [0, 164.5, 1.2];
function headAt(az, el, off = 0) {
  const bump = (a, e, wa, we) => Math.exp(-(((az - a) / wa) ** 2) - (((el - e) / we) ** 2));
  const dx = Math.cos(el) * Math.sin(az), dy = Math.sin(el), dz = Math.cos(el) * Math.cos(az), low = Math.max(0, -dy);
  const out = 2.2 * bump(0, -0.24, 0.17, 0.15) + 0.9 * bump(0, 0, 0.14, 0.16) + 0.35 * bump(0, 0.24, 0.6, 0.1) - 0.8 * (bump(0.42, 0.05, 0.2, 0.12) + bump(-0.42, 0.05, 0.2, 0.12)) + off;
  const sx = 1 - 0.32 * low ** 1.5, sz = dz < 0 ? 1 - 0.5 * smooth(0.1, 0.9, low) : 1 - 0.08 * low;
  return [HEAD[0] + dx * (7.7 * sx + out), HEAD[1] + dy * (11.2 + off), HEAD[2] + dz * ((dz > 0 ? 9.2 : 9.9) * sz + out)];
}
const onHead = (nu, nv, f, opts) => sheet(nu, nv, (u, v) => { const [az, el, off] = f(u, v); return headAt(az, el, off); }, opts);

export function buildStaff() {
  const g = new THREE.Group(), figure = new THREE.Group(); g.add(figure);
  const lift = { emissive: 0x0c2422 };
  const M = {
    top: cloth(1024, 512, (c, w, h) => {
      grain(c, w, h, '#2e8c8a', '#43a3a0', '#1f6f6e');
      // the skin in the V of the neck (front: the seam of the wrap, u 0 and 1), its binding; a pocket; side seams
      const y = (cm) => h * (1 - (cm - 79) / 72.5);
      for (const x of [0, w]) {
        c.fillStyle = '#d9a07e'; c.beginPath(); c.moveTo(x - 92, y(152)); c.lineTo(x, y(140.5)); c.lineTo(x + 92, y(152)); c.closePath(); c.fill();
        c.strokeStyle = '#25797a'; c.lineWidth = 9; c.beginPath(); c.moveTo(x - 92, y(152)); c.lineTo(x, y(140.5)); c.lineTo(x + 92, y(152)); c.stroke();
        stitch(c, [[x - 104, y(152)], [x, y(139.4)], [x + 104, y(152)]], '#8fd0cd');
      }
      c.strokeStyle = '#25797a'; c.lineWidth = 2; c.strokeRect(62, y(132), 74, 78); c.fillStyle = '#277f7e'; c.fillRect(62, y(132), 74, 9); stitch(c, [[62, y(132) + 11], [136, y(132) + 11]], '#8fd0cd');
      for (const x of [w * 0.25, w * 0.75]) { c.strokeStyle = '#236f6f'; c.lineWidth = 2.5; c.beginPath(); c.moveTo(x, y(126)); c.lineTo(x, h); c.stroke(); stitch(c, [[x + 5, y(126)], [x + 5, h]], '#5fb3b0'); }
      stitch(c, [[0, h - 14], [w, h - 14]], '#8fd0cd'); c.fillStyle = '#25797a'; c.fillRect(0, h - 3, w, 3);
    }, { emissive: 0x0c2422, side: THREE.DoubleSide }),
    scrub: cloth(256, 512, (c, w, h) => { grain(c, w, h, '#2e8c8a', '#43a3a0', '#1f6f6e', 2500); stitch(c, [[w * 0.25, 0], [w * 0.25, h]], '#5fb3b0'); stitch(c, [[0, h - 12], [w, h - 12]], '#8fd0cd'); }, { ...lift, side: THREE.DoubleSide }),
    skin: std(0xd9a07e, 0.62, 0, { emissive: 0x2a170c }), hair: std(0x3a2a20, 0.8, 0),
    cap: cloth(512, 256, (c, w, h) => grain(c, w, h, '#3a6fb0', '#5a8cc8', '#2c5a94', 3000), { emissive: 0x0a1626, side: THREE.DoubleSide }),
    mask: cloth(256, 160, (c, w, h) => {
      grain(c, w, h, '#a9cbe4', '#c2dcef', '#94bad6', 1500);
      for (const k of [0.3, 0.46, 0.62]) { c.fillStyle = '#7fa6c4'; c.fillRect(0, h * k, w, 2); c.fillStyle = '#c9e0f0'; c.fillRect(0, h * k + 2, w, 2); }
      c.fillStyle = '#d7e7f2'; c.fillRect(0, 0, w, 9); c.fillRect(0, h - 9, w, 9);
    }, { emissive: 0x10202c, side: THREE.DoubleSide }),
    glove: std(0x5b86cf, 0.42, 0.02, { emissive: 0x0a1428 }), shoe: std(0x2a2f36, 0.55, 0.05), sole: std(0xd6dade, 0.7, 0), sock: std(0xe6e8ea, 0.9, 0),
    white: std(0xf4f1ea, 0.25, 0), iris: std(0x4a3524, 0.2, 0), dark: std(0x1a1d22, 0.45, 0.2),
    lead: cloth(1024, 768, (c, w, h) => {
      grain(c, w, h, '#2f4a78', '#40609a', '#22385e', 4000);
      // the wrap's front edge, a hand's breadth off the middle (u 0.06), stitched and bound
      const x = w * 0.075; c.fillStyle = 'rgba(8,14,28,0.55)'; c.fillRect(x + 3, 0, 9, h); c.fillStyle = '#9db4d6'; c.fillRect(x - 3, 0, 6, h);
      stitch(c, [[x - 14, 0], [x - 14, h]], '#6f8fc4'); stitch(c, [[0, h - 18], [w, h - 18]], '#6f8fc4');
      // two hip pockets
      for (const px of [w * 0.122, w * 0.878]) { c.strokeStyle = '#223a62'; c.lineWidth = 3; c.strokeRect(px - 36, h * 0.48, 72, 120); c.fillStyle = '#9db4d6'; c.fillRect(px - 36, h * 0.48, 72, 5); stitch(c, [[px - 31, h * 0.48 + 113], [px + 31, h * 0.48 + 113]], '#6f8fc4'); }
    }, { roughness: 0.6, emissive: 0x0b1428, side: THREE.DoubleSide }),
    plain: std(0x2f4a78, 0.58, 0.02, { emissive: 0x0b1428, side: THREE.DoubleSide }), trim: std(0x9db4d6, 0.5, 0.05),
    glass: new THREE.MeshPhysicalMaterial({ color: 0xbfe0e6, roughness: 0.05, metalness: 0, transparent: true, opacity: 0.34, clearcoat: 1, depthWrite: false }),
  };
  const add = (to, geo, mat, x = 0, y = 0, z = 0) => { const m = mesh(geo, mat, x, y, z); to.add(m); return m; };

  // ---- the trousers: a leg each, a few soft folds at the knee and where they break on the shoe
  const LEG = table([[7, 7.4, 8.4, -0.6], [12, 7, 7.9, -0.6], [24, 7, 7.7, -0.9], [36, 7.3, 7.9, -0.9], [48, 7.5, 7.8, 0], [62, 8.5, 8.9, 0.2], [76, 9.4, 10.3, 0], [90, 9, 10.6, 0]]);
  const fold = (phi, y) => 0.30 * Math.sin(phi * 3 + y * 0.35) * smooth(26, 8, y) + 0.22 * Math.sin(phi * 2 - y * 0.55) * Math.exp(-(((y - 46) / 9) ** 2));
  for (const s of [-1, 1]) {
    add(figure, body(LEG, 7, 90, { nu: 40, nv: 60, e: 2.1, wob: fold, cx: s * 9 }), M.scrub);
    add(figure, limb([[s * 9, 3, -1.6], [s * 9, 14, -1.2]], () => 3.9), M.sock);
    // the shoe: a closed clog on a pale sole, toed out a little
    const shoe = new THREE.Group(); shoe.position.set(s * 9, 0, -1); shoe.rotation.y = s * 0.13; figure.add(shoe);
    const W = table([[-8.5, 3.2, 3.4], [-6, 4, 5.4], [0, 4.2, 6.2], [6, 4.5, 5.6], [12, 4.8, 4], [16, 4.2, 3], [18.6, 2, 1.6]]);
    add(shoe, sheet(28, 34, (u, v) => { const z = -8.5 + 27.1 * v, [a, h] = W(z), k = v < 0.05 ? Math.sqrt(v / 0.05) : 1, t = Math.PI * u; return [Math.cos(t) * a * k * 1.02, 1.6 + Math.sin(t) ** 0.8 * h * k, z]; }), M.shoe).material.side = THREE.DoubleSide;
    const out = new THREE.Shape(); for (let i = 0; i <= 40; i++) { const v = i / 40, z = -8.9 + 27.9 * v, a = (W(Math.max(-8.5, Math.min(18.6, z)))[0] + 0.45) * Math.min(1, Math.sqrt(Math.min(v, 1 - v) / 0.05)); i ? out.lineTo(a, -z) : out.moveTo(a, -z); }
    for (let i = 40; i >= 0; i--) { const v = i / 40, z = -8.9 + 27.9 * v, a = (W(Math.max(-8.5, Math.min(18.6, z)))[0] + 0.45) * Math.min(1, Math.sqrt(Math.min(v, 1 - v) / 0.05)); out.lineTo(-a, -z); }
    const sole = new THREE.ExtrudeGeometry(out, { depth: 1.5, bevelEnabled: true, bevelSize: 0.2, bevelThickness: 0.2, bevelSegments: 2 }); sole.rotateX(-Math.PI / 2);
    add(shoe, sole, M.sole, 0, 0.2, 0);
  }
  // ---- the top, over the trousers' waist
  add(figure, body(TRUNK, 79, 151.5, { nu: 96, nv: 70, wob: (phi, y) => 0.35 * Math.sin(phi * 5 + 1) * smooth(108, 80, y) + 0.22 * Math.sin(phi * 3 + y * 0.4) * Math.exp(-(((y - 104) / 8) ** 2)) }), M.top);
  // ---- arms bent at the elbow, hands ready over the table's edge
  const P = (s, x, y, z) => [s * x, y, z], hands = [];
  for (const s of [-1, 1]) {
    const elbow = P(s, 25.6, 111.5, -1.5), wrist = P(s, 18.2, 104.5, 21.5);
    const path = [P(s, 14.5, 138.6, -1), P(s, 19.6, 136, -1.2), P(s, 22.6, 126, -2), P(s, 25, 115, -2.6), elbow, P(s, 24.4, 108.6, 4.5), P(s, 21.6, 106.4, 13), wrist];
    add(figure, limb(path, (t) => (t < 0.55 ? 4.6 - 1 * smooth(0.2, 0.55, t) : 4.1 - 1.25 * smooth(0.6, 1, t)), { nv: 60 }), M.skin);
    const cuff = 0.42;                                                      // the short sleeve ends above the elbow
    const curve = new THREE.CatmullRomCurve3(path.map((p) => new THREE.Vector3(...p)), false, 'centripetal'), sl = [];
    for (let i = 0; i <= 8; i++) sl.push(curve.getPointAt(cuff * i / 8).toArray());
    add(figure, limb(sl, (t) => (5.3 + 0.8 * Math.sqrt(Math.min(1, t / 0.3))) * (1 - 0.06 * t) + 0.18 * Math.sin(t * 16), { nu: 32, nv: 30 }), M.scrub);
    const hand = gloveHand(M.glove, null, -s); figure.add(hand.group); hands.push(hand);
    hand.pose({ f: [[18, 26, 14], [22, 30, 16], [26, 34, 18], [30, 38, 20]], thumb: [30, 14, 12], spread: 3 });
    const z = new THREE.Vector3(-s * 0.22, -0.1, 1).normalize(), x = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), z).normalize(), y = new THREE.Vector3().crossVectors(z, x);
    hand.group.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z)).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -s * 48 * D));
    hand.group.position.set(...wrist);
  }

  // ---- the neck and head, a cap and a mask
  add(figure, limb([[0, 145, -1.6], [0, 152, -0.9], [0, 158, 0], [0, 165, 1.2]], (t) => { const k = 1 - 0.45 * smooth(0.62, 1, t); return [(5.7 - 0.3 * t) * k, (5.9 - 0.3 * t) * k]; }, { nu: 32, nv: 24 }), M.skin);
  add(figure, onHead(72, 56, (u, v) => [(u - 0.5) * TAU, (v - 0.5) * Math.PI * 0.998, 0], { closeU: true }), M.skin);
  for (const s of [-1, 1]) {
    const eye = new THREE.Group(), at = headAt(s * 0.42, 0.055, -0.45); eye.position.set(...at); eye.rotation.y = s * 0.2; figure.add(eye);
    const ball = add(eye, new THREE.SphereGeometry(1.2, 20, 14), M.white); ball.scale.set(1.2, 0.78, 0.8);
    add(eye, new THREE.SphereGeometry(0.56, 18, 12), M.iris, -s * 0.1, 0, 0.8).scale.z = 0.5; add(eye, new THREE.SphereGeometry(0.26, 10, 8), M.dark, -s * 0.1, 0, 1).scale.z = 0.4;
    const lid = add(eye, new THREE.SphereGeometry(1.3, 20, 8, 0, TAU, 0, Math.PI * 0.4), M.skin); lid.scale.set(1.22, 0.84, 0.86); lid.rotation.x = 0.12;
    const under = add(eye, new THREE.SphereGeometry(1.3, 20, 8, 0, TAU, Math.PI * 0.7, Math.PI * 0.3), M.skin); under.scale.set(1.2, 0.84, 0.84);
    add(figure, cord([0.2, 0.34, 0.48, 0.62].map((a, i) => headAt(s * a, 0.215 + [0, 0.035, 0.035, -0.01][i], 0.1)), 0.24, false, 16), M.hair);    // the eyebrow
    // the ear: a rim round a shallow shell
    const ear = new THREE.Group(), e = headAt(s * 1.66, -0.03, 0.15); ear.position.set(...e); ear.rotation.set(0.12, s * 1.95, 0); figure.add(ear);
    add(ear, new THREE.SphereGeometry(1, 16, 12), M.skin).scale.set(1.45, 2.7, 0.55); add(ear, new THREE.TorusGeometry(1, 0.2, 8, 24), M.skin, 0, 0.2, 0.42).scale.set(1.35, 2.35, 1);
    // the mask's loop round it
    add(figure, cord([headAt(s * 1.1, -0.2, 0.75), headAt(s * 1.4, -0.02, 0.8), headAt(s * 1.72, 0.2, 1.1), headAt(s * 1.95, 0, 0.9), headAt(s * 1.8, -0.3, 0.7), headAt(s * 1.4, -0.45, 0.7), headAt(s * 1.1, -0.55, 0.75)], 0.11, false, 40), M.white);
  }
  const brim = (az) => 0.02 + 0.40 * (0.5 + 0.5 * Math.cos(az)) - 0.16 * smooth(2, 3, Math.abs(az));       // the cap's edge: the forehead, over the ears, the nape
  add(figure, onHead(72, 8, (u, v) => { const az = (u - 0.5) * TAU, back = smooth(1.35, 1.8, Math.abs(az)); return [az, brim(az) + 0.05 - (0.06 + 0.24 * back) * (1 - v), 0.18]; }, { closeU: true }), M.hair);
  add(figure, onHead(96, 30, (u, v) => { const az = (u - 0.5) * TAU, e = brim(az), el = e + (Math.PI / 2 - 0.001 - e) * v; return [az, el, 0.5 + 0.8 * Math.sin(Math.min(1, v * 1.25) * Math.PI) + 0.12 * Math.sin(az * 14) * smooth(0.02, 0.2, v) * smooth(0.8, 0.3, v)]; }, { closeU: true }), M.cap);
  add(figure, onHead(72, 3, (u, v) => { const az = (u - 0.5) * TAU; return [az, brim(az) - 0.01 + 0.11 * v, 0.72]; }, { closeU: true }), M.cap);
  for (const s of [-1, 1]) add(figure, limb([headAt(Math.PI + s * 0.05, -0.1, 0.9), headAt(Math.PI + s * 0.2, -0.32, 1.7), [s * 2.8, 155.5, -9.6]], () => [0.7, 0.14], { nu: 10, nv: 14 }), M.cap);    // its ties
  add(figure, onHead(48, 40, (u, v) => { const az = (u - 0.5) * 2.24, e1 = 0.0 - 0.17 * Math.abs(az / 1.12) ** 1.5, el = -0.98 + (e1 + 0.98) * v, mid = Math.cos(az / 1.12 * Math.PI / 2);
    return [az, el, 0.55 + 0.75 * mid * Math.sin(Math.PI * v) + 0.12 * Math.sin(v * 21) * mid]; }), M.mask);

  // ---- the lead apron: the body's own shape a size larger, open over the shoulders, with a strap each
  const apron = new THREE.Group(); figure.add(apron);
  const topY = (phi) => { const s = Math.abs(onBody(APRON, 132, phi)[0]) / APRON(132)[0]; return 138.5 - 1.6 * smooth(0.35, 0, s) - 14 * smooth(0.74, 1, s); };
  const hang = (phi, y) => 0.75 * Math.sin(phi * 6 + 0.6) * smooth(92, 52, y);
  const lead = (phi, y, off = 0) => onBody(APRON, y, phi, 2.4, off + hang(phi, y));
  add(apron, sheet(112, 60, (u, v) => { const phi = u * TAU, y = 50 + (topY(phi) - 50) * v; return lead(phi, y); }, { closeU: true }), M.lead);
  const ring = (f, n = 72) => Array.from({ length: n }, (_, i) => f(i / n * TAU));
  add(apron, cord(ring((p) => lead(p, topY(p), 0.05)), 0.42, true, 180), M.trim); add(apron, cord(ring((p) => lead(p, 50, 0.05)), 0.42, true, 180), M.trim);
  const strapAt = (s, x, w) => {                                     // over the shoulder at x: w 0 the front, 0.5 the top, 1 the back
    let lo = 128, hi = 151; for (let i = 0; i < 30; i++) { const m = (lo + hi) / 2; if (APRON(m)[0] + 0.45 > x) lo = m; else hi = m; }
    const k = Math.sin(w * Math.PI), y = 132.5 + (lo - 132.5) * k, [a, b, cz] = APRON(y), d = (b + 0.45) * Math.max(0, 1 - Math.min(1, x / (a + 0.45)) ** 2.4) ** (1 / 2.4);
    return [s * x, y + 0.35 * k, cz + (w < 0.5 ? d : -d)];
  };
  for (const s of [-1, 1]) {
    add(apron, sheet(8, 48, (u, v) => strapAt(s, s > 0 ? 8.8 + 5.6 * u : 14.4 - 5.6 * u, v)), M.plain);
    for (const x of [8.8, 14.4]) add(apron, cord(Array.from({ length: 25 }, (_, i) => strapAt(s, x, i / 24)), 0.36, false, 60), M.trim);
  }
  // the belt that takes the weight at the hips, its buckle at the front
  add(apron, sheet(96, 6, (u, v) => onBody(APRON, 101 + 4.4 * v, u * TAU, 2.4, 0.45 + 0.25 * Math.sin(v * Math.PI)), { closeU: true }), M.plain);
  for (const y of [101, 105.4]) add(apron, cord(ring((p) => onBody(APRON, y, p, 2.4, 0.45)), 0.18, true, 140), M.trim);
  const fz = APRON(103.2)[1] + APRON(103.2)[2] + 0.9;
  add(apron, rbox(6.4, 5.4, 0.9, 0.4), M.dark, -3, 103.2, fz); add(apron, rbox(4.2, 3.2, 0.5, 0.2), M.trim, -3, 103.2, fz + 0.42);

  // ---- the thyroid collar: a padded band round the neck, a bib over the breastbone; a dosimeter on it
  const collar = new THREE.Group(); figure.add(collar);
  const at = (phi, k, out) => {                                      // k 0 the lower edge .. 1 the upper
    const f = Math.max(0, Math.cos(phi)) ** 1.6, y0 = 149.6 - 7.6 * f, y1 = 154.8 - 1.6 * f, y = y0 + (y1 - y0) * k, fl = (1 - k) ** 1.5;
    return [Math.sin(phi) * (6.9 + 4.2 * fl + out), y, -0.7 + Math.cos(phi) * (7 + (Math.cos(phi) > 0 ? 3.4 : 2.4) * fl + out)];
  };
  add(collar, sheet(80, 26, (u, v) => { const t = v * TAU, k = 0.5 - 0.5 * Math.cos(t), o = 0.65 * Math.sin(t); return at(u * TAU, k * 0.94 + 0.03, 0.65 + pw2(o)); }, { closeU: true }), M.plain);
  add(collar, cord(ring((p) => at(p, 0.02, 0.65)), 0.42, true, 140), M.trim); add(collar, cord(ring((p) => at(p, 0.98, 0.65)), 0.36, true, 140), M.trim);
  const b = at(0.5, 0.42, 1.55), badge = new THREE.Group(); badge.position.set(...b); badge.rotation.set(-0.5, 0.5, 0); collar.add(badge);
  add(badge, rbox(2.6, 3.4, 0.7, 0.25), std(0xf2f4f6, 0.4, 0)); add(badge, rbox(2.0, 1.1, 0.3, 0.1), std(0xe2574c, 0.5, 0), 0, 0.75, 0.32); add(badge, rbox(1.1, 1.5, 0.6, 0.15), M.dark, 0, 2, -0.12);

  // ---- leaded glasses: thick wrap-round lenses, side shields, arms back over the ears
  const glasses = new THREE.Group(); figure.add(glasses);
  for (const s of [-1, 1]) {
    const lens = (u, v, o) => { const az = 0.09 + 0.72 * u, r = 0.07, k = Math.min(1, Math.min(u, 1 - u) / 0.16), el = 0.045 + (v - 0.5) * (0.36 - 0.07 * u) * Math.sqrt(1 - (1 - k) ** 2 * 0.55) - r * u * 0.35;
      const R = 11.1 + o; return [HEAD[0] + s * Math.sin(az) * R * 0.86, HEAD[1] + 11.6 * Math.sin(el), HEAD[2] + 0.1 + Math.cos(az) * R]; };
    add(glasses, sheet(20, 10, (u, v) => lens(s > 0 ? u : 1 - u, v, 0)), M.glass);
    const rim = []; for (let i = 0; i <= 12; i++) rim.push(lens(i / 12, 0, 0)); for (let i = 1; i <= 5; i++) rim.push(lens(1, i / 6, 0)); for (let i = 12; i >= 0; i--) rim.push(lens(i / 12, 1, 0)); for (let i = 5; i >= 1; i--) rim.push(lens(0, i / 6, 0));
    add(glasses, cord(rim, 0.3, true, 90), M.dark);
    const o0 = lens(1, 0.62, 0), side = (u, v) => { const p = lens(1, v, 0), e = headAt(s * 1.35, 0.03 + (v - 0.5) * 0.14, 1); return [0, 1, 2].map((k) => p[k] + (e[k] - p[k]) * u); };
    add(glasses, sheet(8, 8, (u, v) => side(s > 0 ? u : 1 - u, v)), M.glass);
    add(glasses, limb([o0, headAt(s * 1.3, 0.07, 1.15), headAt(s * 1.62, 0.2, 0.95), headAt(s * 1.92, 0.02, 0.8)], () => [0.22, 0.5], { nu: 12, nv: 24 }), M.dark);
  }
  add(glasses, cord([-1, -0.4, 0.4, 1].map((k) => [k * 0.95, HEAD[1] + 0.9 + 0.35 * (1 - k * k), HEAD[2] + 11.1 + 0.25 * (1 - k * k)]), 0.34, false, 16), M.dark);

  g.traverse((o) => { if (o.isMesh) { o.castShadow = o.material !== M.glass; o.receiveShadow = true; } });
  return { g, body: figure, apron, collar, glasses, hands, M };
}
// the pad's thickness round its section, fuller in the middle
const pw2 = (o) => Math.sign(o) * Math.sqrt(Math.abs(o)) * 0.75;
