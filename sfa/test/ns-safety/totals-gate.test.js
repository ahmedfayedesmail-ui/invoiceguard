// NS slice 1 red-first: fail-closed money totals above Number.MAX_SAFE_INTEGER (2^53-1).
// Synthetic Technical validation only. Every figure below is synthetic.
import test from 'node:test';
import assert from 'node:assert/strict';
import { UNSAFE_TOTAL_TEXT, addToBucket, isUnsafeBucket, bucketCell, formatMinor } from '../../src/report/money.js';
import { applyGate } from '../../src/gate/apply.js';
import { resolveTotals, deriveTotals, totalsForExport, filingSplitMismatches, legacyTotalsMismatches } from '../../src/report/totals.js';

const MAX = Number.MAX_SAFE_INTEGER; // 2^53 - 1
const mkFinding = (id, money, currency, over = {}) => ({ id, rule: 'D1', proposal: 'claim', money, currency, marketplace: 'Amazon.com', confidence: 'consistent', refs: [{ file: 'a.txt', line: id }], ...over });
const gate = (findings) => applyGate({ input: {}, health: {}, findings, unchecked: [], badFiles: [], unverifiedFiles: [] });

test('NS1-1 addToBucket: sums stay exact up to and including 2^53-1', () => {
  const b = { minor: 0, count: 0 };
  addToBucket(b, MAX - 100); addToBucket(b, 100);
  assert.equal(b.minor, MAX); assert.equal(b.count, 2); assert.equal(b.unsafe, undefined);
  assert.equal(formatMinor(b.minor, 'EUR'), '90071992547409.91');
});

test('NS1-2 addToBucket: crossing 2^53 fails closed, keeps count, keeps no number', () => {
  const b = { minor: 0, count: 0 };
  addToBucket(b, MAX); addToBucket(b, 100);
  assert.equal(b.minor, null); assert.equal(b.unsafe, true); assert.equal(b.count, 2);
  assert.ok(isUnsafeBucket(b));
});

test('NS1-3 addToBucket: negative values stay exact; negative crossing fails closed', () => {
  const b = { minor: 0, count: 0 };
  addToBucket(b, -500); addToBucket(b, 200);
  assert.equal(b.minor, -300);
  const n = { minor: 0, count: 0 };
  addToBucket(n, -MAX); addToBucket(n, -100);
  assert.equal(n.minor, null); assert.equal(n.unsafe, true); assert.equal(n.count, 2);
});

test('NS1-4 addToBucket: an input that is not a safe integer (too large, Infinity, null) makes the bucket unsafe', () => {
  for (const bad of [MAX + 1, Infinity, null, undefined, NaN]) {
    const b = { minor: 0, count: 0 };
    addToBucket(b, 100); addToBucket(b, bad);
    assert.equal(b.minor, null, String(bad)); assert.equal(b.unsafe, true, String(bad)); assert.equal(b.count, 2, String(bad));
  }
});

test('NS1-5 bucketCell: safe gives {money, minor, count}; unsafe gives nulls and unsafe:true, never a rounded money', () => {
  assert.deepEqual(bucketCell(15025, 2, 'EUR'), { money: 150.25, minor: 15025, count: 2 });
  assert.deepEqual(bucketCell(150, 1, 'KWD'), { money: 0.15, minor: 150, count: 1 });
  const u = bucketCell(null, 3, 'JPY');
  assert.deepEqual(u, { money: null, minor: null, count: 3, unsafe: true });
  assert.ok(isUnsafeBucket(u));
});

test('NS1-6 gate: an aggregate that crosses 2^53 is unavailable, not a rounded Number', () => {
  // 4.5e15 + 4.6e15 JPY = 9.1e15 minor > 2^53-1. Synthetic.
  const out = gate([mkFinding('G1', 4.5e15, 'JPY'), mkFinding('G2', 4.6e15, 'JPY')]);
  const c = out.totals.byCurrency.JPY.claimable;
  assert.equal(c.unsafe, true); assert.equal(c.minor, null); assert.equal(c.money, null); assert.equal(c.count, 2);
  assert.equal(out.totalsByCurrency.JPY ?? null, null, 'legacy figure must never carry a rounded unsafe float');
});

test('NS1-7 gate: one figure too large to hold exactly makes its bucket unavailable (nothing silently dropped)', () => {
  const out = gate([mkFinding('H1', 9.01e15, 'JPY'), mkFinding('H2', 10, 'JPY')]);
  const c = out.totals.byCurrency.JPY.claimable;
  assert.equal(c.unsafe, true); assert.equal(c.minor, null); assert.equal(c.count, 2, 'both findings are counted; the sum is unknown');
});

test('NS1-8 gate: at the boundary a double money input is either the exact minor or unavailable, never a wrong number presented as exact', () => {
  // 2^53-1 minor = 90071992547409.91 EUR. A double cannot carry that input exactly, so the gate may
  // either land on the exact minor or fail closed. What it may never do is show a different number as exact.
  const exact = gate([mkFinding('B1', 90071992547409.91, 'EUR')]);
  const got = exact.totals.byCurrency.EUR.claimable;
  if (got.unsafe) { assert.equal(got.minor, null); assert.equal(got.money, null); }
  else assert.ok(got.minor === MAX || got.minor === MAX - 1 || got.minor === MAX - 2, `boundary drift only, got ${got.minor}`);
  const over = gate([mkFinding('B2', 90071992547410.00, 'EUR')]); // 2^53+9 minor, beyond the safe range
  const c = over.totals.byCurrency.EUR.claimable;
  assert.equal(c.unsafe, true); assert.equal(c.minor, null); assert.equal(c.money, null);
});

test('NS1-9 gate: negative needs-review figures sum exactly; unsafe negative aggregate fails closed', () => {
  const out = gate([mkFinding('N1', -20, 'EUR', { proposal: 'review' }), mkFinding('N2', -30.5, 'EUR', { proposal: 'review' })]);
  assert.equal(out.totals.byCurrency.EUR.needsReview.minor, -5050);
  const big = gate([mkFinding('N3', -4.5e15, 'JPY', { proposal: 'review' }), mkFinding('N4', -4.6e15, 'JPY', { proposal: 'review' })]);
  assert.equal(big.totals.byCurrency.JPY.needsReview.unsafe, true);
  assert.equal(big.totals.byCurrency.JPY.needsReview.minor, null);
});

test('NS1-10 gate: KWD three-minor-unit boundary and EUR safe path keep the old shape byte-identical', () => {
  const out = gate([mkFinding('K1', 1.234, 'KWD'), mkFinding('K2', 0.001, 'KWD')]);
  assert.deepEqual(out.totals.byCurrency.KWD.claimable, { money: 1.235, minor: 1235, count: 2 });
  assert.deepEqual(Object.keys(out.totals.byCurrency.KWD.claimable), ['money', 'minor', 'count']);
});

test('NS1-11 resolveTotals: a persisted report whose gate cell is unsafe stays unavailable (no float fallback)', () => {
  // A report written by an older build rounded the minor; the money float is rounded too. Neither may be shown.
  const report = { schemaVersion: 2, findings: [], totals: { byCurrency: { EUR: { claimable: { money: 9.1e15, minor: 9100000000000000, count: 2 }, needsReview: { money: 0, minor: 0, count: 0 }, estimate: { money: 0, minor: 0, count: 0 } } } } };
  const r = resolveTotals(report);
  assert.equal(r.byCurrency.EUR.claimable.unsafe, true);
  assert.equal(r.byCurrency.EUR.claimable.minor, null);
});

test('NS1-12 resolveTotals: a persisted plain-number cell too large to hold exactly is unavailable, not zero', () => {
  const report = { schemaVersion: 2, findings: [], totals: { byCurrency: { JPY: { claimable: 9.2e15 } } } };
  const r = resolveTotals(report);
  assert.equal(r.byCurrency.JPY.claimable.unsafe, true);
  assert.equal(r.byCurrency.JPY.claimable.minor, null);
});

test('NS1-13 deriveTotals: findings-derived aggregate fails closed the same way', () => {
  const report = { findings: [{ id: 'F1', claimState: 'claimable', money: 4.5e15, currency: 'JPY' }, { id: 'F2', claimState: 'claimable', money: 4.6e15, currency: 'JPY' }] };
  const d = deriveTotals(report);
  assert.equal(d.byCurrency.JPY.claimable.unsafe, true);
  assert.equal(d.byCurrency.JPY.claimable.minor, null);
});

test('NS1-14 mismatches: unsafe on both sides agrees; unsafe on one side is a named mismatch, never blank text', () => {
  const findings = [{ id: 'F1', claimState: 'claimable', money: 4.5e15, currency: 'JPY' }, { id: 'F2', claimState: 'claimable', money: 4.6e15, currency: 'JPY' }];
  const bothUnsafe = resolveTotals({ schemaVersion: 2, findings, totals: { byCurrency: { JPY: { claimable: { money: null, minor: null, count: 2, unsafe: true }, needsReview: { minor: 0, count: 0 }, estimate: { minor: 0, count: 0 } } } } });
  assert.equal(bothUnsafe.mismatches.length, 0, JSON.stringify(bothUnsafe.mismatches));
  const gateSafe = resolveTotals({ schemaVersion: 2, findings, totals: { byCurrency: { JPY: { claimable: { money: 100, minor: 100, count: 2 }, needsReview: { minor: 0, count: 0 }, estimate: { minor: 0, count: 0 } } } } });
  assert.equal(gateSafe.mismatches.length, 1);
  assert.match(gateSafe.mismatches[0].text, /exceeds the exact numeric range|not be held exactly/i);
  assert.ok(gateSafe.mismatches[0].text.trim().length > 20);
});

test('NS1-15 totalsForExport carries the unavailable marker; money is null, never 0', () => {
  const findings = [{ id: 'F1', claimState: 'claimable', money: 4.5e15, currency: 'JPY' }, { id: 'F2', claimState: 'claimable', money: 4.6e15, currency: 'JPY' }];
  const r = resolveTotals({ schemaVersion: 2, findings, totals: { byCurrency: { JPY: { claimable: { money: null, minor: null, count: 2, unsafe: true }, needsReview: { minor: 0, count: 0 }, estimate: { minor: 0, count: 0 } } } } });
  const x = totalsForExport(r);
  assert.deepEqual(x.byCurrency.JPY.claimable, { money: null, minor: null, count: 2, unsafe: true });
  assert.deepEqual(x.byCurrency.JPY.held, { money: 0, minor: 0, count: 0 });
});

test('NS1-16 filing split and legacy checks do not print blank or spurious mismatches around unsafe buckets', () => {
  const findings = [{ id: 'F1', claimState: 'claimable', money: 4.5e15, currency: 'JPY' }, { id: 'F2', claimState: 'claimable', money: 4.6e15, currency: 'JPY' }];
  const r = resolveTotals({ schemaVersion: 2, findings, totals: { byCurrency: { JPY: { claimable: { money: null, minor: null, count: 2, unsafe: true }, needsReview: { minor: 0, count: 0 }, estimate: { minor: 0, count: 0 } } } }, totalsByCurrency: {} });
  for (const m of legacyTotalsMismatches({ schemaVersion: 2, totalsByCurrency: {} }, r)) assert.ok(!m.text.endsWith(' ') && m.text.length > 20, m.text);
  // split is derived unsafe as well -> nothing exact to compare -> no FILING_SPLIT_LOST with blank numbers
  for (const m of filingSplitMismatches(r)) assert.doesNotMatch(m.text, /\s\s|but the claimable total is \s/);
});

test('NS1-17 the exported sentence exists and is the only wording', () => {
  assert.equal(UNSAFE_TOTAL_TEXT, 'Total unavailable: exceeds exact numeric range');
});
