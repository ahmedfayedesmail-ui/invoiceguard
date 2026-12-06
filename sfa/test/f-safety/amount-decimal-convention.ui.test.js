// A seller's file that writes 10.00 is a file to read, not a question to ask. The reader took its decimal convention from
// the page (web/app/components/data-stage.js:29 sets locale 'eu' and offers no control), so in src/connectors/tabular.js
// toMinor() (line 44; line 49 is `const dec = locale === 'us' ? '.' : ','`) a dot became a thousands separator and "10.00"
// was refused as "a thousands separator is not between groups of three digits": 0 rows read, no total, no route out.
// This holds the three directions that matter: dot-decimal reads, comma-decimal reads, and a value that could be either
// (1.234) is held with a reason instead of silently becoming 1234 or 1.23.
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
  const port = 9300 + Math.floor(Math.random() * 90);
  const child = spawn(process.execPath, ['tools/serve-app.mjs', '--port', String(port)], { cwd: ROOT, stdio: 'ignore' });
  for (let i = 0; i < 60; i += 1) {
    try { const r = await fetch(`http://127.0.0.1:${port}/web/app/index.html`); if (r.ok) return { child, base: `http://127.0.0.1:${port}` }; } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  child.kill(); throw new Error('the app server did not start');
};

const readFile = async (page, base, body) => {
  const dir = mkdtempSync(join(tmpdir(), 'ig-amt-'));
  const path = join(dir, 'orders.tsv');
  writeFileSync(path, body);
  await page.goto(`${base}/web/app/index.html#/data`, { waitUntil: 'networkidle0' });
  const input = await page.$('input.file-input');
  assert.ok(input, 'the file picker is not on the data screen');
  await input.uploadFile(path);
  await new Promise((r) => setTimeout(r, 600));
  for (const [label, value] of [['Date', 'date'], ['Amount', 'amount'], ['Currency', 'currency']]) {
    const opts = await page.$$eval(`select[aria-label="${label}"] option`, (o) => o.map((x) => x.value));
    assert.ok(opts.includes(value), `${label} does not offer ${value}: ${JSON.stringify(opts)}`);
    await page.select(`select[aria-label="${label}"]`, value);
  }
  await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find((x) => /Read this file/i.test(x.textContent || '')); if (b) b.click(); });
  await new Promise((r) => setTimeout(r, 900));
  return page.evaluate(() => ({ text: document.body.innerText }));
};

test('a dot-decimal amount reads, a comma-decimal amount reads, and 1.234 is held rather than guessed', { timeout: 180000, skip: process.env.SFA_SKIP_UI === '1' && 'SFA_SKIP_UI=1' }, async () => {
  const puppeteer = (await import('puppeteer-core')).default;
  const { child, base } = await serve();
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  try {
    const page = await browser.newPage();

    const dot = await readFile(page, base, 'date\tamount\tcurrency\treference\n2026-10-01\t10.00\tUSD\tnote\n');
    assert.match(dot.text, /\b1\b[\s\S]{0,40}rows read/, 'a file that writes 10.00 did not read a row: ' + dot.text.slice(0, 300));
    assert.match(dot.text, /USD 10\.00|10\.00 USD/, 'the dot-decimal amount did not total as 10.00 USD: ' + dot.text.slice(0, 400));

    const comma = await readFile(page, base, 'date\tamount\tcurrency\treference\n2026-10-01\t10,00\tEUR\tnote\n');
    assert.match(comma.text, /EUR 10\.00|10\.00 EUR/, 'the comma-decimal amount did not total as 10.00 EUR: ' + comma.text.slice(0, 400));

    const held = await readFile(page, base, 'date\tamount\tcurrency\treference\n2026-10-01\t1.234\tUSD\tnote\n');
    assert.ok(!/USD 1,234\.00|USD 1\.23/.test(held.text), '1.234 was silently read as a number: ' + held.text.slice(0, 400));
    assert.match(held.text, /1\.234/, 'the held value is not shown to the reader: ' + held.text.slice(0, 400));
    assert.match(held.text, /could be|not clear|decimal point or a thousands/, 'the hold does not say what the file contains: ' + held.text.slice(0, 400));
  } finally {
    await browser.close();
    child.kill();
  }
});
