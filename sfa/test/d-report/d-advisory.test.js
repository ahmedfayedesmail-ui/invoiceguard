// The seventh claim state, "advisory": a cost observation. It appears in every output with its reason, as a cost,
// and in none of the totals. A state the gate can produce and the report does not know would render as nothing.
import test from 'node:test';
import { keyOf } from '../../src/report/text.js';
import assert from 'node:assert/strict';
import { fixture, GEN_AT } from './d-helpers.js';
import { nextStep } from '../../src/report/next-step.js';
import { buildBundle, readZip, parseCsv, deriveTotals, CLAIM_STATES, STATE_TEXT } from '../../src/report/index.js';

const dec = (ents, n) => new TextDecoder().decode(ents.find((e) => e.name === n).bytes);
test('advisory is a known state with a description', () => {
  assert.ok(CLAIM_STATES.includes('advisory'));
  assert.ok(STATE_TEXT.advisory && STATE_TEXT.advisory.length > 20);
});
test('an advisory finding is shown as a cost in every output and is in no total', async () => {
  const base = fixture({});
  const adv = { id: 'FR-001:advisory-1', rule: 'FR-001', kind: 'cost', title: 'Placement fee against declared landed cost', formula: 'placement fee / landed cost', doesNotProve: 'This does not prove Amazon owes you money.', money: null, extraMoney: 77.7, currency: 'EUR', claimable: false, claimState: 'advisory', reasons: [{ code: 'ADVISORY_COST', text: 'A cost observation.' }], refs: [], refsTotal: 0, assumptions: ['x'] };
  const report = { ...base.report, findings: [...base.report.findings, adv] };
  const before = deriveTotals(base.report); const after = deriveTotals(report);
  assert.deepEqual(after.byCurrency.EUR.claimable, before.byCurrency.EUR.claimable, 'advisory leaked into claimable');
  for (const b of ['needsReview', 'estimate']) assert.deepEqual(after.byCurrency.EUR[b], before.byCurrency.EUR[b], `advisory leaked into ${b}`);
  const ents = readZip((await buildBundle(report, { generatedAt: GEN_AT, sources: base.sources })).zip);
  const json = JSON.parse(dec(ents, 'report.json'));
  // CHANGED (F1, 6 December): report.json names a finding by finding_key, not by the engine id (src/report/report-json.js).
  const f = json.findings.find((x) => x.finding_key === keyOf(adv.id));
  assert.ok(f, 'the advisory finding is missing from report.json');
  assert.equal(f.claimState, 'advisory');
  const csv = parseCsv(dec(ents, 'findings.csv')); const h = csv[0];
  const row = csv.find((r) => r[h.indexOf('claim_state')] === 'advisory' && r[h.indexOf('rank')] === String(f.rank));
  assert.ok(row, 'the advisory finding is missing from findings.csv');
  assert.match(row[h.indexOf('reason_codes')], /ADVISORY_COST/);
  const md = dec(ents, 'report.md');
  assert.match(md, /Cost observation: 77\.70 EUR/);
  assert.ok(!/you can ask Amazon about[^\n]*77\.70/.test(md), 'the advisory cost is inside the ready figure');
  const ct = dec(ents, `case-text-${f.rank}.txt`);
  assert.match(ct, /Cost observation, not an amount to claim/);
  assert.ok(!/Calculated difference/.test(ct), 'a cost is presented as a claim');
  const ns = nextStep({ ...adv, marketplace: 'Amazon.com' }, { rank: f.rank, state: 'advisory' });
  assert.match(ns.paste, /Cost observation \(not an amount to claim\): 77\.70/, 'next-step paste text must call an advisory figure a cost');
  assert.ok(!/Calculated difference/.test(ns.paste), 'next-step paste presents a cost as a claim');
});
