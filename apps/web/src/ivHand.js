/* A GLOVED HAND, from the app's own hand scan (services/compute/app/build_iv_hand.py): one skin on
   sixteen bones, its joints where they were measured on the scan. Its frame: +z toward the fingers,
   +y the back of the hand, +x the thumb's side of a right hand (side 1; a left hand is its mirror),
   the origin at the wrist. The glove's wrinkles, the nail felt through it and its fine grain are
   drawn in the material, from where each point lies on the hand at rest. Units: cm. */
import * as THREE from 'three';
import { sheet, smooth } from './anim/kit/form.js';

const D = Math.PI / 180;
let proto = null, coming = null;
export const handReady = () => !!proto;
export function loadHand(base = import.meta.env?.BASE_URL || '/') {
  coming ||= (async () => {
    const at = `${base}models/ivhand/ivhand`;
    const [j, ab] = await Promise.all([fetch(`${at}.json`).then((r) => r.json()), fetch(`${at}.bin.gz`).then((r) => r.arrayBuffer())]);
    const u = new Uint8Array(ab);
    // (some servers undo the gzip themselves)
    const raw = u[0] === 31 && u[1] === 139 ? await new Response(new Blob([ab]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer() : ab;
    proto = unpack(j, raw);
    return proto;
  })().catch((e) => { coming = null; throw e; });
  return coming;
}
function unpack(j, ab) {
  const { nv, nt, scale } = j, W = j.wrist, pos = new Float32Array(nv * 3), u8 = new Uint8Array(ab);
  const dv = new DataView(ab); let o = 0;
  for (let k = 0; k < 3; k++) { let q = 0; for (let i = 0; i < nv; i++, o += 2) { q = (q + dv.getInt16(o, true)) << 16 >> 16; pos[3 * i + k] = q / scale - W[k]; } }
  const planar = (n, norm) => { const a = new Uint8Array(nv * n); for (let k = 0; k < n; k++) for (let i = 0; i < nv; i++) a[n * i + k] = u8[o++]; return new THREE.BufferAttribute(a, n, norm); };
  const skinIndex = planar(4, false), skinWeight = planar(4, true), felt = planar(3, true);
  const idx = new Uint16Array(nt * 3), lo = o, hi = o + nt * 3;
  for (let i = 0, q = 0; i < idx.length; i++) { q += (u8[lo + i] | (u8[hi + i] << 8)) << 16 >> 16; idx[i] = q; }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('skinIndex', skinIndex); g.setAttribute('skinWeight', skinWeight); g.setAttribute('felt', felt);
  g.setIndex(new THREE.BufferAttribute(idx, 1)); g.computeVertexNormals();
  g.userData.shared = true;
  const rel = (c) => new THREE.Vector3(c[0] - W[0], c[1] - W[1], c[2] - W[2]);
  const bones = j.bones.map((b) => (b.c ? { name: b.name, parent: b.parent, c: rel(b.c), axis: new THREE.Vector3(...b.axis), along: new THREE.Vector3(...b.along) } : { name: b.name, c: new THREE.Vector3() }));
  const pads = Object.fromEntries(Object.entries(j.pads).map(([k, p]) => [k, { bone: p.bone, p: rel(p.p), n: new THREE.Vector3(...p.n) }]));
  return { geo: g, bones, pads, poses: j.poses, cuffZ: j.cuff - W[2], endZ: j.end - W[2] };
}

/* The glove's surface: a value noise of the point's place on the hand at rest, stretched along the
   finger where it bends (the glove folds across it), fine grain all over, the nail's plate proud. */
const NOISE = `
float ghash(vec3 p){ p = fract(p * 0.3183099 + vec3(0.71, 0.113, 0.419)); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float gnoise(vec3 x){ vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(ghash(i), ghash(i + vec3(1,0,0)), f.x), mix(ghash(i + vec3(0,1,0)), ghash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(ghash(i + vec3(0,0,1)), ghash(i + vec3(1,0,1)), f.x), mix(ghash(i + vec3(0,1,1)), ghash(i + vec3(1,1,1)), f.x), f.y), f.z); }
float gloveH(vec3 p, vec3 f){
  float w = gnoise(vec3(p.x * 1.5 + p.z * 0.6, p.y * 1.5, p.z * 7.0)); w = 1.0 - abs(2.0 * w - 1.0);
  float fold = gnoise(vec3(p.x * 1.1, p.y * 1.3, p.z * 1.6 + p.x * 0.8)); fold = 1.0 - abs(2.0 * fold - 1.0);
  return (1.0 - f.z) * (0.045 * f.x * w * w + 0.03 * f.x * fold + 0.016 * f.y + 0.0011 * gnoise(p * 34.0) + 0.006 * fold * (0.3 + f.x));
}`;
/* ghost: { at (points of the hand at rest), near, far, haze }: a hand at work does not hide what it works on. The
   glove is solid near those points and gone at `far`; the haze is the rest of it, a see-through skin that ends
   before the wrist. */
const GHOST = `varying vec3 vRest; uniform vec3 gAt[2]; float ghostD() { return min(distance(vRest, gAt[0]), distance(vRest, gAt[1])); }`;
export function gloveMaterial(env, { color = 0x3d68bd, skin = 0xb98468, ghost = null } = {}) {
  const m = new THREE.MeshPhysicalMaterial({ color, roughness: 0.46, metalness: 0, clearcoat: 0.18, clearcoatRoughness: 0.5, envMap: env || null, envMapIntensity: 0.55 });
  m.onBeforeCompile = (s) => {
    s.uniforms.armSkin = { value: new THREE.Color(skin) }; if (ghost) { s.uniforms.gAt = { value: ghost.at }; s.uniforms.gR = { value: new THREE.Vector3(ghost.near, ghost.far, ghost.haze || 0) }; }
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 felt; varying vec3 vFelt; varying vec3 vRest;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFelt = felt; vRest = position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vFelt; uniform vec3 armSkin; ${ghost ? `${GHOST} uniform vec3 gR;` : 'varying vec3 vRest;'}\n${NOISE}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float gH = gloveH(vRest, vFelt);
        diffuseColor.rgb *= 0.93 + 0.1 * vFelt.y + 0.09 * gnoise(vRest * 1.3) - 0.1 * vFelt.x * (1.0 - smoothstep(0.0, 0.03, gH));
        diffuseColor.rgb = mix(diffuseColor.rgb, armSkin, vFelt.z);${ghost ? ' { float far = smoothstep(gR.x, gR.y, ghostD()); diffuseColor.a *= gR.z > 0.0 ? gR.z * far * smoothstep(-5.0, 0.5, vRest.z) : 1.0 - far; }' : ''}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        { vec3 sx = dFdx(vViewPosition), sy = dFdy(vViewPosition); vec3 r1 = cross(sy, normal), r2 = cross(normal, sx);
          float det = dot(sx, r1); float hx = dFdx(gH), hy = dFdy(gH);
          vec3 gr = sign(det) * (hx * r1 + hy * r2); normal = normalize(abs(det) * normal - gr); }`);
  };
  // (a veil keeps the depth, of what is seen: what has faded away hides nothing behind it)
  if (ghost) { m.transparent = true; m.depthWrite = false; m.userData.ghost = ghost; }
  m.customProgramCacheKey = () => (ghost ? 'ivgloveghost' : 'ivglove');
  return m;
}

/* A scrub jacket's sleeve: a knitted cuff over the wrist, then loose cloth with a few folds. It
   follows the scan's own forearm, which runs off 23 degrees to the little finger's side. */
function sleeve(mat, cuffMat) {
  const g = new THREE.Group(), z0 = -5.5;
  const ring = (z) => { const k = smooth(z0, z0 - 14, z), d = z + 4.92; return [3.32 + 1.7 * k, 2.1 + 1.95 * k, -2.42 + 0.42 * d, -0.4 + 0.06 * d]; };
  const at = (z, t, e) => { const [a, b, cx, cy] = ring(z); return [cx + (a + e) * Math.cos(t), cy + (b + e) * Math.sin(t), z]; };
  g.add(new THREE.Mesh(sheet(160, 14, (u, v) => {
    const t = u * 2 * Math.PI, rib = 0.03 * Math.sin(t * 52);
    return at(z0 - 3.0 * v, t, 0.1 + rib + 0.14 * Math.sin(Math.PI * v) - (v < 0.03 ? 0.22 : 0));
  }, { closeU: true }), cuffMat));
  g.add(new THREE.Mesh(sheet(84, 52, (u, v) => {
    const z = z0 - 2.7 - 34 * v, t = u * 2 * Math.PI;
    const f = 0.34 * Math.sin(z * 0.62 + 1.6 * Math.sin(t + 0.4)) * (0.5 + 0.5 * Math.cos(t - 0.7)) + 0.18 * Math.sin(z * 1.37 + 2 * t) + 0.12 * Math.sin(3 * t + z * 0.35);
    return at(z, t, (0.35 + 0.75 * smooth(0, 0.16, v)) * smooth(-0.02, 0.05, v) + f * smooth(0, 0.12, v));
  }, { closeU: true }), mat));
  g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; o.material.side = THREE.DoubleSide; } });
  return g;
}

/* One hand. pose(name | angles) sets it; mix(a, b, t) between two; the older films' form
   ({ f: [[mcp, pip, dip] x 4], thumb: [abduction, mcp, ip] }) is understood too. tip(i): an object at
   the pad of finger i (0 the index .. 3 the little, 4 the thumb), its -y out of the pad, its +z to the
   fingertip. place(i, at, forward, up): the pad of finger i on `at` (world), +z along forward. */
export function makeHand(mat, sleeveMat, side = 1, cuffMat = sleeveMat, ghost = null) {
  const P = proto; if (!P) throw new Error('the hand is not loaded');
  const g = new THREE.Group(), inner = new THREE.Group(); inner.scale.x = side; g.add(inner);
  // (ghost: { pads: [i, j], near, far, haze }: solid near those pads, the rest of the hand a haze, or with haze 0 nothing)
  const seen = ghost && { near: ghost.near, far: ghost.far, at: [0, 1].map((k) => P.pads[['index', 'middle', 'ring', 'little', 'thumb'][ghost.pads[k] ?? ghost.pads[0]]].p) };
  if (ghost) mat = gloveMaterial(mat.envMap, { ghost: seen });
  const B = P.bones.map(() => new THREE.Bone());
  P.bones.forEach((b, i) => { if (!i) return; const p = P.bones[b.parent]; B[b.parent].add(B[i]); B[i].position.copy(b.c).sub(p.c); });
  const m = new THREE.SkinnedMesh(P.geo, mat); m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false;
  inner.add(B[0], m);
  // (bound where the bones rest: each one's own offset undone)
  m.bind(new THREE.Skeleton(B, P.bones.map((b) => new THREE.Matrix4().makeTranslation(-b.c.x, -b.c.y, -b.c.z))), new THREE.Matrix4());
  if (ghost) {
    /* In turn: the depth of the solid part, that part, the depth of the whole hand, the haze. Each is so one
       skin, not what is behind through it. */
    const layer = (mt, order) => { const d = new THREE.SkinnedMesh(P.geo, mt); d.frustumCulled = false; d.renderOrder = order; inner.add(d); d.bind(m.skeleton, new THREE.Matrix4()); };
    const veil = (within) => {
      const v = new THREE.MeshBasicMaterial({ colorWrite: false, transparent: true, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
      v.onBeforeCompile = (s) => {
        s.uniforms.gAt = { value: seen.at }; s.uniforms.gM = { value: within };
        s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vRest;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = position;')
          // (where depth is logarithmic an offset does nothing: it is set back a hair here)
          .replace('#include <logdepthbuf_vertex>', '#include <logdepthbuf_vertex>\n#ifdef USE_LOGDEPTHBUF\nvFragDepth *= 1.0006;\n#endif');
        s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${GHOST} uniform float gM;`).replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nif (ghostD() > gM || vRest.z < -5.0) discard;');
      };
      v.customProgramCacheKey = () => 'ivgloveveil';
      return v;
    };
    m.renderOrder = 21; if (ghost.haze === 0) m.castShadow = false;                     // (no shadow of a hand that is not drawn)
    layer(veil((ghost.near + ghost.far) / 2), 20); if (ghost.haze !== 0) { layer(veil(1e3), 22); layer(gloveMaterial(mat.envMap, { ghost: { ...seen, haze: ghost.haze ?? 0.34 } }), 23); }
  }
  if (sleeveMat) inner.add(sleeve(sleeveMat, cuffMat));
  const pads = ['index', 'middle', 'ring', 'little', 'thumb'].map((k) => {
    const p = P.pads[k], o = new THREE.Object3D(), b = P.bones[p.bone];
    o.position.copy(p.p).sub(b.c);
    const y = p.n.clone().negate(), z = b.along.clone().addScaledVector(y, -b.along.dot(y)).normalize();
    o.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3().crossVectors(y, z), y, z));
    B[p.bone].add(o); return o;
  });
  // the very end of each finger: the furthest its skin goes past the pad
  const ends = ['index', 'middle', 'ring', 'little', 'thumb'].map((k) => {
    const p = P.pads[k], b = P.bones[p.bone], at = P.geo.attributes.position, u = new THREE.Vector3(), best = p.p.clone(); let far = 0;
    for (let i = 0; i < at.count; i++) { u.fromBufferAttribute(at, i).sub(p.p); const t = u.dot(b.along); if (t > far && u.lengthSq() < 6) { far = t; best.fromBufferAttribute(at, i); } }
    const o = new THREE.Object3D(); o.position.copy(best).sub(b.c); B[p.bone].add(o); return o;
  });
  const q = new THREE.Quaternion(), v = new THREE.Vector3();
  let now = {};
  const NAMES = P.bones.slice(1).map((b) => b.name);
  const read = (a) => {
    if (typeof a === 'string') return P.poses[a];
    if (!a || !(a.f || a.thumb || 'spread' in a)) return a || {};
    const o = {}, f = a.f || [[10, 15, 8], [10, 15, 8], [12, 18, 10], [14, 20, 10]], t = a.thumb || [40, 10, 10];
    f.forEach((c, i) => { o[`mcp${i + 2}`] = c[0]; o[`pip${i + 2}`] = c[1]; o[`dip${i + 2}`] = c[2]; o[`mcp${i + 2}.s`] = (1.5 - i) * (a.spread || 0); });
    o.cmc1 = 40 - 0.8 * t[0]; o.mcp1 = t[1]; o.ip1 = t[2];
    return o;
  };
  function apply(o) {
    now = o;
    P.bones.forEach((b, i) => {
      if (!i) return;
      B[i].quaternion.identity();
      if (o[`${b.name}.s`]) B[i].quaternion.multiply(q.setFromAxisAngle(v.crossVectors(b.axis, b.along).normalize(), o[`${b.name}.s`] * D));
      if (o[`${b.name}.r`]) B[i].quaternion.multiply(q.setFromAxisAngle(b.along, o[`${b.name}.r`] * D));
      B[i].quaternion.multiply(q.setFromAxisAngle(b.axis, (o[b.name] || 0) * D));
    });
  }
  const pose = (a = 'relaxed') => apply({ ...read(a) });
  const mix = (a, b, t) => {
    const x = read(a), y = read(b), o = {};
    for (const n of NAMES) for (const s of ['', '.s', '.r']) { const k = n + s, d = (x[k] || 0) * (1 - t) + (y[k] || 0) * t; if (d) o[k] = d; }
    apply(o);
  };
  pose();
  const tip = (i) => pads[i];
  function place(i, at, fwd, up) {
    const z = new THREE.Vector3(...fwd).normalize(), x = new THREE.Vector3().crossVectors(new THREE.Vector3(...up), z).normalize(), y = new THREE.Vector3().crossVectors(z, x).normalize();
    g.matrixAutoUpdate = true;
    g.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z)); g.position.set(0, 0, 0); g.updateMatrixWorld(true);
    settle(i, at);
  }
  // the hand moved, unturned, until the pad of finger i (or a point [x, y, z] of the hand) is on `at`
  function settle(i, at) {
    g.updateMatrixWorld(true);
    const have = new THREE.Vector3(), inv = g.parent ? g.parent.matrixWorld.clone().invert() : new THREE.Matrix4();
    if (Array.isArray(i)) { const [a, b] = i.map((k) => tip(k).getWorldPosition(new THREE.Vector3())); have.addVectors(a, b).multiplyScalar(0.5); } else tip(i).getWorldPosition(have);
    g.position.add(new THREE.Vector3(...at).applyMatrix4(inv).sub(have.applyMatrix4(inv)));
    g.updateMatrixWorld(true);
  }
  /* The thumb and finger i closed on something at `at`: `axis` runs from the thumb's pad to the finger's,
     `fwd` the way the finger points. All in the frame the hand hangs in (its parent's). */
  function grip(at, axis, fwd, i = 0) {
    g.matrixAutoUpdate = true; g.position.set(0, 0, 0); g.quaternion.identity(); g.updateMatrixWorld(true);
    const inv = g.matrixWorld.clone().invert(), w = (o) => o.getWorldPosition(new THREE.Vector3()).applyMatrix4(inv), t = w(tip(4)), f = w(tip(i)), z = new THREE.Vector3(0, 0, 1).transformDirection(tip(i).matrixWorld).transformDirection(inv);
    const basis = (a, b) => { const x = a.clone().normalize(), y = b.clone().addScaledVector(x, -b.dot(x)).normalize(); return new THREE.Matrix4().makeBasis(x, y, new THREE.Vector3().crossVectors(x, y)); };
    const R = basis(new THREE.Vector3(...axis), new THREE.Vector3(...fwd)).multiply(basis(f.clone().sub(t), z).transpose());
    g.quaternion.setFromRotationMatrix(R); g.position.set(...at).sub(t.add(f).multiplyScalar(0.5).applyMatrix4(R)); g.updateMatrixWorld(true);
  }
  return { group: g, inner, mesh: m, bones: B, pose, mix, place, settle, grip, tip, end: (i) => ends[i], angles: () => ({ ...now }) };
}
