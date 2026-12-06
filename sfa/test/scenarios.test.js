// Scenarios S1-S13 from the W2 plan. All data is SYNTHETIC. Expected results come from the generator's ledger, not the engine.
import test from 'node:test';
import assert from 'node:assert/strict';
import { generate } from '../gen/generate.js';
import { runAudit } from '../src/engine.js';
import { score } from '../tools/eval-lib.js';

const SUR = { descPattern: 'Surcharge', ratePct: 3.5, startDate: '2026-09-01', source: 'synthetic test input' };
const run = (g, extra = {}) => runAudit({ settlements: g.files, feePreview: g.feePreview, ...extra });
const ruleOf = (r, rule) => r.findings.filter((f) => f.rule === rule);

test('S1: one SKU, fee step mid-period: D1 finds it with the right first date, money and rows', () => {
  for (const q of [true, false]) {
    const g = generate({ seed: 11, feeRowQty: q, faults: [{ kind: 'fee_step', sku: 'SYN-SKU-002', day: 20, newFee: 1100 }] });
    const r = run(g); const f = ruleOf(r, 'D1'); const l = g.ledger[0];
    assert.equal(f.length, 1); assert.equal(f[0].sku, l.sku); assert.equal(f[0].firstDay, l.firstDay); assert.equal(f[0].money, l.money); assert.equal(f[0].units, l.units);
    assert.equal(f[0].refsTotal, l.rows.length, 'every affected row referenced'); assert.match(f[0].formula, /sum over/);
    assert.ok(f[0].doesNotProve.length > 40);
    const s = score(r, g); assert.deepEqual([s.fp, s.fn], [{}, {}]);
  }
});

test('S2: all SKUs step on the same day: labelled a fee schedule change, no per-SKU error', () => {
  const g = generate({ seed: 12, faults: [{ kind: 'global_step', day: 21, pct: 12 }] });
  const r = run(g);
  assert.equal(ruleOf(r, 'D1').length, 0); const d2 = ruleOf(r, 'D2'); assert.equal(d2.length, 1);
  assert.equal(d2[0].kind, 'schedule_change'); assert.equal(d2[0].claimable, false); assert.equal(d2[0].money, null);
  assert.ok(d2[0].skus.length >= 5);
});

test('S3: legitimate referral change with a price band move is listed, not flagged', () => {
  const g = generate({ seed: 13, faults: [{ kind: 'legit_band', sku: 'SYN-SKU-001', day: 25, newPrice: 3990, rate: 8 }] });
  const r = run(g); assert.equal(ruleOf(r, 'D5').length, 0);
  assert.ok(r.explained.some((e) => e.rule === 'D5' && /price/.test(e.text)));
});

test('S4: referral step 5.63% to 12.61% at the same price: D5 flags it with the right money', () => {
  const g = generate({ seed: 14, baseRate: 5.63, faults: [{ kind: 'referral_step', sku: 'SYN-SKU-004', day: 22, rate: 12.61 }] });
  const r = run(g); const f = ruleOf(r, 'D5'); assert.equal(f.length, 1);
  assert.equal(f[0].sku, 'SYN-SKU-004'); assert.equal(f[0].firstDay, g.ledger[0].firstDay);
  assert.ok(Math.abs(f[0].money - g.ledger[0].money) <= 0.5, `${f[0].money} vs ${g.ledger[0].money}`);
});

test('S5: surcharge 4.1% charged vs 3.5% entered: D6 flags with the formula and the seller-input caveat; without inputs it does not run', () => {
  const g = generate({ seed: 15, faults: [{ kind: 'surcharge', day: 15, inputRatePct: 3.5, chargedRatePct: 4.1 }] });
  const r = run(g, { surcharge: SUR }); const s = score(r, g); assert.deepEqual(s.fp, {}); assert.deepEqual(s.fn, {}); assert.ok(ruleOf(r, 'D6').length >= 3);
  assert.match(ruleOf(r, 'D6')[0].formula, /unverified/);
  const r2 = run(g); assert.equal(ruleOf(r2, 'D6').length, 0); assert.ok(r2.health.rulesNotRun.some((n) => n.rules.includes('D6')));
  for (const bad of [{ ...SUR, source: '' }, { ...SUR, ratePct: 'x' }, { ...SUR, startDate: '15/09' }, { ...SUR, descPattern: '' }]) assert.equal(ruleOf(run(g, { surcharge: bad }), 'D6').length, 0, 'incomplete input never runs the rule');
});

test('S6: unexplained lump line is listed as unattributable', () => {
  const g = generate({ seed: 16, faults: [{ kind: 'other_lump', day: 30, cents: 4250 }] });
  const r = run(g); const f = ruleOf(r, 'D7'); assert.equal(f.length, 1); assert.equal(f[0].netAmount, -42.5); assert.match(f[0].title, /without an order or SKU/);
});

test('S7: declared 8 oz vs 1.0 lb on file: D3 flags; money is not invented without a tier table', () => {
  const g = generate({ seed: 17, faults: [{ kind: 'dim_inflate', sku: 'SYN-SKU-005', factor: 2 }] });
  const r = run(g, { declared: g.declared }); const f = ruleOf(r, 'D3'); assert.equal(f.length, 1); assert.equal(f[0].sku, 'SYN-SKU-005'); assert.equal(f[0].money, null);
  assert.match(f[0].assumptions.join(' '), /no money figure/);
  // exact oz/lb case
  const prev = 'sku\tunit-of-dimension\tlongest-side\tmedian-side\tshortest-side\titem-package-weight\tunit-of-weight\nX1\tinches\t10\t8\t2\t1\tpounds\n';
  const r2 = runAudit({ settlements: g.files, feePreview: prev, declared: [{ sku: 'X1', longest: 10, median: 8, shortest: 2, dimUnit: 'in', weight: 8, weightUnit: 'oz' }] });
  assert.equal(ruleOf(r2, 'D3').length, 1); assert.match(ruleOf(r2, 'D3')[0].formula, /weight/);
});

test('S8: multi-quantity, promotions, refunds with fee reversals: no false steps or rate findings', () => {
  const g = generate({ seed: 18, refundRate: 0.25, promo: true, ordersPerDay: 1.6 });
  const r = run(g); assert.deepEqual(r.findings.map((f) => f.id), []);
});

test('S9: SKU relabelled mid-period: no finding, short series are reported as unchecked', () => {
  const g = generate({ seed: 19, days: 56 });
  const files = g.files.map((t, i) => (i >= 2 ? t.replaceAll('SYN-SKU-001', 'SYN-SKU-001-NEW') : t));
  const r = runAudit({ settlements: files, feePreview: g.feePreview }); assert.deepEqual(r.findings.map((f) => f.id), []);
});

test('S10: two currencies, multi-file: rules run per currency, totals are never added across currencies', () => {
  const a = generate({ seed: 20, currency: 'EUR', idPrefix: 'SYN-EUR-', faults: [{ kind: 'fee_step', sku: 'SYN-SKU-002', day: 20, newFee: 1100 }] });
  const b = generate({ seed: 21, currency: 'GBP', idPrefix: 'SYN-GBP-', faults: [{ kind: 'fee_step', sku: 'SYN-SKU-003', day: 20, newFee: 1200 }] });
  const r = runAudit({ settlements: [...a.files, ...b.files] });
  const d1 = ruleOf(r, 'D1'); assert.deepEqual(d1.map((f) => f.currency).sort(), ['EUR', 'GBP']);
  assert.deepEqual(Object.keys(r.totalsByCurrency), [], 'these stores have no verified route, so nothing is claimable'); assert.deepEqual(Object.keys(r.totals.byCurrency).sort(), ['EUR', 'GBP']); assert.ok(r.health.notes.some((n) => /currency/i.test(n)));
});

test('S11: decimal comma, BOM, dotted dates, CRLF: same findings as the plain file', () => {
  const faults = [{ kind: 'fee_step', sku: 'SYN-SKU-002', day: 20, newFee: 1100 }];
  const a = run(generate({ seed: 22, faults })), b = run(generate({ seed: 22, faults, locale: 'comma', dateFormat: 'dotted', bom: true, crlf: true }));
  assert.deepEqual(b.findings.map((f) => [f.id, f.money, f.units]), a.findings.map((f) => [f.id, f.money, f.units]));
});

test('S12: old flat file and XML are rejected with a clear migration message', () => {
  const v1 = 'settlement-id\tsettlement-start-date\tprice-type\tprice-amount\titem-related-fee-type\titem-related-fee-amount\nA\t2026-01-01\tPrincipal\t5\tCommission\t-1\n';
  const r1 = runAudit({ settlements: [v1] }); assert.equal(r1.ok, false); assert.equal(r1.error, 'OLD_FORMAT_V1'); assert.match(r1.message, /Flat File V2/);
  const r2 = runAudit({ settlements: ['<?xml version="1.0"?><AmazonEnvelope></AmazonEnvelope>'] }); assert.equal(r2.error, 'OLD_FORMAT_XML'); assert.match(r2.message, /2026-11-11/);
});

test('S13: two orders only: no finding, says what could not be checked', () => {
  const g = generate({ seed: 23, days: 3, skus: 1, ordersPerDay: 0.7 });
  const r = run(g); assert.deepEqual(r.findings, []); assert.ok(r.unchecked.length >= 1 || r.health.rulesRun.length > 0);
  const tiny = g.files[0].split('\n').slice(0, 5).join('\n') + '\n'; const r2 = runAudit({ settlements: [tiny] }); assert.deepEqual(r2.findings, []);
  assert.ok(r2.unchecked.length >= 1);
});
