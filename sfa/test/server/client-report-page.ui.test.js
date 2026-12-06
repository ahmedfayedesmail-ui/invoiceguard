// The client report page: the page a person reads, prints or saves and hands to their client. It carries the figure the check recorded
// for each finding, the decisions with who recorded them, what was checked and what was not, and no total the record does not hold.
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
import { createStore } from '../../src/office/store.js';
import { grantRole, addClient } from '../../src/office/permissions.js';
import { findingKey } from '../../src/office/findings.js';

const world = (rec, decisionsList = []) => {
  const registry = createRegistry(); registry.addOrg({ id: 'o1', name: 'Haddad Trading' });
  const owner = registry.addUser({ orgId: 'o1', displayId: 'owner', name: 'Nour' });
  const org = registry.orgFor({ orgId: 'o1' }); addClient(org, { id: 'c1', name: 'Split Ltd' });
  grantRole(org, owner.userKey, 'super_admin', { level: 'org' });
  const sessions = createSessionStore(); const audit = createAuditLog(); const credentials = createCredentialStore();
  const admin = createAdmin({ registry, audit }); const invites = createInvites({ registry, audit, credentials });
  const service = createStoreService({ initial: createStore() });
  const data = (orgId, clientId) => (clientId === 'c1' ? rec : null);
  const auth = createAuthHandlers({ registry, sessions, audit, credentials, throttle: createThrottle({ baseDelayMs: 0, maxDelayMs: 0 }) });
  const handlers = { ...buildHandlers({ registry, sessions, audit, credentials, admin, invites, service, data }), login: auth.login, logout: auth.logout };
  const authz = createAuthz({ registry, sessions, audit, handlers });
  const ui = createAdminUi({ authz, sessions, audit, registry, data, decisions: () => decisionsList, signoffs: () => [], key: 'test-csrf-key-0123456789', timeZone: 'Europe/Berlin' });
  const cookie = 'sfa_session=' + sessions.mint({ userKey: owner.userKey, orgId: 'o1' }).token;
  return { ui, cookie };
};

const FINDING = { id: 'F1', sku: 'SYN-SKU-002', rule: 'D7', title: 'a fee appeared', claimState: 'unverified_file', currency: 'GBP', money: '0.41' };
const REC = { periodId: 'p1', runId: 'run-1', ruleVersion: 'rv1', report: { findings: [FINDING], totals: { byCurrency: {} } }, inputs: [] };

test('CREPORT-1 the client report page renders, with the recorded figure, the decision and who recorded it', async () => {
  const decision = { id: 'D-1', clientId: 'c1', findingKey: findingKey(FINDING), action: 'accept', state: 'accepted', reason: 'checked the rows', by: 'Nour', at: '2026-12-05T10:00:00.000Z' };
  const w = world(REC, [decision]);
  const r = await w.ui.handle({ method: 'GET', path: '/admin/clients/c1/report', cookieHeader: w.cookie });
  assert.equal(r.status, 200, 'the client report page is not served');
  assert.match(String(r.headers['Content-Type']), /text\/html/);
  assert.match(r.body, /Client report/, 'the page does not say what it is');
  assert.match(r.body, /Split Ltd/, 'the page does not name the client');
  assert.match(r.body, /a fee appeared/, 'the finding is not on the page');
  assert.match(r.body, /0\.41 GBP/, 'the figure the check recorded is not on the page');
  assert.match(r.body, /accepted by Nour/, 'the decision does not say who recorded it');
  assert.match(r.body, /checked the rows/, 'the reason the decision was recorded is not on the page');
  assert.match(r.body, /did not check/i, 'the page does not say what was not checked');
  assert.doesNotMatch(r.body, /<script/i, 'the page carries a script');
  assert.match(r.body, /@media print/, 'the page has no print stylesheet, so it cannot be printed or saved as a report');
  assert.doesNotMatch(r.body, /0\.82 GBP/, 'the page shows a total the record does not hold');
  assert.doesNotMatch(r.body, /there is no login/, 'the page says there is no login, which is false in the app that shows it');
});

test('CREPORT-2 the client page links to the report, and a client with no check has no report to read', async () => {
  const w = world(REC);
  const page = await w.ui.handle({ method: 'GET', path: '/admin/clients/c1', cookieHeader: w.cookie });
  assert.equal(page.status, 200);
  assert.match(page.body, /href="\/admin\/clients\/c1\/report"/, 'the client page offers no way to reach the report');
  const none = world(null);
  const r = await none.ui.handle({ method: 'GET', path: '/admin/clients/c1/report', cookieHeader: none.cookie });
  assert.equal(r.status, 404, 'a client with no check still gets a report page');
  assert.match(r.body, /No check yet/, 'the page does not say why there is no report');
});

// Found by reading the rendered page, not by a test: a next step that arrived as an object printed "[object Object]", an estimate whose
// figure is recorded in extraMoney said "no figure is given" while the summary showed its figure, and the source-row counts printed zero
// over a finding that cited rows. The page is the one a client reads, so each of those is a false or broken sentence.
test('CREPORT-3 the page never prints a broken value, and an estimate row shows the estimate figure it is counted from', async () => {
  const est = { id: 'F2', sku: 'SYN-SKU-002', rule: 'D4', title: 'charged 8.00, Fee Preview expects 3.95', claimState: 'estimate_only', currency: 'USD', money: null, extraMoney: '125.55', nextStep: { text: 'Ask Amazon to confirm the fee.', code: 'ask' } };
  const rec = { periodId: 'p1', runId: 'run-1', ruleVersion: 'rv1', report: { findings: [est], totals: { byCurrency: { USD: { estimate: { minor: 12555, count: 1 } } } } }, inputs: [] };
  const w = world(rec);
  const r = await w.ui.handle({ method: 'GET', path: '/admin/clients/c1/report', cookieHeader: w.cookie });
  assert.equal(r.status, 200);
  assert.doesNotMatch(r.body, /\[object Object\]/, 'the page prints a broken value where a sentence belongs');
  assert.doesNotMatch(r.body, /Source rows<\/b> \(0 listed, 0 counted/, 'the page says the run counted no rows over a finding that cited rows');
  assert.match(r.body, /125\.55 USD \(estimate, not counted\)/, 'the estimate row does not show the estimate figure it is counted from');
  assert.doesNotMatch(r.body, /no figure is given: the check recorded no amount for this item/, 'the estimate row says it has no figure while the summary shows one');
  assert.match(r.body, /Report identity:/, 'the page calls itself a packet');
});
