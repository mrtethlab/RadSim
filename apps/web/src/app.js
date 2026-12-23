// RADSIM application glue: 3D positioning scene, simulation orchestration,
// film rendering and UI wiring. The reusable physics engine lives in ./core,
// the hand phantom in ./phantom/hand.js (both stay CT/model-ready).
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { drawOrder } from './drawOrder.js';
import { Spectrum } from './core/spectrum.js';
import { Phantom } from './core/phantom.js';
import { AttenuationEngine } from './core/engine.js';
import { Detector, EI_K, AEC_CHAMBER_CAL } from './core/detector.js';
import { Sound } from './audio/sound.js';
import { loadModelUrl } from './model/loader.js';
import { loadVoxelModel } from './model/voxelLoader.js';
import { muOverBins, eulerMatrix } from './core/voxelPhantom.js';
import { segmentFemur, poseFemurs, raiseLeg } from './core/limbPose.js';
import { PATHOLOGY, makeCtx, stampPathology, undoPathology } from './core/pathology.js';
import { detectorFrame } from './core/detTilt.js';
import { axisToward, forwardChain, forwardCompiled, forwardSkin, forwardBone, boneSide, compileChain, poseVolume, anyBent, motionAngle, motionDefault, mergeSample, foldSpan, foldRange } from './core/jointPose.js';
import jointData from './data/joints.json';
import { sizeCorrection, voiPercentile, nearestStation, caliperOf } from './core/technique.js';
import { radiographDose, entryDistance } from './core/patientDose.js';
import { initSideMarker, sideMarkerSync, sideMarkerPointer, stampSideMarker, sideMarkerVerdict, setSideMarker } from './sideMarker.js';
import { initTrainer, trainerOnMode } from './trainer/trainer.js';
import { initProtocolTrainer, protocolTrainerOnMode } from './trainer/protocolTrainer.js';
import { fillThoraxLung } from './core/thoraxFill.js';
import { initPalpation, palpationSync, setPalpated, palpationList, clearPalpation, palpatedKeys } from './trainer/palpate.js';
import { patientPrimary, MISSED } from './core/scatter.js';
import { computeRescale as computeRescaleCore } from './core/displayWindow.js';
import { ownsSpace } from './core/keys.js';
import { decodeTimeline, buildSVolume, buildConcLUT, NS as CONTRAST_NS } from './core/contrast.js';
import { decodeGITimeline, buildGIVolume, buildBariumLUT, buildGasLUT, NS as GI_NS } from './core/gi.js';
import { GIStudy, SEGMENTS as GI_SEGMENTS } from './core/giSolve.js';
import lutData from './data/luts.json';
import protocolData from './data/protocols.json';
import landmarkData from './data/landmarks.json';
import centringData from './data/centring.json';
import palpationData from './data/palpation.json';
import cropData from './data/crops.json';
import { applyCrops } from './core/crops.js';
import { boxBlurMasked, latitudeImage, equalisedSignal } from './core/equalise.js';
import { BodyMaterials } from './core/materials.js';
import { ComputeClient } from './compute/client.js';
import { initTutorial } from './tutorial.js';
import { initCT, couchSpeedMMps, sliceTime, ctSyncScene, ctApplyPov, ctRenderViewer, ctRenderRecons, ctApplyAcqMode, ctApplyVendor, ctSetIface, ctOpenConsole, ctApplyMode } from './ct.js';
import { initEditor, editorApplyMode, editorSyncScene } from './editor.js';
import { initMobile } from './mobile.js';
import { fluoroPointer, initFluoro, fluoroApplyMode, fluoroSyncScene, fluoroImageToBay } from './fluoro.js';
import { initMammo, mammoApplyMode, mammoSyncScene, mammoImageToBay } from './mammo.js';
import { initUS, usApplyMode, usSyncScene, usImageToBay, usPointer } from './ultrasound.js';
import { initIV, ivApplyMode, ivSyncScene, ivPointer, ivWheel } from './iv.js';
import { initMRI, mriApplyMode, mriSyncScene } from './mri.js';
import { buildRoom, buildTubeHead, ROOM_GAP, TABLE_FLOOR, WALL_FLOOR, SEATED_FLOOR } from './room.js';
import { initDXA, dxaApplyMode, dxaSyncScene, dxaImageToBay, dxaReportToBay, dxaMirror } from './dxa.js';
import { initDxaExam, dxaExamMode } from './dxaExam.js';
import { initPasting, pastingSelect, pastingActive, pastingArmed, pastingBlocked, pastingStart, pastingRelease,
         pastingRoomChanged, pastingSync, pastingState } from './pasting.js';
// models cut from another (the foot from the lower extremity) take its measured points
applyCrops(cropData, { joints: jointData, landmarks: landmarkData, centring: centringData, palpation: palpationData });

/* ============================================================================
   MODULE 6 — SCENE3D  (Three.js POSITIONING view only; not the image)
   ============================================================================ */
let three = {};
function initScene(){
  const canvas=document.getElementById('view');
  const renderer=new THREE.WebGLRenderer({canvas,antialias:true});
  renderer.setTransparentSort(drawOrder);
  // phones: a DPR-3 canvas quadruples the fill cost for detail nobody can see at arm's
  // length in a dark room render — cap harder there than on desktop
  const coarse=matchMedia('(pointer: coarse)').matches;
  renderer.setPixelRatio(Math.min(devicePixelRatio, coarse?1.5:2));
  renderer.shadowMap.enabled=true; renderer.shadowMap.type=THREE.PCFSoftShadowMap;
  const scene=new THREE.Scene();
  scene.background=new THREE.Color(0x0a0c0f);
  scene.fog=new THREE.Fog(0x0a0c0f, 600, 2600);   // very light haze — the CT rig is large + far
  const cam=new THREE.PerspectiveCamera(42,1,1,3200);
  const amb=new THREE.AmbientLight(0x6b7785,0.9); scene.add(amb);
  const key=new THREE.DirectionalLight(0xbfe9ff,0.9); key.position.set(40,90,60); scene.add(key);
  const rim=new THREE.DirectionalLight(0x35c6d6,0.35); rim.position.set(-50,20,-40); scene.add(rim);
  // THE X-RAY ROOM GROUP. The receptor, tube, lamp and patient live in the physics frame
  // (receptor plane y=0, beam down -y, long axis +z); at the wall stand the whole group is stood
  // upright (syncScene roomFrame), so the physics never knows the room changed. Identity in
  // every other mode: they share the patient group.
  const rig=new THREE.Group(); scene.add(rig);

  // detector (bucky) at y=0 — receives the collimator light + hand shadow.
  // Matte, non-reflective top (no sheen, no grid) so the projected light field
  // and hand shadow read cleanly; the exposure area is marked by corner brackets.
  const det=new THREE.Mesh(new THREE.BoxGeometry(24,1.2,30),
    new THREE.MeshStandardMaterial({color:0x11161b,metalness:0,roughness:1}));
  // the receptor can be turned (Detector · Angle): the plate, its marks, the AEC chambers, the hang
  // arrow and the lead marker ride this group, turned about the receptor's centre (syncDetTilt)
  const detTilt=new THREE.Group(); rig.add(detTilt);
  det.position.y=-0.6; det.receiveShadow=true; detTilt.add(det);
  // white L-shaped corner markers outlining the 24x30 receptor area (x-ray only)
  const detMarks=new THREE.Group(); detTilt.add(detMarks);
  (function cornerMarkers(){
    const markMat=new THREE.MeshBasicMaterial({color:0xffffff});
    const hx=12, hz=15, arm=3.2, th=0.35, yy=0.07;
    function bracket(x,z,dx,dz){
      const a=new THREE.Mesh(new THREE.BoxGeometry(arm,0.08,th),markMat);
      a.position.set(x+dx*arm/2, yy, z);
      const b=new THREE.Mesh(new THREE.BoxGeometry(th,0.08,arm),markMat);
      b.position.set(x, yy, z+dz*arm/2);
      detMarks.add(a,b);
    }
    bracket( hx, hz,-1,-1); bracket(-hx, hz, 1,-1);
    bracket( hx,-hz,-1, 1); bracket(-hx,-hz, 1, 1);
  })();
  // AEC ionisation chambers: three outlined cells on the receptor (bucky pattern —
  // outer pair toward the head end, centre cell lower). Shown only when AEC is on;
  // selected cells fill translucent cyan. Fixed to the bucky (never scale with the plate).
  const aecGroup=new THREE.Group(); detTilt.add(aecGroup);
  const aecCellMeshes={};
  for(const [k,p] of Object.entries(AEC_CELLS)){
    const fill=new THREE.Mesh(new THREE.PlaneGeometry(AEC_W,AEC_L),
      new THREE.MeshBasicMaterial({color:0x35c6d6, transparent:true, opacity:0.16, side:THREE.DoubleSide, depthWrite:false}));
    fill.rotation.x=-Math.PI/2; fill.position.set(p.x,0.09,p.z); aecGroup.add(fill);
    const edge=new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.PlaneGeometry(AEC_W,AEC_L)),
      new THREE.LineBasicMaterial({color:0x35c6d6, transparent:true, opacity:0.9}));
    edge.rotation.x=-Math.PI/2; edge.position.set(p.x,0.1,p.z); aecGroup.add(edge);
    const lc=document.createElement('canvas'); lc.width=lc.height=64;
    const lg=lc.getContext('2d'); lg.fillStyle='#bdf3fa'; lg.font='bold 40px Arial';
    lg.textAlign='center'; lg.textBaseline='middle';
    // Turn the glyph 180 deg: a plane laid flat by rotation.x = -PI/2 presents its texture
    // to the camera upside down, so drawn as-is the letters read inverted against the
    // hang arrow. Rotating the canvas rather than the mesh keeps the label's transform
    // identical to the fill and edge it sits on.
    lg.translate(32,32); lg.rotate(Math.PI); lg.translate(-32,-32);
    lg.fillText(k.toUpperCase(),32,30);
    const lbl=new THREE.Mesh(new THREE.PlaneGeometry(1.8,1.8),
      new THREE.MeshBasicMaterial({map:new THREE.CanvasTexture(lc), transparent:true, opacity:0.9, depthWrite:false}));
    lbl.rotation.x=-Math.PI/2; lbl.position.set(p.x,0.11,p.z); aecGroup.add(lbl);
    aecCellMeshes[k]={fill,edge,lbl};
  }
  aecGroup.visible=false;

  // hang-direction arrow: a small white arrow printed on the plate pointing +z
  // (toward the fingertips) — the end the processed image is hung from.
  const detArrow=new THREE.Group();
  (function hangArrow(){
    const m=new THREE.MeshBasicMaterial({color:0xffffff});
    const shaft=new THREE.Mesh(new THREE.BoxGeometry(0.34,0.06,1.7),m);
    shaft.position.set(0,0.07,-0.85); detArrow.add(shaft);
    const head=new THREE.Mesh(new THREE.ConeGeometry(0.55,1.1,12),m);
    head.rotation.x=Math.PI/2; head.position.set(0,0.07,0.55); detArrow.add(head);
  })();
  detTilt.add(detArrow);

  // ---- COLLIMATOR LAMP -------------------------------------------------
  // A shadow-casting spotlight at the focal spot projects a "cookie" texture
  // (the rectangular aperture + crosshair wires) onto the hand AND the detector,
  // and casts the hand's shadow onto the detector — a real collimator light.
  const COOKIE_SZ=512;
  const cookieCanvas=document.createElement('canvas'); cookieCanvas.width=cookieCanvas.height=COOKIE_SZ;
  const cookieTex=new THREE.CanvasTexture(cookieCanvas);
  cookieTex.minFilter=THREE.LinearFilter; cookieTex.magFilter=THREE.LinearFilter;
  const lampAngle=0.42;                                  // cone half-angle (rad)
  const lamp=new THREE.SpotLight(0xfff1cf, 0, 420, lampAngle, 0.16, 0.0);
  lamp.map=cookieTex;
  lamp.castShadow=true;
  lamp.shadow.mapSize.set(1024,1024);
  lamp.shadow.camera.near=8; lamp.shadow.camera.far=280;
  lamp.shadow.camera.up.set(0,0,-1);                    // deterministic cookie orientation
  lamp.shadow.bias=-0.0006; lamp.shadow.normalBias=0.35;   // (a cheek the light only grazes shaded itself, in ragged triangles)
  rig.add(lamp); rig.add(lamp.target);

  // retired flat overlays (kept as hidden refs for compatibility)
  const lf={visible:false}, lfFill={visible:false,geometry:{dispose(){}}},
        lfCross={visible:false,geometry:{dispose(){}}};

  // tube head: a ceiling-suspended tube and touchscreen collimator (room.js); the column it
  // hangs from is world scenery, placed each sync from the tube's mount
  const tube=new THREE.Group();
  const collLCD=buildTubeHead(tube);
  rig.add(tube);
  const room=buildRoom(scene,{aecCells:AEC_CELLS});

  // central ray
  const crGeo=new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(),new THREE.Vector3()]);
  const cr=new THREE.Line(crGeo,new THREE.LineBasicMaterial({color:0x35c6d6,transparent:true,opacity:.4}));
  rig.add(cr);

  const beam=new THREE.Group(); scene.add(beam);         // retired (unused)
  const handGroup=new THREE.Group(); rig.add(handGroup);

  three={renderer,scene,cam,tube,cr,lf,lfFill,lfCross,beam,handGroup,det,detMarks,detArrow,detTilt,
         amb,key,rim,lamp,cookieCanvas,cookieTex,lampAngle,collLCD,aecGroup,aecCellMeshes,rig,room};
  // Observability: a same-stack render + readback for headless verification (the
  // Browser pane cannot screenshot when hidden; WebGL backbuffers do not persist).
  if (import.meta.env?.DEV) window.__view3d = { renderer, scene, cam };
  window.__snap3d = () => { renderer.render(scene, cam); return renderer.domElement.toDataURL('image/png'); };

  // camera: free orbit OR tube's-eye bird's view
  let az=0.9, el=0.85, rad=115, tx=0,ty=6,tz=0;
  three.setOrbitRad=(r)=>{ rad=r; };            // used to frame the large CT rig vs the small hand
  const ctFixedPov = () => S.mode==='ct' && (S.ct.pov==='ap' || S.ct.pov==='lat');
  function updateCamera(){
    if(ctFixedPov()){
      // Two fixed CT PoVs — both perpendicular into the bore, inside the inner rim
      // so the ring never overhangs the patient, same distance from the isocentre
      // (10.5) and same (very wide) FOV. Lat is the AP view rotated 90° about the
      // bore axis (z). They never track the patient: only the couch + table move.
      // CT bore is centred at (0, ISO_Y=6) with hole radius BORE_R=35 (see ct.js). Sit
      // just inside the inner rim so the ring frames the patient without overhanging.
      if(cam.fov!==110){ cam.fov=110; cam.updateProjectionMatrix(); }  // wide (some distortion) for the full bore
      cam.up.set(0,0,S.ct.pov==='lat' ? 1 : -1);          // from the top, the head is at the top of the frame
      if(S.ct.pov==='lat') cam.position.set(33, 6, 0);    // +x rim, looking toward -x (lateral)
      else                 cam.position.set(0, 39, 0);    // top rim, looking straight down (AP)
      cam.lookAt(0, 6, 0);
      return;
    }
    if(S.mode==='iv' && three.ivView){
      const v=three.ivView;
      if(cam.fov!==42 || cam.near!==0.2){ cam.fov=42; cam.near=0.2; cam.updateProjectionMatrix(); }
      cam.up.copy(v.up); cam.position.copy(v.pos); cam.lookAt(v.target);
      return;
    }
    if(cam.near!==1){ cam.near=1; cam.updateProjectionMatrix(); }
    if(cam.fov!==42){ cam.fov=42; cam.updateProjectionMatrix(); }
    // (both views are worked out in the physics frame and carried into the room by the rig:
    // at the wall stand that frame stands upright)
    rig.updateMatrixWorld();
    const toRoom=(x,y,z)=>new THREE.Vector3(x,y,z).applyMatrix4(rig.matrixWorld);
    if(S.mode!=='ct' && S.viewMode==='tube'){
      // look from the tube along the central ray, framed to the hand (bird's eye)
      const s=sourcePos(), t=tubeFrame().iso;            // (the bucky's frame, like the rig)
      let dx=s[0]-t[0], dy=s[1]-t[1], dz=s[2]-t[2];
      // framing distance from the receptor: 46 cm frames a hand; a thicker patient is cleared
      // (its top is about twice its centre's height) so the view is never inside the body
      const L=Math.hypot(dx,dy,dz)||1, D=Math.min(L*0.9, Math.max(46, 2*restHeight()+S.objOff.y+30));
      cam.up.set(0,0,1).applyQuaternion(rig.quaternion);   // fingertips (+z) toward top of view
      cam.position.copy(toRoom(t[0]+dx/L*D, t[1]+dy/L*D, t[2]+dz/L*D));
      cam.lookAt(toRoom(t[0],t[1],t[2]));
    } else {
      cam.up.set(0,1,0);
      // the orbit turns about the patient (the physics point above the receptor's centre),
      // shifted by the two-finger pan
      // (about a point of the ROOM, not of the rig: the rig rides with the bucky, and orbiting it
      // slid the room past the camera, the patient seeming to move instead of the tube. At the wall
      // stand the pivot rides up and down the column with the bucky, so a bucky lowered to a knee
      // or a foot is looked at, not over)
      const c=toRoom(0,6,0).sub(rig.position).add(new THREE.Vector3(tx,ty-6,tz));
      if(S.mode==='xray' && S.room==='wall') c.y+=rig.position.y;
      const cx=Math.cos(el)*Math.cos(az), cy=Math.sin(el), cz=Math.cos(el)*Math.sin(az);
      cam.position.set(c.x+cx*rad, c.y+cy*rad, c.z+cz*rad);
      cam.lookAt(c);
    }
  }
  let drag=false,lx=0,ly=0;
  // orbit is draggable when active: x-ray orbit, or CT with the Orbit perspective
  const orbitActive = () => S.mode==='ct' ? S.ct.pov==='orbit' : S.viewMode==='orbit';
  canvas.addEventListener('pointerdown',e=>{ if(S.bayContent!=='3d')return;
    // Ultrasound: grabbing the probe drags it over the skin instead of orbiting the room.
    // The probe is the only thing in that room you can pick up, so a hit on it wins.
    if(S.mode==='us' && usPointer(e,'down',cam,canvas)){ canvas.setPointerCapture(e.pointerId); return; }
    // IV: every gesture on the bay is the learner's hands (src/iv.js), never the orbit
    if(S.mode==='iv'){ ivPointer(e,'down',cam,canvas); try{ canvas.setPointerCapture(e.pointerId); }catch(_){ /* a synthetic pointer */ } return; }
    // x-ray: the lead side marker on the receptor can be picked up and moved
    if(S.mode==='xray' && sideMarkerPointer(e,'down',cam,canvas)){ canvas.setPointerCapture(e.pointerId); return; }
    // x-ray: a drag that moves the field or the anatomy (one finger; two still pinch the view)
    if(!touches.size && S.mode==='fluoro' && fluoroPointer(e,'down',cam,canvas)){ canvas.setPointerCapture(e.pointerId); return; }
    if(!touches.size && bayDragPointer(e,'down',cam,canvas)){ canvas.setPointerCapture(e.pointerId); return; }
    if(S.mode==='ct'){ if(S.ct.pov!=='orbit') return; }   // CT: only the Orbit view drags (AP/Lat are fixed)
    else if(S.viewMode!=='orbit') setCameraView('orbit');
    drag=true;lx=e.clientX;ly=e.clientY;canvas.setPointerCapture(e.pointerId);
    // a second finger turns the orbit into a pinch (zoom) and a two-finger pan
    touches.set(e.pointerId,[e.clientX,e.clientY]);
    if(touches.size===2){ pinch=pinchState(); }});
  // fingers on the canvas, for the pinch and the two-finger pan
  const touches=new Map(); let pinch=null;
  const pinchState=()=>{ const [a,b]=[...touches.values()];
    return { d:Math.hypot(a[0]-b[0],a[1]-b[1])||1, rad, mx:(a[0]+b[0])/2, my:(a[1]+b[1])/2 }; };
  canvas.addEventListener('pointermove',e=>{
    if(S.mode==='iv'){ ivPointer(e,'move',cam,canvas); return; }
    if(S.mode==='us' && usPointer(e,'move',cam,canvas)) return;
    if(S.mode==='xray' && sideMarkerPointer(e,'move',cam,canvas)) return;
    if(S.mode==='fluoro' && !drag && fluoroPointer(e,'move',cam,canvas)) return;
    if(bayDragPointer(e,'move',cam,canvas)) return;
    if(touches.has(e.pointerId)) touches.set(e.pointerId,[e.clientX,e.clientY]);
    if(pinch && touches.size===2){
      const now=pinchState();
      rad=Math.max(40,Math.min(700,pinch.rad*pinch.d/now.d));
      // the pan: the target slides with the fingers' midpoint, in the view's own plane
      const k=rad/canvas.clientHeight*0.8, dx=(now.mx-pinch.mx)*k, dy=(now.my-pinch.my)*k;
      const rx=Math.sin(az), rz=-Math.cos(az);            // the view's right, on the floor
      tx-=dx*rx; tz-=dx*rz; ty+=dy;
      pinch={...now, rad};
      return;
    }
    if(!drag)return;
    az+=(e.clientX-lx)*0.008; el+=(e.clientY-ly)*0.006;
    el=Math.max(0.12,Math.min(1.45,el)); lx=e.clientX;ly=e.clientY;});
  const endTouch=(e)=>{ touches.delete(e.pointerId); if(touches.size<2) pinch=null;
    if(touches.size===1){ const [p]=[...touches.values()]; lx=p[0]; ly=p[1]; } };
  canvas.addEventListener('pointerup',e=>{ if(S.mode==='us') usPointer(e,'up',cam,canvas);
    if(S.mode==='iv') ivPointer(e,'up',cam,canvas);
    if(S.mode==='xray') sideMarkerPointer(e,'up',cam,canvas); if(S.mode==='fluoro') fluoroPointer(e,'up',cam,canvas); bayDragPointer(e,'up',cam,canvas); endTouch(e); if(!touches.size) drag=false;});
  // a touch the browser took back (a system gesture, a call coming in) ends the drag too
  canvas.addEventListener('pointercancel',e=>{ if(S.mode==='iv') ivPointer(e,'up',cam,canvas); if(S.mode==='fluoro') fluoroPointer(e,'up',cam,canvas); bayDragPointer(e,'up',cam,canvas);
    endTouch(e); if(!touches.size) drag=false;});
  three.resetOrbitTarget=()=>{ tx=0; ty=6; tz=0; };
  three.getOrbit=()=>({ az, el, rad, t:[tx,ty,tz] });
  three.setOrbit=(o)=>{ az=o.az; el=o.el; rad=o.rad; [tx,ty,tz]=o.t; };
  // observability: set the orbit from the console (headless checks of the room)
  window.__orbit=(a,e,r,t)=>{ if(a!=null) az=a; if(e!=null) el=e; if(r!=null) rad=r; if(t){ [tx,ty,tz]=t; } };
  canvas.addEventListener('contextmenu',e=>{ if(S.mode==='iv') e.preventDefault(); });   // right-drag sets the needle's angle
  canvas.addEventListener('wheel',e=>{ if(S.mode==='iv'){ ivWheel(e); return; }
    if(!orbitActive())return;
    e.preventDefault();rad=Math.max(40,Math.min(700,rad+e.deltaY*0.25));},{passive:false});

  let prevW=0, prevH=0;
  function resize(){
    const w=canvas.clientWidth, h=canvas.clientHeight;
    if(w && h && (w!==prevW || h!==prevH)){
      prevW=w; prevH=h;
      renderer.setSize(w,h,false); cam.aspect=w/h; cam.updateProjectionMatrix();
    }
  }
  // mirror the #view drawing buffer into the small DR monitor (#film). Must run in
  // the same tick as render() to read the WebGL buffer.
  const blitToFilm=()=>{
    const film=document.getElementById('film'); if(!film) return;
    if(film.width!==canvas.width || film.height!==canvas.height){ film.width=canvas.width; film.height=canvas.height; }
    film.getContext('2d').drawImage(canvas,0,0);
  };
  const povCam=new THREE.PerspectiveCamera(132,1,1,1000);   // dedicated CT PoV camera for the monitor
  let feedN=0;
  // from the top the head is at the top, as someone at the keys on the side of the gantry sees it
  const povFrom=(v)=>{ povCam.aspect=cam.aspect; povCam.fov=110; povCam.up.set(0,0,v==='lat' ? 1 : -1);
    if(v==='lat') povCam.position.set(33,6,0); else povCam.position.set(0,39,0);
    povCam.lookAt(0,6,0); povCam.updateProjectionMatrix(); };
  (function loop(){
    // Mobile pager: when the bay page is hidden there is nothing to draw INTO — except
    // during a CT scout/table-move, whose monitor mirror reads this very framebuffer.
    if(document.body.classList.contains('mobile')
       && !document.querySelector('.bay.mpage-on') && !document.documentElement.classList.contains('tut-pic')   // (pinned over the page by a tutorial)
       && !(S.mode==='ct' && (S.ct.liveView || S.ct.moveBlit))){
      requestAnimationFrame(loop); return;
    }
    resize(); updateCamera();
    // the console's live picture: the tube's view, drawn first so that the bay's own view stays on the canvas
    if(S.mode==='ct' && S.ct.feed && ++feedN%(S.ct.feed.slow?20:2)===0){ const F=S.ct.feed, c=F.cv, h=canvas.height, w=Math.min(canvas.width,h);
      povFrom(F.view); renderer.render(scene,povCam); c.getContext('2d').drawImage(canvas,(canvas.width-w)/2,(h-w)/2,w,w,0,0,c.width,c.height); }
    renderer.render(scene,cam);
    if(S.mode==='ct' && S.ct.liveView){
      blitToFilm();                    // scout build: mirror whatever CT PoV is active
    } else if(S.mode==='ct' && S.ct.moveBlit){
      // table move: mirror the axis' PoV into the monitor, independent of the bay
      // camera (so the bay can be watched in orbit at the same time).
      povFrom(S.ct.moveBlit);
      renderer.render(scene,povCam); blitToFilm();
      renderer.render(scene,cam);      // restore the bay view for display
    }
    requestAnimationFrame(loop);
  })();
}

/* Voxel model registry: every folder in public/models/. The `id` is BOTH the folder
   name and the file basename (…/<id>/<id>.model.json) and the model name sent to the
   Python backend, so keep them in sync with the build output.
   scoutKv/scoutMa are the default CT scout technique; xrayKv the default x-ray kV
   (thin extremities need far less than a thick torso). */
const VOXEL_MODELS = {
  hand:            { title:'Hand',                  scoutKv:80,  scoutMa:40,  xrayKv:55  },
  chest:           { title:'Chest',                 scoutKv:120, scoutMa:120, xrayKv:120 },
  skull:           { title:'Skull',                 scoutKv:120, scoutMa:150, xrayKv:80  },
  headneck:        { title:'Head & neck',           scoutKv:120, scoutMa:150, xrayKv:110 },
  chestabdopelvis: { title:'Chest / abdo / pelvis', scoutKv:120, scoutMa:200, xrayKv:120 },
  upperextremity:  { title:'Upper extremity',       scoutKv:70,  scoutMa:50,  xrayKv:60  },
  lowerextremity:  { title:'Lower extremity',       scoutKv:85,  scoutMa:90,  xrayKv:75  },
  foot:            { title:'Foot',                  scoutKv:80,  scoutMa:50,  xrayKv:60  },
  wholebody:       { title:'Whole body',            scoutKv:120, scoutMa:250, xrayKv:110 },
  // an 11-year-old, skull to feet (services/compute/app/build_pediatric.py): a child's body needs
  // less of everything — lower kV, a third of an adult trunk's scout mAs
  pediatric:       { title:'Pediatric (child, 11 y)', scoutKv:100, scoutMa:80, xrayKv:75  },
  metalphantom:    { title:'Metal Test Phantom',    scoutKv:120, scoutMa:200, xrayKv:120 },
  // QC tools, not anatomy: a lead bar-pattern gauge for measuring limiting spatial
  // resolution in lp/mm. Shot at low kV / high mAs like real resolution QC, so the
  // lead-to-air contrast is maximal and the bars are not lost in mottle.
  linepair:        { title:'Line-pair test pattern', scoutKv:80, scoutMa:100, xrayKv:60 },
  // The mammography subject (docs/mammography.md): a 0.4 mm procedural phantom with a
  // BI-RADS c fibroglandular mix and seeded findings. Listed here so the other rooms
  // can image it too; the mammography mode force-loads it.
  breast:          { title:'Breast · 0.4 mm',        scoutKv:80,  scoutMa:40,  xrayKv:28  },
  breastdense:     { title:'Breast · dense (d)',     scoutKv:80,  scoutMa:40,  xrayKv:28  },
  acrphantom:      { title:'Mammo QC Phantom',       scoutKv:80,  scoutMa:40,  xrayKv:28  },
};

/* Prepare a freshly loaded display mesh so it lights + shadows like the hand: the
   exported GLB carries PBR defaults (metalness 1), no shadow flags and NO normals
   (GLTFLoader falls back to flat shading, which breaks the spot-light cookie
   projection — the light field floods the whole mesh unmasked). */
function prepVoxelMesh(grp, translucent){
  grp.traverse(o=>{ if(o.isMesh){ o.castShadow=true; o.receiveShadow=true;
    if(!o.geometry.attributes.normal) o.geometry.computeVertexNormals();
    // phantom shell/fill (acrylic, water) render see-through so the interior rods show;
    // the lead rods stay solid + metallic and draw on top of the translucent fill
    const clear = translucent && /acrylic|water/i.test(o.name);
    const metal = translucent && /lead|metal/i.test(o.name);
    const ms=Array.isArray(o.material)?o.material:[o.material];
    for(const m of ms){ if(m){ m.metalness=0; m.roughness=0.95; m.flatShading=false;
      if(clear){ m.transparent=true; m.depthWrite=false; m.opacity=/water/i.test(o.name)?0.22:0.16; m.side=THREE.DoubleSide; o.castShadow=false; o.renderOrder=1; }
      else if(metal){ m.transparent=false; m.opacity=1; m.metalness=0.85; m.roughness=0.35; m.color.setHex(0x8a9099); o.renderOrder=2; }
      m.needsUpdate=true; } } } });
}

/* Switch the scan subject to any voxel model. Models (material volume + display mesh)
   are fetched on first use and cached; the meshes all live in handGroup so the CT
   positioning offsets apply to every subject the same way. */
/* LATEST REQUEST WINS. Loads are async and finish in network order, not request order, so two
   overlapping requests used to race: pick the chest and then the hand, and if the chest's
   40 MB landed last it took over, leaving the dropdown, the scene and the physics on
   different patients. Every call takes a ticket; a load that finishes behind a newer ticket
   is still cached, but it does not become the subject. */
let subjectReq=0;
/* Say a model did not load, over the room, with a retry: a fetch that fails outright is the server
   or the connection (the dev server stopped, a dropped network), not the model. */
function loadFailed(title, err, retry){
  const box=$('loadErr'); if(!box) return;
  const net=(err instanceof TypeError) || /failed to fetch|networkerror|load failed/i.test(err?.message||'');
  $('loadErrMsg').textContent=`${title} did not load: `
    +(net ? 'the server did not answer. Check the connection (or that the app is still running), then retry.' : (err?.message||'unknown error')+'.');
  box.hidden=false;
  $('loadErrRetry').onclick=()=>{ box.hidden=true; retry(); };
  $('loadErrClose').onclick=()=>{ box.hidden=true; };
}
/* A subject's files, read once: asked for again while they are still coming (entering the x-ray room asks
   for the hand twice), the second request waits for the first. Two copies used to go into the scene, and
   the one the app had lost track of stayed on show inside every patient chosen after it. */
const subjectLoads={};
function loadSubject(sub){
  return subjectLoads[sub] || (subjectLoads[sub]=readSubject(sub).finally(()=>{ delete subjectLoads[sub]; }));
}
async function readSubject(sub){
  const vm=await loadVoxelModel(import.meta.env.BASE_URL+'models/'+sub, sub);
  // the arm's chest-wall slab is solid where the source had lung (core/thoraxFill.js)
  if(sub==='upperextremity' && vm.data) fillThoraxLung({ data:vm.data, dims:vm.dims, spacingMM:vm.spacingMM });
  await loadJointFields(sub);
  S.voxelCache[sub]=vm;
  if(vm.meshUrl){
    // Display meshes live in one wrapper so the CT/x-ray transforms treat the subject
    // as a single object: the material-shaded mesh plus, when the model ships one, a
    // photo-textured SKIN. Only one child is visible at a time (see applyPhotoSkin).
    const grp=await loadModelUrl(vm.meshUrl);
    prepVoxelMesh(grp, sub==='metalphantom');
    grp.userData.role='plain';
    const wrap=new THREE.Group(); wrap.add(grp);
    if(vm.skinUrl){
      try{
        const sk=await loadModelUrl(vm.skinUrl);
        prepSkinMesh(sk); sk.userData.role='skin'; wrap.add(sk);
      }catch(e){ console.warn(sub+' skin mesh failed to load',e); }
    }
    wrap.visible=false; three.handGroup.add(wrap); three.voxelMeshes[sub]=wrap;
    applyPhotoSkin();
  }
  return vm;
}
async function setSubject(sub){
  const req=++subjectReq;
  const le=$('loadErr'); if(le) le.hidden=true;
  const sel=$('subjectSel'); const hint=$('subjectHint');
  S.voxelCache=S.voxelCache||{}; three.voxelMeshes=three.voxelMeshes||{};
  const showActive=(id)=>{ for(const k in three.voxelMeshes) three.voxelMeshes[k].visible=(k===id);
                           three.chestGroup=three.voxelMeshes[id]||null; };
  const cfg=VOXEL_MODELS[sub];
  if(!cfg){ console.warn('unknown subject',sub); return; }
  let vm=S.voxelCache[sub];
  if(!vm){
    // Metered phones: say what a subject costs before pulling it. Approximate volume sizes
    // (MB) for everything over the ~20 MB default hand; only asked once per subject per
    // session, and only when the browser reports a constrained connection.
    if(document.body.classList.contains('mobile')){
      const MB={chest:40, wholebody:30, headneck:16, skull:42, lowerextremity:43, upperextremity:38, pediatric:62};
      const conn=navigator.connection;
      const slow=conn && (conn.saveData || /2g|3g/.test(conn.effectiveType||''));
      if(MB[sub] && slow && !(S.warnedSize=S.warnedSize||new Set()).has(sub)){
        S.warnedSize.add(sub);
        if(!confirm(`${cfg.title} is a ~${MB[sub]} MB download and your connection looks `
          +`metered or slow. Load it anyway?`)){ if(sel) sel.value=S.subject; return; }
      }
    }
    if(hint) hint.textContent='Loading '+cfg.title+'…';
    S.subjectLoading=true;   // guards CT START/exposure until the swap completes
    try{
      vm=await loadSubject(sub);
    }catch(err){ console.error(sub+' load failed',err); if(hint) hint.textContent='Load failed: '+err.message;
      if(sel) sel.value=S.subject; if(req===subjectReq) loadFailed(cfg.title, err, ()=>{ if(sel) sel.value=sub; setSubject(sub); });
      return; }
    finally{ if(req===subjectReq) S.subjectLoading=false; }
  }
  if(req!==subjectReq) return;          // a newer request has been made: this one is only cached
  if(patho && patho.vm!==vm) clearPathology();   // the last patient's lesion goes with them
  S.voxelModel=vm; S.subject=sub;
  syncBoneViewUI();                     // (bones only carries over to the next model that has bone)
  if(S.boneView) ensureBoneMesh(sub).then(()=>{ if(S.subject===sub){ applyPhotoSkin(); syncScene(); } });
  // Phones: one material volume resident at a time. A desktop keeps every subject it has
  // touched (instant switching); a phone that did that would hold hundreds of MB of
  // Uint8Arrays and get killed by the OS. Re-downloading on switch-back is the cheaper
  // failure. Session-saved editor models are never evicted — they cannot be re-fetched.
  if(document.body.classList.contains('mobile')){
    for(const k of Object.keys(S.voxelCache||{})){
      if(k!==sub && !(S.customKeys&&S.customKeys.has(k))) delete S.voxelCache[k];
    }
  }
  const ext=vm.extentMM;
  // scan field of view scales to the model (mediolateral × AP extent) so it fits
  S.ct.scoutFovMM=Math.round(Math.max(ext[0], ext[1])+70);
  // default the scan to cover the WHOLE anatomy, pre-isocentred at the superior end
  // (scan runs superior→inferior). Tall models (whole body) need a longer scout.
  // whole scout: the model rests centred at the crosshair (table 0 = model centre), so the
  // scan range must be CENTRED on it — scanStart = −len/2 — to image the whole model
  // (positions [−len/2 … +len/2]). scanStart=0 would only cover the inferior half + air.
  S.ct.scanLen=Math.round(ext[2]); S.ct.scanStart=-Math.round(ext[2]/2); S.ct.protocol='whole';
  S.ct.patient.x=0; S.ct.patient.z=0; S.ct.isoZ=(ext[2]/2)/10;
  S.ct.isocentred=false; S.ct.tablePos=0; S.ct.tableY=0;   // require the zero button before scanning
  S.ct.scoutKv=cfg.scoutKv; S.ct.scoutMa=cfg.scoutMa;
  S.ct.scoutTech=[{kv:cfg.scoutKv,ma:cfg.scoutMa},{kv:cfg.scoutKv,ma:cfg.scoutMa}];
  // default x-ray kV to the model (thin extremities need far less than a torso)
  if(cfg.xrayKv){ S.kv=cfg.xrayKv; const kvEl=$('kv'); if(kvEl) kvEl.value=S.kv; refreshReadouts(); }
  // backend-only models (large, no volume in the browser) MUST use the Python engine
  applyBackendOnly(!!vm.backendOnly);
  resetStudyState();
  showActive(sub);
  if(hint) hint.textContent=vm.header.name+' · '+vm.dims.join('×')+' @ '+vm.spacingMM[0]+'mm';
  if(sel) sel.value=sub;
  syncScene();
  /* Announce it. A subject can now arrive without anyone touching the dropdown — on first
     entry to a room, or from a room that picks its own patient — and a room that prepares
     per-subject state (fluoro's pulse workers) has to hear about it either way. Fired only
     once the volume is in place and the scene has been synced around it. */
  S.lastDose=null; S.doseLog=[]; updateDoseReadout();   // a new patient starts a new dose record
  S.joints={}; renderJointUI();                         // and with their joints straight
  syncLegRotUI();
  S.lastMarker=null;
  window.dispatchEvent(new CustomEvent('radsim:subject', { detail: { subject: sub } }));
}
/* Everything an injected study leaves behind on the model. A study belongs to one patient
   on one machine, so it survives neither a change of subject nor a change of modality: the
   arclength volume and the vessel set are solved against the old geometry, and the bolus
   itself is a fact about the last ten minutes in the last room. Clearing it here is what
   lets every downstream consumer assume the phantom it gets is the plain model — DXA in
   particular, whose two-material solve would otherwise read a leftover aortic bolus as
   mineral and quietly inflate the BMD. */
function resetStudyState(){
  S.contrast.timeline=null; S.contrast.sVol=null; S.contrast.sVolFor=null;
  S.contrast.lut=null; S.contrast.lutT=null; S.contrast.on=false; S.contrast.static=false;
  S.barium.timeline=null; S.barium.giVol=null; S.barium.giVolFor=null;
  S.barium.lut=null; S.barium.lutT=null; S.barium.on=false;
  if($('ctrstPanel')) ctrstApply();
  // The GI geometry is solved against the model too, so drop it and re-evaluate whether
  // the subject can carry barium at all.
  S.barium.gi=null; S.barium.study=null; S.barium.running=false;
  if($('giPanel')) giApply();
}

/* Load the current subject if nothing is loaded yet. Called on entry to the rooms that image
   whatever subject is selected (x-ray, CT, fluoro, the editor); the others choose their own. */
function ensureSubject(){
  if(!S.voxelModel && !S.subjectLoading) setSubject(S.subject||'hand');
}

/* Photo-textured display skin. Purely cosmetic: the attenuation always comes from the
   voxel material volume, so switching this never changes an image. Keeps the textured
   map and gives it skin-like shading (matte, no metalness). */
function prepSkinMesh(grp){
  grp.traverse(o=>{ if(o.isMesh){
    o.castShadow=true; o.receiveShadow=true;
    if(!o.geometry.attributes.normal) o.geometry.computeVertexNormals();
    const vc=!!o.geometry.attributes.color;   // photo colour is baked per-vertex
    const ms=Array.isArray(o.material)?o.material:[o.material];
    for(const m of ms){ if(!m) continue;
      m.metalness=0; m.roughness=0.72; m.transparent=false; m.opacity=1;
      if(vc){ m.vertexColors=true; m.color.setRGB(1,1,1); }
      m.side=THREE.FrontSide; m.needsUpdate=true; }
  } });
}
/* Show either the photographic skin or the material-shaded mesh for every loaded subject.
   Models without a skin mesh always show the plain one. */
/* BONES ONLY. The room can show the skeleton alone, to see where the bones are while positioning.
   It is the bone of the volume the film is traced through (build_bone_mesh.py: cut from the
   material volume, in the frame of every other mesh of the model), it sits in the same group as the
   skin, so it is where the skin is, and it bends by the volume's own rigid rule for bone
   (bendVoxelMesh: forwardBone). Display only: nothing is hidden from the image. Fetched the first
   time it is asked for, per model. */
async function ensureBoneMesh(sub){
  const vm=S.voxelCache?.[sub], wrap=three.voxelMeshes?.[sub];
  if(!vm?.boneUrl || !wrap || wrap.userData.bone) return !!wrap?.userData.bone;
  if(wrap.userData.boneLoading) return wrap.userData.boneLoading;
  wrap.userData.boneLoading=loadModelUrl(vm.boneUrl).then(grp=>{
    grp.traverse(o=>{ if(!o.isMesh) return;
      o.castShadow=true; o.receiveShadow=true; o.userData.bone=true;
      if(!o.geometry.attributes.normal) o.geometry.computeVertexNormals();
      const ms=Array.isArray(o.material)?o.material:[o.material];
      for(const m of ms){ if(!m) continue; const metal=/metal/i.test(o.name);
        m.vertexColors=!!o.geometry.attributes.color; m.color.setRGB(1,1,1);
        m.metalness=metal?0.8:0; m.roughness=metal?0.35:0.6; m.transparent=false; m.opacity=1; m.side=THREE.FrontSide; m.needsUpdate=true; }
    });
    grp.userData.role='bone'; grp.visible=false; wrap.add(grp); wrap.userData.bone=grp;
    return true;
  }).catch(err=>{ console.warn(sub+' bone mesh failed to load', err); return false; })
    .finally(()=>{ wrap.userData.boneLoading=null; });
  return wrap.userData.boneLoading;
}
function syncBoneViewUI(){
  const cb=$('boneView'); if(!cb) return;
  const has=!!S.voxelModel?.boneUrl;
  cb.disabled=!has; cb.checked=!!S.boneView && has;
  $('boneViewRow')?.classList.toggle('off', !has);
}
async function setBoneView(on){
  S.boneView=!!on; syncBoneViewUI();
  if(S.boneView) await ensureBoneMesh(S.subject);
  applyPhotoSkin(); syncScene();
}
function applyPhotoSkin(){
  // The photo-textured skin is simply the default whenever the model ships one — there is
  // no toggle. It is display only; the physics always reads the voxel volume. Every body model
  // ships one (the hand photo-coloured, the rest from services/compute/app/build_skin.py); the
  // phantoms and editor models show the material-shaded mesh.
  for(const k in (three.voxelMeshes||{})){
    const wrap=three.voxelMeshes[k]; if(!wrap||!wrap.children) continue;
    const hasSkin=wrap.children.some(c=>c.userData&&c.userData.role==='skin');
    const bones=S.boneView && wrap.children.some(c=>c.userData&&c.userData.role==='bone');
    wrap.children.forEach(c=>{ const r=c.userData&&c.userData.role; if(!r) return;
      c.visible = bones ? r==='bone' : r === (hasSkin?'skin':'plain'); });
  }
}

/* ---- custom (Model Editor) subjects: session-saved models become selectable under
   View Options exactly like the preset models. The editor hands over a ready voxel-model
   object (same shape loadVoxelModel returns) + a display mesh in raw volume mm axes, so
   setSubject's cache-hit path and applyVoxelMeshTransform work unchanged. ---- */
function registerCustomSubject(key, title, vm, meshGroup){
  VOXEL_MODELS[key]={ title, scoutKv:100, scoutMa:100, xrayKv:80 };
  (S.customKeys=S.customKeys||new Set()).add(key);   // exempt from the mobile cache eviction
  S.voxelCache=S.voxelCache||{}; three.voxelMeshes=three.voxelMeshes||{};
  S.voxelCache[key]=vm;
  if(meshGroup){ meshGroup.visible=false; three.handGroup.add(meshGroup); three.voxelMeshes[key]=meshGroup;
                 applyPhotoSkin(); }   // editor models have no skin: keeps the plain mesh shown
  const sel=$('subjectSel'); if(!sel) return;
  let opt=sel.querySelector('option[value="'+key+'"]');
  if(!opt){ opt=document.createElement('option'); opt.value=key; sel.appendChild(opt); }
  opt.textContent='Custom: '+title;
}
function unregisterCustomSubject(key){
  if(S.subject===key) setSubject('hand');
  delete VOXEL_MODELS[key];
  if(S.voxelCache) delete S.voxelCache[key];
  const m=three.voxelMeshes&&three.voxelMeshes[key];
  if(m){ three.handGroup.remove(m); m.traverse(o=>{ if(o.isMesh){ o.geometry.dispose(); o.material.dispose(); } }); delete three.voxelMeshes[key]; }
  $('subjectSel')?.querySelector('option[value="'+key+'"]')?.remove();
}

/* Position + orient the chest display mesh so it matches the VoxelPhantom (same axis
   flips) and is scaled from mm to world units. The mesh is a child of handGroup, so
   handGroup's translation (CT patient offset) then places it at the isocentre. */
function applyVoxelMeshTransform(grp){
  const f=voxelFlips(), s=0.1;   // mm -> world (1 unit = 10 mm)
  grp.scale.set(s*(f[0]?-1:1), s*(f[1]?-1:1), s*(f[2]?-1:1));
  grp.position.set(0,0,0); grp.rotation.set(0,0,0);
}

/* ---- JOINTS (core/jointPose.js, data/joints.json from tools/measure_joints.py) ----------------
   The limb models can be bent at their joints: the wrist deviated or flexed, the elbow and knee
   flexed, the ankle dorsi- or plantarflexed. One map moves everything — the voxel volume the
   x-ray traces (resampled, cached per pose), the mesh in the room, and every landmark — so the
   film, the room and the Trainer's marking agree. Projection only, like the leg rotation: CT,
   fluoroscopy and the other rooms scan the patient as the volume has them, and the mesh
   straightens there. */
const chainCache={};
/* A FIELD joint (the neck) carries its weights in a grid beside the model (fieldData, loaded with
   the subject by loadJointFields); until the grid is in, the joint is not offered. A joint's RIDER
   (the knee's patella) has a grid too; until it is in, the joint bends without it. A field's OUTER
   grid (the hips': the leg's side of the body round the joint's own) is the field's: both or neither. */
const fieldData={};
async function loadJointFields(subject){
  const js=jointData[subject]; if(!js) return;
  for(const f of Object.values(js).flatMap(j=>[j.field?.file, j.field?.outer?.file, j.rider?.file])){
    const k=subject+'/'+f;
    if(!f || fieldData[k]) continue;
    try {
      const r=await fetch(import.meta.env.BASE_URL+'models/'+k);
      if(r.ok){ fieldData[k]=new Uint8Array(await r.arrayBuffer()); delete chainCache[subject]; }
    } catch { /* the joint stays unoffered (a rider: the joint bends without it) */ }
  }
}
function jointChain(subject){
  if(chainCache[subject]!==undefined) return chainCache[subject];
  const js=jointData[subject];
  if(!js){ chainCache[subject]=null; return null; }
  // proximal first, as joints.json lists them
  const got=(F)=>!F || fieldData[subject+'/'+F.file];
  const ch=Object.values(js).filter(j=>got(j.field) && got(j.field?.outer)).map(j=>({ ...j,
    ...(j.field ? { field: { ...j.field, data: fieldData[subject+'/'+j.field.file],
      ...(j.field.outer ? { outer: { ...j.field.outer, data: fieldData[subject+'/'+j.field.outer.file] } } : {}) } } : {}),
    ...(j.rider ? { rider: { ...j.rider, data: fieldData[subject+'/'+j.rider.file] || null } } : {}),
    motions: j.motions.map(m=>({ ...m, axis: axisToward(m.from || j.distal, m.toward) })) }));
  return chainCache[subject]=ch.length ? ch : null;
}
// the rooms that bend the patient: the x-ray room and fluoroscopy (which images the same
// posed volume in its pulse workers: fluoro.js syncPose)
const JOINT_MODES=new Set(['xray','fluoro']);
function jointsActive(){
  const ch=jointChain(S.subject);
  return JOINT_MODES.has(S.mode) && ch && anyBent(ch, S.joints) ? ch : null;
}
// a rest-frame point (landmark, required anatomy, palpation) where the bent patient has it
function poseLoc(p){ const ch=jointsActive(); return ch ? forwardChain(p, ch, S.joints) : p; }
/* THE POSED VOLUME. Resampling a limb into a bent pose is seconds of work at 1 mm (the leg, 42 M
   voxels: 2.6 s), and on the page it froze the room while a slider rested. It is made in a worker
   (core/poseWorker.js) and kept per pose, the last few of them: the sliders move in 5 degree
   stations, so going back to a pose is instant. An exposure waits for its pose
   (ensureJointVolume); only without a worker is it made here, as before.

   THE POOL. Several workers share a pose (core/poseWorker.js): its output slices are cut into
   POSE_CHUNKS chunks a worker, handed out as each worker comes free, put together here, and one
   worker smooths the crooks. The chunks are fine because the work is not even: a knee's crease
   costs most, within a few cm of the joint — at 3 chunks a worker one chunk held it and took 0.9 s
   while the others idled. The joint chain (the neck's 0.8 MB of weights with it) goes to each
   worker once a pose. Each worker holds its own copy of the model — no SharedArrayBuffer, which needs headers
   GitHub Pages cannot send — so a phone gets two workers and a desktop up to six (measured on 16
   threads: 4 workers took a 90 degree knee from 2.4 s to 0.95 s, 8 to 0.70 s; six copies of the
   42 MB leg is the line drawn). A worker that fails is dropped; with none the pose is made here. */
const POSE_KEEP = 3, POSE_CHUNKS = 16;
let posePool=null, poseSeq=0;
const poseWaits=new Map();                            // id -> { res, w }
const lowMemory = () => document.body.classList.contains('mobile') || IOS || (navigator.deviceMemory||8) <= 4;
function posers(){
  if(posePool) return posePool;
  posePool=[];
  const n=Math.max(1, Math.min(lowMemory() ? 2 : 6, (navigator.hardwareConcurrency||4) - 1));
  for(let i=0;i<n;i++){
    let w;
    try { w=new Worker(new URL('./core/poseWorker.js', import.meta.url), { type:'module' }); } catch { break; }
    w.onmessage=(e)=>{ const f=poseWaits.get(e.data.id); if(f){ poseWaits.delete(e.data.id); f.res(e.data); } };
    w.onerror=()=>{
      const k=posePool.indexOf(w); if(k>=0) posePool.splice(k, 1);
      for(const [id, f] of poseWaits) if(f.w===w){ poseWaits.delete(id); f.res({ error:'worker' }); }
    };
    posePool.push(w);
  }
  return posePool;
}
// one message to one worker, answered
function askPoser(w, msg, transfer=[]){
  return new Promise(res=>{ const id=++poseSeq; poseWaits.set(id, { res, w }); w.postMessage({ ...msg, id }, transfer); });
}
/* A pose from the pool: { data, dims, pad, box } or { error }. In stages, each over the pool side
   by side (core/poseWorker.js):
     the plan's pass: each worker samples its range of input slices; the extents are merged here;
       each marks the cells its moved samples land in; one worker ORs and grows them. Every worker
       then builds its plan from that (it used to make the whole plan itself: ~0.15 s each);
     the rows: chunks of output slices, handed out as workers come free;
     the fold: in slabs of the crooks' slices, with their halo (one worker did it all: ~0.15 s);
     the riders (the patella), set down by one worker.
   The volume is the same, voxel for voxel, as one worker posing it whole. */
async function posePooled(pool, base, vm){
  if(pool.length===1) return askPoser(pool[0], { ...base, type:'pose' });
  const n=pool.length, nz=vm.dims[2], { chain, ...rest }=base;
  const ranges=pool.map((_, i)=>[Math.floor(i*nz/n), Math.floor((i+1)*nz/n)]);
  const err=(rs)=>rs.find(r=>r.error);
  const samples=await Promise.all(pool.map((w, i)=>askPoser(w, { ...base, type:'sample', k0:ranges[i][0], k1:ranges[i][1] })));
  if(err(samples)) return err(samples);
  const S=mergeSample(samples.map(r=>r.sample));
  const occs=await Promise.all(pool.map((w, i)=>askPoser(w, { ...rest, chain, type:'occ', S, k0:ranges[i][0], k1:ranges[i][1] })));
  if(err(occs)) return err(occs);
  const parts=occs.map(r=>r.occ);
  const g=await askPoser(pool[0], { key:base.key, type:'grow', S, parts }, parts.map(o=>o.buffer));
  if(g.error) return g;
  const pre={ ...S, occ:g.occ };
  // a worker's first message of the pose carries the chain and the shared pass; later ones not
  const planKey=JSON.stringify([base.key, base.flips, base.angles]);   // (a new model resets a worker's plan)
  const ask=(w, msg, tr=[])=>{
    const first=w._planFor!==planKey; w._planFor=planKey;
    return askPoser(w, { ...rest, ...(first ? { chain, pre } : {}), ...msg }, tr);
  };
  const m=n*POSE_CHUNKS;
  let next=0, out=null, dims=null, pad=null, box=null, failed=null;
  await Promise.all(pool.map(async (w)=>{
    while(next<m && !failed){
      const c=next++;
      const r=await ask(w, { type:'chunk', c, m });
      if(r.error){ failed=r; w._planFor=null; return; }
      if(!out){ dims=r.dims; pad=r.pad; box=r.box; out=new Uint8Array(dims[0]*dims[1]*dims[2]); }
      out.set(r.data, r.k0*dims[0]*dims[1]);
    }
  }));
  if(failed) return failed;
  // the fold, in slabs: each reads its halo from the unfolded volume, writes only its own slices
  const sp=vm.spacingMM.map(v=>v/10), span=foldSpan(dims, base.flips, sp, chain, base.angles), sl=dims[0]*dims[1];
  if(span){
    const k0s=pool.map((_, i)=>span[0]+Math.floor(i*(span[1]+1-span[0])/n));
    const done=await Promise.all(pool.map((w, i)=>{
      const k0=k0s[i], k1=i+1<n ? k0s[i+1] : span[1]+1;
      const rr=k1>k0 ? foldRange(dims, base.flips, sp, chain, base.angles, k0, k1) : null;
      if(!rr) return null;
      const data=out.slice(rr[0]*sl, rr[1]*sl);
      return ask(w, { type:'foldslab', data, base:rr[0], k0, k1 }, [data.buffer]).then(r=>({ r, k0, k1, base:rr[0] }));
    }));
    for(const d of done){
      if(!d) continue;
      if(d.r.error) return d.r;
      out.set(d.r.data.subarray((d.k0-d.base)*sl, (d.k1-d.base)*sl), d.k0*sl);
    }
  }
  const f=await ask(pool[0], { type:'ride', data:out }, [out.buffer]);
  return f.error ? f : { data:f.data, dims, pad, box };
}
function poseCache(vm){ return vm._jcache || (vm._jcache=new Map()); }
/* A pose's key: every motion's angle as it is applied (unset = the model's own). It was the
   joints object as written, so one pose reached two ways — a protocol's { knee.flex: 25 }, the
   Trainer's ideal with every motion named — was posed twice, seconds each. */
function poseKey(ch, angles){ return ch.flatMap(j=>j.motions.map(m=>motionAngle(angles, m))).join(','); }
/* ...and by size: a posed leg is the 1 mm volume padded to hold the bent part, 114 MB with the
   knee at 25 degrees and 163 MB at 45, so three of them were half a gigabyte, too much for a
   phone. The newest is always kept. A phone is the mobile layout, a device that says it has 4 GB
   or less (Chromium only), or any iPhone or iPad: Safari says nothing of its memory, kills a tab
   well short of the device's, and an iPad held landscape gets the desktop layout. */
const IOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform==='MacIntel' && navigator.maxTouchPoints>1);
const poseBudget = () => lowMemory() ? 160e6 : 480e6;
function keepPose(vm, key, posed){
  const c=poseCache(vm); c.delete(key); c.set(key, posed);
  const bytes=()=>{ let n=0; for(const v of c.values()) n+=v.data.length; return n; };
  while(c.size>POSE_KEEP || (c.size>1 && bytes()>poseBudget())) c.delete(c.keys().next().value);
}
/* Pose the volume for these angles (the room's own, by default) in the worker, and wait for it.
   Called ahead of need too — when a protocol, a Trainer view or its ideal sets the joints — so
   the exposure finds the pose made. */
async function ensureJointVolume(vm, angles=S.joints){
  const ch=jointChain(S.subject);
  if(!JOINT_MODES.has(S.mode) || !ch || !anyBent(ch, angles) || !vm?.data) return;
  const key=poseKey(ch, angles);
  if(poseCache(vm).has(key)) return;
  const pool=posers(); if(!pool.length) return;       // jointPosedVolume poses it here instead
  vm._jpending=vm._jpending||new Map();
  if(!vm._jpending.has(key)){
    const mk=vm.url||S.subject;
    // each worker holds one model: send this one where another (or none) is held
    for(const w of pool) if(w._modelKey!==mk){ w.postMessage({ type:'model', key:mk, dims:vm.dims, spacingMM:vm.spacingMM, data:vm.data }); w._modelKey=mk; w._planFor=null; }
    vm._jpending.set(key, posePooled(pool, { key:mk, flips:voxelFlips(), chain:ch, angles:{ ...angles } }, vm)
      .then(r=>{ vm._jpending.delete(key); if(r.data) keepPose(vm, key, { data:r.data, dims:r.dims, pad:r.pad, box:r.box }); }));
  }
  await vm._jpending.get(key);
}
function jointPosedVolume(vm){
  const ch=jointsActive(); if(!ch || !vm.data) return null;
  const key=poseKey(ch, S.joints);
  // (fluoroscopy never poses here: its dose traces build a phantom every pulse, and seconds of
  // posing on the main thread would stall the screening; it takes the worker's pose when made)
  if(!poseCache(vm).has(key)){ if(S.mode==='fluoro') return null; keepPose(vm, key, poseVolume(vm, voxelFlips(), ch, S.joints)); }
  return poseCache(vm).get(key);
}
/* ---- PATHOLOGY (core/pathology.js) ------------------------------------------------------------
   The Protocol Trainer's patient may have a fracture, an effusion, a stone: it is stamped into the
   loaded volume (vm.data) for the films and taken out again, exactly, afterwards. Everything made
   FROM vm.data has to go with it, or a film would show the patient as they were: the posed volumes
   (the joint pose cache, the leg rotation's femurs and their pose), the pose workers' copies of
   the model, and the skin the patient is rested on the receptor by. A pose still being made in a
   worker was made from the volume as it was, so it is waited for first and only then thrown away
   with the rest: let it land after, and an unstamped pose would sit in the cache.
   One lesion at a time; a new one takes the last one out first. It belongs to the x-ray room and
   to one patient, so a change of either takes it out. */
let patho=null;                                    // { vm, id, opts, undo }
let pathoChain=Promise.resolve();
// the x-ray room's flips for a subject (voxelFlips() as it is in the x-ray room, whatever the mode)
function xrayFlips(sub){ const f=[true,true,false]; if(ROLLED_180.has(sub)){ f[0]=!f[0]; f[1]=!f[1]; } return f; }
async function settlePoses(vm){
  while(vm?._jpending?.size) await Promise.all([...vm._jpending.values()]);
}
function dropDerived(vm){
  vm._jcache=null; vm._posed=null; vm._femurs=null;
  for(const w of (posePool||[])){ w._modelKey=null; w._planFor=null; }
  if(restFor===vm) restFor=null;
}
// queued, so a set and a clear asked for together run in the order asked
const pathoQueue=(fn)=>(pathoChain=pathoChain.then(fn, fn));
async function takeOutPathology(){
  if(!patho) return;
  const { vm, undo }=patho;
  await settlePoses(vm);
  undoPathology(vm, undo); dropDerived(vm);
  patho=null;
}
function setPathology(id, opts={}){
  return pathoQueue(async ()=>{
    const P=PATHOLOGY[id];
    if(!P) throw new Error(`unknown pathology: ${id}`);
    const vm=S.voxelModel;
    if(!vm?.data || S.subject!==P.subject) throw new Error(`${id} is drawn on ${P.subject}; the subject is ${S.subject}`);
    await takeOutPathology();
    if(P.available===false && !opts.force) return { id, available:false, why:P.why };
    await settlePoses(vm);
    const ctx=makeCtx(S.subject, vm, { landmarks:landmarkData[S.subject]||{}, centring:centringData[S.subject]||{},
      joints:jointData[S.subject]||{}, flips:xrayFlips(S.subject) });
    const undo=stampPathology(vm, id, ctx, opts);
    dropDerived(vm);
    patho={ vm, id, opts:{ ...opts }, undo };
    return { id, available:true, ms:Math.round(undo.ms), voxels:undo.idx.length, info:undo.info };
  });
}
function clearPathology(){ return pathoQueue(takeOutPathology); }
window.radsimPathology={
  set:setPathology, clear:clearPathology,
  list:()=>Object.entries(PATHOLOGY).map(([id, p])=>({ id, subject:p.subject, label:p.label, available:p.available!==false, ...(p.why ? { why:p.why } : {}) })),
  current:()=>patho ? { id:patho.id, opts:{ ...patho.opts }, subject:S.subject, voxels:patho.undo.idx.length, ms:Math.round(patho.undo.ms) } : null,
};
/* REST ON THE TABLE. A patient lies on the receptor whichever way they are turned. The model
   used to stand at half its unrotated depth, so a lateral, an oblique or a tilt sank part of it
   below the receptor plane, where the tracer stops counting: a lateral lost its dependent side,
   and a foot tilted to lay its sole flat vanished from the film. The lowest point of the skin,
   as the patient is now (turned, joints bent), is set on the receptor; the height slider lifts
   from there. The skin is sampled once per subject on a 0.5 cm grid (its surface cells only). */
let restPts=null, restFor=null, restKey='', restY=0;
function skinSample(vm){
  const [nx,ny,nz]=vm.dims, sp=vm.spacingMM.map(v=>v/10), d=vm.data;
  // 0.5 cm cells, but never coarser than the object along an axis: the line-pair gauge is 16
  // voxels (0.8 mm) thick, a 100-voxel step saw one face only, and it was sunk below the
  // receptor where the tracer stops (the film came out blank)
  const st=sp.map((v,a)=>Math.max(1,Math.min(Math.round(0.5/v), [nx,ny,nz][a]-1)));
  const gx=Math.ceil(nx/st[0]), gy=Math.ceil(ny/st[1]), gz=Math.ceil(nz/st[2]);
  const occ=new Uint8Array(gx*gy*gz);
  for(let c=0;c<gz;c++) for(let b=0;b<gy;b++) for(let a=0;a<gx;a++)
    if(d[(c*st[2]*ny + b*st[1])*nx + a*st[0]]) occ[(c*gy+b)*gx+a]=1;
  const f=voxelFlips().map(v=>v?-1:1), out=[];
  const at=(a,b,c)=>a>=0&&b>=0&&c>=0&&a<gx&&b<gy&&c<gz&&occ[(c*gy+b)*gx+a];
  for(let c=0;c<gz;c++) for(let b=0;b<gy;b++) for(let a=0;a<gx;a++){
    if(!at(a,b,c)) continue;
    if(at(a-1,b,c)&&at(a+1,b,c)&&at(a,b-1,c)&&at(a,b+1,c)&&at(a,b,c-1)&&at(a,b,c+1)) continue;
    out.push(f[0]*(a*st[0]-(nx-1)/2)*sp[0], f[1]*(b*st[1]-(ny-1)/2)*sp[1], f[2]*(c*st[2]-(nz-1)/2)*sp[2]);
  }
  return Float32Array.from(out);
}
/* The patient's centre above the receptor: resting on whatever surface the room puts over it
   (the tabletop, the wall stand's cover: ROOM_GAP, real object-to-image distance), plus the
   lift slider. Every consumer (the physics, the scene, the trainer) reads it from here. */
function receptorGap(){ return S.mode==='xray' ? (ROOM_GAP[S.room]||0) : 0; }
/* STANDING AT THE WALL. A patient at the wall stand stands on the floor: the part of them that
   is lowest (a foot, for a leg or a whole body) is on it, and where the model is only part of a
   body it is at the height that part has on a standing adult (a 170 cm one: the femoral heads 90 cm
   up, T7 127, C4 147, the nasion 160, the elbow of a hanging arm 105). The patient does not go up
   and down to the receptor: the bucky rides the column to the anatomy, with the tube (S.tubeZ,
   which the bucky follows). Only the body models stand; a phantom or a hand at the wall is placed
   by hand, as before. */
const STAND={ lowerextremity:{ floor:true }, foot:{ floor:true }, pediatric:{ floor:true }, wholebody:{ floor:true },
  chestabdopelvis:{ lm:'femoralHeadR', h:90 }, chest:{ lm:'T7', h:127 }, headneck:{ lm:'C4', h:147 },
  skull:{ lm:'nasion', h:160 }, upperextremity:{ lm:'elbowJoint', h:105 } };
// the tube's (and the bucky's) travel up and down the wall stand: the receptor centre from 25 to
// 180 cm above the floor
const WALL_TUBE=[WALL_FLOOR+25, 50];
const clampWallTube=(z)=>Math.max(WALL_TUBE[0], Math.min(WALL_TUBE[1], z));
function standing(){ return S.mode==='xray' && S.room==='wall' && !!STAND[S.subject] && !!S.voxelModel; }
let standKey='', standZ=0;
function wallStandZ(){
  const st=STAND[S.subject], vm=S.voxelModel, ch=jointsActive();
  const key=S.subject+'|'+JSON.stringify(S.objRot)+(ch?JSON.stringify(S.joints):'');
  if(key===standKey) return standZ;
  const R=objMat();
  let z=S.objOff.z;
  if(st.floor){
    if(!vm.data) return z;
    if(restFor!==vm){ restPts=skinSample(vm); restFor=vm; restKey=''; }
    const cc=ch ? compileChain(ch, S.joints) : null;
    let lo=Infinity;
    for(let i=0;i<restPts.length;i+=3){
      const q=cc ? forwardCompiled([restPts[i],restPts[i+1],restPts[i+2]], cc) : [restPts[i],restPts[i+1],restPts[i+2]];
      const h=R[6]*q[0]+R[7]*q[1]+R[8]*q[2];
      if(h<lo) lo=h;
    }
    if(Number.isFinite(lo)) z=WALL_FLOOR-lo;
  } else {
    const rest=landmarkLocal(S.subject, st.lm);
    if(rest){ const w=applyMat3(R, poseLoc(rest)); z=WALL_FLOOR+st.h-w[2]; }
  }
  standKey=key; standZ=z;
  return z;
}
function restHeight(){ return restHeightOnReceptor() + receptorGap(); }
function restHeightOnReceptor(){
  const vm=S.voxelModel;
  if(!vm) return 5;
  if(!vm.data) return (vm.extentMM[1]/2)/10;             // backend-only: no volume in the browser
  if(restFor!==vm){ restPts=skinSample(vm); restFor=vm; restKey=''; }
  const ch=jointsActive();
  const key=JSON.stringify(S.objRot)+restYaw()+(ch?JSON.stringify(S.joints):'');
  if(key===restKey) return restY;
  const R=objMat(); let lo=Infinity;
  const cc=ch ? compileChain(ch, S.joints) : null;      // once, not once per point
  for(let i=0;i<restPts.length;i+=3){
    const p=cc ? forwardCompiled([restPts[i],restPts[i+1],restPts[i+2]], cc) : [restPts[i],restPts[i+1],restPts[i+2]];
    const y=R[3]*p[0]+R[4]*p[1]+R[5]*p[2];
    if(y<lo) lo=y;
  }
  restKey=key; restY=Number.isFinite(lo) ? -lo : (vm.extentMM[1]/2)/10;
  return restY;
}
/* The mesh bends with the same map: its vertices are the volume frame in mm, the rest frame is
   that flipped and in cm. The rest positions are kept, so straightening restores them exactly.
   Only the meshes on show are bent (each remembers the pose it has), the chain is compiled once
   per pose, not once per vertex, and the normals, the dearest part, are redone once the joint has
   rested: while it moves the shading lags a frame or two, which no one sees. */
let normalsTimer=null, normalsDue=new Set();
const BONE_IN=0.07;          // cm: most of a 1 mm voxel, past the blur's half a voxel
function bendVoxelMesh(){
  const wrap=three.chestGroup; if(!wrap) return;
  const ch=jointsActive();
  const key=ch ? S.subject+JSON.stringify(S.joints) : '';
  const f=voxelFlips().map(b=>b?-1:1);
  const cc=ch ? compileChain(ch, S.joints) : null;
  wrap.traverse(o=>{
    if(!o.isMesh || !o.geometry?.attributes?.position) return;
    for(let x=o; x && x!==wrap; x=x.parent) if(!x.visible) return;   // only what is on show (the skin, or the bone)
    const g=o.geometry, pos=g.attributes.position;
    if((g.userData.bentKey||'')===key) return;
    const bone=!!o.userData.bone;
    if(!g.userData.rest){
      if(!cc) return;
      g.userData.rest=Float32Array.from(pos.array);
      if(bone){ if(!g.attributes.normal) g.computeVertexNormals(); g.userData.restN=Float32Array.from(g.attributes.normal.array); }
    }
    g.userData.bentKey=key;
    const rest=g.userData.rest, a=pos.array, N=g.userData.restN;
    // where a bone vertex's digit share is read: BONE_IN cm inside the bone it bounds (on the surface
    // the share blends into the joint space beside it, and a metacarpal head's rim went with the finger)
    const at=(v)=>{ const i=3*v, p=[f[0]*rest[i]/10, f[1]*rest[i+1]/10, f[2]*rest[i+2]/10];
      return N ? [p, [p[0]-BONE_IN*f[0]*N[i], p[1]-BONE_IN*f[1]*N[i+1], p[2]-BONE_IN*f[2]*N[i+2]]] : [p, p]; };
    // bone: rigid on each side of a joint, as the volume moves it (the skin's crease map would bend
    // a condyle across the joint); the skin: taut over a bend, folded inside it
    if(!cc){ a.set(rest); }
    else for(let i=0;i<a.length;i+=3){
      const [p, pin]=at(i/3);
      const q=bone ? forwardBone(p, cc, pin) : forwardSkin(p, cc);
      a[i]=f[0]*q[0]*10; a[i+1]=f[1]*q[1]*10; a[i+2]=f[2]*q[2]*10;
    }
    if(bone && g.index){
      // a triangle with corners on two rigid pieces would stretch across the bent joint: left out
      // while it is bent (the bone surfaces either side of a joint space never share one)
      if(!g.userData.restIndex) g.userData.restIndex=g.index.array.slice();
      const I=g.userData.restIndex;
      if(!cc) g.index.array.set(I);
      else {
        const side=new Int32Array(rest.length/3);
        for(let v=0;v<side.length;v++){ const [p, pin]=at(v); side[v]=boneSide(p, cc, pin); }
        const out=g.index.array;
        for(let t=0;t<I.length;t+=3){
          const A=I[t], B=I[t+1], C=I[t+2], keep=side[A]===side[B] && side[B]===side[C];
          out[t]=A; out[t+1]=keep?B:A; out[t+2]=keep?C:A;      // a dropped one collapses to a point
        }
      }
      g.index.needsUpdate=true;
    }
    pos.needsUpdate=true; g.computeBoundingSphere(); normalsDue.add(g);
  });
  if(normalsDue.size){
    clearTimeout(normalsTimer);
    normalsTimer=setTimeout(()=>{ for(const g of normalsDue) g.computeVertexNormals(); normalsDue.clear(); }, 150);
  }
}
/* A joint slider's input: the angle is taken at once, the room redrawn at most once a frame, and
   the volume posed (in the worker) once the slider rests. The sliders move in 5 degree stations:
   every view's window for a joint is 10 degrees or wider, and fewer poses mean each is cached. */
const JOINT_STEP = 5;
let jointFrame=0;
function jointMoved(){
  if(!jointFrame) jointFrame=requestAnimationFrame(()=>{ jointFrame=0; resetPrep?.(); syncScene(); });
  prepareJointVolume();
}
/* The sandbox's joint sliders, one per motion the current subject has. A hand's digits curl, one
   slider a digit (its joints' motions share the key, m.curl): five upright sliders under the rest,
   numbered as the digits are (1 the thumb), in 10 % stations: extension at the top (-20 %), the
   hand as scanned a station below it (0, ticked), a fist at the bottom (100 %). */
const CURL_STEP = 10;
function renderJointUI(){
  const host=$('jointRows'); if(!host) return;
  const ch=jointChain(S.subject);
  if(!ch){ host.innerHTML=''; return; }
  const curls=[...new Map(ch.flatMap(j=>j.motions.filter(m=>m.curl).map(m=>[m.key, m]))).values()];
  host.innerHTML=ch.map(j=>j.motions.filter(m=>!m.curl).map(m=>{
    const v=Math.round(S.joints[m.key] ?? motionDefault(m));   // anatomical: the joint's default (else the model as scanned) when unset
    return `<div class="row" style="margin-top:8px"><div class="rl">${j.label} <small>${m.label.toLowerCase()} (${m.neg} &minus; / ${m.pos} +)</small></div>`
      +`<div class="valchip" id="jv_${m.key.replace('.','_')}">${v}°</div></div>`
      +`<input type="range" class="jointSl" data-key="${m.key}" data-unit="°" min="${m.range[0]}" max="${m.range[1]}" step="${JOINT_STEP}" value="${v}">`;
  }).join('')).join('')
    +(curls.length ? `<div class="row" style="margin-top:10px"><div class="rl">Fingers <small>${curls[0].label.toLowerCase()} (${curls[0].neg} &minus; / ${curls[0].pos} +)</small></div></div>`
      +`<datalist id="curlZero"><option value="0"></option></datalist>`
      +`<div style="display:flex;justify-content:space-around;margin-top:4px">`+curls.map(m=>{
        const k=m.key, v=Math.round(S.joints[k] ?? 0), n=k.split('.')[1];
        return `<div style="display:flex;flex-direction:column;align-items:center;gap:4px">`
          +`<div class="valchip" id="jv_${k.replace('.','_')}" style="min-width:0">${v}%</div>`
          +`<input type="range" class="jointSl" data-key="${k}" data-unit="%" min="${m.range[0]}" max="${m.range[1]}" step="${CURL_STEP}" value="${v}" `
          +`list="curlZero" title="Digit ${n}: ${m.range[0]}% extension to ${m.range[1]}% flexion, 0 as scanned" style="writing-mode:vertical-lr;width:auto;height:104px">`
          +`<div class="rl" style="text-align:center">${n}</div></div>`;
      }).join('')+`</div>` : '');
  host.querySelectorAll('.jointSl').forEach(el=>el.addEventListener('input',()=>{
    S.joints[el.dataset.key]=+el.value;
    const t=$('jv_'+el.dataset.key.replace('.','_')); if(t) t.textContent=el.value+el.dataset.unit;
    if(legMotions().some(m=>m.key===el.dataset.key)) syncLegRotUI();   // (the Legs slider shows the hips' turn)
    jointMoved();
  }));
}
/* Pose the volume (in the worker) once the slider has rested, so the exposure finds it ready. */
let jointPrepTimer=null;
function prepareJointVolume(){
  clearTimeout(jointPrepTimer);
  jointPrepTimer=setTimeout(()=>{ if(S.voxelModel) ensureJointVolume(S.voxelModel); }, 250);
}

/* X-ray detector receptor size + orientation. The 3D receptor (modelled 24x30) scales
   to the effective W×H; computeRadiograph reads S.detW/detH + the native matrix. */
function applyDet(){
  const port=S.detOrient==='portrait';
  S.detW = port?S.detBaseW:S.detBaseH;
  S.detH = port?S.detBaseH:S.detBaseW;
  let [nx,ny]=RES_MAP[S.resolution]||RES_MAP.std;
  // the tiers are 4:5, near enough the 25x30 and 35x43 receptors; a square 43x43 takes a square
  // matrix (the long side's count both ways), or its pixels would be a quarter taller than wide
  if(S.detBaseW===S.detBaseH) nx=ny;
  if(!port){ const t=nx; nx=ny; ny=t; }
  S.detNx=nx; S.detNy=ny;
  const dv=$('detSizeV'); if(dv) dv.textContent=S.detW+'×'+S.detH+' cm';
  const rv=$('resV'); if(rv) rv.textContent=nx+'×'+ny;
  // full-resolution (Low/Std/High) ray-casting is heavy — show the compute warning
  const rw=$('resWarn'); if(rw) rw.style.display = (S.resolution==='quick') ? 'none' : '';
  // a square receptor has no orientation: the choice is off while the 43x43 is in
  const sq=S.detBaseW===S.detBaseH, os=$('detOrientSeg');
  if(os)[...os.children].forEach(b=>{ b.classList.toggle('on',b.dataset.orient===S.detOrient); b.disabled=sq;
    b.title=sq ? 'A square receptor has no orientation' : ''; });
  // the light field can open to the full detector: cap the collimation sliders at the receptor size
  const cx=$('collX'), cz=$('collZ');
  if(cx){ cx.max=S.detW; if(S.collX>S.detW){ S.collX=S.detW; cx.value=S.detW; } }
  if(cz){ cz.max=S.detH; if(S.collZ>S.detH){ S.collZ=S.detH; cz.value=S.detH; } }
  updateGeomReadouts?.();
  updateDetector();
}
function updateDetector(){
  if(!three.det) return;
  const sx=S.detW/24, sz=S.detH/30;
  three.det.scale.set(sx,1,sz);
  if(three.detMarks) three.detMarks.scale.set(sx,1,sz);
  // hang arrow rides the +z edge of the receptor (unscaled, so it stays an arrow)
  if(three.detArrow) three.detArrow.position.set(-9*sx, 0, 12.6*sz);
}
function setDetSize(w,h){
  // two receptors: 25x30 and 43x43 (a chart's 35x43 takes the large one). The 25x30 is a free
  // plate: the bucky set-ups (table, wall stand, seated) hold the 43x43
  if(Math.max(w,h)>30 || !freeDetector()){ w=43; h=43; }
  S.detBaseW=Math.min(w,h); S.detBaseH=Math.max(w,h);
  const seg=$('detSizeSeg'); if(seg)[...seg.children].forEach(b=>b.classList.toggle('on', +b.dataset.w===w));
  applyDet();
}
function setDetOrient(o){ S.detOrient=o; applyDet(); }
let pasteLocked=false;                // a pasting study holds the 43x43 (pasteLock)
const freeDetector=()=>S.room==='detector' && !pasteLocked;
// the 25x30 is offered only where it can go: on the free detector, with no pasting study in
function syncDetSizeUI(){
  if(!freeDetector() && S.detBaseW!==43) setDetSize(43,43);
  document.querySelectorAll('#detSizeSeg button').forEach(b=>{
    const off=!freeDetector() && +b.dataset.w!==43;
    b.disabled=off; b.title=off ? '25×30: the free detector only (the bucky holds the 43×43)' : '';
  });
}

/* ============================================================================
   STATE + WIRING
   ============================================================================ */
const S = {
  // oid is DERIVED, not set: it is the air gap under the object, i.e. the height offset.
  // It used to be a stepper that changed only this number — the geometry never moved, so
  // magnification never changed, which is what "OID is broken" meant.
  room:'detector',             // the x-ray set-up: 'table' | 'wall' | 'detector' (room.js, setRoom)
  spread:0.45, sid:100, oid:0, tubeZ:0, tubeX:0, angLM:0, angCC:0,
  objRot:{x:0,y:0,z:0},        // generic object rotate/tilt (deg) — applies to any subject
  objOff:{x:0,z:0,y:0},        // x-ray object offset (cm): x cross / z long axis / y lift off the receptor
  legRot:0,                    // both legs turned about the femoral heads, deg (+ internal) — core/limbPose.js
  legLift:null,                // 'L' | 'R': that leg raised out of a cross-table beam (core/limbPose.js raiseLeg)
  boneView:false,              // the room shows the bones alone (display only: the image is the whole patient)
  joints:{},                   // bent joints of the current subject, deg by motion key — core/jointPose.js
  collX:15, collZ:19, kv:55, mas:2.0, ma:100, prepped:false, exposing:false, hasImage:false,
  lastSignal:null, nx:0, ny:0, mask:null, win:100, lev:0, eiTarget:250, showHist:true,
  lastDose:null, doseLog:[],          // patient dose per exposure, this subject (core/patientDose.js)
  aecOn:false, aecCells:{l:false,c:true,r:false}, aecResult:null,  // AEC: cells + achieved mAs of the last exposure
  lut:lutData.luts.linear, protocol:null,          // display LUT (sigmoid) + selected APR protocol
  showCurve:true, autoRescale:true, rescale:null,  // LUT-curve visibility; DR auto-rescale + active VOI window
  detailEnh:false, _proc:null,                     // DR detail (edge) enhancement, off by default + its cached tone map
  imgHistory:[], histIdx:-1, activeSubject:'hand', imgMeta:null,   // last-10 image review strip
  viewMode:'orbit', bayContent:'3d', lfOn:true, imgRot:0, flipH:false, flipV:false,
  curve:null, curveManual:false,                   // response-curve handles; null = follow the image
  resolution:'quick', gridOn:false, gridRatio:12, gridFocus:115, handView:'soft',   // grids: 8:1 or 12:1, focused at 115 or 180 cm
  collRot:0,                   // the collimator turned about the central ray, deg (+ clockwise, seen from the tube)
  bucky:{x:0,z:0},             // where the bucky (the receptor) is, in the table / wall set-ups: it follows the tube
  dragMode:'orbit',            // what a drag in the x-ray room does: 'orbit' | 'field' | 'anatomy' (bayDragPointer)
  scatter:1,                   // scatter dial, 1 = the calibrated physical model

  detBaseW:43, detBaseH:43,    // detector size (cm, short × long): 25x30 small (free detector only) / 43x43 large
  detOrient:'portrait',        // portrait (long axis vertical) / landscape
  detCC:0, detLM:0,            // the detector turned, deg, in the central ray's senses (detFrame): ceph/caud, lat/med
  detW:43, detH:43,            // effective receptor W×H (derived from size + orientation)
  detNx:320, detNy:400,        // detector native pixel matrix (true ray-cast resolution; quick default)
  // ---- subject / phantom: the analytic hand, or a voxel model (e.g. the chest) ----
  subject:'hand',              // 'hand' | 'chest'
  voxelModel:null,             // loaded voxel model (dims/spacing/data/legend/makePhantom)
  // Contrast (docs/contrast-simulation.md). `timeline` is the solved haemodynamics for the
  // current injector settings; `scanTime` is when the acquisition happens relative to the
  // start of the injection, which is the single most consequential number in a CTA.
  contrast:{ on:false, timeline:null, sVol:null, scanTime:25,
             params:{ volume_ml:100, rate_ml_s:4.0, conc_mgi_ml:350, delay_s:0, saline_ml:40,
                      volume2_ml:0, rate2_ml_s:2.0,
                      saline_rate_ml_s:4.0, cardiac_output_l_min:5.0, blood_volume_ml:5000,
                      vessel_scale:1.0, perfusion_scale:1.0, site:'basilic' },
             lut:null, lutT:null, busy:false, error:null,
             // injector transport: t0 = when START was pressed, latched = the elapsed time
             // frozen at the moment an image was actually acquired
             run:{ t0:null, latched:null, timer:null },
             // true when the timeline came from the model's shipped preset rather than a
             // live solve — the protocol is then fixed and the controls are locked
             static:false,
             },
  // Barium studies. `studyTime` is seconds since the agent was given, and is the analogue of
  // the injector clock: for a swallow it is seconds, for a follow-through it is minutes.
  barium:{ on:false, timeline:null, giVol:null, giVolFor:null, studyTime:60,
           lut:null, lutT:null, busy:false, error:null, static:false,
           // live study (core/giSolve.js): the clock advances it and the pose is read from
           // the rotate/tilt sliders, so turning the patient moves the agent from that moment
           gi:null, study:null, running:false, speed:10, lastTick:0,
           route:'oral', volumeMl:150, concPct:100, erect:false,
           // double contrast: gas volume in mL (0 = single contrast) and its own LUT
           gasMl:0, gasLut:null },
  // ---- fluoroscopy (docs/fluoroscopy.md): the OEK C-arm and its pulse loop ----
  fluoro:{ machine:'oek', pps:15, kv:70, ma:2.0, pedal:false, lih:false,
           beamS:0, pulses:0, dropped:0, msAvg:0, orbital:0, tilt:0,
           // column motions: lift raises the C (cm), extend slides the boom (cm),
           // wig-wag swivels it about the column axis (deg) — all move the isocentre
           // and long rolls the cart along the table (cm, + toward the head); tower: the workstation's place
           lift:0, ext:0, wig:0, long:0, tower:[55,-165],
           // Phase B: ABC curve parameter, collimator iris (fraction), mag mode, dose
           abc:true, q:0.35, iris:1.0, mag:0, akMGy:0, dapUGym2:0,
           // staff and skin (core/staffDose.js): tube over the table, where the operator
           // stands, what lead they wear, and the doses those choices buy
           over:false, opSide:0, opDist:60,      // opSide 0: at the C-arm's controls (fluoro.js operatorAt)
           prot:{ apron:true, collar:true, glasses:false, ceiling:false, skirt:false },
           staff:{ eyes:0, thyroid:0, trunk:0, gonads:0, legs:0, neckBare:0 }, skinMGy:0,
           // Phase C: motion clocks (phases accumulated here; the worker is stateless)
           hold:false, still:true, hr:72, brPhase:0, cardPhase:0, periT:0, swallowAt:0,
           // electronic image orientation (display-space): accumulated rotation, flips,
           // and the pending rotation being dialled in for the NEXT run (the triangle)
           dispRot:0, flipH:false, flipV:false, pendRot:0, invert:false,
           // The OEK control panel (docs/fluoroscopy.md §Console). Collimation is two
           // devices, not one: a circular IRIS and a rotatable pair of parallel SHUTTERS,
           // both in the beam and both saving dose. Brightness/contrast are display-side.
           shut:1.0, shutRot:0, bright:0, cont:1.0,
           lowDose:false,        // half the dose rate, and it looks like it
           alarm:false,               // the five-minute beam-on alarm every fluoro has
           saved:[], dirOpen:false,   // the Image Directory: saved frames and loops
           ws:false, ws2:'ref',       // second screen: WORKSTATION swaps live/reference
           motions:[], fixedSeed:null },
  // ---- mammography (docs/mammography.md): technique, compression, view ----
  mammo:{ tf:'momo', kv:28, mas:60, aec:true,
          comp:1.0,            // compression factor: paddle height / uncompressed height
          view:'cc', agdMGy:0, fixedSeed:null,
          phantom:'breast',    // 'breast' (c) | 'breastdense' (d) | 'acrphantom' (QC)
          mag:false,           // magnification stand: subject raised, x1.8 spot view
          caseId:'demo' },     // reading case: findings are injected, not baked
  // ---- bone densitometry (docs/bmd.md): two energies, one areal density ----
  dxa:{ region:'spine',      // 'spine' | 'hipL' | 'hipR'
        loss:0,              // fractional mineral loss applied to the skeleton, 0..0.4
        // T compares against a young adult of the same SEX, which is why the reference
        // has to be chosen rather than averaged; Z compares against the patient's own age
        sex:'f', age:62, weight:70,
        showRois:true, editRois:false,   // the green scored map, and whether it can be dragged
        // Where the operator has driven the arm. headZ is the scanning head's centre along
        // the couch (cm, + toward the head end); crossX slides only the laser's centring
        // mark across the table, because the head is wide enough to cover the full width
        // and does not itself travel left or right.
        headZ:0, crossX:0,
        // the foot brace: a densitometer femur is scanned with the leg turned in, which lays
        // the femoral neck flat on the table (core/limbPose.js). 0 = the leg as CT left it.
        legRot:20,
        scans:[] },          // serial acquisitions, for the % change comparison
  // ---- ultrasound (docs/ultrasound.md): the probe, the beam and the display ----
  us:{ probe:'curvi',        // 'curvi' (3-5 MHz sector) | 'linear' (7-12 MHz)
       freq:3.5, depth:16, focus:8, gain:0, tgc:1.0, range:55,
       // The default seat is the right upper quadrant, and it was chosen by surveying
       // the volume rather than by eye: this fan crosses ~1550 samples of liver and
       // ~580 of gallbladder, so the reference organ and a fluid-filled structure are
       // both in frame — which is the view that teaches enhancement.
       px:0.80, pz:0.537,    // probe seat, as a fraction of the volume's x and z (0.44 before the CAP's thighs)
       rot:0, tilt:0,        // scan plane: 0 = transverse, 90 = sagittal; tilt rocks it
       // TGC: six per-depth gain offsets in dB, near (0) to far (5). They ADD to the
       // machine's baseline ramp, so centred is a uniform image and pushing them apart
       // is the banded one every sonographer has seen on a colleague's screen.
       tgcBands:[0,0,0,0,0,0],
       // The patient is not a still life: the same derived motion fluoro uses (diaphragm,
       // heart, gut) warps what the beam echoes off. M-mode is the display that measures
       // it — one line against time — and mLine is where that line cuts the fan.
       motion:true, hr:72, hold:false, disp:'b', mLine:0.5,
       // Colour Doppler: the box, and the PRF that sets how fast a flow can be before
       // the phase wraps and the jet comes back the wrong colour.
       dop:false, prf:3000, dopY:0.42, dopH:0.4, dopW:0.5,
       // ...steered (linear only), placed across the fan, and processed: colour gain is a
       // power threshold, the wall filter a high-pass in Hz, the baseline slides the window,
       // and write priority (% grey) keeps colour off echogenic tissue
       dopX:0.5, steer:0, cGain:0, cWall:100, cBase:0, cInv:false, cPri:60,
       // Spectral (PW) Doppler — disp 'pw': the gate (line, depth cm, length mm), the
       // angle-correction cursor (deg), and the trace's PRF, baseline, filter, gain, sweep (s)
       pwLine:0.5, pwDepth:8, pwGate:3, pwAngle:60, pwPrf:4000, pwBase:0, pwWall:100, pwGain:0,
       pwSweep:4, pwInv:false,
       // Doppler audio: the spectrum played, toward in one ear and away in the other
       pwAudio:false, pwVol:60,
       live:true },
  // ---- compute engine: in-browser JS, or the Python GPU backend (voxel subjects) ----
  xrayBackend:'local',         // 'local' | 'python' — x-ray projection engine
  computeInfo:null,            // /health result when the Python backend is reachable
  // ---- CT mode ----
  mode:'xray',                 // 'xray' | 'ct'
  ct:{
    scanSound:'ctScan',        // CT scan-exposure sound: 'buzz' (classic) | 'ctExposureS1' (scanner S1) | 'ctScan' (scanner S2, made in audio/ctSounds.js, default)
    sliceThk:5,                // mm (station selector over discrete values)
    imgPerRotation:1,          // images reconstructed per gantry rotation
    pitch:1.0,                 // table travel per rotation / total collimation
    rotSpeed:0.5,              // seconds per gantry rotation
    scanLen:300,               // mm scout/scan length (top→bottom of the scout)
    scanStart:0,               // mm; table position (landmark-relative) of the scout's superior edge — set by the protocol
    protocol:'whole',          // selected CT protocol id (sets scanStart/scanLen + isocentre landmark)
    scanType:'helical',        // scout planner: 'helical' (topograms) | 'axial' (wide cone, 16 cm at the landmark) — see ct.js
    scoutFovMM:180,            // scout/scan field of view (mm) — adapts to the subject (hand 180 / chest ~460)
    scoutKv:80,                // scout topogram technique (kV) — default source
    scoutMa:20,                // scout topogram technique (mA)
    // per-plane scout technique: index 0 = AP (scan plane 0°), 1 = Lateral (90°)
    scoutTech:[{kv:80,ma:20},{kv:80,ma:20}],
    tablePos:0,                // mm; signed: +I (inferior) / -S (superior); isocentre zeroes it
    isoZ:0,                    // patient z recorded when the isocentre was set
    isocentred:false,
    phase:'idle',              // idle | scout | planning | moving | scanning | done
    patient:{x:0, z:0},        // patient/couch offset from the gantry isocentre
    tableY:0,                  // table height (mm); 0 = patient centred at the isocentre
    patientY:6,                // patient world-y for the current table height (set by ct.js)
    // Physics-simulation features (each adds recon cost). Default OFF (fast quick preview);
    // selecting the Realistic detector turns them all ON. fullRecon:false keeps the fast live
    // preview as the result (real-time). Toggled under Simulation settings.
    // quantum noise is on by default now that it is calibrated (~12 HU in a default abdomen)
    features:{ beamHardening:false, coneBeam:false, focalBlur:false, quantumNoise:true, fullRecon:false },
    pov:'ap',                  // CT camera perspective: 'ap' (top) | 'lat' (90° around the bore)
    liveView:false,            // true while a scout build mirrors tube-POV into #film
    scoutsReady:false,         // true once scouts exist -> shown in the bay Image view
    // ---- Phase 4: scan groups (up to 4 planned scans). Each has its own box
    // (normalized scout coords; per-group top/bot AP↔LAT cylinder lock) + params.
    // Canonical acquisition fields per group: detRows, beamColl (= rows × detector
    // element), pitch, sliceThk (reconstructed helical thickness). Table speed and the
    // detector element are derived (see ct.js). Defaults: 16 × 0.625 = 10 mm collimation.
    groups:[
      { on:true,  vis:true, box:{ top:0.10, bot:0.90, apL:0.28, apR:0.72, latL:0.28, latR:0.72 }, kv:120, ma:295, sliceThk:5,    detRows:16, beamColl:10, pitch:0.938, rotSpeed:0.5, interval:5,    tilt:0, delay:0 },
      { on:false, vis:true, box:{ top:0.14, bot:0.50, apL:0.36, apR:0.64, latL:0.36, latR:0.64 }, kv:120, ma:295, sliceThk:2.5,  detRows:16, beamColl:10, pitch:0.938, rotSpeed:0.5, interval:2.5,  tilt:0, delay:0 },
      { on:false, vis:true, box:{ top:0.55, bot:0.86, apL:0.36, apR:0.64, latL:0.36, latR:0.64 }, kv:120, ma:295, sliceThk:1.25, detRows:16, beamColl:10, pitch:0.938, rotSpeed:0.5, interval:1.25, tilt:0, delay:0 },
      { on:false, vis:true, box:{ top:0.30, bot:0.70, apL:0.40, apR:0.60, latL:0.40, latR:0.60 }, kv:120, ma:295, sliceThk:5,    detRows:16, beamColl:10, pitch:0.938, rotSpeed:0.5, interval:5,    tilt:0, delay:0 },
    ],
    activeGroup:0,             // the group currently being edited (drives the reposition plan)
    activeRecon:-1,            // selected recon within the active group (-1 = none; hides scan lines when >=0)
    plan:{ targetX:0, targetY:0, committedX:0, committedY:0 },   // required vs applied table move (mm)
    moveBlit:null,             // 'ap'|'lat'|null: mirror this PoV into the monitor during a table move
    // ---- Phase 5/6: scan execution, reconstruction + image storage ----
    storage:[],                // stored reconstructed scans (oldest first); each = {id,label,ts,params,gridN,fovMM,muWater,slices:[{d,mu}]}
    autoDelete:true,           // auto-delete oldest scans past the cap so memory doesn't grow without bound
    storeCap:4,                // keep at most this many scan groups' worth of data when autoDelete is on
    nextScanId:1,              // running id for stored scans
    shots:[], nextShotId:1,    // bolus tracking: the slice each scan was triggered from, with its curve
    viewer:{ scanId:null, shot:null, slice:0, wl:60, ww:800 },   // cross-sectional (axial) viewer state (HU window/level)
    backend:'local',           // 'local' | 'python' — CT reconstruction engine
    // Vendor workflow: 'electrons' = off-centre DFOV by freely dragging the recon box (table never
    // moves A/P–L/R after scout); 'cannon' = box locked to isocentre + reposition chevrons that
    // physically move the table to place the SFOV. Set under Interface options.
    vendor:'electrons',
    iface:'radsim',            // 'radsim' (this app's own planner) | 'vendor' (the scanner console, ctConsole.js)
    detMode:'quick',           // 'quick' (128-ch preview) | 'realistic' (fixed 0.625mm DEL, 512² recon)
    // Recon page: up to 4 independent windows, each bound to a pre-computed reconstruction from
    // the viewed scan's recon list. wins[i] = { reconId, pos } (pos = scroll position along the
    // recon's slice axis, mm) or null (empty window). Independent per-window scroll — no linked
    // cross-referencing — so panes don't all re-reformat on every interaction.
    mpr:{ scanId:null, wins:[null,null,null,null], selw:[], plan:null,
          // oblique-plane state kept for the linked-MPR localizer; the Phase-2 New-recon
          // planner uses its own m.plan state (see startReconPlan).
          ob:{ view:'axial', ang:0, cu:0, cv:0, fov:60 } },
    busy:false,                // true during scan execution (controls greyed out)
  },
};
// detector base lift (cm) at OID 0: hand resting palm-down on the receptor, so
// the palmar soft tissue between bone and detector is only ~1-1.5 cm.
// detector pixel matrices per resolution tier (4:5, matches 24x30 cm receptor)
// modern digital-radiography detector matrices (portrait, long axis vertical). The
// projection is ray-cast at this true resolution (no downscaling); the heavy voxel-body
// case is offloaded to the Python compute backend when it is running.
// 'quick' is a fast draft preview at the sim's original coarse matrix (~1 mm
// pixels — not a real DR resolution) so a voxel-body exposure returns in well
// under a second; low/std/high are true modern DR matrices (~100 µm pixels).
// (film: the Protocol Trainer's films, read as films rather than previews, in a few seconds each)
const RES_MAP={ quick:[320,400], film:[800,1000], low:[2000,2450], std:[2500,3070], high:[3500,4300] };
const masSteps=[0.5,0.63,0.8,1.0,1.25,1.6,2.0,2.5,3.2,4.0,5.0,6.4,8.0,10,12.5,16,20,25,32,40,50,64,80,100,125,160,200,250,320,400,500,600];

/* ---- AEC (automatic exposure control) ----
   Three ionisation chambers fixed in the bucky in the standard pattern: two outer
   cells side-by-side toward the cathode/head end (~15 cm apart) and one centre cell
   lower — behind the anatomy of interest. The chambers integrate receptor-plane air
   kerma and terminate the exposure when the AVERAGE over the selected cells reaches
   the calibrated target; the set mAs acts as the BACKUP (safety) limit. Chambers are
   fixed to the bucky, so they do not move or scale with the cassette. */
// Centres (cm on the receptor). +z is the hang-direction arrow, i.e. the TOP of the plate,
// so the outer pair sits toward it and the centre cell below — the standard bucky pattern.
// L and R are named from the receptor as the arrow orients it: with the arrow at the top,
// the left-hand cell is L. Swapping these swaps both the overlay and the chamber the
// physics integrates, so the two can never disagree.
const AEC_CELLS={ l:{x:7.5,z:4.5}, c:{x:0,z:-4.5}, r:{x:-7.5,z:4.5} };
const AEC_W=5, AEC_L=6.5;                                                // chamber size (cm): x × z
const AEC_MIN_MAS=0.2;                                                   // minimum response (~2 ms at 100 mA)
function aecActive(){ return S.aecOn && (S.aecCells.l||S.aecCells.c||S.aecCells.r); }
function anyAecCell(){ return !!(S.aecCells.l||S.aecCells.c||S.aecCells.r); }

/* ---- AEC state: ONE invariant, ONE writer ---------------------------------
   "AEC on" and "at least one chamber selected" are the same state, so the UI never lets
   them come apart: switching AEC on selects the centre chamber, and clearing the last
   chamber switches AEC off. Previously the toggle and the cell buttons each poked at the
   state and at their own bits of the panel, which is exactly how they drifted into the
   meaningless on-with-no-chamber combination. Everything now goes through these three. */
function applyAecUI(){
  const on=S.aecOn, b=$('aecBtn');
  if(b){ b.classList.toggle('on',on); b.textContent=on?'ON':'OFF'; b.setAttribute('aria-pressed',on); }
  const box=$('aecCellsBox');
  if(box){
    box.style.display=on?'flex':'none';
    box.querySelectorAll('button[data-cell]').forEach(cb=>
      cb.classList.toggle('on', on && !!S.aecCells[cb.dataset.cell]));
  }
  const ml=$('masLbl'); if(ml) ml.textContent=on?'Backup mAs':'mAs';
  S.aecResult=null; resetPrep(); refreshReadouts(); syncScene();
}
function setAecOn(on){
  if(on===S.aecOn) return;
  S.aecOn=on;
  if(on){
    // AEC on always means a chamber is metering: the protocol's chambers when one is loaded
    // (S.aecPreset), otherwise the centre — the one cell under the anatomy for nearly every view.
    S.aecCells=aecCellsFrom(S.aecPreset||'c');
    // hold the manual mAs aside and raise the backup, restoring it when AEC goes off
    S._masPreAec=S.mas;
    if(S.mas<200){ S.mas=320; $('mas').value=nearestMasIdx(); }
  } else if(S._masPreAec!=null){ S.mas=S._masPreAec; $('mas').value=nearestMasIdx(); }
  applyAecUI();
}
const aecCellsFrom=(s)=>({l:s.includes('l'), c:s.includes('c'), r:s.includes('r')});
/* A protocol names the chambers its exam meters on. It does not switch AEC on or off — that is
   the operator's choice — but when AEC is on the chambers follow the exam, and when it is off
   they are what switching it on will select. */
function applyAecPreset(cells){
  S.aecPreset=cells||null;
  if(S.aecOn && cells){ S.aecCells=aecCellsFrom(cells); applyAecUI(); }
}
function toggleAecCell(k){
  S.aecCells[k]=!S.aecCells[k];
  if(!anyAecCell()){ setAecOn(false); return; }   // clearing the last chamber IS AEC off
  applyAecUI();
}
/* AEC on with no chamber to meter: nothing for the generator to terminate on. The UI can
   no longer produce this (see setAecOn / toggleAecCell — AEC on and at least one chamber
   are the same state), so this is a backstop for any future path that sets AEC directly,
   such as a protocol preset. It is worth keeping: the failure it prevents is not a visible
   error but a silent full-manual exposure at the backup mAs, dressed up as an AEC one. */
function aecNoCell(){ return S.aecOn && !anyAecCell(); }
/* Mean receptor dose over the selected chambers (all pixels — a collimated-off chamber
   reads ~0 and correctly drives the exposure to the backup limit). */
function aecCellDose(dose,nx,ny,pxU,pxV){
  const halfU=(nx-1)/2, halfV=(ny-1)/2; let sum=0,n=0;
  for(const k of ['l','c','r']){
    if(!S.aecCells[k]) continue; const c=AEC_CELLS[k];
    const i0=Math.max(0,Math.round((c.x-AEC_W/2)/pxU+halfU)), i1=Math.min(nx-1,Math.round((c.x+AEC_W/2)/pxU+halfU));
    const j0=Math.max(0,Math.round((c.z-AEC_L/2)/pxV+halfV)), j1=Math.min(ny-1,Math.round((c.z+AEC_L/2)/pxV+halfV));
    for(let j=j0;j<=j1;j++)for(let i=i0;i<=i1;i++){ sum+=dose[j*nx+i]; n++; }
  }
  return n? sum/n : 0;
}
const maSteps=[25,50,100,150,200,250,300,400,500,630,800];
function exposureTimeSec(){ return S.mas / S.ma; }              // t = mAs / mA
function fmtTime(t){ return t<1 ? Math.round(t*1000)+' ms' : t.toFixed(t<10?2:1)+' s'; }


const $=id=>document.getElementById(id);

/* pose -> external rotation of the hand about its long (z) axis.
   Negative rotation lifts the radial (thumb) side, i.e. external rotation. */
function poseRot(){ return 0; }   // retained for compatibility; object rotation now lives in S.objRot

/* Object rotate/tilt: world rotation matrix (row-major 3x3) from the S.objRot euler
   angles (degrees). Applied to BOTH the traced phantom + the 3D display so the two agree.
   THE REST YAW. A subject whose scan lies turned in the plane of the receptor has its own zero of
   the vertical rotation: the hand, posed straight on its forearm (wrist.dev's default, 0 degrees),
   lies across the receptor as scanned, its distal radius and 3rd metacarpal 25.6 degrees off the
   scan's long axis (data/centring.json radiusProx to radiusDistal), so its 0 is the scan turned -26:
   the radius and the 3rd ray down the receptor's length, as the Trainer's forearm check
   (trainer.js limbTurn) has them. In the rooms that pose the patient (JOINT_MODES). */
const REST_YAW={ hand:-26 };
function restYaw(){ return JOINT_MODES.has(S.mode) ? (REST_YAW[S.subject]||0) : 0; }
function matFor(r){ const d=Math.PI/180; return eulerMatrix(r.x*d, (r.y+restYaw())*d, r.z*d); }
function objMat(){ return matFor(S.objRot); }
function isObjRotated(){ const r=S.objRot; return r.x||r.y||r.z; }
/* Projection designation, from the roll about the long axis rather than hard-coded.
   After voxelFlips() every body subject lies supine with the anterior surface up toward
   the tube, so an unrolled subject is AP; rolling 180° turns the patient over and the
   beam enters posteriorly, which is PA. The hand is the exception: its volume stores the
   palm as +y (bone sits just under the dorsal skin, vy 65.3, below the soft-tissue bulk
   at 67.8), so the same flips put the DORSUM up and the palm on the plate — a PA hand,
   which is also the standard projection, so it reads PA at rest.
   A roll of ±90° turns a side to the tube; a lateral is named for the side nearest the
   receptor, and +90° lifts the patient's right (world +x) upward, leaving the LEFT down. */
const PRONE_AT_REST = new Set(['hand']);
function poseLabel(){
  const rest = PRONE_AT_REST.has(S.subject) ? 180 : 0;      // roll that means "anterior up"
  const r = (((S.objRot.z + rest) % 360) + 360) % 360;
  if(r < 45 || r >= 315) return 'AP';
  if(r >= 135 && r < 225) return 'PA';
  return r < 180 ? 'LAT L' : 'LAT R';
}
function applyMat3(R,p){ return [R[0]*p[0]+R[1]*p[1]+R[2]*p[2], R[3]*p[0]+R[4]*p[1]+R[5]*p[2], R[6]*p[0]+R[7]*p[1]+R[8]*p[2]]; }
function setGroupRot(grp,R){ const m=new THREE.Matrix4();
  m.set(R[0],R[1],R[2],0, R[3],R[4],R[5],0, R[6],R[7],R[8],0, 0,0,0,1); grp.setRotationFromMatrix(m); }

/* Build the world-space physics phantom: the selected voxel model, placed at the CT
   patient offset / x-ray object offset so the traced volume and the 3D scene agree. */
/* Models stored rolled 180° about the long axis relative to the house convention.
   The house convention (chest, wholebody, upper/lower extremity, THR) is volume
   x=Left, y=Posterior, z=Superior. These models came out of their build with x=Right,
   y=Anterior instead — the patient lying the other way up — because the per-model
   --flip in build_model.py was set by eye and the source NIfTIs did not agree.
   Measured from the volumes themselves, not guessed:
     chestabdopelvis  iliac artery R vx 129.4 vs L 78.3, subclavian R 128.2 vs L 82.6,
                      liver 143.1 vs spleen 51.6  -> +x = patient RIGHT;
                      vertebral body vy 48.2 < thorax centroid 76.5 < heart 95.7
                      -> +y = ANTERIOR.
     headneck         nasal/sinus airway vy 206.7 vs head centroid 179.0 -> +y = ANTERIOR.
   Flipping x AND y rolls them back: a true rotation (chirality preserved), the patient
   turned over, never a mirror — a mirror would swap the patient's left and right.
   Left uncorrected this shows up as a mirrored image: with chestabdopelvis the heart
   landed on the viewer's LEFT, where a radiograph hung as if facing the patient must
   put it on the viewer's right. New models should be checked the same way.
   Checked and NOT on this list, so do not add them without re-measuring:
     hand             the metacarpal arch is convex toward -y and the thumb's metacarpal
                      lies palmar of the other four, so -y = dorsal; the thumb is at low x
                      (its digit falls 24 mm short of the fingers) and the radius and ulna
                      sit at low z. That is a RIGHT hand, and the house flips put the
                      dorsum toward the tube with the thumb to the image left — which is a
                      pronated right hand seen from above, i.e. a correct PA hand. */
const ROLLED_180 = new Set(['chestabdopelvis','headneck']);
// Anatomical axis flips for the voxel subjects (house convention: volume x=Left,
// y=Posterior, z=Superior). World: x lateral, y up, z couch/long. CT = supine head-first
// (anterior up, head toward −z into the bore). X-ray = AP supine (anterior up toward the
// tube, posterior on the detector).
function voxelFlips(){
  const f = S.mode==='ct' ? [false,true,true] : [true,true,false];
  if(ROLLED_180.has(S.subject)){ f[0]=!f[0]; f[1]=!f[1]; }
  if(S.mode==='dxa' && dxaMirror()) f[0]=!f[0];   // DXA's left forearm: the right arm, mirrored (dxa.js)
  return f;
}
/* LEG ROTATION. Turning the legs is not a roll of the patient: the pelvis stays where it is and
   each femur turns under it about its own head (core/limbPose.js). Only subjects with measured
   femoral heads can do it, and only the projection modes use it — CT and fluoroscopy scan the
   patient as the volume has them. The femurs are found once per subject; the posed volume is
   kept for the last angle asked for, so re-exposing at the same rotation costs nothing. */
function legRotNow(){
  return S.mode==='xray' ? S.legRot : S.mode==='dxa' ? (S.dxa.legRot||0) : 0;
}
function femoralHeads(sub){
  const set=landmarkData[sub]; const L=set?.femoralHeadL, R=set?.femoralHeadR;
  return L && R ? [L,R] : null;
}
function legLiftNow(){ return S.mode==='xray' ? S.legLift : null; }
function posedVolume(vm, deg, lift=null){
  if((!deg && !lift) || !vm.data) return null;
  const heads=femoralHeads(S.subject);
  if(!heads) return null;
  if(!vm._femurs) vm._femurs=heads.map(h=>segmentFemur(vm, h));
  const key=deg+'|'+(lift||'');
  if(vm._posed?.key!==key){
    const data=poseFemurs(vm, vm._femurs, deg, heads[0].anteriorY||1);
    if(lift) raiseLeg(vm, data, heads, lift);
    vm._posed={ key, data };
  }
  return vm._posed.data;
}
/* HIP JOINTS. A subject whose hips are joints (joints.json: the chest/abdomen/pelvis's, field joints
   about each femoral head) turns its legs with them: the rotations the leg rotation drives (m.legs)
   are set from it, a protocol's pose.legs and the Legs slider alike, and S.legRot stays 0 there, so
   the femurs are never turned twice (here by core/limbPose.js, and again by the joints). The DXA's
   foot brace still turns the femur alone (dxa.js). */
function legMotions(sub=S.subject){
  const ch=jointChain(sub);
  return ch ? ch.flatMap(j=>j.motions.filter(m=>m.legs)) : [];
}
function setLegs(deg){
  const ms=legMotions();
  if(!ms.length){ S.legRot=deg; return; }
  S.legRot=0;
  for(const m of ms) S.joints[m.key]=deg;
}
function legsNow(){
  const ms=legMotions();
  return ms.length ? Math.round(S.joints[ms[0].key] ?? 0) : S.legRot;
}
// the other leg raised out of a cross-table beam, on the joints' posed volume (it keeps the volume's
// centre: core/jointPose.js pads it evenly), once per pose
function liftPosed(vm, posed, lift){
  const heads=femoralHeads(S.subject);
  if(!heads || !posed?.data) return posed;
  if(posed._lift?.side!==lift){
    const data=raiseLeg({ dims:posed.dims, vs:vm.vs }, new Uint8Array(posed.data), heads, lift);
    posed._lift={ side:lift, vol:{ data, dims:posed.dims, pad:posed.pad, box:posed.box } };
  }
  return posed._lift.vol;
}
function syncLegRotUI(){
  const row=$('legRotRow'); if(row) row.hidden=!femoralHeads(S.subject);
  const d=legsNow();
  const el=$('legRot'); if(el) el.value=d;
  const v=$('legRotV'); if(v) v.textContent=legRotLabel(d);
}
const legRotLabel=(d)=> d===0 ? '0°' : d>0 ? `${d}° in` : `${-d}° out`;
/* The occupied part of a posed volume ({ data, dims } in the model's data order), once per pose:
   { data, dims, off } with off the cropped grid's centre from the full grid's, cm, in data order
   (flips are applied by the caller, as the phantom applies them to its indices). */
function cropPosed(posed, vm){
  if(posed._crop!==undefined) return posed._crop;
  const [nx,ny,nz]=posed.dims, d=posed.data, sp=vm.spacingMM.map(v=>v/10);
  let x0=nx, x1=-1, y0=ny, y1=-1, z0=nz, z1=-1;
  for(let z=0;z<nz;z++) for(let y=0;y<ny;y++){
    const o=(z*ny+y)*nx;
    let a=-1, b=-1;
    for(let x=0;x<nx;x++) if(d[o+x]){ a=x; break; }
    if(a<0) continue;
    for(let x=nx-1;x>=a;x--) if(d[o+x]){ b=x; break; }
    if(a<x0) x0=a; if(b>x1) x1=b; if(y<y0) y0=y; if(y>y1) y1=y; if(z<z0) z0=z; if(z>z1) z1=z;
  }
  if(x1<0) return (posed._crop=null);
  const m=[x1-x0+1, y1-y0+1, z1-z0+1];
  // not worth a copy unless it saves a quarter
  if(m[0]*m[1]*m[2] > 0.75*nx*ny*nz) return (posed._crop=null);
  const out=new Uint8Array(m[0]*m[1]*m[2]);
  for(let z=0;z<m[2];z++) for(let y=0;y<m[1];y++){
    const src=((z+z0)*ny+(y+y0))*nx+x0;
    out.set(d.subarray(src, src+m[0]), (z*m[1]+y)*m[0]);
  }
  const off=[[x0,m[0],nx],[y0,m[1],ny],[z0,m[2],nz]].map(([a0,n,N],i)=>(a0+(n-1)/2-(N-1)/2)*sp[i]);
  return (posed._crop={ data:out, dims:m, off });
}
function buildPhantom(){
  // Return a VoxelPhantom centred at the CT patient offset (couch position / table
  // height) or the x-ray object offset, so scout + recon sweep the real anatomy.
  // Uses the expanded BodyMaterials via its labelled volume.
  const R=objMat();
  const vm=S.voxelModel;
  if(!vm) return new Phantom();          // nothing loaded yet (first frames during boot)
  if(standing()) S.objOff.z=wallStandZ();
  const cx = S.mode==='ct' ? (S.ct.patientX ?? S.ct.patient.x) : S.objOff.x-BK().x;
  // x-ray: the object rests on the receptor plus the height offset — which is where OID
  // comes from. Lifting it moves the anatomy toward the source: real magnification and
  // real geometric unsharpness, because the divergent rays do the rest.
  const cy = S.mode==='ct' ? S.ct.patientY : restHeight() + S.objOff.y;
  const cz = S.mode==='ct' ? S.ct.patient.z : S.objOff.z-BK().z;
  let posed = jointPosedVolume(vm), centre=[cx,cy,cz];
  posed = posed ? (legLiftNow() ? liftPosed(vm, posed, legLiftNow()) : posed) : posedVolume(vm, legRotNow(), legLiftNow());
  // a posed volume is padded evenly round its centre, as far as the bent part reaches either way
  // (an arm abducted 90 degrees: 1228 x 430 x 755 voxels, 26 s of ray casting at a film's matrix);
  // the ray caster is given only the voxels that hold anything, and the centre moved to match
  const crop = posed?.dims ? cropPosed(posed, vm) : null;
  if(crop){
    const f=voxelFlips(), o=crop.off.map((v,i)=>f[i] ? -v : v), w=applyMat3(R, o);
    posed=crop; centre=[cx+w[0], cy+w[1], cz+w[2]];
  }
  const ph = vm.makePhantom(centre, voxelFlips(), R, posed);
  applyContrast(ph);
  applyBarium(ph);
  return ph;
}



/* ---- barium / fluoroscopy panel --------------------------------------------------------
   The study is LIVE (core/giSolve.js): the clock advances the solver and the pose is read
   from the same rotate/tilt sliders that position the patient for the image. Turning them
   mid-study changes gravity from that moment, which is the whole examination.

   The clock runs faster than real time by default. A barium meal takes half an hour to reach
   the caecum and nobody watches that at 1x; the rate selector is part of the instrument, not
   a debug affordance. */
const GI_SEG_ORDER = [48, 49, 50, 51, 52];

function giPose(){
  return { rotX:S.objRot.x, rotY:S.objRot.y, rotZ:S.objRot.z, erect:S.barium.erect };
}
function giPoseLabel(){
  const r = S.objRot, bits = [S.barium.erect ? 'Erect' : 'Recumbent'];
  if(r.x) bits.push(`tilt ${r.x}\u00b0`);
  if(r.y) bits.push(`rot ${r.y}\u00b0`);
  if(r.z) bits.push(`roll ${r.z}\u00b0`);
  // Name the classic positions, because that is what they are called on the request card.
  // +z is superior and +x is the patient's right (liver at high x, spleen at low x), so a
  // positive roll about z swings the right side anteriorly \u2014 the patient ends up on their
  // LEFT. The decubitus is named for the side that is DOWN.
  const named = (!r.x && !r.y && Math.abs(r.z)===90) ? (r.z>0 ? ' \u2014 left lateral decubitus'
                                                             : ' \u2014 right lateral decubitus')
              : (!r.y && !r.z && Math.abs(r.x)===180) ? ' \u2014 prone' : '';
  return bits.join(' \u00b7 ') + named;
}
function giClock(){ return S.barium.study ? S.barium.study.t : 0; }
function giFmt(t){
  const m = Math.floor(t/60), s2 = Math.floor(t%60);
  return String(m).padStart(2,'0')+':'+String(s2).padStart(2,'0');
}

/* Start (or restart) the study from t=0 with the current administration and pose. */
function giBegin(){
  const B = S.barium, vm = S.voxelModel;
  if(!vm || !vm.hasGI){ B.error = `${S.subject} has no GI transport data`; return false; }
  if(!B.gi){ B.error = 'GI geometry not loaded'; return false; }
  try{
    B.study = new GIStudy(B.gi, {
      route:B.route, volumeMl:B.volumeMl, concMgBaMl:B.concPct*5.88, overS:B.route==='rectal'?120:5,
      pose:giPose(),
      // effervescent granules fizz out in seconds; an insufflator takes a minute of squeezing
      gasMl:B.gasMl, gasOverS:B.route==='rectal'?60:10,
    });
    B.error = null; B.lut = null; B.lutT = null; B.gasLut = null;
    B.timeline = B.study.sample();
    return true;
  }catch(err){ B.error = err.message; B.study = null; return false; }
}

/* Advance the study and refresh what the renderer sees. Called on a timer while running. */
function giTick(){
  const B = S.barium;
  if(!B.study || !B.running) return;
  const now = performance.now();
  const wall = Math.min((now - (B.lastTick || now)) / 1000, 0.5);   // cap after a tab stall
  B.lastTick = now;
  // The solver steps in 0.5 s quanta and advance() rounds — so at 1x a 100 ms tick asked
  // for 0.1 s, rounded to zero steps, and the clock never moved: 1x behaved as a pause.
  // Bank the un-stepped remainder instead; advance() returns what it actually consumed.
  B.acc = (B.acc || 0) + wall * B.speed;
  B.acc -= B.study.advance(B.acc);
  B.timeline = B.study.sample();
  B.lut = null; B.lutT = null;
  giRender();
  refreshFilmViewer?.();
}

/* A sip on command — fluoro's Swallow button (docs/fluoroscopy.md Phase D). Pours a small
   bolus into the top of the oesophagus of the LIVE study, exactly as the staged
   administration would: node by node, respecting the gas ceiling. The x-ray panel's own
   administration is untouched; this is the extra mouthful the operator asks for while
   screening ("another swallow, please"). */
function giSip(ml = 15){
  const B = S.barium;
  if(!B.on || B.route === 'rectal') return;             // a swallow needs a mouth
  if(!B.study && !giBegin()) return;
  const st = B.study, v = 48, tube = st.tubes[v];
  if(!tube) return;
  B.running = true; B.lastTick = performance.now();     // a swallow starts the clock
  const ceil = st.ceil[v], vn = st.volNode[v], cmax = st.concMgBaMl;
  let left = ml;
  for(let j = 0; j < tube.c.length && left > 1e-6; j++){
    const room = Math.max(0, ceil[j] - tube.c[j]) / cmax * vn;
    const take = Math.min(room, left);
    tube.c[j] += take / vn * cmax;
    left -= take;
  }
  st.given += ml - left;                                // the audit counts what went in
  B.timeline = st.sample(); B.lut = null; B.lutT = null;
  giRender();
}

/* ERECT OR LYING IS THE ROOM'S. A patient at the wall stand stands; on the table or a free plate,
   or on the fluoroscopy stretcher, they lie (supine or prone: the roll says which). The study's
   gravity follows the set-up the patient is actually in, so the two can never disagree: the
   buttons show it, and the room selector is how it changes. */
function giStandFromRoom(mode=S.mode){             // (a mode change calls it before S.mode is set)
  const B=S.barium, erect=mode==='xray' && S.room==='wall';
  const changed=B.erect!==erect;
  B.erect=erect;
  document.querySelectorAll('#giStandSeg button').forEach(x=>{
    x.classList.toggle('on', (x.dataset.erect==='1')===erect);
    x.disabled=true;
    x.title='Set by the room: the wall stand stands the patient up; the table, a free detector and the fluoroscopy stretcher lay them down';
  });
  if(changed){ giSetPose(); giRender(); }
}
function giSetPose(){
  const B = S.barium;
  if(B.study) B.study.setPose(giPose());
  const el = $('giPose'); if(el) el.textContent = giPoseLabel();
}

function giBars(){
  const cv = $('giBars'); if(!cv) return;
  const g = cv.getContext('2d'), W = cv.width, H = cv.height;
  g.fillStyle = '#05070a'; g.fillRect(0,0,W,H);
  const B = S.barium, st = B.study;
  const pad = {l:74, r:8, t:6, b:6}, rows = GI_SEG_ORDER.length;
  const bh = (H - pad.t - pad.b) / rows;
  g.font = '9px monospace';
  // scale to the administered concentration, so a full lumen is a full bar
  const cmax = Math.max(B.concPct * 5.88, 1);
  for(let i=0;i<rows;i++){
    const vid = GI_SEG_ORDER[i], y = pad.t + i*bh;
    const name = (GI_SEGMENTS[vid] || {}).name || String(vid);
    g.fillStyle = '#7f8c99';
    g.fillText(name.slice(0,11), 4, y + bh*0.62);
    let lum = 0, wal = 0, gas = 0;
    if(st && st.tubes[vid]){
      const c = st.tubes[vid].c, w = st.wall[vid], q = st.gas[vid];
      for(let j=0;j<c.length;j++){ lum += c[j]; wal += w[j]; gas += q[j]; }
      lum /= c.length; wal /= w.length; gas /= q.length;
    }
    const bw = W - pad.l - pad.r;
    g.fillStyle = '#1a2028'; g.fillRect(pad.l, y+3, bw, bh-8);
    // Gas first, as the space it has taken: it is drawn from the right because it is what
    // the barium no longer has, and it reads as the lucency it will be on the film.
    if(gas > 0){
      const gw = Math.min(1, gas) * bw;
      g.fillStyle = 'rgba(70,110,150,.30)'; g.fillRect(pad.l+bw-gw, y+3, gw, bh-8);
    }
    // lumen in amber, mucosal coat stacked on it in a paler tone — the coat is what a
    // double-contrast film shows once the lumen has emptied, so it must stay visible
    const lw = Math.min(1, lum/cmax) * bw;
    g.fillStyle = '#e0a83c'; g.fillRect(pad.l, y+3, lw, bh-8);
    const ww = Math.min(1, wal/12) * bw * 0.35;
    g.fillStyle = 'rgba(240,220,170,.55)'; g.fillRect(pad.l+lw, y+3, ww, bh-8);
  }
}

function giRender(){
  const B = S.barium;
  const el = (id)=>$(id);
  if(el('giElapsed')) el('giElapsed').textContent = giFmt(giClock());
  const go = el('giGo');
  if(go){ go.textContent = B.running ? '\u25a0' : '\u25b6'; go.classList.toggle('running', !!B.running); }
  if(el('giPhase')){
    const t = giClock();
    el('giPhase').textContent = !B.study ? 'not started'
      : B.running ? (t<15 ? 'swallowing' : t<300 ? 'gastric' : t<1800 ? 'small bowel' : 'colon')
      : 'paused';
  }
  if(el('giPose')) el('giPose').textContent = giPoseLabel();
  if(el('giAudit') && B.study){
    const a = B.study.audit();
    el('giAudit').textContent = `${(a.given/1000).toFixed(1)} g given \u00b7 `
      + `${(a.lumen/1000).toFixed(1)} g in the lumen \u00b7 ${(a.mucosa/1000).toFixed(1)} g coating`
      + (a.gasGiven > 0 ? ` \u00b7 ${a.gasHeld.toFixed(0)} mL gas` : '')
      + (Math.abs(a.errPct) > 0.5 ? `  (mass ${a.errPct.toFixed(1)} %)` : '');
  }
  if(el('giStatus')){
    el('giStatus').textContent = B.error ? B.error
      : !B.on ? 'Barium off.'
      : !B.study ? 'Ready. Press \u25b6 to give the agent and start the clock.'
      : B.running ? 'Running. Turn the patient and the barium follows.'
      : 'Paused. Expose whenever the anatomy is filled.';
  }
  giBars();
}

async function giApply(){
  const B = S.barium, panel = $('giPanel');
  if(!panel) return;
  const vm = S.voxelModel;
  const blocked = !vm || !vm.hasGI;
  panel.classList.toggle('blocked', blocked);
  const tab = $('giTab');
  if(tab){
    tab.disabled = blocked;
    tab.title = blocked ? `${S.subject} has no GI transport data — build_gi has not been run for it`
                        : 'Barium studies';
  }
  if(blocked){ B.on = false; B.running = false; panel.classList.remove('open'); }
  syncFlyouts();
  const pow = $('giOn');
  if(pow){ pow.textContent = B.on ? 'ON' : 'OFF'; pow.classList.toggle('on', !!B.on); }
  if(B.on && vm && vm.hasGI){
    try{
      if(!B.gi) B.gi = await vm.loadGI();
      // The solver works in arclength; the tracer works in voxels. Without this map the
      // study runs perfectly and reaches no image at all, which is a silent kind of wrong.
      if(!B.giVol || B.giVolFor !== S.subject){
        B.giVol = buildGIVolume(vm.data, await vm.loadGIArc());
        B.giVolFor = S.subject;
      }
    }catch(err){ B.error = 'Could not load the GI geometry: '+err.message; }
  }
  giRender();
}

/* ---- PALPATION drawer (the x-ray sandbox; the Trainer has its own menu) ------------------
   The landmarks measured on this subject (data/palpation.json), each a toggle: on, a red mark
   sits on the skin over the bone and follows the patient (trainer/palpate.js). A subject with
   none measured dims the tab and says so on hover, as the other drawers do. */
function palpRender(){
  const host=$('palpList'), panel=$('palpPanel'); if(!host) return;
  const list=palpationList(S.subject), on=new Set(palpatedKeys());
  panel.classList.toggle('blocked', !list.length);
  $('palpTab').title = list.length ? 'Palpation landmarks' : 'No palpation landmarks are measured on this subject';
  if(!list.length && panel.classList.contains('open')){ panel.classList.remove('open'); syncFlyouts(); }
  const q=(t)=>String(t||'').replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;');
  host.innerHTML=list.map(p=>`<button data-k="${q(p.key)}" class="${on.has(p.key)?'on':''}" title="${q(p.how)}">${q(p.label)}</button>`).join('');
  $('palpStatus').textContent = !S.voxelModel ? 'Waiting for the patient to load.'
    : on.size ? `${on.size} landmark${on.size>1?'s':''} marked on the skin.` : 'Nothing marked.';
}
function initPalpPanel(){
  if(!$('palpPanel')) return;
  $('palpTab').addEventListener('click', ()=>{
    if($('palpPanel').classList.contains('blocked')) return;
    $('palpPanel').classList.toggle('open');
    syncFlyouts(); palpRender();
  });
  $('palpList').addEventListener('click', (e)=>{
    const b=e.target.closest('button[data-k]'); if(!b) return;
    setPalpated(b.dataset.k, !b.classList.contains('on'));
    palpRender();
  });
  $('palpClear').addEventListener('click', ()=>{ clearPalpation(); palpRender(); });
  // a new patient: the old marks belong to the old one
  window.addEventListener('radsim:subject', ()=>{ clearPalpation(); palpRender(); });
  palpRender();
}

function initGIPanel(){
  if(!$('giPanel')) return;
  const B = S.barium;
  $('giTab').addEventListener('click', ()=>{
    if($('giTab').disabled) return;
    $('giPanel').classList.toggle('open');
    syncFlyouts();
  });
  $('giOn').addEventListener('click', async ()=>{
    B.on = !B.on;
    if(!B.on){ B.running = false; B.study = null; B.timeline = null; B.lut = null; }
    await giApply(); syncScene();
  });
  $('giGo').addEventListener('click', ()=>{
    if(!B.on) return;
    if(!B.study && !giBegin()){ giRender(); return; }
    B.running = !B.running;
    B.lastTick = performance.now(); B.acc = 0;
    giRender();
  });
  $('giReset').addEventListener('click', ()=>{
    B.running = false; B.study = null; B.timeline = null; B.lut = null; B.lutT = null;
    B.acc = 0;
    giRender(); syncScene();
  });
  document.querySelectorAll('#giSpeedSeg button').forEach(b=>{
    b.addEventListener('click', ()=>{
      B.speed = +b.dataset.sp;
      document.querySelectorAll('#giSpeedSeg button').forEach(x=>x.classList.toggle('on', x===b));
    });
  });
  document.querySelectorAll('#giRouteSeg button').forEach(b=>{
    b.addEventListener('click', ()=>{
      B.route = b.dataset.route;
      document.querySelectorAll('#giRouteSeg button').forEach(x=>x.classList.toggle('on', x===b));
      // a change of route is a different examination, so the study restarts
      B.study = null; B.running = false;
      $('giVol').value = B.volumeMl = (B.route==='rectal' ? 800 : 150);
      $('giVolV').textContent = B.volumeMl+' mL';
      if(B.gasMl) giSetGas(giGasDefault());
      giRender();
    });
  });
  document.querySelectorAll('#giGasSeg button').forEach(b=>{
    b.addEventListener('click', ()=>{
      document.querySelectorAll('#giGasSeg button').forEach(x=>x.classList.toggle('on', x===b));
      giSetGas(b.dataset.gas === '1' ? giGasDefault() : 0);
      B.study = null; B.running = false;     // a different technique is a different study
      giRender();
    });
  });
  $('giGas').addEventListener('input', e=>{
    giSetGas(+e.target.value);
    if(B.study){ B.study = null; B.running = false; }
    giRender();
  });
  giStandFromRoom();
  $('giVol').addEventListener('input', e=>{
    B.volumeMl = +e.target.value; $('giVolV').textContent = B.volumeMl+' mL';
    if(B.study){ B.study = null; B.running = false; }      // dose changed: start again
    giRender();
  });
  $('giConc').addEventListener('input', e=>{
    B.concPct = +e.target.value; $('giConcV').textContent = B.concPct+' % w/v';
    $('giAdmNote').textContent = `${(B.concPct*5.88).toFixed(0)} mg Ba/mL \u00b7 `
      + `${(B.volumeMl*B.concPct*5.88/1000).toFixed(0)} g of barium`;
    if(B.study){ B.study = null; B.running = false; }
    giRender();
  });
  $('giConc').dispatchEvent(new Event('input'));
  giSetGas(0);
  // one timer for the whole study; it does nothing while paused
  setInterval(giTick, 100);
  giApply();
}

/* The lumen the gas has to work with. The segmentation caught this subject's gut at REST, so
   it is smaller than the distended bowel a real double-contrast study inflates — the 400 mL
   of CO2 effervescent granules make would simply fill it. The default is therefore taken
   from the geometry rather than from the packet, and the slider still reaches over-distension
   if you want to see what that looks like. */
function giGasTarget(){
  const B = S.barium, seg = B.route==='rectal' ? 52 : 49;
  const ml = B.gi && B.gi.segments && B.gi.segments[seg] ? B.gi.segments[seg].volumeML : 0;
  return { seg, ml };
}
function giGasDefault(){
  const t = giGasTarget();
  if(!t.ml) return B_GAS_FALLBACK;
  return Math.max(50, Math.round(t.ml * 0.45 / 50) * 50);
}
const B_GAS_FALLBACK = 400;

/* Gas volume in mL. 0 is a single-contrast study, which disables the slider rather than
   leaving it live at a value that does nothing. */
function giSetGas(ml){
  const B = S.barium;
  B.gasMl = Math.max(0, ml|0);
  const on = B.gasMl > 0;
  if(on) $('giGas').value = B.gasMl;
  $('giGas').disabled = !on;
  $('giGasV').textContent = on ? B.gasMl+' mL' : '—';
  document.querySelectorAll('#giGasSeg button').forEach(x=>
    x.classList.toggle('on', (x.dataset.gas === '1') === on));
  const note = $('giGasNote');
  if(note && on){
    const t = giGasTarget(), name = (GI_SEGMENTS[t.seg]||{}).name || 'the lumen';
    const fill = t.ml ? Math.min(100, B.gasMl/t.ml*100) : 0;
    note.innerHTML = `Gas goes into the <b>${name.toLowerCase()}</b>, which this subject's CT `
      + `segmented at <b>${t.ml.toFixed(0)} mL</b> — a lumen at rest, not the distended one a `
      + `real study inflates. ${B.gasMl} mL fills <b>${fill.toFixed(0)} %</b> of it`
      + (fill > 92 ? `, so it is over-distended: the barium is pushed out ahead of it and what `
                   + `is left is a coat.` : `, so the barium is driven off the non-dependent `
                   + `wall and left there as a coat. Turn the patient and both move.`);
  } else if(note){
    note.innerHTML = 'Single contrast: the lumen fills, and you read its outline. Double '
      + 'contrast adds gas — effervescent granules on a swallow, an insufflator on an enema — '
      + 'which pushes the barium off the non-dependent wall and leaves it coated. You then '
      + 'read the <b>surface</b>, which is where mucosal disease lives.';
  }
}

/* ---- contrast ------------------------------------------------------------------------
   The solver's output lives on the vascular graph, so turning it into something the
   ray-caster can use is two lookups: which arclength bin each voxel sits at (per model,
   built once) and the concentration at each bin for THIS acquisition time (per image). */
function contrastLUT(){
  const C=S.contrast;
  if(!C.on || !C.timeline) return null;
  // Nothing is enhanced until the injector has actually run. Before START the patient has
  // no contrast in them, and the images should say so.
  if(C.run.t0==null && C.run.latched==null) return null;
  if(C.lut && C.lutT===C.scanTime) return C.lut;      // one table per acquisition time
  C.lut=buildConcLUT(C.timeline, C.scanTime); C.lutT=C.scanTime;
  return C.lut;
}
function applyContrast(ph){
  const C=S.contrast, lut=contrastLUT();
  if(lut && C.sVol) ph.setContrast(lut, C.sVol, CONTRAST_NS);
  else ph.setContrast(null, null, CONTRAST_NS);
}
function bariumLUT(){
  const B=S.barium;
  if(!B.on || !B.timeline) return null;
  // A live study's sample() is a one-frame timeline, so the lookup time is its own clock.
  const t = B.study ? B.study.t : B.studyTime;
  if(B.lut && B.lutT===t) return B.lut;
  B.lut=buildBariumLUT(B.timeline, t);
  B.gasLut=buildGasLUT(B.timeline, t);      // null unless gas was given
  B.lutT=t;
  return B.lut;
}
function applyBarium(ph){
  const B=S.barium, lut=bariumLUT();
  if(lut && B.giVol) ph.setBarium(lut, B.giVol, GI_NS, B.gasLut);
  else ph.setBarium(null, null, GI_NS, null);
}
/* Load the barium field for the current subject. Unlike contrast there is no live solve in
   the browser: a GI study runs for half an hour of simulated time, so it is always the
   shipped timeline. The pose it was solved for is fixed with it — see the note in
   gi_solver.py on why turning the patient is the examination. */
async function bariumLoad(){
  const B=S.barium, vm=S.voxelModel;
  B.error=null;
  if(!vm || !vm.hasGI){
    B.error=`${S.subject} has no GI transport data — run build_gi for this model`;
    B.timeline=null; return false;
  }
  if(!vm.hasPresetBarium){
    B.error=`${S.subject} ships no barium timeline — run gi_export for this model`;
    B.timeline=null; return false;
  }
  B.busy=true;
  try{
    const [json, giarc]=await Promise.all([vm.loadPresetBarium(), vm.loadGIArc()]);
    B.timeline=decodeGITimeline(json);
    B.static=true;
    if(!B.giVol || B.giVolFor!==S.subject){ B.giVol=buildGIVolume(vm.data, giarc); B.giVolFor=S.subject; }
    B.lut=null; B.lutT=null;
    return true;
  }catch(err){
    B.error='Could not load the barium timeline: '+err.message;
    B.timeline=null; return false;
  }finally{ B.busy=false; }
}
/* Solve for the current injector settings. The solve is ~1.2 s on the backend and the
   result is ~0.45 MB, so it is re-run on any injector change rather than cached as presets. */
async function contrastSolve(){
  const C=S.contrast, vm=S.voxelModel;
  C.error=null;
  if(!vm || !vm.hasVessels){
    C.error=`${S.subject} has no vessel data — run build_vessels for this model`;
    C.timeline=null; return false;
  }
  // No service: fall back to the timeline shipped with the model. The solver is Python-only,
  // but a SOLVED timeline is just data — the whole timing exercise (start the injector, judge
  // the moment, scan) is client-side and works exactly the same. Only reprogramming the
  // injector needs the service, so those controls get locked rather than the feature removed.
  if(!contrastLive()){
    if(!vm.hasPresetContrast){
      C.error='Python compute service unreachable, and this model ships no preset timeline.';
      C.timeline=null; return false;
    }
    C.busy=true;
    try{
      const [json, arclen]=await Promise.all([
        vm.loadPresetContrast(C.params.site), vm.loadArclen()]);
      C.timeline=decodeTimeline(json);
      C.static=true;
      if(json.preset) Object.assign(C.params, json.preset);   // show what it was solved for
      if(!C.sVol || C.sVolFor!==S.subject){ C.sVol=buildSVolume(vm.data, arclen); C.sVolFor=S.subject; }
      C.lut=null; C.lutT=null;
      return true;
    }catch(err){
      C.error='Could not load the preset timeline: '+err.message;
      C.timeline=null; return false;
    }finally{ C.busy=false; }
  }
  C.static=false;
  C.busy=true;
  try{
    const [json, arclen]=await Promise.all([
      compute.contrastTimeline({ model:S.subject, ...C.params }),
      vm.loadArclen(),
    ]);
    C.timeline=decodeTimeline(json);
    if(!C.sVol || C.sVolFor!==S.subject){ C.sVol=buildSVolume(vm.data, arclen); C.sVolFor=S.subject; }
    C.lut=null; C.lutT=null;
    return true;
  }catch(err){
    // A dropped connection surfaces as the browser's bare "Failed to fetch", which tells the
    // user nothing and does not name the thing to restart. It also means the health poll's
    // view is stale — up to 5 s out of date — so mark the service down immediately rather
    // than leaving the panel enabled and inviting a second identical failure.
    const gone = (err instanceof TypeError) || /failed to fetch|networkerror|load failed/i.test(err.message||'');
    if(gone){
      S.computeInfo=null;
      C.error='Lost the Python compute service mid-solve. Restart it, then press ON again.';
    } else {
      C.error=err.message;
    }
    C.timeline=null;
    if($('ctrstPanel')) ctrstApply(true);      // re-grey the tab now, not at the next poll
    return false;
  }finally{ C.busy=false; }
}
// Drive contrast before the panel exists (Phase 3). Also the hook the tests use.
window.radsimContrast={
  state:()=>S.contrast,
  async enable(params){
    Object.assign(S.contrast.params, params||{});
    S.contrast.on=true;
    const ok=await contrastSolve();
    if(!ok) S.contrast.on=false;
    return ok ? S.contrast.timeline : S.contrast.error;
  },
  disable(){ S.contrast.on=false; S.contrast.lut=null; },
  setScanTime(t){ S.contrast.scanTime=t; },
  // Acquisition timing for the currently selected scan group — a helical scan images each
  // slice at its own moment, which is the whole point of per-slice timing.
  ctTiming(){
    const g=(S.ct.groups||[])[S.ct.sel||0]; if(!g) return null;
    const lo=S.ct.scanStart, hi=lo+S.ct.scanLen, n=12;
    const pos=Array.from({length:n},(_,i)=>lo+(hi-lo)*i/(n-1));
    return { mmPerSec:+couchSpeedMMps(g).toFixed(1), lenMM:+(hi-lo).toFixed(0),
             pitch:g.pitch, beamCollMM:g.beamColl, rotS:g.rotSpeed,
             t:pos.map((_,i)=>+sliceTime(g,pos,i,S.contrast.scanTime).toFixed(2)) };
  },
};

/* Update 3D transforms to match state (tube position, hand pose, collimator light). */
function syncScene(){
  if(!three.tube) return;
  if(standing()) S.objOff.z=wallStandZ();       // (standing on the floor at the wall stand)
  if(!buckyRaf) buckyFollow();                  // (a protocol, a reset or a room change moved the tube)
  roomFrame();                                  // the physics frame into the room (upright at the wall)
  // The voxel model is placed by ctSyncScene in CT mode; in x-ray it rests on the receptor.
  const ox=S.mode!=='ct'?S.objOff.x-BK().x:0, oz=S.mode!=='ct'?S.objOff.z-BK().z:0;   // x-ray object offset sliders (the bucky's frame)
  three.handGroup.rotation.z = 0;
  if(three.chestGroup) applyVoxelMeshTransform(three.chestGroup);       // flips are mode-dependent
  if(S.mode!=='ct'){                                // x-ray: rest the model on the detector + lift
    three.handGroup.position.x=ox; three.handGroup.position.z=oz;
    if(S.voxelModel) three.handGroup.position.y=restHeight() + S.objOff.y;
  }

  // tube position + aim along the true central ray (isocentric: CR -> centering point)
  const src=sourcePos();
  // the central ray's point on the receptor plane, in the rig's (the bucky's) frame: aiming at the
  // slider's own value, which is the room's, tilted the tube while the bucky moved under it
  const aim=tubeFrame().iso;
  three.tube.position.set(src[0],src[1],src[2]);
  three.tube.lookAt(three.rig.localToWorld(new THREE.Vector3(...aim))); three.tube.rotateX(Math.PI/2);
  three.tube.rotateY(-Math.PI/2);  // square the housing with the light field it projects (field W along x, L along z)
  // seated, the ceiling rails run across to the wall stand's column (room.js), and the housing turns
  // with them; the collimator box's 0 there has its screen and handle at 9 o'clock (the column at
  // 12), still square with its field
  const seated=S.mode==='xray' && S.room==='seated';
  three.tube.rotateY(seated ? Math.PI/2 : 0);
  three.collLCD.coll.rotation.y=COLL_BOX_SIGN*(S.collRot||0)*Math.PI/180 + (seated ? SEATED_BOX_YAW : 0);   // the box turns with its field
  updateCollimatorLCD();           // live LCD strip: filter / field size / status / SID
  three.cr.geometry.setFromPoints([new THREE.Vector3(...src), new THREE.Vector3(...aim)]);
  three.cr.geometry.attributes.position.needsUpdate=true;

  // ---- collimator lamp: projects the aperture+crosshair and casts the hand shadow ----
  const on=S.lfOn;
  three.lamp.position.set(src[0],src[1],src[2]);
  three.lamp.target.position.set(aim[0],aim[1],aim[2]); three.lamp.target.updateMatrixWorld();
  updateCookie();
  three.lamp.intensity = on ? 7.2 : 0;
  three.lamp.castShadow = on;
  // dim the room when the light is on so the projected field reads clearly
  three.amb.intensity = on ? 0.5 : 0.9;
  three.key.intensity = on ? 0.5 : 0.9;
  three.cr.visible = !on;                       // crosshair now comes from the lamp
  three.lf.visible=false; three.lfFill.visible=false; three.lfCross.visible=false; three.beam.visible=false;
  updateDetector();                             // receptor size (25x30 / 43x43)
  // AEC chamber overlay: x-ray mode + AEC on; selected cells fill, others outline only
  if(three.aecGroup){
    three.aecGroup.visible = S.mode!=='ct' && S.aecOn;
    const skin = S.mode==='xray' && S.room==='table';
    for(const k of ['l','c','r']){
      const m=three.aecCellMeshes[k]; if(!m) continue;
      const on=!!S.aecCells[k];
      m.fill.material.opacity = skin ? (on?0.42:0) : on?0.20:0.03;
      m.edge.material.opacity = skin ? (on?0.95:0) : on?0.95:0.35;
      m.lbl.material.opacity  = skin ? (on?0.95:0) : on?0.95:0.4;
    }
    aecOnSkin(skin && S.aecOn);
  }
  ctSyncScene();                                // CT mode overrides scene visibility (bed/laser vs detector/light)
  editorSyncScene();                            // editor mode hides both rigs and shows the voxel preview
  fluoroSyncScene();                            // fluoro hides the x-ray head and shows the C-arm
  mammoSyncScene();                             // mammo swaps in the upright unit + clamped breast
  usSyncScene();                                // ultrasound puts a probe on the skin
  dxaSyncScene();                               // DXA shows its own scanning arm, not the x-ray head
  ivSyncScene();                                // the IV room: an arm board, no x-ray equipment
  mriSyncScene();                               // the magnet room: its own scanner and patient, nothing of the x-ray room
  sideMarkerSync();                             // the lead R/L tile on the receptor (x-ray only)
  bendVoxelMesh();                              // the mesh bends with the joints (x-ray)
  palpationSync();                              // palpated landmarks stay on the patient's skin
  roomSync();                                   // the table / wall stand / column (last: overrides the receptor)
  // object rotate/tilt (applies last, in both modes): rotate the visible object about
  // its centre to match the traced phantom. A voxel mesh is centred at its own origin
  // so it rotates in place inside handGroup.
  const R=objMat();
  if(three.chestGroup) setGroupRot(three.chestGroup, R);
}

/* THE AEC CHAMBERS ON THE PATIENT. On the table the bucky is under the tabletop and the patient,
   so its chamber markings would be hidden: the selected chambers are shown where they are, as
   light-blue boxes laid on the patient's skin over them (found by casting down onto the patient's
   mesh at each chamber's centre). Off the table they lie on the receptor as before. */
let aecSkinKey='';
const aecRay=new THREE.Raycaster();
function aecOnSkin(on){
  const cells=three.aecCellMeshes, g=three.aecGroup;
  const key=on ? JSON.stringify([S.objOff, S.objRot, S.bucky, S.subject, S.aecCells, S.joints, S.legRot, S.legLift]) : '';
  if(key===aecSkinKey) return;
  aecSkinKey=key;
  for(const [k,p] of Object.entries(AEC_CELLS)){
    const m=cells[k]; if(!m) continue;
    let y=0.09;
    if(on && S.aecCells[k]){
      g.updateMatrixWorld(true);
      const w=g.localToWorld(new THREE.Vector3(p.x, 0, p.z));
      aecRay.set(new THREE.Vector3(w.x, w.y+300, w.z), new THREE.Vector3(0,-1,0));
      const hit=aecRay.intersectObject(three.handGroup, true).find(h=>h.object.visible && h.object.isMesh);
      if(hit) y=g.worldToLocal(hit.point.clone()).y+0.4;
    }
    for(const [o,dy] of [[m.fill,0],[m.edge,0.01],[m.lbl,0.02]]){
      o.position.y=y+dy;
      o.material.depthTest=!on;                  // (on the skin: drawn over it, never half sunk in a curve)
      o.renderOrder=on?5:0;
      o.material.color?.setHex(on ? (o===m.lbl ? 0xffffff : 0x8fd3ff) : (o===m.lbl ? 0xffffff : 0x35c6d6));
    }
  }
}

/* Redraw the collimator cookie: bright rectangular aperture sized to the field
   half-angles (so it keystones under CR angulation via the light's perspective),
   with dark crosshair wires across it. */
function updateCookie(){
  const t=three; if(!t.cookieCanvas) return;
  const SZ=t.cookieCanvas.width, g=t.cookieCanvas.getContext('2d');
  g.fillStyle='#000'; g.fillRect(0,0,SZ,SZ);
  const coneT=Math.tan(t.lampAngle);
  const hu=Math.min(0.47, 0.5*((S.collX/2)/S.sid)/coneT);   // half width (u) in uv
  const hv=Math.min(0.47, 0.5*((S.collZ/2)/S.sid)/coneT);   // half length (v) in uv
  const cx=SZ/2, cy=SZ/2, w=hu*SZ, h=hv*SZ;
  // turned with the collimator (the cookie is laid out with the long axis up, looking down the beam;
  // the spotlight projects it mirrored, so it turns the canvas the way the field turns)
  g.save(); g.translate(cx, cy); g.rotate((S.collRot||0)*Math.PI/180); g.translate(-cx, -cy);
  // aperture (lit)
  g.fillStyle='#fff'; g.fillRect(cx-w, cy-h, 2*w, 2*h);
  // Crosshair wires, spanning the aperture with a small central gap. Grey, not black: a real
  // wire casts a soft shadow inside a bright field, and a fully opaque one reads as a stripe
  // painted across the anatomy rather than as a centring aid.
  g.strokeStyle='rgba(0,0,0,0.45)'; g.lineWidth=Math.max(2, SZ*0.004);
  const gap=Math.min(w,h)*0.12;
  g.beginPath();
  g.moveTo(cx, cy-h); g.lineTo(cx, cy-gap); g.moveTo(cx, cy+gap); g.lineTo(cx, cy+h);
  g.moveTo(cx-w, cy); g.lineTo(cx-gap, cy); g.moveTo(cx+gap, cy); g.lineTo(cx+w, cy);
  g.stroke();
  g.restore();
  t.cookieTex.needsUpdate=true;
}

/* Redraw the collimator's touchscreen when its values change: the light-field size (the
   collimation sliders), filtration, mode/status and the actual SID. */
function updateCollimatorLCD(){
  const L=three.collLCD; if(!L) return;
  const fx=(S.collX||0).toFixed(1), fz=(S.collZ||0).toFixed(1), sid=Math.round(S.sid||100);
  const r=S.collRot||0, rot=r===0 ? '0°' : Math.abs(r)+'° '+(r>0?'CW':'CCW');   // as the panel's readout
  const k=fx+'x'+fz+'@'+sid+'/'+r; if(k===L.last) return; L.last=k;
  const g=L.cv.getContext('2d'), W=L.cv.width, H=L.cv.height;
  const grad=g.createLinearGradient(0,0,0,H); grad.addColorStop(0,'#0e2236'); grad.addColorStop(1,'#08131f');
  g.fillStyle=grad; g.fillRect(0,0,W,H);
  g.fillStyle='#16324c'; g.fillRect(0,0,W,52);
  g.textAlign='left'; g.fillStyle='#cfe7f7'; g.font='bold 26px Arial'; g.fillText('Manual',20,35);
  g.textAlign='right'; g.fillStyle='#5fe08a'; g.fillText('Ready',W-20,35);
  g.textAlign='center'; g.fillStyle='#ffffff'; g.font='bold 58px Arial';
  g.fillText(fx+' × '+fz,W/2,138);
  g.fillStyle='#8fb3cc'; g.font='24px Arial'; g.fillText('cm field  ·  rotation '+rot,W/2,172);
  g.fillStyle='#1d3b57'; g.fillRect(16,200,W/2-24,84); g.fillRect(W/2+8,200,W/2-24,84);
  g.fillStyle='#8fb3cc'; g.font='22px Arial'; g.fillText('SID',W/4+4,232); g.fillText('Filter',W*3/4-4,232);
  g.fillStyle='#ffffff'; g.font='bold 32px Arial'; g.fillText(sid+' cm',W/4+4,270); g.fillText('0 mm Cu',W*3/4-4,270);
  L.tex.needsUpdate=true;
}

/* ---- THE ROOM SET-UP (room.js): table, wall stand or free detector ----
   The wall stand stands the physics frame upright: physics +y (toward the tube) becomes the
   room's +z, physics +z (the head) becomes up, so the patient stands facing the tube with the
   receptor behind them. Only in the x-ray room; every other mode shares the patient group and
   needs the frame flat. */
const WALL_Q=new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().set(
  -1,0,0,0,  0,0,1,0,  0,1,0,0,  0,0,0,1));
/* THE BUCKY FOLLOWS THE TUBE. In the table and wall set-ups the receptor rides in a bucky that a
   motor drives along its rails (the table's long axis; up and down the wall stand's column) to stay
   under the central ray. The physics frame is the RECEPTOR's, with the receptor at its origin, so
   in those set-ups the frame moves with the bucky: the rig (tube, receptor, AEC chambers, patient)
   is carried to the bucky's place in the room, and the tube and the patient are placed in it less
   the bucky's offset (BK). Their places in the room do not change; only the receptor moves under
   them. A free plate, and every other mode, has no bucky: BK is zero. */
const B0={x:0,z:0};
function BK(){ return S.mode==='xray' && (S.room==='table'||S.room==='wall') ? S.bucky : B0; }   // (the seated bucky is tilted flat, and stays put)
const BUCKY_SPEED=30;                       // cm/s, the motor's
const COLL_ROT_DETENT=5;                    // deg: the collimator clicks into square within this of 0
const COLL_BOX_SIGN=-1;                     // the box's yaw in the tube head turns opposite to the slider
const SEATED_BOX_YAW=Math.PI;               // seated: the box's 0, in the turned tube head (syncScene)
let buckyRaf=0, buckyLast=0;
function buckyTarget(){ return { x:0, z:S.tubeZ }; }  // the rails run one way: along z (up the column at the wall)
function buckyFollow(){
  if(buckyRaf) return;
  if(!(S.mode==='xray' && (S.room==='table'||S.room==='wall'))){ S.bucky.x=0; S.bucky.z=0; return; }
  const t=buckyTarget();
  if(Math.abs(t.z-S.bucky.z)<0.01 && Math.abs(t.x-S.bucky.x)<0.01) return;
  Sound.need('xray').then(()=>{ if(buckyRaf) Sound.startTableSound(1.7, 0.22); });   // a quiet motor
  buckyLast=performance.now();
  const step=(now)=>{
    const dt=Math.min(0.1,(now-buckyLast)/1000); buckyLast=now;
    const t=buckyTarget(), b=S.bucky, dz=t.z-b.z, dx=t.x-b.x, d=Math.hypot(dx,dz), mv=BUCKY_SPEED*dt;
    if(d<=mv || !(S.mode==='xray' && (S.room==='table'||S.room==='wall'))){
      b.x=t.x; b.z=t.z; buckyRaf=0; Sound.stopTableSound(); syncScene(); return;
    }
    b.x+=dx/d*mv; b.z+=dz/d*mv;
    syncScene();
    buckyRaf=requestAnimationFrame(step);
  };
  buckyRaf=requestAnimationFrame(step);
}
/* A HORIZONTAL BEAM on the free detector. The physics frame never changes (the beam down onto the
   receptor), so a patient whose long axis runs along the beam (tilted 90 degrees: an
   inferosuperior axial shoulder) stands on their head in it. On the free detector that pose is shown
   as it is taken: the patient lies supine, and the receptor stands against the top of the shoulder
   with the tube level at the feet' side, the frame turned back by the tilt. */
const HB_TILT=80;
const hbQ=new THREE.Quaternion(), HB_AXIS=new THREE.Vector3(1,0,0);
function horizontalBeam(){ return S.mode==='xray' && S.room==='detector' && Math.abs(S.objRot.x)>=HB_TILT; }
function roomFrame(){
  const wall=S.mode==='xray' && S.room==='wall';
  three.rig.quaternion.copy(wall ? WALL_Q : horizontalBeam() ? hbQ.setFromAxisAngle(HB_AXIS, -S.objRot.x*Math.PI/180) : new THREE.Quaternion());
  // (at the wall stand a turned receptor stays where the bucky turns it, and the patient and the
  // tube step away from it by its drop instead: syncDetTilt)
  const B=BK(), stepBack=wall ? detFrame().drop : 0;
  three.rig.position.set(B.x,stepBack,B.z).applyQuaternion(three.rig.quaternion);
  three.rig.updateMatrixWorld(true);
  // the lamp's cookie is laid out by its shadow camera's up: the long axis, carried with the frame
  three.lamp.shadow.camera.up.set(0,0,-1).applyQuaternion(three.rig.quaternion);
}
function roomSync(){
  const r=three.room; if(!r) return;
  const room=S.mode==='xray' ? S.room : null;
  r.table.visible=room==='table';
  r.wall.visible=room==='wall';
  r.seated.visible=room==='seated';
  r.floor.visible=room==='table' || room==='wall' || room==='seated';
  r.floor.position.y=roomFloor(room);
  // the receptor sits inside the bucky (under the tabletop, behind the cover): its outline,
  // the AEC chambers and the hang arrow are shown on the surface the patient touches
  if(room==='table' || room==='wall' || room==='seated') three.det.visible=false;
  // the tube travels the column's length at the wall; elsewhere a few centimetres either way
  const tz=$('tubeZ'), tr=room==='wall' ? WALL_TUBE : [-18, 18];
  if(tz && +tz.min!==tr[0]){ tz.min=tr[0]; tz.max=tr[1]; tz.value=S.tubeZ; }
  // a patient standing on the floor is not moved up and down: the bucky is
  const oz=$('objOffZ'); if(oz) oz.disabled=standing();
  // at the table the top floats on its base only so far across: the cross offset stops at 21 cm
  const ox=$('objOffX'), xlim=room==='table' ? TABLE_X_LIMIT : OFF_LIMIT;
  if(ox && +ox.max!==xlim){ ox.min=-xlim; ox.max=xlim; }
  if(Math.abs(S.objOff.x)>xlim){
    S.objOff.x=Math.sign(S.objOff.x)*xlim;
    if(ox) ox.value=S.objOff.x; const v=$('objOffXv'); if(v) v.textContent=S.objOff.x+' cm';
  }
  // the tray under the tabletop / the stand's bucky where the receptor is; the tabletop where the
  // patient is (it floats: moving the patient moves the top over the tube and bucky)
  const B=BK();
  if(r.tray) r.tray.position.set(0,0,B.z);
  syncDetTilt();                        // (the bucky's place and its turn)
  if(r.deck) r.deck.position.set(room==='table' ? S.objOff.x : 0, 0, room==='table' ? S.objOff.z : 0);
  const top=receptorGap();
  three.detMarks.position.y=top; three.aecGroup.position.y=top; three.detArrow.position.y=top;
  if(room==='wall') r.setWallSid(S.sid);
  // the tube hangs from a telescoping ceiling column wherever the x-ray tube is shown
  r.column.visible=S.mode==='xray' && three.tube.visible;
  if(r.column.visible){
    three.tube.updateMatrixWorld(true);
    r.placeColumn(three.collLCD.mount.getWorldPosition(new THREE.Vector3()), roomFloor(room), room==='seated');
  }
}
const roomFloor=(room)=>room==='wall' ? WALL_FLOOR : room==='seated' ? SEATED_FLOOR : TABLE_FLOOR;
const ROOM_SID={ table:100, wall:180, detector:100, seated:100 };
// how far the tube can be from the receptor in each set-up: the ceiling column over the table
// stops at 130 cm; at the wall stand and over a free plate it reaches 210
const SID_MIN=80, ROOM_SID_MAX={ table:130, wall:210, detector:210, seated:150 };
function clampSid(v){ return Math.max(SID_MIN, Math.min(ROOM_SID_MAX[S.room]||210, v)); }
const GRID_FOCI=[115, 180];
function gridFocusFor(sid){ return GRID_FOCI.reduce((a,b)=>Math.abs(b-sid)<Math.abs(a-sid)?b:a); }
const ROOM_ORBIT={ table:190, wall:230, detector:115, seated:140 };
function setRoom(room){
  if(!ROOM_SID[room]) return;
  if((room==='detector' || room==='seated') && pastingActive()) return;   // pasting needs the tracking bucky (src/pasting.js)
  // The anatomy under the central ray stays under it: lying down the patient is moved to the
  // tube; standing at the wall, the tube (and the bucky) go to the anatomy.
  const wasStanding=standing(), under=S.tubeZ-S.objOff.z;
  S.room=room;
  syncDetSizeUI(); syncDetAngleUI();
  if(wasStanding && !standing()){ S.objOff.z=Math.max(-OFF_LIMIT_Z, Math.min(OFF_LIMIT_Z, -under)); S.tubeZ=0; S.bucky.z=0; }
  else if(standing()){ standKey=''; S.objOff.z=wallStandZ(); S.tubeZ=clampWallTube(under+S.objOff.z); S.bucky.z=S.tubeZ; }
  syncCentringUI();
  document.querySelectorAll('#roomSel button').forEach(b=>b.classList.toggle('on', b.dataset.room===room));
  // the set-up's usual distance (180 cm at the wall stand, the PA chest's), with the grid focused to it
  S.sid=clampSid(ROOM_SID[room]); S.gridFocus=gridFocusFor(S.sid); setGridFocusUI();
  const sv=$('sidV'); if(sv) sv.textContent=S.sid+' cm';
  const sr=$('sidRo'); if(sr) sr.innerHTML=S.sid+'<small>cm</small>';
  giStandFromRoom();                    // standing at the wall is erect for the barium's gravity
  syncOidUI();
  three.setOrbitRad?.(ROOM_ORBIT[room]); three.resetOrbitTarget?.();
  pastingRoomChanged();                 // a pasting study is planned for one room's distance
  syncScene();
}
/* DRAGGING IN THE ROOM. A drag orbits the view, or, chosen beside the room set-up, moves the x-ray
   field (the Centre · long / cross sliders) or the anatomy (the Offset long / cross sliders). The
   pointer is followed on a plane through the patient parallel to the receptor (upright at the wall
   stand), and the sliders are set as if they had been dragged, so their own handlers do the rest:
   their ranges, the bucky following the tube, a patient standing on the floor at the wall stand
   (whose long-axis offset is off). The plane is taken in the frame's axes without the bucky's
   travel: the receptor moves under a field that is dragged, and a point measured on the moving
   frame would run away from the pointer. */
let bayDrag=null;
function setDragMode(m){
  S.dragMode=m;
  document.querySelectorAll('#dragSel button').forEach(b=>b.classList.toggle('on', b.dataset.drag===m));
  document.body.classList.toggle('xdrag-field', m==='field');
  document.body.classList.toggle('xdrag-anatomy', m==='anatomy');
}
function bayDragHit(e, cam, canvas){
  const r=canvas.getBoundingClientRect();
  const ray=new THREE.Raycaster();
  ray.setFromCamera(new THREE.Vector2((e.clientX-r.left)/r.width*2-1, -(e.clientY-r.top)/r.height*2+1), cam);
  const inv=new THREE.Matrix4().makeRotationFromQuaternion(three.rig.quaternion).invert();
  const hit=new THREE.Vector3();
  return ray.ray.applyMatrix4(inv).intersectPlane(new THREE.Plane(new THREE.Vector3(0,1,0), -(restHeight()+S.objOff.y)), hit) ? hit : null;
}
function bayDragPointer(e, phase, cam, canvas){
  if(phase==='down'){
    if(S.mode!=='xray' || S.dragMode==='orbit') return false;
    const p=bayDragHit(e,cam,canvas); if(!p) return false;
    const ids=S.dragMode==='field' ? ['tubeX','tubeZ'] : ['objOffX','objOffZ'];
    bayDrag={ p0:p, ids, v0:ids.map(id=>parseFloat($(id)?.value)||0), id:e.pointerId };
    return true;
  }
  if(!bayDrag || e.pointerId!==bayDrag.id) return false;
  if(phase==='up'){ bayDrag=null; return true; }
  const p=bayDragHit(e,cam,canvas); if(!p) return true;
  const d=[p.x-bayDrag.p0.x, p.z-bayDrag.p0.z];
  bayDrag.ids.forEach((id,i)=>{
    const el=$(id); if(!el || el.disabled) return;
    const v=Math.max(+el.min, Math.min(+el.max, bayDrag.v0[i]+d[i]));
    const before=el.value; el.value=v;
    if(el.value!==before) el.dispatchEvent(new Event('input'));
  });
  return true;
}
/* A PASTING PROTOCOL HOLDS THE ROOM to what the study needs (src/pasting.js): the field length at
   43 cm (each image is one whole receptor long), the 43x43 receptor, and a tracking bucky — the
   wall stand or the table, so the free detector is off while the protocol is in. */
function pasteLock(on){
  const cz=$('collZ');
  pasteLocked=on;
  if(on){
    if(S.detBaseW!==43) setDetSize(43,43);
    S.collZ=43; if(cz) cz.value=S.collZ;
    if(S.room==='detector' || S.room==='seated') setRoom('wall');
  }
  if(cz) cz.disabled=on;
  syncDetSizeUI(); syncDetAngleUI();
  const db=document.querySelector('#roomSel button[data-room="detector"]');
  if(db){ db.disabled=on; db.title=on ? 'Free detector: not for a pasting study (it needs the tracking bucky)' : 'Free detector: the patient lying on the plate'; }
  const sb=document.querySelector('#roomSel button[data-room="seated"]');
  if(sb){ sb.disabled=on; sb.title=on ? 'Seated: not for a pasting study (it needs the tracking bucky)' : "Seated: the wall stand's bucky turned flat, the patient on a stool beside it"; }
  updateGeomReadouts(); syncScene();
}
function syncCentringUI(){
  const oz=$('objOffZ'); if(oz){ oz.value=S.objOff.z; const v=$('objOffZv'); if(v) v.textContent=S.objOff.z.toFixed(1)+' cm'; }
  const tz=$('tubeZ'); if(tz) tz.value=S.tubeZ;
}
/* OID is the patient's height over the receptor: the lift, plus the tabletop or cover. */
function syncOidUI(){
  S.oid=+(S.objOff.y+receptorGap()).toFixed(1);
  const o=$('oidV'); if(o) o.textContent=S.oid+' cm';
}

/* Tube geometry frame. The central ray is angulated by TWO independent tilts,
   applied together: angLM (lateral/medial, about the long axis) and angCC
   (cephalic/caudad, about the cross axis). Returns the focal-spot position plus
   an orthonormal frame {d = central-ray dir, wAxis = collimator width,
   lAxis = collimator length}. The source pivots on a sphere of radius SID about
   the isocentre so the source-to-isocentre distance stays = SID. */
function tubeFrame(){
  const cc=S.angCC*Math.PI/180, lm=S.angLM*Math.PI/180;
  const scc=Math.sin(cc), ccc=Math.cos(cc), slm=Math.sin(lm), clm=Math.cos(lm);
  // unit vector from isocentre up toward the source
  const ux=-ccc*slm, uy=ccc*clm, uz=scc;
  const B=BK(), iso=[S.tubeX-B.x,0,S.tubeZ-B.z];   // (in the bucky's frame: see BK)
  const source=[iso[0]+S.sid*ux, S.sid*uy, iso[2]+S.sid*uz];
  const d=[-ux,-uy,-uz];                       // central-ray direction (toward detector)
  let wAxis=[clm, slm, 0];                      // collimator width axis
  let lAxis=[scc*slm, -scc*clm, ccc];           // collimator length axis
  // the collimator turned about the central ray (+ clockwise looking down the beam, the hang arrow
  // at 12 o'clock):
  // the field's two axes turn together, so the light field, the exposed field and every check
  // made on them turn as one
  if(S.collRot){
    const a=S.collRot*Math.PI/180, c=Math.cos(a), sn=Math.sin(a);
    const w0=wAxis, l0=lAxis;
    wAxis=[c*w0[0]+sn*l0[0], c*w0[1]+sn*l0[1], c*w0[2]+sn*l0[2]];
    lAxis=[-sn*w0[0]+c*l0[0], -sn*w0[1]+c*l0[1], -sn*w0[2]+c*l0[2]];
  }
  return {source, iso, d, wAxis, lAxis};
}
function sourcePos(){ return tubeFrame().source; }

/* THE DETECTOR TURNED (Detector · Angle, up to 45 degrees either way). The plane itself is
   core/detTilt.js: a detector angle equal to the CR angle keeps the plate square to the beam, and
   it drops so its highest edge stays at the receptor's plane, the patient where they were and more
   OID at the far edge, as an angled cassette gives. Which way it turns is the set-up's: the
   table's bucky cannot turn; the wall stand's turns head to foot on its carriage; the same bucky
   laid flat for the seated set-up turns on that same axis, which is side to side there; a free
   detector goes either way. A pasting study keeps the plate flat (its images are joined edge to
   edge). */
const DET_ANG_MAX=45;
const DET_AXES={ table:[], wall:['cc'], seated:['lm'], detector:['cc','lm'] };
function detAxes(){ return S.mode==='xray' && !pasteLocked ? DET_AXES[S.room]||[] : []; }
function detFrame(){
  const ax=detAxes();
  return detectorFrame(ax.includes('cc') ? S.detCC : 0, ax.includes('lm') ? S.detLM : 0, S.detW, S.detH);
}
// the angle sliders: the set-up's axes on, the others off at 0
function syncDetAngleUI(){
  const ax=detAxes();
  for(const [id,k] of [['detCC','cc'],['detLM','lm']]){
    const key=id, on=ax.includes(k), el=$(id);
    if(!on && S.mode==='xray') S[key]=0;
    if(el){ el.disabled=!on; el.value=S[key]; }
    const v=$(id+'v'); if(v) v.textContent=fmtAng(S[key], k==='cc' ? 'CC' : 'LM');
  }
}
/* The turned plate in the room: the free detector and whatever rides on the receptor (detTilt), and
   the bucky that holds it, at the wall stand and seated. */
const _detM=new THREE.Matrix4(), _detQ=new THREE.Quaternion();
function syncDetTilt(){
  const F=detFrame(), r=three.room;
  _detM.makeBasis(new THREE.Vector3(...F.U), new THREE.Vector3(...F.N), new THREE.Vector3(...F.V));
  _detQ.setFromRotationMatrix(_detM);
  three.detTilt.quaternion.copy(_detQ); three.detTilt.position.set(0,-F.drop,0);
  if(!r) return;
  // at the wall the bucky is modelled upright in the room: the same turn, carried into its frame,
  // about the receptor's centre (the rig has stepped forward by the drop: roomFrame)
  const B=BK();
  if(r.wallBucky) r.wallBucky.position.set(0,B.z,0);
  if(r.wallTilt) r.wallTilt.quaternion.copy(WALL_Q).multiply(_detQ).multiply(WALL_Q.clone().invert());
  if(r.seatedBucky){ r.seatedBucky.quaternion.copy(_detQ); r.seatedBucky.position.set(0,-F.drop,0); }
}

/* Light field / beam footprint on the detector: intersect the 4 collimator
   edge rays with the detector plane -> a trapezoid (keystone) when angulated. */
function beamFootprint(){
  const {source,d,wAxis,lAxis}=tubeFrame();
  const tw=(S.collX/2)/S.sid, tl=(S.collZ/2)/S.sid;   // half-field tangents at SID
  const hit=(dir)=>{ if(dir[1]>-1e-4) return null;      // ray must travel downward
    const t=-source[1]/dir[1]; return [source[0]+t*dir[0], 0, source[2]+t*dir[2]]; };
  const corners=[];
  for(const [sx,sz] of [[-1,-1],[1,-1],[1,1],[-1,1]]){
    corners.push(hit([ d[0]+sx*tw*wAxis[0]+sz*tl*lAxis[0],
                       d[1]+sx*tw*wAxis[1]+sz*tl*lAxis[1],
                       d[2]+sx*tw*wAxis[2]+sz*tl*lAxis[2] ]));
  }
  const centre=hit(d);
  return {source, corners, centre};
}

const tenth = (v) => Math.round(Math.abs(v)*10)/10;     // (a pasting study drives the tube to a worked-out angle)
function fmtAng(v,axis){
  if(v===0) return '0°';
  const w = axis==='LM' ? (v<0?'LAT':'MED') : (v<0?'CEPH':'CAUD');
  return tenth(v)+'° '+w;
}
function angText(){
  const parts=[];
  if(S.angCC!==0) parts.push(tenth(S.angCC)+'° '+(S.angCC<0?'CEPHALIC':'CAUDAD'));
  if(S.angLM!==0) parts.push(tenth(S.angLM)+'° '+(S.angLM<0?'LATERAL':'MEDIAL'));
  return parts.length ? parts.join(' · ') : 'PERPENDICULAR';
}
function updateGeomReadouts(){
  $('collXv').textContent=S.collX+' cm';
  $('collZv').textContent=S.collZ+' cm';
  const r=S.collRot||0, rv=$('collRotV'); if(rv) rv.textContent=r===0 ? '0°' : Math.abs(r)+'° '+(r>0?'CW':'CCW');
  $('angLMv').textContent=fmtAng(S.angLM,'LM');
  $('angCCv').textContent=fmtAng(S.angCC,'CC');
  $('angReadout').textContent=angText();
}

/* Camera view + bay content switching */
function setCameraView(m){
  S.viewMode=m;
  const seg=$('camSeg'); if(seg)[...seg.children].forEach(b=>b.classList.toggle('on',b.dataset.cam===m));
}
/* CT camera perspective: 'ap' (top) | 'lat' (90° around the bore). */
function setCTPov(p){
  S.ct.pov=p;
  ctApplyPov();                                  // the housing in Orbit, the bare bore ring in AP / Lat
  const seg=$('camSegCt'); if(seg)[...seg.children].forEach(b=>b.classList.toggle('on',b.dataset.cam===p));
}
/* Show the right thing in the small DR monitor for the current mode. X-ray shows
   its radiograph; CT has no radiograph (its scouts live in the bay, and the
   reconstruction viewer comes later), so the monitor is cleared — the two modes'
   images stay isolated, never bleeding a stale x-ray into CT. */
function refreshFilmViewer(){
  if(S.mode==='fluoro') return;   // the pulse chain owns the monitor — a barium tick calling
                                  // this mid-run was flashing NO IMAGE over live fluoro
  const f=$('film'), noexp=$('noexp');
  if(S.mode!=='ct' && S.hasImage){
    drawFilm();
    if(noexp) noexp.style.display='none';
  } else {
    if(f) f.getContext('2d').clearRect(0,0,f.width,f.height);
    if(noexp) noexp.style.display='';
  }
}
/* CT scout build: mirror the tube's-eye 3D into the small DR monitor. Forces the
   tube camera while active (saving the user's choice) and hides the NO IMAGE note;
   restores the camera + monitor on the way out. The per-frame blit lives in the
   render loop, gated by S.ct.liveView. */
function ctLiveView(on){
  const noexp=$('noexp');
  if(on){ if(noexp) noexp.style.display='none'; S.ct.liveView=true; }
  else { S.ct.liveView=false; refreshFilmViewer(); }   // CT -> cleared; x-ray -> its radiograph
}
function setContent(c){
  S.bayContent=c;
  const seg=$('contentSeg'); if(seg)[...seg.children].forEach(b=>b.classList.toggle('on',b.dataset.c===c));
  const img=(c==='image');
  const slices=(c==='slices');   // CT cross-sectional viewer (reconstructed transverse slices)
  document.body.classList.toggle('bay-flat', c!=='3d');   // (the room's 3D-only overlays step aside)
  const recons=(c==='recons');   // CT reconstruction planning / multiplanar viewer
  if(c==='3d' && three.setOrbitRad) three.setOrbitRad(S.mode==='ct'?260:S.mode==='xray'?ROOM_ORBIT[S.room]:115);   // frame the large CT rig, the x-ray room's set-up, the hand
  // switching the bay to 3D in CT defaults to Orbit (whole-scene view), not a fixed PoV
  if(!img && !slices && !recons && S.mode==='ct') setCTPov('orbit');
  // In CT with scouts acquired, the Image (Scout) view IS the scout window (AP+LAT
  // topograms for scan planning); it replaces the radiograph/bignote.
  const scouts=(S.mode==='ct' && S.ct.scoutsReady && img);
  const sc=$('ctScouts'); if(sc) sc.classList.toggle('show', scouts);
  const slv=$('ctSlices'); if(slv) slv.classList.toggle('show', slices);
  const rcv=$('ctRecons'); if(rcv) rcv.classList.toggle('show', recons);
  // In fluoro and mammo, the Image view IS that mode's own monitor — never the x-ray
  // archive. Mammo especially: the 330 px monitor cannot score a QC phantom whose
  // smallest specks are single detector pixels; the bay is the reading surface.
  const fluoroImg=(img && S.mode==='fluoro');
  const mammoImg=(img && S.mode==='mammo');
  const usImg=(img && S.mode==='us');
  const dxaImg=(img && S.mode==='dxa');
  // Densitometry owns two of these: Image is the archive of scans, Report the archive of
  // pages. Both draw from the same ten filed studies and share the review strip.
  const dxaRep=(c==='report' && S.mode==='dxa');
  const dxrp=$('dxReport'); if(dxrp) dxrp.classList.toggle('show', dxaRep);
  const dxsw=$('dxStripWrap'); if(dxsw) dxsw.classList.toggle('show', dxaImg||dxaRep);
  if(dxaRep){ dxaReportToBay();
    $('bigFilm').style.display='none'; $('bignote').style.display='none';
    $('view').style.visibility='hidden';
    $('imgViewUI')?.classList.remove('show');
    return; }
  const ownMode=(fluoroImg||mammoImg||usImg||dxaImg);
  const xrayImg=(img && S.hasImage && !scouts && !ownMode);
  let ownShown=false;
  if(ownMode){ $('bigFilm').style.display='block';
    ownShown=fluoroImg?fluoroImageToBay():mammoImg?mammoImageToBay()
            :dxaImg?dxaImageToBay():usImageToBay();
    if(!ownShown) $('bigFilm').style.display='none'; }
  else $('bigFilm').style.display=xrayImg?'block':'none';
  $('bignote').style.display=(img && !scouts && (ownMode ? !ownShown : !S.hasImage))?'flex':'none';
  $('view').style.visibility=(img||slices||recons)?'hidden':'visible';
  const ui=$('imgViewUI'); if(ui) ui.classList.toggle('show', xrayImg);   // meta + history strip (image view only)
  if(xrayImg){ renderRadiograph($('bigFilm')); updateImageMeta(); renderImageStrip(); }
  if(slices) ctRenderViewer();
  if(recons) ctRenderRecons();
}
/* Enable/disable the bay "3D" view button (greyed out while the scout window owns
   the bay for scan planning). */
function setBay3DEnabled(on){
  const b=document.querySelector('#contentSeg button[data-c="3d"]');
  if(b) b.disabled=!on;
}

/* ---- Controls wiring ---- */
function bind(){
  // object rotate / tilt (generic, any subject) — updates chip, phantom + 3D
  const rotAxes=[['objRotX','x'],['objRotY','y'],['objRotZ','z']];
  for(const [id,ax] of rotAxes){
    $(id)?.addEventListener('input',e=>{ S.objRot[ax]=parseInt(e.target.value);
      $(id+'v').textContent=S.objRot[ax]+'°'; resetPrep(); syncScene();
      giSetPose?.(); });
  }
  // x-ray object offset sliders (cm on the receptor: z long axis / x cross axis)
  const offAxes=[['objOffX','x'],['objOffZ','z'],['objOffY','y']];
  for(const [id,ax] of offAxes){
    $(id)?.addEventListener('input',e=>{ S.objOff[ax]=parseFloat(e.target.value);
      $(id+'v').textContent=S.objOff[ax]+' cm'; resetPrep(); syncScene();
      // the height offset IS the OID — the readout in Tube & distance follows it
      if(ax==='y') syncOidUI();
    });
  }
  $('legRot')?.addEventListener('input',e=>{ setLegs(parseInt(e.target.value));
    syncLegRotUI();
    if(legMotions().length){ renderJointUI(); jointMoved(); } else { resetPrep(); syncScene(); } });
  $('objRotReset')?.addEventListener('click',()=>{ S.objRot={x:0,y:0,z:0}; S.objOff={x:0,z:0,y:0};
    S.legRot=0; S.legLift=null; syncLegRotUI(); S.joints={}; renderJointUI();
    for(const [id,ax] of rotAxes){ $(id).value=0; $(id+'v').textContent='0°'; }
    for(const [id,ax] of offAxes){ if($(id)){ $(id).value=0; $(id+'v').textContent='0 cm'; } }
    syncOidUI();
    resetPrep(); syncScene(); });
  // sliders that only affect geometry (update chips + scene)
  const geoSliders=['tubeZ','tubeX','angLM','angCC','collX','collZ','collRot'];
  for(const id of geoSliders){
    $(id).addEventListener('input',e=>{ S[id]=parseFloat(e.target.value);
      if(id==='collRot' && Math.abs(S.collRot)<=COLL_ROT_DETENT) S.collRot=0;   // the detent at 0
      updateGeomReadouts(); syncScene(); buckyFollow(); pastingSync();});
  }
  $('recenter').addEventListener('click',()=>{
    S.tubeX=0;S.tubeZ=0;S.angLM=0;S.angCC=0;S.collRot=0;
    $('tubeX').value=0;$('tubeZ').value=0;$('angLM').value=0;$('angCC').value=0;$('collRot').value=0;
    updateGeomReadouts(); syncScene(); pastingSync();
  });
  // steppers
  document.querySelectorAll('[data-step]').forEach(btn=>{
    btn.addEventListener('click',()=>{
      const kind=btn.dataset.step, d=parseFloat(btn.dataset.d);
      if(kind==='sid'){ S.sid=clampSid(S.sid+d); $('sidV').textContent=S.sid+' cm';
        $('sidRo').innerHTML=S.sid+'<small>cm</small>'; syncScene(); }
      if(kind==='kv'){ S.kv=Math.max(40,Math.min(120,S.kv+d)); $('kv').value=S.kv; }
      if(kind==='mas'){ let i=nearestMasIdx(); i=Math.max(0,Math.min(masSteps.length-1,i+d)); S.mas=masSteps[i]; $('mas').value=i; }
      if(kind==='ma'){ let i=nearestMaIdx(); i=Math.max(0,Math.min(maSteps.length-1,i+d)); S.ma=maSteps[i]; $('ma').value=i; }
      refreshReadouts();
    });
  });
  $('kv').addEventListener('input',e=>{S.kv=parseInt(e.target.value);refreshReadouts();});
  $('ma').addEventListener('input',e=>{S.ma=maSteps[e.target.value];refreshReadouts();});
  $('mas').addEventListener('input',e=>{S.mas=masSteps[e.target.value];refreshReadouts();});
  // ---- AEC: toggle + chamber selection. Enabling swaps the mAs control to the BACKUP
  // limit (bumped to a sensible safety value); disabling restores the manual mAs.
  initCurveBar();
  $('aecBtn')?.addEventListener('click',()=>setAecOn(!S.aecOn));
  $('aecCellsBox')?.addEventListener('click',e=>{
    const b=e.target.closest('button[data-cell]'); if(!b) return;
    toggleAecCell(b.dataset.cell);
  });
  // rotor: latches on until an exposure completes
  $('rotor').addEventListener('click',toggleRotor);
  // exposure switch: press AND HOLD for the exposure time
  const fire=$('fire');
  fire.addEventListener('pointerdown',e=>{ e.preventDefault(); if(fire.disabled)return;
    try{fire.setPointerCapture(e.pointerId);}catch(_){}; startExposure(); });
  fire.addEventListener('pointerup',()=>releaseExposure());
  fire.addEventListener('pointercancel',()=>releaseExposure());
  fire.addEventListener('lostpointercapture',()=>releaseExposure());
  // keyboard: space engages rotor, then hold space to expose
  let spaceDown=false;
  document.addEventListener('keydown',e=>{ if(e.code!=='Space')return;
    if(S.mode!=='xray')return;               // the rotor key belongs to the x-ray room ONLY:
                                             // fluoro's pedal owns Space, and mammo (or any
                                             // future mode) must never fire a stray radiograph
    if(ownsSpace(document.activeElement))return;   // a focused dropdown or field keeps its Space (core/keys.js)
    e.preventDefault();
    if(spaceDown)return; spaceDown=true;
    if(!S.prepped && !S.exposing) setRotor(true);
    else if(S.prepped && !S.exposing) startExposure(); });
  document.addEventListener('keyup',e=>{ if(e.code!=='Space')return; spaceDown=false;
    if(S.exposing) releaseExposure(); });
  // display
  $('level').addEventListener('input',e=>{S.lev=parseInt(e.target.value); if(S.hasImage) drawFilm();});
  $('windo').addEventListener('input',e=>{S.win=parseInt(e.target.value); if(S.hasImage) drawFilm();});
  // display histogram toggle (Simulation group) — controls both the x-ray + CT charts
  const histTgl=$('histToggle');
  if(histTgl){ histTgl.addEventListener('change',()=>{ S.showHist=histTgl.checked;
    document.body.classList.toggle('hist-off', !S.showHist);
    updateXrayHistogram(); ctRenderViewer?.(); }); }
  // LUT/response-curve visibility (does NOT change the LUT shape — image is unaffected)
  $('curveToggle')?.addEventListener('change',e=>{ S.showCurve=e.target.checked;
    updateXrayHistogram(); ctRenderViewer?.(); });
  // Automatic rescaling (DR auto-ranging): the response curve set to this anatomy's values of
  // interest on the histogram — its toe at the VOI's low end, its shoulder at the high end (the raw
  // beam and the collimated-off tail left out), as a DR system's body-part processing does. Off,
  // the curve spans the detector's whole range and the image shows the exposure as it came. The
  // display draws through the curve, which was seeded only when an image arrived, so this toggle
  // changed nothing on screen until the next exposure: it re-seeds now (and drops a dragged curve).
  $('rescaleToggle')?.addEventListener('change',e=>{ S.autoRescale=e.target.checked;
    S.curveManual=false; reseedCurve();
    if(S.hasImage) drawFilm(); else updateXrayHistogram(); });
  // DR detail (edge) enhancement — multiscale unsharp on the acquired image
  $('detailToggle')?.addEventListener('change',e=>{ S.detailEnh=e.target.checked;
    S._proc=null; if(S.hasImage) drawFilm(); });
  // Scatter dial. Scatter is produced in the patient during the exposure, so unlike the
  // display controls above this does NOT re-render the stored image — it changes what the
  // next exposure records. 100 % is the calibrated model; the note keeps the number honest
  // by reporting the fraction the last exposure actually landed on.
  $('scatterSld')?.addEventListener('input',e=>{ S.scatter=(+e.target.value)/100; updateScatterNote(); });
  // APR protocol picker
  $('protocolBtn')?.addEventListener('click',openProtocolPopup);
  $('protoPopClose')?.addEventListener('click',closeProtocolPopup);
  $('protoPop')?.addEventListener('click',e=>{ if(e.target.id==='protoPop') closeProtocolPopup(); });
  $('protoPopBody')?.addEventListener('click',e=>{ const b=e.target.closest('.proto-proj'); if(!b || b.disabled) return;
    const p=findProtocol(b.dataset.part,b.dataset.proj); if(p){ applyProtocol(p,b.dataset.part); closeProtocolPopup(); } });
  document.addEventListener('keydown',e=>{ if(e.key==='Escape') closeProtocolPopup(); });
  // bay options (top-right): independent dropdowns (View Options, Sound Options).
  const bayCtl=$('bayCtl');
  const closeDrops=()=>document.querySelectorAll('#bayCtl .baydrop.open').forEach(d=>{
    d.classList.remove('open'); d.querySelector('.baymenu-btn')?.setAttribute('aria-expanded','false'); });
  document.querySelectorAll('#bayCtl .baymenu-btn').forEach(btn=>{
    btn.addEventListener('click',e=>{ e.stopPropagation();
      const drop=btn.closest('.baydrop'), willOpen=!drop.classList.contains('open');
      closeDrops();
      if(willOpen){ drop.classList.add('open'); btn.setAttribute('aria-expanded','true'); } });
  });
  if(bayCtl){
    document.addEventListener('click',e=>{ if(!bayCtl.contains(e.target)) closeDrops(); });
    document.addEventListener('keydown',e=>{ if(e.key==='Escape') closeDrops(); });
  }
  // CT scan-sound picker (Sound Options): select the scan-exposure sound + preview it
  $('scanSoundSeg')?.addEventListener('click',e=>{ const b=e.target.closest('button'); if(!b)return;
    S.ct.scanSound=b.dataset.snd;
    [...$('scanSoundSeg').children].forEach(x=>x.classList.toggle('on',x.dataset.snd===S.ct.scanSound)); });
  $('scanSoundPrev')?.addEventListener('click',e=>{ e.stopPropagation(); Sound.resume(); Sound.preview(S.ct.scanSound); });
  // bay content: 3D positioning  <->  large saved image
  $('contentSeg').addEventListener('click',e=>{const b=e.target.closest('button'); if(!b || b.disabled)return; setContent(b.dataset.c);});
  // camera: free orbit  <->  tube POV bird's-eye (x-ray)
  $('camSeg').addEventListener('click',e=>{const b=e.target.closest('button'); if(!b)return; setCameraView(b.dataset.cam);});
  document.querySelectorAll('#roomSel button').forEach(b=>b.addEventListener('click',()=>setRoom(b.dataset.room)));
  document.querySelectorAll('#dragSel button').forEach(b=>b.addEventListener('click',()=>setDragMode(b.dataset.drag)));
  for(const [id,k] of [['detCC','CC'],['detLM','LM']]){
    $(id)?.addEventListener('input',e=>{ S[id]=Math.max(-DET_ANG_MAX,Math.min(DET_ANG_MAX,parseInt(e.target.value)||0));
      $(id+'v').textContent=fmtAng(S[id],k); resetPrep(); syncScene(); });
  }
  syncDetAngleUI();
  // CT camera: AP-PoV  <->  Lat-PoV
  $('camSegCt')?.addEventListener('click',e=>{const b=e.target.closest('button'); if(!b)return; setCTPov(b.dataset.cam);});
  // subject: analytic hand  <->  any voxel model
  $('subjectSel')?.addEventListener('change',e=>setSubject(e.target.value));
  $('boneView')?.addEventListener('change',e=>setBoneView(e.target.checked));
  // collimator light on/off
  $('lfBtn').addEventListener('click',()=>{ S.lfOn=!S.lfOn;
    $('lfBtn').classList.toggle('on',S.lfOn); $('lfBtn').setAttribute('aria-pressed',S.lfOn);
    syncScene(); });
  // detector: resolution / anti-scatter grid settings (single-select seg groups)
  const segPick=(id,fn)=>$(id).addEventListener('click',e=>{
    const b=e.target.closest('button'); if(!b)return;
    [...$(id).children].forEach(x=>x.classList.remove('on')); b.classList.add('on'); fn(b);
  });
  segPick('resSeg', b=>{ S.resolution=b.dataset.res; applyDet(); });
  // photo skin vs material shading — display only, never touches the physics
  $('detSizeSeg')?.addEventListener('click',e=>{const b=e.target.closest('button'); if(!b)return;
    [...$('detSizeSeg').children].forEach(x=>x.classList.remove('on')); b.classList.add('on');
    setDetSize(parseInt(b.dataset.w),parseInt(b.dataset.h));});
  $('detOrientSeg')?.addEventListener('click',e=>{const b=e.target.closest('button'); if(!b)return; setDetOrient(b.dataset.orient);});
  segPick('gridSeg', b=>{ S.gridOn=(b.dataset.grid==='on');
    $('gridStateV').textContent=S.gridOn?'IN':'OUT'; });
  segPick('gridRatioSeg', b=>{ S.gridRatio=parseInt(b.dataset.ratio);
    $('gridRatioV').textContent=S.gridRatio+':1'; });
  segPick('gridFocusSeg', b=>{ S.gridFocus=parseInt(b.dataset.focus);
    $('gridFocusV').textContent=S.gridFocus+' cm'; });
  // image orientation
  $('rotL').addEventListener('click',()=>{ if(!S.hasImage)return; S.imgRot=(S.imgRot+270)%360; drawFilm();});
  $('rotR').addEventListener('click',()=>{ if(!S.hasImage)return; S.imgRot=(S.imgRot+90)%360; drawFilm();});
  $('flipH').addEventListener('click',()=>{ if(!S.hasImage)return; S.flipH=!S.flipH; $('flipH').classList.toggle('on',S.flipH); drawFilm();});
  $('flipV').addEventListener('click',()=>{ if(!S.hasImage)return; S.flipV=!S.flipV; $('flipV').classList.toggle('on',S.flipV); drawFilm();});
  $('imgReset').addEventListener('click',()=>{ S.imgRot=0;S.flipH=false;S.flipV=false;
    $('flipH').classList.remove('on');$('flipV').classList.remove('on'); if(S.hasImage) drawFilm();});
  // image history: scroll the wheel over the Image view (or its strip) to step through
  // the last 10 exposures; arrow keys work too when the image view is up.
  const histWheel=(e)=>{ if(S.bayContent!=='image'||S.mode==='ct'||S.imgHistory.length<2) return;
    e.preventDefault(); setActiveImage(S.histIdx + (e.deltaY>0?1:-1)); };
  $('bigFilm')?.addEventListener('wheel',histWheel,{passive:false});
  $('imgStrip')?.addEventListener('wheel',histWheel,{passive:false});
  document.addEventListener('keydown',e=>{
    if(S.bayContent!=='image'||S.mode==='ct'||S.imgHistory.length<2) return;
    if(e.key==='ArrowLeft'){ e.preventDefault(); setActiveImage(S.histIdx-1); }
    else if(e.key==='ArrowRight'){ e.preventDefault(); setActiveImage(S.histIdx+1); }
  });
}
function nearestMasIdx(){ let bi=0,bd=1e9; masSteps.forEach((v,i)=>{const d=Math.abs(v-S.mas); if(d<bd){bd=d;bi=i;}}); return bi; }
function nearestMaIdx(){ let bi=0,bd=1e9; maSteps.forEach((v,i)=>{const d=Math.abs(v-S.ma); if(d<bd){bd=d;bi=i;}}); return bi; }
function refreshReadouts(){
  $('kvV').textContent=S.kv; $('kvSv').textContent=S.kv;
  $('maV').textContent=S.ma; $('maSv').textContent=S.ma;
  $('masV').textContent=S.mas.toFixed(S.mas<10?1:0); $('masSv').textContent=S.mas.toFixed(S.mas<10?1:0);
  $('fsV').innerHTML=(S.ma>400?'1.0':'0.6')+'<small>mm</small>';
  if(aecNoCell()){   // say so BEFORE the switch is pressed, not after
    $('timeV').innerHTML='AEC'; $('timeInline').textContent='AEC · NO CELL SELECTED';
  }
  else if(aecActive()){ $('timeV').innerHTML='AEC'; $('timeInline').textContent='AEC · backup '+fmtTime(exposureTimeSec()); }
  else{
    const t=exposureTimeSec();
    $('timeV').innerHTML = t<1 ? Math.round(t*1000)+'<small>ms</small>' : t.toFixed(t<10?2:1)+'<small>s</small>';
    $('timeInline').textContent=fmtTime(t);
  }
}

/* ---- ROTOR + EXPOSURE (press-and-hold) ---- */
function resetPrep(){ /* rotor now persists until an exposure completes */ }

function setRotor(on){
  if(S.exposing) return;
  S.prepped=on;
  $('rotor').classList.toggle('on',on);
  $('fire').disabled=!on;
  $('fire').classList.toggle('armed',on);
  setWarn(on?'ready':'standby');
  $('clock').textContent = on ? 'ROTOR — READY' : 'STANDBY';
  if(on){ Sound.resume(); Sound.play('press'); }   // ExposurePress.wav
}
function toggleRotor(){ if(S.exposing) return; setRotor(!S.prepped); }

function setWarn(mode){
  const w=$('warn'),t=$('warnT');
  w.classList.remove('ready','live');
  if(mode==='ready'){w.classList.add('ready');t.textContent='READY — ROTOR ENGAGED';}
  else if(mode==='live'){w.classList.add('live');t.textContent='◉ RADIATION ON';}
  else t.textContent='SYSTEM STANDBY';
}

// exposure hold state
const EXP={holding:false, done:false, t0:0, dur:0, raf:0, timer:0};

function startExposure(){
  if(!S.prepped || S.exposing) return;
  // The subject now arrives AFTER the room is entered rather than at boot, so for a second
  // or two there may be nobody on the table. Exposing then traced an empty phantom and
  // filed a blank, perfectly-exposed-looking film. Inhibit instead, as the AEC interlock does.
  if(!S.voxelModel || S.subjectLoading){
    S.prepped=false; $('rotor').classList.remove('on');
    $('fire').disabled=true; $('fire').classList.remove('armed');
    setWarn('standby'); $('clock').textContent='EXPOSURE INHIBITED';
    showExposureError(['SUBJECT STILL LOADING'], 'WAIT FOR THE MODEL, THEN PREP AGAIN', 'EXPOSURE', 'INHIBITED');
    return;
  }
  // Interlock BEFORE anything is delivered: no rotor sound, no timer, no image. The tube
  // never fires, so this is not a terminated exposure — it is an exposure that never
  // happened, and the fault screen says which.
  if(aecNoCell()){
    S.prepped=false; $('rotor').classList.remove('on');
    $('fire').disabled=true; $('fire').classList.remove('armed');
    setWarn('standby'); $('clock').textContent='EXPOSURE INHIBITED';
    showExposureError(['NO AEC CHAMBER SELECTED'],
                      'SELECT L, C OR R - OR SWITCH AEC OFF', 'EXPOSURE', 'INHIBITED');
    return;
  }
  // A pasting protocol takes its exposures as one study, from its first image's place: the
  // switch runs the whole study (src/pasting.js), and does nothing until the study is confirmed.
  const pasteWhy=pastingBlocked();
  if(pasteWhy){
    S.prepped=false; $('rotor').classList.remove('on');
    $('fire').disabled=true; $('fire').classList.remove('armed');
    setWarn('standby'); $('clock').textContent='EXPOSURE INHIBITED';
    showExposureError(pasteWhy, 'ACCEPT BOTH LIMITS, CONFIRM, THEN PREP AGAIN', 'EXPOSURE', 'INHIBITED');
    return;
  }
  if(pastingArmed()){ ctrstLatch(); pastingStart(); return; }
  // Freeze the contrast clock at the instant the tube fires: the image belongs to the delay
  // the operator actually achieved, not to wherever the clock has drifted by the time the
  // projection finishes computing.
  ctrstLatch();
  S.exposing=true; EXP.done=false; EXP.holding=true;
  // AEC terminates the exposure itself — the operator just holds through it (ms-scale);
  // manual technique requires holding the switch for the full set exposure time.
  EXP.dur=Math.max(0.02, aecActive()? 0.05 : exposureTimeSec())*1000;   // ms the switch must be held
  EXP.t0=performance.now();
  setWarn('live'); $('clock').textContent='EXPOSING';
  $('fire').classList.remove('armed'); $('fire').classList.add('firing');
  $('noexp').style.display='none'; $('prog').style.width='0%';
  Sound.resume(); Sound.play('start'); Sound.startBuzz();   // Start.wav + looping Buzz.wav
  (function tick(){
    if(!EXP.holding) return;
    const el=performance.now()-EXP.t0;
    $('prog').style.width=Math.min(100, el/EXP.dur*100).toFixed(0)+'%';
    if(el>=EXP.dur){ finishExposure(true); return; }
    EXP.raf=requestAnimationFrame(tick);
  })();
  EXP.timer=setTimeout(()=>{ if(EXP.holding) finishExposure(true); }, EXP.dur+40);
}

function releaseExposure(){
  if(pastingState()==='running'){ pastingRelease(); return; }
  if(!S.exposing || !EXP.holding || EXP.done) return;
  const el=performance.now()-EXP.t0;
  if(el < EXP.dur-1) finishExposure(false);          // switch let go too early
}

function finishExposure(success){
  if(EXP.done) return; EXP.done=true; EXP.holding=false;
  if(EXP.raf) cancelAnimationFrame(EXP.raf);
  if(EXP.timer) clearTimeout(EXP.timer);
  $('fire').classList.remove('firing');
  Sound.stopBuzz();
  Sound.play('end', ()=>Sound.play('cooldown'));     // End.wav then Cooldown.wav
  setWarn('standby');
  // rotor disengages after the exposure switch cycle
  S.prepped=false; $('rotor').classList.remove('on'); $('fire').disabled=true; $('fire').classList.remove('armed');
  if(success){
    $('clock').textContent='ACQUIRING';
    // An exposure that throws must still hand the console back. With no catch here any
    // error — the backend-only refusal, a failed fetch — left S.exposing set, and the rotor
    // and the Space key then refused every later exposure until the page was reloaded.
    computeRadiograph()
      .then(()=>{ $('clock').textContent=''; })
      .catch((err)=>{
        console.error('exposure failed', err);
        $('clock').textContent='EXPOSURE FAILED';
        showExposureError(['IMAGE COULD NOT BE PROCESSED', String(err?.message||err).toUpperCase().slice(0,40)],
                          'CHECK THE ENGINE SETTING AND RETRY', 'PROCESSING', 'FAILED');
      })
      .finally(()=>{ S.exposing=false; });
  } else {
    S.exposing=false;
    $('clock').textContent='EXPOSURE TERMINATED';
    showExposureError();
  }
}

/* Compute the radiograph (unchanged physics); returns a promise. */
async function computeRadiograph(opts={}){
  // opts.dry: the same exposure, returned instead of recorded — no image history, no dose log,
  // no EI/DI or marker readouts. The Trainer's reference image is made this way.
  const dry=!!opts.dry;
  // where an exposure's time goes, ms (radsimQC.timing): the pose, the phantom, the ray-cast, the rest
  const tm={ t0:performance.now() };
  if(S.voxelModel) await ensureJointVolume(S.voxelModel);   // the pose, from the worker
  tm.pose=performance.now();
  const phantom=buildPhantom();
  tm.phantom=performance.now();
  const source=sourcePos();

  // detector matches the 3D image receptor (selectable size) so open collimation
  // captures the whole plate, with empty field between the model and the edges.
  const detW=S.detW, detH=S.detH;  // cm (effective, size + orientation)
  const nx=S.detNx, ny=S.detNy;    // full native detector matrix — ray-cast at the true resolution
  const pxU=detW/nx, pxV=detH/ny;
  // the receptor's plane: flat at y = 0, or turned (detFrame); a cell (u, v) is at C + u U + v V
  const DF=detFrame();
  const detCenter=DF.C, detU=DF.U, detV=DF.V;
  const cellAt=(u,v)=>[DF.C[0]+u*DF.U[0]+v*DF.V[0], DF.C[1]+u*DF.U[1]+v*DF.V[1], DF.C[2]+u*DF.U[2]+v*DF.V[2]];

  const I0 = S.mas * Math.pow(S.kv/70,2);   // dose ∝ mAs·kVp^2
  // quanta per pixel scale with pixel AREA: finer matrices collect fewer photons
  // per element -> more quantum mottle (the resolution/noise trade-off).
  const STD_PX=0.048*0.048;                     // reference detector pixel area (~0.48 mm) for the noise model
  /* QUANTA PER PIXEL, and the reason this number moved. It was 340 for an unattenuated
     unit exposure, which sounds generous until it meets a patient: lung transmits ~30 %
     (≈100 quanta, 10 % mottle) and the mediastinum ~5 % (≈17 quanta, 24 %). That is
     fluoroscopic noise on a radiograph, and it was burying the anatomy — measured 9.1 %
     in a chest region where a real DR image sits at 1-2 %.
     A radiograph is three orders of magnitude more exposure than a fluoro pulse, so the
     budget is now 6000.
     Those were estimates. Since measured properly, by two-exposure differencing: expose
     the same subject twice with AEC off so the dose is identical, subtract, and the
     anatomy cancels leaving only mottle — sigma = SD(difference)/sqrt(2). 128 000 pixels,
     3 of them coincidentally identical, so the two really are independent.
     The model is exactly Poisson: sigma^2/mean held at 3.26e-5 across the full 3.7x
     dynamic range, and inverting it recovers 30 675 quanta per pixel against the 30 619
     this formula asks for at a 35x43 receptor and a 320x400 matrix — 0.18 % out.
     A gridded chest measures 0.61 % noise in the lungs, 1.16 % mid-tissue and 1.96 %
     behind the mediastinum, which is where a real DR chest sits. Pull the scatter dial to
     zero and the retro-mediastinal figure goes to 5.17 %, because the fog had been
     donating quanta: the same photons that wreck the contrast also quiet the grain.
     Note this constant sets NOISE ONLY. Detector.capture divides the noisy count back by
     photonScale, so the mean signal, the EI and the displayed brightness are untouched —
     which is why it can be recalibrated without disturbing the AEC or the APR chart. */
  const photonScale = 6000 * (pxU*pxV)/STD_PX;  // higher quanta -> lower mottle (clean DR look)

  // collimation mask: which detector cells fall inside the beam cone.
  // Tested in the tube frame so the exposed field keystones with CR angle,
  // matching the light field exactly.
  const {source:fsrc, d:fd, wAxis, lAxis} = tubeFrame();
  const tw=(S.collX/2)/S.sid, tl=(S.collZ/2)/S.sid;
  const mask=new Uint8Array(nx*ny);
  const halfU=(nx-1)/2, halfV=(ny-1)/2;
  for(let j=0;j<ny;j++)for(let i=0;i<nx;i++){
    const p=cellAt((i-halfU)*pxU, (j-halfV)*pxV);
    let rx=p[0]-fsrc[0], ry=p[1]-fsrc[1], rz=p[2]-fsrc[2];      // source -> cell
    const dv=rx*fd[0]+ry*fd[1]+rz*fd[2];              // forward component
    const wv=rx*wAxis[0]+ry*wAxis[1]+rz*wAxis[2];
    const lv=rx*lAxis[0]+ry*lAxis[1]+rz*lAxis[2];
    mask[j*nx+i]= (dv>0 && Math.abs(wv/dv)<=tw && Math.abs(lv/dv)<=tl) ? 1 : 0;
  }

  const spectrum=Spectrum.make(S.kv);
  // ---- Python GPU engine (voxel subjects): same physics, integrated server-side.
  // The browser stays the source of truth for the spectrum + per-material mu tables
  // and sends them along; on any failure we fall back to the in-browser engine.
  let dose=null;
  if(S.xrayBackend==='python' && phantom.voxel && S.computeInfo){
    try{
      $('prog').style.width='30%';
      dose=await compute.projectVoxel({
        model:S.subject, flips:Array.from(phantom.flip,Boolean),
        center:[(phantom.min[0]+phantom.max[0])/2,(phantom.min[1]+phantom.max[1])/2,(phantom.min[2]+phantom.max[2])/2],
        source, detCenter, detU, detV, nx, ny, pxU, pxV,
        binsW:spectrum.bins.map(b=>b.w),
        muMat:muOverBins(spectrum.bins).map(r=>Array.from(r)),
        // contrast: 48 KB of table, not a 40 MB field — the backend builds the per-voxel
        // arclength itself from the same arclen.bin the browser reads
        concLUT: phantom.concLUT ? Array.from(phantom.concLUT) : null,
        iodineCol: phantom.concLUT ? BodyMaterials.IODINE_COL : null,
        I0, refDist:100,
        coneD:fd, coneW:wAxis, coneL:lAxis, coneTw:tw, coneTl:tl,
        rot: phantom.rot ? Array.from(phantom.rot) : null,
      });
    }catch(err){
      if(phantom.geometryOnly){   // no browser volume to fall back to
        $('prog').style.width='0%';
        throw new Error('This model requires the Python GPU backend, which is not reachable. '+err.message);
      }
      console.warn('GPU backend projection failed — falling back to the browser engine', err); dose=null;
    }
  }
  if(!dose){
    // the rays worth casting: the collimated field, and the AEC's chambers (which read the dose
    // wherever they lie, in the field or not)
    const need=mask.slice();
    for(const k of ['l','c','r']){
      if(!S.aecCells[k]) continue; const c=AEC_CELLS[k];
      const i0=Math.max(0,Math.round((c.x-AEC_W/2)/pxU+halfU)), i1=Math.min(nx-1,Math.round((c.x+AEC_W/2)/pxU+halfU));
      const j0=Math.max(0,Math.round((c.z-AEC_L/2)/pxV+halfV)), j1=Math.min(ny-1,Math.round((c.z+AEC_L/2)/pxV+halfV));
      for(let j=j0;j<=j1;j++) need.fill(1, j*nx+i0, j*nx+i1+1);
    }
    // and only the part of the volume those rays can reach
    let a0=nx, a1=-1, b0=ny, b1=-1;
    for(let j=0;j<ny;j++)for(let i=0;i<nx;i++) if(need[j*nx+i]){ if(i<a0)a0=i; if(i>a1)a1=i; if(j<b0)b0=j; if(j>b1)b1=j; }
    // (a turned receptor: the rays' rectangle where they cross y = 0, on their way to its cells)
    let rect=[(a0-1-halfU)*pxU, (a1+1-halfU)*pxU, (b0-1-halfV)*pxV, (b1+1-halfV)*pxV];
    if(DF.tilted){
      const xs=[], zs=[];
      for(const u of [rect[0],rect[1]]) for(const v of [rect[2],rect[3]]){
        const p=cellAt(u,v), t=source[1]/(source[1]-p[1]);
        xs.push(source[0]+t*(p[0]-source[0])); zs.push(source[2]+t*(p[2]-source[2]));
      }
      rect=[Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
    }
    const traced = phantom.voxel && a1>=0 ? phantom.cropTo(source, rect) : phantom;
    tm.traced=traced.voxel ? [traced.nx, traced.ny, traced.nz, a1-a0+1, b1-b0+1] : null;
    dose=await AttenuationEngine.project({
      phantom:traced, source, detCenter, detU, detV, nx, ny, pxU, pxV, need,
      spectrum, I0, refDist:100,
      onRow:(f)=>{ $('prog').style.width=(f*100).toFixed(0)+'%'; },
    });
  }
  tm.project=performance.now();
  S.lastTiming={ pose:tm.pose-tm.t0, phantom:tm.phantom-tm.pose, project:tm.project-tm.phantom,
                 dims:phantom.voxel ? [phantom.nx, phantom.ny, phantom.nz] : null, traced:tm.traced||null, nx, ny, t0:tm.t0 };

  /* THE OPEN BEAM at every pixel: what the receptor would read with nobody in the way. The EI
     has to set aside raw beam before it measures the anatomy, and it used to find the raw
     beam by assuming the brightest 2 % of the field WAS raw beam. Collimated inside the body
     there is none — an AP lumbar, a KUB — and the "direct" level it found was the thinnest
     tissue, so the cut threw the brighter anatomy away and those exams read about 1 DI low
     for that alone. The open-beam level is known exactly from the geometry, so it is used
     instead; the scatter reference below needs it too. The grid and the AEC scale it exactly
     as they scale the image. */
  /* A TURNED RECEPTOR takes the beam obliquely: a cell catches the fluence through its area
     projected across the ray, cos of the ray's angle to the plate's normal, where flat it caught
     cos of its angle to the vertical. The engine leaves the flat plate's obliquity out (it is
     calibrated without it), so the turned plate is given the ratio: 1 with no angle. */
  if(DF.tilted) for(let j=0;j<ny;j++)for(let i=0;i<nx;i++){
    const k=j*nx+i; if(!dose[k]) continue;
    const p=cellAt((i-halfU)*pxU, (j-halfV)*pxV), rx=source[0]-p[0], ry=source[1]-p[1], rz=source[2]-p[2];
    dose[k]*=Math.max(0,(rx*DF.N[0]+ry*DF.N[1]+rz*DF.N[2])/ry);
  }
  const direct=new Float32Array(nx*ny);
  for(let j=0;j<ny;j++)for(let i=0;i<nx;i++){
    const k=j*nx+i; if(!mask[k]) continue;
    const p=cellAt((i-halfU)*pxU, (j-halfV)*pxV), dx=p[0]-source[0], dy=p[1]-source[1], dz=p[2]-source[2];
    const ob=DF.tilted ? Math.max(0,-(dx*DF.N[0]+dy*DF.N[1]+dz*DF.N[2])/-dy) : 1;
    direct[k]=I0*(100*100)/(dx*dx+dy*dy+dz*dz)*ob;
  }
  /* The display window's values of interest: the patient's own pixels, judged from the primary
     against the open beam before any scatter is laid over it (core/scatter.js). The window used to
     take every pixel short of raw beam, and the scatter-lit air around an elbow or an ankle is
     short of raw beam: half the "anatomy" of an AP elbow was air, the window ran from air to bone,
     and the soft tissue sat at 0.7 of the grey scale, near white, over the bone it should show. */
  const voi=new Uint8Array(nx*ny); let nVoi=0;
  for(let k=0;k<voi.length;k++) if(mask[k] && dose[k]<MISSED*direct[k]){ voi[k]=1; nVoi++; }
  const voiMask = nVoi>=200 ? voi : mask;          // a field with (almost) no patient: as before

  // ---- scatter radiation reaching the detector ----
  // X-rays scattered in the patient add a diffuse fog to the receptor. The scatter-to-
  // primary ratio (SPR) grows with the irradiated field area and the patient's
  // attenuation — a large, thick body part (chest, abdomen) scatters a lot — and an
  // anti-scatter grid strips most of it out (its whole purpose). Without scatter, a
  // primary-only model reads big/thick body parts as underexposed. Scatter is generated
  // in the patient BEFORE the grid, so compute it from the pre-grid primary, then let
  // the grid attenuate it below.
  const _t=(typeof window!=='undefined'&&window.__tune)||{};
  // Physically-scaled scatter: SCAT_SPR_MAX ≈ max scatter-to-primary ratio for a big,
  // thick field (no grid); SCAT_AREA0 = field half-saturation area (cm²); GRID_SCATTER =
  // fraction of scatter a grid still passes (~15%). Kept modest so it adds realistic
  // veiling glare (lowering contrast for large no-grid fields — the reason grids exist)
  // WITHOUT washing the image out.
  // SCAT_SPR_MAX is calibrated against the quantity that can actually be checked: the
  // RESIDUAL scatter-to-primary ratio at the detector after the grid, which for a gridded PA
  // chest is ~0.2-0.5. Measured in the lung field: 4.0 -> 0.54 (top of band, lung/mediastinum
  // 2.45), 2.0 -> 0.27 (mid band, 3.53), 1.5 -> 0.20 (3.53 -> 4.11). 2.0 it is. Setting it by
  // the contrast ratio instead would mean pushing residual SPR below anything defensible.
  // Re-set to 3.0 when the fog was re-referenced to the MEDIAN primary (below): chosen so the PA
  // chest lung field keeps exactly the residual scatter it was calibrated to (lung band SPR 0.14,
  // lung/mediastinum 5.9 either way); a gridded abdomen then carries 0.42.
  const SCAT_SPR_MAX=_t.spr??3.0, SCAT_AREA0=_t.area??900, GRID_SCATTER=_t.gridScat??0.15;
  let scatterFog=0, scatterMap=null;
  {
    const distC=Math.hypot(source[0],source[1],source[2])||100, invSqC=(100*100)/(distC*distC);
    // Reference the fog to the primary that actually passed THROUGH the patient, not to the
    // whole field. Scatter is produced in tissue, so raw beam around the anatomy contributes
    // none of it — yet averaging it in inflates meanP and therefore the fog. With an open
    // collimator that put the mediastinum at 92 % scatter and collapsed lung/mediastinum
    // contrast to 1.9x against a real 5-15x. Same error as the EI VOI: a field-wide mean that
    // silently includes direct exposure.
    // ...and to its TYPICAL value, the median, judged against the open beam (core/scatter.js):
    // a field-wide mean let the thinnest tissue at the edge set the fog for the whole patient.
    let maxP=0; for(let k=0;k<dose.length;k++) if(mask[k] && dose[k]>maxP) maxP=dose[k];
    const pp=patientPrimary(dose, direct, mask);
    const inPatient=pp ? pp.inPatient : ()=>false;
    if(pp){
      const meanP=pp.median, meanIncident=I0*invSqC;
      const atten=Math.max(0,Math.min(1,1-meanP/(meanIncident||1)));     // 0 = air, ~1 = heavily attenuated
      const areaCm2=S.collX*S.collZ, areaF=areaCm2/(areaCm2+SCAT_AREA0);  // saturates with field size
      let spr=SCAT_SPR_MAX*areaF*atten*S.scatter;    // S.scatter: the console's 0-200 % dial
      if(S.gridOn) spr*=GRID_SCATTER;                                      // grid removes most scatter
      scatterFog=spr*meanP;                                                // the MEAN fog; shaped below
      /* WHERE the fog lands, which matters as much as how much of it there is. It used to
         be added as a flat constant across the whole field, and that is what made these
         images read as too dense: a chest's lungs are air and scatter almost nothing, yet
         they were being veiled exactly as hard as the mediastinum. Radiographers notice,
         because filled-in lung fields are the one thing a chest film must not have.
         Scatter is generated in proportion to the tissue a ray actually passed through, so
         the generation map is the local attenuation. It does not stay where it is made —
         it spreads several cm before reaching the receptor — so the map is heavily blurred.
         Normalising the blurred map back to mean 1 keeps the TOTAL fog exactly as
         calibrated above, so the scatter fraction, the AEC and the EI are untouched; only
         its distribution changes. */
      scatterMap=new Float32Array(dose.length);
      for(let k=0;k<dose.length;k++)
        scatterMap[k]= mask[k] ? Math.max(0, 1-dose[k]/(maxP||1)) : 0;
      const rPx=Math.max(1, Math.min(120, Math.round(5/Math.max(pxU,1e-6))));   // ~5 cm spread
      boxBlur2D(scatterMap, nx, ny, rPx); boxBlur2D(scatterMap, nx, ny, rPx);   // 2 passes ≈ gaussian
      let mSum=0, mN=0;
      for(let k=0;k<dose.length;k++) if(inPatient(k)){ mSum+=scatterMap[k]; mN++; }   // mean 1 over the patient
      const mAvg=mN? mSum/mN : 0;
      if(mAvg>1e-9) for(let k=0;k<dose.length;k++) scatterMap[k]/=mAvg;         // mean 1 over the field
      else scatterMap=null;                                                     // nothing in the beam
      // reported so the scatter fraction can be measured rather than inferred from greys
      if(typeof window!=='undefined')
        window.__scatterInfo={spr:+spr.toFixed(3), sf:+(spr/(1+spr)).toFixed(3),
          areaF:+areaF.toFixed(3), atten:+atten.toFixed(3), grid:!!S.gridOn, dial:S.scatter};
    }
  }

  // ---- anti-scatter grid ----
  // A focused linear grid (strips running along the long z axis) passes a fixed
  // fraction of primary and cuts more as the incident ray angle in the x (across-
  // strip) plane departs from the strip tilt. Strips converge at height gridFocus
  // above the receptor centre, so mismatched SID, lateral decentering, or LM
  // angulation all produce position-dependent cutoff. CC angulation (along the
  // strips) is unaffected — exactly like a real grid.
  // (in the grid's own frame: a receptor turned side to side tilts the strips across the beam,
  // and the off-level grid cuts off; turned head to foot, along the strips, it does not)
  if(S.gridOn){
    const r=S.gridRatio, f0=S.gridFocus, base=0.68;
    const s0=[fsrc[0]-DF.C[0], fsrc[1]-DF.C[1], fsrc[2]-DF.C[2]];
    const sx=s0[0]*DF.U[0]+s0[1]*DF.U[1]+s0[2]*DF.U[2], sy=s0[0]*DF.N[0]+s0[1]*DF.N[1]+s0[2]*DF.N[2];
    for(let j=0;j<ny;j++)for(let i=0;i<nx;i++){
      const k=j*nx+i; if(!mask[k]) continue;
      const px=(i-halfU)*pxU;                         // detector across the strips (u, along detU)
      const rayAng=Math.atan2(px-sx, sy);             // incident ray tilt in x-plane
      const stripAng=Math.atan2(px, f0);              // focused strip tilt at this x
      const t=Math.max(0, 1 - r*Math.abs(Math.tan(rayAng-stripAng)));
      dose[k]*= base*t; direct[k]*= base*t;
    }
  }
  // add the diffuse scatter fog (already grid-attenuated) onto the primary, shaped by where
  // the scattering tissue actually was. scatterMap averages 1 over the field, so the total
  // added is the same scatterFog as before — the lungs simply stop taking the abdomen's share.
  if(scatterFog>0){
    if(scatterMap) for(let k=0;k<dose.length;k++){ if(mask[k]) dose[k]+=scatterFog*scatterMap[k]; }
    else for(let k=0;k<dose.length;k++) if(mask[k]) dose[k]+=scatterFog;
  }

  // ---- AEC: the chambers integrate receptor-plane kerma DURING the exposure and cut it
  // when the average over the selected cells reaches the calibrated target (the same
  // receptor-dose calibration the EI uses: EI = EI_K × dose, so target = EI_target/EI_K. The
  // constant is imported rather than repeated — a local 900 here would silently stop matching
  // the detector's if that were ever tuned, and the AEC would aim at the wrong dose.)
  // Everything upstream is linear in mAs, so the projection computed at the BACKUP mAs is
  // simply rescaled to the terminated mAs — noise is applied after, at the true exposure.
  // If the target is never reached (cells behind dense anatomy / collimated off), the
  // exposure runs to the backup limit — exactly how a real backup timer trips.
  S.aecResult=null;
  if(aecActive()){
    const cd=aecCellDose(dose,nx,ny,pxU,pxV);       // mean chamber dose at backup mAs
    // The chambers are calibrated on a uniform phantom (AEC_CHAMBER_CAL): they stop the exposure
    // when THEY reach the target. Which chambers sit under which anatomy is the operator's call.
    const target=S.eiTarget/EI_K/AEC_CHAMBER_CAL;
    const backup=S.mas;
    const ideal = cd>1e-12 ? backup*target/cd : Infinity;
    const masA=Math.max(AEC_MIN_MAS, Math.min(backup, ideal));
    const f=masA/backup;
    if(f<1) for(let k=0;k<dose.length;k++){ dose[k]*=f; direct[k]*=f; }
    S.aecResult={mas:masA, backupHit: ideal>=backup};
  }

  // the lead side marker prints where it lies in the field (src/sideMarker.js), laid out to read
  // correctly on the film as hung: the same flips pushImage stores for the display
  // (flipH/flipV: how this film will be hung; the letter itself is laid by its facing — face up or pronated)
  // one image of a pasting study (src/pasting.js): the receptor's dose as it stands, before the
  // detector's noise and processing — those are done once, on the stitched image. The marker is
  // on the receptor, so it is taken in the first image only (it would print in every one).
  if(opts.tile){
    if(opts.marker){ const mk=stampSideMarker({ dose, direct, mask, nx, ny, pxU, pxV, flipH: objMat()[0] > -0.5, flipV: true });
      S.lastMarker=sideMarkerVerdict(mk); S.lastMarkerStamp=mk; }
    S.lastDose=radiographDose({ kv:S.kv, mas:S.aecResult?S.aecResult.mas:S.mas, sidCm:S.sid,
      fsdCm:entranceFsd(phantom, fsrc, fd), fieldCm2:S.collX*S.collZ });
    S.doseLog.push(S.lastDose);
    updateDoseReadout();
    $('prog').style.width='0%';
    return { dose, direct, mask, nx, ny, pxU, pxV, aec:S.aecResult && {...S.aecResult}, doseRec:S.lastDose,
             meanE:spectrum.meanE, sid:S.sid, angCC:S.angCC };
  }
  const mkStamp=stampSideMarker({ dose, direct, mask, nx, ny, pxU, pxV, flipH: objMat()[0] > -0.5, flipV: true });
  if(dry){
    const {signal,EI}=Detector.capture(dose,nx,ny,photonScale,mask,direct,voiPercentile(S.protocol?.part,S.subject));
    return { sig:signal, nx, ny, mask, subject:S.subject, rescale:computeRescale(signal,voiMask,nx,mask), voi:voiMask, EI, plain: S.lut?.detail===false,
             rightAtPlusX: objMat()[0] > -0.5, detW, detH };
  }
  S.lastMarker=sideMarkerVerdict(mkStamp); S.lastMarkerStamp=mkStamp;

  // the patient's dose for what was actually delivered: the AEC's mAs when it terminated
  S.lastDose=radiographDose({ kv:S.kv, mas:S.aecResult?S.aecResult.mas:S.mas, sidCm:S.sid,
    fsdCm:entranceFsd(phantom, fsrc, fd), fieldCm2:S.collX*S.collZ });
  S.doseLog.push(S.lastDose);

  const {signal,EI}=Detector.capture(dose,nx,ny,photonScale,mask,direct,voiPercentile(S.protocol?.part,S.subject));
  pushImage(signal,nx,ny,mask,buildMeta(spectrum),voiMask);   // -> active image + drawFilm + meta + strip
  updateDI(EI);
  updateDoseReadout();
  if(S.bayContent==='image') setContent('image');

  $('prog').style.width='100%';
  setTimeout(()=>{$('prog').style.width='0%';},400);
}

/* Early-release error: replace the image with an error message. */
function showExposureError(why, hint, l1, l2){
  S.hasImage=false;
  $('noexp').style.display='none';
  const draw=cv=>drawError(cv, why, hint, l1, l2);
  draw($('film'));
  if(S.bayContent==='image'){ $('bigFilm').style.display='block'; $('bignote').style.display='none'; draw($('bigFilm')); }
  $('eiV').textContent='—';  $('eiV').className='v';
  $('eitV').textContent='—'; $('diV').textContent='ERR'; $('diV').className='v bad';
  ['fnTL','fnTR','fnBL','fnBR'].forEach(id=>$(id).textContent='');
  $('prog').style.width='0%';
}
function drawError(cv,
                   why=['EXPOSURE SWITCH RELEASED', 'BEFORE EXPOSURE COMPLETE'],
                   hint='RE-ENGAGE ROTOR AND REPEAT',
                   l1='EXPOSURE', l2='TERMINATED'){
  cv.width=400; cv.height=500;
  const c=cv.getContext('2d');
  c.fillStyle='#000'; c.fillRect(0,0,cv.width,cv.height);
  c.textAlign='center';
  c.fillStyle='#ff3b30'; c.font='bold 30px "Share Tech Mono",monospace';
  c.fillText(l1, cv.width/2, 210);
  c.fillText(l2, cv.width/2, 248);
  c.fillStyle='#ff8a80'; c.font='14px "Share Tech Mono",monospace';
  why.forEach((s,i)=>c.fillText(s, cv.width/2, 296+i*22));
  c.fillStyle='#8a96a3'; c.font='12px "Share Tech Mono",monospace';
  c.fillText(hint, cv.width/2, 296+why.length*22+16);
}

/* ---- render stored signal: crop to exposed field, window/level, invert,
        then apply rotation + flips. Renders to any target canvas. ---- */
function computeCrop(nx,ny,mask){
  let i0=nx,i1=-1,j0=ny,j1=-1;
  for(let j=0;j<ny;j++)for(let i=0;i<nx;i++){
    if(mask[j*nx+i]){ if(i<i0)i0=i; if(i>i1)i1=i; if(j<j0)j0=j; if(j>j1)j1=j; }
  }
  if(i1<i0){ i0=0;i1=nx-1;j0=0;j1=ny-1; }   // fallback: whole detector
  return {i0,i1,j0,j1};
}
/* Render a radiograph to `target`. With no `entry` it draws the active image (S.last*);
   pass a history entry to render that one (used for the review-strip thumbnails). */
function renderRadiograph(target,entry,opts){
  const sig = entry? entry.sig : S.lastSignal;
  const nx  = entry? entry.nx  : S.nx;
  const ny  = entry? entry.ny  : S.ny;
  const mask= entry? entry.mask: S.mask;
  const subject = entry? entry.subject : S.activeSubject;
  const rescale = entry? entry.rescale : S.rescale;   // auto-rescale VOI window for this image
  const rightAtPlusX = entry? entry.rightAtPlusX!==false : S.imgRightAtPlusX!==false;
  if(!sig||!target) return;
  const {i0,i1,j0,j1}=computeCrop(nx,ny,mask);
  const cw=i1-i0+1, ch=j1-j0+1;
  // open-field normalization for log display
  let mx=0; for(let k=0;k<sig.length;k++) if(mask[k]&&sig[k]>mx) mx=sig[k]; mx=mx||1;
  const a=40, denom=Math.log(1+a);
  // DR detail enhancement: use the cached enhanced base-tone map for the active full-res
  // image; thumbnails (entry passed) render the plain log tone (cheap, detail not needed).
  const _t=(typeof window!=='undefined'&&window.__tune)||{};
  // a film whose LUT takes no detail processing (an elbow: its 1 cm band lit the margin inside the
  // skin as a bright rim and laid a sheen over the bone) shows its plain tones
  const plain = entry? entry.plain : S.imgPlain;
  const enhOn=(_t.eOn!==undefined)?_t.eOn:(S.detailEnh && !plain);
  // (opts.processed: a passed entry processed as the active image is, made fresh rather than
  // cached: the Protocol Trainer hangs films at full quality, not as thumbnails)
  const full=!entry || !!opts?.processed;
  const lat=full && S.lut?.latitude;
  const voi=lat?.voi ? (entry? entry.voi : S.voi) : null;      // (the patient's own pixels, for a latitude that asks)
  const baseArr=(enhOn && full)? (entry ? processImage(sig,nx,ny,mask,mx) : activeProcessed(sig,nx,ny,mask,mx))
    : lat ? (entry ? latitudeImage(sig,nx,ny,mask,mx,lat,voi) : activeLatitude(sig,nx,ny,mask,mx,lat,voi)) : null;
  // build cropped, windowed bitmap
  const crop=document.createElement('canvas'); crop.width=cw; crop.height=ch;
  const cctx=crop.getContext('2d'); const img=cctx.createImageData(cw,ch);
  for(let j=0;j<ch;j++)for(let i=0;i<cw;i++){
    const k=(j0+j)*nx+(i0+i);
    let v;
    if(!mask[k]) v=0;
    else { const base=baseArr? baseArr[k] : 1-Math.log(1+a*sig[k]/mx)/denom;
      v=displayTone(base, rescale); }   // (enhanced) base -> auto-rescale -> levels -> LUT
    const g=Math.round(v*255), o=(j*cw+i)*4;
    img.data[o]=img.data[o+1]=img.data[o+2]=g; img.data[o+3]=255;
  }
  cctx.putImageData(img,0,0);
  // a pasting study's ruler, burned in over the stitched image (calibrated at its COI)
  const ruler = entry? entry.ruler : S.imgRuler;
  if(ruler) drawPasteRuler(cctx, ruler, cw, ch, j0,
    ((rightAtPlusX)!==S.flipH)?-1:1, (true!==S.flipV)?-1:1);
  // orient (rotate + flip) into the target, sizing target to the exposed crop.
  // Hanging default for every voxel subject, applied before the user's adjustments:
  // the superior end (fingertips on the hand) is world +z, which the raw detector
  // mapping lands at the image BOTTOM, so flip vertically to hang it superior-up.
  // Mirror horizontally too: voxelFlips() leaves world +x as the patient's RIGHT, and
  // detV/detU put world −x (the patient's LEFT) in array column 0, so without the mirror
  // the patient's left would hang on the viewer's left. Radiographs are read as if facing
  // the patient — right on the viewer's left — for both AP and PA. This is a DISPLAY
  // mirror only; it never touches the traced geometry.
  // ...but only while the patient's right IS at world +x. A PA (rolled 180°) puts it at world
  // −x, and the fixed mirror then hung every PA chest with the heart on the viewer's LEFT. The
  // mirror follows the roll the image was taken at (laterals and obliques keep the mirror).
  const baseRot = 0, baseFlipH = rightAtPlusX, baseFlipV = true;
  const rot=(((baseRot+S.imgRot)%360)+360)%360, rot90=(rot===90||rot===270);
  target.width  = rot90? ch: cw;
  target.height = rot90? cw: ch;
  const tctx=target.getContext('2d');
  tctx.clearRect(0,0,target.width,target.height);
  tctx.save();
  tctx.translate(target.width/2, target.height/2);
  tctx.rotate(rot*Math.PI/180);
  tctx.scale((baseFlipH!==S.flipH)?-1:1, (baseFlipV!==S.flipV)?-1:1);
  tctx.drawImage(crop, -cw/2, -ch/2);
  tctx.restore();
}
/* The stitching ruler on the crop of a pasted image, before it is oriented: ticks along the edge
   that hangs on the viewer's right, every centimetre at the COI plane, numbered every 10. The
   numbers are drawn pre-flipped (sx, sy: the flips the orientation will apply) so they read the
   right way round once hung. */
function drawPasteRuler(g, ruler, cw, ch, j0, sx, sy){
  const cm=ruler.pxPerCm||10, lw=Math.max(1, cm*0.12);
  const len={ minor:cm*0.6, mid:cm*1.0, major:cm*1.6 };
  const edge = sx<0 ? 0 : cw;                            // the crop column that hangs at the right
  const inward = sx<0 ? 1 : -1;
  g.save();
  g.lineWidth=lw; g.strokeStyle='rgba(255,255,255,0.92)'; g.fillStyle='rgba(255,255,255,0.95)';
  g.shadowColor='rgba(0,0,0,0.85)'; g.shadowBlur=Math.max(1, lw*1.5);
  g.beginPath();
  g.moveTo(edge+inward*lw, -1); g.lineTo(edge+inward*lw, ch+1);   // the ruler's spine
  for(const t of ruler.ticks){
    const y=t.row-j0+0.5; if(y<0 || y>ch) continue;
    g.moveTo(edge, y); g.lineTo(edge+inward*len[t.kind], y);
  }
  g.stroke();
  g.font=`bold ${Math.max(9, Math.round(cm*1.3))}px "Share Tech Mono",monospace`;
  g.textAlign='right'; g.textBaseline='middle';
  for(const t of ruler.ticks){
    if(t.kind!=='major') continue;
    const y=t.row-j0+0.5; if(y<0 || y>ch) continue;
    g.save(); g.translate(edge+inward*(len.major+cm*0.4), y); g.scale(sx, sy);
    g.fillText(String(t.cm), 0, 0); g.restore();
  }
  g.restore();
}
/* The film on the WHOLE receptor, not cropped to the exposed field: what lies outside the field
   (anatomy that was collimated off, the field that should have been used) can then be drawn
   where it belongs. Returns map(wx, wz) -> canvas px for a point on the receptor plane (world
   cm), in the same hanging orientation renderRadiograph uses (image rotation is not applied:
   the Trainer keeps it at 0). */
function renderRadiographFull(target, entry, scale=2, padFrac=0){
  if(!entry) return null;
  const {nx, ny, mask} = entry;
  const crop=document.createElement('canvas');
  const saveRot=S.imgRot; S.imgRot=0;
  renderRadiograph(crop, entry);
  S.imgRot=saveRot;
  const {i0,i1,j0,j1}=computeCrop(nx,ny,mask);
  const eh=(entry.rightAtPlusX!==false)!==S.flipH, ev=true!==S.flipV;
  // padFrac: room around the receptor (as a fraction of its larger side) for what lies beyond it
  const pad=Math.round(padFrac*Math.max(nx,ny));
  target.width=(nx+2*pad)*scale; target.height=(ny+2*pad)*scale;
  const g=target.getContext('2d');
  g.fillStyle='#0b0e12'; g.fillRect(0,0,target.width,target.height);
  g.fillStyle='#14181d'; g.fillRect(pad*scale,pad*scale,nx*scale,ny*scale);   // the receptor
  const I0=eh? nx-1-i1 : i0, J0=ev? ny-1-j1 : j0;
  g.imageSmoothingEnabled=true;
  g.drawImage(crop, (I0+pad)*scale, (J0+pad)*scale, crop.width*scale, crop.height*scale);
  const pxU=(entry.detW||S.detW)/nx, pxV=(entry.detH||S.detH)/ny, hu=(nx-1)/2, hv=(ny-1)/2;
  return (wx, wz) => {
    const i=wx/pxU+hu, j=wz/pxV+hv;
    return [((eh? nx-1-i : i)+0.5+pad)*scale, ((ev? ny-1-j : j)+0.5+pad)*scale];
  };
}
function drawFilm(){
  if(S.mode==='fluoro'||S.mode==='us') return;   // those rooms own both monitors
  renderRadiograph($('film'));
  if(S.bayContent==='image' && S.hasImage) renderRadiograph($('bigFilm'));
  updateXrayHistogram();
}

/* Automatic rescaling (DR auto-ranging): core/displayWindow.js. A latitude that takes the patient's
   own pixels (the skull's) is windowed on the equalised tones it shows (core/equalise.js). */
function computeRescale(sig,mask,nx,field){
  const _t=(typeof window!=='undefined'&&window.__tune)||{};
  const lat=S.lut?.latitude;
  if(!(lat?.voi && field && nx)) return computeRescaleCore(sig, mask, S.lut, _t, nx);
  // (on the tone scale the film is drawn on: the field's brightest pixel, not the anatomy's)
  let mx=0; for(let k=0;k<sig.length;k++) if(field[k]&&sig[k]>mx) mx=sig[k];
  return computeRescaleCore(equalisedSignal(sig, nx, sig.length/nx, field, mask, lat), mask, S.lut, _t, nx, mx);
}

/* ---- DR-style detail (edge) enhancement ------------------------------------
   Real digital-radiography processing (Fujee MOOSICA, Agfah, General Electrons UNEEK …) applies a
   multi-frequency decomposition and boosts the mid-frequency structure band —
   bony edges, vessels, the vertebral endplates seen faintly through the heart —
   more than the fine quantum-mottle band, lifting low-contrast detail without
   amplifying noise as strongly. Here: a two-band multiscale unsharp mask on the
   log base tone. Split into fine (<r1), mid (r1..r2) and coarse (>r2) bands with
   masked box blurs, then recombine with per-band gains (mid boosted, fine gentle).
   Radii scale with the matrix so the effect is resolution-independent. Runs once
   per acquired image (cached on the signal ref), never per window/level change. */
function processImage(sig,nx,ny,mask,mx){
  const _t=(typeof window!=='undefined'&&window.__tune)||{};
  const a=40, denom=Math.log(1+a);
  const base=new Float32Array(nx*ny);
  for(let k=0;k<sig.length;k++) base[k]= mask[k]? 1-Math.log(1+a*sig[k]/mx)/denom : 0;
  const R=Math.max(nx,ny);
  const r1=Math.max(1,Math.round((_t.eR1??0.006)*R));
  const r2=Math.max(r1+1,Math.round((_t.eR2??0.030)*R));
  const gMid=_t.eGmid??2.4, gFine=_t.eGfine??0.5;
  const B1=boxBlurMasked(base,mask,nx,ny,r1);
  const B2=boxBlurMasked(base,mask,nx,ny,r2);
  const out=new Float32Array(nx*ny);
  for(let k=0;k<base.length;k++){ if(!mask[k]){ out[k]=0; continue; }
    const fine=base[k]-B1[k], mid=B1[k]-B2[k];
    out[k]=B2[k]+gMid*mid+gFine*fine; }
  return out;
}
/* Enhanced base-tone map for the active image, cached on the signal reference so
   window/level and view switches don't recompute the blurs. */
function activeProcessed(sig,nx,ny,mask,mx){
  if(!S._proc || S._proc.sig!==sig) S._proc={sig, data:processImage(sig,nx,ny,mask,mx)};
  return S._proc.data;
}
function activeLatitude(sig,nx,ny,mask,mx,lat,voi){
  if(!S._lat || S._lat.sig!==sig || S._lat.lat!==lat) S._lat={sig, lat, data:latitudeImage(sig,nx,ny,mask,mx,lat,voi)};
  return S._lat.data;
}
/* Apply auto-rescale (VOI stretch) to a base tone, using the given window. */
function rescaleTone(x,rs){
  if(!S.autoRescale || !rs) return x;
  let r=(x-rs.lo)/(rs.hi-rs.lo); return r<0?0:r>1?1:r;
}

/* ---- display look-up table (LUT) ----
   Map a (rescaled) display tone x∈[0,1] to output∈[0,1] via the current LUT: a DICOM
   SIGMOID VOI LUT (out = 1/(1+exp(-4(x-c)/w))) when the LUT is a sigmoid, else a linear
   window/level. Brightness shifts the centre, contrast scales the width. The LUT always
   applies (the toggle now only shows/hides the curve on the histogram). */
function toneMap(x, centre){
  const bright=S.lev/100, contrast=S.win/100;
  if(S.lut && S.lut.sigmoid){
    const c=(centre??S.lut.center) - bright, w=Math.max(0.05, S.lut.width/contrast);
    return 1/(1+Math.exp(-4*(x-c)/w));
  }
  const v=(x-0.5)*contrast+0.5+bright; return v<0?0:v>1?1:v;
}
/* ---- manual response-curve points (low / mid / high) ----
   The three diamonds under the histogram. Low and high are the input tones driven to
   black and to white; mid is the tone driven to 0.5, i.e. a gamma. This is the classic
   levels control, and it sits AFTER the auto-rescale on purpose: the rescale normalises
   every exposure to the same appearance, which is correct for DR but hides dose. Pulling
   the points by hand pins the mapping so two exposures can be compared as exposures. */
/* ---- the three diamonds under the histogram ----
   Not an <input type=range>: three thumbs on one track, each constrained by its
   neighbours (low < mid < high), which a native range cannot express. */
const CURVE_GAP=0.02;                                   // keep the points distinguishable
function syncCurveBar(){
  const bar=$('curveBar'); if(!bar) return;
  const c=S.curve||curveFromRescale(S.rescale);   // before the first image: the identity curve
  bar.querySelectorAll('.cb-h').forEach(h=>{ h.style.left=(c[h.dataset.pt]*100).toFixed(2)+'%'; });
  const f=$('cbFill'); if(f){ f.style.left=(c.lo*100).toFixed(2)+'%';
                              f.style.width=((c.hi-c.lo)*100).toFixed(2)+'%'; }
}
function setCurvePoint(pt,v){
  const c=S.curve||(S.curve=curveFromRescale(S.rescale));
  // Free over the whole histogram axis — the only limit is the ordering. Clamping these
  // to some "expected" sub-range would stop the toe and shoulder reaching the part of the
  // axis where the anatomy actually sits, which on a chest is the bottom fifth.
  v=Math.max(0,Math.min(1,v));
  if(pt==='lo') c.lo=Math.min(v, c.hi-CURVE_GAP);
  else          c.hi=Math.max(v, c.lo+CURVE_GAP);
  S.curveManual=true;                       // stop re-seeding: a pinned curve is the point
  syncCurveBar();
  if(S.hasImage) drawFilm();
}
/* Re-seed the handles onto the new image's own toe/inflection/shoulder — unless they have
   been dragged, in which case the pinned curve is deliberately being held across images so
   two exposures can be compared as exposures. */
function reseedCurve(){
  if(S.curveManual) return;
  S.curve=curveFromRescale(S.rescale);
  syncCurveBar();
}
function initCurveBar(){
  const bar=$('curveBar'); if(!bar) return;
  let drag=null;
  const xOf=e=>{ const r=bar.getBoundingClientRect(); return (e.clientX-r.left)/Math.max(1,r.width); };
  bar.addEventListener('pointerdown',e=>{
    const h=e.target.closest('.cb-h');
    // clicking the bare track grabs the nearest point, so the control is not fiddly
    const c=S.curve||(S.curve=curveFromRescale(S.rescale));
    const pt=h? h.dataset.pt : (Math.abs(c.lo-xOf(e))<=Math.abs(c.hi-xOf(e))?'lo':'hi');
    drag=bar.querySelector('.cb-h[data-pt="'+pt+'"]');
    drag.classList.add('drag');
    try{ bar.setPointerCapture(e.pointerId); }catch(_){}
    setCurvePoint(pt, xOf(e)); e.preventDefault();
  });
  bar.addEventListener('pointermove',e=>{ if(drag) setCurvePoint(drag.dataset.pt, xOf(e)); });
  const end=()=>{ if(drag) drag.classList.remove('drag'); drag=null; };
  bar.addEventListener('pointerup',end);
  bar.addEventListener('pointercancel',end);
  // double-click gives the image's own auto curve back, not an abstract 0/0.5/1
  bar.addEventListener('dblclick',()=>{ S.curveManual=false; reseedCurve();
                                        if(S.hasImage) drawFilm(); });
  syncCurveBar();
}

/* Where the auto-rescale + LUT put the three features for a given image. The handles are
   seeded from this, so they START on the toe, inflection and shoulder of the curve as
   drawn rather than at an abstract 0 / 0.5 / 1 that corresponds to nothing on screen. */
function curveFromRescale(rs){
  return { lo:(S.autoRescale && rs)? rs.lo : 0,
           hi:(S.autoRescale && rs)? rs.hi : 1 };
}
/* The one display mapping, in the histogram's own x units so the handles sit on the axis
   they are drawn against.

   The handles ARE the curve, rather than a second stage bolted after it: low and high are
   the window — below low everything is black, above high everything is white, so they are
   the toe and the shoulder by construction. Seeded from the auto-rescale, this reproduces
   the previous mapping exactly; dragging a handle moves the feature it sits on.

   There is deliberately no third handle for the inflection. It would set the sigmoid's
   centre, and toneMap already computes that centre as (centre - brightness) — so a mid
   handle and the Brightness slider write the same term, and the two would fight. */
function displayTone(x, rs){
  const c=S.curve||curveFromRescale(rs);
  const span=c.hi-c.lo;
  let t = span>1e-6 ? (x-c.lo)/span : (x<c.lo?0:1);
  return toneMap(t<0?0:t>1?1:t);
}
function displayCurve(x){ return displayTone(x, S.rescale); }

/* ---- display histogram + LUT response curve ----
   Draws a proper histogram (blue bars, axis ticks) of the image's base grey values,
   overlaid with the current LUT/response curve and a dashed identity diagonal so the
   sigmoid roll-off is visible. curveFn maps input tone [0,1] -> output [0,1]. */
export function drawHistogram(canvas, hist, curveFn, xlabels, voi=null){
  if(!canvas) return;
  const g=canvas.getContext('2d'), W=canvas.width, H=canvas.height;
  const padL=3, padR=3, padT=4, padB=11, pw=W-padL-padR, ph=H-padT-padB;
  g.clearRect(0,0,W,H);
  g.fillStyle='#0a0f14'; g.fillRect(0,0,W,H);
  // faint gridlines (quarters)
  g.strokeStyle='rgba(120,150,175,.12)'; g.lineWidth=1;
  for(let q=1;q<4;q++){ const gx=padL+pw*q/4; g.beginPath(); g.moveTo(gx,padT); g.lineTo(gx,padT+ph); g.stroke(); }
  // histogram bars (blue), linear counts
  let hmax=1; for(const v of hist) if(v>hmax) hmax=v;
  const n=hist.length, bw=pw/n;
  g.fillStyle='#5b83d6';
  // the values of interest the automatic rescaling found (the anatomy: the raw beam's peak and the
  // collimated-off tail left out), shaded behind the bars and bracketed along the axis
  if(voi){ const x0=padL+voi.lo*pw, x1=padL+voi.hi*pw;
    g.fillStyle='rgba(255,207,107,.08)'; g.fillRect(x0, padT, x1-x0, ph); g.fillStyle='#5b83d6'; }
  for(let x=0;x<n;x++){ const h=hist[x]/hmax*ph; if(h>0) g.fillRect(padL+x*bw, padT+ph-h, Math.max(1,bw), h); }
  if(voi){ const x0=padL+voi.lo*pw, x1=padL+voi.hi*pw, y=padT+ph-3;
    g.strokeStyle='rgba(255,207,107,.8)'; g.lineWidth=1;
    g.beginPath(); g.moveTo(x0,y-4); g.lineTo(x0,y); g.lineTo(x1,y); g.lineTo(x1,y-4); g.stroke();
    g.fillStyle='rgba(255,207,107,.9)'; g.font='7px "Share Tech Mono",monospace'; g.textAlign='center'; g.textBaseline='bottom';
    g.fillText('VOI', (x0+x1)/2, y-1); g.fillStyle='#5b83d6'; }
  // response curve + identity diagonal — visibility toggled (shape is unchanged)
  if(S.showCurve){
    g.strokeStyle='rgba(200,215,230,.35)'; g.setLineDash([3,3]); g.lineWidth=1;
    g.beginPath(); g.moveTo(padL,padT+ph); g.lineTo(padL+pw,padT); g.stroke(); g.setLineDash([]);
    g.strokeStyle='#ffcf6b'; g.lineWidth=1.8; g.beginPath();
    for(let x=0;x<=n;x++){ const out=Math.max(0,Math.min(1,curveFn(x/n)));
      const px=padL+x/n*pw, py=padT+ph-out*ph; if(x===0) g.moveTo(px,py); else g.lineTo(px,py); }
    g.stroke();
  }
  // axis baseline + x ticks (0 · mid · max) — 8-bit display scale
  g.strokeStyle='rgba(150,175,195,.5)'; g.lineWidth=1;
  g.beginPath(); g.moveTo(padL,padT+ph+0.5); g.lineTo(padL+pw,padT+ph+0.5); g.stroke();
  const lab=xlabels||['0','128','255'];
  g.fillStyle='rgba(150,175,195,.75)'; g.font='7px "Share Tech Mono",monospace'; g.textBaseline='top';
  g.textAlign='left';   g.fillText(lab[0], padL, padT+ph+2);
  g.textAlign='center'; g.fillText(lab[1], padL+pw/2, padT+ph+2);
  g.textAlign='right';  g.fillText(lab[2], padL+pw, padT+ph+2);
}
/* 256-bin histogram of the inverted log signal (the base tone before window/level),
   over the exposed field only — matches the mapping in renderRadiograph. */
function xrayHistData(){
  const {lastSignal:sig,mask}=S; if(!sig||!mask) return null;
  let mx=0; for(let k=0;k<sig.length;k++) if(mask[k]&&sig[k]>mx) mx=sig[k]; mx=mx||1;
  const a=40, denom=Math.log(1+a), hist=new Uint32Array(256);
  for(let k=0;k<sig.length;k++){ if(!mask[k]) continue;
    let t=sig[k]/mx; t=Math.log(1+a*t)/denom; let b=Math.round((1-t)*255);
    hist[b<0?0:b>255?255:b]++; }
  return hist;
}
function updateXrayHistogram(){
  const canvas=$('xrayHist'); if(!canvas) return;
  if(!S.showHist || !S.hasImage){ canvas.getContext('2d').clearRect(0,0,canvas.width,canvas.height); return; }
  const hist=xrayHistData(); if(!hist) return;
  drawHistogram(canvas, hist, displayCurve, null, S.autoRescale && S.rescale ? S.rescale : null);   // curve = auto-rescale (VOI) then LUT
}

/* ---- APR protocol picker ---------------------------------------------------
   Protocols (data/protocols.json) set kVp/mAs (APR), the anti-scatter grid, the
   display LUT, and optionally the subject model for a projection. Grouped body
   part -> region -> projection in a popup. */
function setGridUI(){
  const v=$('gridStateV'); if(v) v.textContent=S.gridOn?'IN':'OUT';
  const seg=$('gridSeg'); if(seg)[...seg.children].forEach(b=>b.classList.toggle('on',(b.dataset.grid==='on')===S.gridOn));
}
function findProtocol(part,proj){
  const gr=protocolData.groups.find(g=>g.part===part); if(!gr) return null;
  for(const rg of gr.regions){ const p=rg.projections.find(x=>x.proj===proj); if(p) return p; }
  return null;
}
function setGridFocusUI(){
  const v=$('gridFocusV'); if(v) v.textContent=S.gridFocus+' cm';
  const seg=$('gridFocusSeg'); if(seg)[...seg.children].forEach(b=>b.classList.toggle('on',+b.dataset.focus===S.gridFocus));
}
/* Keep a protocol's exposure short. The chart gives mAs; the generator chooses the current, and
   a big patient's mAs at the console's 100 mA would hold the switch for seconds (motion, and a
   very long press). Each protocol starts from 100 mA and raises it to the lowest station that
   does the exposure in half a second — starting afresh, so a lumbar's 800 mA (and with it the
   broad focal spot) does not follow the operator to the next skull. */
const MAX_EXPOSURE_S=0.5, PROTOCOL_MA=100;
function fitMa(){
  S.ma=maSteps.find(m=>m>=PROTOCOL_MA && S.mas/m<=MAX_EXPOSURE_S) ?? maSteps[maSteps.length-1];
  const maEl=$('ma'); if(maEl) maEl.value=nearestMaIdx();
}
function applyProtocol(p,part,after){
  // the set-up the projection is taken in (the AP clavicle standing at the wall stand, the hand
  // seated at the flat bucky): first, as it decides the distances the SID is held to
  if(p.room && S.mode==='xray' && S.room!==p.room) setRoom(p.room);
  S.protocol={proj:p.proj, part};
  S.kv=Math.max(40,Math.min(120,p.kv)); S.mas=p.mas; fitMa();
  applyAecPreset(p.aec);
  const kvEl=$('kv'); if(kvEl) kvEl.value=S.kv;
  const masEl=$('mas'); if(masEl) masEl.value=nearestMasIdx();
  S.gridOn=!!p.grid; setGridUI();
  S.lut=lutData.luts[p.lut]||lutData.luts.linear;
  // per-exam target EI (real APR): the deviation index is judged against the exam's own
  // target EiT, not a single number. Calibrated so a well-exposed exam reads DI≈0 with
  // the IEC 62494-1 scale (EI 100 = 1 µGy). A well-exposed PA chest at 120 kVp / 2.5 mAs /
  // grid / 180 cm reads ~300; higher-dose body/spine exams sit a little above that.
  const EI_REGION_TARGET={ 'Chest':300, 'Abdomen / Pelvis':350, 'Spine':350, 'Head':250 };
  S.eiTarget = p.targetEI ?? EI_REGION_TARGET[part] ?? 300;
  // SID + focused-grid focal length (a focused grid is used at its focal distance)
  if(p.sid){ S.sid=clampSid(p.sid);
    const sv=$('sidV'); if(sv) sv.textContent=S.sid+' cm';
    const sr=$('sidRo'); if(sr) sr.innerHTML=S.sid+'<small>cm</small>';
    S.gridFocus=gridFocusFor(S.sid); setGridFocusUI(); }
  // receptor size + orientation FIRST (this re-caps the collimation sliders) …
  if(p.det) setDetSize(p.det[0], p.det[1]);
  S.detCC=0; S.detLM=0; syncDetAngleUI();      // (a projection is set up on a flat receptor)
  if(p.orient) setDetOrient(p.orient);
  // … then the collimated field (clamped to the receptor)
  if(p.coll){ S.collX=Math.min(p.coll[0], S.detW); S.collZ=Math.min(p.coll[1], S.detH);
    const cx=$('collX'), cz=$('collZ'); if(cx) cx.value=S.collX; if(cz) cz.value=S.collZ; }
  // a pasting study (src/pasting.js) brings its own panel, and holds the field length at 43
  pastingSelect(p.paste ? { ...p.paste, proj:p.proj, mas:p.mas } : null);
  updateGeomReadouts();
  const pv=$('protocolV'); if(pv) pv.textContent=p.proj;
  refreshReadouts();
  // switch the subject model when the protocol targets one we have, THEN pose it: the pose
  // depends on the subject (its rest orientation, its flips, where its landmarks are), so it
  // cannot be applied to whatever happened to be on the table a moment ago
  const want = p.subject && VOXEL_MODELS[p.subject] ? p.subject : S.subject;
  const ticket = S.protocol;
  const done = () => {
    if (S.protocol !== ticket || S.subject !== want) return;   // superseded: a newer protocol, or a hand-picked subject
    // loading a subject sets that subject's default kV, which would overwrite the chart's: an AP
    // pelvis went out at 120 kVp instead of 80. The protocol's technique is the one asked for.
    S.kv=Math.max(40,Math.min(120,p.kv)); const kvEl=$('kv'); if(kvEl) kvEl.value=S.kv; refreshReadouts();
    applyPose(p.pose);
    pastingSync();                             // (the pasting panel's CR slider follows the pose's angle)
    applyCaliper(p);
    syncScene(); if(S.hasImage) drawFilm();
    after?.();                                 // e.g. the Trainer sets its own start pose
  };
  if (want !== S.subject || !S.voxelModel) setSubject(want).then(done);
  else done();
}

/* POSITIONING. A protocol used to set the technique and nothing else, so "Lateral chest" and
   "Mortise ankle" were both exposed in the rest pose and labelled AP. Now each projection carries
   a pose: a roll about the long axis from the subject's rest position, a central-ray angle, and
   a LANDMARK to centre on. The landmarks are measured from the models' own bone by
   tools/measure_landmarks.py — joint spaces from the cross-section, the hand and forearm by
   counting the bones each slice cuts — so an AP knee is centred on the knee, not on the middle
   of a metre-long leg.
   Centring moves the PATIENT, as a radiographer does: the receptor is fixed under the central
   ray, and the tube only travels a few centimetres. The landmark is rotated with the patient
   first, so a lateral is centred as well as an AP. */
function landmarkLocal(subject, name){
  // the textbook centring points (data/centring.json, tools/measure_centring.py: the 3rd MCP
  // JOINT, midway between the malleoli, T7, the iliac crest) are measured in the rest frame
  const cp = centringData[subject]?.[name];
  if (cp) return [cp.x, cp.y, cp.z];
  const lm = landmarkData[subject]?.[name];
  if (!lm) return null;
  if (lm.frame === 'world') return [lm.x || 0, lm.y || 0, lm.z];   // measured in the x-ray world already
  const f = voxelFlips();                                          // the same flips the phantom uses
  return [f[0] ? -lm.x : lm.x, f[1] ? -(lm.y || 0) : (lm.y || 0), f[2] ? -lm.z : lm.z];
}
const OFF_LIMIT = 55;                                              // the patient-offset sliders' range, cm (a foot at the end of a metre of leg)
const OFF_LIMIT_Z = 75;                                            // along the table: a whole child's head lies 65 cm from its middle
const TABLE_X_LIMIT = 21;                                          // the floating tabletop's cross travel, cm
// dev server only: the phantom as an exposure builds it (for timing its traces)
if (import.meta.env?.DEV) window.__buildPhantom = () => buildPhantom();
// dev server only: try a protocol pose from the console (roll, joints, centring), as applyProtocol would
if (import.meta.env?.DEV) window.__applyPose = (pose) => { applyPose(pose); syncScene(); };
// (and a whole protocol by its projection's name, as the picker applies it)
if (import.meta.env?.DEV) window.__protocol = (proj) => new Promise((done) => {
  const g = protocolData.groups.find((g) => g.regions.some((r) => r.projections.some((p) => p.proj === proj)));
  applyProtocol(findProtocol(g.part, proj), g.part, done);
});
function applyPose(pose){
  if (!pose) return;
  // (tilt: the limb raised off the table about the cross axis, + knee down; a foot taken sole-flat
  // raises the leg as a flexed knee does: -59 with the ankle plantarflexed 30 lays this one flat)
  S.objRot = { x: pose.tilt || 0, y: 0, z: pose.roll || 0 };
  S.legLift = pose.lift || null;                            // the other leg out of a cross-table beam
  S.joints = { ...(pose.joints || {}) };                    // e.g. a lateral elbow flexed 90 deg
  // the legs turned at the hips: the hip joints' rotations where the subject has them (unless the
  // pose sets them itself), the femurs alone where it has only its femoral heads
  setLegs(pose.legs || 0);
  for(const [k, v] of Object.entries(pose.joints || {})) S.joints[k]=v;
  syncLegRotUI(); renderJointUI();
  prepareJointVolume();                                     // its pose, made while the room is set
  S.angCC = pose.cc || 0; S.angLM = 0; S.tubeX = 0; S.tubeZ = 0;
  S.objOff.x = 0; S.objOff.z = 0;
  // where the landmark is once the joints are bent (an AP foot plantarflexes its foot 80 degrees,
  // and its 3rd metatarsal goes 8 cm down the table with it)
  const rest = pose.centre ? landmarkLocal(S.subject, pose.centre) : null;
  const loc = rest && poseLoc(rest);
  if (loc) {
    const w = applyMat3(objMat(), loc);                            // where the landmark sits after the roll
    const ox = -w[0];
    let oz = -w[2];
    // (pose.through: an angled central ray aimed THROUGH the point, as the Coyle elbow's 45 degrees
    // toward the shoulder is: the ray crosses the receptor's centre, so at the point's height above
    // the receptor it is that height times the angle's tangent along the table)
    if (pose.through && S.angCC) oz += (restHeight() + S.objOff.y + w[1]) * Math.tan(S.angCC * Math.PI / 180);
    const xlim = S.mode === 'xray' && S.room === 'table' ? TABLE_X_LIMIT : OFF_LIMIT;
    S.objOff.x = Math.max(-xlim, Math.min(xlim, ox));
    S.objOff.z = Math.max(-OFF_LIMIT_Z, Math.min(OFF_LIMIT_Z, oz));
  }
  // the controls show what the protocol did, so the operator can see and change it
  const setSl = (id, v, label) => { const el = $(id); if (el) el.value = v; const t = $(id + 'v'); if (t) t.textContent = label; };
  setSl('objRotX', S.objRot.x, S.objRot.x + '°'); setSl('objRotY', 0, '0°'); setSl('objRotZ', S.objRot.z, S.objRot.z + '°');
  setSl('objOffX', S.objOff.x.toFixed(1), S.objOff.x.toFixed(1) + ' cm');
  setSl('objOffZ', S.objOff.z.toFixed(1), S.objOff.z.toFixed(1) + ' cm');
  for (const id of ['tubeX', 'tubeZ', 'angLM']) { const el = $(id); if (el) el.value = 0; }
  // standing at the wall: the patient is on the floor, and the tube and bucky go up or down to the
  // landmark (at once: a protocol sets the room as it says)
  if (standing()) {
    standKey = '';
    S.objOff.z = wallStandZ();
    // (an angled ray aimed through the point, as lying down: the tube goes the other way, by the
    // point's height above the receptor times the angle's tangent — the AP axial clavicle's 25
    // degrees cephalad, mid-clavicle)
    const w = loc ? applyMat3(objMat(), loc) : [0, 0, 0];
    const lead = pose.through && S.angCC ? (restHeight() + S.objOff.y + w[1]) * Math.tan(S.angCC * Math.PI / 180) : 0;
    S.tubeZ = clampWallTube(w[2] + S.objOff.z - lead);
    S.bucky.z = S.tubeZ;
    syncCentringUI();
  }
  const cc = $('angCC'); if (cc) cc.value = S.angCC;
  updateGeomReadouts();
}
/* READ THE CHART BY THICKNESS. Trunk, spine and skull entries say what adult they are written
   for (p.cm); the patient is measured along the central ray, as with calipers, and the mAs is
   scaled at fixed kV (core/technique.js). The operator sees the measurement and the change. */
function applyCaliper(p){
  if(!p.cm) return;
  const ph=buildPhantom();
  if(!ph?.voxel || ph.geometryOnly) return;
  const {source, d}=tubeFrame();
  const bins=Spectrum.make(S.kv).bins;
  const r=sizeCorrection(ph.trace(source, d, S.sid+20), p.cm, muOverBins(bins), bins);
  if(!r) return;
  S.mas=nearestStation(p.mas*r.factor, masSteps); fitMa();
  const masEl=$('mas'); if(masEl) masEl.value=nearestMasIdx();
  refreshReadouts();
}
function openProtocolPopup(){
  const pop=$('protoPop'), body=$('protoPopBody'); if(!pop||!body) return;
  body.innerHTML=protocolData.groups.map(gr=>
    '<div class="proto-part">'+gr.part+'</div>'+
    gr.regions.map(rg=>
      '<div class="proto-region"><div class="proto-rname">'+rg.region+'</div><div class="proto-projs">'+
      rg.projections.map(p=>{ const cur=S.protocol&&S.protocol.part===gr.part&&S.protocol.proj===p.proj;
        // a pasting study needs the tracking bucky: the wall stand or the table, not a free plate
        const off=p.paste && (S.room==='detector' || S.room==='seated');
        return '<button class="proto-proj'+(cur?' on':'')+'" data-part="'+gr.part+'" data-proj="'+p.proj+'"'
          +(off?' disabled title="Wall stand or table only: the study needs the tracking bucky"':'')+'>'
          +p.proj+'<small>'+p.kv+' kVp · '+p.mas+' mAs'+(p.grid?' · grid':' · no grid')
          +(p.paste?' · wall / table':'')+'</small></button>'; }).join('')+
      '</div></div>').join('')
  ).join('');
  pop.classList.add('show');
}
function closeProtocolPopup(){ $('protoPop')?.classList.remove('show'); }

function updateDI(EI){
  // Post-exposure, an AEC console reports what it ACTUALLY delivered. Showing only the
  // backup mAs — which is all this did — makes every AEC exposure read as the same
  // technique no matter which chamber metered it, hiding the whole point of the exercise:
  // metering the mediastinum runs the tube several times longer than metering the lungs.
  if(S.aecResult){
    const m=S.aecResult.mas;
    $('masV').textContent = m.toFixed(m<10?2:0);
    const t=m/S.ma;
    $('timeV').innerHTML = t<1 ? Math.round(t*1000)+'<small>ms</small>' : t.toFixed(t<10?2:1)+'<small>s</small>';
    $('timeInline').textContent = 'AEC '+fmtTime(t)+(S.aecResult.backupHit?' · BACKUP':'');
  }
  const DI = 10*Math.log10(EI/S.eiTarget);
  S.lastDI=DI;
  $('eiV').textContent=EI;
  $('eitV').textContent=S.eiTarget;
  const diEl=$('diV'); diEl.textContent=(DI>=0?'+':'')+DI.toFixed(1);
  diEl.className='v '+(Math.abs(DI)<=1?'ok':Math.abs(DI)<=3?(DI>0?'hi':'lo'):'bad');
  $('eiV').className='v '+(Math.abs(DI)<=1?'ok':'');
}

/* PATIENT DOSE (core/patientDose.js). The focus-to-skin distance is found on the central ray,
   the way the caliper finds the thickness: the first tissue the ray meets. The log is per
   patient: a new subject starts it again, so the Σ shows what repeats cost this patient. */
function entranceFsd(phantom, src, d, maxLen=S.sid){
  if(!phantom || phantom.geometryOnly || typeof phantom.trace!=='function') return null;
  try{
    const tissueTo=(s)=>{ const L=phantom.trace(src, d, s);
      return L && L.length!=null ? caliperOf(L) : ((L?.bone||0)+(L?.soft||0)+(L?.marrow||0)); };
    return entryDistance(tissueTo, maxLen);
  }catch(_){ return null; }
}
const fmtMGy=(v)=> v==null ? '—' : (v<0.1 ? v.toFixed(3) : v<10 ? v.toFixed(2) : v.toFixed(1))+'<small>mGy</small>';
const fmtDap=(v)=> (v<10 ? v.toFixed(2) : v<100 ? v.toFixed(1) : v.toFixed(0))+'<small>µGy·m²</small>';
/* Subjects with a midline, where the marker's letter can be checked against the side it lies on.
   A single limb cannot be told left from right here, so only its placement is judged. */
const BILATERAL=new Set(['chest','skull','headneck','chestabdopelvis','wholebody','pediatric']);
function updateDoseReadout(){
  const d=S.lastDose, set=(id,h)=>{ const el=$(id); if(el) el.innerHTML=h; };
  if(!d){ set('esdV','—'); set('dapV','—'); set('dapSumV','—'); return; }
  set('esdV', fmtMGy(d.esdMGy));
  set('dapV', fmtDap(d.dapUGym2));
  const sum=S.doseLog.reduce((a,x)=>a+x.dapUGym2,0);
  set('dapSumV', fmtDap(sum)+(S.doseLog.length>1?'<small>×'+S.doseLog.length+'</small>':''));
}
/* The sandbox's sliders follow state set elsewhere (the Trainer drives the same room). */
function syncSandboxControls(){
  const set=(id,v,label)=>{ const el=$(id); if(el) el.value=v; const t=$(id+'v'); if(t&&label!=null) t.textContent=label; };
  set('objRotX', S.objRot.x, S.objRot.x+'°'); set('objRotY', S.objRot.y, S.objRot.y+'°'); set('objRotZ', S.objRot.z, S.objRot.z+'°');
  set('objOffX', S.objOff.x.toFixed(1), S.objOff.x.toFixed(1)+' cm'); set('objOffZ', S.objOff.z.toFixed(1), S.objOff.z.toFixed(1)+' cm');
  set('collX', S.collX); set('collZ', S.collZ);
  const cc=$('angCC'); if(cc) cc.value=S.angCC;
  set('tubeX', S.tubeX); set('tubeZ', S.tubeZ);
  updateGeomReadouts();
}
/* Build the 4-corner image metadata for the CURRENT technique (shown on the big
   Image view, not the small live monitor). */
function buildMeta(spec){
  const subjName=(VOXEL_MODELS[S.subject]?.title||S.subject).toUpperCase();
  return {
    tl: subjName+' · '+poseLabel(),
    tr: S.aecResult
      ? S.kv+' kVp  '+S.ma+' mA  AEC '+S.aecResult.mas.toFixed(S.aecResult.mas<10?1:0)+' mAs'
        +' ['+['l','c','r'].filter(k=>S.aecCells[k]).join('').toUpperCase()+']'
        +(S.aecResult.backupHit?'  ⚠ BACKUP':'')
      : S.kv+' kVp  '+S.ma+' mA  '+S.mas.toFixed(S.mas<10?1:0)+' mAs',
    bl: 'SID '+S.sid+'  OID '+S.oid+'cm  '+fmtTime((S.aecResult?S.aecResult.mas:S.mas)/S.ma)+'  Ē '+spec.meanE.toFixed(0)+'keV'
      +(S.lastDose ? '  ESD '+(S.lastDose.esdMGy!=null?S.lastDose.esdMGy.toFixed(S.lastDose.esdMGy<0.1?3:2)+' mGy':'—')
        +'  DAP '+S.lastDose.dapUGym2.toFixed(1)+' µGy·m²' : ''),
    br: 'DR '+S.detNx+'×'+S.detNy+'  '+S.detW+'×'+S.detH+'cm  '+(S.gridOn?'GRID '+S.gridRatio+':1':'NO GRID'),
  };
}

/* ---- image history: keep the last 10 exposures, reviewable on the Image view ---- */
const IMG_HISTORY_MAX=10;
function pushImage(signal,nx,ny,mask,meta,voi,extra){
  const rescale=computeRescale(signal,voi||mask,nx,mask);   // auto-rescale VOI window, fixed at capture
  // where the patient's RIGHT side lies after the roll, kept with the image so an older film
  // still hangs correctly when reviewed after the patient has been turned (see renderRadiograph)
  S.imgHistory.push({sig:signal, nx, ny, mask, voi:voi||mask, subject:S.subject, meta, rescale, plain: S.lut?.detail===false, rightAtPlusX: objMat()[0] > -0.5,
                     detW:S.detW, detH:S.detH, ...(extra||{})});
  while(S.imgHistory.length>IMG_HISTORY_MAX) S.imgHistory.shift();
  setActiveImage(S.imgHistory.length-1);
}
/* The detector's read-out of a dose map: its quantum and electronic noise (as computeRadiograph). */
const photonScaleFor=(pxU,pxV)=>6000 * (pxU*pxV)/(0.048*0.048);
function detectorSignal(t){
  return Detector.capture(t.dose,t.nx,t.ny,photonScaleFor(t.pxU,t.pxV),t.mask,t.direct,voiPercentile(S.protocol?.part,S.subject)).signal;
}
/* A PASTING STUDY'S IMAGE (src/pasting.js): the images, read out and stitched (matched and
   blended), go through the console's processing once — the auto-rescale, the LUT, the
   equalisation — so the long image is processed as one, with no step where one image meets the
   next. The EI is of what the receptor received. Filed in the history like any other image,
   with its ruler. */
function publishStitched(r){
  const {signal, dose, direct, mask, nx, ny, pxU, pxV, tiles}=r;
  const voi=new Uint8Array(nx*ny); let nVoi=0;
  for(let k=0;k<voi.length;k++) if(mask[k] && dose[k]<MISSED*direct[k]){ voi[k]=1; nVoi++; }
  const voiMask = nVoi>=200 ? voi : mask;
  const {EI}=Detector.capture(r.rawDose,nx,ny,photonScaleFor(pxU,pxV),mask,r.rawDirect,voiPercentile(S.protocol?.part,S.subject));
  const pa=r.paste, n=pa.n, subjName=(VOXEL_MODELS[S.subject]?.title||S.subject).toUpperCase();
  const dap=tiles.reduce((a,t)=>a+(t.doseRec?.dapUGym2||0),0);
  const aec=tiles.some((t)=>t.aec);
  const masTxt=aec ? 'AEC '+tiles.map((t)=>(t.aec?.mas??S.mas).toFixed(1)).join('/')+' mAs'
                   : S.mas.toFixed(S.mas<10?1:0)+' mAs ×'+n;
  const meta={
    tl: subjName+' · '+poseLabel()+' · PASTED ×'+n,
    tr: S.kv+' kVp  '+S.ma+' mA  '+masTxt,
    bl: 'SID '+pa.H+'  COI '+pa.coi.toFixed(1)+'cm  '+pa.lengthAtCoi.toFixed(1)+' cm  Ē '+(tiles[0]?.meanE||0).toFixed(0)+'keV'
      +'  DAP '+dap.toFixed(1)+' µGy·m²',
    br: 'DR '+nx+'×'+ny+'  '+S.detW+'×'+r.detH.toFixed(1)+'cm  '+(S.gridOn?'GRID '+S.gridRatio+':1':'NO GRID'),
  };
  S.aecResult=null;                                             // (the per-image mAs are in the meta)
  pushImage(signal,nx,ny,mask,meta,voiMask,{ detH:r.detH, ruler:r.ruler, paste:pa });
  updateDI(EI);
  updateDoseReadout();
  if(S.bayContent==='image') setContent('image');
  $('prog').style.width='100%';
  setTimeout(()=>{$('prog').style.width='0%';},400);
}
/* QC hook: the PRE-display signal of the last exposure, for measuring the line-pair
   phantom. Modulation has to be read off the detector signal, not the windowed canvas —
   brightness/contrast would rescale the very numbers being measured. */
if(typeof window!=='undefined') window.radsimQC={
  lastImage(){ const im=S.imgHistory[S.imgHistory.length-1]; if(!im) return null;
    return {nx:im.nx, ny:im.ny, sig:im.sig, mask:im.mask, subject:im.subject,
            pxU:(im.detW||S.detW)*10/im.nx, pxV:(im.detH||S.detH)*10/im.ny,    // mm per pixel
            meta:im.meta, paste:im.paste||null, aec:S.aecResult && {...S.aecResult}, mas:S.mas};
  },
  // chart calibration: set a protocol up as the sandbox would, expose it, and read the DI
  async protocol(part, proj){
    const p=findProtocol(part, proj); if(!p) return null;
    await new Promise(r=>applyProtocol(p, part, r));
    return this.expose(proj);
  },
  // expose the room as it stands
  async expose(proj){
    if(S.exposing) return null;
    S.exposing=true; try { await computeRadiograph(); } finally { S.exposing=false; }
    if(S.lastTiming) S.lastTiming.total=performance.now()-S.lastTiming.t0;
    return { proj, kv:S.kv, mas:S.mas, di:S.lastDI, aec:!!S.aecOn };
  },
  // the last exposure's time, ms, by phase
  timing(){ return S.lastTiming ? { ...S.lastTiming } : null; }
};
/* Point the render state at history[idx] and refresh the view + strip + meta. */
function setActiveImage(idx){
  if(!S.imgHistory.length){ S.histIdx=-1; S.hasImage=false; return; }
  idx=Math.max(0,Math.min(S.imgHistory.length-1,idx));
  const e=S.imgHistory[idx];
  S.histIdx=idx; S.lastSignal=e.sig; S.nx=e.nx; S.ny=e.ny; S.mask=e.mask; S.voi=e.voi;
  S.activeSubject=e.subject; S.imgMeta=e.meta; S.rescale=e.rescale; S.hasImage=true; S.imgPlain=!!e.plain;
  S.imgRightAtPlusX=e.rightAtPlusX!==false;
  S.imgRuler=e.ruler||null;
  reseedCurve();                    // handles land on THIS image's toe/inflection/shoulder
  drawFilm();
  updateImageMeta(); renderImageStrip(); updateScatterNote();
}
/* Write the active image's metadata into the big Image-view corner overlays. */
function updateImageMeta(){
  const m=S.imgMeta||{};
  const set=(id,v)=>{ const el=$(id); if(el) el.textContent=v||''; };
  set('ivTL',m.tl); set('ivTR',m.tr); set('ivBL',m.bl); set('ivBR',m.br);
}
/* Render the thumbnail strip for the image history (x-ray Image view only). */
function renderImageStrip(){
  const strip=$('imgStrip'); if(!strip) return;
  strip.innerHTML='';
  S.imgHistory.forEach((e,i)=>{
    const b=document.createElement('button');
    b.className='imgthumb'+(i===S.histIdx?' on':'');
    b.title=(e.meta?.tl||'')+'  ·  '+(e.meta?.tr||'');
    const c=document.createElement('canvas'); renderRadiograph(c,e); // full oriented render
    const t=document.createElement('canvas'); t.width=64; t.height=80;
    const tg=t.getContext('2d'); tg.fillStyle='#000'; tg.fillRect(0,0,64,80);
    const s=Math.min(64/c.width,80/c.height), w=c.width*s, h=c.height*s;
    tg.drawImage(c,(64-w)/2,(80-h)/2,w,h);
    b.appendChild(t);
    const n=document.createElement('span'); n.className='imgthumb-n'; n.textContent=i+1; b.appendChild(n);
    b.addEventListener('click',()=>setActiveImage(i));
    strip.appendChild(b);
  });
}

/* ---- compute backend (Python GPU) ---- */
const compute=new ComputeClient();
/* Ping the backend; update the status chips + enable/disable the Python buttons in
   both modes. Called at boot and whenever a toggle is pressed. */
async function refreshComputeStatus(){
  const was=!!S.computeInfo;
  S.computeInfo=await compute.health();
  if(was!==!!S.computeInfo) ctrstBackendChanged();
  const on=!!S.computeInfo, dev=on?(S.computeInfo.compute||{}):null;
  const label=on ? ((dev.device==='cuda'?(dev.name||'GPU'):'CPU')) : 'offline';
  for(const id of ['backendStatusX','backendStatusCT']){
    const el=$(id); if(!el) continue;
    el.textContent=label;
    el.classList.toggle('green', on);
  }
  // The Python button stays CLICKABLE while the backend is offline: clicking it is how the
  // public site looks for a backend (it no longer polls), so disabling it would leave no way
  // to connect at all. It is marked offline instead, and the click probes.
  for(const segId of ['backendSegX','backendSegCT']){
    const b=document.querySelector('#'+segId+' button[data-be="python"]');
    if(b){ b.disabled=false; b.classList.toggle('offline', !on);
           b.title=on ? '' : 'Compute backend offline — click to look for it'; }
  }
  // if the backend vanished while selected, drop back to the browser engine — unless
  // a backend-only model is loaded (it has no browser volume, so local can't render it),
  // or a realistic mode holds the GPU engine (it is used the moment the backend answers)
  if(!on && !S.backendOnly && !S.realistic){
    if(S.xrayBackend==='python') setBackend('xray','local');
    if(S.ct.backend==='python') setBackend('ct','local');
  }
  const dot=$('computeDot');
  if(dot){
    dot.textContent=on?'●':'○';
    dot.style.color=on?'var(--green)':'var(--muted2)';
    dot.title=on?('compute backend online — '+label):'compute backend offline (optional)';
  }
  return on;
}
// Description under the compute-engine selector — changes with the selected engine.
const COMPUTE_NOTES={
  xray:{ local:'Ray-casting runs in the browser (CPU). Switch to Python GPU to offload voxel-model projections to the compute backend.',
         python:'Voxel-model ray-casting is offloaded to the Python GPU backend. The analytic hand always computes in-browser.' },
  ct:{   local:'Scout + reconstruction run in the browser (CPU). Switch to Python GPU to offload them to the compute backend.',
         python:'Scout + reconstruction are offloaded to the Python GPU backend.' },
};
function updateComputeNote(mode){
  const el=$(mode==='xray'?'computeNoteX':'computeNoteCT'); if(!el) return;
  const val=mode==='xray'?S.xrayBackend:S.ct.backend;
  el.textContent=(COMPUTE_NOTES[mode]||{})[val]||'';
}
/* Separable box blur over a detector-sized float grid, in place. Two passes of this stand
   in for the gaussian spread of scatter on its way to the receptor; a running sum keeps it
   O(1) per pixel, so a 5 cm radius costs the same as a 1 cm one. */
function boxBlur2D(a, nx, ny, r){
  const line=new Float32Array(Math.max(nx,ny)), w=2*r+1;
  for(let y=0;y<ny;y++){                                   // horizontal
    const off=y*nx; let sum=0;
    for(let i=-r;i<=r;i++) sum+=a[off+Math.min(nx-1,Math.max(0,i))];
    for(let x=0;x<nx;x++){
      line[x]=sum/w;
      sum-=a[off+Math.min(nx-1,Math.max(0,x-r))];
      sum+=a[off+Math.min(nx-1,Math.max(0,x+r+1))];
    }
    for(let x=0;x<nx;x++) a[off+x]=line[x];
  }
  for(let x=0;x<nx;x++){                                   // vertical
    let sum=0;
    for(let i=-r;i<=r;i++) sum+=a[Math.min(ny-1,Math.max(0,i))*nx+x];
    for(let y=0;y<ny;y++){
      line[y]=sum/w;
      sum-=a[Math.min(ny-1,Math.max(0,y-r))*nx+x];
      sum+=a[Math.min(ny-1,Math.max(0,y+r+1))*nx+x];
    }
    for(let y=0;y<ny;y++) a[y*nx+x]=line[y];
  }
}
/* The scatter dial's readout. Scatter-to-primary is not a property of the dial — it also
   depends on how open the collimator is, how much patient is in the beam, and whether a
   grid is catching it. So the note reports the fraction the LAST exposure actually landed
   on, which is the number a physicist would quote, and names what is driving it. */
function updateScatterNote(){
  const v=$('scatterVal'); if(v) v.textContent=Math.round(S.scatter*100)+' %';
  const el=$('scatterNote'); if(!el) return;
  if(S.scatter===0){ el.textContent='Off: primary beam only.'; return; }
  const i=(typeof window!=='undefined')&&window.__scatterInfo;
  // the current image's: how much of its signal is scatter
  el.textContent=i && S.hasImage ? `${Math.round(i.sf*100)} % of this image's signal is scatter (S/P ${i.spr.toFixed(2)}${i.grid?', grid in':''})` : '';
}
/* ---- the realistic modes ----
   Realistic X-ray and Realistic CT are the ordinary rooms with the Python GPU engine forced on
   at its finest settings: High DR matrix; the fine-pitch detector with every physics feature and
   the full reconstruction. An experiment, run locally; online the cards are greyed out. Any mode
   change leaves them (onModeChange), back to the browser-safe defaults. */
function setRealistic(mode){
  const was=S.realistic; S.realistic=mode||null;
  document.body.classList.toggle('realistic', !!S.realistic);
  const lockLocal=(on)=>{
    for(const segId of ['backendSegX','backendSegCT']){
      const b=document.querySelector('#'+segId+' button[data-be="local"]'); if(b) b.disabled=on;
    }
  };
  if(S.realistic==='xray'){
    $('resSeg')?.querySelector('[data-res="high"]')?.click();
    setBackend('xray','python'); lockLocal(true);
    refreshComputeStatus();
    const cur=$('modeCur'); if(cur) cur.textContent='REALISTIC X-RAY';
  } else if(S.realistic==='ct'){
    $('ctDetModeSeg')?.querySelector('[data-dm="realistic"]')?.click();
    setBackend('ct','python'); lockLocal(true);
    refreshComputeStatus().then(()=>ctrstBackendChanged());
    const cur=$('modeCur'); if(cur) cur.textContent='REALISTIC CT';
  } else if(was){
    lockLocal(false);
    $('resSeg')?.querySelector('[data-res="quick"]')?.click();
    $('ctDetModeSeg')?.querySelector('[data-dm="quick"]')?.click();
    setBackend('xray','local'); setBackend('ct','local');
    ctrstBackendChanged();
  }
}
function setBackend(mode,val){
  if(mode==='xray') S.xrayBackend=val; else S.ct.backend=val;
  const seg=$(mode==='xray'?'backendSegX':'backendSegCT');
  if(seg)[...seg.children].forEach(b=>b.classList.toggle('on',b.dataset.be===val));
  updateComputeNote(mode);
}
/* A backend-only model has no volume in the browser, so it can ONLY render via the
   Python GPU engine — force it in both modes and lock out the Browser toggle. */
function applyBackendOnly(on){
  S.backendOnly=on;
  if(on){ setBackend('xray','python'); setBackend('ct','python'); }
  for(const segId of ['backendSegX','backendSegCT']){
    const seg=$(segId); if(!seg) continue;
    const local=seg.querySelector('button[data-be="local"]');
    const py=seg.querySelector('button[data-be="python"]');
    if(local) local.disabled=on;                          // can't use the browser engine
    if(on && py) py.disabled=false;                        // clickable: a click probes for the backend
  }
  if(on && !S.computeInfo){ refreshComputeStatus().then(ok=>{
    if(!ok){ const h=$('subjectHint'); if(h) h.textContent='⚠ Start the Python backend — this model needs the GPU engine.'; }
  }); }
}
function wireBackendToggles(){
  for(const [segId,mode] of [['backendSegX','xray'],['backendSegCT','ct']]){
    $(segId)?.addEventListener('click',async e=>{
      const b=e.target.closest('button'); if(!b||b.disabled) return;
      if(b.dataset.be==='python' && !S.computeInfo){
        const ok=await refreshComputeStatus();
        if(!ok){          // still offline — stay on the browser engine, and say why
          const h=$('subjectHint');
          if(h) h.textContent='Python backend not found at '+compute.base+' — run start-radsim.bat, then click again.';
          return;
        }
        if(!computePolling) startComputePoll();      // found after the poll gave up: watch it again
      }
      setBackend(mode,b.dataset.be);
    });
  }
  // CT detector design: quick preview vs realistic fixed-pitch MDCT
  $('ctDetModeSeg')?.addEventListener('click',e=>{
    const b=e.target.closest('button'); if(!b) return;
    S.ct.detMode=b.dataset.dm;
    [...$('ctDetModeSeg').children].forEach(x=>x.classList.toggle('on',x.dataset.dm===S.ct.detMode));
    const v=$('ctDetModeV'); if(v) v.textContent=S.ct.detMode==='realistic'?'888 ch · 0.625 mm':'384 ch · preview';
    // Realistic turns every physics feature ON (incl. full-resolution recon); Quick turns the
    // EXPENSIVE ones off for a real-time result. Quantum noise is not one of them — it costs
    // nothing measurable and is calibrated in both modes — so Quick keeps it: it used to switch
    // it off, and a student who touched the mode buttons got noiseless images and an ROI SD of 0.
    // Either can be overridden afterwards.
    const on=S.ct.detMode==='realistic';
    S.ct.features={ beamHardening:on, coneBeam:on, focalBlur:on, quantumNoise:true, fullRecon:on };
    syncFeatureToggles();
    updateDetWarn();
    ctApplyAcqMode();                          // reconcile detector rows with the new SSCT/MSCT state
  });
  // Individual physics-feature toggles (override the per-mode defaults).
  $('ctDetFeat')?.addEventListener('change',e=>{
    const cb=e.target.closest('input[data-feat]'); if(!cb) return;
    S.ct.features[cb.dataset.feat]=cb.checked;
    updateDetWarn();
  });
  // SSCT / MSCT acquisition-mode toggle (a two-button segment). MSCT = cone-beam z-divergent
  // rays (cross-slice bleed); SSCT = a single untilted ray, and detector rows lock to 1.
  $('ctConeSeg')?.addEventListener('click',e=>{
    const b=e.target.closest('button'); if(!b) return;
    S.ct.features.coneBeam = b.dataset.cone==='1';
    syncFeatureToggles();
    updateDetWarn();
    ctApplyAcqMode();
  });
  // Interface / vendor toggle (General Electrons vs Cannon/Toshibuzz) — changes the reposition workflow.
  $('ctIfaceSeg')?.addEventListener('click',e=>{ const b=e.target.closest('button'); if(b) ctSetIface(b.dataset.iface); });
  $('ctConsoleOpen')?.addEventListener('click',()=>ctOpenConsole());
  $('ctVendorSeg')?.addEventListener('click',e=>{ const b=e.target.closest('button'); if(b) setCtVendor(b.dataset.vendor); });
}
function setCtVendor(v){
  S.ct.vendor=v;
  [...$('ctVendorSeg').children].forEach(x=>x.classList.toggle('on',x.dataset.vendor===v));
  return ctApplyVendor();
}
// Reflect S.ct.features onto the toggle checkboxes.
function syncFeatureToggles(){
  const f=S.ct.features||{};
  document.querySelectorAll('#ctDetFeat input[data-feat]').forEach(cb=>{ cb.checked=!!f[cb.dataset.feat]; });
  const seg=$('ctConeSeg');
  if(seg) [...seg.children].forEach(b=>b.classList.toggle('on', (b.dataset.cone==='1')===!!f.coneBeam));
}
// Warn about processing time whenever any heavy feature is enabled; call out Realistic + GPU.
function updateDetWarn(){
  const w=$('ctDetWarn'); if(!w) return;
  const f=S.ct.features||{}, heavy=f.beamHardening||f.coneBeam||f.focalBlur;
  if(!heavy && S.ct.detMode!=='realistic'){ w.style.display='none'; return; }
  w.style.display='';
  w.innerHTML = S.ct.detMode==='realistic'
    ? '⚠ Realistic reconstruction with these physics features is heavy — expect long processing times. A detected GPU (Python compute engine) is strongly recommended.'
    : '⚠ The enabled physics features increase processing time. Turn them off for the fastest previews.';
}


/* ---- power injector (docs/contrast-simulation.md Phase 3) ----------------------------
   Modelled on a dual-syringe CT injector: one barrel of contrast medium, one of saline, a
   programmed sequence drawn to scale in time, and a transport bar.

   The scan delay is NOT a number you dial. You start the injector, the clock runs, and the
   enhancement you get is whatever the anatomy had reached at the moment you took the
   exposure — which is the actual skill the machine demands. Dialling "scan at 25 s" let you
   pick the answer; this makes you commit to it. */
const CTRST_EL = { conc:'ctrstConc', hr:'ctrstHr', sv:'ctrstSv',
                   cal:'ctrstCal', perf:'ctrstPerf' };
// What each access route means for the bolus. The arterial sites are estimates and the note
// says so in the same breath — the limb is not in any model's anatomy, so its transit is a
// mixing bed plus a delay, entering the segmented circulation at the named trunk vein.
const CTRST_SITE_NOTE = {
  basilic: 'The reference route: arm vein → SVC → right heart. Every timing chart '
    + 'assumes this access.',
  central: 'Catheter tip at the cavoatrial junction — no peripheral veins to cross, so '
    + 'arrival is the earliest and sharpest the circulation can produce.',
  radial: 'Arterial access: the bolus must cross the forearm capillary bed before it can '
    + 'return. The forearm is not in this anatomy — estimated as an 80 mL bed + 5 s '
    + 'vessel run, rejoining at the SVC. Expect a later, blunter peak.',
  femoral: 'Arterial access: the bolus crosses the leg and returns via the IVC. The leg is '
    + 'not in this anatomy — estimated as a 150 mL bed + 8 s run. The latest, most '
    + 'dispersed arrival of the four.',
};
let ctrstTimer = null;

/* Injection line pressure, Poiseuille through the 2.5 m coiled line and a 20 G cannula.
   Real physics rather than decoration: it is why 8 mL/s of 400 mgI/mL through a small
   cannula is a genuine constraint, and the fourth-power radius term is what makes cannula
   choice matter more than anything else on the panel. Viscosity is for 37 degC. */
const CONTRAST_ETA = [[240, 0.0030], [300, 0.0049], [350, 0.0080], [400, 0.0120]];  // Pa.s
function injViscosity(conc){
  const t = CONTRAST_ETA;
  if(conc <= t[0][0]) return t[0][1];
  for(let i=1;i<t.length;i++){
    if(conc <= t[i][0]){
      const f=(conc-t[i-1][0])/(t[i][0]-t[i-1][0]);
      return t[i-1][1]+(t[i][1]-t[i-1][1])*f;
    }
  }
  return t[t.length-1][1];
}
function injPressureBar(rate_ml_s, conc){
  const eta=injViscosity(conc), Q=rate_ml_s*1e-6;             // m^3/s
  const seg=(L,r)=> 8*eta*L*Q/(Math.PI*Math.pow(r,4));        // Pa
  return (seg(2.5, 0.75e-3) + seg(0.032, 0.40e-3)) / 1e5;     // line + cannula, Pa -> bar
}

/* The programmed sequence: an optional start delay, the contrast bolus, the saline chaser. */
function ctrstPhases(){
  const P=S.contrast.params;
  // Every phase is always present, even at zero, because the bar is the only place a phase
  // can be programmed — a segment that vanishes when you set it to 0 cannot be set back.
  return [
    {kind:'delay', t:P.delay_s, ml:0, rate:0},
    {kind:'cm',    t:P.volume_ml/Math.max(P.rate_ml_s,.1),        ml:P.volume_ml, rate:P.rate_ml_s},
    {kind:'cm2',   t:P.volume2_ml/Math.max(P.rate2_ml_s,.1),      ml:P.volume2_ml, rate:P.rate2_ml_s},
    {kind:'nacl',  t:P.saline_ml/Math.max(P.saline_rate_ml_s,.1), ml:P.saline_ml, rate:P.saline_rate_ml_s},
  ];
}
const ctrstTotalTime = () => ctrstPhases().reduce((a,p)=>a+p.t, 0);
const fmtClock = (sec)=>{
  const s=Math.max(0,Math.floor(sec));
  return String(Math.floor(s/60)).padStart(2,'0')+':'+String(s%60).padStart(2,'0');
};

/* What the injector is doing now: 'iodine' while a contrast phase runs, 'saline' during the chaser,
   'idle' when it is on and nothing flows (before the start, in the start delay, after the chaser),
   null when it is off. For the tab's chevrons (tabActivity). */
function ctrstFlow(){
  if(!S.contrast?.on) return null;
  const t=ctrstClock(); if(t==null) return 'idle';
  let a=0;
  for(const p of ctrstPhases()){ if(t<a+p.t) return p.kind==='nacl' ? 'saline' : p.kind==='delay' ? 'idle' : 'iodine'; a+=p.t; }
  return 'idle';
}
/* The pull-out tabs say which of their features is at work (styles.css .ctrst-tab[data-live]). */
function tabActivity(){
  const set=(id,v)=>{ const t=$(id); if(!t) return; if(v){ if(t.dataset.live!==v) t.dataset.live=v; } else if(t.dataset.live) delete t.dataset.live; };
  set('ctrstTab', ctrstFlow());
  set('giTab', S.barium?.on ? 'barium' : null);
  set('palpTab', palpatedKeys().length ? 'palp' : null);
}
/* ---- the running clock -------------------------------------------------------------- */
function ctrstClock(){
  const R=S.contrast.run;
  return R.t0==null ? null : (performance.now()-R.t0)/1000;
}
function ctrstStart(){
  const R=S.contrast.run;
  R.t0=performance.now(); R.latched=null;
  S.contrast.scanTime=0; S.contrast.lut=null; S.contrast.lutT=null;
  if(!R.timer) R.timer=setInterval(ctrstTick, 100);
  ctrstRenderRun(); ctrstDrawCurve();
}
function ctrstReset(){
  const R=S.contrast.run;
  if(R.timer){ clearInterval(R.timer); R.timer=null; }
  R.t0=null; R.latched=null;
  S.contrast.scanTime=0; S.contrast.lut=null; S.contrast.lutT=null;
  ctrstRenderRun(); ctrstDrawCurve();
}
function ctrstTick(){
  const t=ctrstClock();
  if(t==null) return;
  if(S.contrast.run.latched==null){
    S.contrast.scanTime=Math.min(t, 90);
    S.contrast.lut=null; S.contrast.lutT=null;
  }
  ctrstRenderRun(); ctrstDrawCurve();
  if(t>150){ const R=S.contrast.run; clearInterval(R.timer); R.timer=null; }   // stop ticking, keep the time
}
/* Freeze the acquisition time at the instant the tube fires. Everything downstream — the
   x-ray projection, every CT slice — reads S.contrast.scanTime, so latching here is what
   ties the image to the delay the operator actually achieved. */
function ctrstLatch(){
  const t=ctrstClock();
  if(t==null) return null;
  return ctrstSetAcq(t);
}
/* Put the acquisition at an explicit injector time. A multiphase CT needs this: each group
   fires at its own moment in the bolus, and that moment is a SIMULATED time — the couch move,
   the programmed delay, the breath-hold and the previous groups' scan time — not the wall
   clock, which also counts however long the browser spent reconstructing. */
function ctrstSetAcq(t){
  if(t==null || S.contrast.run.t0==null) return null;
  S.contrast.run.latched=Math.min(t, 90);
  S.contrast.scanTime=S.contrast.run.latched;
  S.contrast.lut=null; S.contrast.lutT=null;
  ctrstRenderRun();
  return S.contrast.run.latched;
}

function ctrstReadUI(){
  const v=(k)=> +$(CTRST_EL[k]).value;
  const P=S.contrast.params;
  P.conc_mgi_ml=v('conc');
  // Cardiac output is what the haemodynamics depend on; heart rate is what a student
  // changes. CO = HR x stroke volume, so expose both and derive the one the solver wants.
  P.cardiac_output_l_min=v('hr')*v('sv')/1000;
  P.vessel_scale=v('cal'); P.perfusion_scale=v('perf');
  $('ctrstConcV').textContent=P.conc_mgi_ml+' mgI/mL';
  $('ctrstHrV').textContent=v('hr')+' bpm';
  $('ctrstSvV').textContent=v('sv')+' mL';
  $('ctrstCalV').textContent=P.vessel_scale.toFixed(2)+'×';
  $('ctrstPerfV').textContent=P.perfusion_scale.toFixed(2)+'×';
  $('ctrstTotal').textContent=(P.volume_ml+P.volume2_ml+P.saline_ml)+' ml total';
  $('ctrstDur').textContent=fmtClock(ctrstTotalTime());
  // both contrast phases carry iodine; peak pressure is whichever phase runs fastest
  $('ctrstInjNote').textContent=((P.volume_ml+P.volume2_ml)*P.conc_mgi_ml/1000).toFixed(1)
    +' g iodine · peak line pressure '
    +injPressureBar(Math.max(P.rate_ml_s, P.volume2_ml>0?P.rate2_ml_s:0),P.conc_mgi_ml).toFixed(1)+' bar';
  $('ctrstCoNote').textContent='cardiac output '+P.cardiac_output_l_min.toFixed(1)+' L/min'
    +' · calibre scales transit time, perfusion scales organ uptake';
  ctrstRenderBar();
}

/* Phase bar, drawn to scale in time. */
function ctrstRenderBar(){
  const el=$('ctrstBar'); if(!el) return;
  const ph=ctrstPhases(), tot=Math.max(ctrstTotalTime(),.1);
  el.innerHTML=ph.map(p=>{
    const lab=p.kind==='delay' ? 'Delay' : p.ml+' ml';
    const sub=p.kind==='delay' ? fmtClock(p.t) : p.rate.toFixed(1)+' mL/s · '+p.t.toFixed(1)+'s';
    // grow in proportion to duration, but never below a tappable width
    return `<button class="inj-seg ${p.kind}" data-phase="${p.kind}" `
         + `style="flex:${Math.max(p.t,0.01)} 1 0"><div>${lab}</div><small>${sub}</small></button>`;
  }).join('');
  const editable = S.contrast.on && !ctrstBlocker() && !S.contrast.static;
  el.querySelectorAll('.inj-seg').forEach(b=>{
    b.disabled=!editable;
    b.addEventListener('click',()=>kpadOpen(b.dataset.phase));
  });
}

/* Live readouts while the injector runs. */
function ctrstRenderRun(){
  if(!$('ctrstElapsed')) return;
  const P=S.contrast.params, t=ctrstClock(), R=S.contrast.run;
  const tot=ctrstTotalTime();
  $('ctrstElapsed').textContent = t==null ? '00:00' : fmtClock(t);
  $('ctrstProg').style.width = t==null ? '0%' : Math.min(100, t/Math.max(tot,.1)*100)+'%';
  // delivered volume: walk the programmed phases up to the elapsed time
  let cm=0, na=0, left=t==null?0:t;
  for(const p of ctrstPhases()){
    const d=Math.min(Math.max(left,0), p.t);
    if(p.kind==='cm') cm+=d*p.rate;
    if(p.kind==='nacl') na+=d*p.rate;
    left-=p.t;
  }
  const inj = t!=null && t<tot; Sound.ct.injector(inj && S.mode==='ct');
  $('ctrstPress').textContent = (inj ? injPressureBar(P.rate_ml_s,P.conc_mgi_ml) : 0).toFixed(1)+' bar';
  $('ctrstDeliv').innerHTML = Math.round(cm)+' ml CM &nbsp;·&nbsp; '+Math.round(na)+' ml NaCl delivered';
  const go=$('ctrstGo');
  go.classList.toggle('running', t!=null);
  go.textContent = t==null ? '▶' : (inj ? '● INJECTING' : '● RUNNING');
  $('ctrstReset').disabled = t==null;
}

function ctrstStatus(msg, cls){
  const el=$('ctrstStatus'); if(!el) return;
  el.textContent=msg; el.className='ctrst-status'+(cls?' '+cls:'');
}

/* Re-solve, debounced. */
function ctrstQueueSolve(){
  if(!S.contrast.on) return;
  clearTimeout(ctrstTimer);
  ctrstStatus('Solving haemodynamics…','busy');
  ctrstTimer = setTimeout(async ()=>{
    const ok = await contrastSolve();
    if(!ok){
      S.contrast.on=false; ctrstApply(true);
      ctrstStatus(S.contrast.error || 'Solve failed.','err');
    } else {
      ctrstApply(true);          // the timeline now exists, so START can arm
      ctrstStatus(S.contrast.static
        ? 'Preset timeline loaded. Press START, then take the exposure when the timing is right.'
        : 'Ready. Press START, then take the exposure when the timing is right.');
    }
    S.contrast.lut=null; S.contrast.lutT=null;
    ctrstDrawCurve(); refreshReadouts();
  }, 350);
}


/* Enhancement of one vessel at a given time on the injector clock, as an ROI would read it.
   The CT console's bolus-tracking series calls this; it is a pure read of the timeline, so it
   needs no solve and works on the shipped preset too. */
export function contrastVesselHU(vesselId, t){
  const tl=S.contrast.timeline; if(!tl) return 0;
  const f=tl.vessels.get(vesselId); if(!f) return 0;
  const i=Math.max(0, Math.min(tl.nT-1, Math.round(t)));
  let m=0; const a=i*tl.nS;
  for(let k=0;k<tl.nS;k++) if(f[a+k]>m) m=f[a+k];
  return m * BodyMaterials.huPerMgIml(70);
}

/* Predicted enhancement + where the clock currently is. */
function ctrstDrawCurve(){
  const cv=$('ctrstCurve'); if(!cv) return;
  const g=cv.getContext('2d'), W=cv.width, H=cv.height;
  g.clearRect(0,0,W,H); g.fillStyle='#070a0d'; g.fillRect(0,0,W,H);
  const tl=S.contrast.timeline, TMAX=90;
  const K=BodyMaterials.huPerMgIml(70);        // dHU per mgI/mL at a 120 kVp effective energy
  const pad={l:26,r:6,t:8,b:14}, pw=W-pad.l-pad.r, ph=H-pad.t-pad.b, HMAX=520;
  g.lineWidth=1; g.font='8px monospace';
  for(let hu=0; hu<=HMAX; hu+=130){
    const y=pad.t+ph-hu/HMAX*ph;
    g.strokeStyle='#1b232b'; g.beginPath(); g.moveTo(pad.l,y); g.lineTo(W-pad.r,y); g.stroke();
    g.fillStyle='#5a6570'; g.fillText(String(hu), 3, y+3);
  }
  for(let t=0;t<=TMAX;t+=15){
    const x=pad.l+t/TMAX*pw;
    g.strokeStyle='#1b232b'; g.beginPath(); g.moveTo(x,pad.t); g.lineTo(x,pad.t+ph); g.stroke();
    if(t){ g.fillStyle='#5a6570'; g.fillText(t+'s', x-7, H-3); }
  }
  if(tl){
    const line=(series,col)=>{
      g.strokeStyle=col; g.lineWidth=1.6; g.beginPath();
      for(let t=0;t<tl.nT && t<=TMAX;t++){
        const x=pad.l+t/TMAX*pw, y=pad.t+ph-Math.min(series(t)*K,HMAX)/HMAX*ph;
        if(t) g.lineTo(x,y); else g.moveTo(x,y);
      }
      g.stroke();
    };
    // a vessel enhances unevenly along its length, so plot its peak — the number a
    // bolus-tracking ROI would read
    const vmax=(id)=>{ const f=tl.vessels.get(id); if(!f) return ()=>0;
      return (t)=>{ let m=0; const a=t*tl.nS; for(let k=0;k<tl.nS;k++) if(f[a+k]>m) m=f[a+k]; return m; }; };
    const org=(id)=>{ const f=tl.organs.get(id); return f?((t)=>f[t]):()=>0; };
    line(vmax(29),'#ff7d7d'); line(vmax(30),'#7dc4ff');
    line(org(11),'#c79bff');  line(org(13),'#8fe08f');
  } else {
    g.fillStyle='#4a5560'; g.font='9px monospace';
    g.fillText('turn contrast on to solve', pad.l+38, pad.t+ph/2);
  }
  const mark=(t,col,solid)=>{
    const x=pad.l+Math.min(t,TMAX)/TMAX*pw;
    g.strokeStyle=col; g.lineWidth=1.5;
    if(!solid) g.setLineDash([3,3]);
    g.beginPath(); g.moveTo(x,pad.t-3); g.lineTo(x,pad.t+ph+3); g.stroke();
    g.setLineDash([]);
    if(solid){ g.fillStyle=col; g.beginPath();
      g.moveTo(x,pad.t-3); g.lineTo(x-4,pad.t-8); g.lineTo(x+4,pad.t-8); g.closePath(); g.fill(); }
  };
  // The running clock is the ONLY cue for when to fire — no target is drawn, because
  // judging the moment against the curve is the exercise. The amber mark appears only
  // after an exposure, as feedback on where you actually landed.
  const live=ctrstClock(), R=S.contrast.run;
  if(live!=null) mark(live, R.latched==null ? '#4fd06a' : '#3a4a55', R.latched==null);
  if(R.latched!=null) mark(R.latched,'#ffb23e',true);
}

/* Why contrast cannot run right now, or null if it can.

   Note what is NOT a blocker: the compute-engine choice. The browser ray-caster renders the
   iodine column perfectly well — what needs the Python service is the haemodynamic SOLVE,
   which has no JS implementation. Gating on the engine toggle would take away a combination
   that works. The gate is service reachability. */
// the haemodynamic solver (a reprogrammable injector) is Realistic CT's, on the Python backend
const contrastLive=()=>!!S.computeInfo && S.realistic==='ct' && !S.voxelModel?.vesselsFrom;
function ctrstBlocker(){
  const vm=S.voxelModel;
  if(!vm || !vm.hasVessels)
    return ['Contrast unavailable — '+S.subject+' has no vessel map (build_vessels not run)'];
  if(!contrastLive() && !(vm.hasPresetContrast))
    return ['Contrast unavailable: this model ships no preset timeline'];
  return null;
}

function ctrstApply(keepStatus){
  const panel=$('ctrstPanel'); if(!panel) return;
  const blocked=ctrstBlocker();
  // Grey the tab itself, not just the controls inside: the honest signal belongs on the
  // closed panel. When blocked the tab is inert and the reason lives in its tooltip only.
  panel.classList.toggle('blocked', !!blocked);
  $('ctrstTab').title = blocked ? blocked[0] : 'Contrast injector';
  if(blocked){ panel.classList.remove('open'); syncFlyouts(); }
  panel.classList.toggle('armed', S.contrast.on);
  $('ctrstOn').classList.toggle('on', S.contrast.on);
  $('ctrstOn').textContent = S.contrast.on ? 'ON' : 'OFF';
  // Editable only when a live solver is behind it. On the shipped preset the protocol is
  // fixed, so every control that would change it is locked — a slider that silently does
  // nothing is worse than one that is visibly unavailable.
  const live = S.contrast.on && !blocked;
  const editable = live && !S.contrast.static;
  Object.values(CTRST_EL).forEach(id=>{ const el=$(id); if(el) el.disabled=!editable; });
  // The site select follows `live`, not `editable`: presets ship one timeline per site, so
  // switching access still works without the service. Individual options grey out when the
  // model's manifest lacks that site's file (an old single-preset model).
  const siteEl=$('ctrstSite');
  if(siteEl){
    siteEl.disabled = !live;
    const sites=(S.voxelModel && S.voxelModel.presetSites) || [];
    [...siteEl.options].forEach(o=>{
      o.disabled = S.contrast.static && !sites.includes(o.value); });
  }
  const lock=$('ctrstLock');
  if(lock){
    lock.style.display = (live && S.contrast.static) ? '' : 'none';
    lock.textContent = 'Preset timeline: the injection protocol is fixed. The injection site '
      + 'still switches, as each site has its own solved timeline, and timing, scanning and bolus '
      + 'tracking all work. Reprogramming the injector is part of Realistic CT.';
  }
  ctrstRenderBar();          // the phase buttons take their enabled state from `editable` too
  $('ctrstGo').disabled = !live || !S.contrast.timeline;
  $('ctrstOn').disabled = !!blocked;
  if(!live) ctrstReset();
  if(!blocked && !keepStatus && !S.contrast.on) ctrstStatus('Contrast off. Unenhanced scans are unaffected.');
  ctrstRenderRun(); ctrstDrawCurve();
}

/* The service can come and go while the panel is open, so re-evaluate on every health poll.
   Contrast that is already solved keeps working — the timeline is client-side by then. */
function ctrstBackendChanged(){
  if(!$('ctrstPanel')) return;
  if(S.contrast.on && !contrastLive() && !S.contrast.timeline){ S.contrast.on=false; }
  // Service back: unlock. The preset timeline stays in place until something is actually
  // changed, so the image on screen does not silently move under the user.
  if(contrastLive() && S.contrast.static) S.contrast.static=false;
  ctrstApply(true);
}


/* ---- injector phase keypad -----------------------------------------------------------
   Tap a phase on the bar, type the value. A number is entered rather than nudged because
   97 mL is twenty-four presses away from 100 on a +/- key — which is exactly why the real
   console puts a keypad here and not a pair of arrows. */
const KPAD = {
  cm:    { title:'CM', fields:[
            {k:'volume_ml',       lab:'Volume',    unit:'mL',   min:1,   max:200, dp:0},
            {k:'rate_ml_s',       lab:'Flow rate', unit:'mL/s', min:0.1, max:10,  dp:1}] },
  cm2:   { title:'CM · phase 2', fields:[
            {k:'volume2_ml',      lab:'Volume',    unit:'mL',   min:0,   max:200, dp:0},
            {k:'rate2_ml_s',      lab:'Flow rate', unit:'mL/s', min:0.1, max:10,  dp:1}] },
  nacl:  { title:'NaCl', fields:[
            {k:'saline_ml',       lab:'Volume',    unit:'mL',   min:0,   max:100, dp:0},
            {k:'saline_rate_ml_s',lab:'Flow rate', unit:'mL/s', min:0.1, max:10,  dp:1}] },
  delay: { title:'Delay', fields:[
            {k:'delay_s',         lab:'Start delay', unit:'s',  min:0,   max:60,  dp:0}] },
};
let kpadState=null;      // { phase, fields:[{spec, text}], sel }

function kpadRender(){
  const box=$('kpadFields');
  box.innerHTML=kpadState.fields.map((f,i)=>{
    const sp=f.spec;
    return `<div class="kpad-f${i===kpadState.sel?' sel':''}" data-i="${i}">`
         + `<div class="fmeta"><b>${sp.lab}</b>Min ${sp.min} ${sp.unit}<br>Max ${sp.max} ${sp.unit}</div>`
         + `<div class="fv">${f.text===''?'—':f.text} <small>${sp.unit}</small></div></div>`;
  }).join('');
  box.querySelectorAll('.kpad-f').forEach(el=>{
    el.addEventListener('click',()=>{
      kpadState.sel=+el.dataset.i;
      kpadState.fields[kpadState.sel].fresh=true;   // its first key replaces too
      kpadRender();
    });
  });
}
function kpadOpen(phase){
  const spec=KPAD[phase]; if(!spec) return;
  const P=S.contrast.params;
  kpadState={ phase, sel:0,
    // `fresh` marks a field still showing its stored value: the first digit typed replaces
    // it outright. Appending to the existing number is almost never what is wanted — you are
    // entering 65, not 10065 — so the console overwrites and offers a clear key instead.
    fields: spec.fields.map(sp=>({ spec:sp, text:String(+P[sp.k].toFixed(sp.dp)), fresh:true })) };
  $('kpadTitle').textContent=spec.title;
  kpadRender();
  $('kpad').className='kpad open '+phase;      // header rule takes the phase colour
}
function kpadClose(){ $('kpad').className='kpad'; kpadState=null; }
function kpadKey(k){
  if(!kpadState) return;
  const f=kpadState.fields[kpadState.sel];
  if(k==='bs'){ f.text=''; f.fresh=false; }                    // clear, not backspace
  else if(k==='.'){
    if(f.fresh){ f.text='0'; f.fresh=false; }
    if(f.spec.dp>0 && !f.text.includes('.')) f.text=(f.text||'0')+'.';
  } else {
    if(f.fresh){ f.text=''; f.fresh=false; }                   // first key replaces
    f.text=(f.text==='0'?'':f.text)+k;
  }
  kpadRender();
}
function kpadCommit(){
  if(!kpadState) return;
  const P=S.contrast.params;
  for(const f of kpadState.fields){
    const sp=f.spec, v=parseFloat(f.text);
    // An out-of-range or empty entry is clamped rather than rejected: the min/max are beside
    // the field, so the corrected number is visible feedback, not a silent swap.
    P[sp.k]=isFinite(v) ? Math.max(sp.min, Math.min(sp.max, v)) : sp.min;
  }
  kpadClose();
  if(S.contrast.run.t0!=null) ctrstReset();     // cannot reprogram a running injection
  ctrstReadUI(); ctrstQueueSolve();
}
function initKeypad(){
  $('kpadKeys').querySelectorAll('button').forEach(b=>
    b.addEventListener('click',()=>kpadKey(b.dataset.k)));
  $('kpadDel').addEventListener('click',()=>{
    if(kpadState){ kpadState.fields[kpadState.sel].text=''; kpadRender(); }
  });
  $('kpadOk').addEventListener('click', kpadCommit);
  $('kpadCancel').addEventListener('click', kpadClose);
  $('kpad').addEventListener('click',e=>{ if(e.target.id==='kpad') kpadClose(); });
  document.addEventListener('keydown',e=>{
    if(!$('kpad').classList.contains('open')) return;
    if(e.key==='Escape') kpadClose();
    else if(e.key==='Enter') kpadCommit();
    else if(/^[0-9]$/.test(e.key)) kpadKey(e.key);
    else if(e.key==='.') kpadKey('.');
    else if(e.key==='Backspace') kpadKey('bs');
    else if(e.key==='Tab' && kpadState){ e.preventDefault();
      kpadState.sel=(kpadState.sel+1)%kpadState.fields.length;
      kpadState.fields[kpadState.sel].fresh=true; kpadRender(); }
  });
}

/* The left flyouts share an edge: whenever one is open, every tab on that rail slides out
   with it so no tab is left sitting over the open panel. */
function syncFlyouts(){
  document.body.classList.toggle('lflyout', !!document.querySelector('.ctrst.open'));
}
function initContrastPanel(){
  const panel=$('ctrstPanel');
  $('ctrstTab').addEventListener('click',()=>{
    if(panel.classList.contains('blocked')) return;      // inert while unavailable
    panel.classList.toggle('open');
    syncFlyouts();
    if(panel.classList.contains('open')) ctrstDrawCurve();
  });
  $('ctrstOn').addEventListener('click', async ()=>{
    S.contrast.on = !S.contrast.on;
    ctrstApply();
    if(S.contrast.on) ctrstQueueSolve();
    else { S.contrast.lut=null; S.contrast.lutT=null; refreshReadouts(); }
  });
  ['conc','hr','sv','cal','perf'].forEach(k=>{
    $(CTRST_EL[k]).addEventListener('input',()=>{
      if(S.contrast.run.t0!=null) ctrstReset();   // cannot reprogram a running injection
      ctrstReadUI(); ctrstQueueSolve();
    });
  });
  // The access site is deliberately NOT in CTRST_EL: on a preset it must stay switchable,
  // because each site ships its own solved timeline — the route changes the topology of the
  // solve, which no amount of parameter-locking captures.
  $('ctrstSite')?.addEventListener('change', e=>{
    const C=S.contrast;
    C.params.site = e.target.value;
    $('ctrstSiteNote').textContent = CTRST_SITE_NOTE[C.params.site] || '';
    if(C.run.t0!=null) ctrstReset();              // a new access is a new injection
    if(!C.on) return;
    C.timeline=null; C.lut=null; C.lutT=null;
    ctrstQueueSolve();
  });
  if($('ctrstSiteNote')) $('ctrstSiteNote').textContent = CTRST_SITE_NOTE.basilic;
  $('ctrstGo').addEventListener('click', ctrstStart);
  $('ctrstReset').addEventListener('click', ctrstReset);
  initKeypad();
  ctrstReadUI(); ctrstApply();
}

// Drive the injector from a script or a test.
window.radsimContrast={
  state:()=>S.contrast,
  async enable(params){
    Object.assign(S.contrast.params, params||{});
    S.contrast.on=true;
    const ok=await contrastSolve();
    ctrstApply(true);
    if(!ok) S.contrast.on=false;
    return ok ? S.contrast.timeline : S.contrast.error;
  },
  disable(){ S.contrast.on=false; ctrstApply(); },
  start:()=>ctrstStart(),
  reset:()=>ctrstReset(),
  latch:()=>ctrstLatch(),
  vesselHU:(id,t)=>contrastVesselHU(id,t),
  clock:()=>ctrstClock(),
  // Acquisition timing for the selected CT scan group — a helical scan images each slice at
  // its own moment, which is the whole point of per-slice timing.
  ctTiming(){
    const g=(S.ct.groups||[])[S.ct.sel||0]; if(!g) return null;
    const lo=S.ct.scanStart, hi=lo+S.ct.scanLen, n=12;
    const pos=Array.from({length:n},(_,i)=>lo+(hi-lo)*i/(n-1));
    return { mmPerSec:+couchSpeedMMps(g).toFixed(1), lenMM:+(hi-lo).toFixed(0),
             t:pos.map((_,i)=>+sliceTime(g,pos,i,S.contrast.scanTime).toFixed(2)) };
  },
};

function initExtras(){
  wireBackendToggles();
  syncFeatureToggles();
  updateComputeNote('xray'); updateComputeNote('ct'); updateDetWarn(); updateScatterNote();
  startComputePoll();
  greyRealisticCards();
}
/* WHEN TO LOOK FOR THE BACKEND. It used to be fetched every 5 s, forever, on every page — the
   public site included, where no visitor has a backend, so each one logged a refused
   connection every five seconds and asked the browser to reach into their local network.
   Now: on the public site, never on its own — the Python button probes when clicked. On a
   local checkout (where start-radsim.bat runs the backend) it is still polled, so the button
   lights up when the server comes up, but not while the tab is hidden, and backing off to a
   minute while it stays down. */
// the process animations: a film of each mode's whole process, loaded only when asked for
document.querySelectorAll('#homeScreen .hc-anim').forEach((b)=>b.addEventListener('click',(e)=>{
  e.stopPropagation();
  import('./anim/player.js').then((m)=>m.openAnimation(b.dataset.anim));
}));
// the fluoroscopy card's surgical films: a chooser of them, each opened by its id
document.querySelectorAll('#homeScreen .hc-surg').forEach((b)=>b.addEventListener('click',(e)=>{
  e.stopPropagation();
  import('./anim/player.js').then((m)=>m.openSurgicalMenu(b));
}));
const COMPUTE_LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)
  || !!import.meta.env.VITE_COMPUTE_URL;
// The realistic modes need the Python backend, which only a local run has: online their cards
// are greyed out, inert, and say so.
function greyRealisticCards(){
  if(COMPUTE_LOCAL) return;
  document.querySelectorAll('#homeScreen .home-card[data-real]').forEach((c)=>{
    c.classList.add('hc-dev');
    c.querySelectorAll('button').forEach((b)=>{ b.disabled=true; });
    if(!c.querySelector('.hc-badge')){
      const t=document.createElement('div'); t.className='hc-badge'; t.textContent='Local only'; c.prepend(t);
    }
  });
}
// (each miss is a failed request the browser logs, a line a minute for as long as the page was
// open: three misses in a row and the backend is taken as not running; the Python button's click
// still probes for one started later, and a found backend is watched again)
const COMPUTE_GIVE_UP=3;
function startComputePoll(){
  if(!COMPUTE_LOCAL) return;
  let fails=0;
  const tick=async()=>{
    if(!document.hidden){ const ok=await refreshComputeStatus(); fails=ok?0:fails+1; }
    if(fails>=COMPUTE_GIVE_UP){ computePolling=false; return; }
    setTimeout(tick, fails ? 5000*2**fails : 5000);
  };
  computePolling=true; tick();
}
let computePolling=false;

/* ---- boot ---- */
window.addEventListener('load',()=>{
  initScene(); bind(); refreshReadouts(); updateGeomReadouts(); applyDet(); syncScene();
  Sound.init(); initExtras(); initContrastPanel(); initGIPanel(); initPalpPanel();
  setInterval(tabActivity, 250);
  // CT mode lives in its own module; give it the handles it needs from the app glue.
  initCT({ THREE, RoundedBoxGeometry, S, $, three, Sound, onModeChange: (m) => { trainerOnMode(m); protocolTrainerOnMode(m); if(m!=='xray') clearPathology(); if(S.realistic) setRealistic(null); three.resetOrbitTarget?.(); giStandFromRoom(m); }, setRealistic,
           setSubject: (s) => setSubject(s),
           syncScene, refreshReadouts, updateGeomReadouts,
           poseRot, buildPhantom, ctLiveView, setCameraView, setCTPov, setContent, setBay3DEnabled,
           refreshFilmViewer, compute, drawHistogram, contrastLatch: ctrstLatch,
           contrastVesselHU, contrastClock: ctrstClock,
           // The monitoring series needs to start the injection with the same press that
           // starts tracking — on the machine one person does both, and the delay between
           // them is exactly what the exercise is about.
           contrastStart: ()=>{ if(S.contrast.on && S.contrast.timeline) ctrstStart(); },
           contrastReset: ()=>ctrstReset(),
           contrastAt: (t)=>ctrstSetAcq(t),
           // the injection programmed from the scanner's console; false where the timeline is a preset
           contrastProgram: (p)=>{ if(S.contrast.static || ctrstBlocker()) return false;
             if(S.contrast.run.t0!=null) ctrstReset();
             Object.assign(S.contrast.params, p); ctrstReadUI(); ctrstQueueSolve(); return true; },
           resetStudy: ()=>resetStudyState(),
           ensureSubject: ()=>ensureSubject(),
           // opened from the home screen with nothing chosen yet: the PA hand (the seated bucky),
           // as the room is first walked into; a protocol already chosen this session is kept
           onXrayOpen: ()=>{ if(!S.protocol) applyProtocol(findProtocol('Upper extremity','PA hand'), 'Upper extremity'); },
           contrastRunning: ()=>ctrstClock()!=null,
           contrastReady: ()=>!!(S.contrast.on && S.contrast.timeline),
           editorMode: (on) => editorApplyMode(on),
           fluoroMode: (on) => fluoroApplyMode(on),
           mammoMode: (on) => mammoApplyMode(on),
           usMode: (on) => usApplyMode(on),
           ivMode: (on) => ivApplyMode(on),
           mriMode: (on) => mriApplyMode(on),
           dxaMode: (on) => { dxaApplyMode(on); dxaExamMode(on); } });
  // The tutorials drive the real UI, so they need the mode switch and the live state.
  window.__radsimState = S;
  initMobile({ S });                            // pager + dock; inert above the breakpoint
  initFluoro({ THREE, S, $, three, loadModelUrl, baseUrl: import.meta.env.BASE_URL,
    // the worker rebuilds the exact phantom the x-ray path traces: same centre, same
    // flips, same rotation — one geometry, two consumers
    phantomPose: () => ({
      center: [S.objOff.x, restHeight() + S.objOff.y, S.objOff.z],
      flip: voxelFlips(), rot: objMat() }),
    // where the central ray enters the patient (cm from the focus, or null): the same phantom
    // the worker images, traced on the main thread for the skin and staff doses
    skinEntry: (src, dir, maxLen) => entranceFsd(buildPhantom(), src, dir, maxLen),
    // the patient's pose, for the pulse workers: its key ('' unbent) and its volume once the
    // posing worker has made it (null until then: the workers keep imaging the last one)
    posedVolume: () => {
      const ch=jointsActive(), vm=S.voxelModel;
      if(!ch || !vm?.data) return { key:'' };
      const key=poseKey(ch, S.joints);
      return { key, vol: poseCache(vm).get(key) || null };
    },
    // Phase D: the LIVE barium study rides the pulses. bariumLUT() rebuilds only when the
    // study clock moved; null while the panel is off or the subject has no gut.
    bariumPulse: () => {
      const lut = bariumLUT();
      return lut && S.barium.giVol
        ? { ba: lut, gas: S.barium.gasLut, giVol: S.barium.giVol, ns: GI_NS } : null;
    },
    bariumSwallow: () => giSip(),
    // the fluoro monitor floats the tabletop: drag the live image and the patient follows,
    // with the offset sliders kept in step so the two controls never disagree
    movePatient: (dx, dz) => {
      const lim = (v, L = OFF_LIMIT) => Math.max(-L, Math.min(L, v));
      S.objOff.x = lim(S.objOff.x + dx); S.objOff.z = lim(S.objOff.z + dz, OFF_LIMIT_Z);
      for (const [id, ax] of [['objOffX', 'x'], ['objOffZ', 'z']]) {
        const el = $(id); if (el) el.value = S.objOff[ax].toFixed(1);
        const v = $(id + 'v'); if (v) v.textContent = S.objOff[ax].toFixed(1) + ' cm';
      }
      syncScene();
    },
    setSubject: (s) => setSubject(s),
    // Phase E: the injector timeline rides the pulses the same way — while the run clock
    // is live, scanTime tracks it, so the fluoro image washes in and out in real time.
    contrastPulse: () => {
      const lut = contrastLUT();
      return lut && S.contrast.sVol
        ? { iod: lut, sVol: S.contrast.sVol, ns: CONTRAST_NS } : null;
    } });
  initMammo({ THREE, S, three, setSubject: (s) => setSubject(s),
    loadModelUrl, baseUrl: import.meta.env.BASE_URL });
  // phantomPose is what lets ultrasound turn the patient under the probe — without it the
  // roll slider moved the body in the room and nothing on the monitor
  initDXA({ THREE, S, three, setSubject: (s) => setSubject(s),
            buildPhantom: () => buildPhantom(),
            // where the patient lies (their legs are drawn from it), and the bay's views
            phantomPose: () => ({ center: [S.objOff.x, restHeight() + S.objOff.y, S.objOff.z], flip: voxelFlips(), rot: objMat() }),
            setContent: (c) => setContent(c), syncScene,
            loadModelUrl, baseUrl: import.meta.env.BASE_URL });
  initDxaExam();
  initPasting({ S, Sound, setWarn, receptorGap, publishStitched, detectorSignal,
    computeTile: (o) => computeRadiograph({ tile:true, marker:!!o?.marker }),
    exposureMs: () => Math.max(0.02, aecActive()? 0.05 : exposureTimeSec())*1000,
    buckyBusy: () => buckyRaf!==0,
    lockControls: pasteLock,
    setSid: (v) => { S.sid=clampSid(v);
      const sv=$('sidV'); if(sv) sv.textContent=S.sid+' cm';
      const sr=$('sidRo'); if(sr) sr.innerHTML=S.sid+'<small>cm</small>';
      S.gridFocus=gridFocusFor(S.sid); setGridFocusUI(); syncScene(); },
    setMas: (v) => { S.mas=nearestStation(v, masSteps); fitMa();
      const m=$('mas'); if(m) m.value=nearestMasIdx(); refreshReadouts(); },
    // the tube was tilted about its focal spot: the room, the console's sliders, the bucky
    geometryChanged: () => {
      const cc=$('angCC'); if(cc) cc.value=S.angCC;
      const tz=$('tubeZ'); if(tz) tz.value=S.tubeZ;
      updateGeomReadouts(); syncScene(); buckyFollow(); } });
  initMRI({ S, three });
  initIV({ THREE, S, three, $, setSubject: (s) => setSubject(s), syncScene,
           phantomPose: () => ({ center: [S.objOff.x, restHeight() + S.objOff.y, S.objOff.z],
                                 flip: voxelFlips(), rot: objMat() }) });
  initUS({ THREE, S, three, setSubject: (s) => setSubject(s),
           phantomPose: () => ({ center: [S.objOff.x, restHeight() + S.objOff.y, S.objOff.z],
                                 flip: voxelFlips(), rot: objMat() }) });
  initSideMarker({ THREE, S, three, $, syncScene,
    rightVec: () => { const R=objMat(); return [R[0], R[3], R[6]]; },   // the patient's right, in the room
    bilateral: () => BILATERAL.has(S.subject),
    midlineX: () => S.objOff.x-BK().x, receptorGap });
  initTutorial({ applyMode: ctApplyMode, ctIface: ()=>S.ct.iface||'radsim', setCtIface: ctSetIface,
                 ctVendor: ()=>S.ct.vendor, setCtVendor });
  initPalpation({ THREE, three, S, voxelFlips, objMat, poseLoc,
    modelCentre: () => [S.objOff.x-BK().x, restHeight() + S.objOff.y, S.objOff.z-BK().z] });
  initTrainer({ S, applyMode: ctApplyMode, findProtocol, applyProtocol, syncScene, setContent, setRoom,
    palpation: { list: palpationList, set: setPalpated, clear: clearPalpation, active: palpatedKeys },
    tubeFrame, objMat, voxelFlips,
    landmarkLocal: (name) => landmarkLocal(S.subject, name),
    centring: (name) => centringData[S.subject]?.[name] || null,
    poseLoc, jointChain: () => jointChain(S.subject), renderJointUI, prepareJointVolume,
    preposeJoints: (angles) => { if(S.voxelModel) ensureJointVolume(S.voxelModel, angles); },
    matFor: (r) => matFor(r),
    modelCentreY: () => restHeight() + S.objOff.y,
    modelCentre: () => [S.objOff.x-BK().x, restHeight() + S.objOff.y, S.objOff.z-BK().z],
    setMarker: (side, place=true, pronated) => setSideMarker(side, place, pronated),
    syncSandbox: syncSandboxControls,
    lastDI: () => (S.lastDI ?? null),
    // the room's own exposure, recorded like any other; and the same physics, not recorded
    expose: async () => { if(S.exposing) return; S.exposing=true; try { await computeRadiograph(); } finally { S.exposing=false; } },
    exposeDry: () => computeRadiograph({ dry:true }),
    renderFull: renderRadiographFull });
  initProtocolTrainer({ S, applyMode: ctApplyMode, protocols: () => protocolData, applyProtocol, setRoom,
    hasCentre: (subject, name) => !!(centringData[subject]?.[name] || landmarkData[subject]?.[name]),
    setMarker: (side) => setSideMarker(side, false),
    setResolution: (res) => { const was=S.resolution; S.resolution=res; applyDet(); return was; },
    exposeDry: () => computeRadiograph({ dry:true }),
    // (each film through the window of its own exposure: S.curve is the viewer's curve, seeded from
    // the last image the room hung, and a film drawn through it came out white or faint)
    renderFilm: (target, entry) => { const r=S.imgRot, fh=S.flipH, fv=S.flipV, cv=S.curve; S.imgRot=0; S.flipH=false; S.flipV=false; S.curve=null;
      try { renderRadiograph(target, entry, { processed:true }); } finally { S.imgRot=r; S.flipH=fh; S.flipV=fv; S.curve=cv; } },
    setPathology, clearPathology });
  initEditor({ THREE, S, $, three, setCameraView, setOrbitRad: three.setOrbitRad, syncScene,
               registerCustomSubject, unregisterCustomSubject });
  ctApplyVendor();                              // apply the initial vendor workflow (show/hide chevrons + table button)
  /* The default subject is NOT loaded at boot any more. The home screen never shows it, and
     it cost every visitor 3.5 MB before they had picked a mode — and DXA, ultrasound and
     mammography each swap it straight out for their own patient anyway. The rooms that
     use whatever subject is current ask for it on entry instead: see ensureSubject. */
  document.body.classList.add('mode-home');     // open on the menu, not inside a mode
  S.mode='home';
});

/* Test/QC hook for the barium field. The fluoroscopy UI is not built yet, so this is how the
   study is driven: load the shipped timeline, set the clock, and the next exposure renders at
   that moment. Mirrors window.radsimCT in ct.js. */
if (typeof window !== 'undefined') window.radsimBa = {
  load: () => bariumLoad(),
  on: (v = true) => { S.barium.on = v; S.barium.lut = null; },
  at: (t) => { S.barium.studyTime = t; S.barium.lut = null; },
  state: () => ({ on: S.barium.on, t: S.barium.studyTime, has: !!S.barium.timeline,
                  giVol: !!S.barium.giVol, error: S.barium.error }),
  /* Path length per material for a fan of rays through the model, so what the tracer
     actually books for a barium study can be checked without inferring it from an image.
     `axis` is 0/1/2; the rays are cast across the other two over a span of `half` cm. */
  probe: (axis = 1, centre = [0, 0, 25], half = 5, step = 0.6) => {
    const ph = buildPhantom(), tot = new Float64Array(BodyMaterials.TRACE_LEN);
    const a = (axis + 1) % 3, b = (axis + 2) % 3;
    const o = [0, 0, 0], d = [0, 0, 0]; d[axis] = 1;
    for (let p = -half; p <= half; p += step) for (let q = -half; q <= half; q += step) {
      o[axis] = ph.min[axis] - 1; o[a] = centre[a] + p; o[b] = centre[b] + q;
      const L = ph.trace(o.slice(), d, 1e4);
      for (let m = 0; m < tot.length; m++) tot[m] += L[m];
    }
    return Array.from(tot);
  },
};
