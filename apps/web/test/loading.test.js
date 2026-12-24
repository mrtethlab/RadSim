// The loading screen's count (src/loading.js): when it is shown, what it says and when it goes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { tally, WAIT, LEAST } from '../src/loading.js';

function rig() {
  let t = 0, id = 0; const due = new Map(), log = [];
  const L = tally({ show: () => log.push('show'), hide: () => log.push('hide'), say: (l, k) => log.push(k == null ? l : `${l} ${k}`),
    later: (f, ms) => { due.set(++id, { f, at: t + ms }); return id; }, stop: (h) => due.delete(h), now: () => t });
  const run = (ms) => { const end = t + ms; for (;;) { const n = [...due].filter(([, d]) => d.at <= end).sort((a, b) => a[1].at - b[1].at)[0]; if (!n) break; due.delete(n[0]); t = Math.max(t, n[1].at); n[1].f(); } t = end; };
  return { L, log, run };
}

test('what is over in a blink shows no loading screen', () => {
  const { L, log, run } = rig(); const j = L.begin('Loading the hand'); run(WAIT - 20); j.done(); run(5000);
  assert.deepEqual(log, []);
});

test('a longer load shows it, and it stays long enough to be read', () => {
  const { L, log, run } = rig(); const j = L.begin('Loading the arm'); run(WAIT + 10); assert.deepEqual(log, ['show', 'Loading the arm']);
  j.done(); run(LEAST - 40); assert.equal(L.up, true); run(60); assert.equal(L.up, false); assert.equal(log.at(-1), 'hide');
});

test('it stays until the last of several loads is done, saying one still under way', () => {
  const { L, log, run } = rig(); const a = L.begin('Loading the arm'), b = L.begin('Loading the room'); run(1000); assert.equal(log.at(-1), 'Loading the room');
  b.done(); assert.equal(log.at(-1), 'Loading the arm'); run(5000); assert.equal(L.up, true); a.done(); run(1); assert.equal(L.up, false);
});

test('a load begun as the last one ends keeps it up: no flicker between them', () => {
  const { L, log, run } = rig(); const a = L.begin('one'); run(WAIT + 1); a.done(); run(10); const b = L.begin('two'); run(LEAST * 3);
  assert.equal(log.includes('hide'), false); b.done(); run(1); assert.equal(log.filter((x) => x === 'hide').length, 1);
});

test('opening a room shows it at once, before the work that blocks the page', () => {
  const { L, log } = rig(); L.begin('Opening CT', { at: 'once' }); assert.deepEqual(log, ['show', 'Opening CT']);
});

test('how far a load has come is told, held between nothing and all of it, and a job ends only once', () => {
  const { L, log, run } = rig(); const j = L.begin('Loading the arm', { at: 'once' }); j.progress(0.5); j.progress(1.7); assert.deepEqual(log.slice(2), ['Loading the arm 0.5', 'Loading the arm 1']);
  const k = L.begin('two'); j.done(); j.done(); assert.equal(L.count, 1); k.done(); run(5000); assert.equal(L.up, false);
});

test('the page opens on the menu, under the loading screen, and never on a room', async () => {
  const { readFileSync } = await import('node:fs');
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(html, /<body class="mode-home">/); assert.match(html, /<div class="veil boot" id="veil"/);
  // start-up lays the x-ray state out beneath the menu (ct.js applyMode): the menu's class is not dropped for it
  const ct = readFileSync(new URL('../src/ct.js', import.meta.url), 'utf8'), fn = ct.slice(ct.indexOf('function applyMode(mode)'));
  const line = fn.split(/\r?\n/).find((l) => l.includes("toggle('mode-home'"));
  const classAt = (mode, booted) => { let on = null; new Function('document', 'mode', 'booted', line)({ body: { classList: { toggle: (_, v) => { on = v; } } } }, mode, booted); return on; };
  assert.equal(classAt('xray', false), true); assert.equal(classAt('xray', true), false); assert.equal(classAt('home', true), true);
});
