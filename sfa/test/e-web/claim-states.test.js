// Workstream E: the submit badge, blocker box, submission checklist and claimable lines, rendered in real Chrome
// from the red team's fixture (one ready, one blocked with two blockers, one needs_review blocked NOT_CLAIMABLE).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
const CHROME = process.env.CHROME_BIN || '/usr/bin/google-chrome';
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const FX = fileURLToPath(new URL('./fixtures/', import.meta.url));

test('E-web claim states: ready, blocked and not-claimable findings never look alike', { timeout: 120000, skip: process.env.SFA_SKIP_UI === '1' && 'SFA_SKIP_UI=1' }, async () => {
  const puppeteer = (await import('puppeteer-core')).default;
  const server = createServer((req, res) => { const p = new URL(req.url, 'http://x').pathname; const f = p === '/' ? 'web/index.html' : p.slice(1); if (!/^(web|src)\//.test(f)) { res.writeHead(404); return res.end(); } try { res.writeHead(200, { 'content-type': f.endsWith('.html') ? 'text/html' : 'text/javascript' }); res.end(readFileSync(ROOT + f)); } catch { res.writeHead(404); res.end(); } });
  await new Promise((r) => server.listen(0, r)); const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage(); await page.goto(base + '/web/index.html', { waitUntil: 'networkidle0' });
    const report = JSON.parse(readFileSync(FX + 'submit-states-report.json', 'utf8')); const text = readFileSync(FX + 'submit-states-settlement.txt', 'utf8');
    const r = await page.evaluate(async (report, text) => {
      const C = await import('/web/ui/claim.js'); const { SourceBook } = await import('/src/report/sources.js'); const { resolveTotals } = await import('/src/report/totals.js');
      const book = new SourceBook([{ source: 'settlement', fileName: 'fx.txt', text }]);
      const t = (n) => n?.textContent ?? null;
      const per = report.findings.map((f, i) => ({ id: f.id, badge: t(C.submitBadge(f)), blockers: t(C.blockerList(f)), checklist: t(C.checklistEl(f, i + 1, book)) }));
      const withSplit = { byCurrency: { EUR: { claimable: { minor: 540, count: 2, ready: { minor: 300, count: 1 }, blocked: { minor: 240, count: 1 }, blockedBy: { HELD_CLAIM_ID_MISSING: { minor: 240, count: 1 } } } } } };
      return { per, lines: C.claimableLines(withSplit, []), unknown: (() => { const fs = report.findings.map((f) => ({ ...f, submitState: undefined, submitBlockers: undefined })); return C.claimableLines(resolveTotals({ ...report, totals: undefined, findings: fs }), fs); })(), noState: t(C.submitBadge({ claimState: 'claimable' })) };
    }, report, text);
    const by = (id) => r.per.find((x) => x.id.includes(id));
    assert.match(by('RDY-1').badge, /Nothing blocks submitting/); assert.equal(by('RDY-1').blockers, null);
    assert.match(by('BLK-1').badge, /Cannot be submitted yet/);
    assert.match(by('BLK-1').blockers, /Transaction Item ID/); assert.match(by('BLK-1').blockers, /Attach the items/); assert.match(by('BLK-1').blockers, /does not change it/);
    assert.match(by('HHLD-1'.replace('HHLD', 'HLD')).badge, /Cannot be submitted yet/); assert.match(by('HLD-1').blockers, /not a claimable amount/);
    for (const x of r.per) { assert.ok(x.checklist.length > 40, x.id + ' has a checklist'); assert.doesNotMatch(x.checklist.replace(/does not say the claim will be accepted/, ''), /will be accepted|guarantee/i); }
    assert.match(r.lines[0], /claimable 5\.40 EUR, of which 2\.40 EUR is blocked/); assert.match(r.lines[0], /3\.00 EUR, has nothing blocking/);
    for (const l of r.unknown) assert.match(l, /not stated|Whether the cases can be submitted/);
    assert.match(r.noState, /not stated/);
  } finally { await browser.close(); server.close(); }
});
