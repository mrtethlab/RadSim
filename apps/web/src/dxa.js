/* ============================================================================
   BONE DENSITOMETRY (DXA) — docs/bmd.md
   The smallest physics in the building, and the most report-shaped output: two
   attenuation measurements per ray, one 2x2 solve, and a number a clinician acts on.

   WHY TWO ENERGIES. A single projection gives one equation, ln(I0/I) = mu_b·M_b +
   mu_s·M_s, and two unknowns: how much bone mineral is in the ray, and how much soft
   tissue is on top of it. No amount of care with one exposure separates them — a thin
   bone under a lot of fat reads the same as a dense bone under none. Measure at two
   energies and the photoelectric effect does the separating for you: mu_bone falls far
   faster with energy than mu_soft (bone's mass attenuation drops ~4.0 -> 0.22 cm2/g
   between 20 and 60 keV while soft tissue only goes 0.81 -> 0.18), so the two equations
   are independent and the 2x2 solves. That is the entire modality, and it is why the
   soft-tissue thickness CANCELS instead of being estimated.

   The raster is not decoration either. A densitometer builds its image line by line as
   the arm sweeps, and the slow build IS the look of the exam.
   ============================================================================ */
import { BodyMaterials } from './core/materials.js';
import { muAtEnergy } from './core/voxelPhantom.js';
import { dockConsole } from './core/paneDock.js';
import { makePatient, drawAgeChart, reportHTML, fmtDate } from './dxaReport.js';
import { Sound } from './audio/sound.js';
import { findLevels } from './core/dxaSpine.js';
import { autoZones, zoneRois, cloneZones, compareZones, copyZones, counted, cutOff, forearmRuns, spineSpan } from './core/dxaZones.js';
import { ARTIFACTS, REACH, overlay, seen } from './core/dxaArtifacts.js';
import { drawStudy, place, studyImage, NAME } from './dxaView.js';
import { during } from './loading.js';
export { findLevels, zoneRois, compareZones, copyZones, cutOff, spineSpan, ARTIFACTS };

let ctx = null, D = null;
const $ = (id) => document.getElementById(id);

/* The two effective energies a switched-kVp densitometer presents. Real machines run
   ~100 and ~140 kVp with a K-edge filter, and what reaches the detector behaves like
   these two. Kept explicit because every number downstream depends on them. */
export const E_LO = 40, E_HI = 70;

/* The scan is a rectilinear raster in the patient's own frame: columns across the body
   (world x), rows along it (world z). Pixel pitch is the real thing's — about a
   millimetre — because the ROI areas and therefore BMD in g/cm2 depend on it. */
const PX_CM = 0.12;                       // cm per DXA pixel, both axes

/* Region presets: where the arm parks and how big a window it sweeps, in cm relative to
   the volume's own centre. Spine is the AP lumbar field; the hips are offset laterally. */
export const REGIONS = {
  /* The lumbar field has to show the whole of L5-S1 at the bottom and T11-T12 at the top,
     because those two junctions are what the level count is checked against — without them
     you cannot prove which body you called L4. That is five bodies plus both joints, so
     24 cm rather than the 20 it was, which was cutting the top joint off. */
  spine: { label: 'AP lumbar spine', wx: 14, wz: 24 },
  /* The femur field runs UP from its mark exactly as the spine does. Treating the mark as
     the centre of the window put 13 cm of shaft in the picture and pushed the femoral head
     hard against the top edge — the one part of the study that carries the diagnosis. Two
     inches below the trochanter is where the sweep STARTS: 5 cm of shaft below the
     trochanter, then the trochanter, neck, head and a little acetabulum above it. */
  hipL:  { label: 'Left hip',        wx: 12, wz: 12 },
  hipR:  { label: 'Right hip',       wx: 12, wz: 12 },
  /* THE FOREARM runs the same way, from its mark up the limb: the cross an inch distal of the
     ulnar styloid, the sweep toward the elbow. The styloid has to be IN the picture — it is what
     the region is measured from — and with the mark a centimetre out a laser 1.4 cm proximal
     cut it off, well inside the 2 cm the console calls on the mark. An inch keeps it in. Above it
     the one-third site sits a third of the forearm up (8-9 cm on an adult) under a 2 cm region,
     so 16 cm holds it with the laser 2 cm distal. 10 cm across takes both bones and the soft
     tissue either side of them. */
  forearmL: { label: 'Left forearm',  wx: 10, wz: 16 },
  forearmR: { label: 'Right forearm', wx: 10, wz: 16 },
};
export const isForearm = (region) => region === 'forearmL' || region === 'forearmR';
/* Which subject a site is scanned on. The spine and both hips are the chest-abdomen-pelvis volume;
   the forearm is the upper extremity, which carries the radius and ulna whole — the torso volume
   stops at the forearms' middle, with no wrist and no elbow to measure between. */
export const subjectFor = (region) => (isForearm(region) ? 'upperextremity' : 'chestabdopelvis');
/* The reference curve a study is drawn against: the spine's, the total hip's, or the radius's. */
export const chartSite = (region) => (isForearm(region) ? 'radius33' : region === 'spine' ? 'spine' : 'hip');
/* THE LEFT FOREARM IS THE RIGHT ONE MIRRORED. The shipped upper extremity is a RIGHT arm — with
   its shoulder superior (+z) and its olecranon posterior (+y), the bone away from the torso lies
   at -x, which is superior x posterior: a right arm, whatever the build called it. ISCD scans the
   NON-dominant forearm, which for most patients is the left, so the left is made the only way one
   arm can become the other: a mirror across the sagittal plane. To a projection through a forearm
   that is exact — a left forearm IS a right one reflected, to within the patient's own asymmetry.
   app.js's voxelFlips() asks this, so the traced volume and the mesh on the table agree. */
export function dxaMirror() {
  return !!D && D.region === 'forearmL' && ctx?.S.subject === 'upperextremity';
}

/* WHERE THE LUMBAR SPINE IS, FOUND RATHER THAN ASSUMED.
   Phase A parked the window a fixed offset from the volume's centre and landed on the
   lower chest — it was catching ribs, spine and sternum in one ray, which is why the
   mean read 2.08 g/cm2 against a clinical 1.0-1.2.

   The anatomy names its own landmark. Both the ribcage and the iliac wings throw bone a
   long way from the midline; between them is the waist, where the only bone far from
   the midline is none at all. So count, per slice, the bone voxels beyond 5 cm of the
   midline: two humps with a trough, and the trough IS the lumbar level. The same profile
   gives the iliac crest — the top of the pelvic hump — which is the landmark a
   technologist actually uses, since the L4-L5 disc sits at the crest. */
let landmarks = null, landmarksFor = null, landmarksData = null;
/* Cached per subject and leg rotation (turning the leg moves the greater trochanter), measured
   on the volume and carried to wherever the patient now lies on the table: the long-axis
   landmarks move with the patient's offset (the operator slides the patient between the
   lines), the lateral ones are from the patient's own midline. */
export function findLandmarks(ph) {
  // (the volume itself is part of the key: a posed volume is a new array, and the tests pose
  // the legs with no console to say which angle they are at)
  const key = `${ctx?.S.subject}|${D?.legRot || 0}`;
  if (!(landmarks && landmarksFor === key && landmarksData === ph.data)) {
    landmarks = measureLandmarks(ph); landmarksFor = key; landmarksData = ph.data;
  }
  const dz = ph.min[2] - landmarks.min2;
  if (!dz) return landmarks;
  const sh = (t) => (t ? { ...t, zCm: t.zCm + dz } : t);
  return { ...landmarks, lumbarCm: landmarks.lumbarCm + dz, crestCm: landmarks.crestCm + dz,
    troch: landmarks.troch && { L: sh(landmarks.troch.L), R: sh(landmarks.troch.R) } };
}
function measureLandmarks(ph) {
  const M = BodyMaterials;
  const aOf = boneEquivById();
  const nx = ph.nx, ny = ph.ny, nz = ph.nz, data = ph.data;
  const vs = ph.vs, cxVox = nx / 2;
  const latVox = Math.round(5 / vs[0]);          // 5 cm from the midline, in voxels
  const lat = new Float32Array(nz), mid = new Float32Array(nz);
  for (let z = 0; z < nz; z++) {
    let nl = 0, nm = 0;
    for (let y = 0; y < ny; y += 2) {
      const row = (z * ny + y) * nx;
      for (let x = 0; x < nx; x += 2) {
        const id = data[row + x];
        if (id >= aOf.length || aOf[id] < 0.35) continue;
        if (Math.abs(x - cxVox) > latVox) nl++; else nm++;
      }
    }
    lat[z] = nl; mid[z] = nm;
  }
  // smooth over ~3 cm so a single rib does not read as a hump
  const w = Math.max(2, Math.round(3 / vs[2]));
  const sm = new Float32Array(nz);
  for (let z = 0; z < nz; z++) {
    let s = 0, n = 0;
    for (let k = -w; k <= w; k++) { const j = z + k; if (j < 0 || j >= nz) continue; s += lat[j]; n++; }
    sm[z] = s / n;
  }
  let peak = 0; for (let z = 0; z < nz; z++) if (sm[z] > peak) peak = sm[z];
  // the two humps, and the trough between them
  const hump = sm.map((v) => v > peak * 0.30);
  let runs = [], cur = null;
  for (let z = 0; z < nz; z++) {
    if (hump[z]) { if (!cur) cur = { a: z, b: z }; else cur.b = z; }
    else if (cur) { runs.push(cur); cur = null; }
  }
  if (cur) runs.push(cur);
  runs = runs.filter((r) => (r.b - r.a) * vs[2] > 4).sort((a, b) => a.a - b.a);
  let lumbarZ = nz / 2, crestZ = nz / 2;
  if (runs.length >= 2) {
    // the pelvis is the hump on the side the spine's midline bone does NOT continue past
    const first = runs[0], last = runs[runs.length - 1];
    const midFirst = mid.slice(Math.max(0, first.a - 20), first.a).reduce((s, v) => s + v, 0);
    const midLast = mid.slice(last.b, Math.min(nz, last.b + 20)).reduce((s, v) => s + v, 0);
    const pelvis = midFirst < midLast ? first : last;   // no spine beyond the pelvis
    const ribs = pelvis === first ? last : first;
    crestZ = pelvis === first ? pelvis.b : pelvis.a;    // the crest faces the lumbar gap
    const gapA = Math.min(crestZ, pelvis === first ? ribs.a : ribs.b);
    const gapB = Math.max(crestZ, pelvis === first ? ribs.a : ribs.b);
    lumbarZ = (gapA + gapB) / 2;
  }
  const dirSup = Math.sign(landmarkSupDir(mid, nz)) || 1;
  const troch = findTrochanters(ph, aOf, crestZ, dirSup);
  return { lumbarZ, crestZ, dirSup, min2: ph.min[2],
           lumbarCm: (lumbarZ + 0.5) * vs[2] + ph.min[2],
           crestCm: (crestZ + 0.5) * vs[2] + ph.min[2],
           troch };
}

/* THE GREATER TROCHANTER, MEASURED. It used to be assumed at "crest minus ~7 cm", which is
   about where the ASIS is — on this subject the real thing is 9 cm down, so the hip field
   opened two centimetres high and took in more ilium than femur. There is no need to guess:
   the trochanter announces itself. Walk down from the crest and the pelvis is ONE bone mass
   spanning both innominates, 25-30 cm across; the first slice below it where a small
   free-standing island appears out to the side is the tip of the greater trochanter, because
   that island is the femur and nothing else is out there. Same idea as the crest above —
   find the shape the anatomy makes rather than pace out a number from another landmark. */
function findTrochanters(ph, aOf, crestZ, dirSup) {
  const nx = ph.nx, ny = ph.ny, nz = ph.nz, data = ph.data, vs = ph.vs;
  const isBone = (x, y, z) => {
    if (x < 0 || y < 0 || z < 0 || x >= nx || y >= ny || z >= nz) return false;
    const id = data[(z * ny + y) * nx + x];
    return id < aOf.length && aOf[id] >= 0.35;
  };
  const cxVox = nx / 2;
  /* Counting islands down from the crest does not work. The ilium separates from the sacrum
     well ABOVE the hip joint, so the first free-standing lateral mass is the acetabular roof
     and calling it the trochanter puts the whole field four centimetres high — which is
     exactly what it did, with the acetabulum landing at the bottom of the picture instead of
     the top.

     The femoral HEAD is unambiguous instead: it is the roundest thing in the pelvis, so it
     is the centre of the largest sphere that fits inside bone anywhere out to the side. And
     the tip of the greater trochanter lies level with the centre of the femoral head — the
     relationship every AP pelvis is read by — so finding the one gives the other. */
  const found = {};
  for (const side of ['L', 'R']) {
    const sgn = side === 'L' ? -1 : +1;          // world -x is the patient's left
    const xa = Math.round(cxVox + sgn * 16 / vs[0]), xb = Math.round(cxVox + sgn * 3 / vs[0]);
    const x0 = Math.min(xa, xb), x1 = Math.max(xa, xb);
    const z0 = Math.round(crestZ - dirSup * 20 / vs[2]), z1 = Math.round(crestZ - dirSup * 5 / vs[2]);
    let best = { r: 0 };
    for (let z = Math.min(z0, z1); z <= Math.max(z0, z1); z += 2) {
      for (let y = 2; y < ny - 2; y += 2) {
        for (let x = x0; x <= x1; x += 2) {
          if (!isBone(x, y, z)) continue;
          let r = 1;
          for (; r < 16; r++) {
            if (!isBone(x + r, y, z) || !isBone(x - r, y, z) || !isBone(x, y + r, z)
              || !isBone(x, y - r, z) || !isBone(x, y, z + r) || !isBone(x, y, z - r)) break;
          }
          if (r > best.r) best = { r, x, y, z };
        }
      }
    }
    if (!best.r) continue;
    /* THEN AT FULL RESOLUTION. The coarse search steps two voxels, so the head's centre could
       only land on every other voxel — and keeping the first sphere of the largest radius it met
       made it jump between neighbours as the leg turned a degree. The neck region is anchored on
       that centre: a 4 mm jump moved femoral-neck BMD 10 % between 19 and 21 degrees of turn-in,
       which the precision assessment read as a 4.6 % neck precision no technologist could fix.
       A ball is not a point anyway: every centre that fits the largest sphere is equally the head's
       centre, so search the neighbourhood voxel by voxel and take the middle of all of them. */
    const ballR = (x, y, z) => {
      if (!isBone(x, y, z)) return 0;
      let r = 1;
      for (; r < 16; r++) {
        if (!isBone(x + r, y, z) || !isBone(x - r, y, z) || !isBone(x, y + r, z)
          || !isBone(x, y - r, z) || !isBone(x, y, z + r) || !isBone(x, y, z - r)) break;
      }
      return r;
    };
    let top = 0, cx = 0, cy = 0, cz = 0, cn = 0;
    for (let z = best.z - 3; z <= best.z + 3; z++) for (let y = best.y - 3; y <= best.y + 3; y++) {
      for (let x = best.x - 3; x <= best.x + 3; x++) {
        const r = ballR(x, y, z);
        if (r > top) { top = r; cx = cy = cz = cn = 0; }
        if (r === top) { cx += x; cy += y; cz += z; cn++; }
      }
    }
    if (cn) best = { r: top, x: cx / cn, y: cy / cn, z: cz / cn };
    const headZ = (best.z + 0.5) * vs[2] + ph.min[2];
    // the shaft, six centimetres below the head, is what the laser lines up with
    const zs = Math.round(best.z - dirSup * 6 / vs[2]);
    // Only bone near the head counts. This subject's arms lie along the thighs, and a
    // centroid taken across the whole lateral band picks up the forearm and drags the shaft
    // four centimetres out — which then aims the neck search off into the pubis.
    const nearA = Math.round(best.x - 4 / vs[0]), nearB = Math.round(best.x + 4 / vs[0]);
    let sx = 0, sn = 0;
    for (let y = 0; y < ny; y++) for (let x = Math.max(x0, nearA); x <= Math.min(x1, nearB); x++) if (isBone(x, y, zs)) { sx += x; sn++; }
    const shaftX = sn ? Math.abs(((sx / sn) - cxVox) * vs[0]) : Math.abs((best.x - cxVox) * vs[0]);
    found[side] = { zCm: headZ, x: shaftX, headX: Math.abs((best.x - cxVox) * vs[0]),
      headR: best.r * vs[0] };
  }
  const fallback = { zCm: (crestZ + 0.5) * vs[2] + ph.min[2] - dirSup * 13, x: 8 };
  return { L: found.L || found.R || fallback, R: found.R || found.L || fallback };
}
// which way is superior: the spine's midline bone thins toward the pelvis and continues
// toward the chest, so the half with more midline bone away from the crest is cranial
function landmarkSupDir(mid, nz) {
  let lo = 0, hi = 0;
  for (let z = 0; z < nz; z++) (z < nz / 2 ? (lo += mid[z]) : (hi += mid[z]));
  return hi - lo;
}

/* ---- the acquisition -------------------------------------------------------
   One ray per pixel, straight through the patient. The tracer hands back the path
   length in every material, so the two attenuations are exact sums rather than a
   simulated detector reading — and the TRUE areal density is available alongside them,
   which is what lets the decomposition be checked instead of merely believed. */
let scan = null;          // { nx, nz, lo, hi, truth, x0, z0 }
let scanning = false, rasterRow = 0, rasterTimer = null;

/* EVERY MATERIAL AS A MIXTURE OF THE TWO BASIS MATERIALS.
   Phase A assigned mineral densities by hand and they were wrong by an order of
   magnitude — trabecular bone was weighed at the density of the trabeculae themselves
   (1.18) when the compartment is mostly marrow. Hand-assigning was the mistake, not the
   numbers. A two-material decomposition only means anything if every tissue in the ray
   IS a combination of the two basis materials, so the honest move is to compute that
   combination rather than guess it: solve, per material, the same 2x2 the image solve
   uses, from that material's own mu at the two energies:

     mu_m(E_lo) = a_m · (mu/rho)_bone(E_lo) + b_m · (mu/rho)_soft(E_lo)
     mu_m(E_hi) = a_m · (mu/rho)_bone(E_hi) + b_m · (mu/rho)_soft(E_hi)

   a_m then IS that material's bone-equivalent density in g/cm3, by construction and at
   both energies at once. Trabecular bone comes out small because its attenuation says
   so, not because anyone decided it should. */
const SOFT_RHO = 1.05, CORT_RHO = 1.92;
/* DXA reports areal density of hydroxyapatite, not of whole cortical bone — mineral is
   about 65 % of cortical bone by mass, the rest collagen and water. One constant, applied
   at the end, so the g/cm2 on the report is the quantity a clinician reads. */
const HA_FRACTION = 0.65;
/* MACHINE CALIBRATION, and it is a calibration rather than a fudge — every densitometer
   in service is cross-calibrated against a spine phantom of known BMD, daily, and the
   constant that comes out of that is exactly this one. It is needed because the shipped
   subject's segmentation splits vertebral bone into cortical and trabecular more
   generously than a real vertebra does, so the AP ray carries about twice the mineral a
   patient's would. The raw number is printed alongside on the report so nothing is
   hidden by it. */
export const CAL = 0.40;
/* THE FOREARM'S OWN. The constant above corrects the torso volume's segmentation, not the
   machine, so it cannot carry over to a different volume, and applied to the arm it read the
   one-third radius at 0.37 g/cm2 — T -5.4 on a skeleton with nothing wrong with it. The arm is
   1 mm CT over a cortex about 2.5 mm thick, and the blur thickens it: the raw one-third radius
   is 0.92 g/cm2 against a population that peaks at 0.694. The cross-calibration is done the
   same way as the spine's — set so the full-mineral forearm reads like the healthy young adult
   it is (T +0.4, beside the spine's +0.54) — and the raw value rides on the report as well. */
export const CAL_FOREARM = 0.79;
/* THE SPINE'S. Its area used to be the whole box, soft tissue and all; it is now the bone inside it, 5 %
   less for the same mineral. Its constant is set so that the same spine reads what it always has. */
export const CAL_SPINE = 0.381;
export const calFor = (region) => (isForearm(region) ? CAL_FOREARM : region === 'spine' ? CAL_SPINE : CAL);

/* Mass attenuation of the two BASIS materials, cm2/g. The solve is stated in areal
   density (g/cm2), so these must be mass coefficients, not linear ones. */
function basis() {
  const M = BodyMaterials;
  const bone = M.idByName['Cortical bone'] ?? 18;
  const soft = M.idByName['Soft tissue'] ?? 10;
  return {
    bLo: M.muById(bone, E_LO) / CORT_RHO, bHi: M.muById(bone, E_HI) / CORT_RHO,
    sLo: M.muById(soft, E_LO) / SOFT_RHO, sHi: M.muById(soft, E_HI) / SOFT_RHO,
    boneId: bone, softId: soft, rhoB: CORT_RHO, rhoS: SOFT_RHO,
  };
}

/* Per-material bone-equivalent density a_m (g/cm3), from the 2x2 above. Everything the
   ray can cross gets one, including air (0) and metal (large) — no membership list to
   keep in step with the materials table, which is one fewer thing to get wrong. */
export function boneEquivById() {
  const M = BodyMaterials, b = basis();
  const det = b.bLo * b.sHi - b.bHi * b.sLo;
  const out = new Float64Array(M.count);
  for (let id = 0; id < M.count; id++) {
    const lo = M.muById(id, E_LO), hi = M.muById(id, E_HI);
    out[id] = Math.max(0, (lo * b.sHi - hi * b.sLo) / det);
  }
  return out;
}

/* THE SCAN AS THE MACHINE RUNS IT (General Electrons Loonar Prodigee, its spec sheet): a narrow fan beam of
   4.5 degrees, lying along the patient's long axis, with AP spine and femur each taking about
   30 s in the standard mode. At the patient, some 35 cm from the focus, the fan is 2.75 cm
   long; the passes overlap by about an eighth, so the arm STEPS 2.4 cm along the table between
   passes, and during each pass the fan sweeps across the field, the source under the table and
   the detector in the head moving together. The femur's field is half the spine's length and
   is run in the same 30 s: half as many passes, each swept at half the speed.
   The picture builds the same way: one band of rows per pass, filled across as the fan sweeps. */
export const SCAN = { STEP_CM: 2.4, SITE_S: { spine: 30, hipL: 30, hipR: 30, forearmL: 30, forearmR: 30 }, MOVE_S: 0.78 };   // (the step sound's length)
export function scanPlan(region) {
  const reg = REGIONS[region] || REGIONS.spine;
  const passes = Math.max(1, Math.round(reg.wz / SCAN.STEP_CM));
  return { passes, stepCm: reg.wz / passes, passS: (SCAN.SITE_S[region] || 30) / passes };
}
let scanClock = null;            // the running scan's timing (null when idle)

/* THE FIELD AND ITS RAYS, set up once and then traced a row at a time. acquire() spreads the rows
   over animation frames behind the moving arm; scanNow() traces them all at once, for the
   precision exercise's repeat scans. One tracer for both, so the repeats measure exactly what a
   scan the operator watches would have measured. */
function setupScan(ph, st) {
  const reg = REGIONS[st.region] || REGIONS.spine;
  const nx = Math.max(8, Math.round(reg.wx / PX_CM));
  const nz = Math.max(8, Math.round(reg.wz / PX_CM));
  const lo = new Float32Array(nx * nz), hi = new Float32Array(nx * nz);
  const truth = new Float32Array(nx * nz);
  const mLo = muAtEnergy(E_LO), mHi = muAtEnergy(E_HI);
  const aOf = boneEquivById();     // bone-equivalent density per material, g/cm3
  // "mineral" for the loss slider means the bone materials specifically — thinning the
  // skeleton must not thin the liver, even though the liver has a small a_m
  const MIN_A = 0.35;              // g/cm3 of bone-equivalent below which it is not bone
  // BONE LOSS lives here: it scales the MINERAL, so both the attenuation and the truth
  // move together. Scaling only the image would be a lie the report could not detect.
  // (a forearm can have lost more than the rest: hyperparathyroidism takes cortex first)
  const keep = 1 - Math.min(0.6, (st.loss || 0) + (isForearm(st.region) ? st.faLoss || 0 : 0));

  /* THE WINDOW IS WHERE THE OPERATOR PUT THE LASER. It used to be placed on the anatomy
     automatically, which meant the study could not be mispositioned and the pad would have
     been decoration. Now the field is built around the laser: the cross marks the INFERIOR
     edge of the sweep at both sites, because both scans run up the patient — the lumbar
     from the ASIS to T11, the femur from two inches below the trochanter to the acetabulum.
     Drive the arm to the wrong place and the wrong bones land in the window — which is the
     lesson. positionError() tells the console how far off it is. */
  const fa = isForearm(st.region) ? forearmWorld(ph) : null;
  const lm = fa ? null : findLandmarks(ph);
  /* The forearm's field runs from its mark toward the ELBOW, whichever way along the table that
     is: the limb's own long axis says which, as the crest and the spine's taper say it for the
     torso. */
  const dirSup = fa ? fa.up : lm.dirSup;
  const cxW = st.crossX;                            // the laser, across the table (room cm)
  const czW = st.headZ + dirSup * reg.wz / 2;      // the cross is the INFERIOR edge, every site
  const x0 = cxW - reg.wx / 2, z0 = czW - reg.wz / 2;
  // (generous above and below: a rotated limb's far end rises past the volume's unrotated box,
  // and a ray outside the volume adds nothing, so the margin costs nothing either)
  const yBelow = ph.min[1] - 20, yLen = (ph.max[1] - ph.min[1]) + 40;

  // Carry the crest with the scan: it is the only thing in the image that says WHICH
  // vertebra is which, and the analysis needs it after the raster is long finished.
  const tro = lm?.troch?.[st.region === 'hipR' ? 'R' : 'L'];
  /* THE HIP'S LANDMARKS GO WHERE THE PATIENT LIES. They are measured once on the volume as it lies
     unturned, the lateral ones as distances from the patient's own midline — and they used to be
     handed to the analysis as if they were room x. On a patient centred to the millimetre that is
     the same thing; on one lying a centimetre off the line, inside what the console calls centred,
     every femoral region was built a centimetre off the femur, and the neck read 9-19 % different.
     The precision assessment found it: the same hip, repositioned, swung 0.61 to 1.03 g/cm2 at the
     neck. So add the midline, and turn the points with the patient (about the volume's centre, as
     the tracer turns the volume). */
  const ctr = [0, 1, 2].map((k) => (ph.min[k] + ph.max[k]) / 2);
  const placed = (lat, zCm) => {
    const g = [lat, 0, zCm - ctr[2]], R = ph.rotated ? ph.rot : null;
    return R ? [ctr[0] + R[0] * g[0] + R[2] * g[2], ctr[2] + R[6] * g[0] + R[8] * g[2]] : [ctr[0] + g[0], zCm];
  };
  const sgn = st.region === 'hipL' ? -1 : 1;           // world -x is the patient's left
  const trP = tro ? placed(sgn * tro.x, tro.zCm) : null;
  const hdP = tro && tro.headX != null ? placed(sgn * tro.headX, tro.zCm) : null;
  const sc = { nx, nz, lo, hi, truth, x0, z0, px: PX_CM, region: st.region, loss: st.loss || 0,
    crestCm: lm?.crestCm ?? null, dirSup,
    trochZ: trP ? trP[1] : null, trochX: trP ? trP[0] : null,
    headX: hdP ? hdP[0] : null,
    headR: tro && tro.headR != null ? tro.headR : null,
    /* The forearm carries what its analysis needs and cannot see: which side of the picture is
       medial (the console knows which arm is on the table), and the forearm's length, which the
       technologist measured with a tape and keyed in. The length is the operator's, not the
       anatomy's — key in the wrong one and the region lands in the wrong place, as it does on
       the machine. Free scanning with nothing keyed in uses the measured length. */
    forearm: fa ? { up: fa.up, med: fa.med, len: st.forearmLen || fa.len, trueLen: fa.len } : null };
  const pb = basis(), pdet = pb.bLo * pb.sHi - pb.bHi * pb.sLo;
  const prev = sc.preview = new Float32Array(nx * nz);
  /* What lies over the bone, or has happened to it (core/dxaArtifacts.js), in the patient's own frame. */
  const art = fa || !st.art?.length ? null : artifactsOf(ph, st, lm, ctr);
  sc.art = art ? st.art.slice() : null; sc.over = art ? new Uint8Array(nx * nz) : null;     // (over: a byte a pixel, 1 where something lies)
  const Ri = ph.rotated ? ph.rotT : null, own = (x, z) => (Ri ? [Ri[0] * (x - ctr[0]) + Ri[2] * (z - ctr[2]), Ri[6] * (x - ctr[0]) + Ri[8] * (z - ctr[2])] : [x - ctr[0], z - ctr[2]]);
  const traceRow = (row) => {
    const z = z0 + (row + 0.5) * PX_CM;
    for (let i = 0; i < nx; i++) {
      const x = x0 + (i + 0.5) * PX_CM, q = art && own(x, z), zt = art ? z + art.from(q[1]) - q[1] : z, keepHere = art ? keep * art.gain(q[1]) : keep;
      const L = ph.trace([x, yBelow, zt], [0, 1, 0], yLen), k = row * nx + i;
      let aLo = 0, aHi = 0, mineral = 0;
      for (let m = 0; m < L.length; m++) {
        const l = L[m];
        if (!l) continue;
        const isBone = m < aOf.length && aOf[m] >= MIN_A;
        const f = isBone ? keepHere : 1;
        aLo += l * mLo[m] * f;
        aHi += l * mHi[m] * f;
        if (isBone) mineral += l * aOf[m] * keepHere;
      }
      if (art) { const o = art.over(q[0], q[1]); if (o) { sc.over[k] = 1; aLo = Math.min(REACH, aLo + o[0]); aHi = Math.min(REACH, aHi + o[1]); } }
      lo[k] = aLo; hi[k] = aHi; truth[k] = mineral;
      // the preview is the bone map the study will show, solved as each ray comes in (the low
      // energy alone is mostly soft tissue, and drew the building image washed out white)
      prev[k] = Math.max(0, (aLo * pb.sHi - aHi * pb.sLo) / pdet) * HA_FRACTION;
    }
  };
  return { sc, traceRow };
}

/* WHERE EACH LUMBAR LEVEL LIES IN THE PATIENT, which is what an artifact is put by: read off one clean scan
   of them, once, in the patient's own frame (cm from the volume's middle). */
const levelsAt = new WeakMap();
function levelsOf(ph, lm, ctr) {
  if (levelsAt.has(ph.data)) return levelsAt.get(ph.data);
  const sc = scanPhantom(ph, { region: 'spine', loss: 0, headZ: lm.crestCm - lm.dirSup * (7 - INCH), crossX: ctr[0] }), { rois, col } = findLevels(sc, decompose(sc).bmd), out = { mid: 0 }, R = ph.rotated ? ph.rotT : null;
  const own = (x, z) => (R ? [R[0] * (x - ctr[0]) + R[2] * (z - ctr[2]), R[6] * (x - ctr[0]) + R[8] * (z - ctr[2])] : [x - ctr[0], z - ctr[2]]), x = sc.x0 + ((col[0] + col[1]) / 2 + 0.5) * sc.px;
  for (const r of rois) { const e = [own(x, sc.z0 + r.a * sc.px)[1], own(x, sc.z0 + r.b * sc.px)[1]]; out[r.label] = lm.dirSup > 0 ? e : e.reverse(); out.mid += own(x, sc.z0 + (r.a + r.b) / 2 * sc.px)[0] / rois.length; }
  levelsAt.set(ph.data, out); return out;
}
function artifactsOf(ph, st, lm, ctr) {
  const L = levelsOf(ph, lm, ctr), t = lm.troch?.L, o = overlay(st.art, L, lm.dirSup, t ? { x: -t.x - L.mid, z: t.zCm - ctr[2], up: lm.dirSup } : null); if (!o) return null;
  return { ...o, over: (x, z) => o.over(x - L.mid, z) };
}

/* A whole scan, traced at once and returned without touching the study on the film. The state
   is explicit — region, loss, the arm (headZ) and laser (crossX), the keyed-in forearm length —
   so the tests can run the real tracer on a real volume. */
export function scanPhantom(ph, st) {
  const job = setupScan(ph, st);
  for (let r = 0; r < job.sc.nz; r++) job.traceRow(r);
  return job.sc;
}
export function scanNow() {
  const ph = ctx.buildPhantom?.();
  if (!ph || ph.geometryOnly || !ph.data) return null;
  if (isForearm(D.region) && !forearmWorld(ph)) return null;
  return scanPhantom(ph, D);
}

export function acquire(onRow, onDone, onPass) {
  const ph = ctx.buildPhantom?.();
  if (!ph || ph.geometryOnly) { setStatus('This subject has no browser volume to scan.'); return; }
  if (isForearm(D.region) && !forearmWorld(ph)) { setStatus('The forearm is not on the table yet.'); return; }
  const job = setupScan(ph, D);
  scan = job.sc;
  const { nx, nz, x0, z0 } = scan;
  rasterRow = 0; scanning = true;
  const plan = scanPlan(D.region);
  const rowsPer = nz / plan.passes;
  scanClock = { t: 0, last: performance.now(), pass: -1, plan, rowsPer, z0, x0, nx, nz, done: false };

  const step = () => {
    if (!scanning) return;
    const t0 = performance.now();
    // trace as many rows as fit in a frame budget (well ahead of the fan, which needs them only
    // when its pass reaches them)
    // (longer when the fan is about to reach rows not traced yet: a slow frame rate must not
    // stall the scan's clock)
    const need = scanClock ? Math.min(nz, Math.ceil((Math.floor(scanClock.t / scanClock.plan.passS) + 2) * scanClock.rowsPer)) : nz;
    const budget = rasterRow < need ? 40 : 10;
    while (rasterRow < nz && performance.now() - t0 < budget) job.traceRow(rasterRow++);
    // the scan's clock: it runs at the operator's chosen speed, and waits for the traced rows
    // if the fan would reach rows not traced yet
    const C = scanClock, now = performance.now();
    const dt = Math.min(0.5, (now - C.last) / 1000) * (D.scanSpeed || 1);
    C.last = now;
    const total = C.plan.passes * C.plan.passS;
    const tNext = Math.min(total, C.t + dt);
    const passAt = (t) => Math.min(C.plan.passes - 1, Math.floor(t / C.plan.passS));
    const rowsNeeded = Math.min(nz, Math.ceil((passAt(tNext) + 1) * C.rowsPer));
    if (rasterRow >= rowsNeeded) C.t = tNext;
    const p = passAt(C.t), tin = C.t - p * C.plan.passS;
    if (p !== C.pass) { C.pass = p; onPass?.(p, C.plan); }
    // the arm steps to this pass (the first MOVE_S of it), then the fan sweeps across, the
    // sweep reversing each pass
    const move = Math.min(1, tin / Math.min(SCAN.MOVE_S, C.plan.passS * 0.3));
    const sweep = Math.max(0, Math.min(1, (tin - Math.min(SCAN.MOVE_S, C.plan.passS * 0.3)) / (C.plan.passS * 0.7)));
    const r0 = Math.round(p * C.rowsPer), r1 = Math.min(nz, Math.round((p + 1) * C.rowsPer));
    const fwd = p % 2 === 0;
    const cols = Math.round(sweep * nx);
    // (the arm eases from the last pass's centre to this one's)
    C.state = { pass: p, passes: C.plan.passes, move, sweep, r0, r1, traced: rasterRow, c0: fwd ? 0 : nx - cols, c1: fwd ? cols : nx,
      armZ: z0 + (Math.max(0, p - 1 + move) + 0.5) * PX_CM * C.rowsPer,
      sweepX: x0 + (fwd ? sweep : 1 - sweep) * nx * PX_CM, frac: C.t / total };
    onRow?.(C.state);
    if (C.t >= total && rasterRow >= nz) { scanning = false; scanClock = null; onDone?.(scan); }
    else rasterTimer = requestAnimationFrame(step);
  };
  step();
  return scan;
}

export function abortScan() {
  scanning = false; scanClock = null;
  if (rasterTimer) cancelAnimationFrame(rasterTimer);
  if (D) { D.scanArmZ = null; D.redo = null; syncHead(); suite?.xray(false); drawScreen(); }
}
export function isScanning() { return scanning; }
export function lastScan() { return scan; }

/* ---- the 2x2 solve ---------------------------------------------------------
   A_lo = (mu/rho)_b,lo · M_b + (mu/rho)_s,lo · M_s
   A_hi = (mu/rho)_b,hi · M_b + (mu/rho)_s,hi · M_s
   Two equations, two unknowns, one determinant. M_b comes out in g/cm2 — areal
   density, the quantity DXA reports — and M_s falls out of the same solve and is
   thrown away, which is precisely how the soft tissue stops mattering. */
export function decompose(sc) {
  const b = basis();
  const det = b.bLo * b.sHi - b.bHi * b.sLo;
  const n = sc.nx * sc.nz;
  const bmd = new Float32Array(n);
  for (let k = 0; k < n; k++) {
    // M_s falls out of the same solve and is DISCARDED — that discarding is the whole
    // trick, and why a pad of fat over the spine does not change the answer
    bmd[k] = Math.max(0, (sc.lo[k] * b.sHi - sc.hi[k] * b.sLo) / det) * HA_FRACTION;
  }
  return { bmd, det, basis: b };
}

// (the lumbar levels are found in core/dxaSpine.js, the hip's two zones in core/dxaFemur.js)

/* One entry point for every site, so every caller (the scan, Auto-detect zones, the tests) analyses a
   study the same way and none has to know which bone it is holding. It puts the zones it found on the
   scan (sc.zones), where a hand can move them. */
export function analyse(sc, bmd) {
  sc.paint = null; sc.bone = sc.vert = null;
  let axes = null;
  if (isForearm(sc.region)) {
    const f = findForearm(sc, bmd);
    axes = f ? f.axes : null; sc.zones = f && !axes.why ? { ra: axes.ra, rb: axes.rb } : null;
  } else sc.zones = autoZones(sc, bmd);
  sc.axes = axes;
  return { rois: zoneRois(sc, bmd), axes };
}
/* The zones of a study after a hand has moved or painted them: the pixels counted, and the numbers. */
export function rezone(sc) { sc.rois = measure(sc, sc.bmdMap, zoneRois(sc, sc.bmdMap)); return sc; }

/* ---- the forearm ---------------------------------------------------------------
   ISCD's forearm site is the 33 % (one-third) radius of the NON-dominant forearm: a region of the
   radius centred a third of the forearm's length above the ulnar styloid. Nearly all cortical
   bone, which is why it is the site hyperparathyroidism shows first and why it is what is left
   when the spine and hips cannot be measured or the patient is over the table's limit — they sit
   beside the table and lay the forearm on it.

   Two measurements place the region and neither is the machine's alone. The LENGTH is the
   technologist's: ulnar styloid to olecranon with a tape, keyed in. The STYLOID is found in the
   scan, as the console finds it — the tip of the ulna, the reference the region is measured up
   from. This module measures the true versions of both on the volume as well, because the room
   needs them to say where the laser belongs and the tape needs them to have something to read. */
export const FA_SITE = 1 / 3;        // the one-third site, as a fraction of the forearm's length
export const FA_ROI_CM = 2.0;        // the region's height along the shaft

/* THE ULNA, MEASURED ON THE VOLUME (data-index frame, before flips: the anatomy is the same
   whichever way the room lays it). Found by the shapes the forearm makes, not by numbers carried
   from somewhere else:
     - the SHAFT is the longest run of slices cut through exactly two bones: the radius and the
       ulna. The hand has five, the humerus one;
     - the forearm bones are then one 3-D island, flood-filled from the shaft. The elbow joint is
       open in this segmentation, so the island stops at the humerus — while the wrist joint is
       not, so it takes in the carpus and hand too, which costs nothing here;
     - its most proximal point is the OLECRANON, which stands above the radial head;
     - which of the two is the ulna: three centimetres below the olecranon the ulna is the big
       trochlear notch and the radius only its neck. The ulna is the medial bone, which names
       medial without trusting a convention;
     - the STYLOID is the end of the medial border. Walk distally down the ulna's medial edge:
       through the head it moves smoothly, and past the tip of the styloid the most medial bone
       is suddenly something else — the radius or a carpal, centimetres away. */
const faMeasured = new WeakMap();
export function measureForearm(ph) {
  if (!ph?.data) return null;
  if (!faMeasured.has(ph.data)) faMeasured.set(ph.data, measureForearmRaw(ph));
  return faMeasured.get(ph.data);
}
function measureForearmRaw(ph) {
  const aOf = boneEquivById();
  const { nx, ny, nz, data, vs } = ph;
  const sl = nx * ny;
  const isB = (k) => { const id = data[k]; return id < aOf.length && aOf[id] >= 0.35; };
  const lab = new Int32Array(sl), stack = new Int32Array(sl);
  // 2-D islands of bone in slice z (4-connected), optionally only where `keep` says
  const blobs = (z, keep) => {
    lab.fill(0);
    const out = [];
    for (let i = 0; i < sl; i++) {
      const k = z * sl + i;
      if (lab[i] || !(keep ? keep(z, i) : isB(k))) continue;
      const b = { n: 0, sx: 0, sy: 0, xa: nx, xb: -1, i };
      let sp = 0; stack[sp++] = i; lab[i] = out.length + 1;
      while (sp) {
        const j = stack[--sp], x = j % nx, y = (j / nx) | 0;
        b.n++; b.sx += x; b.sy += y; if (x < b.xa) b.xa = x; if (x > b.xb) b.xb = x;
        for (const q of [x > 0 ? j - 1 : -1, x < nx - 1 ? j + 1 : -1, y > 0 ? j - nx : -1, y < ny - 1 ? j + nx : -1]) {
          if (q < 0 || lab[q] || !(keep ? keep(z, q) : isB(z * sl + q))) continue;
          lab[q] = out.length + 1; stack[sp++] = q;
        }
      }
      b.cx = b.sx / b.n; b.cy = b.sy / b.n;
      out.push(b);
    }
    return out;
  };
  const cm2 = vs[0] * vs[1];
  // 1. the shaft: the longest run of slices through exactly two bones of real size
  let run = null, cur = null;
  for (let z = 0; z < nz; z += 2) {
    const two = blobs(z).filter((b) => b.n * cm2 > 0.4).length === 2;
    if (two) { if (!cur) cur = { a: z, b: z }; else cur.b = z; }
    else if (cur) { if (!run || cur.b - cur.a > run.b - run.a) run = cur; cur = null; }
  }
  if (cur && (!run || cur.b - cur.a > run.b - run.a)) run = cur;
  if (!run || (run.b - run.a) * vs[2] < 8) return null;          // no forearm in this volume
  const zm = Math.round((run.a + run.b) / 2);
  // 2. the forearm bones as one island, in a box from below the wrist to above the elbow
  const zA = Math.max(0, run.a - Math.round(14 / vs[2])), zB = Math.min(nz - 1, run.b + Math.round(8 / vs[2]));
  const mask = new Uint8Array(sl * (zB - zA + 1));
  const inM = (z, i) => z >= zA && z <= zB && mask[(z - zA) * sl + i] === 1;
  const fill = new Int32Array(Math.min(mask.length, 4e6));
  let fp = 0;
  for (const b of blobs(zm).filter((q) => q.n * cm2 > 0.4)) {
    const k = (zm - zA) * sl + b.i;
    if (!mask[k]) { mask[k] = 1; fill[fp++] = k; }
  }
  while (fp) {
    const k = fill[--fp], i = k % sl, z = (k / sl | 0) + zA, x = i % nx, y = (i / nx) | 0;
    const nb = [x > 0 ? k - 1 : -1, x < nx - 1 ? k + 1 : -1, y > 0 ? k - nx : -1, y < ny - 1 ? k + nx : -1,
      z > zA ? k - sl : -1, z < zB ? k + sl : -1];
    for (const q of nb) {
      if (q < 0 || mask[q] || !isB(q + zA * sl)) continue;
      if (fp >= fill.length) continue;                            // (a runaway island: stop growing)
      mask[q] = 1; fill[fp++] = q;
    }
  }
  // 3. the olecranon: the island's most proximal 2 mm. +z is superior in the house frame.
  let zTop = -1;
  for (let z = zB; z >= zA && zTop < 0; z--) for (let i = 0; i < sl; i++) if (mask[(z - zA) * sl + i]) { zTop = z; break; }
  const centroid = (za, zb, pick) => {
    let sx = 0, sy = 0, sz = 0, n = 0;
    for (let z = za; z <= zb; z++) for (let i = 0; i < sl; i++) {
      if (!inM(z, i) || (pick && !pick(z, i))) continue;
      sx += i % nx; sy += (i / nx) | 0; sz += z; n++;
    }
    return n ? [sx / n, sy / n, sz / n] : null;
  };
  const olec = centroid(zTop - Math.max(1, Math.round(0.2 / vs[2])), zTop);
  // 4. which bone is the ulna, and so which way is medial
  const zu = Math.min(run.b, zTop - Math.round(3 / vs[2]));
  const pair = blobs(zu, inM).filter((b) => b.n * cm2 > 0.1).sort((p, q) => q.n - p.n);
  const medX = pair.length >= 2 ? Math.sign(pair[0].cx - pair[1].cx) || 1 : 1;
  // 5. the styloid: down the ulna's medial border until it breaks
  const edgeAt = (z) => {
    let e = -Infinity;
    for (let i = 0; i < sl; i++) if (inM(z, i)) { const v = medX * (i % nx); if (v > e) e = v; }
    return e;
  };
  const JUMP = 0.4 / vs[0];
  let prev = edgeAt(zm), tip = zm;
  for (let z = zm - 1; z >= zA; z--) {
    const e = edgeAt(z);
    if (!Number.isFinite(e) || Math.abs(e - prev) > JUMP) break;
    prev = e; tip = z;
  }
  // the tip itself: the island the medial-most bone belongs to, in the last slice of the ulna
  const tb = blobs(tip, inM).sort((p, q) => medX * (q.xa + q.xb) - medX * (p.xa + p.xb))[0];
  const styl = tb ? [tb.cx, tb.cy, tip] : [0, 0, tip];
  // 6. the length, and the one-third site: the bones' centroid in a 2 cm slab there
  const d = [0, 1, 2].map((k) => (olec[k] - styl[k]) * vs[k]);
  const len = Math.hypot(d[0], d[1], d[2]);
  const u = d.map((v) => v / len);
  const tOf = (z, i) => ((i % nx) - styl[0]) * vs[0] * u[0] + (((i / nx) | 0) - styl[1]) * vs[1] * u[1] + (z - styl[2]) * vs[2] * u[2];
  const c33 = centroid(zA, zB, (z, i) => Math.abs(tOf(z, i) - len * FA_SITE) <= FA_ROI_CM / 2);
  return { styl, olec, c33, len, medX };
}

/* A data-index point into the room, through the phantom's own flips, rotation and placement —
   the inverse of the map trace() applies to its rays. `rotate: false` gives the rest frame, before
   the operator has turned anything. */
function volToWorld(ph, p, rotate = true) {
  const n = [ph.nx, ph.ny, ph.nz];
  const g = [0, 1, 2].map((k) => ((ph.flip[k] ? n[k] - 1 - p[k] : p[k]) + 0.5) * ph.vs[k] - ph.extent[k] / 2);
  const c = [0, 1, 2].map((k) => (ph.min[k] + ph.max[k]) / 2);
  const R = rotate && ph.rotated ? ph.rot : null;
  if (!R) return [c[0] + g[0], c[1] + g[1], c[2] + g[2]];
  return [c[0] + R[0] * g[0] + R[1] * g[1] + R[2] * g[2], c[1] + R[3] * g[0] + R[4] * g[1] + R[5] * g[2],
    c[2] + R[6] * g[0] + R[7] * g[1] + R[8] * g[2]];
}
/* The forearm as it lies on the table now: styloid, olecranon and the one-third site in room
   cm; which way along the table the elbow is (up) and which way across it is medial (med, in
   room x — columns of the scan rise with it); and how far the forearm is from lying straight
   along the table (yaw) and flat on it (pitch), in degrees. */
export function forearmWorld(ph, rotate = true) {
  if (ctx && ctx.S.subject !== 'upperextremity') return null;
  const m = measureForearm(ph);
  if (!m) return null;
  const W = (p) => volToWorld(ph, p, rotate);
  const styl = W(m.styl), olec = W(m.olec), site = W(m.c33);
  const ulnaSite = W(m.styl.map((v, k) => v + (m.olec[k] - v) * FA_SITE));
  const up = Math.sign(olec[2] - styl[2]) || 1;
  const a = [0, 1, 2].map((k) => (olec[k] - styl[k]) * up);
  const deg = 180 / Math.PI;
  return { styl, olec, site, len: m.len, up, med: Math.sign(ulnaSite[0] - site[0]) || 1,
    axis: a, yaw: Math.atan2(a[0], a[2]) * deg, pitch: Math.atan2(a[1], Math.hypot(a[0], a[2])) * deg };
}
/* The rotate and tilt that lay this forearm straight along the table and flat on it — what the
   free-scanning preset does for the operator, as it parks the arm at the spine's mark. The
   object turns as Rz·Ry·Rx: tilt about x first brings the forearm's rise to zero, then the turn
   about the vertical swings it parallel to the table. */
export function forearmAlignment(ph) {
  const fa = forearmWorld(ph, false);
  if (!fa) return null;
  const [ax, ay, az] = fa.axis;
  const rx = Math.atan(ay / az);
  const z1 = Math.sin(rx) * ay + Math.cos(rx) * az;
  const ry = Math.atan(-ax / z1);
  return { x: Math.round(rx * 180 / Math.PI), y: Math.round(ry * 180 / Math.PI) };
}

/* ---- the one-third region, found in the scan ----------------------------------------
   Rows are along the forearm (+row toward the elbow when sc.forearm.up is +1) and columns across
   it, medial toward higher columns when sc.forearm.med is +1. The analysis:
     1. starts on the shaft, at the proximal end of the field, where every row crosses two bones;
     2. walks DISTALLY down the medial border — the ulna's — until it breaks: the styloid's tip;
     3. goes back up the forearm by a third of the keyed-in length, and there
     4. takes the RADIUS — the lateral of the two bones — over a 2 cm band. Its edges follow the
        bone, as the femoral regions do, so what is averaged is mineral and not the gap between
        the bones.
   If the two bones overlap in the band — the forearm rolled toward pronation, the radius crossed
   over the ulna — there is one run where there should be two, and the region says so rather than
   averaging both bones as one. */
export function findForearm(sc, bmd) {
  const { nz, px } = sc, fa = sc.forearm;
  if (!fa) return null;
  const up = fa.up >= 0 ? 1 : -1, med = fa.med >= 0 ? 1 : -1, runsAt = (r) => forearmRuns(sc, bmd, r);
  const edge = (runs) => (med > 0 ? Math.max(...runs.map((q) => q.b)) : -Math.min(...runs.map((q) => q.a)));
  // 1. the most proximal row that crosses both bones
  let r0 = -1;
  for (let k = 0; k < nz && r0 < 0; k++) { const r = up > 0 ? nz - 1 - k : k; if (runsAt(r).length >= 2) r0 = r; }
  if (r0 < 0) return { axes: { why: 'no forearm in the field' } };
  // 2. down the medial border to the styloid's tip
  const JUMP = 0.4 / px;
  let prev = edge(runsAt(r0)), sR = r0, broke = false;
  for (let r = r0 - up; r >= 0 && r < nz; r -= up) {
    const runs = runsAt(r);
    if (!runs.length) { broke = true; break; }
    const e = edge(runs);
    if (Math.abs(e - prev) > JUMP) { broke = true; break; }
    prev = e; sR = r;
  }
  // 3. a third of the forearm up from the tip
  const siteRow = sR + up * (fa.len * FA_SITE) / px;
  const h = FA_ROI_CM / 2 / px;
  const ra = Math.round(siteRow - h), rb = Math.round(siteRow + h);
  const axes = { styloidRow: sR, siteRow, ra, rb, len: fa.len };
  // a border that runs off the distal edge of the field never found its tip: the laser is too
  // far up the forearm, and a region measured from the edge of the picture is measured from nothing
  if (!broke || sR === r0) return { axes: { ...axes, why: 'the ulnar styloid is not in the field' } };
  if (ra < 0 || rb > nz) return { axes: { ...axes, why: 'the one-third site is outside the field' } };
  // 4. (the radius over the band is taken by zoneRois) whether there are two bones to tell apart there
  let overlap = 0; for (let r = ra; r < rb; r++) if (runsAt(r).length === 1) overlap++;
  axes.overlap = overlap > (rb - ra) / 4;
  return { axes };
}

/* ---- the numbers on the report ---------------------------------------------
   BMC is the mineral actually in the box (g); AREA is the box's projected area (cm2);
   BMD is one divided by the other. That order matters — BMD is a RATIO, which is why a
   bigger box does not automatically mean a bigger number, and why moving an ROI edge
   changes the answer in a way the operator has to own. */
export function measure(sc, bmd, rois) {
  const a = sc.px * sc.px, CAL = calFor(sc.region);        // cm2 per pixel; the site's calibration
  return rois.map((r) => {
    let bmc = 0, n = 0;
    for (let k = 0; k < r.mask.length; k++) if (r.mask[k]) { bmc += bmd[k] * a; n++; }
    const area = n * a, raw = area > 0 ? bmc / area : 0;
    return { ...r, area, bmcRaw: bmc, bmc: bmc * CAL, bmdRaw: raw, bmd: raw * CAL };
  });
}

/* Young-adult and age-matched reference values, g/cm2 — the shape of an NHANES-style
   table, kept small and explicit. T compares against a 30-year-old of the same sex;
   Z against someone the patient's own age, which is why an elderly patient can be
   osteoporotic by T and perfectly ordinary by Z. */
export const REF = {
  spine: { f: { yMean: 1.047, ySD: 0.110 }, m: { yMean: 1.087, ySD: 0.120 } },
  /* The hip's two diagnostic zones, each with its own reference (NHANES III): the neck is thinner than
     the total. `hip` is the total's other name. */
  neck:  { f: { yMean: 0.858, ySD: 0.120 }, m: { yMean: 0.934, ySD: 0.130 } },
  total: { f: { yMean: 0.942, ySD: 0.122 }, m: { yMean: 1.031, ySD: 0.134 } },
  hip:   { f: { yMean: 0.942, ySD: 0.122 }, m: { yMean: 1.031, ySD: 0.134 } },
  /* THE ONE-THIRD RADIUS, on the same scale as the rows above (these are Hollowgic/NHANES III
     numbers: the spine's 1.047 +- 0.110 and the total hip's 0.942 +- 0.122 are exactly theirs).
     Peak BMD 0.694 g/cm2, population SD 0.060 — the ISCD DXA Atlas case "Improper Forearm
     Acquisition", which quotes the one-third radius against the ultradistal (0.694 vs 0.443,
     SDs 0.060 vs 0.058) to show what a region placed too far distally does to a T-score. The
     SD is a twelfth of the mean where the spine's is a tenth: the site is nearly all cortex,
     which varies less between people than trabecular bone does.
     No male table comes with it, so men are scored against the same one. That is also what
     ISCD (2019) recommends for men at every site — a uniform white female reference — so it is
     the defensible choice, not only the available one; the report says so. */
  radius33: { f: { yMean: 0.694, ySD: 0.060 }, m: { yMean: 0.694, ySD: 0.060 } },
};
/* THE SPINE'S LEVELS EACH HAVE THEIR OWN: L1 is thinner than L4 in everybody. Women's peak means from a
   Hollowgic report's own columns (BMD over its per cent of peak: 0.925, 1.028, 1.084, 1.116, and 1.047 for
   the four together); men's are those in the same proportion. With a vertebra left out, the rest are held
   to the mean of just those levels, as the console's own tables do: against L1-L4 a spine without its L1
   would read denser than it is. site: 'L2', or 'L1,L2,L4', or any name in REF. */
const LEVEL_PEAK = { L1: 0.925, L2: 1.028, L3: 1.084, L4: 1.116 }, FOUR = (0.925 + 1.028 + 1.084 + 1.116) / 4;
export function refOf(site, sex) {
  if (REF[site]) return REF[site][sex];
  const S = REF.spine[sex], l = site.split(','), k = S.yMean / REF.spine.f.yMean;
  return { yMean: l.length > 1 ? S.yMean * l.reduce((s, q) => s + LEVEL_PEAK[q], 0) / l.length / FOUR : LEVEL_PEAK[l[0]] * k, ySD: S.ySD };
}
export const spineSite = (labels) => (labels.length === 4 || !labels.length ? 'spine' : labels.slice().sort().join(','));
export function ageMean(site, sex, age) {
  const r = refOf(site, sex);
  // bone is held to about the young-adult value to 40, then lost — ~0.5 %/yr at the
  // spine, faster through the menopausal decade for women
  const t = Math.max(0, age - 40);
  const rate = sex === 'f' ? 0.0060 : 0.0040;
  const extra = sex === 'f' ? 0.04 * Math.min(1, Math.max(0, (age - 48) / 8)) : 0;
  return r.yMean * (1 - rate * t - extra);
}
export function scores(bmdVal, site, sex, age) {
  const r = refOf(site, sex);
  return { T: (bmdVal - r.yMean) / r.ySD, Z: (bmdVal - ageMean(site, sex, age)) / r.ySD };
}
export function diagnosis(T) {
  return T >= -1 ? 'Normal' : T > -2.5 ? 'Osteopenia' : 'Osteoporosis';
}
/* WHICH SCORE CLASSIFIES. The WHO categories are defined on T, and ISCD applies them only to
   postmenopausal women and men of 50 and over. Below 50 (premenopausal women, younger men) the
   report classifies on Z: at or below -2.0 is "below the expected range for age", above it is
   "within", and osteoporosis is not diagnosed on BMD alone. The simulation has no menopausal
   status, so 50 stands in for it, as it does on most consoles. `by` says which score decided;
   `cls` is the CSS suffix for the banner. */
export const ISCD_Z_AGE = 50;
export function classify(T, Z, age) {
  if (age < ISCD_Z_AGE) {
    const below = Z <= -2.0;
    return { label: below ? 'Below expected range for age' : 'Within expected range for age',
             by: 'Z', cls: below ? 'below' : 'within' };
  }
  const label = diagnosis(T);
  return { label, by: 'T', cls: label.toLowerCase() };
}

/* A VERTEBRA OUT OF STEP WITH THE NEXT. ISCD: one whose T-score differs by more than 1.0 from its
   neighbour's may be left out. Which of them: as few as leave the rest within it, and the denser of two
   before the other (a sound one between two spoilt ones costs more to lose than both of them), since a
   fracture, a worn joint, cement and metal all read too dense. */
export const STEP_T = 1.0;
export function oddLevels(rois, sex, age) {
  const l = counted(rois).slice().sort(levelOrder).map((r) => ({ label: r.label, T: scores(r.bmd, r.site, sex, age).T }));
  const steps = (q) => q.slice(1).reduce((m, v, i) => Math.max(m, Math.abs(v.T - q[i].T)), 0), most = steps(l), cost = l.map((q, i) => ([l[i - 1], l[i + 1]].some((o) => o && q.T - o.T > STEP_T) ? 1 : 2.5)); let best = null;
  for (let k = 0; k < 1 << l.length; k++) {
    const stay = l.filter((_, i) => !(k >> i & 1)), out = l.filter((_, i) => k >> i & 1); if (!stay.length && l.length || steps(stay) > STEP_T) continue;
    const dense = out.reduce((s, q) => s + q.T, 0), c = cost.reduce((s, v, i) => s + (k >> i & 1 ? v : 0), 0); if (!best || c < best.c || (c === best.c && dense > best.dense)) best = { out, dense, c };
  }
  return { odd: best.out.map((q) => q.label), most };
}
/* The same bone in two studies: a spine with a level left out of either is compared without it in both. */
export function pairOf(cur, prev) {
  const has = (e) => new Set(counted(e.rois || []).map((r) => r.label)), a = has(cur), b = has(prev), same = a.size === b.size && [...a].every((l) => b.has(l));
  if (cur.region !== 'spine' || same) return { cur: cur.mean, prev: prev.mean, span: cur.span, same: true };
  const both = [...a].filter((l) => b.has(l)), of = (e) => { let m = 0, s = 0; for (const r of e.rois) if (both.includes(r.label)) { m += r.bmc; s += r.area; } return s > 0 ? m / s : 0; };
  return both.length > 1 ? { cur: of(cur), prev: of(prev), span: spineSpan(both), same: false } : null;
}

function setStatus(t) { const el = $('dxStatus'); if (el) el.textContent = t; }

/* ---- display ---------------------------------------------------------------- */
/* The study on the small film. The zones are adjusted in the Image view (dxaEdit.js). */
export function render(sc, bmd, upto, part = null) {
  const film = $('film'); if (!film || !sc) return;
  const g = film.getContext('2d');
  if (film.width !== 330 || film.height !== 440) { film.width = 330; film.height = 440; }
  g.fillStyle = '#000'; g.fillRect(0, 0, film.width, film.height);
  drawStudy(g, sc, place(sc, film.width, film.height), { map: bmd || sc.lo, part, zones: !part && D.showRois });
  $('noexp')?.style.setProperty('display', 'none');
  const tl = $('fnTL'); if (tl) tl.textContent = `DXA ${REGIONS[sc.region]?.label || ''}`;
  const br = $('fnBR'); if (br) br.textContent = `${E_LO} / ${E_HI} keV`;
}

/* ---- the report -------------------------------------------------------------
   The classic output: a row per level, the L1-L4 mean that the diagnosis is actually
   made on, and the T-score against the -1.0 / -2.5 lines. The raw uncalibrated density
   rides along in the last column so the calibration is visible rather than assumed. */
/* THE DIAGNOSIS IS THE LOWER OF TWO SITES. WHO/ISCD apply the thresholds at the femoral neck
   AND the total hip and classify on whichever is worse; scoring the total alone let a neck at
   T -2.6 sit under a "Normal" banner because the trochanter held the total up. The headline
   area and mass stay on the total hip — that is the site a follow-up is tracked on — but the
   T and Z that drive the banner come from the deciding site, and say which it was.
   Pure, so the rule can be tested without a scan. */
export function hipDiagnosis(rois, sex, age) {
  const tot = rois.find((r) => r.label === 'Total') || rois[0];
  if (!tot) return { mean: 0, T: 0, Z: 0, totT: 0, totZ: 0, area: 0, bmc: 0, site: 'total hip', dx: classify(0, 0, age).label };
  const sT = scores(tot.bmd, 'total', sex, age);
  const neck = rois.find((r) => r.label === 'Neck');
  const sN = neck ? scores(neck.bmd, 'neck', sex, age) : null;
  // the lower site on whichever score classifies: Z below 50, T from 50 (classify)
  const k = age < ISCD_Z_AGE ? 'Z' : 'T';
  const useNeck = !!(sN && sN[k] < sT[k]);
  const s = useNeck ? sN : sT;
  return { mean: tot.bmd, T: s.T, Z: s.Z, totT: sT.T, totZ: sT.Z, area: tot.area, bmc: tot.bmc,
           site: useNeck ? 'femoral neck' : 'total hip', dx: classify(s.T, s.Z, age).label };
}
/* What a study comes to, put on the scan: the spine's levels added up, the hip classified on the lower
   of its two zones (which overlap, so they are never added), the forearm on its one. */
export const levelOrder = (a, b) => a.label.localeCompare(b.label);      // L1 to L4; Neck, then Total
export function score(sc, who = D) {
  const sex = who?.sex || 'f', age = who?.age || 60, rows = (sc.rois || []).slice().sort(levelOrder);
  sc.dxSite = undefined; sc.totT = sc.totZ = undefined; sc.nodx = false; sc.site = chartSite(sc.region); sc.span = isForearm(sc.region) ? 'Radius 33%' : 'Total hip';
  if (!rows.length) return Object.assign(sc, { mean: 0, T: 0, Z: 0, dx: 'No zones', areaT: 0, bmcT: 0 });
  if (sc.region === 'spine') {
    // (ISCD: every vertebra that can be read; two are enough to report, one is not)
    const use = counted(rows), l = use.map((r) => r.label); sc.span = spineSpan(l); sc.site = l.length > 1 ? spineSite(l) : l[0] || 'spine'; sc.nodx = l.length < 2;
    let bmcT = 0, areaT = 0; for (const r of use) { bmcT += r.bmc; areaT += r.area; }
    const mean = areaT > 0 ? bmcT / areaT : 0, s = scores(mean, sc.site, sex, age);
    Object.assign(sc, { mean, T: s.T, Z: s.Z, areaT, bmcT });
  } else if (isForearm(sc.region)) {
    const r = rows[0], s = scores(r.bmd, 'radius33', sex, age);
    Object.assign(sc, { mean: r.bmd, T: s.T, Z: s.Z, areaT: r.area, bmcT: r.bmc, dxSite: '33% radius' });
  } else {
    const h = hipDiagnosis(rows, sex, age);
    Object.assign(sc, { mean: h.mean, T: h.T, Z: h.Z, areaT: h.area, bmcT: h.bmc, totT: h.totT, totZ: h.totZ, dxSite: h.site });
  }
  sc.dx = sc.nodx ? ONE : classify(sc.T, sc.Z, age).label;
  return sc;
}
export const ONE = 'One vertebra: no diagnosis';
// whose bone it is: the console's patient for the scan just made, the patient of the day for an older one
const whoOf = (sc) => (sc !== scan && sc.entry ? sc.entry : D);
export function report(sc) {
  const tb = $('dxTable'); if (!tb || !sc.rois) return;
  const who = whoOf(sc), sex = who.sex || 'f', age = who.age || 60;
  score(sc, who); dueUI();
  if (isForearm(sc.region)) { reportForearm(sc, tb, sex, age); return; }
  if (!sc.rois.length) { tb.innerHTML = `<div class="dxdx dx-below">No zones</div>`; return; }
  const spine = sc.region === 'spine', rows = sc.rois.slice().sort(levelOrder), cl = sc.nodx ? { label: ONE, cls: 'below' } : classify(sc.T, sc.Z, age);
  const line = (r) => {
    const q = scores(r.bmd, r.site, sex, age);
    return `<tr${r.out ? ' class="out"' : ''}><td>${NAME[r.label] || r.label}</td><td>${r.area.toFixed(1)}</td><td>${r.bmc.toFixed(2)}</td>`
      + `<td><b>${r.bmd.toFixed(3)}</b></td><td>${q.T.toFixed(1)}</td><td class="dxraw">${r.bmdRaw.toFixed(2)}</td></tr>`;
  };
  tb.innerHTML = '<table class="dxtab"><tr><th>Zone</th><th>Area<br><small>cm²</small></th>'
    + '<th>BMC<br><small>g</small></th><th>BMD<br><small>g/cm²</small></th><th>T</th>'
    + '<th class="dxraw">raw</th></tr>' + rows.map(line).join('')
    + (spine ? `<tr class="dxsum"><td>${sc.span}</td><td>${sc.areaT.toFixed(1)}</td><td>${sc.bmcT.toFixed(2)}</td>`
        + `<td><b>${sc.mean.toFixed(3)}</b></td><td><b>${sc.T.toFixed(1)}</b></td><td class="dxraw">—</td></tr>` : '')
    + '</table>'
    + `<div class="dxdx dx-${cl.cls}">${cl.label} &middot; T ${sc.T.toFixed(1)} &middot; Z ${sc.Z.toFixed(1)}`
    + (spine ? '' : ` <span class="dxsite">(${sc.dxSite})</span>`)
    + (cl.by === 'Z'
      ? `<small>Under ${ISCD_Z_AGE} (ISCD): classified by Z &middot; below the expected range for age at Z &le; &minus;2.0 &middot; the WHO T-score categories do not apply</small></div>`
      : `<small>WHO: normal &ge; &minus;1.0 &middot; osteopenia &minus;1.0 to &minus;2.5 &middot; osteoporosis &le; &minus;2.5</small></div>`);
  renderSerial();
}
/* THE FOREARM'S PAGE is one region and one row: ISCD diagnoses on the 33 % radius and recommends
   no other forearm region, so the ultradistal and the ulna, which a console would also print,
   are not offered as things to read. The note says where the region came from — a third of the
   keyed-in length above the styloid — because that length is the operator's and is the first
   thing to check when a forearm result surprises. */
function reportForearm(sc, tb, sex, age) {
  const r = sc.rois[0];
  const why = sc.axes?.why;
  if (!r) {
    tb.innerHTML = `<div class="dxdx dx-below">No region &middot; ${why || 'the radius was not found'}`
      + '<small>Re-centre the laser an inch distal of the ulnar styloid and scan again.</small></div>';
    return;
  }
  const s = scores(r.bmd, 'radius33', sex, age), cl = classify(s.T, s.Z, age);
  tb.innerHTML = '<table class="dxtab"><tr><th>Region</th><th>Area<br><small>cm²</small></th>'
    + '<th>BMC<br><small>g</small></th><th>BMD<br><small>g/cm²</small></th><th>T</th><th>Z</th>'
    + '<th class="dxraw">raw</th></tr>'
    + `<tr class="dxsum"><td>${r.label}</td><td>${r.area.toFixed(1)}</td><td>${r.bmc.toFixed(2)}</td>`
    + `<td><b>${r.bmd.toFixed(3)}</b></td><td><b>${s.T.toFixed(1)}</b></td><td>${s.Z.toFixed(1)}</td>`
    + `<td class="dxraw">${r.bmdRaw.toFixed(2)}</td></tr></table>`
    + `<div class="dxnote">Centred ${(sc.forearm.len * FA_SITE).toFixed(1)} cm above the ulnar styloid: a third of the `
    + `${sc.forearm.len.toFixed(1)} cm forearm length keyed in (styloid to olecranon).`
    + (sc.axes?.overlap ? ' <b>The radius and ulna overlap in the region</b> &mdash; the forearm is rolled; lay it flat and rescan.' : '')
    + '</div>'
    + `<div class="dxdx dx-${cl.cls}">${cl.label} &middot; T ${s.T.toFixed(1)} &middot; Z ${s.Z.toFixed(1)} <span class="dxsite">(33% radius)</span>`
    + (cl.by === 'Z'
      ? `<small>Under ${ISCD_Z_AGE} (ISCD): classified by Z &middot; below the expected range for age at Z &le; &minus;2.0</small></div>`
      : '<small>WHO: normal &ge; &minus;1.0 &middot; osteopenia &minus;1.0 to &minus;2.5 &middot; osteoporosis &le; &minus;2.5</small></div>');
  renderSerial();
}

/* ---- the archive ------------------------------------------------------------
   Every completed scan is filed with its picture, its numbers and the patient it
   belongs to, because that is what makes the trend real: a follow-up study is only
   meaningful next to the one before it. The patient identity is invented ONCE and
   then held for the session — a series that renamed the patient between studies
   would teach the opposite of what a trend report is for.
   Ten deep, newest first, matching the x-ray archive. */
export const HISTORY_MAX = 10;
function patientOf() {
  if (D.intake && D.patient?.fromIntake === D.intake.seed) return D.patient;
  if (!D.patient || D.patient.sex !== D.sex) {
    D.patient = makePatient(D.sex, D.age, (D.patientSeed ||= (Math.random() * 4294967296) >>> 0));
    D.patient.sex = D.sex;
  }
  return D.patient;
}
/* A study on file keeps the scan itself (its bone map, its zones, what was painted), so that its zones
   can be adjusted later and laid beside the next one. What the PAGE says is a copy of the numbers, made
   when the report was: the zones can be moved about without the filed report changing under them, until
   Regenerate Report writes it again. */
/* A study's BMD with the scores of that same BMD. A hip's T and Z are those of whichever site classifies
   it, often the neck, while its mean is the total hip's: written side by side they belong to two bones. */
export const headline = (e) => ({ bmd: e.mean, T: e.totT ?? e.T, Z: e.totZ ?? e.Z });
const figures = (sc) => ({
  rois: sc.rois.map((r) => ({ label: r.label, area: r.area, bmc: r.bmc, bmd: r.bmd, site: r.site, out: !!r.out })),
  span: sc.span, site: sc.site, nodx: !!sc.nodx, art: sc.art || null, mean: sc.mean, T: sc.T, Z: sc.Z, dx: sc.dx, dxSite: sc.dxSite, totT: sc.totT, totZ: sc.totZ, area: sc.areaT, bmc: sc.bmcT,
  hand: Math.max(0, ...counted(sc.rois).map((r) => r.hand || 0)), img: studyImage(sc),
});
function entryOf(sc, more = {}) {
  const e = { region: sc.region, regionLabel: REGIONS[sc.region]?.label || sc.region, sc, loss: sc.loss || 0, faLen: sc.forearm?.len ?? null,
    age: D.age, weight: D.weight, sex: D.sex, when: new Date(), patient: patientOf(),
    intake: D.intake ? { indication: D.intake.indication, risks: D.intake.risks.slice(), answers: D.intake.fields.map((f) => [f.q, f.a]) } : null, ...more };
  sc.entry = e; score(sc, e); sc.lo = sc.hi = sc.truth = sc.preview = sc.cvPart = null;     // (the bone map is all it needs from here)
  return Object.assign(e, figures(sc));
}
function put(e) {
  const list = (D.history ||= []); list.push(e); list.sort((a, b) => b.when - a.when);
  while (list.length > HISTORY_MAX) { let i = list.length - 1; for (let k = i; k >= 0; k--) if (list[k].patient.id !== e.patient.id) { i = k; break; } list.splice(i, 1); }
}
function fileStudy(sc) {
  if (!sc?.rois?.length) return null;
  const e = entryOf(sc), again = D.redo; D.redo = null;
  // (a repeat takes the place of the scan it was made for)
  if (again && again.region === e.region && D.history?.includes(again)) D.history.splice(D.history.indexOf(again), 1);
  put(e); match(e); D.view = null;
  renderArchive();
  return e;
}
/* The studies of one patient at one site, newest first: the only ones a trend can be drawn through. */
export const seriesOf = (e, list = D.history || []) => list.filter((h) => h.region === e.region && h.patient.id === e.patient.id);
export function previousOf(e, list) {
  if (!e) return null;
  const l = seriesOf(e, list), i = l.indexOf(e); return l[i + 1] || null;
}
function match(e) { const p = previousOf(e); e.match = p ? { when: p.when, ...judge(e.sc, p.sc, e.sex, e.age) } : null; }
/* Whether two studies can be compared: the zones alike, and no level counted that is out of step with the
   next in either. (Screws in a zone of the same size are still not the same bone.) */
export function judge(sc, prev, sex, age) {
  const c = compareZones(sc, prev); if (sc.region !== 'spine') return c;
  const odd = [sc, prev].flatMap((s) => oddLevels(s.rois || [], sex, age).odd), bad = c.rows.map((r) => r.label).filter((l) => odd.includes(l));
  if (bad.length) { c.fix[c.rescan ? 'push' : 'unshift'](`Leave ${bad.sort().join(', ').replace(/, (?=[^,]*$)/, ' and ')} out`); c.ok = false; }
  return c;
}
/* The study in hand: the one picked from the strip, else the scan just made (one that found nothing to
   measure, or a precision repeat, is shown and not on file), else the newest on file. */
export function shown() {
  if (D.view && D.history?.includes(D.view)) return D.view;
  return scan?.loose || D.history?.[0] || null;
}
function show(e) { D.view = e; if (e?.sc) { render(e.sc, e.sc.bmdMap); report(e.sc); } renderArchive(); }

/* THE STUDY BEFORE THIS ONE. A patient who says they were scanned here before has that scan on file:
   made by the same tracer on the same body, lying as they did that day, with the bone they had then,
   and with the zones the technologist of the day left on it. */
export function filePrior(region) {
  const P = D.intake, v = P?.prior;
  if (!v || !ctx.visitPhantom || ctx.S.subject !== subjectFor(region) || D.region !== region) return null;
  const pt = patientOf(); if ((D.history || []).some((h) => h.prior && h.region === region && h.patient.id === pt.id)) return null;
  const j = v.j, fa = isForearm(region), hip = region === 'hipL' || region === 'hipR', al = fa ? forearmAlignment(ctx.visitPhantom({})) : null;
  const ph = ctx.visitPhantom({ legRot: hip ? 20 + Math.round(j[0] * 3) : 0, x: al?.x || 0, y: (al?.y || 0) + Math.round(j[1] * 1.4) });
  const t = ph?.data ? targetsFor(ph, region) : null; if (!t) return null;
  const sc = scanPhantom(ph, { region, loss: Math.max(0, 1 - (1 - P.loss) * (1 + v.change)), faLoss: fa ? P.faLoss || 0 : 0, headZ: t.z + j[2] * 0.8, crossX: t.x + j[3] * 0.7, art: (P.art || []).filter((a) => a.years > v.years).map((a) => a.k) });
  sc.bmdMap = decompose(sc).bmd; analyse(sc, sc.bmdMap); if (!sc.zones) return null;
  // (whoever read it left out what had to be left out)
  lastHand(sc, j); const gone = new Set((sc.art || []).flatMap((k) => ARTIFACTS[k].levels)); if (region === 'spine' && gone.size) sc.out = [...gone]; rezone(sc);
  const e = entryOf(sc, { prior: true, intake: null, age: +(P.age - v.years).toFixed(1), weight: Math.round(P.weight * (1 + 0.03 * j[4])), when: new Date(Date.now() - v.years * 365.25 * 864e5) });
  put(e); renderArchive();
  return e;
}
/* Whoever analysed it had their own way of placing the zones: a little wider, a line a little lower. */
function lastHand(sc, j) {
  const Z = sc.zones, by = (v, k) => Math.round(Math.sign(v || 1) * (k + Math.abs(v) * 2)), g = (v, a, b) => Math.max(a, Math.min(b, v));
  if (sc.region === 'spine') { Z.x0 = g(Z.x0 - 2 - Math.round(2 * Math.abs(j[5])), 0, Z.x1 - 10); Z.x1 = g(Z.x1 + 2 + Math.round(2 * Math.abs(j[6])), Z.x0 + 10, sc.nx - 1); const i = 1 + Math.floor(Math.abs(j[7]) * 2.99); if (Z.cuts[i + 1] != null) Z.cuts[i] += by(j[5], 3); Z.cuts[0] = g(Z.cuts[0] + by(j[6], 3), 0, Z.cuts[1] - 6); }
  else if (Z.neck) { const d = by(j[5], 3); Z.neck.c = [Z.neck.c[0] + Z.neck.n[0] * Math.abs(d) * 0.6, Z.neck.c[1] + Z.neck.n[1] * Math.abs(d) * 0.6]; Z.neck.len += Math.abs(d); Z.cut = Math.max(0, Z.cut + by(j[6], 4)); } else { const d = g(by(j[5], 3), -Z.ra, sc.nz - Z.rb); Z.ra += d; Z.rb += d; }
}

/* ---- after a hand has been at the zones ---- */
// (dxaEdit.js, the Image view, calls this for every move and every stroke)
export function edited(sc) {
  rezone(sc); sc.dirty = true;
  if (shown()?.sc === sc) render(sc, sc.bmdMap);
  dueUI();
}
function dueUI() {
  const e = shown(), due = !!e?.sc?.dirty && !e.loose, on = !!e && !e.loose && !scanning;
  for (const b of document.querySelectorAll('[data-dx="regen"]')) { b.classList.toggle('due', due); b.disabled = !on; }
  for (const b of document.querySelectorAll('[data-dx="auto"]')) b.disabled = !on;
  $('dxTable')?.classList.toggle('stale', due);
}
export function autoDetect() {
  const e = shown(), sc = e?.sc; if (!sc?.bmdMap || e.loose) return;
  editor?.keep?.(sc);                                   // (it can be undone)
  analyse(sc, sc.bmdMap); edited(sc); editor?.sync?.();
}
/* REGENERATE REPORT: the zones as they now are, measured, scored and written up as this study's report. */
export function regenerate() {
  const e = shown(); if (!e?.sc?.rois?.length || e.loose) return;
  const sc = e.sc; rezone(sc); score(sc, whoOf(sc)); if (sc === scan) { e.age = D.age; e.sex = D.sex; }
  Object.assign(e, figures(sc)); e.analyzed = new Date(); sc.dirty = false; match(e);
  for (const h of seriesOf(e)) if (previousOf(h) === e) match(h);
  render(sc, sc.bmdMap); report(sc); exam?.onReport?.(e);
  setStatus(`Report regenerated: ${e.regionLabel}, BMD ${e.mean.toFixed(3)}, T ${headline(e).T.toFixed(1)}.`);
  ctx.setContent?.('report');
}
/* RESCAN. The scan just made was no good: back to the room to put the arm right, and the next scan of
   the site takes its place. */
export const canRescan = (e) => !!e && !e.prior && e.sc === scan && !scanning && !exam?.noFile?.();
const TOWARD = { top: 'toward the head', bottom: 'toward the feet', left: "toward the patient's left", right: "toward the patient's right" };
export async function rescan() {
  const e = shown(); if (!canRescan(e)) return;
  const cut = cutOff(e.sc, e.sc.bmdMap)[0], up = isForearm(e.region) ? { ...TOWARD, top: 'toward the elbow', bottom: 'toward the hand' } : TOWARD;
  D.redo = e.loose ? null : e; D.view = null;
  if (D.region !== e.region) await useRegion(e.region, { park: false });
  exam?.onRescan?.(e);
  ctx.setContent?.('3d');
  setStatus(cut ? `Rescan. ${cut.text}: move the laser ${up[cut.side]}, then SCAN.` : 'Rescan: check the laser, then SCAN.');
}
/* The trend chart: the same age plot, zoomed onto the span the series actually
   covers, which is how the printout draws it — a follow-up six months later gets
   a decimal-year axis, not twenty years of empty chart. */
function trendChart(cv, entry, hist) {
  const site = chartSite(entry.region);
  const ages = hist.map((h) => h.age);
  const lo = Math.min(...ages), hi = Math.max(...ages);
  const pad = Math.max(0.6, (hi - lo) * 0.15);
  // (each study by the vertebrae it shares with the one on the page)
  const of = (h) => (h === entry ? entry.mean : pairOf(entry, h)?.prev);
  drawAgeChart(cv, { site: entry.site || site, sex: entry.sex,
    points: hist.slice().reverse().map((h) => ({ age: h.age, bmd: of(h) })),
    xMin: +(lo - pad).toFixed(1), xMax: +(hi + pad).toFixed(1) });
}

/* THE TWO BAY VIEWS. Image is the scans, with the zones on them to adjust (dxaEdit.js); Report is their
   pages. Both are the same studies seen two ways, and both can be scrolled back. */
export function dxaImageToBay() { const ok = !!shown() && !!editor?.open?.(); renderArchive(); return ok; }
export function dxaReportToBay() {
  const host = $('dxReportPane'); if (!host) return false;
  const e = shown();
  if (!e || e.loose) { host.innerHTML = '<div class="dxrep-empty">No studies yet. '
    + 'Run a scan and the report is written here.</div>'; return true; }
  const hist = seriesOf(e);
  // the two charts are rendered offscreen and baked into the page as images, so the
  // report is one self-contained block that can be scrolled, printed or saved
  const c1 = document.createElement('canvas'); c1.width = 560; c1.height = 300;
  drawAgeChart(c1, { site: e.site || chartSite(e.region), sex: e.sex,
    points: [{ age: e.age, bmd: e.mean }] });
  const c2 = document.createElement('canvas'); c2.width = 700; c2.height = 260;
  if (hist.length > 1) trendChart(c2, e, hist);
  host.innerHTML = reportHTML(e, hist, { age: c1.toDataURL(), trend: c2.toDataURL() }, D.precision);
  renderArchive();
  return true;
}
/* The strip of stored studies, shared by both views. */
function renderArchive() {
  dueUI(); drawScreen();
  const el = $('dxStrip'); if (!el) return;
  const list = D.history || [], on = shown();
  el.innerHTML = list.map((h, i) => `<button class="dxthumb${h === on ? ' on' : ''}${h.prior ? ' prior' : ''}" `
    + `data-i="${i}" title="${h.regionLabel} · ${fmtDate(h.when)} · BMD ${h.mean.toFixed(3)} · T ${headline(h).T.toFixed(1)}">`
    + (h.img ? `<img src="${h.img}" alt="">` : '')
    + `<span>${h.mean.toFixed(3)}</span></button>`).join('');
}

/* ---- serial scans -----------------------------------------------------------
   The follow-up question is never "what is the density" but "has it changed", and the
   honest answer has to clear the machine's own reproducibility before it means anything.
   A real service quotes ~1 % least-significant-change at the spine; a change smaller
   than that is the machine, not the patient. So the table prints the % change AND says
   whether it clears that bar. */
export const LSC_PCT = 1.5;             // least significant change, % — the bar to clear

/* ---- precision, and the LSC it earns ----------------------------------------------------
   The 1.5 % above is a placeholder, and ISCD says what replaces it: every technologist does a
   PRECISION ASSESSMENT — the same patients scanned repeatedly, getting off the table and back on
   between scans (15 patients x 3, or 30 x 2: 30 degrees of freedom either way) — and the scatter
   of those repeats is what a follow-up change has to clear.
     precision = the root-mean-square SD of the repeats: pool the per-patient variances weighted
       by their degrees of freedom and take the root. Not the mean SD — SDs do not average, the
       variances do (Gluer et al., Osteoporos Int 1995) — and with every patient scanned the same
       number of times it is exactly sqrt(mean of SD^2).
     %CV   = the same pooling over each patient's SD / mean, which is what the ISCD minimums are
       stated in, since it compares a dense skeleton with a thin one.
     LSC   = 2.77 x precision, at 95 % confidence: a change is the difference of TWO measurements,
       each with that error, so its SD is precision x sqrt(2), and 1.96 x sqrt(2) = 2.77.
   ISCD prefers the LSC in g/cm2 (it does not drift with the patient's own BMD), so a follow-up is
   judged on that, with the % alongside. */
export const LSC_Z = 2.77;
/* The poorest precision ISCD accepts from one technologist, %CV, and the LSC that follows (2019
   official positions). Worse than this, retrain and repeat the assessment. */
export const ISCD_MIN_PRECISION = {
  spine: { cv: 1.9, lsc: 5.3, label: 'Lumbar spine' },
  total: { cv: 1.8, lsc: 5.0, label: 'Total hip' },
  neck:  { cv: 2.5, lsc: 6.9, label: 'Femoral neck' },
};
export const ISCD_MIN_DF = 30;
/* groups: one array of BMD values per patient (g/cm2). A patient scanned once tells nothing about
   precision and contributes no degrees of freedom, so is left out rather than counted as zero. */
export function precisionStats(groups) {
  let df = 0, ss = 0, cc = 0, sum = 0, n = 0;
  const per = [];
  for (const g of groups) {
    const k = g.length;
    if (k < 2) continue;
    const m = g.reduce((s, v) => s + v, 0) / k;
    const v = g.reduce((s, x) => s + (x - m) ** 2, 0) / (k - 1);      // the patient's own variance
    per.push({ n: k, mean: m, sd: Math.sqrt(v), cv: 100 * Math.sqrt(v) / m });
    df += k - 1; ss += (k - 1) * v; cc += (k - 1) * (v / (m * m));
    sum += m * k; n += k;
  }
  if (!df) return { df: 0, m: 0, per, rmsSd: 0, cvPct: 0, lscAbs: 0, lscPct: 0, mean: 0 };
  const rmsSd = Math.sqrt(ss / df), cvPct = 100 * Math.sqrt(cc / df);
  return { df, m: per.length, per, mean: sum / n, rmsSd, cvPct, lscAbs: LSC_Z * rmsSd, lscPct: LSC_Z * cvPct };
}
/* Whether an assessment meets ISCD: enough degrees of freedom to be one at all, and a %CV no worse
   than the minimum for the site. */
export function precisionVerdict(site, st) {
  const min = ISCD_MIN_PRECISION[site];
  return { enough: st.df >= ISCD_MIN_DF, ok: !!min && st.df > 0 && st.cvPct <= min.cv, min };
}
/* The LSC a follow-up of this region is judged on: the technologist's own, when an assessment of
   that site is on file, else the placeholder — and it says which, because a significance bar
   nobody measured should never be read as one somebody did. The hip's trend is the total hip. */
export const precisionSite = (region) => (region === 'spine' ? 'spine' : region === 'hipL' || region === 'hipR' ? 'total' : null);
export function lscFor(region, prec) {
  const p = prec?.[precisionSite(region)];
  return p ? { abs: p.lscAbs, pct: p.lscPct, measured: true, when: p.when, df: p.df }
    : { abs: null, pct: LSC_PCT, measured: false };
}
/* Change from the prior study, and whether it clears the LSC: in g/cm2 when the LSC was measured,
   in % against the placeholder otherwise. */
export function changeVs(prev, cur, lsc) {
  const d = cur - prev, pc = 100 * (cur / prev - 1);
  const sig = lsc.abs != null ? Math.abs(d) >= lsc.abs : Math.abs(pc) >= lsc.pct;
  return { d, pc, sig };
}
export function keepScan(sc) {
  if (!sc || !sc.rois) return;
  D.scans.unshift({ region: sc.region, who: patientOf().id, mean: sc.mean, T: headline(sc).T, Z: headline(sc).Z, dx: sc.dx,
                    loss: sc.loss, rois: sc.rois.map((r) => ({ ...r, mask: null, zone: null })), span: sc.span, when: D.scans.length });
  if (D.scans.length > 6) D.scans.length = 6;
  renderSerial();
}
/* The scan a change is measured against: the next older one of the SAME site and patient. Comparing with
   whatever was filed just before meant a spine, a femur, then a spine again showed no change on
   the second spine, and the serial table went blank as soon as sites were interleaved. Newest
   first, as D.scans is kept. */
export function priorScan(list, i) {
  for (let j = i + 1; j < list.length; j++) if (list[j].region === list[i].region && list[j].who === list[i].who) return list[j];
  return null;
}
export function renderSerial() {
  const el = $('dxSerial'); if (!el) return;
  const list = D.scans || [];
  if (!list.length) { el.innerHTML = '<div class="note">No stored scans. KEEP files the current one.</div>'; return; }
  const rows = list.map((s, i) => {
    const prev = priorScan(list, i);
    let chg = '—', cls = '';
    const two = prev && (s.rois && prev.rois ? pairOf(s, prev) : { cur: s.mean, prev: prev.mean });
    if (two) {
      const c = changeVs(two.prev, two.cur, lscFor(s.region, D.precision));
      chg = `${c.pc > 0 ? '+' : ''}${c.pc.toFixed(1)} %`;
      cls = c.sig ? (c.pc < 0 ? 'dxdown' : 'dxup') : 'dxflat';
      if (!c.sig) chg += ' *';
    }
    return `<tr><td>${REGIONS[s.region]?.label.split(' ').pop() || s.region}</td>`
      + `<td>${(100 * s.loss).toFixed(0)} %</td><td><b>${s.mean.toFixed(3)}</b></td>`
      + `<td>${s.T.toFixed(1)}</td><td class="${cls}">${chg}</td></tr>`;
  }).join('');
  // the bar each site is judged against, and where it came from
  const bars = [...new Set(list.map((s) => s.region))].map((r) => {
    const l = lscFor(r, D.precision), name = REGIONS[r]?.label.split(' ').pop() || r;
    return l.measured ? `${name} ${l.abs.toFixed(3)} g/cm² (${l.pct.toFixed(1)} %, your precision assessment)`
      : `${name} ${l.pct} % (placeholder: no precision assessment on file)`;
  });
  el.innerHTML = '<table class="dxtab"><tr><th>Site</th><th>Loss</th><th>BMD</th><th>T</th>'
    + '<th>Change</th></tr>' + rows + '</table>'
    + `<div class="note" style="margin-top:6px">* below the least significant change &mdash; that is `
    + `the machine and the operator, not the patient. LSC: ${bars.join('; ')}.</div>`;
}

/* ---- mode + wiring --------------------------------------------------------- */
export function dxaApplyMode(on) {
  if (!ctx) return;
  dockConsole(on, $('dxScanRow'));
  if (on) {
    if (ctx.S.subject !== subjectFor(D.region)) ctx.setSubject?.(subjectFor(D.region));
    Sound.need('dxa');
    setStatus('Ready — pick a region and scan.');
    D.region = D.region || 'spine';
    setTimeout(() => parkWhenReady(), 60);   // as soon as the subject's volume is in place
  } else abortScan();
  dxaSyncScene();
}

/* THE ROOM'S MACHINE (dxaRoom.js): the table stands still; the arm (pillar, head, and the source
   carriage under the table) travels along it. */
// (the room's model is loaded when the room is built: it needs three.js, and the analysis in this
// module is tested in node without it)
let R3 = null, room = null, aim = null, suite = null, suiteAsked = null, screen = null, block = null, holder = null, legs = null, legsKey = '';
const TABLE_LEN_CM = 263;            // the table's length (dxaRoom.js LOONAR.LEN)
const HOLDER_AT = 67;                 // cm from the thighs' stumps to the foot holder: the heels
export function dxaSyncScene() {
  if (!ctx || !room) return;
  const on = ctx.S.mode === 'dxa';
  room.table.visible = room.arm.visible = on;
  const three = ctx.three;
  if (on) needSuite();
  lightSuite(on);
  if (!on) { dxaHideExtras(); return; }
  syncHead();
  syncProps();
  // A densitometer carries its own source and detector inside the scanning arm, so none of
  // the radiographic room belongs in this scene. syncScene() re-shows that hardware every
  // frame, which is why this runs from there rather than only on the mode switch.
  if (three.tube) three.tube.visible = false;
  if (three.det) three.det.visible = false;
  if (three.detMarks) three.detMarks.visible = false;
  if (three.detArrow) three.detArrow.visible = false;
  if (three.aecGroup) three.aecGroup.visible = false;
  if (three.cr) three.cr.visible = false;
  if (three.lamp) three.lamp.intensity = 0;
}

/* Leaving the mode has to take the laser with it — it is parented to the room, not to the
   rig group, so that it can sit above the patient rather than inside the machine. */
export function dxaHideExtras() {
  aim?.laser({ on: false, x: 0, z: 0, y: 0 });
  for (const o of [block, holder, legs]) if (o) o.visible = false;
}

/* Drive the arm and its laser to wherever the pad has put them. The arm travels along the
   couch only; the laser's cross slides across the table independently, which is what the
   left/right keys on a real console do: they re-centre the measuring field, not the arm.
   During a scan the arm follows the passes (D.scanArmZ) and the laser is off. */
function syncHead() {
  if (!room) return;
  const z = D.scanArmZ ?? D.headZ;
  room.arm.position.set(0, 0, z);
  if (!aim) return;
  const S = ctx.S, on = S.mode === 'dxa', lit = D.scanArmZ == null, ph = on && lit ? ctx.buildPhantom?.() : null, pose = on ? ctx.phantomPose?.() : null;
  aim.laser({ on, lit, x: D.crossX, z: D.headZ, y: skinAt(ph, D.crossX, D.headZ), points: D.points !== false });
  if (on && lit && pose) aim.place(D.region, S.subject, S.voxelModel, pose.flip, pose, isForearm(D.region) ? styloidSkin(ph) : null);
  aim.wear(on && pose && !isForearm(D.region) && S.subject === 'chestabdopelvis' ? wornOn(ph) : [], S.voxelModel, pose);
}
// the metal that can be seen on them (kept while the arm scans over it)
let wornAt = [];
function wornOn(ph) {
  if (!D.art?.length) return (wornAt = []); if (!ph?.data) return wornAt;
  const lm = findLandmarks(ph), L = levelsOf(ph, lm, [0, 1, 2].map((k) => (ph.min[k] + ph.max[k]) / 2)); return (wornAt = seen(D.art, L).map((p) => ({ ...p, x: p.x + L.mid })));
}
// is a place in the room inside the patient, as they are turned
function inBody(ph, p) {
  if (ph.rotated) { const R = ph.rotT, c = [0, 1, 2].map((k) => (ph.min[k] + ph.max[k]) / 2), d = p.map((v, k) => v - c[k]); p = [0, 1, 2].map((k) => c[k] + R[3 * k] * d[0] + R[3 * k + 1] * d[1] + R[3 * k + 2] * d[2]); }
  return ph.idAtWorld(p) > 0;
}
/* How high the patient's skin stands over the pad at (x, z), cm: 0 off the patient. */
function skinAt(ph, x, z) {
  if (ph?.data) for (let y = 38; y > 0; y -= 0.25) if (inBody(ph, [x, y, z])) return y;
  return 0;
}
// the ulnar styloid, on the skin at the forearm's little-finger side and a little above
function styloidSkin(ph) {
  const fa = ph?.data ? forearmWorld(ph) : null; if (!fa) return null;
  const dir = [fa.med * 0.8, 0.6, 0]; let t = 0; while (t < 4 && inBody(ph, fa.styl.map((v, k) => v + dir[k] * t))) t += 0.1;
  return { at: fa.styl.map((v, k) => v + dir[k] * t), dir };
}

/* THE ROOM (dxaSuite.js), loaded when the mode is first opened; in it the machine takes the room's light. */
function needSuite() {
  if (suiteAsked || !ctx.three?.renderer || typeof document === 'undefined') return;
  suiteAsked = during('Loading the bone density room', import('./dxaSuite.js').then((m) => {
    screen = document.createElement('canvas'); screen.width = m.SCREEN.W; screen.height = m.SCREEN.H;
    suite = m.buildSuite(ctx.three.renderer, { screen }); suite.group.visible = false; ctx.three.handGroup.parent.add(suite.group);
    suite.dress = (...g) => m.dress(ctx.three.renderer, ...g.filter(Boolean)); suite.dress(room.table, room.arm, block, holder, legs);
    drawScreen(); dxaSyncScene();
  })).catch((e) => { console.warn('densitometry room unavailable', e); suiteAsked = null; });
}
function lightSuite(on) {
  const { three } = ctx, up = !!suite;
  if (suite) { suite.group.visible = on; if (on) suite.sync({ prop: ctx.S.subject === 'chestabdopelvis' ? D.props : null, sit: isForearm(D.region) ? seatAt() : null }); }
  // (every mode sets its own lights as it is shown: this one touches them only while it is)
  if (on) { if (three.rim) three.rim.intensity = up ? 0 : 0.35; three.amb.intensity = up ? 0.3 : 0.9; three.key.intensity = up ? 0 : 0.9; }
}
/* What the operator's monitor shows: the scan as it is made, then the study with its zones. */
let screenAt = 0;
function drawScreen(st = null) {
  if (!suite) return;
  const now = performance.now(); if (st && now - screenAt < 160) return; screenAt = now;
  const g = screen.getContext('2d'), W = screen.width, H = screen.height, e = shown(), sc = st ? scan : e?.sc, font = (w, s) => { g.font = `${w} ${s}px "Barlow Condensed", Arial, sans-serif`; };
  g.fillStyle = '#10181d'; g.fillRect(0, 0, W, H); g.fillStyle = '#1d4a5c'; g.fillRect(0, 0, W, 44); g.fillStyle = '#e6f2f5'; g.textBaseline = 'middle'; g.textAlign = 'left'; font(700, 27); g.fillText(REGIONS[sc?.region || D.region].label.toUpperCase(), 18, 23);
  g.fillStyle = '#000'; g.fillRect(18, 60, 300, 402); if (sc) { g.save(); g.beginPath(); g.rect(18, 60, 300, 402); g.clip(); g.translate(18, 60); drawStudy(g, sc, place(sc, 300, 402), { map: st ? sc.preview : sc.bmdMap, part: st, zones: !st }); g.restore(); }
  g.textBaseline = 'middle'; g.textAlign = 'left';
  if (st) { font(700, 40); g.fillStyle = '#ffd27a'; g.fillText('SCANNING', 350, 110); font(600, 30); g.fillStyle = '#c9d8de'; g.fillText(`Pass ${st.pass + 1} of ${st.passes}`, 350, 156); g.fillStyle = '#26363e'; g.fillRect(350, 186, 380, 16); g.fillStyle = '#35c6d6'; g.fillRect(350, 186, 380 * st.frac, 16); }
  else if (sc?.rois?.length) sc.rois.forEach((r, i) => { const y = 132 + i * 44; if (!i) { font(600, 23); g.fillStyle = '#6f868f'; g.textAlign = 'right'; g.fillText('g/cm²', 640, 86); g.textAlign = 'left'; } font(600, 29); g.fillStyle = '#9fb3bb'; g.fillText(NAME[r.label] || r.label, 350, y); g.fillStyle = '#eef5f7'; g.textAlign = 'right'; g.fillText(r.bmd.toFixed(3), 640, y); g.textAlign = 'left'; });
  else { font(700, 40); g.fillStyle = '#8fd3a4'; g.fillText('READY', 350, 110); }
  suite.redraw();
}
/* For a forearm the patient sits at the table's side, their elbow level with the arm on it. */
function seatAt() {
  const fa = dxa.forearm(); if (!fa) return null;
  return { x: 72, z: Math.max(-60, Math.min(90, fa.olec[2] + fa.up * 26)), turn: -Math.PI / 2 };
}

/* THE KNEE BLOCK, THE FOOT HOLDER AND THE LEGS. D.props is what the operator has placed:
   'block' (spine), 'holder' (hip) or null. The legs are drawn from the volume's thigh stumps,
   carried with the patient, in the pose the prop gives them; with no prop they lie straight. */
let stumpsFor = null, stumpsRest = null;
function thighStumps(vm) {
  // the volume's INFERIOR end (the landmarks know which way is up), a couple of centimetres in:
  // the tissue lateral of the midline on each side is a thigh, its centroid and radius the
  // stump the phantom leg is drawn from (rest frame, cm). The volume ends a third of the way down
  // the thighs; where they touch they are split at the midline.
  if (stumpsFor === vm && stumpsRest) return stumpsRest;
  stumpsFor = vm; stumpsRest = null;
  if (!vm?.data) return null;
  let up = 1;
  try { const ph = ctx.buildPhantom?.(); if (ph?.data) up = findLandmarks(ph).dirSup || 1; } catch { /* keep +z */ }
  const [nx, ny, nz] = vm.dims, sp = vm.spacingMM.map((v) => v / 10), d = vm.data;
  const end = up > 0 ? 0 : nz - 1, dir = up > 0 ? 1 : -1;
  let k = end;
  const count = (kk) => { let n = 0; for (let j = 0; j < ny; j += 2) for (let i = 0; i < nx; i += 2) if (d[(kk * ny + j) * nx + i]) n++; return n; };
  while (k >= 0 && k < nz && count(k) < 400) k += dir;
  k += dir * Math.round(2 / sp[2]);
  if (k < 0 || k >= nz) return null;
  const st = [{ n: 0, x: 0, y: 0 }, { n: 0, x: 0, y: 0 }];
  for (let j = 0; j < ny; j += 2) for (let i = 0; i < nx; i += 2) {
    if (!d[(k * ny + j) * nx + i]) continue;
    const x = (i - (nx - 1) / 2) * sp[0], y = (j - (ny - 1) / 2) * sp[1];
    if (Math.abs(x) < 2) continue;
    const s2 = st[x < 0 ? 0 : 1]; s2.n++; s2.x += x; s2.y += y;
  }
  if (st.some((q) => q.n < 20)) return null;
  stumpsRest = st.map((q) => ({ p: [q.x / q.n, q.y / q.n, (k - (nz - 1) / 2) * sp[2]],
    r: Math.min(9, Math.max(5.5, Math.sqrt(q.n * 4 * sp[0] * sp[1] / Math.PI) * 0.8)), down: -up }));
  return stumpsRest;
}
function syncProps() {
  if (!R3) return;
  const { buildBlock, buildHolder, buildLegs, BLOCK } = R3;
  if (!block) { block = buildBlock(); ctx.three.handGroup.parent.add(block); }
  if (!holder) { holder = buildHolder(); ctx.three.handGroup.parent.add(holder); }
  // The forearm patient sits beside the table with only the arm on it: no block, no holder, and
  // no legs to draw — the arm volume's lower end is a hand, not a pair of thighs.
  if (ctx.S.subject !== 'chestabdopelvis') {
    block.visible = holder.visible = false; if (legs) legs.visible = false;
    return;
  }
  const pose = ctx.phantomPose?.();
  const st = thighStumps(ctx.S.voxelModel);
  const prop = D.props || null;
  block.visible = prop === 'block'; holder.visible = prop === 'holder';
  if (!pose || !st) { if (legs) legs.visible = false; return; }
  const R = pose.rot, c = pose.center;
  const toRoom = (q) => [c[0] + R[0] * q[0] + R[1] * q[1] + R[2] * q[2], c[1] + R[3] * q[0] + R[4] * q[1] + R[5] * q[2],
    c[2] + R[6] * q[0] + R[7] * q[1] + R[8] * q[2]];
  const stumps = st.map((s) => ({ p: toRoom(s.p), r: s.r }));
  const along = toRoom([0, 0, st[0].down]).map((v, i) => v - c[i]);       // toward the feet, in the room
  const mid = [(stumps[0].p[0] + stumps[1].p[0]) / 2, 0, (stumps[0].p[2] + stumps[1].p[2]) / 2];
  // the block's near face a hand's breadth past the buttocks; the holder between the heels
  const n = Math.hypot(along[0], along[2]) || 1, ax = along[0] / n, az = along[2] / n;
  block.position.set(mid[0] + ax * (12 + BLOCK.D / 2), 0, mid[2] + az * (12 + BLOCK.D / 2));
  block.rotation.y = Math.atan2(ax, az);
  holder.position.set(mid[0] + ax * HOLDER_AT, 0, mid[2] + az * HOLDER_AT);
  holder.rotation.y = Math.atan2(ax, az);
  const key = JSON.stringify([prop, stumps.map((s) => s.p.map((v) => v.toFixed(1))), D.legRot]);
  if (key !== legsKey) {
    legsKey = key;
    if (legs) { legs.parent?.remove(legs); legs.traverse((o) => { if (o.isMesh) o.geometry.dispose(); }); }
    legs = buildLegs(stumps, prop === 'block' ? 'block' : 'holder', along,
      { holderAt: prop === 'holder' ? [holder.position.x, 0, holder.position.z] : null });
    ctx.three.handGroup.parent.add(legs); suite?.dress(legs);
  }
  legs.visible = true;
}

/* WHERE THE ARM IS SUPPOSED TO BE. These are the landmarks a technologist actually uses,
   and the whole point of the pad is that getting them wrong costs you the study:
     AP lumbar spine — the laser sits 1 inch ABOVE the ASIS midline, and the arm sweeps
       from there superiorly to T11, so the field must contain L1-L4 with a slice of T12
       above and the iliac crest below to prove the level count.
     Proximal femur — 2 inches BELOW the greater trochanter, the laser on the midline of
       the femoral shaft, so the neck and trochanteric region both fall in the window.
   Both are expressed against landmarks found in the volume, not against table coordinates,
   so they follow the subject rather than assuming one. */
const INCH = 2.54;
function landmarkTargets() { return targetsFor(ctx.buildPhantom?.(), D.region); }
function targetsFor(ph, region) {
  // At boot there is no subject yet and buildPhantom() hands back an EMPTY phantom, which
  // is truthy — findLandmarks would then walk undefined dimensions and take the rest of
  // initDXA down with it. Check for real data, not just for an object.
  if (!ph || !ph.data || !ph.nz) return null;
  /* The forearm: the cross an inch distal of the ulnar styloid, across the table on the
     forearm's middle at the one-third site, so the field holds both bones where it matters. */
  if (isForearm(region)) {
    const fa = forearmWorld(ph);
    if (!fa) return null;
    return { z: fa.styl[2] - fa.up * INCH, x: fa.site[0], label: '1 in distal of the ulnar styloid, on the forearm' };
  }
  if (ctx.S.subject !== 'chestabdopelvis') return null;      // (the arm, before the torso is back)
  let lm = null;
  try { lm = findLandmarks(ph); } catch { return null; }
  if (!lm) return null;
  const cx = (ph.min[0] + ph.max[0]) / 2;        // the patient's midline on the table
  if (region === 'spine') {
    /* The landmark scan finds the ILIAC CREST, whose summit sits about the L4-L5 interspace.
       The ASIS is a good 7 cm inferior to it — not the 2 cm this used to assume, which put
       the whole field two levels too high and had it analysing T12. From the ASIS the laser
       goes 1 inch up, and that marks the INFERIOR edge of the sweep, so the window opens at
       L5-S1 and runs superiorly to T11-T12. */
    const asis = lm.crestCm - lm.dirSup * 7;
    return { z: asis + lm.dirSup * INCH, x: cx, label: '1 in above the ASIS midline' };
  }
  /* The trochanter is measured off the phantom, not paced out from the crest — but the
     measurement is of the femoral HEAD, used as a stand-in for the trochanter tip on the
     rule that the two lie level. Checked against the rendered study the stand-in runs high
     and inboard: the field wanted another inch and a half down and an inch out to sit over
     the neck. Both corrections belong to the landmark rather than to the field, so that the
     console's "2 in below the greater trochanter" keeps describing where the laser is. */
  const GT_DROP = 1.5 * INCH, GT_LAT = 1.0 * INCH;
  const t = lm.troch?.[region === 'hipL' ? 'L' : 'R'];
  const gt = (t ? t.zCm : lm.crestCm - lm.dirSup * 9) - lm.dirSup * GT_DROP;
  const lat = (t ? t.x : 8) + GT_LAT;
  return { z: gt - lm.dirSup * 2 * INCH, x: cx + (region === 'hipL' ? -lat : lat),
    label: '2 in below the greater trochanter' };
}
/* How far the operator is from that mark, in cm — what the console reports back and what
   the scan field is built around. */
function positionError() {
  const t = landmarkTargets();
  if (!t) return null;
  return { dz: D.headZ - t.z, dx: D.crossX - t.x, target: t };
}
/* Selecting a region parks the arm on that region's landmark, the way pressing a preset on
   a real console drives it there. So the default study is correctly positioned, and driving
   OFF the mark — which the note calls out immediately — is the thing you do on purpose. */
function parkAtLandmark() {
  const t = landmarkTargets();
  if (!t) return false;
  D.headZ = t.z; D.crossX = t.x;
  syncHead(); syncPad();
  return true;
}
/* The patient controls are the room's sliders; moving them as the operator would keeps the
   sliders, the scene and the traced phantom in step. */
function setSlider(id, v) {
  const el = $(id); if (!el) return;
  el.value = v; el.dispatchEvent(new Event('input', { bubbles: true }));
}
/* CHANGING SITE CAN CHANGE PATIENT. The spine and hips are scanned on the torso volume and the
   forearm on the arm, so selecting a region loads its subject, and the pose carried over from the
   last one is cleared: a torso squared on the table has no business keeping the rotation that
   laid an arm straight. Left and right forearm are the same volume, the left mirrored, so
   swapping between them re-syncs the scene without a load. With `park` (free scanning) the
   preset lays the forearm straight and flat and drives the arm to the mark, as it parks at the
   spine's; in an exam that is the operator's job. */
let bringing = 0;                                  // SCAN waits, greyed, until the part it would scan is on the table
export async function useRegion(region, { park = true } = {}) {
  D.region = region;
  document.querySelectorAll('#dxRegionSeg button').forEach((x) => x.classList.toggle('on', x.dataset.region === region));
  const want = subjectFor(region);
  if (ctx.S.subject !== want) {
    setStatus(`Bringing in the ${want === 'upperextremity' ? 'arm' : 'patient'}…`);
    const b = $('dxScan'); bringing++; if (b) b.disabled = true;
    try { await ctx.setSubject?.(want); } finally { bringing--; if (b) b.disabled = bringing > 0; }
    if (D.region !== region) return;               // (another region was picked while it loaded)
    for (const id of ['objRotX', 'objRotY', 'objRotZ', 'objOffX', 'objOffZ']) setSlider(id, 0);
    if (want !== 'chestabdopelvis') D.props = null;
  }
  ctx.syncScene?.();                               // the left forearm is the right one mirrored
  if (park && isForearm(region)) {
    const al = forearmAlignment(ctx.buildPhantom?.());
    if (al) { setSlider('objRotX', al.x); setSlider('objRotY', al.y); }
  }
  syncProps();
  if (park) parkWhenReady();
  else syncPad();
  setStatus(`${REGIONS[region].label} selected — press SCAN.`);
  drawScreen();
}
/* Parking has to wait for the volume. setSubject is async, so a fixed 60 ms delay was a bet
   on the load finishing in time; when it did not, landmarkTargets() had no phantom to read
   and the arm simply stayed where it was — parked over the middle of the chest instead of
   the lumbar spine, which is the first thing you see on entering the mode. Keep asking until
   the anatomy can answer. */
function parkWhenReady(tries = 30, lastZ = null, stable = 0) {
  const t = landmarkTargets();
  // Parking on the FIRST answer is not enough either: while the new volume is still coming
  // in, buildPhantom() hands back whatever is loaded, findLandmarks measures that, and the
  // arm is confidently parked on the wrong patient. Keep parking until the landmark stops
  // moving — two identical answers mean the anatomy underneath has settled.
  if (t) {
    D.headZ = t.z; D.crossX = t.x;
    syncHead(); syncPad();
    stable = (lastZ != null && Math.abs(t.z - lastZ) < 0.01) ? stable + 1 : 0;
    if (stable >= 1) return;
    lastZ = t.z;
  }
  if (tries > 0) setTimeout(() => parkWhenReady(tries - 1, lastZ, stable), 120);
}
function nudge(dir) {
  const STEP = 1;                                  // cm per press, then repeat on hold
  if (dir === 'sup') D.headZ += STEP;
  else if (dir === 'inf') D.headZ -= STEP;
  else if (dir === 'left') D.crossX -= STEP;       // toward the patient's right
  else if (dir === 'right') D.crossX += STEP;
  D.headZ = Math.max(-TABLE_LEN_CM / 2 + 40, Math.min(TABLE_LEN_CM / 2 - 40, D.headZ));
  D.crossX = Math.max(-25, Math.min(25, D.crossX));
  syncHead(); syncPad();
}
/* The readouts, and the coaching line. It names the landmark rather than the number,
   because "5 cm inferior of the mark" is what a supervisor would actually say. */
function syncPad() {
  const hv = $('dxHeadV'); if (hv) hv.textContent = `${D.headZ.toFixed(0)} cm`;
  const cv = $('dxCrossV'); if (cv) cv.textContent = `${D.crossX.toFixed(0)} cm`;
  const note = $('dxPosNote'); if (!note) return;
  const e = positionError();
  if (!e) { note.textContent = 'Drive the arm over the region of interest.'; return; }
  const near = Math.abs(e.dz) <= 2 && Math.abs(e.dx) <= 2;
  if (near) {
    note.innerHTML = `<b style="color:#3fd07a">On the mark</b> &mdash; laser is at the `
      + `${e.target.label}. Scan will demonstrate the required anatomy.`;
    return;
  }
  const zs = Math.abs(e.dz) <= 2 ? '' :
    `${Math.abs(e.dz).toFixed(0)} cm ${e.dz > 0 ? 'superior' : 'inferior'} of the mark`;
  const xs = Math.abs(e.dx) <= 2 ? '' :
    `${Math.abs(e.dx).toFixed(0)} cm ${e.dx > 0 ? 'left' : 'right'} of ${isForearm(D.region) ? "the forearm's middle" : 'the midline'}`;
  note.innerHTML = `<b style="color:#e8b552">Off the mark</b> &mdash; `
    + [zs, xs].filter(Boolean).join(', ') + `. Correct is the ${e.target.label}.`;
}

function buildRig() {
  const { three } = ctx;
  Promise.all([import('./dxaRoom.js'), import('./dxaAim.js')]).then(([m, a]) => {
    R3 = m;
    room = m.buildLoonar();
    room.table.visible = room.arm.visible = false;
    three.handGroup.parent.add(room.table, room.arm);
    aim = a.buildAim(three.handGroup.parent, room.head);
    dxaSyncScene();
  });
}

/* The guided exam (dxaExam.js) hangs its checks on the scan here. */
let exam = null, editor = null;
export function registerExam(hooks) { exam = hooks; }
export function registerEditor(hooks) { editor = hooks; }        // the Image view (dxaEdit.js)
export const dxa = {
  get D() { return D; }, get ctx() { return ctx; }, REGIONS, scanPlan, positionError, landmarkTargets,
  parkAtLandmark, syncHead: () => { syncHead(); syncPad(); }, syncProps: () => syncProps(), setStatus,
  isScanning: () => scanning, abortScan, findLandmarks, lastScan: () => scan, useRegion, setSlider,
  forearm: () => { const ph = ctx.buildPhantom?.(); return ph?.data ? forearmWorld(ph) : null; },
  forearmAlignment: () => forearmAlignment(ctx.buildPhantom?.()),
  scanNow, decompose, analyse, measure, renderSerial, filePrior,
};

export function initDXA(context) {
  ctx = context;
  D = ctx.S.dxa;
  buildRig();
  $('dxScan')?.addEventListener('click', () => {
    if (scanning) return;
    const why = exam?.canScan?.();
    if (why) { setStatus(why); return; }
    Sound.resume?.();
    setStatus('Scanning…');
    acquire(
      (st) => {
        if (scan) render(scan, scan.preview, null, st);
        drawScreen(st); suite?.xray(true);
        D.scanArmZ = st.armZ; syncHead();
        if (room) { room.sweep.position.x = st.sweepX; room.sweep.material.opacity = st.sweep > 0 && st.sweep < 1 ? 0.85 : 0; }
        setStatus(`Scanning… pass ${st.pass + 1} of ${st.passes} · ${Math.round(100 * st.frac)} %`);
      },
      (sc) => {
        D.scanArmZ = null; syncHead(); suite?.xray(false);
        if (room) room.sweep.material.opacity = 0;
        const { bmd } = decompose(sc);
        sc.bmdMap = bmd;
        const loose = () => { sc.loose = { region: sc.region, regionLabel: REGIONS[sc.region].label, sc, loose: true, sex: D.sex, age: D.age, when: new Date(), patient: patientOf() }; D.view = null; renderArchive(); };
        /* An analysis that throws used to take the whole completion callback with it: no zones, no
           report, no error, and a status line still reading Done, which looks like an answer. Say so
           instead, and still show the picture that was acquired. */
        try { sc.rois = measure(sc, bmd, analyse(sc, bmd).rois); } catch (err) {
          console.error('DXA analysis failed', err);
          sc.rois = []; sc.axes = null; sc.zones = null; loose();
          render(sc, bmd);
          setStatus(`Scan complete — zone analysis failed (${err.message}).`);
          return;
        }
        // (a precision repeat is not a patient's study: filed, it turned up in the next patient's
        // trend as a follow-up; and a scan with nothing in it to measure is shown, not filed)
        const e = exam?.noFile?.() ? null : (filePrior(sc.region), fileStudy(sc));
        if (!e) loose();
        render(sc, bmd); report(sc);
        const cut = cutOff(sc, bmd);
        setStatus(cut.length ? `${REGIONS[sc.region].label}: ${cut[0].text.replace(/^[A-Z](?=[a-z])/, (c) => c.toLowerCase())}.` : `Done — ${REGIONS[sc.region].label}.`);
        exam?.onScanDone?.(sc);
        if (ctx.S.bayContent === 'image' || ctx.S.bayContent === 'report') ctx.setContent?.(ctx.S.bayContent);
      },
      // each pass: the arm steps, and steps audibly
      () => Sound.play('dxaStep'));
  });
  $('dxLoss')?.addEventListener('input', (e) => {
    D.loss = (+e.target.value) / 100;
    const el = $('dxLossV'); if (el) el.textContent = `${Math.round(D.loss * 100)} %`;
    setStatus(D.loss ? `Skeleton at ${(100 * (1 - D.loss)).toFixed(0)} % mineral — rescan to see it.`
                     : 'Skeleton at full mineral.');
  });
  $('dxArt')?.addEventListener('change', (e) => { D.art = e.target.value ? [e.target.value] : null; syncHead(); setStatus(D.art ? `${ARTIFACTS[e.target.value].label}: scan to see it.` : 'Nothing over the bone.'); });
  $('dxKeep')?.addEventListener('click', () => { keepScan(scan); setStatus('Scan filed to the series.'); });
  $('dxClear')?.addEventListener('click', () => { D.scans.length = 0; renderSerial(); });
  document.querySelectorAll('#dxSexSeg button').forEach((b) => {
    b.addEventListener('click', () => {
      D.sex = b.dataset.sex;
      document.querySelectorAll('#dxSexSeg button').forEach((x) => x.classList.toggle('on', x === b));
      if (scan && scan.rois) report(scan);      // same bones, different reference
    });
  });
  $('dxAge')?.addEventListener('input', (e) => {
    D.age = +e.target.value;
    const el = $('dxAgeV'); if (el) el.textContent = D.age;
    if (scan && scan.rois) report(scan);        // only Z moves — T has no age in it
  });
  $('dxLeg')?.addEventListener('input', (e) => {
    D.legRot = +e.target.value;
    const d = D.legRot, el = $('dxLegV');
    if (el) el.textContent = d === 0 ? '0°' : d > 0 ? `${d}° in` : `${-d}° out`;
    if (!/^hip/.test(D.region)) return;          // (the leg is no part of the other scans)
    const seen = scan?.region === D.region && scan.rois ? ' Scan again and watch the femoral neck.' : '';
    setStatus((d >= 15 && d <= 25 ? 'Leg in the brace.' : 'Leg out of the brace.') + seen);
  });
  $('dxWt')?.addEventListener('input', (e) => {
    D.weight = +e.target.value;
    const el = $('dxWtV'); if (el) el.textContent = `${D.weight} kg`;
  });
  document.querySelectorAll('#dxRegionSeg button').forEach((b) => {
    // (in an exam the operator positions and drives the arm to the mark: the preset does not)
    b.addEventListener('click', () => { if (!scanning) useRegion(b.dataset.region, { park: !exam?.active?.() }); });
  });
  // ---- the arm pad. Held keys repeat, because nudging 20 cm one press at a time is not
  // how anyone drives a real console.
  document.querySelectorAll('#dxPad .dxpad-b').forEach((b) => {
    let t = null, rep = null;
    const go = () => nudge(b.dataset.nudge);
    const start = (e) => { e.preventDefault(); go();
      t = setTimeout(() => { rep = setInterval(go, 70); }, 380); };
    const stop = () => { clearTimeout(t); clearInterval(rep); t = rep = null; };
    b.addEventListener('pointerdown', start);
    b.addEventListener('pointerup', stop);
    b.addEventListener('pointerleave', stop);
    b.addEventListener('pointercancel', stop);
  });
  $('dxLaserHome')?.addEventListener('click', () => { D.crossX = 0; syncHead(); syncPad(); });
  $('dxPoints')?.addEventListener('change', (e) => { D.points = e.target.checked; syncHead(); });
  $('dxSpeed')?.addEventListener('change', (e) => { D.scanSpeed = e.target.checked ? 5 : 1; });
  // clicking a stored study brings it up, in whichever of the two views is showing
  $('dxStrip')?.addEventListener('click', (e) => {
    const b = e.target.closest('.dxthumb'), h = b && D.history?.[+b.dataset.i]; if (!h || scanning) return;
    show(h);
    if (ctx.S.bayContent === 'report') dxaReportToBay(); else dxaImageToBay();
  });
  // the small film opens the Image view, where the zones are adjusted
  $('film')?.addEventListener('click', () => { if (ctx.S.mode === 'dxa' && shown() && !scanning) ctx.setContent?.('image'); });
  $('dxShowRois')?.addEventListener('change', (e) => { D.showRois = e.target.checked; const q = shown(); if (q?.sc) render(q.sc, q.sc.bmdMap); editor?.sync?.(); });
  document.addEventListener('click', (e) => {
    const b = e.target.closest?.('[data-dx]'); if (!b || b.disabled) return;
    if (b.dataset.dx === 'auto') autoDetect(); else if (b.dataset.dx === 'regen') regenerate(); else if (b.dataset.dx === 'rescan') rescan();
  });
  if ($('dxArt')) $('dxArt').innerHTML = '<option value="">None</option>' + Object.entries(ARTIFACTS).map(([k, a]) => `<option value="${k}">${a.label}</option>`).join('');
  dueUI();
  syncPad();
  if (typeof window !== 'undefined') window.__dxa = () => ({ D, scan, acquire, decompose, basis,
    E_LO, E_HI, REGIONS, findLevels, analyse, shown, previousOf, cutOff, compareZones, filePrior, regenerate, rescan, edited, measure, scores, diagnosis, ageMean, REF, CAL,
    THREE: ctx.THREE, ARTIFACTS, oddLevels, pairOf,
    room, aim, suite, scanPlan, thighStumps: () => thighStumps(ctx.S.voxelModel),
    landmarkTargets, positionError, parkAtLandmark, nudge,
    scanNow, findForearm, forearm: dxa.forearm, precisionStats, lscFor, useRegion, isScanning, abortScan });
}
