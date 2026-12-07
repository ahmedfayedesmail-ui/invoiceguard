// Regression base: fixed synthetic corpus in test/b-ingest/corpus (rebuild with build.mjs, review the diff of expected.json). Expected values were
// computed from the intended rows by build.mjs, not from this parser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseSettlement, decodeBytes, detectReportType } from '../../src/ingest/index.js';
const DIR = fileURLToPath(new URL('./corpus/', import.meta.url));
const EXP = JSON.parse(readFileSync(DIR + 'expected.json', 'utf8'));
const cents = (rows) => rows.reduce((p, r) => p + Math.round(r.amount * 100), 0);
const run = (name) => { const bytes = readFileSync(DIR + name); const d = decodeBytes(bytes); return { d, det: detectReportType(bytes), r: parseSettlement(d.text, { decode: d, fileName: name }) }; };
const parsed = {};
for (const [name, e] of Object.entries(EXP.files)) {
  test('corpus: ' + name, () => {
    const x = run(name); parsed[name] = x; const { r, d, det } = x;
    if (e.refused) { assert.equal(r.ok, false); assert.equal(r.error, e.refused); return; }
    assert.equal(r.ok, true, r.message);
    assert.equal(det.type, 'settlement_v2'); assert.equal(det.confidence, 'certain');
    assert.equal(r.rows.length, e.rows, 'row count');
    assert.equal(cents(r.rows), e.lineSumCents, 'line sum in cents');
    assert.ok(r.rows.every((w) => w.currency === e.currency), 'currency');
    assert.equal(r.stats.rowsNotRead, 0); assert.equal(r.stats.badAmount, 0); assert.equal(r.stats.longLine, 0); assert.equal(r.stats.shortLine, 0);
    assert.equal(r.stats.badDate, 0); assert.equal(r.stats.badDateTime, 0); assert.equal(r.stats.ambiguousDate, 0);
    assert.ok(r.rows.every((w) => w.datePrecision === 'time'), 'every line has a full UTC time');
    assert.equal(r.stats.unknownValueRows, e.unknownValueRows, 'unknown values');
    assert.equal(r.stats.replacementChars, 0);
    assert.equal(r.reconcile.length, 1); assert.equal(r.reconcile[0].status, e.reconcile, 'reconcile');
    if (e.summaryTotalCents != null && e.reconcile === 'mismatch') assert.equal(Math.round(r.reconcile[0].expected * 100), e.summaryTotalCents);
    if (e.encoding) { assert.equal(d.encoding, e.encoding); assert.equal(d.guessed, e.guessed); }
    if (e.skus) assert.deepEqual([...new Set(r.rows.map((w) => w.sku))].sort(), [...e.skus].sort());
    if (e.quotedMultiline != null) assert.equal(r.stats.quotedMultiline, e.quotedMultiline);
    if (e.physicalLines) assert.deepEqual(r.rows.map((w) => w.line), e.physicalLines);
    if (e.summaryRows != null) assert.equal(r.stats.summaryRows, e.summaryRows);
    if (e.qtyNull != null) assert.equal(r.rows.filter((w) => w.qty === null).length, e.qtyNull);
  });
}
test('corpus: UK settlement split over two files adds up to the settlement total only when combined', () => {
  const a = parsed['uk-gbp-split-a.tsv'].r, b = parsed['uk-gbp-split-b.tsv'].r;
  assert.notEqual(cents(a.rows), EXP.splitTotals.uk.settlementTotalCents); assert.notEqual(cents(b.rows), EXP.splitTotals.uk.settlementTotalCents);
  assert.equal(cents(a.rows) + cents(b.rows), EXP.splitTotals.uk.settlementTotalCents);
  assert.equal(a.rows[0].settlementId, b.rows[0].settlementId);
  assert.equal(b.stats.unknownPairs[0].pair, 'ItemFees | NewUKSurchargeFee');
});
