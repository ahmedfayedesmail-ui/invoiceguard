// D4: charged per-unit fee versus the Fee Preview expectation (estimate-based).
import { sameStore, r2, r4, fmt, refList, netExcess, reversalRefs, refundRefs, NOT_PROVE, plainToken, pl, vb } from '../shared.js';

export function runD4(c) {
  const { p, fee, series, lastSegOf, preview, prevBy, ambigPrev } = c;
  const health = { rulesRun: [], rulesNotRun: [], dataQuality: [], notes: [] }, findings = [], explained = [], unchecked = [];
  if (preview) {
    health.rulesRun.push('D4');
    if (!preview.columnsPresent.includes('expected-fulfillment-fee-per-unit') && !preview.columnsPresent.includes('expected-domestic-fulfilment-fee-per-unit')) health.rulesNotRun.push({ rules: ['D4'], whatWouldUnlockIt: 'Use a Fee Preview file that has the expected fulfilment fee column.', reason: 'The Fee Preview file has no expected fulfilment fee column.' });
    else for (const [k, arr] of series) {
      const [sku, desc, cur, mkt] = k.split('\u0000'); if (!/perunit/i.test(desc.replace(/[^a-z]/gi, ''))) continue;
      const pr = prevBy.get(sku); if (ambigPrev.has(sku)) { unchecked.push({ rule: 'D4', sku, whatWouldUnlockIt: 'Remove repeated rows of this SKU from the Fee Preview file so each marketplace has one row.', reason: 'This SKU is listed in the Fee Preview more than once with different marketplace or figures, so it is held.' }); continue; }
      if (!pr || pr.expectedFee == null) { unchecked.push({ rule: 'D4', sku, whatWouldUnlockIt: 'Upload a Fee Preview file that includes this SKU with an expected fee.', reason: 'This SKU is not in the Fee Preview file or has no expected fee.' }); continue; }
      if (!sameStore(pr.store, mkt)) { unchecked.push({ rule: 'D4', sku, whatWouldUnlockIt: 'Use a Fee Preview row for the same marketplace as these settlement lines.', reason: `The Fee Preview row for this SKU is for ${plainToken(pr.store, 'another marketplace')}, but these settlement lines are for ${plainToken(mkt, 'this marketplace')}, so they are not compared. A Fee Preview figure from one marketplace is never used for another.` }); continue; }
      if (pr.currency && pr.currency !== cur) { unchecked.push({ rule: 'D4', sku, whatWouldUnlockIt: 'Use a Fee Preview file in the same currency as the settlement.', reason: `Currency differs (settlement ${cur}, Fee Preview ${pr.currency}).` }); continue; }
      const lastSeg = (lastSegOf.get(k)?.rows) ?? [];
      if (lastSeg.length < p.minRun) { unchecked.push({ rule: 'D4', sku, whatWouldUnlockIt: 'Upload settlement files that cover more of the period.', reason: 'The latest fee level has fewer than ' + p.minRun + ' lines.' }); continue; }
      const lvl = lastSegOf.get(k).level; const gap = lvl - pr.expectedFee;
      if (gap >= Math.max(p.previewTolAbs, pr.expectedFee * p.previewTolPct / 100)) {
        const money = lastSeg.reduce((a, x) => a + netExcess(x, pr.expectedFee), 0); const units = lastSeg.reduce((a, x) => a + x.q, 0);
        const grossMoney = lastSeg.reduce((a, x) => a + x.q * (x.unit - pr.expectedFee), 0); const refLines = lastSeg.filter((x) => x.refFrac > 0).length;
        findings.push({ id: `D4:${sku}:${lastSeg[0].day}`, marketplace: mkt || null, rule: 'D4', kind: 'charged_vs_preview', sku, firstDay: lastSeg[0].day, lastDay: lastSeg[lastSeg.length - 1].day, currency: cur, feeLine: desc, units, orders: new Set(lastSeg.map((x) => x.orderId)).size, baselinePerUnit: r4(pr.expectedFee), newPerUnit: r4(lvl), deltaPerUnit: r4(gap), money: r2(money), title: `${plainToken(sku, 'One SKU')}: charged ${fmt(lvl)} per unit, Fee Preview expects ${fmt(pr.expectedFee)}`, formula: `sum over ${pl(lastSeg.length, 'fee line', 'fee lines')} of units x (per-unit fee charged - Fee Preview ${pr.expectedFeeColumn} ${fmt(pr.expectedFee)}) = ${fmt(money, cur)}`, confidence: 'estimate-based', ...refList(lastSeg, lastSeg[0].file, p.maxRefs), refsFiles: [...new Set(lastSeg.map((x) => x.file))], doesNotProve: NOT_PROVE.D4, assumptions: ['The Fee Preview is an estimate and can be up to 72 hours old (Amazon documentation).', 'Column used: ' + pr.expectedFeeColumn + '. Fees for Pan-European or cross-border (EFN) sales are not compared.'], proposal: 'estimate' });
        Object.assign(findings[findings.length - 1], refundRefs(lastSeg, p.maxRefs));
        if (refLines) { const F = findings[findings.length - 1]; F.grossMoney = r2(grossMoney); F.refundLines = refLines; Object.assign(F, reversalRefs(lastSeg, p.maxRefs), { reversalAmount: r2(lastSeg.reduce((a, x) => a + x.refAmt, 0)), reversalNetted: r2(grossMoney - money) }); }
      }
    }
  }
  return { findings, explained, unchecked, health };
}
