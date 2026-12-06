// The evidence file: the document that leaves the building, shared by both lanes.
//
// One skeleton, and a finding that describes itself. The skeleton owns what every evidence document must have - the title
// with source and period, the source block (including exactly what was hashed), the rows table with a line id on every row,
// the refused rows with their reasons, the limits, and the footer. A lane supplies the finding: one figure statement, the
// definition of that figure, its calculation, its check state and the reason when it is not verified.
//
// The money path below (buildMoneyEvidenceFile) is one implementation of that interface, not a second document. A process
// finding passes a statement and a calculation in its own terms and gets the same skeleton.
import { formatMinor } from './money.js';

const esc = (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const grouped = (minor, cur) => { const exact = formatMinor(minor, cur); if (exact === '') return ''; const neg = exact.startsWith('-'); const [w, f] = (neg ? exact.slice(1) : exact).split('.'); const g = w.replace(/\B(?=(\d{3})+(?!\d))/g, ','); return `${neg ? '-' : ''}${f === undefined ? g : g + '.' + f}${cur ? ' ' + cur : ''}`; };

const STATE_WORD = { verified: 'Verified', unverified: 'Not verified', refused: 'No figure' };

// Every evidence document states these, whatever lane produced it. A lane's own limits follow them.
const SHARED_LIMITS = [
  'Only the rows listed above were read. Nothing here was compared with another report, an order or a settlement, so a figure that disagrees with a total elsewhere is not shown here as a disagreement.',
  'Every row this document refused is in no figure, and the reason is stated above. What those rows contain is unknown, so a figure here can be smaller than the file\'s own figure.',
  'This document proves what the file said and what was computed from it. It does not prove that the file is complete, that it covers the period it claims, or that every line in it was meant to be counted.',
  'Each row carries a line id: a digest over the row\'s own meaning, so the same line keeps the same id when the file is exported again with another delimiter, row order or date format. A date written without a time zone is read under an assumed zone, so two exports that assume different zones give different ids for the same wall clock. The id identifies the line, not the charge.',
  'The fingerprint identifies the file this document was produced from. Anyone can check it by hashing the file themselves and comparing; it is not a statement about us.',
];

/**
 * buildEvidenceFile({
 *   title,                       // shown as the document title and heading; name the source and the period
 *   synthetic,                   // true prints the sample label
 *   generatedAt,
 *   source: [{ label, value, code? }],   // what the document was produced from, including what was hashed and how
 *   figure: { statement, definition, calculation?, state?, reason? },
 *   rows: [{ row, lineId, cells: [{ label, value, kind? }] }],   // kind: 'amount' (right-aligned) or 'nowrap'; set by the code that builds the cell, never read back from the column label
 *   refusals: [{ row, column, value, reason }],
 *   limits: [string],
 * }) -> complete HTML string
 */
export function buildEvidenceFile({ title, synthetic = false, generatedAt = null, source = [], figure = null, rows = [], refusals = [], limits = [] } = {}) {
  const heading = title ?? 'Evidence file';
  const sourceRows = source.map((s) => `<tr><th>${esc(s.label)}</th><td>${s.code ? `<code>${esc(s.value)}</code>` : esc(s.value)}</td></tr>`).join('\n');
  const rowHeads = rows.length ? rows[0].cells.map((c) => c.label) : [];
  const rowsHtml = rows.length ? `<table><thead><tr><th>Row</th>${rowHeads.map((h) => `<th>${esc(h)}</th>`).join('')}<th>Line id</th></tr></thead><tbody>
${rows.map((r) => `<tr><td>${esc(r.row)}</td>${r.cells.map((c, i) => { const cls = c.kind === 'amount' ? ' class="num"' : c.kind === 'nowrap' ? ' class="nowrap"' : ''; return `<td${cls}>${esc(c.value)}</td>`; }).join('')}<td class="lineid"><code>${esc(String(r.lineId ?? ''))}</code></td></tr>`).join('\n')}
</tbody></table>` : '<p class="muted">No rows were read.</p>';
  const refusalHtml = refusals.length ? `<table><thead><tr><th>Row</th><th>Column</th><th>Value</th><th>Why it was refused</th></tr></thead><tbody>
${refusals.map((f) => `<tr><td>${esc(f.row)}</td><td>${esc(f.column ?? 'line')}</td><td><code>${esc(f.value ?? '')}</code></td><td>${esc(f.reason)}</td></tr>`).join('\n')}
</tbody></table>` : '';
  const figureHtml = figure ? `<section class="figure">
    <p class="amount">${esc(figure.statement)}</p>
    ${figure.state ? `<p class="state ${esc(figure.state)}">${esc(STATE_WORD[figure.state] ?? figure.state)}${figure.reason ? ` - ${esc(figure.reason)}` : ''}</p>` : ''}
    <p class="note">What this figure is: ${esc(figure.definition)}</p>
    ${figure.calculation ? `<p class="note">How it was computed: ${esc(figure.calculation)}</p>` : ''}
  </section>` : '';

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(heading)}</title>
<style>
 :root { color-scheme: light; }
 body { margin: 0 auto; max-width: 860px; padding: 40px 28px 64px; font: 15px/1.55 -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; color: #16202b; background: #fff; }
 h1 { font-size: 24px; margin: 0 0 4px; } h2 { font-size: 17px; margin: 32px 0 8px; border-bottom: 1px solid #dde3ea; padding-bottom: 6px; }
 p { margin: 6px 0; } .muted { color: #5b6b7c; } .note { color: #5b6b7c; font-size: 13px; }
 .amount { font-size: 22px; font-weight: 600; margin: 2px 0; font-variant-numeric: tabular-nums; }
 .state { font-size: 13px; font-weight: 600; } .state.verified { color: #1d6b3f; } .state.unverified { color: #8a5a00; } .state.refused { color: #8a3a34; }
 .figure { border: 1px solid #dde3ea; border-radius: 8px; padding: 12px 14px; margin: 10px 0; }
 table { width: 100%; border-collapse: collapse; font-size: 13.5px; margin-top: 8px; }
 th { text-align: left; font-size: 11.5px; text-transform: uppercase; letter-spacing: .04em; color: #5b6b7c; border-bottom: 1px solid #dde3ea; padding: 6px 8px; }
 td { border-bottom: 1px solid #eef2f6; padding: 6px 8px; vertical-align: top; }
 .nowrap { white-space: nowrap; }
 .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
 .lineid code { font-size: 10.5px; word-break: break-all; white-space: normal; }
 .synthetic { background: #fff4d6; border: 1px solid #e6c86a; padding: 8px 12px; border-radius: 6px; font-weight: 600; }
 .limits li { margin: 4px 0; } code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12.5px; background: #f4f6f8; padding: 1px 5px; border-radius: 4px; }
 footer { margin-top: 36px; border-top: 1px solid #dde3ea; padding-top: 10px; font-size: 12.5px; color: #5b6b7c; }
 @media print { body { max-width: none; padding: 0; } .figure, table { break-inside: avoid; } }
</style></head>
<body>
<h1>${esc(heading)}</h1>
<p class="muted">Every figure below names what produced it, and every row says where it came from.</p>
${synthetic ? '<p class="synthetic">Sample data. These rows were made up to test the product. They are not a real account and say nothing about real money.</p>' : ''}

<h2>Source</h2>
<table><tbody>
${sourceRows}
</tbody></table>

<h2>The figure</h2>
${figureHtml || '<p class="muted">This document states no figure.</p>'}

<h2>The rows behind the figure</h2>
${rowsHtml}

${refusalHtml ? `<h2>Rows refused, and why</h2>\n${refusalHtml}` : ''}

<h2>What this document does not prove</h2>
<ul class="limits">
${[...SHARED_LIMITS, ...limits].map((l) => `<li>${esc(l)}</li>`).join('\n')}
</ul>

<footer>
<p>Produced by InvoiceGuard${generatedAt ? ' on ' + esc(generatedAt) : ''}. Every figure here is computed from the rows listed above by the calculation stated with it. A row this document refused is in no figure.</p>
</footer>
</body></html>
`;
}

/**
 * buildMoneyEvidenceFile({ file, sha256, records, refusals, limits, synthetic, generatedAt, period })
 * The money lane's implementation of the interface: one figure per currency, the arithmetic in minor units, and a line id
 * on every row.
 */
export function buildMoneyEvidenceFile({ file, sha256, records = [], refusals = [], limits = [], synthetic = false, generatedAt = null, period = null, title = null }) {
  const byCurrency = new Map();
  for (const r of records) {
    const c = r.values.currency ?? null;
    let g = byCurrency.get(c); if (!g) byCurrency.set(c, g = { minor: 0, contributed: [], silent: [] });
    if (r.values.amountMinor == null) g.silent.push(r.source.row); else { g.minor += r.values.amountMinor; g.contributed.push(r); }
  }
  const [currency, group] = [...byCurrency.entries()][0] ?? [null, null];
  const cur = currency;
  const decimals = cur ? (formatMinor(1, cur).split('.')[1]?.length ?? 0) : 0;
  const figure = group && group.contributed.length ? {
    statement: grouped(group.minor, cur),
    definition: `The sum of the ${group.contributed.length} ${group.contributed.length === 1 ? 'row' : 'rows'} in this file with an amount, in ${cur ?? 'minor units'}${cur ? ` (minor unit: ${decimals} decimal place${decimals === 1 ? '' : 's'})` : ''}. No currency was converted and no other currency is included.`,
    calculation: `${group.contributed.map((r) => grouped(r.values.amountMinor, null)).join(' + ')} = ${group.minor} minor units`,
    state: refusals.length || group.silent.length ? 'unverified' : 'verified',
    reason: refusals.length ? `${refusals.length} ${refusals.length === 1 ? 'row was' : 'rows were'} refused, so this is the total of what could be read, not of the file.` : group.silent.length ? `${group.silent.length} ${group.silent.length === 1 ? 'row was' : 'rows were'} read with no amount and ${group.silent.length === 1 ? 'is' : 'are'} not in this figure.` : 'Every row with an amount was read exactly, and this figure is the sum of the rows listed below.',
  } : null;

  const rows = records.map((r) => ({
    row: r.source.row,
    lineId: r.id,
    cells: [
      { label: 'Date', kind: 'nowrap', value: r.values.day ?? '-' },
      { label: 'Reference', kind: 'nowrap', value: r.values.reference ?? '-' },
      { label: 'Counterparty', value: r.values.counterparty ?? '' },
      { label: 'Amount', kind: 'amount', value: r.values.amountMinor == null ? 'not stated' : grouped(r.values.amountMinor, r.values.currency) },
    ],
  }));

  return buildEvidenceFile({
    title: title ?? `${file}${period ? ' - ' + period : ''} - evidence file`,
    synthetic, generatedAt,
    source: [
      { label: 'File', value: file },
      { label: 'File fingerprint (SHA-256 of the bytes read)', value: sha256 ?? 'not recorded', code: true },
      { label: 'Rows in the file', value: String(records.length + refusals.length) },
      { label: 'Rows read', value: String(records.length) },
      { label: 'Rows refused', value: String(refusals.length) },
    ],
    figure,
    rows,
    refusals: refusals.map((f) => ({ row: f.row, column: f.key ?? 'line', value: f.value, reason: f.reason })),
    limits: [
      'Amounts are in the currency written in the file. Nothing was converted, so no two currencies here are comparable and no figure mixes them.',
      ...limits,
    ],
  });
}
