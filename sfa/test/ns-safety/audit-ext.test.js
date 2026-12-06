// NS audit A23+: portfolio.repeatProblems, closing.proposeClosings, claim.firstNumberText caveat, validate-report. Synthetic Technical only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { repeatProblems } from '../../src/office/portfolio.js';
import { proposeClosings } from '../../src/office/closing.js';
import { firstNumberText } from '../../web/ui/claim.js';
import { UNSAFE_TOTAL_TEXT } from '../../src/report/money.js';

const MAXS = Number.MAX_SAFE_INTEGER;
const f = (m, over = {}) => ({ rule: 'D1', marketplace: 'm', currency: 'JPY', feeLine: 'FBA', money: m, confidence: 'consistent', sku: 's', newPerUnit: 5, ...over });
const cl = (id, fs) => ({ clientId: id, periods: [{ periodId: 'p', order: 1, findings: fs }] });

test('NS-A23 repeatProblems: sum crossing 2^53 is unavailable (totalMinor null + totalUnsafe), sorted last, safe group unchanged', () => {
  const r = repeatProblems([cl('A', [f(MAXS - 10), f(40, { sku: 'k', feeLine: 'X' })]), cl('B', [f(MAXS - 10), f(40, { sku: 'k', feeLine: 'X' })])]);
  const big = r.find((x) => x.feeLine === 'FBA'), small = r.find((x) => x.feeLine === 'X');
  assert.equal(big.totalMinor, null); assert.equal(big.totalUnsafe, true);
  assert.equal(small.totalMinor, 80); assert.equal(small.totalUnsafe, undefined);
  assert.equal(r[r.length - 1], big, 'unavailable sorts last');
});
test('NS-A24 repeatProblems: a single finding above 2^53 (2^60 JPY) never enters as an unsafe integer', () => {
  const r = repeatProblems([cl('A', [f(2 ** 60)]), cl('B', [f(1)])]);
  assert.equal(r[0].totalMinor, null); assert.equal(r[0].totalUnsafe, true);
  assert.ok(r[0].items.every((x) => x.moneyMinor == null || Number.isSafeInteger(x.moneyMinor)));
});
test('NS-A25 closing.proposeClosings: matched rows summing above 2^53 give matchedMinor null + matchedUnsafe', () => {
  const finding = { rule: 'D1', currency: 'JPY', orderId: 'O1', sku: 's', money: 10, claimState: 'claimable', marketplace: 'm', confidence: 'consistent', refs: [{ file: 'a', line: 1 }] };
  const rows = [1, 2].map((i) => ({ file: 'r', line: i, reimbursementId: 'R' + i, orderId: 'O1', sku: 's', currency: 'JPY', approvalDay: '2026-02-01', amountTotal: 4.6e15 }));
  const out = proposeClosings({ run: { report: { findings: [finding] } }, reimbursements: { ok: true, rows }, afterDay: '2026-01-01' });
  assert.equal(out.length, 1);
  assert.equal(out[0].matchedMinor, null); assert.equal(out[0].matchedUnsafe, true);
});
test('NS-A26 claim.firstNumberText: an unavailable filing part keeps its caveat (never counted as 0)', () => {
  const unsafe = { minor: null, count: 2, unsafe: true };
  const report = { partial: false, findings: [{ id: '1' }], totals: { byCurrency: { EUR: { claimable: { money: 5, minor: 500, count: 1 }, filing: { noRoute: { minor: 0, count: 0 }, held: unsafe, pastWindow: { minor: 0, count: 0 } } } } } };
  const t = firstNumberText(report, report.totals, 1);
  assert.match(t, /needs review/);
  assert.doesNotMatch(t, /9\.1e|NaN/);
});

import { clientTrend } from '../../src/office/portfolio.js';
import { validateReport } from '../../src/contracts/validate-report.js';
test('NS-A27b validate-report: an unsafe side skips the total cross-check (relies on the gate failing closed); a safe mismatch is still flagged', () => {
  const base = { ok: true, schemaVersion: 2, health: {}, explained: [], unchecked: [], findings: [] };
  const fin = (id, money, cur) => ({ id, rule: 'D1', claimable: true, claimState: 'claimable', money, currency: cur, unreliable: false });
  const huge = validateReport({ ...base, findings: [fin('1', 4.5e15, 'JPY'), fin('2', 4.6e15, 'JPY')], totalsByCurrency: { JPY: 1 } });
  assert.ok(!huge.some((m) => /totals for JPY differ/.test(m)), JSON.stringify(huge));
  const safe = validateReport({ ...base, findings: [fin('1', 5, 'EUR')], totalsByCurrency: { EUR: 9 } });
  assert.ok(safe.some((m) => /totals for EUR differ/.test(m)), JSON.stringify(safe));
});
test('NS-A29 clientTrend: a per-rule sum crossing 2^53 is flagged unsafe (unsafeCells + note), no partial or rounded cell', () => {
  const t = clientTrend(cl('A', [f(MAXS - 10), f(40)]));
  assert.deepEqual(t.rows[0].unsafeCells, [{ currency: 'JPY', rule: 'D1' }]);
  assert.equal(t.rows[0].byCurrency.JPY?.D1, undefined);
  assert.equal(t.unsafeNote, UNSAFE_TOTAL_TEXT);
  const s = clientTrend(cl('A', [f(30), f(40)]));
  assert.equal(s.rows[0].byCurrency.JPY.D1, 70); assert.equal(s.unsafeCells, undefined);
  const one = clientTrend(cl('A', [f(2 ** 60), f(5)]));
  assert.deepEqual(one.rows[0].unsafeCells, [{ currency: 'JPY', rule: 'D1' }]);
});
