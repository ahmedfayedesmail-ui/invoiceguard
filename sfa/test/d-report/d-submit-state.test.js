// Workstream D: the submit axis (ARCHITECTURE-V2 2.13). submitState and submitBlockers are read from
// the report, never derived from the claim state, and blocked money stays inside the claimable total
// with a parallel breakdown by blocker code. Synthetic data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  resolveTotals, findingsCsv, reportMarkdown, submitStateOf, submitBlockersOf, parseCsv,
} from '../../src/report/index.js';

const f = (over = {}) => ({
  id: 'x', rule: 'D1', title: 'Fee step', formula: 'quantity x (charged - earlier)', doesNotProve: 'This does not prove Amazon owes you money.',
  money: 10, currency: 'EUR', claimable: true, claimState: 'claimable', refs: [], refsTotal: 0, assumptions: [], ...over,
});

test('the submit axis is read, not derived: a claimable finding can be submit-blocked', () => {
  const blocked = f({ submitState: 'blocked', submitBlockers: [{ code: 'HELD_CLAIM_ID_MISSING', text: 'needs the Transaction Item ID' }] });
  assert.equal(submitStateOf(blocked), 'blocked');
  assert.equal(submitBlockersOf(blocked)[0].code, 'HELD_CLAIM_ID_MISSING');
  assert.equal(submitStateOf(f()), null, 'a report that says nothing yields null, never a guess');
});

test('blocked money stays inside claimable, with ready + blocked = claimable and a breakdown by code', () => {
  const report = { findings: [
    f({ id: 'a', money: 10, submitState: 'ready' }),
    f({ id: 'b', money: 5, submitState: 'blocked', submitBlockers: [{ code: 'HELD_CLAIM_ATTACH', text: 'attach the invoice' }] }),
    f({ id: 'c', money: 2.5, submitState: 'blocked', submitBlockers: [{ code: 'HELD_CLAIM_ATTACH', text: 'attach the invoice' }] }),
  ] };
  const t = resolveTotals(report).byCurrency.EUR;
  assert.equal(t.claimable.minor, 1750);
  assert.equal(t.claimable.ready.minor, 1000);
  assert.equal(t.claimable.blocked.minor, 750);
  assert.equal(t.claimable.ready.minor + t.claimable.blocked.minor, t.claimable.minor);
  assert.equal(t.claimable.blockedBy.HELD_CLAIM_ATTACH.minor, 750);
  assert.equal(t.claimable.blockedBy.HELD_CLAIM_ATTACH.count, 2);
});

test('the CSV carries claim_state, submit_state and submit_blockers, and report.md prints both figures', () => {
  const report = { findings: [
    f({ id: 'a', money: 10, submitState: 'ready' }),
    f({ id: 'b', money: 5, submitState: 'blocked', submitBlockers: [{ code: 'HELD_CLAIM_ID_MISSING', text: 'needs the id' }] }),
  ] };
  const rows = parseCsv(findingsCsv(report));
  const head = rows[0];
  for (const col of ['claim_state', 'submit_state', 'submit_blockers']) assert.ok(head.includes(col), `missing ${col}`);
  const b = rows.find((r) => r[head.indexOf('finding_id')] === 'b');
  assert.equal(b[head.indexOf('submit_state')], 'blocked');
  assert.equal(b[head.indexOf('submit_blockers')], 'HELD_CLAIM_ID_MISSING');
  const md = reportMarkdown(report, { totals: resolveTotals(report) });
  assert.match(md, /claimable 15\.00 .*of which 5\.00 is blocked until HELD_CLAIM_ID_MISSING/);
});
