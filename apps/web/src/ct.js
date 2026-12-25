// CT mode — Phase 1: mode toggle, CT bed + isocentre laser in the 3D bay, the CT
// acquisition settings, and the start/abort/table console with its symbol icons.
//
// Later phases add: scout acquisition (AP + Lateral), the interactive scan box,
// timed table motion, scan execution + sounds, and transverse reconstruction.
//
// The module is given the app-glue handles it needs via initCT({...}); it keeps
// its own 3D objects (bed, laser) and overrides scene visibility in ctSyncScene(),
// which app.js calls at the end of syncScene().

import { Spectrum } from './core/spectrum.js';
import { Materials, BodyMaterials } from './core/materials.js';
import { muOverBins, muAtEnergy } from './core/voxelPhantom.js';
import { BOTTLES } from './core/injector.js';
import { NS as CONTRAST_NS, groupFireTime, afterGroupTime } from './core/contrast.js';
import { Sound } from './audio/sound.js';
import { ctdiVol, phantomFor, groupDose, monitorDose, axialDose, effectiveMAs, effectiveDose, ssdeFactor, waterEqDiameterCm, doseCheck, DOSE_CHECK, CTDIW_REF } from './core/ctDose.js';
import { AXIAL_COVERAGE_MM, AXIAL_SCOUT_S, axialCollimationMM, axialRows, axialExposureS, axialScoutRange, axialWindow, fitAxialRange } from './core/ctAxial.js';
import * as Con from './core/ctConsole.js';
import { widest, WATCH } from './core/ctWatch.js';
import { landDepth, restOf } from './core/ctLand.js';
import { roiStats } from './core/ctRoi.js';
import { trackShot } from './ctTrackShot.js';
import { LEADS, makeEcg } from './core/ecg.js';
import { makeEcgPanel } from './ctEcg.js';
import { buildGantryModel, buildCouchModel, useThree } from './ctModel.js';
import { during, opening } from './loading.js';

let ctx = null;
let couch = null, gantry = null, gantrySpin = null;  // couch pallet (moves) + gantry ring (static) + rotor (turns while scanning, inside the shell)
let couchBase = null, gantryShell = null;            // vendor exterior: static pedestal + housing cover — shown in the Orbit PoV only
let boreFrameRing = null;                            // bare bore-framing ring for the AP / Lat planning views (hidden in Orbit)
let setGantryTilt = null, setRotorBeam = null;                             // lights the tube's port while the rotor turns
let setCouchTop = null;                              // raises the table body (couchBase) to the couch top
let scanMarkers = null;               // usability aid: coloured lines at scan start/end + a direction arrow
let laserTop = null, laserSide = null; // projected alignment lasers (SpotLights) + their cookies
let laserTopTex = null, laserSideTex = null;
let laserCone = [];                    // the wide-cone edge lasers (±80 mm), lit in an Axial plan

const SLICE_MM = [0.625, 1.25, 2.5, 5, 10];   // slice-thickness stations
const MM_PER_UNIT = 10;                        // 1 world unit = 10 mm
const ISO_Y = 6;                               // gantry vertical isocentre (bore centre, world units)
const BORE_R = 35;                             // bore hole radius (world units) → 700 mm bore, real-CT scale
// scout field of view (mm across the image). Equal for AP and LAT so the two
// scouts share the SAME aspect ratio and the scan box is a circular FOV (cylinder).
const SCOUT_FOV_MM = 180;                       // default (hand); the chest widens it (see S.ct.scoutFovMM)
const scoutFov = () => (ctx && ctx.S.ct.scoutFovMM) || SCOUT_FOV_MM;   // scan/scout FOV width (mm), subject-adaptive
// CT patient vertical position (world units) for the current table height. Default
// table height (0) centres the patient at the gantry isocentre.
function ctPatientY() { return ISO_Y + (restOf(ctx.S.subject).y + ctx.S.ct.tableY) / MM_PER_UNIT; }
const ctPatientX = () => ctx.S.ct.patient.x - restOf(ctx.S.subject).x / MM_PER_UNIT;     // the body in the middle of the couch

const scanLenU = () => ctx.S.ct.scanLen / MM_PER_UNIT;             // scan length in world units
// Head-first is the only orientation: the couch always feeds the patient INTO the
// gantry (world -z), advancing the table position in the inferior (+I) direction.
// table position -> "I###.0" (inferior), "S###.0" (superior), or "0.0" (mm, rounded
// to the nearest mm so only a .0 decimal is ever shown)
function fmtTablePos(mm) { const r = Math.round(mm); return r > 0 ? 'I' + r.toFixed(1) : r < 0 ? 'S' + (-r).toFixed(1) : '0.0'; }

// CT protocols. Each sets a predetermined scout range and an anatomical isocentring
// landmark (General Electrons convention). `start` is the table position (landmark-relative, mm) of
// the scout's superior edge — negative = superior of the landmark; `len` is the scout
// length. The landmark 2-char shorthand (SN/IC/XY/OM) is where the tech sets table 0,
// so the scout start is usually NOT 0 (e.g. a CAP is set at the sternal notch, but the
// coverage begins above it, clear of the lung apices). `len:0` = use the full model.
const LANDMARKS = { SN: 'Sternal notch', IC: 'Iliac crest', XY: 'Xiphoid', OM: 'Orbital margin', MM: 'Medial malleolus' };
const CT_PROTOCOLS = [
  { id: 'whole',     name: 'Whole scout',              land: '',   start: 0,    len: 0 },
  { id: 'cap',       name: 'Chest / Abdomen / Pelvis', land: 'SN', start: -80,  len: 720 },
  { id: 'chest',     name: 'Chest',                    land: 'SN', start: -40,  len: 340 },
  { id: 'abdomen',   name: 'Abdomen',                  land: 'XY', start: -20,  len: 300 },
  { id: 'abdpelvis', name: 'Abdomen / Pelvis',         land: 'XY', start: -20,  len: 490 },
  { id: 'lspine',    name: 'Lumbar Spine',             land: 'IC', start: -180, len: 300 },
  // the head on the Skull (0.6 mm, its OML square to the long axis, as a head is laid for CT)
  { id: 'head',      name: 'Head',                     land: 'OM', start: -130, len: 170, subject: 'skull' },
  { id: 'neck',      name: 'Neck',                     land: 'SN', start: -230, len: 260 },
  // the ankle and foot on the Foot (the foot and the distal third of the leg, a tenth of the leg's
  // volume): zeroed at the medial malleolus. The ankle from 10 cm above the joint (the distal tibia
  // and fibula, the syndesmosis) through the calcaneus; the foot, standing at 90 degrees to the
  // leg, lies within 8 cm below the joint (its sole), so a short range takes it heel to toes
  { id: 'ankle',     name: 'Ankle',                    land: 'MM', start: -100, len: 170, subject: 'foot' },
  { id: 'foot',      name: 'Foot',                     land: 'MM', start: -30,  len: 120, subject: 'foot' },
];
const ctProtocol = (id) => CT_PROTOCOLS.find((p) => p.id === (id || ctx.S.ct.protocol)) || CT_PROTOCOLS[0];
// scout's superior-edge table position (landmark-relative). Every displayed table
// position is this offset + the physical scout coordinate; the recon geometry stays in
// scout coordinates (0..scanLen), so this is purely a readout re-labelling.
const scanStartMM = () => ctx.S.ct.scanStart || 0;

// one of the two curved keys that drive the couch: the same outline turned over, the picture the right way round
function inOut(out) {
  const id = out ? 'ctkO' : 'ctkI', x = out ? 17 : 20, key = 'M46 4 C56 2 61 8 58.5 16 C52.5 34 52.5 46 59 64 C63 76 58 84 48 82.5 C32 78 14 62 5 48 C2 43 3 38 7 33 C18 20 32 8 46 4 Z';
  return '<svg viewBox="0 0 66 87" aria-hidden="true"><defs><linearGradient id="' + id + '" x1="0" y1="0" x2="0.35" y2="1"><stop offset="0" stop-color="#7fa9d2"/><stop offset=".35" stop-color="#46749f"/><stop offset="1" stop-color="#2a5580"/></linearGradient></defs>' +
    '<g' + (out ? ' transform="translate(66 0) scale(-1 1)"' : '') + '><path d="' + key + '" fill="url(#' + id + ')" stroke="#0a0d18" stroke-width="2.6"/>' +
    '<path d="M11 36 C22 23 34 13 47 9 M14 39 C25 26 36 17 50 14" fill="none" stroke="#d7e6f5" stroke-opacity=".5" stroke-width="1.6" stroke-linecap="round"/></g>' +
    '<g transform="translate(' + x + ' 0)" fill="#fff"><path d="M0 20 H8 V31 L5.5 35.5 H0 Z M0 51.5 H5.5 L8 56 V67 H0 Z"/><path d="M-3 40.5 C-2 38.6 2 38.6 3.2 40.4 C9 39 15 39.4 21 40.6 L27.5 38.6 V47.5 H-3 Z"/>' +
    (out ? '<path d="M12 25.6 H18.5 V21 L27 28 L18.5 35 V30.4 H12 Z"/>' : '<path d="M27 25.6 H20.5 V21 L12 28 L20.5 35 V30.4 H27 Z"/>') + '</g></svg>';
}
// one of the Cannon's two oval keys that slide the couch sideways, as they are seen from the patient's feet:
// the patient end-on, moved off the couch top towards where the arrow points
function slideKey(right) {
  const id = right ? 'ctkR' : 'ctkL', m = right ? 1 : -1, x = 23 + 2.6 * m, c = 23 - 2.6 * m;
  return '<svg viewBox="0 0 46 56" aria-hidden="true"><defs><linearGradient id="' + id + '" x1="0.1" y1="0" x2="0.75" y2="1"><stop offset="0" stop-color="#5fd0ff"/><stop offset=".45" stop-color="#1fb0f8"/><stop offset="1" stop-color="#0a93ee"/></linearGradient></defs>' +
    '<ellipse cx="23" cy="28" rx="21.5" ry="26.5" fill="#0b56d6" stroke="#0a0d18" stroke-width="1.6"/><ellipse cx="23.8" cy="28" rx="18.6" ry="24" fill="url(#' + id + ')"/><path d="M10 17 C13 9.5 18 6 24 5.6" fill="none" stroke="#e6f8ff" stroke-opacity=".75" stroke-width="1.8" stroke-linecap="round"/>' +
    '<g fill="none" stroke="#0c3aa8" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><path d="M' + (x - 6.5 * m) + ' 18.6 H' + (x + 6.5 * m) + ' M' + (x + 2.8 * m) + ' 15.2 L' + (x + 6.8 * m) + ' 18.6 L' + (x + 2.8 * m) + ' 22"/>' +
    '<path d="M' + (x - 9) + ' 32 C' + (x - 9) + ' 28.6 ' + (x - 5) + ' 26.2 ' + x + ' 26.2 C' + (x + 5) + ' 26.2 ' + (x + 9) + ' 28.6 ' + (x + 9) + ' 32 C' + (x + 9) + ' 34.4 ' + (x + 7) + ' 35 ' + (x + 5) + ' 35 H' + (x - 5) + ' C' + (x - 7) + ' 35 ' + (x - 9) + ' 34.4 ' + (x - 9) + ' 32 Z M' + (x - 3.6) + ' 34.800 V30.4 C' + (x - 3.6) + ' 28.4 ' + (x + 3.6) + ' 28.4 ' + (x + 3.6) + ' 30.4 V34.8" stroke-width="1.9"/>' +
    '<path d="M' + (c - 9.5) + ' 43.4 V39.4 H' + (c + 9.5) + ' V43.4"/></g></svg>';
}
// Button glyphs, drawn exactly to spec.
const SYM = {
  // START: an equilateral diamond with a centre vertical line touching top & bottom vertices
  start: '<svg viewBox="0 0 24 24" aria-hidden="true">' +
         '<path class="stroke" d="M12 2.5 L21.5 12 L12 21.5 L2.5 12 Z"/>' +
         '<path class="stroke" d="M12 2.5 L12 21.5"/></svg>',
  // ABORT: a circle with an inscribed equilateral triangle (each vertex on the circle)
  abort: '<svg viewBox="0 0 24 24" aria-hidden="true">' +
         '<circle class="stroke" cx="12" cy="12" r="9"/>' +
         '<path class="stroke" d="M12 3 L19.79 16.5 L4.21 16.5 Z"/></svg>',
  // TABLE: a 4-way direction arrow
  table: '<svg viewBox="0 0 24 24" aria-hidden="true"><path class="stroke" d="' +
         'M12 2.5 L12 21.5 M2.5 12 L21.5 12 ' +
         'M12 2.5 L9.2 5.3 M12 2.5 L14.8 5.3 M12 21.5 L9.2 18.7 M12 21.5 L14.8 18.7 ' +
         'M2.5 12 L5.3 9.2 M2.5 12 L5.3 14.8 M21.5 12 L18.7 9.2 M21.5 12 L18.7 14.8"/></svg>',
  // ISOCENTRE, as on the gantry's own lit key: the bore cut through the middle, the alignment lamp in
  // its top half, and the patient's head, face up, with the light line across it.
  iso: '<svg viewBox="0 0 88 88" aria-hidden="true"><g fill="currentColor">' +
       '<path d="M29 11 H55 V28 L47.5 36 H36.5 L29 28 Z"/>' +
       '<path d="M43.5 38.6 C45 37.9 46 37.6 47 36.9 L48 36.4 L49 38.2 L51.6 40.6 L59.5 37.8 L60.4 50 L53.3 48.8 C50 52.2 44.5 52.2 42 49.1 C39.4 45.6 40 40.6 43.5 38.6 Z"/>' +
       '<path d="M36.5 53.5 H47.5 L55 61.5 V78 H29 V61.5 Z"/></g>' +
       '<g fill="none" stroke="#04123c" stroke-width="1.5" stroke-linecap="round"><circle cx="42" cy="23" r="4.8" fill="#04123c"/>' +
       '<path d="M42 28 V36 M42.6 38 V51 M35.4 23 H32.6 M48.6 23 H51.4 M37.4 18.4 L35.6 16.6 M46.6 18.4 L48.4 16.6 M37.4 27.6 L35.6 29.4 M46.6 27.6 L48.4 29.4"/>' +
       '<path d="M40 14.4 H44" stroke-width="2.6" stroke-linecap="butt"/></g><circle cx="46.6" cy="42" r=".9" fill="#04123c"/></svg>',
  // TABLE IN / OUT: the pair of curved keys either side of the height keys, the couch going through the bore
  tableIn: inOut(false), tableOut: inOut(true), tableLeft: slideKey(false), tableRight: slideKey(true),
  // TABLE UP / DOWN: an up/down arrow over a reclining patient on the couch.
  tableUp: '<svg viewBox="0 0 24 24" aria-hidden="true">' +
           '<path class="stroke" d="M7 8 L12 3.5 L17 8"/><path class="stroke" d="M12 3.7 L12 10"/>' +
           '<circle cx="7.3" cy="14.6" r="1.5" fill="currentColor"/>' +
           '<path class="stroke" d="M9.2 16 Q13 14 16.8 16"/>' +
           '<path class="stroke" d="M4.5 17.7 H19.5 M6.6 17.9 V20.8 M17.4 17.9 V20.8"/></svg>',
  tableDown: '<svg viewBox="0 0 24 24" aria-hidden="true">' +
             '<path class="stroke" d="M7 6 L12 10.5 L17 6"/><path class="stroke" d="M12 4 L12 10.3"/>' +
             '<circle cx="7.3" cy="14.6" r="1.5" fill="currentColor"/>' +
             '<path class="stroke" d="M9.2 16 Q13 14 16.8 16"/>' +
             '<path class="stroke" d="M4.5 17.7 H19.5 M6.6 17.9 V20.8 M17.4 17.9 V20.8"/></svg>',
  // MOVE TO SCAN: a reclining patient on the couch feeding right into the gantry (arrow)
  moveScan: '<svg viewBox="0 0 24 24" aria-hidden="true">' +
            '<circle cx="5.4" cy="10" r="1.6" fill="currentColor"/>' +
            '<path class="stroke" d="M7.4 11.5 Q10.6 9.7 13.4 11.5"/>' +
            '<path class="stroke" d="M2.8 13.4 H14.4 M4.4 13.6 V16.2 M12.8 13.6 V16.2"/>' +
            '<path class="stroke" d="M16.4 8.4 H21.4 M19.2 6.2 L21.6 8.4 L19.2 10.6"/></svg>',
};

export function initCT(context) {
  useThree(context.THREE, context.RoundedBoxGeometry);
  ctx = context;
  // a new subject brings its own whole-model scout range (app.js); an Axial plan keeps its cone
  window.addEventListener('radsim:subject', () => { fitSfovToSubject(); keepAxialScout(); });
  buildCTScene();
  injectSymbols();
  wireModeToggle();
  wireCTSettings();
  wireScoutTable();
  wireCTConsole();
  initScanBoxes();
  wireStorage();
  ctx.S.ct.ecg = makeEcg(); ecg = makeEcgPanel({ $: ctx.$, state: () => ctx.S.ct.ecg, rate: () => +ctx.$('ctrstHr')?.value || 72, changed: () => { drawTopScreen(); emit('ecg'); } });
  setInterval(() => { if (ctx.S.mode === 'ct' && ecg.tick() && ecg.ready() && ctx.S.ct.pov === 'orbit') drawTopScreen(); }, 30);
  wireSliceViewer();
  wireRecons();
  wireScoutZoom();
  applyMode(ctx.S.mode);        // establish initial (x-ray) state + body class
  booted = true;                // from here on, entering a room fetches what it needs
  // keep the scout panels row-locked at the shared scale when the window resizes
  window.addEventListener('resize', () => {
    if (ctx.$('ctScouts')?.classList.contains('show')) layoutScouts();
  });
}

// Build the CT rig. Two separate groups so the machine behaves like a real CT:
//   couch  = pad + rail  -> MOVES (table travel in z, table height in y)
//   gantry = bore ring   -> STATIC (never moves; the patient travels through it)
// Plus two projected alignment lasers (SpotLights, like the x-ray light field).
function buildCTScene() {
  const { THREE, three } = ctx;

  // ---- CT machine: couch pallet (moves), couch base/pedestal (static), gantry housing (static) ----
  // The vendor-accurate cover, control panels and pedestal are built in rebuildCTModel() so the
  // whole rig can be re-skinned when the vendor toggle flips (General Electrons Optimo ↔ Cannon/Toshibuzz Aqualion).
  couch = new THREE.Group(); couch.visible = false; three.scene.add(couch);        // sliding pallet (patient lies here; top at local y=0)
  couchBase = new THREE.Group(); couchBase.visible = false; three.scene.add(couchBase);   // pedestal + foot (static, Orbit PoV only)
  gantry = new THREE.Group(); gantry.visible = false; three.scene.add(gantry);      // bore ring + housing cover (static)
  rebuildCTModel();

  // ---- scan-range markers (usability aid, not physical) ----
  // green line = scan START (at the isocentre), red line = scan END, orange arrow = the
  // direction the couch feeds during the scan. Positioned/sized in ctSyncScene.
  scanMarkers = new THREE.Group();
  const barGeo = new THREE.BoxGeometry(1, 0.25, 0.25);
  const mkBar = (color) => new THREE.Mesh(barGeo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9 }));
  const startBar = mkBar(0x39ff8a), endBar = mkBar(0xff5a5a);
  startBar.name = 'start'; endBar.name = 'end';
  const arrow = new THREE.Mesh(new THREE.ConeGeometry(1.4, 4, 16), new THREE.MeshBasicMaterial({ color: 0xffb23e }));
  arrow.name = 'arrow'; arrow.rotation.x = Math.PI / 2;   // point along +z by default
  scanMarkers.add(startBar, endBar, arrow);
  scanMarkers.visible = false; three.scene.add(scanMarkers);

  // ---- projected alignment lasers ----
  // Red SpotLights whose cookie (map) is a laser pattern: the map is white only on
  // the laser lines, so the red light lands only there, projected onto whatever
  // surface it hits (patient + couch) — exactly like the collimator light field.
  const mkLaser = (drawCookie) => {
    const SZ = 256;
    const cv = document.createElement('canvas'); cv.width = cv.height = SZ;
    drawCookie(cv);
    const tex = new THREE.CanvasTexture(cv);
    tex.minFilter = THREE.LinearFilter; tex.magFilter = THREE.LinearFilter;
    const sl = new THREE.SpotLight(0xff2222, 0, 200, 0.62, 0.02, 0.0);       // red, no distance decay
    sl.map = tex; sl.castShadow = false;
    sl.visible = false; three.scene.add(sl); three.scene.add(sl.target);
    return { sl, tex };
  };
  // TOP laser: axial line (scan plane, across x) + a short centre-cross tick.
  const top = mkLaser(drawTopLaserCookie);
  laserTop = top.sl; laserTopTex = top.tex;
  laserTop.shadow.camera.up.set(0, 0, -1);            // world z -> cookie vertical
  // SIDE laser: a single horizontal line marking the gantry-centre height (y = ISO_Y).
  const side = mkLaser(drawSideLaserCookie);
  laserSide = side.sl; laserSideTex = side.tex;
  laserSide.shadow.camera.up.set(0, 1, 0);            // world y -> cookie vertical
  // WIDE-CONE EDGES: two more top lasers mark where the 16 cm cone's edges fall, ±80 mm either
  // side of the scan plane, so the coverage can be checked on the patient before anything is
  // exposed. Each stands directly over its own edge with its line through the cookie's centre,
  // which lands it on that plane at any height — a line drawn off-centre in the scan-plane
  // laser's cookie would drift in z with the height of the surface it fell on. Lit only in an
  // Axial plan (ctSyncScene).
  laserCone = [-1, 1].map((edge) => {
    const l = mkLaser(drawConeEdgeCookie);
    l.sl.shadow.camera.up.set(0, 0, -1);              // world z -> cookie vertical, as the top laser
    l.sl.userData.edge = edge;                        // −1 superior edge, +1 inferior edge
    return l.sl;
  });
}

// ============================================================================
// Vendor-accurate CT machine model (gantry housing + control panels + couch), built in ctModel.js.
// The exterior cover / panels / pedestal are only shown in the Orbit PoV (the
// AP / Lat planning views sit inside the bore, so they keep the bare framing ring).
// Re-skinned on the vendor toggle: General Electrons Optimo CT660 (white face, blue-grey body, dark plinth,
// dark tapered table pedestal) vs Cannon Aqualion Precision (round drum on ear stands, bellows
// column). The rotor turns INSIDE the housing, seen only through the bore's translucent window.
// ============================================================================
const GANT_DEPTH = 50, FRONT_Z = 12, FLOOR_Y = ISO_Y - 100;   // real-Optimo proportions: bore centre ≈1 m above floor (FRONT_Z + 3 = the face)
// Patient-table specifications per vendor, from the official datasheets:
//  · General Electrons Optimo CT660 / GT1700V ("EMEA Product Description", 2010): Horizontal Range 1745 mm;
//    scannable 1730 axial / 1580 helical / 1600 scout; Vertical Range 430–991 mm; cradle speed
//    125–150 mm/s; 227 kg; envelope 660 × 4456 mm → ≈2.2 m cradle. NO lateral couch movement.
//  · Cannon / Toshibuzz Aqualion ONE (TSX-301/306 product data): horizontal stroke 2190 mm (2390 on
//    the long couch); scan range 1800–2000 mm; vertical stroke ≈600 mm from a 330 mm minimum
//    couch-top height → ≈330–935 mm; Lateral Slide ±85 mm; 300 kg → ≈2.4 m cradle.
const TABLE_SPECS = {
  electrons:    { travelMM: 1745, topMinMM: 430, topMaxMM: 991, moveSpeedMMPS: 150, cradleU: 220, cradleWU: 46, latMM: 0 },
  cannon: { travelMM: 2190, topMinMM: 330, topMaxMM: 935, moveSpeedMMPS: 150, cradleU: 240, cradleWU: 47, latMM: 85 },
};
const tableSpec = () => TABLE_SPECS[(ctx && ctx.S.ct.vendor) === 'cannon' ? 'cannon' : 'electrons'];
const travelHalfU = () => tableSpec().travelMM / 2 / MM_PER_UNIT;   // half-travel about the isocentre, world units
const clampPatientZ = (z) => clampV(z, -travelHalfU(), travelHalfU());
// Landmark-relative table-position (mm) reachable within the physical travel (the zero point moves
// with c.isoZ, so the limits are converted from the ABSOLUTE cradle position, which is patient.z).
function clampTablePosMM(tp) {
  const c = ctx.S.ct, h = travelHalfU();
  return clampV(tp, (c.isoZ - h) * MM_PER_UNIT, (c.isoZ + h) * MM_PER_UNIT);
}
// Table-height (tableY, mm) limits: the cradle top may never exceed the vendor's spec ceiling; the
// ±80 mm fine-adjust window applies otherwise (the full patient-loading drop isn't simulated,
// matching e.g. General Electrons' "vertical scannable range 791–991 mm" — you scan near the top of the range).
function tableYLimits() {
  const s = tableSpec(), topAtZero = (ISO_Y - backDropU() - FLOOR_Y) * MM_PER_UNIT + restOf(ctx.S.subject).y;   // cradle-top height (mm) at tableY = 0
  // hi never drops below 0 so the default "centred" position stays reachable for thin subjects
  return { lo: Math.max(-80, s.topMinMM - topAtZero), hi: Math.max(0, Math.min(80, s.topMaxMM - topAtZero)) };
}

function vendorLook() {
  const v = (ctx && ctx.S.ct.vendor) === 'cannon' ? 'cannon' : 'electrons';
  return v === 'electrons' ? { v, brand: 'General Electrons', model: 'Optimo CT660' } : { v, brand: 'Cannon', model: 'Aqualion Precision' };
}
function disposeGroup(g) {
  if (!g) return;
  for (let i = g.children.length - 1; i >= 0; i--) {
    const c = g.children[i]; g.remove(c);
    c.traverse && c.traverse(o => {
      o.geometry && o.geometry.dispose && o.geometry.dispose();
      if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => { m.map && m.map.dispose && m.map.dispose(); m.dispose && m.dispose(); });
    });
  }
}
// (Re)build the whole rig for the current vendor. Preserves the couch / couchBase / gantry groups
// (referenced by ctSyncScene + the scan animation) and re-creates gantrySpin + gantryShell inside.
function rebuildCTModel() {
  if (!ctx || !gantry) return;
  const { THREE } = ctx, look = vendorLook();
  disposeGroup(gantry); disposeGroup(couch); disposeGroup(couchBase);
  gantrySpin = null; gantryShell = null; boreFrameRing = null; setRotorBeam = null; setCouchTop = null;
  liveScr = { top: null, timer: null, panel: null };   // screens are rebuilt with the shell
  buildGantry(THREE, look); buildCouch(THREE, look); dressRig?.();
  updateGantryDisplays();                              // initial draw — panel readouts must never sit black
}
/* A copy of the rig for the CT process animation (anim/films/ct): the same builders, run into
   fresh groups, the module's own rig (and its live screens) left exactly as they were. The film
   positions it itself (couchBase at z 82, the couch top at local y 0, the bore centre at ISO_Y)
   and raises the table body to its couch with rig.setCouchTop(y). */
export function buildCTRig(THREE, RoundedBoxGeometry) {
  useThree(THREE, RoundedBoxGeometry);
  const keep = { gantry, couch, couchBase, gantrySpin, gantryShell, boreFrameRing, liveScr, setRotorBeam, setCouchTop };
  const rig = { gantry: new THREE.Group(), couch: new THREE.Group(), couchBase: new THREE.Group() };
  gantry = rig.gantry; couch = rig.couch; couchBase = rig.couchBase;
  liveScr = { top: null, timer: null, panel: null };
  try {
    const look = vendorLook();
    buildGantry(THREE, look); buildCouch(THREE, look);
    Object.assign(rig, { spin: gantrySpin, shell: gantryShell, ring: boreFrameRing, screens: liveScr, look,
      setCouchTop, ISO_Y, BORE_R, FRONT_Z, GANT_DEPTH, FLOOR_Y });
  } finally {
    ({ gantry, couch, couchBase, gantrySpin, gantryShell, boreFrameRing, liveScr, setRotorBeam, setCouchTop } = keep);
  }
  rig.gantry.visible = rig.couch.visible = rig.couchBase.visible = true;
  return rig;
}
function canvasTex(THREE, cv) { const t = new THREE.CanvasTexture(cv); t.minFilter = THREE.LinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = 4; return t; }
function cvRoundRect(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }

// ---- live gantry displays ----
// The gantry screens are CanvasTextures redrawn from live state: the top console screen (green =
// table height mm · orange = table position · white = gantry tilt, NYI 0.0° · bottom = the OM/XY/IC
// pads, replaced by protocol name + anatomic-zero shorthand once a protocol is selected), the General Electrons
// side-panel countdown timer (delay / scan durations), and the Cannon 4-line panel readout.
// updateGantryDisplays() runs from updateCTReadouts; the timer runs its own rAF loop while counting.
let liveScr = { top: null, timer: null, panel: null };
let timerEndMs = 0, timerRAF = 0;
function mkScreen(THREE, w, h) { const cv = document.createElement('canvas'); cv.width = w; cv.height = h; return { cv, tex: canvasTex(THREE, cv) }; }
function timerRemaining() { return timerEndMs ? Math.max(0, (timerEndMs - performance.now()) / 1000) : 0; }
function startPanelTimer(sec) { timerEndMs = performance.now() + sec * 1000; drawTimerScreens(); if (!timerRAF) tickPanelTimer(); }
function stopPanelTimer() { timerEndMs = 0; drawTimerScreens(); }
function tickPanelTimer() {
  timerRAF = requestAnimationFrame(() => {
    drawTimerScreens();
    if (timerRemaining() > 0) tickPanelTimer(); else { timerRAF = 0; timerEndMs = 0; }
  });
}
function drawTimerScreens() { drawTimerScreen(); drawPanelLED(); }
function updateGantryDisplays() { drawTopScreen(); drawTimerScreens(); }
function drawTopScreen() {
  if (!liveScr.top || !ctx) return;
  const S = ctx.S, look = vendorLook(), cv = liveScr.top.cv, g = cv.getContext('2d'), W = cv.width, H = cv.height;
  const th = Math.round(S.ct.tableY);
  if (look.v === 'electrons') {
    // the Optimo's blue gantry LCD (ref)
    const grd = g.createLinearGradient(0, 0, 0, H); grd.addColorStop(0, '#1b4c98'); grd.addColorStop(1, '#2f6dc2');
    g.fillStyle = grd; g.fillRect(0, 0, W, H);
    g.fillStyle = '#163e7c'; g.fillRect(0, 0, W, 24);
    g.fillStyle = '#b9d2f2'; g.font = '13px Arial'; g.textAlign = 'left'; g.fillText('GT1700V', 10, 17);
    // green = table height (mm) · orange = table position · white = gantry tilt (NYI)
    const wave = ecg?.ready(), up = wave ? [54, 82, 102, -40] : [62, 100, 128, 0];       // (the lines close up to make room for the ECG)
    g.font = `bold ${wave ? 26 : 30}px Arial`;
    g.fillStyle = '#9af5b2'; g.fillText((th > 0 ? '+' : '') + th + '.0', 14, up[0]);
    g.fillStyle = '#ffcb7a'; g.fillText(fmtTablePos(S.ct.tablePos), 14, up[1]);
    g.fillStyle = '#ffffff'; g.font = 'bold 22px Arial'; g.textAlign = 'right'; g.fillText((S.ct.gantryTilt || 0).toFixed(1) + '°', W - 12, up[0]);
    g.fillStyle = '#a9c4e6'; g.font = '12px Arial'; g.fillText('mm', W - 12, up[1]);
    g.textAlign = 'center'; g.font = '16px Arial'; g.fillStyle = '#e2eefc'; g.fillText(S.ct.gantryName ?? (vendorIface() ? '' : 'John Smith'), W / 2, up[2]);
    if (wave) gantryEcg(g, 0, 146, W, 54); g.save(); g.translate(0, up[3]);
    // bottom: the OM/XY/IC anatomic-zero pads — replaced by "protocol name + shorthand box" once
    // a protocol is selected
    const proto = vendorIface() ? S.ct.gantryProc : CT_PROTOCOLS.find(p => p.id === S.ct.protocol);
    if (proto && proto.id !== 'whole') {
      g.textAlign = 'left'; g.font = 'bold 17px Arial'; g.fillStyle = '#e2eefc';
      g.fillText(proto.name, 12, 170, W - 84);
      g.fillStyle = '#c9dbf3'; cvRoundRect(g, W - 62, 146, 50, 34, 6); g.fill();
      g.fillStyle = '#163e7c'; g.font = 'bold 20px Arial'; g.textAlign = 'center'; g.fillText(proto.land || '—', W - 37, 170);
    } else {
      ['OM', 'XY', 'IC'].forEach((t, i) => {
        g.fillStyle = '#c9dbf3'; cvRoundRect(g, 30 + i * 70, 146, 56, 34, 6); g.fill();
        g.fillStyle = '#163e7c'; g.font = 'bold 20px Arial'; g.textAlign = 'center'; g.fillText(t, 58 + i * 70, 170);
      });
    }
    g.restore();
  } else {
    // Cannon (ref): light-blue screen, dark band + white rule at the top, the "Precision
    // Aqualion" wordmark mid, and a small live height / position line at the bottom
    const grd = g.createLinearGradient(0, 0, 0, H); grd.addColorStop(0, '#3572a8'); grd.addColorStop(1, '#8fc0e2');
    g.fillStyle = grd; g.fillRect(0, 0, W, H);
    g.fillStyle = '#22588c'; g.fillRect(0, 0, W, 34);
    g.fillStyle = '#ffffff'; g.fillRect(26, 20, W - 52, 5);
    g.textAlign = 'center'; g.fillStyle = '#ffffff';
    const proc = vendorIface() && S.ct.gantryProc, wave = ecg?.ready(); g.save(); if (wave) g.translate(0, -8);
    if (proc) {                                             // an exam is open: who, what, and the landmark to zero on
      g.font = '17px Arial'; g.fillText(S.ct.gantryName || '', W / 2, 66, W - 24);
      g.font = 'bold 22px Arial'; g.fillText(proc.name, W / 2, 98, W - 24);
      g.font = '16px Arial'; g.fillStyle = '#d9ebf8'; g.fillText(proc.ref, W / 2, 124, W - 24);
    } else {
      g.font = 'italic 17px Georgia, serif'; g.textAlign = 'right'; g.fillText('Precision', W / 2 + 62, 74);
      g.font = 'italic bold 34px Georgia, serif'; g.textAlign = 'center'; g.fillText('Aqualion', W / 2, 108);
    }
    g.font = 'bold 18px "Courier New", monospace';
    const y = wave ? 146 : 168; g.fillStyle = '#d7f5e2'; g.textAlign = 'left'; g.fillText((th > 0 ? '+' : '') + th + 'mm', 18, y);
    g.fillStyle = '#ffe0b0'; g.textAlign = 'right'; g.fillText(fmtTablePos(S.ct.tablePos), W - 18, y); g.restore();
    if (wave) gantryEcg(g, 0, 148, W, 52);
  }
  liveScr.top.tex.needsUpdate = true;
}
// the ECG on the gantry's display, once the monitor sends the scanner a good signal
function gantryEcg(g, x, y, w, h) {
  g.fillStyle = '#06100b'; g.fillRect(x, y, w, h); ecg.trace(g, x, y, w - 58, h, { sec: 3, line: 2 });
  g.textAlign = 'right'; g.fillStyle = '#55e38a'; g.font = 'bold 24px Arial'; g.fillText(Math.round(ecg.signal()?.hr || 0), x + w - 8, y + 30); g.font = '11px Arial'; g.fillText('BPM', x + w - 8, y + 44);
}
// General Electrons side-panel countdown: delay / scan durations tick down here, 0.0 when idle.
function drawTimerScreen() {
  if (!liveScr.timer) return;
  const cv = liveScr.timer.cv, g = cv.getContext('2d'), W = cv.width, H = cv.height;
  g.fillStyle = '#0c1810'; g.fillRect(0, 0, W, H);
  g.fillStyle = '#5fe08a'; g.font = 'bold 34px "Courier New", monospace'; g.textAlign = 'right';
  g.fillText(timerRemaining().toFixed(1), W - 12, H / 2 + 12);
  g.font = '12px "Courier New", monospace'; g.textAlign = 'left'; g.fillText('sec', 8, H / 2 + 12);
  liveScr.timer.tex.needsUpdate = true;
}
// Cannon 4-line panel readout: gantry tilt (NYI) / table height / table position / timer.
function drawPanelLED() {
  if (!liveScr.panel || !ctx) return;
  const S = ctx.S, cv = liveScr.panel.cv, g = cv.getContext('2d'), W = cv.width, H = cv.height;
  g.fillStyle = '#14181b'; g.fillRect(0, 0, W, H);                // the panel LCD: light figures on black (ref)
  const th = Math.round(S.ct.tableY);
  const rows = [['+0.0', 'deg'], [(th > 0 ? '+' : '') + th, 'mm'], [fmtTablePos(S.ct.tablePos), 'mm'], [timerRemaining().toFixed(1), 'sec']];
  rows.forEach((r, i) => {
    g.fillStyle = '#e6ecf0'; g.font = 'bold 20px "Courier New", monospace'; g.textAlign = 'right'; g.fillText(r[0], W - 36, 24 + i * 25);
    g.font = '11px "Courier New", monospace'; g.textAlign = 'left'; g.fillText(r[1], W - 32, 24 + i * 25);
  });
  liveScr.panel.tex.needsUpdate = true;
}
// The gantry and couch geometry lives in ctModel.js (the first-generation builders are kept,
// unwired, in ctRigLegacy.js). Here: the live screens it shows, and the handles the scan drives.
function buildGantry(THREE, look) {
  liveScr.top = mkScreen(THREE, 256, 200);                       // the crown LCD (both vendors)
  if (look.v === 'electrons') liveScr.timer = mkScreen(THREE, 128, 64); // General Electrons keypad countdown
  else liveScr.panel = mkScreen(THREE, 168, 108);                // Cannon 4-line panel read-out
  const m = buildGantryModel(look, { ISO_Y, BORE_R, FRONT_Z, FLOOR_Y, scr: liveScr });
  boreFrameRing = m.ring; gantryShell = m.shell; setGantryTilt = m.setTilt; gantrySpin = m.spin; setRotorBeam = m.setBeam;
  gantry.add(boreFrameRing, gantryShell);
  drawTopScreen(); drawTimerScreens();
}
function buildCouch(THREE, look) {
  const m = buildCouchModel(couch, couchBase, look, { ISO_Y, FLOOR_Y, spec: tableSpec(), travelHalf: travelHalfU(), top: ISO_Y - 15.8 });
  setCouchTop = m.setTop;
  couch.visible = false; couchBase.visible = false;
}

// TOP laser cookie: a full-width axial line (the scan plane) plus a short vertical
// centre tick, forming a cross at the exact centre.
function drawTopLaserCookie(cv) {
  const S = cv.width, g = cv.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, S, S);
  g.strokeStyle = '#fff'; g.lineCap = 'round';
  g.lineWidth = Math.max(1.2, S * 0.008);                                    // thin laser line
  g.beginPath(); g.moveTo(0, S / 2); g.lineTo(S, S / 2); g.stroke();          // axial line (across x)
  g.beginPath(); g.moveTo(S / 2, S * 0.34); g.lineTo(S / 2, S * 0.66); g.stroke(); // centre cross tick
}
// SIDE laser cookie: one horizontal line at centre -> marks y = gantry isocentre.
function drawSideLaserCookie(cv) {
  const S = cv.width, g = cv.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, S, S);
  g.strokeStyle = '#fff'; g.lineCap = 'round';
  g.lineWidth = Math.max(1.2, S * 0.008);                                    // thin laser line
  g.beginPath(); g.moveTo(0, S / 2); g.lineTo(S, S / 2); g.stroke();
}
// CONE-EDGE cookie: the axial line again, but DASHED, so an edge of the wide cone never reads
// as the scan plane the patient was zeroed to.
function drawConeEdgeCookie(cv) {
  const S = cv.width, g = cv.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, S, S);
  g.strokeStyle = '#fff'; g.lineCap = 'butt';
  g.lineWidth = Math.max(1.2, S * 0.008);                                    // as thin as the others
  g.setLineDash([S * 0.035, S * 0.025]);                                     // ~16 mm dashes on the patient
  g.beginPath(); g.moveTo(0, S / 2); g.lineTo(S, S / 2); g.stroke();
}

function injectSymbols() {
  const set = (id, svg) => { const el = ctx.$(id); if (el) el.innerHTML = svg; };
  set('ctStart', SYM.start);
  set('ctAbort', SYM.abort);
  set('ctTable', SYM.table);
  set('ctIsocentre', SYM.iso);
  set('ctTableIn', SYM.tableIn);
  set('ctTableOut', SYM.tableOut);
  set('ctTableLeft', SYM.tableLeft);
  set('ctTableRight', SYM.tableRight);
  set('ctTableUp', SYM.tableUp);
  set('ctTableDown', SYM.tableDown);
  const msi = ctx.$('ctMoveScanIcon'); if (msi) msi.innerHTML = SYM.moveScan;
}

// ---- the scan room (ctRoom.js): fetched when CT is first opened, shown with the housing in Orbit ----
let room = null, roomAsked = null, dressRig = null;
function needRoom() {
  if (roomAsked || !ctx.three?.renderer) return;
  roomAsked = during('Loading the CT room', import('./ctRoom.js').then((m) => {
    room = m.buildCTRoom(ctx.three.renderer, { frame: injectorFrame, ecgScreen: ecg.canvas }); room.group.visible = false; ctx.three.scene.add(room.group, room.ecg.leads.group);
    // the pads are seen from inside the bore too, where the room is not
    ctx.three.scene.onBeforeRender = () => { if (ctx.S.mode === 'ct') ecgFrame(room.ecg); else room.ecg.leads.group.visible = false; };
    dressRig = () => m.dress(ctx.three.renderer, gantry, couch, couchBase); dressRig();
    ctSyncScene();
  })).catch((e) => { console.warn('CT room unavailable', e); roomAsked = null; });
}
// The injector on its stand does what its terminal's does: its display, its pump, and the bottles going
// down by what has been given.
let injAt = 0;
function injectorFrame(inj) {
  const C = ctx.S.contrast, P = C.params, t = ctx.contrastClock?.() ?? null, now = performance.now(), dt = Math.min(0.1, (now - injAt) / 1000); injAt = now;
  if (!C.on) { inj.sync({ on: false }); return; }
  const n = ctx.contrastNow(), B = ctx.contrastBottles(), all = n.given.cm + n.given.cm2 + n.given.nacl;
  inj.sync({ on: true, turning: n.rate, dt, left: [B.cm / BOTTLES.cm, B.nacl / BOTTLES.nacl, B.cm2 / BOTTLES.cm2],
    text: n.rate ? n.rate.toFixed(1) + ' ml/s' : t == null ? 'READY' : n.over ? 'COMPLETE' : 'DELAY', sub: t == null ? P.volume_ml + ' ml + ' + P.saline_ml + ' ml NaCl' : Math.round(all) + ' ml given' });
}
// The ECG monitor: its screen, the cable to the scanner, and the pads and leads on the patient (only a
// model with a trunk can wear them).
let ecg = null;
function ecgFrame(m) {
  const e = ctx.S.ct.ecg, land = landDepth(ctx.S.subject, 'SN'), vm = ctx.S.voxelModel, body = ctx.three.voxelMeshes?.[ctx.S.subject]; m.tex.needsUpdate = true;
  m.link.visible = e.linked; m.plug.position.z = ctx.S.ct.vendor === 'cannon' ? -4.9 : 17.4; m.led.material.color.set(e.on ? 0x57f08f : 0x33413a);
  const L = body?.visible && land != null ? LEADS.flatMap((q, i) => (e.pads[q.id] ? [{ i, id: q.id }] : [])) : [], p = ctx.three.handGroup.position, z0 = vm ? land / 10 - vm.extentMM[2] / 20 : 0, dx = ctx.S.ct.patient.x - p.x;
  m.hung.visible = !L.length; const top = couch.position.y;
  m.leads.sync({ pads: L.map(({ i, id }) => ({ i, x: +(e.pads[id].x / 10 + dx).toFixed(2), z: e.pads[id].y / 10 + z0 })), yoke: [11.5 + dx, 16.5 + z0], body, name: ctx.S.subject, look: `${body?.children.map((c) => +c.visible).join('') || ''}`, pos: [p.x, p.y, p.z], side: [couch.position.x + tableSpec().cradleWU / 2, top], to: m.socket });
}
// The room lights the scanner when it is shown; the planning views, inside the bore, keep the bay's lamps.
function lightRoom() {
  const { three, S } = ctx, on = !!room && S.mode === 'ct' && S.ct.pov === 'orbit';
  if (room) room.group.visible = on;
  if (three.rim) three.rim.intensity = on ? 0 : 0.35;             // (the bay's teal edge light)
  if (S.mode === 'ct') { three.amb.intensity = on ? 0.35 : 1.55; three.key.intensity = on ? 0 : 1.35; }
}

// Called by app.js at the end of syncScene(): show the CT rig or the x-ray rig.
export function ctSyncScene() {
  if (!ctx || !couch) return;
  const { three, S } = ctx;
  const isCT = S.mode === 'ct';
  const showLaser = isCT && (laserTop != null);
  couch.visible = isCT;
  gantry.visible = isCT;               // gantry is STATIC — position never changes
  laserTop.visible = laserSide.visible = showLaser;
  laserTop.intensity = laserSide.intensity = showLaser ? 7 : 0;
  // the cone-edge lasers come on with the others and are only DIMMED outside an Axial plan:
  // switching a light's visibility changes the scene's light count, which recompiles every
  // material, and the scan type can be flipped back and forth while the room is in view
  const coneLit = showLaser && axialPlan();
  for (const sl of laserCone) { sl.visible = showLaser; sl.intensity = coneLit ? 7 : 0; }
  if (three.det) three.det.visible = !isCT;           // hide the flat-panel detector in CT
  if (three.detMarks) three.detMarks.visible = !isCT; // and its corner brackets
  if (three.detArrow) three.detArrow.visible = !isCT; // and the hang-direction arrow
  if (three.tube) three.tube.visible = !isCT;         // hide the x-ray tube head (CT has its own gantry tube)
  three.handGroup.rotation.y = 0;      // head-first only — no patient flip
  if (isCT) {
    const py = ctPatientY();
    S.ct.patientY = py; S.ct.patientX = ctPatientX();   // buildPhantom bakes these
    // patient rides the couch: table height in y, direction-pad offset in x/z. The
    // scan animation later drives couch.position.z + handGroup.position.z directly.
    three.handGroup.position.x = S.ct.patientX;
    three.handGroup.position.y = py;
    three.handGroup.position.z = S.ct.patient.z;
    // pad sits at the patient's posterior surface so the whole model rests ON the table
    // (little/no clipping) while the isocentre still runs through mid-body: for a voxel
    // model that's its lower AP extent (half its AP depth); the analytic hand uses ~0.4.
    const backDrop = S.voxelModel ? (S.voxelModel.extentMM[1] / 2) / MM_PER_UNIT : 0.4;
    couch.position.y = py - backDrop;
    // the patient LIES ON the couch — they are one rigid body: the couch tracks the
    // patient in x (lateral) and z (in/out) so they always move together.
    couch.position.x = S.ct.patient.x;
    couch.position.z = S.ct.patient.z;
    // gantry + lasers stay fixed at the isocentre (only the couch + patient move)
    gantry.position.set(0, 0, 0);
    // vendor exterior (cover / panels / pedestal) is heavy detail worth showing only in the free
    // Orbit PoV — the AP / Lat planning views sit inside the bore and keep the bare framing ring.
    ctApplyPov();
    if (couchBase) couchBase.position.set(S.ct.patient.x, 0, 82);
    if (setCouchTop) setCouchTop(couch.position.y);      // the table body lifts with the couch top
    laserTop.position.set(0, ISO_Y + BORE_R + 8, 0); laserTop.target.position.set(0, ISO_Y, 0);
    laserTop.target.updateMatrixWorld();
    laserSide.position.set(BORE_R + 8, ISO_Y, 0); laserSide.target.position.set(0, ISO_Y, 0);
    laserSide.target.updateMatrixWorld();
    // the cone's edges, fixed to the gantry like the scan plane: superior (−z, into the bore)
    // and inferior (+z) of it by half the coverage
    for (const sl of laserCone) {
      const z = sl.userData.edge * AXIAL_COVERAGE_MM / 2 / MM_PER_UNIT;
      sl.position.set(0, ISO_Y + BORE_R + 8, z); sl.target.position.set(0, ISO_Y, z);
      sl.target.updateMatrixWorld();
    }
    // no collimator light field in CT — only the lasers
    three.lamp.intensity = 0; three.lamp.castShadow = false;
    three.cr.visible = false;
    needRoom(); lightRoom();
  } else {
    // x-ray mode: syncScene placed the patient (in the bucky's frame); don't undo it here
    if (couchBase) couchBase.visible = false;
    lightRoom();
  }
  updateScanMarkers();
}

// The housing (and the rotor inside it), the pedestal, or the bare framing ring, for the PoV:
// app.js calls this when the PoV button changes, which does not run a full syncScene.
export function ctApplyPov() {
  if (!ctx || ctx.S.mode !== 'ct') return;
  const orbit = ctx.S.ct.pov === 'orbit';
  if (gantryShell) gantryShell.visible = orbit;        // (the rotor turns inside it, behind the bore window)
  if (boreFrameRing) boreFrameRing.visible = !orbit;   // bare ring only where the housing is hidden
  if (couchBase) couchBase.visible = orbit;
  lightRoom();
}

// Position the scan-range markers: green line at the scan start, red at the end, an
// orange arrow between them in the couch-feed direction. The scan images world z 0→
// lenU when the patient sits at isoZ, so at the current rest position the range is
// offset by (patient.z − isoZ). Purely a usability aid (not physical).
function updateScanMarkers() {
  // scan start/end lines + direction arrow removed from the 3D view (kept as a no-op so
  // the existing call sites don't need to change).
  if (scanMarkers) scanMarkers.visible = false;
}

function wireModeToggle() {
  const home = ctx.$('homeBtn');
  if (home) home.addEventListener('click', () => applyMode('home'));
  document.querySelectorAll('#homeScreen .home-card').forEach((card) => {
    if (!card.dataset.mode) return;            // in-development cards open nothing
    // The card is clickable as a whole, but the Tutorial button inside it must not read as
    // "open the mode" — it stops the event itself (see tutorial.js).
    card.addEventListener('click', (e) => {
      if (e.target.closest('.hc-tut')) return;
      if (card.classList.contains('hc-dev')) return;      // greyed out (the realistic modes, online)
      // the editor and the realistic modes are desktop-only: on a phone the card says so and
      // opens nothing
      if ((card.dataset.mode === 'editor' || card.dataset.real)
        && document.body.classList.contains('mobile')) return;
      ctOpenMode(card.dataset.mode, () => {
        if (card.dataset.real) ctx.setRealistic?.(card.dataset.real);
        else if (card.dataset.mode === 'xray') ctx.onXrayOpen?.();        // the x-ray room opens on a PA hand
      });
    });
  });
}

export function ctApplyMode(mode) { applyMode(mode); }
/* Into a mode from the menu. The first time, its room is built and drawn for the first time, which halts
   the page: the loading screen goes up before that, not after. */
const ROOMS = { xray: 'the x-ray room', ct: 'the CT room', fluoro: 'the operating room', mammo: 'the mammography room', us: 'the ultrasound room',
  dxa: 'the bone density room', iv: 'the IV room', mri: 'the MRI room', editor: 'the model editor' };
const seen = new Set();
export function ctOpenMode(mode, then) {
  const go = () => { applyMode(mode); then?.(); };
  if (seen.has(mode)) { go(); return Promise.resolve(); }
  seen.add(mode); return opening('Loading ' + (ROOMS[mode] || 'the room'), go);
}

// Tear down the CT scout session to a clean slate: no scouts, no live-view mirror,
// idle console, patient/couch/isocentre zeroed. Called on every mode switch so the
// two modes never share leftover state. (keepCouch: a new exam for the patient already on the table,
// which stays where it was put, zeroed or not.)
function resetCTSession(keepView = false, keepCouch = false) {
  const c = ctx.S.ct;
  emit('reset');
  cancelScout();                  // stop any in-flight scout acquisition
  cancelScan();                   // stop any in-flight scan execution
  stopGantrySpin(); setBusy(false); Sound.stopScan();
  stopTableMove(); showScanBoxes(false); resetScanBox(); showPreviewBadge(false);
  ctx.ctLiveView(false);          // stop the tube-POV mirror if a build was running
  c.scoutsReady = false;
  c.liveView = false;
  if (!keepCouch) {
    c.isocentred = false;
    c.isoZ = 0;
    c.tablePos = 0;
    c.tableY = 0;                    // default table height is the centred position
    c.patient.x = 0; c.patient.z = 0;
  } else if (!c.isocentred) { c.isoZ = c.patient.z; c.tablePos = 0; }      // no zero to keep: read from here
  if (!keepView) ctx.setCTPov('ap');   // back to the AP perspective
  lastAP = lastLAT = null;
  ctx.$('ctScouts')?.classList.remove('show');
  setPhase('idle');               // resets the console label, flash + 3D-enable
  setConsoleEnabled(true);
}

let booted = false;
function applyMode(mode) {
  if (mode !== 'ct') console_?.leave();
  ctx.onModeChange?.(mode);       // e.g. the Trainer ends its session when the room changes
  // Walking out of the room ends the study. The bolus, the barium and the solved timelines
  // all belong to the machine you just left, so a genuine change of modality rebuilds the
  // model clean rather than handing the next machine a patient who is still opacified.
  // Guarded on an actual change: re-entering the mode you are already in must not abort an
  // injection that is mid-run.
  if (ctx.S.mode !== mode) {
    ctx.resetStudy?.(); if (ecg) { Object.assign(ctx.S.ct.ecg, { on: false, linked: false }); ecg.clear(); }
    // Its side panel shuts with it. One left open is hidden in a room that does not have it, and
    // still made room for: the barium panel took CT's CONTRAST tab off a phone's screen.
    document.querySelectorAll('.ctrst.open').forEach((p) => p.classList.remove('open'));
    document.body.classList.remove('lflyout');
    // The corner annotations are burned in by whichever modality last drew a film, and each
    // one writes only the corners it uses. Left alone they outlive their image: walk from
    // ultrasound to DXA and the empty densitometry film still says US 3.5 MHz.
    ['fnTL', 'fnTR', 'fnBL', 'fnBR'].forEach((id) => { const e = ctx.$(id); if (e) e.textContent = ''; });
  }
  // 'home' is a real mode, not the absence of one: it parks the app on the menu with every
  // mode torn down, so nothing from the last machine leaks into the next. (During start-up the menu
  // stays over the x-ray state laid out beneath it: dropped here, the page showed that room first.)
  document.body.classList.toggle('mode-home', mode === 'home' || !booted);
  if (mode === 'home') {
    ctx.S.mode = 'home';
    ['mode-ct', 'mode-xray', 'mode-editor', 'mode-fluoro', 'mode-mammo', 'mode-us', 'mode-dxa', 'mode-iv', 'mode-mri']
      .forEach(c => document.body.classList.remove(c));
    ctx.fluoroMode?.(false);
    ctx.mammoMode?.(false);
    ctx.usMode?.(false);
    ctx.ivMode?.(false);
    ctx.mriMode?.(false);
    resetCTSession();
    ctx.editorMode?.(false);
    return;
  }
  ctx.S.mode = mode;
  /* A room's sounds and subject are fetched on first ENTRY — but not on the one applyMode
     that runs during start-up, which only lays out the default x-ray state before boot parks
     the app on the home screen. Fetching there would download the hand and the x-ray sounds
     for every visitor who never leaves the menu, which is the cost this exists to avoid. */
  if (booted) {
    Sound.need(mode);
    if (mode === 'xray' || mode === 'ct' || mode === 'fluoro' || mode === 'editor') ctx.ensureSubject?.();
  }
  document.body.classList.toggle('mode-ct', mode === 'ct');
  document.body.classList.toggle('mode-xray', mode === 'xray');
  document.body.classList.toggle('mode-editor', mode === 'editor');
  document.body.classList.toggle('mode-fluoro', mode === 'fluoro');
  document.body.classList.toggle('mode-mammo', mode === 'mammo');
  document.body.classList.toggle('mode-us', mode === 'us');
  document.body.classList.toggle('mode-dxa', mode === 'dxa');
  document.body.classList.toggle('mode-iv', mode === 'iv');
  document.body.classList.toggle('mode-mri', mode === 'mri');
  const cur = ctx.$('modeCur');
  if (cur) cur.textContent = mode === 'ct' ? 'CT' : mode === 'editor' ? 'MODEL EDITOR'
    : mode === 'fluoro' ? 'FLUOROSCOPY' : mode === 'mammo' ? 'MAMMOGRAPHY'
    : mode === 'us' ? 'ULTRASOUND' : mode === 'iv' ? 'IV PLACEMENT' : mode === 'mri' ? 'MRI'
    : mode === 'dxa' ? 'DXA' : mode === 'dxa' ? 'DENSITOMETRY' : 'X-RAY';
  const tag = document.querySelector('.baytag .s');
  if (tag) tag.textContent = mode === 'ct' ? 'CT · transverse acquisition'
    : mode === 'editor' ? 'Model editor · voxel builder'
    : mode === 'fluoro' ? 'Fluoroscopy · General Electrons OEK C-arm'
    : mode === 'mammo' ? 'Mammography · upright unit'
    : mode === 'us' ? 'Ultrasound · hand-held probe'
    : mode === 'iv' ? 'IV · peripheral cannulation'
    : mode === 'mri' ? 'MRI · Seamens Magnetone Vidi'
    : mode === 'dxa' ? 'DXA · bone densitometry' : 'Digit · Hand phantom';
  const imgBtn = ctx.$('contentImageBtn');   // the Image view is the Planning window in CT
  if (imgBtn) imgBtn.textContent = mode === 'ct' ? 'Planning' : 'Image';
  const consoleLbl = ctx.$('consoleLbl');    // x-ray generator vs CT console vs fluoro
  // there is no generator in ultrasound and no tube in mammography's sense of one —
  // the header names the machine in front of you, not the x-ray room's
  if (consoleLbl) consoleLbl.textContent = mode === 'ct' ? 'CONSOLE'
    : mode === 'fluoro' ? 'FLUORO'
    : mode === 'us' ? 'ULTRASOUND'
    : mode === 'dxa' ? 'DXA'
    : mode === 'mammo' ? 'MAMMO' : 'GENERATOR';
  // A mode switch is a clean slate: tear down the CT scout workflow and any carried
  // view state so nothing from the other mode lingers (stale image, scout overlay,
  // tube-POV camera, Image view). Acquisition params + technique are user setup and
  // deliberately persist.
  resetCTSession();
  // every subject must be zeroed (isocentre button) before scanning — start un-zeroed
  ctx.S.ct.isocentred = false;
  if (mode === 'ct' && ctx.S.voxelModel) ctx.S.ct.isoZ = (ctx.S.voxelModel.extentMM[2] / 2) / 10;
  if (mode === 'ct') ctx.setCTPov('ap');   // CT starts on the AP perspective
  else ctx.setCameraView('orbit');         // x-ray returns to free orbit
  ctx.setContent('3d');           // always land in the positioning view, never a stale image
  ctx.setBay3DEnabled(true);
  ctx.refreshFilmViewer();        // isolate the two modes' images (clear x-ray in CT)
  ctx.fluoroMode?.(mode === 'fluoro');
  ctx.mammoMode?.(mode === 'mammo');
  ctx.usMode?.(mode === 'us');
  ctx.dxaMode?.(mode === 'dxa');
  ctx.ivMode?.(mode === 'iv');
  ctx.mriMode?.(mode === 'mri');
  greyHelical(mode === 'ct');     // helical params don't apply to a scout
  if (mode === 'ct') renderStorage();   // reflect any scans still held from before
  setHint(mode === 'ct' ? 'Set the isocentre, then acquire scouts to plan the scan.' : '');
  ctx.editorMode?.(mode === 'editor');  // enter/leave the Model Editor overlay + 3D preview
  ctx.syncScene();
  updateCTReadouts();
}

function wireCTSettings() {
  const { S, $ } = ctx;
  // scout technique steppers (kV / mA). The scout beam width is fixed at 1.0 mm.
  $('ctSettings')?.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-ctstep]'); if (!b) return;
    const key = b.dataset.ctstep, d = parseInt(b.dataset.d, 10);
    if (key === 'scoutKv') S.ct.scoutKv = Math.max(70, Math.min(140, S.ct.scoutKv + d));
    else if (key === 'scoutMa') S.ct.scoutMa = Math.max(5, Math.min(200, S.ct.scoutMa + d));
    updateCTReadouts();
  });
  // protocol picker — sets predetermined scout start/end + isocentre landmark
  $('ctProtocolBtn')?.addEventListener('click', () => openProtocolPopup());
  // scan type — Helical (topograms, the couch travelling) or Axial (the wide cone at the landmark)
  $('ctScanTypeSeg')?.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-scantype]'); if (b && !b.disabled) setPlanScanType(b.dataset.scantype);
  });
  $('ctScanHelp')?.addEventListener('click', () => openScanHelp());
  // table height — raise / lower by 1 mm per press; hold to auto-repeat
  wireHoldRepeat($('ctTablePad'), 'button[data-th]', (b) => {
    const hl = tableYLimits();                        // spec ceiling: cradle top ≤ 991 mm above floor
    S.ct.tableY = Math.max(hl.lo, Math.min(hl.hi, S.ct.tableY + (b.dataset.th === 'up' ? 1 : -1)));
    ctx.syncScene(); updateCTReadouts();
  });
  // isocentre confirm — zero the table position reading (patient stays put)
  $('ctIsocentre')?.addEventListener('click', () => {
    if (zeroLocked(S.ct.phase) || movingToScan) return;
    // a vendor's console: a zero somewhere else sends the localizers back to be taken again
    if (S.ct.phase !== 'idle' && !atZero()) { emit('rezero'); S.ct.scoutsReady = false; showScanBoxes(false); setPhase('idle'); ctx.setContent('3d'); ctx.syncScene(); }
    S.ct.zeroX = S.ct.patient.x; S.ct.tablePos = 0; S.ct.isoZ = S.ct.patient.z; S.ct.isocentred = true;
    // an Axial plan's cone is centred on the landmark, so the couch is already where it scouts
    setHint(vendorIface() ? 'Table zeroed at the anatomic landmark.' : axialPlan() ? 'Table zeroed at the anatomic landmark — the wide cone is centred on it; press START to acquire scouts.'
      : isElectrons() ? 'Table zeroed at the anatomic landmark — press START to acquire scouts.'
      : 'Table zeroed at the anatomic landmark — press MOVE TO SCAN to travel to the scout start.');
    updateCTReadouts(); updateConsoleFlash();
  });
  // Move to Scan — glide the couch (momentum + motor sound, mirrored into the monitor)
  // to the scan-start location so the table position equals the scan start. REQUIRED
  // before START when planning (the scan-box start), and on the Cannon while scouting too (the
  // scout start; General Electrons travels there by itself, see startScouts). It flashes once zeroed and hands the flash to START on arrival.
  $('ctMoveScan')?.addEventListener('click', () => {
    const c = S.ct;
    if (vendorIface()) { consoleKey('move'); return; }
    if (c.phase !== 'idle' && c.phase !== 'planning') { setHint('Zero the table, then move to the scan start.'); return; }
    if (!c.isocentred) { flashIso(); setHint('Zero the table first — press the Zero Table button.'); return; }
    setHint('Moving the table to the scan start…');
    moveTableTo(moveScanTarget()).then(() => {
      updateConsoleFlash();
      setHint(atMoveTarget()
        ? (c.phase === 'idle' ? (axialPlan() ? 'Table at the landmark, under the wide cone — press START to acquire scouts.'
          : 'Table at scout start — press START to acquire scouts.') : 'Table at scan start — ready to scan.')
        : 'Table moving…');
    });
  });
  // the in and out keys, and on the Cannon the two that slide it sideways — nudge the couch (10 mm/press); hold to auto-repeat
  const STEP = 1;                       // world unit per press (= 10 mm)
  wireHoldRepeat($('ctPosRow'), 'button[data-dir]', (b) => {
    // lateral limit = the tighter of bore clearance and the vendor spec (General Electrons: no lateral
    // movement at all; Cannon/Toshibuzz Lateral Slide: ±85 mm)
    if (vendorIface() && (zeroLocked(S.ct.phase) || movingToScan)) return;      // the couch is the scan's until it ends
    const p = S.ct.patient, dmm = STEP * MM_PER_UNIT, xLim = Math.min(maxPatientX(), tableSpec().latMM / MM_PER_UNIT);
    switch (b.dataset.dir) {
      // in/out clamps to the physical cradle travel (vendor spec); the readout is derived from
      // the clamped position (tablePos ≡ (isoZ − z)·10) so it stays drift-free
      case 'up':   { const nz = clampPatientZ(p.z - STEP);
                     if (nz === p.z) setHint('Table at its physical travel limit (' + tableSpec().travelMM + ' mm).');
                     p.z = nz; S.ct.tablePos = (S.ct.isoZ - nz) * MM_PER_UNIT; break; }   // into the gantry (+I)
      case 'down': { const nz = clampPatientZ(p.z + STEP);
                     if (nz === p.z) setHint('Table at its physical travel limit (' + tableSpec().travelMM + ' mm).');
                     p.z = nz; S.ct.tablePos = (S.ct.isoZ - nz) * MM_PER_UNIT; break; }   // out (-S)
      // left and right as they are seen from the patient's feet (−x: the patient's own right, lying face up)
      case 'left':  p.x = Math.max(-xLim, p.x - STEP); break;   // clamp so the couch clears the bore
      case 'right': p.x = Math.min(xLim, p.x + STEP); break;
    }
    S.ct.isocentred = false;
    ctx.syncScene(); updateCTReadouts(); updateConsoleFlash();
  });
}

// A scout has NO gantry rotation — the tube is parked and the couch simply
// translates the patient through the beam at a constant speed. So the scout scan
// time is just scan length / table speed (independent of pitch / rotation speed /
// images-per-rotation, which only govern the later helical diagnostic scan). The wide-cone
// scout of an Axial plan does not travel at all: one stationary exposure through the cone.
const SCOUT_SPEED_MMPS = 80;                                 // scout couch speed (mm/s)
function scoutScanTime() { return axialPlan() ? AXIAL_SCOUT_S : ctx.S.ct.scanLen / SCOUT_SPEED_MMPS; }   // seconds

function updateCTReadouts() {
  const { S, $ } = ctx;
  const set = (id, v) => { const el = $(id); if (el) el.textContent = v; };
  renderProtocol();
  renderScanTypeSeg();
  renderScoutTable();
  const et = scoutScanTime();
  set('ctExpTimeV', (et < 10 ? et.toFixed(1) : Math.round(et)) + ' s');
  set('ctTablePosV', fmtTablePos(S.ct.tablePos));
  // Scan extent readouts. Before planning the scan spans the scout range (scanStart ->
  // scanStart+length, both landmark-relative); during planning updatePlan() drives
  // these from the scan-box edges.
  if (S.ct.phase !== 'planning') {
    set('ctScanStartV', fmtTablePos(scanStartMM()) + ' mm');
    set('ctScanEndV', fmtTablePos(scanStartMM() + S.ct.scanLen) + ' mm');
  }
  const th = Math.round(S.ct.tableY);   // nearest mm, no decimals
  set('ctTableHV', (th > 0 ? '+' : '') + th + ' mm' + (th === 0 ? ' · centred' : ''));
  // scan start/end read RED until the table is zeroed (isocentre set)
  ['ctScanStartV', 'ctScanEndV'].forEach((id) => { const el = $(id); if (el) el.classList.toggle('unzeroed', !S.ct.isocentred); });
  // the Zero Table button asks to be pressed only while scouting (idle) and un-zeroed
  $('ctIsocentre')?.classList.toggle('needzero', !S.ct.isocentred && !zeroLocked(S.ct.phase));
  emit('table');
  updateGantryDisplays();                       // mirror the readouts onto the 3D gantry screens
}
// one-shot emphasis on the isocentre button when a scan is attempted un-zeroed
function flashIso() {
  const b = ctx.$('ctIsocentre'); if (!b) return;
  b.classList.remove('flashiso'); void b.offsetWidth; b.classList.add('flashiso');
  setTimeout(() => b.classList.remove('flashiso'), 1400);
}

function setHint(t) { const el = ctx.$('ctHint'); if (el) el.textContent = t; emit('hint', t); }
// Reconstruction progress bar under the console hint. frac in [0,1]; null hides it.
function setProgress(frac) {
  const box = ctx.$('ctProg'), bar = ctx.$('ctProgBar'); if (!box || !bar) return;
  if (frac == null) { box.style.display = 'none'; bar.style.width = '0%'; return; }
  box.style.display = ''; bar.style.width = Math.round(Math.max(0, Math.min(1, frac)) * 100) + '%';
}

// Press-and-hold auto-repeat for a group of buttons: one step on press, then after
// a short delay it repeats at a steady rate while held (so large adjustments don't
// need repeated clicking).
function wireHoldRepeat(container, selector, step) {
  if (!container) return;
  container.addEventListener('pointerdown', (e) => {
    const b = e.target.closest(selector); if (!b || b.disabled) return;
    e.preventDefault();
    step(b);
    try { b.setPointerCapture(e.pointerId); } catch (_) {}
    let iv = null;
    const to = setTimeout(() => { iv = setInterval(() => step(b), 55); }, 340);   // delay -> repeat rate
    const stop = () => {
      clearTimeout(to); if (iv) clearInterval(iv);
      b.removeEventListener('pointerup', stop); b.removeEventListener('pointercancel', stop); b.removeEventListener('lostpointercapture', stop);
    };
    b.addEventListener('pointerup', stop); b.addEventListener('pointercancel', stop); b.addEventListener('lostpointercapture', stop);
  });
}

// Grey out the helical-only params (images/rotation, pitch, rotation speed): a
// scout has no gantry rotation, so they don't apply. Re-enabled when the helical
// diagnostic-scan phase is built.
function greyHelical(on) {
  document.querySelectorAll('.ctHelical').forEach(el => el.classList.toggle('off', on));
}

// Console + acquisition state machine. Phase 2 implements idle -> scout ->
// planning; scan-box confirm, table motion, scan + reconstruction come next.
function wireCTConsole() {
  const { $, S } = ctx;
  $('ctStart')?.addEventListener('click', () => {
    if (vendorIface()) { consoleKey('start'); return; }
    // a subject swap is still streaming its voxel model in — starting a scout now
    // would acquire with half-swapped geometry (wrong FOV/isocentre)
    if (S.subjectLoading) { setHint('Subject model still loading — try again in a moment.'); return; }
    if (S.ct.phase === 'idle') {
      // scout workflow: couch keys → Zero Table → (Cannon: Move to Scan) → START
      if (!S.ct.isocentred) { flashIso(); setHint('Zero the table first — press the Zero Table button.'); return; }
      if (!atMoveTarget() && !scoutsMoveThemselves()) { setHint('Move the table to the scout start first — press the flashing MOVE TO SCAN button.'); return; }
      startScouts();
    } else if (S.ct.phase === 'planning') {
      if (ctx.$('ctStart').classList.contains('flash')) confirmDoseCheck(runScan);
      else if (ctx.$('ctTable').classList.contains('flash')) setHint('Reposition the table first (hold the orange TABLE button).');
      else setHint('Move the table to the scan start first — press the flashing MOVE TO SCAN button.');
    }
  });
  $('ctAbort')?.addEventListener('click', () => { if (vendorIface()) consoleKey('stop'); else abortCT(); });
  // TABLE is a press-and-HOLD: it drives the couch to the planned position while held.
  const tbl = $('ctTable');
  if (tbl) {
    tbl.addEventListener('pointerdown', (e) => { e.preventDefault(); try { tbl.setPointerCapture(e.pointerId); } catch (_) {} startTableMove(); });
    tbl.addEventListener('pointerup', stopTableMove);
    tbl.addEventListener('pointercancel', stopTableMove);
    tbl.addEventListener('lostpointercapture', stopTableMove);
  }
  document.addEventListener('pointerdown', (e) => { if (e.target.closest?.('.ctbtn')) { Sound.resume(); Sound.ct.key(); } }, true);   // the desk's own keys, on every console
  setPhase('idle');
}

/* When the zero key is dead. RadSim's own plan holds it from the first scout on; a vendor's console only while the
   scanner is running, so a table that was moved can always be zeroed again. */
const RUNNING = new Set(['scout', 'moving', 'tracking', 'scanning']);
const zeroLocked = (p) => (vendorIface() ? RUNNING.has(p) : p !== 'idle');
const atZero = () => { const c = ctx.S.ct; return Math.abs(c.tablePos) < 0.5 && Math.abs(c.patient.x - (c.zeroX ?? c.patient.x)) < 0.05; };

function setPhase(p) {
  const { S, $ } = ctx;
  S.ct.phase = p; emit('phase', p);
  // idle + planning drive the Move-to-Scan / START flash from the table position;
  // transient phases (scout/moving/scanning/done) flash nothing
  if (p !== 'planning') { S.ct.moveBlit = null; showTableReminder(false); }
  updateConsoleFlash();
  const iso = $('ctIsocentre');
  if (iso) { iso.disabled = zeroLocked(p); iso.classList.toggle('needzero', !iso.disabled && !S.ct.isocentred); if (iso.disabled) iso.classList.remove('flashiso'); }
  renderScanTypeSeg();          // the scan type is chosen before the scouts, like the zero
  const labels = { idle: 'CT · STANDBY', scout: 'CT · SCOUT', planning: 'CT · PLAN SCAN',
                   moving: 'CT · TABLE MOVE', tracking: 'CT · BOLUS TRACKING',
                   scanning: 'CT · SCANNING', done: 'CT · COMPLETE' };
  const wt = $('ctWarnT'); if (wt) wt.textContent = labels[p] || 'CT';
  // 3D <-> Image can be swapped freely through the whole scout/plan workflow
  ctx.setBay3DEnabled(true);
}

function setConsoleEnabled(on) {
  ['ctStart', 'ctAbort', 'ctTable'].forEach(id => { const b = ctx.$(id); if (b) b.disabled = !on; });
}

// Scouts live in the bay's Image view. Turning them on marks them ready and
// switches the bay to Image (which reveals the scout window); off just refreshes
// the current view so they drop away.
function showScouts(on) {
  ctx.S.ct.scoutsReady = on;
  ctx.setContent(on ? 'image' : ctx.S.bayContent);
}

function abortCT() {
  cancelScout();               // stop any in-flight scout acquisition
  cancelScan();                // stop any in-flight scan execution
  stopGantrySpin(); setBusy(false); Sound.stopScan(); Sound.stopTableSound();
  stopTableMove(); showScanBoxes(false); showPreviewBadge(false);
  ctx.ctLiveView(false);       // drop the tube-POV mirror if a build was in progress
  ctx.S.ct.scoutsReady = false;
  setPhase('idle');            // re-enables the 3D view
  ctx.setContent('3d');        // back to the positioning view
  ctx.syncScene();             // restore the model/bed after any scan animation
  setHint('Set the isocentre, then acquire scouts to plan the scan.');
}

const sleep = (ms) => new Promise(r => setTimeout(r, ms));
// The breathing instruction before and after an exposure: the recorded voice, or whichever message (or
// none) the console chose for this scan. Returns how long it speaks, s.
function voiceS(part, voice) { return voice === undefined ? (Sound.duration(part === 'pre' ? 'breathIn' : 'breathNormal') || (part === 'pre' ? 2 : 1.8)) : conVoice?.seconds(voice, part) ?? 0; }
/* PAUSE, from a console. It never cuts an exposure short: the scan under way finishes, and the next
   scout or group waits at `held` until the console resumes. True if there was a wait. */
let holding = false, heldMs = 0;
async function held(alive, onHold) {
  if (!holding || !alive()) return false;
  const t0 = performance.now(); onHold?.(); emit('hold', true);
  while (holding && alive()) await sleep(60);
  heldMs += performance.now() - t0; if (alive()) emit('hold', false); return true;
}
// where a scan or scout has got to, for a console's progress screen: `s` is how long this part lasts
const progress = (stage, i, s) => emit('progress', { stage, i, s });
function sayVoice(part, voice) { if (voice === undefined) Sound.play(part === 'pre' ? 'breathIn' : 'breathNormal'); else conVoice?.play(voice, part); return voiceS(part, voice); }

// General Electrons drives the couch to the scout start itself when START is pressed; the Cannon
// waits for Move to Scan. (The scan that follows needs Move to Scan on both.)
const scoutsMoveThemselves = () => isElectrons();
async function startScouts(rows = null) {
  if (!atMoveTarget()) {
    const tok = ++scoutToken, alive = () => tok === scoutToken;     // ABORT stops the travel
    setPhase('moving'); setBusy(true);
    setHint('Moving the table to the scout start…');
    await glideCouch(moveScanTarget(), { blit: true, alive });
    if (!alive()) return false;
    setBusy(false);
  }
  return acquireScouts(rows);
}

// ---- Phase 2: scout acquisition with a simulated patient scan ----
// START (idle) runs two acquisitions (AP then Lateral). Each: breathe-in -> 1s
// hold -> exposure (buzz + table travel through the gantry) -> breathe-normally.
// The topogram is a stack of fixed-gantry fan views (one per table position); it
// STITCHES IN row-by-row as the table advances, so the image on screen always
// matches exactly the anatomy the couch has swept under the imaging plane.
async function acquireScouts(rows = null) {
  const tok = ++scoutToken;                 // this run's token; a reset/abort bumps it
  const alive = () => tok === scoutToken;
  holding = false;
  setPhase('scout');                  // greys out the 3D view; scout window owns the bay
  setConsoleEnabled(false);
  // compute the scouts from the SCOUT START (not the isocentre); the wide-cone scout of an
  // Axial plan is taken with the couch parked at the landmark, the cone centred on it
  if (axialPlan()) resetToIsocentre(); else resetToScanStart();
  let ap, lat;
  try {
    if (!rows) { ap = await scoutProjection('AP'); lat = await scoutProjection('LAT'); }
    else for (const r of rows) { r.view = r.plane % 180 ? 'LAT' : 'AP'; r.data = await scoutProjection(r.view, r); if (!alive()) return false; }
  } catch (err) {
    console.error('scout compute failed', err);
    setHint('Scout acquisition failed: ' + err.message);
    setPhase('idle'); ctx.setContent('3d'); setConsoleEnabled(true); return false;
  }
  if (rows) { const last = (v) => rows.filter((r) => r.view === v).at(-1)?.data; ap = last('AP') || (rows.more ? lastAP : null); lat = last('LAT') || (rows.more ? lastLAT : null); }
  lastAP = ap; lastLAT = lat;
  showScouts(true);                   // switch the bay to the Image (scout) view
  // reveal the (blank) panels so each topogram is visibly stitched during its pass
  drawScout(ctx.$('scoutAP'), ap || lat, rows?.more && ap && !rows.some((r) => r.view === 'AP') ? null : 0);
  drawScout(ctx.$('scoutLAT'), lat || ap, rows?.more && lat && !rows.some((r) => r.view === 'LAT') ? null : 0);
  layoutScouts();                     // shared scale + row alignment across AP/LAT
  ctx.ctLiveView(true);               // watch the scan in the small monitor (tube POV)
  try {
    for (const [i, r] of (rows || [{ view: 'AP', data: ap }, { view: 'LAT', data: lat }]).entries()) {
      await held(alive); if (!alive()) return false;
      await runScoutExposure(r.view, r.data, alive, r.voice, r.back, i);
      if (!alive()) return false;
      progress('done', i); if (r.src) emit('scout', { row: r.src, i, shot: { data: r.data, z0: scanStartMM(), len: ctx.S.ct.scanLen, lat: r.view === 'LAT' } });
    }
  } finally {
    if (alive()) ctx.ctLiveView(false);
  }
  resetToIsocentre();                 // settle the patient back at the isocentre
  if (!rows) resetScanBox();
  renderScanBoxes(); showScanBoxes(true);
  setPhase('planning');
  updatePlan();                       // start/end readouts + flashing button
  setHint('Position the scan box on the scouts; adjust the table if prompted, then START.');
  setConsoleEnabled(true);
  return true;
}

// Table-position ↔ patient-z mapping (after zeroing, tablePos = (isoZ − patient.z)·MM).
function tablePosToPatientZ(tp) { return ctx.S.ct.isoZ - tp / MM_PER_UNIT; }
// Put the patient/couch back at the isocentre (table 0) before an acquisition.
function resetToIsocentre() {
  const { S } = ctx;
  S.ct.patient.z = S.ct.isoZ;   // model back to where it was when the isocentre was set
  S.ct.tablePos = 0;
  ctx.syncScene();               // applies patient.z, resets the bed
  updateCTReadouts();
}
// Position the patient/couch at the SCOUT start (the topogram's superior edge) so the
// scout physically begins there (e.g. S120 above a sternal-notch zero), not at the
// isocentre. This is why Move to Scan must run before the scout is acquired.
function resetToScanStart(end = false) {
  const { S } = ctx;
  S.ct.patient.z = clampPatientZ(tablePosToPatientZ(scanStartMM() + (end ? S.ct.scanLen : 0)));   // physical travel limit
  S.ct.tablePos = (S.ct.isoZ - S.ct.patient.z) * MM_PER_UNIT;          // readout follows the couch
  ctx.syncScene();
  updateCTReadouts();
}
// Position the patient/couch at a scan GROUP's first slice. For group 1 this is where
// "Move to Scan" already parked the couch (a visual no-op); later groups step to their
// own start. The couch must NOT return to the isocentre during the breath hold — that
// disconnects the 3D scene from the scan state until the sweep's first frame.
function resetToGroupStart(g) {
  const { S } = ctx;
  // an axial group has no start to wait at: the couch stands where the cone covers its range
  const tp = groupStartPos(g);
  S.ct.patient.z = clampPatientZ(tablePosToPatientZ(tp));
  S.ct.tablePos = (S.ct.isoZ - S.ct.patient.z) * MM_PER_UNIT;
  ctx.syncScene();
  updateCTReadouts();
}
// Largest lateral (x) offset that keeps the couch clear of the bore wall: the bore is a
// cylinder of radius BORE_R about the isocentre; at the couch's height the horizontal
// clearance is √(BORE_R² − Δy²), and the couch half-width + a margin must fit inside it.
function backDropU() { return ctx.S.voxelModel ? (ctx.S.voxelModel.extentMM[1] / 2) / MM_PER_UNIT : 0.4; }
function maxPatientX() {
  const COUCH_HALF = 25, MARGIN = 1.5;                 // couch rail half-width (world units)
  const yc = ctPatientY() - backDropU();               // couch surface height
  const clr = Math.sqrt(Math.max(0, BORE_R * BORE_R - (ISO_Y - yc) * (ISO_Y - yc)));
  return Math.max(0, clr - COUCH_HALF - MARGIN);
}

// One animated acquisition: breathe-in, 1s hold, exposure (buzz + table travel
// while the topogram stitches in), breathe-out. The exposure sound + table travel
// + row-by-row stitching all run for the calculated exposure time.
async function runScoutExposure(view, data, alive = () => true, voice = undefined, back = false, i = 0) {
  const cv = ctx.$(view === 'AP' ? 'scoutAP' : 'scoutLAT');
  ctx.setCTPov(view === 'AP' ? 'ap' : 'lat');   // watch each pass from its own perspective
  Sound.resume();
  const axial = axialPlan();
  if (!axial) resetToScanStart(back);                      // each pass begins at the scout start, or comes back from the other end
  drawScout(cv, data, 0);                                   // start from a blank field
  do {                                                      // (a pause before the exposure lets the patient breathe, and they are told again)
    setHint(view + ' scout · breathe in and hold…');
    if (!voice || voice.countdown) startPanelTimer(voiceS('pre', voice) + 1);   // panel timer counts the pre-exposure delay
    progress('breath', i, voiceS('pre', voice) + 1);
    await sleep(sayVoice('pre', voice) * 1000);               // let the instruction finish
    if (!alive()) return;
    await sleep(1000);                                        // 1 s hold before the exposure
    if (!alive()) return;
  } while (await held(alive, () => sayVoice('post', voice)));
  if (!alive()) return;
  progress('scan', i, scoutScanTime());
  setHint(view + ' scout · scanning…');
  startPanelTimer(scoutScanTime());                          // panel timer counts down the scout duration
  Sound.startScan(ctx.S.ct.scanSound); room?.xray(true); emit('xray', true);
  if (axial) {
    // WIDE-CONE SCOUT: one exposure with the tube parked and the couch standing still — the
    // whole 16 cm is in the cone at once, so the image arrives whole (below) rather than
    // stitching in behind a moving couch
    await sleep(scoutScanTime() * 1000);
  } else {
    // stitch rows 0..t as the couch advances -> image builds in lockstep with travel
    await animateTableTravel(scoutScanTime() * 1000, (t) => (back ? drawScout(cv, data, null, (1 - t) * data.nz) : drawScout(cv, data, t * data.nz)), alive, back);
  }
  Sound.stopScan(); room?.xray(false); emit('xray', false);
  if (!alive()) return;
  stopPanelTimer();
  drawScout(cv, data);                                      // guarantee the final full frame
  setHint(view + ' scout · breathe normally.');
  await sleep(Math.min(2200, sayVoice('post', voice) * 1000));
}

// Move the couch (bed + patient) the scan length into the gantry over the exposure
// time, updating the table-position readout and calling onFrame(t) each step
// (t: 0->1). Head-first: the table always feeds into the bore (-z), ending at
// table position +scanLen (inferior).
function animateTableTravel(dur, onFrame, alive = () => true, back = false) {
  return new Promise(res => {
    const three = ctx.three, S = ctx.S;
    const travelU = scanLenU();                        // world units to travel
    const startPatZ = S.ct.patient.z;                  // begins at the scout start (Move to Scan put it there)
    const tpEnd = S.ct.scanLen;                        // mm, inferior (+I)
    const t0 = performance.now();
    let done = false;
    const apply = (t) => {
      const dz = (back ? travelU : -travelU) * t;      // travel into the bore (-z)
      S.ct.patient.z = clampPatientZ(startPatZ + dz);  // patient + couch feed as one rigid body (travel-limited)
      three.handGroup.position.z = S.ct.patient.z;
      couch.position.z = S.ct.patient.z;               // gantry stays fixed
      S.ct.tablePos = scanStartMM() + tpEnd * (back ? 1 - t : t);       // live table position (landmark-relative)
      updateCTReadouts();
      if (onFrame) onFrame(t);
    };
    const finish = () => { if (done) return; done = true; res(); };
    (function step() {
      if (done) return;
      if (!alive()) { finish(); return; }              // session torn down -> stop moving the couch
      const t = Math.min(1, (performance.now() - t0) / dur);
      apply(t);
      if (t < 1) requestAnimationFrame(step); else { apply(1); finish(); }
    })();
    setTimeout(() => { if (!done) { if (alive()) apply(1); finish(); } }, dur + 500);
  });
}

// Glide the patient+couch to a specific table position (mm) with the motor sound — used
// by "Move to Scan". Drives patient.z (the single source of truth), so the physical
// position actually changes (the scout/scan then begins there); the couch tracks it.
let movingToScan = false;
function moveTableTo(targetMM, dur = null) {
  const S = ctx.S;
  if (movingToScan || S.ct.phase === 'scanning' || S.ct.phase === 'scouting') return Promise.resolve();
  // mirror the couch glide into the DR monitor (lateral PoV) so the model is visibly
  // moving even from the scan-planning (Image) view — same mechanism as TABLE reposition
  return glideCouch(targetMM, { dur, blit: true });
}
// The glide itself. The scan uses it too, to bring the couch to an axial group's cone
// position: with no mirror (the monitor is showing the scan) and stopping if the scan is
// aborted under it.
function glideCouch(targetMM, { dur = null, blit = false, alive = () => true } = {}) {
  const three = ctx.three, S = ctx.S;
  return new Promise(res => {
    // clamp to the physical cradle travel, and glide at the spec Move-to-Scan speed (150 mm/s)
    const startPatZ = S.ct.patient.z, endPatZ = clampPatientZ(tablePosToPatientZ(targetMM));
    const distMM = Math.abs(endPatZ - startPatZ) * MM_PER_UNIT;
    if (dur == null) dur = Math.max(700, distMM / tableSpec().moveSpeedMMPS * 1000);
    if (Math.abs(endPatZ - startPatZ) < 1e-3) { res(); return; }
    movingToScan = true;
    if (blit) {
      S.ct.moveBlit = 'lat';
      const noexp = ctx.$('noexp'); if (noexp) noexp.style.display = 'none';
    }
    ctx.Sound && ctx.Sound.startTableSound && ctx.Sound.startTableSound(1.0);
    const t0 = performance.now(); let done = false;
    const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
    const finish = () => { if (done) return; done = true; ctx.Sound && ctx.Sound.stopTableSound && ctx.Sound.stopTableSound(); if (distMM > 3) Sound.ct.brake(); movingToScan = false; if (blit) S.ct.moveBlit = null; res(); };
    const snap = (e) => {
      S.ct.patient.z = startPatZ + (endPatZ - startPatZ) * e;
      three.handGroup.position.z = S.ct.patient.z; couch.position.z = S.ct.patient.z;   // patient + couch move as one
      S.ct.tablePos = (S.ct.isoZ - S.ct.patient.z) * MM_PER_UNIT; updateCTReadouts();
    };
    (function step() {
      if (done) return;
      if (!alive()) { finish(); return; }
      const t = Math.min(1, (performance.now() - t0) / dur);
      snap(ease(t));
      if (t < 1) requestAnimationFrame(step); else finish();
    })();
    // fallback if rAF is throttled (background tab): snap to the target, then finish
    setTimeout(() => { if (!done) { if (alive()) snap(1); finish(); } }, dur + 600);
  });
}

// The phantom a scout is projected through. A topogram is built at the scout START, where
// Move to Scan parked the couch. The wide-cone scout of an Axial plan reads the same 16 cm
// rows, but all at once through the cone with the couch standing at the landmark, so its
// phantom is built as if the couch stood at the start of those 16 cm — the visible couch never
// moves. (The cone's divergence along z, about 8° at its edges, is left out: every row is read
// square to the long axis, as a topogram's are.)
function scoutPhantom() {
  if (!axialPlan()) return ctx.buildPhantom();
  const c = ctx.S.ct, zHold = c.patient.z;
  c.patient.z = clampPatientZ(tablePosToPatientZ(scanStartMM()));
  try { return ctx.buildPhantom(); } finally { c.patient.z = zHold; }
}

// One scout: a distortion-free topogram acquired exactly as a real scan is — a
// stack of very thin fan views from a FIXED gantry, one per table position, as the
// couch translates the patient through the z=0 imaging plane. Fixing the source at
// z=0 while the patient shifts by dz is identical to holding the patient still and
// placing the source at z=dz with an in-plane (dz=0) fan, so we evaluate it that
// way per row: no z-divergence -> zero distortion, fan only across the width.
//
// Row j is table step j: the couch has advanced the patient j/(nz-1) * scanLen INTO
// the bore, so the imaging plane sits over patient +z = +(j/(nz-1))*lenU. This is
// the SAME +z region the table-travel animation sweeps, so the stitched image and
// the on-screen motion always show the same anatomy.
async function scoutProjection(view, row = null) {
  const { S } = ctx;
  const phantom = scoutPhantom();                   // CT patient (offset baked in CT mode)
  const tech = row || S.ct.scoutTech[view === 'AP' ? 0 : 1];   // per-plane technique (AP 0° / Lat 90°)
  const bins = Spectrum.make(tech.kv).bins, nb = bins.length;
  const voxel = !!phantom.voxel;                    // chest (voxel) vs hand (analytic) attenuation
  const muMat = voxel ? muOverBins(bins) : null, nmat = voxel ? muMat.length : 0;
  const hitId = voxel ? new Int32Array(nmat) : null, hitLen = voxel ? new Float64Array(nmat) : null;
  const muSoft = voxel ? null : bins.map(b => Materials.mu('soft', b.E));
  const muBone = voxel ? null : bins.map(b => Materials.mu('bone', b.E));
  const muMarr = voxel ? null : bins.map(b => Materials.mu('marrow', b.E));
  const I0 = tech.ma * Math.pow(tech.kv / 70, 2);
  // CT detector element (DEL) pitch ~1 mm — the scout's square pixel. Independent of
  // the x-ray DR detector resolution (~100 µm), which never applies to CT.
  const PXMM = 1.0;
  const lenU = scanLenU();                           // scan length in world units (z axis)
  const widthMM = scoutFov();              // width (AP) / thickness (LAT) field
  const nz = Math.max(2, Math.round(S.ct.scanLen / PXMM));
  const nw = Math.max(2, Math.round(widthMM / PXMM));
  const pxU = (widthMM / MM_PER_UNIT) / nw;          // == lenU/nz == PXMM/10 -> square pixels
  let sx, sy, dcx, dcy, ux, uy;
  // LAT is taken from the GANTRY CENTRE (y = ISO_Y): the vertical window is centred
  // on the isocentre, NOT the patient, so a wrong table height leaves the body part
  // off-centre in the lateral image. AP images across x (table height doesn't shift it).
  if (view === 'AP') { sx = 0; sy = 100; dcx = 0; dcy = 0; ux = 1; uy = 0; }
  else { sx = 100; sy = ISO_Y; dcx = -8; dcy = ISO_Y; ux = 0; uy = 1; }
  // the opposite tube positions (180, 270): the source and the detector change sides
  if (row && row.plane >= 180) { sx = -sx; dcx = -dcx; sy = 2 * ISO_Y - sy; dcy = 2 * ISO_Y - dcy; }
  const refDist2 = (sx - dcx) * (sx - dcx) + (sy - dcy) * (sy - dcy);
  const halfU = (nw - 1) / 2;
  const dose = new Float32Array(nw * nz);
  let mn = Infinity, mx = -Infinity;
  // ---- Python GPU scout (voxel subjects) ----
  if (voxel && S.ct.backend === 'python' && S.computeInfo && ctx.compute) {
    try {
      const center = [(phantom.min[0] + phantom.max[0]) / 2, (phantom.min[1] + phantom.max[1]) / 2,
                      (phantom.min[2] + phantom.max[2]) / 2];
      const out = await ctx.compute.ctScout({
        model: S.subject, flips: Array.from(phantom.flip, Boolean), center,
        nw, nz, pxU, lenU, sx, sy, dcx, dcy, ux, uy,
        binsW: bins.map(b => b.w), muMat: muMat.map(r => Array.from(r)), I0,
        rot: phantom.rot ? Array.from(phantom.rot) : null,
      });
      dose.set(out);
      for (let k = 0; k < dose.length; k++) { const d = dose[k]; if (d < mn) mn = d; if (d > mx) mx = d; }
      const floor = Math.max(mn, mx * 1e-12) || 1e-12;
      const ps = new Float32Array(dose.length);
      for (let k = 0; k < ps.length; k++) ps[k] = Math.log(mx / Math.max(dose[k], floor));
      const sorted = Float32Array.from(ps).sort();
      const pmax = Math.max(sorted[Math.min(ps.length - 1, Math.floor(ps.length * 0.997))], 1e-3);
      return { dose, nw, nz, mn, mx, pmax };
    } catch (err) {
      if (phantom.geometryOnly) throw new Error('Scout needs the Python GPU backend: ' + err.message);
      console.warn('GPU scout failed — falling back to the browser engine', err);
      mn = Infinity; mx = -Infinity;   // reset; the local loop recomputes below
    }
  }
  for (let j = 0; j < nz; j++) {
    // couch step j: imaging plane over patient +z (the region the table sweeps)
    const z = (j / (nz - 1)) * lenU;
    const src = [sx, sy, z];
    for (let i = 0; i < nw; i++) {
      const u = (i - halfU) * pxU;
      let dx = dcx + ux * u - sx, dy = dcy + uy * u - sy, dz = 0;   // cell z == src z -> dz 0
      const dist = Math.hypot(dx, dy, dz); dx /= dist; dy /= dist; dz /= dist;
      let T = 0;
      if (voxel) {
        const L = phantom.trace(src, [dx, dy, dz], dist);
        let nh = 0; for (let m = 1; m < nmat; m++) { const lm = L[m]; if (lm) { hitId[nh] = m; hitLen[nh] = lm; nh++; } }
        for (let b = 0; b < nb; b++) { let e = 0; for (let k = 0; k < nh; k++) e += muMat[hitId[k]][b] * hitLen[k]; T += bins[b].w * Math.exp(-e); }
      } else {
        const { bone, soft, marrow } = phantom.trace(src, [dx, dy, dz], dist);
        for (let b = 0; b < nb; b++) T += bins[b].w * Math.exp(-(muSoft[b] * soft + muBone[b] * bone + muMarr[b] * marrow));
      }
      const d = I0 * (refDist2 / (dist * dist)) * T;
      dose[j * nw + i] = d;
      if (d < mn) mn = d; if (d > mx) mx = d;
    }
  }
  // Display window for the log (line-integral) mapping: p = ln(open/dose). Normalise
  // to a high PERCENTILE of p, not the absolute densest ray, so a handful of extreme
  // paths (e.g. laterally through both shoulders) saturate to white instead of
  // compressing the whole gray scale. Computed once here so stitching stays stable.
  const floor = Math.max(mn, mx * 1e-12) || 1e-12;
  const ps = new Float32Array(nw * nz);
  for (let k = 0; k < ps.length; k++) ps[k] = Math.log(mx / Math.max(dose[k], floor));
  const sorted = Float32Array.from(ps).sort();
  const pmax = Math.max(sorted[Math.min(ps.length - 1, Math.floor(ps.length * 0.997))], 1e-3);
  return { dose, nw, nz, mn, mx, pmax };             // fixed window for stable stitching
}

// Paint the topogram: attenuated (bone) -> bright, open field -> dark. Row 0 of the
// dose is the isocentre and sits at the TOP of the image (= scan start); rows fill
// downward as the couch advances. rowLimit (default = all) draws only the rows the
// table has reached so far, so the image stitches in during the travel. The gray
// window is the scan's fixed mn/mx so a strip's brightness doesn't shift as more
// rows arrive.
function drawScout(cv, data, rowLimit, from = 0) {
  if (!cv) return;
  const { dose, nw, nz, mn, mx } = data;
  // The LATERAL scout is rotated 90° so the patient LONG axis (scan length, z) runs
  // HORIZONTALLY (start/superior at the left, table feed = left→right) and the
  // anterior-posterior depth runs vertically. The AP scout stays portrait (long axis
  // vertical). This lets the reposition buttons read naturally: AP left/right = medio-
  // lateral, LAT up/down = anterior/posterior, with the table-feed axis handled by the
  // box drag in each view.
  const rotated = cv.id === 'scoutLAT';
  const lim = rowLimit == null ? nz : Math.max(0, Math.min(nz, Math.round(rowLimit)));
  const outW = rotated ? nz : nw, outH = rotated ? nw : nz;
  if (cv.width !== outW || cv.height !== outH) { cv.width = outW; cv.height = outH; }
  const g = cv.getContext('2d');
  const img = g.createImageData(outW, outH);
  const d8 = img.data;
  for (let k = 0; k < d8.length; k += 4) { d8[k] = d8[k + 1] = d8[k + 2] = 0; d8[k + 3] = 255; } // unscanned = black
  // Log (line-integral) display, like a real scout/DR system: gray ∝ ln(open/dose).
  // A body spans many DECADES of transmission (lungs ~e^-1, shoulders ~e^-12); a
  // linear dose window crushes everything but the densest ray to white — the classic
  // "underexposed" all-white scout. The log spreads those decades across the gray
  // scale: air black, lungs dark gray, mediastinum/spine mid-gray with detail, the
  // densest path white. Window fixed from the scan's mn/mx so stitching is stable.
  const floor = Math.max(mn, mx * 1e-12) || 1e-12;
  const pmax = data.pmax || Math.log(mx / floor) || 1;   // percentile window from scoutProjection
  const kW = 650 / (cv.scoutW || 650), kL = 0.5 - ((cv.scoutL ?? 50) - 50) / 650;       // the console's scout window (650/50: as taken)
  const GAMMA = 1.4;                                  // film-like response: lungs dark, soft tissue mid-gray
  for (let j = Math.max(0, Math.round(from)); j < lim; j++) {      // j = scan-length index (0 = start/superior)
    for (let i = 0; i < nw; i++) {                   // i = cross index (mediolateral AP / depth LAT)
      const p = Math.max(0, Math.min(1, (Math.min(1, Math.log(mx / Math.max(dose[j * nw + i], floor)) / pmax) - 0.5) * kW + kL));   // 0 open … 1 dense (clip white)
      const v = Math.round(255 * Math.pow(p, GAMMA));
      const ox = rotated ? j : i;                    // LAT: scan length → x (left = start)
      // LAT depth → y, flipped so the ANTERIOR side is at the top (posterior at the bottom
      // for a supine patient); AP: scan length → y (top = start).
      const oy = rotated ? (nw - 1 - i) : j;
      const o = (oy * outW + ox) * 4;
      d8[o] = d8[o + 1] = d8[o + 2] = v;
    }
  }
  g.putImageData(img, 0, 0);
}

// Lay the two scouts out at ONE shared mm->px scale, top-aligned, so a horizontal
// line crosses both panels at the SAME table position (they differ only as
// orthogonal views). AP ends up twice as wide as LAT (180 vs 90 mm); both share the
// same height (scan length), which is what lets a scan box lock the two views into a
// single 3D cylinder. The panel aspect follows scan length: short scans read square,
// long scans read portrait.
function layoutScouts() {
  const box = ctx.$('ctScouts');
  const row = box && box.querySelector('.scoutrow');
  const ap = ctx.$('scoutAP'), lat = ctx.$('scoutLAT');
  if (!box || !row || !ap || !lat || (row.clientWidth < 1 && box.closest('.cc'))) return;      // (out of sight on the console)
  const tall = !!box.closest('.cc-dl');                // beside the console: one above the other
  const cs = getComputedStyle(row);
  const colGap = parseFloat(cs.columnGap || cs.gap) || 16;
  const hdr = box.querySelector('.scouthdr');
  const hdrH = (hdr ? hdr.offsetHeight : 18) + 6;      // header + column inner gap
  const availW = Math.max(40, row.clientWidth - colGap);
  const availH = Math.max(40, row.clientHeight - hdrH); // the scoutrow's own height (table sits below)
  // Both scout windows are the SAME square (capped by the available height so they never
  // clip into the scan-group table below). Each image (AP landscape, rotated LATERAL
  // portrait) is letterboxed inside its square via .scoutfit, which the scan boxes are
  // positioned within; the blank padding hosts the overlaid reposition buttons.
  const S = Math.max(40, Math.floor(tall ? Math.min(row.clientWidth, (row.clientHeight - 2 * hdrH - colGap) / 2) : Math.min(availH, availW / 2)));
  const place = (cv) => {
    const wrap = cv.closest('.scoutwrap'), fit = cv.parentElement;
    if (!wrap || !fit) return;
    wrap.style.width = S + 'px'; wrap.style.height = S + 'px';
    const ar = (cv.width || 1) / (cv.height || 1);   // native image aspect (already rotated for LAT)
    let w = S, h = S / ar; if (h > S) { h = S; w = S * ar; }
    fit.style.width = Math.round(w) + 'px'; fit.style.height = Math.round(h) + 'px';
  };
  place(ap); place(lat);
  applyScoutXform('ap'); applyScoutXform('lat');   // keep any active zoom/pan across relayout
}
// ---- scout zoom + pan ----
// The transform is applied to the .scoutfit (which holds the image AND the scan/recon boxes), so
// they zoom/pan together; the reposition buttons live on the .scoutwrap and stay put. overflow:
// hidden on the wrap clips the zoomed image.
const scoutZoom = { ap: { z: 1, px: 0, py: 0 }, lat: { z: 1, px: 0, py: 0 } };
function applyScoutXform(view) {
  const fit = ctx.$(view === 'ap' ? 'fitAP' : 'fitLAT'); if (!fit) return;
  const s = scoutZoom[view];
  fit.style.transformOrigin = '0 0';
  fit.style.transform = s.z === 1 ? '' : ('translate(' + s.px + 'px,' + s.py + 'px) scale(' + s.z + ')');
}
function wireScoutZoom() {
  ['ap', 'lat'].forEach(view => {
    const wrap = ctx.$(view === 'ap' ? 'wrapAP' : 'wrapLAT'), fit = ctx.$(view === 'ap' ? 'fitAP' : 'fitLAT');
    if (!wrap || !fit) return;
    wrap.addEventListener('wheel', (e) => {              // wheel = zoom, anchored at the cursor
      e.preventDefault(); const s = scoutZoom[view], r = fit.getBoundingClientRect();
      const lx = (e.clientX - r.left) / s.z, ly = (e.clientY - r.top) / s.z;   // fit-local point under cursor
      const nz = clampV(s.z * (e.deltaY < 0 ? 1.18 : 1 / 1.18), 1, 6);
      const fitLeft0 = r.left - s.px, fitTop0 = r.top - s.py;                    // untransformed top-left
      s.px = e.clientX - fitLeft0 - lx * nz; s.py = e.clientY - fitTop0 - ly * nz; s.z = nz;
      if (nz === 1) { s.px = 0; s.py = 0; }
      applyScoutXform(view);
    }, { passive: false });
    wrap.addEventListener('pointerdown', (e) => {         // drag empty image area = pan (only when zoomed)
      if (e.target.closest('.scanbox, .reconbox, .reposcluster, .eh')) return;   // boxes/handles/buttons keep their drag
      const s = scoutZoom[view]; if (s.z <= 1) return;
      e.preventDefault(); try { wrap.setPointerCapture(e.pointerId); } catch (_) {}
      const start = { x: e.clientX, y: e.clientY, px: s.px, py: s.py };
      const move = (ev) => { s.px = start.px + (ev.clientX - start.x); s.py = start.py + (ev.clientY - start.y); applyScoutXform(view); };
      const up = () => { wrap.removeEventListener('pointermove', move); wrap.removeEventListener('pointerup', up); wrap.removeEventListener('pointercancel', up); };
      wrap.addEventListener('pointermove', move); wrap.addEventListener('pointerup', up); wrap.addEventListener('pointercancel', up);
    });
    wrap.addEventListener('dblclick', () => { scoutZoom[view] = { z: 1, px: 0, py: 0 }; applyScoutXform(view); });   // reset
  });
}

// keep the last scout data for later phases (scan box) to reuse the geometry/dims
let lastAP = null, lastLAT = null;
// token that invalidates an in-flight scout when the session is torn down (mode
// switch / abort), so a running acquisition stops moving the couch in the background.
let scoutToken = 0;
function cancelScout() { scoutToken++; }

// ==================== Phase 4: scan groups (up to 4 planned scans) ====================
// Each scan group has its own coloured box on both scouts (per-group AP↔LAT cylinder
// lock) and its own parameters, shown as a colour-coded row in the scan-group table.
const BOX_MIN = 0.05;                 // smallest cross-extent (normalized to the scout FOV)
// Smallest SCAN LENGTH is PHYSICAL (mm), not scout-relative: 5% of a whole-body scout
// would force a ~57 mm minimum and block short ranges like S10→I10 (20 mm).
const BOX_MIN_MM = 10;
const boxMinLenN = () => Math.max(1e-4, BOX_MIN_MM / Math.max(1, ctx.S.ct.scanLen));
const MOVE_THRESH = 0.5;              // mm: below this, no table move is needed
const TABLE_SPEED = 45;              // mm/s couch reposition speed (NOT the acquisition table speed)
const N_GROUPS = 4;
// ---- acquisition geometry stations (reference General Electrons "Image Thickness" dialog) ----
const DET_ROW_OPTS = [8, 16, 32, 64, 128];        // detector rows (MDCT generations)
const DEL_MM = 0.625;                             // detector element (DEL) size — FIXED (a physical property)
const ELEMENTS = [DEL_MM];                        // beam collimation = rows × DEL (one collimation per row count)
const ACQ_THK = [0.625, 1.25, 2.5, 3.75, 5, 7.5, 10];  // reconstructed helical-thickness stations
const PITCH_ACQ = [0.562, 0.938, 1.375, 1.75];    // pitch stations
const ROT_STATIONS = [0.25, 0.4, 0.5, 0.75, 1.0, 1.5, 2.0];   // s / rotation
// Derived acquisition values. Canonical stored fields: detRows, beamColl, pitch,
// sliceThk (= reconstructed helical thickness). Beam collimation = rows × detector
// element, so element (min recon thickness) = beamColl / rows; table speed (mm/rot)
// = pitch × beam collimation (⇒ pitch = table speed / beam collimation).
const acqThkOf = (g) => g.beamColl / g.detRows;             // detector element = min recon thickness (mm)
// table travel per rotation (mm/rot) = pitch × beam collimation. SSCT collimates the beam to
// the ACQUIRED SLICE THICKNESS (the collimator sets slice width on a single-row detector), not
// to the 0.625 mm element — otherwise a 240 mm scan reads 200+ s instead of a realistic ~25 s.
// the width the beam irradiates: on a single row it is opened to the slice, not to one element
const beamWidthOf = (g) => (g.detRows === 1 ? Math.max(groupBaseThk(g), g.beamColl) : g.beamColl);
// an axial rotation has no table feed at all (the couch stands still while the gantry turns)
const tableSpeedOf = (g) => (isAxial(g) ? 0 : g.v ? Con.speedRot(g.v) : g.pitch * beamWidthOf(g));
const validColls = (rows) => ELEMENTS.map((e) => rows * e); // beam-collimation stations for a row count
const detConfig = (g) => g.detRows + ' × ' + fmtNum(acqThkOf(g));
const nearestIn = (list, v) => list.reduce((a, b) => Math.abs(b - v) < Math.abs(a - v) ? b : a, list[0]);

const grp = (i) => ctx.S.ct.groups[i];
const activeGrp = () => grp(ctx.S.ct.activeGroup);
const clampV = (v, a, b) => Math.max(a, Math.min(b, v));
// ---- scan type: helical or wide-cone AXIAL (core/ctAxial.js) ----
// The scout planner's Scan type sets the examination: 'helical' (the default) scouts with
// topograms, the couch travelling, and any group may still be made axial; 'axial' builds the
// whole examination round one cone position at the landmark — wide-cone scouts, every group
// axial and inside the cone. A group's own scanType says how THAT group is exposed. A
// monitoring series is its own kind (one slice, scanned over and over) and keeps its rules.
const axialPlan = () => (ctx && ctx.S.ct.scanType) === 'axial';
const isAxial = (g) => !!g && g.scanType === 'axial' && !g.monitor;
// ---- the vendor console (ctConsole.js) prescribes the same groups, each carrying its own settings as
// g.v (core/ctConsole.js): 20 or 40 mm of detector, helical, stepped axial, cine or cardiac ----
const vendorIface = () => (ctx && ctx.S.ct.iface) === 'vendor';
const freeBox = () => isElectrons() || vendorIface();                  // the box may be off centre: the couch never moves sideways
const isStep = (g) => !!(g && g.v) && !Con.isHelical(g.v);             // the couch stands still for each rotation
const beside = (v, dir = Math.sign(v.end - v.start) || 1) => (Con.isHelical(v) ? v.start : Con.isCine(v) ? v.start + (v.cov - v.thk) / 2 : v.start + dir * (v.cov - v.thk) / 2);
const groupStartPos = (g) => (g.v ? clampTablePosMM(beside(g.v)) : isAxial(g) ? axialCouchPos(g) : scanStartMM() + g.box.top * ctx.S.ct.scanLen);
let conHook = null, conVoice = null;
const emit = (type, data) => conHook?.(type, data);
function fmtNum(x) { return (Math.round(x * 1000) / 1000).toString(); }
function sanitizeNum(s, fallback) { const n = parseFloat(String(s).replace(/[^0-9.\-]/g, '')); return isFinite(n) ? n : fallback; }
// Parse a typed table position. Accepts the DISPLAY convention ('S10' = superior = −10 mm,
// 'I10' = inferior = +10 mm) as well as raw signed mm — otherwise typing the value exactly
// as the table shows it ('S10.0') silently became +10 (inferior).
function parseTablePos(s, fallback) {
  const m = String(s).trim().match(/^([SsIi])\s*(\d+\.?\d*)/);
  if (m) { const v = parseFloat(m[2]); if (isFinite(v)) return /[Ss]/.test(m[1]) ? -v : v; }
  return sanitizeNum(s, fallback);
}

// calculated fields
function groupScanLenMM(g) { return Math.abs(g.box.bot - g.box.top) * ctx.S.ct.scanLen; }
// Slice thickness + interval live on the RECONSTRUCTIONS (the recon table), not the acquisition.
// The base transverse volume is reconstructed at the FINEST recon it must serve, and thicker
// recons are reformatted from it. The detector element is the physical thickness floor.
function groupBaseThk(g) { const el = acqThkOf(g); return Math.max(el, Math.min(...groupRecons(g).map((r) => Math.max(r.thk || el, el)))); }
function groupBaseInterval(g) { return Math.max(0.1, Math.min(...groupRecons(g).map((r) => r.interval || 5))); }
function groupImages(g) { if (g.v) return Con.imagesPerPass(g.v); return Math.max(1, Math.round(groupScanLenMM(g) / groupBaseInterval(g))); }
// # of slices for ONE recon = its coverage along its slice-advance axis / its interval:
// transverse advances along the scan (sub-range of the scan length); coronal / sagittal
// advance across the DFOV (A/P and R/L respectively).
function reconSliceCount(g, r) {
  const span = (!r.plane || r.plane === 'transverse')
    ? Math.abs((r.subBot != null ? r.subBot : 1) - (r.subTop != null ? r.subTop : 0)) * groupScanLenMM(g)
    : groupDFOV(g);
  return Math.max(1, Math.round(span / Math.max(r.interval || 1, 0.1)));
}
// scan time = scan length / (table feed per second); feed/s = tableSpeed(mm/rot) / rotSpeed(s/rot).
// An axial group is one rotation, whatever its length.
function groupExpTime(g) {
  if (g.v) return Con.exposureS(g.v);
  if (isAxial(g)) return axialExposureS(g.rotSpeed);
  const feed = Math.max(tableSpeedOf(g), 1e-3); return (groupScanLenMM(g) / feed) * g.rotSpeed;
}

function defaultGroups() {
  // Default acquisition is SSCT (single detector row) → beam collimation = 1 × 0.625 mm DEL.
  // Switching to MSCT restores a multi-row default (see ctApplyAcqMode).
  const sf = defaultSfov();
  const base = { detRows: 1, beamColl: DEL_MM, pitch: 0.938, rotSpeed: 0.5, sfovMM: sf.mm, sfovName: sf.name,
    // the planner's scan type (an Axial plan's groups take their collimation from syncAxialGroup)
    scanType: axialPlan() ? 'axial' : 'helical',
    // Scan delay is either a fixed wait or a bolus-tracked trigger. A group set to 'bolus'
    // IS the monitoring series: a single slice at one location, scanned repeatedly while an
    // ROI is watched, exactly as a console plans a monitoring series ahead of the diagnostic
    // one. When it triggers, the scan moves on to the next enabled group.
    delayMode: 'time',
    bolus: { thrHU: 150, auto: true, roi: { x: 0.5, y: 0.44, r: 0.055 }, postDelay: 4 } };
  return [
    { on: true,  vis: true, box: { top: 0.10, bot: 0.90, apL: 0.28, apR: 0.72, latL: 0.28, latR: 0.72 }, kv: 120, ma: 295, sliceThk: 5,    ...base, interval: 5,    tilt: 0, delay: 0 },
    { on: false, vis: true, box: { top: 0.14, bot: 0.50, apL: 0.36, apR: 0.64, latL: 0.36, latR: 0.64 }, kv: 120, ma: 295, sliceThk: 2.5,  ...base, interval: 2.5,  tilt: 0, delay: 0 },
    { on: false, vis: true, box: { top: 0.55, bot: 0.86, apL: 0.36, apR: 0.64, latL: 0.36, latR: 0.64 }, kv: 120, ma: 295, sliceThk: 1.25, ...base, interval: 1.25, tilt: 0, delay: 0 },
    { on: false, vis: true, box: { top: 0.30, bot: 0.70, apL: 0.40, apR: 0.60, latL: 0.40, latR: 0.60 }, kv: 120, ma: 295, sliceThk: 5,    ...base, interval: 5,    tilt: 0, delay: 0 },
  ];
}

// ---- wide-cone axial groups ----
// Where a scan box may lie, in scout-normalised units. A helical box may run into the blank
// margin beyond the scout. An axial box is never longer than the cone, and in an Axial plan it
// stays inside the cone that stands over the landmark — which is the whole wide-cone scout.
const SCAN_LO = -0.6, SCAN_HI = 1.6;
function scanBounds(g) {
  const c = ctx.S.ct;
  if (!isAxial(g)) return { lo: SCAN_LO, hi: SCAN_HI, maxLen: Infinity };
  const maxLen = AXIAL_COVERAGE_MM / Math.max(1, c.scanLen);
  if (!axialPlan()) return { lo: SCAN_LO, hi: SCAN_HI, maxLen };
  const w = axialWindow(scanStartMM(), c.scanLen);
  return { lo: Math.max(SCAN_LO, w.lo), hi: Math.min(SCAN_HI, w.hi), maxLen };
}
// Keep an axial group's acquisition in step with its range: the range fitted to the cone
// (scanBounds), then the beam opened to the narrowest collimation station that covers it, rows
// x 0.625 mm. Run whenever the plan is drawn, so a range changed any way at all — a drag, a
// typed edge, a longer scout re-scaling every box — always shows, doses and scans with the
// collimation it will really have.
function syncAxialGroup(g) {
  if (!isAxial(g)) return;
  const B = scanBounds(g), r = fitAxialRange(g.box.top, g.box.bot, B);
  g.box.top = r.top; g.box.bot = r.bot;
  g.beamColl = axialCollimationMM(groupScanLenMM(g));
  g.detRows = axialRows(g.beamColl, DEL_MM);
}
function syncAxialGroups() { (ctx.S.ct.groups || []).forEach(syncAxialGroup); }
// Where the couch stands for an axial group (table position, mm). In an Axial plan it never
// leaves the landmark: the cone was centred there for the scouts and holds every group, the
// beam collimated to each group's own range. Otherwise it parks with the range centred in the
// cone.
function axialCouchPos(g) {
  if (axialPlan()) return clampTablePosMM(0);
  return clampTablePosMM(scanStartMM() + (g.box.top + g.box.bot) / 2 * ctx.S.ct.scanLen);
}
// One group's scan type, from the scan-group table. Going axial keeps the helical detector
// set-up so it comes back if the group goes helical again (then squared with SSCT / MSCT).
function setGroupScanType(g, type) {
  if (!g || g.monitor || (g.scanType || 'helical') === type) return;
  if (type === 'axial') {
    g.helicalAcq = { detRows: g.detRows, beamColl: g.beamColl };
    g.scanType = 'axial';
    syncAxialGroup(g);
  } else {
    const h = g.helicalAcq || { detRows: 16, beamColl: 16 * DEL_MM };
    g.scanType = 'helical'; g.detRows = h.detRows; g.beamColl = h.beamColl; g.helicalAcq = null;
    fitRowsToAcqMode(g, !!(ctx.S.ct.features && ctx.S.ct.features.coneBeam));
  }
}
// The scout planner's Scan type. Chosen before the scouts, like the zero: the scouts are taken
// differently for each (a topogram sweep, or one exposure through the cone), so it is fixed
// once they are on screen. Axial pins the scout to the cone's 16 cm round the landmark; the
// helical scout range is put by and comes back when Helical is chosen again.
function setPlanScanType(type) {
  const c = ctx.S.ct;
  if (c.phase !== 'idle' || (c.scanType || 'helical') === type) return;
  if (type === 'axial') {
    c.helicalScout = { start: c.scanStart, len: c.scanLen };
    const r = axialScoutRange(); c.scanStart = r.start; c.scanLen = r.len;
  } else if (c.helicalScout) {
    c.scanStart = c.helicalScout.start; c.scanLen = c.helicalScout.len; c.helicalScout = null;
  }
  c.scanType = type;
  resetScanBox();                     // the groups follow the plan
  ctx.syncScene();                    // the cone-edge lasers
  updateCTReadouts(); updateConsoleFlash();
  const where = type === 'axial' ? 'the landmark, under the wide cone' : 'the scout start';
  setHint(!c.isocentred ? 'Set the isocentre, then acquire scouts to plan the scan.'
    : atMoveTarget() ? 'Table at ' + where + ' — press START to acquire scouts.'
    : scoutsMoveThemselves() ? 'Press START to acquire scouts.'
    : 'Press MOVE TO SCAN to bring the table to ' + where + '.');
}
// A new subject (app.js) or a protocol has just set a fresh scout range. In an Axial plan that
// range is put by for Helical and the scout stays on the cone.
function keepAxialScout() {
  const c = ctx.S.ct; if (!axialPlan()) return;
  const r = axialScoutRange();
  c.helicalScout = { start: c.scanStart, len: c.scanLen };
  c.scanStart = r.start; c.scanLen = r.len;
  updateCTReadouts(); updateConsoleFlash();
}
// Reflect the plan's scan type on its segment; outside scouting only the chosen one stays lit.
function renderScanTypeSeg() {
  const seg = ctx.$('ctScanTypeSeg'); if (!seg) return;
  const c = ctx.S.ct, cur = c.scanType || 'helical';
  [...seg.children].forEach((b) => {
    const on = b.dataset.scantype === cur;
    b.classList.toggle('on', on);
    b.disabled = !on && c.phase !== 'idle';
  });
}

function initScanBoxes() {
  buildGroupBoxes('fitAP', 'ap');
  buildGroupBoxes('fitLAT', 'lat');
  document.querySelectorAll('#ctScouts .reconbox').forEach((el) => wireReconBox(el, el.dataset.view));
  wireScanGroupTable();
  wireReconPlan();
  wireReposButtons();
}
// one DOM box per group per scout (shown/positioned per group in renderScanBoxes)
function buildGroupBoxes(wrapId, view) {
  const wrap = ctx.$(wrapId); if (!wrap) return;
  for (let gi = 0; gi < N_GROUPS; gi++) {
    const box = document.createElement('div');
    box.className = 'scanbox gc' + gi; box.dataset.group = gi; box.dataset.view = view;
    box.innerHTML = '<div class="slices"></div>' +
      '<div class="xh xh-h"></div><div class="xh xh-v"></div>' +
      '<div class="eh eh-t" data-edge="t"></div><div class="eh eh-b" data-edge="b"></div>' +
      '<div class="eh eh-l" data-edge="l"></div><div class="eh eh-r" data-edge="r"></div>';
    wrap.appendChild(box);
    wireScanBox(box, gi, view);
  }
}
// The boxes + table only show in the planning phase.
function showScanBoxes(on) { ctx.$('ctScouts')?.classList.toggle('planning', on); }
// Reset all groups to defaults + clear the committed table move.
function resetScanBox() {
  const c = ctx.S.ct;
  c.groups = defaultGroups(); c.activeGroup = 0;
  c.plan.targetX = c.plan.targetY = c.plan.committedX = c.plan.committedY = 0;
}
// Position + style every group box on both scouts, with per-slice dotted lines.
function renderScanBoxes() {
  const c = ctx.S.ct;
  syncAxialGroups();                  // an axial box is drawn as it will be scanned
  const reconSel = (c.activeRecon != null && c.activeRecon >= 0);
  document.querySelectorAll('#ctScouts .scanbox').forEach((el) => {
    const gi = +el.dataset.group, view = el.dataset.view, g = grp(gi);
    const shown = g.on && gi === c.activeGroup;   // only the SELECTED scan group's box shows
    el.classList.toggle('shown', shown);
    el.classList.toggle('active', shown);
    if (!shown) return;
    // AP: scan length (top/bot) → vertical, cross axis (apL/apR) → horizontal.
    // LAT (rotated): scan length (top/bot) → horizontal, depth (latL/latR) → vertical.
    if (view === 'ap') {
      el.style.left = (g.box.apL * 100) + '%'; el.style.width = ((g.box.apR - g.box.apL) * 100) + '%';
      el.style.top = (g.box.top * 100) + '%'; el.style.height = ((g.box.bot - g.box.top) * 100) + '%';
    } else {
      el.style.left = (g.box.top * 100) + '%'; el.style.width = ((g.box.bot - g.box.top) * 100) + '%';
      el.style.top = (g.box.latL * 100) + '%'; el.style.height = ((g.box.latR - g.box.latL) * 100) + '%';
    }
    // per-slice dotted scan lines — toggled by the group's Show button; hidden while a
    // recon is selected (reduce clutter)
    const sl = el.querySelector('.slices'), lenMM = groupScanLenMM(g), gInterval = groupBaseInterval(g);
    const period = lenMM > 0 ? (gInterval / lenMM) * 100 : 100;
    if (g.vis && !reconSel && period >= 0.7 && gInterval > 0) {
      const dir = view === 'ap' ? 'to bottom' : 'to right';
      sl.style.backgroundImage = 'repeating-linear-gradient(' + dir + ', var(--gc) 0, var(--gc) 1px, transparent 1px, transparent ' + period.toFixed(3) + '%)';
      sl.style.opacity = '0.55';
    } else { sl.style.backgroundImage = 'none'; }
  });
  renderReconBoxes();
  renderSfovLines();
}
// The active recon's sub-area box within the active scan group — draggable (move + resize
// along the scan axis) like the scan box, with a plane indicator (↔ / ⊗) in the middle.
function renderReconBoxes() {
  const c = ctx.S.ct, g = grp(c.activeGroup || 0);
  const recons = (g && g.on && c.phase === 'planning') ? groupRecons(g) : null;
  const r = (recons && c.activeRecon != null && c.activeRecon >= 0) ? recons[c.activeRecon] : null;
  document.querySelectorAll('#ctScouts .reconbox').forEach((el) => {
    el.classList.toggle('shown', !!r);
    if (!r) return;
    const view = el.dataset.view;
    const gT = g.box.top, gB = g.box.bot, t0 = gT + r.subTop * (gB - gT), t1 = gT + r.subBot * (gB - gT);
    if (view === 'ap') {
      el.style.left = (g.box.apL * 100) + '%'; el.style.width = ((g.box.apR - g.box.apL) * 100) + '%';
      el.style.top = (t0 * 100) + '%'; el.style.height = ((t1 - t0) * 100) + '%';
    } else {
      el.style.left = (t0 * 100) + '%'; el.style.width = ((t1 - t0) * 100) + '%';
      el.style.top = (g.box.latL * 100) + '%'; el.style.height = ((g.box.latR - g.box.latL) * 100) + '%';
    }
    el.querySelector('.rb-ind').innerHTML = reconIndicator(r.plane, view);
  });
}
// Plane indicators. The double-arrow points along the direction the recon's slices ADVANCE
// (its through-plane axis) as seen in that scout; when that axis is perpendicular to the scout
// it reads as a circled-X. Advance axis: transverse → I/S (z), coronal → A/P (y), sagittal → L/R (x).
// Scout axes: AP scout → horizontal = L/R (x), vertical = I/S (z); LATERAL → horizontal = I/S (z),
// vertical = A/P (y). So e.g. a coronal recon shows a VERTICAL (A/P) arrow on the lateral scout and
// a circled-X on the AP scout; a transverse recon shows an I/S arrow on both (vertical on AP,
// horizontal on lateral).
const RB_ARROW = '<svg viewBox="0 0 40 16" width="34" height="14"><path fill="none" stroke="#ffcf7a" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M8 8H32M8 8l4-4M8 8l4 4M32 8l-4-4M32 8l-4 4"/></svg>';
const RB_XCIRC = '<svg viewBox="0 0 24 24" width="20" height="20"><circle cx="12" cy="12" r="9" fill="none" stroke="#ffcf7a" stroke-width="2"/><path stroke="#ffcf7a" stroke-width="2" stroke-linecap="round" d="M8 8l8 8M16 8l-8 8"/></svg>';
const rbArrow = (vert) => RB_ARROW.replace('<svg ', '<svg style="transform:rotate(' + (vert ? 90 : 0) + 'deg)" ');
function reconIndicator(plane, view) {
  const adv = plane === 'coronal' ? 'y' : plane === 'sagittal' ? 'x' : 'z';   // slice-advance axis
  const H = view === 'ap' ? 'x' : 'z';   // this scout's horizontal axis
  const V = view === 'ap' ? 'z' : 'y';   // this scout's vertical axis
  if (adv === H) return rbArrow(false);  // arrow along the scout's horizontal
  if (adv === V) return rbArrow(true);   // arrow along the scout's vertical
  return RB_XCIRC;                        // advance axis is perpendicular to this scout
}
function wireReconBox(box, view) {
  box.addEventListener('pointerdown', (e) => {
    const c = ctx.S.ct, g = grp(c.activeGroup || 0);
    if (c.phase !== 'planning' || !g || !g.on || c.activeRecon == null || c.activeRecon < 0) return;
    const r = groupRecons(g)[c.activeRecon]; if (!r) return;
    const rect = box.parentElement.getBoundingClientRect();
    const edge = e.target.classList.contains('eh') ? e.target.dataset.edge : null;
    const gspan = Math.max(1e-3, g.box.bot - g.box.top);
    const s = { x: e.clientX, y: e.clientY, subTop: r.subTop, subBot: r.subBot };
    try { box.setPointerCapture(e.pointerId); } catch (_) {}
    e.preventDefault(); e.stopPropagation();
    const scanLo = view === 'ap' ? 't' : 'l', scanHi = view === 'ap' ? 'b' : 'r';
    const onMove = (ev) => {
      const du = (ev.clientX - s.x) / rect.width, dv = (ev.clientY - s.y) / rect.height;
      const d = ((view === 'ap' ? dv : du)) / gspan;   // delta in group-fraction units
      const MIN = 0.03;
      if (!edge) { const h = s.subBot - s.subTop, nt = clampV(s.subTop + d, 0, 1 - h); r.subTop = nt; r.subBot = nt + h; }
      else if (edge === scanLo) r.subTop = clampV(s.subTop + d, 0, r.subBot - MIN);
      else if (edge === scanHi) r.subBot = clampV(s.subBot + d, r.subTop + MIN, 1);
      renderReconBoxes(); renderReconPlan();
    };
    const onUp = () => { try { box.releasePointerCapture(e.pointerId); } catch (_) {} box.removeEventListener('pointermove', onMove); box.removeEventListener('pointerup', onUp); box.removeEventListener('pointercancel', onUp); };
    box.addEventListener('pointermove', onMove); box.addEventListener('pointerup', onUp); box.addEventListener('pointercancel', onUp);
  });
}
// Dark-purple dashed lines marking the SFOV lateral edges on both scouts (the SFOV has
// infinite length along the scan axis). AP: vertical lines at the mediolateral edges;
// LAT (rotated, z horizontal): horizontal lines at the AP-depth edges. Shown for the
// active group while planning.
function renderSfovLines() {
  const c = ctx.S.ct, g = grp(c.activeGroup || 0);
  const show = !!(g && g.sfovMM);                 // the SFOV edges are always marked on the scouts
  const half = (g && g.sfovMM ? g.sfovMM / scoutFov() : 1) / 2;
  document.querySelectorAll('#ctScouts .sfovline').forEach((el) => {
    el.style.display = show ? 'block' : 'none';
    if (!show) return;
    const pos = ((el.classList.contains('l') ? 0.5 - half : 0.5 + half) * 100) + '%';
    if (el.dataset.view === 'ap') el.style.left = pos; else el.style.top = pos;
  });
}

// Drag a group's box (move) or an edge handle (resize); selecting it makes the group
// active (drives the reposition plan). Per-group top/bot are AP↔LAT locked (cylinder);
// boxes stay axis-aligned rectangles.
function wireScanBox(box, gi, view) {
  box.addEventListener('pointerdown', (e) => {
    if (ctx.S.ct.phase !== 'planning' || !grp(gi).on || grp(gi).v?.done || gi !== ctx.S.ct.activeGroup) return;
    ctx.S.ct.activeGroup = gi;
    const rect = box.parentElement.getBoundingClientRect();
    const edge = e.target.classList.contains('eh') ? e.target.dataset.edge : null;
    const s = { x: e.clientX, y: e.clientY, box: { ...grp(gi).box } };
    try { box.setPointerCapture(e.pointerId); } catch (_) {}
    e.preventDefault(); e.stopPropagation();
    renderScanBoxes(); updatePlan();
    const onMove = (ev) => {
      applyBoxDrag(gi, view, edge, s.box, (ev.clientX - s.x) / rect.width, (ev.clientY - s.y) / rect.height, ev.shiftKey);
      renderScanBoxes(); updatePlan();
    };
    const onUp = () => {
      try { box.releasePointerCapture(e.pointerId); } catch (_) {}
      box.removeEventListener('pointermove', onMove);
      box.removeEventListener('pointerup', onUp); box.removeEventListener('pointercancel', onUp);
    };
    box.addEventListener('pointermove', onMove);
    box.addEventListener('pointerup', onUp); box.addEventListener('pointercancel', onUp);
  });
}
// The box is LOCKED at the centre of the scout on the cross axis (mediolateral on AP,
// depth on LAT) — cross repositioning is done by the reposition buttons, which move the
// table. The box only MOVES along the table long axis (scan length), and RESIZES
// symmetrically about its centre on either axis. Screen deltas map per view: on the
// portrait AP the scan-length axis is vertical (dv); on the rotated-landscape LAT it is
// horizontal (du).
// With Shift held a cross-axis edge moves on its own and the edge across from it stays where it is
// (where the box may sit off centre; elsewhere the centre is locked and the drag stays symmetric).
function applyBoxDrag(gi, view, edge, s0, du, dv, one = false) {
  const b = grp(gi).box;
  const CL = view === 'ap' ? 'apL' : 'latL', CR = view === 'ap' ? 'apR' : 'latR';   // this scout's cross axis
  const OL = view === 'ap' ? 'latL' : 'apL', OR = view === 'ap' ? 'latR' : 'apR';   // the OTHER scout's cross axis
  const scanD = view === 'ap' ? dv : du;    // delta along the scan-length axis (top/bot)
  const crossD = view === 'ap' ? du : dv;   // delta along the cross axis (apL/apR | latL/latR)
  const scanLo = view === 'ap' ? 't' : 'l', scanHi = view === 'ap' ? 'b' : 'r';
  // the scan box may be moved / lengthened BEYOND the scout image (into the blank margin): the
  // scan start/end then extend past the scouted region. An axial box cannot be drawn longer
  // than the cone, and in an Axial plan cannot leave it (scanBounds).
  const B = scanBounds(grp(gi)), elec = freeBox();
  if (!edge) {
    // MOVE along the table long axis. On General Electrons the box is also free on the cross axis (off-centre
    // DFOV placement); on Cannon/Toshibuzz the cross axis stays LOCKED at the scout centre.
    const h = s0.bot - s0.top, nt = clampV(s0.top + scanD, B.lo, B.hi - h);
    b.top = nt; b.bot = nt + h;
    if (elec) { const w = s0[CR] - s0[CL], nl = clampV(s0[CL] + crossD, -0.15, 1.15 - w); b[CL] = nl; b[CR] = nl + w; }
  } else if (edge === scanLo) {
    // scan-length edges move INDEPENDENTLY: extend the superior border without touching
    // the inferior one (the cross-axis width, below, stays symmetric).
    b.top = clampV(s0.top + scanD, Math.max(B.lo, s0.bot - B.maxLen), s0.bot - boxMinLenN());
  } else if (edge === scanHi) {
    b.bot = clampV(s0.bot + scanD, s0.top + boxMinLenN(), Math.min(B.hi, s0.top + B.maxLen));
  } else {
    // Cross-axis RESIZE, symmetric about the box centre. AP (mediolateral) and LAT (AP) extents
    // are LINKED to one half-width (the scan volume is a circular cylinder, never an ellipse).
    // Cannon locks that centre at 0.5; General Electrons keeps whatever off-centre position the box was dragged to.
    const cAxis = elec ? (s0[CL] + s0[CR]) / 2 : 0.5, oAxis = elec ? (s0[OL] + s0[OR]) / 2 : 0.5;
    const low = edge === 'l' || edge === 't', v = grp(gi).v, most = v ? Math.min(0.5, Con.sfovOf(v) / 2 / scoutFov()) : 0.5;
    const [nl, nr] = Con.crossResize(s0[CL], s0[CR], low, crossD, { one: one && elec, centre: cAxis, min: BOX_MIN / 2, most }), half = (nr - nl) / 2;
    b[CL] = nl; b[CR] = nr;
    b[OL] = oAxis - half; b[OR] = oAxis + half;
  }
  if (grp(gi).v) consoleFromBox(grp(gi), !edge ? null : edge === scanLo ? 'lo' : edge === scanHi ? 'hi' : 'across');
  if (elec) renderScanGroups();   // refresh the DFOV-centre readout from the new box position
}

// ---- scout reposition buttons ----------------------------------------------
// The box is locked at the scout centre, so imaging an off-centre region means moving
// the PATIENT: the buttons pan the scout image under the fixed box and set the scan-
// centre offset (mm), which requires a table reposition to commit. AP buttons shift the
// mediolateral centre (left/right); LATERAL buttons shift the anteroposterior centre
// (up/down). The table-feed axis in each view is handled by dragging the box instead.
const REPOS_STEP = { small: 5, large: 25 };   // mm per press (single vs double chevron)
function nudgeRepos(axis, dir, big) {
  const c = ctx.S.ct;
  if (c.phase !== 'planning') return;
  const step = (big ? REPOS_STEP.large : REPOS_STEP.small) * dir;
  const lim = scoutFov() / 2;                 // keep the scan centre inside the scout FOV
  // mediolateral is additionally bound by the couch's Lateral Slide spec (Aqualion ONE: ±85 mm)
  const xlim = Math.min(lim, tableSpec().latMM || lim);
  if (axis === 'x') c.plan.targetX = clampV(c.plan.targetX + step, -xlim, xlim);
  else c.plan.targetY = clampV(c.plan.targetY + step, -lim, lim);
  updatePlan();
}
// Pan each scout so the (centred) box sits over the button-selected scan centre. AP pans
// mediolaterally (horizontal); the rotated LATERAL pans anteroposteriorly (vertical).
function applyScoutPan() {
  const c = ctx.S.ct, fov = scoutFov() || 1;
  // Pan so the centred box (the dashed cross-line) always sits over the anatomy that the
  // isocentre will image at the current scan-centre offset — i.e. the target, not the delta
  // still to travel. After Move-to-Scan the couch has physically brought that anatomy to the
  // iso, so the scout's centre line then matches the 3D lateral crosshair.
  const ax = -(c.plan.targetX / fov) * 100;
  const ay = -(c.plan.targetY / fov) * 100;
  const ap = ctx.$('scoutAP'), lat = ctx.$('scoutLAT');
  if (ap) ap.style.transform = 'translate(' + ax.toFixed(2) + '%, 0)';
  if (lat) lat.style.transform = 'translate(0, ' + ay.toFixed(2) + '%)';
}
function wireReposButtons() {
  const handler = (e) => {
    const b = e.target.closest('button[data-repo]'); if (!b) return;
    nudgeRepos(b.dataset.repo, +b.dataset.dir, b.dataset.big === '1');
  };
  ctx.$('reposAP')?.addEventListener('click', handler);
  ctx.$('reposLAT')?.addEventListener('click', handler);
}

// Scans run sequentially, so the reposition before START is for the NEXT (first)
// scan = group 1. Moving a later group's box does NOT require a table move.
function updatePlan() {
  syncAxialGroups();                  // axial ranges + collimation, before anything reads them
  for (const q of ctx.S.ct.groups) if (q.v && q.on) setConsoleMA(q);
  const c = ctx.S.ct, g = grp(0), len = c.scanLen, off = scanStartMM();
  const set = (id, v) => { const el = ctx.$(id); if (el) el.textContent = v; };
  set('ctScanStartV', fmtTablePos(off + g.box.top * len) + ' mm');
  set('ctScanEndV', fmtTablePos(off + g.box.bot * len) + ' mm');
  // The scan box is locked at the scout centre on the cross axes; the mediolateral (X)
  // and anteroposterior (Y) scan-centre offsets come from the reposition buttons
  // (c.plan.targetX / targetY), which is what requires a table move.
  applyScoutPan();
  updatePlanReady();
  renderScanGroups();
  renderReconPlan();
  renderSfovLines();
  emit('plan');
}

// ---- scan-group table ---- (single click to edit / pick / toggle / delete)
function wireScanGroupTable() {
  const cont = ctx.$('ctScanGroups'); if (!cont) return;
  cont.addEventListener('click', (e) => {
    if (e.target.closest('.sg-add')) { addGroup(); return; }
    const del = e.target.closest('.sg-num.del');
    if (del) { const gi = +del.closest('tr').dataset.group; if (gi > 0) { grp(gi).on = false; if (ctx.S.ct.activeGroup === gi) ctx.S.ct.activeGroup = 0; renderScanBoxes(); updatePlan(); } return; }
    const eye = e.target.closest('.sg-eye');
    if (eye) { const gi = +eye.closest('tr').dataset.group; grp(gi).vis = !grp(gi).vis; renderScanBoxes(); renderScanGroups(); return; }
    const el = e.target.closest('[data-act]');
    if (el) { openFieldEditor(+el.closest('tr').dataset.group, el.dataset.act); return; }
    const row = e.target.closest('tr[data-group]');
    if (row) { ctx.S.ct.activeGroup = +row.dataset.group; ctx.S.ct.activeRecon = -1; renderScanBoxes(); updatePlan(); }
  });
}
function openFieldEditor(gi, act) {
  const g = grp(gi), len = ctx.S.ct.scanLen;
  ctx.S.ct.activeGroup = gi; renderScanBoxes();
  const done = () => { renderScanBoxes(); updatePlan(); };
  const type = (label, cur, apply) => openTypedPopup(label, cur, (v) => { apply(sanitizeNum(v, cur)); done(); });
  // table positions display + parse the S/I convention ('S10' = −10 mm)
  const typePos = (label, cur, apply) => openTypedPopup(label, fmtTablePos(cur), (v) => { apply(parseTablePos(v, cur)); done(); });
  const station = (label, list, cur, fmt, apply) => openStationPopup(label, list, cur, fmt, (v) => { apply(v); done(); });
  const off = scanStartMM(), B = scanBounds(g);   // an axial range stays within the cone
  if (act === 'start') typePos('Start location (mm · S superior / I inferior)', Math.round(off + g.box.top * len), (v) => { g.box.top = clampV((v - off) / len, Math.max(B.lo, g.box.bot - B.maxLen), g.box.bot - boxMinLenN()); });
  else if (act === 'end') typePos('End location (mm · S superior / I inferior)', Math.round(off + g.box.bot * len), (v) => { g.box.bot = clampV((v - off) / len, g.box.top + boxMinLenN(), Math.min(B.hi, g.box.top + B.maxLen)); });
  else if (act === 'type') station('Scan type', [0, 1], isAxial(g) ? 1 : 0,
    (i) => ['Helical', 'Axial  ·  wide cone, one rotation, up to ' + AXIAL_COVERAGE_MM / 10 + ' cm'][i],
    (i) => setGroupScanType(g, i ? 'axial' : 'helical'));
  else if (act === 'interval') type('Slice interval (mm)', fmtNum(g.interval), (v) => { g.interval = clampV(v, 0.1, 50); });
  else if (act === 'kv') type('Tube voltage (kV)', g.kv, (v) => { g.kv = clampV(Math.round(v), 70, 140); });
  else if (act === 'ma') type('Tube current (mA)', g.ma, (v) => { g.ma = clampV(Math.round(v), 10, 800); });
  else if (act === 'delay') {
    // The monitoring row's own delay is not editable — it is 0 by definition, because the
    // delay is what the series exists to measure. Editing is done on its enhanced partner.
    if (g.monitor) { setHint('The monitoring series has no delay — set the trigger on its enhanced group below.'); done(); return; }
    const cur = g.delayMode === 'test' ? 3 : g.delayMode === 'bolus' ? (g.bolus.auto ? 1 : 2) : 0;
    station('Scan delay', [0, 1, 2, 3], cur,
      (i) => ['Fixed time delay', 'Bolus tracking · auto trigger', 'Bolus tracking · manual trigger',
              'Test bolus · measure the delay'][i],
      (i) => {
        if (i === 0) {
          clearBolusPair(gi);
          setTimeout(() => type('Scan delay (seconds)', g.delay,
            (v) => { g.delay = clampV(Math.round(v), 0, 600); }), 60);
          return;
        }
        const kind = i === 3 ? 'test' : 'bolus';
        // Already paired: switch technique in place rather than rebuilding the pair.
        if (g.delayMode === 'bolus' || g.delayMode === 'test') {
          g.delayMode = kind; g.bolus.auto = (i === 1);
          setTimeout(() => askFor(g, kind), 60);
        } else if (makeBolusPair(gi, i === 1, kind)) {
          setTimeout(() => askFor(grp(gi + 1), kind), 60);
        }
      });
    // A tracked scan is defined by its threshold; a test bolus by how long you watch for.
    function askFor(e, kind) {
      if (!e) return;
      if (kind === 'test') type('Test-bolus duration (seconds)', e.bolus.testDur || 40,
        (v) => { e.bolus.testDur = clampV(Math.round(v), 15, 120); });
      else type('Trigger threshold (HU)', e.bolus.thrHU,
        (v) => { e.bolus.thrHU = clampV(Math.round(v), 40, 600); });
    }
  }
  else if (act === 'sfov') {
    const cur = Math.max(0, SFOV_OPTIONS.findIndex((o) => o.name === (g.sfovName || 'Large Body')));
    station('Scan field of view (SFOV)', SFOV_OPTIONS.map((o, i) => i), cur,
      (i) => SFOV_OPTIONS[i].name + '  ·  ' + (SFOV_OPTIONS[i].mm / 10) + ' cm',
      (i) => { const o = SFOV_OPTIONS[i]; g.sfovName = o.name; g.sfovMM = o.mm; });   // DFOV may now exceed the SFOV → warned, not auto-shrunk
  }
  else if (act === 'dfov') type('Display FOV (cm)', (groupDFOV(g) / 10).toFixed(1), (v) => {
    // A DFOV larger than the SFOV is allowed (it just reconstructs black beyond the measured field,
    // and the table flags it) — cap only at the scout width.
    const dfov = clampV(v * 10, 20, scoutFov()), w = clampV(dfov / scoutFov(), 0.04, 1.6);   // cm → mm
    const cx = (g.box.apL + g.box.apR) / 2, cy = (g.box.latL + g.box.latR) / 2;
    g.box.apL = cx - w / 2; g.box.apR = cx + w / 2; g.box.latL = cy - w / 2; g.box.latR = cy + w / 2;
  });
  else if (act === 'acq') openAcqPopup(gi);   // reference-style image-thickness dialog
  else if (act === 'rot') station('Rotation time (s / rot)', ROT_STATIONS, g.rotSpeed, (x) => x.toFixed(2) + ' s', (v) => { g.rotSpeed = v; });
  else { done(); }
}
function addGroup() {
  const gs = ctx.S.ct.groups;
  for (let i = 1; i < N_GROUPS; i++) if (!gs[i].on) { gs[i].on = true; ctx.S.ct.activeGroup = i; break; }
  renderScanBoxes(); updatePlan();
}
const EYE_OPEN = '<svg viewBox="0 0 24 24" width="16" height="16"><path fill="none" stroke="currentColor" stroke-width="1.7" d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="2.6" fill="currentColor"/></svg>';
const EYE_CLOSED = '<svg viewBox="0 0 24 24" width="16" height="16"><path fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" d="M3 10c2.2 2.9 5.6 4.6 9 4.6S18.8 12.9 21 10"/><path stroke="currentColor" stroke-width="1.7" stroke-linecap="round" d="M6 13.3l-1.6 2M12 15.1v2.4M18 13.3l1.6 2"/></svg>';
const TRASH = '<svg viewBox="0 0 24 24" width="14" height="14"><path fill="#fff" d="M9 3l-1 1H4v2h16V4h-4l-1-1H9zM6 8l1.2 12.2c.1.9.9 1.8 1.9 1.8h5.8c1 0 1.8-.9 1.9-1.8L18 8H6zm4 2h1v9h-1v-9zm3 0h1v9h-1v-9z"/></svg>';
// a console group: the same CTDIvol, over the length its own kind of scan irradiates
function consoleDose(g) {
  const v = g.v, phantom = phantomFor(g.sfovMM), times = (Con.isCine(v) ? Con.cineRotations(v) : Con.passesOf(v)) * (v.rotLen === 'Segment' ? 0.65 : 1) * (v.times || 1);
  // (a scanner that publishes its own CTDIw is held to that, not to the typical figure)
  const ctdi = ctdiVol({ kv: g.kv, ma: g.ma, rotS: g.rotSpeed, pitch: isStep(g) ? 1 : g.pitch, phantom }) * times * (v.ctdiw ? v.ctdiw[phantom] / CTDIW_REF[phantom] : 1), dlp = Con.dlpOf(v, ctdi);
  return { phantom, ctdiVol: ctdi, dlp, effMAs: effectiveMAs(g.ma, g.rotSpeed, isStep(g) ? 1 : g.pitch) * times, effective: effectiveDose(dlp, ctx.S.subject) };
}
/* Dose for one group, from the same geometry the scan itself uses: the planned length and the
   table feed per rotation (the overrun at each end is about one rotation's feed). An axial group
   is one rotation over its collimation. */
function doseOf(g) {
  // the monitoring series: the exposures its last run actually made (0 until it has run)
  const d = g.v && !g.monitor ? consoleDose(g) : g.monitor
    ? monitorDose(g, g.monScans || 0, ctx.S.subject, beamWidthOf(g))
    : isAxial(g)
      ? axialDose(g, { coverageMM: g.beamColl, subject: ctx.S.subject })
      : groupDose(g, { scanLenMM: groupScanLenMM(g), feedMMPerRot: tableSpeedOf(g), subject: ctx.S.subject });
  // size-specific: CTDIvol x the AAPM 204 factor at each sampled slice's Dw, averaged
  const dws = groupDw(g);
  if (dws && dws.length) {
    d.dw = dws.reduce((a, v) => a + v, 0) / dws.length;
    d.ssde = d.ctdiVol * dws.reduce((a, v) => a + ssdeFactor(v, d.phantom), 0) / dws.length;
  }
  return d;
}
/* WATER-EQUIVALENT DIAMETER of the planned range (AAPM Report 220), measured on the phantom the
   scan will image: parallel rays front to back across the slice, each ray's path lengths weighted
   by attenuation relative to water at the beam's mean energy, summed over the ray spacing. That
   IS the water-equivalent area, exactly — the report's pixel sum, done with rays. Five slices
   over the range (one for a single-level series); cached until the plan, the kV or the patient
   moves. World units are centimetres. */
const dwCache = new Map();
function groupDw(g) {
  const S = ctx.S, c = S.ct; if (!S.voxelModel) return null;
  const off = scanStartMM(), len = c.scanLen;
  const z0 = off + g.box.top * len, z1 = off + g.box.bot * len;
  // the range is measured from the landmark, as the scan is, wherever the couch happens to stand
  const at = c.patient.z, z = c.isocentred ? c.isoZ : at;
  const key = [S.subject, c.patient.x, z, c.patientY, z0.toFixed(1), z1.toFixed(1), g.kv].join('|');
  if (dwCache.has(key)) return dwCache.get(key);
  let out = null;
  try {
    c.patient.z = z; const phantom = ctx.buildPhantom(); c.patient.z = at;
    if (phantom.voxel) {
      const effE = Spectrum.make(g.kv).meanE, mu = muAtEnergy(effE), muW = BodyMaterials.muWater(effE);
      const n = Math.abs(z1 - z0) < 1 ? 1 : 5, STEP = 0.5, HALF = 35, TOP = ISO_Y + 40, SPAN = 80;
      out = [];
      for (let k = 0; k < n; k++) {
        const zw = (n === 1 ? (z0 + z1) / 2 : z0 + (z1 - z0) * (k + 0.5) / n) / MM_PER_UNIT;
        let aw = 0;
        for (let x = -HALF; x <= HALF + 1e-9; x += STEP) {
          const L = phantom.trace([x, TOP, zw], [0, -1, 0], SPAN);
          let lw = 0;
          for (let m = 1; m < L.length; m++) if (L[m]) lw += (mu[m] / muW) * L[m];
          aw += lw * STEP;
        }
        out.push(waterEqDiameterCm(aw));
      }
      if (!out.some((v) => v > 1)) out = null;              // the range misses the patient
    }
  } catch (_) { out = null; c.patient.z = at; }
  if (dwCache.size > 64) dwCache.clear();
  dwCache.set(key, out);
  return out;
}
/* DOSE CHECK (core/ctDose.js, NEMA XR 25): each series' CTDIvol against the notification value,
   and the CTDIvol accumulated at any one table position against the alert value. A monitoring
   series counts every exposure it is planned to make at its one level (its last run's count, or
   a typical 15 before it has run). */
const MONITOR_EXPOSURES_PLANNED = 15;
function studyDoseCheck() {
  const c = ctx.S.ct, off = scanStartMM(), len = c.scanLen;
  const series = c.groups.map((g, i) => ({ g, i })).filter((x) => x.g.on).map(({ g, i }) => {
    const d = doseOf(g);
    return { name: 'G' + (i + 1) + (g.monitor ? ' (monitoring)' : ''), ctdiVol: d.ctdiVol, phantom: d.phantom,
      z0: off + g.box.top * len, z1: off + g.box.bot * len,
      exposures: g.monitor ? (g.monScans || MONITOR_EXPOSURES_PLANNED) : 1 };
  });
  return doseCheck(series);
}
function doseCheckLine(dc) {
  if (!dc.notices.length && !dc.alert) return '';
  const bits = dc.notices.map((n) => n.name + ' CTDIvol ' + n.ctdiVol.toFixed(1) + ' mGy &gt; ' + n.limit + ' mGy');
  if (dc.alert) bits.push('<b>ALERT</b>: ' + Math.round(dc.alert.accumulated) + ' mGy would accumulate at one location (&gt; ' + dc.alert.limit + ' mGy)');
  return '<div class="sg-dosecheck' + (dc.alert ? ' alert' : '') + '">Dose Check: ' + bits.join(' · ')
    + ' <span class="sg-dose-note">— the scan will ask you to confirm</span></div>';
}
/* Before the scan goes, a Dose Check finding has to be confirmed, as on every console since
   NEMA XR 25: shown with what was exceeded, ENTER to proceed, ESC to go back and change the plan.
   A confirmation holds until the plan changes. */
let doseCheckAck = '';
function confirmDoseCheck(proceed) {
  const dc = studyDoseCheck();
  if (!dc.notices.length && !dc.alert) { proceed(); return; }
  const key = JSON.stringify([dc.notices.map((n) => [n.name, n.ctdiVol.toFixed(1)]), dc.alert && Math.round(dc.alert.accumulated)]);
  if (key === doseCheckAck) { proceed(); return; }
  const pop = ctx.$('ctPop'), inner = ctx.$('ctPopInner'); if (!pop) { proceed(); return; }
  inner.innerHTML = '<div class="plt">Dose Check ' + (dc.alert ? 'ALERT' : 'notification') + '</div>'
    + '<div class="pl">' + dc.notices.map((n) => n.name + ': CTDIvol <b>' + n.ctdiVol.toFixed(1) + ' mGy</b> exceeds the notification value of ' + n.limit + ' mGy (' + (n.limit === DOSE_CHECK.notify.head ? 'adult head' : 'adult body') + ').').join('<br>')
    + (dc.alert ? (dc.notices.length ? '<br>' : '') + '<b>' + Math.round(dc.alert.accumulated) + ' mGy</b> would accumulate at one location, over the alert value of ' + dc.alert.limit + ' mGy.' : '')
    + '<br><br>Check the technique and the plan. Proceed only if this dose is justified.</div>'
    + '<div class="phint"><b>[ENTER]</b> confirm and scan&nbsp;&nbsp;·&nbsp;&nbsp;<b>[ESC]</b> back to the plan</div>';
  const close = () => { pop.classList.remove('show'); document.removeEventListener('keydown', onKey, true); };
  const onKey = (e) => {
    if (e.key === 'Enter') { e.preventDefault(); close(); doseCheckAck = key; proceed(); }
    else if (e.key === 'Escape') { e.preventDefault(); close(); setHint('Scan not started — Dose Check finding not confirmed.'); }
  };
  pop.classList.add('show');
  document.addEventListener('keydown', onKey, true);
}
/* The study total the dose screen shows: DLP adds across groups (each irradiates its own
   length), CTDIvol does not — it is a per-group intensity, so the total reports the largest.
   The monitoring series counts too, by the exposures it made. */
function studyDoseLine() {
  const gs = ctx.S.ct.groups.filter((g) => g.on);
  if (!gs.some((g) => !g.monitor)) return '';
  const ds = gs.map(doseOf);
  const totDLP = ds.reduce((a, d) => a + d.dlp, 0);
  const maxCTDI = Math.max(...ds.map((d) => d.ctdiVol));
  const e = effectiveDose(totDLP, ctx.S.subject);
  const sized = ds.filter((d) => d.ssde != null);
  const ssdeNote = sized.length
    ? ' · SSDE up to <b>' + Math.max(...sized.map((d) => d.ssde)).toFixed(1) + ' mGy</b> <span class="sg-dose-note">(Dw '
      + sized.map((d) => d.dw.toFixed(0)).filter((v, i, a) => a.indexOf(v) === i).join('/') + ' cm, AAPM 204/220)</span>'
    : '';
  const mon = ds.filter((d) => d.perScanDLP != null);
  const monNote = mon.length
    ? ' <span class="sg-dose-note">(incl. monitoring: ' + mon.map((d) => d.scans
        ? d.scans + ' × ' + d.perScanDLP.toFixed(1) + ' mGy·cm'
        : 'not run yet, ' + d.perScanDLP.toFixed(1) + ' mGy·cm per exposure').join(', ') + ')</span>'
    : '';
  return doseCheckLine(studyDoseCheck())
    + '<div class="sg-dose">Study: CTDIvol up to <b>' + maxCTDI.toFixed(1) + ' mGy</b>' + ssdeNote + ' · total DLP <b>'
    + Math.round(totDLP) + ' mGy·cm</b>' + monNote
    + (e ? ' · effective dose ≈ <b>' + (totDLP * e.k).toFixed(1) + ' mSv</b> <span class="sg-dose-note">('
      + e.region + ', k = ' + e.k + ' mSv/mGy·cm, adult — a population estimate, not this patient’s dose)</span>'
      : ' <span class="sg-dose-note">(phantom — no effective dose)</span>')
    + '</div>';
}
const SG_HEADERS = ['Group', 'Show', 'Scan Type', 'Start Location', 'End Location', 'SFOV', 'DFOV', 'Detector Config',
  'Beam Collimation', 'Pitch', 'Table Speed', 'Rotation Time',
  'Gantry Tilt', 'Tube Voltage', 'Tube Current', 'Exposure Time', 'CTDIvol', 'SSDE', 'DLP', 'Scan Delay'];
// DFOV-centre offset from the SFOV centre (isocentre): anteroposterior + mediolateral (mm).
// DFOV centre offset (mm) relative to the isocentre: +ml = patient-right, +ap = posterior.
// General Electrons reads it off the box position (off-centred by dragging); Cannon reads the un-committed
// reposition offset (the couch move carries the rest to the isocentre).
function dfovOffsetMM(g) {
  const c = ctx.S.ct;
  if (freeBox()) {
    const sf = scoutFov();
    return { ml: ((g.box.apL + g.box.apR) / 2 - 0.5) * sf, ap: ((g.box.latL + g.box.latR) / 2 - 0.5) * sf };
  }
  return { ml: (c.plan.targetX || 0) - (c.plan.committedX || 0), ap: (c.plan.targetY || 0) - (c.plan.committedY || 0) };
}
function dfovCenterStr(g) {
  const c = ctx.S.ct;
  // Readout is the PLANNED scan-centre offset. General Electrons reads the box position; Cannon shows the
  // dialed target (the couch move carries the patient there, so the residual would read 0).
  const o = freeBox() ? dfovOffsetMM(g) : { ml: c.plan.targetX || 0, ap: c.plan.targetY || 0 };
  const f = (v, pos, neg) => (v >= 0 ? pos : neg) + Math.abs(v).toFixed(1);
  // Patient perspective: a posterior scan centre reads P, anterior A. The images are seen from the feet: their right is the patient's L.
  return f(o.ap, 'P', 'A') + ' ' + f(o.ml, 'L', 'R');
}
// True when the DFOV disc is not fully contained by the SFOV (measured) circle → the recon will
// have un-scanned black beyond the SFOV. General Electrons: the off-centre box can poke past the isocentre SFOV.
// Cannon: the couch carries the offset, so only an oversized DFOV (diameter > SFOV) matters.
/* THE PATIENT WIDER THAN THE SFOV. The rays integrate only across the scan field, so anatomy
   outside it is never measured: every projection through the body comes up short, and the whole
   image reads low — on a 40 cm abdomen in the 25 cm Head field, by ~130 HU with the line
   integrals at 0.64-0.86 of their true value. Real consoles leave this to the operator; this one
   says so beside the SFOV. Width is the subject volume's widest transverse extent. */
function patientWiderThanSfov(g) {
  const ext = ctx.S.voxelModel ? ctx.S.voxelModel.extentMM : null;
  return !!ext && Math.max(ext[0], ext[1]) > (g.sfovMM || 500) + 0.5;
}
/* A new patient brings their own size. Groups keep the SFOV they were created with, so after a
   hand (Head, 25 cm) a chest/abdomen/pelvis was scanned in a head field unless a protocol was
   picked — truncated, and ~130 HU low. When the subject changes, any group whose field cannot
   hold the new patient is widened to the default for them; a field that already fits is the
   operator's and is left alone. */
function fitSfovToSubject() {
  const c = ctx.S.ct; if (!c || !c.groups) return;
  const sf = defaultSfov();
  let changed = 0;
  for (const g of c.groups) if ((g.sfovMM || 500) < sf.mm) { g.sfovMM = sf.mm; g.sfovName = sf.name; changed++; }
  if (changed) { renderScanGroups(); updateCTReadouts(); }
}
function dfovOutOfSfov(g) {
  const sfovR = (g.sfovMM || 500) / 2, dfovR = groupDFOV(g) / 2;
  if (freeBox()) { const o = dfovOffsetMM(g); return Math.hypot(o.ml, o.ap) + dfovR > sfovR + 0.5; }
  return dfovR > sfovR + 0.5;
}

// Scout planning table: AP (scan plane 0°) + Lateral (90°) as two scout groups.
// Simpler than the scan-group table (no slice/pitch) — start/end are shared (the
// scout always runs from the isocentre for the scan length); kV/mA edit per plane.
const SCOUT_PLANES = [{ label: 'AP', ang: 0 }, { label: 'Lateral', ang: 90 }];
function renderScoutTable() {
  const cont = ctx.$('ctScoutTable'); if (!cont) return;
  const c = ctx.S.ct;
  // scout start/end are landmark-relative table positions; RED until the table is
  // zeroed (the tech sets table 0 before the scout is meaningful). Click to edit — except in
  // an Axial plan, where the scout is the cone's 16 cm round the landmark and is shown fixed.
  const zc = c.isocentred ? '' : ' unzeroed', pos = axialPlan() ? 'sg-calc' : 'sg-edit';
  const start = fmtTablePos(scanStartMM()) + ' mm', end = fmtTablePos(scanStartMM() + c.scanLen) + ' mm';
  const rows = SCOUT_PLANES.map((p, i) => {
    const t = c.scoutTech[i];
    return '<tr class="sg-row" data-plane="' + i + '">'
      + '<td><span class="sc-plane">' + p.ang + '°<small>' + p.label + '</small></span></td>'
      + '<td><span class="' + pos + zc + '" data-act="start">' + start + '</span></td>'
      + '<td><span class="' + pos + zc + '" data-act="end">' + end + '</span></td>'
      + '<td><span class="sg-edit" data-act="kv">' + t.kv + ' kV</span></td>'
      + '<td><span class="sg-edit" data-act="ma">' + t.ma + ' mA</span></td></tr>';
  }).join('');
  cont.innerHTML = '<table class="sg-table"><thead><tr>'
    + ['Scan plane', 'Start', 'End', 'kV', 'mA'].map((h) => '<th>' + h + '</th>').join('')
    + '</tr></thead><tbody>' + rows + '</tbody></table>';
}
function wireScoutTable() {
  const cont = ctx.$('ctScoutTable'); if (!cont) return;
  cont.addEventListener('click', (e) => {
    const span = e.target.closest('.sg-edit'); if (!span) return;
    const row = span.closest('.sg-row'); const i = +row.dataset.plane, act = span.dataset.act;
    const c = ctx.S.ct, t = c.scoutTech[i];
    // minimum scout length is the same physical floor as the scan box (10 mm) — a 50 mm
    // floor silently pushed short ranges out (start S20 + end I20 became end I30)
    if (act === 'start') openTypedPopup('Scout start (mm · S superior / I inferior)', fmtTablePos(scanStartMM()), (v) => {
      const nv = parseTablePos(v, scanStartMM()), end = c.scanStart + c.scanLen;
      c.scanStart = Math.min(nv, end - BOX_MIN_MM); c.scanLen = Math.round(end - c.scanStart); c.protocol = 'whole';
      renderScanBoxes(); updateScanMarkers(); if (c.phase === 'planning') updatePlan(); updateCTReadouts();
    });
    else if (act === 'end') openTypedPopup('Scout end (mm · S superior / I inferior)', fmtTablePos(scanStartMM() + c.scanLen), (v) => {
      const nv = parseTablePos(v, scanStartMM() + c.scanLen);
      c.scanLen = Math.max(BOX_MIN_MM, Math.round(nv - c.scanStart)); c.protocol = 'whole';
      renderScanBoxes(); updateScanMarkers(); if (c.phase === 'planning') updatePlan(); updateCTReadouts();
    });
    else if (act === 'kv') openTypedPopup('Scout kV — ' + SCOUT_PLANES[i].label, t.kv, (v) => { t.kv = Math.max(70, Math.min(140, Math.round(v))); updateCTReadouts(); });
    else if (act === 'ma') openTypedPopup('Scout mA — ' + SCOUT_PLANES[i].label, t.ma, (v) => { t.ma = Math.max(5, Math.min(500, Math.round(v))); updateCTReadouts(); });
  });
}

function renderScanGroups() {
  const cont = ctx.$('ctScanGroups'); if (!cont) return;
  const c = ctx.S.ct;
  syncAxialGroups();
  const cell = (cls, act, txt) => '<td><span class="' + cls + '"' + (act ? ' data-act="' + act + '"' : '') + '>' + txt + '</span></td>';
  // what an axial rotation does not have, shown the way the unmodelled gantry tilt is
  const na = (why) => '<td><span class="sg-calc" title="' + why + '">— <small>n/a</small></span></td>';
  let rows = '';
  for (let gi = 0; gi < N_GROUPS; gi++) {
    const g = grp(gi); if (!g.on) continue;
    // An axial group's rows and collimation follow from its range (syncAxialGroup), so they read
    // as calculated; it has no pitch and no table speed. A monitoring series is axial by nature
    // (one location, the couch still) and an Axial plan's groups are all axial: neither offers
    // the choice.
    const ax = isAxial(g), still = ax || !!g.monitor, fixedType = axialPlan() || !!g.monitor;
    const num = gi > 0
      ? '<span class="sg-num del" title="Delete scan group"><span class="lbl">' + (gi + 1) + '</span><span class="trash">' + TRASH + '</span></span>'
      : '<span class="sg-num">' + (gi + 1) + '</span>';
    rows += '<tr class="sg-row ' + colourOf(gi) + (gi === c.activeGroup ? ' active' : '')
      + (g.monitor ? (nextIsTest(gi) ? ' sg-monitor sg-testmon' : ' sg-monitor') : '')
      + '" data-group="' + gi + '">'
      + '<td>' + num + '</td>'
      + '<td><span class="sg-eye' + (g.vis ? '' : ' off') + '" title="Toggle scan lines on the scout">' + (g.vis ? EYE_OPEN : EYE_CLOSED) + '</span></td>'
      + (fixedType ? cell('sg-calc', '', 'Axial') : cell('sg-station', 'type', ax ? 'Axial' : 'Helical'))
      + cell('sg-edit', 'start', fmtTablePos(scanStartMM() + g.box.top * c.scanLen))
      + cell('sg-edit', 'end', fmtTablePos(scanStartMM() + g.box.bot * c.scanLen))
      + '<td><span class="sg-station' + (dfovOutOfSfov(g) || patientWiderThanSfov(g) ? ' sfov-warn' : '') + '" data-act="sfov">'
        + (g.sfovName || sfovName(g.sfovMM))
        + (dfovOutOfSfov(g) ? ' <span class="sfov-ico" title="DFOV extends beyond the SFOV — anatomy outside the measured field is not scanned">⚠</span>' : '')
        + (patientWiderThanSfov(g) ? ' <span class="sfov-ico" title="The patient is wider than the SFOV — every projection is truncated and the whole image reads low (HU)">⚠</span>' : '')
        + '</span></td>'
      + '<td><span class="sg-edit" data-act="dfov">' + (groupDFOV(g) / 10).toFixed(1) + ' cm</span><span class="sg-sub">' + dfovCenterStr(g) + '</span></td>'
      + cell(ax ? 'sg-calc' : 'sg-station', ax ? '' : 'acq', detConfig(g))
      + cell(ax ? 'sg-calc' : 'sg-station', ax ? '' : 'acq', fmtNum(g.beamColl) + ' mm')
      + (still ? na('One rotation with the couch still: no table feed, so no pitch') : cell('sg-station', 'acq', fmtNum(g.pitch) + ':1'))
      + (still ? na('The couch stands still while the gantry turns') : cell('sg-station', 'acq', fmtNum(tableSpeedOf(g)) + ' mm/rot'))
      + cell('sg-station', 'rot', g.rotSpeed.toFixed(2) + ' s')
      // Gantry tilt is not modelled (the gantry stays upright and every slice is axial), so it is
      // shown fixed rather than offered as an edit that would change nothing in the images.
      + '<td><span class="sg-calc" title="Gantry tilt is not modelled in this simulator — slices are always axial">0° <small>n/a</small></span></td>'
      + cell('sg-edit', 'kv', g.kv + ' kV')
      + cell('sg-edit', 'ma', g.ma + ' mA')
      + cell('sg-calc', '', groupExpTime(g).toFixed(1) + ' s')
      + (() => { const d = doseOf(g);
          const over = d.ctdiVol > (DOSE_CHECK.notify[d.phantom] ?? DOSE_CHECK.notify.body);
          return '<td><span class="sg-calc' + (over ? ' sg-dc-over' : '') + '" title="' + (d.phantom === 'head' ? '16 cm head' : '32 cm body')
            + ' CTDI phantom · effective ' + Math.round(d.effMAs) + ' mAs' + (over ? ' · over the Dose Check notification value' : '') + '">' + d.ctdiVol.toFixed(1) + ' mGy</span></td>'
            + '<td><span class="sg-calc" title="' + (d.ssde != null ? 'Size-specific dose estimate: water-equivalent diameter ' + d.dw.toFixed(1) + ' cm, factor ' + (d.ssde / d.ctdiVol).toFixed(2) : 'No patient in this range') + '">'
            + (d.ssde != null ? d.ssde.toFixed(1) + ' mGy' : '—') + '</span></td>'
            + (d.perScanDLP != null
              ? '<td><span class="sg-calc" title="' + d.perScanDLP.toFixed(1) + ' mGy·cm per exposure · '
                + (d.scans ? d.scans + ' exposures in the last run' : 'not run yet') + '">'
                + (d.scans ? Math.round(d.dlp) + ' mGy·cm' : d.perScanDLP.toFixed(1) + ' /exp') + '</span></td>'
              : '<td><span class="sg-calc">' + Math.round(d.dlp) + ' mGy·cm</span></td>'); })()
      + cell('sg-edit' + (g.delayMode === 'bolus' || g.delayMode === 'test' ? ' sg-bolus' : '')
               + (g.monitor ? ' sg-mon' : ''), 'delay',
             g.monitor ? (nextIsTest(gi) ? 'Test bolus · 0 s' : 'Tracking · 0 s')
               : g.delayMode === 'test'
                 ? (g.measured != null ? 'Test &rarr; ' + g.measured + ' s' : 'Test bolus · — s')
                 : g.delayMode === 'bolus'
                   ? 'Bolus &gt; ' + g.bolus.thrHU + ' HU' + (g.bolus.auto ? '' : ' · manual')
                   : g.delay + ' s')
      + '</tr>';
  }
  const anyOff = c.groups.some((g) => !g.on);
  cont.innerHTML = '<table class="sg-table"><thead><tr>' + SG_HEADERS.map((h) => '<th>' + h + '</th>').join('') + '</tr></thead><tbody>'
    + rows + '</tbody></table>' + studyDoseLine()
    + (anyOff ? '<button class="sg-add">+ Add scan group</button>' : '');
  // table height changed (rows added/removed) → re-fit the scouts so nothing overlaps
  if (ctx.$('ctScouts')?.classList.contains('show')) layoutScouts();
}

// ---- recon planning table (per scan group; up to N_RECONS reconstructions) ----
const N_RECONS = 10;
const RP_PLANES = [{ v: 'transverse', l: 'Transverse' }, { v: 'sagittal', l: 'Sagittal' }, { v: 'coronal', l: 'Coronal' }];
const RP_PLANE_PANE = { transverse: 'axial', sagittal: 'sagittal', coronal: 'coronal' };  // recon plane → MPR pane
const RP_ALGOS = [{ v: 'standard', l: 'Average' }, { v: 'mip', l: 'MiP' }, { v: 'minip', l: 'MiniP' }, { v: 'edge', l: 'Edge Enh' }, { v: 'blur', l: 'Blur' }];
const RP_HEADERS = ['Recon', 'Plane', 'Thickness', 'Interval', '# of Slices', 'WW', 'WL', 'Algorithm', 'MAR', 'Sub Start', 'Sub End'];
const rpPlaneLabel = (p) => (RP_PLANES.find((x) => x.v === p) || { l: p }).l;
const rpAlgoLabel = (a) => (RP_ALGOS.find((x) => x.v === a) || { l: a }).l;
function defaultRecon() { return { plane: 'transverse', thk: 5, interval: 5, ww: 400, wl: 40, algo: 'standard', mar: false, subTop: 0, subBot: 1 }; }
function groupRecons(g) { if (!g.recons || !g.recons.length) g.recons = [defaultRecon()]; return g.recons; }

function renderReconPlan() {
  const cont = ctx.$('ctReconPlan'); if (!cont) return;
  const c = ctx.S.ct, gi = c.activeGroup || 0, g = grp(gi);
  // Tag the recon table with the active scan group's colour class (gc0/gc1/…) so its number
  // badges, row accents and title take that group's colour — a visual cue for which group's
  // reconstructions are shown.
  cont.className = 'scangroups reconplan gc' + gi;
  if (!g || !g.on) { cont.innerHTML = ''; return; }
  const recons = groupRecons(g), len = c.scanLen, off = scanStartMM();
  const gTop = off + g.box.top * len, gBot = off + g.box.bot * len, span = gBot - gTop;
  const cell = (cls, act, txt) => '<td><span class="' + cls + '" data-act="' + act + '">' + txt + '</span></td>';
  const ari = (c.activeRecon == null ? -1 : c.activeRecon);   // -1 = none selected
  let rows = '';
  recons.forEach((r, ri) => {
    const num = ri > 0
      ? '<span class="sg-num del" title="Delete recon"><span class="lbl">' + (ri + 1) + '</span><span class="trash">' + TRASH + '</span></span>'
      : '<span class="sg-num">' + (ri + 1) + '</span>';
    rows += '<tr class="sg-row rp-row' + (ri === ari ? ' active' : '') + '" data-recon="' + ri + '">'
      + '<td>' + num + '</td>'
      + cell('sg-station', 'rp-plane', rpPlaneLabel(r.plane))
      + cell('sg-edit', 'rp-thk', fmtNum(r.thk) + ' mm')
      + cell('sg-edit', 'rp-interval', fmtNum(r.interval) + ' mm')
      + cell('sg-calc', '', reconSliceCount(g, r))
      + cell('sg-edit', 'rp-ww', Math.round(r.ww))
      + cell('sg-edit', 'rp-wl', Math.round(r.wl))
      + cell('sg-station', 'rp-algo', rpAlgoLabel(r.algo))
      + cell('sg-station' + (r.mar ? ' rp-on' : ''), 'rp-mar', r.mar ? 'ON' : 'OFF')
      + cell('sg-edit', 'rp-substart', fmtTablePos(gTop + r.subTop * span))
      + cell('sg-edit', 'rp-subend', fmtTablePos(gTop + r.subBot * span))
      + '</tr>';
  });
  const canAdd = recons.length < N_RECONS;
  cont.innerHTML = '<div class="rp-title">Recon planning — scan group ' + (gi + 1) + '  ·  ' + recons.length + '/' + N_RECONS + '</div>'
    + '<table class="sg-table"><thead><tr>' + RP_HEADERS.map((h) => '<th>' + h + '</th>').join('') + '</tr></thead><tbody>'
    + rows + '</tbody></table>' + (canAdd ? '<button class="sg-add rp-add">+ Add recon</button>' : '');
  renderReconBoxes();
  // recon-table height changed → re-fit the scouts so nothing overlaps
  if (ctx.$('ctScouts')?.classList.contains('show')) layoutScouts();
}
function wireReconPlan() {
  const cont = ctx.$('ctReconPlan'); if (!cont) return;
  cont.addEventListener('click', (e) => {
    const c = ctx.S.ct, g = grp(c.activeGroup || 0); if (!g || !g.on) return;
    const recons = groupRecons(g), refresh = () => { renderReconPlan(); renderScanBoxes(); };
    if (e.target.closest('.rp-add')) { if (recons.length < N_RECONS) { recons.push(defaultRecon()); c.activeRecon = recons.length - 1; refresh(); } return; }
    const del = e.target.closest('.sg-num.del');
    if (del) { const ri = +del.closest('tr').dataset.recon; if (ri > 0) { recons.splice(ri, 1); c.activeRecon = -1; refresh(); } return; }
    const ed = e.target.closest('[data-act]'), row = e.target.closest('tr[data-recon]');
    if (row) c.activeRecon = +row.dataset.recon;   // selecting a recon hides the scan lines
    if (ed) editRecon(+ed.closest('tr').dataset.recon, ed.dataset.act); else refresh();
  });
}
function editRecon(ri, act) {
  const c = ctx.S.ct, g = grp(c.activeGroup || 0), r = groupRecons(g)[ri]; if (!r) return;
  c.activeRecon = ri;
  const len = c.scanLen, off = scanStartMM(), gTop = off + g.box.top * len, span = (off + g.box.bot * len) - gTop;
  const done = () => { renderReconPlan(); renderScanBoxes(); };
  const type = (label, cur, apply) => openTypedPopup(label, cur, (v) => { apply(sanitizeNum(v, cur)); done(); });
  const typePos = (label, cur, apply) => openTypedPopup(label, fmtTablePos(cur), (v) => { apply(parseTablePos(v, cur)); done(); });
  const station = (label, list, cur, fmt, apply) => openStationPopup(label, list, cur, fmt, (v) => { apply(v); done(); });
  if (act === 'rp-plane') station('Recon plane', RP_PLANES.map((p, i) => i), RP_PLANES.findIndex((p) => p.v === r.plane), (i) => RP_PLANES[i].l, (i) => { r.plane = RP_PLANES[i].v; });
  else if (act === 'rp-algo') station('Processing algorithm', RP_ALGOS.map((a, i) => i), Math.max(0, RP_ALGOS.findIndex((a) => a.v === r.algo)), (i) => RP_ALGOS[i].l, (i) => { r.algo = RP_ALGOS[i].v; });
  else if (act === 'rp-mar') { r.mar = !r.mar; done(); }
  else if (act === 'rp-thk') type('Slice thickness (mm)', fmtNum(r.thk), (v) => { r.thk = clampV(v, 0.5, 50); });
  else if (act === 'rp-interval') type('Slice interval (mm)', fmtNum(r.interval), (v) => { r.interval = clampV(v, 0.1, 50); });
  else if (act === 'rp-ww') type('Window width (WW)', Math.round(r.ww), (v) => { r.ww = clampV(Math.round(v), 1, 4000); });
  else if (act === 'rp-wl') type('Window level (WL)', Math.round(r.wl), (v) => { r.wl = clampV(Math.round(v), -1000, 3000); });
  else if (act === 'rp-substart') typePos('Recon sub-area start (mm · S/I)', Math.round(gTop + r.subTop * span), (v) => { r.subTop = clampV((v - gTop) / span, 0, r.subBot - 0.02); });
  else if (act === 'rp-subend') typePos('Recon sub-area end (mm · S/I)', Math.round(gTop + r.subBot * span), (v) => { r.subBot = clampV((v - gTop) / span, r.subTop + 0.02, 1); });
  else done();
}

// Modal field-edit popup: blurs the screen; must be confirmed (Enter) or cancelled
// (Esc) — clicking outside does nothing.
function openTypedPopup(label, val, onOk) {
  const pop = ctx.$('ctPop'), inner = ctx.$('ctPopInner'); if (!pop) return;
  inner.innerHTML = '<div class="plt">' + label + '</div><div class="pl">Enter a value:</div>'
    + '<input type="text" autocomplete="off" spellcheck="false">'
    + '<div class="phint"><b>[ENTER]</b> to confirm&nbsp;&nbsp;·&nbsp;&nbsp;<b>[ESC]</b> to cancel</div>';
  const inp = inner.querySelector('input');
  inp.placeholder = String(val);
  const close = () => { pop.classList.remove('show'); document.removeEventListener('keydown', onKey, true); };
  const onKey = (e) => {
    if (e.key === 'Enter') { onOk(inp.value === '' ? val : inp.value); close(); }
    else if (e.key === 'Escape') { e.preventDefault(); close(); }
  };
  pop.classList.add('show');
  document.addEventListener('keydown', onKey, true);
  setTimeout(() => inp.focus(), 0);
}
// Modal station picker: pick a preset (or Esc to cancel). Outside click does nothing.
function openStationPopup(label, list, cur, fmt, onSel) {
  const pop = ctx.$('ctPop'), inner = ctx.$('ctPopInner'); if (!pop) return;
  inner.innerHTML = '<div class="plt">' + label + '</div><div class="pl">Select a station:</div>'
    + '<div class="ctpop-stations">' + list.map((s) => '<button data-v="' + s + '"' + (s === cur ? ' class="on"' : '') + '>' + fmt(s) + '</button>').join('') + '</div>'
    + '<div class="phint"><b>[ESC]</b> to cancel</div>';
  const close = () => { pop.classList.remove('show'); document.removeEventListener('keydown', onKey, true); };
  const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); close(); } };
  pop.classList.add('show');
  inner.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => { onSel(parseFloat(b.dataset.v)); close(); }));
  document.addEventListener('keydown', onKey, true);
}
// Protocol picker: choose a CT protocol (sets scout range + isocentre landmark).
function openProtocolPopup() {
  const pop = ctx.$('ctPop'), inner = ctx.$('ctPopInner'); if (!pop) return;
  const cur = ctProtocol().id;
  inner.innerHTML = '<div class="plt">CT protocol</div><div class="pl">Select a protocol:</div>'
    + '<div class="ctpop-stations proto">' + CT_PROTOCOLS.map((p) =>
        '<button data-v="' + p.id + '"' + (p.id === cur ? ' class="on"' : '') + '>'
        + p.name + (p.land ? '<span class="protoland">' + p.land + '</span>' : '') + '</button>').join('')
    + '</div><div class="phint"><b>[ESC]</b> to cancel</div>';
  const close = () => { pop.classList.remove('show'); document.removeEventListener('keydown', onKey, true); };
  const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); close(); } };
  pop.classList.add('show');
  inner.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => { applyProtocol(b.dataset.v); close(); }));
  document.addEventListener('keydown', onKey, true);
}
// Apply a protocol: set the scout range (landmark-relative start + length) and the
// isocentre landmark, then reset the scan box and refresh. `len:0` = whole model.
function applyProtocol(id) {
  const c = ctx.S.ct, p = ctProtocol(id);
  // a protocol written for one model loads it first (the ankle and foot: the Foot)
  if (p.subject && ctx.S.subject !== p.subject && ctx.setSubject) {
    const sel = ctx.$('subjectSel'); if (sel) sel.value = p.subject;
    ctx.setSubject(p.subject).then(() => { if (ctx.S.subject === p.subject) applyProtocol(id); });
    return;
  }
  c.protocol = p.id;
  if (p.id !== 'whole') { c.scanStart = p.start; c.scanLen = p.len; }
  else { const L = ctx.S.voxelModel ? Math.round(ctx.S.voxelModel.extentMM[2]) : 300; c.scanStart = -Math.round(L / 2); c.scanLen = L; }
  keepAxialScout();                   // an Axial plan keeps its landmark, but its scout stays the cone
  resetScanBox();
  renderScanBoxes(); updateScanMarkers();
  if (c.phase === 'planning') updatePlan();
  updateCTReadouts(); updateConsoleFlash();
}
// Reflect the current protocol name + isocentre-landmark shorthand under the picker.
function renderProtocol() {
  const p = ctProtocol();
  const btn = ctx.$('ctProtocolBtn'), name = ctx.$('ctProtocolName'), land = ctx.$('ctProtocolLand');
  if (btn) btn.innerHTML = p.name + ' <span class="cv">&#9662;</span>';
  // caption reads "Anatomic Zero: <landmark shorthand>" (the table-0 landmark)
  if (name) name.textContent = 'Anatomic Zero:';
  if (land) { land.textContent = p.land || '—'; land.title = p.land ? LANDMARKS[p.land] : 'No preset landmark — zero anywhere'; land.style.display = ''; }
}
// Reference-style acquisition ("Select the desired Image Thickness") dialog. Edits a
// working copy of the group's acquisition geometry and applies it on OK. Relationships:
//   beam collimation = detector rows × detector element   (element = min recon thickness)
//   table speed (mm/rot) = pitch × beam collimation  ⇒  pitch = table speed / collimation
// Selecting a Speed keeps the current pitch and changes the collimation when that speed
// maps to another valid collimation (shown darker blue); otherwise it keeps the
// collimation and changes the pitch (lighter). Helical (reconstructed) thickness is
// Help popup: explains beam collimation vs detector element vs slice thickness vs interval,
// with a labelled z-axis diagram, so the terms in the scan/recon plan are unambiguous.
function openScanHelp() {
  const pop = ctx.$('ctPop'), inner = ctx.$('ctPopInner'); if (!pop) return;
  const close = () => { pop.classList.remove('show'); document.removeEventListener('keydown', onKey, true); };
  const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); close(); } };
  // ---- z-axis diagram ----
  const rows = 16, bx = 70, bw = 300, cw = bw / rows, by = 58, bh = 30;
  let cells = '';
  for (let i = 0; i < rows; i++) {
    cells += '<rect x="' + (bx + i * cw) + '" y="' + by + '" width="' + cw + '" height="' + bh +
      '" fill="' + (i === 8 ? '#2aa7c2' : '#1d3a45') + '" stroke="#0c1418" stroke-width="0.6"/>';
  }
  // reconstructed slices: boxes of "thickness", spaced by "interval"
  const sy = 176, sh = 34, thkW = 46, gap = 12, sx = 70;
  let slabs = '';
  for (let i = 0; i < 4; i++) {
    const x = sx + i * (thkW + gap);
    slabs += '<rect x="' + x + '" y="' + sy + '" width="' + thkW + '" height="' + sh +
      '" rx="2" fill="#26506e" stroke="#4a90c0" stroke-width="1.2"/>';
  }
  const svg =
    '<svg class="help-svg" viewBox="0 0 420 264" xmlns="http://www.w3.org/2000/svg">' +
    '<style>.hl{fill:#cfe8f2;font:11px system-ui}.hs{fill:#8fa3b0;font:9.5px system-ui}.hn{fill:#ffcf7a;font:9.5px system-ui}</style>' +
    // Section 1 — beam collimation
    '<text x="20" y="40" class="hl">① Beam collimation — the X-ray beam width along z, per rotation</text>' +
    cells +
    '<rect x="' + (bx + 8 * cw) + '" y="' + by + '" width="' + cw + '" height="' + bh + '" fill="none" stroke="#ffcf7a" stroke-width="1.6"/>' +
    '<line x1="' + bx + '" y1="' + (by + bh + 7) + '" x2="' + (bx + bw) + '" y2="' + (by + bh + 7) + '" stroke="#8fa3b0" stroke-width="1"/>' +
    '<text x="' + (bx + bw / 2) + '" y="' + (by + bh + 20) + '" class="hs" text-anchor="middle">16 detector rows × 0.625 mm element = 10 mm collimation</text>' +
    '<text x="' + (bx + 8 * cw + cw / 2) + '" y="' + (by - 6) + '" class="hn" text-anchor="middle">1 element = thinnest slice</text>' +
    // Section 2 — reconstructed slices
    '<text x="20" y="158" class="hl">② Reconstructed slices — the images you scroll through</text>' +
    slabs +
    '<line x1="' + sx + '" y1="' + (sy + sh + 8) + '" x2="' + (sx + thkW) + '" y2="' + (sy + sh + 8) + '" stroke="#4a90c0" stroke-width="1.2"/>' +
    '<text x="' + (sx + thkW / 2) + '" y="' + (sy + sh + 20) + '" class="hs" text-anchor="middle">thickness</text>' +
    '<line x1="' + (sx + thkW / 2) + '" y1="' + (sy - 8) + '" x2="' + (sx + thkW + gap + thkW / 2) + '" y2="' + (sy - 8) + '" stroke="#ffcf7a" stroke-width="1.2" marker-start="url(#a)" marker-end="url(#a)"/>' +
    '<text x="' + (sx + thkW + gap / 2) + '" y="' + (sy - 12) + '" class="hn" text-anchor="middle">interval</text>' +
    '<defs><marker id="a" markerWidth="6" markerHeight="6" refX="3" refY="3" orient="auto"><path d="M0 3 L6 1 L6 5 Z" fill="#ffcf7a"/></marker></defs>' +
    // z axis
    '<line x1="20" y1="252" x2="400" y2="252" stroke="#5a6a75" stroke-width="1"/><path d="M400 252 l-7 -3 l0 6 Z" fill="#5a6a75"/>' +
    '<text x="20" y="246" class="hs">patient long axis (z):  Superior → Inferior</text>' +
    '</svg>';
  const def = (t, d) => '<div class="help-def"><b>' + t + '</b>' + d + '</div>';
  inner.innerHTML = '<div class="help-pop"><div class="help-title">CT scan parameters</div>' + svg +
    '<div class="help-defs">' +
    def('Beam collimation', ' — the total z-width of the X-ray beam per rotation = <i>detector rows × element</i> (e.g. 16 × 0.625 = 10 mm). Wider covers faster but widens the cone (more cross-slice artifact).') +
    def('Detector element / acquisition thickness', ' — collimation ÷ rows. This is the <i>thinnest</i> slice you can reconstruct.') +
    def('Slice thickness ( = helical thickness)', ' — the z-thickness of each reconstructed image; can be anything from the detector element upward. Thicker = less noise but more partial-volume averaging (blur in z); thinner = more detail, more noise. "Helical thickness" is just the reconstructed slice thickness for a helical scan.') +
    def('Slice interval', ' — the z-distance between reconstructed slice centres. Interval = thickness → contiguous; interval &lt; thickness → overlapping; interval &gt; thickness → gaps between slices.') +
    def('Pitch', ' — table travel per rotation ÷ collimation. Pitch &gt; 1 stretches the helix (faster, less dose); &lt; 1 overlaps it (more dose, less helical artifact).') +
    '</div><div class="acq-actions"><button class="acq-ok">Got it</button></div></div>';
  inner.querySelector('.acq-ok').addEventListener('click', close);
  document.addEventListener('keydown', onKey, true);
  pop.classList.add('show');
}

// Acquisition popup: rows / pitch / rotation time. The detector element (DEL) is a fixed
// physical property, so beam collimation = rows × DEL is DERIVED (never chosen directly), and
// slice thickness / interval are reconstruction settings (the recon table), not acquisition.
function openAcqPopup(gi) {
  const pop = ctx.$('ctPop'), inner = ctx.$('ctPopInner'); if (!pop) return;
  const g = grp(gi);
  // Single-slice CT (SSCT) acquires ONE detector row per rotation — multi-row is meaningless,
  // so the row selector is locked to 1. MSCT exposes the full multi-row detector.
  const msct = !!(ctx.S.ct.features && ctx.S.ct.features.coneBeam);
  const rowOpts = msct ? DET_ROW_OPTS : [1];
  const w = { detRows: msct ? g.detRows : 1, pitch: g.pitch, rotSpeed: g.rotSpeed };
  const close = () => { pop.classList.remove('show'); document.removeEventListener('keydown', onKey, true); };
  const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); close(); } };
  function render() {
    const coll = w.detRows * DEL_MM;                          // beam collimation = rows × DEL (fixed 0.625 mm)
    const feedRot = w.pitch * coll;                          // table travel per rotation (mm/rot)
    const feedSec = feedRot / Math.max(w.rotSpeed, 1e-3);    // table feed speed (mm/s)
    // one clean selection highlight per section; nothing to grey out (all combos are valid)
    const btns = (list, val, fmt, k) => list.map(v =>
      '<button data-k="' + k + '" data-v="' + v + '" class="' + (Math.abs(v - val) < 1e-6 ? 'on' : '') + '">' + fmt(v) + '</button>').join('');
    inner.innerHTML =
      '<div class="acq-pop"><div class="acq-title">Detector configuration &amp; acquisition</div><div class="acq-grid"><div class="acq-left">'
      + '<div class="acq-sec"><div class="acq-lab">Detector Rows <small>× ' + fmtNum(DEL_MM) + ' mm DEL' + (msct ? '' : ' · SSCT: single row') + '</small></div><div class="acq-btns">' + btns(rowOpts, w.detRows, x => x, 'rows') + '</div></div>'
      + '<div class="acq-sec"><div class="acq-lab">Pitch</div><div class="acq-btns">' + btns(PITCH_ACQ, w.pitch, x => fmtNum(x) + ':1', 'pitch') + '</div></div>'
      + '<div class="acq-sec"><div class="acq-lab">Rotation Time (s)</div><div class="acq-btns">' + btns(ROT_STATIONS, w.rotSpeed, x => x.toFixed(2), 'rot') + '</div></div>'
      + '</div><div class="acq-right">'
      + '<div class="acq-info"><div class="acq-ilab">Detector configuration:</div><div class="acq-ival">' + w.detRows + ' × ' + fmtNum(DEL_MM) + ' mm</div></div>'
      + '<div class="acq-info"><div class="acq-ilab">Beam collimation:</div><div class="acq-ival">' + fmtNum(coll) + ' mm</div></div>'
      + '<div class="acq-info"><div class="acq-ilab">Table travel:</div><div class="acq-ival">' + fmtNum(feedRot) + ' mm/rot</div></div>'
      + '<div class="acq-info"><div class="acq-ilab">Table feed speed:</div><div class="acq-ival">' + fmtNum(feedSec) + ' mm/s</div></div>'
      + '</div></div><div class="acq-actions"><button class="acq-ok">OK</button><button class="acq-cancel">Cancel</button></div></div>';
    inner.querySelectorAll('.acq-btns button').forEach(b => b.addEventListener('click', () => {
      const k = b.dataset.k, v = parseFloat(b.dataset.v);
      if (k === 'rows') w.detRows = v;
      else if (k === 'pitch') w.pitch = v;
      else if (k === 'rot') w.rotSpeed = v;
      render();
    }));
    inner.querySelector('.acq-ok').addEventListener('click', () => {
      g.detRows = w.detRows; g.beamColl = w.detRows * DEL_MM; g.pitch = w.pitch; g.rotSpeed = w.rotSpeed;
      close(); renderScanBoxes(); updatePlan();
    });
    inner.querySelector('.acq-cancel').addEventListener('click', close);
  }
  pop.classList.add('show');
  document.addEventListener('keydown', onKey, true);
  render();
}

// Reconcile the scan groups with the current acquisition mode. SSCT (cone beam off) acquires
// a single detector row per rotation — multi-row is meaningless — so force every group to
// detRows = 1 / beamColl = one DEL. MSCT leaves the groups' chosen row counts untouched.
// Called by app.js whenever the SSCT/MSCT toggle (or the Quick/Realistic mode) changes.
// An axial group is wide-cone by definition — its rows are its collimation, set by its range —
// so the toggle leaves it alone (the cone-ray physics in the reconstruction still follow it).
export function ctApplyAcqMode() {
  if (!ctx || !ctx.S.ct.groups) return;
  const msct = !!(ctx.S.ct.features && ctx.S.ct.features.coneBeam);
  for (const g of ctx.S.ct.groups) if (!isAxial(g) && !g.v) fitRowsToAcqMode(g, msct);
  renderScanBoxes(); renderScanGroups(); updatePlan();
}
function fitRowsToAcqMode(g, msct) {
  if (!msct) { g.detRows = 1; g.beamColl = DEL_MM; }                        // SSCT → single row
  else if (g.detRows < DET_ROW_OPTS[0]) { g.detRows = 16; g.beamColl = g.detRows * DEL_MM; }  // MSCT → restore a multi-row default
}

const isElectrons = () => (ctx && ctx.S.ct.vendor) === 'electrons';
// Apply the vendor workflow to the UI: General Electrons hides the reposition chevrons and the TABLE
// (mediolateral/AP couch-move) button — the operator off-centres the DFOV by dragging the box
// instead. Cannon/Toshibuzz shows them (locked box + physical couch reposition). Switching vendors
// clears any pending reposition so the two paradigms never mix.
export function ctApplyVendor() {
  if (!ctx) return;
  const elec = isElectrons(), free = freeBox();
  ['reposAP', 'reposLAT'].forEach(id => { const el = ctx.$(id); if (el) el.style.display = free ? 'none' : ''; });
  const tbl = ctx.$('ctTable'); if (tbl) tbl.style.display = free ? 'none' : '';
  // Console layout. Cannon: TABLE (couch reposition) on the top button row, Move-to-Scan on the
  // row below. General Electrons: no couch reposition, so Move-to-Scan (pill-shaped) takes the TABLE slot on the
  // top row and the second row is dropped.
  ctx.$('ctPosRow')?.classList.toggle('electrons', elec);       // its couch does not slide sideways
  const con = ctx.$('ctConsole');
  if (con) {
    con.classList.toggle('electrons', elec);
    const row1 = con.querySelector('.ctbtns'), moveRow = con.querySelector('.ctmove-row');
    const moveLab = con.querySelector('.ctmove-lab'), moveBtn = ctx.$('ctMoveScan');
    const lab3 = con.querySelectorAll('.ctbtns-lab > span')[2];
    if (elec) {
      if (moveBtn && row1 && moveBtn.parentElement !== row1) row1.appendChild(moveBtn);   // move into the TABLE slot
      moveBtn && moveBtn.classList.add('pill');
      if (moveRow) moveRow.style.display = 'none';
      if (moveLab) moveLab.style.display = 'none';
      if (lab3) lab3.textContent = 'Move to Scan';
    } else {
      if (moveBtn && moveRow && moveBtn.parentElement !== moveRow) moveRow.appendChild(moveBtn);
      moveBtn && moveBtn.classList.remove('pill');
      if (moveRow) moveRow.style.display = '';
      if (moveLab) moveLab.style.display = '';
      if (lab3) lab3.textContent = 'Table';
    }
  }
  const c = ctx.S.ct;
  // General Electrons never moves the couch cross-axis: drop any pending/committed reposition offset so it can't
  // leak into the recon centring (which, in General Electrons, comes purely from the box position).
  if (free) { c.plan.targetX = c.plan.targetY = c.plan.committedX = c.plan.committedY = 0; c.patient.x = 0; c.tableY = 0; }
  else { for (const g of c.groups) { g.box.apL = 0.5 - (g.box.apR - g.box.apL) / 2; g.box.apR = 1 - g.box.apL;   // re-centre the box for the locked-box workflow
                                     const hw = (g.box.latR - g.box.latL) / 2; g.box.latL = 0.5 - hw; g.box.latR = 0.5 + hw; } }
  // the new vendor's physical travel may be tighter — pull the couch back inside it
  c.patient.z = clampPatientZ(c.patient.z); c.tablePos = (c.isoZ - c.patient.z) * MM_PER_UNIT;
  updateCTReadouts();
  if (ctx.syncScene) { /* keep scene consistent if patient moved */ }
  renderScanBoxes(); updatePlan();
  rebuildCTModel();                               // re-skin the 3D machine (General Electrons Optimo ↔ Cannon/Toshibuzz Aqualion)
  ctSyncScene();                                  // re-apply shell/couch visibility + positions for the current PoV
  ctx.refreshReadouts && ctx.refreshReadouts();
  if (vendorIface() && console_) return useConsole();
}

// Flash TABLE (orange) while the couch still needs to move; else flash START (green).
// While a move is pending the DR monitor mirrors the axis' PoV — AP-PoV for the
// mediolateral move, Lat-PoV for the anteroposterior (height) move.
// Where "Move to Scan" drives the couch, per phase:
//  · scouting (idle): the SCOUT start (scanStart, the topogram's superior edge)
//  · planning:        the first scan group's superior edge (scanStart + box.top·len), or for
//                     an axial first group, where the couch stands for its cone (axialCouchPos)
//  · an Axial plan, both phases: the landmark itself — the cone stays centred there throughout
// The next button (START) only unlocks once the table is parked at that position.
function scanStartTablePos() { return groupStartPos(grp(0)); }
// Clamped to the physical travel so a plan just beyond the limit parks the couch AT the limit and
// still unlocks START (the recon works in scout coordinates; the couch glide is the physical part).
function moveScanTarget() {
  if (axialPlan()) return clampTablePosMM(0);
  return clampTablePosMM(ctx.S.ct.phase === 'planning' ? scanStartTablePos() : scanStartMM());
}
function atMoveTarget() { return Math.abs(ctx.S.ct.tablePos - moveScanTarget()) <= 1.0; }
// Drive the flashing console key for the current phase. Sequence:
//  · idle:     Zero Table (needzero) → (Cannon: MOVE TO SCAN →) START (acquire scouts)
//  · planning: TABLE reposition → MOVE TO SCAN → START (run scan)
function updateConsoleFlash() {
  const c = ctx.S.ct;
  if (c.phase === 'planning') { updatePlanReady(); return; }
  const move = ctx.$('ctMoveScan'), start = ctx.$('ctStart'), table = ctx.$('ctTable');
  table?.classList.remove('flash');
  if (c.phase === 'idle') {
    const atStart = atMoveTarget();
    const ready = atStart || scoutsMoveThemselves();
    move?.classList.toggle('flash', c.isocentred && !ready);     // flash only once zeroed
    start?.classList.toggle('flash', c.isocentred && ready);
  } else {
    move?.classList.remove('flash'); start?.classList.remove('flash');
  }
}
function updatePlanReady() {
  const c = ctx.S.ct;
  // Cannon/Toshibuzz: the couch physically carries the SFOV, so an un-committed mediolateral/AP
  // reposition MUST be moved before scanning (sequence: reposition → Move to Scan → START).
  // General Electrons: the couch never moves cross-axis after the scout (the DFOV is off-centred in software),
  // so there is no reposition step — START is gated only on the longitudinal Move-to-Scan.
  const elec = freeBox();
  const needX = !elec && Math.abs(c.plan.targetX - c.plan.committedX) > MOVE_THRESH;
  const needY = !elec && Math.abs(c.plan.targetY - c.plan.committedY) > MOVE_THRESH;
  const needMove = needX || needY;
  const needScanMove = !needMove && !atMoveTarget();
  ctx.$('ctTable')?.classList.toggle('flash', needMove);
  ctx.$('ctMoveScan')?.classList.toggle('flash', c.isocentred && needScanMove);
  ctx.$('ctStart')?.classList.toggle('flash', c.isocentred && !needMove && !needScanMove);
  c.moveBlit = needMove ? (needX ? 'ap' : 'lat') : null;      // which PoV to mirror into the monitor
  const noexp = ctx.$('noexp');
  if (needMove && noexp) noexp.style.display = 'none';
  showTableReminder(needMove, tableV > 0.05);
}
function showTableReminder(on, moving) {
  const el = ctx.$('ctReminder'); if (!el) return;
  el.style.display = on ? 'flex' : 'none';
  el.classList.toggle('moving', !!(on && moving));
  if (on) el.textContent = moving
    ? '⚠  TABLE IS MOVING  ⚠'
    : 'TABLE REPOSITION REQUIRED — press and HOLD the orange TABLE button to move the couch into position before scanning.';
}

// ---- TABLE hold-to-move ----
// One axis per press: mediolateral first, then (after RELEASING and pressing again)
// table height. Each move has a 0.5 s accel/decel ramp (motor momentum) and a motor
// sound, pitch-shifted per axis. Releasing mid-move decelerates to a pause; the next
// axis never starts automatically while held.
const RAMP = 1.0;                       // s to reach full speed (motor momentum)
const ACCEL = TABLE_SPEED / RAMP;       // mm/s^2
let tableHeld = false, tableRAF = null, tableLastT = 0;
let tableV = 0, moveAxis = null, awaitRelease = false;

function nextMoveAxis() {
  const c = ctx.S.ct;
  if (Math.abs(c.plan.targetX - c.plan.committedX) > MOVE_THRESH) return 'x';   // mediolateral first
  if (Math.abs(c.plan.targetY - c.plan.committedY) > MOVE_THRESH) return 'y';   // then height
  return null;
}
function startTableMove() {
  const c = ctx.S.ct;
  if (c.phase !== 'planning' || awaitRelease) return;   // must release before the next segment
  tableHeld = true;
  if (!moveAxis) { moveAxis = nextMoveAxis(); if (!moveAxis) { tableHeld = false; return; } tableV = 0; }
  Sound.resume();
  Sound.startTableSound(moveAxis === 'x' ? 1.0 : 0.72);   // pitch differs per motor (x vs y)
  if (!tableRAF) { tableLastT = performance.now(); tableRAF = requestAnimationFrame(tableStep); }
  updatePlanReady();
}
function stopTableMove() {
  tableHeld = false;
  if (awaitRelease) { awaitRelease = false; moveAxis = null; }   // segment done -> ready for the next
  // if mid-move, the loop keeps decelerating and stops the sound when it halts
  if (ctx.S.ct.phase === 'planning') updatePlanReady();
}
function tableStep() {
  const now = performance.now(), dt = Math.min(0.05, (now - tableLastT) / 1000); tableLastT = now;
  advanceTable(dt);
  if (tableV > 0.05 || (tableHeld && moveAxis && !awaitRelease)) {
    tableRAF = requestAnimationFrame(tableStep);
  } else { tableRAF = null; Sound.stopTableSound(); }
}
function advanceTable(dt) {
  const c = ctx.S.ct;
  if (!moveAxis) { tableV = 0; return; }
  const key = moveAxis === 'x' ? 'committedX' : 'committedY';
  const target = moveAxis === 'x' ? c.plan.targetX : c.plan.targetY;
  const remaining = target - c.plan[key], dist = Math.abs(remaining);
  if (dist <= MOVE_THRESH) {                          // segment complete
    c.plan[key] = target; tableV = 0; awaitRelease = true;
    Sound.stopTableSound();
    applyTableCommit(); updatePlanReady();
    setHint('Axis in position — release, then hold TABLE again for the next axis.');
    return;
  }
  const decelDist = (tableV * tableV) / (2 * ACCEL);  // distance needed to brake from current speed
  if (tableHeld && !awaitRelease && dist > decelDist) tableV = Math.min(TABLE_SPEED, tableV + ACCEL * dt);   // ramp up / cruise
  else tableV = Math.max(0, tableV - ACCEL * dt);                                                            // ramp down (near target or released)
  c.plan[key] += Math.sign(remaining) * Math.min(tableV * dt, dist);
  setHint(moveAxis === 'x' ? 'Table moving — mediolateral…' : 'Table moving — height (anteroposterior)…');
  applyTableCommit(); updatePlanReady();
}
// Apply the committed lateral/height offset to the 3D couch + patient.
function applyTableCommit() {
  const c = ctx.S.ct;
  c.patient.x = -c.plan.committedX / MM_PER_UNIT;     // lateral: move patient opposite the box offset to centre it
  // Height: a POSTERIOR scan centre (targetY > 0) means the region of interest is toward the
  // patient's back, which sits BELOW the isocentre — so the couch must rise to bring it up to
  // the iso (table height = +offset). Negating this moved the patient the wrong way (posterior
  // box → table down → anterior imaged).
  const hl = tableYLimits();                                   // spec vertical range (cradle-top ceiling)
  c.tableY = clampV(c.plan.committedY, hl.lo, hl.hi);
  ctx.syncScene();
  updateCTReadouts();
}

// ==================== Phase 5/6: scan execution + reconstruction + storage ====================
// Pressing START (solid, plan confirmed) executes the enabled scan groups in order.
// Each group: auto table reposition -> scan delay -> breathe-in / helical exposure
// (gantry spin + couch travel) / breathe-normal -> filtered-back-projection of the
// transverse slices -> store the reconstructed volume. The slices are then shown in
// the cross-sectional viewer; old scans auto-delete past a cap so memory stays bounded.

// ---- in-plane detector designs ----
// quick: the original preview detector — 128 channels spanning the display FOV
//   (channel pitch scales with DFOV), 128 views, 128² grid. Fast in the browser.
// realistic: a fixed-geometry MDCT detector — 0.625 mm channel pitch at the
//   isocentre across a 500 mm scan FOV (800 channels), 720 views/rotation, 512²
//   recon matrix. The display FOV only selects the back-projected region, like a
//   real scanner (no projection truncation). Heavy — meant for the Python GPU
//   engine; the browser fallback works but crawls.
const DET_MODES = {
  // zSub: z sub-planes across the slice sensitivity profile (finite slab thickness). >1 makes
  // this a MULTI-slice recon — partial-volume in z + cross-slice artifact bleed. quick keeps it
  // light (fast preview); realistic integrates the full SSP.
  quick:     { nDet: 384, nAngles: 288, gridN: 128, fixedPitch: false, zSub: 3 },
  // photonBase: detected photons per channel per view at the reference technique —
  // clinical scale (~10^6-10^7), so the 512² image lands at a clinical ~10-15 HU noise;
  // the quick preview keeps the old (much lower) base tuned for its coarse grid.
  realistic: { nDet: 888, nAngles: 1440, gridN: 512, fixedPitch: true, chanMM: 0.625, sfovMM: 555, photonBase: 9.8e7, elecFloor: 8e6 * Math.exp(-11.5), zSub: 7 },
};
// Selectable scan field of view (the bore reconstruction circle); the rays integrate over
// it, so the body must sit inside it or the projections truncate (→ cupping). General Electrons-style set.
const SFOV_OPTIONS = [
  { name: 'Pediatric Head', mm: 250 }, { name: 'Head', mm: 250 }, { name: 'Small Body', mm: 320 },
  { name: 'Large Body', mm: 500 }, { name: 'Extra Large Body', mm: 650 },
];
const sfovName = (mm) => (SFOV_OPTIONS.find((s) => s.mm === mm) || { name: mm + ' mm' }).name;
// Smallest (non-pediatric) SFOV that comfortably contains the model — so it's visible on
// the scout rather than dwarfing a small subject.
function defaultSfov() {
  const ext = ctx && ctx.S.voxelModel ? ctx.S.voxelModel.extentMM : [200, 200, 200];
  const need = Math.max(ext[0], ext[1]) + 20;
  const opts = SFOV_OPTIONS.slice(1);   // skip Pediatric Head (a bowtie variant of Head)
  return opts.find((s) => s.mm >= need) || opts[opts.length - 1];
}
const detMode = () => DET_MODES[ctx && ctx.S.ct.detMode] || DET_MODES.quick;
const MAX_SLICES = 1024;          // safety cap only (the slice count follows the planned image count)
/* Reference detected photons per ray for the QUICK preview detector, and (above) the realistic
   detector's photonBase. Both are calibrated to one clinical figure: the default abdomen — 120 kV,
   157 effective mAs, 5 mm, the 31 x 40 cm chest/abdomen/pelvis patient in a Large Body field —
   reads ~15 HU of noise at the body centre, about what a liver of that size reads clinically.
   Measured by scanning with and without photon statistics and subtracting. Two things had to be
   right first: the group must be in a field that holds the patient (a first calibration was made
   in the 25 cm Head field, whose truncated projections reached the detector with too many
   photons), and the electronic floor must not grow with the beam (see projectSlice) — before
   that, a quarter of the mAs raised the noise only 1.4x. Quantum-limited, it is 2.1x. The preview
   stands in for the final image, so both carry the same noise and the dose-noise lesson reads
   the same in either mode. */
const PHOTON_BASE = 1.7e6;
// Detector saturation: the largest line integral the readout can measure. Behind dense metal
// almost no photons arrive; a real detector floors at its electronic-noise level rather than
// reporting an ever-larger (uncapped) integral, so the projection SATURATES at this value.
// Clipping here — instead of adding unbounded noise to p — keeps photon-starvation streaks
// bounded and localised (strongest between metals, fading outward) like a clinical scan.
const SAT_P = 11.5;               // ≈ e^-11.5 transmission floor at the reference photon base
// electronic noise, quanta per sample: the original reference base x e^-SAT_P (quick 1.1e5,
// realistic 8e6), held fixed as the photon bases were later calibrated
const ELEC_FLOOR = 1.1e5 * Math.exp(-SAT_P);

// Reconstruction display field of view for a group = the scan box diameter (the box
// represents a cylinder). The mediolateral width on the AP scout is the cylinder
// diameter — the direction in which neighbouring fingers are separated — so a box
// drawn around a single finger reconstructs a small FOV that excludes the others.
function groupDFOV(g) { return Math.max(2, (g.box.apR - g.box.apL) * scoutFov()); }
// The DFOV (scan box diameter) must fit inside the SFOV — shrink the box about its centre if it exceeds it.
function clampDfovToSfov(g) {
  const maxW = g.sfovMM / scoutFov();
  if (g.box.apR - g.box.apL > maxW) { const cx = (g.box.apL + g.box.apR) / 2; g.box.apL = cx - maxW / 2; g.box.apR = cx + maxW / 2; }
  if (g.box.latR - g.box.latL > maxW) { const cy = (g.box.latL + g.box.latR) / 2; g.box.latL = cy - maxW / 2; g.box.latR = cy + maxW / 2; }
}
// Per-reconstruction geometry: display-FOV radius R (the back-projected region),
// channel spacing ds, ray half-length rayR (how far the integration must reach —
// the full scan FOV for the fixed-pitch detector), and the detector mode m.
// Recon geometry. The RAYS integrate over the SFOV (not the DFOV) so anything inside the
// SFOV is fully captured — the DFOV only sets the reconstructed/back-projected circle.
// If rays stopped at the DFOV, a body wider than a small DFOV would be truncated → cupping.
function reconGeoM(fovMM, cx, cy, m, sfovMM) {
  const R = (fovMM / MM_PER_UNIT) / 2;                              // DFOV radius (backprojected region)
  const detSpan = m.fixedPitch ? m.nDet * m.chanMM : sfovMM;       // physical detector width (mm)
  const rayR = (Math.min(sfovMM, detSpan) / MM_PER_UNIT) / 2;      // ray half-length = SFOV/2 (capped by the detector)
  const ds = m.fixedPitch ? m.chanMM / MM_PER_UNIT : (rayR * 2) / m.nDet;   // channel spacing spans the SFOV
  // The SFOV (measured circle) is ALWAYS centred on the isocentre — the gantry rotates about it.
  // The DFOV (cx, cy) can be off-centre (General Electrons targeted recon). ocx/ocy = DFOV-centre offset from the
  // isocentre, so back-projection can clip the recon to BOTH the DFOV disc and the isocentre SFOV.
  const sx = 0, sy = ISO_Y;
  return { fovMM, R, rayR, ds, cx, cy, sx, sy, ocx: cx - sx, ocy: cy - sy, m };
}
function reconGeo(fovMM, cx, cy, sfovMM) { return reconGeoM(fovMM, cx, cy, detMode(), sfovMM || 500); }
// Low-res detector used for the live scan PREVIEW (deliberately coarse so previews are
// cheap and visibly degraded; the full recon replaces them afterwards).
const PREVIEW_DET = { nDet: 64, nAngles: 44, gridN: 72, fixedPitch: false };
// Real-time reconstruction detector (fullRecon OFF): coarse projection so every slice
// reconstructs in a few ms even for a dense voxel phantom, but a full-size 128² image so
// the stored/scrolled slices don't look blocky. Streakier than a full quick recon (few
// angles), but it keeps the scan feeling instant — the whole point of the Quick preset.
const QUICK_RT = { nDet: 128, nAngles: 96, gridN: 128, fixedPitch: false, zSub: 1 };
const QUICK_FINE = { ...QUICK_RT, nDet: 224, nAngles: 144 };

let scanToken = 0;                // invalidates an in-flight scan on abort / mode switch
function cancelScan() { scanToken++; }
let spinRAF = null;               // gantry-spin animation handle


/* ---- bolus tracking: the monitoring series --------------------------------------------
   A group whose delay mode is 'bolus' IS the monitoring series — one slice at one location,
   reconstructed over and over while an ROI is watched. That is how a console plans it: a
   monitoring series ahead of the diagnostic one, not a property bolted onto the diagnostic
   scan. When it triggers, runScan carries on to the next enabled group.

   The images are deliberately cheap (QUICK_RT, no noise, no beam hardening): a real
   monitoring series is low-dose and nobody diagnoses from it. What matters is the ROI number
   and how fast it is climbing. */
const BTRK_PERIOD_MS = 1500;      // console monitoring interval, ~1-2 s on real scanners
const BTRK_WW = 400, BTRK_WL = 50;

let btrkState = null;
let btrkOnROIMove = null;         // set while a monitoring series is open, so ROI drags re-measure
let btrkLastPeak = null;          // a test bolus's answer, kept after the window closes

export function btrkROIMeanHU(img, N, muW, roi){
  // ROI is stored normalised to the image, so it survives a change of recon grid. Its y runs up from
  // the bottom of the picture, and so do the rows of a reconstruction (btrkDrawSlice turns them over)
  const cx=roi.x*N, cy=roi.y*N, r=roi.r*N, r2=r*r;
  let sum=0, n=0;
  const y0=Math.max(0,Math.floor(cy-r)), y1=Math.min(N-1,Math.ceil(cy+r));
  const x0=Math.max(0,Math.floor(cx-r)), x1=Math.min(N-1,Math.ceil(cx+r));
  for(let y=y0;y<=y1;y++) for(let x=x0;x<=x1;x++){
    const dx=x-cx, dy=y-cy; if(dx*dx+dy*dy>r2) continue;
    sum += 1000*(img[y*N+x]-muW)/muW; n++;
  }
  return n? sum/n : 0;
}

function btrkDrawSlice(img, N, muW){
  const cv=ctx.$('ctBtrkSlice'); if(!cv) return;
  if(cv.width!==N){ cv.width=N; cv.height=N; }
  const g=cv.getContext('2d'), im=g.createImageData(N,N), d=im.data;
  const lo=BTRK_WL-BTRK_WW/2, hi=BTRK_WL+BTRK_WW/2;
  for(let iy=0; iy<N; iy++){ const sy=N-1-iy;
    for(let ix=0; ix<N; ix++){
      const hu=1000*(img[sy*N+ix]-muW)/muW;
      const v=Math.max(0,Math.min(255, Math.round((hu-lo)/(hi-lo)*255)));
      const k=(iy*N+ix)*4; d[k]=d[k+1]=d[k+2]=v; d[k+3]=255;
    }
  }
  g.putImageData(im,0,0);
}

/* The enhancement curve, drawn the way a console draws it: HU against time with the trigger
   level marked, so the operator can see the slope and judge whether to fire early.

   This is redrawn on an animation frame, not only when a measurement lands. A monitoring series
   samples every ~1.5 s, so a plot that only repainted on each sample sat frozen between them and
   did not read as live at all — the axes were not even drawn until the first sample arrived. Now
   the axes are up from the moment the window opens, the time cursor sweeps continuously, and the
   samples appear on it as they are taken. */
function btrkDrawPlot(){
  const st=btrkState, cv=ctx.$('ctBtrkPlot'); if(!st||!cv) return;
  const g=cv.getContext('2d'), W=cv.width, H=cv.height;
  g.fillStyle='#000'; g.fillRect(0,0,W,H);
  const pad={l:38,r:8,t:10,b:22}, pw=W-pad.l-pad.r, ph=H-pad.t-pad.b;
  // `now` runs off the wall clock so the cursor moves between samples; the axis grows with it
  const now = st.tracking && st.t0!=null ? (performance.now()-st.t0)/1000 : 0;
  const TMAX=Math.max(40, Math.ceil(Math.max(st.t||0, now)/10)*10+10);
  // The y-range follows the data. A fixed -100..350 window hid the trace completely whenever
  // the ROI sat somewhere unenhanced — lung is around -700 — and a blank graph reads as broken
  // rather than as "your ROI is in the wrong place", which is what it is actually telling you.
  let lo=-100, hi=Math.max(350, st.mode==='test'?200:st.thrHU+120);
  for(const p of st.pts){ if(p.hu<lo) lo=p.hu; if(p.hu>hi) hi=p.hu; }
  const LO=Math.floor(lo/100)*100, HI=Math.ceil(hi/100)*100;
  const GRID=(HI-LO)>1200?400:(HI-LO)>600?200:100;
  const X=(t)=>pad.l+t/TMAX*pw, Y=(hu)=>pad.t+ph-(hu-LO)/(HI-LO)*ph;
  g.strokeStyle='#2a3038'; g.lineWidth=1; g.font='9px monospace'; g.fillStyle='#7f8c99';
  for(let hu=LO; hu<=HI; hu+=GRID){
    const y=Y(hu); g.beginPath(); g.moveTo(pad.l,y); g.lineTo(W-pad.r,y); g.stroke();
    g.fillText(String(hu), 4, y+3);
  }
  for(let t=0;t<=TMAX;t+=10){ const x=X(t);
    g.beginPath(); g.moveTo(x,pad.t); g.lineTo(x,pad.t+ph); g.stroke();
    if(t) g.fillText(String(t), x-6, H-6);
  }
  // trigger level — a test bolus has no threshold, it measures the peak instead
  if(st.mode!=='test'){
    g.strokeStyle='#e8e8e8'; g.lineWidth=1.2;
    g.beginPath(); g.moveTo(pad.l,Y(st.thrHU)); g.lineTo(W-pad.r,Y(st.thrHU)); g.stroke();
  }
  // the curve so far, with each measurement marked — a monitoring series is a set of discrete
  // samples, and showing them as points is what makes the sampling interval legible
  if(st.pts.length){
    g.strokeStyle='#fff'; g.lineWidth=1.6; g.beginPath();
    st.pts.forEach((p,i)=>{ const x=X(p.t), y=Y(p.hu); i?g.lineTo(x,y):g.moveTo(x,y); });
    g.stroke();
    g.fillStyle='#9fb3c4';
    st.pts.forEach((p)=>{ g.beginPath(); g.arc(X(p.t),Y(p.hu),1.7,0,Math.PI*2); g.fill(); });
    const last=st.pts[st.pts.length-1];
    g.fillStyle='#35c6d6'; g.beginPath(); g.arc(X(last.t),Y(last.hu),3.4,0,Math.PI*2); g.fill();
  }
  // the sweeping "now" cursor: it is what tells the operator the series is still running when
  // the curve happens to be flat, which on an unenhanced baseline is most of the first 10 s
  if(st.tracking && !st.done){
    const x=X(now);
    g.strokeStyle='rgba(53,198,214,.55)'; g.lineWidth=1;
    g.beginPath(); g.moveTo(x,pad.t); g.lineTo(x,pad.t+ph); g.stroke();
  }
  if(st.peakAt!=null){                              // test bolus: the answer it exists to give
    const x=X(st.peakAt);
    g.strokeStyle='#ffb23e'; g.setLineDash([5,3]); g.lineWidth=1.3;
    g.beginPath(); g.moveTo(x,pad.t); g.lineTo(x,pad.t+ph); g.stroke(); g.setLineDash([]);
    g.fillStyle='#ffb23e'; g.font='10px monospace';
    g.fillText('peak '+st.peakAt.toFixed(1)+' s', Math.min(x+4, W-pad.r-62), pad.t+11);
  }
  if(st.firedAt!=null){
    const x=X(st.firedAt);
    g.strokeStyle='#4fd06a'; g.setLineDash([4,3]);
    g.beginPath(); g.moveTo(x,pad.t); g.lineTo(x,pad.t+ph); g.stroke(); g.setLineDash([]);
  }
}

// Where the ROI starts, on the picture `geo` makes of this slice: x and r of its width, y up from the bottom
function vesselSpot(setup, geo, watch){
  const ph=setup.phantom, z=setup.positions[0]/MM_PER_UNIT; if(!ph?.idAtWorld || !ph.data) return null;
  const at=(t)=>-geo.R+t*2*geo.R, s=widest((u,v)=>ph.idAtWorld([at(u)+(geo.ocx||0), ISO_Y+at(v)+(geo.ocy||0), z]), WATCH[watch]||WATCH.aorta);
  return s && { x:s.u, y:s.v, r:s.r, id:s.id };
}
function btrkPlaceROI(){
  const st=btrkState, el=ctx.$('ctBtrkRoi'), wrap=ctx.$('ctBtrkImgWrap');
  if(!st||!el||!wrap) return;
  const w=wrap.clientWidth||1, h=wrap.clientHeight||1, d=st.roi.r*2*w;
  el.style.width=d+'px'; el.style.height=d+'px';
  el.style.left=(st.roi.x*w-d/2)+'px'; el.style.top=((1-st.roi.y)*h-d/2)+'px';
}
function btrkWireROI(){
  const el=ctx.$('ctBtrkRoi'), wrap=ctx.$('ctBtrkImgWrap');
  if(!el||el._wired) return; el._wired=true;
  const move=(e)=>{
    if(!btrkState) return;
    const r=wrap.getBoundingClientRect();
    btrkState.roi.put=true;                       // placed by hand: it stays there
    btrkState.roi.x=Math.max(0.05,Math.min(0.95,(e.clientX-r.left)/r.width));
    btrkState.roi.y=Math.max(0.05,Math.min(0.95,1-(e.clientY-r.top)/r.height));
    btrkPlaceROI();
    if(btrkOnROIMove) btrkOnROIMove();
  };
  el.addEventListener('pointerdown',e=>{ el.setPointerCapture(e.pointerId); e.preventDefault(); });
  el.addEventListener('pointermove',e=>{ if(e.buttons&1) move(e); });
  wrap.addEventListener('pointerdown',e=>{ if(e.target===wrap||e.target.tagName==='CANVAS') move(e); });
}

/* Run the monitoring series. Resolves 'scan' when the diagnostic scan should start, or
   'abort' if the operator stops. */
function runBolusTracking(g, alive, enhanced){
  return new Promise((resolve)=>{
    const S=ctx.S;
    // The trigger lives on the enhanced group — the monitoring series only supplies the ROI
    // and the images. Fall back to the monitor's own settings when run standalone (QC hook).
    const bt=(enhanced && enhanced.bolus) || g.bolus;
    // Two techniques share this window because they are the same acquisition: a single slice
    // watched over time. Tracking fires when the ROI crosses a threshold; a test bolus never
    // fires — it runs to a fixed duration and reports when the ROI PEAKED, which is the
    // transit time you then use as a fixed delay for the diagnostic scan.
    const mode=(enhanced && enhanced.delayMode==='test') || g.testBolus ? 'test' : 'track';
    const setup=scanSetup(g);
    const geo=reconGeoM(groupDFOV(g), setup.cx||0, (setup.cy!=null?setup.cy:ISO_Y), QUICK_RT, g.sfovMM||500);
    const h=buildKernel(geo.ds, geo.m.nDet, geo.m.fixedPitch);
    const mu={ ...setup.mu, muMat:null, bhc:null };
    const N=geo.m.gridN;
    // until it is placed by hand the ROI starts on the aorta, no larger than fits in it
    if(!g.bolus.roi.put){ const s=vesselSpot(setup, geo, 'aorta'); if(s) Object.assign(g.bolus.roi, { x:s.x, y:s.y, r:Math.max(0.012, Math.min(0.055, s.r*0.75)) }); }
    // `img` is kept so moving the ROI can re-measure from the slice already on screen. Without
    // it the HU readout only refreshed on the next reconstruction, so during ROI placement —
    // when there is no timer running at all — dragging the circle showed a stale number.
    btrkState={ mode, roi:g.bolus.roi, thrHU:bt.thrHU, auto:bt.auto, img:null, N, muW:setup.muW,
                pts:[], t:0, t0:null, firedAt:null, peakAt:null, peakHU:null,
                tracking:false, done:false };
    const panel=ctx.$('ctBtrk'); panel.classList.add('show');
    panel.classList.toggle('testbolus', mode==='test');
    ctx.$('ctBtrkTitle').textContent = mode==='test' ? 'TEST BOLUS' : 'BOLUS TRACKING';
    ctx.$('ctBtrkLoc').textContent='slice '+fmtTablePos(setup.positions[0]);
    ctx.$('ctBtrkThrK').textContent = mode==='test' ? 'Duration' : 'Trigger';
    ctx.$('ctBtrkThr').textContent = mode==='test'
      ? (bt.testDur||40)+' s'
      : bt.thrHU+' HU'+(bt.auto?' · auto':' · manual');
    ctx.$('ctBtrkState').textContent='POSITION ROI';
    ctx.$('ctBtrkT').textContent='0.0 s';      // a new series starts its own clock, not the last one's
    const go=ctx.$('ctBtrkGo');
    go.textContent = mode==='test' ? 'START TEST BOLUS' : 'START TRACKING';
    go.classList.remove('armed');
    btrkWireROI();

    let timer=null, injTimer=null, raf=null;
    const keep=(how)=>{
      const st=btrkState, img=how==='measured' ? st?.peakImg : st?.img; if(!img || !st.pts.length) return;
      const fired=how==='measured' ? st.peakAt : st.firedAt ?? st.t, c=S.ct, col='#35c6d6';
      c.shots.push({ id:'t'+c.nextShotId++, ts:tstamp(), label:(how==='measured'?'Test bolus':'Bolus tracking')+' · Scan '+c.nextScanId,
        note:Math.round(st.pts.find(p=>p.t===fired)?.hu ?? st.pts.at(-1).hu)+' HU at '+fired.toFixed(1)+' s',
        cv:trackShot({ img, N, muW:setup.muW, ww:BTRK_WW, wl:BTRK_WL, rois:[{ x:st.roi.x, y:1-st.roi.y, r:st.roi.r, col, name:'' }],
          curves:[{ col, pts:st.pts.map(p=>[p.t,p.hu]) }], thr:st.mode==='test'?[]:[st.thrHU], fired, how:how==='measured'?'Peak':st.firedAt!=null?'Trigger':'Manual',
          tl:[how==='measured'?'TEST BOLUS':'BOLUS TRACKING'], tr:['slice '+fmtTablePos(setup.positions[0])], bl:[g.kv+' kV'], br:['WW '+BTRK_WW,'WL '+BTRK_WL] }) });
      if(c.shots.length>c.storeCap) c.shots.shift();
      renderStorage();
    };
    const finish=(how)=>{
      // the baseline exposure plus one per sample while it ran: what the series cost (doseOf)
      if(btrkState){ btrkState.done=true; btrkLastPeak=btrkState.peakAt; g.monScans=1+btrkState.pts.length; }
      // The measured transit time belongs to the diagnostic group, and writing it here rather
      // than in the scan loop means it lands whoever ran the series.
      if(how==='measured' && enhanced && btrkLastPeak!=null){
        enhanced.measured=Math.round(btrkLastPeak);
        enhanced.delay=enhanced.measured;
      }
      renderScanGroups();
      if(timer) clearInterval(timer);
      clearInterval(injTimer);
      clearInterval(raf);
      panel.classList.remove('show');
      btrkState=null; btrkOnROIMove=null;
      resolve(how);
    };
    const frame=()=>{
      if(!alive()) return finish('abort');
      const st=btrkState; if(!st) return;
      Sound.startScan(S.ct.scanSound, 0.5); setTimeout(()=>Sound.stopScan(), 380);   // one short exposure
      // the monitored slice is reconstructed at the CURRENT injector time
      if(ctx.contrastLatch) ctx.contrastLatch();
      setup.phantom=ctx.buildPhantom();
      const img=previewReconSlice(setup, 0, geo, h, mu);
      st.img=img;
      btrkDrawSlice(img, N, setup.muW);
      btrkPlaceROI();
      const hu=btrkROIMeanHU(img, N, setup.muW, st.roi);
      ctx.$('ctBtrkHU').textContent=Math.round(hu)+' HU';
      syncInj();
      if(st.tracking){
        st.t=(performance.now()-st.t0)/1000;
        ctx.$('ctBtrkT').textContent=st.t.toFixed(1)+' s';
        st.pts.push({t:st.t, hu});
        if(st.mode==='test'){
          // A test bolus does not trigger. It watches the small dose come and go, and the
          // number it exists to produce is the time of the peak — the transit time from the
          // arm to the vessel, which is what a fixed delay is really trying to guess.
          if(st.peakHU==null || hu>st.peakHU){ st.peakHU=hu; st.peakAt=st.t; st.peakImg=img; }
          ctx.$('ctBtrkState').textContent='TEST BOLUS · '
            + (st.peakAt!=null ? 'peak '+st.peakAt.toFixed(1)+' s' : 'measuring');
          if(st.t >= (bt.testDur||40)){ keep('measured'); finish('measured'); }
        } else if(st.auto && st.firedAt==null && hu>=st.thrHU){
          st.firedAt=st.t;
          ctx.$('ctBtrkState').textContent='TRIGGERED'; keep('scan');
          setTimeout(()=>{ if(btrkState && !btrkState.done) finish('scan'); }, (bt.postDelay||4)*1000);
        }
      }
    };
    // Re-measure from the slice already on screen. Dragging the ROI has to answer immediately —
    // finding the vessel IS the task, and a number that only catches up 1.5 s later makes it
    // guesswork.
    const remeasure=()=>{
      const st=btrkState; if(!st||!st.img) return;
      ctx.$('ctBtrkHU').textContent=Math.round(btrkROIMeanHU(st.img, st.N, st.muW, st.roi))+' HU';
    };
    btrkOnROIMove=remeasure;
    const inj=ctx.$('ctBtrkInj');
    const syncInj=()=>{
      const running=ctx.contrastRunning && ctx.contrastRunning();
      const ready=ctx.contrastReady && ctx.contrastReady();
      inj.disabled=!ready;
      inj.classList.toggle('running', !!running);
      inj.textContent = running ? '■' : '▶';
      const clk=ctx.contrastClock && ctx.contrastClock();
      ctx.$('ctBtrkInjT').textContent = ready ? (clk==null ? '0.0 s' : clk.toFixed(1)+' s')
                                              : 'contrast off';
    };
    inj.onclick=()=>{
      if(ctx.contrastRunning && ctx.contrastRunning()) ctx.contrastReset();
      else if(ctx.contrastStart) ctx.contrastStart();
      syncInj();
    };
    syncInj();
    // The injector clock has to run on its own beat, not on the monitoring series': the whole
    // point of starting the injection first is to watch that gap grow before arming tracking.
    injTimer=setInterval(syncInj, 200);
    frame();                                   // first image immediately, for ROI placement
    // The plot repaints on its own timer for the whole life of the window: the axes and the
    // trigger level are up before anything is measured, and once the series is running the time
    // cursor sweeps continuously instead of the graph sitting still between the ~1.5 s samples.
    // A timer, not requestAnimationFrame — rAF is tied to compositing, so it is throttled to a
    // crawl whenever the page is not being painted (an embedded pane, a background tab), which
    // is exactly when the graph looked frozen. It is a 320x248 canvas; 60 ms costs nothing.
    raf=setInterval(btrkDrawPlot, 60);
    btrkDrawPlot();
    go.onclick=()=>{
      const st=btrkState; if(!st) return;
      if(!st.tracking){
        // One press arms the series AND starts the injection, because that is how it is done:
        // the operator starts the injector and the monitoring series together, and the gap
        // between them would otherwise be an invisible error in every run.
        if(ctx.contrastReady && ctx.contrastReady() && !(ctx.contrastRunning && ctx.contrastRunning()))
          ctx.contrastStart();
        st.tracking=true; st.t0=performance.now(); st.pts=[];
        ctx.$('ctBtrkState').textContent = st.mode==='test' ? 'TEST BOLUS · measuring' : 'TRACKING';
        go.textContent = st.mode==='test' ? 'END TEST' : 'SCANNING PHASE';
        go.classList.add('armed');
        timer=setInterval(frame, BTRK_PERIOD_MS);
        frame();
      } else {
        if(st.firedAt==null || st.mode==='test') keep(st.mode==='test' ? 'measured' : 'scan');
        finish(st.mode==='test' ? 'measured' : 'scan');   // manual trigger / end the test early
      }
    };
    ctx.$('ctBtrkAbort').onclick=()=>finish('abort');
  });
}

/* Test/QC hook, mirroring window.radsimQC in the x-ray module. Bolus tracking sits behind a
   full console workflow (zero, move, scout, plan), so this exposes the monitoring series on
   its own — otherwise the only way to exercise it is to drive that whole sequence. */
if (typeof window !== 'undefined') window.radsimCT = {
  groups: () => ctx.S.ct.groups,
  // the vendor console and what it drives the scanner through
  bridge: () => bridge, console: () => console_,
  // a scout's projection from the scout start, drawn on a canvas without the exposure
  scout: async (view, cv) => { resetToScanStart(); const d = await scoutProjection(view); resetToIsocentre(); cv.id = view === 'LAT' ? 'scoutLAT' : 'x'; drawScout(cv, d); cv.id = ''; return d; },
  // the rotor: its angle (it turns during an acquisition) and that it sits in the gantry shell
  rotor: () => gantrySpin && { angle: gantrySpin.rotation.z, inShell: !!gantryShell.getObjectById(gantrySpin.id), turning: !!spinRAF },
  // Pass the partner group, exactly as runScan does — otherwise the hook always runs the
  // tracking technique and a planned test bolus could not be exercised through it.
  bolusTracking: (gi) => runBolusTracking(grp(gi || 0), () => true, grp((gi || 0) + 1)),
  trackState: () => btrkState,
  // Reconstruct one group with chosen physics switches (e.g. {quantumNoise:true}), without the
  // console workflow — how image noise is measured: the same scan with and without photon
  // statistics, subtracted, leaves only the noise.
  recon: async (gi, feat = {}) => {
    const S = ctx.S.ct, saved = S.features;
    S.features = { ...saved, ...feat };
    try { return await reconstructSlices(grp(gi || 0), () => true); }
    finally { S.features = saved; }
  },
};


/* ---- bolus-tracked pairs ---------------------------------------------------------------
   A bolus-tracked acquisition is always TWO scan groups, because that is what it is on the
   machine: a monitoring series and the diagnostic series it triggers. Selecting bolus
   tracking therefore turns the chosen group into the monitoring series — one slice, no delay,
   since the delay is the thing being measured — and creates the enhanced group beneath it,
   which is where the trigger threshold lives. They share a colour so the pair reads as one
   plan. */
function nextIsTest(gi) { const e = grp(gi + 1); return !!(e && e.delayMode === 'test'); }
function colourOf(gi) { const g = grp(gi); return 'gc' + (g && g.cg != null ? g.cg : gi); }

function makeBolusPair(gi, auto, kind) {
  const c = ctx.S.ct, g = grp(gi);
  const dm = kind === 'test' ? 'test' : 'bolus';
  if (g.monitor) {                              // already a pair: just switch the technique
    const e = grp(gi + 1);
    if (e && (e.delayMode === 'bolus' || e.delayMode === 'test')) {
      e.delayMode = dm; e.bolus.auto = auto;
      if (dm === 'test') { e.delay = e.measured || 0; }
    }
    return true;
  }
  if (!c.groups.some((x) => !x.on)) {           // every slot in use
    setHint('This technique needs a spare scan group for the diagnostic series — disable one first.');
    return false;
  }
  const enhanced = JSON.parse(JSON.stringify(g));   // the diagnostic scan keeps the planned range
  enhanced.on = true; enhanced.vis = true; enhanced.monitor = false;
  enhanced.delayMode = dm; enhanced.delay = 0; enhanced.measured = null;
  enhanced.bolus = { ...(g.bolus || {}), auto };
  enhanced.cg = gi;
  // the chosen group becomes the monitoring series: a single slice at its own centre. An axial
  // group hands its wide cone to the diagnostic copy above; the monitoring slice goes back to
  // the helical detector set-up, not 16 cm of beam fired at one level a dozen times.
  if (g.scanType === 'axial') {
    const h = g.helicalAcq || { detRows: 16, beamColl: 16 * DEL_MM };
    g.detRows = h.detRows; g.beamColl = h.beamColl;
    fitRowsToAcqMode(g, !!(c.features && c.features.coneBeam));
  }
  g.monitor = true; g.delayMode = 'time'; g.delay = 0; g.cg = gi; g.monScans = 0;
  const mid = (g.box.top + g.box.bot) / 2;
  g.box.top = g.box.bot = mid;
  c.groups.splice(gi + 1, 0, enhanced);
  // keep the array at N_GROUPS by dropping a disabled group from the end
  for (let k = c.groups.length - 1; k >= 0 && c.groups.length > N_GROUPS; k--)
    if (!c.groups[k].on) c.groups.splice(k, 1);
  return true;
}

function clearBolusPair(gi) {
  // Dissolving a pair has to leave ONE ordinary group holding the planned range, whichever
  // half the user edited — otherwise switching the enhanced row back to a time delay would
  // strand its monitoring row as a lone single-slice series with nothing to trigger.
  const g = grp(gi);
  if (g.monitor) {                                  // edited the monitoring row
    const e = grp(gi + 1);
    if (e && (e.delayMode === 'bolus' || e.delayMode === 'test') && e.cg === g.cg) {
      g.box = JSON.parse(JSON.stringify(e.box));    // it takes the diagnostic range back
      e.on = false; e.delayMode = 'time'; e.cg = null; e.monitor = false;
    }
    g.monitor = false; g.cg = null;
  } else {                                          // edited the enhanced row
    const m = grp(gi - 1);
    if (m && m.monitor && m.cg === g.cg) {          // retire the monitoring series
      m.on = false; m.monitor = false; m.cg = null;
    }
    g.cg = null;
  }
  g.delayMode = 'time';
}

// ---- scan sequence ----
async function runScan(opts = {}) {
  const S = ctx.S, tok = ++scanToken, alive = () => tok === scanToken;
  syncAxialGroups();                  // every axial group exactly as the table shows it
  const groups = (opts.groups || S.ct.groups).map((g, i) => ({ g, i: opts.groups ? S.ct.groups.indexOf(g) : i })).filter(x => x.g.on);
  if (!groups.length) { setHint('No scan groups enabled.'); return; }
  /* THE ACQUISITION CLOCK. Each group fires at its own moment in the bolus, so the clock is
     carried through the scan rather than frozen once at START — frozen, every phase of a
     multiphase study showed the same instant and a group delay did nothing to the image.
     It is a SIMULATED clock: it advances by what a scanner actually spends (couch travel, the
     programmed delay, the breath-hold, each group's acquisition) and NOT by wall time, which
     would also count the seconds the browser spends reconstructing between groups. */
  // The breath-hold — and so every acquisition time below — is timed off the breath sounds'
  // durations. They are fetched on entry to the room and are always in long before a scan
  // can start, but "always" is enforced rather than assumed: a missing sound would fall back
  // to a 2 s guess and quietly shift every phase. Resolves at once when already loaded.
  await Sound.need('ct');
  if (!alive()) return;
  let acqT = ctx.contrastLatch ? ctx.contrastLatch() : null; holding = false;
  const breathHoldS = (g) => voiceS('pre', g.v?.voice) + 0.7;           // as scanGroupExposure waits
  const breathOutS = (g) => voiceS('post', g.v?.voice);
  setBusy(true); S.ct.viewer.shot = null;
  setPhase('scanning');
  setConsoleEnabled(false);
  const abortBtn = ctx.$('ctAbort'); if (abortBtn) abortBtn.disabled = false;   // ABORT stays live during the scan
  ctx.setContent('3d'); ctx.setCTPov('orbit');   // watch the gantry rotate while it scans
  Sound.resume();
  let lastEntry = null;
  try {
    for (const { g, i } of groups) {
      if (!alive()) return;
      // The MONITORING group is not an acquisition: run the tracking series, then carry on
      // to the next group, which is the enhanced scan it was triggering.
      if (g.monitor) {
        setPhase('tracking'); if (!spinTo) gantryUp(0.5, 2);
        const partner = groups.find(x => x.i > i && (x.g.delayMode === 'bolus' || x.g.delayMode === 'test'))?.g;
        const how = await (opts.track || runBolusTracking)(g, alive, partner);
        if (how === 'measured') {
          // A test bolus measures and stops. It CANNOT roll straight into the diagnostic scan:
          // that scan needs the full injection, given fresh and timed from its own start, while
          // the injector clock is already tens of seconds into the test dose. The transit time
          // has been written into the diagnostic group; hand the console back to the operator.
          const t = btrkLastPeak;
          setHint(t == null ? 'Test bolus ended with no peak measured — was the ROI on a vessel?'
            : 'Test bolus: peak at ' + t.toFixed(1) + ' s, and that is now the scan delay. '
              + 'Reset the injector, give the full dose, then START.');
          return;
        }
        if (how !== 'scan' || !alive()) { setHint('Bolus tracking stopped.'); return; }
        // the trigger re-latched the injector clock: the diagnostic scan counts on from THERE
        if (acqT != null) acqT = S.contrast.run?.latched ?? acqT;
        setPhase('scanning');
        continue;
      }
      heldMs = 0; await held(alive); if (!alive()) return;
      if (opts.wait && !(await opts.wait(g, i, alive))) return;          // the console waits for Start Scan before each group
      progress('move', i); gantryUp(g.rotSpeed, (g.delay || 0) + breathHoldS(g) + 0.6);
      const tMove = performance.now();
      await repositionForGroup(i, alive);                  // 1) move the couch for this group
      if (!alive()) return;
      // an AXIAL group is exposed with the couch standing still, so the couch first glides to
      // where the cone covers the group's range (in an Axial plan it is already there)
      if (isAxial(g)) { await glideCouch(axialCouchPos(g), { alive }); if (!alive()) return; }
      const moveS = (performance.now() - tMove) / 1000;    // motor time is physical
      let delayS = 0; if (g.delay > 0) { delayS = await scanDelay(g.delay, alive, i); if (!alive()) return; }   // 2) scan delay
      const fire = groupFireTime(acqT, { moveS, delayS, breathHoldS: breathHoldS(g) });
      const fired = () => { acqT = fire == null ? null : fire + heldMs / 1000; if (acqT != null) ctx.contrastAt?.(acqT); };   // the tube fires here, for this group: the contrast has gone on through any pause
      lastEntry = await scanGroupExposure(g, i, alive, fired);    // 3) expose + reconstruct + store
      if (!alive()) return;
      acqT = afterGroupTime(acqT, { expS: g.v ? Con.acquisition(g.v).total : groupExpTime(g), breathOutS: breathOutS(g) });
    }
  } catch (err) {
    console.error('scan failed', err); setHint('Scan failed: ' + err.message);
  } finally {
    stopGantrySpin(); Sound.stopScan(); Sound.stopTableSound(); setProgress(null);
  }
  if (!alive()) return;
  setBusy(false);
  setPhase('done'); Sound.ct.done();
  if (!vendorIface()) resetToIsocentre();
  if (lastEntry) { S.ct.viewer.shot = null; S.ct.viewer.scanId = lastEntry.id; S.ct.viewer.slice = 0; ctx.setContent('slices'); }
  if (opts.groups) { showScanBoxes(true); setPhase('planning'); setConsoleEnabled(true); setHint(''); return !!lastEntry; }   // the console goes on to its next series
  setHint('Scan complete — ' + S.ct.storage.length + ' scan(s) stored. Scroll the slices; ABORT to plan a new scan.');
}

// Auto-drive the couch to the reposition-button target (mediolateral, then height). The
// scan box is centred; the button-driven c.plan.targetX/targetY are the scan-centre offset.
async function repositionForGroup(i, alive) {
  const c = ctx.S.ct;
  if (vendorIface()) { await glideCouch(groupStartPos(grp(i)), { alive }); return; }
  await animateCommit('committedX', c.plan.targetX, 1.0, alive);
  if (!alive()) return;
  await animateCommit('committedY', c.plan.targetY, 0.72, alive);
}

// Ramp one couch axis to its target (motor momentum + sound), applying the offset live.
function animateCommit(key, target, pitch, alive) {
  return new Promise(res => {
    const c = ctx.S.ct;
    if (Math.abs(c.plan[key] - target) <= MOVE_THRESH) { c.plan[key] = target; applyTableCommit(); res(); return; }
    Sound.startTableSound(pitch);
    let v = 0, last = performance.now(), done = false;
    const fin = () => { if (done) return; done = true; Sound.stopTableSound(); res(); };
    (function step() {
      if (done) return;
      if (!alive()) { fin(); return; }
      const now = performance.now(), dt = Math.min(0.05, (now - last) / 1000); last = now;
      const remaining = target - c.plan[key], dist = Math.abs(remaining);
      if (dist <= MOVE_THRESH) { c.plan[key] = target; applyTableCommit(); fin(); return; }
      const decelDist = (v * v) / (2 * ACCEL);
      if (dist > decelDist) v = Math.min(TABLE_SPEED, v + ACCEL * dt); else v = Math.max(0, v - ACCEL * dt);
      c.plan[key] += Math.sign(remaining) * Math.min(v * dt, dist);
      applyTableCommit();
      requestAnimationFrame(step);
    })();
    setTimeout(() => { if (!done) { c.plan[key] = target; applyTableCommit(); fin(); } }, 9000);
  });
}

// The delay before a group, s. Paused during the count, a group has no delay left when it is resumed.
async function scanDelay(sec, alive, i = 0) {
  const n = Math.round(sec); progress('delay', i, n);
  for (let t = n; t > 0; t--) {
    if (!alive() || await held(alive)) return n - t;
    setHint('Scan delay — starting in ' + t + ' s…');
    for (const end = performance.now() + 1000; !holding && alive() && performance.now() < end;) await sleep(Math.max(1, Math.min(100, end - performance.now())));
  }
  await held(alive);
  return n;
}

// Physical acquisition time for a group (seconds), clamped to a watchable range. Set by
// the scan geometry only — table feed = pitch × collimation (detector rows × element) per
// rotation, over the scan length — NOT by how long reconstruction takes. An axial group is
// shown as it is, ONE rotation: over in a blink, which is the point of a wide cone.
function scanAnimSeconds(g) { if (g.v) return Math.max(1.2, Math.min(24, Con.acquisition(g.v).total)); return isAxial(g) ? groupExpTime(g) : Math.max(2.5, Math.min(18, groupExpTime(g))); }

// One slice of a fast, low-resolution preview reconstruction (browser engine).
function previewReconSlice(setup, si, geo, h, mu) {
  const zw = setup.positions[si] / MM_PER_UNIT;
  // The live preview must be CHEAP: monochromatic mu (mu passed in with muMat stripped), a single
  // untilted ray, no aperture blur and no photon noise — regardless of the physics toggles. The
  // full reconstruction that follows applies the real physics.
  const sino = projectSlice(setup.phantom, zw, mu, 0, geo);
  const q = filterSino(sino, h, geo.ds, geo.m);
  return backproject(q, geo);
}

// Time-paced helical acquisition: advance the couch through the slice positions over the
// physical scan time (gantry spinning), painting a cheap DEGRADED preview of each slice as
// it is reached (marked PREVIEW). Independent of the full reconstruction, which runs in the
// background and resolves the images afterwards. An AXIAL group's couch stands still: its one
// rotation has the whole range in the cone at once, so the previews come up with no travel.
function animateHelicalScan(g, setup, alive) {
  const nz = setup.count, T = scanAnimSeconds(g) * 1000, still = isAxial(g), at = setup.times; let paused = -1;
  const canPreview = !setup.phantom.geometryOnly;   // backend-only models have no browser volume to preview
  const pgeo = canPreview ? reconGeoM(setup.fovMM, setup.cx || 0, (setup.cy != null ? setup.cy : ISO_Y), PREVIEW_DET, setup.sfovMM) : null;
  const ph = canPreview ? buildKernel(pgeo.ds, pgeo.m.nDet, pgeo.m.fixedPitch) : null;
  const pmu = canPreview ? { ...setup.mu, muMat: null, bhc: null } : null;   // monochromatic (cheap preview)
  const pmeta = { gridN: PREVIEW_DET.gridN, fovMM: setup.fovMM, muWater: setup.muW };
  return new Promise(res => {
    const t0 = performance.now(); let lastSi = -1, lastPrev = 0, done = false, raf = 0, tmo = 0;
    const finish = () => { if (done) return; done = true; cancelAnimationFrame(raf); clearTimeout(tmo); res(); };
    // Drive the loop with BOTH rAF (smooth 60 fps when the pane is visible) and a setTimeout
    // fallback (keeps advancing when the pane is backgrounded and rAF is paused/throttled).
    // Whichever fires first runs step(), which cancels the other and reschedules. The frame is
    // time-paced by `now - t0`, so the scan always finishes at t0 + T regardless of tick rate.
    const kick = () => { if (done) return; cancelAnimationFrame(raf); clearTimeout(tmo); raf = requestAnimationFrame(step); tmo = setTimeout(step, 200); };
    function step() {
      if (done) return;
      cancelAnimationFrame(raf); clearTimeout(tmo);
      if (!alive()) { finish(); return; }
      const now = performance.now(), t = Math.min(1, (now - t0) / T);
      let si = Math.min(nz - 1, Math.floor(t * nz + 1e-6));
      if (at) {                                      // a console scan: which image is being taken now
        const s = t * setup.total; si = Math.max(0, lastSi); while (si + 1 < nz && at[si + 1] <= s + 1e-6) si++; if (t >= 1) si = nz - 1;
        // a pause to breathe between axial rotations
        if (g.v.hold > 0 && si + 1 < nz && at[si + 1] - at[si] > g.v.isd + g.v.rot + 0.5 && s > at[si] + g.v.rot && paused !== si) { paused = si; sayVoice('post', g.v.voice); setTimeout(() => { if (alive()) sayVoice('pre', g.v.voice); }, Math.max(0, (at[si + 1] - s - voiceS('pre', g.v.voice)) * 1000 * T / 1000 / setup.total)); }
      }
      if (si !== lastSi) {
        lastSi = si;
        if (!still) moveCouchTo(at ? setup.couch[si] : setup.positions[si]);
        // Throttle the (still non-trivial) preview so its cost can NEVER stall the time-paced
        // animation: compute at most ~every 120 ms, and always for the final slice.
        if (canPreview && (now - lastPrev > 120 || si === nz - 1)) {
          lastPrev = now;
          try { drawScanPreview(previewReconSlice(setup, si, pgeo, ph, pmu), pmeta, si, nz, true); } catch (_) {}
        }
      }
      if (t < 1) kick(); else finish();
    }
    kick();
  });
}

// One group's exposure: breathe-in, then a time-paced helical acquisition showing degraded
// live previews (gantry spinning), while the full reconstruction runs in the background.
// After the acquisition, wait for the reconstruction to resolve (PREVIEW stays up), then
// reveal the fully computed slices, store, and breathe-normal.
async function scanGroupExposure(g, i, alive, fired = () => {}) {
  resetToGroupStart(g);                        // couch waits AT the scan start through the breath hold
  do {
    setHint('G' + (i + 1) + ' · breathe in and hold…'); progress('breath', i, voiceS('pre', g.v?.voice) + 0.7);
    await sleep(sayVoice('pre', g.v?.voice) * 1000); if (!alive()) return null;
    await sleep(700); if (!alive()) return null;
  } while (await held(alive, () => sayVoice('post', g.v?.voice)));
  if (!alive()) return null;
  fired();
  setHint('G' + (i + 1) + ' · acquiring…');
  startGantrySpin(g.rotSpeed);
  Sound.startScan(ctx.S.ct.scanSound, g.rotSpeed);
  // the recon geometry anchors the phantom at the COMMITTED isocentre (patient.z = isoZ,
  // see scanSetup) — hold that for the phantom build only; the visible couch stays put
  const zHold = ctx.S.ct.patient.z;
  ctx.S.ct.patient.z = ctx.S.ct.isoZ;
  const setup = scanSetup(g);
  ctx.S.ct.patient.z = zHold;
  // 1) time-paced acquisition: advance the couch + show cheap degraded previews (PREVIEW
  //    badge up), timed by the physical scan speed — NOT by reconstruction cost. Runs FIRST
  //    and alone so the previews stay smooth even when the full recon is heavy (a heavy
  //    browser recon would otherwise starve the animation thread).
  emit('scan', { g, i, s: scanAnimSeconds(g) }); progress('scan', i, scanAnimSeconds(g));
  startPanelTimer(scanAnimSeconds(g));               // gantry panel timer counts down the acquisition
  await animateHelicalScan(g, setup, alive);
  stopPanelTimer();
  Sound.stopScan(); beamOff();                 // acquisition finished; the gantry runs on for the next group
  if (!alive()) { showPreviewBadge(false); return null; }
  progress('done', i);
  // The scan MOTION is done — the patient can breathe normally now, while the computer
  // reconstructs in the background (the slices view is withheld until processing completes).
  if (!vendorIface()) resetToIsocentre();      // a vendor console leaves the couch where the scan ended
  sayVoice('post', g.v?.voice);
  // 2) THEN the full-quality reconstruction resolves the images — the PREVIEW badge stays up
  //    (viewer is still showing the degraded preview) until the resolved slices are ready. A
  //    progress bar under the console tracks the reconstruction.
  setHint('G' + (i + 1) + ' · reconstructing…'); setProgress(0);
  const recon = await reconstructSlices(g, alive,
    (f) => { setHint('G' + (i + 1) + ' · reconstructing… ' + Math.round(f * 100) + '%'); setProgress(f); emit('recon', { g, i, f }); }, null, setup);
  setProgress(null);
  if (!alive() || !recon) { showPreviewBadge(false); return null; }
  // reveal the fully resolved final slice (clears the PREVIEW badge)
  drawScanPreview(recon.slices[recon.slices.length - 1].mu,
    { gridN: recon.gridN, fovMM: recon.fovMM, muWater: recon.muWater }, recon.slices.length - 1, recon.slices.length, false);
  const entry = storeScan(g, i, recon);
  emit('stored', { entry, g, i });
  return entry;
}

// Step the couch (bed + patient) to a table position (mm inferior) as its slice is acquired.
function moveCouchTo(d) {
  const three = ctx.three, S = ctx.S;
  S.ct.patient.z = tablePosToPatientZ(d);              // patient + couch step together
  S.ct.tablePos = d;
  three.handGroup.position.z = S.ct.patient.z; couch.position.z = S.ct.patient.z;
  updateCTReadouts();
}

// Paint the just-reconstructed transverse slice into the DR image viewer (#film), so
// the operator watches the images build during the scan (like the scout stitch). Uses
// the axial viewer's window; the render loop leaves #film alone while scanning.
function drawScanPreview(mu, meta, si, count, preview) {
  const f = ctx.$('film'); if (!f) return;
  const N = meta.gridN, muW = meta.muWater, v = ctx.S.ct.viewer;
  if (f.width !== N || f.height !== N) { f.width = N; f.height = N; }
  const g = f.getContext('2d'), im = g.createImageData(N, N), d8 = im.data;
  for (let iy = 0; iy < N; iy++) { const sy = N - 1 - iy;
    for (let ix = 0; ix < N; ix++) {
      const o = (iy * N + ix) * 4, m = mu[sy * N + ix];       // NaN = outside the reconstructed disc → black
      const val = Number.isNaN(m) ? 0 : Math.round(255 * huToGray(1000 * (m - muW) / muW, v.wl, v.ww));
      d8[o] = d8[o + 1] = d8[o + 2] = val; d8[o + 3] = 255;
    } }
  g.putImageData(im, 0, 0);
  const noexp = ctx.$('noexp'); if (noexp) noexp.style.display = 'none';
  const prog = ctx.$('prog'); if (prog) prog.style.width = Math.round((si + 1) / count * 100) + '%';
  showPreviewBadge(!!preview);   // yellow PREVIEW badge while the image is a degraded preview
}
// Toggle the yellow "PREVIEW" badge in the IMAGE/VIEWER monitor.
function showPreviewBadge(on) { const b = ctx.$('previewBadge'); if (b) b.classList.toggle('show', on); }

// The rotor lives in the gantry shell (the cavity behind the bore window), so it is always
// there to see through the window; a scan only sets it turning and lights the tube's port.
// It takes a few seconds to come up to speed, so it is set going while the couch moves and the patient is
// told to breathe in (gantryUp), and it runs down again when the scan is over.
const SPIN_UP_S = 5, SPIN_DOWN_S = 6;
let spinV = 0, spinTo = 0, spinA = 0, spinEnd = 0;       // turns per second: now, wanted, and the change per second; and when it is there
function gantryUp(rotSpeed, secs = SPIN_UP_S) {
  const to = 1 / Math.max(0.2, rotSpeed); if (spinTo === to) return;
  if (spinTo) secs *= Math.abs(to - spinV) / Math.max(to, spinV);                               // running already: only as long as the change takes
  secs = Math.max(0.7, Math.min(SPIN_UP_S, secs)); spinTo = to; spinA = Math.abs(to - spinV) / secs; spinEnd = performance.now() + secs * 1000; Sound.ct.gantry(rotSpeed, secs); turn();
}
let spinOn = false;                                      // the console stops it itself (Stop Rotate)
function gantryDown() { if (!spinTo) return; spinTo = 0; spinA = spinV / SPIN_DOWN_S; Sound.ct.gantryStop(SPIN_DOWN_S); }
function beamOff() { if (setRotorBeam) setRotorBeam(false); room?.xray(false); emit('xray', false); }
function startGantrySpin(rotSpeed) {
  if (setRotorBeam) setRotorBeam(true);
  room?.xray(true); emit('xray', true); gantryUp(rotSpeed, 1);
}
function turn() {
  if (spinRAF || !gantrySpin) return;
  let last = performance.now();
  const step = () => {
    const now = performance.now(), dt = Math.min(0.1, (now - last) / 1000); last = now;
    spinV += Math.sign(spinTo - spinV) * Math.min(Math.abs(spinTo - spinV), spinA * dt); if (!spinTo && spinV < 0.004) { spinV = 0; spinRAF = null; return; }
    if (gantrySpin) gantrySpin.rotation.z -= 2 * Math.PI * spinV * dt;
    spinRAF = requestAnimationFrame(step);
  };
  spinRAF = requestAnimationFrame(step);
}
function stopGantrySpin() {
  if (!spinOn) gantryDown(); beamOff();
}

// ---- filtered back-projection ----
// For each transverse slice we compute a parallel-beam sinogram of line integrals
// ∫μ ds (bone + soft + marrow at the beam's effective energy, with quantum noise
// scaled by mA/slice/rotation), Ram-Lak filter each view, and back-project into a
// circular FOV grid. The result approximates μ(x,y); stored as-is and converted to
// Hounsfield units at display time.

// Box–Muller normal deviate (fine for a browser sim; not used in workflow scripts).
function gaussian() {
  let u = 0, v = 0;
  while (u === 0) u = Math.random();
  while (v === 0) v = Math.random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

// Discrete reconstruction kernel, indexed n = -(N-1)..(N-1) at channel spacing ds.
// Ram-Lak (pure ramp) for the quick preview detector; Shepp-Logan (apodized ramp,
// the clinical "standard" algorithm) for the realistic detector, where a pure ramp
// at 0.625 mm pitch would amplify quantum noise into salt-and-pepper.
function buildKernel(ds, N, shepp) {
  const h = new Float32Array(2 * N - 1);
  for (let n = -(N - 1); n <= N - 1; n++) {
    let v;
    if (shepp) v = -2 / (Math.PI * Math.PI * ds * ds * (4 * n * n - 1));
    else if (n === 0) v = 1 / (4 * ds * ds);
    else if (n % 2 === 0) v = 0;
    else v = -1 / (Math.PI * Math.PI * n * n * ds * ds);
    h[n + (N - 1)] = v;
  }
  return h;
}

// Cone-beam z-divergence. The X-ray source is a point and the detector has multiple rows, so the
// rays fan out in z (the "cone"). A ray belonging to reconstructed slice z0 is therefore TILTED in
// z: it passes through z0 near isocentre but sweeps to z0 ± tanγ·(distance from iso) across the
// field. A dense object OFF the z0 plane is thus crossed by the tilted rays and streaks into slice
// z0 — strongest at the periphery (larger lever arm) and growing with the cone angle γ, where
// tanγ = (beam collimation / 2) / SAD. This is the physical cause of cross-slice metal artifacts.
// Returns cone rays as {k = z-slope, w = weight}; a single untilted ray (nSub=1 or no collimation)
// collapses to the old single-slice (SSCT) geometry. A z-uniform object leaves every ray's
// transmission unchanged, so HU and uniform regions are unaffected.
const ONE_RAY = [{ k: 0, dz: 0, w: 1 }];
const CT_SAD = 57.0;                 // source–axis distance, world units (570 mm)
// Each detector row contributes both a z-OFFSET (across the reconstructed slice thickness →
// partial-volume z-averaging) and a z-TILT (the cone divergence → cross-slice bleed). thkU sets
// the slice thickness; collimU (beam collimation) sets the cone angle. Returns rays {k, dz, w}.
function coneProfile(collimU, thkU, nSub) {
  const halfThk = thkU > 0 ? thkU / 2 : 0;                 // reconstructed slice half-thickness
  const tanG = collimU > 0 ? (collimU / 2) / CT_SAD : 0;   // cone half-angle tangent
  if (!(nSub > 1) || (halfThk === 0 && tanG === 0)) return ONE_RAY;
  const prof = []; let sum = 0;
  for (let i = 0; i < nSub; i++) {
    const zrow = -1 + 2 * i / (nSub - 1);                  // normalised detector row ∈ [-1, 1]
    const k = zrow * tanG;                                 // z-slope (cone tilt → cross-slice bleed)
    const dz = zrow * halfThk;                             // z-offset (slice thickness → partial volume)
    const w = Math.exp(-(zrow * 1.5) * (zrow * 1.5) / 2);  // beam profile across the collimation
    prof.push({ k, dz, w }); sum += w;
  }
  for (const s of prof) s.w /= sum;
  return prof;
}

// Forward-project one slice at world plane z = z0 → sinogram [angle][detector].
// cone (z-divergent rays) integrates the cone beam; omit for a single untilted ray.
function projectSlice(phantom, z0, mu, photons0, geo, cone) {
  // Rays fan out from the SFOV centre (the isocentre), NOT the DFOV centre — the measured field is
  // always centred on the rotation axis. An off-centre DFOV is handled purely in back-projection.
  const cx = (geo.sx != null ? geo.sx : geo.cx), cy = (geo.sy != null ? geo.sy : geo.cy);
  const RR = geo.rayR, ds = geo.ds, nDet = geo.m.nDet, nAng = geo.m.nAngles;
  const halfDet = (nDet - 1) / 2, tc = Math.cos(geo.tilt || 0), ts = Math.sin(geo.tilt || 0);   // a tilted gantry: the plane turned about the bore's cross axis
  const sino = new Float32Array(nAng * nDet);
  const poly = mu.voxel && mu.muMat;             // polyenergetic (beam-hardening) path for voxel models
  const muMat = poly ? mu.muMat : null, binW = poly ? mu.bins : null;
  const nb = poly ? binW.length : 0, nmat = poly ? muMat.length : 0, bhc = poly ? mu.bhc : null;
  const hid = poly ? new Int32Array(nmat) : null, hln = poly ? new Float64Array(nmat) : null;
  const cn = (cone && cone.length) ? cone : ONE_RAY;        // cone rays (z-divergent) integrated per detector sample
  const ncn = cn.length;
  for (let a = 0; a < nAng; a++) {
    const th = a * Math.PI / nAng, ct = Math.cos(th), st = Math.sin(th);
    const base = a * nDet;
    for (let k = 0; k < nDet; k++) {
      const r = (k - halfDet) * ds;
      // ray: origin at t = -rayR along the integration axis e_t = (-sin, cos); offset r along e_r = (cos, sin)
      const ox = cx + r * ct + RR * st, oy = cy + r * st - RR * ct;   // origin (x,y)
      // Integrate TRANSMISSION over the cone's rays: the detector sums photons over its z-rows, so
      // Tr = Σ w·exp(−∫μ) across the tilted rays (average T, not p). Each ray tilts in z by slope k,
      // centred on z0 at isocentre (t = RR), so it sweeps off-plane material near the periphery.
      // Averaging pre-log is what makes a sliver of metal on a tilted ray darken it → genuine
      // cross-slice streak bleed that grows with radius and cone angle.
      let Tr = 0;
      for (let ci = 0; ci < ncn; ci++) {
        const kz = cn[ci].k;
        const o = ts ? [ox, ISO_Y + (oy - ISO_Y) * tc, z0 + cn[ci].dz - kz * RR + (oy - ISO_Y) * ts] : [ox, oy, z0 + cn[ci].dz - kz * RR];   // slice-thickness offset + cone tilt centred on z0 at iso
        const d = ts ? [-st, ct * tc, kz + ct * ts] : [-st, ct, kz];                        // z-divergent ray direction
        let Ts;
        if (poly) {
          // beam-hardened transmission: integrate over the spectrum (non-linear in path × μ)
          const L = phantom.trace(o, d, 2 * RR);
          let nh = 0; for (let m = 1; m < nmat; m++) { const lm = L[m]; if (lm) { hid[nh] = m; hln[nh] = lm; nh++; } }
          let T = 0;
          for (let b = 0; b < nb; b++) { let e = 0; for (let j = 0; j < nh; j++) e += muMat[hid[j]][b] * hln[j]; T += binW[b] * Math.exp(-e); }
          Ts = T;
        } else if (mu.voxel) {
          const L = phantom.trace(o, d, 2 * RR), arr = mu.arr; let pp = 0; for (let m = 1; m < arr.length; m++) { const lm = L[m]; if (lm) pp += arr[m] * lm; }
          Ts = Math.exp(-pp);
        } else {
          const { bone, soft, marrow } = phantom.trace(o, d, 2 * RR); Ts = Math.exp(-(mu.soft * soft + mu.bone * bone + mu.marrow * marrow));
        }
        Tr += cn[ci].w * Ts;
      }
      let p = -Math.log(Math.max(Tr, 1e-300));
      if (photons0 > 0) {                       // detector-domain quantum + electronic noise, with saturation clipping
        // Two different limits, which used to be one number. ELECTRONIC NOISE is a fixed number of
        // quanta per sample — it does not grow with the tube output. It was photons0 x e^-SAT_P,
        // so every mAs added raised it too: on a 40 cm abdomen the lateral rays stayed
        // electronics-limited and a quarter of the mAs raised the image noise only 1.4x. The
        // DYNAMIC-RANGE limit is relative — a detector's range is set against its own air signal —
        // so the clip stays at e^-SAT_P of the unattenuated beam, which is what shapes the
        // photon-starvation streaks behind metal (unchanged by this).
        p = detectedIntegral(photons0, Tr, geo.m.elecFloor ?? ELEC_FLOOR, gaussian);
      }
      if (bhc) p = bhc(p);                       // water beam-hardening correction (soft tissue linearised)
      sino[base + k] = p;
    }
  }
  return sino;
}

/* One detector sample: expected photons photons0 x Tr, Poisson (Normal at these counts) quantum
   noise plus a FIXED electronic noise sigE (quanta), clipped at the readout's dynamic range
   e^-SAT_P of the unattenuated beam. Returns the measured line integral. (See projectSlice for
   why the two limits are separate.) */
export function detectedIntegral(photons0, Tr, sigE, randn = gaussian) {
  const Nclip = photons0 * Math.exp(-SAT_P);
  const Nexp = photons0 * Tr;
  let Nd = Nexp + Math.sqrt(Nexp + sigE * sigE) * randn();
  if (Nd < Nclip) Nd = Nclip;
  const p = -Math.log(Nd / photons0);
  return p < 0 ? 0 : p;
}
export { SAT_P, ELEC_FLOOR };

// Sinogram band-limiting from the finite X-ray source + detector aperture. Our recon rays are
// infinitely thin ideal samples, so metal edges are razor-sharp and the ramp filter amplifies
// them to the sampling Nyquist, backprojecting into a rigid streak crosshatch that real scanners
// never show. Two physical apertures band-limit a real acquisition; we restore both:
//
//   • RADIAL (channel axis) — the detector element integrates over a finite channel width and
//     the focal spot has finite size in-plane. Softens each streak's width. (APERTURE_SIGMA)
//   • AZIMUTHAL (view axis) — the tube fires continuously while the gantry rotates, so each
//     "view" integrates over a small rotation increment, and the focal spot has azimuthal
//     extent. This smears each streak across a RANGE of angles, so a sharp backprojected line
//     becomes a soft fan — turning the discrete crosshatch into the feathery, pointed "sun-ray"
//     streaks characteristic of real metal artifacts. (AZIMUTH_SIGMA)
//
// The blurs are low-frequency-preserving, so the broad inter-metal dark bands stay intact and
// there is no meaningful resolution loss (σ ≈ detector element size at iso).
const APERTURE_SIGMA = 1.0;                  // radial aperture, in channels
const AZIMUTH_SIGMA  = 1.6;                  // azimuthal aperture, in views (feathers streaks)

function gaussWeights(sigma) {
  const rad = Math.max(1, Math.ceil(3 * sigma));
  const w = new Float64Array(2 * rad + 1); let sum = 0;
  for (let n = -rad; n <= rad; n++) { const v = Math.exp(-(n * n) / (2 * sigma * sigma)); w[n + rad] = v; sum += v; }
  for (let i = 0; i < w.length; i++) w[i] /= sum;
  return { w, rad };
}
// Blur the sinogram along the channel axis (radial detector/focal-spot aperture).
function apertureBlur(sino, m) {
  if (APERTURE_SIGMA <= 0) return sino;
  const { w, rad } = gaussWeights(APERTURE_SIGMA);
  const N = m.nDet, out = new Float32Array(sino.length);
  for (let a = 0; a < m.nAngles; a++) {
    const base = a * N;
    for (let k = 0; k < N; k++) {
      let acc = 0;
      for (let n = -rad; n <= rad; n++) { let kk = k + n; if (kk < 0) kk = 0; else if (kk >= N) kk = N - 1; acc += sino[base + kk] * w[n + rad]; }
      out[base + k] = acc;
    }
  }
  return out;
}
// Blur the sinogram along the view axis (azimuthal source/rotation aperture) → feathery fans.
function azimuthalBlur(sino, m) {
  if (AZIMUTH_SIGMA <= 0) return sino;
  const { w, rad } = gaussWeights(AZIMUTH_SIGMA);
  const N = m.nDet, A = m.nAngles, out = new Float32Array(sino.length);
  for (let a = 0; a < A; a++) {
    for (let k = 0; k < N; k++) {
      let acc = 0;
      for (let n = -rad; n <= rad; n++) { let aa = a + n; if (aa < 0) aa = 0; else if (aa >= A) aa = A - 1; acc += sino[aa * N + k] * w[n + rad]; }
      out[a * N + k] = acc;
    }
  }
  return out;
}
// Both apertures, applied before the ramp filter.
function sinoBlur(sino, m) { return azimuthalBlur(apertureBlur(sino, m), m); }

// Convolve each projection view with the ramp filter.
function filterSino(sino, h, ds, m) {
  const N = m.nDet, out = new Float32Array(m.nAngles * N);
  for (let a = 0; a < m.nAngles; a++) {
    const base = a * N;
    for (let k = 0; k < N; k++) {
      let acc = 0;
      for (let kp = 0; kp < N; kp++) acc += sino[base + kp] * h[(k - kp) + (N - 1)];
      out[base + k] = acc * ds;
    }
  }
  return out;
}

// Back-project the filtered sinogram into the reconstruction grid (μ map, cm^-1).
function backproject(q, geo) {
  const N = geo.m.gridN, R = geo.R, ds = geo.ds, nDet = geo.m.nDet, nAng = geo.m.nAngles;
  const halfDet = (nDet - 1) / 2;
  const img = new Float32Array(N * N);
  const px2world = (i) => (-R + (i + 0.5) * (2 * R / N));   // pixel centre → offset from the DFOV centre
  // The reconstructed image is a CIRCLE, not a masked square. A pixel is reconstructed only where it
  // sits inside BOTH: the DFOV disc (radius R, centred on the DFOV centre) AND the SFOV (radius rayR,
  // centred on the ISOCENTRE — the measured field). ocx/ocy = the DFOV-centre offset from the
  // isocentre, so an off-centre (General Electrons) DFOV that pokes past the SFOV shows black there — that anatomy
  // was never scanned, so the recon literally has no data for it. Pixels outside are marked NaN and
  // every consumer renders no-data as black. (Rays still integrate the full SFOV → no cupping.)
  const dfovR2 = R * R, sfovR2 = geo.rayR * geo.rayR, ocx = geo.ocx || 0, ocy = geo.ocy || 0;
  for (let a = 0; a < nAng; a++) {
    const th = a * Math.PI / nAng, ct = Math.cos(th), st = Math.sin(th), base = a * nDet;
    for (let iy = 0; iy < N; iy++) {
      const gy = px2world(iy), rowo = iy * N, wyi = gy + ocy;
      for (let ix = 0; ix < N; ix++) {
        const gx = px2world(ix);
        if (gx * gx + gy * gy > dfovR2) continue;              // outside the DFOV disc
        const wxi = gx + ocx;
        if (wxi * wxi + wyi * wyi > sfovR2) continue;          // outside the measured SFOV (isocentre-centred)
        const kf = (wxi * ct + wyi * st) / ds + halfDet;       // detector coord is relative to the isocentre
        const k0 = Math.floor(kf);
        if (k0 < 0 || k0 >= nDet - 1) continue;
        const f = kf - k0;
        img[rowo + ix] += q[base + k0] * (1 - f) + q[base + k0 + 1] * f;
      }
    }
  }
  const scale = Math.PI / nAng;
  for (let iy = 0; iy < N; iy++) {
    const gy = px2world(iy), rowo = iy * N, wyi = gy + ocy;
    for (let ix = 0; ix < N; ix++) {
      const gx = px2world(ix), wxi = gx + ocx;
      const inFov = (gx * gx + gy * gy <= dfovR2) && (wxi * wxi + wyi * wyi <= sfovR2);
      img[rowo + ix] = inFov ? img[rowo + ix] * scale : NaN;   // outside DFOV∩SFOV = not reconstructed
    }
  }
  return img;
}

// Shared geometry/material/position setup for a group's reconstruction — computed once
// and reused by both the live preview and the full-quality recon so they sweep the same
// anatomy. slice table positions are landmark-relative (scanStart + box fraction · length)
// so the recon reconstructs exactly the anatomy the box selects on the scout.
// Water beam-hardening correction: build C(p_poly) → p_mono so a pure-water path is
// linearised (removes cupping for soft tissue). Bone and especially METAL have a very
// different spectral response, so C mis-corrects them → the projections are inconsistent
// and FBP throws the characteristic dark bands + streaks between dense objects. This is
// the same "water correction" a real scanner applies, and why real CT shows metal
// artifacts but not soft-tissue cupping.
function buildWaterBHC(binW, muWbins, muWeff) {
  const n = 320, Lmax = 60;                      // up to 60 cm of water (a large body)
  const xs = new Float64Array(n), ys = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const L = Lmax * i / (n - 1);
    let T = 0; for (let b = 0; b < binW.length; b++) T += binW[b] * Math.exp(-muWbins[b] * L);
    xs[i] = -Math.log(Math.max(T, 1e-300));      // measured (hardened) integral for water path L
    ys[i] = muWeff * L;                          // ideal monochromatic integral
  }
  const slope = (ys[n - 1] - ys[n - 2]) / Math.max(xs[n - 1] - xs[n - 2], 1e-9);
  return (p) => {
    if (p <= xs[0]) return Math.max(0, p);
    if (p >= xs[n - 1]) return ys[n - 1] + slope * (p - xs[n - 1]);   // extrapolate (bone/metal)
    let lo = 0, hi = n - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (xs[m] <= p) lo = m; else hi = m; }
    const t = (p - xs[lo]) / (xs[hi] - xs[lo]); return ys[lo] + t * (ys[hi] - ys[lo]);
  };
}

/* Couch speed (mm/s) = table travel per rotation / rotation time (0 for an axial group). */
export function couchSpeedMMps(g) {
  return tableSpeedOf(g) / Math.max(g.rotSpeed, 1e-6);
}
/* When slice i is acquired, in seconds since the injection started.
   Distance is measured from the FIRST slice in acquisition order, so a caudocranial scan
   times correctly too (|z - z0| rather than a signed offset). With the couch still (an axial
   rotation) every slice is taken in the same rotation, at the group's start. */
export function sliceTime(g, positions, i, t0) {
  const v = couchSpeedMMps(g);
  return v > 0 ? t0 + Math.abs(positions[i] - positions[0]) / v : t0;
}

function scanSetup(g) {
  // dual energy is shown as one energy, 70 keV: nothing left in the beam to harden
  const spec = g.v?.gsi ? { bins: [{ E: 70, w: 1 }], meanE: 70 } : Spectrum.make(g.kv), bins = spec.bins, effE = spec.meanE;
  const phantom = ctx.buildPhantom();            // built at the committed table position (patient.z = isoZ)
  const voxel = !!phantom.voxel;                 // chest (voxel/BodyMaterials) vs hand (analytic)
  const muWeff = BodyMaterials.muWater(effE);
  // Voxel subjects use a POLYENERGETIC forward projection (integrate transmission over the
  // spectrum) + the water beam-hardening correction, so beam hardening emerges. The
  // analytic hand stays monochromatic (no metal, keep its old calibration). `arr` is the
  // monochromatic table still sent to the GPU backend.
  const binW = bins.map(b => b.w);
  const muWbins = voxel ? bins.map(b => BodyMaterials.muWater(b.E)) : null;
  const mu = voxel
    ? { voxel: true, arr: muAtEnergy(effE), bins: binW, muMat: muOverBins(bins), muWbins, muWeff,
        bhc: buildWaterBHC(binW, muWbins, muWeff) }
    : { soft: Materials.mu('soft', effE), bone: Materials.mu('bone', effE), marrow: Materials.mu('marrow', effE) };
  const muW = voxel ? muWeff : mu.soft;          // HU reference (water for voxel, soft for hand)
  const vol = g.v && !g.monitor ? Con.volumeFor(g.recons, g.sfovMM) : null;
  const fovMM = vol ? vol.fov : groupDFOV(g);     // DFOV = scan box diameter
  // Off-centre DFOV targeting — the reconstruction disc centres on the planned scan centre, which
  // each vendor expresses differently:
  //   General Electrons    → the box is dragged off-centre; its position IS the DFOV offset (couch never moves).
  //   Cannon → the box is locked; the reposition offset that hasn't been realised by a table move
  //           (target − committed) is applied as the recon-FOV offset.
  // (+x = patient-right, +y = anterior; a posterior/right centre reads P/R.)
  const doff = vol ? { ml: vol.rl, ap: -vol.ap } : dfovOffsetMM(g);
  const cx = doff.ml / MM_PER_UNIT;
  const cy = ISO_Y - doff.ap / MM_PER_UNIT;
  if (vol) {
    const a = Con.acquisition(Con.finest(g.v, g.recons)), dws = g.autoMA?.auto ? groupDw(g) : null, ph = phantomFor(g.sfovMM), lo = Math.min(...a.positions), hi = Math.max(...a.positions);
    const dwAt = (p) => { const x = clampV((p - lo) / Math.max(hi - lo, 1e-6) * dws.length - 0.5, 0, dws.length - 1), i = Math.floor(x), j = Math.min(dws.length - 1, i + 1); return dws[i] + (dws[j] - dws[i]) * (x - i); };
    const mas = dws && dws.length ? a.positions.map((p) => Con.autoMA(g.autoMA, dwAt(p), ph)) : null, mean = mas ? mas.reduce((q, m) => q + m, 0) / mas.length : 1;
    return { effE, phantom, voxel, mu, muW, fovMM, cx, cy, sfovMM: g.sfovMM, positions: a.positions, count: a.positions.length, times: a.times, couch: a.couch, total: a.total, perPass: a.perPass, tilt: (g.v.tilt || 0) * Math.PI / 180, maF: mas && mas.map((m) => m / mean) };
  }
  const off = scanStartMM();
  const startMM = off + g.box.top * ctx.S.ct.scanLen, endMM = off + g.box.bot * ctx.S.ct.scanLen, span = endMM - startMM;
  const count = Math.max(1, Math.min(MAX_SLICES, groupImages(g)));   // one slice per planned image
  const positions = [];
  for (let i = 0; i < count; i++) positions.push(count > 1 ? startMM + span * i / (count - 1) : startMM + span / 2);
  return { effE, phantom, voxel, mu, muW, fovMM, cx, cy, sfovMM: g.sfovMM || 500, positions, count };
}
// Detected photons per sinogram sample for a given geometry. The quick detector is the
// noise reference; more views split the same tube output into smaller buckets. The
// realistic detector's finer channels pair with its apodized (Shepp-Logan) kernel.
// Tube fluence rises ~kVp² at fixed mAs, so higher kVp delivers more photons → fewer
// photon-starved (metal) rays. Together with the harder spectrum (less beam hardening +
// better metal penetration, handled in scanSetup), this reproduces the clinical result
// that raising kVp reduces metal artifacts.
/* Photons per reconstructed slice. They scale with the EFFECTIVE mAs — mA x rotation time /
   pitch — the same quantity CTDIvol is built from (core/ctDose.js), so the noise and the dose
   readout can never disagree. Pitch used to be missing here: stretching the helix thinned the
   dose on the console and left the noise untouched. Reference 300 mA x 0.5 s at pitch 1. An
   axial rotation counts as pitch 1, as its CTDIvol does (axialDose). */
export function photonsFor(g, geo) {
  return (geo.m.photonBase || PHOTON_BASE) * (effectiveMAs(g.ma, g.rotSpeed, isAxial(g) || isStep(g) ? 1 : g.pitch) / (300 * 0.5)) * (g.v ? (g.v.rotLen === 'Segment' ? 0.65 : 1) / (g.autoMA?.auto && g.autoMA.smart ? 0.9 : 1) : 1) * (groupBaseThk(g) / 5)
    * Math.pow(g.kv / 120, 2)                              // fluence ∝ kVp² (120 kVp = reference)
    * (DET_MODES.quick.nAngles / geo.m.nAngles);
}

async function reconstructSlices(g, alive, onProgress, onSlice, setup) {
  setup = setup || scanSetup(g);
  const { phantom, voxel, muW, fovMM, sfovMM, positions, count, effE } = setup;
  // Physics features are individually toggleable (Detector window). Each adds recon cost:
  //   beamHardening → polyenergetic projection (× spectral bins); off = monochromatic.
  //   coneBeam      → z-divergent cone rays (× zSub); off = a single untilted ray (SSCT).
  //   focalBlur     → aperture + azimuthal sinogram blur (feathery streaks); off = skipped.
  //   quantumNoise  → photon statistics + saturation clipping; off = noiseless (photons0 = 0).
  const feat = ctx.S.ct.features || {};
  /* A ray without width catches every step of the skull's edge, and the ramp filter turns that into
     speckle all over the brain (37 HU, with no photon noise at all). The vendor console's small-field
     images always get the detector's aperture, on channels fine enough to spare the detail. */
  const fine = !!g.v && Math.min(sfovMM, fovMM) <= 320;
  const bh = !!feat.beamHardening, blurOn = !!feat.focalBlur || fine;
  const mu = bh ? setup.mu : { ...setup.mu, muMat: null, bhc: null };   // strip poly data when beam hardening is off
  // fullRecon off → reconstruct at the coarse PREVIEW detector (real-time, low quality) instead
  // of the selected detector; keeps the scan feeling instant when only a quick look is needed.
  let recMode = feat.fullRecon === false ? (fine ? QUICK_FINE : QUICK_RT) : detMode();
  // the high-resolution scan: twice the matrix, and the finer sampling to fill it
  if (g.v?.hiRes && g.recons[0].matrix === 1024 && positions.length * recMode.gridN < 65536) recMode = recMode.fixedPitch ? { ...recMode, gridN: 1024 } : { ...recMode, nDet: recMode.nDet * 2, nAngles: Math.round(recMode.nAngles * 1.5), gridN: recMode.gridN * 2 };
  const geo = reconGeoM(fovMM, setup.cx || 0, (setup.cy != null ? setup.cy : ISO_Y), recMode, sfovMM); geo.tilt = setup.tilt || 0;
  const photons0 = feat.quantumNoise ? photonsFor(g, geo) : 0;
  const cone = feat.coneBeam ? coneProfile(g.beamColl / MM_PER_UNIT, groupBaseThk(g) / MM_PER_UNIT, geo.m.zSub || 1) : ONE_RAY;
  // Reconstruct the full transverse stack into one contiguous volume so it can be
  // resampled in any plane (axial / coronal / sagittal) for multiplanar recons. Each
  // slice is emitted via onSlice as it completes so the scan shows the images coming
  // up live (the couch advances to that slice's position as it appears).
  const N = geo.m.gridN, nz = positions.length, vol = new Float32Array(nz * N * N);
  const meta = { gridN: N, fovMM, muWater: muW };
  /* ---- when each slice is actually acquired ------------------------------------------
     A CT scan is not an instant. The couch travels at pitch x beam collimation per
     rotation, so a chest-abdomen helical takes 8-12 s end to end and the liver is imaged
     seconds after the lungs — often in a different contrast phase. Imaging every slice at
     one moment is what makes "you scanned too early" invisible, so each slice gets its own
     time and its own concentration table.
     Distance is measured from the FIRST slice in acquisition order, so a caudocranial scan
     times correctly too (|z - z0| rather than a signed offset). */
  const mmPerSec = couchSpeedMMps(g);
  const tOfSlice = (i) => (setup.times ? ctx.S.contrast.scanTime + setup.times[i] : sliceTime(g, positions, i, ctx.S.contrast.scanTime));
  const contrastAt = (t, plain) => ctx.contrastLUT(t, plain);
  if (ctx.S.contrast.on && ctx.S.contrast.timeline) {
    meta.contrast = { tStart: +tOfSlice(0).toFixed(1), tEnd: +tOfSlice(nz - 1).toFixed(1),
                      mmPerSec: +mmPerSec.toFixed(1) };
  }
  // ---- Python GPU engine (voxel subjects): reconstruct in slice batches ----
  let done = false;
  if (voxel && !geo.tilt && ctx.S.ct.backend === 'python' && ctx.S.computeInfo && ctx.compute) {
    try {
      const center = [(phantom.min[0] + phantom.max[0]) / 2, (phantom.min[1] + phantom.max[1]) / 2,
                      (phantom.min[2] + phantom.max[2]) / 2];
      const base = { model: ctx.S.subject, flips: Array.from(phantom.flip, Boolean), center,
                     cx: geo.cx, cy: geo.cy, ocx: geo.ocx, ocy: geo.ocy, nDet: geo.m.nDet, nAngles: geo.m.nAngles, gridN: N,
                     ds: geo.ds, rayR: geo.rayR, dfovR: geo.R,
                     kernel: geo.m.fixedPitch ? 'shepp' : 'ramlak',
                     rot: phantom.rot ? Array.from(phantom.rot) : null,
                     muArr: Array.from(mu.arr), photons0,
                     // cone rays: [k = z-slope (cone tilt), dz = z-offset (slice thickness), weight]
                     coneRays: cone.map(s => [s.k, s.dz, s.w]),
                     focalBlur: blurOn };
      // polyenergetic beam-hardening data (only when the feature is on → GPU takes the poly path)
      if (bh) { base.binsW = mu.bins; base.muMat = mu.muMat.map(r => Array.from(r));
                base.muWbins = Array.from(mu.muWbins); base.muWeff = mu.muWeff; }
      const BATCH = 4;
      for (let s0 = 0; s0 < nz; s0 += BATCH) {
        if (!alive()) return null;
        const zs = positions.slice(s0, s0 + BATCH).map(d => d / MM_PER_UNIT);
        // One concentration table per batch, at the batch's middle slice. Four slices span
        // ~0.3 s of couch travel at a typical 75 mm/s, which is well inside the timeline's
        // 1 s temporal resolution — so this is not a compromise, it is below the resolution
        // of the data underneath it. Sending a table per slice would be ~96 KB of JSON each.
        const bl = contrastAt(tOfSlice(Math.min(s0 + (zs.length >> 1), nz - 1)), true);
        const batch = await ctx.compute.ctSlices({ ...base, z0List: zs,
          concLUT: bl ? Array.from(bl) : null,
          iodineCol: bl ? BodyMaterials.IODINE_COL : null });
        for (let b = 0; b < zs.length; b++) {
          const si = s0 + b;
          vol.set(batch.subarray(b * N * N, (b + 1) * N * N), si * N * N);
          if (onSlice) onSlice(si, nz, positions[si], vol.subarray(si * N * N, (si + 1) * N * N), meta);
          if (onProgress) onProgress((si + 1) / nz);
          await sleep(0);
        }
      }
      done = true;
    } catch (err) {
      if (phantom.geometryOnly) {   // no browser volume — cannot reconstruct locally
        setBusy(false); stopGantrySpin(); Sound.stopScan();
        setHint('⚠ This model needs the Python GPU backend, which is not reachable.');
        return null;
      }
      console.warn('GPU backend reconstruction failed — falling back to the browser engine', err);
      setHint('Python backend unavailable — reconstructing in the browser…');
    }
  }
  if (!done && !phantom.geometryOnly) {
    const h = buildKernel(geo.ds, geo.m.nDet, geo.m.fixedPitch);
    for (let si = 0; si < nz; si++) {
      if (!alive()) return null;
      const zw = positions[si] / MM_PER_UNIT;    // world plane for this slice (see scoutProjection geometry)
      // This slice's own moment in the bolus — the browser engine can afford a table per
      // slice, so it takes one.
      const sl = contrastAt(tOfSlice(si));
      if (sl) phantom.setContrast(sl, ctx.S.contrast.sVol, CONTRAST_NS);
      const sino = projectSlice(phantom, zw, mu, photons0 * (setup.maF ? setup.maF[si] : 1), geo, cone);
      const q = filterSino(blurOn ? sinoBlur(sino, geo.m) : sino, h, geo.ds, geo.m);
      const img = backproject(q, geo);
      vol.set(img, si * N * N);
      if (onSlice) onSlice(si, nz, positions[si], img, meta);
      if (onProgress) onProgress((si + 1) / nz);
      await sleep(0);                            // yield so the couch + preview repaint between slices
    }
  }
  const slices = positions.map((d, i) => ({ d, mu: vol.subarray(i * N * N, (i + 1) * N * N), t: setup.times ? setup.times[i] : undefined }));
  const n1 = setup.perPass || nz, dz = n1 > 1 ? (positions[n1 - 1] - positions[0]) / (n1 - 1) : groupBaseInterval(g);   // (the volume is one pass over the range)
  return { slices, vol, tilt: setup.tilt || 0, centerX: geo.cx, nz: n1, gridN: N, fovMM, z0: positions[0], dz, centerY: geo.cy, muWater: muW, effE };
}

// ---- image storage ----
function tstamp() { try { return new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }); } catch (_) { return ''; } }

// where a console recon sits in the reconstructed volume, and how it is filtered (nothing, without the console)
function reconTarget(g, r, fovMM) {
  if (!g.v) return { dfov: fovMM, offRL: 0, offAP: 0 };
  const a = g.recons[0]; return { dfov: Math.min(fovMM, r.dfov * 10), offRL: r.rl - a.rl, offAP: r.ap - a.ap, kernel: r.kernel, asir: r.asir, mode: r.mode, slot: r.slot, rl: r.rl, ap: r.ap, matrix: r.matrix, iq: r.iq, film: r.film, ...(g.v.type === 'Cardiac' ? { phase: r.phase ?? 75 } : {}), ...(r.slot > 1 ? Con.reconRange(g.v, r.slot) : {}) };
}
// what a stored recon asks of the reformatter; the Plus modes read a slightly thicker helical slice
const reconPrm = (recon) => ({ thk: Math.max(recon.minThk || 0.625, recon.thk || 5) * (recon.mode === 'Plus' ? 1.2 : 1), interval: recon.interval, algo: recon.algo || 'standard', mar: !!recon.mar, kernel: recon.kernel, asir: recon.asir, fov: recon.dfov, offRL: recon.offRL || 0, offAP: recon.offAP || 0 });
function storeScan(g, i, recon) {
  const S = ctx.S, id = S.ct.nextScanId++;
  const el = acqThkOf(g);                          // detector element = minimum recon thickness
  const entry = {
    id, label: 'Scan ' + id + ' · G' + (i + 1), ts: tstamp(),
    params: { kv: g.kv, ma: g.ma, sliceThk: groupBaseThk(g), pitch: g.pitch, interval: groupBaseInterval(g), rotSpeed: g.rotSpeed, acqThk: el, detRows: g.detRows, beamColl: g.beamColl ,
      scanType: isAxial(g) ? 'axial' : 'helical',
      dose: (() => { const d = doseOf(g); return { ctdiVol: d.ctdiVol, dlp: d.dlp, phantom: d.phantom }; })() },
    gridN: recon.gridN, fovMM: recon.fovMM, muWater: recon.muWater, effE: recon.effE, slices: recon.slices,
    // full volume + geometry for multiplanar resampling
    vol: recon.vol, tilt: recon.tilt || 0, nz: recon.nz, z0: recon.z0, dz: recon.dz, centerY: recon.centerY,
    // Store EVERY planned reconstruction from the group's recon table (plane / thickness /
    // interval / algorithm / MAR / window / sub-range), so each is available to view later.
    // They reformat the one stored transverse volume (like a real MPR workstation).
    recons: groupRecons(g).map((r, k) => ({
      id: k + 1,
      name: rpPlaneLabel(r.plane) + ' · ' + fmtNum(Math.max(r.thk, el)) + ' mm · ' + rpAlgoLabel(r.algo) + (r.mar ? ' · MAR' : ''),
      plane: r.plane, pane: RP_PLANE_PANE[r.plane] || 'axial',
      ...reconTarget(g, r, recon.fovMM),
      thk: Math.max(r.thk, el), interval: r.interval, algo: r.algo, mar: !!r.mar,
      ww: r.ww, wl: r.wl, subTop: r.subTop, subBot: r.subBot, minThk: el,
      // only recon 1 is "computed" up front (it's what the slice viewer shows); the recon page
      // offers to compute + cache the rest, or discard them (see maybeReconComputePrompt).
      computed: k === 0,
    })),
    nextReconId: groupRecons(g).length + 1,
  };
  S.ct.storage.push(entry);
  enforceStorageLimit();
  renderStorage();
  return entry;
}
// Drop the oldest scans once the count exceeds the cap, so stored slice data can't
// grow without bound. Only active when auto-delete is enabled.
function enforceStorageLimit() {
  const S = ctx.S;
  if (!S.ct.autoDelete) return;
  const cap = vendorIface() ? Math.max(S.ct.storeCap, 8) : S.ct.storeCap;
  for (;;) {                                   // (reserved scan data is not counted, or dropped)
    const free = S.ct.storage.filter((s) => !s.reserved); if (free.length <= cap) break;
    const dropped = free[0]; S.ct.storage.splice(S.ct.storage.indexOf(dropped), 1);
    if (S.ct.viewer.scanId === dropped.id) S.ct.viewer.scanId = null;
  }
}

function renderStorage() {
  const el = ctx.$('ctStorageList'); if (!el) return;
  const S = ctx.S;
  const cap = ctx.$('ctCapV'); if (cap) cap.textContent = S.ct.storeCap;
  const chk = ctx.$('ctAutoDel'); if (chk) chk.checked = S.ct.autoDelete;
  if (!S.ct.storage.length && !S.ct.shots.length) { el.innerHTML = '<div class="ctstore-empty">No scans stored yet.</div>'; return; }
  el.innerHTML = S.ct.storage.map(s => {
    const active = !S.ct.viewer.shot && s.id === S.ct.viewer.scanId ? ' active' : '';
    return '<div class="ctstore-row' + active + '" data-id="' + s.id + '">'
      + '<span class="cs-open" data-id="' + s.id + '"><b>' + s.label + '</b><small>' + s.ts + ' · ' + s.slices.length + ' slices · ' + s.params.kv + ' kV ' + s.params.ma + ' mA</small></span>'
      + '<button class="cs-del" data-id="' + s.id + '" title="Delete this scan">✕</button></div>';
  }).join('') + S.ct.shots.map((s) => '<div class="ctstore-row' + (s.id === S.ct.viewer.shot ? ' active' : '') + '" data-id="' + s.id + '"><span class="cs-open" data-id="' + s.id + '"><b>' + s.label + '</b><small>' + s.ts + ' · ' + s.note + '</small></span><button class="cs-del" data-id="' + s.id + '" title="Delete this image">✕</button></div>').join('');
}

// ---- cross-sectional viewer ----
function huToGray(hu, wl, ww) { let t = (hu - (wl - ww / 2)) / ww; return t < 0 ? 0 : t > 1 ? 1 : t; }

// Paint a slice into the viewer canvas: HU-windowed grey, top = +y (dorsal/anterior),
// circular FOV mask (outside the reconstruction circle is black).
function drawSliceToCanvas(cv, scan, sl, wl, ww) {
  const N = scan.gridN, muW = scan.muWater;
  if (cv.width !== N || cv.height !== N) { cv.width = N; cv.height = N; }
  const g = cv.getContext('2d'), im = g.createImageData(N, N), d = im.data;
  for (let iy = 0; iy < N; iy++) {
    const srcY = N - 1 - iy;                     // flip so +world-y is at the top of the image
    for (let ix = 0; ix < N; ix++) {
      const o = (iy * N + ix) * 4;
      const mu = sl.mu[srcY * N + ix];
      // NaN = outside the reconstructed disc (never back-projected) → black. The circular field
      // of view is the shape of the reconstructed data itself, not a mask drawn over a square.
      const val = Number.isNaN(mu) ? 0 : Math.round(255 * huToGray(1000 * (mu - muW) / muW, wl, ww));
      d[o] = d[o + 1] = d[o + 2] = val; d[o + 3] = 255;
    }
  }
  g.putImageData(im, 0, 0);
}

/* ---- the HU region of interest ---- */
// v.roi = { cx, cy, r } in slice-grid pixels, display orientation. It stays where it was put
// while the slices scroll or another scan is chosen, so the same patch can be compared.
const SMALL_ROI_PX = 200;          // below this, an SD is too noisy to compare techniques with
function drawRoi(cv, scan) {
  const roi = ctx.S.ct.viewer.roi; if (!roi) return;
  const g = cv.getContext('2d'), N = scan.gridN;
  g.save();
  g.strokeStyle = '#ffd24a'; g.lineWidth = Math.max(1, N / 256);
  g.beginPath(); g.arc(roi.cx, roi.cy, roi.r, 0, 2 * Math.PI); g.stroke();
  g.restore();
}
function roiInfo(scan, sl) {
  const roi = ctx.S.ct.viewer.roi;
  if (!roi) return '<span class="slroi-hint">drag on the image to measure HU</span>';
  const st = roiStats(sl.mu, scan.gridN, scan.muWater, roi.cx, roi.cy, roi.r);
  if (!st) return '<span class="slroi">ROI outside the reconstruction</span>';
  const pxCm = scan.fovMM / scan.gridN / 10;
  /* A small ROI's SD is noise about the noise. CT noise is spatially correlated (the ramp
     filter sees to that), so a few dozen pixels hold far fewer independent samples than they
     look like — measured: a 50-pixel ROI put a pitch-2 scan level with a pitch-1 scan whose
     noise was really 1.41x lower. Show the count, and say when it is too few to trust. */
  const small = st.n < SMALL_ROI_PX;
  return '<span class="slroi">ROI mean <b>' + (Math.round(st.mean) || 0) + '</b> HU · SD <b>'   // || 0: never print "-0" + st.sd.toFixed(1)
    + '</b> HU · ' + (st.n * pxCm * pxCm).toFixed(2) + ' cm² · ' + st.n + ' px · ' + (Math.round(st.min) || 0) + ' … ' + (Math.round(st.max) || 0) + '</span>'
    + (small ? '<span class="slroi-warn">' + (pxCm > 0.2
        /* On the quick-preview grid (128 px across the DFOV) a pixel can be 2-4 mm, so a circle
           with enough pixels for a stable SD is ~4 cm across and takes in organ boundaries — measured, that dilutes a
           true 1.41x noise ratio to 1.15x. Saying "drag a larger circle" would be bad advice
           there; the real answer is finer pixels. */
        ? 'too few pixels for a stable SD on this coarse preview grid — use the realistic detector to measure noise'
        : 'small ROI — SD unreliable, drag a larger circle') + '</span>' : '');
}
function wireRoi() {
  const cv = ctx.$('ctSliceCanvas'); if (!cv) return;
  let drag = null;
  const at = (e) => { const r = cv.getBoundingClientRect();
    return [(e.clientX - r.left) * cv.width / r.width, (e.clientY - r.top) * cv.height / r.height]; };
  cv.addEventListener('pointerdown', (e) => {
    if (!currentScan() || ctx.S.ct.viewer.shot) return;
    const [x, y] = at(e); drag = { x, y, moved: false };
    try { cv.setPointerCapture(e.pointerId); } catch (_) {}
  });
  cv.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const [x, y] = at(e), r = Math.hypot(x - drag.x, y - drag.y);
    if (r < 2 && !drag.moved) return;
    drag.moved = true;
    ctx.S.ct.viewer.roi = { cx: drag.x, cy: drag.y, r: Math.max(2, r) };
    refreshViewer();
  });
  const end = () => {
    if (drag && !drag.moved) { ctx.S.ct.viewer.roi = null; refreshViewer(); }   // a click clears it
    drag = null;
  };
  cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);
}

function currentScan() {
  const S = ctx.S;
  return S.ct.storage.find(s => s.id === S.ct.viewer.scanId) || S.ct.storage[S.ct.storage.length - 1] || null;
}

function populateScanSelect() {
  const sel = ctx.$('ctScanSel'); if (!sel) return;
  const S = ctx.S, cur = currentScan();
  sel.innerHTML = S.ct.storage.map(s => '<option value="' + s.id + '"' + (cur && s.id === cur.id ? ' selected' : '') + '>' + s.label + '</option>').join('');
  sel.disabled = !S.ct.storage.length;
}

function updateViewerInfo(scan, sl) {
  const el = ctx.$('ctSliceInfo'); if (!el) return;
  const v = ctx.S.ct.viewer;
  if (!scan || !sl) { el.textContent = ''; return; }
  // The four corners are placed by CLASS, not by position in this list: they used to be
  // nth-child rules, so the first measurement line added here pushed the window readout out
  // of its corner and stacked the rest on top of the slice number.
  el.innerHTML =
    '<span class="c-tl">SLICE ' + (v.slice + 1) + ' / ' + scan.slices.length + '</span>' +
    '<span class="c-tr">' + fmtTablePos(sl.d) + ' mm</span>' +
    '<span class="c-bl">DFOV ' + (scan.fovMM / 10).toFixed(1) + ' cm · ' + scan.params.sliceThk + ' mm · ' + scan.params.kv + ' kV</span>' +
    '<span class="c-br">WL ' + Math.round(v.wl) + ' / WW ' + Math.round(v.ww) + ' HU</span>' +
    '<div class="slmeasure">' +
      (scan.params.dose ? '<span>CTDIvol ' + scan.params.dose.ctdiVol.toFixed(1) + ' mGy · DLP ' + Math.round(scan.params.dose.dlp) + ' mGy·cm</span>' : '') +
      roiInfo(scan, sl) +
    '</div>';
}

// Exported: (re)draw the whole viewer for the current scan/slice/window. Called by
// app.js setContent('slices') and by the viewer's own controls.
export function ctRenderViewer() {
  if (!ctx) return;
  const S = ctx.S, v = S.ct.viewer, cv = ctx.$('ctSliceCanvas'); if (!cv) return;
  populateScanSelect();
  const slider = ctx.$('ctSliceSlider'), shot = S.ct.shots.find((s) => s.id === v.shot); ctx.$('ctSlices').classList.toggle('pic', !!shot);
  if (shot) {                              // the slice a tracked scan was triggered from, and its curve
    cv.width = shot.cv.width; cv.height = shot.cv.height; cv.getContext('2d').drawImage(shot.cv, 0, 0);
    if (slider) { slider.max = 0; slider.value = 0; slider.disabled = true; }
    updateViewerInfo(null, null); updateCtHistogram(null, null); return;
  }
  const scan = currentScan();
  if (!scan || !scan.slices.length) {
    cv.width = 128; cv.height = 128;   // placeholder tile ("NO RECONSTRUCTION")
    const g = cv.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, cv.width, cv.height);
    g.fillStyle = '#3a4653'; g.font = '11px "Share Tech Mono",monospace'; g.textAlign = 'center';
    g.fillText('NO RECONSTRUCTION', cv.width / 2, cv.height / 2);
    if (slider) { slider.max = 0; slider.value = 0; slider.disabled = true; }
    updateViewerInfo(null, null);
    return;
  }
  S.ct.viewer.scanId = scan.id;
  v.slice = Math.max(0, Math.min(scan.slices.length - 1, v.slice));
  const sl = scan.slices[v.slice];
  drawSliceToCanvas(cv, scan, sl, v.wl, v.ww);
  drawRoi(cv, scan);
  updateCtHistogram(scan, sl, v.wl, v.ww);
  if (slider) { slider.max = scan.slices.length - 1; slider.value = v.slice; slider.disabled = scan.slices.length < 2; }
  updateViewerInfo(scan, sl);
}

// Slice HU histogram (fixed −1000…2000 axis, matching the sliders) with the current
// window/level ramp overlaid, so the operator sees where the window sits on the data.
function updateCtHistogram(scan, sl, wl, ww) {
  const cv = ctx.$('ctHist'); if (!cv || !ctx.drawHistogram) return;
  if (!ctx.S.showHist || !scan || !sl) { cv.getContext('2d').clearRect(0, 0, cv.width, cv.height); return; }
  const N = scan.gridN, muW = scan.muWater;
  const HLO = -1000, HHI = 2000, span = HHI - HLO, hist = new Uint32Array(256);
  for (let iy = 0; iy < N; iy++) for (let ix = 0; ix < N; ix++) {
    const mu = sl.mu[iy * N + ix]; if (Number.isNaN(mu)) continue;   // outside the reconstructed disc
    const hu = 1000 * (mu - muW) / muW;
    let b = Math.round((hu - HLO) / span * 255); hist[b < 0 ? 0 : b > 255 ? 255 : b]++;
  }
  const lo = wl - ww / 2;
  ctx.drawHistogram(cv, hist, t => { const hu = HLO + t * span; return (hu - lo) / ww; }, ['-1000', '500 HU', '2000']);
}
// Light redraw (slice/window changed but not the scan list) — same as full render here.
function refreshViewer() { ctRenderViewer(); }

// ==================== Phase 3/4: multiplanar reconstruction ====================
// Each stored scan keeps its full transverse VOLUME (scan.vol, nz × N × N). A recon
// resamples that volume in a chosen plane (axial / coronal / sagittal), cropped to a
// DFOV around an R/L + A/P offset, at a slice thickness (slab) and interval, with a
// processing algorithm (standard / edge / blur / MIP / MinIP) and optional metal-
// artifact reduction. The Recons tab lists a scan's recons, edits them via a popup,
// and shows the selected recon with a scroll slider + a localizer (a line at the
// current slice on an orthogonal reference, angled to the plane, with a slice-order arrow).
const RECON_ALGOS = [['standard', 'Standard'], ['edge', 'Edge'], ['blur', 'Blur'], ['mip', 'MIP'], ['minip', 'MinIP']];

// Trilinear sample of the volume at world (x mm, y mm relative to ISO_Y, inferior d mm).
// Returns NaN outside the acquired volume.
function sampleVol(scan, xmm, yrel, dmm) {
  if (scan.tilt) {                                    // slices taken on a tilt: where this point lies in them
    const off = (scan.centerY - ISO_Y) * MM_PER_UNIT, y = yrel + off;
    return sampleRaw(scan, xmm, y / Math.cos(scan.tilt) - off, dmm - y * Math.tan(scan.tilt));
  }
  return sampleRaw(scan, xmm, yrel, dmm);
}
function sampleRaw(scan, xmm, yrel, dmm) {
  const N = scan.gridN, nz = scan.nz, p = scan.fovMM / N;
  const fx = xmm / p + (N - 1) / 2, fy = yrel / p + (N - 1) / 2, fz = (dmm - scan.z0) / scan.dz;
  if (fx < -0.5 || fx > N - 0.5 || fy < -0.5 || fy > N - 0.5 || fz < -0.5 || fz > nz - 0.5) return NaN;
  const cx = clampV(fx, 0, N - 1.0001), cy = clampV(fy, 0, N - 1.0001), cz = clampV(fz, 0, nz - 1.0001);
  const x0 = Math.floor(cx), y0 = Math.floor(cy), z0 = Math.floor(cz), tx = cx - x0, ty = cy - y0, tz = cz - z0;
  const v = scan.vol, NN = N * N;
  const at = (z, y, x) => v[z * NN + y * N + x];
  const c00 = at(z0, y0, x0) * (1 - tx) + at(z0, y0, x0 + 1) * tx;
  const c01 = at(z0, y0 + 1, x0) * (1 - tx) + at(z0, y0 + 1, x0 + 1) * tx;
  const c10 = at(z0 + 1, y0, x0) * (1 - tx) + at(z0 + 1, y0, x0 + 1) * tx;
  const c11 = at(z0 + 1, y0 + 1, x0) * (1 - tx) + at(z0 + 1, y0 + 1, x0 + 1) * tx;
  const c0 = c00 * (1 - ty) + c01 * ty, c1 = c10 * (1 - ty) + c11 * ty;
  return c0 * (1 - tz) + c1 * tz;
}
// Combine a slab of ns samples stepping along one axis through a point, per algorithm.
function slab(scan, axis, x, yrel, d, ns, step, algo) {
  let acc = algo === 'mip' ? -Infinity : algo === 'minip' ? Infinity : 0, cnt = 0;
  for (let j = 0; j < ns; j++) {
    const o = (j - (ns - 1) / 2) * step;
    const v = axis === 'z' ? sampleRaw(scan, x, yrel, d + o) : axis === 'y' ? sampleVol(scan, x, yrel + o, d) : sampleVol(scan, x + o, yrel, d);
    if (isNaN(v)) continue;
    if (algo === 'mip') acc = Math.max(acc, v); else if (algo === 'minip') acc = Math.min(acc, v); else { acc += v; cnt++; }
  }
  if (algo === 'mip') return acc === -Infinity ? NaN : acc;
  if (algo === 'minip') return acc === Infinity ? NaN : acc;
  return cnt ? acc / cnt : NaN;                     // no reconstructed samples in the slab → no data
}
// Shared volume geometry for the linked MPR grid: in-plane pixel size, the z-extent,
// and the isotropic vertical pixel count for the coronal/sagittal (x/y-z) reformats.
function mprGeom(scan) {
  // Canonical z-range regardless of SCAN DIRECTION: a scan planned inferior→superior stores
  // DESCENDING positions (negative dz) — naive z0/zExt then flips the coronal / sagittal
  // reformats upside down (and collapses their height). Use the sorted [zLo, zHi] instead,
  // so the vertical axis always runs superior (top) → inferior (bottom).
  const N = scan.gridN, p = scan.fovMM / N;
  const zEnd = scan.z0 + (scan.nz - 1) * scan.dz;
  const zLo = Math.min(scan.z0, zEnd), zHi = Math.max(scan.z0, zEnd);
  const zExt = Math.max(Math.abs(scan.dz), zHi - zLo);
  const zh = clampV(Math.round(N * zExt / scan.fovMM), 16, 512), psz = zExt / zh;
  return { N, p, zExt, zh, psz, fov: scan.fovMM, z0: zLo };
}
// Reformat one linked-MPR pane at the current cross-reference position → {data,w,h}.
// axial = x-y at z; coronal = x-z at y; sagittal = y-z at x (anterior left); oblique =
// a true arbitrary plane sampled from its {u,v,n} basis (see obliquePlane). Slab-combined.
function paneImage(scan, pane, cur, prm) {
  const g = mprGeom(scan), N = g.N, p = g.p;
  const nsZ = Math.max(1, Math.round(prm.thk / (Math.abs(scan.dz) || 1))), nsP = Math.max(1, Math.round(prm.thk / p));
  let w, h, data;
  if (pane === 'axial') {
    w = N; h = N; data = new Float32Array(N * N); const q = prm.fov ? prm.fov / N : p, ax = prm.offRL || 0, ay = prm.offAP || 0;   // (a recon may be targeted inside the volume)
    for (let oy = 0; oy < N; oy++) for (let ox = 0; ox < N; ox++) {
      const x = (ox - (N - 1) / 2) * q + ax, yrel = ((N - 1) / 2 - oy) * q + ay;      // top = +y (dorsal)
      data[oy * N + ox] = slab(scan, 'z', x, yrel, cur.z, nsZ, scan.dz, prm.algo);
    }
  } else if (pane === 'coronal') {
    w = N; h = g.zh; data = new Float32Array(w * h);
    for (let oz = 0; oz < h; oz++) for (let ox = 0; ox < w; ox++) {
      const x = (ox - (N - 1) / 2) * p, d = g.z0 + oz * g.psz;              // top = scan start (superior)
      data[oz * w + ox] = slab(scan, 'y', x, cur.y, d, nsP, p, prm.algo);
    }
  } else if (pane === 'sagittal') {
    w = N; h = g.zh; data = new Float32Array(w * h);
    for (let oz = 0; oz < h; oz++) for (let ox = 0; ox < w; ox++) {
      const y = ((N - 1) / 2 - ox) * p, d = g.z0 + oz * g.psz;              // left = +y (anterior)
      data[oz * w + ox] = slab(scan, 'x', cur.x, y, d, nsP, p, prm.algo);
    }
  } else {                                                                   // true oblique plane
    const ob = ctx.S.ct.mpr.ob, pl = obliquePlane(), zc = g.z0 + g.zExt / 2;
    const vExt = ob.view === 'axial' ? g.zExt : g.fov, fov = ob.fov;         // v spans the perpendicular-to-anchor axis
    w = N; const pu = fov / N; h = clampV(Math.round(N * vExt / fov), 16, 512); const pv = vExt / h;
    const ns = Math.max(1, Math.round(prm.thk / pu));
    data = new Float32Array(w * h);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const su = (i - (N - 1) / 2) * pu, sv = ((h - 1) / 2 - j) * pv;        // top = +v
      let acc = prm.algo === 'mip' ? -Infinity : prm.algo === 'minip' ? Infinity : 0, cnt = 0;
      for (let k = 0; k < ns; k++) {
        const so = (k - (ns - 1) / 2) * pu;                                  // slab along the plane normal
        const Px = pl.C[0] + su * pl.u[0] + sv * pl.v[0] + so * pl.n[0];
        const Py = pl.C[1] + su * pl.u[1] + sv * pl.v[1] + so * pl.n[1];
        const Pd = pl.C[2] + su * pl.u[2] + sv * pl.v[2] + so * pl.n[2];
        const val = sampleVol(scan, Px, Py, zc + Pd);
        if (isNaN(val)) continue;
        if (prm.algo === 'mip') acc = Math.max(acc, val); else if (prm.algo === 'minip') acc = Math.min(acc, val); else { acc += val; cnt++; }
      }
      data[j * w + i] = prm.algo === 'mip' ? (acc === -Infinity ? NaN : acc) : prm.algo === 'minip' ? (acc === Infinity ? NaN : acc) : (cnt ? acc / cnt : NaN);
    }
  }
  if (prm.algo === 'blur') data = filter2D(data, w, h, 'blur');
  else if (prm.algo === 'edge') data = filter2D(data, w, h, 'edge');
  if (prm.mar) applyMAR(data, w, h, scan.muWater);
  if (prm.kernel || prm.asir) data = Con.imageFilter(data, w, h, prm, scan.muWater);
  return { data, w, h };
}
// Reformat one slice of a WINDOW-bound reconstruction at scroll position `pos`. Dispatches on the
// recon's pane: an orthogonal recon reformats its plane at `pos`; an oblique recon (carrying a
// stored plane basis `recon.ob`) samples that arbitrary plane offset `pos` along its normal.
function reconSliceImage(scan, recon, pos, prm) {
  if (recon.pane === 'oblique' && recon.ob) return obliqueImageBasis(scan, recon.ob, pos, prm);
  return paneImage(scan, recon.pane || 'axial', winCur(scan, recon, pos), prm);
}
// Sample an arbitrary oblique plane defined by basis `ob` = { u, v, n, C(centred coords), fov, vExt },
// shifted `pos` mm along its normal. Mirrors paneImage's oblique branch but reads a per-recon basis.
function obliqueImageBasis(scan, ob, pos, prm) {
  const g = mprGeom(scan), N = g.N, zc = g.z0 + g.zExt / 2;
  const fov = ob.fov, vExt = ob.vExt, pu = fov / N;
  const w = N, h = clampV(Math.round(N * vExt / fov), 16, 512), pv = vExt / h;
  const ns = Math.max(1, Math.round(prm.thk / pu));
  const Cx = ob.C[0] + pos * ob.n[0], Cy = ob.C[1] + pos * ob.n[1], Cd = ob.C[2] + pos * ob.n[2];
  let data = new Float32Array(w * h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const su = (i - (N - 1) / 2) * pu, sv = ((h - 1) / 2 - j) * pv;
    let acc = prm.algo === 'mip' ? -Infinity : prm.algo === 'minip' ? Infinity : 0, cnt = 0;
    for (let k = 0; k < ns; k++) {
      const so = (k - (ns - 1) / 2) * pu;
      const Px = Cx + su * ob.u[0] + sv * ob.v[0] + so * ob.n[0];
      const Py = Cy + su * ob.u[1] + sv * ob.v[1] + so * ob.n[1];
      const Pd = Cd + su * ob.u[2] + sv * ob.v[2] + so * ob.n[2];
      const val = sampleVol(scan, Px, Py, zc + Pd);
      if (isNaN(val)) continue;
      if (prm.algo === 'mip') acc = Math.max(acc, val); else if (prm.algo === 'minip') acc = Math.min(acc, val); else { acc += val; cnt++; }
    }
    data[j * w + i] = prm.algo === 'mip' ? (acc === -Infinity ? NaN : acc) : prm.algo === 'minip' ? (acc === Infinity ? NaN : acc) : (cnt ? acc / cnt : NaN);
  }
  if (prm.algo === 'blur') data = filter2D(data, w, h, 'blur');
  else if (prm.algo === 'edge') data = filter2D(data, w, h, 'edge');
  if (prm.mar) applyMAR(data, w, h, scan.muWater);
  return { data, w, h };
}
// 3×3 box blur, or unsharp edge-enhancement (mu-domain).
function filter2D(src, w, h, kind) {
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const v = src[y * w + x];
    if (Number.isNaN(v)) { out[y * w + x] = NaN; continue; }          // keep no-data holes
    let s = 0, n = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const yy = y + dy, xx = x + dx; if (yy < 0 || yy >= h || xx < 0 || xx >= w) continue;
      const u = src[yy * w + xx]; if (Number.isNaN(u)) continue; s += u; n++;
    }
    const blur = n ? s / n : v;
    out[y * w + x] = kind === 'blur' ? blur : v + 0.9 * (v - blur);   // edge = unsharp mask
  }
  return out;
}
// Light metal-artifact reduction: cap extreme (metal) μ and blend with the local mean
// so the bright blooming + streaks around dense objects are softened.
function applyMAR(data, w, h, muW) {
  const cap = muW * 2.6;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x; if (Number.isNaN(data[i]) || data[i] <= cap) continue;
    let s = 0, n = 0;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      const yy = y + dy, xx = x + dx; if (yy < 0 || yy >= h || xx < 0 || xx >= w) continue;
      const u = data[yy * w + xx]; if (Number.isNaN(u)) continue; s += Math.min(u, cap); n++;
    }
    if (n) data[i] = 0.5 * cap + 0.5 * (s / n);
  }
}
function drawReconData(cv, res, muW, wl, ww) {
  const { data, w, h } = res;
  if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
  const g = cv.getContext('2d'), im = g.createImageData(w, h), d8 = im.data;
  for (let i = 0; i < data.length; i++) {
    const m = data[i], o = i * 4;                 // NaN = outside the reconstructed disc → black
    const v = Number.isNaN(m) ? 0 : Math.round(255 * huToGray(1000 * (m - muW) / muW, wl, ww));
    d8[o] = d8[o + 1] = d8[o + 2] = v; d8[o + 3] = 255;
  }
  g.putImageData(im, 0, 0);
}
function line(g, x0, y0, x1, y1) { g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); }
function arrow(g, x, y, dx, dy, W) {                 // small arrowhead at (x,y) pointing (dx,dy)
  const s = Math.max(5, W * 0.05), px = -dy, py = dx;
  g.beginPath(); g.moveTo(x + dx * s, y + dy * s);
  g.lineTo(x + px * s * 0.6, y + py * s * 0.6); g.lineTo(x - px * s * 0.6, y - py * s * 0.6); g.closePath(); g.fill();
}

// ---- linked 2×2 MPR workstation ----
// Panes (fixed): coronal (TL), sagittal (TR), axial (BL), oblique axial (BR). A single
// cross-reference position (S.ct.mpr.cur, physical mm) drives all four; each pane draws
// the other planes' positions as coloured lines that line up across panes. Click a pane
// to select + move the crosshair; the wheel scrolls the pane under the cursor. The BR
// oblique plane is defined by a draggable + rotatable box on the axial pane.
function mprScan() { const S = ctx.S; return S.ct.storage.find(s => s.id === S.ct.mpr.scanId) || S.ct.storage[S.ct.storage.length - 1] || null; }
const PLANE_LABEL = { axial: 'AXIAL', coronal: 'CORONAL', sagittal: 'SAGITTAL', oblique: 'OBLIQUE' };
const PLANE_COLOR = { x: '#3b82f6', y: '#22c55e', z: '#f5a623' };   // sagittal(x)=blue, coronal(y)=green, axial(z)=orange
const WINS = [0, 1, 2, 3];                                    // four independent recon windows
const algoLabel = (a) => (RECON_ALGOS.find(x => x[0] === a) || RECON_ALGOS[0])[1];
const scanMinThk = (scan) => (scan.recons && scan.recons[0] ? scan.recons[0].minThk : scan.params.acqThk) || 0.625;

// The recon object currently shown in window wi (saved or newly-created), or null (empty window).
function winRecon(wi) { const w = ctx.S.ct.mpr.wins[wi]; return (w && w.recon) || null; }
// Scroll axis + range (mm) for a recon's plane: which cross-reference coord its slices step along.
function winAxis(scan, recon) {
  const g = mprGeom(scan);
  const adz = Math.abs(scan.dz) || 1;                       // slice spacing magnitude (direction-safe)
  if (recon.pane === 'oblique') { const r = (recon.ob && recon.ob.range) || g.fov; return { axis: 'n', lo: -r / 2, hi: r / 2, step: Math.max(recon.interval || adz, 0.5) }; }   // scroll along the plane normal, bounded by the box width
  if (recon.pane === 'coronal') return { axis: 'y', lo: -scan.fovMM / 2, hi: scan.fovMM / 2, step: Math.max(recon.interval || adz, 0.5) };
  if (recon.pane === 'sagittal') return { axis: 'x', lo: -scan.fovMM / 2, hi: scan.fovMM / 2, step: Math.max(recon.interval || adz, 0.5) };
  return { axis: 'z', lo: g.z0, hi: g.z0 + g.zExt, step: Math.max(recon.interval || adz, scan.v?.smooth ? 0.1 : adz) };   // axial
}
const winMid = (scan, recon) => { const a = winAxis(scan, recon); return (a.lo + a.hi) / 2; };
// Build a cross-reference point for a window's current scroll position (the other axes centred).
function winCur(scan, recon, pos) {
  const g = mprGeom(scan), cur = { x: 0, y: 0, z: g.z0 + g.zExt / 2 };
  cur[winAxis(scan, recon).axis] = pos; return cur;
}
function winPosLabel(recon, pos) {
  if (recon.pane === 'oblique') return (pos >= 0 ? '+' : '') + Math.round(pos) + ' mm';
  if (recon.pane === 'coronal') return 'A/P ' + (pos >= 0 ? '+' : '') + Math.round(pos) + ' mm';
  if (recon.pane === 'sagittal') return 'R/L ' + (pos >= 0 ? '+' : '') + Math.round(pos) + ' mm';
  return fmtTablePos(pos) + ' mm';
}
// Populate the four windows for a freshly-viewed scan: window 0 = the first reconstruction (recon 1,
// the only one computed by default). A planned coronal / sagittal recon is shown in window 1 / 2
// ONLY once it has been computed (via the compute prompt) — an un-computed recon is never rendered
// (it would otherwise reformat-on-open and show before the user chose to compute it). Independent
// windows — each is a static view, scroll re-renders only itself.
function initMprForScan(scan) {
  const m = ctx.S.ct.mpr, recons = scan.recons || [];
  m.scanId = scan.id;
  if (m.plan) { m.plan = null; const live = ctx.$('ctReconPlanLive'); if (live) { live.classList.remove('show'); live.innerHTML = ''; } }
  const bind = (r) => r ? { recon: r, pos: winMid(scan, r), saved: true } : null;
  const first = recons[0] || null;
  const coronal = recons.find(r => r.pane === 'coronal' && r !== first && r.computed) || null;
  const sagittal = recons.find(r => r.pane === 'sagittal' && r !== first && r.computed) || null;
  m.wins = [bind(first), bind(coronal), bind(sagittal), null];
}
// ---- true-oblique plane geometry ----
const v3add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const v3scl = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
// The oblique plane in centred physical coords (X=R/L, Y=A/P, D'=inferior−zCentre).
// Anchored to ob.view: the in-view axes a1,a2 hold the localizer line; the plane extends
// along a3 (perpendicular to that view), so it is genuinely oblique to all three ortho
// planes unless ang aligns. u = line dir (image horizontal), v = a3 (image vertical),
// n = in-view normal (the scroll axis).
function obliquePlane() {
  const ob = ctx.S.ct.mpr.ob, c = Math.cos(ob.ang), s = Math.sin(ob.ang);
  let a1, a2, a3;
  if (ob.view === 'axial') { a1 = [1, 0, 0]; a2 = [0, 1, 0]; a3 = [0, 0, 1]; }
  else if (ob.view === 'coronal') { a1 = [1, 0, 0]; a2 = [0, 0, 1]; a3 = [0, 1, 0]; }
  else { a1 = [0, 1, 0]; a2 = [0, 0, 1]; a3 = [1, 0, 0]; }
  // image vertical: when the out-of-plane axis is z, use −z so SUPERIOR renders at the TOP
  // (image rows run top = +v; z mm grows inferior) — otherwise cor/sag planes come out flipped
  return { u: v3add(v3scl(a1, c), v3scl(a2, s)), v: a3[2] ? [0, 0, -1] : a3, n: v3add(v3scl(a1, -s), v3scl(a2, c)),
    C: v3add(v3scl(a1, ob.cu), v3scl(a2, ob.cv)) };
}
// clamp the localizer centre to the volume (a1 = ±fov/2; a2 = ±fov/2 for axial, ±zExt/2 else)
function clampOb(scan) {
  const g = mprGeom(scan), ob = ctx.S.ct.mpr.ob, f = g.fov / 2, z = g.zExt / 2;
  ob.cu = clampV(ob.cu, -f, f); ob.cv = clampV(ob.cv, ob.view === 'axial' ? -f : -z, ob.view === 'axial' ? f : z);
}
// Physical value at each edge of a pane's image (horizontal L/R, vertical T/B).
function paneAxes(scan, pane) {
  const g = mprGeom(scan), f = g.fov / 2, zT = g.z0, zB = g.z0 + g.zExt;
  if (pane === 'coronal') return { hL: -f, hR: f, vT: zT, vB: zB };
  if (pane === 'sagittal') return { hL: f, hR: -f, vT: zT, vB: zB };   // anterior (+y) on the left
  return { hL: -f, hR: f, vT: f, vB: -f };                             // axial / oblique (top = +y)
}
function paneMapping(scan, pane, cv) {
  const g = mprGeom(scan), iw = g.N, ih = (pane === 'coronal' || pane === 'sagittal') ? g.zh : g.N;
  const W = cv.width, H = cv.height, scale = Math.min(W / iw, H / ih), dw = iw * scale, dh = ih * scale, dx = (W - dw) / 2, dy = (H - dh) / 2;
  const ax = paneAxes(scan, pane);
  return { dx, dy, dw, dh, ax, iw, ih,
    dX: (v) => dx + (v - ax.hL) / (ax.hR - ax.hL) * dw, dY: (v) => dy + (v - ax.vT) / (ax.vB - ax.vT) * dh,
    invH: (px) => ax.hL + (px - dx) / dw * (ax.hR - ax.hL), invV: (py) => ax.vT + (py - dy) / dh * (ax.vB - ax.vT) };
}

export function ctRenderRecons() {
  if (!ctx) return;
  const S = ctx.S, grid = ctx.$('ctMprGrid'), sel = ctx.$('ctReconScanSel'); if (!grid) return;
  const scan = mprScan();
  if (sel) { sel.innerHTML = S.ct.storage.map(s => '<option value="' + s.id + '"' + (scan && s.id === scan.id ? ' selected' : '') + '>' + s.label + '</option>').join(''); sel.disabled = !S.ct.storage.length; }
  const empty = ctx.$('ctMprEmpty');
  if (!scan) {
    if (empty) empty.style.display = 'flex';
    WINS.forEach(wi => { const c = ctx.$('mprCanvas_' + wi); if (c) { c.width = c.height = 2; c.getContext('2d').clearRect(0, 0, 2, 2); } const p = ctx.$('mprWin_' + wi); if (p) p.classList.remove('filled'); });
    return;
  }
  if (empty) empty.style.display = 'none';
  if (S.ct.mpr.scanId !== scan.id || !Array.isArray(S.ct.mpr.wins)) initMprForScan(scan);
  S.ct.mpr.scanId = scan.id;
  WINS.forEach(wi => drawReconWindow(scan, wi));
  maybeReconComputePrompt(scan);
}
// Pre-compute a recon's full slice series by reformatting the stored volume once per slice, and
// cache it so scrolling just indexes stored slices (no live reformat). Cheap — samples scan.vol.
function precomputeRecon(scan, recon) {
  if (recon.cache) return;
  const a = winAxis(scan, recon), pane = recon.pane || 'axial';
  const prm = reconPrm(recon);
  const positions = []; for (let p = a.lo; p <= a.hi + 1e-6; p += a.step) positions.push(p);
  const slices = positions.map(p => { const img = reconSliceImage(scan, recon, p, prm); return { data: img.data, w: img.w, h: img.h }; });
  recon.cache = { positions, slices }; recon.computed = true;
}
// On opening the recon page, offer to compute the extra planned recons (Yes → compute + store) or
// discard them down to the default (No → second confirmation → remove). Asked once per scan.
function maybeReconComputePrompt(scan) {
  const m = ctx.S.ct.mpr;
  const uncomputed = (scan.recons || []).filter(r => r.computed === false);
  if (!uncomputed.length || m.promptedScan === scan.id) return;
  m.promptedScan = scan.id;
  reconPopup(uncomputed.length + ' more reconstruction(s) were planned but not yet computed. Compute them now?',
    [{ label: 'Yes — compute & store them', v: 'yes' }, { label: 'No — remove the extras', v: 'no' }], (opt) => {
      if (opt.v === 'yes') {
        setHint('Computing reconstructions…'); uncomputed.forEach(r => precomputeRecon(scan, r));
        // extras are now computed — re-populate the windows so a coronal / sagittal recon fills
        // window 1 / 2 (initMprForScan only binds computed recons).
        m.wins = null; ctRenderRecons(); setHint(uncomputed.length + ' reconstruction(s) computed and stored.');
      } else {
        reconPopup('This removes all planned reconstructions except the default (recon 1). Continue?',
          [{ label: 'Yes — remove them', v: 'yes' }, { label: 'Cancel', v: 'no' }], (o2) => {
            if (o2.v !== 'yes') return;
            scan.recons = (scan.recons || []).slice(0, 1); ctx.S.ct.mpr.wins = null; ctRenderRecons();
            setHint('Extra planned reconstructions removed.');
          });
      }
    });
}
// Render one recon window: its bound recon reformatted ONCE at the window's scroll position — a
// static view, nothing else re-renders. Empty windows show their New / Select overlay (via CSS).
let _off = null;
function drawReconWindow(scan, wi) {
  const paneEl = ctx.$('mprWin_' + wi), cv = ctx.$('mprCanvas_' + wi); if (!cv || !paneEl) return;
  const recon = winRecon(wi), w = ctx.S.ct.mpr.wins[wi];
  const rect = cv.getBoundingClientRect(), W = Math.max(2, Math.round(rect.width)), H = Math.max(2, Math.round(rect.height));
  if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
  const g = cv.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
  paneEl.classList.toggle('filled', !!recon);
  const lbl = paneEl.querySelector('.mpr-lbl');
  if (!recon) { if (lbl) lbl.textContent = ''; return; }
  if (w.pos == null) w.pos = winMid(scan, recon);
  const pane = recon.pane || 'axial';
  const prm = reconPrm(recon);
  // A pre-computed recon presents its stored slices directly (index by scroll position); otherwise
  // it reformats the base volume on the fly (still fast — the base volume is already in memory).
  let img;
  if (recon.cache && recon.cache.slices.length) {
    const c = recon.cache, dp = (c.positions[1] - c.positions[0]) || 1;
    img = c.slices[clampV(Math.round((w.pos - c.positions[0]) / dp), 0, c.slices.length - 1)];
  } else { img = reconSliceImage(scan, recon, w.pos, prm); }
  if (!_off) _off = document.createElement('canvas');
  if (_off.width !== img.w || _off.height !== img.h) { _off.width = img.w; _off.height = img.h; }
  const octx = _off.getContext('2d'), oi = octx.createImageData(img.w, img.h), d8 = oi.data, muW = scan.muWater;
  const wl = recon.wl != null ? recon.wl : 60, ww = recon.ww != null ? recon.ww : 800;
  for (let i = 0; i < img.data.length; i++) { const v = img.data[i]; const val = Number.isNaN(v) ? 0 : Math.round(255 * huToGray(1000 * (v - muW) / muW, wl, ww)); const o = i * 4; d8[o] = d8[o + 1] = d8[o + 2] = val; d8[o + 3] = 255; }
  octx.putImageData(oi, 0, 0);
  // Oblique images have their own aspect (spanned by the plane basis), so letterbox the image
  // directly; orthogonal panes use the shared physical mapping (needed by the planner overlay).
  let map;
  if (pane === 'oblique') {
    const sc = Math.min(W / img.w, H / img.h), dw = img.w * sc, dh = img.h * sc;
    map = { dx: (W - dw) / 2, dy: (H - dh) / 2, dw, dh };
  } else map = paneMapping(scan, pane, cv);
  g.imageSmoothingEnabled = true; g.drawImage(_off, map.dx, map.dy, map.dw, map.dh);
  const plabel = pane === 'oblique' ? (recon.obliqueLabel || 'OBLIQUE') : PLANE_LABEL[pane];
  if (lbl) lbl.textContent = plabel + '  ·  ' + winPosLabel(recon, w.pos) + '  ·  ' + fmtNum(prm.thk) + 'mm  ·  ' + algoLabel(prm.algo) + (prm.mar ? ' · MAR' : '') + (w.saved === false ? '  ·  UNSAVED' : '') + '  ·  W/L ' + Math.round(ww) + '/' + Math.round(wl);
  // Draw the New-recon planner localizer on its source window (orthogonal pane only).
  const m = ctx.S.ct.mpr;
  if (m.plan && m.plan.src === wi && pane !== 'oblique') drawPlannerOverlay(g, scan, map);
}
// Cross-reference line across the image with a slice-order arrow in the margin.
function refLine(g, dir, pos, off0, len, color) {
  g.save(); g.strokeStyle = color; g.fillStyle = color; g.lineWidth = 1.4; g.globalAlpha = 0.92;
  if (dir === 'v') { line(g, pos, off0, pos, off0 + len); g.beginPath(); g.moveTo(pos, off0 - 1); g.lineTo(pos - 4, off0 - 8); g.lineTo(pos + 4, off0 - 8); g.closePath(); g.fill(); }
  else { line(g, off0, pos, off0 + len, pos); g.beginPath(); g.moveTo(off0 - 1, pos); g.lineTo(off0 - 8, pos - 4); g.lineTo(off0 - 8, pos + 4); g.closePath(); g.fill(); }
  g.restore();
}
// Convert an in-view (a1,a2) coord of the oblique anchor to display px on that pane.
function obDisp(scan, pane, map, cu, cv) {
  const g = mprGeom(scan), zc = g.z0 + g.zExt / 2;
  return [map.dX(cu), map.dY(pane === 'axial' ? cv : (zc + cv))];   // vertical is A/P (axial) or inferior (coronal/sagittal)
}
// Inverse: a click on the anchor pane → its (a1,a2) in-view coord.
function obClickAB(scan, pane, map, px, py) {
  const g = mprGeom(scan), zc = g.z0 + g.zExt / 2, hv = map.invH(px), vv = map.invV(py);
  return { cu: hv, cv: pane === 'axial' ? vv : (vv - zc) };
}
// The oblique localizer: the plane is edge-on to its anchor view, so it appears as a
// LINE. Drawn with end handles (grab to rotate + scale) and a short normal tick (the
// direction the oblique slices advance). Scrolling the BR pane moves it along the normal.
function drawObliqueLine(g, scan, pane, map) {
  const m = ctx.S.ct.mpr, ob = m.ob, c = Math.cos(ob.ang), s = Math.sin(ob.ang), hl = ob.fov / 2;
  const halfW = Math.max(4, m.thk / 2);                    // slab half-width (mm) shown as the box depth
  // corners of the oblique SLAB box (length = FOV along the plane, width = slab thickness)
  const corner = (u, v) => obDisp(scan, pane, map, ob.cu + c * u - s * v, ob.cv + s * u + c * v);
  const p1 = corner(hl, halfW), p2 = corner(hl, -halfW), p3 = corner(-hl, -halfW), p4 = corner(-hl, halfW);
  const e1 = obDisp(scan, pane, map, ob.cu + c * hl, ob.cv + s * hl);   // current-slice line ends
  const e2 = obDisp(scan, pane, map, ob.cu - c * hl, ob.cv - s * hl);
  const nt = obDisp(scan, pane, map, ob.cu - s * ob.fov * 0.16, ob.cv + c * ob.fov * 0.16);   // normal tick
  g.save();
  // teal box (like the scan-planning box)
  g.strokeStyle = '#35c6d6'; g.fillStyle = 'rgba(53,198,214,0.12)'; g.lineWidth = 1.6;
  g.beginPath(); g.moveTo(p1[0], p1[1]); g.lineTo(p2[0], p2[1]); g.lineTo(p3[0], p3[1]); g.lineTo(p4[0], p4[1]); g.closePath(); g.fill(); g.stroke();
  line(g, corner(0, 0)[0], corner(0, 0)[1], nt[0], nt[1]);   // normal tick (slice-advance direction)
  // red line marking the currently displayed oblique slice
  g.strokeStyle = '#ff4d4d'; g.lineWidth = 1.6; line(g, e1[0], e1[1], e2[0], e2[1]);
  // end handles (grab to rotate + scale)
  g.fillStyle = '#35c6d6'; [e1, e2].forEach(pt => { g.beginPath(); g.arc(pt[0], pt[1], 4.5, 0, Math.PI * 2); g.fill(); });
  g.restore();
}

// ---- interaction ----
// Scroll the SELECTED window(s) through their slices — only those windows re-render. If nothing is
// selected, scroll the window under the cursor. (Select windows by clicking; shift/ctrl multi-select.)
function onWinWheel(e, wi) {
  e.preventDefault(); const scan = mprScan(); if (!scan) return;
  const m = ctx.S.ct.mpr, sel = (m.selw && m.selw.length) ? m.selw : [wi], dir = e.deltaY > 0 ? 1 : -1;
  sel.forEach(i => {
    const recon = winRecon(i); if (!recon) return;
    const w = m.wins[i], a = winAxis(scan, recon);
    w.pos = clampV((w.pos == null ? winMid(scan, recon) : w.pos) + dir * a.step, a.lo, a.hi);
    drawReconWindow(scan, i);
  });
}
function updateWinSel() { const sel = ctx.S.ct.mpr.selw || []; WINS.forEach(wi => { const p = ctx.$('mprWin_' + wi); if (p) p.classList.toggle('selw', sel.includes(wi)); }); }
function evtToCanvas(e, cv) { const r = cv.getBoundingClientRect(); return { px: (e.clientX - r.left) * (cv.width / r.width), py: (e.clientY - r.top) * (cv.height / r.height) }; }

function onPaneDown(e, pane, cv) {
  const scan = mprScan(); if (!scan) return;
  const m = ctx.S.ct.mpr; m.sel = pane; e.preventDefault();
  try { cv.setPointerCapture(e.pointerId); } catch (_) {}
  const map = paneMapping(scan, pane, cv);
  const setCross = (ev) => {
    const { px, py } = evtToCanvas(ev, cv), hv = map.invH(px), vv = map.invV(py);
    if (pane === 'coronal') { m.cur.x = clampAxis(hv, scan); m.cur.z = clampZ(vv, scan); }
    else if (pane === 'sagittal') { m.cur.y = clampAxis(hv, scan); m.cur.z = clampZ(vv, scan); }
    else if (pane === 'axial') { m.cur.x = clampAxis(hv, scan); m.cur.y = clampAxis(vv, scan); }
    renderMprThrottled();
  };
  if (pane === 'oblique') { renderMprThrottled(); return; }   // BR: select only (scroll/wheel drives it)
  // If this pane is the oblique's anchor, its localizer line takes clicks near it:
  // an end handle grab rotates + scales the plane; a drag on the body moves it; a plain
  // click elsewhere sets the cross-reference. So the line coexists with the crosshair.
  let mode = null, grab = null, endSign = 1;
  if (pane === m.ob.view) {
    const { px, py } = evtToCanvas(e, cv), ob = m.ob, ab = obClickAB(scan, pane, map, px, py);
    const c = Math.cos(ob.ang), s = Math.sin(ob.ang), du = ab.cu - ob.cu, dv = ab.cv - ob.cv;
    const along = du * c + dv * s, perp = -du * s + dv * c, hl = ob.fov / 2, tol = Math.max(4, ob.fov * 0.14);
    if (Math.abs(perp) < tol && Math.abs(along) <= hl + tol) {
      if (Math.abs(along) > hl - tol) { mode = 'end'; endSign = Math.sign(along) || 1; }
      else { mode = 'move'; grab = { ou: ab.cu - ob.cu, ov: ab.cv - ob.cv }; }
    }
  }
  if (!mode) setCross(e);
  const start = { x: e.clientX, y: e.clientY };
  const move = (ev) => {
    const { px, py } = evtToCanvas(ev, cv), ob = m.ob;
    if (mode === 'end') {                                  // grabbed end follows the cursor → rotate + scale about centre
      const ab = obClickAB(scan, pane, map, px, py), vu = (ab.cu - ob.cu) * endSign, vv = (ab.cv - ob.cv) * endSign, d = Math.hypot(vu, vv);
      if (d > 1) { ob.ang = Math.atan2(vv, vu); ob.fov = clampV(2 * d, 12, scan.fovMM * 1.6); }
      renderMprThrottled(); return;
    }
    if (mode === 'move') { const ab = obClickAB(scan, pane, map, px, py); ob.cu = ab.cu - grab.ou; ob.cv = ab.cv - grab.ov; clampOb(scan); renderMprThrottled(); return; }
    if (!mode) setCross(ev);
  };
  const up = () => { cv.removeEventListener('pointermove', move); cv.removeEventListener('pointerup', up); cv.removeEventListener('pointercancel', up); };
  cv.addEventListener('pointermove', move); cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
}

function wireRecons() {
  WINS.forEach(wi => {
    const cv = ctx.$('mprCanvas_' + wi); if (!cv) return;
    cv.addEventListener('wheel', (e) => onWinWheel(e, wi), { passive: false });
    cv.addEventListener('pointerdown', (e) => {            // click a filled window to select it for scrolling
      const m = ctx.S.ct.mpr;
      if (m.plan && m.plan.src === wi) { plannerPointerDown(e, cv, wi); return; }   // planning → drag the localizer
      if (!winRecon(wi)) return;                            // empty window → its overlay buttons handle it
      m.selw = m.selw || [];
      if (e.shiftKey || e.ctrlKey || e.metaKey) { const k = m.selw.indexOf(wi); if (k >= 0) m.selw.splice(k, 1); else m.selw.push(wi); }
      else m.selw = [wi];
      updateWinSel();
    });
  });
  ctx.$('ctMprGrid')?.addEventListener('click', (e) => {
    const nb = e.target.closest('.rw-new'), sb = e.target.closest('.rw-sel');
    if (nb) newReconForWindow(+nb.dataset.win);
    else if (sb) selectReconForWindow(+sb.dataset.win);
  });
  ctx.$('ctReconScanSel')?.addEventListener('change', (e) => { cancelReconPlan(); ctx.S.ct.mpr.scanId = +e.target.value; ctx.S.ct.mpr.wins = null; ctx.S.ct.mpr.selw = []; ctRenderRecons(); });
  wireReconPlanLive();
  ctx.$('ctReconSave')?.addEventListener('click', saveReconStart);
  ctx.$('ctReconClear')?.addEventListener('click', () => {
    const scan = mprScan(); if (!scan) return;
    const m = ctx.S.ct.mpr, sel = (m.selw || []).slice();
    if (!sel.length) { setHint('Click a window to select it, then Clear window.'); return; }
    if (m.plan && (sel.includes(m.plan.src) || sel.includes(m.plan.target))) cancelReconPlan();
    sel.forEach(wi => { m.wins[wi] = null; }); m.selw = []; updateWinSel();
    sel.forEach(wi => drawReconWindow(scan, wi));
  });
  window.addEventListener('resize', () => { if (ctx.$('ctRecons')?.classList.contains('show')) { const s = mprScan(); if (s) WINS.forEach(wi => drawReconWindow(s, wi)); } });
}
// Small modal list picker (reuses the field-edit popup shell).
function reconPopup(title, items, onPick) {
  const pop = ctx.$('ctPop'), inner = ctx.$('ctPopInner'); if (!pop) return;
  const close = () => { pop.classList.remove('show'); document.removeEventListener('keydown', onKey, true); };
  const onKey = (ev) => { if (ev.key === 'Escape') { ev.preventDefault(); close(); } };
  inner.innerHTML = '<div class="plt">' + title + '</div><div class="ctpop-stations">'
    + items.map((it, i) => '<button data-i="' + i + '">' + it.label + '</button>').join('')
    + '</div><div class="phint"><b>[ESC]</b> to cancel</div>';
  inner.querySelectorAll('.ctpop-stations button').forEach(b => b.addEventListener('click', () => { const it = items[+b.dataset.i]; close(); onPick(it); }));
  pop.classList.add('show'); document.addEventListener('keydown', onKey, true);
}
// Bind an already-planned reconstruction of this scan group to a window.
function selectReconForWindow(wi) {
  const scan = mprScan(); if (!scan) return;
  const recons = scan.recons || [];
  if (!recons.length) { setHint('No reconstructions in this scan group yet — use “New recon”.'); return; }
  reconPopup('Select reconstruction', recons.map(r => ({ label: r.name, r })), (it) => {
    ctx.S.ct.mpr.wins[wi] = { recon: it.r, pos: winMid(scan, it.r), saved: true };
    drawReconWindow(scan, wi);
  });
}
// ========================================================================================
// Phase-2 New-recon interactive planner. "New recon" plans a reconstruction ON a currently
// displayed recon (the SOURCE): a localizer box is drawn on the source image (like the old
// oblique localizer). An orthogonal plane appears edge-on as a LINE with a double-arrow (its
// advance direction); rotating it off-axis makes it OBLIQUE; a parallel plane is a crop
// rectangle with a circle-X (crop A/P & R/L, keep scan length). A live recon-planner table
// below the scan-group selector edits the params and picks the plane (auto-orienting the box).
// ========================================================================================
const PLANE_NORMAL = { transverse: 'z', axial: 'z', coronal: 'y', sagittal: 'x' };   // recon plane → advance axis
const NAX_PLANE = { z: 'transverse', y: 'coronal', x: 'sagittal' };                   // advance axis → recon plane
// The horizontal / vertical / out-of-plane physical axes of a source pane's in-view frame.
function srcAxes(P) { return P === 'axial' ? { h: 'x', v: 'y', n: 'z' } : P === 'coronal' ? { h: 'x', v: 'z', n: 'y' } : { h: 'y', v: 'z', n: 'x' }; }
// In-view (cu,cv) on a source pane at scroll pos → centred physical coords {x, y, d} (d = z − zCentre).
function inviewToPhysical(scan, P, spos, cu, cv) {
  const g = mprGeom(scan), zc = g.z0 + g.zExt / 2;
  if (P === 'axial') return { x: cu, y: cv, z: spos };
  if (P === 'coronal') return { x: cu, y: spos, z: zc + cv };
  return { x: spos, y: cu, z: zc + cv };                                              // sagittal
}
// Which recon plane a localizer line at angle `ang` (on source pane P) defines. A near-axis line
// is a clean orthogonal plane; otherwise it is oblique. Returns {plane, nax, aligned}.
function orthoPlaneFromAng(P, ang) {
  const ax = srcAxes(P), TOL = 0.18;                     // ~10°
  const a = ((ang % Math.PI) + Math.PI) % Math.PI;       // 0..π
  if (a < TOL || Math.PI - a < TOL) return { plane: NAX_PLANE[ax.v], nax: ax.v, aligned: true };   // horizontal line → advance along v
  if (Math.abs(a - Math.PI / 2) < TOL) return { plane: NAX_PLANE[ax.h], nax: ax.h, aligned: true }; // vertical line → advance along h
  return { plane: 'oblique', nax: null, aligned: false };
}
// The oblique plane basis (centred coords) for a localizer line on source pane P — the recon plane
// is spanned by the line direction u and the source's out-of-plane axis a3; it scrolls along n. The
// plane is anchored at the SOURCE slice's out-of-plane position (srcPos) along a3, so the recon
// passes through the anatomy the user was looking at (not the volume centre).
function localizerBasis(scan, P, ang, cu, cv, srcPos) {
  const g = mprGeom(scan), zc = g.z0 + g.zExt / 2, c = Math.cos(ang), s = Math.sin(ang);
  let a1, a2, a3;
  if (P === 'axial') { a1 = [1, 0, 0]; a2 = [0, 1, 0]; a3 = [0, 0, 1]; }
  else if (P === 'coronal') { a1 = [1, 0, 0]; a2 = [0, 0, 1]; a3 = [0, 1, 0]; }
  else { a1 = [0, 1, 0]; a2 = [0, 0, 1]; a3 = [1, 0, 0]; }                            // sagittal
  const s3 = P === 'axial' ? ((srcPos || 0) - zc) : (srcPos || 0);                    // a3 offset in centred coords (z is centred)
  // image vertical: when the out-of-plane axis is z (planning ON an axial), use −z so SUPERIOR
  // renders at the TOP of the new recon (rows run top = +v; z mm grows inferior). The raw a3
  // still anchors C so the plane passes through the source slice.
  return { u: v3add(v3scl(a1, c), v3scl(a2, s)), v: a3[2] ? [0, 0, -1] : a3, n: v3add(v3scl(a1, -s), v3scl(a2, c)),
    C: v3add(v3add(v3scl(a1, cu), v3scl(a2, cv)), v3scl(a3, s3)), fov: g.fov, vExt: P === 'axial' ? g.zExt : g.fov, view: P };
}
// Set the planned plane from the live table (auto-orients the box). 'parallel' → crop rectangle.
function setPlanPlane(scan, planeV) {
  const pl = ctx.S.ct.mpr.plan, ax = srcAxes(pl.srcPlane);
  if (planeV === 'parallel' || PLANE_NORMAL[planeV] === ax.n) {                       // same normal as source → crop
    pl.mode = 'parallel'; pl.plane = 'parallel';
    if (!pl.crop) pl.crop = { cu: 0, cv: 0, hw: scan.fovMM / 4, hh: (pl.srcPlane === 'axial' ? scan.fovMM : mprGeom(scan).zExt) / 4 };
    return;
  }
  const nax = PLANE_NORMAL[planeV];
  pl.mode = 'ortho'; pl.ang = nax === ax.v ? 0 : Math.PI / 2; pl.plane = planeV;
}
function recomputePlanPlane(scan) { const pl = ctx.S.ct.mpr.plan; if (pl && pl.mode === 'ortho') pl.plane = orthoPlaneFromAng(pl.srcPlane, pl.ang).plane; }

// Start planning a new recon for window `wi`: pick a displayed (orthogonal) recon to plan on.
function newReconForWindow(wi) {
  const scan = mprScan(); if (!scan) return;
  const srcs = WINS.filter(s => { const r = winRecon(s); return r && r.pane !== 'oblique'; })
    .map(s => ({ label: 'Window ' + (s + 1) + ' — ' + PLANE_LABEL[winRecon(s).pane], s }));
  if (!srcs.length) { setHint('Display an axial / coronal / sagittal recon first, then plan on it.'); return; }
  if (srcs.length === 1) startReconPlan(wi, srcs[0].s);
  else reconPopup('Plan the new recon on which displayed image?', srcs, (it) => startReconPlan(wi, it.s));
}
// Enter planning mode: init m.plan, default to an orthogonal plane ≠ the source, draw the box + table.
function startReconPlan(target, src) {
  const scan = mprScan(); if (!scan) return;
  const srcRec = winRecon(src); if (!srcRec || srcRec.pane === 'oblique') { setHint('Pick an axial / coronal / sagittal recon to plan on.'); return; }
  const el = scanMinThk(scan), m = ctx.S.ct.mpr, sp = srcRec.pane;
  const perpFull = sp === 'axial' ? scan.fovMM : mprGeom(scan).zExt;   // the box-width (recon depth) default for oblique
  m.plan = { target, src, srcPlane: sp, srcPos: (m.wins[src].pos == null ? winMid(scan, srcRec) : m.wins[src].pos),
    mode: 'ortho', cu: 0, cv: 0, ang: 0, len: scan.fovMM * 0.8, wid: clampV(perpFull * 0.55, 20, perpFull), crop: null, plane: null,
    params: { thk: Math.max(el, 5), interval: 5, algo: 'standard', mar: false, ww: srcRec.ww || 800, wl: srcRec.wl != null ? srcRec.wl : 60 } };
  setPlanPlane(scan, sp === 'axial' ? 'coronal' : 'transverse');
  m.selw = []; updateWinSel();
  ctx.$('ctReconPlanLive')?.classList.add('show');
  renderReconPlanLive(); drawReconWindow(scan, src);
}
function cancelReconPlan() {
  const m = ctx.S.ct.mpr, scan = mprScan(), src = m.plan && m.plan.src; m.plan = null;
  ctx.$('ctReconPlanLive')?.classList.remove('show');
  const live = ctx.$('ctReconPlanLive'); if (live) live.innerHTML = '';
  if (scan && src != null) drawReconWindow(scan, src);
}
// Commit the planned recon: build the recon object, precompute it, bind it to the target window.
function commitReconPlan() {
  const scan = mprScan(), m = ctx.S.ct.mpr, pl = m.plan; if (!scan || !pl) return;
  const el = scanMinThk(scan), p = pl.params, thk = Math.max(el, p.thk);
  const rid = scan.nextReconId || ((scan.recons || []).length + 1); scan.nextReconId = rid + 1;
  const base = { id: rid, thk, interval: Math.max(0.1, p.interval), algo: p.algo, mar: p.mar, ww: p.ww, wl: p.wl,
    dfov: scan.fovMM, offRL: 0, offAP: 0, subTop: 0, subBot: 1, minThk: el, computed: false };
  const g = mprGeom(scan), zc = g.z0 + g.zExt / 2;
  let rec, pos;
  if (pl.mode === 'parallel') {                                   // crop the source plane (A/P & R/L), keep scan length
    const cr = pl.crop, ctr = inviewToPhysical(scan, pl.srcPlane, pl.srcPos, cr.cu, cr.cv);
    rec = Object.assign(base, { plane: paneToPlaneName(pl.srcPlane), pane: pl.srcPlane,
      dfov: clampV(2 * Math.max(cr.hw, cr.hh), 40, scan.fovMM), offRL: Math.round(ctr.x), offAP: Math.round(ctr.y) });
    pos = pl.srcPos;
  } else {                                                        // line mode (orthogonal OR oblique) — one path
    // The box LENGTH → each slice's in-plane extent (fov, along the line); the box WIDTH → the scroll
    // range (how far the red line sweeps along the plane normal). vExt (out-of-view depth) stays full.
    const info = orthoPlaneFromAng(pl.srcPlane, pl.ang);
    const ob = localizerBasis(scan, pl.srcPlane, pl.ang, pl.cu, pl.cv, pl.srcPos);
    ob.fov = clampV(pl.len, 40, scan.fovMM * 1.6);
    ob.range = clampV(pl.wid, 10, (pl.srcPlane === 'axial' ? scan.fovMM : g.zExt) * 1.2);
    const aligned = info.aligned, pane = aligned ? RP_PLANE_PANE[info.plane] : 'oblique';
    rec = Object.assign(base, { plane: aligned ? info.plane : 'oblique', pane: 'oblique', ob, obliqueLabel: aligned ? PLANE_LABEL[pane] : 'OBLIQUE' });
    pos = 0;
  }
  rec.name = (rec.plane === 'oblique' ? 'Oblique' : rpPlaneLabel(rec.plane)) + ' · ' + fmtNum(thk) + ' mm · ' + rpAlgoLabel(rec.algo) + (rec.mar ? ' · MAR' : '');
  precomputeRecon(scan, rec);
  const a = winAxis(scan, rec);
  m.wins[pl.target] = { recon: rec, pos: clampV(pos, a.lo, a.hi), saved: false };
  m.plan = null; ctx.$('ctReconPlanLive')?.classList.remove('show');
  const live = ctx.$('ctReconPlanLive'); if (live) live.innerHTML = '';
  drawReconWindow(scan, pl.target); if (pl.src !== pl.target) drawReconWindow(scan, pl.src);
  m.selw = [pl.target]; updateWinSel();
  setHint('New reconstruction created in window ' + (pl.target + 1) + '. Use “Save recon” to keep it in the scan group.');
}
const paneToPlaneName = (pane) => pane === 'axial' ? 'transverse' : pane;

// ---- planner overlay (drawn on the source window) ----
function drawPlannerOverlay(g, scan, map) {
  const pl = ctx.S.ct.mpr.plan; if (!pl) return;
  const P = pl.srcPlane, disp = (u, v) => obDisp(scan, P, map, u, v);
  g.save();
  if (pl.mode === 'parallel') {
    const cr = pl.crop;
    const c1 = disp(cr.cu - cr.hw, cr.cv - cr.hh), c2 = disp(cr.cu + cr.hw, cr.cv - cr.hh), c3 = disp(cr.cu + cr.hw, cr.cv + cr.hh), c4 = disp(cr.cu - cr.hw, cr.cv + cr.hh);
    g.strokeStyle = '#35c6d6'; g.fillStyle = 'rgba(53,198,214,0.12)'; g.lineWidth = 1.6;
    g.beginPath(); g.moveTo(c1[0], c1[1]); g.lineTo(c2[0], c2[1]); g.lineTo(c3[0], c3[1]); g.lineTo(c4[0], c4[1]); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = '#35c6d6'; [c1, c2, c3, c4].forEach(pt => { g.beginPath(); g.arc(pt[0], pt[1], 4.5, 0, Math.PI * 2); g.fill(); });
    const cc = disp(cr.cu, cr.cv); symCircleX(g, cc[0], cc[1]);
  } else {
    // Always a teal, fully-resizable rectangle: LENGTH (along the red slice line) sets the recon's
    // in-plane extent; WIDTH (perpendicular) sets the scroll range — scrolling sweeps the red line
    // across the box in the double-arrow direction. End handles = length, side handles = width.
    const c = Math.cos(pl.ang), s = Math.sin(pl.ang), hl = pl.len / 2, hw = Math.max(8, pl.wid / 2);
    const corner = (a, b) => disp(pl.cu + c * a - s * b, pl.cv + s * a + c * b);
    const p1 = corner(hl, hw), p2 = corner(hl, -hw), p3 = corner(-hl, -hw), p4 = corner(-hl, hw);
    const e1 = disp(pl.cu + c * hl, pl.cv + s * hl), e2 = disp(pl.cu - c * hl, pl.cv - s * hl);
    g.strokeStyle = '#35c6d6'; g.fillStyle = 'rgba(53,198,214,0.14)'; g.lineWidth = 1.6;
    g.beginPath(); g.moveTo(p1[0], p1[1]); g.lineTo(p2[0], p2[1]); g.lineTo(p3[0], p3[1]); g.lineTo(p4[0], p4[1]); g.closePath(); g.fill(); g.stroke();
    g.strokeStyle = '#ff4d4d'; line(g, e1[0], e1[1], e2[0], e2[1]);                     // current-slice (red) line
    g.fillStyle = '#35c6d6';
    [e1, e2].forEach(pt => { g.beginPath(); g.arc(pt[0], pt[1], 4.5, 0, Math.PI * 2); g.fill(); });   // length handles
    const s1 = disp(pl.cu - s * hw, pl.cv + c * hw), s2 = disp(pl.cu + s * hw, pl.cv - c * hw);
    [s1, s2].forEach(pt => { g.beginPath(); g.arc(pt[0], pt[1], 4.5, 0, Math.PI * 2); g.fill(); });    // width handles
    const mid = disp(pl.cu, pl.cv), ldx = e2[0] - e1[0], ldy = e2[1] - e1[1];          // arrow ⟂ the DISPLAYED line
    symDoubleArrow(g, mid[0], mid[1], Math.atan2(ldx, -ldy));                           // scroll (advance) direction
  }
  g.restore();
}
function symDoubleArrow(g, x, y, ang) {
  const c = Math.cos(ang), s = Math.sin(ang), L = 16, hd = 5;
  g.save(); g.strokeStyle = '#ffcf7a'; g.fillStyle = '#ffcf7a'; g.lineWidth = 2.2; g.lineCap = 'round';
  line(g, x - c * L, y - s * L, x + c * L, y + s * L);
  [[1, x + c * L, y + s * L], [-1, x - c * L, y - s * L]].forEach(([d, hx, hy]) => {
    const bx = hx - d * c * hd, by = hy - d * s * hd, px = -s * hd, py = c * hd;
    g.beginPath(); g.moveTo(hx, hy); g.lineTo(bx + px, by + py); g.lineTo(bx - px, by - py); g.closePath(); g.fill();
  });
  g.restore();
}
function symCircleX(g, x, y) {
  const r = 9; g.save(); g.strokeStyle = '#ffcf7a'; g.lineWidth = 2.2; g.lineCap = 'round';
  g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.stroke();
  line(g, x - r * 0.6, y - r * 0.6, x + r * 0.6, y + r * 0.6); line(g, x + r * 0.6, y - r * 0.6, x - r * 0.6, y + r * 0.6);
  g.restore();
}
// Drag / rotate / resize the localizer on the source window.
function plannerPointerDown(e, cv, wi) {
  const scan = mprScan(), m = ctx.S.ct.mpr, pl = m.plan; if (!scan || !pl) return;
  const P = pl.srcPlane, map = paneMapping(scan, P, cv);
  e.preventDefault(); try { cv.setPointerCapture(e.pointerId); } catch (_) {}
  const at = (ev) => { const { px, py } = evtToCanvas(ev, cv); return obClickAB(scan, P, map, px, py); };
  const a0 = at(e); let mode = null, grab = null, endSign = 1;
  if (pl.mode === 'parallel') {
    const cr = pl.crop, dx = a0.cu - cr.cu, dy = a0.cv - cr.cv, tol = Math.max(5, Math.min(cr.hw, cr.hh) * 0.35);
    if (Math.abs(Math.abs(dx) - cr.hw) < tol && Math.abs(Math.abs(dy) - cr.hh) < tol) mode = 'corner';
    else if (Math.abs(dx) < cr.hw && Math.abs(dy) < cr.hh) { mode = 'move'; grab = { ou: dx, ov: dy }; }
  } else {
    const c = Math.cos(pl.ang), s = Math.sin(pl.ang), du = a0.cu - pl.cu, dv = a0.cv - pl.cv;
    const along = du * c + dv * s, perp = -du * s + dv * c, hl = pl.len / 2, hw = pl.wid / 2;
    const tol = Math.max(5, pl.len * 0.14), ptol = Math.max(6, hw * 0.3);
    if (Math.abs(along) <= hl + tol && Math.abs(perp) <= hw + ptol) {
      if (Math.abs(along) > hl - tol) { mode = 'end'; endSign = Math.sign(along) || 1; }        // grab an end → length + rotate
      else if (Math.abs(perp) > hw - ptol) mode = 'side';                                       // grab a long edge → width
      else { mode = 'move'; grab = { ou: du, ov: dv }; }
    } else mode = 'slide';                                         // click off the box → slide the plane along its normal
  }
  const move = (ev) => {
    const ab = at(ev);
    if (pl.mode === 'parallel') {
      if (mode === 'corner') { pl.crop.hw = Math.max(20, Math.abs(ab.cu - pl.crop.cu)); pl.crop.hh = Math.max(20, Math.abs(ab.cv - pl.crop.cv)); }
      else if (mode === 'move') { pl.crop.cu = ab.cu - grab.ou; pl.crop.cv = ab.cv - grab.ov; }
    } else if (mode === 'end') {
      const vu = (ab.cu - pl.cu) * endSign, vv = (ab.cv - pl.cv) * endSign, d = Math.hypot(vu, vv);
      if (d > 1) { pl.ang = Math.atan2(vv, vu); pl.len = clampV(2 * d, 20, scan.fovMM * 1.6); } recomputePlanPlane(scan);
    } else if (mode === 'side') {                                  // resize the oblique box width (recon depth extent)
      const s2 = Math.sin(pl.ang), c2 = Math.cos(pl.ang), perp = -(ab.cu - pl.cu) * s2 + (ab.cv - pl.cv) * c2;
      const g2 = mprGeom(scan), maxW = (pl.srcPlane === 'axial' ? scan.fovMM : g2.zExt) * 1.2;
      pl.wid = clampV(2 * Math.abs(perp), 20, maxW);
    } else if (mode === 'move') { pl.cu = ab.cu - grab.ou; pl.cv = ab.cv - grab.ov; }
    else if (mode === 'slide') { const c = Math.cos(pl.ang), s = Math.sin(pl.ang), perp = -(ab.cu - pl.cu) * s + (ab.cv - pl.cv) * c; pl.cu += -s * perp; pl.cv += c * perp; }
    drawReconWindow(scan, wi); renderReconPlanLive();
  };
  const up = () => { cv.removeEventListener('pointermove', move); cv.removeEventListener('pointerup', up); cv.removeEventListener('pointercancel', up); };
  cv.addEventListener('pointermove', move); cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
}
// ---- live recon-planner table (below the scan-group selector; recon-page only) ----
function planSymbolHTML() {
  const pl = ctx.S.ct.mpr.plan; if (!pl) return '';
  if (pl.mode === 'parallel') return RB_XCIRC + '<span class="rpl-sym-lbl">' + rpPlaneLabel(paneToPlaneName(pl.srcPlane)) + ' — crop</span>';
  if (pl.plane === 'oblique') return rbArrow(false) + '<span class="rpl-obl">Oblique</span>';
  return rbArrow(false) + '<span class="rpl-sym-lbl">' + rpPlaneLabel(pl.plane) + '</span>';
}
function renderReconPlanLive() {
  const box = ctx.$('ctReconPlanLive'), pl = ctx.S.ct.mpr.plan; if (!box) return;
  if (!pl) { box.classList.remove('show'); box.innerHTML = ''; return; }
  box.classList.add('show');
  const p = pl.params;
  // Selecting the plane the source image is already in = crop mode (no separate Parallel button).
  const planeChoices = [{ v: 'transverse', l: 'Transverse' }, { v: 'sagittal', l: 'Sagittal' }, { v: 'coronal', l: 'Coronal' }];
  const cur = pl.mode === 'parallel' ? paneToPlaneName(pl.srcPlane) : pl.plane;
  const seg = planeChoices.map(pc => '<button class="rpl-seg' + (pc.v === cur ? ' on' : '') + '" data-plane="' + pc.v + '">' + pc.l + '</button>').join('');
  const chip = (act, txt) => '<button class="rpl-chip" data-p="' + act + '">' + txt + '</button>';
  box.innerHTML = '<div class="rpl-head"><span class="rpl-title">New reconstruction</span>'
    + '<span class="rpl-src">on Window ' + (pl.src + 1) + ' · ' + PLANE_LABEL[pl.srcPlane] + '</span>'
    + '<span class="rpl-sym">' + planSymbolHTML() + '</span></div>'
    + '<div class="rpl-planes">' + seg + '</div>'
    + '<div class="rpl-fields">'
    + chip('thk', fmtNum(p.thk) + ' mm') + chip('interval', fmtNum(p.interval) + ' mm')
    + chip('algo', rpAlgoLabel(p.algo)) + '<button class="rpl-chip' + (p.mar ? ' on' : '') + '" data-p="mar">MAR ' + (p.mar ? 'ON' : 'OFF') + '</button>'
    + chip('ww', 'WW ' + Math.round(p.ww)) + chip('wl', 'WL ' + Math.round(p.wl)) + '</div>'
    + '<div class="rpl-actions"><button class="rpl-create" data-p="create">Create recon</button>'
    + '<button class="rpl-cancel" data-p="cancel">Cancel</button></div>';
}
function wireReconPlanLive() {
  const box = ctx.$('ctReconPlanLive'); if (!box) return;
  box.addEventListener('click', (e) => {
    const scan = mprScan(), pl = ctx.S.ct.mpr.plan; if (!scan || !pl) return;
    const seg = e.target.closest('.rpl-seg');
    if (seg) { setPlanPlane(scan, seg.dataset.plane); renderReconPlanLive(); drawReconWindow(scan, pl.src); return; }
    const b = e.target.closest('[data-p]'); if (!b) return;
    const act = b.dataset.p, p = pl.params, done = () => { renderReconPlanLive(); };
    const type = (label, curv, apply) => openTypedPopup(label, curv, (v) => { apply(sanitizeNum(v, curv)); done(); });
    if (act === 'create') commitReconPlan();
    else if (act === 'cancel') cancelReconPlan();
    else if (act === 'mar') { p.mar = !p.mar; done(); }
    else if (act === 'algo') openStationPopup('Processing algorithm', RP_ALGOS.map((a, i) => i), Math.max(0, RP_ALGOS.findIndex(a => a.v === p.algo)), (i) => RP_ALGOS[i].l, (i) => { p.algo = RP_ALGOS[i].v; done(); });
    else if (act === 'thk') type('Slice thickness (mm)', fmtNum(p.thk), (v) => { p.thk = clampV(v, 0.5, 50); });
    else if (act === 'interval') type('Slice interval (mm)', fmtNum(p.interval), (v) => { p.interval = clampV(v, 0.1, 50); });
    else if (act === 'ww') type('Window width (WW)', Math.round(p.ww), (v) => { p.ww = clampV(Math.round(v), 1, 4000); });
    else if (act === 'wl') type('Window level (WL)', Math.round(p.wl), (v) => { p.wl = clampV(Math.round(v), -1000, 3000); });
  });
}
// Save a window's (unsaved) reconstruction into the scan group's recon list.
function saveReconStart() {
  const scan = mprScan(); if (!scan) return;
  const opts = WINS.filter(wi => { const w = ctx.S.ct.mpr.wins[wi]; return w && w.recon && w.saved === false; })
    .map(wi => ({ label: 'Window ' + (wi + 1) + ' — ' + winRecon(wi).name, wi }));
  if (!opts.length) { setHint('No unsaved reconstruction in any window.'); return; }
  reconPopup('Save which window’s recon to this scan group?', opts, (it) => {
    const w = ctx.S.ct.mpr.wins[it.wi]; if (!w || !w.recon) return;
    scan.recons = scan.recons || []; if (!scan.recons.includes(w.recon)) scan.recons.push(w.recon);
    w.saved = true; drawReconWindow(scan, it.wi); setHint('Reconstruction saved to the scan group.');
  });
}

// ---- busy state (grey controls during a scan) ----
function setBusy(on) {
  ctx.S.ct.busy = on;
  document.body.classList.toggle('ct-busy', on);
  const st = ctx.$('ctStart'), tb = ctx.$('ctTable');
  if (st) st.disabled = on; if (tb) tb.disabled = on;
}

// ---- wiring (called from initCT) ----
function wireStorage() {
  const chk = ctx.$('ctAutoDel');
  if (chk) chk.addEventListener('change', () => {
    ctx.S.ct.autoDelete = chk.checked;
    enforceStorageLimit(); renderStorage();
    if (ctx.S.bayContent === 'slices') ctRenderViewer();
  });
  ctx.$('ctStorageClear')?.addEventListener('click', () => {
    ctx.S.ct.storage.length = ctx.S.ct.shots.length = 0; ctx.S.ct.viewer.scanId = ctx.S.ct.viewer.shot = null;
    renderStorage(); if (ctx.S.bayContent === 'slices') ctRenderViewer();
  });
  ctx.$('ctStorageList')?.addEventListener('click', (e) => {
    const del = e.target.closest('.cs-del');
    if (del) {
      const id = +del.dataset.id, S = ctx.S;
      if (del.dataset.id[0] === 't') { S.ct.shots = S.ct.shots.filter((s) => s.id !== del.dataset.id); if (S.ct.viewer.shot === del.dataset.id) S.ct.viewer.shot = null; }
      const idx = S.ct.storage.findIndex(s => s.id === id);
      if (idx >= 0) { S.ct.storage.splice(idx, 1); if (S.ct.viewer.scanId === id) S.ct.viewer.scanId = null; }
      renderStorage(); if (S.bayContent === 'slices') ctRenderViewer();
      return;
    }
    const open = e.target.closest('.cs-open');
    if (open?.dataset.id[0] === 't') { ctx.S.ct.viewer.shot = open.dataset.id; renderStorage(); ctx.setContent('slices'); }
    else if (open) { ctx.S.ct.viewer.shot = null; ctx.S.ct.viewer.scanId = +open.dataset.id; ctx.S.ct.viewer.slice = 0; renderStorage(); ctx.setContent('slices'); }
  });
  renderStorage();
}

function wireSliceViewer() {
  wireRoi();
  const slider = ctx.$('ctSliceSlider');
  slider?.addEventListener('input', () => { ctx.S.ct.viewer.slice = parseInt(slider.value, 10) || 0; refreshViewer(); });
  const scrollSlices = (dir) => {
    const scan = currentScan(); if (!scan) return;
    ctx.S.ct.viewer.slice = Math.max(0, Math.min(scan.slices.length - 1, ctx.S.ct.viewer.slice + dir));
    refreshViewer();
  };
  ctx.$('ctSlices')?.addEventListener('wheel', (e) => {
    if (!ctx.$('ctSlices').classList.contains('show')) return;
    e.preventDefault(); scrollSlices(e.deltaY > 0 ? 1 : -1);
  }, { passive: false });
  const wl = ctx.$('ctWL'), ww = ctx.$('ctWW');
  wl?.addEventListener('input', () => { ctx.S.ct.viewer.wl = parseInt(wl.value, 10); refreshViewer(); });
  ww?.addEventListener('input', () => { ctx.S.ct.viewer.ww = parseInt(ww.value, 10); refreshViewer(); });
  ctx.$('ctWLPresets')?.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-wl]'); if (!b) return;
    const v = ctx.S.ct.viewer; v.wl = +b.dataset.wl; v.ww = +b.dataset.ww;
    if (wl) wl.value = v.wl; if (ww) ww.value = v.ww;
    refreshViewer();
  });
  ctx.$('ctScanSel')?.addEventListener('change', (e) => {
    ctx.S.ct.viewer.scanId = +e.target.value; ctx.S.ct.viewer.slice = 0; renderStorage(); refreshViewer();
  });
  ctx.$('ctReconScanSel')?.addEventListener('change', (e) => {
    ctx.S.ct.viewer.scanId = +e.target.value; ctRenderRecons();
  });
}

/* ============================================================================
   THE VENDOR CONSOLES' CONNECTION
   ============================================================================
   Each scanner has its own console (ctConsole.js, ctConsole2.js), which draws the screens and holds the
   exam; everything it does to the scanner goes through here. A console group is an ordinary scan group whose settings are read off g.v. */
let console_ = null;                                   // the console in use
const consoles = {};                                   // each scanner's, once built
const consoleKey = (k) => { if (console_) console_.key(k); };
// a console group's acquisition fields, box and mA, from its prescription (g.v, g.autoMA, the recons)
function readPrescription(g) {
  Con.followR1(g.recons.map((q) => Object.getPrototypeOf(q)));
  const v = g.v, c = ctx.S.ct, len = Math.max(1, c.scanLen), sf = scoutFov(), r = g.recons[0], det = Con.detector(v);
  g.kv = v.kv; g.rotSpeed = v.rot; g.sliceThk = v.thk; g.interval = Con.isHelical(v) ? v.interval : v.thk; g.pitch = Con.isHelical(v) ? Con.pitchOf(v) : 1;
  g.detRows = det.rows; g.beamColl = v.cov; g.tilt = v.tilt; g.delay = v.prep || 0; g.scanType = 'helical'; g.delayMode = 'time';
  g.sfovName = v.sfov; g.sfovMM = Con.sfovOf(v);
  const lo = Math.min(v.start, v.end), hi = Math.max(v.start, v.end, lo + 1), half = Math.min(r.dfov * 10, g.sfovMM) / 2 / sf, x = 0.5 + r.rl / sf, y = 0.5 - r.ap / sf;
  g.box = { top: (lo - scanStartMM()) / len, bot: (hi - scanStartMM()) / len, apL: x - half, apR: x + half, latL: y - half, latR: y + half };
  g.recons.forEach((q, i) => { q.mar = !!v.mar; if (!i) { q.thk = v.thk; q.interval = g.interval; } });
  setConsoleMA(g);
}
function setConsoleMA(g) {
  const m = g.autoMA; if (!m) return;
  g.ma = Math.max(1, Math.round(Con.meanMA(m, m.auto ? groupDw(g) : null, phantomFor(g.sfovMM))));
}
// a drag on the localizer writes back into the prescription, on whole images: `edge` is the end that was
// dragged ('lo', 'hi'), 'across' for the field of view, or nothing for the whole box
function consoleFromBox(g, edge) {
  const v = g.v, len = ctx.S.ct.scanLen, sf = scoutFov(), b = g.box, up = v.end < v.start, step = Con.isHelical(v) ? v.interval : v.thk;
  const lo = Math.round(scanStartMM() + b.top * len), n = Math.max(1, Math.round((b.bot - b.top) * len / step)), hi = +(lo + n * step).toFixed(3);
  const anchorHi = Math.round(scanStartMM() + b.bot * len), keepHi = edge === 'lo';
  const L = keepHi ? +(anchorHi - n * step).toFixed(3) : lo, H = keepHi ? anchorHi : hi;
  if (edge === 'across') { /* the range stays */ } else if (Con.isCine(v)) { v.start = lo; v.end = lo + v.cov - v.thk; } else { v.start = up ? H : L; v.end = up ? L : H; }
  const r = Object.getPrototypeOf(g.recons[0]); r.rl = +(((b.apL + b.apR) / 2 - 0.5) * sf).toFixed(1); r.ap = +((0.5 - (b.latL + b.latR) / 2) * sf).toFixed(1); r.dfov = +Math.min((b.apR - b.apL) * sf / 10, g.sfovMM / 10).toFixed(1);
  Con.followR1(g.recons.map((q) => Object.getPrototypeOf(q)));
  emit('drag', { g, edge });
}
const offGroup = () => { const g = defaultGroups()[1]; g.on = false; return g; };
const bridge = {
  get S() { return ctx.S; }, get ct() { return ctx.S.ct; }, get contrast() { return ctx.S.contrast; },
  // the ECG monitor: its signal (null: none), the trace of it, and the pads taken off with the patient
  ecg: { signal: () => ecg.signal(), trace: (...a) => ecg.trace(...a), clear: () => ecg.clear() },
  $: (id) => ctx.$(id), ctx: () => ctx, Sound,
  sym: SYM, get electrons() { return isElectrons(); },
  attach(hook, voice) { conHook = hook; conVoice = voice; },
  setSubject: async (s) => { if (ctx.S.subject === s) return; const sel = ctx.$('subjectSel'); if (sel) sel.value = s; await ctx.setSubject(s); },
  // the series on the console becomes the scanner's groups: groups = [{ v, ma, recons }], or one set of recons shared by all
  load(groups, recons, active = 0) {
    const c = ctx.S.ct, eng = groups.map((q) => ({ ...defaultGroups()[0], on: true, vis: true, cg: 0, v: q.v || q, autoMA: q.ma,
      recons: (q.recons || recons).map((r, i) => Object.assign(Object.create(r), { plane: r.apps === 'Coronal' ? 'coronal' : r.apps === 'Sagittal' ? 'sagittal' : 'transverse', algo: r.apps === 'MIP' ? 'mip' : 'standard', mar: !!(q.v || q).mar, subTop: 0, subBot: 1, ...(i ? {} : { thk: (q.v || q).thk, interval: Con.isHelical(q.v || q) ? (q.v || q).interval : (q.v || q).thk }) })) }));
    eng.forEach((g, i) => { g.cg = i; });
    while (eng.length < N_GROUPS) eng.push(offGroup());
    c.groups = eng; c.activeGroup = Math.min(active, groups.length - 1); c.activeRecon = -1; c.plan.targetX = c.plan.targetY = c.plan.committedX = c.plan.committedY = 0;
    this.sync();
  },
  // after any edit: the acquisition fields again, then the localizer and the couch's target
  sync() {
    const c = ctx.S.ct; for (const g of c.groups) if (g.v) readPrescription(g);
    if (c.scoutsReady && c.phase === 'planning') { renderScanBoxes(); updatePlan(); }
  },
  setActive(i) { ctx.S.ct.activeGroup = i; if (ctx.S.ct.scoutsReady) { renderScanBoxes(); renderSfovLines(); } },
  dose: (i) => doseOf(grp(i)), monitorDose: (g, n) => monitorDose(g, n, ctx.S.subject), ma: (i) => grp(i).ma,
  // the most CTDIvol gathered at one level by everything that is on
  peak() { return studyDoseCheck().peak ?? 0; },
  setScout(start, end) { const c = ctx.S.ct; c.scanType = 'helical'; c.scanStart = Math.min(start, end); c.scanLen = Math.max(20, Math.abs(end - start)); updateScanMarkers(); updateCTReadouts(); updateConsoleFlash(); },
  // (rows.here: the couch has been driven to where the first pass begins)
  scouts: (rows) => { if (rows.more) setPhase('idle'); return rows.here ? acquireScouts(rows) : startScouts(rows); },
  windowScouts(ww, wl, only) { for (const [id, d] of [['scoutAP', lastAP], ['scoutLAT', lastLAT]]) { if (only && id !== only) continue; const cv = ctx.$(id); cv.scoutW = ww; cv.scoutL = wl; if (d || lastAP || lastLAT) drawScout(cv, d || lastAP || lastLAT); } },
  layoutScouts: () => layoutScouts(), showScouts: (on) => showScouts(on),
  // the couch: where a group starts, whether it stands at a position, and a glide to one
  // (and the first and last position it can reach)
  reach: () => [clampTablePosMM(-1e5), clampTablePosMM(1e5)],
  startOf: (i) => groupStartPos(grp(i)), near: (mm) => Math.abs(ctx.S.ct.tablePos - clampTablePosMM(mm)) <= 1, moving: () => movingToScan, glide: (mm) => (movingToScan ? Promise.resolve() : glideCouch(clampTablePosMM(mm), {})), moveSpeed: () => tableSpec().moveSpeedMMPS,
  scoutFov: () => scoutFov(), couchHeight: () => (ctPatientY() - backDropU() - FLOOR_Y) * MM_PER_UNIT, get scoutReady() { return ctx.S.ct.scoutsReady; },
  // the group's own mA along its range, as the scan will modulate it
  profile: (i) => { const g = grp(i), d = g.autoMA?.auto ? groupDw(g) : null; return d && d.map((w) => Con.autoMA(g.autoMA, w, phantomFor(g.sfovMM))); },
  spin: (rot) => { if (rot) startGantrySpin(rot); else stopGantrySpin(); },
  // the gantry comes up to a speed over some seconds, or runs down (0), without x-rays
  gantry: (rot, secs) => { if (rot) gantryUp(rot, secs); else gantryDown(); }, keepTurning: (on) => { spinOn = on; }, spun: () => spinTo > 0 && performance.now() >= spinEnd,
  // the gantry's own display: the patient, and the procedure with its landmark
  gantryName(name, proc = null) { ctx.S.ct.gantryName = name; ctx.S.ct.gantryProc = proc; updateGantryDisplays(); },
  // a coronal view of a stored scan, to set a retrospective range on
  coronal: (scan) => ({ ...reconSliceImage(scan, { pane: 'coronal' }, 0, { thk: 5, algo: 'standard' }), ...(({ z0, zExt }) => ({ z0, zExt }))(mprGeom(scan)) }),
  tilt(deg) { setGantryTilt?.(deg); ctx.S.ct.gantryTilt = deg; updateGantryDisplays(); },
  run: (opts) => runScan({ ...opts, groups: opts.groups || ctx.S.ct.groups.filter((g) => g.on) }),
  // Pause holds the next scout or group (`held`); a scan under way finishes
  pause(on) { holding = !!on; if (on) stopPanelTimer(); }, scoutSpeed: SCOUT_SPEED_MMPS,
  // Stop Scan: whatever is running ends; localizers already taken are kept
  stop() {
    holding = false; const c = ctx.S.ct, had = c.scoutsReady; cancelScout(); cancelScan(); stopGantrySpin(); setBusy(false); setProgress(null); Sound.stopScan(); Sound.stopTableSound(); stopTableMove(); stopPanelTimer(); showPreviewBadge(false);
    room?.xray(false); emit('xray', false); ctx.ctLiveView(false); setConsoleEnabled(true);
    if (had) { setPhase('planning'); showScanBoxes(true); renderScanBoxes(); } else { setPhase('idle'); ctx.setContent('3d'); }
    ctx.syncScene();
  },
  newExam: () => resetCTSession(true),
  /* The scanner made ready for a protocol. The couch stays where it is, and a zero already set still counts. When the
     protocol brings its own patient, that patient is laid with its landmark on the zero that was set. */
  async prepare(subject, ref, keep = true) {
    const c = ctx.S.ct, had = keep && c.isocentred, y = c.tableY, was = ctx.S.subject; if (subject) await this.setSubject(subject);
    const other = ctx.S.subject !== was; resetCTSession(true, keep && !other); if (!other || !had) return;
    const mm = landDepth(ctx.S.subject, ref); if (mm == null) return;
    this.layAt(mm); c.isoZ = c.patient.z; c.tablePos = 0; c.zeroX = c.patient.x; c.isocentred = true; const hl = tableYLimits(); c.tableY = clampV(y, hl.lo, hl.hi); ctx.syncScene(); updateCTReadouts(); updateConsoleFlash();
  },
  // the couch where this many mm down the patient lies under the lights
  layAt(mm) { const c = ctx.S.ct; c.patient.z = clampPatientZ(ctx.S.voxelModel.extentMM[2] / 20 - mm / MM_PER_UNIT); c.tablePos = (c.isoZ - c.patient.z) * MM_PER_UNIT; ctx.syncScene(); },
  // the console's live picture: the room from the tube, painted into a canvas (null: off), from the top or the side
  // (seldom, while nothing moves)
  feed(cv, view = 'ap', slow = false) { ctx.S.ct.feed = cv && { cv, view, slow }; },
  // a scout as it was taken, on a canvas of its own, head up
  paintScout(cv, shot, ww, wl) { cv.scoutW = ww; cv.scoutL = wl; drawScout(cv, shot.data); },
  // a study at one location, over and over (Smart Prep): each sample is the slice as the contrast has it now
  monitor(loc, { sfovMM, dfovMM, rl, ap }) {
    const c = ctx.S.ct, sf = scoutFov(), half = dfovMM / 2 / sf, n = (loc - scanStartMM()) / c.scanLen;
    const g = { ...defaultGroups()[0], monitor: true, detRows: 8, beamColl: 5, sliceThk: 5, sfovMM, box: { top: n, bot: n + 1 / c.scanLen, apL: 0.5 + rl / sf - half, apR: 0.5 + rl / sf + half, latL: 0.5 - ap / sf - half, latR: 0.5 - ap / sf + half } };
    const hold = c.patient.z; c.patient.z = c.isoZ; const setup = scanSetup(g); setup.positions[0] = loc;
    const geo = reconGeoM(dfovMM, setup.cx || 0, setup.cy ?? ISO_Y, QUICK_RT, sfovMM), h = buildKernel(geo.ds, geo.m.nDet, geo.m.fixedPitch), mu = { ...setup.mu, muMat: null, bhc: null };
    c.patient.z = hold;
    return { g, N: geo.m.gridN, muW: setup.muW, spot: (watch) => vesselSpot(setup, geo, watch), sample() { const z = c.patient.z; c.patient.z = c.isoZ; ctx.contrastLatch?.(); setup.phantom = ctx.buildPhantom(); const img = previewReconSlice(setup, 0, geo, h, mu); c.patient.z = z; return img; } };
  },
  roiHU: (img, N, muW, roi) => btrkROIMeanHU(img, N, muW, roi),
  groupOf: (v) => ctx.S.ct.groups.find((g) => g.v === v),
  // ---- stored scan data
  storage: () => ctx.S.ct.storage, scanOf: (id) => ctx.S.ct.storage.find((s) => s.id === id),
  drop(id) { const st = ctx.S.ct.storage, i = st.findIndex((s) => s.id === id); if (i >= 0) st.splice(i, 1); renderStorage(); }, renderStorage: () => renderStorage(),
  // recon n of a stored scan: how many images it has, and each as it is asked for
  reconSpan(scan, r) { if (r.mpr) return { ...r.mpr, axis: 'mpr' }; if (scan.slices.length > scan.nz || scan.nz < 2) return { raw: true, count: scan.slices.length }; const a = winAxis(scan, r); if (r.from != null && a.axis === 'z') { a.lo = Math.max(a.lo, Math.min(r.from, r.to)); a.hi = Math.min(a.hi, Math.max(r.from, r.to)); a.down = r.to < r.from; } return { ...a, count: Math.max(1, Math.round((a.hi - a.lo) / a.step) + 1) }; },
  reconImage(scan, r, k) {
    const s = this.reconSpan(scan, r); r.lazy ||= new Map(); if (r.lazy.has(k)) return r.lazy.get(k);
    let im; const N = scan.gridN;
    if (r.mpr) im = this.reformat(r.vol || scan, r, r.mpr.from + k * r.mpr.step);
    else if (s.raw) { const sl = scan.slices[Math.min(k, scan.slices.length - 1)], flip = new Float32Array(N * N); for (let y = 0; y < N; y++) flip.set(sl.mu.subarray((N - 1 - y) * N, (N - y) * N), y * N); im = { data: Con.imageFilter(flip, N, N, r, scan.muWater), w: N, h: N, pos: sl.d, t: sl.t }; }
    else { const down = s.axis === 'z' && (s.down ?? scan.dz < 0), pos = Math.min(s.hi, Math.max(s.lo, down ? s.hi - k * s.step : s.lo + k * s.step)); im = { ...reconSliceImage(scan, r, pos, reconPrm(r)), pos }; }
    if (r.lazy.size > 160) r.lazy.delete(r.lazy.keys().next().value); r.lazy.set(k, im); return im;
  },
  /* ---- reformats: planes through a stored volume (core/ctConsole.js: reformatPlan). A plane is
     coronal, sagittal, axial, or turned about the R/L axis; `pos` is its place along its normal, or its angle. */
  reformat(scan, r, pos) {
    const g = mprGeom(scan), a = pos * Math.PI / 180, turn = r.plane === 'rotate', fov = r.fov || g.fov;
    const u = r.plane === 'sagittal' ? [0, -1, 0] : [1, 0, 0], v = r.plane === 'axial' ? [0, 1, 0] : turn ? [0, Math.sin(a), -Math.cos(a)] : [0, 0, -1], n = r.plane === 'sagittal' ? [1, 0, 0] : r.plane === 'axial' ? [0, 0, 1] : turn ? [0, Math.cos(a), Math.sin(a)] : [0, 1, 0];
    const vExt = r.plane === 'axial' || turn ? fov : g.zExt, C0 = r.at || [0, 0, 0], ob = { u, v, n, fov, vExt, C: r.plane === 'axial' ? [C0[0], C0[1], -(g.z0 + g.zExt / 2)] : C0 };
    const im = obliqueImageBasis(scan, ob, turn ? 0 : pos, { thk: r.thk, algo: r.algo }); return { data: Con.imageFilter(im.data, im.w, im.h, r, scan.muWater), w: im.w, h: im.h, pos };
  },
  // the patient's outline in a volume, mm about its centre: everything denser than `hu`
  outline(scan, hu) {
    const N = scan.gridN, p = scan.fovMM / N, cut = scan.muWater * (1 + hu / 1000), q = 3, zs = Math.max(1, Math.floor(scan.nz / 24)); let x0 = N, x1 = -1, y0 = N, y1 = -1; const hx = new Uint32Array(N), hy = new Uint32Array(N);
    for (let z = 0; z < scan.nz; z += zs) for (let y = 0; y < N; y += q) for (let x = 0; x < N; x += q) if (scan.vol[(z * N + y) * N + x] > cut) { hx[x]++; hy[y]++; }
    for (let i = 0; i < N; i += q) { if (hx[i] > 4) { x0 = Math.min(x0, i); x1 = i; } if (hy[i] > 4) { y0 = Math.min(y0, i); y1 = i; } }
    const mm = (i) => +((i - (N - 1) / 2) * p).toFixed(1), g = mprGeom(scan); return { x: x1 < 0 ? [-scan.fovMM / 2, scan.fovMM / 2] : [mm(x0), mm(x1)], y: y1 < 0 ? [-scan.fovMM / 2, scan.fovMM / 2] : [mm(y0), mm(y1)], z: [g.z0, g.z0 + g.zExt], fov: scan.fovMM };
  },
  // groups scanned end to end, as one volume in slice order
  joinScans(list) {
    if (list.length === 1) return list[0]; const a = list[0], NN = a.gridN * a.gridN, step = Math.abs(a.dz) || 1, at = [];
    for (const e of list) for (let k = 0; k < e.nz; k++) at.push({ e, k, z: e.z0 + k * e.dz });
    at.sort((p, q) => p.z - q.z); const keep = at.filter((p, i) => !i || p.z - at[i - 1].z > step * 0.4), vol = new Float32Array(NN * keep.length); keep.forEach((p, i) => vol.set(p.e.vol.subarray(p.k * NN, (p.k + 1) * NN), i * NN));
    return Object.assign(Object.create(a), { vol, nz: keep.length, z0: keep[0].z, dz: (keep.at(-1).z - keep[0].z) / Math.max(1, keep.length - 1) || step });
  },
  target_: (scan, r) => { const a = scan.recons[0]; return { dfov: Math.min(scan.fovMM, r.dfov * 10), offRL: r.rl - (a.rl || 0), offAP: r.ap - (a.ap || 0) }; },
};
// (one function each: `a ? import(x) : import(y)` is folded into a single import by the build, which then
// fetches only the second one's style sheet)
const LOAD = { electrons: () => import('./ctConsole.js'), cannon: () => import('./ctConsole2.js') };
// the console of the scanner in the room: the other one's exam ends with it
async function useConsole() {
  const kind = isElectrons() ? 'electrons' : 'cannon'; if (console_ && console_ === consoles[kind]) return;
  if (console_) { if (['scanning', 'scout', 'tracking'].includes(ctx.S.ct.phase)) bridge.stop(); console_.leave(); console_ = null; conHook = null; resetCTSession(true); setGantryTilt?.(0); }
  if (!consoles[kind]) { const m = await during('Loading the console', LOAD[kind]()); consoles[kind] ||= m.initConsole(bridge); }
  if (!vendorIface() || (isElectrons() ? 'electrons' : 'cannon') !== kind) return;      // changed again meanwhile
  console_ = consoles[kind]; console_.start();
}
export async function ctSetIface(iface) {
  const c = ctx.S.ct; if ((c.iface || 'radsim') === iface) return;
  if (c.phase === 'scanning' || c.phase === 'scout' || c.phase === 'tracking') bridge.stop();
  c.iface = iface; document.body.classList.toggle('ct-viface', iface === 'vendor');
  const pov = c.pov; resetCTSession(true, true); if (ctx.S.bayContent !== '3d') { ctx.setContent('3d'); ctx.setCTPov(pov); }   // the camera stays where it is
  setGantryTilt?.(0); c.scanType = 'helical'; ctApplyVendor(); applyProtocol(c.protocol || 'whole');
  if (iface === 'vendor') await useConsole(); else { console_?.leave(); console_ = conHook = null; }
  document.querySelectorAll('#ctIfaceSeg [data-iface]').forEach((b) => b.classList.toggle('on', b.dataset.iface === iface));
}
export const ctOpenConsole = () => console_?.open();
