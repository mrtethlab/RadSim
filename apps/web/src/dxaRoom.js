/* ============================================================================
   DENSITOMETRY ROOM: the scanning table, its arm, and what the patient lies on
   ============================================================================
   Modelled after a full-size General Electrons Loonar Prodigee (263 x 111 x 128 cm, its spec sheet): a long
   white table whose ends sweep down to the floor in two rounded arches, a black vinyl pad
   running over the top and down over both ends, the scanning field marked on the pad in white
   lines, a grey base plate between the arches, and the scanning ARM: the x-ray source in a box
   under the table, the detector in the head reaching over it from a pillar beside the table.
   Source and detector travel together along the table; between passes they step, and during a
   pass the narrow fan sweeps across (the head's underside shows where).

   Frame (cm): the pad's surface at y = 0 (where every mode lays its patient), the table's long
   axis along z (+z toward the head end), the pillar on the -x side. The arm's group has its
   origin on the table's centre line at the pad: dxa.js moves it along z.
   Also here: the knee block for the spine, the foot holder for the hip, and the patient's
   legs, drawn as phantoms (the chest-abdomen-pelvis volume ends at the upper thighs).
   ============================================================================ */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { limb as tube, table } from './anim/kit/form.js';

// HEAD_UNDER: the head's underside above the pad, clear of the deepest patient this room carries
// (the chest-abdomen-pelvis volume is 33 cm front to back; at 31 the arm cut through the belly)
export const LOONAR = { LEN: 263, W: 76, PAD_W: 64, FLOOR: -72, CAP: 34, ARM_D: 30, HEAD_UNDER: 40 };
// the scanning field marked on the pad: two long lines either side of the centre line
export const PAD_LINES = { halfW: 22, z0: -96, z1: 96 };

function mats() {
  const std = (color, roughness = 0.5, metalness = 0.04, extra = {}) =>
    new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
  return {
    white: std(0xf0f1f2, 0.38, 0.03, { emissive: 0x5a5e62 }),
    white2: std(0xe2e4e7, 0.45, 0.03, { emissive: 0x4c5055 }),
    grey: std(0xa7acb2, 0.5, 0.08, { emissive: 0x2a2d31 }),
    greyD: std(0x7c8289, 0.5, 0.1, { emissive: 0x1d2024 }),
    plate: std(0xb9b5ae, 0.55, 0.25, { emissive: 0x2b2a27 }),
    band: std(0x6d6f86, 0.45, 0.1, { emissive: 0x1e1f2c }),
    black: std(0x1b1d22, 0.62, 0.05, { side: THREE.DoubleSide }),
    rubber: std(0x202226, 0.8, 0),
    foam: std(0x7f9db3, 0.75, 0, { emissive: 0x1b2833 }),
    wood: std(0x9b7a3b, 0.6, 0.05, { emissive: 0x2a2010 }),
    strap: std(0x8a8d92, 0.7, 0.05),
    std,
  };
}
const rbox = (w, h, d, r, seg = 4) => new RoundedBoxGeometry(w, h, d, seg, Math.max(0.01, Math.min(r, w / 2, h / 2, d / 2) - 1e-3));
const mesh = (geo, mat, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); return m; };
function canvasTex(w, h, draw) {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  draw(cv.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(cv); t.anisotropy = 8; t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const decal = (tex, w, h) => new THREE.Mesh(new THREE.PlaneGeometry(w, h),
  new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
// a round blue emblem (a swirl in a ring: no maker's mark)
function emblem() {
  return canvasTex(256, 256, (g) => {
    g.clearRect(0, 0, 256, 256);
    g.fillStyle = '#e9ecf0'; g.beginPath(); g.arc(128, 128, 124, 0, 2 * Math.PI); g.fill();
    g.fillStyle = '#4a64a6'; g.beginPath(); g.arc(128, 128, 112, 0, 2 * Math.PI); g.fill();
    g.strokeStyle = '#e9ecf0'; g.lineWidth = 6; g.beginPath(); g.arc(128, 128, 98, 0, 2 * Math.PI); g.stroke();
    g.lineWidth = 11; g.lineCap = 'round';
    for (let k = 0; k < 4; k++) {
      const a = k * Math.PI / 2 + 0.4;
      g.beginPath(); g.arc(128 + 42 * Math.cos(a), 128 + 42 * Math.sin(a), 28, a + 0.5, a + 3.6); g.stroke();
    }
  });
}

/* the pad's top: black vinyl with the scanning field in white lines */
function padTexture(lenCm, wCm) {
  const PX = 6;
  return canvasTex(Math.round(wCm * PX), Math.round(lenCm * PX), (g, W, H) => {
    g.fillStyle = '#1c1e23'; g.fillRect(0, 0, W, H);
    // a faint sheen down the middle, as the vinyl catches the light
    const gr = g.createLinearGradient(0, 0, W, 0);
    gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.5, 'rgba(255,255,255,0.05)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, W, H);
    g.strokeStyle = 'rgba(235,238,242,0.9)'; g.lineWidth = 3;
    const X = (x) => W / 2 + x * PX, Z = (z) => H / 2 - z * PX;
    const L = PAD_LINES;
    g.strokeRect(X(-L.halfW), Z(L.z1), 2 * L.halfW * PX, (L.z1 - L.z0) * PX);
    // the centre line the patient's midline is laid on
    g.setLineDash([18, 10]); g.beginPath(); g.moveTo(X(0), Z(L.z1)); g.lineTo(X(0), Z(L.z0)); g.stroke(); g.setLineDash([]);
    // cross marks every 20 cm along the field
    for (let z = L.z0 + 16; z < L.z1; z += 32) { g.beginPath(); g.moveTo(X(-4), Z(z)); g.lineTo(X(4), Z(z)); g.stroke(); }
  });
}

/* ---------------------------------------------------------------- the table + arm */
export function buildLoonar() {
  const M = mats();
  const { LEN, W, PAD_W, FLOOR, CAP } = LOONAR;
  const table = new THREE.Group();
  const deckLen = LEN - 2 * CAP;
  // the deck: a white slab under the pad, a grey-lavender band under its edge
  table.add(mesh(rbox(W, 7, deckLen + 2, 2), M.white, 0, -5.5, 0));
  table.add(mesh(rbox(W - 6, 3, deckLen, 1), M.band, 0, -10, 0));
  // the pad: over the whole top, its scanning field drawn on it
  // (flat from where one arch's rounded corner starts to the other's; it wraps over those below)
  const padLen = deckLen + 2 * (CAP - 24);
  const pad = mesh(rbox(PAD_W, 2.2, padLen, 1.0), [M.black, M.black, new THREE.MeshStandardMaterial({ map: padTexture(padLen, PAD_W), roughness: 0.6 }), M.black, M.black, M.black], 0, -1.1, 0);
  table.add(pad);
  // the two end arches: a rounded C from the deck down to the floor, the pad running over them
  const archShape = () => {
    // (its top just under the pad's: the bevel stands 2.5 proud of the shape)
    const s = new THREE.Shape(), T = 22, R = 24, top = -2.6, inner = -11;
    s.moveTo(0, top);
    s.lineTo(CAP - R, top);
    s.absarc(CAP - R, top - R, R, Math.PI / 2, 0, true);
    s.lineTo(CAP, FLOOR + 4);
    s.absarc(CAP - 4, FLOOR + 4, 4, 0, -Math.PI / 2, true);
    s.lineTo(CAP - T, FLOOR);
    s.lineTo(CAP - T, inner - 12);
    s.absarc(CAP - T - 12, inner - 12, 12, 0, Math.PI / 2, false);
    s.lineTo(0, inner);
    s.lineTo(0, top);
    return s;
  };
  for (const side of [-1, 1]) {
    const geo = new THREE.ExtrudeGeometry(archShape(), { depth: W, bevelEnabled: true, bevelThickness: 2.5, bevelSize: 2.5, bevelSegments: 4, curveSegments: 24 });
    geo.translate(0, 0, -W / 2);
    const arch = new THREE.Mesh(geo, M.white);
    arch.rotation.y = side > 0 ? -Math.PI / 2 : Math.PI / 2;     // the shape's +x outward along +-z
    arch.position.set(0, 0, side * deckLen / 2);
    table.add(arch);
    // the pad wraps over the arch's rounded corner (a quarter cylinder across the table: about
    // x, from the top round to the outward face; turned about y for the other end)
    const R = 24, padR = R + 2.9;
    const wrap = new THREE.Mesh(new THREE.CylinderGeometry(padR, padR, PAD_W, 32, 1, true, 0, Math.PI / 2.2), M.black);
    wrap.rotation.z = Math.PI / 2;
    const wg = new THREE.Group(); wg.add(wrap);
    wg.rotation.y = side > 0 ? 0 : Math.PI;
    wg.position.set(0, -2.6 - R, side * (deckLen / 2 + CAP - R));
    table.add(wg);
  }
  // the base plate between the arches, on short feet
  table.add(mesh(rbox(W - 8, 5, deckLen + 6, 1.5), M.plate, 0, FLOOR + 3.5, 0));
  for (const x of [-W / 2 + 4, W / 2 - 4]) for (const z of [-LEN / 2 + 6, LEN / 2 - 6]) table.add(mesh(new THREE.CylinderGeometry(2.4, 2.8, 2, 16), M.greyD, x, FLOOR + 1, z));

  /* ---- the arm: pillar, head, and the source carriage under the table (they travel together) */
  const arm = new THREE.Group();
  const D = LOONAR.ARM_D, px = -W / 2 - 13, headY = LOONAR.HEAD_UNDER;
  // the source carriage: a white box under the deck, on the near side, its emblem outward
  arm.add(mesh(rbox(46, 50, D + 2, 8), M.white, 10, FLOOR + 6 + 26, 0));
  arm.add(mesh(rbox(44, 3, D, 1.2), M.band, 10, FLOOR + 6 + 52, 0));
  const em = decal(emblem(), 17, 17); em.position.set(33.2, FLOOR + 6 + 26, 0); em.rotation.y = Math.PI / 2; arm.add(em);
  // the pillar beside the table: light lower half, darker upper, a seam between
  arm.add(mesh(rbox(20, 70, D - 2, 4), M.white2, px, FLOOR + 35, 0));
  arm.add(mesh(rbox(19, headY + 4 - (FLOOR + 70) + 4, D - 4, 4), M.grey, px, (FLOOR + 70 + headY + 4) / 2, 0));
  arm.add(mesh(rbox(21, 1.4, D - 1, 0.6), M.greyD, px, FLOOR + 70, 0));
  // the head: over the table from the pillar, its far end rounded, a control panel on top. Its materials are
  // its own: it is seen through while it stands between the eye and the laser (dxaAim.js)
  const own = (m) => m.clone(), first = arm.children.length;
  const headLen = W + 26, hx = px + headLen / 2 - 4;
  arm.add(mesh(rbox(headLen, 10, D, 4.5), own(M.white), hx, headY + 5, 0));
  arm.add(mesh(rbox(headLen - 4, 3, D - 6, 1.2), own(M.grey), hx, headY + 0.6, 0));
  const panel = mesh(new THREE.CylinderGeometry(7.5, 7.5, 0.8, 32), own(M.white2), px + headLen - 16, headY + 10.4, 0);
  panel.scale.set(1.3, 1, 0.9); arm.add(panel);
  const leds = decal(canvasTex(128, 96, (g) => {
    g.clearRect(0, 0, 128, 96);
    [['#ffcf3a', 30, 36], ['#3fd07a', 56, 30], ['#e8473a', 84, 36], ['#3fa8ff', 100, 60]].forEach(([c, x, y]) => {
      g.fillStyle = c; g.beginPath(); g.arc(x, y, 7, 0, 2 * Math.PI); g.fill(); });
    g.strokeStyle = '#9aa1a8'; g.lineWidth = 3; g.beginPath(); g.arc(48, 62, 14, 0, 2 * Math.PI); g.stroke();
  }), 12, 9);
  leds.rotation.x = -Math.PI / 2; leds.position.set(px + headLen - 16, headY + 10.9, 0); arm.add(leds);
  const head = arm.children.slice(first);
  // where the fan is, during a pass: a bright slot on the head's underside that sweeps across
  const sweep = mesh(new THREE.BoxGeometry(5, 0.4, D - 10), new THREE.MeshBasicMaterial({ color: 0x8fd8ff, transparent: true, opacity: 0 }), 0, headY - 1.1, 0);
  arm.add(sweep);

  for (const g of [table, arm]) g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return { table, arm, head, sweep, headX: [px + 6, px + headLen - 6] };
}

/* ---------------------------------------------------------------- the accessories */
// The knee block (the spine's leg positioner): the calves rest on it, hips and knees at 90 degrees,
// which flattens the lumbar lordosis and opens the disc spaces. Origin: its base, centred.
export const BLOCK = { W: 52, H: 38, D: 40 };
export function buildBlock() {
  const M = mats();
  const g = new THREE.Group();
  g.add(mesh(rbox(BLOCK.W, BLOCK.H, BLOCK.D, 4), M.foam, 0, BLOCK.H / 2, 0));
  g.add(mesh(rbox(BLOCK.W + 0.4, 1.4, BLOCK.D + 0.4, 0.6), M.band, 0, BLOCK.H - 4, 0));
  g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return g;
}
// The foot holder (the hip's): a wooden triangle standing between the feet, apex up, each foot
// turned in and resting flat on one of its sloped sides, so both femoral necks lie flat.
// Origin: the middle of its base; the triangle across x, its thickness along z (the legs).
export const HOLDER = { W: 26, H: 22, D: 16 };
export function buildHolder() {
  const M = mats();
  const { W, H, D } = HOLDER;
  const tri = new THREE.Shape();
  tri.moveTo(-W / 2, 0); tri.lineTo(W / 2, 0); tri.lineTo(0, H); tri.lineTo(-W / 2, 0);
  const geo = new THREE.ExtrudeGeometry(tri, { depth: D, bevelEnabled: true, bevelThickness: 0.8, bevelSize: 0.8, bevelSegments: 2 });
  geo.translate(0, 0.8, -D / 2);
  const g = new THREE.Group();
  const m = new THREE.Mesh(geo, M.wood); m.castShadow = m.receiveShadow = true;
  g.add(m);
  return g;
}
// where a foot rests on the holder: the angle of its sides from the vertical
export const HOLDER_LEAN = Math.atan2(HOLDER.W / 2, HOLDER.H);

/* THE LEGS, as phantoms: semi-transparent, drawn from each thigh's cut end (stumps: room cm,
   { p: [x, y, z], r }) in one of two poses, along the patient's long axis (`down`: the unit
   vector toward the feet, in the room). The volume's thighs end 23 cm below the hips (a third of
   the femur: build_cap_thighs.py), the knee KNEE_RUN further on:
     'block'   the hips and knees flexed over the knee block (blockZ: the block's near face)
     'holder'  straight along the table, the feet up and turned in against the foot holder */
const SKIN = () => new THREE.MeshStandardMaterial({ color: 0xe2b496, roughness: 0.7, emissive: 0x5a3a28, transparent: true, opacity: 0.62 });
/* One smooth limb through the places given, { p, r } from its near end to its far one, both ends closed. */
function limbThrough(at, mat) {
  const n = at.length - 1, len = [0]; for (let i = 1; i <= n; i++) len.push(len[i - 1] + at[i].p.distanceTo(at[i - 1].p));
  const radius = table(at.map((q, i) => [len[i] / len[n], q.r])), cap = (t) => Math.min(1, Math.sqrt(1 - (1 - Math.min(1, t / 0.035)) ** 2) + 0.02, Math.sqrt(1 - (1 - Math.min(1, (1 - t) / 0.035)) ** 2) + 0.02);
  return new THREE.Mesh(tube(at.map((q) => q.p.toArray()), (t) => radius(t)[0] * cap(t), { nu: 28, nv: 64 }), mat);
}
// the thigh from the volume's cut end, the knee, the calf (fullest a third of the way down), the ankle
const leg = (P, r, knee, ankle, mat) => { const m = (a, b, t) => a.clone().lerp(b, t); return limbThrough([{ p: P, r }, { p: m(P, knee, 0.5), r: r * 0.55 + 3.4 }, { p: knee, r: 6 }, { p: m(knee, ankle, 0.3), r: 6.1 }, { p: m(knee, ankle, 0.72), r: 4.5 }, { p: ankle, r: 3.8 }], mat); };
// a foot from under the heel to the toes: broadest at the ball, thinning to the toes (its thickness along `d`)
const FOOT = table([[0, 2.6, 2.6], [0.1, 3.5, 4.4], [0.35, 3.6, 4.2], [0.68, 4.7, 2.7], [0.9, 4.2, 1.7], [1, 2.2, 0.8]]);
const foot = (heel, toe, d, mat) => { const m = (t) => heel.clone().lerp(toe, t).toArray(); return new THREE.Mesh(tube([m(-0.14), m(0.3), m(0.7), m(1.08)], (t) => FOOT(t), { nu: 28, nv: 40, up: d.toArray() }), mat); };
const KNEE_RUN = 21;                     // cm from the stump to the knee, the leg straight
export function buildLegs(stumps, pose, down, opts = {}) {
  const mat = SKIN();
  const g = new THREE.Group();
  const d = new THREE.Vector3(...down).setY(0).normalize();
  const side = new THREE.Vector3(-d.z, 0, d.x);                    // across the patient
  const mid = new THREE.Vector3(...stumps.reduce((m, q) => m.map((v, k) => v + q.p[k] / stumps.length), [0, 0, 0]));
  for (const st of stumps) {
    const P = new THREE.Vector3(...st.p), r = st.r;
    const s = Math.sign(side.dot(P.clone().sub(mid))) || 1;       // which side of the patient's midline
    if (pose === 'block') {
      // the thigh rises from the stump to the knee over the block's near edge; the calf lies
      // along the block's top; the foot hangs past its far edge
      const knee = P.clone().addScaledVector(d, opts.kneeRun ?? 12).setY(BLOCK.H + 6.5);
      const ankle = knee.clone().addScaledVector(d, 38).setY(BLOCK.H + 5);
      const toe = ankle.clone().addScaledVector(d, 6).setY(BLOCK.H + 18);
      g.add(leg(P, r, knee, ankle, mat), foot(ankle.clone().addScaledVector(d, 1).setY(BLOCK.H + 3), toe, d, mat));
    } else {
      // straight along the table; at the holder (opts.holderAt: its base's centre, room cm) each
      // foot stands up from its heel and leans in, its inner edge flat on the triangle's side
      const out = side.clone().multiplyScalar(s);                   // away from the midline
      if (!opts.holderAt) {
        // no holder: the feet up, falling a little outward as they do at rest
        const knee = P.clone().addScaledVector(d, KNEE_RUN).setY(6.3);
        const ankle = knee.clone().addScaledVector(d, 40).setY(4.2);
        const heel = ankle.clone().addScaledVector(d, 3).setY(3.2);
        const toe = heel.clone().add(new THREE.Vector3(0, 19, 0).addScaledVector(out, 7));
        g.add(leg(P, r, knee, ankle, mat), foot(heel, toe, d, mat));
        continue;
      }
      const at = new THREE.Vector3(...opts.holderAt).setY(0);
      const lean = HOLDER_LEAN, FOOT_R = 4;
      // the side's outward normal, and the foot's long axis up along it
      const nrm = out.clone().multiplyScalar(Math.cos(lean)).add(new THREE.Vector3(0, Math.sin(lean), 0));
      const up = new THREE.Vector3(0, Math.cos(lean), 0).addScaledVector(out, -Math.sin(lean));
      const heel = at.clone().addScaledVector(out, HOLDER.W / 2).addScaledVector(nrm, FOOT_R).setY(FOOT_R);
      const ankle = heel.clone().addScaledVector(d, -5).setY(4.4);
      const knee = P.clone().addScaledVector(d, KNEE_RUN).setY(6.3);
      knee.addScaledVector(out, out.dot(ankle.clone().sub(knee)) * 0.4);
      g.add(leg(P, r, knee, ankle, mat), foot(heel, heel.clone().addScaledVector(up, 21), d, mat));
    }
  }
  return g;
}
