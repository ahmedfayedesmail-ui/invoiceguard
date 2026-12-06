// N2 real-Chrome flow: import -> save -> reopen in a fresh page -> select -> download the packet -> verify the downloaded bytes independently.
// SYNTHETIC files only. Validation level: Synthetic Technical.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { withWorkspacePage, skip } from '../b2-workspace/page.js';
import { generate } from '../../gen/generate.js';
import { readZip } from '../../src/report/zip.js';
import { verifyReviewPacket } from '../../src/office/review-packet.js';

const g = generate({ seed: 31, periodDays: 28, days: 28, faults: [{ kind: 'fee_step', sku: 'SYN-SKU-002', day: 8, newFee: 1100 }, { kind: 'dup_line', sku: 'SYN-SKU-001', day: 5 }] });
const dec = (b) => new TextDecoder().decode(b);
const SHOT = process.env.N2_SHOT_DIR;

test('N2-UI-1 import, save, reopen, select, download: the downloaded packet verifies and holds only the selection', { skip }, async () => {
  let ws;
  await withWorkspacePage(async ({ page, write, waitSaved, errors }) => {
    await page.type('#client-add-input', 'Canary Client One'); await page.keyboard.press('Enter'); await page.waitForSelector('#import-files');
    await (await page.$('#import-files')).uploadFile(write('a.txt', g.files[0]));
    await page.waitForFunction(() => document.querySelectorAll('#import-list li').length === 1);
    await page.click('#import-run'); await page.waitForSelector('#client-body .finding', { timeout: 90000 });
    await page.click('#ws-save'); ws = await waitSaved(); assert.deepEqual(errors, []);
  });
  await withWorkspacePage(async ({ page, errors, dl, saved }) => {
    await (await page.$('#ws-open')).uploadFile(ws); await page.waitForSelector('tr[data-client]');
    await page.click('tr[data-client] button'); await page.waitForSelector('#client-body .finding'); await page.waitForSelector('#packet-card');
    const total = await page.$$eval('.pk-sel', (n) => n.length); assert.ok(total >= 1);
    assert.equal(await page.$eval('#packet-build', (b) => b.getAttribute('aria-disabled')), 'true');
    await page.click('#packet-build'); assert.match(await page.$eval('#packet-error', (e) => e.textContent), /Tick at least one finding/); assert.equal(saved().length, 0, 'nothing downloads without a selection');
    await page.click('.pk-sel'); assert.match(await page.$eval('#pk-count', (e) => e.textContent), /^1 selected/); assert.equal(await page.$('#packet-error'), null, 'the old refusal text is cleared once something is ticked');
    const pickedId = await page.$eval('.pk-sel', (e) => e.dataset.fid);
    if (SHOT) await page.screenshot({ path: SHOT + '/n2-packet-card.png', fullPage: false });
    await page.click('#packet-build'); await page.waitForSelector('#packet-ok');
    for (let i = 0; i < 100 && !saved().some((n) => n.endsWith('.zip')); i++) await new Promise((r) => setTimeout(r, 100));
    const zipName = saved().find((n) => n.startsWith('sfa-review-packet-')); assert.ok(zipName, 'packet downloaded: ' + readdirSync(dl).join());
    assert.match(zipName, /^sfa-review-packet-c-[a-z0-9-]+-p-[a-z0-9-]+\.zip$/);
    const bytes = new Uint8Array(readFileSync(`${dl}/${zipName}`)); assert.equal((await verifyReviewPacket(bytes)).ok, true);
    const txt = readZip(bytes).map((e) => dec(e.bytes)).join('\n');
    assert.ok(txt.includes(pickedId)); assert.match(dec(readZip(bytes).find((e) => e.name === '00-COVER-SHEET.md').bytes), /Findings in this packet: 1 /);
    assert.ok(/\d{4}-\d\d-\d\dT/.test(txt), 'a supplied clock is printed');
    assert.match(await page.$eval('#packet-ok', (e) => e.textContent), /every hash matches its manifest/);
    if (SHOT) await page.screenshot({ path: SHOT + '/n2-packet-done.png', fullPage: true });
    assert.deepEqual(errors, []);
  });
});
test('N2-UI-2 a second client in a fresh workspace builds its own packet and a second download does not reuse the first selection', { skip }, async () => {
  await withWorkspacePage(async ({ page, write, saved, errors }) => {
    await page.type('#client-add-input', 'Client Two'); await page.keyboard.press('Enter'); await page.waitForSelector('#import-files');
    await (await page.$('#import-files')).uploadFile(write('a.txt', g.files[0])); await page.waitForFunction(() => document.querySelectorAll('#import-list li').length === 1);
    await page.click('#import-run'); await page.waitForSelector('#client-body .finding', { timeout: 90000 });
    assert.ok(await page.$('#packet-dirty'), 'an unsaved workspace says the packet is built from memory');
    await page.click('#packet-all'); await page.waitForSelector('.pk-sel:checked'); assert.equal(await page.$$eval('.pk-sel:checked', (n) => n.length), await page.$$eval('.pk-sel', (n) => n.length));
    await page.click('#packet-build'); await page.waitForSelector('#packet-ok');
    assert.equal(saved().filter((n) => n.startsWith('sfa-review-packet-')).length, 1); assert.deepEqual(errors, []);
  });
});
