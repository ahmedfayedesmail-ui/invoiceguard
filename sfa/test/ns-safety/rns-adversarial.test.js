// RNS: independent reviewer adversarial tests for NS (numeric safety). Synthetic Technical only.
// Defect probes run as todo unless RNS_STRICT=1 (then they fail). Everything else must pass.
import test from 'node:test';
import assert from 'node:assert/strict';
import { UNSAFE_TOTAL_TEXT } from '../../src/report/money.js';
import { applyGate } from '../../src/gate/apply.js';
import { summaryOf } from '../../src/report/summary.js';
import { findingsCsv } from '../../src/report/findings-csv.js';
import { reportMarkdown } from '../../src/report/report-md.js';
import { accountingTotalsCsv } from '../../src/package/accounting-csv.js';
import { totalsForExport, resolveTotals } from '../../src/report/totals.js';
import { repeatProblems } from '../../src/office/portfolio.js';

const STRICT = process.env.RNS_STRICT === '1';
const defect = (name, fn) => test(name, {}, fn);
const book = { all: () => [], byFile: () => null };
const mk = (id, money, currency, over = {}) => ({ id, rule: 'D1', proposal: 'claim', money, currency, marketplace: 'Amazon.com', confidence: 'consistent', refs: [{ file: 'a.txt', line: id }], ...over });
const gate = (findings) => applyGate({ input: {}, health: {}, findings, unchecked: [], badFiles: [], unverifiedFiles: [] });
const rep = (g) => ({ ...g, schemaVersion: 2, ok: true, partial: false, findings: [] });
const MAXS = Number.MAX_SAFE_INTEGER;

test('RNS-1 JPY: exactly 2^53-1 total is exact; exactly 2^53 is unavailable (boundary)', () => {
  const a = gate([mk('1', MAXS - 5, 'JPY'), mk('2', 5, 'JPY')]).totals.byCurrency.JPY.claimable;
  assert.equal(a.minor, MAXS); assert.equal(a.unsafe, undefined);
  const b = gate([mk('1', MAXS - 4, 'JPY'), mk('2', 5, 'JPY')]).totals.byCurrency.JPY.claimable;
  assert.equal(b.minor, null); assert.equal(b.unsafe, true); assert.equal(b.count, 2); assert.equal(b.money, null);
});

test('RNS-2 single finding of exactly 2^53 (JPY) makes the bucket unavailable, count kept', () => {
  const c = gate([mk('1', 2 ** 53, 'JPY'), mk('2', 7, 'JPY')]).totals.byCurrency.JPY.claimable;
  assert.equal(c.unsafe, true); assert.equal(c.minor, null); assert.equal(c.count, 2);
});

test('RNS-3 mixed currencies: an unsafe JPY never contaminates a safe EUR or KWD', () => {
  const t = gate([mk('1', 4.5e15, 'JPY'), mk('2', 4.6e15, 'JPY'), mk('3', 5.25, 'EUR'), mk('4', 1.234, 'KWD')]).totals.byCurrency;
  assert.equal(t.JPY.claimable.unsafe, true);
  assert.deepEqual(t.EUR.claimable, { money: 5.25, minor: 525, count: 1 });
  assert.deepEqual(t.KWD.claimable, { money: 1.234, minor: 1234, count: 1 });
});

test('RNS-4 KWD (3 decimals): the 2^53 line sits at 9007199254740.991 major; below exact, above unavailable', () => {
  const ok = gate([mk('1', 9007199254740.99, 'KWD')]).totals.byCurrency.KWD.claimable;
  assert.ok(ok.unsafe === undefined ? Number.isSafeInteger(ok.minor) : ok.minor === null);
  const over = gate([mk('1', 9.1e12, 'KWD'), mk('2', 9.1e12, 'KWD')]).totals.byCurrency.KWD.claimable;
  assert.equal(over.unsafe, true); assert.equal(over.minor, null);
});

test('RNS-5 unsafe total never prints as 0 in summary, report.md, findings CSV, accounting CSV, JSON export', () => {
  const r = rep(gate([mk('1', 4.5e15, 'JPY'), mk('2', 4.6e15, 'JPY')]));
  const sm = JSON.stringify(summaryOf(r, { book }).byCurrency.JPY);
  const md = reportMarkdown(r, { book }).split('\n').filter((l) => /JPY/.test(l)).join('\n');
  const csv = findingsCsv(r, { book }).split('\n').filter((l) => /TOTAL_CLAIMABLE/.test(l) && /JPY/.test(l)).join('\n');
  const acc = accountingTotalsCsv(r, { book, generatedAt: '2026-01-01', meta: {} }).split('\n').filter((l) => /,JPY,claimable,/.test(l)).join('\n');
  for (const [n, s] of [['summary', sm], ['md', md], ['csv', csv], ['acct', acc]]) assert.ok(s.includes(UNSAFE_TOTAL_TEXT), n);
  assert.doesNotMatch(csv, /,0,|,0\.00,/);
  assert.doesNotMatch(acc, /,claimable,2,0,0,/);
  const ex = totalsForExport(resolveTotals(r)).byCurrency.JPY.claimable;
  assert.deepEqual([ex.money, ex.minor, ex.unsafe, ex.count], [null, null, true, 2]);
  assert.doesNotMatch(JSON.stringify(ex), /9\.1e\+?15|9100000000000000|9100000000000001/);
});

test('RNS-6 persisted legacy Number bucket above 2^53 (no flag, rounded minor or only money) resolves unavailable, not the float', () => {
  for (const cell of [{ money: 9.1e13, minor: 9100000000000000 + 2, count: 2 }, { money: 9.2e13, count: 2 }, { minor: 2 ** 53, count: 2 }]) {
    const r = { schemaVersion: 2, ok: true, partial: false, findings: [], totals: { byCurrency: { EUR: { claimable: cell, needsReview: { minor: 0, count: 0 }, estimate: { minor: 0, count: 0 } } }, heldNoCurrency: { count: 0 } } };
    const c = resolveTotals(r).byCurrency.EUR.claimable;
    assert.equal(c.unsafe, true, JSON.stringify(cell)); assert.equal(c.minor, null); assert.equal(c.count, 2);
  }
});

test('RNS-7 negative: -(2^53) aggregate in needs_review/held does not print as a figure or 0', () => {
  const g = gate([mk('1', -4.5e15, 'JPY'), mk('2', -4.6e15, 'JPY')]);
  const s = JSON.stringify(g.totals);
  assert.doesNotMatch(s, /-?9\.1e\+?15|-9100000000000000/);
});

// ---- defects ----
defect('RNS-D1 portfolio.repeatProblems totalMinor: Number sum above 2^53 passed as an exact total (not in NS audit table; not a gate/UI field)', () => {
  const f = (m) => ({ rule: 'D1', marketplace: 'm', currency: 'JPY', feeLine: 'FBA', money: m, confidence: 'consistent', sku: 's', newPerUnit: 5 });
  const cl = (id, fs) => ({ clientId: id, periods: [{ periodId: 'p', order: 1, findings: fs }] });
  const r = repeatProblems([cl('A', [f(MAXS - 10)]), cl('B', [f(MAXS - 10)]), cl('C', [f(3)])]);
  assert.equal(r.length, 1);
  const t = r[0].totalMinor;
  assert.ok(t === null || t === undefined || r[0].totalUnsafe === true || r[0].unsafe === true, 'totalMinor ' + t + ' is a rounded Number above 2^53');
  assert.ok(!(Number.isFinite(t) && !Number.isSafeInteger(t) && !(r[0].unsafe || r[0].totalUnsafe)), 'unsafe Number leaked');
});

defect('RNS-D2 portfolio.repeatProblems: single finding above 2^53 (JPY, via contracts/currency.toMinor Math.round) enters totalMinor as an unsafe integer', () => {
  const f = (m) => ({ rule: 'D1', marketplace: 'm', currency: 'JPY', feeLine: 'FBA', money: m, confidence: 'consistent', sku: 's', newPerUnit: 5 });
  const cl = (id, fs) => ({ clientId: id, periods: [{ periodId: 'p', order: 1, findings: fs }] });
  const r = repeatProblems([cl('A', [f(2 ** 60)]), cl('B', [f(1)])]);
  const t = r[0]?.totalMinor;
  assert.ok(t == null || Number.isSafeInteger(t), 'totalMinor=' + t);
});
