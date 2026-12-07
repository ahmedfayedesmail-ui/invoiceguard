// Charged against agreed: the one place a figure the seller was charged sits next to a figure that was agreed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseSettlement } from '../../../src/ingest/index.js';
import { agreedRateFindings, runFinancePipeline } from '../../../src/process/finance/index.js';

const COLS = ['settlement-id', 'settlement-start-date', 'settlement-end-date', 'deposit-date', 'total-amount', 'currency', 'transaction-type', 'order-id', 'merchant-order-id', 'adjustment-id', 'shipment-id', 'marketplace-name', 'amount-type', 'amount-description', 'amount', 'fulfillment-id', 'posted-date', 'posted-date-time', 'order-item-code', 'merchant-order-item-id', 'merchant-adjustment-item-id', 'sku', 'quantity-purchased', 'promotion-id'];
const PREVIEW_HEAD = ['sku', 'fnsku', 'asin', 'amazon-store', 'your-price', 'longest-side', 'median-side', 'shortest-side', 'unit-of-dimension', 'item-package-weight', 'unit-of-weight', 'currency', 'estimated-referral-fee-per-unit', 'product-size-weight-band', 'expected-domestic-fulfilment-fee-per-unit', 'has-local-inventory'];

function settlement(unitFee, units) {
  const summary = { 'settlement-id': 'SET-A', 'settlement-start-date': '2026-09-01', 'settlement-end-date': '2026-09-14', 'deposit-date': '2026-09-15', 'total-amount': (unitFee * units / 100).toFixed(2), currency: 'EUR' };
  const lines = [
    { 'transaction-type': 'Order', 'amount-type': 'ItemPrice', 'amount-description': 'Principal', amount: '10.00', 'quantity-purchased': String(units) },
    { 'transaction-type': 'Order', 'amount-type': 'ItemFees', 'amount-description': 'FBAPerUnitFulfillmentFee', amount: '-' + (unitFee * units / 100).toFixed(2), 'quantity-purchased': String(units) }
  ].map((l) => Object.assign({ 'settlement-id': 'SET-A', currency: 'EUR', 'marketplace-name': 'Amazon.es (SYNTHETIC)', 'fulfillment-id': 'AFN', 'posted-date': '2026-09-02', 'order-id': 'SYN-ORDER-1', 'order-item-code': 'OIC-1', sku: 'SYN-SKU-001' }, l));
  return [COLS.join('\t'), COLS.map((k) => summary[k] === undefined ? '' : summary[k]).join('\t'), ...lines.map((r) => COLS.map((k) => r[k] === undefined ? '' : r[k]).join('\t'))].join('\n') + '\n';
}
function preview(expectedMinor) {
  const row = { sku: 'SYN-SKU-001', 'amazon-store': 'Amazon.es', 'your-price': '10.00', currency: 'EUR', 'estimated-referral-fee-per-unit': '1.50', 'expected-domestic-fulfilment-fee-per-unit': (expectedMinor / 100).toFixed(2) };
  return [PREVIEW_HEAD.join('\t'), PREVIEW_HEAD.map((k) => row[k] === undefined ? '' : row[k]).join('\t')].join('\n') + '\n';
}

test('A01 a fee charged above the agreed fee is a finding with the units, both rates and the money over', () => {
  const parsed = parseSettlement(settlement(441, 3), { fileName: 'a.txt' });
  const r = agreedRateFindings({ parsed: parsed, feePreviewText: preview(428) });
  assert.equal(r.findings.length, 1, JSON.stringify(r.notEstablished));
  const f = r.findings[0];
  assert.equal(f.code, 'CHARGED_ABOVE_AGREED');
  assert.equal(f.subject.sku, 'SYN-SKU-001');
  assert.equal(f.subject.units, 3);
  assert.equal(f.subject.agreedPerUnitMinor, 428);
  assert.equal(f.subject.chargedPerUnitMinor, 441);
  assert.equal(f.differenceMinor, (441 - 428) * 3);
  assert.match(f.message, /4\.41/);
  assert.match(f.message, /4\.28/);
});

test('A02 a fee charged at the agreed rate is not a finding', () => {
  const parsed = parseSettlement(settlement(428, 4), { fileName: 'a.txt' });
  const r = agreedRateFindings({ parsed: parsed, feePreviewText: preview(428) });
  assert.equal(r.findings.length, 0);
  assert.equal(r.skus.length, 1);
  assert.equal(r.skus[0].overMinor, 0);
});

test('A03 no agreed fee in the source is an abstention in words, never a zero', () => {
  const text = settlement(441, 3);
  const none = runFinancePipeline({ kind: 'settlement', text: text, origin: 'synthetic', fileName: 'a.txt', agreement: {} });
  assert.equal(none.findings.filter((f) => f.code === 'CHARGED_ABOVE_AGREED').length, 0);
  assert.ok(none.notEstablished.some((s) => s.indexOf('no agreed fee is in this source') !== -1), JSON.stringify(none.notEstablished));
  const withPreview = runFinancePipeline({ kind: 'settlement', text: text, origin: 'synthetic', fileName: 'a.txt', agreement: { feePreviewText: preview(428) } });
  const f = withPreview.findings.filter((x) => x.code === 'CHARGED_ABOVE_AGREED');
  assert.equal(f.length, 1);
  assert.equal(f[0].source, 'agreed');
  assert.equal(withPreview.status, 'findings');
});
