// The red team's scenarios are pinned by content. PINNED is the red team's own sha256 of the file it delivered (9505f2a9...), not a digest of anything we edited.
// Any change to scenarios.mjs fails this test until the digest is updated in the same commit, after the red team has re-delivered the file.
// To re-pin: run `sha256sum sfa/test/a-engine/redteam/scenarios.mjs` and put the red team's new digest below.
// Expected failure mode: a local edit of scenarios.mjs, or a re-import of a newer red-team file, changes the digest and fails this test.
// That is the control working, not a broken test. Re-pin in the same commit; do not delete this test.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
const PINNED = '9505f2a95a72b4c4ad199635c796086ed44ce07109c3efe5df0166c81022ccb8';
const sha = (b) => createHash('sha256').update(b).digest('hex');
test('the red-team scenarios file is unchanged from the pinned digest', () => {
  assert.equal(sha(readFileSync(new URL('./redteam/scenarios.mjs', import.meta.url))), PINNED, 'scenarios.mjs changed: needs a red-team re-delivery and a re-pin');
});
test('a one-byte edit of the real file is detected (wiring proof)', () => {
  const buf = Buffer.from(readFileSync(new URL('./redteam/scenarios.mjs', import.meta.url)));
  buf[buf.length - 1] ^= 1;
  assert.notEqual(sha(buf), PINNED);
});
