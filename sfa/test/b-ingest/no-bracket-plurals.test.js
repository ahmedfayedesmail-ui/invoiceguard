// A person never reads "line(s)". Every sentence the product writes agrees its words with its count (src/contracts/plural.js, web/ui/plural.js).
// This scans the product's own source for a bracketed plural inside text (a word, then "(s)", inside quotes or a template). Code such as
// `.test(s)` or a parameter named s is not text and is not matched. Counts at 1 and 2 are rendered in test/b-ingest/summary-plurals.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const walk = (d) => readdirSync(d).flatMap((n) => { const p = join(d, n); if (n === 'node_modules' || n === 'data') return []; return statSync(p).isDirectory() ? walk(p) : /\.(m?js|html)$/.test(n) ? [p] : []; });
// A bracketed plural: letters then (s) or (es), with a quote, backtick or text before it on the same line and a text character after it.
const BRACKET = /(?<![\w$.])[a-z]{2,}\((?:s|es)\)(?=[ :.,;!?'"`)<])/g;
const IS_CODE = /(?:\.|\bfunction |\bconst |\blet )\s*[A-Za-z_$][\w$]*\(s\)|\b(?:test|exec|has|get|add|set|by|obj|one|orgFor|clusterGroup|validDate|isoDay|dayNumber|decode|sha256|utf8|clean|quoted|group|hashText|display|safe|counter|dec)\(s\)/;

test('NB-1 no product source or page writes a bracketed plural in a sentence', () => {
  const found = [];
  for (const dir of ['src', 'web']) for (const p of walk(join(ROOT, dir))) {
    readFileSync(p, 'utf8').split('\n').forEach((line, i) => {
      for (const m of line.matchAll(BRACKET)) {
        const at = line.slice(Math.max(0, m.index - 40), m.index + m[0].length + 1);
        if (IS_CODE.test(at)) continue;
        if (/^\s*(\/\/|\*|\/\*)/.test(line)) continue; // a comment is not a sentence a person reads
        found.push(`${relative(ROOT, p)}:${i + 1} ${at.trim()}`);
      }
    });
  }
  assert.deepEqual(found, [], 'bracketed plural in text:\n' + found.join('\n'));
});

test('NB-2 the scan bites: it finds a bracketed plural in a seeded line and ignores code', () => {
  const hit = (s) => [...s.matchAll(BRACKET)].filter((m) => !IS_CODE.test(s.slice(Math.max(0, m.index - 40), m.index + m[0].length + 1))).length;
  assert.equal(hit("notes.push(`${n} line(s) were not read`)"), 1);
  assert.equal(hit("notes.push('column(s): ' + x)"), 1);
  assert.equal(hit('if (/^x$/.test(s)) return; function validDate(s) {'), 0);
});
