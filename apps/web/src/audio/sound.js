import { makeCtSounds } from './ctSounds.js';
// Every sound is a file under public/sounds, fetched the first time a mode that uses it is
// entered. They used to be split between 919 KB of base64 compiled INTO the JS bundle (the
// x-ray set — about two thirds of the bundle every visitor downloaded) and four CT WAVs
// fetched at boot (1.6 MB, uncompressed on the wire). Nobody on the home screen needs either.
const BASE = import.meta.env?.BASE_URL ?? './';   // '/' in dev; relative under a subpath deploy; './' outside Vite (tests)
const FILES = {
  press: 'sounds/xray/press.wav', start: 'sounds/xray/start.wav', buzz: 'sounds/xray/buzz.wav',
  end: 'sounds/xray/end.wav', cooldown: 'sounds/xray/cooldown.wav',
  breathIn: 'sounds/CTBreathIn.wav', breathNormal: 'sounds/CTBreathNormal.wav',
  tableMove: 'sounds/TableMovement.wav', ctExposureS1: 'sounds/CTExposure_S1.wav',
  dxaStep: 'sounds/dxa/scanStep.mp3',          // the densitometer's arm stepping between passes
  coldHead: 'sounds/mri/coldHead.wav',         // the magnet's helium compressor (played by mriAudio.js)
};
// What each room needs. CT borrows the x-ray buzz as its classic scan tone, and its timing
// (breath-hold, the contrast acquisition clock) reads the breath sounds' DURATIONS — so
// they are requested on entry to the room, long before the first scan can start.
const MODE_SOUNDS = {
  xray: ['press', 'start', 'buzz', 'end', 'cooldown', 'tableMove'],   // (the bucky's motor: the table motor, quiet)
  ct: ['breathIn', 'breathNormal', 'tableMove', 'ctExposureS1', 'buzz'],
  dxa: ['dxaStep'],
  mri: ['breathIn', 'breathNormal', 'tableMove', 'coldHead'],
};

export const Sound=(()=>{
  let ctx=null; const buf={}; let buzzSrc=null; let inited=false;
  let tableSrc=null, tableGain=null;
  const pending={};
  function init(){ if(inited)return; inited=true;
    try{ctx=new (window.AudioContext||window.webkitAudioContext)();}catch(e){ctx=null;} }
  function load(name){
    if(!ctx || buf[name] || pending[name] || !FILES[name]) return pending[name] || Promise.resolve();
    pending[name]=fetch(BASE+FILES[name])
      .then(r=>{ if(!r.ok) throw new Error(r.status+' '+FILES[name]); return r.arrayBuffer(); })
      .then(ab=>ctx.decodeAudioData(ab))
      .then(b=>{ buf[name]=b; })
      .catch(e=>{ console.warn('audio load failed', name, e.message); delete pending[name]; });
    return pending[name];
  }
  // fetch everything a mode uses; returns when it has all arrived (or failed)
  function need(mode){ init(); return Promise.all((MODE_SOUNDS[mode]||[]).map(load)); }
  function resume(){ if(ctx&&ctx.state==="suspended") ctx.resume(); }
  function play(name,onended){ if(!ctx||!buf[name])return; const s=ctx.createBufferSource(); s.buffer=buf[name]; s.connect(ctx.destination); if(onended)s.onended=onended; try{s.start();}catch(e){} }
  // the sample itself, for a room with its own mix (undefined if it did not load)
  async function sample(name){ init(); await load(name); return buf[name]; }
  function duration(name){ return buf[name] ? buf[name].duration : 0; }
  function startBuzz(){ if(!ctx||!buf.buzz)return; stopBuzz(); const s=ctx.createBufferSource(); s.buffer=buf.buzz; s.loop=true; s.connect(ctx.destination); try{s.start();}catch(e){} buzzSrc=s; }
  function stopBuzz(){ if(buzzSrc){ try{buzzSrc.stop();}catch(e){} buzzSrc=null; } }
  // CT scan-exposure sound: a user-selectable looping source (classic x-ray 'buzz' or a
  // recorded scanner tone). Kept separate from startBuzz so the x-ray sound is unchanged.
  let scanSrc=null;
  // (the CT room's own sounds are made, not loaded: audio/ctSounds.js)
  const ct=makeCtSounds(()=>{ init(); return ctx; });
  function startScan(name,rot){ if(name==='ctScan'||name==='ctCannon'){ stopScan(); if(name==='ctCannon') ct.cannon(); else ct.scan(rot); return; }
    const key=(name&&buf[name])?name:'buzz'; if(!ctx||!buf[key])return;
    stopScan(); const s=ctx.createBufferSource(); s.buffer=buf[key]; s.loop=true; s.connect(ctx.destination);
    try{s.start();}catch(e){} scanSrc=s; }
  function stopScan(){ ct.scanStop(); if(scanSrc){ try{scanSrc.stop();}catch(e){} scanSrc=null; } }
  // one-shot preview of a scan sound (for the sound picker)
  function preview(name){ if(name==='ctScan'||name==='ctCannon'){ startScan(name,0.5); setTimeout(()=>ct.scanStop(),1500); return; } const key=(name&&buf[name])?name:'buzz'; if(!ctx||!buf[key])return;
    const s=ctx.createBufferSource(); s.buffer=buf[key]; s.connect(ctx.destination); try{s.start(); s.stop(ctx.currentTime+Math.min(1.2, buf[key].duration*6));}catch(e){} }
  // Table-motor loop. Looped (no time-stretch) to fill any movement duration, with
  // short fades so start/stop never clicks. rate pitch-shifts it (a clean resample)
  // so the two axes sound like two different motors. loopStart/End trim the file's
  // head/tail transients so the loop point stays clean.
  function startTableSound(rate, gain=0.85){
    if(!ctx||!buf.tableMove) return; stopTableSound(true);
    const b=buf.tableMove, s=ctx.createBufferSource(); s.buffer=b; s.loop=true;
    const trim=Math.min(0.06, b.duration*0.1); s.loopStart=trim; s.loopEnd=Math.max(trim+0.05, b.duration-trim);
    s.playbackRate.value=rate||1;
    const g=ctx.createGain(); g.gain.value=0; s.connect(g); g.connect(ctx.destination);
    const t=ctx.currentTime; g.gain.setValueAtTime(0,t); g.gain.linearRampToValueAtTime(gain, t+0.07);   // fade in
    try{s.start(0, trim);}catch(e){}
    tableSrc=s; tableGain=g;
  }
  function stopTableSound(immediate){
    if(!tableSrc) return; const s=tableSrc, g=tableGain; tableSrc=null; tableGain=null;
    if(immediate||!g||!ctx){ try{s.stop();}catch(e){} return; }
    const t=ctx.currentTime;
    try{ g.gain.cancelScheduledValues(t); g.gain.setValueAtTime(g.gain.value,t); g.gain.linearRampToValueAtTime(0, t+0.1); s.stop(t+0.12); }catch(e){}
  }
  return {ct,init,need,sample,resume,play,duration,startBuzz,stopBuzz,startScan,stopScan,preview,startTableSound,stopTableSound};
})();
