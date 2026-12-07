// Shared live-page harness, no test registrations. Synthetic fixtures only.
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
const CHROME = process.env.CHROME_BIN || '/usr/bin/google-chrome';
export const ROOT = fileURLToPath(new URL('../../', import.meta.url));
export const FX = fileURLToPath(new URL('./fixtures/', import.meta.url));
const skip = process.env.SFA_SKIP_UI === '1' && 'SFA_SKIP_UI=1';
const MIME = { html: 'text/html', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css' };

/** Open the page in real Chrome at a width (and an optional root font scale), run fn(page, helpers), always clean up. */
async function withPage({ width = 1280, height = 900, rootPx = null }, fn) {
  const puppeteer = (await import('puppeteer-core')).default;
  const server = createServer((req, res) => { const p = new URL(req.url, 'http://x').pathname; const f = p === '/' ? 'web/index.html' : p.slice(1); if (!/^(web|src|gen)\//.test(f)) { res.writeHead(404); return res.end(); } try { res.writeHead(200, { 'content-type': MIME[f.split('.').pop()] ?? 'text/plain' }); res.end(readFileSync(ROOT + f)); } catch { res.writeHead(404); res.end(); } });
  await new Promise((r) => server.listen(0, r));
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage(); await page.setViewport({ width, height });
    if (rootPx) await page.evaluateOnNewDocument((px) => { const s = document.createElement('style'); s.textContent = `html{font-size:${px}px !important}`; document.addEventListener('DOMContentLoaded', () => document.head.append(s)); }, rootPx);
    await page.goto(`http://127.0.0.1:${server.address().port}/web/index.html`, { waitUntil: 'networkidle0' });
    const dir = mkdtempSync(tmpdir() + '/sfa-ux-');
    const add = async (name, text) => { const p = `${dir}/${name}`; writeFileSync(p, text); await (await page.$('#settle')).uploadFile(p); await page.waitForSelector('#list-settle li'); await page.waitForFunction(() => !document.querySelector('.file.busy'), { timeout: 30000 }); };
    const run = async () => { await page.click('#run'); await page.waitForSelector('#results-title', { timeout: 90000 }); };
    return await fn(page, { add, run, dir });
  } finally { await browser.close(); server.close(); }
}
const redTeam = () => readFileSync(FX + 'submit-states-settlement.txt', 'utf8');
/** The red-team file with its last lines cut off but the file's own total kept: the settlement no longer adds up (a truncated download). */
const truncated = () => { const l = redTeam().split('\n').filter(Boolean); return l.slice(0, l.length - 6).join('\n') + '\n'; };
export { withPage, redTeam, truncated, skip, CLEAN };

const CLEAN = ['settlement-id\tsettlement-start-date\tsettlement-end-date\tdeposit-date\ttotal-amount\tcurrency\ttransaction-type\torder-id\tmerchant-order-id\tadjustment-id\tshipment-id\tmarketplace-name\tamount-type\tamount-description\tamount\tfulfillment-id\tposted-date\tposted-date-time\torder-item-code\tmerchant-order-item-id\tmerchant-adjustment-item-id\tsku\tquantity-purchased\tpromotion-id',
  '9100\t2026-10-01 00:00:00 UTC\t2026-11-01 00:00:00 UTC\t2026-11-02 00:00:00 UTC\t17.00\tEUR\t\t\t\t\t\t\t\t\t\t\t\t\t\t\t\t\t\t',
  '9100\t\t\t\t\tEUR\tOrder\t402-1000000-9000001\t\t\t\tAmazon.es\tItemPrice\tPrincipal\t20.00\t\t2026-10-01\t2026-10-01T10:00:00+00:00\t0\t\t\tCLN-1\t1\t',
  '9100\t\t\t\t\tEUR\tOrder\t402-1000000-9000001\t\t\t\tAmazon.es\tItemFees\tFBAPerUnitFulfillmentFee\t-3.00\t\t2026-10-01\t2026-10-01T10:00:00+00:00\t0\t\t\tCLN-1\t1\t'].join('\n') + '\n';
