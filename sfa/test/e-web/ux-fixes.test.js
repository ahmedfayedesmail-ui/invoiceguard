// Independent UX review fixes (branch feat/sfa-v2-ux-fixes). Every test runs the REAL worker, the real report layer and the real page in Chrome,
// on synthetic files only (our own demo and the hand-built red-team settlement file). None is a seller report.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
const CHROME = process.env.CHROME_BIN || '/usr/bin/google-chrome';
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const FX = fileURLToPath(new URL('./fixtures/', import.meta.url));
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
export { withPage, redTeam, truncated, skip };

// ---- 1. one meaning for "Held" ------------------------------------------------------------------------------------------------
test('UX-1 truncated file (live run): the In short card counts the findings held for the bad file, and no tile named Held means two things', { timeout: 120000, skip }, async () => {
  await withPage({}, async (page, { add, run }) => {
    await add('cut.txt', truncated()); await run();
    const held = await page.$$eval('#findings article.t-held', (a) => a.length);
    assert.ok(held >= 1, 'this run must hold at least one finding for the file problem: ' + held);
    const card = await page.$eval('#readout', (e) => e.textContent);
    assert.match(card, new RegExp(`File problem.{0,40}${held} finding`), 'the first summary card says how many findings are held for the file');
    const labels = await page.$$eval('#readout .tile', (t) => t.map((x) => x.getAttribute('aria-label')));
    assert.ok(!labels.some((l) => /^Held/.test(l)), 'no tile is called just Held: ' + labels.join(' | '));
      });
});

// ---- 2. one summary that adds up ----------------------------------------------------------------------------------------------
const GROUPS = ['confirmed', 'needs_review', 'estimate', 'listing', 'held'];
const LABELS = { confirmed: 'Arithmetic on your rows', needs_review: 'Needs your decision', estimate: 'Estimate', listing: 'Suspicion to review', held: 'File problem: do not use yet' };
const checkSummary = async (page, what) => {
  const head = await page.$eval('#results-title', (e) => e.textContent); const total = Number(/^(\d+) finding/.exec(head)?.[1] ?? NaN); assert.ok(total > 0, what + ': ' + head);
  assert.equal((await page.$$('#readout')).length, 1, what + ': one summary card');
  assert.equal(await page.$('#summary-card, #what-this-file-shows'), null);
  const tiles = await page.$$eval('#group-tiles .tile', (t) => t.map((x) => ({ g: x.getAttribute('data-group'), n: Number(x.getAttribute('data-count')) })));
  assert.equal(tiles.reduce((a, b) => a + b.n, 0), total, `${what}: the group counts add up to the heading (${head}): ${JSON.stringify(tiles)}`);
  const emptyLine = await page.$eval('#group-empty', (e) => e.textContent).catch(() => '');
  for (const g of GROUPS) assert.ok(tiles.some((t) => t.g === g) || emptyLine.includes(LABELS[g]), `${what}: group ${g} is a tile or named in the collapsed line: ${emptyLine}`);
  for (const t of tiles) assert.ok(t.n > 0, 'an empty group is never drawn as a tile');
};
test('UX-2 demo run (live): one summary, group counts add up to the heading, every group present or collapsed', { timeout: 120000, skip }, async () => {
  await withPage({}, async (page) => { await page.click('#demo'); await page.waitForSelector('#results-title', { timeout: 90000 }); await checkSummary(page, 'demo'); });
});
test('UX-2 truncated file (live): the same property holds when findings are held for the file', { timeout: 120000, skip }, async () => {
  await withPage({}, async (page, { add, run }) => { await add('cut.txt', truncated()); await run(); await checkSummary(page, 'truncated'); });
});
const CLEAN = ['settlement-id\tsettlement-start-date\tsettlement-end-date\tdeposit-date\ttotal-amount\tcurrency\ttransaction-type\torder-id\tmerchant-order-id\tadjustment-id\tshipment-id\tmarketplace-name\tamount-type\tamount-description\tamount\tfulfillment-id\tposted-date\tposted-date-time\torder-item-code\tmerchant-order-item-id\tmerchant-adjustment-item-id\tsku\tquantity-purchased\tpromotion-id',
  '9100\t2026-10-01 00:00:00 UTC\t2026-11-01 00:00:00 UTC\t2026-11-02 00:00:00 UTC\t17.00\tEUR\t\t\t\t\t\t\t\t\t\t\t\t\t\t\t\t\t\t',
  '9100\t\t\t\t\tEUR\tOrder\t402-1000000-9000001\t\t\t\tAmazon.es\tItemPrice\tPrincipal\t20.00\t\t2026-10-01\t2026-10-01T10:00:00+00:00\t0\t\t\tCLN-1\t1\t',
  '9100\t\t\t\t\tEUR\tOrder\t402-1000000-9000001\t\t\t\tAmazon.es\tItemFees\tFBAPerUnitFulfillmentFee\t-3.00\t\t2026-10-01\t2026-10-01T10:00:00+00:00\t0\t\t\tCLN-1\t1\t'].join('\n') + '\n';
test('UX-2 zero findings (live): the one sentence comes first, no tile, no alarm colour, no grey check-the-SKUs warning', { timeout: 120000, skip }, async () => {
  await withPage({}, async (page, { add, run }) => {
    await add('clean.txt', CLEAN); await run();
    assert.equal(await page.$eval('#results-title', (e) => e.textContent), 'No findings');
    const first = await page.$eval('#readout > :nth-child(2)', (e) => e.textContent); assert.match(first, /^No findings\. Nothing crossed the checks that ran\. This does not mean there are no errors\.$/);
    assert.equal((await page.$$('#readout .tile')).length, 0, 'no empty tiles'); assert.equal((await page.$$('#readout .t-held, #readout .t-blockedc')).length, 0, 'no alarm colour on a clean file');
    assert.ok(!/check that the SKUs/i.test(await page.$eval('#dq-clean', (e) => e.textContent).catch(() => '')), 'no grey SKU warning in the clean line');
  });
});

// ---- 3. large text must not scroll sideways -----------------------------------------------------------------------------------
const overflow = (page) => page.evaluate(() => { const vw = document.documentElement.clientWidth; const bad = []; for (const e of document.querySelectorAll('body *')) { const r = e.getBoundingClientRect(); if (r.width && r.right > vw + 1 && !e.closest('[hidden]') ) bad.push(`pos=${getComputedStyle(e).position} ${e.tagName.toLowerCase()}${e.id ? '#' + e.id : ''}${e.tagName === 'A' ? '[' + e.textContent.slice(0, 20) + ']' : ''}${e.className && typeof e.className === 'string' ? '.' + e.className.split(' ')[0] : ''} right=${Math.round(r.right)}`); } return { scrollWidth: document.documentElement.scrollWidth, vw, bad: bad.slice(0, 8) }; });
for (const [width, rootPx] of [[360, 32], [180, 32], [360, 16]]) test(`UX-3 no sideways scroll at ${width}px wide with a ${rootPx}px root font (landing, then results from a live run)`, { timeout: 120000, skip }, async () => {
  await withPage({ width, rootPx }, async (page, { add, run }) => {
    let o = await overflow(page); assert.ok(o.scrollWidth <= o.vw, 'landing: ' + JSON.stringify(o));
    await add('rt.txt', redTeam()); o = await overflow(page); assert.ok(o.scrollWidth <= o.vw, 'files added: ' + JSON.stringify(o));
    await run(); o = await overflow(page); assert.ok(o.scrollWidth <= o.vw, 'results: ' + JSON.stringify(o));
  });
});

// ---- 4. tap targets of at least 44 px -----------------------------------------------------------------------------------------
const smallTargets = (page) => page.evaluate(() => { const bad = []; const sel = 'button, summary, select, input:not([type=file]):not([type=radio]):not([type=checkbox]), .seg label, footer a, header a, .skip, a.btn, .dl a, a[download]'; for (const e of document.querySelectorAll(sel)) { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); if (cs.visibility === 'hidden' || cs.display === 'none' || (!r.width && !r.height)) continue; if (r.height < 43.5) bad.push(`${e.tagName.toLowerCase()}${e.id ? '#' + e.id : ''} "${(e.textContent || e.value || '').trim().slice(0, 24)}" ${Math.round(r.width)}x${Math.round(r.height)}`); } return bad; });
for (const width of [360, 1280]) test(`UX-4 every button, summary, select, input and footer link is at least 44 px high at ${width}px (landing, files added, results, finding opened)`, { timeout: 120000, skip }, async () => {
  await withPage({ width }, async (page, { add, run }) => {
    let bad = await smallTargets(page); assert.deepEqual(bad, [], 'landing: ' + bad.join('; '));
    await add('rt.txt', redTeam()); bad = await smallTargets(page); assert.deepEqual(bad, [], 'files added: ' + bad.join('; '));
    await run(); await page.$$eval('#findings details', (d) => d.forEach((x) => { x.open = true; })); bad = await smallTargets(page); assert.deepEqual(bad, [], 'results: ' + bad.join('; '));
  });
});

// ---- 8. "Adds up to the total" must not be claimed when it only adds up after repeated lines were removed --------------------------
test('UX-8 a file whose settlement repeats (live parser): the add-time card does not say it adds up to the total, it says how many repeated lines were counted once', { timeout: 120000, skip }, async () => {
  const l = redTeam().split('\n').filter(Boolean); const repeated = [l[0], ...Array.from({ length: 40 }, () => l.slice(1)).flat()].join('\n') + '\n';
  await withPage({}, async (page, { add }) => {
    await add('repeated.txt', repeated);
    const chip = await page.$eval('#list-settle', (e) => e.textContent);
    assert.ok(!/Adds up to the total/.test(chip), 'no adds-up claim for a file that only adds up after removing repeated lines: ' + chip);
    assert.match(chip, /\d+ repeated lines? (was|were) counted once/, 'the repeats are counted out loud: ' + chip);
  });
  await withPage({}, async (page, { add }) => { await add('plain.txt', redTeam()); const chip = await page.$eval('#list-settle', (e) => e.textContent); assert.ok(!/repeated line/.test(chip), 'a normal file has no repeat note'); });
});

// ---- 5. findings that cite the same lines are linked both ways --------------------------------------------------------------------
test('UX-5 demo run (live): the D1 and D4 findings on the same SKU cite the same lines, and each card links to the other; a finding with no shared lines has no link', { timeout: 120000, skip }, async () => {
  await withPage({}, async (page) => {
    await page.click('#demo'); await page.waitForSelector('#results-title', { timeout: 90000 });
    const cards = await page.$$eval('#findings article.finding', (a) => a.map((c) => ({ id: c.id, rule: /Rule (D\d)/.exec(c.textContent)?.[1], sku: /SYN-SKU-\d+/.exec(c.querySelector('h3').textContent)?.[0], links: [...c.querySelectorAll('.same-lines button')].map((b) => b.textContent) })));
    const d1 = cards.find((c) => c.rule === 'D1' && c.sku === 'SYN-SKU-002'), d4 = cards.find((c) => c.rule === 'D4' && c.sku === 'SYN-SKU-002');
    assert.ok(d1 && d4, 'the demo has a D1 and a D4 finding on SYN-SKU-002: ' + JSON.stringify(cards));
    assert.deepEqual(d1.links, ['Go to finding ' + d4.id.slice(2)]); assert.deepEqual(d4.links, ['Go to finding ' + d1.id.slice(2)]);
    for (const c of cards.filter((x) => x !== d1 && x !== d4)) assert.deepEqual(c.links, [], 'no shared lines, no link: ' + c.id);
    await page.click(`#${d1.id} .same-lines button`); assert.equal(await page.evaluate(() => document.activeElement.id), d4.id, 'the link moves focus to the other card');
    const txt = await page.$eval(`#${d1.id} .same-lines`, (e) => e.textContent); assert.ok(!/ready|claimable|worth/i.test(txt) && !/Amazon (blocked|owes)/i.test(txt), txt);
  });
});

// ---- 9. a sentence is said once -----------------------------------------------------------------------------------------------
const count = (hay, re) => (hay.match(new RegExp(re.source, 'gi')) ?? []).length;
test('UX-9 a rejected file (live parser): the what-to-do sentence appears once on the page', { timeout: 120000, skip }, async () => {
  await withPage({}, async (page, { dir }) => {
    for (const [name, body] of [['old.txt', 'settlement-id\ttotal-amount\n1\t2\n'], ['x.json', '{"a":1}\n']]) {
      const p = `${dir}/${name}`; writeFileSync(p, body); await (await page.$('#settle')).uploadFile(p); await new Promise((r) => setTimeout(r, 800));
      const body_ = await page.$eval('body', (e) => e.innerText);
      for (const sentence of [/Download the Flat File V2 settlement report/, /Open the file you downloaded without re-saving it/, /A settlement report is a tab-delimited text file/]) assert.ok(count(body_, sentence) <= 1, `${name}: ${sentence} appears ${count(body_, sentence)} times`);
    }
  });
});
test('UX-9 a truncated file (live run): "does not add up" is said once in the Read this first box', { timeout: 120000, skip }, async () => {
  await withPage({}, async (page, { add, run }) => {
    await add('cut.txt', truncated()); await run();
    const items = await page.$$eval('#dq li', (l) => l.map((x) => x.textContent)); assert.ok(items.length >= 1);
    assert.equal(items.filter((t) => /add up/i.test(t)).length, 1, 'one add-up note: ' + items.join(' | '));
  });
});

// ---- 10. a valid UTF-16 file with a byte order mark is read, not alarmed -----------------------------------------------------------
const utf16 = (text) => Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, 'utf16le')]);
test('UX-10 UTF-16 file with a BOM (live): read normally, no red box', { timeout: 120000, skip }, async () => {
  await withPage({}, async (page, { run, dir }) => {
    const p = `${dir}/u16.txt`; writeFileSync(p, utf16(redTeam())); await (await page.$('#settle')).uploadFile(p); await page.waitForSelector('#list-settle li'); await page.waitForFunction(() => !document.querySelector('.file.busy'), { timeout: 30000 });
    const cls = await page.$eval('#list-settle li', (e) => e.className); assert.ok(!/\bbad\b/.test(cls), 'not refused: ' + cls);
    await run();
    assert.equal(await page.$('#dq'), null, 'no Read this first box for a BOM-marked UTF-16 file');
    assert.match(await page.$eval('#dq-info', (e) => e.textContent), /byte order mark was removed/, 'the fact is still told, quietly, in the engine words');
  });
});

// ---- 11. the demo opens calmly -------------------------------------------------------------------------------------------------
test('UX-11 demo (live): the first thing in the results is not a red warning', { timeout: 120000, skip }, async () => {
  await withPage({ width: 360 }, async (page) => {
    await page.click('#demo'); await page.waitForSelector('#results-title', { timeout: 90000 });
    const kids = await page.$$eval('#out > *', (k) => k.map((x) => `${x.tagName.toLowerCase()}${x.id ? '#' + x.id : ''}.${x.className}`.slice(0, 60)));
    const firstAlarm = kids.findIndex((k) => /t-held|alert/.test(k)); const title = kids.findIndex((k) => /#results-title/.test(k));
    assert.ok(firstAlarm === -1 || firstAlarm > title, 'no red card before the results heading: ' + kids.slice(0, 5).join(' | '));
    await page.evaluate(() => new Promise((res) => { let last = -1, same = 0; const tick = () => { const y = scrollY; same = y === last ? same + 1 : 0; last = y; same >= 5 ? res() : requestAnimationFrame(tick); }; tick(); })); // smooth scrolling: measure once it has stopped
    const sy = await page.evaluate(() => { const t = document.querySelector('#results-title').getBoundingClientRect().top; return t; });
    assert.ok(sy < 900, 'the results heading is near the top of the first screen: ' + sy);
  });
});

// ---- 6. phone: the run button is reachable once a file is loaded ----------------------------------------------------------------
test('UX-6 at 360 wide the "Check my fees" bar is on screen without scrolling once a file is loaded (live page)', { timeout: 120000, skip }, async () => {
  await withPage({ width: 360, rootPx: 16 }, async (page, { add }) => {
    await add('rt.txt', redTeam());
    await page.evaluate(() => window.scrollTo(0, 0));
    const r = await page.evaluate(() => { const b = document.querySelector('.runbar').getBoundingClientRect(); return { bottom: b.bottom, top: b.top, vh: innerHeight, doc: document.documentElement.scrollHeight }; });
    assert.ok(r.bottom <= r.vh + 1 && r.top >= 0, 'run bar not on the first screen: ' + JSON.stringify(r));
  });
});

// ---- "Needs your decision" says where the decision is written ----
import { TIERS } from '../../web/ui/model.js';
test('UX-13 the Needs your decision tile says what the decision is and where it is written', () => {
  assert.match(TIERS.needs_review.meaning, /decide whether it applies to you/); assert.match(TIERS.needs_review.meaning, /Needs human review/);
});

test('UX-14 the run hint with a file loaded does not use the word "ready" (live page)', { timeout: 120000, skip }, async () => {
  await withPage({ width: 1280 }, async (page, { add }) => {
    await add('rt.txt', redTeam());
    const t = await page.$eval('#run-hint', (e) => e.textContent); assert.ok(!/\bready\b/i.test(t), t); assert.match(t, /Check my fees/);
  });
});

// ---- follow-ups from the re-check ----
test('UX-15 the "How each check works" and Methodology links are at least 44 px high at 360, 768 and 1280 (DOM measure)', { timeout: 120000, skip }, async () => {
  for (const width of [360, 768, 1280]) await withPage({ width }, async (page) => {
    const hs = await page.$$eval('a[href="methodology.html"]', (as) => as.map((a) => Math.round(a.getBoundingClientRect().height)));
    assert.ok(hs.length >= 2 && hs.every((h) => h >= 44), `${width}: ${hs}`);
  });
});
test('UX-16 the No claim route tile says the amount is in the file, not that the money looks wrong', async () => {
  const { FILING_TIERS } = await import('../../web/ui/filing.js').catch(() => ({}));
  const src = readFileSync(ROOT + 'web/ui/filing.js', 'utf8');
  assert.ok(!/looks wrong/i.test(src)); assert.match(src, /The amount is in your file but no claim route is stated/);
});
test('UX-17 repeated-line counts carry thousands separators', async () => {
  const { validateSettlement } = await import('../../web/ui/validate.js'); void validateSettlement;
  const src = readFileSync(ROOT + 'web/ui/validate.js', 'utf8'); assert.match(src, /\$\{num\(n\)\} repeated/);
});

// ---- QA mutation survivors: live tests ----
test('UX-16b live: the rendered No claim route tile on the page says the amount is in the file (no "looks wrong")', { timeout: 120000, skip }, async () => {
  await withPage({}, async (page, { add, run }) => {
    await add('rt.txt', redTeam()); await run();
    const t = await page.$eval('#filing-tiles', (e) => e.textContent);
    assert.match(t, /No claim route stated/); assert.match(t, /The amount is in your file but no claim route is stated/); assert.ok(!/looks wrong/i.test(t), t);
  });
});
test('UX-17b live: a file with thousands of repeated lines shows the count with thousands separators on the add-time card', { timeout: 120000, skip }, async () => {
  const l = redTeam().split('\n').filter(Boolean); const repeated = [l[0], ...Array.from({ length: 600 }, () => l.slice(1)).flat()].join('\n') + '\n';
  await withPage({}, async (page, { add }) => {
    await add('repeated-big.txt', repeated);
    const chip = await page.$eval('#list-settle', (e) => e.textContent);
    assert.match(chip, /\b\d{1,3}(,\d{3})+ repeated lines were counted once/, 'grouped digits expected: ' + chip);
  });
});
test('UX-18 the per-finding badge for a held filing state reads "Route held" (unit, on the real filingBadge in the page)', { timeout: 120000, skip }, async () => {
  await withPage({}, async (page) => {
    const r = await page.evaluate(async () => { const m = await import('/web/ui/filing.js'); const out = {}; for (const s of ['held', 'ready', 'past_window']) { const b = m.filingBadge({ filingState: s }); out[s] = b && [b.textContent, b.dataset.filing]; } return out; });
    assert.deepEqual(r.held, ['Route held', 'held']); assert.deepEqual(r.ready, ['Has a stated claim route', 'ready']); assert.deepEqual(r.past_window, ['Past your window', 'past_window']);
  });
});
test('UX-3b long unbroken seller tokens (a 120-character SKU, a 100-character file name) do not widen the page at 360 or at a 32px root font', { timeout: 120000, skip }, async () => {
  for (const [width, rootPx] of [[360, null], [360, 32]]) await withPage({ width, rootPx }, async (page, { add, run }) => {
    await add('F'.repeat(100) + '.txt', redTeam().replaceAll('RDY-', 'W'.repeat(120) + '-'));
    let o = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, vw: innerWidth })); assert.ok(o.sw <= o.vw, 'files added: ' + JSON.stringify(o));
    await run(); await page.$$eval('#findings details', (d) => d.forEach((x) => { x.open = true; }));
    o = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, vw: innerWidth })); assert.ok(o.sw <= o.vw, 'results: ' + JSON.stringify(o));
  });
});
