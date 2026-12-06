// finding_key must be a function of the finding's identity and nothing else: the same unchanged input exported twice must produce the
// same key for the same row. That is the claim the CSV contract makes to a client matching Monday's export to Tuesday's, and until it is
// measured it is only a claim. This test also serves the cross-export check the second lane runs: match rows on the identity tuple
// (rule, field_id, currency, sku, first_posted_date) and require the keys to agree.
import test from 'node:test';
import assert from 'node:assert/strict';
import { findingsCsv, nextStepsCsv, buildBundle, readZip } from '../../src/report/index.js';
import { parseCsv } from '../../src/report/csv.js';
import { SourceBook } from '../../src/report/sources.js';
import { keyOf } from '../../src/report/text.js';
import { feeTypeOf } from '../../src/report/fee-types.js';
import { fixture, GEN_AT } from './d-helpers.js';

const BOOK = new SourceBook([]);
const rows = (csv) => { const r = parseCsv(csv); const h = r[0]; return r.slice(1).map((cells) => Object.fromEntries(h.map((k, i) => [k, cells[i] ?? '']))).filter((x) => x.finding_key); };
const identity = (r) => [r.rule, r.field_id, r.currency, r.sku, r.first_posted_date].join('|');

test('two exports of the same unchanged input give the same finding_key for every row', () => {
  const { report, book } = fixture({ marketplace: 'Amazon.com (SYNTHETIC)' });
  const first = rows(findingsCsv(report, { book, generatedAt: GEN_AT }));
  const second = rows(findingsCsv(report, { book, generatedAt: GEN_AT }));
  assert.ok(first.length > 0, 'the fixture produced no rows, so this test would prove nothing');
  assert.deepEqual(first.map((r) => r.finding_key), second.map((r) => r.finding_key), 'the same input produced different keys');
  // The identity tuple travels in the export, so a reader can match rows without the key.
  for (const r of first) assert.ok(r.field_id, `a row carries no field_id, so its identity cannot be read from the file: ${r.finding_id}`);
  // No two rows in one export share a key, and the key is a function of the id, not of the row's position.
  assert.equal(new Set(first.map((r) => r.finding_key)).size, first.length, 'two rows share a key');
  for (const r of first) {
    const f = report.findings.find((x) => x.rule === r.rule && feeTypeOf(x) === r.field_id && (x.firstDay ?? '') === r.first_posted_date);
    assert.ok(f, `no finding matches the row's identity: ${identity(r)}`);
    assert.equal(r.finding_key, keyOf(f.id), 'the key is not keyOf(id)');
  }
  // Position independence: the same findings in a different order must keep their keys. This is the half a positional token would fail.
  const shuffled = { ...report, findings: [...report.findings].reverse() };
  const byIdentity = (list) => Object.fromEntries(list.map((r) => [identity(r), r.finding_key]));
  assert.deepEqual(byIdentity(rows(findingsCsv(shuffled, { book, generatedAt: GEN_AT }))), byIdentity(first), 'reversing the findings changed a key');
});

test('the same holds through the built package, and next-steps.csv agrees with findings.csv row for row', async () => {
  const { report, book, sources } = fixture({ marketplace: 'Amazon.com (SYNTHETIC)' });
  const a = await buildBundle(report, { generatedAt: GEN_AT, sources });
  const b = await buildBundle(report, { generatedAt: GEN_AT, sources });
  const pick = (zip, name) => new TextDecoder().decode(readZip(zip).find((e) => e.name === name).bytes);
  const ka = rows(pick(a.zip, 'findings.csv')).map((r) => r.finding_key);
  const kb = rows(pick(b.zip, 'findings.csv')).map((r) => r.finding_key);
  assert.deepEqual(ka, kb, 'the same input built twice gave different keys');
  const ns = rows(nextStepsCsv(report, { book, generatedAt: GEN_AT }));
  assert.deepEqual(ns.map((r) => r.finding_key), rows(findingsCsv(report, { book, generatedAt: GEN_AT })).map((r) => r.finding_key), 'next-steps.csv and findings.csv disagree on the key');
});
