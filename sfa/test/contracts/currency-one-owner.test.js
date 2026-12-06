// One owner of "is this a currency": src/report/money.js (normCurrency, isCurrency). Several modules once decided it with their own regex, so a padded or
// lower-case value was a figure in one view and invalid data in another (MM-1, Dec 6). This test fails when a currency regex appears anywhere else in
// src/report, src/office or src/gate, except the listed ones, each of which has a reason.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { isCurrency, normCurrency } from '../../src/report/money.js';

const DIRS = ['src/report', 'src/office', 'src/gate'];
const ALLOWED = {
  'src/report/money.js': 'the owner',
  'src/gate/apply.js': 'the padded-value sentence: it tells blanks around three letters from a wrong code, after normCurrency has already refused the value',
  'src/office/client-report.js': 'parses our own rendered page for its verifier; strict upper case on purpose, it is not a decision about data',
  'src/office/review-packet.js': 'reads back the packet this module wrote (upper-case cells and lines) for its verifier; strict on purpose, not a decision about data',
};
const root = new URL('../../', import.meta.url);
const CUR_RE = /\[A-Z\]\{3\}|\[A-Za-z\]\{3\}|\[a-zA-Z\]\{3\}/;
const hits = (dirs = DIRS, rootUrl = root) => dirs.flatMap((d) => readdirSync(new URL(d + '/', rootUrl)).filter((f) => f.endsWith('.js')).map((f) => [`${d}/${f}`, readFileSync(new URL(`${d}/${f}`, rootUrl), 'utf8')]))
  .filter(([, src]) => CUR_RE.test(src)).map(([p]) => p);

test('CO-1 no module outside the owner (and the listed read-backs) decides what a currency is with its own regex', () => {
  const found = hits(); const stray = found.filter((p) => !ALLOWED[p]);
  assert.deepEqual(stray, [], 'a currency regex outside money.js: route it through isCurrency/normCurrency');
  for (const p of Object.keys(ALLOWED)) assert.ok(found.includes(p), `${p} is allow-listed but has no currency regex any more: remove it from the list`);
});
test('CO-2 the owner: three letters in any case fold, everything else (padded, inner space, longer, array, number, null) is not a currency', () => {
  for (const [v, want] of [['EUR', 'EUR'], ['eur', 'EUR'], ['eUr', 'EUR'], [' EUR', null], ['EUR ', null], ['E UR', null], ['EURO', null], ['E1R', null], [['EUR'], null], [3, null], [null, null], ['', null]]) {
    assert.equal(normCurrency(v), want, JSON.stringify(v)); assert.equal(isCurrency(v), want !== null, JSON.stringify(v));
  }
});
