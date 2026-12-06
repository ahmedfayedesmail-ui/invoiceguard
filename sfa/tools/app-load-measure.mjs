// Loads the product page through the REAL server (createApp, webRoot = web/, BASE_HEADERS) in headless Chrome and reports every console error,
// page error, failed request and HTTP error per route. Unlike tools/serve-app.mjs it sends the real Content-Security-Policy header.
// Usage: node tools/app-load-measure.mjs [--shot /path.png]   Prints one line: RESULT <json>.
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

const webRoot = new URL('../web', import.meta.url).pathname;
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
const shot = process.argv.includes('--shot') ? process.argv[process.argv.indexOf('--shot') + 1] : null;
const out = { entry: {}, routes: {} };
try {
  const page = await browser.newPage(); await page.setViewport({ width: 1280, height: 900 });
  let log = [];
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') log.push({ kind: 'console.' + m.type(), text: m.text().slice(0, 200) }); });
  page.on('pageerror', (e) => log.push({ kind: 'pageerror', text: String(e).slice(0, 200) }));
  page.on('requestfailed', (r) => log.push({ kind: 'requestfailed', text: r.url().slice(0, 120) }));
  page.on('response', (r) => { if (r.status() >= 400) log.push({ kind: 'http' + r.status(), text: r.url().slice(0, 120) }); });
  const settle = () => new Promise((r) => setTimeout(r, 1200));
  const resp = await page.goto(url + '/app', { waitUntil: 'networkidle2' });
  await settle(); const firstLog = log.slice();
  out.entry = { finalUrl: new URL(page.url()).pathname, status: resp.status(), csp: resp.headers()['content-security-policy'], log: firstLog };
  for (const route of ['/', '/process', '/data']) {
    log = [];
    await page.evaluate((r) => { location.hash = '#' + r; }, route); await settle();
    const text = await page.evaluate(() => document.querySelector('#view')?.innerText ?? '');
    out.routes[route] = { viewChars: text.trim().length, first: text.trim().slice(0, 60), log: log.slice() };
    if (route === '/' && shot) await page.screenshot({ path: shot });
  }
  // Advanced mode and a phone width: the same routes again, per mode and width. Each combination gets its own record: characters drawn, anything raised,
  // whether the page scrolls sideways, and whether a mode control is on screen (a person on a phone has to be able to switch).
  out.combos = {};
  for (const width of [1280, 375]) {
    await page.setViewport({ width, height: 900 });
    for (const mode of ['simple', 'advanced']) {
      const key = mode + '@' + width; out.combos[key] = {};
      // A real pointer click, as a person would: on a phone the control is inside the More sheet, so the sheet is opened first, and the control must be on screen to be clicked.
      const narrow = width < 860; let modeVisible = false; let clickError = null;
      try {
        if (narrow) { await page.click('.tab-more'); await new Promise((r) => setTimeout(r, 300)); }
        const sel = (narrow ? '.more-sheet' : '.topbar') + ' .mode-btn[data-mode="' + mode + '"]';
        modeVisible = await page.evaluate((q) => { const b = document.querySelector(q); if (!b) return false; const r = b.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.right <= window.innerWidth + 1 && r.left >= -1 && r.bottom <= window.innerHeight + 1; }, sel);
        await page.click(sel); await settle();
        if (narrow && await page.evaluate(() => document.body.dataset.sheet === 'open')) { await page.click('.tab-more'); await new Promise((r) => setTimeout(r, 300)); }
      } catch (e) { clickError = String(e).slice(0, 120); }
      for (const route of ['/', '/process', '/data']) {
        log = [];
        await page.evaluate((r) => { location.hash = '#' + r; }, route); await settle();
        const m = await page.evaluate(() => ({ chars: (document.querySelector('#view')?.innerText ?? '').trim().length, docW: document.documentElement.scrollWidth, winW: window.innerWidth, mode: document.documentElement.dataset.mode ?? null }));
        out.combos[key][route] = { ...m, modeVisible, clickError, modeAsked: mode, log: log.slice() };
      }
      if (process.argv.includes('--shots')) await page.screenshot({ path: process.argv[process.argv.indexOf('--shots') + 1] + '/app-' + key + '.png' });
    }
  }
  // the first load's log is the one that carries script and import errors, so keep it too
} finally { await browser.close(); server.close(); }
console.log('RESULT ' + JSON.stringify(out));
