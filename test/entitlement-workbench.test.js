import puppeteer from 'puppeteer-core';
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createApp } from '../src/app.js';

const CHROME = process.env.CHROME_BIN || '/usr/bin/google-chrome';

test('Entitlement bundle is up to date and strictly isolated from issuing/repair/db/vies/app modules', () => {
  const before = readFileSync(new URL('../public/local/entitlement-engine.js', import.meta.url));
  const out = execFileSync('node', ['tools/build-local.mjs'], { stdio: 'pipe' }).toString();
  const after = readFileSync(new URL('../public/local/entitlement-engine.js', import.meta.url));
  assert.ok(before.equals(after), 'public/local/entitlement-engine.js is stale: run node tools/build-local.mjs');
  const line = out.split('\n').find((l) => l.startsWith('entitlement inputs from our code:')) ?? '';
  assert.ok(line.includes('src/entitlement/engine.js'), 'Missing engine.js in entitlement bundle');
  assert.ok(
    !/invoice\.js|repair\.js|pipeline\.js|db\.js|vies\.js|app\.js/.test(line),
    'Prohibited server/issuing module leaked into entitlement bundle: ' + line
  );
});

test('Zero-egress and zero-persistence static scan across all Phase 1 entitlement UI and engine modules', () => {
  const entitlementSrcFiles = readdirSync(new URL('../src/entitlement', import.meta.url))
    .filter((f) => f.endsWith('.js'))
    .map((f) => `src/entitlement/${f}`);
  const firstPartyFiles = [
    ...entitlementSrcFiles,
    'web/entitlement-entry.js',
    'public/local/entitlement.html',
    'public/local/entitlement.js',
  ];
  const forbiddenNetworkAndStorage = [
    /\bfetch\s*\(/,
    /XMLHttpRequest/,
    /WebSocket/,
    /sendBeacon/,
    /EventSource/,
    /localStorage/,
    /sessionStorage/,
    /indexedDB/,
    /\bcaches\./,
    /document\.cookie/,
    /serviceWorker/,
    /createHistory/,
    /invoiceguard-local/,
    /https?:\/\//,
  ];
  for (const rel of firstPartyFiles) {
    const raw = readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
    for (const bad of [...forbiddenNetworkAndStorage, /\bconsole\./]) {
      assert.ok(!bad.test(raw), `${rel} matched forbidden pattern ${bad}`);
    }
  }
  const bundle = readFileSync(new URL('../public/local/entitlement-engine.js', import.meta.url), 'utf8');
  for (const bad of forbiddenNetworkAndStorage) {
    assert.ok(!bad.test(bundle), `public/local/entitlement-engine.js matched forbidden pattern ${bad}`);
  }
});

test('Entitlement workbench routes enforce LOCAL_CSP and respect DISABLE_ENTITLEMENT_PAGE=1 kill-switch', async () => {
  delete process.env.DISABLE_ENTITLEMENT_PAGE;
  const { server } = createApp({ validate: async () => ({}), secret: 'test' });
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    for (const p of ['/local/entitlement', '/local/entitlement.js', '/local/entitlement-engine.js']) {
      const res = await fetch(base + p);
      assert.equal(res.status, 200, p);
      const csp = res.headers.get('content-security-policy') || '';
      assert.match(csp, /connect-src 'none'/);
      assert.match(csp, /form-action 'none'/);
      assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    }
    process.env.DISABLE_ENTITLEMENT_PAGE = '1';
    for (const p of ['/local/entitlement', '/local/entitlement.js', '/local/entitlement-engine.js']) {
      const res = await fetch(base + p);
      assert.notEqual(res.status, 200, `Kill-switch failed to block ${p}`);
    }
  } finally {
    delete process.env.DISABLE_ENTITLEMENT_PAGE;
    server.close();
  }
});

test(
  'Headless Chrome E2E: consent gate, zero egress, human-review gate, local ZIP+PDF dossier, zero browser persistence',
  {
    timeout: 90000,
    skip: !existsSync(CHROME) && process.env.CI !== 'true' && 'Chrome not found (skipped locally; fails in CI)',
  },
  async () => {
    assert.ok(existsSync(CHROME), 'Chrome is required in CI at ' + CHROME);
    delete process.env.DISABLE_ENTITLEMENT_PAGE;
    const { server } = createApp({ validate: async () => ({}), secret: 'test' });
    await new Promise((r) => server.listen(0, r));
    const base = `http://127.0.0.1:${server.address().port}`;
    const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox'] });
    try {
      const page = await browser.newPage();
      await page.setViewport({ width: 1200, height: 1400 });
      const errors = [];
      page.on('pageerror', (e) => errors.push(String(e)));
      const requests = [];
      page.on('request', (r) => requests.push(r.url()));

      await page.goto(base + '/local/entitlement', { waitUntil: 'networkidle0' });
      const loadedUrls = [...requests];
      assert.ok(loadedUrls.some((u) => u.endsWith('/local/entitlement-engine.js')));
      requests.length = 0;

      // Load synthetic demo CSVs without consent first
      await page.click('#load-sample-btn');
      await page.click('#run-btn');
      const blockedMsg = await page.$eval('#status-msg', (e) => e.textContent);
      assert.match(blockedMsg, /CALCULATION_BLOCKED/);
      assert.equal(await page.$eval('#build-dossier-btn', (b) => b.disabled), true);

      // Grant explicit consent and evaluate
      await page.click('#consent-check');
      await page.click('#run-btn');
      await page.waitForFunction(() => document.querySelector('#results-table')?.innerText.includes('VERIFIED'));

      const officeText = await page.$eval('#office-summary', (e) => e.innerText);
      assert.match(officeText, /OFF-DEMO-01/);
      assert.match(officeText, /NOT EVALUATED/);
      assert.match(officeText, /ESTIMATE_ONLY_DO_NOT_TREAT_AS_VERIFIED_ANNUAL/);

      const timingText = await page.$eval('#timing-panel', (e) => e.innerText);
      assert.match(timingText, /UNVERIFIED_PERFORMANCE_TARGET_TO_MEASURE/);

      const tableText = await page.$eval('#results-table', (e) => e.innerText);
      assert.match(tableText, /S-001/);
      assert.match(tableText, /VERIFIED/);
      assert.match(tableText, /OUT_OF_SCOPE/);
      assert.match(tableText, /REVIEW_REQUIRED/);

      // Human review gate must keep dossier button disabled until checked
      assert.equal(await page.$eval('#build-dossier-btn', (b) => b.disabled), true);
      await page.click('#human-review-check');
      assert.equal(await page.$eval('#build-dossier-btn', (b) => b.disabled), false);

      await page.click('#build-dossier-btn');
      await page.waitForSelector('#download-zip');
      const zipHref = await page.$eval('#download-zip', (a) => a.href);
      const pdfHref = await page.$eval('#download-pdf', (a) => a.href);
      assert.ok(zipHref.startsWith('blob:'));
      assert.ok(pdfHref.startsWith('blob:'));

      const dossierMeta = await page.evaluate(() => ({
        sha: window.__lastDossier?.manifest_sha256,
        zipLen: window.__lastDossier?.zip_length,
        pdfHdr: window.__lastDossier?.pdf_header,
        zipMagic: window.__lastDossier?.zip_bytes ? [window.__lastDossier.zip_bytes[0], window.__lastDossier.zip_bytes[1]] : null,
      }));
      assert.match(dossierMeta.sha, /^[0-9a-f]{64}$/);
      assert.ok(dossierMeta.zipLen > 5000);
      assert.equal(dossierMeta.pdfHdr, '%PDF-');
      assert.deepEqual(dossierMeta.zipMagic, [0x50, 0x4b]);

      // Probe: CSP must block outbound fetch even to same origin
      const cspProbe = await page.evaluate(() => fetch('/api/sample/run').then(() => 'allowed', () => 'blocked'));
      assert.equal(cspProbe, 'blocked');

      const netCounter = await page.$eval('#netcount', (e) => e.textContent);
      assert.equal(netCounter, '0');
      const stray = requests.filter((u) => !u.startsWith('blob:') && !u.startsWith('data:'));
      assert.deepEqual(stray, [], 'Zero network requests permitted after load');
      assert.deepEqual(errors, [], 'Zero uncaught page errors permitted');

      // Zero browser persistence check
      const persisted = await page.evaluate(async () => ({
        dbs: ((await indexedDB.databases?.()) || []).map((d) => d.name),
        ls: localStorage.length,
        ss: sessionStorage.length,
        caches: (await caches.keys()).length,
        cookies: document.cookie,
      }));
      assert.equal(persisted.dbs.length, 0);
      assert.equal(persisted.ls, 0);
      assert.equal(persisted.ss, 0);
      assert.equal(persisted.caches, 0);
      assert.equal(persisted.cookies, '');
    } finally {
      await browser.close();
      server.close();
    }
  }
);
