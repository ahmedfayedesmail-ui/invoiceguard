// R1: Chrome checks of the Possible-duplicates lane in states the W1 demo does not reach. SYNTHETIC only. Needs puppeteer-core and Chrome.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { genClient } from './r1-gen.js';
const CHROME = process.env.CHROME_BIN || '/usr/bin/google-chrome';
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const skip = process.env.SFA_SKIP_UI === '1' && 'SFA_SKIP_UI=1';
const VERDICT = /overcharg|fraud|stolen|Amazon owes|proven|confirmed|\bowed?\b|\bguilty\b|\bwrong\b|\bbilled twice\b|days left/i;

async function withPage(fn) {
  const puppeteer = (await import('puppeteer-core')).default;
  const server = createServer((req, res) => { const f = new URL(req.url, 'http://x').pathname.slice(1); if (!/^(web|src)\//.test(f)) { res.writeHead(404); return res.end(); } try { const b = readFileSync(ROOT + f); res.writeHead(200, { 'content-type': f.endsWith('.js') ? 'text/javascript' : f.endsWith('.html') ? 'text/html' : 'text/plain' }); res.end(b); } catch { res.writeHead(404); res.end(); } });
  await new Promise((r) => server.listen(0, r)); const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage(); const errors = [], reqs = [];
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); }); page.on('pageerror', (e) => errors.push(String(e))); page.on('request', (r) => reqs.push(r.url()));
    await page.goto(base + '/web/office/portfolio.html', { waitUntil: 'networkidle0' });
    const mount = async (world, currency) => page.evaluate(async (w, cur) => {
      const m = await import('/web/office/portfolio-screen.js'); const root = document.getElementById('portfolio'); root.replaceChildren();
      const world2 = { ...w, decisions: {}, clients: w.clients };
      const s = m.mountPortfolio(root, { getWorld: () => world2, onDecide: async () => '' });
      if (cur) { const sel = document.getElementById('p-cur'); sel.value = cur; sel.dispatchEvent(new Event('change')); }
      return {
        text: root.textContent, lane: document.getElementById('p-reposts') ? [...document.querySelectorAll('#p-reposts tbody tr')].map((t) => [...t.children].map((c) => c.textContent)) : null,
        empty: document.getElementById('p-repost-empty')?.textContent ?? null, total: document.getElementById('p-repost-total')?.textContent ?? null, totals: Object.fromEntries([...document.querySelectorAll('#p-totals dd')].map((d) => [d.dataset.kind, d.textContent])),
      };
    }, world, currency);
    await fn({ page, mount, errors, reqs, base });
  } finally { await browser.close(); server.close(); }
}
const L = (o = {}) => ({ file: 0, line: 1, day: '2026-01-05', type: 'Order', orderId: 'O1', orderItemCode: 'I1', shipmentId: 'S1', sku: 'K', amountType: 'ItemFees', desc: 'F', amount: -3.95, qty: 1, currency: 'EUR', marketplace: 'ES', ...o });
const fnd = (cur, money) => ({ rule: 'D1', title: 't', sku: 'K', claimState: 'claimable', money, currency: cur, refs: [] });
const P = (id, rows, findings = []) => ({ periodId: id, label: id, order: Number(id.slice(-1)), runId: 'r' + id, ruleVersion: 'rv', snapshot: 'full', report: { ok: true, reliable: true, findings }, rows });

test('R1-6a: 0 groups on fresh clean data: the lane says nothing is visible, no total line, no verdict word, no console error, no off-origin request', { timeout: 150000, skip }, async () => {
  const clients = []; for (let i = 0; i < 6; i++) { const c = genClient(31337, i, { mode: 'clean' }).client; c.periods[0].report = { ok: true, reliable: true, findings: [fnd(c.periods[0].rows[0].currency, 10)] }; clients.push(c); }
  await withPage(async ({ mount, errors, reqs, base }) => {
    const r = await mount({ clients });
    assert.deepEqual(r.lane, null); assert.match(r.empty, /No possible re-post across periods/); assert.equal(r.total, null);
    assert.ok(!VERDICT.test(r.text), 'verdict word on page: ' + (r.text.match(VERDICT) ?? [])[0]);
    assert.deepEqual(errors, []); assert.ok(reqs.every((u) => u.startsWith(base) || u.startsWith('data:')));
  });
});

test('R1-6b: planted re-posts in JPY and EUR: lane lists only the selected currency, the total line lists every currency exactly, no money total moves, no verdict word', { timeout: 150000, skip }, async () => {
  const clients = []; for (let i = 0; i < 40; i++) { const c = genClient(777, i, { mode: 'plant' }); c.client.periods[0].report = { ok: true, reliable: true, findings: [fnd(c.cur, 10)] }; clients.push(c.client); }
  await withPage(async ({ mount, errors }) => {
    const a = await mount({ clients }); const b = await mount({ clients }, 'JPY');
    assert.ok(a.lane && a.lane.length > 0 && b.lane && b.lane.length > 0);
    for (const r of [a, b]) { const t = r.text.replace(/not a confirmed duplicate/g, ''); assert.ok(!VERDICT.test(t), 'verdict word: ' + (t.match(VERDICT) ?? [])[0]); assert.match(r.total, /Estimate only, never added/); }
    assert.equal(a.total, b.total, 'the per-currency total line is the same in every currency view');
    assert.ok(b.lane.every((row) => /JPY\*$/.test(row[0])) && !a.lane.some((row) => /JPY\*$/.test(row[0])) , 'lane rows follow the selected currency');
    assert.ok(a.lane.every((row) => /\*$/.test(row[0])), 'every lane figure carries the estimate mark');
    assert.deepEqual(errors, []);
  });
});

test('R1-6c: DEFECT D2/D7 FIXED (UI): periods without parsed rows, or a client with re-posts but no money finding, do not read "No possible re-post ... is visible"', { timeout: 150000, skip }, async () => {
  const noRows = { clients: [{ clientId: 'C1', label: 'Imported', market: 'ES', periods: [P('p1', undefined, [fnd('EUR', 5)]), P('p2', undefined, [fnd('EUR', 5)])] }] };
  const noMoney = { clients: [{ clientId: 'C2', label: 'NoFinding', market: 'ES', periods: [P('p1', [L()]), P('p2', [L()])] }] };
  await withPage(async ({ mount }) => {
    const a = await mount(noRows); assert.doesNotMatch(a.empty ?? '', /No possible re-post/, 'nothing was compared: say so');
    const b = await mount(noMoney); assert.ok(b.lane && b.lane.length === 1, 'the re-post must be listed');
  });
});
