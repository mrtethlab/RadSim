/* ============================================================================
   CT RIG: the General Electrons Optimo CT660 and the Cannon Aqualion Precision (gantry covers, couch)
   ============================================================================
   Geometry only. ct.js owns the groups, the live screens' drawing and every motion
   (rebuildCTModel / buildCTRig call in here for the vendor in use); the first-generation
   builders are kept, unwired, in ctRigLegacy.js. Units cm (world units). The bore centre is
   (0, ISO_Y), the patient's long axis z (head toward -z, the couch at +z), the floor FLOOR_Y.

   The housing is hollow where it matters. The bore's throat is opaque at both ends and a
   translucent inner cover in the middle (the window); behind the window a dark annular
   cavity holds the rotor: the tube and its collimator, the detector arc and its electronics,
   the generators. The rotor turns about z inside that cavity, so it is only ever seen through
   the window, never in the bore beside the patient. Along z:
     FACE (15)  face moulding, throat  Z_WIN_F (3)  window + rotor  Z_WIN_B (-17)  rear throat  back
   The simulation's scan plane (the lasers', z 0) falls inside the window.

   Proportions from the vendors' photographs and datasheets (the 70 cm bore of both):
     General Electrons Optimo CT660   a white face, its sides bowed and its top one long arc
                       (2.2 m wide, 1.9 m tall), a wide shallow funnel down to the bore; a blue
                       body behind it, a navy plinth standing up round its corners; the LCD in a
                       blue shield at the crown, a keypad with an open ring of keys either side;
                       the couch a long white body on a leaning column in a navy foot, a chrome
                       handle over its end.
     Cannon Aqualion   a round tilting drum (1.9 m) with a blue-grey band round its rim, rolling
     Precision         smoothly into a white ring at the bore, between two tall stands; the key
                       panels, their small LCDs and the lower cover marked by seams, the LCD
                       shield at the crown; the couch on a long bellows skirt.
   The brand names are drawn as canvas text; no artwork is copied. */
// three.js is handed in (useThree, from ct.js's initCT and buildCTRig), not imported: ct.js is
// loaded by the unit tests, which run without the browser's packages installed
let THREE = null, RoundedBoxGeometry = null;
export function useThree(T, RBG) { if (T) THREE = T; if (RBG) RoundedBoxGeometry = RBG; }

export const Z_WIN_F = 3, Z_WIN_B = -17;                       // the bore window's front and back (z)
const ROTOR_Z = (Z_WIN_F + Z_WIN_B) / 2;                       // the rotor's plane, mid-window
const ROTOR_D = Z_WIN_F - Z_WIN_B - 3;                         // the rotor's depth, clear of the cavity walls
const D2R = Math.PI / 180;

const mat = (color, rough = 0.5, metal = 0.05, extra = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, ...extra });
// cover plastics carry a little self-light (as the x-ray room's do) so white reads white under
// the bay's cool key light
const plastic = (color, rough = 0.42, glow = 0x575654) => mat(color, rough, 0.03, { emissive: glow });
const rbox = (w, h, d, r, seg = 3) => new RoundedBoxGeometry(w, h, d, seg, Math.max(0.01, Math.min(r, w / 2, h / 2, d / 2) - 1e-3));
const mesh = (geo, m, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); return o; };
const alongZ = (geo) => geo.rotateX(Math.PI / 2);              // a y-axis primitive (cylinder) laid along z
// A key cap: a squashed half sphere facing +z.
function dome(r, seg = 14) {
  const g = new THREE.SphereGeometry(r, seg, Math.max(4, seg >> 1), 0, Math.PI * 2, 0, Math.PI / 2);
  g.rotateX(Math.PI / 2); g.scale(1, 1, 0.5); return g;
}
function canvasTex(w, h, draw) {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  draw(cv.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(cv); t.anisotropy = 8; t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
// Printed artwork (wordmarks, labels, icons): a lit transparent plane laid on a surface.
function decal(tex, w, h) {
  const m = new THREE.MeshStandardMaterial({ map: tex, transparent: true, depthWrite: false, roughness: 0.5,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h), m);
}
// A live screen: the canvas texture ct.js redraws, lit from within.
function screen(tex, w, h) {
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h),
    new THREE.MeshStandardMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.85, roughness: 0.22 }));
}
// A surface of revolution about the bore axis, from (r, z) points (z in world units).
function lathe(pts, m, segs, isoY) {
  const g = new THREE.LatheGeometry(pts.map(([r, z]) => new THREE.Vector2(r, -z)), segs);
  const o = new THREE.Mesh(g, m); o.rotation.x = -Math.PI / 2; o.position.y = isoY; return o;
}
// Points on a circular arc in the (r, z) profile plane: centre (cr, cz), radius rad, a0 → a1 degrees.
function arc(cr, cz, rad, a0, a1, n = 6) {
  const p = [];
  for (let i = 0; i <= n; i++) { const a = (a0 + (a1 - a0) * i / n) * D2R; p.push([cr + rad * Math.cos(a), cz + rad * Math.sin(a)]); }
  return p;
}
// An extruded slab between two z planes (front zF, back zB), its edges rounded by a bevel.
// a surface that is only ever seen from its inside, turned to face there (its shadows are worked out on that side)
function inward(o) {
  const g = o.geometry, n = g.attributes.normal; g.index.array.reverse();
  for (let i = 0; i < n.count; i++) n.setXYZ(i, -n.getX(i), -n.getY(i), -n.getZ(i));
  return o;
}
function slab(shape, zF, zB, bev, m, curveSegments = 36) {
  const g = new THREE.ExtrudeGeometry(shape, { depth: Math.max(0.01, zF - zB - 2 * bev), bevelEnabled: true,
    bevelThickness: bev, bevelSize: bev, bevelSegments: 4, curveSegments });
  const o = new THREE.Mesh(g, m); o.position.z = zB + bev; return o;
}
const circleHole = (shape, cy, r) => { const h = new THREE.Path(); h.absarc(0, cy, r, 0, Math.PI * 2, true); shape.holes.push(h); return shape; };
// A rounded box whose top is narrowed (a tapered column): the vertices scaled with height.
function taperBox(w, h, d, r, kTop) {
  const g = rbox(w, h, d, r); const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const k = 1 + (kTop - 1) * (p.getY(i) / h + 0.5); p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k); }
  g.computeVertexNormals(); return g;
}

// ---- printed artwork ----
const texOptimo = () => canvasTex(512, 128, (g, W, H) => {
  g.fillStyle = '#6c7a8a'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = '300 88px "Helvetica Neue", Helvetica, Arial, sans-serif'; g.fillText('Optimo', W / 2, H / 2 + 4);
});
// the roundel: a ring round an atom, its nucleus and three electron orbits
const texElectronsRoundel = (col = '#7e93ad') => canvasTex(256, 256, (g, W) => {
  g.strokeStyle = col; g.fillStyle = col; g.lineWidth = 12;
  g.beginPath(); g.arc(W / 2, W / 2, 112, 0, Math.PI * 2); g.stroke();
  g.lineWidth = 7;
  for (let k = 0; k < 3; k++) { g.beginPath(); g.ellipse(W / 2, W / 2, 76, 27, k * Math.PI / 3, 0, Math.PI * 2); g.stroke(); }
  g.beginPath(); g.arc(W / 2, W / 2, 13, 0, Math.PI * 2); g.fill();
});
const texWarn = () => canvasTex(256, 96, (g, W, H) => {
  g.fillStyle = '#f4d23c'; g.fillRect(0, 0, 118, H); g.fillStyle = '#f2f2ee'; g.fillRect(124, 0, W - 124, H);
  g.fillStyle = '#1d1d1d'; g.beginPath(); g.moveTo(59, 14); g.lineTo(100, 82); g.lineTo(18, 82); g.closePath(); g.fill();
  g.fillStyle = '#f4d23c'; g.font = 'bold 50px Arial'; g.textAlign = 'center'; g.fillText('!', 59, 76);
  g.fillStyle = '#5a5f63'; for (let i = 0; i < 5; i++) g.fillRect(134, 14 + i * 15, 104 - (i % 2) * 22, 6);
});
const texPatientIcon = () => canvasTex(96, 64, (g, W, H) => {
  g.strokeStyle = '#c8737e'; g.fillStyle = '#c8737e'; g.lineWidth = 5;
  g.beginPath(); g.arc(W / 2, 24, 9, 0, Math.PI * 2); g.fill();
  g.beginPath(); g.moveTo(W / 2 - 18, H - 10); g.quadraticCurveTo(W / 2, 30, W / 2 + 18, H - 10); g.stroke();
});
const texAqualion = () => canvasTex(512, 200, (g, W) => {
  g.fillStyle = '#2f4f8e'; g.textBaseline = 'alphabetic';
  g.font = 'italic 48px Georgia, "Times New Roman", serif'; g.textAlign = 'right'; g.fillText('Precision', W - 40, 66);
  g.font = 'italic bold 104px Georgia, "Times New Roman", serif'; g.textAlign = 'center'; g.fillText('Aqualion', W / 2, 160);
});
const texCannonWord = () => canvasTex(256, 64, (g, W, H) => {
  g.fillStyle = '#8b9095'; g.font = 'bold 44px Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('Cannon', W / 2, H / 2 + 2);
});
// The detector arc's face: dark modules with light seams (repeated round the arc).
const texModules = () => {
  const t = canvasTex(64, 64, (g, W, H) => {
    g.fillStyle = '#2a3036'; g.fillRect(0, 0, W, H);
    g.fillStyle = '#4b555f'; g.fillRect(0, 0, 3, H); g.fillRect(0, 30, W, 2);
    g.fillStyle = '#39424b'; for (let x = 8; x < W; x += 8) g.fillRect(x, 0, 1, H);
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(18, 1); return t;
};

// ---- the bore, its window and the cavity behind it (both vendors) ----
function buildBore(shell, E, o) {
  const { ISO_Y, BORE_R } = E;
  const cyl = (z0, z1, m) => mesh(alongZ(new THREE.CylinderGeometry(BORE_R, BORE_R, z0 - z1, 96, 1, true)), m, 0, ISO_Y, (z0 + z1) / 2);
  const liner = o.liner.clone(); liner.side = THREE.DoubleSide;
  if (o.zThroat > Z_WIN_F + 0.01) shell.add(inward(cyl(o.zThroat, Z_WIN_F, liner)));
  if (o.zBack < Z_WIN_B - 0.01) shell.add(inward(cyl(Z_WIN_B, o.zBack, liner)));
  // the window: a translucent inner cover, seen from the bore (its inside face)
  const win = cyl(Z_WIN_F, Z_WIN_B, new THREE.MeshStandardMaterial({ color: o.window, transparent: true, opacity: 0.4,
    roughness: 0.25, metalness: 0, side: THREE.BackSide, depthWrite: false, emissive: 0x1a1d20 }));
  win.renderOrder = 2; win.castShadow = false; shell.add(win);
  const seam = mat(o.seam, 0.45, 0.1);
  for (const z of [Z_WIN_F, Z_WIN_B]) shell.add(mesh(new THREE.TorusGeometry(BORE_R + 0.05, 0.32, 6, 96), seam, 0, ISO_Y, z));
  // the cavity the rotor turns in: dark walls, open only toward the window
  shell.add(inward(lathe([[BORE_R + 0.1, Z_WIN_F - 0.05], [o.rCav, Z_WIN_F - 0.05], [o.rCav, Z_WIN_B + 0.05], [BORE_R + 0.1, Z_WIN_B + 0.05]],
    mat(0x262c32, 0.85, 0.15, { side: THREE.DoubleSide }), 64, ISO_Y)));
}

// ---- the rotor (spins about z in the cavity): tube + collimator at the top (angle 0), the
// detector arc opposite, generators and cooling between, all on one disc ----
function buildRotor(E, rCav) {
  const { ISO_Y, BORE_R } = E, D = ROTOR_D;
  const spin = new THREE.Group(); spin.position.set(0, ISO_Y, ROTOR_Z);
  // (a little self-light: the cavity is shut from the room, and the parts must still read
  // through the window as they pass)
  const M = { alu: mat(0xa9b1b9, 0.4, 0.5, { side: THREE.DoubleSide, emissive: 0x23272b }), dark: mat(0x48505a, 0.5, 0.3, { emissive: 0x15181b }),
    tube: mat(0xe2e6e9, 0.3, 0.4, { emissive: 0x3a3d40 }), tank: mat(0x7a8693, 0.45, 0.3, { emissive: 0x1f2328 }),
    pcb: mat(0x3a7556, 0.55, 0.15, { emissive: 0x10261a }), band: mat(0x59626c, 0.5, 0.4, { emissive: 0x15181b }) };
  // the disc, at the back of the cavity
  spin.add(mesh(new THREE.RingGeometry(BORE_R + 1.5, rCav - 1.2, 72, 1), M.alu, 0, 0, -D / 2));
  // placement round the disc: angle phi from the BOTTOM (detector side), the part's local +y
  // pointing at the axis
  const at = (o, r, phi) => { o.position.set(r * Math.sin(phi), -r * Math.cos(phi), 0); o.rotation.z = phi; spin.add(o); return o; };
  // the tube: a housing along z, the collimator and the beam port toward the axis
  const tube = new THREE.Group();
  tube.add(mesh(alongZ(new THREE.CylinderGeometry(5.6, 5.6, D - 1.5, 24)), M.tube));
  for (const z of [-(D / 2 - 1.4), D / 2 - 1.4]) tube.add(mesh(alongZ(new THREE.CylinderGeometry(6.05, 6.05, 1.3, 24)), M.band, 0, 0, z));
  tube.add(mesh(rbox(10, 3.4, 8.4, 0.5), M.dark, 0, 7.2, 0));
  const beam = mesh(new THREE.PlaneGeometry(1.4, 6.4).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffc766 }), 0, 8.95, 0);
  beam.visible = false; tube.add(beam);
  at(tube, BORE_R + 12.6, Math.PI);
  // the detector arc (its face toward the tube), modules and data electronics behind it
  const rD = BORE_R + 4.6;
  spin.add(mesh(alongZ(new THREE.CylinderGeometry(rD, rD, D - 2, 28, 1, true, -0.62, 1.24)),
    new THREE.MeshStandardMaterial({ map: texModules(), roughness: 0.6, metalness: 0.2, side: THREE.DoubleSide })));
  spin.add(mesh(alongZ(new THREE.CylinderGeometry(rD + 2.6, rD + 2.6, D - 2, 28, 1, true, -0.66, 1.32)), mat(0x56606a, 0.5, 0.35, { side: THREE.DoubleSide, emissive: 0x15181b })));
  for (let i = 0; i < 7; i++) at(new THREE.Mesh(rbox(5.6, 2.6, D - 3.5, 0.4), M.pcb), rD + 5.4, (i - 3) * 0.17);
  // the high-voltage generators either side, the cooling unit and a counterweight above them
  for (const s of [-1, 1]) {
    at(new THREE.Mesh(rbox(13, 8, D - 3, 1), M.tank), BORE_R + 11, s * 1.72);
    at(new THREE.Mesh(rbox(8, 6, D - 4, 0.8), M.dark), BORE_R + 10, s * 2.42);
  }
  return { spin, beam };
}

// ---- skins: closed outlines ([x, y] going round) stood at a run of z and joined, their ends capped ----
function skin(rings, m) {
  const N = rings[0].length, pos = [], ix = [];
  for (const r of rings) for (const p of r) pos.push(p[0], p[1], p[2]);
  for (let k = 0; k + 1 < rings.length; k++) for (let i = 0; i < N; i++) {
    const a = k * N + i, b = k * N + (i + 1) % N; ix.push(a, b, a + N, b, b + N, a + N);
  }
  for (const [k, s] of [[0, -1], [rings.length - 1, 1]]) {                    // (caps on their own vertices: a crisp edge)
    const o = pos.length / 3, c = [0, 0, 0]; for (const p of rings[k]) { pos.push(...p); for (let j = 0; j < 3; j++) c[j] += p[j] / N; }
    pos.push(...c); for (let i = 0; i < N; i++) { const a = o + i, b = o + (i + 1) % N; ix.push(...(s > 0 ? [a, b, o + N] : [b, a, o + N])); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  // the winding is made to face out whichever way the outline goes round
  let area = 0; const q = rings[rings.length >> 1]; for (let i = 0; i < N; i++) { const a = q[i], b = q[(i + 1) % N]; area += a[0] * b[1] - b[0] * a[1]; }
  if (area * (rings.at(-1)[0][2] - rings[0][0][2]) < 0) for (let i = 0; i < ix.length; i += 3) { const t = ix[i]; ix[i] = ix[i + 1]; ix[i + 1] = t; }
  g.setIndex(ix); g.computeVertexNormals(); return mesh(g, m);
}
// a rounded rectangle, w by h about (cx, cy), the corners' radius r
function rrect(w, h, r, cx = 0, cy = 0, n = 6) {
  const p = [], x = w / 2, y = h / 2; r = Math.max(0.01, Math.min(r, x - 0.01, y - 0.01));
  for (const [sx, sy, a] of [[1, 1, 0], [-1, 1, 90], [-1, -1, 180], [1, -1, 270]]) for (let i = 0; i <= n; i++) {
    const t = (a + 90 * i / n) * D2R; p.push([cx + sx * (x - r) + r * Math.cos(t), cy + sy * (y - r) + r * Math.sin(t)]);
  }
  return p;
}
const ease = (a, b, t) => { const k = Math.max(0, Math.min(1, (t - a) / (b - a))); return k * k * (3 - 2 * k); };
/* A bar along z from z0 to z1: at(z) gives its rounded rectangle { w, h, r, x, y } there; both ends
   rounded over by `end`. */
function bar(z0, z1, at, m, end = 3, n = 24) {
  const zs = []; const E = 6;
  for (let i = 0; i <= E; i++) zs.push([z0 + end * (1 - Math.cos(i / E * Math.PI / 2)), end * (1 - Math.sin(i / E * Math.PI / 2))]);
  for (let i = 1; i < n; i++) zs.push([z0 + end + (z1 - z0 - 2 * end) * i / n, 0]);
  for (let i = E; i >= 0; i--) zs.push([z1 - end * (1 - Math.cos(i / E * Math.PI / 2)), end * (1 - Math.sin(i / E * Math.PI / 2))]);
  return skin(zs.map(([z, inset]) => {
    const s = at(z); return rrect(Math.max(0.1, s.w - 2 * inset), Math.max(0.1, s.h - 2 * inset), Math.max(0.2, (s.r ?? 3)), s.x || 0, s.y || 0).map(([x, y]) => [x, y, z]);
  }), m);
}
const smooth2 = (pts, n, closed = true) => new THREE.CatmullRomCurve3(pts.map(([x, y]) => new THREE.Vector3(x, y, 0)), closed, 'centripetal').getPoints(n).slice(0, closed ? n : n + 1).map((p) => [p.x, p.y]);
const tube = (pts, r, m, n = 48, seg = 10, closed = false) => mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)), closed, 'centripetal'), n, r, seg, closed), m);
// a side profile (points in z, y) drawn w wide across x, its edges rounded
function sideSlab(shape, w, bev, m, seg = 20) {
  const g = new THREE.ExtrudeGeometry(shape, { depth: w - 2 * bev, bevelEnabled: true, bevelThickness: bev, bevelSize: bev, bevelOffset: -bev, bevelSegments: 5, curveSegments: seg });
  g.translate(0, 0, bev - w / 2); g.rotateY(-Math.PI / 2); return mesh(g, m);            // (its x along +z)
}
const shapeOf = (pts) => { const s = new THREE.Shape(); pts.forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y))); return s; };

// ============================================================================ General Electrons Optimo CT660
function buildElectrons(shell, E) {
  const { ISO_Y, BORE_R, FLOOR_Y, scr } = E, FACE = E.FRONT_Z + 3;
  const TOP = ISO_Y + 94, BACK = -74, DISH = 78, BOT = FLOOR_Y + 20;
  const M = {
    cover: plastic(0xf2f3f3), side: plastic(0x7ea2b6, 0.42, 0x1d2428), base: mat(0x2f4355, 0.5, 0.1, { emissive: 0x0a0f14 }), module: plastic(0x7fa4b8, 0.36, 0x1d2529),
    lip: plastic(0xd3d8dc, 0.4, 0x33363a), white: plastic(0xf7f8f9, 0.35), dark: mat(0x14191e, 0.32, 0.2), seam: mat(0xb4babf, 0.6, 0), gap: mat(0x11161a, 0.9, 0),
    keyGrey: mat(0x2c3a40, 0.4, 0.2), keyBlue: mat(0x1f7196, 0.32, 0.1, { emissive: 0x0f4d6b, emissiveIntensity: 0.6 }), keyPale: plastic(0xe9eef2, 0.35),
  };
  // the face: sides bowed a little, one long arc for a top, the bottom edge sagging below the bore
  const outline = (g) => {
    const s = new THREE.Shape(), Y = ISO_Y;
    s.moveTo(-99 - g, BOT + 7 - g); s.bezierCurveTo(-105 - g, Y - 46, -110 - g, Y - 18, -110 - g, Y + 8);
    s.bezierCurveTo(-110 - g, Y + 38, -106 - g, Y + 56, -90 - g * 0.8, Y + 67 + g * 0.7); s.bezierCurveTo(-64, Y + 85 + g, -32, TOP + g, 0, TOP + g);
    s.bezierCurveTo(32, TOP + g, 64, Y + 85 + g, 90 + g * 0.8, Y + 67 + g * 0.7); s.bezierCurveTo(106 + g, Y + 56, 110 + g, Y + 38, 110 + g, Y + 8);
    s.bezierCurveTo(110 + g, Y - 18, 105 + g, Y - 46, 99 + g, BOT + 7 - g); s.bezierCurveTo(60, BOT - 1 - g, 30, BOT - 3 - g, 0, BOT - 3 - g); s.bezierCurveTo(-30, BOT - 3 - g, -60, BOT - 1 - g, -99 - g, BOT + 7 - g);
    return s;
  };
  // the white cover, rounded over at its edge; a dark joint; the blue body a little larger than it
  shell.add(slab(circleHole(outline(-5), ISO_Y, DISH), FACE, FACE - 16, 5, M.cover, 48));
  shell.add(slab(circleHole(outline(-1.4), ISO_Y, DISH), FACE - 14.4, FACE - 18.6, 0.4, M.gap, 48));
  shell.add(slab(circleHole(outline(-2.4), ISO_Y, DISH - 14), FACE - 17, BACK, 5, M.side, 48));
  // the dish: a wide shallow funnel from a soft edge on the face down to the bore's lip
  const dish = new THREE.SplineCurve([[79.4, 0.12], [78, 0.05], [76.4, -0.35], [73, -1.5], [66, -3.6], [58, -5.9], [50, -8.1], [44, -9.8], [40, -10.9], [37.4, -11.6], [36, -12.3]].map(([r, d]) => new THREE.Vector2(r, d))).getPoints(48).map((p) => [p.x, FACE + p.y]);
  shell.add(inward(lathe([...dish, [35.3, FACE - 13.2], [35, Z_WIN_F]], Object.assign(M.cover.clone(), { side: THREE.DoubleSide }), 160, ISO_Y)));
  shell.add(mesh(new THREE.TorusGeometry(35.5, 0.34, 8, 128), M.gap, 0, ISO_Y, Z_WIN_F + 0.5));
  // the rear: a flare back out of the bore, a lighter cover let into the body, its louvres and handles
  shell.add(lathe([[BORE_R, BACK + 9], [BORE_R + 0.5, BACK + 7], ...arc(BORE_R + 9, BACK + 8, 8.4, 185, 270, 10), [66, BACK - 0.6]], Object.assign(M.cover.clone(), { side: THREE.DoubleSide }), 128, ISO_Y));
  shell.add(slab(circleHole(outline(-16), ISO_Y, 64), BACK + 2, BACK - 1.4, 1.2, M.cover, 48));
  for (const s of [-1, 1]) { for (let i = 0; i < 9; i++) shell.add(mesh(rbox(20, 1.1, 0.8, 0.4), M.seam, s * 66, ISO_Y + 58 - i * 2.6, BACK - 1.5)); shell.add(mesh(rbox(3, 13, 1.2, 1.2), M.dark, s * 84, ISO_Y - 8, BACK - 1.5)); }
  buildBore(shell, E, { zThroat: Z_WIN_F, zBack: BACK + 9, rCav: 58, liner: M.cover, window: 0xdfe6ec, seam: 0x8d979f });
  // the display module: a blue shield wrapped over the top edge and tapering down the dish; the gantry LCD
  // (live), a badge, a card slot
  const prof = [[TOP + 3.2, 21], [TOP - 2, 21], [TOP - 26, 19.6], [TOP - 39, 16.4], [TOP - 46, 12.6], [TOP - 48.6, 10]], mod = new THREE.Shape();
  mod.moveTo(-prof[0][1], prof[0][0]); mod.lineTo(prof[0][1], prof[0][0]); mod.splineThru(prof.slice(1).map(([y, x]) => new THREE.Vector2(x, y))); mod.quadraticCurveTo(8.6, TOP - 50.6, 5, TOP - 50.6); mod.lineTo(-5, TOP - 50.6); mod.quadraticCurveTo(-8.6, TOP - 50.6, -10, TOP - 48.6);
  mod.splineThru([...prof].slice(0, -1).reverse().map(([y, x]) => new THREE.Vector2(-x, y))); mod.closePath();
  const body = slab(mod, FACE + 4.4, FACE - 13, 2.2, M.module, 14); shell.add(body);
  shell.add(mesh(rbox(29, 24, 1.2, 1.6), mat(0x6b8fa3, 0.4, 0.05, { emissive: 0x141a1e }), 0, TOP - 14.6, FACE + 4.3), mesh(rbox(26.6, 21.2, 0.8, 0.9), M.dark, 0, TOP - 14.6, FACE + 4.8));
  const lcd = screen(scr.top.tex, 25, 19.4); lcd.position.set(0, TOP - 14.6, FACE + 5.25); shell.add(lcd);
  shell.add(mesh(rbox(15, 1.5, 0.7, 0.6), M.dark, 0, TOP - 36.4, FACE + 4.3), mesh(rbox(11.6, 0.9, 0.5, 0.4), M.lip, 0, TOP - 32.4, FACE + 4.4));
  for (const [x, c, e] of [[-3.2, 0x57e089, 0x2fae5c], [3.2, 0xffb347, 0xc77a18]]) shell.add(mesh(dome(0.5, 10), mat(c, 0.3, 0, { emissive: e, emissiveIntensity: 0.9 }), x, TOP - 41.4, FACE + 4.4));
  // the keypads: a shield-shaped plate let into the face, the live timer beside two keys, an open ring of
  // blue keys round a paler one; the patient lamp's pill above, a blank one below
  for (const s of [-1, 1]) {
    const kp = new THREE.Group(); kp.position.set(s * 88, ISO_Y + 27, FACE); shell.add(kp);
    const plate = (g) => { const q = new THREE.Shape(), w = 10.4 + g, h = 12.4 + g; q.moveTo(-w * 0.72, -h); q.lineTo(w * 0.72, -h); q.quadraticCurveTo(w * 0.94, -h, w * 0.96, -h * 0.72); q.lineTo(w, h * 0.7); q.quadraticCurveTo(w, h, w * 0.74, h); q.lineTo(-w * 0.74, h); q.quadraticCurveTo(-w, h, -w, h * 0.7); q.lineTo(-w * 0.96, -h * 0.72); q.quadraticCurveTo(-w * 0.94, -h, -w * 0.72, -h); return q; };
    kp.add(slab(plate(0.35), 0.35, -1, 0.2, M.seam, 10), slab(plate(-0.5), 0.75, -1, 0.35, M.white, 10));
    kp.add(mesh(rbox(9, 3.6, 0.5, 0.4), M.dark, s * -3.4 + 0, 8.2, 0.75)); const t = screen(scr.timer.tex, 8.2, 2.9); t.position.set(s * -3.4, 8.2, 1.04); kp.add(t);
    for (const x of [4.1, 7.1]) kp.add(mesh(dome(1.05, 14), M.keyGrey, s * x, 8.2, 0.75));
    for (let i = 0; i < 11; i++) { const a = (s > 0 ? 60 : 120) * D2R + (s > 0 ? 1 : -1) * i * 26 * D2R; kp.add(mesh(dome(1.12, 14), M.keyBlue, Math.cos(a) * 6, -2.6 + Math.sin(a) * 6, 0.75)); }
    kp.add(mesh(dome(1.8, 18), M.keyPale, 0, -2.6, 0.75), mesh(dome(0.9, 14), M.keyBlue, 0, -2.6, 1.4)); for (const [x, y] of [[-2.9, 0], [2.9, 0], [0, 2.9], [0, -2.9]]) kp.add(mesh(dome(0.5, 10), M.keyBlue, x, y - 2.6, 0.75));
    const pill = (x, y, w, icon) => { shell.add(mesh(rbox(w, 5.2, 0.8, 2.5), M.seam, x, y, FACE - 0.1), mesh(rbox(w - 0.8, 4.4, 0.8, 2.1), M.white, x, y, FACE + 0.12)); if (icon) { const ic = decal(texPatientIcon(), 3.6, 2.4); ic.position.set(x, y, FACE + 0.56); shell.add(ic); } };
    pill(s * 72.5, ISO_Y + 53.5, 9.4, true); pill(s * 88, ISO_Y - 6, 13.6, false);
  }
  const opt = decal(texOptimo(), 26, 6.5); opt.position.set(-70, ISO_Y + 65.4, FACE + 0.06); shell.add(opt);
  const elec = decal(texElectronsRoundel('#8c98a2'), 9.6, 9.6); elec.position.set(66, ISO_Y + 65.4, FACE + 0.06); shell.add(elec);
  const wl = decal(texWarn(), 11, 4.1); wl.position.set(86, BOT + 18, FACE + 0.06); shell.add(wl);
  // the plinth: navy, standing up round the corners of the cover and dipping below it
  const pl = new THREE.Shape(); pl.moveTo(-111, FLOOR_Y); pl.lineTo(111, FLOOR_Y); pl.lineTo(113, FLOOR_Y + 30); pl.quadraticCurveTo(113, FLOOR_Y + 34, 109, FLOOR_Y + 32); pl.bezierCurveTo(98, FLOOR_Y + 26, 60, FLOOR_Y + 14, 0, FLOOR_Y + 14); pl.bezierCurveTo(-60, FLOOR_Y + 14, -98, FLOOR_Y + 26, -109, FLOOR_Y + 32); pl.quadraticCurveTo(-113, FLOOR_Y + 34, -113, FLOOR_Y + 30); pl.closePath();
  shell.add(slab(pl, FACE + 1.4, BACK - 2, 1.6, M.base, 24)); for (const s of [-1, 1]) shell.add(mesh(rbox(0.5, 24, 0.5, 0.2), M.gap, s * 62, FLOOR_Y + 9, FACE + 1.35));
  return { rCav: 58 };
}

// ======================================================================= Cannon Aqualion Precision
function buildCannon(shell, E) {
  const { ISO_Y, BORE_R, FLOOR_Y, scr } = E, FACE = E.FRONT_Z + 3;
  const R = 95, ZB = -56;
  const M = {
    cover: plastic(0xeae9e4, 0.42, 0x4a4844), ring: mat(0x8ba3b8, 0.34, 0.2, { emissive: 0x161c22 }), ear: plastic(0xe6e4de, 0.46, 0x45433f), dark: mat(0x171b20, 0.35, 0.2),
    seam: mat(0x7a7c7c, 0.7, 0), gap: mat(0x121416, 0.9, 0), keyGrey: mat(0x7c848a, 0.4, 0.2), keyWhite: plastic(0xf8f9f9, 0.3), collar: plastic(0xd0d0cc, 0.45), white: plastic(0xfbfbfb, 0.3, 0x66686a),
    keyBlue: mat(0x86c6ff, 0.3, 0, { emissive: 0x2f7dff, emissiveIntensity: 1 }), red: mat(0xb02a24, 0.35, 0, { emissive: 0x6e1712, emissiveIntensity: 0.7 }),
  };
  // the drum: one skin from the rear round the outside to the front, the face flat where the keys are and
  // rolling smoothly down into the bore
  const funnel = new THREE.SplineCurve([[66, 0], [61, -0.25], [55, -1.35], [50, -3.1], [46, -5.3], [43, -7.8], [41.2, -10.2]].map(([r, d]) => new THREE.Vector2(r, d))).getPoints(30).map((p) => [p.x, p.y]);
  const faceZ = (r) => { if (r >= 66) return FACE; for (let i = 0; i + 1 < funnel.length; i++) if (r <= funnel[i][0] && r >= funnel[i + 1][0]) { const k = (funnel[i][0] - r) / (funnel[i][0] - funnel[i + 1][0]); return FACE + funnel[i][1] + k * (funnel[i + 1][1] - funnel[i][1]); } return FACE - 10; };
  const prof = [[BORE_R, Z_WIN_B], [BORE_R, ZB + 12], ...arc(BORE_R + 11, ZB + 11, 11, 180, 270, 10), [R - 12, ZB], ...arc(R - 12, ZB + 9, 9, 270, 360, 8), [R - 3, ZB + 14], [R - 3, FACE - 13], ...arc(R - 9, FACE - 13, 6, 0, 60, 5), [R - 6.6, FACE - 1.2], [R - 7.4, FACE], ...funnel.map(([r, d]) => [r, FACE + d]), [40.6, FACE - 11.4], [40.4, Z_WIN_F]];
  shell.add(lathe(prof, Object.assign(M.cover.clone(), { side: THREE.DoubleSide }), 160, ISO_Y));
  // the blue-grey band round its rim, over a dark joint; the shroud behind
  shell.add(lathe([[R - 7.6, FACE - 5], [R - 7.2, FACE - 0.3], [R - 5.6, FACE + 0.75], [R - 3.2, FACE + 0.4], [R - 1.8, FACE - 1.4], [R - 1.5, FACE - 6], [R - 1.8, FACE - 11]], Object.assign(M.ring.clone(), { side: THREE.DoubleSide }), 160, ISO_Y));
  shell.add(mesh(new THREE.TorusGeometry(R - 2.2, 0.8, 8, 160), M.gap, 0, ISO_Y, FACE - 12));
  shell.add(lathe([[R - 3, FACE - 12.6], [R - 0.4, FACE - 13.4], [R + 0.6, FACE - 16], [R + 0.6, ZB + 16], [R - 2, ZB + 8]], Object.assign(M.cover.clone(), { side: THREE.DoubleSide }), 160, ISO_Y));
  // the white ring at the mouth of the bore, its fixings, and the window behind it
  shell.add(lathe([[BORE_R, Z_WIN_F], [BORE_R, FACE - 7.4], ...arc(BORE_R + 1.1, FACE - 7.4, 1.1, 180, 90, 4), [39.6, FACE - 6.6], ...arc(40, FACE - 8, 1.4, 90, 0, 4), [41.4, FACE - 11.6]], Object.assign(M.white.clone(), { side: THREE.DoubleSide }), 160, ISO_Y));
  for (const a of [38, 42, 138, 142, 218, 222, 318, 322]) shell.add(mesh(dome(0.42, 8), M.dark, 38.2 * Math.cos(a * D2R), ISO_Y + 38.2 * Math.sin(a * D2R), FACE - 6.62));
  buildBore(shell, E, { zThroat: Z_WIN_F, zBack: Z_WIN_B, rCav: 60, liner: M.cover, window: 0xe6edf2, seam: 0xb8c4cc });
  // the stands either side: tall ears hugging the drum, their front corner cut back, vented outside
  for (const s of [-1, 1]) {
    const X = (x) => s * x, ear = new THREE.Shape(), rr = R + 1.6, a0 = 33, a1 = -66;
    ear.moveTo(X(120), FLOOR_Y); ear.lineTo(X(121), ISO_Y - 10); ear.bezierCurveTo(X(121), ISO_Y + 22, X(108), ISO_Y + 44, X(rr * Math.cos((a0 + 6) * D2R) + 1.4), ISO_Y + rr * Math.sin((a0 + 6) * D2R) + 1.6);
    for (let i = 0; i <= 26; i++) { const a = (a0 + 6 + (a1 - a0 - 6) * i / 26) * D2R; ear.lineTo(X(rr * Math.cos(a)), Math.max(FLOOR_Y, ISO_Y + rr * Math.sin(a))); } ear.lineTo(X(rr * Math.cos(a1 * D2R)), FLOOR_Y); ear.closePath();
    const front = slab(ear, FACE - 15, -64, 2.4, M.ear, 28); shell.add(front);
    const p = front.geometry.attributes.position; for (let i = 0; i < p.count; i++) { const over = Math.abs(p.getX(i)) - 98; if (over > 0 && p.getZ(i) > 40) p.setZ(i, p.getZ(i) - 0.022 * over * over); } front.geometry.computeVertexNormals();
    for (let r = 0; r < 9; r++) shell.add(mesh(rbox(0.7, 1.5, 24, 0.3), M.seam, s * 123.3, ISO_Y - 34 - r * 3.4, -44));
    shell.add(mesh(rbox(3.4, 3.4, 0.6, 1.6), M.collar, s * 74, FLOOR_Y + 12, FACE - 14.4));
  }
  shell.add(mesh(rbox(98, 17, 62, 3), M.ear, 0, FLOOR_Y + 8.5, -26));
  // seams on the face, and the key panels drawn between them. (Points in cm from the bore's centre.)
  const line = (pts, closed = false, n = 90, r = 0.13) => shell.add(tube(pts.map(([x, y]) => [x, ISO_Y + y, faceZ(Math.hypot(x, y)) + 0.02]), r, M.seam, n, 6, closed));
  const poly = (...ps) => { const o = []; for (let i = 0; i + 1 < ps.length; i++) for (let k = 0; k < 8; k++) o.push([ps[i][0] + (ps[i + 1][0] - ps[i][0]) * k / 8, ps[i][1] + (ps[i + 1][1] - ps[i][1]) * k / 8]); o.push(ps.at(-1)); return o; };
  for (const s of [-1, 1]) {
    line(poly([s * 61, 63.4], [s * 47, 52.4], [s * 47.6, 50.8]).concat(smooth2([[s * 47.6, 50.8], [s * 57, 38], [s * 63.4, 24], [s * 66.6, 8.6]], 14, false).slice(1), poly([s * 66.6, 8.6], [s * 87.4, 8.6]).slice(1)));
    line(poly([s * 47.3, -73.6], [s * 47.3, -62.6], [s * 38.6, -44.6]).concat([[s * 36, -42.4], [s * 33, -43], [s * 24, -49], [s * 12, -52.4], [0, -53.2]]));
    const g = new THREE.Group(); g.position.set(0, ISO_Y, FACE); g.scale.x = -s; shell.add(g);        // (laid out for the panel at the viewer's left)
    g.add(mesh(rbox(14, 11, 0.7, 0.8), M.collar, -62.3, 48.6, 0.1), mesh(rbox(13.2, 10.2, 0.6, 0.6), M.dark, -62.3, 48.6, 0.3)); const lcd = screen(scr.panel.tex, 12.4, 9.2); lcd.position.set(-62.3, 48.6, 0.64); lcd.scale.x = -s; g.add(lcd);
    const key = (x, y, kind) => { g.add(mesh(alongZ(new THREE.CylinderGeometry(1.5, 1.66, 0.5, 24)), M.collar, x, y, 0.15), mesh(dome(1.16, 16), kind === 'b' ? M.keyBlue : kind === 'w' ? M.keyWhite : M.keyGrey, x, y, 0.36)); };
    g.add(mesh(alongZ(new THREE.CylinderGeometry(6, 6.2, 0.4, 40)), M.collar, -74.8, 25.4, 0.06));
    for (const [x, y, k] of [[-78.9, 41.5, 'g'], [-75, 41.5, 'g'], [-74.6, 37.4, 'w'], [-70.9, 37.4, 'b'], [-67, 37.4, 'w'], [-68.8, 33.3, 'w'], [-64.9, 33.3, 'w'], [-74.8, 29.2, 'b'], [-67.1, 29.2, 'g'], [-78.4, 25.4, 'g'], [-74.8, 25.4, 'w'], [-71.1, 25.4, 'g'], [-74.8, 21.7, 'g'], [-83, 17.6, 'g'], [-79.1, 17.6, 'b'], [-80.6, 12.7, 'g'], [-77, 12.7, 'g']]) key(x, y, k);
    shell.add(mesh(alongZ(new THREE.CylinderGeometry(1.9, 2, 0.6, 24)), M.collar, s * 47.3, ISO_Y + 58.7, FACE - 1.9 + 1.9), mesh(dome(1.4, 18), M.red, s * 47.3, ISO_Y + 58.7, FACE + 0.2));
    // the finger grips let into the roll either side of the bore
    const z = faceZ(50.5); shell.add(mesh(rbox(8.6, 7.4, 2.4, 2), M.collar, s * 50.5, ISO_Y + 1, z - 0.2), mesh(rbox(1.2, 4.6, 0.8, 0.5), M.dark, s * 53.6, ISO_Y + 1, z + 1));
  }
  // the crown: a raised shield with the LCD (live), the word below, a lamp; the name to its left
  const mod = new THREE.Shape(); mod.moveTo(-17, 86.6); mod.quadraticCurveTo(0, 88.6, 17, 86.6); mod.lineTo(17, 69); mod.bezierCurveTo(17, 60.5, 8, 57, 0, 57); mod.bezierCurveTo(-8, 57, -17, 60.5, -17, 69); mod.closePath();
  const crown = slab(mod, FACE + 1.1, FACE - 1, 0.7, M.cover, 24); crown.position.y = ISO_Y; shell.add(crown);
  shell.add(mesh(rbox(27.4, 17.6, 0.7, 0.9), mat(0xb9bec1, 0.35, 0.3), 0, ISO_Y + 76.8, FACE + 1.1)); const top = screen(scr.top.tex, 26, 16.4); top.position.set(0, ISO_Y + 76.8, FACE + 1.5); shell.add(top);
  const cw = decal(texCannonWord(), 14, 3.5); cw.position.set(0, ISO_Y + 65.2, FACE + 1.14); shell.add(cw); shell.add(mesh(dome(0.7, 14), mat(0xffffff, 0.3, 0, { emissive: 0xffffff, emissiveIntensity: 0.6 }), 0, ISO_Y + 60.6, FACE + 1));
  const aq = decal(texAqualion(), 22, 8.6); aq.position.set(-36, ISO_Y + 72, FACE + 0.06); shell.add(aq);
  for (const y of [81, 76.4]) shell.add(mesh(alongZ(new THREE.CylinderGeometry(1.7, 1.8, 0.4, 24)), M.collar, -21.4, ISO_Y + y, FACE + 0.1), mesh(new THREE.TorusGeometry(1.2, 0.14, 6, 24), M.seam, -21.4, ISO_Y + y, FACE + 0.34));
  shell.add(mesh(alongZ(new THREE.CylinderGeometry(1.7, 1.8, 0.4, 24)), M.collar, 21.6, ISO_Y + 78.6, FACE + 0.1), mesh(dome(1, 16), mat(0x9ce8a4, 0.3, 0, { emissive: 0x35b84c, emissiveIntensity: 0.9 }), 21.6, ISO_Y + 78.6, FACE + 0.25));
  // under it: the laser's slit, a sensor, the tab over the bore; below the bore the tilt rod
  { const z = faceZ(50.5); const slit = mesh(rbox(1.9, 8.4, 0.9, 0.9), M.dark, 0, ISO_Y + 50.6, z - 0.1); slit.rotation.x = -0.36; shell.add(slit, mesh(dome(1, 14), M.collar, -6, ISO_Y + 47.6, faceZ(48) + 0.1)); }
  shell.add(mesh(rbox(11.4, 2, 2.4, 0.8), M.white, 0, ISO_Y + 40.4, FACE - 6.6));
  shell.add(tube([[0, ISO_Y - 41.6, faceZ(41.6) + 0.3], [0, ISO_Y - 45, faceZ(45) + 0.5], [0, ISO_Y - 49, faceZ(49) + 0.5], [0, ISO_Y - 52.4, faceZ(52.4) + 0.5]], 0.55, M.collar, 24, 10));
  return { rCav: 60 };
}

/* The gantry for `look.v` ('electrons' | 'cannon'). E = { ISO_Y, BORE_R, FRONT_Z, FLOOR_Y, scr } where scr
   holds the live screens ({ top, timer, panel }, each { tex }). Returns the bare framing ring for
   the planning PoVs, the shell (every cover, the cavity and the rotor) and the rotor itself. */
export function buildGantryModel(look, E) {
  const { ISO_Y, BORE_R, FRONT_Z } = E;
  const ring = mesh(new THREE.TorusGeometry(BORE_R + 2, 2, 16, 80), mat(look.v === 'cannon' ? 0xbcd2e0 : 0x8ea3b5, 0.5, 0.4), 0, ISO_Y, FRONT_Z - 2);
  const shell = new THREE.Group();
  const { rCav } = look.v === 'cannon' ? buildCannon(shell, E) : buildElectrons(shell, E);
  const { spin, beam } = buildRotor(E, rCav);
  shell.add(spin);                                  // inside the cavity: shown and hidden with the covers
  shell.traverse((o) => { if (o.isMesh && !o.material.transparent) { o.castShadow = true; o.receiveShadow = true; } });
  return { ring, shell, spin, setBeam: (on) => { beam.visible = !!on; } };
}

/* The couch for `look.v`: the cradle and its pad into `couch` (it moves; its pad's top centre is
   the couch top, local y 0), the table body and pedestal into `couchBase` (world z 82). The table
   body rides a lift group that setTop(y) raises to the couch top (world y); the leaning column (General
   Electrons) or the bellows (Cannon) stretch between it and the floor. E = { ISO_Y, FLOOR_Y, spec,
   travelHalf, top }. */
export function buildCouchModel(couch, couchBase, look, E) {
  const { FLOOR_Y, spec, travelHalf } = E, cannon = look.v === 'cannon';
  const L = spec.cradleU, W = spec.cradleWU, hw = W / 2;
  const white = plastic(cannon ? 0xeeede8 : 0xf3f4f4, 0.38, cannon ? 0x4c4a46 : 0x575654), grey = plastic(0xb7c0ca, 0.48, 0x1e2124), steel = mat(0xd5dadf, 0.18, 0.9, { emissive: 0x15181a }), rail = mat(0xa7b0b7, 0.35, 0.6), dark = mat(0x23282d, 0.5, 0.1), gap = mat(0x15181b, 0.9, 0);
  // ---- the cradle (moves): a shallow carbon trough, its rounded ends running z -50 .. L - 50 ----
  const cr = new THREE.Shape();
  cr.moveTo(-hw, -0.9); cr.quadraticCurveTo(0, -3.1, hw, -0.9);                     // the trough (-2.0 on the centre line)
  cr.quadraticCurveTo(hw + 0.4, -3.4, hw - 1.6, -4.6); cr.quadraticCurveTo(0, -7.0, -hw + 1.6, -4.6);
  cr.quadraticCurveTo(-hw - 0.4, -3.4, -hw, -0.9);
  couch.add(mesh(new THREE.ExtrudeGeometry(cr, { depth: L - 3, bevelEnabled: true, bevelThickness: 1.5, bevelSize: 0.6, bevelSegments: 4, curveSegments: 14 }), white, 0, 0, -48.5));
  // the pad: its top centre line IS the couch top (y 0), its edges a little proud, seamed across
  const pw = 19.5, padZ0 = cannon ? -41 : -46, padL = L - 62 - (padZ0 + 46), padM = mat(cannon ? 0xc3cbd2 : 0x8b9298, 0.82, 0), padAt = (z0, z1) => {
    const pad = new THREE.Shape(); pad.moveTo(-pw, 0.6); pad.quadraticCurveTo(0, -0.6, pw, 0.6); pad.quadraticCurveTo(pw + 1.2, 0.1, pw - 0.2, -1.3); pad.quadraticCurveTo(0, -3.4, -pw + 0.2, -1.3); pad.quadraticCurveTo(-pw - 1.2, 0.1, -pw, 0.6);
    couch.add(mesh(new THREE.ExtrudeGeometry(pad, { depth: z1 - z0 - 2.4, bevelEnabled: true, bevelThickness: 1.2, bevelSize: 0.5, bevelSegments: 4, curveSegments: 14 }), padM, 0, 0, z0 + 1.2)); };
  padAt(padZ0, padZ0 + padL * 0.3); padAt(padZ0 + padL * 0.3 + 0.4, padZ0 + padL * 0.7); padAt(padZ0 + padL * 0.7 + 0.4, padZ0 + padL + 2.4);
  if (cannon) couch.add(mesh(rbox(W - 6, 2.4, 7, 1), mat(0xa9afb4, 0.5, 0.1), 0, -2.3, -45));   // the grey head-end holder
  else for (const s of [-1, 1]) couch.add(mesh(rbox(0.9, 0.9, L - 8, 0.35), rail, s * (hw + 0.3), -1.9, L / 2 - 50));
  couch.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });

  // ---- the table body (lifts) and its pedestal (static); couchBase-local z = world z - 82 ----
  const foot = L - 50;                                        // the cradle's foot (couch-local z)
  const zF = 30 - 82, zE = foot + travelHalf - 82 + 1.5;      // body: from world z 30 to just past the foot's full reach
  const lift = new THREE.Group(); couchBase.add(lift);
  let stretch = null, under = -36, y0 = FLOOR_Y + 5;
  const side = cannon ? 26.8 : 26;                            // the body's inner walls, clear of the cradle
  // a flank of the body: its section at z, `g` how deep the long hand recess is there, `f` how far it flares
  const flank = (s, g, f, z) => {
    const o = cannon
      ? [[side, -2.4], [side + 1.2, -1.2], [side + 4, -0.9], [side + 6.4, -2], [side + 7.4, -5], [side + 7.8, -10], [side + 7.4, -16], [side + 5.6, -21.4], [side + 2, -24.4], [side, -24.8], [side, -14]]
      : [[side, -2.2], [side + 1, -1.1], [side + 3.8, -1.1], [side + 6.2, -2.2], [side + 7, -4.6], [side + 7 - 0.7 * g, -6.4], [side + 7 - 1.5 * g, -8], [side + 7 - 1.5 * g, -10.6], [side + 7 - 0.7 * g, -12.2], [side + 7, -14], [side + 6.2, -17.6], [side + 3.4, -19.8], [side, -20.4], [side, -11]];
    return smooth2(o.map(([x, y]) => [x + f * (x - side) / 7, y]), 64).map(([x, y]) => [s * x, y, z]);
  };
  for (const s of [-1, 1]) {
    const rings = [], n = 60; for (let i = 0; i <= n; i++) {
      const z = zF + (zE + 2 - zF) * i / n, g = cannon ? 0 : ease(zF + 6, zF + 14, z) * (1 - ease(zF + 118, zF + 128, z)), f = (cannon ? 2.4 : 4.4) * ease(zE - 70, zE - 16, z), nose = i === 0 ? 0.9 : 0;
      rings.push(flank(s, g, f, z).map(([x, y, q]) => nose ? [s * side + (x - s * side) * 0.94, -11 + (y + 11) * 0.9, q] : [x, y, q]));
    }
    lift.add(skin(rings, white)); lift.add(mesh(rbox(1, 0.8, zE - zF - 18, 0.3), rail, s * (side + 2.4), -0.9, (zF + zE) / 2 - 6));
  }
  lift.add(mesh(rbox(2 * side + 1, 8, zE - zF - 1, 1), grey, 0, cannon ? -18.8 : -14.6, (zF + zE) / 2), mesh(rbox(2 * side - 4, 0.8, zE - zF - 8, 0.3), dark, 0, cannon ? -14.6 : -10.4, (zF + zE) / 2));
  if (!cannon) {
    // the foot end: wider, its corners cut back, a panel let into its top with the roundel, the chrome handle over it
    const w0 = 2 * (side + 11.4), ew = (z) => w0 - 30 * Math.max(0, (z - zE - 11) / 15) ** 1.4;
    lift.add(bar(zE + 0.4, zE + 26, (z) => ({ w: ew(z), h: 18.6 - 2.4 * ease(zE + 4, zE + 26, z), r: 5, y: -9.8 - 0.6 * ease(zE + 4, zE + 26, z) }), white, 3.2, 20));
    const lid = new THREE.Shape(); lid.moveTo(-18, 0); lid.lineTo(18, 0); lid.lineTo(20, 6); lid.quadraticCurveTo(20, 19, 13, 20.4); lid.lineTo(-13, 20.4); lid.quadraticCurveTo(-20, 19, -20, 6); lid.closePath();
    const lg = new THREE.ExtrudeGeometry(lid, { depth: 0.7, bevelEnabled: true, bevelThickness: 0.5, bevelSize: 0.5, bevelSegments: 3, curveSegments: 12 }).rotateX(Math.PI / 2); const lm = mesh(lg, plastic(0xe6eaec, 0.36, 0x44474a), 0, 0.5, zE + 3.4); lm.rotation.x = 0.05; lift.add(lm);
    const rd = decal(texElectronsRoundel('#8a969f'), 8, 8); rd.rotation.x = -Math.PI / 2 + 0.05; rd.position.set(0, 0.62, zE + 15); lift.add(rd);
    lift.add(tube(Array.from({ length: 15 }, (_, i) => { const a = Math.PI * i / 14; return [19 * Math.cos(a), -0.6 + 10.6 * Math.sin(a), zE + 4.6 + 3.6 * Math.sin(a)]; }), 1.15, steel, 60, 14)); for (const s of [-1, 1]) lift.add(mesh(new THREE.CylinderGeometry(1.9, 2.3, 1.2, 24), grey, s * 19, 0.2, zE + 4.6));
    // the saddle under the body: sweeping up to it toward the gantry, rounded off toward the foot
    const zA = zF + 34, zB = zE - 26;
    lift.add(bar(zA, zB, (z) => { const d = 20 * ease(zA - 4, zA + 46, z) * (1 - 0.72 * ease(zB - 34, zB + 4, z)); return { w: 56 - 5 * ease(0, 20, d), h: 6 + d, r: 3 + d * 0.32, y: -17.4 - (6 + d) / 2 + 3 }; }, white, 2.6, 44));
    // the leaning column: two sleeves, one inside the other, a seam down each; it stretches as the body lifts
    stretch = new THREE.Group(); stretch.position.y = y0; couchBase.add(stretch);
    const lean = 25, col = (za, zb, w, m) => { const g = rbox(w, 1, zb - za, 0.02), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const y = p.getY(i) + 0.5; p.setY(i, y); p.setZ(i, p.getZ(i) + (za + zb) / 2 + lean * y); } g.computeVertexNormals(); stretch.add(mesh(g, m)); };
    const cz = (zA + zB) / 2 - 46; col(cz, cz + 26, 45, white); col(cz + 25.4, cz + 66, 42.6, plastic(0xe3e7ea, 0.42, 0x4a4b4c)); col(cz + 12.6, cz + 13, 45.3, gap); col(cz + 26.2, cz + 26.9, 43, gap);
    // the navy foot: a hump that takes the column in at the gantry's side, falling away along it
    const navy = mat(0x2f4355, 0.5, 0.1, { emissive: 0x0a0f14 }), b = new THREE.Shape(), z = cz; b.moveTo(z - 26, 0.6); b.lineTo(z + 82, 0.6); b.quadraticCurveTo(z + 90, 0.6, z + 90, 7); b.quadraticCurveTo(z + 90, 13, z + 82, 13); b.bezierCurveTo(z + 48, 13, z + 34, 16, z + 16, 25); b.bezierCurveTo(z + 6, 29.5, z - 6, 29, z - 12, 23); b.lineTo(z - 27, 9); b.quadraticCurveTo(z - 31, 3, z - 26, 0.6);
    const ft = sideSlab(b, 54, 3.4, navy); ft.position.set(0, FLOOR_Y, 0); couchBase.add(ft);
    // the foot switches' plate between it and the gantry
    couchBase.add(mesh(rbox(50, 4.4, 34, 2), navy, 0, FLOOR_Y + 2.4, cz - 41)); for (const s of [-1, 1]) { const p = mesh(rbox(15, 1.8, 11, 0.8), mat(0x3f7fa8, 0.4, 0.1, { emissive: 0x0c2232 }), s * 11, FLOOR_Y + 5.2, cz - 44); p.rotation.x = 0.14; couchBase.add(p); }
  } else {
    // the foot end: rounded, a long grey panel wrapped round either flank, the sling's cleat on top
    lift.add(bar(zE + 0.4, zE + 24, (z) => { const k = ease(zE + 6, zE + 25, z); return { w: 2 * (side + 10.1) - 9 * k, h: 23.6 - 5 * k, r: 8, y: -12.8 + 1.4 * k }; }, white, 5, 18));
    lift.add(mesh(rbox(34, 1.2, 13, 0.6), grey, 0, -0.9, zE + 11), tube([[-13, -0.6, zE + 11], [-12, 3.6, zE + 11], [0, 4.4, zE + 11], [12, 3.6, zE + 11], [13, -0.6, zE + 11]], 0.8, rail, 40));
    const pan = new THREE.Shape(); pan.moveTo(0, -7); pan.bezierCurveTo(26, -4.6, 52, -4.4, 66, -5); pan.bezierCurveTo(74, -7, 74, -19, 62, -20.6); pan.bezierCurveTo(40, -21.4, 12, -17, 0, -7);
    for (const s of [-1, 1]) { const g = new THREE.ExtrudeGeometry(pan, { depth: 0.5, bevelEnabled: true, bevelThickness: 0.4, bevelSize: 0.4, bevelSegments: 3, curveSegments: 20 }); g.rotateY(-Math.PI / 2); const m = mesh(g, plastic(0x9da3a9, 0.45, 0x1c1e20), s * (side + 10) + (s > 0 ? 0.6 : 0.1), 0, zE - 56); m.rotation.y = s * 0.012; lift.add(m); }
    under = -24;
    // the bellows: deep soft pleats, as wide as the body nearly, stretched between it and the plate
    y0 = FLOOR_Y + 9; stretch = new THREE.Group(); stretch.position.y = y0; couchBase.add(stretch);
    const cz = (zF + zE) / 2 + 14, P = 7, rings = []; for (let i = 0; i <= P * 10; i++) { const t = i / (P * 10), b = Math.abs(Math.sin(t * P * Math.PI)) ** 0.62, w = 50 + 5.6 * b, d = 132 + 6 * b - 8 * (1 - t); rings.push(rrect(w, d, 15 + b, 0, 0, 8).map(([x, q]) => [x, q, t])); }
    const g = skin(rings, plastic(0xf1f0eb, 0.6, 0x4a4945)); g.geometry.rotateX(-Math.PI / 2); g.position.z = cz; stretch.add(g);
    couchBase.add(bar(cz - 78, cz + 78, () => ({ w: 66, h: 8, r: 2.4, y: 0 }), mat(0xa9aeb1, 0.5, 0.15, { emissive: 0x141516 }), 3, 4)); couchBase.children.at(-1).position.y = FLOOR_Y + 4.4;
    couchBase.add(mesh(rbox(62, 1.4, 148, 0.6), plastic(0xd8d9d7, 0.5), 0, FLOOR_Y + 8.7, cz), mesh(rbox(12, 2.2, 46, 1), mat(0xa9aeb1, 0.5, 0.1), 0, FLOOR_Y + 1.1, cz - 100));
    for (let k = 0; k < 2; k++) { const p = mesh(rbox(13, 1.8, 9, 0.7), dark, 39, FLOOR_Y + 6 + k * 5.4, cz - 58 + k * 3); p.rotation.z = -0.2; couchBase.add(p, mesh(rbox(8, 2, 4, 0.6), rail, 34, FLOOR_Y + 5 + k * 5.4, cz - 58 + k * 3)); }
  }
  couchBase.traverse((o) => { if (o.isMesh && !o.material.transparent) { o.castShadow = true; o.receiveShadow = true; } });
  const setTop = (y) => { lift.position.y = y; stretch.scale.y = Math.max(4, y + under - y0); };
  setTop(E.top);
  return { setTop };
}
