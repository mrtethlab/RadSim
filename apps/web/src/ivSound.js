/* THE IV ROOM'S SOUNDS: made here, soft, and close to what they are: a latex strap drawn round an arm, a damp pad
   on skin, paper peeling, film tearing, small plastic parts meeting. Nothing starts or stops at once, and
   nothing much is above 3 kHz. play(kind, k): k 0..1, how hard; 'rub' goes on for as long as it is asked for. */
let ctx = null, out = null, noise = null, rub = null;
function ready() {
  if (!ctx) {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    const soft = ctx.createBiquadFilter(); soft.type = 'lowpass'; soft.frequency.value = 4200; soft.Q.value = 0.3; out = ctx.createGain(); out.gain.value = 0.16; out.connect(soft).connect(ctx.destination);
    // pink noise: as much in each octave, so it hushes and does not hiss
    const n = ctx.sampleRate * 2; noise = ctx.createBuffer(1, n, ctx.sampleRate); const d = noise.getChannelData(0), b = [0, 0, 0];
    for (let i = 0; i < n; i++) { const w = Math.random() * 2 - 1; b[0] = 0.997 * b[0] + 0.0299 * w; b[1] = 0.963 * b[1] + 0.0741 * w; b[2] = 0.57 * b[2] + 0.264 * w; d[i] = (b[0] * 2 + b[1] * 1.6 + b[2] + w * 0.1) * 0.5; }
    for (let i = 0; i < 2000; i++) d[i] = d[i] * i / 2000 + d[n - 2000 + i] * (1 - i / 2000);
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx.currentTime;
}
// a gain that rises over `up`, holds, and dies away over `down` seconds
function swell(t, peak, up, down, hold = 0) { const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(peak, t + up); if (hold) g.gain.setValueAtTime(peak, t + up + hold); g.gain.setTargetAtTime(0, t + up + hold, down / 3); g.connect(out); return g; }
function hush(t, { from = 800, to = from, q = 0.8, peak = 0.5, up = 0.03, down = 0.12, hold = 0, type = 'bandpass' }) {
  const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), end = up + hold + down * 1.6; s.buffer = noise; s.loop = true; f.type = type; f.Q.value = q; f.frequency.setValueAtTime(from, t); f.frequency.linearRampToValueAtTime(to, t + end);
  s.connect(f).connect(swell(t, peak, up, down, hold)); s.start(t, Math.random()); s.stop(t + end + 0.1);
}
function tone(t, { from, to = from, peak = 0.3, up = 0.006, down = 0.06, type = 'sine' }) { const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(from, t); o.frequency.exponentialRampToValueAtTime(to, t + up + down); o.connect(swell(t, peak, up, down)); o.start(t); o.stop(t + up + down * 1.8 + 0.05); }

const SOUNDS = {
  // the strap drawn round and tucked: a long soft drag, a little rubber in it
  strap: (t) => { hush(t, { from: 420, to: 760, peak: 0.75, up: 0.16, down: 0.3, hold: 0.12, q: 0.7 }); tone(t + 0.1, { from: 150, to: 205, peak: 0.1, up: 0.14, down: 0.22, type: 'triangle' }); hush(t + 0.5, { from: 300, to: 220, peak: 0.6, up: 0.02, down: 0.12 }); },
  slip: (t) => { hush(t, { from: 700, to: 340, peak: 0.6, up: 0.05, down: 0.26 }); tone(t + 0.03, { from: 190, to: 120, peak: 0.12, up: 0.02, down: 0.14, type: 'triangle' }); },
  tear: (t) => { for (let i = 0; i < 7; i++) hush(t + i * 0.035 + Math.random() * 0.012, { from: 1500 + Math.random() * 700, to: 1900, peak: 0.42 + 0.22 * Math.random(), up: 0.012, down: 0.05, q: 0.9 }); },
  peel: (t) => { hush(t, { from: 900, to: 1500, peak: 0.32, up: 0.1, down: 0.24, hold: 0.1 }); },
  click: (t) => { tone(t, { from: 760, to: 520, peak: 0.2, up: 0.004, down: 0.035 }); hush(t, { from: 1700, peak: 0.24, up: 0.003, down: 0.025 }); },
  twist: (t) => { for (const d of [0, 0.09]) { tone(t + d, { from: 540, to: 430, peak: 0.13, up: 0.005, down: 0.04 }); hush(t + d, { from: 1200, peak: 0.16, up: 0.004, down: 0.03 }); } },
  pop: (t) => tone(t, { from: 210, to: 120, peak: 0.22, up: 0.012, down: 0.09 }),
  creak: (t) => { tone(t, { from: 118, to: 96, peak: 0.16, up: 0.03, down: 0.16, type: 'triangle' }); hush(t, { from: 320, peak: 0.2, up: 0.03, down: 0.12 }); },
  drop: (t) => { hush(t, { from: 300, to: 200, peak: 0.34, up: 0.012, down: 0.1, type: 'lowpass' }); tone(t, { from: 150, to: 95, peak: 0.12, up: 0.012, down: 0.09 }); hush(t + 0.06, { from: 900, peak: 0.2, up: 0.01, down: 0.06 }); },
  press: (t) => hush(t, { from: 520, to: 380, peak: 0.34, up: 0.04, down: 0.12 }),
};
export function play(kind, k = 1) {
  try {
    const t = ready();
    if (kind === 'rub') {
      // a damp pad on skin: low, breathing with the hand's own speed
      if (!rub) { const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(); s.buffer = noise; s.loop = true; f.type = 'bandpass'; f.Q.value = 0.55; f.frequency.value = 520; g.gain.value = 0; s.connect(f).connect(g).connect(out); s.start(t, Math.random()); rub = { s, f, g }; }
      const v = Math.min(1, Math.max(0, k)); rub.g.gain.setTargetAtTime(0.12 + 0.5 * v, t, 0.07); rub.f.frequency.setTargetAtTime(420 + 420 * v, t, 0.1);
      clearTimeout(play.rest); play.rest = setTimeout(() => play('hush'), 140); return;
    }
    if (kind === 'hush') { if (rub) { const r = rub; rub = null; r.g.gain.setTargetAtTime(0, t, 0.08); r.s.stop(t + 0.5); } return; }
    SOUNDS[kind]?.(t, k);
  } catch { /* no audio, no matter */ }
}
