// A settlement split across files is reconciled per settlement id over all files; repeated order lines are a duplicate upload. SYNTHETIC corpus.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runAudit } from '../../src/engine.js';

const rd = (n) => readFileSync(new URL(`../b-ingest/corpus/${n}.tsv`, import.meta.url), 'utf8');
const A = rd('uk-gbp-split-a'), B = rd('uk-gbp-split-b');

test('UK split pair: both files together reconcile and the run is reliable', () => {
  const r = runAudit({ settlements: [A, B] });
  assert.equal(r.ok, true);
  assert.equal(r.reliable, true);
  assert.ok(!r.dataQuality.some((x) => /(does|do) NOT add up/.test(x)), r.dataQuality.join(' | '));
  const rec = r.health.files.flatMap((f) => f.reconcile);
  assert.ok(rec.length === 2 && rec.every((x) => x.status === 'ok' && x.splitAcrossFiles === '1 and 2'));
  assert.equal(r.error, undefined);
});
test('UK split pair: file A alone is an incomplete settlement, reported as not adding up, not reliable', () => {
  const r = runAudit({ settlements: [A] });
  assert.equal(r.reliable, false);
  assert.ok(r.dataQuality.some((x) => /(does|do) NOT add up/.test(x)));
});
test('the same file uploaded twice is refused as a duplicate upload, never counted twice', () => {
  const r = runAudit({ settlements: [A, A] });
  assert.equal(r.ok, false); assert.equal(r.error, 'DUPLICATE_UPLOAD');
});
