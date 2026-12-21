/* ============================================================================
   CT AND MR, SIDE BY SIDE: what is different at each step, for someone who knows CT.
   STEP: the strip on each step of the exam, a few words a side. ACTION: the strip while the console
   is in use, by what is being done. TABLE: the whole comparison, one page.
   ============================================================================ */
export const STEP = {
  request: { ct: 'X-rays, one property: attenuation', mr: 'Radio waves, several: T1, T2, protons, diffusion' },
  screen: { ct: 'Pregnancy, kidneys, contrast allergy', mr: 'Metal and implants first: the magnet is never off' },
  prep: { ct: 'Metal off the part being scanned', mr: 'All metal off, a gown, and a metal detector at the door' },
  position: { ct: 'The detector is in the gantry', mr: 'A receive coil on the part, ears covered, alarm ball in hand' },
  landmark: { ct: 'The laser sets where the scan starts', mr: 'The laser sets what goes to the centre of the magnet' },
  console: { ct: 'Scan once, reformat every plane', mr: 'Every plane and every contrast is its own scan' },
};
export const ACTION = {
  localizer: { ct: 'Topogram: one or two projections', mr: 'Localizer: real slices in three planes' },
  plan: { ct: 'A box: start, end and field of view', mr: 'The slices themselves: angle, cover, phase direction' },
  prescan: { ct: 'None: warm-up and air calibration daily', mr: 'Tunes to this patient: frequency, power, shim' },
  tse: { ct: 'kV and mAs: noise and dose', mr: 'TR and TE: the contrast. Time: the noise' },
  tir: { ct: 'No equal', mr: 'An inversion waits until one tissue gives nothing' },
  mprage: { ct: 'Volume in seconds, any plane afterwards', mr: 'Volume in minutes, any plane afterwards' },
  epi: { ct: 'No equal', mr: 'Diffusion: how freely water moves' },
  gre: { ct: 'Fresh blood is white', mr: 'Old blood is black: iron spoils the field' },
  tof: { ct: 'Vessels need iodine', mr: 'Flow alone makes vessels bright' },
  haste: { ct: 'One breath for the whole abdomen', mr: 'One breath for a dozen slices' },
  vibe: { ct: 'Under a second for the liver', mr: 'Near twenty seconds in one breath' },
  gd: { ct: 'Iodine, 80 to 120 mL: blocks x-rays', mr: 'Gadolinium, about 7 mL: shortens T1' },
};
export const TABLE = [
  ['What makes the signal', 'X-rays through the body, from outside', 'Hydrogen nuclei in the body, answering radio pulses'],
  ['What is measured', 'Attenuation, in Hounsfield units: water 0, air -1000', 'Relaxation. No fixed scale: grey means bright or dark for this sequence'],
  ['Changing the contrast', 'The window, or contrast agent', 'TR, TE and TI, before the scan: T1, T2, FLAIR, STIR, diffusion'],
  ['Bone and calcium', 'White', 'Black: hardly any hydrogen that answers'],
  ['Fat', 'Dark, about -100 HU', 'Bright on T1 and on fast spin echo T2, unless suppressed'],
  ['Who may come in', 'Anyone; pregnancy asked', 'Screened persons only. Zones I to IV; the field is on day and night'],
  ['Metal', 'Streaks in the picture', 'Can fly into the bore, heat, or stop an implant working'],
  ['On the patient', 'Nothing', 'A receive coil, plugs and headphones, an alarm ball, padding between skin and bore'],
  ['Centring', 'High or low changes dose and noise', 'The part has to be at the centre, where the field is even'],
  ['First look', 'Topogram', 'Localizer, in three planes'],
  ['Planning', 'Start and end; planes afterwards', 'Angle, cover and phase direction before: a 2D scan cannot be tilted later'],
  ['Time', 'Seconds', 'Two to six minutes a sequence, 20 to 40 an exam'],
  ['Movement', 'Mostly frozen', 'Repeats across the picture as ghosts, along the phase direction'],
  ['Outside the field of view', 'Cut off, or a bright rim', 'Folds over onto the other side: wrap'],
  ['Noise in the picture', 'mAs, slice thickness, kernel', 'Voxel size, averages, bandwidth, coil, field strength'],
  ['What is limited', 'Radiation: CTDIvol, DLP', 'Radio heating: SAR, W/kg; nerve twitching; sound, 100 dB and more'],
  ['Contrast agent', 'Iodine, 80 to 120 mL', 'Gadolinium, 0.1 mmol/kg'],
  ['In an emergency', 'Beam off, table out', 'Table out, patient out of Zone IV, then treat. Quench only if someone is pinned or for fire'],
];
