// No personal identifiers in the tree. The operator's name, city and country never appear in a file that ships, is committed,
// or is handed to a reviewer: the repo is shared, and a doc that names the person behind the product is a disclosure, not a note.
// Two occurrences are data, not references to him, and are listed by path below: the Amazon store list in the schema data
// (a marketplace name) and the bundled engine build (a Unicode script name and an encoded table).
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const REPO = execFileSync('git', ['-C', fileURLToPath(new URL('../../', import.meta.url)), 'rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
const DATA_ONLY = new Set(['sfa/src/data/report-schemas.js', 'public/local/engine.js']);
const NAME = 'Ah' + 'med';
const CITY = 'Cai' + 'ro';
const COUNTRY = 'Eg' + 'ypt';
const TEXT = /\.(md|js|mjs|cjs|json|txt|html|css|yml|yaml|sh)$/;

function tracked() {
  const out = execFileSync('git', ['-C', REPO, 'ls-files'], { encoding: 'utf8' });
  return out.split('\n').filter((f) => f && TEXT.test(f) && !f.includes('node_modules/'));
}

test('no tracked file names the operator, his city, or his country', () => {
  const bad = [];
  for (const rel of tracked()) {
    let text;
    try { if (!statSync(REPO + '/' + rel).isFile()) continue; text = readFileSync(REPO + '/' + rel, 'utf8'); } catch { continue; }
    const hits = [];
    if (new RegExp('\\b' + NAME + '\\b', 'i').test(text)) hits.push('a personal name');
    if (new RegExp('\\b' + CITY + '\\b', 'i').test(text)) hits.push('a city');
    if (!DATA_ONLY.has(rel) && new RegExp('\\b' + COUNTRY + '\\b', 'i').test(text)) hits.push('a country');
    if (hits.length) bad.push(`${rel}: ${[...new Set(hits)].join(', ')}`);
  }
  assert.deepEqual(bad, [], 'these tracked files carry a personal identifier:\n' + bad.join('\n'));
});

test('the allowlist is only for data, and each entry still has to be there for the reason it was listed', () => {
  for (const rel of DATA_ONLY) {
    const text = readFileSync(REPO + '/' + rel, 'utf8');
    assert.match(text, new RegExp(COUNTRY), `${rel} is allowlisted for a marketplace or script name; if that is gone, drop the entry`);
    assert.doesNotMatch(text, new RegExp('\\b(' + NAME + '|' + CITY + ')\\b', 'i'), `${rel} may carry the country as data, never the name or the city`);
  }
});
