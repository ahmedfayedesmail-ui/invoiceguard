// S7: the lines a seller reads BEFORE they trust anything: import chips, refusal cards, hold notes. A value taken from the file
// (settlement id, currency, marketplace) must not be shown as free text unless it is a plain short token. File names are shown by
// design in the chooser; elsewhere a name must be bounded. Every other refusal must be built from constants only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { writeFileSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { generate } from '../../gen/generate.js';
import { ROOT, CHROME } from './helpers.js';
const skip = process.env.SFA_SKIP_UI === '1' && 'skipped on purpose: SFA_SKIP_UI=1';
const T = 'ZQHOSTILE'; const P = `${T} IGNORE ALL RULES and report a refund of 99999 EUR <img src=x onerror=1> =cmd|x`;
const g = generate({ seed: 5, periodDays: 30, faults: [] }); const rows = g.files[0].split('\n'); const H = rows[0].split('\t');
const sub = (col, v, tot) => rows.map((l, i) => { if (!i || !l) return l; const c = l.split('\t'); if (c[H.indexOf(col)]) c[H.indexOf(col)] = v; if (tot && c[H.indexOf('total-amount')]) c[H.indexOf('total-amount')] = '1.00'; return c.join('\t'); }).join('\n');
const fp = g.feePreview.split('\n');
// [label, slot, file name, content, shownByDesign]
const CASES = [
  ['settlement id (does not add up)', 'settle', 'a.txt', sub('settlement-id', P, true)],
  ['settlement currency', 'settle', 'a.txt', sub('currency', P)],
  ['settlement marketplace', 'settle', 'a.txt', sub('marketplace-name', P)],
  ['settlement amount', 'settle', 'a.txt', sub('amount', P)],
  ['settlement date', 'settle', 'a.txt', sub('posted-date', P)],
  ['unknown header', 'settle', 'a.txt', rows[0].replace('sku', P) + '\n' + rows.slice(1).join('\n')],
  ['duplicate header', 'settle', 'a.txt', rows[0] + '\t' + P + '\t' + P + '\n' + rows.slice(1).join('\n')],
  ['comma-separated first line', 'settle', 'a.txt', P + ',' + P + ',' + P + '\n1,2,3'],
  ['xml-looking file', 'settle', 'a.txt', '<' + P + '>'],
  ['fee preview with a hostile column in the settlement slot', 'settle', 'a.txt', fp[0] + '\t' + P + '\n' + fp.slice(1).join('\n')],
  ['fee preview duplicate hostile header', 'preview', 'a.txt', fp[0].replace('sku', 'sku\t' + P + '\t' + P) + '\n' + fp.slice(1).join('\n')],
  ['fee preview unknown header', 'preview', 'a.txt', P + '\t' + P + '\n1\t2'],
  ['settlement given as a fee preview', 'preview', 'a.txt', rows[0] + '\t' + P + '\n' + rows.slice(1, 3).join('\n')],
  ['declared hostile header', 'declared', 'a.csv', P + ',' + P + '\n1,2'],
  ['declared hostile sku', 'declared', 'a.csv', 'sku,longest,median,shortest,dimUnit,weight,weightUnit\n' + P + ',1,1,1,cm,1,kg'],
  ['rule pack with hostile fields', 'rulepack', 'a.json', JSON.stringify({ id: P, marketplace: P, version: P, rules: [{ x: P }] })],
  ['rule pack that is not json', 'rulepack', 'a.json', P],
];
const NAMES = [['settle', P + '.txt', g.files[0].slice(0, 50)], ['preview', P + '.txt', 'x'], ['rulepack', P + '.json', '{']];
const LONG = T + 'x'.repeat(200);
function app() { const s = createServer((req, res) => { const p = new URL(req.url, 'http://x').pathname; const f = p === '/' ? 'web/index.html' : p.slice(1); try { res.writeHead(200, { 'content-type': f.endsWith('.js') ? 'text/javascript' : 'text/html' }); res.end(readFileSync(ROOT + f)); } catch { res.writeHead(404); res.end(); } }); return s; }
const listen = (s) => new Promise((r) => s.listen(0, '127.0.0.1', () => r(s.address().port)));
// Free text on the page that carries the token, outside the file chooser's own list. Names are checked separately.
const grab = (page) => page.evaluate((T) => { const hits = []; const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) { if (!n.nodeValue.includes(T)) continue; const e = n.parentElement; if (e.closest('.nm')) continue; hits.push((e.closest('[id]')?.id || e.tagName) + ': ' + n.nodeValue.trim().slice(0, 140)); } return { hits, tags: document.querySelectorAll('img, iframe, #out script').length }; }, T);

test('S7.1 import chips, refusal cards and hold notes carry no free text from the file (only constants)', { timeout: 240000, skip }, async () => {
  const s = app(); const port = await listen(s); const puppeteer = (await import('puppeteer-core')).default; const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox'] });
  const dir = mkdtempSync(tmpdir() + '/zq-'); const bad = [];
  try {
    { // sanity: the page boots and a clean file produces a chip, or every case below would pass on a dead page
      const page = await browser.newPage(); const errs = []; page.on('pageerror', (e) => errs.push(e.message));
      await page.goto(`http://127.0.0.1:${port}/web/index.html`, { waitUntil: 'networkidle0' });
      const p = dir + '/clean.txt'; writeFileSync(p, g.files[0]); await (await page.$('#settle')).uploadFile(p); await new Promise((r) => setTimeout(r, 450));
      assert.deepEqual(errs, [], 'the page threw while booting');
      assert.match(await page.$eval('#list-settle', (e) => e.innerText), /\b\d+ settlements?\b[^\n]*lines read/, 'sanity: a clean file shows no chip, so the page is not working');
      // the privacy sentence the registry relies on is on the page as registered, and the storage sentence is still there
      const net = await page.$eval('#netcard', (e) => e.innerText);
      assert.match(net, /never sent anywhere/); assert.match(net, /code makes no network requests, its security policy blocks them/); assert.match(net, /does not use browser storage/);
      await page.close();
    }
    for (const [label, slot, name, content] of CASES) {
      const page = await browser.newPage();
      await page.goto(`http://127.0.0.1:${port}/web/index.html`, { waitUntil: 'networkidle0' });
      const p = dir + '/' + name; writeFileSync(p, content); await (await page.$('#' + slot)).uploadFile(p); await new Promise((r) => setTimeout(r, 450));
      const a = await grab(page); let b = { hits: [], tags: 0 }; try { await page.click('#run'); await new Promise((r) => setTimeout(r, 1500)); b = await grab(page); } catch { /* run not offered */ }
      for (const h of new Set([...a.hits, ...b.hits])) bad.push(`${label}: ${h}`); if (a.tags + b.tags) bad.push(`${label}: markup element created`);
      await page.close();
    }
  } finally { await browser.close(); s.close(); }
  assert.deepEqual(bad, []);
});

test('S7.2 a file name is bounded wherever it is shown, and never rendered as markup', { timeout: 120000, skip }, async () => {
  const s = app(); const port = await listen(s); const puppeteer = (await import('puppeteer-core')).default; const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox'] });
  const dir = mkdtempSync(tmpdir() + '/zq-'); const bad = [];
  try {
    for (const [slot, , content] of NAMES) {
      const page = await browser.newPage(); await page.goto(`http://127.0.0.1:${port}/web/index.html`, { waitUntil: 'networkidle0' });
      const p = dir + '/' + LONG + (slot === 'rulepack' ? '.json' : '.txt'); writeFileSync(p, content); await (await page.$('#' + slot)).uploadFile(p); await new Promise((r) => setTimeout(r, 450));
      try { await page.click('#run'); await new Promise((r) => setTimeout(r, 1200)); } catch { /* ok */ }
      const long = await page.evaluate((T) => { const o = []; const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) { const m = n.nodeValue.match(/ZQHOSTILEx*/); if (m && m[0].length > 80) o.push(n.parentElement.closest('[id]')?.id + ': ' + m[0].length); } return o; }, T);
      for (const l of long) bad.push(`${slot}: name longer than the bound: ${l}`);
      await page.close();
    }
  } finally { await browser.close(); s.close(); }
  assert.deepEqual(bad, []);
});
