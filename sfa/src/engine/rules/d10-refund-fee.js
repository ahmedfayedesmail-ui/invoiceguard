// D10: a refunded order line where a fee was charged and no refund line for that fee exists (listing only, no amount).
// Amazon normally keeps part of the referral fee on a refund (the refund administration fee), so a fee that came back
// only in part is NOT a finding: only a refunded order line with no fee refund line at all is listed, and even then
// the report says to check whether it applies, because no Amazon source we could read says what is owed.
import { refList, NOT_PROVE, plainToken, pl } from '../shared.js';

const FEE_CLASSES = new Set(['fba_fee', 'referral_fee']);
const isRefund = (x) => /^refund$/i.test(String(x.type ?? ''));
const key = (x) => [x.orderId, x.orderItemCode ?? '', x.sku ?? ''].join('|');

export function runD10(c) {
  const { p, all } = c;
  const health = { rulesRun: [], rulesNotRun: [], dataQuality: [], notes: [] }, findings = [], explained = [], unchecked = [];
  health.rulesRun.push('D10');
  const groups = new Map();
  for (const x of all) {
    if (!x.orderId) continue;
    const k = key(x);
    if (!groups.has(k)) groups.set(k, { refunds: [], fees: [], refundFees: [] });
    const g = groups.get(k);
    if (isRefund(x)) { g.refunds.push(x); if (FEE_CLASSES.has(x.cls)) g.refundFees.push(x); }
    else if (FEE_CLASSES.has(x.cls)) g.fees.push(x);
  }
  for (const [k, g] of groups) {
    // Fail closed: no refund line at all on the order line means nothing to compare, and a fee refund that came back in
    // part still counts as refunded (Amazon keeps the refund administration fee).
    if (!g.refunds.length || !g.fees.length || g.refundFees.length) continue;
    const fee = g.fees[0]; const cur = fee.currency ?? g.refunds[0].currency ?? null;
    const rows = [...g.fees, ...g.refunds];
    findings.push({
      id: `D10:${k}:${fee.day ?? ''}`, rule: 'D10', kind: 'refund_fee_not_refunded', listingKind: 'refund_without_fee_refund',
      sku: fee.sku || null, firstDay: [...rows].map((x) => x.day).filter(Boolean).sort()[0] ?? null, currency: cur, units: null, orders: 1,
      money: null, netAmount: null,
      title: `${plainToken(fee.orderId, 'One order')}: no refund line found for this fee on a refunded order; check whether it applies`,
      formula: `The order line has ${pl(g.refunds.length, 'refund line', 'refund lines')} and ${pl(g.fees.length, 'fee line', 'fee lines')}, and none of the refund lines is for a fee. No amount is calculated: this is a line to check, not money to claim.`,
      confidence: 'listing only',
      ...refList(rows, fee.file, p.maxRefs), refsFiles: [...new Set(rows.map((x) => x.file))],
      doesNotProve: NOT_PROVE.D10,
      assumptions: ['No Amazon source we could read says whether a fee must be refunded with an order, or what is owed if it is not. Amazon normally keeps part of the referral fee on a refund, so a part-refunded fee is not listed here at all.'],
      proposal: 'listing',
    });
  }
  return { findings, explained, unchecked, health };
}
