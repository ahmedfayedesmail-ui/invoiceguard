// Client-Ready Report, recipient side: the existing evidence-file check shows the client report found in a packet. SYNTHETIC data only.
// Validation level: Synthetic Technical. Pain records answered (owner's brief names): R2#8, R3#5, R4#4 (recipient can check what they were sent).
import test from 'node:test';
import assert from 'node:assert/strict';
import { validPacket, rebuild, enc, tamper, VERDICT_WORDS } from '../p-verify/fixtures.js';
import { inspectEvidenceFile } from '../../web/verify/verify-core.js';
import { REPORT_FILE } from '../../src/office/client-report.js';
import { readZip } from '../../src/report/zip.js';
import { sha256Hex } from '../../src/report/sha256.js';

test('V1: a packet with a client report: the check returns the report summary text and the report bytes', async () => {
  const r = await inspectEvidenceFile(await validPacket());
  assert.equal(r.status, 'match'); assert.equal(r.clientReport.present, true);
  assert.match(r.clientReport.summary, /What happened/); assert.match(r.clientReport.summary, /What happens next/); assert.match(r.clientReport.summary, /Deadline unknown\. Check Seller Central\./);
  assert.match(r.clientReport.summary, /100\.50 EUR/); assert.ok(!/<[a-z]/i.test(r.clientReport.summary), 'no markup in the shown text');
  assert.ok(r.clientReport.bytes instanceof Uint8Array); assert.ok(r.clientReport.bytes.length > 500);
  assert.ok(!/Evidence appendix[\s\S]*F-001/.test(r.clientReport.summary), 'summary only, the appendix is in the file');
});
test('V2: a packet without a report (made before this existed) still matches and says there is none', async () => {
  const z = await validPacket(); const es = readZip(z).filter((e) => e.name !== REPORT_FILE);
  const man = new TextDecoder().decode(es.find((e) => e.name === 'PACKET-MANIFEST.txt').bytes).split('\n').filter((l) => !l.endsWith('  ' + REPORT_FILE)).join('\n');
  const r = await inspectEvidenceFile(rebuild(z, () => es.map((e) => (e.name === 'PACKET-MANIFEST.txt' ? { name: e.name, bytes: enc(man) } : { name: e.name, bytes: e.bytes }))));
  assert.equal(r.status, 'match'); assert.equal(r.clientReport.present, false); assert.equal(r.clientReport.bytes, undefined);
});
test('V3: a report edited without its hash, or edited with its hash but with different figures, is a mismatch and shows nothing from the report', async () => {
  const z = await validPacket();
  const a = await inspectEvidenceFile(tamper(z, REPORT_FILE, { fixCrc: true })); assert.equal(a.status, 'mismatch'); assert.equal(a.clientReport, undefined); assert.match(a.reasons.join(' '), new RegExp(REPORT_FILE.replace('.', '\\.')));
  const es = readZip(z); const man = new TextDecoder().decode(es.find((e) => e.name === 'PACKET-MANIFEST.txt').bytes);
  const h2 = new TextDecoder().decode(es.find((e) => e.name === REPORT_FILE).bytes).replace('data-minor="10050"', 'data-minor="90050"'); const sha = await sha256Hex(enc(h2));
  const m2 = man.split('\n').map((l) => (l.endsWith('  ' + REPORT_FILE) ? `${sha}  ${String(enc(h2).length).padStart(8)}  ${REPORT_FILE}` : l)).join('\n');
  const b = await inspectEvidenceFile(rebuild(z, () => es.map((e) => ({ name: e.name, bytes: e.name === REPORT_FILE ? enc(h2) : e.name === 'PACKET-MANIFEST.txt' ? enc(m2) : e.bytes }))));
  assert.equal(b.status, 'mismatch'); assert.match(b.reasons.join(' '), /client report/); assert.equal(b.clientReport, undefined);
});
test('V4: hostile text inside the report summary reaches the result only as plain text', async () => {
  const r = await inspectEvidenceFile(await validPacket()); const s = r.clientReport.summary;
  assert.ok(!/[\u202a-\u202e\u2066-\u2069\u0000-\u0008]/.test(s)); assert.ok(s.length <= 200000);
});
test('V5: the strings the check adds are free of verdict words (shown text is the file\'s own)', async () => {
  const r = await inspectEvidenceFile(await validPacket()); assert.ok(!VERDICT_WORDS.test(r.clientReport.note ?? ''), r.clientReport.note);
  assert.match(r.clientReport.note, /not (the|who)|does not show/i);
});
