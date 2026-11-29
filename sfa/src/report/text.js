// Export text primitives (workstream D). Text that came from the seller's files is data:
// it is cleaned and never interpreted, and it never reaches a spreadsheet as a live formula.
// Control characters and every invisible or directional code point that can hide a formula or
// break a row: C0/C1 controls, line/paragraph separators, soft hyphen, combining grapheme joiner,
// Arabic letter mark, Mongolian vowel separator, zero-width set, word joiners, bidi isolates,
// Hangul filler and the variation selector. Stripped before anything else is decided.
import { parseAmount } from '../parse.js';

const CTRL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u0085\u00ad\u034f\u061c\u180e\u200b-\u200f\u2028\u2029\u202a-\u202e\u2060-\u2064\u2066-\u2069\u3164\ufeff\ufe0f]/g;
// A cell is a number when it has the shape the settlement parser accepts (parse.js parseAmount):
// a decimal comma or dot, thousands groups, parentheses for negative, a trailing minus.
const NUM_CHARS = /^[0-9\s\u00a0.,'\u2019()+-]+$/;

export const clean = (s, max = 200) => String(s ?? '').replace(CTRL, '').replace(/[\r\n\t]+/g, ' ').slice(0, max);

/**
 * One CSV cell.
 * Numbers (and strings that are only a number) are written as numbers, byte for byte: a leading
 * minus is a sign, not a formula, so a quoted amount is never changed. Everything else is cleaned
 * and, if it could start a formula in a spreadsheet, prefixed with an apostrophe. Text is capped
 * at 1000 characters (safety limit).
 */
export function csvCell(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : '';
  const raw = String(v ?? '');
  const quoted = (t) => (/[",\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t);
  // A number keeps the bytes the file gave us, so the evidence matches the source line. A value
  // that contains a comma is always quoted, or a decimal comma would split the row into two cells.
  if (looksLikeAmount(raw)) return quoted(raw.trim());
  let s = clean(v, 1000);
  // clean() has already removed every invisible character, so an invisibly prefixed formula is
  // caught here rather than reaching a spreadsheet as a live one.
  if (/^[\s]*[=+\-@]/.test(s)) s = "'" + s;
  return quoted(s);
}

/** True for the amount shapes parseAmount accepts, in either decimal convention. */
export function looksLikeAmount(raw) {
  const t = String(raw ?? '').trim();
  if (!t || !NUM_CHARS.test(t) || !/\d/.test(t)) return false;
  const a = parseAmount(t, 'dot');
  const b = parseAmount(t, 'comma');
  return (a != null && Number.isFinite(a)) || (b != null && Number.isFinite(b));
}
export const csvRow = (cells) => cells.map(csvCell).join(',');
export const csvBlock = (rows) => rows.map(csvRow).join('\n');
/** Fixed-order object -> CSV rows with an explicit header, so column order never depends on key order. */
export function csvTable(header, rows) {
  return [csvRow(header), ...rows.map((r) => csvRow(header.map((h) => r[h])))].join('\n') + '\n';
}

const MD_SPECIAL = /[\\`*_{}[\]()#+!|~]/g;
const mdEscape = (c) => '\\' + c;

/**
 * Text for a Markdown file. Escapes HTML and Markdown, so text from a seller's file can never
 * become markup: no <img>, no ![..](..), no [..](..), no autolink, no code span, no table cell.
 * A reader who opens report.md therefore never fetches anything because of a crafted file.
 * The visible characters stay the same; only their meaning as markup is removed.
 */
export function mdText(s, max = 400) {
  return clean(s, max)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(MD_SPECIAL, mdEscape);
}

const URL_LIKE = /\b(?:(?:https?|ftp|file|javascript|vbscript|data|blob|mailto|tel|sms):|www\.)\S*/gi;
const EMAIL_LIKE = /[\w.+-]+@[\w-]+\.[\w.-]+/g;
const MD_LINK = /!?\[[^\]]*\]\([^)]*\)/g;

/**
 * Text that came from a seller's file and is about to be read by a person or pasted into a form.
 * Same cleaning as clean(), plus the things a crafted field uses to reach further than a form field:
 * markdown link and image syntax, bare URLs and e-mail addresses are removed, and the result is
 * capped. This is the one place that decides it; every case, paste text and report line uses it.
 */
export function dataText(s, max = 60) {
  let t = clean(s, 600)
    .replace(MD_LINK, ' ')
    .replace(URL_LIKE, ' ')
    .replace(EMAIL_LIKE, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!t) return '';
  return t.length > max ? t.slice(0, Math.max(1, max - 1)).trimEnd() + '\u2026' : t;
}

/** A SKU as it may appear in a case: short, and a placeholder when the value is not a plain SKU. */
export function skuText(s, rank) {
  const t = dataText(s, 60);
  if (!t) return '';
  if (!/^[A-Za-z0-9][A-Za-z0-9._:-]*$/.test(t)) return `[SKU with unusual characters, see evidence-${rank}.csv]`;
  return t;
}

/**
 * The finding title for text a person will read or paste. The engine builds a title that contains the
 * seller's SKU word for word, so the title is the way a crafted SKU would get past skuText(): the SKU
 * is replaced by what skuText() would print for it, then the title is cleaned like any other file data.
 * (F's patch S-11, feat/sfa-v2-security.)
 */
export function titleText(finding, rank, max = 300) {
  const title = String(finding?.title ?? '');
  const sku = finding?.sku == null ? '' : String(finding.sku);
  if (!sku) return dataText(title, max);
  const shown = skuText(sku, rank);
  if (shown === dataText(sku, 60) && shown === sku) return dataText(title, max); // a plain SKU prints as itself: nothing to replace
  // Only whole-token occurrences count: the characters either side must not be letters or digits. A short
  // SKU such as "A1" inside "A12" or "TV" inside "TVs" is not an occurrence.
  const alnum = /[A-Za-z0-9]/;
  const hits = [];
  for (let i = title.indexOf(sku); i !== -1; i = title.indexOf(sku, i + 1)) {
    const before = i === 0 ? '' : title[i - 1]; const after = title[i + sku.length] ?? '';
    if (!alnum.test(before) && !alnum.test(after)) hits.push(i);
  }
  const anywhere = title.split(sku).length - 1;
  // Exactly one whole-token occurrence and no other trace of the SKU text: replace it. Anything else (not found,
  // found twice, or also inside another word) is never half-substituted: the generic title is used.
  if (hits.length === 1 && anywhere === 1) return dataText(title.slice(0, hits[0]) + shown + title.slice(hits[0] + sku.length), max);
  return dataText(`${finding?.rule ?? 'Finding'} finding on a SKU with unusual characters (see evidence-${rank}.csv)`, max);
}
