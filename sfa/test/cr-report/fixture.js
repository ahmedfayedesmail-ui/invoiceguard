// Canonical input for the CR contract tests. SYNTHETIC data only. No engine run: the report is
// gate-shaped by hand so the contract tests exercise the document builder, not the engine.
//
// Money is chosen so that within each currency every legitimate figure and every forbidden
// bucket sum is a distinct value:
//   EUR: claimable 412.10, needs-review 240.30, estimate 97.55
//        forbidden sums: 652.40 (c+n), 509.65 (c+e), 337.85 (n+e), 749.95 (c+n+e)
//   GBP: claimable 1,200.00, estimate 88.00
//        forbidden sum: 1,288.00 (c+e)
export const PERIOD_LABEL = '1 Sep 2026 to 31 Oct 2026';
export const PERIOD = { from: '2026-09-01', to: '2026-10-31' };
export const GENERATED_AT = '2026-11-30T05:00:00.000Z';
export const FIRM_NAME = 'SYNTHETIC FIRM TEST & CO';
export const CLIENT_NAME = 'SYNTHETIC CLIENT (not a real seller)';

// Integer minor units, per currency, per bucket. The tests derive every expectation from these.
export const BUCKETS = {
  EUR: { claimable: { minor: 41210, count: 1 }, needsReview: { minor: 24030, count: 1 }, estimate: { minor: 9755, count: 1 } },
  GBP: { claimable: { minor: 120000, count: 1 }, needsReview: { minor: 0, count: 0 }, estimate: { minor: 8800, count: 1 } },
};

export const CURRENCIES = Object.keys(BUCKETS);
export const CURRENCY_SYMBOLS = { EUR: '€', GBP: '£', USD: '$' };

/** Gate-shaped findings consistent with BUCKETS. */
export function findings() {
  return [
    { id: 'F-001', rule: 'D1', claimState: 'claimable', filingState: 'ready', money: 412.10, currency: 'EUR', title: 'synthetic claimable fee step', refs: [{ file: 'settlement-1.txt', line: 3 }] },
    { id: 'F-002', rule: 'D5', claimState: 'needs_review', money: 240.30, currency: 'EUR', title: 'synthetic duplicate line needing a person', refs: [{ file: 'settlement-1.txt', line: 7 }] },
    { id: 'F-003', rule: 'D9', claimState: 'estimate_only', extraMoney: 97.55, currency: 'EUR', title: 'synthetic surcharge estimate', refs: [{ file: 'settlement-1.txt', line: 11 }] },
    { id: 'F-004', rule: 'D1', claimState: 'claimable', filingState: 'ready', money: 1200.00, currency: 'GBP', title: 'synthetic claimable fee step (GBP)', refs: [{ file: 'settlement-2.txt', line: 3 }] },
    { id: 'F-005', rule: 'D9', claimState: 'estimate_only', extraMoney: 88.00, currency: 'GBP', title: 'synthetic surcharge estimate (GBP)', refs: [{ file: 'settlement-2.txt', line: 9 }] },
  ];
}

/** Gate-shaped report object: schemaVersion 2 with totals.byCurrency matching the findings. */
export function report() {
  const byCurrency = {};
  for (const [cur, b] of Object.entries(BUCKETS)) {
    byCurrency[cur] = {};
    for (const name of ['claimable', 'needsReview', 'estimate']) byCurrency[cur][name] = { minor: b[name].minor, count: b[name].count };
  }
  return {
    schemaVersion: 2,
    tool: { name: 'settlement-fee-auditor', version: '0.0.1-synthetic' },
    period: PERIOD,
    findings: findings(),
    totals: { byCurrency },
    generatedAt: GENERATED_AT,
  };
}

export function sources() {
  return [
    { source: 'settlement', fileName: 'settlement-1.txt', text: 'SYNTHETIC settlement file 1. Not a real marketplace file.\ntotal,1000.00\nfee,412.10\ndup,240.30\nsurcharge,97.55\n' },
    { source: 'settlement', fileName: 'settlement-2.txt', text: 'SYNTHETIC settlement file 2. Not a real marketplace file.\ntotal,2000.00\nfee,1200.00\nsurcharge,88.00\n' },
  ];
}

/** The canonical adapter input. Pass overrides for hostile names (CR6). */
export function canonicalInput(overrides = {}) {
  return {
    report: report(),
    sources: sources(),
    clientName: CLIENT_NAME,
    firmName: FIRM_NAME,
    periodLabel: PERIOD_LABEL,
    period: PERIOD,
    generatedAt: GENERATED_AT,
    ...overrides,
  };
}
