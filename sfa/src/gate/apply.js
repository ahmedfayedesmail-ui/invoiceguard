// gate/apply: claim-window deadlines, file-reliability downgrades, sort, totals. Moved verbatim from v1 engine.js (step 1, no behavior change).
import { r2, pl, vb } from '../engine/shared.js';
import { toMinor, fromMinor } from '../contracts/currency.js';
import { addToBucket, bucketCell, sumText } from '../report/money.js';
import { CLAIM_STATES } from '../contracts/errors.js';
import { figureFor, normCurrency } from '../report/figure.js';
import { hasVerifiedRoute } from '../report/routes.js';
import { marketCode } from '../engine/market.js';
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
export const GATE_REASON_CODES = Object.freeze(Object.fromEntries(['ADVISORY_COST', 'ESTIMATE_ONLY', 'HELD_CONFIDENCE_UNSPECIFIED', 'HELD_CLAIM_REPORT_MISSING', 'HELD_CLAIM_WINDOW_CONFLICT', 'HELD_NO_ROUTE', 'HELD_CURRENCY_UNKNOWN', 'HELD_MISSING_KEY', 'HELD_LOW_BASELINE', 'HELD_OVERLAP', 'HELD_PACK_DERIVED', 'HELD_REFERRAL_CATEGORY', 'HELD_UNLINKED_REVERSAL', 'LISTING_ONLY', 'NEEDS_REVIEW', 'UNRELIABLE_FILE', 'UNVERIFIED_FILE', 'ZERO_AMOUNT'].map((c) => [c, c])));
/** Stable codes for the confidence label. The report branches on the code; the label is presentation. */
export const CONFIDENCE_CODES = { 'listing only': 'listing_only', 'estimate-based': 'estimate_based', 'pattern': 'pattern', 'verify baseline first': 'verify_baseline', 'consistent': 'consistent', 'limited': 'limited', 'depends on your numbers': 'own_numbers', 'depends on your inputs': 'own_inputs', 'depends on your numbers and the rule pack': 'own_numbers_and_pack', 'held for a person': 'held_for_person' };
/** Why a key the file does not state holds a figure. One row per key: the sentence names the key and what it decides, and the list the gate reads
 * comes from the file record (engine/derive/load.js), so a key added there is held here with no other change. */
const BLANK_KEY_WHY = {
  'settlement id': 'A settlement id decides which lines belong to one settlement, so with a blank settlement id the figure cannot be grouped or claimed.',
  'marketplace': 'The marketplace decides which fee rules apply, so with a blank marketplace the figure cannot be checked against the right rules.',
  'settlement period': 'The settlement period places the money in a month, so with a blank settlement period the figure cannot be placed in any month.',
  'currency': 'The currency is the unit the figure is counted in, so with a blank currency no total can be given for it.',
};
/** The only place that sets claimState, claimable, reasons and totals. Rules only propose. */
function decide(f, ctx = {}) {
  const reasons = [];
  let state = STATE[f.proposal] ?? 'needs_review';
  let base = BASE_REASON[f.rule]?.[f.proposal];
  // Two different facts, two messages, never blame wording: the description is outside our list (our gap), or the line type is known and no check covers it yet (a coverage gap).
  if (f.rule === 'D7' && f.listingKind === 'known_line_not_checkable') base = ['LISTING_ONLY', 'This is a fee line type we know, but the line does not carry what the fee checks need (a SKU, a quantity or a date). It is shown on its own line, no fee check ran on it, and it is in no total.'];
  else if (f.rule === 'D7' && f.listingKind === 'known_not_audited') base = ['LISTING_ONLY', 'This is a line type we know. No check in this version covers it, so it is shown on its own line and it is in no total.'];
  else if (f.rule === 'D7') base = ['LISTING_ONLY', 'This description is not one of the line types we know. That is a gap in our list. It is shown on its own line so you can look at it, and it is in no total.'];
  // A surcharge figure rests on a rate the seller typed. The file shows the surcharge line and the base fee lines, not the rate, so the figure is an estimate and never claimable.
  if (f.rule === 'D6' && f.rateSource != null && state === 'claimable') { state = 'estimate_only'; base = ['ESTIMATE_ONLY', 'The figure uses a rate entered by the seller, not verified. The file shows the surcharge lines and the base fee lines, not the rate.']; }
  if (base) reasons.push({ code: base[0], text: base[1] });
  // Holds proposed by derive stages (e.g. a scheduled fee change whose scope the file cannot show): never claimable, and the stage's own reason replaces the rule's generic one.
  if (f.holds?.length) { if (state === 'claimable' || state === 'needs_review' || (state === 'estimate_only' && f.holds.some((h) => h.dupLines))) state = 'needs_review'; /* a figure that may count repeated lines twice leaves the estimate bucket: fail closed */ reasons.length = 0; for (const h of f.holds) reasons.push({ code: 'NEEDS_REVIEW', text: String(h.text) }); }
  if (state === 'claimable' && !(f.money > 0)) { state = 'listing_only'; reasons.push({ code: 'ZERO_AMOUNT', text: `The net amount is ${f.money == null ? 'not a positive number' : sumText(f.money, f.currency) + ' (zero or negative)'}, so there is no money figure for this finding.` }); }
  // A figure with no currency is not money anyone can claim. The file had no currency column or a blank one: hold it, keep the figure visible, never print it as "null", never add it to a total.
  // ONE owner of the currency decision: normCurrency (figure.js). Three letters in any case fold to upper case once, here, so the gate and figureFor see the same value. A value that is
  // stated but is not three letters (padded, "EURO", "E1") is a different fact from no currency at all, and the sentence says which one it is.
  { const raw = f.currency; const had = f.currency != null && String(f.currency).trim() !== ''; const cur = normCurrency(f.currency);
    if (cur != null) f.currency = cur;
    else { f.currency = null; if (state === 'claimable') state = 'needs_review';
      if (f.money != null || f.extraMoney != null) reasons.push({ code: 'HELD_CURRENCY_UNKNOWN', text: had && /^\s+[A-Za-z]{3}\s*$|^\s*[A-Za-z]{3}\s+$/.test(String(raw)) ? 'The file gives a three-letter currency for these lines with spaces or other blank characters around it, so the figure cannot be stated as money in any currency until the file is corrected. It is listed for review and is in no total.' : had ? 'The file gives a currency for these lines that is not a three-letter code, so the figure cannot be stated as money in any currency. It is listed for review and is in no total.' : 'The file has no currency for these lines, so the figure cannot be stated as money in any currency. It is listed for review and is in no total.' }); } }
  // 'unspecified' means a rule proposed a finding with a confidence label the gate has no code for. The gate does not guess: it is the least confident code, and a claimable finding that carries it is held for review.
  f.confidenceCode = CONFIDENCE_CODES[f.confidence] ?? 'unspecified';
  if (f.confidenceCode === 'unspecified' && state === 'claimable') { state = 'needs_review'; reasons.push({ code: 'HELD_CONFIDENCE_UNSPECIFIED', text: 'This finding carries no recognised confidence label, so it is held for review.' }); }
  // Money derived from a rate pack of ours is never claimable: the packs are not proven complete against Amazon's own schedule. Whatever a rule proposes, the gate holds it.
  // A claim that still needs something this run does not hold is not claimable: the figure stays on the finding,
  // the state reads needs_review, and the hold sentence is the reason. The hold itself is decided in engine/derive/claim-holds.js.
  if (f.claimHold?.length && state === 'claimable') { state = 'needs_review'; for (const h of f.claimHold) reasons.push({ code: h.code, text: h.text }); }
  // The Fee Preview is a current snapshot with no period. When it already expects the level the file shows after the step, it cannot back a claim that the step was wrong.
  if (f.previewAgrees != null && state === 'claimable') { state = 'needs_review'; reasons.push({ code: 'NEEDS_REVIEW', text: `Your Fee Preview (a current snapshot, with no period) expects ${sumText(f.previewAgrees, f.currency)} per unit, about the level charged after the change, so it does not back a claim about the change. Check Amazon's fee change notices for this period first.` }); }
  if (f.previewUnreadable && state === 'claimable') { state = 'needs_review'; reasons.push({ code: 'NEEDS_REVIEW', text: f.previewUnreadable === 'column' ? 'Your Fee Preview has no expected fee column, so it shows the measurements but not what Amazon expects to charge. We cannot tell whether it already expects the level charged after the change. Use a Fee Preview with the expected fee column.' : 'We could not read the expected fee in your Fee Preview for this item, so we cannot tell whether it already expects the level charged after the change. Fix that cell and run again.' }); }
  if (f.packId && state === 'claimable') { state = 'needs_review'; reasons.push({ code: 'HELD_PACK_DERIVED', text: 'This figure comes from a rate table of ours, not from your own files, so it is shown for review.' }); }
  if (f.unlinkedReversals && state === 'claimable') { state = 'needs_review'; reasons.push({ code: 'HELD_UNLINKED_REVERSAL', text: `${pl(f.unlinkedReversals.count, 'positive fulfilment fee line', 'positive fulfilment fee lines')} (${sumText(f.unlinkedReversals.amount, f.currency)} in total) ${vb(f.unlinkedReversals.count, 'has', 'have')} no order-id, so ${vb(f.unlinkedReversals.count, 'it cannot', 'they cannot')} be linked to the charge ${vb(f.unlinkedReversals.count, 'it reverses', 'they reverse')}. If ${vb(f.unlinkedReversals.count, 'it reverses', 'they reverse')} part of this amount, the figure is too high. ${vb(f.unlinkedReversals.count, 'It was', 'They were')} not netted. Check them before you act on this figure.` }); }
  // No documented, usable filing route verified for this store (routes.js): the amount is arithmetic on the rows, not a claim anyone can file. The reason is kept as hold data.
  if (state === 'claimable' && !hasVerifiedRoute(marketCode(f.marketplace))) { const mk = marketCode(f.marketplace); const h = { code: 'HELD_NO_ROUTE', text: (mk ? `No documented filing route is verified for this store (${mk}) yet` : 'We could not read which Amazon store this file is from, so no documented filing route is verified for it') + ', so this stays in needs review. The amount is arithmetic on your own rows, not a claim you can file.' }; f.claimHold = [...(Array.isArray(f.claimHold) ? f.claimHold : []), h]; state = 'needs_review'; reasons.push({ code: h.code, text: h.text }); }
  // A file reason outranks a confidence hold: once the figure is held because its file cannot back it, a reason about its confidence label is
  // stale and must not be shown beside it (red team pass 2, BREAK 2). The file hold is the reason a person can act on.
  if (f.unreliable) { state = 'unreliable_file'; for (let i = reasons.length - 1; i >= 0; i -= 1) if (reasons[i].code === 'HELD_CONFIDENCE_UNSPECIFIED') reasons.splice(i, 1); reasons.push({ code: 'UNRELIABLE_FILE', text: 'A settlement file behind these lines does not add up to its own stated total.' }); }
  else if (f.unverified) { state = 'unverified_file'; for (let i = reasons.length - 1; i >= 0; i -= 1) if (reasons[i].code === 'HELD_CONFIDENCE_UNSPECIFIED') reasons.splice(i, 1); reasons.push({ code: 'UNVERIFIED_FILE', text: 'The completeness of a file behind these lines could not be checked.' }); }
  // BLANK KEYS: a figure that rests on lines whose settlement id, marketplace, period or currency the file does not state is HELD. It keeps its
  // amount so a person can see it, it is claimable in no reading, it is in no total (held_missing_key is in no bucket), and the sentence names the
  // key and what that key decides. It is not a contradiction with another file and it is not a review: the file simply does not say.
  { const files = [...new Set([...(f.refs ?? []).map((r) => r.file), ...(f.refsFiles ?? [])])];
    const blank = [...new Set([...(f.refs ?? []).flatMap((r) => ctx.blankByRow?.get(r.file + ':' + r.line) ?? []), ...files.flatMap((i) => ctx.blankByFile?.get(i) ?? [])])].filter((k) => BLANK_KEY_WHY[k]);
    // A person's confirmation of a file set is about completeness, and a blank marketplace or period is exactly the unknown a confirmation is allowed to
    // stand in front of: it is not a contradiction and it does not hold the figure by itself. A blank currency is different in kind - no total can be
    // stated in an unknown unit - so it holds even on a confirmed set. Everything else holds whatever else is true of the file.
    const holding = f.confirmedSet ? blank.filter((k) => k === 'currency') : blank;
    if (holding.length) {
      f.blankKeys = holding;
      reasons.push({ code: 'HELD_MISSING_KEY', text: `This figure rests on lines whose ${holding.join(' and ')} the file leaves blank, so it is held and it is in no total. ${holding.map((k) => BLANK_KEY_WHY[k]).join(' ')}` });
      if (state !== 'unreliable_file' && state !== 'unverified_file') state = 'held_missing_key';
    } else if (blank.length) { f.blankKeys = blank; f.assumptions = [...(f.assumptions ?? []), `One file of this confirmed set does not state its ${blank.join(' and ')}. That value is not known; the confirmation covers whether these files are all of the settlement, not what the file does not say.`]; } }
  // Signed direction on every finding. netAmount: negative = an amount charged to the seller, positive = a credit to the seller. D7 and D8 send their own (signed sum of the lines).
  // Every other money figure here is an excess FEE CHARGE (fee step, preview gap, surcharge, tier, advisory cost), so it is stated as negative. A finding with no figure states none.
  if (f.netAmount == null) { const v = f.money ?? f.extraMoney; f.netAmount = v != null && v > 0 ? -v : null; }
  f.netDirection = f.netAmount == null ? 'not_stated' : f.netAmount < 0 ? 'charged' : f.netAmount > 0 ? 'credit' : 'zero';
  delete f.proposal;
  // An estimate or a listing never carries a claimable-looking amount: the figure moves to extraMoney, money is null (S-17).
  // Two different numbers in money and extraMoney are NOT reconciled by this move: the record is left as it is, with both fields, so figureFor refuses it and the
  // totals below name it as refused (parent ruling 12:15 and red-team item 1). Equal values move as before.
  if ((state === 'estimate_only' || state === 'listing_only' || state === 'advisory') && f.money != null && !(f.extraMoney != null && f.extraMoney !== f.money)) { f.extraMoney = f.money; f.money = null; }
  for (const r of reasons) if (!GATE_REASON_CODES[r.code]) throw new Error('gate emitted a reason code that is not in GATE_REASON_CODES: ' + String(r.code).slice(0, 40));
  f.claimState = state; f.claimable = state === 'claimable'; f.reasons = reasons;
}

export function applyGate(c) {
  const { input, health, findings, unchecked, badFiles, unverifiedFiles } = c;
  // claim windows (per claim type and marketplace) are resolved before the gate by src/engine/derive/windows.js
  { const bad = new Set(badFiles); for (const f of findings) { const fl = new Set([...(f.refs || []).map((r) => r.file), ...(f.refsFiles || [])]); if ([...fl].some((x) => bad.has(x))) { f.unreliable = true; f.claimable = false; f.confidence = 'not reliable: file does not add up'; f.assumptions = [...(f.assumptions || []), 'The settlement file these lines come from does not add up to its own stated total, so rows may be missing or unreadable. Not counted in totals.']; } } }
  // P2-4: without a readable summary total the file's completeness is unchecked, so its findings are shown but never claimable or added to totals
  // DECISION 6: a part of a settlement that more than one file carries is held for its own reason. The file does state a total; what
  // cannot be checked is that the files are the whole settlement. The sentence a person reads has to say that, not that a total is missing.
  if (unverifiedFiles.length) { const uv = new Set(unverifiedFiles); const sh = c.unverifiedSplit instanceof Set ? c.unverifiedSplit : new Set();
    for (const f of findings) { if (f.unreliable) continue; const fl = new Set([...(f.refs || []).map((r) => r.file), ...(f.refsFiles || [])]); if (!fl.size || [...fl].some((x) => uv.has(x))) {
      const split = [...fl].some((x) => sh.has(x));
      f.unverified = true; f.splitHeld = split; f.claimable = false; f.confidence = 'not claimable: completeness of the file was not checked';
      f.assumptions = [...(f.assumptions || []), split
        ? 'More than one file carries part of this settlement, and nothing in the files says they are all of it. So the tool cannot check that no rows are missing, and these figures are held as unverified. Not counted in totals.'
        : 'The settlement file has no readable summary total, so the tool could not check that no rows are missing. Not counted in totals.']; } } }
  // DECISION 6, the other half: a set of files a person confirmed carries the person's words, not the tool's. The sentence says what the tool could not
  // check and who confirmed it, and on what date, so a figure built on a confirmation can never read as a figure the tool verified.
  if (Array.isArray(c.splitConfirmed) && c.splitConfirmed.length) {
    for (const f of findings) {
      if (f.unreliable || f.unverified) continue;
      const fl = [...new Set([...(f.refs || []).map((r) => r.file), ...(f.refsFiles || [])])];
      const hit = c.splitConfirmed.find((x) => fl.includes(x.file));
      if (!hit) continue;
      f.confirmedSet = { settlementId: hit.settlementId, by: hit.by, at: hit.at };
      f.assumptions = [...(f.assumptions || []), `The tool could not check that these files are the whole settlement; ${hit.by || 'a person'} confirmed on ${String(hit.at || '').slice(0, 10)} that they are. That is a person's confirmation, not a check the tool made.`];
    }
  }
  // A blank key is read from the lines a figure cites, not from the whole file: one unreadable currency cell on a line a figure never uses must not hold
  // that figure. Keys that belong to the file as a whole (the settlement period) come from the file record. One list, read in one place.
  const blankByRow = new Map();
  // A value a figure needs is taken from the settlement as a whole: a line that leaves the marketplace blank is not blank when another file of the same
  // settlement states it. Only a value no part states is unstated, and that is what holds the figure.
  const supplyOf = (id) => c.settlementSupply?.get?.(String(id ?? '')) ?? new Set();
  for (const x of c.all ?? []) { const keys = []; const S = supplyOf(x.settlementId);
    if (!String(x.settlementId ?? '').trim()) keys.push('settlement id');
    if (!String(x.marketplace ?? '').trim() && !S.has('marketplace')) keys.push('marketplace');
    if (!String(x.currency ?? '').trim() && !S.has('currency')) keys.push('currency');
    if (keys.length) blankByRow.set(x.file + ':' + x.line, keys); }
  const blankByFile = new Map((health.files ?? []).map((h) => [h.file, h.blankKeys ?? []]));
  for (const f of findings) decide(f, { blankByRow, blankByFile });
  findings.sort((a, b) => (b.money ?? -1) - (a.money ?? -1) || (a.id < b.id ? -1 : 1));
  // One charge line is claimed once. If a claimable finding cites a line that an earlier claimable finding (larger figure first) already cites, it is held for review and its money is not added, so the claimable total cannot count the same line twice.
  { const claimedBy = new Map();
    for (const f of findings) { if (f.claimState !== 'claimable') continue; const keys = (f.refs ?? []).map((r) => r.file + ':' + r.line); const clash = keys.find((k) => claimedBy.has(k));
      if (clash !== undefined) { f.claimState = 'needs_review'; f.claimable = false; f.overlapsWith = claimedBy.get(clash); (f.reasons ??= []).push({ code: 'HELD_OVERLAP', text: 'Another finding already counts one of the lines behind this figure, so this one is held for review and not added again.' }); }
      else for (const k of keys) claimedBy.set(k, f.id); } }
  // Totals in integer minor units. Currency comes from file data: own-property define, never assignment (S-3).
  // Fail closed (NS): a figure too large to hold exactly, or a sum that crosses the safe range, leaves the bucket
  // with no number ({ minor: null, count, unsafe: true }) instead of a silently rounded one. The finding is still counted.
  const minor = {}; let noCurrency = 0;
  const fresh = () => ({ claim: { minor: 0, count: 0 }, review: { minor: 0, count: 0 }, est: { minor: 0, count: 0 } });
  const bump = (cur, field, v) => { if (!Object.hasOwn(minor, cur)) Object.defineProperty(minor, cur, { value: fresh(), enumerable: true, writable: true, configurable: true }); addToBucket(minor[cur][field], v); };
  // The gate's totals read figureFor, the one place that decides what a finding's figure is (so totals.js and this answer the same question). A refused figure makes
  // its currency's bucket unavailable (unsafe, minor null) and is still counted; it is never skipped and never turned into a number.
  const BUCKET = { claimable: 'claim', needs_review: 'review', estimate_only: 'est' };
  for (const f of findings) {
    const field = BUCKET[f.claimState]; const fg = figureFor(f, f.claimState);
    if (fg.status === 'none') continue;
    if (fg.status === 'refused') { const rc = normCurrency(f.currency); if (rc == null) noCurrency++; else if (field) bump(rc, field, NaN); continue; }
    if (fg.currency == null) { noCurrency++; continue; } // a figure whose currency is not stated is held and counted here, never added to any currency
    if (field && fg.minor != null) bump(fg.currency, field, fg.minor); // a zero figure is a figure and is counted; only an unknown one (null) is not
  }
  const totalsByCurrency = {}, byCurrency = {}; const put = (o, k, v) => Object.defineProperty(o, k, { value: v, enumerable: true, writable: true, configurable: true });
  for (const cur of Object.keys(minor)) { const m = minor[cur];
    const cell = (b) => bucketCell(b.unsafe ? null : b.minor, b.count, cur);
    if (m.claim.count > 0) put(totalsByCurrency, cur, m.claim.unsafe ? null : fromMinor(m.claim.minor, cur)); // legacy figure: only where something is claimable, never a 0.00 for held-only currencies; null when the sum cannot be held exactly
    put(byCurrency, cur, { claimable: cell(m.claim), needsReview: cell(m.review), estimate: cell(m.est) }); }
  return { totalsByCurrency, totals: { byCurrency, heldNoCurrency: { count: noCurrency }, note: 'This figure is money this tool can point to in your own files. Money that needs review, and estimates, are shown separately and are not counted in it. Nothing here is added together across those groups or across currencies.' } };
}
