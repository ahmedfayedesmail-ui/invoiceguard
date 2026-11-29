// gate/apply: claim-window deadlines, file-reliability downgrades, sort, totals. Moved verbatim from v1 engine.js (step 1, no behavior change).
import { r2 } from '../engine/shared.js';
import { toMinor, fromMinor } from '../contracts/currency.js';
import { CLAIM_STATES } from '../contracts/errors.js';
export { CLAIM_STATES }; // the one list: src/contracts/errors.js (Integration owns it). The gate keeps no copy.

const STATE = { claim: 'claimable', review: 'needs_review', estimate: 'estimate_only', listing: 'listing_only', advisory: 'advisory' };
/** Reason codes live here and nowhere else. The report, the CSV and the page carry them verbatim. */
const BASE_REASON = {
  D1: { review: ['HELD_LOW_BASELINE', 'The earlier per-unit fee is very small next to the new level, so the earlier level must be checked first.'] },
  D2: { listing: ['LISTING_ONLY', 'An account-wide fee change is listed for you to check against Amazon announcements. It is not a claim.'] },
  D3: { review: ['NEEDS_REVIEW', 'The dimensions comparison needs a person to check the listing and the Fee Preview.'] },
  D4: { estimate: ['ESTIMATE_ONLY', 'This compares charged fees with the Fee Preview expectation. It is an estimate, not arithmetic on your own settlement rows.'] },
  D5: { review: ['HELD_REFERRAL_CATEGORY', 'Referral rate changes cannot be assessed in this version: the fee category is set per ASIN and is not in your settlement file. The Fee Preview report may carry it, but we have not verified the column for your store or matched its names to published categories. Listed for your review, not a claim.'] },
  FR001: { advisory: ['ADVISORY_COST', 'This is a cost shown for your information. It is not something to claim back.'] },
  FR007: { advisory: ['ADVISORY_COST', 'This is a cost shown for your information. It is not something to claim back.'] },
  D7: { listing: ['LISTING_ONLY', 'These lines could not be classified. They are listed so you can look at them.'] },
  D8: { listing: ['LISTING_ONLY', 'Identical lines are listed for you to check. They are not a claim.'] },
  D9: { estimate: ['ESTIMATE_ONLY', 'The tier comparison is an estimate from your dimensions and your rule pack. It is not claimable.'] },
};

/** The only place that sets claimState, claimable, reasons, submitState and submitBlockers. Rules only propose. */
function decide(f) {
  const reasons = [];
  let state = STATE[f.proposal] ?? 'needs_review';
  const base = BASE_REASON[f.rule]?.[f.proposal]; if (base) reasons.push({ code: base[0], text: base[1] });
  if (state === 'claimable' && !(f.money > 0)) { state = 'listing_only'; reasons.push({ code: 'ZERO_AMOUNT', text: `The net amount is ${f.money == null ? 'not a positive number' : f.money.toFixed(2) + ' (zero or negative)'}, so there is nothing to claim.` }); }
  if (f.unreliable) { state = 'unreliable_file'; reasons.push({ code: 'UNRELIABLE_FILE', text: 'A settlement file behind these lines does not add up to its own stated total.' }); }
  else if (f.unverified) { state = 'unverified_file'; reasons.push({ code: 'UNVERIFIED_FILE', text: 'The completeness of a file behind these lines could not be checked.' }); }
  // Signed direction on every finding. netAmount: negative = an amount charged to the seller, positive = a credit to the seller. D7 and D8 send their own (signed sum of the lines).
  // Every other money figure here is an excess FEE CHARGE (fee step, preview gap, surcharge, tier, advisory cost), so it is stated as negative. A finding with no figure states none.
  if (f.netAmount == null) { const v = f.money ?? f.extraMoney; f.netAmount = v != null && v > 0 ? -v : null; }
  f.netDirection = f.netAmount == null ? 'not_stated' : f.netAmount < 0 ? 'charged' : f.netAmount > 0 ? 'credit' : 'zero';
  delete f.proposal;
  // An estimate or a listing never carries a claimable-looking amount: the figure moves to extraMoney, money is null (S-17).
  if ((state === 'estimate_only' || state === 'listing_only' || state === 'advisory') && f.money != null) { f.extraMoney = f.money; f.money = null; }
  f.claimState = state; f.claimable = state === 'claimable'; f.reasons = reasons;
  f.submitState = f.claimable ? 'ready' : 'blocked';
  f.submitBlockers = f.claimable ? [] : [{ code: 'NOT_CLAIMABLE', text: 'This finding is not claimable, so there is nothing to submit.' }];
}

export function applyGate(c) {
  const { input, health, findings, unchecked, badFiles, unverifiedFiles } = c;
  if (input.claimWindow && (Number(input.claimWindow.days) > 3650 || Number(input.claimWindow.days) < 0)) health.dataQuality.push('The claim window you entered is outside 1 to 3650 days, so it was ignored.');
  if (input.claimWindow && Number(input.claimWindow.days) > 0 && Number(input.claimWindow.days) <= 3650 && input.claimWindow.asOf && String(input.claimWindow.source || '').trim()) {
    const asOfRaw = String(input.claimWindow.asOf); const asOfOk = /^\d{4}-\d{2}-\d{2}$/.test(asOfRaw) && asOfRaw >= '2000-01-01' && asOfRaw <= '2100-12-31' && new Date(asOfRaw + 'T00:00:00Z').toISOString().slice(0, 10) === asOfRaw; if (!asOfOk) health.dataQuality.push('The "as of" date for the claim window is not a real calendar day between 2000 and 2100, so the window was ignored.');
    const asOf = asOfOk ? Date.parse(asOfRaw + 'T00:00:00Z') : NaN; for (const f of findings) { if (!f.firstDay || !Number.isFinite(asOf)) continue; const age = (asOf - Date.parse(f.firstDay + 'T00:00:00Z')) / 86400000; f.deadline = { date: new Date(Date.parse(f.firstDay + 'T00:00:00Z') + Number(input.claimWindow.days) * 86400000).toISOString().slice(0, 10), daysLeft: Math.max(0, Math.floor(Number(input.claimWindow.days) - age)), windowPassed: Number(input.claimWindow.days) - age < 0, basis: `${input.claimWindow.days} days from the first posted date, a window you entered (source you gave: ${String(input.claimWindow.source).slice(0, 120)}). This tool does not know Amazon's real window.` }; if (age > Number(input.claimWindow.days)) f.windowNote = `Starts ${Math.floor(age)} days before ${input.claimWindow.asOf}, which is longer than the ${input.claimWindow.days}-day window you entered (source you gave: ${String(input.claimWindow.source).slice(0, 120)}). Part of this may fall outside it.`; }
  }
  { const bad = new Set(badFiles); for (const f of findings) { const fl = new Set([...(f.refs || []).map((r) => r.file), ...(f.refsFiles || [])]); if ([...fl].some((x) => bad.has(x))) { f.unreliable = true; f.claimable = false; f.confidence = 'not reliable: file does not add up'; f.assumptions = [...(f.assumptions || []), 'The settlement file these lines come from does not add up to its own stated total, so rows may be missing or unreadable. Not counted in totals.']; } } }
  // P2-4: without a readable summary total the file's completeness is unchecked, so its findings are shown but never claimable or added to totals
  if (unverifiedFiles.length) { const uv = new Set(unverifiedFiles); for (const f of findings) { if (f.unreliable) continue; const fl = new Set([...(f.refs || []).map((r) => r.file), ...(f.refsFiles || [])]); if (!fl.size || [...fl].some((x) => uv.has(x))) { f.unverified = true; f.claimable = false; f.confidence = 'not claimable: completeness of the file was not checked'; f.assumptions = [...(f.assumptions || []), 'The settlement file has no readable summary total, so the tool could not check that no rows are missing. Not counted in totals.']; } } }
  for (const f of findings) decide(f);
  findings.sort((a, b) => (b.money ?? -1) - (a.money ?? -1) || (a.id < b.id ? -1 : 1));
  // Totals in integer minor units. Currency comes from file data: own-property define, never assignment (S-3).
  const minor = {};
  const bump = (cur, field, v) => { if (!Object.hasOwn(minor, cur)) Object.defineProperty(minor, cur, { value: { ready: 0, blocked: 0, readyN: 0, blockedN: 0, review: 0, reviewN: 0, est: 0, estN: 0 }, enumerable: true, writable: true, configurable: true }); const m = minor[cur]; m[field] += v; m[field + 'N'] += 1; };
  for (const f of findings) {
    if (f.claimState === 'claimable' && f.money) bump(f.currency, f.submitState === 'ready' ? 'ready' : 'blocked', toMinor(f.money, f.currency));
    else if (f.claimState === 'needs_review' && (f.money ?? f.extraMoney)) bump(f.currency, 'review', toMinor(f.money ?? f.extraMoney, f.currency));
    else if (f.claimState === 'estimate_only' && f.extraMoney) bump(f.currency, 'est', toMinor(f.extraMoney, f.currency));
  }
  const totalsByCurrency = {}, byCurrency = {}; const put = (o, k, v) => Object.defineProperty(o, k, { value: v, enumerable: true, writable: true, configurable: true });
  for (const cur of Object.keys(minor)) { const m = minor[cur], all = m.ready + m.blocked;
    const cell = (mi, n) => ({ money: fromMinor(mi, cur), minor: mi, count: n });
    if (m.readyN + m.blockedN > 0) put(totalsByCurrency, cur, fromMinor(all, cur)); // legacy figure: only where something is claimable, never a 0.00 for held-only currencies
    put(byCurrency, cur, { claimable: { ready: cell(m.ready, m.readyN), blocked: cell(m.blocked, m.blockedN), total: cell(all, m.readyN + m.blockedN) }, needsReview: cell(m.review, m.reviewN), estimate: cell(m.est, m.estN) }); }
  return { totalsByCurrency, totals: { byCurrency, note: 'Claimable is ready plus blocked only. needsReview (held) and estimate are separate buckets and are never added into claimable. Amounts are in integer minor units (minor) with a finding count. Blocked money needs a seller action first.' } };
}
