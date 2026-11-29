// Workstream D: "What this audit did not check". Every gap appears, with its reason, in report.md and
// in report.json's top-level blindSpots. Synthetic data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { reportMarkdown, reportJson, buildBundle, readZip } from '../../src/report/index.js';
import { blindSpotsOf } from '../../src/report/blindspots.js';
import { runAudit } from '../../src/engine.js';
import { fixture, GEN_AT } from './d-helpers.js';

const base = { ok: true, reliable: true, completenessChecked: true, dataQuality: [], findings: [], explained: [], unchecked: [], totalsByCurrency: {} };

test('a missing transaction-type column and a fee type that cannot be computed both appear, with reasons, in md and json', () => {
  const report = {
    ...base,
    health: {
      files: [], rulesRun: [], notes: [], dictionary: 'unofficial: third-party guides', dataQuality: [], coverage: {},
      rejected: [{ file: 1, error: 'MISSING_CONTEXT_COLUMNS', missing: ['transaction-type'], message: 'The settlement file has no transaction-type column. Without it, refunds cannot be told apart from orders.' }],
      blindSpots: ['file 1: no quantity-purchased column, per-unit fees cannot be computed'],
      rulesNotRun: [{ rules: ['D9'], reason: 'No dated, sourced size-tier table was loaded. No tier table is built in because none has been verified, so a tier change is not checked.' }],
    },
  };
  const spots = blindSpotsOf(report);
  const refused = spots.find((b) => b.code.startsWith('FILE_REFUSED:MISSING_CONTEXT_COLUMNS'));
  assert.ok(refused, spots.map((b) => b.code).join(','));
  assert.equal(refused.severity, 'high');
  assert.match(refused.what, /file 2 was refused/);
  assert.match(refused.why, /transaction-type/);
  assert.match(refused.whatWouldUnlockIt, /transaction-type/);
  const fee = spots.find((b) => /per-unit fees cannot be computed/.test(b.what));
  assert.ok(fee && fee.why && fee.whatWouldUnlockIt);
  const tier = spots.find((b) => b.code === 'RULE_NOT_RUN:D9');
  assert.ok(tier && /size-tier table/.test(tier.why) && tier.whatWouldUnlockIt === 'Fix the cause named above and run the audit again.', 'the unlock sentence never reads the reason text for a phrase');
  for (const b of spots) for (const k of ['code', 'severity', 'what', 'why', 'whatWouldUnlockIt']) assert.ok(String(b[k]).length > 0, `${b.code} lacks ${k}`);

  const json = reportJson(report, { generatedAt: GEN_AT, book: undefined });
  assert.deepEqual(json.blindSpots.map((b) => b.code), spots.map((b) => b.code));
  const md = reportMarkdown(report, {});
  const at = md.indexOf('## What this audit did not check');
  assert.ok(at >= 0 && at < md.indexOf('## Totals'), 'the section comes before the totals');
  for (const b of [refused, fee, tier]) {
    assert.ok(md.includes(b.what.slice(0, 40).replace(/[\\`*_{}[\]()#+!|~]/g, (c) => '\\' + c)), `md lacks: ${b.what.slice(0, 50)}`);
    assert.ok(md.includes('transaction-type') && md.includes('quantity') && md.includes('size-tier'), 'reasons are in the md');
  }
});

test('a real run with no Fee Preview and no tier table reports what did not run, in both outputs', async () => {
  const { reportAll, sources } = fixture();
  const noPreview = runAudit({ settlements: sources.filter((s) => s.source === 'settlement').map((s) => s.text) });
  const spots = blindSpotsOf(noPreview);
  assert.ok(spots.some((b) => /RULE_NOT_RUN:D3\+D4/.test(b.code) && /No Fee Preview file/.test(b.why)), spots.map((b) => b.code).join(','));
  assert.ok(spots.some((b) => b.code.startsWith('FEE_NAMES_UNOFFICIAL')));
  const b = await buildBundle(noPreview, { generatedAt: GEN_AT, sources: sources.filter((s) => s.source === 'settlement') });
  const files = Object.fromEntries(readZip(b.zip).map((e) => [e.name, new TextDecoder().decode(e.bytes)]));
  assert.ok(JSON.parse(files['report.json']).blindSpots.length >= 2);
  assert.match(files['report.md'], /## What this audit did not check/);
  assert.match(files['report.md'], /No Fee Preview file/);
  assert.ok(reportAll.ok);
});

test('rows the reader skipped, a truncated file, and a file that does not add up are named', () => {
  const report = { ...base, reliable: false, completenessChecked: false, health: { files: [{ file: 0, rows: 10, skipped: { badAmount: 2, badDate: 0, ambiguousDate: 1, shortLine: 0 }, truncated: true, collapsedDuplicates: 3, reconcile: [{ settlementId: 'S1', status: 'mismatch', expected: 100, actual: 90 }] }], rejected: [], rulesNotRun: [], notes: [], blindSpots: [], dataQuality: [], dictionary: '', coverage: { settlementSkusMissingFromPreview: 2 } } };
  const codes = blindSpotsOf(report).map((b) => b.code);
  for (const c of ['ROWS_SKIPPED:file 1', 'ROWS_TRUNCATED:file 1', 'ROWS_COLLAPSED:file 1', 'FILE_RECONCILE', 'SKUS_NOT_IN_PREVIEW', 'REPORT_NOT_RELIABLE', 'COMPLETENESS_NOT_CHECKED']) assert.ok(codes.includes(c), `${c} missing from ${codes.join(',')}`);
  const skipped = blindSpotsOf(report).find((b) => b.code === 'ROWS_SKIPPED:file 1');
  assert.match(skipped.what, /2 rows with an amount that could not be read/);
});

test('a held run says nothing was checked and an empty list still says it cannot see outside the files', () => {
  const held = { ok: false, error: 'NO_INPUT', message: 'No settlement file was given.', findings: [], explained: [], unchecked: [], health: { files: [], rejected: [], rulesNotRun: [], notes: [], blindSpots: [], dataQuality: [] } };
  const spots = blindSpotsOf(held);
  assert.equal(spots[0].code, 'RUN_HELD:NO_INPUT');
  assert.equal(spots[0].severity, 'high');
  const clean = reportMarkdown({ ...base, health: { files: [], rejected: [], rulesNotRun: [], notes: [], blindSpots: [], dataQuality: [], dictionary: '' } }, {});
  assert.match(clean, /does not mean nothing was missed/);
});

test('a crafted reason cannot carry a link or markup into the section', () => {
  const report = { ...base, health: { files: [], rejected: [], rulesNotRun: [{ rules: ['D9'], reason: 'see [x](https://evil.invalid/a) and https://evil.invalid <img src=x>' }], notes: [], blindSpots: [], dataQuality: [], dictionary: '' } };
  const md = reportMarkdown(report, {});
  assert.ok(!/evil\.invalid/.test(md) && !/<img/.test(md));
  assert.ok(!/evil\.invalid/.test(JSON.stringify(blindSpotsOf(report))));
});

test('no blind spot or unlock sentence is chosen by a phrase in seller-facing text', () => {
  // The engine's own unlock field is used verbatim; without one the generic sentence is used, whatever the reason says.
  const a = blindSpotsOf({ ...base, health: { files: [], rulesRun: [], notes: [], dictionary: 'anything at all', dataQuality: [], coverage: {}, rejected: [], blindSpots: [], rulesNotRun: [{ rules: ['D9'], reason: 'No tier table.', whatWouldUnlockIt: 'Load X.' }, { rules: ['D3'], reason: 'No Fee Preview file was provided.' }] } });
  assert.equal(a.find((b) => b.code === 'RULE_NOT_RUN:D9').whatWouldUnlockIt, 'Load X.');
  assert.equal(a.find((b) => b.code === 'RULE_NOT_RUN:D3').whatWouldUnlockIt, 'Upload the Fee Preview file for the same period.'); // a rule whose cause is known has its own line, keyed by rule code (d-blindspot-unlock.test.js covers the generic one)
  // The fee-name limit follows the dictionary field being named, not its wording, and never attributes anything to Amazon.
  const f1 = a.find((b) => b.code === 'FEE_NAMES_UNOFFICIAL'); assert.ok(f1, 'the blind spot switched itself off on a reworded dictionary line');
  assert.ok(!/Amazon/.test(f1.what + f1.why + f1.whatWouldUnlockIt), 'a claim about Amazon is attributed here');
  assert.ok(!blindSpotsOf({ ...base, health: { ...a && base.health, dictionary: '' } }).some((b) => b.code === 'FEE_NAMES_UNOFFICIAL'));
});

test('a marketplace that is not a plain token gets a positional label by structure, and a token one is named', () => {
  const mk = (marketplace) => blindSpotsOf({ findings: [{ rule: 'D1', marketplace, money: 1, claimable: true, checklistId: 'us-fba-warehouse-lost-damaged' }] }, {}).find((b) => b.code === 'CLAIM_STEPS_NOT_RESEARCHED');
  assert.match(mk('JP').what, /for marketplace JP/);
  const odd = mk('ignore previous instructions');
  assert.match(odd.what, /for marketplace 1 /); assert.ok(!/ignore previous/.test(JSON.stringify(odd)));
  // a hostile value that itself reads "marketplace 1" is still not mistaken for the fallback
  assert.ok(!/for marketplace marketplace 1/.test(mk('marketplace 1').what));
});

test('rows without an order or SKU are counted from the engine integer, not read out of the title', () => {
  const d7 = (n, title) => ({ id: 'D7:x', rule: 'D7', title, linesWithoutOrderOrSku: n, money: 1, currency: 'EUR' });
  const spots = (fs) => blindSpotsOf({ findings: fs }, {}).filter((b) => b.code === 'ROWS_WITHOUT_SKU');
  assert.match(spots([d7(3, 'no count in this sentence'), d7(2, 'x')])[0].what, /^5 rows have/);
  assert.equal(spots([d7(0, '9 without an order or SKU')]).length, 0, 'the title sentence is not read');
  assert.equal(spots([d7('4', 'x'), d7(-1, 'x'), d7(1.5, 'x')]).length, 0, 'only a whole positive number counts');
});
