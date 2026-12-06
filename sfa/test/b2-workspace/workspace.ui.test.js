// B2 (Synthetic Technical): the workspace page in real Chrome. Add a client, import several files at once, save, re-open, switch.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { withWorkspacePage, skip } from './page.js';
import { generate } from '../../gen/generate.js';

const g1 = generate({ seed: 21, periodDays: 28, days: 28, faults: [{ kind: 'fee_step', sku: 'SYN-SKU-002', day: 8, newFee: 1100 }] });
const g2 = generate({ seed: 22, periodDays: 28, days: 28, startDate: '2026-10-01', faults: [{ kind: 'dup_line', sku: 'SYN-SKU-001', day: 5 }] });

test('UI-1 add a client, import settlement + Fee Preview together, see the period, save a .sfaws, re-open it in a fresh page', { skip, timeout: 180_000 }, async () => {
  let saved;
  await withWorkspacePage(async ({ page, write, errors, waitSaved }) => {
    assert.match(await page.$eval('#foot-saved', (e) => e.textContent), /NOT SAVED/);
    await page.type('#client-add-input', 'Acme Gestoria S.L.'); await page.keyboard.press('Enter');
    await page.waitForSelector('#import-files');
    const f1 = write('anything-a.txt', g1.files[0]); const f2 = write('zzz.csv', g1.feePreview);
    await (await page.$('#import-files')).uploadFile(f1, f2);
    await page.waitForFunction(() => document.querySelectorAll('#import-list li').length === 2);
    const roles = await page.$$eval('#import-list .meta', (n) => n.map((x) => x.textContent)); assert.match(roles.join('|'), /Settlement report/); assert.match(roles.join('|'), /Fee Preview/);
    assert.match(await page.$eval('#import-label', (e) => e.value), /^2026-\d\d$/, 'period label is suggested from the file dates');
    await page.click('#import-run'); await page.waitForSelector('#client-body .finding', { timeout: 90000 });
    assert.match(await page.$eval('#notes', (e) => e.textContent), /Not saved yet/);
    assert.ok(await page.$('#unsaved-banner'));
    await page.click('#ws-save'); saved = await waitSaved();
    await page.waitForSelector('#saved-line');
    // CHANGED 2026-12-03 (wave-3): the footer renders plain local time now ("Saved: 3 Dec 2026, 05:39 local"), ISO stays in the file.
    assert.match(await page.$eval('#foot-saved', (e) => e.textContent), /^Saved: \d{1,2} \w{3} 2026, \d{2}:\d{2} local/);
    assert.deepEqual(errors, []);
  });
  assert.ok(readFileSync(saved).length > 1000);
  await withWorkspacePage(async ({ page, errors }) => {
    await (await page.$('#ws-open')).uploadFile(saved);
    await page.waitForSelector('tr[data-client]');
    assert.equal(await page.$$eval('tr[data-client]', (r) => r.length), 1);
    assert.match(await page.$eval('#client-rows', (e) => e.textContent), /Acme Gestoria/);
    await page.click('tr[data-client] button'); await page.waitForSelector('#client-body .finding');
    assert.ok(await page.$eval('#client-body', (e) => /Cited lines/.test(e.textContent)));
    assert.deepEqual(errors, []);
  });
});

test('UI-2 a hostile client name and a hostile file are inert text; nothing was requested beyond the page\'s own files', { skip, timeout: 180_000 }, async () => {
  await withWorkspacePage(async ({ page, hits, errors }) => {
    await page.type('#client-add-input', '<img src=x onerror=window.__pwn=1>'); await page.click('#client-add-btn');
    await page.waitForSelector('#import-card'); await new Promise((r) => setTimeout(r, 300));
    assert.equal(await page.evaluate(() => window.__pwn), undefined); assert.equal(await page.$('img'), null);
    assert.ok(hits.every((h) => /^\/(web|src|gen)\//.test(h) || h === '/' || h === '/favicon.ico'), hits.join());
    assert.deepEqual(errors.filter((e) => !/favicon/.test(e)), []);
  });
});

test('UI-3 a wrong file is refused in plain words and nothing is stored', { skip, timeout: 180_000 }, async () => {
  await withWorkspacePage(async ({ page, write }) => {
    await page.type('#client-add-input', 'A'); await page.click('#client-add-btn'); await page.waitForSelector('#import-files');
    await (await page.$('#import-files')).uploadFile(write('x.txt', 'hello world\nnot a report\n'));
    await page.waitForSelector('#import-list li.bad');
    assert.match(await page.$eval('#import-list', (e) => e.textContent), /Cannot use/);
    assert.equal(await page.$eval('#import-run', (e) => e.getAttribute('aria-disabled')), 'true');
    await page.click('#import-run'); await page.waitForSelector('#import-error');
    assert.match(await page.$eval('#import-error', (e) => e.textContent), /settlement report/i);
  });
});

test('UI-4 duplicate file for another client is flagged with who has it, and can be stored on purpose', { skip, timeout: 180_000 }, async () => {
  await withWorkspacePage(async ({ page, write }) => {
    await page.type('#client-add-input', 'First'); await page.click('#client-add-btn'); await page.waitForSelector('#import-files');
    await (await page.$('#import-files')).uploadFile(write('f.txt', g2.files[0])); await page.waitForSelector('#import-list li.ok'); await page.click('#import-run'); await page.waitForFunction(() => /Findings: 2026/.test(document.querySelector('#client-body')?.innerText ?? ''), { timeout: 90000 });
    await page.click('#nav-clients'); await page.waitForSelector('#client-add-input');
    await page.type('#client-add-input', 'Second'); await page.click('#client-add-btn'); await page.waitForSelector('#import-files');
    await (await page.$('#import-files')).uploadFile(write('g.txt', g2.files[0])); await page.waitForSelector('#import-list li.ok'); await page.click('#import-run');
    await page.waitForSelector('#import-dups', { timeout: 90000 });
    assert.match(await page.$eval('#import-dups', (e) => e.textContent), /already stored for First/);
  });
});
