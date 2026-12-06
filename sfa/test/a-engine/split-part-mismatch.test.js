// DECISION 6 and its limit: when more than one file carries one settlement, a part that does not add up to its own stated total keeps its own
// verdict and its own reason. It is not absorbed into "held, not called wrong": that would hide a real defect and take the file out of the
// unreliable list. The other part is held. Neither sentence bleeds into the other.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runAudit } from '../../src/engine.js';

const HDR = readFileSync(new URL('../b-ingest/corpus/uk-gbp-split-b.tsv', import.meta.url), 'utf8').split('\n')[0].split('\t');
const rowOf = (o) => HDR.map((c) => o[c] ?? '').join('\t');
const tsv = (...rows) => [HDR.join('\t'), ...rows].join('\n') + '\n';
const summary = (total) => rowOf({ 'settlement-id': 'S-77', 'settlement-start-date': '2024-10-01', 'settlement-end-date': '2024-10-15', 'deposit-date': '2024-10-17', 'total-amount': total, currency: 'GBP' });
const line = (order, type, desc, amount) => rowOf({ 'settlement-id': 'S-77', currency: 'GBP', 'transaction-type': 'Order', 'order-id': order, 'shipment-id': 'SH-' + order, 'marketplace-name': 'Amazon.co.uk', 'amount-type': type, 'amount-description': desc, amount, 'posted-date': '2024-10-09', 'posted-date-time': '2024-10-09 14:28:39 UTC', 'order-item-code': 'OIC-' + order, sku: 'SKU-' + order, 'quantity-purchased': '1' });
const SPLIT_SENTENCE = 'More than one file carries part of this settlement, and nothing in the files says they are all of it.';

test('a part that misses its own stated total is called a mismatch and stays out of the held parts', () => {
  const good = tsv(summary('20.00'), line('1', 'ItemPrice', 'Principal', '15.00'), line('1', 'ItemFees', 'Commission', '5.00'));
  // The two files state DIFFERENT totals (20.00 and 12.00): that is the shape where a part's own total is the only evidence there is. The bad part's
// lines add to 7.59 and it states 12.00, so it is a mismatch on its own terms; the good part ties its own 20.00 and is held.
const bad = tsv(summary('12.00'), line('2', 'ItemPrice', 'Principal', '8.00'), line('2', 'ItemFees', 'NewUKSurchargeFee', '-0.41'));
  const r = runAudit({ settlements: [good, bad] });
  const recs = r.health.files.map((f) => f.reconcile[0]);
  assert.equal(recs.length, 2, JSON.stringify(recs));
  assert.equal(recs[0].status, 'split_unverified', JSON.stringify(recs[0]));
  assert.equal(recs[1].status, 'mismatch', JSON.stringify(recs[1]));
  assert.ok(/does NOT add up/.test(r.dataQuality.join(' | ')), r.dataQuality.join(' | '));
  assert.ok(/held: more than one file carries part of it/.test(r.dataQuality.join(' | ')), r.dataQuality.join(' | '));
  assert.equal(r.reliable, false);
  // The finding on the part that does not add up is called unreliable, never merely held; the other part's sentence never reaches it.
  const fromBad = r.findings.filter((f) => (f.refs ?? []).some((x) => x.file === 1));
  assert.ok(fromBad.length > 0, 'no finding from the part that does not add up: this test would prove nothing');
  for (const f of fromBad) {
    assert.equal(f.unreliable, true, `${f.id}: ${JSON.stringify(f.assumptions)}`);
    assert.ok(!(f.assumptions ?? []).some((a) => a.startsWith(SPLIT_SENTENCE)), `${f.id} carries the split sentence`);
  }
});
