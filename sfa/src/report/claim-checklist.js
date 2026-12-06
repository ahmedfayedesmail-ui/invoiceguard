// Claim checklists (docs/research/claim-submission-requirements.md and
// docs/research/data/claim-checklists.json, branch feat/sfa-v2-rules). A claim is opened per charge,
// so everything here is written for one self-contained case: the exact route Amazon's own help names,
// the identifiers the form asks for, the evidence the seller must supply themselves, the stated
// rejection reasons, and the source of every statement.
//
// The researched checklist is DATA (claim-data.js, kept identical to the JSON by a test). A caller can
// override it with opts.checklists. When no checklist matches, the case says so instead of inventing a
// requirement.
import { clean } from './text.js';
import { CLAIM_CHECKLISTS, CLAIM_CHECKLISTS_ACCESSED_ON, WINDOW_STATUS_VALUES, WINDOW_STATUS_SETTLED } from './claim-data.js';
import { marketCode } from './marketplace.js';
import { hasVerifiedRoute } from './routes.js';
import { euLayer, EU_STORES, surchargeLines } from './eu.js';
import { EU_FORM_PACKS, FORM_PACK, FORM_PACK_ID, FORM_RULES, FORM_ACCESSED_ON, NOT_STATED } from './claim-form.js';
import { ruleWords } from '../engine/derive/coverage.js';

/**
 * Which researched checklist governs an engine rule, for the marketplace it was researched in.
 * A rule maps to a pack only when the pack is about what the rule found. A fee step, an account-level
 * pattern, a Fee Preview comparison, a surcharge, an unclassified line or a repeated line is NOT a
 * "wrong weight or dimensions" claim, so those rules map to nothing and the case says no researched
 * checklist covers it. Packs are US documents: see PACK_MARKETS.
 */
export const RULE_TO_CHECKLIST = {
  // D1 is mapped for the US only (see findChecklist): R found no EU claim path for a unit fee step.
  D1: 'us-fba-fee-weight-dimensions',
  D3: 'us-fba-fee-weight-dimensions',
  D5: 'us-referral-fee-overcharge',
  D9: 'us-fba-fee-weight-dimensions',
};

/** The marketplace each researched pack was sourced from (R: docs/research/claim-applicability.md). */
export const PACK_MARKETS = {
  'us-fba-fee-weight-dimensions': 'US',
  'us-fba-warehouse-lost-damaged': 'US',
  'us-fba-customer-return-not-received': 'US',
  'us-referral-fee-overcharge': 'US',
  'us-inbound-shipment-discrepancy': 'US',
  'us-removal-order-discrepancy': 'US',
  'us-safet-seller-fulfilled': 'US',
  // The weight and dimensions form pack is this report's own pack (claim-form.js), read from the Amazon.com help page (sellercentral.amazon.com, locale en-US).
  [FORM_PACK_ID]: 'US',
};

const REIMBURSED_CHECK = 'Before sending: check Seller Central > Payments > Reimbursements for the same order, shipment or SKU in the same period. If Amazon already reimbursed it, say so in the case instead of claiming twice.';

/**
 * R's `windowStatus` is the one owner of whether a window is settled (agreed or single_source). Nothing here reads the window
 * text. A status that is missing or not in R's list is treated as unassessed: never as safe.
 */
// A window read from a search excerpt of an undated page, with no quoted sentence. Known, never settled, and not a hold: only a visible line.
export const EXCERPT_STATUS = 'excerpt_unquoted';
export const windowStatusOf = (checklist) => (WINDOW_STATUS_VALUES.includes(checklist?.windowStatus) || checklist?.windowStatus === EXCERPT_STATUS ? checklist.windowStatus : 'unassessed');
export const WINDOW_NOT_CONFIRMED = 'Deadline not confirmed: the window for this claim was read from a search excerpt of the Amazon help page, undated, and is not confirmed by a quoted sentence. Confirm the window in Seller Central.';
/** The visible line where a window would print, for a window that was read from an unquoted excerpt; '' for every other status. */
export const windowNotConfirmedLine = (checklist) => (checklist?.loaded && windowStatusOf(checklist) === EXCERPT_STATUS ? WINDOW_NOT_CONFIRMED : '');
export const windowSettled = (checklist) => WINDOW_STATUS_SETTLED.includes(windowStatusOf(checklist));
/** Sources disagree: the windows are shown side by side and none is a deadline. */
export const windowConflicts = (checklist) => windowStatusOf(checklist) === 'conflict';
/** No stated deadline and the claim is held: sources disagree, or nobody has assessed the window. */
export const windowHolds = (checklist) => ['conflict', 'unassessed'].includes(windowStatusOf(checklist));
const TAGS = ['duplicate_fee_claim', 'already_reimbursed'];
const rejectionEntry = (x) => ({
  text: clean(typeof x === 'string' ? x : x?.text ?? '', 300),
  tag: TAGS.includes(x?.tag) ? x.tag : null,
  amazonDecides: x?.amazonDecides === true,
});

/** Route files (case-text-N.txt, submission-N.csv) and every line that names them exist only for a finding on a store with a verified route (routes.js). Otherwise nothing is written: not an empty file. */
export const hasRouteFiles = (f) => hasVerifiedRoute(marketOf(f));
export const marketOf = (f, opts = {}) => {
  // opts.marketplace is a code the pipeline already read from the file's own store name. A finding's own marketplace text is read through marketCode only: a bare "US" there is not a store.
  const fromOpts = opts.marketplace != null;
  const m = opts.marketplace ?? f?.marketplace ?? null;
  // A marketplace is printed in prose, so it is a plain short token or it is not a marketplace we can name: null reads as "could not be told".
  // The long form the settlement file writes ("Amazon.es") is read through the one table in marketplace.js; an unknown one is null: unverified.
  if (fromOpts && m && /^[A-Za-z]{2,3}$/.test(String(m))) return String(m).toUpperCase();
  if (m && /^[A-Za-z]{2,3}$/.test(String(m))) return String(m).toUpperCase() === 'US' ? marketCode(m) : String(m).toUpperCase();
  return m ? marketCode(m) : null;
};

/**
 * (marketplace, rule) -> pack. A pack is returned only when it was researched for the finding's own
 * marketplace. `why` says plainly why nothing is returned, so the case never shows a borrowed list.
 */
export const EU_UNVERIFIED = (market, named = false) => (market ? `We have not verified how to file this on the ${market} marketplace, so no filing step is given here.` : named ? 'We have not verified how to file this on the marketplace your files name, so no filing step is given here.' : 'We could not tell which marketplace these rows are from, so no filing step is given here.');
function findChecklist(finding, opts) {
  const r = findChecklistInner(finding, opts);
  const market = marketOf(finding ?? {}, opts);
  // A store with no verified route: the pack is research, and a route printed is an instruction a seller acts on. Only the window candidates stay.
  if (!hasVerifiedRoute(market)) return { pack: null, market, id: null, windowOnly: r.windowOnly ?? null, why: EU_UNVERIFIED(market, typeof (opts.marketplace ?? finding?.marketplace) === 'string' && String(opts.marketplace ?? finding?.marketplace).trim() !== ''), eu: true };
  return r;
}
function findChecklistInner(finding, opts) {
  const f = finding ?? {};
  const data = opts.checklists ?? CLAIM_CHECKLISTS;
  const list = Array.isArray(data) ? data : Array.isArray(data?.checklists) ? data.checklists : Object.values(data ?? {});
  const id = f.checklistId ?? (f.rule === 'D5' && !String(f.category ?? '').trim() ? null : RULE_TO_CHECKLIST[f.rule]) ?? null;
  const market = marketOf(f, opts);
  if (!id && f.rule === 'D6' && market) return { pack: null, market, windowOnly: { market, lines: surchargeLines(market), flags: [] }, why: 'A fuel and logistics surcharge is a published change, not a claim type.' };
  if (!id && f.rule === 'D5' && market && market !== 'US') return { pack: null, market, why: 'We could not find an Amazon page that describes a claim route for this in your store.' };
  if (!id) return { pack: null, market, why: `No researched claim checklist covers ${ruleWords(f.rule ?? null)} yet: this finding is not one of the claim types the research has a pack for.` };
  const pack = list.find((c) => c?.id === id) ?? null;
  // ES and DE: the route is in the dimensions certification policy (claim-form.js). No US figure or list is carried over.
  if (FORM_RULES.includes(f.rule) && EU_FORM_PACKS[market] && !opts.checklists && (!f.checklistId || f.checklistId === 'us-fba-fee-weight-dimensions')) return { pack: EU_FORM_PACKS[market], market, id: EU_FORM_PACKS[market].id };
  // D1 has a documented claim path in the US, ES and DE only.
  if (f.rule === 'D1' && market !== 'US') return { pack: null, market, id: null, why: market ? `No claim path is documented for this finding on ${market}.` : 'The marketplace of these rows could not be told.' };
  if (!pack) return { pack: null, market, id, why: 'The researched pack for this case is not loaded.' };
  const packMarket = PACK_MARKETS[id] ?? String(pack.marketplace ?? '').slice(0, 2).toUpperCase();
  if (!market) return { pack: null, market, id, why: 'The marketplace of these rows could not be told, so no checklist is shown. The researched checklists are for the US only.' };
  if (market !== packMarket) {
    if (EU_STORES.includes(market)) {
      const eu = euLayer({ ...f, checklistId: id }, market, opts);
      if (f.rule === 'D5') return { pack: null, market, id, windowOnly: eu, why: 'We could not find an Amazon page that describes a claim route for this in your store.' };
      return { pack: null, market, id, windowOnly: eu, why: `Claim steps for ${market} come only from what was found for that store, shown below. The researched US checklist is not shown here.` };
    }
    return { pack: null, market, id, why: `Claim steps not researched for this marketplace (${market}). The researched checklist is for ${packMarket} and is not shown here.` };
  }
  // The US weight and dimensions pack is replaced by what the live page says (claim-form.js): R's forum-sourced items are not form requirements.
  if (id === 'us-fba-fee-weight-dimensions' && FORM_RULES.includes(f.rule) && !opts.checklists) return { pack: FORM_PACK, market, id: FORM_PACK_ID };
  return { pack, market, id };
}

/**
 * The checklist for one finding, as the case needs it.
 * `route` is the researched claim route in Amazon's own words; `window` is verbatim, and a window
 * that starts with CONFLICT is shown as a conflict rather than turned into a deadline.
 */
const ROUTE_ONLY_IF = 'That route applies only to fees charged on inaccurate weight or dimensions. Confirm in Seller Central.';
export const CONDITIONAL = {
  D1: `The fee for this SKU changed on the date shown, and we cannot tell from your settlement file why. If Amazon changed the weight or dimensions and you believe its values are wrong, the remeasurement route below applies. ${ROUTE_ONLY_IF}`,
  D3: `Your declared dimensions differ from the Fee Preview row for this SKU. If you believe your own figures are right, the remeasurement route below applies. ${ROUTE_ONLY_IF}`,
  D9: `This is an estimate, not an amount we can point to in your files. If Amazon's weight or dimensions are wrong and you believe your own are right, the remeasurement route below may apply. ${ROUTE_ONLY_IF}`,
};
// A finding that is only conditionally a measurement claim (D1, D3, D9) has no window of its own: the window on R's pack belongs to the
// remeasurement route and is shown only inside the conditional sentence, with how it was read. It is never this finding's deadline.
const COND_WINDOW_READ = 'read from a search excerpt of the Amazon help page, undated, and not confirmed by a quoted sentence';
const conditionalWithWindow = (rule, windowText) => (CONDITIONAL[rule] && windowText ? `${CONDITIONAL[rule]} If that route applies, the window the research recorded for it is: ${windowText} (${COND_WINDOW_READ}).` : (CONDITIONAL[rule] ?? ''));
// True when the pack was chosen by the rule alone (no explicit checklistId): then the rule's conditional framing governs the window.
const ruleCond = (f) => (CONDITIONAL[f.rule] && !f.checklistId ? f.rule : null);
export function claimChecklist(finding, opts = {}) {
  const f = finding ?? {};
  const found = findChecklist(f, opts);
  const hit = found.pack;
  if (!hit) {
    return {
      loaded: false, routeStatus: found.eu || !found.market || !hasVerifiedRoute(found.market) || typeof f.money !== 'number' ? 'unstated' : 'not_found', id: null, title: '', route: '', window: '', windowStatus: null, windowReason: '',
      checkYourself: [], required: [], recommended: [], requiredProducedBy: [], recommendedProducedBy: [], rejections: [], amazonDecides: [], sources: [], confidence: '', unverified: [],
      marketplace: found.market ?? null,
      windowOnly: found.windowOnly ?? null,
      // A finding with no money figure is a list to review: no sentence about money or a claim form is attached to it.
      note: found.eu || !hasVerifiedRoute(found.market) || typeof f.money !== 'number' ? found.why : `${found.why} ${NOT_STATED} Read the claim form before sending.`,
    };
  }
  return {
    loaded: true,
    // A pointer from a policy document for a store with no verified route is shown in the checklist, but the route is not stated.
    routeStatus: hasVerifiedRoute(found.market) ? 'loaded' : 'unstated',
    id: clean(hit.id, 80),
    // A fee step, a dimension difference or a size-tier estimate is not by itself a measurement claim: no claim type is printed for these rules.
    title: CONDITIONAL[f.rule] ? '' : clean(hit.title, 200),
    conditional: ruleCond(f) ? conditionalWithWindow(f.rule, clean(hit.window, 700)) : (CONDITIONAL[f.rule] ?? ''),
    route: clean(hit.claimType, 1600),
    window: ruleCond(f) ? '' : clean(hit.window, 700),
    windowStatus: windowStatusOf(hit),
    // R's sentence for why the status is what it is: shown beside the window, never rewritten, never used to branch.
    windowReason: ruleCond(f) ? '' : clean(hit.windowStatusReason ?? '', 900),
    marketplace: found.market,
    required: (hit.required ?? []).map((x) => clean(x, 300)),
    recommended: (hit.recommended ?? []).map((x) => clean(x, 300)),
    requiredProducedBy: hit.requiredProducedBy ?? [],
    recommendedProducedBy: hit.recommendedProducedBy ?? [],
    amazonDecides: (hit.amazonDecides ?? []).map((x) => (typeof x === 'string' ? { text: clean(x, 300), source: '' } : { text: clean(x?.text ?? x?.condition ?? '', 300), source: clean(x?.source ?? '', 300) })),
    rejections: (hit.rejection ?? []).map(rejectionEntry),
    sources: (hit.sources ?? []).map((x) => clean(x, 300)),
    confidence: clean(hit.confidence ?? '', 300),
    unverified: (hit.unverified ?? []).map((x) => clean(x, 300)),
    checkYourself: (hit.checkYourself ?? []).map((x) => clean(x, 300)),
  };
}

/**
 * What the claim needs that this report cannot supply, from the checklist's own machine-readable `producedBy`
 * (never from the wording): a report the seller must download. Empty when the checklist names none or none is loaded.
 */
export function missingReports(finding, opts = {}) {
  const c = opts.checklist ?? claimChecklist(finding, opts);
  if (!c.loaded) return [];
  return c.required.filter((_, i) => c.requiredProducedBy?.[i]?.producedBy === 'seller_report');
}

/**
 * The reasons a finding cannot be filed yet, as data (a held finding reads "needs review", its money is in no
 * claimable total and it gets no filing file). `opts.provided` is the set of seller reports this run actually holds: the only one this
 * product accepts is the Fee Preview report (`fee_preview`), which carries the weight and dimension values used in the fee. When it is
 * held, the requirement below is satisfied and no hold is raised; when it is not, the hold names exactly what to add.
 */
export function claimHoldReasons(finding, opts = {}) {
  const provided = opts.provided instanceof Set ? opts.provided : new Set(Array.isArray(opts.provided) ? opts.provided : []);
  const out = [];
  const reports = missingReports(finding, opts);
  if (reports.length && !provided.has('fee_preview')) out.push({ code: 'HELD_CLAIM_REPORT_MISSING', text: `To move this out of needs review, add your FBA Fee Preview report for the same store. Amazon asks for ${reports.map((r) => r.replace(/\.$/, '').replace(/^The /, 'the ').replace(/, taken from the matching fee report.*$/, '')).join('; ')}, and your settlement file does not have it.` });
  const wc = windowConflict(finding);
  if (wc?.holds) out.push({ code: 'HELD_CLAIM_WINDOW_CONFLICT', text: wc.status === 'conflict' ? 'This case cannot be dated from the sources: two claim windows disagree. Both are shown with their sources; this tool does not choose between them.' : 'This case cannot be dated: we have not assessed the claim window for this claim type, so we state no deadline. That is not a sign that there is none.' });
  return out;
}

/** What the seller must supply themselves, beyond the rows in the bundle. */
export function attachFor(finding, opts = {}) {
  const checklist = opts.checklist ?? claimChecklist(finding, opts);
  if (checklist.loaded) {
    const own = (list, produced) => list.filter((_, i) => produced?.[i]?.producedBy !== 'seller_action');
    return [...own(checklist.required, checklist.requiredProducedBy), ...own(checklist.recommended, checklist.recommendedProducedBy)];
  }
  return [];
}

/** The line shown after a window: R's reason verbatim, or a plain line when none is recorded for an unsettled window. */
export const windowReasonLine = (checklist) => (windowStatusOf(checklist) === EXCERPT_STATUS && !checklist?.windowReason ? '' : checklist?.windowReason ? `Why the window is read this way: ${checklist.windowReason}` : windowSettled(checklist) ? '' : 'We hold no explanation for this window status, so treat the window as unconfirmed and check Seller Central.');

export const reimbursedCheck = () => REIMBURSED_CHECK;

/**
 * A window conflict is shown, never resolved: every statement and its source, side by side. The
 * researched checklists that conflict say so in the window text itself; a finding can also carry its
 * own conflict (finding.deadline.conflict) when the seller or the gate knows of another.
 */
export function windowConflict(finding, opts = {}) {
  const f = finding ?? {};
  const checklist = opts.checklist ?? claimChecklist(f, opts);
  const options = [];
  const status = checklist.loaded ? checklist.windowStatus : null;
  if (checklist.loaded && !windowSettled(checklist) && windowStatusOf(checklist) !== EXCERPT_STATUS) options.push({ window: checklist.window, source: (checklist.sources ?? []).join('; ') || 'the researched checklist' });
  const c = f.deadline?.conflict;
  if (c) {
    const a = c.a ?? c.first ?? {};
    const b = c.b ?? c.second ?? {};
    if (a.window || a.source) options.push({ window: clean(a.window ?? '', 300), source: clean(a.source ?? '', 300) });
    if (b.window || b.source) options.push({ window: clean(b.window ?? '', 300), source: clean(b.source ?? '', 300) });
  }
  if (!options.length) return null;
  const own = !!c && !(checklist.loaded && !windowSettled(checklist) && windowStatusOf(checklist) !== EXCERPT_STATUS);
  const kind = own || status === 'conflict' ? 'conflict' : status;
  const text = {
    conflict: 'The sources disagree about the window for this claim type. Every statement is shown with its source; this tool does not choose between them and does not turn any of them into a deadline.',
    unassessed: 'We have not assessed the claim window for this claim type, so we state no deadline. That is not a sign that there is none or that time is not short. The text we hold is shown with its source. Confirm the window in Seller Central.',
    no_window: 'We have no window for this claim type. That is a gap in what we found, not a statement that no deadline applies. The text we hold is shown with its source. Confirm the window in Seller Central.',
  }[kind];
  return { status: kind, holds: kind !== 'no_window', text, options };
}

/**
 * Amazon's stated window, for the claim types where the research found one unambiguous value. The
 * three types whose sources conflict are deliberately absent: for those the case shows the conflict
 * and never a date. The window is a STATED BASIS, not a deadline this tool can promise.
 */
export const STATED_WINDOWS = {
  // No end date is computed for this pack: its window is read from a search excerpt of an undated page and is not confirmed by a quoted sentence.
  [FORM_PACK_ID]: { text: '90 days from the date the fee was charged, read from a search excerpt of the Amazon help page, undated, and not confirmed by a quoted sentence', days: null },
  'us-fba-customer-return-not-received': { text: 'no sooner than 60 days and no later than 18 months after the customer refund or replacement', minDays: 60, days: 548 },
  'us-inbound-shipment-discrepancy': { text: 'after the shipment is closed and within 9 months', days: 274 },
};

const DAY_MS = 86400000;
const dayNum = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v ?? '')) ? Date.parse(String(v) + 'T00:00:00Z') : NaN);
const iso = (ms) => new Date(ms).toISOString().slice(0, 10);

/**
 * The stated window for a case, with the dates it implies from the charge date (never a day count)
 * (`asOf`). Nothing here reads the clock: without `asOf` the case states the window and the charge
 * date and says that the days remaining need a reference date.
 */
export function statedWindow(finding, opts = {}) {
  const f = finding ?? {};
  const checklist = opts.checklist ?? claimChecklist(f, opts);
  if (!checklist.loaded || !windowSettled(checklist) || ruleCond(f)) return null;
  const w = STATED_WINDOWS[checklist.id];
  if (!w) return null;
  const out = {
    id: checklist.id,
    text: w.text,
    days: w.days ?? null,
    minDays: w.minDays ?? null,
    source: (checklist.sources ?? [])[0] ?? '',
    accessedOn: opts.accessedOn ?? (checklist.id === FORM_PACK_ID ? FORM_ACCESSED_ON : CLAIM_CHECKLISTS_ACCESSED_ON),
    chargeDate: f.firstDay ?? null,
    earliestDate: null, latestDate: null,
  };
  // Dates only, from the charge date and the window's own length. No day count is made or printed anywhere.
  const charge = dayNum(out.chargeDate);
  if (Number.isFinite(charge)) {
    if (w.days) out.latestDate = iso(charge + w.days * DAY_MS);
    if (w.minDays) out.earliestDate = iso(charge + w.minDays * DAY_MS);
  }
  return out;
}

/** The researched rejection reason a duplicate-charge case is about to run into, verbatim. */
export function duplicateClaimWarning(checklist) {
  if (!checklist?.loaded) return null;
  // R tags the entries; a duplicate-fee-charge entry is preferred over an already-reimbursed one. The sentence is only printed.
  for (const tag of TAGS) { const hit = (checklist.rejections ?? []).find((r) => r?.tag === tag); if (hit) return hit; }
  return null;
}
