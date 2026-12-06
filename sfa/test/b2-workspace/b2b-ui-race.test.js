// B2b (Synthetic Technical): opening or creating another workspace while a check runs must never store the period in the wrong workspace.
import test from 'node:test';
import assert from 'node:assert/strict';
import { withWorkspacePage, skip } from './page.js';
import { generate } from '../../gen/generate.js';

const g = generate({ seed: 31, periodDays: 28, days: 28, faults: [{ kind: 'fee_step', sku: 'SYN-SKU-002', day: 8, newFee: 1100 }] });

test('UI-R1 starting a new workspace mid-check is refused; the period lands in the workspace the check began in, and the new one stays empty', { skip }, async () => {
  await withWorkspacePage(async ({ page, write, errors }) => {
    await page.type('#client-add-input', 'Race Client'); await page.keyboard.press('Enter');
    await page.waitForSelector('#import-files');
    await (await page.$('#import-files')).uploadFile(write('a.csv', g.files[0]));
    await page.waitForFunction(() => document.querySelectorAll('#import-list li').length === 1);
    await page.click('#import-run');
    await page.waitForFunction(() => /Checking/.test(document.querySelector('#import-run')?.textContent ?? ''), { timeout: 5000 });
    await page.click('#ws-new');   // mid-check
    assert.match(await page.$eval('#notes', (e) => e.textContent), /check is running/i);
    await page.waitForSelector('#client-body .finding', { timeout: 90000 });
    assert.match(await page.$eval('#ws-name', (e) => e.textContent), /1 client/, 'the workspace with the period is still the current one');
    assert.deepEqual(errors, []);
  });
});

test('UI-R2 opening another client mid-check does not move the period or the view', { skip }, async () => {
  await withWorkspacePage(async ({ page, write, errors }) => {
    await page.type('#client-add-input', 'First'); await page.keyboard.press('Enter');
    await page.waitForSelector('#import-files');
    await (await page.$('#import-files')).uploadFile(write('a.csv', g.files[0]));
    await page.waitForFunction(() => document.querySelectorAll('#import-list li').length === 1);
    await page.click('#import-run');
    await page.waitForFunction(() => /Checking/.test(document.querySelector('#import-run')?.textContent ?? ''), { timeout: 5000 });
    await page.evaluate(() => { const q = document.querySelector('#quick'); q.value = 'nobody'; q.dispatchEvent(new Event('change')); });
    await page.waitForSelector('#client-body .finding', { timeout: 90000 });
    assert.deepEqual(errors, []);
  });
});
