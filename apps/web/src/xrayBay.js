/* ============================================================================
   THE X-RAY ROOM'S WALLS, CEILING AND LIGHT
   ============================================================================
   A radiography room of about 4.7 x 5.3 m round the equipment (room.js), in the same frame: cm, the floor
   at y = 0, the table's middle at x = z = 0. The control room's lead-glass window and the staff door are in
   the left wall, the wall stand stands before a timber panel at the table's foot end, lead aprons hang on
   their rack beside it, the patients' double door is on the right, and a bench with a basin, the cupboards
   and the positioning foams are at the head end. An X-RAY ON lamp is over the window and each door. The walls are
   seen only from inside, so the room can be looked into from anywhere, and what hangs on a wall (or from
   the ceiling) is hidden with it. Fetched when the x-ray room is opened (app.js needBay). */
import * as THREE from 'three';
import { environment } from './studio.js';
import { rbox, cord } from './anim/kit/form.js';
import { mesh, cyl, canvasTex, decal, slab, lathe } from './solids.js';
import { ROOM } from './core/xrayRoom.js';

const FONT = '"Barlow Condensed", Arial, sans-serif';

export function buildXrayBay(renderer, { over: rails } = {}) {
  const env = environment(renderer), g = new THREE.Group(), { x0, x1, z0, z1, H } = ROOM, W = x1 - x0, D = z1 - z0, xm = (x0 + x1) / 2, zm = (z0 + z1) / 2; g.name = 'xrayBay';
  const std = (color, roughness = 0.5, metalness = 0, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness, metalness, envMap: env, envMapIntensity: metalness > 0.4 ? 0.9 : 0.4, ...extra });
  const M = { white: std(0xeef0f1, 0.42), frame: std(0xc7cdd1, 0.45), grey: std(0x8f989f, 0.5), dark: std(0x2b3136, 0.5), steel: std(0xc4cacf, 0.3, 0.6), wood: std(0xb99c78, 0.5) };
  const panel = (draw, w, h, px = 512, extra = {}) => decal(canvasTex(px, Math.round(px * h / w), draw), w, h, { transparent: false, ...extra });
  let s = 11; const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };

  // the floor: welded vinyl with a darker border, a field under the table and a lane to the wall stand
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, D).rotateX(-Math.PI / 2), std(0xffffff, 0.44, 0.02, { envMapIntensity: 0.26, map: canvasTex(1410, Math.round(1410 * D / W), (c, w, h) => {
    const k = w / W, X = (x) => (x - x0) * k, Z = (z) => (z - z0) * k; c.fillStyle = '#5f6c74'; c.fillRect(0, 0, w, h); c.fillStyle = '#a9b0b0'; c.fillRect(X(x0 + 20), Z(z0 + 20), (W - 40) * k, (D - 40) * k);
    c.fillStyle = '#92a2a7'; c.beginPath(); c.roundRect(X(-78), Z(-158), 156 * k, 316 * k, 42 * k); c.fill(); c.beginPath(); c.roundRect(X(-146), Z(z0 + 20), 92 * k, 172 * k, 30 * k); c.fill();
    for (let i = 0; i < 13000; i++) { c.fillStyle = `rgba(${rnd() < 0.5 ? '255,255,255' : '38,50,58'},${0.03 + 0.07 * rnd()})`; c.fillRect(rnd() * w, rnd() * h, 2, 2); }
    c.strokeStyle = 'rgba(58,72,80,.25)'; c.lineWidth = 2; for (const x of [-170, 110]) { c.beginPath(); c.moveTo(X(x), 0); c.lineTo(X(x), h); c.stroke(); }
  }) })); floor.position.set(xm, 0, zm); floor.receiveShadow = true; g.add(floor);

  // the walls: painted, a wipe-clean dado, a coved skirting
  const paint = (w, more) => std(0xffffff, 0.78, 0, { envMapIntensity: 0.28, map: canvasTex(Math.round(w * 2), H * 2, (c, cw, ch) => {
    c.fillStyle = '#e1e4e2'; c.fillRect(0, 0, cw, ch); c.fillStyle = '#a8bcc0'; c.fillRect(0, ch - 208, cw, 208); c.fillStyle = 'rgba(70,90,98,.4)'; c.fillRect(0, ch - 210, cw, 3); c.fillStyle = 'rgba(80,92,98,.13)'; for (let x = 0; x < cw; x += 244) c.fillRect(x, 0, 2, ch); more?.(c, cw, ch);
  }) });
  const walls = [], wall = (w, x, z, ry, more) => {
    const q = new THREE.Group(); q.position.set(x, 0, z); q.rotation.y = ry; const m = new THREE.Mesh(new THREE.PlaneGeometry(w, H), paint(w, more)); m.position.y = H / 2; m.receiveShadow = true; const at = new THREE.Group(); q.add(m, at); g.add(q);
    at.add(mesh(rbox(w, 10, 2, 0.8), std(0x56636b, 0.6), 0, 5, 0.6)); walls.push({ at, p: [x, z], n: [Math.sin(ry), Math.cos(ry)] }); return at;
  };
  // (the wall behind the stand: battens of pale oak round the stand's column)
  const oak = (c, cw, ch) => { const a = cw * (-100 - 62 - x0) / W, b = cw * (-100 + 62 - x0) / W, n = 14, bw = (b - a) / n; c.fillStyle = '#7c6549'; c.fillRect(a - 4, 0, b - a + 8, ch); for (let i = 0; i < n; i++) { const t = rnd(); c.fillStyle = `rgb(${188 + 16 * t | 0},${152 + 14 * t | 0},${112 + 12 * t | 0})`; c.fillRect(a + i * bw + 1.5, 0, bw - 3, ch); c.strokeStyle = 'rgba(110,78,48,.14)'; c.lineWidth = 1.3; for (let q = 0; q < 5; q++) { const x = a + (i + 0.1 + 0.8 * rnd()) * bw; c.beginPath(); c.moveTo(x, 0); c.bezierCurveTo(x + 3 * (rnd() - 0.5), ch * 0.3, x + 3 * (rnd() - 0.5), ch * 0.7, x, ch); c.stroke(); } } };
  const back = wall(W, xm, z0, 0, oak), left = wall(D, x0, zm, Math.PI / 2), right = wall(D, x1, zm, -Math.PI / 2), front = wall(W, xm, z1, Math.PI);
  const onLeft = (z) => zm - z, onRight = (z) => z - zm, onBack = (x) => x - xm, onFront = (x) => xm - x;                        // (a wall's own x for a place in the room)

  // the X-RAY ON lamps, and the doors under them
  const lamps = [], lamp = (at, x, y) => {
    at.add(mesh(rbox(46, 14, 7, 1.6), M.dark, x, y, 3)); const draw = (on) => (c, w, h) => { c.fillStyle = on ? '#d3241c' : '#371614'; c.fillRect(0, 0, w, h); c.fillStyle = on ? '#fff' : '#80514c'; c.font = `800 ${h * 0.66}px ${FONT}`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('X-RAY ON', w / 2, h * 0.55); };
    lamps.push([false, true].map((on) => { const p = panel(draw(on), 42, 10.4); p.position.set(x, y, 6.62); p.visible = !on; at.add(p); return p; }));
  };
  const door = (at, x, w, leaves) => {
    const h = 208; at.add(mesh(rbox(w + 16, h + 8, 5, 1.2), M.frame, x, (h + 8) / 2, 1.6));
    for (let i = 0; i < leaves; i++) {
      const lw = w / leaves, X = x - w / 2 + lw * (i + 0.5), hinge = leaves === 1 ? 1 : i ? -1 : 1;
      at.add(mesh(rbox(lw - 0.8, h, 4.4, 0.7), M.wood, X, h / 2, 2.6), mesh(rbox(lw - 14, 24, 0.8, 0.4), M.steel, X, 14, 5), mesh(rbox(2, 28, 4, 0.9), M.steel, X + hinge * (lw / 2 - 11), 102, 7.2));
      const v = panel((c, cw, ch) => { const l = c.createLinearGradient(0, 0, cw, ch); l.addColorStop(0, '#52616a'); l.addColorStop(0.5, '#7b8c95'); l.addColorStop(1, '#3f4c54'); c.fillStyle = l; c.fillRect(0, 0, cw, ch); }, 15, 42, 128); v.position.set(X - hinge * 10, 152, 4.95); at.add(mesh(rbox(18, 45, 0.8, 0.6), M.frame, X - hinge * 10, 152, 4.6), v);
    }
    lamp(at, x, h + 24);
  };
  door(left, onLeft(-140), 96, 1); door(right, onRight(-30), 164, 2);

  // the control room behind its lead glass: a dim room, the desk and its lit screens
  { const x = onLeft(38), w = 196, h = 104, y = 152; left.add(mesh(rbox(w + 14, h + 14, 6, 1.6), M.frame, x, y, 1.4), mesh(rbox(w + 20, 3.6, 14, 1.4), M.white, x, y - h / 2 - 7.4, 6.4));
    const view = panel((c, cw, ch) => {
      const l = c.createLinearGradient(0, 0, 0, ch); l.addColorStop(0, '#53626b'); l.addColorStop(0.6, '#3b4850'); l.addColorStop(1, '#262f35'); c.fillStyle = l; c.fillRect(0, 0, cw, ch);
      c.fillStyle = 'rgba(255,246,222,.8)'; for (const q of [0.12, 0.45, 0.78]) c.fillRect(cw * q, ch * 0.07, cw * 0.13, ch * 0.026);
      c.fillStyle = '#6f8089'; c.fillRect(cw * 0.05, ch * 0.2, cw * 0.17, ch * 0.42); c.fillStyle = '#e9eef0'; for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) c.fillRect(cw * (0.062 + i * 0.05), ch * (0.24 + j * 0.18), cw * 0.04, ch * 0.13);     // notices on a board
      c.fillStyle = '#2c363c'; c.fillRect(cw * 0.8, ch * 0.26, cw * 0.14, ch * 0.6); c.fillStyle = '#5c6e78'; c.fillRect(cw * 0.812, ch * 0.29, cw * 0.116, ch * 0.5);
      c.fillStyle = '#65737a'; c.fillRect(0, ch * 0.82, cw, ch * 0.18); c.fillStyle = '#7d8c93'; c.fillRect(0, ch * 0.8, cw, ch * 0.028);
      const mon = (a, glow) => { // a screen on the desk, turned to the operator: its back, and its light on the wall behind
        const mw = cw * 0.15, mh = mw * 0.64, X = a + mw / 2, y0 = ch * 0.8 - mh - ch * 0.06; const b = c.createRadialGradient(X, y0 + mh / 2, mw * 0.3, X, y0 + mh / 2, mw); b.addColorStop(0, glow); b.addColorStop(1, 'rgba(150,180,215,0)'); c.fillStyle = b; c.fillRect(X - mw, y0 - mh / 2, mw * 2, mh * 2);
        c.fillStyle = '#11171a'; c.fillRect(X - mw * 0.05, y0 + mh * 0.6, mw * 0.1, mh * 0.6); c.beginPath(); c.roundRect(X - mw * 0.2, ch * 0.787, mw * 0.4, ch * 0.018, 5); c.fill(); c.fillStyle = '#262e33'; c.beginPath(); c.roundRect(a, y0, mw, mh, 9); c.fill(); c.strokeStyle = '#414d53'; c.lineWidth = 2; c.stroke(); c.fillStyle = '#1b2226'; c.beginPath(); c.roundRect(a + mw * 0.24, y0 + mh * 0.24, mw * 0.52, mh * 0.5, 9); c.fill();
      };
      mon(cw * 0.3, 'rgba(176,200,235,.55)'); mon(cw * 0.48, 'rgba(160,185,205,.4)');
      c.fillStyle = '#39444a'; c.beginPath(); c.roundRect(cw * 0.67, ch * 0.62, cw * 0.09, ch * 0.18, 8); c.fill(); c.fillStyle = '#e6c23a'; c.beginPath(); c.arc(cw * 0.715, ch * 0.68, ch * 0.022, 0, 7); c.fill();                                            // the exposure switch's box
      const gl = c.createLinearGradient(0, 0, cw, ch); gl.addColorStop(0.08, 'rgba(210,232,240,.17)'); gl.addColorStop(0.3, 'rgba(210,232,240,.03)'); gl.addColorStop(0.6, 'rgba(210,232,240,.12)'); gl.addColorStop(0.74, 'rgba(210,232,240,0)'); c.fillStyle = gl; c.fillRect(0, 0, cw, ch);
    }, w, h, 1300); view.position.set(x, y, 4.6); left.add(view); lamp(left, x, y + h / 2 + 22); }

  // the radiation sign, the emergency stop, sockets
  const sign = (at, x, y) => { const p = panel((c, w, h) => { c.fillStyle = '#f4d23c'; c.fillRect(0, 0, w, h); c.strokeStyle = '#1d1d1d'; c.lineWidth = 7; c.strokeRect(9, 9, w - 18, h - 18); c.fillStyle = '#1d1d1d'; c.save(); c.translate(w / 2, h * 0.4); c.beginPath(); c.arc(0, 0, w * 0.06, 0, 7); c.fill(); for (let i = 0; i < 3; i++) { c.beginPath(); c.arc(0, 0, w * 0.31, (-120 + i * 120) * Math.PI / 180, (-60 + i * 120) * Math.PI / 180); c.arc(0, 0, w * 0.1, (-60 + i * 120) * Math.PI / 180, (-120 + i * 120) * Math.PI / 180, true); c.closePath(); c.fill(); } c.restore(); c.font = `800 ${w * 0.15}px ${FONT}`; c.textAlign = 'center'; c.fillText('X-RAYS', w / 2, h * 0.89); }, 19, 24, 256); p.position.set(x, y, 1.3); at.add(mesh(rbox(21, 26, 1, 0.6), M.frame, x, y, 0.6), p); };
  sign(left, onLeft(-76), 158); sign(right, onRight(76), 158);
  left.add(mesh(rbox(9, 9, 3, 1), std(0xf2c230, 0.5), onLeft(-76), 120, 1.6), mesh(cyl(2.9, 2.9, 3, 'z', 28), std(0xc42a26, 0.4), onLeft(-76), 120, 4.4));
  for (const [at, x] of [[back, onBack(8)], [back, onBack(-206)], [right, onRight(150)]]) at.add(mesh(rbox(24, 9, 1.8, 0.8), M.white, x, 44, 0.9), mesh(rbox(6.4, 5.4, 0.6, 0.6), M.grey, x - 5.6, 44, 1.7), mesh(rbox(6.4, 5.4, 0.6, 0.6), M.grey, x + 5.6, 44, 1.7));

  // lead aprons on their rack, and the gloves' shelf over it
  { const X = onBack(118), rack = new THREE.Group(); rack.position.set(X, 0, 0); back.add(rack); rack.add(mesh(rbox(124, 3, 22, 1), M.white, 0, 186, 11), mesh(cyl(1.5, 1.5, 118, 'x', 20), M.steel, 0, 170, 14)); for (const q of [-58, 58]) rack.add(mesh(rbox(2.4, 22, 18, 1), M.white, q, 176, 9));
    const cloth = [0x2f6f8f, 0x7a3f5a, 0x33476e, 0x3f7a62];
    cloth.forEach((col, i) => { const x = -42 + i * 28, m = std(col, 0.72), a = new THREE.Group(); a.position.set(x, 0, 14); rack.add(a); a.add(mesh(cord([[0, 171, 0], [0, 167, 0.4], [-9, 163, 0], [0, 161.4, 0], [9, 163, 0], [0, 167, -0.4]], 0.45, false, 40), M.steel));
      const body = new THREE.PlaneGeometry(23, 94, 14, 24), P = body.attributes.position; for (let k = 0; k < P.count; k++) { const u = P.getX(k) / 11.5, v = (P.getY(k) + 47) / 94, w = (v > 0.72 ? 0.62 + 0.38 * ((1 - v) / 0.28) ** 0.6 : 1 + 0.05 * (1 - v)); P.setX(k, u * 11.5 * w); P.setZ(k, 2.8 * (1 - 0.4 * u * u) + 0.9 * Math.sin(u * 4.6 + i) * (1 - v) ** 0.8); } body.computeVertexNormals(); m.side = THREE.DoubleSide; const f = mesh(body, m, 0, 115, 0); a.add(f);
      a.add(mesh(rbox(20, 2.6, 0.8, 0.3), M.dark, 0, 124, 3.4), mesh(rbox(5, 4, 1.4, 0.5), M.steel, 0, 124, 3.7)); }); }

  // the bench at the head end: cupboards, a basin and its tap, foams for positioning on the shelf over it
  { const X = onFront(-70), w = 250; front.add(mesh(rbox(w, 78, 52, 1), std(0xdfe4e4, 0.5), X, 49, 27), mesh(rbox(w + 3, 4, 56, 1.2), std(0x6d7a81, 0.4), X, 90, 28), mesh(rbox(w - 4, 9, 46, 0.6), M.dark, X, 5, 26));
    for (let i = 0; i < 5; i++) { const x = X - w / 2 + (i + 0.5) * w / 5; front.add(mesh(rbox(w / 5 - 1.4, 73, 1.4, 0.6), M.white, x, 49, 53.6), mesh(rbox(13, 1.3, 1.6, 0.6), M.steel, x, 80, 55)); }
    front.add(mesh(lathe([[0, 85], [13, 85], [17, 88], [19, 92.3], [20.4, 92.6], [20.4, 92], [0, 92]]), M.steel, X + 84, 0, 28), mesh(cord([[X + 84, 92, 8], [X + 84, 116, 8], [X + 84, 121, 13], [X + 84, 121, 20], [X + 84, 115, 24]], 1.2, false, 40), M.steel), mesh(rbox(9, 17, 7, 1.6), M.white, X + 112, 128, 4));
    front.add(mesh(rbox(150, 2.6, 28, 0.8), M.white, X - 38, 150, 14), mesh(rbox(150, 2.6, 28, 0.8), M.white, X - 38, 186, 14)); for (const q of [-74, 0, 74]) front.add(mesh(rbox(2.4, 42, 26, 0.6), M.white, X - 38 + q, 168, 13));
    const foam = (col, pts, d, x, y) => front.add(mesh(slab(pts, d, 0.8), std(col, 0.92), x, y, 14));                                    // wedges and blocks of foam
    foam(0x5d86a6, [[0, 0], [28, 0], [0, 17]], 22, X - 108, 151.4); foam(0xd98b4a, [[0, 0], [24, 0], [24, 13], [0, 13]], 22, X - 74, 151.4); foam(0x5d86a6, [[0, 0], [30, 0], [0, 26]], 20, X - 34, 151.4); foam(0x6aa37d, [[0, 0], [26, 0], [26, 9], [0, 9]], 22, X + 4, 151.4); foam(0xd98b4a, [[2, 0], [22, 0], [14, 14], [10, 14]], 22, X + 4, 160.4);
    foam(0xe5e8ea, [[0, 0], [44, 0], [44, 11], [0, 11]], 24, X - 108, 187.4); foam(0xe5e8ea, [[0, 0], [44, 0], [44, 11], [0, 11]], 24, X - 108, 198.4); foam(0x9fb6c4, [[0, 0], [52, 0], [52, 15], [0, 15]], 24, X - 50, 187.4); }

  // the ceiling: tiles, light panels between the rails and beside them, air grilles
  const over = new THREE.Group(); g.add(over); const glow = [];
  { const c = new THREE.Mesh(new THREE.PlaneGeometry(W, D).rotateX(Math.PI / 2), std(0xffffff, 0.95, 0, { envMapIntensity: 0.3, emissive: 0x6d7274, map: canvasTex(940, Math.round(940 * D / W), (q, w, h) => { q.fillStyle = '#eef0ef'; q.fillRect(0, 0, w, h); q.strokeStyle = 'rgba(120,130,134,.5)'; q.lineWidth = 2; for (let x = 0; x < w; x += 120) { q.beginPath(); q.moveTo(x, 0); q.lineTo(x, h); q.stroke(); } for (let y = 0; y < h; y += 120) { q.beginPath(); q.moveTo(0, y); q.lineTo(w, y); q.stroke(); } }) })); c.position.set(xm, H, zm); over.add(c); }
  for (const x of [-226, -40, 158]) for (const z of x === -40 ? [-205, -65, 75, 175] : [-170, 0, 160]) { const l = new THREE.Mesh(new THREE.PlaneGeometry(x === -40 ? 118 : 54, x === -40 ? 54 : 112).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xf8fbff })), [w, d] = x === -40 ? [118, 54] : [54, 112]; l.position.set(x, H - 1.4, z); glow.push(l.material); over.add(mesh(rbox(w + 5, 2.4, d + 5, 0.8), M.frame, x, H - 0.6, z), l); }
  g.traverse((o) => { if (o.isMesh && !o.material.isMeshBasicMaterial) { o.receiveShadow = true; o.castShadow = false; } });

  // light: soft from the ceiling, one from over the operator's shoulder that casts
  const hemi = new THREE.HemisphereLight(0xf8fbff, 0xa4abae, 0.95), sun = new THREE.DirectionalLight(0xfffdf8, 1.05); sun.position.set(170, 520, 250); sun.target.position.set(-40, 60, -30); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -290, right: 290, top: 290, bottom: -290, near: 60, far: 900 }); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 1.2; sun.shadow.radius = 5; g.add(hemi, sun, sun.target);
  if (rails) rails.traverse((o) => { o.castShadow = false; });              // (the rails and the carriage are among the lamps: they throw no shadow on the patient)

  // what hangs on a wall the camera is behind goes with it, and the ceiling and its rails seen from above
  const eye = new THREE.Vector3(); let dim = 1, lit = null;
  floor.onBeforeRender = (r, sc, cam) => { g.worldToLocal(eye.setFromMatrixPosition(cam.matrixWorld)); for (const w of walls) w.at.visible = (eye.x - w.p[0]) * w.n[0] + (eye.z - w.p[1]) * w.n[1] > 0; over.visible = eye.y < H - 6; if (rails) rails.visible = eye.y < H - 34; };
  /* How bright the room is, 1 as it is worked in: the lamps, and what every surface has from them. */
  const light = (k) => {
    if (k === dim && lit) return; dim = k; hemi.intensity = 0.95 * k; sun.intensity = 1.05 * k; for (const m of glow) m.color.setRGB(0.95 * (0.5 + 0.5 * k), 0.97 * (0.5 + 0.5 * k), 0.5 + 0.5 * k);
    lit = lit || []; if (!lit.length) (g.parent || g).traverse((o) => { const m = o.material; if (m?.isMeshStandardMaterial && !lit.some((q) => q[0] === m)) lit.push([m, m.envMapIntensity]); });
    for (const [m, e] of lit) m.envMapIntensity = e * k;
  };
  /* The X-RAY ON lamps: lit with the beam, and long enough after a short exposure to be seen. */
  let lampOff = 0; const show = (on) => { for (const [off, l] of lamps) { off.visible = !on; l.visible = on; } };
  const xray = (on) => { clearTimeout(lampOff); if (on) show(true); else lampOff = setTimeout(show, 900, false); };
  return { group: g, light, xray };
}
