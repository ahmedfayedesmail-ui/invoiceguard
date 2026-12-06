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
const data = (_orgId, clientId) => reports[clientId ?? _orgId] ?? null;
const handlers = { ...buildHandlers({ registry, sessions, audit, credentials, admin, invites, service, data }), login: auth.login, logout: auth.logout };
const authz = createAuthz({ registry, sessions, audit, handlers });
const adminUi = createAdminUi({ authz, sessions, audit, data, key: 'shot-csrf-key-0123456789' });
const { server, url } = await startServer({ webRoot, port: 0, authz, adminUi });
const puppeteer = (await import('puppeteer-core')).default;
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_BIN || '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
try {
  const page = await browser.newPage();
  const settle = () => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 80)))));
  // Round 7 M4 and M5 are claims about a 390px phone, so they are inspected at 390x844 and not at a desktop width.
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
  await page.goto(url + '/login', { waitUntil: 'domcontentloaded' });
  await page.type('#displayId', 'owner'); await page.type('#password', 'a-very-long-password');
  await Promise.all([page.waitForNavigation({ waitUntil: 'domcontentloaded' }), page.click('button[type=submit]')]);
  await settle();
  const shots = [];
  // Round 8 L1 and L7 are about both widths: the phone header wrapping and the desktop header's empty space under the nav.
  for (const [w, suffix] of [[390, '-390-'], [1280, '-1280-']]) {
    await page.setViewport({ width: w, height: 844, deviceScaleFactor: w === 390 ? 2 : 1 });
    for (const [name, path] of [['home', '/admin'], ['users', '/admin/users'], ['client', '/admin/clients/acme'], ['notfound', '/nope.html'], ['audit', '/admin/audit']]) {
      await page.goto(url + path, { waitUntil: 'domcontentloaded' }); await settle();
      const file = out.replace(/\.png$/, suffix + name + '.png');
      await page.screenshot({ path: file, fullPage: true });
      const m = await page.evaluate(() => ({
        header: document.querySelector('header')?.getBoundingClientRect().height ?? null,
        navTop: document.querySelector('nav')?.getBoundingClientRect().top ?? null,
        scrollW: document.documentElement.scrollWidth, innerW: window.innerWidth,
        navItems: [...document.querySelectorAll('nav a, nav button')].map((el) => { const r = el.getBoundingClientRect(); return { t: Math.round(r.top), h: Math.round(r.height), l: Math.round(r.left), text: el.textContent.trim() }; }),
      }));
      shots.push({ name: w + '-' + name, file, ...m });
    }
  }
  console.log(JSON.stringify({ ok: true, shots }));
} finally { await browser.close(); server.close(); }
