// Pure view model for the Portfolio screen (B8). No DOM, no I/O. It reads the portfolio queue and returns display
// strings. Every amount is the gate's own, per currency, with its state in words; estimates are marked and separate.
import { buildPortfolioQueue } from '../../src/office/portfolio-queue.js';
import { formatMinorBig } from '../../src/office/repost-scan.js';
import { moneyText, isUnsafeBucket, UNSAFE_TOTAL_TEXT } from '../../src/report/money.js';
import { clean } from '../../src/report/text.js';
import { STATE_LABEL, DISPOSITION_TEXT } from './queue-view.js';

export const RANKED_NOTE = 'Amounts are arithmetic on the client\'s own rows. Ranking is an order to read in, not a statement that anyone owes money.';
export const ESTIMATES_NOTE = 'Estimates need a table you loaded. They are not money we can point to in the client\'s files: they are never added to any figure and never ranked above an item that is arithmetic on rows.';
export const HELD_NOTE = 'These items are counted nowhere: the file did not add up to its own total, its state is not recognised, or the period is kept as a summary only. Each one says why.';
export const REPOSTS_NOTE = 'The same settlement line seen in more than one period. Each figure is an estimate only, never added to any total on this page: two real events can post identical lines, so the rows in both periods are listed for a person to check.';
const stateLabel = (s) => STATE_LABEL[s] ?? STATE_LABEL.unknown;
const clientName = (r) => clean(r.clientLabel ? `${r.clientId} ${r.clientLabel}` : r.clientId, 80);

export function rowOf(r) {
  return { key: r.key, clientId: r.clientId, periodId: r.periodId, findingKey: r.findingKey,
    valueText: r.valueMinor == null ? '—' : moneyText(r.valueMinor, r.currency) + (r.state === 'estimate_only' ? '*' : ''), hasValue: r.valueMinor != null,
    state: r.state, stateLabel: stateLabel(r.state), client: clientName(r), period: clean(r.periodLabel ?? r.periodId, 40), rule: clean(r.rule ?? '', 10),
    rowsText: r.kind === 'period' ? '—' : `${r.refsTotal} ${r.refsTotal === 1 ? 'row' : 'rows'}`,
    reason: clean(r.reason, 200),
    clockText: r.clock ? clean(r.clock.text, 240) : '—', clockVerified: !!(r.clock && r.clock.verified), clockStatus: r.clock ? r.clock.status : 'none',
    dispositionText: r.stale ? 'Open: an earlier decision no longer applies, the numbers changed' : DISPOSITION_TEXT[r.disposition] ?? r.disposition, stale: r.stale };
}

const DECIDED_LABEL = { accepted: 'accepted', dismissed: 'dismissed', filed_outside: 'filed outside', closed_reimbursed: 'closed as reimbursed' };

/** A cross-period possible re-post: estimate only, exact BigInt figure, never in any total. */
export function repostRowOf(g) {
  return { key: g.key, client: clientName(g), market: clean(g.market || '—', 40),
    valueText: formatMinorBig(g.excessMinor, g.currency) + ' ' + g.currency + '*',
    periodsText: g.periods.join(', '), rowsText: `${g.occurrences.length} lines`,
    stateLabel: 'Estimate only', label: 'Possible duplicate',
    reason: clean(g.text, 400) };
}

/** world = { clients, decisions, clockFor? }; filters = { currency? }. */
export function portfolioView(world, filters = {}) {
  const q = buildPortfolioQueue(world, filters);
  const currencies = new Set([...Object.keys(q.totalsByCurrency), ...Object.keys(q.otherCurrencies)]);
  if (q.currency) currencies.add(q.currency);
  const t = q.currency ? q.totalsByCurrency[q.currency] : null;
  const fig = (b) => (b && (b.count || isUnsafeBucket(b)) ? (isUnsafeBucket(b) ? `${UNSAFE_TOTAL_TEXT} (${b.count} ${b.count === 1 ? 'item' : 'items'})` : `${moneyText(b.minor, q.currency)} (${b.count} ${b.count === 1 ? 'item' : 'items'})`) : '—');
  const totals = [
    { id: 'claimable', label: 'Arithmetic on rows (claimable)', text: t ? fig(t.claimable) : '—' },
    { id: 'needsReview', label: 'Needs a person\'s decision', text: t ? fig(t.needsReview) : '—' },
    { id: 'estimate', label: 'Estimate (separate, never added)', text: t ? fig(t.estimate) : '—' },
  ];
  const decidedTotal = Object.values(q.decidedCounts).reduce((s, n) => s + n, 0);
  const decidedParts = Object.entries(q.decidedCounts).filter(([, n]) => n > 0).map(([k, n]) => `${DECIDED_LABEL[k]} ${n}`);
  const other = Object.entries(q.otherCurrencies).sort().map(([c, n]) => `${c} ${n}`).join(', ');
  // R1 D2: say what was NOT compared, so an empty lane never reads as "checked and clean".
  const rs = q.repostScan ?? { periodsWithoutRows: 0, notCheckable: [] };
  const notCheckedCount = (rs.periodsWithoutRows ?? 0) + (rs.notCheckable?.length ?? 0);
  const notCheckedText = !notCheckedCount ? null
    : `${notCheckedCount} period${notCheckedCount === 1 ? '' : 's'} could not be compared by the cross-period duplicate check` +
      (rs.periodsWithoutRows ? ` (${rs.periodsWithoutRows} without parsed rows stored)` : '') +
      (rs.notCheckable?.length ? ': ' + [...new Set(rs.notCheckable.map((x) => `${x.clientId ?? '?'}/${x.periodId ?? '?'}: ${x.reason}`))].slice(0, 4).join(' ') : '.') +
      ' What is shown covers only the periods that could be compared.';
  return {
    currency: q.currency, currencies: [...currencies].sort(), sortKey: q.sortKey, totals,
    ranked: q.ranked.map((r, i) => ({ ...rowOf(r), rank: i + 1 })), estimates: q.estimates.map(rowOf), held: q.held.map(rowOf),
    reposts: q.reposts.map(repostRowOf),
    repostTotalsText: Object.keys(q.repostTotalsByCurrency).length
      ? 'Across every currency, kept separate: ' + Object.entries(q.repostTotalsByCurrency).sort().map(([c, t]) => `${formatMinorBig(t.possibleExcessMinor, c)} ${c}* in ${t.groups} ${t.groups === 1 ? 'group' : 'groups'}`).join('; ') + '. Estimate only, never added to any figure on this page.'
      : null,
    repostEmpty: q.reposts.length ? null
      : notCheckedCount ? 'Nothing could be compared for this currency: ' + notCheckedText
      : 'No possible re-post across periods is visible for this currency.',
    repostNotCheckedText: q.reposts.length ? notCheckedText : null,
    repostAmbiguousText: (q.repostAmbiguous?.length ?? 0)
      ? `${q.repostAmbiguous.length} possible ${q.repostAmbiguous.length === 1 ? 'match rests' : 'matches rest'} on lines with neither a shipment id nor an item code: they cannot be told from one shipment posting in parts, so they are listed for a person to check and carry no figure of any kind.`
      : null,
    notes: { ranked: RANKED_NOTE, estimates: ESTIMATES_NOTE, held: HELD_NOTE, reposts: REPOSTS_NOTE },
    decidedText: decidedTotal ? `${decidedTotal} ${decidedTotal === 1 ? 'item has' : 'items have'} a decision and left the queue (${decidedParts.join(', ')}). ${decidedTotal === 1 ? 'It stays' : 'They stay'} in the office log.` : 'No decisions yet. Every item is listed above.',
    footer: `Showing ${q.ranked.length} open ${q.ranked.length === 1 ? 'item' : 'items'}${q.currency ? ' in ' + q.currency : ''}, ${q.estimates.length} ${q.estimates.length === 1 ? 'estimate' : 'estimates'} and ${q.held.length} held.` + (other ? ` Items in other currencies: ${other} (switch currency).` : ''),
    empty: q.ranked.length === 0 ? 'Nothing is open for this currency. Other currencies, the estimates list or the held list may have items.' : null,
  };
}
