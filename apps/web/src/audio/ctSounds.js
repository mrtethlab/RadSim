/* The sounds of the CT room, made here rather than recorded: the gantry turning (it comes up to speed,
   runs and slows down, and what is heard follows how fast it is going), the scan itself, and the smaller
   ones round them. Each is a few layers of noise and tone. What is in the scan room is heard as it is from
   the desk: through the wall, soft and without its top. The desk's own keys and tones are not.
     gantry   air pushed round the bore, swelling once a turn as the tube goes by; the bearing's rumble;
              the drive's hum and whine; the slip ring's brushes; and the cooling fans, which run on after it
     scan     a low, soft hum with a breath of air in it, that rises and falls with the turn
     cannon   the Cannon's scan: a warbling tone near 2.2 kHz in soft pulses, about ten a second
   Everything takes the time to happen at, so that a whole scan can be rendered off line and measured. */
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const rand = (seed) => () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

/* A stretch of noise that loops without a seam: 0 white, 1 pink, 2 brown. RMS 0.25. */
export function noiseLoop(n, colour, seed = 7) {
  const over = Math.floor(n / 8), r = rand(seed), x = new Float32Array(n + over); let b0 = 0, b1 = 0, b2 = 0, br = 0;
  for (let i = 0; i < x.length; i++) {
    const w = r() * 2 - 1;
    if (colour === 1) { b0 = 0.99765 * b0 + w * 0.0990460; b1 = 0.963 * b1 + w * 0.2965164; b2 = 0.57 * b2 + w * 1.0526913; x[i] = b0 + b1 + b2 + w * 0.1848; }
    else if (colour === 2) { br = 0.996 * br + w * 0.06; x[i] = br; } else x[i] = w;
  }
  const out = x.slice(0, n); for (let i = 0; i < over; i++) { const f = i / over; out[i] = x[i] * Math.sqrt(f) + x[n + i] * Math.sqrt(1 - f); }   // the tail runs into the head
  let m = 0, s = 0; for (const v of out) m += v; m /= n; for (const v of out) s += (v - m) ** 2; const k = 0.25 / (Math.sqrt(s / n) || 1);
  for (let i = 0; i < n; i++) out[i] = clamp((out[i] - m) * k, -1, 1); return out;
}
// a small hard room: a short, darkening tail
export function roomTail(n, sr, seed) { const r = rand(seed), x = new Float32Array(n); let lp = 0; for (let i = 0; i < n; i++) { const t = i / sr, a = 0.55 * Math.exp(-t * 9); lp += (r() * 2 - 1 - lp) * (0.12 + a); x[i] = lp * Math.exp(-t / 0.11); } return x; }

/* How the gantry's layers go with its speed, v in turns a second. */
export const GANTRY = {
  air: (v) => 0.55 * clamp(v / 2, 0, 1.6) ** 1.4, airHz: (v) => 130 + 260 * v, rumble: (v) => 0.3 * clamp(v / 2, 0, 1.3), rumbleHz: (v) => 45 + 38 * v,
  hum: (v) => 0.05 * clamp(v / 1.2, 0, 1), humHz: (v) => 12 + 57 * v, whine: (v) => 0.011 * clamp(v / 2, 0, 1.4), whineHz: (v) => 60 + 372 * v, brush: (v) => 0.05 * clamp(v / 2, 0, 1.4) ** 1.2, swell: (v) => Math.max(0.05, v),
};

// the scan sound each system has until another is picked for it
export const SCAN_SOUND = { electrons: 'ctScan', cannon: 'ctCannon' };

/* The Cannon's scan. Ten times a second two tones pass each other, one falling and one rising through the
   same 200 Hz: where they meet they add up to the beat of the pulse, and either side of it they beat
   against each other. A third tone climbs after them, and a faint one leads into the next. Each is
   [where it is centred (ms), how long it lasts (ms), its pitch there (Hz), how fast that moves (Hz/s), how loud].
   Sixteen pulses, none quite as loud as the last, that loop without a seam. */
export const WARBLE = { every: 0.10234, pulses: 16, tones: [[0, 9, 2241, -8000, 0.19], [0, 9.5, 2241, 8000, 0.14], [33, 14.5, 2256, 2000, 0.125], [-28, 7.5, 2280, 700, 0.08]] };
export function warble(sr) {
  const step = WARBLE.every * sr, n = Math.round(step * WARBLE.pulses), out = new Float32Array(n), r = rand(19);
  for (let p = 0; p < WARBLE.pulses; p++) {
    const loud = 0.9 + 0.2 * r();
    for (const [ms, long, hz, slope, a] of WARBLE.tones) {
      const s = long / 1000, mid = (p + 0.5) * step + ms * sr / 1000, amp = a * loud * (0.93 + 0.14 * r()), i0 = Math.ceil(mid - 3.2 * s * sr), i1 = Math.floor(mid + 3.2 * s * sr);
      for (let i = i0; i <= i1; i++) { const t = (i - mid) / sr; out[((i % n) + n) % n] += amp * Math.exp(-0.5 * (t / s) ** 2) * Math.cos(2 * Math.PI * (hz * t + slope * t * t / 2)); }
    }
  }
  return out;
}

const WALL = { hz: 420, gain: 0.3 }, CANNON = { level: 0.36, room: 0.35 };

export function makeCtSounds(getCtx) {
  let G = null, X = null, J = null, bus = null, desk = null, on = null; const bufs = {};
  const ready = () => { const c = getCtx(); if (!c) return null; if (on !== c) { on = c; bus = null; G = X = J = null; for (const k in bufs) delete bufs[k]; } if (!bus) wire(c); return c; };
  function wire(c) {
    const lim = c.createDynamicsCompressor(); lim.threshold.value = -9; lim.ratio.value = 8; lim.attack.value = 0.004; lim.release.value = 0.2; lim.connect(c.destination);
    desk = gain(c, 0.55, lim); bus = gain(c, 1);
    // the wall: little of what is above a few hundred hertz comes through it, and what does is faint
    const thru = gain(c, WALL.gain, lim), w2 = filt(c, 'lowpass', WALL.hz * 1.6, 0.5, thru), w1 = filt(c, 'lowpass', WALL.hz, 0.6, w2); bus.connect(w1);
    const cv = c.createConvolver(), wet = gain(c, 0.3, w1); cv.buffer = tail(c); bus.connect(cv); cv.connect(wet);
  }
  const tail = (c) => { if (!bufs.room) { const n = Math.round(c.sampleRate * 0.5), ir = c.createBuffer(2, n, c.sampleRate); ir.copyToChannel(roomTail(n, c.sampleRate, 3), 0); ir.copyToChannel(roomTail(n, c.sampleRate, 11), 1); bufs.room = ir; } return bufs.room; };
  const noise = (c, colour) => { if (!bufs[colour]) { const n = Math.round(c.sampleRate * 5.3), b = c.createBuffer(1, n, c.sampleRate); b.copyToChannel(noiseLoop(n, colour, 5 + colour), 0); bufs[colour] = b; } const s = c.createBufferSource(); s.buffer = bufs[colour]; s.loop = true; return s; };
  const gain = (c, v, to) => { const g = c.createGain(); g.gain.value = v; if (to) g.connect(to); return g; };
  const filt = (c, type, f, q, to) => { const b = c.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; b.connect(to); return b; };
  const osc = (c, type, f, to) => { const o = c.createOscillator(); o.type = type; o.frequency.value = f; o.connect(to); return o; };
  // a value that breathes: `depth` of the gain, at `f` a second
  const swell = (c, f, depth, base, to) => { const g = gain(c, base, to), d = gain(c, base * depth, g.gain), o = osc(c, 'sine', f, d); return { g, o }; };

  /* ---- the gantry */
  function build(c, t) {
    const g = { v0: 0, v1: 0, t0: t, T: 0.001, src: [], p: [] }, out = gain(c, 1, bus), add = (s) => { s.start(t); g.src.push(s); return s; }, par = (p, f) => g.p.push([p, f]);
    const breathe = swell(c, 0.05, 0.42, 1, out); add(breathe.o); par(breathe.o.frequency, GANTRY.swell);
    const twice = swell(c, 0.1, 0.16, 1, breathe.g); add(twice.o); par(twice.o.frequency, (v) => 2 * GANTRY.swell(v));
    const air = gain(c, 0, twice.g), ab = filt(c, 'bandpass', 130, 0.55, air); add(noise(c, 1)).connect(ab); par(air.gain, GANTRY.air); par(ab.frequency, GANTRY.airHz);
    const rum = gain(c, 0, out), rb = filt(c, 'lowpass', 45, 0.8, rum); add(noise(c, 2)).connect(rb); par(rum.gain, GANTRY.rumble); par(rb.frequency, GANTRY.rumbleHz);
    const hum = gain(c, 0, out), hb = filt(c, 'lowpass', 420, 0.7, hum); par(hum.gain, GANTRY.hum); for (const [k, a] of [[1, 1], [2.005, 0.55], [3.01, 0.3]]) { const o = add(osc(c, 'triangle', 12, gain(c, a, hb))); par(o.frequency, (v) => k * GANTRY.humHz(v)); }
    const wh = gain(c, 0, breathe.g); par(wh.gain, GANTRY.whine); for (const k of [1, 1.006, 2.01]) { const o = add(osc(c, 'sine', 60, gain(c, k > 2 ? 0.35 : 0.6, wh))); par(o.frequency, (v) => k * GANTRY.whineHz(v)); }
    const br = gain(c, 0, twice.g), bb = filt(c, 'highpass', 3600, 0.6, br); add(noise(c, 0)).connect(bb); par(br.gain, GANTRY.brush);
    // the fans: on with the drive, and for a while after it
    const fan = gain(c, 0, bus), fb = filt(c, 'lowpass', 620, 0.5, fan), fs = noise(c, 1), fo = osc(c, 'triangle', 117, gain(c, 0.12, fb)); fs.connect(fb); fs.start(t); fo.start(t); fan.gain.setValueAtTime(0, t); fan.gain.linearRampToValueAtTime(0.16, t + 1.5); g.fan = { g: fan, s: [fs, fo] }; g.out = out; return g;
  }
  const speedAt = (g, t) => g.v0 + (g.v1 - g.v0) * clamp((t - g.t0) / g.T, 0, 1);
  // the drive goes to v turns a second over T seconds; every layer follows the speed
  function sweep(g, v, T, t) {
    const from = speedAt(g, t); g.v0 = from; g.v1 = v; g.t0 = t; g.T = Math.max(0.05, T); const N = 14;
    for (const [p, f] of g.p) { p.cancelScheduledValues(t); p.setValueAtTime(f(from), t); for (let i = 1; i <= N; i++) p.linearRampToValueAtTime(f(from + (v - from) * i / N), t + g.T * i / N); }
  }
  function gantry(rot, T = 3.4, t) { const c = ready(); if (!c) return; t ??= c.currentTime; clearTimeout(G?.timer); if (!G) { G = build(c, t); thud(0.32, t); } else { G.fan.g.gain.cancelScheduledValues(t); G.fan.g.gain.setTargetAtTime(0.16, t, 0.4); } sweep(G, 1 / Math.max(0.2, rot), T, t); }
  function gantryStop(T = 5, t) {
    const c = on, g = G; if (!c || !g) return; t ??= c.currentTime; sweep(g, 0, T, t); thud(0.2, t + T); g.fan.g.gain.setValueAtTime(0.16, t + T); g.fan.g.gain.linearRampToValueAtTime(0, t + T + 9);
    clearTimeout(g.timer); g.timer = setTimeout(() => { if (G !== g) return; G = null; for (const s of [...g.src, ...g.fan.s]) { try { s.stop(); } catch { /* never started */ } } g.out.disconnect(); g.fan.g.disconnect(); }, (T + 9.5) * 1000);
  }

  /* ---- the scan: x-rays on */
  function scan(rot = 0.5, t) {
    const c = ready(); if (!c) return; scanStop(); t ??= c.currentTime; const v = 1 / Math.max(0.2, rot), out = gain(c, 0, bus), src = [], add = (s, at = t) => { s.start(at); src.push(s); return s; };
    out.gain.setValueAtTime(0, t); out.gain.linearRampToValueAtTime(1.6, t + 0.3);
    const turn = swell(c, 2 * v, 0.14, 1, out); add(turn.o);                                     // the mA follows the body, twice a turn
    for (const [f, a] of [[118, 0.05], [118.7, 0.04], [177.4, 0.026], [236.3, 0.014]]) add(osc(c, 'sine', f, gain(c, a, turn.g)));
    add(noise(c, 1)).connect(filt(c, 'bandpass', 330, 0.7, gain(c, 0.16, turn.g)));
    X = { out, src };
  }
  // the Cannon's own: at the desk it is the tone that is heard, its edges taken off by the room, over a little of the hum
  function cannon(t) {
    const c = ready(); if (!c) return; scanStop(); t ??= c.currentTime; const out = gain(c, 0, desk), low = gain(c, 0, bus), src = [], add = (s) => { s.start(t); src.push(s); return s; };
    out.gain.setValueAtTime(0, t); out.gain.linearRampToValueAtTime(CANNON.level, t + 0.18); low.gain.setValueAtTime(0, t); low.gain.linearRampToValueAtTime(1, t + 0.3);
    if (!bufs.warble) { const x = warble(c.sampleRate); bufs.warble = c.createBuffer(1, x.length, c.sampleRate); bufs.warble.copyToChannel(x, 0); }
    const s = c.createBufferSource(), top = filt(c, 'lowpass', 2700, 0.5, gain(c, 1, out)), room = c.createConvolver(); s.buffer = bufs.warble; s.loop = true; room.buffer = tail(c); add(s).connect(top); s.connect(room); room.connect(filt(c, 'lowpass', 2600, 0.5, gain(c, CANNON.room, out)));
    for (const [f, a] of [[118, 0.022], [118.7, 0.018], [177.4, 0.01]]) add(osc(c, 'sine', f, gain(c, a, low))); add(noise(c, 1)).connect(filt(c, 'bandpass', 330, 0.7, gain(c, 0.09, low)));
    X = { out, low, src };
  }
  function scanStop(t) { const x = X; if (!x || !on) return; X = null; t ??= on.currentTime; x.out.gain.cancelScheduledValues(t); x.out.gain.setTargetAtTime(0, t, 0.09); if (x.low) { x.low.gain.cancelScheduledValues(t); x.low.gain.setTargetAtTime(0, t, 0.09); } for (const s of x.src) s.stop(t + 0.7); setTimeout(() => { x.out.disconnect(); x.low?.disconnect(); }, 1000 + Math.max(0, t - on.currentTime) * 1000); }

  /* ---- the small ones */
  function hit(len, make, a, t, near) { const c = ready(); if (!c) return; t ??= c.currentTime; const g = gain(c, 0, near ? desk : bus); g.gain.setValueAtTime(a, t); g.gain.exponentialRampToValueAtTime(0.0008, t + len); const s = make(c, g, t); s.start(t); s.stop(t + len + 0.02); s.onended = () => g.disconnect(); }
  const click = (a = 0.5, t, near) => hit(0.035, (c, g) => { const s = noise(c, 0); s.connect(filt(c, 'bandpass', 2300, 0.8, g)); return s; }, a, t, near);       // a contactor
  const thud = (a = 0.4, t, near) => hit(0.16, (c, g, at) => { const o = osc(c, 'sine', 120, g); o.frequency.setValueAtTime(130, at); o.frequency.exponentialRampToValueAtTime(52, at + 0.12); return o; }, a, t, near);
  const tone = (f, len, a, t) => { const c = ready(); if (!c) return; t ??= c.currentTime; for (const [k, b] of [[1, 1], [2, 0.18], [3.01, 0.05]]) { const g = gain(c, 0, desk), o = osc(c, 'sine', f * k, g); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(a * b, t + 0.012); g.gain.setValueAtTime(a * b, t + len * 0.55); g.gain.exponentialRampToValueAtTime(0.0005, t + len); o.start(t); o.stop(t + len + 0.02); o.onended = () => g.disconnect(); } };
  const at = (t) => t ?? on?.currentTime ?? 0;
  // the injector's drive, while contrast or saline is going in
  function injector(go, t) {
    if (!go) { const j = J; J = null; if (!j) return; t = at(t); j.out.gain.cancelScheduledValues(t); j.out.gain.setTargetAtTime(0, t, 0.05); for (const s of j.src) s.stop(t + 0.4); thud(0.14, t); return; }
    if (J) return; const c = ready(); if (!c) return; t ??= c.currentTime; const out = gain(c, 0, bus); out.gain.setValueAtTime(0, t); out.gain.linearRampToValueAtTime(1, t + 0.25); click(0.2, t);
    const step = swell(c, 31, 0.8, 0.05, filt(c, 'lowpass', 1500, 0.7, out)), a = osc(c, 'square', 93, step.g), b = osc(c, 'triangle', 412, gain(c, 0.012, out)); J = { out, src: [step.o, a, b] }; for (const s of J.src) s.start(t);
  }
  return {
    gantry, gantryStop, scan, cannon, scanStop, injector,
    key: (t) => { ready(); click(0.12, at(t), true); thud(0.08, at(t), true); },                             // a key on the desk
    ready: (t) => { ready(); tone(880, 0.11, 0.04, at(t)); tone(1175, 0.16, 0.04, at(t) + 0.13); },   // a scan key lights up
    done: (t) => { ready(); tone(784, 0.2, 0.035, at(t)); tone(587, 0.34, 0.035, at(t) + 0.2); },        // the scan is over
    brake: (t) => { ready(); thud(0.34, at(t)); click(0.12, at(t) + 0.012); },                   // the couch arrives
    get turning() { return G && on ? speedAt(G, on.currentTime) : 0; },
  };
}
