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
import { CLAIM_CHECKLISTS } from './claim-data.js';

/** Which researched checklist governs each engine rule. A rule the research does not cover maps to null. */
export const RULE_TO_CHECKLIST = {
  D1: 'us-fba-fee-weight-dimensions',
  D2: 'us-fba-fee-weight-dimensions',
  D3: 'us-fba-fee-weight-dimensions',
  D4: 'us-fba-fee-weight-dimensions',
  D5: 'us-referral-fee-overcharge',
  D6: 'us-fba-fee-weight-dimensions',
  D7: 'us-fba-fee-weight-dimensions',
  D8: 'us-fba-fee-weight-dimensions',
  D9: 'us-fba-fee-weight-dimensions',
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

/** What the seller must supply for a rule the research does not cover. Mapped rules use the
 * checklist's own required/recommended lists instead. */
const ATTACH_BY_RULE = {
  D1: ['a screenshot of the fee schedule or help page that shows the per-unit fee you expected, with its date'],
  D2: ['a screenshot of the fee change notice or help page, with its date'],
  D3: ['a photo of the item on a scale and with a tape measure, plus the invoice for the item'],
  D4: ['the Fee Preview file you downloaded, unedited, with the date it was downloaded'],
  D5: ['a screenshot of the fee category guidelines that place the product in the category you believe applies, with its date'],
  D6: ['the notice or help page that states the surcharge rate and its start date'],
  D7: [],
  D8: [],
  D9: ['a photo of the item on a scale and with a tape measure, and the size-tier table you used with its date'],
};

const REIMBURSED_CHECK = 'Before sending: check Seller Central > Payments > Reimbursements for the same order, shipment or SKU in the same period. If Amazon already reimbursed it, say so in the case instead of claiming twice.';

/** The researched window text says CONFLICT when Amazon's own sources disagree. */
export const windowConflicts = (checklist) => /^conflict/i.test(String(checklist?.window ?? '').trim());

function findChecklist(finding, opts) {
  const f = finding ?? {};
  const data = opts.checklists ?? CLAIM_CHECKLISTS;
  const list = Array.isArray(data) ? data : Array.isArray(data?.checklists) ? data.checklists : Object.values(data ?? {});
  const byId = RULE_TO_CHECKLIST[f.rule] ?? null;
  if (f.checklistId) return list.find((c) => c?.id === f.checklistId) ?? null;
  if (byId) return list.find((c) => c?.id === byId) ?? null;
  const wanted = String(opts.claimType ?? f.claimType ?? '').trim().toLowerCase();
  if (wanted) return list.find((c) => String(c?.claimType ?? '').toLowerCase().includes(wanted) || String(c?.title ?? '').toLowerCase() === wanted) ?? null;
  return null;
}

/**
 * The checklist for one finding, as the case needs it.
 * `route` is the researched claim route in Amazon's own words; `window` is verbatim, and a window
 * that starts with CONFLICT is shown as a conflict rather than turned into a deadline.
 */
export function claimChecklist(finding, opts = {}) {
  const f = finding ?? {};
  const hit = findChecklist(f, opts);
  if (!hit) {
    return {
      loaded: false, id: null, title: '', route: '', window: '', windowConflict: false,
      required: [], recommended: [], rejections: [], sources: [], confidence: '', unverified: [],
      note: 'No researched claim checklist covers this case, so no requirement from the claim form is stated here. Read the claim form before sending.',
    };
  }
  return {
    loaded: true,
    id: clean(hit.id, 80),
    title: clean(hit.title, 200),
    route: clean(hit.claimType, 600),
    window: clean(hit.window, 700),
    windowConflict: windowConflicts(hit),
    required: (hit.required ?? []).map((x) => clean(x, 300)),
    recommended: (hit.recommended ?? []).map((x) => clean(x, 300)),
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
  return (ATTACH_BY_RULE[(finding ?? {}).rule] ?? []).slice();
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
