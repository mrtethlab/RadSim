// The tutorials point at real controls by selector (tutorial-content.js). A control renamed or
// removed leaves its step lighting nothing ("not on screen yet") with no error anywhere, so every
// id a step names must be in the page: in index.html, or made at run time by a module (listed).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as T from '../src/tutorial-content.js';
import { makePatient, PRACTICE_SEED, resolve } from '../src/core/mrSafety.js';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
// ids that modules create, not the page (each checked where it is made)
// (mri.js writes its console column, consoleHtml)
const RUNTIME = new Set(['tutGoal', 'mrName', 'mrStart', 'mrEnd', 'mrSarV', 'mrListen']);
const mri = readFileSync(new URL('../src/mri.js', import.meta.url), 'utf8') + readFileSync(new URL('../src/mriDesk.js', import.meta.url), 'utf8');
const TUTS = { XRAY_STEPS: 'x-ray', CT_STEPS: 'CT', CONTRAST_STEPS: 'contrast', EDITOR_STEPS: 'editor', BARIUM_STEPS: 'barium',
  FLUORO_STEPS: 'fluoroscopy', MAMMO_STEPS: 'mammography', US_STEPS: 'ultrasound', DXA_STEPS: 'DXA', MRI_STEPS: 'MRI' };

test('every tutorial step names controls the page has', () => {
  let n = 0;
  for (const [k, name] of Object.entries(TUTS)) {
    for (const s of T[k]) {
      assert.ok(s.title && s.text, `${name}: a step without a title or text`);
      for (const sel of [].concat(s.sel || [])) {
        for (const [, id] of sel.matchAll(/#([A-Za-z][\w-]*)/g)) {
          n++;
          assert.ok(RUNTIME.has(id) || html.includes(`id="${id}"`), `${name} · ${s.title}: #${id} is not in the page`);
        }
      }
      if (s.goal) assert.equal(typeof s.goal.done, 'function', `${name} · ${s.title}: a goal without done()`);
    }
  }
  assert.ok(n > 100, `${n} ids checked`);
});

// The MRI column is rewritten at every stage, so its steps name buttons by what they do.
test('the MRI steps name buttons and blocks that the MRI modules write', () => {
  let n = 0;
  for (const s of T.MRI_STEPS) {
    for (const sel of [].concat(s.sel)) {
      for (const [, act] of sel.matchAll(/\[data-act=(\w+)\]/g)) { n++; assert.match(mri, new RegExp(`['"]${act}['"]`), `${s.title}: no button does "${act}"`); }
      for (const [, cls] of sel.matchAll(/\.(mr[\w-]*)/g)) { n++; assert.match(mri, new RegExp(`['" ]${cls}['" $]`), `${s.title}: nothing has the class ${cls}`); }
      for (const [, at] of sel.matchAll(/\[data-at=(\w+)\]/g)) { n++; assert.ok(mri.includes(`['${at}', '`), `${s.title}: there is no stage "${at}"`); }
      for (const [, id] of sel.matchAll(/#(mr[\w-]*)/g)) { n++; assert.ok(html.includes(`id="${id}"`) || mri.includes(`id="${id}"`) || mri.includes('id="mr${k}V"') && /^mr(Sar|Pns|Db)V$/.test(id), `${s.title}: nothing makes #${id}`); }
    }
  }
  assert.ok(n > 20, `${n} names checked`);
});

test('the tutorial patient has something to find on the form, and can be scanned', () => {
  const p = makePatient(PRACTICE_SEED, 'brain'), yes = p.form.filter((f) => f.yes);
  assert.deepEqual(yes.map((f) => f.id).sort(), ['eye', 'patch']);
  assert.ok(!yes.some((f) => f.yes.stop), 'nothing that calls the scan off');
  for (const f of yes) assert.ok(resolve(f, f.yes.act[0]).ok, `${f.id} can be settled`);
  assert.ok(Math.abs(p.pose[0]) > 0.5 && Math.abs(p.pose[1]) > 0.5, 'the head is crooked enough to line up');
});

test('the new features each have their step', () => {
  const titles = (k) => T[k].map((s) => s.title).join(' | ');
  assert.match(titles('XRAY_STEPS'), /Bend the joints/);
  assert.match(titles('XRAY_STEPS'), /pasting/i);
  assert.match(titles('FLUORO_STEPS'), /guidewire/i);
  assert.match(titles('FLUORO_STEPS'), /ankle reduction/i);
  assert.match(titles('DXA_STEPS'), /forearm/i);
  assert.match(titles('DXA_STEPS'), /The exam/);
  assert.match(titles('MAMMO_STEPS'), /Position/);
  assert.match(titles('US_STEPS'), /Spectral Doppler/);
  assert.match(titles('MRI_STEPS'), /The safety form.*Run the localizer.*Plan the slices.*End the exam/);
});
