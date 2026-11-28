// Settlement (Flat File V2) and Fee Preview parsing. Pure functions, no I/O, no network.
// Anything that cannot be read is counted and reported, never guessed.

export const SETTLEMENT_COLUMNS = ['settlement-id', 'settlement-start-date', 'settlement-end-date', 'deposit-date', 'total-amount', 'currency', 'transaction-type', 'order-id', 'merchant-order-id', 'adjustment-id', 'shipment-id', 'marketplace-name', 'amount-type', 'amount-description', 'amount', 'fulfillment-id', 'posted-date', 'posted-date-time', 'order-item-code', 'merchant-order-item-id', 'merchant-adjustment-item-id', 'sku', 'quantity-purchased', 'promotion-id'];
const NEEDED = ['amount-type', 'amount-description', 'amount'];
const V1_MARKERS = ['price-type', 'item-related-fee-type', 'item-related-fee-amount', 'price-amount', 'order-fee-type'];

export const LIMITS = { maxBytes: 150e6, maxRows: 1_000_000, maxFieldLen: 500 };

/** Bytes -> text. Excel and some tools save UTF-16; Amazon files are normally UTF-8. Returns { text, encoding }. */
export function decodeBytes(buf) {
  const u = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  if (u.length >= 2 && u[0] === 0xFF && u[1] === 0xFE) return { text: new TextDecoder('utf-16le').decode(u.subarray(2)), encoding: 'utf-16le' };
  if (u.length >= 2 && u[0] === 0xFE && u[1] === 0xFF) return { text: new TextDecoder('utf-16be').decode(u.subarray(2)), encoding: 'utf-16be' };
  return { text: new TextDecoder('utf-8').decode(u), encoding: 'utf-8' };
}
const stripBom = (s) => (s.charCodeAt(0) === 0xFEFF ? s.slice(1) : s);

/** Parses one amount string using the file's number convention. Returns a finite number or null. */
export function parseAmount(raw, conv) {
  if (raw == null) return null;
  let s = String(raw).trim().replace(/[\s\u00a0]/g, ''); if (s === '') return null;
  let neg = false;
  if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
  if (s.endsWith('-')) { neg = !neg; s = s.slice(0, -1); }
  if (s.startsWith('-')) { neg = !neg; s = s.slice(1); } else if (s.startsWith('+')) s = s.slice(1);
  if (!/^[\d.,']+$/.test(s) || !/\d/.test(s)) return null;
  s = s.replace(/'/g, '');
  const dec = conv === 'comma' ? ',' : '.', grp = dec === ',' ? '.' : ',';
  const di = s.lastIndexOf(dec);
  let intPart = di >= 0 ? s.slice(0, di) : s, frac = di >= 0 ? s.slice(di + 1) : '';
  if (frac !== '' && !/^\d+$/.test(frac)) return null;
  if (intPart.includes(dec)) return null;
  const gre = grp === '.' ? '\\.' : ',';
  if (!(/^\d+$/.test(intPart) || new RegExp('^\\d{1,3}(?:' + gre + '\\d{3})+$').test(intPart) || (intPart === '' && frac !== ''))) return null;
  intPart = intPart.split(grp).join('');
  const n = Number((intPart || '0') + (frac ? '.' + frac : ''));
  if (!Number.isFinite(n)) return null;
  return neg ? -n : n;
}

/** Dimensions and weights never have thousands separators: a single . or , is the decimal mark, whichever the file uses. */
export function parseLoose(raw) { const s = String(raw ?? '').trim(); if (!/^\d+(?:[.,]\d{1,6})?$/.test(s)) return null; const n = Number(s.replace(',', '.')); return Number.isFinite(n) ? n : null; }

/** Picks the number convention of a whole file from its amount column. */
export function detectConvention(values) {
  let comma = 0, dot = 0;
  for (const v of values) { const s = String(v ?? '').trim(); if (/^[-(]?\d[\d.]*,\d{1,2}\)?-?$/.test(s)) comma++; else if (/^[-(]?\d[\d,]*\.\d{1,2}\)?-?$/.test(s)) dot++; }
  return comma > dot ? 'comma' : 'dot';
}

/** Date -> {day: 'YYYY-MM-DD'|null, t: number|null, ambiguous: bool}. Day-first only when unambiguous or dotted. */
export function parseDate(raw) {
  const s = String(raw ?? '').trim(); if (!s) return { day: null, t: null, ambiguous: false };
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2}| ?UTC)?$/);
  let y, mo, d, hh = 0, mi = 0, ss = 0, amb = false;
  if (m) { [y, mo, d] = [+m[1], +m[2], +m[3]]; hh = +(m[4] || 0); mi = +(m[5] || 0); ss = +(m[6] || 0); }
  else if ((m = s.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})(?: (\d{1,2}):(\d{2})(?::(\d{2}))?)?$/))) { [d, mo, y] = [+m[1], +m[2], +m[3]]; hh = +(m[4] || 0); mi = +(m[5] || 0); ss = +(m[6] || 0); }
  else if ((m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?: (\d{1,2}):(\d{2})(?::(\d{2}))?)?$/))) {
    const a = +m[1], b = +m[2]; y = +m[3]; hh = +(m[4] || 0); mi = +(m[5] || 0); ss = +(m[6] || 0);
    if (a > 12) { d = a; mo = b; } else if (b > 12) { mo = a; d = b; } else if (a === b) { d = a; mo = b; } else return { day: null, t: null, ambiguous: true };
  } else return { day: null, t: null, ambiguous: false, bad: true };
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || hh > 23 || mi > 59 || ss > 59) return { day: null, t: null, ambiguous: false, bad: true };
  if (y < 2000 || y > 2100) return { day: null, t: null, ambiguous: false, bad: true }; // P3: absurd years are unreadable, not dates
  const t = Date.UTC(y, mo - 1, d, hh, mi, ss); const dt = new Date(t);
  if (dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return { day: null, t: null, ambiguous: false, bad: true };
  return { day: dt.toISOString().slice(0, 10), t, ambiguous: amb };
}

function splitLines(text) { return text.split(/\r\n|\n|\r/); }

/**
 * Parse a settlement file. Returns { ok, error?, rows, stats, notes }.
 * rows[i].line is the 1-based line number in the uploaded file (the header is line 1).
 */
export function parseSettlement(text, opts = {}) {
  const lim = { ...LIMITS, ...opts };
  const notes = [];
  if (typeof text !== 'string' || text.length === 0) return { ok: false, error: 'EMPTY', message: 'The file is empty.' };
  if (text.length > lim.maxBytes) return { ok: false, error: 'TOO_LARGE', message: 'The file is larger than the supported size.' };
  text = stripBom(text);
  if (text.slice(0, 4000).includes('\u0000')) return { ok: false, error: 'ENCODING', message: 'The file looks like it was saved in a different text encoding (it contains null characters). Open the file you downloaded from Amazon without re-saving it, or save it as UTF-8 text.' };
  const replacementChars = (text.match(/\uFFFD/g) || []).length;
  const head = text.slice(0, 2000).trimStart();
  if (head.startsWith('<?xml') || head.startsWith('<')) return { ok: false, error: 'OLD_FORMAT_XML', message: 'This looks like the old XML settlement report. Amazon removed it on 2026-11-11. Download the Flat File V2 settlement report instead.' };
  const lines = splitLines(text);
  const header = lines[0].split('\t').map((h) => h.trim().toLowerCase());
  if (header.length < 3) return { ok: false, error: 'NOT_TSV', message: 'The first line is not a tab-delimited header. Use the tab-delimited Flat File V2 settlement report.' };
  if (V1_MARKERS.some((m) => header.includes(m))) return { ok: false, error: 'OLD_FORMAT_V1', message: 'This looks like the old flat-file settlement report (it has separate price and fee columns). Amazon removed it on 2026-11-11. Download the Flat File V2 settlement report instead.' };
  const idx = Object.fromEntries(SETTLEMENT_COLUMNS.map((c) => [c, header.indexOf(c)]));
  const missingNeeded = NEEDED.filter((c) => idx[c] < 0);
  if (missingNeeded.length) return { ok: false, error: 'MISSING_COLUMNS', message: 'Missing required columns: ' + missingNeeded.join(', ') + '. This does not look like a Flat File V2 settlement report.', missing: missingNeeded };
  const missingOptional = SETTLEMENT_COLUMNS.filter((c) => idx[c] < 0);
  const g = (cells, c) => { const i = idx[c]; if (i < 0) return ''; const v = cells[i] ?? ''; return v.length > lim.maxFieldLen ? v.slice(0, lim.maxFieldLen) : v; };

  let end = lines.length; while (end > 1 && lines[end - 1].trim() === '') end--;
  const dataLines = end - 1;
  let truncated = false;
  if (dataLines > lim.maxRows) { truncated = true; end = 1 + lim.maxRows; notes.push(`Only the first ${lim.maxRows} data rows were read.`); }
  // a final line that is shorter than the header is a cut-off download
  const lastCells = lines[end - 1] ? lines[end - 1].split('\t') : [];
  let cutLast = false;
  if (end > 1 && lastCells.length < header.length - 1 && !truncated && lastCells.length > 0) { cutLast = true; end--; notes.push('The last line of the file was cut off and was ignored.'); }

  const amountsRaw = []; for (let i = 1; i < end && amountsRaw.length < 5000; i++) { const c = lines[i].split('\t'); const a = c[idx['amount']]; if (a) amountsRaw.push(a); }
  const conv = detectConvention(amountsRaw);
  const rows = []; const keys = []; const stats = { dataLines: Math.max(0, end - 1), summaryRows: 0, blank: 0, badAmount: 0, badDate: 0, ambiguousDate: 0, shortLine: 0, used: 0, truncated: truncated || cutLast, convention: conv, replacementChars };
  const summaries = [];
  for (let i = 1; i < end; i++) {
    const raw = lines[i]; if (raw.trim() === '') { stats.blank++; continue; }
    const cells = raw.split('\t');
    if (cells.length < Math.max(idx['amount'], idx['amount-description'], idx['amount-type']) + 1) { stats.shortLine++; continue; }
    const amountType = g(cells, 'amount-type').trim(), desc = g(cells, 'amount-description').trim(), amountRaw = g(cells, 'amount').trim();
    if (!amountType && !desc && !amountRaw) { // the settlement summary row (ids, dates, total) carries no amount line
      stats.summaryRows++; summaries.push({ line: i + 1, settlementId: g(cells, 'settlement-id'), totalRaw: g(cells, 'total-amount'), currency: g(cells, 'currency') }); continue; }
    const amount = parseAmount(amountRaw, conv); if (amount === null) { stats.badAmount++; continue; }
    const pd = parseDate(g(cells, 'posted-date-time') || g(cells, 'posted-date'));
    const pd2 = pd.day ? pd : parseDate(g(cells, 'posted-date'));
    const use = pd.day ? pd : pd2;
    if (use.ambiguous) stats.ambiguousDate++; else if (use.bad) stats.badDate++;
    const qRaw = g(cells, 'quantity-purchased').trim(); const q = /^\d+$/.test(qRaw) ? Number(qRaw) : null;
    rows.push({ line: i + 1, settlementId: g(cells, 'settlement-id'), type: g(cells, 'transaction-type').trim(), orderId: g(cells, 'order-id').trim(), orderItemCode: g(cells, 'order-item-code').trim(), shipmentId: g(cells, 'shipment-id').trim(), adjustmentItemId: g(cells, 'merchant-adjustment-item-id').trim(), sku: g(cells, 'sku').trim(), amountType, desc, amount, qty: q && q > 0 && q < 100000 ? q : null, day: use.day, t: use.t, currency: g(cells, 'currency').trim() || null, marketplace: g(cells, 'marketplace-name').trim() });
    keys.push(raw);
  }
  // Reconcile each settlement against its own summary total. A cut-off, partial, tampered or half-unreadable file does not add up.
  const cents = (v) => Math.round(v * 100); const by = new Map();
  rows.forEach((r, ix) => { let b = by.get(r.settlementId); if (!b) by.set(r.settlementId, b = { raw: 0, seen: new Set(), dupIdx: [], dupSum: 0 }); const c = cents(r.amount); b.raw += c; if (b.seen.has(keys[ix])) { b.dupIdx.push(ix); b.dupSum += c; } else b.seen.add(keys[ix]); });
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
  if (drop.size) { const kept = rows.filter((_, ix) => !drop.has(ix)); rows.length = 0; rows.push(...kept); }
  stats.used = rows.length;
  if (!rows.length) return { ok: false, error: 'NO_ROWS', message: 'The file has a header but no readable fee or price lines.' };
  return { ok: true, rows, stats, summaries, reconcile, notes, missingOptional, convention: conv };
}

/** Fee Preview: tab-delimited, official attribute names. Unknown columns ignored, missing ones reported. */
export const FEE_PREVIEW_COLUMNS = ['sku', 'fnsku', 'asin', 'amazon-store', 'your-price', 'sales-price', 'longest-side', 'median-side', 'shortest-side', 'unit-of-dimension', 'item-package-weight', 'unit-of-weight', 'currency', 'estimated-fee-total', 'estimated-referral-fee-per-unit', 'product-size-tier', 'product-size-weight-band', 'expected-fulfillment-fee-per-unit', 'expected-domestic-fulfilment-fee-per-unit', 'has-local-inventory'];
export function parseFeePreview(text) {
  if (typeof text !== 'string' || !text) return { ok: false, error: 'EMPTY', message: 'The Fee Preview file is empty.' };
  text = stripBom(text); const lines = splitLines(text);
  const header = lines[0].split('\t').map((h) => h.trim().toLowerCase());
  if (!header.includes('sku')) return { ok: false, error: 'MISSING_COLUMNS', message: 'The Fee Preview file has no sku column.' };
  const idx = Object.fromEntries(FEE_PREVIEW_COLUMNS.map((c) => [c, header.indexOf(c)]));
  const rows = []; let bad = 0; const amounts = [];
  for (let i = 1; i < lines.length; i++) { const c = lines[i].split('\t'); for (const k of ['your-price', 'expected-fulfillment-fee-per-unit', 'expected-domestic-fulfilment-fee-per-unit', 'estimated-referral-fee-per-unit']) if (idx[k] >= 0 && c[idx[k]]) amounts.push(c[idx[k]]); }
  const conv = detectConvention(amounts);
  const get = (c, k) => (idx[k] >= 0 ? (c[idx[k]] ?? '').trim() : '');
  const num = (c, k) => { const v = get(c, k); if (v === '') return null; const n = parseAmount(v, conv); return n; };
  const loose = (c, k) => { const v = get(c, k); return v === '' ? null : parseLoose(v); };
  for (let i = 1; i < lines.length; i++) {
    if (!lines[i].trim()) continue; const c = lines[i].split('\t'); const sku = get(c, 'sku'); if (!sku) { bad++; continue; }
    rows.push({ line: i + 1, sku, asin: get(c, 'asin'), store: get(c, 'amazon-store'), price: num(c, 'your-price'), longest: loose(c, 'longest-side'), median: loose(c, 'median-side'), shortest: loose(c, 'shortest-side'), dimUnit: get(c, 'unit-of-dimension').toLowerCase(), weight: loose(c, 'item-package-weight'), weightUnit: get(c, 'unit-of-weight').toLowerCase(), currency: get(c, 'currency') || null, referralPerUnit: num(c, 'estimated-referral-fee-per-unit'), sizeTier: get(c, 'product-size-tier') || get(c, 'product-size-weight-band') || null, expectedFee: idx['expected-fulfillment-fee-per-unit'] >= 0 ? num(c, 'expected-fulfillment-fee-per-unit') : num(c, 'expected-domestic-fulfilment-fee-per-unit'), expectedFeeColumn: idx['expected-fulfillment-fee-per-unit'] >= 0 ? 'expected-fulfillment-fee-per-unit' : idx['expected-domestic-fulfilment-fee-per-unit'] >= 0 ? 'expected-domestic-fulfilment-fee-per-unit' : null });
  }
  return { ok: true, rows, badRows: bad, convention: conv, columnsPresent: FEE_PREVIEW_COLUMNS.filter((c) => idx[c] >= 0), columnsAbsent: FEE_PREVIEW_COLUMNS.filter((c) => idx[c] < 0) };
}
