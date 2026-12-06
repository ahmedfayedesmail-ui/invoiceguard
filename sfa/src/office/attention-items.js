// Attention Inbox input: validate items and adapt the two sources that exist today. Pure: no clock, no I/O, no network.
// Pain records answered: R1#2 (one list across all clients and periods), R2#7 narrowed.
//
// ITEM_SHAPE (a PROPOSAL; the integration lead reconciles it with F1's published check shape):
//   { itemId      stable identity of the ISSUE across periods (a check id or a finding key), not of one file
//     source      'check_card' | 'finding' | 'repost_scan'   (repost_scan: cross-period duplicate; figure in the title only, amount always null)
//     clientId, clientLabel?, periodId, periodLabel?, runId
//     title       one sentence, proposal language
//     evidence    'confirmed' (arithmetic on the client's own rows) | 'needs_review' | 'not_checked' | 'estimate'
//     confidence  'high' | 'medium' | 'low' | 'unknown'   (never invented: 'unknown' when the source gives none)
//     amount      null | { minor:int>=0 | null, currency:'EUR', unsafe?:true }   fail closed: { minor:null, unsafe:true }
//     rowsTotal   int
//     nextStep?   proposal text; DEFAULT_NEXT_STEP by evidence when absent
//     fingerprint string that changes when the evidence behind the item changes
//     sources?    [{ fileSha256, settlementId }]   for check-card items
//     checkedOn?  YYYY-MM-DD the check ran (shown as a plain date, never turned into an age) }
import { toMinor, normCurrency } from '../report/money.js';
import { figureFor } from '../report/figure.js';
import { formatMinorBig } from './repost-scan.js';
import { STATE_TEXT } from '../report/state.js';
import { clean } from '../report/text.js';
import { hashValue } from './canon.js';
import { findingKey, fingerprint, indexFindings } from './findings.js';
import { dayNumber } from './claim-clock.js';

export const EVIDENCE = ['confirmed', 'needs_review', 'not_checked', 'estimate'];
export const CONFIDENCE = ['high', 'medium', 'low', 'unknown'];
export const DEFAULT_NEXT_STEP = {
  confirmed: 'Read the cited rows, then decide whether to raise it with the client.',
  needs_review: 'A person needs to read the rows and decide.',
  not_checked: 'Load what the check says it could not read, or look at these lines by hand.',
  estimate: 'Load the table this estimate needs, or leave it as an estimate.',
};
const FIELDS = ['itemId', 'source', 'clientId', 'clientLabel', 'periodId', 'periodLabel', 'runId', 'title', 'evidence', 'confidence', 'amount', 'rowsTotal', 'nextStep', 'fingerprint', 'sources', 'checkedOn'];

// ---- Amazon-invoicer watch (wave 5): items from a period snapshot's amazonInvoicer section (src/office/amazon-invoicer.js).
// Detect-not-correct: every item is evidence about Amazon's own document, needs_review, confidence unknown, amount ALWAYS
// null (there is nothing to claim from Amazon's document being wrong). One shipment = one item; the text is the fixed
// honest wording stored at import, quoted Amazon reasons included verbatim.
const AI_NEXT_STEP = 'Open the VAT Invoice Data Report rows for this shipment. If Amazon issued the invoice outside the report, note it; otherwise this waits on Amazon, not on your books.';
export function itemsFromAmazonInvoicer(ai, ctx) {
  const items = [];
  const at = (it, kind) => ({
    itemId: `ai:${kind}:${it.key}`, source: 'amazon_invoicer', clientId: ctx.clientId, clientLabel: ctx.clientLabel ?? null,
    periodId: ctx.periodId, periodLabel: ctx.periodLabel ?? ctx.periodId, runId: ctx.runId,
    title: clean(it.text, 300), evidence: 'needs_review', confidence: 'unknown', amount: null, rowsTotal: 1,
    nextStep: AI_NEXT_STEP, fingerprint: hashValue(['ai', kind, it.key, it.status]).slice(0, 32) + ':needs_review', checkedOn: ctx.checkedOn ?? null });
  for (const it of ai?.rejected ?? []) items.push(at(it, 'rejected'));
  for (const it of ai?.stillPending ?? []) items.push(at(it, 'pending'));
  return items;
}
const idOk = (v) => typeof v === 'string' && v.length > 0 && v.length <= 300 && clean(v, 300) === v;

/** -> null when usable, else the reason. */
export function itemProblem(i) {
  if (!i || typeof i !== 'object' || Array.isArray(i)) return 'the item is not an object';
  for (const k of Object.keys(i)) if (!FIELDS.includes(k)) return 'unknown field ' + k;
  for (const k of ['itemId', 'clientId', 'periodId', 'runId', 'fingerprint']) if (!idOk(i[k])) return 'missing or unusable ' + k;
  if (!['check_card', 'finding', 'repost_scan', 'amazon_invoicer'].includes(i.source)) return 'source is not recognised';
  if (typeof i.title !== 'string' || !i.title.trim()) return 'no title';
  if (!EVIDENCE.includes(i.evidence)) return 'evidence class is not recognised, so the item cannot be ranked';
  if (!CONFIDENCE.includes(i.confidence)) return 'confidence is not recognised';
  if (!Number.isSafeInteger(i.rowsTotal) || i.rowsTotal < 0) return 'rowsTotal is not a count';
  if (i.checkedOn != null && (typeof i.checkedOn !== 'string' || dayNumber(i.checkedOn) === null)) return 'checkedOn is not a real day';
  const a = i.amount;
  if (a !== null && a !== undefined) {
    if (typeof a !== 'object' || Array.isArray(a)) return 'amount is not an object';
    for (const k of Object.keys(a)) if (!['minor', 'currency', 'unsafe'].includes(k)) return 'unknown field ' + k + ' in amount';
    if (normCurrency(a.currency) == null) return 'the amount has no currency';
    if (a.minor === null) { if (a.unsafe !== true) return 'an amount with no number must be flagged unsafe'; }
    else if (!Number.isSafeInteger(a.minor) || a.minor < 0 || a.unsafe) return 'the amount is negative, not a whole number of minor units, or too large to hold exactly';
  }
  return null;
}
/** Split into usable items and rejected ones. The same issue twice in one client and period is ambiguous: both are rejected. */
export function normalizeItems(list) {
  const items = [], rejected = []; const seen = new Map();
  (Array.isArray(list) ? list : []).forEach((i, index) => { const p = itemProblem(i); if (p) rejected.push({ index, reason: p }); else { const k = JSON.stringify([i.clientId, i.itemId, i.periodId]); if (!seen.has(k)) seen.set(k, []); seen.get(k).push(index); } });
  const dup = new Set(); for (const idx of seen.values()) if (idx.length > 1) idx.forEach((x) => dup.add(x));
  (Array.isArray(list) ? list : []).forEach((i, index) => { if (itemProblem(i)) return; if (dup.has(index)) rejected.push({ index, reason: 'this issue appears more than once for the same client and period, so it is set aside' }); else items.push({ ...i, amount: i.amount ?? null, nextStep: i.nextStep ? clean(i.nextStep, 300) : DEFAULT_NEXT_STEP[i.evidence], title: clean(i.title, 300) }); });
  rejected.sort((a, b) => a.index - b.index);
  return { items, rejected };
}

// ---- F1: settlement check cards (PROPOSED shape sfa-settlement-check.v1; fields may be added, none renamed) ----
const isCheck = (c) => c && typeof c === 'object' && c.schema === 'sfa-settlement-check.v1' && ['nothing_found', 'needs_review', 'not_read', 'could_not_tie', 'duplicate_file'].includes(c.status) && typeof c.fileSha256 === 'string';
/** F1 puts the same generic caveats on EVERY card, clean ones too (5 codes, always), and marks each cannotTell entry standing:true or standing:false.
 *  A standing:true entry says what the check never looks at. It is not an issue: no item, and the card can still count as nothing found; the
 *  screen can list them once. Anything else is fail closed: standing:false (NO_STATED_TOTAL, CURRENCY_ASSUMED, ...), a missing flag, or any
 *  other value is data-driven or unknown, so it becomes an item and the card is not counted as nothing found. */
const isStanding = (x) => x?.standing === true;
const dataCaveats = (c) => (c.status === 'not_read' || !Array.isArray(c.cannotTell) ? [] : c.cannotTell.filter((x) => !isStanding(x)));
/** The standing caveats seen on these cards, once each by code, in first-seen order. */
export function standingCaveats(checks) {
  const seen = new Map(); for (const c of Array.isArray(checks) ? checks : []) for (const x of Array.isArray(c?.cannotTell) ? c.cannotTell : []) if (isStanding(x) && typeof x.code === 'string' && typeof x.text === 'string' && !seen.has(x.code)) seen.set(x.code, clean(x.text, 400));
  return [...seen].map(([code, text]) => ({ code, text }));
}
const count = (v) => (Array.isArray(v) ? v.length : Number.isSafeInteger(v) && v >= 0 ? v : 0);
/** Items from check cards of ONE client and period. A check card carries no per-issue amount and no confidence, so none is invented.
 *  Issues are keyed on the check id (not on the file), so the same kind of problem next period is a recurrence; several settlements
 *  of one period with the same check make one item that lists every source. */
export function itemsFromChecks(checks, ctx, { withSkipped = false } = {}) {
  const groups = new Map(); let skipped = 0;
  const add = (itemId, evidence, title, c, rows) => { if (!groups.has(itemId)) groups.set(itemId, { itemId, evidence, title, rows: 0, sources: [] }); const g = groups.get(itemId); g.rows += rows; g.sources.push({ fileSha256: c.fileSha256, settlementId: c.settlementId ?? null, rows }); };
  for (const c of Array.isArray(checks) ? checks : []) {
    if (!isCheck(c)) { skipped += 1; continue; }
    if (c.status === 'duplicate_file') continue; // F1: a second copy of a file already checked. It is left out of every count and adds no item.
    if (c.status === 'not_read') { add('check:not_read', 'not_checked', 'A file could not be read, so nothing in it was checked.', c, 0); continue; }
    const couldNotTie = c.status === 'could_not_tie'; // F1: no usable stated total. One plain item replaces the ties check and the NO_STATED_TOTAL caveat.
    if (couldNotTie) add('check:could_not_tie', 'not_checked', 'This settlement could not tie to a stated total: the file has no usable total to compare with. The other checks ran.', c, 0);
    for (const k of Array.isArray(c.checks) ? c.checks : []) {
      if (couldNotTie && k?.id === 'ties_to_stated_total' && k?.status === 'not_checked') continue;
      if (k?.status === 'needs_human') add(`check:${clean(k.id, 80)}:needs_human`, 'needs_review', clean(k.text, 300), c, count(k.lines));
      else if (k?.status === 'not_checked') add(`check:${clean(k.id, 80)}:not_checked`, 'not_checked', clean(k.text, 300), c, count(k.lines));
      else if (k?.status !== 'passed') add(`check:${clean(k?.id ?? 'unknown', 80)}:needs_human`, 'needs_review', clean(k?.text ?? 'A check returned a result this page does not recognise, so a person needs to look.', 300), c, count(k?.lines)); // fail closed: only "passed" is quiet
    }
    const f = c.findings;
    if (f?.claimable?.count > 0) add('check:findings:claimable', 'confirmed', `${f.claimable.count} ${f.claimable.count === 1 ? 'finding is' : 'findings are'} arithmetic on the client's own rows.`, c, count(f.claimable.lines));
    if (f?.estimate?.count > 0) add('check:findings:estimate', 'estimate', `${f.estimate.count} ${f.estimate.count === 1 ? 'estimate needs' : 'estimates need'} a table you loaded.`, c, count(f.estimate.lines));
    if (f?.other?.count > 0) add('check:findings:other', 'needs_review', `${f.other.count} ${f.other.count === 1 ? 'finding is' : 'findings are'} listed or held, and counts as needs review.`, c, count(f.other.lines)); // F1: other = listing-only, unreliable or unverified; counted as needs review
    if (f?.needsReview?.count > 0) add('check:findings:needs_review', 'needs_review', `${f.needsReview.count} ${f.needsReview.count === 1 ? 'finding needs' : 'findings need'} a person's decision.`, c, count(f.needsReview.lines));
    if (c.status === 'needs_review' && ![...groups.values()].some((g) => g.sources.some((s) => s.fileSha256 === c.fileSha256 && s.settlementId === (c.settlementId ?? null)))) add('check:needs_review:unlisted', 'needs_review', 'The check says a person needs to look, but it did not list which check.', c, count(c.needsHumanLinesTotal));
    for (const x of dataCaveats(c)) if (!(couldNotTie && x?.code === 'NO_STATED_TOTAL')) add(`check:cannot_tell:${clean(x?.code ?? 'unknown', 80)}`, 'not_checked', clean(x?.text ?? 'Part of this settlement could not be checked.', 300), c, 0); // a caveat that depends on this file's data
  }
  const items = [...groups.values()].sort((a, b) => (a.itemId < b.itemId ? -1 : 1)).map((g) => ({
    itemId: g.itemId, source: 'check_card', clientId: ctx.clientId, clientLabel: ctx.clientLabel ?? null, periodId: ctx.periodId, periodLabel: ctx.periodLabel ?? ctx.periodId, runId: ctx.runId,
    title: g.title, evidence: g.evidence, confidence: 'unknown', amount: null, rowsTotal: g.rows, nextStep: DEFAULT_NEXT_STEP[g.evidence], sources: g.sources.map(({ fileSha256, settlementId }) => ({ fileSha256, settlementId })),
    checkedOn: ctx.checkedOn ?? null, fingerprint: hashValue(g.sources.map((s) => [s.fileSha256, s.settlementId, s.rows]).sort()).slice(0, 32) + ':' + g.evidence }));
  return withSkipped ? { items, skipped } : items;
}
/** What was checked for one client and period, so "nothing needs you" can say what it rests on. */
export function coverageFromChecks(checks, ctx) {
  let settlementsChecked = 0, nothingFound = 0, notRead = 0, couldNotTie = 0, duplicateCopies = 0;
  for (const c of Array.isArray(checks) ? checks : []) {
    if (!isCheck(c)) continue;
    if (c.status === 'duplicate_file') { duplicateCopies += 1; continue; }
    if (c.status === 'not_read') { notRead += 1; continue; }
    if (c.countInTotals === false) continue; // F1: left out of the totals (for example same settlement id with different contents)
    settlementsChecked += 1;
    if (c.status === 'could_not_tie') couldNotTie += 1;
    else if (c.status === 'nothing_found' && dataCaveats(c).length === 0) nothingFound += 1;
  }
  return { clientId: ctx.clientId, clientLabel: ctx.clientLabel ?? null, periodId: ctx.periodId, periodLabel: ctx.periodLabel ?? ctx.periodId, settlementsChecked, nothingFound, notRead, couldNotTie, duplicateCopies };
}

// ---- gate findings of a portfolio workspace (clients -> periods -> report) ----
// held_missing_key is held: the file states no key the line needs, so the figure is shown and held and the item reads as not_checked, with no amount and
// no bucket. It is listed explicitly rather than left to the fallback, so a new held state cannot quietly read as anything else.
const FINDING_EVIDENCE = { claimable: 'confirmed', needs_review: 'needs_review', estimate_only: 'estimate', unreliable_file: 'not_checked', unverified_file: 'not_checked', held_missing_key: 'not_checked', listing_only: 'needs_review' };
const SKIP_STATES = new Set(['advisory']);
/** Items from gate findings. The gate states are mapped one to one and never changed: claimable -> confirmed, needs_review -> needs_review,
 *  estimate_only -> estimate, held -> not_checked. Advisory findings carry no action and are counted as skipped, by state.
 *  Wave-3: listing_only is no longer skipped — a listing is a finding a person must read, and once the check card's finding
 *  restatements were de-duplicated out of the inbox, a skip tally was the ONLY place it appeared, which hid the issue. It now
 *  appears exactly once as a needs_review item and never carries an amount (a listing has no figure by definition). */
export function itemsFromPortfolio(clients) {
  const items = [], rejected = []; const skipped = { total: 0, byState: {} }; const periodsNotChecked = [];
  for (const c of clients ?? []) for (const p of c.periods ?? []) {
    if (p.snapshot === 'pruned' || !p.report) { periodsNotChecked.push({ clientId: c.clientId, periodId: p.periodId, reason: clean(p.prunedReason ?? 'kept as a summary only', 200) }); continue; }
    const { ambiguous } = indexFindings(p.report);
    for (const f of p.report.findings ?? []) {
      const state = f.claimState ?? 'unknown'; const key = findingKey(f);
      if (ambiguous.has(key)) { rejected.push({ clientId: c.clientId, periodId: p.periodId, reason: 'this finding appears more than once in the same run, so it is set aside' }); continue; }
      if (SKIP_STATES.has(state)) { skipped.total += 1; skipped.byState[state] = (skipped.byState[state] ?? 0) + 1; continue; }
      const evidence = FINDING_EVIDENCE[state] ?? 'not_checked';
      const raw = state === 'estimate_only' ? f.extraMoney : state === 'claimable' || state === 'needs_review' ? f.money : null; // money by STATE, not evidence: listing_only (needs_review) never carries a figure
      let amount = null;
      // The amount is figure.js's decision (one definition): a figure it refuses carries no number here, marked unsafe so nothing reads it as an amount.
      if (raw != null && f.currency) { const g = figureFor(f, state); const m = g.status === 'ok' && Number.isSafeInteger(g.minor) ? g.minor : null; amount = m === null || m < 0 ? { minor: null, currency: f.currency, unsafe: true } : { minor: m, currency: f.currency }; }
      items.push({ itemId: key, source: 'finding', clientId: c.clientId, clientLabel: c.label ?? null, periodId: p.periodId, periodLabel: p.label ?? p.periodId, runId: p.runId ?? 'run', title: clean((f.reasons ?? []).find((x) => x?.text)?.text ?? f.title ?? STATE_TEXT[state] ?? 'finding', 300),
        evidence, confidence: 'unknown', amount, rowsTotal: f.refsTotal ?? (f.refs?.length ?? 0), nextStep: DEFAULT_NEXT_STEP[evidence], fingerprint: fingerprint(f), checkedOn: null });
    }
  }
  return { items, rejected, skipped, periodsNotChecked };
}

// ---- cross-period re-post scan (W1/W1b): the same settlement line seen in more than one stored period ----
const REPOST_NEXT_STEP = 'Open the named files in both periods and compare the named lines. Two real events can post identical lines.';
/** Items from a repostScan result. Money rule (REPOST_NOTE): a re-post figure is never added to any total, so it lives
 *  in the item's own title (exact, formatMinorBig) and amount is ALWAYS null. Ambiguous groups carry no figure of any kind.
 *  notCheckable periods become rejected entries with their reason; periods with nothing to compare are named as a count. */
export function itemsFromRepost(scan, { periodLabel = () => null } = {}) {
  const items = [], rejected = [];
  const at = (g, marker) => {
    const pids = Array.isArray(g.periods) ? g.periods : [];
    const pid = pids[pids.length - 1] ?? 'unknown';
    const names = pids.map((p) => periodLabel(g.clientId, p) ?? p); // the person knows period labels, never the storage ids
    const figure = marker === 'estimate' && typeof g.excessMinor === 'bigint' && g.currency ? `; the repeated amount is ${formatMinorBig(g.excessMinor, g.currency)} ${g.currency} if every appearance after the first period is a re-post` : '';
    const why = marker === 'estimate'
      ? `Possible re-post (estimate only, never added to any total): the same settlement line appears in ${pids.length} ${pids.length === 1 ? 'period' : 'periods'}${figure}. Periods: ${names.join(', ')}.`
      : `A settlement line appears in ${pids.length} ${pids.length === 1 ? 'period' : 'periods'} (${names.join(', ')}), but the shipment id and the item code are both blank, so it cannot be told apart from one shipment that posts in parts. A person compares the named lines; no figure is shown.`;
    return { itemId: 'repost:' + hashValue([g.key]).slice(0, 32), source: 'repost_scan', clientId: g.clientId, clientLabel: g.clientLabel ?? null,
      periodId: pid, periodLabel: periodLabel(g.clientId, pid) ?? pid, runId: 'run-repost',
      title: clean(why, 300), evidence: marker, confidence: 'unknown', amount: null, rowsTotal: (g.occurrences ?? []).length,
      nextStep: REPOST_NEXT_STEP, fingerprint: hashValue([g.key, marker]).slice(0, 32) + ':' + marker, checkedOn: null };
  };
  for (const g of scan?.items ?? []) items.push(at(g, 'estimate'));
  for (const g of scan?.ambiguous ?? []) items.push(at(g, 'not_checked'));
  for (const n of scan?.notCheckable ?? []) rejected.push({ clientId: n.clientId ?? null, periodId: n.periodId ?? null, reason: clean(n.reason ?? 'the cross-period duplicate check could not compare this period', 200) });
  const noRows = scan?.periodsWithoutRows ?? 0;
  if (noRows > 0) rejected.push({ clientId: null, periodId: null, reason: `${noRows} stored ${noRows === 1 ? 'period carries' : 'periods carry'} no parsed settlement rows, so the cross-period duplicate check cannot compare ${noRows === 1 ? 'it' : 'them'}` });
  return { items, rejected };
}
