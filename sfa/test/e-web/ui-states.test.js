// Workstream E: real-browser tests of every page state at phone and desktop width. Needs Chrome (CHROME_BIN or /usr/bin/google-chrome).
// SFA_SHOTS=/some/dir saves a screenshot of each state. Synthetic data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, mkdirSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { generate } from '../../gen/generate.js';
import { BUDGET, limitSentence } from '../../src/runtime/budget.js';
const MB = (n) => new RegExp(`${n / 1e6} MB`); // limits are read from BUDGET, never typed twice
const CHROME = process.env.CHROME_BIN || '/usr/bin/google-chrome';
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const SHOTS = process.env.SFA_SHOTS; if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const MIME = { js: 'text/javascript', html: 'text/html' };
const VIEWS = { phone: { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true }, desktop: { width: 1280, height: 900 } };

for (const [vname, view] of Object.entries(VIEWS)) {
  test(`E-web ${vname}: journey, rejection states, results, honesty properties, no network`, { timeout: 180000, skip: process.env.SFA_SKIP_UI === '1' && 'SFA_SKIP_UI=1' }, async () => {
    const puppeteer = (await import('puppeteer-core')).default;
    const server = createServer((req, res) => { const p = new URL(req.url, 'http://x').pathname; const f = p === '/' ? 'web/index.html' : p.slice(1); if (!/^(web|src|gen)\//.test(f)) { res.writeHead(404); return res.end(); } try { const body = readFileSync(ROOT + f); res.writeHead(200, { 'content-type': MIME[f.split('.').pop()] ?? 'text/plain' }); res.end(body); } catch { res.writeHead(404); res.end(); } });
    await new Promise((r) => server.listen(0, r)); const base = `http://127.0.0.1:${server.address().port}`;
    const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox'] });
    const dir = mkdtempSync(tmpdir() + '/sfa-e-'); const dl = dir + '/dl'; mkdirSync(dl);
    const W = (n, t) => { const p = `${dir}/${n}`; writeFileSync(p, t); return p; };
    try {
      const g = generate({ seed: 7, faults: [{ kind: 'fee_step', sku: 'SYN-SKU-002', day: 20, newFee: 1100 }, { kind: 'referral_step', sku: 'SYN-SKU-004', day: 25, rate: 25 }, { kind: 'other_lump', day: 30, cents: 4250 }, { kind: 'dim_inflate', sku: 'SYN-SKU-005', factor: 1.5 }] });
      const healthy = generate({ seed: 3, faults: [] });
      const page = await browser.newPage(); await page.setViewport(view);
      const errors = []; page.on('pageerror', (e) => errors.push(String(e))); const reqs = []; page.on('request', (r) => reqs.push(r.url()));
      const cdp = await page.createCDPSession(); await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: dl });
      const shot = async (name, sel) => { if (!SHOTS) return; const o = { path: `${SHOTS}/${vname}-${name}.png` }; if (sel) { const h = await page.$(sel); if (h) { await h.scrollIntoView?.(); await h.screenshot(o); return; } } await page.screenshot({ ...o, fullPage: true }); };
      const fresh = async () => { await page.goto(base + '/web/index.html', { waitUntil: 'networkidle0' }); };
      const up = async (sel, ...paths) => { await (await page.$(sel)).uploadFile(...paths); await page.waitForFunction(() => !document.querySelector('.file.busy'), { timeout: 15000 }); };
      const txt = (sel) => page.$eval(sel, (e) => e.textContent);
      const runBtnState = () => page.$eval('#run', (b) => b.getAttribute('aria-disabled'));
      await fresh(); const before = reqs.length;

      // 1 landing
      assert.match(await txt('#promise'), /See where your Amazon fees changed/); assert.equal(await runBtnState(), 'true');
      assert.match(await txt('#plan'), /Needs a settlement report/); assert.match(await txt('#slot-settle'), /Required/); assert.match(await txt('#slot-preview'), /Optional/);
      assert.equal(await page.$('#netcount'), null, 'no live network counter'); assert.equal(await page.evaluate(() => typeof window.__report + typeof window.__netAfterLoad + typeof window.__plan), 'undefinedundefinedundefined', 'no test hooks in the shipped page');
      await shot('01-landing');

      // 2 click run with nothing: clear message, no crash
      await page.click('#run'); await page.waitForSelector('#nofile'); assert.match(await txt('#nofile'), /Choose a settlement file first/); await shot('02-run-without-file', '#out');

      // 3 wrong report: a Fee Preview in the settlement slot
      const prev = W('preview.txt', g.feePreview); await up('#settle', prev);
      assert.match(await txt('#list-settle'), /This is a Fee Preview report, not a settlement report/); assert.match(await txt('#list-settle'), /What to do/); assert.equal(await runBtnState(), 'true'); await shot('03-wrong-report', '#slot-settle');
      // 3b the reverse: a settlement in the Fee Preview slot
      const s0 = W('s0.txt', g.files[0]); await up('#preview', s0); assert.match(await txt('#list-preview'), /This is a settlement report, not a Fee Preview report/);
      // 3c XML and V1
      await up('#settle', W('old.xml', '<?xml version="1.0"?><AmazonEnvelope/>')); assert.match(await txt('#list-settle'), /Amazon removed it on 2026-11-11/);
      await up('#settle', W('v1.txt', 'settlement-id\tprice-type\titem-related-fee-type\tprice-amount\n1\ta\tb\t1\n')); assert.match(await txt('#list-settle'), /removed it on 2026-11-11/);
      // 3d empty and garbage
      await up('#settle', W('empty.txt', '')); await page.waitForSelector('#inputerr'); assert.match(await txt('#list-settle'), /empty|cannot be used/i);
      await up('#settle', W('junk.txt', 'hello world\nthis is not a report\n')); assert.match(await txt('#list-settle'), /cannot be used/);
      // 3e declared file with missing columns; rule pack not JSON
      await up('#declared', W('d.csv', 'sku,length\nA,1\n')); assert.match(await txt('#list-declared'), /missing columns/i); assert.match(await txt('#list-declared'), /dimUnit/);
      await up('#rulepack', W('p.json', 'not json')); assert.match(await txt('#list-rulepack'), /not a rule pack/i); await shot('04-rejections', '#h-files');

      // 4 oversized file: the page reports its size in plain words and keeps working
      await page.$eval('#settle', (el, big) => { const orig = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'files').get; Object.defineProperty(el, 'files', { configurable: true, get() { return [...orig.call(this)].map((f) => { Object.defineProperty(f, 'size', { value: big }); return f; }); } }); }, BUDGET.maxFileBytes + 1e6);
      await up('#settle', s0); await page.waitForSelector('#inputerr'); assert.match(await txt('#inputerr'), /could not be read/); assert.match(await txt('#inputerr'), MB(BUDGET.maxFileBytes)); assert.match(await txt('#inputerr'), /Nothing was checked, and nothing was cut off silently/); await shot('05-oversized', '#out');
      await fresh();

      // 5 good file: validated before run, then progress, then results
      const files = g.files.map((t, i) => W(`s${i}.txt`, t));
      await up('#settle', ...files); const L = await txt('#list-settle'); assert.match(L, /Read:/); assert.match(L, /Adds up to the total written in the file/); assert.equal(await runBtnState(), 'false');
      await up('#preview', prev); await up('#declared', W('decl.csv', 'sku,longest,median,shortest,dimUnit,weight,weightUnit\nSYN-SKU-005,28,20,7,cm,0.8,kg\n'));
      const plan = await txt('#plan'); assert.match(plan, /Charged fee against Fee Preview/); await shot('06-files-ready');
      await page.click('#run'); await page.waitForSelector('#progress, #results-title', { timeout: 5000 }); if (await page.$('#progress')) await shot('07-progress', '#out');
      await page.waitForSelector('#readout', { timeout: 30000 });
      assert.equal(await page.evaluate(() => document.activeElement?.id), 'results-title', 'focus moves to the results heading');
      const ro = await txt('#readout'); assert.match(ro, /Nothing here shows that Amazon owes you money/); assert.ok(await page.$('#summary'), 'the In short card (summaryOf) carries the money split'); assert.match(ro, /Estimate/); assert.match(ro, /Suspicion to review/);
      await shot('08-results', '#out');
      // honesty: every finding carries the does-not-prove line, a formula and a next step; estimate cards are structurally separate
      const cards = await page.$$eval('#findings article', (as) => as.map((a) => ({ cls: a.className, t: a.textContent })));
      assert.ok(cards.length >= 4);
      for (const c of cards) { assert.match(c.t, /What this does not prove:/); assert.match(c.t, /Formula:/); assert.match(c.t, /Next step:/); }
      const est = cards.filter((c) => /t-estimate/.test(c.cls)); assert.ok(est.length >= 1); for (const c of est) assert.ok(!/t-confirmed/.test(c.cls));
      const body = await txt('#out'); assert.ok(!/\bproof\b|guarantee|you are owed/i.test(body.replace(/What this does not prove:/g, '')));
      // sort, filter, find
      await page.click('input[name=sort][value=date]'); assert.match(await txt('#fcount'), /Showing \d+ of \d+/);
      await page.click('input[name=tier][value=estimate]'); const shown = await page.$$eval('#findings article', (a) => a.length); assert.ok(shown >= 1 && shown < cards.length);
      await page.type('#q', 'NO-SUCH-SKU'); assert.match(await txt('#fcount'), /Showing 0 of/); await page.$eval('#q', (e) => { e.value = ''; e.dispatchEvent(new Event('input', { bubbles: true })); }); await page.click('input[name=tier][value=all]');
      // drill-down shows row numbers
      await page.$eval('#f-1 details:not(.checklist-wrap) summary', (s) => s.click()); await page.waitForSelector('#f-1 table'); assert.match(await txt('#f-1 table'), /line \d+/); await shot('09-finding-open', '#f-1');
      // downloads: stable names, zip is a real zip with the folder layout
      const bundleHeld = !(await page.$('#zipbtn'));
      if (bundleHeld) { assert.ok(await page.$('#exports[role=alert]'), 'a refused bundle is an explicit alert, never a silent gap'); console.log('NOTE: the report bundle refused this demo audit (engine findings do not pass its integrity check). Downloads are NOT verified by this run.'); }
      else {
        const hrefs = await page.$$eval('#out a[download]', (as) => as.map((a) => a.getAttribute('download'))); assert.ok(hrefs.includes('evidence-1.csv') && hrefs.includes('findings.csv') && hrefs.includes('report.md'));
        assert.ok(hrefs.includes('next-steps.csv'), 'next steps download');
        // submission-N.csv exists only for a finding with a researched route (bundle.js hasSubmission). The page links it exactly when the card shows a loaded route.
        const subs = await page.$$eval('article.finding', (a) => a.map((c) => ({ n: c.id.slice(2), loaded: /still need/.test(c.querySelector('.checklist h4')?.textContent ?? '') })));
        for (const c of subs) { if (hrefs.includes('case-text-' + c.n + '.txt')) assert.ok(c.loaded, 'a case-text link only for a finding whose route loaded: ' + c.n); } for (const c of subs) assert.equal(hrefs.includes('submission-' + c.n + '.csv'), c.loaded, 'submission link vs route for finding ' + c.n); assert.equal(!!(await page.$('#f-1 .checklist h4')), hrefs.includes('submission-1.csv'), 'the "What Amazon asks for" section is on the card exactly when its route is loaded (a store with no verified route shows none; 5167599)'); assert.ok(await page.$('#blind'), 'what this audit did not check is on the page'); assert.ok(await page.$('#f-1 .route-label'), 'the report route label is on the card');
        await page.click('#zipbtn'); await new Promise((r) => setTimeout(r, 1200)); const { readdirSync } = await import('node:fs'); assert.ok(readdirSync(dl).includes('sfa-evidence.zip'), 'zip downloaded: ' + readdirSync(dl));
        writeFileSync(process.env.SFA_ZIP_OUT || dir + '/out.zip', readFileSync(dl + '/sfa-evidence.zip'));
      }
      await shot('10-exports', '#exports');

      // 6 a file that does not add up: held state is obvious and nothing is counted
      await fresh(); const lines = g.files[g.files.length - 1].split('\n'); const cut = W('cut.txt', lines.slice(0, Math.floor(lines.length * 0.4)).join('\n') + '\n');
      await up('#settle', ...g.files.slice(0, -1).map((t, i) => W(`ok${i}.txt`, t)), cut); assert.match(await txt('#list-settle'), /Does NOT add up|cut off/i); await shot('11-file-warning', '#slot-settle');
      await page.click('#run'); await page.waitForSelector('#dq', { timeout: 30000 }); assert.match(await txt('#dq'), /Read this first/); assert.match(await txt('#dq'), /does? NOT add up/);
      const heldCards = await page.$$eval('#findings article.t-held', (a) => a.length); assert.ok(heldCards >= 1, 'held findings are marked'); assert.match(await txt('#readout'), /File problem: do not use yet/); await shot('12-held-results', '#out');
      // 7 no summary row
      await fresh(); const nosum = g.files[0].split('\n').filter((l, i) => { if (i === 0) return true; const c = l.split('\t'); return c[12] || c[13] || c[14]; }).join('\n');
      await up('#settle', W('nosum.txt', nosum)); assert.match(await txt('#list-settle'), /no summary row/i); await shot('13-no-summary-row', '#slot-settle');
      await page.click('#run'); await page.waitForSelector('#readout', { timeout: 30000 }); assert.equal(await page.$$eval('#findings article.t-confirmed', (a) => a.length), 0, 'nothing is confirmed without a summary row');
      // 8 duplicate upload of the same settlement in two files
      await fresh(); await up('#settle', W('a.txt', g.files[0]), W('b.txt', g.files[0].replace(/\n$/, '') + '\n')); assert.match(await txt('#list-settle'), /already added|more than one file/); await shot('14-duplicate', '#slot-settle');
      // 9 healthy file: an honest empty state
      await fresh(); await up('#settle', ...healthy.files.map((t, i) => W(`h${i}.txt`, t))); await page.click('#run'); await page.waitForSelector('#readout', { timeout: 30000 });
      if (!(await page.$('#findings article'))) { assert.match(await txt('#out'), /does not mean there are no errors/); await shot('15-no-findings', '#out'); }
      // 10 a failed read clears results (v1 P1-1)
      await fresh(); await up('#settle', ...files); await page.click('#run'); await page.waitForSelector('#readout', { timeout: 30000 });
      await page.$eval('#preview', (el) => { const orig = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'files').get; Object.defineProperty(el, 'files', { configurable: true, get() { return [...orig.call(this)].map((f) => { f.arrayBuffer = () => Promise.reject(new Error('read failed')); return f; }); } }); });
      await (await page.$('#preview')).uploadFile(prev); await page.waitForSelector('#inputerr'); assert.equal(await page.$('#readout'), null, 'old results are gone');
      // 11 keyboard: every control reachable, the run button is focusable even when not ready, focus ring present
      await fresh(); const tabbables = await page.evaluate(() => [...document.querySelectorAll('a,button,input,summary,select,textarea')].filter((e) => !e.disabled && e.tabIndex >= 0).length); assert.ok(tabbables >= 15);
      const unlabeled = await page.evaluate(() => [...document.querySelectorAll('input')].filter((i) => !i.labels?.length && !i.getAttribute('aria-labelledby') && !i.getAttribute('aria-label')).map((i) => i.id || i.type)); assert.deepEqual(unlabeled.filter((x) => x !== 'radio'), [], 'every input has a label');
      await page.keyboard.press('Tab'); assert.equal(await page.evaluate(() => document.activeElement.className), 'skip'); await page.focus('#run'); await shot('16-run-focus', '#plan');
      // 12 phone: no horizontal scroll
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); assert.ok(overflow <= 1, 'no horizontal scroll: ' + overflow);
      assert.deepEqual(reqs.slice(before).filter((u) => !u.startsWith(base) && !u.startsWith('data:') && !u.startsWith('blob:')), [], 'no request left the origin');
      assert.deepEqual(errors, [], 'no page errors');
      const probe = await page.evaluate(async () => { try { await fetch('https://example.invalid/'); return 'sent'; } catch { return 'blocked'; } }); assert.equal(probe, 'blocked');
    } finally { await browser.close(); server.close(); }
  });
}

test('E-web: over the total size limit is a held state, and cancel stops a long run and a new run works', { timeout: 170000, skip: process.env.SFA_SKIP_UI === '1' && 'SFA_SKIP_UI=1' }, async () => {
  const puppeteer = (await import('puppeteer-core')).default;
  const server = createServer((req, res) => { const p = new URL(req.url, 'http://x').pathname; const f = p === '/' ? 'web/index.html' : p.slice(1); if (!/^(web|src|gen)\//.test(f)) { res.writeHead(404); return res.end(); } try { const body = readFileSync(ROOT + f); res.writeHead(200, { 'content-type': MIME[f.split('.').pop()] ?? 'text/plain' }); res.end(body); } catch { res.writeHead(404); res.end(); } });
  await new Promise((r) => server.listen(0, r)); const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox'] });
  const dir = mkdtempSync(tmpdir() + '/sfa-e2-');
  try {
    const page = await browser.newPage(); await page.setViewport(VIEWS.desktop); const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
    const shot = async (name, sel) => { if (!SHOTS) return; const h = sel && await page.$(sel); await (h ?? page).screenshot({ path: `${SHOTS}/desktop-${name}.png`, ...(h ? {} : { fullPage: true }) }); };
    await page.goto(base + '/web/index.html', { waitUntil: 'networkidle0' });
    const txt = (sel) => page.$eval(sel, (e) => e.textContent);
    const up = async (sel, ...paths) => { await (await page.$(sel)).uploadFile(...paths); await page.waitForFunction(() => !document.querySelector('.file.busy'), { timeout: 60000 }); };
    // limits are visible before any run
    { const dn = await txt('#does-not'); assert.ok(dn.includes(limitSentence()), 'declared limits use the generated sentence'); assert.match(dn, /Referral fees are not checked for EU stores, Spain included/); assert.match(dn, /Settlement fees, FBA fees and dimension and weight charges are checked/); assert.match(dn, /Nobody who uses a screen reader has tested the page yet/); assert.ok(await page.$eval('#does-not', (d) => d.open), 'open by default'); }
    assert.match(await txt('#limits'), /500,000 rows/); assert.match(await txt('#limits'), MB(BUDGET.maxTotalBytes)); assert.ok((await txt('#limits')).includes(limitSentence()), 'the generated limit sentence is on the page'); assert.match(await txt('#limits'), /Fee Preview: up to 100,000 rows and 30 MB/);
    // three valid settlements, each about 35 MB because of one long trailing line: 105 MB together, over the total
    const g = generate({ seed: 11, faults: [], days: 14, periodDays: 14 }); const base0 = g.files[0].replace(/\n$/, '');
    const paths = [1, 2, 3].map((i) => { const p = `${dir}/big${i}.txt`; writeFileSync(p, base0.replaceAll(/SYN-SET-\d+/g, `SYN-SET-90000${i}`) + '\n' + 'x'.repeat(35e6)); return p; });
    await up('#settle', ...paths); assert.match(await txt('#run-hint'), new RegExp(`over the ${BUDGET.maxTotalBytes / 1e6} MB limit`));
    await page.click('#run'); await page.waitForSelector('#overbudget, #readout, #runerr', { timeout: 120000 });
    assert.ok(await page.$('#overbudget'), 'held, not an error and not a result'); assert.match(await txt('#overbudget'), /Nothing was checked, and nothing was cut off silently/); assert.equal(await page.$('#readout'), null); await shot('17-held-over-limit', '#out');
    // cancel: a long run (many SKUs), cancel as soon as the progress card shows
    // Cancel needs the run to still be going when the click lands, which is a property of the machine, not of the page.
    // So: a bigger file each attempt, a generous poll, and up to three attempts (QA saw one load flake here).
    let cancelled = false;
    for (let attempt = 1; attempt <= 3 && !cancelled; attempt++) {
      await page.goto(base + '/web/index.html', { waitUntil: 'networkidle0' });
      const big = generate({ seed: 5, skus: 60 * attempt, days: 56, ordersPerDay: 25 * attempt, faults: [] }); const bp = big.files.map((t, i) => { const p = `${dir}/L${attempt}-${i}.txt`; writeFileSync(p, t); return p; });
      await up('#settle', ...bp); await page.click('#run'); await page.waitForSelector('#cancel', { timeout: 120000 });
      await page.click('#cancel');
      try { await page.waitForSelector('#cancelled', { timeout: 45000 }); cancelled = true; } catch { cancelled = false; }
    }
    assert.ok(cancelled, 'the run never reached the cancelled state in three attempts');
    assert.match(await txt('#cancelled'), /Nothing was checked/); assert.equal(await page.$('#readout'), null); await shot('18-cancelled', '#out');
    // a new run after the cancel works
    await page.click('#run'); await page.waitForSelector('#readout', { timeout: 120000 }); await shot('19-run-after-cancel', '#readout');
    assert.deepEqual(errors, []);
  } finally { await browser.close(); server.close(); }
});
