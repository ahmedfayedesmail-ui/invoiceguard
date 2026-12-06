// CR7: adversarial attacks found in review (red-first). SYNTHETIC data only.
//
// A1: a forger who edits the VISIBLE figures of 07-client-report.html and re-hashes the manifest
//     (the documented "edit file and manifest together" class) must still be caught, because the
//     packet's own findings file disagrees. The cover sheet already gets this cross-check
//     (review-packet.js); the client report's visible figures must not be weaker.
// A2: a clean period (audit ran, nothing found) still produces a sensible client report or a
//     named refusal, never a crash.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildClientReport } from './adapter.js';
import { canonicalInput, report, GENERATED_AT } from './fixture.js';
import { readZip, zipStore } from '../../src/report/zip.js';
import { sha256Hex } from '../../src/report/sha256.js';
import { inspectEvidenceFile } from '../../web/verify/verify-core.js';

const enc = (s) => new TextEncoder().encode(s);
const dec = (b) => new TextDecoder().decode(b);

/** Edit the client report's visible text, re-hash the manifest so it agrees, rezip. */
async function forgeVisibleFigure(bytes, from, to) {
  const entries = readZip(bytes).map((e) => ({ name: e.name, bytes: e.bytes }));
  const cr = entries.find((e) => /\.html$/.test(e.name));
  cr.bytes = enc(dec(cr.bytes).split(from).join(to));
  const man = entries.find((e) => /MANIFEST/.test(e.name));
  const sha = await sha256Hex(cr.bytes);
  const line = new RegExp(`^[0-9a-f]{64}  +\\d+  ${cr.name.replace(/\./g, '\\.')}$`, 'm');
  man.bytes = enc(dec(man.bytes).replace(line, `${sha}  ${String(cr.bytes.length).padStart(8)}  ${cr.name}`));
  return zipStore(entries, { date: new Date(GENERATED_AT) });
}

test('CR7-A1 a forged visible figure in the client report is caught by the evidence-file check', async () => {
  const doc = await buildClientReport(canonicalInput());
  // Visible lane amount and appendix figure change; the data-minor attributes and the findings
  // file keep the truth. A verifier that reads only attributes waves this through.
  const forged = await forgeVisibleFigure(doc.bytes, '412.10', '912.10');
  const r = await inspectEvidenceFile(forged);
  assert.notEqual(r.status, 'match', 'a client report whose visible figures disagree with 01-findings.csv still verifies');
  assert.ok(/client report/.test(r.reasons.join(' ')), 'the reason names the client report: ' + r.reasons.join(' | '));
});

test('CR7-A2 a clean period produces a sensible page or a named refusal, never a crash', async () => {
  const clean = { ...report(), findings: [], totals: { byCurrency: {} } };
  try {
    const doc = await buildClientReport(canonicalInput({ report: clean }));
    const t = dec(doc.bytes);
    const r = await inspectEvidenceFile(doc.bytes);
    assert.equal(r.status, 'match', 'a clean-period packet must still verify: ' + r.reasons.join(' | '));
    assert.match(dec(readZip(doc.bytes).find((e) => /\.html$/.test(e.name)).bytes), /Nothing was found|No calculated figures/);
    assert.ok(t.length > 0);
  } catch (e) {
    assert.equal(e.name, 'PacketRefusal', 'an unnamed crash on a clean period: ' + e);
    assert.match(e.message, /./, 'the refusal says why');
  }
});
