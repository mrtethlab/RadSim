/* WHAT THE IV ROOM'S THINGS ARE MADE OF: clear plastic that shows its edges, crumpled film, foil, paper,
   gauze, latex, steel, and the liquid in the flush. (The things themselves: ivKit.js.) Units: cm. */
import * as THREE from 'three';
import { canvasTex } from './solids.js';

export const add = (g, ...m) => { g.add(...m); return g; };
export const shade = (o, cast = true) => { o.traverse((m) => { if (!m.isMesh) return; const see = [].concat(m.material).some((x) => x.transparent); m.castShadow = cast && !see; m.receiveShadow = !see; }); return o; };
export const print = { font: (c, s, w = 'bold') => { c.font = `${w} ${s}px Arial, sans-serif`; } };

/* Clear plastic: nearly nothing looked through square on, white at its edges, and its highlights as bright as
   on something solid. */
function edged(m, edge) {
  m.onBeforeCompile = (s) => {
    s.uniforms.edge = { value: edge };
    s.fragmentShader = 'uniform float edge;\n' + s.fragmentShader.replace('#include <opaque_fragment>', `{
      float sl = 1.0 - abs(dot(normalize(normal), normalize(vViewPosition)));
      float hi = dot(reflectedLight.directSpecular + reflectedLight.indirectSpecular, vec3(0.4));
      diffuseColor.a = clamp(max(diffuseColor.a + edge * pow(sl, 2.4) * diffuseColor.a / max(0.02, opacity), hi * step(0.01, diffuseColor.a)), 0.0, 1.0); }
      #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => 'edged';      // (one shader for them all: each its own number)
  return m;
}

/* Crumple: straight creases of every length, laid over one another, as a normal map (drawn once). */
const maps = {};
export function crumple(kind = 'film') {
  if (maps[kind]) return maps[kind];
  const n = 320, h = new Float32Array(n * n); let sd = kind === 'film' ? 11 : 29; const rnd = () => { sd = (sd * 16807) % 2147483647; return sd / 2147483647; };
  const spec = kind === 'film' ? { folds: 74, w: [5, 34], a: 1 } : { folds: 120, w: [3, 14], a: 0.6 };
  for (let k = 0; k < spec.folds; k++) {
    const x = rnd() * n, y = rnd() * n, t = rnd() * Math.PI, c = Math.cos(t), s = Math.sin(t), w = spec.w[0] + rnd() ** 2 * (spec.w[1] - spec.w[0]), len = n * (0.12 + 0.5 * rnd()), a = (rnd() - 0.35) * w * 0.22 * spec.a;
    // (only the strip the crease can reach: its half width, and the 6 it wanders)
    const far = w + 6, down = Math.abs(s) * len + Math.abs(c) * far;
    for (let j = Math.max(0, Math.floor(y - down)); j < Math.min(n, y + down + 1); j++) {
      const dy = j - y; let a0 = x - Math.abs(c) * len - Math.abs(s) * far, a1 = x + Math.abs(c) * len + Math.abs(s) * far;
      if (Math.abs(s) > 1e-6) { const m = x + dy * c / s, h2 = far / Math.abs(s); a0 = Math.max(a0, m - h2); a1 = Math.min(a1, m + h2); }
      for (let i = Math.max(0, Math.floor(a0)); i < Math.min(n, a1 + 1); i++) {
      const dx = i - x, u = dx * c + dy * s; if (Math.abs(u) > len) continue;
      const v = Math.abs(-dx * s + dy * c + 6 * Math.sin(u * 0.03 + k)); if (v < w) h[j * n + i] += a * (1 - v / w) * Math.min(1, (len - Math.abs(u)) / 24);
    } }
  }
  const d = new Uint8Array(n * n * 4), at = (i, j) => h[Math.min(n - 1, Math.max(0, j)) * n + Math.min(n - 1, Math.max(0, i))];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = at(i - 1, j) - at(i + 1, j), y = at(i, j - 1) - at(i, j + 1), m = Math.hypot(x, y, 1.4), o = (j * n + i) * 4;
    d[o] = 127.5 + 127.5 * x / m; d[o + 1] = 127.5 + 127.5 * y / m; d[o + 2] = 127.5 + 127.5 * 1.4 / m; d[o + 3] = 255;
  }
  const t = new THREE.DataTexture(d, n, n, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.MirroredRepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true; t.userData.shared = true;
  return (maps[kind] = t);
}
// woven gauze: loose square threads, seen as colour and as height
export function weave(kind = 'gauze') {
  if (maps[kind]) return maps[kind];
  const t = canvasTex(256, 256, (c, w) => {
    c.fillStyle = kind === 'gauze' ? '#dfe1df' : '#e9ecee'; c.fillRect(0, 0, w, w);
    const p = kind === 'gauze' ? 16 : 6;
    for (let k = 0; k < 2; k++) for (let i = 0; i <= w / p; i++) for (let j = 0; j <= w / p; j++) {
      if ((i + j) % 2 !== k) continue;
      c.save(); c.translate(i * p, j * p); if (k) c.rotate(Math.PI / 2);
      const g = c.createLinearGradient(0, -p * 0.36, 0, p * 0.36); g.addColorStop(0, '#d3d6d5'); g.addColorStop(0.5, '#ffffff'); g.addColorStop(1, '#cfd2d1');
      c.fillStyle = g; c.fillRect(-p * 0.62, -p * 0.33, p * 1.24, p * 0.66); c.restore();
    }
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.userData.shared = true;
  return (maps[kind] = t);
}
const brushed = () => (maps.brushed ||= (() => {
  const t = canvasTex(512, 256, (c, w, h) => {
    c.fillStyle = '#c9ced3'; c.fillRect(0, 0, w, h);
    for (let i = 0; i < 2600; i++) { const v = 170 + Math.random() * 70; c.fillStyle = `rgba(${v},${v + 3},${v + 6},.16)`; c.fillRect(Math.random() * w - 80, Math.random() * h, 60 + Math.random() * 240, 1); }
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.userData.shared = true; return t;
})());

export function materials(env) {
  const e = { envMap: env || null, envMapIntensity: 0.5 };
  const std = (color, roughness = 0.5, metalness = 0, x = {}) => new THREE.MeshStandardMaterial({ color, roughness, metalness, ...e, ...x });
  const gloss = (color, x = {}) => new THREE.MeshPhysicalMaterial({ color, roughness: 0.36, clearcoat: 0.55, clearcoatRoughness: 0.25, ...e, ...x });
  const clear = (color = 0xeef5fa, opacity = 0.14, edge = 0.5, x = {}) => edged(new THREE.MeshPhysicalMaterial({ color, opacity, transparent: true, depthWrite: false, roughness: 0.13, clearcoat: 1, clearcoatRoughness: 0.06, side: THREE.DoubleSide, ...e, envMapIntensity: 0.9, ...x }), edge);
  const film = (map, x = {}) => clear(0xf4f8fb, 0.12, 0.42, { map, normalMap: crumple('film'), normalScale: new THREE.Vector2(0.9, 0.9), roughness: 0.16, ...x });
  return {
    env: env || null, std, gloss, clear, film,
    needle: std(0xdfe3e8, 0.18, 1, { envMapIntensity: 1.1, side: THREE.DoubleSide }), steel: std(0xc3c9ce, 0.34, 0.9, { map: brushed(), envMapIntensity: 0.85 }),
    navy: gloss(0x1c2566, { roughness: 0.42 }), grey: std(0xaab0b6, 0.52), greyL: std(0xd2d6da, 0.5), white: gloss(0xf3f4f3, { roughness: 0.42, clearcoat: 0.3 }), rod: std(0xe6ebef, 0.36, 0, { transparent: true, opacity: 0.93 }),
    rubber: std(0x3f4449, 0.72), black: std(0x1b1d20, 0.55), latex: std(0xe2794b, 0.62, 0, { side: THREE.DoubleSide }),
    gauze: std(0xfbfcfa, 0.96, 0, { map: weave('gauze'), bumpMap: weave('gauze'), bumpScale: 1.4 }), pad: std(0xffffff, 0.92, 0, { map: weave('pad'), bumpMap: weave('pad'), bumpScale: 0.7, side: THREE.DoubleSide }),
    blood: new THREE.MeshPhysicalMaterial({ color: 0x6d0a12, roughness: 0.14, clearcoat: 1, clearcoatRoughness: 0.05, ...e, envMapIntensity: 0.7 }),
  };
}

/* THE LIQUID IN THE FLUSH: looked through, not painted on. Two lengthwise sections of the barrel are simulated
   (core/ivBlood.js), one upright, where the blood sinks, and one level, where it does not; the shader walks
   each line of sight through the round of the barrel, reads how much blood is at each step from both, and
   takes the light out of it by Beer-Lambert: a little blood is pink, a lot is nearly black-red.
   Local frame: the tip's wall at x 0, the plunger at x -uL, the barrel's axis along x. */
export function liquid(w, h) {
  const data = new Uint8Array(w * h * 4), tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat); tex.magFilter = tex.minFilter = THREE.LinearFilter; tex.needsUpdate = true;
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { uC: { value: tex }, uL: { value: 1 }, uR: { value: 0.722 }, uDown: { value: new THREE.Vector2(-1, 0) }, uFade: { value: 1 } },
    vertexShader: `#include <common>
      #include <logdepthbuf_pars_vertex>
      uniform float uL; varying vec3 vP, vE, vN;
      void main(){ vec3 p = position; p.x *= uL; vP = p; vN = normal; vE = (inverse(modelMatrix) * vec4(cameraPosition, 1.0)).xyz; gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: `#include <logdepthbuf_pars_fragment>
      uniform sampler2D uC; uniform float uL, uR, uFade; uniform vec2 uDown; varying vec3 vP, vE, vN;
      float blood(vec3 q){ float s = clamp(-q.x / uL, 0.0, 1.0), a = dot(q.yz, uDown) / uR, b = dot(q.yz, vec2(-uDown.y, uDown.x)) / uR;
        float up = texture2D(uC, vec2(s, 0.5 + 0.5 * a)).r, level = texture2D(uC, vec2(s, 0.5 + 0.5 * b)).g; return sqrt(up * level); }
      void main(){
        #include <logdepthbuf_fragment>
        vec3 d = normalize(vP - vE); float A = dot(d.yz, d.yz), B = dot(vP.yz, d.yz), C = dot(vP.yz, vP.yz) - uR * uR;
        float t = A > 1e-6 ? (-B + sqrt(max(0.0, B * B - A * C))) / A : 1e3;
        if (d.x > 1e-5) t = min(t, -vP.x / d.x); else if (d.x < -1e-5) t = min(t, (-uL - vP.x) / d.x);
        t = clamp(t, 0.0, 6.0); float st = t / 18.0, sum = 0.0;
        for (int i = 0; i < 18; i++) sum += blood(vP + d * st * (float(i) + 0.5));
        float k = sum * st, a = 1.0 - exp(-7.5 * k); vec3 c = mix(vec3(0.72, 0.07, 0.075), vec3(0.16, 0.004, 0.008), 1.0 - exp(-1.5 * k));
        // (saline: clear, a breath of blue, a line of light where the round turns away)
        float rim = pow(1.0 - abs(dot(normalize(vN), d)), 3.0); vec3 water = vec3(0.80, 0.89, 0.95); float wa = 0.055 + 0.16 * rim;
        float al = a + wa * (1.0 - a);
        gl_FragColor = vec4((c * a + water * wa * (1.0 - a)) / max(al, 1e-4), al * uFade);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  m.userData.data = data; m.userData.tex = tex;
  return m;
}
