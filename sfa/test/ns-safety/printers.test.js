// NS slice 2 red-first: every printer of a gate total handles an unavailable total.
// Synthetic Technical validation only. Unsafe fixtures built from synthetic findings.
import test from 'node:test';
import assert from 'node:assert/strict';
import { UNSAFE_TOTAL_TEXT } from '../../src/report/money.js';
import { resolveTotals } from '../../src/report/totals.js';
import { summaryOf } from '../../src/report/summary.js';
import { findingsCsv } from '../../src/report/findings-csv.js';
import { accountingTotalsCsv } from '../../src/package/accounting-csv.js';

// A report whose JPY claimable aggregate crosses 2^53-1 (two synthetic findings), persisted gate shape.
const bigFindings = [
  { id: 'F1', rule: 'D1', claimState: 'claimable', money: 4.5e15, currency: 'JPY', marketplace: 'Amazon.com', confidence: 'consistent' },
  { id: 'F2', rule: 'D1', claimState: 'claimable', money: 4.6e15, currency: 'JPY', marketplace: 'Amazon.com', confidence: 'consistent' },
];
const bigReport = () => ({
  schemaVersion: 2,
  ok: true,
  partial: false,
  findings: bigFindings,
  totals: { byCurrency: { JPY: { claimable: { money: null, minor: null, count: 2, unsafe: true }, needsReview: { minor: 0, count: 0 }, estimate: { minor: 0, count: 0 } } }, heldNoCurrency: { count: 0 }, note: 'synthetic' },
});
const bookStub = { all: () => [], byFile: () => null };

test('NS2-1 summaryOf: the headline names the unavailable total, never prints a blank or a zero', () => {
  const sm = summaryOf(bigReport(), { book: bookStub });
  const jpy = sm.byCurrency.JPY;
  assert.ok(jpy, JSON.stringify(sm.byCurrency));
  assert.match(jpy.headline, new RegExp(UNSAFE_TOTAL_TEXT.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  assert.doesNotMatch(jpy.headline, /(^|\s)0(\.0+)?(\s|$)/);
  assert.equal(jpy.claimable.minor, null);
  assert.equal(jpy.claimable.money, null);
  assert.equal(jpy.claimable.unsafe, true);
});

test('NS2-2 summaryOf: a safe currency beside an unsafe one keeps its exact figure', () => {
  const r = bigReport();
  r.findings = [...bigFindings, { id: 'F3', rule: 'D1', claimState: 'claimable', money: 12.5, currency: 'EUR', marketplace: 'Amazon.com', confidence: 'consistent' }];
  r.totals.byCurrency.EUR = { claimable: { money: 12.5, minor: 1250, count: 1 }, needsReview: { minor: 0, count: 0 }, estimate: { minor: 0, count: 0 } };
  const sm = summaryOf(r, { book: bookStub });
  assert.match(sm.byCurrency.EUR.headline, /12\.50/);
  assert.match(sm.byCurrency.JPY.headline, /Total unavailable/);
});

test('NS2-3 report.md: the totals line names the unavailable total', async () => {
  const { reportMarkdown } = await import('../../src/report/report-md.js');
  const md = reportMarkdown(bigReport(), { book: bookStub, generatedAt: '2026-12-02T00:00:00Z' });
  assert.match(md, /Total unavailable: exceeds exact numeric range/);
  const line = md.split('\n').find((l) => l.includes('JPY') && /point to|needs review|estimate/.test(l));
  assert.ok(line, 'totals line exists');
  assert.doesNotMatch(line, /JPY[^\n]*\b0\.00\b/);
});

test('NS2-4 findings.csv: the totals row carries the sentence, not an empty or zero amount', () => {
  const csv = findingsCsv(bigReport(), { book: bookStub });
  const row = csv.split('\n').find((l) => l.includes('TOTAL_CLAIMABLE') && l.includes('JPY'));
  assert.ok(row, 'a TOTAL row for JPY exists');
  assert.match(row, /Total unavailable: exceeds exact numeric range/);
  const cells = row.split(',');
  const curIdx = cells.indexOf('JPY');
  assert.equal(cells[curIdx + 1], '', 'money cell empty');
  assert.equal(cells[curIdx + 2], '', 'money_minor cell empty');
});

test('NS2-5 accounting totals CSV: unavailable bucket has empty amount cells and the note, never 0', () => {
  const csv = accountingTotalsCsv(bigReport(), { book: bookStub, meta: { clientRef: 'C1', period: 'P1', grade: 'full' } });
  const jpy = csv.split('\n').find((l) => l.startsWith('C1,P1,full,JPY,claimable,'));
  assert.ok(jpy, csv);
  const cells = jpy.split(',');
  assert.equal(cells[5], '2', 'finding_count');
  assert.equal(cells[6], '', 'amount empty');
  assert.equal(cells[7], '', 'amount_minor empty');
  assert.match(jpy, /Total unavailable: exceeds exact numeric range/);
  assert.ok(!/JPY,claimable,2,0,0/.test(jpy), 'never printed as 0');
});

test('NS2-6 client report: headline names the unavailable total (md and html)', async () => {
  const { clientReportModel, clientReportMarkdown, clientReportHtml } = await import('../../src/package/client-report.js');
  const m = clientReportModel(bigReport(), { book: bookStub, generatedAt: '2026-12-02T00:00:00Z', meta: { clientRef: 'C1', period: 'P1', grade: 'full' } });
  const md = clientReportMarkdown(m);
  const html = clientReportHtml(m);
  assert.match(md, /Total unavailable: exceeds exact numeric range/);
  assert.match(html, /Total unavailable: exceeds exact numeric range/);
});

test('NS2-7 resolveTotals output is JSON-safe: no unsafe Number survives anywhere in totalsForExport input', () => {
  const r = resolveTotals(bigReport());
  const seen = [];
  const walk = (v) => { if (typeof v === 'number') seen.push(v); else if (v && typeof v === 'object') Object.values(v).forEach(walk); };
  walk(r.byCurrency);
  for (const n of seen) assert.ok(Number.isSafeInteger(n) || !Number.isInteger(n) && Math.abs(n) < 2 ** 53, `unsafe number leaked: ${n}`);
});
