// A: claimState "advisory" (cost-only findings FR-001, FR-007): never claimable, never in any total. Synthetic.
import test from 'node:test';
import assert from 'node:assert/strict';
import { applyGate, GATE_REASON_CODES } from '../../src/gate/apply.js';

test('an advisory proposal gets claimState advisory, no money, and adds to no bucket', () => {
  const mk = (id, rule, proposal, money) => ({ id, rule, proposal, money, currency: 'EUR', marketplace: 'Amazon.com', refs: [], refsFiles: [], confidence: 'depends on your numbers' });
  const findings = [mk('a', 'FR001', 'advisory', 12.5), mk('b', 'D1', 'claim', 3), mk('c', 'FR007', 'advisory', 99)];
  const out = applyGate({ input: {}, health: { dataQuality: [] }, findings, unchecked: [], badFiles: [], unverifiedFiles: [] });
  const by = Object.fromEntries(findings.map((f) => [f.id, f]));
  for (const id of ['a', 'c']) { assert.equal(by[id].claimState, 'advisory'); assert.equal(by[id].claimable, false); assert.equal(by[id].money, null); assert.ok(by[id].extraMoney > 0); }
  const t = out.totals.byCurrency.EUR;
  assert.equal(t.claimable.minor, 300);
  assert.equal(t.needsReview.count + t.estimate.count, 0);
});

test('a claimable proposal with no recognised confidence label is held, not claimable, and not in the claimable total', () => {
  const mk = (id, confidence) => ({ id, rule: 'D1', proposal: 'claim', money: 3, currency: 'EUR', marketplace: 'Amazon.com', refs: [], refsFiles: [], confidence });
  const findings = [mk('ok', 'depends on your numbers'), mk('odd', 'we are very sure'), mk('none', undefined)];
  const out = applyGate({ input: {}, health: { dataQuality: [] }, findings, unchecked: [], badFiles: [], unverifiedFiles: [] });
  const by = Object.fromEntries(findings.map((f) => [f.id, f]));
  assert.equal(by.ok.claimState, 'claimable');
  for (const id of ['odd', 'none']) { assert.equal(by[id].confidenceCode, 'unspecified'); assert.equal(by[id].claimState, 'needs_review'); assert.ok(by[id].reasons.some((r) => r.code === 'HELD_CONFIDENCE_UNSPECIFIED')); }
  assert.equal(out.totals.byCurrency.EUR.claimable.minor, 300);
  assert.equal(out.totals.byCurrency.EUR.needsReview.minor, 600);
});

test('money that rests on one of our rate packs is never claimable, whatever a rule proposes', () => {
  const mk = (id, extra) => ({ id, rule: 'D1', proposal: 'claim', money: 3, currency: 'EUR', marketplace: 'Amazon.com', refs: [], refsFiles: [], confidence: 'depends on your numbers', ...extra });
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
  const f = { id: 'x', rule: 'D1', proposal: 'claim', money: 3, currency: 'EUR', marketplace: 'Amazon.com', refs: [], refsFiles: [], confidence: 'depends on your numbers' };
  assert.doesNotThrow(() => applyGate({ input: {}, health: { dataQuality: [] }, findings: [f], unchecked: [], badFiles: [], unverifiedFiles: [] }));
});

test('a currency named __proto__, constructor or toString cannot poison the totals: real buckets are untouched, the odd figures are held and counted, nothing leaks onto Object', () => {
  const mk = (id, currency, money) => ({ id, rule: 'D1', proposal: 'claim', money, currency, refs: [], marketplace: 'Amazon.com', refsFiles: [], confidence: 'depends on your numbers' });
  const findings = [mk('eur', 'EUR', 3), mk('gbp', 'GBP', 2), mk('p', '__proto__', 5), mk('c', 'constructor', 7), mk('t', 'toString', 11)];
  const out = applyGate({ input: {}, health: { dataQuality: [] }, findings, unchecked: [], badFiles: [], unverifiedFiles: [] });
  const by = Object.fromEntries(findings.map((f) => [f.id, f]));
  assert.deepEqual(Object.keys(out.totals.byCurrency).sort(), ['EUR', 'GBP']);
  assert.equal(out.totals.byCurrency.EUR.claimable.minor, 300); assert.equal(out.totals.byCurrency.GBP.claimable.minor, 200);
  for (const id of ['p', 'c', 't']) { assert.equal(by[id].claimState, 'needs_review'); assert.equal(by[id].claimable, false); assert.equal(by[id].money, [5, 7, 11][['p', 'c', 't'].indexOf(id)]); assert.ok(by[id].reasons.some((r) => r.code === 'HELD_CURRENCY_UNKNOWN')); }
  assert.equal(out.totals.heldNoCurrency.count, 3);
  assert.equal(({}).claim, undefined); assert.equal(Object.prototype.hasOwnProperty.call(Object.prototype, 'claimable'), false);
});

test('two rules that cite the same charge line cannot both be claimable: the total counts the line once', () => {
  const mk = (id, rule, money, refs) => ({ id, rule, proposal: 'claim', money, currency: 'EUR', marketplace: 'Amazon.com', refs, refsFiles: [], confidence: 'depends on your numbers' });
  const findings = [mk('d1', 'D1', 4, [{ file: 0, line: 5 }, { file: 0, line: 6 }]), mk('d6', 'D6', 1, [{ file: 0, line: 6 }]), mk('d1b', 'D1', 2, [{ file: 0, line: 9 }])];
  const out = applyGate({ input: {}, health: { dataQuality: [] }, findings, unchecked: [], badFiles: [], unverifiedFiles: [] });
  const by = Object.fromEntries(findings.map((f) => [f.id, f]));
  assert.equal(by.d1.claimState, 'claimable'); assert.equal(by.d6.claimState, 'needs_review'); assert.equal(by.d6.overlapsWith, 'd1'); assert.ok(by.d6.reasons.some((r) => r.code === 'HELD_OVERLAP')); assert.equal(by.d1b.claimState, 'claimable');
  assert.equal(out.totals.byCurrency.EUR.claimable.minor, 600); assert.equal(out.totals.byCurrency.EUR.needsReview.minor, 100);
});

test('a finding carrying derive-stage holds is needs_review and shows the stage reason, not the rule generic one', () => {
  const f = { id: 'h', rule: 'D1', proposal: 'claim', money: 5, currency: 'EUR', marketplace: 'Amazon.com', refs: [{ file: 0, line: 3 }], refsFiles: [], confidence: 'depends on your numbers', holds: [{ text: 'stage reason text' }] };
  applyGate({ input: {}, health: { dataQuality: [] }, findings: [f], unchecked: [], badFiles: [], unverifiedFiles: [] });
  assert.equal(f.claimState, 'needs_review'); assert.equal(f.claimable, false); assert.deepEqual(f.reasons.map((r) => r.text), ['stage reason text']);
});
