// Tiny settlement builder for F1 probes and tests. Synthetic only. Amounts are given as strings exactly as they appear in the file.
const COLS = ['settlement-id','settlement-start-date','settlement-end-date','deposit-date','total-amount','currency','transaction-type','order-id','merchant-order-id','adjustment-id','shipment-id','marketplace-name','amount-type','amount-description','amount','fulfillment-id','posted-date','posted-date-time','order-item-code','merchant-order-item-id','merchant-adjustment-item-id','sku','quantity-purchased','promotion-id'];
export function line(o) { const c = Object.fromEntries(COLS.map((k) => [k, ''])); Object.assign(c, o); return COLS.map((k) => c[k]).join('\t'); }
/** rows: [{type,order,item,sku,atype,desc,amount,day,qty,cur,mkt}] -> text of one settlement */
export function file(rows, { cur = 'EUR', mkt = 'Amazon.es (SYNTHETIC)', id = 'SYN-F1-1' } = {}) {
  const dec = (x) => Number(String(x).replace(',', '.'));
  const total = (rows.reduce((a, r) => a + Math.round(dec(r.amount) * 1000), 0) / 1000).toString();
  const out = [COLS.join('\t'), line({ 'settlement-id': id, 'settlement-start-date': '2026-01-01', 'settlement-end-date': '2026-01-31', 'deposit-date': '2026-02-01', 'total-amount': total, currency: cur })];
  for (const r of rows) out.push(line({ 'settlement-id': id, currency: r.cur ?? cur, 'transaction-type': r.type ?? 'Order', 'order-id': r.order, 'shipment-id': 'SYN-SHIP-1', 'marketplace-name': r.mkt ?? mkt, 'amount-type': r.atype, 'amount-description': r.desc, amount: r.amount, 'fulfillment-id': 'AFN', 'posted-date': r.day, 'posted-date-time': r.day + ' 10:00:00', 'order-item-code': r.item ?? 'OIC' + r.order, sku: r.sku, 'quantity-purchased': r.qty ?? '' }));
  return out.join('\n') + '\n';
}
let n = 0;
/** one order line with price, commission and an FBA per-unit fee (amounts as strings) */
export function order({ sku = 'SYN-SKU-001', day, price, comm, fba, qty = 1, cur }) {
  const o = 'SYN-F1-' + String(++n).padStart(6, '0');
  return [
    { order: o, sku, atype: 'ItemPrice', desc: 'Principal', amount: price, day, qty: String(qty), cur },
    { order: o, sku, atype: 'ItemFees', desc: 'Commission', amount: comm, day, qty: String(qty), cur },
    { order: o, sku, atype: 'ItemFees', desc: 'FBAPerUnitFulfillmentFee', amount: fba, day, qty: String(qty), cur },
  ];
}
export const resetN = () => { n = 0; };
