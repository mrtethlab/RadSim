// ============================================================================
//  Tutorial content — what each control is, and what to try with it.
//
//  Written for someone learning radiography, not someone learning this program:
//  the blurbs say what the control does to the beam, the detector or the image,
//  and the goals ask for the change that makes the effect visible. Steps run in
//  the order the work is actually done — set up, technique, expose, read.
//
//  Step shape:
//    sel    CSS selector of the control to isolate
//    title  short heading
//    text   the explanation (HTML allowed)
//    goal   { label, done(arm), arm? }  — omit for explanation-only steps
//    before optional async setup (open a drawer, switch a view)
//    block  false to leave the whole page clickable for this step
//    leaves true when meeting the goal moves on and takes the step's own controls away (MRI)
// ============================================================================

const S = () => window.__radsimState;
const $ = (id) => document.getElementById(id);
const openBayMenu = async () => { const d = $('viewDrop'); if (d && !d.classList.contains('open')) $('bayMenuBtn').click(); };
const closeBayMenu = async () => { const d = $('viewDrop'); if (d && d.classList.contains('open')) $('bayMenuBtn').click(); };
/* The contrast and barium panels slide over the bay's left side (scan-group table included). A panel
   is locked until the subject has the anatomy for it, so a step that comes after "load the subject"
   sees to that first: it waits if the subject is still loading, and loads one if it was skipped. */
const drawer = (panel, tab, subject) => {
  const locked = () => !S().voxelModel || $(panel).classList.contains('blocked');
  const settled = async () => { while (S().subjectLoading) await new Promise((r) => setTimeout(r, 80)); };
  return (open) => async () => {
    await settled();
    if (locked()) {
      const sel = $('subjectSel');
      sel.value = subject; sel.dispatchEvent(new Event('change'));
      await settled();
    }
    // (the learner may have left while it loaded)
    if (document.body.classList.contains('tut-on') && $(panel).classList.contains('open') !== open) $(tab).click();
  };
};
const injectorOpen = drawer('ctrstPanel', 'ctrstTab', 'chest');
const bariumOpen = drawer('giPanel', 'giTab', 'chestabdopelvis');
const showImageView = async () => { await openBayMenu(); $('contentImageBtn')?.click(); await closeBayMenu(); };
const customCount = () => [...($('subjectSel')?.options || [])]
  .filter((o) => /^Custom:/.test(o.textContent)).length;

// ---------------------------------------------------------------- X-RAY
export const XRAY_STEPS = [
  {
    sel: '.bay',
    title: 'The positioning bay',
    text: 'This is the room. The tube hangs above, the receptor sits below or behind, and the '
      + 'subject lies between them. Everything you image is a real voxel volume — the picture is '
      + 'made by casting rays through actual tissue, so anatomy that overlaps in space overlaps '
      + 'in the image. Drag in the bay to orbit, scroll to zoom.',
  },
  {
    sel: '#roomSel',
    title: 'The room set-up',
    text: 'Where the patient is imaged. <b>Table</b>: lying on the tabletop with the receptor in '
      + 'the bucky tray under it. <b>Wall stand</b>: standing, the receptor behind them in the '
      + 'upright bucky, at the 180 cm a PA chest is taken from. <b>Free detector</b>: lying '
      + 'directly on the plate. The tabletop and the cover of the stand keep the patient a few '
      + 'centimetres off the receptor, and that gap is real object-to-image distance: the image is '
      + 'a little magnified and blurred by it. At the table and the stand the receptor rides in a '
      + '<b>bucky</b> that follows the tube: centre the tube along the table (or up the stand) and '
      + 'the motor drives the bucky after it, so the patient stays still while the tube and receptor '
      + 'move. At the table the top <b>floats</b>: offsetting the patient moves the tabletop with '
      + 'them, up to 21 cm across. The room also sets the SID you can reach: 80–130 cm under a '
      + 'table, up to 210 at the stand or over a free plate.',
    goal: {
      label: 'Try another room set-up',
      arm: () => S().room,
      done: (a) => S().room !== a,
    },
  },
  {
    sel: '#subjectGrp',
    title: 'Subject',
    text: 'Pick the body part on the table — it lives at the top of the positioning column, '
      + 'because it is the first decision of any examination. Each subject is a segmented CT '
      + 'volume with its own materials — bone, soft tissue, lung, fat, marrow — so a hand '
      + 'attenuates like a hand and a chest like a chest. The subject you choose drives '
      + 'everything downstream: how much beam gets through, what technique you need, whether a '
      + 'grid is worth using. The <b>Foot</b> is the leg model cut to the foot and the distal third '
      + 'of the leg: the same patient, a tenth of the download, and what the foot and ankle '
      + 'protocols load. Models that ship a photographic skin (the hand, today) simply '
      + 'wear it — the image is always computed from the voxel volume underneath.',
    goal: {
      label: 'Load a different subject — try the chest',
      arm: () => S().subject,
      done: (a) => S().subject !== a,
    },
  },
  {
    sel: '.grp:has(#objRotY)',
    title: 'Positioning the part',
    text: 'Rotate, tilt and roll the subject, and slide it across the receptor. This is your '
      + 'positioning: an oblique hand, a rotated chest, a lateral; tilt raises one end, as a flexed '
      + 'knee raises the leg for an AP foot. Rotation here is the patient '
      + 'moving, not the tube — get the part where you want it first, then angle the beam only if '
      + 'the projection genuinely calls for it.',
    goal: {
      label: 'Rotate the subject away from 0°',
      arm: () => JSON.stringify(S().objRot),
      done: (a) => JSON.stringify(S().objRot) !== a,
    },
  },
  {
    sel: '#jointRows',
    title: 'Bend the joints',
    needs: 'Load a limb (the hand, an arm, the leg or the Foot) to bend its joints.',
    text: 'A limb bends at its joints: the wrist and elbow, the knee and ankle, the neck and the '
      + 'jaw on the head. Every slider is anatomical — 0 is the anatomical position — and the whole '
      + 'part distal to the joint turns about the joint itself, bone, soft tissue and the image '
      + 'together. This is how a lateral elbow is flexed to 90°, a mortise ankle dorsiflexed, a '
      + 'foot plantarflexed so its sole lies flat. The joint spaces are open in the volume, so a '
      + 'joint seen along its space shows it, and one seen obliquely closes it, as on a patient.',
    before: async () => {
      if (!$('jointRows')?.children.length) { const sel = $('subjectSel'); if (sel) { sel.value = 'hand'; sel.dispatchEvent(new Event('change')); } }
    },
    goal: {
      label: 'Bend a joint',
      arm: () => JSON.stringify(S().joints || {}),
      done: (a) => JSON.stringify(S().joints || {}) !== a,
    },
  },
  {
    sel: ['.grp:has(#objOffY)', '#oidV'],
    title: 'Height off the receptor — where OID comes from',
    text: 'Lift the part and you have made an air gap. The OID readout under Tube &amp; distance '
      + 'follows this slider because OID is <i>geometry</i>, not a dial: it is the distance from '
      + 'the part to the receptor, and the only way to change it is to move the part. The '
      + 'divergent beam does the rest — a lifted part casts a larger, softer-edged shadow '
      + '(magnification and geometric unsharpness), which is why the rule is part flat on the '
      + 'receptor unless the projection says otherwise. The deliberate exception is the air-gap '
      + 'technique: a big enough gap lets obliquely scattered photons miss the receptor '
      + 'entirely, buying contrast without a grid.',
    goal: {
      label: 'Lift the part — watch the OID readout follow',
      arm: () => S().objOff.y,
      done: (a) => S().objOff.y !== a,
    },
  },
  {
    sel: ['#protocolBtn', '.protocur:has(#protocolV)'],
    title: 'Protocol (APR)',
    text: 'Anatomically Programmed Radiography. Choosing a protocol loads the department\'s '
      + 'starting technique for that projection — kV, mAs, grid, receptor, AEC configuration — '
      + 'the same way pressing a body-part button on a real console does, and here it also lays '
      + 'the patient out for it: the roll, the joints, and the textbook centring point under the '
      + 'central ray. It is a starting point, not an answer: you still adjust for the patient in '
      + 'front of you.',
    goal: {
      label: 'Open the protocol list and select one',
      done: () => !!S().protocol,
    },
  },
  {
    sel: ['#kv', '.row:has(#kvSv)'],
    title: 'kV — beam quality',
    text: 'kV sets the energy of the photons, and so how penetrating the beam is. Raise it and '
      + 'more of the beam reaches the detector, but subject contrast falls, because at higher '
      + 'energies the photoelectric effect — the process that makes bone stand out from soft '
      + 'tissue — drops away sharply. Low kV gives high contrast and high patient dose; high kV '
      + 'gives a flatter, greyer, more forgiving image. This simulation is polyenergetic, so the '
      + 'beam hardens as it passes through the patient, exactly as a real one does.',
    goal: {
      label: 'Change the kV',
      arm: () => S().kv,
      done: (a) => S().kv !== a,
    },
  },
  {
    sel: ['#mas', '.row:has(#masSv)'],
    title: 'mAs — beam quantity',
    text: 'mAs is tube current × exposure time: how many photons you send. It controls the amount '
      + 'of radiation, not its penetrating power. Doubling mAs doubles the dose and halves the '
      + 'quantum noise (mottle) — the grainy speckle you see on an underexposed image. mAs cannot '
      + 'rescue an image where the kV is too low to get through the part at all.',
    goal: {
      label: 'Change the mAs',
      arm: () => S().mas,
      done: (a) => S().mas !== a,
    },
  },
  {
    sel: ['#aecBtn', '.row:has(#aecBtn)'],
    title: 'AEC — automatic exposure control',
    text: 'With AEC on, the generator stops the exposure when the ionisation chambers have '
      + 'collected enough radiation, so the exposure time is decided for you. It is the right tool '
      + 'when the part is centred over a chamber and made of what you expect — and the wrong one '
      + 'when it is not, because the chamber will happily terminate on lung, or run on and on '
      + 'under a prosthesis.',
    goal: {
      label: 'Switch AEC on',
      done: () => S().aecOn === true,
    },
  },
  {
    sel: '#aecCellsBox',
    title: 'AEC chambers',
    text: 'Three chambers: left, centre, right. Select the ones that sit under the tissue you want '
      + 'correctly exposed — the lung fields for a PA chest, the centre alone for a spine. Choose a '
      + 'chamber that is not covered by the part and the exposure terminates almost immediately, '
      + 'leaving the anatomy badly underexposed. This is the single most common AEC error. At the '
      + 'table the selected chambers are drawn on the patient’s skin, so you can see what each one '
      + 'will read.',
    before: async () => { if (!S().aecOn) $('aecBtn').click(); },
    goal: {
      label: 'Change which chambers are selected',
      arm: () => JSON.stringify(S().aecCells),
      done: (a) => JSON.stringify(S().aecCells) !== a,
    },
  },
  {
    sel: '.grp:has(#sidV)',
    title: 'SID, OID and tube angle',
    text: 'SID is the source-to-image distance, OID the object-to-image distance. Increasing SID '
      + 'reduces magnification and geometric unsharpness but costs intensity by the inverse square '
      + 'law — double the distance, quarter the dose at the receptor. OID here is a readout, not '
      + 'a control: it reports the air gap you made with the Height slider in the Object group, '
      + 'because the only way to move the part away from the receptor is to move the part. The '
      + 'angle sliders tilt the central ray for projections that need it, and the readout tells '
      + 'you when the beam is no longer perpendicular; the centring sliders slide the tube along '
      + 'and across, and the bucky follows it. The SID stops where the room does: 130 cm under '
      + 'a table, 210 at the wall stand.',
    goal: {
      label: 'Change the SID',
      arm: () => S().sid,
      done: (a) => S().sid !== a,
    },
  },
  {
    sel: '.grp:has(#collX)',
    title: 'Collimation',
    text: 'Close the collimators to the anatomy of interest. This is not tidiness — every '
      + 'centimetre of tissue outside your field is producing scattered photons that land on the '
      + 'receptor and fog the image, and it is irradiating the patient for nothing. Tight '
      + 'collimation improves contrast and lowers dose at the same time. The light field shows you '
      + 'the borders on the subject. The collimator also <b>turns</b> about the central ray, up to '
      + '90° either way, with a click into square near 0: an oblique field for a part that lies '
      + 'diagonally, with the box on the tube turning with it.',
    goal: {
      label: 'Close the collimators in',
      arm: () => S().collX + S().collZ,
      done: (a) => S().collX + S().collZ < a,
    },
  },
  {
    sel: '.grp:has(#mkSeg)',
    title: 'Side marker',
    text: 'A radiograph without a side marker is not a legal image. Pick R or L for the side you '
      + 'are marking and put the lead letter <b>inside the field</b>, beside the part rather than on '
      + 'it: drop it at the field edge with the button, or drag the yellow tile in the room. On an AP '
      + 'or PA it goes on the side it names; on a lateral it names the side against the receptor. '
      + 'After the exposure the line under the dose readout says whether it was right.',
    goal: {
      label: 'Choose a marker and place it',
      done: () => !!S().marker && !!S().marker.side,
    },
  },
  {
    sel: '.grp:has(#detSizeSeg)',
    title: 'Detector and matrix',
    text: 'Detector size and orientation decide how much anatomy fits: 25×30 for an extremity on '
      + 'the free detector, and 43×43 for the trunk and the broad ones (a chest, an abdomen, a pelvis '
      + 'across both hips): collimate to the part, not to the plate. The bucky set-ups (the table, '
      + 'the wall stand, seated) hold the 43×43 alone, so the 25×30 is offered on the free detector. '
      + 'The 25×30 turns portrait or landscape to lie along the part; the square 43×43 has no '
      + 'orientation. The matrix the image is ray-cast at is a simulation control, not a clinical '
      + 'one, so it sits under Simulation with the compute engine.',
    before: async () => {
      if (S().mode === 'xray' && S().room !== 'detector') $('roomSel')?.querySelector('button[data-room="detector"]')?.click();
    },
    goal: {
      label: 'Take the 25×30 and turn it landscape',
      done: () => S().detBaseW === 25 && S().detOrient === 'landscape',
    },
  },
  {
    sel: '.grp:has(#gridSeg)',
    title: 'Anti-scatter grid',
    text: 'A grid is a comb of lead strips that absorbs obliquely travelling scattered photons and '
      + 'passes the primary beam. It restores contrast on thick parts — abdomen, chest, spine — at '
      + 'the cost of needing several times the mAs, because it absorbs some primary too. Grid ratio '
      + 'is strip height to gap: higher cleans up more scatter and is less forgiving of alignment. '
      + 'Use the focal distance the grid was built for, or you get grid cut-off across the image: '
      + 'here 8:1 or 12:1, focused at 115 or 180 cm, and the nearer focus is picked for the SID '
      + 'when the room or the protocol changes.',
    goal: {
      label: 'Put the grid in',
      done: () => S().gridOn === true,
    },
  },
  {
    sel: '#simGrp',
    title: 'Simulation',
    text: 'How the image is made. <b>Scatter</b> scales the scattered photons the patient sends '
      + 'to the receptor, and the line under it says how much of the current image&rsquo;s signal '
      + 'they are: collimating tighter and fitting a grid are what remove it.',
  },
  {
    sel: '#rotor',
    title: 'Rotor',
    text: 'Engage the rotor first. On a real tube this spins the anode up to speed so the heat of '
      + 'the exposure is spread around its rim instead of melting one spot. Until the rotor is up, '
      + 'the exposure button does nothing.',
    goal: {
      label: 'Engage the rotor',
      done: () => S().prepped === true,
    },
  },
  {
    sel: ['#fire', '#rotor'],
    title: 'Expose',
    text: 'Press and hold for the exposure time. Release early and you get a partial exposure, '
      + 'exactly as you would on the machine. Watch the timer: with AEC on, this is where you find '
      + 'out whether your chamber choice was right.',
    goal: {
      label: 'Take an exposure',
      done: () => S().hasImage === true,
    },
  },
  {
    sel: '.di',
    title: 'Exposure index and deviation index',
    text: 'EI is a measure of the radiation the detector actually received in the anatomy of '
      + 'interest — the IEC 62494 definition. DI compares that with the target for the examination: '
      + '<b>DI 0</b> is on target, <b>+3</b> is double the intended dose, <b>−3</b> is half of it. '
      + 'Roughly, ±1 is fine, beyond ±3 needs a reason. It is the number that tells you whether '
      + 'your technique was right, independently of how the image happens to look after processing.',
  },
  {
    sel: '#xrDose',
    title: 'Patient dose: ESD and DAP',
    text: 'EI is the detector’s dose; these are the <b>patient’s</b>. <b>ESD</b> is the skin dose where '
      + 'the beam enters, backscatter included: it follows mAs, kV and how close the tube is to the skin. '
      + '<b>DAP</b> is dose times beam area, so it is the same at any distance and collimation moves it '
      + 'directly. <b>Σ DAP</b> keeps every exposure of this patient, repeats included. The figures use '
      + 'a typical tube output; a department quotes its own measured one, but the ratios hold.',
    goal: {
      label: 'Collimate tighter and expose again: watch the DAP fall',
      // a new exposure since the step opened, with a smaller DAP than the one before it
      arm: () => S().doseLog.length,
      done: (a) => {
        const L = S().doseLog, n = L.length;
        return n > a && n >= 2 && L[n - 1].dapUGym2 < 0.9 * L[n - 2].dapUGym2;
      },
    },
  },
  {
    sel: '#pastePanel',
    title: 'Long-length studies: pasting',
    needs: 'Choose a Long length protocol (leg length, scoliosis or femur) at the wall stand or the table.',
    text: 'A leg length, a scoliosis series or a whole femur is longer than one receptor, so it is taken '
      + 'as several images and <b>pasted</b> into one. The tube stays where it is and only tilts; the '
      + 'bucky drives along under each field. Set the <b>COI</b>, the height of the anatomy above the '
      + 'cover or tabletop: the stitched image is measured at that depth, where it is magnified by '
      + 'SID / (SID − COI). Tilt the central ray cephalad until its light falls just above the top '
      + 'landmark (the ASIS for a leg length) and press the <b>superior</b> button, then caudad below the '
      + 'bottom one (the lateral malleolus) and press the <b>inferior</b> button. <b>Confirm</b> works out '
      + 'how many 43 cm images cover that length with an overlap between each, and drives the tube and '
      + 'bucky to the first. Then hold the exposure switch until every image is taken: let go early and '
      + 'the study is incomplete. Because every image comes from the same focal spot, they join without '
      + 'a step at any depth, and the long image is processed as one, with a ruler down its side.',
    before: async () => {
      if (S().mode !== 'xray' || $('pastePanel')?.hidden === false) return;
      if (S().room === 'detector') $('roomSel')?.querySelector('button[data-room="wall"]')?.click();
      $('protocolBtn')?.click();
      $('protoPopBody')?.querySelector('.proto-proj[data-proj="Leg length study"]')?.click();
    },
    goal: {
      label: 'Accept both limits, confirm, and hold the switch through the study',
      arm: () => S().imgHistory.at(-1) || null,
      done: (a) => { const e = S().imgHistory.at(-1); return !!e && e !== a && !!e.paste; },
    },
  },
  {
    sel: '.grp:has(#level)',
    title: 'Window and level',
    text: 'Post-processing: brightness and contrast applied to the stored image. The histogram '
      + 'above shows the pixel distribution with the response curve laid over it — drag the toe and '
      + 'shoulder to reshape it. <b>Automatic rescaling</b> sets that curve to the anatomy&rsquo;s '
      + 'values of interest (the VOI bracket: the raw beam and the collimated edge left out), as a '
      + 'DR system does; off, the curve spans the whole detector range and you see the exposure as '
      + 'it came. <b>Edge enhancement</b> sharpens structure edges. Remember that this changes only '
      + 'the display. A dark image from too '
      + 'little exposure can be brightened here, but the noise comes up with it; windowing cannot '
      + 'put back photons you never sent.',
    goal: {
      label: 'Adjust the level or window',
      arm: () => S().lev + '/' + S().win,
      done: (a) => S().lev + '/' + S().win !== a,
    },
  },
  {
    sel: '#imgStrip',
    before: showImageView,
    title: 'Image history',
    needs: 'The strip fills once you have taken an exposure.',
    text: 'The last ten exposures are kept here with the technique that produced each one. This is '
      + 'the useful part of the simulator: change one variable, expose again, and compare the two '
      + 'side by side. Halve the mAs and look at the noise; drop 20 kV and look at the contrast.',
  },
];

// ---------------------------------------------------------------- CT
export const CT_STEPS = [
  {
    sel: '#subjectGrp',
    title: 'Subject',
    text: 'Choose what is on the couch — the selector sits at the top of the positioning column. '
      + 'CT reconstructs from projections taken all the way around '
      + 'the patient, so unlike a radiograph nothing is superimposed — but everything inside the '
      + 'scan field contributes, including the table. Chest and chest-abdomen-pelvis are the '
      + 'subjects with vessel maps, so they are the ones that can be given contrast — the '
      + '<b>Contrast Tutorial</b> on the home card walks through the injector and its timing.',
    goal: {
      label: 'Load the chest',
      done: () => S().subject === 'chest',
    },
  },
  {
    sel: ['#ctProtocolBtn', '.protocur:has(#ctProtocolName)'],
    title: 'Protocol',
    text: 'The protocol sets the scan range and, importantly, the <b>isocentre landmark</b> — the '
      + 'anatomical point you are told to line up with the laser before you zero the table. Choose '
      + 'the protocol for the examination first; everything after this is measured relative to the '
      + 'zero you are about to set. A protocol written for one model loads it: the ankle and foot '
      + 'scan the Foot, zeroed at the medial malleolus.',
    goal: {
      label: 'Select a CT protocol',
      arm: () => S().ct.protocol,
      done: (a) => S().ct.protocol !== a,
    },
  },
  {
    sel: '#ctScoutTable',
    title: 'Scout planning',
    text: 'The scout (topogram, scanogram) is a plain projection taken with the tube parked, used '
      + 'only to plan from. Two are planned by default: 0° gives you the AP, 90° the lateral. Each '
      + 'has its own kV and mA — a scout is a low-dose image and does not need diagnostic '
      + 'technique, it only needs to show you where the anatomy is.',
    goal: {
      label: 'Change a scout technique value',
      arm: () => JSON.stringify(S().ct.scoutTech),
      done: (a) => JSON.stringify(S().ct.scoutTech) !== a,
    },
  },
  {
    sel: '#ctScanTypeSeg',
    title: 'Helical or axial',
    text: 'A <b>helical</b> scan feeds the couch through the gantry while it turns, so it can cover '
      + 'any length; its scouts are topograms, swept the same way. A wide-cone <b>axial</b> scanner '
      + 'opens its beam to 16 cm along the patient and takes that whole length in one rotation with '
      + 'the couch standing still — a head, a heart, a joint, in a fraction of a second, with no '
      + 'pitch and no helical interpolation. Choose Axial here and the examination is built round '
      + 'that one cone: the scouts are taken through it at the landmark, the lasers mark its edges '
      + 'on the patient, and every scan group must fit inside it. Any single group of a helical plan '
      + 'can also be made axial from its Scan Type in the scan-group table.',
    block: false,
  },
  {
    sel: '#ctTableGrp',
    title: 'Table position and height',
    text: 'Table position is where the couch sits along the bore, signed relative to the '
      + 'isocentre: S is superior, I inferior. Table <b>height</b> matters more than students '
      + 'expect — centring the part at the isocentre is what keeps the bowtie filter, the dose '
      + 'modulation and the reconstruction geometry all doing what they were designed to do. A '
      + 'patient scanned off-centre gets a noisier image and, often, more dose.',
  },
  {
    sel: '#ctIsocentre',
    title: 'Zero the table',
    text: 'Line the landmark up and press this. It records the current table position as zero, so '
      + 'every scan range from here on is quoted relative to that anatomical point. Until it is '
      + 'zeroed the scan start and end read in red and the scanner will not proceed — the same '
      + 'interlock the real machine has, for the same reason.',
    goal: {
      label: 'Set the isocentre',
      done: () => S().ct.isocentred === true,
    },
  },
  {
    sel: ['#ctStart', '#ctMoveScan'],
    title: 'Acquire the scouts',
    text: 'START runs whatever the console is currently set up to do. Right now that is the scout '
      + 'pair. General Electrons drives the couch to the scout start by itself; on the Cannon press '
      + '<b>MOVE TO SCAN</b> first, and START lights when the couch is there. Once the scouts are on screen the console moves into planning and the '
      + 'scan-group table appears beneath them.',
    goal: {
      label: 'Acquire the scouts',
      done: () => S().ct.scoutsReady === true,
    },
  },
  {
    sel: '#ctScanGroups',
    title: 'The scan-group table',
    needs: 'The scan plan appears once the scouts are on screen — go back and acquire them.',
    text: 'One row per planned acquisition — a modern examination is usually several: a '
      + 'non-contrast series, an arterial phase, a delayed. Each row carries its own range, field '
      + 'of view, collimation, pitch, technique and delay, and each is stored as its own series. '
      + 'Click any value in a row to edit it.',
    block: false,
  },
  {
    sel: '.scanbox[data-view="ap"]',
    title: 'The scan box',
    needs: 'The scan box is drawn on the scouts — go back and acquire them first.',
    text: 'Drag the box on the scout to set where the scan starts and stops. Its edges are the '
      + 'first and last slice. Include what the question needs and no more: unlike collimation on a '
      + 'radiograph, over-ranging here is straightforwardly extra dose to tissue nobody is going to '
      + 'look at. The box on the lateral scout is the same scan seen from the side.',
    block: false,
  },
  {
    sel: '#ctScanGroups tr.sg-row:first-child td:nth-child(6)',
    title: 'SFOV and DFOV',
    needs: 'This column is in the scan-group table, which needs the scouts.',
    text: '<b>SFOV</b> is the scan field — how wide a fan of detector the scanner reads, chosen to '
      + 'cover the patient. Anything outside it is not measured at all and cannot be reconstructed. '
      + '<b>DFOV</b> is the display field: the part of that data you actually reconstruct into the '
      + 'image matrix. Shrinking DFOV puts the same matrix over less anatomy, so pixels get smaller '
      + 'and detail improves — but only within what SFOV captured.',
    block: false,
  },
  {
    sel: '#ctDetFeat',
    title: 'Physics simulation',
    text: 'Which physics the scanner simulates. Beam hardening, multi-slice cone rays and '
      + 'focal-spot blur each make the image truer and the reconstruction slower; quantum noise '
      + 'costs almost nothing. Full-quality reconstruction trades the real-time preview for the '
      + 'finished image.',
    goal: {
      label: 'Change a physics setting',
      arm: () => JSON.stringify(S().ct.features),
      done: (a) => JSON.stringify(S().ct.features) !== a,
    },
  },
  {
    sel: '#ctScanGroups tr.sg-row:first-child td:nth-child(10)',
    title: 'Pitch',
    needs: 'This column is in the scan-group table, which needs the scouts.',
    text: 'Pitch is table travel per rotation divided by the total beam collimation. Below 1 the '
      + 'helices overlap — more dose, less noise, better z-resolution. Above 1 they spread apart — '
      + 'faster and lower dose, at the cost of noise and interpolation artefact. Pitch changes the '
      + 'scan time for a given range, which is why it is the knob you reach for when a patient '
      + 'cannot hold their breath.',
    block: false,
  },
  {
    sel: '#ctScanGroups tr.sg-row:first-child td:nth-child(14)',
    title: 'kV and mA',
    needs: 'This column is in the scan-group table, which needs the scouts.',
    text: 'The same physics as radiography. kV sets penetration and contrast — and note that '
      + 'iodine is far more conspicuous at low kV, because 80 kVp sits much closer to its K-edge at '
      + '33 keV, which is exactly why CTA is often done at 80 or 100 rather than 120. mA sets the '
      + 'photon count and so the noise.',
    block: false,
  },
  {
    sel: '#ctScanGroups tr.sg-row:first-child td:last-child',
    title: 'Scan delay',
    needs: 'This column is in the scan-group table, which needs the scouts.',
    text: 'When this series fires relative to the start of the contrast injection. Either a '
      + '<b>fixed time delay</b> — simple, and wrong for any patient whose circulation is not '
      + 'average — or <b>bolus tracking</b>, which watches the contrast arrive and triggers on it. '
      + 'Choosing bolus tracking builds a second scan group automatically: a monitoring series and '
      + 'the enhanced series it triggers. The Contrast Tutorial takes a study through it.',
    block: false,
  },
  {
    sel: '#ctReconPlan',
    title: 'Reconstruction planning',
    needs: 'The recon planner sits under the scan plan, which needs the scouts.',
    text: 'Reconstruction is separate from acquisition, and this is the part that surprises people: '
      + 'one scan can be reconstructed many times over. Different slice thickness, different '
      + 'interval, different kernel — a sharp algorithm for lung and bone, a smooth one for soft '
      + 'tissue — all from the same raw data, at no extra dose. Plan as many as the report needs.',
    block: false,
  },
  {
    // The console will not start until the couch is at the scan start, so MOVE TO SCAN has to be
    // lit alongside START — lighting START alone left the learner pressing a button whose only
    // reply was "press the flashing MOVE TO SCAN button", which the mask had gone dark over.
    sel: ['#ctStart', '#ctMoveScan'],
    title: 'Run the scan',
    text: 'The couch travels to the scan start before the gantry will run, so press '
      + '<b>MOVE TO SCAN</b> and then <b>START</b> — the same two presses as on the machine. '
      + 'Each group is acquired in turn, applying '
      + 'its delay. If a group is a monitoring series, the tracking window opens instead: '
      + 'position the ROI on the vessel, start tracking, and the scan fires when the contrast '
      + 'crosses your threshold — or when you press SCANNING PHASE yourself.',
    goal: {
      label: 'Run the scan',
      done: () => /complete/i.test($('ctHint')?.textContent || ''),
    },
  },
  {
    sel: ['#ctSliceSlider', '#ctSliceCanvas'],
    title: 'Reading the series',
    needs: 'The slice viewer appears once a scan has been run.',
    text: 'Scroll the slices. The histogram shows the HU distribution of the current image with '
      + 'the window laid over it.',
    block: false,
  },
  {
    sel: ['#ctWLPresets', '#ctWL', '#ctWW'],
    title: 'Window presets',
    needs: 'The window controls appear once a scan has been run.',
    text: 'CT measures in Hounsfield units on an absolute scale — water is 0, air is −1000, dense '
      + 'bone is well over 1000 — so the same data is windowed differently for each tissue rather '
      + 'than being re-acquired. Soft tissue around 40/400, lung around −600/1500, bone around '
      + '300/1500. Every one of these is the same slice.',
    goal: {
      label: 'Try a window preset',
      arm: () => $('ctWL')?.value + '/' + $('ctWW')?.value,
      done: (a) => $('ctWL')?.value + '/' + $('ctWW')?.value !== a,
    },
  },
  {
    sel: '#ctStorageGrp',
    title: 'Image storage',
    text: 'Each scan group is stored as its own series and can be recalled from the selector under '
      + 'the viewer. Older groups are dropped automatically once the limit is reached, so a long '
      + 'session does not fill memory.',
  },
  {
    sel: '#ctIfaceGrp',
    title: 'The scanner and its interface',
    text: '<b>CT system</b> chooses the scanner: its shape, its limits and its habits. One drives to '
      + 'the start of the scouts by itself, the other waits for Move to Scan. <b>Interface</b> '
      + 'chooses how you run it. RadSim keeps everything in these columns. Vendor replaces the scout '
      + 'and scan planning with a full scanner console, from patient entry to the dose report. The '
      + 'two console tutorials on the home card, one for each scanner, walk through that. The physics is the same.',
  },
];

// ---------------------------------------------------------------- VENDOR CONSOLE
// The same scanner run from a manufacturer's kind of console (ctConsole.js). One chest, from the
// day's list to the end of the exam. The console rewrites its markup, so steps name what a button does.
const CC = () => window.radsimCT?.console();
const ccx = () => CC()?.state.exam;
const ccScouts = () => ccx()?.series[0], ccScan = () => ccx()?.series.find((s) => s.kind === 'rx');
const ccOpen = async (at) => { if (!CC()) return; CC().open(); if (at != null && ccx()) { CC().state.over = []; CC().app.mon.toggle(false); if (ccx().cur !== at) CC().app.show(at); } CC().app.dirty(); };
const ccExam = (at) => async () => { if (CC() && !ccx()) { const A = CC().app, r = CC().state.schedule.find((q) => q.id === '7002') || A.C.SCHEDULE[0]; await A.startExam(A.findProtocol(r.protocol), { ...A.C.NEW_PATIENT, ...r }, r.id); } await ccOpen(at); };
export const CONSOLE_STEPS = [
  {
    sel: '.cc-fit',
    title: 'The scanner\'s own console',
    text: 'This is how a CT scanner is run in a department. The large screen is where you enter the '
      + 'patient and prescribe the scan. The strip on the right is the desk: the three keys that stop, '
      + 'start and move the table, the table position, a live picture from the tube\'s side, and the scouts. Nothing on the '
      + 'large screen can expose the patient. Only the keys can.',
    before: async () => { await ccOpen(); CC()?.app.clearTable(); },          // a zero left from before would skip that step
  },
  {
    sel: '.cc [data-a="nav:schedule"]',
    title: 'The day\'s list',
    text: 'Patients normally arrive from the hospital\'s list, with name, ID and accession number '
      + 'already filled in. Typing them by hand is how images end up filed under the wrong person. '
      + '<b>New Patient</b> is for when there is no entry, and <b>Emergency Patient</b> starts a trauma '
      + 'scan with a temporary name.',
    before: () => ccOpen(),
    goal: { label: 'Open the Patient Schedule', done: () => CC()?.app.screenName() === 'sched' },
  },
  {
    sel: ['.cc .pg', '.cc [data-a="sact:select"]'],
    title: 'Choose the patient',
    text: '<b>QUILL, MARLOW</b> is booked for a CT chest without contrast. Click the row, then '
      + '<b>Select Patient</b>. In a real department this is the moment to check the wristband.',
    needs: 'Open the Patient Schedule first.',
    goal: { label: 'Select QUILL, MARLOW', done: () => CC()?.state.draft?.from === '7002' || !!ccx() },
  },
  {
    sel: ['.cc .pg', '.cc [data-a="ptdone"]'],
    title: 'Choose the protocol',
    text: 'The patient\'s details came with them, and so did a protocol to match the request. To pick '
      + 'another, click a part of the body on the figure: its protocols are listed beside it, '
      + 'fifteen to a page. Children have their own list, by colour zone. <b>Edit</b> changes a protocol, and '
      + '<b>Done</b> starts the exam with it.',
    goal: { label: 'Press Done', done: () => !!ccx(), leaves: true },
  },
  {
    sel: '.cc .scrn table.t',
    title: 'Series 1: the scouts',
    text: 'Each row is one scout. Click any cell to change it, type the new value and press Enter. <b>S</b> and <b>I</b> are millimetres '
      + 'superior and inferior to the landmark, so S40 to I300 starts 4 cm above the sternal notch '
      + 'and ends 30 cm below it. Plane 0 is the frontal view and 90 the lateral. The locations are '
      + 'red until the table has been zeroed. On the picture, click the feet or the space in front of the '
      + 'face to change how the patient lies.',
    before: ccExam(0),
  },
  {
    sel: '.cc-desk [data-a="close"]',
    title: 'The landmark is set in the room',
    text: 'The desk says the landmark is not set, and Start does nothing until it is. '
      + 'That is done at the gantry, with the patient. Go to the scan room.',
    before: ccExam(0),
    goal: { label: 'Press Scan room', done: () => !!CC() && !CC().state.open },
  },
  {
    sel: '#ctIsocentre',
    title: 'Zero at the sternal notch',
    text: 'The couch has been driven in for you, with the light on the sternal notch (<b>SN</b>, the '
      + 'reference this protocol asks for). Zero the table here. Every location on the console is '
      + 'counted from this point, so a wrong landmark shifts the whole scan.',
    before: async () => { await ccExam(0)(); if (!S().ct.isocentred) CC()?.app.bringTo(); CC()?.app.close(); },
    goal: { label: 'Set the landmark', done: () => !!S().ct.isocentred },
  },
  {
    sel: '#ctConsoleOpen',
    title: 'Back to the console',
    text: 'The button takes you back. The exam is where you left it.',
    before: () => CC()?.app.close(),
    goal: { label: 'Open the console', done: () => !!CC()?.state.open },
  },
  {
    sel: '.cc [data-a="confirm"], .cc [data-a="pause"]',
    title: 'Confirm',
    text: 'Confirm hands the prescription to the scanner and arms the keys. No x-rays yet. The '
      + 'screen changes to the scan in progress, and Confirm becomes Pause.',
    before: ccExam(0),
    goal: { label: 'Confirm the scouts', done: () => !!ccScouts() && ccScouts().stage !== 'rx' },
  },
  {
    sel: ['.cc [data-prog]', '.cc [data-rti]'],
    title: 'The scan in progress',
    text: 'One bar for each scout, in seconds. The thin part is the wait and the breathing '
      + 'instruction, the thick part is the x-rays, and yellow is what has gone by. The box at the top '
      + 'right says what the scanner is waiting for. It turns red when the table has to be moved.',
    needs: 'Go back and confirm the scouts first.',
  },
  {
    sel: ['.cc-desk .ky', '.cc-desk .msg'],
    title: 'Start',
    text: 'The green Start key is flashing. Press it: the table drives to the start by itself, the patient is '
      + 'told to hold their breath, and both scouts are taken. The red <b>Abort</b> key ends everything at '
      + 'once. The keys also work as <b>Space</b> and <b>Esc</b>.',
    needs: 'Go back and confirm the scouts first.',
    goal: { label: 'Take the scouts', done: () => !!ccScouts()?.scanned },
  },
  {
    sel: '.cc [data-a="next"]',
    title: 'Next Series',
    text: 'The scouts appear on the desk, and this screen stays until you leave it. Check that they show all of the '
      + 'chest while you can still repeat them, then go on to the scan.',
    needs: 'The scouts have not been taken yet.',
    goal: { label: 'Press Next Series', done: () => ccx()?.cur === 1 },
  },
  {
    sel: '.cc-dl',
    title: 'Place the scan on the scouts',
    text: 'The box is the scan. Drag it, or one of its handles, so that it covers the lungs from above the apices to '
      + 'below the bases. The numbers on the console follow. A side handle moves both sides at once. Hold <b>Shift</b> '
      + 'to move only that one. <b>Image monitor</b> shows the same scouts on a full screen.',
    needs: 'The scouts have not been taken yet.',
    before: ccExam(1),
    goal: { label: 'Move an edge of the scan box', arm: () => { const v = ccScan()?.groups[0]; return v && v.start + '/' + v.end; }, done: (a) => { const v = ccScan()?.groups[0]; return !!v && v.start + '/' + v.end !== a; } },
  },
  {
    sel: '.cc .scrn table.t',
    title: 'The scan prescription',
    text: 'One row is one group. <b>Thick Speed</b> holds the slice thickness, the table travel per '
      + 'rotation and the pitch. <b>mA</b> shows the most the tube may use, over the noise index it aims for. '
      + 'Click a cell to change it, or a heading to change every row. Open Thick Speed and shorten the '
      + 'rotation time: the exposure time falls with it, and so does the breath-hold.',
    before: ccExam(1),
    goal: { label: 'Change the pitch or the rotation time', arm: () => { const v = ccScan()?.groups[0]; return v && v.pitch + '/' + v.rot; }, done: (a) => { const v = ccScan()?.groups[0]; return !!v && v.pitch + '/' + v.rot !== a; } },
  },
  {
    sel: '.cc [data-dose]',
    title: 'Dose, before the scan',
    text: 'The dose is worked out again at every change. <b>CTDIvol</b> is the output for this '
      + 'technique, and <b>DLP</b> is that times the length scanned. <b>(N)</b> means it is under the '
      + 'notification value set for the protocol. Over it, the console asks before it will confirm.',
    before: ccExam(1),
  },
  {
    sel: ['.cc [data-tabs]', '.cc [data-slots]'],
    title: 'Timing, recons and film',
    text: 'The three tabs change the right half of the table: breathing and delays, reconstruction, '
      + 'filming. On the recon tab one scan can be reconstructed up to ten ways, <b>R1</b> to <b>R10</b>, for no extra '
      + 'dose. R2 is already set: the same chest in thinner slices with a sharp lung kernel. Its <b>D</b> '
      + 'means the same field and centre as R1.',
    before: ccExam(1),
    goal: { label: 'Open the recon tab', done: () => CC()?.state.tab === 'recon' },
  },
  {
    sel: ['.cc [data-a="cl:apps:all"]', '.cc [data-a="cl:apps:0"]'],
    title: 'Auto Apps: reformats by themselves',
    text: 'Click the <b>Auto Apps</b> cell and choose <b>DirectMPR</b>. Press <b>Start New</b>, click an '
      + '<b>Unused</b> key and pick <b>2MM AVG CORONAL</b> from the list. With <b>Auto Batch</b> on, the coronal images '
      + 'are made as soon as the scan is reconstructed. With it off, a screen opens after the scan where you '
      + 'set their range yourself.',
    before: async () => { await ccExam(1)(); if (CC()) { CC().state.tab = 'recon'; CC().app.dirty(); } },
    goal: { label: 'Set up a batch protocol with Auto Batch on', done: () => !!ccScan()?.groups.some((v) => Object.values(v.mpr || {}).some((q) => q.batch.some((p) => p.auto))) },
  },
  {
    sel: '.cc [data-a="confirm"], .cc [data-a="pause"]',
    title: 'Confirm the scan',
    text: 'The same key as for the scouts. It checks the prescription, gives any dose warning and arms the '
      + 'scanner.',
    needs: 'The scouts have not been taken yet.',
    before: ccExam(1),
    goal: { label: 'Confirm the scan', done: () => ccScan()?.stage === 'confirmed' || !!ccScan()?.scanned },
  },
  {
    sel: ['.cc [data-a="pause"]', '.cc [data-a="fence"]'],
    title: 'Pause, and Jump the Fence',
    text: '<b>Pause</b> lets the group being scanned finish and holds the next one. While it is held, the '
      + 'key beside it, <b>Jump the Fence</b>, goes back to the prescription. Groups already scanned are '
      + 'locked, the rest can be changed, and Confirm carries on from there. Press Pause again to resume.',
    needs: 'Go back and confirm the scan first.',
  },
  {
    sel: ['.cc-desk .ky', '.cc-desk .msg'],
    title: 'Move to Scan, then Start',
    text: 'For the scan itself the table waits for you. Watch the patient, the lines and the gantry '
      + 'while it moves. The gantry has been speeding up since Confirm, and you can hear it. Start flashes when it is up '
      + 'to speed and the table is in place.',
    needs: 'Go back and confirm the scan first.',
    goal: { label: 'Run the scan', done: () => !!ccScan()?.scanned },
  },
  {
    sel: '.cc-mon',
    title: 'The images',
    text: 'The images come in one after another as they are reconstructed. The list on the left has every '
      + 'recon, with the reformats as series of their own from 200. Scroll through the slices, and set the window with the sliders or by dragging with the '
      + 'right button. R2 opens in a lung window.',
    needs: 'The chest has not been scanned yet.',
    before: async () => { await ccExam(1)(); if (ccScan()?.scanned) CC().app.mon.show('img', true); },
  },
  {
    sel: '.cc [data-a="nav:retro"]',
    title: 'Reconstructing it again',
    text: 'While the scan data is still on the console, <b>Retro Recon</b> makes new images from it: '
      + 'thinner, sharper, a smaller field. No more x-rays. <b>Recon Mgmt</b> shows the queue, and is '
      + 'where scan data is reserved so that it is not overwritten.',
    before: ccExam(1),
  },
  {
    sel: '.cc [data-a="end"]',
    title: 'End the exam',
    text: 'The dose report is saved as series 997, and a scan started by Smart Prep also keeps a picture of the slice, its ROI and the HU curve. Because this patient came from the list, the '
      + 'console asks how it went: <b>COMP</b> completed, <b>DISC</b> discontinued, <b>DEFER</b> not done today.',
    before: ccExam(0),
    goal: { label: 'End the exam', done: () => !!CC() && !ccx(), leaves: true },
  },
];
export const CONSOLE_END = {
  title: 'That is a whole CT exam',
  text: 'The other protocols go the same way. <b>Pulmonary Embolism CTA</b> adds contrast and Smart Prep, '
    + 'which watches a vessel and starts the scan when the contrast arrives: after the first slice press <b>Monitor Phase</b>, click '
    + 'the vessel on the picture beside it, then Start. <b>Scan Phase</b> starts the scan early. <b>Daily Prep</b> warms the '
    + 'tube up at the start of the day, and <b>Protocol Management</b> is where you keep your own protocols.',
};

// The other scanner's console (ctConsole2.js), on the same chest. Written for someone who has not
// used the first one: the two tutorials do not refer to each other.
const cxEl = (f) => ccx()?.els?.find(f);
const cxScano = () => cxEl((e) => e.mode === 'DualScano'), cxMain = () => cxEl((e) => e.mode === 'Helical');
const cxScouted = () => !!ccx()?.els && ccx().els.filter((e) => e.mode === 'DualScano').every((e) => e.done);
const cxOpen = (view) => async () => {
  const c = CC(); if (!c) return; c.open(); if (!c.state.run) c.state.dialogs = [];      // nothing left open from the step before
  if (view && ccx()?.els && !c.state.run) { if (view === 'plan') { if (cxScouted() && c.state.view !== 'plan' && !cxMain()?.done) c.app.toPlan(); } c.app.dirty(); }
};
const cxExam = (view) => async () => {
  const c = CC(); if (!c) return;
  if (!ccx()) { if (c.state.pt.id !== '7002') c.app.fromList('7002'); await c.app.openExam(c.app.C.LIBRARY.find((p) => p.no === 96)); }
  await cxOpen(view)();
};
const cxTab = (tab, view) => async () => { await cxExam(view)(); if (CC() && cxMain() && !CC().state.run) { const s = CC().state; s.sel = ccx().els.indexOf(cxMain()); s.tab = tab; CC().app.dirty(); } };
export const CONSOLE2_STEPS = [
  {
    sel: '.c2-fit',
    title: 'The scanner\'s own console',
    text: 'One screen for the whole exam. The panel at the top left never changes: disk space, the queues, '
      + 'couch position and height, and how hot the tube is. The strip along the bottom is the key panel. '
      + 'Only its keys can move the couch or make x-rays.',
    before: async () => { await cxOpen()(); CC()?.app.clearTable(); },
  },
  {
    sel: '.c2 [data-a="appoint"]',
    title: 'Who is on the couch?',
    text: 'An exam starts with the patient. <b>Appoint.</b> opens the appointment list, which fills in the name, '
      + 'ID and study, so nothing has to be typed. <b>Emergency</b> gives a temporary ID to a '
      + 'patient who cannot wait.',
    before: cxOpen(),
    goal: { label: 'Load QUILL, MARLOW from the list', done: () => CC()?.state.pt.id === '7002' || !!ccx() },
  },
  {
    sel: ['.c2 .bdy', '.c2 .slots'],
    title: 'Choose the exam plan',
    text: 'Click a part of the body and its protocols appear beside it. Adult, child and trauma have their own '
      + 'sets. This request is a plain chest: choose the <b>Chest</b>, then <b>96 Chest C-</b>. '
      + 'If the ID box turns red, the patient has not been entered yet.',
    needs: 'Load the patient first.',
    before: cxOpen(),
    goal: { label: 'Open Chest C-', done: () => !!ccx()?.els, leaves: true },
  },
  {
    sel: '.c2 .lst',
    title: 'The scan list',
    text: 'The whole exam, top to bottom: two scanograms, then the scan. Under <b>Start</b>, <b>P</b> waits for you '
      + 'to press the key and <b>A</b> follows on by itself. Click the letter to change it. Positions are in '
      + 'millimetres from the couch zero, and they count up towards the head.',
    before: cxExam(),
  },
  {
    sel: '.c2 [data-a="close"]',
    title: 'Set the zero at the patient',
    text: 'All those positions need a starting point, and that is set in the room. Go there now.',
    before: cxExam(),
    goal: { label: 'Press Scan room', done: () => !!CC() && !CC().state.open },
  },
  {
    sel: '#ctIsocentre',
    title: 'Zero at the sternal notch',
    text: 'The couch has been driven in for you, with the light on the sternal notch (<b>SN</b>). Zero it here. '
      + 'If the zero is in the wrong place, every scan in the list is off by the same amount.',
    before: async () => { await cxExam()(); if (!S().ct.isocentred) CC()?.app.bringTo(); CC()?.app.close(); },
    goal: { label: 'Set the couch zero', done: () => !!S().ct.isocentred },
  },
  {
    sel: '#ctConsoleOpen',
    title: 'Back to the console',
    text: 'The exam is where you left it.',
    before: () => CC()?.app.close(),
    goal: { label: 'Open the console', done: () => !!CC()?.state.open },
  },
  {
    sel: '.c2 [data-a="confirm"]',
    title: 'Confirm',
    text: 'Confirm sends the settings to the scanner. It does not move anything or make x-rays. '
      + 'The message at the corner of the picture says what the scanner is waiting for next.',
    before: async () => { await cxExam()(); if (CC() && !S().ct.isocentred) { CC().app.bringTo(); $('ctIsocentre')?.click(); } },   // zeroed for whoever skipped it
    goal: { label: 'Press Confirm', done: () => !!CC()?.state.armed || cxScouted() },
  },
  {
    sel: ['.c2 .str .mid', '.c2 .msg'],
    title: 'Blinking, then lit',
    text: 'The scan start key does two jobs. <b>Blinking</b>, it moves the couch to the start. <b>Lit</b>, it '
      + 'starts the x-rays. Press it once for each. Both scanograms are taken, one out and one back. '
      + '<b>Abort</b> stops everything. <b>Space</b> and <b>Esc</b> work as the same two keys.',
    needs: 'Go back and press Confirm first.',
    goal: { label: 'Take both scanograms', done: cxScouted },
  },
  {
    sel: '.c2 [data-a="scanplan"]',
    title: 'ScanPlan',
    text: 'It glows once the scanograms are in. It opens them side by side with the planned scan drawn on top.',
    needs: 'The scanograms have not been taken yet.',
    goal: { label: 'Open ScanPlan', done: () => CC()?.state.view === 'plan' || !!cxMain()?.done },
  },
  {
    sel: ['.c2 [data-c="lat"]', '.c2 [data-c="ap"]'],
    title: 'Place the scan',
    text: 'The box is the scan. Drag an edge: it should start just above the lung apices and end below the '
      + 'costophrenic angles, with the skin inside on both sides. The start and end in the list follow. Any more length '
      + 'is dose with nothing to show for it.',
    needs: 'The scanograms have not been taken yet.',
    before: cxExam('plan'),
    goal: { label: 'Move an edge of the box', arm: () => { const e = cxMain(); return e && e.s + '/' + e.e; }, done: (a) => { const e = cxMain(); return !!e && e.s + '/' + e.e !== a; } },
  },
  {
    sel: ['.c2 .tb', '.c2 .tp'],
    title: 'Scan Details',
    text: 'Everything about the exposure. Boxes with a white outline open a choice or a keypad, and grey ones are worked out for you. '
      + '<b>HP</b> is the helical pitch: couch travel per rotation, counted in detector rows. '
      + 'Shorten the rotation time and watch <b>Total ScanTime</b>, which is the breath-hold.',
    before: cxTab('Scan Details', 'plan'),
    goal: { label: 'Change the rotation time or the pitch', arm: () => { const e = cxMain(); return e && [e.rot, e.pf, e.pfName].join(); }, done: (a) => { const e = cxMain(); return !!e && [e.rot, e.pf, e.pfName].join() !== a; } },
  },
  {
    sel: '.c2 [data-a="aec"]',
    title: 'The noise you will accept',
    text: 'The mA box reads <b>R ***</b> because the scanner chooses the mA as it goes. What you choose is the '
      + 'image noise, as an <b>SD</b>. Halve the SD and the dose goes up four times. The scanograms tell it '
      + 'how thick the patient is, so an off-centre patient gets the wrong dose.',
    before: cxTab('Scan Details', 'plan'),
  },
  {
    sel: '.c2 .tp',
    title: 'Dose, before the scan',
    text: 'The planned <b>CTDIvol</b> and <b>DLP</b>, for this scan and for the whole protocol. If the plan '
      + 'goes over the notification value, the console stops at Confirm and asks for a reason.',
    before: cxTab('Dose', 'plan'),
  },
  {
    sel: '.c2 .tp',
    title: 'One scan, several sets of images',
    text: 'Each small tab is one reconstruction from the same x-rays. An orange tab is switched on. <b>Axial-1</b> is for soft '
      + 'tissue and <b>Axial-2</b> is a sharp lung filter. <b>Volume</b> is the thin set for reformats.',
    before: cxTab('Recon. Details', 'plan'),
    goal: { label: 'Open Axial-2', done: () => CC()?.state.rtab === 'a2' },
  },
  {
    sel: '.c2 [data-a="confirm"]',
    title: 'Confirm the scan',
    text: 'The same button again. This time the console shows how far the couch will travel. Look at the patient, '
      + 'the IV line and the tubing before you press OK.',
    needs: 'The scanograms have not been taken yet.',
    before: cxTab('Protocol', 'plan'),
    goal: { label: 'Confirm the couch movement', done: () => !!CC()?.state.armed || !!cxMain()?.done },
  },
  {
    sel: ['.c2 .str .mid', '.c2 .msg', '.c2 [data-c="slice"]'],
    title: 'Move, then scan',
    text: 'Blinking: press to move the couch. The key lights once the gantry, which started turning at Confirm, is up to speed. Lit: press to scan. The patient is told to breathe in and hold, '
      + 'and the first pictures appear while the couch is still moving. They are marked <b>Not for Diagnosis</b>.',
    needs: 'Go back and confirm the scan first.',
    goal: { label: 'Run the scan', done: () => !!cxMain()?.done },
  },
  {
    sel: '.c2 [data-a="autoview"]',
    title: 'The finished images',
    text: 'The full images are reconstructed after the scan, and the counter at the top left runs down as they finish. '
      + '<b>Autoview-s</b> shows any set. <b>Raw-Data</b> makes new ones '
      + 'from the same scan, with another filter, field or thickness, and no more x-rays.',
    needs: 'The chest has not been scanned yet.',
    before: cxOpen(),
  },
  {
    sel: '.c2 [data-a="stoprot"]',
    title: 'Stop the gantry',
    text: 'The gantry keeps turning after the last scan, ready for another. Check the images while the patient is still '
      + 'on the couch. If nothing has to be repeated, press <b>Stop Rotate</b>.',
    needs: 'The chest has not been scanned yet.',
    before: cxOpen(),
    goal: { label: 'Press Stop Rotate', done: () => !!cxMain()?.done && !CC().state.spin },
  },
  {
    sel: '.c2 [data-a="next"]',
    title: 'Next Patient',
    text: 'This closes the exam, sends the dose summary with the images and clears the console for the next patient. '
      + '<b>Quit Exam</b> is for an exam that ends before every scan is done.',
    needs: 'Go back and stop the gantry first.',
    before: cxOpen(),
    goal: { label: 'Press Next Patient', done: () => !!CC() && !ccx(), leaves: true },
  },
];
export const CONSOLE2_END = {
  title: 'That is a whole CT exam',
  text: 'Next, try a protocol with contrast. <b>98 Chest +C SureStart</b> takes one slice, puts a circle on the pulmonary artery for you to check, '
    + 'then watches it fill and starts the scan by itself. The slice and the HU curve are saved with the exam. The stroke set under <b>Head, Group B</b> scans '
    + 'the brain without moving the couch at all. <b>Utility</b> is where you warm the tube up and edit the protocols.',
};

// ---------------------------------------------------------------- ECG GATING
// The ECG monitor in the CT room, and what a gated scan takes from it. The console part is the General
// Electrons one (TUT_IFACE and TUT_VENDOR in tutorial.js).
const ecgOf = () => S().ct.ecg, ecgIs = (id) => ecgOf().z?.find((q) => q.id === id)?.is === 'ok';
const ecgOpen = (open) => async () => {
  CC()?.app.close(); while (S().subjectLoading) await new Promise((r) => setTimeout(r, 80));
  if (!['chest', 'chestabdopelvis'].includes(S().subject)) { const sel = $('subjectSel'); sel.value = 'chest'; sel.dispatchEvent(new Event('change')); while (S().subjectLoading) await new Promise((r) => setTimeout(r, 80)); }
  if (document.body.classList.contains('tut-on') && $('ecgPanel').classList.contains('open') !== open) $('ecgTab').click();
};
const gatedExam = async () => { if (!CC()) return; const A = CC().app, P = A.C.NEW_PATIENT; if (!ccx()) await A.startExam(A.findProtocol('5.12'), { ...P, name: 'WREN, ROBIN (GENERATED NAME)', id: '7012' }); await ccOpen(0); CC().state.ecg.tab = 'Live'; A.dirty(); };
export const ECG_STEPS = [
  {
    sel: '#ecgTab',
    title: 'Why a heart scan needs an ECG',
    text: 'The heart moves with every beat, so its images are taken from the quiet part of the beat, usually '
      + 'late in diastole. The scanner finds that moment by counting from the <b>R wave</b>. A monitor beside '
      + 'the couch supplies the wave. Open its panel.',
    before: ecgOpen(false),
    goal: { label: 'Open the ECG panel', done: () => $('ecgPanel')?.classList.contains('open') },
  },
  {
    sel: ['#ecgOn', '#ecgLink', '#ecgScreen'],
    title: 'Turn it on and connect it',
    text: 'Two separate things. The monitor can show a perfect wave that never reaches the scanner, '
      + 'because the cable between them is not connected. Check both before the patient is on the couch.',
    before: ecgOpen(true),
    goal: { label: 'Turn it on and connect it to the scanner', done: () => ecgOf().on && ecgOf().linked },
  },
  {
    sel: ['#ecgTray', '#ecgFig'],
    title: 'Place the four pads',
    text: 'Drag each pad to its place. <b>White</b> goes on the patient\'s right, below the collarbone, and '
      + '<b>black</b> opposite it on the left. <b>Green</b> goes low on the right and <b>red</b> low on the left. '
      + 'The patient faces you, so their left is on your right. The pads and leads sit clear of the heart, '
      + 'where metal would streak the images. The skin should be clean, dry and free of hair.',
    before: ecgOpen(true),
    needs: 'Go back and turn the monitor on first.',
    goal: { label: 'Place all four pads', done: () => Object.keys(ecgOf().pads).length === 4 },
  },
  {
    sel: ['#ecgTest', '.ecg-z', '#ecgFig'],
    title: 'Check the impedance',
    text: 'This measures how well each pad is in contact with the skin. Under 50 kΩ is good. <b>HIGH</b> means the pad '
      + 'is not sticking: put on a new one. <b>WRONG SITE</b> means it is not where its color belongs: move it. '
      + 'Then check again, because a pad that has been changed has not been measured.',
    before: ecgOpen(true),
    needs: 'Go back and turn the monitor on first.',
    goal: { label: 'Get OK on all four', done: () => ['RA', 'LA', 'RL', 'LL'].every(ecgIs) },
  },
  {
    sel: '#ecgScreen',
    title: 'Read the wave',
    text: 'Look for a tall, upright R wave on a flat, quiet line. The white tick above each one shows that the monitor '
      + 'has found it. If white and red change places the wave is upside down, and the scanner may count from the wrong '
      + 'peak. The same wave is now on the gantry display.',
    before: ecgOpen(true),
  },
  {
    sel: '.cc canvas[data-draw="ecg"]',
    title: 'The wave on the console',
    text: 'A cardiac protocol shows the wave on the scout page and again on the series page. Look at it once more just before you '
      + 'scan. With no signal the console says so, and asks before it goes on at a standard rate.',
    before: gatedExam,
  },
  {
    sel: '.cc [data-a="gate"]',
    title: 'The rate sets the scan',
    text: 'The rate comes from the monitor, and the table speed follows from it: a slow heart needs a slow table, so that '
      + 'no part of the heart is missed between beats. Breath holding and nerves both change the rate, so practise the breath hold '
      + 'and watch what the rate does.',
    before: gatedExam,
  },
];
export const ECG_END = {
  title: 'Ready for a gated scan',
  text: 'From here a gated scan runs like any other: scouts, box, Confirm, Start. Taking the patient off the couch at '
    + 'the end takes the pads off too, so the next patient starts with new ones.',
};

// ---------------------------------------------------------------- CONTRAST
// Runs inside CT mode: an iodinated study is a CT examination with an injector clock.
export const CONTRAST_STEPS = [
  {
    sel: '#subjectGrp',
    title: 'Contrast needs vessels',
    text: 'Iodinated contrast goes into a vein and is carried round the circulation, so the '
      + 'subject must carry a segmented vessel map: the chest, chest / abdo / pelvis or head and neck. Every '
      + 'enhancement you will see — the pulmonary arteries, the aorta, the liver, the kidneys — is '
      + 'worked out from where the bolus has reached in that anatomy at the moment of the scan.',
    goal: {
      label: 'Load the chest',
      done: () => S().subject === 'chest' || S().subject === 'chestabdopelvis',
    },
  },
  {
    sel: ['#ctIsocentre', '#ctMoveScan', '#ctStart'],
    title: 'Scouts first',
    before: injectorOpen(false),
    text: 'Contrast is timed against a scan plan, and the plan is drawn on the scouts. Zero the '
      + 'table and acquire the scouts — the CT Tutorial explains each of these; here '
      + 'they are only the way in.',
    goal: {
      label: 'Zero the table, acquire the scouts',
      done: () => S().ct.scoutsReady === true,
    },
  },
  {
    sel: '#ctrstTab',
    title: 'The contrast injector',
    before: injectorOpen(false),
    text: 'Opens the power injector. Contrast needs a subject with a vessel map, so it is '
      + 'available on the chest, CAP and head and neck. The panel is a separate machine with its own interface — '
      + 'that is why it does not follow the scanner\'s vendor colours.',
    goal: {
      label: 'Open the contrast panel',
      when: () => !$('ctrstPanel')?.classList.contains('blocked'),
      unless: 'Contrast needs a subject with a vessel map — go back to the first step and load the chest.',
      done: () => $('ctrstPanel')?.classList.contains('open'),
    },
  },
  {
    sel: '#ctrstOn',
    title: 'Power',
    before: injectorOpen(true),
    text: 'ON arms the injector and loads the solved timeline for this patient and this '
      + 'programme. Nothing is injected yet: the clock starts only when the injection does — '
      + 'by hand with ▶, or with the tracking series on a bolus-tracked study.',
    goal: {
      label: 'Turn the injector on',
      done: () => !!S().contrast.on,
    },
  },
  {
    sel: '#ctrstBar',
    title: 'Programming the injection',
    before: injectorOpen(true),
    text: 'The bar is the injection as a timeline: contrast in green, saline in blue, drawn to '
      + 'scale in time. Each phase carries a volume and a flow rate. Flow rate '
      + 'sets how tight the bolus is — 4–5 mL/s for a CTA, slower for a portal-venous study. The '
      + 'saline chaser is not padding: it pushes the tail of the contrast out of the arm veins and '
      + 'into the circulation, so all of what you paid for is doing work. Where the injector can '
      + 'be programmed, tap a phase to change it on the keypad.',
    goal: {
      label: 'Open a phase and change a value',
      when: () => !!S().computeInfo && S().realistic === 'ct',
      unless: 'Nothing to change here: the protocol is a fixed preset timeline. Programming the '
        + 'injector is part of Realistic CT.',
      arm: () => JSON.stringify(S().contrast.params),
      done: (a) => JSON.stringify(S().contrast.params) !== a,
    },
  },
  {
    sel: '.grp:has(#ctrstConc)',
    title: 'The agent',
    before: injectorOpen(true),
    text: 'Concentration is milligrams of iodine per millilitre. Enhancement follows the iodine '
      + 'delivered per second — concentration × flow rate — so a 400 mgI/mL agent at 4 mL/s does '
      + 'what 350 does at about 4.6. That iodine delivery rate, not the volume, is what sets how '
      + 'bright the aorta gets.',
  },
  {
    sel: '.grp:has(#ctrstSite)',
    title: 'Injection site',
    before: injectorOpen(true),
    text: 'Where the needle is changes when — and how sharply — the bolus arrives. The basilic '
      + 'vein is the reference route every timing chart assumes; a cannula in a hand vein caps the '
      + 'flow rate at about 1.5 mL/s whatever its gauge, too slow for an arterial phase. A central line\'s tip already '
      + 'sits at the cavoatrial junction, so its bolus skips the peripheral veins and arrives '
      + 'earliest and sharpest. The arterial sites are the instructive ones: a radial or femoral '
      + 'bolus must first cross the limb\'s capillary bed before it can return to the heart, so '
      + 'it comes back later and flatter — the limb is not part of the segmented anatomy, so its '
      + 'transit is estimated as a mixing bed plus a transport delay, and the note under the '
      + 'selector says exactly what was assumed. This one works on the browser engine too: each '
      + 'site ships its own solved timeline.',
    goal: {
      label: 'Switch the injection site and watch the curves move',
      when: () => S().contrast.on,
      unless: 'Turn the injector ON first — the power button at the top of the panel.',
      arm: () => S().contrast.params.site,
      done: (a) => S().contrast.params.site !== a,
    },
  },
  {
    sel: '.grp:has(#ctrstHr)',
    title: 'The patient',
    before: injectorOpen(true),
    text: 'Cardiac output is the dominant variable in contrast timing, and this is where the '
      + 'teaching is. Heart rate × stroke volume gives the output; a patient in failure with a low '
      + 'output takes markedly longer to bring the bolus round and peaks higher when it arrives. '
      + 'With the solver running you can change these and watch the predicted enhancement curve '
      + 'move — then think about what a fixed 25-second delay would have done to that patient.',
    goal: {
      label: 'Change the heart rate or stroke volume',
      when: () => !!S().computeInfo && S().realistic === 'ct',
      unless: 'Nothing to change here: the preset timeline is one fixed patient. Changing the '
        + 'circulation is part of Realistic CT.',
      arm: () => S().contrast.params.cardiac_output_l_min,
      done: (a) => S().contrast.params.cardiac_output_l_min !== a,
    },
  },
  {
    sel: '#ctrstCurve',
    title: 'Predicted enhancement',
    before: injectorOpen(true),
    text: 'The solved haemodynamics: iodine concentration against time in the pulmonary artery and '
      + 'the aorta, converted to the HU they would show. The gap between the two curves is the '
      + 'window in which you can catch the pulmonary arteries before the systemic circulation '
      + 'fills — the PE study. The vertical line is the injector clock, so you can watch it walk '
      + 'across the curve while the injection runs.',
  },
  {
    sel: '#ctScanGroups tr.sg-row:first-child td:last-child',
    title: 'Timing the scan',
    before: injectorOpen(false),
    needs: 'The scan plan appears once the scouts are on screen — go back and acquire them.',
    text: 'A <b>fixed delay</b> assumes an average circulation; the patient you set up a few steps '
      + 'ago may not have one. <b>Bolus tracking</b> plans a monitoring series — one low-dose slice '
      + 'scanned every second or two with an ROI on the vessel — and fires the diagnostic scan '
      + 'when the ROI crosses a threshold. <b>Test bolus</b> injects a small dose first and '
      + 'measures the arrival time. Click the delay cell and choose bolus tracking.',
    goal: {
      label: 'Set the scan delay to bolus tracking',
      done: () => (S().ct.groups || []).some((g) => g.delayMode === 'bolus' || g.delayMode === 'test'),
    },
    block: false,
  },
  {
    sel: ['#ctrstGo', '#ctrstReset'],
    title: 'Start the injection',
    before: injectorOpen(true),
    text: 'Starts the injector clock. From this moment the images the scanner reconstructs are '
      + 'taken at whatever time the clock reads — that is the entire game. Start it, watch the '
      + 'curve, and scan at the phase you want. On a bolus-tracked study you do not have to press '
      + 'this at all: the tracking window has the same transport, and starting tracking starts the '
      + 'injection with it.',
  },
  {
    // MOVE TO SCAN has to be lit beside START: the console will not start away from the scan start
    sel: ['#ctStart', '#ctMoveScan'],
    title: 'Run the study',
    before: injectorOpen(false),
    text: 'Press <b>MOVE TO SCAN</b>, then <b>START</b>. The monitoring series opens the tracking '
      + 'window: put the ROI in the vessel you are timing for (the main pulmonary artery for a '
      + 'PE study, the descending aorta for an aortogram) and start tracking, which starts the '
      + 'injection with it. The scan fires when the ROI crosses the threshold, or when you press '
      + 'SCANNING PHASE yourself. On a fixed delay, start the injection with ▶ and scan when the '
      + 'clock reads your delay.',
    goal: {
      label: 'Run the scan with contrast on board',
      done: () => /complete/i.test($('ctHint')?.textContent || ''),
    },
  },
  {
    sel: ['#ctSliceSlider', '#ctSliceCanvas'],
    title: 'Was it the right phase?',
    before: injectorOpen(false),
    needs: 'The slice viewer appears once a scan has been run.',
    text: 'Scroll to the vessel you timed for. Arterial phase: the aorta bright, the liver barely '
      + 'touched. Too early and the contrast is still in the right heart; too late and it has '
      + 'washed through to everything. Run it again with a different trigger, site or cardiac '
      + 'output and compare the series — the difference is the lesson.',
    block: false,
  },
];

// ---------------------------------------------------------------- EDITOR
export const EDITOR_STEPS = [
  {
    sel: '#edPage',
    title: 'The model editor',
    text: 'A voxel phantom is a 3D grid where every cell holds a material id — bone, fat, muscle, '
      + 'lung, air, metal. That grid is all the scanners ever see. Here you can build one by hand '
      + 'or alter an existing one, then save it as a subject and image it.',
  },
  {
    sel: '.grp:has(#edNewSize)',
    title: 'Starting a model',
    text: 'Name it and choose a grid size. Bigger grids resolve finer structure and cost more to '
      + 'ray-cast through — the same trade you make choosing a reconstruction matrix. Start small '
      + 'while you are learning the tools.',
    goal: {
      // Creating a model at the SAME grid size leaves the DOM identical, so there would be
      // nothing to detect. Asking for a different size is both checkable and the better
      // lesson: it makes the resolution-versus-cost trade concrete.
      label: 'Create a blank model at a different grid size',
      arm: () => $('edSlice')?.max,
      done: (a) => $('edSlice')?.max !== a,
    },
  },
  {
    sel: '#edPreset',
    title: 'Loading a preset',
    text: 'Rather than starting from nothing, load an existing phantom and modify it. This is the '
      + 'quickest way to build a teaching case: take the chest, paint in a lesion or a piece of '
      + 'metal, and scan it. The Foot is the smallest anatomical preset, and the quickest to edit.',
  },
  {
    sel: '#edSlice',
    title: 'Slice navigation',
    text: 'You paint one transverse slice at a time, exactly as the volume is stored. Step through '
      + 'the stack to see how the anatomy changes with level — and remember that a structure has to '
      + 'be painted on every slice it passes through to exist in three dimensions.',
    goal: {
      label: 'Move to a different slice',
      arm: () => $('edSlice')?.value,
      done: (a) => $('edSlice')?.value !== a,
    },
  },
  {
    sel: '#edMats',
    title: 'The material palette',
    text: 'Every material carries its own energy-dependent attenuation, taken from the NIST tables. '
      + 'That is why cortical bone, marrow and fat look different in the image without anyone '
      + 'assigning them a brightness — the difference falls out of the physics. Pick one to paint '
      + 'with.',
    goal: {
      label: 'Select a material',
      arm: () => document.querySelector('#edMats .on')?.textContent,
      done: (a) => document.querySelector('#edMats .on')?.textContent !== a,
    },
  },
  {
    sel: '#edTools',
    title: 'Tools and brush size',
    text: 'Paint, erase, fill. The brush size is in voxels, so its real-world size depends on the '
      + 'grid spacing of the model you are working in.',
  },
  {
    sel: '#edWrap',
    title: 'Painting',
    text: 'Drag on the slice to lay material down. The 3D preview beside it rebuilds as you go, so '
      + 'you can see the shape you are actually making rather than guessing from cross-sections.',
    block: false,
  },
  {
    sel: '.grp:has(#edSaveSession)',
    title: 'Saving',
    needs: 'Create or load a model first — there is nothing to save yet.',
    text: '<b>Save to session</b> registers the model as a subject immediately — switch to X-ray or '
      + 'CT and it is in the subject list, ready to image. <b>Download</b> writes it to a file you '
      + 'can keep and load again later.',
    goal: {
      // A saved model shows up as a "Custom: …" entry in the subject selector — that is the
      // observable effect, and the only one, so it is what the goal watches.
      label: 'Save the model to the session',
      arm: () => customCount(),
      done: (a) => customCount() > a,
    },
  },
];

// ---------------------------------------------------------------- BARIUM
// Runs inside x-ray mode: fluoroscopy is projection radiography with a clock.
export const BARIUM_STEPS = [
  {
    sel: '#subjectGrp',
    title: 'A barium study needs a gut',
    text: 'Barium is enteric contrast: it goes down the oesophagus, not into a vein, so the '
      + 'subject must carry a segmented GI tract. Chest / abdo / pelvis is the one that does. '
      + 'Everything in this tutorial — transit, gravity, coating — happens inside that '
      + 'segmented anatomy.',
    goal: {
      label: 'Load Chest / abdo / pelvis',
      done: () => S().subject === 'chestabdopelvis',
    },
  },
  {
    sel: '#giTab',
    title: 'The fluoroscopy panel',
    before: bariumOpen(false),
    text: 'The BARIUM tab hangs on the left edge, beside CONTRAST. It is greyed out for any '
      + 'subject without GI data — the honest signal lives on the closed tab, not buried in a '
      + 'message after you open it.',
    goal: {
      label: 'Open the barium panel',
      when: () => !$('giTab')?.disabled,
      unless: 'The tab is greyed out — go back and load Chest / abdo / pelvis first.',
      done: () => $('giPanel')?.classList.contains('open'),
    },
  },
  {
    sel: '#giOn',
    title: 'Power',
    before: bariumOpen(true),
    text: 'ON loads the GI geometry — the tract\'s centreline, calibre and volume, measured from '
      + 'the segmentation — and arms the study. Nothing is administered yet: that is what the '
      + 'transport button below does.',
    goal: {
      label: 'Turn the barium study on',
      done: () => !!S().barium.on,
    },
  },
  {
    // the whole block is lit; the goal's own control is named first, so a phone scrolls to that
    sel: ['#giGasSeg', '.grp:has(#giRouteSeg)'],
    title: 'Route, volume, density — and technique',
    before: bariumOpen(true),
    text: '<b>Swallow</b> runs the tract from the top: oesophagus, stomach, small bowel, colon. '
      + '<b>Enema</b> loads 800 mL and runs it backwards from the rectum, against peristalsis, '
      + 'which is why an enema fills a colon in minutes that transit would take a day to reach. '
      + 'Density is the suspension strength in % w/v. <b>Single</b> contrast fills the lumen and '
      + 'you read its outline; <b>Double</b> adds gas — effervescent granules on a swallow, an '
      + 'insufflator on an enema — which pushes the barium off the non-dependent wall and leaves '
      + 'it as a thin coat. You then read the mucosal <i>surface</i>, which is where early '
      + 'disease lives.',
    goal: {
      label: 'Switch the technique to Double',
      done: () => S().barium.gasMl > 0,
    },
  },
  {
    // One rect, not two: lighting this group AND the rotate sliders across the screen made
    // the ring span the whole viewport, which isolates nothing.
    sel: ['.grp:has(#giStandSeg)', '#roomSel'],
    title: 'The patient is the pump',
    before: bariumOpen(true),
    text: 'There is no injector here — gravity is the only control you have over where the '
      + 'barium goes, and you steer it by turning the patient. Erect or lying is the room&rsquo;s: '
      + 'at the <b>wall stand</b> the patient stands, on the <b>table</b> they lie, supine or prone '
      + 'by the roll. The room selector and the rotate / tilt / roll sliders are the same controls '
      + 'you position with, because positioning the patient to move the agent IS the examination. '
      + 'Gravity applies from the moment you turn: stand the patient up at the wall and the stomach '
      + 'empties faster; roll them left and the fundus '
      + 'fills. In a double-contrast study the gas re-levels the instant you turn, pushing '
      + 'barium into whatever has just become dependent.',
    goal: {
      label: 'Change the patient\'s position — stand them at the wall, or roll them',
      arm: () => JSON.stringify([S().barium.erect, S().objRot]),
      done: (a) => JSON.stringify([S().barium.erect, S().objRot]) !== a,
    },
  },
  {
    sel: ['.gi-clock', '#giGo', '#giSpeedSeg'],
    title: 'The study clock',
    before: bariumOpen(true),
    text: 'Press ▶ and the agent is given: the clock starts and the solver moves barium through '
      + 'the tract in real time. Real time is slow — a stomach empties over half an hour — so '
      + 'the speed buttons compress it: at 300× a whole small-bowel series runs in about a '
      + 'minute. Pause whenever you want to screen; the study holds its state and continues '
      + 'where it left off.',
    goal: {
      label: 'Start the study and let it run',
      done: () => !!S().barium.study && S().barium.study.t > 30,
    },
  },
  {
    sel: '.grp:has(#giBars)',
    title: 'Where the barium is',
    before: bariumOpen(true),
    text: 'One bar per segment, in anatomical order. Amber is barium in the lumen; the pale band '
      + 'stacked after it is the mucosal coat — the part a double-contrast film is actually of, '
      + 'because the coat stays behind after the lumen empties. The blue shading from the right '
      + 'is gas. The line underneath is the mass audit: given, in the lumen, coating. It should '
      + 'always add up — if barium vanished anywhere, the physics would be lying to you.',
  },
  {
    sel: ['#rotor', '#fire'],
    title: 'Expose — this is fluoroscopy',
    text: 'The generator does not know the barium panel exists: you take an ordinary exposure, '
      + 'and whatever the study clock says is where the barium is on the film. Pause at the '
      + 'phase you want — early gastric filling, small-bowel transit at an hour, a filled colon '
      + 'on an enema — position, collimate, and expose. Compare films at different clock times '
      + 'from the image history, exactly as a fluoroscopy series would.',
    goal: {
      label: 'Take an exposure with barium in the tract',
      arm: () => (S().imgHistory || []).length,
      done: (a) => (S().imgHistory || []).length > a,
    },
  },
];

// ---------------------------------------------------------------- FLUOROSCOPY
// where every part of the C-arm and the workstation stands, as one value to compare
const armed = (f) => JSON.stringify([f.orbital, f.tilt, f.wig, f.lift, f.ext, f.long, f.tower]);
export const FLUORO_STEPS = [
  {
    sel: '.bay',
    title: 'The screening room',
    text: 'A General Electrons OEK C-arm stands over the stretcher: tube under the patient, image '
      + 'intensifier above, the C posed by the machine&rsquo;s own joint chain, its monitor cart '
      + 'beside it and a colleague at the controls. Fluoroscopy is not a photograph — it is a '
      + 'chain of tiny exposures on a clock, and everything in this mode follows from that. Drag '
      + 'to orbit, scroll to zoom.',
  },
  {
    sel: '#subjectGrp',
    title: 'A subject that moves',
    text: 'Fluoroscopy earns its dose by showing MOTION, so pick anatomy that has some. '
      + 'Chest / abdo / pelvis carries the full set: breathing, a beating heart, an '
      + 'oesophagus that can swallow, a stomach with peristalsis — plus the gut for barium '
      + 'and the vessels for angiography. All of it is derived from this subject&rsquo;s own '
      + 'segmentation. The limbs bend here as in the x-ray room — every joint slider works '
      + 'under the C-arm, and the next pulse images the new pose.',
    goal: {
      label: 'Load Chest / abdo / pelvis',
      done: () => S().subject === 'chestabdopelvis',
    },
  },
  {
    sel: '#flPedalRow',
    title: 'The pedal',
    text: 'Hold the button — or hold <b>Space</b> — and the beam is on: the image lives only '
      + 'while your foot is down. Release, and the last frame stays on the monitor, tagged '
      + '<b>LIH</b>. Last-image hold is the first habit of fluoroscopy: look at the held '
      + 'image, not at live radiation.',
    goal: {
      label: 'Screen for a moment, then release',
      arm: () => S().fluoro.pulses,
      done: (a) => !S().fluoro.pedal && S().fluoro.pulses > a,
    },
  },
  {
    sel: '.grp:has(#flPpsSeg)',
    title: 'Pulse rate — the dose you choose',
    text: 'The screen genuinely updates at the rate you pick: 30 pps is smooth, 3 pps is a '
      + 'slideshow — and one quarter the dose rate at the same technique. Watch the beam-on '
      + 'clock and the dose rate as you switch. Dropping from 30 to 7.5 pps is the single '
      + 'highest-yield habit this machine can teach. (The <b>PULSE</b> key on the control panel '
      + 'steps the same rates; its lamp is lit whenever the beam is pulsed, below the continuous 30.)',
    goal: {
      label: 'Change the pulse rate',
      arm: () => S().fluoro.pps,
      done: (a) => S().fluoro.pps !== a,
    },
  },
  {
    sel: 'label:has(#flFpd)',
    title: 'Intensifier or flat panel',
    text: 'The OEK 9800 carries a 9&Prime; image intensifier: a ROUND field in a black monitor, the '
      + 'drum at the top of the C. Tick <b>Flat panel detector</b> and a square panel takes its place '
      + '— watch the housing square off in the room — and the image fills the monitor edge to edge. '
      + 'The iris now closes as a square, and the dose meter knows it: the same field size '
      + 'irradiates 4/&pi; the area, so the DAP per pulse rises by a quarter at the same air kerma.',
    goal: {
      label: 'Change the detector (Space screens with it)',
      arm: () => S().fluoro.fpd,
      done: (a) => S().fluoro.fpd !== a,
    },
  },
  {
    sel: '.grp:has(#flAutoBtn)',
    title: 'The control panel, and its ABC',
    text: 'This is the OEK&rsquo;s own panel: the LCD reads kVp, the fluoro clock and mA, and a lamp '
      + 'beside a key says it is on. The ABC is fluoroscopy&rsquo;s AEC: a closed loop that re-meters '
      + 'kV and mA on every pulse. Pan from lung to abdomen while screening and watch the LCD climb '
      + 'the machine&rsquo;s fluoro curve — and the image contrast fall as the kV takes it. Press '
      + '<b>AUTO</b> in the GENERATOR group: its lamp goes out and the kVp and mA keys (and the '
      + 'sliders) hand you the technique and the consequences. <b>LOW DOSE</b> halves the dose rate '
      + 'and shows you the noise it costs; <b>FILM</b> takes one high-dose spot image straight to '
      + 'the directory.',
    goal: {
      label: 'Press AUTO for manual technique (and back, if you like)',
      arm: () => S().fluoro.abc,
      done: (a) => S().fluoro.abc !== a,
    },
  },
  {
    sel: '.grp:has(#flOrb)',
    title: 'The C-arm is the projection',
    text: 'In the x-ray room you turn the patient; here the MACHINE moves. Orbital swings '
      + 'the C through LAO/RAO, tilt runs cranial/caudal, and the column motions move the '
      + 'beam itself: lift raises the whole C (magnification), extend, wig-wag and long '
      + 'axis slide and swivel it over the table — pan the field across the patient and the ABC re-meters on '
      + 'whatever it crosses.',
    goal: {
      label: 'Swing the orbital',
      arm: () => S().fluoro.orbital,
      done: (a) => S().fluoro.orbital !== a,
    },
  },
  {
    sel: '.bay',                       // (the whole room: the drag is in it, the buttons at its foot)
    title: 'Take hold of it',
    text: 'Dragging in the room turns your view (<b>Orbit</b>). Press <b>Move equipment</b>, bottom right, and '
      + 'the places a hand would go light up. Hold the top of the C from the head or foot side to tilt '
      + 'it, from the other sides to swing the orbital. The handle by the control panel is the '
      + 'wig-wag, the top of the column the lift, the back of the boom the extend, and the handles at '
      + 'the very back roll the whole machine along the table. The monitors roll across the floor.',
    goal: {
      label: 'Press Move equipment and drag one of the lit places',
      arm: () => armed(S().fluoro),
      done: (a) => armed(S().fluoro) !== a,
    },
  },
  {
    sel: '.grp:has(#flIrisOpen)',
    title: 'Collimation and magnification',
    text: 'COLLIMATION is two devices. The iris (the left pill: open above, close below) narrows the '
      + 'whole field; the shutters (the right pill) bring two parallel leaves in from the sides, and '
      + 'the top pill turns them, so the field closes onto a long thin structure without cutting it. '
      + 'The leaves are drawn on the held image, so you can collimate WITHOUT screening. Close either '
      + 'and the DAP falls with the AREA — the air kerma at the centre does not move, which is '
      + 'exactly the difference between the two numbers on the dose meter. The mag selector (NORM, '
      + 'MAG 1, MAG 2) trades field size for sharpness and pays for it in dose rate.',
    goal: {
      label: 'Close the iris below 100 %',
      done: () => S().fluoro.iris < 1.0,
    },
  },
  {
    sel: '.grp:has(#flRotCW)',
    title: 'Electronic orientation',
    text: 'ORIENTATION turns the DISPLAY, not the beam — rotate with a tap (hold for a large '
      + 'adjustment) and a triangle appears on the held image, marking where the top of the NEXT '
      + 'run will be; the middle key resets the rotation. The round keys reverse the image left for '
      + 'right and top for bottom, live, each with its lamp. CONTRAST is electronic too: the middle '
      + 'key chooses brightness or contrast and the arrows set it — which takes the display off '
      + '<b>AUTO</b> and holds its window, so a pan onto thicker anatomy goes darker until AUTO is '
      + 'pressed again. This is how a real suite matches the monitor to the operator&rsquo;s view of '
      + 'the patient.',
    goal: {
      label: 'Dial a rotation — watch the triangle',
      done: () => S().fluoro.pendRot !== 0 || S().fluoro.dispRot !== 0,
    },
  },
  {
    sel: '.oekg:has(#flWorkstation)',
    title: 'Save, workstation, mode',
    text: '<b>SAVE</b> files what is on the live monitor in the image directory (the DIRECTORY '
      + 'button under the pedal opens it) and exposes nobody — a FILM is a new exposure, a save '
      + 'is not. <b>WORKSTATION</b> swaps the two monitors: the held image goes to the reference '
      + 'monitor and the reference comes to the live one, until the pedal takes the live monitor '
      + 'back. <b>MODE</b> steps the imaging mode: fluoro, DSA, and roadmap once a DSA run has made '
      + 'one; the LCD names it.',
    goal: {
      label: 'Swap the monitors',
      done: () => !!$('flWorkstation')?.classList.contains('on'),
    },
  },
  {
    sel: '.grp:has(#flHold)',
    title: 'Motion, and holding it',
    text: 'The patient starts still: <b>Motion off</b> is lit, a verification pose, not a '
      + 'physiology. Release it and the heart beats at whatever the HR slider says, the '
      + 'diaphragm runs its cycle, the stomach crawls. <b>Breath hold</b> then stops the '
      + 'breathing clock alone — every other rhythm keeps its own time, which is exactly '
      + 'what a patient does when you ask. <b>Swallow</b> sends a wall wave down the '
      + 'oesophagus (and a mouthful of barium with it, if a study is on).',
    goal: {
      label: 'Turn motion on',
      done: () => !S().fluoro.still,
    },
  },
  {
    sel: '.grp:has(#flDsaSeg)',
    title: 'DSA — everything unchanged vanishes',
    text: 'Arm DSA (here, or with MODE on the control panel) and screen: the start of the run '
      + 'takes a mask, and every following frame shows only what CHANGED — which should be '
      + 'nothing but iodine. Open the CONTRAST '
      + 'panel on the left edge, start an injection, and the vessels draw themselves. '
      + 'Breathing wrecks the subtraction (that is the lesson); breath-hold rescues it; '
      + 'pixel-shift nudges the mask; the run&rsquo;s peak opacification becomes a ROADMAP: '
      + 'live fluoro subtracted against it, so the vessels show WHITE and anything new — a wire '
      + '— black. Move the table or the C and it no longer fits.',
    goal: {
      label: 'Arm DSA',
      done: () => $('flDsa')?.classList.contains('on'),
    },
  },
  {
    sel: '.grp:has(#flWireIn)',
    title: 'A guidewire, steered on the roadmap',
    text: 'Pass a 0.035&Prime; wire from the femoral sheath and push it up the vessel tree the '
      + 'contrast solver runs on. It is imaged as what it is, steel in the beam, not a drawing. '
      + 'At a branch it goes where its angled tip points: <b>torque</b> the tip toward the branch, '
      + 'then <b>advance</b>; withdraw past it and the choice is undone. The readout says where '
      + 'the tip is. Steer on the roadmap, not on live contrast — that is what a roadmap is for.',
    goal: {
      label: 'Insert the wire and advance it',
      done: () => !!$('flWireIn')?.classList.contains('on') && !/^\s*(—|&mdash;)?\s*$/.test($('flWireLenV')?.textContent || ''),
    },
  },
  {
    sel: '.grp:has(#flRecSeg)',
    title: 'Cine',
    text: 'Arm the recorder and every pedal run is captured as a loop — DSA runs record '
      + 'themselves, as the real suite does. Play a loop back on the monitor, download it '
      + 'as .webm. A stored run you can study at leisure is worth more than screening the '
      + 'patient a second time.',
    goal: {
      label: 'Record a run and play it back',
      arm: () => document.querySelectorAll('.cinerow').length,
      done: (a) => document.querySelectorAll('.cinerow').length > a,
    },
  },
  {
    sel: '.grp:has(#flAkV)',
    title: 'The dose meter',
    text: 'Cumulative air kerma at the reference point, DAP, and the beam-on clock with the '
      + 'mandated five-minute alarm. Air kerma follows technique and time; DAP follows '
      + 'kerma times AREA, which is why collimation moves one number and not the other. '
      + 'These are the figures an operator is examined on — and the reset is the '
      + 'between-patient button.',
  },
  {
    sel: '.grp:has(#flTubeSeg)',
    title: 'Your dose, and the patient’s skin',
    text: 'Scatter comes from where the beam enters the patient, strongest back toward the '
      + 'tube. With the tube <b>under</b> the table it goes at the floor and your legs (a table '
      + 'skirt stops it); turn the tube <b>over</b> the table and it comes up at your eyes and '
      + 'thyroid. On a lateral, stand on the <b>detector</b> side. Step back and it falls with the '
      + 'square of the distance. The patient’s skin dose is worked out at the real entrance: '
      + 'raise the column and the skin comes toward the tube, so it climbs while the reference '
      + 'air kerma does not.',
    goal: {
      label: 'Put the tube over the table and screen: watch your eye dose climb',
      arm: () => S().fluoro.staff.eyes,
      done: (a) => S().fluoro.over === true && S().fluoro.staff.eyes > a,
    },
  },
  {
    sel: '#giTab',
    title: 'Where barium lives now (fluoro)',
    text: 'The BARIUM panel on the left edge runs the live GI study — swallow or enema, '
      + 'gravity steered by the positioning sliders, single or double contrast — and in '
      + 'this mode it finally has the pulsed image it always described. There is a '
      + 'dedicated barium tutorial on the X-ray card that walks the whole study; '
      + 'everything it teaches works here, on a clock.',
  },
  {
    sel: '.grp:has(#flAnkleStart)',
    title: 'Theatre: an ankle reduction',
    text: 'The other half of a C-arm&rsquo;s life is the operating theatre. <b>Start case</b> '
      + 'loads the Foot with a displaced Weber B fracture of the distal fibula — broken obliquely '
      + 'at the syndesmosis, short, shifted out and turned out — the leg on a bump so the C can '
      + 'reach it. Screen the AP, the MORTISE and the LATERAL (the view buttons swing the C), '
      + 'reduce the fragment with the forceps, and <b>Check</b>: out to length and in line within '
      + '2 mm and 5°, with the screening it took counted against you. The fragment&rsquo;s '
      + 'position is never printed: you read it off the image, as the surgeon does.',
    goal: {
      label: 'Start the case, screen, and check the reduction',
      done: () => /\(check \d+/.test($('flAnkleResult')?.textContent || ''),
    },
  },
];

// ---------------------------------------------------------------- MAMMOGRAPHY
export const MAMMO_STEPS = [
  {
    sel: '.bay',
    title: 'The upright unit',
    text: 'Tube head above, receptor below, and the compression paddle between them. The '
      + 'patient stands at the FRONT of the machine, so the chest wall lies along the '
      + 'plate’s front edge and the nipple points into the gantry — that is how a '
      + 'breast is placed, and the phantom sits exactly that way.',
  },
  {
    sel: '.grp:has(#mmComp)',
    title: 'Compression is not optional',
    text: 'Drive the paddle down and watch three numbers move together: thickness falls, '
      + 'force climbs, and the AGD — average glandular dose, the number mammography is '
      + 'legally reported in — falls with it. Thinner tissue means less scatter, less '
      + 'dose, less motion and less overlap. The image gets BETTER as the patient gets less '
      + 'comfortable, which is the whole conversation at the machine.',
    goal: {
      label: 'Compress to about 40 mm',
      done: () => S().mammo.comp < 0.75,
    },
  },
  {
    sel: '.grp:has(#mmTfSeg)',
    title: 'A beam ten times softer than radiography’s',
    text: 'Mammography lives at 24–34 kV, because only down there does the '
      + 'photoelectric effect still tell glandular tissue from fat. Raise the kV and watch '
      + 'that contrast collapse. The target/filter pair sets the SHAPE of the beam: '
      + 'molybdenum’s characteristic lines at 17.5 and 19.6 keV are why the anode is '
      + 'molybdenum at all, and W/Rh is the harder beam a thick or dense breast needs.',
    goal: {
      label: 'Try a different target / filter',
      arm: () => S().mammo.tf,
      done: (a) => S().mammo.tf !== a,
    },
  },
  {
    sel: '.grp:has(#mmAecSeg)',
    title: 'The AEC, and the mAs it picks',
    text: 'The chamber meters behind the receptor, under the densest part, and picks the '
      + 'mAs. Leave it on and expose: you will land near 60 mAs and about 1.7 mGy on a '
      + 'compressed scattered breast — the numbers a real screening view delivers. '
      + 'Release the paddle and the same AEC rails the generator, because 72 mm of tissue '
      + 'needs everything the tube has.',
    goal: {
      label: 'Take an exposure',
      done: () => /^Exposed/.test($('mmStatus')?.textContent || ''),
    },
  },
  {
    sel: '.grp:has(#mmPhSeg)',
    title: 'Density changes everything',
    text: 'The same seeded findings sit in a scattered breast (c, 30 % glandular) and a '
      + 'heterogeneously DENSE one (d, 50 %). Density is the single variable that moves '
      + 'technique, dose and sensitivity at once: the AEC asks for more mAs, the dose goes '
      + 'up, and the parenchyma you must see through gets louder. The QC slab is the '
      + 'accreditation phantom — fibres, speck groups and masses, hardest first.',
    goal: {
      label: 'Load the dense breast',
      done: () => S().mammo.phantom === 'breastdense',
    },
  },
  {
    sel: '.grp:has(#mmCaseSeg)',
    title: 'Read a case you have not seen',
    text: 'The findings are NOT in the phantom — each case plants its own, so A to E '
      + 'are cases nobody has shown you and some of them are NORMAL. Expose, look at the '
      + 'image in the bay’s Image view (the monitor is too small for a speck), decide '
      + 'what you see, and only then press reveal. Being willing to call a case normal is '
      + 'half the skill.',
    goal: {
      label: 'Pick a blinded case (A–E)',
      done: () => S().mammo.caseId !== 'demo',
    },
  },
  {
    sel: '.grp:has(#mmViewSeg)',
    title: 'CC, MLO, and the magnifier',
    text: 'Craniocaudal compresses top-down; the mediolateral oblique swings the gantry '
      + '40–60°, parallel to her pectoral muscle, so the muscle comes into the field — the two views that make '
      + 'a screening pair. The MAG stand raises the breast toward the tube for a '
      + '×1.8 spot view: bigger, sharper on small detail, and it pays for that '
      + 'magnification on the dose meter.',
    goal: {
      label: 'Turn the gantry to MLO',
      done: () => S().mammo.view === 'mlo',
    },
  },
  {
    sel: '.grp:has(#mmPull)',
    title: 'Position, then let the film judge you',
    text: 'A view is good by how much tissue it brought onto the receptor. Pull the breast '
      + 'off the chest wall, lift the fold, match the C-arm to her pectoral muscle on the MLO, '
      + 'keep the medial breast on the CC, roll the nipple into profile. Each film is then '
      + 'graded the PGMI way on its OWN image: the posterior nipple line measured nipple to '
      + 'muscle, the muscle reaching it, the fold open, and the CC’s PNL within 1 cm of the '
      + 'MLO’s. The yellow line on the film is the PNL it measured.',
    goal: {
      label: 'Expose an MLO and read its grade',
      done: () => !!(S().mammo.evals && S().mammo.evals.mlo),
    },
  },
  {
    sel: '#mmExposeRow',
    title: 'Expose, then read',
    text: 'One press is one exposure — there is no pedal here and no live image; '
      + 'mammography is a still, and every one of them costs the patient dose you can read '
      + 'off the panel. Send the image to the bay’s Image view to read it at full '
      + 'resolution: the detector runs 0.245 mm pixels, and a microcalcification is smaller '
      + 'than that on the monitor.',
  },
];

// ---------------------------------------------------------------- ULTRASOUND
export const US_STEPS = [
  {
    sel: '.bay',
    title: 'No tube, no pedal — a probe on the skin',
    text: 'Nothing here is ionising. A probe sends a pulse and listens for what comes back, '
      + 'and everything on the monitor is an echo: a boundary returns a fraction of the beam '
      + 'set by the IMPEDANCE MISMATCH across it, and tissue returns a haze of scatter from '
      + 'structure too fine to resolve. <b>Grab the probe in the room and slide it</b> — it '
      + 'rides the skin, wherever the patient’s skin happens to be.',
  },
  {
    sel: '.grp:has(#usPx)',
    title: 'The scan plane belongs to the probe',
    text: 'Rotate turns the plane from transverse to sagittal without moving your hand; rock '
      + 'angles the beam without moving it either — which is how you see under a rib instead '
      + 'of into it. The translucent fan drawn through the patient is the SAME sector the '
      + 'scan marches, so what hovers in the room is literally the picture on the monitor, '
      + 'stood up in space.',
    goal: {
      label: 'Turn the plane toward sagittal',
      done: () => S().us.rot >= 45,
    },
  },
  {
    sel: '.grp:has(#usFreq)',
    title: 'One number buys resolution and costs depth',
    text: 'Frequency is the trade the whole modality turns on. The pulse is about two '
      + 'wavelengths long, so raising the frequency shortens it and the speckle gets finer — '
      + 'but attenuation is dB per centimetre <i>per megahertz</i>, so the far field goes '
      + 'under the receiver’s own noise and turns to grey mush. Measured here: <b>about 20 cm of '
      + 'useful depth at 2.5 MHz against 6 cm at 12 MHz.</b> The linear probe runs high '
      + 'and shallow for exactly this reason.',
    goal: {
      label: 'Push the frequency to 8 MHz or more',
      done: () => S().us.freq >= 8,
    },
  },
  {
    sel: '.grp:has(#usDepth)',
    title: 'Depth, focus, gain — and why depth costs frame rate',
    text: 'Focus is where the beam is narrowest: put it at the level of interest and '
      + 'everything else blurs sideways. Gain brightens the whole display and adds no '
      + 'information whatsoever. Depth does something the others do not — a line cannot '
      + 'start until the last echo of the one before it is home, so the frame rate is set by '
      + 'the speed of sound: <b>50 fps at 8 cm, 20 fps at 20 cm</b>. Watch the readout as you '
      + 'drag it.',
    goal: {
      label: 'Take the depth past 18 cm and watch the fps',
      done: () => S().us.depth >= 18,
    },
  },
  {
    sel: '.grp:has(#usTgc0)',
    title: 'The knob row you can visibly get wrong',
    text: 'Six gains stacked by depth, added to the machine’s own ramp. Slide them apart and '
      + 'the image bands — <b>27.8 grey levels of it</b> — which is the classic mis-set screen, '
      + 'and the first thing anyone looks at when a trainee’s image is ugly. Press <i>centre '
      + 'the TGC</i> and the profile comes back <b>bit-identically</b>: none of this ever '
      + 'touched the echo underneath. That is what "display-side" means.',
    goal: {
      // the goal carries its own memory: it has to SEE the column mis-set before a
      // centred one counts. Watching for the "TGC centred" status instead does not work —
      // the live sweep overwrites that line with the frame rate a few milliseconds later.
      label: 'Mis-set the column, then centre it again',
      arm: () => ({ mis: false }),
      done: (a) => {
        if (S().us.tgcBands.some((b) => b !== 0)) { a.mis = true; return false; }
        return !!a.mis;
      },
    },
  },
  {
    sel: '.grp:has(#usDispSeg)',
    title: 'The patient is not a still life',
    text: 'The diaphragm, the heart and the gut all move, and all three come from this '
      + 'subject’s own segmentation rather than from an animator. The hand holds its seat and '
      + 'the anatomy moves underneath it — which is why the speckle travels with the tissue '
      + 'instead of sitting still in the screen. <b>Seat the probe on the heart</b> with the '
      + 'button, then switch to M-mode: one line against time, six seconds a screen, a '
      + 'gridline a second. Count the gridlines between beats and you have measured the rate '
      + 'off the image.',
    goal: {
      label: 'Put the probe on the heart and switch to M-mode',
      done: () => S().us.disp === 'm' && S().us.rot >= 80 && S().us.tilt >= 15,
    },
  },
  {
    sel: '.grp:has(#usHr)',
    title: 'Breath hold stops one clock and no others',
    text: 'Every rhythm keeps its own time, so holding the breath stills the diaphragm while '
      + 'the heart carries on — which is exactly why you ask for it before a cardiac window. '
      + 'At the RUQ seat, where no heart falls in the plane, breathing moves the image by '
      + '<b>61.5 grey levels</b> between frames 1.6 s apart and holding it moves the image by '
      + '<b>0.000</b>. Change the heart rate and the M-mode trace changes period with it.',
    goal: {
      label: 'Take the heart rate somewhere else',
      arm: () => S().us.hr,
      done: (a) => Math.abs(S().us.hr - a) >= 20,
    },
  },
  {
    sel: '.grp:has(#usDop)',
    title: 'Colour is one dot product',
    text: 'Doppler measures the component of flow <b>along the beam</b>, and everything a '
      + 'sonographer knows about angle follows from that: a vessel crossed at 90° shows '
      + 'nothing however fast it runs, so you rock the probe until it does. Red toward, blue '
      + 'away — and an artery and its companion vein come out opposite because they genuinely '
      + 'run opposite ways. Then drop the scale: past <b>c·PRF/4f₀</b> the estimate wraps and '
      + 'the fast middle of the vessel comes back the wrong colour. That is aliasing, and it '
      + 'is the same phase wrap as anywhere else.',
    goal: {
      label: 'Turn the colour box on',
      done: () => S().us.dop === true,
    },
  },
  {
    sel: '.grp:has(#usPrf)',
    title: 'Make it alias, then make the frame rate pay',
    text: 'Wind the scale down and watch the aliasing arrive: on the aorta seat at peak systole, '
      + 'at a Nyquist velocity of 32 cm/s none of the aorta reads wrong, at 19 cm/s <b>a third of '
      + 'it does</b> — bright red straight into bright cyan, no black between. Depth caps the scale '
      + '(PRF ≤ c/2d), so a deep vessel cannot be rescued by the knob. And look at the fps: the box '
      + 'fires eight pulses per line at the colour PRF, so a half-width box at 16 cm takes 25 fps '
      + 'down to <b>6</b>. That is why a sonographer keeps the box small.',
    goal: {
      label: 'Drop the scale to 1.5 kHz or below',
      done: () => S().us.prf <= 1500,
    },
  },
  {
    sel: '.grp:has(#usPwGate)',
    title: 'Spectral Doppler: what the gate hears',
    text: 'Press <i>seat on the aorta</i>. The gate is a depth and a length on one line, and the '
      + 'trace is every scatterer inside it: a 3 mm gate on the axis gives a thin band with a clear '
      + 'window beneath, a 20 mm gate fills the window from the slow blood at the wall. The machine '
      + 'measures a <b>shift</b>; the angle cursor is your claim about the vessel. A 5° misjudgement '
      + 'costs 6 % at 30° and <b>18 % at 60°</b> — past 60 it runs away. PSV, EDV and RI come off '
      + 'the last whole beat.',
    goal: {
      label: 'Switch the display to PW Doppler',
      done: () => S().us.disp === 'pw',
    },
  },
  {
    sel: '#usScanRow',
    title: 'Freeze, and read',
    text: 'Freeze holds the last frame so you can study it — there is no dose clock here and '
      + 'nothing to spend, which is the one genuine luxury of this modality. Send the image to '
      + 'the bay’s Image view to read it at full size. What you are reading is interference: '
      + 'the speckle is not noise on top of the anatomy, it IS the anatomy, and telling '
      + 'texture from artefact is the whole skill.',
  },
];

// ---------------------------------------------------------------- DENSITOMETRY
export const DXA_STEPS = [
  {
    sel: '.bay',                     // (the intro over it is lit as a modal while it is open)
    title: 'Three ways in',
    text: 'A densitometry session starts with a PATIENT, not a scan: <b>Generate a patient</b> runs '
      + 'the exam — the intake interview, the decision whether and what to scan today, then '
      + 'positioning and the scans themselves. <b>Precision assessment</b> is the exercise ISCD '
      + 'asks of every technologist. <b>Free scanning</b> leaves you alone with the machine. Take '
      + 'free scanning first: the next steps are the physics, and the exam comes at the end.',
    before: async () => { if (!$('dxModal')?.classList.contains('show')) window.__dxaExam?.().act('intro'); },
    goal: {
      label: 'Choose Free scanning',
      done: () => !$('dxModal')?.classList.contains('show') && !window.__dxaExam?.().X,
    },
  },
  {
    sel: '.bay',
    title: 'Two energies, and why one will not do',
    text: 'A single projection gives one equation and two unknowns: how much bone mineral is '
      + 'in the ray, and how much soft tissue lies over it. A thin bone under a lot of fat '
      + 'reads exactly like a dense bone under none, and no amount of care with one exposure '
      + 'separates them. Measure at TWO energies and the photoelectric effect does the '
      + 'separating: bone’s attenuation falls away far faster with energy than soft '
      + 'tissue’s, so the two equations are independent and the 2×2 solves.',
  },
  {
    sel: '.grp:has(#dxRegionSeg)',
    title: 'The arm sweeps a window',
    text: 'A densitometer scans a REGION, not a patient: the AP lumbar field over L1–L4, '
      + 'the proximal femur, or the forearm. Pick the region and the arm parks at its landmark; '
      + 'watch the image build line by line — that slow raster is what the exam actually looks like.',
    goal: {
      label: 'Run a scan',
      done: () => !!(window.__dxa && window.__dxa().scan && window.__dxa().scan.rois),
    },
  },
  {
    sel: '.grp:has(#dxPad)',
    title: 'Drive the arm to the mark',
    text: 'The scan window is built around the LASER, not around the anatomy, so a scan can be '
      + 'mispositioned exactly as a real one can. The cross marks the INFERIOR edge of the '
      + 'sweep at both sites, because both scans run up the patient: the lumbar from the level of '
      + 'the ASIS up to T11, the femur from two inches below the greater trochanter. Up and down '
      + 'drive the arm along the couch; left and right slide only the laser. The note under '
      + 'the pad says whether you are on the mark — drive off it and scan, and the wrong bones '
      + 'land in the window.',
  },
  {
    sel: '#dxTable',
    title: 'BMC, area, and the ratio between them',
    text: 'BMC is the mineral inside the box, in grams. AREA is the box’s projected area. '
      + 'BMD is one divided by the other — and because it is a RATIO, a bigger box does '
      + 'not mean a bigger number. Widen an ROI past the vertebral body and you pull in soft '
      + 'tissue: measured here, that drops L1–L4 by <b>11.5 %</b>, which is wider than the '
      + 'gap between normal and osteopenia in many patients. ROI placement is a skill.',
  },
  {
    sel: '.grp:has(#dxAge)',
    title: 'T against a young adult, Z against your peers',
    text: 'The T-score compares this patient with a young adult of the same sex; the Z-score '
      + 'compares them with someone their own age. Slide the age and watch: <b>T does not '
      + 'move at all</b>, because there is no age in it — while Z climbs steadily, because '
      + 'the same bones look better and better against older peers. That is why an '
      + '80-year-old can be osteoporotic by T and unremarkable by Z, and why a low Z is the '
      + 'one that says something else is going on.',
    goal: {
      label: 'Move the age and watch T stay put',
      arm: () => S().dxa.age,
      done: (a) => Math.abs(S().dxa.age - a) >= 15,
    },
  },
  {
    sel: '.grp:has(#dxLoss)',
    title: 'Thin the skeleton',
    text: 'This scales the mineral itself, so the attenuation and the truth move together '
      + '— scaling only the picture would be a lie the report could not catch. Drop it '
      + 'and rescan: the same L1–L4 walks from <b>T +1.6 normal</b>, through <b>−1.7 '
      + 'osteopenia</b> at 30 % loss, to <b>−2.8 osteoporosis</b> at 40 %. Thirty per cent '
      + 'of your mineral is one diagnosis; forty is another.',
    goal: {
      label: 'Take the loss past 25 % and rescan',
      done: () => S().dxa.loss >= 0.25
        && !!(window.__dxa && window.__dxa().scan && window.__dxa().scan.loss >= 0.25),
    },
  },
  {
    sel: '.grp:has(#dxLeg)',
    title: 'The foot brace',
    text: 'A femur is scanned with the leg turned IN 15–25°, which lays the femoral neck flat '
      + 'under the arm. Scan the left hip with the leg neutral and again with it in the brace: '
      + 'the neck BMD reads about <b>3 % higher</b> neutral (0.766 against 0.743 g/cm²), and '
      + 'turned out 20° the trochanter overlaps the neck and it reads a quarter higher. A '
      + 'positioning change between visits can look exactly like a change in the bone.',
    goal: {
      label: 'Scan a hip with the leg out of the brace',
      done: () => S().dxa.legRot < 10 && !!(window.__dxa && window.__dxa().scan
        && /hip/.test(window.__dxa().scan.region || '')),
    },
  },
  {
    sel: '.grp:has(#dxRegionSeg)',
    title: 'The forearm: a third of the way up the radius',
    text: 'When the hip and spine cannot be used — both hips replaced, a fused spine — or the '
      + 'question is the cortex (hyperparathyroidism), or the patient is over the table&rsquo;s '
      + 'weight limit, the site is the <b>33 % radius</b> of the NON-dominant forearm: a band of '
      + 'the radius a third of the forearm&rsquo;s length above the ulnar styloid. The length is '
      + 'measured, olecranon to styloid, and keyed in; the laser goes an inch distal of the '
      + 'styloid. Key in the wrong length and the band lands on the wrong bone.',
    goal: {
      label: 'Scan a forearm',
      done: () => !!(window.__dxa && window.__dxa().scan && /forearm/i.test(window.__dxa().scan.region || '')),
    },
  },
  {
    sel: '#dxExam',
    title: 'The exam: the interview decides the scan',
    text: 'Start a patient and the intake form comes up, each answer hidden until you ask for it. '
      + 'Some answers mean the scan must wait — possible pregnancy, barium in the last fortnight, '
      + 'iodinated contrast, a recent nuclear medicine study — and some change which sites are '
      + 'scanned, the forearm among them. Accept or delay, choose the sites, and the checklist here '
      + 'walks the positioning: centred on the pad, the knee block under the spine, the foot holder '
      + 'for the hip, the laser on its landmark. Each study is reported against what the form said.',
    goal: {
      label: 'Start a patient and work the intake form',
      done: () => window.__dxaExam?.().X?.kind === 'exam',
    },
  },
  {
    sel: '#dxSerial',
    title: 'Has it actually changed?',
    text: 'The follow-up question is never what the density is, but whether it has moved more '
      + 'than the measurement&rsquo;s own scatter. That scatter is YOURS: the <b>precision '
      + 'assessment</b> (from Start a patient) scans the same patients again and again with '
      + 'repositioning, pools the spread as an RMS standard deviation, and gives the <b>least '
      + 'significant change</b>, 2.77 × precision. Save it and this table judges every follow-up '
      + 'against it, in g/cm²; until then it falls back on a 1.5 % placeholder and says so. '
      + 'This simulator has no photon noise, so its precision is the positioning share alone — '
      + 'which is the share the technologist owns.',
  },
];

// ---------------------------------------------------------------- MRI
// The exam is a chain, so each step first has it brought to its own part (src/mriPractice.js): what
// the learner did is kept, what they skipped is done for them. The patient is always the same one.
const MR = () => window.radsimMR, MX = () => MR().state();
const mrDo = (part) => () => MR().bring(part);
const MR_STAGES = ['request', 'screen', 'prep', 'position', 'landmark', 'console'];
const mrPast = (stage) => MR_STAGES.indexOf(MX().stage) > MR_STAGES.indexOf(stage);
const mrStep = (id) => MX().steps.find((s) => s.def.id === id);
const mrDone = (id) => mrStep(id)?.status === 'done';
const mrOpen = (part, id, view = 'console', clean = false) => async () => {
  await MR().bring(part);
  const X = MX(), s = mrStep(id); if (!s) return;
  if (!X.run) { MR().DO.pick(X.steps.indexOf(s)); if (clean) MR().tidy(s); }
  MR().setView(view); MR().column(); MR().desk().refresh();
};
// the pictures of one step; `like`: at the slice the learner left that other step on
const mrShow = (part, id, like) => async () => {
  await MR().bring(part);
  const s = mrStep(id)?.series[0], o = like && mrStep(like)?.series[0];
  if (s) { if (o && o.count === s.count) s.at = o.at; MR().viewer().show(s, 0); }
  MR().setView('images');
};
// how far a step's slices are turned from where the anatomy wants them, degrees
const mrOff = (s) => { const w = MR().wanted(s), n = s.st.n; return Math.acos(Math.min(1, Math.abs(w.n[0] * n[0] + w.n[1] * n[1] + w.n[2] * n[2]))) * 180 / Math.PI; };

export const MRI_STEPS = [
  {
    sel: '.bay',
    title: 'The magnet is always on',
    text: 'The white ring is a coil of superconducting wire in liquid helium. The current in it never '
      + 'stops, so the field is there day and night, scan or no scan: 3 tesla is about 60,000 times the '
      + 'Earth&rsquo;s. Anything steel that comes near is pulled in, hard. Most of the work before an MR '
      + 'scan is about that. The chirp you can hear is the pump that keeps the helium cold. Drag to look '
      + 'round the room, scroll to zoom.',
    before: () => { MR().practice(); return MR().bring('ids'); },
  },
  {
    sel: ['#mrSteps', '#mrZone'],
    title: 'Six steps, four zones',
    text: 'The track shows where you are in the exam. A step opens when the one before it is finished, '
      + 'and the button at the foot of the column names whatever is missing. The tag at the top is the '
      + 'safety zone. <b>Zone I</b> is open to anyone. In <b>zone II</b> patients are met and '
      + 'questioned. <b>Zone III</b> is behind a locked door, for people who have been screened. '
      + '<b>Zone IV</b> is the magnet room itself. <b>Skip to scanning</b>, at the foot of every step, '
      + 'has the preparation done for you and goes straight to the console.',
  },
  {
    sel: '#mrBody .grp:has([data-act=exam])',
    title: 'The examination',
    text: 'The part being examined decides the coil, which way round the patient lies, the landmark and '
      + 'the list of measurements. On the brain, <b>Angiogram</b> adds a scan that makes flowing blood '
      + 'bright without contrast, and <b>Gadolinium</b> adds a cannula and a T1 scan after the '
      + 'injection. The liver is scanned in breath-holds, with three timed phases after one injection. '
      + 'This walkthrough uses the plain brain.',
  },
  {
    sel: '#mrBody .grp:has([data-act=b0])',
    title: 'Field strength',
    text: 'Twice the field gives about twice the signal, which can be spent on thinner slices or a '
      + 'shorter scan. It has costs. The radio pulses heat the patient <b>four times</b> as much, '
      + 'metal spoils more of the image, and some implants are cleared for 1.5 T and not for 3 T. '
      + 'Every protocol here has its own version for each field.',
    goal: {
      label: 'Switch to the other field strength',
      arm: () => MX().b0,
      done: (a) => MX().b0 !== a,
    },
  },
  {
    sel: ['#mrBody .grp:has([data-act=ids])', '#mrBody .mrnext[data-at=request]'],
    title: 'The right patient',
    leaves: true,
    text: 'Read the request, then check the name and the number against the wristband. Two '
      + 'identifiers, every time. Call the patient in when they match.',
    before: () => { MR().practice(); return MR().bring('ids'); },
    goal: {
      label: 'Tick the check and call the patient in',
      done: () => mrPast('request'),
    },
  },
  {
    sel: '#mrBody .grp:has(.mrq)',
    title: 'The safety form',
    text: 'Every <b>yes</b> has to be settled before the door opens. This patient has two. A splinter '
      + 'of steel left in an eye can move in the field and blind it, so a history of welding means x-ray '
      + 'films of the orbits first. A foil-backed medicine patch can burn the skin, so it comes off. '
      + 'Press a yes to see the choices. A wrong one says why, and is noted in the review at the end. '
      + 'Other patients bring pacemakers, clips and stents, and some of them must not be scanned.',
    before: () => { MR().practice(); return MR().bring('form'); },
    goal: {
      label: 'Settle both yeses',
      done: () => MX().pt.form.every((f) => !f.yes || MX().res[f.id]?.ok),
    },
  },
  {
    sel: ['#mrBody .grp:has([data-act=sign])', '#mrBody .mrnext[data-at=screen]'],
    title: 'Weight, and both signatures',
    leaves: true,
    text: 'The weight is measured, not guessed: the scanner works out from it how much radio power each '
      + 'kilogram takes. Then the patient and the technologist both sign, and the patient goes to change.',
    before: mrDo('sign'),
    goal: {
      label: 'Sign, and go to the changing room',
      done: () => mrPast('screen'),
    },
  },
  {
    sel: '#mrBody .grp:has([data-act=gown])',
    title: 'Nothing metal comes along',
    text: 'A gown, because some sports clothing has metal thread that heats up. Phones, keys and shoes '
      + 'go in the locker: they can fly, or be ruined. Bank cards are wiped by the field.',
    before: mrDo('dress'),
    goal: {
      label: 'Put the patient in a gown and empty all four pockets',
      done: () => mrPast('prep') || (MX().prep.gown && document.querySelectorAll('#mrBody [data-act=pocket].done').length === 4),
    },
  },
  {
    sel: '#mrBody .grp:has([data-act=told])',
    title: 'Tell them what is coming',
    text: 'A scan is loud, narrow and long, and it only works if the patient keeps still. Someone who '
      + 'knows that the knocking is normal, how long each part takes and that help is one squeeze away '
      + 'is far more likely to finish. For the liver, the breath-hold is practised here too.',
    before: mrDo('told'),
    goal: { label: 'Explain the scan', done: () => MX().prep.told },
  },
  {
    sel: '#mrBody .grp:has(.mrgate)',
    title: 'The metal detector',
    text: 'The two posts by the door sense <b>ferromagnetic</b> metal, the kind a magnet pulls. '
      + 'Aluminium and titanium pass. It is the last check and does not replace the form. People '
      + 'forget things: if it sounds, find out what it is, take it off and walk through again.',
    before: mrDo('gate'),
    goal: { label: 'Get the patient through on CLEAR', done: () => MX().prep.gate === 'ok' },
  },
  {
    sel: ['#mrBody .grp:has([data-act=chair])', '#mrBody .mrnext[data-at=prep]'],
    title: 'What may cross the door',
    leaves: true,
    text: 'Equipment is labelled. <b>MR Safe</b> has no metal at all. <b>MR Conditional</b> is safe under '
      + 'the conditions on its label. <b>MR Unsafe</b> never goes in: an ordinary steel wheelchair would '
      + 'be off the floor before it reached the table. The same goes for oxygen cylinders, drip stands '
      + 'and floor polishers.',
    before: mrDo('way'),
    goal: { label: 'Choose a way in, and take the patient into the magnet room', done: () => mrPast('prep') },
  },
  {
    sel: ['#mrBody .grp:has([data-act=dir])', '#mrBody .grp:has([data-act=coil])', '.bay'],
    title: 'Direction and coil',
    text: 'The body answers the radio pulses with a very faint signal. The <b>coil</b> is the aerial that '
      + 'picks it up, and it has to be close: the head coil closes over the face, the knee coil round '
      + 'the knee. The brain goes in head first. Plug the coil in with the cable straight, because a '
      + 'loop of cable can heat up and burn.',
    before: mrDo('coil'),
    goal: {
      label: 'Head first, the head coil on, and its plug in',
      done: () => mrPast('position') || (MX().pos.dir === 'HFS' && MX().pos.coil === 'head' && MX().pos.plug),
    },
  },
  {
    sel: ['#mrBody .grp:has([data-act=ear])', '#mrBody .grp:has([data-act=arms])', '#mrBody .mrnext[data-at=position]', '.bay'],
    title: 'Ears, the ball, and burns',
    leaves: true,
    text: 'The scanner can pass 100 dB(A), so ear plugs <b>and</b> headphones. The <b>alarm ball</b> '
      + 'goes in the hand: a squeeze stops the scan. Arms lie at the sides. Clasped hands, or bare '
      + 'thighs touching, close a loop that the radio pulses can drive a current round, and the skin '
      + 'burns where it touches. Pads keep skin off skin and off the bore. A wedge under the knees and '
      + 'a blanket help the patient lie still.',
    before: mrDo('comfort'),
    goal: { label: 'Make the patient ready, and go on to the landmark', done: () => mrPast('position') },
  },
  {
    sel: ['#mrBody .grp:has(.mrmark)', '#mrBody .grp:has(.mrtable)', '.bay'],
    title: 'Table up, laser on',
    text: 'The part has to end up at the exact centre of the magnet, the <b>isocentre</b>, where the '
      + 'field is most even. A laser at the mouth of the bore marks the place. The patient closes their '
      + 'eyes first. For the head the landmark is the <b>glabella</b>, the bone between the eyebrows.',
    before: mrDo('laser'),
    goal: {
      label: 'Hold Up until the table stops, then switch the laser on',
      done: () => mrPast('landmark') || (MX().tab.y > -17.6 && (MX().laser || MX().lm.set)),
    },
  },
  {
    sel: ['#mrBody .grp:has(.mrtable)', '#mrBody .grp:has([data-act=set])', '.bay'],
    title: 'The laser on the mark',
    text: 'Hold <b>In</b> and watch the red line come down over the head. The table speeds up the longer you hold. '
      + 'The readout says how far it is from the mark and which way, and the 1 mm keys finish the job. '
      + '<b>Set</b> tells the scanner that this is the place. If you set it too soon, Clear and go again.',
    before: mrDo('set'),
    goal: {
      label: 'Set the landmark within 5 mm',
      done: () => MX().lm.set && Math.abs(MX().lm.err) <= 5,
    },
  },
  {
    sel: ['#mrBody .grp:has([data-act=set])', '#mrBody .grp:has([data-act=door])', '#mrBody .mrnext[data-at=landmark]', '.bay'],
    title: 'To the centre, and shut the door',
    leaves: true,
    text: '<b>ISO</b> drives the landmark from the laser to the isocentre. Then leave the room and close '
      + 'the door. The walls, the window and the door are a copper shield: with the door open, radio '
      + 'noise from outside gets in and draws bright lines across the images.',
    before: mrDo('iso'),
    goal: { label: 'Move to the isocentre, close the door, go to the console', done: () => mrPast('landmark') },
  },
  {
    sel: '#mrBody .grp:has(.mrprog)',
    title: 'The program',
    text: 'An MR exam is a list of separate measurements, each with its own contrast and its own time. '
      + 'The number on the right is how long it takes. The first is always the <b>localizer</b>, a few '
      + 'quick slices to plan the others on. <b>Repeat</b> adds a measurement again, for when the '
      + 'patient moved. <b>Remove</b> takes out one that is not needed.',
    before: mrOpen('loc', 'loc'),
  },
  {
    sel: ['#mrCon .grp:has(#mrName)', '#mrStart'],
    title: 'Run the localizer',
    text: 'The scanner first <b>adjusts</b> to this patient: the exact frequency, the pulse strength, the '
      + 'evenness of the field. Then it measures. The left square is <b>k-space</b>, the raw data coming '
      + 'in line by line. The right one is the picture worked out from it. The time shown is the real '
      + 'time. <b>Speed</b> runs it faster, and <b>Skip to the images</b> jumps to the end.',
    before: mrOpen('loc', 'loc'),
    goal: { label: 'Press Start and let the localizer finish, or skip it', done: () => mrDone('loc') },
  },
  {
    sel: '#mrDesk .mrd-views',
    title: 'Plan the slices',
    text: 'The T2 is open, and its slices are drawn in yellow on the three localizer pictures. This head '
      + 'lies a little crooked, as heads do, so the slices do not match it yet. Drag inside the stack to '
      + 'move it, drag a round handle to turn it, and use the wheel or the small arrows to go through '
      + 'the localizer. A brain needs cover from the top of the skull to the foramen magnum, square to '
      + 'the midline.',
    before: mrOpen('t2', 't2'),
    goal: {
      label: 'Move or turn the stack',
      arm: () => JSON.stringify(mrStep('t2').st),
      done: (a) => mrDone('t2') || JSON.stringify(mrStep('t2').st) !== a,
    },
  },
  {
    sel: '#mrDesk .mrd-tools',
    title: 'Let the scanner line it up',
    text: '<b>Auto align</b> finds the anatomy on the localizer and turns the stack to suit it. Look at '
      + 'it afterwards all the same. <b>Tra, Sag, Cor</b> set the plane, <b>Centre</b> puts the stack at '
      + 'the isocentre and <b>Reset</b> goes back to the protocol. <b>Copy slices from</b> gives this '
      + 'measurement the slices of another, so that two contrasts can be compared slice for slice.',
    before: mrOpen('t2', 't2'),
    goal: { label: 'Press Auto align', done: () => mrDone('t2') || mrOff(mrStep('t2')) < 0.5 },
  },
  {
    sel: ['#mrDesk .mrd-cards', '#mrDesk .mrd-line'],
    title: 'Signal, detail and time',
    text: 'The line at the top is what an operator reads before pressing start: the scan time '
      + '(<b>TA</b>), the voxel size and the signal against the protocol as it came (<b>Rel. SNR</b>). '
      + 'The three pull against each other. A voxel half as thick has half the signal, and averaging '
      + 'twice to win it back doubles the time but gives only 1.4 times the signal. Values you change '
      + 'turn amber.',
    before: mrOpen('t2', 't2'),
    goal: {
      label: 'Change the slice thickness and watch Rel. SNR',
      arm: () => mrStep('t2').p.thk,
      done: (a) => mrDone('t2') || mrStep('t2').p.thk !== a,
    },
  },
  {
    sel: ['#mrDesk .mrd-cards', '#mrDesk .mrd-line'],
    title: 'TR and TE make the contrast',
    text: '<b>TR</b> is the time between pulses, <b>TE</b> the wait before listening. Both short gives '
      + '<b>T1</b> weighting: fat and white matter bright, fluid dark. Both long gives <b>T2</b>: fluid '
      + 'bright. A long TR with a short TE shows <b>proton density</b>. Some values cannot be done. Type '
      + '<b>5</b> for TE: the first echo is not back that soon, so the scanner refuses and offers the '
      + 'changes that would work. The next step puts the protocol back as it was.',
    before: mrOpen('t2', 't2'),
    goal: {
      label: 'Set TE to 5, then take one of the offered changes',
      arm: () => ({ seen: false }),
      done: (a) => {
        const now = !!document.querySelector('#mrDesk .mrd-warn .blk');
        a.seen = a.seen || now; return mrDone('t2') || (a.seen && !now);
      },
    },
  },
  {
    sel: '#mrCon .grp:has(#mrSarV)',
    title: 'What limits a scan',
    text: 'Heat, nerves and noise. <b>SAR</b> is the radio power each kilogram absorbs, which warms the '
      + 'patient. It rises with the square of the field and of the flip angle. <b>Stimulation</b> is how '
      + 'close the switching gradients come to making nerves twitch. A protocol over either limit will '
      + 'not start. <b>Sound</b> is the level inside the bore, shown once the scan is running. '
      + '<b>Energy</b> adds up what the whole exam has put into the patient.',
    before: mrOpen('t2', 't2', 'console', true),
  },
  {
    sel: '#mrCon .grp:has(#mrListen)',
    title: 'What the patient hears',
    text: 'The noise is the gradient coils being pushed about in the field each time their current '
      + 'changes, so every sequence has its own rhythm. Here it is worked out from the protocol you are '
      + 'about to run. Listen from the control room, from beside the magnet, or from inside the bore '
      + 'through ear plugs and headphones.',
    before: mrOpen('t2', 't2', 'console', true),
    goal: {
      label: 'Choose another place to listen from',
      arm: () => MX().listen || 'control',
      done: (a) => (MX().listen || 'control') !== a,
    },
  },
  {
    sel: ['#mrCon .grp:has(#mrName)', '#mrStart'],
    title: 'Measure the T2',
    text: 'Start it and give it a few seconds at normal speed. This sequence reads many lines of k-space '
      + 'after each pulse, which is why it knocks so fast. The <b>middle</b> of k-space carries the '
      + 'contrast and the <b>edges</b> carry the fine detail. All the slices are measured together, a '
      + 'few lines at a time, so if the patient moves, every slice is spoiled.',
    before: mrOpen('t2', 't2', 'console', true),
    goal: { label: 'Run the T2, or skip to its images', done: () => mrDone('t2') },
  },
  {
    sel: '#mrView',
    title: 'Read the T2',
    text: 'Fluid is white: the ventricles, the folds, the eyes. White matter is <b>darker</b> than grey. '
      + 'Bone is black because it gives almost no signal. Swelling and most disease hold extra water, '
      + 'so they are bright here too. The wheel goes through the slices and dragging changes the '
      + 'window. The numbers have no fixed scale: a grey only means brighter or darker than its '
      + 'neighbours.',
    before: mrShow('flair', 't2'),
    goal: {
      label: 'Go to another slice',
      arm: () => MR().viewer().V.panes[0].i,
      done: (a) => MR().viewer().V.panes[0].i !== a,
    },
  },
  {
    sel: '#mrDesk .mrd-tools',
    title: 'The same slices again',
    text: 'Next is the <b>FLAIR</b>, a T2 with the fluid turned black. It will be read beside the T2, '
      + 'so both need exactly the same slices. Copy them, and the angle and position come along.',
    before: mrOpen('flair', 'flair'),
    goal: {
      label: 'Copy the slices from t2_tse_tra',
      done: () => mrDone('flair') || JSON.stringify(mrStep('flair').st.c) === JSON.stringify(mrStep('t2').st.c),
    },
  },
  {
    sel: ['#mrCon .grp:has(#mrName)', '#mrStart'],
    title: 'Measure the FLAIR',
    text: 'An extra pulse first turns all the signal upside down. As it recovers, each tissue passes '
      + 'through zero at its own time. Fluid does so after about two and a half seconds, the '
      + '<b>TI</b>, and a picture started at that moment has no fluid in it. The wait is why FLAIR '
      + 'takes longer than the T2. <b>STIR</b>, on the spine, does the same to fat with a much shorter TI.',
    before: mrOpen('flair', 'flair'),
    goal: { label: 'Run the FLAIR, or skip to its images', done: () => mrDone('flair') },
  },
  {
    sel: '#mrView',
    title: 'Side by side',
    text: 'Same patient, same slice, two contrasts. The fluid is white on one and black on the other, '
      + 'while the brain looks much alike. A lesion against a ventricle is hard to see beside white '
      + 'fluid and plain beside black. With a sagittal in one half, <b>Reference lines</b> show where '
      + 'the other slice cuts it.',
    before: mrShow('end', 'flair', 't2'),
    goal: { label: 'Press 2 to show both', done: () => MR().viewer().V.n >= 2 },
  },
  {
    sel: '#mrBody .grp:has(.mrprog)',
    title: 'The rest of the program',
    text: '<b>T1 MPRAGE</b> is the whole brain in 1 mm cubes, so it can be cut in any plane afterwards. '
      + '<b>Diffusion</b> shows where water cannot move freely, and an acute stroke lights up on it '
      + 'within minutes. <b>T2*</b> turns old blood, iron and calcium black. Run any of them now if you '
      + 'like, or go on.',
    before: async () => { await MR().bring('end'); MR().setView('console'); },
  },
  {
    sel: '#mrCon .mremer',
    title: 'When something goes wrong',
    text: '<b>Table out</b> stops the scan and brings the patient to you. Do that first for anyone who is '
      + 'unwell, and treat them <b>outside</b> the magnet room, because the rescue team&rsquo;s equipment '
      + 'is steel. <b>Quench</b> boils off the helium and takes the field down in about half a minute. '
      + 'It is for someone pinned against the magnet, or a fire in the room, and the scanner is out of use '
      + 'for days.',
    before: mrDo('end'),
  },
  {
    sel: '#mrEnd',
    title: 'End the exam',
    text: 'The table comes out, the coil comes off, a fresh patch goes on and the locker is emptied. '
      + 'The review lists each measurement, how far its slices were off the right plane, how much '
      + 'of the brain they covered, and anything to note from screening and set-up.',
    before: mrDo('end'),
    goal: { label: 'End the exam and read the review', done: () => MX().over },
  },
];
export const MRI_END = {
  title: 'That is a whole MR exam',
  text: 'The spine, the knee and the liver go the same way, each with its own coil, landmark and list '
    + 'of measurements. Open the mode and take one through on your own. The next patient&rsquo;s form '
    + 'will be a different one.',
};
