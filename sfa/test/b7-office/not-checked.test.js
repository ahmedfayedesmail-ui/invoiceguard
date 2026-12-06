// (A) "Not checked" ledger: a first-class, structured report output naming every file, period,
// market, rule and row class the run did not check or could not check, with the reason. Never
// silent: a run whose report lacks the blocks the ledger reads is itself an entry. Synthetic only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { generate } from '../../gen/generate.js';
import { runAudit } from '../../src/engine.js';
import { SourceBook } from '../../src/report/sources.js';
import { notCheckedLedger, notCheckedLines, notCheckedCsv, NOT_CHECKED_FORMAT } from '../../src/office/not-checked.js';

const SCOPES = ['run', 'file', 'period', 'market', 'rule', 'row_class'];

function esRun() {
  const g = generate({ seed: 41, periodDays: 56, faults: [{ kind: 'fee_step', sku: 'SYN-SKU-002', day: 20, newFee: 1100 }], marketplace: 'Amazon.es (SYNTHETIC)' });
  const input = { settlements: g.files, feePreview: g.feePreview, declared: g.declared };
  const report = runAudit(input);
  const sources = g.files.map((text, i) => ({ source: 'settlement', fileName: `settlement-${i + 1}.txt`, text }));
  return { g, report, book: new SourceBook(sources) };
}

test('a normal run yields a structured ledger: every rule that did not run is named with its reason', () => {
  const { report, book } = esRun();
  const led = notCheckedLedger(report, book);
  assert.equal(led.format, NOT_CHECKED_FORMAT);
  assert.equal(led.complete, true);
  assert.ok(Array.isArray(led.entries));
  for (const e of led.entries) {
    assert.ok(SCOPES.includes(e.scope), `unknown scope ${e.scope}`);
    assert.ok(typeof e.reason === 'string' && e.reason.length > 0, 'an entry with no reason');
  }
  // every rule the engine listed as not run appears as a rule entry, deduped
  const notRun = (report.health.rulesNotRun ?? []).flatMap((x) => x.rules.map((r) => ({ r, reason: x.reason })));
  for (const { r } of notRun) assert.ok(led.entries.some((e) => e.scope === 'rule' && e.subject.startsWith(r)), `rule ${r} not run but absent from the ledger`);
  const keys = led.entries.map((e) => `${e.scope}|${e.subject}|${e.reason}`);
  assert.equal(new Set(keys).size, keys.length, 'duplicate ledger entries');
  // deterministic: same report, same ledger
  assert.equal(JSON.stringify(notCheckedLedger(report, book)), JSON.stringify(led));
  // counts agree with entries
  assert.equal(led.counts.total, led.entries.length);
  assert.equal(Object.values(led.counts.byScope).reduce((a, b) => a + b, 0), led.entries.length);
});

test('a store with no verified claim route is a market entry (ES synthetic)', () => {
  const { report, book } = esRun();
  const led = notCheckedLedger(report, book);
  const mk = led.entries.filter((e) => e.scope === 'market');
  assert.ok(mk.some((e) => /ES/.test(e.subject) && /route/i.test(e.reason)), `no market entry for ES: ${JSON.stringify(mk)}`);
});

test('an unread file is a file entry under its neutral name, with the parser reason; the upload name never appears', () => {
  const { report, book } = esRun();
  const rep2 = { ...report, filesNotRead: [{ file: 1, error: 'NOT_TSV' }], health: { ...report.health, rejected: [{ file: 1, error: 'NOT_TSV', message: 'The file is not tab-separated.' }] } };
  const led = notCheckedLedger(rep2, book);
  const f = led.entries.find((e) => e.scope === 'file' && /settlement-2/.test(e.subject));
  assert.ok(f, `no file entry: ${JSON.stringify(led.entries.filter((e) => e.scope === 'file'))}`);
  assert.match(f.reason, /not tab-separated/);
  assert.ok(!/AmazonSettlementReport/i.test(JSON.stringify(led)));
});

test('rows that could not be read are row_class entries with counts and reasons', () => {
  const { report, book } = esRun();
  const rep2 = { ...report, rowsSkippedByFile: [{ file: 0, total: 3, badAmount: 2, badDate: 1 }] };
  const led = notCheckedLedger(rep2, book);
  const rc = led.entries.filter((e) => e.scope === 'row_class' && /settlement-1/.test(e.subject));
  assert.ok(rc.some((e) => /2/.test(e.subject + e.reason) && /amount/i.test(e.reason)), JSON.stringify(rc));
  assert.ok(rc.some((e) => /date/i.test(e.reason)), JSON.stringify(rc));
});

test('rule and SKU holds from the engine (unchecked) are rule entries; a held file is a file entry', () => {
  const { report, book } = esRun();
  const rep2 = {
    ...report,
    unchecked: [{ rule: 'D9', sku: 'SYN-SKU-002', reason: 'No valid fee table was loaded for this marketplace.' }],
    reliable: false,
    findings: report.findings.map((f, i) => (i === 0 ? { ...f, claimState: 'unreliable_file', claimable: false } : f)),
  };
  const led = notCheckedLedger(rep2, book);
  assert.ok(led.entries.some((e) => e.scope === 'rule' && /D9/.test(e.subject) && /fee table/i.test(e.reason)));
  assert.ok(led.entries.some((e) => e.scope === 'file' && /add up|completeness/i.test(e.reason)), 'an unreliable or unverified file is not in the ledger');
});

test('a report without a coverage block is never silent: the ledger says the run did not state what it checked', () => {
  const led = notCheckedLedger({ ok: true, findings: [], health: {} }, null);
  assert.equal(led.complete, false);
  assert.ok(led.entries.some((e) => e.scope === 'run' && /did not say|did not state/i.test(e.reason)));
  const text = notCheckedLines(led).join('\n');
  assert.match(text, /did not (say|state)/i);
  assert.match(text, /covering everything/i);
});

test('a report with nothing unchecked says so explicitly, with the standing caveat', () => {
  const led = notCheckedLedger({ ok: true, findings: [], coverage: { filesRead: [0], rowsRead: 10 }, health: { rulesNotRun: [] }, unchecked: [], blindSpots: [], completenessChecked: true, reliable: true }, null);
  assert.equal(led.entries.length, 0);
  const text = notCheckedLines(led).join('\n');
  assert.match(text, /reported nothing it could not check/i);
  assert.match(text, /does not show that the charges/i);
});

test('dates outside the period the tool holds rules for are period entries', () => {
  const { report, book } = esRun();
  const rep2 = { ...report, coverage: { ...report.coverage, dateRange: { first: '2024-01-01', last: '2026-10-30' }, rulesPeriod: { from: '2026-01-01', to: '2026-12-31' } } };
  const led = notCheckedLedger(rep2, book);
  assert.ok(led.entries.some((e) => e.scope === 'period' && /before 2026-01-01/.test(e.reason)), JSON.stringify(led.entries.filter((e) => e.scope === 'period')));
});

test('the ledger renders to markdown grouped by scope and to CSV; hostile text is neutralised', () => {
  const { report, book } = esRun();
  const rep2 = { ...report, unchecked: [{ rule: 'D7', reason: '=cmd|/c calc!A1 hostile <b>text</b>' }] };
  const led = notCheckedLedger(rep2, book);
  const md = notCheckedLines(led).join('\n');
  assert.match(md, /what (this run|was) (did|was) not (check|checked)/i);
  const csv = notCheckedCsv(led);
  assert.match(csv.split('\n')[0], /^scope,subject,reason$/);
  const row = csv.split('\n').find((l) => l.includes('cmd'));
  assert.ok(row, 'hostile reason missing from CSV');
  assert.ok(row.includes("'="), `formula cell not neutralised: ${row}`);
  // HTML in a CSV cell or a textContent-rendered line is inert text; the repo convention is to
  // strip control characters (clean) and neutralise formulas (csvCell), not to strip markup.
  assert.ok(!/[\u0000-\u0008]/.test(csv), 'a control character survived');
  // no verdict words in the ledger's own prose
  for (const bad of ['Amazon owes', 'guarantee', 'certified', 'proven correct']) assert.ok(!new RegExp(bad, 'i').test(md + csv), `verdict phrase: ${bad}`);
});
