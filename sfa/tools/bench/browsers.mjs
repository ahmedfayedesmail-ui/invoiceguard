// Cross-browser measurement of the Worker path (NOT part of npm test: playwright is installed outside the repo, no new dependency).
//   PW_DIR=/tmp/pw PLAYWRIGHT_BROWSERS_PATH=/tmp/pw/browsers node tools/bench/browsers.mjs [chromium|firefox|webkit ...] [rows]
// Per browser it records: did the module Worker start under the locked CSP, did the audit run in the Worker, 100k-row time, worst page lag, cancel time, requests off-origin.
// Browsers that cannot be launched here are reported as NOT TESTED with the reason, never skipped silently.
import { createRequire } from 'node:module'; import { readFileSync } from 'node:fs'; import { createServer } from 'node:http'; import { fileURLToPath } from 'node:url'; import os from 'node:os';
const require = createRequire((process.env.PW_DIR ?? '/tmp/pw') + '/');
const pw = require('playwright-core');
const args = process.argv.slice(2), rows = Number(args.find((a) => /^\d+$/.test(a)) ?? 100000), which = args.filter((a) => !/^\d+$/.test(a)); const targets = which.length ? which : ['chromium', 'firefox', 'webkit'];
const ROOT = fileURLToPath(new URL('../../', import.meta.url)); const csp = readFileSync(ROOT + 'web/index.html', 'utf8').match(/<meta http-equiv="Content-Security-Policy"[^>]*>/)[0];
const TYPES = { js: 'text/javascript', html: 'text/html', mjs: 'text/javascript' };
const server = createServer((req, res) => { const p = new URL(req.url, 'http://x').pathname.slice(1); if (!/^(src|web\/worker|tools\/bench|test\/c-runtime)\//.test(p) || p.includes('..')) { res.writeHead(404); return res.end(); }
  try { let b = readFileSync(ROOT + p, 'utf8'); if (p.endsWith('.html')) b = b.replace('<!--CSP-->', csp); res.writeHead(200, { 'content-type': TYPES[p.split('.').pop()] ?? 'text/plain' }); res.end(b); } catch { res.writeHead(404); res.end(); } });
await new Promise((r) => server.listen(0, r)); const base = `http://127.0.0.1:${server.address().port}`;
for (const name of targets) {
  const out = { browser: name, rows, machine: os.cpus()[0].model + ' x' + os.cpus().length + ', ' + Math.round(os.totalmem() / 1048576) + ' MB' };
  let browser;
  try { browser = await pw[name].launch(name === 'chromium' ? { executablePath: process.env.CHROME_BIN || '/usr/bin/google-chrome', args: ['--no-sandbox'] } : {}); }
  catch (e) { console.log(JSON.stringify({ ...out, tested: false, reason: String(e.message).split('\n')[0].slice(0, 160) })); continue; }
  try {
    out.version = browser.version(); const page = await browser.newPage(); const reqs = [], errs = []; page.on('request', (r) => reqs.push(r.url())); page.on('pageerror', (e) => errs.push(String(e))); page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
    await page.goto(base + '/test/c-runtime/worker-page.html', { waitUntil: 'networkidle' }); await page.waitForFunction('window.__ready === true', null, { timeout: 30000 }); const before = reqs.length;
    const r = await page.evaluate((n) => window.__run(n, 'oneSku'), rows); const c = await page.evaluate((n) => window.__run(n, 'oneSku', { cancelAfterMs: 400 }), rows);
    const during = reqs.slice(before).filter((u) => !u.startsWith('blob:') && !u.startsWith('data:'));
    Object.assign(out, { tested: true, ok: r.ok, via: r.via, runMs: r.ms, maxLagMs: r.maxLagMs, stages: r.stages, cancelCode: c.code, cancelMs: c.cancelMs, offOriginRequests: during.filter((u) => !u.startsWith(base + '/')).length, cspErrors: errs.filter((e) => /Content.Security.Policy|refused/i.test(e)).length, errors: errs.slice(0, 2).map((e) => e.slice(0, 220)), offOriginUrls: during.filter((u) => !u.startsWith(base + '/')).slice(0, 3) });
  } catch (e) { Object.assign(out, { tested: true, ok: false, failed: String(e.message).split('\n')[0].slice(0, 200) }); }
  await browser.close().catch(() => {}); console.log(JSON.stringify(out));
}
server.close(); process.exit(0);
