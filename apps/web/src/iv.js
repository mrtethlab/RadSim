/* ============================================================================
   IV ROOM — placing a peripheral IV for contrast (core/ivSim.js is the procedure engine;
   data/iv.json holds every number and the three sites' veins).

   The patient is the x-ray room's own arm or hand, lying on an arm board: the upper extremity
   palm up for the antecubital fossa and the radial forearm, the hand palm down for its dorsum.
   Veins, the prep, the mark, a haematoma are painted on a patch laid over the skin of the working
   area (ivArm.js). The things on the table are ivKit.js, the room ivRoom.js, the sounds ivSound.js,
   the site's coordinates core/ivGeometry.js; all but the last are loaded when the mode is opened.
   Nothing passes through the arm: the skin is a distance field (core/skinField.js) that the wings,
   the tubing, the syringe and the dressing lie on, and it gives under the strap and the fingers.
   The learner works with the mouse and a few keys; the screen says only the step, what to know,
   and the controls.

   The site's own coordinates, in which everything here is measured: `a` cm along the limb
   (toward the heart), `l` cm across it (lateral on the arm, radial on the hand), on the skin.
   On a limb `l` is arc length round it, so a vein on the side of the forearm sits on its side.

   The site sets the technique as well as the anatomy: the engine lays the site's own numbers
   over the procedure's (the hand: 10-15°, 22-24 G, 1.5 mL/s), and every step, readout and tip
   here asks the attempt (A.P, IV.stepText, IV.errorText) rather than the shared numbers. On
   marking, the room walks up the vein the way the catheter will run and tells the engine how far
   it is to the next valve and to the first joint (the site's avoid zones), and whether the mark
   is over a nerve.
   ============================================================================ */
import cfg from './data/iv.json';
import * as IV from './core/ivSim.js';
import { v3, buildGeometry, nearest, minDist } from './core/ivGeometry.js';
import { during, opening } from './loading.js';
import { play as sfx } from './ivSound.js';

let ctx = null;              // { THREE, S, three, $, showSkin, phantomPose }
let A = null;                // the attempt
let attempts = 0;
const setup = { site: 'antecubital', mode: 'guided', gauge: '20', difficulty: 50 };
let G = null;                // the site's geometry
let R3 = null;               // the room's three.js objects
let limb = null;             // the skin (ivArm.js makeLimb)
let suite = null;            // the treatment room (ivRoom.js), built once
let KIT = null, ARM = null, SUITE = null;  // ivKit.js, ivArm.js, ivRoom.js
let tool = null;
let viewKey = 'overview', viewPinned = null;
let loop = 0, lastT = 0;
const keys = { f: false, space: false };
const ptr = { down: false, button: 0, x: 0, y: 0, t: 0, onPatch: null, last: null, pressT: 0 };
const $ = (id) => document.getElementById(id);
const P = cfg.procedure;
const D = Math.PI / 180;

/* ---------------------------------------------------------------- three.js: the room */
// the models' code, the hand and the room round it: fetched once, when the mode is first opened
let parts = null;
function loadParts() {
  parts ||= Promise.all([import('./ivKit.js'), import('./ivArm.js'), import('./ivRoom.js')]).then(async ([k, a, r]) => {
    suite = r.buildRoom(ctx.three.renderer); await Promise.all([k.loadParts(import.meta.env?.BASE_URL || '/'), suite.ready]); KIT = k; ARM = a; SUITE = r;
    suite.group.visible = false; ctx.three.scene.add(suite.group);
  }).catch((e) => { parts = null; throw e; });
  return parts;
}
function makeRoom() {
  R3 = KIT.buildThings({ renderer: ctx.three.renderer, gauge: setup.gauge }); ctx.three.scene.add(R3.group);
  R3.dress = ARM.buildDressing(R3.M); R3.pool = ARM.buildPool(R3.M); R3.group.add(R3.dress, R3.pool);
  R3.flow = KIT.makeFlow(); Object.assign(R3, { patch: null, rings: [], tilt: 0, tiltTo: 0, join: 0, joinCap: 0, drew: 0, stirred: 0 });
}
function disposeRoom() {
  if (!R3) return;
  limb?.restore(); limb?.clear();
  // (the skin patch's two pictures are its shader's own, which dropThings does not look into)
  R3.patch?.pic.tex.dispose(); R3.patch?.rel.tex.dispose();
  ctx.three.scene.remove(R3.group); KIT.dropThings(R3); R3 = null;
}
// the skin of the arm on show, as something to touch (kept: it takes a moment to make)
const limbs = new Map();
function skinOf(group) {
  group.updateWorldMatrix(true, true); const key = group.uuid + group.matrixWorld.elements.map((v) => v.toFixed(3)).join();
  if (!limbs.has(key)) { if (limbs.size > 3) limbs.clear(); limbs.set(key, ARM.makeLimb(group)); }
  return limbs.get(key);
}
function buildPatch() { R3.patch = ARM.buildPatch(G, R3.group, { light: suite.sun }); limb.clear(); limb.add(R3.patch.mesh); }

// The veins as seen through the skin (ivArm.js veinArt). Costly to make, so made once for each state that
// changes them: the tourniquet's fill in tenths, the difficulty, the attempt.
function veinLayer(fill) {
  const dif = A.difficulty ?? 0.5, fq = Math.round(fill * 10) / 10, key = `${fq}|${dif}|${A.number}|${G.siteKey}`;
  if (dif >= 1) return null;
  if (veinLayer.key !== key || veinLayer.of !== R3.patch) Object.assign(veinLayer, { key, of: R3.patch, out: ARM.veinArt(G, R3.patch, { fill: fq, seed: A.number || 1, show: (f, i) => veinShow(f, i, dif, fq) }) });
  return veinLayer.out;
}
// how much of a vein shows at its i-th point (0..1). What shows is what a real arm shows first: a
// bigger, shallower vein, a fuller one, a junction; and in stretches, not end to end (the stretches
// move from attempt to attempt).
function veinShow(f, i, dif, fill) {
  if (dif <= 0) return 1;
  const [a, l] = f.pts[i];
  const size = Math.min(1.1, Math.max(0.4, f.radius / 2.6));
  const depth = Math.min(1.2, Math.max(0.25, 1.45 - veinDepthAt(f, i) / 5.5));
  let k = f.visibility * size * depth * (0.75 + 0.35 * fill) * 1.25;
  // (the harder the patient, the more the vein comes and goes along its length)
  const amp = Math.min(1, dif * 1.6);
  k *= (1 - amp) + amp * veinWave(f, i);
  if ((f.joins || []).some(([ja, jl]) => Math.hypot(a - ja, l - jl) < 0.8)) k += 0.25;
  const t = (k - (dif - 0.2)) / 0.4;
  return Math.max(0, Math.min(1, t * t * (3 - 2 * t)));
}
// where along a vein it runs nearer the skin (1) or dives (0): this attempt's own pattern
function veinWave(f, i) {
  const ph = (A.number || 1) * 2.399 + f.id.length * 0.7, s = i * 0.2;   // (points every 2 mm)
  return 0.5 + 0.5 * Math.sin(s * 1.9 + ph) * Math.cos(s * 0.71 + ph * 1.3);
}
// a harder patient's veins wander in depth: up near the skin where they show (and are felt
// best), down between — the path between the spots is found by touch
function veinDepthAt(f, i) {
  const amp = Math.min(1, (A?.difficulty ?? 0.5) * 1.6);
  return f.depth * (1 + 0.35 * amp * (1 - 2 * veinWave(f, i)));
}
/* ---- the clean grid: 2 mm cells over a 6 cm square round the mark */
const CG = { n: 31, cell: 0.2 };
const PXCM = () => ARM.PX;
function cleanCells() {
  if (!A.clean.cells) A.clean.cells = new Uint8Array(CG.n * CG.n);
  return A.clean.cells;
}

/* ---------------------------------------------------------------- painting the skin */
function paint() {
  if (!R3?.patch || !A) return;
  const P3 = R3.patch, cells = A.mark && A.clean.cells, s = { veins: veinLayer(A.tq.fill), mark: A.mark ? { a: A.mark.a, l: A.mark.l } : null, bruise: A.hematoma, swell: Math.min(1, A.infiltration / 2) };
  if (cells) {
    // the prep: wet where the pad has been, then dry (drawn into a mask, then laid down once)
    const off = paint.mask || (paint.mask = document.createElement('canvas')), px = PXCM(); off.width = P3.cv.width; off.height = P3.cv.height;
    const o = off.getContext('2d'), half = (CG.n - 1) / 2, w = CG.cell * px * 1.3; o.fillStyle = '#e6b9a8';
    for (let i = 0; i < CG.n; i++) for (let j = 0; j < CG.n; j++) {
      if (!cells[i * CG.n + j]) continue;
      // (cells are in the vein's frame: i along, j across)
      const da = (i - half) * CG.cell, dl = (j - half) * CG.cell, [x, y] = P3.toPx(A.mark.a + da * A.mark.tan[0] - dl * A.mark.tan[1], A.mark.l + da * A.mark.tan[1] + dl * A.mark.tan[0]);
      o.fillRect(x - w / 2, y - w / 2, w, w);
    }
    s.wet = off; s.wetA = A.clean.dry ? 0.02 + 0.6 * Math.max(0, 1 - (A.t - (A.clean.dryAt ?? A.t)) / 12) : 1;
  }
  // the target circle (Guided)
  if (A.mode === 'guided' && A.mark && IV.currentStep(A) === 'clean') s.ring = P.clean.radiusMM / 10;
  if (A.infiltration > 0) { const t = siteOfTip(); s.swellAt = { a: t[0], l: t[1] }; }
  ARM.paintSkin(P3, s);
}
// would a dressing laid at h (7 cm along the vein, 6 across) cover the insertion site and both of
// the catheter's wings?
function dressingCovers(h) {
  const t = A.mark.tan, { THREE } = ctx;
  const inside = (a, l) => {
    const da = a - h.a, dl = l - h.l, along = da * t[0] + dl * t[1], across = -da * t[1] + dl * t[0];
    return Math.abs(along) <= 3.3 && Math.abs(across) <= 2.8;
  };
  if (!inside(A.mark.a, A.mark.l)) return false;
  R3.kit.updateMatrixWorld(true);
  const v = new THREE.Vector3();
  for (const w of R3.wings) {
    const pos = w.geometry.attributes.position;
    for (let i = 0; i < pos.count; i += 7) {
      v.fromBufferAttribute(pos, i).applyMatrix4(w.matrixWorld);
      const { a, l } = G.paramOf(G.fromWorld([v.x, v.y, v.z]));
      if (!inside(a, l)) return false;
    }
  }
  return true;
}
// where the catheter's tip is, on the skin: [a, l]
function siteOfTip() {
  const q = IV.catheterTip(A), m = A.mark;
  const da = q[0] / 10, dl = (q[1] - m.lateral) / 10;
  return [m.a + da * m.tan[0] - dl * m.tan[1], m.l + da * m.tan[1] + dl * m.tan[0]];
}

/* ---------------------------------------------------------------- the needle frame */
// the vein's frame at the mark, in the world: X along the vein (toward the heart), Y across, Z in
function veinFrame() {
  const m = A.mark, E = G.worldAt(m.a, m.l), n = G.normalAt(m.a, m.l);
  const p1 = G.worldAt(m.a + m.tan[0] * 0.3, m.l + m.tan[1] * 0.3);
  let X = v3.norm(v3.sub(p1, E));
  X = v3.norm(v3.sub(X, v3.mul(n, v3.dot(X, n))));
  const Z = v3.mul(n, -1), Y = v3.norm(v3.cross(Z, X));
  // +Y must be the side the engine calls positive: toward +across on the skin
  const pY = G.worldAt(m.a - m.tan[1] * 0.3, m.l + m.tan[0] * 0.3);
  const s = v3.dot(v3.sub(pY, E), Y) < 0 ? -1 : 1;
  return { E, X, Y: v3.mul(Y, s), Z };
}
// an engine point (mm, vein frame) in the world (cm)
function engineToWorld(F, q) {
  return v3.add(F.E, v3.add(v3.mul(F.X, q[0] / 10), v3.add(v3.mul(F.Y, (q[1] - A.mark.lateral) / 10), v3.mul(F.Z, q[2] / 10))));
}
function engineDirWorld(F, d) { return v3.norm(v3.add(v3.mul(F.X, d[0]), v3.add(v3.mul(F.Y, d[1]), v3.mul(F.Z, d[2])))); }
const orient = (obj, pos, dir, up) => KIT.orient(obj, pos, dir, up);

/* ---------------------------------------------------------------- the prep table
   Supplies are opened beside the patient on a steel table: the alcohol swab torn open at its notched
   corner and the swab taken out; the IV's pack peeled open from its tab, the IV lifted out, and its
   seal broken in hand (the catheter slid a millimetre off the needle and back) before it goes to
   the arm. Prep-table frame: X along the limb, Y up, Z toward the patient. */
// (where each thing lies on it, as ivKit.js lays them)
const SWAB_AT = [-13, 0, 4], PACK_AT = [6, 0, -4], KIT_IN_PACK = [5.2, 0.45, 0.78];
const SHARPS_AT = [-10, 0, -7], FLUSH_AT = [-2.5, 0, 6];
const PREP0 = { swab: 'closed', swabT: 0, swabPop: 0, swabLift: 0, pack: 'closed', packT: 0, lift: 0, sealPeak: 0, atSite: false,
  flush: 'closed', flushT: 0, flushLift: 0, capOff: 0, sharps: 'held', nx: 0, ny: 0, fall: 0 };
const PREP = { ...PREP0 };
function resetPrep() { Object.assign(PREP, PREP0); }
const kitAtSite = () => !!A && (A.done.has('seal') || A.needle.inSkin || PREP.atSite);
// the spent needle is in hand, on its way to the sharps container
const sharpsStage = () => !!A && A.needle.shielded && !A.needle.disposed && !A.ended;
const SLEEVE = { L: 15.5 }, LID = { L: 13.6, W: 7.4, x0: -6.8, y: 1.25 };

const prepPoint = (q) => v3.add(R3.prep.O, v3.add(v3.mul(R3.prep.X, q[0]), v3.add(v3.mul(R3.prep.Y, q[1]), v3.mul(R3.prep.Z, q[2]))));
// each frame: everything on the table toward where the learner left it
function animatePrep(dt) {
  if (!R3?.prep) return;
  const k = 1 - Math.exp(-dt * 8), P0 = R3.prep;
  const to = (key, want, dragging) => { if (!dragging) PREP[key] += (want - PREP[key]) * k; };
  to('swabT', PREP.swab === 'closed' ? 0 : 1, ptr.kind === 'tear');
  to('swabPop', PREP.swab === 'closed' ? 0 : 1, false);
  to('swabLift', PREP.swab === 'out' ? 1 : 0, ptr.kind === 'swabOut');
  to('packT', PREP.pack === 'closed' ? 0 : 1, ptr.kind === 'peel');
  to('lift', PREP.pack === 'out' ? 1 : 0, ptr.kind === 'lift');
  to('flushT', PREP.flush === 'closed' ? 0 : 1, ptr.kind === 'flushTear');
  to('flushLift', PREP.flush === 'out' || PREP.flush === 'ready' ? 1 : 0, ptr.kind === 'flushLift');
  to('capOff', PREP.flush === 'ready' ? 1 : 0, ptr.kind === 'flushCap');
  // the swab: its top strip tears off; the pad rides out through the mouth, then up, limp, in the fingers
  const sw = P0.swab;
  if (Math.abs(PREP.swabT - (sw.t ?? -1)) > 1e-4) { sw.setStrip(PREP.swabT); sw.t = PREP.swabT; }
  sw.strip.visible = !(PREP.swab !== 'closed' && PREP.swabT > 0.97);
  const L = PREP.swabLift, out = Math.min(1, L / 0.35), up = Math.max(0, (L - 0.3) / 0.7);
  sw.pad.position.set(0, 0.105 + 3.4 * up, 0.6 - 1.2 * PREP.swabPop - 3.0 * out - 1.2 * up);
  if (Math.abs(up - (sw.bent ?? -1)) > 1e-3) { sw.bendPad(up); sw.bent = up; }
  sw.pad.visible = L < 0.97;
  if (Math.abs(PREP.packT - (P0.lidT ?? -1)) > 1e-4) { R3.setLid(PREP.packT < 1e-3 ? 0 : PREP.packT); P0.lidT = PREP.packT; }
  // the flush: its sleeve torn down its length, the syringe lifted out of it, its white cap twisted off
  const fl = P0.flush, cap = PREP.capOff;
  fl.setSleeve(PREP.flushT, Math.min(1, PREP.flushLift * 1.6));
  fl.syr.position.set(fl.rest[0], fl.rest[1] + 5 * PREP.flushLift, 2.5 * PREP.flushLift);
  fl.wcap.position.set(0.75 + 2.2 * cap, -1.2 * Math.max(0, cap - 0.5) ** 1.5, 0); fl.wcap.rotation.x = 2.4 * Math.min(1, cap * 2);
  fl.wcap.visible = cap < 0.98;
  fl.syr.visible = PREP.flush !== 'ready' || cap < 0.98;
  // used supplies leave the table
  const S = P0.sup;
  S.tq.visible = !(A && (A.tq.on || A.tq.total > 0 || R3.band.visible));
  S.tega.visible = !A?.dressing.placed;
  S.capIn.visible = !(A && (A.cap.on || A.cap.locked));
  S.gz.visible = true;
  placeSpent(dt, k);
}
/* The needle out: held beside the opening of the sharps container, taken over it by the learner, and let go
   (ivKit.js). nx, ny: its middle, from the middle of the opening. */
function placeSpent(dt, k) {
  const sp = R3.prep.spent, H = KIT.SPENT.held;
  sp.visible = PREP.sharps === 'done' || (sharpsStage() && R3.away >= 1);
  if (!sp.visible) { [PREP.nx, PREP.ny] = H; return; }
  if (PREP.sharps === 'done') {
    const was = PREP.fall; PREP.fall += dt;
    if (KIT.fallSpent(R3, PREP.fall, PREP.nx, PREP.ny) && !PREP.landed) { PREP.landed = PREP.fall; sfx('drop'); }
    if (PREP.landed && was < PREP.landed + 0.35 && PREP.fall >= PREP.landed + 0.35) refresh();       // (then on to the next step's view)
    return;
  }
  if (ptr.kind !== 'toBox') { PREP.nx += (H[0] - PREP.nx) * k; PREP.ny += (H[1] - PREP.ny) * k; }
  PREP.yNow = KIT.holdSpent(R3, PREP.nx, PREP.ny);
}
// where the cursor is in the upright plane through the opening: cm along the table, cm up
function overBox(e, canvas, cam) {
  const { THREE } = ctx, P0 = R3.prep, o = prepPoint([SHARPS_AT[0], 0, SHARPS_AT[2] + 0.3]), q = new THREE.Vector3();
  if (!ray(e, canvas, cam).ray.intersectPlane(new THREE.Plane().setFromNormalAndCoplanarPoint(new THREE.Vector3(...P0.Z), new THREE.Vector3(...o)), q)) return null;
  const d = v3.sub(q.toArray(), o); return [v3.dot(d, P0.X), v3.dot(d, P0.Y)];
}
function screenAxis(cam, w, dir) {
  const { THREE } = ctx, r = ctx.three.renderer.domElement.getBoundingClientRect();
  const a = new THREE.Vector3(...w).project(cam), b = new THREE.Vector3(...v3.add(w, dir)).project(cam);
  const dx = (b.x - a.x) * 0.5 * r.width, dy = -(b.y - a.y) * 0.5 * r.height, n = Math.hypot(dx, dy) || 1;
  return { ux: dx / n, uy: dy / n, px: n };
}
const hubWorld = () => worldOfKitPart(R3.hub);
const prepWorldOf = (obj) => { const v = new ctx.THREE.Vector3(); obj.getWorldPosition(v); return [v.x, v.y, v.z]; };
// is the table where this click works now, and on what? Whatever the camera is showing there,
// whatever is in hand (a swab still held after the clean must not leave the IV's pack dead)
function prepJob() {
  if (!A || A.ended) return null;
  return { prepSharps: 'sharps', prepFlush: 'flush', prepSwab: 'swab', prepIV: 'iv', prepSeal: 'iv' }[stepView()] || null;
}
// A press on a cue's ring is on the thing it marks. The ring is drawn over a point of it, often at an edge, and
// from some angles the ray through that point just misses: the ring then asked for a press that did nothing.
const CUE_PX = 28;
const onCue = (e, id) => { const q = document.querySelector(`#ivHot [data-hot="${id}"]`)?.getBoundingClientRect(); return !!q && Math.hypot(e.clientX - q.left - q.width / 2, e.clientY - q.top - q.height / 2) < CUE_PX; };
function prepDown(e, canvas, cam) {
  const P0 = R3.prep, job = prepJob();
  ptr.sx = e.clientX; ptr.sy = e.clientY;
  if (job === 'sharps') {
    const q = PREP.sharps === 'held' && R3.away >= 1 && overBox(e, canvas, cam); if (!q) return;
    ptr.kind = 'toBox'; ptr.at = [canvas, cam]; ptr.grab = [PREP.nx - q[0], PREP.ny - q[1]]; return;
  }
  if (job === 'flush') {
    if (PREP.flush === 'closed') {
      if (!onCue(e, 'cueFlush')) {
        const hit = ray(e, canvas, cam).intersectObject(P0.flush.group, true)[0];
        if (!hit) return;
        const q = P0.flush.group.worldToLocal(hit.point.clone());
        if (q.x > -SLEEVE.L / 2 + 2.5) { toast('Tear it open from its end.'); return; }
      }
      ptr.ax = screenAxis(cam, prepPoint(FLUSH_AT), P0.X); ptr.kind = 'flushTear'; return;
    }
    if (PREP.flush === 'open') { ptr.kind = 'flushLift'; return; }
    ptr.ax = screenAxis(cam, prepWorldOf(P0.flush.wcap), P0.X); ptr.kind = 'flushCap'; return;
  }
  if (job === 'swab') {
    const cued = onCue(e, PREP.swab === 'closed' ? 'cueSwab' : 'cuePad');
    const hit = ray(e, canvas, cam).intersectObject(P0.swab.group, true)[0];
    if (!hit && !cued) return;
    if (PREP.swab === 'closed') {
      const q = cued ? null : P0.swab.group.worldToLocal(hit.point.clone());
      if (q && (q.x > -1.0 || q.z > -0.9)) { toast('Tear it from the notch at the top left.'); return; }
      ptr.ax = screenAxis(cam, prepPoint(SWAB_AT), P0.X); ptr.kind = 'tear'; return;
    }
    ptr.kind = 'swabOut'; return;
  }
  // the IV
  if (A.mode === 'guided' && !A.done.has('clean')) { toast('Clean the site first.'); return; }
  if (A.kit.off) { toast('The catheter came off: take a new kit.'); return; }
  if (PREP.pack === 'closed') {
    if (!onCue(e, 'cueTab')) {
      const hit = ray(e, canvas, cam).intersectObjects([P0.pack.lid, P0.pack.lidBack], false)[0];
      if (!hit) return;
      const q = P0.pack.group.worldToLocal(hit.point.clone());
      if (q.x > LID.x0 + 2.2 || q.z < LID.W / 2 - 2.2) { toast('Peel it from the corner by the triangle.'); return; }
    }
    ptr.ax = screenAxis(cam, prepPoint(PACK_AT), P0.X); ptr.az = screenAxis(cam, prepPoint(PACK_AT), v3.mul(P0.Z, -1));
    ptr.kind = 'peel'; return;
  }
  if (PREP.pack === 'open') { ptr.kind = 'lift'; return; }
  // in hand: Practice and Assessment may take it straight to the arm (the skipped seal is theirs)
  if (A.mode !== 'guided' && !A.done.has('seal')) {
    const h = hitSkin(e, canvas, cam);
    if (h) { PREP.atSite = true; refresh(); return; }
  }
  ptr.ax = screenAxis(cam, hubWorld(), P0.X); ptr.slide0 = A.kit.slide; ptr.kind = 'seal';
}
const PREP_KINDS = ['tear', 'swabOut', 'peel', 'lift', 'seal', 'flushTear', 'flushLift', 'flushCap', 'toBox'];
function prepMove(e) {
  const dx = e.clientX - ptr.sx, dy = e.clientY - ptr.sy, cl = (v) => Math.max(0, Math.min(1, v));
  const along = (a) => dx * a.ux + dy * a.uy;
  if (ptr.kind === 'tear') PREP.swabT = cl(along(ptr.ax) / (ptr.ax.px * 5.5 * 0.75));
  else if (ptr.kind === 'swabOut') PREP.swabLift = cl(Math.hypot(dx, dy) / 140);
  else if (ptr.kind === 'peel') PREP.packT = cl(Math.max(along(ptr.ax), along(ptr.az)) / (ptr.ax.px * LID.L * 0.5));
  else if (ptr.kind === 'lift') PREP.lift = cl(-dy / 130);
  else if (ptr.kind === 'flushTear') PREP.flushT = cl(along(ptr.ax) / (ptr.ax.px * SLEEVE.L * 0.8));
  else if (ptr.kind === 'flushLift') PREP.flushLift = cl(-dy / 130);
  else if (ptr.kind === 'flushCap') PREP.capOff = cl(along(ptr.ax) / (ptr.ax.px * 1.6));
  else if (ptr.kind === 'toBox') { const q = overBox(e, ...ptr.at); if (q) { PREP.nx = Math.max(-12, Math.min(12, q[0] + ptr.grab[0])); PREP.ny = Math.max(6, Math.min(24, q[1] + ptr.grab[1])); } }
  else if (ptr.kind === 'seal') {
    const mm = Math.max(0, ptr.slide0 + along(ptr.ax) / (ptr.ax.px / 10));
    const r = IV.sealSlide(A, mm);
    if (r && r.why) { toast(r.why); ptr.kind = null; return; }
    if (A.kit.off) { sfx('creak'); toast('Too far: the catheter came off.'); ptr.kind = null; refresh(); return; }
    const peak0 = PREP.sealPeak;
    PREP.sealPeak = Math.max(PREP.sealPeak, A.kit.slide);
    if (peak0 < P.seal.breakMinMM && PREP.sealPeak >= P.seal.breakMinMM) { sfx('click'); toast('Seal broken. Slide it back.'); }
    if (PREP.sealPeak >= P.seal.breakMinMM && A.kit.slide <= 0.2) {
      const res = IV.sealRelease(A, PREP.sealPeak);
      ptr.kind = null;
      if (res.ok) sfx('click'); else if (res.why) toast(res.why);
      refresh();
    }
  }
}
function prepUp() {
  const k = ptr.kind;
  if (k === 'tear' && PREP.swabT >= 0.6) { PREP.swab = 'open'; sfx('tear'); refresh(); }
  else if (k === 'swabOut' && PREP.swabLift >= 0.5) { PREP.swab = 'out'; refresh(); }
  else if (k === 'peel' && PREP.packT >= 0.35) { PREP.pack = 'open'; sfx('peel'); refresh(); }
  else if (k === 'lift' && PREP.lift >= 0.5) { PREP.pack = 'out'; refresh(); }
  else if (k === 'flushTear' && PREP.flushT >= 0.6) { PREP.flush = 'open'; sfx('tear'); refresh(); }
  else if (k === 'flushLift' && PREP.flushLift >= 0.5) { PREP.flush = 'out'; refresh(); }
  else if (k === 'flushCap' && PREP.capOff >= 0.6) { PREP.flush = 'ready'; sfx('twist'); refresh(); }
  else if (k === 'toBox') {
    if (Math.abs(PREP.nx) > KIT.SPENT.hole) { toast('Hold it over the hole, then let go.'); return; }
    const r = IV.disposeNeedle(A);
    if (r.ok) { PREP.ny = PREP.yNow ?? PREP.ny; PREP.fall = 0; PREP.landed = 0; PREP.sharps = 'done'; } else if (r.why) toast(r.why);
    refresh();
  }
}
// the step card's own lines while a supply is being opened or put away
function miniStep() {
  if (!A || A.ended || A.finished) return null;
  if (sharpsStage()) return { do: 'Drop the needle in the sharps box.', keys: [['Left-drag', 'over the hole, let go']] };
  if (tool === 'syringe' && PREP.flush !== 'ready') {
    if (PREP.flush === 'closed') return { do: 'Tear the sleeve open, down its length.', keys: [['Left-drag →', 'along it']] };
    if (PREP.flush === 'open') return { do: 'Take the syringe out.', keys: [['Left-drag ↑', 'syringe']] };
    return { do: 'Pull the white cap off its tip.', keys: [['Left-drag →', 'cap']] };
  }
  if (tool === 'pad' && PREP.swab !== 'out') {
    return PREP.swab === 'closed' ? { do: 'Tear the top off, from the notch, left to right.', keys: [['Left-drag →', 'top strip']] }
      : { do: 'Take the swab out.', keys: [['Left-drag', 'swab out']] };
  }
  if (!kitAtSite() && (tool === 'catheter' || IV.currentStep(A) === 'seal')) {
    if (A.kit.off) return { do: 'The catheter came off the needle.', keys: [], newKit: true };
    if (PREP.pack === 'closed') return { do: 'Peel the lid back from the corner by the triangle.', keys: [['Left-drag', 'corner tab']] };
    if (PREP.pack === 'open') return { do: 'Lift the IV out.', keys: [['Left-drag ↑', 'IV']] };
    return { do: 'Slide the catheter 1 mm off the needle, then back.', keys: [['Left-drag →', 'break'], ['Left-drag ←', 'reseat']] };
  }
  return null;
}
// a camera that keeps an area of radius R round t in the clear part of the screen (left of the
// tray, under the step card), looking along -n
// What the overlays take of the view, as fractions of it from each side: the step card at the
// top, the tray on the right (desktop) or along the bottom (phone), the touch pad on a phone.
function overlayInsets() {
  const cv = ctx.three.renderer.domElement.getBoundingClientRect(), W = cv.width || 1, H = cv.height || 1;
  const out = { l: 0, r: 0, t: 0, b: 0 }, cl = (v, m) => Math.max(0, Math.min(m, v));
  const card = $('ivStep')?.getBoundingClientRect();
  if (card && card.height) out.t = cl((card.bottom - cv.top + 8) / H, 0.35);
  for (const id of ['ivTray', 'ivTouch']) {
    const r = $(id)?.getBoundingClientRect();
    if (!r || !r.width || !r.height) continue;
    if (r.width > W * 0.6) out.b = Math.max(out.b, cl((cv.bottom - r.top + 8) / H, 0.35));   // along the bottom
    else out.r = Math.max(out.r, cl((cv.right - r.left + 8) / W, 0.4));                        // up the right side
  }
  return out;
}
function fitView(t, n, up, R, key) {
  const cv = ctx.three.renderer.domElement.getBoundingClientRect();
  let o = overlayInsets();
  const tn = Math.tan(HALF), asp = cv.width / Math.max(1, cv.height);
  const far = (o) => Math.max(R / (tn * asp * (1 - o.l - o.r)), R / (tn * (1 - o.t - o.b)));
  // the section, in its corner: to the right of it or above it, whichever leaves more room
  const x = ['line', 'needle'].includes(key) && $('ivXs')?.classList.contains('show') && $('ivXs').getBoundingClientRect();
  if (x && x.width) { const a = { ...o, l: Math.min(0.5, (x.right - cv.left + 8) / cv.width) }, b = { ...o, b: Math.max(o.b, Math.min(0.5, (cv.bottom - x.top + 8) / cv.height)) }; o = far(a) < far(b) ? a : b; }
  const d = far(o);
  const u0 = v3.norm(v3.sub(up, v3.mul(n, v3.dot(up, n)))), r0 = v3.cross(v3.mul(n, -1), u0);
  const Hh = d * tn, Hw = Hh * asp;
  const tgt = v3.add(t, v3.add(v3.mul(r0, (o.r - o.l) * Hw), v3.mul(u0, (o.t - o.b) * Hh)));
  return { pos: v3.add(tgt, v3.mul(n, d)), target: tgt, up: u0, fitted: true, key };
}
// any other view: moved sideways so what it centres on sits in the clear part of the screen
function clearOfOverlays(w) {
  const cv = ctx.three.renderer.domElement.getBoundingClientRect();
  const o = overlayInsets();
  const f = v3.sub(w.target, w.pos), d = Math.hypot(...f), fn = v3.mul(f, 1 / (d || 1));
  const u0 = v3.norm(v3.sub(w.up, v3.mul(fn, v3.dot(w.up, fn)))), r0 = v3.cross(fn, u0);
  const Hh = d * Math.tan(HALF), Hw = Hh * cv.width / Math.max(1, cv.height);
  const sh = v3.add(v3.mul(r0, (o.r - o.l) * Hw), v3.mul(u0, (o.t - o.b) * Hh));
  return { pos: v3.add(w.pos, sh), target: v3.add(w.target, sh), up: w.up };
}

/* ---------------------------------------------------------------- placing everything */
const ease = (now, to, dt, rate) => now + (to - now) * (1 - Math.exp(-dt * rate)), step = (now, to, by) => (now < to ? Math.min(to, now + by) : Math.max(to, now - by)), soft = (u) => u * u * (3 - 2 * u);
function placeKit(dt) {
  const k = R3.kit;
  R3.jaw = step(R3.jaw ?? 1, !A || A.clampOpen ? 1 : 0, dt * 7);
  if (!A || A.pressure.removed || !R3.prep?.O) { k.visible = false; R3.pool.visible = R3.leak.visible = false; return; }
  if (!kitAtSite()) {
    // in its pack on the table, lifted out (its sheath drawn off as it comes), then held over it for the seal
    k.visible = true; R3.flat = R3.swing = 0;
    const q = [KIT_IN_PACK[0] + PACK_AT[0], KIT_IN_PACK[1] + PREP.lift * 4.5, KIT_IN_PACK[2] + PACK_AT[2]], bare = Math.max(0, (PREP.lift - 0.5) / 0.5);
    orient(k, prepPoint(q), R3.prep.X, R3.prep.Y);
    KIT.drape(R3, null, 0, 0, soft(PREP.lift)); KIT.conform(R3, null);
    KIT.layKit(R3, { off: A.kit.slide / 10, cath: !A.kit.off, clampOpen: R3.jaw, sheath: bare < 0.97, hands: PREP.pack === 'out' && !A.done.has('seal') && !A.kit.off });
    R3.sheath.position.x = 5 * bare * bare;
    return;
  }
  k.visible = !!A.mark;
  if (!k.visible) return;
  const F = veinFrame(), dW = engineDirWorld(F, IV.needleDir(A)), tip = engineToWorld(F, IV.needleTip(A));
  // hovering over the skin until it goes in: lift it a little along the needle
  const at = v3.sub(tip, v3.mul(dW, A.needle.inSkin ? 0 : 0.15));
  // (the kit's +y is out of the skin: the grip on top, the wings underneath)
  const up = F.Z.map((v) => -v), thr = A.cath.thread / 10, off = A.kit.slide / 10, hubX = -0.15 - 2.5 - 0.45 + thr + off;
  // once the catheter is threaded and the needle is coming out, the hub goes down flat on the skin
  R3.flat = step(R3.flat || 0, A.cath.hubbed && (A.needle.withdrawn > 0 || A.needle.shielded) ? 1 : 0, dt * 2.2);
  const flat = soft(R3.flat);
  KIT.setKit(R3, { at, dir: dW, up, hubX, flat, lying: R3.lying });
  // the syringe (and the port it is on) kept clear of the arm: the port turned up as far as that takes
  R3.swing = step(R3.swing || 0, A.needle.shielded ? 1 : 0, dt * 1.6);
  R3.tilt = step(R3.tilt, A.syringe.on ? R3.tiltTo : 0, dt * 0.9);
  KIT.drape(R3, flat > 0 ? R3.lying : null, hubX, R3.tilt, flat || 1, soft(R3.swing));
  if (flat >= 1 && R3.swing >= 1 && R3.tiltFor !== R3.drapeKey) { R3.tiltFor = R3.drapeKey; R3.tiltTo = KIT.tiltClear(R3, R3.lying, hubX); }
  // the needle, its point shut in, carried off the way it came
  R3.away = A.needle.shielded ? step(R3.away || 0, 1, dt * 1.7) : 0;
  R3.capGo = step(R3.capGo || 0, A.portOpen || A.cap.locked ? 1 : 0, dt * 2.6);
  const inLumen = A.flash.level > 0 && (A.cathTip === 'lumen' || A.cath.inVein);
  KIT.layKit(R3, { thr, off, back: (A.needle.withdrawn || 0) / 10, settled: flat >= 1, dip: flat, needle: R3.away < 1, away: 16 * R3.away ** 2, inLumen, line: A.line.blood, flash: A.flash.level, artery: A.flash.artery, clampOpen: R3.jaw, portCap: R3.capGo < 0.98 });
  KIT.uncap(R3, soft(R3.capGo));
  KIT.conform(R3, limb.skin, flat >= 1);
  // blood out of an open port: a bead at its mouth, a pool on the skin under it
  const spilt = A.spill > 0.01, f = spilt && KIT.portFrame(R3); R3.pool.visible = spilt; R3.leak.visible = spilt && A.portOpen && !A.syringe.on && !A.cap.on;
  if (spilt) {
    const u = Math.round(Math.min(1.4, A.spill) * 40) / 40, key = `${u}|${f.at.map((v) => v.toFixed(2))}`;
    if (key !== R3.pool.userData.key) { R3.pool.userData.key = key; ARM.layPool(R3.pool, limb.skin, v3.add(f.at, v3.mul(f.out, 0.1)), 0.3 + 1.7 * u, R3.boardBox.top); }
    orient(R3.leak, f.at, v3.cross(f.out, f.up), f.out); R3.leak.matrix.scale(new ctx.THREE.Vector3(0.13, 0.5 + 0.25 * Math.sin(performance.now() / 400), 0.13));
  }
}
function worldOfKitPart(obj) { R3.kit.updateMatrixWorld(true); const v = new ctx.THREE.Vector3(); obj.getWorldPosition(v); return [v.x, v.y, v.z]; }
function placeSyringe(dt) {
  const on = !!A?.syringe.on, cap = !!A?.cap.on, fs = A?.syringe;
  // (each slides onto the port as it is put there)
  R3.join = on ? step(R3.join, 1, dt * 3) : 0; R3.joinCap = cap ? step(R3.joinCap, 1, dt * 3) : 0;
  const lay = KIT.laySyringe(R3, { on, cap: false, twist: fs?.twist || 0, back: 1.8 * (1 - soft(R3.join)) });
  if (cap) { KIT.laySyringe(R3, { cap: true, capTwist: A.cap.twist || 0, back: 1.5 * (1 - soft(R3.joinCap)) }); R3.syringe.visible = on; }
  if (!on) { if (R3.stirred) { R3.flow.reset(); R3.stirred = 0; } R3.drew = 0; return; }
  // the plunger where the saline leaves it; the blood drawn back, as it swirls and sinks in what is there
  const ml = Math.max(0, P.flush.volumeML - fs.vol + (fs.drawn || 0)), d = ml - R3.flow.ml, bled = fs.blood || 0;
  const inlet = d > 1e-6 ? Math.max(0, Math.min(1, (bled - R3.drew) / d)) : 0; R3.drew = bled;
  if (bled > 0.002) R3.stirred = 6; else R3.stirred = Math.max(0, R3.stirred - dt);
  if (R3.stirred > 0) R3.flow.step(dt, ml, inlet, lay.tilt); else if (Math.abs(d) > 1e-6) R3.flow.reset(ml);
  KIT.fillSyringe(R3.syr, ml, R3.stirred > 0 ? R3.flow : null, lay.down);
}
/* The tourniquet, drawn tight as it goes on and slack as it comes off. */
function buildBand(a) {
  const b = R3.band; b.traverse((o) => o.geometry?.dispose()); b.clear();
  const t = ARM.buildTourniquet(G, limb, a, R3.M.latex); b.add(t); b.userData = t.userData; R3.taut = 0;
}
function placeBand(dt) {
  const b = R3.band; if (!b.visible || !b.userData.dent) return;
  const held = !A || A.tq.on || !A.tq.total; R3.taut = step(R3.taut || 0, held ? 1 : 0, dt * (held ? 1.8 : 3));
  const s = 1 + 0.22 * (1 - soft(R3.taut)), c = b.userData.dent.at; b.scale.setScalar(s); b.position.set(...c.map((v) => v * (1 - s)));
  if (!held && R3.taut <= 0) b.visible = false;
}
/* The gloved hands: one feels, scrubs and presses; the other holds the skin taut below the site (ivKit.js). */
function placeHands(dt) {
  const dents = [], M = A?.mark, at = ptr.hand, job = !A ? null : keys.f || ptr.kind === 'feel' ? 'feel' : ptr.kind === 'scrub' && R3.swab.visible ? 'scrub' : A.ended && A.pressure.gauze && R3.gauze.userData.at ? 'press' : null;
  const pin = (q) => q.map((v) => v.toFixed(2)).join();
  R3.finger.visible = false; let key = '';
  const push = (q, k) => { dents.push(ARM.pressed(q.p, q.R, q.d)); key += k + pin(q.p) + q.d.toFixed(2); };
  if (job === 'feel' && at && ptr.felt) push(KIT.feel(R3, G, at, 0.1 + 0.05 * Math.sin(performance.now() / 260)), 'f');
  else if (job === 'scrub' && at) push(KIT.scrub(R3, G, limb.skin, at), 's');
  else if (job === 'press') { R3.held = step(R3.held || 0, ptr.down && ptr.kind === 'press' ? 1 : 0, dt * 5); const q = KIT.pressPad(R3, G, limb.skin, R3.gauze.userData.at, soft(R3.held)); if (q.d > 0.01) push(q, 'g'); }
  R3.gauze.visible = !!(A && A.ended && A.pressure.gauze && R3.gauze.userData.at);
  // the thumb, 3 cm below the site, drawing the skin back
  R3.pull = step(R3.pull || 0, A && keys.space && M ? 1 : 0, dt * 4.5); R3.thumb.visible = R3.pull > 0.02 && !!M;
  if (R3.thumb.visible) { const u = soft(R3.pull), q = KIT.holdTaut(R3, G, M, u); if (u > 0.5) push(q, 't'); }
  if (R3.band.visible && R3.band.userData.dent) { const d = R3.band.userData.dent, k = Math.round(soft(R3.taut || 0) * 12) / 12; if (k > 0) dents.push({ ...d, depth: (x, y, z) => k * d.depth(x, y, z) }); key += 'b' + d.at.map((v) => v.toFixed(1)) + k; }
  limb.press(dents, key);
}
/* The dressing: laid over the hub and the wings, up on whatever it covers, its edges down as they are pressed. */
function placeDressing(dt) {
  const D3 = R3.dress; D3.visible = !!(A?.dressing.placed && A.dressingAt && !A.pressure.removed); if (!D3.visible) { R3.laid = 0; return; }
  R3.laid = step(R3.laid || 0, 1, dt * 2.4); const e = R3.edges ||= [0, 0, 0, 0]; A.dressing.edges.forEach((on, i) => { e[i] = step(e[i], on ? 1 : 0, dt * 5); });
  const held = 1.4 * (1 - soft(R3.laid)), key = [A.dressingAt.a, A.dressingAt.l, R3.swing, R3.drapeKey.length].join(); if (D3.userData.over !== key) { D3.userData.over = key; D3.userData.under = Object.assign(KIT.cover(R3), { key }); }
  ARM.layDressing(D3, G, limb.skin, { at: A.dressingAt, tan: A.mark.tan, under: D3.userData.under, edges: e.map(soft), held });
}

/* ---------------------------------------------------------------- the camera */
export const FOV = 52;
const HALF = FOV / 2 * D;
function siteWorld() { const m = A?.mark; return m ? G.worldAt(m.a, m.l) : G.worldAt(0, 0); }
function desiredView() {
  const key = viewPinned || (A ? viewKey : 'room');
  const s = siteWorld(), nrm = A?.mark ? G.normalAt(A.mark.a, A.mark.l) : G.normalAt(0, 0);
  const alongW = v3.norm(v3.sub(G.worldAt((A?.mark?.a ?? 0) + 1, A?.mark?.l ?? 0), G.worldAt(A?.mark?.a ?? 0, A?.mark?.l ?? 0)));
  if (key === 'room') return { ...suite.view(), key };
  if (key === 'overview') {
    // from the patient's side, above: the limb lies across the screen, the table beyond it
    const box = R3.bbox, c = box.c, span = box.span, side = Math.sign(G.L[0] || 1);
    return { pos: [c[0] + side * span * 0.72, c[1] + span * 0.98, c[2] - span * 0.08], target: c, up: [0, 1, 0], key };
  }
  if (key === 'band') {
    const b = R3.band.userData.anchor || s;
    return { pos: [b[0] + 18, b[1] + 26, b[2] - 17], target: b, up: [0, 1, 0], key };
  }
  if (key === 'clean') return fitView(s, nrm, alongW, 4.6, key);
  if (key === 'syringe' && R3.syringe.visible) {
    const { THREE } = ctx, sc = new THREE.Vector3(-3.6, 0, 0).applyMatrix4(R3.syringe.matrix), pt = worldOfKitPart(R3.port);
    const c = [(sc.x + pt[0]) / 2, (sc.y + pt[1]) / 2, (sc.z + pt[2]) / 2];
    return fitView(c, nrm, alongW, 7.6, key);
  }
  if (key === 'line' && R3.kit.visible) {
    // the line from the hub to its port, the clamp between them
    const a = hubWorld(), b = worldOfKitPart(R3.port);
    return fitView(v3.mul(v3.add(a, b), 0.5), nrm, alongW, Math.hypot(...v3.sub(a, b)) / 2 + 1.8, key);
  }
  if (key.startsWith('prep') && R3.prep?.O) {
    const P0 = R3.prep, n = v3.norm(v3.add(P0.Y, v3.mul(P0.Z, 0.42))), up = v3.mul(P0.Z, -1);
    if (key === 'prepSwab') return fitView(prepPoint([SWAB_AT[0], 0.5, SWAB_AT[2]]), n, up, 6, key);
    if (key === 'prepIV') return fitView(prepPoint([PACK_AT[0], 0.6, PACK_AT[2]]), n, up, 9.6, key);
    if (key === 'prepFlush') return PREP.flush === 'closed' ? fitView(prepPoint(FLUSH_AT), n, up, 10.8, key) : fitView(v3.add(prepWorldOf(P0.flush.syr), v3.mul(P0.X, -3.5)), n, up, 9.2, key + 2);
    if (key === 'prepSharps') return fitView(prepPoint([SHARPS_AT[0], 11, SHARPS_AT[2] + 1]), v3.norm(v3.add(P0.Y, v3.mul(P0.Z, 0.7))), up, 11, key);
    // (the whole handle, and the needle out in front of it)
    return fitView(v3.add(hubWorld(), v3.mul(P0.X, -1.2)), n, up, 5.8, key);
  }
  if (key === 'site') {
    // looking down on the site, the limb running up the screen
    return { pos: v3.add(s, v3.add(v3.mul(nrm, 21), v3.mul(alongW, -5))), target: s, up: alongW, key };
  }
  if (key === 'wide') {
    return { pos: v3.add(s, v3.add(v3.mul(nrm, 25), v3.mul(alongW, -16))), target: v3.add(s, v3.mul(alongW, -3)), up: [0, 1, 0], key };
  }
  // the needle: three-quarter view from behind and beside the hub, looking along it
  const F = A?.mark ? veinFrame() : null;
  if (!F) return { pos: v3.add(s, v3.mul(nrm, 20)), target: s, up: [0, 1, 0], key };
  const yw = (A.needle.yaw || 0) * D, dirH = v3.add(v3.mul(F.X, Math.cos(yw)), v3.mul(F.Y, Math.sin(yw)));
  // (behind and above, along the needle: all of it in the picture, from its grip to where it goes in)
  const up = v3.mul(F.Z, -1), c = v3.add(F.E, v3.add(v3.mul(dirH, -3.7), v3.mul(up, 1.2)));
  return fitView(c, v3.norm(v3.add(v3.mul(dirH, -0.62), v3.mul(up, 0.78))), dirH, 4.7, key);
}
function stepView() {
  if (!A) return 'overview';
  const st = IV.currentStep(A);
  if (A.ended) return 'site';
  // opening supplies, and putting the needle away, at the table
  if (sharpsStage() || (PREP.sharps === 'done' && PREP.fall < (PREP.landed || 9) + 0.35)) return 'prepSharps';
  if (tool === 'syringe' && PREP.flush !== 'ready') return 'prepFlush';
  if (tool === 'pad' && PREP.swab !== 'out') return 'prepSwab';
  if (!kitAtSite() && (tool === 'catheter' || st === 'seal')) return PREP.pack === 'out' ? 'prepSeal' : 'prepIV';
  if (st === 'clean') return 'clean';
  // the syringe on the port: framed with it
  if (A.syringe.on && ['syringe', 'clamp2', 'flush', 'clamp3', 'syringeOff'].includes(st)) return 'syringe';
  if (['prep', 'tourniquet'].includes(st)) return 'overview';
  if (['palpate', 'clean', 'dressing'].includes(st)) return 'site';
  if (['seal', 'align', 'anchor', 'insert', 'flash', 'thread', 'withdraw'].includes(st)) return 'needle';
  if (st === 'tqoff') return 'band';            // (its hotspot must be in view to be clicked)
  if (['clamp1', 'portcap', 'syringe', 'cap'].includes(st)) return 'line';
  return 'wide';
}
/* Where the camera goes next it is carried, not snapped: over a second or two, by an eased path that draws back
   on the way so that both places are in the picture at once, and turning evenly. Once there it only follows. */
function updateCamera(dt) {
  const { THREE, three } = ctx;
  let want = desiredView();
  if (!want.fitted && !['overview', 'room'].includes(want.key)) want = { ...clearOfOverlays(want), key: want.key };
  const c1 = new THREE.Vector3(...want.target), pos = new THREE.Vector3(...want.pos), q1 = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(pos, c1, new THREE.Vector3(...want.up)));
  const v = three.ivView ||= { pos: new THREE.Vector3(), target: new THREE.Vector3(), up: new THREE.Vector3(), zoom: 1, fov: FOV }, d1 = pos.distanceTo(c1) * v.zoom;
  if (!v.q) Object.assign(v, { q: q1.clone(), c: c1.clone(), d: d1, key: want.key, last: c1.clone(), u: 1 });
  if (v.key !== want.key || v.last.distanceTo(c1) > 1.5) {
    const far = v.c.distanceTo(c1), turn = v.q.angleTo(q1); v.key = want.key;
    Object.assign(v, { from: { c: v.c.clone(), q: v.q.clone(), d: v.d }, u: 0, T: Math.min(2.4, 0.75 + far / 45 + turn * 0.55), rise: Math.min(0.5 * far, 22) });
  }
  v.last.copy(c1);
  if (v.u < 1) {
    v.u = Math.min(1, v.u + dt / v.T); const u = v.u, e = u * u * u * (u * (6 * u - 15) + 10), f = v.from;
    v.c.lerpVectors(f.c, c1, e); v.q.slerpQuaternions(f.q, q1, e); v.d = f.d + (d1 - f.d) * e + v.rise * Math.sin(Math.PI * e) ** 2;
  } else { const k = 1 - Math.exp(-dt * 5); v.c.lerp(c1, k); v.q.slerp(q1, k); v.d += (d1 - v.d) * k; }
  const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(v.q);
  v.pos.copy(v.c).addScaledVector(fwd, -v.d); v.target.copy(v.c); v.up.set(0, 1, 0).applyQuaternion(v.q);
}

/* ---------------------------------------------------------------- input */
function ray(e, canvas, cam) {
  const { THREE } = ctx;
  const r = canvas.getBoundingClientRect();
  const rc = new THREE.Raycaster();
  rc.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), cam);
  return rc;
}
function hitPatch(e, canvas, cam) {
  if (!R3?.patch) return null;
  const h = ray(e, canvas, cam).intersectObject(R3.patch.mesh, false)[0];
  if (!h) return null;
  const p = R3.patch;
  return { a: p.a0 + h.uv.y * (p.a1 - p.a0), l: p.l0 + h.uv.x * (p.l1 - p.l0), point: [h.point.x, h.point.y, h.point.z] };
}
function hitSkin(e, canvas, cam) {
  const g = ctx.three.chestGroup; if (!g) return null;
  const meshes = []; g.traverseVisible((o) => { if (o.isMesh) meshes.push(o); });   // (the hidden plain mesh too would answer)
  const h = ray(e, canvas, cam).intersectObjects(meshes, false)[0];
  if (!h) return null;
  const rest = G.fromWorld([h.point.x, h.point.y, h.point.z]);
  return { ...G.paramOf(rest), point: [h.point.x, h.point.y, h.point.z] };
}

export function ivPointer(e, phase, cam, canvas) {
  if (!ctx || ctx.S.mode !== 'iv') return false;
  if (!A || A.finished) return true;
  const now = performance.now() / 1000;
  if (phase === 'down') {
    ptr.down = true; ptr.button = e.button; ptr.x = e.clientX; ptr.y = e.clientY; ptr.t = now; ptr.pressT = 0;
    onDown(e, canvas, cam);
    return true;
  }
  if (phase === 'up') { if (ptr.down) onUp(e, canvas, cam); ptr.down = false; return true; }
  // move
  const dx = e.clientX - ptr.x, dy = e.clientY - ptr.y, dt = Math.max(1e-3, now - ptr.t);
  ptr.x = e.clientX; ptr.y = e.clientY; ptr.t = now;
  onMove(e, canvas, cam, dx, dy, dt);
  return true;
}
function onDown(e, canvas, cam) {
  const st = IV.currentStep(A);
  // Feel on (a touchscreen's F): the finger palpates wherever it is dragged
  if (keys.f && e.pointerType !== 'mouse' && !A.ended) { ptr.kind = 'feel'; palpateAt(e, canvas, cam); return; }
  // every drag is a left-drag but the needle's angle, which is a right-drag
  if (e.button === 2) {
    if (!A.ended && R3.kit.visible && kitAtSite() && !A.cath.hubbed) { ptr.kind = 'angle'; ptr.pitchRaw = A.needle.pitch; }
    return;
  }
  if (e.button !== 0) return;
  // after an attempt-ending error: the catheter comes out, gauze, hold pressure
  if (A.ended) {
    if (!A.pressure.removed) { ptr.kind = 'withdraw'; return; }
    if (tool === 'gauze') {
      const h = hitPatch(e, canvas, cam);
      if (h && (A.pressure.gauze || IV.applyGauze(A).ok)) { R3.gauze.userData.at = h; ptr.kind = 'press'; refresh(); }
    }
    return;
  }
  if (tool === 'tourniquet') {
    const h = hitSkin(e, canvas, cam);
    if (!h) return;
    // (proximal of the site's joint: 2 cm above the elbow for the arm, above the wrist for the hand)
    const r = IV.applyTourniquet(A, h.a > G.site.tourniquetAboveCm);
    if (!r.ok) return toast(r.why);
    buildBand(h.a);
    R3.band.visible = true; sfx('strap'); setTool(null); refresh();
    return;
  }
  // (the seal step shows the pack whatever is in hand: a click on it picks the IV up)
  const job = prepJob();
  if (job === 'iv' && tool !== 'catheter') setTool('catheter');
  if (job) { prepDown(e, canvas, cam); return; }
  if (tool === 'pad') { ptr.kind = 'scrub'; return; }
  if (tool === 'teggaderm') {
    const h = hitPatch(e, canvas, cam); if (!h || !A.mark) return;
    const off = Math.hypot(h.a - A.mark.a, h.l - A.mark.l) * 10;
    const r = IV.placeDressing(A, off, dressingCovers(h)); if (!r.ok) return toast(r.why);
    A.dressingAt = { a: h.a, l: h.l }; setTool(null); refresh(); return;
  }
  if (tool === 'syringe' || tool === 'cap') {
    // clicking anything but the port touches a non-sterile surface
    const h = hitSkin(e, canvas, cam);
    if (h) { A[tool === 'syringe' ? 'syringeTouched' : 'capTouched'] = true; toast('That touched the skin.'); }
    return;
  }
  // the needle, from the align step to the withdrawal: left-drag advances, right-drag angles
  if (R3.kit.visible && kitAtSite()) {
    if (st === 'withdraw' || (A.cath.hubbed && !A.needle.shielded)) { ptr.kind = 'withdraw'; return; }
    if (A.syringe.locked && st === 'flush') { ptr.kind = 'flush'; ptr.flushT = performance.now() / 1000; return; }
    if (!A.cath.hubbed) { ptr.kind = e.button === 2 ? 'angle' : 'advance'; ptr.pitchRaw = A.needle.pitch; return; }
  }
  if (A.syringe.locked && (st === 'flush' || st === 'clamp2' || st === 'clamp3')) { ptr.kind = 'flush'; return; }
  // otherwise a click on the skin marks the site
  if (e.button === 0 && ['palpate', 'clean', 'seal', 'align'].includes(st) || (!A.mark && e.button === 0)) {
    const h = hitPatch(e, canvas, cam); if (!h) return;
    markAt(h.a, h.l);
  }
}
function onMove(e, canvas, cam, dx, dy, dt) {
  if (ptr.kind === 'feel') { palpateAt(e, canvas, cam); return; }
  // the palpating finger follows the cursor while F is held
  if (keys.f && !ptr.down) palpateAt(e, canvas, cam);
  if (!ptr.down) return;
  if (PREP_KINDS.includes(ptr.kind)) { prepMove(e); return; }
  if (ptr.kind === 'scrub') {
    const h = hitPatch(e, canvas, cam); if (!h || !A.mark) return;
    // the swab rides under the cursor, flat on the skin, the fingers on it
    ptr.hand = { a: h.a, l: h.l }; R3.swab.visible = true;
    scrubAt(h, dt, Math.hypot(dx, dy));
  } else if (ptr.kind === 'advance') {
    const r = IV.advance(A, -dy * 0.05);
    if (r && r.why) toast(r.why);
  } else if (ptr.kind === 'angle') {
    // whole degrees, so the readout is the angle the engine checks
    ptr.pitchRaw -= dy * 0.12;
    IV.setPitch(A, Math.round(ptr.pitchRaw));
  } else if (ptr.kind === 'withdraw') {
    if (A.ended && dy <= 0) return;                 // (out, all of it, with a pull down)
    const r = IV.withdrawNeedle(A, Math.max(0, dy) * 0.2);
    if (r && r.why) toast(r.why);
    if (A.needle.shielded || A.pressure.removed) { sfx('click'); refresh(); }
  } else if (ptr.kind === 'flush') {
    if (dy) plunge(dy > 0 ? -dy * 0.005 : -dy * 0.008, dt);
  } else if (ptr.kind === 'press') {
    // holding still on the gauze
  }
}
/* The plunger moved, mL: pulled back first (below 0), blood into the syringe if the catheter is in; then pushed
   (a pause is not a slow push). Says whether it moved. */
function plunge(ml, dt) {
  if (ml < 0) {
    const r = IV.aspirate(A, -ml);
    if (r.why) { toast(r.why); return false; }
    if (r.blood && !ptr.sawBlood) { ptr.sawBlood = true; toast('Blood return: the catheter is in.'); }
    return !!r.ok;
  }
  const r = IV.flush(A, ml, Math.min(0.1, dt));
  if (r.why) toast(r.why);
  if (r.resist) { sfx('creak'); toast(A.clampOpen ? 'Resistance. Swelling?' : 'The clamp is closed.'); }
  ptr.lastPush = performance.now();
  return !!r.ok;
}
/* The mouse wheel on the plunger: down pulls it back, up pushes it in. Each notch asks for a little more, and the
   plunger follows smoothly, so that a steady roll is a steady flush. */
const NOTCH = 0.3 / 100;                                   // mL to the wheel's pixel: 0.3 mL a notch
const plunger = { want: 0, at: 0 };
const wheelPx = (e) => Math.max(-240, Math.min(240, e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1)));
function followWheel(dt) {
  const w = plunger.want; if (!w) return;
  if (!A?.syringe.locked || IV.currentStep(A) !== 'flush') { plunger.want = 0; return; }
  const go = Math.sign(w) * Math.min(Math.abs(w), Math.max(Math.abs(w) * (1 - Math.exp(-dt * 9)), 1.1 * dt));
  plunger.want = Math.abs(w - go) < 1e-4 ? 0 : w - go;
  if (!plunge(go, dt)) plunger.want = 0;
  if (IV.currentStep(A) !== 'flush') { plunger.want = 0; refresh(); }
}
function onUp() {
  if (ptr.kind === 'scrub') sfx('hush');
  prepUp();
  if (R3) R3.swab.visible = false;
  ptr.kind = null;
}
// the vein under a point of the skin, and an artery near it, for the engine to judge; null off any vein
function siteAt(a, l) {
  let best = null;
  for (const f of G.feats) {
    if (f.kind !== 'vein') continue;
    const n = nearest(f, a, l);
    if (!best || n.dist < best.n.dist) best = { f, n };
  }
  if (!best || best.n.dist * 10 > best.f.radius + 4) return null;
  const f = best.f, n = best.n;
  // up the vein from the mark, the way the catheter will run: how far to the next valve, and to
  // the first joint it would lie across (the site's avoid zones); a nerve counts under the mark only
  const zones = G.site.avoid || [], inZone = (z, p) => p[0] >= z.along[0] && p[0] <= z.along[1] && (!z.lateral || (p[1] >= z.lateral[0] && p[1] <= z.lateral[1]));
  const ahead = (hit) => {
    let d = 0;
    for (let k = n.i; k < f.pts.length; k++) {
      if (hit(f.pts[k])) return d * 10;
      if (k + 1 < f.pts.length) d += Math.hypot(f.pts[k + 1][0] - f.pts[k][0], f.pts[k + 1][1] - f.pts[k][1]);
    }
    return null;
  };
  const joint = zones.filter((z) => z.kind === 'joint');
  // (the engine's +Y is the vein frame's +across: the mark's offset from the vein's centre)
  const site = { veinId: f.id, lateral: n.across * 10, radius: f.radius, depth: veinDepthAt(f, n.i), roll: f.roll, fragility: f.fragility,
    atValve: minDist(f.valves, a, l) < 0.5, atJoin: minDist(f.joins, a, l) < 0.6,
    valveAheadMM: f.valves?.length ? ahead((p) => minDist(f.valves, p[0], p[1]) < 0.15) : null,
    jointMM: joint.some((z) => inZone(z, [a, l])) ? 0 : joint.length ? ahead((p) => joint.some((z) => inZone(z, p))) : null,
    nerve: zones.some((z) => z.kind === 'nerve' && inZone(z, [a, l])) };
  for (const d of G.feats) {
    if (d.kind !== 'artery') continue;
    const dn = nearest(d, a, l);
    if (dn.dist < 2.5) site.artery = { lateral: site.lateral - dn.across * 10 * Math.sign(n.tan[0] * dn.tan[0] + n.tan[1] * dn.tan[1] || 1), depth: d.depth, radius: d.radius };
  }
  return { site, tan: n.tan };
}
function markAt(a, l) {
  if (A.needle.inSkin) return;
  const at = siteAt(a, l);
  if (!at) { const r = IV.markSite(A, null); toast(r.why || 'No vein there.'); paint(); return; }
  const r = IV.markSite(A, at.site);
  if (!r.ok && r.why) toast(r.why);
  if (A.mark) Object.assign(A.mark, { a, l, tan: at.tan });
  if (A.mode !== 'assessment' && r.reasons?.length) toast(r.reasons.map((c) => IV.errorText(A, c).msg).join(' · '));
  paint(); refresh();
}
function palpateAt(e, canvas, cam) {
  const h = hitPatch(e, canvas, cam);
  ptr.felt = !!h;
  if (!h) return;
  ptr.hand = { a: h.a, l: h.l };
  // a fingertip on the cleaned site undoes the prep
  if (A.mark && A.clean.cells && Math.hypot(h.a - A.mark.a, h.l - A.mark.l) * 10 < P.clean.radiusMM && (A.clean.dryFrom != null || A.done.has('clean'))) {
    IV.touchCleaned(A); paint();
    if (A.mode !== 'assessment') toast('That touched the clean site.');
  }
  const now = performance.now() / 1000;
  if (now - (ptr.lastPalp || 0) < 0.25) return;          // sweep slowly: one pulse at a time
  ptr.lastPalp = now;
  const near = [];
  for (const f of G.feats) {
    const n = nearest(f, h.a, h.l);
    if (n.dist > 2) continue;
    near.push({ kind: f.kind, id: f.id, dist: n.dist * 10, radius: f.radius, depth: f.kind === 'vein' ? veinDepthAt(f, n.i) : f.depth,
      valveDist: f.valves ? minDist(f.valves, h.a, h.l) * 10 : null, tan: n.tan });
  }
  const cues = IV.palpationCues(A, near).sort((x, y) => y.strength - x.strength);
  // (a faint cue is felt only some of the time)
  if (cues.length && Math.random() < Math.pow(cues[0].strength, 1.5)) spawnRing(h, cues[0], near.find((f) => f.id === cues[0].id));
}
function scrubAt(h, dt, movedPx) {
  const m = A.mark, cells = cleanCells(), half = (CG.n - 1) / 2;
  // the pad, 8 mm round, in the vein's frame
  const da = (h.a - m.a) * m.tan[0] + (h.l - m.l) * m.tan[1], dl = -(h.a - m.a) * m.tan[1] + (h.l - m.l) * m.tan[0];
  const ci = Math.round(da / CG.cell + half), cj = Math.round(dl / CG.cell + half), pr = Math.round(0.8 / CG.cell);
  for (let i = ci - pr; i <= ci + pr; i++) for (let j = cj - pr; j <= cj + pr; j++) {
    if (i < 0 || j < 0 || i >= CG.n || j >= CG.n) continue;
    if ((i - ci) ** 2 + (j - cj) ** 2 <= pr * pr) cells[i * CG.n + j] = 1;
  }
  // coverage of the target circle
  const rc = P.clean.radiusMM / 10 / CG.cell;
  let tot = 0, hit = 0;
  for (let i = 0; i < CG.n; i++) for (let j = 0; j < CG.n; j++) {
    if ((i - half) ** 2 + (j - half) ** 2 > rc * rc) continue;
    tot++; if (cells[i * CG.n + j]) hit++;
  }
  const inTarget = Math.hypot(da, dl) * 10 < P.clean.radiusMM;
  const r = IV.cleanStroke(A, hit / tot, inTarget && movedPx > 0 ? dt : 0);
  if (r && r.why) toast(r.why);
  sfx('rub', movedPx / Math.max(0.004, dt) / 900);
  paint();
}

/* palpation feedback: a soft ring under the fingertip, faint, gone in 0.4 s */
function spawnRing(h, cue, f) {
  const { THREE } = ctx;
  const col = { vein: 0xdfe9ff, artery: 0xff5a5a, tendon: 0xffffff, valve: 0xffe08a }[cue.kind];
  let geo;
  if (cue.kind === 'tendon') geo = new THREE.PlaneGeometry(0.25, 1.6);
  else if (cue.kind === 'valve') geo = new THREE.CircleGeometry(0.22, 16);
  else geo = new THREE.RingGeometry(0.3, 0.42, 32);
  const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0, depthTest: false, side: THREE.DoubleSide }));
  const n = G.normalAt(h.a, h.l);
  const jit = [(Math.random() - 0.5) * 0.5, (Math.random() - 0.5) * 0.5, (Math.random() - 0.5) * 0.5];
  m.position.set(...v3.add(v3.add(h.point, v3.mul(n, 0.1)), v3.sub(jit, v3.mul(n, v3.dot(jit, n)))));
  m.lookAt(...v3.add(h.point, v3.mul(n, 5)));
  if (cue.kind === 'tendon' && f?.tan) {
    const along = v3.norm(v3.sub(G.worldAt(h.a + f.tan[0], h.l + f.tan[1]), h.point));
    m.up.set(...along); m.lookAt(...v3.add(h.point, v3.mul(n, 5)));
  }
  m.renderOrder = 20;
  R3.group.add(m);
  R3.rings.push({ m, kind: cue.kind, s: cue.strength, t: 0, life: cue.kind === 'artery' ? 0.6 : 0.4 });
}
function animateRings(dt) {
  for (const r of R3.rings) {
    r.t += dt;
    const u = r.t / r.life;
    const a = Math.max(0, Math.sin(Math.PI * Math.min(1, u))) * (0.05 + 0.3 * r.s);
    r.m.material.opacity = a;
    if (r.kind === 'vein') r.m.scale.setScalar(0.6 + 0.9 * u - 0.25 * Math.sin(u * Math.PI * 2));   // a springy rebound
    if (r.kind === 'artery') r.m.scale.setScalar(0.5 + 1.1 * u);
  }
  for (const r of R3.rings.filter((x) => x.t >= x.life)) { R3.group.remove(r.m); r.m.geometry.dispose(); r.m.material.dispose(); }
  R3.rings = R3.rings.filter((x) => x.t < x.life);
}

/* ---------------------------------------------------------------- keys */
function onKey(e, down) {
  if (!ctx || ctx.S.mode !== 'iv') return;
  if (e.target && /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
  const k = e.key.toLowerCase();
  if (k === 'f') { keys.f = down; if (!down) ptr.felt = false; e.preventDefault(); return; }
  if (e.code === 'Space') {
    e.preventDefault();
    if (keys.space === down) return;
    keys.space = down;
    if (A && !A.finished && !A.ended && A.mark) IV.setTraction(A, down);
    refresh(); return;
  }
  if (!down) return;
  if (k === 'tab') { e.preventDefault(); document.body.classList.toggle('iv-hide-help'); return; }
  if (k === 'escape') { setTool(null); return; }
  if (!A || A.finished) return;
  if (k === 'r' && !e.repeat) { restart(); return; }
  if (k === 'q' || k === 'e') {
    const s = k === 'e' ? 1 : -1;
    if (A.syringe.on && !A.syringe.locked) { IV.twistSyringe(A, 15 * s); if (A.syringe.locked) sfx('twist'); }
    else if (A.syringe.locked && IV.currentStep(A) === 'syringeOff' && s < 0) { IV.twistSyringe(A, -15); if (!A.syringe.on) sfx('twist'); }
    else if (A.cap.on && !A.cap.locked) { IV.twistCap(A, 15 * s); if (A.cap.locked) sfx('twist'); }
    else if (kitAtSite()) IV.setYaw(A, A.needle.yaw + 2 * s);
    refresh(); return;
  }
  // keyboard alternatives to the drags
  if (k === 'w' || k === 's') { const r = IV.advance(A, k === 'w' ? 0.4 : -0.4); if (r?.why) toast(r.why); }
  if (k === 'z' || k === 'x') IV.setPitch(A, A.needle.pitch + (k === 'x' ? 1 : -1));
}
export function ivWheel(e) {
  if (!ctx || ctx.S.mode !== 'iv' || !A) return false;
  e.preventDefault();
  const st = IV.currentStep(A);
  if (st === 'thread' || (A.pierce.front && !A.cath.hubbed && A.done.has('insert'))) {
    if (e.deltaY < 0) {
      const r = IV.thread(A, 1);
      if (r?.why) toast(r.why);
      if (r && r.resist) toast('Resistance.');
      if (A.cath.hubbed) sfx('click');
    }
    refresh(); return true;
  }
  if (A.syringe.locked && st === 'flush') {
    const by = -wheelPx(e) * NOTCH; plunger.want = (Math.sign(by) === Math.sign(plunger.want) ? plunger.want : 0) + by; plunger.at = performance.now();
    return true;
  }
  if (performance.now() - plunger.at < 700) { plunger.at = performance.now(); return true; }       // (the wheel still turning when it is empty)
  // (the cap twists on with the wheel too; the syringe only with Q / E)
  if (A.cap.on && !A.cap.locked) {
    IV.twistCap(A, e.deltaY < 0 ? 15 : -15);
    refresh(); return true;
  }
  const v = ctx.three.ivView; if (v) v.zoom = Math.max(0.35, Math.min(2.5, v.zoom * (e.deltaY > 0 ? 1.1 : 0.9)));
  return true;
}


/* ---------------------------------------------------------------- the cross-section */
const XS = { w: 160, h: 90, u0: -4, u1: 28, z0: -3, z1: 15 };
function drawSection() {
  const cv = $('ivXsCanvas'); if (!cv || !A?.mark) return;
  const g = cv.getContext('2d'), img = g.createImageData(XS.w, XS.h), d = img.data;
  const m = A.mark, n = A.needle, yaw = n.yaw * D, cy = Math.cos(yaw), sy = Math.sin(yaw);
  const r = m.radius * (1 + A.P.vein.tqSwell * A.tq.fill), b = r * (1 - A.vein.flat), w = A.P.vein.wallMM, ang = A.P.angles;
  const cz = IV.veinCentreZ(A);
  const tip = IV.needleTip(A), contact = !A.pierce.front && A.needle.inSkin && tip[2] >= m.depth + A.vein.dz - 0.05;
  const tipU = (tip[0]) * cy + (tip[1] - m.lateral) * sy;
  const fatBottom = m.depth + 2 * r + 4;
  const art = m.artery, pulse = 0.5 + 0.5 * Math.sin(performance.now() / 1000 * 2 * Math.PI * 70 / 60);
  for (let py = 0; py < XS.h; py++) {
    const z = XS.z0 + (XS.z1 - XS.z0) * (py + 0.5) / XS.h;
    for (let px = 0; px < XS.w; px++) {
      const u = XS.u0 + (XS.u1 - XS.u0) * (px + 0.5) / XS.w;
      const X = u * cy, Y = m.lateral + u * sy;
      let c = z < 0 ? [24, 30, 44] : z < 1.2 ? [214, 160, 140] : z < fatBottom ? [226, 196, 120] : [150, 60, 60];
      // the vein, cut by the slice: its height at this distance across, tented under the tip
      const ry = Y - A.vein.dy;
      if (Math.abs(ry) < r + w) {
        const k = Math.sqrt(Math.max(0, 1 - (ry / (r + w)) ** 2));
        let top = cz - (b + w) * k;
        if (contact) top += Math.max(0, tip[2] - (m.depth + A.vein.dz)) * Math.exp(-(((u - tipU) / 2.5) ** 2));
        const bot = cz + (b + w) * k;
        if (z >= top && z <= bot) {
          const kin = Math.sqrt(Math.max(0, 1 - (ry / r) ** 2));
          const inLumen = z >= cz - b * kin && z <= cz + b * kin && Math.abs(ry) < r && z >= top + w;
          c = inLumen ? [150, 18, 30] : [110, 40, 70];
        }
      }
      if (art) {
        const ay = Y - art.lateral;
        if (Math.abs(ay) < art.radius) {
          const k = Math.sqrt(1 - (ay / art.radius) ** 2), ac = art.depth + art.radius;
          if (Math.abs(z - ac) < art.radius * k * (0.9 + 0.1 * pulse)) c = [200 + 50 * pulse, 40, 40];
        }
      }
      if (A.hematoma > 0) {
        const dd = Math.hypot(u - tipU, z - cz);
        if (dd < 1 + 6 * A.hematoma && ((px * 7 + py * 13) % 5) < 3) c = [60, 20, 45];
      }
      const o = (py * XS.w + px) * 4;
      d[o] = c[0]; d[o + 1] = c[1]; d[o + 2] = c[2]; d[o + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const U = (u) => (u - XS.u0) / (XS.u1 - XS.u0) * XS.w, Z = (z) => (z - XS.z0) / (XS.z1 - XS.z0) * XS.h;
  const pitch = n.pitch * D;
  // the ghost (Guided): the angle to come in at for this phase, drawn outside the skin only, back
  // from where the needle enters (or would, at that angle, to reach the tip where it is)
  if (A.mode === 'guided' && !n.shielded && !A.cath.hubbed) {
    // (the middle of the site's window for the phase: 22°, 10°, 8° on the arm; 12°, 5°, 6° on the hand)
    const ga = Math.floor(A.pierce.flashAt == null ? (ang.pierceMin + ang.pierceMax) / 2 : A.done.has('flash') ? ang.threadMax - 2 : (ang.lowerMin + ang.lowerMax) / 2) * D;
    const ex = n.inSkin ? tipU - (tip[2] / Math.tan(ga)) : tipU;
    g.strokeStyle = 'rgba(255,255,255,0.45)'; g.lineWidth = 1; g.setLineDash([3, 3]);
    g.beginPath(); g.moveTo(U(ex), Z(0)); g.lineTo(U(ex - 16 * Math.cos(ga)), Z(-16 * Math.sin(ga))); g.stroke(); g.setLineDash([]);
  }
  // One path for both. The needle is straight along its shaft; the catheter rides on it to 1.5 mm
  // behind the bevel and, once threaded, runs on along the vein. As the needle comes back it follows
  // that path, and the catheter ahead of its tip, unsupported, goes limp: it sags to the vein's
  // floor, and outside the skin the hub's end lies down.
  const tz = tip[2], back = 30, cp = Math.cos(pitch), sp = Math.sin(pitch);
  const T = [tipU, tz];
  const along = (q, mm) => [q[0] - mm * cp, q[1] - mm * sp];               // back along the shaft
  const Bq = along(T, P.needle.bevelToCathMM);
  const cath = IV.catheterTip(A), C = A.cath.thread > 0 ? [cath[0] * cy + (cath[1] - m.lateral) * sy, cath[2]] : Bq;
  const E = tz > 0 && sp > 1e-3 ? along(T, tz / sp) : T;                    // where the shaft crosses the skin
  const wd = n.shielded ? 99 : (A.needle.withdrawn || 0);
  const N = along(T, wd);                                                   // the needle's tip now
  const limp = Math.max(0, Math.min(1, (wd - P.needle.bevelToCathMM) / 5));
  const far = along(E, 10), farLimp = [E[0] - 10, -0.6];
  const F0 = [far[0] + (farLimp[0] - far[0]) * limp, far[1] + (farLimp[1] - far[1]) * limp];
  const cathPath = () => {
    g.beginPath(); g.moveTo(U(F0[0]), Z(F0[1]));
    if (limp <= 0) {
      g.lineTo(U(E[0]), Z(E[1])); g.lineTo(U(Bq[0]), Z(Bq[1])); g.lineTo(U(C[0]), Z(C[1]));
    } else {
      // supported as far as the needle still reaches (never back past the skin), limp beyond
      const S = N[1] > E[1] ? N : E;
      const floor = cz + 0.45 * b;
      const Q = [Bq[0] + limp * 1.2, Bq[1] + limp * Math.max(0, Math.min(floor, cz) - Bq[1])];
      const Cl = [C[0], C[1] + limp * (floor - C[1])];
      g.lineTo(U(E[0]), Z(E[1])); if (S !== E) g.lineTo(U(S[0]), Z(S[1]));
      g.quadraticCurveTo(U(Q[0]), Z(Q[1]), U(Cl[0]), Z(Cl[1]));
    }
    g.stroke();
  };
  if (!n.shielded && N[1] > -12) {
    const Nb = along(N, back);
    g.strokeStyle = '#5d646d'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(U(N[0]), Z(N[1])); g.lineTo(U(Nb[0]), Z(Nb[1])); g.stroke();
    g.strokeStyle = '#b9c0c8'; g.lineWidth = 1;
    g.beginPath(); g.moveTo(U(N[0]), Z(N[1]) - 0.5); g.lineTo(U(Nb[0]), Z(Nb[1]) - 0.5); g.stroke();
  }
  g.strokeStyle = 'rgba(225,230,236,0.5)'; g.lineWidth = 4; g.lineJoin = 'round'; g.lineCap = 'round';
  cathPath();
  // the hub's flash chamber, top right
  g.fillStyle = 'rgba(255,255,255,0.25)'; g.fillRect(XS.w - 22, 4, 18, 7);
  g.fillStyle = A.flash.artery ? `rgb(${200 + 55 * pulse},30,30)` : '#a01020';
  g.fillRect(XS.w - 21, 5, Math.round(16 * A.flash.level), 5);
  // the readout: the angle, in or out of this phase's window (a symbol too, not colour alone)
  const deg = Math.round(n.pitch), win = A.pierce.flashAt == null ? [ang.pierceMin, ang.pierceMax]
    : A.done.has('flash') ? [0, ang.threadMax] : [ang.lowerMin, ang.lowerMax];
  const inWin = deg >= win[0] && deg <= win[1], close = !inWin && (deg >= win[0] - 4 && deg <= win[1] + 4);
  const ro = $('ivXsAngle');
  if (ro) { ro.textContent = `${deg}° ${inWin ? '✓' : close ? '~' : '✗'}`; ro.className = 'ivxs-angle ' + (inWin ? 'in' : close ? 'close' : 'out'); }
  drawStrip();
}
// the top-down strip: the vein's direction against the needle's
function drawStrip() {
  const cv = $('ivXsStrip'); if (!cv) return;
  const g = cv.getContext('2d'); g.clearRect(0, 0, cv.width, cv.height);
  g.fillStyle = '#1b2433'; g.fillRect(0, 0, cv.width, cv.height);
  const yaw = A.needle.yaw * D, cx = cv.width / 2, cy = cv.height / 2;
  g.save(); g.translate(cx, cy); g.rotate(yaw);
  g.fillStyle = 'rgba(70,90,150,0.9)'; g.fillRect(-cv.width, -4 - A.vein.dy, cv.width * 2, 8);
  g.restore();
  g.strokeStyle = '#e8edf2'; g.lineWidth = 2;
  g.beginPath(); g.moveTo(8, cy + A.mark.lateral * 1.5); g.lineTo(cv.width - 8, cy + A.mark.lateral * 1.5); g.stroke();
}

/* ---------------------------------------------------------------- the screen */
function toast(msg) {
  if (!msg) return;
  const el = $('ivToast'); if (!el) return;
  el.textContent = msg; el.classList.add('on');
  clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove('on'), 2200);
}
// the supply tray: each item drawn plainly, as it lies on a real tray
const TOOLS = [
  { id: 'tourniquet', label: 'Tourniquet', svg: '<path d="M9 35 L22 13 Q26 5 20 5 Q14 5 18 13 L31 35" fill="none" stroke="#e8875a" stroke-width="5.5" stroke-linejoin="round"/>' },
  { id: 'pad', label: 'Alcohol swab', svg: '<g transform="rotate(-8 20 20)"><rect x="6" y="8" width="28" height="24" rx="2" fill="#fbfbfc" stroke="#c3c9cf"/><rect x="8" y="14" width="24" height="9" fill="#2f74c0"/><rect x="11" y="16.4" width="15" height="1.7" fill="#fff"/><rect x="11" y="19.4" width="10" height="1.7" fill="#fff"/></g>' },
  { id: 'catheter', label: 'IV', svg: '<path d="M21 19 C7 22, 1 33, 10 35.5 L17 35.5" fill="none" stroke="#cdd7e0" stroke-width="2.2"/>'
    + '<rect x="5" y="17" width="20" height="8" rx="4" fill="#a9adb2" transform="rotate(-38 15 21)"/>'
    + '<path d="M20 11 L31 8.5 L26.5 19 Z" style="fill:var(--gc,#f08a9b)"/><line x1="26" y1="12.5" x2="38.5" y2="2.5" stroke="#6b737c" stroke-width="1.5"/>'
    + '<rect x="3.5" y="28.5" width="6" height="4" rx="1" fill="#1d2563"/>'
    + '<rect x="16.5" y="32.3" width="2.8" height="6.4" style="fill:var(--gc,#f08a9b)"/><rect x="19" y="32" width="14" height="7" rx="3.5" fill="#1d2563"/><rect x="33" y="33.5" width="5" height="4" rx="1.2" fill="#e6ecf1" stroke="#b9c3cc" stroke-width=".6"/>' },
  { id: 'teggaderm', label: 'Teggaderm', svg: '<path d="M7 9h26a2 2 0 0 1 2 2v18a2 2 0 0 1-2 2H22v-7h-4v7H7a2 2 0 0 1-2-2V11a2 2 0 0 1 2-2z" fill="#f3efe4" stroke="#c9c2ad"/><rect x="12" y="12" width="16" height="10" rx="2" fill="#e3f0fb" stroke="#9fc0dc"/>' },
  { id: 'syringe', label: 'Flush', svg: '<g transform="rotate(-38 20 20)"><rect x="2" y="18.6" width="4" height="2.8" fill="#d5dde4"/><rect x="6" y="14.5" width="21" height="11" rx="1.5" fill="#f2f7fb" stroke="#9fb0bf"/><rect x="7.5" y="16" width="12.5" height="8" fill="#d6ecff"/>'
    + '<rect x="20" y="15.3" width="2.3" height="9.4" fill="#222"/><path d="M9 14.5v3M11 14.5v2M13 14.5v3M15 14.5v2M17 14.5v3M19 14.5v2" stroke="#3a4048" stroke-width=".8"/>'
    + '<rect x="27" y="11.5" width="1.7" height="17" rx=".6" fill="#c9d3dc"/><rect x="22.3" y="19" width="13.5" height="2" fill="#c9d3dc"/><rect x="35.5" y="14.5" width="2.2" height="11" rx="1" fill="#c9d3dc"/></g>' },
  { id: 'cap', label: 'Cap', svg: '<rect x="15" y="9" width="10" height="17" rx="3" fill="#ddd8f6" stroke="#a69de0"/><rect x="13" y="25" width="14" height="3" rx="1" fill="#cfc8f2" stroke="#a69de0"/><rect x="13" y="29.5" width="14" height="3" rx="1" fill="#cfc8f2" stroke="#a69de0"/><rect x="17" y="7" width="6" height="3" rx="1.2" fill="#f4f2fc" stroke="#a69de0"/>' },
  { id: 'gauze', label: 'Gauze', svg: '<rect x="7" y="7" width="26" height="26" rx="2" fill="#fbfbf8" stroke="#c4c9ce"/><path d="M7 15.7h26M7 24.3h26M15.7 7v26M24.3 7v26" stroke="#dde1e4"/>' },
];
function setTool(id) {
  tool = tool === id ? null : id;
  document.querySelectorAll('#ivTools button').forEach((b) => b.classList.toggle('on', b.dataset.tool === tool));
  if (tool === 'syringe' && A) A.syringeTouched = false;
  if (tool === 'cap' && A) A.capTouched = false;
  document.body.classList.toggle('iv-tool', !!tool);
  refresh();
}
// which tool, if any, the current step wants in the hand (for the Guided glow)
const STEP_TOOL = { tourniquet: 'tourniquet', clean: 'pad', seal: 'catheter', align: 'catheter', dressing: 'teggaderm', syringe: 'syringe', cap: 'cap' };
function refresh() {
  if (!A) return;
  // (each step in this site's words: the hand's tourniquet goes above the wrist, its angle is shallower)
  const st = IV.currentStep(A), si = IV.stepIndex(st), step = IV.stepText(A, si);
  const guided = A.mode === 'guided', assess = A.mode === 'assessment';
  // the step card: the step, one line, the controls (Practice: the controls; Assessment: nothing)
  const card = $('ivStep');
  if (card) {
    if (A.ended && !A.finished) {
      card.innerHTML = `<div class="ivs-t ivs-bad">${IV.errorText(A, A.ended.code).msg}</div>`
        + `<div class="ivs-do">${!A.pressure.removed ? 'Remove the catheter.' : !A.pressure.gauze ? 'Gauze over the site.' : 'Hold pressure.'}</div>`
        + `<div class="ivs-keys">${!A.pressure.removed ? chip('Left-drag ↓', 'on the needle') : !A.pressure.gauze ? chip('Tool', 'gauze') + chip('Left-click', 'site') : chip('Hold left-click', 'on the gauze')}</div>`
        + (A.pressure.gauze ? '<div class="ivs-prog dry" id="ivProg"><i id="ivPressFill"></i><span id="ivPressLab"></span></div>' : '');
    } else if (A.finished) card.innerHTML = '';
    else {
      const mini = miniStep();
      const title = guided ? `<div class="ivs-t"><span class="ivs-n">${si}</span>${step.title}</div>` : '';
      const doText = mini ? mini.do : step.do;
      const doLine = guided && doText ? `<div class="ivs-do">${doText}</div>` : '';
      const prep = st === 'prep' ? `<div class="ivs-prep">${P.prep.map((p) => `<button data-prep="${p}" class="${A.prep.has(p) ? 'on' : ''}">${PREP_LABEL[p]}</button>`).join('')}</div>` : '';
      const ks = (assess ? '' : `<div class="ivs-keys">${(mini ? mini.keys : step.keys).map(([k, v]) => chip(k, v)).join('')}</div>`)
        + (mini?.newKit ? '<div class="ivs-prep"><button data-newkit="1">New kit</button></div>' : '');
      const fprog = st === 'flush' && !assess && A.syringe.locked ? '<div class="ivs-prog" id="ivFlushProg"><i id="ivFlushFill"></i><span id="ivFlushLab"></span></div>' : '';
      const prog = st === 'clean' && !assess && !mini ? '<div class="ivs-prog" id="ivProg"><i id="ivProgFill"></i><span id="ivProgLab"></span></div>' : '';
      card.innerHTML = title + doLine + prep + ks + prog + fprog;
      card.querySelectorAll('[data-prep]').forEach((b) => b.addEventListener('click', () => { IV.tickPrep(A, b.dataset.prep); refresh(); }));
      card.querySelector('[data-newkit]')?.addEventListener('click', () => {
        IV.replaceKit(A); Object.assign(PREP, { pack: 'closed', lift: 0, sealPeak: 0 }); refresh();
      });
    }
    card.classList.toggle('empty', !card.innerHTML);
  }
  // the tool tray: the tool this step wants glows in Guided
  document.querySelectorAll('#ivTools button').forEach((b) => {
    b.classList.toggle('want', guided && (STEP_TOOL[st] === b.dataset.tool || (A.ended && A.pressure.removed && b.dataset.tool === 'gauze')) && tool !== b.dataset.tool);
  });
  // the checklist (Guided)
  const cl = $('ivChecklist');
  if (cl) cl.start = 0;
  if (cl) cl.innerHTML = guided ? cfg.steps.map((s, i) => `<li class="${A.done.has(IV.STEP_IDS[i]) ? 'done' : i === si ? 'cur' : ''}">${IV.stepText(A, i).title}</li>`).join('') : '';
  $('ivChecklistWrap')?.classList.toggle('hide', !guided);
  // the cross-section shows from the seal to the withdrawal, Guided and Practice
  const xs = !assess && A.mark && (A.done.has('seal') || A.needle.inSkin || PREP.atSite) && (!A.needle.shielded || st === 'clamp1') && stepView() !== 'prepSharps' && !A.finished;
  $('ivXs')?.classList.toggle('show', !!xs);
  viewKey = stepView();
  const want = touchPadFor(st);
  // (with the needle in hand all of its buttons have their place from the start: one more coming in as the vein
  // was entered moved the column, and the thumb that held the skin was then on the angle)
  const keep = want.has('traction') ? ['up', 'down', 'thread'] : [];
  document.querySelectorAll('#ivTouch [data-t]').forEach((b) => { const t = b.dataset.t; b.classList.toggle('show', want.has(t)); b.classList.toggle('wait', keep.includes(t) && !want.has(t)); });
  $('ivTouch')?.classList.toggle('any', want.size > 0);
  paint();
}
const chip = (k, v) => `<span class="ivk"><b>${k}</b>${v}</span>`;

/* ---------------------------------------------------------------- the touch pad
   A phone has no right button, no wheel and no keys: these buttons stand in for them, the same
   handlers behind them. Hold for traction; tap or hold the arrows to angle (▲▼) and turn or
   twist (◀▶); Thread, Pull and Push are the wheel; Feel makes a finger drag palpate. Each shows only when its
   step wants it. */
const TOUCH = [
  { id: 'feel', label: 'Feel', toggle: true },
  { id: 'traction', label: 'Hold', hold: ' ' },
  { id: 'up', label: '\u25B2', rep: 'x', tip: 'Steeper' },
  { id: 'down', label: '\u25BC', rep: 'z', tip: 'Flatter' },
  { id: 'left', label: '\u25C0', rep: 'q', tip: 'Turn / twist' },
  { id: 'right', label: '\u25B6', rep: 'e', tip: 'Turn / twist' },
  { id: 'thread', label: 'Thread', wheel: -100, every: 260 },
  { id: 'pull', label: 'Pull', wheel: 60, tip: 'Pull the plunger back' },
  { id: 'push', label: 'Push', wheel: -60, tip: 'Push the plunger' },
];
const fakeKey = (k, down) => onKey({ key: k, code: k === ' ' ? 'Space' : 'Key' + k.toUpperCase(), repeat: false, preventDefault() {} }, down);
function wireTouchPad() {
  const pad = $('ivTouch'); if (!pad) return;
  pad.innerHTML = TOUCH.map((b) => `<button type="button" data-t="${b.id}" title="${b.tip || b.label}">${b.label}</button>`).join('');
  for (const b of TOUCH) {
    const el = pad.querySelector(`[data-t="${b.id}"]`);
    let timer = 0;
    const stop = () => { clearInterval(timer); timer = 0; if (b.hold) fakeKey(b.hold, false); el.classList.remove('down'); };
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      try { el.setPointerCapture(e.pointerId); } catch { /* */ }
      if (!A) return;
      if (b.toggle) { keys.f = !keys.f; el.classList.toggle('on', keys.f); if (!keys.f) ptr.felt = false; return; }
      el.classList.add('down');
      if (b.hold) { fakeKey(b.hold, true); return; }
      const once = () => (b.wheel ? ivWheel({ deltaY: b.wheel, preventDefault() {} }) : (fakeKey(b.rep, true), fakeKey(b.rep, false)));
      once(); timer = setInterval(once, b.every || 120);
    });
    for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(ev, stop);
  }
}
// which of the pad's buttons this moment wants
function touchPadFor(st) {
  const show = new Set();
  if (!A || A.finished || A.ended) return show;
  if (['palpate', 'clean'].includes(st) || keys.f) show.add('feel');
  const atSite = kitAtSite() && !A.cath.hubbed;
  if (atSite && ['align', 'anchor', 'insert', 'flash', 'thread'].includes(st)) { show.add('traction'); show.add('left'); show.add('right'); }
  if (atSite && ['anchor', 'insert', 'flash', 'thread'].includes(st)) { show.add('up'); show.add('down'); }
  if (A.pierce.front && !A.cath.hubbed) show.add('thread');
  if (A.syringe.locked && st === 'flush') { show.add('pull'); show.add('push'); }
  if ((A.syringe.on && (st === 'syringe' || st === 'syringeOff')) || (A.cap.on && !A.cap.locked)) { show.add('left'); show.add('right'); }
  return show;
}
const PREP_LABEL = { hygiene: 'Hand hygiene', gloves: 'Gloves', patientId: 'Patient ID', order: 'Order' };

/* Hotspots: round buttons over the small things there are to click (clamp, port, tourniquet,
   the dressing's edges). They glow when the step wants them, in Guided. */
function hotspots(cam) {
  const box = $('ivHot'); if (!box || !A || !R3) return;
  const st = IV.currentStep(A), list = [];
  const { THREE } = ctx;
  if (R3.band.visible && A.tq.on && R3.band.userData.anchor) list.push({ id: 'tq', at: R3.band.userData.anchor, want: st === 'tqoff', icon: '⊂⊃', tip: 'Tourniquet' });
  if (R3.kit.visible && A.cath.hubbed) {
    list.push({ id: 'clamp', at: worldOfKitPart(R3.clampM), want: ['clamp1', 'clamp2', 'clamp3'].includes(st), icon: A.clampOpen ? '◇' : '◆', tip: A.clampOpen ? 'Clamp: open' : 'Clamp: closed' });
    if (!A.portOpen && !A.cap.locked) list.push({ id: 'portcap', at: worldOfKitPart(R3.portCap), want: st === 'portcap', icon: '○', tip: 'Port cap' });
    if (A.portOpen && (tool === 'syringe' || tool === 'cap')) list.push({ id: 'port', at: worldOfKitPart(R3.port), want: true, icon: '◎', tip: 'Port' });
  }
  if (A.mode !== 'assessment' && R3.prep?.O && !A.ended) {
    if (tool === 'pad' && PREP.swab === 'closed' && PREP.swabT < 0.05) list.push({ id: 'cueSwab', at: prepPoint([SWAB_AT[0] - 2.3, 0.3, SWAB_AT[2] - 2.3]), cue: true });
    if (tool === 'pad' && PREP.swab === 'open') list.push({ id: 'cuePad', at: prepPoint([SWAB_AT[0], 0.5, SWAB_AT[2] - 2.4]), cue: true });
    if (tool === 'syringe' && PREP.flush !== 'ready' && PREP.flushT < 0.05 || (tool === 'syringe' && PREP.flush !== 'ready' && PREP.flush !== 'closed')) {
      const fl = R3.prep.flush;
      list.push({ id: 'cueFlush', at: PREP.flush === 'closed' ? prepPoint([FLUSH_AT[0] - SLEEVE.L / 2 + 1.3, 0.4, FLUSH_AT[2]]) : prepWorldOf(PREP.flush === 'open' ? fl.syr : fl.wcap), cue: true });
    }
    if (sharpsStage()) list.push({ id: 'cueSharps', at: ptr.kind === 'toBox' ? prepPoint([SHARPS_AT[0], KIT.SPENT.rim, SHARPS_AT[2] + 0.3]) : prepWorldOf(R3.prep.spent), cue: true });
    if ((tool === 'catheter' || IV.currentStep(A) === 'seal') && !kitAtSite() && !A.kit.off) {
      if (PREP.pack === 'closed') { if (PREP.packT < 0.05) list.push({ id: 'cueTab', at: prepPoint([PACK_AT[0] + LID.x0 + 0.45, LID.y + 0.2, PACK_AT[2] + LID.W / 2 - 0.45]), cue: true }); } else list.push({ id: 'cueKit', at: hubWorld(), cue: true });
    }
  }
  if (A.dressing.placed && !A.done.has('dressing') && A.dressingAt) {
    const m = A.mark, c = A.dressingAt, t = m.tan, hw = 3, hh = 3.5;
    const pts = [[c.a + t[0] * hh, c.l + t[1] * hh], [c.a - t[1] * hw, c.l + t[0] * hw], [c.a - t[0] * hh, c.l - t[1] * hh], [c.a + t[1] * hw, c.l - t[0] * hw]];
    pts.forEach((p, i) => { if (!A.dressing.edges[i]) list.push({ id: 'edge' + i, at: G.worldAt(p[0], p[1]), want: true, icon: '·', tip: 'Press the edge' }); });
  }
  const cv = ctx.three.renderer.domElement, r = cv.getBoundingClientRect(), br = box.getBoundingClientRect();
  const seen = new Set();
  for (const h of list) {
    const v = new THREE.Vector3(...h.at).project(cam);
    if (v.z > 1 || Math.abs(v.x) > 1 || Math.abs(v.y) > 1) continue;      // (off the view: no button over the panels)
    let el = box.querySelector(`[data-hot="${h.id}"]`);
    if (!el) {
      el = document.createElement('button'); el.dataset.hot = h.id; el.type = 'button';
      el.addEventListener('pointerdown', (e) => { e.stopPropagation(); hotClick(h.id); });
      box.appendChild(el);
    }
    el.textContent = h.cue ? '' : h.icon; el.title = h.tip || '';
    el.classList.toggle('cue', !!h.cue);
    el.classList.toggle('want', A.mode === 'guided' && h.want);
    el.style.left = (r.left - br.left + (v.x * 0.5 + 0.5) * r.width) + 'px';
    el.style.top = (r.top - br.top + (-v.y * 0.5 + 0.5) * r.height) + 'px';
    seen.add(h.id);
  }
  box.querySelectorAll('[data-hot]').forEach((el) => { if (!seen.has(el.dataset.hot)) el.remove(); });
}
function hotClick(id) {
  if (!A) return;
  let r = { ok: true };
  if (id === 'tq') { r = IV.releaseTourniquet(A); if (r.ok) sfx('slip'); }
  else if (id === 'clamp') { r = IV.toggleClamp(A); if (r.ok) sfx('click'); }
  else if (id === 'portcap') { r = IV.removePortCap(A); if (r.ok) sfx('click'); }
  else if (id === 'port') {
    if (tool === 'syringe') {
      if (PREP.flush !== 'ready') { toast('Open the flush first.'); return; }
      r = IV.attachSyringe(A, !!A.syringeTouched); ptr.sawBlood = false;
    }
    else if (tool === 'cap') r = IV.attachCap(A, !!A.capTouched);
    if (r.ok) setTool(null);
  } else if (id.startsWith('edge')) { r = IV.pressEdge(A, +id.slice(4)); if (r.ok) sfx('press'); }
  if (!r.ok && r.why) toast(r.why);
  refresh();
}

/* ---------------------------------------------------------------- the debrief */
function showDebrief() {
  const el = $('ivDebrief'); if (!el) return;
  const db = IV.debrief(A), s = db.score, mode = A.mode;
  const head = mode === 'guided' ? '<div class="ivd-score">Done</div>'
    : `<div class="ivd-score ${mode === 'assessment' ? (s.pass ? 'pass' : 'fail') : ''}">${s.total}<small>/100</small>${mode === 'assessment' ? `<span>${s.pass ? 'PASS' : 'FAIL'}</span>` : ''}</div>`;
  const cats = mode === 'guided' ? '' : `<div class="ivd-cats">${Object.entries(cfg.score.weights).map(([k, w]) =>
    `<div><span>${k}</span><i style="width:${(s.cat[k] / w * 100).toFixed(0)}%"></i><b>${Math.round(s.cat[k])}/${w}</b></div>`).join('')}</div>`;
  const steps = `<ol class="ivd-steps" start="0">${db.steps.map((st) => `<li class="${st.t == null ? 'miss' : st.errors.length ? 'err' : ''}">`
    + `<span>${st.title}</span><em>${st.t == null ? '—' : st.t.toFixed(0) + ' s'}</em>${st.errors.map((m) => `<b>${m}</b>`).join('')}</li>`).join('')}</ol>`;
  const tips = db.tips.length ? `<div class="ivd-tips">${db.tips.map((t) => `<p>${t}</p>`).join('')}</div>` : '';
  el.innerHTML = `<div class="ivd-card">${head}${cats}<div class="ivd-row"><div>${steps}</div><div><canvas id="ivTrace" width="300" height="140"></canvas>`
    + `<div class="ivd-meta">Tourniquet ${s.tourniquetS.toFixed(0)} s · total ${s.timeS.toFixed(0)} s · veins ${Math.round(A.difficulty * 100)}% hidden</div>`
    // what the line will take on the CT injector: the gauge's rating, or the vein's where lower
    + `<div class="ivd-meta">${A.gauge} G, ${(cfg.sites[A.site].label || A.site).toLowerCase()}: contrast at up to ${db.rateLimit} mL/s${db.rateLimit < P.gauges[A.gauge].rateMLs ? ' (the vein\'s limit, not the catheter\'s)' : ''}</div>${tips}</div></div>`
    + `<div class="ivd-btns"><button id="ivRetry">Retry</button><button id="ivSetupBtn">Change setup</button></div></div>`;
  el.classList.add('show');
  drawTrace(db);
  $('ivRetry').onclick = () => { el.classList.remove('show'); start(); };
  $('ivSetupBtn').onclick = () => { el.classList.remove('show'); A = null; showSetup(true); };
}
function drawTrace(db) {
  const cv = $('ivTrace'); if (!cv) return;
  const g = cv.getContext('2d'), tr = db.trace;
  g.fillStyle = '#121a26'; g.fillRect(0, 0, cv.width, cv.height);
  if (tr.length < 2) { g.fillStyle = '#7f8ea3'; g.font = '12px sans-serif'; g.fillText('No insertion', 12, 24); return; }
  const t0 = tr[0].t, t1 = tr[tr.length - 1].t || t0 + 1;
  const X = (t) => 8 + (t - t0) / (t1 - t0) * (cv.width - 16);
  // the pierce window, shaded
  const Ya = (a) => cv.height - 8 - a / 45 * (cv.height - 16);
  g.fillStyle = 'rgba(80,180,120,0.15)'; g.fillRect(8, Ya(A.P.angles.pierceMax), cv.width - 16, Ya(A.P.angles.pierceMin) - Ya(A.P.angles.pierceMax));
  g.strokeStyle = '#e6edf5'; g.lineWidth = 1.5; g.beginPath();
  tr.forEach((p, i) => (i ? g.lineTo(X(p.t), Ya(p.pitch)) : g.moveTo(X(p.t), Ya(p.pitch)))); g.stroke();
  const maxS = Math.max(...tr.map((p) => p.s), 1), Ys = (s) => cv.height - 8 - s / maxS * (cv.height - 16);
  g.strokeStyle = '#d7a64a'; g.beginPath();
  tr.forEach((p, i) => (i ? g.lineTo(X(p.t), Ys(p.s)) : g.moveTo(X(p.t), Ys(p.s)))); g.stroke();
  if (db.flashAt != null) { g.strokeStyle = '#d0303a'; g.beginPath(); g.moveTo(X(db.flashAt), 4); g.lineTo(X(db.flashAt), cv.height - 4); g.stroke(); }
  g.font = '11px sans-serif'; g.fillStyle = '#e6edf5'; g.fillText('angle', 12, 14);
  g.fillStyle = '#d7a64a'; g.fillText('depth', 54, 14); g.fillStyle = '#d0303a'; g.fillText('flash', 98, 14);
}

/* ---------------------------------------------------------------- the frame */
let prevTip = 'outside', prevStep = null, prevFlash = false, prevEnded = false;
function frame(now) {
  loop = requestAnimationFrame(frame);
  if (!ctx || ctx.S.mode !== 'iv' || !R3 || !G || !R3.patch) return;
  const dt = Math.min(0.1, (now - (lastT || now)) / 1000); lastT = now;
  if (A && !A.finished) {
    IV.update(A, dt); followWheel(dt);
    if (A.ended && ptr.kind === 'press' && ptr.down) IV.holdPressure(A, dt);
    // events worth a sound or a redraw
    if (A.tip === 'lumen' && prevTip !== 'lumen' && A.mode === 'guided') sfx('pop');
    prevTip = A.tip;
    const st = IV.currentStep(A);
    if (st !== prevStep || (A.flash.level > 0) !== prevFlash || !!A.ended !== prevEnded) {
      prevStep = st; prevFlash = A.flash.level > 0; prevEnded = !!A.ended;
      refresh();
    }
    // the skin changes slowly (veins filling, a bruise spreading, the prep drying): ten times a second
    if ((A.tq.fill > 0 && A.tq.fill < 1) || A.hematoma > 0 || A.infiltration > 0 || (A.clean.dryFrom != null && !A.clean.dry)
      || (A.clean.dry && A.t - (A.clean.dryAt ?? -99) < 12.5)) {
      if (now - (frame.painted || 0) > 100) { paint(); frame.painted = now; }
    }
    if (A.flags.length) toast(A.flags.shift().msg);
  }
  // (the last step, or End, finishes the attempt from an input handler: the debrief follows on the next frame)
  if (A && A.finished && !A.debriefShown) { A.debriefShown = true; showDebrief(); }
  animatePrep(dt);
  if (A) { placeKit(dt); placeSyringe(dt); placeBand(dt); placeDressing(dt); placeHands(dt); } else R3.kit.visible = false;
  animateRings(dt);
  updateCamera(dt);
  hotspots(ctx.three.cam);
  if ($('ivXs')?.classList.contains('show')) drawSection();
  // the tourniquet clock
  const tq = $('ivTq');
  if (tq && A) {
    const s = IV.tourniquetTime(A);
    tq.textContent = A.tq.on || s > 0 ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}` : '–:––';
    tq.className = 'ivtq ' + (s > P.tourniquet.limitS ? 'over' : s > P.tourniquet.warnS ? 'warn' : A.tq.on ? 'on' : '');
  }
  // the flush: drawn back for blood, then pushed; the speed against the line's limit (the
  // catheter's rating, or a hand vein's own where that is lower)
  const ff = $('ivFlushFill');
  if (ff && A) {
    const fs = A.syringe, max = IV.rateLimit(A), rate = performance.now() - (ptr.lastPush || 0) < 300 ? fs.rate : 0;
    ff.style.width = (Math.min(1, fs.vol / P.flush.volumeML) * 100).toFixed(1) + '%';
    $('ivFlushLab').textContent = !fs.checked ? 'Pull back first: blood?'
      : `${fs.vol.toFixed(1)} / ${P.flush.volumeML} mL \u00b7 ${rate.toFixed(1)} mL/s (${A.P.flush.minRateMLs}\u2013${max})`;
    ff.parentElement.classList.toggle('bad', rate > max || (rate > 0 && rate < A.P.flush.minRateMLs));
  }
  // pressure on the gauze: how long left to hold
  const pr = $('ivPressFill');
  if (pr && A?.ended) {
    pr.style.width = (Math.min(1, A.pressure.held / P.pressureS) * 100).toFixed(1) + '%';
    $('ivPressLab').textContent = `Pressure · ${Math.max(0, Math.ceil(P.pressureS - A.pressure.held))} s`;
  }
  // the needle's angle, in Assessment, where there is no section to read it from
  const an = $('ivAngle');
  if (an) {
    const show = !!A && A.mode === 'assessment' && !!A.mark && kitAtSite() && !A.needle.shielded && !A.ended && !A.finished;
    an.classList.toggle('show', show);
    if (show) $('ivAngleV').textContent = `${Math.round(A.needle.pitch)}\u00b0`;
  }
  // the clean: how much is scrubbed, then how long left to dry
  const pf = $('ivProgFill');
  if (pf && A && !A.done.has('clean')) {
    const c = A.clean, pc = P.clean;
    let f, lab, dry = false;
    if (c.dryFrom != null && !c.dry && pc.dryS > 0) {
      f = Math.min(1, (A.t - c.dryFrom) / pc.dryS); dry = true;
      lab = `Drying · ${Math.max(0, Math.ceil(pc.dryS - (A.t - c.dryFrom)))} s · hands off`;
    } else {
      const fc = Math.min(1, c.coverage / pc.coverage), ft = Math.min(1, c.scrub / pc.scrubS);
      f = Math.min(fc, ft);
      lab = (fc >= 1 && ft < 1 ? 'Keep scrubbing' : ft >= 1 && fc < 1 ? 'Cover the whole circle' : 'Scrub') + ` · ${Math.round(f * 100)}%`;
    }
    pf.style.width = (f * 100).toFixed(1) + '%';
    pf.parentElement.classList.toggle('dry', dry);
    $('ivProgLab').textContent = lab;
  }
  // the flash, magnified, for every mode (it is what the hand sees)
  const fb = $('ivFlashFill');
  if (fb && A) { fb.style.width = (A.flash.level * 100).toFixed(0) + '%'; fb.classList.toggle('art', !!A.flash.artery); }
  $('ivFlash')?.classList.toggle('gone', !A || !A.mark || A.needle.shielded || !!A.pressure.removed);
}

/* ---------------------------------------------------------------- setup, start, the mode */
function showSetup(on) {
  document.body.classList.toggle('iv-setup', on);
  $('ivSetup')?.classList.toggle('show', on);
  $('ivRun')?.classList.toggle('show', !on);
  if (on) { $('ivStep').innerHTML = ''; $('ivStep').classList.add('empty'); $('ivXs')?.classList.remove('show'); }
  // a phone: the setup is its own page, the attempt is in the room (after the pager has caught
  // up with the mode change)
  setTimeout(() => window.__mobileSetPage?.(on ? 'setup' : 'bay'), 0);
}
let loading = 0;
async function loadSite() {
  const site = cfg.sites[setup.site], S = ctx.S, mine = ++loading, gone = () => mine !== loading || S.mode !== 'iv';
  // (the skin of the limb and the room's own things, side by side: over a network that is most of the wait)
  if (!KIT || S.subject !== site.subject) { const [ok] = await during('Loading the IV room', Promise.all([ctx.showSkin(site.subject, openSite), loadParts()])); if (!ok) return false; }
  if (gone()) return false;
  await opening('Setting up the site', () => { if (!gone()) laySite(); });
  return !gone();
}
const openSite = () => loadSite().then((ok) => { if (ok) ctx.syncScene(); }).catch((e) => { console.error('IV room', e); toast('The room did not load.'); });
/* The arm laid on its board with everything round it, and the first picture drawn (so that nothing halts later).
   laid: what is out now. An attempt uses it up; the next one gets its things new, on the same limb. */
let laid = null;
function laySite() {
  const { S, three } = ctx;
  S.objRot = { x: 0, y: 0, z: 0 }; S.objOff.x = 0; S.objOff.z = 0; S.objOff.y = 0; S.joints = {}; S.legRot = 0;
  ctx.syncScene(); disposeRoom(); makeRoom();
  const under = skinOf(three.chestGroup);
  if (!G || G.siteKey !== setup.site || under !== limb) { limb = under; G = buildGeometry(cfg.sites[setup.site], setup.site, limb.caster, ctx.phantomPose()); }
  placeBoard(); buildPatch(); ivSyncScene();
  if (three.ivView) three.ivView.q = null;
  three.renderer.compile(three.scene, three.cam); laid = { site: setup.site, gauge: setup.gauge };
}
// the board under the limb, the table beside it, the room round them (ivRoom.js), and the overview framing
function placeBoard() { SUITE.layOut(R3, G, limb, suite, new ctx.THREE.Box3().setFromObject(ctx.three.chestGroup)); }
async function start() {
  attempts += 1;
  if (!KIT || !G || G.siteKey !== setup.site) { if (!await loadSite()) return; } else if (!R3 || laid?.site !== setup.site || laid.gauge !== setup.gauge) await opening('Setting up the site', laySite);
  laid = null;
  A = IV.createAttempt(cfg, { ...setup, number: attempts });
  // (Assessment: somewhere between some veins seen and none, unannounced)
  A.difficulty = (setup.mode === 'assessment' ? 25 + 5 * Math.floor(Math.random() * 16) : setup.difficulty) / 100;
  $('ivTools')?.style.setProperty('--gc', P.gauges[setup.gauge].color);
  tool = null; keys.space = false; keys.f = false; ptr.hand = null; ptr.felt = false;
  resetPrep();
  prevTip = 'outside'; prevStep = null; prevFlash = false; prevEnded = false;
  if (ctx.three.ivView) ctx.three.ivView.zoom = 1;
  showSetup(false);
  setTool(null);
  refresh();
}
function restart() { $('ivDebrief')?.classList.remove('show'); attempts = Math.max(0, attempts - 1); start(); }

export function ivSyncScene() {
  if (!ctx) return;
  const { S, three } = ctx;
  const on = S.mode === 'iv';
  if (R3) R3.group.visible = on;
  if (suite) suite.group.visible = on && !!R3;
  if (!on) return;
  if (three.tube) three.tube.visible = false;
  if (three.lamp) three.lamp.intensity = 0;
  if (three.cr) three.cr.visible = false;
  for (const k of ['det', 'detMarks', 'detArrow', 'aecGroup']) if (three[k]) three[k].visible = false;
  // (the room's own light: ivRoom.js)
  if (three.amb) three.amb.intensity = suite ? 0 : 0.95;
  if (three.key) three.key.intensity = suite ? 0 : 1.0;
  if (three.rim) three.rim.intensity = suite ? 0 : 0.35;
}
export function ivApplyMode(on) {
  if (!ctx) return;
  if (on) {
    attempts = 0; A = null;
    showSetup(true);
    openSite();
    cancelAnimationFrame(loop); lastT = 0; loop = requestAnimationFrame(frame);
  } else {
    cancelAnimationFrame(loop); loop = 0;
    loading++; disposeRoom(); G = null; A = null; laid = null;
    ctx.three.ivView = null;
    const { amb, key, rim } = ctx.three; if (amb) amb.intensity = 0.9; if (key) key.intensity = 0.9; if (rim) rim.intensity = 0.35;
    $('ivDebrief')?.classList.remove('show');
  }
  ivSyncScene();
}

/* ---------------------------------------------------------------- the guided tutorial's hold on the room
   Each of its steps starts from the point of the attempt it is about, whatever was skipped, gone back over or
   gone wrong: what comes before is done for the learner, properly, in Guided on the inside of the elbow. */
const LESSON = { site: 'antecubital', mode: 'guided', gauge: '20', difficulty: 25 };
function lesson() {
  for (const [id, k] of [['ivSiteSeg', 'site'], ['ivModeSeg', 'mode'], ['ivGaugeSeg', 'gauge']]) { const b = document.querySelector(`#${id} [data-v="${LESSON[k]}"]`); if (b && setup[k] !== LESSON[k]) b.click(); }
  const d = $('ivDiff'); if (d && +d.value !== LESSON.difficulty) { d.value = LESSON.difficulty; d.dispatchEvent(new Event('input')); }
}
// the best place on this arm to mark: on a big vein with nothing against it, nearest the middle of the site
function bestSite() {
  let best = null;
  for (const f of G.feats) if (f.kind === 'vein') for (const [a, l] of f.pts) {
    if (a > 0.5 || a < -5) continue;                              // (in the open, clear of the strap's tails)
    const at = siteAt(a, l); if (!at || at.site.veinId !== f.id || (at.site.artery && Math.abs(at.site.artery.lateral) < 8)) continue;
    const T = structuredClone(A); T.finished = T.ended = null; T.step = Math.max(T.step, IV.stepIndex('palpate')); IV.STEP_IDS.slice(0, IV.stepIndex('palpate')).forEach((s) => T.done.add(s)); T.done.delete('clean');
    const r = IV.markSite(T, at.site); if (!r.ok || r.reasons.length) continue;
    const n = nearest(f, a, l), k = Math.min(f.pts.length - 1, n.i + 13), e = [f.pts[k][0] - a, f.pts[k][1] - l], bend = Math.abs(e[0] * n.tan[1] - e[1] * n.tan[0]);   // (how far it strays from straight in 2.5 cm)
    const v = at.site.radius - 0.3 * at.site.depth - 0.35 * Math.hypot(a + 1.5, l) - 6 * bend; if (!best || v > best.v) best = { v, a, l };
  }
  return best;
}
const pass = (s) => { for (let t = 0; t < s; t += 0.05) IV.update(A, 0.05); };
const DO = {
  prep: () => P.prep.forEach((p) => IV.tickPrep(A, p)),
  tourniquet: () => { IV.applyTourniquet(A, true); buildBand(G.site.tourniquetAboveCm + 3); R3.band.visible = true; R3.taut = 1; pass(25); },
  palpate: () => { const b = bestSite(); markAt(b.a, b.l); },
  clean: () => { cleanCells().fill(1); IV.cleanStroke(A, 1, P.clean.scrubS); pass(P.clean.dryS + 0.2); Object.assign(PREP, { swab: 'out', swabT: 1, swabPop: 1, swabLift: 1 }); },
  seal: () => { IV.sealSlide(A, 2); IV.sealRelease(A, 2); Object.assign(PREP, { pack: 'out', packT: 1, lift: 1 }); },
  align: () => IV.setYaw(A, 0),
  anchor: () => IV.setTraction(A, true),
  insert: () => { IV.setPitch(A, 22); for (let d = 0; d < 20 && !A.flash.level; d += 0.2) { IV.advance(A, 0.2); IV.update(A, 0.05); } pass(1.1); },
  flash: () => { IV.setPitch(A, 12); for (let d = 0; d < 4 && A.cathTip !== 'lumen'; d += 0.2) { IV.advance(A, 0.2); IV.update(A, 0.05); } IV.setPitch(A, 10); },
  thread: () => { for (let i = 0; i < 40 && !A.cath.hubbed; i++) IV.thread(A, 1); },
  withdraw: () => { IV.setTraction(A, false); IV.withdrawNeedle(A, 99); IV.disposeNeedle(A); Object.assign(PREP, { sharps: 'done', nx: 0, fall: 9, landed: 1 }); R3.away = 1; },
  clamp1: () => IV.toggleClamp(A),
  tqoff: () => IV.releaseTourniquet(A),
  dressing: () => { A.dressingAt = { a: A.mark.a, l: A.mark.l }; IV.placeDressing(A, 0, dressingCovers(A.dressingAt)); for (let i = 0; i < 4; i++) IV.pressEdge(A, i); },
  portcap: () => IV.removePortCap(A),
  syringe: () => { Object.assign(PREP, { flush: 'ready', flushT: 1, flushLift: 1, capOff: 1 }); IV.attachSyringe(A); IV.twistSyringe(A, 90); },
  clamp2: () => IV.toggleClamp(A),
  flush: () => { IV.aspirate(A, 1); for (let i = 0; i < 99 && !A.done.has('flush'); i++) { IV.flush(A, 0.2, 0.1); IV.update(A, 0.1); } },
  clamp3: () => IV.toggleClamp(A),
  syringeOff: () => IV.twistSyringe(A, -90),
  cap: () => { IV.attachCap(A); IV.twistCap(A, 90); },
};
async function anew() {
  $('ivDebrief')?.classList.remove('show'); lesson();
  for (let i = 0; i < 200; i++) { const was = A; await start(); if (A && A !== was) return; await new Promise((r) => setTimeout(r, 60)); }
}
// (last: how far on it may already be and still count as there; prep: how the supplies are then)
async function carryTo(id, last = id, prep = null) {
  const want = IV.stepIndex(id), at = () => IV.stepIndex(IV.currentStep(A));
  if (!A || A.finished || A.ended || A.kit.off || at() > IV.stepIndex(last) || A.mode !== LESSON.mode || G?.siteKey !== LESSON.site) await anew();
  for (let n = 0, again = 0; n < 60 && at() < want; n++) {
    const was = at(); DO[IV.currentStep(A)](); IV.update(A, 0.02);
    if ((at() <= was || A.ended) && !again++) await anew();           // (it could not be done from there, as when the vein was missed)
  }
  if (tool && STEP_TOOL[id] !== tool) setTool(null);
  if (prep) Object.assign(PREP, prep);
  viewPinned = null; paint(); refresh();
}

export function initIV(context) {
  ctx = context;
  // setup: the site, the mode, the gauge
  const seg = (id, key) => document.querySelectorAll(`#${id} button`).forEach((b) => b.addEventListener('click', async () => {
    setup[key] = b.dataset.v;
    document.querySelectorAll(`#${id} button`).forEach((x) => x.classList.toggle('on', x === b));
    if (key === 'site' && ctx.S.mode === 'iv' && await loadSite()) ctx.syncScene();
  }));
  seg('ivSiteSeg', 'site'); seg('ivModeSeg', 'mode'); seg('ivGaugeSeg', 'gauge');
  // under the sites, what the chosen one asks of the technique (the hand: a smaller gauge, a
  // shallower angle, a slower injection)
  const segEl = $('ivSiteSeg');
  if (segEl && !$('ivSiteNote')) segEl.insertAdjacentHTML('afterend', '<div class="ivsite-note" id="ivSiteNote"></div>');
  const syncNote = () => { const n = $('ivSiteNote'); if (n) n.textContent = cfg.sites[setup.site]?.note || ''; };
  document.querySelectorAll('#ivSiteSeg button').forEach((b) => b.addEventListener('click', syncNote));
  syncNote();
  // difficulty: how much of the veins shows. Set in Guided and Practice; Assessment draws its own
  const diff = $('ivDiff');
  const syncDiff = () => {
    const assess = setup.mode === 'assessment';
    if (diff) { diff.disabled = assess; setup.difficulty = +diff.value; }
    if ($('ivDiffV')) $('ivDiffV').textContent = assess ? 'Random' : `${setup.difficulty}%`;
    $('ivDiffWrap')?.classList.toggle('off', assess);
  };
  diff?.addEventListener('input', syncDiff);
  document.querySelectorAll('#ivModeSeg button').forEach((b) => b.addEventListener('click', syncDiff));
  syncDiff();
  $('ivStart')?.addEventListener('click', () => { attempts = 0; start(); });
  $('ivRestart')?.addEventListener('click', restart);
  $('ivEnd')?.addEventListener('click', () => { if (A && !A.finished) IV.finish(A); });
  wireTouchPad();
  $('ivBack')?.addEventListener('click', () => { if (A && !A.finished && !confirm('Leave this attempt?')) return; A = null; showSetup(true); });
  const tools = $('ivTools');
  if (tools) {
    tools.innerHTML = TOOLS.map((t) => `<button type="button" data-tool="${t.id}" title="${t.label}"><svg viewBox="0 0 40 40" aria-hidden="true">${t.svg}</svg><span>${t.label}</span></button>`).join('');
    tools.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => setTool(b.dataset.tool)));
  }
  document.querySelectorAll('#ivViews button').forEach((b) => b.addEventListener('click', () => {
    viewPinned = viewPinned === b.dataset.view ? null : b.dataset.view;
    document.querySelectorAll('#ivViews button').forEach((x) => x.classList.toggle('on', x.dataset.view === viewPinned));
    if (ctx.three.ivView) ctx.three.ivView.zoom = 1;
  }));
  document.addEventListener('keydown', (e) => onKey(e, true));
  document.addEventListener('keyup', (e) => onKey(e, false));
  window.addEventListener('blur', () => { if (keys.space && A && A.mark) IV.setTraction(A, false); keys.space = false; keys.f = false; });
  // the hook the browser checks drive the room with: where a site point is on the screen
  if (typeof window !== 'undefined') window.radsimIV = { attempt: () => A, IV, cfg, geometry: () => G, room: () => R3, start, setup, view: () => ctx.three.ivView, THREE: () => ctx.THREE, three: () => ctx.three,
    prep: () => PREP, setTool, refresh, mark: markAt, lesson, carryTo, bestSite, finishUp: () => { DO.cap(); refresh(); }, toSetup: () => { A = null; $('ivDebrief')?.classList.remove('show'); showSetup(true); }, band: (a) => { buildBand(a); R3.band.visible = true; }, limb: () => limb, suite: () => suite, dress: (a, l) => { A.dressingAt = { a, l }; refresh(); },
    hit: (x, y) => hitPatch({ clientX: x, clientY: y }, ctx.three.renderer.domElement, ctx.three.cam), tool: () => tool,
    screen: (a, l) => {
      const { THREE, three } = ctx, w = G.worldAt(a, l), v = new THREE.Vector3(...w).project(three.cam);
      const r = three.renderer.domElement.getBoundingClientRect();
      return { x: r.left + (v.x * 0.5 + 0.5) * r.width, y: r.top + (-v.y * 0.5 + 0.5) * r.height };
    } };
}
