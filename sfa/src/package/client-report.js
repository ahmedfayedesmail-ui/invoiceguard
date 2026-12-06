// Client report (B5): one readable document an accountant can hand to a client, built from the same facts as report.md.
// It adds no number: every figure is the gate's, per currency, and the wording of each headline is summaryOf's. It carries no verdict words:
// a list with nothing in it says what could not be checked, never that the fees are fine.
import { exportView } from '../report/view.js';
import { resolveTotals } from '../report/totals.js';
import { summaryOf } from '../report/summary.js';
import { partialInfo } from '../report/partial.js';
import { claimStateOf, STATE_TEXT, STATE_WORD, filingStateOf } from '../report/state.js';
import { formatMinor, toMinor } from '../report/money.js';
import { figureFor } from '../report/figure.js';
import { titleText, skuText, clean, mdText, dataText, nounFor } from '../report/text.js';
import { nextStep } from '../report/next-step.js';
import { refsOf, neutralFileName } from '../report/sources.js';
import { limitsFor, limitLine } from '../report/limits.js';
import { KNOWN } from '../dictionary.js';
import { TOOL } from '../report/version.js';

export const GRADE_TEXT = {
  full: 'Full grade. Built from the whole files, which were loaded again and checked against the SHA-256 recorded for them. Every row quoted in the evidence files is the row at that line in those files.',
  excerpt: 'Excerpt grade. Built from the lines each finding cites, kept with the SHA-256 of the whole files. The whole files were not loaded for this package, so a reader cannot check the rest of them from here. Where a figure needs lines the finding does not cite, it was rebuilt when the whole files were last loaded and that result is carried, not re-checked. The carried result is not signed: anyone who can change the stored excerpt can change what it says, and this package cannot show that.',
};
const ONE_LINE = (s, n) => clean(s, n);

/** The plain-text model: no markup. Renderers add their own escaping. */
export function clientReportModel(report, { book, generatedAt, meta, files = [], inputs = [], detailCap, totals } = {}) {
  const view = exportView(report, book, { generatedAt });
  const findings = view.findings ?? []; const resolved = totals ?? resolveTotals(view);
  const sm = summaryOf(view, { book, totals: resolved, generatedAt }); const part = partialInfo(view, book);
  const cap = Number.isInteger(detailCap) ? detailCap : Infinity;
  const byCur = new Map();
  findings.forEach((f, i) => {
    const rank = i + 1; const state = claimStateOf(f); const cur = String(f.currency ?? '').toUpperCase() || 'no currency';
    const next = nextStep(f, { rank, state, fileNames: book.all().map((e) => e.fileName), generatedAt, detailCap: cap });
    const refs = refsOf(f, book);
    // One definition: figure.js decides the amount. It refuses two different amounts, a money field that is not a number, a currency that is not three
    // letters and an amount not exact in minor units. A refused figure is never printed as an amount; the cell says so in words instead.
    const fg = figureFor(f, state); const refusedHere = fg.status === 'refused';
    // A figure with no stated currency is printed with the amount and the words report.md uses, never as a blank beside a currency label.
    const noCur = fg.status === 'ok' && fg.currency == null; const dupHeld = (f.holds ?? []).some((h) => h.dupLines || h.nearDupLines);
    const noCurText = (major) => `${formatMinor(toMinor(major, null), null)} (no currency stated)`;
    const moneyExact = typeof f.money === 'number' && /^[A-Z]{3}$/.test(cur) ? toMinor(f.money, cur) : null;
    const hasMoney = (state === 'claimable' || state === 'needs_review') && typeof f.money === 'number' && /^[A-Z]{3}$/.test(cur) && !dupHeld && !(refusedHere && moneyExact !== null);
    // Fail closed (NS): a figure that cannot be held exactly is named, never printed blank beside a currency.
    const moneyMinor = hasMoney ? moneyExact : null;
    const extraExact = typeof f.extraMoney === 'number' && /^[A-Z]{3}$/.test(cur) ? toMinor(f.extraMoney, cur) : null;
    const extraMinor = refusedHere ? null : extraExact;
    const row = { no: rank, rule: f.rule ?? '', what: ONE_LINE(titleText(f, rank, 300, KNOWN), 300), sku: f.sku ? ONE_LINE(skuText(f.sku, rank), 80) : '', state, stateWord: STATE_WORD[state] ?? '', stateText: STATE_TEXT[state] ?? '', filing: filingStateOf(f) ?? '', amount: noCur && fg.source === 'money' && !dupHeld ? noCurText(fg.major) : hasMoney ? (moneyMinor == null ? `cannot be stated exactly (${cur}), so no amount is given` : `${formatMinor(moneyMinor, cur)} ${cur}`) : (refusedHere && f.money != null && (state === 'claimable' || state === 'needs_review') ? `no amount is given: ${fg.why}` : ''), estimate: noCur && fg.source === 'extraMoney' ? noCurText(fg.major) : typeof f.extraMoney === 'number' && /^[A-Z]{3}$/.test(cur) ? (extraExact == null ? `cannot be stated exactly (${cur}), so no amount is given` : (refusedHere ? `no amount is given: ${fg.why}` : `${formatMinor(extraMinor, cur)} ${cur}`)) : (refusedHere && f.extraMoney != null ? `no amount is given: ${fg.why}` : ''), estimateLabel: state === 'estimate_only' ? 'estimate' : state === 'advisory' ? 'cost observation' : 'listed, not counted', rows: refs.length, evidence: rank <= cap ? `evidence-${rank}.csv` : '', next: ONE_LINE(next.action, 400), timing: ONE_LINE(next.deadlineText, 300), formula: ONE_LINE(f.formula, 500), doesNotProve: ONE_LINE(f.doesNotProve, 400) };
    if (!byCur.has(cur)) byCur.set(cur, []); byCur.get(cur).push(row);
  });
  const ruleSet = [...new Set(findings.map((f) => f?.rule))];
  const lim = [...new Map(ruleSet.flatMap((r) => limitsFor(r, report?.params)).map((l) => [l.id, l])).values()].map((l) => ONE_LINE(limitLine(l), 600));
  return {
    title: 'Amazon settlement fee findings', clientRef: meta.clientRef, clientName: meta.clientName ? dataText(meta.clientName, 80) : '', preparedBy: meta.preparedBy ? dataText(meta.preparedBy, 80) : '', officeName: meta.officeName ? dataText(meta.officeName, 80) : '', period: meta.period, grade: meta.grade, gradeText: GRADE_TEXT[meta.grade] ?? '',
    generatedAt, tool: `${TOOL.name} ${TOOL.version}`,
    inputs: inputs.map((i) => ({ name: neutralFileName(i.source, i.file, i.fileName), sha256: i.sha256, lines: i.lines, bytes: i.bytes })),
    summary: Object.entries(sm.byCurrency).map(([cur, v]) => ({ currency: cur, headline: ONE_LINE(v.headline, 900), deadline: v.deadline ? ONE_LINE(v.deadline.text, 500) : '' })),
    summaryNote: sm.note ? ONE_LINE(sm.note, 500) : '',
    warnings: [...(part.partial ? [ONE_LINE(part.sentence, 900)] : []), ...(sm.warnings?.dataQuality ?? []).map((t) => ONE_LINE(t, 600))],
    groups: [...byCur.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([currency, rows]) => ({ currency, rows })),
    limits: lim, unchecked: (report?.unchecked ?? []).length,
    files: files.map((f) => ({ name: f.name, what: ONE_LINE(f.what ?? '', 300) })),
    notShown: [
      'This is arithmetic on rows in the files listed above. It is not the view Amazon takes of those charges and it does not show that Amazon owes anything.',
      'Nothing has been filed, sent or claimed. No sign-off record is part of this package.',
      'Amounts in different currencies are never added together and nothing is converted.',
      'A figure marked needs review waits for a person to decide. An estimate is never counted in any other figure.',
    ],
  };
}

export function clientReportMarkdown(m) {
  const L = []; const t = (s, n = 900) => mdText(s, n);
  L.push(`# ${t(m.title)}`, '');
  L.push(`- Client reference: ${t(m.clientRef, 40)}${m.clientName ? `, ${t(m.clientName, 80)}` : ''}`, `- Period: ${t(m.period, 40)}`, `- Package grade: **${m.grade}**`);
  if (m.officeName) L.push(`- Prepared by office: ${t(m.officeName, 80)}`);
  if (m.preparedBy) L.push(`- Prepared by: ${t(m.preparedBy, 80)} (a name typed by the office; not a signature)`);
  L.push(`- Generated: ${t(m.generatedAt, 40)} with ${t(m.tool, 80)}`, '', t(m.gradeText, 700), '');
  if (m.warnings.length) { L.push('## Read this first', ''); for (const w of m.warnings) L.push(`- ${t(w)}`); L.push(''); }
  L.push('## Summary', '');
  if (!m.summary.length) L.push('- No money figure could be placed in a currency total.');
  for (const s of m.summary) { L.push(`- ${t(s.currency, 6)}: ${t(s.headline)}`); if (s.deadline) L.push(`- ${t(s.currency, 6)}: ${t(s.deadline)}`); }
  if (m.summaryNote) L.push('', t(m.summaryNote, 500));
  L.push('', '## Findings', '');
  if (!m.groups.length) L.push('No findings were produced. That does not mean there is nothing to find: see what could not be checked in report.md.', '');
  for (const g of m.groups) {
    L.push(`### ${t(g.currency, 12)}`, '', '| No. | Finding | State | Amount | Rows | Evidence | Next step |', '|---|---|---|---|---|---|---|');
    for (const r of g.rows) L.push(`| ${r.no} | ${t(r.what, 300)}${r.sku ? ` (SKU ${t(r.sku, 60)})` : ''} | ${t(r.stateWord, 60)} | ${t(r.amount || (r.estimate ? `${r.estimateLabel} ${r.estimate}` : 'none'), 60)} | ${r.rows} | ${t(r.evidence || 'in findings.csv only', 40)} | ${t(r.next, 400)} |`);
    L.push('');
    for (const r of g.rows) L.push(`- Finding ${r.no}, how the figure is built: ${t(r.formula, 500)} What it does not prove: ${t(r.doesNotProve, 400)}`);
    L.push('');
  }
  if (m.limits.length) { L.push('## Limits that change how to read these findings', ''); for (const l of m.limits) L.push(`- ${t(l, 600)}`); L.push(''); }
  L.push('## What this does not show', ''); for (const s of m.notShown) L.push(`- ${t(s, 300)}`); L.push('');
  L.push('## Files this report was built from (SHA-256)', ''); for (const i of m.inputs) L.push(`- ${t(i.name, 60)}: ${i.sha256}, ${i.lines} lines, ${i.bytes} bytes`);
  L.push('', '## Files in this package', ''); for (const f of m.files) L.push(`- ${t(f.name, 60)}: ${t(f.what, 300)}`);
  return L.join('\n') + '\n';
}

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
/** One self-contained page: no script, no remote resource, no form. Print it or save it as PDF from the browser. */
export function clientReportHtml(m) {
  const h = []; const e = esc;
  h.push('<!doctype html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'"><meta name="viewport" content="width=device-width,initial-scale=1">', `<title>${e(m.title)} - ${e(m.clientRef)} - ${e(m.period)}</title>`,
    '<style>body{font:14px/1.5 system-ui,Arial,sans-serif;max-width:60rem;margin:2rem auto;padding:0 1rem;color:#111}table{border-collapse:collapse;width:100%}th,td{border:1px solid #999;padding:.3rem .5rem;text-align:left;vertical-align:top}th{background:#eee}.grade{border:2px solid #111;padding:.5rem 1rem}code{font-size:12px}@media print{body{margin:0}}</style></head><body>');
  h.push(`<h1>${e(m.title)}</h1><p>Client reference: ${e(m.clientRef)}${m.clientName ? `, ${e(m.clientName)}` : ''}<br>Period: ${e(m.period)}`);
  if (m.officeName) h.push(`<br>Prepared by office: ${e(m.officeName)}`);
  if (m.preparedBy) h.push(`<br>Prepared by: ${e(m.preparedBy)} (a name typed by the office; not a signature)`);
  h.push(`<br>Generated: ${e(m.generatedAt)} with ${e(m.tool)}</p>`, `<p class="grade"><strong>Package grade: ${e(m.grade)}.</strong> ${e(m.gradeText)}</p>`);
  if (m.warnings.length) h.push('<h2>Read this first</h2><ul>' + m.warnings.map((w) => `<li>${e(w)}</li>`).join('') + '</ul>');
  h.push('<h2>Summary</h2><ul>' + (m.summary.length ? m.summary.map((s) => `<li><strong>${e(s.currency)}</strong>: ${e(s.headline)}${s.deadline ? ` ${e(s.deadline)}` : ''}</li>`).join('') : '<li>No money figure could be placed in a currency total.</li>') + '</ul>');
  if (m.summaryNote) h.push(`<p>${e(m.summaryNote)}</p>`);
  h.push('<h2>Findings</h2>');
  if (!m.groups.length) h.push('<p>No findings were produced. That does not mean there is nothing to find: see what could not be checked in report.md.</p>');
  for (const g of m.groups) {
    h.push(`<h3>${e(g.currency)}</h3><table><thead><tr><th>No.</th><th>Finding</th><th>State</th><th>Amount</th><th>Rows</th><th>Evidence</th><th>Next step</th></tr></thead><tbody>`);
    for (const r of g.rows) h.push(`<tr><td>${r.no}</td><td>${e(r.what)}${r.sku ? ` (SKU ${e(r.sku)})` : ''}</td><td>${e(r.stateWord)}</td><td>${e(r.amount || (r.estimate ? `${r.estimateLabel} ${r.estimate}` : 'none'))}</td><td>${r.rows}</td><td>${e(r.evidence || 'in findings.csv only')}</td><td>${e(r.next)}</td></tr>`);
    h.push('</tbody></table><ul>' + g.rows.map((r) => `<li>Finding ${r.no}, how the figure is built: ${e(r.formula)} What it does not prove: ${e(r.doesNotProve)}</li>`).join('') + '</ul>');
  }
  if (m.limits.length) h.push('<h2>Limits that change how to read these findings</h2><ul>' + m.limits.map((l) => `<li>${e(l)}</li>`).join('') + '</ul>');
  h.push('<h2>What this does not show</h2><ul>' + m.notShown.map((s) => `<li>${e(s)}</li>`).join('') + '</ul>');
  h.push('<h2>Files this report was built from (SHA-256)</h2><ul>' + m.inputs.map((i) => `<li>${e(i.name)}: <code>${e(i.sha256)}</code>, ${i.lines} lines, ${i.bytes} bytes</li>`).join('') + '</ul>');
  h.push('<h2>Files in this package</h2><ul>' + m.files.map((f) => `<li>${e(f.name)}: ${e(f.what)}</li>`).join('') + '</ul></body></html>');
  return h.join('\n') + '\n';
}
