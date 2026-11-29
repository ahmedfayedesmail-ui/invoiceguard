// Output-side statements for four assumptions in the size and weight rules (R: engine-assumptions.md rows
// 14, 15, 17 and 19). Each one says what the audit assumes or cannot tell, and ends with something the seller
// can check, so no row reads "not stated" and leaves the seller with nothing to do. These are statements about
// this tool, not about Amazon: none says what Amazon does. Keyed by rule; a rule with no entry gets none.
export const LIMITS = [
  { id: 'weightBasis', rules: ['D3', 'D9'], text: 'Weight basis: this audit does not know whether a fee was set on the unit weight or on the dimensional weight (length x width x height in cm, divided by 5000, whichever is greater). Some categories use unit weight only.', check: 'Check which weight your fee table uses for this item before relying on the figure.' },
  { id: 'peakTable', rules: ['D3', 'D9'], text: 'Peak or non-peak table: Amazon publishes separate peak fee tables for the UK and Germany only, and the peak window ends 2027-01-14 for those two stores. This audit does not know which table applied on the posting date unless the finding names it.', check: 'Check the fee table for the date the charge was posted.' },
  { id: 'unitValues', rules: ['D3', 'D9'], text: 'Fee Preview sizes and weights are printed as the file gives them. This report does not convert units. For the US Fee Preview, Amazon\'s help page describes the sizes and weights as including packaging. For other stores this tool has not verified what those columns mean.', check: 'Check the unit columns in your Fee Preview file before you compare a value with your own measurement.' },
  { id: 'derivedBulkyBox', rules: ['D3', 'D9'], text: 'Any bulky or oversize class here is derived by this tool, not printed on Amazon\'s rate card. The box (175 x 60 x 60 cm) was derived from the 126 kg cap. Girth is the longest side + 2 x (median + shortest side).', check: 'Check the class Seller Central shows for this item.' },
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
  return [...LIMITS.filter((l) => l.rules.includes(r)), ...TOLERANCES.filter((t) => t.rules.includes(r)).map((t) => ({ id: t.id, rules: t.rules, ...t.make(params) }))];
}
export const limitLine = (l) => `${l.text} ${l.check}`;
