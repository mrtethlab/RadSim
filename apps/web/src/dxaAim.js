/* ============================================================================
   WHAT THE OPERATOR AIMS BY: the centring laser and the points felt on the patient
   ============================================================================
   The laser is a light: a thin red cross thrown down from the underside of the arm's head, lying on whatever
   it falls on, as the CT's do. It is 2 inches across on the skin, whatever the skin's height.
   The points are the bones the laser is placed from (data/palpation.json), on the skin where they are felt:
   both iliac crests and both ASIS for the spine; for a hip those of its side and its greater trochanter; the
   ulnar styloid for a forearm (measured on the arm itself: dxa.js forearmWorld).
   The arm's head is over all of them, so it is seen through while it stands between them and the eye.
   Frame, as dxa.js: cm, the pad's surface at y = 0. */
import * as THREE from 'three';
import palpation from './data/palpation.json';
import { skinPoint } from './core/palpation.js';
import { LOONAR } from './dxaRoom.js';

const LASER_IN = 2;                                                    // the cross is 2 in across
const HALF = LASER_IN * 2.54 / 2, SPREAD = 1.3;                        // cm; and how far the light reaches past it
const FROM = LOONAR.HEAD_UNDER - 1.6;                                  // where the light leaves the head
const s8 = Math.SQRT1_2;
/* Where each is felt from, when it is not from where the x-ray room feels it: the crest from the front of the
   flank, level with the bone (that room comes at it from above, and its mark is 5 cm up the waist). */
const FELT = { iliacCrestR: [0.7, 0.714, 0], iliacCrestL: [-0.7, 0.714, 0], trochanterR: [s8, s8, 0], trochanterL: [-s8, s8, 0] };
const NAME = { iliacCrest: 'Iliac crest', asis: 'ASIS', trochanter: 'Greater trochanter', ulnarStyloid: 'Ulnar styloid' };
export const POINTS = {
  spine: ['iliacCrestR', 'iliacCrestL', 'asisR', 'asisL'], hipL: ['iliacCrestL', 'asisL', 'trochanterL'], hipR: ['iliacCrestR', 'asisR', 'trochanterR'],
};

function cookie() {
  const S = 256, cv = document.createElement('canvas'); cv.width = cv.height = S; const g = cv.getContext('2d'), a = S / 2 / SPREAD;
  g.fillStyle = '#000'; g.fillRect(0, 0, S, S); g.lineCap = 'round';
  for (const [w, c] of [[15, 'rgba(255,255,255,.14)'], [9.5, 'rgba(255,255,255,.36)'], [5.5, '#fff']]) { g.strokeStyle = c; g.lineWidth = w; g.beginPath(); g.moveTo(S / 2 - a, S / 2); g.lineTo(S / 2 + a, S / 2); g.moveTo(S / 2, S / 2 - a); g.lineTo(S / 2, S / 2 + a); g.stroke(); }
  const t = new THREE.CanvasTexture(cv); t.anisotropy = 8; return t;
}
function label(text) {
  const cv = document.createElement('canvas'), g = cv.getContext('2d'), font = '600 44px "Barlow Condensed", Arial, sans-serif'; g.font = font; const w = Math.ceil(g.measureText(text).width) + 34; cv.width = w; cv.height = 64;
  g.font = font; g.fillStyle = 'rgba(14,18,21,.78)'; g.beginPath(); g.roundRect(1, 1, w - 2, 62, 14); g.fill(); g.fillStyle = '#ffe3df'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, w / 2, 34);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, transparent: true })); s.scale.set(w / 64 * 3, 3, 1); s.renderOrder = 13; return s;
}

export function buildAim(parent, head) {
  // (its `visible` never changes while the room is up: the number of lights in a scene is compiled into every
  // material, so the laser is put out by its brightness)
  const light = new THREE.SpotLight(0xff2222, 0, 120, 0.4, 0.02, 0); light.map = cookie(); light.castShadow = false; light.visible = false; light.shadow.camera.up.set(0, 0, -1);
  const marks = new THREE.Group(); marks.visible = false; parent.add(light, light.target, marks);
  let key = '', points = [];
  /* vm: the patient's volume; flips: how it lies in this room; pose: { rot, center }; styloid: { at, dir } on
     the skin, in the room, for a forearm */
  function place(region, subject, vm, flips, pose, styloid = null) {
    const want = [region, subject, !!vm?.data, !!styloid].join(); if (want !== key) {
      key = want; for (const p of points) { marks.remove(p.g); p.g.traverse((o) => { o.geometry?.dispose?.(); o.material?.map?.dispose(); o.material?.dispose(); }); } points = [];
      if (vm?.data) for (const k of styloid ? ['ulnarStyloid'] : POINTS[region] || []) {
        const d = palpation[subject]?.[k]; if (!d && !styloid) continue; const dir = styloid ? styloid.dir : FELT[k] || d.dir, skin = styloid ? styloid.at : skinPoint(vm, flips, [d.x, d.y, d.z], dir), g = new THREE.Group();
        const dot = new THREE.Mesh(new THREE.SphereGeometry(0.75, 20, 14), new THREE.MeshBasicMaterial({ color: 0xff2020 })), halo = new THREE.Mesh(new THREE.RingGeometry(1.15, 1.6, 36), new THREE.MeshBasicMaterial({ color: 0xff3b30, transparent: true, opacity: 0.7, side: THREE.DoubleSide, depthTest: false, depthWrite: false })), name = label(NAME[k.replace(/[RL]$/, '')]);
        dot.renderOrder = 11; halo.renderOrder = 12; g.add(dot, halo, name); marks.add(g); points.push({ k, g, halo, name, skin, dir });
      }
    }
    const R = pose.rot, c = pose.center, turn = (p) => [0, 3, 6].map((r) => R[r] * p[0] + R[r + 1] * p[1] + R[r + 2] * p[2]);
    for (const p of points) { if (styloid) { p.skin = styloid.at; p.dir = styloid.dir; } const s = styloid ? p.skin.map((v, i) => v - c[i]) : turn(p.skin), d = styloid ? p.dir : turn(p.dir); p.g.position.set(s[0] + c[0] + d[0] * 0.3, s[1] + c[1] + d[1] * 0.3, s[2] + c[2] + d[2] * 0.3); p.halo.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(...d)); if (p.k.startsWith('troch')) p.name.position.set(d[0] * 13, -4, 2); else p.name.position.set(d[0] * 5.4, d[1] * 2 + (p.k.startsWith('asis') ? 5.5 : 3), d[2] * 5.4); }
  }
  /* on: the mode is up; lit: the laser is on (off during a scan); x, z where it points; y the skin's height there */
  const at = new THREE.Vector3(); let clear = false;
  function laser({ on, lit, x, z, y, points: show }) {
    light.visible = on; const d = Math.max(3, FROM - y), end = d + 10, fall = (1 - (d / end) ** 4) ** 2;
    // (it ends 10 cm under the skin: a light with no shadow would go through the patient to the floor)
    light.distance = end; light.intensity = on && lit ? 34 / fall : 0; marks.visible = on && lit && show; clear = on && lit;
    light.position.set(x, FROM, z); light.target.position.set(x, 0, z); light.target.updateMatrixWorld(); at.set(x, y, z);
    light.angle = Math.atan(HALF * SPREAD / d);
  }
  // the head goes clear while it hides the cross or a point: asked as each picture is drawn
  const mats = [...new Set(head.flatMap((m) => m.material))].map((m) => ({ m, full: m.opacity })), box = new THREE.Box3(), ray = new THREE.Ray(), eye = new THREE.Vector3(), p = new THREE.Vector3(), hit = new THREE.Vector3(); let k = 1, last = 0;
  for (const { m } of mats) m.transparent = true;
  const hides = (t) => { ray.origin.copy(eye); ray.direction.copy(t).sub(eye).normalize(); return !!ray.intersectBox(box, hit) && hit.distanceTo(eye) < t.distanceTo(eye); };
  head[0].onBeforeRender = (r, sc, cam) => {
    eye.setFromMatrixPosition(cam.matrixWorld); box.makeEmpty(); for (const m of head) { m.geometry.boundingBox || m.geometry.computeBoundingBox(); box.union(p2.copy(m.geometry.boundingBox).applyMatrix4(m.matrixWorld)); }
    const want = clear && (hides(at) || (marks.visible && points.some((q) => hides(p.setFromMatrixPosition(q.g.matrixWorld))))) ? 0.2 : 1, now = performance.now(), dt = Math.min(0.1, (now - last) / 1000); last = now;
    k += (want - k) * Math.min(1, dt * 9); if (Math.abs(want - k) < 0.01) k = want; for (const { m, full } of mats) { m.opacity = full * k; m.depthWrite = k > 0.98 && full === 1 && !m.isMeshBasicMaterial; }
  };
  const p2 = new THREE.Box3();
  return { light, marks, place, laser, get points() { return points.map((q) => ({ k: q.k, at: q.g.position.toArray() })); }, get head() { return k; } };
}
