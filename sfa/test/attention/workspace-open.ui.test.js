// Drives the Attention Inbox page opening a REAL workspace file in headless Chrome at 390px and 1280px:
// the bytes are built in-page with the same modules the workspace page uses (a hand-made synthetic settlement,
// nothing real), saved to .sfaws bytes, then opened through the same function the file picker calls.
// Asserts: the header names the source honestly, the real client and period show, the note names the status file,
// the sample-data switch stays labelled, and the 390px layout does not overflow.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
const CHROME = process.env.CHROME_BIN || '/usr/bin/google-chrome';
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const skip = process.env.SFA_SKIP_UI === '1' && 'SFA_SKIP_UI=1';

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

// A settlement whose stated total disagrees with its rows: the check card must come back needs_review (SYNTHETIC).
const TSV = ['settlement-id\tsettlement-start-date\tsettlement-end-date\tdeposit-date\ttotal-amount\tcurrency\ttransaction-type\torder-id\tamount-type\tamount-description\tamount\tposted-date\tsku',
  'S-OPEN-1\t2026-09-01\t2026-09-28\t2026-09-29\t99.00\tEUR\t\t\t\t\t\t\t',
  'S-OPEN-1\t\t\t\t\tEUR\tOrder\tO1\tItemPrice\tPrincipal\t10.00\t2026-09-03\tSKU-1'].join('\n') + '\n';

for (const width of [1280, 390]) test(`Open workspace at ${width}px: real file, named source, real client rows, honest labels`, { timeout: 120000, skip }, async () => {
  const b = await boot(width); const { page } = b;
  try {
    const made = await page.evaluate(async (tsv) => {
      const { createWorkspace } = await import('/src/workspace/workspace.js');
      const { runAudit } = await import('/src/index.js');
      const ws = createWorkspace({ label: 'UI synthetic office' });
      const cid = ws.addClient('Widget Co (synthetic)');
      const report = runAudit({ settlements: [tsv] });
      await ws.addPeriod(cid, { label: '2026-09', report, sources: [{ source: 'settlement', text: tsv }] });
      const { bytes } = await ws.save();
      await window.__sfaInbox.openWorkspaceBytes(bytes);
      return { clients: ws.list().length };
    }, TSV);
    assert.equal(made.clients, 1);
    await page.waitForFunction(() => document.querySelector('#a-source')?.textContent.includes('UI synthetic office'));
    const source = await page.$eval('#a-source', (e) => e.textContent);
    assert.match(source, /UI synthetic office/); assert.match(source, /1 client, 1 period/); assert.match(source, /nothing is uploaded/i);
    const note = await page.$eval('#a-start-note', (e) => e.textContent);
    assert.match(note, /status file/i);
    const text = await page.evaluate(() => document.body.innerText);
    assert.match(text, /Widget Co \(synthetic\)/);
    assert.match(text, /do not add up to the total this file states/i);
    assert.ok(!/synthetic sample data/i.test(source), 'the header no longer says sample data once a real file is open');
    // switch back to the labelled sample data
    await page.click('#a-open-demo');
    await page.waitForFunction(() => /synthetic sample data/i.test(document.querySelector('#a-source')?.textContent ?? ''));
    // open a file that is not a workspace: refused, nothing changes
    await page.evaluate(() => window.__sfaInbox.openWorkspaceBytes(new TextEncoder().encode('not a zip')).catch((e) => { document.querySelector('#a-start-note').textContent = 'That file was refused and nothing changed: ' + String(e?.message ?? e); }));
    await page.waitForFunction(() => /refused/.test(document.querySelector('#a-start-note')?.textContent ?? ''));
    assert.match(await page.$eval('#a-source', (e) => e.textContent), /synthetic sample data/i);
    // layout: no horizontal overflow, buttons reachable
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(overflow <= 1, `horizontal overflow ${overflow}px`);
    assert.deepEqual(b.errors, []);
    assert.ok(b.reqs.every((u) => u.startsWith(b.base) || u.startsWith('data:')), 'no off-origin request');
  } finally { await b.close(); }
});
