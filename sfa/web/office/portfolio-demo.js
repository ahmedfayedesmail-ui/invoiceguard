// Deterministic SYNTHETIC multi-period workspace for the Portfolio demo and its tests.
import { sumText } from '../../src/report/money.js';
// Nothing here is a real seller, file, fee or window. Markets are synthetic labels; only 'ES' gets a demo window,
// so 'DE' rows show that the window is not verified.
const RULES = ['D1', 'D2', 'D4', 'D5', 'D7', 'D8'];
function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; }; }

// One SYNTHETIC cross-period re-post for the demo: the same order line appears in the 2026-08 and the 2026-10
// settlement rows of C-101. It shows the Possible-duplicates lane: estimate only, never in a total.
const DEMO_REPOST_LINE = { type: 'Order', orderId: 'HO-SYN-00001', orderItemCode: 'OI000001', shipmentId: 'SH000001', marketplace: 'ES', sku: 'SYN-SKU-0', amountType: 'ItemFees', desc: 'FBAPerUnitFulfillmentFee', amount: -4.2, qty: 1, currency: 'EUR' };
const demoRows = (periodIdx) => [
  { ...DEMO_REPOST_LINE, file: 0, line: 10, day: '2026-08-12' }, // the re-post: identical, later file
  { ...DEMO_REPOST_LINE, orderId: 'HO-SYN-00002', orderItemCode: 'OI000002', amount: periodIdx === 0 ? -4.2 : -4.95, file: 0, line: 11, day: periodIdx === 0 ? '2026-08-13' : '2026-10-14' }, // control: the fee changed, NOT a re-post
];

function findingsFor(r, clientIdx, periodTag, count, currency) {
  const out = [];
  for (let i = 0; i < count; i++) {
    const roll = r(); const state = roll < 0.42 ? 'claimable' : roll < 0.6 ? 'needs_review' : roll < 0.72 ? 'estimate_only' : roll < 0.82 ? 'listing_only' : roll < 0.9 ? 'unreliable_file' : 'claimable';
    const amount = Math.round(r() * 1200000) / 100; const rule = RULES[Math.floor(r() * RULES.length)];
    const rows = 2 + Math.floor(r() * 5); const refs = Array.from({ length: rows }, (_, k) => ({ file: 0, line: 20 + i * 10 + k }));
    const id = `${rule}:SYN-SKU-${clientIdx}-${periodTag}-${i}:${currency}`;
    const f = { id, rule, kind: 'synthetic', sku: `SYN-SKU-${clientIdx}-${periodTag}-${i}`, currency, units: rows * 3, title: `SYN-SKU-${clientIdx}-${periodTag}-${i}: synthetic fee pattern`, formula: `sum over ${rows} synthetic fee lines of units x (charged - earlier) = ${sumText(amount, currency)} ${currency}`, refs, refsTotal: rows, claimState: state, claimable: state === 'claimable', reasons: state === 'needs_review' ? [{ code: 'NEEDS_REVIEW', text: 'One condition needs a person to decide before the figure is used.' }] : [], doesNotProve: 'That the amount is owed, or that the change was an error. Synthetic demo data.', evidenceClass: null };
    if (state === 'estimate_only') { f.money = null; f.extraMoney = amount; } else if (state === 'listing_only') { f.money = null; f.currency = null; } else f.money = amount;
    out.push(f);
  }
  return out;
}

/** Clients in the workspace shape the portfolio queue reads: { clientId, label, market, periods: [{...}] }. */
export function demoWorkspace({ seed = 13 } = {}) {
  const r = rng(seed);
  const defs = [
    { clientId: 'C-101', label: 'Acme (synthetic)', market: 'ES', currency: 'EUR', periods: [['2026-08', 4], ['2026-10', 8]] },
    { clientId: 'C-102', label: 'Bolt (synthetic)', market: 'DE', currency: 'EUR', periods: [['2026-10', 7]] },
    { clientId: 'C-103', label: 'Cato (synthetic)', market: 'ES', currency: 'EUR', periods: [['2026-06', 0], ['2026-10', 6]] },
    { clientId: 'C-104', label: 'Dune (synthetic)', market: 'DE', currency: 'GBP', periods: [['2026-10', 5]] },
  ];
  return defs.map((d, ci) => ({
    clientId: d.clientId, label: d.label, market: d.market,
    periods: d.periods.map(([tag, n], pi) => {
      if (n === 0) return { periodId: tag, label: tag, runId: `run-${ci}-${pi}`, ruleVersion: 'demo-rv1', snapshot: 'pruned', prunedReason: 'retention: only the latest 3 periods are kept in full', report: null };
      const rows = d.clientId === 'C-101' ? demoRows(pi) : undefined; // only C-101 carries demo settlement rows
      return { periodId: tag, label: tag, order: pi, runId: `run-${ci}-${pi}`, ruleVersion: 'demo-rv1', snapshot: 'full', report: { ok: true, reliable: true, findings: findingsFor(r, ci, tag, n, d.currency), explained: [], unchecked: [], health: {} }, rows };
    }),
  }));
}
