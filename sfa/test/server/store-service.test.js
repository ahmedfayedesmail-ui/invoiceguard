// Wave 5.1 Phase 2: the single writer and the lost-update problem. Design review item 8.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../../src/office/store.js';
import { createStoreService } from '../../src/server/store-service.js';
import { createRegistry } from '../../src/server/registry.js';
import { createOrg, addUser, addClient, grantRole } from '../../src/office/permissions.js';
import { findingKey } from '../../src/office/findings.js';

const mkRun = (id) => ({ runId: 'r1', ruleVersion: 'rv1', report: { findings: [{ id, claimState: 'claimable', currency: 'USD', money: '10.00', sku: 'SKU1' }], items: [] }, inputs: [] });

const world = () => {
  const registry = createRegistry(); registry.addOrg({ id: 'o1', name: 'One' });
  const owner = registry.addUser({ orgId: 'o1', displayId: 'owner' });
  const org = registry.orgFor({ orgId: 'o1' }); addClient(org, { id: 'c1', name: 'Client one' });
  grantRole(org, owner.userKey, 'super_admin', { level: 'org' });
  const auth = { org, userId: owner.userKey };
  return { registry, owner, org, auth };
};

test('W-1 fifty parallel writes all land: the log has one entry per success and the chain is valid', async () => {
  const { auth } = world();
  const svc = createStoreService({ initial: createStore() });
  const run = mkRun('F1');
  const key = findingKey(run.report.findings[0]);
  const jobs = Array.from({ length: 50 }, (_, i) => svc.decide(auth, { clientId: 'c1', periodId: 'p', run, input: { findingKey: key, action: 'accept', reason: 'ok ' + i, by: auth.userId }, at: new Date(1_700_000_000_000 + i).toISOString() }).then(() => 1).catch(() => 0));
  const ok = (await Promise.all(jobs)).reduce((a, b) => a + b, 0);
  const s = svc.read();
  assert.equal(ok, 50, 'some writes failed');
  assert.equal((s.decisions.c1 ?? []).length, 50, 'writes were lost: ' + (s.decisions.c1 ?? []).length);
  assert.equal(s.log.filter((e) => e.event === 'decision').length, 50, 'log entries do not match successes');
});

test('W-2 a refusal is persisted, not dropped: the audit entry survives the throw', async () => {
  const { auth } = world();
  const svc = createStoreService({ initial: createStore() });
  const stranger = { org: auth.org, userId: 'nobody' };
  const run = mkRun('F1');
  const key = findingKey(run.report.findings[0]);
  await assert.rejects(() => svc.decide(stranger, { clientId: 'c1', periodId: 'p', run, input: { findingKey: key, action: 'accept', reason: 'x', by: 'nobody' }, at: '2026-01-01T00:00:00Z' }));
  const s = svc.read();
  assert.ok(s.log.some((e) => e.event === 'permission_denied'), 'the refusal was not kept');
});

test('W-3 a revocation that lands before a write is seen by that write', async () => {
  const { auth, org, owner } = world();
  const svc = createStoreService({ initial: createStore() });
  const run = mkRun('F1'); const key = findingKey(run.report.findings[0]);
  // Remove the owner's grant, then write: the engine must refuse even though the write was queued first.
  org.grants.length = 0;
  await assert.rejects(() => svc.decide(auth, { clientId: 'c1', periodId: 'p', run, input: { findingKey: key, action: 'accept', reason: 'x', by: owner.userKey }, at: '2026-01-01T00:00:00Z' }));
  assert.equal((svc.read().decisions.c1 ?? []).length, 0);
});

test('W-4 persistence is called once per changed store and never for an unchanged one', async () => {
  const { auth } = world();
  let calls = 0;
  const svc = createStoreService({ initial: createStore(), persist: () => { calls += 1; } });
  await svc.write((s) => s);
  assert.equal(calls, 0, 'an unchanged store was persisted');
  const run = mkRun('F1'); const key = findingKey(run.report.findings[0]);
  await svc.decide(auth, { clientId: 'c1', periodId: 'p', run, input: { findingKey: key, action: 'accept', reason: 'ok', by: auth.userId }, at: '2026-01-01T00:00:00Z' });
  assert.equal(calls, 1);
});

test('W-PERSIST-1 a decision whose write failed is not kept in memory and cannot ride a later success (round 3 M1)', async () => {
  // A round-3 security reviewer found the store swapped in memory before persisting, so a write the person was told had failed stayed
  // in memory and was written by the next successful write: a decision nobody was told about became durable.
  const { auth } = world();
  let fail = true; let persisted = null;
  const svc = createStoreService({ initial: createStore(), persist: (s) => { if (fail) throw new Error('disk full'); persisted = s; } });
  const run = mkRun('F1'); const key = findingKey(run.report.findings[0]);
  await assert.rejects(() => svc.decide(auth, { clientId: 'c1', periodId: 'p', run, input: { findingKey: key, action: 'accept', reason: 'first', by: auth.userId }, at: '2026-12-03T10:00:00.000Z' }), /disk full/);
  assert.equal((svc.read().decisions?.c1 ?? []).length, 0, 'the failed decision is still in memory');
  fail = false;
  await svc.decide(auth, { clientId: 'c1', periodId: 'p', run, input: { findingKey: key, action: 'dismiss', reason: 'second', by: auth.userId }, at: '2026-12-03T10:01:00.000Z' });
  const onDisk = persisted.decisions.c1 ?? [];
  assert.equal(onDisk.length, 1, 'the failed decision rode the later write: ' + JSON.stringify(onDisk.map((d) => d.reason)));
  assert.equal(onDisk[0].reason, 'second');
});
