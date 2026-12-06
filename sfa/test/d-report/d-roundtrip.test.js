// Workstream D: round trip. Every number in an export must come back from the rows it cites.
// Expectations here are built from the generator's independent fault ledger and from the source
// text, never from the engine's own figures.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture, evidenceBlocks, findingWith, GEN_AT } from './d-helpers.js';
import {
  SourceBook, preflight, buildBundle, ExportIntegrityError, evidenceCsv, findingsCsv, lineAt,
  resolveTotals, refsOf, reproduceFinding, parseCsv, toMinor, numOrNull,
} from '../../src/report/index.js';

const { g, report, sources, book } = fixture();

const refKey = (r) => `${r.file}:${r.line}`;

test('the rows a finding cites are the rows the fault actually sits on (single file, independent ledger)', () => {
  const f = findingWith(report, 'D1');
  const ledger = g.ledger.find((x) => x.kind === 'fee_step');
  const want = new Set(ledger.rows.map(refKey));
  const got = new Set(refsOf(f, book).map(refKey));
  assert.equal(got.size, f.refsTotal);
  for (const k of want) assert.ok(got.has(k), `the finding does not cite ledger row ${k}`);
  assert.equal(got.size, want.size, 'the finding cites exactly the rows the fault sits on');
});

test('the fee figure rebuilds from the evidence CSV alone, using only the cells and the stated inputs', () => {
  const f = findingWith(report, 'D1');
  const refs = refsOf(f, book);
  const blocks = evidenceBlocks(evidenceCsv(f, book, { refs }));
  const header = blocks[0].header.slice(3);
  const at = (row, name) => row[3 + header.indexOf(name)];
  let gross = 0;
  const citedRows = blocks[0].rows.filter((_, i) => blocks[0].roles[i] === 'cited');
  for (const row of citedRows) {
    const q = numOrNull(at(row, 'quantity-purchased'));
    const amount = numOrNull(at(row, 'amount'));
    assert.ok(q > 0 && amount != null, 'a cited fee line must carry its quantity and amount');
    gross += q * (-amount / q - f.baselinePerUnit);
  }
  gross = Math.round(gross * 100) / 100;
  const declaredGross = f.grossMoney ?? f.money;
  assert.ok(Math.abs(gross - declaredGross) <= 0.011, `rebuilt ${gross} vs stated ${declaredGross}`);
  assert.equal(citedRows.length, refs.length);
});

test('the unclassified-lines figure rebuilds from its evidence rows', () => {
  const f = findingWith(report, 'D7');
  const refs = refsOf(f, book);
  const blocks = evidenceBlocks(evidenceCsv(f, book, { refs }));
  const header = blocks[0].header.slice(3);
  const sum = blocks[0].rows.reduce((a, row) => a + numOrNull(row[3 + header.indexOf('amount')]), 0);
  assert.equal(Math.round(sum * 100) / 100, f.netAmount);
  if (f.money != null) assert.equal(Math.round(-sum * 100) / 100, f.money); // the engine may state only the signed netAmount
});

test('the duplicate-lines figure rebuilds from one cited line and the stated row count', () => {
  const f = findingWith(report, 'D8');
  const refs = refsOf(f, book);
  const blocks = evidenceBlocks(evidenceCsv(f, book, { refs }));
  const header = blocks[0].header.slice(3);
  const amount = numOrNull(blocks[0].rows[0][3 + header.indexOf('amount')]);
  const rebuilt = Math.round(-amount * (f.refsTotal - 1) * 100) / 100;
  if (f.netAmount != null) assert.equal(Math.round(amount * (f.refsTotal - 1) * 100) / 100, f.netAmount);
  else assert.equal(rebuilt, f.money);
});

test('the reproducibility report says which figures rebuild and which need rows that are not cited', () => {
  const pre = preflight(report, book);
  const statuses = Object.fromEntries(pre.reproduction.map((r) => [r.rule, r.status]));
  assert.equal(statuses.D1, 'needs_uncited_rows', 'D1 nets fee reversals from rows it does not cite');
  assert.equal(statuses.D5, 'exact', 'D5 is priced with the stated earlier rate, so the cited rows rebuild the figure (was inputs_rounded before the rounding fix)');
  assert.equal(statuses.D7, 'exact');
  assert.equal(statuses.D8, 'exact');
  for (const r of pre.reproduction.filter((x) => x.status === 'needs_uncited_rows')) assert.ok(r.note.length > 20 && r.missing.length);
});

test('the bundle totals equal the claimable rows of findings.csv, in minor units', async () => {
  const b = await buildBundle(report, { generatedAt: GEN_AT, sources });
  const rows = parseCsv(new TextDecoder().decode(b.files.find((f) => f.name === 'findings.csv').bytes));
  const header = rows[0];
  const at = (r, n) => r[header.indexOf(n)];
  const json = JSON.parse(new TextDecoder().decode(b.files.find((f) => f.name === 'report.json').bytes));
  for (const [cur, buckets] of Object.entries(b.totals.byCurrency)) {
    const sum = rows.filter((r) => at(r, 'rule') !== 'TOTAL' && at(r, 'claim_state') === 'claimable' && at(r, 'currency') === cur)
      .reduce((a, r) => a + Number(at(r, 'money_minor') || 0), 0);
    assert.equal(sum, buckets.claimable.minor, `claimable ${cur}`);
    assert.equal(json.totals.byCurrency[cur].claimable.minor, buckets.claimable.minor);
  }
  void findingsCsv; void resolveTotals; void toMinor;
});

// ---- Negative cases: the bundle must refuse rather than ship something that cannot be traced.

function feeLine(text) {
  const lines = text.split('\n');
  const header = lines[0].split('\t').map((h) => h.trim());
  const i = header.indexOf('amount-description');
  const j = header.indexOf('quantity-purchased');
  const a = header.indexOf('amount');
  for (let k = 1; k < lines.length; k++) {
    const c = lines[k].split('\t');
    if (c[i] === 'FBAPerUnitFulfillmentFee' && numOrNull(c[a]) < 0 && numOrNull(c[j]) > 0) return { line: k + 1, amount: numOrNull(c[a]), qty: numOrNull(c[j]) };
  }
  throw new Error('no fee line in the fixture');
}

function tinyReport(finding) {
  return {
    schemaVersion: 2, ok: true, reliable: true, completenessChecked: true,
    findings: [finding], explained: [], unchecked: [], dataQuality: [],
    health: { files: [{ file: 0, rows: 10, summaryRows: 1, skipped: { badAmount: 0, badDate: 0, ambiguousDate: 0, shortLine: 0 }, convention: 'dot', truncated: false, settlementIds: ['SYN-SET-1'], reconcile: [{ settlementId: 'SYN-SET-1', status: 'ok' }] }], rejected: [], rulesRun: ['D1'], rulesNotRun: [], notes: [], dictionary: 'test', blindSpots: [], dataQuality: [] },
    params: {},
    totalsByCurrency: finding.currency && typeof finding.money === 'number' ? { [finding.currency]: finding.money } : {},
  };
}

test('a finding that cites a line that does not exist stops the bundle', async () => {
  const text = g.files[0];
  const f = { id: 'D1:X', rule: 'D1', kind: 'sku_fee_step', currency: 'EUR', money: 1, title: 't', formula: 'a formula that is long enough', doesNotProve: 'limits', claimState: 'claimable', assumptions: [], refs: [{ file: 0, line: 99999 }], refsTotal: 1, refsTruncated: false };
  const rep = tinyReport(f);
  const b = new SourceBook([{ source: 'settlement', fileName: 'settlement-1.txt', text }]);
  const pre = preflight(rep, b);
  assert.equal(pre.ok, false);
  assert.ok(pre.issues.some((i) => i.code === 'REF_NOT_FOUND' && i.severity === 'fatal'));
  await assert.rejects(() => buildBundle(rep, { generatedAt: GEN_AT, sources: [{ source: 'settlement', fileName: 'settlement-1.txt', text }] }), ExportIntegrityError);
});

test('an estimate that carries a charge figure stops the bundle', () => {
  const text = g.files[0];
  const fee = feeLine(text);
  const f = { id: 'D9:X', rule: 'D9', kind: 'tier_crossing', currency: 'EUR', money: 12, extraMoney: 12, title: 't', formula: 'a formula that is long enough', doesNotProve: 'limits', claimState: 'estimate_only', assumptions: [], refs: [{ file: 0, line: fee.line }], refsTotal: 1, refsTruncated: false };
  const pre = preflight(tinyReport(f), new SourceBook([{ source: 'settlement', fileName: 's.txt', text }]));
  assert.equal(pre.ok, false);
  assert.ok(pre.issues.some((i) => i.code === 'ESTIMATE_IN_CLAIMABLE'));
});

test('a claimable figure that its own rows do not support stops the bundle', () => {
  const text = g.files[0];
  const fee = feeLine(text);
  const unit = -fee.amount / fee.qty;
  const good = { id: 'D1:X', rule: 'D1', kind: 'sku_fee_step', currency: 'EUR', money: Math.round(fee.qty * 100) / 100, title: 't', formula: 'a formula that is long enough', doesNotProve: 'limits', claimState: 'claimable', assumptions: [], refs: [{ file: 0, line: fee.line }], refsTotal: 1, refsTruncated: false, baselinePerUnit: Math.round((unit - 1) * 10000) / 10000 };
  const b = new SourceBook([{ source: 'settlement', fileName: 's.txt', text }]);
  assert.equal(preflight(tinyReport(good), b).ok, true, 'the honest figure passes');
  const bad = { ...good, money: good.money + 5 };
  const pre = preflight(tinyReport(bad), b);
  assert.equal(pre.ok, false);
  assert.ok(pre.issues.some((i) => i.code === 'MONEY_NOT_REPRODUCIBLE'));
  void reproduceFinding;
});

// Ref provenance on a multi-file audit (2.9). The engine's refList used to stamp one file index on
// every row; the fix (feat/sfa-v2-a) cites each row's own file. This test holds either way and says
// which engine it is looking at, so it never passes by being skipped.
test('a multi-file audit is traced row by row once the engine cites each row own file', () => {
  const multi = fixture({ periodDays: 14 });
  const f = multi.report.findings.find((x) => x.rule === 'D5');
  assert.ok(f, 'the fixture has a D5 finding');
  const ledger = multi.g.ledger.find((x) => x.kind === 'referral_step');
  const ledgerFiles = [...new Set(ledger.rows.map((r) => r.file))];
  assert.ok(ledgerFiles.length > 1, 'the fault really sits in more than one file');
  const files = [...new Set(f.refs.map((r) => r.file))];
  const pre = preflight(multi.report, multi.book);
  if (files.length === 1) {
    // Engine without the fix: one file index for every row, so the money cannot be rebuilt and the
    // export refuses rather than quoting the wrong lines.
    assert.equal(pre.ok, false, 'an untraceable multi-file audit is refused');
    assert.ok(pre.issues.some((i) => i.code === 'MONEY_NOT_REPRODUCIBLE'));
  } else {
    // Engine with the fix: every row is cited in the file it lives in, and the export builds.
    assert.deepEqual(files.sort(), ledgerFiles.sort(), 'the refs span exactly the files the fault sits in');
    const cited = new Set(f.refs.map((r) => `${r.file}:${r.line}`));
    for (const row of ledger.rows) assert.ok(cited.has(`${row.file}:${row.line}`), `fault row ${row.file}:${row.line} is cited in its own file`);
    assert.ok(!pre.issues.some((i) => i.code === 'REF_NOT_FOUND'), pre.issues.map((i) => i.text).join(' | '));
    assert.ok(!pre.issues.some((i) => i.code === 'MONEY_NOT_REPRODUCIBLE'), pre.issues.map((i) => i.text).join(' | '));
  }
});

// Ref.fileName (2.9): a ref that names its file is quoted from the file it names. When the name and
// the file index disagree the export is refused, because the row would otherwise be quoted from a
// different file than the one the evidence claims.
test('a ref that names its file is quoted from that file, and a name/index disagreement is refused', () => {
  const f = findingWith(report, 'D1');
  const book2 = new SourceBook([
    { source: 'settlement', fileName: 'settlement-1.txt', text: g.files[0] },
    { source: 'settlement', fileName: 'settlement-2.txt', text: g.files[0] },
  ]);
  const base = refsOf(f, book2)[0];
  const named = { ...base, fileName: 'settlement-2.txt', file: 0 };
  const line = lineAt(book2, named);
  assert.equal(line.ok, true, 'the named file exists and the line is inside it');
  assert.equal(line.fileName, 'settlement-2.txt');
  assert.equal(line.raw, book2.byName('settlement-2.txt').lines[named.line - 1]);
  assert.ok(line.fileDisagreement, 'the disagreement is reported, not hidden');

  const tampered = { ...report, findings: report.findings.map((x) => (x.id === f.id ? { ...x, refs: [named], refsTotal: 1, refsTruncated: false } : x)) };
  const pre = preflight(tampered, book2);
  assert.equal(pre.ok, false);
  assert.ok(pre.issues.some((i) => i.code === 'REF_FILE_DISAGREES'), 'a ref that names one file and indexes another is fatal');

  const csv = evidenceCsv({ ...f, refs: [named], refsTotal: 1 }, book2, { refs: [named] });
  const blocks = evidenceBlocks(csv);
  assert.equal(blocks[0].header[1], 'file_name');
  const citedBlock = blocks.find((b) => b.roles.includes('cited'));
  assert.equal(citedBlock.rows[citedBlock.roles.indexOf('cited')][1], 'settlement-2.txt', 'the quoted row is labelled with the file it came from');

  const missing = { ...base, fileName: 'settlement-9.txt', file: 0 };
  assert.ok(lineAt(book2, missing).fileDisagreement, 'a name the audit does not hold is a disagreement too');
});

test('refs that agree on name and index are quoted once per file, in source order', () => {
  const f = findingWith(report, 'D1');
  const refs = refsOf(f, book).map((r) => ({ ...r, fileName: book.resolve(r.source, r.file).fileName }));
  const pre = preflight({ ...report, findings: [{ ...f, refs, refsTotal: refs.length }] }, book);
  assert.ok(!pre.issues.some((i) => i.code === 'REF_FILE_DISAGREES'), 'an agreeing name is not a disagreement');
  const blocks = evidenceBlocks(evidenceCsv(f, book, { refs }));
  assert.equal(new Set(blocks.map((b) => b.rows[0][1])).size, blocks.length, 'one block per file');
});
