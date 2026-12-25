/* THE IV ROOM, for the film: the app's own treatment room, arm, table, supplies and hands (ivRoom.js, ivArm.js,
   ivKit.js, ivHand.js), laid out and moved by the same code; the catheter where the app's engine says it is; and
   what the film adds: the veins, the artery and the nerve under the skin for the cutaways.

   Everything here is set from a state, never stepped: a step may be entered anywhere, and its captions look
   ahead. */
import * as THREE from 'three';
import * as KIT from '../../../ivKit.js';
import * as ARM from '../../../ivArm.js';
import * as ROOM from '../../../ivRoom.js';
import { makeHand } from '../../../ivHand.js';
import { crumple } from '../../../ivStuff.js';
import { smooth } from '../../kit/form.js';
import { setOpacity } from '../../kit/stage.js';
import { loadSkin, siteOn, makePainter, nearest, featureTube, v3 } from './arm.js';

const D = Math.PI / 180;
const ROLL = 118;                    // (the syringe turned so that its clear side is toward the film's camera)

export async function buildRoom(api) {
  const suite = ROOM.buildRoom(api.renderer);
  const [arm] = await Promise.all([loadSkin(api, 'models/upperextremity/upperextremity_skin.glb'), KIT.loadParts(import.meta.env.BASE_URL), suite.ready]);
  const R3 = KIT.buildThings({ renderer: api.renderer, gauge: '20' }), { limb } = arm;
  const room = new THREE.Group(); api.scene.add(room); room.add(suite.group, R3.group, arm.group);

  // ---- the arm, palm up on its board, the table beside it, its veins painted
  const G = siteOn('antecubital', arm);
  ROOM.layOut(R3, G, limb, suite, new THREE.Box3().setFromObject(arm.group));
  const patch = ARM.buildPatch(G, room, { light: suite.sun }); limb.add(patch.mesh);
  const painter = makePainter(G, patch);
  const dress = ARM.buildDressing(R3.M); room.add(dress);
  const prepPoint = (q) => v3.add(R3.prep.O, v3.add(v3.mul(R3.prep.X, q[0]), v3.add(v3.mul(R3.prep.Y, q[1]), v3.mul(R3.prep.Z, q[2]))));

  // ---- the site: on the median cubital, where it runs straight for well over a catheter's length
  const mc = G.feats.find((f) => f.id === 'medianCubital');
  const nm = nearest(mc, -0.45, 0.59), [MA, ML] = nm.at;
  const mark = { a: MA, l: ML, tan: nm.tan, lateral: 0 };
  // the vein's frame at the mark (iv.js veinFrame): X along it toward the heart, Y across, Z in
  const F = (() => {
    const E = G.worldAt(MA, ML), n = G.normalAt(MA, ML);
    const p1 = G.worldAt(MA + nm.tan[0] * 0.3, ML + nm.tan[1] * 0.3);
    let X = v3.norm(v3.sub(p1, E));
    X = v3.norm(v3.sub(X, v3.mul(n, v3.dot(X, n))));
    const Z = v3.mul(n, -1), Y = v3.norm(v3.cross(Z, X));
    const pY = G.worldAt(MA - nm.tan[1] * 0.3, ML + nm.tan[0] * 0.3);
    const s = v3.dot(v3.sub(pY, E), Y) < 0 ? -1 : 1;
    return { E, X, Y: v3.mul(Y, s), Z, n };
  })();
  const toW = (q) => v3.add(F.E, v3.add(v3.mul(F.X, q[0] / 10), v3.add(v3.mul(F.Y, (q[1] - mark.lateral) / 10), v3.mul(F.Z, q[2] / 10))));
  const dirW = (d) => v3.norm(v3.add(v3.mul(F.X, d[0]), v3.add(v3.mul(F.Y, d[1]), v3.mul(F.Z, d[2]))));

  // ---- under the skin: the veins (blue), the brachial artery (red), the median nerve (yellow, medial to the
  // artery: not in the room's data, laid beside it here), for the cutaways
  const under = new THREE.Group(); room.add(under);
  const tubes = {};
  for (const f of G.feats) under.add(tubes[f.id] = featureTube(G, f, { color: f.kind === 'artery' ? 0xd23040 : 0x3f5fb8 }));
  const art = G.feats.find((f) => f.kind === 'artery');
  const nerveF = { id: 'medianNerve', kind: 'nerve', pts: art.pts.map(([a, l]) => [a, l - 0.75]), radius: 1.6, depth: 11.5 };
  under.add(tubes.medianNerve = featureTube(G, nerveF, { color: 0xf2d24a }));
  // valves: a swelling on the vein where each sits (the 'knot' a fingertip finds)
  const valveMeshes = [];
  for (const f of G.feats) for (const [a, l] of f.valves || []) {
    const w = G.worldAt(a, l), n = G.normalAt(a, l), dc = (f.depth + 0.4) / 10 + f.radius / 10;
    const m = new THREE.Mesh(new THREE.SphereGeometry(f.radius / 10 * 1.45, 24, 18), new THREE.MeshStandardMaterial({ color: 0x5b78d0, roughness: 0.4, emissive: 0x2a3c80, emissiveIntensity: 0.4 }));
    m.position.set(w[0] - n[0] * dc, w[1] - n[1] * dc, w[2] - n[2] * dc);
    m.userData.vein = f.id; tubes[f.id].add(m); valveMeshes.push(m);   // (shown with its vein)
  }
  under.visible = false;

  // ---- what presses on the skin: the strap, the fingers. Each says so here, and the skin gives under all of them
  const on = {};
  function touch(who, dent) {
    if (dent) on[who] = dent; else delete on[who];
    const list = Object.entries(on); limb.press(list.map(([, d]) => (d.dent ? { ...d.dent, depth: (x, y, z) => d.k * d.dent.depth(x, y, z) } : ARM.pressed(d.p, d.R, d.d))), list.map(([k, d]) => k + (d.dent ? d.k.toFixed(2) : d.p.map((v) => v.toFixed(2)).join() + d.d.toFixed(2))).join('|'));
  }
  // the tourniquet, 9 cm above the elbow, tied: k 0..1 how tight
  const band = R3.band; { const t = ARM.buildTourniquet(G, limb, G.site.tourniquetAlongCm, R3.M.latex); band.add(t); band.userData = t.userData; }
  function setBand(k, a = 1) {
    band.visible = a > 0; const s = 1 + 0.22 * (1 - k); band.scale.setScalar(s); band.position.set(...band.userData.dent.at.map((v) => v * (1 - s)));
    setOpacity(band, a); touch('band', k > 0.02 && a > 0 ? { dent: band.userData.dent, k: Math.round(k * 24) / 24 } : null);
  }
  /* The hands at the site: null puts one away. feel: two fingertips at (a, l), `down` cm into the skin; scrub: the
     swab under them; taut: the other hand's thumb below the mark, u 0..1. */
  const hand = {
    feel(at, down = 0.1) { R3.finger.visible = false; touch('finger', at && KIT.feel(R3, G, at, down)); },
    scrub(at) { R3.swab.visible = !!at; R3.finger.visible = false; touch('finger', at && KIT.scrub(R3, G, limb.skin, at)); },
    taut(u) { if (!(u > 0.02)) { R3.thumb.visible = false; touch('thumb', null); return; } const q = KIT.holdTaut(R3, G, mark, u); touch('thumb', u > 0.5 ? q : null); },
  };
  // and the pair whole, in their sleeves, for when they are the subject
  const { M } = R3, cloth = M.std(0x2f5f79, 0.92, 0, { bumpMap: crumple('paper'), bumpScale: 0.5 }), knit = M.std(0x274f66, 0.95);
  const pair = { left: makeHand(R3.glove, cloth, -1, knit), right: makeHand(R3.glove, cloth, 1, knit) };
  room.add(pair.left.group, pair.right.group); pair.left.group.visible = pair.right.group.visible = false;

  // ---- the kit on the vein, from an engine state
  /* st: an engine record (tip mm in the vein frame, pitch, thread, withdrawn, shielded, flash, line, cathAt); o:
     { lift (cm off the skin before it goes in), slide (mm, the seal), clampOpen (0..1), capOff (0..1), swing (0..1,
     the line laid back along the arm: once the needle is shielded), tilt (0..1, the port turned up clear of the
     arm), artery (a bright flash) } */
  function placeKit(st, o = {}) {
    const p = st.pitch * D, dW = dirW([Math.cos(p), 0, Math.sin(p)]), up = v3.mul(F.Z, -1), thr = st.thread / 10, off = (o.slide || 0) / 10, hubX = -0.15 - 2.5 - 0.45 + thr + off;
    const flat = st.shielded ? 1 : st.thread > 0 ? smooth(0, 14, st.withdrawn || 0) : 0, swing = o.swing ?? (st.shielded ? 1 : 0), tilt = (o.tilt || 0) * tiltTo;
    R3.kit.visible = true;
    KIT.setKit(R3, { at: v3.sub(toW(st.tip), v3.mul(dW, o.lift || 0)), dir: dW, up, hubX, flat, lying: R3.lying });
    KIT.drape(R3, flat > 0 ? R3.lying : null, hubX, tilt, flat || 1, swing);
    KIT.layKit(R3, { thr, off, back: (st.withdrawn || 0) / 10, settled: flat >= 1, dip: flat, needle: o.needle !== false && (!st.shielded || (o.away ?? 1) < 1), away: st.shielded ? 16 * (o.away ?? 1) ** 2 : 0, inLumen: st.flash > 0 && (st.cathAt === 'lumen' || st.thread > 0),
      line: st.line || 0, flash: st.flash, artery: o.artery, clampOpen: +(o.clampOpen ?? 1), portCap: true });
    KIT.uncap(R3, +(o.capOff || 0));
    KIT.conform(R3, limb.skin, flat >= 1);
    return hubX;
  }
  let tiltTo = 0;
  function measureTilt(st) { tiltTo = KIT.tiltClear(R3, R3.lying, placeKit({ ...st, shielded: true }, {})); R3.kit.visible = false; }
  // in the pack on the table, lifted by `lift` cm, its seal slid `slide` mm (iv.js placeKit, off the site)
  function placeKitInPack(lift = 0, slide = 0, { sheath = true, hands = false } = {}) {
    const q = KIT.AT.pack.map((v, i) => v + KIT.AT.kitInPack[i]); q[1] += lift; R3.kit.visible = true;
    KIT.orient(R3.kit, prepPoint(q), R3.prep.X, R3.prep.Y); R3.kit.updateMatrixWorld(true);
    KIT.drape(R3, null, 0, 0, smooth(0, 4.5, lift)); KIT.conform(R3, null);
    KIT.layKit(R3, { off: slide / 10, sheath, hands }); KIT.uncap(R3, 0);
  }

  /* The flush and the cap on the port. ml: in the barrel; bled: the seconds of the blood's own run (drawBack) to
     show, or null; back: cm off the port. */
  function placeSyringe({ on: there = false, ml = 5, bled = null, twist = 90, roll = ROLL, back = 0, cap = false, capTwist = 90, capBack = 0 } = {}) {
    const lay = KIT.laySyringe(R3, { on: there, twist, roll, back });
    if (cap) { KIT.laySyringe(R3, { cap: true, capTwist, back: capBack }); R3.syringe.visible = there; }
    if (there) KIT.fillSyringe(R3.syr, ml, bled === null ? null : drawn.at(bled), lay.down);
  }
  /* The blood drawn back into the saline, run once by the app's own fluid (core/ivBlood.js) while the film loads and
     kept at 30 a second: ml(t) in the barrel at t, on the port of the kit as st has it. */
  const drawn = { frames: [], rate: 30,
    at(t) { const f = this.frames[Math.max(0, Math.min(this.frames.length - 1, Math.round(t * this.rate)))]; return f || null; } };
  async function drawBack({ ml, secs }, st) {
    placeKit(st, { tilt: 1 }); const { tilt } = KIT.laySyringe(R3, { on: true, twist: 90, roll: ROLL }); R3.kit.visible = R3.syringe.visible = false;
    const flow = KIT.makeFlow(ml(0)), u = R3.syr.saline.material.userData, copy = (src) => ({ paint(data, off, step) { for (let i = 0, j = off; i < src.length; i++, j += step) data[j] = src[i]; } }), dt = 1 / 60;
    drawn.frames = [];
    for (let i = 0; i <= secs * 60; i++) {
      const m = ml(i * dt), was = ml(Math.max(0, i - 1) * dt); flow.step(dt, m, m > was + 1e-6 ? 1 : 0, tilt);
      if (i % 2 === 0) { const a = new Uint8Array(u.data.length / 4), b = new Uint8Array(a.length); flow.up.paint(a, 0, 1); flow.level.paint(b, 0, 1); drawn.frames.push({ up: copy(a), level: copy(b) }); }
      if (i % 40 === 39) await new Promise((r) => { setTimeout(r, 0); });
    }
  }
  const portWorld = () => KIT.portFrame(R3).at, portOut = () => KIT.portFrame(R3).out;

  /* The dressing over the hub and the wings: k 0..1 laid, its edges pressed down 0..1 each. */
  function placeDressing(k, edges = [1, 1, 1, 1]) {
    dress.visible = k > 0; if (!dress.visible) return;
    const key = R3.drapeKey; if (dress.userData.over !== key) { dress.userData.over = key; dress.userData.under = Object.assign(KIT.cover(R3), { key }); }
    ARM.layDressing(dress, G, limb.skin, { at: { a: MA - 0.6 * nm.tan[0], l: ML - 0.6 * nm.tan[1] }, tan: nm.tan, under: dress.userData.under, edges, held: 1.6 * (1 - k) });
  }

  // ---- the cutaway: the skin made see-through, the tubes under it shown
  function cutaway(k) {
    setOpacity(arm.group, 1 - 0.74 * k);
    // (a see-through skin still has to hide the board's far side: drawn after the tubes)
    arm.group.traverse((o) => { if (o.isMesh) o.renderOrder = k > 0 ? 3 : 0; });
    under.visible = k > 0.02;
    patch.mesh.material.uniforms.fade.value = 1 - 0.5 * k;
  }

  const S = { R3, suite, room, arm, limb, G, patch, painter, mark, F, toW, dirW, prepPoint, under, tubes, valveMeshes, nerveF, band, setBand, touch, hand, pair, dress,
    placeKit, measureTilt, placeKitInPack, placeSyringe, drawBack, placeDressing, portWorld, portOut, cutaway, siteW: G.worldAt(MA, ML) };
  return S;
}
