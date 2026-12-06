// Renders a small client report through renderClientReport and screenshots the digest section at 360 and 420 px in headless Chrome.
// Usage: node tools/digest-shot.mjs OUTDIR. Prints RESULT <json>: per width, the hash box, the page scroll width and whether the hash line is one line.
import { writeFileSync } from 'node:fs';
import { renderClientReport } from '../src/office/client-report.js';
const row = (no, cited, over = {}) => ({ no, title: 't', cur: 'EUR', state: 'claimable', held: false, figText: '1.00', rule: 'D1', sku: 'S' + no, confidence: 'consistent', formula: 'f', doesNotProve: 'd', cited, total: cited.length, stored: cited.filter((c) => c.text !== null).length, ...over });
const c = (line, text) => ({ where: `settlement file 1, line ${line}, sha256 ${'ab'.repeat(32)}`, text });
const model = { clientId: 'C', periodId: '2026-10', periodLabel: '2026-10', runId: 'r1', identity: 'C/2026-10/run-r1/report-0123456789abcdef/sources-fedcba9876543210', generatedAt: '2026-12-02T08:00:00.000Z', signState: 'open', lanes: [], rows: [row('F-001', [c(2, 'a,b'), c(3, 'x')])] };
const out = process.argv[2] || '/downloads'; const html = renderClientReport(model); const file = `${out}/digest-page.html`; writeFileSync(file, html);
const puppeteer = (await import('puppeteer-core')).default;
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_BIN || '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
const res = [];
for (const w of [360, 420]) {
  const page = await browser.newPage(); await page.setViewport({ width: w, height: 800 }); await page.setContent(html, { waitUntil: 'load' });
  const m = await page.evaluate(() => { const h = document.querySelector('.hv'); const r = h.getBoundingClientRect(); const cs = getComputedStyle(h); return { text: h.innerText.length, left: r.left, width: r.width, height: r.height, scrollW: h.scrollWidth, clientW: h.clientWidth, font: cs.fontFamily, lineH: parseFloat(cs.lineHeight) || null, docScrollW: document.documentElement.scrollWidth, docClientW: document.documentElement.clientWidth }; });
  const el = await page.$('#row-digest'); await el.screenshot({ path: `${out}/digest-${w}.png` });
  res.push({ w, ...m }); await page.close();
}
await browser.close(); console.log('RESULT', JSON.stringify(res));
