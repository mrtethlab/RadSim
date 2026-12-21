/* ============================================================================
   WHAT THE MAGNET ROOM SOUNDS LIKE. The scans' samples come from core/mrSound.js by way of the worker,
   the helium compressor's chirp is a recording (sounds/mri/coldHead.wav). This plays them: the chirp
   under everything, the scan as a seamless loop, the ticks of the prescan. Heard from the control room it all comes through the shielded wall and the window (dull and
   quiet, with the intercom's thin copy); in the room it is what a bystander would hear.
   ============================================================================ */
let ac = null, out = null, wall = null, scanGain = null, chirpGain = null, src = null, cold = null, on = false, place = 'control', vol = 0.5, muted = false;
const PLACE = { control: { hz: 620, scan: 0.20, chirp: 0.042 }, room: { hz: 9000, scan: 0.85, chirp: 0.35 }, ears: { hz: 1100, scan: 0.42, chirp: 0.145 } };

const COLD_PAD = 0.05;                     // (as coldHead.wav was made)

function init() {
  if (ac) return; try { ac = new (window.AudioContext || window.webkitAudioContext)(); } catch { return; }
  out = ac.createGain(); out.gain.value = 0; wall = ac.createBiquadFilter(); wall.type = 'lowpass'; wall.Q.value = 0.4; const lim = ac.createDynamicsCompressor();
  scanGain = ac.createGain(); chirpGain = ac.createGain(); scanGain.connect(wall); chirpGain.connect(wall); wall.connect(out); out.connect(lim); lim.connect(ac.destination); apply();
}
function apply() { if (!ac) return; const P = PLACE[place], t = ac.currentTime; wall.frequency.setTargetAtTime(P.hz, t, 0.12); scanGain.gain.setTargetAtTime(P.scan, t, 0.1); chirpGain.gain.setTargetAtTime(P.chirp, t, 0.1); out.gain.setTargetAtTime(on && !muted ? vol : 0, t, 0.08); }
function buffer(s) { const b = ac.createBuffer(1, s.data.length, s.rate); b.copyToChannel(s.data, 0); return b; }
/* `pad`: seconds at each end of the buffer that repeat the loop's other end, so that a file resampled as
   it is decoded still joins without a click */
function loop(b, to, gain = 1, pad = 0) {
  const n = ac.createBufferSource(), g = ac.createGain(); n.buffer = b; n.loop = true; if (pad) { n.loopStart = pad; n.loopEnd = b.duration - pad; } g.gain.value = 0; g.gain.linearRampToValueAtTime(gain, ac.currentTime + 0.03); n.connect(g); g.connect(to); n.start(0, pad); return { n, g };
}
function end(l) { if (!l) return; const t = ac.currentTime; l.g.gain.cancelScheduledValues(t); l.g.gain.setValueAtTime(l.g.gain.value, t); l.g.gain.linearRampToValueAtTime(0, t + 0.05); try { l.n.stop(t + 0.07); } catch { /* already stopped */ } }

export const MRSound = {
  /* into the room, with the compressor's recording once it is here; and out */
  enter(sample) { init(); if (!ac) return; if (ac.state === 'suspended') ac.resume(); on = true; if (!cold && sample) cold = loop(sample, chirpGain, 1, COLD_PAD); apply(); },
  leave() { on = false; if (!ac) return; this.stop(); end(cold); cold = null; apply(); },
  /* the scan: a sample from the worker, louder or softer by its level */
  scan(s) { if (!ac || !on) return; end(src); src = loop(buffer(s), scanGain, Math.min(1.25, 10 ** ((s.db - 112) / 34))); },
  stop() { if (ac) end(src); src = null; },
  set(o) { if (o.place) place = o.place; if (o.vol != null) vol = o.vol; if (o.muted != null) muted = o.muted; apply(); },
  get() { return { place, vol, muted, playing: !!src }; },
  /* short sounds made here: the alarm ball's buzzer, the metal detector, a knock (the table's stop, the relays) */
  beep(hz = 880, s = 0.18, n = 1, type = 'square', g0 = 0.12) {
    init(); if (!ac || muted) return; for (let k = 0; k < n; k++) { const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime + k * s * 1.7; o.type = type; o.frequency.value = hz; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(g0 * vol * 2, t + 0.008); g.gain.setValueAtTime(g0 * vol * 2, t + s * 0.8); g.gain.linearRampToValueAtTime(0, t + s); o.connect(g); g.connect(ac.destination); o.start(t); o.stop(t + s + 0.02); }
  },
};
