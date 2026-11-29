// Export text primitives (workstream D). Text that came from the seller's files is data:
// it is cleaned and never interpreted, and it never reaches a spreadsheet as a live formula.
const CTRL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069\u200b-\u200f\ufeff]/g;
const NUMERIC = /^[+-]?\d+(?:[.,]\d+)?$/;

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
  if (NUMERIC.test(raw.trim())) return raw.trim();
  let s = clean(v, 1000);
  if (/^[=+\-@]/.test(s) || /^[\s]*[=+\-@]/.test(s)) s = "'" + s;
  return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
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
