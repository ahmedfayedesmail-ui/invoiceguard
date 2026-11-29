// Real Chrome: the module worker starts under the locked CSP, runs the audit off the main thread, makes zero network requests,
// keeps the page responsive, reports progress, and cancel returns in under a second.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
const CHROME = process.env.CHROME_BIN || '/usr/bin/google-chrome';
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const csp = readFileSync(ROOT + 'web/index.html', 'utf8').match(/<meta http-equiv="Content-Security-Policy"[^>]*>/)[0]; // the page's own locked CSP, read live
const TYPES = { js: 'text/javascript', html: 'text/html', mjs: 'text/javascript' };
test('Chrome: worker runs under the locked CSP, zero network, responsive page, progress, cancel < 1 s', { timeout: 180000, skip: process.env.SFA_SKIP_UI === '1' && 'skipped on purpose: SFA_SKIP_UI=1' }, async () => {
  const puppeteer = (await import('puppeteer-core')).default;
  const server = createServer((req, res) => { const p = new URL(req.url, 'http://x').pathname.slice(1); if (!/^(src|web\/worker|tools\/bench|test\/c-runtime)\//.test(p) || p.includes('..')) { res.writeHead(404); return res.end(); }
    try { let b = readFileSync(ROOT + p, 'utf8'); if (p.endsWith('.html')) b = b.replace('<!--CSP-->', csp); res.writeHead(200, { 'content-type': TYPES[p.split('.').pop()] ?? 'text/plain' }); res.end(b); } catch { res.writeHead(404); res.end(); } });
  await new Promise((r) => server.listen(0, r)); const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage(); const reqs = []; const errs = []; page.on('request', (r) => reqs.push(r.url())); page.on('pageerror', (e) => errs.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
    await page.goto(base + '/test/c-runtime/worker-page.html', { waitUntil: 'networkidle0' }); await page.waitForFunction('window.__ready === true');
    const before = reqs.length;
    const r = await page.evaluate(() => window.__run(100000, 'oneSku')); console.log('chrome 100k:', JSON.stringify(r));
    assert.equal(r.ok, true, JSON.stringify(r)); assert.equal(r.via, 'worker', 'the audit must run in the Worker, not on the page thread (errors: ' + errs.join(' | ') + ')');
    // WHY 500 ms (do not tighten back to 100): maxLagMs is a 20 ms timer's worst lateness, so on a one-vCPU box it measures the OS
  // scheduler (Chrome, this test and the Worker share one core) as much as the Worker. 100 ms failed intermittently there with no product change.
  // What this test must catch is the audit running ON the page thread: the inline fallback froze the page for 2,800 to 4,700 ms at 49k rows
  // (docs/ws/c/SLOW-DEVICE.md), and 100k rows inline would be far worse. 500 ms is still several times below any real freeze and above scheduler noise.
  // Measured with the Worker: 2 to 18 ms alone and under 3x CPU contention. The `via === 'worker'` assert above is the exact check; this is the felt-freeze check.
  assert.ok(r.maxLagMs < 500, `page thread was blocked for ${r.maxLagMs} ms while the audit ran (bound is 500 ms, see comment)`); assert.ok(r.stages.includes('rules'));
    const during = reqs.slice(before).filter((u) => !u.startsWith('blob:') && !u.startsWith('data:'));
    assert.ok(during.some((u) => u.endsWith('/web/worker/audit.worker.js')), 'the worker script was loaded from this origin');
    assert.deepEqual(during.filter((u) => !u.startsWith(base + '/')), [], 'no request left this origin'); // same-origin static module loads are the worker starting; nothing else may be requested
    assert.deepEqual(during.filter((u) => !/\.js$/.test(new URL(u).pathname)), [], 'only script files were fetched (no data, no uploads)');
    const c = await page.evaluate(() => window.__run(100000, 'oneSku', { cancelAfterMs: 400 })); console.log('chrome cancel:', JSON.stringify(c));
    assert.equal(c.code, 'CANCELLED'); assert.ok(c.cancelMs < 1000, 'cancel took ' + c.cancelMs + ' ms');
    const r2 = await page.evaluate(() => window.__run(2000, 'mixed')); assert.equal(r2.ok, true, 'a new run works after a cancel');
    const o = await page.evaluate(() => window.__run(2000, 'mixed', { forceInline: true })); assert.equal(o.via, 'inline'); assert.equal(o.ok, true);
    assert.equal(errs.filter((e) => /Content Security Policy|refused/i.test(e)).length, 0, 'no CSP violation: ' + errs.join(' | '));
  } finally { await browser.close(); server.close(); }
});
