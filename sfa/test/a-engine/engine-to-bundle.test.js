// A: the REAL engine output goes straight into buildBundle (no synthetic gate shape). Synthetic data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { generate } from '../../gen/generate.js';
import { runAudit } from '../../src/engine.js';
import { buildBundle, toMinor } from '../../src/report/index.js';

const g = generate({ seed: 41, periodDays: 56, faults: [{ kind: 'fee_step', sku: 'SYN-SKU-002', day: 20, newFee: 1100 }] });
const input = { settlements: g.files, feePreview: g.feePreview, declared: g.declared };
const report = runAudit(input);
const sources = g.files.map((text, i) => ({ source: 'settlement', fileName: `settlement-${i + 1}.txt`, text }))
  .concat(g.feePreview ? [{ source: 'fee_preview', fileName: 'fee-preview.txt', text: g.feePreview }] : []);

test('a clean step case: engine output builds a bundle without throwing', { todo: 'waits for D: needs report branch dafcfce (canonical totals reader) and reproduce.js reading finding.money ?? finding.extraMoney for D4; verified green with both applied in a scratch copy' }, async () => {
  const b = await buildBundle(report, { generatedAt: '2026-11-29T05:00:00.000Z', sources });
  assert.ok(b.zip.length > 0);
});
test('headline totals equal the sum of findings by state, in integer minor units, with counts', () => {
  for (const [cur, t] of Object.entries(report.totals.byCurrency)) {
    const sum = (pred) => report.findings.filter((f) => f.currency === cur && pred(f));
    const ready = sum((f) => f.claimState === 'claimable' && f.submitState === 'ready');
    const blocked = sum((f) => f.claimState === 'claimable' && f.submitState !== 'ready');
    assert.equal(t.claimable.ready.minor, ready.reduce((n, f) => n + toMinor(f.money, cur), 0));
    assert.equal(t.claimable.ready.count, ready.length);
    assert.equal(t.claimable.blocked.minor, blocked.reduce((n, f) => n + toMinor(f.money, cur), 0));
    assert.equal(t.claimable.blocked.count, blocked.length);
    const est = sum((f) => f.claimState === 'estimate_only');
    assert.equal(t.estimate.minor, est.reduce((n, f) => n + toMinor(f.extraMoney, cur), 0));
    assert.equal(t.estimate.count, est.length);
    const held = sum((f) => f.claimState === 'needs_review');
    assert.equal(t.needsReview.count, held.length);
    assert.equal(t.needsReview.minor, held.reduce((n, f) => n + toMinor(f.money ?? f.extraMoney ?? 0, cur), 0));
  }
});

const demo = generate({ seed: 7, faults: [{ kind: 'fee_step', sku: 'SYN-SKU-002', day: 20, newFee: 1100 }, { kind: 'referral_step', sku: 'SYN-SKU-004', day: 25, rate: 25 }, { kind: 'other_lump', day: 30, cents: 4250 }, { kind: 'dup_line', sku: 'SYN-SKU-005', day: 10 }, { kind: 'dim_inflate', sku: 'SYN-SKU-005', factor: 1.5 }] });
test('demo (seed 7): D1 and D4 state the gross figure before fee reversals, so each reconciles to its cited rows', () => {
  const r = runAudit({ settlements: demo.files, feePreview: demo.feePreview, declared: demo.declared });
  const D1 = r.findings.find((f) => f.rule === 'D1'), D4 = r.findings.find((f) => f.rule === 'D4');
  assert.ok(D1.refundLines > 0 && D4.refundLines > 0);
  assert.equal(D1.grossMoney, 507.6); assert.equal(D4.grossMoney, 507.6);
  assert.equal(D1.money, 479.4); assert.equal(D4.extraMoney, 479.4);
});

test('demo (seed 7): D1 and D4 expose the reversal lines they netted off (file, line, amount) reversalNetted is exactly the gap to grossMoney', () => {
  const r = runAudit({ settlements: demo.files, feePreview: demo.feePreview, declared: demo.declared });
  for (const rule of ['D1', 'D4']) {
    const f = r.findings.find((x) => x.rule === rule);
    assert.ok(f.reversalRows.length > 0 && f.reversalRowsTotal >= f.reversalRows.length);
    for (const q of f.reversalRows) { assert.ok(Number.isInteger(q.file) && Number.isInteger(q.line) && q.amount > 0); }
    assert.equal(Math.round((f.grossMoney - (f.money ?? f.extraMoney)) * 100), Math.round(f.reversalNetted * 100)); assert.ok(f.reversalAmount >= f.reversalNetted, 'reversal lines used can exceed what was netted (each line is floored at 0)');
  }
});
