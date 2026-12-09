// Browser E2E Verification for Fable 5.2 FinancialRecoveryWorkspace & RecoveryWorkbenchPanel
// Runs real headless Chrome against an ephemeral loopback server serving /src/financial-recovery/*
// Verifies:
// 1. Auto-registered <financial-recovery-workspace> Web Component & real runFinancialRecoverySession() execution in browser.
// 2. Clicking the "workbench" tab mounts <invoiceguard-recovery-workbench> with visible non-zero layout.
// 3. Arabic locale ('ar') activates RTL (dir="rtl", lang="ar") and renders Arabic UI in both
//    FinancialRecoveryWorkspace and RecoveryWorkbenchPanel, including interactive locale button click.
// 4. Zero page errors, zero console errors, zero external network egress.

import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, normalize, resolve } from 'node:path';
import puppeteer from 'puppeteer-core';

const REPO_ROOT = resolve(new URL('..', import.meta.url).pathname);
const CHROME_CANDIDATES = [
  process.env.CHROME_BIN,
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
].filter(Boolean);
const CHROME = CHROME_CANDIDATES.find((p) => existsSync(p)) || '/usr/bin/google-chrome';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
};

function createTestServer() {
  return http.createServer((req, res) => {
    const reqPath = (req.url || '/').split('?')[0];

    // Chromium may request a site icon automatically; the harness intentionally has none.
    // Return an empty 204 so that browser-generated favicon lookup is not misreported as an app console error.
    if (reqPath === '/favicon.ico') {
      res.writeHead(204, { 'Cache-Control': 'no-store' });
      res.end();
      return;
    }

    if (reqPath === '/harness') {
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Security-Policy':
          "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; connect-src 'none'; form-action 'none';",
      });
      res.end(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Financial Recovery Browser E2E Harness</title>
</head>
<body>
  <div id="mount"></div>
</body>
</html>`);
      return;
    }

    if (reqPath.startsWith('/src/')) {
      const rel = normalize(reqPath.slice(1)).replace(/^(\.\.(\/|\\|$))+/, '');
      const fullPath = resolve(REPO_ROOT, rel);
      if (!fullPath.startsWith(join(REPO_ROOT, 'src')) || !existsSync(fullPath) || !statSync(fullPath).isFile()) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }
      const ext = extname(fullPath);
      res.writeHead(200, {
        'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
        'Cache-Control': 'no-store',
      });
      res.end(readFileSync(fullPath));
      return;
    }

    res.writeHead(404);
    res.end('Not found');
  });
}

test('Headless Chrome E2E: FinancialRecoveryWorkspace + RecoveryWorkbenchPanel tab switch, visibility & Arabic RTL', async () => {
  if (!existsSync(CHROME)) {
    throw new Error(`CHROME_BIN not found (checked: ${CHROME_CANDIDATES.join(', ')})`);
  }

  const server = createTestServer();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;

  let browser;
  try {
    browser = await puppeteer.launch({
      executablePath: CHROME,
      headless: true,
      args: ['--no-sandbox', '--disable-setuid-sandbox'],
    });

    const page = await browser.newPage();
    const externalRequests = [];
    const pageErrors = [];
    const consoleErrors = [];

    page.on('request', (req) => {
      const u = req.url();
      if (!u.startsWith(baseUrl) && !u.startsWith('blob:') && !u.startsWith('data:')) {
        externalRequests.push(u);
      }
    });
    page.on('pageerror', (err) => pageErrors.push(String(err)));
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });

    await page.goto(`${baseUrl}/harness`, { waitUntil: 'networkidle0' });

    const setupResult = await page.evaluate(async () => {
      const mod = await import('/src/financial-recovery/index.js');
      const registeredCtor = customElements.get('financial-recovery-workspace');

      const el = document.createElement('financial-recovery-workspace');
      el.id = 'fr-workspace';
      document.getElementById('mount').appendChild(el);

      const session = await mod.runFinancialRecoverySession({
        scope: {
          tenantId: 'tenant-e2e',
          legalEntityId: 'entity-es-e2e',
          clientWorkspaceId: 'ws-e2e',
        },
        asOfDate: '2026-12-09',
        periodId: '2026-12',
        actor: { principalId: 'e2e-analyst', displayName: 'E2E Analyst' },
        rawSources: [
          {
            sourceId: 'src-ap-e2e',
            sourceType: 'AP_LEDGER',
            fileName: 'ap.csv',
            content:
              'invoice_number,supplier_name,supplier_tax_id,invoice_date,due_date,currency,gross_amount,status\n' +
              'INV-E2E-1,Acme Logistics,ESB12345678,2026-10-01,2026-10-31,EUR,1000.00,OPEN\n',
          },
          {
            sourceId: 'src-bank-e2e',
            sourceType: 'BANK_STATEMENT',
            fileName: 'bank.csv',
            content:
              'booking_date,counterparty_name,reference,currency,amount\n' +
              '2026-10-15,Acme Logistics,INV-E2E-1,EUR,-1000.00\n' +
              '2026-10-16,Acme Logistics,INV-E2E-1,EUR,-1000.00\n',
          },
        ],
      });

      el.session = session;

      return {
        exportsClass: typeof mod.FinancialRecoveryWorkspace === 'function',
        isRegistered: registeredCtor === mod.FinancialRecoveryWorkspace,
        isInstance: el instanceof mod.FinancialRecoveryWorkspace,
        workspaceTag: el.tagName.toLowerCase(),
        hasShadowRoot: Boolean(el.shadowRoot),
        initialLang: el.getAttribute('lang'),
        initialDir: el.getAttribute('dir'),
        tabCount: el.shadowRoot.querySelectorAll('#tabs button[data-tab]').length,
        hasWorkbenchTab: Boolean(el.shadowRoot.querySelector('#tabs button[data-tab="workbench"]')),
      };
    });

    assert.equal(setupResult.exportsClass, true);
    assert.equal(setupResult.isRegistered, true);
    assert.equal(setupResult.isInstance, true);
    assert.equal(setupResult.workspaceTag, 'financial-recovery-workspace');
    assert.equal(setupResult.hasShadowRoot, true);
    assert.equal(setupResult.initialLang, 'en');
    assert.equal(setupResult.initialDir, 'ltr');
    assert.equal(setupResult.hasWorkbenchTab, true);
    assert.ok(setupResult.tabCount >= 8);

    // Click the Recovery Workbench tab inside FinancialRecoveryWorkspace shadowRoot
    await page.evaluate(() => {
      const el = document.getElementById('fr-workspace');
      const tabBtn = el.shadowRoot.querySelector('#tabs button[data-tab="workbench"]');
      tabBtn.click();
    });

    const workbenchState = await page.evaluate(() => {
      const el = document.getElementById('fr-workspace');
      const tabBtn = el.shadowRoot.querySelector('#tabs button[data-tab="workbench"]');
      const wb = el.shadowRoot.querySelector('#tab-panel invoiceguard-recovery-workbench');
      const rect = wb ? wb.getBoundingClientRect() : null;
      const wbRoot = wb?.shadowRoot?.querySelector('.root');
      return {
        tabSelected: tabBtn.getAttribute('aria-selected'),
        workbenchMounted: Boolean(wb),
        workbenchSameAsGetter: wb === el.getRecoveryWorkbenchElement(),
        workbenchHasShadowRoot: Boolean(wb?.shadowRoot),
        workbenchWidth: rect?.width || 0,
        workbenchHeight: rect?.height || 0,
        wbDir: wbRoot?.getAttribute('dir') || null,
        wbLang: wbRoot?.getAttribute('lang') || null,
        wbTextLen: wb?.shadowRoot?.textContent?.trim()?.length || 0,
      };
    });

    assert.equal(workbenchState.tabSelected, 'true');
    assert.equal(workbenchState.workbenchMounted, true);
    assert.equal(workbenchState.workbenchSameAsGetter, true);
    assert.equal(workbenchState.workbenchHasShadowRoot, true);
    assert.ok(workbenchState.workbenchWidth > 0, 'RecoveryWorkbenchPanel should have visible width');
    assert.ok(workbenchState.workbenchHeight > 0, 'RecoveryWorkbenchPanel should have visible height');
    assert.equal(workbenchState.wbDir, 'ltr');
    assert.equal(workbenchState.wbLang, 'en');
    assert.ok(workbenchState.wbTextLen > 20);

    // Click the AR locale control (the component labels it "AR", not "العربية") and verify LOCALE_CHANGED + Arabic RTL
    const panelArabicClick = await page.evaluate(() => {
      const el = document.getElementById('fr-workspace');
      const wb = el.getRecoveryWorkbenchElement();
      let capturedLocale = null;
      wb.addEventListener('recovery-workbench:locale-changed', (ev) => {
        capturedLocale = ev.detail?.locale || null;
      });
      const buttons = [...wb.shadowRoot.querySelectorAll('button')];
      const arBtn = buttons.find((b) => b.textContent.trim() === 'AR');
      if (!arBtn) return { foundButton: false };
      arBtn.click();
      const wbRoot = wb.shadowRoot.querySelector('.root');
      return {
        foundButton: true,
        capturedLocale,
        wbDir: wbRoot?.getAttribute('dir') || null,
        wbLang: wbRoot?.getAttribute('lang') || null,
        wbText: wb.shadowRoot.textContent,
      };
    });

    assert.equal(panelArabicClick.foundButton, true);
    assert.equal(panelArabicClick.capturedLocale, 'ar');
    assert.equal(panelArabicClick.wbDir, 'rtl');
    assert.equal(panelArabicClick.wbLang, 'ar');
    assert.ok(panelArabicClick.wbText.includes('منصة الاسترداد'));

    // Switch FinancialRecoveryWorkspace itself to Arabic ('ar') and verify full RTL propagation
    const workspaceArabicState = await page.evaluate(() => {
      const el = document.getElementById('fr-workspace');
      el.setLocale('ar');
      const tabBtn = el.shadowRoot.querySelector('#tabs button[data-tab="workbench"]');
      const wb = el.getRecoveryWorkbenchElement();
      const wbRoot = wb?.shadowRoot?.querySelector('.root');
      return {
        wsLang: el.getAttribute('lang'),
        wsDir: el.getAttribute('dir'),
        wsShadowText: el.shadowRoot.textContent,
        workbenchTabText: tabBtn?.textContent?.trim() || '',
        wbDir: wbRoot?.getAttribute('dir') || null,
        wbLang: wbRoot?.getAttribute('lang') || null,
        wbText: wb?.shadowRoot?.textContent || '',
      };
    });

    assert.equal(workspaceArabicState.wsLang, 'ar');
    assert.equal(workspaceArabicState.wsDir, 'rtl');
    assert.ok(workspaceArabicState.wsShadowText.includes('تسوية الموردين والاسترداد المالي'));
    assert.equal(workspaceArabicState.workbenchTabText, 'منصة الاسترداد');
    assert.equal(workspaceArabicState.wbDir, 'rtl');
    assert.equal(workspaceArabicState.wbLang, 'ar');
    assert.ok(workspaceArabicState.wbText.includes('منصة الاسترداد'));

    assert.deepEqual(pageErrors, [], `Unexpected page errors: ${pageErrors.join('; ')}`);
    assert.deepEqual(consoleErrors, [], `Unexpected console errors: ${consoleErrors.join('; ')}`);
    assert.deepEqual(externalRequests, [], `Unexpected external requests: ${externalRequests.join(', ')}`);
  } finally {
    if (browser) await browser.close();
    await new Promise((r) => server.close(r));
  }
});
