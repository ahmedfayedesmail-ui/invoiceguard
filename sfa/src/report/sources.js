// Source files and row references (ARCHITECTURE-V2 2.9). The report never renumbers lines:
// `line` is the 1-based physical line in the file as the seller downloaded it.
import { nounFor } from './text.js';
const enc = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;

export class SourceBook {
  constructor(sources = []) {
    this.entries = [];
    const list = Array.isArray(sources) ? sources : sources ? [sources] : [];
    for (const s of list) this.add(s);
  }
  count(source) { return this.entries.reduce((n, e) => n + (e.source === source ? 1 : 0), 0); }
  add(s) {
    const obj = typeof s === 'string' ? { text: s } : s ?? {};
    const source = String(obj.source ?? 'settlement');
    const text = String(obj.text ?? obj.content ?? '').replace(/^\uFEFF/, '');
    const lines = text.split(/\r\n|\n|\r/);
    const index = this.count(source);
    const fileName = String(obj.fileName ?? obj.name ?? `${source}-${index + 1}.txt`);
    const bytes = enc ? enc.encode(text).length : text.length;
    this.entries.push({ source, fileName, text, lines, index, bytes });
  }
  /** `file` is the 0-based index inside that source, as Ref.file is defined. */
  resolve(source, file) {
    const same = this.entries.filter((e) => e.source === source);
    const hit = same[file];
    if (hit) return hit;
    if (source === 'settlement') return this.entries[file] ?? null; // legacy refs with no source
    return null;
  }
  byName(fileName) { return this.entries.find((e) => e.fileName === fileName) ?? null; }
  names(source) { return this.entries.filter((e) => e.source === source).map((e) => e.fileName); }
  all() { return this.entries.slice(); }
}

export function normaliseRef(ref, book) {
  const source = String(ref?.source ?? 'settlement');
  const file = Number.isInteger(ref?.file) ? ref.file : 0;
  const line = Number(ref?.line);
  let fileName = ref?.fileName ?? null;
  if (!fileName && book) fileName = book.resolve(source, file)?.fileName ?? null;
  return { source, file, line, fileName };
}
export function refsOf(finding, book) {
  const raw = Array.isArray(finding?.refs) ? finding.refs : [];
  return raw.map((r) => normaliseRef(r, book));
}
/**
 * The one neutral name for an uploaded file, keyed on its role and its index in that role. The seller's
 * own file name can carry text (a company name, or words that read as an instruction), so every
 * seller-facing and pasteable output names a file by this, never by its upload name. The upload name
 * stays only where file data is kept on purpose (evidence-N.csv, report.json). The SHA-256 lines in
 * MANIFEST.txt tie each neutral name to the exact bytes. Roles: settlement-N, fee-preview, declared, rulepack.
 */
// RULE: the upload name survives in exactly two places, evidence-N.csv and report.json, both inside the
// seller's own download. Every other artefact (report.md, MANIFEST.txt, findings.csv, next-steps.csv, case
// text) carries the neutral name only, even when the upload name is a harmless-looking plain token: a name
// can hold a company name or an account number. MANIFEST.txt therefore prints no upload name; the SHA-256
// lets the seller match a line to their own file. Anyone adding a manifest line must not add the name back.
export function neutralFileName(source, index = 0, uploadName = '') {
  const n = Number.isInteger(index) && index >= 0 ? index : 0;
  const role = { settlement: 'settlement', fee_preview: 'fee-preview', declared: 'declared', rulepack: 'rulepack', vidr: 'vidr' }[source ?? 'settlement'] ?? 'input';
  const stem = (source == null || source === 'settlement') ? `settlement-${n + 1}` : (n === 0 ? role : `${role}-${n + 1}`);
  return stem + extensionOf(source, uploadName);
}
// The extension is the only part of the upload name that survives, and only from a fixed list, so the
// seller can tell a TXT from a CSV. Anything else (including a hostile "extension") falls back to the role default.
const EXT_OK = new Set(['.txt', '.csv', '.tsv', '.json', '.xls', '.xlsx']);
// declared: .csv is a GUESS. No evidence says a declared-values file has any particular format; it is only a default.
const EXT_DEFAULT = { settlement: '.txt', fee_preview: '.txt', declared: '.csv', rulepack: '.json', vidr: '.tsv' };
function extensionOf(source, uploadName) {
  const m = /(\.[A-Za-z0-9]{2,5})$/.exec(String(uploadName ?? ''));
  const ext = m ? m[1].toLowerCase() : '';
  return EXT_OK.has(ext) ? ext : (EXT_DEFAULT[source ?? 'settlement'] ?? '.txt');
}
export function refsLabel(refs) {
  return (refs ?? []).map((r) => `${neutralFileName(r.source, r.file, r.fileName)}:${r.line}`).join(', ');
}

/** The original line and its cells, or a plain reason why it cannot be shown. A ref that names its
 * file is read from the file it names; when the name and the file index disagree, the line is still
 * read from the named file and the disagreement is reported, because a quote taken from the wrong
 * file is the failure this export exists to prevent. */
export function lineAt(book, ref) {
  if (!book) return { ok: false, reason: 'no source files were given to the export' };
  let src = book.resolve(ref.source, ref.file);
  let fileDisagreement = null;
  if (ref.fileName) {
    const named = book.byName(ref.fileName);
    if (named) {
      if (src && src !== named) fileDisagreement = { named: named.fileName, indexed: src.fileName, file: ref.file };
      src = named;
    } else if (src && src.fileName !== ref.fileName) {
      fileDisagreement = { named: ref.fileName, indexed: src.fileName, file: ref.file };
    }
  }
  if (!src) return { ok: false, reason: `no ${ref.source} file ${ref.file + 1} in this audit` };
  if (!Number.isInteger(ref.line) || ref.line < 1) return { ok: false, reason: 'line reference is not a positive whole number' };
  if (ref.line > src.lines.length) return { ok: false, reason: `line ${ref.line} is past the end of ${src.fileName} (${src.lines.length} lines)` };
  const raw = src.lines[ref.line - 1];
  const headerLine = src.lines[0] ?? '';
  const tabular = headerLine.includes('\t');
  const header = tabular ? headerLine.split('\t').map((h) => h.trim()) : null;
  const cells = tabular ? raw.split('\t') : [raw];
  return { ok: true, raw, cells, header, tabular, fileName: src.fileName, source: src.source, file: ref.file, line: ref.line, fileDisagreement };
}

/** A cell as a number, accepting the dot and comma decimal marks the parser accepts. */
export function numOrNull(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  let s = String(v ?? '').trim().replace(/\s|\u00a0/g, '');
  if (!s) return null;
  if (s.includes(',') && s.includes('.')) s = s.replace(/,/g, '');
  else if (/^-?\d{1,3}(,\d{3})+$/.test(s)) s = s.replace(/,/g, '');
  else s = s.replace(',', '.');
  if (!/^[+-]?\d*\.?\d+$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/**
 * D1's baseline rows: the lines the earlier per-unit level was read from. They are a separate list from
 * `refs` (the rows carrying the excess) and are never merged into it, because the reproduction sums every
 * cited row against the baseline. Returns '' when the finding has none.
 */
export function baselineLabel(finding, book) {
  const raw = Array.isArray(finding?.baselineRefs) ? finding.baselineRefs : [];
  if (!raw.length) return '';
  const total = Number.isInteger(finding.baselineRefsTotal) ? finding.baselineRefsTotal : raw.length;
  const list = raw.map((r) => normaliseRef({ source: 'settlement', ...r }, book)).map((r) => `${neutralFileName(r.source, r.file, r.fileName)}:${r.line}`).join(', ');
  return `${total} ${nounFor(total, 'line')}${finding.baselineRefsTruncated || total > raw.length ? `, first ${raw.length} listed` : ''}; ${list}`;
}
