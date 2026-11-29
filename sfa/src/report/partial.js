// Partial runs. When the engine says `partial: true`, at least one file was not read, or rows inside a
// read file could not be read, and every figure covers what was read only. The statement below goes beside
// every total (report.md, each TOTAL row of findings.csv, the case text), never once at the top. It names
// the files read and the files not read by their NEUTRAL names (settlement-N.ext); the parser's own message
// goes through the sanitiser. `partial` is read from the engine and never derived here.
import { clean } from './text.js';
import { neutralFileName } from './sources.js';

const idxOf = (v) => (Number.isInteger(v) ? v : Number.isInteger(Number(v?.file)) ? Number(v.file) : Number.isInteger(Number(v)) && v !== '' && v !== null ? Number(v) : null);

export function partialInfo(report, book) {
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
  const skipPart = skipped.length ? `${skipped.map((x) => `${x.total} row(s) in ${name(x.file)}`).join(' and ')} could not be read, so ${skipped.reduce((a, x) => a + x.total, 0) === 1 ? 'that row is' : 'those rows are'} in none of the figures here` : '';
  const why = [notRead.length ? `${notRead.map((n) => n.name).join(', ')} ${notRead.length > 1 ? 'were' : 'was'} not read, so ${notRead.length > 1 ? 'they are' : 'it is'} in none of the figures here` : '', skipPart].filter(Boolean).join('; ');
  const sentence = `PARTIAL RUN: ${why || 'at least one file was not read (the audit did not say which), so some data is in none of the figures here'}. Files read: ${list(read)}. Every total covers the files read only.`;
  return { partial: true, read, notRead, rowsSkippedByFile: skipped, sentence };
}
