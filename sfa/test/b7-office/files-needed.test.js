// (E) Per-client "which files do I need" checklist, per market and period. Every item is grounded
// in the inputs the engine actually reads (runAudit's input slots and the rules' own hold
// reasons); nothing is invented. No verdict words. Synthetic only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { filesNeeded, filesNeededLines, FILES_NEEDED_FORMAT } from '../../src/office/files-needed.js';
import { REPORT_SCHEMAS } from '../../src/data/report-schemas.js';

const SLOTS = ['settlement', 'fee_preview', 'declared_dimensions', 'rule_pack', 'surcharge_rate', 'claim_window'];

test('shape: fixed slots, each with checks, what and why; settlement is the only required one', () => {
  const c = filesNeeded({ marketplace: 'Amazon.es', periodFrom: '2026-10-01', periodTo: '2026-10-31' });
  assert.equal(c.format, FILES_NEEDED_FORMAT);
  assert.equal(c.marketplace, 'ES');
  assert.deepEqual(c.period, { from: '2026-10-01', to: '2026-10-31' });
  for (const i of c.items) {
    assert.ok(SLOTS.includes(i.slot), `unknown slot ${i.slot}`);
    assert.ok(i.what && i.why, 'an item without what or why');
    assert.ok(Array.isArray(i.checks));
  }
  const settlement = c.items.find((i) => i.slot === 'settlement');
  assert.equal(settlement.need, 'required');
  for (const other of c.items.filter((i) => i.slot !== 'settlement')) assert.equal(other.need, 'needed_for_checks', 'nothing but the settlement may be called required');
  // the settlement item names the period asked for
  assert.ok(settlement.what.includes('2026-10-01') && settlement.what.includes('2026-10-31'));
});

test('the settlement item names exactly the sourced required columns, no more', () => {
  const c = filesNeeded({ marketplace: 'Amazon.com' });
  const settlement = c.items.find((i) => i.slot === 'settlement');
  const schema = REPORT_SCHEMAS.find((s) => s.id === 'settlement_v2');
  assert.deepEqual(settlement.requiredColumns, schema.requiredColumns);
  assert.match(settlement.requiredBasis, /not Amazon-published/i, 'the basis of the column list must be stated honestly');
});

test('each optional slot names the checks it unlocks, matching the engine inputs', () => {
  const c = filesNeeded({ marketplace: 'Amazon.com' });
  const by = Object.fromEntries(c.items.map((i) => [i.slot, i]));
  assert.deepEqual(by.fee_preview.checks, ['D4', 'D3']);
  assert.deepEqual(by.declared_dimensions.checks, ['D3', 'D9']);
  assert.deepEqual(by.rule_pack.checks, ['D9']);
  assert.deepEqual(by.surcharge_rate.checks, ['D6']);
  // the rule-pack item demands a dated, sourced, in-window table; it never invents one
  assert.match(by.rule_pack.what, /reviewed|valid/i);
  assert.match(by.rule_pack.what, /source/i);
  // the surcharge item carries the engine's own input requirements
  assert.match(by.surcharge_rate.what, /rate/i);
  assert.match(by.surcharge_rate.what, /start date/i);
  assert.match(by.surcharge_rate.what, /source/i);
  // checks that run on the settlement alone are listed
  for (const r of ['D1', 'D2', 'D5', 'D7', 'D8', 'D10']) assert.ok(c.settlementOnlyChecks.includes(r), `${r} missing`);
});

test('a store with no verified route gets an honest route line; US gets the verified one; unknown store is not guessed', () => {
  const es = filesNeeded({ marketplace: 'Amazon.es' });
  assert.equal(es.route.verified, false);
  assert.match(es.route.line, /not verified/i);
  const us = filesNeeded({ marketplace: 'Amazon.com' });
  assert.equal(us.route.verified, true);
  const weird = filesNeeded({ marketplace: 'not-a-store.example' });
  assert.equal(weird.marketplace, null);
  assert.equal(weird.route.verified, false);
  assert.match(weird.route.line, /could not (tell|read)/i);
});

test('no period given: the checklist says the settlement files must cover the period the office picks', () => {
  const c = filesNeeded({ marketplace: 'Amazon.de' });
  assert.equal(c.period, null);
  assert.match(c.items.find((i) => i.slot === 'settlement').what, /period/i);
});

test('rendered lines: complete, plain, no verdict words, no invented Amazon facts', () => {
  const text = filesNeededLines(filesNeeded({ marketplace: 'Amazon.es', periodFrom: '2026-10-01', periodTo: '2026-10-31' })).join('\n');
  assert.match(text, /Amazon\.es|ES/);
  assert.match(text, /2026-10-01/);
  assert.match(text, /settlement/i);
  assert.match(text, /Fee Preview/i);
  for (const bad of ['Amazon owes', 'guarantee', 'certified', 'Amazon requires you to', 'Amazon says you must']) assert.ok(!new RegExp(bad, 'i').test(text), `verdict or invented claim: ${bad}`);
});

test('deterministic: same question, same checklist', () => {
  const a = filesNeeded({ marketplace: 'Amazon.es', periodFrom: '2026-10-01', periodTo: '2026-10-31' });
  const b = filesNeeded({ marketplace: 'Amazon.es', periodFrom: '2026-10-01', periodTo: '2026-10-31' });
  assert.equal(JSON.stringify(a), JSON.stringify(b));
});
