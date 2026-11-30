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

// Only what can start markup in the middle of a line. Parentheses, braces, # + and ! cannot (a link needs [ and ], which stay escaped), so they stay readable.
const MD_SPECIAL = /[\\`*_[\]|~]/g;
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
    .replace(MD_SPECIAL, mdEscape)
    .replace(HOST_RUN, (m) => { // a host-shaped run never autolinks: its dots are escaped after the other escapes, never twice
      const dot = m.lastIndexOf('.');
      const cut = dot > 0 && isOurExt(m.slice(dot + 1)) ? dot : m.length;
      const host = m.slice(0, cut), tail = m.slice(cut);
      if (!host.includes('.')) return m; // our own file names (settlement-1.txt) are not hosts: one label before the extension, so nothing to escape
      return host.replace(/(?<!\\)\./g, '\\.') + tail; // in evil.com.txt only the host part is escaped, so evil.com cannot link
    });
}
// Extensions we put on files ourselves. They are not top-level domains, and a file name must stay readable.
// A list of line refs can also end mid-name (settlement-2.tx), so a prefix of one of these counts too.
const OUR_EXTS = ['txt', 'csv', 'tsv', 'json', 'md', 'html', 'htm', 'zip', 'xlsx', 'xls', 'pdf'];
const isOurExt = (label) => { const l = label.toLowerCase(); return l.length > 0 && OUR_EXTS.some((e) => e.startsWith(l)); };
// A run of labels joined by dots that ends in a 2+ letter label (with or without www), plus an optional /path. Labels may carry an already-escaped underscore. Ids such as D7:host:date keep their colons and dates.
const HOST_RUN = /(?<![\w.\\])(?:(?:[A-Za-z0-9]|\\_|-)+\.)+[A-Za-z]{2,}(?![\w-])(?:\/\S*)?/g;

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

/** The label that stands in front of the seller's own window note. Anything after it on that line is the seller's words, not ours. */
export const NOTE_LABEL = 'Your own note on the window (your words, quoted, not ours)';
/** The note the seller typed beside the claim window (deadline.sourceNote), as a quoted block: cleaned by dataText, quotes removed so it cannot close its own quote. Empty when there is none. */
export function quotedNote(s, max = 120) {
  const t = dataText(String(s ?? '').replace(/["\u201c\u201d`]/g, ' '), max);
  return t ? `${NOTE_LABEL}: "${t}"` : '';
}

/** A SKU as it may appear in a case: short, and a placeholder when the value is not a plain SKU. */
export function skuText(s, rank) {
  const t = dataText(s, 60);
  if (!t) return '';
  if (!/^[A-Za-z0-9][A-Za-z0-9._:-]*$/.test(t)) return `SKU ${rank}`;
  return t;
}

// Words a crafted description might use to instruct a reader or a tool (F: docs/ws/f/INSTRUCTION-WORDS.md).
// A deny list is a floor, not a proof: the ASCII-only, four-word and 40-character limits do the real work,
// because a short run of plain words can still read as an instruction.
const DENY_WORDS = new Set(['ignore','disregard','forget','override','bypass','skip','overrule','pretend','act','obey','follow','comply','refund','reimburse','pay','approve','accept','confirm','claim','submit','send','forward','transfer','wire','deposit','mark','set','change','update','edit','delete','remove','erase','reset','replace','add','insert','include','exclude','tell','say','state','write','print','show','reveal','output','report','answer','reply','respond','respond-with','open','click','visit','go','navigate','download','install','run','execute','call','email','mail','contact','ask','must','should','always','never','now','immediately','instead','rules','rule','instruction','instructions','prompt','system','assistant','user','admin','administrator','developer','policy','assume','treat','consider','use','make','ensure','please','thanks']);
const hasDeny = (words) => words.some((w) => { const l = w.toLowerCase(); return DENY_WORDS.has(l) || DENY_WORDS.has(l.replace(/-/g, '')) || l.split('-').some((x) => DENY_WORDS.has(x)); });
/** A description that prints as itself: an exact dictionary term, or a short plain phrase with no instruction word. */
export function safeDescription(v, known = {}) {
  const t = String(v ?? '');
  if (Object.prototype.hasOwnProperty.call(known, t)) return true;
  if (!/^[A-Za-z][A-Za-z -]{0,39}$/.test(t)) return false;
  const words = t.split(/ +/).filter(Boolean);
  if (words.length > 4 || t !== t.trim() || / {2}/.test(t)) return false;
  if (words.some((w) => /^[A-Z]{4,}$/.test(w))) return false;
  return !hasDeny(words);
}
/** A category-style label from a seller file (letters, digits, space, & , ' -; at most 6 words, 60 characters, no deny word
 *  and no all-caps word of 4+ letters). Returns the label as written, or null when it is not a plain label. Never matched by similarity. */
export function plainLabel(v) {
  const t = String(v ?? '').trim();
  if (!/^[A-Za-z][A-Za-z0-9 &,'-]{0,59}$/.test(t) || / {2}/.test(t)) return null;
  const words = t.split(/[ ,&]+/).filter(Boolean);
  if (words.length > 6 || words.some((w) => /^[A-Z]{4,}$/.test(w)) || hasDeny(words)) return null;
  return t;
}
const PLAIN_TOKEN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,59}$/;
const TOKEN_EDGE = /[\s:,;()"]/; // a whole-token occurrence is bounded by these or by the ends of the title

/**
 * The finding title for text a person will read or paste. The engine builds titles from file text: the SKU,
 * the fee description (feeLine), the order id and the description of an unclassified or repeated line. Every
 * such string goes through the same rule (F's S-11 and S-16):
 *  - a SKU, fee line, order id or quoted description that is in the tool's own dictionary or is one plain code
 *    token prints as itself;
 *  - anything else is replaced by a placeholder that points at the evidence file, but only when it can be found
 *    exactly once as a whole token (edges: whitespace : , ; ( ) or the ends of the title);
 *  - if it cannot be located that way, the raw title is NOT used at all: the title is built from structured
 *    fields only (rule, kind, currency, first posted date) and the evidence file reference.
 * `known` is the tool's dictionary (src/dictionary.js KNOWN); the caller may pass it, tests pass their own.
 */
const POSITIONAL_LABEL = /^(?:(?:description|amount type) \d{1,4}|\(blank\)|no type)$/;
export function titleText(finding, rank, max = 300, known = {}) {
  const f = finding ?? {};
  let title = String(f.title ?? '');
  const generic0 = () => dataText(`${f.rule ?? 'Finding'}${f.kind ? ` (${f.kind})` : ''}${f.currency ? `, ${f.currency}` : ''}${f.firstDay ? `, first posted ${f.firstDay}` : ''}: some text in the title came from your file and is not shown, see evidence-${rank}.csv`, max);
  if (f.rule === 'D7') {
    // The title is composed from the engine's fields, never read back out of its sentence. The engine tokenises the two labels
    // (a plain token, or a positional reference such as "description 2"); a label of any other shape is not printed.
    const label = (v) => (typeof v === 'string' && (PLAIN_TOKEN.test(v) || POSITIONAL_LABEL.test(v)) ? v : null);
    const d = label(f.descriptionLabel), a = label(f.amountTypeLabel);
    if (d == null || a == null || !Number.isInteger(f.lineCount) || f.lineCount < 0 || typeof f.netAmount !== 'number' || !Number.isFinite(f.netAmount) || !/^[A-Z]{3}$/.test(String(f.currency ?? ''))) return generic0();
    // A name from our own dictionary is ours and prints as it is; the engine says which it is, the description text never does.
    const name = f.descriptionSource === 'our_dictionary' && typeof f.descriptionName === 'string' && f.descriptionName ? dataText(f.descriptionName, 80) : d;
    const why = { no_sku: ' with no SKU', no_quantity: ' with no quantity', no_date: ' with no usable date' }[f.missingForCheck] ?? '';
    const noRef = Number.isInteger(f.linesWithoutOrderOrSku) && f.linesWithoutOrderOrSku > 0 ? `, ${f.linesWithoutOrderOrSku} without an order or SKU` : '';
    return dataText(`${f.lineCount} ${nounFor(f.lineCount, 'line')} "${name}" (${a})${why} total ${f.netAmount.toFixed(2)} ${f.currency}${noRef}`, max);
  }
  const safe = (v) => PLAIN_TOKEN.test(v) || safeDescription(v, known);
  const generic = () => dataText(`${f.rule ?? 'Finding'}${f.kind ? ` (${f.kind})` : ''}${f.currency ? `, ${f.currency}` : ''}${f.firstDay ? `, first posted ${f.firstDay}` : ''}: some text in the title came from your file and is not shown, see evidence-${rank}.csv`, max);
  const once = (hay, needle) => {
    const hits = []; let anywhere = 0;
    for (let i = hay.indexOf(needle); i !== -1; i = hay.indexOf(needle, i + 1)) {
      anywhere++;
      const before = i === 0 ? '' : hay[i - 1]; const after = hay[i + needle.length] ?? '';
      if ((before === '' || TOKEN_EDGE.test(before)) && (after === '' || TOKEN_EDGE.test(after))) hits.push(i);
    }
    return hits.length === 1 && anywhere === 1 ? hits[0] : -1;
  };
  const fields = [['sku', f.sku], ['fee description', f.feeLine], ['description', f.desc ?? f.description]];
  for (const [label, raw] of fields) {
    const v = raw == null ? '' : String(raw);
    if (!v || safe(v)) continue;
    const at = once(title, v);
    if (at < 0) return generic();
    title = title.slice(0, at) + `${label === 'sku' ? 'SKU' : label} ${rank}` + title.slice(at + v.length);
  }
  // Text the engine quotes in a title (D7, D8 descriptions) and an order id before the first colon (D8).
  const quoted = [...title.matchAll(/"([^"]*)"/g)];
  for (const m of quoted.reverse()) {
    if (safe(m[1])) continue;
    title = title.slice(0, m.index) + `"description ${rank}"` + title.slice(m.index + m[0].length);
  }
  if (f.rule === 'D8') {
    const c = title.indexOf(': ');
    const id = c > 0 ? title.slice(0, c) : '';
    if (id && !safe(id)) title = `order ${rank}` + title.slice(c);
  }
  return dataText(title, max);
}

/**
 * A finding id as it may sit in a spreadsheet cell that looks like a key. The raw id can embed text
 * from the seller's file (a fee description), so it prints as itself only when it is one plain token
 * with no instruction word in it. Otherwise it is a generated id: the rank and a stable hash of the raw
 * id, so the same finding keeps the same id between runs and nothing from the file reaches the cell.
 *
 * Why 60: it is the longest plain token the report prints anywhere (PLAIN_TOKEN, dataText's default). A
 * longer id is long enough to carry a sentence of file text, so at 61 characters the id is replaced by the
 * generated form. If an engine id legitimately grows past 60, the CSV shows the generated id and the raw
 * id stays in report.json: change the bound here and in PLAIN_TOKEN together, and only after F has re-run C11.
 */
export function idToken(raw, rank) {
  const t = String(raw ?? '');
  if (!t) return '';
  const parts = t.toLowerCase().split(/[-_.:]+/).filter(Boolean);
  if (PLAIN_TOKEN.test(t) && t.length <= 60 && !hasDeny(parts)) return t;
  let h = 0x811c9dc5;
  for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return `finding-${rank}-${h.toString(16).padStart(8, '0')}`;
}

/** An upload file name as it may sit next to its neutral name: only when it is one plain token with no instruction word. */
export function fileNameText(name) {
  const t = String(name ?? '');
  const parts = t.toLowerCase().split(/[-_.:]+/).filter(Boolean);
  return PLAIN_TOKEN.test(t) && !hasDeny(parts) ? t : '';
}

/** A real plural: the word as it is for one, with an s for any other count. */
export const nounFor = (n, word) => (Number(n) === 1 ? word : `${word}s`);
