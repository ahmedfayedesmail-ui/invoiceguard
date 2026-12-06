// The reversal matcher (refundPool in derive/fee-lines.js). A charge is never its own reversal. SYNTHETIC.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runAudit } from '../../src/engine.js';
import { tsv, run, rep, order } from './redteam/gen.mjs';

const d1 = (r) => r.findings.filter((f) => f.rule === 'D1');
const fees = [...rep(3, 6), ...rep(3.5, 8)]; // truth +0.50 x 8 = 4.00

test('charges only: nothing is netted, the finding states the full 4.00 and no reversal fields', () => {
  const r = runAudit({ settlements: [tsv(run(fees, 'RP1', 0, 1))] });
  const f = d1(r)[0]; assert.equal(f.money, 4); assert.ok(!f.refundLines); assert.equal(f.reversalRows, undefined);
});
test('a positive FBA fee line on a DIFFERENT order item does not net anything', () => {
  const L = run(fees, 'RP2', 0, 1); const stray = order(900, 20, 'RP2', -2.0, 1).filter((x) => x['amount-description'] === 'FBAPerUnitFulfillmentFee'); // amount +2.00, other order
  const r = runAudit({ settlements: [tsv([...L, ...stray])] });
  assert.equal(d1(r)[0].money, 4); assert.ok(!d1(r)[0].refundLines);
});
test('a positive FBA fee line with a different fee description on the same order item does not net anything', () => {
  const L = run(fees, 'RP3', 0, 1); const o = order(7, 8, 'RP3', -2.0, 1).filter((x) => x['amount-description'] === 'FBAPerUnitFulfillmentFee').map((x) => ({ ...x, 'amount-description': 'FBAWeightBasedFee' }));
  const r = runAudit({ settlements: [tsv([...L, ...o])] });
  assert.equal(d1(r)[0].money, 4); assert.ok(!d1(r)[0].refundLines);
});
test('the documented case: a positive line with the SAME order item, SKU and fee description credits that line, and the finding cites it', () => {
  const L = run(fees, 'RP4', 0, 1); const cr = order(10, 11, 'RP4', -0.5, 1).filter((x) => x['amount-description'] === 'FBAPerUnitFulfillmentFee').map((x) => ({ ...x, 'transaction-type': 'Refund' })); // +0.50 on order 10 (a 3.50 line)
  const r = runAudit({ settlements: [tsv([...L, ...cr])] }); const f = d1(r)[0];
  assert.equal(f.refundLines, 1); assert.equal(f.reversalNetted, 0.5); assert.equal(f.money, 3.5); assert.equal(f.reversalRows.length, 1); assert.equal(f.reversalRows[0].kind, 'fee_reversal'); assert.ok(f.refundRows.length >= 1); assert.ok(f.refundRows.every((x) => x.kind === 'refund' && /refund/i.test(x.transactionType) && typeof x.line === 'number')); assert.equal(typeof f.reversalRows[0].amountType, 'string');
});

test('classifyPair: an FBA-prefixed line that is not one of the four fulfilment fee strings is NOT an FBA fee (no D1 series), and it is named as a blind spot', () => {
  const L = run([...rep(3, 6), ...rep(3.5, 8)], 'CP1', 0, 1, 1, { desc: 'FBAStorageFeeSurprise' });
  const r = runAudit({ settlements: [tsv(L)] });
  assert.equal(d1(r).length, 0, 'a storage-style FBA line must not become a per-unit fulfilment fee step');
  assert.ok(r.health.blindSpots.some((t) => /14 fee lines with 1 amount description/.test(t)), 'it is named as not checked, without the raw file text');
  assert.ok(!JSON.stringify(r.health.blindSpots).includes('Surprise'));
});
test('classifyPair: the observed fulfilment strings still classify, case-insensitively', () => {
  const L = run([...rep(3, 6), ...rep(3.5, 8)], 'CP2', 0, 1, 1, { desc: 'fbaperunitfulfillmentfee' });
  assert.equal(d1(runAudit({ settlements: [tsv(L)] })).length, 1);
});

test('a positive same-key FBA fee line of ANY transaction type credits the charge (decision pending with Main: red team F4b expects Adjustment credits to net; the corpus has only Refund-type credits, 236 of 236)', () => {
  const L = run(fees, 'RP7', 0, 1); const cr = order(10, 11, 'RP7', -0.5, 1).filter((x) => x['amount-description'] === 'FBAPerUnitFulfillmentFee').map((x) => ({ ...x, 'transaction-type': 'Adjustment' }));
  const f = d1(runAudit({ settlements: [tsv([...L, ...cr])] }))[0];
  assert.equal(f.money, 3.5); assert.equal(f.refundLines, 1);
});
test('pair: a charge and its full reversal present together is netted once: the reversed amount is not claimed again (the series finding remains for the other lines)', () => {
  const L = run([...rep(3, 6), ...rep(3.5, 8)], 'RP8', 0, 1); const cr = order(10, 11, 'RP8', -0.5, 1).filter((x) => x['amount-description'] === 'FBAPerUnitFulfillmentFee').map((x) => ({ ...x, 'transaction-type': 'Refund' }));
  const f = d1(runAudit({ settlements: [tsv([...L, ...cr])] }))[0];
  assert.equal(f.money, 3.5, 'the reversed 0.50 is not claimed twice'); assert.equal(f.reversalNetted, 0.5);
});

test('an unrecognised fee description never vanishes: D7 lists its lines with count and signed amount, as a listing, in no claimable total, with no blame wording', () => {
  const r = runAudit({ settlements: [tsv(run([...rep(3, 6), ...rep(3.5, 8)], 'HOS', 0, 1, 1, { desc: 'Totally Unknown Fee Name' }))] });
  assert.equal(d1(r).length, 0);
  const f = r.findings.find((x) => x.rule === 'D7'); assert.ok(f, 'D7 lists the lines');
  assert.match(f.title, /^14 lines /); assert.equal(f.netAmount, -46); assert.equal(f.claimState, 'listing_only'); assert.equal(f.money, null);
  assert.equal(r.totals.byCurrency.EUR?.claimable, undefined);
  assert.ok(!/you (did|made|should)|your fault|wrong|mistake/i.test(JSON.stringify([f.title, f.formula, f.reasons])));
});

test('a fee line that stops and an unrecognised description that starts for the same SKU is reported as a timing fact, and is not treated as that fee', () => {
  const a = run(rep(3, 8), 'RN1', 0, 1); const b = run(rep(3, 8), 'RN1', 20, 10, 1, { desc: 'FBAPerUnitFulfillmentFeeRenamed' });
  const r = runAudit({ settlements: [tsv([...a, ...b])] });
  assert.ok(r.dataQuality.some((t) => /fee line "FBAPerUnitFulfillmentFee" last appears on .* and "FBAPerUnitFulfillmentFeeRenamed" first appears on .*not one we recognise/.test(t)));
  assert.equal(d1(r).length, 0);
});

test('D7 has two reasons: a description outside our list (our gap) and a known line type no check covers (coverage gap); neither blames the seller', () => {
  const unk = runAudit({ settlements: [tsv(run([...rep(3, 6), ...rep(3.5, 8)], 'R1', 0, 1, 1, { desc: 'Totally Unknown Fee Name' }))] }).findings.find((f) => f.rule === 'D7');
  assert.equal(unk.listingKind, 'not_in_list'); assert.match(unk.reasons[0].text, /not one of the line types we know\. That is a gap in our list/);
  const L = run([...rep(3, 6), ...rep(3.5, 8)], 'R2', 0, 1); const adj = { ...order(900, 20, 'R2', 1.25, 1)[1], 'amount-type': 'other-transaction', 'amount-description': 'Adjustment', 'order-id': '', 'order-item-code': '', sku: '' };
  const known = runAudit({ settlements: [tsv([...L, adj])] }).findings.find((f) => f.rule === 'D7' && /Adjustment/.test(f.title));
  assert.ok(known, 'the known-but-unaudited line is listed'); assert.equal(known.listingKind, 'known_not_audited'); assert.match(known.reasons[0].text, /line type we know\. No check in this version covers it/);
  for (const f of [unk, known]) assert.ok(!/you (did|made|should)|your fault|wrong|mistake/i.test(f.reasons[0].text));
});

test('a positive FBA fee line with NO order-id cannot be linked: the finding keeps its figure, is held for review with HELD_UNLINKED_REVERSAL, and cites the unlinked line', () => {
  const L = run(fees, 'RP5', 0, 1); const cr = order(10, 11, 'RP5', -0.5, 1).filter((x) => x['amount-description'] === 'FBAPerUnitFulfillmentFee').map((x) => ({ ...x, 'transaction-type': 'Refund', 'order-id': '' }));
  const f = d1(runAudit({ settlements: [tsv([...L, ...cr])] }))[0];
  assert.equal(f.money, 4); assert.equal(f.claimState, 'needs_review'); assert.ok(f.reasons.some((x) => x.code === 'HELD_UNLINKED_REVERSAL'));
  assert.equal(f.unlinkedReversals.count, 1); assert.equal(f.unlinkedReversals.amount, 0.5);
  const clean = d1(runAudit({ settlements: [tsv(L)] }))[0]; assert.deepEqual(clean.reasons.map((x) => x.code), ['HELD_NO_ROUTE'], 'a store with no verified route: that is the only hold'); assert.equal(clean.unlinkedReversals, undefined);
});
test('O-1: a reversal larger than the line excess: the sentence states the amount actually deducted, not the reversal total', () => {
  const L = run(fees, 'RP5', 0, 1); const cr = order(10, 11, 'RP5', -3.5, 1).filter((x) => x['amount-description'] === 'FBAPerUnitFulfillmentFee').map((x) => ({ ...x, 'transaction-type': 'Refund' })); // +3.50 credit on a line whose excess is 0.50
  const f = d1(runAudit({ settlements: [tsv([...L, ...cr])] }))[0];
  assert.equal(f.reversalAmount, 3.5); assert.equal(f.reversalNetted, 0.5); assert.equal(f.money, 3.5); assert.equal(f.grossMoney, 4);
  assert.ok(/was deducted from the excess \(before deduction: 4\.00 EUR\)/.test(f.formula) && /0\.50 EUR was deducted/.test(f.formula), f.formula);
  assert.ok(/3\.50 EUR/.test(f.formula) && !/3\.50 EUR was deducted/.test(f.formula), f.formula);
});
