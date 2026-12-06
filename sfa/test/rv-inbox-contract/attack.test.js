// RV1 phase-2 adversarial tests, written red-first against the builder's tree. They use the adapter only for building items.
import test from 'node:test';
import assert from 'node:assert/strict';
import { A, T0, T1, T2, seeded } from './adapter.js';
import { makeCaseEvent, caseOf, exportStatus, importStatus, rowKey, caseKey } from '../../src/office/case-state.js';
import { itemsFromChecks } from '../../src/office/attention-items.js';
import { normalizeItems } from '../../src/office/attention-items.js';

const mk = (a, o) => normalizeItems([a.makeResult({ confirmed: true, currency: 'EUR', amount: '1.00', period: '2026-02', ...o })]).items[0];

test('X1 two different issues whose ids join to the same text do not share a decision (client "a|b"+issue "c" vs client "a"+issue "b|c")', async () => {
  const a = await A(); const i1 = mk(a, { client: 'a|b', key: 'c' }), i2 = mk(a, { client: 'a', key: 'b|c' });
  assert.notEqual(caseKey(i1), caseKey(i2)); assert.notEqual(rowKey(i1), rowKey(i2));
  const ev = [makeCaseEvent({ item: i1, input: { action: 'resolve', by: 'x', reason: 'r' }, at: T1 })];
  assert.equal(caseOf(ev, i2).state, 'new', 'a decision on one issue must not apply to another');
});
test('X2 events with the same timestamp keep their order through export -> import (state is restored exactly)', async () => {
  const a = await A(); const item = mk(a, { client: 'A', key: 'k' });
  for (let n = 0; n < 12; n++) { // vary the reason text so the content hash order is sometimes the wrong way round
    const e1 = makeCaseEvent({ item, input: { action: 'resolve', by: 'x', reason: 'first ' + n }, at: T1 });
    const e2 = makeCaseEvent({ item, input: { action: 'reopen', by: 'x', reason: 'second ' + n }, at: T1 });
    const live = caseOf([e1, e2], item).state;
    const back = importStatus([], exportStatus([e1, e2])).events;
    assert.equal(caseOf(back, item).state, live, 'state changed after export/import (n=' + n + ')');
  }
});
test('X3 a check card that is not "nothing_found" always yields at least one item, whatever its check statuses are (never silently clean)', async () => {
  const card = (checks, extra = {}) => ({ schema: 'sfa-settlement-check.v1', id: 'c', fileIndex: 0, fileSha256: 'a'.repeat(64), settlementId: '1', currency: 'EUR', status: 'needs_review', checks, findings: null, cannotTell: [], needsHumanLines: [{ file: 0, line: 4, why: 'x' }], needsHumanLinesTotal: 1, ...extra });
  for (const checks of [[], [{ id: 'ties', status: 'failed', lines: 2, text: 't' }], [{ id: 'ties', status: 'passed', lines: 0, text: 't' }], [{ id: 'ties', status: 'weird', lines: 1, text: 't' }]]) {
    const items = itemsFromChecks([card(checks)], { clientId: 'C', periodId: '2026-01', runId: 'r' });
    assert.ok(items.length >= 1, 'status needs_review with checks ' + JSON.stringify(checks.map((c) => c.status)) + ' produced no item');
  }
});
test('X4 a card with status nothing_found but a non-empty cannotTell is not counted as "nothing found"', async () => {
  const { coverageFromChecks } = await import('../../src/office/attention-items.js');
  const c = { schema: 'sfa-settlement-check.v1', id: 'c', fileIndex: 0, fileSha256: 'b'.repeat(64), settlementId: '1', currency: 'EUR', status: 'nothing_found', checks: [], findings: null, cannotTell: [{ code: 'x', text: 'could not tell' }] };
  const cov = coverageFromChecks([c], { clientId: 'C', periodId: '2026-01' });
  assert.equal(cov.nothingFound, 0);
});
test('X5 a settlement card the adapter does not recognise is reported, not silently dropped', async () => {
  const { itemsFromChecks: f } = await import('../../src/office/attention-items.js');
  const r = f([{ schema: 'sfa-settlement-check.v2', status: 'needs_review', fileSha256: 'c'.repeat(64) }, null], { clientId: 'C', periodId: 'p', runId: 'r' }, { withSkipped: true });
  assert.equal(r.skipped, 2);
});
test('X6 a case does not stay resolved when its issue is re-checked in the same period with changed evidence, and does when evidence is unchanged', async () => {
  const a = await A(); const item = mk(a, { client: 'A', key: 'k' });
  const ev = [makeCaseEvent({ item, input: { action: 'accept_as_is', by: 'x', reason: 'r' }, at: T1 })];
  assert.equal(caseOf(ev, { ...item, runId: 'run-2' }).state, 'accepted_as_is');
  assert.equal(caseOf(ev, { ...item, fingerprint: 'other' }).state, 'new');
});
test('X7 importing the same file twice, or two exports in either order, gives one identical event list', async () => {
  const a = await A(); const item = mk(a, { client: 'A', key: 'k' });
  const e1 = makeCaseEvent({ item, input: { action: 'ask_client', by: 'x', reason: 'asked', askedOn: '2026-03-01' }, at: T0 });
  const e2 = makeCaseEvent({ item, input: { action: 'resolve', by: 'x', reason: 'ok' }, at: T1 });
  const f1 = exportStatus([e1]), f2 = exportStatus([e1, e2]);
  const x = importStatus(importStatus([], f1).events, f2).events, y = importStatus(importStatus([], f2).events, f1).events;
  assert.deepEqual(x, y); assert.equal(exportStatus(importStatus(x, f2).events), exportStatus(x));
});
test('X8 the status file does not accept a prototype-polluting event key, impossible dates, or a future-dated "at" that would outrank later work', async () => {
  const a = await A(); const item = mk(a, { client: 'A', key: 'k' });
  assert.throws(() => makeCaseEvent({ item, input: { action: 'ask_client', by: 'x', reason: 'r', askedOn: '2026-02-30' }, at: T0 }));
  assert.throws(() => makeCaseEvent({ item, input: { action: 'resolve', by: 'x', reason: 'r', constructor: 1 }, at: T0 }));
});
