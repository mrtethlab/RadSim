# MRI mode

One patient at a time, from the request to the last image: screening, preparation, positioning,
landmark, console, debrief. Two scanners (1.5 T and 3 T) and four exams (brain, lumbar spine,
right knee, liver), with a time-of-flight angiogram and gadolinium as options on the brain.

Status: **shipped**, with a tutorial; no animations yet.

## 1. The exam

| Step | Zone | What has to be done |
|---|---|---|
| Request | II | Exam, field strength, options; two identifiers |
| Screening | II | The safety form. Every yes needs the right action (look up the device, orbit x-rays, ask, take off, hold). A hold ends the exam |
| Preparation | II–III | Gown, pockets, cannula, breath-hold practice, the ferromagnetic detector, the way into the room (a steel ward chair is stopped) |
| Position | IV | Head or feet first, the coil and its plug, ear protection, alarm ball, arms, pads |
| Landmark | IV | Table up, laser on the mark, Set, ISO, out of the room, door shut |
| Scan | III | Localizer, plan each measurement, start, look at the images, end the exam |

`NEED` in `src/mri.js` lists what is missing at each step, and the next button names it. A landmark
more than 60 mm off is refused, since the part would be outside the even field.

The **tutorial** (`MRI_STEPS` in `src/tutorial-content.js`) takes a plain brain exam through all of it in
32 steps, always with the same patient (`PRACTICE_SEED`): a welder with a nicotine patch and a crooked
head. Each step first calls `bring(part)` in `src/mriPractice.js`, which does whatever was skipped before
it, the right way, and keeps whatever the learner did. So any step can be skipped, or gone back to, and
the exam is always ready for the one showing.

## 2. The console

- **Planning** (`src/mriDesk.js`): three localizer viewports. The stack is dragged to move and turned by
  its handles, and the orientation is written as consoles write it (`T > C -12.0`). Auto align, Centre,
  Copy slices from, Reset.
- **Parameter cards**: Routine, Contrast, Resolution, Geometry, System, Physio, Sequence, with TA, voxel,
  PAT and relative SNR along the top.
- **Refusals** (`conflicts` in `src/core/mrSequence.js`): TE before the first echo or after the last, TR
  too short for the slices, TI, stimulation, SAR, a breath-hold over 22 s. Each comes with changes that
  resolve it, one click each. `test/mr-protocols.test.js` applies them from spoiled versions of every
  protocol and checks that they do.
- **Running**: adjustments, breathing commands, the contrast delay, the measurement, reconstruction. In
  real time, at 2×, 5× or 10×, or straight to the images. Stop starts the measurement again; the alarm
  ball pauses it.
- **Liver phases**: the arterial, portal venous and delayed phases chain from one injection, each centred
  on its time.
- **Images** (`src/mriViewer.js`): 1, 2 or 4 up, reference lines, window by dragging, b-values and echoes,
  ADC, MIP and MPR.

## 3. The physics

| File | What it holds |
|---|---|
| `core/mrTissue.js` | Proton density, T1, T2, T2\*, fat fraction, ADC, flow and gadolinium uptake for each tissue at 1.5 and 3 T, with sources; the map from the x-ray and CT materials to these tissues |
| `core/mrSequence.js` | Timing (scan time, echo spacing, slices to a TR), signal of each sequence, SAR, nerve stimulation, SNR, refusals |
| `core/mrRecon.js` | One slice through k-space: slice profile, coil sensitivity, chemical shift, T2 blur along the echo train, fold-over, ghosts, noise, inverse FFT |
| `core/mrGeom.js` | Oblique slices, the patient's tilt, drawing one stack on another image, judging a prescription |
| `core/mrSound.js` | The sound, worked out from the gradient switches through the coil's resonances, and its level in dB(A) |

The helium compressor's chirp is a recording, `public/sounds/mri/coldHead.wav`: five beats at 72 a minute,
stereo. It was raised 11.9 dB and its ends were overlapped by 16 ms so that it loops without a click. The
file carries 50 ms of the loop's other end at each end (`COLD_PAD` in `mriAudio.js`), because the browser
resamples a file as it decodes it.

Images are computed when they are asked for, in up to three workers (`mriEngine.js`, `mri-worker.js`).
Nothing is a stored picture: change TE and the contrast changes.

STIR needs fat's T1 and the TI to agree. Fat is 288 ms at 1.5 T and 371 ms at 3 T (Gold 2004, the source of
its T2 in a fast spin echo too), and the protocols use a TI of 180 and 230 ms. With 343 ms and 160 ms, fat
at 1.5 T came out brighter than muscle.

## 4. The models

Built by `services/compute/app/build_mr_*.py`, one byte a voxel, each value a tissue or a mixture.

| Model | From | Built on it |
|---|---|---|
| `mrbrain` 0.7 mm | Colin 27 Average Brain 2008 (MNI); below the skull base, TotalSegmentator s1082 | Tissue mixtures from the atlas's own scans |
| `mrknee` | VSD Full Body z035 | Cartilage, menisci, ligaments, tendons, fluid |
| `mrtrunk` 1 mm | TotalSegmentator v2 s0913 | Discs, thecal sac, cord and roots, renal cortex and medulla, bile ducts |
| `mrpatient` (room only) | VSD Full Body z045, and the head above | Gown, hair |

Credits and licences:

- **Colin 27 Average Brain, Stereotaxic Registration Model, 2008 high resolution.** Copyright (C)
  1993–2009 Louis Collins, McConnell Brain Imaging Centre, Montreal Neurological Institute, McGill
  University. Permission to use, copy, modify, and distribute this software and its documentation for any
  purpose and without fee is hereby granted, provided that the above copyright notice appear in all copies.
  The authors and McGill University make no representations about the suitability of this software for any
  purpose. It is provided "as is" without express or implied warranty. (Holmes et al. 1998, JCAT 22:324;
  Aubert-Broche et al. 2006, NeuroImage 32:138.)
- **TotalSegmentator dataset v2**, CC BY 4.0. Wasserthal et al. 2023, doi:10.5281/zenodo.10047292.
  Subjects s0913 and s1082, relabelled and resampled.
- **VSD Full Body**, z035 (CC BY-NC 3.0) and z045 (CC BY-NC-SA 3.0), relabelled and resampled.

## 5. Not modelled

Motion from a restless patient, metal artefact, spectroscopy, functional and perfusion imaging, cardiac
gating. No pathology: every exam is of healthy anatomy.
