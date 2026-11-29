// Submission pack (R's research: docs/research/claim-submission-requirements.md and
// docs/research/data/claim-checklists.json, 46 sourced packs, 7 claim types).
//
// A finding says "this looks wrong". A submission pack says what Amazon's published requirements ask
// for, which of those this bundle already contains, which the seller must supply, and which no seller
// file can produce. Every requirement is cited to the pack it came from. Nothing here says a claim
// will be accepted: the output is requirements and evidence, not a promise.
import { clean, csvRow, dataText } from './text.js';
import { claimChecklist } from './claim-checklist.js';

/** How a requirement is satisfied, or why it is not. */
export const STATUS = {
  PRESENT: 'present',
  MISSING: 'missing',
  CANNOT_SUPPLY: 'cannot_supply',
};

const HAS_ID = /\b(transaction item id|shipment id|removal order id|customer order id|order id|rma id|tracking id)\b/i;
const SELLER_DOCUMENT = /\b(photo|photos|screenshot|invoice|receipt|packing slip|proof of ownership|proof of delivery|mailing label|serial number|imei|tape measure|scale)\b/i;
const AMAZON_INTERNAL = /\b(amazon'?s? verified|fulfillment-center measurement|amazon staff|warehouse damaged reimbursement status|eligibility)\b/i;
const FROM_THE_ROWS = /\b(amount|amounts|date|fee type|fee charge|charged|referral fee|surcharge|quantity|sku|line item|report row)\b/i;

/**
 * One requirement, classified against what a settlement-file bundle can hold.
 * `detail` says what the bundle has; `action` says exactly what to get when it is missing.
 */
export function classifyRequirement(requirement, finding = {}) {
  const text = clean(requirement, 400);
  const hasMoney = typeof finding.money === 'number' || typeof finding.extraMoney === 'number';
  if (AMAZON_INTERNAL.test(text)) {
    return { status: STATUS.CANNOT_SUPPLY, detail: 'no seller file can produce this; it is Amazon\'s own record', action: 'Ask Seller Support to read its own record; do not try to recreate it.' };
  }
  if (SELLER_DOCUMENT.test(text)) {
    return { status: STATUS.MISSING, detail: 'this bundle holds your settlement rows only, never photographs, invoices or labels', action: `Supply it yourself: ${text}` };
  }
  // The settlement rows themselves carry the charge date, the fee type, the amount and the SKU
  // (which is the FNSKU for FBA), so a requirement made of those is already in the bundle.
  if (FROM_THE_ROWS.test(text) && hasMoney) {
    return { status: STATUS.PRESENT, detail: 'the cited rows carry it, quoted cell for cell in the evidence CSV', action: 'Nothing to add.' };
  }
  if (HAS_ID.test(text)) {
    return { status: STATUS.MISSING, detail: 'a settlement file does not carry this identifier', action: `Get the ${text.match(HAS_ID)[0]} from Seller Central and put it in the case.` };
  }
  return { status: STATUS.MISSING, detail: 'the bundle does not contain this', action: `Supply it yourself: ${text}` };
}

/**
 * The submission checklist for one finding: every researched requirement, its source, and what this
 * bundle does or does not contain. `rank` names the evidence file the present items point at.
 */
export function submissionChecklist(finding, opts = {}) {
  const f = finding ?? {};
  const rank = opts.rank ?? 1;
  const checklist = opts.checklist ?? claimChecklist(f, opts);
  if (!checklist.loaded) {
    return {
      loaded: false, claimType: '', route: '', packId: null, sources: [],
      requirements: [],
      note: 'No researched claim pack covers this case, so no submission requirement is stated here. Read the claim form before sending.',
    };
  }
  const requirements = [];
  for (const r of checklist.required) {
    const c = classifyRequirement(r, f);
    requirements.push({ requirement: clean(r, 400), kind: 'required', ...c, source: checklist.sources?.[0] ?? '', packId: checklist.id, evidence: c.status === STATUS.PRESENT ? `evidence-${rank}.csv` : '' });
  }
  for (const r of checklist.recommended) {
    const c = classifyRequirement(r, f);
    requirements.push({ requirement: clean(r, 400), kind: 'recommended', ...c, source: checklist.sources?.[0] ?? '', packId: checklist.id, evidence: c.status === STATUS.PRESENT ? `evidence-${rank}.csv` : '' });
  }
  const counts = { present: 0, missing: 0, cannot_supply: 0 };
  for (const r of requirements) counts[r.status] += 1;
  return {
    loaded: true,
    claimType: checklist.title,
    route: checklist.route,
    packId: checklist.id,
    sources: checklist.sources ?? [],
    window: checklist.window,
    windowConflict: checklist.windowConflict,
    rejections: checklist.rejections ?? [],
    requirements,
    counts,
    note: 'What Amazon\'s published requirements ask for, and what this bundle does or does not contain. Nothing here says a claim will be accepted.',
  };
}

export const SUBMISSION_HEADER = ['rank', 'pack_id', 'claim_type', 'requirement', 'kind', 'status', 'what_this_bundle_has', 'what_to_do', 'evidence_file', 'source_url'];

/** The checklist as a CSV a seller can work through line by line. */
export function submissionCsv(finding, opts = {}) {
  const rank = opts.rank ?? 1;
  const sub = opts.submission ?? submissionChecklist(finding, opts);
  const rows = [csvRow(SUBMISSION_HEADER)];
  for (const r of sub.requirements) {
    rows.push(csvRow(SUBMISSION_HEADER.map((h) => ({
      rank,
      pack_id: sub.packId ?? '',
      claim_type: sub.claimType ?? '',
      requirement: r.requirement,
      kind: r.kind,
      status: r.status,
      what_this_bundle_has: r.detail,
      what_to_do: r.action,
      evidence_file: r.evidence ?? '',
      source_url: r.source ?? '',
    })[h])));
  }
  if (!sub.requirements.length) {
    rows.push(csvRow(SUBMISSION_HEADER.map((h) => ({ rank, pack_id: '', claim_type: '', requirement: 'no researched pack covers this case', kind: '', status: STATUS.MISSING, what_this_bundle_has: sub.note ?? '', what_to_do: 'Read the claim form before sending.', evidence_file: '', source_url: '' })[h])));
  }
  return rows.join('\n') + '\n';
}

/** One paragraph for report.md: counts, then the requirements that need the seller to act. */
export function submissionSummary(finding, opts = {}) {
  const sub = opts.submission ?? submissionChecklist(finding, opts);
  if (!sub.loaded) return [sub.note ?? 'No researched claim pack covers this case.'];
  const out = [`Claim type: ${dataText(sub.claimType, 200)} (pack ${sub.packId}). ${sub.requirements.length} published requirement(s): ${sub.counts.present} already in this bundle, ${sub.counts.missing} you must supply, ${sub.counts.cannot_supply} no seller file can produce.`];
  for (const r of sub.requirements.filter((x) => x.status !== STATUS.PRESENT)) out.push(`- ${r.status === STATUS.CANNOT_SUPPLY ? 'Not producible by you' : 'You must supply'}: ${dataText(r.requirement, 240)} - ${dataText(r.action, 200)}`);
  return out;
}
