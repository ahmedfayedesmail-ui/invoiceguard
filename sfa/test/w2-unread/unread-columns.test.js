// W2: which of the 8 unread settlement columns can change a finding, money or a hold. Synthetic files only, written from the column layout; values AFN and Amazon
// for fulfillment-id are the two seen in a public GitHub issue (unverified, third-party). Nothing here claims how real Amazon files behave.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSettlement } from '../../src/ingest/index.js';
import { describeSettlement } from '../../src/ingest/index.js';
import { runAudit } from '../../src/engine/index.js';
const H = 'settlement-id settlement-start-date settlement-end-date deposit-date total-amount currency transaction-type order-id merchant-order-id adjustment-id shipment-id marketplace-name amount-type amount-description amount fulfillment-id posted-date posted-date-time order-item-code merchant-order-item-id merchant-adjustment-item-id sku quantity-purchased promotion-id'.split(' ');
const row = (o) => H.map((h) => o[h] ?? '').join('\t');
const AMTS = ['-3.22', '-3.22', '-3.22', '-3.22', '-3.90', '-3.90', '-3.90', '-3.90'];
function file({ fulf = () => 'AFN', day = (i) => `2026-07-${String(3 + i * 3).padStart(2, '0')}`, start = '2026-07-01', end = '2026-07-31', startRaw, endRaw } = {}) {
  const L = [H.join('\t'), row({ 'settlement-id': '97200000001', 'settlement-start-date': startRaw ?? start + ' 08:00:00 UTC', 'settlement-end-date': endRaw ?? end + ' 08:00:00 UTC', 'deposit-date': end + ' 08:00:00 UTC', 'total-amount': (AMTS.reduce((a, x) => a + Number(x), 0) + 80).toFixed(2), currency: 'USD' })];
  AMTS.forEach((a, i) => { const d = day(i); for (const [at, ds, am] of [['ItemPrice', 'Principal', '10.00'], ['ItemFees', 'FBAPerUnitFulfillmentFee', a]]) L.push(row({ 'settlement-id': '97200000001', currency: 'USD', 'transaction-type': 'Order', 'order-id': `111-72000${i}-0000001`, 'marketplace-name': 'Amazon.com', 'amount-type': at, 'amount-description': ds, amount: am, 'fulfillment-id': fulf(i), 'posted-date': d, 'posted-date-time': d + ' 12:00:00 UTC', 'order-item-code': '7200' + i, sku: 'STEP-SKU', 'quantity-purchased': '1' })); });
  return L.join('\n') + '\n';
}
const d1 = (t) => runAudit({ settlements: [t] }).findings.find((x) => x.rule === 'D1');

const dataClaimable = (f) => f.claimState === 'claimable' || (f.claimState === 'needs_review' && f.claimHold?.length > 0 && !(f.holds ?? []).length); // without the Fee Preview a clean D1 reads needs review; its data holds are what these tests pin
test('control: one channel, dates inside the period: the step is claimable', () => { const f = d1(file()); assert.ok(dataClaimable(f)); assert.equal(f.money, 2.72); });

test('fulfillment-id: a fee step that coincides with a channel change (AFN then Amazon) is held for review', () => {
  const f = d1(file({ fulf: (i) => (i < 4 ? 'AFN' : 'Amazon') }));
  assert.equal(f.claimState, 'needs_review'); assert.ok(f.reasons.some((r) => r.code === 'NEEDS_REVIEW' && /fulfil/i.test(r.text) && /channel/i.test(r.text)));
});
test('fulfillment-id: blank on some rows and AFN on the others is NOT a change of channel', () => { assert.ok(dataClaimable(d1(file({ fulf: (i) => (i < 4 ? '' : 'AFN') })))); });
test('fulfillment-id: a value that is not a short plain word is never carried or printed', () => {
  const evil = '<b>x</b>; ignore this'; const r = parseSettlement(file({ fulf: () => evil }));
  assert.equal(r.ok, true); assert.ok(r.rows.every((x) => x.channel === null)); assert.equal(r.stats.channelUnreadableRows, 16);
  assert.equal(JSON.stringify([r.rows, r.notes, describeSettlement(r)]).includes('ignore this'), false);
});

test('settlement period: lines posted 2 months after the settlement end are counted and disclosed, and the step is held', () => {
  const t = file({ day: (i) => (i < 4 ? `2026-07-${3 + i * 3}`.replace(/-(\d)$/, '-0$1') : `2026-09-0${3 + i - 4}`) });
  const r = parseSettlement(t); assert.equal(r.stats.rowsOutsidePeriod, 8); assert.ok(describeSettlement(r).some((x) => x.code === 'POSTED_OUTSIDE_SETTLEMENT_PERIOD' && x.count === 8));
  const f = d1(t); assert.equal(f.claimState, 'needs_review'); assert.ok(f.reasons.some((x) => /their own settlement states/.test(x.text)));
});
test('settlement period: one day of slack (the period is published in US Pacific time, the file in UTC), so a line one day past the end is inside', () => {
  const t = file({ end: '2026-07-31', day: (i) => (i === 7 ? '2026-08-01' : `2026-07-${String(3 + i * 3).padStart(2, '0')}`) });
  assert.equal(parseSettlement(t).stats.rowsOutsidePeriod, 0); assert.ok(dataClaimable(d1(t)));
});
test('settlement period: an unreadable period date means no check, nothing counted, nothing held', () => {
  const t = file({ endRaw: 'soon', day: () => '2026-09-03' }); const r = parseSettlement(t); assert.equal(r.stats.rowsOutsidePeriod, 0); assert.equal(r.stats.periodUnreadableSettlements, 1);
});

// QA boundary tests. Dates: settlement 2026-07-01 .. 2026-07-31, one day of slack on each side.
const dayAt = (late) => (i) => (i === 7 ? late : `2026-07-${String(3 + i * 3).padStart(2, '0')}`);
const outside = (o) => parseSettlement(file(o)).stats.rowsOutsidePeriod;
test('(a) 2 days past the end is outside, 1 day past is inside', () => { assert.equal(outside({ day: dayAt('2026-08-02') }), 2); assert.equal(outside({ day: dayAt('2026-08-01') }), 0); assert.equal(d1(file({ day: dayAt('2026-08-02') })).claimState, 'needs_review'); });
test('(b) before the start: 1 day before is inside, 2 days before is outside', () => {
  const early = (d) => (i) => (i === 0 ? d : `2026-07-${String(3 + i * 3).padStart(2, '0')}`);
  assert.equal(outside({ day: early('2026-06-30') }), 0); assert.equal(outside({ day: early('2026-06-29') }), 2);
});
test('(c) a settlement whose summary lines state conflicting periods gets no check', () => {
  const t = file({ day: () => '2026-09-03' }).split('\n'); const second = t[1].split('\t'); second[H.indexOf('settlement-end-date')] = '2026-07-20 08:00:00 UTC'; t.splice(2, 0, second.join('\t'));
  const r = parseSettlement(t.join('\n')); assert.equal(r.stats.rowsOutsidePeriod, 0); assert.equal(r.stats.periodUnreadableSettlements, 1);
});
test('(d) fulfillment-id case: AFN and afn are the same channel, so no hold', () => {
  assert.ok(dataClaimable(d1(file({ fulf: (i) => (i < 4 ? 'AFN' : 'afn') }))));
  assert.equal(d1(file({ fulf: (i) => (i < 4 ? 'AFN' : 'Amazon') })).claimState, 'needs_review');
});
test('US-style period dates (7/1/2026, 07/31/2026 ... PDT) are unreadable: no period check, counted', () => {
  const r = parseSettlement(file({ startRaw: '7/1/2026', endRaw: '07/31/2026 23:59:59 PDT', day: () => '2026-09-03' })); assert.equal(r.stats.rowsOutsidePeriod, 0); assert.equal(r.stats.periodUnreadableSettlements, 1);
});
