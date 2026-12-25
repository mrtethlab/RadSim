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
const TUTS = { XRAY_STEPS: 'x-ray', CT_STEPS: 'CT', CONTRAST_STEPS: 'contrast', ECG_STEPS: 'ECG', EDITOR_STEPS: 'editor', BARIUM_STEPS: 'barium',
  FLUORO_STEPS: 'fluoroscopy', IV_STEPS: 'IV', MAMMO_STEPS: 'mammography', US_STEPS: 'ultrasound', DXA_STEPS: 'DXA', MRI_STEPS: 'MRI' };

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

// The contrast and barium panels are shut, and locked until the subject has the anatomy. Learners skip
// steps, so each step that lights something inside one has to bring it up by itself.
function block(id) {                       // the markup of one element, by its id
  const from = html.lastIndexOf('<div', html.indexOf(`id="${id}"`));
  let depth = 0;
  for (const m of html.slice(from).matchAll(/<(\/?)div\b/g)) if (!(depth += m[1] ? -1 : 1)) return html.slice(from, from + m.index);
  return '';
}
function fakeRoom(able) {                  // a hand on the table; `able` is what each panel needs
  const classes = (...c) => { const s = new Set(c); return { contains: (x) => s.has(x), set: (x, on) => (on ? s.add(x) : s.delete(x)) }; };
  const st = { subject: 'hand', subjectLoading: false, voxelModel: {} }, els = {};
  for (const [panel, tab] of [['ctrstPanel', 'ctrstTab'], ['giPanel', 'giTab']]) {
    const c = classes('blocked');
    els[panel] = { classList: c };
    els[tab] = { click: () => { if (!c.contains('blocked')) c.set('open', !c.contains('open')); } };
  }
  els.subjectSel = { value: 'hand', dispatchEvent() {
    st.subjectLoading = true;
    setTimeout(() => { st.subject = this.value; st.subjectLoading = false; for (const p in able) els[p].classList.set('blocked', !able[p].includes(st.subject)); }, 20);
  } };
  globalThis.window = { __radsimState: st };
  globalThis.document = { getElementById: (id) => els[id] || null, body: { classList: classes('tut-on') } };
  return { st, open: (p) => els[p].classList.contains('open') };
}
test('a step inside the contrast or barium panel opens it, whatever was skipped', async () => {
  const able = { ctrstPanel: ['chest', 'chestabdopelvis'], giPanel: ['chestabdopelvis'] };
  try {
    for (const [k, panel, tab, count] of [['CONTRAST_STEPS', 'ctrstPanel', 'ctrstTab', 8], ['BARIUM_STEPS', 'giPanel', 'giTab', 5]]) {
      const markup = block(panel), own = (id) => id !== tab && markup.includes(`id="${id}"`);
      let inside = 0;
      for (const s of T[k].slice(1)) {
        const ids = [].concat(s.sel).flatMap((q) => [...q.matchAll(/#([\w-]+)/g)].map((m) => m[1]));
        const room = fakeRoom(able);
        await s.before?.();
        if (ids.some(own)) {
          inside++;
          assert.ok(room.open(panel), `${s.title}: its panel is still shut`);
          assert.ok(able[panel].includes(room.st.subject), `${s.title}: on the ${room.st.subject}`);
        } else if (ids.includes(tab)) {
          assert.ok(!room.open(panel), `${s.title}: opened before the learner does it`);
          assert.ok(able[panel].includes(room.st.subject), `${s.title}: the tab is locked`);
        }
      }
      assert.equal(inside, count, `${k}: steps inside the panel`);
    }
  } finally { delete globalThis.window; delete globalThis.document; }
});

test('the new features each have their step', () => {
  const titles = (k) => T[k].map((s) => s.title).join(' | ');
  assert.match(titles('XRAY_STEPS'), /Bend the joints/);
  assert.match(titles('XRAY_STEPS'), /pasting/i);
  assert.match(titles('FLUORO_STEPS'), /guidewire/i);
  assert.match(titles('FLUORO_STEPS'), /ankle reduction/i);
  assert.match(titles('DXA_STEPS'), /forearm/i);
  assert.match(titles('DXA_STEPS'), /The exam/);
  assert.match(titles('DXA_STEPS'), /Line up the laser.*Adjust the zones.*Paint what counts.*Draw round it.*Regenerate the report.*Match the last scan.*Metal reads as bone.*Leave a vertebra out/);
  assert.match(titles('MAMMO_STEPS'), /Position/);
  assert.match(titles('US_STEPS'), /Spectral Doppler/);
  assert.match(titles('MRI_STEPS'), /The safety form.*Run the localizer.*Plan the slices.*End the exam/);
});

test('one button for the vendor tutorials, which asks for the scanner', async () => {
  const { readFileSync } = await import('node:fs'), f = (p) => readFileSync(new URL(p, import.meta.url), 'utf8'), html = f('../index.html'), js = f('../src/tutorial.js');
  assert.equal(html.split('data-tut="vendor"').length - 1, 1); assert.ok(!/data-tut="console2?"/.test(html));
  assert.ok(js.includes("b.dataset.tut === 'vendor') askVendor(b)"));
  for (const v of ['electrons', 'cannon']) assert.ok(html.includes(`data-vendor="${v}"`) && new RegExp(`TUT_VENDOR = .*'${v}'`).test(js), v);
});

// Read beside a control that is being used: short sentences, few of them.
test('every step is short and in short sentences', () => {
  let n = 0;
  for (const [k, v] of Object.entries(T)) {
    for (const s of [].concat(v).flatMap((q) => (q.touch ? [q, { ...q, text: q.touch }] : [q]))) {
      const lines = s.text.replace(/<\/?(ul|li)>/g, '\n').replace(/<[^>]+>/g, '').split('\n').map((x) => x.trim()).filter(Boolean);
      const words = (x) => x.split(/\s+/).length;
      n++;
      assert.ok(lines.reduce((a, x) => a + words(x), 0) <= 55, `${k} · ${s.title}: too long`);
      for (const x of lines.flatMap((l) => l.split(/(?<=[.!?:])\s+/))) assert.ok(words(x) <= 20, `${k} · ${s.title}: "${x}"`);
    }
  }
  assert.ok(n > 200, `${n} steps read`);
});

// The page is shut except for what a step lights, so the button its goal needs has to be lit too.
test('a step that asks for an exposure or a scan lights the button for it', () => {
  const need = { XRAY_STEPS: [/expose again|hold EXPOSE/i, /rotor|fire/], MAMMO_STEPS: [/exposure|Expose/, /mmExposeRow/], DXA_STEPS: [/scan it|scan again|scan the hip|SCAN/, /dxScanRow/],
    FLUORO_STEPS: [/pedal/i, /flPedalRow/] };
  for (const [k, [ask, sel]] of Object.entries(need)) {
    const steps = T[k].filter((s) => s.goal && ask.test(s.goal.label));
    assert.ok(steps.length, k);
    for (const s of steps) assert.match([].concat(s.sel).join(' '), sel, `${k} · ${s.title}`);
  }
});

// scoutsReady is on from the start of the first scout, so on its own it ticked the step one scout early.
test('the scout steps are done after the last scout, not the first', () => {
  const was = globalThis.window;
  try {
    for (const [k, title] of [['CT_STEPS', 'Take the scouts'], ['CONTRAST_STEPS', 'Scouts first']]) {
      const { done } = T[k].find((s) => s.title === title).goal;
      const at = (phase, scoutsReady) => { globalThis.window = { __radsimState: { ct: { phase, scoutsReady } } }; return done(); };
      assert.equal(at('idle', false), false, `${k}: before`);
      assert.equal(at('scout', true), false, `${k}: while they are taken`);
      assert.equal(at('planning', true), true, `${k}: the plan is open`);
      assert.equal(at('done', true), true, `${k}: after a scan`);
    }
  } finally { globalThis.window = was; }
});

// The pull-outs are hidden on the image view (styles.css .bay-flat .ctrst), and scouts or an exposure opens it.
test('a step inside a pull-out panel brings the room back first', () => {
  for (const [k, panel] of [['CONTRAST_STEPS', 'ctrstPanel'], ['BARIUM_STEPS', 'giPanel']]) {
    const markup = block(panel);
    const inside = T[k].filter((s) => [].concat(s.sel).some((q) => [...q.matchAll(/#([\w-]+)/g)].some((m) => markup.includes(`id="${m[1]}"`))));
    assert.ok(inside.length >= 6, `${k}: ${inside.length}`);
    for (const s of inside) assert.equal(s.view, '3d', `${k} · ${s.title}`);
  }
  assert.equal(T.CONTRAST_STEPS.find((s) => [].concat(s.sel).includes('#ctSliceSlider')).view, 'slices');
});

// A phone moves each mode's exposure row out of its column into the bar at the bottom (mobile.js): a step that
// names the row by the column it came from lights nothing there, and the card then lies over the button.
test('no step names an exposure row by the column a phone takes it out of', () => {
  const src = readFileSync(new URL('../src/tutorial-content.js', import.meta.url), 'utf8');
  const sels = [...src.matchAll(/^\s*sel: (.*)$/gm)].map((m) => m[1]);
  assert.ok(sels.length > 200, `${sels.length} steps read`);
  for (const s of sels) assert.ok(!/(\.expose\S*|#consoleCol|#conGen|#ctConsole|#mrCon) [^,']*(btns2|ctbtns|#rotor|#fire|PedalRow|ExposeRow|ScanRow)/.test(s), s);
});
