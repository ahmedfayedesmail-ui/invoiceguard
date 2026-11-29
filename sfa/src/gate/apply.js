// gate/apply: claim-window deadlines, file-reliability downgrades, sort, totals. Moved verbatim from v1 engine.js (step 1, no behavior change).
import { r2, pl, vb } from '../engine/shared.js';
import { toMinor, fromMinor } from '../contracts/currency.js';
import { CLAIM_STATES } from '../contracts/errors.js';
export { CLAIM_STATES }; // the one list: src/contracts/errors.js (Integration owns it). The gate keeps no copy.

const STATE = { claim: 'claimable', review: 'needs_review', estimate: 'estimate_only', listing: 'listing_only', advisory: 'advisory' };
/** Reason codes live here and nowhere else. The report, the CSV and the page carry them verbatim. */
const BASE_REASON = {
  D1: { review: ['HELD_LOW_BASELINE', 'The earlier per-unit fee is very small next to the new level, so the earlier level must be checked first.'] },
  D2: { listing: ['LISTING_ONLY', 'An account-wide fee change is listed for you to check against Amazon announcements.'] },
  D3: { review: ['NEEDS_REVIEW', 'The dimensions comparison needs a person to check the listing and the Fee Preview.'] },
  D4: { estimate: ['ESTIMATE_ONLY', 'This compares charged fees with the Fee Preview expectation. It is an estimate, not arithmetic on your own settlement rows.'] },
  D5: { review: ['HELD_REFERRAL_CATEGORY', 'Referral rate changes cannot be assessed in this version: the fee category is set per ASIN and is not in your settlement file. The Fee Preview report may carry it, but we have not verified the column for your store or matched its names to published categories. Listed for your review.'] },
  FR001: { advisory: ['ADVISORY_COST', 'This is a cost shown for your information.'] },
  FR007: { advisory: ['ADVISORY_COST', 'This is a cost shown for your information.'] },
  D7: { listing: ['LISTING_ONLY', 'These lines could not be classified. They are listed so you can look at them.'] },
  D8: { listing: ['LISTING_ONLY', 'Identical lines are listed for you to check.'] },
  D9: { estimate: ['ESTIMATE_ONLY', 'The tier comparison is an estimate from your dimensions and your rule pack.'] },
};

/** Every reason code the gate can put on a finding. One list: a code that is not here cannot be emitted (decide() throws). Consumers derive their sets from this. */
export const GATE_REASON_CODES = Object.freeze(Object.fromEntries(['ADVISORY_COST', 'ESTIMATE_ONLY', 'HELD_CONFIDENCE_UNSPECIFIED', 'HELD_CURRENCY_UNKNOWN', 'HELD_LOW_BASELINE', 'HELD_OVERLAP', 'HELD_PACK_DERIVED', 'HELD_REFERRAL_CATEGORY', 'HELD_UNLINKED_REVERSAL', 'LISTING_ONLY', 'NEEDS_REVIEW', 'UNRELIABLE_FILE', 'UNVERIFIED_FILE', 'ZERO_AMOUNT'].map((c) => [c, c])));
/** Stable codes for the confidence label. The report branches on the code; the label is presentation. */
export const CONFIDENCE_CODES = { 'listing only': 'listing_only', 'estimate-based': 'estimate_based', 'pattern': 'pattern', 'verify baseline first': 'verify_baseline', 'consistent': 'consistent', 'limited': 'limited', 'depends on your numbers': 'own_numbers', 'depends on your inputs': 'own_inputs', 'depends on your numbers and the rule pack': 'own_numbers_and_pack' };
/** The only place that sets claimState, claimable, reasons and totals. Rules only propose. */
function decide(f) {
  const reasons = [];
  let state = STATE[f.proposal] ?? 'needs_review';
  let base = BASE_REASON[f.rule]?.[f.proposal];
  // Two different facts, two messages, never blame wording: the description is outside our list (our gap), or the line type is known and no check covers it yet (a coverage gap).
  if (f.rule === 'D7' && f.listingKind === 'known_line_not_checkable') base = ['LISTING_ONLY', 'This is a fee line type we know, but the line does not carry what the fee checks need (a SKU, a quantity or a date). It is listed with its amount and was not checked.'];
  else if (f.rule === 'D7' && f.listingKind === 'known_not_audited') base = ['LISTING_ONLY', 'This is a line type we know. No check in this version covers it, so it was listed with its amount and not audited.'];
  else if (f.rule === 'D7') base = ['LISTING_ONLY', 'This description is not one of the line types we know. That is a gap in our list. It is listed with its amount so you can look at it.'];
  if (base) reasons.push({ code: base[0], text: base[1] });
  if (f.holds?.length) { if (state === 'claimable' || state === 'needs_review') state = 'needs_review'; reasons.length = 0; for (const h of f.holds) reasons.push({ code: 'NEEDS_REVIEW', text: String(h.text) }); }
  if (state === 'claimable' && !(f.money > 0)) { state = 'listing_only'; reasons.push({ code: 'ZERO_AMOUNT', text: `The net amount is ${f.money == null ? 'not a positive number' : f.money.toFixed(2) + ' (zero or negative)'}, so there is no money figure for this finding.` }); }
  // A figure with no currency is not money anyone can claim. The file had no currency column or a blank one: hold it, keep the figure visible, never print it as "null", never add it to a total.
  if (!/^[A-Z]{3}$/.test(String(f.currency ?? ''))) { f.currency = null; if (state === 'claimable') state = 'needs_review'; if (f.money != null || f.extraMoney != null) reasons.push({ code: 'HELD_CURRENCY_UNKNOWN', text: 'The file has no currency for these lines, so the figure cannot be stated as money in any currency. It is listed for review and is in no total.' }); }
  // 'unspecified' means a rule proposed a finding with a confidence label the gate has no code for. The gate does not guess: it is the least confident code, and a claimable finding that carries it is held for review.
  f.confidenceCode = CONFIDENCE_CODES[f.confidence] ?? 'unspecified';
  if (f.confidenceCode === 'unspecified' && state === 'claimable') { state = 'needs_review'; reasons.push({ code: 'HELD_CONFIDENCE_UNSPECIFIED', text: 'This finding carries no recognised confidence label, so it is held for review.' }); }
  // Money derived from a rate pack of ours is never claimable: the packs are not proven complete against Amazon's own schedule. Whatever a rule proposes, the gate holds it.
  if (f.packId && state === 'claimable') { state = 'needs_review'; reasons.push({ code: 'HELD_PACK_DERIVED', text: 'This figure comes from a rate table of ours, not from your own files, so it is shown for review.' }); }
  if (f.unlinkedReversals && state === 'claimable') { state = 'needs_review'; reasons.push({ code: 'HELD_UNLINKED_REVERSAL', text: `${pl(f.unlinkedReversals.count, 'positive fulfilment fee line', 'positive fulfilment fee lines')} (${f.unlinkedReversals.amount.toFixed(2)} in total) ${vb(f.unlinkedReversals.count, 'has', 'have')} no order-id, so ${vb(f.unlinkedReversals.count, 'it cannot', 'they cannot')} be linked to the charge ${vb(f.unlinkedReversals.count, 'it reverses', 'they reverse')}. If ${vb(f.unlinkedReversals.count, 'it reverses', 'they reverse')} part of this amount, the figure is too high. ${vb(f.unlinkedReversals.count, 'It was', 'They were')} not netted. Check them before you act on this figure.` }); }
  if (f.unreliable) { state = 'unreliable_file'; reasons.push({ code: 'UNRELIABLE_FILE', text: 'A settlement file behind these lines does not add up to its own stated total.' }); }
  else if (f.unverified) { state = 'unverified_file'; reasons.push({ code: 'UNVERIFIED_FILE', text: 'The completeness of a file behind these lines could not be checked.' }); }
  // Signed direction on every finding. netAmount: negative = an amount charged to the seller, positive = a credit to the seller. D7 and D8 send their own (signed sum of the lines).
  // Every other money figure here is an excess FEE CHARGE (fee step, preview gap, surcharge, tier, advisory cost), so it is stated as negative. A finding with no figure states none.
  if (f.netAmount == null) { const v = f.money ?? f.extraMoney; f.netAmount = v != null && v > 0 ? -v : null; }
  f.netDirection = f.netAmount == null ? 'not_stated' : f.netAmount < 0 ? 'charged' : f.netAmount > 0 ? 'credit' : 'zero';
  delete f.proposal;
  // An estimate or a listing never carries a claimable-looking amount: the figure moves to extraMoney, money is null (S-17).
  if ((state === 'estimate_only' || state === 'listing_only' || state === 'advisory') && f.money != null) { f.extraMoney = f.money; f.money = null; }
  for (const r of reasons) if (!GATE_REASON_CODES[r.code]) throw new Error('gate emitted a reason code that is not in GATE_REASON_CODES: ' + String(r.code).slice(0, 40));
  f.claimState = state; f.claimable = state === 'claimable'; f.reasons = reasons;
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
  // One charge line is claimed once. If a claimable finding cites a line that an earlier claimable finding (larger figure first) already cites, it is held for review and its money is not added, so the claimable total cannot count the same line twice.
  { const claimedBy = new Map();
    for (const f of findings) { if (f.claimState !== 'claimable') continue; const keys = (f.refs ?? []).map((r) => r.file + ':' + r.line); const clash = keys.find((k) => claimedBy.has(k));
      if (clash !== undefined) { f.claimState = 'needs_review'; f.claimable = false; f.overlapsWith = claimedBy.get(clash); (f.reasons ??= []).push({ code: 'HELD_OVERLAP', text: 'Another finding already counts one of the lines behind this figure, so this one is held for review and not added again.' }); }
      else for (const k of keys) claimedBy.set(k, f.id); } }
  // Totals in integer minor units. Currency comes from file data: own-property define, never assignment (S-3).
  const minor = {}; let noCurrency = 0;
  const bump = (cur, field, v) => { if (!Object.hasOwn(minor, cur)) Object.defineProperty(minor, cur, { value: { claim: 0, claimN: 0, review: 0, reviewN: 0, est: 0, estN: 0 }, enumerable: true, writable: true, configurable: true }); const m = minor[cur]; m[field] += v; m[field + 'N'] += 1; };
  for (const f of findings) {
    if (f.currency == null) { if (f.money != null || f.extraMoney != null) noCurrency++; continue; } // a figure whose currency is not a three-letter code is held and counted here, never added to any currency
    if (f.claimState === 'claimable' && f.money) bump(f.currency, 'claim', toMinor(f.money, f.currency));
    else if (f.claimState === 'needs_review' && (f.money ?? f.extraMoney)) bump(f.currency, 'review', toMinor(f.money ?? f.extraMoney, f.currency));
    else if (f.claimState === 'estimate_only' && f.extraMoney) bump(f.currency, 'est', toMinor(f.extraMoney, f.currency));
  }
  const totalsByCurrency = {}, byCurrency = {}; const put = (o, k, v) => Object.defineProperty(o, k, { value: v, enumerable: true, writable: true, configurable: true });
  for (const cur of Object.keys(minor)) { const m = minor[cur];
    const cell = (mi, n) => ({ money: fromMinor(mi, cur), minor: mi, count: n });
    if (m.claimN > 0) put(totalsByCurrency, cur, fromMinor(m.claim, cur)); // legacy figure: only where something is claimable, never a 0.00 for held-only currencies
    put(byCurrency, cur, { claimable: cell(m.claim, m.claimN), needsReview: cell(m.review, m.reviewN), estimate: cell(m.est, m.estN) }); }
  return { totalsByCurrency, totals: { byCurrency, heldNoCurrency: { count: noCurrency }, note: 'This figure is money this tool can point to in your own files. Money that needs review, and estimates, are shown separately and are not counted in it. Nothing here is added together across those groups or across currencies.' } };
}
