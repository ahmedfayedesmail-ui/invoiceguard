// Output-side statements for four assumptions in the size and weight rules (R: engine-assumptions.md rows
// 14, 15, 17 and 19). Each one says what the audit assumes or cannot tell, and ends with something the seller
// can check, so no row reads "not stated" and leaves the seller with nothing to do. These are statements about
// this tool, not about Amazon: none says what Amazon does. Keyed by rule; a rule with no entry gets none.
// SWAP WHEN oversize/lookup.js IS WIRED (R, 2026-11-29). derivedBulkyBox below is true only while nothing outside
// src/oversize imports oversize/lookup (test d-limits guards this). When it is wired, replace its text with:
//   "For EU oversize and selected-category fee types this audit classifies the size tier from your Fee Preview
//    measurements using Amazon's rate card of 2026-11-02, pages 6 and 7; where the card's Bulky row and its
//    girth test cannot both hold, it shows both fees and picks neither."
export const LIMITS = [
  { id: 'weightBasis', rules: ['D3', 'D9'], text: 'Weight basis: this audit does not know whether a fee was set on the unit weight or on the dimensional weight (length x width x height in cm, divided by 5000, whichever is greater). On the European Rate Card (footnote 4, read 2026-11-29), some categories use unit weight only.', check: 'Check which weight your fee table uses for this item before relying on the figure.' },
  { id: 'peakTable', rules: ['D3', 'D9'], text: 'Peak or non-peak table: Amazon publishes separate peak fee tables for the UK and Germany only, and the peak window ends 2027-01-14 for those two stores. We use a peak fee table where we hold one (the UK and Germany today) and assume none where we do not. If you load your own rule pack, yours is used instead and the result is an estimate.', check: 'Check the fee table for the date the charge was posted.' },
  { id: 'unitValues', rules: ['D3', 'D9'], text: 'Sizes and weights, yours and the Fee Preview\'s, are converted to cm and kg for comparison and printed in cm and kg. A row with a missing dimension or weight, or a unit this tool does not recognise, is held and not checked. For the US Fee Preview, Amazon\'s help page describes the sizes and weights as including packaging; for other stores this tool has not verified what those columns mean.', check: 'Check the unit columns in your Fee Preview file and the rows listed as not checked.' },
  { id: 'derivedBulkyBox', rules: ['D3', 'D9'], text: 'This audit does not classify items as bulky or oversize and makes no bulky-box or girth check. Any size class it shows is read from your files, not worked out by this tool.', check: 'Check the size class Seller Central shows for this item.' },
];

// The fee type of a line was not in the dictionary: the line is not a D1 fee step, so its money surfaces as unclassified lines (D7). A seller
// would read that as their own mistake unless the text says it is this tool's gap, shows the amount and count, and says how to find the rows.
export const UNMATCHED = [
  { id: 'unmatchedFeeType', rules: ['D7'], text: 'These lines carry a fee description this tool could not match to a known fee type. The gap is in this tool, not in anything you did. Any description shown with a finding has been shortened and cleaned, so read the exact text on the line itself. The amount and the line count are shown above, and the lines are listed by order and SKU where a line has them, so you can find them in your report. They are counted in what was read.', check: 'Open your settlement report, find those orders and SKUs, and read the fee description on each line yourself.' },
];

// Tolerances: the numbers are read from the engine's own report.params (previewTolPct, previewTolAbs,
// surchargeTolAbs), never retyped here. With no params the sentence says a tolerance exists and gives no number.
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const TOLERANCES = [
  { id: 'previewTolerance', rules: ['D4'], make: (p) => ({ text: `Tolerance: a difference between a charge and the Fee Preview estimate is not reported unless it exceeds ${num(p?.previewTolPct) != null ? `${p.previewTolPct} percent` : 'a set percentage'} and ${num(p?.previewTolAbs) != null ? p.previewTolAbs.toFixed(2) : 'a set amount'} per unit. A result of no difference means no difference above that tolerance, not that the amounts are equal.`, check: 'Compare small differences by hand in your own settlement and Fee Preview files.' }) },
  { id: 'surchargeTolerance', rules: ['D6'], make: (p) => ({ text: `Tolerance: a surcharge that differs from the expected amount by less than ${num(p?.surchargeTolAbs) != null ? p.surchargeTolAbs : 'a set amount'} per line is not reported. How the surcharge is rounded per line is not known to this audit.`, check: 'If your lines differ by a cent or so, check the rounding with Seller Support.' }) },
];
export function limitsFor(rule, params) {
  const r = String(rule ?? '');
  return [...LIMITS.filter((l) => l.rules.includes(r)), ...UNMATCHED.filter((l) => l.rules.includes(r)), ...TOLERANCES.filter((t) => t.rules.includes(r)).map((t) => ({ id: t.id, rules: t.rules, ...t.make(params) }))];
}
export const limitLine = (l) => `${l.text} ${l.check}`;
