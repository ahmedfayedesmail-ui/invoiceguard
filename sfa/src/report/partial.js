// Partial runs. When the engine says `partial: true`, at least one file was not read, or rows inside a
// read file could not be read, and every figure covers what was read only. The statement below goes beside
// every total (report.md, each TOTAL row of findings.csv, the case text), never once at the top. It names
// the files read and the files not read by their NEUTRAL names (settlement-N.ext); the parser's own message
// goes through the sanitiser. `partial` is read from the engine and never derived here.
import { clean, nounFor } from './text.js';
import { neutralFileName } from './sources.js';
import { count, agree } from '../contracts/plural.js';

const idxOf = (v) => (Number.isInteger(v) ? v : Number.isInteger(Number(v?.file)) ? Number(v.file) : Number.isInteger(Number(v)) && v !== '' && v !== null ? Number(v) : null);

function enginePartial(report, book) {
  const r = report ?? {};
  if (r.partial !== true) return { partial: false };
  const name = (i) => {
    const e = book?.entries?.filter((x) => x.source === 'settlement')[i];
    return neutralFileName('settlement', i ?? 0, e?.fileName ?? '');
  };
  const notRead = (Array.isArray(r.filesNotRead) ? r.filesNotRead : []).map((x) => {
    const i = idxOf(x?.file ?? x);
    return { name: i == null ? 'a file' : name(i), error: clean(typeof x?.error === 'string' ? x.error : x?.error?.message ?? '', 200) };
  });
  const read = (Array.isArray(r.filesAudited) ? r.filesAudited : []).map((i) => idxOf(i)).filter((i) => i != null).map(name);
  const list = (a) => (a.length ? a.join(', ') : 'none listed by the audit');
  const skipped = (Array.isArray(r.rowsSkippedByFile) ? r.rowsSkippedByFile : []).filter((x) => Number.isInteger(x?.file) && Number.isInteger(x?.total) && x.total > 0);
  const skipPart = skipped.length ? `${skipped.map((x) => `${count(x.total, 'row')} in ${name(x.file)}`).join(' and ')} could not be read, so ${skipped.reduce((a, x) => a + x.total, 0) === 1 ? 'that row is' : 'those rows are'} in none of the figures here` : '';
  const why = [notRead.length ? `${notRead.map((n) => n.name).join(', ')} ${notRead.length > 1 ? 'were' : 'was'} not read, so ${notRead.length > 1 ? 'they are' : 'it is'} in none of the figures here` : '', skipPart].filter(Boolean).join('; ');
  const sentence = `PARTIAL RUN: ${why || 'at least one file was not read (the audit did not say which), so some data is in none of the figures here'}. Files read: ${list(read)}. Every total covers the files read only.`;
  return { partial: true, read, notRead, rowsSkippedByFile: skipped, sentence };
}

const WHY = [['badAmount', 'with an amount that could not be read'], ['badDate', 'with a date that could not be read'], ['ambiguousDate', 'with a date that could be read two ways'], ['shortLine', 'too short to read'], ['longLine', 'too long to read']];

/**
 * Rows the reader left out, per file with the reason: the engine's own `rowsSkippedByFile` counts, printed. Whether the run is partial is the
 * engine's `partial` flag; nothing here derives it.
 */
export function unreadableRows(report, book) {
  const rows = Array.isArray(report?.rowsSkippedByFile) ? report.rowsSkippedByFile : [];
  const out = [];
  for (const f of rows) {
    if (!Number.isInteger(f?.file) || f.file < 0) continue;
    const parts = WHY.filter(([k]) => Number.isFinite(f[k]) && f[k] > 0).map(([k, w]) => ({ key: k, count: f[k], why: w }));
    if (!parts.length) continue;
    const e = book?.entries?.filter((x) => x.source === 'settlement')[f.file];
    out.push({ file: neutralFileName('settlement', f.file, e?.fileName ?? ''), total: Number.isFinite(f.total) ? f.total : parts.reduce((n, x) => n + x.count, 0), parts });
  }
  return out;
}

export function partialInfo(report, book) {
  const base = enginePartial(report, book);
  if (!base.partial) return base;
  const un = unreadableRows(report, book);
  if (!un.length) return base;
  const rows = un.map((u) => `${u.file}: ${u.parts.map((p) => `${p.count} ${nounFor(p.count, 'row')} ${p.why}`).join(', ')}`).join('; ');
  const sentence = `Some rows in a file that was read could not be read, and they are in no check and no total (${rows}). The figures here cover the rows that were read only, so money may be understated.`;
  // A file that was not read at all has its own sentence. When only rows were left out, no file is described as unread.
  return { ...base, unreadable: un, sentence: base.notRead.length ? `${base.sentence} ${sentence}` : `PARTIAL RUN: ${sentence}` };
}
