import test from 'node:test';
import assert from 'node:assert/strict';
import { generate } from '../../gen/generate.js';
import { runAudit } from '../../src/engine.js';
import { reportMarkdown } from '../../src/export.js';

// B10 (round 6): detection honesty. SYNTHETIC only.
// Cases measured by the FN-hunter on the shared set (bench/fn/FN-CURVE.md section 1):
// a step whose EARLIER level is shorter than minBase is missed, and the notes around that miss were wrong or missing.

// 1. D4's not-checked reason said "The latest fee level has fewer than 3 lines" even when the short side is the EARLIER level.
test('B10 D4: when the earlier fee level is the short side, the not-checked reason names the earlier level, not the latest', () => {
  const g = generate({ seed: 7, refundRate: 0, faults: [{ kind: 'fee_step', sku: 'SYN-SKU-002', day: 2, newFee: 800 }] });
  const r = runAudit({ settlements: g.files, feePreview: g.feePreview });
  const u = r.unchecked.find((x) => x.rule === 'D4' && x.sku === 'SYN-SKU-002');
  assert.ok(u, 'D4 lists the SKU as not checked');
  assert.match(u.reason, /earlier/i);
  assert.doesNotMatch(u.reason, /latest fee level/i);
});

// 1b. The same miss with no Fee Preview was fully silent: no finding, no note. (D1 side of the same honesty bug.)
test('B10 D1: an early fee step with a short earlier level is listed as not checked even with no Fee Preview', () => {
  const g = generate({ seed: 7, refundRate: 0, faults: [{ kind: 'fee_step', sku: 'SYN-SKU-002', day: 2, newFee: 800 }] });
  const r = runAudit({ settlements: g.files });
  const u = r.unchecked.find((x) => x.rule === 'D1' && x.sku === 'SYN-SKU-002' && /earlier/i.test(x.reason));
  assert.ok(u, 'D1 lists the SKU as not checked');
  assert.ok(!('money' in u), 'a not-checked entry never carries money');
  assert.ok(!r.findings.some((f) => f.sku === 'SYN-SKU-002' && (f.rule === 'D1' || f.rule === 'D2')), 'never a finding');
});

// 2. D5 had no not-checked note at all when the earlier rate level is shorter than minBase: a silent referral miss.
test('B10 D5: a referral change with fewer than minBase earlier lines is listed as not checked', () => {
  const g = generate({ seed: 7, refundRate: 0, faults: [{ kind: 'referral_step', sku: 'SYN-SKU-002', day: 2, rate: 25 }] });
  const r = runAudit({ settlements: g.files });
  const u = r.unchecked.find((x) => x.rule === 'D5' && x.sku === 'SYN-SKU-002' && /earlier/i.test(x.reason));
  assert.ok(u, 'D5 lists the SKU as not checked');
  assert.ok(!('money' in u), 'a not-checked entry never carries money');
  assert.ok(!r.findings.some((f) => f.rule === 'D5' && f.sku === 'SYN-SKU-002'), 'never a finding');
});

// 3. A referral change on the last 1-2 lines was silently dropped. It is an unconfirmed change: listed, never money, never a finding.
test('B10 D5: a referral change on only the last 2 order lines is listed as an unconfirmed change and never flagged', () => {
  const none = runAudit({ settlements: generate({ seed: 7, refundRate: 0, faults: [] }).files });
  assert.ok(!none.unchecked.some((u) => u.rule === 'D5' && /last \d+ /.test(u.reason)), 'no entry without a change');
  const g = generate({ seed: 7, refundRate: 0, faults: [{ kind: 'referral_step', sku: 'SYN-SKU-002', day: 52, rate: 25 }] });
  const r = runAudit({ settlements: g.files });
  const u = r.unchecked.find((x) => x.rule === 'D5' && x.sku === 'SYN-SKU-002' && /last 2 /.test(x.reason));
  assert.ok(u, 'an unchecked entry names the SKU and the two lines');
  assert.match(u.reason, /too few|unconfirmed/i);
  assert.ok(!('money' in u), 'a not-checked entry never carries money');
  assert.ok(!r.findings.some((f) => f.rule === 'D5' && f.sku === 'SYN-SKU-002'), 'never a finding');
  const md = reportMarkdown(r);
  assert.match(md, /What could not be checked/);
  assert.ok(md.includes('SYN-SKU-002'), 'the report surfaces the held SKU');
});

// 4. Threshold change measured by the FN-hunter FP panels: stepPct 5 -> 4, refStepPts 1.0 -> 0.5. minBase/minRun unchanged.
test('B10 thresholds: a 4.4 percent fee step is detected under stepPct 4', () => {
  const g = generate({ seed: 7, refundRate: 0, faults: [{ kind: 'fee_step', sku: 'SYN-SKU-003', day: 20, newFee: 447 }] }); // 428 -> 447 = 4.4%
  const r = runAudit({ settlements: g.files });
  assert.ok(r.findings.some((f) => f.rule === 'D1' && f.sku === 'SYN-SKU-003'), 'a 4.4% step is a finding under stepPct 4');
});

test('B10 thresholds: a 0.75-point referral step is detected under refStepPts 0.5', () => {
  const g = generate({ seed: 7, refundRate: 0, faults: [{ kind: 'referral_step', sku: 'SYN-SKU-004', day: 25, rate: 15.75 }] }); // 15% -> 15.75%
  const r = runAudit({ settlements: g.files });
  assert.ok(r.findings.some((f) => f.rule === 'D5' && f.sku === 'SYN-SKU-004'), 'a 0.75-point step is a finding under refStepPts 0.5');
});
