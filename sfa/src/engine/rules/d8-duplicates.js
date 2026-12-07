// D8: identical lines (listing only).
import { r2, fmt, refList, NOT_PROVE, plainToken } from '../shared.js';

export function runD8(c) {
  const { p, all, charge } = c;
  const health = { rulesRun: [], rulesNotRun: [], dataQuality: [], notes: [] }, findings = [], explained = [], unchecked = [];
  health.rulesRun.push('D8'); const dk = new Map();
  for (const x of all) { if (!x.orderId || x.cls === 'unclassified' && !x.desc) continue; const k = [x.file < 0 ? '' : '', x.type, x.orderId, x.orderItemCode, x.shipmentId, x.adjustmentItemId, x.sku, x.amountType, x.desc, x.amount, x.day, x.qty, x.currency].join('|'); if (!dk.has(k)) dk.set(k, []); dk.get(k).push(x); }
  for (const arr of dk.values()) { if (arr.length < 2) continue; const x = arr[0]; if (x.cls === 'item_price' && !charge(x)) { /* identical item price lines also reported */ }
    const extra = arr.slice(1); const money = x.amount < 0 ? -x.amount * extra.length : null;
    findings.push({ id: `D8:${x.orderId}:${x.orderItemCode ?? ''}:${x.desc}:${x.day ?? ''}:${Math.round(x.amount * 100)}`, rule: 'D8', kind: 'identical_lines', sku: x.sku || null, firstDay: x.day, currency: x.currency, units: null, orders: 1, money: money == null ? null : r2(money), netAmount: r2(x.amount * extra.length), title: `${plainToken(x.orderId, 'One order')}: "${plainToken(x.desc, 'one fee type')}" ${fmt(x.amount, x.currency)} appears ${arr.length} times with the same values in the fields compared`, formula: `${arr.length} identical lines; if all but one were duplicates the amount would be ${money == null ? 'not a charge' : fmt(money, x.currency)}`, confidence: 'listing only', ...refList(arr, x.file, p.maxRefs), refsFiles: [...new Set(arr.map((y) => y.file))], doesNotProve: NOT_PROVE.D8, assumptions: ['Compared on type, order, item code, shipment, adjustment item, SKU, amount type, description, amount, posting day, quantity and currency.'], proposal: 'listing' });
  }
  return { findings, explained, unchecked, health };
}
