/* ============================================================================
   MR TISSUES — what a voxel is to a magnet.

   X-ray and CT see a voxel's attenuation, one number. MR sees hydrogen: how much of it there is
   (pd), how fast it recovers along the field (T1) and how fast its signal dies (T2, and T2* once
   the field is not perfectly even), whether it is in water or in fat (fat resonates 3.4 ppm
   lower), how freely it diffuses (adc) and whether it is flowing. The same anatomy therefore has
   as many contrasts as there are ways to time a sequence (core/mrSequence.js).

   Each tissue is TWO POOLS, as chemical-shift imaging measures it: a water pool with the tissue's
   own relaxation, and a fat pool (`ff`, the fat fraction of its signal) with fat's. Yellow marrow
   is mostly fat, vertebral marrow about 40 %, muscle a few per cent. Fat suppression, the chemical
   shift at an edge and the dark outline of an opposed-phase image all follow from that.

   Pairs are [1.5 T, 3 T]; times in ms; adc in 1e-3 mm2/s. T1 lengthens with field, T2 hardly.
   SOURCES
     Stanisz 2005 (MRM 54:507): cord, optic nerve, liver, heart, blood; T2 of white and grey matter
     Wansapura 1999 (JMRI 9:531): white and grey matter T1 and T2* at 3 T, in vivo; at 1.5 T the
       usual in vivo 600 and 950 ms (Nishimura, Principles of MRI). Stanisz's grey matter T1 is an
       excised-tissue value a third longer than in vivo, and flattened the grey-white contrast.
     de Bazelaire 2004 (Radiology 230:652): kidney, spleen, pancreas, prostate, uterus, marrow, fat's T2
     Gold 2004 (AJR 183:343): cartilage, muscle, synovial fluid; fat's T1, and its T2 as a fast spin echo sees it
     Rakow-Penner 2006 (JMRI 23:87): fibroglandular breast
   The rest (skin, tendon, meniscus, disc, dura, gut contents) are rounded from the ranges the
   musculoskeletal and body literature gives: right in order, not to be quoted.

   gd: how much of the plasma's gadolinium the tissue takes up at equilibrium (plasma volume plus
   the leaky extracellular space). Brain keeps it out: the blood-brain barrier is why normal brain
   does not enhance and a broken one does.
   flow: mean speed of a moving fluid, cm/s, and its kind; see core/mrSequence.js for the flow void
   and the inflow brightening.
   ============================================================================ */

export const FIELDS = [1.5, 3];
export const fieldIndex = (b0) => (b0 >= 2.2 ? 1 : 0);
export const GAMMA_MHZ = 42.577;                          // proton MHz per tesla
export const FAT_PPM = 3.4;
// how far below water fat resonates, Hz: 217 at 1.5 T, 434 at 3 T
export const fatShiftHz = (b0) => FAT_PPM * GAMMA_MHZ * b0;

/* FAT ITSELF, the pool every fatty tissue shares. t2: a single spin echo's. t2fse: a fast spin
   echo's train of close refocusing pulses stops the J-coupling that dephases fat between them, so
   fat decays far slower and stays bright on a fast T2, where a true spin echo has it grey. */
export const FAT = { pd: 0.9, t1: [288, 371], t2: [74, 68], t2fse: [165, 133], t2s: [40, 25], adc: 0.05 };

const W = (o) => ({ pd: 0.8, ff: 0, adc: 1, gd: 0, t2s: null, flow: 0, kind: null, ...o });
export const TISSUES = {
  air:       W({ pd: 0, t1: [1, 1], t2: [1, 1] }),
  // ---- the nervous system
  wm:        W({ pd: 0.70, t1: [600, 832], t2: [72, 69], t2s: [66, 47], adc: 0.70, gd: 0.012 }),
  gm:        W({ pd: 0.82, t1: [950, 1331], t2: [95, 99], t2s: [84, 48], adc: 0.80, gd: 0.022 }),
  // the iron-rich grey nuclei (pallidum, red nucleus, substantia nigra): darker the longer the TE
  gmiron:    W({ pd: 0.74, t1: [700, 1000], t2: [68, 50], t2s: [40, 24], adc: 0.76, gd: 0.02 }),
  csf:       W({ pd: 1.00, t1: [4300, 4300], t2: [2000, 1800], t2s: [600, 400], adc: 3.0 }),
  cord:      W({ pd: 0.74, t1: [745, 993], t2: [74, 78], t2s: [60, 42], adc: 0.9, gd: 0.012 }),
  nerve:     W({ pd: 0.66, ff: 0.04, t1: [815, 1083], t2: [77, 78], t2s: [55, 40], adc: 1.0, gd: 0.03 }),
  dura:      W({ pd: 0.55, t1: [900, 1100], t2: [22, 20], t2s: [10, 8], gd: 0.22 }),
  pituitary: W({ pd: 0.82, t1: [900, 1250], t2: [90, 88], t2s: [60, 40], adc: 1.1, gd: 0.45 }),
  vitreous:  W({ pd: 0.99, t1: [4000, 4000], t2: [1500, 1200], t2s: [500, 350], adc: 2.9 }),
  lens:      W({ pd: 0.55, t1: [1100, 1400], t2: [30, 25], t2s: [15, 10], adc: 0.7 }),
  // ---- muscle, fat, skin, the joints
  muscle:    W({ pd: 0.78, ff: 0.03, t1: [1130, 1420], t2: [35, 32], t2s: [30, 21], adc: 1.5, gd: 0.10 }),
  fat:       W({ pd: 0.90, ff: 0.94, t1: [900, 1100], t2: [40, 36], t2s: [25, 18], adc: 0.3, gd: 0.02 }),
  skin:      W({ pd: 0.62, ff: 0.05, t1: [870, 1050], t2: [35, 30], t2s: [18, 13], gd: 0.20 }),
  mucosa:    W({ pd: 0.88, t1: [1000, 1350], t2: [90, 85], t2s: [45, 28], adc: 1.6, gd: 0.55 }),
  gland:     W({ pd: 0.85, ff: 0.15, t1: [700, 950], t2: [75, 68], t2s: [40, 28], adc: 1.1, gd: 0.40 }),
  tendon:    W({ pd: 0.55, t1: [600, 750], t2: [6, 5], t2s: [2, 1.5], gd: 0.01 }),
  ligament:  W({ pd: 0.60, t1: [650, 800], t2: [11, 9], t2s: [4, 3], gd: 0.02 }),
  meniscus:  W({ pd: 0.62, t1: [780, 960], t2: [11, 10], t2s: [6, 5] }),
  cartilage: W({ pd: 0.78, t1: [1060, 1240], t2: [42, 37], t2s: [26, 20], adc: 1.5 }),
  synovial:  W({ pd: 0.98, t1: [2850, 3620], t2: [1210, 767], t2s: [300, 200], adc: 2.6 }),
  nucleus:   W({ pd: 0.88, t1: [1150, 1400], t2: [130, 115], t2s: [80, 55], adc: 2.0 }),   // a hydrated nucleus pulposus
  annulus:   W({ pd: 0.62, t1: [900, 1050], t2: [38, 33], t2s: [16, 12], adc: 1.3 }),
  // ---- bone: its water is bound and gone in under a millisecond, so cortex is black on everything
  cortical:  W({ pd: 0.16, t1: [220, 300], t2: [0.5, 0.4], t2s: [0.4, 0.3] }),
  marrow:    W({ pd: 0.88, ff: 0.85, t1: [900, 1100], t2: [40, 36], t2s: [16, 9], adc: 0.3, gd: 0.03 }),   // yellow
  redmarrow: W({ pd: 0.72, ff: 0.42, t1: [950, 1250], t2: [48, 44], t2s: [14, 8], adc: 0.5, gd: 0.14 }),   // vertebral
  trabecular: W({ pd: 0.66, ff: 0.72, t1: [900, 1150], t2: [42, 38], t2s: [12, 7], adc: 0.4, gd: 0.06 }),
  // ---- blood: named by the way it goes
  arterial:  W({ pd: 0.90, t1: [1441, 1932], t2: [290, 275], t2s: [180, 60], adc: 3.0, gd: 0.55, flow: 35, kind: 'artery' }),
  venous:    W({ pd: 0.90, t1: [1441, 1932], t2: [180, 90], t2s: [55, 21], adc: 3.0, gd: 0.55, flow: 14, kind: 'vein' }),
  sinus:     W({ pd: 0.90, t1: [1441, 1932], t2: [180, 90], t2s: [55, 21], adc: 3.0, gd: 0.55, flow: 20, kind: 'vein' }),
  smallves:  W({ pd: 0.88, t1: [1441, 1932], t2: [180, 90], t2s: [50, 20], adc: 3.0, gd: 0.55, flow: 6, kind: 'vein' }),
  // ---- the trunk
  liver:     W({ pd: 0.78, ff: 0.03, t1: [576, 812], t2: [46, 42], t2s: [30, 21], adc: 1.1, gd: 0.28 }),
  spleen:    W({ pd: 0.82, t1: [1057, 1328], t2: [79, 61], t2s: [50, 28], adc: 0.8, gd: 0.38 }),
  kidcortex: W({ pd: 0.84, t1: [966, 1142], t2: [87, 76], t2s: [60, 38], adc: 2.0, gd: 0.80 }),
  kidmedulla: W({ pd: 0.88, t1: [1412, 1545], t2: [85, 81], t2s: [45, 28], adc: 1.9, gd: 0.60 }),
  pancreas:  W({ pd: 0.78, ff: 0.06, t1: [584, 725], t2: [46, 43], t2s: [32, 24], adc: 1.3, gd: 0.40 }),
  heart:     W({ pd: 0.80, t1: [1030, 1471], t2: [40, 47], t2s: [34, 25], adc: 1.5, gd: 0.25 }),
  bile:      W({ pd: 0.98, t1: [2200, 2500], t2: [600, 500], t2s: [200, 120], adc: 2.8 }),
  urine:     W({ pd: 1.00, t1: [3800, 4000], t2: [1500, 1200], t2s: [300, 200], adc: 2.8 }),
  gastric:   W({ pd: 0.97, t1: [2500, 2800], t2: [400, 350], t2s: [70, 40], adc: 2.6 }),
  chyme:     W({ pd: 0.90, t1: [1500, 1800], t2: [180, 160], t2s: [35, 20], adc: 2.0 }),
  stool:     W({ pd: 0.68, ff: 0.08, t1: [650, 800], t2: [55, 50], t2s: [10, 6], adc: 1.0 }),
  gutwall:   W({ pd: 0.80, t1: [950, 1250], t2: [58, 52], t2s: [32, 20], adc: 1.4, gd: 0.35 }),
  lung:      W({ pd: 0.18, t1: [1200, 1350], t2: [30, 25], t2s: [1.6, 0.8], gd: 0.25 }),
  soft:      W({ pd: 0.80, ff: 0.02, t1: [950, 1250], t2: [50, 46], t2s: [32, 24], adc: 1.3, gd: 0.15 }),
  glandular: W({ pd: 0.84, ff: 0.05, t1: [1266, 1445], t2: [58, 54], t2s: [38, 27], adc: 1.9, gd: 0.12 }),
  water:     W({ pd: 1.00, t1: [2800, 2900], t2: [1800, 1700], t2s: [600, 500], adc: 2.3 }),
  clot:      W({ pd: 0.80, t1: [600, 800], t2: [40, 28], t2s: [12, 7], adc: 0.7 }),
  // no mobile hydrogen to see. A metal also tears the field round it, which `metal` marks
  plastic:   W({ pd: 0, t1: [1, 1], t2: [1, 1] }),
  metal:     W({ pd: 0, t1: [1, 1], t2: [1, 1], metal: true }),
};
for (const t of Object.values(TISSUES)) if (!t.t2s) t.t2s = t.t2.map((v) => v * 0.6);

/* THE MATERIAL LEGEND'S MR SIDE: every voxel id the x-ray and CT models use (core/materials.js
   BodyMaterials.LIST, by index) as an MR tissue, so any model in the library can be put in the
   magnet. A CT's classes are coarser than MR needs — its "Soft tissue" is a whole brain — which is
   why the exams run on models built for MR (public/models/mr*), whose voxels carry the classes CT
   cannot tell apart; this table is what the others fall back on. */
export const MR_OF_MATERIAL = [
  'air', 'lung', 'fat', 'water', 'csf', 'water', 'bile', 'muscle', 'venous', 'clot',          // 0-9
  'soft', 'liver', 'spleen', 'kidcortex', 'pancreas', 'heart', 'cartilage', 'trabecular', 'cortical', 'cortical',   // 10-19
  'arterial', 'cortical', 'cortical', 'skin', 'metal', 'metal', 'metal', 'metal', 'plastic',   // 20-28
  'arterial', 'arterial', 'venous', 'venous', 'venous', 'venous', 'arterial', 'arterial', 'arterial', 'arterial', 'arterial',   // 29-39
  'venous', 'venous', 'venous', 'arterial', 'arterial', 'venous', 'venous',                    // 40-46
  'air', 'mucosa', 'gastric', 'chyme', 'chyme', 'stool', 'glandular',                          // 47-53
  'trabecular', 'trabecular', 'trabecular', 'trabecular', 'cortical', 'cortical', 'cortical', 'cortical',   // 54-61
];

/* ---- gadolinium ------------------------------------------------------------------------------
   An extracellular agent does not show on its own: it shortens the T1 (and, less, the T2) of the
   water beside it. 1/T1' = 1/T1 + r1 C. r1, r2 in 1/(mM s) for gadobutrol in blood at 37 C;
   plasma level after a 0.1 mmol/kg bolus is Weinmann's biexponential (t in minutes, mM). */
export const GD = { r1: [5.2, 5.0], r2: [6.1, 7.1], dose: 0.1, molar: 1.0, name: 'gadobutrol 1.0 mmol/mL' };
export function plasmaGd(tMin, doseMmolKg = GD.dose) {
  if (!(tMin >= 0)) return 0;
  return doseMmolKg * (3.99 * Math.exp(-0.144 * tMin) + 4.78 * Math.exp(-0.0111 * tMin));
}

/* THE FIRST PASS. Weinmann's curve is the level once the bolus has mixed; before that the arteries
   carry it undiluted, then the organs fed straight from them, then the portal vein and the liver.
   gdAt(t, dose) gives, t seconds after the injection starts, the plasma level each tissue sees. */
const FIRST = { at: 17, rise: 5.2, peak: 6.5 };
function arterialGd(t, dose) {
  const u = (t - FIRST.at) / FIRST.rise; if (u <= 0) return 0;
  const bolus = FIRST.peak * dose / 0.1 * (u * Math.exp(1 - u)) ** 1.6, mixed = plasmaGd(t / 60, dose) * (1 - Math.exp(-u / 1.8));
  return bolus + mixed;
}
const LAG = { kidcortex: 4, spleen: 6, pancreas: 8, gutwall: 10, mucosa: 10, gland: 8, heart: 5, kidmedulla: 34, liver: 34, muscle: 40,
  redmarrow: 14, fat: 40, marrow: 40, skin: 40, dura: 12, pituitary: 8, gm: 4, wm: 5, venous: 26, sinus: 9, smallves: 14, soft: 30 };
export function gdAt(t, dose = GD.dose) {
  if (!(t > 0)) return () => 0;
  return (name, tis) => {
    if (!tis.gd) return 0;
    const lag = tis.kind === 'artery' ? 0 : LAG[name] ?? 25; let s = 0;
    // each tissue sees the arterial curve late and smeared by the vessels on the way to it
    const w = 2 + lag * 0.45, n = 7;
    for (let i = 0; i < n; i++) s += arterialGd(t - lag + (i - (n - 1) / 2) * 2 * w / n, dose);
    return s / n;
  };
}

/* The water pool's relaxation at a field, with gadolinium at a plasma level cp (mM). */
export function relaxation(tissue, b0, cp = 0) {
  const f = fieldIndex(b0), t = typeof tissue === 'string' ? TISSUES[tissue] : tissue;
  const c = cp * t.gd;
  if (!c) return { t1: t.t1[f], t2: t.t2[f], t2s: t.t2s[f] };
  const dr1 = GD.r1[f] * c / 1000, dr2 = GD.r2[f] * c / 1000;                 // per ms
  return { t1: 1 / (1 / t.t1[f] + dr1), t2: 1 / (1 / t.t2[f] + dr2), t2s: 1 / (1 / t.t2s[f] + dr2) };
}
