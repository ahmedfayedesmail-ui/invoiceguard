// R3: real Chrome, real upload flow. SYNTHETIC. A missing Chrome FAILS the run. Needs puppeteer-core (npm ci --ignore-scripts).
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { extname } from 'node:path';
import { SCENARIOS } from '../g-quality/harness/scenarios.js';
const CHROME = process.env.CHROME_BIN || ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(existsSync) || '/usr/bin/google-chrome';
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
const OVERCLAIM = /\bproof\b|guarantee|you are owed|you will (?:get|receive)|refund (?:is )?(?:due|owed)/i;
let server, base, browser; const to = { timeout: 120000 }; const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
before(async () => { const puppeteer = (await import('puppeteer-core')).default;
  server = createServer((req, res) => { const p = decodeURIComponent(new URL(req.url, 'http://x').pathname); const f = p === '/' ? 'web/index.html' : p.slice(1); if (f.includes('..') || /^(test|node_modules|\.git|docs)\//.test(f)) { res.writeHead(404); return res.end(); } try { const b = readFileSync(ROOT + f); res.writeHead(200, { 'content-type': MIME[extname(f)] ?? 'application/octet-stream' }); res.end(b); } catch { res.writeHead(404); res.end(); } });
  await new Promise((r) => server.listen(0, '127.0.0.1', r)); base = `http://127.0.0.1:${server.address().port}`; browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox'] }); });
after(async () => { await browser?.close(); server?.close(); });
test('R3-UI1 upload flow: coverage lists every engine rule with counts and limits, and the whole results page carries no overclaim word', to, async () => {
  const b = SCENARIOS.find((s) => s.id === 's01-fee-step-one-sku').build(); const page = await browser.newPage(); const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
  await page.goto(base + '/web/index.html', { waitUntil: 'networkidle0' });
  const up = async (sel, t, i) => { const p = `/tmp/r3-ui1-${i}.txt`; writeFileSync(p, t); await (await page.$(sel)).uploadFile(p); await sleep(300); };
  await up('#settle', b.input.settlements[0], 0); await up('#preview', b.input.feePreview, 1); await page.click('#run'); await page.waitForSelector('#coverage', { timeout: 40000 }); await sleep(300);
  const cov = await page.$eval('#coverage', (e) => e.innerText);
  assert.match(cov, /Checks that ran \(\d+\)/); assert.match(cov, /Per-unit fee changes on one SKU: \d+ examined, \d+ flagged/); assert.match(cov, /Referral rate at a similar price: \d+ examined, \d+ flagged/);
  assert.match(cov, /Checks skipped, and why/); assert.match(cov, /statistical candidate threshold/); assert.match(cov, /load adjacent periods together/);
  const out = await page.$eval('#out', (e) => e.textContent); assert.doesNotMatch(out.replace(/What this does not prove:[^\n]*/g, ''), OVERCLAIM, 'overclaim word on the results page');
  assert.deepEqual(errs, []); await page.close();
});
