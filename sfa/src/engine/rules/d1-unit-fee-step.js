// D1: per-unit FBA fee stepped up on one SKU. Pure: returns findings, never decides claimability totals.
import { seriesHolds } from '../../ingest/series-holds.js';
import { r2, r4, within, fmt, refList, netExcess, fmtLevel, reversalRefs, refundRefs, DATE_BASIS, NOT_PROVE, plainToken, pl, vb } from '../shared.js';
import { identityId } from '../identity.js';

// The finding id carries the marketplace the rows name, and the id is repeated in report.json and in every evidence row.
// A long or hostile marketplace-name value must not lengthen it, so the id takes a capped token with a short stable suffix
// when it is cut, keeping two long values that share a prefix distinct. The finding itself still carries the full value.
const mktKey = (m) => { const t = String(m ?? ''); if (t.length <= 24) return t; let h = 5381; for (let i = 0; i < t.length; i += 1) h = ((h * 33) ^ t.charCodeAt(i)) >>> 0; return `${t.slice(0, 24)}#${h.toString(36)}`; };

export function runD1(c) {
  const { p, fee, renameNotes, upSteps, globalMembers } = c;
  const health = { rulesRun: [], rulesNotRun: [], dataQuality: [], notes: [] }, findings = [], explained = [], unchecked = [];
  health.rulesRun.push('D1');
  for (const s of upSteps) {
    if (globalMembers.has(s)) continue;
    const rows = s.seg.rows; const grossMoney = rows.reduce((a, x) => a + x.q * (x.unit - s.prev.level), 0); const money = rows.reduce((a, x) => a + netExcess(x, s.prev.level), 0); const refLines = rows.filter((x) => x.refFrac > 0).length; const refAmt = rows.reduce((a, x) => a + x.refAmt, 0); const lowBase = s.prev.level < p.baselineMinRatioPct / 100 * s.seg.level;
    const units = rows.reduce((a, x) => a + x.q, 0); const closed = s.next && s.next.level < s.seg.level && within(s.next.level, s.prev.level, p);
    if (r2(money) <= 0) { explained.push({ rule: 'D1', sku: s.sku, firstDay: s.firstDay, text: `${plainToken(s.sku, 'One SKU')}: ${plainToken(s.desc, 'one fee type')} went from ${fmt(s.prev.level)} to ${fmt(s.seg.level)} per unit on ${s.firstDay}, but credits on the same order lines cancel the extra amount (net 0.00). Seen, not flagged.` }); continue; }
    const lastDay = rows[rows.length - 1].day;
    findings.push({ id: identityId('D1', [s.sku, s.desc, s.cur, mktKey(s.mkt), s.firstDay]), rule: 'D1', kind: 'sku_fee_step', marketplace: s.mkt || null, sku: s.sku, firstDay: s.firstDay, lastDay, currency: s.cur, feeLine: s.desc, units, orders: new Set(rows.map((x) => x.orderId)).size, baselinePerUnit: r4(s.prev.level), newPerUnit: r4(s.seg.level), deltaPerUnit: r4(s.seg.level - s.prev.level), money: r2(money), title: `${plainToken(s.sku, 'One SKU')}: ${plainToken(s.desc, 'one fee type')} per unit went from ${fmt(s.prev.level)} to ${fmt(s.seg.level)} on ${s.firstDay}`, formula: `sum over ${pl(rows.length, 'fee line', 'fee lines')} of units x (per-unit fee charged - earlier per-unit fee ${fmtLevel(s.prev.level)}) = ${fmt(money, s.cur)} over ${pl(units, 'unit', 'units')}`, confidence: lowBase ? 'verify baseline first' : rows.length >= 2 * p.minRun ? 'consistent' : 'limited', status: closed ? 'fee went back to the earlier level on ' + s.next.rows[0].day : 'still at the new level in the last row of the file', ...refList(rows, rows[0].file, p.maxRefs), refsFiles: [...new Set(rows.map((x) => x.file))], doesNotProve: NOT_PROVE.D1, assumptions: ['Per-unit fee = fee amount / quantity from the line or its item line.', 'The earlier level is taken from at least ' + p.minBase + ' earlier lines.'], proposal: lowBase ? 'review' : 'claim' });
    const F = findings[findings.length - 1];
    // A blank key stays blank on the finding. The settlement's own stated value was used to group the series (fee-lines.js), never to say that these
    // lines state it: the figure is held for the blank key, and a currency the file does not state is not printed as if the file said it.
    if (rows.every((x) => !String(x.currency ?? '').trim())) F.currency = null;
    if (rows.every((x) => !String(x.marketplace ?? '').trim())) F.marketplace = null;
    Object.assign(F, refundRefs(rows, p.maxRefs));
    F.assumptions.push(DATE_BASIS);
    { const h = seriesHolds([...s.prev.rows, ...rows]); if (h.length) (F.holds ??= []).push(...h); } // W2: unread columns that can change a hold
    // F18: the money also rests on the earlier level, so the files that level was read from count for reliability and are cited separately (the main refs stay the rows that carry the excess).
    { const bl = refList(s.prev.rows, s.prev.rows[0]?.file, p.maxRefs); F.refsFiles = [...new Set(s.prev.rows.map((x) => x.file))]; F.baselineRefs = bl.refs; F.baselineRefsTotal = bl.refsTotal; F.baselineRefsTruncated = bl.refsTruncated; }
    if (refLines) { F.grossMoney = r2(grossMoney); F.refundLines = refLines; Object.assign(F, reversalRefs(rows, p.maxRefs), { reversalAmount: r2(refAmt), reversalNetted: r2(grossMoney - money) }); F.formula += `. Fee reversals found in the file for ${refLines} of these fee lines total ${fmt(refAmt, s.cur)}; ${fmt(grossMoney - money, s.cur)} was deducted from the excess (before deduction: ${fmt(grossMoney, s.cur)}).`; F.assumptions.push('Credits are positive lines with the same order, item, SKU and fee description, whatever their transaction type is called. A credit whose amount is a whole-unit multiple of the per-unit fee on that line is a refund of that many units: those units leave the excess (their per-unit excess was paid back with the fee). Any other credit is deducted as an amount from the excess of the line, never below 0.'); }
    if (lowBase) { F.baselineWarning = true; F.assumptions.push(`The earlier per-unit fee (${fmt(s.prev.level)}) is under ${p.baselineMinRatioPct}% of the new level (${fmt(s.seg.level)}). A near-zero earlier fee can come from a promotion, a rounding line or a different fee structure, so verify what the earlier level was before you rely on this amount. Not counted in totals.`); }
    if (renameNotes.has(s.sku)) F.assumptions.push(...renameNotes.get(s.sku));
  }
  return { findings, explained, unchecked, health };
}
