// Stage 8: the office record, reachable from the app. The file the app hands out is the entry set the import door verifies, and the
// app can open what it wrote. Every fixture here is synthetic.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ROUTES } from '../../src/server/authz.js';
import { buildHandlers } from '../../src/server/api.js';
import { createRegistry } from '../../src/server/registry.js';
import { createAuditLog } from '../../src/server/audit.js';
import { createStoreService } from '../../src/server/store-service.js';
import { createImportExport } from '../../src/server/import-export.js';
import { createStore, toEntries } from '../../src/office/store.js';
import { addClient, grantRole, PermissionDenied } from '../../src/office/permissions.js';
import { findingKey } from '../../src/office/findings.js';
import { packRecord, unpackRecord, RECORD_FORMAT } from '../../src/server/record-file.js';

const report = { findings: [{ id: 'F1', claimState: 'claimable', currency: 'USD', money: '10.00', sku: 'SKU1' }] };

const world = async () => {
  const registry = createRegistry(); registry.addOrg({ id: 'o1', name: 'One' });
  const owner = registry.addUser({ orgId: 'o1', displayId: 'owner' });
  const acc = registry.addUser({ orgId: 'o1', displayId: 'acc' });
  const org = registry.orgFor({ orgId: 'o1' });
  addClient(org, { id: 'c1', name: 'One' });
  grantRole(org, owner.userKey, 'super_admin', { level: 'org' });
  grantRole(org, acc.userKey, 'accountant', { level: 'client', id: 'c1' });
  const audit = createAuditLog(); const service = createStoreService({ initial: createStore() });
  await service.decide({ org, userId: owner.userKey }, { clientId: 'c1', periodId: 'p1', run: { runId: 'r1', ruleVersion: 'rv1', report }, input: { findingKey: findingKey(report.findings[0]), action: 'accept', reason: 'ok', by: owner.userKey }, at: '2026-12-03T00:00:00.000Z' });
  const workspace = createImportExport({ registry, audit, service });
  const handlers = buildHandlers({ registry, sessions: {}, audit, credentials: {}, admin: {}, invites: {}, service, workspace });
  const session = (who) => ({ userKey: who.userKey, orgId: 'o1' });
  return { registry, org, owner, acc, audit, service, workspace, handlers, session, entries: toEntries(service.read()) };
};

test('WR-1 the record routes exist: export is an export at organization scope, import an import at organization scope', () => {
  const get = ROUTES.find((r) => r.method === 'GET' && r.path === '/api/workspace/export');
  const post = ROUTES.find((r) => r.method === 'POST' && r.path === '/api/workspace/import');
  assert.ok(get, 'no export route'); assert.ok(post, 'no import route');
  assert.equal(get.action, 'export'); assert.equal(get.scope, 'org');
  assert.equal(post.action, 'import'); assert.equal(post.scope, 'org');
});

test('WR-2 the record file states its format and refuses what it is not, in words', () => {
  const entries = { 'log.jsonl': '{}\n' };
  const p = packRecord(entries, { at: '2026-12-05T10:00:00.000Z', orgName: 'One' });
  assert.equal(p.entries, 1); assert.ok(p.name.startsWith('office-record-2026-12-05'));
  const back = unpackRecord(p.text);
  assert.deepEqual(back.entries, entries); assert.equal(back.org, 'One');
  const code = (text) => { try { unpackRecord(text); } catch (e) { return e.code; } return 'no-throw'; };
  assert.equal(code(''), 'EMPTY');
  assert.equal(code('not json'), 'NOT_JSON');
  assert.equal(code(JSON.stringify({ format: 'something-else', entries: {} })), 'WRONG_FORMAT');
  assert.equal(code(JSON.stringify({ format: RECORD_FORMAT })), 'NO_ENTRIES');
  assert.equal(code(JSON.stringify({ format: RECORD_FORMAT, entries: { 'log.jsonl': 5 } })), 'BAD_ENTRY');
});

test('WR-3 the export handler answers the record file itself, and the audit says who exported it', async () => {
  const w = await world();
  const out = w.handlers['workspace.export']({ session: w.session(w.owner), org: w.org });
  assert.equal(out.status, 200);
  assert.equal(out.body.format, RECORD_FORMAT);
  assert.ok(out.body.name.endsWith('.sfa.json'));
  assert.equal(out.body.count, Object.keys(w.entries).length);
  assert.deepEqual(out.body.entries, w.entries, 'the file is not the record the store holds');
  // What the app hands out must be what the app can open: the file parses back to the same entries.
  assert.deepEqual(unpackRecord(JSON.stringify({ format: out.body.format, exportedAt: out.body.exportedAt, entries: out.body.entries })).entries, w.entries);
  const row = w.audit.list().find((e) => e.event === 'export' && e.actor === w.owner.userKey);
  assert.ok(row, 'the export left no audit entry'); assert.equal(row.detail.entries, out.body.count);
});

test('WR-4 export needs the export permission: an accountant is refused and the refusal is recorded', async () => {
  const w = await world();
  assert.throws(() => w.handlers['workspace.export']({ session: w.session(w.acc), org: w.org }), PermissionDenied);
  assert.ok(w.audit.list().some((e) => e.event === 'permission_denied' && e.actor === w.acc.userKey));
});

test('WR-5 import refuses an empty request, a damaged record, and takes a good one', async () => {
  const w = await world();
  const before = JSON.stringify(w.service.read());
  const empty = await w.handlers['workspace.import']({ session: w.session(w.owner), org: w.org, body: {} });
  assert.equal(empty.status, 400); assert.equal(empty.body.rule, 'no-entries');
  assert.equal(JSON.stringify(w.service.read()), before, 'a refused import changed the record');

  // One character changed inside a decision row: the log's chain no longer agrees with the decision file.
  const damaged = { ...w.entries };
  const key = Object.keys(damaged).find((n) => n.endsWith('/decisions.jsonl'));
  damaged[key] = damaged[key].replace('"ok"', '"ok!"');
  const bad = await w.handlers['workspace.import']({ session: w.session(w.owner), org: w.org, body: { entries: damaged } });
  assert.equal(bad.status, 400); assert.equal(bad.body.error, 'refused');
  assert.equal(JSON.stringify(w.service.read()), before, 'a damaged record was written');

  // The same entries into an empty record import, and the import is audited with its counts.
  const fresh = createStoreService({ initial: createStore() });
  const io2 = createImportExport({ registry: w.registry, audit: w.audit, service: fresh });
  const h2 = buildHandlers({ registry: w.registry, sessions: {}, audit: w.audit, credentials: {}, admin: {}, invites: {}, service: fresh, workspace: io2 });
  const ok = await h2['workspace.import']({ session: w.session(w.owner), org: w.org, body: { entries: w.entries } });
  assert.equal(ok.status, 200); assert.deepEqual(ok.body.clients, ['c1']);
  assert.equal(Object.values(fresh.read().decisions).reduce((n, l) => n + l.length, 0), 1);
  assert.ok(w.audit.list().some((e) => e.event === 'import' && e.actor === w.owner.userKey));
});

test('WR-6 a rollback import is refused with its count instead of shortening the record', async () => {
  const w = await world();
  // The record now holds one decision; import an entry set that holds the log but no decision line for it.
  const older = { 'log.jsonl': w.entries['log.jsonl'] };
  const out = await w.handlers['workspace.import']({ session: w.session(w.owner), org: w.org, body: { entries: older } });
  assert.ok(out.status === 409 || out.status === 400, 'a rollback import was not refused: ' + out.status);
  assert.equal(Object.values(w.service.read().decisions).reduce((n, l) => n + l.length, 0), 1, 'the record was shortened');
});

test('WR-7 an entry set naming a client this organization does not have is refused, and nothing is written', async () => {
  const w = await world();
  const before = JSON.stringify(w.service.read());
  const stranger = { ...w.entries };
  const key = Object.keys(stranger).find((n) => n.endsWith('/decisions.jsonl'));
  stranger[key.replace('/c1/', '/zz9/')] = stranger[key];
  delete stranger[key];
  const out = await w.handlers['workspace.import']({ session: w.session(w.owner), org: w.org, body: { entries: stranger } });
  assert.ok(out.status === 400 || out.status === 403, 'an orphan entry set was accepted: ' + out.status);
  assert.equal(JSON.stringify(w.service.read()), before, 'an orphan entry set changed the record');
});

test('WR-8 one audit line per action, either way: a successful export and import leave exactly one line each, a refused import leaves none', async () => {
  const w = await world();
  const count = (event) => w.audit.list().filter((e) => e.event === event).length;
  const beforeExport = count('export'), beforeImport = count('import');
  w.handlers['workspace.export']({ session: w.session(w.owner), org: w.org });
  assert.equal(count('export'), beforeExport + 1, 'one export did not leave exactly one audit line');
  await w.handlers['workspace.import']({ session: w.session(w.owner), org: w.org, body: { entries: w.entries } });
  assert.equal(count('import'), beforeImport + 1, 'one import did not leave exactly one audit line');
  await w.handlers['workspace.import']({ session: w.session(w.owner), org: w.org, body: {} });
  assert.equal(count('import'), beforeImport + 1, 'a refused import wrote an import line, which would read as a successful one');
});
