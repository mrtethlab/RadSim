// The vendor console draws its screens as markup whose buttons name an action ("nav:retro"), and the
// tutorial points at those buttons by name. A renamed action leaves a dead button with no error until
// someone presses it, so every name written anywhere must be one that the console carries out.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as T from '../src/tutorial-content.js';

const src = (f) => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
const shell = src('ctConsole.js'), screens = src('ctConsoleScreens.js'), dialogs = src('ctConsoleDialogs.js'), mpr = src('ctConsoleMPR.js');
const block = (s, from, to) => s.slice(s.indexOf(from), s.indexOf(to, s.indexOf(from)));
const table = block(dialogs, 'Object.assign(A.actions, {', 'Object.assign(A.inputs, {') + block(shell, 'actions: { close', 'inputs: {}');
const has = (n) => new RegExp(`(^|[\\s{,])${n}(: |,\\s|:async|\\()`, 'm').test(table);
const named = (s) => [...s.matchAll(/data-(?:a|dbl)="([a-zA-Z]+)[:"$]/g), ...s.matchAll(/\bbigKey\('([a-z]+)'/g), ...s.matchAll(/\bbv\((?:`[^`]*`|'[^']*'|[\w.]+), ['`]([a-zA-Z]+)[:'`]/g)].map((m) => m[1]);

test('every button on the console has something to do', () => {
  const names = new Set([...named(screens), ...named(shell), ...named(src('ctConsolePrep.js')), ...named(src('ctConsoleMonitor.js'))]);
  assert.ok(names.size > 50, `${names.size} names found`);
  for (const n of names) assert.ok(has(n), `no action "${n}"`);
});

test('the console tutorial points at buttons the console draws', () => {
  let n = 0;
  for (const s of T.CONSOLE_STEPS) {
    assert.ok(s.title && s.text);
    for (const sel of [].concat(s.sel)) for (const [, a, arg] of sel.matchAll(/\[data-a="(\w+)(?::([\w-]+))?"\]/g)) { n++; assert.ok(has(a), `${s.title}: no action "${a}"`); if (a === 'nav') assert.ok(screens.includes(`['${arg}', '`), `${s.title}: no menu "${arg}"`); }
    for (const sel of [].concat(s.sel)) for (const [, d] of sel.matchAll(/\[data-(dose|tabs|slots|prog|rti)\]/g)) { n++; assert.ok(new RegExp(`<div (class="\\w+" )?data-${d}[ >]`).test(screens), `${s.title}: nothing is marked data-${d}`); }
  }
  assert.ok(n >= 12, `${n} names checked`);
});

// A window names what its buttons do with "d.x", and carries x in its own act table.
test('every button in a pop-up window has something to do', () => {
  for (const [f, s] of [['ctConsoleMPR.js', mpr], ['ctConsoleDialogs.js', dialogs]]) {
    const names = new Set([...s.matchAll(/['"`]d\.([a-zA-Z]+)(?=[:'"`])/g)].map((m) => m[1]));
    assert.ok(names.size > 5, `${f}: ${names.size} names found`);
    for (const n of names) assert.ok(new RegExp(`[{,(\\s]${n}(: (async )?(\\w+|\\([^)]*\\)) ?=>|: \\w+[,\\s}]|\\()`).test(s), `${f}: no action "d.${n}"`);
  }
});

test('while a scan is in progress the Confirm key gives way to Pause and Jump the Fence', () => {
  const page = block(screens, 'function progress() {', '\n  }\n');
  assert.ok(page.includes('pauseKey(st.hold,') && page.includes("fenceKey(st.hold !== 'held')") && !page.includes('confirmKey('));
  const prior = screens.match(/\$\{st\.edit \? act\('Prior<br>Series'[^}]*\}\) : act\('Select<br>New<br>Protocol', 'newproto'/);
  assert.ok(prior, 'Prior Series only while a protocol is being edited');
});

// x runs to image right, which is the patient's left: what is shown and what is typed must agree on it.
test('the R/L center is lettered from the patient', () => {
  const scan = src('ct.js');
  assert.equal(screens.split("C.fmtSigned(-r.rl, 'R', 'L')").length - 1, 2); assert.equal(dialogs.split("dirs: ['R', 'L']").length - 1, 2);
  assert.ok(!/fmtSigned\(r\.rl/.test(screens) && !dialogs.includes("dirs: ['L', 'R']") && scan.includes("f(o.ml, 'L', 'R')"));
});

test('the progress screen stays after a scan until Next Series, and nothing opens the image monitor by itself', () => {
  const over = block(shell, 'const over = (m) =>', '\n'); assert.ok(over.includes('st.after') && !/mon\.(show|toggle)\(|\bshow\(/.test(over));
  assert.ok(/bv\('Next<br>Series', 'next'/.test(block(screens, 'function progress() {', '\n  }\n')));
});

test('from Confirm the gantry comes up to speed, and neither console lights Start before it has', () => {
  assert.ok(/m\.kind === 'rx'\) \{ b\.gantry\(/.test(block(shell, 'function arm(m) {', '\n  }\n')), 'a scout is taken with the tube still');
  assert.ok(shell.includes('k.start = here && b.spun()'));
  const other = src('ctConsole2.js'); assert.ok(/!C\.isScano\(e\) && !b\.spun\(\) \? 'dark'/.test(other)); assert.ok(/!C\.isScano\(e\) && !st\.run\) \{ st\.spin = true; b\.gantry\(/.test(other));
});

test('from the top of the gantry the head is at the top, in the room and on every live picture', () => {
  const app = src('app.js');
  assert.ok(app.includes("cam.up.set(0,0,S.ct.pov==='lat' ? 1 : -1)")); assert.ok(app.includes("povCam.up.set(0,0,v==='lat' ? 1 : -1)"));
});

test('Smart Prep\'s two keys take the places of Repeat Series and One More until the scan is over', () => {
  const row = screens.slice(screens.indexOf('const phases ='), screens.indexOf('const hrText'));
  assert.match(row, /const phases = [^\n]*!end \? `[^\n]*'monphase'[^\n]*'scanphase'/);
  assert.match(row, /'next'[^\n]*\$\{phases \|\| key\('Repeat<br>Series', 'repeat', end\) \+ key\('One<br>More', 'onemore'[^\n]*'flag:priority'/);
  assert.equal(screens.match(/'monphase'/g).length, 1, 'and stand nowhere else');
});

// `a ? import(x) : import(y)` works on the dev server and breaks on the site: the build folds the two into one
// import with the second one's style sheet, and the console opened with none (it lay below the page, unseen).
test('no import is chosen inside a conditional', async () => {
  const { readdirSync } = await import('node:fs'), dir = new URL('../src/', import.meta.url);
  for (const f of readdirSync(dir, { recursive: true })) if (f.endsWith('.js')) assert.doesNotMatch(src(f.replaceAll('\\', '/')).replace(/\/\/.*$/gm, ''), /\?\s*\(?import\([^)]*\)\s*\)?\s*:/, f);
});
