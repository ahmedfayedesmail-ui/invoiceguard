// blindspots.js: counts and verbs agree. "1 rows ... were skipped", "1 SKUs ... are not", "1 findings are held", "1 rows have no" all read wrong with a count of one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { blindSpotsOf } from '../../src/report/blindspots.js';
const spots = (sk) => blindSpotsOf({ ok: true, health: { files: [{ file: 'a.txt', skipped: sk }] }, findings: [] });
const what = (sk) => spots(sk).find((s) => s.code.startsWith('ROWS_SKIPPED')).what;
test('BPA-1 one skipped row: singular noun, "was skipped", "is not in any total"', () => {
  const w = what({ badAmount: 1 });
  assert.match(w, /1 row with an amount that could not be read was skipped and is not in any total\./);
  assert.doesNotMatch(w, /1 rows/);
});
test('BPA-2 two skipped rows: plural noun, "were skipped", "are not"', () => {
  assert.match(what({ badAmount: 2 }), /2 rows with an amount that could not be read were skipped and are not in any total\./);
});
test('BPA-3 two groups of one each: each noun singular, verb plural (two items)', () => {
  assert.match(what({ badAmount: 1, badDate: 1 }), /1 row with an amount that could not be read, 1 row with a date that could not be read were skipped and are not in any total\./);
});

const base = (over) => ({ ok: true, health: { files: [], coverage: {}, ...(over.health ?? {}) }, findings: over.findings ?? [] });
const by = (r, code) => blindSpotsOf(r).find((s) => s.code === code)?.what;
test('BPA-4 SKUs not in the Fee Preview: one is, two are', () => {
  assert.match(by(base({ health: { coverage: { settlementSkusMissingFromPreview: 1 } } }), 'SKUS_NOT_IN_PREVIEW'), /^1 SKU in the settlement is not in the Fee Preview file\.$/);
  assert.match(by(base({ health: { coverage: { settlementSkusMissingFromPreview: 2 } } }), 'SKUS_NOT_IN_PREVIEW'), /^2 SKUs in the settlement are not in the Fee Preview file\.$/);
});
test('BPA-5 findings held out of totals: one is held, two are held', () => {
  const f = (n) => base({ findings: Array.from({ length: n }, (_, i) => ({ id: 'D1:x:' + i, rule: 'D1', unreliable: true })) });
  assert.match(by(f(1), 'FINDINGS_HELD_OUT_OF_TOTALS'), /^1 finding is held out of every total: /);
  assert.match(by(f(2), 'FINDINGS_HELD_OUT_OF_TOTALS'), /^2 findings are held out of every total: /);
});
test('BPA-6 rows without a SKU: one has, two have', () => {
  const f = (n) => base({ findings: [{ id: 'D7:a', rule: 'D7', linesWithoutOrderOrSku: n }] });
  assert.match(by(f(1), 'ROWS_WITHOUT_SKU'), /^1 row has no order and no SKU/);
  assert.match(by(f(2), 'ROWS_WITHOUT_SKU'), /^2 rows have no order and no SKU/);
});
