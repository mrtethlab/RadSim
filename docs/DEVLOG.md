# RadSim development log

What shipped, why, and how it was checked — newest first. Each entry points at its pull
request, which carries the full detail. (`SUMMARY.md` at the repo root is a separate, local
handoff document and is not committed.)

---

## 2026-12-25

### X-ray: a room, new equipment, and the trunk first in CT and fluoroscopy
- **One room for every set-up** (`core/xrayRoom.js`, `room.js`, `xrayBay.js`): table, wall stand, ceiling tube and stool all stand in it, with a control window, two doors, a bench, a lead-apron rack and a tiled ceiling. The receptor stays where the physics has it and the room is laid round it, so no image changes. Walls hide when the camera is behind them. The X-RAY ON lamps light with the beam. The walls are fetched when the room is first opened.
- **New models after reference pictures**: aluminium rails with a bridge and a white carriage, a five-part column with ribbed hoses, a tube head with a touchscreen in a frame of handles, a thin floating tabletop on a three-tier pedestal, and a brushed wall stand with a lit crown and curved tilt handles behind the bucky. The app's own badge is on the table.
- **The tube's touchscreen** reads the projection, kV, mAs, field, SID and angles, and stays upright when the tube is level. The head stays level on its column at every angle.
- **The free detector lies on the foot end of the table.** Turned, it stands on a foam wedge. For a level beam the patient lies on a pad. The table goes down when the tube needs the height. How the mode works is unchanged.
- **Views.** Each set-up opens on its own view, nearer for a head, a chest or an arm.
- **CT and fluoroscopy open on Chest / abdo / pelvis**, x-ray on the hand. Each room remembers the patient last chosen in it, and x-ray lays its protocol out again when you come back.
- **Contrast in fluoroscopy.** It works; one fault was found. The beam's worker skipped the first place of every vessel and organ, so the kidney's cortex never filled. On the live picture the iodine is faint in the abdomen, where the automatic control goes to about 110 kV; DSA shows it clearly.
- **Tutorials**: the contrast and fluoroscopy ones no longer ask for a patient that is already on the table. The robot that clicks through them (`tools/click_tutorials.mjs`) used to pass when it had checked nothing; it now fails.
- **Found on the way:** a portable chest or a hand chosen right after a pasting study stayed in the study's set-up, because pasting let go of the room too late.
- **The animations** of x-ray, ultrasound and the model editor use the new equipment.
- **Checked:** all 113 projections looked at as they open, and every set-up from several sides, with the tube at 90° to either side, the plate tilted and the SID at its limits; the tube's own view; a phone. The table set-up draws in fewer calls than the CT room (257 against 490). `npm test`: 667 passing, seven new, proved on eight faults put back. All 14 tutorials clicked through on the production build, and the six this touches at phone size.

## 2026-12-24

### CT, the Cannon console: orders, a box that leaves the scout, the mA on the picture, and its own sound — [#118](https://github.com/mrtethlab/RadSim/pull/118)
- **Accession numbers.** The appointment list has a second order for the first patient, and several orders of one patient can be ticked. Scan Details has an Accession No. list for each scan, and its images, raw data and queues are filed under that order. When the exam ends, only the orders that were scanned are marked completed.
- **SureStart put in by hand works.** A helical added after a SureStart started with P, so the monitor said nothing followed it. The scan after a monitor is now always an A (`triggered`, `chain` in `core/ctConsole2.js`). Two more faults in the same flow: the injector never started, because only scans marked CE started it, and New Scan put the helical above the shoulders instead of over the protocol's own range.
- **Planning.** The front scout is on the left and the side one on the right. The box can go past the scout, as far as the couch can travel. The green lines are the Calib-FOV of the scan being planned; past them, dragged or typed, the next size up is used when the button is let go. 500 mm is the end, and the view always has room for it.
- **The mA curve** is drawn on the side scout, over dashed mA lines, instead of in a window.
- **Protocol comments** say what each scan is and where it goes, for every scan of every protocol. The waveform on that tab is gone.
- **The Cannon's scan sound** (`warble` in `audio/ctSounds.js`) is made in the browser, from measurements of a recording: a tone near 2.24 kHz in pulses 102 ms apart, softer and without the hiss. Each CT system has its own default sound, and keeps the one picked for it.
- **The room.** Both systems use the same four couch keys. The Cannon has two more, for table left and right as seen from the feet. CT system and Interface are right under the scan buttons.
- **The tutorial's patient step** says what to press, in order. OK in the list looks off until a line is picked.
- **Found on the way:** the exam's start date was tomorrow's in the evening (it was in UTC).
- **Checked:** the whole home-made SureStart exam in the running app, triggered at 180 HU, with the helical 71 mm past the scout and filed under the second order; green lines read from the picture before, during and after a drag at each size; the Cannon tutorial start to finish on the production build; a phone. `npm test`: 654 passing, nine new, proved on ten faults put back.

### IV: a tutorial, a catheter like the real one, and a faster start; every tutorial clicked through; HOME top left
- **Every tutorial can be finished by hand.** On the scanner consoles the list the first step asks for lay under the tutorial's blur, so no patient could be picked: the whole page is lit there now, and in every tutorial the blur lifts once a step's goal is met, so whatever that brought up can be used. A robot (`tools/click_tutorials.mjs`) then did all 14 tutorials with a real mouse, wheel, keyboard and touch, and never by script. `node tools/click_tutorials.mjs [names] --size 390x844 --url <address>`.
- **What the robot found, now fixed:** controls hidden under a column's sticky header (ultrasound's PW button among them). A bone density scan still running when Next was pressed held the later steps back, and Scan did nothing while the arm was loading (it is greyed until the arm is there). With Live lock on, the cine recorder recorded nothing. Three fluoroscopy steps needed a patient that a skipped step should have chosen. In fluoroscopy, going to the Image view and back put the camera in the base of the C-arm. An IV needle pushed in by small strokes went 9 mm deep without entering the vein, because the vein sprang back between strokes.
- **The page under a tutorial can be scrolled.** The dim sheet took the presses, and a browser counts a sheet with holes in it as whole when it looks for what to scroll, so neither the wheel nor a finger moved the lit column, in any mode. The sheet is only a picture now, and plain rectangles round the lit part stop the presses.
- **On a phone**: CT's pop-ups (the protocol list among them) sat inside the hidden room view and never opened. DXA's and MRI's dialogs and bolus tracking bring the room to the front. CT's window presets are no longer under the Start bar. "Hide text" folds the tutorial's card to its goal and buttons. The IV room's touch buttons keep their places while the needle is in hand ("Thread" coming in moved "Hold" from under the thumb), and a press on a marker's ring always counts: from some angles it fell just beside the swab. ROTOR and EXPOSE are lit and clear of the card in the dose and pasting steps, and the barium step shows the room its tab is in.
- **The IV tutorial**: 20 steps, from the checks to the cap, with its own wording for touch.
- **The catheter is modelled again from photographs** (`ivCath.js`): clear hub, one-piece wings, ribbed dark grey front piece, light grey grip behind it. The grip is what is pulled back; the dark piece goes with it and locks over the point, and that is how it goes into the sharps bin. The animation uses the same model.
- **Hands**: the fingertips are where the cursor is when feeling for the vein, and only fingertips show when the seal is broken.
- **The syringe's plunger follows the mouse wheel.** The sharps bin has no door: the needle is dropped into its opening.
- **The line lies smoothly over fingers.** Each point of the tubing used to drop to its own nearest skin, some on top of a finger and some beside it, which kinked it by the clamp.
- **Loading** (50 Mbps, production build): 5.5 s to 1.9 s, 7.5 MB to 3.8 MB. The room borrows the arm's skin without its 37 MB volume, the lying patient is a cut-down model with only what shows above the blanket (`build_iv_patient.py`), the skin's distance rays use a cell grid (about 50 times faster, same answers), and Start reuses what the setup page has already laid out.
- **HOME is top left in every mode**, beside an open side panel, and the RADSIM tag is gone from the bay.
- **Checked:** all 14 tutorials on the production build at 1440 x 860, and the 11 a phone offers at 390 x 844; IV also at 1280 x 720. The 40 scenes of the IV animation run without an error; the first look found the catheter missing from most of them, because the reset still turned the door that had been removed. `npm test`: 647 passing; the small-stroke and distance-grid tests proved by putting the faults back.

### IV placement: a room, new models, hands that touch, and blood that flows; a loading screen everywhere — [#116](https://github.com/mrtethlab/RadSim/pull/116)

- **A loading screen** (`loading.js`) blurs the app while a room, a patient, a console or an animation loads. The page opens on the menu: it used to show X-ray mode for a moment, because start-up lays that mode out first and only went to the menu at the end.
- **The room** (`ivRoom.js`): the patient on a stretcher in a procedure room, the arm on a board and a pillow, the supplies on a prep table beside it.
- **Every model but the arm is new** (`ivKit.js`, `ivStuff.js`): the catheter and its line, the packs, the swab, the dressing, the tourniquet, the sharps bin. The flush lies in a loose plastic sleeve that was simulated as a film (`core/ivFilm.js`, `tools/bake_iv_film.mjs`), so it creases, tears along its top and falls open.
- **Gloved hands from a scan** (`ivHand.js`, `build_iv_hand.py`): they feel for the vein, scrub, hold the skin taut and break the seal. The fingers are solid and the rest of the hand fades, so the work stays in sight.
- **Nothing passes through the arm.** The skin is a distance field (`core/skinField.js`): the tourniquet, the line, the dressing and the syringe lie on it, the needle's angle stops where the kit would touch it, and the skin dents under a finger, a pad or the tourniquet.
- **The veins** are soft blue-green shadows under the skin that fill with the tourniquet, wander a little and swell at their valves (`ivArm.js`).
- **The flush is 5 mL in a 10 mL syringe**, so there is room to draw back. The blood drawn in is a fluid simulation: a jet that curls, sinks and thins into the saline.
- **The port's cap comes off right before the syringe goes on**, after the dressing.
- **The camera** eases between the arm and the tray, and sees more (52 degrees).
- **Softer sounds** (`ivSound.js`). The tourniquet's middle pitch went from 3.1 to 0.56 kHz and the scrub's from 11 to 0.75 kHz, and neither starts at once any more.
- **The animation** uses the same room, kit, hands and blood, with a new power injector.
- **Found on the way:** the clamp could lie under the cross-section panel at the step that asks for it, so the clamp and cap steps have their own view. On the forearm, everything laid on the skin stepped 2 mm sideways every half centimetre, because the limb's radius was not interpolated. The sleeve cut 0.8 mm into the syringe between two stored frames. The barium drawer showed in IV mode. On a phone, the view buttons covered the needle's angle. Each new attempt left the last one's two skin pictures in the graphics memory.

### Model Editor: every material in its colour, and the patient the right way round — [#115](https://github.com/mrtethlab/RadSim/pull/115)
- **No more magenta.** The editor kept its own table of 29 materials; the models use up to 62 (named vessels, bowel gas and gut lumens, gland, graded bone). The palette, the slice and the 3D preview now read the app's own legend (`BodyMaterials`), so there is no second table to fall behind.
- **The slice was a mirror image of the patient on every model**: upside down for those stored in the house axes (the chest had its spine at the top), left for right for the two stored rolled 180° (chest / abdo / pelvis, head & neck). It is now the axial CT convention: front at the top, the patient's right on the viewer's left.
- **The 3D preview was mirrored too**, and the two rolled models lay face down. It turns the model about its long axis instead of reflecting it.
- **The two rolled models are turned to the house axes as they load into the editor** (`editablePreset`). A copy saved to the session used to be imaged face down in the x-ray room; it now lies as the preset does. `ROLLED_180` moved from `app.js` to `core/orientation.js` so both use the same list.
- **Checked:** in the running editor, all 11 presets, every slice: no unknown voxel in the slices or the 3D mesh. Liver, spleen, heart and spine located in the slice, the preview and the saved subject's phantom, before and after. A rectangle and a brush dab drawn with a real pointer land under it. `npm test`: 459 passing, seven new, proved on four breakages (legend cut at 28, slice bottom-up, rolled models not turned, 3D reflected).

### BMD: a room, a real laser, zones that land on the bone, and the last scan beside this one
- **The report's boxes are on the vertebrae.** The levels are found as a chain of discs and named from the iliac crest (`core/dxaSpine.js`). Checked at 126 laser positions.
- **The hip has two zones**, femoral neck and total hip (`core/dxaFemur.js`). The neck's box is off the femoral head.
- **Zones are adjusted in the Image view** (`dxaEdit.js`): drag a line, paint bone in or out, undo. Auto-detect zones (was Redetect levels), Regenerate Report and Rescan.
- **The previous study lies beside today's**, with a button to copy its zones and a live verdict on whether the two compare: length, area, levels, paint, and how far the leg was turned.
- **Only the vertebra's bone is counted.** A wide box took in ribs, transverse processes and the pelvis; the sides of the box now change nothing unless they cut into the bone. The counted area is green, with a thin line round it, and so is the Include paint.
- **A polygon tool** beside the brush: click points round an area and close it, and everything inside is included, excluded or erased.
- **A vertebra can be left out** of the spine's result. Each level has its own reference; the table says when two neighbours are more than 1.0 T apart, and one vertebra alone gives no diagnosis.
- **Hardware and artifacts** (`core/dxaArtifacts.js`): rods and screws, cement, a compression fracture, arthritis, tablets, barium, a belt buckle, a piercing, coins. Some patients have them, and the exam starts with a check for metal.
- **The iliac crest's mark** is at the height of the bone, in X-ray mode too. It was about 5 cm too high.
- **The level finder** is not fooled by bright things: over 270 scans with each artifact, turned and off the mark, a line was off its disc in 12, down from 66.
- **A densitometry room** (`dxaSuite.js`), and the laser as a thin projected cross (`dxaAim.js`) with the iliac crests, ASIS, trochanter or styloid marked on the patient.
- **The animation** is baked again from the new analysis, with the hip's two zones. "What spoils the number" counted soft tissue as bone, so its T-score did not match the report's; it does now.
- The tutorial has eight new steps. On a phone, the Image and Report views end above the SCAN bar, which used to cover them.
- Thirty faults put in on purpose: three were missed at first, and have tests now. Details in `docs/bmd.md` §7.

### CT and X-ray animations: dual-spectral CT in general, and direct detectors
- **Two energies: DSCT** (`films/ct/dsct.js`, was `gsi.js`) covers every way to get the pair: two scans, two tubes, fast kV switching, a split filter, a two-layer detector, and photon counting. GSI is named as General Electrons' version, in the switching step. The spectra are worked out from the tube and the filters' attenuation (`beams.js`).
- **One detector element** goes on to a photon-counting element (`films/ct/direct.js`): cadmium telluride under the same septa, the charge drawn straight down, and a pulse for each photon as high as its energy.
- **Indirect and direct** (`films/xray/direct.js`) is a new X-ray step: caesium iodide and amorphous selenium side by side, taking the same x-rays.

## 2026-12-23

### MRI animation and Help: tall and square windows
- **Turbo spin echo and echo-planar imaging** left k-space almost no room in a square window or on a tablet, either way up. The diagram and k-space now sit side by side only where both have the width, or else one above the other with k-space as large as fits (`fastPlaces` in `films/mri/fast.js`). The inverse transform's two pictures are larger there too.
- **Help's opening card** covered three keys along the bottom of the second console. It opens in the middle now, and what is under it can be pressed.
- Found on the live site. The sizes are tested over every window shape from phone to desktop; the old sums fail it.

### CT: contrast that flows, a new injector, and a Help key on the consoles
- **The bolus is solved in the browser** (`core/hemo.js`, in `hemo-worker.js`), so any rate, volume, delay, saline or patient works on the web; there used to be a few saved recipes. A change is solved again in about a second, with a live picture and curve beside it.
- **Contrast moves along and inside each vessel** (`core/contrastFlow.js`): a bright core that leads and mixes to the wall, the right heart before the left, chambers apart from the muscle, the renal cortex before the medulla. Each voxel holds one byte, and each slice is drawn at its own moment. The compute service still draws one value across a vessel.
- **The injector is a touch-screen terminal** (`injector.js`, `core/injector.js`, `pump.css`): phases for contrast, a contrast and saline mix, and saline; bottles that empty; a pressure limit that slows the flow; a stopwatch; saved protocols. It floats over the room or either console, from an Injector key.
- **Help** (`askHelp.js`): press it, then press any button or setting to read what it does. Nothing under it is pressed, and greyed-out keys answer too. Both consoles and the injector have it, and a test fails if a control has no entry.
- **An injection started before the blood flow is ready** begins at the moment it was asked for. Before, a scan that switched the injector on and started it at once got no contrast.
- **The guidewire and the ultrasound colour box** keep their own vessel map. They wrote it over the injector's, which would have put the iodine in the wrong places.
- The contrast tutorial is rewritten for the new injector, and both console tutorials have a Help step.
- Checked against the saved recipes the old solver made, and by putting nine faults in: each was caught.

### CT animation: contrast in detail, the heart, and two energies from one tube
- **Contrast** has its own chapter (`films/ct/contrast.js`): saline before (tests the vein) and behind (nothing left in the arm), what a faster and a larger injection do to the aorta, bolus tracking, the test bolus, and the two on one clock. The curves come from a small model of the bolus (`bolus.js`).
- **The heart** (`cardiac.js`): the beat in per cent, a fast rate and its lost rest, prospective and retrospective gating, an artery caught moving, and slabs from beats that did not match. One curve moves the heart and its arteries (`heart.js`), and the scans are simulated from that moving picture, so the crescents are real reconstructions.
- **Two energies: GSI** (`gsi.js`): two tubes or one that flips its kV, the views dealt into two sinograms, why the detector must go dark at once, the picture at any keV, and the iodine map. Gemstone Spectral Imaging is a single tube switching kV, not dual source, and the film says so.
- "Freezing the heart", "Two energies" and "Taking the contrast out" moved here from the exams.

### MRI animation: why phase needs its own gradient, and faster k-space
- **Nothing flickers.** When a caption came in, the player ran later moments of the step to find it a place, and the pictures from those moments showed for a frame or two. That pass no longer touches them, and a picture not drawn is hidden in the same frame. Hard cuts between pictures are blended, and the turning arteries have 108 views instead of 36.
- **Labels**: the diagrams say *frequency encoding* and *phase encoding*.
- **Why not X and Y together** (`films/mri/why.js`): two gradients at once add up to one slanted gradient, so two places still share a note.
- **Two rows, two pushes** and **Why X needs only one**: one echo gives one sum, so each row needs a push of its own; across, one echo goes through every twist while its gradient is on.
- **From k-space to the picture**: the inverse Fourier transform, worked along the lines and then down the columns.
- **Turbo spin echo** (`fast.js`): the phase gradient pushes after every 180, by a different amount, and is undone before the next. Each echo writes its own line.
- **Echo-planar**: the diagram beside k-space, the frequency gradient back and forth, a phase blip at each turn, and the path they trace. Path and timings are worked from the gradients' areas (`seq.js`).

### Fluoroscopy: the control panel in its own window, and equipment that moves smoothly
- **The control panel floats over the room**, bottom left, like the monitors; its button puts it back in the console column. A phone keeps it in the column. `floatWin.js` is the shared window.
- **Dragging always moves the equipment**; anywhere else turns the view. The Orbit / Move equipment buttons are gone.
- **A dragged joint goes by how far the pointer has moved** since it was taken hold of (`core/carmDrag.js`). It used to go to the angle nearest the pointer, which jumped.
- **The staff member stands clear of the C-arm and the table** on either side, whatever the C's angle (`core/carmSpace.js`), and can be hidden. The distance slider starts at the nearest place they fit, and is greyed out at the controls.
- **The table skirt and the ceiling shield are drawn** in the room, on the operator's side and clear of the C (`shields.js`, shared with the film).
- **Less text in every mode**: the grey teaching paragraphs in the control panels and the brackets that only repeated a label are gone.

### CT tutorials: the scout step waits for both scouts
- The step ticked as the first scout started to draw, so pressing Next early met "Go back and take the scouts first". It now ticks when the scan plan opens. The contrast tutorial had the same fault.
- The contrast tutorial's next step could not be done: the scouts open the image view, where the contrast tab is hidden. Steps inside the contrast and barium panels now bring the room back, and the scan-table and slice steps bring the image.

## 2026-12-22

### Tutorials: the picture stays in sight, and the text is short — [#106](https://github.com/mrtethlab/RadSim/pull/106)
- **Nothing is blurred, and the room and the image are never dimmed.** The dim layer is one sheet cut open over the lit control and over every picture (`core/cardPlace.js`), at half the old darkness. Controls that sit apart get a ring each.
- **The card covers neither.** Every spot round the control is priced by what it would hide. It can also be dragged by its top line.
- **On a phone** the room or the image is pinned over the page the lit control is on.
- **The image opens by itself** after an exposure in the x-ray tutorial, and the room comes back for positioning steps.
- **Every step rewritten**: 13,300 words to 6,400, in short sentences or a list. Pasting is two steps. A test holds a step to 55 words and a sentence to 20.
- **Steps that could not be finished**: the mammography EXPOSE, the DXA SCAN and the pasting exposure were shut behind the dim layer. Each step now lights every button it asks for.
- Mammography shows its film and EXPOSE beside the settings, as ultrasound and densitometry do. The tube angle after a pasting study is shown to a tenth of a degree.

### The General Electrons console opens on the published site
- Open console did nothing on the site, with any model. The console opened without its style sheet, below the bottom of the page. The build folded `a ? import(x) : import(y)` into one import with the Cannon's style sheet only; the dev server does not, so it never showed there.
- Each console has its own loader now (`ct.js`), and a test rejects an import chosen inside a conditional. Checked in the production build: both consoles, and the scouts of a whole-body patient.

### CT: a scan room, new scanner models, and a full vendor console — [#104](https://github.com/mrtethlab/RadSim/pull/104)
- **CT has a room** (`ctRoom.js`): walls, floor, ceiling, a control window and door. The power injector on its stand is the only equipment in it besides the scanner. The injector is new, modelled from photographs of a syringeless twin-line unit.
- **Both scanners are modelled again from photographs** (`ctModel.js`): gantry, bore, control panels, couch and cradle. The gantry tilts.
- **General Electrons drives to the scout start itself** when START is pressed. Move to Scan is still needed before the scan, and before the scouts on the Cannon.
- **Interface: RadSim or Vendor.** The colour scheme option and the "vendor workflow" line are gone. Vendor takes the scout and scan planning away and puts an *Open console* button in their place.
- **The vendor console** fills the screen, 1280 × 1024 scaled to the window: New, Emergency and Scheduled patients, Protocol Management, Retro Recon, Recon Management, Daily Prep and Scanner Utilities. `core/ctConsole.js` has the arithmetic (pitch, coverage, timing, dose efficiency, noise index, menu rules, 25 protocols), `ctConsole.js` runs the exam, `ctConsoleScreens.js`, `ctConsoleDialogs.js` and `ctConsoleMonitor.js` draw it. Everything it does to the scanner goes through the bridge at the end of `ct.js`: a series on the console is the scanner's scan groups.
- **The image monitor** holds the scouts with the scan box, the live picture and the finished images. One button swaps it with the console; *Pop out* floats it.
- **New in the scanner for it:** cine and gated cardiac scans, gantry tilt, axial sets by rotation, SFOV and up to ten recons per scan, reconstruction kernels and iterative blending, noise-index mA with limits, up to four scouts at any tube position, breathing messages in nine languages or recorded, contrast monitoring with up to three regions and a threshold, dose notification and alert values with a log, tube warm-up and calibration.
- **General Electrons console, second round:**
  - The desk has RadSim's own ABORT, START and MOVE TO SCAN keys. The table panel has a height pair between curved *table in* and *table out* keys, and the lit zero key from the gantry; the four-way pad is the Cannon's.
  - Scout start and end are red until the table is zeroed, then white.
  - A day's schedule with one patient; the protocol list as fifteen numbered places a page with New, Edit, Copy, Paste, Done, Cancel, Set As Default and Delete. Editing a reference protocol saves a copy under User.
  - R2 to R10 say **D** for DFOV, R/L and A/P: they take recon 1's until given their own. Each later recon has its own row (enabled, phase, start, end, images, thickness, interval). The recon keys show on the recon tab only, the contrast keys on the timing tab.
  - The couch picture is redrawn for all eight orientations (`ctConsoleFigure.js`); clicking the feet or in front of the head turns the patient on the console.
  - Series page: one Confirm key as on the scout page, End Exam in place of Cancel. Image Check, More Info, organ dose modulation, the arrows, Copy Pt. Orient, Injector Link and Dose SR are gone.
  - A thinner later recon used to get only as many slices as the first one asked for (59 of 117). The scan data is now kept at the finest recon's spacing.
- **General Electrons console, third round:**
  - **A screen for the scan in progress.** From Confirm until the last scout or group is in: one bar each (thin for the delay and breathing instruction, thick for the scan), what the scanner is waiting for, and the delay timer. The box turns red when the table has to be moved. The axis shows a minute at most and moves on, with an overview bar above it.
  - **Pause and Jump the Fence.** Pause takes Confirm's place on that screen. A scan under way finishes and the next waits; a countdown or a breathing instruction is held at once, and a delay already begun is not repeated. While it is held, Jump the Fence goes back to the prescription: what has been scanned is locked, the rest can be changed, and Confirm carries on from there. Pause acts between groups, not between the rotations of one group.
  - **Auto Apps: DirectMPR** (`ctConsoleMPR.js`). Start New, Combine Current or Off for each group, up to five of twelve batch protocols, each with Filming, Auto Batch and Auto Store. On Auto Batch the reformats are made when the last recon of the session is done, over the patient's outline, as series 200, 201 and so on. Otherwise a Batch Rx screen opens to set range, thickness, spacing and rendering. The names are from the reference pictures; thickness and spacing are read from the names, and chosen where a name does not say. Filming and Auto Store only write to the message log.
  - R2 to R10 lie over the scan settings as a bordered panel. A value is typed into a small box, with no keypad. Confirm is in colour.
  - Select New Protocol takes the place of Prior Series, which stays in protocol editing. The new protocol's series are added after the rest; one with another landmark, or outside the scouts, gets its own. Next Series goes round to the first.
- **General Electrons console, fourth round:**
  - **The console waits for you.** After a scan the progress screen stays until Next Series is pressed, and nothing opens the image monitor by itself. The next series is loaded behind it, so its box is already on the scouts.
  - **The scouts are on the desk**, under the live picture, with the scan box to drag. They are also in the list on the Images tab. Moving the pointer over a scout reads out the table location (I/S). The Smart Prep line is drawn while it is being set, on the AP scout only.
  - **Shift on a side handle** moves that side alone; the opposite one stays.
  - **Smart Prep runs on the progress screen** (`ctConsolePrep.js`), with a row for the baseline and one for the monitoring images. Start takes the baseline, Monitor Phase readies the series, the ROI goes on the axial slice beside it, and Start gives the contrast. Scan Phase starts the scan by hand; the two keys stand where Repeat Series and One More are until the scan is over. The old planning window and the repeated-exposure warning are gone.
  - The live picture is the tube's own view. The anatomical reference is on the scout screen. The room's camera stays where it was when the interface changes.
- **Sound for the CT room** (`audio/ctSounds.js`), made in the browser: the gantry speeding up, turning and slowing, the scan, the injector, the couch brake, the desk keys, a ready tone and a finished tone. What is in the room is heard through the control-room wall.
- **The gantry speeds up from Confirm**, and Start lights when it is up to speed (5 s) and the couch is in place, on both consoles. Scouts are taken with the tube still, so they have neither.
- **Cannon console, second round:**
  - The patient on the gantry panel is a rendered 3D body on a sheet of light going into a 3D gantry (`ctConsole2Figure.js`), one picture for each of the eight ways to lie, with the couch direction as two plates on the floor.
  - The end of an exam: no window. The gantry keeps turning until Stop Rotate, then Next Patient closes the exam and clears the console.
- **The contrast ROI starts on the vessel** (`core/ctWatch.js`): the middle of the widest part of the pulmonary artery or the aorta in that slice, whichever the protocol watches. It started at the middle of the picture, on no vessel.
- **The tracking ROI read the wrong place.** Its HU came from the mirror image of where it was drawn, top to bottom, so a circle on the aorta could read lung and never trigger. This was in RadSim's own tracking panel too.
- **The view from the top of the gantry has the head at the top** on both scanners and in both interfaces: in the room, during an AP scout and while the couch moves. The Cannon's four-way pad agrees with it now; it used to move the patient the opposite way to its arrows on that view.
- **One Vendor Interface Tutorial button** on the CT card asks which scanner, in place of a button for each.
- **Left and right were swapped** in the R/L center of the General Electrons console and in the RadSim interface's scan-centre readout. The image was never affected, only the letter.
- **Automatic mA followed the couch.** With the couch away from the landmark, the patient was measured in the wrong place, so CTDIvol on the page changed (3.28 to 2.70) although the scan used the right value.
- **The Cannon has a console of its own.** Open console now opens the console of the scanner in the room. This one is one screen with its key panel: registration and the protocol body map, a scan list of elements that wait for the key (**P**) or follow on (**A**), planning on two scanograms, contrast monitoring, and the images as they arrive.
  - `core/ctConsole2.js` has the rules and 47 protocols, `ctConsole2.js` runs the exam, `ctConsole2Screens.js`, `ctConsole2Views.js` and `ctConsole2Dialogs.js` draw it. `ctConsoleShared.js` holds what both consoles use.
  - The scan start key is dark, **blinks** when the couch has to move, and is **lit** when a press will scan. A press that moves the couch never scans.
  - Modes: helical, volume, wide volume, dynamic volume, step and shoot, dual energy, gated heart scans, a single slice for the monitor, and linked helical scans (GG-Hel and GR-Hel, which run as ordinary helicals: no source says what sets them apart). Variable helical pitch is listed but cannot be chosen, and Next Scano is always grey.
  - Image noise is set as an SD. mA, dose, scan time, tube heat and the longest scan the tube allows follow from it, and the scanner runs what the screen says (checked for every protocol).
  - Six sets of images from one scan, each with its own filter, noise reduction, field, thickness and three windows. Raw data can be reconstructed again. Reconstruction, transfer and filming are queues that count down.
  - Protocols can be edited, copied and simulated without a patient (eXam Plan). A copy goes to the next group when its own is full.
- **Contrast in the head and neck model.** It stops above the heart, so the circulation cannot be solved in it. Its arteries and veins are timed from the chest's solved injection instead (`services/compute/app/borrow_vessels.py`). Only the vessels fill: the brain does not enhance, so a perfusion scan shows no perfusion.
- **On either vendor console the couch stays where the scan ended** instead of jumping back to zero.
- **ECG gating** (`core/ecg.js`, `ctEcg.js`, the machine and leads in `ctRoom.js`). An ECG monitor on a stand in the CT room, with a pull-out panel: on, connected to the scanner, four pads to drag onto the patient (white, black, green, red) and an impedance check.
  - Each pad reads OK, HIGH, WRONG SITE or NO PAD. About one new pad in five does not stick and needs a new one. Changing a pad voids that pad's reading only.
  - The scanner gets a signal only with the monitor on, connected and all four pads OK. The wave is then on the gantry display of both scanners, on the General Electrons scout and series pages, and under the Cannon's scan list, when the protocol is gated. The rate in the gating is the monitor's.
  - The wave is written from left to right over the last one.
  - Confirm on a gated scan without a signal asks before it goes on at the standard rate. The pads come off at the end of the exam.
  - An ECG Tutorial on the CT card.
- **A bolus-tracked scan keeps its trigger picture** (`ctTrackShot.js`): the slice at the trigger with its ROIs, and the HU curve with the threshold and trigger time. It is in the exam's images on both consoles and in Image Storage in the RadSim interface, where a test bolus keeps its peak.
- **End Exam no longer saves the screen.** The dose report is still series 997.
- **Two console tutorials** on the CT card, one for each scanner: a chest from the day's list to the end of the exam. Each sets its own scanner and puts the old one back afterwards.
- **The planners and the Open console button no longer show together.** The rules that swap them were in the first console's style sheet, which is only loaded with that console; they are in `styles.css` now.
- **The first console tutorial could not be finished.** It lit the wrong element for a pop-up, so the End Exam window was dimmed and could not be clicked.
- **The RadSim head protocol scanned the wrong part of the skull.** Its range ran down from the orbits; it now covers the vertex to the skull base.
- **Quieter small-field images on the console.** The engine's rays have no width, so every step in the skull's edge came through the ramp filter as speckle: 37 HU in the brain, with photon noise switched off. Console images with a field of 32 cm or less get the detector's aperture and finer channels; the same brain measured 9 HU with the aperture alone.
- **Checked:** all 25 protocols run from landmark to images without an error, with a look at slices from each. Also run: tilted axial, stepped axial, cine, dual-energy, high-resolution and shuttle scans; Smart Prep on a pulmonary angiogram, from baseline to trigger; Stop Scan mid-scan; retrospective recon; protocol copy, edit, rename and delete; both scanners; the tutorial with every task done and with every task skipped; 1560, 1366 and 375 px windows. In the RadSim interface: the drive to the scout start, ABORT during it, and START refused without Move to Scan. The new tests fail when a button's action is renamed, when the tutorial names a dead button and when the noise index is not squared; also when a later recon stops following recon 1, when scan data is kept at the first recon's spacing, and when a page holds fourteen protocols.
- **Checked, third round:** in the app: pausing in a scout, a scan, a countdown and a breathing instruction; Jump the Fence from the scouts and between groups, a change, and the rest scanned; Abort with one group in; two groups combined into one set of reformats; Batch Rx dragged and saved; Smart Prep; a protocol added on the same scouts and one with its own landmark; the tutorial to the end; a scan on the Cannon console and one in the RadSim interface. Nine breakages, each caught by a test.
- **Checked, fourth round:** in the app: Smart Prep to an automatic trigger, by hand with Scan Phase, and paused; contrast monitoring on the Cannon on two protocols and in RadSim's tracking panel; the wait for the gantry on both consoles, and none for scouts; Stop Rotate and Next Patient; both tutorials walked through their changed steps. The sounds were rendered off line and measured: no clipping, and the gantry louder as it speeds up.
- **Checked, Cannon console:** 23 of the 47 protocols run in the app from landmark to images without an error: every scan mode in use, every body region, the three child protocols, two trauma ones, contrast monitoring by trigger and by hand. Every protocol is checked in the unit tests for range, time and dose. Every window and menu opened; abort during monitoring; the tutorial walked to the end; changing scanner between the two consoles; a 375 px window. The first console's tutorial walked again to the end. The new tests fail when the helical run-up is not counted, when a gated scan keeps its ungated pitch, when a scan leaves its scanograms, when AND is read as OR, and when the tutorial names the wrong pop-up.
- **Zero, landmarks and the room, fifth round:**
  - **The zero stays.** Choosing a protocol no longer clears it; only moving the table does. When the protocol brings its own patient, that patient is laid with its landmark on the zero.
  - **No more lock-out** after Pause and Jump the Fence: on a vendor's console the zero key works whenever the scanner is not running. A zero in a new place sends the scouts back to be taken again; one in the same place keeps them. The table pad is locked while a scan runs.
  - **The gantry's display** shows the procedure, its landmark and the patient, on both scanners. The machine keys are on the console's desk only.
  - **Landmarks measured on every patient model** (`core/ctLand.js`), and the ranges written from them corrected. The chest's sternal notch is 22 mm from its top, not the 45 mm the tutorial used: chest S20 to I270 from S40 to I300 scouts, PE to the lung bases, tracking at the bifurcation (I95), cardiac from I80. The head on the neck model, the kidneys, the symphysis and the whole-body top were also cut short or scanned as air.
  - **The body, not the model's box, is centred in the bore.** The chest lay 16 mm low and 8 mm to one side, the neck 18 mm low, the knee, elbow and foot 33 to 48 mm low.
  - `test/ct-land.test.js` reads the models' volumes and checks each range against the organs it is for.
  - The screens behind the control-room window face the operator.

### Patients with whole faces, an operating room for the C-arm, and equipment moved by hand — [#103](https://github.com/mrtethlab/RadSim/pull/103)
- **The patients look like people.** The MRI patient is rebuilt, and the head & neck, child and skull models have a sculpted face blended into the scan's own skin (`services/compute/app/face.py`, `build_skin.py`). The trunk and leg models wear shorts. Appearance only: no x-ray, CT or MR image reads these surfaces.
- **Softer, smoother skin on every model.** The scan's voxel steps are gone. Faces have flesh over the cheekbones, temples and jaw; the neck has its front (chin to breastbone); the child's shoulders slope instead of ending in a shelf where two scans met. The sheet caught between the whole-body model's legs is removed.
- **Missing anatomy put back in the volumes the images are made from**: the jaws, teeth and sinus walls, the back of the skull model, the little-finger side of the hand. Built by hand, so it is plausible anatomy and not that patient's.
- **A stray hand no longer sits inside every x-ray patient.** Entering the x-ray room asked for the hand twice and drew two; only one was ever hidden again. A second request now waits for the first (`loadSubject`, `app.js`), which also halves that download.
- **The MRI gown no longer cuts into the thigh.**
- **MRI: Skip to scanning**, at the foot of every step before the console. The preparation is done for the user and the console opens ready to start.
- **The C-arm is modelled again** (`carm.js`): a curved C with its scale, a column with handles and brakes, a cart with a control head, and an image intensifier. *Flat panel detector* swaps the receptor for the square flat-panel housing.
- **The fluoroscopy room is an operating room** (`orModel.js`): theatre lights, an operating table, a scrub window, a safety checklist screen, cabinets. The floor holds only the table, the C-arm and its workstation. The operator wears whatever protection is ticked.
- **Orbit / Move equipment**, two buttons at the bottom right of the room. In Move equipment each place a hand would go is marked with a faint sphere and moves one joint only: the receptor's head or foot side tilts, its other sides swing the orbital, then the control panel's handle (wig-wag), the top of the column (lift), the back of the boom (extend) and the cart's rear handles (long axis). The workstation rolls over the floor and stops at the walls and the table (`core/carmDrag.js`, `fluoroHands.js`).
- **Long axis** is a new C-arm slider, ±20 cm.
- The animations use the new C-arm and the clothed patients. The fluoroscopy tutorial has a step on moving the equipment; the MRI one mentions Skip to scanning.
- **Checked:** each handle dragged with a real pointer in the running app: its own joint moved and no other. The fluoroscopy and three injection films looked at step by step, the lumbar puncture, x-ray, DXA, ultrasound and editor films in part. `npm test`: 452 passing, six new, proved on three breakages (sides swapped, travel limit ignored, long axis dropped). The head skins looked at under the collimator lamp; short-wave ripple on the child's temple down from 1.9° to 1.4° (95th percentile), the adult's is 1.1°. One patient on show after each of five protocol changes; two before.

## 2026-12-21

### Fluoroscopy models rebuilt; no surface flickers against another — [#102](https://github.com/mrtethlab/RadSim/pull/102)
- **The healthcare worker** (`films/fluoro/staff.js`) is one smooth figure instead of cylinders and boxes: scrubs, cap, mask, eyes, gloved hands, clogs, a wrap-round lead apron with straps and a belt, a thyroid collar with a dosimeter, leaded glasses.
- **The sharps bin, tray and tables** (`films/surg/props.js`): a tapered bin with a red lid, a real slot, a flap, a handle and a biohazard label; a tray moulded in one sheet with a well for each thing; a turned bottle; steel tables with shelves; a new bowl and clamp. The sterile wrap is one cloth that unfolds, hangs over the table's edge and is taped shut.
- Also the stretcher, foot pedal, ceiling shield, table skirt and RF generator. The smooth shapes come from `kit/form.js`; the gloved hand moved to `kit/hand.js` so three films share it.
- **Flicker had four causes**, each fixed in the 13 films and the app's own rooms: two surfaces in the same plane (C-arm, CT gantry foot, MRI cabinet, IV supplies, mammography shield); see-through objects at the same depth swapping order (`drawOrder.js`, used by both renderers, and a set order where the camera is square on); surfaces shading themselves in fine stripes (a shadow offset in `kit/stage.js`); and surfaces built inside out, which that offset made worse (the drape, the CT bore).
- **The drape no longer cuts through** the patient's hands, the foam pads or the table's rail.
- **The mammography paddle's lip goes down with the paddle.** It used to stay behind in the air.
- The tray is cleared away before the instruments are re-packed; the wrap used to open through it.
- **Checked:** a detector turned the camera by a hair at three moments of every 3D step and counted the pixels that changed: up to 13,713 in one view before, at most 22 after (single edge pixels). The same in 72 views of each of the app's nine rooms: at most 92 over all 72. The fluoroscopy and lumbar puncture steps looked at one by one, the other films in part. `npm test`: 446 passing, three new, proved on two breakages.

### Animations: no more text tables — [#102](https://github.com/mrtethlab/RadSim/pull/102)
- **The 17 steps that were a list of words on a black screen are removed**, with their shared helper: CT (before the contrast; the question and its CT), DXA (from density to risk; who, and when), fluoroscopy (what is done under it), IV (which line for contrast), mammography (BI-RADS), ultrasound (is it safe; the question and its scan), MRI (the exam), the Model Editor (one voxel, every question), and the hip, epidural and RFA films (other uses, before, afterwards, what to tell the patient, when to ring).
- **Checked:** the 13 films stepped through at three moments of every step, no errors, and no step left that is only a list. `npm test`: 443 passing.

### MRI animation: the spin echo, the timeline and the console; a LOOP button — [#102](https://github.com/mrtethlab/RadSim/pull/102)
- **Why the 180° pulse is sent**, in two steps before the spin echo: protons in one voxel turning at slightly different paces and cancelling out, then the pulse turning them over beside three runners told to turn round. Everything is back in step as long after the 180° as that came after the 90°.
- **Three timelines** (`films/mri/timeline.js`): the body coil sending and the head coil listening; the slice, phase and read gradients one after another, with the brain's rows and columns twisting under them; the echo sampled into one line of k-space. The timings and gradient areas are `films/mri/seq.js`.
- **A chapter on setting the contrast** (`films/mri/console.js`): TR, TE and turbo factor clicked up on a protocol card while the picture, the two waits and the scan time answer; the usual ranges for T1, PD and T2; and slices against TR (raise TR, or two passes).
- **The signal step is plainer**: no field lines from the magnet. The loop's face is coloured by the field through it.
- **Finished captions stay put** in every film. Moving drawing under one used to push it about; now only something that stays over it for 0.8 s does, once, and a second time the caption goes.
- **LOOP**, under AUTO in every animation (key L): the step begins again each time it ends. One of the two at a time.
- **The knee, tibia and femur films are positioned as the app's own exams are**: rolled 23° out for the AP and 117° for the lateral (that leg lies toes in). The child's knee is rolled 12° out.
- **Checked:** the 13 films at 1280x720, and the MRI one at 375x700, with no errors; the signal step in real playback, each caption in one place throughout. A few captions in other films still move once. `npm test`: 443 passing, three new, proved on eight breakages.

### X-ray animation: grouped by subject, and a grid that absorbs — [#102](https://github.com/mrtethlab/RadSim/pull/102)
- **Eight chapters, one to a subject**: making the x-rays; in the patient (with barium); mAs, kV and contrast (with motion, AEC and dose); scatter and the grid; sharpness and distortion (with penumbra); the detector; the image (with the exposure index); the exams. The order is one list, `films/xray/order.js`.
- **Scattered photons end on the grid's lead.** Each red photon's path is traced to the strip it meets (`films/xray/grid.js`), which lights up where it takes the photon. Green primary photons pass down the gaps. The grid ratio step is redrawn the same way, with h and D marked.
- **Choosing the AEC chambers**, a new step after AEC (`films/xray/aec.js`): a PA chest metered on the outer pair (11 ms), on the centre alone (37 ms), then on one of each (18 ms). The beam stays on as the first chamber fills and stops when the average of the selected chambers reaches the level. The signals are the console's own, from exposures taken on each selection.
- The last step, the request and its views, is removed.
- **Checked:** the 61 steps before the AEC one was added at 1280x720 and 375x700, no errors, then the new step at both sizes; one caption (bremsstrahlung, on a phone) still covers part of its plot. `npm test`: 440 passing, three new, proved on five breakages.

### Animations: the older films brought up to date — [#102](https://github.com/mrtethlab/RadSim/pull/102)
- **About 100 new steps on what each exam is for and what it finds**: X-ray (technique, and the exams), CT, fluoroscopy, ultrasound, mammography, DXA beyond the T-score, IV access in harder veins and longer lines, and why and what next for the four surgical films. The Model Editor film reaches MRI and compares what each machine asks of a voxel.
- Their pictures are baked by `scripts/build-anim-*.mjs` from the app's own models and simulators, or from drawn anatomy.
- **MRI**: the gradient step has a grid of field arrows and a strength graph, each axis seen square on; the signal step shows a turning magnet, its field through a wire loop, the charges moving and the current as it is made. The oxygen cylinder no longer stays into later steps. Tissue labels read WHITE (BRAIN) and GREY (BRAIN).

### Animations: sharper drawing, and captions that stay beside their subject — [#102](https://github.com/mrtethlab/RadSim/pull/102)
- **Text, sprites, tissue sections and round fluoroscopy fields are drawn at the screen's resolution** (`src/anim/pixel.js`, `kit/picture.js`), not in large pixels. Step coordinates are unchanged.
- **Captions look ahead** (`src/anim/captions.js`): the player runs the step, unseen and unheard, at a few moments of the caption's time, one a frame, to find where its subject and the pictures will be. The caption is placed once by that and stays still while it is read. Objects are put back as they were after each look.
- A finished caption stays beside its picture while the next arrives. It goes when its picture does, when it would cover one, or at the end of the step.
- Steps laid out wide say how much width they need (`minW`), so they fit a phone.
- **Checked:** every film played at 1280x720 and 375x700 with no errors, its captions measured against pictures, words and each other. About 230 captions used to jump while being read; about 15 still move once, by a fade. A few full-screen plots on a phone still have a caption over part of them. Most steps compared with and without the look-ahead: the same picture (about 20 late steps were not compared). `npm test`: 437 passing, with new `test/anim-uplift.test.js` (12 tests), proved on 13 breakages.

### MRI: the animation — [#101](https://github.com/mrtethlab/RadSim/pull/101)
- **How the picture is made, in 48 steps** (`src/anim/films/mri.js` and `films/mri/`): the scanner with its covers cut away (magnet, shims, gradients, radio coils, the field that never switches off); protons lining up, precessing and resonating; T1, T2, the spin echo, TR and TE, and a brain whose contrast is worked out live as they move; slice selection, frequency and phase encoding; k-space filling as the picture forms, one point and its stripes, centre and edges, wrap, scan time, turbo spin echo, echo-planar and parallel imaging.
- **The kinds of scan and what each is for**: T1 and T2, FLAIR, diffusion, susceptibility, gadolinium, fat suppression, spine, joints, angiography, the dynamic liver, in and opposed phase, MRCP, cardiac cine, fMRI and spectroscopy, each on scans that show its finding (a stroke an hour old, multiple sclerosis, a tumour, a haemorrhage with microbleeds, a fracture, a herniated disc, a torn meniscus, a liver cancer and a haemangioma, a fatty liver, bile duct stones, an aneurysm). Last, four brain diseases in seven weightings, and which an exam uses for each question.
- **The pictures are the app's own scanner's** (`scripts/build-anim-mri.mjs`): its simulator on the shipped models with the exams' protocols, disease painted in as tissue with its own relaxation, diffusion and gadolinium uptake. The marks find each finding by comparing with the healthy picture.
- Captions are a sentence or two, placed beside what they name; on a phone the panels stack and long lists wrap.
- **Checked:** every step at 1280x720 and 375x812 with no errors; the bake run twice to the same bytes. `npm test`: new `test/mri-film.test.js` (8 tests: contrast order, the inversion nulls, k-space and back, one point one pattern, wrap, centre and edges, the painted disease, the baked sheets), proved on five breakages.

### MRI: a recorded compressor — [#101](https://github.com/mrtethlab/RadSim/pull/101)
- **The helium compressor's chirp is now a recording** (`sounds/mri/coldHead.wav`) in place of the synthesised one, which is removed. It plays in stereo, at the loudness the old one had in the control room, in the magnet room and in the patient's ears.
- The recording ended on a jump that would have clicked every four seconds. Its ends are overlapped by 16 ms, and the beat stays even through the join.
- **Checked:** the join measured after the browser's own resampling; one sound playing after leaving the room and coming back; the three listening places; scans still heard when the file does not load. `npm test`: 417 passing (one new, proved on two breakages).

### Tutorials: the contrast and barium panels open by themselves — [#100](https://github.com/mrtethlab/RadSim/pull/100)
- **The steps inside a panel open it**, and load the subject it needs, when the steps that do so were skipped. Before, the highlight sat on the left edge of the window with nothing under it: 7 of 13 contrast steps and 5 of 8 barium steps.
- The step that teaches opening the panel starts with it shut, also when it is reached with Back.
- If the subject cannot be loaded, the contrast step says why the tab is locked (it was watching the wrong flag), and later steps say the control is not on screen.
- **On a phone, the CONTRAST chip in CT and the BARIUM chip in Fluoroscopy were behind the exposure buttons**, so neither panel could be opened, and an open one ran behind the buttons. Both are now placed from the dock's real height.
- **A side panel shuts when the room changes**, as its study already ended there. Left open in X-ray, the barium panel was hidden in CT but still counted: it took the CONTRAST tab off a phone's screen and pushed it aside on a computer.
- On a phone, a step inside an open panel scrolls to its control. The scroll was measured from the top of the screen, not of the panel. On a computer, a block part-way under its panel's header is scrolled clear of it.
- **Checked:** both tutorials stepped through forwards and back with every goal skipped, at 1440x900 and 375x812; the panel goals met through the controls on a phone; a failed load, an exit during a load, and Next pressed as a load starts; the other tutorials stepped through at both sizes, and every MRI goal met again (the scrolling is shared). `npm test`: 416 passing (one new, proved on five breakages).

### MRI mode — [#99](https://github.com/mrtethlab/RadSim/pull/99)
- **The exam, step by step** (`src/mri.js`): request, screening, preparation, position, landmark, scan, debrief, through zones II to IV. Four exams (brain, lumbar spine, right knee, liver) at 1.5 or 3 T, with an angiogram and gadolinium on the brain. No animations yet.
- **The console** (`src/mriDesk.js`, `src/mriViewer.js`): stacks planned on three localizer views, parameter cards, refusals with one-click fixes, SAR, stimulation and sound limits, k-space filling as it measures, images with reference lines, ADC, MIP and MPR.
- **Scan time** plays out for real, at 2×, 5× or 10×, or skips to the images. The three liver phases chain from one injection.
- **Physics** (`src/core/mr*.js`): each tissue has its proton density, T1, T2, T2\*, fat fraction, diffusion and gadolinium uptake at both fields, and every x-ray and CT material maps to one. A slice is sampled, taken through k-space with its coil, chemical shift, fold-over and noise, and transformed back.
- **Sound** is worked out from each protocol's own gradient switches, heard from the control room, the room or the bore.
- **Room and models**: a 3D scanner, its room and control room, a patient with coils and blanket (`src/mriModel.js`); MR head, knee and trunk models with the soft tissue CT doesn't show. Sources and licences in `docs/mri.md`.
- **Tutorial**: 32 steps through a brain exam, from the magnet to the review, with the same patient every time. Any step can be skipped or gone back to: `src/mriPractice.js` does what was left out, the right way.
- **Tutorials on a phone, all modes**: the page scrolls until the lit controls are clear of the card, the card stays clear of the exposure dock when a step uses it, and its text can be hidden. Before, about 30 steps had their controls under the card, and the closing card sat half off the screen.
- **Tutorials, all modes**: Escape in a popup no longer ends the tutorial, and a step that takes a moment to open is no longer ticked off before the learner has done anything.
- **Phone layout, all modes**: the row of controls in the dock no longer drops out when the page's state changes (`src/mobile.js`).
- Found while checking, and fixed:
  - Fat was not nulled on STIR at 1.5 T; its T1 and the TI now agree at both fields.
  - A refused landmark left the table buttons off.
  - The last patient's image stayed on the next patient's console.
  - The MRI view tabs showed in other modes.
- Checked:
  - `npm test` (415), with eight bugs put back one at a time and caught.
  - Every exam run through in the browser: the brain with all its options, the knee and the liver at 3 T, the spine at both fields.
  - Wrong coil, wrong way round, landmark 90 mm off, a held patient, alarm ball, stop, quench, refused parameters.
  - The phone layout, and the other modes opened afterwards.
  - All 25 tutorial goals met through the controls, at desktop and phone size, then every step skipped, then steps gone back to, a scan running, the exam ended early and the magnet quenched. The other nine tutorials stepped through and compared with the live site.

## 2026-12-20

### CT axial (wide-cone) scanning, dragging the field or the anatomy, the angled detector — PR #98
- **CT: Helical or Axial.**
  - Each scan group has a Scan Type. Axial is a wide-cone axial: one rotation with the table still, covering up to 160 mm. Beam collimation is the smallest of 40 / 80 / 120 / 160 mm that covers the range (256 × 0.625 mm rows at 160), and the range can't be dragged or typed past 160 mm. Pitch and table speed read n/a, exposure time is one rotation, CTDIvol is at pitch 1, DLP = CTDIvol × collimation (`core/ctAxial.js`, `core/ctDose.js` `axialDose`).
  - The scout planner has a Scan type (Helical | Axial), settable while scouting. Axial pins the scouts to S80–I80 about the landmark. Each scout is a single 0.5 s exposure through the 16 cm cone, and the table never moves through scouting and scanning. Every group is axial inside that 16 cm. Helical gets its own scout range back.
  - The positioning lasers show the cone in an Axial plan: dashed transverse lines at ±80 mm beside the scan plane.
  - In a helical plan an axial group's couch glides to the centre of its range before the rotation.
  - The tutorial gains a "Helical or axial" step.
- **X-ray: what a drag does.**
  - A selector above the room set-up offers Orbit (the default), Move X-ray field (the Centre long / cross sliders) and Move anatomy (the Offset long / cross sliders).
  - The pointer is followed on a plane through the patient parallel to the receptor (upright at the wall stand), and the sliders are set as if dragged, so their ranges, the following bucky and a standing patient's locked offset all apply.
  - The plane is taken without the bucky's travel, so a field dragged at the wall stand doesn't run away as the bucky follows it.
- **X-ray: Detector · Angle** (ceph/caud and lat/med, ±45°), in the Detector panel.
  - Which axes are on depends on the room: none on the table's bucky, ceph/caud on the wall stand, lat/med on the seated bucky (the same carriage axis, laid flat), both on a free detector.
  - The plate turns in the central ray's own senses, so equal detector and CR angles keep it square to the beam. It drops so its top edge stays at the receptor plane (`core/detTilt.js`).
  - The exposure traces to the turned cells, with:
    - their obliquity (relative to the flat plate, so a flat plate is unchanged);
    - the grid's cutoff in its own frame (side to side cuts off, head to foot along the strips doesn't);
    - the field's keystone on the plate.
  - In the room the free plate, its marks, the AEC chambers and the lead marker turn together. The seated bucky turns and lowers on its carriage. At the wall stand the bucky turns about its centre and the patient and tube step forward by the drop; its column now stands farther back on a longer arm, so 45° clears it.
  - A protocol and a pasting study set the plate flat.
- Checked:
  - `npm test` (381).
  - Each drag mode dragged with the mouse at the table and the wall stand.
  - The angle sliders' per-room locks.
  - PA hand films at 0, 30 ceph/caud and 30 lat/med.
  - The wall bucky photographed at 45°, the seated at 30°.
  - A whole axial study (zero, scouts, scan) with the table reading 0.0 throughout, and the lasers photographed.

### Protocol manual, example-protocoling notice, generic brand names — PR #97
- **Protocol Trainer:**
  - Opening the trainer shows a notice: every MRT program and healthcare institution has its own protocols, and the trainer's routines are one example department's, for practice. The student dismisses it with "I understand" (or Escape).
  - A **Protocol manual** button in the bar opens the whole set the trainer marks against (`trainer/hospitalProtocols.js`): each exam's routines by indication, their views in order with where each is taken (seated at the flat bucky, wall stand, table, free detector; posture; horizontal beam), paediatric ages, alternatives ("SI or IS axial") and shared views. It can be searched by exam, indication or view, keeps the search between openings, and repeats the example-protocoling note at its head.
- **Home screen:** Fluoroscopy now comes before IV Placement.
- **Brands:** every real equipment and product name is replaced by a playful stand-in:
  - GE: General Electrons, with OEC as OEK, Optima as Optimo, Lunar Prodigy / iDXA as Loonar Prodigee / iDexa. The CT gantry's GE monogram is now a ring round an atom.
  - Canon / Toshiba: Cannon / Toshibuzz, Aquilion as Aqualion.
  - Siemens Artis: Seamens Artsy. Hologic: Hollowgic. Fuji MUSICA, Agfa: Fujee MOOSICA, Agfah.
  - 3M Tegaderm: Teggaderm. Betadine: Betterdine. BD Nexiva Diffusics / PosiFlush: BeeDee Nexivo Diffuzics / PosiFlusher, with the ™ marks removed.
  - In labels, the 3D artwork, tutorials, comments, identifiers (the CT vendor keys `electrons` / `cannon`, the `theme-electrons` / `theme-cannon` palettes, the OEK panel's `oek*` classes) and the docs. `scripts/segment_oec.py` is now `segment_oek.py`.
  - A test (`test/brands.test.js`) fails if a real brand name comes back into the app's source.
- Checked: `npm test`; the notice, the manual (search, Escape, clicking beside it) in the app; the CT vendor toggle and vendor palettes for both machines, with their gantries photographed; fluoroscopy, DXA and IV opened with no errors.

## 2026-11-18

### GitHub Pages taken down, the requisition marked fake, the Order of Operations Trainer removed — [#96](https://github.com/mrtethlab/RadSim/pull/96)
- **GitHub Pages is taken down.** The site was unpublished (the Pages API's DELETE), the "Deploy to GitHub Pages" workflow disabled and its file (`.github/workflows/deploy.yml`) removed. The README no longer links to a live site. The repository stays; the tests still run on every pull request and push to `main`.
- **The Protocol Trainer's requisition says it is fake:**
  - FAKE REQUISITION in big, semi-transparent red across the whole sheet, over the boxes.
  - A notice at its head: a training simulation, not a medical document, everything on it generated and fictional, not for clinical use.
  - Every person's name tagged (GENERATED NAME): the patient, the family physician, the referring physician, the cc and the signature line. The hospital is tagged (FICTIONAL).
  - "Electronically signed" now reads "Simulated order, not signed".
- **The Order of Operations Trainer is removed:** its home-screen button, `trainer/mooTrainer.js`, `trainer/moo.js`, `core/mooQuiz.js`, their test and their styles.
- Checked: `npm test`; the requisition in the app at desktop and phone widths; the site's address after the takedown.

## 2026-10-29

### X-ray room and hand defaults — PR #95
- **Seated room:**
  - The ceiling rails, carriage and tube housing run toward the wall stand's column; the collimator box stays square with its field.
  - The stool sits at half past 4, taking the column as 12 o'clock.
- **Detector size** (renamed from "Receptor size"): the 25 × 30 is the free detector's only.
  - The table, wall stand and seated set-ups hold the 43 × 43. The 25 × 30 button is off there, and a protocol asking for it gets the 43 × 43.
  - Every bucky-room protocol in the chart now says 43 × 43; a test holds it.
  - The tutorial's detector step moves to the free detector first.
- **Opening x-ray from the home screen** loads the PA hand if no protocol has been chosen this session.
- **Hand posed straight:**
  - Wrist deviation defaults to 0 (the scan lies in 26 degrees of ulnar deviation; `default` in `joints.json`, `motionDefault` in `core/jointPose.js`).
  - The vertical rotate's 0 is the scan turned -26 (`REST_YAW` in `app.js`). At that zero the distal radius and 3rd metacarpal run down the receptor: the Trainer reads the forearm 0.4 degrees off and the hand 0.0 degrees from the radius.
  - -18 was asked for. It left the radius 7.6 degrees across, which the Trainer's 2 degree check would fail, and -26 was chosen.
  - Centring points are rest-frame points carried through the pose, so they follow.
- **Hand centring and fields:**
  - The "1 inch of forearm" in the Trainer's hand and wrist requirements was cut on the scan's z. The hand lies in 26 degrees of ulnar deviation, so once posed straight the cut crossed the forearm aslant and reached 1.5 cm further up one side. It is now measured up the forearm's own axis (`along` in `trainer/regions.js`, from the distal radius).
  - Centred on the 3rd MCP, a symmetric field must reach 12.2 cm up to the forearm but only 9.0 cm down to the fingertips (at the receptor), leaving 4.5 cm open past the fingertips. The whole-hand views now centre up the metacarpal to its neck: `mc3Neck` (1.6 cm) for the PA, oblique and ballcatcher, `mc2Neck` (1.3 cm) for the lateral and fan lateral. Chosen with the user; the textbooks give the MCP joint.
  - PA 20.5 × 24, oblique 19 × 25, lateral 8.5 × 25, fan lateral 9 × 25.5, ballcatcher 19 × 24: about ½" past the fingertips and past 1" of forearm.
  - Wrist: PA 10.5 × 12, oblique 10 × 12, external oblique 10 × 11.5 (the MCP joints stay off).
- **Wall stand camera:** the orbit's pivot rides up and down the column with the bucky, so a bucky lowered to a knee is looked at, not over.
- **Seated collimator box:** its 0 has the screen and handle at 9 o'clock (the column at 12).
- **The step at the base of the thumb** is gone. Straightened 26 degrees on a crease 1 cm either side of the capitate, soft tissue more than about 3 cm off the 3rd ray (the thenar eminence) folded onto the bend's bisector as a flat shelf.
  - The crease is now 2 cm either side: nothing folds short of 6 cm out at this angle.
  - Bone stays rigid either side of the joint as before.
  - Checked in the room and on the film at 0, 20 radial and 35 ulnar.
- Checked: `npm test` (376 pass); the seated room and the collimator box photographed; the wall stand's camera with the bucky lowered to an AP standing knee; the detector buttons through every room change; the Trainer's coverage, margins, alignment and forearm turn measured for every hand and wrist view; the PA, oblique and lateral hand exposed.

## 2026-10-28

### Positioning audit — PR #94
Every default projection was exposed in the app with the field opened to the receptor. Each one was read against a 1 cm grid about the central ray, with its field and a line 1.3 cm inside it drawn on. Where the Positioning Trainer marks a view, the required anatomy was also measured through its own coverage check.
- **The border is half an inch.** Each default field now takes the required anatomy plus about 1.3 cm. The Positioning Trainer asks for the same (`BORDER_CM` 1.27; the criterion reads "½" border").
- **Hand:** all the soft tissue of the fingers and 1" of distal radius and ulna.
  - PA hand 20.5 × 26.5 cm (was 14 × 18, which cut the fingertips and the thumb).
  - Oblique hand 18.5 × 27.5, lateral hand 8 × 27.
  - The Trainer's hand requirement now reaches 1" past the radiocarpal joint.
- **Fan lateral hand:** digits 3-5 are fanned posteriorly, opening progressively from the index; they had been curled forward.
- **Fingers:** centred on the index finger's PIP joint, a new measured point (`pip2Joint`).
  - The lateral finger curls digits 3-5 out of the way.
- **Wrist:**
  - Centred on the radiocarpal joint, midway between the styloids (a new measured point, `radiocarpal`), in the protocols and the Trainer.
  - Collimated 12.5 × 12 cm (lateral 8.5 × 12): the MCP joints off the film, the thumb's CMC joint on it.
  - The Trainer's wrist requirement stops at the metacarpal bases.
- **Hip:** every hip view centres on the femoral neck (`femoralNeckR`, with a `femoralNeckL` for a left hip), not the femoral head.
- **Foot:** the AP and oblique foot centre on the base of the 3rd metatarsal, and the AP is aimed through it at its 15 degrees.
- **Angled rays:** the AP and posterior oblique cervical, the axial calcaneus and the AP foot now aim their angled ray through the centring point. These rays had crossed the point's level 2-6 cm off.
- **Skyline knee:** centred on the patellofemoral joint (a new point), not the knee joint 3 cm below it.
- **Lateral forearm:** tilted 13 degrees so the forearm, bent at the elbow, runs along the receptor; collimated 40 × 17 cm (it was a 43 × 16 field across a diagonal forearm).
- **AP shoulders:** landscape, 25.5 × 19 cm, so the lateral soft tissue of the arm is on the film.
- **Field sizes** re-measured and set view by view across the hand, wrist, elbow, shoulder, foot, ankle, knee, leg, femur, chest, abdomen, pelvis, spine and skull.
- **Protocol Trainer:** order-of-projection judging and the score tally are switched off (`ORDER_SCORING` in `trainer/protocolTrainer.js`); the code is kept.
- **Surgical kit:** the syringe's drawing-up needle is mounted the right way round (its hub on the luer), so the hip film's local correction is gone. The hip injection's target is the superolateral head-neck junction: the neck's axis 2.4 cm out from the head's centre.
- Checked: `npm test`; every default projection exposed and read on the grid after the changes; the Trainer's coverage measured for its series.

### Surgical Animations — PR #93
A new "Surgical Animations" button on the fluoroscopy card opens four procedure films: lumbar puncture, hip joint injection, epidural and radiofrequency ablation.
- **The kit** (`anim/films/surg/`): the procedure room, the sterile opening and closing, the C-arm, the monitor, the needles and the cross-section, shared by all four films.
  - **The opening:** tray, betterdine poured, the needle dropped on the field, prep, drape, the C-arm's cover, and the grounding pad for RFA.
  - **The closing:** sharps, the tools re-packed for sterilisation, the betterdine cleaned off, gauze and tape.
  - **The C-arm and monitor:** the C-arm, with the monitor following its pose from precomputed DRR sheets (`public/anim/surg*`). The child's lumbar, sacral and cervical spine come from `build_anim_images.py surg`, and the adult's right hip.
  - **On screen:** the fluoro inset is drawn at screen resolution under the 8-bit layer. The 8-bit cross-section of the tissues along the needle names the tip's layer.
- **Lumbar puncture** (child, prone): the endplates squared on the AP and the levels counted; a locator needle and spot image; lidocaine. The spinal needle goes in at L3-L4, switching between AP and lateral (layers: ligaments, flavum, epidural fat, dura, CSF). CSF drips into four tubes, then an intrathecal drug, the stylet back in before the needle comes out.
- **Hip joint injection** (adult, supine): contrast, lidocaine and triamcinolone drawn up. The C turned to the working view, the joint found with a spare needle under spot images, the spinal needle down the beam. The femoral vessels and nerve are shown medial to the path. The arthrogram runs away from the tip into the recesses, then the lidocaine and steroid go in.
- **Epidural** (child, prone): the C tilted until the L3-L4 interlaminar window opens. That is tilt −10, measured by rays clear of bone; the kit's +20 shut it and is corrected. The Tuohy needle goes in on the AP and the lateral. Creating the space: loss of resistance with saline, millimetre by millimetre through the ligamentum flavum. A contrast epidurogram follows (a posterior line on the lateral, patchy spread on the AP), then the steroid.
- **Radiofrequency ablation** (child, prone, left side, grounding pad):
  - **L-spine:** the endplates flattened, the Scottie dog (eye, neck, target at the SAP and transverse process junction), the cannula down the beam and a lateral for depth.
  - **Testing and lesioning:** impedance, sensory 50 Hz, motor 2 Hz (multifidus only, no leg); lidocaine; continuous RF at 80 °C (a lesion) contrasted with pulsed RF at 42 °C and 2 Hz (no lesion).
  - **S-spine:** tilted 30° until the ala clears L5 and the S1–S3 foramina open; lateral branches at their rims.
  - **C-spine:** the American flag view and the medial branch at the waist of the C4 pillar.
  - The generator no longer lies on its back.
- **Approximate:** the targets were moved onto bone along the beam, and the nerves and midline ligaments are painted into the cross-sections. The arthrogram and epidurogram are placed contrast, not simulated. The leg's internal rotation is stood in for by the C's roll. The kit's syringe mounts its drawing-up needle backwards (the hip film fixes its own).
- Checked: `test/surgkit.test.js`; `npm test`; each film played in the app at its key steps (the Scottie dog, the lateral LP with the section, the loss of resistance, the arthrogram). The film agents also ran every step's frames for errors.

### Order of Operations Trainer — PR #92
A drill for the department's Method of Operation (`trainer/moo.js`: the eleven steps and their sub-steps, each with the ideas an answer must name), on the X-ray card beside the Protocol Trainer.
- **Questions** (`core/mooQuiz.js`): a step by its number and its number by its wording; what comes after and before; every sub-step of a step, in order; a sub-step's successor; a key term blanked; 21 situations ("the patient walks in carrying a bag..."); the steps or sub-steps to put in order; the whole routine from memory.
- **Marking** is by idea, not wording: a step is right when every one of its ideas is named (synonyms, a keyboard slip and word endings forgiven; IR, LMP, 3 exact). "Check the order" without the history is wrong. A wrong typed step is typed again correctly before the next question.
- **Spacing:** Leitner boxes counted in questions. A miss returns two questions later; a right answer goes 2, 4, 8... questions away. Four choices are offered only the first time a card is seen; from the third box answers are timed (20 s, 45 s for lists, 150 s for the whole routine). The whole routine waits for 15 answers. Progress is kept in the browser.
- Checked: `test/mooQuiz.test.js` (every step marks its own wording, paraphrases and missing ideas, list order, the deck, the spacing); in the app the choices, typed and retyped answers, ordering, the countdown, and progress kept across closing.

### Protocol polish — PR #91
This PR carries the elbow section below, and these:
- **Rooms:** each protocol names its room (`room` in protocols.json, the same as the Protocol Trainer's view rooms), and selecting it sets that room first. The AP clavicle stands at the wall, the hand sits at the flat bucky, the Rosenberg stands at the wall. The two trainers keep their own rooms.
- **The orange note under Select protocol is gone:** the approximate-view note, the centring limit and the caliper line.
- **At the wall stand an angled ray aimed through its point** moves the tube, not the patient. The AP axial clavicle's 25 degrees cephalad comes back to mid-clavicle.
- **Shoulder:** the Y view is rolled 142 degrees, as set by eye. The lateral humerus is taken in the Y position with the elbow bent 90 degrees.
- **Hand and wrist:**
  - Scaphoid: 20 degrees toward the elbow, collimated 4.5 x 6.5 cm to the scaphoid.
  - Ballcatcher: 20 degrees more oblique (roll 155), for the 1st MCP joint.
  - External oblique wrist: 15 degrees less oblique, for the pisiform-triquetrum joint.
- **Foot:**
  - AP foot: 15 degrees cephalad.
  - AP and oblique foot: toes to the calcaneus and the distal tib/fib, on 35 x 43.
  - Lateral foot: toes to the heel's soft tissue.
  - All three use an equalised display (`footEq`) so the hindfoot is not white.
  - Axial calcaneus: 40 degrees cephalad.
- **Rosenberg:** at the wall stand, the leg tilted 22 degrees so the front of the knee rests on the receptor, 15 degrees caudad along the plateau.
- **Chest:** adult PA, PA expiration and portable AP on 35 x 43 landscape, collimated 41 x 35. The child's AP and lateral are collimated to the lungs.
- **Skull:**
  - The lateral is centred on the whole head (it cut off the face and mandible), and all five skull views use a 24 x 30 field.
  - The Caldwells and Towne are aimed through their points.
  - The skull display is equalised on the anatomy alone, so the AP and PA show the vault, orbits and petrous ridges.
  - The child's skull centring point is re-measured.
- **Chest/abdomen/pelvis model:**
  - Its CT ends at the femoral necks, so both proximal thighs were grafted from the lower-extremity model, registered to its femurs (`build_cap_thighs.py`): 75 slices, 15 cm.
  - Landmarks and meshes are re-measured, the GI and contrast data are unchanged above the seam, and the films are cropped back to their anatomy.
  - Leg rotation now turns about the femur's own axis.
  - The cross-table lateral hip raises the other leg (`pose.lift`).
  - The pelvis, hip, lumbar and scoliosis techniques are recalibrated to DI about 0.
  - **The seam no longer reads as a fracture.** The graft eased the donor's femur onto the CAP's and dithered them over 16 mm, so the cortex jogged and the canal changed density in a band (150 HU in 8 mm). Now the CAP's last sections are carried down its own shaft, narrowing as they came, and the bone's outline, the cortex's and the canal's are morphed into the donor's by their signed distances over 7 cm (50 HU in 8 mm). The soft tissue's outline is blended over 10 cm. Above the seam the CAP is unchanged, voxel for voxel, so the GI and contrast data stand.
  - **Hip joints.** Each hip is a field joint about the femoral head (a sphere fitted where it faces the acetabulum): the femur and thigh turn whole, the pelvis and the other leg stay. Motions: rotation, abduction and flexion. The joint's own grid is at the model's voxels, the rest of that side at every other one (`field.outer`). The leg rotation (`pose.legs`, the Legs slider) now drives the hips' rotations, so the femur is not turned twice.
  - **Frog-leg lateral hip:** 45 degrees of abduction, 30 of flexion, 30 external; no longer approximate (the thighs end mid-thigh, so there is no knee to bend). **Lauenstein:** rolled 45, the hip flexed and abducted 45, so the thigh lies on the table. DI 0.0 and 0.3; the AP hips raised to 20 mAs (DI 0.3).
- **Judet obliques:** centred midway between the femoral heads (a new `acetabula` centring point), so the acetabula and proximal femurs are on the film. They use an equalised display windowed on the anatomy (`pelvisObl`) and are exposed to DI 0.
- **The Protocol Trainer's films** are drawn through the window of their own exposure. They had been drawn through the viewer's curve, seeded from whatever image the room last hung, and came out white or faint.
- **Exposures** recalibrated wherever a change moved them.
- **CT scanners rebuilt** (`ctModel.js`; the old builders are kept, unwired, in `ctRigLegacy.js`):
  - General Electrons Optimo CT660: a white face dished round the bore with a slim grey lip, a blue-grey body and a dark plinth, the blue gantry LCD in its tapering module, round keypads with the live timer, the Optimo and General Electrons badges. The table is a white cradle and pad on a dark tapered pedestal, with a handle at its foot.
  - Cannon Aqualion Precision: a round drum on two ear stands with a light blue-grey ring round its face, angled panels with the live read-out and lit blue keys, the crown LCD, red indicator lights. The table stands on a white bellows column.
  - The tube and detector arc turn inside the housing, in a dark cavity behind a translucent window in the bore. They used to swing in the bore beside the patient.
  - The table body now rises and falls with the couch top. The AP and Lat PoV buttons hide the housing at once.
  - About 58,000 triangles a machine, down from about 400,000.
- Checked in the room and the trainer, film by film.

## 2026-10-27

### The elbow turns round the trochlea — PR pending (protocol polish)
- **The problem:** the elbow bent at a plane 1.5 cm below the epicondyles, which cut through the radial head and the coronoid. Points in the crease took part of the turn, so both were torn off their bones and pivoted about the crease, and the lateral elbow (90 degrees) showed the forearm and humerus fused, with no joint space.
- **Flexion is a field joint** (`tools/measure_joints.py elbow_field`, `upperextremity.elboww.bin`):
  - The radius, ulna and every bone below them take the whole turn, the humerus none, and the soft tissue the blend of the bones nearest it.
  - The grid is the elbow alone, on the model's own 1 mm voxels. Each side's bone, and the cartilage and capsule within 3 mm of it on its own side of the joint space, is pinned to its piece's share.
  - Past the grid, whatever lies past a plane through the axis turns whole (`field.beyond`). This covers the forearm and hand wherever the roll and the wrist carry them.
  - The axis is fitted to the motion. A cylinder fitted to the trochlea and capitulum misses them by 3 mm, and turned about it the coronoid ran into the humerus by 50 degrees. So the fit is the line about which the forearm's joint surfaces keep their gap to the humerus from 13 to 143 degrees. It runs through (0.70, -3.36, 2.56), along (0.98, -0.18, 0.08), 15 degrees off the epicondyles' line.
  - The angle is anatomical: 0 is the forearm in line with the humerus. This arm rests 33 degrees flexed (measured on the shafts). So a lateral elbow's 90 is now a true 90; it was 123.
  - Straight, the notch no longer stays round the trochlea about any one line: the olecranon meets its fossa. So the forearm glides 5 mm off the humerus over the last 33 degrees (`m.glide0`). In the posed volume the gap between the forearm's bone and the humerus's, at its 0.5th percentile, is 4.7 mm as scanned, 3.1 mm at 0 and 3.7 mm at 90.
- **The forearm's roll** (pronation) stays a plain joint just below it (`forearm`), spread along the forearm as before. A field's roll would be one plain turn of everything.
- **AP elbow, both obliques, AP forearm and AP humerus** now straighten the elbow (`elbow.flex` 0). They were taken at the 33 degrees the arm was scanned in.
- **Bone mesh:** a rigid field (`field.rigid`: the shoulder and the elbow) gives a bone vertex the whole turn or none, read just inside the bone at rest. The shoulder's bone mesh no longer stretches tenfold at 90 degrees of abduction. A joint that only rolls no longer cuts a ring out of the ulna.
- Checked in the room: AP, oblique, lateral and radial-head elbows, the humerus and forearm views, the skin and bone meshes from 0 to 140 degrees and with the shoulder abducted. Tests pin the coronoid and radial head to their distance from the axis from 0 to 140 degrees and every forearm bone to the full turn. They also keep all but 1 % of the joint surfaces 1.5 mm or more off the humerus up to 90 degrees.

### Protocol Trainer — [#90](https://github.com/mrtethlab/RadSim/pull/90)
A second trainer in the X-ray card. The existing Trainer is renamed **Positioning Trainer**.
- **The requisition** (`trainer/requisition.js`, `trainer/cases.js`) is a fully detailed, seeded and fictional form:
  - the patient's demographics, health card, allergies, medications and pregnancy status;
  - the encounter (outpatient, inpatient bed, ED), priority and accession;
  - the referring physician, their office and the cc;
  - the exams requested, the reason for exam and a full clinical history.
  - There are 93 case templates. 20 of them carry several orders: the same patient and physician, each order with its own accession and reason for exam, up to four (a fall: ankle, tib/fib, knee, femur). They show as tabs above the form, and the series is planned across all of them. At least one case covers each line of the department's protocol list.
- **The worklist:** the student picks anatomy and views from the room's own chart. Each line of the hospital list is now a distinct projection: 49 were added to protocols.json, for 113 in all. Views a rigid model cannot truly make are marked approx.
- **Marking** (`trainer/hospitalProtocols.js`, `core/viewOrder.js`):
  - Protocol: missing views and views not needed. Combined lines share views (sacrum with SI joints), and either/or slots accept either view (SI or IS axial).
  - Order: priced lexicographically in three levels of cost:
    1. room changes between the four set-ups;
    2. moves of the patient (posture, or a turn of the body or limb, each counted once) or of the receptor around them (stood beside the leg for a horizontal beam);
    3. adjustments at the tube alone (re-angling, re-centring along the anatomy, re-collimating).
    The last ties go to the fewer degrees turned. So a leg on a stretcher has every view that needs only the tube adjusted taken together, along the limb, before it is moved.
    A patient who came on a stretcher neither stands nor sits: their wall-stand and seated views are taken on the stretcher with a free detector, in the marking and in the films. The best order is found exactly by Held-Karp over subsets, up to 13 views; past that, the given order is improved by moves and reversals.
- **Rooms (the x-ray room too):**
  - A fourth set-up, **seated**: the wall stand's bucky turned flat at a seated patient's elbow height, with a stool beside it. It is used for the finger, hand, wrist, scaphoid, forearm and elbow views, and, with the bucky tilted, for the superoinferior axial shoulder and the seated Merchant skyline.
  - **At the wall stand the patient stands on the floor.** The legs and whole bodies stand on their lowest point. The partial models stand at a 170 cm adult's heights: femoral heads 90 cm, T7 127, C4 147, nasion 160, a hanging elbow 105. The tube and bucky ride the column to the anatomy (25-180 cm), and the patient's up/down offset is locked. A protocol takes the tube to its landmark. A room change keeps the anatomy under the central ray. The Positioning Trainer, which marks centring by moving the patient, opens on the table.
- **The shoulder (the x-ray room too):**
  - The arm model has a shoulder joint: a weight-field joint like the neck's, centred on the humeral head. The head is a 2.3 cm sphere fitted where it faces the glenoid. The humerus and the arm below it turn; the scapula, clavicle and chest wall stay.
  - Its motions are rotation (internal +) and abduction, on sliders in the positioning panel.
  - The AP shoulders in internal (90 degrees) and neutral (45 degrees) rotation are now true views.
  - Both axials abduct the arm 90 degrees, with the body's long axis along the beam: supine and up through the axilla, or seated and down over the receptor.
    - The central ray runs along the glenoid's face. The face is measured on this model (a plane fitted to the scapula beside the head): 15 degrees medial or toward the elbow, and 13 degrees AP. So the joint space opens.
    - They are centred on a measured glenohumeral joint line, collimated 10 x 10 cm off the ribs, and exposed to DI about 0 with the equalised table.
  - The inferosuperior is taken on the free detector: a pose tilted onto the beam is shown there as the receptor standing against the top of the shoulder, with the tube level at the feet' side and the patient supine (the physics frame turned back by the tilt).
  - The superoinferior hangs turned over, so both axials hang anterior up. The marker sits on that side: as it reads for the inferosuperior, reversed (pronated) for the superoinferior.
  - The joint's weights: every arm piece counts as arm, however small (a speck by the elbow counted as chest wall tore the abducted arm's skin into spikes). The arm below the axilla takes the whole turn. Each bone takes its own piece's share exactly.
  - The scapular Y is a 58 degree PA oblique, measured so the beam lies in the plane of this model's scapula (it was rolled 45 degrees the wrong way). It has an equalised display table.
  - The arm model's chest-wall slab was solid muscle and fat where the source has lung. It whited the Y out, so when the model loads, the tissue inside the ribs' arc is made lung (`core/thoraxFill.js`). Every shoulder film now shows lung and ribs medially.
- **Ray casting, all films:**
  - Only the rays the collimated field (and any active AEC chamber) needs are cast.
  - The ray caster gets only the part of the volume the beam crosses (`VoxelPhantom.cropTo`: the edge rays clipped to the box, and the box's corners inside the beam; tested ray for ray against the whole volume).
  - A posed volume is first cut to what it holds, and the crop is laid out with the beam's main direction as its fastest axis.
  - An axial shoulder's ray cast went from 26 s to 1.2 s.
- **Films:** each chosen view is applied as the sandbox applies it, then exposed dry at an 800×1000 matrix with full processing. Films for a left limb are mirrored, and each carries a burned-in marker.
- **Pathology** (`core/pathology.js`) is stamped into the loaded volume for the exposure and put back exactly. The physics decides what each view shows:
  - the scaphoid waist line is clearest on the scaphoid view;
  - air-fluid levels appear on the erect abdomen only;
  - the pneumothorax is larger on expiration.
  - Lesions the model's resolution or crop cannot show are never drawn; those requisitions come out normal.
- Checked in the app on the scaphoid follow-up, pneumothorax, obstruction, shoulder trauma and four-order fall cases, and at phone width. 346 tests pass.

---

## 2026-10-25

### October uplifts — [#89](https://github.com/mrtethlab/RadSim/pull/89)
This PR carries the five sections below (ultrasound, pasting, skull, pediatric) and these:
- **CT colours:** the generic scheme is the default; the vendor scheme applies only when chosen.
- **CT film (44 → 64 steps):**
  - the detector's rows (64 × 0.625 mm) and how collimation picks them;
  - rows combined into slices;
  - helical z-interpolation;
  - slice thickness against interval, and their effect on noise, partial volume and reformats;
  - a chapter of twelve artefacts, each a simulated scan of the model reconstructed beside its clean twin.
- **X-ray film:**
  - **Angling for true length:** a CR at half a tilted part's angle restores its true length (101 % at 20° for a 40° tilt); the full tilt elongates it.
  - **Angling to clear overlap:** the higher structure's shadow moves farther.
  - The monitor reads R HAND PA (the model is a right hand).
- **All films:**
  - captions stay where they are placed while that spot still works;
  - a reading delay slows the step over a caption whose window is shorter than its reading time;
  - a logarithmic depth buffer stops the z-fighting;
  - `scale: null` hides the scale bar.
- **Fluoroscopy film:**
  - the bones and gut are hidden under an opaque skin (ribs flickered through);
  - the staff dose boxes stay inside the frame, and the camera follows the figure to 2 m.

### Ultrasound: the beam has width, and Doppler you can hear
Shadows were knife edges because each scanline was a single ray. Each line is now a beam (`core/beam.js`, docs/ultrasound.md §4.5–4.6).
- **Beam width.** Three rays across the slice through a fixed elevation lens, and lateral sub-rays that converge on the transmit focus and diverge past it. Each pays its neighbours' losses, so a shadow has a penumbra as wide as the beam, widening with depth and sharpest with the focus on the obstacle. A rib's 10–90 % edge is 0.4 / 0.9 / 1.1 cm at 5 / 8 / 12 cm (focus 8), and 0.4 / 0.5 / 0.8 with the focus on the rib.
- **Speckle** is complex, so its envelope is Rayleigh. The lateral PSF is two-way: transmit focus × dynamic receive.
- **Reverberation** off strong reflectors, with a coherence per material: dirty shadows and A-lines behind gas and lung, clean shadows behind bone and stones.
- **Fluid walls** follow Fresnel and Snell, giving edge shadows past the critical angle. Specular echoes fade as a wall turns away from the beam.
- **Side lobes and scan conversion.** A −34 dB side-lobe pedestal, and bilinear scan conversion through a cached map.
- **Gel and the frame clock.** Gel now fills the skin staircase's air slivers. The live loop counts the display in its frame budget: the 16 cm abdomen goes from 15 to 21 fps, and 12 MHz at 4 cm from 27 to 22 fps.
- **Doppler.** Everything was already there except audio. PW now plays its own spectrum (`core/dopplerAudio.js`): toward the probe in the left channel, away in the right, aliasing with the trace (*Audio* and *Volume* in the PW panel). Colour averages its autocorrelation over neighbouring gates, so a lumen fills solidly instead of as salt and pepper. The ultrasound toggles now show their on state.

**Checked:** in the app, before and after at six seats (RUQ liver/gallbladder, Morison's pouch, bowel gas, ribs, lung base, the aorta). Penetration is 21 / 17 / 12.5 / 8.3 / 5.4 cm at 2.5–12 MHz. The aorta PW still reads PSV 54–55, EDV 12, RI 0.78. Colour aliasing is 0 / 3 / 25 / 49 % at v_nyq 54 / 26 / 19 / 13 cm/s. `npm test` passes; the new beam and audio tests caught 10 of 10 re-introduced bugs.
### Long-length (pasting) studies: leg length, scoliosis, femur
Three protocols under **Long length**, at the wall stand or the table (the free detector has no tracking bucky: the protocols are off there, and the free-detector room is off while one is in). The field length is held at 43 cm on the 43×43.

**The console** (`pasting.js`), over the room set-up while a pasting protocol is in, with the real console's icons in RadSim's styling: **COI** (ruler, cm field, + / −), **accept superior**, **accept inferior**, **confirm**, **reset**, and its own CR ceph/caud slider. After confirm: *Image status: 0/X*, counting up as each image is taken.

**The geometry** (`core/pasting.js`): the angled-tube technique. The focal spot stays put and the tube only tilts, the bucky driving along under each field. A limit is where the central ray meets the receptor; confirm plans the images (43 cm each, at least 4 cm overlap, spread evenly from the upper limit to the lower, 2–3 for these studies, at most 5) and drives to the first. Holding the switch takes them all, re-tilting and stepping between; letting go leaves the study incomplete. Every image comes from one focal spot, so they join by receptor position with no parallax at any depth. The COI (height of the anatomy above the cover or tabletop) sets the magnification the stitched image's ruler and length are calibrated at.

**The stitch**: each image is read out with its own exposure's noise, then gain-matched over the overlap (an AEC ending each image differently) and feathered across it, and the long image goes through the console's processing once (equalised LUTs `pasteLimb`, `pasteSpine`), with a ruler burned in down the right edge. The EI is of the unmatched receptor dose.

**Checked:** in the app, all three studies at the wall and the table, manual and AEC, released early (incomplete), DI within ±1 at the chart technique; 12 new unit tests (geometry, image count, tile layout, stitch placement, gain matching, feathering, ruler); `npm test`, build.
### A Skull model at 0.6 mm, and the skull, sinus and facial views on it
A new **Skull** subject: the head down to C4 at 0.6 mm (307 × 357 × 387, 42 MB), from VSD 037's head
CT (62 F, postmortem; CC BY-NC 3.0), built by `services/compute/app/build_skull.py`.

**The source is not an ordinary CT.** It is an 8-bit secondary capture ("head masked"): HU ≈ value − 10
(calibrated on the same patient's 16-bit thorax series, which overlaps it from C4 down), so everything
under −10 HU is 0 and everything over ~245 HU is 255; only the bone (with a millimetre or two about it)
and the inside of the cranium were kept; the brain is missing from some twenty slices; dental fillings streak the
occlusal plane. So the model is part measured, part made:
- *measured:* the skeleton's shape (skull, mandible, sinus walls, mastoid cells, C1–C4) at 0.6 mm, and
  the brain (CSF where its own HU is low), its holes filled from the slices above and below;
- *registered:* the scalp, face, orbits, tongue, neck and airway are TotalSegmentator s1082's (the head
  and neck model's CT), registered onto this skeleton (affine, then a B-spline on the two skeletons);
- *by rule:* bone density from depth (the source saturates): outer 1.2 mm cortex (1500 HU), the next
  1.8 mm diploe (700), deeper cores (1150); the sinuses and mastoid cells are the source's zeros walled
  by bone in 24 of 26 directions; in the streak band the jaws and teeth are TotalSegmentator's outline
  (it read them through the streaks), the crowns enamel over dentin;
- the headrest, a ring and a rod by the head, and speckle are left out (each label's largest piece, its
  outline, thin shells outside it, nothing beyond the registered scalp behind the cranium).

**Set square.** The patient lay with the head tipped 10° and turned 6°; the model is turned so the ear
canals are level and the OML square to the long axis (45° of flexion from the scan: the orbits'
openings then lie level with the ear canals, and the PA's petrous ridges about the upper orbits, the
Caldwell's in the lower third). Every angle a textbook gives to the OML is the protocol's own.

**Views.** Head now has Skull (AP, PA, PA axial Caldwell 15° caudad, AP axial Towne 30° caudad, lateral),
Sinuses (Caldwell, Waters, lateral) and Facial bones (Waters, lateral), all on the Skull; Waters extends
the head 53° (OML 37° to the receptor), the laterals 7° (IOML across the receptor). Centring points
(`tools/skull_points.py`): nasion, acanthion, the ear canals' midpoint, 5 cm above it, the zygoma; palpation:
nasion, glabella, acanthion, inion, ear canals, mastoid tips. CT Head loads the Skull; CT dose: head.
The cervical spine views stay on the head and neck.

**Checked:** all ten head views exposed in the app at their chart technique (DI −0.6 to +0.5, 0.65–0.86 s
each); PA, Caldwell, Towne, Waters and lateral films looked at; a CT head scanned (scouts, 31 slices);
the skin and bones-only views in the room. `npm test` 286 pass; `npm run build`.

**Approximate:** the soft tissue is another man's, registered (Dice 0.71 on the skeletons); bone density
is by depth, not measured; the teeth are an outline; the neck's cut end is oblique after the turn.

### A pediatric whole-body model: an 11-year-old, skull to feet
A new **Pediatric (child, 11 y)** subject (`pediatric`), 348 × 188 × 946 at 1.5 mm (62 MB), skull to feet, arms at the sides.

**Where it comes from.** No open whole-body CT of a child exists: the VSD Full Body subjects are 17-95 (ages read from the folder names in each zip's central directory, by HTTP range requests, nothing downloaded), the TotalSegmentator dataset's youngest is 15. So it is a composite (`build_pediatric.py`):
- *the child's own trunk:* TCIA Pediatric-CT-SEG 2197048C (11 M, 140 cm, 48 kg, CC BY 4.0), C7 to below the lesser trochanters, picked from 160 series of 5-12 year-olds for no oral contrast, thin slices and a field that does not cut the hips. Kept: thorax, abdomen, pelvis, spine, ribs, proximal femurs, with their open physes and apophyses (bone is what the HU says, not forced over its label); its portal-phase contrast is re-assigned to blood;
- *head and neck* (s1082) from the C7/T1 disc: the neck at the child's vertebral scale, the cranium at a child's 53.5 cm head circumference, easing between up a neck lengthened 15 %;
- *girdles and arms* (z053, mirrored for the left): placed on the child's ribs rib by rib, let down to hang at rest, the arms turned to the side at the child's arm length. Only the side of the chest is replaced (the raised arms' shoulders and axillae); the child keeps its chest wall and back, and the donor's scapulae and clavicles are set into them as bone;
- *legs* (the shipped lower extremity, mirrored): hung from the child's femoral heads, the thighs drawn out to the child's outline at the seam, the femurs blended across it;
- *growth plates* cut into the grafted long bones (proximal humerus, distal radius and ulna, distal femur, proximal and distal tibia, proximal fibula).

**Seams.** In soft tissue or at a joint, except the femur (blended over 3.5 cm). The skin is blended across them (over the shoulders as signed distances), the thighs' soft tissue dithered, a new skin laid; donors' HU resampled with an anti-aliased box (a nearest pull of materials striped a lateral skull).

**In the app.** Subject lists, CT dose (trunk), a longer table travel along the body (75 cm: the head is 65 cm from the middle), landmarks, centring and palpation from the model's own labels (`tools/measure_pediatric.py`); six child protocols in the Chest, Abdomen / Pelvis and Head groups (AP and lateral chest, AP abdomen, AP pelvis, AP and lateral skull), each exposing at DI within ±1.

**Approximate:** an adult's face, teeth and hands scaled down; no physes in the hands, feet, elbow or distal fibula; the lateral chest has the arms down.

**Checked:** chest, abdomen, pelvis, skull, knee and wrist films and a CT slice in the app; skin and bone meshes in the room; `npm test` and the build.

### Process animations for every mode — [#88](https://github.com/mrtethlab/RadSim/pull/88)
An **Animation** button on each mode's card opens a film of that mode's whole process, start to finish.

**The player** (`anim/player.js`, loaded only when opened):
- Larger objects are 3D, the app's own equipment where it exists. Small things (atoms, photons, electrons, pixels) are 8-bit sprites. A pixelated camera zoom with a scale bar moves between the two scales.
- One caption at a time, placed by the highlighted thing and kept off the action and any panel.
- 8-bit synthesised sound effects, used sparingly.
- Chapters and steps to jump between. A step holds its last shot until **next**; **AUTO** runs on and loops.

**The films** (each frame is a function of step time alone, so jumping lands where playing would):
- **X-ray** (42 steps): tube internals, a tungsten field of heat, bremsstrahlung and characteristic events building the spectrum, filtration and collimation; tissue interactions by the app's own μ, kV and contrast, projection distortions, scatter and grids, barium; AEC, the flat panel to the ADC; matrix, histogram, VOI, LUT and window on the hand's own projection.
- **CT** (44): the app's gantry, slip ring, bowtie, detector; scout, axial/helical, pitch; a real sinogram, back-projection, filtering, iterative recon; HU, windows, MPR; bolus tracking, CTDI/DLP, mA modulation.
- **Fluoroscopy** (40): the C-arm; image intensifier physics and gains, magnification, the flat panel; pulsing, ABC, noise, recursive filter, LIH; collimation, DAP, barium, DSA, roadmap; staff scatter and protection.
- **Mammography** (40): Mo/Rh/W targets and K-edge filters, compression, CC/MLO, low-kV contrast, calcifications, grid, a-Se direct detector; images from the app's own projector; tomosynthesis.
- **Ultrasound** (40): piezoelectric probe, waves in a particle field, impedance, reflection, attenuation; A/B-mode, beamforming, TGC; resolution and artefacts; M-mode and Doppler; B-mode frames from the app's scan code.
- **DXA** (30): the Loonar scanner, K-edge dual energy, the two-equation solve on the app's own scan; ROIs, T/Z scores, LSC, the report.
- **IV placement** (34): anatomy, flow and gauge, tourniquet, antisepsis; the insertion from the app's own IV simulation; securing, complications, contrast through a power injector.
- **Model editor** (22): from CT slices to a voxel model, materials and μ(E), painting, and the same voxels imaged by x-ray, CT, fluoroscopy and ultrasound.

**Assets:** small images projected from the shipped models (`build_anim_images.py`), the CAP gut mesh (`build_gi_mesh.py`), breast gland meshes, DXA and mammography bakes run through the app's own code. `ct.js` and `iv.js` gained behaviour-neutral rig exports.

**Checked:** every film in the app, every step opened with no errors (loads 0.5–2.7 s); `npm test` 285 pass; build passes.

### Bones only, the fingers curl, the OEK 9800's panel — [#87](https://github.com/mrtethlab/RadSim/pull/87)
**Bones only.** A checkbox under the model hides everything but the skeleton in the 3D room (never the image).
- *The mesh* (`build_bone_mesh.py`, `<name>_bone.glb`) is cut from the shipped material volume, in the frame of every other mesh of the model, from the bone materials only. Cartilage is left out, so the joint spaces stay open. Each bone is closed by itself over 2 mm, never into cartilage or another bone, so a thin cortex's marrow no longer leaves the carpus as lace; crumbs are dropped. CAP, the chest and the head and neck keep only their segmentation's bones (`bone_labels.py` makes their label grids again and checks them against the shipped volume): enhanced vessels, calcified walls, the face's and neck's dense soft tissue and what filled the mouth are bone-dense but stay out of the bone view (they are still in the film). The postmortem models, which no segmentation covers reliably (TotalSegmentator found a fraction of z045's spine), lose what is not bone by shape: a piece under 0.3 solid (body-bag folds, tubes, strands) is dropped.
- *Posing* follows the volume's own rule for bone (`forwardBone`): rigid past a joint's plane, the patella by its rider, a digit by its share read inside the bone at its rest place. A triangle across two pieces is left out while bent.

**The hand's digits curl.** There are five upright sliders, 1 (the thumb) to 5, from −20 % extension to a fist at 100 %.
- MCP, PIP and DIP (the thumb's CMC, MCP and IP) move progressively, each with its own curve.
- Each digit is a measured field joint with band-coded share grids (`hand.digitN.bin`), read at the rest point and nested within a digit.
- The fist's MCP and CMC turns were solved so the fingers lie under their knuckles and the thumb across them.

**Display and x-ray.**
- *Automatic rescaling* now sets the response curve to the anatomy's VOI, which the histogram shades. It did nothing before: the curve was seeded only on a new image.
- *Edge enhancement* (was detail enhancement) is off by default. Both settings are now in Display · window / level.
- The scatter readout is one line. The marker critique and the CAP's leg-rotation note are gone. Orientation is locked on the square 43×43.

**The room.**
- No text sits behind View Options or the pull-out tabs in any mode. The tabs step aside on image views, which keep their settings.
- The tabs show their feature at work: chevrons running down, blue for saline, green for iodine, grey idle, yellow for barium, red for palpation.

**Fluoroscopy.**
- *Control panel:* the OEK 9800's own buttons and functions.
- *Flat-panel option:* a square receptor on the C-arm, and square monitors so its image fills them.
- *Layout:* one set of monitors (the docked viewer stands down while they are up); the C-arm window under the console; the grey notes gone.
- *Motion* is off by default; its window sits under Object · rotate / tilt.

**The Total Hip Replacement model is retired:** its files, the selector and editor entries, and its places in the build lists.

**Checked:**
- In the app: the bones-only view against the film with the wrist bent, the knee with its patella, and a fist; every mode's 3D and image views (each with an image) for overlaps; each tab's chevron state; the flat-panel monitors.
- `npm test`: 285 pass. The bone-mesh tests fail when a digit's share is read at the moved point or when the phalanges share a side.

### The tutorials, audited — [#86](https://github.com/mrtethlab/RadSim/pull/86)
Every tutorial was run end to end in the app, each goal performed through the controls, and each step's control checked on screen.
- **Function:** all nine run; every goal can be met. The checks that first failed were the harness's own (a typed CT value, a couch still moving); none was the tutorial's.
- **X-ray:** a new step for the joints; the room step adds the bucky that follows the tube, the floating tabletop and each room's SID; protocols now say they lay the patient out; the AEC chambers on the skin; the collimator's rotation; the grid's ratios and foci; the Foot.
- **Fluoroscopy:** the modelled C-arm in place of the photogrammetry scan; joints under the C-arm; the subtracted roadmap; new steps for the guidewire and the ankle reduction.
- **DXA:** restructured around the exam: three ways in (the intro is lit as a modal, not dimmed under the mask), the forearm, the exam's intake, and the follow-up judged on the learner's own LSC (it said the patient was never repositioned).
- **CT:** the ankle and foot protocols load the Foot. **Editor:** the Foot preset.
- Mammography, ultrasound and the IV's guided mode were already up to date (their features' authors wrote their steps).
- `tutorials.test.js`: every id a step names must be in the page, and each new feature must have its step (proved on a renamed id).
- **Barium, erect or lying is the room's:** the wall stand stands the patient up; the table, a free detector and the fluoroscopy stretcher lay them supine (or prone, by the roll). The stand buttons now show it rather than set it, so the study's gravity can no longer disagree with the room the patient is in.

### The ankle measured where it is — [#85](https://github.com/mrtethlab/RadSim/pull/85)
**The fault.** The leg's ankle landmark was the peak of the bone's cross-section profile; with the foot at 90° the hindfoot's bones fill that profile, and it sat 4 cm below the joint, on the calcaneus. The malleoli were searched for below it, so they landed on the calcaneus too; the AP ankle centred 3.5 cm low, the lateral ankle likewise, and the ankle bent about a point in the calcaneus.
- *The joint:* the ankle is now the tibiotalar joint, the first joint sheet met going down the tibia's own axis (`measure_landmarks.tibiotalar`; the subtalar is the next, 2.6 cm on). The sheets and the joint spaces are only read: no voxel of the leg changed.
- *What follows from it:* the malleoli (0.9 and 2.3 cm below the joint), the point midway between them (the ankle's pivot and the AP ankle's centre), the base of the 3rd metatarsal (now at the tarsometatarsal joint, not mid-shaft), the medial cuneiform, the base of the 5th, and the calcaneus (its body, under the subtalar joint).
- *Measured on the shafts:* the foot's inversion is read across the metatarsal shafts (it reached back into the tarsals' arch): it rests 8° inverted, 5° plantarflexed, as cross-sections of the shafts show.
- *The sole:* the Trainer and the tests judge "flat" on the foot's long axis (the one its flexion is measured from), not the line from the ankle to the 3rd metatarsal, which dips 13° more; the AP and oblique foot and toes take a tilt of −59° with 30° of plantarflexion.
- *The Foot* is cut again, now a true third of the leg above the real ankle; below its dome it is the leg voxel for voxel, joint spaces and all.

**Checked:** points marked on bone projections and material slices; the AP, mortise and lateral ankle, AP foot and lateral calcaneus films in the app; the ankle bending about the joint; `npm test`: 272 pass (the sole test fails at the old tilt).

### Twenty refinements across the modes — [#84](https://github.com/mrtethlab/RadSim/pull/84)
**X-ray, foot and ankle.**
- *Anatomical ankle:* `bake_pose --trim` took out what the leg's bake left (the foot rested 11° turned out and 10° inverted): every ankle slider now opens within 2° of 0. The Foot is cut again from it, its cut end domed.
- *Views:* the AP and oblique foot lay the sole flat with the leg raised as a flexed knee does (protocol poses take a tilt), no longer approximate; new AP and oblique toes (CR to the 3rd MTP joint, found as the gap along the 3rd ray) and axial and lateral calcaneus (CR to the calcaneal body, measured). The foot and ankle protocols load the Foot.
- *AP ankle:* an `ankle` LUT with latitude (equalisation, `core/equalise.js`): the foot standing end-on over the talus left 35 % of the film in the top tone band; now none.
- the collimator's screen shows its rotation; the protocols' 35×43 receptors read 43×43; the Trainer's tilt raises one end, to 75°.

**CT.** Ankle and Foot protocols, zeroed at the medial malleolus, load the Foot.

**Fluoroscopy.** An ankle ORIF case on the Foot: a Weber B distal fibula (traced from the voxels, cut by a 55° plane) reduced with forceps under AP, mortise and lateral screening, judged to 2 mm and 5° with the screening used. A 0.035″ guidewire steered through the contrast solver's vessel tree, imaged by the beam (its path length through steel at each spectrum bin); the roadmap is now subtracted, vessels white and the wire black.

**DXA.** The forearm (33 % radius of the non-dominant arm, the ulna measured on the volume, the intake's indications), and a precision assessment (RMS-SD, LSC = 2.77 × precision against ISCD minimums, from the learner's own repositioning) whose LSC the reports then use. It found two hip bugs: landmarks that did not follow the patient, and a coarse femoral-head search (neutral leg now reads 3 % higher, not 8 %).

**Mammography.** CC and MLO positioning (pull, fold lift, C-arm angle, rotation, nipple roll) on a patient of her own build, and the film graded P/G/M/I by measuring it: PNL, pectoral muscle to the PNL, its border and angle, IMF, nipple in profile, cut-off, CC vs MLO PNL within 1 cm. The MLO now projects superomedial to inferolateral (it was geometrically an LMO).

**Ultrasound.** Colour Doppler rebuilt as signal processing (ensembles, Kasai, wall filter, aliasing that wraps) and spectral PW Doppler (gate, angle correction, PRF capped by depth), with flow by vascular bed; a seat on the aorta reads PSV 53 / EDV 12 cm/s, RI 0.78.

**IV.** The back of the hand with its own technique: 22–24 G at 10–15°, a mobile vein, pain on probing, valves, joint and nerve sites, and contrast capped at 1.5 mL/s.

**Around the app.** A model that fails to load is said over the room with a retry; the local backend check stops after three misses; three.js and each room build into chunks of their own (the app core 257 kB).

**Found, not yet fixed.** The malleoli, the ankle landmark and the ankle's pivot sit 2–3 cm below the tibial plafond, on the calcaneus (the AP and lateral ankle centre low). (First put down to cartilage in the talus: that was a misreading of a summed projection; fixed in #85.)

**Checked:** each feature in the running app and on the production build (every room opens clean); `npm test`: 272 pass, with each new test proved by reintroducing its bug.

### A Foot model, cut from the lower extremity — [#83](https://github.com/mrtethlab/RadSim/pull/83)
A new **Foot** subject: the foot and the distal third of the tibia and fibula, cut from the lower
extremity, so a foot or ankle film loads a 4.8 MB volume instead of 50 MB.
- `build_crop.py` cuts the shipped leg a third of the way from the ankle joint to the knee and records the shift into the crop's frame (`data/crops.json`).
- `core/crops.js` derives the foot's ankle joint, landmarks, palpation and centring points from the leg's at load, keeping only what the box holds. A re-measured leg carries the foot with it.

**Checked:** the voxels around the malleoli, the 5th metatarsal base and the ankle landmark are identical in the foot and the leg after the shift; the ankle bends about the ankle; a Foot exposure images normally. The new `crops.test.js` fails if the landmark frame is swapped.

### X-ray room: bucky follows the tube, floating tabletop, turning collimator — [#82](https://github.com/mrtethlab/RadSim/pull/82)
**Room.**
- *Bucky:* it runs along its rails (the table's long axis, the wall stand's column) at 30 cm/s to follow the tube. The physics frame is the receptor's, so the tube and patient are placed relative to the bucky and exposures stay centred on it.
- *Tabletop:* at the table, moving the patient moves the top with them, under the tube and bucky.
- *Light field:* every room part casts shadows, so the field stops on what it hits instead of showing through the tabletop onto the base.
- *AEC:* the selected chambers appear on the patient's skin as light-blue boxes.

**Controls.**
- a collimator rotation slider, 90° either way with a 5° detent at square; the light field (which had turned the wrong way), the exposed field, the Trainer's field checks and the collimator box itself turn together, the tube above it still;
- receptors are 25×30 and 43×43 only (protocols that asked for 35×43 take 43×43);
- grids are 8:1 or 12:1, focused at 115 or 180 cm, with the nearer focus picked on a room or protocol change;
- SID limits are 80–130 cm at the table and 80–210 cm at the wall stand or over a free plate;
- the room selector is three small icons in a row at the bottom right.

At the table the SID is 100 cm against a 115 cm grid focus, so large fields show slight cut-off at their edges, more at 12:1.

**Checked:** in the app (bucky tracking at the table and wall, the panning top, shadows over the base, AEC on the skin, collimator rotation, SID limits, an exposure with the bucky moved); `npm test`: 194 pass.

### DXA: patient intake, a guided spine and hip exam, the Loonar table — [#81](https://github.com/mrtethlab/RadSim/pull/81)
Bone densitometry gains an exam to work through, beside free scanning, and moves ahead of Mammography on the home page.
- **Intake** (`dxaIntake.js`): a generated patient's questionnaire, each answer hidden until it is asked. The student accepts or delays; the scan must wait for possible pregnancy, barium within 14 days, iodinated contrast or nuclear medicine within 7, calcium taken today, or weight over the 159 kg table limit. Risk factors are never a reason to delay.
- **Exam** (`dxaExam.js`):
  - *AP lumbar spine:* centre the patient on the pad (they start 5–9 cm and 4–7° off), place the knee block, drive the laser to 1 in above the ASIS, scan;
  - *left hip:* swap to the foot holder (feet in 20°), drive the laser to 2 in below the greater trochanter, scan.

  SCAN says what is still missing.
- **Results:** the answers drive the bone (menopause age, steroids, aromatase inhibitor or ADT, fragility fracture, smoking, low BMI). The report carries the history and is read on the lowest T-score.
- **Room** (`dxaRoom.js`): a modelled Loonar Prodigee-style table (263 cm) with its pad, travelling arm, knee block and foot holder. The two photogrammetry tables (7 MB) are gone.
- **Scan:** timed to the Prodigee spec (4.5° fan, 30 s per region). The arm steps 2.4 cm between overlapping passes and the image builds pass by pass; ×5 fast-forward for practice.
- **Fixes:** the landmarks follow the patient along the table, and the laser is read in the table's frame.

**Checked:** the full exam in the app, every gate and the delay feedback; `npm test`: 194 pass, with new tests on the delay rules, the bone model and the scan plan.

### Fluoroscopy: joints, a modelled C-arm, a monitor cart — [#80](https://github.com/mrtethlab/RadSim/pull/80)
**Joints in fluoroscopy.** Every joint slider (knee, ankle, elbow, wrist, neck, jaw) now works in fluoroscopy. The pose is made in the posing workers and handed to the pulse workers before their next pulse (`fluoro.js` `syncPose`); until then the monitor keeps the last pose. Fluoroscopy never poses on the main thread.

**The C-arm.** The dark photogrammetry scan, with its loose fragments, is replaced by a modelled machine after the General Electrons OEK 9800 / Elite (`carm.js`). Each part is posed by the machine's own joint chain, so nothing separates through orbital, tilt, flip-flop, lift, extend or wig-wag.
- tilt now sits outside orbital, as on the real machine (`core/carmPose.js`), with a test holding the beam formula to the chain;
- orbital is ±95° (it was ±115°), so the C never leaves its holder;
- the column stands 125 cm from the beam axis; in the scan it stood inside the C.

**Also in the room:**
- a monitor cart past the foot of the table, showing the live and reference images with a status bar;
- the patella rides the knee, keeping the patellar tendon at its rest length (about 0.75 of the flexion early, 0.6 at 90°), with a test on the tendon;
- the staff-dose point stands by default at the C-arm's control head, about 1.6 m from the beam;
- a carbon-fibre table on a pedestal at the foot, so the C reaches under it.

**Speed.** Slider to new image went from 1.45 s to 0.7–0.8 s, including the 250 ms wait for the slider to settle:
- handoff to the pulse workers is 50–100 ms, from about 550: they take only the patient's box (a 60° knee: 91 of 181 MB), transferred rather than copied;
- the crease is solved by the Illinois method; a one-thread knee pose went from 890 to 690 ms, voxel for voxel the same;
- the pool shares the plan's pass and folds in slabs with a halo. A test poses a two-joint limb both ways and fails, 119 voxels off, without the halo.

**Checked:** live, a knee at 60° and a lateral C-spine with the jaw opened then the neck flexed 40°; `npm test`: 189 pass.

### Open joint spaces, a new leg, the jaw, knee positioning — [#79](https://github.com/mrtethlab/RadSim/pull/79)
**Joint spaces.** `joint_space.py` finds the gap between two bones on the CT, from curvature sheets between dense plates and label sheets between named bones. The sheets ride through the bake and are cut to a cartilage width at the end; the hand's joints are cut from their own measures. The PA hand, ankle mortise and C-spine laterals and obliques now show open joints.

**Leg, arm and foot.**
- the leg is now z035 (30 F, healthy young bone) at 1 mm, with textbook ankle and foot rolls;
- the arm is rebuilt at 1 mm with seeded bone labels, its rolls following the epicondyles; the lateral forearm is landscape with the elbow at 90°;
- *the foot is carried whole through the bake.* The bake turned only what lay below the ankle's plane, and this pointed foot had its heel above it, so the foot broke at the midfoot. Now markers in the bone give the forefoot's rigid turn, the whole foot turns by it about the talar dome, and the sole is squared to the tibia (20° of eversion corrected);
- the ankle and foot skin is relaid without fins or ledges, and the hand that lay on the hip is cut away.

**Jaw.** A "Mandible" slider for the open-mouth odontoid: a field joint hinged at the condyles that glides forward as it opens (`core/jointPose.js`), so the chin drops instead of pressing into the throat. Everything below stays still, including the laryngeal air column.

**Knee.** The AP is at −23° and the lateral at −117° of roll, both measured on this leg; the femur views use the same. The Trainer gains "Knee · 2 views".

**Checked:** films for every view, traced and in the app; skin renders from all sides; knee and ankle landmarks re-pinned to the bone; `npm test`: 184 pass.

---

## 2026-10-24

### Room set-ups, a new tube, realistic modes, phones throughout — [#78](https://github.com/mrtethlab/RadSim/pull/78)
**X-ray room set-up.** A Room panel picks Wall stand, Table or Free detector (the original room).
- *Wall stand:* the room's physics frame is stood upright by one rotation, so the physics is unchanged. The SID defaults to 180 and the barium study goes erect.
- *Table:* a floating tabletop with rails, a bucky tray and a pedestal.
- *Real OID:* the tabletop (5 cm) and the stand's cover (3 cm) go through `restHeight()`, so their magnification and air gap are in the image and the readout.
- *New tube:* ceiling-suspended on a telescoping column, with a touchscreen collimator showing the live field, SID and filter. Camera orbit, Tube POV, marker drag and palpation all work through the room frame.

**Realistic X-ray / Realistic CT.** Two experimental home cards force the Python GPU engine, the High DR matrix and the realistic CT detector with every feature on. Online they are greyed out ("Local only") and on phones desktop-only; the engine, resolution and detector controls now appear only in these modes.

**Phones.**
- `touch-action:none` on the 3D view fixes rotate against page scroll on iOS, with pinch zoom and two-finger pan;
- IV has a phone layout with a touch pad for traction, rotate and advance;
- the Trainer opens on its chooser, and the tab bar no longer shows over the home screen.

**Checked:** `npm test`: 182 pass, build clean; in the browser on desktop and a 375×812 phone.

---

## 2026-10-23

### IV: fishing for a vein, side-wall entry, kinder rules, a real flush — [#77](https://github.com/mrtethlab/RadSim/pull/77)
Changes to the IV mode from its first review.

**Technique.**
- *Fishing:* with the needle in the skin but short of the vein, Q/E turns it about the entry point, and it can be pulled back and advanced again.
- *Side-wall entry:* with traction held the vein stays put; without it the vein rolls off as fast as it is pushed.
- *Across the vein* is judged where the vein is punctured, so fishing can correct a bad entry. Traction is needed only until then.
- *Kinder rules:* out-of-order steps cost points only when critical; the port cap can come off any time before the syringe; the Teggaderm passes when it covers the site and the catheter's wings.
- *Bug fix:* a catheter already in the vein before the flash showed left the Flashback step unfinished and threading refused. Lowering the angle now completes it.

**Look and feel.** A PosiFlusher-style syringe in a tear-open sleeve, flushing half as sensitive to the mouse, glove fingertips, the angle as a number in Assessment, and, on harder difficulties, veins that come and go along their length so the path has to be found by touch. The camera eases between views.

**Checked:** `npm test`: 182 pass; the fishing and flashback tests fail with the old behaviour back. The procedure was run in the browser.

### IV placement: a new mode for peripheral IV cannulation — [#76](https://github.com/mrtethlab/RadSim/pull/76)
A new **IV Placement** mode, after CT on the home page, built from the IV Simulation Mode design doc.
- **Procedure:** 21 steps at three sites on the existing arm and hand models: the antecubital fossa, the radial forearm and the dorsal hand.
- **Modes:** Guided (a checklist, out-of-order steps blocked), Practice (flagged live, scored at the end) and Assessment (no hints, pass/fail). Difficulty sets how much of the veins shows, down to palpation only.
- **Catheters:** 20G, 22G and 24G.
- **Prep table:** every supply, each opened in ministeps: the swab torn and drawn out, the IV pack peeled and its seal broken, the flush pouch torn open and the syringe uncapped, the spent needle into the sharps container.
- **Insertion:** the vein tents, flattens and rolls under the needle. The angle must be 15–30° to pierce, then lowered to ≤10° once the flash shows to thread. Going across the vein (45° or more) fails the attempt; a steep thread catches on the back wall.
- **Blood and flush:** blood backs up the extension set slowly past the needle and fast once it is out. The flush needs a pull-back first and is judged against the gauge's rated flow (3, 6.5 or 10 mL/s).
- **Scoring:** the design doc's error table, out of 100, with a debrief, a timeline, an insertion trace and a cross-section cut along the needle.

**Checked:** `npm test`: 177 pass, 31 for the IV engine, each new test failing with its bug put back; the full procedure run in the browser at all three sites.

### Hand: anatomical soft tissue, and films that show it — [#75](https://github.com/mrtethlab/RadSim/pull/75)
**Why.** The hand's soft tissue was a uniform shell on the skeleton (5 mm round every phalanx, 9.5 mm round the palm), so the fingers were waisted at every shaft and the palm as thin in front as behind. The extremity LUT's detail processing mapped the tissue into the bone's range, so the fingers read as bare bone.

**The model** (`build_hand.py`):
- the rays are found on the bone and each knuckle is snapped to the narrowest section near its joint gap;
- the palm's cover is 18 / 10 / 6 mm palmar / side / dorsal, with a 22 mm thenar and 20 mm hypothenar;
- the fingers follow their bones at about twice their width, taken from the user's adult reference films, and only narrow from the web to a round tip;
- the border knuckles, which stood 1.1 and 0.75 cm proud on the lateral, are held within 3 mm of rays 2 and 3;
- the wrist and forearm are ellipses on each slice, morphing into the palm over 25 mm;
- layers of skin, fat, muscle and tendon.

Fingers three bone-widths wide, and straight tubes about each finger, were tried with the user and rejected.

**The film.** A new `hand` LUT for all 8 hand-model protocols, without DR detail processing (it smeared the cortex) and windowed so the finger envelope shows grey.

**Checked:** DI −0.38 to +0.37 on the 8 protocols; the hand series passes at its ideal setup and the wrist series on positioning; landmarks and centring re-measured (the bones moved 6.8 mm in the new crop); `npm test`: 157 pass.

---

## 2026-10-22

### Joint posing across a pool of workers — [#74](https://github.com/mrtethlab/RadSim/pull/74)
Follow-up to #73: a joint pose is now made by several CPU cores at once.
- **Split:** `poseVolume` (`core/jointPose.js`) became a plan pass, independent output slices and the crease fold, so any split gives the same volume.
- **Pool** (`core/poseWorker.js`): up to 6 workers on desktop, 2 on phones and iOS, handed 16 chunks each as they come free (at 3 a worker, the chunk holding the knee's crease took 0.9 s while the rest idled). No SharedArrayBuffer, which GitHub Pages cannot enable; with no worker the pose is made on the page as before.
- **Bug fixed:** each worker now remembers which model it holds. After switching subject and back, a worker held the other model and the pose silently fell back to the page, freezing it.

**Measured** in the app, one worker → six: lateral knee 1302 → 671 ms, knee 90° 2441 → 797 ms, AP foot 833 → 318 ms, neck 2261 → 683 ms, knee 90° plus ankle 6480 → 2498 ms. The volume is byte-identical to a single pass.

**Checked:** `npm test`: 156 pass; a new test poses in 2, 5 or 9 chunks in any order and fails if a chunk's slices are misplaced.

### Joint posing: 2–11× faster, posed ahead of the exposure — [#73](https://github.com/mrtethlab/RadSim/pull/73)
**Why.** The first film of a bent joint took 2–4 s (lateral knee 3714 ms, AP foot 2960 ms), nearly all of it resampling the volume into the pose; the ray-cast is about 300 ms either way.

**Fixes** (`core/jointPose.js`):
- *Round-off bug:* a point a joint does not move came back as (p − c) + c, off in the last bit, so the whole proximal limb counted as moved and took the slow path. It now returns p itself.
- *Faster paths:* rows outside the moved region are copied with their vacated stretches zeroed; inside it, only coarse cells holding moved tissue are searched; chains skip the crease solve beyond its reach; crease smoothing uses running sums.

**Latency.** A pose is cached by its angles as applied, so a protocol's and the Trainer's identical poses share an entry. Posing starts as soon as the joints are known (a protocol picked, a Trainer view opened). The cache is capped at 480 MB, 160 MB on phones. `radsimQC.timing()` reports an exposure by phase.

**Results.** Voxel for voxel the same on 12 poses. In Node, knee 25° 2253 → 993 ms and knee 45° plus ankle roll 40841 → 3697 ms. In the app, posing takes 1302 ms (lateral knee), 833 ms (AP foot) and 433 ms (lateral elbow), and the Trainer's ideal films are ready before the exposure.

**Browser compatibility**, audited statically (run in Chromium only): WebGL 2 makes Safari 15 the floor, with everything working from Chrome 105, Firefox 121 and Safari 15.4. `dvh` gets a `vh` fallback, `-webkit-backdrop-filter` and a `color-mix()` fallback are added, and the phone cache budget covers every iPhone and iPad.

**Checked:** `npm test`: 155 pass; the two new tests (an unmoved point comes back bit for bit, a roll keeps the tissue at its crease) fail with their fix reverted.

### Limb models, three new series, joint rolls and a neck — [#71](https://github.com/mrtethlab/RadSim/pull/71)
**One patient, one part.** The arm and leg models are rebuilt from one healthy patient (z053) by `build_limbs.py`:
- each limb is separated from its neighbours along the skin, with tubes and sheets pared off;
- the leg is at 1 mm, so the lateral foot shows its tarsals as a true lateral;
- the soft tissue is flat or convex, never concave, with at least 2 cm over every bone (easing to 1 cm at the wrist and ankle). The medial epicondyle no longer pierces the skin;
- both limbs are baked into the anatomical position, palm up and the foot at 90° to the leg (`bake_pose.py`).

**Display.** A new `limb` LUT gives the extremity films transparent grey soft tissue with the bone detail clear: no detail processing, and headroom above the densest bone. This also removes the elbow's line artifact.

**Series.** The Trainer gains foot ×3, elbow ×4 and cervical spine ×6, with palpation marks for the head, neck and arm.

**Joints.**
- *Rolls:* the wrist, elbow (pronation and supination spread along the forearm), knee and ankle now roll, and the ankle inverts. This allows a pronated hand or a mortise ankle.
- *Skin:* dorsiflexing the ankle no longer domes the skin or tears the heel into it. The room's skin is drawn taut over a bend and folds on the crook's bisector inside it. The bones keep their exact rigid map.
- *Neck:* the head and neck model flexes, extends, tilts and rotates. Each point turns by its own share of one rotation, read from a weight grid made from the CT's labels:
  - the skull and jaw turn whole;
  - C1 to C6 turn progressively less;
  - C7 and the shoulders stay still.
- *C-spine judging:* the Trainer's C-spine views now judge the chin. The AP views want it raised about 10°, measured from this patient's incisor–mastoid line.
- *Performance:* posing runs in a Web Worker, sliders move in 5° stations, and the last three poses are cached. Dragging went from about 7 fps to 0 ms per input.

**Clean-up.** The GPU-only hand and shoulder models and the 1 mm lumbopelvic model are gone. The line-pair gauge shows again.

**Checked:**
- every new view passes at its ideal setup;
- the chart recalibrated within ±1 DI;
- the neck checked in projections and on the room mesh at flexion 40°, extension 50°, tilt 30° and rotation 60°;
- `npm test`: 153 pass. The new tests fail when their fixes are reverted.

---

## 2026-10-21

### X-ray: Palpate drawer, 43×43 receptor, resolution under Simulation — [#69](https://github.com/mrtethlab/RadSim/pull/69)
- **Palpate drawer:** the Trainer's Palpate… menu is now in the x-ray sandbox too, as a **PALPATE** pull-out under BARIUM. Each landmark measured on the subject (ASIS, crests, jugular notch, styloids, malleoli…) toggles a red mark on the skin that follows the patient. A subject with none has the tab dimmed, with the reason on hover.
- **43×43 receptor:** added beside 25×30 and 35×43. It takes a square matrix, so its pixels stay square.
- **Detector resolution:** the ray-cast matrix moved from Detector to Simulation, beside the compute engine that pays for it.

### Trainer: films that look like the textbook's — [#68](https://github.com/mrtethlab/RadSim/pull/68)
**Lateral L-spine.** The ideal lateral L-spine field was 33 cm wide and the film was a flat white band:
- *Why the field was so wide:* "midcoronal" had been measured as halfway between the skin front and back, which on this deep abdomen lies in front of the vertebral bodies.
- *Fix:* the spine laterals now centre on the vertebral column (measured on the bone) and require only the column, from the front of the bodies to the spinous processes. The lateral lumbar field is 20 × 37 cm.
- *Why the film was flat:* a strip of thin tissue at the back of the field pinned the auto-window.
- *Fix:* the spine laterals take their display window from the middle of the field, as DR body-part processing does. The bodies, discs and spinous processes now read at full contrast.

**Other fields fixed:**
- the wrist (metacarpal bases, forearm along the film: the arm is turned 25° to line it up);
- the ankle (23 cm long, not 30);
- the AP and lateral T-spine.

**Grading.** Collimation is graded per axis:
- within the inch (and half an inch) passes;
- open by up to half the ideal field again is marked;
- open beyond that is a repeat.

Positioning allows 2° in any axis, and the mortise takes its textbook 15–20° range.

### Home card and a Contrast Tutorial — [#67](https://github.com/mrtethlab/RadSim/pull/67)
- **Home card:** Trainer sits beside Open in its style; the amber ▶ is for tutorials only. "Barium" became "Barium Tutorial".
- **Contrast Tutorial:** the injector steps left the CT tutorial for a 13-step Contrast Tutorial on the CT card. It covers a vascular subject, scouts, the injector, agent, site and circulation, bolus-tracked timing, the study, and reading the phase.
- **Tutorial scrolling fix:** tutorial targets hidden in the scan-group table's horizontal scroller now scroll into view.

### Trainer mode — [#62](https://github.com/mrtethlab/RadSim/pull/62), [#63](https://github.com/mrtethlab/RadSim/pull/63), [#65](https://github.com/mrtethlab/RadSim/pull/65)
The sandbox let a student do anything and judged only the exposure. The Trainer, entered from the X-ray
home card, takes a routine series view by view as a practical exam does. The steps are:
1. position the patient (roll, tilt, turn, place on the table, bend the joints);
2. centre the field on the named point;
3. collimate to an inch beyond the required anatomy and place the side marker;
4. expose.

Each film is then marked on position, central-ray angle, centring distance, required anatomy, collimation
and marker. The faults are drawn on the film, and a reference film made with the ideal setup hangs beside it.
- **Series:** hand ×3, wrist ×4, ankle ×4, chest ×2, thoracic and lumbar spine ×2: 17 views.
- **Centring points:** measured on each model's bone where Bontrager, Lampignano and McQuillen put them, for
  example the 3rd MCP joint for a PA hand, the midpoint of the malleoli for an AP ankle, and T7 for a PA chest.
  T7 cross-checks against a disc count from L4–L5 at the iliac crest.
- **Palpate…:** marks bony landmarks (ASIS, iliac crest, styloids, malleoli, jugular notch…) in red on the skin
  over the measured bone.
- **Joints:** the limb models now bend at the wrist, elbow, knee and ankle. One map moves the voxel volume
  the x-ray traces, the mesh and every landmark. A hand or wrist must have its 3rd metacarpal in line with the
  distal radius, and the scanned hand rests 26° ulnar, so the student radially deviates it. The scaphoid
  view needs 15–35° of ulnar deviation. The lateral elbow and knee protocols now expose flexed.
- **Side markers:** a marker can be laid face down. A PA trunk film is hung as if facing the patient, so its
  marker must be pronated; on every other view a pronated marker reads backward and is marked wrong.

Checked in the app:
- Every ideal setup passes.
- A face-up marker on the PA chest, a pronated one on the lateral, and the hand left at its rest deviation
  each fail with the reason.

### Smooth skin for every body model — [#64](https://github.com/mrtethlab/RadSim/pull/64)
Every model but the hand showed the voxel staircase in its skin, because its mesh was cut from a
0/1 mask without smoothing. The other eight models now get the hand's treatment, built from the shipped
volumes:
- a blurred occupancy of the patient alone;
- marching cubes at about 2.6 mm, then Taubin smoothing;
- one skin tone, written in linear colour as glTF expects.

The physics never reads the mesh, so images and doses are unchanged.

## 2026-10-10

### CT size-specific dose and Dose Check — [#60](https://github.com/mrtethlab/RadSim/pull/60)
CTDIvol is the dose to an acrylic phantom whoever is scanned. The planned range's water-equivalent
diameter is now measured on the anatomy the scan will image (rays across five slices, weighted by
attenuation relative to water) and CTDIvol is corrected by the AAPM Report 204 fit: the default
chest/abdomen/pelvis measures 32 cm, so 11.0 mGy CTDIvol is 12.6 mGy SSDE. Dose Check (NEMA XR 25,
AAPM values) flags a series over 80 mGy head or 50 mGy body CTDIvol, or over 1000 mGy accumulating at
one level (repeat or overlapping series, a monitoring level fired many times), and START then asks
for confirmation.

### Fluoroscopy dose-rate limit — [#59](https://github.com/mrtethlab/RadSim/pull/59)
On the large lumbar subject the automatic brightness control had railed at 110 kV / 10 mA, about
170 mGy/min at the reference point, roughly twice the 88 mGy/min any fluoroscope may deliver in
normal mode. The mA is now clipped at that ceiling and the control climbs in kV alone; the rate
readout says LIMIT. A lower pulse rate buys more mA per pulse (4.7 mA at 15 pps, 9.4 at 7.5).

### Fluoroscopy staff dose and the tube over the table — [#57](https://github.com/mrtethlab/RadSim/pull/57)
The fluoro room showed the patient's reference air kerma and nothing of the operator's dose. Scatter
is now worked out from where the beam enters the patient, strongest back toward the tube and weakest
through the patient, to the eyes, thyroid, trunk and legs of an operator who chooses a side, a distance
and their lead (apron, collar, glasses, ceiling shield, table skirt), with an effective dose by the
two-dosimeter (Niklason) method. The C can now be turned over the table. Measured on the lumbar
subject: tube under the table, eyes 1.1 and legs 6.0 µSv in 3 s; over it, 6.6 and 1.1. On a lateral
the tube side's eye dose is 6.5 times the detector side's. The patient's skin dose is taken at the
real entrance rather than the reference point: raising the column 25 cm leaves the console's air
kerma unchanged and multiplies the skin dose by 5.2, and the source-to-skin readout warns under 30 cm.

## 2026-10-09

### Side markers — [#54](https://github.com/mrtethlab/RadSim/pull/54), [#55](https://github.com/mrtethlab/RadSim/pull/55)
There were no L/R markers, so neither the wrong-side error nor the collimated-off error could be
taught. In x-ray, an R or L lead letter lies on the receptor: dropped at the field edge or dragged in
the room, it prints white only inside the collimated field, and reads correctly on the film as hung
whatever the roll. Each exposure is then judged: no marker, collimated off or clipped, wrong side
on an AP or PA (from the patient's actual roll), wrong letter on a lateral (named for the side to the
receptor), on the midline, or over the anatomy of interest. A trunk fills its field, so an edge
marker lying on the flank is accepted; the warning needs the letter over tissue and inside the
central part of the field. Fluoro orients its image on the display, so it gets an electronic R worked
out from the geometry that follows every flip and turn; moving the patient toward their right
moves the spine toward the R, flipped or not.

### X-ray patient dose — [#52](https://github.com/mrtethlab/RadSim/pull/52)
The x-ray console showed the detector's dose (EI, DI) and nothing of the patient's. Each exposure
now reports the entrance surface dose (skin kerma on the central ray, with backscatter), the
dose-area product, and a running DAP total for the patient, repeats included. The focus-to-skin
distance is found on the central ray as the caliper finds thickness, and the AEC's delivered mAs is
used, not the backup. The scale is a typical tube output (50 µGy/mAs at 1 m at 80 kV): the chain's
own units come from the EI calibration and are about a quarter of a real tube's. Measured: PA chest
0.28 mGy and 0.2 Gy·cm²; half the field halves the DAP and leaves the ESD; a 31 cm pelvis charted to
100 mAs reads 13.6 mGy, which is what that technique costs. A tutorial step asks for a tighter
field and checks the DAP fall.

### Audit 2, group 1: bugs across the modes — [#50](https://github.com/mrtethlab/RadSim/pull/50)
A PA chest hung mirrored, with the heart on the viewer's left: the display mirror now follows the
roll each image was taken at. On a frozen ultrasound image the knobs re-scanned under the FROZEN
label and left the calipers on new anatomy; gain, dynamic range and TGC now act on the frozen
frame, and anything that changes the acquisition unfreezes first. DXA compares each scan with the
previous scan of the same site, classifies under-50s by Z-score per ISCD, and its report names the
male reference it uses for men. CT counts the bolus-tracking exposures in the study DLP, shows the
unmodelled gantry tilt as n/a, and Quick mode keeps quantum noise on. Space on a focused dropdown
no longer fires the rotor, a focused slider no longer swallows the fluoro pedal, and an arrow key
no longer turns the tutorial page while it moves the table. Also: the mammo QC slab's dose, the
fluoro alarm acknowledge, and two dead tutorial targets, now guarded by a test. Each new test was
checked by putting its bug back.

### CT HU offset and noise floor — [#48](https://github.com/mrtethlab/RadSim/pull/48)
The CT preview read soft tissue about 130 HU low. Checked pixel by pixel against the phantom's
own HU, the reconstruction itself is exact: a water cylinder comes back within 0.2 % in every
detector mode. The scan group, however, still had the 25 cm head field from the previously
loaded patient, so on a 40 cm abdomen every projection was truncated. The SFOV now widens to fit
a new patient, and the scan table warns when a patient is wider than the field. That exposed a
second bug: the detector's electronic noise grew with mAs, so on thick patients a quarter of the
mAs raised the noise only 1.4×. Electronic noise is now fixed, while the dynamic-range clip that
draws metal streaks stays relative to the beam (streaking unchanged). Noise was recalibrated in
the proper field: about 15 HU in the preview and 13–14 HU in the full reconstruction for the
default abdomen. #42's figures had been measured in the truncated field.

### Radiograph display centred on the LUT — [#46](https://github.com/mrtethlab/RadSim/pull/46)
Thick parts beside raw beam (AP pelvis, cervical spine, skull) displayed washed white: the
auto-window's low end was set by the thin tissue at the edge, so the anatomy filled only the
top fifth of the grey scale. The low end now rises just far enough for the median anatomy to sit
on the exam LUT's centre, capped so no more than about an eighth of the anatomy burns out.
Scored on the same exposures of all 40 protocols, the anatomy's tonal spread went from 0.62 to
0.91 on an AP pelvis, 0.64 to 0.81 on AP cervical and 0.39 to 0.84 on a lateral skull. No exam got
worse, and hands, feet and the chest are unchanged.

### Cervical spine centred on C4 — [#45](https://github.com/mrtethlab/RadSim/pull/45)
The cervical landmark had been sitting on C1. With the arms raised in this CT the neck's bone
section narrows at the atlas, so both cervical views were centred 4.8 cm high. The CT's own
vertebra labels (seven masks, about 0.4 MB, fetched with a new `--only` option) were
registered to the model (99.8 % of label voxels land on bone), and the landmark is now the C4
vertebral body. AP cervical is read by caliper like the trunk: this neck measures 18 cm, so mAs
goes from 12.5 to 50 and the film reads DI −0.6 (it read −8.4 on C1). Lateral cervical stays an
approximate view, because at C4 the beam crosses both raised arms.

### Docs — [#43](https://github.com/mrtethlab/RadSim/pull/43)
The README was UTF-16 and described a prototype; it now covers the seven modes, the live site,
running and testing, and where the patients come from. The DXA tutorial gained steps for
driving the arm to the laser and for the foot brace, and its mineral-loss figures were
re-measured (L1–L4 T +1.6 → −1.7 at 30 % → −2.8 at 40 %).

### CT quantum noise calibrated and on — [#42](https://github.com/mrtethlab/RadSim/pull/42)
Measured with a new QC hook (the same scan with and without photon statistics, subtracted):
the full 512² reconstruction already read a clinical 11–13 HU in a default abdomen, but the
quick preview, which is what you see by default, read about 40. Its photon base was raised to
match, giving 11.5–13.3 HU, with a quarter of the mAs doubling it as it should. Noise is now on by
default.

### Ultrasound measurement — [#41](https://github.com/mrtethlab/RadSim/pull/41)
A centimetre depth scale with the focal-zone marker, calipers on the frozen image (a 3.00 cm
separation reads 3.01 cm), and six exam presets.

### Fluoroscopy workflow and a readable spine — [#40](https://github.com/mrtethlab/RadSim/pull/40)
The live and reference monitors float over the room instead of scrolling away with the
controls. Dragging the live image floats the table, the scroll wheel and arrow keys drive the
C-arm, and LIVE LOCK (not a real machine feature) holds the beam on. For anatomy: a new 1 mm
lumbar-spine-and-pelvis subject with bone kept as eight density grades instead of two, a
flat-panel display curve, recursive noise reduction, edge enhancement, and 8× the detector
quanta at unchanged technique and dose. An AP spot film now shows pedicles and spinous
processes, and a 15° oblique moves the pedicle as it should. The 1.5 mm source CT still limits
the finest posterior detail.

### Dose readouts follow their controls; lead K-edge — [#39](https://github.com/mrtethlab/RadSim/pull/39)
A FILM press that found the fluoro workers busy left every later pulse dosed and filed at 12×;
the boost now belongs to the one pulse. DAP now counts the field the shutters leave rather than
the whole iris. Mammography glandular dose now follows the Dance method, so the target/filter
counts. Lead's 88 keV K-edge is modelled, and its todo test became a real one.

### Protocols choose their AEC chambers — [#38](https://github.com/mrtethlab/RadSim/pull/38)
Standard chamber choices per exam. The lateral pair over the lungs for a PA chest is the one
that matters: on the centre chamber a chest burns out at DI +6.3.

## 2026-10-08

### Technique chart calibrated — [#36](https://github.com/mrtethlab/RadSim/pull/36)
At chart technique the 40 x-ray protocols read DI −7.6 to +8.8, and a KUB and an AP pelvis of
the same patient at nearly the same mAs read 10 DI apart. Every protocol was exposed in the
app and the same exposures re-read under each candidate fix, which found four causes. The
exposure index took the brightest 2 % of the field to be raw beam, wrong when the field has
none; it now compares against the open beam. The scatter fog followed the mean primary, which
the thinnest tissue at the field edge dominates (2.5× the abdomen's own signal on an AP
pelvis, behind a grid); it now follows the median. The EI read every exam's thinnest anatomy;
it now reads the lung fields for chest and the median anatomy elsewhere, as DR systems do. The
trunk subject is 31 cm thick against the chart's 22 cm adult; trunk and skull entries now
state their thickness, and the console measures the patient along the central ray and scales
mAs to match, on screen. The chart mAs was then calibrated per exam, the AEC re-based on a
uniform phantom (a chest on the wrong chamber now burns out the lungs, as it should), and the
trunk laterals re-centred on the vertebral bodies. Result: 35 of 40 exams within ±0.8 DI. Not
calibrated, and said why: AP/lateral cervical (landmark at C1; arms raised in the CT), lateral
forearm/elbow (arm against the trunk), lateral lumbar −1.6 (600 mAs ceiling).

### Legs turned at the hip — [#34](https://github.com/mrtethlab/RadSim/pull/34)
The CT volume has the legs in neutral, so each femoral neck points about 20° forward of the
table and projects foreshortened. Each femur is now cut out of the volume (a 3 cm ball
around the head separates it from the acetabulum) and turned about its own head, so the
joint stays seated while the pelvis stays put. The head centres are measured by the landmark
tool and checked on orthogonal slices. AP pelvis sets the legs 15° in; the DXA femur defaults
to 20° in (the foot brace), with a control to show what happens without it. Measured: the
lesser trochanter stands 2.0 / 1.2 / 1.0 / 0.8 cm proud of the shaft at 30° out / neutral /
15° in / 25° in. DXA neck BMD is 0.934 / 0.757 / 0.701 at 20° out / neutral / 20° in, so the
default hip report now reads osteopenia (neck T −1.3). Also fixed: a protocol that loaded a
new subject lost its kV to the subject default (AP pelvis went out at 120 kVp, not 80).

### X-ray protocols position the patient — [#32](https://github.com/mrtethlab/RadSim/pull/32)
Protocols used to set only the technique: a lateral chest was exposed supine and labelled AP,
29 of 40 projections loaded no model, and nothing was centred. Each projection now has a
subject, a roll, a tube angle and an anatomical landmark to centre on; the patient is moved so
the landmark sits under the central ray. Landmarks are measured from the models' own bone by
`tools/measure_landmarks.py` (joint-space valleys; bones counted per slice for the hand and
arm; the pelvis midway between the ASIS and the symphysis). Checked by tracing the posed
phantom: single-bone joints land within 0.15 cm of the central ray. Five views that a rigid,
straight limb cannot produce are flagged approximate on screen.

### CT dose readout and HU ROI — [#31](https://github.com/mrtethlab/RadSim/pull/31)
CTDIvol, DLP and an effective-dose estimate per scan group and per study; a draggable HU
region of interest on the slice viewer. Noise and dose now share one definition (effective
mAs = mA × rotation time ÷ pitch) — pitch had been missing from the noise model. Measured:
a quarter of the mAs raises noise 2.03×, doubling the pitch 1.414×.

### Unit-test harness — [#30](https://github.com/mrtethlab/RadSim/pull/30)
Node's built-in test runner, no dependencies. Pins the numbers that had only ever been
checked by hand (detector noise, K-edges, DXA level finding and hip regions, the CT clock).
Every fixed bug was re-introduced to prove the suite catches it. The runner refuses to pass
if no tests ran. The tests gate the Pages deploy and run on every pull request.

### Load each room's assets on entry — [#29](https://github.com/mrtethlab/RadSim/pull/29)
The home screen cost 9.7 MB on the wire; it now costs about 0.37 MB. Rigs, models and sounds
load when their room is first opened. Fixed four things that had only worked because
everything was preloaded (fluoro hung, x-ray could expose an empty table, CT timing could fall
back to a guess, and overlapping subject loads raced). The public site no longer polls for a
local compute backend.

### Correctness fixes — [#28](https://github.com/mrtethlab/RadSim/pull/28)
- **Ultrasound** echoes now pay attenuation both ways; penetration fell from 19 cm to 6.4 cm
  at 12 MHz, in line with real probes.
- **CT** multiphase scans fire each group at its own moment in the bolus.
- **DXA** hip diagnosis uses the lower of the femoral neck and total hip, per WHO/ISCD.
- **X-ray** a failed exposure no longer locks the console.

### Audit
A full review of missing features and improvements across all modes. One headline finding
(uncompressed volumes) was disproved on checking; the rest were acted on above or recorded
as open in `SUMMARY.md`.

---

## 2026-08 — Bone densitometry — [#27](https://github.com/mrtethlab/RadSim/pull/27)
The DXA mode: a scanned densitometer room, lumbar L1–L4 and proximal-femur analysis, and a
General Electrons Loonar-style report.
