// The Help key: every button and setting on the two consoles has something to say, in short plain words.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { registerHooks } from 'node:module';
registerHooks({ load: (url, ctx, next) => (url.endsWith('.css') ? { format: 'module', source: '', shortCircuit: true } : next(url, ctx)) });
const { lookUp } = await import('../src/askHelp.js');
const H1 = await import('../src/ctConsoleHelp.js'), H2 = await import('../src/ctConsole2Help.js'), { PUMP_HELP } = await import('../src/injectorHelp.js');

const src = (re) => readdirSync(new URL('../src/', import.meta.url)).filter((f) => re.test(f) && !/Help/.test(f)).map((f) => readFileSync(new URL('../src/' + f, import.meta.url), 'utf8')).join('\n');
// the names in the markup: data-a / data-i written out, and those handed to the functions that write a button
function used(s, makers) {
  const out = new Set(), add = (n) => { n = n.split('${')[0].replace(/:$/, ''); if (/^[a-zA-Z][\w]*(:[\w .]+)*$/.test(n) && !n.startsWith('d.')) out.add(n); };
  for (const m of s.matchAll(/data-[ai]="([^"]+)"/g)) add(m[1]);
  for (const m of s.matchAll(makers)) add(m[1]);
  return [...out];
}
const covers = (names, n) => Object.keys(names).some((k) => n === k || n.startsWith(k + ':') || k.startsWith(n + ':'));

// (the fields inside a pop-up window are answered by the window's own help)
test('every button and field on both consoles has help', () => {
  const one = used(src(/^ctConsole(?!2)\w*\.js$/), /\bbv\(\s*(?:`[^`]*`|'[^']*'),\s*[`']([\w][^'`]*)[`']/g), two = used(src(/^ctConsole2(?!Dialogs)\w*\.js$/), /\b(?:B|gem|tool|inp|sel|rnd|x)\(\s*'([\w][^']*)'/g);
  assert.ok(one.length > 90 && two.length > 90, `${one.length} and ${two.length} names found`);
  assert.deepEqual(one.filter((n) => !covers(H1.NAMES, n)), []);
  assert.deepEqual(two.filter((n) => !covers(H2.NAMES, n)), []);
});

test('help is short and plain', () => {
  const all = [...Object.values(H1.NAMES), ...Object.values(H2.NAMES)].map((q) => q[1]).concat(Object.values(H1.WINDOWS), Object.values(H2.WINDOWS), PUMP_HELP.map((q) => q[2]));
  for (const t of all) { const w = (s) => s.split(/\s+/).filter(Boolean).length; assert.ok(w(t) <= 32, `too long: ${t}`); for (const s of t.split(/[.:?]\s/)) assert.ok(w(s) <= 20, `long sentence: ${s}`); assert.match(t, /[.?]$/); }
});

test('the injector’s help points at things that are there', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8'), js = src(/^injector\.js$/), at = html.indexOf('id="ctrstPanel"'), page = html.slice(at, html.indexOf('id="pumpChin"', at) + 3000) + js;
  for (const [sel] of PUMP_HELP) for (const m of sel.matchAll(/#([\w-]+)|\.([\w-]+)|\[data-(\w+)/g)) assert.ok(page.includes(m[1] || m[2] || 'data-' + m[3]), `${sel}: ${m[0]} is not in the injector`);
});

// a small stand-in for the page
const el = (sel, o = {}) => { const e = { sel, children: [], parentElement: null, matches: (s) => s.split(',').includes(sel), closest: () => null, querySelectorAll: () => e.children, nextElementSibling: null, ...o }; return e; };
test('the nearest thing with help answers, and a label answers for its box', () => {
  const host = el('host', { parentElement: el('body') }), card = el('.card', { parentElement: host }), b = el('.b', { parentElement: card }), i = el('i', { parentElement: b }), box = el('.box', { parentElement: card }), lab = el('label', { parentElement: card, nextElementSibling: box });
  const text = [['.b', 'B', 'x.'], ['.box', 'Box', 'y.'], ['.card', 'Card', 'z.']];
  assert.equal(lookUp(i, text, host).title, 'B'); assert.equal(lookUp(lab, text, host).title, 'Box'); assert.equal(lookUp(card, text, host).title, 'Card'); assert.equal(lookUp(host, text, host), null);
});

test('the opening card is off the keys, and what is under it can be pressed', () => {
  const css = readFileSync(new URL('../src/askHelp.css', import.meta.url), 'utf8'), js = readFileSync(new URL('../src/askHelp.js', import.meta.url), 'utf8');
  const first = css.match(/\.ask-card\.first\{([^}]*)\}/)[1];
  assert.match(first, /top:50%/); assert.match(first, /pointer-events:none/);
  assert.match(js, /class="ask-card first"/); assert.match(js, /classList\.remove\('first'\)/);
});
