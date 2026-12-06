// D10: a refunded order line where a fee was charged and no refund line for that fee exists (listing only, no amount).
// Amazon normally keeps part of the referral fee on a refund (the refund administration fee), so a fee that came back
// only in part is NOT a finding: only a refunded order line with no fee refund line at all is listed, and even then
// the report says to check whether it applies, because no Amazon source we could read says what is owed.
import { refList, NOT_PROVE, plainToken, pl } from '../shared.js';
import { identityId } from '../identity.js';

const FEE_CLASSES = new Set(['fba_fee', 'referral_fee']);
const isRefund = (x) => /^refund$/i.test(String(x.type ?? ''));
// A row that could be a refund of something: a refund, an adjustment or an other-transaction line. If one of these carries a value we cannot classify
// it may be a fee refund under a name we do not know, so D10 stays quiet and lists the order line as unchecked.
const refundish = (x) => isRefund(x) || /adjust|other/i.test(String(x.type ?? '')) || /other.?transaction/i.test(String(x.amountType ?? ''));
const KNOWN_NON_FEE = new Set(['item_price', 'shipping', 'tax', 'promotion']);
const cleanCur = (x) => (!x.currencyAssumed && typeof x.currency === 'string' && x.currency.trim() ? x.currency.trim().toUpperCase() : null);
const key = (x) => [x.orderId, x.orderItemCode ?? '', x.sku ?? ''].join('|');

export function runD10(c) {
  const { p, all } = c;
  const health = { rulesRun: [], rulesNotRun: [], dataQuality: [], notes: [] }, findings = [], explained = [], unchecked = [];
  health.rulesRun.push('D10');
  const groups = new Map();
  for (const x of all) {
    if (!x.orderId) continue;
    const k = key(x);
    if (!groups.has(k)) groups.set(k, { refunds: [], fees: [], refundFees: [], refundish: [], unknownRefundish: [] });
    const g = groups.get(k);
    if (isRefund(x)) { g.refunds.push(x); if (FEE_CLASSES.has(x.cls)) g.refundFees.push(x); }
    else if (refundish(x)) { g.refundish.push(x); if (FEE_CLASSES.has(x.cls)) g.refundFees.push(x); }
    else if (FEE_CLASSES.has(x.cls)) g.fees.push(x);
    if (refundish(x) && !FEE_CLASSES.has(x.cls) && !KNOWN_NON_FEE.has(x.cls)) g.unknownRefundish.push(x);
  }
  for (const [k, g] of groups) {
    // Fail closed: no refund line at all on the order line means nothing to compare, and a fee refund that came back in
    // part still counts as refunded (Amazon keeps the refund administration fee).
    if (!g.refunds.length || !g.fees.length || g.refundFees.length) continue;
    const fee = g.fees[0];
    const why = g.unknownRefundish.length ? 'A refund-type row on this order line has a value this tool cannot classify, so it may be a fee refund under a name we do not know.'
      : new Set([...g.fees, ...g.refunds, ...g.refundish].map(cleanCur)).size !== 1 || [...g.fees, ...g.refunds].some((x) => !cleanCur(x)) ? 'The fee and the refund lines on this order line are in different currencies, or a currency is missing, so they cannot be compared.' : null;
    if (why) { unchecked.push({ rule: 'D10', sku: fee.sku || undefined, order: fee.orderId, reason: why, whatWouldUnlockIt: 'Check the refund rows of this order line in Seller Central yourself. No amount is claimed.' }); continue; }
    const cur = cleanCur(fee);
    const rows = [...g.fees, ...g.refunds];
    findings.push({
      id: identityId('D10', [k, fee.day ?? '']), rule: 'D10', kind: 'refund_fee_not_refunded', listingKind: 'refund_without_fee_refund',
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
