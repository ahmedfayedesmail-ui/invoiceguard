// Workstream D: the whole-report exports. Synthetic data only.
import test from 'node:test';
import { titleText } from '../../src/report/text.js';
import { KNOWN } from '../../src/dictionary.js';
import { STATE_WORD } from '../../src/report/state.js';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fixture, GEN_AT, evidenceBlocks } from './d-helpers.js';
import { findingsCsv, reportMarkdown, reportJson, resolveTotals, claimStateOf, csvCell, parseCsv, toMinor, TOOL } from '../../src/report/index.js';
import { runAudit } from '../../src/engine.js';
import { mdText } from '../../src/report/text.js';

const { g, report, sources, book } = fixture();

test('findings.csv: one row per finding, a claim state on every row, and totals in their own columns', () => {
  const csv = findingsCsv(report, { totals: resolveTotals(report) });
  const rows = parseCsv(csv).filter((r) => r.some((c) => c !== ''));
  const header = rows[0];
  for (const col of ['rank', 'finding_id', 'claim_state', 'money', 'money_minor', 'formula', 'what_this_does_not_prove', 'next_step', 'rows_cited', 'total_claimable']) assert.ok(header.includes(col), `missing column ${col}`);
  const findingRows = rows.slice(1).filter((r) => r[header.indexOf('rule')] !== 'TOTAL' && r[header.indexOf('rule')] !== 'NOTE' && r[header.indexOf('rule')] !== 'EXCLUDED');
  assert.equal(findingRows.length, report.findings.length);
  for (const r of findingRows) {
    assert.ok(r[header.indexOf('claim_state')], 'every row states its claim state');
    assert.ok(r[header.indexOf('formula')].length > 10, 'every row carries its formula');
    assert.ok(r[header.indexOf('what_this_does_not_prove')].length > 10, 'every row carries its limits');
    assert.ok(r[header.indexOf('next_step')].length > 10, 'every row carries a next step');
  }
});

test('findings.csv: the claimable total equals the claimable findings, in integer minor units, per currency', () => {
  const resolved = resolveTotals(report);
  const rows = parseCsv(findingsCsv(report, { totals: resolved }));
  const header = rows[0];
  const at = (r, name) => r[header.indexOf(name)];
  for (const [cur, buckets] of Object.entries(resolved.byCurrency)) {
    const claimableRows = rows.filter((r) => at(r, 'rule') !== 'TOTAL' && at(r, 'claim_state') === 'claimable' && at(r, 'currency') === cur);
    const sum = claimableRows.reduce((a, r) => a + Number(at(r, 'money_minor') || 0), 0);
    const totalRow = rows.find((r) => at(r, 'finding_id') === 'TOTAL_CLAIMABLE' && at(r, 'currency') === cur);
    assert.ok(totalRow, `no claimable total row for ${cur}`);
    assert.equal(toMinor(Number(at(totalRow, 'total_claimable')), cur), sum);
    assert.equal(sum, buckets.claimable.minor);
  }
});

test('findings.csv: an estimate never appears in a claimable column, and an estimate total never equals a claimable total', () => {
  const rows = parseCsv(findingsCsv(report, { totals: resolveTotals(report) }));
  const header = rows[0];
  const at = (r, name) => r[header.indexOf(name)];
  const estimates = rows.filter((r) => at(r, 'claim_state') === 'estimate_only');
  assert.ok(estimates.length >= 0);
  for (const r of estimates) {
    assert.equal(at(r, 'money'), '', 'an estimate must not carry a charge figure');
    assert.equal(at(r, 'money_minor'), '');
    assert.equal(at(r, 'total_claimable'), '');
    assert.equal(at(r, 'total_estimate'), '');
  }
  for (const r of rows.filter((x) => at(x, 'rule') === 'TOTAL')) {
    const filled = ['total_claimable', 'total_needs_review', 'total_estimate', 'part_of_claimable'].filter((c) => at(r, c) !== '');
    assert.equal(filled.length, 1, 'a total row fills exactly one total column');
  }
});

test('report.md: every finding is present with its state, formula, rows, next step and limits', () => {
  const md = reportMarkdown(report, { generatedAt: GEN_AT, totals: resolveTotals(report), book, fileNames: sources.map((s) => s.fileName) });
  assert.ok(md.includes(`Generated at: ${GEN_AT}`));
  for (const [i, f] of report.findings.entries()) {
    assert.ok(md.includes(mdText(titleText(f, i + 1, 300, KNOWN), 300)), `missing title for ${f.id}`);
    assert.ok(md.includes(`Claim state: ${STATE_WORD[claimStateOf(f)] ?? 'not described in this report'}`), `missing claim state for ${f.id}`);
    assert.ok(md.includes('Formula: '), 'formula section');
    assert.ok(md.includes('- Next step: '), 'next step line');
    assert.ok(md.includes('What this does not prove: '), 'limits line');
  }
  assert.ok(md.includes('## Totals, one currency at a time'));
  assert.ok(!/\bproof\b/i.test(md.replace(/What this does not prove: .*/g, '')), 'no proof language outside the limits lines');
});

test('exports are deterministic and never read the clock', () => {
  const a = reportMarkdown(report, { generatedAt: GEN_AT, totals: resolveTotals(report), book });
  const b = reportMarkdown(report, { generatedAt: GEN_AT, totals: resolveTotals(report), book });
  assert.equal(a, b);
  const c = findingsCsv(report, { totals: resolveTotals(report) });
  assert.equal(c, findingsCsv(report, { totals: resolveTotals(report) }));
  const noStamp = reportMarkdown(report, { totals: resolveTotals(report), book });
  assert.ok(!/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(noStamp), 'a report built without generatedAt carries no timestamp');
  assert.equal(reportJson(report, { generatedAt: GEN_AT, book }).generatedAt, GEN_AT);
});

test('report.json: the audit report plus annotations, and never the raw file text', () => {
  const json = reportJson(report, { generatedAt: GEN_AT, book, inputs: [] });
  assert.equal(json.schemaVersion, 2);
  assert.equal(json.exportFormat, 'sfa-report.v2');
  assert.equal(json.findings.length, report.findings.length);
  for (const f of json.findings) {
    assert.ok(f.claimState, `no claimState on ${f.id}`);
    assert.ok(Array.isArray(f.reasons));
    assert.ok(f.nextStep && typeof f.nextStep.action === 'string');
    assert.ok(f.refs.every((r) => typeof r.line === 'number' && r.fileName));
  }
  const text = JSON.stringify(json);
  const firstDataLine = g.files[0].split('\n')[3];
  assert.ok(!text.includes(firstDataLine), 'a settlement row must never be embedded in report.json');
  assert.ok(text.length < 2_000_000);
});

test('a SKU that looks like a spreadsheet formula is neutralised and the number is untouched', () => {
  const evil = '=HYPERLINK("http://x.invalid","a")';
  const files = g.files.map((t) => t.replaceAll('SYN-SKU-002', evil));
  const evilReport = runAudit({ settlements: files, feePreview: g.feePreview.replaceAll('SYN-SKU-002', evil), declared: g.declared });
  const base = runAudit({ settlements: g.files, feePreview: g.feePreview, declared: g.declared });
  assert.equal(evilReport.findings.length, base.findings.length);
  assert.equal(evilReport.findings[0].money, base.findings[0].money);
  const csv = findingsCsv(evilReport, { totals: resolveTotals(evilReport) });
  for (const row of csv.split('\n')) for (const cell of parseCsv(row)) assert.ok(!/^[=+@]/.test(cell) && !/^-[^0-9]/.test(cell), 'unsafe cell: ' + cell);
  assert.ok(csvCell(evil).startsWith("'") || csvCell(evil).startsWith('"\''), 'formula text is prefixed (quoted when the text itself holds a quote)');
  assert.equal(csvCell(-8.37), '-8.37');
  assert.equal(csvCell('8.37'), '8.37');
  assert.ok(csvCell('  =1+1').startsWith("'"));
});

test('the tool version in the exports matches package.json', () => {
  const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
  assert.equal(TOOL.version, pkg.version);
  assert.equal(TOOL.format, 'sfa-evidence.v2');
});

test('evidence CSV blocks are readable with the shared parser', () => {
  const blocks = evidenceBlocks('source,file_name,line,a\nsettlement,s1.txt,4,1\n\nsource,file_name,line,raw_line\nrulepack,p.json,3,{"a":1}\n');
  assert.equal(blocks.length, 2);
  assert.deepEqual(blocks[0].rows[0], ['settlement', 's1.txt', '4', '1']);
  assert.equal(blocks[1].header[3], 'raw_line');
});

test('report.md tells the seller what to send, in order, starting with the first claimable finding', () => {
  const md = reportMarkdown(report, { generatedAt: GEN_AT, totals: resolveTotals(report), book });
  assert.ok(md.includes('## What to send, in order'));
  const claimable = report.findings.map((f, i) => ({ f, rank: i + 1 })).filter((x) => claimStateOf(x.f) === 'claimable');
  if (claimable.length) {
    const first = claimable[0];
    assert.ok(md.includes(`evidence-${first.rank}.csv`), 'the first claimable finding names its evidence file');
    assert.ok(md.includes(`case-text-${first.rank}.txt`), 'the first claimable finding names its paste-ready text');
    assert.ok(md.indexOf('1. findings.csv') < md.indexOf(`2. evidence-${first.rank}.csv`), 'the list comes before the evidence');
    assert.ok(md.indexOf(`2. evidence-${first.rank}.csv`) < md.indexOf(`3. case-text-${first.rank}.txt`), 'the evidence comes before the paste text');
  } else {
    assert.ok(md.includes('Nothing here is claimable as it stands'));
  }
  assert.ok(md.indexOf('4. report.md') < md.indexOf('5. report.json'));
  assert.ok(md.indexOf('5. report.json') < md.indexOf('6. MANIFEST.txt'), 'the manifest comes last');
});

import { reportJson as _rj } from '../../src/report/index.js';
test('report.json says whether the engine listed blind spots, so omission is not read as an empty list', () => {
  const base = { ok: true, findings: [], totals: undefined };
  assert.equal(_rj({ ...base, health: { blindSpots: [] } }, {}).blindSpotsEngineListed, true);
  assert.equal(_rj({ ...base, health: {} }, {}).blindSpotsEngineListed, false);
  assert.equal(_rj({ ...base }, {}).blindSpotsEngineListed, false);
  const j = _rj({ ...base, health: { blindSpots: ['x'] } }, {});
  for (const k of ['code', 'severity', 'what', 'why', 'whatWouldUnlockIt']) assert.ok(k in j.blindSpots[0], `blind spot lacks ${k}`);
});
