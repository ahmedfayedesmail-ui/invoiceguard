// D9: size-tier crossing from a seller-loaded rule pack. Estimate only.
// D9 matches only descriptions containing "perunit". Weight-based fee lines (e.g. FBAWeightBasedFee) are deliberately NOT matched: we do not know how a weight-based line maps to a size tier, so matching them would be a guess. They stay visible to D1 and as listed lines.
import { tierOf, feeOf } from '../../rulepack.js';
import { sameStore, r2, fmt, refList, NOT_PROVE, plainToken, pl, vb } from '../shared.js';
import { identityId } from '../identity.js';

export function runD9(c) {
  const { p, input, all, files, charge, fee, series, preview, packV, tierCross, packFor } = c;
  const health = { rulesRun: [], rulesNotRun: [], dataQuality: [], notes: [] }, findings = [], explained = [], unchecked = [];
  if (packV?.ok && preview && input.declared) {
    health.rulesRun.push('D9');
    for (const c of tierCross) {
      const cand = []; for (const [k, arr] of series) { const [sku, desc, cur, mkt] = k.split('\u0000'); if (sku === c.sku && /perunit/i.test(desc.replace(/[^a-z]/gi, '')) && sameStore(c.store, mkt)) for (const x of arr) cand.push({ ...x, cur }); }
      { const undated = all.filter((x) => x.cls === 'fba_fee' && charge(x) && x.sku === c.sku && x.skipWhy === 'no_date' && /perunit/i.test(String(x.desc).replace(/[^a-z]/gi, '')) && sameStore(c.store, x.marketplace)).length;
        if (undated) unchecked.push({ rule: 'D9', sku: c.sku, whatWouldUnlockIt: 'Use a settlement file where these per-unit fee lines carry a posted date.', reason: `${pl(undated, 'per-unit fee line', 'per-unit fee lines')} for this SKU ${undated === 1 ? 'has' : 'have'} no usable date, so no rule pack could be chosen for ${undated === 1 ? 'it' : 'them'}. ${undated === 1 ? 'It is' : 'They are'} not in the estimate.` }); }
      if (!cand.length) { unchecked.push({ rule: 'D9', sku: c.sku, whatWouldUnlockIt: 'Use a Fee Preview row for the same marketplace as these settlement lines.', reason: `The Fee Preview row for this SKU is for ${plainToken(c.store, 'a marketplace')}, and no per-unit fee lines for that marketplace were found, so the tier estimate was not made. Units from another marketplace are never used.` }); continue; }
      { let other = 0; for (const [k, arr] of series) { const [sku, desc, , mkt] = k.split('\u0000'); if (sku === c.sku && /perunit/i.test(desc.replace(/[^a-z]/gi, '')) && !sameStore(c.store, mkt)) other += arr.length; }
        if (other) unchecked.push({ rule: 'D9', sku: c.sku, whatWouldUnlockIt: 'Add a Fee Preview row for the other marketplace to check those lines too.', reason: `${pl(other, 'per-unit fee line', 'per-unit fee lines')} for this SKU ${other === 1 ? 'is' : 'are'} on a different marketplace than the Fee Preview row. ${other === 1 ? 'It is' : 'They are'} not in the estimate, because units are never priced across marketplaces.` }); }
      // One pack per row: its own posted day and the Fee Preview row's marketplace. No day, no pack, or two packs of one fee type holds the row.
      const rowsS = [], used = new Map(), heldRows = { none: 0, tier: 0 }; let flat = null, est = 0, units = 0, tf0 = null, td0 = null, ff0 = null, df0 = null;
      for (const x of cand) {
        const sel = packFor({ day: x.day, marketplace: c.store });
        if (!sel.ok || (sel.pack.currency && x.cur !== sel.pack.currency)) { heldRows.none += 1; continue; }
        const tf = tierOf(sel.pack, c.fl, c.fw), td = tierOf(sel.pack, c.dl, c.dw); if (!tf || !td) { heldRows.tier += 1; continue; }
        const ff = feeOf(tf, c.fw), df = feeOf(td, c.dw); if (ff == null || df == null) { heldRows.tier += 1; continue; }
        if (tf.name === td.name) continue;
        if (!(ff - df > 0)) { if (!flat) flat = { tf, td }; continue; }
        rowsS.push(x); used.set(sel.pack.id, sel.pack); units += x.q; est += x.q * (ff - df); if (!tf0) { tf0 = tf; td0 = td; ff0 = ff; df0 = df; }
      }
      est = r2(est);
      if (heldRows.none) unchecked.push({ rule: 'D9', sku: c.sku, whatWouldUnlockIt: 'Load a rule pack for each period and marketplace these fee lines fall in, in the same currency.', reason: `${pl(heldRows.none, 'per-unit fee line', 'per-unit fee lines')} for this SKU fall on a day, marketplace or currency that no loaded rule pack covers (or two packs cover it). Those lines are not in the estimate.` });
      if (heldRows.tier) unchecked.push({ rule: 'D9', sku: c.sku, whatWouldUnlockIt: 'Load a rule pack whose tiers and weight bands cover the dimensions of this item.', reason: 'The dimensions or weight of this item are outside every tier or weight band of the rule pack that applies to some fee lines, so those lines are not in the estimate.' });
      if (!rowsS.length) { if (flat && !heldRows.none && !heldRows.tier) explained.push({ rule: 'D9', sku: c.sku, firstDay: null, text: `${plainToken(c.sku, 'One SKU')}: the tier from your dimensions (${plainToken(flat.td.name, 'your measurements')}) costs the same or more than the Fee Preview tier (${plainToken(flat.tf.name, 'Fee Preview')}). Not flagged.` }); continue; }
      const pk = [...used.values()][0], cur0 = pk.currency; Object.assign(c, { tf: tf0, td: td0, ff: ff0, df: df0 }); const delta = ff0 - df0; const multi = used.size > 1;
      findings.push({ tierFromFeePreview: c.tf.name, tierFromYourMeasurements: c.td.name, id: identityId('D9', [c.sku]), rule: 'D9', kind: 'tier_crossing', packId: pk.id, packCitation: pk.citation, marketplace: c.store || null, sku: c.sku, firstDay: rowsS.length ? rowsS.map((x) => x.day).sort()[0] : null, currency: cur0, units, orders: new Set(rowsS.map((x) => x.orderId)).size, money: null, extraMoney: est, title: `${plainToken(c.sku, 'One SKU')}: Fee Preview puts it in "${plainToken(c.tf.name, 'the Fee Preview tier')}", your measurements put it in "${plainToken(c.td.name, 'the tier from your measurements')}"`, formula: `tier from Fee Preview dimensions: ${plainToken(c.tf.name, 'Fee Preview tier')} (fee ${fmt(c.ff)} for its weight band); tier from your dimensions: ${plainToken(c.td.name, 'your measurements tier')} (fee ${fmt(c.df)} for its weight band); difference ${fmt(delta)} per unit x ${pl(units, 'unit', 'units')} on per-unit fee lines in these files = ${fmt(est)} if the Fee Preview tier applied to all of them (estimate, not a charge found in the file)${multi ? '. Lines in different periods were priced with the pack for their own period, so the total is the sum of those, not this one difference times all units' : ''}`, confidence: 'depends on your numbers and the rule pack', proposal: 'estimate', ...refList(rowsS, rowsS[0]?.file ?? 0, p.maxRefs), refsFiles: [...new Set(rowsS.map((x) => x.file))], doesNotProve: NOT_PROVE.D9, assumptions: [`Tier table from rule pack "${pk.label || pk.id}", source: ${pk.source}, reviewed ${pk.reviewedOn}, expires ${pk.expiresOn}. Its values were entered by you and are not checked by this tool.`, 'Your declared dimensions are taken as true.', ...(multi ? [`Fee lines in other periods used other packs: ${[...used.values()].slice(1).map((q, i) => plainToken(q.id, `pack ${i + 2}`)).join(', ')}.`] : []), 'The Fee Preview shows the current state, not the dates Amazon began using it. The amount counts every per-unit fee line in the files.'], linkedFees: findings.filter((f) => f.sku === c.sku && (f.rule === 'D1' || f.rule === 'D4')).map((f) => f.id) });
    }
  }
  return { findings, explained, unchecked, health };
}
