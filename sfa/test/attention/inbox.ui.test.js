// Drives the Attention Inbox demo page in headless Chrome at 1280px and 390px. SYNTHETIC data only.
// Pain records answered by this screen: R1#2 (one list across clients and periods), R2#7 narrowed (recurrence), R3#1 and R3#2 (state, reason,
// notes per item), R4#1 (each session during close, an inference). Needs puppeteer-core and Chrome (CHROME_BIN or /usr/bin/google-chrome).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync } from 'node:fs';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const CHROME = process.env.CHROME_BIN || '/usr/bin/google-chrome';
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const skip = process.env.SFA_SKIP_UI === '1' && 'SFA_SKIP_UI=1';
const SHOTS = process.env.SFA_SHOTS || '';
const FILES = ['attention.html', 'attention-view.js', 'attention-screen.js', 'attention-page.js', 'attention-demo.js', 'attention-workspace.js'];

test('static: the inbox files contain no forbidden claim string, no storage or network primitive, no urgency styling', () => {
  const forbidden = JSON.parse(readFileSync(ROOT + '../docs/product/forbidden-claims.json', 'utf8')).rules.filter((r) => r.match === 'substring').flatMap((r) => r.strings.map((s) => s.toLowerCase()));
  for (const n of FILES) {
    const t = readFileSync(ROOT + 'web/office/' + n, 'utf8'); const bad = [];
    t.split('\n').forEach((l, i) => { if (/innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(|new Function|localStorage|sessionStorage|indexedDB|fetch\(|XMLHttpRequest|WebSocket|sendBeacon|serviceWorker/.test(l)) bad.push(`${n}:${i + 1}`); });
    for (const f of forbidden) if (t.toLowerCase().includes(f)) bad.push(`${n}: forbidden "${f}"`);
    if (/overdue|countdown|blink|animation|@keyframes|Notification\b|setInterval/i.test(t)) bad.push(n + ': urgency or nag primitive');
    assert.deepEqual(bad, [], n);
  }
});

async function boot(width) {
  const puppeteer = (await import('puppeteer-core')).default;
  const server = createServer((req, res) => { const f = new URL(req.url, 'http://x').pathname.slice(1); if (!/^(web|src)\//.test(f)) { res.writeHead(404); return res.end(); } try { const b = readFileSync(ROOT + f); res.writeHead(200, { 'content-type': f.endsWith('.html') ? 'text/html' : f.endsWith('.js') ? 'text/javascript' : 'application/octet-stream' }); res.end(b); } catch { res.writeHead(404); res.end(); } });
  await new Promise((r) => server.listen(0, r)); const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox'] });
  const page = await browser.newPage(); await page.setViewport({ width, height: width < 600 ? 800 : 900 });
  const errors = [], reqs = []; page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); }); page.on('pageerror', (e) => errors.push(String(e))); page.on('request', (r) => reqs.push(r.url())); page.on('dialog', (d) => d.accept());
  await page.goto(base + '/web/office/attention.html', { waitUntil: 'networkidle0' }); await page.waitForSelector('#a-needs li');
  return { page, errors, reqs, base, close: async () => { await browser.close(); server.close(); } };
}
const fill = async (page, sel, v) => { await page.$eval(sel, (e) => { e.value = ''; }); await page.type(sel, v); };
const okSave = async (page) => { await page.click('#a-save'); await page.waitForSelector('#a-form', { hidden: true }); };
const center = (page, sel) => page.$eval(sel, (e) => e.scrollIntoView({ block: 'center' }));
const cards = (page, sel = '#a-needs') => page.$$eval(sel + ' > li', (ls) => ls.map((l) => ({ key: l.dataset.key, text: l.innerText, evidence: l.dataset.evidence, confidence: l.dataset.confidence })));
const shot = async (page, name) => { if (SHOTS) { mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: join(SHOTS, name), fullPage: true }); } };

for (const width of [1280, 390]) test(`Inbox page at ${width}px: value without a click, strength order, split counts, per-currency amounts, no overflow`, { timeout: 120000, skip }, async () => {
  const b = await boot(width); const { page } = b;
  try {
    const list = await cards(page);
    assert.ok(list.length >= 8, 'the demo fills the inbox');
    // value at zero clicks: the first card shows finding, client, period, amount, confidence and next step
    const t0 = list[0].text; for (const re of [/C-\d{3}/, /20\d\d-\d\d/, /[Cc]onfidence/, /Next step/]) assert.match(t0, re);
    // order: evidence classes never go backwards; within confirmed, higher confidence first even when the amount is smaller
    const RANK = { confirmed: 0, needs_review: 1, not_checked: 2, estimate: 3 }; const CONF = { high: 0, medium: 1, low: 2, unknown: 3 };
    for (let i = 1; i < list.length; i++) { const a = list[i - 1], c = list[i]; assert.ok(RANK[a.evidence] <= RANK[c.evidence], 'evidence order'); if (a.evidence === c.evidence) assert.ok(CONF[a.confidence] <= CONF[c.confidence], 'confidence order'); }
    // the summary keeps confirmed and needs review apart, amounts per currency, no combined figure
    const sum = await page.$eval('#a-summary', (e) => e.innerText);
    assert.match(sum, /Confirmed \d+/); assert.match(sum, /Needs review \d+/); assert.match(sum, /EUR/); assert.match(sum, /GBP/);
    assert.ok(!/\btotal\b.*(all|every) currenc/i.test(sum) && !/overall|grand total/i.test(sum));
    const est = await page.$$eval('#a-needs li[data-evidence="estimate"] .a-amount', (e) => e.map((x) => x.textContent)); assert.ok(est.length >= 1 && est.every((t) => t.includes('*')), 'estimates carry *');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'no horizontal scroll at ' + width);
    await shot(page, `after-inbox-${width}.png`);
    // RV2: the footer never overlays content (it is not sticky/fixed) and the first card's title is not covered at any scroll position
    assert.equal(await page.$eval('footer', (e) => getComputedStyle(e).position), 'static', 'footer is not sticky');
    await page.evaluate(() => scrollTo(0, 0));
    const covered = await page.evaluate(() => { const t = document.querySelector('#a-needs li .a-title').getBoundingClientRect(); const f = document.querySelector('footer').getBoundingClientRect(); return t.bottom > f.top && t.top < f.bottom; });
    assert.equal(covered, false, 'footer does not cover the first card title');
    // RV2: short, plain summary: no jargon, and at 390 the first card starts within the first screen
    // UX1 D2: action affordance is discoverable; D4 summary headline does not duplicate the section heading
    if (width === 390) assert.equal(await page.$eval('#a-head', (e) => e.textContent), 'Items that need a person');
    assert.equal(await page.$eval('#a-needs-hint', (e) => e.textContent), 'Open an item to act on it.');
    // UX1 D3: interactive controls at 390 are at least 44px high
    if (width === 390) assert.deepEqual(await page.$$eval('.a-btn, #a-needs input[type=checkbox], .a-f select', (els) => els.filter((e) => e.getClientRects().length).map((e) => Math.round(e.getBoundingClientRect().height)).filter((h) => h < 44)), []);
    // UX1 D5: at 390 the title uses most of the card width and the amount is stacked rather than squeezing it
    if (width === 390) {
      const g = await page.$eval('#a-needs li .a-top', (e) => { const title = e.querySelector('.a-title').getBoundingClientRect(), amount = e.querySelector('.a-amount').getBoundingClientRect(), card = e.getBoundingClientRect(); return { amountAbove: amount.bottom <= title.top + 2, amountBelow: amount.top >= title.bottom - 2, titleRatio: title.width / card.width }; });
      assert.ok(g.amountAbove || g.amountBelow, 'amount is stacked with the title, not beside it'); assert.ok(g.titleRatio >= .75);
    }
    assert.ok(!/counted apart/i.test(sum)); assert.match(sum, /not added to any amount/i);
    const top1 = await page.$eval('#a-needs li', (e) => e.getBoundingClientRect().top); assert.ok(top1 < (width === 390 ? 760 : 560), 'first card starts in the first screen');
    assert.deepEqual(b.errors, []); assert.ok(b.reqs.every((u) => u.startsWith(b.base) || u.startsWith('data:')), 'no off-origin request');
    const text = await page.evaluate(() => document.body.innerText);
    for (const w of ['safe to post', 'checks passed', 'all clear', 'nothing wrong', 'overdue', 'urgent', 'critical']) assert.ok(!text.toLowerCase().includes(w), w);
    assert.ok(!/\b(null|undefined|NaN|\[object)\b/.test(await page.evaluate(() => document.body.textContent)), 'no stray null or undefined text');
    assert.equal(await page.$('.overdue, .countdown, [class*="urgent"]'), null);
  } finally { await b.close(); }
});

test('Inbox: ask the client in 2 clicks plus a reason, the item moves to Waiting, state and reason are kept, nothing is saved silently', { timeout: 120000, skip }, async () => {
  const b = await boot(1280); const { page } = b;
  try {
    const before = await cards(page); const first = before[0].key;
    await page.click('#a-needs li.on [data-action="ask_client"]');                                  // click 1 (first card is already selected)
    assert.equal(await page.$eval('#a-save', (e) => { const r = e.getBoundingClientRect(); return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === e; }), true, 'the Save button is not covered by the footer');
    await page.click('#a-save'); assert.match(await page.$eval('#a-form-err', (e) => e.textContent), /reason/i, 'a reason is required');
    await page.type('#a-reason', 'Sent the rows to the client'); await fill(page, '#a-by', 'Ana'); await page.type('#a-asked', '2026-12-02');
    await okSave(page);                                                                      // click 2
    const after = await cards(page); assert.equal(after.length, before.length - 1); assert.ok(!after.some((c) => c.key === first));
    const waiting = await cards(page, '#a-waiting'); assert.ok(waiting.some((c) => c.key === first && /Asked on 2026-12-02/.test(c.text) && /Sent the rows/.test(c.text)));
    assert.match(await page.$eval('#a-saved', (e) => e.textContent), /NOT SAVED/);
    // a note keeps the item where it is
    await page.click('#a-waiting li[data-key="' + first + '"]'); await page.click('#a-waiting li.on [data-action="note"]'); await page.type('#a-reason', 'Client is away until the 10th'); await fill(page, '#a-by', 'Ana'); await okSave(page);
    assert.ok((await cards(page, '#a-waiting')).some((c) => c.key === first && /away until the 10th/.test(c.text)));
    assert.deepEqual(b.errors, []);
  } finally { await b.close(); }
});

test('Inbox: accept as is needs a reason and closes the item; a recurrence comes back with the earlier reason; keyboard j/k', { timeout: 120000, skip }, async () => {
  const b = await boot(1280); const { page } = b;
  try {
    const reopened = (await cards(page)).filter((c) => /Came back/.test(c.text)); assert.ok(reopened.length >= 1, 'the demo has a recurrence'); assert.match(reopened[0].text, /Earlier/);
    const k0 = (await cards(page))[0].key; await page.focus('#a-needs li.on'); await page.keyboard.press('j'); const sel1 = await page.$eval('#a-needs li.on', (e) => e.dataset.key); assert.notEqual(sel1, k0); await page.keyboard.press('k'); assert.equal(await page.$eval('#a-needs li.on', (e) => e.dataset.key), k0);
    await page.click('#a-needs li.on [data-action="accept_as_is"]'); await page.click('#a-save'); assert.match(await page.$eval('#a-form-err', (e) => e.textContent), /reason/i);
    await page.type('#a-reason', 'Known fee, client agreed'); await fill(page, '#a-by', 'Ana'); await okSave(page);
    const closed = await page.$$eval('#a-closed li', (ls) => ls.map((l) => ({ key: l.dataset.key, text: l.textContent }))); assert.ok(closed.some((c) => c.key === k0 && /Known fee, client agreed/.test(c.text)));
  } finally { await b.close(); }
});

test('Inbox: bulk ask-client on two selected items; the rest stay', { timeout: 120000, skip }, async () => {
  const b = await boot(1280); const { page } = b;
  try {
    const before = await cards(page); const [k1, k2] = [before[1].key, before[2].key];
    for (const k of [k1, k2]) { const s = `#a-needs li[data-key="${k}"] input[type=checkbox]`; await center(page, s); await page.click(s); }
    assert.match(await page.$eval('#a-bulk', (e) => e.innerText), /2 selected/);
    await page.click('#a-bulk-ask'); await page.type('#a-reason', 'Asked for the credit notes'); await fill(page, '#a-by', 'Ana'); await okSave(page);
    const w = (await cards(page, '#a-waiting')).map((c) => c.key); assert.ok(w.includes(k1) && w.includes(k2)); assert.equal((await cards(page)).length, before.length - 2);
  } finally { await b.close(); }
});

test('Inbox: status file round trip through the page, a damaged file is refused and changes nothing', { timeout: 120000, skip }, async () => {
  const b = await boot(1280); const { page } = b;
  try {
    const first = (await cards(page))[0].key;
    await page.click('#a-needs li.on [data-action="resolve"]'); await page.type('#a-reason', 'Client sent the credit note'); await fill(page, '#a-by', 'Ana'); await okSave(page);
    const text = await page.evaluate(() => window.__sfaInbox.exportText()); const dir = mkdtempSync(join(tmpdir(), 'inbox-')); const good = join(dir, 'status.json'); writeFileSync(good, text);
    const bad = join(dir, 'bad.json'); writeFileSync(bad, text.replace('Client sent the credit note', 'Edited reason'));
    await page.reload({ waitUntil: 'networkidle0' }); await page.waitForSelector('#a-needs li');
    assert.ok((await cards(page)).some((c) => c.key === first), 'a fresh page starts from the demo state');
    const input = await page.$('#a-import'); await input.uploadFile(bad); await page.waitForFunction(() => /refused/i.test(document.getElementById('a-status').textContent));
    assert.ok((await cards(page)).some((c) => c.key === first), 'a refused file changes nothing');
    await input.uploadFile(good); await page.waitForFunction(() => /imported/i.test(document.getElementById('a-status').textContent));
    assert.ok(!(await cards(page)).some((c) => c.key === first), 'the imported decision is back'); assert.ok((await page.$$eval('#a-closed li', (ls) => ls.map((l) => l.dataset.key))).includes(first));
  } finally { await b.close(); }
});

test('Inbox: "nothing needs you" is a plain result; "nothing checked yet" is a different one', { timeout: 120000, skip }, async () => {
  const b = await boot(1280); const { page } = b;
  try {
    await page.evaluate(() => window.__sfaInbox.reset({ items: [], coverage: [{ clientId: 'C-1', clientLabel: 'One', periodId: '2026-10', periodLabel: '2026-10', settlementsChecked: 3, nothingFound: 3, notRead: 0 }] }));
    const t = await page.$eval('#a-summary', (e) => e.innerText); assert.match(t, /Nothing needs you right now/); assert.match(t, /3 settlements/);
    assert.equal(await page.$('#a-summary .a-alert'), null, 'no alert styling on a normal result'); assert.match(await page.$eval('#a-clean', (e) => e.innerText), /nothing found/i);
    await page.evaluate(() => window.__sfaInbox.reset({ items: [], coverage: [] }));
    const t2 = await page.$eval('#a-summary', (e) => e.innerText); assert.match(t2, /Nothing has been checked yet/); assert.ok(!/Nothing needs you/.test(t2));
  } finally { await b.close(); }
});
