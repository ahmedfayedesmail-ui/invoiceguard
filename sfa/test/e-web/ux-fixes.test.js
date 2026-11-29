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
    const card = await page.$$eval('#summary, #readout', (e) => e.map((x) => x.textContent).join(' '));
    assert.match(card, new RegExp(`File problem.{0,40}${held} finding`), 'the first summary card says how many findings are held for the file');
    const labels = await page.$$eval('#summary .tile, #readout .tile', (t) => t.map((x) => x.getAttribute('aria-label')));
    assert.ok(!labels.some((l) => /^Held/.test(l)), 'no tile is called just Held: ' + labels.join(' | '));
    const firstCard = await page.$eval('#summary', (e) => e.textContent);
    assert.match(firstCard, /File problem/, 'the first card (In short) already shows the file-problem group');
  });
});
