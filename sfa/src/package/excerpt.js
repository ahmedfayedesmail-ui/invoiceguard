// Excerpt-grade source material (ACCOUNTING-WORKFLOW 2.1). A workspace keeps no raw settlement file. It keeps, per
// input file: its SHA-256, byte size, line count, the header line, and every line a finding cites, verbatim and keyed
// by physical line number. A package built from an excerpt is "excerpt" grade. A package built from the whole files
// is "full" grade, and the only way from one to the other is to re-drop the files: each dropped file must hash to
// the SHA-256 the excerpt recorded, otherwise it is refused. Matching is by hash, never by file name.
import { SourceBook, refsOf } from '../report/sources.js';
import { sha256Hex } from '../report/sha256.js';
import { comparisonRows } from '../report/comparison.js';
import { preflight } from '../report/integrity.js';

export const EXCERPT_FORMAT = 'sfa-excerpt.v1';
const utf8 = (s) => new TextEncoder().encode(String(s));
export class ExcerptError extends Error { constructor(code, text) { super(text); this.name = 'ExcerptError'; this.code = code; } }

const citedLines = (report, book) => {
  const want = new Map(); // `${source}\0${index}` -> Set(line)
  const mark = (r) => { const e = book.resolve(r.source, r.file); if (!e) return; const k = `${e.source}\u0000${e.index}`; if (!want.has(k)) want.set(k, new Set()); want.get(k).add(r.line); };
  for (const f of report?.findings ?? []) {
    for (const r of refsOf(f, book)) mark(r);
    for (const r of Array.isArray(f.baselineRefs) ? f.baselineRefs : []) mark({ source: 'settlement', ...r });
    // Rows the evidence shows beside the cited ones (earlier level, quantity, reversals, fee basis, Fee Preview line): the evidence files quote them too.
    for (const r of comparisonRows(f, book, refsOf(f, book)).rows) mark(r);
  }
  return want;
};

/**
 * makeExcerpt(report, book, { generatedAt }) -> plain JSON (structured-clone safe).
 * Needs the WHOLE files (it is taken when the office first runs the audit). The reproduction statuses are recorded
 * here because some figures are rebuilt from lines the finding does not cite (a quantity on another line, netted
 * reversal lines); the excerpt cannot redo that, so it carries the result computed on the whole files, labelled.
 */
export async function makeExcerpt(report, book, { generatedAt } = {}) {
  if (!generatedAt || Number.isNaN(Date.parse(generatedAt))) throw new ExcerptError('NO_GENERATED_AT', 'makeExcerpt needs an ISO generatedAt; nothing here reads the clock.');
  if (book.entries.some((e) => e.excerpt)) throw new ExcerptError('ALREADY_EXCERPT', 'an excerpt cannot be made from an excerpt.');
  const pre = preflight(report, book, { generatedAt, requireGeneratedAt: true });
  if (!pre.ok) throw new ExcerptError('PREFLIGHT', `the whole files do not pass the export checks: ${pre.issues.filter((i) => i.severity === 'fatal').slice(0, 3).map((i) => i.code).join(', ')}.`);
  const want = citedLines(report, book);
  const files = [];
  for (const e of book.all()) {
    const keep = want.get(`${e.source}\u0000${e.index}`) ?? new Set();
    const lines = {};
    if (e.lines.length) lines['1'] = e.lines[0];
    for (const n of [...keep].sort((a, b) => a - b)) if (Number.isInteger(n) && n >= 1 && n <= e.lines.length) lines[String(n)] = e.lines[n - 1];
    files.push({ source: e.source, index: e.index, fileName: e.fileName, sha256: await sha256Hex(utf8(e.text)), bytes: e.bytes, lineCount: e.lines.length, lines });
  }
  const reproduction = Object.fromEntries(pre.reproduction.filter((r) => r.id != null).map((r) => [String(r.id), { status: r.status, declared: r.declared ?? null, recomputed: r.recomputed ?? null, note: r.note ?? '' }]));
  return { format: EXCERPT_FORMAT, generatedAt, files, reproduction };
}

const REP_STATUSES = new Set(['exact', 'inputs_rounded', 'mismatch', 'unreadable', 'needs_uncited_rows', 'estimate', 'no_money', 'not_checked']);
export function validateExcerpt(x) {
  const bad = (t) => { throw new ExcerptError('BAD_EXCERPT', t); };
  if (!x || typeof x !== 'object' || x.format !== EXCERPT_FORMAT) bad('not an sfa-excerpt.v1 object.');
  if (!Array.isArray(x.files) || !x.files.length) bad('the excerpt lists no files.');
  for (const f of x.files) {
    if (!/^[0-9a-f]{64}$/.test(String(f.sha256))) bad('a file entry has no valid SHA-256.');
    if (!Number.isInteger(f.lineCount) || f.lineCount < 0 || !Number.isInteger(f.bytes) || f.bytes < 0) bad('a file entry has an invalid size.');
    if (!f.lines || typeof f.lines !== 'object') bad('a file entry has no lines.');
    for (const [k, v] of Object.entries(f.lines)) { const n = Number(k); if (!Number.isInteger(n) || n < 1 || n > f.lineCount || typeof v !== 'string') bad(`a stored line key ${JSON.stringify(k).slice(0, 20)} is outside the file.`); }
  }
  // The reproduction records are carried, unsigned results from the run on the whole files (see makeExcerpt). They
  // are printed into the package, so their shape is checked here: a record that is not one of the known statuses
  // with numeric figures and a short text note is not an excerpt this tool made, and building from it is refused.
  if (x.reproduction != null) {
    if (typeof x.reproduction !== 'object' || Array.isArray(x.reproduction)) bad('the excerpt reproduction records are not an object.');
    for (const [k, v] of Object.entries(x.reproduction)) {
      const where = `reproduction record ${JSON.stringify(k).slice(0, 20)}`;
      if (!v || typeof v !== 'object' || Array.isArray(v)) bad(`${where} is not an object.`);
      if (!REP_STATUSES.has(v.status)) bad(`${where} has a status this tool never writes.`);
      for (const n of ['declared', 'recomputed']) if (v[n] != null && (typeof v[n] !== 'number' || !Number.isFinite(v[n]))) bad(`${where} has a ${n} that is not a number.`);
      if (v.note != null && (typeof v.note !== 'string' || v.note.length > 1000)) bad(`${where} has a note that is not a short text.`);
    }
  }
  return x;
}

/** A SourceBook whose entries hold only the stored lines (others are empty strings) and report the ORIGINAL hash, size and line count. */
export function excerptBook(excerpt) {
  validateExcerpt(excerpt);
  const book = new SourceBook([]);
  for (const f of excerpt.files) {
    const lines = Array.from({ length: f.lineCount }, (_, i) => f.lines[String(i + 1)] ?? '');
    book.add({ source: f.source, fileName: f.fileName, text: lines.join('\n') });
    const e = book.entries[book.entries.length - 1];
    e.index = f.index; e.excerpt = true; e.storedLines = new Set(Object.keys(f.lines).map(Number));
    e.originalSha256 = f.sha256; e.originalBytes = f.bytes;
    e.lines = lines; // keep the exact count even when the last stored lines are empty
  }
  book.isExcerpt = true;
  return book;
}

/**
 * Re-drop: `dropped` is [{ fileName?, text }]. Each excerpt file must be matched by a dropped file with the same SHA-256.
 * Nothing is matched by name. A dropped file that matches nothing, a duplicate, or a missing file is a refusal that says which
 * file and why, and never produces a book.
 */
export async function verifyRedrop(excerpt, dropped) {
  validateExcerpt(excerpt);
  const issues = []; const used = new Set(); const hashes = [];
  for (let i = 0; i < dropped.length; i++) { const t = String(dropped[i]?.text ?? '').replace(/^\uFEFF/, ''); hashes.push(await sha256Hex(utf8(t))); }
  const picked = [];
  for (const f of excerpt.files) {
    const at = hashes.findIndex((h, i) => h === f.sha256 && !used.has(i));
    if (at < 0) { issues.push({ code: 'FILE_MISSING_OR_CHANGED', source: f.source, index: f.index, sha256: f.sha256, text: `no dropped file has the SHA-256 recorded for ${f.source} file ${f.index + 1}. Either it was not dropped, or the bytes the audit reads differ from the ones it recorded. A leading byte-order mark is the only difference this check ignores, because the audit ignores it too; any other change, even a re-save, changes the hash.` }); continue; }
    used.add(at); picked.push({ f, d: dropped[at] });
  }
  dropped.forEach((d, i) => { if (!used.has(i)) issues.push({ code: 'FILE_NOT_IN_EXCERPT', index: i, sha256: hashes[i], text: `dropped file ${i + 1} matches no file in this excerpt, so it was not used.` }); });
  if (issues.length) return { ok: false, issues, book: null };
  // Belt and braces: every stored line must equal the same line of the dropped file.
  const entries = [];
  for (const { f, d } of picked) {
    const text = String(d.text).replace(/^\uFEFF/, ''); const lines = text.split(/\r\n|\n|\r/);
    if (lines.length !== f.lineCount) { issues.push({ code: 'LINE_COUNT_DIFFERS', source: f.source, index: f.index, text: 'the hash matches but the line count does not; the excerpt is damaged.' }); continue; }
    for (const [k, v] of Object.entries(f.lines)) if (lines[Number(k) - 1] !== v) { issues.push({ code: 'STORED_LINE_DIFFERS', source: f.source, index: f.index, line: Number(k), text: `stored line ${k} differs from the dropped file although the hash matches; the excerpt is damaged.` }); break; }
    entries.push({ source: f.source, fileName: f.fileName, text, index: f.index });
  }
  if (issues.length) return { ok: false, issues, book: null };
  const book = new SourceBook([]);
  for (const e of entries) { book.add({ source: e.source, fileName: e.fileName, text: e.text }); book.entries[book.entries.length - 1].index = e.index; }
  return { ok: true, issues: [], book };
}
