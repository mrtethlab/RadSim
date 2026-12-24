/* THE ARM, for the IV film: the app's own skin meshes, loaded for the film alone and placed as the IV room
   places them (the mesh in mm, x and y flipped, a tenth of a unit to the mm); the painter that keeps what the
   skin shows; the veins, the artery and the nerve as tubes under it for the cutaways. What touches the skin, a
   site's own coordinates and the picture on it are the room's (ivArm.js, core/ivGeometry.js). Units cm; `a` cm
   along the limb toward the heart, `l` cm across it, on the skin. */
import * as THREE from 'three';
import cfg from '../../../data/iv.json';
import { buildGeometry, nearest, v3 } from '../../../core/ivGeometry.js';
import { makeLimb, veinArt, paintSkin, PX } from '../../../ivArm.js';

export { v3, nearest };

// a skin mesh, its middle at `at`, and what can be done to it (ivArm.js makeLimb)
export async function loadSkin(api, url, at = [0, 0, 0]) {
  const g = await api.loadGlb(url);
  g.traverse((o) => {
    if (!o.isMesh) return;
    if (!o.geometry.attributes.normal) o.geometry.computeVertexNormals();
    o.castShadow = true; o.receiveShadow = true;
    const vc = !!o.geometry.attributes.color;
    o.material = new THREE.MeshStandardMaterial({ roughness: 0.72, metalness: 0, vertexColors: vc, color: vc ? 0xffffff : 0xd8a080 });
  });
  const group = new THREE.Group(); group.scale.set(-0.1, -0.1, 0.1); group.position.set(...at); group.add(g);
  return { group, limb: makeLimb(group), at };
}
export const siteOn = (key, skin) => buildGeometry(cfg.sites[key], key, skin.limb.caster, { center: skin.at });

/* What the skin shows, redrawn only when that changes. s: { fill (the tourniquet's, 0..1), mark: {a, l} | null,
   markA, wet (0..1, the shine), wetR (cm) or wiped ([[a, l], ...], where the swab has been), bruise, swell,
   swellAt, guide, guideA }. */
export function makePainter(G, P) {
  // the veins half full and full, and between those a blend: no steps to be seen as they fill
  const made = new Map(), canvas = () => { const c = document.createElement('canvas'); c.width = P.cv.width; c.height = P.cv.height; return c; };
  const at = (i) => { if (!made.has(i)) made.set(i, veinArt(G, P, { fill: i / 2 })); return made.get(i); };
  const mixed = { pic: canvas(), rel: canvas() }, mask = canvas();
  function veins(fill) {
    const x = Math.max(0, Math.min(2, fill * 2)), i = Math.min(1, Math.floor(x)), u = x - i;
    if (u < 0.01) return at(i); if (u > 0.99) return at(i + 1);
    for (const k of ['pic', 'rel']) {
      const g = mixed[k].getContext('2d'); g.globalCompositeOperation = 'source-over'; g.clearRect(0, 0, P.cv.width, P.cv.height);
      g.globalAlpha = 1 - u; g.drawImage(at(i)[k], 0, 0); g.globalCompositeOperation = 'lighter'; g.globalAlpha = u; g.drawImage(at(i + 1)[k], 0, 0);
    }
    return mixed;
  }
  function wetMask(s) {
    const g = mask.getContext('2d'); g.clearRect(0, 0, mask.width, mask.height); g.fillStyle = g.strokeStyle = '#e6b9a8'; g.lineCap = g.lineJoin = 'round';
    if (s.wiped) { g.lineWidth = 2.2 * PX; g.beginPath(); s.wiped.forEach((q, i) => { const [x, y] = P.toPx(q[0], q[1]); if (i) g.lineTo(x, y); else g.moveTo(x, y); }); g.stroke(); return mask; }
    const [x, y] = P.toPx(s.mark.a, s.mark.l); g.beginPath(); g.arc(x, y, (s.wetR || 2.5) * PX, 0, 7); g.fill(); return mask;
  }
  let key = '';
  function paint(s) {
    const r = (v, n) => Math.round((v || 0) * n), wet = s.mark && s.wet > 0;
    const k = [r(s.fill, 40), s.mark?.a, s.mark?.l, r(s.markA ?? 1, 10), wet && r(s.wet, 40), s.wetR, s.wiped && `${s.wiped.length}:${(s.wiped.at(-1) || []).map((v) => v.toFixed(1))}`, r(s.bruise, 30), r(s.swell, 40), s.guide && s.guide.length, r(s.guideA, 10)].join();
    if (k === key) return;
    key = k;
    paintSkin(P, { ...s, veins: veins(s.fill || 0), wet: wet ? wetMask(s) : null, wetA: s.wet || 0 });
  }
  for (let i = 0; i < 3; i++) at(i);                              // (made while the film loads, not as it plays)
  return { paint };
}

/* A feature as a tube at its depth, for the cutaways. depth: of the vessel's top (iv.json), so its middle is at
   depth + wall + radius. */
export function featureTube(G, f, { color, radius, depthMM } = {}) {
  const r = (radius ?? f.radius) / 10, dc = ((depthMM ?? f.depth) + 0.4) / 10 + r;
  const pts = f.pts.filter((_, i) => i % 2 === 0 || i === f.pts.length - 1).map(([a, l]) => { const w = G.worldAt(a, l), n = G.normalAt(a, l); return new THREE.Vector3(w[0] - n[0] * dc, w[1] - n[1] * dc, w[2] - n[2] * dc); });
  const curve = new THREE.CatmullRomCurve3(pts);
  const m = new THREE.Mesh(new THREE.TubeGeometry(curve, Math.max(24, pts.length * 3), r, 18, false), new THREE.MeshStandardMaterial({ color, roughness: 0.45, metalness: 0.05, emissive: color, emissiveIntensity: 0.55 }));
  m.userData.curve = curve; m.userData.r = r;
  return m;
}
