// Claim states (ARCHITECTURE-V2 2.6 and 2.10). The gate owns these fields; the report reads them.
// `claimStateOf` is the one temporary bridge for reports produced before src/gate exists (Wave 1);
// it is deleted when the gate lands. A report that declares schemaVersion >= 2 must carry
// claimState itself, and is never guessed at.
import { missingClaimIds, attachFor, windowConflict } from './claim-checklist.js';

export const CLAIM_STATES = ['claimable', 'needs_review', 'estimate_only', 'unreliable_file', 'unverified_file', 'listing_only'];
export const STATE_TEXT = {
  claimable: 'arithmetic on rows of a file that is complete and adds up',
  needs_review: 'arithmetic on your rows, but a condition needs a person to decide before the figure is used',
  estimate_only: 'an estimate that needs a table you load; never added to claimable totals',
  unreliable_file: 'the file these rows come from does not add up to its own total, so nothing from it is counted',
  unverified_file: 'no readable summary total, so completeness of the file could not be checked',
  listing_only: 'listed for review; no money figure by design',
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

/** Closed reason-code set (2.10). Only codes the report can ground are produced; never a new code. */
export function reasonCodesOf(finding) {
  const f = finding ?? {};
  if (Array.isArray(f.reasons) && f.reasons.length) return f.reasons.map((r) => ({ code: String(r.code), text: String(r.text ?? '') }));
  const out = [];
  if (f.rule === 'D9') out.push({ code: 'NEEDS_TABLE', text: 'The amount depends on a size-tier table you loaded, not on a charge in the file.' });
  if (f.baselineWarning) out.push({ code: 'BASELINE_NEAR_ZERO', text: 'The earlier per-unit fee is near zero, so verify the earlier level before relying on the amount.' });
  if (f.deadline?.windowPassed) out.push({ code: 'WINDOW_PASSED', text: 'The first posted date is older than the claim window you entered.' });
  if (f.confidence === 'listing only') out.push({ code: 'NO_MONEY_BY_DESIGN', text: 'This check lists lines; it does not compute a money figure.' });
  if (f.unreliable) out.push({ code: 'FILE_MISMATCH', text: 'A file these rows come from does not add up to its own total.' });
  if (f.unverified) out.push({ code: 'NO_SUMMARY', text: 'A file these rows come from has no readable summary total.' });
  if (f.confidence === 'limited') out.push({ code: 'LOW_CONFIDENCE', text: 'Few rows support this pattern.' });
  const state = claimStateOf(f);
  if (state === 'claimable' || state === 'needs_review') {
    const missing = missingClaimIds(f);
    if (missing.length) out.push({ code: 'HELD_CLAIM_ID_MISSING', text: `This case cannot be submitted until you have the ${missing.map((m) => m.label).join(', ')}, which a settlement file does not contain. The case says where to get each one.` });
    if (attachFor(f).length) out.push({ code: 'HELD_CLAIM_ATTACH', text: 'This case cannot be submitted until you attach something you must supply yourself, listed under what to attach. The bundle is your own data; it does not show that Amazon made a mistake.' });
    if (windowConflict(f)) out.push({ code: 'HELD_CLAIM_WINDOW_CONFLICT', text: 'This case cannot be dated from the sources: two claim windows disagree. Both are shown with their sources; this tool does not choose between them.' });
  }
  return out;
}
export const reasonText = (reasons) => (reasons ?? []).map((r) => `${r.code}: ${r.text}`).join(' | ');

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
 * The submit axis (ARCHITECTURE-V2 2.13): orthogonal to the claim state and read from the report,
 * never derived from it. `ready` means the case can be submitted; `blocked` means the arithmetic
 * holds but something named in submitBlockers must happen first. Null means the report did not say.
 */
export const SUBMIT_STATES = ['ready', 'blocked'];
export const submitStateOf = (finding) => {
  const v = (finding ?? {}).submitState;
  return v == null ? null : String(v);
};
export const submitBlockersOf = (finding) => {
  const raw = (finding ?? {}).submitBlockers;
  if (!Array.isArray(raw)) return [];
  return raw.map((b) => ({ code: String(b?.code ?? ''), text: String(b?.text ?? '') }));
};
export const submitBlockerCodes = (finding) => submitBlockersOf(finding).map((b) => b.code).filter(Boolean);
