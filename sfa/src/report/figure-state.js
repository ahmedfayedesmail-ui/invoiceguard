// The check state of a figure, in the owner's own terms.
//
// He described how he decides whether to trust a number: where it came from, whether the line is provable, whether quantity,
// price, currency and period agree, whether the detail sums to the total, whether there are unexplained fees, whether it is
// duplicated or missing, and whether he can walk back and recompute it. What makes him stop trusting it: a conflict between
// source detail and total, a number with no evidence, an unknown turned into a zero, an estimate shown as confirmed, and a
// result he cannot recompute.
//
// A figure therefore carries exactly one state and, when it is not verified, the reason in one sentence:
//   verified   - every row that contributed was read exactly, the currency is assigned, and the figure is the sum of the
//                rows listed beside it, so it can be recomputed by hand;
//   unverified - the figure is real but something about its composition means it is not the whole truth, and the reason says what;
//   refused    - nothing was read that could produce this figure.
export const FIGURE_STATES = ['verified', 'unverified', 'refused'];

export function figureState({ contributed = 0, silent = [], refused = [], currencyAssigned = true, currency = null } = {}) {
  const n = (c, one, many) => `${c} ${c === 1 ? one : many}`;
  if (contributed === 0) return { state: 'refused', reason: 'No row with an amount contributed, so there is no figure here to trust.' };
  if (!currencyAssigned) return { state: 'unverified', reason: 'The currency on these rows is not an assigned code, so the amounts cannot be placed on a scale anyone can check.' };
  if (refused.length) return { state: 'unverified', reason: `${n(refused.length, 'row was', 'rows were')} refused, so this is the total of what could be read, not of the file.` };
  if (silent.length) return { state: 'unverified', reason: `${n(silent.length, 'row was', 'rows were')} read with no amount and ${silent.length === 1 ? 'is' : 'are'} not in this figure.` };
  return { state: 'verified', reason: `Every row with an amount was read exactly, and this figure is the sum of the rows listed below${currency ? ` in ${currency}` : ''}.` };
}
