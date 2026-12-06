// B8: the portfolio queue — one ranked work list across every client and every period of a workspace
// (docs/ACCOUNTING-WORKFLOW.md S2, Round 6 B8). Read-only over gate reports plus the decisions overlay:
// nothing here writes claimState, money, extraMoney or any total. Pure: no clock, no I/O, no network.
//
// Input contract (a proposal to the integration lead, like month-close.js):
//   buildPortfolioQueue({ clients, decisions?, clockFor? }, { currency? })
//   clients:  [{ clientId, label?, periods: [{ periodId, label?, runId, ruleVersion, snapshot: 'full'|'pruned', prunedReason?, report }] }]
//   decisions: { [clientId]: Decision[] }   the office store shape; a decision never changes a number, it only moves an item out of the queue
//   clockFor: ({ clientId, periodId, findingKey, state }) => a claim-clock.js result | null   (optional)
//
// Rules this module keeps, and the tests that pin them (test/b8-portfolio/):
// - Ranked list: claimable first (largest amount first), then needs-review, then items with no amount. Estimates are a
//   separate list and never rank above a claimable item. Held and unrecognised items are listed with the reason, no amount.
// - The claim-by clock is shown only from a claim-clock result whose status is 'open' or 'past' (a verified window).
//   Anything else — missing, not verified, or a result that carries dates while claiming not verified — shows
//   WINDOW_NOT_VERIFIED_TEXT and no date. This module does no date arithmetic of its own.
// - Per currency: lists are filtered to one currency; totals are kept per currency and never summed across currencies.
// - An item with a decision in force (accepted, dismissed, filed outside, closed as reimbursed) leaves the queue; the
//   decision stays in the office log. A deferred item stays, marked. A stale decision (the numbers changed) returns the
//   item to the queue as open-with-history.
// - Nothing is silently dropped: completeness counts every finding into exactly one bucket, and pruned periods are
//   listed with their reason instead of vanishing.
import { toMinor, addToBucket } from '../report/money.js';
import { figureFor } from '../report/figure.js';
import { STATE_TEXT } from '../report/state.js';
import { clean } from '../report/text.js';
import { findingKey, fingerprint, indexFindings } from './findings.js';
import { dispositionOf } from './decisions.js';
import { repostScan } from './repost-scan.js';

export const SORT_KEY_TEXT = 'Sorted so the money that is arithmetic on the client\'s own rows comes first, largest amount first; then items that need a person\'s decision, largest first; then items with no amount. Ties fall to client, period and item id, so the same data always gives the same order. One currency at a time; currencies are never added together.';
export const WINDOW_NOT_VERIFIED_TEXT = 'Claim-by window not verified for this market. No date is shown.';
export const BAD_AMOUNT_TEXT = 'the amount on this item is negative, is not an exact amount (too large, or more decimals than the currency has), states two different amounts, or has no currency, so it is set aside and counted nowhere';
export const UNKNOWN_STATE_TEXT = 'claim state not recognised; nothing is counted';
export const AMBIGUOUS_TEXT = 'this item appears more than once in the same run with the same identity, so it is set aside and counted nowhere';
const PRUNED_FALLBACK = 'snapshot pruned: this period is kept as a summary only';

// A value-bearing state whose number cannot be counted exactly: present but unsafe/non-finite, negative, or without a currency.
function badAmount(f, state) {
  const raw = state === 'claimable' ? f.money : state === 'needs_review' ? f.money : state === 'estimate_only' ? f.extraMoney : null;
  if (raw == null) return false;
  if (figureFor(f, state).status === 'refused') return true; // figure.js refuses it (two different amounts, a money field that is not a number, a bad currency): set aside, never shown as a number
  const m = f.currency ? toMinor(raw, f.currency) : null;
  return m === null || m < 0;
}

const RANK_GROUP = { claimable: 0, needs_review: 1, listing_only: 2, advisory: 2 };
const LEAVE_ON = new Set(['accepted', 'dismissed', 'filed_outside', 'closed_reimbursed']); // a decision in force takes the item out of the queue
const CLOCK_STATES = new Set(['claimable', 'needs_review']);

function valueOf(f, state) {
  if (state !== 'claimable' && state !== 'needs_review' && state !== 'estimate_only') return null; // listing, advisory, held, unknown: no number, by design
  // The amount is figure.js's decision, one definition for every view (a refused figure is carried as no number; badAmount keeps it out of the ranked list).
  const g = figureFor(f, state);
  const kind = g.source; // the field that was read is the field that is named (the state chooses the field in figure.js, not here)
  // D2 pin (test/n2-packet/d2-pin.test.js): a needs-review item whose only figure is extraMoney, the estimate field, has no needs-review figure. figure.js reads
  // money else extraMoney for this state, so without this line that estimate-field amount entered the needs-review total unlabelled (7000 for 20.00 + 50.00).
  if (state === 'needs_review' && g.status === 'ok' && kind === 'extraMoney') return null;
  if (g.status === 'refused') return { kind, minor: null };
  if (g.status !== 'ok' || g.minor == null) return null;
  return { kind, minor: g.minor };
}

/** The clock shown on a row. Only 'open' and 'past' are verified outcomes of claim-clock.js; every other result — and
 *  any date fields smuggled onto an unverified result — collapses to "window not verified" with no date. */
function clockOf(clockFor, row) {
  if (!CLOCK_STATES.has(row.state)) return null;
  const raw = typeof clockFor === 'function' ? clockFor({ clientId: row.clientId, periodId: row.periodId, findingKey: row.findingKey, state: row.state }) : null;
  if (raw && (raw.status === 'open' || raw.status === 'past') && typeof raw.deadlineDay === 'string' && Number.isInteger(raw.daysLeft)) {
    return { verified: true, status: raw.status, deadlineDay: raw.deadlineDay, daysLeft: raw.daysLeft, source: typeof raw.source === 'string' ? clean(raw.source, 200) : null, text: clean(raw.text ?? '', 240) };
  }
  return { verified: false, status: 'not_verified', text: WINDOW_NOT_VERIFIED_TEXT };
}

const str = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const tie = (a, b) => str(a.clientId, b.clientId) || str(a.periodId, b.periodId) || str(a.findingKey ?? '', b.findingKey ?? '');
function cmpRanked(a, b) {
  const g = (RANK_GROUP[a.state] ?? 2) - (RANK_GROUP[b.state] ?? 2); if (g) return g;
  const av = a.valueMinor, bv = b.valueMinor;
  if ((av == null) !== (bv == null)) return av == null ? 1 : -1;
  if (av != null && av !== bv) return bv - av;
  return tie(a, b);
}
const cmpEstimates = (a, b) => { const av = a.valueMinor, bv = b.valueMinor; if ((av == null) !== (bv == null)) return av == null ? 1 : -1; if (av != null && av !== bv) return bv - av; return tie(a, b); };
const cmpHeld = (a, b) => tie(a, b);

export function buildPortfolioQueue(world, opts = {}) {
  const clients = Array.isArray(world?.clients) ? world.clients : [];
  const decisions = world?.decisions ?? {};
  const clockFor = world?.clockFor ?? null;

  const rankedAll = [], estimatesAll = [], held = [];
  const decidedCounts = { accepted: 0, dismissed: 0, filed_outside: 0, closed_reimbursed: 0 };
  let findings = 0, decided = 0, prunedPeriods = 0;

  for (const c of clients) {
    const list = decisions[c.clientId] ?? [];
    for (const p of c.periods ?? []) {
      if (p.snapshot === 'pruned' || !p.report) {
        prunedPeriods += 1;
        held.push({ kind: 'period', key: `${c.clientId}|${p.periodId}|period`, clientId: c.clientId, clientLabel: c.label ?? null, periodId: p.periodId, periodLabel: p.label ?? p.periodId, rule: null, sku: null, state: 'pruned', stateText: 'kept as a summary only', currency: null, valueMinor: null, valueKind: null, refsTotal: 0, reason: clean(`snapshot pruned: ${p.prunedReason ?? PRUNED_FALLBACK}`, 240), findingKey: null, runId: p.runId ?? null, disposition: 'open', stale: false, clock: null });
        continue;
      }
      const { ambiguous } = indexFindings(p.report);
      for (const f of p.report.findings ?? []) {
        findings += 1;
        const key = findingKey(f);
        const state = f.claimState ?? 'unknown';
        const base = { kind: 'finding', key: `${c.clientId}|${p.periodId}|${key}`, clientId: c.clientId, clientLabel: c.label ?? null, periodId: p.periodId, periodLabel: p.label ?? p.periodId, rule: typeof f.rule === 'string' ? clean(f.rule, 10) : null, sku: f.sku ?? null, state, stateText: STATE_TEXT[state] ?? UNKNOWN_STATE_TEXT, currency: f.currency ?? null, refsTotal: f.refsTotal ?? (f.refs?.length ?? 0), findingKey: key, runId: p.runId ?? null, ruleVersion: p.ruleVersion ?? null };
        if (ambiguous.has(key)) { held.push({ ...base, valueMinor: null, valueKind: null, reason: AMBIGUOUS_TEXT, disposition: 'open', stale: false, clock: null }); continue; }
        const disp = dispositionOf(list, f, { ruleVersion: p.ruleVersion });
        const v = valueOf(f, state);
        const row = { ...base, valueMinor: v ? v.minor : null, valueKind: v ? v.kind : null, reason: clean((f.reasons ?? []).find((x) => x && x.text)?.text ?? f.title ?? STATE_TEXT[state] ?? UNKNOWN_STATE_TEXT, 240), disposition: disp.state, stale: disp.stale, hasHistory: disp.history.length > 0 };
        if (state === 'unreliable_file' || state === 'unverified_file' || !STATE_TEXT[state]) { held.push({ ...row, valueMinor: null, valueKind: null, reason: clean(STATE_TEXT[state] ?? UNKNOWN_STATE_TEXT, 240), clock: null }); continue; }
        if (badAmount(f, state)) { held.push({ ...row, valueMinor: null, valueKind: null, reason: BAD_AMOUNT_TEXT, clock: null }); continue; }
        if (LEAVE_ON.has(disp.state)) { decidedCounts[disp.state] += 1; decided += 1; continue; }
        row.clock = clockOf(clockFor, row);
        if (state === 'estimate_only') estimatesAll.push(row); else rankedAll.push(row);
      }
    }
  }

  // currency choice: the most common currency among open value-bearing items; ties by code. Explicit in the result.
  const counts = {};
  for (const r of [...rankedAll, ...estimatesAll]) if (r.currency) counts[r.currency] = (counts[r.currency] ?? 0) + 1;
  const currency = opts.currency ?? Object.keys(counts).sort((a, b) => counts[b] - counts[a] || str(a, b))[0] ?? null;

  const inCurrency = (r) => r.currency === null || r.currency === currency;
  const ranked = rankedAll.filter(inCurrency).sort(cmpRanked);
  const estimates = estimatesAll.filter(inCurrency).sort(cmpEstimates);
  held.sort(cmpHeld); // held rows have no amount and are shown for every currency, each naming its own currency

  const otherCurrencies = {};
  for (const r of [...rankedAll, ...estimatesAll]) if (r.currency && r.currency !== currency) otherCurrencies[r.currency] = (otherCurrencies[r.currency] ?? 0) + 1;

  // W1: cross-period possible re-posts. Estimate-only observations over the periods' parsed rows or their stored
  // line fingerprints, per client-market. They live in their own list with their own exact BigInt per-currency
  // totals and are never added to ranked, estimates or any money total above. When no currency was chosen (no
  // money finding exists), every re-post is listed, never silently dropped (R1 D7). Ambiguous matches (blank
  // shipment id AND blank item code) carry no figure and are listed apart. Periods that could not be compared
  // are named in repostScan.notCheckable / periodsWithoutRows so a screen can say what was not checked (R1 D2).
  const scan = repostScan(clients);
  const reposts = scan.items.filter((r) => currency === null || r.currency === null || r.currency === currency);
  const repostAmbiguous = scan.ambiguous.filter((r) => currency === null || r.currency === null || r.currency === currency);
  const repostTotalsByCurrency = scan.totalsByCurrency;

  // totals: per currency, per state, over open items only. Integer minor units. Never a cross-currency figure.
  // Fail closed (NS): a sum that crosses the exact range keeps no number: { minor: null, count, unsafe: true }.
  const totalsByCurrency = {};
  const bucket = (cur, k) => ((totalsByCurrency[cur] ??= { claimable: { minor: 0, count: 0 }, needsReview: { minor: 0, count: 0 }, estimate: { minor: 0, count: 0 } })[k]);
  for (const r of rankedAll) {
    if (r.valueMinor == null || !r.currency) continue;
    addToBucket(bucket(r.currency, r.state === 'claimable' ? 'claimable' : 'needsReview'), r.valueMinor);
  }
  for (const r of estimatesAll) {
    if (r.valueMinor == null || !r.currency) continue;
    addToBucket(bucket(r.currency, 'estimate'), r.valueMinor);
  }

  return {
    currency, sortKey: SORT_KEY_TEXT, ranked, estimates, held, decidedCounts, totalsByCurrency, otherCurrencies,
    reposts, repostAmbiguous, repostTotalsByCurrency,
    repostScan: { periodsScanned: scan.periodsScanned, periodsWithoutRows: scan.periodsWithoutRows, nonOrderRows: scan.nonOrderRows, unusableRows: scan.unusableRows, zeroMoneyRows: scan.zeroMoneyRows, sameFileRows: scan.sameFileRows, hashCollisions: scan.hashCollisions, skippedClients: scan.skippedClients, notCheckable: scan.notCheckable, note: scan.note },
    completeness: { findings, ranked: rankedAll.length, estimates: estimatesAll.length, heldFindings: held.filter((h) => h.kind === 'finding').length, decided, prunedPeriods, reposts: scan.items.length, repostAmbiguous: scan.ambiguous.length },
  };
}

// re-exported so callers and tests use one identity function across the office layer
export { findingKey, fingerprint };
