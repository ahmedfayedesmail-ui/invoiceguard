// Keyboard and screen-reader structure, tested in real Chrome with real key presses and the browser's accessibility tree.
// Not a substitute for a human with a screen reader: it proves reachability, order, names and that state is never colour alone.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
const CHROME = process.env.CHROME_BIN || '/usr/bin/google-chrome';
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const FX = fileURLToPath(new URL('./fixtures/', import.meta.url));

test('keyboard and accessibility tree: focus order, expandable cards, named controls, state in words', { timeout: 120000, skip: process.env.SFA_SKIP_UI === '1' && 'SFA_SKIP_UI=1' }, async () => {
  const puppeteer = (await import('puppeteer-core')).default;
  const server = createServer((req, res) => { const p = new URL(req.url, 'http://x').pathname; const f = p === '/' ? 'web/index.html' : p.slice(1); if (!/^(web|src|gen)\//.test(f)) { res.writeHead(404); return res.end(); } try { res.writeHead(200, { 'content-type': f.endsWith('.html') ? 'text/html' : 'text/javascript' }); res.end(readFileSync(ROOT + f)); } catch { res.writeHead(404); res.end(); } });
  await new Promise((r) => server.listen(0, r)); const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage(); await page.setViewport({ width: 1280, height: 900 }); await page.goto(base + '/web/index.html', { waitUntil: 'networkidle0' });
    const active = () => page.evaluate(() => { const a = document.activeElement; return a ? { tag: a.tagName, id: a.id, text: (a.getAttribute('aria-label') || a.textContent || '').trim().slice(0, 60), type: a.type || '' } : null; });
    // 1 landing: tabbing reaches the four file boxes in document order, then the run button
    const seen = []; for (let i = 0; i < 40; i++) { await page.keyboard.press('Tab'); const a = await active(); seen.push(a); if (a?.id === 'run') break; }
    const ids = seen.map((a) => a?.id); for (const id of ['settle', 'preview', 'run']) assert.ok(ids.includes(id), `Tab reaches #${id}: ${ids.join(',')}`);
    assert.ok(ids.indexOf('settle') < ids.indexOf('preview') && ids.indexOf('preview') < ids.indexOf('run'), 'focus order follows reading order: ' + ids.join(','));
    // every interactive element has an accessible name
    const unnamed = await page.evaluate(() => [...document.querySelectorAll('button, input, a[href], select, summary, textarea')].filter((e) => !(e.getAttribute('aria-label') || e.getAttribute('aria-labelledby') || (e.labels && e.labels.length) || e.textContent.trim() || e.title)).map((e) => e.outerHTML.slice(0, 80)));
    assert.deepEqual(unnamed, [], 'unnamed controls');
    // run it
    await (await page.$('#settle')).uploadFile(FX + 'submit-states-settlement.txt'); await page.waitForSelector('#list-settle li'); await page.waitForFunction(() => !document.querySelector('.file.busy'), { timeout: 30000 });
    await page.focus('#run'); await page.keyboard.press('Enter'); await page.waitForSelector('#results-title', { timeout: 60000 });
    assert.equal((await active())?.id, 'results-title', 'focus moves to the results heading when the check finishes');
    // 2 state is stated in words, never colour alone
    const badges = await page.$$eval('#out .badge', (bs) => bs.map((b) => b.textContent.trim())); assert.ok(badges.length >= 6 && badges.every((t) => /[A-Za-z]{4}/.test(t)), 'every badge carries words: ' + badges.join(' | '));
    const tiles = await page.$$eval('#out .tile', (ts) => ts.map((t) => ({ label: t.getAttribute('aria-label'), role: t.getAttribute('role') }))); assert.equal(tiles.length, 1, 'this fixture is a store with no verified route: only the needs-review group is present, and with nothing claimable there is no claim-route tile: ' + JSON.stringify(tiles)); assert.ok( tiles.every((t) => t.label && t.role === 'group'));
    // 3 a finding card opens and closes from the keyboard, and the checklist and rows table are reachable
    await page.focus('#f-1 details:not(.checklist-wrap) summary'); await page.keyboard.press('Enter'); await page.waitForSelector('#f-1 table');
    assert.ok(await page.$eval('#f-1 details:not(.checklist-wrap)', (d) => d.open), 'Enter opens the details'); await page.keyboard.press('Space');
    assert.ok(!(await page.$eval('#f-1 details:not(.checklist-wrap)', (d) => d.open)), 'Space closes it');
    await page.keyboard.press('Enter'); await page.waitForSelector('#f-1 table');
    const th = await page.$$eval('#f-1 table th', (hs) => hs.map((h) => h.getAttribute('scope'))); assert.ok(th.length && th.every((s) => s === 'col'), 'table headers are column headers');
    // 4 sorting and filtering are real controls with names, and the downloads are links a keyboard can reach
    const focusables = await page.$$eval('#out a[download], #out button', (es) => es.map((e) => ({ tag: e.tagName, tabindex: e.tabIndex }))); assert.ok(focusables.length >= 3 && focusables.every((f) => f.tabindex >= 0), 'downloads and buttons are keyboard reachable');
    const reachedDownload = await (async () => { for (let i = 0; i < 200; i++) { await page.keyboard.press('Tab'); const a = await page.evaluate(() => document.activeElement?.getAttribute?.('download') ?? ''); if (a) return a; } return ''; })();
    assert.ok(reachedDownload, 'Tab reaches a download link');
    // 5 live region announces the outcome
    assert.match(await page.$eval('[aria-live]', (e) => e.textContent) + (await page.$$eval('[role=status], [aria-live]', (es) => es.map((e) => e.textContent).join(' '))), /Check finished|finding/i, 'the outcome is announced in a live region');
    // 6 visible focus: the focused element has an outline or ring
    const ring = await page.evaluate(() => { const e = document.querySelector('#zipbtn, #out a[download]'); e?.focus(); const c = getComputedStyle(document.activeElement); return { w: c.outlineWidth, s: c.outlineStyle, sh: c.boxShadow }; });
    assert.ok(ring.s !== 'none' || ring.sh !== 'none', 'focus ring is visible: ' + JSON.stringify(ring));
  } finally { await browser.close(); server.close(); }
});
