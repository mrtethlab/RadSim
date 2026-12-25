/* The x-ray room's plan (src/core/xrayRoom.js): one room, laid round the receptor in use. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ROOM, TOP, STAND, PLATE, HEAD, CARRIAGE, ROOM_GAP, TABLE_FLOOR, WALL_FLOOR, SEATED_FLOOR, layRoom, toWorld, toRoom, footMargin, topHeight, standPose, headTurn } from '../src/core/xrayRoom.js';

const near = (a, b, e = 1e-9, m = '') => assert.ok(Math.abs(a - b) <= e, `${m} ${a} is not ${b}`);
const KINDS = [['table'], ['wall'], ['seated'], ['detector', { subject: 'hand', half: 25, sid: 100, top: -PLATE }]];

test('a point goes from the room to the world and back in every set-up', () => {
  for (const [kind, o] of KINDS) {
    const L = layRoom(kind, o);
    for (const p of [[0, 0, 0], [31, 72, -145], [-100, 130, STAND.z]]) toRoom(L, toWorld(L, p)).forEach((v, i) => near(v, p[i], 1e-9, kind));
  }
});

test('each set-up has its own receptor at the origin, its floor where the patient stands or sits', () => {
  const T = layRoom('table'); near(toWorld(T, [0, TOP.high, 0])[1], ROOM_GAP.table); near(toWorld(T, [0, 0, 0])[1], TABLE_FLOOR);
  // the stand upright: its receptor `upright` in front of the column, the floor WALL_FLOOR below
  const W = layRoom('wall'); toWorld(W, [STAND.x, -WALL_FLOOR, STAND.z + STAND.upright]).forEach((v) => near(v, 0));
  // flat, seated: the room a quarter turn round, the column at 12 o'clock (x) of the operator's view
  const S = layRoom('seated'); toWorld(S, [STAND.x, -SEATED_FLOOR, STAND.z + STAND.flat]).forEach((v) => near(v, 0));
  assert.ok(toWorld(S, [STAND.x, 0, STAND.z])[0] > 0 && Math.abs(toWorld(S, [STAND.x, 0, STAND.z])[2]) < 1e-9);
});

test('the free detector lies on the foot end of the table, all of the plate on the top', () => {
  for (const [subject, half] of [['hand', 25], ['upperextremity', 40], ['chestabdopelvis', 43], ['lowerextremity', 50], ['head', 15]]) {
    const L = layRoom('detector', { subject, half, sid: 100, top: -PLATE }), [x, y, z] = toRoom(L, [0, -PLATE, 0]);
    near(x, 0); near(y, L.top, 1e-9, 'the plate rests on the tabletop');
    assert.ok(z < 0, `${subject}: the foot half of the table (${z})`);
    assert.ok(z - 21.5 >= -TOP.l / 2, `${subject}: a 43 cm plate does not hang over the foot edge`);
    if (subject === 'hand' || subject === 'upperextremity') assert.ok(z - 21.5 < -TOP.l / 2 + 15, `${subject}: a limb's plate is at the very end`);
    if (footMargin(subject, half) > 32) assert.ok(z - half >= -TOP.l / 2, `${subject}: nor does the patient`);
  }
});

test('the tabletop goes down so that a far tube stays under the ceiling, and no further than its pedestal', () => {
  for (const sid of [80, 100, 150, 180, 210]) {
    const L = layRoom('detector', { subject: 'hand', half: 25, sid, top: -PLATE }), head = L.top + PLATE + sid + HEAD.above + CARRIAGE;
    assert.ok(L.top <= TOP.high && L.top >= TOP.low); assert.ok(head <= ROOM.H + 1e-9, `at ${sid} cm the head is at ${head}`);
  }
  near(topHeight(100), TOP.high); near(topHeight(400), TOP.low);
});

test("the stand's bucky turns about its knuckle: the receptor's centre stays where it is asked for", () => {
  const c = [0, 130, STAND.z + STAND.upright];
  for (const d of [-30, 0, 20, 45, 90]) {
    const a = d * Math.PI / 180, n = [0, Math.sin(a), Math.cos(a)], p = standPose(c, n);
    near(p.y + STAND.knuckle * n[1], c[1], 1e-9); near(STAND.z + p.reach + STAND.knuckle * n[2], c[2], 1e-9); near(p.turn, -a, 1e-9);
  }
});

test('the head keeps the axis it swings on level, and does not turn for a beam that needs no turn', () => {
  // the screen's way after a turn t about the beam: fore cos t + (up x fore) sin t, up = -down
  const after = (fore, down, t) => { const u = down.map((v) => -v), x = [u[1] * fore[2] - u[2] * fore[1], u[2] * fore[0] - u[0] * fore[2], u[0] * fore[1] - u[1] * fore[0]]; return fore.map((v, i) => v * Math.cos(t) + x[i] * Math.sin(t)); };
  near(headTurn([1, 0, 0], [0, -1, 0]), 0);
  for (const cc of [-45, 25]) { const a = cc * Math.PI / 180; near(headTurn([1, 0, 0], [0, -Math.cos(a), Math.sin(a)]), 0); }           // along the patient: the swing the head is made for
  for (const lm of [-90, -40, 40, 60, 90]) {                                                                                            // across the table: the screen would look at the ceiling or the floor
    const a = lm * Math.PI / 180, down = [Math.sin(a), -Math.cos(a), 0], fore = [Math.cos(a), Math.sin(a), 0], f = after(fore, down, headTurn(fore, down));
    near(f[1], 0, 1e-6, `LM ${lm}: the screen's slope`);
  }
  // both angles at once: the head square to the field (the turn that takes -y to the beam, on +x), then levelled
  for (const [lm, cc] of [[40, 20], [-40, 20], [60, -25], [-60, -25], [45, 45]]) {
    const L = Math.tan(lm * Math.PI / 180), C = Math.tan(cc * Math.PI / 180), k = Math.hypot(L, 1, C), [dx, dy, dz] = [L / k, -1 / k, C / k];
    const v = [-dz, 0, dx], w = 1 - dy, vx = [v[1] * 0 - v[2] * 0, v[2], -v[1]], vvx = [v[1] * vx[2] - v[2] * vx[1], v[2] * vx[0] - v[0] * vx[2], v[0] * vx[1] - v[1] * vx[0]];
    const fore = [1 + vx[0] + vvx[0] / w, vx[1] + vvx[1] / w, vx[2] + vvx[2] / w], down = [dx, dy, dz], f = after(fore, down, headTurn(fore, down));
    near(Math.hypot(...fore), 1, 1e-9); near(fore[0] * dx + fore[1] * dy + fore[2] * dz, 0, 1e-9, 'square to the beam');
    near(f[1], 0, 1e-6, `LM ${lm} CC ${cc}: the screen's slope`);
  }
  // no jump on the way there
  let last = 0; for (let d = 0; d <= 90; d++) { const a = d * Math.PI / 180, t = headTurn([Math.cos(a), Math.sin(a), 0], [Math.sin(a), -Math.cos(a), 0]); assert.ok(Math.abs(t - last) < 0.2, `a jump at ${d}°`); last = t; }
});
