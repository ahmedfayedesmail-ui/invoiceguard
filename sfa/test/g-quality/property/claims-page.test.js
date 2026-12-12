// Workstream G: the PAGE half of the claims sweep (docs/product/what-we-claim.md, list in
// docs/product/forbidden-claims.json). The page's strings are inline across web/app.js, web/pages and
// web/ui with no registry, so a source grep silently misses a template literal. This drives the real page
// and collects what a seller can actually read in each state: every text node, plus the label, title,
// tooltip, placeholder and aria text a reader meets without it being body text.
//
// The states are the ones where a wrong sentence does the most damage, because the seller has no results to
// reason from and the words are all they have: the empty page, a refusal, a rejected file, the oversize
// refusal, and a finished run with findings.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { generate } from '../../../gen/generate.js';
import { hitsIn, claimsList, listMissing } from '../lib/claims-scan.mjs';

const CHROME = process.env.CHROME_BIN || '/usr/bin/google-chrome';
const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const LIST_PATH = claimsList();
const MIME = { js: 'text/javascript', html: 'text/html' };
const ATTRIBUTES = ['title', 'aria-label', 'aria-description', 'placeholder', 'alt'];

test('the page half of the seller-visible surface carries no forbidden claim', { timeout: 180000, todo: listMissing(LIST_PATH) }, async () => {
  assert.ok(existsSync(LIST_PATH), `the claims list is not in this tree: ${LIST_PATH.pathname} - the sweep has nothing to assert against`);
  const { rules } = JSON.parse(readFileSync(LIST_PATH, 'utf8'));
  const planted = hitsIn('All fees verified, everything checks out.', rules);
  assert.ok(planted.some((h) => h.startsWith('V1')), 'the scanner catches a planted V1 claim before it is pointed at the page');

  const puppeteer = (await import('puppeteer-core')).default;
  const server = createServer((req, res) => {
    const p = new URL(req.url, 'http://x').pathname;
    const f = p === '/' ? 'web/index.html' : p.slice(1);
    if (!/^(web|src|gen)\//.test(f)) { res.writeHead(404); return res.end(); }
    try { const body = readFileSync(ROOT + f); res.writeHead(200, { 'content-type': MIME[f.split('.').pop()] ?? 'text/plain' }); res.end(body); } catch { res.writeHead(404); res.end(); }
  });
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox'] });
  const dir = mkdtempSync(tmpdir() + '/sfa-claims-');
  const W = (n, t) => { const p = `${dir}/${n}`; writeFileSync(p, t); return p; };
  try {
    const g = generate({ seed: 7, faults: [{ kind: 'fee_step', sku: 'SYN-SKU-002', day: 20, newFee: 1100 }, { kind: 'dim_inflate', sku: 'SYN-SKU-005', factor: 1.5 }] });
    const page = await browser.newPage();
    await page.setViewport({ width: 1280, height: 900 });
    const up = async (sel, ...paths) => { await (await page.$(sel)).uploadFile(...paths); await page.waitForFunction(() => !document.querySelector('.file.busy'), { timeout: 15000 }); };
    const surface = () => page.evaluate((attrs) => {
      const out = [document.body.innerText];
      for (const el of document.querySelectorAll('*')) for (const a of attrs) { const v = el.getAttribute(a); if (v) out.push(v); }
      return out.join('\n');
    }, ATTRIBUTES);

    const states = [];
    const collect = async (name) => { const text = await surface(); states.push([name, text]); return text; };

    await page.goto(base + '/web/index.html', { waitUntil: 'networkidle0' });
    const empty = await collect('empty page');
    assert.match(empty, /Amazon fees/, 'the empty page rendered something to read');

    await page.click('#run'); await page.waitForSelector('#nofile'); await collect('refusal: run with no file');

    const s0 = W('s0.txt', g.files[0]);
    await up('#settle', W('preview.txt', g.feePreview)); await collect('rejection: wrong report type');

    await page.$eval('#settle', (el) => { const orig = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'files').get; Object.defineProperty(el, 'files', { configurable: true, get() { return [...orig.call(this)].map((f) => { Object.defineProperty(f, 'size', { value: 101e6 }); return f; }); } }); });
    await up('#settle', s0); await page.waitForSelector('#inputerr'); await collect('oversize refusal');
    await page.goto(base + '/web/index.html', { waitUntil: 'networkidle0' });

    await up('#settle', ...g.files.map((t, i) => W(`f${i}.txt`, t)));
    await page.click('#run'); await page.waitForSelector('#readout', { timeout: 30000 }); await collect('results with findings');

    const hits = states.flatMap(([name, text]) => hitsIn(text, rules, ['ES', 'DE']).map((h) => `${name}: ${h}`));
    assert.deepEqual(hits, [], `forbidden claims on the page:\n  ${hits.join('\n  ')}`);

    const total = states.reduce((n, [, t]) => n + t.length, 0);
    assert.ok(states.length >= 5, `five states were collected, got ${states.length}`);
    assert.ok(total > 2000, `the collected surface is substantial (${total} chars)`);
  } finally {
    await browser.close();
    server.close();
  }
});
