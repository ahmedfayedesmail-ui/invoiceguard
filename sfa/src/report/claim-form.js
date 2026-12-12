// The US weight and dimensions claim page, as far as it was read. R read the page on 2026-11-29 from a search
// excerpt (the page itself returns only a shell), see docs/research/claim-ids-by-rule.md on feat/sfa-v2-rules.
// Only what the page says is stated as what the form asks for. The charge by date, ASIN or FNSKU, the fee type and
// amount, "which value you believe is wrong", shipment IDs and photos come from forum posts and are NOT here.
// No D1 to D9 finding needs the seller to obtain an ID.
//
// This is the one place these sentences live. claim-checklist.js builds the US pack for D1, D3 and D9 from it.
import { CLAIM_CHECKLISTS } from './claim-data.js';
const RESEARCHED = CLAIM_CHECKLISTS.find((c) => c.id === 'us-fba-fee-weight-dimensions') ?? {};
// The one-claim-per-charge statement is R's tagged entry, taken as data. The rest of R's list is forum-sourced and stays out of this page-only pack.
const ONE_CLAIM_PER_CHARGE = (RESEARCHED.rejection ?? []).filter((r) => r.tag === 'duplicate_fee_claim');
export const FORM_SOURCE = 'https://sellercentral.amazon.com/help/hub/reference/external/GL7U4JFSDXUTQAJ?locale=en-US';
export const FORM_PACK_ID = 'us-fba-weight-dimensions-page';
export const FORM_ACCESSED_ON = '2026-11-29';
export const FORM_RULES = ['D1', 'D3', 'D9'];
export const FORM_WINDOW_DAYS = 90;

export const FORM_PACK = {
  id: FORM_PACK_ID,
  title: 'FBA fees reimbursement: weight and dimensions',
  claimType: 'Open a research request with Selling Partner Support, type "remeasure" in the search box and follow the widget. Amazon reimburses only fees it confirms were charged on inaccurate weight or dimensions, and where your measurement and Amazon\'s differ, Amazon\'s governs. Confirm the current rules in Seller Central: Amazon\'s policy changes and your own account is authoritative.',
  window: 'Within 90 days of the date the fee was charged (read from a search excerpt of the Amazon help page, undated, and not confirmed by a quoted sentence).',
  required: [
    'Your own review of the dimensions against what you expected.',
    'The weight and dimension data used in the fee, taken from the matching fee report (for example the Monthly Storage Fees report or the Aged Inventory Surcharge report).',
  ],
  requiredProducedBy: [
    { producedBy: 'seller_action', note: 'Your own review of the product against Amazon\'s recorded dimensions.' },
    { producedBy: 'seller_report', note: 'The fee report that holds the weight and dimensions used in the fee. A settlement file does not carry them.' },
  ],
  recommended: [],
  recommendedProducedBy: [],
  rejection: ONE_CLAIM_PER_CHARGE,
  // R owns whether a window is settled; this pack carries R's value for the same claim type.
  windowStatus: RESEARCHED.windowStatus ?? 'unassessed',
  // Eligibility cannot be told from a settlement file. They are conditions to check, never a statement that a finding is eligible.
  checkYourself: [
    'the monthly remeasurement request limit has not been exceeded',
    'at least one unit is in a fulfilment centre',
    'the product has not already been remeasured twice in the past 60 days',
  ],
  // This one statement comes from the page itself, which is all this pack states; R's amazonDecides list for the same claim is forum-sourced and is deliberately not carried here.
  amazonDecides: [
    { text: 'Amazon reimburses only fees it confirms were charged on inaccurate weight or dimensions. Where your measurement and Amazon\'s differ, Amazon\'s measurement governs.', source: FORM_SOURCE },
  ],
  sources: [`${FORM_SOURCE} (a search excerpt of this page, read ${FORM_ACCESSED_ON}; the full page was not retrievable)`],
  confidence: 'Statements from a search excerpt of the page, not the full page. The page has no publication date.',
  unverified: ['The full page text was not read.'],
};

export const NOT_STATED = 'The claim requirements for this finding are not stated here: we could not find a documented way to claim it. The money is reported as found. This is a limit on what we know, not a finding that the charge is fine.';

// ---- ES and DE: R found the route in Amazon's FBA item package dimensions certification policy (a PDF; reached by R, not
// re-read here). The help pages for these stores could not be read (an empty page to a fetch that runs no scripts, not a login
// wall), so no deadline and no list of what to attach is stated, and no US figure is carried over. Never write that Amazon
// states no deadline: only that we could not find one and could not read the page that would state it.
export const EU_FORM_RULES = FORM_RULES;
export const NO_DEADLINE = 'Amazon\'s published policy for your store does not state a deadline that we could find, and we could not read Amazon\'s help pages for it from here. Confirm the deadline in Seller Central before you rely on it.';
const POLICY_ES = 'Amazon\'s FBA item package dimensions certification policy (a PDF, effective 5 May 2026, covering the UK, FR, IT and ES stores)';
const POLICY_DE = 'Amazon\'s German FBA item package dimensions certification policy, which applies to sellers with a registered business address in Germany';

/** Said in the same breath as a ready figure when the window is the unconfirmed one: a ready claim must not read as having time. */
export const READY_NO_DEADLINE = 'The amount is in your file. We found no deadline in Amazon\'s published policy for your store, though one may exist. Act promptly if you pursue it.';
export const ES_FORM_PACK = {
  id: 'es-dimensions-certification-policy',
  title: 'FBA item package dimensions: appeal Amazon\'s measurement (Amazon.es)',
  claimType: `${POLICY_ES} says you can appeal Amazon's measurement with the 'Remeasure FBA products and confirm fees' request: type 'remeasure' in the Seller Central search bar and follow the widget. We found no Amazon page that states a deadline or what to attach for a fee refund in Spain. Confirm in Seller Central.`,
  window: NO_DEADLINE,
  windowStatus: 'unassessed',
  required: [], requiredProducedBy: [], recommended: [], recommendedProducedBy: [], rejection: [], checkYourself: [],
  amazonDecides: [],
  sources: ['Amazon\'s FBA item package dimensions certification policy (PDF, effective 5 May 2026, https://m.media-amazon.com/images/G/02/MP/phase-3policy.pdf), as found by the research; the Spanish help pages could not be read'],
  confidence: 'The route comes from the policy document. The help pages that would state a deadline could not be read.',
  unverified: ['A deadline and what to attach were not found.'],
};

export const DE_FORM_PACK = {
  id: 'de-dimensions-certification-policy',
  title: 'FBA item package dimensions: appeal Amazon\'s measurement (Amazon.de)',
  claimType: `On amazon.de there are two published policies, and we could not confirm which one applies to your account. ${POLICY_DE} names the request 'Produkt mit Versand durch Amazon erneut messen und Gebühren bestätigen': type 'erneut messen' in the Seller Central search bar and follow the widget. ${POLICY_ES} names 'Remeasure FBA products and confirm fees' (type 'remeasure'). Neither document settles a seller registered outside Germany on amazon.de. We found no Amazon page that states what to attach for a fee refund in Germany. Confirm in Seller Central which policy applies to you.`,
  window: NO_DEADLINE,
  windowStatus: 'unassessed',
  required: [], requiredProducedBy: [], recommended: [], recommendedProducedBy: [], rejection: [], checkYourself: [],
  amazonDecides: [],
  sources: ['Amazon\'s German FBA item package dimensions certification policy (PDF, undated, https://m.media-amazon.com/images/G/02/MP/DE_final.pdf) and the FBA item package dimensions certification policy covering the UK, FR, IT and ES stores (PDF, https://m.media-amazon.com/images/G/02/MP/phase-3policy.pdf), as found by the research; the German help pages could not be read'],
  confidence: 'The route comes from the policy documents. Which one applies to an account, and any deadline, could not be confirmed.',
  unverified: ['Which policy applies to this account, a deadline and what to attach were not found.'],
};
export const EU_FORM_PACKS = { ES: ES_FORM_PACK, DE: DE_FORM_PACK };
