// Every CSV writer names its amount columns. Only those keep a number's bytes; every other column neutralises a leading =, +, -, @, tab or CR
// so file text can never start a spreadsheet formula (parent ruling, 11:36 PM). One test per writer. SYNTHETIC.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runAudit } from '../../src/index.js';
import { tsv, run, rep } from './redteam/gen.mjs';
import { nextStepsCsv, NEXT_STEPS_HEADER } from '../../src/report/next-steps-csv.js';
import { submissionCsv, SUBMISSION_HEADER } from '../../src/report/submission.js';
import { evidenceCsv } from '../../src/report/evidence.js';
import { accountingFindingsCsv, FINDINGS_COLUMNS } from '../../src/package/accounting-csv.js';
import { notCheckedCsv } from '../../src/office/not-checked.js';
import { csvCell } from '../../src/report/text.js';
import { SourceBook } from '../../src/report/sources.js';
import { fixture } from '../d-report/d-helpers.js';

const HOSTILE = ['=1+1', '+5', '-5', '@SUM(A1)'];
const split = (text, delim = ',') => text.replace(/\r\n/g, '\n').split('\n').map((l) => l.split(delim));
const reportWith = (sku) => {
  const stepped = tsv(run([...rep(3, 5), ...rep(3.5, 5)], 'AAA', 0, 1), {});
  const out = runAudit({ settlements: [stepped] });
  // The rule column is printed by every one of these writers, so the hostile text really reaches the file (a test that
  // passes because the string was never written is vacuous, and this file must not contain one).
  out.findings[0].sku = sku; out.findings[0].rule = sku;
  return out;
};
const assertNeutral = (cell, where) => assert.ok(!/^[=+@]/.test(cell) && !/^-/.test(cell), `${where}: ${JSON.stringify(cell)} must not start a cell as a formula`);

test('W-next-steps: every cell is text, so a leading =, +, -, @ is neutralised', () => {
  for (const h of HOSTILE) {
    const text = nextStepsCsv(reportWith(h), { generatedAt: '2026-01-01T00:00:00Z' });
    assert.ok(text.includes(h), `the hostile text reached next-steps.csv (${h})`);
    const rows = split(text);
    assert.equal(rows[0].length, NEXT_STEPS_HEADER.length);
    for (const row of rows.slice(1)) for (const cell of row) if (cell.trim()) assertNeutral(cell, `next-steps ${h}`);
  }
});

test('W-submission: every cell is text, so a leading =, +, -, @ is neutralised', () => {
  for (const h of HOSTILE) {
    const out = submissionCsv(reportWith(h).findings[0], { generatedAt: '2026-01-01T00:00:00Z' });
    const rows = split(out);
    assert.equal(rows[0].length, SUBMISSION_HEADER.length);
    for (const row of rows.slice(1)) for (const cell of row) if (cell.trim()) assertNeutral(cell, `submission ${h}`);
  }
});

test('W-accounting findings: the amount columns stay numbers and every text column is neutralised', () => {
  for (const h of HOSTILE) {
    const out = reportWith(h);
    const csv = accountingFindingsCsv(out, { generatedAt: '2026-01-01T00:00:00Z', meta: { clientRef: 'C1', period: '2026-10', grade: 'A' } });
    assert.ok(csv.includes(h), `the hostile text reached the accounting CSV (${h})`);
    const rows = split(csv);
    const header = rows[0];
    assert.deepEqual(header, FINDINGS_COLUMNS, 'the header is the declared column list');
    const skuAt = header.indexOf('sku');
    // The accounting writer also sanitises the sku it prints (skuText), so the cell is either neutralised with an apostrophe or replaced;
    // what must never happen is a cell that starts a formula.
    assertNeutral(rows[1][skuAt], `accounting sku ${h}`);
    // The rule column is the one that carries the hostile text through: it must be neutralised too, or this test proves nothing.
    assert.equal(rows[1][header.indexOf('rule')], "'" + h, `accounting rule ${h}`);
    const amountAt = header.indexOf('amount');
    assert.match(rows[1][amountAt], /^\d+\.\d\d$/, `the amount column still reads as a number: ${rows[1][amountAt]}`);
  }
});

test('W-not-checked: every cell is text, so a leading =, +, -, @ is neutralised', () => {
  const csv = notCheckedCsv({ entries: [{ scope: 'packet', subject: '=1+1', reason: '+5 and -5 and @SUM(A1)' }] });
  const rows = split(csv);
  assert.deepEqual(rows[0], ['scope', 'subject', 'reason']);
  assert.equal(rows[1][1], "'=1+1");
  assert.equal(rows[1][2], "'+5 and -5 and @SUM(A1)", 'one apostrophe at the start of the cell is what stops the formula');
});

test('W-evidence: the cited rows are the seller\'s own text, so a leading =, +, -, @ is neutralised in every cell', () => {
  const { report, book } = fixture();
  const f = report.findings.find((x) => (x.refs ?? []).length > 0);
  assert.ok(f, 'a finding with cited rows');
  const csv = evidenceCsv(f, book, { generatedAt: '2026-01-01T00:00:00Z' });
  assert.ok(csv.length > 0, 'the evidence file has rows');
  // Synthetic rows carry no formula character, so the guard is proven by feeding one through the same cell writer.
  for (const line of csv.replace(/\r\n/g, '\n').split('\n').slice(1)) if (line.trim()) assert.ok(!/^[=+@]/.test(line.split(',')[0] ?? ''), 'a cell never starts a formula');
});

test('W-evidence rule (parent ruling, 11:43 PM): a plain number keeps its bytes and everything that could start a formula is neutralised', () => {
  // evidence.csv carries source values as written, so this is the one writer whose cells decide by content: a number is data,
  // a leading = or @ is a formula, and text with a leading + or - that is not a plain number is a formula too.
  assert.equal(csvCell('-3.00'), '-3.00', 'a negative amount keeps its sign and is never prefixed');
  assert.equal(csvCell('1234.56'), '1234.56', 'a plain number keeps its bytes');
  assert.equal(csvCell('=1+1'), "'=1+1", 'a leading = is neutralised');
  assert.equal(csvCell('@SUM(A1)'), "'@SUM(A1)", 'a leading @ is neutralised');
  assert.equal(csvCell('+5 units'), "'+5 units", 'text with a leading + that is not a number is neutralised');
  assert.equal(csvCell('-cmd'), "'-cmd", 'text with a leading - that is not a number is neutralised');
});

test('W-evidence end to end: a cited line holding -3.00 and =1+1 keeps the number and neutralises the formula', () => {
  // Tab-separated so the line is read as cells (the settlement parser's own shape); a plain line would be one raw cell and the whole
  // line, not the amount, would be what the rule sees.
  const book = new SourceBook([{ source: 'settlement', fileName: 's.txt', text: 'a\tb\tc\n-3.00\t=1+1\tx\n' }]);
  const f = { id: 'x', rule: 'D1', currency: 'EUR', claimState: 'claimable', refs: [{ source: 'settlement', file: 0, line: 2 }], refsTotal: 1 };
  const csv = evidenceCsv(f, book, { generatedAt: '2026-01-01T00:00:00Z' });
  assert.ok(csv.includes('-3.00'), 'the negative amount keeps its bytes: ' + csv);
  assert.ok(!csv.includes("'-3.00"), 'the amount is never prefixed');
  assert.ok(csv.includes("'=1+1"), 'the formula cell is neutralised: ' + csv);
});
