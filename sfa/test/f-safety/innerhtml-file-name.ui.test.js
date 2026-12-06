// S1.2 follow-up (the innerHTML audit): a file the seller uploads may carry a NAME that is itself markup, e.g.
// `<img src=x onerror="window.__xss=1">.tsv`. The name is printed next to the picker, so if any surface paints it as
// markup the handler runs in the reader's browser and an upload becomes code execution.
// This test drives the real app in Chrome, uploads a valid log under a hostile file name, and then visits every screen
// that shows the loaded workspace. It fails if the name executes, if the injected element exists, or if the name is not
// printed literally (a dropped or rewritten name is the same defect seen from the other side).
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { copyFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const CHROME = process.env.CHROME_BIN || '/usr/bin/google-chrome';
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
// A real, accepted log, so the test reaches the screens that paint the workspace rather than stopping at a refusal.
const SOURCE_LOG = join(ROOT, 'test/b-ingest/corpus/uk-gbp-split-a.tsv');
const HOSTILE_NAME = '<img src=x onerror="window.__xss=1">.tsv';

const serve = async () => {
  const port = 9100 + Math.floor(Math.random() * 90);
  const child = spawn(process.execPath, ['tools/serve-app.mjs', '--port', String(port)], { cwd: ROOT, stdio: 'ignore' });
  for (let i = 0; i < 60; i += 1) {
    try { const r = await fetch(`http://127.0.0.1:${port}/web/app/index.html`); if (r.ok) return { child, base: `http://127.0.0.1:${port}` }; } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  child.kill(); throw new Error('the app server did not start');
};

test('a hostile uploaded file name is printed, never executed', { timeout: 180000, skip: process.env.SFA_SKIP_UI === '1' && 'SFA_SKIP_UI=1' }, async () => {
  const puppeteer = (await import('puppeteer-core')).default;
  const dir = mkdtempSync(join(tmpdir(), 'ig-xss-'));
  const hostilePath = join(dir, HOSTILE_NAME);
  copyFileSync(SOURCE_LOG, hostilePath);
  const { child, base } = await serve();
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  try {
    const page = await browser.newPage();
    const pageErrors = [];
    page.on('pageerror', (e) => pageErrors.push(String(e)));
    page.on('dialog', async (d) => { pageErrors.push('dialog: ' + d.message()); await d.dismiss(); });
    await page.goto(`${base}/web/app/index.html#/data`, { waitUntil: 'networkidle0' });

    const input = await page.$('input.file-input');
    assert.ok(input, 'the file picker is not on the home screen: the test cannot reach the upload it checks');
    await input.uploadFile(hostilePath);
    await new Promise((r) => setTimeout(r, 2500));

    const state = await page.evaluate(() => ({
      xss: window.__xss === undefined ? null : window.__xss,
      injected: document.querySelectorAll('img[src="x"], img[onerror]').length,
      shown: document.body.innerText.includes('<img src=x onerror="window.__xss=1">.tsv'),
    }));
    assert.equal(state.xss, null, 'the file name executed as script (window.__xss was set)');
    assert.equal(state.injected, 0, 'the file name became an element in the page');
    assert.ok(state.shown, 'the file name is not printed literally on the screen that shows it');

    for (const route of ['#/data', '#/findings', '#/process']) {
      await page.goto(`${base}/web/app/index.html${route}`, { waitUntil: 'networkidle0' });
      await new Promise((r) => setTimeout(r, 600));
      const s = await page.evaluate(() => ({ xss: window.__xss === undefined ? null : window.__xss, injected: document.querySelectorAll('img[src="x"], img[onerror]').length }));
      assert.equal(s.xss, null, `${route}: the file name executed as script`);
      assert.equal(s.injected, 0, `${route}: the file name became an element in the page`);
    }
    assert.deepEqual(pageErrors, [], 'the page raised an error while showing the hostile name');
  } finally {
    await browser.close();
    child.kill();
  }
});
