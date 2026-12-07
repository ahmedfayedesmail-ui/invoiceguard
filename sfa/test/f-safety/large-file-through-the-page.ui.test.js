// The page path at a size that is not kilobytes (parent measurement, 02:47). Every UI test before this one drives a file of a
// few hundred bytes, so nobody had measured what the real page does with a multi-megabyte file: on the parent's 2 GB box the
// page finished 3.3 MB in 6 s and did not finish 10 MB, and the 60 MB promise has never been run through a browser at all.
// This is a floor of evidence, not a proof of the declared limit: it reads about 3 MB through the real page and requires the
// exact row count back, so a silent truncation fails rather than passing quietly.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const CHROME = process.env.CHROME_BIN || '/usr/bin/google-chrome';
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const ROWS = 17_000; // about 3.1 MB at 180 bytes a row

const serve = async () => {
  const port = 9500 + Math.floor(Math.random() * 90);
  const child = spawn(process.execPath, ['tools/serve-app.mjs', '--port', String(port)], { cwd: ROOT, stdio: 'ignore' });
  for (let i = 0; i < 60; i += 1) {
    try { const r = await fetch(`http://127.0.0.1:${port}/web/app/index.html`); if (r.ok) return { child, base: `http://127.0.0.1:${port}` }; } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  child.kill(); throw new Error('the app server did not start');
};

test('a file of about 3 MB is read through the real page and every row is accounted for', { timeout: 240000, skip: process.env.SFA_SKIP_UI === '1' && 'SFA_SKIP_UI=1' }, async () => {
  const puppeteer = (await import('puppeteer-core')).default;
  const { child, base } = await serve();
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  try {
    const page = await browser.newPage();
    const dir = mkdtempSync(join(tmpdir(), 'ig-large-'));
    const path = join(dir, 'large.tsv');
    const pad = 'x'.repeat(150);
    let text = 'date\tamount\tcurrency\treference\n';
    for (let i = 0; i < ROWS; i += 1) text += `2026-10-${String((i % 28) + 1).padStart(2, '0')}\t${(10 + (i % 90))}.${String(i % 100).padStart(2, '0')}\tEUR\t${pad}\n`;
    writeFileSync(path, text);
    const bytes = Buffer.byteLength(text);
    assert.ok(bytes > 2.5e6, 'the fixture is not large enough to mean anything: ' + bytes);

    await page.goto(`${base}/web/app/index.html#/data`, { waitUntil: 'networkidle0' });
    const input = await page.$('input.file-input');
    assert.ok(input, 'the file picker is not on the data screen');
    const started = Date.now();
    await input.uploadFile(path);
    await new Promise((r) => setTimeout(r, 900));
    for (const [label, value] of [['Date', 'date'], ['Amount', 'amount'], ['Currency', 'currency']]) await page.select(`select[aria-label="${label}"]`, value);
    await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find((x) => /Read this file/i.test(x.textContent || '')); if (b) b.click(); });
    // The read runs in a worker; wait for the count to appear rather than sleeping a fixed time, so a fast box is not penalised
    // and a stalled read fails on the deadline instead of passing on a stale screen.
    // The count must be the page's own "N rows read" figure, not the number appearing anywhere: the records table below lists
    // row numbers, so a bare substring match passed on "row 16999" when this was first written (kill-check caught it). The
    // page prints the count without a thousands separator.
    const readCount = new RegExp(`(^|\\D)${ROWS}\\s+rows read`);
    let body = '';
    for (let i = 0; i < 60; i += 1) { // 30 s cap: a 3 MB read takes about 8 s here, and a stall must fail with its numbers, not hang
      body = await page.evaluate(() => document.body.innerText);
      if (readCount.test(body)) break;
      await new Promise((r) => setTimeout(r, 500));
    }
    const seconds = ((Date.now() - started) / 1000).toFixed(1);
    assert.match(body, readCount, `the page did not report exactly ${ROWS} rows read after ${seconds} s; the file was ${bytes} bytes. Text: ` + body.slice(0, 600));
    assert.match(body, /(^|\D)0\s+rows refused/, 'the page does not report zero refused rows: ' + body.slice(0, 600));
    assert.doesNotMatch(body, /could not be read/i, 'rows were refused in a file that has nothing wrong with it: ' + body.slice(0, 600));
  } finally {
    await browser.close();
    child.kill();
  }
});
