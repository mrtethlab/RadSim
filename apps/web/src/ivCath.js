/* ============================================================================
   THE CATHETER — the closed-system catheter as it comes out of its pack, part by part, and as it goes into
   the sharps container. Used by ivKit.js, which places and moves it; the numbers the line's far end is laid
   by (LINE) are here with the shapes they belong to.

   What moves against what:
     hub      the catheter's: a clear body on its coloured wings, the side port the tubing leaves by
     shield   the darker grey front piece, hooked onto the hub behind it, a ribbed tab standing at its front.
              Pushed by the tab, it goes forward with the hub, along the needle
     housing  the lighter grey back piece, which holds the needle. Drawn back, it brings the needle out
              through the front piece, which closes over the point and comes away with it: SHUT is how far
              apart the two are then

   Frame, cm: +x to the needle's tip, +y out of the skin, +z the right-hand side. hub, shield: 0 is the hub's
   middle, its nose at +0.46. housing: its 0 is 0.45 behind that.
   ============================================================================ */
import * as THREE from 'three';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { mesh, cyl, canvasTex, lathe, slab } from './solids.js';
import { rbox, sheet, smooth, table } from './anim/kit/form.js';
import { add, shade, print } from './ivStuff.js';

export const SHUT = 5.55;
export const NEEDLE = 7.2, AT_HUB = -0.45;
// the far end of the line: how long the barrel is ahead of its own 0 (the tubing joins there), and its mouth
export const PORT = { join: 2.75, mouth: -0.6 };

/* A tube cut on a slant at its +y end, hollow: the needle. The point is on the +x side, which in the kit is
   toward the skin: the bevel faces up. */
export function cut(r, h, bev, r0 = r, seg = 24) {
  const g = new THREE.CylinderGeometry(r0, r0, h, seg, 1, true), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) if (p.getY(i) > 0) p.setY(i, h / 2 - bev * (0.5 - p.getX(i) / (2 * r0)));
  p.needsUpdate = true; g.computeVertexNormals(); return g;
}
const pw = (v, e) => Math.sign(v) * Math.abs(v) ** e;
// a squared-off oval across the axis: its half width, top and bottom, how square; t from the right side over the top
const oval = (w, top, bot, n, t) => [(top + bot) / 2 + (top - bot) / 2 * pw(Math.sin(t), 2 / n), w * pw(Math.cos(t), 2 / n)];
// something flat, standing on the axis' top side: an outline in the x, z plane, h thick
const plate = (pts, h, bevel = 0.012) => slab(pts.map(([x, z, r = 0.02]) => [x, -z, r]), h, bevel).rotateX(-Math.PI / 2);

/* The front piece: a squared block under a round barrel, its sides drawn in; an arrow on a flat of the barrel;
   the ribbed tab across its front, which the finger pushes. */
function buildShield(M) {
  const g = new THREE.Group(), dark = M.std(0x8d9096, 0.46), low = M.std(0x777b81, 0.55), X0 = -1.3, X1 = -4.15;
  const row = table([[-X0, 0.45, 0.06, -0.36], [1.7, 0.46, 0.07, -0.35], [2.15, 0.41, 0.07, -0.3], [2.6, 0.42, 0.07, -0.3], [3.1, 0.47, 0.07, -0.35], [-X1, 0.4, 0.05, -0.33]]);
  const block = sheet(64, 40, (u, v) => {
    const t = u * 2 * Math.PI, k = v * 40, end = k < 3 || k > 37, q = Math.max(0, Math.min(1, (k - 3) / 34)), x = -X0 + (X1 - X0) * -q, [w, top, bot] = row(x), s = !end ? 1 : k < 3 ? [0, 0.9, 0.98][Math.round(k)] : [0.98, 0.9, 0][Math.round(k) - 38];
    const [y, z] = oval(w * s, top - (1 - s) * 0.2, bot + (1 - s) * 0.2, 7, t); return [-x - (k < 3 ? [0, 0, 0.02][Math.round(k)] : 0), y, z];
  }, { closeU: true });
  add(g, mesh(toCreasedNormals(block, 0.7), dark));
  // the barrel, a little flat on top, and the step it stands on
  const barrel = sheet(48, 30, (u, v) => {
    const t = u * 2 * Math.PI, k = v * 30, x = k < 3 ? -1.46 : k > 27 ? X1 : -1.46 + (X1 + 1.46) * (k - 3) / 24, s = k < 3 ? [0, 0.92, 0.98][Math.round(k)] : k > 27 ? [0.98, 0.92, 0][Math.round(k) - 28] : 1, r = 0.325 - 0.02 * smooth(-3, -4.1, x);
    return [x, 0.1 + s * r * pw(Math.sin(t), 0.86), s * r * pw(Math.cos(t), 0.92)];
  }, { closeU: true });
  add(g, mesh(toCreasedNormals(barrel, 0.8), dark), mesh(rbox(1.9, 0.05, 0.8, 0.02, 2), dark, -2.35, 0.09, 0));
  add(g, mesh(plate([[-1.86, 0.22, 0.03], [-2.95, 0.2, 0.03], [-2.95, -0.2, 0.03], [-1.86, -0.22, 0.03]], 0.05), dark, 0, 0.405, 0));
  // (which way it is pushed)
  add(g, mesh(plate([[-1.95, 0], [-2.28, 0.16], [-2.28, 0.07], [-2.78, 0.07], [-2.78, -0.07], [-2.28, -0.07], [-2.28, -0.16]], 0.03, 0.008), low, 0, 0.437, 0));
  // the tab: a fan across the front, ribbed over its edge and down its back
  const N = 150, rib = (a) => 0.5 + 0.5 * Math.cos(a * 21), tab = sheet(N, 14, (u, v) => {
    const a = (u - 0.5) * 2.2, e = Math.min(1, Math.min(u, 1 - u) / 0.05), end = Math.sqrt(1 - (1 - e) ** 2), hi = 0.3 + (0.43 - 0.03 * rib(a)) * (0.35 + 0.65 * end), lo = 0.2;
    // round its section: up the front, over the edge, down the back
    const P = [[0, lo], [0, hi - 0.05], [0.015, hi - 0.01], [0.05, hi], [0.12, hi], [0.155, hi - 0.015], [0.17, hi - 0.05], [0.175, hi - 0.12], [0.18, hi - 0.2], [0.19, lo + 0.08], [0.2, lo]], i = Math.min(P.length - 1, Math.round(v * 14 * (P.length - 1) / 14)), [d, r] = P[i];
    const back = d > 0.1 ? 0.05 * rib(a) * smooth(lo + 0.05, lo + 0.12, r) : 0; return [-1.29 - (d - back) * (0.5 + 0.5 * end), 0.08 + r * Math.cos(a), r * Math.sin(a)];
  });
  add(g, mesh(tab, M.std(0x8d9096, 0.46, 0, { side: THREE.DoubleSide })));
  // where the needle comes through
  add(g, mesh(cyl(0.1, 0.1, 0.02, 'x', 18), M.std(0x2c2e31, 0.8), X1 - 0.005, 0.1 - 0.1));
  return shade(g);
}

/* The back piece: a round barrel, open behind on a soft plug, its two cheeks carried forward along the front
   piece's sides, a square notch between them over the top. */
function buildGrip(M) {
  const g = new THREE.Group(), mark = M.std(0xb4b7bd, 0.5), O = -AT_HUB;                  // (drawn in the hub's frame)
  const X0 = -5.55, W = table([[-X0 * -1, 0.44], [-5.2, 0.475], [-4.7, 0.5], [-4.1, 0.555], [-3.5, 0.6], [-3.2, 0.605], [-2.9, 0.57]]), T = table([[X0, 0.4], [-5.1, 0.455], [-4.5, 0.49], [-3.9, 0.515], [-3.5, 0.51], [-2.9, 0.46]]), B = table([[X0, -0.42], [-5.1, -0.455], [-4.4, -0.46], [-3.7, -0.45], [-3.2, -0.42], [-2.9, -0.38]]);
  const front = (t) => { const s = Math.sin(t); return s > 0 ? -2.98 - 0.67 * smooth(0.5, 0.68, s) - 0.1 * smooth(0, 0.5, s) : -2.98 - 0.42 * smooth(0, 0.8, -s) ** 0.8; };
  // (the cheeks stand a little proud, from a curved edge)
  const cheek = (x, t) => { const side = Math.asin(Math.min(1, Math.abs(Math.sin(t)))), f = Math.max(0, (x + 5.35) / 1.15); return 0.05 * smooth(0.13, -0.05, side - 1.02 * Math.min(1, f) ** 0.6) * smooth(0, 0.08, f); };
  const nv = 128, at = (x, t, inner = 0) => { const q = Math.max(X0, x), n = 2.3 + 1.0 * smooth(-4.8, -3.4, q); return oval(W(q)[0] + cheek(q, t) - inner, T(q)[0] + 0.3 * cheek(q, t) - inner, B(q)[0] - 0.3 * cheek(q, t) + inner, n, t); };
  const shell = sheet(168, nv, (u, v) => {
    const t = u * 2 * Math.PI, k = Math.round(v * nv), F = front(t), hole = (x, r) => [x, r * Math.sin(t) - 0.01, r * Math.cos(t)], scaled = (x, s) => { const [y, z] = at(X0, t); return [x, y * s, z * s]; };
    const p = k === 0 ? hole(X0 + 0.14, 0.15) : k === 1 ? hole(X0 + 0.02, 0.165) : k === 2 ? hole(X0 - 0.005, 0.185) : k === 3 ? scaled(X0 - 0.01, 0.78) : k === 4 ? scaled(X0, 0.92) : k === 5 ? scaled(X0 + 0.035, 0.98)
      : k <= nv - 8 ? (() => { const f = (k - 6) / (nv - 14), x = X0 + 0.09 + (F - X0 - 0.09) * f; return [x, ...at(x, t)]; })()
        : (() => { const [dx, d] = [[0.03, 0.012], [0.045, 0.04], [0.035, 0.07], [0.0, 0.085], [-0.2, 0.09], [-0.5, 0.09], [-0.9, 0.1], [-0.9, 0.3]][k - nv + 7] || [-0.9, 0.3]; return [F + dx, ...at(F - 0.02, t, d)]; })();
    return [p[0] + O, p[1], p[2]];
  }, { closeU: true });
  add(g, mesh(shell, M.std(0xc9cbd1, 0.4, 0, { side: THREE.DoubleSide })), mesh(cyl(0.16, 0.16, 0.05, 'x', 24), M.std(0xe9d6c0, 0.7), X0 + 0.12 + O));
  // which way it is drawn: a mark on its back, and the dimples a thumb finds at its sides
  const up = (x) => T(x)[0] - 0.004;
  for (const [x0, z0, x1, z1] of [[-4.72, 0, -4.44, 0.15], [-4.72, 0, -4.44, -0.15], [-4.25, 0.15, -4.25, -0.15]]) { const L = Math.hypot(x1 - x0, z1 - z0), b = mesh(rbox(L + 0.04, 0.03, 0.045, 0.012, 2), mark, (x0 + x1) / 2 + O, up((x0 + x1) / 2), (z0 + z1) / 2); b.rotation.y = -Math.atan2(z1 - z0, x1 - x0); add(g, b); }
  for (const s of [-1, 1]) for (let i = 0; i < 3; i++) { const x = -3.55 - 0.38 * i, d = mesh(new THREE.SphereGeometry(0.05, 14, 10), mark, x + O, -0.17, s * (W(x)[0] + 0.02)); d.scale.set(1, 1, 0.45); add(g, d); }
  return shade(g);
}

/* The hub: a clear stepped body with two rings on it, coloured within; a pale collar behind, where the front
   piece takes hold; a clear side port; and the wings, one flat plate of the gauge's colour. */
function buildHub(M, tint) {
  const hub = new THREE.Group(), clear = (o = 0.24, e = 0.6) => M.clear(0xf2f7fb, o, e), Gt = M.gloss(tint, { roughness: 0.36, side: THREE.DoubleSide, bumpMap: moulded(), bumpScale: 1.6 });
  add(hub, mesh(lathe([[0.075, 0.45], [0.13, 0.47], [0.172, 0.455], [0.178, 0.37], [0.15, 0.345], [0.15, 0.13], [0.185, 0.06], [0.232, 0.02], [0.232, -0.2], [0.268, -0.215], [0.268, -0.285], [0.236, -0.3], [0.236, -0.37], [0.268, -0.385], [0.268, -0.455], [0.236, -0.47], [0.236, -0.9]], 'x', 40), clear()));
  add(hub, mesh(lathe([[0.062, 0.34], [0.075, 0.12], [0.13, 0.0], [0.15, -0.14], [0.15, -0.3]], 'x', 28), M.clear(tint, 0.62, 0.35)));
  add(hub, mesh(lathe([[0.12, -1.36], [0.2, -1.36], [0.25, -1.34], [0.25, -0.9], [0.244, -0.87], [0.05, -0.86]], 'x', 36), M.gloss(new THREE.Color(0xf3f5f7).lerp(tint, 0.13), { roughness: 0.3 })));
  // the side port, off to the back on the left
  const d = new THREE.Vector3(-0.8, 0.03, -0.58).normalize(), port = mesh(lathe([[0.12, 0], [0.135, 0.05], [0.14, 0.62], [0.185, 0.66], [0.195, 0.72], [0.185, 0.95], [0.13, 0.97]], 'x', 28), clear(0.26, 0.6));
  port.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), d); port.position.set(-0.52, 0, -0.08); add(hub, port);
  /* the wings: as one plate, its front edge nearly straight across, its back edges swept to the front piece; each
     side a sheet, so that it can lie down on the skin (ivKit.js conform) */
  const wings = [], TIP = 1.2, f = (z) => -0.16 - 0.4 * z / TIP, b = (z) => -1.58 + 0.72 * smooth(0.32, 1.32, z) ** 0.9;
  for (const sd of [1, -1]) {
    const nu = 48, nv = 22, geo = sheet(nu, nv, (u, v) => {
      const z = 0.06 + (TIP - 0.06) * (1 - (1 - v) ** 1.3), r = 0.2, e = Math.max(0, (z - (TIP - r)) / r), end = Math.sqrt(Math.max(0.0004, 1 - e * e)), c = Math.cos(u * 2 * Math.PI), t = Math.sin(u * 2 * Math.PI), m = (f(z) + b(z)) / 2 + 0.06 * e * e, h = (f(z) - b(z)) / 2 - r * (1 - end);
      return [m + Math.max(0.01, h) * pw(c, 0.3), -0.165 + 0.026 * pw(t, 0.5), sd * z];
    }, { closeU: true });
    if (sd < 0) { const ix = geo.index.array; for (let i = 0; i < ix.length; i += 3) { const t = ix[i]; ix[i] = ix[i + 1]; ix[i + 1] = t; } geo.computeVertexNormals(); }
    // (the moulded marks lie by where a point is on the plate, not round its section)
    const p = geo.attributes.position, uv = geo.attributes.uv; for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) + 1.7) / 1.7, Math.abs(p.getZ(i)) / 1.25);
    const w = mesh(geo, Gt); w.frustumCulled = false; const rest = p.array.slice();
    w.userData = { rest, over: Float32Array.from({ length: rest.length / 3 }, (_, i) => rest[3 * i + 1] + 0.195) }; hub.add(w); wings.push(w);
  }
  add(hub, mesh(plate([[-0.14, 0.12, 0.05], [-1.42, 0.2, 0.05], [-1.42, -0.2, 0.05], [-0.14, -0.12, 0.05]], 0.06, 0.02), Gt, 0, -0.16, 0));
  // the plate drawn up round the body's sides, which carries it
  add(hub, mesh(sheet(24, 10, (u, v) => { const a = Math.PI * (1.0 + u) + (0.5 - u) * 0.5, x = -0.24 - 0.66 * v, r = 0.246; return [x, r * Math.sin(a), r * Math.cos(a)]; }), M.clear(tint, 0.6, 0.3)));
  return { hub, wings };
}
// the wings' moulding: a rim round each tip's mark, a fine border
let mould = null;
function moulded() {
  mould ||= canvasTex(256, 256, (c, W, H) => { c.fillStyle = '#777'; c.fillRect(0, 0, W, H); c.strokeStyle = '#c8c8c8'; c.lineWidth = 5; c.beginPath(); c.ellipse((1.7 - 0.72) / 1.7 * W, H * (1 - 0.95 / 1.25), 0.1 / 1.7 * W, 0.1 / 1.25 * H, 0, 0, 7); c.stroke(); });
  mould.userData.shared = true; mould.colorSpace = THREE.NoColorSpace; return mould;
}

/* The clip on the tubing: a strap bent round at one end into a hook, and hinged on the other an arm with a point
   that is caught under it. The arm is the pivot's: turned down, it pinches the tubing flat. */
function buildClip(M) {
  const g = new THREE.Group(), pivot = new THREE.Group(), W = 0.5; pivot.position.set(-0.62, 0.02, 0);
  add(g, mesh(slab([[-0.86, -0.21, 0.1], [0.62, -0.21, 0.22], [0.86, 0.06, 0.2], [0.84, 0.42, 0.16], [0.6, 0.62, 0.12], [0.33, 0.6, 0.05], [0.31, 0.44, 0.05], [0.42, 0.42, 0.03], [0.52, 0.47, 0.05], [0.7, 0.33, 0.1], [0.72, 0.09, 0.12], [0.56, -0.09, 0.12], [-0.86, -0.1, 0.05]], W, 0.04), M.navy), pivot);
  const ring = new THREE.Shape(); ring.absarc(0, 0.09, 0.27, 0, 2 * Math.PI); const hole = new THREE.Path(); hole.absarc(0, 0.09, 0.145, 0, 2 * Math.PI, true); ring.holes.push(hole);
  add(pivot, mesh(new THREE.ExtrudeGeometry(ring, { depth: W - 0.06, bevelEnabled: true, bevelSize: 0.02, bevelThickness: 0.03, bevelSegments: 2, curveSegments: 28 }).translate(0, 0, -(W - 0.06) / 2), M.navy));
  add(pivot, mesh(slab([[0.1, 0.24, 0.05], [0.24, 0.03, 0.04], [0.42, 0.06, 0.05], [0.52, 0.15, 0.04], [0.66, 0.2, 0.04], [1.06, 0.34, 0.02], [1.1, 0.4, 0.02], [0.98, 0.42, 0.03], [0.6, 0.42, 0.05]], W, 0.04), M.navy));
  for (let i = 0; i < 4; i++) add(pivot, mesh(rbox(0.035, 0.04, W * 0.8, 0.014, 1), M.navy, 0.55 + i * 0.1, 0.42, 0));
  return { clampM: g, pivot };
}

/* The line's end: the barrel that says how fast it may be injected, waisted, an ear at each side of its mouth,
   a collar of the gauge's colour before and behind; the luer; and the frosted cap over that. */
function buildPort(M, tint, rate) {
  const port = new THREE.Group(), G = M.gloss(tint, { roughness: 0.4 }), J = PORT.join, R = table([[-0.18, 0.2], [-0.12, 0.33], [0.02, 0.36], [0.3, 0.35], [0.75, 0.305], [1.2, 0.3], [1.62, 0.33], [1.9, 0.325], [2.12, 0.25], [2.18, 0.2]]);
  const word = canvasTex(1024, 1024, (c, W, H) => {
    c.fillStyle = '#1c2566'; c.fillRect(0, 0, W, H); c.fillStyle = '#eef1f8'; c.textAlign = 'center';
    // (along the canvas the barrel's length, from its mouth; once to a side)
    for (const y of [H * 0.25, H * 0.75]) { print.font(c, 150); c.fillText(rate.toFixed(1), W * 0.36, y + 26); c.fillText('325', W * 0.68, y + 26); print.font(c, 58); c.fillText('mL/sec', W * 0.36, y + 88); c.fillText('PSI', W * 0.68, y + 88); }
  });
  const body = sheet(80, 56, (u, v) => {
    const x = -0.18 + 2.36 * v, a = u * 2 * Math.PI, ear = 0.13 * Math.exp(-(((x - 0.06) / 0.1) ** 2)) * Math.max(0, Math.abs(Math.cos(a)) - 0.86) / 0.14, r = R(x)[0] + ear, flat = 1 - 0.1 * smooth(0.2, 0.7, x) * smooth(1.7, 1.2, x);
    return [x, r * Math.sin(a) * flat, r * Math.cos(a)];
  }, { closeU: true });
  { const uv = body.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getY(i), uv.getX(i)); body.index.array.reverse(); body.computeVertexNormals(); const n = body.attributes.normal, S = 81; for (let j = 0; j <= 56; j++) { const a = j * S, b = a + 80, x = n.getX(a) + n.getX(b), y = n.getY(a) + n.getY(b), z = n.getZ(a) + n.getZ(b), l = Math.hypot(x, y, z) || 1; n.setXYZ(a, x / l, y / l, z / l); n.setXYZ(b, x / l, y / l, z / l); } }
  add(port, mesh(body, M.gloss(0xffffff, { map: word, roughness: 0.42 })));
  for (const s of [-1, 1]) for (let i = 0; i < 3; i++) add(port, mesh(new THREE.SphereGeometry(0.028, 12, 8), G, 0.72 + i * 0.26, -0.1, s * 0.292));
  // the collars, one over the tubing, one at the mouth
  add(port, mesh(lathe([[0.2, 2.1], [0.205, 2.2], [0.19, 2.42], [0.185, J - 0.04], [0.17, J], [0.1, J - 0.02]], 'x', 32), G), mesh(lathe([[0.1, -0.45], [0.22, -0.45], [0.24, -0.42], [0.24, -0.2], [0.235, -0.16], [0.2, -0.1]], 'x', 32), G));
  const portTip = mesh(lathe([[0.1, -0.6], [0.155, -0.6], [0.165, -0.56], [0.18, -0.42], [0, -0.42]], 'x', 28), M.gloss(0xf2f6f9, { roughness: 0.25 })); add(port, portTip);
  for (const a of [0, Math.PI]) add(port, mesh(rbox(0.07, 0.05, 0.16, 0.02, 2), portTip.material, -0.53, Math.cos(a) * 0.185, 0));
  const portCap = new THREE.Group(); portCap.position.x = -0.85; port.add(portCap);
  add(portCap, mesh(sheet(72, 20, (u, v) => { const a = -u * 2 * Math.PI, x = 0.37 - 1.1 * v, r = (v > 0.86 ? 0.262 : 0.222 + 0.012 * v) * (1 + 0.035 * (0.5 + 0.5 * Math.cos(a * 12)) * smooth(0, 0.1, v) * smooth(0.86, 0.8, v)); return [x, r * Math.cos(a), r * Math.sin(a)]; }, { closeU: true }), M.clear(0xf3f7fa, 0.42, 0.5)), mesh(lathe([[0, -0.72], [0.235, -0.72], [0.262, -0.7], [0.262, -0.6]], 'x', 28), M.clear(0xf3f7fa, 0.55, 0.45)), mesh(lathe([[0.15, 0.3], [0.13, -0.25], [0, -0.27]], 'x', 24), M.clear(0xffffff, 0.35, 0.4)));
  return { port, portTip, portCap };
}

/* The line as it lies, each way the same points: held behind the hub; bent short in its pack; and laid on the
   skin once the needle is out of its way: straight back, out by a dressing's notch. clip: which point it is on. */
const LINE = (() => {
  const way = (mid, end, clip = 4) => { const j = PORT.join; return { curve: [[-1.05, 0.01, -0.46], ...mid, [end[0] + j - 0.1, end[1], end[2]]], clamp: [mid[clip - 1][0], 0.12, mid[clip - 1][2]], port: end, clip }; };
  return {
    rest: way([[-1.7, 0.04, -0.94], [-2.5, 0.05, -1.75], [-3.5, 0.05, -2.75], [-4.85, 0.05, -3.25], [-5.75, 0.05, -3.35]], [-9.3, 0.05, -3.35]),
    packed: way([[-1.6, 0.05, -0.92], [-2.05, 0.05, -1.45], [-2.4, 0.05, -2.0], [-3.1, 0.05, -2.42], [-3.75, 0.05, -2.5]], [-6.95, 0.05, -2.5]),
    laid: way([[-1.75, 0.04, -0.88], [-2.6, 0.05, -1.0], [-3.9, 0.05, -0.5], [-5.5, 0.05, -0.15], [-6.3, 0.05, -0.1]], [-9.75, 0.05, -0.1]),
  };
})();

export function buildCatheter(M, gauge, spec) {
  const kit = new THREE.Group(), tint = new THREE.Color(spec.color), od = 0.045 * spec.odMM / 1.1;
  const needle = mesh(cut(od, NEEDLE, 0.17), M.needle); needle.rotation.z = -Math.PI / 2; needle.position.x = -NEEDLE / 2;
  const lumen = mesh(cut(od, NEEDLE - 0.01, 0.17, od * 0.73), new THREE.MeshBasicMaterial({ color: 0x1a0c0e, side: THREE.BackSide })); needle.add(lumen);
  // the catheter, along its own +y: it narrows to its tip
  const k = od / 0.045, cathM = mesh(lathe([[0.05 * k, -1.25], [0.069 * k, -1.25], [0.067 * k, 0.6], [0.061 * k, 1.1], [0.05 * k, 1.25], [0.046 * k, 1.25]], 'y', 24), M.clear(0xf6f8fa, 0.5, 0.45)); cathM.rotation.z = -Math.PI / 2; cathM.position.x = -1.4;
  const { hub, wings } = buildHub(M, tint), shield = buildShield(M), housing = buildGrip(M);
  // the flash chamber, on the needle within the hub (the film finds it here), and the blood that fills it back from its front
  const chamber = mesh(lathe([[0.1, 0.02], [0.155, 0], [0.16, -0.36], [0.1, -0.4]], 'x', 28), M.clear(0xffffff, 0.16, 0.6));
  const flashFill = mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.34, 20).translate(0, -0.17, 0), new THREE.MeshStandardMaterial({ color: 0x9a0a12, roughness: 0.25, envMap: M.env, envMapIntensity: 0.4 }));
  flashFill.rotation.z = -Math.PI / 2; flashFill.position.x = -0.01; housing.children.unshift(chamber); chamber.parent = housing; housing.add(flashFill);

  // the sheath over the needle until it is used
  const sheath = new THREE.Group();
  add(sheath, mesh(lathe([[0.24, -2.6], [0.262, -2.6], [0.262, -2.42], [0.225, -2.38], [0.185, 0.1], [0.14, 0.62], [0.06, 0.7], [0, 0.7]], 'x', 32), M.clear(0xe2eef8, 0.2, 0.6)));
  for (let i = 0; i < 8; i++) { const a = i / 8 * 2 * Math.PI; add(sheath, mesh(rbox(0.5, 0.035, 0.03, 0.01, 1), M.clear(0xe2eef8, 0.45, 0.4), -2.1, Math.cos(a) * 0.222, Math.sin(a) * 0.222)); }

  // the extension set: tubing with the blood in it, the clip, the barrel at its end under a cap
  const tubing = mesh(new THREE.BufferGeometry(), M.clear(0xf6fafc, 0.2, 0.6)), bloodTube = mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial({ color: 0x7c0b14, roughness: 0.3, envMap: M.env, envMapIntensity: 0.4 }));
  tubing.frustumCulled = bloodTube.frustumCulled = false;
  const { clampM, pivot } = buildClip(M), { port, portTip, portCap } = buildPort(M, tint, spec.rateMLs);
  const ext = add(new THREE.Group(), tubing, bloodTube, clampM, port);
  shade(add(kit, needle, cathM, hub, shield, housing, ext, sheath)); kit.visible = false;
  return { kit, needle, needleLumen: lumen, cathM, hub, shield, housing, chamber, flashFill, ext, clampM, clampJaw: pivot, wings, sheath, port, portCap, portTip, bloodTube, tubing, extRest: LINE.rest, extPack: LINE.packed, extLaid: LINE.laid, extAt: LINE.rest, drapeKey: '' };
}

/* The needle as it comes out: the back piece drawn off as far as it goes, the bare needle between, its point shut
   in the front piece. Its middle at 0. */
export function buildSpent(M) {
  const g = new THREE.Group(); g.visible = false; const mid = 6.2, s = buildShield(M), h = buildGrip(M);
  s.position.x = mid; h.position.x = mid + AT_HUB - SHUT; const n = mesh(cut(0.045, NEEDLE, 0.17), M.needle); n.rotation.z = -Math.PI / 2; n.position.x = mid + 3.1 - SHUT - NEEDLE / 2; add(g, s, h, n);
  return shade(g);
}
