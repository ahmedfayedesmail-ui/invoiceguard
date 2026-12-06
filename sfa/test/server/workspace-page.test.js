// Stage 8: the record page. The pages carry no script, so this page is the only way a person can press export or open a record; the page
// itself decides nothing, it calls the same two API routes and renders their answer. Every fixture here is synthetic.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRegistry } from '../../src/server/registry.js';
import { createSessionStore } from '../../src/server/sessions.js';
import { createAuditLog } from '../../src/server/audit.js';
import { createAdmin } from '../../src/server/admin.js';
import { createCredentialStore, createAuthHandlers } from '../../src/server/login.js';
import { createThrottle } from '../../src/server/credentials.js';
import { createInvites } from '../../src/server/invites.js';
import { createStoreService } from '../../src/server/store-service.js';
import { createAuthz } from '../../src/server/authz.js';
import { buildHandlers } from '../../src/server/api.js';
import { createAdminUi } from '../../src/server/admin-ui.js';
import { createImportExport } from '../../src/server/import-export.js';
import { createStore, toEntries } from '../../src/office/store.js';
import { grantRole, addClient } from '../../src/office/permissions.js';
import { findingKey } from '../../src/office/findings.js';
import { packRecord, unpackRecord } from '../../src/server/record-file.js';

const report = { findings: [{ id: 'F1', claimState: 'claimable', currency: 'USD', money: '10.00', sku: 'SKU1' }] };

const world = async () => {
  const registry = createRegistry(); registry.addOrg({ id: 'o1', name: 'Haddad Trading' });
  const owner = registry.addUser({ orgId: 'o1', displayId: 'owner' });
  const viewer = registry.addUser({ orgId: 'o1', displayId: 'viewer' });
  const org = registry.orgFor({ orgId: 'o1' });
  addClient(org, { id: 'c1', name: 'Alpha' });
  grantRole(org, owner.userKey, 'super_admin', { level: 'org' });
  grantRole(org, viewer.userKey, 'viewer', { level: 'client', id: 'c1' });
  const sessions = createSessionStore(); const audit = createAuditLog(); const credentials = createCredentialStore();
  const admin = createAdmin({ registry, audit }); const invites = createInvites({ registry, audit, credentials });
  const service = createStoreService({ initial: createStore() });
  await service.decide({ org, userId: owner.userKey }, { clientId: 'c1', periodId: 'p1', run: { runId: 'r1', ruleVersion: 'rv1', report }, input: { findingKey: findingKey(report.findings[0]), action: 'accept', reason: 'ok', by: owner.userKey }, at: '2026-12-03T00:00:00.000Z' });
  const workspace = createImportExport({ registry, audit, service });
  const auth = createAuthHandlers({ registry, sessions, audit, credentials, throttle: createThrottle({ baseDelayMs: 0, maxDelayMs: 0 }) });
  const handlers = { ...buildHandlers({ registry, sessions, audit, credentials, admin, invites, service, workspace }), login: auth.login, logout: auth.logout };
  const authz = createAuthz({ registry, sessions, audit, handlers });
  const ui = createAdminUi({ authz, sessions, audit, registry, decisions: (orgId, id) => service.read().decisions?.[id] ?? [], key: 'test-csrf-key-0123456789' });
  const tokens = new Map();
  const cookie = (who) => { if (!tokens.has(who.userKey)) tokens.set(who.userKey, sessions.mint({ userKey: who.userKey, orgId: 'o1' }).token); return 'sfa_session=' + tokens.get(who.userKey); };
  const csrf = (who) => ui.csrfFor(sessions.verify(tokens.get(who.userKey)));
  const entries = toEntries(service.read());
  return { registry, org, owner, viewer, sessions, audit, ui, cookie, csrf, service, entries };
};

test('WP-1 the record page offers both actions in plain words, with no script', async () => {
  const w = await world();
  const r = await w.ui.handle({ method: 'GET', path: '/admin/workspace', cookieHeader: w.cookie(w.owner) });
  assert.equal(r.status, 200);
  assert.match(r.body, /action="\/admin\/workspace\/export"/);
  assert.match(r.body, /action="\/admin\/workspace\/import"/);
  assert.match(r.body, /enctype="multipart\/form-data"/);
  assert.match(r.body, /Download the record/);
  assert.match(r.body, /Open the record/);
  // The page must say what the file is not, so nobody thinks it carries the checks' snapshots.
  assert.match(r.body, /not<\/strong> the workspace file/);
  assert.match(r.body, /\.sfaws/);
  assert.equal(/<script/i.test(r.body), false);
});

test('WP-2 a person without the export permission is refused the record and sees none of it', async () => {
  const w = await world();
  const r = await w.ui.handle({ method: 'GET', path: '/admin/workspace', cookieHeader: w.cookie(w.viewer) });
  assert.equal(r.status, 403);
  assert.equal(/decisions\.jsonl/.test(r.body), false, 'a refused page leaked the record');
});

test('WP-3 pressing download answers the record file itself, and the file opens back to the same entries', async () => {
  const w = await world();
  const r = await w.ui.handle({ method: 'POST', path: '/admin/workspace/export', cookieHeader: w.cookie(w.owner), body: { csrf: w.csrf(w.owner) } });
  assert.equal(r.status, 200);
  assert.match(String(r.headers['Content-Disposition']), /attachment; filename="office-record-\d{4}-\d{2}-\d{2}\.sfa\.json"/);
  const back = unpackRecord(r.body);
  assert.deepEqual(back.entries, w.entries, 'the downloaded file is not the record');
});

test('WP-4 a download without the form token changes nothing and is recorded as a refusal', async () => {
  const w = await world();
  const before = w.audit.list().filter((e) => e.event === 'export').length;
  const r = await w.ui.handle({ method: 'POST', path: '/admin/workspace/export', cookieHeader: w.cookie(w.owner), body: { csrf: 'wrong' } });
  assert.equal(r.status, 403);
  assert.equal(w.audit.list().filter((e) => e.event === 'export').length, before, 'a refused download still exported');
  assert.ok(w.audit.list().some((e) => e.event === 'csrf_refused'), 'a post without its form token was not recorded');
});

test('WP-5 opening a record file adds it to the record and says how many entries came in', async () => {
  const w = await world();
  const fresh = createStoreService({ initial: createStore() });
  const io2 = createImportExport({ registry: w.registry, audit: w.audit, service: fresh });
  const auth = createAuthHandlers({ registry: w.registry, sessions: w.sessions, audit: w.audit, credentials: createCredentialStore(), throttle: createThrottle({ baseDelayMs: 0, maxDelayMs: 0 }) });
  const handlers = { ...buildHandlers({ registry: w.registry, sessions: w.sessions, audit: w.audit, credentials: {}, admin: createAdmin({ registry: w.registry, audit: w.audit }), invites: createInvites({ registry: w.registry, audit: w.audit, credentials: createCredentialStore() }), service: fresh, workspace: io2 }), login: auth.login, logout: auth.logout };
  const authz = createAuthz({ registry: w.registry, sessions: w.sessions, audit: w.audit, handlers });
  const ui2 = createAdminUi({ authz, sessions: w.sessions, audit: w.audit, registry: w.registry, decisions: () => [], key: 'test-csrf-key-0123456789' });
  const text = packRecord(w.entries, { at: '2026-12-05T09:00:00.000Z', orgName: 'Haddad Trading' }).text;
  const r = await ui2.handle({ method: 'POST', path: '/admin/workspace/import', cookieHeader: w.cookie(w.owner), body: { csrf: ui2.csrfFor(w.sessions.verify(w.cookie(w.owner).split('=')[1])) }, uploads: [{ name: 'record', filename: 'office-record.sfa.json', bytes: Buffer.from(text) }] });
  assert.equal(r.status, 303);
  assert.match(String(r.headers.Location), /\/admin\/workspace\?imported=\d+/);
  assert.equal(Object.values(fresh.read().decisions).reduce((n, l) => n + l.length, 0), 1, 'the file was not imported');
});

test('WP-6 a damaged record file is refused on the page with a sentence, and nothing changes', async () => {
  const w = await world();
  const before = JSON.stringify(w.service.read());
  const damaged = packRecord({ ...w.entries, 'log.jsonl': (w.entries['log.jsonl'] ?? '').replace('"ok"', '"ok!"') }, { at: '2026-12-05T09:00:00.000Z' }).text;
  const r = await w.ui.handle({ method: 'POST', path: '/admin/workspace/import', cookieHeader: w.cookie(w.owner), body: { csrf: w.csrf(w.owner) }, uploads: [{ name: 'record', filename: 'x.sfa.json', bytes: Buffer.from(damaged) }] });
  assert.ok(r.status === 400 || r.status === 409, 'a damaged record was accepted: ' + r.status);
  assert.match(r.body, /Not opened\./);
  assert.equal(JSON.stringify(w.service.read()), before, 'a damaged record changed the record');
});
