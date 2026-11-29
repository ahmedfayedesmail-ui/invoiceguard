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
    for (const [cur, v] of Object.entries(r.totals.byCurrency)) { assert.equal(v.claimable.ready.minor + v.claimable.blocked.minor, toMinor(r.totalsByCurrency[cur] ?? 0, cur)); assert.equal(v.claimable.total.minor, v.claimable.ready.minor + v.claimable.blocked.minor); assert.equal(v.claimable.total.count, v.claimable.ready.count + v.claimable.blocked.count); for (const c of [v.claimable.total, v.claimable.ready, v.claimable.blocked, v.needsReview, v.estimate]) { assert.ok(Number.isInteger(c.minor) && Number.isInteger(c.count)); assert.equal(toMinor(c.money, cur), c.minor); } }
  }
});
test('rule modules never decide claimability: no rule file writes claimable, claimState or totals', () => {
  for (const dir of ['../../src/engine/rules/', '../../src/engine/derive/']) for (const f of readdirSync(new URL(dir, import.meta.url))) {
    const t = readFileSync(new URL(dir + f, import.meta.url), 'utf8'); assert.ok(!/claimable|claimState|totalsByCurrency|submitState/.test(t), `${dir}${f} must not touch claim state`);
  }
});

test('a file whose summary total cannot be read gives NO figure for its currency: the key is absent from totals.byCurrency, never a 0.00 cell', async () => {
  const { tsv, run, rep } = await import('./redteam/gen.mjs');
  const { runAudit } = await import('../../src/engine.js');
  const text = tsv(run([...rep(3, 6), ...rep(3.5, 8)], 'NOSUM', 0, 1), { sid: '5' }).split('\n').filter((_, i) => i !== 1).join('\n'); // drop the summary row
  const r = runAudit({ settlements: [text] });
  assert.equal(r.reliable, false); assert.equal(r.completenessChecked, false);
  assert.deepEqual(r.totals.byCurrency, {}); assert.deepEqual(r.totalsByCurrency, {});
  assert.ok(r.findings.length > 0 && r.findings.every((f) => f.claimState === 'unverified_file' && f.money == null || f.claimState !== 'claimable'));
});

test('every claimState the gate can set is in the one shared CLAIM_STATES list (src/contracts/errors.js), in the same order the report module lists them', async () => {
  const { CLAIM_STATES: shared } = await import('../../src/contracts/errors.js');
  const { CLAIM_STATES: viaGate } = await import('../../src/gate/apply.js');
  assert.equal(viaGate, shared, 'the gate must re-export the shared list, not copy it');
  assert.deepEqual([...shared], ['claimable', 'needs_review', 'estimate_only', 'unreliable_file', 'unverified_file', 'listing_only', 'advisory']);
  const src = (await import('node:fs')).readFileSync(new URL('../../src/gate/apply.js', import.meta.url), 'utf8');
  for (const st of ['claimable', 'needs_review', 'estimate_only', 'listing_only', 'advisory', 'unreliable_file', 'unverified_file']) assert.ok(shared.includes(st), st);
  assert.ok(!/\bconst CLAIM_STATES\s*=/.test(src));
});

test('every D5 finding says the referral category cannot be determined, with no invented category', async () => {
  const { generate } = await import('../../gen/generate.js');
  const { runAudit } = await import('../../src/engine.js');
  const g = generate({ seed: 41, periodDays: 56, faults: [{ kind: 'referral_step', sku: 'SYN-SKU-004', day: 25, rate: 25 }] });
  const d5 = runAudit({ settlements: g.files }).findings.filter((f) => f.rule === 'D5');
  assert.ok(d5.length >= 1);
  for (const f of d5) { assert.equal(f.referralCategoryStatus, 'not_determinable'); assert.equal(f.referralCategory, null); assert.equal(f.claimState, 'needs_review'); assert.ok(f.reasons.some((r) => r.code === 'HELD_REFERRAL_CATEGORY')); }
});

test('every finding states a signed netAmount and a netDirection; fee findings are charged (negative)', async () => {
  const { runAudit } = await import('../../src/engine.js'); const { tsv, run, rep } = await import('./redteam/gen.mjs');
  const r = runAudit({ settlements: [tsv(run([...rep(3, 6), ...rep(3.5, 8)], 'ND1', 0, 1))] });
  assert.ok(r.findings.length > 0);
  for (const f of r.findings) {
    assert.ok(['charged', 'credit', 'zero', 'not_stated'].includes(f.netDirection), f.id);
    const v = f.money ?? f.extraMoney; if (v != null && f.rule !== 'D7' && f.rule !== 'D8') { assert.equal(f.netAmount, -v, f.id); assert.equal(f.netDirection, 'charged'); }
  }
});
test('the gate never emits NO_MONEY_BY_DESIGN on a finding that carries money or extraMoney', async () => {
  const { cases } = await import('../integration/golden-cases.js'); const { runAudit } = await import('../../src/engine.js');
  let withMoney = 0;
  for (const c of cases()) for (const f of runAudit(c.input ?? { settlements: c.texts }).findings) {
    if (f.money != null || f.extraMoney != null) { withMoney++; assert.ok(!(f.reasons ?? []).some((x) => x.code === 'NO_MONEY_BY_DESIGN'), f.id); }
  }
  assert.ok(withMoney > 0);
});
