// Office page (web/office/index.html) in real Chrome: the four features render from local files,
// no network request leaves the page, and the page text carries no verdict words. Synthetic
// fixtures only. Harness modeled on test/e-web/page-helper.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const CHROME = process.env.CHROME_BIN || '/usr/bin/google-chrome';
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const skip = process.env.SFA_SKIP_UI === '1' && 'SFA_SKIP_UI=1';
const MIME = { html: 'text/html', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css' };

const HEADER = 'settlement-id\tsettlement-start-date\tsettlement-end-date\tdeposit-date\ttotal-amount\tcurrency\ttransaction-type\torder-id\tmerchant-order-id\tadjustment-id\tshipment-id\tmarketplace-name\tamount-type\tamount-description\tamount\tfulfillment-id\tposted-date\tposted-date-time\torder-item-code\tmerchant-order-item-id\tmerchant-adjustment-item-id\tsku\tquantity-purchased\tpromotion-id';
function settle(id, start, end, day) {
  return [
    HEADER,
    `${id}\t${start} 00:00:00 UTC\t${end} 00:00:00 UTC\t${end} 00:00:00 UTC\t17.00\tEUR\t\t\t\t\t\t\t\t\t\t\t\t\t\t\t\t\t\t`,
    `${id}\t\t\t\t\tEUR\tOrder\t402-1000000-9000001\t\t\t\tAmazon.es\tItemPrice\tPrincipal\t20.00\t\t${day}\t${day}T10:00:00+00:00\t0\t\t\tCLN-1\t1\t`,
    `${id}\t\t\t\t\tEUR\tOrder\t402-1000000-9000001\t\t\t\tAmazon.es\tItemFees\tFBAPerUnitFulfillmentFee\t-3.00\t\t${day}\t${day}T10:00:00+00:00\t0\t\t\tCLN-1\t1\t`,
  ].join('\n') + '\n';
}
const FILE_A = settle('9100', '2026-10-01', '2026-10-15', '2026-10-01');
const FILE_B = settle('9101', '2026-10-20', '2026-10-31', '2026-10-20'); // a 4-day hole between them

test('office page: four features render locally, no network, no verdict words', { skip }, async () => {
  const puppeteer = (await import('puppeteer-core')).default;
  const requests = [];
  const server = createServer((req, res) => {
    requests.push(req.url);
    const p = new URL(req.url, 'http://x').pathname;
    const f = p.slice(1);
    if (!/^(web|src|gen)\//.test(f)) { res.writeHead(404); return res.end(); }
    try { res.writeHead(200, { 'content-type': MIME[f.split('.').pop()] ?? 'text/plain' }); res.end(readFileSync(ROOT + f)); } catch { res.writeHead(404); res.end(); }
  });
  await new Promise((r) => server.listen(0, r));
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 1280, height: 900 });
    const port = server.address().port;
    await page.goto(`http://127.0.0.1:${port}/web/office/index.html`, { waitUntil: 'networkidle0' });

    // (E) files-needed checklist for Amazon.es, October 2026
    await page.type('#mk', 'Amazon.es');
    await page.evaluate(() => { document.getElementById('pfrom').value = '2026-10-01'; document.getElementById('pto').value = '2026-10-31'; });
    await page.click('#go-files');
    const filesText = await page.$eval('#out-files', (el) => el.textContent);
    assert.match(filesText, /Amazon\.es/);
    assert.match(filesText, /2026-10-01/);
    assert.match(filesText, /not verified/i, 'ES has no verified route and the page must say so');
    assert.match(filesText, /settlement report/i);

    // upload two settlements with a hole, run
    const dir = mkdtempSync(tmpdir() + '/sfa-office-');
    writeFileSync(`${dir}/a.txt`, FILE_A);
    writeFileSync(`${dir}/b.txt`, FILE_B);
    await (await page.$('#f-settle')).uploadFile(`${dir}/a.txt`, `${dir}/b.txt`);
    await page.evaluate(() => { document.getElementById('seal-at').value = '2026-12-02T07:00'; });
    await page.click('#go-run');
    await page.waitForFunction(() => /Done\.|refused/.test(document.getElementById('run-state').textContent), { timeout: 60000 });
    assert.equal(await page.$eval('#run-state', (el) => el.textContent), 'Done.');

    // (A) ledger: the header, the ES market entry, a check-that-did-not-run entry; CSV button live
    const ledgerText = await page.$eval('#out-ledger', (el) => el.textContent);
    assert.match(ledgerText, /What this run did not check/);
    assert.match(ledgerText, /ES/, 'the market entry for ES is missing');
    assert.match(ledgerText, /did not run|fee table|Fee Preview/i);
    assert.ok(await page.$('#dl-ledger:not([hidden])'));

    // (C) month-close: the 4-day hole is named
    const closeText = await page.$eval('#out-close', (el) => el.textContent);
    assert.match(closeText, /Gap of 4 days \(2026-10-16 to 2026-10-19\)/);

    // (D) seal: hash shown, supplied timestamp shown with its caveat, re-run compare says same
    const sealText = await page.$eval('#out-seal', (el) => el.textContent);
    assert.match(sealText, /Seal hash: [0-9a-f]{64}/);
    assert.match(sealText, /2026-12-02T07:00/);
    assert.match(sealText, /clock/i);
    await page.click('#go-reseal');
    const verifyText = await page.$eval('#out-verify', (el) => el.textContent);
    assert.match(verifyText, /Inputs: the same 2 file/);
    assert.match(verifyText, /Every part is the same/);

    // nothing external was requested, and no verdict words anywhere on the page
    assert.ok(requests.every((u) => !/^https?:\/\/(?!127\.0\.0\.1)/.test(u)), `external request: ${requests.find((u) => /^https?:\/\/(?!127\.0\.0\.1)/.test(u))}`);
    // The repo's verdict-word policy (test/e-web/no-verdict-words.test.js), applied to the rendered body.
    const BANNED = [/no (errors?|problems?|issues?|overcharges?|discrepanc\w+) (were |was )?(found|detected)/i, /fees? (are|were|is) (all )?(correct|accurate|right|fine)/i, /everything (checks? out|is (fine|correct|ok))/i, /all fees? (are |were )?(verified|checked|correct)/i, /(looks?|is|are) (all )?(good|clean|correct)\b/i, /nothing (is )?wrong/i, /you were (not )?(over)?charged correctly/i, /\bcountdown\b/i, /possibly expired/i, /(no|0) (issues|errors)\b/i, /nothing is sent\b/i, /worth (chasing|pursuing)/i, /which is complete and adds up/i, /confirmed arithmetic/i, /\bguarantee/i, /\bcertified\b/i, /\bfraud\b/i];
    const body = await page.$eval('body', (el) => el.textContent);
    for (const re of BANNED) assert.ok(!re.test(body), `verdict wording on page: ${re}`);
  } finally { await browser.close(); server.close(); }
});
