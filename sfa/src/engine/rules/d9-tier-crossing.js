// D9: size-tier crossing from a seller-loaded rule pack. Estimate only.
// D9 matches only descriptions containing "perunit". Weight-based fee lines (e.g. FBAWeightBasedFee) are deliberately NOT matched: we do not know how a weight-based line maps to a size tier, so matching them would be a guess. They stay visible to D1 and as listed lines.
import { sameStore, r2, fmt, refList, NOT_PROVE, plainToken, pl, vb } from '../shared.js';

export function runD9(c) {
  const { p, input, all, files, charge, fee, series, preview, packV, tierCross } = c;
  const health = { rulesRun: [], rulesNotRun: [], dataQuality: [], notes: [] }, findings = [], explained = [], unchecked = [];
  if (packV?.ok && preview && input.declared) {
    health.rulesRun.push('D9'); const pk = packV.pack; const cur0 = pk.currency;
    for (const c of tierCross) {
      const rowsS = []; for (const [k, arr] of series) { const [sku, desc, cur, mkt] = k.split('\u0000'); if (sku === c.sku && /perunit/i.test(desc.replace(/[^a-z]/gi, '')) && (!cur0 || cur === cur0) && sameStore(c.store, mkt)) rowsS.push(...arr); }
      if (!rowsS.length) { unchecked.push({ rule: 'D9', sku: c.sku, whatWouldUnlockIt: 'Use a Fee Preview row for the same marketplace as these settlement lines.', reason: `The Fee Preview row for this SKU is for ${plainToken(c.store, 'a marketplace')}, and no per-unit fee lines for that marketplace were found, so the tier estimate was not made. Units from another marketplace are never used.` }); continue; }
      const delta = c.ff - c.df; const units = rowsS.reduce((a, x) => a + x.q, 0);
      const est = r2(units * delta);
      if (!(delta > 0)) { explained.push({ rule: 'D9', sku: c.sku, firstDay: null, text: `${plainToken(c.sku, 'One SKU')}: the tier from your dimensions (${plainToken(c.td.name, 'your measurements')}) costs the same or more than the Fee Preview tier (${plainToken(c.tf.name, 'Fee Preview')}). Not flagged.` }); continue; }
      findings.push({ tierFromFeePreview: c.tf.name, tierFromYourMeasurements: c.td.name, id: `D9:${c.sku}`, rule: 'D9', kind: 'tier_crossing', packId: pk.id, packCitation: pk.citation, marketplace: c.store || null, sku: c.sku, firstDay: rowsS.length ? rowsS.map((x) => x.day).sort()[0] : null, currency: cur0, units, orders: new Set(rowsS.map((x) => x.orderId)).size, money: null, extraMoney: est, title: `${plainToken(c.sku, 'One SKU')}: Fee Preview puts it in "${plainToken(c.tf.name, 'the Fee Preview tier')}", your measurements put it in "${plainToken(c.td.name, 'the tier from your measurements')}"`, formula: `tier from Fee Preview dimensions: ${plainToken(c.tf.name, 'Fee Preview tier')} (fee ${fmt(c.ff)} for its weight band); tier from your dimensions: ${plainToken(c.td.name, 'your measurements tier')} (fee ${fmt(c.df)} for its weight band); difference ${fmt(delta)} per unit x ${pl(units, 'unit', 'units')} on per-unit fee lines in these files = ${fmt(est)} if the Fee Preview tier applied to all of them (estimate, not a charge found in the file)`, confidence: 'depends on your numbers and the rule pack', proposal: 'estimate', ...refList(rowsS, rowsS[0]?.file ?? 0, p.maxRefs), refsFiles: [...new Set(rowsS.map((x) => x.file))], doesNotProve: NOT_PROVE.D9, assumptions: [`Tier table from rule pack "${pk.label || pk.id}", source: ${pk.source}, reviewed ${pk.reviewedOn}, expires ${pk.expiresOn}. Its values were entered by you and are not checked by this tool.`, 'Your declared dimensions are taken as true.', 'The Fee Preview shows the current state, not the dates Amazon began using it. The amount counts every per-unit fee line in the files.'], linkedFees: findings.filter((f) => f.sku === c.sku && (f.rule === 'D1' || f.rule === 'D4')).map((f) => f.id) });
    }
  }
  return { findings, explained, unchecked, health };
}
