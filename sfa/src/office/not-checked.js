// "Not checked" ledger (office feature A). A first-class, structured output that names every
// file, period, market, rule and row class the run did NOT check or could not check, each with
// the reason. Never silent: a run whose report lacks the blocks this ledger reads is itself an
// entry. Pure and deterministic: same report in, same ledger out. No network, no clock.
//
// The prose companion in the single-client report is report/blindspots.js. This module is the
// machine-readable office artifact: scoped, deduped, sorted, CSV-exportable, built to feed B2's
// workspace manifest and evidence packs. It reads engine and gate output only; it derives no
// money and changes no state. Format is a proposal to the integration lead.
import { clean, mdText, csvTable, nounFor } from '../report/text.js';
import { neutralFileName } from '../report/sources.js';
import { marketCode } from '../engine/market.js';
import { hasVerifiedRoute } from '../report/routes.js';
import { RECONCILE_STATUS, reconcileStatusOf } from '../report/reconcile-status.js';

/** Every settlement-check state the engine writes is described in one place, src/report/reconcile-status.js: a state is either silent (checked, or a person confirmed it) or has its own sentence there. These two views are derived from that map so no reader keeps a list of its own, and test/contracts/reconcile-status-map.test.js fails as soon as the engine writes a state the map does not know. */
export const RECONCILE_SILENT = new Set(Object.entries(RECONCILE_STATUS).filter(([, v]) => v.silent).map(([k]) => k));
export const RECONCILE_TEXT = Object.fromEntries(Object.entries(RECONCILE_STATUS).filter(([, v]) => typeof v.sentence === 'string').map(([k, v]) => [k, v.sentence]));
export const NOT_CHECKED_FORMAT = 'sfa-not-checked.v1';

/** Fixed scope order: the run as a whole, then files, periods, markets, checks, row classes. */
export const SCOPES = ['run', 'file', 'period', 'market', 'rule', 'row_class'];
const SCOPE_LABEL = { run: 'The run as a whole', file: 'Files', period: 'Periods', market: 'Marketplaces', rule: 'Checks', row_class: 'Row classes' };

const SKIP_WHY = { badAmount: 'the amount could not be read', badDate: 'the date could not be read', ambiguousDate: 'the date could be read two ways', shortLine: 'the line had too few cells', longLine: 'the line had too many cells' };
const DATE = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v ?? '')) ? String(v) : null);
const isInt = (v) => Number.isInteger(v) && v >= 0;
const listOfStrings = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string' && x.trim()) : []);

function fileLabel(book, i) {
  const e = book?.entries?.filter((x) => x.source === 'settlement')?.[i];
  return neutralFileName('settlement', i, e?.fileName ?? '');
}

function collect(report, book) {
  const entries = [];
  const add = (scope, subject, reason) => {
    // C7: an entry is never dropped because its text cleaned down to nothing: it is kept under a stated placeholder.
    const s = clean(subject, 120).trim() || 'an item whose name could not be shown', r = clean(reason, 400).trim() || 'The audit gave no readable reason.';
    entries.push({ scope, subject: s, reason: r });
  };

  // Files not read at all (engine health.rejected carries the parser's own message).
  const rejected = Array.isArray(report.health?.rejected) ? report.health.rejected : [];
  const notRead = Array.isArray(report.filesNotRead) ? report.filesNotRead : [];
  for (const x of notRead) {
    const i = isInt(x?.file) ? x.file : null;
    const msg = rejected.find((r) => r?.file === i && typeof r?.message === 'string')?.message ?? (typeof x?.error === 'string' ? `the file was not read (${x.error})` : 'the file was not read');
    add('file', i == null ? 'a file' : fileLabel(book, i), `Not read: ${msg} It is in none of the figures.`);
  }

  // C7: files the engine rejected are listed even when filesNotRead does not carry them.
  for (const x of rejected) {
    const i = isInt(x?.file) ? x.file : null;
    if (notRead.some((n) => (isInt(n?.file) ? n.file : null) === i)) continue;
    add('file', i == null ? 'a file' : fileLabel(book, i), `Not read: ${typeof x?.message === 'string' && x.message.trim() ? x.message : 'the file was refused'} It is in none of the figures.`);
  }
  if (report.ok === false) add('run', 'the whole run', `The run was held and nothing was checked${typeof report.message === 'string' && report.message.trim() ? `: ${report.message}` : '.'}`);
  // BREAK 2: the same two facts, said for the record that actually exists. A held set of files for one settlement is not a missing summary row
  // and not an unreliable audit: it is a set nobody has said is complete.
  const splitHeld = (Array.isArray(report.health?.files) ? report.health.files : []).some((f) => (Array.isArray(f?.reconcile) ? f.reconcile : []).some((x) => x?.status === 'split_unverified'));
  if (report.ok !== false && report.reliable === false) add('run', 'the audit as a whole', splitHeld
    ? 'A settlement is carried by more than one file, and a part\'s own lines do not equal the total it states. Nothing in the files says the parts are all of it, so its findings are not read as complete.'
    : 'The audit is marked not reliable: a file did not add up to its own total. Its findings should not be read as complete.');
  if (report.ok !== false && report.completenessChecked === false) add('run', 'missing rows', splitHeld
    ? 'Whether any rows are missing was not checked: a settlement is carried by more than one file, and nothing in the files says they are all of it. Bring the rest of the settlement, or confirm that these files are all of it.'
    : 'Whether any rows are missing was not checked: no file had a readable summary row to check against.');

  // Per-file facts from health.files that need no finding to exist.
  (Array.isArray(report.health?.files) ? report.health.files : []).forEach((f, idx) => {
    const fi = isInt(f?.file) ? f.file : idx;
    if (f?.truncated) add('row_class', fileLabel(book, fi), 'The file was cut off at the row limit: rows after it were not checked and are in no figure.');
    if (isInt(f?.collapsedDuplicates) && f.collapsedDuplicates > 0) add('row_class', fileLabel(book, fi), `${f.collapsedDuplicates} repeated ${nounFor(f.collapsedDuplicates, 'row')} were collapsed into one. Check the file was not uploaded twice.`);
    for (const rec of Array.isArray(f?.reconcile) ? f.reconcile : []) {
      // A set a person confirmed is complete by that person's word, so it is not something the office is told to chase.
      // The sentence comes from the one status map, which answers for a state it does not know instead of borrowing one.
      if (rec?.status) { const st = reconcileStatusOf(rec.status); if (!st.silent) add('file', fileLabel(book, fi), st.sentence); }
    }
  });
  for (const e of Array.isArray(report.health?.encodings) ? report.health.encodings : []) {
    const issues = Array.isArray(e?.issues) ? e.issues.filter((x) => x && typeof x.code === 'string') : [];
    if (e?.guessed || issues.length) add('file', fileLabel(book, isInt(e?.file) ? e.file : 0), `The text encoding was ${e?.guessed ? 'guessed' : 'read with issues'}${issues.length ? ` (${issues.map((x) => x.code).join(', ')})` : ''}, so names and SKUs with accented or non-Latin letters may be wrong and were not matched with confidence.`);
  }
  for (const f of Array.isArray(report.health?.ingest) ? report.health.ingest : []) {
    for (const it of Array.isArray(f?.items) ? f.items : []) if (it?.severity && it.severity !== 'info' && typeof it.text === 'string') add('row_class', fileLabel(book, isInt(f?.file) ? f.file : 0), it.text);
  }
  const nSkus = report.health?.coverage?.settlementSkusMissingFromPreview;
  if (isInt(nSkus) && nSkus > 0) add('row_class', 'SKUs not in the Fee Preview', `${nSkus} ${nounFor(nSkus, 'SKU')} in the settlement are not in the Fee Preview file, so the preview comparisons did not cover them.`);
  for (const n of Array.isArray(report.health?.notes) ? report.health.notes : []) if (typeof n === 'string') add('run', 'a note the engine recorded', n);
  for (const d of new Set([...(Array.isArray(report.dataQuality) ? report.dataQuality : []), ...(Array.isArray(report.health?.dataQuality) ? report.health.dataQuality : [])].map(String))) add('run', 'a data problem the engine recorded', d);
  // C7: coverage.perRule is the engine's own per-check status. A check that did not run, or ran over nothing, is listed even when no other channel says so.
  for (const pr of Array.isArray(report.coverage?.perRule) ? report.coverage.perRule : []) {
    if (pr?.ran === false) add('rule', String(pr.rule ?? 'a check'), typeof pr.reasonNotRun === 'string' && pr.reasonNotRun.trim() ? pr.reasonNotRun : 'The audit gave no reason.');
    else if (pr?.ran === true && pr.examined === 0) add('rule', String(pr.rule ?? 'a check'), 'The check ran but had no rows of its kind to look at, so it could not find anything.');
  }

  // Rows inside a read file that could not be read.
  for (const f of Array.isArray(report.rowsSkippedByFile) ? report.rowsSkippedByFile : []) {
    if (!isInt(f?.file)) continue;
    for (const [key, why] of Object.entries(SKIP_WHY)) {
      if (isInt(f[key]) && f[key] > 0) add('row_class', fileLabel(book, f.file), `${f[key]} ${nounFor(f[key], 'row')} not read because ${why}. ${f[key] === 1 ? 'It is' : 'They are'} in no check and no total.`);
    }
  }

  // A file whose rows may be missing: the gate's hold states, read from the findings' refs.
  const heldReason = {
    unreliable_file: 'A settlement file behind these lines does not add up to its own stated total, so rows may be missing or unreadable; its findings were not counted.',
    unverified_file: 'The completeness of a settlement file behind these lines could not be checked; its findings were not counted.',
    split_unverified: 'The settlement behind these lines is carried by more than one file, and nothing in the files says they are all of it, so its findings were not counted.',
  };
  const heldFiles = new Map();
  for (const f of Array.isArray(report.findings) ? report.findings : []) {
    const reason = heldReason[f?.claimState];
    if (!reason) continue;
    const files = (Array.isArray(f.refs) ? f.refs : []).filter((r) => isInt(r?.file)).map((r) => r.file);
    for (const fi of files.length ? files : [null]) if (!heldFiles.has(fi)) heldFiles.set(fi, reason);
  }
  for (const [fi, reason] of heldFiles) add('file', fi == null ? 'a file' : fileLabel(book, fi), reason);

  // Checks that did not run (rule level), from the engine's two channels: health.rulesNotRun and unchecked.
  for (const x of Array.isArray(report.health?.rulesNotRun) ? report.health.rulesNotRun : []) {
    for (const r of Array.isArray(x?.rules) ? x.rules : []) add('rule', String(r), x.reason ? String(x.reason) : 'The audit gave no reason.');
  }
  for (const u of Array.isArray(report.unchecked) ? report.unchecked : []) {
    const rule = typeof u?.rule === 'string' ? u.rule : 'a check';
    const sku = typeof u?.sku === 'string' && u.sku.trim() ? `, ${mdText(u.sku, 60)}` : '';
    add('rule', `${rule}${sku}`, u.reason ? String(u.reason) : 'The audit gave no reason.');
  }

  // Dates outside the period the tool holds rules for.
  const cov = report.coverage && typeof report.coverage === 'object' ? report.coverage : null;
  const first = DATE(cov?.dateRange?.first), last = DATE(cov?.dateRange?.last);
  const from = DATE(cov?.rulesPeriod?.from), to = DATE(cov?.rulesPeriod?.to);
  if (first && from && first < from) add('period', `${first} to ${last ?? first}`, `Part of this file is dated before ${from}, the earliest date the tool holds rules for. Lines before that date had no rules to be checked against here. That is a limit of the tool, not a sign that those fees were right.`);
  if (last && to && last > to) add('period', `${first ?? last} to ${last}`, `Part of this file is dated after ${to}, the latest date the tool holds rules for. Lines after that date had no rules to be checked against here. That is a limit of the tool, not a sign that those fees were right.`);

  // Marketplaces: no verified filing route means the filing side of findings could not be checked.
  const markets = [...new Set([...listOfStrings(cov?.run?.marketplaces), ...listOfStrings(report.health?.coverage?.marketplaces)])];
  for (const m of markets) {
    const code = marketCode(m);
    if (code && !hasVerifiedRoute(code)) add('market', code, `No documented filing route is verified for this store (${code}), so the filing side of its findings could not be checked here. The amounts are arithmetic on the rows; the route is not assessed.`);
    if (!code) add('market', mdText(m, 40), 'This marketplace name is not one the tool recognises, so no filing route could be assessed for it.');
  }

  // Row classes the run saw but no fee rule covers.
  const rbc = cov?.rowsByClass && typeof cov.rowsByClass === 'object' ? cov.rowsByClass : {};
  if (isInt(rbc.unclassified) && rbc.unclassified > 0) add('row_class', 'unclassified lines', `${rbc.unclassified} ${nounFor(rbc.unclassified, 'row')} were not classified into a known line type. They are listed with their amounts and were not checked by a fee rule.`);
  if (isInt(cov?.feeTypesOther) && cov.feeTypesOther > 0) add('row_class', 'fee types not in the dictionary', `${cov.feeTypesOther} fee type ${nounFor(cov.feeTypesOther, 'name')} seen in the file ${cov.feeTypesOther === 1 ? 'is' : 'are'} not in the tool's dictionary, so no fee rule checked ${cov.feeTypesOther === 1 ? 'it' : 'them'}. The names are seller text and are not echoed here.`);

  // The engine's own blind-spot sentences, verbatim (sanitised). Run scope: they speak for the run.
  // C7: both channels are read (a present-but-empty report.blindSpots used to hide health.blindSpots), and an object entry (what/why) is kept, not dropped.
  for (const b of [...(Array.isArray(report.blindSpots) ? report.blindSpots : []), ...(Array.isArray(report.health?.blindSpots) ? report.health.blindSpots : [])]) {
    if (typeof b === 'string') add('run', 'a limit the engine stated', b);
    else if (b && typeof b === 'object') add('run', 'a limit the engine stated', [b.what, b.why].filter((x) => typeof x === 'string' && x.trim()).join(' ') || 'The engine named a limit but gave no text.');
  }

  return entries;
}

/**
 * The ledger for one AuditReport. `complete` is false when the report lacks the blocks this
 * ledger reads (coverage, health); the gap itself becomes the first entry, so a thin report
 * can never look like a clean bill. Entries are deduped and sorted: scope (fixed order), then
 * subject, then reason.
 */
export function notCheckedLedger(report, book) {
  const r = report && typeof report === 'object' ? report : {};
  const entries = [];
  const missingBlocks = [];
  if (!(r.coverage && typeof r.coverage === 'object')) missingBlocks.push('coverage');
  if (!(r.health && typeof r.health === 'object')) missingBlocks.push('health');
  if (missingBlocks.length) {
    entries.push({ scope: 'run', subject: 'the audit report itself', reason: `This run did not say which files, checks or fee tables it used (${missingBlocks.join(' and ')} ${missingBlocks.length === 1 ? 'block is' : 'blocks are'} missing from its report). Do not read the list of findings as covering everything.` });
  }
  entries.push(...collect(r, book));
  const seen = new Set();
  const deduped = entries.filter((e) => { const k = `${e.scope}|${e.subject}|${e.reason}`; if (seen.has(k)) return false; seen.add(k); return true; });
  deduped.sort((a, b) => SCOPES.indexOf(a.scope) - SCOPES.indexOf(b.scope) || (a.subject < b.subject ? -1 : a.subject > b.subject ? 1 : a.reason < b.reason ? -1 : 1));
  const byScope = Object.fromEntries(SCOPES.map((s) => [s, deduped.filter((e) => e.scope === s).length]));
  return { format: NOT_CHECKED_FORMAT, complete: missingBlocks.length === 0, missingBlocks, entries: deduped, counts: { total: deduped.length, byScope } };
}

/** Markdown lines, grouped by scope in the fixed order. An empty ledger says so in words. */
export function notCheckedLines(ledger) {
  const l = ledger ?? { entries: [], complete: false, counts: { total: 0 } };
  const n = l.counts?.total ?? l.entries.length;
  const L = [`## What this run did not check (${n} ${nounFor(n, 'item')})`];
  if (!l.entries.length) {
    L.push(l.complete
      ? 'This run reported nothing it could not check. A check that ran and flagged nothing does not show that the charges it looked at were correct.'
      : 'This run did not say what it checked. Do not read the list of findings as covering everything.');
    return L;
  }
  for (const scope of SCOPES) {
    const group = l.entries.filter((e) => e.scope === scope);
    if (!group.length) continue;
    L.push(`### ${SCOPE_LABEL[scope]} (${group.length})`);
    for (const e of group) L.push(`- ${e.subject}: ${e.reason}`);
  }
  return L;
}

/** CSV export: fixed columns, one row per entry, cells neutralised by the shared writer. */
export function notCheckedCsv(ledger) {
  const rows = (ledger?.entries ?? []).map((e) => ({ scope: e.scope, subject: e.subject, reason: e.reason }));
  return csvTable(['scope', 'subject', 'reason'], rows, new Set()); // text only: every cell is neutralised
}
