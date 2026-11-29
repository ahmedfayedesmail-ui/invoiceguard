// D3: dimensions or weight in the Fee Preview versus the seller's declared values. Also queues tier crossings for D9.
import { r2, r4, median, NOT_PROVE, plainToken } from '../shared.js';
import { tierOf, feeOf } from '../../rulepack.js';

export function runD3(c) {
  const { p, input, fee, preview, prevBy, ambigPrev, packV, tierCross } = c;
  const health = { rulesRun: [], rulesNotRun: [], dataQuality: [], notes: [] }, findings = [], explained = [], unchecked = [];
  if (preview && input.declared) {
    health.rulesRun.push('D3');
    const toCm = (v, u) => ({ cm: v, centimeters: v, centimetre: v, centimetres: v, in: v * 2.54, inch: v * 2.54, inches: v * 2.54 })[String(u).toLowerCase()];
    const toKg = (v, u) => ({ kg: v, kilograms: v, kilogram: v, g: v / 1000, grams: v / 1000, lb: v * 0.45359237, lbs: v * 0.45359237, pounds: v * 0.45359237, oz: v * 0.0283495231, ounces: v * 0.0283495231 })[String(u).toLowerCase()];
    for (const d of input.declared) {
      const sku = String(d.sku ?? ''); const pr = prevBy.get(sku);
      if (ambigPrev.has(sku)) { unchecked.push({ rule: 'D3', sku, whatWouldUnlockIt: 'Remove repeated rows of this SKU from the Fee Preview file so each marketplace has one row.', reason: 'This SKU is listed in the Fee Preview more than once with different marketplace or figures, so it is held.' }); continue; }
      if (!pr) { unchecked.push({ rule: 'D3', sku, whatWouldUnlockIt: 'Upload a Fee Preview file that includes this SKU.', reason: 'This SKU is not in the Fee Preview file.' }); continue; }
      const dl = [d.longest, d.median, d.shortest].map((v) => toCm(Number(v), d.dimUnit)); const dw = toKg(Number(d.weight), d.weightUnit);
      const bad = dl.some((v) => v == null || !Number.isFinite(v) || v <= 0 || v > 300) || dw == null || !Number.isFinite(dw) || dw <= 0 || dw > 100;
      if (bad) { unchecked.push({ rule: 'D3', sku, whatWouldUnlockIt: 'Enter your own dimensions and weight for this SKU in a known unit.', reason: 'Your declared dimensions or weight are missing, use an unknown unit, or are outside a plausible range (sides up to 300 cm, weight up to 100 kg). Check the units.' }); continue; }
      const fl = [pr.longest, pr.median, pr.shortest].map((v) => (v == null ? null : toCm(v, pr.dimUnit))); const fw = pr.weight == null ? null : toKg(pr.weight, pr.weightUnit);
      if (fl.some((v) => v == null) || fw == null) { unchecked.push({ rule: 'D3', sku, whatWouldUnlockIt: 'Use a Fee Preview file that carries dimensions, weight and units for this SKU.', reason: 'The Fee Preview row lacks dimensions, weight or a recognised unit.' }); continue; }
      const dsort = [...dl].sort((a, b) => b - a), fsort = [...fl].sort((a, b) => b - a);
      const rel = (a, b) => Math.abs(a - b) / b * 100; const diffs = [];
      const names = ['longest', 'median', 'shortest'];
      dsort.forEach((v, i) => { const e = rel(fsort[i], v); if (e > p.dimTolPct) diffs.push(`${names[i]} side: Fee Preview ${r2(fsort[i])} cm, yours ${r2(v)} cm`); });
      if (packV?.ok) { const tf = tierOf(packV.pack, fl, fw), td = tierOf(packV.pack, dl, dw); if (!tf || !td) unchecked.push({ rule: 'D9', sku, whatWouldUnlockIt: 'Load a rule pack whose tiers cover the dimensions of this item.', reason: 'The dimensions are outside every tier in the loaded rule pack, so no tier could be named.' }); else { const ff = feeOf(tf, fw), df = feeOf(td, dw); if (ff == null || df == null) unchecked.push({ rule: 'D9', sku, whatWouldUnlockIt: 'Load a rule pack whose tier lists the weight band for this item.', reason: 'A weight band that holds this item inside its tier is missing from the loaded rule pack, so its fee was not named and nothing was estimated.' }); else if (tf.name !== td.name) tierCross.push({ sku, tf, td, ff, df, store: pr.store ?? '' }); } }
      const we = rel(fw, dw); if (we > p.dimTolPct) diffs.push(`weight: Fee Preview ${r4(fw)} kg, yours ${r4(dw)} kg`);
      if (diffs.length) {
        const bigger = fw > dw || fsort[0] > dsort[0];
        findings.push({ id: `D3:${sku}`, marketplace: pr.store || null, rule: 'D3', kind: 'dimension_mismatch', sku, firstDay: null, currency: null, money: null, units: null, title: `${plainToken(sku, 'One SKU')}: Amazon's dimensions or weight differ from yours`, formula: diffs.join('; ') + `. Tolerance ${p.dimTolPct}%.` + (pr.store ? ` Amazon's figures are from the Fee Preview row for ${pr.store}.` : ''), confidence: 'depends on your numbers', direction: bigger ? 'Amazon larger than yours (can raise the fee tier)' : 'Amazon smaller than yours', refs: [], refsTotal: 0, refsTruncated: false, doesNotProve: NOT_PROVE.D3, assumptions: ['Your declared values are taken as true.', 'A size tier or weight band can only be named if a dated tier table is loaded. None is loaded, so no money figure is given.'], proposal: 'review', linkedFees: c.findings.filter((f) => f.sku === sku && (f.rule === 'D1' || f.rule === 'D4')).map((f) => f.id) });
      }
    }
  } else if (preview) health.rulesNotRun.push({ rules: ['D3'], whatWouldUnlockIt: 'Enter your own dimensions and weight for the SKU.', reason: 'No declared dimensions were provided.' });
  return { findings, explained, unchecked, health };
}
