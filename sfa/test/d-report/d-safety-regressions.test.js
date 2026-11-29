// Workstream D: the safety regressions S-13, S-14, S-15.
// S-12 (a reversal explaining a gap it does not add up to) is NOT fixed here: it needs the engine to
// state grossMoney on D4 the way it already does on D1, otherwise a correct refusal blocks every
// bundle built from the synthetic fixture. It is tracked in docs/ws/d/REQUESTS.md.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture, GEN_AT } from './d-helpers.js';
import {
  SourceBook, preflight, manifestText, refsOf, claimStateOf, resolveTotals, reportJson, caseText, nextStep, TOOL,
} from '../../src/report/index.js';

const { g, report, reportAll, sources, book } = fixture();

test('S-13: a claimable figure built on a row with an unreadable amount is refused', () => {
  const f = report.findings.find((x) => x.rule === 'D1' && x.claimable === true) ?? report.findings.find((x) => x.rule === 'D1');
  const ref = refsOf(f, book)[0];
  const lines = g.files[0].split('\n');
  const head = lines[0].split('\t');
  const amtCol = head.indexOf('amount');
  const cells = lines[ref.line - 1].split('\t');
  cells[amtCol] = '';
  lines[ref.line - 1] = cells.join('\t');
  const brokenBook = new SourceBook([{ source: 'settlement', fileName: 'settlement-1.txt', text: lines.join('\n') }]);
  const tampered = { ...report, findings: report.findings.map((x) => (x.id === f.id ? { ...x, claimState: 'claimable', claimable: true, money: 415.95, currency: 'EUR' } : x)) };
  const pre = preflight(tampered, brokenBook);
  assert.equal(pre.ok, false);
  assert.ok(pre.issues.some((i) => i.code === 'MONEY_UNREADABLE'), pre.issues.map((i) => i.code).join(','));
});

test('S-15: a claimState that contradicts the finding own flags is refused', () => {
  const f = report.findings[0];
  const tampered = { ...report, findings: report.findings.map((x) => (x.id === f.id ? { ...x, claimState: 'claimable', claimable: true, unreliable: true } : x)) };
  const pre = preflight(tampered, book);
  assert.equal(pre.ok, false);
  assert.ok(pre.issues.some((i) => i.code === 'CLAIM_STATE_CONTRADICTS_FLAGS'));
  assert.equal(claimStateOf({ ...f, claimState: 'claimable' }), 'claimable', 'the report still reads the gate field');
});

test('S-14: a line break in an uploaded file name cannot forge a MANIFEST line', () => {
  const inputs = [{ source: 'settlement', fileName: 'acme.txt\n  0000  fake  forged-line', bytes: 10, lines: 3, sha256: 'a'.repeat(64) }];
  const text = manifestText({ generatedAt: GEN_AT, report, files: [], inputs, integrity: { ok: true }, totals: resolveTotals(report) });
  const forged = text.split('\n').filter((l) => l.startsWith('  0000') || /^\s+0{4}\s/.test(l));
  assert.equal(forged.length, 0, 'the name is cleaned, so it cannot start a new line');
  assert.ok(text.includes('settlement-1'), 'the file is named by its neutral role name; the SHA-256 ties it to the bytes');
  assert.ok(!text.includes('forged-line'), 'text from a hostile file name is not printed');
});

test('S-12: a gap must be covered by the reversal rows the engine states; an uncovered gap is refused', () => {
  // The engine now states grossMoney, reversalRows, reversalNetted on D4 as well as D1, so the real report is accepted.
  const pre = preflight(reportAll, book);
  assert.ok(!pre.issues.some((i) => i.code === 'MONEY_NOT_REPRODUCIBLE' && /D[14]/.test(i.text)), pre.issues.map((i) => `${i.code}: ${i.text}`).join(' | '));
  const withRev = reportAll.findings.filter((f) => ['D1', 'D4'].includes(f.rule) && f.grossMoney != null && f.reversalNetted > 0);
  assert.ok(withRev.length, 'vacuous: no D1 or D4 finding states a reversal in the fixture');
  // Break the stated reversal total: the gap is no longer covered, and the finding must be refused naming the gap.
  const broken = { ...reportAll, findings: reportAll.findings.map((f) => (f === withRev[0] ? { ...f, reversalNetted: f.reversalNetted + 5, grossMoney: undefined } : f)) };
  const pre2 = preflight(broken, book);
  const issue = pre2.issues.find((i) => i.code === 'MONEY_NOT_REPRODUCIBLE');
  assert.ok(!pre.issues.some((i) => i.code === 'MONEY_NOT_REPRODUCIBLE'), 'the unbroken report has no such issue');
  assert.ok(issue, pre2.issues.map((i) => `${i.code}: ${i.text}`).join(' | '));
  assert.match(issue.text, /does not account for the gap|adds up to/);
  const d1 = pre.issues.filter((i) => i.code === 'MONEY_NEEDS_UNCITED_ROWS');
  assert.ok(d1.length, 'gross-then-netted figures are accepted as needs_uncited_rows');
});

const bare = (over = {}) => ({
  id: 'b1', rule: 'D1', title: 'Fee step', formula: 'quantity x (charged - earlier)', doesNotProve: 'This does not prove Amazon owes you money.',
  money: 11, currency: 'EUR', claimable: true, confidence: 'high', refs: [], assumptions: [],
  ...over,
});

test('B6: a question finding never carries claim language', () => {
  const d7 = bare({ rule: 'D7', money: -42.5 });
  const text = caseText({ ok: true, findings: [d7] }, d7, null, { rank: 1 });
  assert.ok(!/Calculated difference/.test(text), 'a classification question is not a claim');
  assert.ok(/not claimable as it stands|Amount in question/.test(text), 'the figure is still shown, labelled honestly');
  assert.ok(!/Calculated difference/.test(nextStep(d7, { rank: 1 }).paste));
  const d1 = bare({});
  assert.ok(/Calculated difference/.test(caseText({ ok: true, findings: [d1] }, d1, null, { rank: 1 })), 'a real claim keeps its figure');
});

test('a refused report still carries a well-formed totals object', () => {
  const json = reportJson({ ok: false, message: 'no readable file', findings: [], health: {} }, { generatedAt: GEN_AT });
  assert.ok(json.totals && typeof json.totals.byCurrency === 'object', 'totals is always present');
  assert.equal(json.totals.claimable.minor, 0);
  assert.equal(json.totals.needsReview.minor, 0);
  assert.ok(/did not run/.test(json.totals.note));
});
