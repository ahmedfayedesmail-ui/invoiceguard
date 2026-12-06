// R3: real Chrome, real upload flow, every coverage state. SYNTHETIC only. usage: ROOT=<sfa root> OUT=<dir> node coverage-browser.mjs
// A missing browser fails the run. Prints one JSON line per state with the coverage text facts and the stray request count.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname } from 'node:path';
import { pathToFileURL } from 'node:url';
const ROOT = (process.env.ROOT ?? process.cwd()).replace(/\/$/, '') + '/', OUT = process.env.OUT ?? '/tmp/shots'; mkdirSync(OUT, { recursive: true });
const CHROME = process.env.CHROME_BIN || ['/usr/bin/google-chrome', '/usr/bin/chromium'].find(existsSync);
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' };
const puppeteer = (await import(pathToFileURL(ROOT + 'node_modules/puppeteer-core/lib/esm/puppeteer/puppeteer-core.js').href).catch(() => import('puppeteer-core'))).default ?? (await import('puppeteer-core')).default;
const { SCENARIOS } = await import(pathToFileURL(ROOT + 'test/g-quality/harness/scenarios.js').href);
const sc = (id) => SCENARIOS.find((s) => s.id === id).build();
const server = createServer((req, res) => { const p = decodeURIComponent(new URL(req.url, 'http://x').pathname); const f = p === '/' ? 'web/index.html' : p.slice(1);
  if (f.includes('..') || /^(test|node_modules|\.git|docs)\//.test(f)) { res.writeHead(404); return res.end(); }
  try { res.writeHead(200, { 'content-type': MIME[extname(f)] ?? 'application/octet-stream' }); res.end(readFileSync(ROOT + f)); } catch { res.writeHead(404); res.end(); } });
await new Promise((r) => server.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${server.address().port}`;
const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox'] });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const s01 = sc('s01-fee-step-one-sku');
const lines = s01.input.settlements[0].split('\n');
const longSku = 'LONG-SKU-' + 'X'.repeat(180);
const longText = s01.input.settlements[0].split('SYN-SKU-002').join(longSku).split('Amazon.es (SYNTHETIC)').join('Amazon.es (SYNTHETIC) ' + 'VERYLONGMARKETPLACE'.repeat(12));
const s07 = sc('s07-size-tier-crossing-with-pack'); const longPack = { ...s07.input.rulePack, label: 'LONGPACK ' + 'pack label words '.repeat(20) };
const STATES = [
  { id: 'rows-present-preview', settle: s01.input.settlements, preview: s01.input.feePreview },
  { id: 'skipped-no-preview', settle: s01.input.settlements },
  { id: 'zero-examined-3-lines', settle: [lines.slice(0, 3).join('\n')] },
  { id: 'long-names', settle: [longText], preview: s01.input.feePreview, rulepack: JSON.stringify(longPack) },
];
const results = [];
for (const [vw, tag] of [[1280, 'desktop'], [375, 'mobile']]) for (const S of STATES) {
  if (tag === 'mobile' && !['rows-present-preview', 'long-names'].includes(S.id)) continue;
  const page = await browser.newPage(); await page.setViewport({ width: vw, height: 900 }); const reqs = []; const errs = []; page.on('request', (r) => reqs.push(r.url())); page.on('pageerror', (e) => errs.push(String(e)));
  await page.goto(base + '/web/index.html', { waitUntil: 'networkidle0' }); const n = reqs.length;
  const up = async (sel, texts, ext = 'txt') => { const ps = texts.map((t, i) => { const p = `/tmp/r3-${S.id}-${sel.slice(1)}-${i}.${ext}`; writeFileSync(p, t); return p; }); await (await page.$(sel)).uploadFile(...ps); await sleep(300); };
  await up('#settle', S.settle); if (S.preview) await up('#preview', [S.preview]); if (S.rulepack) await up('#rulepack', [S.rulepack], 'json');
  await page.click('#run'); await page.waitForSelector('#coverage', { timeout: 40000 }).catch(() => {}); await sleep(500);
  const cov = await page.$('#coverage'); const info = { state: S.id, viewport: tag };
  if (cov) { info.text = await page.$eval('#coverage', (e) => e.innerText); await cov.screenshot({ path: `${OUT}/${tag}-${S.id}.png` });
    info.overflowX = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1); info.covOverflow = await page.$eval('#coverage', (e) => e.scrollWidth > e.clientWidth + 1);
  } else { info.noCoverage = true; info.out = (await page.$eval('#out', (e) => e.innerText).catch(() => '')).slice(0, 300); }
  info.stray = reqs.slice(n).filter((u) => !(u.startsWith(base + '/web/') || u.startsWith(base + '/src/') ? /\.js$/.test(u.split('?')[0]) : u.startsWith('blob:') || u.startsWith('data:'))); info.pageErrors = errs; results.push(info); await page.close(); }
// old id-keyed entries and object-keyed perRule through the real component in a real page
{ const page = await browser.newPage(); await page.setViewport({ width: 1280, height: 900 }); await page.goto(base + '/web/index.html', { waitUntil: 'networkidle0' });
  const r = await page.evaluate(async () => { const { coverageEl } = await import('/web/ui/coverage.js'); const mk = (pr) => coverageEl({ coverage: { run: { marketplaces: ['Amazon.es'] }, packs: [], perRule: pr } }).innerText ?? coverageEl({ coverage: { perRule: pr } }).textContent;
    const entry = (k, v) => ({ [k]: 'D1', label: 'Old label', ran: true, examined: 5, flagged: 1, limits: ['old limit sentence'], ...v });
    const holder = document.createElement('div'); document.body.append(holder);
    const show = (pr) => { const e = coverageEl({ coverage: { run: { marketplaces: ['Amazon.es'] }, packs: [], perRule: pr } }); holder.replaceChildren(e); return e.innerText; };
    return { oldId: show([entry('id', {}), { id: 'D3', label: 'Old skipped', ran: false, reasonNotRun: 'old reason' }]), newRule: show([entry('rule', {}), { rule: 'D3', label: 'New skipped', ran: false, reasonNotRun: 'new reason' }]),
      both: show([{ ...entry('rule', {}), id: 'OLDID' }]), objKeyed: show({ D1: { label: 'Obj label', ran: true, examined: 2, flagged: 0 }, D3: { ran: false, reasonNotRun: 'obj reason' } }), junk: show([null, 5, {}, { rule: 7, ran: true }, { rule: { a: 1 }, ran: true, examined: 1, flagged: 0 }]), none: show([]) }; });
  await (await page.$('#coverage')).screenshot({ path: `${OUT}/desktop-compat-last.png` }); results.push({ state: 'component-compat', ...r }); await page.close(); }
writeFileSync(`${OUT}/results.json`, JSON.stringify(results, null, 1)); console.log(JSON.stringify(results.map((r) => ({ ...r, text: r.text?.length })), null, 0).slice(0, 3000));
await browser.close(); server.close();
