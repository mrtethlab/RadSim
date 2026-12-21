/* ============================================================================
   MR EXAMS — what is scanned, how the patient lies, and the program of measurements.

   Each exam names its model (public/models/mr*), the coil and the way in, the skin landmark the
   laser is set on, and its measurements in order. A measurement is a protocol for core/mrSequence.js
   plus a slice stack in the MODEL's millimetres (`at`): where it belongs on straight anatomy. The
   console opens it straight on the scanner's axes instead, off by however the patient happens to
   lie, and the operator lines it up on the localizer.

   Values are ordinary clinical ones for a 3 T whole-body scanner; `lo` carries what changes at
   1.5 T: half the bandwidth for the same chemical shift, longer TE for T2* and diffusion, longer
   times where half the signal has to be earned back.
   ============================================================================ */
import { stack } from './mrGeom.js';

const TSE = { type: 'tse', refFa: 150, phFov: 1, phRes: 0.8, phOS: 0, gap: 0.1, normalize: 1, fatsat: 'none', nex: 1, pat: 1, bw: 220 };
const GRE = { type: 'gre', phFov: 1, phRes: 0.8, phOS: 0, gap: 0.2, normalize: 1, fatsat: 'none', nex: 1, pat: 1, bw: 260 };
const EPI = { type: 'epi', phFov: 1, phRes: 1, phOS: 0, gap: 0.1, normalize: 1, fatsat: 'fs', pat: 2, pf: 0.75, bw: 1560, dirs: 3, nex: 1 };
// the first look: three planes in a quarter of a minute, everything else is planned on it
const LOC = (fov, base = 256) => ({ ...GRE, type: 'gre', sequential: 1, tr: 8.6, te: 4, fa: 20, base, phRes: 0.7, fov, thk: 7, gap: 1, slices: 9, bw: 320 });

export const EXAMS = {
  brain: {
    title: 'MRI brain', region: 'head', model: 'mrbrain', icon: 'head',
    order: 'MRI brain without contrast', reason: 'New headaches, normal examination.',
    dir: ['HFS'], coil: 'head', support: 'Knees over a wedge, head deep in the coil',
    coilGeom: { kind: 'head', c: [0, 15, 5], R: 125, L: 130 },
    landmark: { name: 'Glabella, between the eyebrows', short: 'Glabella', o: [0, 15, -8], body: 'glabella' },
    pose: [6, 5, 4], loc: { planes: ['sag', 'cor', 'ax'], c: [0, 15, 12] },
    extra: { angio: 'mra', contrast: 'post' },
    plan: { sag: 'Along the midline on the transversal and the coronal, ear to ear.', ax: 'Square to the midline, level front to back under the corpus callosum. Vertex to foramen magnum.' },
    steps: [
      { id: 'loc', name: 'localizer', loc: 1, p: LOC(260) },
      { id: 't1mpr', name: 't1_mprage_sag_iso', at: ['sag', [0, 12, 4]], phase: 'r', want: 'T1, whole brain in 3D, reformatted in any plane',
        p: { type: 'mprage', tr: 2300, te: 2.98, ti: 900, fa: 9, base: 256, phRes: 1, phFov: 1, phOS: 0, fov: 256, thk: 1, gap: 0, slices: 176, bw: 240, pat: 2, normalize: 1, fatsat: 'none' },
        lo: { tr: 2200, te: 3.7, ti: 900, fa: 8, bw: 170, base: 256, thk: 1 } },
      { id: 't2', name: 't2_tse_tra_4mm', at: ['ax', [0, 14, 12]], phase: 'r', want: 'T2: fluid bright, white matter dark',
        p: { ...TSE, tr: 6400, te: 100, etl: 14, base: 448, phRes: 0.8, phFov: 0.8125, fov: 220, thk: 4, gap: 0.2, slices: 30, bw: 220, pat: 2 },
        lo: { tr: 5600, te: 98, base: 384, bw: 150, thk: 5, slices: 25, refFa: 160 } },
      { id: 'flair', name: 't2_tirm_tra_dark-fluid', at: ['ax', [0, 14, 12]], phase: 'r', want: 'FLAIR: T2 with the CSF nulled, lesions beside it stand out',
        p: { ...TSE, tr: 9000, te: 90, ti: 2500, etl: 14, base: 256, phRes: 0.9, phFov: 0.8125, fov: 220, thk: 4, gap: 0.2, slices: 30, conc: 2, bw: 340, pat: 2, fatsat: 'fs', refFa: 150 },
        lo: { tr: 8000, ti: 2370, bw: 200, thk: 5, slices: 25, etl: 13, refFa: 160 } },
      { id: 'dwi', name: 'ep2d_diff_3scan_trace_tra', at: ['ax', [0, 14, 12]], phase: 'q', want: 'Diffusion: where water cannot move, as in an acute stroke',
        p: { ...EPI, tr: 5400, te: 78, base: 160, fov: 230, thk: 4, gap: 0.2, slices: 30, b: [0, 1000], nex: 2, bw: 1420 },
        lo: { tr: 5200, te: 92, base: 128, bw: 1300, thk: 5, slices: 25, nex: 3 } },
      { id: 't2s', name: 't2_fl2d_tra_hemo', at: ['ax', [0, 14, 12]], phase: 'r', want: 'T2*: old blood, iron and calcium go black',
        p: { ...GRE, tr: 780, te: 20, fa: 20, base: 320, phRes: 0.8, phFov: 0.8125, fov: 220, thk: 4, gap: 0.2, slices: 30, bw: 200, pat: 2, flowComp: 1 },
        lo: { tr: 830, te: 25, bw: 90, base: 256, thk: 5, slices: 25 } },
      { id: 'mra', opt: 'angio', name: 'tof_fl3d_tra', at: ['ax', [0, 12, -12]], phase: 'r', mip: 1, plan: 'The circle of Willis in the middle, the foramen magnum at the bottom.', want: 'Time of flight: arteries bright without contrast',
        p: { type: 'tof', tr: 21, te: 3.4, fa: 18, base: 320, phRes: 0.75, phFov: 0.9, phOS: 0, fov: 200, thk: 0.7, gap: 0, slices: 112, sliceOS: 0.15, slicePF: 1, bw: 190, pat: 2, normalize: 1, fatsat: 'none', satSup: 1, flowComp: 1 },
        lo: { tr: 24, te: 6.8, fa: 25, bw: 100, base: 256, thk: 0.8, slices: 96 } },
      { id: 'post', opt: 'contrast', gd: 300, name: 't1_mprage_sag_iso_gd', at: ['sag', [0, 12, 4]], phase: 'r', copyOf: 't1mpr', want: 'T1 after gadolinium: vessels and whatever has lost the blood-brain barrier' },
    ],
    // what has to be inside the stacks: the brain, vertex to cerebellum
    cover: [[0, 15, 78], [0, 15, -56], [0, -66, 5], [0, 98, 0], [66, 15, 5], [-66, 15, 5], [0, 55, -52], [45, -20, -25], [-45, -20, -25]],
  },

  lspine: {
    title: 'MRI lumbar spine', region: 'body', model: 'mrtrunk', icon: 'spine',
    order: 'MRI lumbar spine without contrast', reason: 'Low back pain into the left leg, eight weeks.',
    dir: ['FFS', 'HFS'], coil: 'spine', support: 'Knees over a wedge: the lumbar curve lies flat on the coil',
    coilGeom: { kind: 'spine', c: [0, 0, 0], back: 78, L: 240 },
    landmark: { name: 'Iliac crests, 3 cm above', short: 'L3', o: [0, 20, 6], body: 'l3' },
    pose: [2, 1.5, 3], loc: { planes: ['sag', 'cor', 'ax'], c: [0, 10, 0] },
    extra: {},
    plan: { sag: 'Along the spine on the coronal, past the foramina on both sides. T12 to the sacrum.', ax: 'Along the discs on the sagittal, L3 to S1.' },
    steps: [
      { id: 'loc', name: 'localizer', loc: 1, p: LOC(420) },
      { id: 't2s', name: 't2_tse_sag', at: ['sag', [0, 8, 4]], phase: 'q', want: 'T2: the discs, the cord and cauda equina in bright CSF', sat: 'ant',
        p: { ...TSE, tr: 3600, te: 95, etl: 17, base: 384, phRes: 0.8, phOS: 0.8, fov: 280, thk: 4, gap: 0.1, slices: 15, bw: 240, nex: 1, sats: 1 },
        lo: { tr: 3500, te: 100, bw: 160, nex: 2, phOS: 0.6 } },
      { id: 't1s', name: 't1_tse_sag', at: ['sag', [0, 8, 4]], phase: 'q', want: 'T1: marrow and epidural fat bright, for fracture, tumour, infection', sat: 'ant',
        p: { ...TSE, tr: 680, te: 9.5, etl: 3, base: 384, phRes: 0.75, phOS: 0.8, fov: 280, thk: 4, gap: 0.1, slices: 15, bw: 260, nex: 1, sats: 1, refFa: 140 },
        lo: { tr: 560, te: 11, bw: 170, phOS: 0.6, etl: 3, conc: 2 } },
      { id: 'stir', name: 't2_tirm_sag', at: ['sag', [0, 8, 4]], phase: 'q', want: 'STIR: fat nulled, marrow oedema lights up', sat: 'ant',
        p: { ...TSE, tr: 5800, te: 48, ti: 220, etl: 13, base: 320, phRes: 0.75, phOS: 0.8, fov: 280, thk: 4, gap: 0.1, slices: 15, bw: 250, fatsat: 'stir', sats: 1, refFa: 140, conc: 1 },
        lo: { tr: 5400, ti: 160, te: 50, bw: 170, refFa: 150, etl: 11 } },
      { id: 't2a', name: 't2_tse_tra', at: ['ax', [0, 34, -42], { tilt: -6 }], phase: 'q', want: 'T2 across the discs: the canal, the recesses, the roots', sat: 'ant',
        p: { ...TSE, tr: 5700, te: 100, etl: 17, base: 320, phRes: 0.8, phOS: 0.5, fov: 190, thk: 4, gap: 0.1, slices: 27, bw: 230, nex: 2, sats: 1, refFa: 140 },
        lo: { tr: 6400, bw: 160, nex: 2, refFa: 150 } },
      { id: 't1a', name: 't1_tse_tra', at: ['ax', [0, 34, -42], { tilt: -6 }], phase: 'q', want: 'T1 across the discs: roots outlined in fat', sat: 'ant',
        p: { ...TSE, tr: 650, te: 10, etl: 3, base: 320, phRes: 0.75, phOS: 0.5, fov: 190, thk: 4, gap: 0.1, slices: 27, bw: 250, nex: 1, sats: 1, refFa: 130, conc: 2 },
        lo: { tr: 620, te: 12, bw: 170, refFa: 140, conc: 3 } },
    ],
    cover: [[0, 17, 71], [0, 20, 38], [0, 0, 0], [0, 0, -35], [0, 5, -73], [0, 20, -104], [0, 42, 0], [16, 30, -30], [-16, 30, -30]],
  },

  knee: {
    title: 'MRI knee, right', region: 'limb', model: 'mrknee', icon: 'knee',
    order: 'MRI right knee without contrast', reason: 'Twisted at football, swelling, gives way.',
    dir: ['FFS'], coil: 'knee', support: 'Knee bent 10 to 15 degrees and turned out a little, padded still in the coil',
    coilGeom: { kind: 'knee', c: [0, 0, 0], R: 80, L: 80 },
    landmark: { name: 'Lower pole of the patella', short: 'Patella, lower pole', o: [0, 0, 4], body: 'patella' },
    pose: [4, 9, 4], loc: { planes: ['sag', 'cor', 'ax'], c: [0, 0, 0] },
    extra: {},
    plan: { sag: 'Square to the back of the condyles on the transversal, past both collaterals.', cor: 'Along the back of the condyles on the transversal, patella to the back of the joint.', ax: 'Along the joint line, from above the patella to the tibial tubercle.' },
    steps: [
      { id: 'loc', name: 'localizer', loc: 1, p: LOC(200) },
      { id: 'pds', name: 'pd_tse_fs_sag', at: ['sag', [3, 0, -2]], phase: 'q', want: 'Menisci and cruciates; fluid bright, marrow dark',
        p: { ...TSE, tr: 3600, te: 33, etl: 8, base: 384, phRes: 0.8, phOS: 0.4, fov: 160, thk: 3, gap: 0.1, slices: 29, bw: 240, pat: 2, fatsat: 'fs' },
        lo: { tr: 3200, te: 34, bw: 150, base: 320, pat: 1, thk: 3.5, slices: 25 } },
      { id: 'pdc', name: 'pd_tse_fs_cor', at: ['cor', [2, 4, -2]], phase: 'r', want: 'Collaterals, meniscal bodies, marrow',
        p: { ...TSE, tr: 3600, te: 33, etl: 8, base: 384, phRes: 0.8, phOS: 0, fov: 160, thk: 3, gap: 0.1, slices: 28, bw: 240, pat: 2, fatsat: 'fs' },
        lo: { tr: 3200, te: 34, bw: 150, base: 320, pat: 1, thk: 3.5, slices: 24 } },
      { id: 't1c', name: 't1_tse_cor', at: ['cor', [2, 4, -2]], phase: 'r', want: 'T1: fracture lines and marrow in bright fat',
        p: { ...TSE, tr: 700, te: 12, etl: 3, base: 384, phRes: 0.75, fov: 160, thk: 3, gap: 0.1, slices: 28, bw: 230, pat: 2, conc: 2 },
        lo: { tr: 560, te: 13, bw: 140, base: 320, pat: 1, thk: 3.5, slices: 24 } },
      { id: 'pda', name: 'pd_tse_fs_tra', at: ['ax', [1, -3, 8]], phase: 'r', want: 'Patellar cartilage, the retinacula, the popliteal space',
        p: { ...TSE, tr: 3700, te: 34, etl: 8, base: 320, phRes: 0.8, fov: 160, thk: 3, gap: 0.1, slices: 30, bw: 240, pat: 2, fatsat: 'fs' },
        lo: { tr: 3300, te: 34, bw: 150, pat: 1, thk: 3.5, slices: 26 } },
    ],
    cover: [[0, -40, 28], [0, 38, 8], [36, 8, 18], [-30, 8, 18], [0, 5, -28], [30, 10, -8], [-28, 10, -8]],
  },

  abdomen: {
    title: 'MRI liver', region: 'body', model: 'mrtrunk', icon: 'liver',
    order: 'MRI liver with contrast', reason: 'Raised liver enzymes, ultrasound inconclusive.',
    dir: ['HFS', 'FFS'], coil: 'body', support: 'Arms up or padded clear of the sides, respiratory cushion under the coil strap',
    coilGeom: { kind: 'body', c: [-20, 0, 118], back: 95, front: -135, R: 200, L: 165 },
    landmark: { name: 'Xiphoid process', short: 'Xiphoid', o: [-20, -30, 122], body: 'xiphoid' },
    pose: [1, 1.5, 2], loc: { planes: ['cor', 'sag', 'ax'], c: [-20, -30, 122] },
    breath: 1, contrast: 1, extra: {},
    plan: { cor: 'The whole liver front to back.', ax: 'The dome of the diaphragm to the lower tip of the liver.' },
    steps: [
      { id: 'loc', name: 'localizer_bh', loc: 1, p: { ...LOC(420), resp: 'hold' } },
      { id: 'hc', name: 't2_haste_cor_bh', at: ['cor', [-10, -20, 112]], phase: 'r', want: 'T2 in one shot a slice: the bile ducts, fluid, an overview',
        p: { type: 'haste', tr: 1000, te: 91, refFa: 130, base: 256, phRes: 0.75, phFov: 1, phOS: 0.1, pf: 0.625, fov: 400, thk: 6, gap: 0.15, slices: 25, bw: 700, pat: 2, normalize: 1, fatsat: 'none', nex: 1, resp: 'hold', holds: 2 },
        lo: { bw: 450, te: 94, refFa: 150, base: 256 } },
      { id: 'ip', name: 't1_fl2d_tra_opp-in_bh', at: ['ax', [-10, -30, 105]], phase: 'q', want: 'Opposed and in phase: fat in the liver darkens on the first', echoes: [1.15, 2.3],
        p: { ...GRE, tr: 160, te: 1.15, fa: 60, base: 256, phRes: 0.75, phFov: 0.8125, fov: 390, thk: 6, gap: 0.15, slices: 32, bw: 1150, pat: 2, conc: 2, resp: 'hold', holds: 1 },
        lo: { te: 2.3, tr: 150, fa: 70, bw: 480 }, loEchoes: [2.3, 4.6] },
      { id: 'ha', name: 't2_haste_fs_tra_bh', at: ['ax', [-10, -30, 105]], phase: 'q', want: 'T2 with the fat out: cysts and most lesions bright',
        p: { type: 'haste', tr: 1100, te: 91, refFa: 130, base: 320, phRes: 0.75, phFov: 0.8125, phOS: 0, pf: 0.625, fov: 390, thk: 6, gap: 0.15, slices: 32, bw: 700, pat: 2, normalize: 1, fatsat: 'fs', nex: 1, resp: 'hold', holds: 2 },
        lo: { bw: 450, te: 94, refFa: 150, base: 256 } },
      { id: 'dwi', name: 'ep2d_diff_b50_400_800_tra', at: ['ax', [-10, -30, 105]], phase: 'q', want: 'Diffusion: cellular lesions stay bright at high b',
        p: { ...EPI, tr: 6800, te: 62, base: 134, phFov: 0.8125, fov: 390, thk: 6, gap: 0.15, slices: 32, b: [50, 400, 800], nex: 2, bw: 2000, fatsat: 'spair', resp: 'trig' },
        lo: { te: 72, bw: 1800, nex: 3 } },
      { id: 'pre', name: 't1_vibe_fs_tra_bh_pre', at: ['ax', [-10, -30, 105]], phase: 'q', want: 'T1 in 3D before contrast: the baseline',
        p: { type: 'vibe', tr: 3.9, te: 1.42, fa: 9, base: 320, phRes: 0.65, phFov: 0.8125, phOS: 0, fov: 390, thk: 3, gap: 0, slices: 72, sliceOS: 0.1, slicePF: 0.75, pf: 0.75, bw: 700, pat: 2, normalize: 1, fatsat: 'spair', nex: 1, resp: 'hold', holds: 1 },
        lo: { tr: 4.8, te: 2.3, fa: 10, bw: 480, base: 288, slices: 64, thk: 3.4 } },
      { id: 'art', gd: 25, name: 't1_vibe_fs_tra_bh_art', copyOf: 'pre', at: ['ax', [-10, -30, 105]], phase: 'q', want: 'Late arterial: what the hepatic artery feeds lights up first' },
      { id: 'pv', gd: 68, name: 't1_vibe_fs_tra_bh_pv', copyOf: 'pre', at: ['ax', [-10, -30, 105]], phase: 'q', want: 'Portal venous: the liver at its brightest' },
      { id: 'del', gd: 180, name: 't1_vibe_fs_tra_bh_delay', copyOf: 'pre', at: ['ax', [-10, -30, 105]], phase: 'q', want: 'Delayed: washout and capsules' },
    ],
    cover: [[-60, 10, 195], [-115, 20, 120], [-110, 20, 60], [60, 30, 150], [-20, -70, 130], [90, 45, 150]],
  },
};

/* A step's protocol at a field strength, with the stack it is meant to have (model mm). */
export function protocolOf(exam, step, b0) {
  const E = typeof exam === 'string' ? EXAMS[exam] : exam;
  const src = step.copyOf ? E.steps.find((s) => s.id === step.copyOf) : step;
  const p = { ...src.p, ...(b0 < 2 ? src.lo || {} : {}) };
  const echoes = b0 < 2 ? src.loEchoes || src.echoes : src.echoes;
  if (echoes) { p.echoes = [...echoes]; p.te = echoes[0]; }
  return p;
}
export function idealStack(exam, step) {
  const E = typeof exam === 'string' ? EXAMS[exam] : exam, at = step.at || (step.copyOf && E.steps.find((s) => s.id === step.copyOf).at);
  return at ? stack(at[0], at[1], at[2] || {}) : null;
}
/* The steps an exam runs: the optional ones only when asked for. */
export const program = (exam, { angio = false, contrast = false } = {}) => EXAMS[exam].steps.filter((s) => !s.opt || (s.opt === 'angio' && angio) || (s.opt === 'contrast' && contrast));
export const seqOf = (p) => ({ tse: p.ti ? 'tir' : 'tse', haste: 'h', gre: 'fl', mprage: 'tfl', vibe: 'fl3d_vibe', epi: 'epse', tof: 'fl_tof', trufi: 'tfi', se: 'se' }[p.type]);
