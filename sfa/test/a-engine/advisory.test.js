// A: claimState "advisory" (cost-only findings FR-001, FR-007): never claimable, never in any total. Synthetic.
import test from 'node:test';
import assert from 'node:assert/strict';
import { applyGate, GATE_REASON_CODES } from '../../src/gate/apply.js';

test('an advisory proposal gets claimState advisory, no money, and adds to no bucket', () => {
  const mk = (id, rule, proposal, money) => ({ id, rule, proposal, money, currency: 'EUR', refs: [], refsFiles: [], confidence: 'depends on your numbers' });
  const findings = [mk('a', 'FR001', 'advisory', 12.5), mk('b', 'D1', 'claim', 3), mk('c', 'FR007', 'advisory', 99)];
  const out = applyGate({ input: {}, health: { dataQuality: [] }, findings, unchecked: [], badFiles: [], unverifiedFiles: [] });
  const by = Object.fromEntries(findings.map((f) => [f.id, f]));
  for (const id of ['a', 'c']) { assert.equal(by[id].claimState, 'advisory'); assert.equal(by[id].claimable, false); assert.equal(by[id].money, null); assert.ok(by[id].extraMoney > 0); }
  const t = out.totals.byCurrency.EUR;
  assert.equal(t.claimable.minor, 300);
  assert.equal(t.needsReview.count + t.estimate.count, 0);
});

test('a claimable proposal with no recognised confidence label is held, not claimable, and not in the claimable total', () => {
  const mk = (id, confidence) => ({ id, rule: 'D1', proposal: 'claim', money: 3, currency: 'EUR', refs: [], refsFiles: [], confidence });
  const findings = [mk('ok', 'depends on your numbers'), mk('odd', 'we are very sure'), mk('none', undefined)];
  const out = applyGate({ input: {}, health: { dataQuality: [] }, findings, unchecked: [], badFiles: [], unverifiedFiles: [] });
  const by = Object.fromEntries(findings.map((f) => [f.id, f]));
  assert.equal(by.ok.claimState, 'claimable');
  for (const id of ['odd', 'none']) { assert.equal(by[id].confidenceCode, 'unspecified'); assert.equal(by[id].claimState, 'needs_review'); assert.ok(by[id].reasons.some((r) => r.code === 'HELD_CONFIDENCE_UNSPECIFIED')); }
  assert.equal(out.totals.byCurrency.EUR.claimable.minor, 300);
  assert.equal(out.totals.byCurrency.EUR.needsReview.minor, 600);
});

test('money that rests on one of our rate packs is never claimable, whatever a rule proposes', () => {
  const mk = (id, extra) => ({ id, rule: 'D1', proposal: 'claim', money: 3, currency: 'EUR', refs: [], refsFiles: [], confidence: 'depends on your numbers', ...extra });
  const findings = [mk('own'), mk('pack', { packId: 'p/1' })];
  const out = applyGate({ input: {}, health: { dataQuality: [] }, findings, unchecked: [], badFiles: [], unverifiedFiles: [] });
  const by = Object.fromEntries(findings.map((f) => [f.id, f]));
  assert.equal(by.own.claimState, 'claimable');
  assert.equal(by.pack.claimState, 'needs_review'); assert.equal(by.pack.claimable, false); assert.ok(by.pack.reasons.some((r) => r.code === 'HELD_PACK_DERIVED'));
  assert.equal(out.totals.byCurrency.EUR.claimable.minor, 300); assert.equal(out.totals.byCurrency.EUR.needsReview.minor, 300);
});

test('every reason code the gate source can emit is in GATE_REASON_CODES, and the set is frozen', async () => {
  const fs = await import('node:fs'); const src = fs.readFileSync('src/gate/apply.js', 'utf8');
  const found = new Set([...src.matchAll(/(?:\['|code: ')([A-Z][A-Z_0-9]+)'/g)].map((m) => m[1]));
  for (const c of found) assert.ok(GATE_REASON_CODES[c], c);
  assert.ok(Object.isFrozen(GATE_REASON_CODES));
  const f = { id: 'x', rule: 'D1', proposal: 'claim', money: 3, currency: 'EUR', refs: [], refsFiles: [], confidence: 'depends on your numbers' };
  assert.doesNotThrow(() => applyGate({ input: {}, health: { dataQuality: [] }, findings: [f], unchecked: [], badFiles: [], unverifiedFiles: [] }));
});
