// The US weight and dimensions claim page, as far as it was read. R read the page on 2026-11-29 from a search
// excerpt (the page itself returns only a shell), see docs/research/claim-ids-by-rule.md on feat/sfa-v2-rules.
// Only what the page says is stated as what the form asks for. The charge by date, ASIN or FNSKU, the fee type and
// amount, "which value you believe is wrong", shipment IDs and photos come from forum posts and are NOT here.
// No D1 to D9 finding needs the seller to obtain an ID.
//
// This is the one place these sentences live. claim-checklist.js builds the US pack for D1, D3 and D9 from it.
export const FORM_SOURCE = 'https://sellercentral.amazon.com/help/hub/reference/external/GL7U4JFSDXUTQAJ?locale=en-US';
export const FORM_PACK_ID = 'us-fba-weight-dimensions-page';
export const FORM_ACCESSED_ON = '2026-11-29';
export const FORM_RULES = ['D1', 'D3', 'D9'];
export const FORM_WINDOW_DAYS = 90;

export const FORM_PACK = {
  id: FORM_PACK_ID,
  title: 'FBA fees reimbursement: weight and dimensions',
  claimType: 'Open a research request with Selling Partner Support, type "remeasure" in the search box and follow the widget. Amazon reimburses only fees it confirms were charged on inaccurate weight or dimensions, and where your measurement and Amazon\'s differ, Amazon\'s governs. Confirm the current rules in Seller Central: Amazon\'s policy changes and your own account is authoritative.',
  window: 'Within 90 days of the date the fee was charged.',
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
  rejection: [
    'One claim per fee charge. More claims for the same charge are declined.',
  ],
  // Eligibility cannot be told from a settlement file. They are conditions to check, never a statement that a finding is eligible.
  checkYourself: [
    'the monthly remeasurement request limit has not been exceeded',
    'at least one unit is in a fulfilment centre',
    'the product has not already been remeasured twice in the past 60 days',
  ],
  amazonDecides: [
    { text: 'Amazon reimburses only fees it confirms were charged on inaccurate weight or dimensions. Where your measurement and Amazon\'s differ, Amazon\'s measurement governs.', source: FORM_SOURCE },
  ],
  sources: [`${FORM_SOURCE} (a search excerpt of this page, read ${FORM_ACCESSED_ON}; the full page was not retrievable)`],
  confidence: 'Statements from a search excerpt of the page, not the full page. The page has no publication date.',
  unverified: ['The full page text was not read.'],
};

export const NOT_STATED = 'The claim requirements for this finding are not stated here: we could not find a documented way to claim it. The money is reported as found. This is a limit on what we know, not a finding that the charge is fine.';
