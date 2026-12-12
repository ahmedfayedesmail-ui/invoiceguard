// The shipped data module must be the same values as the research JSON, and the lookup must be browser-safe.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { EU_OVERSIZE_DATA, UK_OVERSIZE_DATA, OVERSIZE_SUPPLEMENT } from '../../src/oversize/data.js';

const json = (f) => JSON.parse(readFileSync(new URL('../../src/oversize/data/' + f, import.meta.url), 'utf8'));
const sha = (v) => createHash('sha256').update(JSON.stringify(v)).digest('hex');
const PIN = {
  eu: '5ddf8613b100afebdbee6707202977d066bef3a8097e567786ebcc3e25c5de23',
  uk: 'fc5515fbf5b316938c104126649c34cd30d531c0891c1af9626ab3971c57d1f4',
  supplement: 'd487819688069a678de275b65e32845f8019051d3679e8ed388b55cac53a0628'
};

test('D1 the module literals equal the research JSON they replace, value for value and key order', () => {
  assert.deepEqual(EU_OVERSIZE_DATA, json('eu-oversize-and-selected-categories.json'));
  assert.deepEqual(UK_OVERSIZE_DATA, json('uk-oversize-fba-fulfilment.json'));
  assert.deepEqual(OVERSIZE_SUPPLEMENT, json('supplement.json'));
  assert.equal(sha(EU_OVERSIZE_DATA), sha(json('eu-oversize-and-selected-categories.json')), 'same serialisation, not only the same values');
});
test('D2 the data is pinned: a changed rate or cell fails here until the pin is edited on purpose with a ruling behind it', () => {
  assert.equal(sha(EU_OVERSIZE_DATA), PIN.eu); assert.equal(sha(UK_OVERSIZE_DATA), PIN.uk); assert.equal(sha(OVERSIZE_SUPPLEMENT), PIN.supplement);
});
test('D3 the oversize source files use no node builtin, filesystem, process, Buffer, __dirname or import.meta, so they run in the browser worker', () => {
  const dir = new URL('../../src/oversize/', import.meta.url);
  const files = readdirSync(dir).filter((f) => f.endsWith('.js')); assert.deepEqual(files.sort(), ['data.js', 'lookup.js']);
  for (const f of files) {
    const src = readFileSync(new URL(f, dir), 'utf8').replace(/^\s*\/\/.*$/gm, '');
    for (const re of [/from\s+['"]node:/, /require\s*\(/, /\bprocess\s*\./, /__dirname|__filename/, /\bBuffer\b/, /import\.meta/, /\bimport\s*\(/, /from\s+['"](fs|path|url|crypto)['"]/, /\bfetch\s*\(/]) assert.ok(!re.test(src), `${f} contains ${re}`);
  }
});
