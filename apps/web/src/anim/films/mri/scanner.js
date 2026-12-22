/* MRI FILM, chapter 1: the scanner. The room and the magnet (the app's own model), the table taking
   the head to the isocentre; the magnet cut open: the superconducting coils in their helium and the
   field they make along the bore, the shims, the three gradient coils (each a slope of the field
   across one direction, drawn as the field's arrows lengthening across it) and their knocking, the
   RF body coil and the receive coil; the field that is never off, the 0.5 mT line, the projectile. */
import * as THREE from 'three';
import { MAG } from '../../../mriModel.js';
import { setOpacity } from '../../kit/stage.js';
import { HOME } from './sets.js';
import { arrow } from './draw.js';

export function scanner(api, S) {
  const { px, sfx, span, lerp, ease } = api, C = S.cut, V = new THREE.Vector3();
  const P3 = (x, y, z) => api.toPx(V.set(x, y, z));
  const ISO = S.isoZ(930);
  const base = (o = {}) => {
    setOpacity(S.magnet, 1); C.fade(C.group, 1); setOpacity(S.room.patient.group, 1); setOpacity(S.headCoil, 1);
    for (const k of Object.keys(C.parts)) C.parts[k].visible = true;
    for (const k of Object.keys(C.parts)) C.glow(C.parts[k], false);
    S.show({ room: true, magnet: true, cut: false, head: false, ...o });
    S.sync({ ...HOME, on: { ...HOME.on }, ...(o.state || {}) });
  };
  // B0 along the bore: dots streaming through it, out of the front and round (8-bit, in 3D)
  function fieldLines(t, a = 1, { n = 9, r = 22, speed = 40 } = {}) {
    for (let k = 0; k < n; k++) {
      const th = (k / n) * 2 * Math.PI;
      for (let j = 0; j < 7; j++) {
        const z = -120 + ((t * speed + j * 34 + k * 11) % 240);
        const [x, y, ok] = P3(r * Math.cos(th), r * Math.sin(th), z);
        if (ok) { px.rect(x - 1, y, 2, 1, 'cyan', a * 0.8); px.px(x + 1, y, 'white', a); }
      }
    }
  }
  /* The field in the plane being looked at square on, as a grid of arrows: all along the bore, as the
     field is, each as long as the field is strong there, blue where weaker and orange where stronger;
     beside it, the field's strength drawn against the axis. g: the slope's strength, -1..1. The
     lengths are exaggerated; the tesla are a 40 mT/m gradient's over the 50 cm shown. */
  const tint = (u) => { const w = [240, 244, 248], q = u > 0 ? [255, 150, 20] : [41, 150, 255], k = Math.min(1, Math.abs(u) * 1.15); return `rgb(${w.map((v, i) => Math.round(lerp(v, q[i], k))).join(',')})`; };
  function field(axis, g, a) {
    const R = 25, across = axis === 'z' ? 'y' : axis, rows = 11, cols = axis === 'z' ? 9 : 5, zr = axis === 'z' ? 44 : 40;
    const at = (u, v) => { const p = { x: 0, y: 0, z: 0 }; if (axis === 'z') { p.z = u * zr; p.y = v * R; } else { p[across] = u * R; p.z = v * zr; } return p; };
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) {
      const r = (i / (rows - 1)) * 2 - 1, c = (j / (cols - 1)) * 2 - 1, u = axis === 'z' ? c : r, p = axis === 'z' ? at(c, r) : at(r, c);
      const L = (axis === 'z' ? 6 : 11) * (1 + 0.62 * g * u), q0 = P3(p.x, p.y, p.z - L / 2), q1 = P3(p.x, p.y, p.z + L / 2);
      arrow(px, q0[0], q0[1], q1[0], q1[1], tint(g * u), a, 2.4);
      x0 = Math.min(x0, q0[0], q1[0]); x1 = Math.max(x1, q0[0], q1[0]); y0 = Math.min(y0, q0[1]); y1 = Math.max(y1, q0[1]);
    }
    const col = { x: 'red', y: 'blue', z: 'lime' }[axis], T = (u) => `${(3 + 0.01 * g * u).toFixed(3)} T`, lo = P3(...Object.values(at(-1, 0))), hi = P3(...Object.values(at(1, 0)));
    if (axis === 'z') {                                                       // the strength, under the grid, along the bore
      const yb = y1 + 18, X = (u) => lerp(lo[0], hi[0], (u + 1) / 2), Y = (u) => yb - 7 * g * u;
      px.line(X(-1), yb, X(1), yb, 'mid', a, 1.5);
      for (let k = 0; k < 24; k++) { const u = k / 12 - 1, v = u + 1 / 12; px.line(X(u), Y(u), X(v), Y(v), tint(g * (u + v) / 2), a, 0, 1.6); }
      const flip = hi[0] < lo[0], out = (u) => (flip ? -u : u);
      for (const u of [-1, 1]) px.text(T(u), X(u) + 6 * out(u), Y(u) - 2, tint(g * u), a, 1, out(u) < 0 ? 'right' : 'left');
      px.text('3.000 T', X(0), yb + 5, 'white', a, 1, 'center');
      arrow(px, X(-1), y0 - 7, X(1), y0 - 7, col, a, 4); px.text('Z', X(1) + 6 * out(1), y0 - 9.5, col, a, 1, 'center');
      y0 -= 11; y1 = yb + 11; x0 -= 26; x1 += 26;
    } else {                                                                  // beside it, up the axis
      const xb = x1 + 20, Y = (u) => lerp(lo[1], hi[1], (u + 1) / 2), X = (u) => xb + 10 * g * u;
      px.line(xb, Y(-1), xb, Y(1), 'mid', a, 1.5);
      for (let k = 0; k < 24; k++) { const u = k / 12 - 1, v = u + 1 / 12; px.line(X(u), Y(u), X(v), Y(v), tint(g * (u + v) / 2), a, 0, 1.6); }
      for (const u of [-1, 0, 1]) px.text(u ? T(u) : '3.000 T', xb + 15, Y(u) - 2.5, tint(g * u), a);
      arrow(px, x0 - 8, Y(-1), x0 - 8, Y(1), col, a, 4); px.text(axis.toUpperCase(), x0 - 8, Math.min(Y(-1), Y(1)) - 16, col, a, 1, 'center');
      x0 -= 12; x1 = xb + 44; y0 -= 9;
    }
    const b = [x0, y0, x1 - x0, y1 - y0 + 2];
    api.keepOut(b); return b;
  }
  /* The gradients' camera: round to straight above the bore (x is up the screen), then a quarter turn about
     it to its side (y up the screen, and for z the bore across it): always square to the plane shown,
     from far off through a long lens, so nothing is foreshortened. */
  const FAR = 415, from = [230, 90, 200], fromL = Math.hypot(...from);
  const gradCam = (t) => {
    const a = ease.inOut(span(t, 2.4, 4, ease.linear)), ph = (1 - ease.inOut(span(t, 8.6, 9.8, ease.linear))) * Math.PI / 2;
    const end = [Math.cos(ph), Math.sin(ph), 0], up = [-Math.sin(ph), Math.cos(ph), 0];
    if (a >= 1) { api.camera.up.set(...up); return { pos: end.map((v) => v * FAR), look: [0, 0, 0], fov: 14 }; }
    const d = from.map((v, i) => lerp(v / fromL, end[i], a)), l = Math.hypot(...d), fov = lerp(40, 14, a), r = lerp(fromL * Math.tan(Math.PI / 9), FAR * Math.tan(7 * Math.PI / 180), a) / Math.tan(fov * Math.PI / 360);
    api.camera.up.set(lerp(0, up[0], a), lerp(1, up[1], a), 0).normalize();
    return { pos: d.map((v) => v / l * r), look: [0, 0, 0], fov };
  };
  // the 0.5 mT line round the magnet, on the floor (a shielded 3 T magnet's: about 2.8 m along the bore, 1.7 m across)
  const fringe = new THREE.Line(new THREE.BufferGeometry().setFromPoints(Array.from({ length: 97 }, (_, i) => { const a = i / 96 * 2 * Math.PI; return new THREE.Vector3(170 * Math.cos(a), MAG.FLOOR + 0.6, 280 * Math.sin(a)); })),
    new THREE.LineDashedMaterial({ color: 0xffa300, dashSize: 8, gapSize: 6 }));
  fringe.computeLineDistances(); fringe.visible = false; api.scene.add(fringe); S.strays.push(fringe);
  // an oxygen cylinder (steel: it is pulled in)
  const tank = new THREE.Group();
  { const m = new THREE.MeshStandardMaterial({ color: 0x2f8f4e, roughness: 0.4, metalness: 0.5 }), b = new THREE.Mesh(new THREE.CylinderGeometry(6, 6, 62, 20), m);
    const cap = new THREE.Mesh(new THREE.SphereGeometry(6, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), m); cap.position.y = 31;
    const valve = new THREE.Mesh(new THREE.CylinderGeometry(2, 2, 8, 10), new THREE.MeshStandardMaterial({ color: 0xb9c1c8, metalness: 0.8, roughness: 0.3 })); valve.position.y = 39;
    tank.add(b, cap, valve); tank.visible = false; api.scene.add(tank); S.strays.push(tank); }
  const tankAt = (k) => {
    // from beside the door, 4 m out, tipping and flying into the bore's mouth
    const p0 = new THREE.Vector3(250, MAG.FLOOR + 31, 330), p1 = new THREE.Vector3(10, 0, MAG.HALF + 6), e = k * k * k;
    tank.position.lerpVectors(p0, p1, e); tank.position.y += Math.sin(Math.PI * e) * 20;
    tank.rotation.set(-1.4 * e, 0.6 * e, 0.4 * e);
  };
  const knock = (t0, n, gap = 0.12) => Array.from({ length: n }, (_, i) => [t0 + i * gap, () => (i % 4 === 3 ? sfx.thud() : sfx.click())]);

  const steps = [
    {
      title: 'The MRI scanner', dur: 10, fadeIn: 0.8, scale: '1 m',
      enter() { base(); },
      cam: [[0, [330, 150, 470], [0, -20, 110], 42], [10, [235, 70, 360], [0, -18, 90], 42]],
      frame(t) {
        S.screens(t);
        if (t > 0.8 && t < 5) api.mark(S.magnet, 'yellow', t);
        if (t > 5) api.mark(S.room.patient.group, 'cyan', t, { live: true });
      },
      caption: [
        { from: 0.8, to: 5, text: 'A large <b>magnet</b> with a tunnel through it, the bore.' },
        { from: 5, to: 10, text: 'No X-rays: a strong magnetic field and <b>radio waves</b>. The scanner listens to the hydrogen in the body.' },
      ],
    },
    {
      title: 'Into the bore', dur: 9, scale: '1 m',
      enter() { base(); },
      cam: [[0, [235, 70, 360], [0, -18, 90], 42], [9, [190, 40, 250], [0, -10, 30], 42]],
      cues: [[0.6, () => sfx.tone(90, 90, 2.6, 'triangle', 0.12)]],
      frame(t) {
        const k = (span(t, 0.6, 5.6));
        S.sync({ z: lerp(MAG.HOME, ISO, k) }); S.screens(t);
        if (t > 5.8) api.mark([...P3(0, 0, 0).slice(0, 2).map((v) => v - 6), 12, 12], 'yellow', t);
      },
      caption: [
        { from: 0.6, to: 5.8, text: 'The table slides the head into the middle of the magnet.' },
        { from: 5.8, to: 9, text: 'The <b>isocentre</b>: where the field is most even, and the scanning happens.' },
      ],
    },
    {
      title: 'Under the covers', dur: 10, scale: '50 cm',
      enter() { base({ cut: true, state: { z: ISO } }); },
      cam: [[0, [190, 40, 250], [0, -10, 30], 42], [10, [215, 150, 215], [0, 0, 0], 40]],
      frame(t) {
        const k = span(t, 0.3, 3);
        setOpacity(S.magnet, 1 - k); S.magnet.visible = k < 0.99;
        C.fade(C.group, k); C.group.visible = true;
        if (t > 3.5) api.mark(C.group, 'yellow', t);
      },
      caption: [{ from: 3.5, to: 10, text: 'Under the covers, layers one inside the other: the magnet, the shims, the gradient coils, the radio coil.' }],
    },
    {
      title: 'The main magnet', dur: 14, scale: '50 cm',
      enter() { base({ cut: true, magnet: false, state: { z: ISO } }); C.glow(C.parts.coils, true, 0xff8a30); },
      cam: [[0, [215, 150, 215], [0, 0, 0], 40], [14, [250, 110, 150], [0, 0, 0], 40]],
      frame(t) {
        C.glow(C.parts.coils, Math.sin(t * 3) > -0.6, 0xff8a30);
        if (t < 7) api.mark(C.parts.coils, 'orange', t);
        else fieldLines(t, span(t, 7, 8));
        if (t > 7) { const [x, y] = P3(0, 30, -95); px.text('B0', x, y, 'cyan', span(t, 7, 8)); }
      },
      caption: [
        { from: 0.5, to: 7, text: 'Kilometres of <b>superconducting</b> wire in liquid helium at −269 °C. Its current flows on and on, with no power needed.' },
        { from: 7, to: 14, text: 'Its field, <b>B0</b>, runs along the bore: <b>1.5</b> or <b>3 tesla</b>, about 60 000 times the Earth\'s.' },
      ],
    },
    {
      title: 'Shims', dur: 8, scale: '50 cm',
      enter() { base({ cut: true, magnet: false, state: { z: ISO } }); C.glow(C.parts.shim, true, 0x83769c); },
      cam: [[0, [250, 110, 150], [0, 0, 0], 40], [8, [230, 90, 200], [0, 0, 0], 40]],
      frame(t) { api.mark(C.parts.shim, 'lav', t); fieldLines(t, 0.5); },
      caption: [{ from: 0.5, to: 8, text: 'Iron plates and <b>shim</b> coils even the field out, to a few parts per million across the patient.' }],
    },
    {
      title: 'Gradient coils', dur: 22.5, scale: '20 cm', bg: 0x05070b, minAspect: 1.35,
      enter() { base({ cut: true, magnet: false, state: { z: ISO } }); },
      cam: gradCam,
      cues: [...knock(4.2, 8, 0.09), ...knock(9.8, 8, 0.09), ...knock(13.8, 8, 0.09), ...knock(17.8, 40, 0.11)],
      frame(t) {
        const ph = t < 4 ? null : t < 8.7 ? 'x' : t < 9.7 ? null : t < 13.7 ? 'y' : 'z', clear = span(t, 2.2, 3.6);
        for (const k of ['x', 'y', 'z']) { C.glow(C.parts['g' + k], ph === k || (!ph && t < 4), { x: 0xff004d, y: 0x29adff, z: 0x00e436 }[k]); C.fade(C.parts['g' + k], ph && ph !== k ? 0.12 : 1); }
        // everything but the gradient coils and the patient clears away
        for (const k of Object.keys(C.parts)) if (!/^g[xyz]$/.test(k)) { C.fade(C.parts[k], 1 - clear); C.parts[k].visible = clear < 0.98; }
        S.bare(clear > 0.4); setOpacity(S.room.patient.group, 1 - 0.55 * clear); setOpacity(S.headCoil, 1 - 0.65 * clear);
        if (t > 0.5 && t < 2.6) api.mark(C.parts.gz, 'yellow', t);
        if (!ph) return;
        const k0 = { x: 4, y: 9.7, z: 13.7 }[ph], a = span(t, k0, k0 + 0.6), g = t > 17.8 ? Math.sin((t - 17.8) * 6 + Math.PI / 2) : span(t, k0 + 0.6, k0 + 1.8);
        api.mark(field(ph, g, a), { x: 'red', y: 'blue', z: 'lime' }[ph], t);
      },
      caption: [
        { from: 0.5, to: 3.4, text: 'Inside the magnet, three <b>gradient coils</b>.' },
        { from: 4, to: 8.7, keep: false, text: 'From above. Each arrow is the field at that spot. The <b>x gradient</b> makes it stronger on one side of the body, weaker on the other.' },
        { from: 9.8, to: 13.7, keep: false, text: 'From the side. The <b>y gradient</b> does the same from front to back.' },
        { from: 13.7, to: 17.8, keep: false, text: 'The <b>z gradient</b>, from head to foot. The arrows always point along the bore: only their strength changes.' },
        { from: 17.8, to: 22.5, text: 'The slope is tiny beside 3 T, but it is what makes a picture. Switched thousands of times a second, the coils jolt in the field: the <b>knocking</b> of a scan.' },
      ],
    },
    {
      title: 'Radio coils', dur: 13, scale: '50 cm',
      enter() { base({ cut: true, magnet: false, state: { z: ISO } }); C.glow(C.parts.rf, true, 0xe8b830); },
      cam: [[0, [170, 120, 230], [0, 0, 0], 40], [13, [120, 60, 170], [0, -5, 0], 38]],
      cues: [[1.2, () => sfx.tone(1200, 1200, 0.08, 'sine', 0.3)], [2.4, () => sfx.tone(1200, 1200, 0.08, 'sine', 0.3)], [3.6, () => sfx.tone(1200, 1200, 0.08, 'sine', 0.3)]],
      frame(t) {
        C.glow(C.parts.rf, t < 6.5 && (t * 1.25) % 1.2 < 0.35, 0xe8b830);
        if (t < 6.5) api.mark(C.parts.rf, 'gold', t);
        else api.mark(S.headCoil, 'cyan', t);
      },
      caption: [
        { from: 0.5, to: 6.5, text: 'The <b>body coil</b>, a cage of copper rods, sends the radio pulses.' },
        { from: 6.5, to: 13, text: '<b>Receive coils</b> sit close against the body, here round the head, to catch the faint echo that comes back.' },
      ],
    },
    {
      title: 'Always on', dur: 15, scale: '1 m',
      enter() { base({ state: { z: ISO } }); fringe.visible = true; tank.visible = true; tankAt(0); },
      cam: [[0, [420, 260, 560], [40, -40, 120], 44], [15, [470, 240, 520], [60, -40, 140], 44]],
      cues: [[8.2, () => sfx.whoosh()], [9.3, () => sfx.thud()]],
      frame(t) {
        fringe.material.opacity = 1;
        if (t < 6.5) { const [x, y] = P3(0, MAG.FLOOR, 280); px.text('0.5 mT', x + 3, y - 7, 'orange'); api.mark([x - 10, y - 9, 30, 12], 'orange', t); }
        tankAt((span(t, 7.8, 9.3)));
        if (t > 6.5 && t < 7.8) api.mark(tank, 'red', t, { live: true });
        if (t > 9.3) api.mark(tank, 'red', t, { live: true });
      },
      caption: [
        { from: 0.5, to: 6.5, text: 'The field is never switched off. It reaches out beyond the magnet: the orange line is 0.5 mT, ten times the Earth\'s.' },
        { from: 6.5, to: 11, text: 'Anything made of iron is pulled in, faster and faster.' },
        { from: 11, to: 15, text: 'So everyone is <b>screened</b> before entering, and only tested, MR-safe equipment goes into the room.' },
      ],
    },
  ];
  return { title: 'The scanner', steps };
}
