/* THE MRI FILM'S DISEASES, as tissues: what each does to T1, T2, T2*, diffusion, fat and gadolinium
   uptake. The film's pictures (build-anim-mri.mjs) are scans of the app's own healthy models with these painted
   into the anatomy, so a stroke is bright on diffusion because its water moves slowly, and for no other
   reason. Pairs are [1.5 T, 3 T], ms; adc 1e-3 mm2/s; the fields are core/mrTissue.js's. Values are
   rounded from the ranges the clinical literature gives: right in order, not to be quoted.

     infarct     an hour or two old: the cells have swollen and hold their water (adc halved); T1 and T2
                 not yet changed, so only diffusion sees it
     plaqueact   a new plaque, its blood-brain barrier open: it takes up gadolinium
     plaque      a multiple sclerosis lesion: more free water, longer T1 and T2
     oedema      water leaked into the white matter round a tumour: longer T1 and T2, moves freely
     tumour      a high-grade tumour's living rim: its vessels leak, so it takes up gadolinium
     necrosis    its dead, fluid middle
     clot, iron  blood a day or two old, and the iron old blood leaves: gone within a few ms of T2*
     bruise      marrow with water in place of its fat: a fracture's or a contusion's oedema
     drydisc     a worn disc: less water, shorter T2
     hcc         a liver cancer fed by the hepatic artery; capsule: the rim that enhances late
     haemangioma a tangle of slow blood spaces: very long T2; haemnod, the nodules round its edge that fill first
     fattyliver  one part in five of its signal from fat                                            */
const W = (o) => ({ pd: 0.8, ff: 0, adc: 1, gd: 0, flow: 0, kind: null, ...o });
export const LESIONS = {
  infarctg:  W({ pd: 0.82, t1: [960, 1345], t2: [96, 100], t2s: [84, 48], adc: 0.40, gd: 0.022 }),
  infarctw:  W({ pd: 0.70, t1: [610, 845], t2: [73, 70], t2s: [66, 47], adc: 0.36, gd: 0.012 }),
  plaque:    W({ pd: 0.86, t1: [1050, 1400], t2: [165, 155], t2s: [110, 70], adc: 1.15, gd: 0.03 }),
  plaqueact: W({ pd: 0.86, t1: [1050, 1400], t2: [165, 155], t2s: [110, 70], adc: 1.25, gd: 0.30 }),
  oedema:    W({ pd: 0.86, t1: [1050, 1420], t2: [150, 145], t2s: [105, 68], adc: 1.45, gd: 0.015 }),
  tumour:    W({ pd: 0.84, t1: [1150, 1550], t2: [112, 108], t2s: [70, 42], adc: 0.95, gd: 0.62 }),
  necrosis:  W({ pd: 0.95, t1: [2000, 2500], t2: [420, 380], t2s: [160, 100], adc: 2.1, gd: 0.02 }),
  bloodclot: W({ pd: 0.82, t1: [1000, 1350], t2: [42, 28], t2s: [7, 4], adc: 0.7 }),
  iron:      W({ pd: 0.60, t1: [900, 1200], t2: [24, 17], t2s: [4, 2], adc: 0.6 }),
  ironhalo:  W({ pd: 0.78, t1: [800, 1100], t2: [70, 62], t2s: [13, 7], adc: 0.8 }),
  bruise:    W({ pd: 0.82, ff: 0.18, t1: [1200, 1500], t2: [95, 88], t2s: [22, 13], adc: 1.3, gd: 0.25 }),
  kneebruise: W({ pd: 0.84, ff: 0.35, t1: [1200, 1500], t2: [85, 78], t2s: [20, 12], adc: 1.3, gd: 0.25 }),
  fracture:  W({ pd: 0.40, t1: [900, 1100], t2: [14, 12], t2s: [4, 3], adc: 0.6 }),
  drydisc:   W({ pd: 0.62, t1: [850, 1000], t2: [40, 35], t2s: [16, 12], adc: 1.1 }),
  hernia:    W({ pd: 0.68, t1: [900, 1100], t2: [50, 45], t2s: [20, 15], adc: 1.2 }),
  hcc:       W({ pd: 0.82, t1: [850, 1150], t2: [72, 66], t2s: [44, 30], adc: 0.90, gd: 0.42 }),
  capsule:   W({ pd: 0.72, t1: [750, 1000], t2: [42, 38], t2s: [26, 18], adc: 1.1, gd: 0.45 }),
  haemangioma: W({ pd: 0.92, t1: [1300, 1700], t2: [165, 150], t2s: [110, 70], adc: 1.9, gd: 0.4 }),
  fattyliver: W({ pd: 0.82, ff: 0.20, t1: [576, 812], t2: [46, 42], t2s: [30, 21], adc: 0.95, gd: 0.28 }),
  stone:     W({ pd: 0.03, t1: [900, 900], t2: [1, 1], t2s: [0.5, 0.5] }),
  haemnod:   W({ pd: 0.92, t1: [1300, 1700], t2: [165, 150], t2s: [110, 70], adc: 1.9, gd: 0.4 }),
};
/* The codes they take in the models' palette: ids no model uses (234 up are blank there). */
export const LESION_CODE = Object.fromEntries(Object.keys(LESIONS).map((k, i) => [k, 234 + i]));
/* Put the lesions where the scanner's tables look for tissues. Nothing in the app's own models carries
   these names, so the exams are unchanged. */
export function register(TISSUES) {
  for (const [k, v] of Object.entries(LESIONS)) TISSUES[k] = v;
  // a microbleed is a speck of iron in otherwise ordinary brain: only T2* knows it is there, and sees it
  // several times its size (the halo is the field it disturbs, not tissue)
  TISSUES.iron = { ...TISSUES.wm, pd: 0.6, t2: [40, 30], t2s: [4, 2] };
  TISSUES.ironhalo = { ...TISSUES.wm, t2s: [16, 9] };
}
export function extend(codes) { const c = codes.map((q) => ({ ...q })); for (const [k, i] of Object.entries(LESION_CODE)) c[i] = { t: k }; return c; }
