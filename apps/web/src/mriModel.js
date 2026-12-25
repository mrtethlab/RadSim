/* ============================================================================
   THE MAGNET ROOM: the scanner, its docking table, the coils, the patient, and the room itself
   ============================================================================
   Modelled on a modern wide-bore whole-body scanner (70 cm patient bore, about 1.7 m long, the
   isocentre near 1 m off the floor): a smooth white shell whose bore flares toward the patient with
   a ring of light round it, a glass control panel on either side, a screen over the bore, and on the
   roof the cold head and the quench pipe that would carry the helium out of the building.

   Frame, cm: the ISOCENTRE is the origin, y up, the bore along z. The table docks on the +z side, so
   a patient lying head first has the head toward -z. The 5 gauss (0.5 mT) line is drawn on the floor
   at 2.6 m to the sides and 4.6 m along the bore, as an actively shielded 3 T magnet's is.

   Everything the patient lies on rides in `cradle`: sync() puts it where the table is. The coils,
   the cloth and the patient are modelled in the BODY's frame (cm, +x left, +y posterior, +z head).
   ============================================================================ */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { environment } from './studio.js';

export const MAG = { BORE: 35, HALF: 84, W: 111, TOP: 116, FLOOR: -98, LASER: 95, HOME: 214, YUP: -17.5, YDOWN: -44, CRADLE: 236 };
const { BORE, HALF, W, TOP, FLOOR } = MAG;

function mats(renderer) {
  const e = environment(renderer);
  const std = (color, roughness = 0.5, metalness = 0, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness, metalness, envMap: e, envMapIntensity: 0.45, ...extra });
  const gloss = (color, extra = {}) => new THREE.MeshPhysicalMaterial({ color, roughness: 0.34, metalness: 0, clearcoat: 0.6, clearcoatRoughness: 0.22, envMap: e, envMapIntensity: 0.5, ...extra });
  return {
    std, gloss, shell: gloss(0xe9edf1), shell2: gloss(0xc9d3dc), grey: std(0x9aa5b0, 0.55), greyD: std(0x4b555f, 0.5), dark: std(0x1d2329, 0.45),
    pad: std(0x3c4a57, 0.86), coil: gloss(0xdfe5ea), rubber: std(0x1a1d21, 0.9), steel: std(0xb9c1c8, 0.32, 0.75),
    foam: std(0x5f7f96, 0.95), sheet: std(0xeaf0f3, 0.95, 0, { side: THREE.DoubleSide }), accent: std(0x2aa9ba, 0.45),
    skin: std(0xc99a7e, 0.72), hair: std(0x33251c, 0.95), gown: std(0x8db4cb, 0.93), sock: std(0x3f6f86, 0.95), wall: std(0xd7dde1, 0.93), wall2: std(0xaebdc8, 0.93),
  };
}
const rbox = (w, h, d, r, seg = 4) => new RoundedBoxGeometry(w, h, d, seg, Math.max(0.01, Math.min(r, w / 2, h / 2, d / 2) - 1e-3));
const mesh = (geo, mat, x = 0, y = 0, z = 0) => {
  const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; return m;
};
function canvasTex(w, h, draw) {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  const g = cv.getContext('2d'); if (draw) draw(g, w, h);
  const t = new THREE.CanvasTexture(cv); t.anisotropy = 8; t.colorSpace = THREE.SRGBColorSpace; t.userData = { g, w, h };
  return t;
}
const decal = (tex, w, h, extra = {}) => new THREE.Mesh(new THREE.PlaneGeometry(w, h),
  new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, ...extra }));
const tube = (pts, r, mat, seg = 60) => {
  const m = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p))), seg, r, 8), mat);
  m.castShadow = true; return m;
};
function rr(g, x, y, w, h, r) {
  g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}
const FONT = '"Barlow Condensed", Arial';

/* ---------------------------------------------------------------- the magnet's shell */
// the outline: a rounded rectangle, a little narrower at the floor
function outline(th) {
  const c = Math.cos(th), s = Math.sin(th), n = 3.5, cy = (TOP + FLOOR) / 2, b = (TOP - FLOOR) / 2;
  const k = (Math.abs(c / W) ** n + Math.abs(s / b) ** n) ** (-1 / n);
  let x = c * k; const y = cy + s * k;
  if (y < cy) x *= 1 - 0.055 * ((cy - y) / b) ** 2;
  return [x, y];
}
function shellGeometry(rings, N = 144) {
  // rings: functions th -> [x, y, z]; stitched into one smooth skin, the seam shared
  const pos = [], idx = [];
  for (const f of rings) for (let i = 0; i < N; i++) pos.push(...f(i / N * 2 * Math.PI));
  for (let r = 0; r + 1 < rings.length; r++) for (let i = 0; i < N; i++) {
    const a = r * N + i, b = r * N + (i + 1) % N, c = a + N, d = b + N; idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}
const FLARE_R = 53, FLARE_Z = 61;
function magnet(M) {
  const g = new THREE.Group();
  const circ = (r, z) => (th) => [r * Math.cos(th), r * Math.sin(th), z];
  const bore = [0, 20, 40, 52, FLARE_Z].map((z) => circ(BORE, z));
  const flare = [circ(BORE, FLARE_Z)];
  for (let k = 1; k <= 12; k++) {
    const f = k / 12 * Math.PI / 2;
    flare.push(circ(BORE + (FLARE_R - BORE) * (1 - Math.cos(f)), FLARE_Z + (HALF - FLARE_Z) * Math.sin(f)));
  }
  // the front: from the flare's rim out to the edge of the outline, slightly domed, then round the corner
  const R = 11, cy = (TOP + FLOOR) / 2;
  const inset = (th, d) => { const [x, y] = outline(th), l = Math.hypot(x, y - cy); return [x * (1 - d / l), cy + (y - cy) * (1 - d / l)]; };
  const face = [];
  for (let k = 0; k <= 16; k++) {
    const t = k / 16, e = t * t * (3 - 2 * t) * 0.35 + t * 0.65;
    face.push((th) => { const o = inset(th, R); return [FLARE_R * Math.cos(th) * (1 - e) + o[0] * e, FLARE_R * Math.sin(th) * (1 - e) + o[1] * e, HALF - 3.2 * t * t]; });
  }
  for (let k = 1; k <= 8; k++) {
    const f = k / 8 * Math.PI / 2;
    face.push((th) => [...inset(th, R * (1 - Math.sin(f))), HALF - 3.2 - R * (1 - Math.cos(f))]);
  }
  const side = [(th) => [...outline(th), HALF - 3.2 - R], (th) => [...outline(th), 8]];
  const seam = [(th) => [...inset(th, 1.6), 8], (th) => [...inset(th, 1.6), 0]];
  const flip = (rs) => rs.map((f) => (th) => { const p = f(th); return [p[0], p[1], -p[2]]; }).reverse();
  const inner = M.gloss(0xdfe6ea, { side: THREE.DoubleSide });
  for (const [rs, mat] of [[bore, inner], [flare, M.gloss(0xf2f5f7)], [face, M.shell], [side, M.shell], [seam, M.greyD]])
    for (const r of [rs, flip(rs)]) g.add(mesh(shellGeometry(r), mat));
  // the ring of light at the flare's rim, its spill on the shell, and two lines of light in the bore's roof
  const glow = new THREE.MeshBasicMaterial({ color: 0x7fe6f2 });
  const ring = new THREE.Mesh(new THREE.TorusGeometry(FLARE_R + 0.6, 0.75, 10, 128), glow); ring.position.z = HALF + 0.05; g.add(ring);
  const halo = decal(canvasTex(512, 512, (c) => {
    const q = c.createRadialGradient(256, 256, 196, 256, 256, 252);
    q.addColorStop(0, 'rgba(120,230,245,0)'); q.addColorStop(0.36, 'rgba(120,230,245,.55)'); q.addColorStop(1, 'rgba(120,230,245,0)');
    c.fillStyle = q; c.fillRect(0, 0, 512, 512);
  }), 128, 128, { opacity: 0.55 });
  halo.position.z = HALF + 0.7; g.add(halo);
  const strip = new THREE.MeshBasicMaterial({ color: 0xf6fbff });
  for (const s of [-1, 1]) {
    const a = Math.PI / 2 + s * 0.62, l = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.3, 112), strip);
    l.position.set((BORE - 0.4) * Math.cos(a), (BORE - 0.4) * Math.sin(a), 0); l.rotation.z = a - Math.PI / 2; g.add(l);
  }
  g.add(mesh(new THREE.BoxGeometry(7, 0.8, 2.4), M.dark, 0, FLARE_R + 1.6, HALF + 0.4));      // the laser's window
  const badge = decal(canvasTex(640, 128, (c) => {
    c.fillStyle = '#5d6f7f'; c.font = `600 58px ${FONT}`; c.textBaseline = 'middle'; c.letterSpacing = '4px'; c.fillText('SEAMENS', 6, 44);
    c.fillStyle = '#2a93a3'; c.font = `500 40px ${FONT}`; c.fillText('MAGNETONE VIDI', 8, 98);
  }), 40, 8);
  badge.position.set(-74, 74, HALF - 0.8); g.add(badge);
  const field = canvasTex(256, 128), fieldDecal = decal(field, 15, 7.5); fieldDecal.position.set(80, 74, HALF - 0.9); g.add(fieldDecal);
  // the control panels either side of the bore
  const panels = [];
  for (const s of [-1, 1]) {
    const p = new THREE.Group(), t = canvasTex(340, 600), f = decal(t, 15.6, 27.6, { transparent: false });
    p.add(mesh(rbox(17, 30, 2.4, 1.1), M.dark)); f.position.z = 1.32; p.add(f); p.position.set(s * 78, 2, HALF + 0.3); g.add(p); panels.push(t);
  }
  // the screen over the bore
  const scr = new THREE.Group(), screen = canvasTex(960, 470), sf = decal(screen, 47, 23, { transparent: false });
  scr.add(mesh(rbox(50, 25, 2.6, 1.6), M.dark)); sf.position.z = 1.42; scr.add(sf); scr.position.set(0, 80, HALF + 0.4); g.add(scr);
  // on the roof: the turret, the cold head and the quench pipe
  g.add(mesh(rbox(74, 14, 70, 5), M.shell2, 0, TOP + 4, -22));
  g.add(mesh(new THREE.CylinderGeometry(9, 9, 26, 32), M.steel, 24, TOP + 22, -18), mesh(new THREE.CylinderGeometry(6, 7.5, 12, 32), M.greyD, 24, TOP + 40, -18));
  g.add(mesh(new THREE.CylinderGeometry(13, 13, 70, 36), M.std(0xd8dde1, 0.6, 0.25), -20, TOP + 44, -26));
  for (const y of [16, 40, 64]) g.add(mesh(new THREE.TorusGeometry(13.4, 0.9, 10, 40).rotateX(Math.PI / 2), M.steel, -20, TOP + y, -26));
  g.add(mesh(rbox(2 * W - 26, 7, 2 * HALF - 30, 2), M.greyD, 0, FLOOR + 3.4, 0));                // the plinth
  g.add(mesh(rbox(47, 4, 2 * HALF + 6, 1.4), M.shell2, 0, MAG.YUP - 9.2, 0));                    // the bridge the cradle runs on
  return { group: g, panels, screen, field, glow };
}

/* ---------------------------------------------------------------- the docking table */
function table(M) {
  const g = new THREE.Group(), lift = new THREE.Group(), cradle = new THREE.Group(), Z0 = MAG.HOME;
  g.add(lift);
  // the trolley: a base on four castors, a column, the frame that rises
  g.add(mesh(rbox(58, 9, 176, 4), M.shell, 0, FLOOR + 14, Z0), mesh(rbox(40, 10, 120, 4), M.shell2, 0, FLOOR + 23, Z0));
  for (const x of [-25, 25]) for (const z of [-74, 74]) {
    g.add(mesh(new THREE.CylinderGeometry(5.4, 5.4, 3.6, 24).rotateZ(Math.PI / 2), M.rubber, x, FLOOR + 5.4, Z0 + z));
    g.add(mesh(new THREE.CylinderGeometry(3, 3, 3.9, 20).rotateZ(Math.PI / 2), M.steel, x, FLOOR + 5.4, Z0 + z));
  }
  const column = mesh(rbox(34, 30, 96, 5), M.greyD, 0, FLOOR + 40, Z0); g.add(column);
  lift.add(mesh(rbox(54, 11, 214, 4.5), M.shell, 0, -13.2, Z0 + 4));
  for (const s of [-1, 1]) lift.add(mesh(rbox(2.2, 3.6, 190, 1), M.accent, s * 27.6, -11.5, Z0 + 4));
  lift.add(tube([[-22, -12, Z0 + 110], [-22, -6, Z0 + 120], [0, -4, Z0 + 122], [22, -6, Z0 + 120], [22, -12, Z0 + 110]], 1.4, M.steel));
  g.add(mesh(rbox(44, 18, 14, 4), M.shell2, 0, FLOOR + 40, HALF + 14));                          // the docking nose
  // the cradle: a shallow trough with a dark mattress
  const L = MAG.CRADLE, sh = new THREE.Shape();
  sh.moveTo(-24, -3.2); sh.quadraticCurveTo(0, -8.4, 24, -3.2); sh.lineTo(24.6, -1.4); sh.quadraticCurveTo(0, -5.6, -24.6, -1.4); sh.closePath();
  const tr = new THREE.ExtrudeGeometry(sh, { depth: L, bevelEnabled: false, curveSegments: 24 }); tr.translate(0, 0, -L / 2); cradle.add(mesh(tr, M.shell));
  const pd = new THREE.Shape(); pd.moveTo(-22.6, -1.5); pd.quadraticCurveTo(0, -5.4, 22.6, -1.5); pd.lineTo(22.2, 0); pd.lineTo(-22.2, 0); pd.closePath();
  const pg = new THREE.ExtrudeGeometry(pd, { depth: L - 6, bevelEnabled: true, bevelSize: 0.35, bevelThickness: 0.35, bevelSegments: 3, curveSegments: 20 });
  pg.translate(0, -0.35, -(L - 6) / 2); cradle.add(mesh(pg, M.pad));
  for (const s of [-1, 1]) for (const z of [-104, -70, 10, 70]) cradle.add(mesh(rbox(2.4, 1.5, 6, 0.5), M.dark, s * 23.6, -1.3, z));   // the coils' sockets
  lift.add(cradle);
  return { group: g, lift, cradle, column };
}

/* ---------------------------------------------------------------- the patient */
async function gunzip(url) {
  const r = await fetch(url); if (!r.ok) throw new Error(r.status + ' ' + url);
  const ab = await r.arrayBuffer(), u = new Uint8Array(ab, 0, 2);
  // (some servers undo the gzip themselves)
  return u[0] === 31 && u[1] === 139 ? new Response(new Blob([ab]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer() : ab;
}
export async function loadPatient(M, name = 'mrpatient') {
  const base = `${import.meta.env.BASE_URL}models/${name}/${name}`;
  const [j, ab] = await Promise.all([fetch(base + '.json').then((r) => r.json()), gunzip(base + '.bin.gz')]);
  const g = new THREE.Group(), tinted = (m) => { const q = m.clone(); q.color.setHex(0xffffff); q.vertexColors = true; return q; };
  const mat = { head: tinted(M.skin), hair: M.hair, body: tinted(M.skin), gown: tinted(M.gown), socks: M.sock }; let o = 0;
  for (const p of j.parts) {
    const v = new Int16Array(ab.slice(o, o + p.verts * 6)); o += p.verts * 6;
    const ix = new Uint32Array(ab.slice(o, o + p.tris * 12)); o += p.tris * 12;
    const f = new Float32Array(v.length); for (let i = 0; i < f.length; i++) f[i] = v[i] * j.unit / 10;
    const q = new THREE.BufferGeometry(); q.setAttribute('position', new THREE.BufferAttribute(f, 3)); q.setIndex(new THREE.BufferAttribute(ix, 1));
    if (p.tint) { q.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(ab.slice(o, o + p.verts * 4)), 4, true)); o += p.verts * 4; }
    q.computeVertexNormals();
    const m = mesh(q, mat[p.name]); m.name = p.name; g.add(m);
  }
  const H = j.top, Y = (i, k) => H.y[k * H.nx + i];
  // how high the patient comes at (x, z), cm over the table; body mm in
  const at = (x, z) => {
    if (x < H.x0 || x > H.x0 + (H.nx - 1) * H.step || z < H.z0 || z > H.z0 + (H.nz - 1) * H.step) return 0;
    const u = Math.min(H.nx - 1.001, (x - H.x0) / H.step), w = Math.min(H.nz - 1.001, (z - H.z0) / H.step), a = Math.floor(u), b = Math.floor(w), s = u - a, t = w - b;
    return (j.rest - ((Y(a, b) * (1 - s) + Y(a + 1, b) * s) * (1 - t) + (Y(a, b + 1) * (1 - s) + Y(a + 1, b + 1) * s) * t)) / 10;
  };
  return { group: g, j, at };
}
/* A cloth over the patient between two heights of the body (mm), falling to the table at its sides.
   thick: how far it stands off them (cm). */
export function drape(P, z0, z1, { half = 330, thick = 1.0, lift = 0, nx = 64, nz = 90, ripple = 0.5 } = {}) {
  const pos = [], uv = [], idx = [], h = [], S = nx + 1, X = (i) => (i / nx * 2 - 1) * half, Z = (k) => z0 + (z1 - z0) * k / nz;
  for (let k = 0; k <= nz; k++) for (let i = 0; i <= nx; i++) {
    let m = 0; for (const [dx, dz] of [[0, 0], [22, 0], [-22, 0], [0, 26], [0, -26]]) m = Math.max(m, P.at(X(i) + dx, Z(k) + dz)); h.push(m);
  }
  // cloth is stiff: it bridges what is narrow, and falls away only so steeply
  const at = (i, k) => h[k * S + i], fall = 1.9 * 2 * half / nx / 10;
  for (let k = 0; k <= nz; k++) {
    for (let i = 1; i <= nx; i++) h[k * S + i] = Math.max(at(i, k), at(i - 1, k) - fall);
    for (let i = nx - 1; i >= 0; i--) h[k * S + i] = Math.max(at(i, k), at(i + 1, k) - fall);
  }
  for (let pass = 0; pass < 3; pass++) {
    const c = h.slice();
    for (let k = 0; k <= nz; k++) for (let i = 0; i <= nx; i++) {
      let s = 0, n = 0;
      for (let q = Math.max(0, k - 1); q <= Math.min(nz, k + 1); q++) for (let p = Math.max(0, i - 1); p <= Math.min(nx, i + 1); p++) { s += c[q * S + p]; n++; }
      h[k * S + i] = at(i, k) * 0.35 + s / n * 0.65;
    }
  }
  // (and what stands up narrow, the toes, is not smoothed through)
  for (let k = 0; k <= nz; k++) for (let i = 0; i <= nx; i++) h[k * S + i] = Math.max(at(i, k), P.at(X(i), Z(k)), P.at(X(i) - 9, Z(k)), P.at(X(i) + 9, Z(k)));
  for (let k = 0; k <= nz; k++) for (let i = 0; i <= nx; i++) {
    const x = X(i), z = Z(k), t = at(i, k), hem = Math.min(1, 0.55 + 0.45 * Math.min(k, nz - k) / 3);
    const w = ripple * (0.35 * Math.sin(x / 23 + z / 71) + 0.3 * Math.sin(z / 33 - x / 90) + 0.2 * Math.sin(z / 14 + x / 19));
    pos.push(x / 10, P.j.rest / 10 - (Math.max(0.25, t) + thick * hem + lift + w * Math.min(1, t / 5)), z / 10); uv.push(i / nx, k / nz);
  }
  for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) { const a = k * S + i, b = a + 1, c = a + S, d = c + 1; idx.push(a, b, c, b, d, c); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}

/* ---------------------------------------------------------------- the coils (body frame: -y is up) */
const arcShell = (r0, r1, len, a0, a1, mat, seg = 48) => {
  const s = new THREE.Shape(); s.absarc(0, 0, r1, a0, a1, false); s.absarc(0, 0, r0, a1, a0, true); s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: len, bevelEnabled: true, bevelSize: 0.35, bevelThickness: 0.35, bevelSegments: 3, curveSegments: seg });
  g.translate(0, 0, -len / 2); return mesh(g, mat);
};
const UP = -Math.PI / 2;
function headCoil(M) {
  const g = new THREE.Group(), c = [0, 2.2, 91.5];
  const back = arcShell(12.6, 15.4, 27, 0, Math.PI, M.coil); back.position.set(...c);
  const pad = arcShell(11.4, 12.5, 24, 0.35, Math.PI - 0.35, M.pad); pad.position.set(...c);
  g.add(back, pad, mesh(rbox(33, 3.2, 38, 1.4), M.coil, 0, 13.4, 89.5));
  // the front half: ribs over the face with windows for the eyes, two rings holding them
  const front = new THREE.Group(); front.position.set(...c);
  const rib = (a, w, z0, z1) => { const q = arcShell(13.2, 15.3, z1 - z0, a - w / 2, a + w / 2, M.coil, 10); q.position.z = (z0 + z1) / 2; front.add(q); };
  for (const z of [-11.4, 11.4]) { const r = arcShell(13.0, 15.5, 4.2, Math.PI + 0.02, 2 * Math.PI - 0.02, M.coil); r.position.z = z; front.add(r); }
  for (const da of [-1.32, -0.74, 0, 0.74, 1.32]) rib(UP + da, da === 0 ? 0.14 : 0.20, -11, 11);
  for (const s of [-1, 1]) { const r = arcShell(13.2, 15.3, 3.0, UP + s * 0.40 - 0.42, UP + s * 0.40 + 0.42, M.coil, 12); r.position.z = 5.6; front.add(r); }
  // the mirror on its two posts, looking down the bore past the feet
  const mir = new THREE.Group(), gl = mesh(rbox(12, 0.5, 6.5, 0.2), M.std(0xaed0dd, 0.05, 0.9, { envMapIntensity: 1.2 })); gl.rotation.x = -0.75; mir.add(gl);
  for (const s of [-1, 1]) mir.add(mesh(new THREE.CylinderGeometry(0.4, 0.4, 6, 10), M.greyD, s * 6.2, 2.6, -1));
  mir.position.set(0, -19.6, 1.8); front.add(mir);
  for (const s of [-1, 1]) front.add(mesh(rbox(1.6, 3.4, 7, 0.6), M.accent, s * 15.8, -0.6, 0));
  g.add(front, tube([[14, 13, 104], [19, 12.8, 100], [23, 13.4, 92], [23.6, 13.8, 82]], 0.75, M.greyD));
  return g;
}
const KNEE = [-11.8, 4.6, -20.6];
function kneeCoil(M) {
  const g = new THREE.Group(), [x, y, z] = KNEE; g.add(mesh(rbox(27, 3, 30, 1.2), M.coil, x, 13.2, z));
  const lo = arcShell(9.6, 12.4, 22, 0.02, Math.PI - 0.02, M.coil), pad = arcShell(8.3, 9.5, 21, 0.25, Math.PI - 0.25, M.pad), hi = new THREE.Group();
  for (const o of [lo, pad, hi]) o.position.set(x, y, z);
  for (const dz of [-9.2, 9.2]) { const r = arcShell(9.6, 12.4, 3.6, Math.PI + 0.02, 2 * Math.PI - 0.02, M.coil); r.position.z = dz; hi.add(r); }
  for (const da of [-1.18, -0.53, 0, 0.53, 1.18]) hi.add(arcShell(9.8, 12.3, 16, UP + da - 0.15, UP + da + 0.15, M.coil, 10));
  for (const s of [-1, 1]) hi.add(mesh(rbox(1.5, 3, 6, 0.5), M.accent, s * 12.6, 0, 0));
  g.add(lo, pad, hi, tube([[x - 6, 13, z - 14], [x - 9, 13, z - 20], [-23.4, 13.8, z - 26]], 0.75, M.greyD));
  return g;
}
function coilTexture() {                                                             // a flexible array: its elements quilted into the cover
  return canvasTex(768, 512, (g, w, h) => {
    g.fillStyle = '#e3e9ed'; g.fillRect(0, 0, w, h); g.strokeStyle = 'rgba(70,92,110,.55)'; g.lineWidth = 5;
    for (let r = 0; r < 3; r++) for (let c = 0; c < 6; c++) { rr(g, 22 + c * 122, 26 + r * 156, 112, 146, 26); g.stroke(); }
    g.fillStyle = '#2aa9ba'; g.fillRect(0, h / 2 - 5, w, 10); g.fillStyle = '#51636f'; g.font = `700 34px ${FONT}`; g.fillText('BODY 18', 40, 70);
  });
}
function bodyCoil(M, P, zc) {
  const g = new THREE.Group();
  g.add(mesh(drape(P, zc - 190, zc + 190, { half: 225, thick: 1.8, lift: 1.2, nx: 48, nz: 30, ripple: 0 }), M.std(0xffffff, 0.75, 0, { map: coilTexture(), side: THREE.DoubleSide })));
  const st = M.std(0x2f3a45, 0.9, 0, { side: THREE.DoubleSide });
  for (const dz of [-120, 120]) g.add(mesh(drape(P, zc + dz - 26, zc + dz + 26, { half: 262, thick: 2.1, lift: 1.4, nx: 48, nz: 4, ripple: 0 }), st));
  g.add(tube([[14, -14, zc / 10 - 17], [20, -13, zc / 10 - 24], [27, 4, zc / 10 - 28], [24.2, 13.6, zc / 10 - 30]], 0.85, M.greyD));
  return g;
}
function spineCoil(M) {                                                              // the coil in the table: a raised pad under the back, its elements marked
  const g = new THREE.Group(), t = canvasTex(320, 1024, (c, w, h) => {
    c.fillStyle = '#c9d3dc'; c.fillRect(0, 0, w, h); c.strokeStyle = 'rgba(42,147,163,.9)'; c.lineWidth = 6;
    for (let k = 0; k < 8; k++) for (let q = 0; q < 2; q++) { rr(c, 34 + q * 130, 16 + k * 125, 122, 116, 20); c.stroke(); }
  });
  const d = decal(t, 44, 118, { transparent: false }); d.rotation.x = Math.PI / 2; d.position.set(0, 13.52, 38); g.add(d);
  return g;
}
function phones(M) {
  const g = new THREE.Group();
  for (const s of [-1, 1]) {
    g.add(mesh(new THREE.CylinderGeometry(3.9, 4.3, 2.8, 28).rotateZ(Math.PI / 2), M.greyD, s * 9.4, 3.6, 87.8));
    g.add(mesh(new THREE.CylinderGeometry(3.0, 3.0, 0.5, 24).rotateZ(Math.PI / 2), M.accent, s * 11, 3.6, 87.8));
  }
  g.add(tube([[-10.4, 1, 88.5], [-10.2, -4, 95], [-6, -3.4, 101.6], [0, -1.2, 104.2], [6, -3.4, 101.6], [10.2, -4, 95], [10.4, 1, 88.5]], 0.62, M.greyD));
  return g;
}
function plugs(M) {
  const g = new THREE.Group(), y = M.std(0xf2a33a, 0.8);
  for (const s of [-1, 1]) g.add(mesh(new THREE.CylinderGeometry(0.55, 0.75, 1.6, 14).rotateZ(Math.PI / 2), y, s * 8.6, 3.5, 87.8));
  return g;
}
function squeeze(M) {
  const g = new THREE.Group(), b = mesh(new THREE.SphereGeometry(2.5, 24, 18), M.std(0x8796a1, 0.55)); b.scale.set(0.85, 0.85, 1.25); b.position.set(-19.4, 2.7, 5.2);
  g.add(b, tube([[-19.4, 3.0, 2.4], [-19.8, 9.4, -3], [-23.4, 13.0, -14], [-24.2, 13.2, -50], [-24.2, 13.2, -76]], 0.32, M.greyD));
  return g;
}
function wedge(M) {
  const s = new THREE.Shape(); s.moveTo(-15, 0); s.quadraticCurveTo(0, 8, 15, 0); s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: 42, bevelEnabled: true, bevelSize: 0.6, bevelThickness: 0.6, bevelSegments: 3 }); g.translate(0, 0, -21); g.rotateY(Math.PI / 2); g.scale(1, -1, 1); g.computeVertexNormals();
  const m = mesh(g, M.foam); m.material = m.material.clone(); m.material.side = THREE.DoubleSide; m.position.set(0, 13.7, -21); return m;
}
function kneePads(M) {
  const g = new THREE.Group(); g.add(mesh(rbox(20, 5, 24, 2.2), M.foam, -11.8, 11.6, -52), mesh(rbox(13, 9, 14, 2), M.foam, 12, 9.6, -34)); return g;
}
function skinPads(M) {                                                               // foam between the arms and the body, and against the bore
  const g = new THREE.Group();
  for (const s of [-1, 1]) { const m = mesh(rbox(1.8, 8.5, 26, 0.8), M.foam, s * 18.3, 8.4, 31); m.rotation.y = s * -0.03; g.add(m); }
  return g;
}

/* ---------------------------------------------------------------- the room */
const sign = (draw, w, h, pw = 512) => decal(canvasTex(pw, Math.round(pw * h / w), draw), w, h, { transparent: false });
function room(M) {
  const g = new THREE.Group(), X0 = -330, X1 = 340, Z0 = -330, Z1 = 500, H = 190, wallH = H - FLOOR, xm = (X0 + X1) / 2, zm = (Z0 + Z1) / 2;
  // the floor, with the 0.5 mT line on it
  const ft = canvasTex(1024, 1268, (c, w, h) => {
    c.fillStyle = '#93a1ac'; c.fillRect(0, 0, w, h);
    for (let i = 0; i < 5200; i++) { c.fillStyle = `rgba(${Math.random() < 0.5 ? '255,255,255' : '40,55,70'},${0.03 + 0.05 * Math.random()})`; c.fillRect(Math.random() * w, Math.random() * h, 2, 2); }
    const sx = w / (X1 - X0), sz = h / (Z1 - Z0), px = (x) => (x - X0) * sx, pz = (z) => (z - Z0) * sz;
    c.strokeStyle = '#c8322f'; c.lineWidth = 7; c.setLineDash([34, 16]); c.beginPath(); c.ellipse(px(0), pz(0), 260 * sx, 460 * sz, 0, 0, 2 * Math.PI); c.stroke(); c.setLineDash([]);
    c.fillStyle = '#c8322f'; c.font = `700 30px ${FONT}`; c.fillText('0.5 mT  ·  5 GAUSS', px(-232), pz(392));
  });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(X1 - X0, Z1 - Z0).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: ft, roughness: 0.55, metalness: 0.02 }));
  floor.position.set(xm, FLOOR, zm); floor.receiveShadow = true; g.add(floor);
  // walls seen only from inside, so that the room can be looked into from anywhere
  const wall = (w, x, z, ry) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, wallH), M.wall); m.position.set(x, (H + FLOOR) / 2, z); m.rotation.y = ry; m.receiveShadow = true; g.add(m); };
  wall(X1 - X0, xm, Z0, 0); wall(Z1 - Z0, X1, zm, -Math.PI / 2);
  const ceil = new THREE.Mesh(new THREE.PlaneGeometry(X1 - X0, Z1 - Z0).rotateX(Math.PI / 2), M.std(0xe8edf0, 0.95)); ceil.position.set(xm, H, zm); g.add(ceil);
  // a sky in the ceiling over the table
  const sky = new THREE.Mesh(new THREE.PlaneGeometry(180, 180).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ map: canvasTex(512, 512, (c, w, h) => {
    const q = c.createLinearGradient(0, 0, 0, h); q.addColorStop(0, '#4f9fd8'); q.addColorStop(1, '#a9d8f2'); c.fillStyle = q; c.fillRect(0, 0, w, h);
    for (let k = 0; k < 9; k++) {
      const x = Math.random() * w, y = Math.random() * h;
      for (let i = 0; i < 26; i++) {
        const r = 14 + Math.random() * 34, a = x + (Math.random() - 0.5) * 150, b = y + (Math.random() - 0.5) * 46, z = c.createRadialGradient(a, b, 0, a, b, r);
        z.addColorStop(0, 'rgba(255,255,255,.5)'); z.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = z; c.fillRect(a - r, b - r, 2 * r, 2 * r);
      }
    }
    c.strokeStyle = '#dfe8ee'; c.lineWidth = 8;
    for (const k of [0, 1 / 3, 2 / 3, 1]) { c.beginPath(); c.moveTo(k * w, 0); c.lineTo(k * w, h); c.moveTo(0, k * h); c.lineTo(w, k * h); c.stroke(); }
  }) }));
  sky.position.set(0, H - 0.6, 215); g.add(sky);
  for (const [x, z] of [[-190, -120], [200, -120], [-190, 140], [200, 140], [200, 380], [-190, 380]]) {
    const l = new THREE.Mesh(new THREE.PlaneGeometry(60, 60).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xf7fbff })); l.position.set(x, H - 0.5, z); g.add(l);
  }
  // the left wall: the control room's window and the door
  const L = X0, WZ0 = 60, WZ1 = 290, WY0 = -10, WY1 = 95, DZ0 = 345, DZ1 = 465, DTOP = 112, wz = (WZ0 + WZ1) / 2, wy = (WY0 + WY1) / 2, dz = (DZ0 + DZ1) / 2, dy = (DTOP + FLOOR) / 2;
  const rect = (z0, z1, y0, y1) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(z1 - z0, y1 - y0), M.wall); m.position.set(L, (y0 + y1) / 2, (z0 + z1) / 2); m.rotation.y = Math.PI / 2; m.receiveShadow = true; g.add(m); };
  rect(Z0, WZ0, FLOOR, H); rect(WZ0, WZ1, FLOOR, WY0); rect(WZ0, WZ1, WY1, H); rect(WZ1, DZ0, FLOOR, H); rect(DZ0, DZ1, DTOP, H); rect(DZ1, Z1, FLOOR, H);
  const fr = M.std(0x6b7782, 0.45, 0.4);
  for (const y of [WY0, WY1]) g.add(mesh(new THREE.BoxGeometry(7, 5, WZ1 - WZ0 + 10), fr, L, y, wz));
  for (const z of [WZ0, WZ1]) g.add(mesh(new THREE.BoxGeometry(7, WY1 - WY0 + 5, 5), fr, L, wy, z));
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(WZ1 - WZ0, WY1 - WY0), new THREE.MeshBasicMaterial({ color: 0x274252, transparent: true, opacity: 0.34, side: THREE.DoubleSide, depthWrite: false }));
  glass.position.set(L, wy, wz); glass.rotation.y = Math.PI / 2; g.add(glass);
  // the door: heavy, copper fingers down its edge, hinged at its far side
  for (const z of [DZ0, DZ1]) g.add(mesh(new THREE.BoxGeometry(9, DTOP - FLOOR + 6, 6), fr, L, dy, z));
  g.add(mesh(new THREE.BoxGeometry(9, 6, DZ1 - DZ0 + 6), fr, L, DTOP, dz));
  const door = new THREE.Group(), dw = DZ1 - DZ0 - 6; door.position.set(L + 1, 0, DZ1 - 3);
  door.add(mesh(rbox(6, DTOP - FLOOR - 6, dw, 1), M.std(0xc3a57c, 0.6), 0, dy, -dw / 2));
  door.add(mesh(new THREE.BoxGeometry(2, DTOP - FLOOR - 4, 1.4), M.std(0xb87343, 0.35, 0.8), 0, dy, -dw), mesh(rbox(5, 3, 14, 1), M.steel, 5, -4, -dw + 14)); g.add(door);
  const warn = sign((c, w, h) => {
    const T = (s, px, y, f) => { c.fillStyle = f; c.font = `800 ${px}px ${FONT}`; c.fillText(s, w / 2, h * y); };
    c.fillStyle = '#f5c518'; c.fillRect(0, 0, w, h); c.fillStyle = '#16191c'; c.fillRect(0, 0, w, h * 0.26); c.textAlign = 'center'; c.textBaseline = 'middle';
    T('DANGER', 74, 0.135, '#f5c518'); T('STRONG MAGNETIC FIELD', 50, 0.40, '#16191c'); T('ALWAYS ON', 64, 0.58, '#16191c'); T('ZONE IV · screened persons only', 38, 0.80, '#16191c');
  }, 44, 40);
  warn.position.set(3.2, 30, -dw / 2); warn.rotation.y = Math.PI / 2; door.add(warn);
  // beyond that wall, zone III: the control room behind the glass, the passage behind the door
  const D3 = 190, W2 = 317, back = (w, d, x, y, z, rx, ry, m) => { const p = new THREE.Mesh(new THREE.PlaneGeometry(w, d), m); p.rotation.set(rx, ry, 0); p.position.set(x, y, z); g.add(p); }, floor3 = M.std(0x7d8b96, 0.7), wall3 = M.std(0xc3ccd3, 0.95);
  for (const [z0, z1] of [[20, W2], [W2, Z1]]) {
    const w = z1 - z0, z = (z0 + z1) / 2, x = L - D3 / 2; back(D3, w, x, FLOOR, z, -Math.PI / 2, 0, floor3); back(D3, w, x, H, z, Math.PI / 2, 0, wall3); back(w, wallH, L - D3, (H + FLOOR) / 2, z, 0, Math.PI / 2, wall3); back(D3, wallH, x, (H + FLOOR) / 2, z0, 0, 0, wall3); back(D3, wallH, x, (H + FLOOR) / 2, z1, 0, Math.PI, wall3);
  }
  const z3 = sign((c, w, h) => { c.fillStyle = '#d98a12'; c.fillRect(0, 0, w, h); c.fillStyle = '#fff'; c.font = `800 150px ${FONT}`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('ZONE III', w / 2, h / 2 + 6); }, 60, 22);
  z3.position.set(L - D3 + 0.6, 66, dz); z3.rotation.y = Math.PI / 2; g.add(z3); g.add(mesh(rbox(4, 5, 150, 1.5), M.wall2, L - D3 + 5, FLOOR + 92, dz));
  g.add(mesh(rbox(62, 4, 200, 1), M.wall2, L - 40, FLOOR + 74, wz)); for (const s of [-52, 0, 52]) { const mon = mesh(rbox(3, 30, 46, 1), M.dark, L - 52, FLOOR + 96, wz + s); g.add(mon); }
  // the ferromagnetic detector: two pillars inside the door frame, a lamp in each
  const lamps = [];
  for (const z of [DZ0 - 9, DZ1 + 9]) {
    const lm = new THREE.MeshBasicMaterial({ color: 0x3ddc97 }), l = new THREE.Mesh(new THREE.BoxGeometry(1, 120, 3), lm);
    g.add(mesh(rbox(7, 178, 9, 2.5), M.shell, L + 9, FLOOR + 89, z)); l.position.set(L + 13, FLOOR + 96, z); g.add(l); lamps.push(lm);
  }
  // the quench button by the door, the oxygen monitor above it
  g.add(mesh(rbox(3, 15, 12, 1), M.std(0xf2c230, 0.5), L + 2, 22, DZ0 - 34), mesh(new THREE.CylinderGeometry(3.4, 3.4, 2.4, 28).rotateZ(Math.PI / 2), M.std(0xc42a26, 0.4), L + 4.6, 22, DZ0 - 34));
  g.add(mesh(rbox(3, 10, 18, 1), M.dark, L + 2, 58, DZ0 - 34));
  const o2 = sign((c, w, h) => { c.fillStyle = '#07120d'; c.fillRect(0, 0, w, h); c.fillStyle = '#5df0a4'; c.font = '700 130px "Share Tech Mono", monospace'; c.textBaseline = 'middle'; c.fillText('20.9% O₂', 14, h / 2); }, 15, 6.5, 700);
  o2.position.set(L + 3.7, 58, DZ0 - 34); o2.rotation.y = Math.PI / 2; g.add(o2);
  // the coil cabinet along the right wall
  const cab = new THREE.Group(); cab.add(mesh(rbox(48, 150, 190, 2), M.wall2, 0, FLOOR + 75, 0));
  const inside = M.std(0x5b6a76, 0.9); for (const y of [36, 78, 120]) cab.add(mesh(new THREE.BoxGeometry(44, 34, 182), inside, -4, FLOOR + y - 12, 0));
  for (const [y, z, w, d, m] of [[34, -60, 26, 40, M.foam], [34, -10, 24, 30, M.coil], [34, 46, 26, 56, M.pad], [76, -56, 24, 44, M.coil], [76, 4, 26, 34, M.foam], [76, 56, 24, 40, M.coil], [118, -50, 26, 52, M.sheet], [118, 14, 26, 52, M.sheet], [118, 66, 22, 24, M.coil]])
    cab.add(mesh(rbox(w, 15, d, 4), m, w / 2 - 27.8, FLOOR + y - 21, z));       // (each out past its shelf's face, at -26)
  cab.position.set(X1 - 26, 0, 40); g.add(cab);
  // the injector on its stand, for exams with contrast: gadolinium in one barrel, saline in the other
  const inj = new THREE.Group(), hd = new THREE.Group();
  inj.add(mesh(new THREE.CylinderGeometry(22, 24, 4, 36), M.shell2, 0, FLOOR + 4, 0), mesh(new THREE.CylinderGeometry(2.2, 2.2, 104, 20), M.steel, 0, FLOOR + 56, 0)); hd.add(mesh(rbox(26, 16, 22, 4), M.shell));
  for (const s of [-1, 1]) {
    hd.add(mesh(new THREE.CylinderGeometry(2.6, 2.6, 17, 20).rotateX(Math.PI / 2), M.std(s < 0 ? 0x74b9c6 : 0xe6eef2, 0.2, 0, { transparent: true, opacity: 0.75 }), s * 6, 1, 18));
    hd.add(mesh(new THREE.CylinderGeometry(0.7, 0.7, 5, 12).rotateX(Math.PI / 2), M.shell, s * 6, 1, 28));
  }
  hd.position.set(0, FLOOR + 114, 0); hd.rotation.x = 0.35; inj.add(hd); inj.position.set(96, 0, 152); inj.rotation.y = -0.9; g.add(inj);
  const zs = sign((c, w, h) => { c.fillStyle = '#b3261e'; c.fillRect(0, 0, w, h); c.fillStyle = '#fff'; c.font = `800 150px ${FONT}`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('ZONE IV', w / 2, h / 2 + 6); }, 60, 22);
  zs.position.set(-215, 120, Z0 + 0.6); g.add(zs);
  return { group: g, door, lamps, injector: inj };
}

/* ---------------------------------------------------------------- put together */
export async function buildMRRoom(renderer) {
  const M = mats(renderer), group = new THREE.Group(), mag = magnet(M), tab = table(M), rm = room(M);
  group.add(mag.group, tab.group, rm.group);
  // light: soft from the ceiling, one from over the table that casts
  const hemi = new THREE.HemisphereLight(0xf4f9ff, 0x7b8793, 0.85), sun = new THREE.DirectionalLight(0xffffff, 1.15);
  sun.position.set(120, 260, 330); sun.target.position.set(0, -20, 90); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -260, right: 260, top: 260, bottom: -260, near: 20, far: 800 }); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 1.2; sun.shadow.radius = 5;
  const boreLight = new THREE.PointLight(0xdff6ff, 900, 150, 1.6); boreLight.position.set(0, 20, 20);
  group.add(hemi, sun, sun.target, boreLight);
  const P = await loadPatient(M);
  // the patient and everything on them: a frame in the body's own axes (cm), turned to lie on the table
  const rider = new THREE.Group(), on = {}; tab.cradle.add(rider); rider.add(P.group);
  const put = (k, o) => { on[k] = o; o.visible = false; rider.add(o); };
  put('head', headCoil(M)); put('knee', kneeCoil(M)); put('body', bodyCoil(M, P, 500)); put('spine', spineCoil(M)); put('phones', phones(M)); put('plugs', plugs(M));
  put('ball', squeeze(M)); put('wedge', wedge(M)); put('kneepads', kneePads(M)); put('pads', skinPads(M));
  put('belt', mesh(drape(P, 371, 419, { half: 215, thick: 1.1, lift: 0.4, nx: 40, nz: 4, ripple: 0 }), M.std(0x3f7f8c, 0.9, 0, { side: THREE.DoubleSide })));
  put('sheetFull', mesh(drape(P, -700, 560, { half: 325, nz: 110 }), M.sheet)); put('sheetUp', mesh(drape(P, -60, 600, { half: 320, nz: 70 }), M.sheet)); put('sheetLow', mesh(drape(P, -700, 270, { half: 320, nz: 90 }), M.sheet));
  // the laser: a line across the patient and one along, drawn where the light falls
  const NX = 90, NZ = 60, laser = new THREE.Group(); group.add(laser);
  const mk = (n, extra) => {
    const q = new THREE.BufferGeometry(); q.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(n * 3), 3));
    const l = new THREE.Line(q, new THREE.LineBasicMaterial({ color: 0xff3b30, ...extra })); l.frustumCulled = false; laser.add(l); return l;
  };
  const across = [mk(NX), mk(NX, { transparent: true, opacity: 0.35 })], along = [mk(NZ), mk(NZ, { transparent: true, opacity: 0.35 })];
  let dir = null;

  // where a height of the body (mm) lies along the cradle, cm from its middle; and the other way
  const zOf = (bodyZ, d = dir) => (d === 'HFS' ? 1029 - bodyZ : bodyZ + 771) / 10 - 108;
  const bodyZ = (z, d = dir) => d === 'HFS' ? 1029 - (z + 108) * 10 : (z + 108) * 10 - 771;
  function lie(d) {
    // body axes on the table: up = -y; head first turns about x, feet first about z
    dir = d; rider.rotation.set(d === 'HFS' ? Math.PI : 0, 0, d === 'HFS' ? 0 : Math.PI); rider.position.set(0, P.j.rest / 10, zOf(0, d));
  }
  lie('HFS');
  // what stands at (x, z) of the body, over the table, with what is on it
  function height(s, x, z) {
    let y = s.patient ? P.at(x, z) : 0; const o = s.on || {}, hump = (x0, r, base) => Math.abs(x - x0) < r ? base + Math.sqrt(r * r - (x - x0) ** 2) / 10 : 0;
    if (o.body && Math.abs(z - 500) < 190 && Math.abs(x) < 225) y += 3.4;
    if (o.head && Math.abs(z - 915) < 135) y = Math.max(y, hump(0, 155, 11.5));
    if (o.knee && Math.abs(z + 206) < 110) y = Math.max(y, hump(-118, 124, 9.1));
    if (o.sheetFull && z < 560 || o.sheetLow && z < 270 || o.sheetUp && z > -60 && z < 600) y += 1.3;
    return y;
  }
  /* s: { patient, dir, on: {name: bool}, y (table height), z (the cradle's middle), laser, door (0 shut..1 open),
          detector: 'ok' | 'alarm' | 'off', injector, glow } */
  function sync(s) {
    if (s.dir !== dir) lie(s.dir);
    P.group.visible = !!s.patient;
    for (const k in on) on[k].visible = !!(s.on && s.on[k]);
    tab.lift.position.y = s.y; tab.cradle.position.z = s.z;
    const base = FLOOR + 27, h = Math.max(12, s.y - 18 - base); tab.column.scale.y = h / 30; tab.column.position.y = base + h / 2;
    rm.door.rotation.y = -1.75 * s.door;
    for (const l of rm.lamps) l.color.setHex(s.detector === 'alarm' ? 0xff4038 : s.detector === 'off' ? 0x33414c : 0x3ddc97);
    rm.injector.visible = !!s.injector; mag.glow.color.setHex(s.glow || 0x7fe6f2); laser.visible = !!s.laser;
    if (!s.laser) return;
    const k = dir === 'HFS' ? 1 : -1, bz = bodyZ(MAG.LASER - s.z);
    across.forEach((l, n) => { const p = l.geometry.attributes.position; for (let i = 0; i < NX; i++) { const x = -27 + 54 * i / (NX - 1); p.setXYZ(i, x, s.y + height(s, k * x * 10, bz) + 0.35 + 0.25 * n, MAG.LASER); } p.needsUpdate = true; });
    along.forEach((l, n) => { const p = l.geometry.attributes.position; for (let i = 0; i < NZ; i++) { const z = -14 + 28 * i / (NZ - 1); p.setXYZ(i, 0, s.y + height(s, 0, bz - k * z * 10) + 0.35 + 0.25 * n, MAG.LASER + z); } p.needsUpdate = true; });
  }
  /* The screens on the front of the magnet. d: { field, name, right, line1, line2, warn, table, key, t, hold } */
  function screens(d) {
    {
      const { g, w, h } = mag.field.userData; g.clearRect(0, 0, w, h); g.fillStyle = '#5d6f7f'; g.font = `700 104px ${FONT}`; g.textBaseline = 'middle'; g.textAlign = 'right'; g.fillText(d.field + ' T', w - 6, h / 2); mag.field.needsUpdate = true;
    }
    {
      const { g, w, h } = mag.screen.userData, T = d.t || 0, text = (s, x, y, px, col, al = 'left') => { g.textAlign = al; g.fillStyle = col; g.font = `600 ${px}px ${FONT}`; g.fillText(s, x, y); };
      g.fillStyle = '#0b1218'; g.fillRect(0, 0, w, h); g.fillStyle = '#12303a'; g.fillRect(0, 0, w, 84); g.textBaseline = 'middle';
      text(d.name || 'NO PATIENT', 26, 44, 50, '#35c6d6'); text(d.right || '', w - 26, 44, 50, '#9fb3c0', 'right'); text(d.line1 || '', 26, 150, 66, '#e6f2f6'); text(d.line2 || '', 26, 224, 48, d.warn ? '#ffb347' : '#8fd8a8');
      if (d.name) {
        const bump = (u, c, s) => Math.exp(-(((u - c) / s) ** 2));
        g.lineWidth = 5; g.strokeStyle = '#ff6a5a'; g.beginPath(); for (let x = 0; x <= w - 52; x += 4) { const u = (x / 210 + T * 1.15) % 1; g.lineTo(26 + x, 330 - 46 * (bump(u, 0.2, 0.05) + 0.45 * bump(u, 0.42, 0.08))); } g.stroke();
        g.strokeStyle = '#59c7ff'; g.beginPath(); for (let x = 0; x <= w - 52; x += 6) g.lineTo(26 + x, 412 - 24 * Math.sin((x / 420 + T * 0.24) * 2 * Math.PI) * (d.hold ? 0.06 : 1)); g.stroke();
      }
      mag.screen.needsUpdate = true;
    }
    for (const t of mag.panels) {
      const { g, w, h } = t.userData; g.fillStyle = '#0e151b'; g.fillRect(0, 0, w, h); g.textAlign = 'center'; g.textBaseline = 'middle';
      const key = (x, y, bw, bh, s, col, lit) => { rr(g, x, y, bw, bh, 18); g.fillStyle = lit ? col : '#1c2831'; g.fill(); g.strokeStyle = col; g.lineWidth = 4; g.stroke(); g.fillStyle = lit ? '#071015' : col; g.font = `700 44px ${FONT}`; g.fillText(s, x + bw / 2, y + bh / 2 + 2); };
      g.fillStyle = '#05090c'; rr(g, 26, 24, w - 52, 104, 12); g.fill(); g.fillStyle = '#ffb347'; g.font = '400 66px "Share Tech Mono", monospace'; g.fillText(d.table || '----', w / 2, 78);
      key(26, 152, 136, 96, '▲ UP', '#8fd0e6', d.key === 'up'); key(178, 152, 136, 96, '▼ DN', '#8fd0e6', d.key === 'down'); key(26, 268, 136, 96, 'IN', '#8fd0e6', d.key === 'in'); key(178, 268, 136, 96, 'OUT', '#8fd0e6', d.key === 'out');
      key(26, 384, 136, 84, '⌖ SET', '#ff6a5a', d.key === 'set'); key(178, 384, 136, 84, 'ISO', '#3ddc97', d.key === 'iso');
      g.beginPath(); g.arc(w / 2, 534, 46, 0, 7); g.fillStyle = '#c42a26'; g.fill(); g.fillStyle = '#fff'; g.font = `700 34px ${FONT}`; g.fillText('STOP', w / 2, 536); t.needsUpdate = true;
    }
  }
  return { group, sync, screens, patient: P, zOf, bodyZ, places: P.j.places };
}
