/* EQUIPMENT MOVED BY HAND: the C-arm and its workstation pushed about by hand in the fluoroscopy room. The
   places that can be taken hold of carry a faint sphere; a drag on one moves that joint and no other
   (core/carmDrag.js), a drag anywhere else still orbits the view. */
import * as THREE from 'three';
import { dragBy, dragRate, GRABS, NAMES, onFloor, receptorSide } from './core/carmDrag.js';
import { ROOM, SOLID } from './orModel.js';

const TOWER_R = 41, REST = 0.17, LIT = 0.5;
const fmt = (k, v) => k === 'tower' ? '' : `${v > 0 && k !== 'lift' ? '+' : ''}${Math.round(v * 10) / 10}${['orbital', 'tilt', 'wig'].includes(k) ? '°' : ' cm'}`;

/* o: { F, carm, tower, base() the isocentre with every motion at 0, larm, floor, set(key, value), placed(), chip (an element) } */
export function makeHands(o) {
  const { F, carm, tower } = o, marks = [], geo = new THREE.SphereGeometry(1, 28, 20); let on = false, hold = null, hot = null;
  const mark = (parent, g) => {
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0x54d6ea, transparent: true, opacity: REST, depthWrite: false })); m.scale.setScalar(g.r); m.position.set(...g.at); m.renderOrder = 6; m.visible = false; m.userData.grab = g; parent.add(m); marks.push(m);
  };
  for (const g of GRABS) mark(carm[g.part], g);
  for (const s of [-1, 1]) mark(tower.group, { key: 'tower', part: 'tower', at: [0, 101.5, s * 31], r: 7.5 });
  const paint = () => { for (const m of marks) { m.visible = on; const lit = (hold || hot)?.key === m.userData.grab.key; m.material.opacity = lit ? LIT : REST; } };
  const say = (g, e, canvas) => {
    const c = o.chip; if (!c) return; if (!g) { c.hidden = true; return; } const r = canvas.getBoundingClientRect(), v = fmt(g.key, F[g.key] || 0);
    c.innerHTML = `${NAMES[g.key]}${v ? ` <b>${v}</b>` : ''}`; c.hidden = false; c.style.left = Math.min(r.width - 150, e.clientX - r.left + 16) + 'px'; c.style.top = Math.max(6, e.clientY - r.top - 34) + 'px';
  };

  const caster = new THREE.Raycaster();
  function sight(e, cam, canvas) {
    const r = canvas.getBoundingClientRect(); caster.setFromCamera(new THREE.Vector2((e.clientX - r.left) / r.width * 2 - 1, 1 - (e.clientY - r.top) / r.height * 2), cam);
    const q = caster.ray.clone().applyMatrix4(carm.c.parent.matrixWorld.clone().invert()); return { o: q.origin.toArray(), d: q.direction.normalize().toArray() };
  }
  // a point of the machine (its own frame) -> the screen, px
  const px = (cam, canvas) => { const r = canvas.getBoundingClientRect(), v = new THREE.Vector3(), m = carm.c.parent.matrixWorld; return (p) => { v.set(...p).applyMatrix4(m).project(cam); return [(v.x + 1) / 2 * r.width, (1 - v.y) / 2 * r.height]; }; };
  /* What is under the pointer: a mark, or the receptor's housing (by the side it is taken on) or the workstation. */
  function under() {
    const seen = (l) => l.filter((h) => { for (let p = h.object; p; p = p.parent) if (!p.visible) return false; return true; })[0];
    const m = seen(caster.intersectObjects(marks, false)); if (m) { const g = m.object.userData.grab; return { ...g, hit: m.point }; }
    const rec = seen(caster.intersectObjects(['ii', 'fpd'].map((n) => carm.c.getObjectByName(n)), true)), tow = seen(caster.intersectObject(tower.group, true));
    if (rec && (!tow || rec.distance < tow.distance)) return { key: receptorSide(carm.c.worldToLocal(rec.point.clone()).toArray()), part: 'c', hit: rec.point };
    return tow ? { key: 'tower', part: 'tower', hit: tow.point } : null;
  }
  /* The workstation where F.tower says, its screens turned to the table. */
  function place() { const [x, z] = F.tower; tower.group.position.set(x, o.floor, z); tower.group.rotation.y = Math.atan2(-(10 - z), 30 - x); }
  const cart = () => { const z = F.long || 0; return [[-232, -34, z - 34, z + 34]]; };

  function pointer(e, phase, cam, canvas) {
    if (phase === 'up') { if (!hold) return false; hold = null; hot = null; paint(); say(null); canvas.style.cursor = ''; return true; }
    if (!on) return false; const ray = sight(e, cam, canvas);
    if (phase === 'down') {
      const g = under(); if (!g) return false; e.preventDefault?.(); hold = g;
      if (g.key === 'tower') { const p = tower.group.parent.worldToLocal(g.hit.clone()); hold.y = p.y; hold.d = [F.tower[0] - p.x, F.tower[1] - p.z]; } else { hold.p = carm[g.part].worldToLocal(g.hit.clone()).toArray(); hold.from = F[g.key] || 0; hold.at = [e.clientX, e.clientY]; hold.rate = dragRate(hold, F, px(cam, canvas), o.base(), o.larm, o.floor); }
      paint(); say(g, e, canvas); canvas.style.cursor = 'grabbing'; return true;
    }
    if (!hold) { if (e.buttons || e.pointerType === 'touch') return false; const g = under(); if (g?.key !== hot?.key) { hot = g; paint(); } canvas.style.cursor = g ? 'grab' : ''; say(g, e, canvas); return false; }
    if (hold.key === 'tower') {
      const t = (hold.y - ray.o[1]) / ray.d[1]; if (t > 0 && t < 2500) { F.tower = onFloor([ray.o[0] + t * ray.d[0] + hold.d[0], ray.o[2] + t * ray.d[2] + hold.d[1]], ROOM, [...SOLID, ...cart()], TOWER_R); place(); }
    } else { const v = dragBy(hold.key, hold.rate, hold.from, e.clientX - hold.at[0], e.clientY - hold.at[1]); if (v !== F[hold.key]) o.set(hold.key, v); }
    say(hold, e, canvas); return true;
  }
  return { pointer, place, mode: (m) => { on = m; hold = hot = null; paint(); say(null); }, isOn: () => on };
}
