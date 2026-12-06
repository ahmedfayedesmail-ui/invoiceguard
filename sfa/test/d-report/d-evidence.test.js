// Workstream D: the per-finding evidence pack. Synthetic data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture, evidenceBlocks, findingWith, GEN_AT } from './d-helpers.js';
import { SourceBook, evidencePack, evidenceCsv, caseText, claimStateOf, resolveTotals, refsOf } from '../../src/report/index.js';

const { g, report, sources, book } = fixture();

const sourceLine = (ref) => {
  const src = book.resolve(ref.source, ref.file);
  return src.lines[ref.line - 1];
};

test('evidence CSV leads with source,file_name,line and then quotes the original cells byte for byte', () => {
  let checkedRows = 0;
  for (const [i, f] of report.findings.entries()) {
    if (!(f.refs ?? []).length) continue;
    const blocks = evidenceBlocks(evidenceCsv(f, book, { refs: refsOf(f, book) }));
    assert.ok(blocks.length >= 1, `no block for ${f.id}`);
    for (const b of blocks) {
      assert.deepEqual(b.header.slice(0, 3), ['source', 'file_name', 'line']);
      const headerCells = b.header.slice(3);
      for (const row of b.rows) {
        assert.equal(row.length, b.header.length, `row width for ${f.id}`);
        const ref = { source: row[0], file: 0, line: Number(row[2]) };
        const src = book.byName(row[1]);
        assert.ok(src, `unknown file ${row[1]}`);
        const cells = src.lines[ref.line - 1].split('\t');
        headerCells.forEach((h, k) => {
          const want = cells[src.lines[0].split('\t').map((x) => x.trim()).indexOf(h)] ?? '';
          const got = row[3 + k] ?? '';
          if (got === want) return;
          // The only change ever allowed: an apostrophe in front of a cell that would start a formula.
          assert.equal(got, "'" + want, `cell changed for ${f.id} line ${ref.line} column ${h}`);
          assert.ok(!/^[+-]?\d/.test(want), 'a number is never changed');
        });
        checkedRows++;
      }
    }
    void i;
  }
  assert.ok(checkedRows > 50, `checked ${checkedRows} rows`);
});

test('a negative amount is quoted exactly as it appears in the file, with no apostrophe', () => {
  const f = findingWith(report, 'D1');
  const refs = refsOf(f, book);
  const blocks = evidenceBlocks(evidenceCsv(f, book, { refs }));
  const hdr = blocks[0].header.slice(3);
  const amountIdx = 3 + hdr.indexOf('amount');
  const negatives = blocks[0].rows.filter((r) => r[amountIdx].startsWith('-'));
  assert.ok(negatives.length > 0, 'the fixture has negative fee amounts');
  for (const r of negatives) {
    const src = book.byName(r[1]).lines[Number(r[2]) - 1].split('\t');
    const srcAmount = src[book.byName(r[1]).lines[0].split('\t').map((x) => x.trim()).indexOf('amount')];
    assert.equal(r[amountIdx], srcAmount, 'the amount cell is byte-identical to the source line');
  }
});

test('a cell that would start a spreadsheet formula is neutralised, and the number beside it is not', () => {
  const evil = '=HYPERLINK("http://x.invalid","a")';
  const files = g.files.map((t) => t.replaceAll('SYN-SKU-002', evil));
  const b2 = new SourceBook([{ source: 'settlement', fileName: 'settlement-1.txt', text: files[0] }]);
  const lines = files[0].split('\n');
  const lineNo = lines.findIndex((l) => l.includes(evil)) + 1;
  assert.ok(lineNo > 1, 'the hostile SKU is in the file');
  const ref = { source: 'settlement', file: 0, line: lineNo };
  const csv = evidenceCsv({ refs: [ref], formula: 'x'.repeat(20), doesNotProve: 'y' }, b2, { refs: [ref] });
  assert.ok(!/,=HYPERLINK/.test(csv), 'no cell starts with a raw equals sign');
  assert.ok(csv.includes("'=HYPERLINK"), 'the formula-like cell is prefixed');
  const blocks = evidenceBlocks(csv);
  const amountIdx = 3 + blocks[0].header.slice(3).indexOf('amount');
  for (const row of blocks[0].rows) assert.match(row[amountIdx], /^-?\d/);
});

test('case text carries the formula, the rows, the state and the limits, and says "Calculated difference" only when claimable', () => {
  for (const f of report.findings) {
    const { text } = evidencePack(report, f, sources, { rank: 1, state: claimStateOf(f) });
    assert.ok(text.includes('How it is calculated: '), f.id);
    assert.ok(text.includes('Limits of this evidence: '), f.id);
    assert.ok(text.includes(f.doesNotProve.slice(0, 40)), f.id);
    assert.ok(text.includes(`Claim state: ${claimStateOf(f)}`), f.id);
    const claimable = claimStateOf(f) === 'claimable';
    assert.equal(text.includes('Calculated difference:'), claimable, `wrong money wording for ${f.id} (${claimStateOf(f)})`);
    if (!claimable && typeof f.money === 'number') assert.ok(text.includes('not money we can point to in your files as it stands'), f.id);
    assert.ok(text.includes('Next step: '), f.id);
  }
});

test('case text for a listing-only finding carries no claim figure and asks a question rather than claiming money', () => {
  const f = { ...findingWith(report, 'D7'), marketplace: 'Amazon.com' }; // a store with a verified route (routes.js); a blank or unknown store prints no route
  const { text } = evidencePack(report, f, sources, { rank: 1, state: claimStateOf(f) });
  assert.ok(!text.includes('Calculated difference:'));
  assert.ok(text.includes('Next step: '));
  assert.ok(text.includes('What to ask for: Line classification question'), text.split('\n').filter((l) => l.startsWith('What to ask')).join());
  const blank = evidencePack(report, { ...f, marketplace: null }, sources, { rank: 1, state: claimStateOf(f) }).text;
  assert.ok(!blank.includes('What to ask for:'), 'a blank marketplace prints no route: we cannot name the store');
});

test('a finding that cites a fee preview row gets a block under that file\'s own header', () => {
  const f = {
    id: 'X:1', rule: 'D4', kind: 'charged_vs_preview', currency: 'EUR', money: 1, title: 't',
    formula: 'a formula long enough', doesNotProve: 'not proof of anything', refs: [{ source: 'fee_preview', file: 0, line: 2 }],
    refsTotal: 1, claimState: 'needs_review', assumptions: [],
  };
  const blocks = evidenceBlocks(evidenceCsv(f, book));
  assert.equal(blocks[0].rows[0][0], 'fee_preview');
  assert.equal(blocks[0].rows[0][1], 'fee-preview.txt');
  assert.ok(blocks[0].header.includes('expected-domestic-fulfilment-fee-per-unit'), 'the preview header is used');
});

test('a finding that cites no rows still gets a readable evidence file that says so', () => {
  const f = { id: 'D3:x', rule: 'D3', kind: 'dimension_mismatch', refs: [], refsTotal: 0, money: null, title: 't', formula: 'a formula long enough', doesNotProve: 'x', claimState: 'listing_only' };
  const csv = evidenceCsv(f, book);
  assert.ok(csv.includes('cites no rows'));
  assert.equal(evidenceBlocks(csv).length, 1);
});

test('the case text is deterministic', () => {
  const f = report.findings[0];
  const a = caseText(report, f, book, { rank: 1, state: claimStateOf(f), nextStep: null });
  const b = caseText(report, f, book, { rank: 1, state: claimStateOf(f), nextStep: null });
  assert.equal(a, b);
  assert.ok(a.includes('evidence-1.csv'));
  void GEN_AT; void resolveTotals;
});
