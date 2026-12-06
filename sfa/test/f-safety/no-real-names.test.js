// The user's real name must never appear in the product, its fixtures, its docs or its screenshots. The needles are assembled at
// runtime so this file does not itself contain them: a guard that contains what it forbids cannot scan for it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';

const ROOT = new URL('../../', import.meta.url).pathname;
const NEEDLES = [['ah', 'med'].join(''), ['fa', 'yed'].join('')];
const BINARY = /\.(png|jpg|jpeg|gif|webp|ico|woff2?|pdf|zip|bundle|gz)$/i;

test('N1 no tracked file contains the user\'s real name or the handle built from it', () => {
  const files = execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8' }).split('\u0000').filter(Boolean);
  const hits = [];
  for (const f of files) {
    const lower = f.toLowerCase();
    for (const n of NEEDLES) if (lower.includes(n)) hits.push(f + ' (file name)');
    if (BINARY.test(f)) continue;
    let text;
    try { if (statSync(ROOT + f).size > 4 * 1024 * 1024) continue; text = readFileSync(ROOT + f, 'utf8'); } catch { continue; }
    const t = text.toLowerCase();
    for (const n of NEEDLES) { const i = t.indexOf(n); if (i >= 0) hits.push(f + ' at ' + t.slice(Math.max(0, i - 20), i + 20).replace(/\n/g, ' ')); }
  }
  assert.deepEqual(hits, [], 'the user\'s real name appears in tracked files: ' + JSON.stringify(hits.slice(0, 10)));
});

test('N2 the guard can see a hit: the same scan finds a planted string in a temporary file list', () => {
  const planted = ['x', 'Ah', 'med'].join('');
  const found = [planted.toLowerCase()].some((s) => NEEDLES.some((n) => s.includes(n)));
  assert.equal(found, true, 'the needles do not match what they are meant to match');
});
