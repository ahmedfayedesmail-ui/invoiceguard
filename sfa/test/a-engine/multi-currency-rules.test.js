// Defect class: a finding or total that adds money across two currencies or two marketplaces. One deliberate two-marketplace, two-currency case per rule. SYNTHETIC.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runAudit } from '../../src/engine.js';
import { tsv, run, rep, order } from './redteam/gen.mjs';

const fees = [...rep(3, 6), ...rep(3.5, 8)];
const two = (mkFile, extra = {}) => runAudit({ settlements: [mkFile('EUR', 'Amazon.es', '9001', 0), mkFile('GBP', 'Amazon.co.uk', '9002', 300)], ...extra });

test('D1: the same SKU in two marketplaces and currencies gives one finding per marketplace, each in its own currency, with its own money', () => {
  const r = two((cur, m, sid, n0) => tsv(run(fees, 'SAME', n0, 1), { sid, cur, mk: m }));
  const d1 = r.findings.filter((f) => f.rule === 'D1'); assert.equal(d1.length, 2);
  assert.deepEqual(d1.map((f) => f.currency).sort(), ['EUR', 'GBP']); for (const f of d1) assert.equal(f.money, 4);
  assert.equal(new Set(d1.map((f) => f.id)).size, 2);
  assert.equal(r.totals.byCurrency.EUR.claimable.minor, 400); assert.equal(r.totals.byCurrency.GBP.claimable.minor, 400);
});
test('D6: the same SKU surcharged in two currencies gives one finding per currency, never one sum under the first currency', () => {
  const mk = (cur, m, sid, n0) => { const L = []; for (let i = 0; i < 5; i++) { const o = order(n0 + i, 5 + i, 'SAME', 3.0, 1); const fee = o[1]; L.push(...o, { ...fee, 'amount-description': 'FuelSurcharge', amount: '-0.50' }); } return tsv(L, { sid, cur, mk: m }); };
  const r = two(mk, { surcharge: { descPattern: 'Surcharge', ratePct: 5, startDate: '2026-10-01', source: 'synthetic test' } });
  const d6 = r.findings.filter((f) => f.rule === 'D6');
  assert.equal(d6.length, 2, JSON.stringify(r.health.rulesNotRun) + JSON.stringify(d6.map((f) => f.id)));
  assert.deepEqual(d6.map((f) => f.currency).sort(), ['EUR', 'GBP']);
  const [a, b] = d6; assert.equal(a.money, b.money); assert.equal(a.orders, 5); assert.notEqual(a.id, b.id);
});
test('D8: identical lines in two currencies are counted per currency, never together', () => {
  const mk = (cur, m, sid, n0) => { const o = order(n0, 5, 'DUP', 3.0, 1); return tsv([...o, o[1]], { sid, cur, mk: m }); };
  const r = two(mk); const d8 = r.findings.filter((f) => f.rule === 'D8');
  assert.equal(d8.length, 2); assert.deepEqual(d8.map((f) => f.currency).sort(), ['EUR', 'GBP']); for (const f of d8) assert.equal(f.extraMoney, 3);
});
test('D7: unrecognised lines in two currencies are listed per currency', () => {
  const mk = (cur, m, sid, n0) => tsv(run(fees, 'U' + n0, n0, 1, 1, { desc: 'Totally Unknown Fee Name' }), { sid, cur, mk: m });
  const r = two(mk); const d7 = r.findings.filter((f) => f.rule === 'D7' && /Unknown/.test(f.title));
  assert.equal(d7.length, 2); assert.deepEqual(d7.map((f) => f.currency).sort(), ['EUR', 'GBP']); for (const f of d7) assert.equal(f.netAmount, -46);
});
test('totals never add across currencies and every finding carries exactly one currency', () => {
  const r = two((cur, m, sid, n0) => tsv(run(fees, 'T' + n0, n0, 1), { sid, cur, mk: m }));
  assert.deepEqual(Object.keys(r.totals.byCurrency).sort(), ['EUR', 'GBP']);
  for (const f of r.findings) assert.ok(typeof f.currency === 'string' && f.currency.length === 3, f.id);
});
test('finding ids are unique in every golden case', async () => {
  const { cases } = await import('../integration/golden-cases.js');
  for (const c of cases()) { const ids = runAudit(c.input ?? { settlements: c.texts }).findings.map((f) => f.id); assert.equal(new Set(ids).size, ids.length, c.name); }
});
test('D5: a rate history is per marketplace: two marketplaces at different rates for one SKU are not read as a rate step', () => {
  const mk = (cur, m, sid, n0, rate, d0) => { const L = []; for (let i = 0; i < 12; i++) { const o = order(n0 + i, d0 + i, 'RS', 3.0, 1); L.push(o[0], { ...o[0], 'amount-type': 'ItemFees', 'amount-description': 'Commission', amount: (-20 * rate / 100).toFixed(2) }); } return tsv(L, { sid, cur, mk: m }); };
  const r = runAudit({ settlements: [mk('EUR', 'Amazon.es', '9001', 0, 8, 1), mk('EUR', 'Amazon.de', '9002', 300, 15, 14)] });
  assert.equal(r.findings.filter((f) => f.rule === 'D5').length, 0, 'no rate step: each marketplace is flat');
  assert.ok(!r.coverage.perRule.find((x) => x.rule === 'D5').flagged);
});
test('D6: with more than one marketplace in the files the output says the same rate was applied to all of them and names them', () => {
  const mk = (cur, m, sid, n0) => { const L = []; for (let i = 0; i < 5; i++) { const o = order(n0 + i, 5 + i, 'SAME', 3.0, 1); L.push(...o, { ...o[1], 'amount-description': 'FuelSurcharge', amount: '-0.50' }); } return tsv(L, { sid, cur, mk: m }); };
  const r = runAudit({ settlements: [mk('EUR', 'Amazon.es', '9001', 0), mk('EUR', 'Amazon.de', '9002', 300)], surcharge: { descPattern: 'Surcharge', ratePct: 5, startDate: '2026-10-01', source: 'synthetic test' } });
  assert.ok(r.dataQuality.some((t) => /applied to every marketplace in the files: Amazon\.es, Amazon\.de/.test(t) || /applied to every marketplace in the files: Amazon\.de, Amazon\.es/.test(t)), JSON.stringify(r.dataQuality));
  const one = runAudit({ settlements: [mk('EUR', 'Amazon.es', '9001', 0)], surcharge: { descPattern: 'Surcharge', ratePct: 5, startDate: '2026-10-01', source: 'synthetic test' } });
  assert.ok(!one.dataQuality.some((t) => /applied to every marketplace/.test(t)));
});
test('D4: a Fee Preview row for one marketplace is never compared with settlement lines of another (same SKU, same currency)', () => {
  const mk = (cur, m, sid, n0) => tsv(run(fees, 'SAME', n0, 1), { sid, cur, mk: m });
  const prev = ['sku\tamazon-store\tcurrency\texpected-fulfillment-fee-per-unit', 'SAME\tAmazon.de\tEUR\t3.00'].join('\n') + '\n';
  const r = runAudit({ settlements: [mk('EUR', 'Amazon.es', '9001', 0), mk('EUR', 'Amazon.de', '9002', 300)], feePreview: prev });
  const d4 = r.findings.filter((f) => f.rule === 'D4');
  assert.deepEqual(d4.map((f) => f.marketplace), ['Amazon.de'], 'only the marketplace the preview row is for');
  assert.ok(r.unchecked.some((u) => u.rule === 'D4' && /for Amazon\.de, but these settlement lines are for Amazon\.es/.test(u.reason)));
});

// No silent loss: a fee line a per-SKU rule cannot use must leave its amount and count visible, as a listing and never a claim.
const lose = (pick) => { const L = run([...rep(3, 6), ...rep(3.5, 8)], 'NS', 0, 1); return runAudit({ settlements: [tsv(L.map((x) => (x['amount-description'] === 'FBAPerUnitFulfillmentFee' && x['order-item-code'] === '3' ? pick(x) : x)).filter((x) => !(x['amount-description'] === 'Principal' && x['order-item-code'] === '3' && pick.dropPrincipal)))] }); };
const listed = (r, re) => r.findings.find((f) => f.rule === 'D7' && re.test(f.title));
test('a fee line with no SKU is listed with its amount and count, not claimable, and the note carries the amount', () => {
  const r = lose((x) => ({ ...x, sku: '' })); const f = listed(r, /with no SKU/);
  assert.ok(f); assert.equal(f.netAmount, -3); assert.match(f.title, /^1 line\(s\)/); assert.equal(f.claimState, 'listing_only'); assert.equal(f.listingKind, 'known_line_not_checkable');
  assert.ok(r.blindSpots.some((t) => /no SKU.*-3\.00 EUR.*listed with their amount/.test(t)));
});
test('a fee line with no quantity anywhere is listed with its amount', () => {
  const pick = (x) => ({ ...x, 'quantity-purchased': '' }); pick.dropPrincipal = true;
  const r = lose(pick); const f = listed(r, /with no quantity/); assert.ok(f, JSON.stringify(r.blindSpots)); assert.equal(f.netAmount, -3);
});
test('a fee line with no usable date is listed with its amount', () => {
  const r = lose((x) => ({ ...x, 'posted-date': '', 'posted-date-time': '' })); const f = listed(r, /with no usable date/);
  assert.ok(f, JSON.stringify(r.blindSpots)); assert.equal(f.netAmount, -3);
});
