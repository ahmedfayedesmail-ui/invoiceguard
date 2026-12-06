// S1.2 follow-up: the other half of the innerHTML audit. The generic CSV reader paints text the seller's file supplies:
// column headers, cell values, and the value echoed back for a row it refused. If any of it were painted as markup, a
// file could run code in the reader's browser. The file-name route is covered by innerhtml-file-name.ui.test.js; this is
// the data itself, including the refusal table, the one place an unreadable value is printed verbatim.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const CHROME = process.env.CHROME_BIN || '/usr/bin/google-chrome';
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
// No quotes in the payloads: the reader strips quote characters from a field, and a bare handler is a working payload.
const TAG = '<img src=x onerror=window.__xss=1>';
const SVG = '<svg onload=window.__xss=1>';
const HEADER_TAG = 'ref ' + TAG;
const CELL_TAG = 'note ' + TAG;
const BAD_AMOUNT = SVG + 'twelve';

const serve = async () => {
  const port = 9200 + Math.floor(Math.random() * 90);
  const child = spawn(process.execPath, ['tools/serve-app.mjs', '--port', String(port)], { cwd: ROOT, stdio: 'ignore' });
  for (let i = 0; i < 60; i += 1) {
    try { const r = await fetch(`http://127.0.0.1:${port}/web/app/index.html`); if (r.ok) return { child, base: `http://127.0.0.1:${port}` }; } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  child.kill(); throw new Error('the app server did not start');
};

test('a hostile header, cell value and refused value are printed, never executed', { timeout: 180000, skip: process.env.SFA_SKIP_UI === '1' && 'SFA_SKIP_UI=1' }, async () => {
  const puppeteer = (await import('puppeteer-core')).default;
  const dir = mkdtempSync(join(tmpdir(), 'ig-xss2-'));
  const path = join(dir, 'orders.tsv');
  // An unmapped column carries the hostile header (still painted in the pickers), the reference column carries the
  // hostile cell (painted in the records table), and one amount cannot be read so the refusal table echoes it.
  const rows = ['date\tamount\tcurrency\treference\t' + HEADER_TAG,
    '2026-10-01\t10\tUSD\t' + CELL_TAG + '\tok',
    '2026-10-02\t' + BAD_AMOUNT + '\tUSD\tref-2\tok'];
  writeFileSync(path, rows.join('\n') + '\n');
  const { child, base } = await serve();
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('dialog', async (d) => { errors.push('dialog: ' + d.message()); await d.dismiss(); });
    await page.goto(`${base}/web/app/index.html#/data`, { waitUntil: 'networkidle0' });
    const input = await page.$('input.file-input');
    assert.ok(input, 'the file picker is not on the data screen');
    await input.uploadFile(path);
    await new Promise((r) => setTimeout(r, 800));

    const pick = async (label, value) => {
      const sel = await page.$(`select[aria-label="${label}"]`);
      assert.ok(sel, 'no ' + label + ' column picker: the reader cannot be driven');
      const opts = await page.$$eval(`select[aria-label="${label}"] option`, (o) => o.map((x) => x.value));
      assert.ok(opts.includes(value), label + ' does not offer the column ' + value + '; it offers ' + JSON.stringify(opts));
      await page.select(`select[aria-label="${label}"]`, value);
    };
    // The header is painted as an option in the column pickers; it must be there exactly as written in the file.
    const offered = await page.$$eval('select[aria-label="Date"] option', (o) => o.map((x) => x.textContent));
    assert.ok(offered.includes(HEADER_TAG), 'the hostile column header is not offered literally: ' + JSON.stringify(offered));
    await pick('Date', 'date');
    await pick('Amount', 'amount');
    await pick('Currency', 'currency');
    await pick('Reference', 'reference');
    const clicked = await page.evaluate(() => {
      const b = [...document.querySelectorAll('button')].find((x) => /Read this file/i.test(x.textContent || ''));
      if (!b) return false; b.click(); return true;
    });
    assert.ok(clicked, 'no "Read this file" button');
    await new Promise((r) => setTimeout(r, 1200));

    const state = await page.evaluate((want) => {
      const text = document.body.innerText;
      return {
        xss: window.__xss === undefined ? null : window.__xss,
        injected: document.querySelectorAll('img[src="x"], img[onerror], svg[onload]').length,
        cellShown: text.includes(want.cell),
        badShown: text.includes(want.bad),
      };
    }, { header: HEADER_TAG, cell: CELL_TAG, bad: BAD_AMOUNT });
    assert.equal(state.xss, null, 'a value from the file executed as script (window.__xss was set)');
    assert.equal(state.injected, 0, 'a value from the file became an element in the page');
    assert.ok(state.cellShown, 'the hostile cell value is not printed literally');
    assert.ok(state.badShown, 'the refused value is not echoed literally in the refusal table');
    assert.deepEqual(errors, [], 'the page raised an error while showing the hostile values');
  } finally {
    await browser.close();
    child.kill();
  }
});
