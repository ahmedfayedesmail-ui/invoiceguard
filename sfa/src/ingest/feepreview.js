// Fee Preview (GET_FBA_ESTIMATED_FBA_FEES_TXT_DATA) on the quote-aware reader. Pure. Column list and sources: src/data/report-schemas.js (fba_fee_preview), docs/research/amazon-report-formats.md.
// What this file is for: Amazon's OWN expected fee per unit, to compare with Amazon's own charge (no table of ours in between), plus ASIN, FNSKU, weight and dimensions per SKU.
// Header cells are normalised (hyphen, underscore or space). Everything not read is counted by column. Column semantics, units and value formats are unverified (Amazon publishes names only).
import { shown } from './plain.js';
import { readTable } from './reader.js';
import { parseAmount, analyzeConvention, conventionRefusal, parseLoose } from './numbers.js';
import { matchSchemaByHeader } from '../data/report-schemas.js';
import { count, agree } from '../contracts/plural.js';
export const FEE_PREVIEW_COLUMNS = ['sku', 'fnsku', 'asin', 'amazon-store', 'your-price', 'sales-price', 'longest-side', 'median-side', 'shortest-side', 'unit-of-dimension', 'item-package-weight', 'unit-of-weight', 'currency', 'estimated-fee-total', 'estimated-referral-fee-per-unit', 'product-size-tier', 'product-size-weight-band', 'expected-fulfillment-fee-per-unit', 'expected-domestic-fulfilment-fee-per-unit', 'has-local-inventory'];
const hnorm = (h) => String(h ?? '').replace(/^\uFEFF/, '').trim().replace(/^"+|"+$/g, '').trim().toLowerCase().replace(/[\s_]+/g, '-');
export const FEE_LIMITS = { maxBytes: 30e6, maxRows: 100_000 }; // declared budget; over the cap the file is refused, never half-read
export const EXPECTED_FEE_COLUMNS = ['expected-fulfillment-fee-per-unit', 'expected-domestic-fulfilment-fee-per-unit']; // US spelling, EU/UK spelling
const SUBSTANTIVE = ['fnsku', 'asin', 'your-price', 'longest-side', 'median-side', 'shortest-side', 'item-package-weight', 'estimated-fee-total', 'estimated-referral-fee-per-unit', 'product-size-tier', 'product-size-weight-band', ...EXPECTED_FEE_COLUMNS];
// unit words seen in third-party samples; UNVERIFIED. Anything else stays unrecognised (counted), never converted.
const DIM_UNITS = { in: 'in', inch: 'in', inches: 'in', cm: 'cm', centimeter: 'cm', centimeters: 'cm', centimetre: 'cm', centimetres: 'cm' };
const WEIGHT_UNITS = { oz: 'oz', ounce: 'oz', ounces: 'oz', lb: 'lb', lbs: 'lb', pound: 'lb', pounds: 'lb', g: 'g', gram: 'g', grams: 'g', kg: 'kg', kilogram: 'kg', kilograms: 'kg' };
export function parseFeePreview(text, opts = {}) {
  const lim = { ...FEE_LIMITS, maxBytes: opts.maxBytes ?? FEE_LIMITS.maxBytes, maxRows: opts.maxRows ?? FEE_LIMITS.maxRows };
  if (typeof text !== 'string' || !text) return { ok: false, error: 'EMPTY', message: 'The Fee Preview file is empty.' };
  if (text.length > lim.maxBytes) return { ok: false, error: 'TOO_LARGE', message: 'The Fee Preview file is larger than the supported size (30 MB). It was not read.' };
  text = text.charCodeAt(0) === 0xFEFF ? text.slice(1) : text;
  const fileIx = Number.isInteger(opts.file) ? opts.file : 0; const fileName = typeof opts.fileName === 'string' ? opts.fileName.slice(0, 200) : '';
  const table = readTable(text, { delimiter: '\t' }); const recs = table.records;
  if (recs.length - 1 > lim.maxRows) return { ok: false, error: 'TOO_MANY_ROWS', message: `The Fee Preview file has more than ${lim.maxRows} data lines. It was not read.`, maxRows: lim.maxRows };
  const header = recs[0].cells.map(hnorm);
  if (header.length < 2) {
    // What the first line actually is. Never the cause: a comma export, a title row above the header and a one-column file all look like this.
    const fl = text.slice(0, Math.max(0, text.search(/\r\n|\n|\r/)) || 4000);
    const commas = (fl.match(/,/g) || []).length, semis = (fl.match(/;/g) || []).length;
    const sep = commas >= 2 ? 'commas' : semis >= 2 ? 'semicolons' : null;
    return { ok: false, error: 'NOT_TSV', message: `The first line of the Fee Preview file has ${header.length <= 1 ? 'a single column' : header.length + ' columns'}${sep ? ' separated by ' + sep : ''}, where the report as downloaded has tab-separated columns. Download it from Seller Central again and add it unopened: re-saving an export in a spreadsheet can change its quoting and number formats, so that is not the fix.` };
  }
  // A blank label between two named columns means the header was edited and the unnamed column may hold a value we read; a trailing blank is a real export's trailing tab.
  const blankAt = header.findIndex((h) => h === '');
  const where = blankAt === 0 ? 'at the start of the header row' : 'between two named columns';
  if (blankAt >= 0 && header.slice(blankAt).some((h) => h !== '')) return { ok: false, error: 'BLANK_HEADER', message: 'The Fee Preview header has an empty column label in column ' + (blankAt + 1) + ', ' + where + ', so it is not clear what that column holds. The file is not read.' };
  // A trailing blank label is a trailing tab only when nothing sits under it (C1 D1: a value under it used to be dropped and the comparison vanished).
  if (blankAt >= 0 && recs.slice(1).some((r) => String(r.cells[blankAt] ?? '').trim() !== '')) return { ok: false, error: 'BLANK_HEADER', message: 'The Fee Preview header has an empty column label in column ' + (blankAt + 1) + ', at the end of the header row, and that column holds a value on some lines, so it is not clear what those values are. The file is not read.' };
  if (!header.includes('sku')) return { ok: false, error: 'MISSING_COLUMNS', message: 'The Fee Preview file has no sku column.' };
  const dup = header.filter((h, i) => h && header.indexOf(h) !== i && FEE_PREVIEW_COLUMNS.includes(h));
  if (dup.length) return { ok: false, error: 'DUPLICATE_COLUMN', message: `The Fee Preview header repeats the column ${shown(dup[0], 1, 'column')}, so it is not clear which one holds the data. The file is not read.` };
  const m = matchSchemaByHeader(header);
  if ((m.status === 'match' && m.ids[0] !== 'fba_fee_preview') || m.status === 'refuse' || header.includes('settlement-id')) return { ok: false, error: 'WRONG_REPORT', message: `This looks like a different Amazon report (${m.ids[0] ?? 'settlement'}), not the Fee Preview. It was not read as a Fee Preview.` };
  if (!SUBSTANTIVE.some((c) => header.includes(c))) return { ok: false, error: 'UNKNOWN_SCHEMA', message: 'The file has a sku column but none of the Fee Preview columns this tool reads (asin, fnsku, price, dimensions, weight, expected fee). It was not read, because guessing its layout could attach the wrong numbers to a SKU.' };
  const idx = Object.fromEntries(FEE_PREVIEW_COLUMNS.map((c) => [c, header.indexOf(c)]));
  const unknownColumns = header.filter((h) => h && !FEE_PREVIEW_COLUMNS.includes(h));
  const expCol = EXPECTED_FEE_COLUMNS.find((c) => idx[c] >= 0) ?? null;
  const rows = []; let bad = 0, longLine = 0; const shifted = []; const amounts = []; const body = [];
  for (let i = 1; i < recs.length; i++) { const r = recs[i]; if (!r.raw.trim()) continue; body.push(r); }
  // Number convention settled from every amount the parser will read (shifted lines excluded), never guessed.
  for (const r of body) { if (r.cells.length > header.length) continue; for (const k of ['your-price', ...EXPECTED_FEE_COLUMNS, 'estimated-referral-fee-per-unit']) if (idx[k] >= 0 && r.cells[idx[k]]) amounts.push(r.cells[idx[k]]); }
  const convAnalysis = analyzeConvention(amounts);
  const convRefusal = conventionRefusal(convAnalysis, 'Fee Preview report');
  if (convRefusal) return convRefusal;
  const conv = convAnalysis.convention;
  const get = (c, k) => (idx[k] >= 0 ? (c[idx[k]] ?? '').trim() : '');
  const unreadable = {}; const bump = (k) => { unreadable[k] = (unreadable[k] ?? 0) + 1; };
  const num = (c, k) => { const v = get(c, k); if (v === '') return null; const x = parseAmount(v, conv); if (x === null) bump(k); return x; };
  const loose = (c, k) => { const v = get(c, k); if (v === '') return null; const x = parseLoose(v); if (x === null) bump(k); return x; };
  let unknownUnitRows = 0;
  for (const r of body) {
    const c = r.cells;
    if (c.length > header.length) { longLine++; if (shifted.length < 50) shifted.push(r.line); continue; } // shifted columns: not read
    const sku = get(c, 'sku'); if (!sku) { bad++; continue; }
    const du = get(c, 'unit-of-dimension').toLowerCase(), wu = get(c, 'unit-of-weight').toLowerCase();
    const dimUnitNorm = DIM_UNITS[du] ?? null, weightUnitNorm = WEIGHT_UNITS[wu] ?? null;
    if ((du && !dimUnitNorm) || (wu && !weightUnitNorm)) unknownUnitRows++;
    const price = num(c, 'your-price'), refer = num(c, 'estimated-referral-fee-per-unit'); const exp = expCol ? num(c, expCol) : null;
    const longest = loose(c, 'longest-side'), median = loose(c, 'median-side'), shortest = loose(c, 'shortest-side'), weight = loose(c, 'item-package-weight');
    const hasDims = longest != null && median != null && shortest != null && !!dimUnitNorm; const hasWeight = weight != null && !!weightUnitNorm;
    rows.push({ file: fileIx, fileName, source: 'fee_preview', line: r.line, sku, fnsku: get(c, 'fnsku'), asin: get(c, 'asin'), store: get(c, 'amazon-store'), price, longest, median, shortest, dimUnit: du, dimUnitNorm, weight, weightUnit: wu, weightUnitNorm, hasDims, hasWeight, currency: get(c, 'currency') || null, referralPerUnit: refer, sizeTier: get(c, 'product-size-tier') || get(c, 'product-size-weight-band') || null, expectedFee: exp, expectedFeeColumn: expCol });
  }
  // duplicate (store, sku): identical values collapse; different values make that key ambiguous (never picked)
  const by = new Map(); for (const w of rows) { const k = w.store + '\u0001' + w.sku; (by.get(k) ?? by.set(k, []).get(k)).push(w); }
  const ambiguousKeys = new Set(); let collapsed = 0;
  for (const [k, l] of by) { if (l.length < 2) continue; const same = l.every((x) => ['expectedFee', 'longest', 'median', 'shortest', 'dimUnitNorm', 'weight', 'weightUnitNorm', 'currency', 'fnsku', 'asin'].every((f) => x[f] === l[0][f])); if (same) collapsed += l.length - 1; else ambiguousKeys.add(k); }
  const stats = { dataLines: body.length, used: rows.length, rowsNotRead: longLine + bad, noSku: bad, longLine, shiftedLines: shifted, withExpectedFee: rows.filter((w) => w.expectedFee != null).length, withDims: rows.filter((w) => w.hasDims).length, withWeight: rows.filter((w) => w.hasWeight).length, withFnsku: rows.filter((w) => w.fnsku).length, withAsin: rows.filter((w) => w.asin).length, unknownUnitRows, ambiguousKeys: ambiguousKeys.size, collapsedDuplicates: collapsed, unreadable, quotedMultiline: table.counts.quotedMultiline, oddLineEnd: table.counts.oddLineEnd };
  return { ok: true, rows, badRows: bad, longLine, shiftedLines: shifted, unreadableNumbers: Object.values(unreadable).reduce((p, q) => p + q, 0), unknownColumns, quotedMultiline: table.counts.quotedMultiline, strayQuote: table.counts.strayQuote, unterminatedQuote: table.counts.unterminatedQuote, convention: conv, columnsPresent: FEE_PREVIEW_COLUMNS.filter((c) => idx[c] >= 0), columnsAbsent: FEE_PREVIEW_COLUMNS.filter((c) => idx[c] < 0), expectedFeeColumn: expCol, ambiguousKeys: [...ambiguousKeys].map((k) => k.split('\u0001')), stats };
}
const nrm = (s) => String(s ?? '').trim().toLowerCase();
/** feePreviewLookup(result, sku, { store }) -> { status:'found'|'ambiguous'|'absent', row? }. SKU is byte-exact. A store filters only when the file has a store column. One candidate or nothing; never the last row. */
export function feePreviewLookup(result, sku, { store } = {}) {
  if (!result?.ok) return { status: 'absent' };
  let c = result.rows.filter((w) => w.sku === sku);
  if (store != null && store !== '' && c.some((w) => w.store)) c = c.filter((w) => nrm(w.store) === nrm(store));
  if (!c.length) return { status: 'absent' };
  const keys = new Set(c.map((w) => w.store + '\u0001' + w.sku)); if ([...keys].some((k) => result.ambiguousKeys.some((a) => a.join('\u0001') === k))) return { status: 'ambiguous' };
  const stores = new Set(c.map((w) => nrm(w.store))); if (stores.size > 1) return { status: 'ambiguous' };
  return { status: 'found', row: c[0] };
}
/** What this file proves and cannot prove, from counts. [{ code, count, text }]. Plain words for the report. */
export function describeFeePreviewContribution(r) {
  if (!r?.ok) return [];
  const s = r.stats, out = []; const add = (code, count, text) => out.push({ code, count, text });
  add('FP_SKUS', s.used, `${count(s.used, 'SKU line')} ${agree(s.used, 'was', 'were')} read from the Fee Preview.`);
  if (r.expectedFeeColumn) add('FP_EXPECTED_FEE', s.withExpectedFee, `${count(s.withExpectedFee, 'SKU')} ${agree(s.withExpectedFee, 'has', 'have')} Amazon's own expected fulfilment fee per unit (column ${r.expectedFeeColumn}). A fulfilment fee charged above that number can be compared with Amazon's own figure, with no table of ours in between. It is an estimate from Amazon's file as downloaded, not a bill.`);
  else add('FP_NO_EXPECTED_FEE_COLUMN', 1, 'This Fee Preview has no expected fulfilment fee column, so fulfilment fees cannot be compared with Amazon\'s own expected fee.');
  add('FP_DIMS', s.withDims, `${count(s.withDims, 'SKU')} ${agree(s.withDims, 'has', 'have')} all three dimensions with a recognised unit, and ${s.withWeight} have a weight with a recognised unit. These are the measurements Amazon holds for the SKU. They show what Amazon charged on, not what the product measures.`);
  add('FP_IDS', s.withAsin, `${count(s.withAsin, 'SKU')} ${agree(s.withAsin, 'carries', 'carry')} an ASIN and ${s.withFnsku} an FNSKU.`);
  if (s.ambiguousKeys) add('FP_AMBIGUOUS', s.ambiguousKeys, `${count(s.ambiguousKeys, 'SKU')} ${agree(s.ambiguousKeys, 'appears', 'appear')} more than once with different values. ${agree(s.ambiguousKeys, 'It is', 'They are')} held and no row is picked.`);
  if (s.unknownUnitRows) add('FP_UNKNOWN_UNITS', s.unknownUnitRows, `${count(s.unknownUnitRows, 'line')} ${agree(s.unknownUnitRows, 'uses', 'use')} a unit word this tool does not recognise. ${agree(s.unknownUnitRows, 'Its dimensions or weight are', 'Their dimensions or weight are')} not used.`);
  return out;
}
