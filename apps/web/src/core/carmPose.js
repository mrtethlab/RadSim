/* The mobile C-arm's beam, from its joints (degrees; fluoro.js F), as the machine is built
   (carm.js): wig-wag yaws the cross-arm about the room's vertical; at the arm's end the holder
   turns about the arm's own axis (x) by flip-flop (half a turn: the tube over the table) and by
   tilt; the C slides through the holder by the orbital angle, about the holder's z. The beam
   runs up the C's y, so it is Ry(wig) Rx(over ? 180 : 0) Rx(tilt) Rz(-orbital) up. At 0/0 it
   points straight up: the tube under the patient. */
const D = Math.PI / 180;

// the beam before wig-wag and flip-flop: Rx(tilt) Rz(-orbital) up
export function beamInHolder(orbital, tilt) {
  const th = orbital * D, ti = tilt * D;
  return [Math.sin(th), Math.cos(th) * Math.cos(ti), Math.cos(th) * Math.sin(ti)];
}

// the beam in the room
export function carmBeam({ orbital = 0, tilt = 0, over = false, wig = 0 }) {
  let [x, y, z] = beamInHolder(orbital, tilt);
  if (over) { y = -y; z = -z; }                                  // Rx(180)
  const w = wig * D, c = Math.cos(w), s = Math.sin(w);
  return [x * c + z * s, y, -x * s + z * c];                     // Ry(wig)
}

/* ---- where the machine stands ----
   base: the isocentre with every motion at 0 (cm, the room's frame); larm: the column's axis to the
   beam's. Lift raises the whole C, extend slides the cross-arm across the table, wig-wag swings it
   about the column, and long rolls the cart along the patient's long axis (+ toward the head). */
export function carmIso({ lift = 0, ext = 0, wig = 0, long = 0 }, base, larm) {
  const w = wig * D, r = larm + ext;
  return [base[0] - larm + Math.cos(w) * r, base[1] + lift, base[2] + long - Math.sin(w) * r];
}
const Rx = ([x, y, z], a) => [x, y * Math.cos(a) - z * Math.sin(a), y * Math.sin(a) + z * Math.cos(a)];
const Ry = ([x, y, z], a) => [x * Math.cos(a) + z * Math.sin(a), y, -x * Math.sin(a) + z * Math.cos(a)];
const Rz = ([x, y, z], a) => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a), z];
/* A point of one of the machine's parts (carm.js: 'c', 'boom', 'column', 'base'; its own frame) in the room. */
export function partPoint(part, p, q, base, larm, floor = -90) {
  const { orbital = 0, tilt = 0, over = false, wig = 0, ext = 0, lift = 0, long = 0 } = q, w = wig * D, cx = base[0] - larm, cz = base[2] + long;
  const at = (v, o) => [v[0] + o[0], v[1] + o[1], v[2] + o[2]];
  if (part === 'c') return at(Ry(Rx(Rx(Rz(p, -orbital * D), tilt * D), over ? Math.PI : 0), w), carmIso(q, base, larm));
  if (part === 'boom') return at(Ry(p, w), [cx + Math.cos(w) * ext, base[1] + lift, cz - Math.sin(w) * ext]);
  return at(p, [cx, part === 'column' ? base[1] + lift : floor, cz]);
}
