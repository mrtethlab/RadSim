/* X-RAY FILM, chapter 6: the exams, and what each is for. Why two views; the chest and what is found
   on it; erect or supine; PA or AP; the abdomen; reading a fracture; checking a repair; joints; a
   child's growth plates; a request and its views. Every film is the app's own ray-caster through the
   shipped anatomy, the disease stamped into the tissue (core/pathology.js), at the exam's own
   technique (scripts/build-anim-xray.mjs). */
import { gallery, table } from '../../kit/gallery.js';

export function exams(api, S) {
  const P = S.pics, T = (g, n) => P.tile(g, n), { px, span } = api;
  const steps = [
    gallery(api, {
      title: 'Two views', dur: 17, scale: '1 cm', fadeIn: 0.4,
      pics: [{ src: T('limb', 'patella.ap'), label: 'AP' }, { src: T('limb', 'patella.lat'), label: 'LATERAL', at: 5.5 }],
      marks: [[1, 5.5, 0, [0.34, 0.36, 0.34, 0.2]], [6.5, 11, 1, [0.32, 0.38, 0.2, 0.22], 'lime']],
      caption: [
        { from: 0.5, to: 5.5, text: 'A film flattens the body onto one plane. From the front, this kneecap lies over the femur: a break is easy to miss, and nothing says how far apart its halves are.' },
        { from: 5.5, to: 11, text: 'From the side the gap is plain. Two views at <b>right angles</b>: each shows what the other hides.' },
        { from: 11, to: 17, text: 'One view is no view. For a long bone, the joint at each end is included too.' },
      ],
    }),
    gallery(api, {
      title: 'The chest', dur: 16, scale: '10 cm',
      pics: [{ src: T('chest', 'pa'), label: 'PA' }, { src: T('chest', 'lat'), label: 'LATERAL', at: 7 }],
      marks: [[0.5, 3.5, 0, [0.12, 0.08, 0.76, 0.68], 'cyan'], [3.5, 7, 0, [0.38, 0.3, 0.28, 0.45]], [8.5, 12, 1, [0.62, 0.14, 0.12, 0.36], 'cyan'], [12, 16, 1, [0.26, 0.5, 0.2, 0.28], 'lime']],
      caption: [
        { from: 0.5, to: 3.5, text: 'The commonest of all x-ray exams. Air makes its own contrast: the vessels stand white against the lungs.' },
        { from: 3.5, to: 7, text: 'A full breath in, no rotation, the shoulder blades clear: then the heart’s size and edges can be trusted.' },
        { from: 7, to: 12, text: 'The lateral opens the space behind the breastbone...' },
        { from: 12, to: 16, text: '...and the lung behind the heart and below the domes, hidden on the PA.' },
      ],
    }),
    gallery(api, {
      title: 'What the chest film finds', dur: 22, scale: '10 cm',
      pics: [{ src: T('chest', 'pa'), label: 'NORMAL', c: 'lime' }, { src: T('chest', 'pneumonia'), label: 'PNEUMONIA', at: 3 }, { src: T('chest', 'pneumothorax'), label: 'PNEUMOTHORAX', at: 8.5 }, { src: T('chest', 'effusion'), label: 'EFFUSION', at: 14.5 }],
      marks: [[3.5, 8.5, 1, [0.08, 0.5, 0.32, 0.28]], [9, 14.5, 2, [0.07, 0.12, 0.2, 0.62], 'cyan'], [15, 22, 3, [0.06, 0.58, 0.36, 0.24], 'orange']],
      caption: [
        { from: 0.4, to: 3, text: 'The same patient, and three diseases of the right lung.' },
        { from: 3, to: 8.5, text: '<b>Pneumonia</b>: air spaces full of fluid, white where there should be black, with the vessels lost in it.' },
        { from: 8.5, to: 14.5, text: '<b>Pneumothorax</b>: air outside the lung. Beyond its thin edge, black, and no vessels at all.' },
        { from: 14.5, to: 22, text: '<b>Pleural effusion</b>: fluid sinks to the base and climbs the chest wall; the sharp angle beside the diaphragm is gone.' },
      ],
    }),
    gallery(api, {
      title: 'Erect, or lying down', dur: 14, scale: '10 cm',
      pics: [{ src: T('chest', 'effusion'), label: 'ERECT', c: 'lime' }, { src: T('chest', 'effusionSupine'), label: 'SUPINE', c: 'orange', at: 5 }],
      marks: [[1, 5, 0, [0.06, 0.58, 0.36, 0.24], 'lime'], [6, 14, 1, [0.08, 0.14, 0.34, 0.6], 'orange']],
      caption: [
        { from: 0.4, to: 5, text: 'The same fluid in the same chest. Erect, the beam runs along its <b>level</b>.' },
        { from: 5, to: 14, text: 'Supine, it spreads in a sheet behind the lung: a faint haze over one side. Fluid falls and air rises, so an erect film shows both best.' },
      ],
    }),
    gallery(api, {
      title: 'PA, or AP', dur: 14, scale: '10 cm',
      pics: [{ src: T('chest', 'pa'), label: 'PA 180 cm', c: 'lime' }, { src: T('chest', 'ap'), label: 'AP 100 cm', c: 'orange', at: 5 }],
      marks: [[1, 5, 0, [0.36, 0.42, 0.35, 0.34], 'lime'], [6, 14, 1, [0.34, 0.4, 0.42, 0.36], 'orange']],
      caption: [
        { from: 0.4, to: 5, text: 'Facing the detector (PA), the heart lies near it, and from 180 cm it is magnified by less than a tenth.' },
        { from: 5, to: 14, text: 'On a stretcher (AP), the heart is farther from the detector and the tube is near: magnified by about a quarter. A normal heart can look enlarged.' },
      ],
    }),
    gallery(api, {
      title: 'The abdomen', dur: 19, scale: '10 cm',
      pics: [{ src: T('abdomen', 'supine'), label: 'NORMAL', c: 'lime' }, { src: T('abdomen', 'sboSupine'), label: 'BLOCKED, SUPINE', at: 4 }, { src: T('abdomen', 'sboErect'), label: 'BLOCKED, ERECT', at: 9.5 }],
      marks: [[4.5, 9.5, 1, [0.5, 0.26, 0.48, 0.42]], [10, 19, 2, [0.54, 0.28, 0.46, 0.4], 'cyan']],
      caption: [
        { from: 0.4, to: 4, text: 'In the abdomen everything is nearly the same density: gas, fat and calcium draw the outlines.' },
        { from: 4, to: 9.5, text: '<b>Small bowel obstruction</b>: loops wider than 3 cm, blown up with gas above the blockage; little gas beyond it.' },
        { from: 9.5, to: 19, text: 'Stand the patient up and the fluid in each loop settles flat: <b>air–fluid levels</b>, step above step. Air under the diaphragm on this view would mean a perforation.' },
      ],
    }),
    gallery(api, {
      title: 'Reading a fracture', dur: 20, scale: '1 cm',
      pics: [{ src: T('limb', 'tibia.ap'), label: 'OBLIQUE' }, { src: T('limb', 'femur.ap'), label: 'SHORTENED', at: 4.5 }, { src: T('limb', 'forearm.lat'), label: 'BOTH BONES', at: 9 }, { src: T('limb', 'tibia.lat'), label: 'DISPLACED', at: 14 }],
      marks: [[0.8, 4.5, 0, [0.36, 0.26, 0.24, 0.13]], [5, 9, 1, [0.3, 0.18, 0.3, 0.14], 'orange'], [9.5, 14, 2, [0.36, 0.33, 0.3, 0.12], 'cyan'], [14.5, 20, 3, [0.32, 0.27, 0.32, 0.12], 'pink']],
      caption: [
        { from: 0.5, to: 4.5, text: 'The report describes a line. Its <b>direction</b>: transverse, oblique, spiral, or in several pieces.' },
        { from: 4.5, to: 9, text: 'Muscle pulls the ends past each other: overlap, white where bone lies on bone, and a <b>shorter</b> limb.' },
        { from: 9, to: 14, text: 'Two bones tied at both ends are like a ring: look for a second break, or a dislocated joint.' },
        { from: 14, to: 20, text: '<b>Displacement</b> and angulation, always of the far piece, and always on both views.' },
      ],
    }),
    gallery(api, {
      title: 'Checking the repair', dur: 17, scale: '1 cm', ar: 1.05,
      pics: [{ src: T('hand', 'colles.pa'), label: 'BROKEN', c: 'orange' }, { src: T('hand', 'colles.lat'), label: 'TIPPED BACK', c: 'orange', at: 2.5 }, { src: T('hand', 'cast.pa'), label: 'SET', c: 'lime', at: 7.5 }, { src: T('hand', 'cast.lat'), label: 'IN PLASTER', c: 'lime', at: 8.5 }],
      marks: [[3.5, 7.5, 1, [0.2, 0.48, 0.42, 0.26], 'orange'], [9.5, 17, 3, [0.2, 0.48, 0.42, 0.26], 'lime']],
      caption: [
        { from: 0.4, to: 7.5, text: 'A fall on an outstretched hand: the end of the radius breaks and tips toward the back of the wrist, a <b>Colles’ fracture</b>.' },
        { from: 7.5, to: 17, text: 'Pulled straight and held in plaster, it is filmed again: is it aligned? And again in a week or two: has it slipped? Films through plaster need a little more exposure.' },
      ],
    }),
    gallery(api, {
      title: 'Implants', dur: 11, scale: '10 cm',
      pics: [{ src: T('pelvis', 'normal'), label: 'BEFORE' }, { src: T('pelvis', 'tha'), label: 'HIP REPLACED', at: 3 }],
      marks: [[4, 11, 1, [0.17, 0.36, 0.22, 0.62], 'cyan']],
      caption: [{ from: 0.4, to: 11, text: 'Metal is the easiest thing to see on a film. The whole implant is included, tip and all: its angle, any loosening round it, a crack beside it. The two sides are compared.' }],
    }),
    gallery(api, {
      title: 'Joints', dur: 13, scale: '10 cm', ar: 1.2,
      pics: [{ src: T('handfull', 'normal'), label: 'NORMAL', c: 'lime' }, { src: T('handfull', 'ra'), label: 'RHEUMATOID', at: 3 }],
      marks: [[4.5, 13, 1, [0.3, 0.3, 0.5, 0.22], 'orange']],
      caption: [
        { from: 0.4, to: 4.5, text: 'Arthritis is judged on the bone’s edges, its density, and the space between: cartilage does not show, only the gap it keeps.' },
        { from: 4.5, to: 13, text: '<b>Rheumatoid arthritis</b>: the bone beside the knuckles thins and its margins are eaten away, on both hands alike. Both are filmed, for comparison.' },
      ],
    }),
    gallery(api, {
      title: 'A child is not a small adult', dur: 15, scale: '1 cm',
      pics: [{ src: T('limb', 'knee.ap'), label: 'ADULT' }, { src: T('child', 'knee'), label: '11 YEARS', at: 2.5, c: 'cyan' }],
      marks: [[4, 15, 1, [0.26, 0.33, 0.52, 0.32], 'cyan']],
      caption: [
        { from: 0.4, to: 8.5, text: 'Bones grow at a plate of cartilage near each end. On a film it is a dark line right across the bone: <b>normal</b>, not a break.' },
        { from: 8.5, to: 15, text: 'It is also the weakest part, where a child’s bone gives first. And the exposure is a child’s: smaller field, less mAs, usually no grid.' },
      ],
    }),
    table(api, {
      title: 'The request and its views', dur: 16, fadeOut: 1.2,
      rows: [
        ['COUGH, FEVER?', ['CHEST PA', 'LATERAL'], 'yellow'], ['CHEST PAIN, BREATHLESS?', ['CHEST PA ERECT'], 'cyan'], ['BLOCKED BOWEL?', ['ABDOMEN SUPINE', 'ERECT'], 'orange'],
        ['WRIST, FALL?', ['PA', 'OBLIQUE', 'LATERAL', 'SCAPHOID'], 'lime'], ['ANKLE, TWISTED?', ['AP', 'MORTISE', 'LATERAL'], 'pink'], ['HIP, FALL?', ['AP PELVIS', 'CROSS-TABLE LATERAL'], 'peach'],
        ['SHOULDER, FALL?', ['AP', 'SCAPULAR Y', 'AXIAL'], 'blue'], ['KNEE, WORN?', ['AP STANDING', 'LATERAL', 'SKYLINE'], 'violet'],
      ],
      caption: [
        { from: 0.5, to: 8, text: 'Each question has its views, each made to throw one part clear of the rest.', corner: true },
        { from: 8, to: 16, text: 'Quick, cheap, everywhere, and a very low dose: the first image for most of medicine’s questions.', corner: true },
      ],
    }),
  ];
  void px; void span;
  return { title: 'The exams', steps };
}
