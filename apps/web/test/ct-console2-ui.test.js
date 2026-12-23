// The Cannon console names its buttons and fields in markup ("tab:Dose"), like the other one, and its
// tutorial points at them by name. A name nothing carries out is a dead button with no error.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as T from '../src/tutorial-content.js';

const src = (f) => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
const shell = src('ctConsole2.js'), screens = src('ctConsole2Screens.js'), dialogs = src('ctConsole2Dialogs.js'), views = src('ctConsole2Views.js');
const block = (s, from, to) => s.slice(s.indexOf(from), s.indexOf(to, s.indexOf(from)));
const acts = block(dialogs, 'Object.assign(A.actions, {', 'function zero()'), ins = block(dialogs, 'Object.assign(A.inputs, {', 'D.readout =');
const has = (table, n) => new RegExp(`(^|[\\s{,])${n}(: |,\\s|\\()`, 'm').test(table);
const all = (s, ...res) => new Set(res.flatMap((r) => [...s.matchAll(r)].map((m) => m[1])));

test('every button on the screens has something to do', () => {
  const names = all(screens, /data-(?:a|dbl)="([a-zA-Z0-9]+)[:"$]/g, /\b(?:B|big|gem|tool|rnd|x)\('([a-zA-Z0-9]+)[:']/g, /\bfld\((?:'[^']*'|`[^`]*`), '([a-zA-Z0-9]+)[:']/g, /, 'ed:[a-z]+' : '([a-z]+)/g);
  names.delete('d'); assert.ok(names.size > 60, `${names.size} names found`);
  for (const n of names) assert.ok(has(acts, n), `no action "${n}"`);
});

test('every field on the screens is read', () => {
  const names = all(screens, /data-i="([a-zA-Z]+)[:"]/g, /\b(?:inp|sel)\('([a-zA-Z]+)[:']/g);
  assert.ok(names.size >= 8, [...names].join()); for (const n of names) assert.ok(has(ins, n), `nothing reads "${n}"`);
});

test('every button in a window has something to do', () => {
  const names = all(dialogs, /\bbtn\('d\.([a-zA-Z]+)[:']/g, /data-a="d\.([a-zA-Z]+)[:"]/g); assert.ok(names.size > 12, [...names].join());
  for (const n of names) if (n !== 'ok' && n !== 'cancel') assert.match(dialogs, new RegExp(`[{\\s,]${n}(: |, |\\()`), `no action "d.${n}"`);
});

test('every picture on the screens is painted', () => {
  for (const n of all(screens, /\bimg\('([a-z]+)'/g, /data-c="([a-z]+)"/g)) assert.ok(new RegExp(`\\b${n}\\b`).test(views), `nothing paints "${n}"`);
});

test('the tutorial points at buttons the console draws', () => {
  let n = 0;
  for (const s of T.CONSOLE2_STEPS) {
    assert.ok(s.title && s.text, s.title);
    for (const sel of [].concat(s.sel)) {
      for (const [, a] of sel.matchAll(/\[data-a="(\w+)(?::[^"]+)?"\]/g)) { n++; assert.ok(has(acts, a), `${s.title}: no action "${a}"`); }
      for (const [, c] of sel.matchAll(/\[data-c="(\w+)"\]/g)) { n++; assert.ok(screens.includes(`'${c}'`), `${s.title}: no picture "${c}"`); }
      for (const [, c] of sel.matchAll(/\.c2[ -]\.?([\w-]+)/g)) { n++; assert.ok((screens + shell).includes(c), `${s.title}: nothing is called ${c}`); }
    }
  }
  assert.ok(n >= 14, `${n} names checked`);
});

test('an open window on either console is what the tutorial lights', () => {
  const t = src('tutorial.js'), first = src('ctConsole.js');
  for (const s of [first, shell]) { const id = s.match(/root\.id = '(\w+)'/)[1]; assert.ok(t.includes(`['#${id}.show', '.mv:last-of-type .md']`), id); assert.ok(s.includes('class="mv') && /class="md[ "]/.test(s)); }
});

test('the page itself swaps the planners for the console button, whichever console is loaded', () => {
  const page = src('styles.css');
  assert.match(page, /body\.ct-viface #ctSettings[^}]*display:none/); assert.match(page, /body:not\(\.ct-viface\) #ctConsoleGrp\{display:none/);
});

test('the end of an exam: no window, but Stop Rotate and then Next Patient', async () => {
  const { readFileSync } = await import('node:fs'), f = (n) => readFileSync(new URL(`../src/${n}`, import.meta.url), 'utf8'), main = f('ctConsole2.js'), scr = f('ctConsole2Screens.js');
  assert.ok(!/dlg\.finished|D\.finished|Exam finished/.test(main + f('ctConsole2Dialogs.js')));
  assert.ok(main.includes('if (st.exam) quitExam(); st.pt')); assert.ok(scr.includes("!!st.exam && (!A.complete() || st.spin))"), 'Next Patient waits for the gantry');
});
