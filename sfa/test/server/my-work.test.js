// "What is mine to do now": the pure work-list builder. It never assigns work, never sums money, and never counts an estimate as
// waiting money.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildWorkList } from '../../src/server/my-work.js';
import { findingKey } from '../../src/office/findings.js';

const F = (id, state, extra = {}) => ({ id, sku: 'SKU-' + id, rule: 'D1', title: id + ' went from 3.95 to 8.00', claimState: state, currency: 'EUR', money: '12.34', ...extra });
const world = (reportFor, decisionsFor = () => []) => ({
  clients: [{ id: 'c1', name: 'Alpha' }, { id: 'c2', name: 'Beta' }],
  dataFor: (id) => reportFor(id),
  decisionsFor,
  keyOf: findingKey,
});

test('MW-1 open means claimable or needs-review with no final decision; a defer or a note leaves it open', () => {
  const findings = [F('f-open', 'claimable'), F('f-review', 'needs_review'), F('f-done', 'claimable'), F('f-dismissed', 'claimable'), F('f-deferred', 'claimable'), F('f-estimate', 'estimate_only'), F('f-held', 'unreliable_file')];
  const report = { findings };
  const decisions = [
    { findingKey: findingKey(findings[2]), action: 'accept' },
    { findingKey: findingKey(findings[3]), action: 'dismiss' },
    { findingKey: findingKey(findings[4]), action: 'defer' },
  ];
  const out = buildWorkList(world((id) => (id === 'c1' ? { report } : null), (id) => (id === 'c1' ? decisions : [])));
  const open = out.rows.find((r) => r.id === 'c1').open.map((f) => f.id).sort();
  assert.deepEqual(open, ['f-deferred', 'f-open', 'f-review'], 'the open list is not claimable/needs-review without a final decision: ' + open.join(','));
  assert.equal(out.openTotal, 3);
});

test('MW-2 a client with no check is marked as such instead of looking like a client with nothing to do', () => {
  const out = buildWorkList(world((id) => (id === 'c1' ? { report: { findings: [F('a', 'claimable'), F('b', 'needs_review')] } } : null)));
  assert.equal(out.noCheck, 1, 'the client with no check is not counted');
  assert.equal(out.rows.find((r) => r.id === 'c2').check, false);
  assert.equal(out.rows.find((r) => r.id === 'c2').openCount, 0);
  // Sorted by open work first, so the client with work is at the top.
  assert.equal(out.rows[0].id, 'c1');
});

test('MW-3 the recent list is this person\'s own decisions, newest first, and it is capped', () => {
  const findings = [F('a', 'claimable'), F('b', 'claimable'), F('c', 'claimable')];
  const decisions = [
    { findingKey: findingKey(findings[0]), action: 'accept', by: 'u-me', at: '2026-12-01T10:00:00.000Z', reason: 'checked' },
    { findingKey: findingKey(findings[1]), action: 'dismiss', by: 'u-other', at: '2026-12-02T10:00:00.000Z', reason: 'not ours' },
    { findingKey: findingKey(findings[2]), action: 'defer', by: 'u-me', at: '2026-12-03T10:00:00.000Z', reason: 'waiting on the seller' },
  ];
  const out = buildWorkList({ ...world((id) => (id === 'c1' ? { report: { findings } } : null), (id) => (id === 'c1' ? decisions : [])), userKey: 'u-me', recent: 1 });
  assert.equal(out.mine.length, 1, 'the recent list is not capped');
  assert.equal(out.mine[0].action, 'defer', 'the recent list is not newest first');
  const all = buildWorkList({ ...world((id) => (id === 'c1' ? { report: { findings } } : null), (id) => (id === 'c1' ? decisions : [])), userKey: 'u-me', recent: 5 });
  assert.deepEqual(all.mine.map((m) => m.action), ['defer', 'accept'], 'another person\'s decision is in my list, or the order is wrong');
});

test('MW-4 no money is summed, and each amount is the one the check recorded, digit for digit', () => {
  const findings = [F('a', 'claimable', { money: '1234567.891' }), F('b', 'claimable', { money: '12.30' })];
  const out = buildWorkList(world((id) => (id === 'c1' ? { report: { findings } } : null)));
  const open = out.rows.find((r) => r.id === 'c1').open;
  assert.deepEqual(open.map((f) => f.money), ['1234567.891', '12.30'], 'an amount was changed on the way to the work list');
  assert.equal(Object.keys(out).some((k) => /total|sum|money/i.test(k) && k !== 'openTotal'), false, 'the work list carries an aggregate that could be read as money to claim');
  assert.equal(open.every((f) => typeof f.money === 'string'), true, 'an amount did not stay the string the check recorded');
});

test('MW-5 a client whose sign-off is blocked says so in the work list, in the record\'s own words', () => {
  const report = { findings: [F('a', 'claimable')] };
  const blockers = [{ id: 'claim_holds_handled', count: 1, text: 'Every item with a claim hold is deferred, dismissed or filed outside.' }];
  const signoffFor = (id) => (id === 'c1' ? { state: 'draft', blockers } : { state: 'signed_off', blockers: [] });
  const out = buildWorkList({ ...world(() => ({ report })), signoffFor });
  const c1 = out.rows.find((r) => r.id === 'c1');
  assert.equal(c1.signoff.state, 'draft', 'the sign-off state of a client with a check is missing');
  assert.equal(c1.signoff.blockers[0].id, 'claim_holds_handled', 'the blocker id is missing');
  assert.equal(c1.signoff.blockers[0].text, blockers[0].text, 'the blocker sentence was rewritten on the way to the work list');
  assert.equal(c1.signoff.blockers[0].count, 1, 'the blocker count is missing');
  assert.equal(out.blockedClients, 1, 'the number of clients that cannot be signed off is wrong');
  assert.equal(out.rows.find((r) => r.id === 'c2').signoff.blockers.length, 0, 'a signed-off client is reported as blocked');
  // A work list built without sign-off data invents none.
  const plain = buildWorkList(world(() => ({ report })));
  assert.equal(plain.blockedClients, 0);
  assert.equal(plain.rows.every((r) => r.signoff === null), true, 'a work list with no sign-off data invented a sign-off state');
});

// Security review finding 4: a note recorded after a final decision must not make the finding look open again. The lens bridge
// already ignores notes; the pages did not, so the same record read differently in two places.
test('MW-6 a note after a final decision does not put the finding back in the open list', () => {
  const f1 = F('f1', 'claimable');
  const report = { findings: [f1] };
  const decisions = [
    { findingKey: findingKey(f1), action: 'accept', at: '2026-10-01T09:00:00.000Z', by: 'u-me', reason: 'checked' },
    { findingKey: findingKey(f1), action: 'note', at: '2026-10-02T09:00:00.000Z', by: 'u-me', reason: 'seller replied' },
  ];
  const out = buildWorkList(world(() => ({ report }), () => decisions));
  assert.deepEqual(out.rows.find((r) => r.id === 'c1').open.map((f) => f.id), [], 'a note after an accept put the finding back in the open list');
  assert.equal(out.openTotal, 0);
});
