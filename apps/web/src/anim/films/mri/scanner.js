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
    setOpacity(S.magnet, 1); C.fade(C.group, 1);
    for (const k of Object.keys(C.parts)) C.glow(C.parts[k], false);
    S.show({ room: true, magnet: true, cut: false, head: false, ...o });
    S.sync({ ...HOME, on: { ...HOME.on }, ...(o.state || {}) });
    fringe.visible = false; tank.visible = false;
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
  /* The field's arrows across one direction of the bore (all along z, the field's own direction),
     their length the field there: a slope across x, y or z. g: the slope's strength, 0..1. */
  function ramp(t, axis, g, a = 1) {
    const N = 7;
    for (let i = 0; i < N; i++) {
      const u = (i / (N - 1)) * 2 - 1, p = [0, 0, 0];
      if (axis === 'x') p[0] = u * 26; else if (axis === 'y') p[1] = u * 26; else p[2] = u * 60;
      const L = 9 * (1 + 0.55 * g * u), [x0, y0, ok] = P3(p[0], p[1], p[2] - L / 2), [x1, y1] = P3(p[0], p[1], p[2] + L / 2);
      if (!ok) continue;
      const c = g * u > 0.05 ? 'orange' : g * u < -0.05 ? 'blue' : 'white';
      arrow(px, x0, y0, x1, y1, c, a, 3);
    }
  }
  // the 0.5 mT line round the magnet, on the floor (a shielded 3 T magnet's: about 2.8 m along the bore, 1.7 m across)
  const fringe = new THREE.Line(new THREE.BufferGeometry().setFromPoints(Array.from({ length: 97 }, (_, i) => { const a = i / 96 * 2 * Math.PI; return new THREE.Vector3(170 * Math.cos(a), MAG.FLOOR + 0.6, 280 * Math.sin(a)); })),
    new THREE.LineDashedMaterial({ color: 0xffa300, dashSize: 8, gapSize: 6 }));
  fringe.computeLineDistances(); fringe.visible = false; api.scene.add(fringe);
  // an oxygen cylinder (steel: it is pulled in)
  const tank = new THREE.Group();
  { const m = new THREE.MeshStandardMaterial({ color: 0x2f8f4e, roughness: 0.4, metalness: 0.5 }), b = new THREE.Mesh(new THREE.CylinderGeometry(6, 6, 62, 20), m);
    const cap = new THREE.Mesh(new THREE.SphereGeometry(6, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), m); cap.position.y = 31;
    const valve = new THREE.Mesh(new THREE.CylinderGeometry(2, 2, 8, 10), new THREE.MeshStandardMaterial({ color: 0xb9c1c8, metalness: 0.8, roughness: 0.3 })); valve.position.y = 39;
    tank.add(b, cap, valve); tank.visible = false; api.scene.add(tank); }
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
      title: 'Gradient coils', dur: 17, scale: '50 cm',
      enter() { base({ cut: true, magnet: false, state: { z: ISO } }); },
      cam: [[0, [230, 90, 200], [0, 0, 0], 40], [17, [170, 120, 230], [0, 0, 0], 40]],
      cues: [...knock(3.2, 10, 0.09), ...knock(6.6, 10, 0.09), ...knock(10, 12, 0.11), ...knock(13.6, 18, 0.09)],
      frame(t) {
        const ph = t < 3 ? null : t < 6.4 ? 'x' : t < 9.8 ? 'y' : 'z';
        C.glow(C.parts.gx, ph === 'x', 0xff004d); C.glow(C.parts.gy, ph === 'y', 0x29adff); C.glow(C.parts.gz, ph === 'z', 0x00e436);
        if (ph) {
          const k0 = { x: 3, y: 6.4, z: 9.8 }[ph], g = Math.sin(Math.min(1, (t - k0) / 0.8) * Math.PI / 2) * (t > 13.2 ? Math.sign(Math.sin((t - 13.2) * 9)) : 1);
          ramp(t, ph, g);
          if (t < 13.2) api.mark(C.parts['g' + ph], { x: 'red', y: 'blue', z: 'lime' }[ph], t);
          const [lx, ly] = P3(ph === 'x' ? 32 : 0, ph === 'y' ? 32 : 0, ph === 'z' ? 70 : 0);
          px.text(ph.toUpperCase(), lx + 3, ly - 2, { x: 'red', y: 'blue', z: 'lime' }[ph]);
        }
      },
      caption: [
        { from: 0.5, to: 3, text: 'Inside the magnet, three <b>gradient coils</b>.' },
        { from: 3, to: 9.8, text: 'Each tilts the field: a little stronger on one side, weaker on the other. Left–right (x), front–back (y)…' },
        { from: 9.8, to: 13.2, text: '…and head–foot (z). The slope is tiny beside B0, but it is what makes a picture.' },
        { from: 13.2, to: 17, text: 'Switched thousands of times a second, the coils jolt in the field: the <b>knocking</b> of a scan.' },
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
