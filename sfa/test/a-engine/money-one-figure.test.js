// One definition of a money figure (src/report/figure.js), read by totals.js and fee-types.js. Cases are Track B's cross-review (D1a-e, D2a-b, D3a-b, D4a-b).
// Each runs ONE finding through feeTypeBreakdown and deriveTotals and checks that the two agree, or both refuse.
import test from 'node:test';
import assert from 'node:assert/strict';
import { feeTypeBreakdown, feeTypeSentence, feeTypeMismatches } from '../../src/report/fee-types.js';
import { deriveTotals, resolveTotals } from '../../src/report/totals.js';
import { figureFor, normCurrency } from '../../src/report/figure.js';
import { reportMarkdown } from '../../src/report/report-md.js';

const base = { rule: 'D1', feeLine: 'X', refs: [{ file: 0, line: 5 }], currency: 'EUR', claimState: 'needs_review' };
const run = (o) => { const f = { ...base, ...o }; return { f, ft: feeTypeBreakdown({ findings: [f] }), tt: deriveTotals({ findings: [f] }) }; };
const ftMinor = (ft, cur, kind) => ft.totalsByCurrency[cur]?.[kind];
const ttMinor = (tt, cur, name) => tt.byCurrency[cur]?.[name]?.minor;

test('MF-D1a money 5 + extraMoney 2 on a review finding is refused by both; never 700 and never 500', () => {
  const { ft, tt } = run({ money: 5, extraMoney: 2 });
  assert.equal(ft.refused.length, 1); assert.deepEqual(Object.keys(ft.totalsByCurrency), []);
  // Parent ruling 10:57 PM Dec 5: a refused figure makes its currency's bucket unavailable in deriveTotals, never an absent or complete-looking total. Only this line changed.
  assert.deepEqual(tt.byCurrency.EUR.needsReview, { minor: null, count: 1, unsafe: true });
  assert.equal(tt.excluded.length, 1); assert.equal(tt.excluded[0].refused, true);
  assert.match(feeTypeSentence(ft), /1 finding was left out/);
});
test('MF-D1b same on a claimable finding: refused by both', () => {
  const { ft, tt } = run({ claimState: 'claimable', claimable: true, money: 5, extraMoney: 2 });
  assert.equal(ft.refused.length, 1); assert.equal(tt.excluded[0].refused, true);
  // Parent ruling 10:57 PM Dec 5: unavailable bucket instead of no bucket. Only this line changed.
  assert.equal(tt.byCurrency.EUR.claimable.minor, null); assert.equal(tt.byCurrency.EUR.claimable.unsafe, true);
});
test('MF-D1c extraMoney only on a review finding: both count it as the figure (the gate does: money ?? extraMoney)', () => {
  const { ft, tt } = run({ extraMoney: 3 });
  assert.equal(ftMinor(ft, 'EUR', 'review'), 300); assert.equal(ttMinor(tt, 'EUR', 'needsReview'), 300);
});
test('MF-D1d estimate with money only: neither counts it, and they agree', () => {
  const { ft, tt } = run({ claimState: 'estimate_only', money: 4 });
  assert.equal(ftMinor(ft, 'EUR', 'estimate') ?? 0, 0); assert.equal(ttMinor(tt, 'EUR', 'estimate') ?? 0, 0);
  assert.equal(tt.excluded.length, 1);
});
test('MF-D1e estimate with money 3 and extraMoney 4: refused, not 700 and not 400', () => {
  const { ft, tt } = run({ claimState: 'estimate_only', money: 3, extraMoney: 4 });
  assert.equal(ft.refused.length, 1); assert.equal(tt.excluded[0].refused, true);
});
test('MF-D1f equal money and extraMoney is one figure, not their sum', () => {
  const { ft, tt } = run({ money: 5, extraMoney: 5 });
  assert.equal(ftMinor(ft, 'EUR', 'review'), 500); assert.equal(ttMinor(tt, 'EUR', 'needsReview'), 500);
});
test('MF-D2a JPY 500 is 500 minor units, printed as 500 JPY', () => {
  const { ft, tt } = run({ money: 500, currency: 'JPY' });
  assert.equal(ftMinor(ft, 'JPY', 'review'), 500); assert.equal(ttMinor(tt, 'JPY', 'needsReview'), 500);
  assert.match(feeTypeSentence(ft), /500 JPY/); assert.doesNotMatch(feeTypeSentence(ft), /500\.00/);
});
test('MF-D2b KWD 1.234 is 1234 minor units, printed as 1.234 KWD', () => {
  const { ft, tt } = run({ money: 1.234, currency: 'KWD' });
  assert.equal(ftMinor(ft, 'KWD', 'review'), 1234); assert.equal(ttMinor(tt, 'KWD', 'needsReview'), 1234);
  assert.match(feeTypeSentence(ft), /1\.234 KWD/);
});
test('MF-D3a lower-case eur folds into EUR in both, one currency', () => {
  const { ft, tt } = run({ money: 3, currency: 'eur' });
  assert.deepEqual(Object.keys(ft.totalsByCurrency), ['EUR']); assert.equal(ftMinor(ft, 'EUR', 'review'), 300); assert.equal(ttMinor(tt, 'EUR', 'needsReview'), 300);
  assert.equal(ft.checks.singleCurrencyPerFigure, true);
});
test('MF-D3b "EURO" is refused by both', () => {
  const { ft, tt } = run({ money: 3, currency: 'EURO' });
  assert.equal(ft.refused.length, 1); assert.deepEqual(Object.keys(ft.totalsByCurrency), []); assert.equal(tt.excluded[0].refused, true);
});
test('MF-D4a the string "3.5" is refused by both, never 350', () => {
  const { ft, tt } = run({ money: '3.5' });
  assert.equal(ft.refused.length, 1); assert.deepEqual(Object.keys(ft.totalsByCurrency), []); assert.equal(tt.excluded[0].refused, true);
});
test('MF-D4b NaN is refused by both, no entry with zeros', () => {
  const { ft, tt } = run({ money: NaN });
  assert.equal(ft.refused.length, 1); assert.deepEqual(Object.keys(ft.totalsByCurrency), []); assert.equal(tt.excluded[0].refused, true);
});
test('MF-N figure.js: normCurrency is exactly three letters; figureFor never returns a sum', () => {
  assert.equal(normCurrency('eur'), 'EUR'); for (const bad of ['EURO', 'EU', 'E1R', '', ' EUR', null, 3]) assert.equal(normCurrency(bad), null, String(bad));
  assert.equal(figureFor({ money: 5, extraMoney: 5, currency: 'EUR' }, 'needs_review').minor, 500);
  assert.equal(figureFor({ money: 5, extraMoney: 2, currency: 'EUR' }, 'needs_review').status, 'refused');
});

// The structural one: a check with no reader is a comment. A figure whose agreement check failed is not printed; the mismatch is.
test('MF-S the report does not print fee-type figures when they disagree with its own totals; it prints what each side says', () => {
  const f = { ...base, id: 'F1', claimState: 'needs_review', money: 5, filingState: undefined };
  const findings = [f];
  const block = feeTypeBreakdown({ findings, totals: { byCurrency: { EUR: { claimable: { minor: 0 }, needsReview: { minor: 999 }, estimate: { minor: 0 }, filing: { ready: { minor: 0 }, held: { minor: 0 }, noRoute: { minor: 0 }, pastWindow: { minor: 0 } } } } } });
  assert.equal(block.checks.reportTotalsAgree, false);
  const mm = feeTypeMismatches(block, { byCurrency: { EUR: { claimable: { minor: 0 }, needsReview: { minor: 999 }, estimate: { minor: 0 }, filing: { ready: { minor: 0 }, held: { minor: 0 }, noRoute: { minor: 0 }, pastWindow: { minor: 0 } } } } });
  assert.equal(mm.length, 1); assert.match(mm[0].text, /add up to 5\.00 EUR, but the report's own total says 9\.99 EUR/);
});

test('MF-R the rendered report: agreeing totals print the figures; tampered totals print the mismatch and no figure line', async () => {
  const { runAudit } = await import('../../src/engine.js');
  const { tsv, run: gen, rep } = await import('./redteam/gen.mjs');
  const out = runAudit({ settlements: [tsv(gen([...rep(3, 5), ...rep(3.5, 5)], 'AAA', 0, 1), {})] });
  const ok = reportMarkdown(out);
  assert.match(ok, /## Fees by type/); assert.match(ok, /The rows that make up this figure/);
  const bad = JSON.parse(JSON.stringify(out));
  const cur = Object.keys(bad.totals.byCurrency)[0]; const cell = bad.totals.byCurrency[cur].claimable; cell.minor += 100; cell.money = cell.minor / 100;
  const md = reportMarkdown(bad);
  assert.match(md, /fee-type figures are not shown, because they do not agree with the report's own totals/);
  assert.doesNotMatch(md, /The rows that make up this figure/);
  assert.match(md, new RegExp(`${cur}, all claimable money together: the fee-type figures add up to`));
});
test('MF-D1f an exact 10 EUR claimable beside a refused one is never presented as the complete total (parent ruling 10:57 PM Dec 5)', () => {
  const ok = { ...base, id: 'OK', claimState: 'claimable', claimable: true, money: 10 };
  const bad = { ...base, id: 'BAD', claimState: 'claimable', claimable: true, money: 1.005 };
  const t = deriveTotals({ findings: [ok, bad] });
  assert.equal(t.byCurrency.EUR.claimable.minor, null); assert.notEqual(t.byCurrency.EUR.claimable.minor, 1000); assert.equal(t.byCurrency.EUR.claimable.unsafe, true);
  assert.deepEqual(t.excluded.map((e) => e.id), ['BAD']);
});
