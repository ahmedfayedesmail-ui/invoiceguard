// N1 (Synthetic Technical, real Chrome): import three months -> save .sfaws -> open it in a FRESH page -> fee timeline -> filters -> dossier download.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { withWorkspacePage, skip } from '../b2-workspace/page.js';
import { readZip } from '../../src/report/zip.js';
import { SEP, OCT, NOV } from './fixtures.js';

async function importMonth(page, write, name, m) {
  await page.waitForSelector('#import-files'); await (await page.$('#import-files')).uploadFile(write(name, m.files[0]));
  await page.waitForSelector('#import-list li.ok'); await page.click('#import-run'); await page.waitForFunction((l) => document.querySelector('#client-body')?.textContent.includes('Findings: ' + l), { timeout: 90000 }, m.start.slice(0, 7));
  await page.click('#tab-import');
}
test('UI-N1 import 3 months, save, reopen in a fresh page, fee timeline with filters, dossier download', { skip }, async () => {
  let saved;
  await withWorkspacePage(async ({ page, write, errors, waitSaved }) => {
    await page.type('#client-add-input', 'Acme Gestoria S.L.'); await page.keyboard.press('Enter');
    await importMonth(page, write, 'a.txt', SEP()); await importMonth(page, write, 'b.txt', OCT()); await importMonth(page, write, 'c.txt', NOV());
    await page.click('#ws-save'); saved = await waitSaved(); assert.deepEqual(errors, []);
  });
  await withWorkspacePage(async ({ page, errors, dl }) => {
    await (await page.$('#ws-open')).uploadFile(saved); await page.waitForSelector('tr[data-client]');
    await page.click('tr[data-client] button'); await page.waitForSelector('#tab-timeline'); await page.click('#tab-timeline');
    await page.waitForSelector('#tl-changes .tl-change');
    const rows = await page.$$eval('#tl-changes .tl-change', (r) => r.map((x) => x.textContent));
    assert.equal(rows.length, 2); assert.ok(rows.some((t) => /SYN-SKU-002/.test(t) && /2026-09/.test(t) && /2026-10/.test(t))); assert.ok(rows.some((t) => /SYN-SKU-003/.test(t) && /2026-11/.test(t)));
    assert.match(rows.join(' '), /line \d+/); assert.match(rows.join(' '), /[0-9a-f]{12}/);
    assert.match(await page.$eval('#tl-periods', (e) => e.textContent), /2026-09[\s\S]*2026-10[\s\S]*2026-11/);
    // filters
    await page.select('#tl-f-sku', 'SYN-SKU-003'); await page.waitForFunction(() => document.querySelectorAll('#tl-changes .tl-change').length === 1);
    await page.select('#tl-f-sku', ''); await page.select('#tl-f-currency', 'EUR'); await page.waitForFunction(() => document.querySelectorAll('#tl-changes .tl-change').length === 2);
    await page.screenshot({ path: process.env.N1_SHOT ? process.env.N1_SHOT + '-1280.png' : '/tmp/n1-1280.png', fullPage: true });
    await page.select('#tl-f-sku', 'SYN-SKU-002');
    await page.click('#tl-download');
    let f; for (let i = 0; i < 100 && !f; i++) { f = readdirSync(dl).find((n) => n.endsWith('.zip') && !n.includes('crdownload')); if (!f) await new Promise((r) => setTimeout(r, 100)); }
    assert.ok(f, 'dossier ZIP downloaded'); const es = Object.fromEntries(readZip(new Uint8Array(readFileSync(`${dl}/${f}`))).map((e) => [e.name, new TextDecoder().decode(e.bytes)]));
    const j = JSON.parse(es['fee-timeline.json']); assert.equal(j.boundaryChanges.length, 1); assert.equal(j.selection.sku, 'SYN-SKU-002'); assert.match(es['fee-timeline.md'], /Limitations/);
    assert.deepEqual(errors, []);
  });
});

test('UI-N1b narrow screen (390px): the timeline stays inside the page, no crushed one-letter columns', { skip }, async () => {
  let saved;
  await withWorkspacePage(async ({ page, write, waitSaved }) => {
    await page.type('#client-add-input', 'Narrow Client'); await page.keyboard.press('Enter');
    await importMonth(page, write, 'a.txt', SEP()); await importMonth(page, write, 'b.txt', OCT());
    await page.click('#ws-save'); saved = await waitSaved();
  }, { width: 390, height: 800 });
  await withWorkspacePage(async ({ page, errors }) => {
    await (await page.$('#ws-open')).uploadFile(saved); await page.waitForSelector('tr[data-client]');
    await page.click('tr[data-client] button'); await page.waitForSelector('#tab-timeline'); await page.click('#tab-timeline'); await page.waitForSelector('#tl-changes .tl-change');
    const m = await page.evaluate(() => { const c = document.querySelector('#tl-card'); const r = c.getBoundingClientRect(); return { cardRight: r.right, vw: innerWidth, docW: document.documentElement.scrollWidth, minCh: Math.min(...[...document.querySelectorAll('#tl-card th')].map((x) => x.getBoundingClientRect().width)) }; });
    await page.screenshot({ path: '/tmp/n1-390.png', fullPage: true });
    assert.ok(m.cardRight <= m.vw + 1, 'card inside viewport ' + JSON.stringify(m)); assert.ok(m.minCh >= 40, 'no crushed header cell ' + JSON.stringify(m));
    await page.screenshot({ path: '/tmp/n1-390.png', fullPage: true }); assert.deepEqual(errors, []);
  }, { width: 390, height: 800 });
});

test('UI-N1b mid screen (1016px): the timeline stays inside the page, no crushed one-letter columns', { skip }, async () => {
  let saved;
  await withWorkspacePage(async ({ page, write, waitSaved }) => {
    await page.type('#client-add-input', 'Mid Client'); await page.keyboard.press('Enter');
    await importMonth(page, write, 'a.txt', SEP()); await importMonth(page, write, 'b.txt', OCT());
    await page.click('#ws-save'); saved = await waitSaved();
  }, { width: 1016, height: 800 });
  await withWorkspacePage(async ({ page, errors }) => {
    await (await page.$('#ws-open')).uploadFile(saved); await page.waitForSelector('tr[data-client]');
    await page.click('tr[data-client] button'); await page.waitForSelector('#tab-timeline'); await page.click('#tab-timeline'); await page.waitForSelector('#tl-changes .tl-change');
    const m = await page.evaluate(() => { const c = document.querySelector('#tl-card'); const r = c.getBoundingClientRect(); return { cardRight: r.right, vw: innerWidth, docW: document.documentElement.scrollWidth, minCh: Math.min(...[...document.querySelectorAll('#tl-card th')].map((x) => x.getBoundingClientRect().width)) }; });
    await page.screenshot({ path: '/tmp/n1-1016.png', fullPage: true });
    assert.ok(m.cardRight <= m.vw + 1, 'card inside viewport ' + JSON.stringify(m)); assert.ok(m.minCh >= 40, 'no crushed header cell ' + JSON.stringify(m));
    await page.screenshot({ path: '/tmp/n1-1016.png', fullPage: true }); assert.deepEqual(errors, []);
  }, { width: 1016, height: 800 });
});
