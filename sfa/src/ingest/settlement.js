// Settlement (Flat File V2) parsing on top of the quote-aware reader. Pure functions, no I/O, no network.
// Anything that cannot be read is counted and reported, never guessed. Rules: docs/ws/b/INGEST-RULES.md.
import { shown, shownList } from './plain.js';
import { readTable } from './reader.js';
import { decodeBytes } from './decode.js';
import { parseAmount, detectConvention, analyzeConvention, classifyAmountShape, conventionRefusal } from './numbers.js';
import { pickPosted, parseDate } from './dates.js';
import { classifyPairDetailed, isKnownTransactionType } from './dictionary.js';
export { decodeBytes, parseAmount, detectConvention, analyzeConvention, classifyAmountShape, parseDate };
export { parseLoose } from './numbers.js';

export const SETTLEMENT_COLUMNS = ['settlement-id', 'settlement-start-date', 'settlement-end-date', 'deposit-date', 'total-amount', 'currency', 'transaction-type', 'order-id', 'merchant-order-id', 'adjustment-id', 'shipment-id', 'marketplace-name', 'amount-type', 'amount-description', 'amount', 'fulfillment-id', 'posted-date', 'posted-date-time', 'order-item-code', 'merchant-order-item-id', 'merchant-adjustment-item-id', 'sku', 'quantity-purchased', 'promotion-id'];
const NEEDED = ['amount-type', 'amount-description', 'amount'];
// Without these two a refund cannot be told from an order (transaction-type) and lines cannot be grouped by order (order-id). Missing => refused by default
// (error MISSING_CONTEXT_COLUMNS, named columns). opts.allowMissingContext:true returns the file with result.gaps for a caller that holds it for review.
export const CONTEXT_COLUMNS = ['transaction-type', 'order-id'];
const V1_MARKERS = ['price-type', 'item-related-fee-type', 'item-related-fee-amount', 'price-amount', 'order-fee-type'];
// Declared budget (performance workstream): 500k data rows and 100 MB per file. Over the cap the file is REFUSED (held), never half-processed.
export const LIMITS = { maxBytes: 60e6, maxRows: 500_000, maxFieldLen: 500 };
const mkIntern = () => { const m = new Map(); return (v) => { if (v === '') return ''; const h = m.get(v); if (h !== undefined) return h; if (m.size < 200000) m.set(v, v); return v; }; };
const stripBom = (s) => (s.charCodeAt(0) === 0xFEFF ? s.slice(1) : s);

/**
 * Parse a settlement file. Returns { ok, error?, rows, stats, notes }.
 * rows[i].line is the 1-based PHYSICAL line number in the uploaded file (the header is line 1). Rows carry file, fileName and source for per-row provenance (Ref).
 * opts: { overCap ('refuse' default | 'truncate', legacy only), maxRows, maxBytes, file (0-based index), fileName, decode (the object decodeBytes returned, so encoding facts reach stats) }.
 */
export function parseSettlement(text, opts = {}) {
  // An option passed as undefined (the engine passes p.maxRows, which is undefined by default) must keep the default limit: spreading it over LIMITS removed the row cap entirely.
  const lim = { ...LIMITS, ...Object.fromEntries(Object.entries(opts).filter(([, v]) => v !== undefined)) };
  // A limit that is not a whole number from 1 up to the built-in one keeps the built-in one: a negative or 0 maxRows once threw a TypeError or reported NO_ROWS.
  for (const k of ['maxRows', 'maxBytes']) if (!(Number.isInteger(lim[k]) && lim[k] >= 1 && lim[k] <= LIMITS[k])) lim[k] = LIMITS[k];
  const notes = [];
  const fileIx = Number.isInteger(opts.file) ? opts.file : 0; const fileName = typeof opts.fileName === 'string' ? opts.fileName.slice(0, 200) : '';
  if (typeof text !== 'string' || text.length === 0) return { ok: false, error: 'EMPTY', message: 'The file is empty.' };
  if (text.length > lim.maxBytes) return { ok: false, error: 'TOO_LARGE', message: `This file is ${(text.length / 1e6).toFixed(1)} MB. The limit is ${lim.maxBytes / 1e6} MB. Nothing was checked, and nothing was cut off silently. Split the report into smaller date ranges (by month, or by marketplace) and audit each one.` };
  text = stripBom(text);
  if (text.slice(0, 4000).includes('\u0000')) return { ok: false, error: 'ENCODING', message: 'The file looks like it was saved in a different text encoding (it contains null characters). Open the file you downloaded from Amazon without re-saving it, or save it as UTF-8 text.' };
  if (opts.decode && Array.isArray(opts.decode.issues) && opts.decode.issues.some((i) => i.code === 'ENCODING_MAYBE_SHIFT_JIS') && opts.decode.guessed) return { ok: false, error: 'ENCODING_JAPANESE', message: 'This file looks like a Japanese settlement report saved as Shift_JIS (Windows-31J). Japanese files are not read automatically, because guessing the encoding would turn SKUs and descriptions into wrong characters. Open the report as downloaded, save it as UTF-8 text without changing anything else, and add it again.' };
  const replacementChars = (text.match(/\uFFFD/g) || []).length;
  const head = text.slice(0, 2000).trimStart();
  if (head.startsWith('<?xml') || head.startsWith('<')) return { ok: false, error: 'OLD_FORMAT_XML', message: 'This looks like the old XML settlement report. Amazon removed it on 2026-11-11. Download the Flat File V2 settlement report instead.' };
  const firstLine = text.slice(0, Math.max(0, text.search(/\r\n|\n|\r/)) || 4000);
  const tabs = (firstLine.match(/\t/g) || []).length;
  if (tabs < 2) {
    const commas = (firstLine.match(/,/g) || []).length, semis = (firstLine.match(/;/g) || []).length;
    if (commas >= 2 || semis >= 2) return { ok: false, error: 'NOT_TSV', message: 'The first line is separated by ' + (commas >= semis ? 'commas' : 'semicolons') + ', not tabs. Use the original tab-delimited Flat File V2 settlement report as downloaded. A file re-saved from a spreadsheet is not read, because splitting it would shift columns.' };
  }
  const table = readTable(text, { delimiter: '\t', maxRecords: lim.maxRows + 2 }); // a hostile file never makes the reader build more records than the cap
  if (table.counts.capped && opts.overCap !== 'truncate') return { ok: false, error: 'TOO_MANY_ROWS', message: `The file has more than ${lim.maxRows} data lines (a summary line counts as one). The supported maximum is ${lim.maxRows} per file. Nothing was checked, and nothing was cut off silently. Split the report into smaller date ranges (by month, or by marketplace) and audit each one.` };
  const recs = table.records;
  const header = recs[0].cells.map((h) => h.trim().toLowerCase());
  if (header.length < 3) return { ok: false, error: 'NOT_TSV', message: 'The first line is not a tab-delimited header. Use the tab-delimited Flat File V2 settlement report.' };
  // Refuse as V1 only when the three V2 amount columns are absent. A V2 file that also carries a legacy-named column is read as V2 and the extra column is disclosed (stats.legacyColumnsIgnored).
  const legacyColumnsIgnored = V1_MARKERS.filter((m) => header.includes(m));
  if (legacyColumnsIgnored.length && !NEEDED.every((c) => header.includes(c))) return { ok: false, error: 'OLD_FORMAT_V1', message: 'This looks like the old flat-file settlement report (it has separate price and fee columns). Amazon removed it on 2026-11-11. Download the Flat File V2 settlement report instead.' };
  const dupCols = header.filter((h, i) => h && header.indexOf(h) !== i);
  if (dupCols.some((h) => SETTLEMENT_COLUMNS.includes(h))) return { ok: false, error: 'MISSING_COLUMNS', message: 'The header repeats the column "' + shown(dupCols.find((h) => SETTLEMENT_COLUMNS.includes(h)), 1, 'column') + '", so it is not clear which one holds the data. The file is not read.', missing: [] };
  const idx = Object.fromEntries(SETTLEMENT_COLUMNS.map((c) => [c, header.indexOf(c)]));
  const missingNeeded = NEEDED.filter((c) => idx[c] < 0);
  if (missingNeeded.length) return { ok: false, error: 'MISSING_COLUMNS', message: 'Missing required columns: ' + missingNeeded.join(', ') + '. This does not look like a Flat File V2 settlement report.', missing: missingNeeded };
  const missingContext = CONTEXT_COLUMNS.filter((c) => idx[c] < 0);
  if (missingContext.length && !opts.allowMissingContext) return { ok: false, error: 'MISSING_CONTEXT_COLUMNS', missing: missingContext, message: 'The settlement file has no ' + missingContext.join(' and no ') + ' column. Without ' + (missingContext.includes('transaction-type') ? 'transaction-type, refunds cannot be told apart from orders' : 'order-id, lines cannot be grouped by order') + ', so the amounts cannot be checked reliably. The file was not read. Use the settlement report as downloaded, with all 24 columns.' };
  const gaps = missingContext.map((c) => ({ code: 'MISSING_COLUMN_' + c.toUpperCase().replace(/-/g, '_'), column: c, effect: c === 'transaction-type' ? 'refunds_not_distinguishable' : 'orders_not_groupable', severity: 'needs_review' }));
  const missingOptional = SETTLEMENT_COLUMNS.filter((c) => idx[c] < 0);
  const unknownColumns = header.filter((h) => h && !SETTLEMENT_COLUMNS.includes(h));
  const g = (cells, c) => { const i = idx[c]; if (i < 0) return ''; const v = cells[i] ?? ''; return v.length > lim.maxFieldLen ? v.slice(0, lim.maxFieldLen) : v; };

  let end = recs.length; while (end > 1 && recs[end - 1].raw.trim() === '') end--;
  const dataLines = end - 1;
  let truncated = false;
  if (dataLines > lim.maxRows && opts.overCap === 'truncate') { truncated = true; end = 1 + lim.maxRows; notes.push(`Only the first ${lim.maxRows} lines were read (a summary line counts as one, so up to ${lim.maxRows - 1} are data rows).`); } // legacy engine behaviour, only via the parse.js facade
  else if (dataLines > lim.maxRows) return { ok: false, error: 'TOO_MANY_ROWS', message: `The file has ${dataLines} data lines (a summary line counts as one). The supported maximum is ${lim.maxRows} per file. Nothing was checked, and nothing was cut off silently. Split the report into smaller date ranges (by month, or by marketplace) and audit each one.`, dataLines, maxRows: lim.maxRows };
  // a final record that is shorter than the header is a cut-off download
  const lastCells = end > 1 ? recs[end - 1].cells : [];
  let cutLast = false;
  if (end > 1 && lastCells.length < header.length - 1 && !truncated && lastCells.length > 0 && recs[end - 1].raw.trim() !== '') { cutLast = true; end--; notes.push('The last line of the file was cut off and was ignored.'); }

  // Number convention: settled from every amount the parser will read (the amount column AND the summary totals),
  // never guessed. Rows the shape check below will not read (too many or too few cells) are excluded, so a corrupted
  // line cannot decide the convention or trip a refusal. A file that proves two conventions, or none, is REFUSED.
  const needIxScan = Math.max(idx['amount'], idx['amount-description'], idx['amount-type']) + 1;
  const amountsRaw = [];
  for (let i = 1; i < end; i++) {
    const rec = recs[i]; const cells = rec.cells;
    if (rec.raw.trim() === '' || cells.length > header.length || cells.length < needIxScan) continue;
    const a = cells[idx['amount']]; if (a) amountsRaw.push(a);
    if (idx['total-amount'] >= 0) { const t = cells[idx['total-amount']]; if (t) amountsRaw.push(t); }
  }
  const convAnalysis = analyzeConvention(amountsRaw);
  const convRefusal = conventionRefusal(convAnalysis, 'settlement report');
  if (convRefusal) return convRefusal;
  const conv = convAnalysis.convention;
  const rows = []; const keys = []; const I = mkIntern(); const pcache = new Map();
  // A currency must be a three-capital-letter code. Anything else is not kept (null = the existing unreadable-currency path: the money is held and counted in totals.heldNoCurrency); the raw cell is never carried forward, only counted.
  const badCur = { row: 0, summary: 0 }; const curOf = (v, kind) => { const x = String(v ?? '').trim(); if (x === '') return null; if (/^[A-Z]{3}$/.test(x)) return I(x); badCur[kind]++; return null; };
  const stats = { dataLines: Math.max(0, end - 1), summaryRows: 0, blank: 0, badAmount: 0, badDate: 0, badDateTime: 0, dayPrecisionRows: 0, dayFromBadDateTime: 0, ambiguousDate: 0, shortLine: 0, longLine: 0, shiftedLines: [], used: 0, truncated: truncated || cutLast, convention: conv, replacementChars,
    oddLineEnd: table.counts.oddLineEnd, quotedFields: table.counts.quotedFields, quotedMultiline: table.counts.quotedMultiline, strayQuote: table.counts.strayQuote, unterminatedQuote: table.counts.unterminatedQuote, badCurrencyRows: 0, badCurrencySummaryRows: 0, unknownColumns, legacyColumnsIgnored, missingColumns: missingOptional, encoding: opts.decode?.encoding ?? null, encodingGuessed: !!opts.decode?.guessed, encodingIssueCodes: (opts.decode?.issues ?? []).map((i) => i.code) };
  const summaries = [];
  const needIx = needIxScan;
  for (let i = 1; i < end; i++) {
    const rec = recs[i]; const raw = rec.raw; if (raw.trim() === '') { stats.blank++; continue; }
    const cells = rec.cells;
    // SHAPE CHECK. More cells than the header means a delimiter inside a field or a corrupted line: every column after it is shifted, so the row is NOT read.
    if (cells.length > header.length) { stats.longLine++; if (stats.shiftedLines.length < 50) stats.shiftedLines.push(rec.line); continue; }
    if (cells.length < needIx) { stats.shortLine++; continue; }
    const amountType = g(cells, 'amount-type').trim(), desc = g(cells, 'amount-description').trim(), amountRaw = g(cells, 'amount').trim();
    if (!amountType && !desc && !amountRaw) { // the settlement summary row (ids, dates, total) carries no amount line
      stats.summaryRows++; summaries.push({ line: rec.line, file: fileIx, settlementId: I(g(cells, 'settlement-id')), totalRaw: g(cells, 'total-amount'), currency: curOf(g(cells, 'currency'), 'summary'), startDay: parseDate(g(cells, 'settlement-start-date')).day, endDay: parseDate(g(cells, 'settlement-end-date')).day }); continue; }
    const amount = parseAmount(amountRaw, conv); if (amount === null) { stats.badAmount++; continue; }
    const pdt = g(cells, 'posted-date-time'), pd = g(cells, 'posted-date'); const pk = pdt + '\u0001' + pd; let pp = pcache.get(pk); if (pp === undefined) { pp = pickPosted(pdt, pd); if (pcache.size < 50000) pcache.set(pk, pp); }
    if (pp.problem === 'ambiguous') stats.ambiguousDate++;
    else if (pp.problem === 'datetime_unreadable_day_used') { stats.badDateTime++; stats.dayPrecisionRows++; stats.dayFromBadDateTime++; }
    else if (pp.problem === 'datetime_unreadable' || pp.problem === 'date_unreadable') { stats.badDate++; if (pp.problem === 'datetime_unreadable') stats.badDateTime++; }
    else if (pp.precision === 'day') stats.dayPrecisionRows++;
    const qRaw = g(cells, 'quantity-purchased').trim(); const q = /^\d+$/.test(qRaw) ? Number(qRaw) : null;
    rows.push({ file: fileIx, fileName, source: 'settlement', line: rec.line, settlementId: I(g(cells, 'settlement-id')), type: I(g(cells, 'transaction-type').trim()), orderId: g(cells, 'order-id').trim(), orderItemCode: g(cells, 'order-item-code').trim(), shipmentId: g(cells, 'shipment-id').trim(), adjustmentItemId: g(cells, 'merchant-adjustment-item-id').trim(), sku: I(g(cells, 'sku').trim()), amountType: I(amountType), desc: I(desc), amount, qty: q && q > 0 && q < 100000 ? q : null, day: pp.day, t: pp.t, datePrecision: pp.precision, currency: curOf(g(cells, 'currency'), 'row'), marketplace: I(g(cells, 'marketplace-name').trim()) });
    keys.push(i);
  }
  stats.badCurrencyRows = badCur.row; stats.badCurrencySummaryRows = badCur.summary;
  // Unread columns that can change a hold (W2). fulfillment-id: kept only as a short plain word (AFN, Amazon, ...), else null and counted. Settlement period: a line posted outside its own settlement's start..end (one day of slack, because the period is published in US Pacific time and the file is in UTC) is flagged and counted. No period, or an unreadable or conflicting one, means no check.
  { const per = new Map(); const bad = new Set();
    for (const sm of summaries) { const a = { day: sm.startDay }, b = { day: sm.endDay }; if (!a.day || !b.day || a.day > b.day) { bad.add(sm.settlementId); continue; } const q = per.get(sm.settlementId); if (q && (q.start !== a.day || q.end !== b.day)) bad.add(sm.settlementId); else per.set(sm.settlementId, { start: a.day, end: b.day }); }
    stats.periodUnreadableSettlements = bad.size; stats.channelUnreadableRows = 0; stats.rowsOutsidePeriod = 0;
    const shift = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
    rows.forEach((r, ix) => { const ch = String(g(recs[keys[ix]].cells, 'fulfillment-id') ?? '').trim(); r.channel = null; if (ch !== '') { if (/^[A-Za-z]{2,12}$/.test(ch)) r.channel = I(ch.toUpperCase()); else stats.channelUnreadableRows++; }
      const q = per.get(r.settlementId); if (q && !bad.has(r.settlementId) && r.day && (r.day < shift(q.start, -1) || r.day > shift(q.end, 1))) { r.outsidePeriod = true; stats.rowsOutsidePeriod++; } }); }
  // Currency carry (W1). Some public samples show the currency only on the settlement summary row. A detail row whose currency cell is BLANK takes the currency of its own settlement-id, only when exactly one distinct valid code appears among that settlement's non-blank rows and summary rows in this file. Two or more codes: stay held. Never across settlements or files. Every carried row is counted.
  { const codes = new Map(); const add1 = (id, c) => { if (!c) return; let t = codes.get(id); if (!t) codes.set(id, t = new Set()); t.add(c); };
    for (const r of rows) add1(r.settlementId, r.currency); for (const sm of summaries) add1(sm.settlementId, sm.currency);
    stats.currencyCarriedRows = 0; stats.currencyCarryConflictRows = 0; stats.currencyCarryNoSourceRows = 0;
    rows.forEach((r, ix) => { if (r.currency) return; if (String(g(recs[keys[ix]].cells, 'currency') ?? '').trim() !== '') return; const t = codes.get(r.settlementId);
      if (!t) stats.currencyCarryNoSourceRows++; else if (t.size === 1) { r.currency = [...t][0]; r.currencyAssumed = true; stats.currencyCarriedRows++; } else stats.currencyCarryConflictRows++; }); }
  stats.rowsNotRead = stats.longLine + stats.shortLine + stats.badAmount; stats.rowsWithoutDate = stats.badDate + stats.ambiguousDate;
  { let n = 0, tx = 0; const seen = new Map(); const parts = new Map(); const txSeen = new Map(); for (const r of rows) { if (!classifyPairDetailed(r.amountType, r.desc).known) { n++; const k = r.amountType + ' | ' + r.desc; seen.set(k, (seen.get(k) ?? 0) + 1); parts.set(k, [r.amountType, r.desc]); } if (r.type && !isKnownTransactionType(r.type)) { tx++; txSeen.set(r.type, (txSeen.get(r.type) ?? 0) + 1); } }
    stats.unknownValueRows = n; stats.unknownPairs = [...seen].sort((a, b) => b[1] - a[1]).slice(0, 20).map(([pair, count]) => ({ pair, amountType: parts.get(pair)[0], desc: parts.get(pair)[1], count })); stats.unknownPairKinds = seen.size; stats.unknownTransactionTypeRows = tx; stats.unknownTransactionTypeKinds = txSeen.size; stats.unknownTransactionTypes = [...txSeen].sort((a, b) => b[1] - a[1]).slice(0, 20).map(([value, count]) => ({ value, count })); }
  if (stats.longLine) notes.push(`${stats.longLine} line(s) had more columns than the header (a tab inside a field or a damaged line). They were NOT read, because every column after the extra one would be shifted. First lines: ${stats.shiftedLines.slice(0, 10).join(', ')}.`);
  if (stats.badDateTime) notes.push(`${stats.badDateTime} row(s) had a posted-date-time that could not be read. ${stats.dayPrecisionRows ? 'The posted-date (day only) was used for ' + stats.dayPrecisionRows + ' of them, so their time of day is unknown.' : ''}`.trim());
  if (stats.unterminatedQuote || stats.strayQuote) notes.push(`${stats.unterminatedQuote + stats.strayQuote} field(s) contained a quote mark that did not close properly. They were read as plain text.`);
  if (stats.oddLineEnd) notes.push(`${stats.oddLineEnd} line end(s) had more than one carriage return before the line feed (CR CR LF). Each was read as ONE line end, so line numbers match the lines a spreadsheet shows.`);
  if (stats.quotedMultiline) notes.push(`${stats.quotedMultiline} record(s) contain a line break inside a quoted field. Line numbers are the physical line where each record starts.`);
  if (stats.encodingIssueCodes.includes('UTF16_NO_BOM')) notes.push('The file has no byte order mark. It was detected as ' + stats.encoding + ' and decoded that way; the encoding was detected, not declared by the file.');
  if (stats.encodingGuessed) notes.push(`The text encoding was guessed (${stats.encoding}). SKUs with non-ASCII characters are not trusted for matching.`);
  if (unknownColumns.length) notes.push(unknownColumns.length + ' column(s) not in the known list were ignored: ' + shownList(unknownColumns, 'column', 10) + (unknownColumns.length > 10 ? ', and more' : '') + '. A name with spaces or unusual characters is shown by position only; the names are in your own file.');
  // Reconcile each settlement against its own summary total. A cut-off, partial, tampered or half-unreadable file does not add up.
  const cents = (v) => Math.round(v * 100); const by = new Map();
  rows.forEach((r, ix) => { let b = by.get(r.settlementId); if (!b) by.set(r.settlementId, b = { raw: 0, seen: new Set(), dupIdx: [], dupSum: 0 }); const c = cents(r.amount); b.raw += c; if (b.seen.has(recs[keys[ix]].raw)) { b.dupIdx.push(ix); b.dupSum += c; } else b.seen.add(recs[keys[ix]].raw); });
  const sumById = new Map(); for (const sm of summaries) { const arr = sumById.get(sm.settlementId) ?? []; arr.push(sm); sumById.set(sm.settlementId, arr); }
  const reconcile = []; const drop = new Set(); stats.collapsedDuplicates = 0;
  for (const [id, arr] of sumById) {
    const b = by.get(id) ?? { raw: 0, dupIdx: [], dupSum: 0 }; const totals = arr.map((x) => parseAmount(x.totalRaw, conv));
    if (totals.some((t) => t === null)) { reconcile.push({ settlementId: id, status: 'unreadable_total', line: arr[0].line }); continue; }
    if (new Set(totals.map(cents)).size > 1) { reconcile.push({ settlementId: id, status: 'mismatch', reason: 'the file gives more than one different total for this settlement', line: arr[0].line }); continue; }
    const exp = cents(totals[0]);
    if (Math.abs(b.raw - exp) <= 1) reconcile.push({ settlementId: id, status: 'ok', expected: exp / 100, actual: b.raw / 100, line: arr[0].line });
    else if (b.dupIdx.length && Math.abs(b.raw - b.dupSum - exp) <= 1) { for (const ix of b.dupIdx) drop.add(ix); stats.collapsedDuplicates += b.dupIdx.length; reconcile.push({ settlementId: id, status: 'ok_after_duplicate_collapse', expected: exp / 100, actual: (b.raw - b.dupSum) / 100, collapsed: b.dupIdx.length, line: arr[0].line }); }
    else reconcile.push({ settlementId: id, status: 'mismatch', expected: exp / 100, actual: b.raw / 100, diff: (b.raw - exp) / 100, line: arr[0].line });
  }
  for (const id of by.keys()) if (!sumById.has(id)) reconcile.push({ settlementId: id, status: 'no_summary' });
  if (drop.size) { const kept = rows.filter((_, ix) => !drop.has(ix)); rows.length = 0; for (const k of kept) rows.push(k); } // never spread a row-sized array into push(): above ~125k elements it overflows the stack
  stats.used = rows.length;
  if (!rows.length) return { ok: false, error: 'NO_ROWS', message: 'The file has a header but no readable fee or price lines.' };
  return { ok: true, rows, stats, summaries, reconcile, notes, missingOptional, gaps, convention: conv };
}

