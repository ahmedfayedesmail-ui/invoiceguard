import { formatMinor } from './money.js';
// Claim states (ARCHITECTURE-V2 2.6 and 2.10). The gate owns these fields; the report reads them.
// `claimStateOf` is the one temporary bridge for reports produced before src/gate exists (Wave 1);
// it is deleted when the gate lands. A report that declares schemaVersion >= 2 must carry
// claimState itself, and is never guessed at.
import { claimHoldReasons, claimChecklist } from './claim-checklist.js';

export const CLAIM_STATES = ['claimable', 'needs_review', 'held_missing_key', 'estimate_only', 'unreliable_file', 'unverified_file', 'listing_only', 'advisory'];
export const STATE_TEXT = {
  claimable: 'arithmetic on rows of a file that is complete and adds up',
  needs_review: 'arithmetic on your rows, but a condition needs a person to decide before the figure is used',
  held_missing_key: 'the file does not state a key these lines need, so the figure is shown and held, and it is in no total',
  estimate_only: 'an estimate that needs a table you load; never added to the money we can point to in your files',
  unreliable_file: 'the file these rows come from does not add up to its own total, so nothing from it is counted',
  unverified_file: 'completeness of the file these rows come from could not be checked, so nothing from it is counted',
  listing_only: 'listed for review; no money figure by design',
  advisory: 'a cost observation, not money to recover; shown as cost and never counted in any total',
};
// The plain words for each state, for a sentence a person reads. The state name itself is an internal token: it belongs in a column a program
// reads (the CSV's claim_state, a data attribute), never in prose a client sees.
export const STATE_WORD = {
  claimable: 'money you can point to in your own files',
  needs_review: 'a person needs to decide before this figure is used',
  held_missing_key: 'held: the file does not state a key these lines need',
  estimate_only: 'an estimate, never added to the money you can point to',
  unreliable_file: 'not counted: the file does not add up to its own total',
  unverified_file: 'not counted: we could not check that the file is complete',
  listing_only: 'listed for review, with no money figure',
  advisory: 'a cost observation, not money to recover',
};
export const IN_TOTALS = new Set(['claimable', 'needs_review', 'estimate_only']);

export function isClaimState(s) { return CLAIM_STATES.includes(String(s)); }

export function claimStateOf(finding) {
  const f = finding ?? {};
  if (f.claimState != null) return String(f.claimState);
  if (f.unreliable) return 'unreliable_file';
  if (f.unverified) return 'unverified_file';
  if (f.evidenceClass === 'estimate' || f.rule === 'D9') return 'estimate_only';
  if (f.claimable === true) return 'claimable';
  if (f.money == null && f.extraMoney == null) return 'listing_only';
  return 'needs_review';
}

/** What this report knows must happen before a claim can be filed. Only for a finding that could be claimed. */
export function claimHoldsOf(finding) {
  const f = finding ?? {};
  // The gate owns the hold decision and puts its reasons on the finding (engine/derive/claim-holds.js), because it is the only place that
  // knows which reports this run actually holds. A report that carries the gate's own holds is read from there, never recomputed: a
  // finding whose required report was loaded must not be told again that the report is missing.
  if (Array.isArray(f.claimHold)) return f.claimHold;
  const out = [];
  const state = claimStateOf(f);
  if (state === 'claimable' || state === 'needs_review') {
    // Reports written before the gate carried holds (Wave 1) are still read: the checklist says what the claim needs, and with no
    // statement of what was loaded the hold stands. No identifier is ever asked for: no D1 to D9 finding needs the seller to obtain an ID.
    out.push(...claimHoldReasons(f, {}));
  }
  return out;
}

const KNOWN_CONFIDENCE_CODES = new Set(['listing_only', 'estimate_based', 'pattern', 'own_numbers', 'own_inputs', 'own_numbers_and_pack', 'held_for_person', 'limited', 'consistent', 'verify_baseline', 'unspecified']);

/** Closed reason-code set (2.10). Only codes the report can ground are produced; never a new code. */
export function reasonCodesOf(finding) {
  const f = finding ?? {};
  if (Array.isArray(f.reasons) && f.reasons.length) {
    const given = f.reasons.map((r) => normaliseReason(r, f));
    // The report's own holds are added to what the gate sent, never instead of it.
    return [...given, ...claimHoldsOf(f).filter((h) => !given.some((g) => g.code === h.code))];
  }
  const out = [];
  if (f.rule === 'D9') out.push({ code: 'NEEDS_TABLE', text: 'The amount depends on a size-tier table you loaded, not on a charge in the file.' });
  if (f.baselineWarning) out.push({ code: 'BASELINE_NEAR_ZERO', text: 'The earlier per-unit fee is near zero, so verify the earlier level before relying on the amount.' });
  if (f.deadline?.windowPassed) out.push({ code: 'WINDOW_PASSED', text: 'The first posted date is older than the claim window you entered.' });
  // A listing-only check that does show an amount in question is not a "no money" case: printing both says two opposite things.
  const hasFigure = (typeof f.money === 'number' && Number.isFinite(f.money)) || (typeof f.extraMoney === 'number' && Number.isFinite(f.extraMoney));
  if ((f.claimState === 'listing_only' || f.confidenceCode === 'listing_only') && !hasFigure) out.push({ code: 'NO_MONEY_BY_DESIGN', text: 'This check lists lines; it does not compute a money figure.' });
  if (f.unreliable) out.push({ code: 'FILE_MISMATCH', text: 'A file these rows come from does not add up to its own total.' });
  if (f.unverified) out.push({ code: 'NO_SUMMARY', text: 'A file these rows come from has no readable summary total.' });
  // An unknown or missing confidence code reads as the least confident, never as the most.
  if (f.confidenceCode === 'limited') out.push({ code: 'LOW_CONFIDENCE', text: 'Few rows support this pattern.' });
  else if (!KNOWN_CONFIDENCE_CODES.has(f.confidenceCode) || f.confidenceCode === 'unspecified') out.push({ code: 'LOW_CONFIDENCE', text: 'The engine did not state how sure this check is, so it is treated as the least sure.' });
  out.push(...claimHoldsOf(f));
  return out;
}
export const reasonText = (reasons) => (reasons ?? []).map(reasonLine).join(' | ');

/**
 * A reason from the gate: { code, text?, beforeMinor?, afterMinor?, currency? } (docs/ws/d/REASONS-CONTRACT.md).
 * Nothing the gate sends is dropped. A code this report has no words for is shown with an honest generic
 * sentence and the raw code, never silence. A reason that moved a figure carries both ends of the move, in
 * integer minor units of the finding's currency, and both are printed.
 */
// The gate owns its reason codes (GATE_REASON_CODES in src/gate/apply.js); this report keeps no copy of them. The codes below are only the ones this
// report adds itself. A code in neither list is "unrecognised": it is shown with its code and a plain sentence, never blank and never a safe default.
import * as GATE from '../gate/apply.js';
const OWN_REASON_CODES = ['NEEDS_TABLE', 'BASELINE_NEAR_ZERO', 'WINDOW_PASSED', 'NO_MONEY_BY_DESIGN', 'FILE_MISMATCH', 'NO_SUMMARY', 'LOW_CONFIDENCE', 'HELD_CLAIM_REPORT_MISSING', 'HELD_CLAIM_ATTACH', 'HELD_CLAIM_WINDOW_CONFLICT'];
const gateCodes = () => { const g = GATE.GATE_REASON_CODES; return Array.isArray(g) ? g : g && typeof g === 'object' ? (g instanceof Set ? [...g] : Object.keys(g)) : []; };
export const KNOWN_REASON_CODES = new Set([...OWN_REASON_CODES, ...gateCodes()]);
export const NO_WORDING_TEXT = 'The audit named this reason but sent no words for it. Do not rely on the figure until you know what it means; the code is shown so you can ask.';
export const UNKNOWN_REASON_TEXT = 'The audit gave a reason this report has no wording for. Do not rely on the figure until you know what it means; the code is shown so you can ask.';
const intOrNull = (v) => (Number.isInteger(v) ? v : (typeof v === 'string' && /^-?\d+$/.test(v) ? Number(v) : null));
export function normaliseReason(r, finding = {}) {
  const x = r && typeof r === 'object' ? r : { code: r };
  const code = String(x.code ?? '').trim() || 'UNSPECIFIED_REASON';
  const given = String(x.text ?? '').trim();
  const known = KNOWN_REASON_CODES.has(code);
  const out = { code, text: given || (known ? NO_WORDING_TEXT : UNKNOWN_REASON_TEXT), known };
  const before = intOrNull(x.beforeMinor); const after = intOrNull(x.afterMinor);
  if (before != null || after != null) { out.beforeMinor = before; out.afterMinor = after; out.currency = String(x.currency ?? finding.currency ?? ''); }
  return out;
}
export function reasonAmountText(r) {
  if (r?.beforeMinor == null && r?.afterMinor == null) return '';
  const cur = r.currency || '';
  const f = (m) => `${formatMinor(m, cur)} ${cur}`.trim();
  if (r.beforeMinor != null && r.afterMinor != null) return ` (changed the amount from ${f(r.beforeMinor)} to ${f(r.afterMinor)})`;
  return ` (changed the amount; only ${r.beforeMinor != null ? `the amount before, ${f(r.beforeMinor)}` : `the amount after, ${f(r.afterMinor)}`}, was given: the other end is missing, so check the arithmetic)`;
}
// A held code is an internal name: the line starts "Held:" and carries the reason's own sentence, never the code (see HELD_UNTIL).
export const reasonLine = (r) => `${r.code}: ${r.text}${reasonAmountText(r)}`.replace(': (', ' (');
// Seller prose (the case text and the next step) never prints a held code: that line starts "Held:" and carries the reason's own sentence.
// A reason with no words of its own keeps its code, because its sentence says the code is shown so the seller can ask. Data files (findings.csv, report.json) keep every code.
export const reasonLinePlain = (r) => (String(r.code).startsWith('HELD_') && r.text !== NO_WORDING_TEXT && r.text !== UNKNOWN_REASON_TEXT ? reasonLine({ ...r, code: 'Held' }) : reasonLine(r));
export const reasonTextPlain = (reasons) => (reasons ?? []).map(reasonLinePlain).join(' | ');

/**
 * Claim language ("Calculated difference") is only for a finding that could actually become a claim.
 * D2 (an account-level fee-schedule question), D3 (a measurement question), D7 (a line
 * classification question) and D9 (a size-tier estimate) are questions or estimates, never a claim
 * amount, whatever the arithmetic says (QA B6).
 */
export const CLAIM_LANGUAGE_RULES = new Set(['D1', 'D4', 'D5', 'D6', 'D8']);
export const claimLanguageAllowed = (finding, state) =>
  (state ?? claimStateOf(finding)) === 'claimable' && CLAIM_LANGUAGE_RULES.has(String((finding ?? {}).rule ?? ''));

/**
 * The filing axis is this report's own fact: can the seller file this finding, from what the report knows. It is not the
 * engine's claimability (claimState / claimable). `ready` is a claimable finding with a stated claim route and nothing held.
 * `held` is claimable with a stated route, and something named in filingBlockers is missing. `no_route_stated` is claimable
 * money where no documented way to claim it was found. `past_window` is claimable money whose window the seller entered has passed by
 * the calendar of the report's generatedAt: it is never counted as ready. `not_claimable` is everything the engine did not mark claimable.
 * Null means the finding has not been through the export view.
 */
export const FILING_STATES = ['ready', 'held', 'no_route_stated', 'past_window', 'not_claimable'];
export const filingStateOf = (finding) => {
  const v = (finding ?? {}).filingState;
  return v == null ? null : String(v);
};
export const filingBlockersOf = (finding) => {
  const raw = (finding ?? {}).filingBlockers;
  if (!Array.isArray(raw)) return [];
  return raw.map((b) => ({ code: String(b?.code ?? ''), text: String(b?.text ?? '') }));
};
export const filingBlockerCodes = (finding) => filingBlockersOf(finding).map((b) => b.code).filter(Boolean);
/**
 * What a held finding waits for, in words. A held code is an internal name and never reaches the seller. Each known code has its own
 * sentence; a code with no sentence here (the gate can add one later) falls back to a generic one, never to the code itself.
 */
export const HELD_UNTIL = {
  HELD_CLAIM_REPORT_MISSING: 'you add the claim report',
  HELD_NO_ROUTE: 'a documented filing route is verified for this store',
  HELD_CLAIM_ATTACH: 'you attach what the claim needs',
  HELD_CLAIM_WINDOW_CONFLICT: 'the two claim windows that disagree are settled',
  HELD_OVERLAP: 'the overlapping lines are checked',
  HELD_REPORT_DATE_UNREADABLE: 'the report carries a readable build date, so the window you entered can be checked',
  HELD_CURRENCY_UNKNOWN: 'the file states a currency for these lines',
  HELD_MISSING_KEY: 'the file states the settlement id, marketplace, period or currency that these lines leave blank',
  HELD_CONFIDENCE_UNSPECIFIED: 'the audit states how sure it is of this finding',
  HELD_UNLINKED_REVERSAL: 'the positive fee lines are matched to the charges they reverse',
  HELD_PACK_DERIVED: 'the figure is backed by your own files',
  HELD_REFERRAL_CATEGORY: 'the fee category of your listings is known',
  HELD_LOW_BASELINE: 'the earlier fee level is verified',
};
export const HELD_UNTIL_GENERIC = 'the hold named on each finding is cleared';
export const heldUntilText = (codes) => {
  const list = [...new Set((codes ?? []).map((c) => (Object.hasOwn(HELD_UNTIL, c) ? HELD_UNTIL[c] : HELD_UNTIL_GENERIC)))];
  return list.length ? list.join(' and ') : 'the named hold is cleared';
};

/**
 * Which way the money went, in words, so a credit and a charge are never both printed as a bare positive figure.
 * Read from the engine's own signed `netAmount` when it sends one (D7). Without it, only the rules whose figure is by
 * definition a charge say so (an overcharge or a duplicate charge). Anything else says nothing rather than guess.
 */
export function directionOf(f) {
  // The engine states it (netDirection, with the signed netAmount). Use that first; 'zero' and 'not_stated' say nothing, and no guess is made.
  const nd = f?.netDirection;
  if (nd === 'charged') return 'charged';
  if (nd === 'credit' || nd === 'credited') return 'credited';
  if (nd === 'zero' || nd === 'not_stated') return null;
  const n = f?.netAmount;
  if (typeof n === 'number' && Number.isFinite(n) && n !== 0) return n < 0 ? 'charged' : 'credited';
  if (['D1', 'D4', 'D5', 'D8'].includes(f?.rule) && typeof f?.money === 'number' && f.money > 0) return 'charged';
  return null;
}

/**
 * The direction in words, and what the lines in the file add up to, without a minus sign: a sign in a sentence reads as a loss
 * when it is a charge. One function for report.md and the case text.
 */
export function directionClause(f, fmt) {
  const d = directionOf(f);
  if (!d) return '';
  const n = f?.netAmount;
  const word = d === 'charged' ? 'an amount charged to you' : 'an amount credited to you';
  if ((f?.holds ?? []).some((h) => h.dupLines || h.nearDupLines)) return word; // a held-duplicate finding prints no second figure: the sum of its lines is the same unverified amount, and the label sits on the first
  if (typeof n !== 'number' || !Number.isFinite(n) || n === 0) return word;
  return `${word}; in your file these lines add up to ${d === 'charged' ? 'charges' : 'credits'} of ${fmt(Math.abs(n))} in total`;
}
