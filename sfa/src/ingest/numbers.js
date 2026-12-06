// Number parsing (moved unchanged from parse.js). Amazon prints amounts in the marketplace locale (docs/research/amazon-report-formats.md 2.2).
/** Normalizes one amount string under the file's number convention into its exact parts, or null when parseAmount would refuse it. Same rules as parseAmount; nothing is rounded. */
export function amountParts(raw, conv) {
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
  return { neg, int: intPart || '0', frac, value: neg ? -n : n };
}

/** Parses one amount string using the file's number convention. Returns a finite number or null. */
export function parseAmount(raw, conv) {
  const p = amountParts(raw, conv);
  return p ? p.value : null;
}

/** True when normalized amount parts carry value past the currency's minor-unit exponent e (digits past e are not all zero). Exact on the string: '2,100' at e=2 loses nothing, '2,1000' and '0,001' do. */
export const hasExcessPrecision = (parts, e) => parts.frac.length > e && /[1-9]/.test(parts.frac.slice(e));

/** Dimensions and weights never have thousands separators: a single . or , is the decimal mark, whichever the file uses. */
export function parseLoose(raw) { const s = String(raw ?? '').trim(); if (!/^\d+(?:[.,]\d{1,6})?$/.test(s)) return null; const n = Number(s.replace(',', '.')); return Number.isFinite(n) ? n : null; }

/**
 * Classifies one amount string by what it proves about the file's decimal convention.
 * 'comma' / 'dot': only that convention can read it (decisive). 'ambiguous': both conventions read it to DIFFERENT
 * values (a single 3-digit group, "1.234" or "1,234"). 'plain': no separator, both read it the same. 'invalid':
 * neither convention reads it (letters, currency symbols, broken grouping). 'empty': nothing there.
 * The normalisation (spaces and non-breaking spaces removed, sign and parentheses stripped) matches parseAmount.
 */
export function classifyAmountShape(raw) {
  if (raw == null) return 'empty';
  let s = String(raw).trim().replace(/[\s\u00a0]/g, ''); if (s === '') return 'empty';
  if (/^\(.*\)$/.test(s)) s = s.slice(1, -1);
  if (s.endsWith('-')) s = s.slice(0, -1);
  if (s.startsWith('-') || s.startsWith('+')) s = s.slice(1);
  if (!/^[\d.,']+$/.test(s) || !/\d/.test(s)) return 'invalid';
  s = s.replace(/'/g, '');
  const dots = s.split('.').length - 1, commas = s.split(',').length - 1;
  if (!dots && !commas) return 'plain';
  const grpOk = (parts) => /^\d{1,3}$/.test(parts[0]) && parts.slice(1).every((p) => /^\d{3}$/.test(p));
  if (dots && commas) { // the rightmost separator is the decimal mark; the other must be valid thousands groups
    const dec = s.lastIndexOf(',') > s.lastIndexOf('.') ? ',' : '.';
    const di = s.lastIndexOf(dec), intPart = s.slice(0, di), frac = s.slice(di + 1);
    if (!/^\d+$/.test(frac)) return 'invalid';
    return grpOk(intPart.split(dec === ',' ? '.' : ',')) ? (dec === ',' ? 'comma' : 'dot') : 'invalid';
  }
  const sep = dots ? '.' : ',', n = dots + commas;
  if (n > 1) { // a repeated separator can only be thousands groups, so the decimal mark is the OTHER one
    return grpOk(s.split(sep)) ? (sep === ',' ? 'dot' : 'comma') : 'invalid';
  }
  const di = s.indexOf(sep), intPart = s.slice(0, di), frac = s.slice(di + 1);
  if (!/^\d+$/.test(frac) || (intPart !== '' && !/^\d+$/.test(intPart))) return 'invalid';
  if (frac.length === 3 && intPart.length <= 3) return 'ambiguous'; // "1.234": dot-decimal 1.234 or comma-thousands 1234
  return sep === ',' ? 'comma' : 'dot'; // a fraction of 1-2 or 4+ digits can only be a decimal part
}

/**
 * Analyses the number convention of a whole file from its amount strings (amounts and totals).
 * Returns { status, convention, decisiveComma, decisiveDot, ambiguous, ambiguousExamples, invalid, invalidExamples }.
 * status 'mixed': at least one value is decisive for EACH convention - the file is inconsistent and must be refused.
 * status 'ambiguous': no decisive value at all and at least one ambiguous one - the convention cannot be settled, refuse.
 * status 'consistent': convention is the settled one ('dot' when nothing settles it, which is safe: only plain values).
 */
export function analyzeConvention(values) {
  let decisiveComma = 0, decisiveDot = 0, ambiguous = 0, invalid = 0;
  let commaExample = '', dotExample = '';
  const ambiguousExamples = [], invalidExamples = [];
  // A value reaches the seller-facing refusal ONLY as [0-9.,+-] and at most 64 chars; anything else is named by
  // position ("amount 3"). No sanitise-and-truncate middle path: an over-long or odd cell is never echoed at all.
  const display = (v, n) => { const s = String(v).trim(); return /^[0-9.,+-]+$/.test(s) && s.length <= 64 ? s : `amount ${n}`; };
  let n = 0;
  for (const v of values) {
    n++;
    const c = classifyAmountShape(v);
    if (c === 'comma') { decisiveComma++; if (!commaExample) commaExample = display(v, n); }
    else if (c === 'dot') { decisiveDot++; if (!dotExample) dotExample = display(v, n); }
    else if (c === 'ambiguous') { ambiguous++; const d = display(v, n); if (ambiguousExamples.length < 3 && !ambiguousExamples.includes(d)) ambiguousExamples.push(d); }
    else if (c === 'invalid') { invalid++; const d = display(v, n); if (invalidExamples.length < 3 && !invalidExamples.includes(d)) invalidExamples.push(d); }
  }
  const status = decisiveComma > 0 && decisiveDot > 0 ? 'mixed' : (decisiveComma === 0 && decisiveDot === 0 && ambiguous > 0 ? 'ambiguous' : 'consistent');
  return { status, convention: decisiveComma > 0 ? 'comma' : 'dot', decisiveComma, decisiveDot, ambiguous, ambiguousExamples, invalid, invalidExamples, commaExample, dotExample };
}

/**
 * The refusal a parser returns when the file's number convention is inconsistent or cannot be settled, or null when
 * the convention is settled. One vocabulary and one pair of sentences for every report reader. `what` names the
 * report in the seller-facing message (e.g. 'settlement report', 'Fee Preview report', 'Reimbursements report').
 */
export function conventionRefusal(analysis, what = 'settlement report') {
  // Examples come from analyzeConvention already display-safe; the same bound is enforced here again so no caller
  // can put an unbounded or odd cell into a seller-facing sentence.
  const safe = (s) => { const t = String(s); return (/^[0-9.,+-]+$/.test(t) && t.length <= 64) || /^amount \d+$/.test(t) ? t : 'an amount in the file'; };
  if (analysis.status === 'mixed') { const cx = safe(analysis.commaExample), dx = safe(analysis.dotExample); return { ok: false, error: 'MIXED_NUMBER_FORMATS', message: `The amounts in this file use two different number formats: "${cx}" uses a comma for decimals and "${dx}" uses a dot. One file can only use one format, so the file was not read. Two things produce this and the file cannot say which: a report re-saved by a spreadsheet, or two reports from different locales added together. If you added two reports together, add them as separate files. Otherwise download it from Amazon again and add it unopened.` }; }
  if (analysis.status === 'ambiguous') { const ax = safe(analysis.ambiguousExamples[0]); return { ok: false, error: 'AMBIGUOUS_NUMBER_FORMAT', message: `The amounts in this file could be read two ways: "${ax}" can mean ${ax} as a decimal or a thousands grouping, and no amount in the file shows which one it is. The file was not read, because guessing could make every total wrong by a factor of a thousand. Nothing in this file settles which one it is, so the file was not read: guessing could make every total wrong by a factor of a thousand. Add the same ${what} for a period or marketplace where at least one amount carries a decimal, and the format is settled from that.` }; }
  return null;
}

/** Picks the number convention of a whole file from its amount column. */
export function detectConvention(values) {
  let comma = 0, dot = 0;
  for (const v of values) { const s = String(v ?? '').trim(); if (/^[-(]?\d[\d.]*,\d{1,2}\)?-?$/.test(s)) comma++; else if (/^[-(]?\d[\d,]*\.\d{1,2}\)?-?$/.test(s)) dot++; }
  return comma > dot ? 'comma' : 'dot';
}
