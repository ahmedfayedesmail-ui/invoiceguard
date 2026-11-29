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

test('E-web claim states (totals shape copied from A apply.js at 81e9495, NOT a live gate run): ready, blocked and not-claimable findings never look alike', { timeout: 120000, skip: process.env.SFA_SKIP_UI === '1' && 'SFA_SKIP_UI=1' }, async () => {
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
      const cell = (minor, count) => ({ money: minor / 100, minor, count });
      const mk = (c, nr, es) => ({ ...report, totals: { byCurrency: { EUR: { claimable: c, needsReview: nr, estimate: es } }, note: '' } });
      const M = await import('/web/ui/model.js');
      const shapes = { both: mk({ ready: cell(300, 1), blocked: cell(240, 1) }, cell(2040, 1), cell(0, 0)), noClaim: mk({ ready: cell(0, 0), blocked: cell(0, 0) }, cell(2040, 1), cell(0, 0)), onlyEst: mk({ ready: cell(0, 0), blocked: cell(0, 0) }, cell(0, 0), cell(1500, 2)) };
      const out = {}; for (const [k, rep] of Object.entries(shapes)) { const S = M.summarise(rep); out[k] = { lines: C.claimableLines(rep), split: !!S.tiers.confirmed.split, ready: C.cellsText(S.tiers.confirmed.split?.ready.cells), blocked: C.cellsText(S.tiers.confirmed.split?.blocked.cells), review: C.cellsText(S.tiers.needs_review.cells), est: C.cellsText(S.tiers.estimate.cells), sum: JSON.stringify(S.tiers).includes('5.40') }; }
      return { per, out, noState: t(C.submitBadge({ claimState: 'claimable' })) };
    }, report, text);
    const by = (id) => r.per.find((x) => x.id.includes(id));
    assert.match(by('RDY-1').badge, /Nothing blocks submitting/); assert.equal(by('RDY-1').blockers, null);
    assert.match(by('BLK-1').badge, /Cannot be submitted yet/);
    assert.match(by('BLK-1').blockers, /Transaction Item ID/); assert.match(by('BLK-1').blockers, /Attach the items/); assert.match(by('BLK-1').blockers, /does not change it/);
    assert.match(by('HHLD-1'.replace('HHLD', 'HLD')).badge, /Cannot be submitted yet/); assert.match(by('HLD-1').blockers, /not a claimable amount/);
    for (const x of r.per) { assert.ok(x.checklist.length > 40, x.id + ' has a checklist'); assert.doesNotMatch(x.checklist.replace(/does not say the claim will be accepted/, ''), /will be accepted|guarantee/i); }
    const o = r.out;
    assert.equal(o.both.ready, '3.00 EUR'); assert.equal(o.both.blocked, '2.40 EUR'); assert.equal(o.both.review, '20.40 EUR'); assert.equal(o.both.est, null); assert.equal(o.both.sum, false, 'ready and blocked are never added');
    assert.match(o.both.lines[0], /ready to submit 3\.00 EUR\. Claimable but blocked 2\.40 EUR, until: .*Transaction Item ID/); assert.match(o.both.lines[0], /two separate figures/);
    assert.equal(o.noClaim.ready, null); assert.equal(o.noClaim.review, '20.40 EUR'); assert.match(o.noClaim.lines[0] ?? 'nothing blocked', /nothing is blocked|nothing blocked/);
    assert.equal(o.onlyEst.est, '15.00 EUR'); assert.equal(o.onlyEst.ready, null); assert.equal(o.onlyEst.review, null);
    assert.match(r.noState, /not stated/);
  } finally { await browser.close(); server.close(); }
});
