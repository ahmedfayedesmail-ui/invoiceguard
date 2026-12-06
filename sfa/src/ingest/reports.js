// Evidence reports beyond settlement and Fee Preview: Reimbursements, Inventory Ledger (detail), FBA Customer Returns.
// One shared reader path, one spec per report. Pure, no I/O. Column names and signatures come from src/data/report-schemas.js (names only; we found no
// types, units, date formats or value lists, so every type and value list here is UNVERIFIED). Nothing is guessed: unreadable cells are counted by column,
// shifted lines are not read, a wrong or unknown schema is refused with a named code. Values such as event types, reasons and dispositions are kept as Amazon's raw strings.
import { shownList, shown } from './plain.js';
import { readTable } from './reader.js';
import { parseAmount, analyzeConvention, conventionRefusal } from './numbers.js';
import { parseDate } from './dates.js';
import { matchSchemaByHeader, normalizeHeaderCell, getSchema } from '../data/report-schemas.js';
import { count, agree } from '../contracts/plural.js';
import { amountText } from '../report/money.js';

const S = (key) => ({ key, kind: 'str' });
export const REPORT_SPECS = {
  reimbursements: { schemaId: 'fba_reimbursements', source: 'reimbursements', label: 'Reimbursements', limits: { maxRows: 100_000, maxBytes: 30e6 },
    cols: { 'approval-date': { as: 'approval', kind: 'date' }, 'reimbursement-id': { as: 'reimbursementId', kind: 'str' }, 'case-id': { as: 'caseId', kind: 'str' }, 'amazon-order-id': { as: 'orderId', kind: 'str' }, reason: { as: 'reason', kind: 'str' }, sku: { as: 'sku', kind: 'str' }, fnsku: { as: 'fnsku', kind: 'str' }, asin: { as: 'asin', kind: 'str' }, condition: { as: 'condition', kind: 'str' }, 'currency-unit': { as: 'currency', kind: 'str' }, 'amount-per-unit': { as: 'amountPerUnit', kind: 'amount' }, 'amount-total': { as: 'amountTotal', kind: 'amount' }, 'quantity-reimbursed-cash': { as: 'qtyCash', kind: 'uint' }, 'quantity-reimbursed-inventory': { as: 'qtyInventory', kind: 'uint' }, 'quantity-reimbursed-total': { as: 'qtyTotal', kind: 'uint' }, 'original-reimbursement-id': { as: 'originalReimbursementId', kind: 'str' }, 'original-reimbursement-type': { as: 'originalReimbursementType', kind: 'str' } }, drop: ['product-name'] },
  inventory_ledger: { schemaId: 'ledger_detail', source: 'inventory_ledger', label: 'Inventory Ledger (detail)', limits: { maxRows: 500_000, maxBytes: 60e6 },
    cols: { date: { as: 'event', kind: 'date' }, 'date-and-time': { as: 'eventTime', kind: 'date' }, fnsku: { as: 'fnsku', kind: 'str' }, asin: { as: 'asin', kind: 'str' }, msku: { as: 'msku', kind: 'str' }, 'event-type': { as: 'eventType', kind: 'str' }, 'reference-id': { as: 'referenceId', kind: 'str' }, quantity: { as: 'quantity', kind: 'sint' }, 'fulfillment-center': { as: 'fulfillmentCenter', kind: 'str' }, disposition: { as: 'disposition', kind: 'str' }, reason: { as: 'reason', kind: 'str' }, country: { as: 'country', kind: 'str' }, 'reconciled-quantity': { as: 'reconciledQty', kind: 'sint' }, 'unreconciled-quantity': { as: 'unreconciledQty', kind: 'sint' }, store: { as: 'store', kind: 'str' } }, drop: ['title'] },
  customer_returns: { schemaId: 'fba_customer_returns', source: 'customer_returns', label: 'FBA Customer Returns', limits: { maxRows: 100_000, maxBytes: 30e6 },
    cols: { 'return-date': { as: 'returned', kind: 'date' }, 'order-id': { as: 'orderId', kind: 'str' }, sku: { as: 'sku', kind: 'str' }, asin: { as: 'asin', kind: 'str' }, fnsku: { as: 'fnsku', kind: 'str' }, quantity: { as: 'quantity', kind: 'uint' }, 'fulfillment-center-id': { as: 'fulfillmentCenter', kind: 'str' }, 'detailed-disposition': { as: 'detailedDisposition', kind: 'str' }, reason: { as: 'reason', kind: 'str' }, status: { as: 'status', kind: 'str' }, 'license-plate-number': { as: 'licensePlate', kind: 'str' } }, drop: ['product-name', 'customer-comments'], pii: ['customer-comments'] },
};
const INT = { uint: /^\d+$/, sint: /^-?\d+$/ };
const maxLen = 500;

/** parseReport(kind, text, { file, fileName, maxRows, maxBytes }) -> { ok:false, error, message } | { ok:true, rows, stats, unknownColumns, columnsPresent, columnsAbsent } */
export function parseReport(kind, text, opts = {}) {
  const spec = REPORT_SPECS[kind]; if (!spec) return { ok: false, error: 'UNKNOWN_KIND', message: 'Unknown report kind.' };
  const L = spec.label; const lim = { ...spec.limits, ...(opts.maxRows ? { maxRows: opts.maxRows } : {}), ...(opts.maxBytes ? { maxBytes: opts.maxBytes } : {}) };
  if (typeof text !== 'string' || !text.trim()) return { ok: false, error: 'EMPTY', message: `The ${L} file is empty.` };
  if (text.length > lim.maxBytes) return { ok: false, error: 'TOO_LARGE', message: `The ${L} file is larger than the supported size (${Math.round(lim.maxBytes / 1e6)} MB). It was not read.` };
  text = text.replace(/^\uFEFF/, '');
  if (text.slice(0, 4000).includes('\u0000')) return { ok: false, error: 'ENCODING', message: `The ${L} file contains characters a plain text report does not, so it is not being read as text. That happens with a PDF, a spreadsheet, or text saved in a different encoding. Download the report again from Seller Central and add it without opening it in another program.` };
  const table = readTable(text, { delimiter: '\t' }); const recs = table.records;
  if (recs.length - 1 > lim.maxRows) return { ok: false, error: 'TOO_MANY_ROWS', message: `The ${L} file has more than ${lim.maxRows} data lines. It was not read.`, maxRows: lim.maxRows };
  const header = recs[0].cells.map(normalizeHeaderCell);
  if (header.length < 3) {
    // What the first line actually is. Never the cause: a comma export, a title row above the header and a one-column file all look like this.
    const fl = text.slice(0, Math.max(0, text.search(/\r\n|\n|\r/)) || 4000);
    const commas = (fl.match(/,/g) || []).length, semis = (fl.match(/;/g) || []).length;
    const sep = commas >= 2 ? 'commas' : semis >= 2 ? 'semicolons' : null;
    return { ok: false, error: 'NOT_TSV', message: `The first line of the ${L} file has ${header.length <= 1 ? 'a single column' : header.length + ' columns'}${sep ? ' separated by ' + sep : ''}, where the report as downloaded has tab-separated columns. Download it from Seller Central again and add it unopened: re-saving an export in a spreadsheet can change its quoting and number formats, so that is not the fix.` };
  }
  const schema = getSchema(spec.schemaId); const dup = header.filter((h, i) => h && header.indexOf(h) !== i && Object.keys(spec.cols).includes(h));
  if (dup.length) return { ok: false, error: 'DUPLICATE_COLUMN', message: `The ${L} header repeats the column ${shown(dup[0], 1, 'column')}, so it is not clear which one holds the data. The file is not read.` };
  const m = matchSchemaByHeader(header);
  if (m.status === 'refuse' || (m.status === 'match' && m.ids[0] !== spec.schemaId)) return { ok: false, error: 'WRONG_REPORT', message: `This looks like a different Amazon report (${m.ids[0]}), not the ${L} report. It was not read as ${L}.` };
  const missing = schema.requiredColumns.filter((c) => !header.includes(c));
  // A blank label between two named columns means the header was edited; a trailing blank is what a real export carries.
  const blankAt = header.findIndex((h) => h === '');
  const where = blankAt === 0 ? 'at the start of the header row' : 'between two named columns';
  if (blankAt >= 0 && header.slice(blankAt).some((h) => h !== '')) return { ok: false, error: 'BLANK_HEADER', missing, message: `The ${L} header has an empty column label in column ${blankAt + 1}, ${where}, so it is not clear what that column holds. The file is not read.` };
  // A trailing blank label is a trailing tab only when nothing sits under it (C1 D1: the value used to be dropped silently).
  if (blankAt >= 0 && recs.slice(1).some((r) => String(r.cells[blankAt] ?? '').trim() !== '')) return { ok: false, error: 'BLANK_HEADER', missing, message: `The ${L} header has an empty column label in column ${blankAt + 1}, at the end of the header row, and that column holds a value on some lines, so it is not clear what those values are. The file is not read.` };
  if (m.status !== 'match' && missing.length) return { ok: false, error: header.some((h) => Object.keys(spec.cols).includes(h)) ? 'MISSING_COLUMNS' : 'UNKNOWN_SCHEMA', missing, message: `The file does not match the ${L} report: missing ${missing.join(', ')}. It was not read, because guessing the layout could attach numbers to the wrong SKU.` };
  const idx = Object.fromEntries(Object.keys(spec.cols).map((c) => [c, header.indexOf(c)]));
  const piiDropped = (spec.pii ?? []).filter((c) => header.includes(c));
  const unknownColumns = header.filter((h) => h && !(h in spec.cols) && !(spec.drop ?? []).includes(h));
  const amountKeys = Object.keys(spec.cols).filter((c) => spec.cols[c].kind === 'amount' && idx[c] >= 0);
  const body = []; for (let i = 1; i < recs.length; i++) if (recs[i].raw.trim()) body.push(recs[i]);
  // Number convention settled from every amount the parser will read (shifted lines excluded), never guessed.
  const vals = []; for (const r of body) { if (r.cells.length > header.length) continue; for (const c of amountKeys) { const v = r.cells[idx[c]]; if (v) vals.push(v); } }
  const convAnalysis = analyzeConvention(vals);
  const convRefusal = conventionRefusal(convAnalysis, `${L} report`);
  if (convRefusal) return convRefusal;
  const conv = convAnalysis.convention;
  const fileIx = Number.isInteger(opts.file) ? opts.file : 0, fileName = typeof opts.fileName === 'string' ? opts.fileName.slice(0, 200) : '';
  const unreadable = {}, badDate = {}, ambiguousDate = {}; const bump = (o, k) => { o[k] = (o[k] ?? 0) + 1; };
  const rows = []; let longLine = 0; const shifted = [];
  for (const r of body) {
    const c = r.cells; if (c.length > header.length) { longLine++; if (shifted.length < 50) shifted.push(r.line); continue; }
    const row = { source: spec.source, file: fileIx, fileName, line: r.line };
    for (const [col, d] of Object.entries(spec.cols)) {
      if (idx[col] < 0) continue; let v = (c[idx[col]] ?? '').trim(); if (v.length > maxLen) v = v.slice(0, maxLen);
      if (d.kind === 'str') { row[d.as] = v; continue; }
      if (v === '') { row[d.as] = null; if (d.kind === 'date') row[d.as + 'Day'] = null; continue; }
      if (d.kind === 'amount') { const x = parseAmount(v, conv); if (x === null) bump(unreadable, col); row[d.as] = x; }
      else if (d.kind === 'uint' || d.kind === 'sint') { if (INT[d.kind].test(v) && Math.abs(Number(v)) < 1e9) row[d.as] = Number(v); else { bump(unreadable, col); row[d.as] = null; } }
      else if (d.kind === 'date') { const p = parseDate(v); row[d.as + 'Day'] = p.day; row[d.as] = p.t; if (!p.day) { if (p.ambiguous) bump(ambiguousDate, col); else bump(badDate, col); } }
    }
    rows.push(row);
  }
  const sum = (o) => Object.values(o).reduce((p, q) => p + q, 0);
  const stats = { dataLines: body.length, used: rows.length, rowsNotRead: longLine, longLine, shiftedLines: shifted, unreadable, unreadableTotal: sum(unreadable), badDate, badDateTotal: sum(badDate), ambiguousDate, ambiguousDateTotal: sum(ambiguousDate), piiColumnsDropped: piiDropped, quotedMultiline: table.counts.quotedMultiline, oddLineEnd: table.counts.oddLineEnd, convention: conv };
  return { ok: true, kind, rows, stats, unknownColumns, columnsPresent: Object.keys(spec.cols).filter((c) => idx[c] >= 0), columnsAbsent: Object.keys(spec.cols).filter((c) => idx[c] < 0) };
}
export const parseReimbursements = (t, o) => parseReport('reimbursements', t, o);
export const parseInventoryLedger = (t, o) => parseReport('inventory_ledger', t, o);
export const parseCustomerReturns = (t, o) => parseReport('customer_returns', t, o);

const tally = (rows, f) => { const m = new Map(); for (const r of rows) { const k = f(r); if (k) m.set(k, (m.get(k) ?? 0) + 1); } return [...m].sort((a, b) => b[1] - a[1]).map(([value, count]) => ({ value, count })); };
const range = (rows, f) => { const d = rows.map(f).filter(Boolean).sort(); return d.length ? { from: d[0], to: d[d.length - 1] } : null; };

/** Lookups. Keys are byte-exact; an empty key never matches. Return every matching row (the caller decides), never one picked row. */
export const reimbursementsFor = (res, { orderId, sku, fnsku, caseId } = {}) => !res?.ok ? [] : res.rows.filter((r) => (orderId && r.orderId === orderId) || (caseId && r.caseId === caseId) || (sku && r.sku === sku) || (fnsku && r.fnsku === fnsku));
export const ledgerEventsFor = (res, { msku, fnsku, referenceId } = {}) => !res?.ok ? [] : res.rows.filter((r) => (msku && r.msku === msku) || (fnsku && r.fnsku === fnsku) || (referenceId && r.referenceId === referenceId));
export const returnsFor = (res, { orderId, sku, fnsku } = {}) => !res?.ok ? [] : res.rows.filter((r) => (orderId && r.orderId === orderId && (!sku || r.sku === sku)) || (!orderId && ((sku && r.sku === sku) || (fnsku && r.fnsku === fnsku))));

/** What the file contributes to the audit, in plain words, with counts. [{ code, count, text }]. Says what it does NOT prove. */
export function describeReportContribution(res) {
  if (!res?.ok) return []; const out = []; const add = (code, count, text) => out.push({ code, count, text }); const rows = res.rows;
  if (res.kind === 'reimbursements') {
    const cur = (c) => (/^[A-Z]{3}$/.test(c) ? c : 'other'); const byCur = {}; for (const r of rows) if (r.amountTotal != null) byCur[cur(r.currency)] = (byCur[cur(r.currency)] ?? 0) + Math.round(r.amountTotal * 100);
    add('RB_PAID', rows.length, `${count(rows.length, 'reimbursement line')} ${agree(rows.length, 'shows', 'show')} what Amazon has already paid${Object.keys(byCur).length ? ' (' + Object.entries(byCur).map(([c, v]) => `${c} ${amountText(v / 100, c)}`).join(', ') + ' in total)' : ''}. A lost or damaged claim can be checked against these lines by order id, case id, SKU or FNSKU (exact match) so you do not dispute something Amazon already paid.`);
    add('RB_WITH_CASE', rows.filter((r) => r.caseId).length, `${count(rows.filter((r) => r.caseId).length, 'line')} ${agree(rows.filter((r) => r.caseId).length, 'names', 'name')} a case id. A line with no order id or SKU cannot be matched to a claim.`);
    add('RB_NOT_PROVEN', 1, 'This file shows payments Amazon made. It does not show that a claim is owed, and it cannot show a reimbursement Amazon has not made.');
  } else if (res.kind === 'inventory_ledger') {
    const r = range(rows, (x) => x.eventDay);
    add('IL_EVENTS', rows.length, `${count(rows.length, 'inventory event')}${r ? ` from ${r.from} to ${r.to}` : ''}, each with Amazon's own event type, reference id, quantity and date, per SKU and FNSKU. A claim for lost or damaged units needs the date and quantity of the loss; this is where Amazon records them.`);
    add('IL_EVENT_TYPES', tally(rows, (x) => x.eventType).length, `${count(tally(rows, (x) => x.eventType).length, 'event type')} in this file (Amazon's own labels; a label with spaces or unusual characters is shown by position only, the labels are in your own file): ${tally(rows, (x) => x.eventType).slice(0, 8).map((t, i) => `${shown(t.value, i + 1)} (${t.count})`).join(', ')}. We have not found which labels mean a loss, so this tool does not decide that.`);
    add('IL_UNRECONCILED', rows.filter((x) => x.unreconciledQty).length, `${count(rows.filter((x) => x.unreconciledQty).length, 'event')} ${agree(rows.filter((x) => x.unreconciledQty).length, 'shows', 'show')} a non-zero unreconciled quantity, as Amazon reports it.`);
    add('IL_NOT_PROVEN', 1, 'The ledger records what Amazon logged. It does not show that a unit was lost through Amazon\'s fault.');
  } else if (res.kind === 'customer_returns') {
    add('CR_RETURNS', rows.length, `${count(rows.length, 'customer return line')}, each with Amazon's own disposition and status for the returned units. This shows whether a returned unit reached a fulfilment centre and what Amazon did with it.`);
    add('CR_DISPOSITIONS', tally(rows, (x) => x.detailedDisposition).length, `${count(tally(rows, (x) => x.detailedDisposition).length, 'disposition')} in this file (Amazon's own labels; a label with spaces or unusual characters is shown by position only, the labels are in your own file): ${tally(rows, (x) => x.detailedDisposition).slice(0, 8).map((t, i) => `${shown(t.value, i + 1)} (${t.count})`).join(', ')}. We have not found what each label entitles you to, so this tool does not decide that.`);
    if (res.stats.piiColumnsDropped.length) add('CR_PII_DROPPED', res.stats.piiColumnsDropped.length, `The ${res.stats.piiColumnsDropped.join(', ')} column was not kept, because it can hold customer personal data.`);
    add('CR_NOT_PROVEN', 1, 'A return line shows a unit came back. It does not show that a refund was wrong.');
  }
  return out;
}
/** UI items for what was ignored or refused, same shape as describeSettlement. */
export function describeReport(res, label = 'The file') {
  const out = []; const add = (code, count, text, severity) => { if (count) out.push({ code, count, text, severity }); };
  if (!res) return out;
  if (!res.ok) { add('REFUSED_' + res.error, 1, `${label} was not read. ${res.message}`, 'held'); return out; }
  const t = res.stats;
  add('LINES_NOT_READ_SHIFTED', t.longLine, `${count(t.longLine, 'line')} had more columns than the header and ${agree(t.longLine, 'was', 'were')} not read (first lines: ${t.shiftedLines.slice(0, 5).join(', ')}).`, 'ignored');
  for (const [c, n] of Object.entries(t.unreadable)) add('VALUES_UNREADABLE_' + c.toUpperCase().replace(/-/g, '_'), n, `${count(n, 'value')} in the column ${c} could not be read and ${agree(n, 'was', 'were')} left empty.`, 'degraded');
  for (const [c, n] of Object.entries(t.badDate)) add('DATE_UNREADABLE_' + c.toUpperCase().replace(/-/g, '_'), n, `${count(n, 'date')} in the column ${c} could not be read. ${agree(n, 'That line', 'Those lines')} cannot be placed in time.`, 'degraded');
  for (const [c, n] of Object.entries(t.ambiguousDate)) add('DATE_AMBIGUOUS_' + c.toUpperCase().replace(/-/g, '_'), n, `${count(n, 'date')} in the column ${c} ${agree(n, 'could', 'could')} mean two different days (day/month or month/day). ${agree(n, 'It was', 'They were')} not guessed.`, 'degraded');
  add('PII_COLUMN_DROPPED', t.piiColumnsDropped.length, `The ${t.piiColumnsDropped.join(', ')} column was not kept, because it can hold customer personal data.`, 'info');
  add('COLUMNS_IGNORED', res.unknownColumns.length, `${count(res.unknownColumns.length, 'column')} this tool does not use ${agree(res.unknownColumns.length, 'was', 'were')} ignored: ${shownList(res.unknownColumns, 'column')}${res.unknownColumns.length > 8 ? ', and more' : ''}. A name with spaces or unusual characters is shown by position only; the names are in your own file.`, 'info');
  add('ODD_LINE_ENDINGS', t.oddLineEnd, `${count(t.oddLineEnd, 'line end')} had more than one carriage return before the line feed and ${agree(t.oddLineEnd, 'was', 'were')} read as one line end.`, 'info');
  return out;
}
