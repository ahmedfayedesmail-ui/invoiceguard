// Architect decisions after RV2 (pain records R3#1+#2, R4#1 inference). Red first.
// (1) One row per (client, issue, period); an identical issue resolved or accepted as is in an earlier period comes back as a NEW row that shows the
//     earlier state AND its reason. Never auto-resolved. (4) The sort order is named in plain words, visibly. (2, inbox part only) the empty state says
//     where the triage states live.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeCaseEvent } from '../../src/office/case-state.js';
import { attentionView } from '../../web/office/attention-view.js';
import { mkItem, T } from './helpers.js';

const world = (items, events) => ({ items, events, coverage: [], rejected: [] });
for (const action of ['resolve', 'accept_as_is']) test(`recurrence after ${action} in an earlier period: a new row, not closed, showing the earlier state and reason`, () => {
  const a = mkItem({ clientId: 'C-1', periodId: '2026-09', itemId: 'check:x:needs_human' }), b = { ...a, periodId: '2026-10', periodLabel: '2026-10' };
  const ev = [makeCaseEvent({ item: a, input: { action, by: 'me', reason: 'client confirmed the fee table' }, at: T(1) })];
  const v = attentionView(world([a, b], ev), {});
  const rowB = v.needs.find((r) => r.periodText?.includes('2026-10') || /2026-10/.test(JSON.stringify(r)));
  assert.ok(rowB, 'the new period is in the list that needs you'); assert.equal(rowB.state, 'new');
  assert.match(rowB.reopenedText, action === 'resolve' ? /Resolved/ : /Accepted as is/); assert.match(rowB.reopenedText, /client confirmed the fee table/); assert.match(rowB.reopenedText, /2026-09/);
  assert.ok(v.closed.some((r) => /2026-09/.test(JSON.stringify(r))), 'the earlier period stays closed');
  assert.equal(v.needs.length + v.closed.length + v.waiting.length, 2, 'one row per client, issue and period');
});
test('the sort order is named in plain words and implies no confidence in the finding', () => {
  const v = attentionView(world([mkItem()], []), {});
  assert.match(v.sortLine, /^Sorted by /); assert.match(v.sortLine, /kind of evidence/i); assert.match(v.sortLine, /not by amount/i);
  assert.ok(!/(most likely|probably|sure|certain|important|urgent|priority)/i.test(v.sortLine), v.sortLine);
});
test('the empty state says where triage states live', () => {
  const v = attentionView(world([], []), {});
  assert.match(v.stateWhereText, /status file/i); assert.match(v.stateWhereText, /not (in|part of) the workspace/i);
});
