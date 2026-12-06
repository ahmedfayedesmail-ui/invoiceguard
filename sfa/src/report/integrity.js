// Preflight: the checks that run before any export file is produced. A fatal issue means the
// bundle is not built at all, because an export that cites a line that does not exist, or that
// shows an estimate in a claimable column, is worse than no export.
import { calendarClaimable } from './calendar-line.js';
import { dataText, idToken, nounFor } from './text.js';
import { claimStateOf, isClaimState, CLAIM_STATES } from './state.js';
import { lineAt, refsOf } from './sources.js';
import { reproduceFinding } from './reproduce.js';
import { resolveTotals, legacyTotalsMismatches, filingSplitMismatches } from './totals.js';
import { exportView } from './view.js';
import { toMinor, fromMinor, formatMinor, normCurrency } from './money.js';

export class ExportIntegrityError extends Error {
  constructor(issues) {
    const fatal = issues.filter((i) => i.severity === 'fatal');
    super(`The evidence bundle was not built: ${fatal.length} integrity ${nounFor(fatal.length, 'problem')}. ${fatal.slice(0, 3).map((i) => i.text).join(' ')}`);
    this.name = 'ExportIntegrityError';
    this.issues = issues;
  }
}

const issue = (severity, code, text, extra = {}) => ({ severity, code, text, ...extra });

export function preflight(report, book, opts = {}) {
  if (!report || typeof report !== 'object') return { ok: false, issues: [issue('fatal', 'NO_REPORT', 'There is no report to export.')], totals: null, reproduction: [] };
  const issues = [];
  const findings = Array.isArray(report.findings) ? report.findings : [];
  const v2 = Number(report.schemaVersion) >= 2;
  if (opts.requireGeneratedAt && !opts.generatedAt) issues.push(issue('fatal', 'NO_GENERATED_AT', 'The export was asked for without a generatedAt value; exports never read the clock.'));

  const seen = new Set();
  let unreadableCurrency = 0;
  const reproduction = [];
  findings.forEach((f, i) => {
    const rank = i + 1;
    const where = `finding ${rank}${f.id ? ` (${idToken(f.id, rank)})` : ''}`;
    if (f.id && seen.has(f.id)) {
      const text = `${where}: the same finding id appears more than once.`;
      // An excerpt's reproduction records are keyed by finding id, so with a duplicate id the export cannot tell
      // which record belongs to which finding: a figure would wear another finding's check. Refuse the excerpt build.
      if (book?.isExcerpt === true) issues.push(issue('fatal', 'DUPLICATE_FINDING_ID', `${text} Excerpt reproduction records are keyed by finding id, so an excerpt-grade package cannot say which record belongs to which finding.`, { findingId: f.id }));
      else issues.push(issue('warn', 'DUPLICATE_FINDING_ID', text, { findingId: f.id }));
    }
    if (f.id) seen.add(f.id);
    if (!f.formula || String(f.formula).length < 10) issues.push(issue('fatal', 'NO_FORMULA', `${where} has no formula, so the number cannot be followed.`, { findingId: f.id }));
    if (!f.doesNotProve) issues.push(issue('fatal', 'NO_LIMITS_LINE', `${where} has no "what this does not prove" line.`, { findingId: f.id }));

    let state;
    if (f.claimState == null && v2) { issues.push(issue('fatal', 'CLAIM_STATE_MISSING', `${where} has no claimState although the report is schemaVersion ${report.schemaVersion}.`)); state = 'needs_review'; }
    else { state = claimStateOf(f); if (!isClaimState(state)) issues.push(issue('fatal', 'CLAIM_STATE_UNKNOWN', `${where} has claim state "${state}", which is not one of ${CLAIM_STATES.join(', ')}.`)); }

    // The gate's state and the finding's own flags must agree: a finding whose file does not add up
    // is never claimable, whatever the state field says.
    if (state === 'claimable' && (f.unreliable === true || f.unverified === true)) issues.push(issue('fatal', 'CLAIM_STATE_CONTRADICTS_FLAGS', `${where} is stated as claimable but the finding is marked ${f.unreliable ? 'unreliable (its file does not add up)' : 'unverified (completeness was not checked)'}.`, { findingId: f.id }));
    const hasMoney = typeof f.money === 'number' && Number.isFinite(f.money);
    const hasExtra = typeof f.extraMoney === 'number' && Number.isFinite(f.extraMoney);
    if (state === 'estimate_only' && hasMoney) issues.push(issue('fatal', 'ESTIMATE_IN_CLAIMABLE', `${where} is an estimate but carries a charge figure in the money field. An estimate must never sit in a claimable column.`, { findingId: f.id }));
    if (state === 'claimable' && !hasMoney) issues.push(issue('fatal', 'CLAIMABLE_WITHOUT_MONEY', `${where} is claimable but has no money figure, so a total would silently miss it.`, { findingId: f.id }));
    // A currency that is not three capital letters cannot place the money in a total. Claimable money must never be in that state (a total would miss it).
    // Any other state is the gate's hold: the bundle is still built, the finding is listed as held, and totals.heldNoCurrency says the money is in no total.
    // The check below makes sure the gate counted every such finding, so building never misstates money.
    if (hasMoney && normCurrency(f.currency) == null) {
      unreadableCurrency++;
      if (state === 'claimable') issues.push(issue('fatal', 'MONEY_WITHOUT_CURRENCY', `${where} is claimable but its currency could not be read, so it cannot be placed in a currency total.`, { findingId: f.id }));
    }

    // A figure the export cannot write as exact integer minor units would print as a blank amount beside a total
    // that silently dropped it (too large) or as a rounded amount with no word about the rounding (sub-minor
    // precision). For money a person may act on, that is worse than no export.
    const cur3 = normCurrency(f.currency) ?? '';
    if (hasMoney && cur3 !== '' && (state === 'claimable' || state === 'needs_review')) {
      const minor = toMinor(f.money, cur3);
      if (minor == null) issues.push(issue('fatal', 'MONEY_NOT_IN_MINOR_UNITS', `${where} has a money figure that cannot be written as an exact number of ${cur3} minor units, so it would vanish from every total. Fix the figure; the export will not drop it quietly.`, { findingId: f.id }));
      else if (Math.abs(fromMinor(minor, cur3) - f.money) > Math.max(1e-9, Math.abs(f.money) * 1e-12)) issues.push(issue('fatal', 'MONEY_SUB_MINOR', `${where} has a money figure (${f.money} ${cur3}) with more precision than one ${cur3} minor unit; the export will not round it to ${formatMinor(minor, cur3)} without a word. Fix the figure at the source.`, { findingId: f.id }));
    }
    if (hasExtra && cur3 !== '') {
      const em = toMinor(f.extraMoney, cur3);
      if (em == null || Math.abs(fromMinor(em, cur3) - f.extraMoney) > Math.max(1e-9, Math.abs(f.extraMoney) * 1e-12)) issues.push(issue('warn', 'ESTIMATE_NOT_IN_MINOR_UNITS', `${where} has a figure outside the totals that cannot be written exactly in ${cur3} minor units, so its column is blank.`, { findingId: f.id }));
    }

    const refs = refsOf(f, book);
    if (refs.length === 0 && state !== 'listing_only' && f.rule !== 'D3') issues.push(issue('warn', 'NO_REFS', `${where} cites no rows, so its figure cannot be traced to a line.`, { findingId: f.id }));
    for (const r of refs) {
      const line = lineAt(book, r);
      if (!line.ok) issues.push(issue('fatal', 'REF_NOT_FOUND', `${where} cites ${r.fileName ?? `file ${r.file + 1}`} line ${r.line}, which cannot be shown: ${line.reason}.`, { findingId: f.id, ref: r }));
      else if (line.fileDisagreement) issues.push(issue('fatal', 'REF_FILE_DISAGREES', `${where} names ${line.fileDisagreement.named} but its file index ${line.fileDisagreement.file + 1} is ${line.fileDisagreement.indexed}, so the row would be quoted from a different file than the one it names.`, { findingId: f.id, ref: r }));
    }
    if (f.refsTruncated) issues.push(issue('warn', 'REFS_TRUNCATED', `${where} cites the first ${refs.length} of ${f.refsTotal} rows; the rest are counted but not listed.`, { findingId: f.id }));

    if (calendarClaimable(f)) issues.push(issue('fatal', 'CALENDAR_CLAIMABLE', `${where} rests on a published-change calendar, which is a rate pack that is not proven complete, yet its claim state is claimable. It must be needs_review. This is a defect in the engine's state, not something the report may render.`, { findingId: f.id }));
    if (hasMoney || hasExtra) {
      // An excerpt-backed book holds only the cited lines, so figures that need other lines cannot be rebuilt from it. The status computed on the
      // whole files (kept in the excerpt) is used instead, and says so; it is never used for a whole-file book.
      // Object.hasOwn, never a plain lookup: an id like "__proto__" or "constructor" must find no record,
      // not an inherited property that reads as a stored check and lets the figure through.
      const repStore = opts.excerptReproduction;
      const stored = book?.isExcerpt === true && repStore && typeof repStore === 'object' && Object.prototype.hasOwnProperty.call(repStore, String(f.id)) ? repStore[String(f.id)] : null;
      if (book?.isExcerpt === true && !stored) issues.push(issue('fatal', 'EXCERPT_NO_REPRODUCTION', `${where}: the excerpt has no reproduction record for this figure, so it cannot be built from lines alone.`, { findingId: f.id }));
      const rep = stored ? { ...stored, fromSnapshot: true } : reproduceFinding(f, { book, refs });
      reproduction.push({ rank, id: f.id, rule: f.rule, state, ...rep });
      if (rep.status === 'mismatch' && (state === 'claimable' || state === 'needs_review')) issues.push(issue('fatal', 'MONEY_NOT_REPRODUCIBLE', `${where}: ${rep.note}`, { findingId: f.id }));
      // A figure built on a row whose amount cannot be read is not a figure: it is never claimable.
      if (rep.status === 'unreadable' && (state === 'claimable' || state === 'needs_review')) issues.push(issue('fatal', 'MONEY_UNREADABLE', `${where}: ${rep.note}`, { findingId: f.id }));
      if (rep.status === 'needs_uncited_rows') issues.push(issue('warn', 'MONEY_NEEDS_UNCITED_ROWS', `${where}: ${rep.note}`, { findingId: f.id }));
    }
  });

  const totals = resolveTotals(exportView(report, book, { generatedAt: opts.generatedAt })); // the filing axis is the report's own, set in the export view
  for (const m of totals.mismatches) issues.push(issue('fatal', 'TOTALS_DISAGREE', m.text, { currency: m.currency }));
  for (const m of legacyTotalsMismatches(report, totals)) issues.push(issue('fatal', 'LEGACY_TOTAL_DISAGREE', m.text, { currency: m.currency }));
  for (const m of filingSplitMismatches(totals)) issues.push(issue('fatal', 'FILING_SPLIT_LOST', m.text, { currency: m.currency }));
  if (!totals.gate) issues.push(issue('warn', 'TOTALS_DERIVED', 'The report carries no gate totals, so the totals in this bundle were built from the findings. They follow the same rule, but the gate owns totals.'));

  if (unreadableCurrency > 0) {
    const stated = totals.heldNoCurrency?.count ?? 0;
    if (totals.gate && stated < unreadableCurrency) issues.push(issue('fatal', 'HELD_NO_CURRENCY_NOT_COUNTED', `${unreadableCurrency} ${unreadableCurrency === 1 ? 'finding has' : 'findings have'} a money figure with a currency that could not be read, but the totals count ${stated} as held, so the totals would not say that money is left out.`));
    else issues.push(issue('warn', 'MONEY_CURRENCY_UNREADABLE_HELD', `${unreadableCurrency} ${unreadableCurrency === 1 ? 'finding has' : 'findings have'} a money figure with a currency that could not be read. It is held and in no total.`));
  }
  return { ok: !issues.some((i) => i.severity === 'fatal'), issues, totals, reproduction };
}
