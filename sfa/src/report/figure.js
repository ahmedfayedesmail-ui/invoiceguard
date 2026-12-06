// The one place that decides what a finding's money figure is, in which currency, and in how many minor units.
// totals.js and fee-types.js both read it, so they can never answer the same money question two ways.
//
// Rules (owner rulings, 5 December):
// - A figure is the finding's money when that is a number, otherwise its extraMoney when that is a number. Never their sum: two money fields added
//   together would assert they are the same kind of money. If both are present and differ the finding is refused, not reconciled.
// - A money field that is not a finite number (a string, NaN, Infinity) is refused, never coerced. So is a figure that cannot be held exactly in
//   whole minor units.
// - The exponent is the ISO one (money.js exponentOf): 0 for yen, 3 for dinar, 2 otherwise. There is no x100 anywhere.
// - A currency is exactly three letters, folded to upper case. Anything else that is stated ("EURO", "E1") is refused. A currency that is not stated at all
//   is "no currency": the figure is listed, never counted, never given an exponent.
// - What counts depends on the state, the same as the gate (src/gate/apply.js): claimable money is the finding's money; needs-review is money, else
//   extraMoney; an estimate is extraMoney only. A figure of the wrong kind for its state is "none", not a number.
import { toMinor, normCurrency } from './money.js';
import { CLAIM_STATES } from '../contracts/errors.js';

/** Three letters, upper-cased, or null. */
/** Re-exported: money.js owns the currency decision. */
export { normCurrency };
const stated = (c) => c != null && String(c).trim() !== '';
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

/**
 * figureFor(finding, state) -> one of
 *   { status: 'none' }                                   no figure of the kind this state counts
 *   { status: 'refused', why }                           data that is not a valid amount or currency, said out loud
 *   { status: 'ok', currency, minor, major, source }     currency is null when the file states none; minor is then null too
 */
export function figureFor(f, state) {
  const money = f?.money, extra = f?.extraMoney;
  const hasM = money != null, hasE = extra != null;
  // Any value that is not a finite number (NaN, Infinity, -Infinity, a string, a bigint, an array) in EITHER field makes the record corrupt: counting the other field would be a silent pick (parent rulings, Dec 6: non-finite numbers, then strings).
  for (const [v, k] of [[money, 'money'], [extra, 'estimate']]) if (v != null && !(typeof v === 'number' && Number.isFinite(v))) return { status: 'refused', why: `${k === 'money' ? 'a money figure' : 'an estimate figure'} that is not a number, so it is not used` };
  if (!hasM && !hasE) return { status: 'none' };
  if (state != null && !CLAIM_STATES.includes(state)) return { status: 'refused', why: 'a finding in a state this report does not know, so its figure is not used' };
  // WHICH FIELD THE STATE READS IS DECIDED FIRST, and only that field is judged (parent ruling, 06:08). claimable reads money only;
  // estimate_only reads extraMoney only; every other state reads money, else extraMoney. A field the state does not read never refuses
  // the row: a broken or a differing extraMoney beside a claimable row's money is not a second opinion about that money.
  const field = state === 'claimable' ? 'money' : state === 'estimate_only' ? 'extraMoney' : (hasM ? 'money' : 'extraMoney');
  if (field === 'money' && !hasM) return { status: 'none' };
  if (field === 'extraMoney' && !hasE) return { status: 'none' };
  // GUARD (parent ruling 12:15, Dec 6; it supersedes the 06:08 rule for this one case). No engine path produces a finding with both money and extraMoney set to
  // different numbers (test/contracts/two-figures-guard.test.js runs the synthetic logs to show it), so this only bites a stored or imported record. Picking one of two
  // disagreeing amounts of someone's money silently is the wrong default, so the row is refused and says so. Equal values are not a conflict. Only two finite numbers are compared here, because a value
  // that is not a finite number in EITHER field has already refused the record above (non-finite numbers and strings, Dec 6 rulings), so nothing is read past.
  if (hasM && hasE && isNum(money) && isNum(extra) && money !== extra) return { status: 'refused', why: 'this record carries two different figures, so none is used' };
  const major = field === 'money' ? money : extra;
  if (!isNum(major)) return { status: 'refused', why: field === 'money' ? 'a money figure that is not a number, so it is not used' : 'an estimate figure that is not a number, so it is not used' };
  if (!stated(f.currency)) return { status: 'ok', currency: null, minor: null, major, source: field };
  const currency = normCurrency(f.currency);
  if (currency == null) return { status: 'refused', why: 'a money figure whose currency is not a three-letter code, so it is not used' };
  const minor = toMinor(major, currency);
  if (!Number.isSafeInteger(minor)) return { status: 'refused', why: `${field === 'extraMoney' ? 'an estimate figure' : 'a money figure'} that is not exact in whole minor units, so it is not used` };
  return { status: 'ok', currency, minor, major, source: field };
}
