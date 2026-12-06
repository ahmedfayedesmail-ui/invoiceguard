// C4 challenger vs B4 cross-period intelligence. SYNTHETIC data only. Red-first attacks on the claims of
// src/office/finding-key.js, compare.js, fee-history.js, portfolio.js (see docs/ws/c4/NOTES.md).
// Every test here names the claim it attacks. Tests that fail on this head are real findings, stated in the report.
import test from 'node:test';
import assert from 'node:assert/strict';
import { generate } from '../../gen/generate.js';
import { runAudit } from '../../src/engine.js';
import { findingKey } from '../../src/office/finding-key.js';
import { compare } from '../../src/office/compare.js';
import { feeLevelDigest, feeTimeline } from '../../src/office/fee-history.js';
import { clientTrend, repeatProblems, marketWideSteps } from '../../src/office/portfolio.js';

// A synthetic settlement row for the digest (ItemFees per-unit fulfilment fee, the shape parseSettlement emits).
const feeRow = (line, day, amount, qty, file = 0) => ({
  amountType: 'ItemFees', desc: 'FBAPerUnitFulfillmentFee', type: 'Order',
  orderId: 'O' + line, orderItemCode: 'I' + line, sku: 'S',
  amount, qty, currency: 'EUR', marketplace: 'm', day, line, file,
});

// ---- 1. D2: two different schedule-change events must not share one identity ----
const d2 = (day, skus, refsTotal) => ({
  id: `D2:*:${day}:EUR|amazon.de`, rule: 'D2', marketplace: 'amazon.de', currency: 'EUR', sku: null,
  skus, firstDay: day, money: null, extraMoney: 100, refsTotal, claimState: 'listing_only',
});

test('C4-1 D2: different schedule-change events (different day, different SKUs) share one key and compare joins them', () => {
  const a = d2('2026-01-10', ['S1', 'S2', 'S3'], 40);
  const b = d2('2026-02-20', ['S7', 'S8'], 40);
  assert.notEqual(findingKey(a).key, findingKey(b).key,
    'a January schedule change and a February schedule change are different events and must not share an identity');
  const r = compare({ periodId: 'A', findings: [a] }, { periodId: 'B', findings: [b] });
  assert.equal(r.unchanged.length + r.changed.length, 0, 'a new schedule change is not the old one "changed"');
  assert.equal(r.possibleSame.length, 1, 'same rule and scope, different event: the weaker tier is the honest label');
});

test('C4-1 engine-backed D2: two real global-step events from the engine share one key', () => {
  const gA = generate({ seed: 11, skus: 5, days: 56, periodDays: 14, ordersPerDay: 3, faults: [{ kind: 'global_step', day: 10, pct: 20 }] });
  const gB = generate({ seed: 11, skus: 5, days: 56, periodDays: 14, ordersPerDay: 3, faults: [{ kind: 'global_step', day: 40, pct: 35 }] });
  const A = { periodId: 'A', findings: runAudit({ settlements: [gA.files[0], gA.files[1]] }).findings };
  const B = { periodId: 'B', findings: runAudit({ settlements: [gB.files[2], gB.files[3]] }).findings };
  const d2a = A.findings.filter((f) => f.rule === 'D2'), d2b = B.findings.filter((f) => f.rule === 'D2');
  assert.equal(d2a.length, 1); assert.equal(d2b.length, 1);
  assert.notEqual(d2a[0].firstDay, d2b[0].firstDay, 'two different schedule-change days');
  const r = compare(A, B);
  assert.equal(r.unchanged.length + r.changed.length, 0,
    'the September +20% schedule change and the October +35% schedule change are different events, not one event that changed');
});

test('C4-1 control D2: the same event keeps one key across windows (stability must survive the fix)', () => {
  const a = d2('2026-01-10', ['S1', 'S2', 'S3'], 40);
  const b = d2('2026-01-10', ['S1', 'S2', 'S3'], 55); // wider window, more rows
  assert.equal(findingKey(a).key, findingKey(b).key);
});

// ---- 2. D7: different line groups behind one description label must not share one identity ----
const d7 = (amountType, label, refsTotal, missingForCheck = null) => ({
  id: `D7:${label}:2026-01-01`, rule: 'D7', sku: null, marketplace: 'm', currency: 'EUR',
  amountType, descriptionLabel: label, missingForCheck, money: null, refsTotal, claimState: 'listing_only',
});

test('C4-2 D7: same descriptionLabel, different amount type -> same key, compare says "unchanged" for different line populations', () => {
  const a = d7('ItemFees', 'Storage Fee', 12);
  const b = d7('Other', 'Storage Fee', 12);
  assert.notEqual(findingKey(a).key, findingKey(b).key,
    'ItemFees "Storage Fee" lines and Other "Storage Fee" lines are different groups of rows');
  const r = compare({ periodId: 'A', findings: [a] }, { periodId: 'B', findings: [b] });
  assert.equal(r.unchanged.length, 0, 'a different population of lines is not "unchanged"');
});

test('C4-2b D7: same label, different hold reason (checkable vs no SKU) -> same key', () => {
  const a = d7('ItemFees', 'Storage Fee', 12, null);
  const b = d7('ItemFees', 'Storage Fee', 12, 'no_sku');
  assert.notEqual(findingKey(a).key, findingKey(b).key,
    'lines that cannot be checked for lack of a SKU are a different finding from checkable lines');
});

// ---- 3. D10: the order line is the identity; incidental row fields flickering between files is the same event ----
// Engine facts (rules/d10-refund-fee.js): the group key is orderId|orderItemCode|sku, the id is `D10:${k}:${fee.day}`,
// the finding sku is fee.sku || null, and currency is null when the file's currency was assumed.
const d10 = (id, sku, currency) => ({
  id, rule: 'D10', marketplace: 'm', currency, sku,
  firstDay: '2026-01-05', money: null, refsTotal: 3, claimState: 'listing_only',
});

test('C4-3 D10: same order line with the fee-row SKU present in one file and absent in another -> removed + added', () => {
  const a = d10('D10:O-1|I-1|S1:2026-01-05', 'S1', 'EUR');
  const b = d10('D10:O-1|I-1|:2026-01-05', null, 'EUR');
  assert.equal(findingKey(a).key, findingKey(b).key,
    'an order line is one purchased item; a fee row without a SKU is the same refund-fee event');
  const r = compare({ periodId: 'A', findings: [a] }, { periodId: 'B', findings: [b] });
  assert.equal(r.added.length + r.removed.length, 0, 'one event must not show as removed plus added');
});

test('C4-3b D10: same event, currency read in one file and assumed in another -> removed + added', () => {
  const a = d10('D10:O-1|I-1|S1:2026-01-05', 'S1', 'EUR');
  const b = d10('D10:O-1|I-1|S1:2026-01-05', 'S1', null);
  assert.equal(findingKey(a).key, findingKey(b).key,
    'a missing currency column in one file does not make a different refund-fee event');
});

// ---- 4. compare: a step-rule removal the later period cannot evidence is not a plain removal ----
test('C4-4 compare: D5 absent from the later window for lack of baseline must not read as a plain removal', () => {
  const d5 = {
    id: 'D5:S:2026-01-10', rule: 'D5', sku: 'S', marketplace: 'm', currency: 'EUR',
    firstDay: '2026-01-10', baselineRatePct: 15, newRatePct: 18, money: 40, refsTotal: 30, claimState: 'needs_review',
  };
  // Period B has data (an FBA digest) but nothing that can evidence a referral rate level.
  const digest = feeLevelDigest([feeRow(2, '2026-02-01', -3.95, 1), feeRow(3, '2026-02-02', -3.95, 1), feeRow(4, '2026-02-03', -3.95, 1)], {});
  const r = compare({ periodId: 'A', findings: [d5] }, { periodId: 'B', findings: [], digest });
  assert.ok(!r.removed.some((x) => x.rule === 'D5' && !x.noEvidence),
    'the fee-level digest says nothing about referral rates: removal is unknown, not established');
});

// ---- 5. feeTimeline: a zero earlier level must not produce a non-finite ratio ----
test('C4-5 feeTimeline: earlier level 0 (sub-cent per-unit fee) -> ratio must be finite or null, never Infinity', () => {
  const low = [1, 2, 3, 4, 5].map((i) => feeRow(i, '2026-01-0' + i, -0.01, 10)); // per unit 0.001 -> level 0 minor
  const high = [6, 7, 8, 9, 10].map((i) => feeRow(i, '2026-02-0' + (i - 5), -3.95, 1)); // level 395 minor
  const A = { periodId: 'A', order: 0, digest: feeLevelDigest(low, {}) };
  const B = { periodId: 'B', order: 1, digest: feeLevelDigest(high, {}) };
  const t = feeTimeline([A, B]);
  assert.equal(t.boundaryChanges.length, 1);
  const b = t.boundaryChanges[0];
  assert.ok(b.ratio === null || Number.isFinite(b.ratio),
    'ratio ' + b.ratio + ' is not a JSON number: canonical() throws on it and JSON.stringify turns it into null');
});

// ---- 6. feeTimeline: unknown order must not be treated as adjacent ----
test('C4-6 feeTimeline: periods without an integer order are not adjacent, and no estimate is produced', () => {
  const low = [1, 2, 3, 4, 5].map((i) => feeRow(i, '2026-01-0' + i, -3.95, 1));
  const high = [6, 7, 8, 9, 10].map((i) => feeRow(i, '2026-04-0' + (i - 5), -4.50, 1));
  const A = { periodId: 'jan', digest: feeLevelDigest(low, {}) }; // no order: adjacency unknown
  const B = { periodId: 'apr', digest: feeLevelDigest(high, {}) };
  const t = feeTimeline([A, B]);
  assert.equal(t.boundaryChanges.length, 1);
  assert.equal(t.boundaryChanges[0].adjacentPeriods, false, 'array position is not evidence that two periods are consecutive');
  assert.equal(t.boundaryChanges[0].estimate, null, 'no estimate across a gap of unknown size');
});

// ---- 7. repeatProblems: estimate money is dropped from the output; the estimate label is hardcoded to D4 ----
const finding = (rule, extra, claimState) => ({
  id: rule + ':x', rule, marketplace: 'm', currency: 'EUR', feeLine: 'FBA', sku: 's',
  money: claimState === 'estimate_only' ? null : extra, extraMoney: claimState === 'estimate_only' ? extra : undefined,
  claimState, confidence: 'consistent', newPerUnit: 5,
});
const oneClient = (id, fs) => ({ clientId: id, periods: [{ periodId: 'p', order: 1, findings: fs }] });

test('C4-7 repeatProblems: estimate money (extraMoney after the gate) must be visible as its own labelled total', () => {
  const r = repeatProblems([oneClient('A', [finding('D4', 50, 'estimate_only')]), oneClient('B', [finding('D4', 70, 'estimate_only')]), oneClient('C', [finding('D4', 30, 'estimate_only')])]);
  assert.equal(r.length, 1);
  assert.equal(r[0].totalMinor, 0, 'estimate money never enters the money total');
  assert.equal(r[0].estimateMinor, 15000, 'the estimate is shown as its own labelled total, not dropped');
  assert.equal(r[0].totalIsEstimate, true);
});

test('C4-7b repeatProblems: an all-estimate D6 group is not labelled estimate today', () => {
  const r = repeatProblems([oneClient('A', [finding('D6', 50, 'estimate_only')]), oneClient('B', [finding('D6', 70, 'estimate_only')])]);
  assert.equal(r.length, 1);
  assert.equal(r[0].totalIsEstimate, true, 'every item in the group is estimate_only: the group total is an estimate');
  assert.equal(r[0].estimateMinor, 12000);
});

test('C4-7 control repeatProblems: currencies are never merged into one group', () => {
  const eur = finding('D1', 50, 'claimable');
  const gbp = { ...finding('D1', 50, 'claimable'), currency: 'GBP' };
  assert.equal(repeatProblems([oneClient('A', [eur]), oneClient('B', [gbp])]).length, 0);
});

// ---- 8. compare: a quadrupled estimate is not "unchanged" ----
test('C4-8 compare: an estimate-only finding whose estimate quadruples must not read "unchanged"', () => {
  const d9 = (extra) => ({
    id: 'D9:S', rule: 'D9', sku: 'S', marketplace: 'm', currency: 'EUR',
    tierFromFeePreview: 'Large', tierFromYourMeasurements: 'Small',
    money: null, extraMoney: extra, refsTotal: 20, claimState: 'estimate_only', firstDay: '2026-01-05',
  });
  const r = compare({ periodId: 'A', findings: [d9(1000)] }, { periodId: 'B', findings: [d9(4000)] });
  assert.equal(r.unchanged.length, 0, 'a quadrupled estimate is not unchanged');
  assert.equal(r.changed.length, 1, 'the estimate delta is shown (per currency, never summed with money)');
});

// ---- 9. clientTrend: non-finite money must not produce non-finite output ----
test('C4-9 clientTrend: a huge money value (JSON-legit 1e308) must not yield Infinity in the abnormal list', () => {
  const client = { clientId: 'C', periods: [10, 12, 11, 9, 13, 1e308].map((m, i) => ({ periodId: 'p' + i, order: i, findings: [{ rule: 'D1', currency: 'EUR', money: m }] })) };
  const t = clientTrend(client);
  for (const a of t.abnormal) {
    assert.ok(Number.isFinite(a.valueMinor) && Number.isFinite(a.robustZ) && Number.isFinite(a.baselineMedianMinor),
      'Infinity here breaks canonical JSON on workspace save');
  }
});

// ---- 11. D6: the seller-loaded rate is the event, and it is in neither the key nor the rule version ----
test('C4-11 D6: surcharge figures under different seller-loaded rates share one key, join as "unchanged", no banner', () => {
  const d6 = (day, rateSource, refsTotal) => ({
    id: `D6:S:${day}`, rule: 'D6', marketplace: 'm', currency: 'EUR', sku: 'S', firstDay: day,
    rateSource, money: null, extraMoney: 100, refsTotal, claimState: 'estimate_only',
  });
  const a = d6('2026-01-05', 'seller note: 3% from 2026-01-01', 20);
  const b = d6('2026-02-10', 'seller note: 5% from 2026-02-01', 20);
  assert.notEqual(findingKey(a).key, findingKey(b).key, 'a figure against a 3% rate and a figure against a 5% rate are different events');
  const r = compare({ periodId: 'A', findings: [a], ruleVersion: 'v1' }, { periodId: 'B', findings: [b], ruleVersion: 'v1' });
  assert.equal(r.ruleVersionChanged, false, 'documented: ruleVersion does not cover the seller-loaded surcharge rate');
  assert.equal(r.unchanged.length + r.changed.length, 0, 'a different rate under the same SKU is not the same item');
  assert.equal(r.possibleSame.length, 1);
});

// ---- 12. marketWideSteps: the luck check spreads events uniformly, but period-boundary detection pins events to a shared calendar edge ----
test('C4-12 marketWide: independent steps pinned to a shared settlement edge are reported as one market-wide cluster', () => {
  const DAY = 86400000, d = (s) => Date.parse(s + 'T00:00:00Z');
  // Five clients, each with an INDEPENDENT step (different SKUs, no shared cause), every one detected as a
  // period-boundary interval spanning the same shared settlement edge (the periods end on the same days for all sellers).
  const edge = (c) => ({ clientId: c, sku: 'SKU-' + c, marketplace: 'm', currency: 'EUR', feeLine: 'FBA', from: d('2026-01-13'), to: d('2026-01-16'), ratio: 1.08, source: 'period_boundary' });
  const noise = Array.from({ length: 15 }, (_, i) => ({ clientId: 'N' + i, sku: 's', marketplace: 'm', currency: 'EUR', feeLine: 'FBA', from: d('2026-01-01') + ((i * 53) % 70) * DAY, to: d('2026-01-01') + ((i * 53) % 70) * DAY, ratio: 1.2 + (i % 5) * 0.07, source: 'engine_D1' }));
  const r = marketWideSteps([...Array.from({ length: 5 }, (_, i) => edge('S' + i)), ...noise]);
  assert.equal(r.length, 0,
    'the null model assumes uniform days; boundary-detected events are pinned to shared period edges, so a calendar coincidence passes the luck check');
});

// ---- 10. control: sub-minor level jitter downgrades to possibleSame, never added+removed ----
test('C4-10 control compare: D1 level jitter below one minor unit (r4 aggregate drift) lands in possibleSame', () => {
  const f = (lvl) => ({ id: 'x' + lvl, rule: 'D1', sku: 'S', currency: 'EUR', marketplace: 'm', feeLine: 'F', newPerUnit: lvl, money: 10, firstDay: '2026-01-05', refsTotal: 3 });
  const r = compare({ periodId: 'A', findings: [f(4.0049)] }, { periodId: 'B', findings: [f(4.0051)] });
  assert.equal(r.added.length + r.removed.length, 0);
  assert.equal(r.possibleSame.length, 1);
});
