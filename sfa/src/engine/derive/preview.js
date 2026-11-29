// derive/preview: parse the Fee Preview, key it by SKU, hold ambiguous SKUs, coverage warnings. Feeds D3, D4, D9.
import { parseFeePreview } from '../../parse.js';
import { plainToken, plainList, pl, vb } from '../shared.js';

export function derivePreview(c) {
  const { input, health, files, curs, fee, series } = c;
  let preview = null;
  if (input.feePreview) { preview = parseFeePreview(input.feePreview); if (!preview.ok) { health.rulesNotRun.push({ rules: ['D3', 'D4'], whatWouldUnlockIt: 'Upload the Fee Preview report as downloaded from Seller Central.', reason: preview.message }); preview = null; } }
  else health.rulesNotRun.push({ rules: ['D3', 'D4'], whatWouldUnlockIt: 'Upload the Fee Preview file for the same period.', reason: 'No Fee Preview file was provided.' });
  // P2-1: a SKU listed for more than one marketplace (or twice with different figures) cannot be matched to a settlement line without guessing, so it is held
  const prevBy = new Map(), ambigPrev = new Set();
  if (preview) { for (const r of preview.rows) { const q = prevBy.get(r.sku); if (q && (q.store !== r.store || q.expectedFee !== r.expectedFee || q.currency !== r.currency || q.longest !== r.longest || q.weight !== r.weight)) ambigPrev.add(r.sku); prevBy.set(r.sku, r); }
    for (const k of ambigPrev) prevBy.delete(k);
    if (ambigPrev.size) health.dataQuality.push(`${pl(ambigPrev.size, 'SKU', 'SKUs')} ${vb(ambigPrev.size, 'appears', 'appear')} in the Fee Preview more than once with different marketplace or figures (for example ${[...ambigPrev].slice(0, 3).map((x, i) => plainToken(String(x), 'SKU ' + (i + 1))).join(', ')}). D3, D4 and D9 are held for ${vb(ambigPrev.size, 'this SKU', 'these SKUs')}, because the tool cannot tell which row belongs to which settlement line.`); }
  if (preview) {
    const feeSkus = new Set([...series.keys()].map((k) => k.split('\u0000')[0])); const miss = [...feeSkus].filter((x) => !prevBy.has(x));
    health.coverage = { ...(health.coverage ?? {}), settlementSkus: feeSkus.size, previewSkus: prevBy.size, settlementSkusMissingFromPreview: miss.length };
    if (feeSkus.size && miss.length === feeSkus.size) health.dataQuality.push(`None of the ${feeSkus.size} SKUs with fee lines in the settlement files appear in the Fee Preview file. It may belong to another account or marketplace, so D3, D4 and D9 will find nothing.`);
    else if (feeSkus.size && miss.length / feeSkus.size >= 0.5) health.dataQuality.push(`${miss.length} of ${feeSkus.size} SKUs with fee lines in the settlement files are not in the Fee Preview file. Checks that need the Fee Preview skip them.`);
    const pcur = [...new Set(preview.rows.map((r) => r.currency).filter(Boolean))]; if (pcur.length && curs.length && !pcur.some((c) => curs.includes(c))) health.dataQuality.push(`The Fee Preview is in ${plainList(pcur, 'currency').join(', ')} but the settlement files are in ${plainList(curs, 'currency').join(', ')}. Charged and expected fees are not compared across currencies.`);
  }
  return { preview, prevBy, ambigPrev };
}
