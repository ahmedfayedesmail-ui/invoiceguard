// Plain-language account of everything ingest ignored, counted or guessed. One item per cause, each with a stable code and a count.
// describeSettlement(parseResult) -> [{ code, count, text, severity:'held'|'ignored'|'degraded'|'info' }]. Nothing that was skipped is omitted.
import { shown, shownList, isPlain } from './plain.js';
const s = (n, one, many) => (n === 1 ? one : many);
// "1 line", "2 lines": the count and its noun agree, so no text uses a bracketed plural. A verb that follows uses s(n, 'has', 'have') for the same n.
const count = (n, noun) => `${n} ${n === 1 ? noun : noun + 's'}`;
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
  add('LINES_NOT_READ_SHIFTED', t.longLine, `${count(t.longLine, 'line')} had more columns than the header (first lines: ${t.shiftedLines.slice(0, 5).join(', ')}). ${s(t.longLine, 'It was', 'They were')} not read, because the columns after the extra one would be shifted.`, 'ignored');
  add('LINES_NOT_READ_SHORT', t.shortLine, `${count(t.shortLine, 'line')} ended before the amount column and ${s(t.shortLine, 'was', 'were')} not read.`, 'ignored');
  add('LINES_NOT_READ_AMOUNT', t.badAmount, `${count(t.badAmount, 'line')} had an amount that could not be read as a number and ${s(t.badAmount, 'was', 'were')} not read.`, 'ignored');
  add('DATE_TIME_UNREADABLE_DAY_USED', t.dayFromBadDateTime, `${count(t.dayFromBadDateTime, 'line')} had a posted-date-time that could not be read. Only the posted day was used for ${s(t.dayFromBadDateTime, 'it', 'them')}, so ${s(t.dayFromBadDateTime, 'its', 'their')} time of day is unknown.`, 'degraded');
  add('DATE_UNREADABLE', t.badDate, `${count(t.badDate, 'line')} ${s(t.badDate, 'has', 'have')} no readable date. ${s(t.badDate, 'It is', 'They are')} read but cannot be placed in time.`, 'degraded');
  add('DATE_AMBIGUOUS', t.ambiguousDate, `${count(t.ambiguousDate, 'line')} ${s(t.ambiguousDate, 'has', 'have')} a day/month date that could mean two different days. It was not guessed, so ${s(t.ambiguousDate, 'that line has', 'those lines have')} no date.`, 'degraded');
  const u16 = (t.encodingIssueCodes || []).includes('UTF16_NO_BOM');
  add('ENCODING_DETECTED_UTF16', u16 ? 1 : 0, `The file has no byte order mark. It was detected as ${t.encoding} (UTF-16) and decoded that way. The encoding was detected, not declared by the file, so check that SKUs and descriptions look right.`, 'degraded');
  add('ENCODING_GUESSED', t.encodingGuessed && !u16 ? 1 : 0, `The text encoding was guessed (${t.encoding}). SKUs with accented or non-English characters may not match exactly.`, 'degraded');
  add('ENCODING_REPLACEMENT_CHARS', t.replacementChars, `${count(t.replacementChars, 'character')} could not be decoded. Text such as SKUs may be wrong.`, 'degraded');
  add('LINES_TRUNCATED', t.truncated ? 1 : 0, 'The reader stopped before the end of the file: the last line was incomplete, or the file is longer than one check reads. Only the part that was read is checked. Download the report again and add it unopened; if it is still marked this way, split the period by month, or by marketplace when one month is still too long.', 'degraded');
  add('QUOTES_UNCLOSED', (t.strayQuote || 0) + (t.unterminatedQuote || 0), `${count((t.strayQuote || 0) + (t.unterminatedQuote || 0), 'field')} had a quote mark that did not close. ${s((t.strayQuote || 0) + (t.unterminatedQuote || 0), 'It was', 'They were')} read as plain text.`, 'info');
  add('ODD_LINE_ENDINGS', t.oddLineEnd, `${count(t.oddLineEnd, 'line end')} ${s(t.oddLineEnd, 'was', 'were')} written with more than one carriage return before the line feed. Each was read as one line end, so row numbers match the lines a spreadsheet shows.`, 'info');
  add('QUOTED_MULTILINE', t.quotedMultiline, `${count(t.quotedMultiline, 'record')} ${s(t.quotedMultiline, 'contains', 'contain')} a line break inside a quoted field. Line numbers show where each record starts.`, 'info');
  add('HELD_UNKNOWN_VALUE', t.unknownValueRows, `${count(t.unknownValueRows, 'line')} ${s(t.unknownValueRows, 'uses', 'use')} an amount-type and amount-description pair that is not in the list of values we have seen (${count(t.unknownPairKinds, 'kind')}, for example: ${(t.unknownPairs || []).slice(0, 3).map((x, i) => (isPlain(x.amountType) && isPlain(x.desc) ? x.amountType + ' | ' + x.desc : 'pair ' + (i + 1))).join('; ')}). The list is ours and incomplete, so a name that is not in it is kept as unclassified and never guessed. ${s(t.unknownValueRows, 'This line was', 'These lines were')} counted in the totals. ${s(t.unknownValueRows, 'It was', 'They were')} not treated as an error.`, 'degraded');
  add('HELD_UNKNOWN_TRANSACTION_TYPE', t.unknownTransactionTypeRows, `${count(t.unknownTransactionTypeRows, 'line')} ${s(t.unknownTransactionTypeRows, 'has', 'have')} a transaction-type we have not seen before (${count(t.unknownTransactionTypeKinds ?? (t.unknownTransactionTypes || []).length, 'kind')}, for example: ${shownList((t.unknownTransactionTypes || []).map((x) => x.value), 'value', 3, '; ')}). ${s(t.unknownTransactionTypeRows, 'It was', 'They were')} kept and not treated as an error.`, 'info');
  add('CURRENCY_UNREADABLE', (t.badCurrencyRows || 0) + (t.badCurrencySummaryRows || 0), `${count(t.badCurrencyRows || 0, 'line')} and ${count(t.badCurrencySummaryRows || 0, 'summary line')} ${s((t.badCurrencyRows || 0) + (t.badCurrencySummaryRows || 0), 'has', 'have')} a currency that is not a three-letter code. The currency was not kept, so the money on ${s((t.badCurrencyRows || 0) + (t.badCurrencySummaryRows || 0), 'that line is', 'those lines is')} held and counted separately, never added to a currency total.`, 'degraded');
  add('CURRENCY_CARRIED_FROM_SETTLEMENT', t.currencyCarriedRows, `${count(t.currencyCarriedRows, 'line')} had a blank currency and took the one currency ${s(t.currencyCarriedRows, 'its', 'their')} own settlement shows on its other lines or summary line. This is an assumption that a settlement has one currency. It is not confirmed against a real file.`, 'degraded');
  add('CURRENCY_CARRY_CONFLICT', t.currencyCarryConflictRows, `${count(t.currencyCarryConflictRows, 'line')} had a blank currency in a settlement that shows more than one currency. ${s(t.currencyCarryConflictRows, 'It was not given one and stays', 'They were not given one and stay')} held.`, 'degraded');
  add('POSTED_OUTSIDE_SETTLEMENT_PERIOD', t.rowsOutsidePeriod, `${count(t.rowsOutsidePeriod, 'line')} ${s(t.rowsOutsidePeriod, 'was', 'were')} posted outside the start and end dates ${s(t.rowsOutsidePeriod, 'its', 'their')} own settlement states (one day of slack). The dates may have been read wrongly or the file may be mixed. Findings that rest on ${s(t.rowsOutsidePeriod, 'this line are', 'these lines are')} held for review.`, 'degraded');
  add('FULFILLMENT_ID_UNREADABLE', t.channelUnreadableRows, `${count(t.channelUnreadableRows, 'line')} had a fulfillment-id that is not a short plain word. It was not kept.`, 'info');
  add('SETTLEMENT_PERIOD_UNREADABLE', t.periodUnreadableSettlements, `${count(t.periodUnreadableSettlements, 'settlement')} ${s(t.periodUnreadableSettlements, 'has', 'have')} a start or end date that could not be read or that differs between lines, so the posted dates of ${s(t.periodUnreadableSettlements, 'its', 'their')} lines were not checked against the period.`, 'info');
  add('LEGACY_COLUMNS_NOT_READ', (t.legacyColumnsIgnored || []).length, `This file also carried legacy-named columns (${(t.legacyColumnsIgnored || []).join(', ')}), which were not read. The file was read as a Flat File V2 report because its V2 amount columns are present.`, 'ignored');
  const mc = t.missingColumns || [];
  add('MISSING_COLUMN_SETTLEMENT_ID', mc.includes('settlement-id') ? 1 : 0, 'The file has no settlement-id column, so lines cannot be tied to a settlement.', 'degraded');
  add('MISSING_COLUMN_MARKETPLACE_NAME', mc.includes('marketplace-name') ? 1 : 0, 'The file has no marketplace-name column, so lines cannot be tied to a marketplace.', 'degraded');
  add('NO_POSTED_DATE_COLUMNS', mc.includes('posted-date') && mc.includes('posted-date-time') ? 1 : 0, 'The file has neither a posted-date nor a posted-date-time column, so no line can be placed in time.', 'degraded');
  add('COLUMNS_IGNORED', (t.unknownColumns || []).length, `${count((t.unknownColumns || []).length, 'column')} this tool does not use ${s((t.unknownColumns || []).length, 'was', 'were')} ignored: ${shownList(t.unknownColumns, 'column')}${(t.unknownColumns || []).length > 8 ? ', and more' : ''}. A name with spaces or unusual characters is shown by position only; the names are in your own file.`, 'info');
  add('SUMMARY_ROWS', t.summaryRows, s(t.summaryRows, '1 settlement summary line was used for totals and is not a fee line.', `${t.summaryRows} settlement summary lines were used for totals and are not fee lines.`), 'info');
  add('BLANK_LINES', t.blank, `${count(t.blank, 'blank line')} ${s(t.blank, 'was', 'were')} skipped.`, 'info');
  add('DUPLICATES_COLLAPSED', t.collapsedDuplicates, `${count(t.collapsedDuplicates, 'exact duplicate line')} ${s(t.collapsedDuplicates, 'was', 'were')} counted once.`, 'ignored');
  return out;
}
export function describeFeePreview(r) {
  const out = []; const add = (code, count, text, severity) => { if (count) out.push({ code, count, text, severity }); };
  if (!r) return out;
  if (!r.ok) { add('REFUSED_' + r.error, 1, 'The Fee Preview file was not read. ' + r.message, 'held'); return out; }
  add('LINES_NOT_READ_SHIFTED', r.longLine, `${count(r.longLine, 'Fee Preview line')} had more columns than the header and ${s(r.longLine, 'was', 'were')} not read (first lines: ${r.shiftedLines.slice(0, 5).join(', ')}).`, 'ignored');
  add('LINES_NOT_READ_NO_SKU', r.badRows, `${count(r.badRows, 'Fee Preview line')} had no SKU and ${s(r.badRows, 'was', 'were')} not read.`, 'ignored');
  for (const [col, n] of Object.entries(r.stats?.unreadable ?? {})) add('VALUES_UNREADABLE_' + col.toUpperCase().replace(/-/g, '_'), n, `${count(n, 'value')} in the Fee Preview column ${col} could not be read as ${s(n, 'a number', 'numbers')} and ${s(n, 'was', 'were')} left empty.`, 'degraded');
  add('UNKNOWN_UNITS', r.stats?.unknownUnitRows, `${count(r.stats?.unknownUnitRows, 'Fee Preview line')} ${s(r.stats?.unknownUnitRows, 'uses', 'use')} a dimension or weight unit this tool does not recognise. ${s(r.stats?.unknownUnitRows, 'Its measurements are', 'Their measurements are')} not used.`, 'degraded');
  add('AMBIGUOUS_SKUS', r.stats?.ambiguousKeys, `${count(r.stats?.ambiguousKeys, 'SKU')} ${s(r.stats?.ambiguousKeys, 'appears', 'appear')} in the Fee Preview more than once with different values. ${s(r.stats?.ambiguousKeys, 'It is', 'They are')} held and no line is picked.`, 'degraded');
  add('DUPLICATES_COLLAPSED', r.stats?.collapsedDuplicates, `${count(r.stats?.collapsedDuplicates, 'exact duplicate Fee Preview line')} ${s(r.stats?.collapsedDuplicates, 'was', 'were')} counted once.`, 'ignored');
  add('COLUMNS_IGNORED', r.unknownColumns.length, `${count(r.unknownColumns.length, 'Fee Preview column')} this tool does not use ${s(r.unknownColumns.length, 'was', 'were')} ignored: ${shownList(r.unknownColumns, 'column')}${r.unknownColumns.length > 8 ? ', and more' : ''}. A name with spaces or unusual characters is shown by position only; the names are in your own file.`, 'info');
  add('ODD_LINE_ENDINGS', r.stats?.oddLineEnd, `${count(r.stats?.oddLineEnd, 'line end')} had more than one carriage return before the line feed and ${s(r.stats?.oddLineEnd, 'was', 'were')} read as one line end.`, 'info');
  return out;
}
