// Fee Preview parsing on the quote-aware reader. Header cells are normalised (hyphen, underscore or space), because one third party shows underscore names
// while Amazon's page shows hyphens (docs/research/amazon-report-formats.md section 3). Unknown columns are ignored and listed. Pure.
import { readTable } from './reader.js';
import { parseAmount, detectConvention, parseLoose } from './numbers.js';
export const FEE_PREVIEW_COLUMNS = ['sku', 'fnsku', 'asin', 'amazon-store', 'your-price', 'sales-price', 'longest-side', 'median-side', 'shortest-side', 'unit-of-dimension', 'item-package-weight', 'unit-of-weight', 'currency', 'estimated-fee-total', 'estimated-referral-fee-per-unit', 'product-size-tier', 'product-size-weight-band', 'expected-fulfillment-fee-per-unit', 'expected-domestic-fulfilment-fee-per-unit', 'has-local-inventory'];
const hnorm = (h) => String(h ?? '').replace(/^\uFEFF/, '').trim().replace(/^"+|"+$/g, '').trim().toLowerCase().replace(/[\s_]+/g, '-');
export const FEE_LIMITS = { maxBytes: 30e6, maxRows: 100_000 }; // declared budget; over the cap the file is refused, never half-read
export function parseFeePreview(text, opts = {}) {
  const lim = { ...FEE_LIMITS, maxBytes: opts.maxBytes ?? FEE_LIMITS.maxBytes, maxRows: opts.maxRows ?? FEE_LIMITS.maxRows };
  if (typeof text !== 'string' || !text) return { ok: false, error: 'EMPTY', message: 'The Fee Preview file is empty.' };
  if (text.length > lim.maxBytes) return { ok: false, error: 'TOO_LARGE', message: 'The Fee Preview file is larger than the supported size (30 MB). It was not read.' };
  text = text.charCodeAt(0) === 0xFEFF ? text.slice(1) : text;
  const fileIx = Number.isInteger(opts.file) ? opts.file : 0; const fileName = typeof opts.fileName === 'string' ? opts.fileName.slice(0, 200) : '';
  const table = readTable(text, { delimiter: '\t' }); const recs = table.records;
  if (recs.length - 1 > lim.maxRows) return { ok: false, error: 'TOO_MANY_ROWS', message: `The Fee Preview file has more than ${lim.maxRows} data lines. It was not read.`, maxRows: lim.maxRows };
  const header = recs[0].cells.map(hnorm);
  if (!header.includes('sku')) return { ok: false, error: 'MISSING_COLUMNS', message: 'The Fee Preview file has no sku column.' };
  if (header.filter((h, i) => h === 'sku' && header.indexOf(h) !== i).length) return { ok: false, error: 'MISSING_COLUMNS', message: 'The Fee Preview header repeats the sku column. The file is not read.' };
  const idx = Object.fromEntries(FEE_PREVIEW_COLUMNS.map((c) => [c, header.indexOf(c)]));
  const unknownColumns = header.filter((h) => h && !FEE_PREVIEW_COLUMNS.includes(h));
  const rows = []; let bad = 0, longLine = 0; const shifted = []; const amounts = []; const body = [];
  for (let i = 1; i < recs.length; i++) { const r = recs[i]; if (!r.raw.trim()) continue; body.push(r); }
  for (const r of body) for (const k of ['your-price', 'expected-fulfillment-fee-per-unit', 'expected-domestic-fulfilment-fee-per-unit', 'estimated-referral-fee-per-unit']) if (idx[k] >= 0 && r.cells[idx[k]]) amounts.push(r.cells[idx[k]]);
  const conv = detectConvention(amounts);
  const get = (c, k) => (idx[k] >= 0 ? (c[idx[k]] ?? '').trim() : '');
  const num = (c, k) => { const v = get(c, k); if (v === '') return null; return parseAmount(v, conv); };
  const loose = (c, k) => { const v = get(c, k); return v === '' ? null : parseLoose(v); };
  let unreadableNumbers = 0;
  for (const r of body) {
    const c = r.cells;
    if (c.length > header.length) { longLine++; if (shifted.length < 50) shifted.push(r.line); continue; } // shifted columns: not read
    const sku = get(c, 'sku'); if (!sku) { bad++; continue; }
    const price = num(c, 'your-price'), refer = num(c, 'estimated-referral-fee-per-unit');
    const exp = idx['expected-fulfillment-fee-per-unit'] >= 0 ? num(c, 'expected-fulfillment-fee-per-unit') : num(c, 'expected-domestic-fulfilment-fee-per-unit');
    for (const [k, v] of [['your-price', price], ['estimated-referral-fee-per-unit', refer]]) if (v === null && get(c, k) !== '') unreadableNumbers++;
    rows.push({ file: fileIx, fileName, source: 'fee_preview', line: r.line, sku, asin: get(c, 'asin'), store: get(c, 'amazon-store'), price, longest: loose(c, 'longest-side'), median: loose(c, 'median-side'), shortest: loose(c, 'shortest-side'), dimUnit: get(c, 'unit-of-dimension').toLowerCase(), weight: loose(c, 'item-package-weight'), weightUnit: get(c, 'unit-of-weight').toLowerCase(), currency: get(c, 'currency') || null, referralPerUnit: refer, sizeTier: get(c, 'product-size-tier') || get(c, 'product-size-weight-band') || null, expectedFee: exp, expectedFeeColumn: idx['expected-fulfillment-fee-per-unit'] >= 0 ? 'expected-fulfillment-fee-per-unit' : idx['expected-domestic-fulfilment-fee-per-unit'] >= 0 ? 'expected-domestic-fulfilment-fee-per-unit' : null });
  }
  return { ok: true, rows, badRows: bad, longLine, shiftedLines: shifted, unreadableNumbers, unknownColumns, quotedMultiline: table.counts.quotedMultiline, strayQuote: table.counts.strayQuote, unterminatedQuote: table.counts.unterminatedQuote, convention: conv, columnsPresent: FEE_PREVIEW_COLUMNS.filter((c) => idx[c] >= 0), columnsAbsent: FEE_PREVIEW_COLUMNS.filter((c) => idx[c] < 0) };
}
