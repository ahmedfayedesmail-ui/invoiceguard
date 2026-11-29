// W3: D9 picks the rate table per settlement row (its own posted day and marketplace), not once for the whole run.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runAudit } from '../../src/engine.js';
import { generate } from '../../gen/generate.js';
const TIERS = (k) => [{ name: 'SYN Small', maxLongestCm: 30, maxMedianCm: 20, maxShortestCm: 10, maxWeightKg: 0.6, fee: 2.5 * k }, { name: 'SYN Standard', maxLongestCm: 60, maxMedianCm: 40, maxShortestCm: 30, maxWeightKg: 2, fee: 3.5 * k }, { name: 'SYN Large', maxLongestCm: 120, maxMedianCm: 60, maxShortestCm: 60, maxWeightKg: 20, fee: 6 * k }];
const P = (id, from, to, k = 1) => ({ id, feeType: 'fulfilment', label: 'SYNTHETIC test pack, not Amazon values', source: 'synthetic test fixture', reviewedOn: from, expiresOn: to, validFrom: from, validTo: to, currency: 'EUR', marketplacePattern: 'amazon\\.', tiers: TIERS(k) });
const g = generate({ seed: 11, refundRate: 0, faults: [{ kind: 'dim_inflate', sku: 'SYN-SKU-002', factor: 2 }] });
const days = [...new Set(g.files.join('\n').split('\n').filter((l) => /SYN-SKU-002/.test(l) && /PerUnit/i.test(l)).map((l) => l.split('\t')[16]))].sort();
const first = days[0], last = days[days.length - 1], split = days[Math.floor(days.length / 2) - 1], next = days[Math.floor(days.length / 2)];
const d9 = (rulePack) => runAudit({ settlements: g.files, feePreview: g.feePreview, declared: g.declared, rulePack }).findings.find((f) => f.rule === 'D9');
const full = d9(P('full', '2026-01-01', '2027-01-01'));
test('W3-5 fixture spans at least two days with per-unit lines', () => { assert.ok(full && days.length >= 2 && split < next); });
test('W3-6 a pack that covers only the first days is used for those rows only; later rows are not given it', () => {
  const a = d9(P('early', '2026-01-01', split));
  assert.ok(a, 'estimate for the covered rows'); assert.ok(a.units > 0 && a.units < full.units, `units ${a.units} must be only the covered rows, not all ${full.units}`);
});
test('W3-7 two packs for two periods: each row is priced by its own period pack', () => {
  const a = d9(P('early', '2026-01-01', split)), b = d9(P('late', next, '2027-01-01'));
  const both = d9([P('early', '2026-01-01', split), P('late', next, '2027-01-01', 2)]);
  assert.ok(a && b && both); assert.equal(both.units, a.units + b.units);
  const d = a.extraMoney / a.units; assert.ok(Math.abs(both.extraMoney - (a.units * d + b.units * d * 2)) < 0.02, `extra ${both.extraMoney}`);
});
test('W3-8 rows outside every pack period are listed as not checked, never estimated with the nearest pack', () => {
  const r = runAudit({ settlements: g.files, feePreview: g.feePreview, declared: g.declared, rulePack: P('early', '2026-01-01', split) });
  assert.ok(r.unchecked.some((u) => u.rule === 'D9'), 'later rows are reported as not checked');
});
test('W3-9 same tier but different weight bands is not a tier crossing', () => {
  const one = { id: 'one', feeType: 'fulfilment', source: 'synthetic test fixture', reviewedOn: '2026-01-01', expiresOn: '2027-01-01', validFrom: '2026-01-01', validTo: '2027-01-01', currency: 'EUR', marketplacePattern: 'amazon\\.',
    tiers: [{ name: 'SYN One', maxLongest: 200, maxMedian: 200, maxShortest: 200, maxWeight: 20, feeBands: [{ overWeight: 0, upToWeight: 0.75, fee: 2.5 }, { overWeight: 0.75, upToWeight: 20, fee: 5 }] }] };
  const r = runAudit({ settlements: g.files, feePreview: g.feePreview, declared: g.declared, rulePack: one });
  assert.equal(r.findings.filter((f) => f.rule === 'D9').length, 0);
});
