import { readDate } from '../loop/ledger.js';

export const BANK_STATEMENT_PARSER_VERSION = 'bank-statement-preview-1';
export const ISO_4217_LIST_ONE_PUBLISHED = '2026-09-17';
// Exponents are from SIX Group's ISO 4217 List One (2026-09-17).
// A null exponent means ISO publishes N.A.; undefined means the code is absent from this snapshot.
const ISO_MINOR_UNIT_EXPONENT = Object.freeze(Object.fromEntries([
  ...'BIF CLP DJF GNF ISK JPY KMF KRW PYG RWF UGX UYI VND VUV XAF XOF XPF'.split(' ').map(code => [code, 0]),
  ...'AED AFN ALL AMD AOA ARS AUD AWG AZN BAM BBD BDT BMD BND BOB BOV BRL BSD BTN BWP BYN BZD CAD CDF CHE CHF CHW CNY COP COU CRC CUP CVE CZK DKK DOP DZD EGP ERN ETB EUR FJD FKP GBP GEL GHS GIP GMD GTQ GYD HKD HNL HTG HUF IDR ILS INR IRR JMD KES KGS KHR KPW KYD KZT LAK LBP LKR LRD LSL MAD MDL MGA MKD MMK MNT MOP MRU MUR MVR MWK MXN MXV MYR MZN NAD NGN NIO NOK NPR NZD PAB PEN PGK PHP PKR PLN QAR RON RSD RUB SAR SBD SCR SDG SEK SGD SHP SLE SOS SRD SSP STN SVC SYP SZL THB TJS TMT TOP TRY TTD TWD TZS UAH USD USN UYU UZS VED VES WST XAD XCD XCG YER ZAR ZMW ZWG'.split(' ').map(code => [code, 2]),
  ...'BHD IQD JOD KWD LYD OMR TND'.split(' ').map(code => [code, 3]),
  ...'CLF UYW'.split(' ').map(code => [code, 4]),
  ...'XAG XAU XBA XBB XBC XBD XDR XPD XPT XSU XTS XUA XXX'.split(' ').map(code => [code, null])
]));
export function currencyMinorUnits(currency) {
  return Object.hasOwn(ISO_MINOR_UNIT_EXPONENT, currency) ? ISO_MINOR_UNIT_EXPONENT[currency] : undefined;
}
function fail(message, status = 400) {
  throw Object.assign(new Error(message), { status });
}
function normalizeReference(value) {
  return String(value ?? '').normalize('NFKC').trim().toLocaleLowerCase('en');
}
function parseMoneyMinor(value, decimal, thousands, precision) {
  const raw = String(value ?? '').trim();
  if (!raw || !Number.isInteger(precision) || precision < 0 || precision > 4) return raw ? NaN : null;
  const dec = decimal === ',' ? ',' : '.';
  const grp = thousands || '';
  if (grp && grp === dec) return NaN;
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const grouped = grp ? `(?:\\d{1,3}(?:${esc(grp)}\\d{3})+|\\d+)` : '\\d+';
  const fraction = precision ? `(\\d{1,${precision}})` : '(\\d+)';
  const re = new RegExp(`^(-?)(${grouped})(?:${esc(dec)}${fraction})?$`);
  const match = re.exec(raw);
  if (!match) return NaN;
  const fractionRaw = precision ? (match[3] ?? '') : (match[3] ?? '');
  if (!precision && fractionRaw) return NaN;
  const integer = grp ? match[2].split(grp).join('') : match[2];
  const scale = 10 ** precision;
  const minor = BigInt(integer) * BigInt(scale) + BigInt((fractionRaw || '').padEnd(precision, '0') || '0');
  const signed = match[1] === '-' ? -minor : minor;
  const number = Number(signed);
  return Number.isSafeInteger(number) ? number : NaN;
}
function resolveDirection(profile, amountMinor, rawDirection) {
  if (profile.amountMode === 'signed') {
    const positiveDirection = profile.positiveDirection;
    if (!['CREDIT', 'DEBIT'].includes(positiveDirection)) fail('A signed amount requires an explicitly declared positiveDirection of CREDIT or DEBIT.');
    if (amountMinor === 0) return { direction: 'ZERO', signedMinor: 0 };
    const direction = (amountMinor > 0) === (positiveDirection === 'CREDIT') ? 'CREDIT' : 'DEBIT';
    return { direction, signedMinor: direction === 'CREDIT' ? Math.abs(amountMinor) : -Math.abs(amountMinor) };
  }
  if (profile.amountMode === 'absolute-with-direction') {
    const map = profile.directionValues;
    if (!map || !Array.isArray(map.CREDIT) || !Array.isArray(map.DEBIT) || !profile.columns.direction) {
      fail('An absolute amount requires an explicit direction column and CREDIT/DEBIT value mapping.');
    }
    const value = normalizeReference(rawDirection);
    const direction = map.CREDIT.some(x => normalizeReference(x) === value) ? 'CREDIT'
      : map.DEBIT.some(x => normalizeReference(x) === value) ? 'DEBIT' : null;
    if (!direction) return { direction: null, signedMinor: null, error: 'Direction value is not in the confirmed CREDIT/DEBIT mapping.' };
    if (amountMinor < 0) return { direction: null, signedMinor: null, error: 'Absolute-with-direction amounts must not contain a sign.' };
    return { direction, signedMinor: direction === 'CREDIT' ? amountMinor : -amountMinor };
  }
  fail('amountMode must be signed or absolute-with-direction.');
}
function headerIndex(headers, name) {
  if (!name) return null;
  const ix = headers.indexOf(name);
  if (ix < 0) fail(`Mapped bank-statement column "${name}" is not present in the header.`);
  return ix;
}
function addSafe(total, amount) {
  const next = total + amount;
  if (!Number.isSafeInteger(next)) fail('Statement totals exceed JavaScript safe integer precision; split the statement.');
  return next;
}

function detectHeaderDelimiter(text) {
  const first = String(text).replace(/^\uFEFF/, '').split(/\r\n|\n|\r/).find(line => line.trim() !== '') ?? '';
  const candidates = [',', ';', '\t', '|'];
  const priority = ['\t', ';', ',', '|'];
  const counts = candidates.map((delimiter) => {
    let quoted = false, count = 0;
    for (let i = 0; i < first.length; i++) {
      const ch = first[i];
      if (ch === '"') {
        if (quoted && first[i + 1] === '"') i++;
        else quoted = !quoted;
      } else if (!quoted && ch === delimiter) count++;
    }
    return { delimiter, count };
  });
  return counts.sort((a, b) => b.count - a.count || priority.indexOf(a.delimiter) - priority.indexOf(b.delimiter))[0].delimiter;
}

/** RFC-4180-style delimited reader that preserves record-start physical line numbers. */
function readBankDelimited(text, delimiter, maxRows) {
  const input = String(text).replace(/^\uFEFF/, '');
  const records = [];
  const blankLines = [];
  let leadingBlankLineCount = 0;
  let cells = [], field = '', quoted = false, afterQuote = false;
  let line = 1, recordLine = 1, touched = false, truncated = false;
  const pushRecord = () => {
    cells.push(field);
    if (touched || cells.length > 1) records.push({ row: recordLine, cells });
    else if (records.length === 0) leadingBlankLineCount++;
    else blankLines.push(recordLine);
    cells = []; field = ''; afterQuote = false; touched = false;
  };
  const overLimit = () => records.length > 0 && records.length - 1 + blankLines.length > maxRows;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (quoted) {
      if (ch === '"') {
        if (input[i + 1] === '"') { field += '"'; i++; }
        else { quoted = false; afterQuote = true; }
      } else if (ch === '\r' || ch === '\n') {
        field += '\n';
        if (ch === '\r' && input[i + 1] === '\n') i++;
        line++;
      } else field += ch;
      touched = true;
      continue;
    }
    if (afterQuote && ch !== delimiter && ch !== '\r' && ch !== '\n' && !/[ \t]/.test(ch)) {
      return { ok: false, error: 'Unexpected character after a closing quote in the bank statement.' };
    }
    if (ch === '"') {
      if (field !== '' || afterQuote) return { ok: false, error: 'A quote appeared inside an unquoted bank-statement field.' };
      quoted = true; touched = true;
    } else if (ch === delimiter) {
      cells.push(field); field = ''; afterQuote = false; touched = true;
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && input[i + 1] === '\n') i++;
      pushRecord();
      line++;
      recordLine = line;
      if (overLimit()) { truncated = true; break; }
    } else if (afterQuote && /[ \t]/.test(ch)) {
      // Ignore insignificant whitespace between a closing quote and the next delimiter.
    } else {
      field += ch; if (ch !== ' ' && ch !== '\t') touched = true;
    }
  }
  if (quoted) return { ok: false, error: 'The bank statement contains an unterminated quoted field.' };
  if (!truncated && (touched || cells.length > 0 || field !== '')) {
    pushRecord();
    if (overLimit()) truncated = true;
  }
  // Enforce the physical-record cap before header validation: a header plus more than 20,000 blank records is still over the preview limit.
  if (truncated) return { ok: true, delimiter, head: [], rows: [], blankLines, leadingBlankLineCount, truncated: true, raggedRows: 0 };
  if (records.length < 2) return { ok: false, error: 'The file has no header and data rows.' };
  const head = records[0].cells.map(value => value.trim());
  if (head.length < 2) return { ok: false, error: 'The file does not look like a table with columns.' };
  const body = records.slice(1, maxRows + 2);
  const raggedRows = body.filter(record => record.cells.length !== head.length).length;
  return {
    ok: true, delimiter, head,
    rows: body.map(record => ({ row: record.row, cells: record.cells })),
    blankLines,
    leadingBlankLineCount,
    truncated,
    raggedRows
  };
}

/** Parse a bank CSV/TSV using a seller-confirmed, exact header/value profile. */
export function parseBankStatement(text, profile = {}) {
  if (typeof text !== 'string' || Buffer.byteLength(text, 'utf8') > 6 * 1024 * 1024) fail('Bank statement must be text and no larger than 6 MB.', 413);
  if (profile.confirmed !== true) fail('The bank column mapping must be explicitly confirmed before preview.');
  const delimiters = { comma: ',', semicolon: ';', tab: '\t', pipe: '|' };
  const delimiter = profile.delimiter ?? 'auto';
  if (delimiter !== 'auto' && !Object.hasOwn(delimiters, delimiter)) fail('Delimiter must be auto, comma, semicolon, tab or pipe.');
  const resolvedDelimiter = delimiter === 'auto' ? detectHeaderDelimiter(text) : delimiters[delimiter];
  const t = readBankDelimited(text, resolvedDelimiter, 20000);
  if (!t.ok) fail(t.error);
  if (t.truncated) fail('Bank statement exceeds the 20,000-row safe preview limit.', 413);
  if (t.raggedRows) fail('Bank statement has rows with a different number of columns from the header.');
  if (t.head.some((h) => !h) || new Set(t.head).size !== t.head.length) fail('Bank statement header cells must be non-empty and unique.');
  const columns = profile.columns ?? {};
  const ix = {};
  for (const field of ['date','currency','transactionId','reference','invoiceNumber','orderRef','shippingId','description','counterparty','direction','amount','creditAmount','debitAmount']) ix[field] = headerIndex(t.head, columns[field]);
  if (ix.date === null || ix.currency === null) fail('Confirmed mapping requires date and currency columns.');
  const amountMode = profile.amountMode;
  if (amountMode === 'separate-credit-debit') {
    if (ix.creditAmount === null || ix.debitAmount === null) fail('Separate-column mode requires both creditAmount and debitAmount columns.');
  } else if (ix.amount === null) fail('Confirmed mapping requires an amount column.');
  if (amountMode === 'signed' && !['CREDIT','DEBIT'].includes(profile.positiveDirection)) fail('Signed amount mode requires positiveDirection.');
  if (amountMode === 'absolute-with-direction' && ix.direction === null) fail('Absolute amount mode requires a direction column.');
  if (!['signed','absolute-with-direction','separate-credit-debit'].includes(amountMode)) fail('Unsupported amountMode.');
  if (!['ISO','DMY','MDY'].includes(profile.dateOrder)) fail('Date order must be explicitly declared as ISO, DMY or MDY.');
  if (!['.', ','].includes(profile.decimal)) fail('Decimal separator must be explicitly declared as a comma or point.');
  if (typeof profile.thousands !== 'string' || profile.thousands.length > 1) fail('Thousands separator must be an explicit single character or an empty string.');
  const referenceFields = ['reference','invoiceNumber','orderRef','shippingId'].filter((f) => ix[f] !== null);
  if (!referenceFields.length && ix.transactionId === null) fail('Map at least one reference field or a stable transaction ID.');
  const transactionIdCounts = new Map();
  if (ix.transactionId !== null) for (const record of t.rows) {
    const id = String(record.cells[ix.transactionId] ?? '').trim();
    if (id) transactionIdCounts.set(id, (transactionIdCounts.get(id) ?? 0) + 1);
  }
  const duplicateTransactionIds = new Set([...transactionIdCounts].filter(([, count]) => count > 1).map(([id]) => id));
  const rows = [];
  const rejected = [];
  for (const record of t.rows) {
    const row = record.row, cells = record.cells;
    const get = (field) => ix[field] === null ? '' : String(cells[ix[field]] ?? '').trim();
    const reasons = [];
    const date = readDate(get('date'), profile.dateOrder);
    if (!date) reasons.push('The booking date cannot be read under the declared date order.');
    const currency = get('currency').toUpperCase();
    if (!/^[A-Z]{3}$/.test(currency)) reasons.push('Currency must be a three-letter ISO-style code; no currency is defaulted.');
    const standardPrecision = /^[A-Z]{3}$/.test(currency) ? currencyMinorUnits(currency) : undefined;
    const precisionOverride = profile.currencyPrecisionOverrides?.[currency];
    // An ISO code with N.A. is not a currency amount and cannot be overridden into one.
    const precision = standardPrecision === null ? null : (precisionOverride ?? standardPrecision);
    const precisionSource = standardPrecision === null ? 'ISO_NOT_APPLICABLE' :
      precisionOverride !== undefined ? 'SELLER_CONFIRMED_PROVIDER_OVERRIDE' : 'SIX_ISO_4217_LIST_ONE_2026-09-17';
    const precisionValid = Number.isInteger(precision) && precision >= 0 && precision <= 4;
    if (!precisionValid) reasons.push('Currency minor-unit precision is unknown or not applicable; provide an explicit confirmed provider-specific override before parsing.');
    let signedMinor = null, direction = null;
    if (precisionValid && amountMode === 'separate-credit-debit') {
      const creditRaw = get('creditAmount'), debitRaw = get('debitAmount');
      if (creditRaw && debitRaw) reasons.push('Both credit and debit amount columns are populated on the same row.');
      else if (!creditRaw && !debitRaw) reasons.push('Neither credit nor debit amount is populated.');
      else {
        const minor = parseMoneyMinor(creditRaw || debitRaw, profile.decimal, profile.thousands, precision);
        if (!Number.isSafeInteger(minor) || minor < 0) reasons.push('Amount is not valid under the declared separators and currency precision.');
        else { direction = creditRaw ? 'CREDIT' : 'DEBIT'; signedMinor = creditRaw ? minor : -minor; }
      }
    } else if (precisionValid) {
      const minor = parseMoneyMinor(get('amount'), profile.decimal, profile.thousands, precision);
      if (!Number.isSafeInteger(minor)) reasons.push('Amount is not valid under the declared separators and currency precision.');
      else {
        const resolved = resolveDirection(profile, minor, get('direction'));
        direction = resolved.direction; signedMinor = resolved.signedMinor;
        if (resolved.error) reasons.push(resolved.error);
      }
    }
    const transactionId = get('transactionId') || null;
    if (transactionId && duplicateTransactionIds.has(transactionId)) reasons.push('Duplicate transaction ID in this statement; every occurrence is withheld from matching.');
    const references = referenceFields.map((field) => get(field)).filter(Boolean);
    if (!references.length && !transactionId) reasons.push('No reference or stable transaction ID is present.');
    if (reasons.length) { rejected.push({ row, reasons }); continue; }
    rows.push({
      row, transactionId, date, direction, amountMinor: signedMinor, currency,
      currencyMinorUnits: precision, currencyPrecisionSource: precisionSource, references: [...new Set(references)],
      description: get('description') || null, counterparty: get('counterparty') || null
    });
  }
  const ignoredRows = t.blankLines.map(row => ({
    row, disposition: 'IGNORED', reason: 'Blank physical record; no transaction fields were present.'
  }));
  const totalsByCurrency = {};
  for (const currency of [...new Set(rows.map(x => x.currency))].sort()) {
    const items = rows.filter(x => x.currency === currency);
    totalsByCurrency[currency] = {
      creditMinor: items.filter(x => x.amountMinor > 0).reduce((total, item) => addSafe(total, item.amountMinor), 0),
      debitMinor: items.filter(x => x.amountMinor < 0).reduce((n, x) => addSafe(n, Math.abs(x.amountMinor)), 0),
      rowCount: items.length
    };
  }
  return {
    parserVersion: BANK_STATEMENT_PARSER_VERSION,
    currencyStandard: { name: 'ISO 4217 List One', published: ISO_4217_LIST_ONE_PUBLISHED, source: 'SIX Group — https://www.six-group.com/en/products-services/financial-information/market-reference-data/data-standards.html' },
    status: rejected.length || ignoredRows.length ? 'PARTIAL_REVIEW' : 'PARSED',
    source: { format: 'delimited-text', delimiter: t.delimiter, confirmedMapping: true, mappedColumns: columns },
    rowCount: t.rows.length, sourceRecordCount: t.rows.length + ignoredRows.length,
    acceptedCount: rows.length, rejectedCount: rejected.length, ignoredCount: ignoredRows.length,
    leadingBlankLineCount: t.leadingBlankLineCount,
    rows, rejected, ignoredRows, totalsByCurrency
  };
}

function decimalStringToMinor(value, precision) {
  if (value === null || value === undefined || value === '') return null;
  const raw = String(value).trim();
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(raw);
  if (!match || (match[3] ?? '').length > precision) return null;
  const magnitude = BigInt(match[2]) * BigInt(10 ** precision) + BigInt((match[3] ?? '').padEnd(precision, '0') || '0');
  const signed = match[1] === '-' ? -magnitude : magnitude;
  const n = Number(signed);
  return Number.isSafeInteger(n) ? n : null;
}

/** Exact references only; all results are advisory and never change invoice state. */
export function suggestBankInvoiceLinks(db, sellerId, transactions) {
  const invoices = db.prepare('SELECT number, shipment_key, total, json FROM invoices WHERE seller_id=?').all(sellerId).map((row) => {
    let doc = {}; try { doc = JSON.parse(row.json || '{}'); } catch {}
    return { ...row, doc, currency: String(doc.currency ?? '').toUpperCase(),
      refs: [row.number, doc.number, doc.orderId, doc.shippingId, String(row.shipment_key ?? '').replace(/^(SHIPMENT:|REFUND:)/, '')]
        .filter(Boolean).map(normalizeReference) };
  });
  const invoiceByRef = new Map();
  for (const invoice of invoices) for (const ref of new Set(invoice.refs)) {
    if (!invoiceByRef.has(ref)) invoiceByRef.set(ref, new Set());
    invoiceByRef.get(ref).add(invoice);
  }
  return transactions.map((transaction) => {
    if (transaction.direction !== 'CREDIT') return { row: transaction.row, status: 'NOT_INCOMING_PAYMENT', candidates: [], changesInvoiceState: false };
    const matching = new Map();
    for (const ref of transaction.references.map(normalizeReference)) {
      for (const invoice of invoiceByRef.get(ref) ?? []) matching.set(invoice.number, invoice);
    }
    const candidates = [...matching.values()];
    if (!candidates.length) return { row: transaction.row, status: 'UNMATCHED_REFERENCE', candidates: [], changesInvoiceState: false };
    if (candidates.length > 1) return { row: transaction.row, status: 'AMBIGUOUS_REFERENCE', candidates: candidates.map(x => ({ invoiceNumber: x.number })), changesInvoiceState: false };
    const invoice = candidates[0];
    if (!invoice.currency || invoice.currency !== transaction.currency) {
      return { row: transaction.row, status: 'CURRENCY_CONFLICT', candidates: [{ invoiceNumber: invoice.number, invoiceCurrency: invoice.currency || null }], changesInvoiceState: false };
    }
    const expectedMinor = decimalStringToMinor(invoice.total, transaction.currencyMinorUnits);
    if (expectedMinor === null) return { row: transaction.row, status: 'AMOUNT_UNVERIFIABLE', candidates: [{ invoiceNumber: invoice.number }], changesInvoiceState: false };
    if (expectedMinor !== transaction.amountMinor) {
      return { row: transaction.row, status: 'AMOUNT_CONFLICT', candidates: [{ invoiceNumber: invoice.number, expectedMinor, receivedMinor: transaction.amountMinor }], changesInvoiceState: false };
    }
    return { row: transaction.row, status: 'CANDIDATE_MATCH_REQUIRES_CONFIRMATION', candidates: [{ invoiceNumber: invoice.number, amountMinor: expectedMinor, currency: invoice.currency }], changesInvoiceState: false };
  });
}
