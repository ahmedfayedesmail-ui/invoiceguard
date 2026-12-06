// One self-contained evidence document for a process figure. Same shape as the money evidence file:
// banner, source with fingerprint, figures with their calculation, the rows behind them (all of them), refused rows, what it does not prove, footer.
// Inline styles only, no script, no external request. Every value from data is escaped.
import { eventIds } from './event-id.js';
import { buildEvidenceFile } from '../report/evidence-file.js';
const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const STYLE = ':root{color-scheme:light}body{margin:0 auto;max-width:860px;padding:40px 28px 64px;font:15px/1.55 -apple-system,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;color:#16202b;background:#fff}h1{font-size:24px;margin:0 0 4px}h2{font-size:17px;margin:32px 0 8px;border-bottom:1px solid #dde3ea;padding-bottom:6px}h3{font-size:15px;margin:0 0 2px;color:#3c4a59;font-weight:600}p{margin:6px 0}.muted{color:#5b6b7c}.note{color:#5b6b7c;font-size:13px}.amount{font-size:22px;font-weight:600;margin:2px 0}.figure{border:1px solid #dde3ea;border-radius:8px;padding:12px 14px;margin:10px 0}table{width:100%;border-collapse:collapse;font-size:13.5px;margin-top:8px}th{text-align:left;font-size:11.5px;text-transform:uppercase;letter-spacing:.04em;color:#5b6b7c;border-bottom:1px solid #dde3ea;padding:6px 8px}td{border-bottom:1px solid #eef2f6;padding:6px 8px;vertical-align:top}.num{text-align:right;white-space:nowrap}.synthetic{background:#fff4d6;border:1px solid #e6c86a;padding:8px 12px;border-radius:6px;font-weight:600}code{font-family:ui-monospace,Menlo,monospace;font-size:12.5px;background:#f4f6f8;padding:1px 5px;border-radius:4px}footer{margin-top:36px;border-top:1px solid #dde3ea;padding-top:10px;font-size:12.5px;color:#5b6b7c}@media print{body{max-width:none;padding:0}.figure,table{break-inside:avoid}}';
export const DEFINITIONS = [
  'Median wait: the middle value of the waits between two steps, one wait per order. With an even number of waits, the average of the two middle values, rounded to a millisecond.',
  '90th percentile: the wait that 9 in 10 orders did not exceed, taken by nearest rank.',
  'Waits are measured between two moments of the same kind, for example both with a time of day.',
];
export const PROCESS_LIMITS = [
  'A process log records that an event happened and when. It does not say why an order waited or repeated, and this document gives no cause.',
  'The file does not say which of two events at the very same moment came first. The order inside such a moment is unknown and is listed alphabetically by convention.',
  'A wait is measured between two moments of the same kind. Waits that mix a day-only date with a time of day are refused, not rounded.',
  'This document shows no money. A repeated step is a count of lines, not a loss.',
  'An event id identifies the event, not the row: it digests the order, the step, the time and a count among identical events of that order. If a re-export drops one of two identical events, the pair collapses to one id, so an id that disappears means an identical event was removed. An event whose step, time or order changes is a different event with a different id, not a corrected one. Row numbers are provenance and are not in the id.',
  'Rows are listed as the file gave them. Nothing was checked against any other file, system or real order.',
];
/**
 * processEvidenceHtml(...) renders a process figure through the shared skeleton (src/report/evidence-file.js).
 * figure: { title, statement, items, total }. items must be ALL of them: a sample is refused.
 */
export function processEvidenceHtml(o) {
  const f = o.figure;
  if (!f || !Array.isArray(f.items) || f.items.length !== f.total) throw new Error('The evidence file lists every order behind a figure, not a sample.');
  const byLine = new Map(o.log.events.map((e) => [e.source.line, e])); const ids = eventIds(o.log.events);
  const iso = (ms) => new Date(ms).toISOString().replace('.000Z', 'Z');
  const rows = f.items.flatMap((it) => it.rows.map((r) => { const e = byLine.get(r.line); return { row: r.line, lineId: e ? ids.get(e).id : 'unknown', cells: [
    { label: 'Order', value: it.caseId }, { label: 'Step', value: e ? e.activity : '' }, { label: 'Time (UTC)', value: e ? iso(e.timestamp) : '' }, { label: 'Money line', value: 'no money line' }, { label: 'Wait', value: it.waitMs != null ? it.waitMs + ' ms' : '' }] }; }));
  return buildEvidenceFile({ title: `${f.title} - ${o.fileName}`, synthetic: true, generatedAt: o.producedAt,
    source: [{ label: 'File', value: o.fileName }, { label: 'File fingerprint', value: o.fingerprint, code: true }, ...(o.fingerprintNote ? [{ label: 'What was hashed', value: o.fingerprintNote }] : []),
      { label: 'Rows in the file', value: String(o.rowsInFile) }, { label: 'Rows read', value: String(o.rowsRead) }, { label: 'Rows refused', value: String(o.rowsRefused) }],
    figure: { statement: f.statement, definition: DEFINITIONS.join(' '), calculation: `Covers ${f.total} orders. All ${f.total} are listed below, not a sample.` },
    rows, refusals: o.refused ?? [], limits: [...PROCESS_LIMITS, ...(o.extraLimits ?? [])] });
}
