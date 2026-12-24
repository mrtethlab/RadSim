/* ============================================================================
   THE ARM IN THE IV ROOM AND ITS FILM: the skin of the app's own arm or hand as something that can be
   touched (dented, laid upon, kept out of), the veins seen through it, what is wiped on it, and the two
   things that wrap it, the tourniquet and the dressing.

   makeLimb(group)       the skin meshes on show in the group, in the world: { caster, skin, press, restore }
   buildPatch(G, ...)    the working area: a grid laid on the skin, carrying one painted picture and the relief
                         and the wet of it, which its shader lights
   veinArt / paintSkin   what is painted
   buildTourniquet, layDressing, layPool
   Units: cm.
   ============================================================================ */
import * as THREE from 'three';
import { mesh } from './solids.js';
import { sheet, smooth } from './anim/kit/form.js';
import { makeCaster, makeField } from './core/skinField.js';
import { v3, ringAt } from './core/ivGeometry.js';
import { crumple } from './ivStuff.js';

/* ---------------------------------------------------------------- the skin */
export function makeLimb(group) {
  group.updateWorldMatrix(true, true);
  const parts = []; group.traverseVisible((o) => { if (o.isMesh && o.geometry?.attributes.position) parts.push(part(o)); });
  let n = 0, t = 0; for (const p of parts) { n += p.W.length; t += (p.index ? p.index.length : p.W.length / 3) * 3; }
  const P = new Float32Array(n), N = new Float32Array(n), T = new Float32Array(t); let i = 0, j = 0;
  for (const p of parts) { P.set(p.W, i); N.set(p.N, i); i += p.W.length; const m = p.index ? p.index.length : p.W.length / 3; for (let k = 0; k < m; k++) { const q = 3 * (p.index ? p.index[k] : k); T[j++] = p.W[q]; T[j++] = p.W[q + 1]; T[j++] = p.W[q + 2]; } }
  const caster = makeCaster(T), skin = makeField(P, N, { h: 0.4, band: 2 });
  let key = '', extra = [];
  /* The skin pushed in: shapes: [{ at: [x, y, z], R (how far it reaches), depth(x, y, z) in cm }]. key: what it
     is made of, so that nothing is done when nothing has changed. */
  function press(shapes, k) { if (k === key) return; key = k; for (const p of [...parts, ...extra]) dent(p, shapes); }
  /* Only what is not beyond is shown (beyond(z) in the world, or null for all of it); what is touched stays whole. */
  function trim(beyond) {
    for (const p of parts) {
      const g = p.o.geometry; if (!p.index) continue; if (!beyond) { if (p.whole) { g.setIndex(p.whole); p.whole = null; } continue; }
      p.whole ||= g.index; const I = p.index, out = []; for (let k = 0; k < I.length; k += 3) if (![0, 1, 2].every((i) => beyond(p.W[3 * I[k + i] + 2]))) out.push(I[k], I[k + 1], I[k + 2]);
      g.setIndex(new THREE.BufferAttribute(new Uint32Array(out), 1));
    }
  }
  // its mean colour
  const tone = [0, 0, 0]; { let m = 0; for (const p of parts) { const c = p.o.geometry.attributes.color, k = p.o.material.color?.toArray() || [1, 1, 1]; for (let q = 0; q < p.W.length / 3; q += 7) { m++; for (let i = 0; i < 3; i++) tone[i] += k[i] * (c ? c.getComponent(q, i) : 1); } } for (let i = 0; i < 3; i++) tone[i] /= m || 1; }
  // lit as the room's other things are ({ envMap, envMapIntensity }, or null to put it back)
  function light(e) { for (const p of parts) { const m = p.o.material; if (e) { p.lit ||= { envMap: m.envMap, envMapIntensity: m.envMapIntensity }; Object.assign(m, e); } else if (p.lit) { Object.assign(m, p.lit); p.lit = null; } m.needsUpdate = true; } }
  return { caster, skin, parts, press, trim, light, tone, restore: () => { press([], ''); trim(null); light(null); }, add: (m) => { const p = part(m); extra.push(p); key = '?'; return p; }, clear: () => { extra = []; } };
}
function part(o) {
  const g = o.geometry, pos = g.attributes.position, nor = g.attributes.normal, n = pos.count, m = o.matrixWorld, s = Math.cbrt(Math.abs(m.determinant())), W = new Float32Array(3 * n), N = new Float32Array(3 * n), v = new THREE.Vector3(), e = m.elements;
  for (let i = 0; i < n; i++) {
    v.fromBufferAttribute(pos, i).applyMatrix4(m).toArray(W, 3 * i); const x = nor.getX(i), y = nor.getY(i), z = nor.getZ(i);
    v.set(e[0] * x + e[4] * y + e[8] * z, e[1] * x + e[5] * y + e[9] * z, e[2] * x + e[6] * y + e[10] * z).normalize().toArray(N, 3 * i);
  }
  return { o, pos, nor, W, N, s, index: g.index?.array || null, pos0: pos.array.slice(), nor0: nor.array.slice(), span: null };
}
function dent(p, shapes) {
  const { W, N, pos, nor, s } = p, e = p.o.matrixWorld.elements, P = pos.array, Q = nor.array, n = W.length / 3; let lo = Infinity, hi = -1;
  if (p.span) { const [a, b] = p.span; P.set(p.pos0.subarray(3 * a, 3 * b + 3), 3 * a); Q.set(p.nor0.subarray(3 * a, 3 * b + 3), 3 * a); lo = a; hi = b; }
  const was = hi >= 0, h = 0.05, all = (x, y, z) => { let d = 0; for (const q of shapes) d += q.depth(x, y, z); return d; }, unit = nor.normalized && !(Q instanceof Float32Array); let a = Infinity, b = -1;
  if (shapes.length) for (let i = 0; i < n; i++) {
    const x = W[3 * i], y = W[3 * i + 1], z = W[3 * i + 2]; let near = false;
    for (const q of shapes) { const dx = x - q.at[0], dy = y - q.at[1], dz = z - q.at[2]; if (dx * dx + dy * dy + dz * dz < q.R * q.R) { near = true; break; } }
    if (!near) continue;
    const d = all(x, y, z), gx = (all(x + h, y, z) - d) / h, gy = (all(x, y + h, z) - d) / h, gz = (all(x, y, z + h) - d) / h; if (!d && !gx && !gy && !gz) continue;
    let nx = N[3 * i], ny = N[3 * i + 1], nz = N[3 * i + 2]; const mx = -nx * d, my = -ny * d, mz = -nz * d;
    // (the matrix is a turn, a mirror and one scale: its transpose over the scale squared undoes it)
    const k = 1 / (s * s); P[3 * i] = p.pos0[3 * i] + k * (e[0] * mx + e[1] * my + e[2] * mz); P[3 * i + 1] = p.pos0[3 * i + 1] + k * (e[4] * mx + e[5] * my + e[6] * mz); P[3 * i + 2] = p.pos0[3 * i + 2] + k * (e[8] * mx + e[9] * my + e[10] * mz);
    const t = gx * nx + gy * ny + gz * nz; nx += gx - t * nx; ny += gy - t * ny; nz += gz - t * nz;
    const X = e[0] * nx + e[1] * ny + e[2] * nz, Y = e[4] * nx + e[5] * ny + e[6] * nz, Z = e[8] * nx + e[9] * ny + e[10] * nz, m = Math.hypot(X, Y, Z) || 1;
    if (unit) nor.setXYZ(i, X / m, Y / m, Z / m); else { Q[3 * i] = X / m; Q[3 * i + 1] = Y / m; Q[3 * i + 2] = Z / m; }
    if (i < a) a = i; b = i;
  }
  p.span = b >= 0 ? [a, b] : null; if (b >= 0) { lo = Math.min(lo, a); hi = Math.max(hi, b); } if (hi < 0 && !was) return;
  for (const t of [pos, nor]) { t.clearUpdateRanges(); t.addUpdateRange(3 * lo, 3 * (hi - lo + 1)); t.needsUpdate = true; }
}
// a rounded thing pressed in: deepest under it, a low welt round it
export const pressed = (at, R, depth) => ({ at, R: 3 * R, depth: (x, y, z) => { const r = Math.hypot(x - at[0], y - at[1], z - at[2]) / R; return r > 3 ? 0 : depth * (Math.exp(-r * r) - 0.12 * Math.exp(-(((r - 1.7) / 0.5) ** 2))); } });

/* The pillow under a forearm that does not lie flat: from the elbow (z1) to the hand (z0), as high as the arm is
   over the board (top) all the way, and pressed in by it. */
export function buildPillow(M, limb, { z0, z1, top, half = 11.5 }) {
  const nz = 54, nx = 44;
  // the underside of the arm over each cell, and its middle
  const lo = Array.from({ length: nz + 1 }, () => new Float32Array(nx + 1).fill(1e3)), mid = new Float32Array(nz + 1), low = new Float32Array(nz + 1).fill(1e3), cnt = new Float32Array(nz + 1), dz = (z1 - z0) / nz;
  for (const p of limb.parts) for (let i = 0; i < p.W.length; i += 3) { const k = Math.round((p.W[i + 2] - z0) / dz); if (k < 0 || k > nz) continue; mid[k] += p.W[i]; cnt[k]++; low[k] = Math.min(low[k], p.W[i + 1]); }
  for (let k = 0; k <= nz; k++) mid[k] = cnt[k] ? mid[k] / cnt[k] : (mid[k - 1] || 0); for (let q = 0; q < 6; q++) for (let k = 1; k < nz; k++) mid[k] = (mid[k - 1] + mid[k] + mid[k + 1]) / 3;
  for (const p of limb.parts) for (let i = 0; i < p.W.length; i += 3) {
    const k = Math.round((p.W[i + 2] - z0) / dz); if (k < 0 || k > nz) continue; const u = (p.W[i] - mid[k]) / half; if (Math.abs(u) > 1) continue; const j = Math.round((u + 1) / 2 * nx);
    for (let a = Math.max(0, k - 1); a <= Math.min(nz, k + 1); a++) for (let b = Math.max(0, j - 1); b <= Math.min(nx, j + 1); b++) lo[a][b] = Math.min(lo[a][b], p.W[i + 1]);
  }
  // how high it stands: what the arm needs, evened out, a little over at the sides
  const H = new Float32Array(nz + 1); for (let k = 0; k <= nz; k++) H[k] = low[k] < 1e3 ? Math.max(0, low[k] - top) : H[k - 1] || 0; for (let q = 0; q < 14; q++) for (let k = 1; k < nz; k++) H[k] = (H[k - 1] + H[k] + H[k + 1]) / 3; if (Math.max(...H) < 2) return null;
  // (rows closer together toward its ends and sides, where it turns down)
  const bunch = (t) => 0.5 + 0.5 * Math.sin(Math.PI * (t - 0.5)), read = (A, x) => { const i = Math.min(A.length - 2, Math.floor(x)); return A[i] + (A[i + 1] - A[i]) * (x - i); };
  const m = mesh(sheet(64, 84, (a, b) => {
    const p = bunch(a), q = bunch(b), u = p * 2 - 1, v = q * 2 - 1, x = p * nx, r = (dz > 0 ? 1 - q : q) * nz, z = z0 + dz * r, edge = Math.pow(1 - Math.abs(u) ** 5, 0.55) * Math.pow(1 - Math.abs(v) ** 9, 0.5);
    const full = (read(H, r) + 1.9) * edge + 0.18 * Math.sin(z * 0.9 + u * 3) * edge * Math.abs(u) + 0.12 * Math.sin(u * 9 + z * 0.4) * edge, i = Math.min(nz - 1, Math.floor(r)), under = Math.min(read(lo[i], x), read(lo[i + 1], x));
    return [read(mid, r) + u * half * (1 - 0.05 * (1 - Math.abs(v))), Math.max(top - 0.1, Math.min(top + full, under - 0.04)), z];
  }), M.std(0xcfdbe2, 0.95, 0, { side: THREE.DoubleSide })); m.castShadow = m.receiveShadow = true; return m;
}

/* ---------------------------------------------------------------- the working area */
export const PX = 48;                 // pixels to the cm of skin
/* A grid over (a, l) laid on the skin. Its picture is painted flat; the relief (how far a vein stands up) and
   the wet are a second picture, and the shader lights both by the room's own sun: a vein has a bright side and
   a shaded one, alcohol shines where the light comes back to the eye. */
export function buildPatch(G, parent, { lift = 0.05, step = 0.25, light = [0.35, 0.85, 0.35] } = {}) {
  const pr = G.site.patch, [a0, a1] = pr.along, [l0, l1] = pr.lateral, na = Math.ceil((a1 - a0) / step), nl = Math.ceil((l1 - l0) / step), W = nl + 1;
  const w = [], pos = [], uv = [], idx = [], ok = [], nor = [], ta = [], tl = [], sub = v3.sub, da = (a1 - a0) / na, dl = (l1 - l0) / nl;
  for (let i = 0; i <= na; i++) for (let j = 0; j <= nl; j++) w.push(G.worldAt(a0 + da * i, l0 + dl * j));
  for (let i = 0; i <= na; i++) for (let j = 0; j <= nl; j++) {
    const k = i * W + j, i0 = Math.max(0, i - 1), i1 = Math.min(na, i + 1), j0 = Math.max(0, j - 1), j1 = Math.min(nl, j + 1), a = a0 + da * i, l = l0 + dl * j;
    const A = v3.mul(sub(w[i1 * W + j], w[i0 * W + j]), 1 / (da * (i1 - i0))), B = v3.mul(sub(w[i * W + j1], w[i * W + j0]), 1 / (dl * (j1 - j0))), n = G.normalAt(a, l);
    pos.push(...v3.add(w[k], v3.mul(n, lift))); nor.push(...n); ta.push(...A); tl.push(...B); uv.push((l - l0) / (l1 - l0), (a - a0) / (a1 - a0));
    // (off the limb's edge the skin search finds nothing and folds back inside; and the picture fades at its borders)
    ok.push(G.foundAt(a, l) ? smooth(0, 0.8, Math.min(a - a0, a1 - a, l - l0, l1 - l)) : 0);
  }
  for (let i = 0; i < na; i++) for (let j = 0; j < nl; j++) { const k = i * W + j; idx.push(k, k + W, k + 1, k + 1, k + W, k + W + 1); }
  const geo = new THREE.BufferGeometry();
  for (const [name, arr, n] of [['position', pos, 3], ['normal', nor, 3], ['ta', ta, 3], ['tl', tl, 3], ['uv', uv, 2], ['ok', ok, 1]]) geo.setAttribute(name, new THREE.Float32BufferAttribute(arr, n));
  geo.setIndex(idx);
  // (uv.y runs with `a` from the canvas's top row: unflipped, or every vein is drawn mirrored along the limb)
  const canvas = (srgb) => { const cv = document.createElement('canvas'); cv.width = Math.round((l1 - l0) * PX); cv.height = Math.round((a1 - a0) * PX); const tex = new THREE.CanvasTexture(cv); tex.flipY = false; if (srgb) tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8; return { cv, g: cv.getContext('2d'), tex }; };
  const pic = canvas(true), rel = canvas(false);
  const m = new THREE.Mesh(geo, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    uniforms: { map: { value: pic.tex }, rel: { value: rel.tex }, sun: { value: new THREE.Vector3(...light).normalize() }, bump: { value: 0.03 }, fade: { value: 1 }, px: { value: new THREE.Vector2(1 / pic.cv.width, 1 / pic.cv.height) } },
    vertexShader: '#include <common>\n#include <logdepthbuf_pars_vertex>\nattribute vec3 ta, tl; attribute float ok; varying vec3 vA, vL, vN, vE; varying vec2 vUv; varying float vOk; void main(){ vUv = uv; vOk = ok; vA = ta; vL = tl; vN = normal; vec4 w = modelMatrix * vec4(position, 1.0); vE = cameraPosition - w.xyz; gl_Position = projectionMatrix * viewMatrix * w;\n#include <logdepthbuf_vertex>\n}',
    fragmentShader: `#include <logdepthbuf_pars_fragment>
      uniform float fade; uniform sampler2D map, rel; uniform vec3 sun; uniform float bump; uniform vec2 px; varying vec3 vA, vL, vN, vE; varying vec2 vUv; varying float vOk;
      float grain(vec2 p){ return sin(p.x * 41.0 + 3.0 * sin(p.y * 17.0)) * sin(p.y * 47.0 + 2.0 * sin(p.x * 23.0)); }
      vec4 over(vec4 a, vec4 b){ float o = b.a + a.a * (1.0 - b.a); return vec4((b.rgb * b.a + a.rgb * a.a * (1.0 - b.a)) / max(o, 1e-4), o); }
      void main(){
        vec4 c = texture2D(map, vUv), r = texture2D(rel, vUv); vec2 d = px * 2.0;
        float hl = texture2D(rel, vUv + vec2(d.x, 0.0)).r - texture2D(rel, vUv - vec2(d.x, 0.0)).r, ha = texture2D(rel, vUv + vec2(0.0, d.y)).r - texture2D(rel, vUv - vec2(0.0, d.y)).r;
        vec3 n = normalize(vN), g = (ha * vA + hl * vL) * bump * ${(PX / 4).toFixed(1)}, m = normalize(n - g);
        float s = dot(m, sun) - dot(n, sun); vec4 o = over(c, s > 0.0 ? vec4(1.0, 0.93, 0.86, min(0.5, s * 1.1)) : vec4(0.20, 0.09, 0.08, min(0.55, -s * 1.25)));
        float wet = r.g; if (wet > 0.004) {
          vec2 q = vUv / px / ${PX.toFixed(1)}; vec3 k = normalize(m + 0.055 * vec3(grain(q * 2.1), grain(q * 2.3 + 4.0), grain(q * 1.9 + 9.0))), e = normalize(vE), h = normalize(e + sun);
          float f = 0.03 + 0.5 * pow(1.0 - max(0.0, dot(k, e)), 4.0), l = pow(max(0.0, dot(k, h)), 70.0) * 0.85 + pow(max(0.0, dot(k, h)), 14.0) * 0.16 + f;
          o = over(o, vec4(1.0, 1.0, 1.0, clamp(l, 0.0, 0.9) * wet)); }
        #include <logdepthbuf_fragment>
        gl_FragColor = vec4(o.rgb, o.a * vOk * fade);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }` }));
  m.renderOrder = 5; parent.add(m);
  return { mesh: m, pic, rel, cv: pic.cv, g: pic.g, tex: pic.tex, a0, a1, l0, l1, na, nl, toPx: (a, l) => [(l - l0) * PX, (a - a0) * PX] };
}

/* The veins as the skin shows them: made once for each state that changes them and laid down as they are.
   show(f, i): how much of a vein's i-th point is seen, 0..1. fill: the tourniquet's, 0..1. Two pictures: the
   colour (a wide blue-grey haze, a greener core, no edge anywhere), and the relief. */
const spare = {}; const layer = (k, w, h) => { const c = spare[k] ||= document.createElement('canvas'); c.width = w; c.height = h; return c; };
export function veinArt(G, P3, { fill = 0, show = () => 1, seed = 1 } = {}) {
  const { cv, toPx } = P3, w = cv.width, h = cv.height, V = layer('v', w, h), M = layer('m', w, h), B = layer('b', w, h), v = V.getContext('2d', { willReadFrequently: true }), mk = M.getContext('2d'), out = { pic: document.createElement('canvas'), rel: document.createElement('canvas') };
  for (const k of ['pic', 'rel']) { out[k].width = w; out[k].height = h; }
  mk.fillStyle = '#000'; mk.fillRect(0, 0, w, h); mk.globalCompositeOperation = 'lighten'; v.lineCap = mk.lineCap = v.lineJoin = 'round';
  const veins = G.feats.filter((f) => f.kind === 'vein'), H = layer('h', w, h), hg = H.getContext('2d'); hg.lineCap = 'round';
  const seg = (g, p, q, lw, style) => { g.lineWidth = lw; g.strokeStyle = style; g.beginPath(); g.moveTo(...toPx(...p)); g.lineTo(...toPx(...q)); g.stroke(); };
  const line = (pts, wd, vis, a, high) => { for (let i = 0; i < pts.length - 1; i++) { const lw = Math.max(1.6, wd(i) / 10 * PX); seg(v, pts[i], pts[i + 1], lw, 'rgb(52,104,126)'); seg(hg, pts[i], pts[i + 1], lw * 0.92, `rgba(255,255,255,${high})`); const k = vis(i) * a; if (k > 0.01) seg(mk, pts[i], pts[i + 1], lw + 18, `rgb(${Math.round(k * 255)},0,0)`); } };
  let sd = seed * 7919 + G.siteKey.length * 131; const rnd = () => { sd = (sd * 16807 + 11) % 2147483647; return sd / 2147483647; };
  for (const [q, f] of veins.entries()) {
    const n = f.pts.length, free = [0, n - 1].map((i) => !veins.some((o) => o !== f && o.pts.some((p) => Math.hypot(p[0] - f.pts[i][0], p[1] - f.pts[i][1]) < 0.25)));
    // the little ones that run into it: seen, never felt, too thin for a needle
    for (let i = 6 + Math.floor(rnd() * 8); i < n - 8; i += 11 + Math.floor(rnd() * 14)) {
      const t = Math.atan2(f.pts[i + 1][1] - f.pts[i - 1][1], f.pts[i + 1][0] - f.pts[i - 1][0]) + Math.PI + (rnd() < 0.5 ? -1 : 1) * (0.45 + 0.6 * rnd()), pts = [f.pts[i]]; let a = t; const len = 8 + Math.floor(rnd() * 16);
      for (let k = 0; k < len; k++) { a += (rnd() - 0.5) * 0.5; const p = pts[pts.length - 1]; pts.push([p[0] + 0.2 * Math.cos(a), p[1] + 0.2 * Math.sin(a)]); if (veins.some((o) => o !== f && o.pts.some((z) => Math.hypot(z[0] - p[0], z[1] - p[1]) < 0.35))) break; }
      const s = show(f, i); line(pts, (k) => (1.2 - 0.8 * k / pts.length) * (1 + 0.3 * fill), (k) => s * (1 - k / pts.length), 0.42, 0.22);
    }
    const end = (i) => (free[0] ? smooth(0, 7, i) : 1) * (free[1] ? smooth(0, 7, n - 1 - i) : 1);
    line(f.pts, (i) => 2 * f.radius * (0.5 + 0.2 * fill) * (1 + 0.1 * Math.sin(i * 0.43 + q) + 0.07 * Math.sin(i * 1.07 + 2 * q)) * (0.6 + 0.4 * end(i)), (i) => show(f, i) * end(i), 1, 0.95);
    // a valve: a small swelling
    for (const p of f.valves) { const [x, y] = toPx(...p), r = f.radius / 10 * PX * (0.68 + 0.2 * fill); hg.fillStyle = 'rgba(255,255,255,.95)'; v.fillStyle = 'rgb(52,104,126)'; for (const g of [hg, v]) { g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); } }
  }
  const bk = B.getContext('2d', { willReadFrequently: true }); bk.filter = 'blur(8px)'; bk.drawImage(M, 0, 0); const md = bk.getImageData(0, 0, w, h).data;
  const masked = (C, k) => { const g = C.getContext('2d'), d = g.getImageData(0, 0, w, h), a = d.data; for (let o = 3; o < a.length; o += 4) a[o] *= md[o - 3] / 255 * k; g.putImageData(d, 0, 0); };
  masked(V, 1); masked(H, 1);
  const pg = out.pic.getContext('2d'), k = 0.2 + 0.14 * fill;
  pg.filter = 'blur(11px)'; pg.globalAlpha = 0.8 * k; pg.drawImage(V, 0, 0); pg.filter = 'blur(5px)'; pg.globalAlpha = 0.72 * k; pg.drawImage(V, 0, 0);
  const rg = out.rel.getContext('2d'); rg.fillStyle = '#000'; rg.fillRect(0, 0, w, h); rg.globalCompositeOperation = 'lighter'; rg.filter = 'blur(5px)'; rg.globalAlpha = 0.45 + 0.55 * fill; rg.drawImage(H, 0, 0);
  // (the relief lives in red, the wet in green)
  rg.filter = 'none'; rg.globalAlpha = 1; rg.globalCompositeOperation = 'multiply'; rg.fillStyle = '#f00'; rg.fillRect(0, 0, w, h);
  return out;
}

/* What is on the skin, painted: s: { veins, mark: {a, l}, markA, ring (cm, the circle to clean), wet: a mask
   canvas or null, wetA (0..1), bruise, swell (0..1), swellAt: {a, l}, guide: [[a, l], ...], guideA }. */
export function paintSkin(P3, s) {
  const { g, cv, toPx } = P3, r = P3.rel.g, w = cv.width, h = cv.height, blob = (x, y, R, stops) => { const q = g.createRadialGradient(x, y, 0, x, y, R); for (const [t, c] of stops) q.addColorStop(t, c); g.fillStyle = q; g.beginPath(); g.arc(x, y, R, 0, 7); g.fill(); };
  g.clearRect(0, 0, w, h); r.save(); r.globalCompositeOperation = 'source-over'; r.fillStyle = '#000'; r.fillRect(0, 0, w, h);
  if (s.veins) { g.drawImage(s.veins.pic, 0, 0); r.drawImage(s.veins.rel, 0, 0); }
  if (s.guide && s.guideA > 0) { g.save(); g.globalAlpha = s.guideA; g.strokeStyle = 'rgba(255,236,39,0.9)'; g.lineWidth = 4; g.setLineDash([10, 7]); g.beginPath(); s.guide.forEach((q, i) => { const [x, y] = toPx(q[0], q[1]); if (i) g.lineTo(x, y); else g.moveTo(x, y); }); g.stroke(); g.restore(); }
  if (s.wet && s.wetA > 0) {
    // scrubbed skin is a little pinker, a little darker wet, and it shines
    g.save(); g.filter = 'blur(6px)'; g.globalAlpha = 0.1 + 0.14 * s.wetA; g.drawImage(s.wet, 0, 0); g.restore();
    const G2 = layer('w', w, h), c = G2.getContext('2d'); c.clearRect(0, 0, w, h); c.filter = 'blur(5px)'; c.drawImage(s.wet, 0, 0); c.filter = 'none'; c.globalCompositeOperation = 'source-in'; c.fillStyle = `rgb(0,${Math.round(255 * s.wetA)},0)`; c.fillRect(0, 0, w, h); c.globalCompositeOperation = 'source-over';
    r.globalCompositeOperation = 'lighter'; r.drawImage(G2, 0, 0); r.globalCompositeOperation = 'source-over';
  }
  if (s.mark) {
    const [x, y] = toPx(s.mark.a, s.mark.l);
    if (s.ring) { g.strokeStyle = 'rgba(255,255,255,0.75)'; g.setLineDash([7, 6]); g.lineWidth = 2; g.beginPath(); g.arc(x, y, s.ring * PX, 0, 7); g.stroke(); g.setLineDash([]); }
    if (s.bruise > 0) { const b = s.bruise, R = (0.5 + 2.2 * b) * PX; blob(x, y, R * 1.25, [[0, `rgba(96,28,70,${0.5 * b})`], [0.7, `rgba(120,50,80,${0.3 * b})`], [1, 'rgba(150,110,60,0)']]); blob(x + 0.12 * R, y - 0.1 * R, R * 0.8, [[0, `rgba(58,14,48,${0.78 * b})`], [0.6, `rgba(76,22,60,${0.45 * b})`], [1, 'rgba(76,22,60,0)']]); }
    // the pen's mark: a small cross-free dot of ink, soft in the skin's lines
    g.globalAlpha = s.markA ?? 1; g.fillStyle = 'rgba(92,44,170,.35)'; g.beginPath(); g.arc(x, y, 6, 0, 7); g.fill(); g.fillStyle = '#5a2bb0'; g.beginPath(); g.arc(x, y, 4, 0, 7); g.fill(); g.globalAlpha = 1;
    if (s.swell > 0 && s.swellAt) {
      const [tx, ty] = toPx(s.swellAt.a, s.swellAt.l), R = (0.7 + 1.9 * s.swell) * PX, k = Math.min(1, s.swell * 1.4);
      blob(tx, ty, R, [[0, `rgba(255,248,242,${0.62 * k})`], [0.6, `rgba(250,236,226,${0.42 * k})`], [1, 'rgba(250,240,232,0)']]);
      const q = r.createRadialGradient(tx, ty, 0, tx, ty, R * 1.1); for (let i = 0; i <= 8; i++) q.addColorStop(i / 8, `rgba(255,0,0,${0.9 * k * Math.cos(i / 8 * Math.PI / 2) ** 1.5})`); r.globalCompositeOperation = 'lighter'; r.fillStyle = q; r.beginPath(); r.arc(tx, ty, R * 1.1, 0, 7); r.fill(); r.globalCompositeOperation = 'source-over';
    }
  }
  r.restore(); P3.tex.needsUpdate = true; P3.rel.tex.needsUpdate = true;
}

/* ---------------------------------------------------------------- the tourniquet */
/* A flat strap through rows of { p, x (across it), n (out) }, w wide, t thick; w may be a function of 0..1. */
function ribbon(rows, w, t, mat, close = false) {
  const n = rows.length - 1, sec = []; for (let k = 0; k < 20; k++) { const u = k / 20 * 2 * Math.PI, p = (q, e) => Math.sign(q) * Math.abs(q) ** e; sec.push([p(Math.cos(u), 0.16) / 2, p(Math.sin(u), 0.7) * t / 2]); }
  const m = mesh(sheet(20, n, (u, v) => { const r = rows[Math.round(v * n)], [x, y] = sec[Math.round(u * 20) % 20], W = typeof w === 'function' ? w(v) : w; return [0, 1, 2].map((q) => r.p[q] + r.x[q] * x * W + r.n[q] * y); }, { closeU: true, closeV: close }), mat);
  m.castShadow = m.receiveShadow = true; return m;
}
// rows along a smooth path of points, its width along `x`
function along(points, x, seg = 60) {
  const c = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)), false, 'centripetal'), T = new THREE.Vector3(), P = new THREE.Vector3(), X = new THREE.Vector3(), N = new THREE.Vector3();
  return Array.from({ length: seg + 1 }, (_, i) => { c.getPointAt(i / seg, P); c.getTangentAt(i / seg, T); X.set(...(typeof x === 'function' ? x(i / seg) : x)); X.addScaledVector(T, -X.dot(T)).normalize(); N.crossVectors(X, T).normalize(); return { p: P.toArray(), x: X.toArray(), n: N.toArray() }; });
}
/* A 2.5 cm latex strap round the limb at `a` cm: stretched, so it narrows and sinks in; its ends crossed on top
   and one tucked under as a loop, both tails lying up the arm, away from the site. userData: anchor (the
   loop, for a finger to pull), a, dent (what it does to the skin). */
export function buildTourniquet(G, limb, a, mat) {
  const g = new THREE.Group(), w = 2.3, t = 0.07, sink = 0.2, R = ringAt(G, a), N = 128, Ax = G.turn(G.Ax), knot = 0.32, { skin } = limb;
  // the ring, row by row across its own width, on the skin it has pressed in
  const pts = [], K = 11; for (let i = 0; i < N; i++) { const phi = i / N * 2 * Math.PI, near = Math.exp(-((Math.atan2(Math.sin(phi - knot), Math.cos(phi - knot)) / 0.3) ** 2)); pts.push(Array.from({ length: K }, (_, k) => { const s = (k / (K - 1) - 0.5) * w * (1 - 0.3 * near); const q = R.at(phi, s); return { ...q, near, s }; })); }
  const lift = (q, side) => { const e = q.s / (w / 2), d = sink * groove(q.s); return q.d.map((v, k) => q.p[k] + v * (-d + t * 0.6 + side * t / 2 * Math.sqrt(Math.max(0, 1 - e ** 8)) + 0.05 * q.near * Math.cos(e * 9))); };
  g.add(shadow(mesh(sheet(2 * K - 1, N, (u, v) => { const i = Math.round(v * N) % N, k = Math.round(u * (2 * K - 1)) % (2 * K), top = k < K; return lift(pts[i][top ? k : 2 * K - 1 - k], top ? 1 : -1); }, { closeU: true, closeV: true }), mat)));
  // the crossing: where the ends come out of the ring, on the lateral side of the top
  const at = (l, s, h) => { const q = R.at(knot + l, s); return skin.settle(q.p, h); }, top = R.at(knot, 0), across = v3.norm(v3.cross(Ax, top.d));
  const tail = (dl, len, h0) => ribbon(along([at(dl * 0.2, -0.5, 0.16), at(dl * 0.35, 0.7, 0.3 + h0), at(dl * 0.8, 1.8, 0.34 + h0), at(dl * 1.2, len * 0.55, 0.2 + h0), at(dl * 1.5, len, 0.12)], across), (v) => w * (0.72 + 0.3 * smooth(0, 0.4, v)), t, mat);
  g.add(tail(0.24, 7.5, 0), tail(-0.3, 5.8, 0.1));
  // the tucked loop, standing off the skin toward the site
  const out = top.d, lp = (s, h, l = 0) => { const q = at(l, s, h); return q; };
  g.add(ribbon(along([lp(0.9, 0.14), lp(-0.4, 0.3), lp(-1.8, 0.55), lp(-3.1, 0.9), lp(-3.75, 1.35), lp(-3.3, 1.75), lp(-1.9, 1.35), lp(-0.5, 0.62), lp(0.8, 0.42), lp(1.4, 0.3)], across, 90), (v) => w * (0.74 + 0.2 * Math.sin(Math.PI * v)), t, mat));
  g.add(shadow(ribbon(along([at(0.62, -0.1, 0.02), at(0.3, -0.05, 0.3), at(0, 0, 0.62), at(-0.3, 0.05, 0.3), at(-0.62, 0.1, 0.02)], Ax, 40), (v) => w * (1 - 0.32 * Math.sin(Math.PI * v)), t, mat)));
  void out; const c = G.toWorld(R.c);
  g.userData = { anchor: at(0, -2.6, 1.1), a, dent: { at: c, R: 14, depth: (x, y, z) => { const s = (x - c[0]) * Ax[0] + (y - c[1]) * Ax[1] + (z - c[2]) * Ax[2]; return Math.abs(s) > 4 ? 0 : sink * groove(s); } } };
  return g;
}
const shadow = (m) => { m.castShadow = m.receiveShadow = true; return m; };
// across the strap: level under it, the skin risen on either side
function groove(s) { const e = Math.abs(s) / 1.15; return smooth(1.35, 0.8, e) - 0.35 * Math.exp(-(((e - 1.75) / 0.42) ** 2)); }

/* ---------------------------------------------------------------- the dressing */
/* The Teggaderm I.V.: a cloth border, a clear window over the site, a notch at the hub's end that the tubing
   leaves by. It lies on the skin and is held up by what is under it, falling off to the skin round it. Its
   edges stand off until they are pressed down. */
export const DRESSING = { X: 3.5, Y: 3 };
function dressingTexture() {
  if (dressingTexture.t) return dressingTexture.t;
  const C = 96, cv = document.createElement('canvas'); cv.width = 7 * C; cv.height = 6 * C; const g = cv.getContext('2d'), X = 3.5 * C, Y = 3 * C, r = 0.6 * C, nx = -1.7 * C, ny = 0.36 * C; g.translate(X, Y);
  const rr = (x0, y0, x1, y1, k) => { g.moveTo(x0 + k, y0); g.arcTo(x1, y0, x1, y1, k); g.arcTo(x1, y1, x0, y1, k); g.arcTo(x0, y1, x0, y0, k); g.arcTo(x0, y0, x1, y0, k); g.closePath(); };
  const window_ = () => rr(-1.3 * C, -2 * C, 2.6 * C, 2 * C, 0.45 * C), outline = () => { g.moveTo(-X, -ny); g.lineTo(nx - 0.2 * C, -ny); g.arcTo(nx, -ny, nx, 0, 0.2 * C); g.arcTo(nx, ny, nx - 0.2 * C, ny, 0.2 * C); g.lineTo(-X, ny); g.arcTo(-X, Y, 0, Y, r); g.arcTo(X, Y, X, 0, r); g.arcTo(X, -Y, 0, -Y, r); g.arcTo(-X, -Y, -X, -ny, r); g.closePath(); };
  g.beginPath(); outline(); window_(); g.fillStyle = 'rgba(247,243,232,.96)'; g.fill('evenodd');
  // the cloth: fine woven, a pinhole at each crossing
  g.save(); g.clip('evenodd'); for (let i = -X; i < X; i += 6) for (let j = -Y; j < Y; j += 6) { g.fillStyle = ((i + j) / 6) & 1 ? 'rgba(255,255,255,.5)' : 'rgba(196,186,160,.34)'; g.fillRect(i, j, 4, 3); } g.restore();
  g.beginPath(); window_(); g.fillStyle = 'rgba(236,244,250,.13)'; g.fill(); g.strokeStyle = 'rgba(160,176,188,.55)'; g.lineWidth = 3; g.stroke();
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.userData.shared = true; return (dressingTexture.t = t);
}
const DN = [70, 60];
export function buildDressing(M) {
  const geo = sheet(DN[0], DN[1], (u, v) => [u, v, 0]), uv = geo.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i));
  const mat = M.clear(0xffffff, 1, 0, { map: dressingTexture(), roughness: 0.42, clearcoat: 0.5, clearcoatRoughness: 0.3, normalMap: crumple('film'), normalScale: new THREE.Vector2(0.22, 0.22), envMapIntensity: 0.55 });
  const m = new THREE.Mesh(geo, mat); m.renderOrder = 6; m.frustumCulled = false; m.visible = false; m.receiveShadow = true; m.userData.key = ''; return m;
}
/* On a hand the film does not follow the skin down a finger's side or into a web: it bridges, falling away from
   what holds it up no steeper than it bends. */
function bridge(P, G, { at, tan, nx, ny, X, Y }) {
  const W = nx + 1, n = G.turn(G.N), t = new Float32Array(W * (ny + 1)), o = [], fi = 1.1 * 2 * X / nx, fj = 1.1 * 2 * Y / ny;
  for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) { const x = X * (2 * i / nx - 1), y = Y * (2 * j / ny - 1), a = at.a + x * tan[0] - y * tan[1], l = at.l + x * tan[1] + y * tan[0], p = G.toWorld(v3.add(G.centre(a), v3.mul(G.L, l))), w = G.over(a, l); o.push(p); t[j * W + i] = w ? v3.dot(v3.sub(w, p), n) : -99; }
  for (let pass = 0; pass < 3; pass++) {
    for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) { const k = j * W + i; if (i) t[k] = Math.max(t[k], t[k - 1] - fi); if (j) t[k] = Math.max(t[k], t[k - W] - fj); }
    for (let j = ny; j >= 0; j--) for (let i = nx; i >= 0; i--) { const k = j * W + i; if (i < nx) t[k] = Math.max(t[k], t[k + 1] - fi); if (j < ny) t[k] = Math.max(t[k], t[k + W] - fj); }
  }
  // (drawn taut: no dips narrower than it can follow)
  for (let it = 0; it < 30; it++) for (let j = 1; j < ny; j++) for (let i = 1; i < nx; i++) { const k = j * W + i; t[k] = Math.max(t[k], (t[k - 1] + t[k + 1]) / 2 - 0.004, (t[k - W] + t[k + W]) / 2 - 0.004); }
  for (let k = 0; k < o.length; k++) P.base[k] = v3.add(o[k], v3.mul(n, t[k]));
  for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) { const g = (q, r) => P.base[Math.min(ny, Math.max(0, r)) * W + Math.min(nx, Math.max(0, q))], c = v3.norm(v3.cross(v3.sub(g(i + 1, j), g(i - 1, j)), v3.sub(g(i, j + 1), g(i, j - 1)))); P.norm[j * W + i] = v3.dot(c, n) < 0 ? v3.mul(c, -1) : c; }
}
/* at: { a, l } its middle; tan: the way the vein runs in (a, l); under: world points it lies over, [x, y, z,
   radius] each; edges: how far each is pressed down, 0..1 (front, side, back, side); held: how high it is still
   held over the skin (cm). */
export function layDressing(m, G, skin, { at, tan, under = [], edges = [1, 1, 1, 1], held = 0 }) {
  const [nx, ny] = DN, W = nx + 1, need = new Float32Array(W * (ny + 1)).fill(0.035), P = m.userData, key = [at.a, at.l, under.length, under.key].join(), X = DRESSING.X, Y = DRESSING.Y;
  const place = `${key}|${edges.map((e) => e.toFixed(2))}|${held.toFixed(2)}`; if (place === P.key) return; P.key = place;
  if (P.at !== key) {
    P.at = key; P.base = []; P.norm = []; P.away = [0, 0, 0]; const g = [0, 0, 0];
    for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) { const x = X * (2 * i / nx - 1), y = Y * (2 * j / ny - 1), w = G.worldAt(at.a + x * tan[0] - y * tan[1], at.l + x * tan[1] + y * tan[0]); skin.dist(w, g); P.base.push(w); P.norm.push(g.slice()); }
    if (!G.wrap) bridge(P, G, { at, tan, nx, ny, X, Y });
    for (const n of P.norm) for (let k = 0; k < 3; k++) P.away[k] += n[k]; P.away = v3.norm(P.away);
    const near = [0, 0, 0];
    for (const q of under) {
      const h = skin.dist(q, near) + (q[3] || 0) + 0.02, { a, l } = G.paramOf(G.fromWorld(q)), da = a - at.a, dl = l - at.l, x = da * tan[0] + dl * tan[1], y = -da * tan[1] + dl * tan[0], r = Math.max(0.12, q[3] || 0);
      for (let i = Math.max(0, Math.ceil((x - r + X) / (2 * X) * nx)); i <= Math.min(nx, (x + r + X) / (2 * X) * nx); i++) for (let j = Math.max(0, Math.ceil((y - r + Y) / (2 * Y) * ny)); j <= Math.min(ny, (y + r + Y) / (2 * Y) * ny); j++) { const k = j * W + i; if (h > need[k]) need[k] = h; }
    }
    // held up where it must be, it comes down to the skin as tape does: in a short slope, not a tent
    const h = need.slice(); for (let it = 0; it < 90; it++) for (let j = 1; j < ny; j++) for (let i = 1; i < nx; i++) { const k = j * W + i; h[k] = Math.max(need[k], (h[k - 1] + h[k + 1] + h[k - W] + h[k + W]) / 4 * 0.965); }
    P.h = h;
  }
  const p = m.geometry.attributes.position, up = (e, d) => (1 - e) * 0.42 * smooth(1.1, 0, d) ** 1.6;
  for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) {
    const k = j * W + i, x = X * (2 * i / nx - 1), y = Y * (2 * j / ny - 1), h = P.h[k] + up(edges[0], X - x) + up(edges[1], Y - y) + up(edges[2], x + X) + up(edges[3], y + Y), n = P.norm[k], b = P.base[k];
    // (held, it is brought down all together, not each part of it along its own way out)
    p.setXYZ(k, b[0] + n[0] * h + P.away[0] * held, b[1] + n[1] * h + P.away[1] * held, b[2] + n[2] * h + P.away[2] * held);
  }
  p.needsUpdate = true; m.geometry.computeVertexNormals();
}

/* ---------------------------------------------------------------- blood on the skin */
/* A pool where it drips: a low dome with a wandering edge, running a little way downhill. r: its size, cm. */
export function buildPool(M) { const m = new THREE.Mesh(sheet(48, 12, () => [0, 0, 0], { closeU: true }), M.blood); m.visible = false; m.frustumCulled = false; m.receiveShadow = true; return m; }
export function layPool(m, skin, at, r, floor = -Infinity) {
  const g = [0, 1, 0], c = skin.settle(at, 0), far = skin.dist(at) > 1.9; if (far) { c[0] = at[0]; c[1] = floor; c[2] = at[2]; g.splice(0, 3, 0, 1, 0); } else skin.dist(c, g);
  const down = v3.sub([0, -1, 0], v3.mul(g, -g[1])), steep = Math.hypot(...down), dn = steep > 0.05 ? v3.mul(down, 1 / steep) : v3.norm(v3.cross(g, [1, 0, 0])), sd = v3.cross(g, dn), p = m.geometry.attributes.position; let q = 0;
  for (let j = 0; j <= 12; j++) for (let i = 0; i < p.count / 13; i++) {
    const t = i / 48 * 2 * Math.PI, e = j / 12, k = Math.max(0, Math.cos(t)), R = r * (1 + 0.1 * Math.sin(3 * t + 1) + 0.07 * Math.sin(5 * t)) * (1 + 1.7 * Math.min(1, steep * 1.6) * k ** 6), x = R * e * Math.cos(t), y = R * e * Math.sin(t) * (1 - 0.3 * k), h = 0.012 + 0.075 * Math.sqrt(Math.max(0, 1 - e * e)) * Math.min(1, r), w = [0, 1, 2].map((d) => c[d] + dn[d] * x + sd[d] * y);
    const s = far ? [w[0], floor + h, w[2]] : skin.settle(w, h); p.setXYZ(q++, ...s);
  }
  p.needsUpdate = true; m.geometry.computeVertexNormals();
}
