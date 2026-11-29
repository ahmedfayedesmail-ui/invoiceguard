// Mutation manifest. Each entry: id (global order, stable), m = [name, file, anchor text (must occur exactly once), replacement].
// Owner edits anchors here when moving code; the runner fails on an anchor that is not found exactly once.
export default [
  { id: 1, m: ['P2-1 ambiguous preview SKUs decided by last row again', 'src/engine/derive/preview.js', 'if (q && (q.store !== r.store ||', 'if (false && (q.store !== r.store ||'] },
  { id: 5, m: ['P2-4 unverified files still claimable', 'src/gate/apply.js', 'if (unverifiedFiles.length) { const uv', 'if (false) { const uv'] },
  { id: 6, m: ['P2-4 reliable ignores unverified files', 'src/engine/index.js', 'reliable: badFiles.length === 0 && unverifiedFiles.length === 0', 'reliable: badFiles.length === 0'] },
  { id: 7, m: ['P2-5 surcharge rate 0 accepted', 'src/engine/rules/d6-surcharge.js', 'Number(sc.ratePct) > 0 && Number(sc.ratePct) <= 50', 'Number(sc.ratePct) >= 0 && Number(sc.ratePct) <= 50'] },
  { id: 10, m: ['P3 D9 currency mismatch accepted', 'src/engine/derive/pack.js', 'packV.pack.currency && curs.length && !curs.includes(packV.pack.currency)', 'false'] },
  { id: 11, m: ['P3 D9 non-positive estimate shown', 'src/engine/rules/d9-tier-crossing.js', 'if (!(delta > 0)) {', 'if (false) {'] },
  { id: 12, m: ['P1-2 D1 segmenter re-sorts the whole segment per row (quadratic)', 'src/engine/derive/steps.js', 'seg.push(x); rm.add(x.unit); level = rm.median(); i++; continue; }', 'seg.push(x); rm.add(x.unit); level = median(seg.map((r) => r.unit)); i++; continue; }'] },
  { id: 17, m: ['S1 findings of a bad file stay claimable', 'src/gate/apply.js', 'if ([...fl].some((x) => bad.has(x)))', 'if (false)'] },
  { id: 18, m: ['S2 skipped-row note off', 'src/engine/derive/load.js', 'if (sk) dq.push(', 'if (false) dq.push('] },
  { id: 19, m: ['S3 baseline guard off', 'src/engine/rules/d1-unit-fee-step.js', 's.prev.level < p.baselineMinRatioPct / 100 * s.seg.level', 'false'] },
  { id: 20, m: ['S4 refund netting off (D1)', 'src/engine/rules/d1-unit-fee-step.js', 'x.q * (x.unit - s.prev.level) * (1 - x.refFrac), 0); const refLines', 'x.q * (x.unit - s.prev.level), 0); const refLines'] },
  { id: 21, m: ['S6 rename detection off', 'src/engine/derive/fee-lines.js', 'A.last < B.first &&', 'false &&'] },
  { id: 25, m: ['D1 window rule off (spike counts as step)', 'src/engine/derive/steps.js', 'near / win.length >= 0.6', 'near / win.length >= 0'] },
  { id: 26, m: ['D2 global members still reported as SKU findings', 'src/engine/rules/d1-unit-fee-step.js', 'if (globalMembers.has(s)) continue;', ''] },
  { id: 27, m: ['whole-file duplicate upload guard off', 'src/engine/index.js', 'if (dupFiles.length) {', 'if (false) {'] },
  { id: 28, m: ['D5 price-band guard off', 'src/engine/rules/d5-referral-rate.js', '> p.priceBandPct', '> 1e9'] },
  { id: 33, m: ['R3 D9 reports same-tier items', 'src/engine/rules/d3-dimensions.js', 'else if (tf.name !== td.name)', 'else if (true)'] },
  { id: 34, m: ['R3 D9 estimate becomes claimable', 'src/engine/rules/d9-tier-crossing.js', "confidence: 'depends on your numbers and the rule pack', claimable: false", "confidence: 'depends on your numbers and the rule pack', claimable: true"] },
  { id: 35, m: ['R3 claim window range guard off', 'src/gate/apply.js', 'Number(input.claimWindow.days) <= 3650 &&', ''] },
  { id: 37, m: ['R3 Fee Preview coverage warning off', 'src/engine/derive/preview.js', 'if (feeSkus.size && miss.length === feeSkus.size)', 'if (false)'] },
];
