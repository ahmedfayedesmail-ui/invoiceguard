// CR1: proven (claimable) and needs-review/estimate figures never appear as one summed total
// anywhere in the document. Contract point 1. RED until the adapter is wired.
//
// The scan covers ALL text in the export (narrative AND csv/json), in both plain and grouped
// renderings: a combined figure is a contract breach wherever it hides.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildClientReport, allTextOf } from './adapter.js';
import { canonicalInput } from './fixture.js';
import { forbiddenSums, bucketFigures, renderingsOf, figureRe } from './helpers.js';

test('CR1 no bucket sum appears anywhere in the exported document', async () => {
  const doc = await buildClientReport(canonicalInput());
  const text = allTextOf(doc);
  for (const { currency, minor, label } of forbiddenSums()) {
    for (const r of renderingsOf(minor, currency)) {
      assert.ok(!figureRe(r).test(text),
        `the document shows ${r} ${currency}, the sum of ${label}: proven and unproven figures must never appear as one total`);
    }
  }
});

test('CR1 every single-bucket figure is still present (the scan is not vacuous)', async () => {
  const doc = await buildClientReport(canonicalInput());
  const text = allTextOf(doc);
  for (const { currency, minor, bucket } of bucketFigures()) {
    const found = renderingsOf(minor, currency).some((r) => figureRe(r).test(text));
    assert.ok(found, `the ${bucket} figure for ${currency} is missing from the document: a report that drops figures is not client-ready`);
  }
});
