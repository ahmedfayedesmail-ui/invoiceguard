// The other half of the decimal work (parent ruling 22:38, and the gap named at 01:07): when a value could be read either way,
// the page holds it and names what the file writes and what the page reads - and now puts the other reading one click away.
// Before this, the page had no control at all (data-stage.js hardcoded locale 'eu'), so a seller whose file used the other
// convention had no way out of the refusal. This drives the real page in Chrome: ambiguous rows are held, the switch names both
// readings, and clicking it reads the file again under the other convention.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const CHROME = process.env.CHROME_BIN || '/usr/bin/google-chrome';
const ROOT = fileURLToPath(new URL('../../', import.meta.url));

const serve = async () => {
  const port = 9400 + Math.floor(Math.random() * 90);
  const child = spawn(process.execPath, ['tools/serve-app.mjs', '--port', String(port)], { cwd: ROOT, stdio: 'ignore' });
  for (let i = 0; i < 60; i += 1) {
    try { const r = await fetch(`http://127.0.0.1:${port}/web/app/index.html`); if (r.ok) return { child, base: `http://127.0.0.1:${port}` }; } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  child.kill(); throw new Error('the app server did not start');
};

test('an amount that could be read two ways is held, the page names both readings, and one click reads it the other way', { timeout: 180000, skip: process.env.SFA_SKIP_UI === '1' && 'SFA_SKIP_UI=1' }, async () => {
  const puppeteer = (await import('puppeteer-core')).default;
  const { child, base } = await serve();
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  try {
    const page = await browser.newPage();
    const dir = mkdtempSync(join(tmpdir(), 'ig-switch-'));
    const path = join(dir, 'orders.tsv');
    // Every amount has a three-digit tail and no comma, so nothing in the column can decide the convention.
    writeFileSync(path, 'date\tamount\tcurrency\treference\n2026-10-01\t1.234\tEUR\tnote\n2026-10-02\t5.678\tEUR\tnote two\n');
    await page.goto(`${base}/web/app/index.html#/data`, { waitUntil: 'networkidle0' });
    const input = await page.$('input.file-input');
    assert.ok(input, 'the file picker is not on the data screen');
    await input.uploadFile(path);
    await new Promise((r) => setTimeout(r, 600));
    for (const [label, value] of [['Date', 'date'], ['Amount', 'amount'], ['Currency', 'currency']]) await page.select(`select[aria-label="${label}"]`, value);
    await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find((x) => /Read this file/i.test(x.textContent || '')); if (b) b.click(); });
    await new Promise((r) => setTimeout(r, 900));

    const before = await page.evaluate(() => document.body.innerText);
    assert.match(before, /could be read two ways/i, 'the page did not say the amounts are ambiguous: ' + before.slice(0, 400));
    assert.match(before, /comma decimals \(10,00 means ten\)/, 'the page did not say which convention it reads: ' + before.slice(0, 500));
    assert.match(before, /2 rows refused|2 of 2 rows could not be read/, 'the ambiguous rows were not held: ' + before.slice(0, 500));
    // The card must name WHICH rows are held: a count alone leaves the seller to search a 300k-row file by hand.
    const cardText = await page.evaluate(() => { const el = [...document.querySelectorAll('*')].find((x) => x.children.length && /could be read two ways/i.test(x.textContent || '') && x.textContent.length < 600); return el ? el.textContent : ''; });
    assert.match(cardText, /rows? \d+/i, 'the ambiguity card does not name the row numbers it held: ' + cardText.slice(0, 400));

    const label = await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find((x) => /Read this file with dot decimals/i.test(x.textContent || '')); return b ? b.textContent : null; });
    assert.ok(label, 'the one-click switch is not on the page, so a seller whose file uses the other convention has no way out');
    assert.match(label, /1\.234 becomes 1\.23/, 'the switch does not say what the other reading does to the value: ' + label);

    await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find((x) => /Read this file with dot decimals/i.test(x.textContent || '')); b.click(); });
    await new Promise((r) => setTimeout(r, 900));
    const after = await page.evaluate(() => document.body.innerText);
    assert.match(after, /dot decimals \(10\.00 means ten\)/, 'the page did not switch to the other reading: ' + after.slice(0, 500));
    assert.notEqual(after, before, 'clicking the switch did not read the file again');
  } finally {
    await browser.close();
    child.kill();
  }
});
