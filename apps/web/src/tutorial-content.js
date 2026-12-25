// ============================================================================
//  Tutorial content — what each control is, and what to try with it.
//
//  Written for someone learning radiography, not someone learning this program:
//  the blurbs say what the control does to the beam, the detector or the image,
//  and the goals ask for the change that makes the effect visible. Steps run in
//  the order the work is actually done — set up, technique, expose, read.
//
//  Plain words, short sentences, one idea in each: 55 words at most to a step
//  (test/tutorials.test.js). More than that is two steps, or a list of choices.
//  Every control a step asks for is in its `sel`: the rest of the page is shut.
//
//  Step shape:
//    sel    CSS selector of the control to isolate
//    also   lit too, but not ringed: what the control is used on. The card may lie over its edge
//    title  short heading
//    text   the explanation (HTML allowed)
//    goal   { label, done(arm), arm? }  — omit for explanation-only steps
//    before optional async setup (open a drawer, switch a view)
//    block  false to leave the whole page clickable for this step
//    view   '3d' | 'image' | 'slices': what the room's pane shows while the step is open
//    phone  '3d': on a phone, a live mode's step shows the room and not the monitor
//    then   the same, once the goal is met: an exposure ends with its image in front of the learner
//    see    what the goal changed, when a phone has it on another page: that page is shown once the goal is met
//    leaves true when meeting the goal moves on and takes the step's own controls away (MRI)
// ============================================================================

const S = () => window.__radsimState;
// (scoutsReady comes on as the first scout starts to draw; the plan opens after the last one)
const scoutsDone = () => S().ct.scoutsReady === true && !['idle', 'scout'].includes(S().ct.phase);
const $ = (id) => document.getElementById(id);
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
const injectorOpen = drawer('ctrstPanel', 'ctrstTab', 'chestabdopelvis');
// the injector's own screen, on the page a step is about
const pumpOn = (page) => async () => { await injectorOpen(true)(); if ($('pumpAsk')?.getAttribute('aria-pressed') === 'true') $('pumpAsk').click(); $(page)?.click(); };
const bariumOpen = drawer('giPanel', 'giTab', 'chestabdopelvis');
const customCount = () => [...($('subjectSel')?.options || [])]
  .filter((o) => /^Custom:/.test(o.textContent)).length;

// ---------------------------------------------------------------- X-RAY
// The trunk on the table (chest / abdo / pelvis: a heart, vessels, breathing, a gut), for a room whose
// last patient was another one. A model in `keep` is left where it is.
async function trunk(mode, keep = ['chestabdopelvis']) {
  const sel = $('subjectSel'); if (!sel || S().mode !== mode || keep.includes(S().subject)) return;
  sel.value = keep[0]; sel.dispatchEvent(new Event('change', { bubbles: true }));
  for (let i = 0; i < 200 && S().subject !== keep[0]; i++) await new Promise((r) => setTimeout(r, 100));
}
export const XRAY_STEPS = [
  {
    sel: '.bay',
    title: 'The positioning bay',
    view: '3d',
    text: 'This is the x-ray room. The tube is above. The receptor is under or behind the patient. Drag to '
      + 'look around, and scroll to zoom.',
  },
  {
    sel: '#roomSel',
    title: 'The room set-up',
    view: '3d',
    text: 'Choose where the patient is imaged.<ul><li><b>Wall stand</b>: standing up.</li><li><b>Table</b>: '
      + 'lying down, with the receptor under the tabletop.</li><li><b>Seated</b>: on a stool, with the arm '
      + 'on the receptor.</li><li><b>Free detector</b>: right on the plate, at the foot of the '
      + 'table.</li></ul>At the wall stand and the table, the receptor follows the tube.',
    goal: {
      label: 'Click another set-up',
      arm: () => S().room,
      done: (a) => S().room !== a,
    },
  },
  {
    sel: '#subjectGrp',
    title: 'Subject',
    view: '3d',
    text: 'Pick the body part here. A chest and a hand absorb very different amounts of x-ray, so this choice '
      + 'changes the settings you need.',
    goal: {
      label: 'Load another subject, such as the chest',
      arm: () => S().subject,
      done: (a) => S().subject !== a,
    },
  },
  {
    sel: '.grp:has(#objRotY)',
    title: 'Positioning the part',
    view: '3d',
    text: 'These sliders move the patient, not the tube. Rotate, tilt or roll the part, and watch it move in '
      + 'the room. Position the part first. Angle the tube only if the view needs it.',
    goal: {
      label: 'Move the Rotate slider',
      arm: () => JSON.stringify(S().objRot),
      done: (a) => JSON.stringify(S().objRot) !== a,
    },
  },
  {
    sel: '#jointRows',
    title: 'Bend the joints',
    view: '3d',
    needs: 'Load a hand, an arm, a leg or the Foot first.',
    text: 'Each slider bends one joint. Everything past the joint moves with it, in the room and in the '
      + 'image. Use this for views such as a lateral elbow, which is bent to 90°.',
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
    sel: ['.row:has(#objOffYv)', '#objOffY', '.row:has(#oidV)'],
    title: 'Height and OID',
    view: '3d',
    text: 'Raise the part and you open a gap under it. That gap is the <b>OID</b>. A bigger gap makes the '
      + 'image larger and less sharp. Keep the part flat on the receptor when you can.',
    goal: {
      label: 'Raise the part and watch the OID change',
      arm: () => S().objOff.y,
      done: (a) => S().objOff.y !== a,
    },
  },
  {
    sel: ['#protocolBtn', '.protocur:has(#protocolV)'],
    title: 'Protocol (APR)',
    view: '3d',
    text: 'A protocol sets up the whole view for you: the kV, the mAs, the grid and the patient\'s position. '
      + 'It is a starting point. Adjust it to suit your patient.',
    goal: {
      label: 'Open the list and choose a protocol',
      done: () => !!S().protocol,
    },
  },
  {
    sel: ['#kv', '.row:has(#kvSv)'],
    title: 'kV: how well the beam gets through',
    view: '3d',
    text: '<ul><li><b>Higher kV</b>: more of the beam gets through. The image is greyer.</li><li><b>Lower '
      + 'kV</b>: more contrast, but more dose to the patient.</li></ul>You will see the change in your next '
      + 'exposure.',
    goal: {
      label: 'Change the kV',
      arm: () => S().kv,
      done: (a) => S().kv !== a,
    },
  },
  {
    sel: ['#mas', '.row:has(#masSv)'],
    title: 'mAs: how many x-rays',
    view: '3d',
    text: 'Too little mAs makes a grainy image. Double the mAs and you double the dose. More mAs cannot fix a '
      + 'kV that is too low to get through the part.',
    goal: {
      label: 'Change the mAs',
      arm: () => S().mas,
      done: (a) => S().mas !== a,
    },
  },
  {
    sel: ['#aecBtn', '.row:has(#aecBtn)'],
    title: 'AEC: automatic exposure control',
    view: '3d',
    text: 'AEC ends the exposure for you when enough x-rays have reached the receptor. It only works if the '
      + 'part covers the chamber. If not, the exposure stops at the wrong time.',
    goal: {
      label: 'Switch AEC on',
      done: () => S().aecOn === true,
    },
  },
  {
    sel: '#aecCellsBox',
    title: 'AEC chambers',
    view: '3d',
    text: 'There are three chambers: left, centre and right. The ones you select are outlined in the room. '
      + 'Pick the ones under what you want to see: both lungs for a PA chest, the centre for a spine. A '
      + 'chamber with nothing over it stops the exposure too early.',
    before: async () => { if (!S().aecOn) $('aecBtn').click(); },
    goal: {
      label: 'Select different chambers',
      arm: () => JSON.stringify(S().aecCells),
      done: (a) => JSON.stringify(S().aecCells) !== a,
    },
  },
  {
    sel: '.grp:has(#sidV)',
    title: 'SID and tube angle',
    view: '3d',
    text: '<b>SID</b> is the distance from the tube to the receptor. A longer SID gives a sharper image, but '
      + 'less of the beam arrives. At double the distance you get a quarter of it. The other sliders move '
      + 'and angle the tube.',
    goal: {
      label: 'Change the SID',
      arm: () => S().sid,
      done: (a) => S().sid !== a,
    },
  },
  {
    sel: '.grp:has(#collX)',
    title: 'Collimation',
    view: '3d',
    text: 'Close the light field in to the part you need. A smaller field means less scatter, more contrast '
      + 'and less dose. You can also turn the field to fit a part that lies at an angle.',
    goal: {
      label: 'Make the field smaller',
      arm: () => S().collX + S().collZ,
      done: (a) => S().collX + S().collZ < a,
    },
  },
  {
    sel: '.grp:has(#mkSeg)',
    title: 'Side marker',
    view: '3d',
    text: 'Every radiograph needs an R or an L. Put it inside the light field, beside the part and not over '
      + 'it. You can drag the yellow tile in the room. On a lateral, mark the side nearest the receptor.',
    goal: {
      label: 'Choose R or L',
      done: () => !!S().marker && !!S().marker.side,
    },
  },
  {
    sel: '.grp:has(#detSizeSeg)',
    title: 'Detector size',
    view: '3d',
    text: '<ul><li><b>25×30</b>: hands, feet and other small parts. It can be turned to lie along the '
      + 'part.</li><li><b>43×43</b>: chest, abdomen and pelvis.</li></ul>The small one is only used as a '
      + 'free detector.',
    before: async () => {
      if (S().mode === 'xray' && S().room !== 'detector') $('roomSel')?.querySelector('button[data-room="detector"]')?.click();
    },
    goal: {
      label: 'Choose 25×30, then Landscape',
      done: () => S().detBaseW === 25 && S().detOrient === 'landscape',
    },
  },
  {
    sel: '.grp:has(#gridSeg)',
    title: 'Anti-scatter grid',
    view: '3d',
    text: 'A grid stops scattered x-rays before they reach the receptor. Use it on thick parts, such as the '
      + 'abdomen. You gain contrast, but you need more mAs. Match its focus to your SID, or the edges come '
      + 'out underexposed.',
    goal: {
      label: 'Put the grid in',
      done: () => S().gridOn === true,
    },
  },
  {
    sel: '#simGrp',
    title: 'Simulation',
    view: '3d',
    text: '<b>Scatter</b> sets how much scattered radiation is added to the image. The line under it shows '
      + 'how much of your image is scatter. A smaller field or a grid brings it down.',
  },
  {
    sel: '#rotor',
    title: 'Rotor',
    view: '3d',
    text: 'Press this first. It spins the anode so that the heat is spread out. EXPOSE stays locked until it '
      + 'is up to speed.',
    goal: {
      label: 'Press ROTOR',
      done: () => S().prepped === true,
    },
  },
  {
    sel: ['#fire', '#rotor'],
    title: 'Expose',
    view: '3d',
    text: 'Press and <b>hold</b> EXPOSE until it finishes. If you let go early, the image is underexposed. '
      + 'Your image then opens by itself.',
    goal: {
      label: 'Take an exposure',
      done: () => S().hasImage === true,
    },
    then: 'image',
  },
  {
    sel: '.di',
    title: 'Was the exposure right?',
    view: 'image',
    text: '<b>EI</b> is how much radiation reached the detector. <b>DI</b> compares it with the '
      + 'target.<ul><li><b>0</b>: on target</li><li><b>+3</b>: twice the target</li><li><b>−3</b>: half the '
      + 'target</li></ul>Within 1 of zero is good. If it is past 3, find out why.',
  },
  {
    sel: ['.grp:has(#collX)', '.btns2:has(#rotor)', '#xrDose'],
    see: '#xrDose',
    title: 'Patient dose: ESD and DAP',
    view: '3d',
    text: '<b>ESD</b> is the dose to the skin. <b>DAP</b> is the dose times the size of the beam, so a '
      + 'smaller field lowers it. <b>Σ DAP</b> adds up every exposure of this patient.',
    goal: {
      label: 'Make the field smaller, expose again, and watch the DAP fall',
      // a new exposure since the step opened, with a smaller DAP than the one before it
      arm: () => S().doseLog.length,
      done: (a) => {
        const L = S().doseLog, n = L.length;
        return n > a && n >= 2 && L[n - 1].dapUGym2 < 0.9 * L[n - 2].dapUGym2;
      },
    },
    then: 'image',
  },
  {
    sel: '#pastePanel',
    title: 'Pasting: mark the top and bottom',
    view: '3d',
    needs: 'Choose a Long length protocol first.',
    text: 'A whole leg is longer than one receptor. It is taken as several images, then <b>pasted</b> into '
      + 'one.<ul><li>Drag the slider toward CEPH until the light is just above the hip. Press the first '
      + 'figure.</li><li>Drag it toward CAUD until the light is just below the ankle. Press the second '
      + 'figure.</li></ul>',
    before: async () => {
      if (S().mode !== 'xray' || $('pastePanel')?.hidden === false) return;
      if (S().room === 'detector') $('roomSel')?.querySelector('button[data-room="wall"]')?.click();
      $('protocolBtn')?.click();
      $('protoPopBody')?.querySelector('.proto-proj[data-proj="Leg length study"]')?.click();
    },
    goal: {
      label: 'Set the top and the bottom',
      done: () => { const p = window.__pasting?.(); return !!p && (!!p.plan || (!!p.upper && !!p.lower && p.upper.z > p.lower.z)); },
    },
  },
  {
    sel: ['#pastePanel', '.btns2:has(#rotor)'],
    title: 'Pasting: take the images',
    view: '3d',
    needs: 'Choose a Long length protocol first.',
    text: 'Press <b>✓</b> and wait for the tube to stop moving. Press ROTOR, then hold EXPOSE until every '
      + 'image is taken. If you let go early, part of the leg is missing. <b>COI</b> is the height of the '
      + 'bone above the cover. It keeps the measurements correct.',
    goal: {
      label: 'Press ✓, then ROTOR, and hold EXPOSE to the end',
      arm: () => S().imgHistory.at(-1) || null,
      done: (a) => { const e = S().imgHistory.at(-1); return !!e && e !== a && !!e.paste; },
    },
    then: 'image',
  },
  {
    sel: '.grp:has(#level)',
    title: 'Window and level',
    view: 'image',
    text: 'These change how the image looks, not how it was taken. Move <b>Brightness</b> and <b>Contrast</b> '
      + 'and watch the image. You can brighten a dark image, but its grain stays. <b>Automatic '
      + 'rescaling</b> sets the starting look for you.',
    goal: {
      label: 'Change the brightness or contrast',
      arm: () => S().lev + '/' + S().win,
      done: (a) => S().lev + '/' + S().win !== a,
    },
  },
  {
    sel: '#imgStrip',
    title: 'Image history',
    view: 'image',
    needs: 'Take an exposure first. The images then appear here.',
    text: 'Your last ten images are kept here with their settings. Change one thing, expose again, and '
      + 'compare. For example, halve the mAs and look for more grain.',
  },
];

// ---------------------------------------------------------------- CT
export const CT_STEPS = [
  {
    sel: '#subjectGrp',
    title: 'Subject',
    text: 'Choose who is on the table. For this tutorial, load the chest. Contrast is not used here. It has '
      + 'its own tutorial on the home card.',
    goal: {
      label: 'Load the chest',
      done: () => S().subject === 'chest',
    },
  },
  {
    sel: ['#ctProtocolBtn', '.protocur:has(#ctProtocolName)'],
    title: 'Protocol',
    text: 'A protocol sets the scan range and the <b>landmark</b>. The landmark is the point on the body that '
      + 'you line up with the laser. Choose the protocol first, because everything is measured from there.',
    goal: {
      label: 'Select a CT protocol',
      arm: () => S().ct.protocol,
      done: (a) => S().ct.protocol !== a,
    },
  },
  {
    sel: '#ctScoutTable',
    title: 'Scout planning',
    text: 'Scouts are quick, low-dose pictures. They are only used to plan the scan. 0° is the front view and '
      + '90° is the side view. Each one has its own kV and mA.',
    goal: {
      label: 'Change one of the values',
      arm: () => JSON.stringify(S().ct.scoutTech),
      done: (a) => JSON.stringify(S().ct.scoutTech) !== a,
    },
  },
  {
    sel: '#ctScanTypeSeg',
    title: 'Helical or axial',
    text: '<ul><li><b>Helical</b>: the table moves while the gantry turns. It can cover any '
      + 'length.</li><li><b>Axial</b>: the table stays still and one turn covers up to 16 cm. It suits a '
      + 'head, a heart or a joint.</li></ul>',
    block: false,
  },
  {
    sel: '#ctTableGrp',
    title: 'Table position and height',
    text: 'Slide the table until the laser is on the landmark. Set the height so that the body is in the '
      + 'middle of the ring. Off centre, the image is noisier and the dose can go up.',
  },
  {
    sel: '#ctIsocentre',
    title: 'Zero the table',
    text: 'Press this when the laser is on the landmark. That point becomes zero, and every scan position is '
      + 'counted from it. The scanner will not start until this is done.',
    goal: {
      label: 'Zero the table',
      done: () => S().ct.isocentred === true,
    },
  },
  {
    sel: ['#ctStart', '#ctMoveScan'],
    title: 'Take the scouts',
    text: 'Press <b>START</b>. If the couch is not in place yet, press <b>MOVE TO SCAN</b> first. When both '
      + 'scouts are done, the scan plan opens below them.',
    goal: {
      label: 'Acquire the scouts',
      done: scoutsDone,
    },
  },
  {
    sel: '#ctScanGroups',
    title: 'The scan-group table',
    needs: 'Go back and take the scouts first.',
    text: 'Each row is one scan. It has its own range, settings and delay, and it is saved as its own series. '
      + 'Click any value to change it.',
    block: false,
  },
  {
    sel: '.scanbox[data-view="ap"]',
    title: 'The scan box',
    needs: 'Go back and take the scouts first.',
    text: 'Drag the box to set where the scan starts and ends. Cover what you need and no more, because extra '
      + 'length is extra dose. The box on the side view is the same scan.',
    block: false,
  },
  {
    sel: '#ctScanGroups tr.sg-row:first-child td:nth-child(6)',
    title: 'SFOV and DFOV',
    needs: 'Go back and take the scouts first.',
    text: '<b>SFOV</b> is how wide an area the scanner measures. It has to cover the patient. <b>DFOV</b> is '
      + 'the part shown in the image. A smaller DFOV shows finer detail.',
    block: false,
  },
  {
    sel: '#ctDetFeat',
    title: 'Physics simulation',
    text: 'Choose which real effects are simulated. More effects make a truer image, but it takes longer to '
      + 'build.',
    goal: {
      label: 'Turn one on or off',
      arm: () => JSON.stringify(S().ct.features),
      done: (a) => JSON.stringify(S().ct.features) !== a,
    },
  },
  {
    sel: '#ctScanGroups tr.sg-row:first-child td:nth-child(10)',
    title: 'Pitch',
    needs: 'Go back and take the scouts first.',
    text: 'Pitch is how far the table moves in one turn, compared with the width of the beam.<ul><li><b>Below '
      + '1</b>: slower, more dose, less noise.</li><li><b>Above 1</b>: faster, less dose, more noise. It '
      + 'helps when the patient cannot hold their breath for long.</li></ul>',
    block: false,
  },
  {
    sel: '#ctScanGroups tr.sg-row:first-child td:nth-child(14)',
    title: 'kV and mA',
    needs: 'Go back and take the scouts first.',
    text: '<b>kV</b> sets how well the beam gets through. Contrast looks much brighter at 80 or 100 kV, so '
      + 'vessel scans often use them. <b>mA</b> sets how many x-rays are used. More mA means less noise and '
      + 'more dose.',
    block: false,
  },
  {
    sel: '#ctScanGroups tr.sg-row:first-child td:last-child',
    title: 'Scan delay',
    needs: 'Go back and take the scouts first.',
    text: 'This is how long the scan waits after the contrast goes in.<ul><li><b>Fixed delay</b>: a set time. '
      + 'It can miss if the patient\'s circulation is slow or fast.</li><li><b>Bolus tracking</b>: the '
      + 'scanner watches the contrast arrive, then starts.</li></ul>',
    block: false,
  },
  {
    sel: '#ctReconPlan',
    title: 'Reconstruction planning',
    needs: 'Go back and take the scouts first.',
    text: 'One scan can make many sets of images, for no extra dose. Change the slice thickness, or the '
      + 'filter: sharp for lung and bone, smooth for soft tissue.',
    block: false,
  },
  {
    // The console will not start until the couch is at the scan start, so MOVE TO SCAN has to be
    // lit alongside START — lighting START alone left the learner pressing a button whose only
    // reply was "press the flashing MOVE TO SCAN button", which the mask had gone dark over.
    sel: ['#ctStart', '#ctMoveScan'],
    title: 'Run the scan',
    text: 'Press <b>MOVE TO SCAN</b>, then <b>START</b>. The rows are scanned one after another. If a row '
      + 'uses bolus tracking, a window opens. Put the circle on the vessel and start tracking.',
    goal: {
      label: 'Run the scan',
      done: () => /complete/i.test($('ctHint')?.textContent || ''),
    },
  },
  {
    sel: ['#ctSliceSlider', '#ctSliceCanvas'],
    title: 'Reading the series',
    needs: 'Go back and run the scan first.',
    text: 'Move the slider to go through the slices. The graph shows the HU values in the slice, with the '
      + 'window drawn over it.',
    block: false,
  },
  {
    sel: ['#ctWLPresets', '#ctWL', '#ctWW'],
    title: 'Window presets',
    needs: 'Go back and run the scan first.',
    text: 'HU is the CT number scale. Air is −1000, water is 0 and dense bone is over 1000. A window chooses '
      + 'which numbers you see. Each preset shows the same slice in a new way.',
    goal: {
      label: 'Try a window preset',
      arm: () => $('ctWL')?.value + '/' + $('ctWW')?.value,
      done: (a) => $('ctWL')?.value + '/' + $('ctWW')?.value !== a,
    },
  },
  {
    sel: '#ctStorageGrp',
    title: 'Image storage',
    text: 'Every scan is saved here. Click one to open it again. When the list is full, the oldest is '
      + 'deleted.',
  },
  {
    sel: '#ctIfaceGrp',
    title: 'The scanner and its interface',
    text: '<b>CT system</b> chooses the scanner. <b>Interface</b> chooses how you run it: with these columns, '
      + 'or with a full vendor console. Each console has its own tutorial on the home card.',
  },
];

// ---------------------------------------------------------------- VENDOR CONSOLE
// The same scanner run from a manufacturer's kind of console (ctConsole.js). One chest, from the
// day's list to the end of the exam. The console rewrites its markup, so steps name what a button does.
const CC = () => window.radsimCT?.console();
const ccx = () => CC()?.state.exam;
const ccScouts = () => ccx()?.series[0], ccScan = () => ccx()?.series.find((s) => s.kind === 'rx');
const ccOpen = async (at) => { if (!CC()) return; CC().open(); CC().app.help.off(); if (at != null && ccx()) { CC().state.over = []; CC().app.mon.toggle(false); if (ccx().cur !== at) CC().app.show(at); } CC().app.dirty(); };
const ccExam = (at) => async () => { if (CC() && !ccx()) { const A = CC().app, r = CC().state.schedule.find((q) => q.id === '7002') || A.C.SCHEDULE[0]; await A.startExam(A.findProtocol(r.protocol), { ...A.C.NEW_PATIENT, ...r }, r.id); } await ccOpen(at); };
export const CONSOLE_STEPS = [
  {
    sel: '.cc-fit',
    title: 'The scanner\'s own console',
    text: 'This is how a CT scanner is run in a department. Plan the scan on the large screen. Use the strip '
      + 'on the right to run it. Only the keys on the strip can move the table or make x-rays.',
    before: async () => { await ccOpen(); CC()?.app.clearTable(); },          // a zero left from before would skip that step
  },
  {
    sel: '.cc [data-a="ask"]',
    also: '.cc-fit',
    title: 'Ask what a button does',
    text: 'Press the <b>?</b> key, then press any button or setting to read what it does. Nothing is changed '
      + 'while it is on. Press <b>?</b> again to finish.',
    before: () => ccOpen(),
    block: false,
    goal: { label: 'Press ?, then press any button', done: () => !!document.querySelector('.cc .ask i.sel:not([hidden])') },
  },
  {
    sel: '.cc [data-a="nav:schedule"]',
    title: 'The day\'s list',
    text: 'Patients come from the hospital\'s list with their details already filled in. That avoids typing '
      + 'mistakes. <b>New Patient</b> is for someone who is not on the list.',
    before: () => ccOpen(),
    goal: { label: 'Open the Patient Schedule', done: () => CC()?.app.screenName() === 'sched' },
  },
  {
    sel: ['.cc .sch .sl', '.cc [data-a="sact:select"]'],
    title: 'Choose the patient',
    text: 'Click the row for <b>QUILL, MARLOW</b>, then press <b>Select Patient</b>. In a real department, '
      + 'check the wristband now.',
    needs: 'Open the Patient Schedule first.',
    goal: { label: 'Select QUILL, MARLOW', done: () => CC()?.state.draft?.from === '7002' || !!ccx() },
  },
  {
    sel: ['.cc .pg', '.cc [data-a="ptdone"]'],
    title: 'Choose the protocol',
    text: 'A chest protocol is already chosen to match the request. To pick another, click a body part on the '
      + 'figure. Press <b>Done</b> to start the exam.',
    goal: { label: 'Press Done', done: () => !!ccx(), leaves: true },
  },
  {
    sel: '.cc .scrn table.t',
    title: 'Series 1: the scouts',
    text: 'Each row is one scout. Click a cell to change it. <b>S</b> means above the landmark and <b>I</b> '
      + 'means below it, in millimetres. The positions are red until the table is zeroed.',
    before: ccExam(0),
  },
  {
    sel: '.cc-desk [data-a="close"]',
    title: 'Go to the scan room',
    text: 'Start does nothing until the landmark is set. That is done beside the patient, so go to the scan '
      + 'room.',
    before: ccExam(0),
    goal: { label: 'Press Scan room', done: () => !!CC() && !CC().state.open },
  },
  {
    sel: '#ctIsocentre',
    title: 'Zero at the sternal notch',
    text: 'The table is in place, with the light on the sternal notch (<b>SN</b>). Press the button to make '
      + 'this point zero. If it is wrong, the whole scan is off by the same amount.',
    before: async () => { await ccExam(0)(); if (!S().ct.isocentred) CC()?.app.bringTo(); CC()?.app.close(); },
    goal: { label: 'Set the landmark', done: () => !!S().ct.isocentred },
  },
  {
    sel: '#ctConsoleOpen',
    title: 'Back to the console',
    text: 'Press the button to go back. The exam is where you left it.',
    before: () => CC()?.app.close(),
    goal: { label: 'Open the console', done: () => !!CC()?.state.open },
  },
  {
    sel: '.cc [data-a="confirm"], .cc [data-a="pause"]',
    title: 'Confirm',
    text: 'Confirm sends your settings to the scanner. It does not make x-rays. After you press it, the '
      + 'button changes to Pause.',
    before: ccExam(0),
    goal: { label: 'Confirm the scouts', done: () => !!ccScouts() && ccScouts().stage !== 'rx' },
  },
  {
    sel: ['.cc [data-prog]', '.cc [data-rti]'],
    title: 'The scan in progress',
    text: 'There is one bar for each scout. The thin part is the wait, and the thick part is the x-rays. '
      + 'Yellow shows how far it has got. The box at the top right says what the scanner is waiting for.',
    needs: 'Go back and confirm the scouts first.',
  },
  {
    sel: ['.cc-desk .ky', '.cc-desk .msg'],
    title: 'Start',
    text: 'Press the green Start key. The table moves by itself and both scouts are taken. The red '
      + '<b>Abort</b> key stops everything. You can also use <b>Space</b> and <b>Esc</b>.',
    needs: 'Go back and confirm the scouts first.',
    goal: { label: 'Take the scouts', done: () => !!ccScouts()?.scanned },
  },
  {
    sel: '.cc [data-a="next"]',
    title: 'Next Series',
    text: 'The scouts are on the right. Check that they show the whole chest, then go on to the scan.',
    needs: 'Go back and take the scouts first.',
    goal: { label: 'Press Next Series', done: () => ccx()?.cur === 1 },
  },
  {
    sel: '.cc-dl',
    title: 'Place the scan on the scouts',
    text: 'The box is the scan. Drag it, or drag a handle, so that it covers the lungs from top to bottom. A '
      + 'side handle moves both sides. Hold <b>Shift</b> to move only one.',
    needs: 'Go back and take the scouts first.',
    before: ccExam(1),
    goal: { label: 'Move an edge of the scan box', arm: () => { const v = ccScan()?.groups[0]; return v && v.start + '/' + v.end; }, done: (a) => { const v = ccScan()?.groups[0]; return !!v && v.start + '/' + v.end !== a; } },
  },
  {
    sel: '.cc .scrn table.t',
    title: 'The scan prescription',
    text: 'One row is one scan. Open <b>Thick Speed</b> and shorten the rotation time. The exposure time '
      + 'drops, and so does the breath-hold. <b>mA</b> shows the most the tube may use.',
    before: ccExam(1),
    goal: { label: 'Change the pitch or the rotation time', arm: () => { const v = ccScan()?.groups[0]; return v && v.pitch + '/' + v.rot; }, done: (a) => { const v = ccScan()?.groups[0]; return !!v && v.pitch + '/' + v.rot !== a; } },
  },
  {
    sel: '.cc [data-dose]',
    title: 'Dose, before the scan',
    text: 'The dose is worked out again after every change. <b>CTDIvol</b> is the output for this technique. '
      + '<b>DLP</b> is that times the length scanned. <b>(N)</b> means it is under the warning level.',
    before: ccExam(1),
  },
  {
    sel: ['.cc [data-tabs]', '.cc [data-slots]'],
    title: 'Timing, recons and film',
    text: 'These tabs show timing, reconstruction and filming. Open the recon tab. One scan can make up to '
      + 'ten sets of images, <b>R1</b> to <b>R10</b>, for no extra dose. R2 is already set up for the '
      + 'lungs.',
    before: ccExam(1),
    goal: { label: 'Open the recon tab', done: () => CC()?.state.tab === 'recon' },
  },
  {
    sel: ['.cc [data-a="cl:apps:all"]', '.cc [data-a="cl:apps:0"]'],
    title: 'Auto Apps: automatic reformats',
    text: 'Let the scanner make coronal images for you.<ul><li>Click <b>Auto Apps</b> and choose '
      + '<b>DirectMPR</b>.</li><li>Press <b>Start New</b>, then click an <b>Unused</b> key.</li><li>Pick '
      + '<b>2MM AVG CORONAL</b>, then turn <b>Auto Batch</b> on.</li></ul>',
    before: async () => { await ccExam(1)(); if (CC()) { CC().state.tab = 'recon'; CC().app.dirty(); } },
    goal: { label: 'Set up the coronal images with Auto Batch on', done: () => !!ccScan()?.groups.some((v) => Object.values(v.mpr || {}).some((q) => q.batch.some((p) => p.auto))) },
  },
  {
    sel: '.cc [data-a="confirm"], .cc [data-a="pause"]',
    title: 'Confirm the scan',
    text: 'Press the same key as for the scouts. It checks your settings, gives any dose warning, and gets '
      + 'the scanner ready.',
    needs: 'Go back and take the scouts first.',
    before: ccExam(1),
    goal: { label: 'Confirm the scan', done: () => ccScan()?.stage === 'confirmed' || !!ccScan()?.scanned },
  },
  {
    sel: ['.cc [data-a="pause"]', '.cc [data-a="fence"]'],
    title: 'Pause, and Jump the Fence',
    text: '<b>Pause</b> holds the next scan. While it is held, <b>Jump the Fence</b> takes you back to change '
      + 'it. Anything already scanned is locked. Press Pause again to carry on.',
    needs: 'Go back and confirm the scan first.',
  },
  {
    sel: ['.cc-desk .ky', '.cc-desk .msg'],
    title: 'Move to Scan, then Start',
    text: 'This time the table waits for you. Press <b>Move to Scan</b> and watch the patient and the lines. '
      + 'When Start flashes, press it.',
    needs: 'Go back and confirm the scan first.',
    goal: { label: 'Run the scan', done: () => !!ccScan()?.scanned },
  },
  {
    sel: '.cc-mon',
    title: 'The images',
    text: 'The images appear as they are made. Pick a set from the list on the left, and scroll through it. '
      + 'Drag with the right button to change the window.',
    needs: 'Go back and scan the chest first.',
    before: async () => { await ccExam(1)(); if (ccScan()?.scanned) CC().app.mon.show('img', true); },
  },
  {
    sel: '.cc [data-a="nav:retro"]',
    title: 'Reconstructing it again',
    text: '<b>Retro Recon</b> makes new images from the same scan: thinner, sharper or closer in. It needs no '
      + 'more x-rays. <b>Recon Mgmt</b> shows what is in the queue.',
    before: ccExam(1),
  },
  {
    sel: '.cc [data-a="end"]',
    title: 'End the exam',
    text: 'The dose report is saved with the images. The console then asks how the exam went: <b>COMP</b> is '
      + 'completed, <b>DISC</b> is stopped early and <b>DEFER</b> is not done today.',
    before: ccExam(0),
    goal: { label: 'End the exam', done: () => !!CC() && !ccx(), leaves: true },
  },
];
export const CONSOLE_END = {
  title: 'That is a whole CT exam',
  text: 'The other protocols work the same way. Next, try <b>Pulmonary Embolism CTA</b>. It adds contrast and '
    + 'Smart Prep, which starts the scan when the contrast arrives. Press <b>Monitor Phase</b>, click the vessel, '
    + 'then press Start. The <b>Injector</b> key shows the injection as it runs.',
};

// The other scanner's console (ctConsole2.js), on the same chest. Written for someone who has not
// used the first one: the two tutorials do not refer to each other.
const cxEl = (f) => ccx()?.els?.find(f);
const cxScano = () => cxEl((e) => e.mode === 'DualScano'), cxMain = () => cxEl((e) => e.mode === 'Helical');
const cxScouted = () => !!ccx()?.els && ccx().els.filter((e) => e.mode === 'DualScano').every((e) => e.done);
const cxOpen = (view) => async () => {
  const c = CC(); if (!c) return; c.open(); c.app.help.off(); if (!c.state.run) c.state.dialogs = [];      // nothing left open from the step before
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
    text: 'Everything is on one screen. The top left shows the couch position and how hot the tube is. The '
      + 'keys along the bottom run the scanner. Only they can move the couch or make x-rays.',
    before: async () => { await cxOpen()(); CC()?.app.clearTable(); },
  },
  {
    sel: '.c2 [data-a="ask"]',
    also: '.c2-fit',
    title: 'Ask what a button does',
    text: 'Press the <b>?</b> key, then press any button or setting to read what it does. Nothing is changed '
      + 'while it is on. Press <b>?</b> again to finish.',
    before: cxOpen(),
    block: false,
    goal: { label: 'Press ?, then press any button', done: () => !!document.querySelector('.c2 .ask i.sel:not([hidden])') },
  },
  {
    sel: '.c2 [data-a="appoint"]',
    title: 'Who is on the couch?',
    text: '<ol><li>Press <b>Appoint.</b> to open the list.</li><li>Click the line <b>QUILL, MARLOW</b>, CT '
      + 'Chest.</li><li>Press <b>OK</b>.</li></ol>The page fills in by itself. <b>Emergency</b> is for a '
      + 'patient who cannot wait.',
    before: cxOpen(),
    goal: { label: 'Load QUILL, MARLOW from the list', done: () => CC()?.state.pt.id === '7002' || !!ccx() },
  },
  {
    sel: ['.c2 .bdy', '.c2 .slots'],
    title: 'Choose the exam plan',
    text: 'Click the <b>Chest</b> on the figure, then <b>96 Chest C-</b>. If the ID box turns red, no patient '
      + 'has been entered yet.',
    needs: 'Load the patient first.',
    before: cxOpen(),
    goal: { label: 'Open Chest C-', done: () => !!ccx()?.els, leaves: true },
  },
  {
    sel: '.c2 .lst',
    title: 'The scan list',
    text: 'This is the whole exam: two scanograms, then the scan. Under <b>Start</b>, <b>P</b> waits for you '
      + 'to press the key, and <b>A</b> follows on by itself. Click the letter to change it.',
    before: cxExam(),
  },
  {
    sel: '.c2 [data-a="close"]',
    title: 'Go to the scan room',
    text: 'The scan positions need a starting point. It is set beside the patient, so go to the scan room.',
    before: cxExam(),
    goal: { label: 'Press Scan room', done: () => !!CC() && !CC().state.open },
  },
  {
    sel: '#ctIsocentre',
    title: 'Zero at the sternal notch',
    text: 'The couch is in place, with the light on the sternal notch (<b>SN</b>). Press the button to make '
      + 'this point zero. If it is wrong, the whole scan is off by the same amount.',
    before: async () => { await cxExam()(); if (!S().ct.isocentred) CC()?.app.bringTo(); CC()?.app.close(); },
    goal: { label: 'Set the couch zero', done: () => !!S().ct.isocentred },
  },
  {
    sel: '#ctConsoleOpen',
    title: 'Back to the console',
    text: 'Press the button to go back. The exam is where you left it.',
    before: () => CC()?.app.close(),
    goal: { label: 'Open the console', done: () => !!CC()?.state.open },
  },
  {
    sel: '.c2 [data-a="confirm"]',
    title: 'Confirm',
    text: 'Confirm sends your settings to the scanner. Nothing moves yet, and there are no x-rays. The '
      + 'message on the picture says what to do next.',
    before: async () => { await cxExam()(); if (CC() && !S().ct.isocentred) { CC().app.bringTo(); $('ctIsocentre')?.click(); } },   // zeroed for whoever skipped it
    goal: { label: 'Press Confirm', done: () => !!CC()?.state.armed || cxScouted() },
  },
  {
    sel: ['.c2 .str .mid', '.c2 .msg'],
    title: 'Blinking, then lit',
    text: 'Press the scan start key twice.<ul><li><b>Blinking</b>: press to move the '
      + 'couch.</li><li><b>Lit</b>: press to start the x-rays.</li></ul><b>Abort</b> stops everything. You '
      + 'can also use <b>Space</b> and <b>Esc</b>.',
    needs: 'Go back and press Confirm first.',
    goal: { label: 'Take both scanograms', done: cxScouted },
  },
  {
    sel: '.c2 [data-a="scanplan"]',
    title: 'ScanPlan',
    text: 'This key glows when the scanograms are ready. It opens them side by side, with the planned scan '
      + 'drawn on top.',
    needs: 'Go back and take the scanograms first.',
    goal: { label: 'Open ScanPlan', done: () => CC()?.state.view === 'plan' || !!cxMain()?.done },
  },
  {
    sel: ['.c2 [data-c="lat"]', '.c2 [data-c="ap"]'],
    title: 'Place the scan',
    text: 'The box is the scan. Drag an edge so that it starts just above the lungs and ends just below them. '
      + 'Keep the skin inside on both sides. Extra length is extra dose.',
    needs: 'Go back and take the scanograms first.',
    before: cxExam('plan'),
    goal: { label: 'Move an edge of the box', arm: () => { const e = cxMain(); return e && e.s + '/' + e.e; }, done: (a) => { const e = cxMain(); return !!e && e.s + '/' + e.e !== a; } },
  },
  {
    sel: ['.c2 .tb', '.c2 .tp'],
    title: 'Scan Details',
    text: 'Boxes with a white outline can be changed. <b>HP</b> is how far the couch moves in each turn. '
      + 'Shorten the rotation time and watch <b>Total ScanTime</b>. That is how long the patient holds '
      + 'their breath.',
    before: cxTab('Scan Details', 'plan'),
    goal: { label: 'Change the rotation time or the pitch', arm: () => { const e = cxMain(); return e && [e.rot, e.pf, e.pfName].join(); }, done: (a) => { const e = cxMain(); return !!e && [e.rot, e.pf, e.pfName].join() !== a; } },
  },
  {
    sel: '.c2 [data-a="aec"]',
    title: 'The noise you will accept',
    text: 'The scanner chooses the mA as it goes. You choose how much noise you will accept, as an <b>SD</b>. '
      + 'Half the SD means four times the dose. Centre the patient, or the dose will be wrong.',
    before: cxTab('Scan Details', 'plan'),
  },
  {
    sel: '.c2 .tp',
    title: 'Dose, before the scan',
    text: 'This is the planned dose, as <b>CTDIvol</b> and <b>DLP</b>. If it is over the warning level, the '
      + 'console asks you for a reason when you press Confirm.',
    before: cxTab('Dose', 'plan'),
  },
  {
    sel: '.c2 .tp',
    title: 'One scan, several sets of images',
    text: 'Each small tab is one set of images from the same scan. Orange means it is switched '
      + 'on.<ul><li><b>Axial-1</b>: soft tissue</li><li><b>Axial-2</b>: lung</li><li><b>Volume</b>: thin '
      + 'slices for reformats</li></ul>',
    before: cxTab('Recon. Details', 'plan'),
    goal: { label: 'Open Axial-2', done: () => CC()?.state.rtab === 'a2' },
  },
  {
    sel: '.c2 [data-a="confirm"]',
    title: 'Confirm the scan',
    text: 'Press the same button again. The console shows how far the couch will move. Check the patient and '
      + 'the lines before you press OK.',
    needs: 'Go back and take the scanograms first.',
    before: cxTab('Protocol', 'plan'),
    goal: { label: 'Press Confirm, then OK', done: () => !!CC()?.state.armed || !!cxMain()?.done },
  },
  {
    sel: ['.c2 .str .mid', '.c2 .msg', '.c2 [data-c="slice"]'],
    title: 'Move, then scan',
    text: 'Press the blinking key to move the couch. When it stays lit, press it again to scan. The first '
      + 'pictures are marked <b>Not for Diagnosis</b>. The full ones come later.',
    needs: 'Go back and confirm the scan first.',
    goal: { label: 'Run the scan', done: () => !!cxMain()?.done },
  },
  {
    sel: '.c2 [data-a="autoview"]',
    title: 'The finished images',
    text: 'The full images are made after the scan. <b>Autoview-s</b> shows them. <b>Raw-Data</b> makes new '
      + 'ones from the same scan, with no more x-rays.',
    needs: 'Go back and scan the chest first.',
    before: cxOpen(),
  },
  {
    sel: '.c2 [data-a="stoprot"]',
    title: 'Stop the gantry',
    text: 'Check the images while the patient is still on the couch. If nothing has to be repeated, press '
      + '<b>Stop Rotate</b>.',
    needs: 'Go back and scan the chest first.',
    before: cxOpen(),
    goal: { label: 'Press Stop Rotate', done: () => !!cxMain()?.done && !CC().state.spin },
  },
  {
    sel: '.c2 [data-a="next"]',
    title: 'Next Patient',
    text: 'This closes the exam and clears the console for the next patient. <b>Quit Exam</b> is for an exam '
      + 'that ends early.',
    needs: 'Go back and stop the gantry first.',
    before: cxOpen(),
    goal: { label: 'Press Next Patient', done: () => !!CC() && !ccx(), leaves: true },
  },
];
export const CONSOLE2_END = {
  title: 'That is a whole CT exam',
  text: 'The other protocols work the same way. Next, try <b>98 Chest +C SureStart</b>. It adds contrast. The '
    + 'scanner puts a circle on the lung artery, watches it fill, and starts the scan by itself. The '
    + '<b>Injector</b> key shows the injection as it runs.',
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
    text: 'The heart moves with every beat, so it is imaged in the quiet part of the beat. The scanner finds '
      + 'that by counting from the <b>R wave</b>. Open the panel to set up the monitor.',
    before: ecgOpen(false),
    goal: { label: 'Open the ECG panel', done: () => $('ecgPanel')?.classList.contains('open') },
  },
  {
    sel: ['#ecgOn', '#ecgLink', '#ecgScreen'],
    title: 'Turn it on and connect it',
    text: 'Do both. The monitor can show a good wave that never reaches the scanner, because the cable is not '
      + 'connected.',
    before: ecgOpen(true),
    goal: { label: 'Turn it on and connect it to the scanner', done: () => ecgOf().on && ecgOf().linked },
  },
  {
    sel: ['#ecgTray', '#ecgFig'],
    title: 'Place the four pads',
    text: 'Drag each pad to its place. The patient faces you, so their right is on your '
      + 'left.<ul><li><b>White</b>: right, below the collarbone</li><li><b>Black</b>: left, below the '
      + 'collarbone</li><li><b>Green</b>: low on the right</li><li><b>Red</b>: low on the left</li></ul>',
    before: ecgOpen(true),
    needs: 'Go back and turn the monitor on first.',
    goal: { label: 'Place all four pads', done: () => Object.keys(ecgOf().pads).length === 4 },
  },
  {
    sel: ['#ecgTest', '.ecg-z', '#ecgFig'],
    title: 'Check the impedance',
    text: 'This checks how well each pad sticks to the skin. Under 50 kΩ is good.<ul><li><b>HIGH</b>: put on '
      + 'a new pad.</li><li><b>WRONG SITE</b>: move the pad.</li></ul>Check again after every change.',
    before: ecgOpen(true),
    needs: 'Go back and turn the monitor on first.',
    goal: { label: 'Get OK on all four pads', done: () => ['RA', 'LA', 'RL', 'LL'].every(ecgIs) },
  },
  {
    sel: '#ecgScreen',
    title: 'Read the wave',
    text: 'Look for a tall, upright R wave on a flat line. A white tick shows that the monitor has found it. '
      + 'An upside-down wave means that the white and red pads are swapped.',
    before: ecgOpen(true),
  },
  {
    sel: '.cc canvas[data-draw="ecg"]',
    title: 'The wave on the console',
    text: 'The console shows the same wave. Look at it once more just before you scan. If there is no signal, '
      + 'the console tells you and asks before it goes on.',
    before: gatedExam,
  },
  {
    sel: '.cc [data-a="gate"]',
    title: 'The rate sets the scan',
    text: 'The table speed follows the heart rate. A slow heart needs a slow table. Holding the breath can '
      + 'change the rate, so practise it first and watch the number.',
    before: gatedExam,
  },
];
export const ECG_END = {
  title: 'Ready for a gated scan',
  text: 'From here it runs like any other scan: scouts, box, Confirm, Start. When the patient leaves the couch, '
    + 'the pads come off too. The next patient gets new ones.',
};

// ---------------------------------------------------------------- CONTRAST
// Runs inside CT mode: an iodinated study is a CT examination with an injector clock.
export const CONTRAST_STEPS = [
  {
    sel: '#subjectGrp',
    title: 'Contrast needs vessels',
    before: () => trunk('ct', ['chestabdopelvis', 'chest']),
    text: 'Contrast goes into a vein and travels round the body, so the model needs blood vessels. Chest / '
      + 'abdo / pelvis is on the table and has them. So do the chest and the head and neck.',
  },
  {
    sel: ['#ctIsocentre', '#ctMoveScan', '#ctStart'],
    title: 'Scouts first',
    before: injectorOpen(false),
    text: 'Zero the table and take the scouts. They are needed before you can plan when to scan.',
    goal: {
      label: 'Zero the table, then take the scouts',
      done: scoutsDone,
    },
  },
  {
    sel: '#ctrstTab',
    view: '3d',
    title: 'The contrast injector',
    before: injectorOpen(false),
    text: 'This tab opens the injector’s own screen. The injector pushes the contrast in at a steady speed. '
      + 'Drag the screen by its top edge to move it.',
    goal: {
      label: 'Open the injector',
      when: () => !$('ctrstPanel')?.classList.contains('blocked'),
      unless: 'Go back to the first step. It puts a model with vessels on the table.',
      done: () => $('ctrstPanel')?.classList.contains('open'),
    },
  },
  {
    sel: '#ctrstOn',
    view: '3d',
    title: 'Power',
    before: pumpOn('pumpInject'),
    text: 'Turn the injector on. Nothing is injected yet.',
    goal: {
      label: 'Turn the injector on',
      done: () => !!S().contrast.on,
    },
  },
  {
    sel: ['#ctrstBar', '#kpad.open .kpad-win'],
    view: '3d',
    title: 'Programming the injection',
    before: pumpOn('pumpInject'),
    text: 'Contrast is green and saline is blue. A faster flow makes the vessels brighter. The saline pushes '
      + 'the last of the contrast out of the arm.',
    goal: {
      label: 'Press the green part and change a value',
      when: () => S().contrast.on,
      unless: 'Go back and turn the injector on first.',
      arm: () => JSON.stringify(S().contrast.params),
      done: (a) => JSON.stringify(S().contrast.params) !== a,
    },
  },
  {
    sel: '.pump .grp:has(#ctrstConc)',
    view: '3d',
    title: 'The agent',
    before: pumpOn('pumpSetup'),
    text: 'This is how much iodine is in each millilitre. More iodine per second makes the vessels brighter. '
      + 'A stronger contrast at a slower flow can do the same as a weaker one at a faster flow.',
  },
  {
    sel: '.pump .grp:has(#ctrstSite)',
    view: '3d',
    title: 'Injection site',
    before: pumpOn('pumpSetup'),
    text: 'The <b>basilic vein</b> in the arm is the usual choice. Through a <b>central line</b> the contrast '
      + 'arrives sooner. A small cannula needs more pressure, so the injector may have to slow down.',
    goal: {
      label: 'Change the site and watch the graph',
      when: () => S().contrast.on,
      unless: 'Go back and turn the injector on first.',
      arm: () => S().contrast.params.site,
      done: (a) => S().contrast.params.site !== a,
    },
  },
  {
    sel: '.pump .grp:has(#ctrstHr)',
    view: '3d',
    title: 'The patient',
    before: pumpOn('pumpSetup'),
    text: 'A weak heart pumps the contrast round more slowly. It arrives later, and it is brighter when it '
      + 'gets there. A fixed delay would scan this patient too early.',
    goal: {
      label: 'Change the heart rate or stroke volume',
      when: () => S().contrast.on,
      unless: 'Go back and turn the injector on first.',
      arm: () => S().contrast.params.cardiac_output_l_min,
      done: (a) => S().contrast.params.cardiac_output_l_min !== a,
    },
  },
  {
    sel: '#ctrstCurve',
    view: '3d',
    title: 'Predicted enhancement',
    before: pumpOn('pumpInject'),
    text: 'This graph shows how bright each vessel gets over time. The lung arteries fill first, then the '
      + 'aorta. Scan when the vessel you want is at its peak.',
  },
  {
    sel: '#ctScanGroups tr.sg-row:first-child td:last-child',
    view: 'image',
    title: 'Timing the scan',
    before: injectorOpen(false),
    needs: 'Go back and take the scouts first.',
    text: '<ul><li><b>Fixed delay</b>: waits a set time.</li><li><b>Bolus tracking</b>: watches the vessel, '
      + 'and starts when it is bright enough.</li><li><b>Test bolus</b>: times a small dose '
      + 'first.</li></ul>Click the delay cell and choose bolus tracking.',
    goal: {
      label: 'Choose bolus tracking',
      done: () => (S().ct.groups || []).some((g) => g.delayMode === 'bolus' || g.delayMode === 'test'),
    },
    block: false,
  },
  {
    sel: ['#ctrstGo', '#ctrstReset'],
    view: '3d',
    title: 'Try an injection',
    before: pumpOn('pumpInject'),
    text: '<b>START</b> gives the injection. Watch the contrast reach the heart, then the lungs, then the '
      + 'body. <b>STOP</b> ends it early, and <b>NEW</b> sets up the next one.',
    goal: {
      label: 'Press START',
      when: () => S().contrast.on,
      unless: 'Go back and turn the injector on first.',
      done: () => S().contrast.run.t0 != null,
    },
  },
  {
    sel: ['#pump', '#pumpAsk'],
    view: '3d',
    title: 'What does this do?',
    before: pumpOn('pumpInject'),
    text: 'Press <b>?</b>, then press anything on the screen to read what it does. Press <b>?</b> again to '
      + 'finish. Both vendor consoles have the same key.',
    block: false,
  },
  {
    // MOVE TO SCAN has to be lit beside START: the console will not start away from the scan start
    sel: ['#ctStart', '#ctMoveScan'],
    view: 'image',
    title: 'Run the study',
    before: injectorOpen(false),
    text: 'Press <b>MOVE TO SCAN</b>, then <b>START</b>. In the tracking window, check the circle is on the '
      + 'aorta and start tracking. That gives the injection too. The scan starts by itself when the contrast arrives. '
      + '<b>SCANNING PHASE</b> starts it early.',
    goal: {
      label: 'Run the scan',
      done: () => /complete/i.test($('ctHint')?.textContent || ''),
    },
  },
  {
    sel: ['#ctSliceSlider', '#ctSliceCanvas'],
    view: 'slices',
    title: 'Was it the right phase?',
    before: injectorOpen(false),
    needs: 'Go back and run the scan first.',
    text: 'Look at the vessel you timed for. In an artery scan the aorta is bright and the liver is not. If '
      + 'the timing was off, change one thing and scan again.',
    block: false,
  },
];

// ---------------------------------------------------------------- EDITOR
export const EDITOR_STEPS = [
  {
    sel: '#edPage',
    title: 'The model editor',
    text: 'A model is a 3D grid of small cubes. Each cube is one material, such as bone, fat or air. Here you '
      + 'can build a model or change one, then image it.',
  },
  {
    sel: '.grp:has(#edNewSize)',
    title: 'Starting a model',
    text: 'Name it and choose a grid size. A bigger grid shows finer detail, but it is slower to image. Start '
      + 'small.',
    goal: {
      // Creating a model at the SAME grid size leaves the DOM identical, so there would be
      // nothing to detect. Asking for a different size is both checkable and the better
      // lesson: it makes the resolution-versus-cost trade concrete.
      label: 'Create a blank model with a different grid size',
      arm: () => $('edSlice')?.max,
      done: (a) => $('edSlice')?.max !== a,
    },
  },
  {
    sel: '#edPreset',
    title: 'Loading a preset',
    text: 'You can also start from a model that already exists. For example, load the chest and paint in a '
      + 'lesion. The Foot is the smallest one, so it is the quickest to edit.',
  },
  {
    sel: '#edSlice',
    title: 'Slice navigation',
    text: 'You paint one slice at a time. Move the slider to step through the body. To make a solid shape, '
      + 'paint it on every slice it passes through.',
    goal: {
      label: 'Move to a different slice',
      arm: () => $('edSlice')?.value,
      done: (a) => $('edSlice')?.value !== a,
    },
  },
  {
    sel: '#edMats',
    title: 'The material palette',
    text: 'Pick a material to paint with. Each one absorbs x-rays as the real tissue does, so bone comes out '
      + 'white by itself.',
    goal: {
      label: 'Select a material',
      arm: () => document.querySelector('#edMats .on')?.textContent,
      done: (a) => document.querySelector('#edMats .on')?.textContent !== a,
    },
  },
  {
    sel: '#edTools',
    title: 'Tools and brush size',
    text: 'Choose how to draw: brush, erase, fill, or a shape. The brush size is counted in cubes.',
  },
  {
    sel: '#edWrap',
    title: 'Painting',
    text: 'Drag on the slice to paint. The 3D view beside it updates as you go.',
    block: false,
  },
  {
    sel: '.grp:has(#edSaveSession)',
    title: 'Saving',
    needs: 'Go back and create or load a model first.',
    text: '<b>Save to session</b> adds your model to the list in X-ray and CT, ready to image. '
      + '<b>Download</b> saves it as a file you can load later.',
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
    title: 'Load a model with a gut',
    text: 'Barium is swallowed or given as an enema. It needs a model with a stomach and bowel, and Chest / '
      + 'abdo / pelvis has them.',
    goal: {
      label: 'Load Chest / abdo / pelvis',
      done: () => S().subject === 'chestabdopelvis',
    },
  },
  {
    sel: '#giTab',
    view: '3d',
    title: 'The barium panel',
    before: bariumOpen(false),
    text: 'The BARIUM tab is on the left edge of the room. Click it to open the panel.',
    goal: {
      label: 'Open the barium panel',
      when: () => !$('giTab')?.disabled,
      unless: 'Go back and load Chest / abdo / pelvis first.',
      done: () => $('giPanel')?.classList.contains('open'),
    },
  },
  {
    sel: '#giOn',
    view: '3d',
    title: 'Power',
    before: bariumOpen(true),
    text: 'Turn the study on. No barium is given yet.',
    goal: {
      label: 'Turn the barium study on',
      done: () => !!S().barium.on,
    },
  },
  {
    // the whole block is lit; the goal's own control is named first, so a phone scrolls to that
    sel: ['#giGasSeg', '.grp:has(#giRouteSeg)'],
    view: '3d',
    title: 'Route and technique',
    before: bariumOpen(true),
    text: '<ul><li><b>Swallow</b>: barium goes in from the top.</li><li><b>Enema</b>: barium goes in from the '
      + 'bottom.</li><li><b>Single</b>: barium fills the gut, and you see its '
      + 'outline.</li><li><b>Double</b>: gas is added, and barium only coats the wall. Small problems on '
      + 'the surface show up.</li></ul>',
    goal: {
      label: 'Choose Double',
      done: () => S().barium.gasMl > 0,
    },
  },
  {
    sel: ['.grp:has(#giStandSeg)', '#roomSel', '.row:has(#objRotYv)', '#objRotY', '#objRotX', '#objRotZ'],
    view: '3d',
    title: 'Turn the patient to move the barium',
    before: bariumOpen(true),
    text: 'Barium runs downhill, and gas rises. You move them by turning the patient. Stand the patient up at '
      + 'the <b>wall stand</b> and the stomach empties faster. Roll them to fill a different part.',
    goal: {
      label: 'Change the patient\'s position — stand them at the wall, or roll them',
      arm: () => JSON.stringify([S().barium.erect, S().objRot]),
      done: (a) => JSON.stringify([S().barium.erect, S().objRot]) !== a,
    },
  },
  {
    sel: ['.gi-clock', '#giGo', '#giSpeedSeg'],
    view: '3d',
    title: 'The study clock',
    before: bariumOpen(true),
    text: 'Press ▶ to give the barium and start the clock. The stomach takes half an hour to empty, so use '
      + 'the speed buttons. You can pause at any time.',
    goal: {
      label: 'Press ▶ and let it run',
      done: () => !!S().barium.study && S().barium.study.t > 30,
    },
  },
  {
    sel: '.grp:has(#giBars)',
    view: '3d',
    title: 'Where the barium is',
    before: bariumOpen(true),
    text: 'There is one bar for each part of the gut, in order. Amber is barium inside. The pale band is '
      + 'barium coating the wall. Blue is gas.',
  },
  {
    sel: ['#rotor', '#fire'],
    title: 'Take an image',
    view: '3d',
    text: 'Pause when the barium is where you want it, then expose. The image shows the gut at that moment. '
      + 'Take another one later and compare them.',
    goal: {
      label: 'Take an exposure',
      arm: () => (S().imgHistory || []).length,
      done: (a) => (S().imgHistory || []).length > a,
    },
    then: 'image',
  },
];

// ---------------------------------------------------------------- FLUOROSCOPY
// where every part of the C-arm and the workstation stands, as one value to compare
const flTrunk = () => trunk('fluoro');
const armed = (f) => JSON.stringify([f.orbital, f.tilt, f.wig, f.lift, f.ext, f.long, f.tower]);
export const FLUORO_STEPS = [
  {
    sel: '.bay',
    title: 'The screening room',
    text: 'This is a C-arm. The tube is under the patient and the detector is above. It shows live x-ray '
      + 'images on the monitors. Drag to look around, and scroll to zoom.',
  },
  {
    sel: '#subjectGrp',
    title: 'A subject that moves',
    phone: '3d',
    before: flTrunk,
    text: 'Fluoroscopy shows movement. Chest / abdo / pelvis is on the table: it breathes, its heart beats '
      + 'and its gut works. You can choose another model here.',
  },
  {
    sel: '#flPedalRow',
    title: 'The pedal',
    text: 'Hold the button, or hold <b>Space</b>, to turn the beam on. Let go and the last image stays on the '
      + 'monitor. Study that image instead of using more radiation.',
    goal: {
      label: 'Hold the pedal for a moment, then let go',
      arm: () => S().fluoro.pulses,
      done: (a) => !S().fluoro.pedal && S().fluoro.pulses > a,
    },
  },
  {
    sel: ['.grp:has(#flPpsSeg)', '#flPedalRow'],
    title: 'Pulse rate',
    text: 'This is how many images are taken each second. 30 looks smooth. 3 looks jumpy, but gives much less '
      + 'dose. Use the lowest rate that still shows what you need.',
    goal: {
      label: 'Change the pulse rate',
      arm: () => S().fluoro.pps,
      done: (a) => S().fluoro.pps !== a,
    },
  },
  {
    sel: ['label:has(#flFpd)', '#flPedalRow'],
    title: 'Intensifier or flat panel',
    text: 'The C-arm comes with a round image intensifier. Tick <b>Flat panel detector</b> for a square one '
      + 'that fills the whole monitor. A square field covers more of the patient, so the DAP is higher.',
    goal: {
      label: 'Tick or untick the box',
      arm: () => S().fluoro.fpd,
      done: (a) => S().fluoro.fpd !== a,
    },
  },
  {
    sel: ['.grp:has(#flAutoBtn)', '#flPedalRow'],
    title: 'The control panel',
    text: '<b>AUTO</b> sets the kV and mA for you on every pulse. Turn it off to set them yourself. <b>LOW '
      + 'DOSE</b> halves the dose but adds noise. <b>FILM</b> takes one sharp image at a higher dose.',
    goal: {
      label: 'Press AUTO',
      arm: () => S().fluoro.abc,
      done: (a) => S().fluoro.abc !== a,
    },
  },
  {
    sel: '.grp:has(#flOrb)',
    title: 'Move the C-arm',
    phone: '3d',
    text: 'Here you move the machine, not the patient. <b>Orbital</b> swings the C round the patient. '
      + '<b>Tilt</b> angles it toward the head or feet. The other sliders lift it and slide it along.',
    goal: {
      label: 'Move the Orbital slider',
      arm: () => S().fluoro.orbital,
      done: (a) => S().fluoro.orbital !== a,
    },
  },
  {
    sel: '.bay',                       // (the whole room: the drag is in it)
    title: 'Take hold of it',
    text: 'You can also move it by hand. The parts you can hold are marked with a faint blue ball. Drag one, '
      + 'and only that joint moves. Drag anywhere else to turn your view.',
    goal: {
      label: 'Drag one of the blue balls',
      arm: () => armed(S().fluoro),
      done: (a) => armed(S().fluoro) !== a,
    },
  },
  {
    sel: '.grp:has(#flIrisOpen)',
    title: 'Collimation and magnification',
    text: 'The <b>iris</b> makes the whole field smaller. The <b>shutters</b> close in from two sides. You '
      + 'can set both on the held image, with the beam off. A smaller field lowers the DAP. <b>MAG</b> '
      + 'gives a closer view, but more dose.',
    goal: {
      label: 'Close the iris a little',
      done: () => S().fluoro.iris < 1.0,
    },
  },
  {
    sel: '.grp:has(#flRotCW)',
    title: 'Turn and flip the image',
    text: 'These keys turn or flip the picture, not the beam. A triangle shows where the top of the next '
      + 'image will be. The CONTRAST keys change the brightness and contrast of the picture.',
    goal: {
      label: 'Turn the image and watch the triangle',
      done: () => S().fluoro.pendRot !== 0 || S().fluoro.dispRot !== 0,
    },
  },
  {
    sel: ['.oekg:has(#flWorkstation)', '#flPedalRow'],
    title: 'Save, workstation, mode',
    text: '<b>SAVE</b> keeps the image on the monitor, with no new exposure. <b>WORKSTATION</b> swaps the two '
      + 'monitors. <b>MODE</b> changes the type of imaging. If there is no image yet, hold the pedal first.',
    goal: {
      label: 'Swap the monitors',
      done: () => !!$('flWorkstation')?.classList.contains('on'),
    },
  },
  {
    sel: '.grp:has(#flHold)',             // (the pedal is at the other end of this column: Space, or its own bar on a phone)
    block: false,
    title: 'Movement and breath hold',
    text: 'The patient starts still. Click <b>Motion off</b> to let them breathe, and hold <b>Space</b> to see it. '
      + '<b>Breath hold</b> stops the breathing, but the heart keeps beating. <b>Swallow</b> sends a wave down the '
      + 'oesophagus.',
    touch: 'The patient starts still. Tap <b>Motion off</b> to let them breathe, and hold the pedal to see it. '
      + '<b>Breath hold</b> stops the breathing, but the heart keeps beating. <b>Swallow</b> sends a wave down the '
      + 'oesophagus.',
    before: flTrunk,
    goal: {
      label: 'Click Motion off',
      done: () => !S().fluoro.still,
    },
  },
  {
    sel: ['.grp:has(#flDsaSeg)', '#flPedalRow'],
    title: 'DSA: show only the vessels',
    text: 'DSA takes a first image, then shows only what has changed since. Inject contrast from the CONTRAST '
      + 'panel, and only the vessels appear. Movement spoils it, so hold the breath. The <b>roadmap</b> '
      + 'keeps the vessels on screen to guide a wire.',
    before: flTrunk,
    goal: {
      label: 'Turn DSA on',
      done: () => $('flDsa')?.classList.contains('on'),
    },
  },
  {
    sel: ['.grp:has(#flWireIn)', '#flPedalRow'],
    title: 'Steer a guidewire',
    text: 'Insert the wire and advance it up the vessel. At a branch, it goes where its bent tip points. Use '
      + '<b>torque</b> to turn the tip, then advance. If it takes the wrong branch, pull it back and try '
      + 'again.',
    before: flTrunk,
    goal: {
      label: 'Insert the wire and advance it',
      done: () => !!$('flWireIn')?.classList.contains('on') && !/^\s*(—|&mdash;)?\s*$/.test($('flWireLenV')?.textContent || ''),
    },
  },
  {
    sel: ['.grp:has(#flRecSeg)', '#flPedalRow'],
    title: 'Cine',
    text: 'Turn the recorder on, and each run is saved as a video. You can play it again as often as you '
      + 'like, with no more dose.',
    before: () => { if ($('flLiveLock')?.classList.contains('on')) $('flLiveLock').click(); },   // a run ends when the beam does
    goal: {
      label: 'Record a run',
      arm: () => document.querySelectorAll('.cinerow').length,
      done: (a) => document.querySelectorAll('.cinerow').length > a,
    },
  },
  {
    sel: '.grp:has(#flAkV)',
    title: 'The dose meter',
    text: '<b>Air kerma</b> is the dose at one point. <b>DAP</b> is the dose times the size of the field, so '
      + 'closing the iris lowers it. The clock counts beam time and sounds an alarm at five minutes. Reset '
      + 'it for each patient.',
  },
  {
    sel: ['.grp:has(#flTubeSeg)', '#flPedalRow'],
    title: 'Your own dose',
    phone: '3d',
    text: 'Most scatter comes from where the beam enters the patient. With the tube <b>under</b> the table, '
      + 'it goes to your legs. With the tube <b>over</b> the table, it goes to your eyes. Stepping back '
      + 'cuts it quickly.',
    goal: {
      label: 'Put the tube over the table, hold the pedal, and watch your eye dose',
      arm: () => S().fluoro.staff.eyes,
      done: (a) => S().fluoro.over === true && S().fluoro.staff.eyes > a,
    },
  },
  {
    sel: '#giTab',
    title: 'Barium',
    phone: '3d',
    text: 'The BARIUM tab runs a barium study here too, on the live image. The barium '
      + 'tutorial on the X-ray card shows how it works.',
  },
  {
    sel: ['.grp:has(#flAnkleStart)', '#flPedalRow'],
    title: 'Theatre: an ankle reduction',
    text: 'Practise fixing a broken ankle in the operating room.<ul><li>Press <b>Start case</b>, then look at '
      + 'the AP, mortise and lateral views.</li><li>Use the arrows to move the broken piece back into '
      + 'line.</li><li>Press <b>Check</b> to see how close you are.</li></ul>',
    goal: {
      label: 'Start the case, move the bone, and press Check',
      done: () => /\(check \d+/.test($('flAnkleResult')?.textContent || ''),
    },
  },
];

// ---------------------------------------------------------------- IV placement
// One guided attempt, start to finish. Each step carries the attempt to where it begins (iv.js carryTo), so any
// can be skipped or gone back to; an attempt that fails is set up again at the same step.
const VI = () => window.radsimIV, VA = () => VI()?.attempt();
const ivAt = (step, last = step, prep) => () => VI().carryTo(step, last, prep);
const ivDid = (step, met) => {
  let again = 0;
  return () => {
    const A = VA(); if (!A) return false;
    if (A.ended && !again) again = setTimeout(async () => { await VI().carryTo(step); again = 0; }, 3200);
    return !again && !!met(A);
  };
};
const ivDone = (step, last = step) => ivDid(step, (A) => A.done.has(last));

export const IV_STEPS = [
  {
    sel: '#ivSetup',
    title: 'Set up the attempt',
    text: 'Choose the <b>site</b>, the <b>gauge</b> and how hard the veins are to see.<ul><li><b>Guided</b> shows each '
      + 'step and stops mistakes.</li><li><b>Practice</b> lets you make them.</li><li><b>Assessment</b> gives no '
      + 'help and a score.</li></ul>Stay in Guided for now.',
    touch: 'Choose the <b>site</b>, the <b>gauge</b> and how hard the veins are to see. <b>Guided</b> stops '
      + 'mistakes, so stay in it for now.',
    phone: 'page',
    goal: { label: 'Press Start', done: () => !!VA() },
    before: () => { VI().lesson(); VI().toSetup(); },
  },
  {
    sel: ['#ivStep', '#ivChecklistWrap'],
    title: 'Before you touch the arm',
    text: 'The card at the top says what to do next, and with which control. The list at the side shows every '
      + 'step.',
    touch: 'The card at the top says what to do next. The <b>Setup</b> tab below lists every step.',
    goal: { label: 'Tick the four checks', done: ivDone('prep') },
    before: ivAt('prep'),
  },
  {
    sel: '.bay',
    title: 'Tourniquet',
    text: 'It holds the blood back, so the veins fill and are easier to hit. Take it from the tray, then click the '
      + 'arm above the elbow. The timer starts: it should be off within a minute or two.',
    goal: { label: 'Put the tourniquet on', done: ivDone('tourniquet') },
    before: ivAt('tourniquet'),
  },
  {
    sel: '.bay',
    title: 'Find a vein',
    text: 'Hold <b>F</b> and move over the arm to feel it. A good vein is straight and springs back. Stay off '
      + 'the forks, the valves and the bend. Let go, then click the vein to mark it.',
    touch: 'Turn on <b>Feel</b> and drag over the arm. A good vein is straight and springs back. Stay off the '
      + 'forks, the valves and the bend. Turn Feel off, then tap the vein to mark it.',
    goal: { label: 'Mark a vein', done: ivDone('palpate') },
    before: ivAt('palpate'),
  },
  {
    sel: '.bay',
    title: 'Clean the site',
    text: 'Pick the swab. Drag across its top to tear it, then drag the swab out. Scrub the whole circle, and '
      + 'let it dry by itself. Do not touch the site again.',
    goal: { label: 'Scrub the circle and let it dry', done: ivDone('clean') },
    before: ivAt('clean'),
  },
  {
    sel: '.bay',
    title: 'Open the IV',
    text: 'Pick the IV. Drag the lid back from its corner, then drag the IV up out of the pack.',
    goal: { label: 'Take the IV out of its pack', done: ivDid('seal', (A) => A.done.has('seal') || VI().prep().pack === 'out') },
    before: ivAt('seal'),
  },
  {
    sel: '.bay',
    title: 'Break the seal',
    text: 'The catheter sticks to the needle a little. Free it now, so it slides off smoothly later. Drag right '
      + 'until it clicks, about a millimetre, then drag back.',
    goal: { label: 'Slide it off a little and back', done: ivDone('seal') },
    before: ivAt('seal', 'seal', { pack: 'out', packT: 1, lift: 1 }),
  },
  {
    sel: '.bay',
    title: 'Line up',
    text: 'Turn the needle with <b>Q</b> and <b>E</b> until it points straight up the vein. The blue strip under '
      + 'the section shows the vein from above.',
    touch: 'Turn the needle with <b>◀</b> and <b>▶</b> until it points straight up the vein. The blue strip '
      + 'under the section shows the vein from above.',
    goal: { label: 'Point it along the vein', done: ivDid('align', (A) => A.done.has('align') && Math.abs(A.needle.yaw) <= 2) },
    before: ivAt('align', 'anchor'),
  },
  {
    sel: '.bay',
    title: 'Insert',
    text: 'Hold <b>Space</b> to pull the skin tight, so the vein cannot roll. Right-drag to set the angle, 15 to '
      + '30°. Then left-drag up, slowly, to push the needle in. Stop when blood shows: the <b>flash</b>.',
    touch: 'Hold <b>Hold</b> to pull the skin tight, so the vein cannot roll. Set the angle to 15 to 30° with '
      + '<b>▲</b> and <b>▼</b>. Then drag up, slowly, to push the needle in. Stop when blood shows: the '
      + '<b>flash</b>.',
    goal: { label: 'Go in until you see the flash', done: ivDone('insert') },
    before: ivAt('anchor', 'insert'),
  },
  {
    sel: '.bay',
    title: 'Lower the needle',
    text: 'Only the tip of the needle is in the vein. Lower it to 15° or less, so it does not go out the back. '
      + 'Then push in a millimetre or two more. Now the catheter is in the vein too.',
    goal: { label: 'Lower it, then go in a little more', done: ivDone('flash') },
    before: ivAt('flash'),
  },
  {
    sel: '.bay',
    title: 'Thread the catheter',
    text: 'Keep the needle still and roll the mouse wheel up. The soft catheter slides off the needle and up '
      + 'the vein, all the way to its hub.',
    touch: 'Keep the needle still and hold <b>Thread</b>. The soft catheter slides off the needle and up the '
      + 'vein, all the way to its hub.',
    goal: { label: 'Thread it to the hub', done: ivDone('thread') },
    before: ivAt('thread'),
  },
  {
    sel: '.bay',
    title: 'Take the needle out',
    text: 'Drag down to pull the <b>light grey grip</b> straight back. The dark grey piece stays until the end, '
      + 'then clicks shut over the needle’s point.',
    goal: { label: 'Pull the grip until it clicks', done: ivDid('withdraw', (A) => A.needle.shielded) },
    before: ivAt('withdraw'),
  },
  {
    sel: '.bay',
    title: 'Into the sharps box',
    text: 'A used needle goes straight in the sharps box. Never put it down. Drag it over the hole and let go.',
    goal: { label: 'Drop the needle in the box', done: ivDone('withdraw') },
    before: async () => { await VI().carryTo('withdraw'); VI().IV.withdrawNeedle(VA(), 99); VI().refresh(); },
  },
  {
    sel: '.bay',
    title: 'Clamp, then tourniquet',
    text: 'Click the blue clamp to close it, so no blood runs out. Then click the tourniquet to take it off. '
      + 'Leaving it on is a common mistake.',
    goal: { label: 'Close the clamp and take the tourniquet off', done: ivDone('clamp1', 'tqoff') },
    before: ivAt('clamp1', 'tqoff'),
  },
  {
    sel: '.bay',
    title: 'Dressing',
    text: 'Pick the clear dressing and click the site. Its window must cover where the catheter goes in. Then '
      + 'click each edge to press it down.',
    goal: { label: 'Put it on and press all four edges', done: ivDone('dressing') },
    before: ivAt('dressing'),
  },
  {
    sel: '.bay',
    title: 'Get the flush ready',
    text: 'Pick the flush. Drag along the sleeve to tear it, drag the syringe out, then drag the white cap off. '
      + 'Do this first, so the line is open for as short a time as possible.',
    goal: { label: 'Open the syringe and take its cap off', done: ivDid('portcap', () => VI().prep().flush === 'ready') },
    before: ivAt('portcap', 'syringe'),
  },
  {
    sel: '.bay',
    title: 'Put it on',
    text: 'Click the cap on the end of the line to take it off. Click the open port to put the syringe on, then '
      + 'press <b>E</b> to twist it tight. Open the clamp.',
    touch: 'Tap the cap on the end of the line to take it off. Tap the open port to put the syringe on, then '
      + 'hold <b>▶</b> to twist it tight. Open the clamp.',
    goal: { label: 'Attach the syringe and open the clamp', done: ivDone('portcap', 'clamp2') },
    before: async () => { await VI().carryTo('portcap', 'clamp2', { flush: 'ready', flushT: 1, flushLift: 1, capOff: 1 }); VI().setTool('syringe'); },
  },
  {
    sel: '.bay',
    title: 'Flush',
    text: 'Roll the wheel <b>down</b> to pull the plunger back. Blood in the syringe shows the catheter is in the '
      + 'vein. Then roll it <b>up</b>, steadily, to push all 5 mL. Swelling means it is not in the vein: stop.',
    touch: 'Hold <b>Pull</b> to draw the plunger back. Blood in the syringe shows the catheter is in the vein. '
      + 'Then hold <b>Push</b> to push all 5 mL. Swelling means it is not in the vein: stop.',
    goal: { label: 'Pull back for blood, then push 5 mL', done: ivDone('flush') },
    before: ivAt('flush'),
  },
  {
    sel: '.bay',
    title: 'Clamp and cap',
    text: 'Close the clamp first, then twist the syringe off with <b>Q</b>. Pick the cap, click the port, and '
      + 'twist it on with <b>E</b>.',
    touch: 'Close the clamp first, then twist the syringe off with <b>◀</b>. Pick the cap, tap the port, and '
      + 'twist it on with <b>▶</b>.',
    goal: { label: 'Cap the port', done: ivDid('clamp3', (A) => A.done.has('cap')) },
    before: ivAt('clamp3', 'cap'),
  },
  {
    sel: '.ivd-card',
    title: 'How it went',
    text: 'Every attempt ends with a score and a list of what to fix. Critical mistakes fail it, whatever the '
      + 'score.',
    before: async () => { if (!VA()?.finished || !$('ivDebrief')?.classList.contains('show')) { await VI().carryTo('cap'); VI().finishUp(); } },
  },
];
export const IV_END = {
  title: 'That is a whole IV',
  text: 'Try it again in Practice, then on the hand, where the veins are smaller and roll. When it feels easy, '
    + 'take an Assessment.',
};

// ---------------------------------------------------------------- MAMMOGRAPHY
export const MAMMO_STEPS = [
  {
    sel: '.bay',
    title: 'The upright unit',
    text: 'The tube is at the top. The breast rests on the receptor, and the clear paddle presses down on it. '
      + 'The patient stands facing the machine.',
  },
  {
    sel: '.grp:has(#mmComp)',
    title: 'Compression',
    phone: '3d',
    text: 'Lower the paddle and watch the numbers. The breast gets thinner, and the dose (<b>AGD</b>) drops. '
      + 'The image also gets sharper, with less scatter. It is uncomfortable, so explain why it helps.',
    goal: {
      label: 'Lower the paddle to about 40 mm',
      done: () => S().mammo.comp < 0.75,
    },
  },
  {
    sel: ['.grp:has(#mmTfSeg)', '#mmExposeRow'],
    title: 'Target, filter and kV',
    text: 'Mammography uses a low kV, from 24 to 34. That is what separates gland from fat. Raise it and the '
      + 'contrast drops. <b>Mo/Mo</b> suits most breasts. <b>W/Rh</b> suits a thick or dense one.',
    goal: {
      label: 'Choose another target / filter',
      arm: () => S().mammo.tf,
      done: (a) => S().mammo.tf !== a,
    },
  },
  {
    sel: ['.grp:has(#mmAecSeg)', '#mmExposeRow'],
    title: 'AEC and exposure',
    text: 'AEC measures the beam behind the breast and picks the mAs for you. Press EXPOSE and the image '
      + 'appears above the button. Without compression, it needs far more mAs.',
    goal: {
      label: 'Take an exposure',
      done: () => /^Exposed/.test($('mmStatus')?.textContent || ''),
    },
  },
  {
    sel: ['.grp:has(#mmPhSeg)', '#mmExposeRow'],
    title: 'Breast density',
    text: 'A dense breast has more gland and less fat. It needs more mAs and more dose, and it is harder to '
      + 'see through. The QC slab is a test object for checking the machine.',
    goal: {
      label: 'Load the dense breast',
      done: () => S().mammo.phantom === 'breastdense',
    },
  },
  {
    sel: ['.grp:has(#mmCaseSeg)', '#mmExposeRow'],
    title: 'Read a case you have not seen',
    text: 'Each case hides its own findings, and some are normal. Expose, study the image, and decide. Then '
      + 'press <b>reveal</b> to check your answer.',
    goal: {
      label: 'Choose a case from A to E',
      done: () => S().mammo.caseId !== 'demo',
    },
  },
  {
    sel: '.grp:has(#mmViewSeg)',
    title: 'CC, MLO and magnification',
    phone: '3d',
    text: '<ul><li><b>CC</b>: presses from top to bottom.</li><li><b>MLO</b>: the machine tilts to match the '
      + 'chest muscle.</li><li><b>MAG</b>: a closer view of a small area, at a higher dose.</li></ul>A '
      + 'screening exam uses CC and MLO.',
    goal: {
      label: 'Choose MLO',
      done: () => S().mammo.view === 'mlo',
    },
  },
  {
    sel: ['.grp:has(#mmPull)', '#mmExposeRow'],
    title: 'Positioning',
    phone: '3d',
    text: 'Good positioning gets as much tissue as possible onto the image. Use the sliders, then expose. The '
      + 'image is graded on how much chest muscle shows and whether the nipple is in profile. The yellow '
      + 'line is what it measured.',
    goal: {
      label: 'Expose the MLO and read its grade',
      done: () => !!(S().mammo.evals && S().mammo.evals.mlo),
    },
    before: () => { if (S().mammo.view !== 'mlo') $('mmViewSeg')?.querySelector('[data-view="mlo"]')?.click(); },
  },
  {
    sel: '#mmExposeRow',
    title: 'Expose, then read',
    text: 'Each press is one exposure, and one dose. To look for tiny specks, open the Image view in <b>View '
      + 'options</b>. It shows the image at full size.',
  },
];

// ---------------------------------------------------------------- ULTRASOUND
export const US_STEPS = [
  {
    sel: '.bay',
    title: 'The probe',
    text: 'Ultrasound uses sound, not radiation. The probe sends out a pulse and listens for echoes. Every '
      + 'line in the image is made from them. <b>Drag the probe in the room</b> to slide it over the skin.',
  },
  {
    sel: '.grp:has(#usPx)',
    title: 'Turn and rock the probe',
    phone: '3d',
    text: '<b>Rotate</b> turns the slice from across the body to along it. <b>Rock</b> angles the beam, so '
      + 'you can look under a rib. The fan in the room is the same slice you see on the monitor.',
    goal: {
      label: 'Rotate past 45°',
      done: () => S().us.rot >= 45,
    },
  },
  {
    sel: '.grp:has(#usFreq)',
    title: 'Frequency',
    text: '<ul><li><b>High</b>: finer detail, but it does not reach as deep.</li><li><b>Low</b>: reaches '
      + 'deeper, with less detail.</li></ul>Raise it and watch the bottom of the image fade.',
    goal: {
      label: 'Raise the frequency to 8 MHz or more',
      done: () => S().us.freq >= 8,
    },
  },
  {
    sel: '.grp:has(#usDepth)',
    title: 'Depth, focus and gain',
    text: '<b>Depth</b> sets how far down you see. A deeper image updates more slowly. <b>Focus</b> is where '
      + 'the beam is sharpest, so put it at the part you want. <b>Gain</b> only makes the image brighter.',
    goal: {
      label: 'Set the depth past 18 cm and watch the fps',
      done: () => S().us.depth >= 18,
    },
  },
  {
    sel: '.grp:has(#usTgc0)',
    title: 'TGC',
    text: 'Each slider sets the brightness at one depth. Move one and a bright or dark band appears. Even '
      + 'brightness from top to bottom is the goal. Press <b>centre the TGC</b> to reset them.',
    goal: {
      // the goal carries its own memory: it has to SEE the column mis-set before a
      // centred one counts. Watching for the "TGC centred" status instead does not work —
      // the live sweep overwrites that line with the frame rate a few milliseconds later.
      label: 'Move a slider, then centre them all again',
      arm: () => ({ mis: false }),
      done: (a) => {
        if (S().us.tgcBands.some((b) => b !== 0)) { a.mis = true; return false; }
        return !!a.mis;
      },
    },
  },
  {
    sel: '.grp:has(#usDispSeg)',
    title: 'M-mode',
    text: 'M-mode shows one line of the image over time, so you can watch the heart move. Press <b>seat the '
      + 'probe on the heart</b>, then choose M-mode. Each gridline is one second.',
    goal: {
      label: 'Seat the probe on the heart, then choose M-mode',
      done: () => S().us.disp === 'm' && S().us.rot >= 80 && S().us.tilt >= 15,
    },
  },
  {
    sel: '.grp:has(#usHr)',
    title: 'Heart rate and breath hold',
    text: 'Breath hold stops the breathing, but the heart keeps beating. Use it for a steadier image. Change '
      + 'the heart rate and watch the beats move closer together or further apart.',
    goal: {
      label: 'Change the heart rate by 20 or more',
      arm: () => S().us.hr,
      done: (a) => Math.abs(S().us.hr - a) >= 20,
    },
  },
  {
    sel: '.grp:has(#usDop)',
    title: 'Colour Doppler',
    text: 'Colour shows moving blood. Red moves toward the probe and blue moves away. Blood that crosses the '
      + 'beam at 90° shows no colour, so rock the probe until it does.',
    goal: {
      label: 'Turn the colour box on',
      done: () => S().us.dop === true,
    },
  },
  {
    sel: '.grp:has(#usPrf)',
    title: 'Colour scale and aliasing',
    text: 'The scale is the fastest flow the colour can show. Set it too low and fast blood flips to the '
      + 'wrong colour. That is <b>aliasing</b>. Keep the colour box small too, because a big one slows the '
      + 'image.',
    goal: {
      label: 'Lower the scale to 1.5 kHz or less',
      done: () => S().us.prf <= 1500,
    },
  },
  {
    sel: '#usDispSeg',
    title: 'Spectral Doppler: what the gate hears',
    text: 'The probe is now over the aorta. Choose <b>PW Doppler</b>. The gate is the spot where flow is '
      + 'measured, and the graph shows its speed over time. Line the angle cursor up with the vessel, and keep '
      + 'it under 60°.',
    before: () => { $('usAorta')?.click(); document.querySelector('#usDispSeg [data-disp="b"]')?.click(); },
    goal: {
      label: 'Choose PW Doppler',
      done: () => S().us.disp === 'pw',
    },
  },
  {
    sel: '#usScanRow',
    title: 'Freeze, and read',
    text: 'Freeze holds the last image so that you can study it or measure it. To see it larger, open the '
      + 'Image view in <b>View options</b>.',
  },
];

// ---------------------------------------------------------------- DENSITOMETRY
// free scanning, for whoever skipped the choice: the form would stay over the machine
const dxArt = (k = '') => { const s = $('dxArt'); if (s && s.value !== k) { s.value = k; s.dispatchEvent(new Event('change', { bubbles: true })); } };
// a scan of (region) that is finished: while one is running the region cannot be changed
const dxDone = (region, ok = () => true) => { const D = window.__dxa?.(), sc = D?.scan; return !!sc?.rois && !D.isScanning() && region.test(sc.region || '') && ok(sc); };
const dxFree = (region) => () => {
  if (window.__dxa?.().isScanning()) window.__dxa().abortScan();      // (Next, pressed over a scan)
  const E = window.__dxaExam?.(); if ($('dxModal')?.classList.contains('show') || E?.X) E?.act('free');
  dxArt();
  if (region && !document.querySelector(`#dxRegionSeg .on[data-region^="${region}"]`)) document.querySelector(`#dxRegionSeg [data-region^="${region}"]`)?.click();
};
// on a phone the room is a strip over the controls: the camera close enough to see the cross and the marks
const dxNear = (region, rad, z) => () => {
  dxFree(region)(); if (document.body.classList.contains('mobile')) setTimeout(() => window.__orbit?.(null, null, rad, [0, 8, z]), 60);
};
// the study in hand, and as many scans of the site as a step needs: whatever was skipped is done here
const DX = () => window.__dxa(), dxStudy = () => DX()?.shown?.(), dxLines = () => dxStudy()?.sc.undo?.length || 0;
const dxScans = (region, n = 1) => async () => {
  const wait = (ms) => new Promise((r) => { setTimeout(r, ms); }), until = async (f) => { for (let i = 0; i < 150 && !f(); i++) await wait(100); };
  dxFree()();
  if (DX().D.region !== region) { await DX().useRegion(region); await wait(300); }
  const mine = () => (DX().D.history || []).filter((h) => !h.prior && h.region === region && !h.art?.length);
  if (n > 1 && mine().length === 1 && !mine()[0].sc.undo?.length) {        // (the first one's lines, placed by hand)
    const e = mine()[0], Z = e.sc.zones; if (Z?.cuts?.length > 3) { Z.cuts[2] += 5; Z.x0 -= 3; DX().edited(e.sc); if (dxStudy() === e) DX().regenerate(); }
  }
  for (let k = mine().length; k < n; k++) {
    const D = DX().D, was = D.scanSpeed; D.scanSpeed = 30; DX().parkAtLandmark(); if (k) D.headZ += 0.5;
    $('dxScan')?.click(); await until(() => mine().length > k); D.scanSpeed = was;
  }
  if (dxStudy()?.art?.length) DX().D.view = mine()[0];            // (a later step's screws are not this one's)
  dxPress('#contentSeg [data-c="image"]'); if (n > 1) dxPress('#dxEdPrevSeg [data-a="prev"]');
};
const dxPress = (q) => { const b = document.querySelector(q); if (b && !b.classList.contains('on')) b.click(); };
// a spine with screws in it, scanned
const dxScrews = () => dxStudy()?.region === 'spine' && !!dxStudy().art?.includes('rods');
const dxRods = async () => {
  dxFree('spine')(); const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
  if (!dxScrews()) { const D = DX().D, was = D.scanSpeed; await wait(300); for (let i = 0; i < 200 && $('dxScan').disabled; i++) await wait(100); dxArt('rods'); D.scanSpeed = 30; DX().parkAtLandmark(); $('dxScan')?.click(); for (let i = 0; i < 150 && !dxScrews(); i++) await wait(100); D.scanSpeed = was; }
  dxPress('#contentSeg [data-c="image"]');
};
export const DXA_STEPS = [
  {
    sel: '.bay',                     // (the intro over it is lit as a modal while it is open)
    title: 'Three ways in',
    text: '<ul><li><b>Generate a patient</b>: the whole exam, from interview to report.</li><li><b>Precision '
      + 'assessment</b>: measures how steady your own work is.</li><li><b>Free scanning</b>: just the '
      + 'machine.</li></ul>Choose free scanning for now.',
    before: async () => { if (!$('dxModal')?.classList.contains('show')) window.__dxaExam?.().act('intro'); },
    goal: {
      label: 'Choose Free scanning',
      done: () => !$('dxModal')?.classList.contains('show') && !window.__dxaExam?.().X,
    },
  },
  {
    sel: '.bay',
    title: 'Why two energies?',
    text: 'With one x-ray energy, a thin bone under a lot of fat can look like a dense bone. DXA uses two. '
      + 'Bone and soft tissue react to them differently, so the machine can tell them apart.',
    before: dxFree(),
  },
  {
    sel: ['.grp:has(#dxRegionSeg)', '#dxScanRow'],
    title: 'Run a scan',
    text: 'Pick a region: the spine, a hip or a forearm. The arm moves there by itself. Press <b>SCAN</b> and '
      + 'watch the image build up line by line. Fast-forward makes it quicker.',
    goal: {
      label: 'Press SCAN and let it finish',
      done: () => dxDone(/./),
    },
    before: dxFree(),
  },
  {
    sel: ['.grp:has(#dxPad)', '#dxScanRow'],
    title: 'Line up the laser',
    view: '3d',
    text: 'The scan starts at the red cross. The marks show the points to feel for: the <b>iliac crests</b> and '
      + 'the <b>ASIS</b>. For the spine, put the cross on the midline, an inch above the ASIS. Up and down '
      + 'move the arm. Left and right move only the laser.',
    before: dxNear(null, 105, -8),
  },
  {
    sel: '#dxTable',
    title: 'Reading the numbers',
    text: '<b>BMC</b> is the bone mineral in a zone, in grams. <b>AREA</b> is the area of the bone in it. '
      + '<b>BMD</b> is one divided by the other. On the image, green is what is counted: the bone in the zones, '
      + 'and nothing round it.',
    before: dxFree(),
  },
  {
    sel: '#dxEdit',
    title: 'Adjust the zones',
    view: 'image',
    text: 'The scanner finds the discs and draws the zones. Check them: each line belongs in a disc space. Drag '
      + 'a line to move it, and the numbers follow. The sides change nothing unless they cut into the green. For '
      + 'a hip, move the neck box and the bottom line.',
    goal: { label: 'Drag one of the lines', arm: dxLines, done: (a) => dxLines() > a },
    before: dxScans('spine'),
  },
  {
    sel: '#dxEdit',
    title: 'Paint what counts',
    view: 'image',
    text: '<b>Exclude</b> paints out what is not this bone, such as a rib or a clip. <b>Include</b> adds bone the '
      + 'scanner missed. <b>Erase</b> takes it back. Paint as little as you can: it is hard to repeat next '
      + 'time.',
    goal: { label: 'Paint inside a zone', done: () => !!dxStudy()?.sc.paint?.some(Boolean) },
    before: dxScans('spine'),
  },
  {
    sel: '#dxEdit',
    title: 'Draw round it',
    view: 'image',
    text: 'For a larger area, choose <b>Polygon</b>. Click points round it, then click the first point again. '
      + 'Everything inside is painted. Backspace takes back a point, and Escape drops them all.',
    goal: { label: 'Draw a polygon and close it', arm: dxLines, done: (a) => dxLines() > a && window.__dxaEdit?.().E.shape === 'poly' },
    before: dxScans('spine'),
  },
  {
    sel: ['#dxEdit', '.grp:has(#dxRegen)'],
    title: 'Regenerate the report',
    view: 'image',
    text: '<b>Auto-detect zones</b> puts the scanner’s own zones back. <b>Regenerate Report</b> writes a new '
      + 'report from the zones as you left them.',
    goal: { label: 'Press Regenerate Report', arm: () => +(dxStudy()?.analyzed || 0), done: (a) => +(dxStudy()?.analyzed || 0) > a },
    before: dxScans('spine'),
  },
  {
    sel: '#dxEdit',
    title: 'Match the last scan',
    view: 'image',
    text: 'This is a second scan of the same spine, with the first beside it. They compare only if the zones '
      + 'match: each within 3 pixels in length and 5 % in area. <b>Copy previous zones</b> lays the old zones on '
      + 'the new scan.',
    goal: { label: 'Press Copy previous zones', arm: dxLines, done: (a) => dxLines() > a && !!DX().previousOf(dxStudy()) },
    before: dxScans('spine', 2),
  },
  {
    sel: '#dxEdit',
    title: 'Something cut off?',
    view: 'image',
    text: 'If the scan misses part of the bone, a red note says which side. <b>Rescan</b> takes you back to the '
      + 'table. Move the laser and scan again: the new scan replaces the old one.',
    before: dxScans('spine'),
  },
  {
    sel: ['.grp:has(#dxArt)', '#dxScanRow'],
    title: 'Metal reads as bone',
    text: 'Metal, cement and calcium stop x-rays as bone does, so the BMD comes out far too high. A belt or a '
      + 'piercing comes off, and the scan is made again. Screws cannot. Choose <b>Rods and screws</b> and scan.',
    goal: { label: 'Choose Rods and screws, then press SCAN', done: dxScrews },
    before: dxFree('spine'),
  },
  {
    sel: '#dxEdit',
    title: 'Leave a vertebra out',
    view: 'image',
    text: 'The screws make L4 useless, so untick it in the table. The result is now L1–L3, against its own '
      + 'reference. Do the same for a crushed or arthritic vertebra. With only one left, there is no diagnosis: '
      + 'use another site.',
    goal: { label: 'Untick L4', done: () => dxScrews() && !!dxStudy().sc.out?.includes('L4') },
    before: dxRods,
  },
  {
    sel: '.grp:has(#dxAge)',
    title: 'T-score and Z-score',
    text: '<ul><li><b>T-score</b>: compared with a healthy young adult.</li><li><b>Z-score</b>: compared with '
      + 'people of the same age.</li></ul>Change the age. The Z-score moves, but the T-score does not.',
    goal: {
      label: 'Change the age by 15 years or more',
      arm: () => S().dxa.age,
      done: (a) => Math.abs(S().dxa.age - a) >= 15,
    },
    before: dxFree(),
  },
  {
    sel: ['.grp:has(#dxLoss)', '#dxScanRow'],
    title: 'Bone loss',
    text: 'This removes mineral from the bones. Raise it, scan again, and watch the T-score fall. At about 30 '
      + '% loss the spine reads as osteopenia. At 40 % it reads as osteoporosis.',
    goal: {
      label: 'Set the loss past 25 % and scan again',
      done: () => S().dxa.loss >= 0.25 && dxDone(/./, (sc) => sc.loss >= 0.25),
    },
    before: dxFree('spine'),
  },
  {
    sel: ['.grp:has(#dxLeg)', '#dxScanRow'],
    title: 'The foot brace',
    view: '3d',
    text: 'For a hip scan, the brace turns the leg in by 15–25°. That lays the neck of the femur flat. With '
      + 'the leg straight, the bone looks denser than it is. Use the same position at every visit.',
    goal: {
      label: 'Set the leg below 10° and scan the hip',
      done: () => S().dxa.legRot < 10 && dxDone(/hip/),
    },
    before: dxNear('hip', 150, -45),
  },
  {
    sel: ['.grp:has(#dxRegionSeg)', '#dxScanRow'],
    title: 'The forearm',
    view: '3d',
    text: 'Scan the forearm when the hips and spine cannot be used. Use the arm the patient does not write '
      + 'with. The result is read a third of the way up the radius, so measure the length of the forearm '
      + 'correctly.',
    goal: {
      label: 'Choose a forearm and scan it',
      done: () => dxDone(/forearm/i),
    },
    before: dxFree(),
  },
  {
    sel: '#dxExam',
    title: 'The exam',
    view: '3d',
    text: 'Start a patient and ask the questions on the form. Some answers mean the scan has to wait, such as '
      + 'pregnancy or a recent barium study. Others change which part you scan, or which vertebra you leave '
      + 'out. Then follow the checklist: it starts with a look for metal.',
    goal: {
      label: 'Press Start a patient, then Generate a patient',
      done: () => window.__dxaExam?.().X?.kind === 'exam',
    },
  },
  {
    sel: '#dxSerial',
    title: 'Has it really changed?',
    text: 'Two scans are never exactly the same. A change only counts if it is bigger than your <b>least '
      + 'significant change</b>. The precision assessment works that out for you. This table then uses it '
      + 'to judge every follow-up.',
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
    text: 'The white ring is a very strong magnet, and it is never off. It can pull steel across the room. '
      + 'The chirp you hear is the pump that keeps it cold. Drag to look around, and scroll to zoom.',
    before: () => { MR().practice(); return MR().bring('ids'); },
  },
  {
    sel: ['#mrSteps', '#mrZone'],
    title: 'Six steps, four zones',
    text: 'The track shows where you are in the exam. The tag at the top shows the safety '
      + 'zone.<ul><li><b>I</b>: open to anyone</li><li><b>II</b>: patients are '
      + 'questioned</li><li><b>III</b>: screened people only</li><li><b>IV</b>: the magnet room</li></ul>',
  },
  {
    sel: '#mrBody .grp:has([data-act=exam])',
    title: 'The examination',
    text: 'Pick the body part. It decides the coil, the position and the list of scans. This tutorial uses '
      + 'the plain brain.',
  },
  {
    sel: '#mrBody .grp:has([data-act=b0])',
    title: 'Field strength',
    text: '<b>3 T</b> gives about twice the signal of 1.5 T, so the images can be sharper or quicker. It also '
      + 'heats the patient more, and metal spoils more of the image. Some implants are only safe at 1.5 T.',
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
    text: 'Read the request. Check the name and the number against the wristband. If both match, call the '
      + 'patient in.',
    before: () => { MR().practice(); return MR().bring('ids'); },
    goal: {
      label: 'Tick the check, then call the patient in',
      done: () => mrPast('request'),
    },
  },
  {
    sel: '#mrBody .grp:has(.mrq)',
    title: 'The safety form',
    text: 'Every <b>yes</b> has to be sorted out before the scan. This patient has two. Steel in an eye can '
      + 'move and blind it, so it needs an x-ray first. A foil patch can burn the skin, so it comes off. '
      + 'Click each yes and choose what to do.',
    before: () => { MR().practice(); return MR().bring('form'); },
    goal: {
      label: 'Sort out both answers',
      done: () => MX().pt.form.every((f) => !f.yes || MX().res[f.id]?.ok),
    },
  },
  {
    sel: ['#mrBody .grp:has([data-act=sign])', '#mrBody .mrnext[data-at=screen]'],
    title: 'Weight, and both signatures',
    leaves: true,
    text: 'The scanner uses the measured weight to limit heating. You and the patient '
      + 'both sign.',
    before: mrDo('sign'),
    goal: {
      label: 'Sign, then go to the changing room',
      done: () => mrPast('screen'),
    },
  },
  {
    sel: '#mrBody .grp:has([data-act=gown])',
    title: 'Nothing metal comes along',
    text: 'The patient changes into a gown, because some clothes have metal thread. Phones, keys, cards and '
      + 'shoes go in the locker. The magnet can pull them or ruin them.',
    before: mrDo('dress'),
    goal: {
      label: 'Put on the gown and empty all four pockets',
      done: () => mrPast('prep') || (MX().prep.gown && document.querySelectorAll('#mrBody [data-act=pocket].done').length === 4),
    },
  },
  {
    sel: '#mrBody .grp:has([data-act=told])',
    title: 'Tell them what is coming',
    text: 'The scan is loud, narrow and long. Tell the patient what to expect and how to call for help. It is '
      + 'easier to keep still when you know what is coming.',
    before: mrDo('told'),
    goal: { label: 'Explain the scan', done: () => MX().prep.told },
  },
  {
    sel: '#mrBody .grp:has(.mrgate)',
    title: 'The metal detector',
    text: 'The posts by the door pick up metal that a magnet pulls. If they sound, find the item, take it '
      + 'off, and walk through again. This does not replace the form.',
    before: mrDo('gate'),
    goal: { label: 'Get the detector to show CLEAR', done: () => MX().prep.gate === 'ok' },
  },
  {
    sel: ['#mrBody .grp:has([data-act=chair])', '#mrBody .mrnext[data-at=prep]'],
    title: 'What may cross the door',
    leaves: true,
    text: 'Check the label on all equipment.<ul><li><b>MR Safe</b>: can go in.</li><li><b>MR Conditional</b>: '
      + 'safe if you follow its label.</li><li><b>MR Unsafe</b>: never goes in.</li></ul>An ordinary steel '
      + 'wheelchair is unsafe.',
    before: mrDo('way'),
    goal: { label: 'Choose a safe way in, then go into the magnet room', done: () => mrPast('prep') },
  },
  {
    sel: ['#mrBody .grp:has([data-act=dir])', '#mrBody .grp:has([data-act=coil])', '.bay'],
    title: 'Direction and coil',
    text: 'The <b>coil</b> picks up the signal, so it has to be close to the part. For the brain, the patient '
      + 'goes in head first with the head coil on. Plug it in and keep the cable straight. A looped cable '
      + 'can burn.',
    before: mrDo('coil'),
    goal: {
      label: 'Choose head first, put the head coil on, and plug it in',
      done: () => mrPast('position') || (MX().pos.dir === 'HFS' && MX().pos.coil === 'head' && MX().pos.plug),
    },
  },
  {
    sel: ['#mrBody .grp:has([data-act=ear])', '#mrBody .grp:has([data-act=arms])', '#mrBody .mrnext[data-at=position]', '.bay'],
    title: 'Ears, alarm ball and padding',
    leaves: true,
    text: '<ul><li>Give ear plugs <b>and</b> headphones. The scan is very loud.</li><li>Put the <b>alarm '
      + 'ball</b> in the patient\'s hand.</li><li>Keep the arms at the sides, and put pads between skin and '
      + 'skin. Touching skin can burn.</li></ul>',
    before: mrDo('comfort'),
    goal: { label: 'Finish the list, then go to the landmark', done: () => mrPast('position') },
  },
  {
    sel: ['#mrBody .grp:has(.mrmark)', '#mrBody .grp:has(.mrtable)', '.bay'],
    title: 'Table up, laser on',
    text: 'The part has to sit at the exact centre of the magnet. The laser helps you find it. Ask the '
      + 'patient to close their eyes. For the head, aim at the <b>glabella</b>, the spot between the '
      + 'eyebrows.',
    before: mrDo('laser'),
    goal: {
      label: 'Hold Up until the table stops, then turn the laser on',
      done: () => mrPast('landmark') || (MX().tab.y > -17.6 && (MX().laser || MX().lm.set)),
    },
  },
  {
    sel: ['#mrBody .grp:has(.mrtable)', '#mrBody .grp:has([data-act=set])', '.bay'],
    title: 'The laser on the mark',
    text: 'Hold <b>In</b> and watch the red line move over the head. The readout shows how far is left. Use '
      + 'the 1 mm keys at the end, then press <b>Set</b>. If you stop in the wrong place, press Clear and '
      + 'try again.',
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
    text: 'Press <b>ISO</b> to move the patient to the centre of the magnet. Then leave the room and close '
      + 'the door. An open door lets radio noise in, which draws bright lines on the images.',
    before: mrDo('iso'),
    goal: { label: 'Press ISO, close the door, then go to the console', done: () => mrPast('landmark') },
  },
  {
    sel: '#mrBody .grp:has(.mrprog)',
    title: 'The program',
    text: 'This is the list of scans, with the time each one takes. The <b>localizer</b> always comes first. '
      + 'It takes a few quick pictures to plan the others on.',
    before: mrOpen('loc', 'loc'),
  },
  {
    sel: ['#mrCon .grp:has(#mrName)', '#mrStart'],
    title: 'Run the localizer',
    text: 'Press Start. The left square is the raw data coming in, called <b>k-space</b>. The right one is '
      + 'the image made from it. <b>Speed</b> makes it faster, and <b>Skip to the images</b> jumps to the '
      + 'end.',
    before: mrOpen('loc', 'loc'),
    goal: { label: 'Run the localizer, or skip to the images', done: () => mrDone('loc') },
  },
  {
    sel: '#mrDesk .mrd-views',
    title: 'Plan the slices',
    text: 'The yellow lines are the slices. The head is a little crooked, so they do not fit yet. Drag inside '
      + 'to move them, or drag a round handle to turn them. Cover the whole brain, square to its middle '
      + 'line.',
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
    text: '<b>Auto align</b> turns the slices to fit the brain. Always check the result. <b>Tra, Sag, Cor</b> '
      + 'change the direction, and <b>Reset</b> goes back to the start.',
    before: mrOpen('t2', 't2'),
    goal: { label: 'Press Auto align', done: () => mrDone('t2') || mrOff(mrStep('t2')) < 0.5 },
  },
  {
    sel: ['#mrDesk .mrd-cards', '#mrDesk .mrd-line'],
    title: 'Signal, detail and time',
    text: 'You cannot have all three. Thinner slices show more detail but give less signal. More averages '
      + 'bring the signal back but take longer. Make the slices thinner and watch <b>Rel. SNR</b>.',
    before: mrOpen('t2', 't2'),
    goal: {
      label: 'Change the slice thickness',
      arm: () => mrStep('t2').p.thk,
      done: (a) => mrDone('t2') || mrStep('t2').p.thk !== a,
    },
  },
  {
    sel: ['#mrDesk .mrd-cards', '#mrDesk .mrd-line'],
    title: 'TR and TE make the contrast',
    text: '<ul><li><b>T1</b>: short TR, short TE. Fat is bright and fluid is dark.</li><li><b>T2</b>: long '
      + 'TR, long TE. Fluid is bright.</li></ul>Some values are not possible. Type <b>5</b> for TE and see '
      + 'what the scanner offers.',
    before: mrOpen('t2', 't2'),
    goal: {
      label: 'Set TE to 5, then pick one of the changes offered',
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
    text: '<b>SAR</b> is how much the scan heats the patient. <b>Stimulation</b> is how close it is to making '
      + 'nerves twitch. If either is over its limit, the scan will not start.',
    before: mrOpen('t2', 't2', 'console', true),
  },
  {
    sel: '#mrCon .grp:has(#mrListen)',
    title: 'What the patient hears',
    text: 'Each type of scan has its own knocking sound. This plays the sound of the one you are about to '
      + 'run. Listen from the control room, beside the magnet, or inside it.',
    before: mrOpen('t2', 't2', 'console', true),
    goal: {
      label: 'Choose another place to listen',
      arm: () => MX().listen || 'control',
      done: (a) => (MX().listen || 'control') !== a,
    },
  },
  {
    sel: ['#mrCon .grp:has(#mrName)', '#mrStart'],
    title: 'Measure the T2',
    text: 'Press Start and watch it for a few seconds. The middle of k-space holds the contrast, and the '
      + 'edges hold the fine detail. All the slices are measured together, so any movement spoils them all.',
    before: mrOpen('t2', 't2', 'console', true),
    goal: { label: 'Run the T2, or skip to its images', done: () => mrDone('t2') },
  },
  {
    sel: '#mrView',
    title: 'Read the T2',
    text: 'Fluid is white, and bone is black. White matter is darker than grey matter. Swelling and most '
      + 'disease hold extra water, so they are bright. Use the wheel to change slice, and drag to change '
      + 'the window.',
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
    text: 'The <b>FLAIR</b> is a T2 with the fluid turned black. You will compare it with the T2, so both '
      + 'need the same slices. Copy them from the T2.',
    before: mrOpen('flair', 'flair'),
    goal: {
      label: 'Copy the slices from t2_tse_tra',
      done: () => mrDone('flair') || JSON.stringify(mrStep('flair').st.c) === JSON.stringify(mrStep('t2').st.c),
    },
  },
  {
    sel: ['#mrCon .grp:has(#mrName)', '#mrStart'],
    title: 'Measure the FLAIR',
    text: 'An extra pulse at the start cancels the signal from fluid. The wait after it is the <b>TI</b>, and '
      + 'it is why FLAIR takes longer than the T2.',
    before: mrOpen('flair', 'flair'),
    goal: { label: 'Run the FLAIR, or skip to its images', done: () => mrDone('flair') },
  },
  {
    sel: '#mrView',
    title: 'Side by side',
    text: 'Both show the same slice. Fluid is white on the T2 and black on the FLAIR. A lesion next to the '
      + 'fluid is much easier to see on the FLAIR.',
    before: mrShow('end', 'flair', 't2'),
    goal: { label: 'Press 2 to show both', done: () => MR().viewer().V.n >= 2 },
  },
  {
    sel: '#mrBody .grp:has(.mrprog)',
    title: 'The rest of the program',
    text: '<ul><li><b>T1 MPRAGE</b>: the whole brain, which can be viewed from any '
      + 'side.</li><li><b>Diffusion</b>: shows a stroke within minutes.</li><li><b>T2*</b>: shows old '
      + 'blood.</li></ul>Run any of them, or go on.',
    before: async () => { await MR().bring('end'); MR().setView('console'); },
  },
  {
    sel: '#mrCon .mremer',
    title: 'When something goes wrong',
    text: '<b>Table out</b> stops the scan and brings the patient out. Treat them <b>outside</b> the magnet '
      + 'room, because rescue equipment is steel. <b>Quench</b> turns the magnet off. Use it only for a '
      + 'fire, or for someone pinned to the magnet.',
    before: mrDo('end'),
  },
  {
    sel: '#mrEnd',
    title: 'End the exam',
    text: 'The patient comes out and gets their things back. The review then shows how well each scan was '
      + 'planned, and anything you missed.',
    before: mrDo('end'),
    goal: { label: 'End the exam', done: () => MX().over },
  },
];
export const MRI_END = {
  title: 'That is a whole MR exam',
  text: 'The spine, the knee and the liver work the same way. Each has its own coil, landmark and list of '
    + 'scans. Try one on your own. The next patient will give different answers on the form.',
};
