// Client-Ready Report: the clean period ("nothing found"). SYNTHETIC data only. Validation level: Synthetic Technical.
// Pain records answered (owner's brief names): R2#4, R3#5. A period with nothing found is a normal result and must still give the client a page
// that says what was checked and what was not, with no amount and no "all clear" wording.
// How a clean period is told apart from an empty accidental selection: the caller never lists ids for it. It is only reached by select:'all'
// on a run that finished (ok), is reliable and holds ZERO findings. select:[] stays NO_SELECTION, and select:'all' on a run whose findings are all
// unusable (held ids repeated) stays NO_SELECTION, because the run did find something.
import test from 'node:test';
import assert from 'node:assert/strict';
import { newWs } from '../b2-workspace/fixtures.js';
import { mkFinding, mkReport } from '../office/helpers.js';
import { readZip, zipStore } from '../../src/report/zip.js';
import { sha256Hex } from '../../src/report/sha256.js';
import { buildReviewPacketFromWorkspace, verifyReviewPacket, PacketRefusal } from '../../src/office/review-packet.js';
import { REPORT_FILE } from '../../src/office/client-report.js';
import { inspectEvidenceFile } from '../../web/verify/verify-core.js';

const AT = '2026-12-02T10:00:00.000Z'; const dec = (b) => new TextDecoder().decode(b); const enc = (s) => new TextEncoder().encode(s);
const lines = (n, tag) => ['header,a,b', ...Array.from({ length: n }, (_, i) => `${tag}-row-${i + 2},amt,${i}`)].join('\n');
async function world(report) { const ws = newWs(); const a = ws.addClient('Acme'); const out = await ws.addPeriod(a, { label: '2026-10', report, sources: [{ source: 'settlement', text: lines(10, 'ALPHA') }] }); return { ws, a, p: out.periodId }; }
const build = (w, select, extra = {}) => buildReviewPacketFromWorkspace(w.ws, { clientId: w.a, periodId: w.p, select, generatedAt: AT, ...extra });
const visible = (html) => html.replace(/<style[\s\S]*?<\/style>/g, '').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ');
const rep = (r) => dec(readZip(r.zip).find((e) => e.name === REPORT_FILE).bytes);
const NOT_ALLOWED = /all clear|\bsafe\b|no issues|nothing wrong|compliant|\bpassed\b|\bcorrect\b|\bclean bill|no errors|error[- ]free|\bverified(?! route)|approved|guarantee/i;
const refusal = async (p) => { try { await p; } catch (e) { assert.ok(e instanceof PacketRefusal, String(e)); return e; } assert.fail('expected a refusal'); };

test('CP1: a finished, reliable run with zero findings builds a clean-period packet that verifies', async () => {
  const w = await world(mkReport([])); const r = await build(w, 'all');
  assert.equal((await verifyReviewPacket(r.zip)).ok, true); assert.ok(r.manifest.includes('kind: clean-period'));
  assert.equal(r.figures.length, 0); assert.equal(r.findings.length, 0);
});
test('CP2: the page says plainly what was checked, what was not, has no amount and no all-clear wording', async () => {
  const w = await world(mkReport([])); const t = visible(rep(await build(w, 'all')));
  assert.match(t, /Nothing was found in this period's run\. Nothing needs you from this report\./);
  assert.match(t, /What was checked/); assert.match(t, /1 settlement file/); assert.match(t, /11 lines/);
  assert.match(t, /What was not checked/); assert.match(t, /not a finding that the charges are right/);
  assert.match(t, /Deadline unknown\. Check Seller Central\./);
  assert.ok(!NOT_ALLOWED.test(t), (NOT_ALLOWED.exec(t) ?? [])[0]); assert.ok(!/\d+\.\d\d (EUR|GBP)/.test(t), 'no amount'); assert.equal((rep(await build(w, 'all')).match(/data-lane=/g) ?? []).length, 0);
});
test('CP3: an empty accidental selection is still refused; so is select:all when the run did find something but nothing is selectable', async () => {
  const w = await world(mkReport([])); assert.equal((await refusal(build(w, []))).code, 'NO_SELECTION');
  const d = mkFinding({ id: 'DUP', money: 5 }); const w2 = await world(mkReport([d, { ...d }])); assert.equal((await refusal(build(w2, 'all'))).code, 'NO_SELECTION');
});
test('CP4: a clean period is only established for a run that finished and is reliable', async () => {
  const w = await world(mkReport([], { reliable: false })); assert.equal((await refusal(build(w, 'all'))).code, 'CLEAN_NOT_ESTABLISHED');
});
test('CP5: the verifier refuses a no-findings packet that does not say it is a clean-period packet, and a clean-period line beside findings', async () => {
  const w = await world(mkReport([])); const r = await build(w, 'all'); const es = readZip(r.zip);
  const redo = async (fn) => { const ents = es.map((e) => ({ name: e.name, bytes: e.bytes })); const man = ents.find((e) => e.name === 'PACKET-MANIFEST.txt'); const t2 = fn(dec(man.bytes)); man.bytes = enc(t2); return verifyReviewPacket(zipStore(ents)); };
  assert.equal((await redo((m) => m)).ok, true); assert.equal((await redo((m) => m.replace('kind: clean-period\n', ''))).ok, false);
  const w2 = await world(mkReport([mkFinding({ id: 'A', money: 5 })])); const r2 = await build(w2, ['A']); const es2 = readZip(r2.zip).map((e) => ({ name: e.name, bytes: e.bytes }));
  const m2 = es2.find((e) => e.name === 'PACKET-MANIFEST.txt'); m2.bytes = enc(dec(m2.bytes).replace('generatedAt:', 'kind: clean-period\ngeneratedAt:')); assert.equal((await verifyReviewPacket(zipStore(es2))).ok, false);
});
test('CP6: a figure added to a clean-period report is refused even with its hash fixed in the manifest', async () => {
  const w = await world(mkReport([])); const r = await build(w, 'all'); const es = readZip(r.zip).map((e) => ({ name: e.name, bytes: e.bytes }));
  const h = dec(es.find((e) => e.name === REPORT_FILE).bytes).replace('</tbody>', '').replace('<section id="appendix">', '<table><tbody><tr data-lane="EUR|claimable" data-items="1" data-minor="500"><td>x</td></tr></tbody></table><section id="appendix">');
  es.find((e) => e.name === REPORT_FILE).bytes = enc(h); const m = es.find((e) => e.name === 'PACKET-MANIFEST.txt'); const sha = await sha256Hex(enc(h));
  m.bytes = enc(dec(m.bytes).split('\n').map((l) => (l.endsWith('  ' + REPORT_FILE) ? `${sha}  ${String(enc(h).length).padStart(8)}  ${REPORT_FILE}` : l)).join('\n'));
  const v = await verifyReviewPacket(zipStore(es)); assert.equal(v.ok, false);
});
test('CP7: the evidence-file check shows the clean-period summary', async () => {
  const w = await world(mkReport([])); const r = await inspectEvidenceFile((await build(w, 'all')).zip);
  assert.equal(r.status, 'match'); assert.equal(r.clientReport.present, true); assert.match(r.clientReport.summary, /Nothing was found in this period's run/);
});
test('CP8: clean-period packets are byte-identical for the same inputs', async () => {
  const w = await world(mkReport([])); assert.equal(rep(await build(w, 'all')), rep(await build(w, 'all')));
});
