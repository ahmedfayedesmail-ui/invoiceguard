// Independent oracle helpers. NOTHING here imports from src/ or from the product's fixtures or generators.
// Settlement layout follows docs/SCHEMA-VERIFIED.md section 1 (24 tab-separated columns). Amounts are integer cents; the stated total is the sum of the line amounts, as a real settlement states it.
const COLS = ['settlement-id', 'settlement-start-date', 'settlement-end-date', 'deposit-date', 'total-amount', 'currency', 'transaction-type', 'order-id', 'merchant-order-id', 'adjustment-id', 'shipment-id', 'marketplace-name', 'amount-type', 'amount-description', 'amount', 'fulfillment-id', 'posted-date', 'posted-date-time', 'order-item-code', 'merchant-order-item-id', 'merchant-adjustment-item-id', 'sku', 'quantity-purchased', 'promotion-id'];
export const money = (cents) => (cents / 100).toFixed(2);
let ord = 0;
/** A fee line. totalCents is the line amount as Amazon states it (negative = charge). */
export const fee = ({ day, sku, q, totalCents, desc = 'FBAPerUnitFulfillmentFee', order, type = 'Order', amountType = 'ItemFees', mkt = 'Amazon.es' }) => {
  order ??= 'ORD-' + String(++ord).padStart(6, '0');
  return { type, order, item: 'OIC' + order.slice(4), day, sku, q, totalCents, desc, amountType, mkt };
};
/** The reversal of an earlier fee line: a Refund row on the same order and item with a positive amount. */
export const reversal = (line, cents, day) => ({ ...line, type: 'Refund', totalCents: cents, day: day ?? line.day, q: '' });
export function settlement(id, start, end, lines, currency = 'EUR') {
  const total = lines.reduce((a, l) => a + l.totalCents, 0);
  const head = COLS.map(() => '');
  Object.assign(head, { 0: id, 1: start, 2: end, 3: end, 4: money(total), 5: currency });
  const rows = lines.map((l) => {
    const r = COLS.map(() => '');
    r[0] = id; r[5] = currency; r[6] = l.type; r[7] = l.order; r[10] = 'SHIP-' + l.order.slice(4); r[11] = l.mkt + ' (SYNTHETIC)';
    r[12] = l.amountType; r[13] = l.desc; r[14] = money(l.totalCents); r[15] = 'AFN'; r[16] = l.day; r[17] = l.day + 'T10:00:00+00:00';
    r[18] = l.item; r[21] = l.sku; r[22] = String(l.q);
    if (l.type === 'Refund') r[9] = 'ADJ-' + l.order.slice(4);
    return r.join('\t');
  });
  return [COLS.join('\t'), [...head].join('\t'), ...rows].join('\n') + '\n';
}
