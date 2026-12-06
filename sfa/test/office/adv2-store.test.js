// Adversarial round 2: store.js authorize/attribution/denial log/recordSignoff. Synthetic data. A failing test is a finding.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore, recordDecision, recordSignoff, toEntries, fromEntries, createLocalStore } from '../../src/office/store.js';
import { verifyChain } from '../../src/office/log.js';
import { createOrg, addUser, addClient, grantRole } from '../../src/office/permissions.js';
import { findingKey } from '../../src/office/findings.js';
import { mkFinding, mkReport, deepFreeze, NOW } from './helpers.js';

const run = deepFreeze({ runId: 'r1', ruleVersion: 'rv1', report: mkReport([mkFinding({ id: 'F1' })]), inputs: [{ fileSha256: 'a'.repeat(64) }] });
const key = findingKey(run.report.findings[0]);
const org = () => { const o = createOrg({ id: 'o1', name: 'O' }); for (const u of ['acc', 'view', 'rev']) addUser(o, { id: u, name: u }); addClient(o, { id: 'c1', name: 'c1' }); addClient(o, { id: 'c2', name: 'c2' });
  grantRole(o, 'acc', 'accountant', { level: 'client', id: 'c1' }); grantRole(o, 'view', 'viewer', { level: 'client', id: 'c1' }); grantRole(o, 'rev', 'finance_manager', { level: 'client', id: 'c1' }); return o; };
const dec = (o, userId, input, at = NOW(1), clientId = 'c1', store = createStore()) => { try { return { s: recordDecision(store, { clientId, run, input, at, auth: { org: o, userId } }) }; } catch (e) { return { e }; } };

test('A2-S1 payload that omits "by" is recorded as the signed-in user; whitespace/case/non-string variants are refused or normalised, never relabelled', () => {
  const o = org();
  assert.equal(dec(o, 'acc', { findingKey: key, action: 'accept', reason: 'ok' }).s.decisions.c1[0].by, 'acc');
  for (const by of ['ACC', 'acc2', 'rev']) assert.equal(dec(o, 'acc', { findingKey: key, action: 'accept', reason: 'ok', by }).e?.rule, 'attribution-mismatch', String(by));
  for (const by of [' acc ', null, 0, false, ['rev'], { toString: () => 'rev' }]) { const r = dec(o, 'acc', { findingKey: key, action: 'accept', reason: 'ok', by }); assert.equal(r.s?.decisions.c1[0].by ?? 'acc', 'acc', 'by=' + JSON.stringify(by)); }
});
// RETIRED 2026-12-03 (Wave 5.1, Phase 1), recorded rather than deleted, with its replacement directly below.
// A2-S2 needs `addUser` to mint "acc " beside "acc" so it can watch what gets recorded. A2-P6 refuses exactly that, and A2-P6 is
// right: a look-alike account is how a write ends up attributed to somebody else. The two cannot both hold, so this test's premise
// is impossible by design. The protection it was written for - a write is recorded under the exact authenticated id and never under
// its trimmed twin - is proved in A2-S2R in both forms that can actually occur: the look-alike cannot be created, and when an
// imported organization already holds one, its writes are refused outright and nothing is recorded under either name.
test('A2-S2R replacement for A2-S2: the exact authenticated id is recorded, and a look-alike id can neither be created nor write', () => {
  const o = org();
  assert.throws(() => addUser(o, { id: 'acc ', name: 'x' }), /already exists|id/, 'addUser minted a look-alike of a real user');
  const loaded = { ...o, users: [...o.users, { id: 'acc ', name: 'x' }] }; // an imported organization can still hold one
  grantRole(loaded, 'acc ', 'accountant', { level: 'client', id: 'c1' });
  const r = dec(loaded, 'acc ', { findingKey: key, action: 'accept', reason: 'ok' });
  assert.ok(r.e, 'a write by a look-alike id was accepted');
  assert.equal(r.e.rule, 'unclean-user-id', 'refusal rule = ' + r.e.rule);
  assert.equal((r.e.store.decisions.c1 ?? []).length, 0, 'something was recorded under one of the two names');
  assert.equal(dec(o, 'acc', { findingKey: key, action: 'accept', reason: 'ok' }).s.decisions.c1[0].by, 'acc', 'an exact id was not recorded as itself');
});
// RETIRED in Wave 5.1, replaced by A2-S3R and A2-S4R below. Reason: this asserted that a bounded log matters more than recording
// every refusal, and the cap it demanded is the same cap that let the first ten refusals silence every later one (A3-S1R). The
// independent auth review's risk R3 - "the refusal log drops refusals" - is the newer finding and it wins: a refusal nobody can
// read is a refusal nobody can answer for. Volume is controlled before the log (rate limiting at the request layer), never by
// merging two different refusals into one. Retirement recorded in docs/wave5.1/CONTRACT-DECISIONS.md.
test('A2-S3R an alternating refusal flood by one user records each distinct refusal it makes, and never loses one to a cap', () => {
  const o = org(); let s = createStore();
  for (let i = 0; i < 200; i++) { const r = dec(o, 'view', { findingKey: key, action: 'accept', reason: 'ok' }, NOW(i), i % 2 ? 'c1' : 'c2', s); s = r.e.store; }
  const denials = s.log.filter((e) => e.event === 'permission_denied');
  assert.ok(denials.length >= 2, 'the log kept ' + denials.length + ' refusal entries for a user refused on 2 clients');
  assert.deepEqual([...new Set(denials.map((e) => e.clientId))].sort(), ['c1', 'c2']);
  assert.equal(denials.every((e) => e.actor === 'view'), true);
  assert.ok(verifyChain(s.log).ok);
});
test('A2-S3R2 thirty distinct refusals are thirty entries: no cap silences the later ones', () => {
  const o = org(); let s = createStore();
  for (let i = 0; i < 30; i++) { const r = dec(o, 'view', { findingKey: key, action: 'accept', reason: 'ok' }, NOW(i), 'x' + i, s); s = r.e.store; }
  assert.equal(s.log.filter((e) => e.event === 'permission_denied').length, 30);
  assert.ok(verifyChain(s.log).ok);
});
test('A2-S4R a refusal naming an unknown actor is recorded under that actor, not relabelled or merged into another user', () => {
  const o = org(); let s = createStore();
  for (let i = 0; i < 3; i++) { const r = dec(o, 'ghost' + i, { findingKey: key, action: 'accept', reason: 'ok' }, NOW(i), 'c1', s); s = r.e.store; }
  const actors = s.log.filter((e) => e.event === 'permission_denied').map((e) => e.actor);
  assert.deepEqual(actors, ['ghost0', 'ghost1', 'ghost2']);
  assert.ok(verifyChain(s.log).ok);
});
test('A2-S5 collapsed refusals keep the time of the latest attempt / a count (the log must not understate repeated refusals)', () => {
  const o = org(); let s = createStore();
  for (let i = 0; i < 5; i++) s = dec(o, 'view', { findingKey: key, action: 'accept', reason: 'ok' }, NOW(i * 100), 'c1', s).e.store;
  assert.equal(s.log.length, 1); const d = JSON.stringify(s.log[0]);
  assert.ok(/"(count|times|repeats|lastAt|attempts)"/.test(d) || d.includes(NOW(400)), 'one entry, no count and no latest time: at=' + s.log[0].at + ' detail=' + JSON.stringify(s.log[0].detail));
});
test('A2-S6 a refusal recorded for a different reason on the same rule is not merged away (attribution mismatches naming different people)', () => {
  const o = org(); let s = createStore();
  s = dec(o, 'acc', { findingKey: key, action: 'accept', reason: 'ok', by: 'rev' }, NOW(1), 'c1', s).e.store;
  s = dec(o, 'acc', { findingKey: key, action: 'accept', reason: 'ok', by: 'view' }, NOW(2), 'c1', s).e.store;
  assert.equal(s.log.length, 2, 'second mismatch (names a different person) collapsed into the first');
});
test('A2-S7 refusal for a half-built org is still logged and is a PermissionDenied', () => {
  const r = dec({ id: 'o1', users: [{ id: 'acc' }] }, 'acc', { findingKey: key, action: 'accept', reason: 'ok' });
  assert.equal(r.e?.code, 'PERMISSION_DENIED', r.e?.name + ': ' + r.e?.message);
});
test('A2-S8 refused signoff action name from the prototype chain is logged with the real action, not "[object Object]"', () => {
  const o = org(); let err; try { recordSignoff(createStore(), { clientId: 'c1', periodId: 'p', run, action: '__proto__', by: 'view', at: NOW(1), auth: { org: o, userId: 'view' } }); } catch (e) { err = e; }
  assert.equal(err?.code, 'PERMISSION_DENIED'); const a = err.store.log[0].detail.action;
  assert.ok(!/object/.test(a), 'logged action = ' + a);
});
test('A2-S9 request_review (a write to the sign-off log) needs more than "view"', () => {
  const o = org(); let st; try { st = recordSignoff(createStore(), { clientId: 'c1', periodId: 'p', run: { ...run, report: mkReport([]) }, action: 'request_review', by: 'view', at: NOW(1), auth: { org: o, userId: 'view' } }); } catch (e) { st = null; }
  assert.equal(st, null, 'a viewer-only user wrote a ready_for_review sign-off event');
});
test('A2-S10 the same user cannot request review and then sign off their own package under auth (separation of duties)', () => {
  const o = org(); const r0 = { ...run, report: mkReport([]) }; const a = { org: o, userId: 'rev' };
  let s = recordSignoff(createStore(), { clientId: 'c1', periodId: 'p', run: r0, action: 'request_review', by: 'rev', at: NOW(1), auth: a });
  let ok = false; try { s = recordSignoff(s, { clientId: 'c1', periodId: 'p', run: r0, action: 'sign_off', by: 'rev', at: NOW(2), auth: a }); ok = true; } catch { /* safe */ }
  assert.equal(ok, false, 'preparer signed off own package; only a same_person_label warning: ' + JSON.stringify(s.signoffs?.c1?.at(-1)?.warnings));
});
test('A2-S11 invalidate with auth cannot smuggle a foreign "by" or skip attribution', () => {
  const o = org(); const r0 = { ...run, report: mkReport([]) };
  // CHANGED (this call only): the two setup writes are the single-user local workspace, declared out loud, because Wave 5.1 made
  // an absent session a refusal in the default (server) store. The assertions are untouched.
  let s = recordSignoff(createLocalStore(), { clientId: 'c1', periodId: 'p', run: r0, action: 'request_review', by: 'rev', at: NOW(1) });
  s = recordSignoff(s, { clientId: 'c1', periodId: 'p', run: r0, action: 'sign_off', by: 'acc', at: NOW(2) });
  const r1 = { ...r0, runId: 'r2' };
  // Diff review of c90be08c, INFO 5: `invalidate` is the approval side, so the store now needs `approve` for it like the page and the
  // route do. An accountant asking for it is refused and nothing is written; a person who may approve records it, and a forged `by`
  // is still not carried anywhere.
  assert.throws(() => recordSignoff(s, { clientId: 'c1', periodId: 'p', run: r1, action: 'invalidate', by: 'Mallory', at: NOW(3), auth: { org: o, userId: 'acc' } }),
    /No role of this user grants that action/, 'an accountant invalidated a period through the store');
  const t = recordSignoff(s, { clientId: 'c1', periodId: 'p', run: r1, action: 'invalidate', by: 'Mallory', at: NOW(3), auth: { org: o, userId: 'rev' } });
  assert.ok(!JSON.stringify(t.log.at(-1)).includes('Mallory') && !JSON.stringify(t.signoffs.c1.at(-1)).includes('Mallory'));
  assert.equal(t.log.at(-1).actor, 'system', 'the invalidation was not recorded as the system action it is');
});
test('A2-S12 store with denials and decisions round-trips and the chain verifies; a forged permission_denied row is detected', () => {
  const o = org(); let s = dec(o, 'view', { findingKey: key, action: 'accept', reason: 'ok' }).e.store;
  s = dec(o, 'acc', { findingKey: key, action: 'accept', reason: 'ok' }, NOW(2), 'c1', s).s; const en = toEntries(s); fromEntries(en);
  const lines = en['log.jsonl'].trim().split('\n').map(JSON.parse); lines[0].detail.rule = 'default-deny'; en['log.jsonl'] = lines.map((l) => JSON.stringify(l)).join('\n') + '\n';
  assert.throws(() => fromEntries(en), /chain|log/);
  assert.equal(verifyChain(s.log).ok, true);
});
test('A2-S13 invalid auth values (0, "", false, null, string, array) never skip the check', () => {
  for (const auth of [0, '', false, null, 'x', [], NaN]) { let ok = false; try { const s = recordDecision(createStore(), { clientId: 'c1', run, input: { findingKey: key, action: 'accept', reason: 'ok', by: 'acc' }, at: NOW(1), auth }); ok = !Object.keys(s.decisions).length ? false : true; } catch { ok = false; } assert.equal(ok, false, 'auth=' + String(auth)); }
});
