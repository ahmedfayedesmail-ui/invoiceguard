// Claim checklists (docs/research/claim-submission-requirements.md, data/claim-checklists.json).
// A claim is opened per charge, so everything here is written for one self-contained case: the
// claim type to open, the identifiers the form asks for, the evidence the seller must supply
// themselves, the stated rejection reasons, and the source of each statement.
//
// The researched checklist is DATA. It is not shipped inside this module: the caller passes the
// parsed claim-checklists.json (opts.checklists) and this module uses it when it matches. When it is
// not passed, the case still says what it does not know instead of inventing a requirement.
import { clean } from './text.js';
/** Identifiers an Amazon claim form asks for that a settlement file does not contain. */
export const CLAIM_IDS = [
  { key: 'transactionItemId', label: 'Transaction Item ID', where: 'Seller Central > Payments > Transaction view: open the charge and copy the Transaction Item ID, or take the transaction-item-id column of the settlement report row.' },
  { key: 'shipmentId', label: 'Shipment ID', where: 'Seller Central > Orders: open the order and copy the Shipment ID from the shipment tab.' },
  { key: 'removalOrderId', label: 'Removal order ID', where: 'Seller Central > Inventory > Removal orders: open the removal order and copy its ID.' },
  { key: 'orderId', label: 'Order ID', where: 'Seller Central > Orders: search the order number printed on the settlement row.' },
  { key: 'sku', label: 'SKU', where: 'Seller Central > Inventory: the SKU on the settlement row is the one to open.' },
];

/** What the seller must supply: our bundle is their own data, never proof that Amazon erred. */
const ATTACH_BY_RULE = {
  D1: ['a screenshot of the fee schedule or help page that shows the per-unit fee you expected, with its date'],
  D2: ['a screenshot of the fee change notice or help page, with its date'],
  D3: ['a photo of the item on a scale and with a tape measure, plus the invoice for the item'],
  D4: ['the Fee Preview file you downloaded, unedited, with the date it was downloaded'],
  D5: ['a screenshot of the referral fee category and rate for the category you believe applies, with its date'],
  D6: ['the notice or help page that states the surcharge rate and its start date'],
  D7: [],
  D8: [],
  D9: ['a photo of the item on a scale and with a tape measure, and the size-tier table you used with its date'],
};

const REIMBURSED_CHECK = 'Before sending: check Seller Central > Payments > Reimbursements for the same order, shipment or SKU in the same period. If Amazon already reimbursed it, say so in the case instead of claiming twice.';

/**
 * The checklist for one finding.
 * `opts.checklists` is the parsed data/claim-checklists.json (or null). It is matched on
 * `claimType` first, then on `rule`. A match is used as-is; a miss is reported, never guessed at.
 */
export function claimChecklist(finding, opts = {}) {
  const f = finding ?? {};
  const data = opts.checklists ?? null;
  const wanted = String(opts.claimType ?? f.claimType ?? '').trim();
  let hit = null;
  if (data) {
    const list = Array.isArray(data) ? data : Array.isArray(data.claims) ? data.claims : Object.values(data);
    hit = list.find((c) => c && (c.rule === f.rule || (wanted && (c.claimType === wanted || c.name === wanted)))) ?? null;
  }
  if (hit) {
    return {
      loaded: true,
      claimType: clean(hit.claimType ?? hit.name ?? wanted, 200),
      window: hit.window ? clean(hit.window, 300) : '',
      required: (hit.required ?? hit.requiredEvidence ?? []).map((x) => clean(x, 200)),
      recommended: (hit.recommended ?? hit.recommendedEvidence ?? []).map((x) => clean(x, 200)),
      rejections: (hit.rejections ?? hit.statedRejectionReasons ?? []).map((x) => clean(x, 200)),
      sources: (hit.sources ?? []).map((x) => clean(x, 200)),
    };
  }
  return {
    loaded: false,
    claimType: wanted,
    window: '',
    required: [],
    recommended: [],
    rejections: [],
    sources: [],
    note: 'The researched claim checklist was not loaded for this case, so no requirement is stated here. Read the claim form before sending.',
  };
}

/** Which identifiers the form needs that the finding does not carry. Empty when nothing is missing. */
export function missingClaimIds(finding, opts = {}) {
  const f = finding ?? {};
  const held = f.claimIds ?? f.ids ?? {};
  const keys = Array.isArray(opts.needs) && opts.needs.length ? opts.needs : CLAIM_IDS.map((x) => x.key);
  return CLAIM_IDS.filter((x) => keys.includes(x.key) && !String(held?.[x.key] ?? '').trim());
}

/** What the seller must supply for this case, beyond the rows in the bundle. Empty when the case is
 * only a question about the lines themselves. */
export function attachFor(finding) {
  return (ATTACH_BY_RULE[(finding ?? {}).rule] ?? []).slice();
}

export const reimbursedCheck = () => REIMBURSED_CHECK;

/**
 * A window conflict is shown, never resolved: both figures and both sources, side by side.
 * `finding.deadline.conflict` is set by whoever knows of the conflict (the seller or the gate).
 */
export function windowConflict(finding) {
  const c = (finding ?? {}).deadline?.conflict;
  if (!c) return null;
  return {
    text: 'Two claim windows disagree for this case. Both are shown; this tool does not choose between them.',
    options: [
      { window: clean(c.a?.window ?? c.first?.window ?? '', 200), source: clean(c.a?.source ?? c.first?.source ?? '', 200) },
      { window: clean(c.b?.window ?? c.second?.window ?? '', 200), source: clean(c.b?.source ?? c.second?.source ?? '', 200) },
    ].filter((o) => o.window || o.source),
  };
}
