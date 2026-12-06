// R1 helper: copy of the synthetic settlement builder from line-fingerprint.test.js (so importing it does not re-run those tests).
// ---- minimal synthetic settlement files (24 columns, summary row reconciles) ----
const COLS = ['settlement-id', 'settlement-start-date', 'settlement-end-date', 'deposit-date', 'total-amount', 'currency', 'transaction-type', 'order-id', 'merchant-order-id', 'adjustment-id', 'shipment-id', 'marketplace-name', 'amount-type', 'amount-description', 'amount', 'fulfillment-id', 'posted-date', 'posted-date-time', 'order-item-code', 'merchant-order-item-id', 'merchant-adjustment-item-id', 'sku', 'quantity-purchased', 'promotion-id'];
export function settlementText({ id = 'ST-1', rows, start = '2026-01-01', end = '2026-01-14', currency = 'EUR' }) {
  const total = rows.reduce((s, r) => s + Math.round(Number(r.amount) * 100), 0);
  const cell = (r, c) => ({
    'settlement-id': id, 'transaction-type': r.type ?? 'Order', 'order-id': r.orderId ?? '', 'shipment-id': r.shipmentId ?? '',
    'marketplace-name': r.marketplace ?? 'Amazon.es', 'amount-type': r.amountType ?? '', 'amount-description': r.desc ?? '',
    amount: Number(r.amount).toFixed(2), 'posted-date': r.day ?? '', 'order-item-code': r.orderItemCode ?? '', sku: r.sku ?? '',
    'quantity-purchased': r.qty == null ? '' : String(r.qty),
  })[c] ?? '';
  const sum = { 'settlement-id': id, 'settlement-start-date': start, 'settlement-end-date': end, 'total-amount': (total / 100).toFixed(2), currency };
  return [COLS.join('\t'), COLS.map((c) => sum[c] ?? '').join('\t'), ...rows.map((r) => COLS.map((c) => cell(r, c)).join('\t'))].join('\n') + '\n';
}
export const repostLine = (day, over = {}) => ({ orderId: '305-1234567-8901234', orderItemCode: 'OI-1', shipmentId: 'SH-1', sku: 'SKU-REPOST-9', amountType: 'ItemFees', desc: 'FBAPerUnitFulfillmentFee', amount: -48.21, qty: 1, day, ...over });
const filler = (day, n, over = {}) => ({ orderId: `111-000000${n}-7654321`, orderItemCode: `OI-F${n}`, shipmentId: `SH-F${n}`, sku: `SKU-F${n}`, amountType: 'ItemPrice', desc: 'Principal', amount: 12.5 + n, qty: 1, day, ...over });

