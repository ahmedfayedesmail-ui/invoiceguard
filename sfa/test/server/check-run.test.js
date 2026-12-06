// The check run inside the app: uploaded settlement bytes in, a stored report and an evidence pack out.
// These tests use the app's own synthetic generator for the bytes (no real seller file is ever used), and they pin the promises the
// client page and the audit record rely on.
import test from 'node:test';
import assert from 'node:assert/strict';
import { generate } from '../../gen/generate.js';
import { runCheck, MAX_FILES, CHECK_BODY_LIMIT } from '../../src/server/check-run.js';
import { readZip } from '../../src/report/zip.js';
import { BUDGET } from '../../src/runtime/budget.js';

const OPTS = { seed: 7, days: 56, refundRate: 0, faults: [{ kind: 'fee_step', sku: 'SYN-SKU-002', day: 30, newFee: 800 }] };
const enc = (t) => new TextEncoder().encode(t);
const AT = '2026-12-05T09:00:00.000Z';
const syn = (opts = OPTS) => {
  const g = generate(opts);
  return { g, settlements: g.files.map((t) => ({ bytes: enc(t) })), feePreview: g.feePreview ? { bytes: enc(g.feePreview) } : null };
};

test('CR-1 a run stores the pack\'s own report.json: the screen and the pack cannot disagree', async () => {
  const { settlements, feePreview } = syn();
  const out = await runCheck({ settlements, feePreview, generatedAt: AT });
  assert.equal(out.ok, true, 'the run refused a file the engine accepts: ' + JSON.stringify(out).slice(0, 300));
  assert.ok(out.report.findings.length > 0, 'the run found nothing, so it proves nothing about the stored report');
  // The stored report is the pack's report.json, parsed back: same object, not a second shape built beside it.
  const zip = readZip(out.evidence.zip);
  const entry = zip.find((e) => e.name === 'report.json');
  assert.ok(entry, 'the pack has no report.json');
  assert.deepEqual(JSON.parse(new TextDecoder().decode(entry.bytes)), out.report);
  // The period is the range of days the files actually hold, and the totals are kept per currency.
  assert.match(out.periodId, /^\d{4}-\d{2}-\d{2}\.\.\d{4}-\d{2}-\d{2}$/, 'the period is not the range of days in the files: ' + out.periodId);
  assert.ok(Object.keys(out.report.totals.byCurrency).length > 0, 'the stored report has no per-currency totals');
  assert.ok(out.report.findings.every((f) => typeof f.title === 'string' && typeof f.claimState === 'string'), 'a stored finding has no sentence or no claim state');
  assert.ok(out.counts.rows > 0 && out.counts.findings === out.report.findings.length, 'the counts do not match the stored report');
});

test('CR-2 the seller\'s own file name never reaches the run\'s output, the record or the pack', async () => {
  const { settlements, feePreview } = syn();
  const named = settlements.map((s, i) => ({ ...s, name: 'Haddad-Store-settlement-' + (i + 1) + '.csv', filename: 'Haddad-Store-settlement-' + (i + 1) + '.csv' }));
  const out = await runCheck({ settlements: named, feePreview: { ...feePreview, name: 'Haddad-Store-fee-preview.csv' }, generatedAt: AT });
  assert.equal(out.ok, true);
  const whole = JSON.stringify({ report: out.report, inputs: out.inputs, periodId: out.periodId, runId: out.runId, evidenceNote: out.evidenceNote });
  assert.equal(whole.includes('Haddad'), false, 'a seller file name is in the stored report or its inputs');
  assert.ok(out.inputs.every((i) => /^settlement-\d+\.txt$|^fee-preview-1\.txt$/.test(i.fileName)), 'the stored inputs do not use neutral file names: ' + JSON.stringify(out.inputs.map((i) => i.fileName)));
  const zip = readZip(out.evidence.zip);
  assert.equal(new TextDecoder().decode(zip.find((e) => e.name === 'MANIFEST.txt').bytes).includes('Haddad'), false, 'a seller file name is in the pack manifest');
});

test('CR-3 a file the engine will not read is refused with the engine\'s own sentence, and nothing is returned to store', async () => {
  const out = await runCheck({ settlements: [{ bytes: enc('this is not a settlement report at all\njust some words\n') }], generatedAt: AT });
  assert.equal(out.ok, false, 'a file that is not a settlement report was accepted');
  assert.equal(typeof out.message, 'string');
  assert.ok(out.message.length > 20, 'the refusal has no sentence a person can act on: ' + out.message);
  assert.equal(out.report, undefined, 'a refused run returned a report');
  assert.equal(out.evidence, undefined, 'a refused run returned an evidence pack');
});

test('CR-4 no files, an empty file, and more files than one run takes are each refused before anything runs', async () => {
  const none = await runCheck({ settlements: [], generatedAt: AT });
  assert.equal(none.ok, false);
  assert.equal(none.code, 'NO_FILES');
  const empty = await runCheck({ settlements: [{ bytes: new Uint8Array(0) }], generatedAt: AT });
  assert.equal(empty.ok, false);
  assert.equal(empty.code, 'EMPTY_FILE');
  const { settlements } = syn();
  const many = await runCheck({ settlements: Array.from({ length: MAX_FILES + 1 }, () => settlements[0]), generatedAt: AT });
  assert.equal(many.ok, false);
  assert.equal(many.code, 'TOO_MANY_FILES');
  assert.equal(many.message.includes(String(MAX_FILES + 1)), true, 'the refusal does not say how many files arrived');
});

test('CR-5 a file over the declared size limit is refused on its bytes, before it is decoded', async () => {
  // The declared limit for one run, on the bytes: a file at the limit plus one byte is over it. The bytes are never read by the
  // engine, so the refusal comes back without a report and without an evidence pack.
  const over = new Uint8Array(BUDGET.maxFileBytes + 1);
  const out = await runCheck({ settlements: [{ bytes: over }], generatedAt: AT });
  assert.equal(out.ok, false);
  assert.equal(out.code, 'TOO_LARGE', 'the size refusal did not come from the declared budget: ' + JSON.stringify(out).slice(0, 200));
  assert.equal(out.report, undefined);
  assert.ok(CHECK_BODY_LIMIT > BUDGET.maxTotalBytes, 'the request limit leaves no room for the form around the files');
});

test('CR-6 the same files at the same moment give the same run id, and a later run gets its own', async () => {
  const a = syn();
  const b = syn();
  const one = await runCheck({ settlements: a.settlements, feePreview: a.feePreview, generatedAt: AT });
  const two = await runCheck({ settlements: b.settlements, feePreview: b.feePreview, generatedAt: AT });
  const later = await runCheck({ settlements: b.settlements, feePreview: b.feePreview, generatedAt: '2026-12-05T09:05:00.000Z' });
  assert.equal(one.runId, two.runId, 'the same files at the same moment produced two run ids');
  assert.notEqual(one.runId, later.runId, 'a later run reused the earlier run id, so a pack would be overwritten in place');
  assert.match(one.runId, /^run-[a-f0-9]{16}$/, 'the run id is not the shape the page and the store expect: ' + one.runId);
  // The evidence pack of a later run over the same files differs, because it carries its own generated-at time.
  assert.notEqual(one.evidence.sha256, later.evidence.sha256);
});
