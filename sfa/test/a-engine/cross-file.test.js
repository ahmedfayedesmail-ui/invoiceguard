// A settlement split across files is reconciled per settlement id over all files; repeated order lines are a duplicate upload. SYNTHETIC corpus.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runAudit } from '../../src/engine.js';

const rd = (n) => readFileSync(new URL(`../b-ingest/corpus/${n}.tsv`, import.meta.url), 'utf8');
const A = rd('uk-gbp-split-a'), B = rd('uk-gbp-split-b');

// DECISION 6 (docs/platform/STATE.md): the two files are no longer combined because their totals tie. Amazon's settlement report has no
// field that could say a file is one of N parts, so completeness cannot be proven from the data, and both parts are held with a sentence
// and a human decision. This test used to assert that the pair reconciled and the run was reliable; that is the behaviour decision 6 removes.
test('UK split pair: both files are held as parts of one settlement, never counted as one verified settlement', () => {
  const r = runAudit({ settlements: [A, B] });
  assert.equal(r.ok, true);
  assert.equal(r.reliable, false, 'a held split settlement was reported as reliable');
  assert.ok(!r.dataQuality.some((x) => /(does|do) NOT add up/.test(x)), r.dataQuality.join(' | '));
  assert.ok(r.dataQuality.some((x) => /held: more than one file carries part of it/.test(x) && /files 1 and 2/.test(x)), r.dataQuality.join(' | '));
  const rec = r.health.files.flatMap((f) => f.reconcile);
  assert.ok(rec.length === 2 && rec.every((x) => x.status === 'split_unverified' && x.splitAcrossFiles === '1 and 2'), JSON.stringify(rec));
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
// DECISION 6, the sentence a person reads: a part that is held because another file carries the rest of the settlement must say that, and
// must not tell the office its total is missing (it is not) or that its rows may be cut off. This pins the exact words.
test('UK split pair: a held finding says the settlement is carried by more than one file, not that its total is missing', () => {
  const r = runAudit({ settlements: [A, B] });
  const held = r.findings.filter((f) => f.unverified);
  assert.ok(held.length > 0, 'no finding carried the hold, so this test proves nothing');
  const SPLIT = 'More than one file carries part of this settlement, and nothing in the files says they are all of it. So the tool cannot check that no rows are missing, and these figures are held as unverified. Not counted in totals.';
  for (const f of held) {
    assert.equal(f.claimable, false, `${f.id} was claimable`);
    assert.ok(f.assumptions.includes(SPLIT), `${f.id}: ${JSON.stringify(f.assumptions)}`);
    assert.ok(!f.assumptions.some((x) => /no readable summary total|does not add up|may be cut off/.test(x)), `${f.id} carries a sentence that is false for a part: ${JSON.stringify(f.assumptions)}`);
  }
});
