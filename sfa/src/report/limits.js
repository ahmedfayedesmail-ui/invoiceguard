// Output-side statements for four assumptions in the size and weight rules (R: engine-assumptions.md rows
// 14, 15, 17 and 19). Each one says what the audit assumes or cannot tell, and ends with something the seller
// can check, so no row reads "not stated" and leaves the seller with nothing to do. These are statements about
// this tool, not about Amazon: none says what Amazon does. Keyed by rule; a rule with no entry gets none.
export const LIMITS = [
  { id: 'weightBasis', rules: ['D3', 'D9'], text: 'Weight basis: this audit does not know whether a fee was set on the unit weight or on the dimensional weight (length x width x height in cm, divided by 5000, whichever is greater). Some categories use unit weight only.', check: 'Check which weight your fee table uses for this item before relying on the figure.' },
  { id: 'peakTable', rules: ['D3', 'D9'], text: 'Peak or non-peak table: fee tables can differ in peak periods on some stores. This audit does not know which table applied on the posting date unless the finding names it, and it assumes no peak table for any store.', check: 'Check the fee table for the date the charge was posted.' },
  { id: 'unitValues', rules: ['D3', 'D9'], text: 'Fee Preview sizes and weights are printed as the file gives them, with no unit conversion. They describe the packed item, packaging included.', check: 'Check the unit columns in your Fee Preview file before you compare a value with your own measurement.' },
  { id: 'derivedBulkyBox', rules: ['D3', 'D9'], text: 'Any bulky or oversize class here is derived by this audit from size limits (175 x 60 x 60 cm and a girth of longest side + 2 x (median + shortest side)). It is not read from a published size card.', check: 'Check the class Seller Central shows for this item.' },
];

export function limitsFor(rule) {
  return LIMITS.filter((l) => l.rules.includes(String(rule ?? '')));
}
export const limitLine = (l) => `${l.text} ${l.check}`;
