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
    // The red-team fixture predates the report's move from the submit axis to the filing axis (63ee06a). Test-side mapping, NOT engine output: blocked becomes held.
    for (const f of report.findings) if (!f.filingState) { f.filingState = f.submitState === 'blocked' ? 'held' : f.submitState === 'ready' ? 'ready' : null; f.filingBlockers = f.submitBlockers ?? []; }
    // STAND-IN SHAPE, not a live run: a fourth finding is the ready one copied with marketplace set to the US store (the one verified route), so the verified-route checklist has a positive case.
    // The other findings carry no marketplace here and are read as an unverified store, which must render NO checklist section.
    { const ready = report.findings.find((f) => f.id.includes('RDY-1')); report.findings.push({ ...ready, id: ready.id.replace('RDY-1', 'RDY-1-US'), marketplace: 'Amazon.com' }); }
    const r = await page.evaluate(async (report, text) => {
      const C = await import('/web/ui/claim.js'); const { SourceBook } = await import('/src/report/sources.js'); const { resolveTotals } = await import('/src/report/totals.js');
      const book = new SourceBook([{ source: 'settlement', fileName: 'fx.txt', text }]);
      const t = (n) => n?.textContent ?? null;
      const per = report.findings.map((f, i) => ({ id: f.id, badge: t(C.submitBadge(f)), blockers: t(C.blockerList(f)), checklist: t(C.checklistEl(f, i + 1, book)) }));
      const cell = (minor, count) => ({ money: minor / 100, minor, count });
      const mk = (c, nr, es) => ({ ...report, totals: { byCurrency: { EUR: { claimable: c, needsReview: nr, estimate: es } }, note: '' } });
      const M = await import('/web/ui/model.js');
      const withTotal = mk({ ready: cell(300, 1), blocked: cell(240, 1), total: cell(540, 2) }, cell(0, 0), cell(0, 0));
      const noCur = { ...report, totals: { byCurrency: {}, note: '' } };
      const shapes = { both: mk({ ready: cell(300, 1), blocked: cell(240, 1) }, cell(2040, 1), cell(0, 0)), noClaim: mk({ ready: cell(0, 0), blocked: cell(0, 0) }, cell(2040, 1), cell(0, 0)), onlyEst: mk({ ready: cell(0, 0), blocked: cell(0, 0) }, cell(0, 0), cell(1500, 2)) };
      const out = {}; for (const [k, rep] of Object.entries(shapes)) { const S = M.summarise(rep); out[k] = { lines: C.claimableLines(rep), split: !!S.tiers.confirmed.split, ready: C.cellsText(S.tiers.confirmed.split?.ready.cells), blocked: C.cellsText(S.tiers.confirmed.split?.blocked.cells), review: C.cellsText(S.tiers.needs_review.cells), est: C.cellsText(S.tiers.estimate.cells), sum: JSON.stringify(S.tiers).includes('5.40') }; }
      out.withTotal = { lines: C.claimableLines(withTotal) }; out.noCur = { lines: C.claimableLines(noCur) };
      const names = ['mine-a.txt', 'mine-b.txt'], rj = { file: 1, error: 'ENCODING', message: 'The file looks like it was saved in a different text encoding (it contains null characters). Open the file you downloaded from Amazon without re-saving it, or save it as UTF-8 text.' };
      out.dq = { partial: C.dataQualityView({ ...report, ok: true, dataQuality: [], health: { rejected: [rj] } }, names), clean: C.dataQualityView({ ...report, ok: true, dataQuality: [], health: { rejected: [] } }, names), unsaid: C.dataQualityView({ ...report, ok: false, dataQuality: undefined, health: {} }, names), text: C.dataQualityView({ ...report, dataQuality: ['file 1: 3 rows had an unreadable date.'] }, names) };
      out.enc = { guessed: C.dataQualityView({ ...report, dataQuality: [], encodings: [{ file: 0, encoding: 'utf-16le', guessed: true, bom: false, issues: [] }, { file: 1, encoding: 'utf-8', guessed: false, bom: true, issues: [] }] }, names), unknown: C.dataQualityView({ ...report, dataQuality: [], encodings: [{ file: 0, encoding: null, guessed: null, bom: null, issues: [] }] }, names), partial: C.dataQualityView({ ...report, dataQuality: [], partial: true, filesAudited: [0], filesNotRead: [{ file: 1, error: 'ENCODING' }] }, names) };
      const sentence = 'Lines 12 to 15 were not read because the columns shifted.';
      const ing = C.ingestEl({ ingestSummary: [{ file: 0, items: [{ code: 'LINES_NOT_READ_SHIFTED', count: 4, text: sentence, severity: 'warn' }] }, { file: 1, items: [] }] }, names);
      out.ing = { text: ing?.textContent ?? null, has: !!ing?.querySelector('li[data-code=LINES_NOT_READ_SHIFTED]'), none: C.ingestEl({}, names), sentence };
      return { per, out, noState: t(C.submitBadge({ claimState: 'claimable' })) };
    }, report, text);
    const by = (id) => r.per.find((x) => x.id.includes(id) && (id.includes('-US') || !x.id.includes('-US')));
    assert.match(by('RDY-1').badge, /Nothing blocks submitting/); assert.equal(by('RDY-1').blockers, null);
    assert.match(by('BLK-1').badge, /Cannot be submitted yet/);
    assert.match(by('BLK-1').blockers, /Transaction Item ID/); assert.match(by('BLK-1').blockers, /Attach the items/); assert.match(by('BLK-1').blockers, /does not change it/);
    assert.match(by('HHLD-1'.replace('HHLD', 'HLD')).badge, /Cannot be submitted yet/); assert.match(by('HLD-1').blockers, /not an amount you can claim/);
    // A store with no verified route has no checklist section (null): the Next step sentence already says so.
    const us = by('RDY-1-US'); assert.ok(us.checklist !== null && /What Amazon asks for/.test(us.checklist), 'the US-store finding has the verified-route checklist: ' + us.checklist);
    for (const x of r.per.filter((y) => !y.id.includes('-US'))) assert.equal(x.checklist, null, 'an unverified store renders no checklist section: ' + x.id);
    for (const x of r.per.filter((y) => y.checklist !== null)) { assert.ok(x.checklist.length > 40, x.id + ' has a checklist'); assert.doesNotMatch(x.checklist.replace(/does not say the claim will be accepted/, ''), /will be accepted|guarantee/i); }
    const o = r.out;
    assert.equal(o.both.ready, '3.00 EUR'); assert.equal(o.both.blocked, '2.40 EUR'); assert.equal(o.both.review, '20.40 EUR'); assert.equal(o.both.est, null); assert.equal(o.both.sum, false, 'ready and blocked are never added');
    assert.match(o.both.lines[0], /nothing holds 3\.00 EUR\. In needs review until something is added: 2\.40 EUR, until: .*Transaction Item ID/); assert.match(o.both.lines[0], /two separate figures/);
    assert.match(o.withTotal.lines[0], /5\.40 EUR is the amount the gate lets you ask Amazon about, of which 2\.40 EUR is in needs review, until: .*3\.00 EUR has nothing holding it/);
    assert.match(o.noCur.lines.join(' '), /EUR: no (total|money figure) is shown.*not a zero/); // round 2 item 1: the old assertion pinned the false 'total could not be read' text on a healthy file; the property kept is 'never shown as 0.00, always says not a zero'. The wording by file status is pinned in no-total-message.test.js
    assert.equal(o.dq.partial.state, 'problems'); assert.equal(o.dq.partial.partial, true); assert.match(o.dq.partial.notes[0], /^mine-b\.txt could not be read\. See file 2\.$/, 'the engine ingest message is dropped, only our fixed sentence is printed'); assert.ok(!/encoding|null characters/.test(o.dq.partial.notes[0] + o.dq.partial.runNotes[1]), 'no engine message text reaches the page'); assert.match(o.dq.partial.runNotes[1], /could not be read\. See file 2\./);
    assert.equal(o.dq.clean.state, 'clean'); assert.equal(o.dq.unsaid.state, 'unsaid', 'absent dataQuality is never read as clean'); assert.equal(o.dq.text.state, 'problems');
    assert.equal(o.enc.guessed.state, 'problems'); assert.match(o.enc.guessed.notes[0], /mine-a\.txt was read as utf-16le \(detected from the bytes, not stated by the file\)/); assert.equal(o.enc.guessed.notes.length, 1, 'a declared encoding says nothing');
    assert.equal(o.enc.unknown.state, 'clean'); assert.equal(o.enc.unknown.encodingUnknown, true); assert.equal(o.enc.unknown.notes.length, 0, 'a null encoding is not claimed as fine or as a problem here');
    assert.equal(o.enc.partial.partial, true); assert.match(o.enc.partial.notes[0], /mine-b\.txt could not be read\. See file 2\./);
    assert.ok(o.ing.has && o.ing.text.includes(o.ing.sentence), 'the parser sentence is shown word for word'); assert.match(o.ing.text, /mine-a\.txt/); assert.equal(o.ing.none, null, 'no ingestSummary means no invented notes');
    assert.equal(o.noClaim.ready, null); assert.equal(o.noClaim.review, '20.40 EUR'); assert.match(o.noClaim.lines[0] ?? 'nothing blocked', /nothing is in needs review|nothing is held|nothing is blocked|nothing blocked/);
    assert.equal(o.onlyEst.est, '15.00 EUR'); assert.equal(o.onlyEst.ready, null); assert.equal(o.onlyEst.review, null);
    assert.match(r.noState, /not stated/);
  } finally { await browser.close(); server.close(); }
});
