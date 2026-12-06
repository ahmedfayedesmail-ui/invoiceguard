import test from 'node:test';
import assert from 'node:assert/strict';
import { logFromParsed, countsReconcile, logFromSettlementText, rowsToEvents, activityOf, discoverVariants, describeVariants, coverageSentence, validateLog, SYNTHETIC_LABEL } from '../../src/process/index.js';
import { parseSettlement } from '../../src/ingest/index.js';
import { generate } from '../../gen/generate.js';

const H = ['settlement-id', 'settlement-start-date', 'settlement-end-date', 'total-amount', 'currency', 'transaction-type', 'order-id', 'amount-type', 'amount-description', 'amount', 'posted-date', 'posted-date-time', 'fulfillment-id', 'sku'];
const L = (o) => H.map((h) => o[h] ?? '').join('\t');
const T = (...rows) => [H.join('\t'), ...rows.map(L)].join('\n') + '\n';
const base = { 'settlement-id': 'S1', currency: 'EUR', 'transaction-type': 'Order', 'order-id': '111', 'posted-date-time': '2026-01-05 10:00:00 UTC', 'posted-date': '2026-01-05' };
const sale = (o = {}) => ({ ...base, 'amount-type': 'ItemPrice', 'amount-description': 'Principal', amount: '10.00', ...o });
const fee = (o = {}) => ({ ...base, 'amount-type': 'ItemFees', 'amount-description': 'Commission', amount: '-1.50', ...o });
const summary = (o = {}) => ({ 'settlement-id': 'S1', 'settlement-start-date': '2026-01-01', 'settlement-end-date': '2026-01-10', 'total-amount': '8.50', currency: 'EUR', ...o });

test('the origin must be stated: no default', () => {
  assert.throws(() => logFromSettlementText(T(sale()), {}), /ORIGIN_REQUIRED/); assert.throws(() => logFromSettlementText(T(sale()), { origin: 'real' }), /ORIGIN_REQUIRED/);
  assert.throws(() => rowsToEvents([], {}), /ORIGIN_REQUIRED/);
});
test('events come from the rows the existing reader produced, with the exact physical line as source', () => {
  const text = T(summary(), sale(), fee({ 'order-id': '222' }));
  const direct = parseSettlement(text);
  const r = logFromSettlementText(text, { origin: 'synthetic' });
  assert.equal(r.ok, true); assert.equal(r.log.events.length, direct.rows.length);
  r.log.events.forEach((e, i) => { assert.equal(e.source.line, direct.rows[i].line); assert.equal(e.caseId, direct.rows[i].orderId); assert.equal(e.amountCents, Math.round(direct.rows[i].amount * 100)); assert.equal(e.source.settlementId, 'S1'); });
  assert.deepEqual(r.log.events.map((e) => e.source.line), [3, 4]);
  assert.equal(validateLog(r.log).ok, true);
});
test('activity names are plain words, refunds and other types are told apart, unknown lines stay visible', () => {
  const a = (o) => activityOf(parseSettlement(T(sale(), { ...base, ...o })).rows[1]);
  assert.equal(a({ 'amount-type': 'ItemFees', 'amount-description': 'Commission', amount: '-1' }), 'Selling fee');
  assert.equal(a({ 'amount-type': 'ItemFees', 'amount-description': 'FBAPerUnitFulfillmentFee', amount: '-1' }), 'Fulfilment fee');
  assert.equal(a({ 'transaction-type': 'Refund', 'amount-type': 'ItemPrice', 'amount-description': 'Principal', amount: '-1' }), 'Refund of sale');
  assert.equal(a({ 'transaction-type': 'Adjustment', 'amount-type': 'ItemFees', 'amount-description': 'Commission', amount: '1' }), 'Adjustment: selling fee');
  assert.equal(a({ 'amount-type': 'Zzz', 'amount-description': 'Qqq', amount: '-1' }), 'Unrecognised line');
});
test('lines with no order number or no readable date are counted by reason, not dropped silently', () => {
  const r = logFromSettlementText(T(summary(), sale(), fee({ 'order-id': '' }), sale({ 'order-id': '333', 'posted-date': 'zzz', 'posted-date-time': 'zzz' })), { origin: 'synthetic' });
  assert.equal(r.ok, true); assert.deepEqual([r.counts.events, r.counts.noOrderNumber, r.counts.noReadableDate, r.counts.summaryLines], [1, 1, 1, 1]);
  assert.equal(r.counts.dataLines, 4);
  assert.match(coverageSentence(r.counts), /^This view uses 1 of the 3 money lines in your file\. The rest are left out of it: 1 line has no order number, 1 line has no readable date\.$/);
});
test('day-only dates become day-precision events, unreadable amounts are counted as not read', () => {
  const r = logFromSettlementText(T(sale({ 'posted-date-time': '' }), sale({ 'order-id': '9', amount: 'abc' })), { origin: 'synthetic' });
  assert.equal(r.log.events[0].precision, 'day'); assert.equal(r.log.events[0].timestamp, Date.UTC(2026, 0, 5)); assert.equal(r.counts.linesNotRead, 1);
});
test('every data line is accounted for exactly once (identity) on a mixed hostile file', () => {
  const rows = [summary(), sale(), fee(), fee({ 'order-id': '' }), sale({ amount: 'x' }), sale({ 'posted-date': '', 'posted-date-time': '' }), sale({ 'order-id': '7' })];
  const lines = T(...rows).split('\n'); lines.splice(4, 0, 'S1\ttoo\tshort', ''); const text = lines.join('\n') + '\n\n'; // a short line and a blank line in the middle, blank lines at the end
  const r = logFromSettlementText(text, { origin: 'synthetic' }); assert.equal(r.ok, true);
  const c = r.counts; assert.equal(c.events + c.noOrderNumber + c.noReadableDate + c.linesNotRead + c.summaryLines + c.blankLines + c.duplicatesCollapsed, c.dataLines);
  assert.ok(c.linesNotRead >= 2 && c.noOrderNumber === 1 && c.noReadableDate === 1);
});
test('a file the reader refuses is refused here with the reader\'s own message', () => {
  const old = ['settlement-id', 'price-type', 'item-related-fee-type', 'price-amount'].join('\t') + '\nS\tx\ty\t1\n';
  const direct = parseSettlement(old); const r = logFromSettlementText(old, { origin: 'uploaded' });
  assert.equal(r.ok, false); assert.equal(r.error, direct.error); assert.equal(r.message, direct.message);
  assert.equal(logFromSettlementText('', { origin: 'uploaded' }).ok, false);
});
test('a figure the settlement total showed was counted twice is reported, and the identity still holds', () => {
  const r = logFromSettlementText(T(summary({ 'total-amount': '8.50' }), sale(), fee(), fee()), { origin: 'synthetic' });
  assert.equal(r.ok, true); assert.equal(r.counts.duplicatesCollapsed, 1);
  assert.match(coverageSentence(r.counts), /^This view uses 2 of the 3 money lines in your file\. 1 line was an exact repeat/);
});
test('uploaded origin: no label, events not flagged synthetic', () => {
  const r = logFromSettlementText(T(sale(), fee()), { origin: 'uploaded' });
  assert.deepEqual(r.log.meta, { origin: 'uploaded' }); assert.ok(r.log.events.every((e) => e.synthetic === false));
  assert.ok(!describeVariants(discoverVariants(r.log)).join(' ').includes('made up'));
});
test('end to end on the project generator (synthetic, 2 files): counts reconcile and the text opens with the sample label', () => {
  const g = generate({ seed: 3, days: 28 });
  let events = 0;
  for (const f of g.files) {
    const r = logFromSettlementText(f, { origin: 'synthetic' }); assert.equal(r.ok, true);
    const c = r.counts; assert.equal(c.events + c.noOrderNumber + c.noReadableDate + c.linesNotRead + c.summaryLines + c.blankLines + c.duplicatesCollapsed, c.dataLines);
    const v = discoverVariants(r.log); assert.equal(v.variants.reduce((a, x) => a + x.cases, 0), v.cases); assert.equal(v.cases, new Set(r.log.events.map((e) => e.caseId)).size);
    assert.equal(describeVariants(v)[0], SYNTHETIC_LABEL); events += c.events;
  }
  assert.ok(events > 400, 'events ' + events);
});
test('per-variant money equals the sum of the source lines of its orders (reproducible from the file)', () => {
  const g = generate({ seed: 5, days: 14 }); const f = g.files[0];
  const direct = parseSettlement(f); const r = logFromSettlementText(f, { origin: 'synthetic' }); const v = discoverVariants(r.log);
  const byOrder = new Map(); for (const row of direct.rows) if (row.orderId) byOrder.set(row.orderId, (byOrder.get(row.orderId) ?? 0) + Math.round(row.amount * 100));
  for (const x of v.variants) assert.equal(x.moneyByCurrency.EUR ?? 0, x.caseIds.reduce((a, id) => a + byOrder.get(id), 0), x.id);
});
test('the line-count identity: it holds for a consistent set and fails when any term is off by one', () => {
  const c = { dataLines: 10, events: 4, noOrderNumber: 1, noReadableDate: 1, linesNotRead: 1, summaryLines: 1, blankLines: 1, duplicatesCollapsed: 1 };
  assert.equal(countsReconcile(c), true);
  for (const k of Object.keys(c)) { if (k === 'dataLines') continue; assert.equal(countsReconcile({ ...c, [k]: c[k] + 1 }), false, k); assert.equal(countsReconcile({ ...c, [k]: c[k] - 1 }), false, k); }
  assert.equal(countsReconcile({ ...c, dataLines: 11 }), false);
});
test('when the reader\'s numbers do not add up, no view is built and the sentence says so plainly', () => {
  const parsed = parseSettlement(T(summary(), sale(), fee()));
  assert.equal(logFromParsed(parsed, 'synthetic').ok, true);
  const off = { ...parsed, stats: { ...parsed.stats, blank: parsed.stats.blank + 1 } };
  const r = logFromParsed(off, 'synthetic');
  assert.equal(r.ok, false); assert.equal(r.error, 'COUNTS_DO_NOT_RECONCILE'); assert.match(r.message, /^We could not match every line of the file to what we did with it, so we are not showing this view\./); assert.equal(r.log, undefined);
});
