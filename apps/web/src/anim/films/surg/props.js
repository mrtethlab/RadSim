/* THE SURGICAL FILMS' PROPS, in 3D: the things the size of a hand or bigger, and the needles,
   which the camera comes close enough to see. Each is a group in cm with its origin where it
   rests (or, for a needle, at its tip) and setters that put it in one state of its motion, a
   function of 0..1 the film eases (a frame is a function of the step's time: every setter sets,
   none accumulates).

   Everything a hand would pick up is made along +z (a needle's shaft, a syringe's barrel, a
   sponge stick) so place(obj, at, dir, up) can point it anywhere. */
import * as THREE from 'three';
import { std, mesh, fineCanvas } from '../../kit/stage.js';
import { sheet, rbox, roundRect, rectDist, smooth, limb, cord } from '../../kit/form.js';

const D = Math.PI / 180;
const clamp01 = (x) => Math.max(0, Math.min(1, x));
const seg = (k, a, b) => clamp01((k - a) / (b - a));

export const MAT = {
  steel: () => std(0xd5dadf, 0.22, 0.9),
  wrap: () => new THREE.MeshStandardMaterial({ color: 0x3f7fc4, roughness: 0.85, side: THREE.DoubleSide }),
  drape: () => new THREE.MeshStandardMaterial({ color: 0x2f6aa6, roughness: 0.9, side: THREE.DoubleSide }),
  white: () => std(0xf2f4f5, 0.6, 0.0),
  clear: (color = 0xe8f2fa, opacity = 0.3) => new THREE.MeshPhysicalMaterial({ color, roughness: 0.08, metalness: 0, transparent: true, opacity,
    depthWrite: false, side: THREE.DoubleSide }),
  betterdine: () => std(0x7a3a12, 0.25, 0.0, { emissive: 0x1a0800 }),
  foam: () => std(0xe9e4d4, 0.95, 0.0),
};

/* Put an object at `at` with its +z along dir and its +y toward up (both the parent's frame). */
export function place(obj, at, dir, up = [0, 1, 0]) {
  const z = new THREE.Vector3(...dir).normalize();
  let u = new THREE.Vector3(...up);
  if (Math.abs(u.clone().normalize().dot(z)) > 0.98) u = new THREE.Vector3(1, 0, 0);
  const x = new THREE.Vector3().crossVectors(u, z).normalize();
  const y = new THREE.Vector3().crossVectors(z, x).normalize();
  obj.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
  obj.position.set(...at);
  obj.updateMatrixWorld(true);
  return obj;
}

// a canvas texture painted once
export function canvasTex(w, h, paint) {
  const { cv, g } = fineCanvas(w, h);
  paint(g, w, h);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  t.userData = { cv };
  return t;
}
// a cylinder along +z from z0 to z1
function rod(r0, r1, z0, z1, mat, seg_ = 16) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r1, r0, z1 - z0, seg_), mat);
  m.rotation.x = Math.PI / 2; m.position.z = (z0 + z1) / 2;
  return m;
}

/* ---------------------------------------------------------------- the back table
   A stainless instrument table on four legs: its origin the middle of its top, the top 50 x 80. */
export function makeBackTable(floorY = -94) {
  const g = new THREE.Group();
  g.add(steelTable({ w: 50, d: 80, floorY: floorY - 1, shelf: floorY + 28 }));
  return { g };
}
/* A stainless table: a top with a rolled edge turned down, tubular legs on castors, rails and (shelf:
   its height) a shelf. Origin the middle of its top. */
export function steelTable({ w, d, floorY, shelf = null }) {
  const g = new THREE.Group(), st = std(0xb3b9bf, 0.46, 0.6), edge = std(0xb4babf, 0.3, 0.75), dark = std(0x2a2f36, 0.6);
  g.add(mesh(rbox(w, 1.2, d, 0.5), st, 0, -0.6, 0));
  g.add(mesh(rbox(w - 1.2, 3, d - 1.2, 0.6), edge, 0, -2.4, 0));
  const X = w / 2 - 2.4, Z = d / 2 - 2.8;
  for (const x of [-X, X]) for (const z of [-Z, Z]) {
    g.add(mesh(new THREE.CylinderGeometry(1.15, 1.15, -floorY - 9, 16), st, x, (floorY + 6 - 3) / 2, z));
    g.add(mesh(new THREE.CylinderGeometry(1.5, 1.5, 1.6, 16), dark, x, floorY + 7, z));                    // the castor's stem, its fork and wheel
    g.add(mesh(rbox(1.8, 3.2, 3.6, 0.5), dark, x, floorY + 4.8, z));
    const wh = mesh(new THREE.CylinderGeometry(2.6, 2.6, 1.3, 20), std(0x4a5058, 0.7), x, floorY + 2.6, z); wh.rotation.z = Math.PI / 2; g.add(wh);
  }
  for (const z of [-Z, Z]) { const b = mesh(new THREE.CylinderGeometry(0.8, 0.8, 2 * X, 12), st, 0, floorY + 20, z); b.rotation.z = Math.PI / 2; g.add(b); }
  if (shelf != null) g.add(mesh(rbox(w - 5, 0.9, d - 6, 0.4), st, 0, shelf, 0));
  g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return g;
}

/* ---------------------------------------------------------------- a wrapped pack
   A box of w x h x d (x, y, z) in one sheet of sterile wrap, folded as an envelope: a flap up each
   side and over the top. open(k): the far flap (+z), the two sides, then the near one (the
   opener's side is -z) unfold outward, meeting along the sheet's corners as the one cloth they are,
   and hang where they pass the table's edge; the contents (pack.contents) left standing in the
   middle. table: how far that edge is from the pack's middle, each way. close(k) the same
   backwards: a re-pack for sterilization. */
export function makePack({ w = 40, h = 7, d = 30, color = 0x3f7fc4, table = {} } = {}) {
  const g = new THREE.Group(), NU = 28, NV = 60;
  const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.92, side: THREE.DoubleSide });
  const hemmed = mat.clone(); hemmed.vertexColors = true;                                                         // its edges a little darker, so the folds read
  const inner = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat); inner.rotation.x = -Math.PI / 2; inner.position.y = 0.05; g.add(inner);
  const contents = new THREE.Group(); g.add(contents);
  // a flap: which way it faces, how far its fold is from the middle, half its fold's length, the table's edge
  const flaps = [[0, 1, d / 2, w / 2, table.z1], [1, 0, w / 2, d / 2, table.x], [-1, 0, w / 2, d / 2, table.x], [0, -1, d / 2, w / 2, table.z0]].map(([nx, nz, c0, half, E = Infinity], i) => {
    const geo = sheet(NU, NV, () => [0, 0, 0]), m = new THREE.Mesh(geo, hemmed); g.add(m);
    geo.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: (NV + 1) * (NU + 1) }, (_, q) => (q % (NU + 1) % NU ? [1, 1, 1] : [0.55, 0.55, 0.55])).flat(), 3));
    const R = h + c0, N = c0 + R, M = half + h + half, ds = R / NV;      // its length; the open sheet's half diagonals, along it and across
    let was = null;
    const set = (f) => {
      if (f === was) return; was = f;
      const p = geo.attributes.position, hang = smooth(0.7, 1, f); let r = c0, y = 0.05;
      for (let j = 0; j <= NV; j++) {
        const s = j * ds, over = c0 + s - E;
        const shut = s < h ? half : half * (1 - (s - h) / c0), flat = Math.min(half + s, M * (1 - (c0 + s) / N)), wd = shut + (flat - shut) * f;
        for (let q = 0; q <= NU; q++) {
          const a = (q / NU * 2 - 1) * wd, x = nx * r - nz * a, z = nz * r + nx * a, on = f * smooth(0.5, 4, s) * smooth(1, -1, over);
          const wave = 0.11 * (1 + Math.sin(x * 0.42 + z * 0.23) * Math.cos(z * 0.31 - x * 0.12)) * on;           // it never lies quite flat, nor its folds quite out
          const crease = 0.16 * f * Math.exp(-(((s - h) / 0.55) ** 2)) * smooth(1, -1, over);
          const out = hang * smooth(1, 9, over) * 0.55 * (1 + Math.sin(a * 0.55 + i));                              // the hanging part falls in soft pleats
          p.setXYZ(j * (NU + 1) + q, x + nx * out, y + wave + crease + (1 - f) * smooth(h - 0.6, h + 0.6, s) * 0.07 * i, z + nz * out);
        }
        const t = s + ds / 2, th = (1 - f) * (Math.PI / 2) * (1 + smooth(h - 0.6, h + 0.6, t)) - Math.sin(Math.PI * f) * 0.5 * t / R - hang * (Math.PI / 2) * smooth(0, 2.4, c0 + t - E);
        r += Math.cos(th) * ds; y += Math.sin(th) * ds;
        if (over < 0) y = Math.max(y, 0.05);                                                                        // the table is under it
      }
      p.needsUpdate = true; geo.computeVertexNormals(); geo.computeBoundingBox(); geo.computeBoundingSphere();
    };
    return set;
  });
  // the closed pack's shadow, cast by a box just inside it, unseen: the thin cloth would shade itself
  const caster = mesh(new THREE.BoxGeometry(w - 1.2, h - 0.8, d - 1.2), new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }), 0, h / 2 - 0.2, 0); g.add(caster);
  // the strip of indicator tape that holds the last flap down
  const { cv, g: tc } = fineCanvas(160, 32, 2);
  tc.fillStyle = '#e6dcc0'; tc.fillRect(0, 0, 160, 32); tc.strokeStyle = '#8f8468'; tc.lineWidth = 4;
  for (let x = -30; x < 170; x += 14) { tc.beginPath(); tc.moveTo(x, 34); tc.lineTo(x + 22, -2); tc.stroke(); }
  const tapeTex = new THREE.CanvasTexture(cv); tapeTex.colorSpace = THREE.SRGBColorSpace; tapeTex.anisotropy = 8;
  const tape = mesh(new THREE.PlaneGeometry(11, 2.2), new THREE.MeshStandardMaterial({ map: tapeTex, roughness: 0.7 }), 0, h + 0.4, 0); tape.rotation.x = -Math.PI / 2; g.add(tape);
  // the order it opens in: far (+z) first, then the sides, then the near (-z)
  function open(k) {
    flaps.forEach((set, i) => set(seg(k, i * 0.22, i * 0.22 + 0.34)));
    contents.visible = k > 0.55; caster.visible = !contents.visible; tape.visible = k < 0.03;
  }
  open(0);
  g.traverse((o) => { if (o.isMesh) o.receiveShadow = true; }); caster.castShadow = true;
  return { g, contents, open, close: (k) => open(1 - k), w, h, d };
}

/* What goes back for sterilization: a steel bowl, and a clamp (two crossed halves, a ring to each,
   the ratchet between them), lying on the table. */
export function makeBowl() {
  const prof = [[0, 0.12], [2.4, 0.12], [2.7, 0.3], [3.9, 2.7], [4.4, 2.95], [4.45, 3.08], [4.3, 3.12], [3.8, 2.85], [2.6, 0.45], [2.3, 0.28], [0, 0.28]].map((p) => new THREE.Vector2(...p));
  return new THREE.Mesh(new THREE.LatheGeometry(prof, 64), std(0xc6ccd2, 0.22, 0.85, { side: THREE.DoubleSide }));
}
export function makeClamp() {
  const g = new THREE.Group(), st = std(0xc6ccd2, 0.28, 0.85);
  for (const s of [-1, 1]) {
    const at = (x, z) => [s * x, 0.42 + s * 0.13 * smooth(3, 0, Math.abs(z)), z];
    g.add(new THREE.Mesh(limb([at(0.12, 6), at(0.2, 3.5), at(0.28, 1.4), at(0, 0), at(-0.5, -1.6), at(-0.95, -4.5), at(-1.1, -7)], (t) => [0.17 + 0.12 * Math.sin(Math.PI * Math.min(1, t * 1.5)), 0.17], { nu: 12, nv: 40 }), st));
    const ring = mesh(new THREE.TorusGeometry(0.95, 0.17, 12, 36), st, s * -1.75, 0.42, -7.6); ring.rotation.x = Math.PI / 2; ring.scale.y = 1.2; g.add(ring);
    g.add(mesh(rbox(0.95, 0.16, 0.34, 0.06), st, s * -0.55, 0.42 + s * 0.09, -6.1));
  }
  g.add(mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.72, 24), st, 0, 0.42, 0));
  return g;
}

/* ---------------------------------------------------------------- the procedure tray
   One sheet of plastic drawn down into wells, as a disposable tray is made, with a rolled rim: the
   prep cup in its well, three sponge sticks side by side along the back, gauze, a folded fenestrated
   drape, and the needles' well with a syringe. Its origin the middle of its underside, 34 x 24 cm.
   spots: where things are laid in it (the tray's frame). */
const WELLS = [[-16, -5.7, -11, 3.9, 1.8], [-16, 6.6, 5, 11.1, 1.4], [7.7, 16, 4.5, 11.1, 1.2], [-4.6, 16, -2.5, 3.4, 1.2], [-4.6, 16, -11, -3.6, 1.6]];   // x0, x1, z0, z1, corner
const TRAY_TOP = 3.2, TRAY_FLOOR = 0.5;
export function makeTray() {
  const g = new THREE.Group();
  const plast = new THREE.MeshPhysicalMaterial({ color: 0xd3e2ee, roughness: 0.34, clearcoat: 0.5, clearcoatRoughness: 0.3, side: THREE.DoubleSide });
  // its height anywhere: down each well's sloped wall to the floor, small ribs across the floor
  const up = (x, z) => {
    let h = TRAY_TOP;
    for (const w of WELLS) { const d = rectDist(x, z, w); if (d < 0) h = TRAY_TOP - (TRAY_TOP - TRAY_FLOOR) * smooth(0, 0.8, -d) + 0.12 * smooth(1.3, 1.7, -d) * smooth(0.55, 0.95, Math.sin(x * 1.9)); }
    return h;
  };
  const top = new THREE.PlaneGeometry(33, 23, 300, 210); top.rotateX(-Math.PI / 2);
  { const p = top.attributes.position; for (let i = 0; i < p.count; i++) {
    p.setY(i, up(p.getX(i), p.getZ(i)));
    const x = p.getX(i), z = p.getZ(i), dx = Math.abs(x) - 15.1, dz = Math.abs(z) - 10.1, q = Math.hypot(dx, dz);              // its corners inside the rim's
    if (dx > 0 && dz > 0 && q > 1.4) { p.setX(i, Math.sign(x) * (15.1 + dx * 1.4 / q)); p.setZ(i, Math.sign(z) * (10.1 + dz * 1.4 / q)); }
  }
    const nm = top.attributes.normal, e = 0.1, v = new THREE.Vector3();                                                         // shaded by its own slope, not the grid's
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i); v.set(up(x - e, z) - up(x + e, z), 2 * e, up(x, z - e) - up(x, z + e)).normalize(); nm.setXYZ(i, v.x, v.y, v.z); } }
  g.add(new THREE.Mesh(top, plast));
  // the rim: rolled over and down, round the corners
  const edge = []; for (let k = 0; k < 4; k++) for (let i = 0; i <= 14; i++) { const a = (k + i / 14) * Math.PI / 2; edge.push([Math.cos(a), Math.sin(a), k === 1 || k === 2 ? -15.1 : 15.1, k > 1 ? -10.1 : 10.1]); }
  const n = edge.length;
  g.add(new THREE.Mesh(sheet(n, 14, (u, v) => {
    const [nx, ny, cx, cy] = edge[(n - Math.round(u * n)) % n], p = { x: cx + 1.6 * nx, y: cy + 1.6 * ny };
    const a = Math.min(1, v / 0.5) * Math.PI / 2, o = v < 0.5 ? 0.8 * Math.sin(a) - 0.35 * (1 - Math.sin(a)) : 0.8 - 0.25 * (v - 0.5) * 2, y = v < 0.5 ? TRAY_TOP + 0.05 - 0.8 * (1 - Math.cos(a)) : TRAY_TOP - 0.75 - (TRAY_TOP - 0.8) * (v - 0.5) * 2;
    return [p.x + nx * o, y, -(p.y + ny * o)];
  }, { closeU: true }), plast));
  // the prep cup: thin-walled, a rolled lip, rings marked up its side; the liquid's surface rides up it
  const cup = new THREE.Group(); cup.position.set(-11, TRAY_FLOOR + 0.02, -4.4); g.add(cup);
  const inner = (y) => 2.62 + 0.62 * y / 4;
  const prof = [[0, 0.02], [2.5, 0.02], [2.78, 0.2], [3.38, 3.8], [3.62, 3.86], [3.66, 4.02], [3.5, 4.12], [3.26, 4.02], [inner(0.3), 0.32], [2.4, 0.2], [0, 0.2]].map((p) => new THREE.Vector2(...p));
  cup.add(new THREE.Mesh(new THREE.LatheGeometry(prof, 48), new THREE.MeshPhysicalMaterial({ color: 0xf3f7fa, roughness: 0.3, clearcoat: 0.4, side: THREE.DoubleSide })));
  for (const y of [1.2, 2.2, 3.2]) { const m = mesh(new THREE.TorusGeometry(2.78 + 0.6 * (y - 0.2) / 3.6 + 0.02, 0.05, 6, 48), std(0xb9c8d4, 0.5), 0, y, 0); m.rotation.x = Math.PI / 2; cup.add(m); }
  const liquid = mesh(new THREE.CylinderGeometry(1, 1, 0.04, 48), MAT.betterdine()); cup.add(liquid);
  const fill = (k) => { const y = 0.24 + 2.6 * clamp01(k); liquid.visible = k > 0.01; liquid.position.y = y; liquid.scale.set(inner(y) + 0.02, 1, inner(y) + 0.02); };
  fill(0);
  // the sponge sticks side by side in the back well
  const sticks = [0, 1, 2].map((i) => {
    const s = makeSpongeStick();
    s.g.position.set(-15, TRAY_FLOOR + 1.05, 6.35 + i * 1.75); s.g.rotation.y = Math.PI / 2;               // its +z along the tray's +x
    g.add(s.g); return s;
  });
  // the gauze: a stack of folded squares, their weave showing
  const weave = canvasTex(256, 256, (c, w, h) => { c.fillStyle = '#fbfbf8'; c.fillRect(0, 0, w, h); c.strokeStyle = 'rgba(150,160,170,0.38)'; c.lineWidth = 1; for (let i = 3; i < 256; i += 6) { c.beginPath(); c.moveTo(i, 0); c.lineTo(i, h); c.moveTo(0, i); c.lineTo(w, i); c.stroke(); } c.strokeStyle = 'rgba(130,140,150,0.6)'; c.lineWidth = 2; c.beginPath(); c.moveTo(w / 2, 0); c.lineTo(w / 2, h); c.stroke(); });
  const gauze = new THREE.Group(); gauze.position.set(11.85, TRAY_FLOOR + 0.14, 7.8); g.add(gauze);
  for (let i = 0; i < 7; i++) { const q = mesh(rbox(5.7 - (i % 2) * 0.12, 0.34, 5.1 - (i % 3) * 0.08, 0.16), new THREE.MeshStandardMaterial({ map: weave, roughness: 0.96 }), (i % 3 - 1) * 0.07, 0.18 + i * 0.36, 0); q.rotation.y = Math.sin(i * 2.4) * 0.035; gauze.add(q); }
  // the drape: folded back and forth on itself, the last fold turned over the top
  const drapeBlock = new THREE.Group(); drapeBlock.position.set(5.7, TRAY_FLOOR + 0.14, 0.45); g.add(drapeBlock);
  {
    const line = [], N = 7, gap = 0.44, hw = 2.2, th = 0.15;
    for (let k = 0; k < N; k++) { const y = 0.2 + k * gap, s = k % 2 ? 1 : -1; for (let i = 0; i <= 8; i++) line.push([s * (-hw + 2 * hw * i / 8) * (k === N - 1 ? 0.96 : 1), y + 0.03 * Math.sin(i * 1.3 + k)]); if (k < N - 1) for (let i = 1; i < 6; i++) { const a = -Math.PI / 2 + Math.PI * i / 6; line.push([s * (hw + Math.cos(a) * gap / 2), y + gap / 2 + Math.sin(a) * gap / 2]); } }
    const off = (o) => line.map((p, i) => { const a = line[Math.max(0, i - 1)], b = line[Math.min(line.length - 1, i + 1)], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [p[0] - (b[1] - a[1]) / L * o, p[1] + (b[0] - a[0]) / L * o]; });
    const sh = new THREE.Shape([...off(th), ...off(-th).reverse()].map((p) => new THREE.Vector2(...p)));
    const geo = new THREE.ExtrudeGeometry(sh, { depth: 18.4, bevelEnabled: true, bevelSize: 0.04, bevelThickness: 0.08, bevelSegments: 1, steps: 1 }); geo.rotateY(Math.PI / 2); geo.translate(-9.2, 0, 0);
    drapeBlock.add(new THREE.Mesh(geo, MAT.drape()));
  }
  // a syringe in the needles' well, the side away from where the needle is laid
  const syr = makeSyringe({ ml: 5 }); syr.g.position.set(-3.4, TRAY_FLOOR + 0.78, -9.3); syr.g.rotation.y = Math.PI / 2; g.add(syr.g);
  const spots = { needle: [4, 1.05, -6], cup: [-11, TRAY_FLOOR, -4.4], syringe: [-3.4, 1.3, -9.3], vial: [14, 0.6, -7] };
  g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return { g, cup, fill, sticks, gauze, drapeBlock, spots };
}

/* A sponge stick: a white handle 20 cm along +z, the foam head at +z's end. soak(k): white to
   betterdine brown. Origin at the handle's end. tip(): the head's middle, in its own frame. */
export function makeSpongeStick() {
  const g = new THREE.Group(), blue = std(0x9ec5e8, 0.5);
  g.add(rod(0.3, 0.3, 5.2, 18.4, MAT.white(), 14));
  // the grip, waisted, its end rounded; the collar the head is moulded onto
  g.add(new THREE.Mesh(limb([[0, 0, 0], [0, 0, 3], [0, 0, 5.8]], (t) => (t < 0.06 ? 0.62 * Math.sqrt(t / 0.06) : 0.62 - 0.16 * Math.sin(Math.min(1, t * 1.15) * Math.PI)) * (t > 0.92 ? 1 - (t - 0.92) * 5 : 1), { nu: 18, nv: 36 }), blue));
  g.add(rod(0.42, 0.5, 17.4, 18.6, blue, 16));
  const foam = new THREE.Mesh(new THREE.SphereGeometry(1, 28, 20), std(0xf0ece0, 0.97));
  { const p = foam.geometry.attributes.position, v = new THREE.Vector3();                                 // a bun of foam: squared off, its skin pitted
    for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); const q = (a) => Math.sign(a) * Math.abs(a) ** 0.72, n = 1 + 0.025 * Math.sin(v.x * 23 + v.y * 17) * Math.sin(v.z * 19 - v.x * 11); p.setXYZ(i, q(v.x) * n, q(v.y) * n, q(v.z) * n); }
    foam.geometry.computeVertexNormals(); }
  foam.scale.set(0.82, 0.82, 1.6); foam.position.z = 19.5; g.add(foam);
  const white = new THREE.Color(0xf0ece0), brown = new THREE.Color(0x6e3410);
  const soak = (k) => foam.material.color.copy(white).lerp(brown, clamp01(k));
  return { g, foam, soak, tip: [0, 0, 19.5] };
}

/* ---------------------------------------------------------------- the betterdine bottle
   Brown, a white flip cap, its label. Origin its base; its mouth at y 15. pour(k, cup): carried
   from where it stands to over the cup, tipped, poured (a stream from mouth to cup) and set back.
   standAt: its place on the table (the parent's frame); cupAt: the cup's top (the same frame). */
export function makeBottle() {
  const g = new THREE.Group(), body = new THREE.Group(); g.add(body);
  const brown = new THREE.MeshPhysicalMaterial({ color: 0x5a2a0e, roughness: 0.2, clearcoat: 0.6, clearcoatRoughness: 0.2 });
  body.add(new THREE.Mesh(new THREE.LatheGeometry([[0, 0.12], [2.6, 0.12], [2.9, 0.02], [3.12, 0.2], [3.2, 0.6], [3.2, 10.4], [3.05, 11.3], [2.4, 12.3], [1.6, 12.9], [1.3, 13.2], [1.3, 14]].map((p) => new THREE.Vector2(...p)), 48), brown));
  // the cap, ribbed, a pour spout in it
  body.add(mesh(new THREE.CylinderGeometry(1.5, 1.55, 1.3, 32), MAT.white(), 0, 13.95, 0));
  for (let i = 0; i < 24; i++) { const a = i / 24 * Math.PI * 2; body.add(mesh(rbox(0.12, 1.1, 0.12, 0.05), std(0xdfe4e8, 0.6), Math.cos(a) * 1.55, 13.92, Math.sin(a) * 1.55)); }
  body.add(mesh(new THREE.CylinderGeometry(0.35, 0.6, 0.8, 16), MAT.white(), 0, 14.9, 0));
  const lab = canvasTex(256, 128, (c, w, h) => {
    c.fillStyle = '#f6f2e8'; c.fillRect(0, 0, w, h); c.fillStyle = '#7a3a12'; c.fillRect(0, 0, w, 26);
    c.fillStyle = '#7a3a12'; c.font = 'bold 30px Arial, sans-serif'; c.textAlign = 'center'; c.fillText('POVIDONE-IODINE', w / 2, 72);
    c.font = '20px Arial, sans-serif'; c.fillText('10% solution', w / 2, 104);
  });
  body.add(mesh(new THREE.CylinderGeometry(3.25, 3.25, 6, 24, 1, true, -Math.PI / 2, Math.PI), new THREE.MeshStandardMaterial({ map: lab, roughness: 0.7 }), 0, 6, 0));
  const stream = mesh(new THREE.CylinderGeometry(0.22, 0.3, 1, 8), MAT.betterdine()); stream.visible = false; g.add(stream);
  body.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  const mouth = new THREE.Object3D(); mouth.position.set(0, 15, 0); body.add(mouth);
  function pour(k, standAt, cupAt) {
    const lift = seg(k, 0, 0.2) - seg(k, 0.85, 1), tip = seg(k, 0.2, 0.35) - seg(k, 0.75, 0.88);
    const over = [cupAt[0] + 7, cupAt[1] + 9, cupAt[2]];
    g.position.set(...[0, 1, 2].map((i) => standAt[i] + (over[i] - standAt[i]) * lift));
    body.rotation.z = tip * 118 * D;                                 // tipped toward -x, over the cup
    g.updateMatrixWorld(true);
    const flowing = k > 0.33 && k < 0.78;
    stream.visible = flowing;
    if (flowing) {
      const m = new THREE.Vector3(); mouth.getWorldPosition(m); g.worldToLocal(m);
      const c = new THREE.Vector3(...cupAt).sub(g.position);
      const L = Math.max(0.5, m.distanceTo(c));
      stream.position.copy(m.clone().add(c).multiplyScalar(0.5));
      stream.scale.set(1, L, 1);
      stream.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), m.clone().sub(c).normalize());
    }
    return { fill: seg(k, 0.36, 0.78) };
  }
  return { g, pour };
}

/* ---------------------------------------------------------------- needles
   A needle along +z from its tip (the origin) back to its hub: kind 'spinal' (22 G, 9 cm, a
   clear hub, the stylet's black cap; a Quincke bevel), 'locator' (a 25 G, 3.8 cm hypodermic:
   the spare needle that marks the spot, the lidocaine's), 'cannula' (an RF cannula, 18 G 10 cm,
   insulated but for its 10 mm active tip, a blue hub). The stylet (spinal, cannula): stylet(k),
   1 home, 0 drawn out its whole length (and gone past that: stylet(-1) hides it).
   shaft: the needle's length (cm); the hub's back at z = shaft + hubLen. */
export function makeNeedle({ kind = 'spinal' } = {}) {
  const spec = {
    spinal: { L: 8.9, r: 0.036, hub: 0x6b6f74, cap: 0x1b1d20, hubLen: 1.6, stylet: true },
    locator: { L: 3.8, r: 0.025, hub: 0xd8a35a, cap: null, hubLen: 1.2, stylet: false },
    cannula: { L: 10, r: 0.06, hub: 0x2f6fd6, cap: 0x2f6fd6, hubLen: 1.8, stylet: true, insul: 1.0 },
  }[kind];
  const g = new THREE.Group();
  const steel = MAT.steel();
  const shaft = rod(spec.r, spec.r, 0.08, spec.L, spec.insul ? std(0xd9c64a, 0.45, 0.1) : steel, 10);
  g.add(shaft);
  if (spec.insul) g.add(rod(spec.r * 1.02, spec.r * 1.02, 0.08, spec.insul, steel, 10));        // the active tip
  // the bevel: a short cone at the tip
  const bevel = new THREE.Mesh(new THREE.ConeGeometry(spec.r, 0.16, 10), steel); bevel.rotation.x = -Math.PI / 2; bevel.position.z = 0.08; g.add(bevel);
  const hubMat = new THREE.MeshPhysicalMaterial({ color: spec.hub, roughness: 0.3, transparent: kind === 'spinal', opacity: kind === 'spinal' ? 0.7 : 1 });
  g.add(rod(spec.r * 4, 0.42, spec.L, spec.L + spec.hubLen * 0.6, hubMat, 16));
  g.add(rod(0.42, 0.42, spec.L + spec.hubLen * 0.6, spec.L + spec.hubLen, hubMat, 16));
  // the hub's notch (which way the bevel faces) as a fin
  g.add(mesh(new THREE.BoxGeometry(0.12, 0.5, 0.7), hubMat, 0, 0.5, spec.L + spec.hubLen * 0.5));
  let st = null;
  if (spec.stylet) {
    st = new THREE.Group(); g.add(st);
    st.add(rod(spec.r * 0.6, spec.r * 0.6, 0.12, spec.L + spec.hubLen, steel, 6));
    st.add(rod(0.48, 0.48, spec.L + spec.hubLen, spec.L + spec.hubLen + 0.6, std(spec.cap, 0.5), 16));
    st.add(mesh(new THREE.BoxGeometry(0.9, 0.3, 0.3), std(spec.cap, 0.5), 0, 0, spec.L + spec.hubLen + 0.45));
  }
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  const stylet = (k) => {
    if (!st) return;
    st.visible = k >= 0;
    st.position.z = (1 - clamp01(k)) * (spec.L + 0.6);
  };
  // drops of CSF from the hub: drip(t) (seconds), on is 0..1 (how freely it flows)
  const drops = [0, 1, 2].map(() => { const m = mesh(new THREE.SphereGeometry(0.11, 8, 6), MAT.clear(0xdaf0ff, 0.75)); m.visible = false; g.add(m); return m; });
  const drip = (t, on = 1) => drops.forEach((m, i) => {
    const ph = ((t * 0.9 * on + i / 3) % 1);
    m.visible = on > 0.05;
    // out of the hub and falling (the hub's back points up, roughly: the drop falls along the parent's -y)
    m.position.set(0, -ph * ph * 6, spec.L + spec.hubLen + 0.15);
    m.scale.setScalar(ph < 0.15 ? ph / 0.15 : 1);
  });
  return { g, kind, len: spec.L, hubLen: spec.hubLen, stylet, drip, drops };
}

/* An RF probe (the thermocouple electrode that goes down a cannula): a fine wire the cannula's
   length, a grey hub and its cable. Origin its tip; along +z. */
export function makeProbe({ L = 10 } = {}) {
  const g = new THREE.Group();
  g.add(rod(0.03, 0.03, 0, L + 1.8, MAT.steel(), 6));
  g.add(rod(0.36, 0.42, L + 1.8, L + 3.6, std(0x8d949c, 0.5), 14));
  const cable = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([[0, 0, L + 3.6], [0, 0.6, L + 7], [0, 3, L + 13], [0, 8, L + 20]].map((p) => new THREE.Vector3(...p))), 24, 0.18, 6), std(0x2c3036, 0.6));
  g.add(cable);
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return { g, L, cable };
}

/* ---------------------------------------------------------------- a syringe
   ml 3, 5 or 10; color the liquid's. Along +z: the luer tip at the origin, the barrel behind it,
   the plunger's thumb press at the back. set({ fill, plunger }): fill 0..1 of the barrel (the
   liquid), plunger 0..1 how far drawn back (default = fill). needle: true adds a drawing-up
   needle on the tip. */
export function makeSyringe({ ml = 10, color = 0xf4f8fb, needle = false } = {}) {
  const g = new THREE.Group();
  const R = { 3: 0.45, 5: 0.6, 10: 0.78 }[ml] || 0.7, L = { 3: 4.6, 5: 5.4, 10: 6.4 }[ml] || 6;
  g.add(rod(0.12, 0.2, -0.12, 0.8, MAT.clear(0xffffff, 0.6), 10));            // (its tip inside a needle's hub, never flush with it)
  g.add(rod(R, R, 0.8, 0.8 + L, MAT.clear(0xf0f6fb, 0.32), 20));
  g.add(mesh(new THREE.BoxGeometry(R * 4.2, 0.18, 0.5), MAT.clear(0xffffff, 0.7), 0, 0, 0.8 + L));      // finger flanges
  const liquid = rod(R * 0.92, R * 0.92, 0, 1, new THREE.MeshPhysicalMaterial({ color, roughness: 0.15, transparent: true, opacity: 0.55, depthWrite: false }), 20);
  g.add(liquid);
  const plunger = new THREE.Group(); g.add(plunger);
  plunger.add(rod(R * 0.95, R * 0.95, 0, 0.35, std(0x2b2e33, 0.6), 20));                               // the stopper
  const ribs = std(0xe9edf0, 0.4, 0);                        // (solid, set into the stopper and the thumb press: never flush with either)
  plunger.add(mesh(new THREE.BoxGeometry(R * 1.2, 0.12, L + 1.2), ribs, 0, 0, 0.3 + (L + 1.1) / 2));
  plunger.add(mesh(new THREE.BoxGeometry(0.12, R * 1.2, L + 1.2), ribs, 0, 0, 0.3 + (L + 1.1) / 2));
  plunger.add(rod(R * 1.1, R * 1.1, L + 1.35, L + 1.55, ribs, 24));
  let ndl = null;
  // the drawing-up needle: its hub on the luer, its tip out front (the syringe's -z)
  if (needle) { ndl = makeNeedle({ kind: 'locator' }); ndl.g.position.z = -(ndl.len + ndl.hubLen); g.add(ndl.g); }
  function set({ fill = 0, plunger: p = null } = {}) {
    const f = clamp01(fill), q = p == null ? f : clamp01(p);
    liquid.visible = f > 0.01;
    liquid.scale.y = Math.max(0.01, f * L - 0.04);                       // (short of the stopper's face)
    liquid.position.z = 0.82 + (f * L - 0.04) / 2;
    plunger.position.z = 0.8 + q * L;
  }
  set({ fill: 0 });
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return { g, set, L, R, needle: ndl };
}

/* ---------------------------------------------------------------- a vial
   A glass vial with a coloured flip cap and its label (text: two short lines). Origin its base; the
   stopper's top at y 4.4. level(k): how full. */
export function makeVial({ lines = ['', ''], cap = 0x2f6fd6, band = '#2f6fd6', liquid = 0xf6fbff } = {}) {
  const g = new THREE.Group();
  g.add(mesh(new THREE.CylinderGeometry(1.2, 1.2, 3.34, 28), MAT.clear(0xf4fbff, 0.35), 0, 1.73, 0));     // (its base 0.06 clear of what it stands on)
  g.add(mesh(new THREE.CylinderGeometry(0.62, 0.62, 0.8, 16), MAT.clear(0xf4fbff, 0.4), 0, 3.8, 0));
  g.add(mesh(new THREE.CylinderGeometry(0.75, 0.75, 0.5, 16), std(0xb8bec4, 0.3, 0.8), 0, 4.15, 0));
  g.add(mesh(new THREE.CylinderGeometry(0.72, 0.72, 0.3, 16), std(cap, 0.5), 0, 4.5, 0));
  const lab = canvasTex(256, 96, (c, w, h) => {
    c.fillStyle = '#fbfbf8'; c.fillRect(0, 0, w, h); c.fillStyle = band; c.fillRect(0, 0, w, 18);
    c.fillStyle = '#1d2228'; c.textAlign = 'center'; c.font = 'bold 26px Arial, sans-serif'; c.fillText(lines[0], w / 2, 50);
    c.font = '20px Arial, sans-serif'; c.fillText(lines[1] || '', w / 2, 80);
  });
  g.add(mesh(new THREE.CylinderGeometry(1.22, 1.22, 2, 20, 1, true, -Math.PI * 0.6, Math.PI * 1.2), new THREE.MeshStandardMaterial({ map: lab, roughness: 0.7 }), 0, 1.6, 0));
  const liq = mesh(new THREE.CylinderGeometry(1.1, 1.1, 1, 20), new THREE.MeshPhysicalMaterial({ color: liquid, roughness: 0.1, transparent: true, opacity: 0.5, depthWrite: false }), 0, 0, 0);
  g.add(liq);
  const level = (k) => { liq.visible = k > 0.01; liq.scale.y = Math.max(0.01, k * 3.1); liq.position.y = 0.15 + k * 3.1 / 2; };
  level(0.85);
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return { g, level, top: [0, 4.65, 0] };
}

/* ---------------------------------------------------------------- the RF generator
   A box on a cart: its screen a canvas the film draws (screen(state)), four output sockets and a
   knob. Origin the floor under its cart; the screen faces +z. screen({ mode: 'SENSORY'|'MOTOR'|
   'PULSED'|'CONTINUOUS'|'', temp (degC), ohms, volts, hz, time (s), on }). */
export function makeGenerator(floorY = -90) {
  const g = new THREE.Group();
  const shell = std(0xe8ebee, 0.45, 0.1), dark = std(0x23272c, 0.6, 0.2);
  // the cart: a post on castors, a shelf
  g.add(mesh(new THREE.CylinderGeometry(2, 2, 70, 12), std(0xb7bcc2, 0.35, 0.7), 0, 35, 0));
  g.add(mesh(rbox(44, 2, 36, 0.9), shell, 0, 71.9, 0));
  for (const [x, z] of [[-18, -14], [18, -14], [-18, 14], [18, 14]]) g.add(mesh(new THREE.SphereGeometry(2.4, 10, 8), dark, x, 2.4, z));
  g.add(mesh(rbox(40, 2, 32, 0.9), std(0xb7bcc2, 0.35, 0.7), 0, 5, 0));
  // the generator
  const box = new THREE.Group(); box.position.y = 73; g.add(box);
  box.add(mesh(rbox(38, 16, 30, 1.6), shell, 0, 8.05, 0));
  box.add(mesh(rbox(38.6, 1.2, 30.6, 0.5), std(0x2f6fd6, 0.5), 0, 2.6, 0));
  const { cv, g: c } = fineCanvas(320, 160, 4);
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  const scr = mesh(new THREE.PlaneGeometry(20, 10), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }), -6, 9.5, 15.2);   // in front of its bezel (14.7..15.12)
  box.add(mesh(rbox(21.4, 11.4, 0.4, 0.18), dark, -6, 9.5, 14.92));
  box.add(scr);
  // (each socket turned to face out: the socket, not the box, that add() returns)
  for (let i = 0; i < 4; i++) box.add(mesh(new THREE.CylinderGeometry(0.8, 0.8, 0.6, 14), dark, 8.5 + (i % 2) * 4.5, 12 - Math.floor(i / 2) * 4.5, 15.1)).children.at(-1).rotation.x = Math.PI / 2;
  const knob = mesh(new THREE.CylinderGeometry(1.6, 1.6, 1.4, 20), dark, 10.75, 4.2, 15.3); knob.rotation.x = Math.PI / 2; box.add(knob);
  g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  function screen({ mode = '', temp = 37, ohms = 0, volts = 0, hz = 0, time = 0, on = false } = {}) {
    c.fillStyle = '#071018'; c.fillRect(0, 0, 320, 160);
    c.fillStyle = on ? '#ffb347' : '#7fd3ff'; c.font = 'bold 20px monospace'; c.fillText(mode, 12, 28);
    c.fillStyle = '#e8f4ff'; c.font = 'bold 44px monospace'; c.fillText(`${Math.round(temp)}°C`, 12, 82);
    c.font = '18px monospace'; c.fillStyle = '#9fc7e0';
    c.fillText(`${Math.round(ohms)} Ω`, 196, 64);
    if (volts) c.fillText(`${volts.toFixed(1)} V`, 196, 90);
    if (hz) c.fillText(`${hz} Hz`, 196, 116);
    const m = Math.floor(time / 60), s = Math.floor(time % 60);
    c.fillStyle = '#e8f4ff'; c.font = 'bold 24px monospace'; c.fillText(`${m}:${String(s).padStart(2, '0')}`, 12, 140);
    if (on) { c.fillStyle = '#ff6b3d'; c.beginPath(); c.arc(298, 22, 8, 0, Math.PI * 2); c.fill(); }
    tex.needsUpdate = true;
  }
  screen();
  const socket = (i) => { const v = new THREE.Vector3(8.5 + (i % 2) * 4.5, 73 + 12 - Math.floor(i / 2) * 4.5, 15.4); return v; };
  return { g, screen, socket, knob };
}

/* ---------------------------------------------------------------- a cable
   A tube between two points that sags (both points in the parent's frame), set(a, b) each frame. */
export function makeCable(color = 0x2c3036, r = 0.25) {
  const mat = std(color, 0.6, 0.1);
  const m = new THREE.Mesh(new THREE.BufferGeometry(), mat);
  m.castShadow = true;
  let key = '';
  m.userData.set = (a, b, sag = 20) => {
    const k = [...a, ...b].map((v) => v.toFixed(1)).join(',');
    if (k === key) return;
    key = k;
    const mid = [(a[0] + b[0]) / 2, Math.min(a[1], b[1]) - sag, (a[2] + b[2]) / 2];
    const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(...a), new THREE.Vector3(...mid), new THREE.Vector3(...b)]);
    m.geometry.dispose();
    m.geometry = new THREE.TubeGeometry(curve, 32, r, 6);
  };
  return m;
}

/* ---------------------------------------------------------------- the sharps container
   A moulded yellow bin, narrower at its foot, a rib round it; a red lid clipped on, its slot open
   down into the dark with the flap stood up behind it, a carrying handle folded back, its label with
   the fill line. Origin its base; the slot at mouth (its frame). */
export function makeSharps() {
  const g = new THREE.Group();
  const yel = new THREE.MeshPhysicalMaterial({ color: 0xf2c418, roughness: 0.42, clearcoat: 0.35, clearcoatRoughness: 0.4, side: THREE.DoubleSide }), red = new THREE.MeshPhysicalMaterial({ color: 0xc8282c, roughness: 0.4, clearcoat: 0.35, clearcoatRoughness: 0.4 });
  // a round-cornered ring w x d at height y, r its corners
  const N = 96, ringAt = (w, d, rad, u) => { const p = roundRect(w, d, rad).getPointAt(Math.min(0.99999, u)); return [p.x, -p.y]; };
  const lev = [[0, 13.2, 9.2], [0.25, 14, 10], [1, 14.5, 10.5], [15.2, 15.6, 11.6], [15.5, 16.3, 12.3], [16.3, 16.3, 12.3], [16.6, 15.7, 11.7], [19.8, 15.9, 11.9]];
  const pts = lev.map(([, w, d]) => Array.from({ length: N + 1 }, (_, i) => ringAt(w, d, 2.4, i / N % 1)));
  const skin = sheet(N, lev.length - 1, (u, v) => { const j = Math.round(v * (lev.length - 1)), p = pts[j][Math.round(u * N)]; return [p[0], lev[j][0], p[1]]; }, { closeU: true });
  g.add(new THREE.Mesh(skin, yel));
  const foot = new THREE.Mesh(new THREE.ShapeGeometry(roundRect(13.2, 9.2, 2.2)), yel); foot.rotation.x = Math.PI / 2; foot.position.y = 0.05; g.add(foot);
  // two upright flutes either side of the label
  for (const x of [-6.3, 6.3]) { const f = mesh(rbox(0.5, 12, 0.5, 0.24), yel, x, 8, 5.52); f.rotation.x = 0.039; g.add(f); }
  // the lid: a rim over the bin, a raised deck with the slot cut through it
  const lidOf = (w, d, rad, h, y, hole) => { const sh = roundRect(w, d, rad); if (hole) sh.holes.push(roundRect(...hole, THREE.Path)); const e = new THREE.ExtrudeGeometry(sh, { depth: h, bevelEnabled: true, bevelSize: 0.25, bevelThickness: 0.25, bevelSegments: 4, curveSegments: 10 }); e.rotateX(-Math.PI / 2); const m = new THREE.Mesh(e, red); m.position.y = y; g.add(m); return m; };
  const slot = [9.4, 3.6, 1.2, 0, -1.5];
  lidOf(16.6, 12.6, 2.7, 1.5, 19.3, slot); lidOf(14, 9.6, 2, 0.5, 21.4, slot);
  const well = new THREE.Mesh(new THREE.BoxGeometry(10.4, 11, 4.6), new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.9, side: THREE.BackSide })); well.position.set(0, 14.2, 1.5); g.add(well);     // the dark inside
  // the flap that shuts it for good, stood open on its hinge
  const flap = new THREE.Group(); flap.position.set(0, 22.4, -1.6); flap.rotation.x = -0.32; g.add(flap);
  flap.add(mesh(rbox(10.4, 4.4, 0.45, 0.2), red, 0, 2.5, 0)); flap.add(mesh(rbox(9.2, 3.2, 0.3, 0.14), red, 0, 2.5, 0.3)); flap.add(mesh(rbox(3, 0.6, 0.9, 0.2), red, 0, 4.6, 0.3));
  for (const x of [-3.6, 0, 3.6]) { const h = mesh(new THREE.CylinderGeometry(0.42, 0.42, 1.8, 16), red, x, 22.35, -1.6); h.rotation.z = Math.PI / 2; g.add(h); }
  // clips down the sides, the handle folded back
  for (const s of [-1, 1]) { g.add(mesh(rbox(0.7, 3.6, 3, 0.25), red, s * 8.55, 18.9, 0)); g.add(mesh(rbox(0.5, 0.6, 2.4, 0.2), red, s * 8.95, 17.6, 0)); g.add(mesh(new THREE.SphereGeometry(0.75, 16, 12), std(0x2a2d31, 0.5), s * 8.6, 20.2, -4)); }
  g.add(new THREE.Mesh(cord([[-8.7, 20.2, -4], [-8.7, 19.4, -6.4], [-6.6, 18.4, -7.8], [0, 18, -8.1], [6.6, 18.4, -7.8], [8.7, 19.4, -6.4], [8.7, 20.2, -4]], 0.38), std(0x2a2d31, 0.5)));
  const lab = canvasTex(440, 512, (c, w, h) => {
    c.fillStyle = '#fbfaf4'; c.beginPath(); c.roundRect(4, 4, w - 8, h - 8, 26); c.fill(); c.lineWidth = 5; c.strokeStyle = '#c8282c'; c.stroke();
    c.fillStyle = '#c8282c'; c.fillRect(6, 62, w - 12, 66); c.fillStyle = '#fff'; c.font = 'bold 54px Arial, sans-serif'; c.textAlign = 'center'; c.fillText('SHARPS', w / 2, 114);
    c.fillStyle = '#c8282c'; c.font = 'bold 21px Arial, sans-serif'; c.fillText('FILL TO THIS LINE', w / 2, 44); c.lineWidth = 4; c.setLineDash([12, 8]); c.beginPath(); c.moveTo(18, 54); c.lineTo(w - 18, 54); c.stroke(); c.setLineDash([]);
    biohazard(c, w / 2, 288, 108, '#1d1d1d', '#fbfaf4');
    c.fillStyle = '#1d1d1d'; c.font = 'bold 38px Arial, sans-serif'; c.fillText('BIOHAZARD', w / 2, 444); c.font = '22px Arial, sans-serif'; c.fillText('Do not reach in. Do not recap.', w / 2, 480);
  });
  const label = mesh(new THREE.PlaneGeometry(10.8, 12.57), new THREE.MeshStandardMaterial({ map: lab, roughness: 0.6, transparent: true, depthWrite: false }), 0, 8.2, 5.62); label.rotation.x = 0.0387; g.add(label);   // laid on the sloping front
  g.traverse((o) => { if (o.isMesh) { o.castShadow = o !== label; o.receiveShadow = true; } });
  return { g, mouth: [0, 22.2, 1.5] };
}
/* The biohazard sign: three open horns round a ring, cut apart in the middle. */
function biohazard(c, x, y, R, ink, paper) {
  const r = R / 5.2, at = (k, d) => { const a = -Math.PI / 2 + k * Math.PI * 2 / 3; return [x + Math.cos(a) * d * r, y + Math.sin(a) * d * r]; };
  const dot = (p, rad, col) => { c.fillStyle = col; c.beginPath(); c.arc(p[0], p[1], rad * r, 0, Math.PI * 2); c.fill(); };
  for (let k = 0; k < 3; k++) dot(at(k, 2.2), 2.95, ink);
  for (let k = 0; k < 3; k++) dot(at(k, 2.95), 2.25, paper);
  c.strokeStyle = ink; c.lineWidth = 0.72 * r; c.beginPath(); c.arc(x, y, 2.55 * r, 0, Math.PI * 2);
  c.save(); const hole = new Path2D(); hole.rect(0, 0, 9999, 9999); for (let k = 0; k < 3; k++) { const p = at(k, 2.95); hole.moveTo(p[0] + 1.75 * r, p[1]); hole.arc(p[0], p[1], 1.75 * r, 0, Math.PI * 2); } c.clip(hole, 'evenodd');
  c.restore(); c.save(); const horns = new Path2D(); for (let k = 0; k < 3; k++) { const p = at(k, 2.95); horns.moveTo(p[0] + 2 * r, p[1]); horns.arc(p[0], p[1], 2 * r, 0, Math.PI * 2); } c.clip(horns); c.stroke(); c.restore();
  dot([x, y], 0.72, paper);
  c.strokeStyle = paper; c.lineWidth = 0.34 * r; for (let k = 0; k < 3; k++) { const p = at(k, 1.25); c.beginPath(); c.moveTo(x, y); c.lineTo(p[0], p[1]); c.stroke(); }
}

/* ---------------------------------------------------------------- the grounding pad
   A dispersive pad, 14 x 9 cm: white foam, its blue gel face down, a lead off one end. A flat
   grid (the skin's shape is laid in by the kit). Along x and z, face down at y 0. */
export function makeGroundPad() {
  const g = new THREE.Group();
  const geo = new THREE.PlaneGeometry(14, 9, 14, 9); geo.rotateX(-Math.PI / 2);
  const tex = canvasTex(256, 160, (c, w, h) => {
    c.fillStyle = '#f7f7f4'; c.fillRect(0, 0, w, h); c.strokeStyle = '#2f6fd6'; c.lineWidth = 8; c.strokeRect(14, 14, w - 28, h - 28);
    c.fillStyle = '#2f6fd6'; c.font = 'bold 26px Arial, sans-serif'; c.textAlign = 'center'; c.fillText('RETURN', w / 2, h / 2 + 9);
  });
  const pad = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.8, side: THREE.DoubleSide }));
  g.add(pad);
  const tab = mesh(new THREE.BoxGeometry(3, 0.3, 3), std(0x2f6fd6, 0.5), 8.2, 0.15, 0); g.add(tab);
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return { g, pad, geo, rest: geo.attributes.position.array.slice(), lead: [9.5, 0.3, 0] };
}

/* ---------------------------------------------------------------- gauze and tape
   A folded gauze square with two strips of tape across it, laid on the skin by the kit (a small
   grid it conforms). Along x and z. */
export function makeDressing() {
  const g = new THREE.Group();
  const gz = new THREE.PlaneGeometry(5, 5, 6, 6); gz.rotateX(-Math.PI / 2);
  const gauze = new THREE.Mesh(gz, new THREE.MeshStandardMaterial({ color: 0xfcfcf8, roughness: 0.95, side: THREE.DoubleSide }));
  g.add(gauze);
  const tapes = [-1.4, 1.4].map((z) => {
    const tg = new THREE.PlaneGeometry(9, 1.6, 9, 2); tg.rotateX(-Math.PI / 2);
    const t = new THREE.Mesh(tg, new THREE.MeshStandardMaterial({ color: 0xf1ede2, roughness: 0.7, transparent: true, opacity: 0.92, side: THREE.DoubleSide }));
    t.position.set(0, 0.06, z); g.add(t);
    return t;
  });
  return { g, gauze, tapes };
}
