/* ============================================================================
   THE DENSITOMETRY REPORT

   A DXA study's deliverable is not the picture, it is the page: a referrer never
   sees the scan, they see a number, a T-score, and a curve with the patient's dot
   on it. This module builds that page in the shape of the General Electrons Loonar iDexa printout
   the mode is modelled on — header block, the image with the analysed regions
   outlined, BMD-against-age with the WHO bands behind it, the densitometry table,
   the trend chart and trend table, and the small print at the bottom.

   Everything the simulation knows is carried through: age, sex, weight, the
   per-level BMD/BMC/area, T and Z, the serial history. Everything it cannot know
   is invented ONCE per patient and then held — name, ID, ethnicity, birth date,
   referrer — because a follow-up study that renamed the patient would be worse
   than useless for teaching what a trend report is.
   ============================================================================ */

import { refOf, ageMean, scores, classify, ISCD_Z_AGE, isForearm, lscFor, changeVs, pairOf, ONE } from './dxa.js';

/* ---- the invented half -------------------------------------------------------
   Deterministic from a seed so a re-render of the same study produces the same
   person; the seed is drawn once when the patient is created. */
function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}
const SURNAMES = ['Okonkwo', 'Lindqvist', 'Ferreira', 'Nakamura', 'Vasquez', 'Bergeron',
  'Haddad', 'Kowalski', 'Ashworth', 'Petrova', 'Marchetti', 'Dubois', 'Novak', 'Sandoval'];
const FIRST_F = ['Miriam', 'Aiko', 'Rosalind', 'Femi', 'Ingrid', 'Carmen', 'Priya', 'Noor'];
const FIRST_M = ['Emeka', 'Anders', 'Rafael', 'Kenji', 'Marcus', 'Tobias', 'Idris', 'Levi'];
const ETHNIC = ['White', 'Black', 'Hispanic', 'Asian', 'Other'];
const REFERRERS = ['Dr. Phlox', 'Dr. Okafor', 'Dr. Lindholm', 'Dr. Amara', 'Dr. Whitfield'];

export function makePatient(sex, age, seed) {
  const r = rng(seed ?? ((Date.now() ^ (age * 7919)) >>> 0));
  const first = (sex === 'm' ? FIRST_M : FIRST_F)[Math.floor(r() * 8)];
  const last = SURNAMES[Math.floor(r() * SURNAMES.length)];
  const id = String(Math.floor(100000 + r() * 899999));
  const eth = ETHNIC[Math.floor(r() * ETHNIC.length)];
  // a birth date consistent with the age slider, which the report then re-derives
  const now = new Date();
  const by = now.getFullYear() - age;
  const bm = 1 + Math.floor(r() * 12), bd = 1 + Math.floor(r() * 28);
  return { name: `${last}, ${first}`, id, ethnicity: eth,
           dob: new Date(by, bm - 1, bd), referrer: REFERRERS[Math.floor(r() * REFERRERS.length)],
           height: Math.round((sex === 'm' ? 176 : 163) + (r() - 0.5) * 16) };
}
export const fmtDate = (d) => `${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate())
  .padStart(2, '0')}/${d.getFullYear()}`;

/* ---- BMD against age, with the WHO bands behind it ---------------------------
   The bands are not decoration: T is measured from the YOUNG-ADULT mean, so the
   -1.0 and -2.5 lines are horizontal in BMD, while the reference curve running
   through them falls with age. That is the whole reason an 80-year-old can sit
   in the yellow and still be unremarkable for her age — the dot is below the
   young-adult line but on the age line. Drawing both is what makes T and Z
   visibly different quantities rather than two numbers in a table. */
const AXES = { radius33: [0.40, 0.90, 0.10] };     // [low, high, tick step], g/cm2
export function drawAgeChart(cv, opts) {
  const { site, sex, points, xMin = 20, xMax = 100 } = opts;
  const r = refOf(site, sex);
  const g = cv.getContext('2d');
  const W = cv.width, H = cv.height;
  const L = 46, R = 34, T = 12, B = 30;
  /* The spine and hip share one axis, 0.58-1.42, as the printout draws them. The one-third
     radius lives below it entirely — young adults peak at 0.69 — and on that axis its whole
     curve and all three bands squeezed into the bottom third, so it gets its own. */
  const own = AXES[site];
  const yLo = own ? own[0] : Math.min(0.58, r.yMean - 4.2 * r.ySD);
  const yHi = own ? own[1] : Math.max(1.42, r.yMean + 2.2 * r.ySD);
  const tick0 = own ? own[0] : 0.58, tickD = own ? own[2] : 0.12;
  const px = (a) => L + (a - xMin) / (xMax - xMin) * (W - L - R);
  const py = (v) => T + (yHi - v) / (yHi - yLo) * (H - T - B);
  g.clearRect(0, 0, W, H);
  // the three WHO zones, painted as horizontal bands in BMD
  const t1 = r.yMean - 1.0 * r.ySD, t25 = r.yMean - 2.5 * r.ySD;
  const band = (a, b, fill) => { g.fillStyle = fill;
    g.fillRect(L, py(b), W - L - R, Math.max(0, py(a) - py(b))); };
  band(t1, yHi, '#1f8f43');            // normal
  band(t25, t1, '#d8c341');            // osteopenia
  band(yLo, t25, '#c0392b');           // osteoporosis
  // the age-matched mean, and +/- 1 SD around it
  g.strokeStyle = 'rgba(0,0,0,.55)'; g.lineWidth = 1;
  for (const off of [-1, 0, 1]) {
    g.beginPath();
    for (let a = xMin; a <= xMax; a++) {
      const v = ageMean(site, sex, a) + off * r.ySD;
      a === xMin ? g.moveTo(px(a), py(v)) : g.lineTo(px(a), py(v));
    }
    g.stroke();
  }
  // frame + ticks
  g.strokeStyle = '#333'; g.strokeRect(L + .5, T + .5, W - L - R - 1, H - T - B - 1);
  g.fillStyle = '#111'; g.font = '9px ui-monospace, monospace'; g.textAlign = 'right';
  for (let v = tick0; v <= yHi + 1e-6; v += tickD) {
    if (v < yLo) continue;
    g.fillText(v.toFixed(2), L - 4, py(v) + 3);
  }
  g.textAlign = 'center';
  for (let a = xMin; a <= xMax; a += 10) g.fillText(String(a), px(a), H - B + 14);
  g.fillText('Age (years)', (L + W - R) / 2, H - 4);
  // zone labels, in the corner of each band like the printout
  g.textAlign = 'left'; g.fillStyle = '#fff'; g.font = '10px system-ui, sans-serif';
  g.fillText('Normal', L + 5, py(yHi) + 12);
  if (py(t1) - py(yHi) > 22) g.fillText('Osteopenia', L + 5, py(t1) + 12);
  g.fillText('Osteoporosis', L + 5, py(t25) + 12);
  // the patient: older studies hollow, the current one filled, joined in order
  const pts = (points || []).filter((p) => p.bmd > 0);
  g.strokeStyle = '#111'; g.lineWidth = 1.4;
  g.beginPath();
  pts.forEach((p, i) => { const X = px(p.age), Y = py(p.bmd);
    i === 0 ? g.moveTo(X, Y) : g.lineTo(X, Y); });
  if (pts.length > 1) g.stroke();
  pts.forEach((p, i) => {
    const X = px(p.age), Y = py(p.bmd), last = i === pts.length - 1;
    g.fillStyle = last ? '#111' : '#fff';
    g.strokeStyle = '#111'; g.lineWidth = 1.4;
    g.fillRect(X - 4, Y - 4, 8, 8); g.strokeRect(X - 4, Y - 4, 8, 8);
  });
  // right-hand T axis, which is just the left axis re-labelled
  g.fillStyle = '#111'; g.textAlign = 'left'; g.font = '9px ui-monospace, monospace';
  for (let t = 2; t >= -5; t--) {
    const v = r.yMean + t * r.ySD;
    if (v < yLo || v > yHi) continue;
    g.fillText(String(t), W - R + 6, py(v) + 3);
  }
}

/* ---- the page ---------------------------------------------------------------- */
const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

const ZONE = { Neck: 'Femoral neck', Total: 'Total hip' };
export function reportHTML(entry, history, charts, prec = null) {
  const p = entry.patient, spine = entry.region === 'spine';
  // L1 to L4 down the page; the hip's two zones, each scored against its own reference
  const rows = entry.rois.slice().sort((a, b) => a.label.localeCompare(b.label));
  const label = entry.regionLabel;
  // a forearm study is its one region, so the sum row IS the study and the region rows are empty
  const forearm = isForearm(entry.region);
  const span = entry.span, gone = rows.filter((r) => r.out).map((r) => r.label);
  const line = (r) => {
    const s = scores(r.bmd, r.site || 'total', entry.sex, entry.age);
    return `<tr${r.out ? ' class="out"' : ''}><td>${ZONE[r.label] || r.label}${r.out ? ' <small>left out</small>' : ''}</td><td>${r.area.toFixed(2)}</td><td>${r.bmc.toFixed(2)}</td>`
      + `<td><b>${r.bmd.toFixed(3)}</b></td><td>${s.T.toFixed(1)}</td><td>${s.Z.toFixed(1)}</td></tr>`;
  };
  // the trend rows: newest first, each against the one before it, judged on the LSC on file
  const hist = history.filter((h) => h.region === entry.region);
  const lsc = lscFor(entry.region, prec);
  const trend = hist.map((h, i) => {
    const prev = hist[i + 1];
    const two = prev && pairOf(h, prev), c = two ? changeVs(two.prev, two.cur, lsc) : null;
    return `<tr><td>${fmtDate(h.when)}</td><td>${h.age.toFixed(1)}</td>`
      + `<td><b>${h.mean.toFixed(3)}</b>${spine ? ` <small>${h.span}</small>` : ''}</td>`
      + `<td>${c == null ? '—' : (c.d > 0 ? '+' : '') + c.d.toFixed(3)}</td>`
      + `<td>${c == null ? '—' : (c.pc > 0 ? '+' : '') + c.pc.toFixed(1) + ' %' + (c.sig ? ' *' : '')}</td></tr>`;
  }).join('');
  /* THE SENTENCE A REFERRER READS. The table marks significance with an asterisk; the follow-up
     question deserves words: how much it changed since the last study, against what bar, and so
     whether it is a change at all. The entry on show is compared with the study before it. */
  const i0 = hist.indexOf(entry);
  const both = i0 >= 0 && hist[i0 + 1] ? pairOf(entry, hist[i0 + 1]) : null, vsPrev = both ? changeVs(both.prev, both.cur, lsc) : null;
  const lscTxt = lsc.measured ? `${lsc.abs.toFixed(3)} g/cm&sup2; (${lsc.pct.toFixed(1)} %)` : `${lsc.pct.toFixed(1)} %`;
  const verdict = vsPrev ? `<div class="dxrep-note" style="margin-top:6px"><b>Since ${fmtDate(hist[i0 + 1].when)}${both.same ? '' : `, ${both.span} in both`}:</b> `
    + `${vsPrev.d > 0 ? '+' : ''}${vsPrev.d.toFixed(3)} g/cm&sup2; (${vsPrev.pc > 0 ? '+' : ''}${vsPrev.pc.toFixed(1)} %), `
    + (vsPrev.sig ? `which exceeds the least significant change of ${lscTxt}: a significant ${vsPrev.d < 0 ? 'decrease' : 'increase'}.`
      : `within the least significant change of ${lscTxt}: no significant change.`)
    + (lsc.measured ? '' : ' (No precision assessment on file: this LSC is a placeholder, not a measured one.)')
    + (entry.match ? `<br><b>Zones ${entry.match.ok ? 'comparable' : 'not comparable'} with that study</b>${entry.match.ok ? '.' : `: ${entry.match.fix.map((f) => esc(f.replace(/^[A-Z](?=[a-z])/, (c) => c.toLowerCase()))).join('; ')}.`}` : '')
    + '</div>' : '';
  const cl = entry.nodx ? { label: ONE, cls: 'below' } : classify(entry.T, entry.Z, entry.age), dx = cl.label;
  return `
<div class="dxrep-page">
  <div class="dxrep-hd">
    <div class="dxrep-org">RadSim Bone Densitometry</div>
    <div class="dxrep-addr">Simulated imaging department</div>
    <div class="dxrep-addr">Training report &middot; not a clinical document</div>
  </div>
  <table class="dxrep-pt">
    <tr><td class="k">Patient:</td><td>${esc(p.name)}</td><td class="k">Referring Physician:</td><td>${esc(p.referrer)}</td></tr>
    <tr><td class="k">Birth Date:</td><td>${fmtDate(p.dob)}</td><td class="k">Patient ID:</td><td>${esc(p.id)}</td></tr>
    <tr><td class="k">Height:</td><td>${p.height} cm</td><td class="k">Measured:</td><td>${fmtDate(entry.when)}</td></tr>
    <tr><td class="k">Weight:</td><td>${entry.weight} kg</td><td class="k">Analyzed:</td><td>${fmtDate(entry.analyzed || entry.when)}${entry.analyzed ? ' (zones adjusted)' : ''}</td></tr>
    <tr><td class="k">Sex:</td><td>${entry.sex === 'm' ? 'Male' : 'Female'}</td>
        <td class="k">Ethnicity:</td><td>${esc(p.ethnicity)}</td></tr>
    <tr><td class="k">Age:</td><td>${entry.age}</td><td class="k">Scan Mode:</td><td>Standard &middot; 146.0 &micro;Gy</td></tr>
  </table>
  ${entry.intake ? `<div class="dxrep-hx"><div class="dxrep-cap">Clinical history (intake questionnaire)</div>
    <div><b>Indication:</b> ${esc(entry.intake.indication)}</div>
    <div><b>Risk factors:</b> ${entry.intake.risks.length ? entry.intake.risks.map(esc).join('; ') : 'none reported'}</div>
    <table class="dxrep-qa">${entry.intake.answers.filter(([q]) => !/^(Age|Height|Weight)$/.test(q))
      .map(([q, a]) => `<tr><td>${esc(q)}</td><td>${esc(a)}</td></tr>`).join('')}</table></div>` : ''}
  <div class="dxrep-body">
    <div class="dxrep-col">
      <div class="dxrep-cap">${esc(label)} Bone Density</div>
      <img class="dxrep-img" src="${entry.img}" alt="">
      <div class="dxrep-note">Image not for diagnosis${entry.hand > 0.0005 ? ` &middot; ${(100 * entry.hand).toFixed(1)} % of a zone painted by hand` : ''}</div>
    </div>
    <div class="dxrep-col">
      <div class="dxrep-cap">Reference: young adult and age-matched (simulated) ${esc(label)}: ${span} (BMD)</div>
      <img class="dxrep-chart" src="${charts.age}" alt="">
      <table class="dxrep-tab">
        <tr><th>Region</th><th>Area<br><small>(cm&sup2;)</small></th><th>BMC<br><small>(g)</small></th>
            <th>BMD<br><small>(g/cm&sup2;)</small></th><th>Young-Adult<br>T-score</th><th>Age-Matched<br>Z-score</th></tr>
        ${(spine ? rows : rows.filter((r) => r.label === 'Neck')).map(line).join('')}
        <tr class="sum"><td>${span}</td><td>${entry.area.toFixed(2)}</td><td>${entry.bmc.toFixed(2)}</td>
            <td><b>${entry.mean.toFixed(3)}</b></td><td><b>${(entry.totT ?? entry.T).toFixed(1)}</b></td>
            <td><b>${(entry.totZ ?? entry.Z).toFixed(1)}</b></td></tr>
      </table>
    </div>
  </div>
  <div class="dxrep-dx dxrep-${cl.cls}">${entry.nodx ? `${dx}. Use another site.` : `${dx} &middot; T ${entry.T.toFixed(1)} &middot; Z ${entry.Z.toFixed(1)}`}${entry.dxSite ? ` &middot; ${entry.dxSite}` : ''}</div>
  ${gone.length ? `<div class="dxrep-note">Left out of the result: ${gone.join(', ')}. Compared with a reference for ${span}.</div>` : ''}
  ${hist.length > 1 ? `
  <div class="dxrep-cap" style="margin-top:14px">Densitometry Trend: ${span}</div>
  <img class="dxrep-chart wide" src="${charts.trend}" alt="">
  <table class="dxrep-tab">
    <tr><th>Measured Date</th><th>Age<br><small>(years)</small></th><th>BMD<br><small>(g/cm&sup2;)</small></th>
        <th>Change vs<br>Previous (g/cm&sup2;)</th><th>Change vs<br>Previous (%)</th></tr>
    ${trend}
  </table>${verdict}` : '<div class="dxrep-note" style="margin-top:12px">Single study — no trend available. '
    + 'Store another scan to build a series.</div>'}
  <div class="dxrep-fine">
    (*) Indicates significant change based on the 95 % confidence interval (LSC = ${lscTxt}
    for ${esc(label)} ${span}${lsc.measured ? `, from the technologist's precision assessment of ${fmtDate(new Date(lsc.when))}, ${lsc.df} degrees of freedom`
      : ': a placeholder &mdash; no precision assessment on file for this site'}). ${forearm && entry.faLen
      ? `Region centred ${(entry.faLen / 3).toFixed(1)} cm above the ulnar styloid, a third of the ${entry.faLen.toFixed(1)} cm forearm length (styloid to olecranon); `
        + 'the same length must be used at follow-up, or the region moves. ' : ''}Simulated reference population, matched for age and sex. World Health Organization definition of Osteoporosis and Osteopenia: Normal =
    T-score at or above &minus;1.0 SD; Osteopenia = T-score between &minus;1.0 and &minus;2.5 SD;
    Osteoporosis = T-score at or below &minus;2.5 SD. ${entry.sex === 'm' && forearm
      ? 'The 33 % radius is scored against the young white female reference for men too, as ISCD (2019) '
        + 'recommends at every site.'
      : entry.sex === 'm'
      ? 'T-scores for this patient are against a young healthy male reference, the console default for '
        + 'men. ISCD (2019) recommends the uniform white female reference for men of all ethnic groups, '
        + 'which would raise these T-scores.'
      : 'WHO definitions only apply when a young healthy Caucasian Women reference database is used '
        + 'to determine T-scores.'}${cl.by === 'Z'
      ? ` Patient under ${ISCD_Z_AGE}: per ISCD the WHO categories are not applied; classified by `
        + 'Z-score (&le; &minus;2.0 = below the expected range for age).'
      : ''}
    <br>Simulated study &mdash; RadSim densitometry. Patient identifiers are fictitious.
  </div>
</div>`;
}
