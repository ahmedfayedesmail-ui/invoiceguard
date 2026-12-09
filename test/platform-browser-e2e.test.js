// InvoiceGuard Cycle 2.2 / 2.2.1 / 2.2.2 — /local/platform Zero-Egress & Bank Reconciliation Browser E2E Suite
// Verifies:
// 1. /local/platform routes enforce LOCAL_CSP (connect-src 'none'; form-action 'none') and zero-egress static scan.
// 2. Headless Chrome E2E: /local/platform loads, #bank-onboarding-card has no fake VERIFIED self-promotion,
//    Mark Executed Locally keeps realized value at 0, CSV bank statement import parses & hashes rows
//    as USER_SUPPLIED_UNAUTHENTICATED, Record Human Source Review updates to HUMAN_REVIEWED_BANK_DOCUMENT,
//    evidence preview renders Source Authenticity & Account Authority, manual confirmation checkbox gates binding,
//    Human-Reviewed Receipts updates while Verified Bank Cash stays 0.00 EUR, and zero external requests occur.

import puppeteer from 'puppeteer-core';
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../src/app.js';

const CHROME = process.env.CHROME_BIN || '/usr/bin/google-chrome';

test('Platform UI zero-egress static scan & CSP enforcement', async () => {
  const html = readFileSync(new URL('../public/local/platform.html', import.meta.url), 'utf8');
  const js = readFileSync(new URL('../public/local/platform.js', import.meta.url), 'utf8');
  const bankMod = readFileSync(new URL('../src/financial-intelligence/bank-evidence-ingestion.js', import.meta.url), 'utf8');
  const vrMod = readFileSync(new URL('../src/financial-intelligence/value-realization.js', import.meta.url), 'utf8');
  const acMod = readFileSync(new URL('../src/actions/action-center.js', import.meta.url), 'utf8');

  for (const [name, src] of [
    ['platform.html', html],
    ['platform.js', js],
    ['bank-evidence-ingestion.js', bankMod],
    ['value-realization.js', vrMod],
    ['action-center.js', acMod],
  ]) {
    assert.equal(/\bfetch\s*\(/.test(src), false, `${name} must not call fetch()`);
    assert.equal(/\bXMLHttpRequest\b/.test(src), false, `${name} must not use XMLHttpRequest`);
    assert.equal(/\blocalStorage\b/.test(src), false, `${name} must not use localStorage`);
    assert.equal(/\bindexedDB\b/.test(src), false, `${name} must not use indexedDB`);
  }

  assert.equal(html.includes('value="VERIFIED_OWNERSHIP_EVIDENCE"'), false, 'UI must not expose unverified VERIFIED_OWNERSHIP_EVIDENCE mode');

  const { server } = createApp({ dbPath: ':memory:' });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  try {
    const port = server.address().port;
    const res = await fetch(`http://127.0.0.1:${port}/local/platform`);
    assert.equal(res.status, 200);
    const csp = res.headers.get('content-security-policy') || '';
    assert.ok(csp.includes("connect-src 'none'"), `Expected connect-src 'none', got: ${csp}`);
    assert.ok(csp.includes("form-action 'none'"), `Expected form-action 'none', got: ${csp}`);

    const bankModRes = await fetch(`http://127.0.0.1:${port}/local/platform/src/financial-intelligence/bank-evidence-ingestion.js`);
    assert.equal(bankModRes.status, 200);
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test('Headless Chrome E2E: /local/platform CSV bank import, source authenticity, human review, confirmation & zero egress', async () => {
  if (!existsSync(CHROME)) {
    throw new Error(`CHROME_BIN not found at ${CHROME}`);
  }
  const { server } = createApp({ dbPath: ':memory:' });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;
  const csvPath = join(tmpdir(), `ig-bank-e2e-${Date.now()}.csv`);

  let browser;
  try {
    browser = await puppeteer.launch({
      executablePath: CHROME,
      headless: true,
      args: ['--no-sandbox', '--disable-setuid-sandbox'],
    });
    const page = await browser.newPage();
    const externalRequests = [];
    page.on('request', (req) => {
      const u = req.url();
      if (!u.startsWith(baseUrl) && !u.startsWith('blob:') && !u.startsWith('data:')) {
        externalRequests.push(u);
      }
    });

    await page.goto(`${baseUrl}/local/platform`, { waitUntil: 'networkidle0' });
    await page.waitForSelector('.tab-btn[data-tab="actions"]');
    await page.click('.tab-btn[data-tab="actions"]');
    await page.waitForSelector('#actions-table table');
    await page.waitForSelector('#bank-onboarding-card');

    // Approve first proposed action and mark executed locally
    const approveBtn = await page.$('.btn-act-approve:not([disabled])');
    assert.ok(approveBtn, 'Expected an approvable action');
    await approveBtn.click();

    const execBtn = await page.$('.btn-act-realize:not([disabled])');
    assert.ok(execBtn, 'Expected an executable action after approval');
    const actionId = await page.evaluate((el) => el.dataset.aid, execBtn);
    await execBtn.click();

    // Verify no fabricated realized value is displayed after clicking Mark Executed Locally
    const summaryBefore = await page.$eval('#realization-summary', (el) => el.textContent);
    assert.ok(summaryBefore.includes('Unconfirmed Execution'), 'Unconfirmed Execution bucket must render');
    assert.ok(summaryBefore.includes('Verified Bank Cash0.00 EUR'), 'Verified Bank Cash must remain 0.00 EUR before evidence');

    // Write local bank CSV matching the executed action's expected impact
    const expectedAmt = await page.evaluate((aid) => {
      const rows = [...document.querySelectorAll('#realization-table tbody tr')];
      const match = rows.find((r) => r.textContent.includes(aid));
      return match ? match.querySelectorAll('td')[1].textContent.replace(/[^0-9.]/g, '') : '1000.00';
    }, actionId);

    writeFileSync(
      csvPath,
      `transaction_id,account_id,value_date,currency,amount,counterparty,remittance_info\nTX-E2E-BANK-1,ES9121000418450200051332,2026-12-03,EUR,${expectedAmt},Iberia Test,${actionId}\n`,
      'utf8'
    );

    const fileInput = await page.$('#bank-csv-input');
    await fileInput.uploadFile(csvPath);
    await page.click('#btn-import-bank-csv');
    await page.waitForSelector('#bank-matches-table table');

    const statusUnauth = await page.$eval('#bank-import-status', (el) => el.textContent);
    assert.ok(statusUnauth.includes('USER_SUPPLIED_UNAUTHENTICATED'), 'Uploaded CSV must start as USER_SUPPLIED_UNAUTHENTICATED');

    // Record human source review
    await page.click('#btn-review-bank-source');
    const statusReviewed = await page.$eval('#bank-import-status', (el) => el.textContent);
    assert.ok(statusReviewed.includes('HUMAN_REVIEWED_BANK_DOCUMENT'), 'Human review must transition source to HUMAN_REVIEWED_BANK_DOCUMENT');

    // Inspect & Confirm
    await page.click('.btn-inspect-bank-row:not([disabled])');
    await page.waitForSelector('#bank-evidence-preview');
    const previewText = await page.$eval('#bank-evidence-preview', (el) => el.textContent);
    assert.ok(previewText.includes('Source Authenticity: HUMAN_REVIEWED_BANK_DOCUMENT'), 'Preview must show Source Authenticity');
    assert.ok(previewText.includes('Source SHA-256:'), 'Evidence preview must display Source SHA-256');
    assert.ok(previewText.includes('Canonical Row Hash:'), 'Evidence preview must display Canonical Row Hash');
    assert.ok(previewText.includes('Account Authority:'), 'Evidence preview must display Account Authority');
    assert.ok(previewText.includes('Date Semantics:'), 'Evidence preview must display Date Semantics');
    await page.waitForSelector('#confirm-alloc-amount');

    // Button must stay disabled until confirmation checkbox is checked
    const disabledBeforeCheck = await page.$eval('#btn-confirm-bank-evidence', (b) => b.disabled);
    assert.equal(disabledBeforeCheck, true, 'Confirm button must remain disabled until manual checkbox is ticked');

    await page.click('#confirm-evidence-binding-check');
    await page.click('#btn-confirm-bank-evidence');

    // Verified Bank Cash MUST stay 0.00 EUR for a local human-reviewed CSV, while Human-Reviewed Receipts updates
    const summaryAfter = await page.$eval('#realization-summary', (el) => el.textContent);
    assert.ok(summaryAfter.includes('Verified Bank Cash0.00 EUR'), 'Verified Bank Cash must remain 0.00 EUR for non-bank-origin CSV');
    assert.ok(!summaryAfter.includes('Human-Reviewed Receipts0.00 EUR'), 'Human-Reviewed Receipts must update after confirmed binding');
    assert.equal(externalRequests.length, 0, `Zero external requests permitted, saw: ${externalRequests.join(', ')}`);
  } finally {
    if (browser) await browser.close();
    await new Promise((r) => server.close(r));
    try {
      unlinkSync(csvPath);
    } catch {}
  }
});
