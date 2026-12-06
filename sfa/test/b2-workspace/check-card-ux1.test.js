// UX1 follow-ups on the Settlement Check Card. SYNTHETIC data only. Pixel/geometry checks run in real Chrome.
import test from 'node:test';
import assert from 'node:assert/strict';
import { withWorkspacePage, skip } from './page.js';
import { generate } from '../../gen/generate.js';
import { plainBlindText } from '../../web/workspace/check-card-view.js';

const g1 = generate({ seed: 31, periodDays: 28, days: 28, startDate: '2026-09-01', faults: [{ kind: 'dup_line', sku: 'SYN-SKU-001', day: 5 }] });
async function addClient(page, name) { await page.type('#client-add-input', name); await page.keyboard.press('Enter'); await page.waitForSelector('#import-files'); }
async function importOne(page, write, text, name = 'a.txt') { await (await page.$('#import-files')).uploadFile(write(name, text)); await page.waitForFunction(() => document.querySelectorAll('#import-list li').length >= 1); }

test('UX-D2 rule codes never appear in the cannot-tell panel: each is a plain sentence about what the check does', () => {
  const t = plainBlindText('Rules D3+D4 did not run. Rule D6 did not run. Rule D9 did not run.');
  assert.doesNotMatch(t, /\bD\d+\b/);
  assert.match(t, /Fee Preview/); assert.match(t, /surcharge/i); assert.match(t, /size-tier/i);
  assert.match(plainBlindText('Rule D1 did not run.'), /^The check for a per-unit fee that stepped up on one SKU did not run\.$/);
  assert.equal(plainBlindText('Nothing here.'), 'Nothing here.');
  assert.doesNotMatch(plainBlindText('Rule D10 did not run.'), /\bD\d+\b/);
});

test('UX-D3 category source lines: 20 at first, "Show more" adds 20 more, the page stays short at 390px', { skip }, async () => {
  await withWorkspacePage(async ({ page, write, errors }) => {
    await addClient(page, 'Acme'); await importOne(page, write, g1.files[0]); await page.click('#import-run'); await page.waitForSelector('#check-cards .check-card', { timeout: 90000 });
    await page.click('#check-cards .cc-cat summary');
    const h20 = await page.evaluate(() => document.documentElement.scrollHeight); assert.ok(h20 < 7500, 'page height with 20 lines: ' + h20);
    assert.equal(await page.$eval('#check-cards .cc-cat', (e) => e.querySelectorAll('.fx').length), 20);
    assert.match(await page.$eval('#check-cards .cc-cat .cc-more', (e) => e.textContent), /Show 20 more/);
    await page.click('#check-cards .cc-cat .cc-more');
    assert.equal(await page.$eval('#check-cards .cc-cat', (e) => e.querySelectorAll('.fx').length), 40);
    const h = await page.evaluate(() => document.documentElement.scrollHeight); assert.ok(h < 10000, 'page height ' + h);
    assert.deepEqual(errors, []);
  }, { width: 390, height: 900 });
});

test('UX-D1 at 390px nothing sits under the run bar: it is not sticky on the import card, and the duplicate notice is reachable at every scroll position', { skip }, async () => {
  await withWorkspacePage(async ({ page, write, errors }) => {
    await addClient(page, 'Acme'); await importOne(page, write, g1.files[0]); await page.click('#import-run'); await page.waitForSelector('#check-cards .check-card', { timeout: 90000 });
    await page.click('#tab-import'); await page.waitForSelector('#import-files');
    await (await page.$('#import-files')).uploadFile(write('again.txt', g1.files[0])); await page.waitForSelector('#import-notice');
    assert.equal(await page.$eval('#import-card .runbar', (e) => getComputedStyle(e).position), 'static');
    for (const frac of [0.2, 0.5, 0.8]) {
      const covered = await page.evaluate((f) => {
        const n = document.querySelector('#import-notice'); n.scrollIntoView({ block: 'end' }); window.scrollBy(0, -Math.round(innerHeight * f * 0.3));
        const r = n.getBoundingClientRect(); if (r.bottom < 0 || r.top > innerHeight) return false;
        const y = Math.min(Math.max(r.top + 4, 1), innerHeight - 2), top = document.elementFromPoint(r.left + 10, y);
        return !(top && (n.contains(top) || top.contains(n)));
      }, frac);
      assert.equal(covered, false, 'notice is not under another element at scroll ' + frac);
    }
    assert.deepEqual(errors, []);
  }, { width: 390, height: 900 });
});

test('UX-D4 clients list uses plain words: "Matches the rows in your file", and "none" (never a bare dash) where there is no figure', { skip }, async () => {
  await withWorkspacePage(async ({ page, write, errors }) => {
    await addClient(page, 'Acme'); await page.click('#nav-clients'); await page.waitForSelector('tr[data-client]');
    const head = await page.$eval('#view table thead', (e) => e.textContent);
    assert.doesNotMatch(head, /Arithmetic on your rows/); assert.match(head, /Matches the rows in your file/);
    const row = await page.$eval('tr[data-client]', (e) => e.textContent); assert.doesNotMatch(row, /—/); assert.match(row, /none/);
    assert.deepEqual(errors, []);
  });
});

test('UX-D5/phrase the card says "checked against the rows in your file", not "arithmetic", and words the fingerprint plainly', { skip }, async () => {
  await withWorkspacePage(async ({ page, write }) => {
    await addClient(page, 'Acme'); await importOne(page, write, g1.files[0]); await page.click('#import-run'); await page.waitForSelector('#check-cards .check-card', { timeout: 90000 });
    const t = await page.$eval('#check-cards', (e) => e.textContent);
    assert.doesNotMatch(t, /arithmetic/i); assert.match(t, /checked against the rows in (your|this) file/i);
    assert.match(await page.$eval('#check-cards .cc-fp', (e) => e.textContent), /version of this tool/);
    assert.doesNotMatch(t, /\bD\d{1,2}\b/, 'no rule codes anywhere in the card');
  });
});
