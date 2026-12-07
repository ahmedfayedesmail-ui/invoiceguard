// The neutral tabular reader. Declared columns in, neutral records out, with no vocabulary from any one source.
//
// It never guesses silently and never turns an unreadable value into a zero. A value it cannot read is a refusal with
// its row, its column and the reason, and the row is still reported so nothing disappears.
//
// Money is never a float: an amount is read as text, its separators are decided by the declared locale, and it becomes
// integer minor units in the currency's exponent. More precision than the currency allows is refused, never rounded.
import { sha256Bytes } from '../report/sha256.js';
import { exponentOrNull } from '../contracts/currency.js';
import { lineId } from '../contracts/line-id.js';

// The repo's own SHA-256, which runs in a browser as well as in Node: the reader is used on a page, so node:crypto is
// not available there.
const sha256 = (s) => sha256Bytes(new TextEncoder().encode(s)); // sha256Bytes returns hex

/** Split one line into cells. Quotes protect separators; a doubled quote is one quote. Returns null on an unclosed quote. */
function cells(line, delim) {
  const out = []; let cur = ''; let q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) {
      if (ch === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else q = false; }
      else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === delim) { out.push(cur); cur = ''; }
    else cur += ch;
  }
  if (q) return null;
  out.push(cur);
  return out;
}

/** The delimiter the file uses: declared, or the one that splits the first line into the most cells. */
function detectDelimiter(line, declared) {
  if (declared) return declared;
  const counts = [',', ';', '\t', '|'].map((d) => [d, (cells(line, d) ?? []).length]);
  counts.sort((a, b) => b[1] - a[1]);
  return counts[0][1] > 1 ? counts[0][0] : ',';
}

const norm = (s) => String(s ?? '').normalize('NFC').trim().toLowerCase().replace(/\s+/g, ' ');

/** Integer minor units from a money string, or { refused: reason }. No float ever touches the value. */
export function toMinor(text, currency, locale) {
  const raw = String(text ?? '').trim();
  if (!raw) return { empty: true };
  if (/[eE][-+]?\d/.test(raw)) return { refused: 'written in exponent notation' };
  const dec = locale === 'us' ? '.' : ',';
  const thou = locale === 'us' ? ',' : '.';
  if (raw.includes(dec) && raw.split(dec).length > 2) return { refused: 'more than one decimal separator' };
  let s = raw;
  // the decimal part is separated first, so a thousands separator is only checked on the whole-number part
  const decAt = s.lastIndexOf(dec);
  const intPart = decAt >= 0 ? s.slice(0, decAt) : s;
  const fracPart = decAt >= 0 ? s.slice(decAt + 1) : '';
  let intClean = intPart;
  if (intPart.includes(thou)) {
    const parts = intPart.split(thou);
    if (!parts.every((p, i) => (i === 0 ? /^-?\d{1,3}$/.test(p) : /^\d{3}$/.test(p)))) return { refused: 'a thousands separator is not between groups of three digits' };
    intClean = parts.join('');
  }
  s = decAt >= 0 ? `${intClean}${dec}${fracPart}` : intClean;
  if (!/^-?\d+(?:\.\d+)?$/.test(s.replace(dec, '.'))) return { refused: 'not a number' };
  const neg = s.startsWith('-');
  const body = neg ? s.slice(1) : s;
  const [whole, frac = ''] = body.split(dec);
  const code = String(currency ?? '').trim().toUpperCase();
  const exp = exponentOrNull(code);
  if (exp == null) return { refused: `the currency ${JSON.stringify(code)} is not an assigned ISO 4217 code, so the amount cannot be placed in minor units` };
  if (frac.length > exp) return { refused: `more precision than ${currency} allows (${exp} decimal place${exp === 1 ? '' : 's'})` };
  const digits = (whole || '0') + frac.padEnd(exp, '0');
  const n = Number(digits);
  if (!Number.isSafeInteger(n)) return { refused: 'too large to hold exactly' };
  return { minor: neg ? -n : n };
}

/** A date in a declared format, or { refused }. An ambiguous date is refused, never assumed. */
export function toDay(text, format) {
  const raw = String(text ?? '').trim();
  if (!raw) return { empty: true };
  const ok = (y, m, d) => {
    const t = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
    if (t.getUTCFullYear() !== Number(y) || t.getUTCMonth() !== Number(m) - 1 || t.getUTCDate() !== Number(d)) return null;
    return { day: `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}` };
  };
  if (format === 'YYYY-MM-DD') { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw); return m ? (ok(m[1], m[2], m[3]) ?? { refused: 'not a real date' }) : { refused: 'not in the declared format YYYY-MM-DD' }; }
  if (format === 'DD/MM/YYYY') { const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(raw); if (!m) return { refused: 'not in the declared format DD/MM/YYYY' }; if (Number(m[1]) <= 12 && Number(m[2]) <= 12) return { refused: 'ambiguous: both parts could be the month' }; return ok(m[3], m[2], m[1]) ?? { refused: 'not a real date' }; }
  if (format === 'MM/DD/YYYY') { const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(raw); if (!m) return { refused: 'not in the declared format MM/DD/YYYY' }; if (Number(m[1]) <= 12 && Number(m[2]) <= 12) return { refused: 'ambiguous: both parts could be the month' }; return ok(m[3], m[1], m[2]) ?? { refused: 'not a real date' }; }
  return { refused: `unknown date format ${format}` };
}

/**
 * readTable({ name, text, mapping, locale, dateFormat, currency, delimiter })
 *   mapping: { key: headerName | { index: n } } - what the caller needs; every key is required.
 *   currency: the currency to use when the file has no currency column.
 * -> { ok, file, sha256, delimiter, header, columns, records, refusals, limits }
 * ok:false with a reason means nothing was read: a missing required column refuses the whole file, never a partial read.
 */
export function readTable({ name, text, mapping, locale = 'eu', dateFormat = 'YYYY-MM-DD', currency = null, delimiter = null }) {
  const body = String(text ?? '').replace(/^\uFEFF/, '');
  const hash = sha256(body);
  const lines = body.split(/\r\n|\n|\r/).filter((l) => l.trim() !== '');
  if (!lines.length) return { ok: false, reason: 'the file is empty', file: name, sha256: hash };
  const delim = detectDelimiter(lines[0], delimiter);
  const header = cells(lines[0], delim);
  if (!header) return { ok: false, reason: 'the first line has an unclosed quote', file: name, sha256: hash };

  const columns = {}; const problems = [];
  for (const [key, want] of Object.entries(mapping)) {
    let index = -1; let matched = null;
    if (typeof want === 'object' && want && Number.isInteger(want.index)) { index = want.index; matched = header[index] ?? null; }
    else { const target = norm(want); index = header.findIndex((h) => norm(h) === target); matched = index >= 0 ? header[index] : null; }
    if (index < 0 || index >= header.length) problems.push(`no column for "${key}" (looked for ${JSON.stringify(want)})`);
    columns[key] = { header: matched, index };
  }
  if (problems.length) return { ok: false, reason: `the file does not have the columns this connector needs: ${problems.join('; ')}`, file: name, sha256: hash, header };

  // The decimal convention comes from the column, not from the page: a file that writes 10.00 is dot-decimal whatever the
  // page default says, and asking the seller to switch a setting first is asking them to solve our problem. Detection only
  // speaks when the column is unambiguous in one direction. A value with three digits after a dot (1.234) could be either
  // convention, so it is held with a reason rather than read as 1234 or 1.23.
  const amountAt = columns.amount?.index;
  let amountLocale = locale; const ambiguousAmount = new Set();
  if (amountAt != null) {
    // Each value votes on which separator is the decimal point: the one that comes last wins, and a value with only one
    // separator votes for it unless it has exactly three digits after it (1.234 could be either). An exponent is refused
    // for its own reason and does not vote. The column decides when every vote agrees; when they do not, nothing is
    // guessed and the values with a separator are held with a reason that says what the file contains.
    const vals = lines.slice(1).map((l) => (cells(l, delim)?.[amountAt] ?? '').trim()).filter(Boolean);
    let us = 0, eu = 0;
    for (const v of vals) {
      if (/[eE][-+]?\d/.test(v)) continue;
      const d = v.lastIndexOf('.'), c = v.lastIndexOf(',');
      if (d < 0 && c < 0) continue;
      if (d >= 0 && c >= 0) { if (d > c) us += 1; else eu += 1; continue; }
      const sep = d >= 0 ? '.' : ',';
      const frac = v.slice(Math.max(d, c) + 1);
      const count = (v.match(new RegExp('\\' + sep, 'g')) || []).length;
      if (count === 1 && /^\d{3}$/.test(frac)) continue; // could be a decimal with three places or a thousands group
      if (sep === '.') us += 1; else eu += 1;
    }
    const known = us && !eu ? 'us' : eu && !us ? 'eu' : null;
    if (known) amountLocale = known;
    else for (const v of vals) if (/[.,]/.test(v)) ambiguousAmount.add(v);
  }
  const records = []; const refusals = []; const limits = [];
  if (!mapping.currency && !currency) limits.push('the file has no currency column and no currency was declared: amounts cannot be placed in minor units');
  for (let r = 1; r < lines.length; r++) {
    const row = cells(lines[r], delim);
    if (!row) { refusals.push({ row: r + 1, key: null, value: null, reason: 'the line has an unclosed quote' }); continue; }
    const rec = { row: r + 1, source: { file: name, sha256: hash, row: r + 1 }, raw: {}, values: {} };
    let refused = false;
    // the currency is read before anything that needs it, whatever order the caller declared its columns in
    if (columns.currency) { const c = (row[columns.currency.index] ?? '').trim(); rec.values.currency = c || null; }
    for (const [key, col] of Object.entries(columns)) {
      const cell = row[col.index] ?? '';
      rec.raw[key] = cell;
      if (key === 'currency') { rec.values.currency = cell.trim() || null; continue; }
      if (key === 'amount') {
        const cur = rec.values.currency ?? currency;
        if (ambiguousAmount.has(cell.trim())) { // quote the cell the file actually wrote, and the two readings of it, never a fixed example: a message that names a value the seller's file does not contain is worse than none
          const v = cell.trim(); const amb = /^(\d{1,3})([.,])(\d{3})$/.exec(v);
          const why = amb ? `the ${amb[2] === '.' ? 'dot' : 'comma'} could be a decimal point or a thousands separator. It is held rather than guessed: the same digits read one way are ${v}, and read the other way they are ${amb[1]}${amb[3]}` : 'the amounts in this column are not all written the same way, so this one cannot be read with certainty';
          refusals.push({ row: r + 1, key, value: cell, reason: `this file writes ${v}, where ${why}.` }); refused = true; continue; }
        const m = toMinor(cell, cur, amountLocale);
        if (m.refused) { refusals.push({ row: r + 1, key, value: cell, reason: m.refused }); refused = true; continue; }
        rec.values.amountMinor = m.empty ? null : m.minor;
        if (m.empty) limits.push(`row ${r + 1}: the amount is empty and is kept as unknown, never as zero`);
        continue;
      }
      if (key === 'date') {
        const d = toDay(cell, dateFormat);
        if (d.refused) { refusals.push({ row: r + 1, key, value: cell, reason: d.refused }); refused = true; continue; }
        rec.values.day = d.empty ? null : d.day;
        continue;
      }
      rec.values[key] = cell.trim() === '' ? null : cell.trim();
    }
    // Every record carries its line id: a digest over the line's meaning, so a link made today resolves after the file is
    // re-exported with another delimiter, row order or date format. See src/contracts/line-id.js for the scope decision.
    if (!refused) { rec.id = lineId(rec.values); records.push(rec); }
  }
  if (!lines.slice(1).length) limits.push('the file has a header and no rows');
  return { ok: true, file: name, sha256: hash, delimiter: delim, header, columns, records, refusals, limits: [...new Set(limits)] };
}
