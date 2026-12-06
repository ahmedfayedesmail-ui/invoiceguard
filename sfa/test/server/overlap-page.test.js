// The overlap decision, from the page. The form has to say the limit where the person types, and it has to carry the evidence the person saw and the
// hashes of the two files, so a decision is recorded against the bytes it was made about and a stale page records nothing. SYNTHETIC data only.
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
import { runCheck } from '../../src/server/check-run.js';
import { createStore } from '../../src/office/store.js';
import { grantRole, addClient } from '../../src/office/permissions.js';
import { append, stateOf, REASON_CAP } from '../../src/office/overlap-decisions.js';
import { tsv, run, rep } from '../a-engine/redteam/gen.mjs';

// Two files that share their order lines, one with the SKU written differently: a suspected pair, held until a person decides.
const one = tsv(run([...rep(3, 5), ...rep(3.5, 5)], 'AAA', 0, 1), {});
const two = tsv(run([...rep(3, 5), ...rep(3.5, 5)], 'aaa', 0, 1), { sid: '9002' });

const world = async () => {
  const out = await runCheck({ settlements: [{ bytes: Buffer.from(one) }, { bytes: Buffer.from(two) }], events: [], feePreview: null, generatedAt: '2026-12-05T00:00:00.000Z' });
  assert.ok(Array.isArray(out.report?.health?.overlaps) && out.report.health.overlaps.length >= 1, 'the fixture produced no held pair');
  const record = { runId: out.runId, report: out.report, inputs: out.inputs, evidence: null };
  const data = () => record;
  const registry = createRegistry(); registry.addOrg({ id: 'o1', name: 'Haddad Trading' });
  const owner = registry.addUser({ orgId: 'o1', displayId: 'owner', name: 'Nour' });
  const org = registry.orgFor({ orgId: 'o1' });
  addClient(org, { id: 'c1', name: 'Alpha' });
  grantRole(org, owner.userKey, 'super_admin', { level: 'org' });
  const sessions = createSessionStore(); const audit = createAuditLog(); const credentials = createCredentialStore();
  const admin = createAdmin({ registry, audit }); const invites = createInvites({ registry, audit, credentials });
  const service = createStoreService({ initial: createStore() });
  const auth = createAuthHandlers({ registry, sessions, audit, credentials, throttle: createThrottle({ baseDelayMs: 0, maxDelayMs: 0 }) });
  const handlers = { ...buildHandlers({ registry, sessions, audit, credentials, admin, invites, service, data }), login: auth.login, logout: auth.logout };
  const authz = createAuthz({ registry, sessions, audit, handlers });
  // The decision record is one in-memory list, and the rerun only records what it was handed: this test is about the page, not the engine.
  let list = []; const reruns = [];
  const overlaps = { list: () => list, record: async ({ session, files, choice, keep, evidence, filesSha, reason, at }) => { const r = append(list, { files, choice, keep, evidence, filesSha, reason, by: { accountId: session.userKey, displayName: 'Nour' }, at }); if (!r.ok) throw new Error(r.message); list = r.list; return r; } };
  const ui = createAdminUi({ authz, sessions, audit, registry, data, decisions: () => [], signoffs: () => [], key: 'test-csrf-key-0123456789', importReport: () => null, confirmations: { list: () => [] }, overlaps, rerun: async (orgId, clientId, found, events, at) => { reruns.push(events); return { ok: true }; } });
  const token = sessions.mint({ userKey: owner.userKey, orgId: 'o1' }).token;
  const session = sessions.verify(token);
  return { ui, record, cookie: 'sfa_session=' + token, csrf: ui.csrfFor(session), state: () => list, reruns };
};

const pairOf = (w) => w.record.report.health.overlaps[0].files.map((n) => Number(n) - 1);
const carried = (html, name) => JSON.parse(new RegExp(`name="${name}" value="([^"]+)"`).exec(html)[1].replace(/&quot;/g, '"'));

test('PAGE-1 the reason field says its limit where the person types, and the form carries the evidence and the two file hashes', async () => {
  const w = await world();
  const r = await w.ui.handle({ method: 'GET', path: '/admin/clients/c1', cookieHeader: w.cookie });
  assert.equal(r.status, 200, String(r.body).slice(0, 300));
  const html = String(r.body);
  const pair = pairOf(w);
  const hint = new RegExp('aria-describedby="ov-reason-hint-([0-9,]+)"').exec(html);
  assert.match(html, new RegExp(`Up to ${REASON_CAP} characters\\.`), 'the page does not state the limit where the person types');
  assert.ok(hint, 'the field is not tied to the sentence that states the limit');
  assert.match(html, new RegExp(`id="ov-reason-hint-${hint[1]}"`), 'the sentence the field points at is not on the page');
  assert.match(html, new RegExp(`maxlength="${REASON_CAP}"`));
  assert.ok(/name="evidence" value="/.test(html), 'the form does not carry the evidence');
  const hashes = carried(html, 'filesSha');
  assert.equal(hashes.length, 2);
  assert.equal(hashes[0], w.record.inputs[pair[0]].sha256, 'the form carries a different hash from the file it names');
  assert.equal(hashes[1], w.record.inputs[pair[1]].sha256);
});

test('PAGE-2 the decision the page posts is recorded with the bytes it was made about, and the rerun is handed those hashes', async () => {
  const w = await world();
  const pair = pairOf(w);
  const html = String((await w.ui.handle({ method: 'GET', path: '/admin/clients/c1', cookieHeader: w.cookie })).body);
  const shown = carried(html, 'evidence'); const sha = carried(html, 'filesSha');
  const r = await w.ui.handle({ method: 'POST', path: '/admin/clients/c1/overlap', cookieHeader: w.cookie, body: { csrf: w.csrf, pair: pair.join(','), choice: 'one_settlement', reason: 'Both files are the same download, checked together.', evidence: JSON.stringify(shown), filesSha: JSON.stringify(sha) } });
  assert.ok(r.status === 302 || r.status === 303, 'the page did not redirect after recording: ' + r.status + ' ' + String(r.body).slice(0, 300));
  const live = stateOf(w.state(), pair);
  assert.ok(live, 'the decision was not recorded');
  assert.deepEqual(live.files_sha, sha, 'the record does not carry the hashes of the files it was made about');
  assert.equal(w.reruns.length, 1);
  const ev = w.reruns[0].find((e) => e.type === 'overlap_decision');
  assert.deepEqual(ev.files_sha, sha, 'the rerun was not handed the hashes, so the engine cannot bind the decision to the files');
});

test('PAGE-3 a page that has gone stale records nothing and says so in plain words', async () => {
  const w = await world();
  const pair = pairOf(w);
  const html = String((await w.ui.handle({ method: 'GET', path: '/admin/clients/c1', cookieHeader: w.cookie })).body);
  const shown = carried(html, 'evidence');
  const staleSha = JSON.stringify(['a'.repeat(64), 'b'.repeat(64)]);
  const r = await w.ui.handle({ method: 'POST', path: '/admin/clients/c1/overlap', cookieHeader: w.cookie, body: { csrf: w.csrf, pair: pair.join(','), choice: 'one_settlement', reason: 'Checked the rows.', evidence: JSON.stringify(shown), filesSha: staleSha } });
  assert.equal(r.status, 400, 'a refused decision is a 400 with the reason on the page');
  assert.match(String(r.body), /changed since this page was opened/, 'the page does not say the files changed');
  assert.ok(!/undefined|null|files_sha|EVIDENCE|REFUSED/.test(String(r.body).replace(/<[^>]+>/g, ' ')), 'the refusal carries an internal word');
  assert.equal(stateOf(w.state(), pair), null, 'a decision about files nobody saw was recorded');
});
