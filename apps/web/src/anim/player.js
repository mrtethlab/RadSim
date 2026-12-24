/* THE ANIMATION PLAYER. Each mode has a film of its whole process, start to finish: a 3D scene
   of the real equipment for what is the size of a hand or bigger, the 8-bit layer (pixel.js) for
   what is smaller, the camera moving between the two scales. It plays on a loop, chapter by
   chapter, step by step; the learner can pause, step, jump to a chapter, mute.

   By default a step HOLDS when it ends: its time runs on (frame(t) is called with t past dur), the
   camera stays on its last key, its last caption stays up, until the viewer presses next. With
   AUTOPLAY on (the toggle under play), the film runs on from step to step and loops; with LOOP on
   (under that; one or the other), the step begins again each time it ends. So a frame
   must stay sensible for t well past dur (streams that keep flowing, not ones that run dry).

   A film is a module under ./films exporting build(api) -> { title, chapters }:
     chapters: [{ title, steps: [step] }]
     step: {
       title,                      the step's name (the step rail's tooltip)
       dur,                        seconds
       cam,                        [[t, [x,y,z] position, [x,y,z] target, fov?], ...] (eased between
                                   keys) or (t) => ({ pos, look, fov })
       enter(),                    on becoming the current step (also on a jump): set what shows
       frame(t, dt),               every frame: move things, draw the 8-bit layer (api.px)
       caption: [{ from, to, text, at? }]   the one caption on screen; at() -> [x, y] in 8-bit
                                   pixels draws a leader from it to that point
       cues: [[t, fn]],            sounds and one-off events, fired when play crosses t
       scale,                      the scale bar's label ('10 cm', '1 µm'), or null
       fadeIn, fadeOut,            seconds of black at the step's start / end
       bg,                         the 3D view's background colour (default the room's)
     }
   Every frame is a function of the step's time alone, so a jump lands exactly where a play
   would have. Films seed their randomness (pixel.js rng) for the same reason. */
import * as THREE from 'three';
import { PixelLayer, PAL, rng, sprite, loadFace } from './pixel.js';
import { planCaption, runCaptions, clearCaptions, filled } from './captions.js';
import { sfx } from './sfx.js';
import { drawOrder } from '../drawOrder.js';

// a film is a file: ./films/<mode>.js, loaded only when it is opened
const FILMS = Object.fromEntries(Object.entries(import.meta.glob('./films/*.js'))
  .map(([path, load]) => [path.match(/([^/]+)\.js$/)[1], load]));
/* The surgical films (./films/surg-*.js) are not a mode's film: they open by id from the
   fluoroscopy card's Surgical Animations menu (openSurgicalMenu), in this order. */
export const SURGICAL = [
  { id: 'surg-lp', title: 'Lumbar Puncture' },
  { id: 'surg-hip', title: 'Hip Joint Injection' },
  { id: 'surg-epidural', title: 'Epidural' },
  { id: 'surg-rfa', title: 'Radiofrequency Ablation' },
];
export const hasFilm = (mode) => !!FILMS[mode] && !mode.startsWith('surg-');
// a film by its id (its file's name), whatever opens it
export const openFilm = (id) => openAnimation(id);

/* The chooser under the Surgical Animations button: the films by name; one click opens it.
   Closes on a choice, a click elsewhere, Escape, or a scroll. */
let menu = null;
export function openSurgicalMenu(anchor) {
  if (menu) { closeSurgicalMenu(); return; }
  const m = el('div', 'surg-menu', document.body);
  m.setAttribute('role', 'menu');
  for (const f of SURGICAL) {
    const b = el('button', '', m, f.title);
    b.setAttribute('role', 'menuitem');
    b.disabled = !FILMS[f.id];
    b.addEventListener('click', (e) => { e.stopPropagation(); closeSurgicalMenu(); openFilm(f.id); });
  }
  const r = anchor.getBoundingClientRect();
  m.style.left = Math.max(8, Math.min(innerWidth - 248, r.left)) + 'px';
  m.style.top = (r.bottom + 6) + 'px';
  const off = (e) => { if (!m.contains(e.target) && e.target !== anchor) closeSurgicalMenu(); };
  const esc = (e) => { if (e.key === 'Escape') closeSurgicalMenu(); };
  setTimeout(() => document.addEventListener('click', off), 0);
  document.addEventListener('keydown', esc);
  // it is placed under its button: the page scrolling away from it closes it
  addEventListener('scroll', closeSurgicalMenu, { capture: true, once: true });
  menu = { m, off, esc };
  m.querySelector('button:not(:disabled)')?.focus();
}
export function closeSurgicalMenu() {
  if (!menu) return;
  document.removeEventListener('click', menu.off);
  document.removeEventListener('keydown', menu.esc);
  removeEventListener('scroll', closeSurgicalMenu, { capture: true });
  menu.m.remove();
  menu = null;
}

export const ease = {
  linear: (x) => x,
  inOut: (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2),
  out: (x) => 1 - Math.pow(1 - x, 3),
  in: (x) => x * x * x,
};
export const clamp01 = (x) => Math.max(0, Math.min(1, x));
// where t sits in [a, b], 0..1, eased
export const span = (t, a, b, e = ease.inOut) => e(clamp01((t - a) / (b - a)));
export const lerp = (a, b, k) => a + (b - a) * k;
export const lerp3 = (a, b, k) => [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)];

let P = null;            // the open player

function el(tag, cls, parent, html) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html != null) e.innerHTML = html;
  if (parent) parent.appendChild(e);
  return e;
}

function buildDom() {
  const root = el('div', 'anim', document.body);
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-label', 'Process animation');
  const stage = el('div', 'anim-stage', root);
  const c3 = el('canvas', 'anim-3d', stage);
  const cp = el('canvas', 'anim-px', stage);
  const fade = el('div', 'anim-fade', stage);
  const load = el('div', 'anim-load', root, '<i class="veil-ring"></i><b>Loading the animation</b>');
  root.classList.add('loading');
  const scale = el('div', 'anim-scale', stage, '<i></i><span></span>');
  const top = el('div', 'anim-top', root);
  const title = el('div', 'anim-title', top);
  const chaps = el('div', 'anim-chaps', top);
  const close = el('button', 'anim-x', top, '&#10005;');
  close.title = 'Close (Esc)';
  const bar = el('div', 'anim-bar', root);
  const ctl = el('div', 'anim-ctl', bar);
  const prev = el('button', '', ctl, '&#9198;'); prev.title = 'Previous step (←)';
  // play, and under it the autoplay toggle: off, a step holds its shot when it ends until next
  // is pressed; on, the film runs on from step to step and loops
  const stack = el('div', 'anim-playstack', ctl);
  const play = el('button', 'anim-play', stack, '&#10074;&#10074;'); play.title = 'Play / pause (Space)';
  const auto = el('button', 'anim-auto', stack, 'AUTO'); auto.title = 'Autoplay: run on to the next step by itself (A)';
  const loop = el('button', 'anim-auto anim-loop', stack, 'LOOP'); loop.title = 'Loop: repeat this step (L)';
  const next = el('button', '', ctl, '&#9197;'); next.title = 'Next step (→)';
  const steps = el('div', 'anim-steps', bar);
  const right = el('div', 'anim-ctl', bar);
  const speed = el('button', 'anim-speed', right, '1&times;'); speed.title = 'Speed';
  const mute = el('button', '', right, '&#128264;'); mute.title = 'Sound on / off';
  const stepName = el('div', 'anim-stepname', root);
  return { root, stage, c3, cp, fade, load, scale, title, chaps, close, prev, play, auto, loop, next, steps, speed, mute, stepName };
}

export async function openAnimation(mode) {
  if (P) closeAnimation();
  if (!FILMS[mode]) return;
  sfx.unlock();
  const dom = buildDom();
  // a logarithmic depth buffer: the films' shots run from a focal spot millimetres away to a room
  // metres deep, and a linear buffer over 0.05-6000 cm made nearby surfaces flicker (z-fighting)
  const renderer = new THREE.WebGLRenderer({ canvas: dom.c3, antialias: true, logarithmicDepthBuffer: true });
  renderer.setTransparentSort(drawOrder);
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0a0c0f);
  const cam = new THREE.PerspectiveCamera(40, 1, 0.05, 6000);
  const px = new PixelLayer(dom.cp, 200);
  // the mosaic: the 3D view drawn at a fraction of its resolution and scaled up with no
  // smoothing, the hand-over between the scales
  const mosaicRT = new THREE.WebGLRenderTarget(16, 16, { magFilter: THREE.NearestFilter, minFilter: THREE.NearestFilter });
  mosaicRT.texture.colorSpace = THREE.SRGBColorSpace;
  /* Where the 3D objects are on the stage, for the captions to keep off: the scene drawn very small with no
     background, the cells it fills. None where it fills most of the frame (a room's walls). */
  const small = new THREE.WebGLRenderTarget(80, 45), seen = new Uint8Array(80 * 45 * 4);
  const silhouette = (W, H) => {
    const bg = scene.background, sh = renderer.shadowMap.autoUpdate, a = renderer.getClearAlpha(); scene.background = null; renderer.shadowMap.autoUpdate = false; renderer.setClearAlpha(0);
    renderer.setRenderTarget(small); renderer.clear(); renderer.render(scene, cam); renderer.readRenderTargetPixels(small, 0, 0, 80, 45, seen);
    renderer.setRenderTarget(null); renderer.setClearAlpha(a); scene.background = bg; renderer.shadowMap.autoUpdate = sh;
    const on = new Uint8Array(80 * 45); let n = 0;
    for (let y = 0; y < 45; y++) for (let x = 0; x < 80; x++) if (seen[((44 - y) * 80 + x) * 4 + 3] > 24) { on[y * 80 + x] = 1; n++; }
    return n > 80 * 45 * 0.8 ? null : filled(on, 80, 45, W / 80, H / 45);
  };
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2),
    new THREE.MeshBasicMaterial({ map: mosaicRT.texture, depthTest: false, depthWrite: false }));
  const quadScene = new THREE.Scene(); quadScene.add(quad);
  const quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  let autoplay = false;
  try { autoplay = localStorage.getItem('radsim.anim.autoplay') === '1'; } catch (_) { /* a per-viewer convenience */ }
  P = { mode, dom, renderer, scene, cam, px, film: null, tl: 0, pending: null, autoplay, loop: false, playing: true, speed: 1, idx: -1,
        markCache: new Map(), marks: [], keep: [], caps: new Map(), silhouette, small,
        mosaic: 0, raf: 0, last: 0, total: 0, flat: [], mosaicRT, quad, quadScene, quadCam, disposers: [] };

  const api = makeApi(P);
  wire(P);
  resize();
  addEventListener('resize', resize);
  // and whenever the stage itself changes size (its first layout can land after this measure)
  if (window.ResizeObserver) { const ro = new ResizeObserver(() => resize()); ro.observe(dom.stage); P.disposers.push(() => ro.disconnect()); }
  document.addEventListener('keydown', onKey);
  document.addEventListener('visibilitychange', onVis);
  P.last = performance.now();
  loopFrame();                                   // the loading card animates while the film builds
  try {
    const mod = await FILMS[mode]();
    const [film] = await Promise.all([mod.build(api), loadFace()]);
    if (!P || P.api !== api) return;             // closed while loading
    P.film = film;
    P.flat = [];
    film.chapters.forEach((c, ci) => c.steps.forEach((s, si) => {
      P.flat.push({ ...s, ci, si, t0: P.total });
      P.total += s.dur;
    }));
    dom.title.textContent = film.title;
    paintChapters();
    dom.load.hidden = true; dom.root.classList.remove('loading');
  } catch (e) {
    console.error('animation failed', e);
    dom.load.innerHTML = '<b>Could not load this animation.</b>';
  }
}
export function closeAnimation() {
  if (!P) return;
  cancelAnimationFrame(P.raf);
  sfx.stopAll();
  removeEventListener('resize', resize);
  document.removeEventListener('keydown', onKey);
  document.removeEventListener('visibilitychange', onVis);
  for (const d of P.disposers) try { d(); } catch (_) { /* best effort */ }
  P.scene.traverse((o) => {
    o.geometry?.dispose?.();
    const ms = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
    for (const m of ms) { for (const k in m) if (m[k]?.isTexture) m[k].dispose(); m.dispose(); }
  });
  P.mosaicRT.dispose(); P.small.dispose();
  P.renderer.dispose();
  P.renderer.forceContextLoss?.();
  P.dom.root.remove();
  P = null;
}

function makeApi(p) {
  const api = {
    THREE, scene: p.scene, camera: p.cam, renderer: p.renderer, px: p.px, PAL, sfx, rng, sprite, ease, span, lerp, lerp3, clamp01,
    // a world point -> the 8-bit layer's pixels (and whether it is in front of the camera)
    toPx(v) {
      const q = (v.isVector3 ? v.clone() : new THREE.Vector3(v[0], v[1], v[2])).project(p.cam);
      return [(q.x + 1) / 2 * p.px.W, (1 - q.y) / 2 * p.px.H, q.z < 1];
    },
    /* An object's screen box in 8-bit pixels. Its world box is measured once a step (from its
       vertices) and kept: a spinning anode's rotating bounds would set the brackets spinning too.
       live: measure every frame (an object that moves). */
    boxPx(obj, pad = 2, live = false) {
      let b = live ? null : p.markCache.get(obj);
      if (!b) { b = new THREE.Box3().setFromObject(obj, true); if (!live) p.markCache.set(obj, b); }
      if (b.isEmpty()) return null;
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (let i = 0; i < 8; i++) {
        const [x, y] = api.toPx([i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z]);
        x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
      }
      return [x0 - pad, y0 - pad, x1 - x0 + 2 * pad, y1 - y0 + 2 * pad];
    },
    // corner brackets round an object or a pixel box, blinking softly; the caption sits by it
    mark(target, color = 'yellow', t = 0, { live = false } = {}) {
      const b = Array.isArray(target) ? target : api.boxPx(target, 2, live);
      if (!b) return;
      const a = 0.65 + 0.35 * Math.sin(t * 6);
      p.px.brackets(b[0], b[1], b[2], b[3], color, a);
      p.marks.push(b);
    },
    // a box (8-bit pixels) the caption must not cover: a plot, a panel, an event's path
    keepOut(b) { p.keep.push(b); },
    mosaic(k) { p.mosaic = clamp01(k); },
    onDispose(fn) { p.disposers.push(fn); },
    loadGlb: async (url) => {
      const { loadModelUrl } = await import('../model/loader.js');
      return loadModelUrl(import.meta.env.BASE_URL + url);
    },
  };
  p.api = api;
  return api;
}

function wire(p) {
  const d = p.dom;
  d.close.addEventListener('click', closeAnimation);
  d.play.addEventListener('click', () => setPlaying(!p.playing));
  d.prev.addEventListener('click', () => jumpStep(-1));
  d.next.addEventListener('click', () => jumpStep(1));
  d.auto.addEventListener('click', () => setAutoplay(!p.autoplay));
  d.loop.addEventListener('click', () => setLoop(!p.loop));
  paintAuto();
  d.mute.addEventListener('click', () => { sfx.setMuted(!sfx.muted); paintMute(); if (sfx.muted) sfx.stopAll(); });
  d.speed.addEventListener('click', () => {
    const s = [0.5, 1, 1.5, 2], i = (s.indexOf(p.speed) + 1) % s.length;
    p.speed = s[i]; d.speed.innerHTML = (s[i] === 0.5 ? '½' : s[i]) + '&times;';
  });
  paintMute();
}
function paintMute() { if (P) P.dom.mute.innerHTML = sfx.muted ? '&#128263;' : '&#128264;'; }
function setPlaying(on) {
  P.playing = on;
  P.dom.play.innerHTML = on ? '&#10074;&#10074;' : '&#9654;';
  if (!on) sfx.stopAll();
}
function setAutoplay(on) {
  P.autoplay = on; if (on) P.loop = false;
  try { localStorage.setItem('radsim.anim.autoplay', on ? '1' : '0'); } catch (_) { /* fine without it */ }
  paintAuto();
}
// the step over and over: instead of running on (so autoplay goes off), and playing if it was paused
function setLoop(on) {
  P.loop = on;
  if (on) { if (P.autoplay) setAutoplay(false); if (!P.playing) setPlaying(true); }
  paintAuto();
}
function paintAuto() { if (!P) return; for (const [b, on] of [[P.dom.auto, P.autoplay], [P.dom.loop, P.loop]]) { b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); } }
function jumpStep(d) {
  if (!P?.flat.length) return;
  const cur = P.idx < 0 ? 0 : P.idx;
  // back within the first second of a step goes to the one before; later, to this one's start
  const i = d < 0 && P.tl > 1 ? cur : (cur + d + P.flat.length) % P.flat.length;
  P.pending = i;
  sfx.stopAll();
}
function jumpTo(i) { if (!P?.flat[i]) return; P.pending = i; sfx.stopAll(); }
// (development only: a step at a time into it, for checking a film's frames)
if (import.meta.env.DEV) {
  window.__animSeek = (i, t = 0) => { if (!P?.flat[i]) return; P.pending = i; P.seekT = t; return P.flat[i].dur ?? P.flat[i].st?.dur; };
  window.__animAt = (t) => { if (P) P.tl = t; };
  window.__animDraw = () => { if (P) { cancelAnimationFrame(P.raf); loopFrame(); return { keep: P.keep, shown: P.px.shown, said: P.px.said, W: P.px.W, H: P.px.H, P }; } };          // a frame now, whatever the tab's own rate
}

function paintChapters() {
  const d = P.dom;
  d.chaps.innerHTML = '';
  P.film.chapters.forEach((c, ci) => {
    const b = el('button', 'anim-chap', d.chaps, c.title);
    b.addEventListener('click', () => jumpTo(P.flat.findIndex((s) => s.ci === ci)));
  });
  d.steps.innerHTML = '';
  P.flat.forEach((s, i) => {
    const b = el('button', 'anim-seg', d.steps);
    b.style.flexGrow = String(s.dur);
    b.title = s.title || '';
    b.dataset.ci = s.ci;
    el('i', '', b);
    b.addEventListener('click', () => jumpTo(i));
  });
}

function resize() {
  if (!P) return;
  const r = P.dom.stage.getBoundingClientRect();
  P.renderer.setSize(r.width, r.height, false);
  P.cam.aspect = r.width / Math.max(1, r.height);
  P.cam.updateProjectionMatrix();
  P.px.resize(r.width, r.height, need(P.flat[P.idx]));
}
// the least width of 8-bit layer a step's picture needs (its minW): a phone held upright is 128 wide, and grows for it
const need = (st) => (import.meta.env.DEV && window.__animNeed) || st?.minW || 0;
function onKey(e) {
  if (!P) return;
  if (e.key === 'Escape') { closeAnimation(); e.preventDefault(); }
  else if (e.key === ' ') { setPlaying(!P.playing); e.preventDefault(); }
  else if (e.key === 'ArrowRight') { jumpStep(1); e.preventDefault(); }
  else if (e.key === 'ArrowLeft') { jumpStep(-1); e.preventDefault(); }
  else if (e.key === 'a' || e.key === 'A') setAutoplay(!P.autoplay);
  else if (e.key === 'l' || e.key === 'L') setLoop(!P.loop);
}
function onVis() { if (P && document.hidden) sfx.stopAll(); }

function camAt(step, t) {
  const c = step.cam;
  if (!c) return null;
  if (typeof c === 'function') return c(t);
  if (t <= c[0][0]) return { pos: c[0][1], look: c[0][2], fov: c[0][3] };
  for (let i = 0; i < c.length - 1; i++) {
    const a = c[i], b = c[i + 1];
    if (t <= b[0]) {
      const k = ease.inOut((t - a[0]) / Math.max(1e-6, b[0] - a[0]));
      return { pos: lerp3(a[1], b[1], k), look: lerp3(a[2], b[2], k),
               fov: a[3] != null && b[3] != null ? lerp(a[3], b[3], k) : (b[3] ?? a[3]) };
    }
  }
  const z = c[c.length - 1];
  return { pos: z[1], look: z[2], fov: z[3] };
}

/* Every object as it is now, and a way back to it: a step may count on what it did a moment ago (a needle
   shown once and left), so a look ahead must leave nothing behind. */
function stateOf(scene) {
  const all = [], mats = new Map();
  scene.traverse((o) => {
    all.push([o, o.visible, o.position.x, o.position.y, o.position.z, o.quaternion.x, o.quaternion.y, o.quaternion.z, o.quaternion.w, o.scale.x, o.scale.y, o.scale.z]);
    for (const m of Array.isArray(o.material) ? o.material : o.material ? [o.material] : []) if (!mats.has(m)) mats.set(m, [m.opacity, m.transparent, m.visible, m.color?.getHex(), m.emissive?.getHex(), m.emissiveIntensity]);
  });
  const bg = scene.background?.clone?.() || scene.background;
  return () => {
    for (const [o, v, a, b, c, d, e, f, g, h, i, j] of all) { o.visible = v; o.position.set(a, b, c); o.quaternion.set(d, e, f, g); o.scale.set(h, i, j); }
    for (const [m, [op, tr, v, c, e, k]] of mats) { m.opacity = op; m.transparent = tr; m.visible = v; if (c != null) m.color.setHex(c); if (e != null) { m.emissive.setHex(e); m.emissiveIntensity = k; } }
    scene.background = bg; scene.updateMatrixWorld(true);                // a frame may read where a thing last was
  };
}

// the step as it is at t: its camera, its objects and its 2D layer, not yet drawn to the screen
function stageAt(p, st, t, dt) {
  const c = camAt(st, t);
  if (c) {
    p.cam.position.set(...c.pos);
    p.cam.lookAt(...c.look);
    // minAspect: how wide (over its height) the shot must see; in a narrower frame the lens opens until it does
    const wide = typeof st.minAspect === 'function' ? st.minAspect(t) : st.minAspect || 0, half = Math.tan((c.fov || p.cam.fov) * Math.PI / 360);
    const fov = c.fov && wide > p.cam.aspect ? Math.atan(half * wide / p.cam.aspect) * 360 / Math.PI : c.fov;
    if (fov && fov !== p.cam.fov) { p.cam.fov = fov; p.cam.updateProjectionMatrix(); }
  }
  // now, not at render: the frame projects with api.toPx, which must see this frame's camera
  p.cam.updateMatrixWorld(true);
  p.px.clear();
  p.marks.length = 0; p.keep.length = 0;
  st.frame?.(t, dt);
}

function loopFrame() {
  if (!P) return;
  P.raf = requestAnimationFrame(loopFrame);
  const now = performance.now(), dt = Math.min(0.1, (now - P.last) / 1000);
  P.last = now;
  const p = P, d = p.dom;
  if (!p.flat.length) {                             // still loading: the 8-bit spinner
    p.px.clear();
    const k = Math.floor(now / 120) % 8;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      p.px.rect(p.px.W / 2 + Math.cos(a) * 10 - 1, p.px.H / 2 + Math.sin(a) * 10 - 1, 3, 3, i === k ? 'yellow' : 'dkgrey');
    }
    return;
  }
  /* The clock is the step's own. At a step's end: with autoplay, on to the next (the film loops
     after its last); looping, back to its own start; without either, the step holds: its time runs on in the last camera shot, its last
     caption stays, until next is pressed. */
  const prevTl = p.tl;
  if (p.playing && !document.hidden) p.tl += dt * p.speed * readingRate(p.flat[p.idx], p.tl);
  let enter = false, again = false;
  if (p.idx < 0) { p.idx = 0; p.tl = 0; enter = true; }
  if (p.pending != null) { p.idx = p.pending; p.pending = null; p.tl = p.seekT || 0.001; p.seekT = 0; enter = true; }
  else if (p.autoplay && p.tl >= p.flat[p.idx].dur) { p.tl -= p.flat[p.idx].dur; p.idx = (p.idx + 1) % p.flat.length; enter = true; }
  else if (p.loop && p.tl >= p.flat[p.idx].dur) { p.tl = 0.001; enter = again = true; }
  const i = p.idx, st = p.flat[i], t = p.tl;
  if (enter) {
    const wasPlaying = p.playing;
    if (need(st) !== p.px.minW) { const r = d.stage.getBoundingClientRect(); p.px.resize(r.width, r.height, need(st)); }
    if (!st.keepSound) sfx.stopAll();
    p.mosaic = 0;
    p.markCache.clear();
    clearCaptions(p);                                        // each step starts with no words on it
    p.cam.up.set(0, 1, 0);                                  // (a step may tilt it for a straight-down shot)
    p.scene.background = new THREE.Color(st.bg ?? 0x0a0c0f);
    st.enter?.();
    paintProgress();
    d.stepName.textContent = st.title || '';
    if (!again) { d.stepName.classList.remove('show'); void d.stepName.offsetWidth; d.stepName.classList.add('show'); }
    if (wasPlaying) for (const [ct, fn] of st.cues || []) if (ct <= t && ct >= 0 && t - ct < 0.05) fn();
  } else if (p.playing) {
    for (const [ct, fn] of st.cues || []) if (prevTl < ct && ct <= t) fn();
  }
  /* A caption coming in is put where it can stay: the step is run at a few moments of its time, unseen and
     unheard, for where its subject and the pictures will be. Then the frame itself. */
  let looked = false;
  if (st.caption && !(import.meta.env.DEV && window.__noPlan)) planCaption(p, st, t, (T, read) => {
    looked = true; const mosaic = p.mosaic, back = stateOf(p.scene);
    p.px.unseen = true;                                        // (canvases over the view are not touched: they would show that other moment)
    try { return sfx.quietly(() => { stageAt(p, st, T, 0); const r = read(); back(); p.mosaic = mosaic; return r; }); } finally { p.px.unseen = false; }
  });
  if (looked && !enter) sfx.quietly(() => stageAt(p, st, prevTl, 0));     // and what a step remembers from its last frame is that frame's again
  stageAt(p, st, t, p.playing ? dt * p.speed : 0);
  for (const f of p.px.after) f();
  // the frame may move the camera itself; draw after it has
  if (st.view === 'pixel') {
    p.renderer.setClearColor(0x000000, 1);
    p.renderer.clear();
  } else if (p.mosaic > 0.001) {
    const r = d.stage.getBoundingClientRect();
    const div = 1 + p.mosaic * p.mosaic * 60;
    const w = Math.max(2, Math.round(r.width / div)), h = Math.max(2, Math.round(r.height / div));
    if (p.mosaicRT.width !== w || p.mosaicRT.height !== h) p.mosaicRT.setSize(w, h);
    p.renderer.setRenderTarget(p.mosaicRT);
    p.renderer.render(p.scene, p.cam);
    p.renderer.setRenderTarget(null);
    p.renderer.render(p.quadScene, p.quadCam);
  } else {
    p.renderer.render(p.scene, p.cam);
  }
  // fades
  let f = 0;
  if (st.fadeIn && t < st.fadeIn) f = 1 - t / st.fadeIn;
  // (a held step does not fade out: it is waiting on the viewer)
  if (st.fadeOut && p.autoplay && t > st.dur - st.fadeOut) f = Math.max(f, (t - (st.dur - st.fadeOut)) / st.fadeOut);
  d.fade.style.opacity = String(clamp01(f));
  // the captions, by what they are about
  const cs = camAt(st, t);
  runCaptions(p, st, t, cs ? Math.max(10, Math.hypot(...cs.pos.map((v, k) => v - cs.look[k]))) : 100);
  // the scale bar
  if (st.scale) { d.scale.hidden = false; d.scale.querySelector('span').textContent = typeof st.scale === 'function' ? st.scale(t) : st.scale; }
  else d.scale.hidden = true;
  // progress within the step
  const seg = d.steps.children[i];
  if (seg) seg.firstChild.style.width = (100 * clamp01(t / st.dur)) + '%';
}
/* The reading delay. A caption is up from `from` to `to` in step time; reading it takes about
   1.2 s plus its words at 3 a second (a relaxed 180 a minute). Where its window is shorter, the
   step's clock runs slower over that window, the animation with it, so the words and what they
   describe stay together and there is time to read them. */
const readTime = (html) => 1.2 + String(html).replace(/<[^>]+>/g, ' ').split(/\s+/).filter(Boolean).length / 3;
function readingRate(st, t) {
  if (!st?.caption || t >= st.dur) return 1;
  const cap = st.caption.find((k) => t >= k.from && t < k.to);
  if (!cap) return 1;
  if (cap._rate == null) cap._rate = Math.min(1, (cap.to - cap.from) / readTime(cap.text));
  return Math.max(0.25, cap._rate);
}
function paintProgress() {
  const p = P, d = p.dom;
  [...d.steps.children].forEach((b, j) => {
    b.classList.toggle('done', j < p.idx);
    b.classList.toggle('on', j === p.idx);
    b.firstChild.style.width = j < p.idx ? '100%' : '0%';
  });
  const ci = p.flat[p.idx].ci;
  [...d.chaps.children].forEach((b, j) => b.classList.toggle('on', j === ci));
}
