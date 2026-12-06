// Wave 5.1 Phase 2: workspace import/export gated on the engine (auth design review R5).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRegistry } from '../../src/server/registry.js';
import { createAuditLog } from '../../src/server/audit.js';
import { createStoreService } from '../../src/server/store-service.js';
import { createImportExport } from '../../src/server/import-export.js';
import { createStore, toEntries } from '../../src/office/store.js';
import { addClient, grantRole, PermissionDenied } from '../../src/office/permissions.js';
import { findingKey } from '../../src/office/findings.js';

const report = { findings: [{ id: 'F1', claimState: 'claimable', currency: 'USD', money: '10.00', sku: 'SKU1' }] };

const world = async () => {
  const registry = createRegistry(); registry.addOrg({ id: 'o1', name: 'One' });
  const owner = registry.addUser({ orgId: 'o1', displayId: 'owner' });
  const acc = registry.addUser({ orgId: 'o1', displayId: 'acc' });
  const org = registry.orgFor({ orgId: 'o1' });
  addClient(org, { id: 'c1', name: 'One' }); grantRole(org, owner.userKey, 'super_admin', { level: 'org' }); grantRole(org, acc.userKey, 'accountant', { level: 'client', id: 'c1' });
  const audit = createAuditLog(); const service = createStoreService({ initial: createStore() });
  await service.decide({ org, userId: owner.userKey }, { clientId: 'c1', periodId: 'p1', run: { runId: 'r1', ruleVersion: 'rv1', report }, input: { findingKey: findingKey(report.findings[0]), action: 'accept', reason: 'ok', by: owner.userKey }, at: '2026-12-03T00:00:00.000Z' });
  const io = createImportExport({ registry, audit, service });
  const session = (who) => ({ userKey: who.userKey, orgId: 'o1' });
  return { registry, org, owner, acc, audit, service, io, session, entries: toEntries(service.read()) };
};

test('IE-1 export needs the export action: an accountant is refused, audited, and the owner gets entries', async () => {
  const w = await world();
  assert.throws(() => w.io.export({ session: w.session(w.acc) }), PermissionDenied);
  assert.ok(w.audit.list().some((e) => e.event === 'permission_denied' && e.actor === w.acc.userKey));
  const out = w.io.export({ session: w.session(w.owner) });
  assert.ok(Object.keys(out.entries).length > 0);
  assert.ok(w.audit.list().some((e) => e.event === 'export' && e.actor === w.owner.userKey));
});

test('IE-2 import with no session is refused and writes nothing', async () => {
  const w = await world();
  const before = JSON.stringify(w.service.read());
  await assert.rejects(w.io.import({ session: null, entries: w.entries }), PermissionDenied);
  assert.equal(JSON.stringify(w.service.read()), before);
});

test('IE-3 import by an accountant is refused even though the entries are valid, and the refusal is recorded', async () => {
  const w = await world();
  const before = JSON.stringify(w.service.read());
  await assert.rejects(w.io.import({ session: w.session(w.acc), entries: w.entries }), PermissionDenied);
  assert.equal(JSON.stringify(w.service.read()), before);
  assert.ok(w.audit.list().some((e) => e.event === 'permission_denied' && e.action === 'import'));
});

test('IE-4 an owner import is verified, written through the single writer, and audited with counts', async () => {
  const w = await world();
  const fresh = createStoreService({ initial: createStore() });
  const io = createImportExport({ registry: w.registry, audit: w.audit, service: fresh });
  const out = await io.import({ session: w.session(w.owner), entries: w.entries, source: 'test' });
  assert.deepEqual(out.clients, ['c1']);
  assert.equal(out.entries, Object.keys(w.entries).length);
  assert.equal(Object.values(fresh.read().decisions).reduce((n, l) => n + l.length, 0), 1);
  const e = w.audit.list().find((x) => x.event === 'import');
  assert.equal(e.detail.source, 'test'); assert.equal(e.detail.decisions, 1);
});

test('IE-5 an import cannot bring in a client the organization does not list', async () => {
  const w = await world();
  // Same owner, same audit log, but an organization that lists no clients: the entries name c1, so the import is refused.
  const other = createRegistry(); other.addOrg({ id: 'o2', name: 'Two' });
  const boss = other.addUser({ orgId: 'o2', displayId: 'boss' });
  grantRole(other.orgFor({ orgId: 'o2' }), boss.userKey, 'super_admin', { level: 'org' });
  const fresh = createStoreService({ initial: createStore() });
  const io = createImportExport({ registry: other, audit: w.audit, service: fresh });
  await assert.rejects(io.import({ session: { userKey: boss.userKey, orgId: 'o2' }, entries: w.entries }), PermissionDenied);
  assert.equal(Object.keys(fresh.read().decisions).length, 0);
});

test('IE-6 a tampered entry set is rejected before anything is written', async () => {
  const w = await world();
  const tampered = { ...w.entries };
  const logKey = Object.keys(tampered).find((k) => k === 'log.jsonl');
  assert.ok(logKey, 'the store has a log to tamper with');
  tampered[logKey] = tampered[logKey].replace('"action":"accept"', '"action":"dismiss"');
  const fresh = createStoreService({ initial: createStore() });
  const io = createImportExport({ registry: w.registry, audit: w.audit, service: fresh });
  await assert.rejects(io.import({ session: w.session(w.owner), entries: tampered }));
  assert.equal(Object.keys(fresh.read().decisions).length, 0);
});

// Phase 6 adversarial: an import is also a way to roll the record back. Restoring an older, valid, correctly chained entry set would
// silently delete decisions that were made after it, and the chain cannot see that because the old set is internally consistent.
test('IE-7 an import that would remove recorded decisions is refused, and the refusal says what it would have removed', async () => {
  const w = await world();
  const older = w.entries; // one decision
  const key2 = findingKey({ id: 'F2', claimState: 'claimable', currency: 'USD', money: '5.00', sku: 'SKU2' });
  await w.service.decide({ org: w.org, userId: w.owner.userKey }, { clientId: 'c1', periodId: 'p1', run: { runId: 'r1', ruleVersion: 'rv1', report: { findings: [{ id: 'F2', claimState: 'claimable', currency: 'USD', money: '5.00', sku: 'SKU2' }] } }, input: { findingKey: key2, action: 'accept', reason: 'second', by: w.owner.userKey }, at: '2026-12-03T01:00:00.000Z' });
  assert.equal(w.service.read().decisions.c1.length, 2);
  await assert.rejects(w.io.import({ session: w.session(w.owner), entries: older, source: 'rollback' }), /remove/i);
  assert.equal(w.service.read().decisions.c1.length, 2, 'the rollback went through');
  assert.ok(w.audit.list().some((e) => e.event === 'import_refused' && e.detail?.wouldRemove === 1));
});

test('IE-8 an import that keeps or adds decisions is allowed and recorded with the counts before and after', async () => {
  const w = await world();
  const fresh = createStoreService({ initial: createStore() });
  const io = createImportExport({ registry: w.registry, audit: w.audit, service: fresh });
  await io.import({ session: w.session(w.owner), entries: w.entries, source: 'first' });
  const again = await io.import({ session: w.session(w.owner), entries: w.entries, source: 'same' });
  assert.equal(again.entries > 0, true);
  const e = w.audit.list().filter((x) => x.event === 'import').at(-1);
  assert.equal(e.detail.decisionsBefore, 1); assert.equal(e.detail.decisionsAfter, 1);
});
