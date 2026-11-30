// Round 2 mutations (near-duplicate hold, held-duplicate csv, pair supplement, fileWording, no-total wording). Each must be caught by a test in test/final-review or test/e-web.
export default [
  { id: 970, m: ['round2 A: the near-duplicate hold is switched off', 'src/engine/index.js', 'if (nearDup.size) for (const f of findings)', 'if (false) for (const f of findings)'] },
  { id: 971, m: ['round2 A: the near-duplicate key includes the posted day again', 'src/engine/index.js', "const k = [x.type, x.orderId, x.orderItemCode, x.sku, x.amountType, x.desc, x.amount, x.currency].join('|'); const n = (nearSeen", "const k = [x.type, x.orderId, x.orderItemCode, x.sku, x.amountType, x.desc, x.amount, x.currency, x.day].join('|'); const n = (nearSeen"] },
  { id: 972, m: ['round2 B: findings.csv prints the amount of a held-duplicate figure', 'src/report/findings-csv.js', "const dupHeld = (f.holds ?? []).some((h) => h.dupLines || h.nearDupLines);", 'const dupHeld = false;'] },
  { id: 973, m: ['round2 3: every pair counts as supplied', 'src/ingest/dictionary.js', 'const suppKnown = SUPP.has(', 'const suppKnown = !SUPP.has('] },
  { id: 974, m: ['round2 2: fileWording length cap removed', 'src/engine/shared.js', 'v.length <= 48 &&', 'v.length <= 4800 &&'] },
  { id: 975, m: ['round2 2: fileWording accepts domain shapes', 'src/engine/shared.js', '&& !/[A-Za-z0-9]\\.[A-Za-z]{2,}|^www/i.test(v)', ''] },
  { id: 976, m: ['round2 P1-1: a partial run is told the file adds up', 'web/ui/claim.js', "report?.partial === false ? ' The file adds up and no file problem is reported.' : ''", "report?.partial !== true ? ' The file adds up and no file problem is reported.' : ''"] },
  { id: 977, m: ['round2 B: the report.md Money line drops the double-counted label', 'src/report/report-md.js', "(f.holds ?? []).some((h) => h.dupLines || h.nearDupLines) ? '; may be double counted, unverified'", "false ? '; may be double counted, unverified'"] },
  { id: 978, m: ['round2 B: the totals lines drop the double-counted label', 'src/report/dup-label.js', "return n ? ` ${n === 1", "return false ? ` ${n === 1"] },
  { id: 979, m: ['round2 D10: an unclassifiable refund row no longer silences D10', 'src/engine/rules/d10-refund-fee.js', "const why = g.unknownRefundish.length ?", "const why = false ?"] },
  { id: 980, m: ['round2 D10: a fee refund line no longer stops D10 (the fee-class check)', 'src/engine/rules/d10-refund-fee.js', "if (!g.refunds.length || !g.fees.length || g.refundFees.length) continue;", "if (!g.refunds.length || !g.fees.length) continue;"] },
  { id: 981, m: ['round2 D10: mixed currencies on the order line are compared as one', 'src/engine/rules/d10-refund-fee.js', "new Set([...g.fees, ...g.refunds, ...g.refundish].map(cleanCur)).size !== 1 ||", "false ||"] },
  { id: 982, m: ['round2 D10: Adjustment and other-transaction rows are no longer refund-ish', 'src/engine/rules/d10-refund-fee.js', "/adjust|other/i.test(String(x.type ?? ''))", "/zzzz/i.test(String(x.type ?? ''))"] },
  { id: 983, m: ['round2 B: a held-duplicate finding prints the unlabelled "charges of" figure again', 'src/report/state.js', "if ((f?.holds ?? []).some((h) => h.dupLines || h.nearDupLines)) return word;", "if (false) return word;"] },
  { id: 984, m: ['round2 B: the report.md formula line drops the held-duplicate label', 'src/report/report-md.js', "${(f.holds ?? []).some((h) => h.dupLines || h.nearDupLines) ? ' (the amount may be double counted, unverified)' : ''}`);", "${false ? ' (the amount may be double counted, unverified)' : ''}`);"] },
  { id: 985, m: ['round2 P2: the "could not be checked" line prints the SKU without mdText', 'src/report/report-md.js', "u.sku ? mdText(skuText(u.sku, index + 1), 80) : ''", "u.sku ? skuText(u.sku, index + 1) : ''"] },
];
