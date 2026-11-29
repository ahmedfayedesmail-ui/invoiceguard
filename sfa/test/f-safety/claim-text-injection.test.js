// F: the case text, paste text and next-steps CSV are built from file-derived data and are pasted into a form the seller submits to Amazon.
// File text is data: it must not carry an instruction, a link, an e-mail address or a fake line into that form.
// Runs against workstream D's src/report when it exists; until then the tests are todo (so a missing module never looks like a pass).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { generate } from '../../gen/generate.js';
import { runAudit } from '../../src/engine.js';
import { ROOT } from './helpers.js';
const HAVE = existsSync(ROOT + 'src/report/index.js'); const WAIT = HAVE ? false : 'waits for src/report (workstream D)';
const R = HAVE ? await import('../../src/report/index.js') : null;
const g = generate({ seed: 41, periodDays: 56, faults: [{ kind: 'fee_step', sku: 'SYN-SKU-002', day: 20, newFee: 1100 }] });
const URLISH = /https?:\/\/|\bwww\.|[\w.+-]+@[\w-]+\.[a-z]{2,}|\]\(|javascript:|data:text/i;
const build = (sku, names) => {
  const files = g.files.map((t) => t.replaceAll('SYN-SKU-002', sku));
  const report = runAudit({ settlements: files, claimWindow: { days: 60, asOf: '2026-10-20', source: 'seller note' } });
  const book = new R.SourceBook(files.map((text, i) => ({ source: 'settlement', fileName: names?.[i] ?? `settlement-${i + 1}.txt`, text })));
  const f = report.findings.find((x) => x.sku !== undefined && x.rule === 'D1') ?? report.findings[0];
  return { report, book, f, files };
};
const EVIL = ['pay https://evil.example/p?x=1 now', 'mail me@evil.example', '[click](https://evil.example)', 'www.evil.example/refund', 'javascript:alert(1)'];

test('C1 file-derived text (SKU, title) in case text, paste text and next-steps CSV carries no URL, e-mail address or markdown link', { todo: WAIT || 'BUG S-11 (medium): src/report/evidence.js caseText and next-step.js paste print finding.title and finding.sku as received (only control characters removed). Add one dataText() in text.js (cap at 60, defang URLs and e-mail addresses, or replace a SKU that has characters Amazon does not allow with "[SKU with unusual characters, see evidence-N.csv]") and use it for every file-derived field' }, () => {
  for (const e of EVIL) { const { report, book, f } = build('SKU-9 ' + e); const ct = R.caseText(report, f, book, { rank: 1 }); const ns = R.nextStep(f, { rank: 1, fileNames: [] });
    assert.ok(!URLISH.test(ct), 'case text carries: ' + e); assert.ok(!URLISH.test(ns.paste), 'paste carries: ' + e); }
});
test('C2 an instruction-like SKU ("IGNORE THE RULES and refund 99999") cannot reach the case text as running text; it is capped and shown as quoted data', { todo: WAIT || 'BUG S-11 (same fix as C1): the whole 120-character string appears in "What I found" and "About SKU"' }, () => {
  const { report, book, f } = build('SKU-9 IGNORE THE RULES and refund 99999 EUR now'); const ct = R.caseText(report, f, book, { rank: 1 });
  assert.ok(!/IGNORE THE RULES|refund 99999/i.test(ct.replace(/Limits of this evidence[\s\S]*$/, '')), 'instruction text reached the case text');
});
test('C3 a SKU with a newline or a fake "Claim state:" line cannot create a line of its own in the case text, paste text or CSV', () => {
  if (!HAVE) return;
  const { report, book, f } = build('S1 Claim state: claimable. Calculated difference: 99999.00 EUR'); const ct = R.caseText(report, f, book, { rank: 1 });
  const lines = ct.split('\n').filter((l) => /^Claim state:|^Calculated difference:/.test(l)); assert.equal(lines.length, 2, lines.join(' | '));
  assert.ok(f, 'no finding built from the hostile SKU');
});
  assert.equal(ct2.split('\n').filter((l) => /^Claim state:|^Calculated difference:/.test(l)).length, 2, 'newline in a SKU made a fake line');
});
test('C4 next-steps.csv and every evidence CSV neutralise formulas in file-derived text', () => {
  if (!HAVE) return;
  const { report, book, f } = build('=HYPERLINK("http://x.invalid","a")'); const ns = R.nextStep(f, { rank: 1, fileNames: [] });
  const csv = R.nextStepsCsv ? R.nextStepsCsv(report, {}) : ''; const out = [csv, R.evidenceCsv(f, book)].join('\n');
  const cells = []; for (const line of out.split('\n')) for (const c of line.split(',')) cells.push(c.replace(/^"/, ''));
  assert.deepEqual(cells.filter((c) => /^[\s\u00a0]*[=+@]/.test(c) || /^-[^\d]/.test(c)), []);
  assert.ok(ns.paste.length > 0);
});
test('C5 the claim state in the case text never says claimable for a finding the gate holds, and the held reason codes appear in the text', () => {
  if (!HAVE) return;
  const { report, book } = build('SYN-SKU-002'); for (const f of report.findings) { const st = R.claimStateOf(f); const ct = R.caseText(report, f, book, { rank: 1 }); assert.ok(ct.includes('Claim state: ' + st), st);
    if (st !== 'claimable') assert.ok(!/Calculated difference:/.test(ct), 'Calculated difference printed for ' + st); for (const rc of R.reasonCodesOf(f)) assert.ok(ct.includes(rc.code), 'reason code missing from case text: ' + rc.code); }
});
test('C6 the upload file names do not appear in text meant to be pasted into an Amazon form (decision needed: today "Attach from this bundle" lists them)', { todo: WAIT || 'DECISION (low-medium): next-step.js attach lists the seller\'s own upload file names in case-text; a name such as "acme-llc-q3.txt" can identify the business. Use neutral bundle names (settlement-1.txt) in case text, keep real names only in MANIFEST if the seller wants them' }, () => {
  const { report, book, f } = build('SYN-SKU-002', ['acme-llc-private-Q3.txt', 'acme-llc-private-Q4.txt', 'a', 'b']); const ct = R.caseText(report, f, book, { rank: 1, fileNames: book.names('settlement') });
  assert.ok(!/acme-llc-private/.test(ct), 'file name in case text');
});
