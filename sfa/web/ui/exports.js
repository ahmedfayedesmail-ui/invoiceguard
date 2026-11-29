// Organised downloads. Same honesty rules as the screen: groups are kept apart, no combined total, the "does not prove" line on every finding.
import { csvRow, clean, evidencePack } from '../../src/export.js';
import { TIERS, tierOf, amountOf, summarise, moneyMap, moneyText, reviewFlags, explain, confidenceText, sortFindings } from './model.js';
import { makeZip } from './zip.js';

const KIND = { confirmed: 'confirmed arithmetic', needs_review: 'arithmetic on your rows, needs your decision, not in confirmed totals', estimate: 'estimate, not a charge in your file', lines: 'total of listed lines, not a claim', held: 'held, not counted' };
const slug = (s) => clean(s ?? '', 40).replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '') || 'none';
const dqText = (r) => (r.dataQuality ?? []).join(' | ') || 'no data-quality problems detected (this does not mean the file is complete)';

export function findingsCsv(report) {
  const head = ['rank', 'group', 'rule', 'sku', 'first_posted_date', 'currency', 'units', 'amount', 'amount_kind', 'confidence', 'needs_human_review', 'title', 'formula', 'why_it_appeared', 'what_this_does_not_prove', 'file_data_quality'];
  const L = [csvRow(head)]; const dq = dqText(report);
  sortFindings(report.findings, 'importance').forEach((f, i) => {
    const a = amountOf(f); const t = tierOf(f);
    L.push(csvRow([i + 1, TIERS[t].label, f.rule, f.sku ?? '', f.firstDay ?? '', a?.currency ?? f.currency ?? '', f.units ?? '', a ? a.value : '', a ? KIND[a.kind] : 'no amount', confidenceText(f), reviewFlags(f, report).join(' | '), f.title, f.formula, explain(f).why, f.doesNotProve, dq]));
  });
  const s = summarise(report);
  if (s.legacy) L.push(csvRow(['', 'NO SUBTOTALS', '', '', '', '', '', '', 'This engine version does not give per-group totals. Use the per-finding amounts and the group column. Do not add them up.', '', '', '', '', '', '', dq]));
  else for (const k of ['confirmed', 'needs_review', 'estimate']) for (const [c, v] of Object.entries(s.tiers[k].money ?? {})) L.push(csvRow(['', 'SUBTOTAL ' + TIERS[k].label.toUpperCase(), '', '', '', c, '', v, k === 'confirmed' ? 'upper bound, findings can overlap, not a refund' : 'never add to the confirmed subtotal', '', '', '', '', '', '', dq]));
  L.push(csvRow(['', 'NOTE', '', '', '', '', '', '', '', '', '', 'Read file_data_quality before using any number here', 'Evidence from your own file. Not a ruling. Does not show that a refund is due.', '', '', dq]));
  return L.join('\n') + '\n';
}

export function reportMarkdown(report, meta = {}) {
  const L = []; const h = report.health; const S = summarise(report); const s = S.tiers;
  L.push('# Fee check report', '', 'Calculated in your browser from the files you loaded. Nothing was sent anywhere. This is evidence for your own case. It is not a ruling and does not show that Amazon owes you money.', '');
  if (meta.synthetic) L.push('**SYNTHETIC demo data. Not a real seller file.**', '');
  if (report.dataQuality?.length) L.push('## Read this first: problems with your file', ...report.dataQuality.map((d) => '- ' + clean(d, 600)), '');
  L.push('## Summary', '');
  for (const k of Object.keys(TIERS)) { const m = s[k].money ? moneyMap(s[k].money) : null; L.push(`- ${TIERS[k].label}: ${s[k].count} finding(s)${m ? ', ' + m + (k === 'confirmed' ? ' (upper bound, findings can overlap)' : ' (kept apart from confirmed)') : ''}`); }
  if (S.legacy) L.push('', 'This engine version gives no per-group totals, so none are shown. Per-finding amounts below are not to be added up.');
  L.push('', 'The groups are never added together, and currencies are never added together. ' + clean(report.totals?.note ?? report.totalsNote ?? '', 400), '');
  for (const k of Object.keys(TIERS)) {
    const list = sortFindings(report.findings.filter((f) => tierOf(f) === k), 'money'); if (!list.length) continue;
    L.push(`## ${TIERS[k].label}`, '', TIERS[k].meaning, '');
    for (const f of list) {
      const a = amountOf(f), ex = explain(f);
      L.push(`### ${clean(f.title, 300)}`, `- Rule ${f.rule}${f.sku ? ', SKU ' + clean(f.sku, 80) : ''}${f.firstDay ? ', first posted ' + f.firstDay : ''}`, a ? `- Amount: ${moneyText(a.value, a.currency)} (${KIND[a.kind]})` : '- Amount: none calculated', `- Confidence: ${confidenceText(f)}`, `- Formula: ${clean(f.formula, 700)}`, `- Why it appeared: ${clean(ex.why, 500)}`, `- Rows: ${f.refsTotal} (line numbers are in the evidence file)`);
      const rf = reviewFlags(f, report); if (rf.length) L.push('- Needs human review:', ...rf.map((x) => '  - ' + clean(x, 400)));
      if (f.deadline) L.push(`- Deadline from the window you entered: ${f.deadline.date}. ${clean(f.deadline.basis, 300)}`);
      L.push(`- What this does not prove: ${f.doesNotProve}`, `- Next step: ${ex.next}`, '');
    }
  }
  if (!report.findings.length) L.push('No findings. That does not mean there are no errors. See what could not be checked below.', '');
  if (report.explained.length) L.push('## Seen but not flagged', ...report.explained.map((e) => '- ' + clean(e.text, 400)), '');
  if (report.unchecked.length) L.push('## What could not be checked', ...report.unchecked.slice(0, 200).map((u) => `- ${u.rule} ${clean(u.sku ?? '', 80)}: ${clean(u.reason, 300)}`), report.unchecked.length > 200 ? `- ... and ${report.unchecked.length - 200} more` : '', '');
  L.push('## Report health', `- Rules run: ${h.rulesRun.join(', ') || 'none'}`, ...h.rulesNotRun.map((n) => `- Not run (${n.rules.join(', ')}): ${clean(n.reason, 300)}`), ...h.rejected.map((n) => `- File ${n.file + 1} rejected: ${clean(n.message, 300)}`), ...h.notes.map((n) => '- ' + clean(n, 300)), ...h.blindSpots.map((n) => '- Blind spot: ' + clean(n, 300)), `- Line dictionary: ${h.dictionary}`, '');
  return L.join('\n');
}

const README = (n, synthetic) => `Evidence folder from Settlement Fee Auditor (prototype)
${synthetic ? '\nSYNTHETIC demo data. Not a real seller file.\n' : ''}
Everything here was calculated in your browser from the files you loaded. Nothing was sent anywhere.

  report.md        the full report, grouped by how solid each finding is
  findings.csv     one row per finding, same groups, open it in a spreadsheet
  evidence/        one folder per finding (${n}): the original rows from your file (evidence.csv)
                   and paste-ready text for a question to Amazon (case-text.txt)

How to read it: "Confirmed arithmetic" amounts come only from rows in your file. "Estimates" depend on a number that is not a charge in your file. "Suspicion to review" has no amount. "Held" findings come from a file that does not add up and are not counted. None of this shows that Amazon made an error or that a refund is due.
`;

/** Returns { name, bytes, entries }. */
export function evidenceZip(report, settlements, meta = {}) {
  const order = sortFindings(report.findings, 'importance'); const entries = [];
  entries.push({ name: 'README.txt', text: README(order.length, meta.synthetic) }, { name: 'report.md', text: reportMarkdown(report, meta) }, { name: 'findings.csv', text: findingsCsv(report) });
  order.forEach((f, i) => { const pack = evidencePack(report, f, settlements); const dir = `evidence/${String(i + 1).padStart(2, '0')}-${f.rule}-${slug(f.sku)}/`; entries.push({ name: dir + 'evidence.csv', text: pack.csv }, { name: dir + 'case-text.txt', text: pack.text }); });
  return { name: 'fee-evidence.zip', bytes: makeZip(entries), entries: entries.map((e) => e.name) };
}
