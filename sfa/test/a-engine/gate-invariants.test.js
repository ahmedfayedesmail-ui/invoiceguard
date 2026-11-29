// Gate invariants (SYNTHETIC cases). The gate is the only writer of claim state and totals; estimates never reach a claimable total.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { cases } from '../integration/golden-cases.js';
import { runAudit } from '../../src/engine.js';
import { toMinor } from '../../src/contracts/currency.js';

const STATES = ['claimable', 'needs_review', 'estimate_only', 'unreliable_file', 'unverified_file', 'listing_only'];
const reports = cases().map((c) => runAudit(c.input ?? { settlements: c.texts }));

test('every finding has a closed claimState, claimable agrees with it, and a non-claimable finding carries a reason', () => {
  let n = 0;
  for (const r of reports) for (const f of r.findings) {
    n++; assert.ok(STATES.includes(f.claimState), `${f.id}: ${f.claimState}`);
    assert.equal(f.claimable, f.claimState === 'claimable');
    assert.ok(Array.isArray(f.reasons) && f.reasons.every((x) => x.code && x.text));
    if (!f.claimable) assert.ok(f.reasons.length > 0, `${f.id}: not claimable but no reason code`);
    assert.equal(f.submitState, f.claimable ? 'ready' : 'blocked');
    if (f.submitState === 'ready') assert.equal(f.submitBlockers.length, 0);
    assert.equal(f.proposal, undefined, 'a rule proposal must not leak into the report');
  }
  assert.ok(n > 20);
});
test('no estimate, comparison or unchecked finding is ever claimable, and none of their money is in a total', () => {
  for (const r of reports) {
    for (const f of r.findings) if (['D4', 'D5', 'D9', 'D3', 'D2', 'D7', 'D8'].includes(f.rule)) assert.equal(f.claimable, false, `${f.id} (${f.rule}) must not be claimable`);
    const sums = {}; for (const f of r.findings) if (f.claimState === 'claimable' && f.money) sums[f.currency] = (sums[f.currency] ?? 0) + toMinor(f.money, f.currency);
    for (const cur of new Set([...Object.keys(sums), ...Object.keys(r.totalsByCurrency)])) assert.equal(toMinor(r.totalsByCurrency[cur] ?? 0, cur), sums[cur] ?? 0, `total ${cur}`);
    for (const [cur, v] of Object.entries(r.totals.byCurrency)) { assert.equal(v.claimable.ready.minor + v.claimable.blocked.minor, toMinor(r.totalsByCurrency[cur] ?? 0, cur)); for (const c of [v.claimable.ready, v.claimable.blocked, v.needsReview, v.estimate]) { assert.ok(Number.isInteger(c.minor) && Number.isInteger(c.count)); assert.equal(toMinor(c.money, cur), c.minor); } }
  }
});
test('rule modules never decide claimability: no rule file writes claimable, claimState or totals', () => {
  for (const dir of ['../../src/engine/rules/', '../../src/engine/derive/']) for (const f of readdirSync(new URL(dir, import.meta.url))) {
    const t = readFileSync(new URL(dir + f, import.meta.url), 'utf8'); assert.ok(!/claimable|claimState|totalsByCurrency|submitState/.test(t), `${dir}${f} must not touch claim state`);
  }
});
