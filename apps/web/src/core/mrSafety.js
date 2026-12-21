/* ============================================================================
   MR SAFETY — the screening form, and what is done about each answer.

   CT's safety question is dose and contrast; it is over once the beam is off. The magnet is never
   off. What goes wrong in MR is iron flying into the bore, implants that heat, move or stop
   working, burns where skin and cables make a loop, and noise. So nobody, patient or staff, passes
   into Zone III without being screened, and nothing goes into Zone IV that is not labelled for it.

   The four zones are the American College of Radiology's: I public, II where patients are screened,
   III behind a locked door (the control room), IV the magnet room itself. Labels are ASTM F2503's:
   MR Safe (a green square: no metal at all), MR Conditional (a yellow triangle: safe within stated
   conditions), MR Unsafe (a red circle).

   Each patient is drawn from a seed: mostly noes, a few yeses. A yes needs an action:
     remove   it comes off: a patch, a hearing aid, a glucose sensor
     lookup   find the make and model, read its MR conditions; `card` is what turns up
     xray     orbits films first: a sliver of steel in an eye moves in the field
     ask      the radiologist decides
     hold     the exam does not go ahead today
     note     safe as it is, with a precaution
   ============================================================================ */
export const ACTIONS = {
  note: 'Proceed, with a precaution', remove: 'Take it off', lookup: 'Look up the device', xray: 'Orbit x-rays first', ask: 'Ask the radiologist', hold: 'Hold the exam',
};
/* The form. `sex`: asked of. Every question is on every form; `yes` are the answers a patient can have. */
export const QUESTIONS = [
  { id: 'cied', q: 'Pacemaker, defibrillator or heart monitor', yes: [
    { w: 1.2, a: 'Pacemaker, 2011. No card.', act: ['hold'], then: 'No make, no model and an old system: treated as MR Unsafe. Cardiology and the radiologist decide before any scan.', stop: 1 },
    { w: 0.8, a: 'Loop recorder under the skin, card in hand.', act: ['lookup', 'ask'], then: 'MR Conditional at 1.5 T and 3 T. Its recordings are downloaded first: the scan may erase them.' }] },
  { id: 'clip', q: 'Brain aneurysm clip or coil', yes: [
    { w: 0.8, a: 'Aneurysm clip, 2019, implant card.', act: ['lookup', 'ask'], then: 'Titanium clip, MR Conditional to 3 T, first level SAR. Card copied to the file.' },
    { w: 0.6, a: 'Aneurysm clip, 1988, abroad. No record.', act: ['hold'], then: 'Older clips can be steel and turn in the field. No scan until the clip is identified.', stop: 1 }] },
  { id: 'neuro', q: 'Nerve or spinal cord stimulator, cochlear implant, drug pump', yes: [
    { w: 0.6, a: 'Insulin pump and a glucose sensor on the arm.', act: ['remove'], then: 'Both off and left outside the magnet room.' }] },
  { id: 'eye', q: 'Metal in an eye, ever: grinding, welding, an injury', yes: [
    { w: 1.6, a: 'Welder. A splinter was taken out years ago.', act: ['xray'], then: 'Two orbit films read by the radiologist: no metal seen.' }] },
  { id: 'stent', q: 'Stent, heart valve, filter or coil', yes: [
    { w: 1.2, a: 'Coronary stent, 2022.', act: ['lookup', 'ask'], then: 'MR Conditional to 3 T from the day it is placed.' }] },
  { id: 'ortho', q: 'Joint replacement, plates, screws, rods', yes: [
    { w: 1.4, a: 'Titanium hip replacement, left, 2018.', act: ['lookup', 'ask'], then: 'MR Conditional to 3 T. Fixed in bone; expect the images near it to be spoiled.' }] },
  { id: 'surg', q: 'Any operation in the last six weeks', yes: [
    { w: 0.7, a: 'Gallbladder out four weeks ago, titanium clips.', act: ['note', 'lookup', 'ask'], then: 'Titanium clips are not magnetic: no wait is needed.' }] },
  { id: 'patch', q: 'Medicine patch, hearing aid, dentures, piercings', yes: [
    { w: 1.8, a: 'Nicotine patch.', act: ['remove'], then: 'Off: foil-backed patches burn. A fresh one goes on afterwards.' },
    { w: 1.6, a: 'Hearing aids, both ears.', act: ['remove'], then: 'Out at the door, after the instructions have been given.' },
    { w: 1.2, a: 'Navel ring.', act: ['remove'], then: 'Out and in the locker.' }] },
  { id: 'tattoo', q: 'Tattoos or permanent make-up', yes: [
    { w: 1.4, a: 'Large tattoo on the shoulder.', act: ['note'], then: 'Told to squeeze the ball at once if it feels hot. A cold wet cloth over it.' }] },
  { id: 'preg', q: 'Pregnant, or could be', sex: 'F', yes: [
    { w: 1.0, a: 'Eleven weeks.', act: ['ask'], then: 'Cannot wait until after the birth: goes ahead in normal operating mode, and without gadolinium.', noGd: 1 }] },
  { id: 'claus', q: 'Afraid of small spaces', yes: [
    { w: 1.6, a: 'Yes, a bad experience in a lift.', act: ['note'], then: 'Shown the room first, a mirror over the eyes, and the ball in the hand from the start.' }] },
  { id: 'kidney', q: 'Kidney disease or dialysis', gd: 1, yes: [
    { w: 0.9, a: 'Kidney function down: eGFR 24.', act: ['ask'], then: 'Group II gadolinium agent at the standard dose: the risk of NSF is very low. Goes ahead.' }] },
  { id: 'gdrx', q: 'Reaction to an MR contrast agent before', gd: 1, yes: [
    { w: 0.7, a: 'Hives after the last one.', act: ['ask'], then: 'Premedicated, and a different agent today.' }] },
];
const FIRST = { F: ['Ada', 'Bea', 'Cora', 'Dina', 'Elsie', 'Freya', 'Greta', 'Hana', 'Iris', 'June'], M: ['Abel', 'Bram', 'Cyril', 'Dov', 'Emil', 'Felix', 'Gus', 'Hugo', 'Ivo', 'Jonas'] };
const LAST = ['Fieldmann', 'Precession', 'Larmour', 'Spinelli', 'Gradienski', 'Echols', 'Shimwell', 'Quench', 'Relaxton', 'Isoda', 'Tesler', 'Voxley'];

export function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
/* One patient. seed: which; exam: 'brain' ...; contrast: whether gadolinium is planned.
   clear: only patients who can be scanned (no holds). */
export function makePatient(seed, exam, { contrast = false, clear = false } = {}) {
  const r = rng(seed * 7919 + 13), pick = (a) => a[Math.floor(r() * a.length)];
  // the trunk and the knee come from one man and one woman: the sex follows the anatomy on the table
  const sex = { lspine: 'M', abdomen: 'M', knee: 'F' }[exam] || (r() < 0.5 ? 'F' : 'M');
  const age = Math.round(exam === 'knee' ? 19 + r() * 26 : 24 + r() * 44), h = sex === 'F' ? 156 + r() * 18 : 168 + r() * 20;
  const kg = Math.round((21 + r() * 8) * (h / 100) ** 2);
  const qs = QUESTIONS.filter((q) => (!q.sex || (q.sex === sex && age < 52)) && (!q.gd || contrast));
  const pool = []; for (const q of qs) for (const y of q.yes) if (!(clear && y.stop)) pool.push({ q, y });
  const n = 1 + Math.floor(r() * 2.4), yes = {};
  for (let k = 0; k < 20 && Object.keys(yes).length < n; k++) {
    const tot = pool.reduce((s, x) => s + x.y.w, 0); let u = r() * tot, x = pool[0];
    for (const c of pool) { u -= c.y.w; if (u <= 0) { x = c; break; } }
    yes[x.q.id] = x.y;
  }
  const id = String(100000 + Math.floor(r() * 899999));
  return { seed, sex, age, kg, cm: Math.round(h), id, name: `${pick(LAST).toUpperCase()}, ${pick(FIRST[sex])}`, tag: '(GENERATED NAME)',
    form: qs.map((q) => ({ id: q.id, q: q.q, yes: yes[q.id] || null })), pose: [r() * 2 - 1, r() * 2 - 1, r() * 2 - 1] };
}
/* The tutorial's patient (a head exam): a welder with a nicotine patch, so the form has one yes that
   needs x-rays and one that only has to come off, and a head that does not lie straight. */
export const PRACTICE_SEED = 427;
/* What an action does to a yes: { ok, stop, text } */
export function resolve(item, act) {
  const y = item.yes; if (!y) return { ok: true, text: '' };
  if (y.act.includes(act)) return { ok: true, stop: !!y.stop, noGd: !!y.noGd, text: y.then };
  const why = { note: 'It is not safe as it is', remove: 'That cannot simply come off', lookup: y.stop ? 'There is nothing to look it up by' : 'It is not an implant with MR conditions',
    xray: 'Films are for metal that may be in an eye', ask: 'This has a settled answer before it reaches the radiologist', hold: 'The exam does not have to be held for this' }[act];
  return { ok: false, text: why };
}

/* What comes to the magnet room door. ok: may it pass into Zone IV? */
export const DOOR = [
  { id: 'chairMR', name: 'Aluminium wheelchair', label: 'MR Conditional', mark: 'cond', ok: 1, group: 'chair' },
  { id: 'chair', name: 'Ward wheelchair', label: 'MR Unsafe', mark: 'unsafe', ok: 0, group: 'chair', why: 'Steel. It leaves the floor before it reaches the table.' },
];
/* What a patient has on them, and has to leave behind. The last is the one they forget: the
   ferromagnetic detector at the door finds it. */
export const POCKETS = ['Phone and keys', 'Wallet and cards', 'Watch and jewellery', 'Belt, shoes, underwired bra'];
export const FORGOTTEN = ['a hair grip', 'a lighter in the gown pocket', 'a safety pin', 'coins in a sock'];
