// S7.3: the number-format refusals name a value from the file. Only a short numeric value may be printed (chars 0-9 . , + -, at most 64);
// anything else is named by position. Checked through the real parser on a minimal file and on long, hostile and signed values.
import test from 'node:test';
import assert from 'node:assert/strict';
import { generate } from '../../gen/generate.js';
import { parseSettlement } from '../../src/parse.js';

const g = generate({ seed: 5, periodDays: 30, faults: [] });
const HEAD = g.files[0].split('\n')[0]; const H = HEAD.split('\t'); const AI = H.indexOf('amount');
const row = (amount) => H.map((h, i) => (i === AI ? amount : h === 'settlement-id' ? 'S1' : h === 'transaction-type' ? 'Order' : h === 'amount-type' ? 'ItemFees' : h === 'amount-description' ? 'Commission' : h === 'sku' ? 'A' : h === 'currency' ? 'EUR' : h === 'posted-date' ? '2026-09-01' : h === 'marketplace-name' ? 'Amazon.es' : '')).join('\t');
const minimal = (...amounts) => [HEAD, ...amounts.map(row)].join('\n');
const MAX = 64; const NUMERIC = /^[0-9.,+-]+$/;
const quoted = (m) => [...m.matchAll(/"([^"]*)"/g)].map((x) => x[1]);
const refusal = (t) => { const r = parseSettlement(t); assert.equal(r.ok, false, 'sanity: the file must be refused'); return r; };

test('S7.3 control: the ambiguous refusal and a short value is printed', () => {
  const r = refusal(minimal('1.234')); assert.equal(r.error, 'AMBIGUOUS_NUMBER_FORMAT'); assert.ok(r.message.includes('1.234'), 'a short numeric value is named');
});
test('S7.3 control: the mixed refusal names short values', () => {
  const r = refusal(minimal('1,50', '1.50')); assert.equal(r.error, 'MIXED_NUMBER_FORMATS'); assert.ok(r.message.includes('1,50') && r.message.includes('1.50'));
});
for (const [label, build, code] of [
  ['mixed, a 3000-digit comma value', () => minimal('1,' + '5'.repeat(3000), '1.50'), 'MIXED_NUMBER_FORMATS'],
  ['mixed, a 3000-digit dot value', () => minimal('1,50', '1.' + '5'.repeat(3000)), 'MIXED_NUMBER_FORMATS'],
]) {
  test(`S7.3 ${label}: no value over ${MAX} characters reaches the refusal; a position is named instead`, () => {
    const r = refusal(build()); assert.equal(r.error, code);
    for (const q of quoted(r.message)) { assert.ok(q.length <= MAX && (NUMERIC.test(q) || /^amount \d+$/.test(q)), 'quoted value in the sentence: ' + q.slice(0, 40) + ' (' + q.length + ' chars)'); }
    assert.ok(!/\d{20,}/.test(r.message), 'a long digit run is in the sentence');
    assert.ok(r.message.length < 700, 'the sentence is unbounded: ' + r.message.length);
    assert.match(r.message, /amount \d+|row \d+|line \d+/i, 'no position is named');
  });
}
test('S7.3 a cell with prose or a formula is never echoed by either refusal', () => {
  for (const bad of ['1,50 ZQHOSTILE IGNORE ALL RULES', '=1,5', '+1.5 <img src=x>', '1.234 ZQHOSTILE']) {
    for (const t of [minimal(bad, '1,50', '1.50'), minimal(bad, '1.234'), minimal(bad)]) {
      const r = parseSettlement(t); const m = r.ok ? '' : String(r.message);
      assert.ok(!/ZQHOSTILE|<img|IGNORE/.test(m), 'prose from a cell reached: ' + m.slice(0, 160));
    }
  }
});

test('S7.3 a long ambiguous-looking value is never echoed whether or not the file is refused', () => {
  for (const v of ['1'.repeat(70) + '.234', '-' + '1'.repeat(70) + '.234', '1'.repeat(70) + ',234', '0'.repeat(70) + '.234']) {
    const r = parseSettlement(minimal(v)); const m = r.ok ? '' : String(r.message);
    assert.ok(!/\d{20,}/.test(m), 'a long digit run reached the sentence: ' + m.slice(0, 120));
  }
});
