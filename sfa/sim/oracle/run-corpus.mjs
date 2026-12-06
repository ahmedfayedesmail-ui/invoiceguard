#!/usr/bin/env node
// Driver: node run-corpus.mjs <dir with case-*/> > results.json. Uses only oracle.mjs. Settlement files in numeric order.
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { runOracle } from './oracle.mjs';
const dir = process.argv[2]; const res = {};
for (const c of readdirSync(dir).filter((x) => x.startsWith('case-')).sort()) {
  const p = `${dir}/${c}`;
  const fs = readdirSync(p).filter((f) => /^settlement-\d+\.txt$/.test(f)).sort((a, b) => parseInt(a.slice(11)) - parseInt(b.slice(11)));
  const rd = (f) => ({ name: f, text: readFileSync(`${p}/${f}`).toString('utf8') });
  const o = runOracle(fs.map(rd), existsSync(`${p}/fee-preview.txt`) ? rd('fee-preview.txt') : undefined);
  const findings = [];
  for (const [cur, C] of Object.entries(o.currencies)) for (const [st, S] of Object.entries(C.stores)) {
    for (const [sku, k] of Object.entries(S.skus)) for (const s of k.steps) {
      const state = s.status === 'claimable' ? 'claimable' : s.reason === 'NOT_UP_STEP' ? 'not_claimable' : 'needs_review';
      findings.push({ rule: 'fee_step', sku, currency: cur, store: st, firstDay: s.firstDayNew, amountMinor: s.excessMinor, grossMinor: s.excessGrossMinor, state, reason: s.reason, claimableMinor: s.claimableMinor, oldLevel: s.oldLevelMinorPerUnit, newLevel: s.newLevelMinorPerUnit, unitsNew: s.unitsNew, boundaryDayMixed: s.boundaryDayMixed, rows: s.newLines.map((x) => `${x.file}:${x.line}`) });
    }
    for (const g of S.duplicateGroups) findings.push({ rule: 'exact_duplicate', sku: null, currency: cur, store: st, firstDay: null, amountMinor: g.excessMinor, state: 'not_claimable', reason: 'REPORT_ONLY', order: g.order, item: g.item, description: g.description, count: g.count, rows: g.lines.map((x) => `${x.file}:${x.line}`) });
    for (const r of S.refundReversals) findings.push({ rule: 'refund_fee_reversal', sku: r.sku, currency: cur, store: st, firstDay: null, amountMinor: r.amountMinor, state: 'not_claimable', reason: 'CREDIT_REPORT_ONLY', order: r.order, originalFeeFound: r.originalFeeFound, rows: [`${r.file}:${r.line}`] });
  }
  const stores = Object.values(o.currencies).flatMap((C) => Object.entries(C.stores));
  res[c] = { files: o.files, anomalies: o.anomalies, previewRows: o.previewRows, rowCount: stores.reduce((s, [, S]) => s + S.rowCount, 0), claimableTotalMinorByCurrency: Object.fromEntries(Object.entries(o.currencies).map(([cur, C]) => [cur, String(Object.values(C.stores).reduce((s, S) => s + BigInt(S.claimableTotalMinor), 0n))])), findings, oracleFull: o.currencies };
}
process.stdout.write(JSON.stringify(res));
