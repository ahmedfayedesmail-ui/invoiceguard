// Synthetic Flat File V2 builder. SYNTHETIC data only.
const COLS = ['settlement-id','settlement-start-date','settlement-end-date','deposit-date','total-amount','currency','transaction-type','order-id','merchant-order-id','adjustment-id','shipment-id','marketplace-name','amount-type','amount-description','amount','fulfillment-id','posted-date','posted-date-time','order-item-code','merchant-order-item-id','merchant-adjustment-item-id','sku','quantity-purchased','promotion-id'];
export function file({ id = '1111111111', total = '', currency = 'EUR', rows = [] } = {}) {
  const head = Object.fromEntries(COLS.map((c) => [c, '']));
  const lines = [COLS.join('\t')];
  const mk = (o) => COLS.map((c) => (o[c] ?? '')).join('\t');
  lines.push(mk({ ...head, 'settlement-id': id, 'settlement-start-date': '2026-01-01 00:00:00 UTC', 'settlement-end-date': '2026-01-15 00:00:00 UTC', 'deposit-date': total === '' ? '' : '2026-01-17 00:00:00 UTC', 'total-amount': total, currency }));
  for (const r of rows) lines.push(mk({ 'settlement-id': id, currency, 'posted-date': '2026-01-05', 'marketplace-name': 'Amazon.de', ...r }));
  return lines.join('\n') + '\n';
}
export const sale = (n, amt, extra = {}) => ({ 'transaction-type': 'Order', 'order-id': `S-${n}`, 'amount-type': 'ItemPrice', 'amount-description': 'Principal', amount: amt, sku: `SKU${n}`, 'quantity-purchased': '1', ...extra });
export const fee = (n, amt, extra = {}) => ({ 'transaction-type': 'Order', 'order-id': `S-${n}`, 'amount-type': 'ItemFees', 'amount-description': 'FBAPerUnitFulfillmentFee', amount: amt, sku: `SKU${n}`, 'quantity-purchased': '1', ...extra });
