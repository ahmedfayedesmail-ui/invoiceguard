import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseSettlement } from '../../../src/ingest/index.js';
import { logFromSettlementText } from '../../../src/process/from-settlement.js';
import { datasetFromSettlement, financialProcess } from '../../../src/process/finance/index.js';

const read = (file) => readFileSync(new URL('../../../fixtures/settlement/' + file, import.meta.url), 'utf8');

/** The three views of one real settlement file: the reader's rows, the event log built from them, and the finance model. */
function views(file) {
  const text = read(file);
  const parsed = parseSettlement(text, { fileName: file });
  const built = datasetFromSettlement(parsed);
  const log = logFromSettlementText(text, { origin: 'synthetic' });
  assert.equal(log.ok, true, 'the event log is built from the same rows');
  const pi = financialProcess({ parsed: parsed, events: log.log.events, settlements: built.settlements, invoices: built.dataset.invoices });
  return { parsed: parsed, built: built, log: log.log, pi: pi };
}

test('F26 the January file: three views of the same money agree, and every order is a sale followed by its fees', () => {
  const { pi } = views('settlement-synthetic-2026-01.txt');
  assert.equal(pi.ok, true, JSON.stringify(pi.findings));
  assert.equal(pi.aggregates.orders, 30);
  assert.equal(pi.aggregates.events, 90);
  assert.deepEqual(pi.aggregates.stageSignatures, [{ signature: 'sale > fee', count: 30 }]);
  assert.deepEqual(pi.aggregates.activities.map((a) => [a.activity, a.count]), [['Fulfilment fee', 30], ['Sale', 30], ['Selling fee', 30]]);
  const v = pi.settlements[0];
  assert.deepEqual([v.statedMinor, v.linesMinor, v.eventsMinor, v.agree], [79090, 79090, 79090, true]);
  const first = pi.orders[0];
  assert.deepEqual([first.orderId, first.eventCount, first.stages.join('>'), first.invoicedMinor, first.settledMinor], ['SYN-000-0000001', 3, 'sale>fee', 7350, 4963]);
});

test('F27 a day-precision row has no span in seconds, and is reported as none rather than as zero', () => {
  const { pi } = views('settlement-days-2026-02.txt');
  assert.equal(pi.ok, true, JSON.stringify(pi.findings));
  assert.deepEqual(pi.aggregates.span.basis, ['day', 'time']);
  assert.equal(pi.aggregates.span.ordersWithSpan, 1, 'only the order whose rows stated a time has a measurable span');
  const dayOnly = pi.orders.filter((o) => o.spanBasis === 'day');
  assert.equal(dayOnly.length, 2);
  for (const o of dayOnly) assert.equal(o.spanSeconds, null, o.orderId + ' must not be given a zero span');
  assert.equal(pi.settlements[0].totalSource, 'sum of lines');
});

test('F28 the March file: six orders, each 120 seconds wide, in AFN, with all three views agreeing', () => {
  const { pi } = views('settlement-distinct-instants-2026-03.txt');
  assert.equal(pi.ok, true, JSON.stringify(pi.findings));
  assert.deepEqual(pi.aggregates.span, { ordersWithSpan: 6, minSeconds: 120, medianSeconds: 120, maxSeconds: 120, basis: ['time'] });
  assert.deepEqual(pi.aggregates.currency, ['AFN']);
  assert.deepEqual([pi.settlements[0].statedMinor, pi.settlements[0].linesMinor, pi.settlements[0].eventsMinor], [25203, 25203, 25203]);
});

test('F29 one cent of difference between the event log and the exact line is caught, and so is the settlement total it moves', () => {
  const { parsed, built, log } = views('settlement-synthetic-2026-01.txt');
  const events = log.events.map((e, i) => (i === 0 ? { ...e, amountCents: e.amountCents + 1 } : e));
  const pi = financialProcess({ parsed: parsed, events: events, settlements: built.settlements, invoices: built.dataset.invoices });
  const mismatch = pi.findings.filter((f) => f.code === 'EVENT_AMOUNT_DISAGREES_WITH_LINE');
  assert.equal(mismatch.length, 1);
  assert.equal(mismatch[0].differenceMinor, 1);
  assert.equal(mismatch[0].subject.orderId, 'SYN-000-0000001');
  assert.equal(pi.findings.filter((f) => f.code === 'SETTLEMENT_VIEWS_DISAGREE').length, 1);
  assert.equal(pi.settlements[0].agree, false);
});

test('F30 a fee or a refund dated before the sale is reported against the order', () => {
  const { parsed, built, log } = views('settlement-synthetic-2026-01.txt');
  const order = 'SYN-000-0000001';
  const events = log.events.map((e) => {
    if (e.caseId !== order) return e;
    if (e.activity === 'Selling fee') return { ...e, timestamp: e.timestamp - 60000 };
    return e;
  });
  const pi = financialProcess({ parsed: parsed, events: events, settlements: built.settlements, invoices: built.dataset.invoices });
  assert.deepEqual(pi.findings.filter((f) => f.code === 'FEE_BEFORE_SALE').map((f) => f.subject.orderId), [order]);
  const refund = log.events.map((e) => (e.caseId === order && e.activity === 'Selling fee' ? { ...e, activity: 'Refund of Sale', timestamp: e.timestamp - 1 } : e));
  const pi2 = financialProcess({ parsed: parsed, events: refund, settlements: built.settlements, invoices: built.dataset.invoices });
  assert.ok(pi2.findings.some((f) => f.code === 'REFUND_BEFORE_SALE' && f.subject.orderId === order));
});

test('F31 an order with lines but no sale is reported: what it is worth is not established by the file', () => {
  const { parsed, built, log } = views('settlement-synthetic-2026-01.txt');
  const events = log.events.filter((e) => !(e.caseId === 'SYN-000-0000001' && e.activity === 'Sale'));
  const pi = financialProcess({ parsed: parsed, events: events, settlements: built.settlements, invoices: built.dataset.invoices });
  assert.deepEqual(pi.findings.filter((f) => f.code === 'ORDER_WITHOUT_SALE').map((f) => f.subject.orderId), ['SYN-000-0000001']);
});

test('F32 a line whose amount is not exact cannot be compared, and says so instead of comparing something else', () => {
  const { parsed, built, log } = views('settlement-synthetic-2026-01.txt');
  const rows = parsed.rows.map((r) => (r.line === parsed.rows[0].line ? { ...r, amount: '73.505' } : r));
  const pi = financialProcess({ parsed: { ...parsed, rows: rows }, events: log.events, settlements: built.settlements, invoices: built.dataset.invoices });
  const f = pi.findings.find((x) => x.code === 'EVENT_AMOUNT_DISAGREES_WITH_LINE');
  assert.ok(f, 'the unreadable line is a finding');
  assert.equal(f.differenceMinor, undefined, 'no difference is claimed for a line that could not be read');
  assert.equal(f.subject.line, parsed.rows[0].line);
});

test('F33 the process view is deterministic and its findings are ordered', () => {
  const a = views('settlement-synthetic-2026-01.txt').pi;
  const b = views('settlement-synthetic-2026-01.txt').pi;
  assert.equal(JSON.stringify(a), JSON.stringify(b));
  const tampered = views('settlement-distinct-instants-2026-03.txt');
  const events = tampered.log.events.map((e, i) => (i % 4 === 0 ? { ...e, amountCents: e.amountCents + 5 } : e));
  const pi = financialProcess({ parsed: tampered.parsed, events: events, settlements: tampered.built.settlements, invoices: tampered.built.dataset.invoices });
  const keys = pi.findings.map((f) => f.code + '|' + JSON.stringify(f.subject));
  assert.deepEqual(keys, keys.slice().sort());
});

test('F34 a refused source produces one finding and no invented process', () => {
  const pi = financialProcess({ parsed: { ok: false, error: 'EMPTY' }, events: [], settlements: [] });
  assert.equal(pi.ok, false);
  assert.deepEqual(pi.findings.map((f) => f.code), ['SOURCE_REFUSED']);
  assert.deepEqual(pi.orders, []);
  assert.equal(pi.aggregates, null);
});
