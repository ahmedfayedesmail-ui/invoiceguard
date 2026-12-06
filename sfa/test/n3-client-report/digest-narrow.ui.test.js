// The row digest has to be readable on a phone: all 64 characters visible, monospace, at least 12 px, and no sideways scroll, at 360 and 420 px. Real headless Chrome.
import test from 'node:test';
import assert from 'node:assert/strict';
import { renderClientReport } from '../../src/office/client-report.js';
const row = (no, cited) => ({ no, title: 't', cur: 'EUR', state: 'claimable', held: false, figText: '1.00', rule: 'D1', sku: 'S' + no, confidence: 'consistent', formula: 'f', doesNotProve: 'd', cited, total: cited.length, stored: cited.length });
const c = (line) => ({ where: `settlement file 1, line ${line}, sha256 ${'ab'.repeat(32)}`, text: 'a,b' });
const html = renderClientReport({ clientId: 'C', periodId: '2026-10', periodLabel: '2026-10', runId: 'r1', identity: 'C/2026-10/run-r1/report-0123456789abcdef/sources-fedcba9876543210', generatedAt: '2026-12-02T08:00:00.000Z', signState: 'open', lanes: [], rows: [row('F-001', [c(2), c(3)])] });
test('DN-1 the digest hash is 12 px or larger monospace, fully shown (64 characters) and the page does not scroll sideways at 360 and 420', async () => {
  const puppeteer = (await import('puppeteer-core')).default;
  const browser = await puppeteer.launch({ executablePath: process.env.CHROME_BIN || '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
  try {
    for (const w of [360, 420]) {
      const page = await browser.newPage(); await page.setViewport({ width: w, height: 800 }); await page.setContent(html, { waitUntil: 'load' });
      const m = await page.evaluate(() => { const h = document.querySelector('.hv'); const cs = getComputedStyle(h); const r = h.getBoundingClientRect(); return { text: h.innerText.replace(/\n/g, '').length, size: parseFloat(cs.fontSize), mono: /mono|Menlo|Consolas/.test(cs.fontFamily), scrollW: h.scrollWidth, clientW: h.clientWidth, lines: Math.round(r.height / parseFloat(cs.lineHeight)), docW: document.documentElement.scrollWidth, winW: window.innerWidth }; });
      assert.equal(m.text, 64, `@${w}`); assert.ok(m.size >= 12, `@${w} font ${m.size}px`); assert.ok(m.mono, `@${w}`);
      assert.ok(m.scrollW <= m.clientW, `@${w} the hash box scrolls sideways`); assert.ok(m.docW <= m.winW, `@${w} the page scrolls sideways`);
      assert.ok(m.lines >= 2 && m.lines <= 4, `@${w} ${m.lines} lines`);
      await page.close();
    }
  } finally { await browser.close(); }
});
