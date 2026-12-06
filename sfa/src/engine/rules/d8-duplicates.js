// D8: identical lines (listing only).
import { r2, fmt, refList, NOT_PROVE, plainToken } from '../shared.js';
import { identityId } from '../identity.js';

export function runD8(c) {
  const { p, all, charge } = c;
  const health = { rulesRun: [], rulesNotRun: [], dataQuality: [], notes: [] }, findings = [], explained = [], unchecked = [];
  health.rulesRun.push('D8'); const dk = new Map();
  for (const x of all) { if (!x.orderId || x.cls === 'unclassified' && !x.desc) continue; const k = [x.file < 0 ? '' : '', x.type, x.orderId, x.orderItemCode, x.shipmentId, x.adjustmentItemId, x.sku, x.amountType, x.desc, x.amount, x.day, x.qty, x.currency].join('|'); if (!dk.has(k)) dk.set(k, []); dk.get(k).push(x); }
  for (const arr of dk.values()) { if (arr.length < 2) continue; const x = arr[0]; if (x.cls === 'item_price' && !charge(x)) { /* identical item price lines also reported */ }
    const extra = arr.slice(1); const money = x.amount < 0 ? -x.amount * extra.length : null;
    findings.push({ id: identityId('D8', [x.orderId, x.orderItemCode ?? '', x.desc, x.day ?? '', Math.round(x.amount * 100)]), rule: 'D8', kind: 'identical_lines', sku: x.sku || null, firstDay: x.day, currency: x.currency, units: null, orders: 1, money: money == null ? null : r2(money), netAmount: r2(x.amount * extra.length), title: `${plainToken(x.orderId, 'One order')}: "${plainToken(x.desc, 'one fee type')}" ${fmt(x.amount, x.currency)} appears ${arr.length} times with the same values in the fields compared`, formula: `${arr.length} identical lines; if all but one were duplicates the amount would be ${money == null ? 'not a charge' : fmt(money, x.currency)}`, confidence: 'listing only', ...refList(arr, x.file, p.maxRefs), refsFiles: [...new Set(arr.map((y) => y.file))], doesNotProve: NOT_PROVE.D8, assumptions: ['Compared on type, order, item code, shipment, adjustment item, SKU, amount type, description, amount, posting day, quantity and currency.'], proposal: 'listing' });
  }
  // A suspected pair is listed here too, from the overlap evidence the engine already computed, with its key and its counts. Nothing is counted:
  // the figure is null by construction, and the pair stays held until a person records which it is.
  for (const sp of c.suspectedPairs ?? []) {
    const differ = (sp.differing ?? []).length ? `; ${sp.differing.map((d) => `${d.label} differs in ${d.rows} ${d.rows === 1 ? 'row' : 'rows'}`).join(', ')}` : '';
    findings.push({ id: identityId('D8', ['overlap', sp.files[0] + 1, sp.files[1] + 1]), rule: 'D8', kind: 'suspected_duplicate', sku: null, firstDay: null, currency: null, units: null, orders: null, money: null, netAmount: null,
      title: `Uploaded files ${sp.files[0] + 1} and ${sp.files[1] + 1} may repeat each other: ${sp.shared} of ${sp.of} lines match on ${sp.key}${differ}`,
      formula: 'No amount: nothing from these files is counted until a person records whether they are one settlement checked together or different files of which one is checked.',
      confidence: 'held for a person', refs: [], refsFiles: sp.files, doesNotProve: NOT_PROVE.D8,
      assumptions: [`Compared on ${sp.key}, the strongest of the keys read: ${(sp.perKey ?? []).map((k) => `${k.key} ${k.shared} of ${k.of}`).join('; ') || 'one key'}.`], proposal: 'hold' });
  }
  return { findings, explained, unchecked, health };
}
