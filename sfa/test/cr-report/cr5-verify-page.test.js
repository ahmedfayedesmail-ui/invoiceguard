// CR5: the exported document verifies on the EXISTING verify page (web/verify). The test calls
// the page's real entry point, inspectEvidenceFile, unmodified. Contract point 5.
// RED until the adapter is wired.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildClientReport } from './adapter.js';
import { canonicalInput } from './fixture.js';
import { inspectEvidenceFile } from '../../web/verify/verify-core.js';

test('CR5 a fresh export verifies as match on the existing verify page', async () => {
  const doc = await buildClientReport(canonicalInput());
  const r = await inspectEvidenceFile(doc.bytes);
  assert.equal(r.status, 'match',
    `the verify page did not accept the document (status ${r.status}): ${(r.reasons ?? []).join(' | ').slice(0, 300)}`);
  assert.ok(Array.isArray(r.notProven) && r.notProven.length > 0 && /who made it/i.test(r.notProven.join(' ')),
    'the verify result must keep the not-proven limits list (it does not prove who made the file)');
});

test('CR5 a one-byte change is never a match', async () => {
  const doc = await buildClientReport(canonicalInput());
  assert.ok(doc.bytes.length > 100, 'document implausibly small');
  const tampered = new Uint8Array(doc.bytes);
  tampered[Math.floor(tampered.length / 2)] ^= 0x01;
  const r = await inspectEvidenceFile(tampered);
  assert.notEqual(r.status, 'match', 'a tampered document still verifies: the check is not meaningful');
});

test('CR5 the export is deterministic: same input, same bytes (a pure function of the input)', async () => {
  const a = await buildClientReport(canonicalInput());
  const b = await buildClientReport(canonicalInput());
  assert.equal(a.bytes.length, b.bytes.length);
  assert.ok(a.bytes.every((v, i) => v === b.bytes[i]), 'two builds from the same input differ');
});
