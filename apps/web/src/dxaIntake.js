/* ============================================================================
   THE DXA INTAKE FORM
   Before a bone density scan the technologist asks the patient a short list of questions and
   writes the answers down. Most of them shape the report (risk factors the referrer needs next
   to the T-score); a few mean the scan must not go ahead today:
     - possibly pregnant                        -> postpone until pregnancy is excluded
     - a barium study in the last 14 days       -> barium in the bowel overlies the spine
     - iodinated contrast (CT, IVP) or a nuclear
       medicine study in the last 7 days        -> contrast or tracer still in the body
     - a calcium supplement in the last 24 hours -> an undissolved tablet in the gut can lie
                                                   over L1-L4 and read as bone
   A previous scan within the year is not a reason to send them home (it is an insurance
   question, not a clinical one), and nor is any risk factor: those are why the scan is done.

   A few answers change WHICH SITES are scanned rather than whether. ISCD measures the forearm
   (the 33 % radius of the non-dominant arm) when:
     - the hip and/or spine cannot be measured or interpreted: both hips replaced, or a spinal
       fusion with its rods and screws — the forearm stands in for the site that is lost;
     - hyperparathyroidism: it takes cortical bone first, and the one-third radius is nearly all
       cortex — so the forearm is ADDED to the spine and hip;
     - the patient is over the table's weight limit (159 kg): the spine and hip cannot be scanned
       here, but the forearm can, seated beside the table. That used to send them away; it is a
       forearm-only study instead.
   Non-dominant is the hand they do not write with — unless that wrist was the one broken, when
   the other is measured (a healed fracture is not the bone being assessed).

   And something may lie in the bone's way. HARDWARE AND CHANGED BONE stay with the patient, and are
   on the form: screws at L4-L5 or cement in L1, an old compression fracture, arthritis. The spine is
   still scanned while two of L1-L4 can be read, and the level is left out of the result (ISCD).
   METAL WORN — a buckle, a piercing, coins — is on nobody's form: it is found by looking, and taken
   off. `art` holds all of it, by the names in core/dxaArtifacts.js, with how many years it has been there.

   Pure: a seed makes one patient, the same every time (the report re-derives from it).
   ============================================================================ */

export const WORN = ['buckle', 'piercing', 'coins'];
export const TABLE_LIMIT_KG = 159;        // 350 lb
export const DELAY_DAYS = { barium: 14, contrast: 7, nuclear: 7, calcium: 1 };
/* Extra mineral the one-third radius has lost in primary hyperparathyroidism, beyond the rest of
   the skeleton: the disease takes cortical bone first and spares trabecular bone, which is the
   whole reason ISCD adds the forearm for it. Applied to forearm scans only. */
export const HPT_FOREARM_LOSS = 0.08;

function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}
const pick = (r, a) => a[Math.floor(r() * a.length)];

const SURNAMES = ['Okonkwo', 'Lindqvist', 'Ferreira', 'Nakamura', 'Vasquez', 'Bergeron', 'Haddad',
  'Kowalski', 'Ashworth', 'Petrova', 'Marchetti', 'Dubois', 'Novak', 'Sandoval', 'Moreau', 'Achebe'];
const FIRST_F = ['Miriam', 'Aiko', 'Rosalind', 'Femi', 'Ingrid', 'Carmen', 'Priya', 'Noor', 'Helen', 'Grace'];
const FIRST_M = ['Emeka', 'Anders', 'Rafael', 'Kenji', 'Marcus', 'Tobias', 'Idris', 'Levi', 'Walter', 'Omar'];

/* One patient. `force` (tests) sets a field's case: { delay: 'pregnant' | 'barium' | ... | null,
   forearm: 'weight' | 'hpt' | 'hips' | 'fusion' | null, bone: 'rods' | 'cement' | 'arthritis' | null,
   worn: 'buckle' | 'piercing' | 'coins' | null, hand: 'R' | 'L', wrist: 'L' | 'R' }
   (wrist: a broken wrist on that side). */
export function makeIntake(seed, force = {}) {
  const r = rng(seed);
  const sex = force.sex || (r() < 0.82 ? 'f' : 'm');           // most DXA patients are women
  const age = force.age ?? Math.round(sex === 'f' ? 44 + r() * 42 : 52 + r() * 34);
  const height = Math.round((sex === 'm' ? 175 : 162) + (r() - 0.5) * 16 - Math.max(0, age - 65) * 0.12);
  let bmi = 19 + r() * 13;
  // which reason (if any) this patient should be sent home for: about one in three. The heavy
  // patient is still drawn here, so a seed is the same person it always was — but over the limit
  // is no longer a reason to send them away: it is a forearm-only study (verdict, below).
  const delayKinds = ['pregnant', 'barium', 'contrast', 'nuclear', 'calcium', 'weight'];
  let delay = 'delay' in force ? force.delay : (r() < 0.34 ? pick(r, delayKinds) : null);
  if (delay === 'pregnant' && (sex === 'm' || age > 50)) delay = sex === 'm' ? 'contrast' : 'calcium';
  const heavy = 'forearm' in force ? force.forearm === 'weight' : delay === 'weight';
  if (delay === 'weight') delay = null;
  if (heavy) bmi = TABLE_LIMIT_KG / (height / 100) ** 2 + 1 + r() * 4;
  const weight = Math.round(bmi * (height / 100) ** 2);

  // ---- the answers
  const prevYears = r();
  const previous = prevYears < 0.4 ? 'No, this is my first one'
    : prevYears < 0.75 ? `Yes, ${2 + Math.floor(r() * 3)} years ago, at this clinic`
    : `Yes, about ${8 + Math.floor(r() * 10)} months ago`;
  let imaging = 'None';
  if (delay === 'barium') imaging = `Barium swallow ${2 + Math.floor(r() * 10)} days ago`;
  else if (delay === 'contrast') imaging = `CT abdomen with IV contrast ${1 + Math.floor(r() * 5)} days ago`;
  else if (delay === 'nuclear') imaging = `Nuclear medicine bone scan ${1 + Math.floor(r() * 5)} days ago`;
  else if (r() < 0.25) imaging = pick(r, ['CT chest with contrast about 3 months ago',
    'Barium enema last year', 'Chest x-ray last month (no contrast)', 'Ultrasound of the thyroid 3 weeks ago']);

  const meds = [];
  const steroids = r() < 0.18, thyroid = r() < 0.2, chemo = r() < 0.1;
  if (steroids) meds.push(pick(r, ['Prednisone 10 mg daily for 8 months', 'Prednisone 5 mg daily for 2 years']));
  if (thyroid) meds.push('Levothyroxine 100 mcg daily');
  if (chemo) meds.push(sex === 'f' ? 'Letrozole (aromatase inhibitor) since breast cancer' : 'Leuprolide injections (androgen deprivation)');
  if (r() < 0.35) meds.push(pick(r, ['Atorvastatin', 'Metformin', 'Lisinopril', 'Omeprazole for 6 years']));
  if (!meds.length) meds.push('None');

  const fragility = r() < 0.22;
  const fracture = fragility ? pick(r, [`Wrist, falling from standing, at ${Math.max(45, age - 1 - Math.floor(r() * 8))}`,
    `Spine (compression fracture) found on x-ray at ${Math.max(50, age - 1 - Math.floor(r() * 5))}`,
    `Hip, falling from standing, at ${Math.max(55, age - 1 - Math.floor(r() * 4))}`])
    : r() < 0.3 ? `Ankle, skiing accident, at ${18 + Math.floor(r() * 15)}` : 'None';

  const sm = r();
  const smoking = sm < 0.55 ? 'Never' : sm < 0.8 ? `Former, quit ${3 + Math.floor(r() * 20)} years ago` : 'Current, about a pack a day';
  const vitamins = pick(r, ['Vitamin D 1000 IU daily', 'Multivitamin daily', 'None', 'Vitamin D 2000 IU and a multivitamin']);
  const calcium = delay === 'calcium' ? pick(r, ['Yes, 600 mg with breakfast this morning', 'Yes, a calcium chew about an hour ago'])
    : r() < 0.4 ? 'Not today (I take it in the evening)' : 'No';
  const cancer = chemo ? (sex === 'f' ? 'Breast cancer, treated 3 years ago' : 'Prostate cancer, on hormone therapy')
    : r() < 0.08 ? 'Skin cancer (basal cell) removed' : 'None';

  let menses = 'Not applicable';
  let menoAge = null;
  if (sex === 'f') {
    if (delay === 'pregnant') menses = `Still having periods; last one ${5 + Math.floor(r() * 3)} weeks ago, could be pregnant`;
    else if (age < 48 && r() < 0.7) menses = `Still having periods; last one ${1 + Math.floor(r() * 3)} weeks ago`;
    else {
      menoAge = Math.min(age, r() < 0.15 ? 40 + Math.floor(r() * 5) : 47 + Math.floor(r() * 8));
      menses = r() < 0.15 ? `Hysterectomy with ovaries removed at ${menoAge}` : `Menopause at ${menoAge}`;
    }
  }

  const fields = [
    { key: 'age', q: 'Age', a: `${age}` },
    { key: 'height', q: 'Height', a: `${height} cm (${Math.floor(height / 30.48)}' ${Math.round((height / 2.54) % 12)}")` },
    { key: 'weight', q: 'Weight', a: `${weight} kg (${Math.round(weight * 2.2046)} lb)` },
    { key: 'previous', q: 'Previous bone density scan?', a: previous },
    { key: 'imaging', q: 'Any x-rays or scans with contrast (barium, CT dye, nuclear medicine) recently?', a: imaging },
    { key: 'meds', q: 'Medications (steroids, thyroid, chemotherapy or hormone therapy)?', a: meds.join('; ') },
    { key: 'fracture', q: 'Have you ever broken a bone? How?', a: fracture },
    { key: 'smoking', q: 'Do you smoke?', a: smoking },
    { key: 'vitamins', q: 'Vitamins taken?', a: vitamins },
    { key: 'calcium', q: 'Have you taken calcium today?', a: calcium },
    { key: 'cancer', q: 'History of cancer?', a: cancer },
    { key: 'menses', q: sex === 'f' ? 'Menstruation / menopause (age)?' : 'Menstruation / menopause?', a: menses },
  ];

  // ---- the bone: how much mineral this skeleton has lost, from what the form says
  const risks = [];
  // (a woman loses bone fastest in the decade after menopause; a man slowly from his fifties)
  let loss;
  if (sex === 'f') { const m = menoAge ?? (age >= 51 ? 51 : null); loss = m != null ? Math.min(0.3, (age - m) * 0.0085) : 0; }
  else loss = Math.max(0, age - 55) * 0.004;
  if (sex === 'f' && menoAge != null && menoAge < 45) { loss += 0.04; risks.push(`Early menopause (${menoAge})`); }
  if (steroids) { loss += 0.08; risks.push('Long-term glucocorticoids'); }
  if (chemo) { loss += 0.06; risks.push(sex === 'f' ? 'Aromatase inhibitor therapy' : 'Androgen deprivation therapy'); }
  if (thyroid) { loss += 0.02; risks.push('Thyroid hormone replacement'); }
  if (fragility) { loss += 0.06; risks.push('Prior fragility fracture'); }
  if (smoking.startsWith('Current')) { loss += 0.05; risks.push('Current smoker'); }
  const bmiNow = weight / (height / 100) ** 2;
  if (bmiNow < 20) { loss += 0.05; risks.push(`Low body weight (BMI ${bmiNow.toFixed(1)})`); }
  loss += (r() - 0.5) * 0.06;
  loss = Math.max(0, Math.min(0.4, loss));

  const name = `${pick(r, SURNAMES)}, ${pick(r, sex === 'm' ? FIRST_M : FIRST_F)}`;
  const id = String(Math.floor(100000 + r() * 899999));

  // ---- the forearm's questions (drawn last, so the answers above are unchanged for a seed)
  const fr = r();
  const fk = heavy ? 'weight' : 'forearm' in force ? force.forearm
    : fr < 0.15 ? pick(r, ['hpt', 'hips', 'fusion']) : null;
  const hand = force.hand || (r() < 0.11 ? 'L' : 'R');            // about one in ten is left-handed
  const f = (k) => fields.find((q) => q.key === k);
  // a broken wrist says which: it decides the forearm when it is the non-dominant one
  const wrist = force.wrist || (/^Wrist/.test(fracture) ? (r() < 0.5 ? 'L' : 'R') : null);
  if (force.wrist) f('fracture').a = `Wrist, falling from standing, at ${Math.max(45, age - 6)}`;
  if (wrist) f('fracture').a = `${wrist === 'L' ? 'Left' : 'Right'} ${f('fracture').a.replace(/^Wrist/, 'wrist')}`;
  const yr = new Date().getFullYear();
  const surgery = fk === 'hips' ? `Both hips replaced (${yr - 9 - Math.floor(r() * 6)} and ${yr - 2 - Math.floor(r() * 5)})`
    : fk === 'fusion' ? 'Spinal fusion, L2 to L5, with rods and screws'
    : r() < 0.12 ? pick(r, ['Knee replacement (right)', 'Gallbladder removed', 'Carpal tunnel release']) : 'None';
  const conditions = fk === 'hpt' ? 'Primary hyperparathyroidism (high calcium on blood tests)'
    : pick(r, ['None', 'None', 'None', 'High blood pressure', 'Type 2 diabetes', 'Asthma', 'Coeliac disease']);
  fields.splice(fields.findIndex((q) => q.key === 'weight') + 1, 0,
    { key: 'hand', q: 'Which hand do you write with?', a: hand === 'L' ? 'Left' : 'Right' });
  fields.splice(fields.findIndex((q) => q.key === 'fracture') + 1, 0,
    { key: 'surgery', q: 'Any surgery or metal in your spine or hips?', a: surgery });
  fields.splice(fields.findIndex((q) => q.key === 'cancer') + 1, 0,
    { key: 'conditions', q: 'Other conditions (parathyroid, kidney, bowel, diabetes)?', a: conditions });
  let faLoss = 0;
  if (fk === 'hpt') { loss = Math.min(0.4, loss + 0.03); faLoss = HPT_FOREARM_LOSS; risks.push('Primary hyperparathyroidism'); }
  if (/Coeliac/.test(conditions)) { loss = Math.min(0.4, loss + 0.03); risks.push('Coeliac disease (malabsorption)'); }

  /* ---- what lies over the bone, or has happened to it. Drawn from a stream of its own, so every
     seed is still the person it was. */
  const q = rng((seed ^ 0x5bd1e995) >>> 0), art = [], years = () => 1 + Math.floor(q() * 7), bk = q(), wk = q(), pk = [pick(q, ['rods', 'cement', 'arthritis']), pick(q, WORN)];
  if (/^Spine/.test(fracture)) { const at = +/at (\d+)/.exec(fracture)[1]; art.push({ k: 'crush', years: Math.max(0, age - at) }); f('fracture').a = `Spine (compression fracture of L1) found on x-ray at ${at}`; }
  const bone = 'bone' in force ? force.bone : !fk && !art.length && bk < 0.2 ? pk[0] : null, y = years();
  if (bone) art.push({ k: bone, years: y });
  if (bone === 'rods') f('surgery').a = `Spinal fusion, L4 to L5, with rods and screws (${yr - y})`;
  if (bone === 'cement') f('surgery').a = `Vertebroplasty: cement injected into L1 (${yr - y})`;
  if (bone === 'arthritis') f('conditions').a = `${conditions === 'None' ? '' : `${conditions}; `}Osteoarthritis of the lower back`.replace(/; O/, '; o');
  if (fk === 'fusion') art.push({ k: 'rods', years: y });
  if (delay === 'calcium') art.push({ k: 'tablets', years: 0 });
  if (delay === 'barium') art.push({ k: 'barium', years: 0 });
  const worn = 'worn' in force ? force.worn : wk < 0.35 ? pk[1] : null;
  if (worn) art.push({ k: worn, years: 0 });

  const P = {
    seed, sex, age, height, weight, bmi: +bmiNow.toFixed(1),
    name, id,
    fields, risks, loss: +loss.toFixed(3), faLoss, art,
    indication: risks.length ? 'Osteoporosis screening; risk factors below'
      : sex === 'f' ? (age >= 65 ? 'Routine screening, woman 65 or older' : 'Postmenopausal screening')
      : 'Screening, man with risk of bone loss',
  };
  P.verdict = intakeVerdict(P);
  P.prior = priorVisit(previous, r);
  return P;
}
/* THE VISIT BEFORE, for the patients who say there was one: how long ago, how much denser their bone was
   then (`change`, a share of today's), and `j`, eight draws from -1 to 1 for how they lay and how the
   zones were placed that day. Most people lose half a per cent to two per cent a year; one in five
   has been gaining, on treatment. */
export function priorVisit(answer, r = Math.random) {
  const y = /(\d+) years? ago/.exec(answer), m = /(\d+) months? ago/.exec(answer); if (!y && !m) return null;
  const years = y ? +y[1] : +(m[1] / 12).toFixed(2), rate = r() < 0.2 ? -(0.008 + 0.012 * r()) : 0.004 + 0.02 * r();
  return { years, change: +(rate * years).toFixed(4), j: Array.from({ length: 8 }, () => +(r() * 2 - 1).toFixed(3)) };
}

/* Whether the scan must wait, and why: read off the ANSWERS, as the technologist would. */
export function intakeVerdict(P) {
  const a = Object.fromEntries(P.fields.map((f) => [f.key, f.a]));
  const reasons = [];
  const days = (s) => { const m = /(\d+) days? ago/.exec(s); return m ? +m[1] : null; };
  const img = a.imaging || '', d = days(img);
  if (/barium/i.test(img) && d != null && d <= DELAY_DAYS.barium)
    reasons.push(`Barium study ${d} days ago: barium in the bowel overlies the spine and hips. Wait ${DELAY_DAYS.barium} days.`);
  if (/(contrast|dye)/i.test(img) && !/barium/i.test(img) && d != null && d <= DELAY_DAYS.contrast)
    reasons.push(`Iodinated contrast ${d} days ago. Wait ${DELAY_DAYS.contrast} days.`);
  if (/nuclear/i.test(img) && d != null && d <= DELAY_DAYS.nuclear)
    reasons.push(`Nuclear medicine study ${d} days ago: the tracer is still in the body. Wait ${DELAY_DAYS.nuclear} days.`);
  if (/^yes/i.test(a.calcium || ''))
    reasons.push('Calcium taken today: an undissolved tablet can lie over the lumbar spine and read as bone. Rebook in 24 hours, no calcium beforehand.');
  if (/could be pregnant/i.test(a.menses || ''))
    reasons.push('Possibly pregnant: postpone until pregnancy is excluded.');
  /* WHICH SITES. The spine and the hip by default; the forearm added, or standing in, per ISCD. */
  const sites = new Set(['spine', 'hip']), why = [];
  const sx = a.surgery || '', cond = a.conditions || '';
  if (P.weight > TABLE_LIMIT_KG) {
    sites.clear(); sites.add('forearm');
    why.push(`${P.weight} kg is over the table limit (${TABLE_LIMIT_KG} kg): the spine and hip cannot be scanned here. `
      + 'ISCD: measure the forearm instead, the patient seated beside the table with the arm on it.');
  } else {
    if (/both hips replaced/i.test(sx)) {
      sites.delete('hip'); sites.add('forearm');
      why.push('Both hips replaced: neither hip can be measured. ISCD: add the forearm when a hip cannot be measured.');
    }
    // ISCD: the spine is reported from the vertebrae that can be read, and two of them are enough
    if (/spinal fusion|rods|screws/i.test(sx)) {
      const m = /L(\d) to L(\d)/.exec(sx), lost = m ? [1, 2, 3, 4].filter((l) => l >= +m[1] && l <= +m[2]).map((l) => `L${l}`) : ['L1', 'L2', 'L3', 'L4'];
      if (lost.length > 2) {
        sites.delete('spine'); sites.add('forearm');
        why.push('Spinal fusion with hardware: the lumbar spine cannot be interpreted. ISCD: add the forearm when the spine cannot be measured.');
      } else why.push(`Screws in ${lost.join(' and ')}: leave ${lost.length > 1 ? 'them' : 'it'} out of the result. ISCD: the other vertebrae can still be reported.`);
    }
    const one = /cement injected into (L\d)/i.exec(sx) || /compression fracture of (L\d)/i.exec(a.fracture || '');
    if (one && sites.has('spine')) why.push(`${/cement/i.test(one[0]) ? 'Cement' : 'A compression fracture'} in ${one[1]}: leave it out of the result. ISCD: the other vertebrae can still be reported.`);
    if (/arthritis of the lower back/i.test(cond) && sites.has('spine')) why.push('Arthritis adds bone to the spine: compare the levels, and leave out one that differs from the next by more than 1.0 T.');
    if (/hyperparathyroidism/i.test(cond)) {
      sites.add('forearm');
      why.push('Hyperparathyroidism takes cortical bone first, and the one-third radius is nearly all cortex. ISCD: add the forearm.');
    }
  }
  const plan = ['spine', 'hip', 'forearm'].filter((s) => sites.has(s));
  // the non-dominant forearm, unless that is the wrist that was broken
  const writes = /^left/i.test(a.hand || '') ? 'L' : 'R';
  let forearmSide = writes === 'R' ? 'L' : 'R';
  const broke = /^(left|right) wrist/i.exec(a.fracture || '');
  const sideName = (s) => (s === 'L' ? 'left' : 'right');
  if (sites.has('forearm')) {
    if (broke && broke[1][0].toUpperCase() === forearmSide) {
      forearmSide = writes;
      why.push(`The ${sideName(writes === 'R' ? 'L' : 'R')} (non-dominant) wrist was broken: measure the ${sideName(writes)} forearm instead.`);
    } else why.push(`Writes with the ${sideName(writes)} hand: the ${sideName(forearmSide)} forearm is the non-dominant one.`);
  }
  return { delay: reasons.length > 0, reasons, plan, why, forearmSide };
}
