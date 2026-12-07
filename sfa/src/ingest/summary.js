// Plain-language account of everything ingest ignored, counted or guessed. One item per cause, each with a stable code and a count.
// describeSettlement(parseResult) -> [{ code, count, text, severity:'held'|'ignored'|'degraded'|'info' }]. Nothing that was skipped is omitted.
import { shown, shownList, isPlain } from './plain.js';
const s = (n, one, many) => (n === 1 ? one : many);
export function describeSettlement(r, fileLabel = 'The file') {
  const out = []; const add = (code, count, text, severity) => { if (count) out.push({ code, count, text, severity }); };
  if (!r) return out;
  if (!r.ok) {
    if (r.error === 'TOO_MANY_ROWS') add('OVER_CAP_ROWS', r.dataLines ?? 1, `${fileLabel} has ${r.dataLines} data lines. The most that is read is ${r.maxRows} per file. It was not read at all. Nothing was checked, and nothing was cut off silently. Split the report into smaller date ranges and audit each one.`, 'held');
    else if (r.error === 'MISSING_CONTEXT_COLUMNS') add('REFUSED_MISSING_CONTEXT_COLUMNS', r.missing.length, `${fileLabel} was not read. ${r.message}`, 'held');
    else add('REFUSED_' + r.error, 1, `${fileLabel} was not read. ${r.message}`, 'held');
    return out;
  }
  const t = r.stats;
  for (const g of r.gaps || []) add('GAP_' + g.code, 1, `The settlement file has no ${g.column} column, so ${g.effect === 'refunds_not_distinguishable' ? 'refunds cannot be told apart from orders' : 'lines cannot be grouped by order'}. Totals from this file need review before any claim.`, 'held');
  add('LINES_NOT_READ_SHIFTED', t.longLine, `${t.longLine} line(s) had more columns than the header (first lines: ${t.shiftedLines.slice(0, 5).join(', ')}). They were not read, because the columns after the extra one would be shifted.`, 'ignored');
  add('LINES_NOT_READ_SHORT', t.shortLine, `${t.shortLine} line(s) ended before the amount column and were not read.`, 'ignored');
  add('LINES_NOT_READ_AMOUNT', t.badAmount, `${t.badAmount} line(s) had an amount that could not be read as a number and were not read.`, 'ignored');
  add('DATE_TIME_UNREADABLE_DAY_USED', t.dayFromBadDateTime, `${t.dayFromBadDateTime} line(s) had a posted-date-time that could not be read. Only the posted day was used for them, so their time of day is unknown.`, 'degraded');
  add('DATE_UNREADABLE', t.badDate, `${t.badDate} line(s) have no readable date. They are read but cannot be placed in time.`, 'degraded');
  add('DATE_AMBIGUOUS', t.ambiguousDate, `${t.ambiguousDate} line(s) have a day/month date that could mean two different days. It was not guessed, so those lines have no date.`, 'degraded');
  const u16 = (t.encodingIssueCodes || []).includes('UTF16_NO_BOM');
  add('ENCODING_DETECTED_UTF16', u16 ? 1 : 0, `The file has no byte order mark. It was detected as ${t.encoding} (UTF-16) and decoded that way. The encoding was detected, not declared by the file, so check that SKUs and descriptions look right.`, 'degraded');
  add('ENCODING_GUESSED', t.encodingGuessed && !u16 ? 1 : 0, `The text encoding was guessed (${t.encoding}). SKUs with accented or non-English characters may not match exactly.`, 'degraded');
  add('ENCODING_REPLACEMENT_CHARS', t.replacementChars, `${t.replacementChars} character(s) could not be decoded. Text such as SKUs may be wrong.`, 'degraded');
  add('LINES_TRUNCATED', t.truncated ? 1 : 0, 'The file looks cut off or too large. Only the part that was read is checked.', 'degraded');
  add('QUOTES_UNCLOSED', (t.strayQuote || 0) + (t.unterminatedQuote || 0), `${(t.strayQuote || 0) + (t.unterminatedQuote || 0)} field(s) had a quote mark that did not close. They were read as plain text.`, 'info');
  add('ODD_LINE_ENDINGS', t.oddLineEnd, `${t.oddLineEnd} line end(s) were written with more than one carriage return before the line feed. Each was read as one line end, so row numbers match the lines a spreadsheet shows.`, 'info');
  add('QUOTED_MULTILINE', t.quotedMultiline, `${t.quotedMultiline} record(s) contain a line break inside a quoted field. Line numbers show where each record starts.`, 'info');
  add('HELD_UNKNOWN_VALUE', t.unknownValueRows, `${t.unknownValueRows} line(s) use an amount-type and amount-description pair that is not in the list of values we have seen (${t.unknownPairKinds} kind(s), for example: ${(t.unknownPairs || []).slice(0, 3).map((x, i) => (isPlain(x.amountType) && isPlain(x.desc) ? x.amountType + ' | ' + x.desc : 'pair ' + (i + 1))).join('; ')}). The list is ours and incomplete, so a name that is not in it is kept as unclassified and never guessed. These lines were counted in the totals. They were not treated as an error.`, 'degraded');
  add('HELD_UNKNOWN_TRANSACTION_TYPE', t.unknownTransactionTypeRows, `${t.unknownTransactionTypeRows} line(s) have a transaction-type we have not seen before (${t.unknownTransactionTypeKinds ?? (t.unknownTransactionTypes || []).length} kind(s), for example: ${shownList((t.unknownTransactionTypes || []).map((x) => x.value), 'value', 3, '; ')}). They were kept and not treated as an error.`, 'info');
  add('CURRENCY_UNREADABLE', (t.badCurrencyRows || 0) + (t.badCurrencySummaryRows || 0), `${t.badCurrencyRows || 0} line(s) and ${t.badCurrencySummaryRows || 0} summary line(s) have a currency that is not a three-letter code. The currency was not kept, so the money on those lines is held and counted separately, never added to a currency total.`, 'degraded');
  add('CURRENCY_CARRIED_FROM_SETTLEMENT', t.currencyCarriedRows, `${t.currencyCarriedRows} line(s) had a blank currency and took the one currency their own settlement shows on its other lines or summary line. This is an assumption that a settlement has one currency. It is not confirmed against a real file.`, 'degraded');
  add('CURRENCY_CARRY_CONFLICT', t.currencyCarryConflictRows, `${t.currencyCarryConflictRows} line(s) had a blank currency in a settlement that shows more than one currency. They were not given one and stay held.`, 'degraded');
  add('POSTED_OUTSIDE_SETTLEMENT_PERIOD', t.rowsOutsidePeriod, `${t.rowsOutsidePeriod} line(s) were posted outside the start and end dates their own settlement states (one day of slack). The dates may have been read wrongly or the file may be mixed. Findings that rest on these lines are held for review.`, 'degraded');
  add('FULFILLMENT_ID_UNREADABLE', t.channelUnreadableRows, `${t.channelUnreadableRows} line(s) had a fulfillment-id that is not a short plain word. It was not kept.`, 'info');
  add('SETTLEMENT_PERIOD_UNREADABLE', t.periodUnreadableSettlements, `${t.periodUnreadableSettlements} settlement(s) have a start or end date that could not be read or that differs between lines, so the posted dates of their lines were not checked against the period.`, 'info');
  add('LEGACY_COLUMNS_NOT_READ', (t.legacyColumnsIgnored || []).length, `This file also carried legacy-named columns (${(t.legacyColumnsIgnored || []).join(', ')}), which were not read. The file was read as a Flat File V2 report because its V2 amount columns are present.`, 'ignored');
  const mc = t.missingColumns || [];
  add('MISSING_COLUMN_SETTLEMENT_ID', mc.includes('settlement-id') ? 1 : 0, 'The file has no settlement-id column, so lines cannot be tied to a settlement.', 'degraded');
  add('MISSING_COLUMN_MARKETPLACE_NAME', mc.includes('marketplace-name') ? 1 : 0, 'The file has no marketplace-name column, so lines cannot be tied to a marketplace.', 'degraded');
  add('NO_POSTED_DATE_COLUMNS', mc.includes('posted-date') && mc.includes('posted-date-time') ? 1 : 0, 'The file has neither a posted-date nor a posted-date-time column, so no line can be placed in time.', 'degraded');
  add('COLUMNS_IGNORED', (t.unknownColumns || []).length, `${(t.unknownColumns || []).length} column(s) this tool does not use were ignored: ${shownList(t.unknownColumns, 'column')}${(t.unknownColumns || []).length > 8 ? ', and more' : ''}. A name with spaces or unusual characters is shown by position only; the names are in your own file.`, 'info');
  add('SUMMARY_ROWS', t.summaryRows, `${t.summaryRows} settlement summary line(s) were used for totals and are not fee lines.`, 'info');
  add('BLANK_LINES', t.blank, `${t.blank} blank line(s) were skipped.`, 'info');
  add('DUPLICATES_COLLAPSED', t.collapsedDuplicates, `${t.collapsedDuplicates} exact duplicate line(s) were counted once.`, 'ignored');
  return out;
}
export function describeFeePreview(r) {
  const out = []; const add = (code, count, text, severity) => { if (count) out.push({ code, count, text, severity }); };
  if (!r) return out;
  if (!r.ok) { add('REFUSED_' + r.error, 1, 'The Fee Preview file was not read. ' + r.message, 'held'); return out; }
  add('LINES_NOT_READ_SHIFTED', r.longLine, `${r.longLine} Fee Preview line(s) had more columns than the header and were not read (first lines: ${r.shiftedLines.slice(0, 5).join(', ')}).`, 'ignored');
  add('LINES_NOT_READ_NO_SKU', r.badRows, `${r.badRows} Fee Preview line(s) had no SKU and were not read.`, 'ignored');
  for (const [col, n] of Object.entries(r.stats?.unreadable ?? {})) add('VALUES_UNREADABLE_' + col.toUpperCase().replace(/-/g, '_'), n, `${n} value(s) in the Fee Preview column ${col} could not be read as numbers and were left empty.`, 'degraded');
  add('UNKNOWN_UNITS', r.stats?.unknownUnitRows, `${r.stats?.unknownUnitRows} Fee Preview line(s) use a dimension or weight unit this tool does not recognise. Their measurements are not used.`, 'degraded');
  add('AMBIGUOUS_SKUS', r.stats?.ambiguousKeys, `${r.stats?.ambiguousKeys} SKU(s) appear in the Fee Preview more than once with different values. They are held and no line is picked.`, 'degraded');
  add('DUPLICATES_COLLAPSED', r.stats?.collapsedDuplicates, `${r.stats?.collapsedDuplicates} exact duplicate Fee Preview line(s) were counted once.`, 'ignored');
  add('COLUMNS_IGNORED', r.unknownColumns.length, `${r.unknownColumns.length} Fee Preview column(s) this tool does not use were ignored: ${shownList(r.unknownColumns, 'column')}${r.unknownColumns.length > 8 ? ', and more' : ''}. A name with spaces or unusual characters is shown by position only; the names are in your own file.`, 'info');
  add('ODD_LINE_ENDINGS', r.stats?.oddLineEnd, `${r.stats?.oddLineEnd} line end(s) had more than one carriage return before the line feed and were read as one line end.`, 'info');
  return out;
}
