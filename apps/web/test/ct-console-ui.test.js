// The vendor console draws its screens as markup whose buttons name an action ("nav:retro"), and the
// tutorial points at those buttons by name. A renamed action leaves a dead button with no error until
// someone presses it, so every name written anywhere must be one that the console carries out.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as T from '../src/tutorial-content.js';

const src = (f) => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
const shell = src('ctConsole.js'), screens = src('ctConsoleScreens.js'), dialogs = src('ctConsoleDialogs.js');
const block = (s, from, to) => s.slice(s.indexOf(from), s.indexOf(to, s.indexOf(from)));
const table = block(dialogs, 'Object.assign(A.actions, {', 'Object.assign(A.inputs, {') + block(shell, 'actions: { close', 'inputs: {}');
const has = (n) => new RegExp(`(^|[\\s{,])${n}(: |,\\s|:async|\\()`, 'm').test(table);
const named = (s) => [...s.matchAll(/data-(?:a|dbl)="([a-zA-Z]+)[:"$]/g), ...s.matchAll(/\bbv\((?:`[^`]*`|'[^']*'|[\w.]+), ['`]([a-zA-Z]+)[:'`]/g)].map((m) => m[1]);

test('every button on the console has something to do', () => {
  const names = new Set([...named(screens), ...named(shell)]);
  assert.ok(names.size > 60, `${names.size} names found`);
  for (const n of names) assert.ok(has(n), `no action "${n}"`);
});

test('the console tutorial points at buttons the console draws', () => {
  let n = 0;
  for (const s of T.CONSOLE_STEPS) {
    assert.ok(s.title && s.text);
    for (const sel of [].concat(s.sel)) for (const [, a, arg] of sel.matchAll(/\[data-a="(\w+)(?::([\w-]+))?"\]/g)) { n++; assert.ok(has(a), `${s.title}: no action "${a}"`); if (a === 'nav') assert.ok(screens.includes(`['${arg}', '`), `${s.title}: no menu "${arg}"`); }
    for (const sel of [].concat(s.sel)) for (const [, d] of sel.matchAll(/\[data-(dose|tabs|slots)\]/g)) { n++; assert.ok(screens.includes(`<div data-${d} `), `${s.title}: nothing is marked data-${d}`); }
  }
  assert.ok(n >= 12, `${n} names checked`);
});
