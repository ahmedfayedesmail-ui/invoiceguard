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
import { CLAIM_CHECKLISTS, CLAIM_CHECKLISTS_ACCESSED_ON } from './claim-data.js';
import { euLayer, EU_STORES, surchargeLines } from './eu.js';

/**
 * Which researched checklist governs an engine rule, for the marketplace it was researched in.
 * A rule maps to a pack only when the pack is about what the rule found. A fee step, an account-level
 * pattern, a Fee Preview comparison, a surcharge, an unclassified line or a repeated line is NOT a
 * "wrong weight or dimensions" claim, so those rules map to nothing and the case says no researched
 * checklist covers it. Packs are US documents: see PACK_MARKETS.
 */
export const RULE_TO_CHECKLIST = {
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
};

/** Identifiers an Amazon claim form asks for that a settlement file does not contain, with the
 * researched route to each one. */
export const CLAIM_IDS = [
  { key: 'transactionItemId', label: 'Transaction Item ID', where: 'the Inventory Ledger report (and the transaction-item-id column of the settlement row). The Check warehouse damaged reimbursement status tool and the remeasurement request both take it.' },
  { key: 'shipmentId', label: 'Shipment ID', where: 'Seller Central > Inventory > Shipments > Shipping Queue > Contents tab.' },
  { key: 'removalOrderId', label: 'Removal order ID', where: "Seller Central > Removals: the 'Resolve a removal order issue' tool takes it." },
  { key: 'orderId', label: 'Customer Order ID', where: 'Seller Central > Orders; the Check FBA order reimbursement status tool takes it.' },
  { key: 'rmaId', label: 'RMA ID', where: 'Seller Central > Orders > Manage SAFE-T Claims: the form accepts an Order ID, an RMA ID or a Tracking ID.' },
  { key: 'trackingId', label: 'Tracking ID', where: 'the carrier tracking number on the return or the shipment.' },
  { key: 'sku', label: 'SKU / FNSKU', where: 'the sku column of the settlement row, or Seller Central > Inventory.' },
];

const REIMBURSED_CHECK = 'Before sending: check Seller Central > Payments > Reimbursements for the same order, shipment or SKU in the same period. If Amazon already reimbursed it, say so in the case instead of claiming twice.';

/** The researched window text says CONFLICT when Amazon's own sources disagree. */
export const windowConflicts = (checklist) => /^conflict/i.test(String(checklist?.window ?? '').trim());

const marketOf = (f, opts) => {
  const m = opts.marketplace ?? f?.marketplace ?? null;
  return m ? String(m).toUpperCase() : null;
};

/**
 * (marketplace, rule) -> pack. A pack is returned only when it was researched for the finding's own
 * marketplace. `why` says plainly why nothing is returned, so the case never shows a borrowed list.
 */
function findChecklist(finding, opts) {
  const f = finding ?? {};
  const data = opts.checklists ?? CLAIM_CHECKLISTS;
  const list = Array.isArray(data) ? data : Array.isArray(data?.checklists) ? data.checklists : Object.values(data ?? {});
  const id = f.checklistId ?? (f.rule === 'D5' && !String(f.category ?? '').trim() ? null : RULE_TO_CHECKLIST[f.rule]) ?? null;
  const market = marketOf(f, opts);
  if (!id && f.rule === 'D6' && market) return { pack: null, market, windowOnly: { market, lines: surchargeLines(market), flags: [] }, why: 'A fuel and logistics surcharge is a published change, not a claim type.' };
  if (!id) return { pack: null, market, why: `No researched claim checklist covers rule ${f.rule ?? 'unknown'} yet: this finding is not one of the claim types the research has a pack for.` };
  const pack = list.find((c) => c?.id === id) ?? null;
  if (!pack) return { pack: null, market, id, why: 'The researched pack for this case is not loaded.' };
  const packMarket = PACK_MARKETS[id] ?? String(pack.marketplace ?? '').slice(0, 2).toUpperCase();
  if (!market) return { pack: null, market, id, why: 'The marketplace of these rows could not be told, so no checklist is shown. The researched checklists are for the US only.' };
  if (market !== packMarket) {
    if (EU_STORES.includes(market)) {
      const eu = euLayer({ ...f, checklistId: id }, market, opts);
      return { pack: null, market, id, windowOnly: eu, why: `Claim steps for ${market} come only from what was found for that store, shown below. The researched US checklist is not shown here.` };
    }
    return { pack: null, market, id, why: `Claim steps not researched for this marketplace (${market}). The researched checklist is for ${packMarket} and is not shown here.` };
  }
  return { pack, market, id };
}

/**
 * The checklist for one finding, as the case needs it.
 * `route` is the researched claim route in Amazon's own words; `window` is verbatim, and a window
 * that starts with CONFLICT is shown as a conflict rather than turned into a deadline.
 */
export function claimChecklist(finding, opts = {}) {
  const f = finding ?? {};
  const found = findChecklist(f, opts);
  const hit = found.pack;
  if (!hit) {
    return {
      loaded: false, id: null, title: '', route: '', window: '', windowConflict: false,
      required: [], recommended: [], requiredProducedBy: [], recommendedProducedBy: [], rejections: [], amazonDecides: [], sources: [], confidence: '', unverified: [],
      marketplace: found.market ?? null,
      windowOnly: found.windowOnly ?? null,
      note: `${found.why} No researched checklist covers this rule, so no requirement from the claim form is stated here and you will have to identify the supporting rows yourself. Read the claim form before sending.`,
    };
  }
  return {
    loaded: true,
    id: clean(hit.id, 80),
    title: clean(hit.title, 200),
    route: clean(hit.claimType, 600),
    window: clean(hit.window, 700),
    windowConflict: windowConflicts(hit),
    marketplace: found.market,
    required: (hit.required ?? []).map((x) => clean(x, 300)),
    recommended: (hit.recommended ?? []).map((x) => clean(x, 300)),
    requiredProducedBy: hit.requiredProducedBy ?? [],
    recommendedProducedBy: hit.recommendedProducedBy ?? [],
    amazonDecides: (hit.amazonDecides ?? []).map((x) => (typeof x === 'string' ? { text: clean(x, 300), source: '' } : { text: clean(x?.text ?? x?.condition ?? '', 300), source: clean(x?.source ?? '', 300) })),
    rejections: (hit.rejection ?? hit.rejections ?? hit.statedRejectionReasons ?? []).map((x) => clean(x, 300)),
    sources: (hit.sources ?? []).map((x) => clean(x, 300)),
    confidence: clean(hit.confidence ?? '', 300),
    unverified: (hit.unverified ?? []).map((x) => clean(x, 300)),
  };
}

/** Which identifiers the form needs that the finding does not carry. Empty when nothing is missing. */
export function missingClaimIds(finding, opts = {}) {
  const f = finding ?? {};
  const held = f.claimIds ?? f.ids ?? {};
  const keys = Array.isArray(opts.needs) && opts.needs.length ? opts.needs : CLAIM_IDS.map((x) => x.key);
  return CLAIM_IDS.filter((x) => keys.includes(x.key) && !String(held?.[x.key] ?? '').trim());
}

/** What the seller must supply themselves, beyond the rows in the bundle. */
export function attachFor(finding, opts = {}) {
  const checklist = opts.checklist ?? claimChecklist(finding, opts);
  if (checklist.loaded) return [...checklist.required, ...checklist.recommended];
  return [];
}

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
  if (checklist.loaded && checklist.windowConflict) options.push({ window: checklist.window, source: (checklist.sources ?? []).join('; ') || 'the researched checklist' });
  const c = f.deadline?.conflict;
  if (c) {
    const a = c.a ?? c.first ?? {};
    const b = c.b ?? c.second ?? {};
    if (a.window || a.source) options.push({ window: clean(a.window ?? '', 300), source: clean(a.source ?? '', 300) });
    if (b.window || b.source) options.push({ window: clean(b.window ?? '', 300), source: clean(b.source ?? '', 300) });
  }
  if (!options.length) return null;
  return {
    text: 'The sources disagree about the window for this claim type. Every statement is shown with its source; this tool does not choose between them and does not turn any of them into a deadline.',
    options,
  };
}

/**
 * Amazon's stated window, for the claim types where the research found one unambiguous value. The
 * three types whose sources conflict are deliberately absent: for those the case shows the conflict
 * and never a date. The window is a STATED BASIS, not a deadline this tool can promise.
 */
export const STATED_WINDOWS = {
  'us-fba-fee-weight-dimensions': { text: '90 days from the date the fee was charged', days: 90 },
  'us-fba-customer-return-not-received': { text: 'no sooner than 60 days and no later than 18 months after the customer refund or replacement', minDays: 60, days: 548 },
  'us-inbound-shipment-discrepancy': { text: 'after the shipment is closed and within 9 months', days: 274 },
};

const DAY_MS = 86400000;
const dayNum = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v ?? '')) ? Date.parse(String(v) + 'T00:00:00Z') : NaN);
const iso = (ms) => new Date(ms).toISOString().slice(0, 10);

/**
 * The stated window for a case, with the charge age and the days left when a reference date is given
 * (`asOf`). Nothing here reads the clock: without `asOf` the case states the window and the charge
 * date and says that the days remaining need a reference date.
 */
export function statedWindow(finding, opts = {}) {
  const f = finding ?? {};
  const checklist = opts.checklist ?? claimChecklist(f, opts);
  if (!checklist.loaded || checklist.windowConflict) return null;
  const w = STATED_WINDOWS[checklist.id];
  if (!w) return null;
  const out = {
    id: checklist.id,
    text: w.text,
    days: w.days ?? null,
    minDays: w.minDays ?? null,
    source: (checklist.sources ?? [])[0] ?? '',
    accessedOn: opts.accessedOn ?? CLAIM_CHECKLISTS_ACCESSED_ON,
    chargeDate: f.firstDay ?? null,
    asOf: null, ageDays: null, daysLeft: null, earliestDate: null, latestDate: null, passed: null,
  };
  const asOf = dayNum(opts.asOf ?? f.deadline?.asOf);
  const charge = dayNum(out.chargeDate);
  if (Number.isFinite(asOf) && Number.isFinite(charge)) {
    out.asOf = iso(asOf);
    out.ageDays = Math.floor((asOf - charge) / DAY_MS);
    if (w.days) {
      out.daysLeft = Math.floor(w.days - out.ageDays);
      out.passed = out.daysLeft < 0;
      out.latestDate = iso(charge + w.days * DAY_MS);
    }
    if (w.minDays) out.earliestDate = iso(charge + w.minDays * DAY_MS);
  }
  return out;
}

/** The researched rejection reason a duplicate-charge case is about to run into, verbatim. */
export function duplicateClaimWarning(checklist) {
  if (!checklist?.loaded) return null;
  return (checklist.rejections ?? []).find((r) => /second claim for the same fee charge|already been reimbursed|already reimbursed/i.test(r)) ?? null;
}
