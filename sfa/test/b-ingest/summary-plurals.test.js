// A count and its words must agree: "1 line was not read", "2 lines were not read", and never "line(s)". SYNTHETIC counters only.
// Before this test, src/ingest/summary.js carried 29 "(s)" plurals and a singular count read "1 line have ... They were". The older seed used one item
// per message, so a plural that only fails for 1 never failed. This one sets every counter to 1 and to 2, one counter at a time.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describeSettlement, describeFeePreview } from '../../src/ingest/summary.js';

const SRC = readFileSync(new URL('../../src/ingest/summary.js', import.meta.url), 'utf8');
const ARR = new Set(['shiftedLines', 'unknownColumns', 'legacyColumnsIgnored', 'unknownPairs', 'unknownTransactionTypes']);
const counters = (prefix) => [...new Set([...SRC.matchAll(new RegExp(`\\b${prefix}\\.([A-Za-z]+)`, 'g')).map((m) => m[1])])]
  .filter((k) => !['ok', 'error', 'message', 'truncated', 'encoding', 'encodingGuessed', 'encodingIssueCodes', 'missingColumns', 'entries', 'gaps', 'missing', 'stats', 'push', 'slice', 'length', 'maxRows', 'dataLines'].includes(k));
const val = (k, n) => (ARR.has(k) ? Array.from({ length: n }, (_, i) => ({ value: 'v' + i, amountType: 'a', desc: 'd' })) : n);
const blank = (keys) => Object.fromEntries(keys.map((k) => [k, ARR.has(k) ? [] : 0]));
const TOK = /\(s\)|\b(?:They|Their|Them|These|Those)\b|\b1 (?:[\w-]+ ){0,3}(?:were|have|use|appear|are)\b/;

function each(label, keys, make) {
  let ran = 0;
  for (const k of keys) for (const n of [1, 2]) {
    const items = make({ ...blank(keys), [k]: val(k, n) });
    for (const it of items) {
      ran += 1;
      assert.ok(!/\(s\)/.test(it.text), `${label} ${k}=${n} ${it.code}: "(s)" in: ${it.text}`);
      if (n === 1 && it.count === 1) assert.ok(!TOK.test(it.text), `${label} ${k}=1 ${it.code}: a singular count with a plural word: ${it.text}`);
      assert.ok(!/\b2 (?:[\w-]+ ){0,3}(?:was|has|uses|appears)\b/.test(it.text), `${label} ${k}=2 ${it.code}: a plural count with a singular verb: ${it.text}`);
    }
  }
  return ran;
}

test('SUM-PL-1 every settlement message agrees in number for a count of 1 and of 2, one counter at a time', () => {
  const keys = counters('t');
  const ran = each('settlement', keys, (t) => describeSettlement({ ok: true, stats: { ...t, missingColumns: [], encodingIssueCodes: [] }, gaps: [] }));
  assert.ok(ran >= 25, 'the seed reached only ' + ran + ' messages, so it is not exercising the plurals');
});

test('SUM-PL-2 every Fee Preview message agrees in number for a count of 1 and of 2', () => {
  const keys = counters('r').filter((k) => !['stats'].includes(k));
  const skeys = [...new Set([...SRC.matchAll(/r\.stats\?\.([A-Za-z]+)/g)].map((m) => m[1]))].filter((k) => k !== 'unreadable');
  let ran = each('fee preview', keys, (r) => describeFeePreview({ ...r, ok: true, unknownColumns: r.unknownColumns ?? [], shiftedLines: r.shiftedLines?.length ? r.shiftedLines.map(String) : [], stats: {} }));
  ran += each('fee preview stats', skeys, (st) => describeFeePreview({ ok: true, unknownColumns: [], shiftedLines: [], stats: st }));
  for (const n of [1, 2]) for (const it of describeFeePreview({ ok: true, unknownColumns: [], shiftedLines: [], stats: { unreadable: { amount: n } } })) { ran += 1; assert.ok(!TOK.test(n === 1 ? it.text : ''), it.text); assert.ok(!/\(s\)/.test(it.text)); }
  assert.ok(ran >= 10, 'the seed reached only ' + ran + ' messages');
});

test('SUM-PL-3 the source holds no "(s)" plural at all', () => {
  assert.equal((SRC.match(/\(s\)/g) ?? []).length, 0);
});
