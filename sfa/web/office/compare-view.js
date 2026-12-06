// Pure view model for the two-period compare. Wraps src/office/compare.js output in words. No date arithmetic here.
// A finding that is not in the later period is UNKNOWN: the compare cannot tell why, and this view never says more.
import { formatMinor } from '../../src/report/money.js';

const money = (m, c) => (m == null || !c ? 'amount not stated' : `${c} ${formatMinor(m, c)}`);
const UNAVAILABLE = 'Total unavailable: exceeds exact numeric range';
const signed = (m, c) => `${m >= 0 ? '+' : '-'}${money(Math.abs(m), c)}`;
const STATE = { claimable: 'claimable', needs_review: 'needs review', estimate_only: 'estimate only', listing_only: 'listing only', unreliable_file: 'file on hold' };
const st = (s) => STATE[s] ?? (s ?? 'not stated');
const what = (r) => `${r.rule} ${r.sku ?? 'no SKU'}`;
const NOT_FOUND = 'Not in the later period. This does not show why: the later period may not be checked for it, or may have different rules or files.';
const item = (r, extra = {}) => ({ key: r.key, rule: r.rule, sku: r.sku, currency: r.currency, validation: r.validation ?? null, ...extra });

export function compareView(c) {
  const g = { new: [], notFound: [], changedMoney: [], changedState: [], continuing: [], possibleSame: [] };
  for (const r of c.added) g.new.push(item(r, { text: `${what(r)}: new in the later period, ${money(r.moneyMinor, r.currency)}, ${st(r.claimState)}.` }));
  for (const r of c.removed) g.notFound.push(item(r, { status: 'unknown', text: `${what(r)}: ${NOT_FOUND} It was ${money(r.moneyMinor, r.currency)}, ${st(r.claimState)}, in the earlier period.` }));
  for (const x of c.changed) {
    if (x.fields.includes('money')) g.changedMoney.push(item(x.a, { text: `${what(x.a)}: ${money(x.a.moneyMinor, x.a.currency)} to ${money(x.b.moneyMinor, x.b.currency)}.`, deltaText: x.moneyDeltaMinor != null ? signed(x.moneyDeltaMinor, x.a.currency) : 'difference not shown (the currency or the amount is missing on one side)' }));
    if (x.fields.includes('claimState')) g.changedState.push(item(x.a, { text: `${what(x.a)}: ${st(x.stateMove.from)} to ${st(x.stateMove.to)}.${x.stateMove.reason ? ' ' + x.stateMove.reason : ''}` }));
  }
  for (const x of c.continuing) g.continuing.push(item(x, { text: `${what(x)}: no finding in the later period, but its rows still show the same per-unit level. ${x.text}` }));
  for (const x of c.possibleSame) g.possibleSame.push({ key: x.key, rule: x.a[0]?.rule, sku: x.a[0]?.sku ?? x.b[0]?.sku, text: `${x.a.map(what).join(', ')} and ${x.b.map(what).join(', ')} may be the same item: ${x.reason}.` });
  const cur = new Set([...Object.keys(c.periodTotals?.a ?? {}), ...Object.keys(c.periodTotals?.b ?? {})]);
  const totals = [...cur].sort().map((k) => {
    if (c.moneyDeltaUnsafeByCurrency?.[k]) return { currency: k, earlierMinor: c.periodTotals.a[k]?.total ?? null, laterMinor: c.periodTotals.b[k]?.total ?? null, deltaMinor: null, unsafe: true, text: `${k}: ${UNAVAILABLE}. The two period figures and their difference are not shown.` };
    return { currency: k, earlierMinor: c.periodTotals.a[k]?.total ?? 0, laterMinor: c.periodTotals.b[k]?.total ?? 0, deltaMinor: c.moneyDeltaMinorByCurrency[k], text: `${k}: ${money(c.periodTotals.a[k]?.total ?? 0, k)} to ${money(c.periodTotals.b[k]?.total ?? 0, k)} (${signed(c.moneyDeltaMinorByCurrency?.[k] ?? 0, k)})` };
  });
  return {
    earlier: c.periodA, later: c.periodB, summaryOnly: c.summaryOnly, totalsComparable: c.totalsComparable, notes: [...(c.hold ? [c.hold.text] : []), ...c.notes],
    totalsNote: !c.totalsComparable ? 'Money differences are shown for reference only. They are not a trend.' : c.removed.length ? 'The difference includes amounts of items that are not in the later period. Nothing shows why they are missing, so the difference is not a saving or a loss.' : '',
    groups: [['new', 'New in the later period'], ['notFound', 'Not in the later period (cause unknown)'], ['changedMoney', 'Amount changed'], ['changedState', 'State changed'], ['continuing', 'No finding, same level still in the rows'], ['possibleSame', 'Possibly the same item']].map(([id, title]) => ({ id, title, items: g[id] })),
    unchangedCount: c.unchanged.length, totals, currencyChanges: c.currencyChanges.map((x) => `${x.currency} appears only in ${x.presentIn}, not in ${x.absentIn}.`),
  };
}
/** One row per client: counts and per-currency differences, never one mixed number. cmp null = fewer than two periods. */
export function compareOverview(rows) {
  return rows.map(({ clientId, label, cmp }) => {
    if (!cmp) return { clientId, label, note: 'Compare needs two periods for this client.' };
    const v = compareView(cmp); const n = (id) => v.groups.find((x) => x.id === id).items.length;
    return { clientId, label, earlier: v.earlier, later: v.later, newCount: n('new'), notFoundCount: n('notFound'), changedMoneyCount: n('changedMoney'), changedStateCount: n('changedState'), deltaText: v.totals.map((t) => `${t.currency} ${signed(t.deltaMinor, t.currency).replace(`${t.currency} `, '')}`).join('; ') || 'no amounts', comparable: v.totalsComparable, note: v.summaryOnly ? 'A period was pruned: only summary figures are compared.' : '' };
  });
}
