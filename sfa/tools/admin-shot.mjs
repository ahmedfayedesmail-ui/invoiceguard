// Screenshot the admin pages through a real browser, so the visual result is inspected rather than assumed.
// Usage: node tools/admin-shot.mjs [--out /downloads/admin.png]
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRegistry } from '../src/server/registry.js';
import { createSessionStore } from '../src/server/sessions.js';
import { createAuditLog } from '../src/server/audit.js';
import { createAdmin } from '../src/server/admin.js';
import { createCredentialStore, createAuthHandlers } from '../src/server/login.js';
import { createThrottle } from '../src/server/credentials.js';
import { createInvites } from '../src/server/invites.js';
import { createStoreService } from '../src/server/store-service.js';
import { createAuthz } from '../src/server/authz.js';
import { buildHandlers } from '../src/server/api.js';
import { createAdminUi } from '../src/server/admin-ui.js';
import { startServer } from '../src/server/http.js';
import { createStore } from '../src/office/store.js';
import { createImportExport } from '../src/server/import-export.js';
import { addClient, grantRole } from '../src/office/permissions.js';

const out = process.argv.includes('--out') ? process.argv[process.argv.indexOf('--out') + 1] : '/downloads/admin.png';
const webRoot = mkdtempSync(join(tmpdir(), 'sfa-admin-shot-')); writeFileSync(join(webRoot, 'index.html'), '<!doctype html><title>app</title>');
const registry = createRegistry(); registry.addOrg({ id: 'o1', name: 'Haddad Trading' });
const owner = registry.addUser({ orgId: 'o1', displayId: 'owner', name: 'Nour Haddad' });
const other = registry.addUser({ orgId: 'o1', displayId: 'nadia', name: 'Nadia Saleh' });
const org = registry.orgFor({ orgId: 'o1' });
for (const [id, name] of [['acme', 'Acme Trading'], ['nile', 'Nile Logistics'], ['delta', 'Delta Foods']]) addClient(org, { id, name });
grantRole(org, owner.userKey, 'super_admin', { level: 'org' });
grantRole(org, other.userKey, 'accountant', { level: 'client', id: 'acme' });
const credentials = createCredentialStore(); credentials.set(owner.userKey, 'a-very-long-password');
const sessions = createSessionStore(); const audit = createAuditLog();
const admin = createAdmin({ registry, audit }); const invites = createInvites({ registry, audit, credentials });
const service = createStoreService({ initial: createStore() });
const auth = createAuthHandlers({ registry, sessions, audit, credentials, throttle: createThrottle({ baseDelayMs: 0, maxDelayMs: 0 }) });
const report = { findings: [
  { id: 'F-1001', rule: 'fee-preview', claimState: 'claimable', currency: 'USD', money: '12.40' },
  { id: 'F-1002', rule: 'repost-window', claimState: 'needs-review', currency: 'USD', money: '48.00' },
  { id: 'F-1003', rule: 'overbill', claimState: 'unknown', currency: 'USD', money: null },
] };
const reports = { acme: { periodId: '2026-11', runId: 'run-77', ruleVersion: 'rp-9', report } };
const data = (clientId) => reports[clientId] ?? null;
const workspace = createImportExport({ registry, audit, service });
const handlers = { ...buildHandlers({ registry, sessions, audit, credentials, admin, invites, service, data, workspace }), login: auth.login, logout: auth.logout };
const authz = createAuthz({ registry, sessions, audit, handlers });
const adminUi = createAdminUi({ authz, sessions, audit, registry, data, key: 'shot-csrf-key-0123456789' });
const { server, url } = await startServer({ webRoot, port: 0, authz, adminUi });
const puppeteer = (await import('puppeteer-core')).default;
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_BIN || '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
try {
  const page = await browser.newPage();
  const settle = () => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 80)))));
  page.on('response', (r) => { if (r.request().method() === 'POST') console.log('POST', r.url(), r.status(), 'origin=' + JSON.stringify(r.request().headers().origin), 'cookie=' + JSON.stringify(String(r.request().headers().cookie ?? '').slice(0, 60)), 'ctype=' + JSON.stringify(r.request().headers()['content-type']), 'postdata=' + JSON.stringify(String(r.request().postData() ?? '').slice(0, 120))); });
  await page.setViewport({ width: 1100, height: 900 });
  await page.goto(url + '/login', { waitUntil: 'domcontentloaded' });
  await page.type('#displayId', 'owner'); await page.type('#password', 'a-very-long-password');
  await Promise.all([page.waitForNavigation({ waitUntil: 'domcontentloaded' }), page.click('button[type=submit]')]);
  await settle();
  await page.screenshot({ path: out.replace(/\.png$/, '-org.png'), fullPage: false });
  await page.goto(url + '/admin/users', { waitUntil: 'domcontentloaded' }); await settle();
  await page.screenshot({ path: out.replace(/\.png$/, '-users.png'), fullPage: false });
  // Note: a small "<|place_holder_mm_span_0436|>" appears at the top-left of some captured images. It is not the page: a plain white PNG renders the same
  // fragment through the same viewer, and pdftotext of a print of this page contains no such text. The DOM, innerText and the
  // served HTML are all clean.
  console.log('BODYSTART=' + JSON.stringify((await page.evaluate(() => document.body.innerHTML)).slice(0, 160)));
  await page.goto(url + '/admin/clients/acme', { waitUntil: 'domcontentloaded' }); await settle();
  await page.screenshot({ path: out.replace(/\.png$/, '-client.png'), fullPage: false });
  await page.goto(url + '/admin/audit', { waitUntil: 'domcontentloaded' }); await settle();
  await page.screenshot({ path: out.replace(/\.png$/, '-audit.png'), fullPage: false });
  // Stage 8: the record page, the two actions, and the sentence saying what the file is not.
  await page.goto(url + '/admin/workspace', { waitUntil: 'domcontentloaded' }); await settle();
  await page.screenshot({ path: out.replace(/\.png$/, '-record.png'), fullPage: true });
  console.log(JSON.stringify({ ok: true, url: url + '/admin', shots: [out.replace(/\.png$/, '-org.png'), out.replace(/\.png$/, '-users.png'), out.replace(/\.png$/, '-audit.png'), out.replace(/\.png$/, '-record.png')] }));
} finally { await browser.close(); server.close(); }
