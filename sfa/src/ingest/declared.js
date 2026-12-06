// Declared dimensions: SFA's OWN input format (not an Amazon report). The seller's measurements decide whether a size-tier finding is real, so
// every rule here is strict and every rejected row is counted by reason. Nothing is auto-corrected. Spec: docs/ws/b/DECLARED-FORMAT.md.
import { readTable } from './reader.js';
import { parseLoose } from './numbers.js';
import { count, agree } from '../contracts/plural.js';
export const DECLARED_COLUMNS = ['sku', 'longest', 'median', 'shortest', 'dimUnit', 'weight', 'weightUnit'];
export const DECLARED_LIMITS = { maxRows: 50_000, maxBytes: 5e6 };
export const DIM_UNITS = ['cm', 'in'];
export const WEIGHT_UNITS = ['kg', 'g', 'lb', 'oz'];
const k = (h) => String(h ?? '').replace(/^\uFEFF/, '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
const KEYS = DECLARED_COLUMNS.map(k);
/** Exact sentences for the UI. {n}, {cols}, {max} are filled by declaredMessage(). */
export const DECLARED_MESSAGES = {
  EMPTY: 'The declared-dimensions file is empty. Nothing was checked against your measurements.',
  ONE_COLUMN: 'The declared-dimensions header row is a single column, so no separator was found between the column names. If the file was saved by a spreadsheet, save it as tab- or comma-separated text and add it again.',
  MISSING_COLUMNS: 'The declared-dimensions file is missing {cols}. It needs a header row with sku, longest, median, shortest, dimUnit, weight, weightUnit (tab or comma separated). Your measurements were not used.',
  DUPLICATE_COLUMN: 'The declared-dimensions header repeats a column, so it is not clear which one holds your value. The file was not read.',
  BLANK_HEADER: 'The declared-dimensions file has an empty column name in column {col} of its header row, {where}, so it is not clear what that column holds. Your measurements were not used.',
  BLANK_HEADER_DATA: 'The declared-dimensions file has an empty column name in column {col}, at the end of its header row, and that column holds a value on some lines, so it is not clear what those values are. Your measurements were not used.',
  TOO_MANY_ROWS: 'The declared-dimensions file has more than {max} lines. It was not read. Split it or remove SKUs you do not need.',
  TOO_LARGE: 'The declared-dimensions file is larger than 5 MB. It was not read.',
  NO_VALID_ROWS: 'No line in the declared-dimensions file could be used. Your measurements were not used, so size-tier checks are marked as not checked.',
  ROWS_REJECTED: '{n} of the declared-dimensions file {were} not used because a value is missing or not valid (see the reasons). Those SKUs are marked as not checked against your measurements.',
  NOT_PROVIDED: 'No declared-dimensions file was added. Size-tier checks against your own measurements were not run.',
};
export function declaredMessage(code, v = {}) { return (DECLARED_MESSAGES[code] ?? '').replace('{n}', v.n == null ? '' : count(v.n, 'line')).replace('{were}', agree(v.n, 'was', 'were')).replace('{cols}', count((v.cols ?? []).length, 'column') + ': ' + (v.cols ?? []).join(', ')).replace('{max}', v.max ?? DECLARED_LIMITS.maxRows).replace('{col}', v.col ?? '').replace('{where}', v.where ?? 'between two named columns'); }

/**
 * validateDeclared(text, { file, fileName, maxRows, maxBytes })
 * -> { ok:false, error, message, missing? } | { ok:true, rows, stats, issues, message }
 * stats: { dataLines, used, rejected:{missingSku,sideMissing,sideInvalid,sideOrder,dimUnit,weightMissing,weightInvalid,weightUnit,tooManyCells,conflictingDuplicate}, rejectedTotal, collapsedDuplicates, quotedMultiline }
 * issues: [{ line, sku, code }] (capped at 200). A rejected row is never in rows.
 */
export function validateDeclared(text, opts = {}) {
  const lim = { ...DECLARED_LIMITS, ...Object.fromEntries(Object.entries(opts).filter(([, v]) => v !== undefined)) }; // undefined keeps the default limit
  for (const k of ['maxRows', 'maxBytes']) if (!(Number.isInteger(lim[k]) && lim[k] >= 1 && lim[k] <= DECLARED_LIMITS[k])) lim[k] = DECLARED_LIMITS[k]; // invalid limit keeps the built-in one
  if (typeof text !== 'string' || !text.trim()) return { ok: false, error: 'EMPTY', message: DECLARED_MESSAGES.EMPTY };
  if (text.length > lim.maxBytes) return { ok: false, error: 'TOO_LARGE', message: DECLARED_MESSAGES.TOO_LARGE };
  text = text.replace(/^\uFEFF/, '');
  const first = text.split(/\r\n|\n|\r/, 1)[0];
  const delimiter = first.includes('\t') ? '\t' : ',';
  const t = readTable(text, { delimiter }); const head = t.records[0].cells.map(k);
  const missing = DECLARED_COLUMNS.filter((c, i) => !head.includes(KEYS[i]));
  const blankAt = head.findIndex((h) => h === '');
  const where = blankAt === 0 ? 'at the start of the header row' : 'between two named columns';
  if (blankAt >= 0 && head.slice(blankAt).some((h) => h !== '')) return { ok: false, error: 'BLANK_HEADER', missing, message: declaredMessage('BLANK_HEADER', { col: blankAt + 1, where }) };
  // A trailing blank label is a trailing tab only when nothing sits under it (C1 D1: the value used to be dropped silently).
  if (blankAt >= 0 && t.records.slice(1).some((r) => String(r.cells[blankAt] ?? '').trim() !== '')) return { ok: false, error: 'BLANK_HEADER', missing, message: declaredMessage('BLANK_HEADER_DATA', { col: blankAt + 1 }) };
  if (missing.length && head.length <= 1) return { ok: false, error: 'MISSING_COLUMNS', missing, message: DECLARED_MESSAGES.ONE_COLUMN };
  if (missing.length) return { ok: false, error: 'MISSING_COLUMNS', missing, message: declaredMessage('MISSING_COLUMNS', { cols: missing }) };
  if (head.filter((h, i) => head.indexOf(h) !== i).some((h) => KEYS.includes(h))) return { ok: false, error: 'DUPLICATE_COLUMN', missing: [], message: declaredMessage('DUPLICATE_COLUMN') };
  if (t.records.length - 1 > lim.maxRows) return { ok: false, error: 'TOO_MANY_ROWS', message: declaredMessage('TOO_MANY_ROWS', { max: lim.maxRows }) };
  const ix = Object.fromEntries(DECLARED_COLUMNS.map((c, i) => [c, head.indexOf(KEYS[i])]));
  const fileIx = Number.isInteger(opts.file) ? opts.file : 0; const fileName = opts.fileName || '';
  const rej = { missingSku: 0, sideMissing: 0, sideInvalid: 0, sideOrder: 0, dimUnit: 0, weightMissing: 0, weightInvalid: 0, weightUnit: 0, tooManyCells: 0, conflictingDuplicate: 0 };
  const issues = []; const note = (line, sku, code) => { rej[code]++; if (issues.length < 200) issues.push({ line, sku, code }); };
  const cand = []; let dataLines = 0;
  for (let i = 1; i < t.records.length; i++) {
    const r = t.records[i]; if (!r.raw.trim()) continue; dataLines++;
    const g = (n) => (r.cells[ix[n]] ?? '').trim();
    const sku = g('sku');
    if (r.cells.length > head.length) { note(r.line, sku, 'tooManyCells'); continue; }
    if (!sku) { note(r.line, sku, 'missingSku'); continue; }
    const sides = ['longest', 'median', 'shortest'].map((n) => g(n));
    if (sides.some((s) => s === '')) { note(r.line, sku, 'sideMissing'); continue; }
    const [a, b, c] = sides.map((s) => parseLoose(s));
    if ([a, b, c].some((x) => x === null || !(x > 0))) { note(r.line, sku, 'sideInvalid'); continue; }
    if (!(a >= b && b >= c)) { note(r.line, sku, 'sideOrder'); continue; }
    const du = g('dimUnit').toLowerCase(); if (!DIM_UNITS.includes(du)) { note(r.line, sku, 'dimUnit'); continue; }
    const ws = g('weight'); if (ws === '') { note(r.line, sku, 'weightMissing'); continue; }
    const w = parseLoose(ws); if (w === null || !(w > 0)) { note(r.line, sku, 'weightInvalid'); continue; }
    const wu = g('weightUnit').toLowerCase(); if (!WEIGHT_UNITS.includes(wu)) { note(r.line, sku, 'weightUnit'); continue; }
    cand.push({ source: 'declared', file: fileIx, fileName, line: r.line, sku, longest: a, median: b, shortest: c, dimUnit: du, weight: w, weightUnit: wu });
  }
  // duplicate SKUs (byte-exact): identical values collapse to the first line, conflicting values reject every line of that SKU
  const bySku = new Map(); for (const r of cand) { const l = bySku.get(r.sku); if (l) l.push(r); else bySku.set(r.sku, [r]); }
  const rows = []; let collapsed = 0;
  for (const l of bySku.values()) {
    const same = l.every((x) => ['longest', 'median', 'shortest', 'dimUnit', 'weight', 'weightUnit'].every((f) => x[f] === l[0][f]));
    if (same) { rows.push(l[0]); collapsed += l.length - 1; } else for (const x of l) note(x.line, x.sku, 'conflictingDuplicate');
  }
  rows.sort((p, q) => p.line - q.line);
  const rejectedTotal = Object.values(rej).reduce((p, q) => p + q, 0);
  const stats = { dataLines, used: rows.length, rejected: rej, rejectedTotal, collapsedDuplicates: collapsed, quotedMultiline: t.counts.quotedMultiline };
  if (!rows.length) return { ok: false, error: 'NO_VALID_ROWS', message: declaredMessage('NO_VALID_ROWS'), stats, issues };
  return { ok: true, rows, stats, issues, message: rejectedTotal ? declaredMessage('ROWS_REJECTED', { n: rejectedTotal }) : '' };
}
/** Architecture contract: rows or null. Null means malformed or unusable (see validateDeclared for the reason). */
export function parseDeclared(text, opts = {}) { const r = validateDeclared(text, opts); if (!r.ok) return null; Object.defineProperty(r.rows, 'stats', { value: r.stats, enumerable: false }); return r.rows; }
