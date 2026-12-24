/* ============================================================================
   MAMMOGRAPHY MODE — docs/mammography.md
   The machine: an upright unit with the tube head 65 cm above the receptor, a
   compression paddle between, and the breast phantom clamped in it.

   Two design decisions carry the whole mode:

   COMPRESSION IS GEOMETRY, NOT A WARP. Uniaxial compression is modelled as an
   affine scale along the machine's compression axis (volume-conserving: c along
   the axis, 1/sqrt(c) laterally). The SAME transform drives the 3D mesh (the
   animation ML asked for) and the raycast (rays are pulled through the inverse
   affine, path lengths corrected by one factor per ray) — one mechanism, two
   consumers, exactly like the fluoro isocentre. MLO composes a pose rotation
   into the same affine, which is the physical truth of the view: the anatomy
   turns, the machine still compresses along its own axis.

   THE PROJECTOR OWNS ITS mu TABLE. The house HU-based mu model clamps below
   20 keV and gives fat/glandular a constant ratio at every energy — which would
   erase the one lesson mammography exists to teach. So the mammographic tissues
   carry their own low-energy table (ICRU-44-flavoured, log-interpolated), and
   the gland/fat ratio falls from ~1.5 at 17 keV to ~1.2 at 40 as it must.
   The shared muOverBins stays pristine for every other mode.
   ============================================================================ */

import { VoxelPhantom } from './core/voxelPhantom.js';
import { dockConsole } from './core/paneDock.js';
import { agdMGy, relativeOutput } from './core/mammoDose.js';
import { during } from './loading.js';
import { patientFor, POS_DEFAULT, ROLL_DEG, edgeLossCm, imfGapCm, nippleTiltDeg, mloMuscleDepthCm,
  mloPecLossCm, mloPecDrapeCm, ccMuscleDepthCm, measureView, judgeView, GRADE_NAME, TH } from './core/mammoPosition.js';

let ctx = null, M = null;
const $ = (id) => document.getElementById(id);

const SID = 65;          // source to receptor, cm
const H0 = 7.2;          // the phantom's uncompressed height, cm (model z extent)
const PLATE_Y = 0;       // receptor top in the rig's local frame

/* ---- low-energy attenuation, cm^-1 (ICRU-44-flavoured anchors) ------------
   Rows are log-interpolated in energy. Calcification is a hydroxyapatite-rich
   speck, not solid bone — dense enough that a 0.4 mm speck marks the film. */
const MU_E = [15, 17.5, 20, 25, 30, 40];
const MU_LOW = {
  2:  [1.05, 0.72, 0.53, 0.36, 0.28, 0.22],     // Fat
  53: [1.62, 1.09, 0.79, 0.50, 0.37, 0.27],     // Glandular
  23: [1.72, 1.16, 0.84, 0.54, 0.39, 0.28],     // Skin
  7:  [1.68, 1.13, 0.82, 0.53, 0.38, 0.27],     // Muscle
  10: [1.66, 1.12, 0.81, 0.52, 0.38, 0.27],     // Soft tissue (fibres + spiculated mass)
  21: [30.0, 20.0, 13.7, 7.3, 4.4, 2.0],        // Calcification
  3:  [1.67, 1.12, 0.81, 0.52, 0.38, 0.27],     // Water
  28: [1.99, 1.34, 0.97, 0.62, 0.45, 0.32],     // Acrylic (PMMA, rho 1.19) — the QC slab
};
const MAMMO_SUBJECTS = ['breast', 'breastdense', 'acrphantom'];
function muAt(id, keV) {
  const row = MU_LOW[id];
  if (!row) return 0;
  const e = Math.min(Math.max(keV, MU_E[0]), MU_E[MU_E.length - 1]);
  let i = 0;
  while (i + 2 < MU_E.length && MU_E[i + 1] < e) i++;
  const f = (Math.log(e) - Math.log(MU_E[i])) / (Math.log(MU_E[i + 1]) - Math.log(MU_E[i]));
  return Math.exp(Math.log(row[i]) + f * (Math.log(row[i + 1]) - Math.log(row[i])));
}

/* ---- the beam: 3 spectral bins per target/filter --------------------------
   Mo targets put most of the useful beam in the 17.5 / 19.6 keV characteristic
   lines once the kV can excite them; the Rh filter hardens the pack; a W/Rh
   beam is bremsstrahlung shaped by the Rh K-edge — hardest of the three. */
function beamBins(tf, kv) {
  if (tf === 'wrh') {
    return { E: [0.52 * kv, 0.68 * kv, 0.84 * kv], w: [0.28, 0.46, 0.26] };
  }
  const line1 = kv > 19 ? 17.5 : 0.66 * kv;
  const line2 = kv > 21 ? 19.6 : 0.80 * kv;
  if (tf === 'morh') return { E: [0.58 * kv, line1, line2 + 0.6], w: [0.20, 0.42, 0.38] };
  return { E: [0.58 * kv, line1, line2], w: [0.32, 0.45, 0.23] };        // mo/mo
}

/* ---- the cases: pathology injected, not baked ------------------------------
   The phantoms carry parenchyma only (see build_breast.py). Each case seeds a
   list of spheres in ANATOMY space and every ray adds their chords, which buys
   three things a baked finding cannot: cases the learner has NOT seen, NORMAL
   cases with nothing planted (being willing to call normal is half the skill),
   and specks that stay sub-voxel — 0.4 mm baked into a 0.4 mm grid aliases.

   Sub-pixel objects need care: a single ray through a speck's centre overstates
   it and a ray beside it misses entirely. Each finding is intersected at
   r_eff = max(r, 0.6 px) with its chord scaled by (r/r_eff)^3, which conserves
   the integral of chord over area — the mean attenuation a pixel integrates. */
const CASE_RECIPE = {
  demo: ['specks', 'mass', 'spic'],
  A: ['spic'], B: [], C: ['specks'], D: ['mass', 'specks'], E: [],
};
const CASE_IDS = Object.keys(CASE_RECIPE);
function rngFor(id) {                       // deterministic per case
  let s = 1013904223;
  for (let i = 0; i < id.length; i++) s = (s * 1103515245 + id.charCodeAt(i) * 7919) & 0x7fffffff;
  return () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x7fffffff; };
}
function caseFindings() {
  const S = ctx.S, vm = S.voxelModel;
  if (!vm || S.subject === 'acrphantom') return { finds: [], key: 'QC phantom — the inserts ARE the test.' };
  const ex = vm.extentMM[0] / 10, ey = vm.extentMM[1] / 10, ez = vm.extentMM[2] / 10;
  // the mound's own geometry, derived from the volume so a rebuild stays honest
  const C = [ex / 2, 0, ez / 2], A = [ex * 0.425, ey * 0.907, ez * 0.458];
  const id = M.caseId || 'demo';
  const rnd = rngFor(id);
  const place = () => {                     // a point well inside the parenchyma
    const u = 0.30 + 0.42 * rnd(), th = rnd() * 2 * Math.PI;
    return [C[0] + Math.cos(th) * u * A[0], (0.28 + 0.34 * rnd()) * A[1],
            C[2] + Math.sin(th) * u * A[2] * 0.85];
  };
  const finds = [], notes = [];
  const where = (p) => `${p[2] > C[2] ? 'upper' : 'lower'} ${p[0] > C[0] ? 'outer' : 'inner'} quadrant`
    + `, ${p[1] < 0.45 * A[1] ? 'posterior' : 'anterior'} half`;
  for (const kind of CASE_RECIPE[id] || []) {
    const p = place();
    if (kind === 'specks') {
      for (let i = 0; i < 13; i++) {
        const v = [rnd() - 0.5, rnd() - 0.5, rnd() - 0.5];
        const L = Math.hypot(v[0], v[1], v[2]) || 1, s = 0.44 * Math.cbrt(rnd()) / L;
        finds.push({ x: p[0] + v[0] * s, y: p[1] + v[1] * s, z: p[2] + v[2] * s,
                     r: 0.016 + 0.009 * rnd(), m: 21 });
      }
      notes.push(`a microcalcification cluster (~9 mm, 13 specks) — ${where(p)}`);
    } else if (kind === 'mass') {
      finds.push({ x: p[0], y: p[1], z: p[2], r: 0.42 + 0.12 * rnd(), m: 10 });
      notes.push(`a circumscribed mass (~9 mm) — ${where(p)}`);
    } else if (kind === 'spic') {
      const r0 = 0.40 + 0.10 * rnd();
      finds.push({ x: p[0], y: p[1], z: p[2], r: r0, m: 10 });
      for (let i = 0; i < 11; i++) {          // radiating strands, as beads
        const v = [rnd() - 0.5, rnd() - 0.5, rnd() - 0.5];
        const L = Math.hypot(v[0], v[1], v[2]) || 1;
        for (let t = 1; t <= 5; t++) {
          const d = r0 + t * 0.17;
          finds.push({ x: p[0] + v[0] / L * d, y: p[1] + v[1] / L * d, z: p[2] + v[2] / L * d,
                       r: 0.05, m: 10 });
        }
      }
      notes.push(`a SPICULATED mass (~8 mm core with radiating strands) — ${where(p)}`);
    }
  }
  const key = notes.length ? `Case ${id.toUpperCase()}: ` + notes.join('; ') + '.'
                           : `Case ${id.toUpperCase()}: NORMAL — nothing was planted.`;
  return { finds, key };
}

/* ---- rig ------------------------------------------------------------------ */
let rig = null, gantry = null, paddle = null, breastMesh = null, tubeHead = null;
let magStand = null, acrSlab = null;
let compCur = 1.0;            // animated compression factor (drive lerps toward M.comp)
let breastBase = null;        // the mesh's uncompressed local pose

function buildRig() {
  const { THREE, three } = ctx;
  rig = new THREE.Group();
  const grey = (c, r = 0.8) => new THREE.MeshStandardMaterial({ color: c, roughness: r });
  // floor column
  const col = new THREE.Mesh(new THREE.BoxGeometry(16, 190, 24), grey(0x8f99a2));
  col.position.set(0, 95 - 110, -16);
  rig.add(col);
  // the gantry: everything that turns for the view angle, pivoted at the breast centre
  gantry = new THREE.Group();
  rig.add(gantry);
  // Everything meets at the FRONT line z = 16 — the chest-wall edge where the patient
  // stands: the plate's front edge, the paddle's front edge with its raised lip, and
  // the clamped breast's chest wall are flush there, as on the real unit.
  // tube head, SID above the receptor, centred over the breast
  tubeHead = new THREE.Mesh(new THREE.BoxGeometry(24, 14, 20), grey(0xb7bfc7));
  tubeHead.position.set(0, SID - H0 / 2, 8);
  gantry.add(tubeHead);
  const snout = new THREE.Mesh(new THREE.CylinderGeometry(4.5, 6.5, 7, 18), grey(0x6d7780));
  snout.position.set(0, SID - H0 / 2 - 10, 11);
  gantry.add(snout);
  // support platform: receptor housing the breast rests on (front edge at z = 16)
  const plate = new THREE.Mesh(new THREE.BoxGeometry(30, 4, 28), grey(0x9aa4ad, 0.6));
  plate.position.set(0, -H0 / 2 - 2, 2);
  gantry.add(plate);
  // compression paddle: clear acrylic, the moving part (front edge at z = 16)
  paddle = new THREE.Mesh(new THREE.BoxGeometry(26, 0.8, 24),
    new THREE.MeshStandardMaterial({ color: 0xbfe4ee, transparent: true, opacity: 0.32,
      roughness: 0.15, side: THREE.DoubleSide }));
  paddle.position.set(0, H0 / 2 + 0.4, 4);
  gantry.add(paddle);
  // (its raised lip, standing on it: part of the paddle, so it goes down with it)
  const lip = new THREE.Mesh(new THREE.BoxGeometry(26, 2.9, 0.8), paddle.material);
  lip.position.set(0, 0.41 + 1.45, 11.6);
  paddle.add(lip);
  // the room's exam lamp is off in this mode; the unit carries its own soft light so
  // the machine and the clamped breast read as more than ambient silhouettes
  // the magnification stand: a platform that raises the subject off the receptor
  magStand = new THREE.Mesh(new THREE.BoxGeometry(24, SID * (1 - 1 / 1.8), 20), grey(0x87919a));
  magStand.position.set(0, -H0 / 2 - 4 + SID * (1 - 1 / 1.8) / 2, 6);
  magStand.visible = false;
  gantry.add(magStand);
  // the QC slab's own display body (the breast mesh stands aside when it is clamped)
  acrSlab = new THREE.Mesh(new THREE.BoxGeometry(10.4, 4.4, 10.4),
    new THREE.MeshStandardMaterial({ color: 0x9fb6a8, transparent: true, opacity: 0.5,
      roughness: 0.3 }));
  acrSlab.visible = false;
  gantry.add(acrSlab);
  const lamp = new THREE.PointLight(0xfff1e0, 2800, 400, 1.8);
  lamp.position.set(26, 46, 50);
  rig.add(lamp);
  const fill = new THREE.DirectionalLight(0xcfdbe4, 0.55);
  fill.position.set(-30, 20, 30);
  rig.add(fill);
  rig.visible = false;
  three.handGroup.parent.add(rig);
}

/* The rig owns a PRIVATE copy of the breast mesh (the OEK pattern): the x-ray room
   re-poses its shared subject meshes on every sync, and adopting one meant fighting a
   per-frame placement (which was applying a scale of -0.1 — a point inversion — over
   anything set here). A 2.4 MB GLB loaded once is far cheaper than that fight. */
let meshLoading = false;
function ensureBreastMesh() {
  if (breastMesh || meshLoading || !ctx.loadModelUrl) return;
  meshLoading = true;
  during('Loading the patient', ctx.loadModelUrl(ctx.baseUrl + 'models/breast/breast.glb')).then((g) => {
    g.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = false; o.receiveShadow = false;
        if (!o.geometry.attributes.normal) o.geometry.computeVertexNormals();
        const ms = Array.isArray(o.material) ? o.material : [o.material];
        for (const m of ms) if (m) {
          m.color.setHex(0xd8a07a); m.metalness = 0; m.roughness = 0.75; m.needsUpdate = true;
        }
      }
    });
    // model axes: x lateral, y chest-wall->nipple, z inferior->superior (GLB vertices in
    // mm about the volume centre). Stand z up; the PATIENT stands at the front of the
    // machine, so the chest wall lies along the plate's front edge and the nipple points
    // toward the gantry — exactly as a breast is placed. mm -> cm is the base scale.
    g.rotation.set(-Math.PI / 2, 0, 0);
    breastBase = { s: 0.1, z: 11.5 };      // chest wall flush with the front line z = 16
    g.position.set(0, 0, breastBase.z);
    breastMesh = g;
    gantry.add(g);
    applyCompression();
  }).catch(() => { meshLoading = false; });
}

/* Compression drive: the paddle and the breast animate toward the target. TIME-based
   (exponential toward the target with a fixed time constant), not per-tick — a
   background tab throttles setInterval to ~1 Hz, and a drive that crawls when the tab
   loses focus would leave an exposure firing mid-descent. */
let driveTimer = null, driveAt = 0;
const DRIVE_TAU = 0.28;                 // seconds to ~63 % of the remaining travel
function driveTick() {
  const now = performance.now() / 1000;
  const dt = Math.min(now - driveAt, 2);
  driveAt = now;
  const target = M.comp;
  if (Math.abs(target - compCur) < 0.003) { compCur = target; clearInterval(driveTimer); driveTimer = null; }
  else compCur = target + (compCur - target) * Math.exp(-dt / DRIVE_TAU);
  applyCompression();
  renderReadouts();
}
function startDrive() {
  if (!driveTimer) { driveAt = performance.now() / 1000; driveTimer = setInterval(driveTick, 40); }
}
function applyCompression() {
  const acr = ctx && ctx.S.subject === 'acrphantom';
  const c = acr ? 1 : compCur, lat = 1 / Math.sqrt(c);
  const h = subjectH();
  const lift = M && M.mag ? SID * (1 - 1 / 1.8) : 0;
  const base = -H0 / 2 + lift;               // the subject's resting plane (receptor or stand)
  if (paddle) paddle.position.y = base + h * c + 0.4;
  if (magStand) magStand.visible = !!(M && M.mag);
  if (breastMesh && breastBase) {
    breastMesh.visible = !acr && ctx.S.mode === 'mammo';
    const s = breastBase.s;
    breastMesh.scale.set(s * lat, s * lat, s * c);
    breastMesh.position.y = base + (h * c) / 2;
    // tissue not pulled forward stays on the patient's side of the plate's front edge
    breastMesh.position.z = breastBase.z + lossNow() * lat;
  }
  if (acrSlab) {
    acrSlab.visible = acr && ctx.S.mode === 'mammo';
    acrSlab.position.set(0, base + 2.2, 11);
  }
}
/* The paddle force: soft tissue stiffens as it flattens. Calibrated so a typical
   compression (c ~ 0.62, ~4.5 cm) reads ~110 N — the number a tech actually uses.
   The QC slab is rigid: the paddle just parks, and the readout says so. */
function forceN() {
  if (ctx && ctx.S.subject === 'acrphantom') return 0;
  const s = 1 - compCur; return Math.round(420 * s * s + 90 * s);
}
function thicknessMM() {
  const acr = ctx && ctx.S.subject === 'acrphantom';
  return Math.round(subjectH() * (acr ? 1 : compCur) * 10);
}

/* ---- positioning: the tissue each view brings onto the receptor ------------
   core/mammoPosition.js holds the model and the judge; this is where it becomes anatomy.
   Two things in the phantom depend on how the breast was placed, and the mode builds them
   into a PRIVATE copy of the volume — the shipped phantom, and every other room's view of
   it, stay untouched:
     - the pectoral muscle: the baked chest-wall slab gives way to the muscle THIS view
       brings in (the MLO's wedge, oriented with the patient's own muscle; the CC's sheet);
     - the nipple: re-stamped where the patient's tilt and the roll leave it, under its own
       label (soft tissue, id 10 — never otherwise in a breast volume) so the image can find
       it, which is how "in profile" is read off the film rather than off the slider.
   The third, the posterior tissue left behind the receptor's edge, is a per-ray shift in
   the projector, not a stamp. One 15 MB copy, rebuilt only when the subject changes; the
   muscle when the view or the patient does; the nipple's few hundred voxels every shot. */
const FAT = 2, GLAND = 53, SKIN = 23, MUSCLE = 7, AIR = 0, NIP = 10;
const D2R = Math.PI / 180;
let posVol = null;
// the mound's geometry from the volume, as caseFindings derives it (mm)
function moundOf(vm) {
  const ex = vm.extentMM[0], ey = vm.extentMM[1], ez = vm.extentMM[2];
  return { cx: ex / 2, cz: ez / 2, ax: ex * 0.425, ay: ey * 0.907, az: ez * 0.458 };
}
export function positionedData(vm, view, pat, tiltDeg, angleDeg, pos) {
  const [nx, ny, nz] = vm.dims;
  const s = vm.extentMM[0] / nx;                     // mm per voxel (build: index x spacing)
  const g = moundOf(vm);
  const r2 = (x, y, z) => ((x * s - g.cx) / g.ax) ** 2 + (y * s / g.ay) ** 2 + ((z * s - g.cz) / g.az) ** 2;
  if (!posVol || posVol.src !== vm.data) {
    const base = new Uint8Array(vm.data);
    // the baked slab out: each muscle voxel takes the tissue mirrored in front of the slab's
    // face (build_breast.py: y < 9 - 0.06 (z - cz) mm), so the parenchyma runs on to the wall
    const yMax = Math.min(ny, Math.ceil(13 / s));
    for (let z = 0; z < nz; z++) {
      const slab = (9 - 0.06 * (z * s - g.cz)) / s;
      for (let y = 0; y < yMax; y++) {
        const row = nx * (y + ny * z), row2 = nx * (Math.min(ny - 1, Math.round(2 * slab - y)) + ny * z);
        for (let x = 0; x < nx; x++) if (base[row + x] === MUSCLE) {
          const m = vm.data[row2 + x];
          base[row + x] = m === FAT || m === GLAND ? m : FAT;
        }
      }
    }
    // the baked nipple off — it is re-stamped per view — and the apex's skin closed over it
    // (the bump was part of the body the skin was eroded from, so the apex under it is fat)
    const bx = Math.ceil(6 / s);
    for (let z = Math.round(g.cz / s) - bx; z <= Math.round(g.cz / s) + bx; z++)
      for (let y = Math.round(g.ay / s) - 2 * bx; y < ny; y++)
        for (let x = Math.round(g.cx / s) - bx; x <= Math.round(g.cx / s) + bx; x++) {
          if (((x * s - g.cx) ** 2 + ((y * s - g.ay) / 1.4) ** 2 + (z * s - g.cz) ** 2) > 16.5) continue;
          const q = r2(x, y, z), k = x + nx * (y + ny * z);
          if (q > 1) base[k] = AIR; else if (q >= 0.961) base[k] = SKIN;
        }
    posVol = { src: vm.data, base, data: new Uint8Array(base.length), key: '', nip: [] };
  }
  // the MLO's muscle is stamped with its drape laid along the run that clears the edge
  const L0 = view === 'mlo' ? mloPecLossCm({ ...pos, angle: angleDeg }, pat) : 0;
  const B = view === 'mlo' ? mloPecDrapeCm(angleDeg - pat.pecDeg, L0) : 0;
  const P = posVol, key = view === 'mlo' ? ['mlo', pat.pecDeg, L0.toFixed(3), B.toFixed(3)].join('|') : 'cc';
  if (P.key !== key) {
    P.data.set(P.base); P.nip = []; P.key = key;
    const ca = Math.cos(pat.pecDeg * D2R), sa = Math.sin(pat.pecDeg * D2R);
    const yMax = Math.min(ny, Math.ceil((view === 'mlo' ? 32 : 9) / s));
    for (let z = 0; z < nz; z++) for (let y = 0; y < yMax; y++) {
      const row = nx * (y + ny * z), Yc = y * s / 10, Zc = (z * s - g.cz) / 10;
      for (let x = 0; x < nx; x++) {
        const m = P.data[row + x];
        if (m !== FAT && m !== GLAND) continue;
        const Xc = (x * s - g.cx) / 10;
        const d = view === 'mlo' ? mloMuscleDepthCm(Xc * ca + Zc * sa, L0, B) : ccMuscleDepthCm(Xc);
        if (Yc < d) P.data[row + x] = MUSCLE;
      }
    }
  }
  // the nipple: on the skin surface, tilted by tiltDeg toward the source (+) or the receptor
  // (-) in the plane of the AP axis and the beam — out of the image plane, which is the only
  // tilt that takes a nipple out of profile
  for (const k of P.nip) P.data[k] = AIR;
  P.nip = [];
  const bAx = view === 'mlo' ? [-Math.sin(angleDeg * D2R), Math.cos(angleDeg * D2R)] : [0, 1];   // (X, Z)
  const Rb = 1 / Math.hypot(bAx[0] / g.ax, bAx[1] / g.az);
  const ph = tiltDeg * D2R;
  const p = [Rb * Math.sin(ph) * bAx[0], g.ay * Math.cos(ph), Rb * Math.sin(ph) * bAx[1]];
  const n = [p[0] / g.ax ** 2, p[1] / g.ay ** 2, p[2] / g.az ** 2], nl = Math.hypot(...n);
  const q = [g.cx + p[0] + 1.2 * n[0] / nl, p[1] + 1.2 * n[1] / nl, g.cz + p[2] + 1.2 * n[2] / nl];
  const R = 3.6, lo = (v) => Math.max(0, Math.floor((v - R) / s)), hi = (v, N) => Math.min(N - 1, Math.ceil((v + R) / s));
  for (let z = lo(q[2]); z <= hi(q[2], nz); z++) for (let y = lo(q[1]); y <= hi(q[1], ny); y++)
    for (let x = lo(q[0]); x <= hi(q[0], nx); x++) {
      const k = x + nx * (y + ny * z);
      if (P.data[k] !== AIR || (x * s - q[0]) ** 2 + (y * s - q[1]) ** 2 + (z * s - q[2]) ** 2 > R * R) continue;
      P.data[k] = NIP; P.nip.push(k);
    }
  return P.data;
}

/* ---- the projector -----------------------------------------------------------
   Pure: everything it needs comes in `o`, so the node tests cast the real phantom through
   the same code the console does. Returns the detected image, the AEC cell's tally, and —
   when the subject is a positioned breast — the per-pixel maps the judge reads. */
export function castMammo(o) {
  const { vm, data, view, c, E, w, photons0, finds, pos, pat } = o;
  const NX = o.NX || 940, NY = o.NY || 600;
  const ids = [0, 2, 3, 7, 10, 21, 23, 28, 53];
  const mu = {};
  for (const id of ids) mu[id] = E.map((e) => muAt(id, e));
  const muF = mu[2], muS = mu[23];

  // MACHINE frame: x lateral, y AP (chest wall at y=0, nipple +y), z vertical (the
  // beam and compression axis; receptor at z=0). Anatomy -> machine is the affine
  //   p_m = S · R · (p_a − C_a) + C_m
  // with S = diag(1/√c, 1/√c, c) (volume-conserving compression), R the view pose
  // (MLO turns the anatomy about its AP axis), C_a the volume centre and C_m
  // placing the compressed breast on the receptor. Rays are cast in machine space
  // and pulled back through the inverse; ONE chord-ratio per ray converts the
  // traced anatomy path lengths into real centimetres of compressed tissue.
  const lat = 1 / Math.sqrt(c);
  // The MLO's C-arm angle turns the anatomy so the image plane holds the superolateral ->
  // inferomedial axis (the axilla at +x) and the beam runs superomedial -> inferolateral,
  // as a mediolateral oblique's does. It used to turn the other way, which is the LMO.
  const rot = view === 'mlo' ? -o.angleDeg * D2R : 0;
  const cosR = Math.cos(rot), sinR = Math.sin(rot);
  const ex = vm.extentMM[0] / 10, ey = vm.extentMM[1] / 10, ez = vm.extentMM[2] / 10;
  const Ca = [ex / 2, ey / 2, ez / 2];
  // the MAG STAND raises the subject off the receptor: the cone geometry magnifies the
  // projection onto the same fixed detector, and the spot view overfills it — both fall
  // out of the raised base plane with no special cases
  const magLift = o.magLift || 0;
  const Cm = [0, (ey / 2) * lat, magLift + (ez * c) / 2];
  const hM = ez * c;                                    // the paddle gap, machine cm

  // centre at Ca puts the volume's min corner at the anatomy origin, which is the
  // frame toAnat() produces
  const ph = new VoxelPhantom({ dims: vm.dims, vs: vm.vs, data }, Ca);

  // machine point -> anatomy point: subtract Cm, unscale, unrotate, add Ca
  const toAnat = (pm) => {
    let x = (pm[0] - Cm[0]) / lat, y = (pm[1] - Cm[1]) / lat, z = (pm[2] - Cm[2]) / c;
    if (rot) { const x2 = cosR * x + sinR * z, z2 = -sinR * x + cosR * z; x = x2; z = z2; }
    return [x + Ca[0], y + Ca[1], z + Ca[2]];
  };

  // detector grid: chest wall along the top row, nipple toward the bottom. The field is
  // the RECEPTOR's, fixed — compression visibly spreads the breast across it, which is
  // half of what the image has to show. Row 0 IS the receptor's chest-wall edge: the rows
  // that used to sit behind it imaged tissue no detector could have seen.
  // 0.245 mm pixels. Mammography's defining feature is RESOLUTION — real detectors run
  // 50-100 µm — and at the 0.49 mm this started with, a 0.4 mm microcalcification was
  // smaller than the pixel that had to show it, which is a detector no unit would ship.
  // 564 k rays costs about a second for a single shot; the modality takes longer.
  const fovX = 23.0, fovY = 14.6;
  const img = new Float32Array(NX * NY);
  const src = [0, 0.5, SID];                            // over the chest-wall edge, as built
  let seed = (o.seed || (Math.random() * 1e9)) | 0;
  const rand = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };

  // ---- positioning: per column, the posterior tissue left behind the receptor's edge ----
  // Each column's anatomy is shifted by that much along the AP axis, so it never reaches the
  // detector: a shift per ray, not a clip, because the rays run all but parallel to the edge.
  const loss = new Float32Array(NX);
  if (pos) for (let i = 0; i < NX; i++) loss[i] = edgeLossCm(view, pos, pat, ((i + 0.5) / NX - 0.5) * fovX / lat);
  // the upper abdomen below the fold (MLO): a block of fat, skin-edged, filling the paddle gap
  // beyond the line x = xApex - k·y. xApex is the breast's inferior contour at the chest-wall
  // edge less the fold's gap: lifted, the abdomen stands clear; sagging, it overlaps.
  let xApex = -Infinity;
  const kAb = 0.9;
  if (pos && view === 'mlo' && !magLift) {
    const g = moundOf(vm), al = o.angleDeg * D2R;
    const Rw = Math.hypot(g.ax * Math.cos(al), g.az * Math.sin(al)) / 10, ay = g.ay / 10;
    let u = -Rw;
    for (let it = 0; it < 3; it++) {
      const y0 = Math.min(ay * 0.99, edgeLossCm(view, pos, pat, u));
      u = -Rw * Math.sqrt(1 - (y0 / ay) ** 2);
    }
    xApex = u * lat * SID / (SID - hM / 2) - imfGapCm(pos);
  }
  const maps = pos ? { breast: new Float32Array(NX * NY), muscle: new Float32Array(NX * NY),
    nipple: new Float32Array(NX * NY), abdomen: view === 'mlo' ? new Float32Array(NX * NY) : null } : null;

  // ---- the case's findings, flattened for the march --------------------------
  const nf = finds.length;
  const fx = new Float64Array(nf), fy = new Float64Array(nf), fz = new Float64Array(nf);
  const fr2 = new Float64Array(nf), fw = new Float64Array(nf);
  const fd = [new Float64Array(nf), new Float64Array(nf), new Float64Array(nf)];
  const pxCm = fovX / NX;                       // detector pixel, cm (object plane ~ same)
  let bx = 0, by = 0, bz = 0, br = 0;
  if (nf) {
    for (const f of finds) { bx += f.x; by += f.y; bz += f.z; }
    bx /= nf; by /= nf; bz /= nf;
    finds.forEach((f, i) => {
      const rEff = Math.max(f.r, 0.6 * pxCm);
      fx[i] = f.x; fy[i] = f.y; fz[i] = f.z;
      fr2[i] = rEff * rEff;
      fw[i] = Math.pow(f.r / rEff, 3);          // conserve integral(chord dA) = volume
      for (let b = 0; b < 3; b++) fd[b][i] = muAt(f.m, E[b]) - muAt(2, E[b]);   // displaces fat
      br = Math.max(br, Math.hypot(f.x - bx, f.y - by, f.z - bz) + rEff);
    });
  }
  const fA = [0, 0, 0];
  let aecSum = 0, aecCnt = 0;
  const s0 = toAnat(src);
  const a0 = [0, 0, 0];
  for (let j = 0; j < NY; j++) {
    const py = (j + 0.5) / NY * fovY;
    for (let i = 0; i < NX; i++) {
      const px = ((i + 0.5) / NX - 0.5) * fovX;
      const pix = [px, py, 0];
      const a1 = toAnat(pix);
      a0[0] = s0[0]; a0[1] = s0[1] + loss[i]; a0[2] = s0[2];
      let dx = a1[0] - s0[0], dy = a1[1] - s0[1], dz = a1[2] - s0[2];
      const alen = Math.hypot(dx, dy, dz);
      dx /= alen; dy /= alen; dz /= alen;
      const mlen = Math.hypot(pix[0] - src[0], pix[1] - src[1], pix[2] - src[2]);
      const scaleL = mlen / alen;                       // machine cm per anatomy cm, this ray
      const L = ph.trace(a0, [dx, dy, dz]);
      // the case's findings ride the same ray, in the same anatomy frame, so
      // compression and the view angle carry them for free. One bounding-sphere
      // test rejects the ~97 % of rays that miss everything.
      fA[0] = fA[1] = fA[2] = 0;
      if (nf) {
        const ox = a0[0] - bx, oy = a0[1] - by, oz = a0[2] - bz;
        const bb = -(ox * dx + oy * dy + oz * dz);
        const dd = ox * ox + oy * oy + oz * oz - bb * bb;
        if (dd < br * br) {
          for (let k = 0; k < nf; k++) {
            const qx = a0[0] - fx[k], qy = a0[1] - fy[k], qz = a0[2] - fz[k];
            const h = -(qx * dx + qy * dy + qz * dz);
            const disc = fr2[k] - (qx * qx + qy * qy + qz * qz - h * h);
            if (disc <= 0) continue;
            const chord = 2 * Math.sqrt(disc) * scaleL * fw[k];
            fA[0] += chord * fd[0][k]; fA[1] += chord * fd[1][k]; fA[2] += chord * fd[2][k];
          }
        }
      }
      let tis = 0;
      if (maps) {
        for (const id of ids) if (id && id !== NIP && L[id] > 0) tis += L[id];
        tis *= scaleL;
        const k = j * NX + i;
        maps.breast[k] = tis; maps.muscle[k] = L[MUSCLE] * scaleL; maps.nipple[k] = L[NIP] * scaleL;
      }
      // the abdomen: fat through the paddle gap where the ray misses the breast, a fold of it
      // (taking part of the gap) where the two overlap, and a skin edge along its contour
      let abF = 0, abS = 0;
      if (px < xApex - kAb * py) {
        abF = tis > TH.tissue ? 0.4 * hM : hM;
        if ((xApex - kAb * py - px) / Math.hypot(1, kAb) < 0.12) abS = 0.5 * hM;
        maps.abdomen[j * NX + i] = abF + abS;
      }
      let T = 0;
      for (let b = 0; b < 3; b++) {
        let A = fA[b] + abF * muF[b] + abS * muS[b];
        for (const id of ids) { const l = L[id]; if (l > 0) A += l * scaleL * mu[id][b]; }
        T += w[b] * Math.exp(-A);
      }
      const lam = photons0 * T;
      const det = lam > 30 ? Math.max(0, lam + Math.sqrt(lam) * (Math.sqrt(-2 * Math.log(rand() + 1e-12)) * Math.cos(6.283 * rand())))
                           : lam;
      img[j * NX + i] = det;
      // AEC cell: a band over the fibroglandular disc, forward of the chest wall. It rides with
      // the tissue — the technologist sets the sensor under the gland, wherever the placement
      // left it — or a breast pulled short would be metered on its thin anterior third
      const jA = j + loss[i] * lat / fovY * NY + 0.02 * NY;   // + where row 0 used to sit
      if (jA > NY * 0.25 && jA < NY * 0.55 && i > NX * 0.35 && i < NX * 0.65 && T < 0.55) {
        aecSum += T; aecCnt++;
      }
    }
  }
  return { img, NX, NY, fovX, fovY, aecSum, aecCnt, maps, lat };
}

/* ---- the exposure --------------------------------------------------------- */
function expose() {
  const S = ctx.S, vm = S.voxelModel;
  if (!vm || !MAMMO_SUBJECTS.includes(S.subject) || !vm.data) { setStatus('Loading the subject…'); return; }
  const t0 = performance.now();
  const { E, w } = beamBins(M.tf, M.kv);
  // the QC slab is rigid: the paddle parks against it and compression does nothing
  const rigid = S.subject === 'acrphantom';
  const c = rigid ? 1 : compCur;
  // Detected photons per pixel per mAs behind no tissue. 900 puts the detected count
  // behind tissue in the thousands — mammography is a HIGH-SNR modality (that is what
  // lets a wax mass at 2 % subject contrast be scored on the QC slab); the AEC target
  // scales with it, so the mAs and AGD calibrations are untouched. The tube's output per mAs
  // (target/filter and kV) multiplies it, exactly as it multiplies the dose.
  const out = relativeOutput(M.tf, M.kv);
  const pos = rigid ? null : M.pos[M.view], pat = patientFor(M.caseId);
  const angleDeg = M.pos.mlo.angle;
  const data = pos ? positionedData(vm, M.view, pat, nippleTiltDeg(M.view, pos, pat), angleDeg, pos) : vm.data;
  const r = castMammo({ vm, data, view: M.view, angleDeg, c, E, w, photons0: 900 * M.mas * out,
    magLift: M.mag ? SID * (1 - 1 / 1.8) : 0, finds: caseFindings().finds, pos, pat, seed: M.fixedSeed });
  const { img, NX, NY } = r;
  if (typeof window !== 'undefined') window.__mammoImg = { img, NX, NY, c, lat: r.lat, maps: r.maps };
  // AEC: one-shot re-scale of mAs so the metered cell lands on target — the real AEC
  // integrates during the exposure; the arithmetic is the same
  if (M.aec && r.aecCnt > 50) {
    const tMean = r.aecSum / r.aecCnt;
    const want = 4000;  // target detected photons/px behind the gland — SNR ~60, and the
                        // mAs it implies lands the AGD where a screening view really sits
    const newMas = Math.min(400, Math.max(4, want / (900 * out * tMean)));
    const f = newMas / M.mas;
    for (let k = 0; k < img.length; k++) img[k] *= f;
    M.mas = Math.round(newMas * 10) / 10;
  }
  dose();                // before the film is annotated, or its corner shows the last exposure's dose
  evaluate(r);
  drawMammo(img, NX, NY);
  renderReadouts();
  setStatus(`Exposed — ${(performance.now() - t0).toFixed(0)} ms · ${M.view.toUpperCase()} · `
    + `${{ momo: 'Mo/Mo', morh: 'Mo/Rh', wrh: 'W/Rh' }[M.tf]} ${M.kv} kV · ${M.mas} mAs`);
}

/* Average glandular dose by the Dance method (core/mammoDose.js): incident kerma x g(thickness,
   HVL) x s(target/filter). Still ~1.5 mGy at Mo/Mo 28 kV / 60 mAs / 45 mm, but the target/filter
   now counts — it used to be one fitted line in mAs, kV and thickness, so Mo/Mo and W/Rh at the
   same settings reported the same dose. */
function dose() {
  // the thickness the image used: a rigid QC slab does not compress (thicknessMM), so the paddle
  // drive must not thin it for the dose either — it used to, and the AGD moved with the slider
  const thkCm = thicknessMM() / 10;
  // the mag stand halves the source-to-skin distance-ish: entrance kerma scales with
  // the inverse square, which is the dose cost every spot view pays
  const magF = M.mag ? 1.8 * 1.8 : 1;
  const d = agdMGy({ tf: M.tf, kv: M.kv, mas: M.mas, tCm: thkCm, magF });
  M.agdMGy = d.agd; M.hvlMm = d.hvl; M.entranceMGy = d.K;
}
// the clamped subject's uncompressed height, cm (slab and breast differ)
function subjectH() {
  const vm = ctx && ctx.S.voxelModel;
  return vm && MAMMO_SUBJECTS.includes(ctx.S.subject) ? vm.extentMM[2] / 10 : H0;
}

function drawMammo(img, nx, ny) {
  const film = $('film'); if (!film) return;
  if (film.width !== 330) { film.width = 330; film.height = 440; }
  // log-attenuation display, dense = white (the radiograph convention). The window is
  // set from the TISSUE's own percentiles, not the air-to-densest span — normalising
  // against air compressed a QC insert's 2-4 % signal into less than a grey level, and
  // aggressive tissue windowing is exactly what a real mammo viewer does.
  const a = new Float32Array(img.length);
  let mx = 0;
  for (let k = 0; k < img.length; k++) { a[k] = Math.log(1 + Math.max(0, img[k])); if (a[k] > mx) mx = a[k]; }
  const att = new Float32Array(img.length);
  for (let k = 0; k < img.length; k++) att[k] = mx - a[k];     // attenuation, 0 = raw beam
  const tis = [];
  for (let k = 0; k < att.length; k += 7) if (att[k] > 0.12 * mx) tis.push(att[k]);
  tis.sort((p, q) => p - q);
  // median/IQR window: on a breast (wide attenuation range) this spans the anatomy; on a
  // near-uniform QC slab the IQR is the mottle, so insert signals land many sigma above
  // the midpoint and draw as clear marks instead of saturating with everything else
  const med = tis.length ? tis[tis.length >> 1] : mx / 2;
  const iqr = tis.length ? tis[(tis.length * 0.75) | 0] - tis[(tis.length * 0.25) | 0] : 0.1;
  const lo = med - Math.max(2.6 * iqr, 0.03);
  const hi = med + Math.max(4.5 * iqr, 0.06);
  const span = Math.max(hi - lo, 0.06);
  const cv = document.createElement('canvas'); cv.width = nx; cv.height = ny;
  const id = cv.getContext('2d').createImageData(nx, ny);
  for (let k = 0; k < img.length; k++) {
    const v = (att[k] - lo) / span;
    const g = Math.pow(Math.min(1, Math.max(0, v)), 0.85) * 255;
    id.data[k * 4] = id.data[k * 4 + 1] = id.data[k * 4 + 2] = g;
    id.data[k * 4 + 3] = 255;
  }
  cv.getContext('2d').putImageData(id, 0, 0);
  lastCv = cv;
  blitFilm();
  $('noexp')?.style.setProperty('display', 'none');
  const tl = $('fnTL'); if (tl) tl.textContent = `MAMMO ${M.view.toUpperCase()}`;
  const br = $('fnBR'); if (br) br.textContent = `${M.kv} kV · ${M.mas} mAs · HVL ${(M.hvlMm || 0).toFixed(2)} mm Al · AGD ${M.agdMGy.toFixed(2)} mGy`;
}

// the console's monitor: the last film, its overlay on top
function blitFilm() {
  const film = $('film'); if (!film || !lastCv) return;
  const g2 = film.getContext('2d');
  g2.fillStyle = '#000'; g2.fillRect(0, 0, film.width, film.height);
  const s = Math.min(film.width / lastCv.width, film.height / lastCv.height);
  const ox = (film.width - lastCv.width * s) / 2, oy = (film.height - lastCv.height * s) / 2;
  g2.imageSmoothingEnabled = true;
  g2.drawImage(lastCv, ox, oy, lastCv.width * s, lastCv.height * s);
  drawOverlay(g2, ox, oy, s);
  if (ctx.S.bayContent === 'image') mammoImageToBay();
}

/* The bay's Image view is the READING surface: the monitor is 330 px wide and a
   0.4 mm speck is one detector pixel — scoring the QC phantom needs the full-resolution
   image, the same reason fluoro mirrors its frames there. */
let lastCv = null;
export function mammoImageToBay() {
  const bf = $('bigFilm');
  if (!bf || !lastCv) return false;
  const w = bf.clientWidth || bf.parentElement?.clientWidth || 800;
  const h = bf.clientHeight || 600;
  if (bf.width !== w || bf.height !== h) { bf.width = w; bf.height = h; }
  const g = bf.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
  const s = Math.min(w / lastCv.width, h / lastCv.height);
  const ox = (w - lastCv.width * s) / 2, oy = (h - lastCv.height * s) / 2;
  g.imageSmoothingEnabled = true;
  g.drawImage(lastCv, ox, oy, lastCv.width * s, lastCv.height * s);
  drawOverlay(g, ox, oy, s);
  return true;
}

/* ---- judging the film -------------------------------------------------------
   The exposure's own maps go to the judge (core/mammoPosition.js); each view keeps its last
   reading, and the CC's PNL criterion is read against the MLO's, so a screening pair is
   judged as a pair. A spot view and the QC slab are not screening views, and say so instead
   of grading. */
let lastEval = null;          // the film on screen's landmarks, for the overlay
function evaluate(r) {
  lastEval = null;
  if (!r.maps) { renderEval('The QC slab is scored on its inserts, not on positioning.'); return; }
  if (M.mag) { renderEval('A magnified spot view is not judged on screening positioning.'); return; }
  const meas = measureView({ view: M.view, nx: r.NX, ny: r.NY, fovX: r.fovX, fovY: r.fovY, ...r.maps });
  M.evals[M.view] = { meas };
  lastEval = { meas, NX: r.NX, NY: r.NY, fovX: r.fovX, fovY: r.fovY };
  renderEval();
}
const SEV_UI = (sev) => sev == null ? ['warn', '…'] : sev < 0 ? ['pass', 'i'] : sev === 0 ? ['pass', '✓']
  : sev === 1 ? ['warn', '!'] : ['fail', '✗'];
function renderEval(note) {
  const el = $('mmEval'); if (!el) return;
  const E = M.evals || {};
  const block = (v) => {
    const e = E[v];
    if (!e) return `<div class="note" style="margin:6px 0">${v.toUpperCase()} — not exposed yet.</div>`;
    const j = judgeView(e.meas, E[v === 'cc' ? 'mlo' : 'cc']?.meas);
    const li = j.items.map((it) => {
      const [cls, ic] = SEV_UI(it.sev);
      return `<li class="${cls}"><span class="ic">${ic}</span>${it.label}<div>${it.value}${it.tip ? ' — ' + it.tip : ''}</div></li>`;
    }).join('');
    return `<div class="tr-verdict ${j.grade === 'P' || j.grade === 'G' ? 'ok' : 'bad'}">${v.toUpperCase()} · ${j.grade} — ${GRADE_NAME[j.grade]}${j.provisional ? ' *' : ''}</div>`
      + `<ul class="tr-crit">${li}</ul>`
      + (j.provisional ? '<div class="note">* provisional until the MLO is exposed: the CC’s posterior tissue is judged against it.</div>' : '');
  };
  el.innerHTML = (note ? `<div class="note" style="margin-bottom:6px">${note}</div>` : '') + block('cc') + block('mlo');
}

/* The overlay: what the judge measured, drawn where it measured it — the PNL (nipple to the
   muscle, or to the chest-wall edge), the pectoral border's fitted line, the fold. Detector
   (u, y) cm -> canvas through the same placement the film was drawn with. */
function drawOverlay(g, ox, oy, s) {
  const L = lastEval;
  if (!L || !M.overlay) return;
  const { meas: m, NX, NY, fovX, fovY } = L;
  const X = (u) => ox + (u / fovX + 0.5) * NX * s, Y = (y) => oy + (y / fovY) * NY * s;
  const fs = Math.max(10, Math.round(11 * Math.max(1, s * 2.4)));
  g.save();
  g.lineWidth = Math.max(1.5, s * 3);
  if (m.muscle && m.view === 'mlo') {
    const mu = m.muscle, u0 = Math.min(mu.uTip, m.pnl.to[0]) - 0.3, u1 = mu.uTop;
    g.strokeStyle = 'rgba(90,200,255,.9)'; g.setLineDash([6, 4]);
    g.beginPath(); g.moveTo(X(u0), Y(Math.max(0, mu.a + mu.b * u0))); g.lineTo(X(u1), Y(mu.a + mu.b * u1)); g.stroke();
    g.setLineDash([]);
  }
  const p = m.pnl;
  g.strokeStyle = '#ffd84a'; g.fillStyle = '#ffd84a';
  g.beginPath(); g.moveTo(X(p.from[0]), Y(p.from[1])); g.lineTo(X(p.to[0]), Y(p.to[1])); g.stroke();
  g.beginPath(); g.arc(X(p.from[0]), Y(p.from[1]), Math.max(3, s * 6), 0, 2 * Math.PI); g.stroke();
  g.font = `${fs}px sans-serif`; g.textBaseline = 'middle';
  g.fillText(`PNL ${p.cm.toFixed(1)} cm`, X((p.from[0] + p.to[0]) / 2) + 8, Y((p.from[1] + p.to[1]) / 2));
  if (m.imf && m.imf.uBreast != null && m.imf.uAbd != null) {
    g.strokeStyle = g.fillStyle = m.imf.gapCm >= 0.1 ? '#8fe3a8' : '#ff9c9c';
    g.beginPath(); g.moveTo(X(m.imf.uAbd), Y(0.15)); g.lineTo(X(m.imf.uBreast), Y(0.15)); g.stroke();
    g.textBaseline = 'top'; g.fillText(m.imf.gapCm >= 0.1 ? 'IMF open' : 'IMF closed', X(m.imf.uAbd), Y(0.4));
  }
  if (m.cutoff.length) {
    g.strokeStyle = '#ff6060';
    const W = NX * s, H = NY * s;
    for (const c of m.cutoff) {
      g.beginPath();
      if (/anterior/.test(c)) { g.moveTo(ox, oy + H); g.lineTo(ox + W, oy + H); }
      else if (/inferior|medial/.test(c)) { g.moveTo(ox, oy); g.lineTo(ox, oy + H); }
      else { g.moveTo(ox + W, oy); g.lineTo(ox + W, oy + H); }
      g.stroke();
    }
  }
  g.restore();
}

/* ---- the positioning console ----------------------------------------------- */
function renderPos() {
  const p = M.pos[M.view], mlo = M.view === 'mlo';
  const set = (id, v) => { const el = $(id); if (el) el.textContent = v; };
  const val = (id, v) => { const el = $(id); if (el && +el.value !== v) el.value = v; };
  val('mmPull', Math.round(p.pull * 100)); set('mmPullV', Math.round(p.pull * 100) + ' %');
  val('mmLift', Math.round(p.lift * 100)); set('mmLiftV', Math.round(p.lift * 100) + ' %');
  val('mmAngle', M.pos.mlo.angle); set('mmAngleV', M.pos.mlo.angle + '°');
  val('mmRot', Math.round((M.pos.cc.rot || 0) * 100));
  const rt = Math.round((M.pos.cc.rot || 0) * 100);
  set('mmRotV', rt === 0 ? 'square' : rt > 0 ? `medial ${rt}` : `lateral ${-rt}`);
  val('mmRoll', Math.round(p.roll * 100));
  const rl = Math.round(p.roll * ROLL_DEG);
  set('mmRollV', rl === 0 ? '0°' : (rl > 0 ? 'up ' : 'down ') + Math.abs(rl) + '°');
  const ar = $('mmAngleRow'); if (ar) ar.style.display = mlo ? '' : 'none';
  const rr = $('mmRotRow'); if (rr) rr.style.display = mlo ? 'none' : '';
  const pat = patientFor(M.caseId);
  set('mmPatient', `Case ${(M.caseId || 'demo').toUpperCase()} — ${pat.build}.`);
}
// how much posterior tissue the current placement leaves behind at the breast's centre line
function lossNow() {
  if (!M || !M.pos || (ctx && ctx.S.subject === 'acrphantom')) return 0;
  return edgeLossCm(M.view, M.pos[M.view], patientFor(M.caseId), 0);
}

/* ---- readouts + status ---------------------------------------------------- */
function renderReadouts() {
  const set = (id, v) => { const el = $(id); if (el) el.textContent = v; };
  set('mmKvV', M.kv + ' kV');
  set('mmMasV', M.mas + ' mAs');
  set('mmThkV', thicknessMM() + ' mm');
  set('mmForceV', forceN() + ' N');
  set('mmAgdV', (M.agdMGy || 0).toFixed(2) + ' mGy');
  const kvS = $('mmKv'), masS = $('mmMas');
  if (kvS && +kvS.value !== M.kv) kvS.value = M.kv;
  if (masS && M.aec) masS.value = M.mas;
}
function setStatus(t) { const el = $('mmStatus'); if (el) el.textContent = t; }

/* ---- scene + mode --------------------------------------------------------- */
export function mammoSyncScene() {
  if (!ctx || !rig) return;
  const { S, three } = ctx;
  const on = S.mode === 'mammo';
  rig.visible = on;
  if (on) {
    if (three.tube) three.tube.visible = false;
    if (three.lamp) three.lamp.intensity = 0;
    if (three.cr) three.cr.visible = false;
    if (three.det) three.det.visible = false;
    if (three.detMarks) three.detMarks.visible = false;
    if (three.detArrow) three.detArrow.visible = false;
    if (three.aecGroup) three.aecGroup.visible = false;
    rig.position.set(0, 30, 0);
    ensureBreastMesh();
    // the x-ray room's shared subject mesh stays out of this room entirely
    const shared = three.voxelMeshes && three.voxelMeshes.breast;
    if (shared) shared.visible = false;
    if (three.chestGroup) three.chestGroup.visible = false;
    gantry.rotation.z = M.view === 'mlo' ? -M.pos.mlo.angle * D2R : 0;
    applyCompression();
  }
}

export function mammoApplyMode(on) {
  if (!ctx) return;
  dockConsole(on, $('mmExposeRow'));      // the film and EXPOSE beside the settings, not under them
  if (on) {
    const want = M.phantom || 'breast';
    if (ctx.S.subject !== want) ctx.setSubject?.(want);
    renderReadouts();
    setStatus('Drive the compression, then EXPOSE.');
  } else {
    // hand the shared subject mesh back to the other rooms
    const shared = ctx.three.voxelMeshes && ctx.three.voxelMeshes.breast;
    if (shared && ctx.S.subject === 'breast') shared.visible = true;
  }
  mammoSyncScene();
}

export function initMammo(context) {
  ctx = context;
  M = ctx.S.mammo;
  // positioning lives with each view (a CC and an MLO are placed separately), the judged
  // films with the screening pair they belong to
  if (!M.pos) M.pos = JSON.parse(JSON.stringify(POS_DEFAULT));
  if (!M.evals) M.evals = {};
  if (M.overlay == null) M.overlay = true;
  buildRig();
  if (typeof window !== 'undefined') window.__mammoProbe = () => ({ mesh: breastMesh, compCur });
  document.querySelectorAll('#mmTfSeg button').forEach((b) => {
    b.addEventListener('click', () => {
      M.tf = b.dataset.tf;
      document.querySelectorAll('#mmTfSeg button').forEach((x) => x.classList.toggle('on', x === b));
    });
  });
  $('mmKv')?.addEventListener('input', (e) => { M.kv = +e.target.value; renderReadouts(); });
  $('mmMas')?.addEventListener('input', (e) => { M.mas = +e.target.value; renderReadouts(); });
  document.querySelectorAll('#mmAecSeg button').forEach((b) => {
    b.addEventListener('click', () => {
      M.aec = b.dataset.aec === '1';
      document.querySelectorAll('#mmAecSeg button').forEach((x) => x.classList.toggle('on', x === b));
      const masEl = $('mmMas'); if (masEl) masEl.disabled = M.aec;
    });
  });
  $('mmComp')?.addEventListener('input', (e) => {
    M.comp = +e.target.value / 100;
    startDrive();
  });
  $('mmRelease')?.addEventListener('click', () => {
    M.comp = 1.0;
    const s = $('mmComp'); if (s) s.value = 100;
    startDrive();
  });
  document.querySelectorAll('#mmViewSeg button').forEach((b) => {
    b.addEventListener('click', () => {
      M.view = b.dataset.view;
      document.querySelectorAll('#mmViewSeg button').forEach((x) => x.classList.toggle('on', x === b));
      renderPos();
      mammoSyncScene();
    });
  });
  document.querySelectorAll('#mmPhSeg button').forEach((b) => {
    b.addEventListener('click', () => {
      M.phantom = b.dataset.ph;
      document.querySelectorAll('#mmPhSeg button').forEach((x) => x.classList.toggle('on', x === b));
      ctx.setSubject?.(M.phantom);
      M.evals = {}; lastEval = null; renderEval(); blitFilm();
      renderReadouts();
    });
  });
  document.querySelectorAll('#mmCaseSeg button').forEach((b) => {
    b.addEventListener('click', () => {
      M.caseId = b.dataset.case;
      document.querySelectorAll('#mmCaseSeg button').forEach((x) => x.classList.toggle('on', x === b));
      const k = $('mmKey'); if (k) k.textContent = '—';    // a new case is unread again
      M.evals = {}; lastEval = null; renderEval(); blitFilm();   // and a new patient to position
      renderPos(); applyCompression();
      setStatus(`Case ${M.caseId.toUpperCase()} loaded — expose, read, then reveal.`);
    });
  });
  $('mmReveal')?.addEventListener('click', () => {
    const k = $('mmKey'); if (k) k.textContent = caseFindings().key;
  });
  document.querySelectorAll('#mmMagSeg button').forEach((b) => {
    b.addEventListener('click', () => {
      M.mag = b.dataset.mag === '1';
      document.querySelectorAll('#mmMagSeg button').forEach((x) => x.classList.toggle('on', x === b));
      applyCompression();
      renderReadouts();
    });
  });
  // the positioning sliders: the CC and MLO keep their own placement; the C-arm angle is the
  // MLO's and the rotation the CC's
  for (const [id, k] of [['mmPull', 'pull'], ['mmLift', 'lift'], ['mmAngle', 'angle'], ['mmRot', 'rot'], ['mmRoll', 'roll']]) {
    $(id)?.addEventListener('input', (e) => {
      const v = +e.target.value;
      if (k === 'angle') M.pos.mlo.angle = v;
      else if (k === 'rot') M.pos.cc.rot = v / 100;
      else M.pos[M.view][k] = v / 100;
      renderPos();
      mammoSyncScene();
    });
  }
  $('mmOverlay')?.addEventListener('change', (e) => { M.overlay = e.target.checked; blitFilm(); });
  $('mmExpose')?.addEventListener('click', expose);
  const masEl = $('mmMas'); if (masEl) masEl.disabled = M.aec;
  renderReadouts();
  renderPos();
  renderEval();
  if (typeof window !== 'undefined') window.__mammoEval = () => ({ evals: M.evals, last: lastEval });
}
