// The equipment and products in the app carry playful stand-ins for real brands (General Electrons,
// Cannon / Toshibuzz, Seamens, Hollowgic, Loonar, OEK, Teggaderm, BeeDee ...): no real brand name
// is shown or written anywhere in the app's own source.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const BRANDS = /\bGE\b|\bOEC\b|Canon(?!ical)|Toshiba|Siemens|Philips|Hologic|\bLunar\b|Aquilion|\bOptima\b|Fujifilm|\bFuji\b|\bAgfa\b|Tegaderm|Betadine|\bBD\b|Nexiva|\bUlrich\b|Diffusics|™|\\u2122/;

function* walk(dir) {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) yield* walk(p);
    else if (/\.(js|css|json|html)$/.test(f)) yield p;
  }
}

test('no real brand names in the app: equipment and products carry playful stand-ins', () => {
  const hits = [];
  for (const p of [...walk(join(root, 'src')), join(root, 'index.html')]) {
    readFileSync(p, 'utf8').split('\n').forEach((l, i) => { const m = l.match(BRANDS); if (m) hits.push(`${p.slice(root.length)}:${i + 1} ${m[0]}`); });
  }
  assert.deepEqual(hits, []);
});
