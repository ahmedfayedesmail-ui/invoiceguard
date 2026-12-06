// Adversarial round 3: store.js. A failing test is a finding.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore, recordDecision, recordSignoff, toEntries, fromEntries } from '../../src/office/store.js';
import { verifyChain } from '../../src/office/log.js';
import { createOrg, addUser, addClient, grantRole } from '../../src/office/permissions.js';
import { findingKey } from '../../src/office/findings.js';
import { mkFinding, mkReport, deepFreeze, NOW } from './helpers.js';
const run = deepFreeze({ runId: 'r1', ruleVersion: 'rv1', report: mkReport([mkFinding({ id: 'F1' })]), inputs: [{ fileSha256: 'a'.repeat(64) }] });
const key = findingKey(run.report.findings[0]);
const emptyRun = deepFreeze({ runId: 'r1', ruleVersion: 'rv1', report: mkReport([]), inputs: [] });
const org = () => { const o = createOrg({ id: 'o1', name: 'O' }); for (const u of ['acc', 'view', 'rev', 'alice', 'bob']) addUser(o, { id: u, name: u }); addClient(o, { id: 'c1', name: 'c1' });
  grantRole(o, 'acc', 'accountant', { level: 'client', id: 'c1' }); grantRole(o, 'view', 'viewer', { level: 'client', id: 'c1' }); grantRole(o, 'rev', 'finance_manager', { level: 'client', id: 'c1' });
  grantRole(o, 'alice', 'finance_manager', { level: 'client', id: 'c1' }); grantRole(o, 'bob', 'finance_manager', { level: 'client', id: 'c1' }); return o; };
const tryDec = (o, userId, input, store = createStore(), at = NOW(1)) => { try { return { s: recordDecision(store, { clientId: 'c1', run, input, at, auth: { org: o, userId } }) }; } catch (e) { return { e }; } };

test('A3-S1 hostile low-privilege user burns all 10 detail slots with distinct attribution claims; a later refusal of someone else is only counted in "refusal-flood"', () => {
  const o = org(); let s = createStore();
  for (let i = 0; i < 12; i++) { const r = tryDec(o, 'acc', { findingKey: key, action: 'accept', reason: 'ok', by: 'n' + i }, s, NOW(i)); s = r.e.store; }
  const r = tryDec(o, 'view', { findingKey: key, action: 'accept', reason: 'ok' }, s, NOW(50)); s = r.e.store;
  assert.ok(s.log.some((e) => e.actor === 'view'), 'the viewer\'s refusal has no entry of its own in the log: ' + JSON.stringify(s.log.slice(-1)));
});
test('A3-S2 the attribution-mismatch reason copies the attacker string without a length bound', () => {
  const o = org(); const big = 'x'.repeat(200000);
  const r = tryDec(o, 'acc', { findingKey: key, action: 'accept', reason: 'ok', by: big });
  const len = JSON.stringify(r.e.store.log).length; assert.ok(len < 5000, 'one refusal entry is ' + len + ' bytes');
});
test('A3-S3 two different actors that share an 80-char prefix collapse into one refusal entry', () => {
  const o = org(); const p = 'u'.repeat(80); for (const id of [p + 'A', p + 'B']) { addUser(o, { id, name: id }); }
  let s = createStore();
  for (const id of [p + 'A', p + 'B']) { const r = tryDec(o, id, { findingKey: key, action: 'accept', reason: 'ok' }, s); s = r.e.store; }
  assert.equal(s.log.length, 2, 'log has ' + s.log.length + ' entries for 2 distinct refused users');
});
test('A3-S4 lastAt of a collapsed refusal can go backwards / be arbitrary text', () => {
  const o = org(); let s = createStore();
  for (const at of [NOW(10), 'yesterday-ish', NOW(1)]) { const r = tryDec(o, 'view', { findingKey: key, action: 'accept', reason: 'ok' }, s, at); s = r.e.store; }
  const e = s.log.at(-1); assert.ok(e.detail.lastAt >= e.at && /^\d{4}-/.test(e.detail.lastAt), 'lastAt=' + e.detail.lastAt + ' at=' + e.at);
});
test('A3-S5 non-string "by" (array/object/number) is silently relabelled to the signed-in user instead of refused', () => {
  const o = org();
  for (const by of [['rev'], { id: 'rev' }, 7]) { const r = tryDec(o, 'acc', { findingKey: key, action: 'accept', reason: 'ok', by }); assert.equal(r.e?.rule, 'attribution-mismatch', 'by=' + JSON.stringify(by) + ' accepted'); }
});
test('A3-S6 loaded org with look-alike user "acc " : a write by "acc " is not recorded as "acc" (A2-S2 in its only reachable form)', () => {
  const o = org(); o.users.push({ id: 'acc ', name: 'x' }); grantRole(o, 'acc ', 'accountant', { level: 'client', id: 'c1' });
  const r = tryDec(o, 'acc ', { findingKey: key, action: 'accept', reason: 'ok' });
  assert.notEqual(r.s?.decisions.c1[0].by, 'acc');
});
test('A3-S7 invalidate under auth records an attacker-chosen "by" nowhere false (actor must be system, by must not be a forged name)', () => {
  const o = org(); let s = createStore(); const so = (a, u, st, extra = {}) => recordSignoff(st, { clientId: 'c1', periodId: 'P', run: emptyRun, action: a, by: u, at: NOW(5), auth: { org: o, userId: u }, ...extra });
  s = so('request_review', 'alice', s); s = so('sign_off', 'bob', s);
  const run2 = deepFreeze({ runId: 'r1', ruleVersion: 'rv1', report: mkReport([mkFinding({ id: 'F2' })]), inputs: [] });
  // INFO 5 of the c90be08c diff review: invalidate needs `approve` in the store too, so the request comes from a finance manager.
  const s2 = recordSignoff(s, { clientId: 'c1', periodId: 'P', run: run2, action: 'invalidate', by: 'bob', at: NOW(6), auth: { org: o, userId: 'alice' } });
  const last = s2.signoffs.c1.at(-1); assert.ok(JSON.stringify(last).indexOf('"bob"') < 0 || last.reviewedBy !== 'bob');
  assert.equal(s2.log.at(-1).actor, 'system');
});
test('A3-S8 SoD: sign-off of period P1 is checked against the LAST sign-off of the client (another period), so the preparer of P1 can approve it', () => {
  const o = org(); let s = createStore();
  const so = (a, u, p, st) => recordSignoff(st, { clientId: 'c1', periodId: p, run: emptyRun, action: a, by: u, at: NOW(5), auth: { org: o, userId: u } });
  s = so('request_review', 'alice', 'P1', s); s = so('request_review', 'bob', 'P2', s);
  let ok = false, out; try { out = so('sign_off', 'alice', 'P1', s); ok = out.signoffs.c1.at(-1).state === 'signed_off'; } catch {}
  assert.equal(ok, false, 'alice signed off the period she prepared');
});
test('A3-S9 SoD compares the raw user id with a cleaned/truncated preparedBy label: an 90-char id signs off its own work', () => {
  const o = org(); const id = 'L'.repeat(90); addUser(o, { id, name: 'long' }); grantRole(o, id, 'finance_manager', { level: 'client', id: 'c1' });
  let s = createStore(); const so = (a, st) => recordSignoff(st, { clientId: 'c1', periodId: 'P', run: emptyRun, action: a, by: id, at: NOW(5), auth: { org: o, userId: id } });
  s = so('request_review', s); let ok = false; try { s = so('sign_off', s); ok = s.signoffs.c1.at(-1).state === 'signed_off'; } catch {}
  assert.equal(ok, false, 'self sign-off accepted');
});
test('A3-S10 SoD with newline in id: preparedBy label has a space, userId a newline', () => {
  const o = org(); const id = 'ann\nlee'; addUser(o, { id, name: 'x' }); grantRole(o, id, 'finance_manager', { level: 'client', id: 'c1' });
  let s = createStore(); const so = (a, st) => recordSignoff(st, { clientId: 'c1', periodId: 'P', run: emptyRun, action: a, by: id, at: NOW(5), auth: { org: o, userId: id } });
  s = so('request_review', s); let ok = false; try { s = so('sign_off', s); ok = s.signoffs.c1.at(-1).state === 'signed_off'; } catch {}
  assert.equal(ok, false, 'self sign-off accepted');
});
test('A3-S11 recordSignoff requirements: viewer cannot request_review; reviewer(approve only) cannot reopen; unknown action name is refused with a log entry', () => {
  const o = org(); addUser(o, { id: 'r2', name: 'r2' }); grantRole(o, 'r2', 'reviewer', { level: 'client', id: 'c1' });
  let s = createStore(); const go = (u, a, st) => { try { return { s: recordSignoff(st, { clientId: 'c1', periodId: 'P', run: emptyRun, action: a, by: u, at: NOW(5), auth: { org: o, userId: u } }) }; } catch (e) { return { e }; } };
  assert.ok(go('view', 'request_review', s).e); assert.ok(go('r2', 'request_review', s).e);
  const r = go('acc', '__proto__', s); assert.ok(r.e);
});
test('A3-S12 auth omitted is full bypass (reachability note): a handler passing req.session?.auth with no session writes unchecked and unlogged', () => {
  // CHANGED (assertions only), Wave 5.1 Phase 1: the behaviour this test asked for is now the behaviour, and the assertion is
  // stronger. Wave 5 let an absent auth context write, so the old assertion could only check that nothing was recorded; a refusal
  // now records NOTHING for the client and DOES record the refusal in the audit log, which is what "unlogged bypass" was about.
  const o = org(); const s = recordDecision(createStore(), { clientId: 'c1', run, input: { findingKey: key, action: 'accept', reason: 'ok', by: 'anyone' }, at: NOW(1), auth: undefined });
  assert.equal((s.decisions.c1 ?? []).length, 0, 'write accepted with auth undefined');
  const denial = s.log.at(-1);
  assert.equal(denial?.event, 'permission_denied', 'the refusal was not logged: ' + JSON.stringify(denial));
  assert.equal(denial.detail.rule, 'no-session', 'refusal rule = ' + denial.detail.rule);
});

// Wave 5.1: the round-3 cap collapsed distinct refusals past a fixed number into one "refusal-flood" summary, which is exactly
// the silencing the cap was meant to prevent: whoever was refused after the cap could not be read out of the log. Replaced by an
// uncapped log that folds only an immediate identical repeat into one entry with a count.
test('A3-S1R every distinct refusal keeps its own entry with its actor, however many came before', () => {
  const o = org(); let s = createStore();
  const many = [];
  for (let i = 0; i < 12; i++) { const id = 'u' + i; addUser(o, { id, name: id }); many.push(id); }
  for (const id of many) { const r = tryDec(o, id, { findingKey: key, action: 'accept', reason: 'ok' }, s, NOW(1)); s = r.e.store; }
  const r = tryDec(o, 'view', { findingKey: key, action: 'accept', reason: 'ok' }, s, NOW(50)); s = r.e.store;
  const entries = s.log.filter((e) => e.event === 'permission_denied');
  assert.equal(entries.length, 13, 'log has ' + entries.length + ' refusal entries for 13 distinct refused users');
  assert.ok(entries.some((e) => e.actor === 'view'), 'the last refusal is only summarised, not recorded');
  assert.equal(entries.some((e) => e.detail?.rule === 'refusal-flood'), false, 'a summary entry still replaces real refusals');
  assert.equal(new Set(entries.map((e) => e.actor)).size, 13);
});
test('A3-S1S an immediate identical repeat is one entry carrying a count and the last time it happened', () => {
  const o = org(); let s = createStore();
  for (let i = 0; i < 5; i++) { const r = tryDec(o, 'view', { findingKey: key, action: 'accept', reason: 'ok' }, s, NOW(i)); s = r.e.store; }
  const entries = s.log.filter((e) => e.event === 'permission_denied');
  assert.equal(entries.length, 1); assert.equal(entries[0].detail.repeats, 5); assert.ok(entries[0].detail.lastAt >= entries[0].at);
  assert.ok(verifyChain(s.log).ok);
});
test('A3-S1T the uncapped log still survives a round trip through the workspace entries with its chain intact', () => {
  const o = org(); let s = createStore();
  for (let i = 0; i < 15; i++) { const id = 'v' + i; addUser(o, { id, name: id }); const r = tryDec(o, id, { findingKey: key, action: 'accept', reason: 'ok' }, s, NOW(i)); s = r.e.store; }
  const back = fromEntries(toEntries(s));
  assert.equal(back.log.filter((e) => e.event === 'permission_denied').length, 15);
  assert.ok(verifyChain(back.log).ok);
});
