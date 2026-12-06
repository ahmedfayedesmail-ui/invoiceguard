// A record with money and extraMoney set to two different numbers is refused in words, never one of the two picked. Equal values are not a conflict.
// The engine never produces such a record (TF-3), so the guard bites only a stored or imported one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { figureFor } from '../../src/report/figure.js';
import { generate } from '../../gen/generate.js';
import { runAudit } from '../../src/engine.js';

const f = (o) => ({ currency: 'EUR', ...o });
test('TF-1 two different numbers are refused in every state, never 5.00 or 6.00', () => {
  for (const state of ['claimable', 'needs_review', 'estimate_only']) { const r = figureFor(f({ money: 5, extraMoney: 6 }), state); assert.equal(r.status, 'refused', state); assert.equal(r.why, 'this record carries two different figures, so none is used'); assert.equal(r.minor, undefined); }
});
test('TF-2 equal figures and a lone figure are not refused by the guard; a non-number in the other field is refused by the non-number rule, not read past', () => {
  assert.equal(figureFor(f({ money: 5, extraMoney: 5 }), 'claimable').minor, 500);
  assert.equal(figureFor(f({ money: 5 }), 'claimable').minor, 500);
  assert.equal(figureFor(f({ extraMoney: 6 }), 'needs_review').minor, 600);
  assert.equal(figureFor(f({ money: 5, extraMoney: '5' }), 'claimable').status, 'refused');
});
test('TF-3 engine output over synthetic runs never carries money and extraMoney together', () => {
  const kinds = [{ kind: 'fee_step', sku: 'SYN-SKU-001', day: 10, newFee: 500 }, { kind: 'dup_line', sku: 'SYN-SKU-002', day: 12 }, { kind: 'surcharge', sku: 'SYN-SKU-001', day: 20 }, { kind: 'referral_step', sku: 'SYN-SKU-002', day: 15 }, { kind: 'global', day: 14 }, { kind: 'dim_inflate', sku: 'SYN-SKU-003', day: 9 }, { kind: 'other_lump', sku: 'SYN-SKU-001', day: 30 }];
  let findings = 0, extraOnly = 0;
  for (let seed = 1; seed <= 25; seed++) for (const faults of [[kinds[seed % 7], kinds[(seed + 2) % 7]], kinds]) {
    const g = generate({ seed, skus: 4, days: 56, periodDays: 14, ordersPerDay: 1.5, faults });
    for (const x of runAudit({ settlements: g.files.slice(0, 4), feePreview: g.feePreview }).findings) { findings += 1; if (x.extraMoney != null) extraOnly += 1; assert.ok(!(x.money != null && x.extraMoney != null), `${x.rule} ${x.id} carries both fields`); }
  }
  assert.ok(findings > 50 && extraOnly > 0, `the sample is too thin to mean anything: ${findings} findings, ${extraOnly} with extraMoney`);
});
