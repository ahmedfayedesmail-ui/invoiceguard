// Pain records answered: R3#1 and R3#2 (a case has a state, a reason and notes that survive the session),
// R2#7 narrowed (an issue that came back is not lost), R4#1 (frequency "each session during close" is an inference).
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeCaseEvent, caseOf, rowKey, CASE_STATES, bulkAskClient, exportStatus, importStatus, StatusFileError } from '../../src/office/case-state.js';
import { mkItem, T } from './helpers.js';

const ev = (item, input, i = 0) => makeCaseEvent({ item, input, at: T(i) });

test('no events: the case is new', () => {
  const c = caseOf([], mkItem());
  assert.equal(c.state, 'new'); assert.equal(c.reopened, null); assert.deepEqual(c.notes, []);
});

test('the four states exist and nothing else', () => { assert.deepEqual(CASE_STATES, ['new', 'asked_client', 'resolved', 'accepted_as_is']); });

test('ask client, resolve, accept as is each move the state; reasons are required where they carry meaning', () => {
  const it = mkItem();
  const asked = ev(it, { action: 'ask_client', by: 'Ana', reason: 'Sent the rows to the client', askedOn: '2026-12-01' });
  assert.equal(caseOf([asked], it).state, 'asked_client');
  assert.equal(caseOf([asked], it).askedOn, '2026-12-01');
  const res = ev(it, { action: 'resolve', by: 'Ana', reason: 'Client sent the credit note' }, 1);
  assert.equal(caseOf([asked, res], it).state, 'resolved');
  assert.throws(() => ev(it, { action: 'resolve', by: 'Ana', reason: '' }), /reason/);
  assert.throws(() => ev(it, { action: 'accept_as_is', by: 'Ana', reason: '  ' }), /reason/);
  const acc = ev(it, { action: 'accept_as_is', by: 'Ana', reason: 'Known fee, client agreed' }, 2);
  const c = caseOf([asked, res, acc], it);
  assert.equal(c.state, 'accepted_as_is'); assert.equal(c.decision.reason, 'Known fee, client agreed');
});

test('a note never changes the state and is kept with its author', () => {
  const it = mkItem();
  const a = ev(it, { action: 'ask_client', by: 'Ana', reason: 'asked', askedOn: '2026-12-01' });
  const n = ev(it, { action: 'note', by: 'Ben', note: 'Client is on holiday until the 10th' }, 1);
  const c = caseOf([a, n], it);
  assert.equal(c.state, 'asked_client'); assert.equal(c.notes.length, 1); assert.equal(c.notes[0].by, 'Ben');
  assert.throws(() => ev(it, { action: 'note', by: 'Ben', note: '' }), /note/);
});

test('dates are user-entered days only: a bad day is refused, no date is invented', () => {
  const it = mkItem();
  assert.throws(() => ev(it, { action: 'ask_client', by: 'A', reason: 'r', askedOn: '2026-02-30' }), /askedOn/);
  assert.throws(() => ev(it, { action: 'ask_client', by: 'A', reason: 'r', askedOn: 'yesterday' }), /askedOn/);
  const e = ev(it, { action: 'ask_client', by: 'A', reason: 'r' });
  assert.equal(e.askedOn, undefined); assert.equal(caseOf([e], it).askedOn, null);
  const f = ev(it, { action: 'ask_client', by: 'A', reason: 'r', followUpOn: '2026-12-15' });
  assert.equal(caseOf([f], it).followUpOn, '2026-12-15');
});

test('an event can carry no money, no claim state and no unknown field', () => {
  const it = mkItem();
  for (const bad of [{ money: 5 }, { claimState: 'claimable' }, { amount: { minor: 1 } }, { state: 'resolved' }]) assert.throws(() => ev(it, { action: 'ask_client', by: 'A', reason: 'r', ...bad }), /unknown field/);
  const e = ev(it, { action: 'ask_client', by: 'A', reason: 'r' });
  for (const k of Object.keys(e)) assert.ok(!/money|minor|claim|amount|total/i.test(k), k);
});

test('recurrence: a resolved issue that shows up in a later period reopens, with the earlier decision shown', () => {
  const it = mkItem({ periodId: '2026-10', runId: 'r1', fingerprint: 'x' });
  const res = ev(it, { action: 'resolve', by: 'Ana', reason: 'Client sent the credit note' });
  const later = { ...it, periodId: '2026-11', runId: 'r2', fingerprint: 'y' };
  const c = caseOf([res], later);
  assert.equal(c.state, 'new'); assert.equal(c.reopened.why, 'new_period');
  assert.equal(c.reopened.previous.state, 'resolved'); assert.equal(c.reopened.previous.reason, 'Client sent the credit note');
});

test('deciding the new occurrence does not move the old one (no flip-flop between periods)', () => {
  const old = mkItem({ periodId: '2026-10' }); const cur = { ...old, periodId: '2026-11', runId: 'r2' };
  const e1 = ev(old, { action: 'resolve', by: 'A', reason: 'first' }); const e2 = ev(cur, { action: 'accept_as_is', by: 'A', reason: 'second' }, 1);
  assert.equal(caseOf([e1, e2], old).state, 'resolved'); assert.equal(caseOf([e1, e2], old).reopened, null);
  assert.equal(caseOf([e1, e2], cur).state, 'accepted_as_is');
});

test('recurrence: accepted-as-is also reopens in a later period; asked-client reopens too', () => {
  const it = mkItem();
  const later = { ...it, periodId: '2026-11', runId: 'r2' };
  for (const action of ['accept_as_is', 'ask_client']) {
    const e = ev(it, { action, by: 'A', reason: 'r' });
    assert.equal(caseOf([e], later).state, 'new', action); assert.equal(caseOf([e], later).reopened.why, 'new_period');
  }
});

test('same period, same evidence, another run: the decision stands. Same period, changed evidence: reopens', () => {
  const it = mkItem();
  const acc = ev(it, { action: 'accept_as_is', by: 'A', reason: 'r' });
  assert.equal(caseOf([acc], { ...it, runId: 'run-2' }).state, 'accepted_as_is');
  const c = caseOf([acc], { ...it, runId: 'run-2', fingerprint: 'changed' });
  assert.equal(c.state, 'new'); assert.equal(c.reopened.why, 'evidence_changed');
});

test('after a reopen the person decides again on the current occurrence and it holds', () => {
  const it = mkItem(); const later = { ...it, periodId: '2026-11', runId: 'r2', fingerprint: 'y' };
  const res = ev(it, { action: 'resolve', by: 'A', reason: 'first' });
  const res2 = ev(later, { action: 'resolve', by: 'A', reason: 'second' }, 1);
  const c = caseOf([res, res2], later); assert.equal(c.state, 'resolved'); assert.equal(c.reopened, null); assert.equal(c.history.length, 2);
});

test('a manual reopen needs a reason and sets the state to new without a recurrence flag', () => {
  const it = mkItem(); const res = ev(it, { action: 'resolve', by: 'A', reason: 'r' });
  assert.throws(() => ev(it, { action: 'reopen', by: 'A', reason: '' }), /reason/);
  const c = caseOf([res, ev(it, { action: 'reopen', by: 'A', reason: 'client wrote back' }, 1)], it);
  assert.equal(c.state, 'new'); assert.equal(c.reopened, null);
});

test('cases are keyed by client and issue: the same issue id on another client is a different case', () => {
  const a = mkItem({ itemId: 'same' }); const b = { ...a, clientId: 'C-002' };
  const e = ev(a, { action: 'resolve', by: 'A', reason: 'r' });
  assert.equal(caseOf([e], a).state, 'resolved'); assert.equal(caseOf([e], b).state, 'new');
});

test('event ids are content-addressed and the same input at the same time gives the same id', () => {
  const it = mkItem(); const i = { action: 'resolve', by: 'A', reason: 'r' };
  assert.equal(ev(it, i).id, ev(it, i).id); assert.notEqual(ev(it, i).id, ev(it, i, 1).id);
});

test('bulk: ask-client on several new items, one event each, others skipped and named', () => {
  const a = mkItem(), b = mkItem(), c = mkItem();
  const done = ev(c, { action: 'resolve', by: 'A', reason: 'r' });
  const r = bulkAskClient({ events: [done], items: [a, b, c], keys: [a, b, c].map(rowKey), by: 'Ana', reason: 'Asked for the credit notes', askedOn: '2026-12-02', at: T(5) });
  assert.equal(r.applied, 2); assert.equal(r.skipped.length, 1); assert.equal(r.skipped[0].why, 'not_new');
  assert.equal(r.events.length, 3); assert.equal(caseOf(r.events, a).state, 'asked_client'); assert.equal(caseOf(r.events, c).state, 'resolved');
  assert.throws(() => bulkAskClient({ events: [], items: [a], keys: [rowKey(a)], by: '', reason: 'x', at: T() }), /by/);
});

test('status file: export then import gives the same cases; import of the same file twice adds nothing', () => {
  const it = mkItem(); const e1 = ev(it, { action: 'ask_client', by: 'A', reason: 'asked', askedOn: '2026-12-01' }); const e2 = ev(it, { action: 'note', by: 'A', note: 'n' }, 1);
  const text = exportStatus([e1, e2]); const j = JSON.parse(text);
  assert.equal(j.format, 'sfa-inbox-status.v1'); assert.equal(j.count, 2);
  const r = importStatus([], text); assert.equal(r.added, 2); assert.deepEqual(caseOf(r.events, it), caseOf([e1, e2], it));
  const r2 = importStatus(r.events, text); assert.equal(r2.added, 0); assert.equal(r2.duplicates, 2); assert.equal(r2.events.length, 2);
  assert.equal(exportStatus(r.events), text, 'export is deterministic');
});

test('status file: merge keeps both sides in time order', () => {
  const it = mkItem(); const a = ev(it, { action: 'ask_client', by: 'A', reason: 'r' }, 1); const b = ev(it, { action: 'resolve', by: 'A', reason: 'r' }, 2);
  const r = importStatus([b], exportStatus([a])); assert.deepEqual(r.events.map((x) => x.id), [a.id, b.id]); assert.equal(caseOf(r.events, it).state, 'resolved');
});

test('status file: hostile and damaged files are refused whole, nothing is partly imported', () => {
  const it = mkItem(); const e = ev(it, { action: 'ask_client', by: 'A', reason: 'r' }); const good = JSON.parse(exportStatus([e]));
  const refuse = (txt, re) => assert.throws(() => importStatus([], typeof txt === 'string' ? txt : JSON.stringify(txt)), (err) => err instanceof StatusFileError && re.test(err.message));
  refuse('not json', /not valid JSON/);
  refuse({ ...good, format: 'other' }, /format/);
  refuse({ ...good, eventsHash: '0'.repeat(64) }, /damaged|hash/);
  refuse({ ...good, extra: 1 }, /unknown field/);
  const withEv = (o) => { const events = [{ ...good.events[0], ...o }]; return { ...good, events }; };
  const rehash = (o) => { const x = withEv(o); return JSON.parse(exportStatus(x.events.map((v) => v), { skipValidate: true })); };
  for (const o of [{ action: 'delete' }, { money: 1 }, { by: '' }, { at: 'now' }, { reason: 'x'.repeat(5000) }, { __proto__: { polluted: 1 }, constructor: 1 }]) {
    let txt; try { txt = exportStatus([{ ...good.events[0], ...o }], { skipValidate: true }); } catch { continue; }
    assert.throws(() => importStatus([], txt), StatusFileError, JSON.stringify(o).slice(0, 40));
  }
  assert.throws(() => importStatus([], 'x'.repeat(6e6)), /too large/);
  assert.equal(({}).polluted, undefined);
  void rehash;
});

test('status file: an id that does not match its content is refused (edited event)', () => {
  const it = mkItem(); const e = ev(it, { action: 'resolve', by: 'A', reason: 'original' }); const j = JSON.parse(exportStatus([e]));
  const txt = exportStatus([{ ...e, reason: 'edited' }], { skipValidate: true });
  assert.throws(() => importStatus([], txt), /id does not match/);
  void j;
});

test('status file text and labels are cleaned: control and bidi characters never reach a stored field', () => {
  const it = mkItem(); const e = ev(it, { action: 'note', by: 'A\u202eB', note: 'x\u200by\u0000z' });
  assert.equal(e.by, 'AB'); assert.equal(e.note, 'xyz');
});
