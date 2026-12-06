// Client-Ready Report: the workspace button. Real Chrome, SYNTHETIC files only. Validation level: Synthetic Technical (UI). SFA_SKIP_UI=1 skips on purpose.
// Pain records answered (owner's brief names): R1#4, R2#4. An accountant with a workspace open reaches the client page in two clicks (client, then the report button).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, mkdirSync } from 'node:fs';
import { withWorkspacePage, skip } from '../b2-workspace/page.js';
import { generate } from '../../gen/generate.js';
import { readZip } from '../../src/report/zip.js';
import { verifyReviewPacket } from '../../src/office/review-packet.js';
import { REPORT_FILE } from '../../src/office/client-report.js';

const g = generate({ seed: 31, periodDays: 28, days: 28, faults: [{ kind: 'fee_step', sku: 'SYN-SKU-002', day: 8, newFee: 1100 }] });
const dec = (b) => new TextDecoder().decode(b); const SHOT = process.env.CR_SHOT_DIR; if (SHOT) mkdirSync(SHOT, { recursive: true });
const FIRM = 'Firm Canary Asesores';
for (const width of [1280, 390]) {
  test(`CW1 @${width}: one click on the report button downloads a verified packet with the client report; the firm name is in the page and is not saved in the workspace`, { skip }, async () => {
    let ws;
    await withWorkspacePage(async ({ page, write, waitSaved, errors, saved, dl }) => {
      await page.type('#client-add-input', 'Report Client'); await page.keyboard.press('Enter'); await page.waitForSelector('#import-files');
      await (await page.$('#import-files')).uploadFile(write('a.txt', g.files[0])); await page.waitForFunction(() => document.querySelectorAll('#import-list li').length === 1);
      await page.click('#import-run'); await page.waitForSelector('#client-body .finding', { timeout: 90000 });
      assert.ok(await page.$('#report-build'), 'the report button is on the packet card'); /* UX1 D2 */ { const lab = await page.$eval('#report-build', (n) => n.textContent); assert.match(lab, /review packet with client report \(ZIP\)/i); assert.doesNotMatch(lab, /whole period/i); const card = await page.$eval('#packet-card', (n) => n.innerText); assert.match(card, /client report page is inside the ZIP and opens from the evidence check page/i); } assert.equal(await page.$$eval('.pk-sel:checked', (n) => n.length), 0, 'no ticking needed');
      await page.type('#report-firm', FIRM);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'no horizontal overflow with the new controls');
      if (SHOT) await page.screenshot({ path: `${SHOT}/ws-card-${width}.png`, fullPage: false });
      await page.click('#report-build'); await page.waitForSelector('#packet-ok');
      for (let i = 0; i < 100 && !saved().some((n) => n.endsWith('.zip')); i++) await new Promise((r) => setTimeout(r, 100));
      const zipName = saved().find((n) => n.startsWith('sfa-review-packet-')); assert.ok(zipName, readdirSync(dl).join());
      const bytes = new Uint8Array(readFileSync(`${dl}/${zipName}`)); assert.equal((await verifyReviewPacket(bytes)).ok, true);
      const html = dec(readZip(bytes).find((e) => e.name === REPORT_FILE).bytes); assert.ok(html.includes(FIRM)); assert.doesNotMatch(html, /Estimates are listed separately/, 'the report says estimates are listed separately and it holds none: this period has no estimate in it, and CR-MONEY-3 pins the sentence appearing when one is present');
      await page.click('#ws-save'); ws = await waitSaved(); assert.deepEqual(errors, []);
      assert.ok(!readZip(new Uint8Array(readFileSync(ws))).some((e) => dec(e.bytes).includes(FIRM)), 'the firm name is not in the saved workspace file');
    }, { width });
  });
}
