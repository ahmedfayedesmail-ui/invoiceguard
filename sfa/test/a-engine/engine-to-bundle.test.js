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
