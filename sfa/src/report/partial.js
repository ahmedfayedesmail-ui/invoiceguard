// Partial runs. When the engine says `partial: true`, at least one file was not read and every figure
// covers the files that were read only. The statement below goes beside every total (report.md, each
// TOTAL row of findings.csv, the case text), never once at the top. It names the files read and the
// files not read by their NEUTRAL names (settlement-N.ext); the parser's own message goes through the
// sanitiser. `partial` is read from the engine and never derived here.
import { clean } from './text.js';
import { neutralFileName } from './sources.js';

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
  const sentence = `PARTIAL RUN: ${notRead.length ? `${notRead.map((n) => n.name).join(', ')} ${notRead.length > 1 ? 'were' : 'was'} not read, so ${notRead.length > 1 ? 'they are' : 'it is'} in none of the figures here` : 'at least one file was not read (the audit did not say which), so some data is in none of the figures here'}. Files read: ${list(read)}. Every total covers the files read only.`;
  return { partial: true, read, notRead, sentence };
}

const WHY = [['badAmount', 'with an amount that could not be read'], ['badDate', 'with a date that could not be read'], ['ambiguousDate', 'with a date that could be read two ways'], ['shortLine', 'too short to read']];

/**
 * Rows the reader left out, per file, with the reason, from the engine's own counts (health.files[].skipped). A run with any of them is
 * partial: those rows are in no check and no total. This is a fact about the file, never a footnote.
 */
export function unreadableRows(report, book) {
  const files = Array.isArray(report?.health?.files) ? report.health.files : [];
  const out = [];
  files.forEach((f, i) => {
    const s = f?.skipped ?? {};
    const parts = WHY.filter(([k]) => Number.isFinite(s[k]) && s[k] > 0).map(([k, w]) => ({ key: k, count: s[k], why: w }));
    if (!parts.length) return;
    const idx = Number.isInteger(f?.file) ? f.file : i;
    const e = book?.entries?.filter((x) => x.source === 'settlement')[idx];
    out.push({ file: neutralFileName('settlement', idx, e?.fileName ?? ''), total: parts.reduce((n, x) => n + x.count, 0), parts });
  });
  return out;
}

export function partialInfo(report, book) {
  const base = enginePartial(report, book);
  const un = unreadableRows(report, book);
  if (!un.length) return base;
  const rows = un.map((u) => `${u.file}: ${u.parts.map((p) => `${p.count} row(s) ${p.why}`).join(', ')}`).join('; ');
  const sentence = `PARTIAL READ: some rows could not be read and are in no check and no total (${rows}). The figures here cover the rows that were read only, so money may be understated.`;
  return { read: [], notRead: [], ...base, partial: true, unreadable: un, sentence: base.partial ? `${base.sentence} ${sentence}` : sentence };
}
