/* THE ECG FOR A GATED SCAN: four pads on the patient, what the monitor measures through each, and the
   wave it makes of them. Pure: no scene, no page.

   A pad's place is in mm on the front of the body: x toward the patient's left, y down from the sternal
   notch. The leads are the American colours. Lead II, the one a scanner triggers from, is the left leg
   less the right arm along the heart's axis, so pads on the wrong sites give a small or an inverted wave. */
export const LEADS = [
  { id: 'RA', color: 'White', hex: '#f4f6f7', site: 'right arm', x: -95, y: 42 },
  { id: 'LA', color: 'Black', hex: '#1a1d20', site: 'left arm', x: 95, y: 42 },
  { id: 'RL', color: 'Green', hex: '#2f9f52', site: 'right leg', x: -105, y: 285 },
  { id: 'LL', color: 'Red', hex: '#d4342c', site: 'left leg', x: 105, y: 285 },
];
export const LIMIT = 50;                                 // kilohm: above this the contact is not good enough
export const NEAR = 52;                                  // mm from the middle of a site that still counts as on it
const DRY = 0.2;                                         // how often a pad out of the packet does not stick well

export const makeEcg = () => ({ on: false, linked: false, pads: {}, used: {}, z: null });

// the trunk a pad can be stuck to
export const halfWidth = (y) => (y < 0 ? 0 : y < 60 ? 128 + y * 0.6 : y < 180 ? 164 - (y - 60) * 0.12 : 149.6 - (y - 180) * 0.03);
export const onTrunk = (x, y) => y >= 6 && y <= 330 && Math.abs(x) <= halfWidth(y) - 12;

// a pad changed: what was read from it no longer stands, and the others' readings do
const unread = (e, id) => { if (e.z) e.z = e.z.filter((q) => q.id !== id); };
// a pad put down. A second pad for the same lead always sticks.
export function setPad(e, id, x, y, rnd = Math.random) {
  if (!onTrunk(x, y)) { takePad(e, id); return false; }
  const old = e.pads[id], dry = old ? old.dry : !e.used[id] && rnd() < DRY; e.used[id] = true;
  e.pads[id] = { x, y, dry, ohm: dry ? 90 + 90 * rnd() : 4 + 9 * rnd() }; unread(e, id); return true;
}
export function takePad(e, id) { delete e.pads[id]; unread(e, id); }
export function freshPad(e, id, rnd = Math.random) { const p = e.pads[id]; if (p) { p.dry = false; p.ohm = 4 + 9 * rnd(); unread(e, id); } }
export function clearPads(e) { e.pads = {}; e.used = {}; e.z = null; }

// which site a pad is on
export const siteAt = (x, y) => { const L = LEADS.map((q) => [q.id, Math.hypot(q.x - x, q.y - y)]).sort((a, b) => a[1] - b[1])[0]; return L[1] <= NEAR ? L[0] : null; };
/* What the impedance check finds, lead by lead: kilohm, and 'ok' | 'high' (poor contact) | 'swap' (on
   another lead's site) | 'site' (on none) | 'off' (no pad). */
export const measure = (e) => LEADS.map(({ id }) => { const p = e.pads[id]; if (!p) return { id, kohm: null, is: 'off' }; const at = siteAt(p.x, p.y); return { id, kohm: Math.round(p.ohm), is: p.ohm > LIMIT ? 'high' : at === id ? 'ok' : at ? 'swap' : 'site' }; });
export function check(e) { e.z = e.on ? measure(e) : null; return e.z; }
export const passed = (e) => e.z?.length === LEADS.length && e.z.every((q) => q.is === 'ok');
// the scanner has a wave to gate on
export const ready = (e) => e.on && e.linked && passed(e);

/* ---- the wave */
const AX = [0.5, 0.866], along = (p) => p.x * AX[0] + p.y * AX[1], ID = Object.fromEntries(LEADS.map((q) => [q.id, q])), FULL = along(ID.LL) - along(ID.RA);
// how tall lead II stands in the pads as they are (1: as it should), or null with a lead off
export const gain = (e) => (['RA', 'LL', 'RL'].every((k) => e.pads[k]) ? (along(e.pads.LL) - along(e.pads.RA)) / FULL : null);
// mains hum and wander through a poor contact
export const noise = (e) => Math.max(0, ...['RA', 'LL', 'RL'].map((k) => (e.pads[k] && e.pads[k].ohm > LIMIT ? 0.16 : 0)));
// one beat of lead II over its R-R interval, the R wave at R_AT
export const R_AT = 0.285;
export const wave = (p) => (p < 0.12 ? 0 : p < 0.18 ? 0.09 * Math.sin((p - 0.12) / 0.06 * Math.PI) : p < 0.24 ? 0 : p < 0.26 ? -0.1 * (p - 0.24) / 0.02 : p < R_AT ? -0.1 + 1.1 * (p - 0.26) / 0.025 : p < 0.31 ? 1 - 1.25 * (p - R_AT) / 0.025 : p < 0.33 ? -0.25 + 0.25 * (p - 0.31) / 0.02 : p < 0.44 ? 0 : p < 0.6 ? 0.2 * Math.sin((p - 0.44) / 0.16 * Math.PI) : 0);
// the heart's rate a little faster and slower with the breath, and the beats counted from it
const SWAY = 1.6, BREATH = 7;
export const rateAt = (t, hr) => hr + SWAY * Math.sin(t / BREATH);
export const beats = (t, hr) => (hr * t - SWAY * BREATH * Math.cos(t / BREATH)) / 60;
export function sample(t, hr, k = 1, hum = 0) { const b = beats(t, hr); return k * wave(b - Math.floor(b)) + (hum ? hum * (Math.sin(t * 377) + 0.6 * Math.sin(t * 5.1) + 0.5 * Math.sin(t * 911)) : 0); }

/* The trace in a box of a canvas, swept like a bedside monitor's: the newest beat is written from left to
   right over the one before it, with a gap ahead of the pen. o = { t, hr, k (null: flat), hum, sec, color,
   line, marks, still (a recording: the whole strip, nothing moving) } */
export const GAP = 0.045;                                // of the box, wiped ahead of the pen
// the time a place across the box shows (0..1), or null in the gap; and where the pen is
export const penAt = (t, sec) => t / sec - Math.floor(t / sec);
export function sweepTime(f, t, sec) { const p = penAt(t, sec); return f <= p ? t - (p - f) * sec : f - p < GAP ? null : t - (p + 1 - f) * sec; }
export function drawTrace(g, x, y, w, h, o) {
  const sec = o.sec || 3.5, base = y + h * 0.7, amp = h * 0.56, at = (s) => (o.k == null ? 0 : sample(s, o.hr, o.k, o.hum)), time = o.still ? (f) => o.t - (1 - f) * sec : (f) => sweepTime(f, o.t, sec);
  g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); g.strokeStyle = o.color; g.lineWidth = o.line || 2; g.lineJoin = 'round'; g.beginPath();
  let pen = false; for (let i = 0; i <= w; i += 0.25) { const s = time(i / w); if (s == null) { pen = false; continue; } g[pen ? 'lineTo' : 'moveTo'](x + i, base - amp * at(s)); pen = true; } g.stroke();
  if (o.marks && o.k != null) {                          // a tick over each R wave the monitor has found
    g.fillStyle = o.marks; const b0 = Math.ceil(beats(o.t - sec, o.hr) - R_AT), b1 = beats(o.t, o.hr) - R_AT, hr = rateAt(o.t, o.hr), p = penAt(o.t, sec);
    for (let n = b0; n <= b1; n++) { let s = o.t - (b1 - n) * 60 / hr; for (let q = 0; q < 3; q++) s -= (beats(s, o.hr) - R_AT - n) * 60 / hr; const f = o.still ? 1 - (o.t - s) / sec : (p - (o.t - s) / sec + 1) % 1; if (o.still || sweepTime(f, o.t, sec) != null) g.fillRect(x + w * f - 1.5, y + 2, 3, h * 0.09); }
  }
  g.restore();
}
