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
  assert.equal(r.totals.byCurrency.EUR.needsReview.minor, 400); assert.equal(r.totals.byCurrency.GBP.needsReview.minor, 400); // neither store has a verified route
});
test('D6: the same SKU surcharged in two currencies gives one finding per currency, never one sum under the first currency', () => {
  const mk = (cur, m, sid, n0) => { const L = []; for (let i = 0; i < 5; i++) { const o = order(n0 + i, 5 + i, 'SAME', 3.0, 1); const fee = o[1]; L.push(...o, { ...fee, 'amount-description': 'FuelSurcharge', amount: '-0.50' }); } return tsv(L, { sid, cur, mk: m }); };
  const r = two(mk, { surcharge: { descPattern: 'Surcharge', ratePct: 5, startDate: '2026-10-01', source: 'synthetic test' } });
  const d6 = r.findings.filter((f) => f.rule === 'D6');
  assert.equal(d6.length, 2, JSON.stringify(r.health.rulesNotRun) + JSON.stringify(d6.map((f) => f.id)));
  assert.deepEqual(d6.map((f) => f.currency).sort(), ['EUR', 'GBP']);
  const [a, b] = d6; assert.equal(a.money, b.money); assert.equal(a.orders, 5); assert.notEqual(a.id, b.id);
  for (const f of d6) { assert.equal(f.basisRows.length, 5); assert.equal(f.basisRowsTotal, 5); assert.ok(f.basisRows.every((x) => typeof x.line === 'number' && typeof x.file === 'number' && x.amount < 0)); }
});
test('D8: identical lines in two currencies are counted per currency, never together', () => {
  const mk = (cur, m, sid, n0) => { const o = order(n0, 5, 'DUP', 3.0, 1); return tsv([...o, o[1]], { sid, cur, mk: m }); };
  const r = two(mk); const d8 = r.findings.filter((f) => f.rule === 'D8');
  assert.equal(d8.length, 2); assert.deepEqual(d8.map((f) => f.currency).sort(), ['EUR', 'GBP']); for (const f of d8) assert.equal(f.extraMoney, 3);
});
test('D7: unrecognised lines in two currencies are listed per currency', () => {
  const mk = (cur, m, sid, n0) => tsv(run(fees, 'U' + n0, n0, 1, 1, { desc: 'Totally Unknown Fee Name' }), { sid, cur, mk: m });
  const r = two(mk); const d7 = r.findings.filter((f) => f.rule === 'D7' && /description 1/.test(f.title));
  assert.equal(d7.length, 2); assert.deepEqual(d7.map((f) => f.currency).sort(), ['EUR', 'GBP']); for (const f of d7) { assert.equal(f.netAmount, -46); assert.equal(f.lineCount, 14); assert.equal(typeof f.linesWithoutOrderOrSku, 'number'); assert.equal(f.descriptionLabel, 'description 1'); assert.equal(typeof f.amountTypeLabel, 'string'); assert.ok(f.confidenceCode); }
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
  assert.ok(f); assert.equal(f.netAmount, -3); assert.match(f.title, /^1 line /); assert.equal(f.claimState, 'listing_only'); assert.equal(f.listingKind, 'known_line_not_checkable');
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

// D3 and D9 read the same per-SKU Fee Preview row as D4. A row is for one marketplace: units from another marketplace never feed its estimate.
import { generate } from '../../gen/generate.js';
const PACK = { id: 'syn-pack', label: 'SYNTHETIC test pack, not Amazon values', source: 'synthetic test fixture', reviewedOn: '2026-11-01', expiresOn: '2027-01-01', currency: 'EUR', marketplacePattern: 'amazon\\.',
  tiers: [{ name: 'SYN Small', maxLongestCm: 30, maxMedianCm: 20, maxShortestCm: 10, maxWeightKg: 0.6, fee: 2.5 }, { name: 'SYN Standard', maxLongestCm: 60, maxMedianCm: 40, maxShortestCm: 30, maxWeightKg: 2, fee: 3.5 }, { name: 'SYN Large', maxLongestCm: 120, maxMedianCm: 60, maxShortestCm: 60, maxWeightKg: 20, fee: 6 }] };
const gen2 = () => generate({ seed: 11, refundRate: 0, faults: [{ kind: 'dim_inflate', sku: 'SYN-SKU-002', factor: 2 }] });
const toDe = (t) => { const L = t.split('\n'); const h = L[0].split('\t'); const [mi, oi, si] = ['marketplace-name', 'order-id', 'settlement-id'].map((k) => h.indexOf(k)); return L.map((l, i) => { if (i < 1 || !l) return l; const c = l.split('\t'); if (c[mi]) c[mi] = 'Amazon.de (SYNTHETIC)'; if (oi >= 0 && c[oi]) c[oi] = 'D' + c[oi]; if (si >= 0 && c[si]) c[si] = 'D' + c[si]; return c.join('\t'); }).join('\n'); };
test('D9: the tier estimate uses only the units of the marketplace the Fee Preview row is for', () => {
  const g = gen2(); const one = runAudit({ settlements: g.files, feePreview: g.feePreview, declared: g.declared, rulePack: PACK }).findings.find((f) => f.rule === 'D9');
  const two = runAudit({ settlements: [...g.files, ...g.files.map(toDe)], feePreview: g.feePreview, declared: g.declared, rulePack: PACK }).findings.find((f) => f.rule === 'D9');
  assert.ok(one && two, 'both runs produce a D9 estimate'); assert.equal(two.units, one.units, 'Amazon.de units are not added to an Amazon.es row'); assert.equal(two.extraMoney, one.extraMoney);
  assert.match(two.marketplace, /amazon\.es/i);
});
test('D3: the finding names the marketplace of the Fee Preview row its figures come from', () => {
  const g = gen2(); const r = runAudit({ settlements: g.files, feePreview: g.feePreview, declared: g.declared }); const f = r.findings.find((x) => x.rule === 'D3');
  assert.ok(f); assert.match(f.marketplace, /amazon/i); assert.match(f.formula, /Fee Preview row for Amazon/);
});
test('D9 carries the citation of the pack it used: packId, source URLs, dates, and the period end with its source', () => {
  const g = gen2(); const pk = { ...(typeof PACK === 'string' ? JSON.parse(PACK) : PACK), id: 'cite/x', sourceUrls: ['https://example.test/rate-card.pdf'], publishedOn: '2026-10-14', accessedOn: '2026-11-29', periodEndDate: '2027-01-14', periodEndSource: 'ours' };
  const f = runAudit({ settlements: g.files, feePreview: g.feePreview, declared: g.declared, rulePack: JSON.stringify(pk) }).findings.find((x) => x.rule === 'D9');
  assert.ok(f); assert.equal(f.packId, 'cite/x');
  assert.deepEqual(f.packCitation.sourceUrls, ['https://example.test/rate-card.pdf']);
  assert.equal(f.packCitation.publishedOn, '2026-10-14'); assert.equal(f.packCitation.accessedOn, '2026-11-29');
  assert.equal(f.packCitation.periodEndDate, '2027-01-14'); assert.equal(f.packCitation.periodEndSource, 'ours');
  assert.equal(f.claimable, false);
});
test('D9: a SKU whose Fee Preview tier and measured tier are the same gets no tier finding and no "not flagged" note', () => {
  const g = generate({ seed: 11, refundRate: 0, faults: [] }); const r = runAudit({ settlements: g.files, feePreview: g.feePreview, declared: g.declared, rulePack: PACK });
  assert.equal(r.findings.filter((f) => f.rule === 'D9').length, 0);
  assert.equal((r.explained || []).filter((e) => e.rule === 'D9').length, 0, JSON.stringify((r.explained || []).filter((e) => e.rule === 'D9')));
});
test('D9: a tier estimate is estimate-only: never claimable, with the estimate reason', () => {
  const g = gen2(); const f = runAudit({ settlements: g.files, feePreview: g.feePreview, declared: g.declared, rulePack: PACK }).findings.find((x) => x.rule === 'D9');
  assert.ok(f); assert.equal(f.claimState, 'estimate_only'); assert.equal(f.claimable, false); assert.ok(f.reasons.some((r) => r.code === 'ESTIMATE_ONLY'));
});
test('Fee Preview with none of the settlement SKUs says so in plain words, not "N of N"', () => {
  const g = gen2(); const other = g.feePreview.split('\n').map((l, i) => (i === 0 || !l ? l : 'OTHER-' + l)).join('\n');
  const r = runAudit({ settlements: g.files, feePreview: other, declared: g.declared, rulePack: PACK });
  assert.ok(r.health.dataQuality.some((t) => /^None of the \d+ SKUs/.test(t)), JSON.stringify(r.health.dataQuality));
});
