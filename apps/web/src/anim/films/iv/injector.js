/* THE POWER INJECTOR, for the film's last steps: a dual-syringe CT injector on its stand, after the
   one the app models (app.js: a barrel of contrast medium, a barrel of saline, a programmed rate):
   the head tilted down so any air rises to the plungers, the contrast syringe in its warmer, the
   two lines joining and running to the patient's port, a screen with the rate, the volume and the
   pressure. The app has no 3D injector: this one is the film's own. Units cm. */
import * as THREE from 'three';
import { fineCanvas } from '../../kit/stage.js';
import { rbox, sheet } from '../../kit/form.js';
import { mesh, cyl, slab, lathe } from '../../../solids.js';
import { v3 } from './arm.js';

export function buildInjector(api, S) {
  const g = new THREE.Group(); S.room.add(g);
  const { top } = S.R3.boardBox, floorY = top - 86;                        // (the room's own floor)
  // the stand beside the board, short of the stretcher, its head reaching toward the arm
  const { bed, s } = S.R3.limits, at = [S.R3.boardBox.x - 74, floorY, bed - 34 * s];
  const stand = new THREE.Group(); stand.position.set(...at); stand.rotation.y = Math.PI / 2; g.add(stand);
  const { M } = S.R3, white = M.std(0xf1f3f4, 0.38, 0), steel = M.std(0xc3c8cd, 0.3, 0.75), grey = M.std(0xa4abb2, 0.5, 0.1), dark = M.std(0x2a2f36, 0.6, 0), blue = M.std(0x3d6fb0, 0.42, 0);
  const put = (to, geo, mat, x = 0, y = 0, z = 0) => { const m = mesh(geo, mat, x, y, z); m.castShadow = true; m.receiveShadow = true; to.add(m); return m; };
  // five legs out of a hub, a twin-wheeled caster under each
  for (let i = 0; i < 5; i++) {
    const leg = new THREE.Group(); leg.rotation.y = -i / 5 * Math.PI * 2; stand.add(leg);
    put(leg, slab([[2, 7, 0.4], [2, 11.4, 1.5], [25.5, 8.6, 1.2], [26.5, 6.4, 1]], 4.6, 0.9), grey);
    put(leg, cyl(0.7, 0.7, 2.4), steel, 24, 5.6, 0);
    for (const z of [-1.25, 1.25]) put(leg, lathe([[0, -0.75], [2.1, -0.75], [2.5, -0.4], [2.5, 0.4], [2.1, 0.75], [0, 0.75]], 'y', 28).rotateX(Math.PI / 2), dark, 24.6, 2.5, z);
  }
  put(stand, lathe([[0, 6.4], [4.6, 6.4], [5, 7], [5, 11.6], [4.4, 12.6], [2.9, 13.2], [2.9, 17], [2.5, 17.6], [0, 17.6]]), grey);
  put(stand, cyl(2.1, 2.1, 84, 'y', 32), steel, 0, 58, 0);
  put(stand, lathe([[0, -4], [3, -4], [3.4, -3.4], [3.4, 3.4], [3, 4], [0, 4]]), dark, 0, 98, 0);
  // the arm out to the head, and the head on a yoke
  put(stand, rbox(5, 5, 33, 2), white, 0, 104, 14);
  const yoke = new THREE.Group(); yoke.position.set(0, 104, 30); stand.add(yoke);
  const head = new THREE.Group(); yoke.add(head);
  head.rotation.y = 0.35;
  const tilt = new THREE.Group(); head.add(tilt);
  tilt.rotation.x = 0.55;                          // syringes down: the air goes to the plungers' end
  put(tilt, rbox(23, 11.5, 27, 3.4, 6), white, 0, 1.2, -4); put(tilt, rbox(22.2, 6, 26.4, 2.8, 5), blue, 0, -4.4, -4);
  put(tilt, rbox(20, 9.6, 2.4, 1.1, 4), grey, 0, 0.4, 8.9);
  // a hand wheel for each plunger, at the back
  const wheel = (r) => sheet(72, 8, (u, v) => {
    const a = u * 2 * Math.PI, k = Math.sqrt(Math.min(1, v * 4, (1 - v) * 4)), q = (v === 0 || v === 1 ? 0 : r - 0.5 + 0.5 * k) * (1 + 0.035 * Math.cos(12 * a));
    return [q * Math.cos(a), q * Math.sin(a), (v - 0.5) * 2.4];
  }, { closeU: true });
  // the two syringes: A (contrast, in its warmer) and B (saline), out of the head's face
  const syr = [];
  const clear = (c, o) => new THREE.MeshPhysicalMaterial({ color: c, roughness: 0.08, envMap: M.env || null, envMapIntensity: 0.6, transparent: true, opacity: o, depthWrite: false, side: THREE.DoubleSide });
  const turned = (pts, seg = 48) => lathe(pts, 'y', seg).rotateX(Math.PI / 2);
  [['A', -5.4, 0xfff2b8], ['B', 5.4, 0xdff2ff]].forEach(([id, x, fluid]) => {
    put(tilt, wheel(2.6), dark, x, 1.2, -19.4); put(tilt, cyl(1, 1, 2, 'z', 24), steel, x, 1.2, -17.8);
    const s = new THREE.Group(); s.position.set(x, 0, 9); tilt.add(s);
    put(s, turned([[2.2, 0.6], [4.1, 0.6], [4.3, 0.9], [4.3, 2], [4, 2.3], [3.1, 2.3]]), dark);
    // (barrel, shoulder and neck one turned shape, and the collar the line screws into)
    const barrel = mesh(turned([[3, 0], [3, 16.6], [2.9, 17.2], [2.4, 17.9], [1.2, 18.9], [0.62, 19.3], [0.55, 20.6]]), clear(0xf4f8fb, 0.3)); barrel.renderOrder = 3; s.add(barrel);
    put(s, turned([[0.75, 19.5], [1, 19.6], [1, 20.7], [0.75, 20.8]], 24), grey);
    const liquid = mesh(cyl(2.86, 2.86, 1, 'z', 40), clear(fluid, id === 'A' ? 0.55 : 0.35)); liquid.renderOrder = 1; s.add(liquid);
    const ram = new THREE.Group(); s.add(ram);
    put(ram, turned([[0, 1.5], [1.4, 1.1], [2.88, 0.5], [2.94, 0.2], [2.94, -0.1], [2.7, -0.2], [2.7, -0.5], [2.94, -0.6], [2.94, -0.9], [0, -0.9]].reverse()), dark); const rod = put(ram, cyl(1.1, 1.1, 1, 'z', 24), steel);
    // (the heat jacket round the contrast syringe)
    if (id === 'A') put(s, sheet(48, 6, (u, v) => { const a = (u * 1.3 - 0.9) * Math.PI, r = 3.35 + 0.22 * Math.sin(Math.PI * v); return [r * Math.cos(a), r * Math.sin(a), 2.6 + 9 * v]; }), M.std(0x5f6a76, 0.6, 0, { side: THREE.DoubleSide }));
    syr.push({ id, s, liquid, ram, rod, tip: (() => { const o = new THREE.Object3D(); o.position.set(0, 0, 20.8); s.add(o); return o; })() });
  });
  // the screen on the head's back: rate, volume, pressure (numbers only)
  const { cv, g: c } = fineCanvas(256, 128, 4);
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  const screen = mesh(new THREE.PlaneGeometry(16, 8), new THREE.MeshStandardMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.9 }), 0, 7.12, -5);
  screen.rotation.x = -Math.PI / 2; tilt.add(screen); put(tilt, rbox(17.4, 0.8, 9.4, 0.3), dark, 0, 6.68, -5);
  let screenKey = '';
  const paintScreen = (rows) => {
    const k = JSON.stringify(rows); if (k === screenKey) return; screenKey = k;
    c.fillStyle = '#071018'; c.fillRect(0, 0, 256, 128);
    c.font = 'bold 30px monospace'; c.textAlign = 'right';
    rows.forEach(([v, unit, col], i) => { c.fillStyle = col; c.fillText(v, 170, 38 + i * 40); c.font = '20px monospace'; c.fillStyle = '#7f8ea3'; c.textAlign = 'left'; c.fillText(unit, 180, 38 + i * 40); c.font = 'bold 30px monospace'; c.textAlign = 'right'; });
    tex.needsUpdate = true;
  };
  // the lines: each syringe's, joined at a Y, then on to the patient's port
  const lineMat = clear(0xf4f8fb, 0.5);
  const fillMat = new THREE.MeshBasicMaterial({ color: 0xfff2b8, transparent: true, opacity: 0.85 });
  const line = { mesh: null, fill: null, curve: null, legs: [] };
  // from the syringes to the port at `portW`, which points `axis` (away from the vein)
  function routeLine(portW, axis) {
    g.updateMatrixWorld(true);
    const ta = syr[0].tip.getWorldPosition(new THREE.Vector3()), tb = syr[1].tip.getWorldPosition(new THREE.Vector3());
    const y = ta.clone().add(tb).multiplyScalar(0.5).add(new THREE.Vector3(0, -6, 0));
    const p = new THREE.Vector3(...portW);
    // it leaves the port along the line there (toward the hand), turns off the arm, and hangs across
    const out = new THREE.Vector3(...axis), side = new THREE.Vector3(y.x - p.x, 0, y.z - p.z).normalize();
    const off = p.clone().addScaledVector(out, 11).addScaledVector(side, 7); off.y = p.y - 1.5;
    const mid = y.clone().lerp(off, 0.5); mid.y = Math.min(y.y, off.y) - 5;
    const pts = [y, y.clone().lerp(mid, 0.45).add(new THREE.Vector3(0, -3, 0)), mid, off, p.clone().addScaledVector(out, 4.5).add(new THREE.Vector3(0, 0.5, 0)), p];
    line.curve = new THREE.CatmullRomCurve3(pts);
    for (const k of ['mesh', 'fill']) if (line[k]) { g.remove(line[k]); line[k].geometry.dispose(); }
    line.mesh = new THREE.Mesh(new THREE.TubeGeometry(line.curve, 120, 0.22, 8, false), lineMat);
    line.fill = new THREE.Mesh(new THREE.TubeGeometry(line.curve, 120, 0.15, 6, false), fillMat);
    g.add(line.mesh, line.fill);
    // the two short legs to the Y
    for (const l of line.legs) { g.remove(l); l.geometry.dispose(); } line.legs = [];
    for (const s of syr) {
      const t = s.tip.getWorldPosition(new THREE.Vector3());
      const leg = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([t, t.clone().lerp(y, 0.5).add(new THREE.Vector3(0, -1, 0)), y]), 12, 0.2, 8, false), lineMat);
      line.legs.push(leg); g.add(leg);
    }
  }
  // the state: a, b the fraction of each syringe left; fill 0..1 how far the contrast has come
  // down the line; rows on the screen
  function set({ a = 1, b = 1, fill = 0, rows = null } = {}) {
    for (const [s, f] of [[syr[0], a], [syr[1], b]]) {
      const L = 16 * Math.max(0.02, f);
      s.liquid.scale.set(1, 1, L); s.liquid.position.z = 17 - L / 2;
      const z = 16.3 - L; s.ram.position.z = z; s.rod.scale.z = Math.max(0.1, z - 0.4); s.rod.position.z = -0.9 - s.rod.scale.z / 2 + 0.4;
    }
    if (line.fill) line.fill.geometry.setDrawRange(0, Math.floor(fill * 120) * 6 * 6);
    if (rows) paintScreen(rows);
  }
  set();
  return { group: g, head: tilt, syr, set, routeLine, line };
}
