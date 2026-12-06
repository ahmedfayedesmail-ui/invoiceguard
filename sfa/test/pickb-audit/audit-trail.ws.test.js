// Pick B over a real in-memory workspace (.sfaws): seals, saved/opened round trip, a tampered saved log, read-only behaviour. SYNTHETIC data only. Validation level: Synthetic Technical.
import test from 'node:test';
import assert from 'node:assert/strict';
import { newWs, openWorkspace, rezip, readZip, sha256Hex } from '../b2-workspace/fixtures.js';
import { createStore, recordDecision, recordSignoff, createLocalStore } from '../../src/office/store.js';
import { saveOffice, loadOffice } from '../../src/office/persist.js';
import { findingKey } from '../../src/office/findings.js';
import { buildSeal, checkSealSelf } from '../../src/office/seal.js';
import { buildAuditTrailFromWorkspace, verifyAuditTrail, BEGIN } from '../../src/office/audit-trail.js';
import { mkFinding, mkReport, NOW } from '../office/helpers.js';

const GEN = '2026-12-02T12:00:00.000Z';
const run = { runId: 'r1', ruleVersion: 'rv1', report: mkReport([mkFinding({ id: 'F1' }), mkFinding({ id: 'F2', claimState: 'needs_review' })]), inputs: [{ fileSha256: 'a'.repeat(64) }] };
const k = (i) => findingKey(run.report.findings[i]);
const lines = (n, tag) => ['header,a,b', ...Array.from({ length: n }, (_, i) => `${tag}-row-${i + 2},amt,${i}`)].join('\n');
const fnd = (id) => mkFinding({ id, sku: id, refs: [{ file: 0, line: 2 }], refsTotal: 1, money: 5 });
async function world({ office = true } = {}) {
  const ws = newWs(); const a = ws.addClient('Acme'), b = ws.addClient('Bolt');
  await ws.addPeriod(a, { label: '2026-10', report: mkReport([fnd('A1')]), sources: [{ source: 'settlement', text: lines(5, 'AAA') }] });
  await ws.addPeriod(b, { label: '2026-10', report: mkReport([fnd('B1')]), sources: [{ source: 'settlement', text: lines(5, 'BBB') }] });
  let s = createLocalStore();
  if (office) {
    s = recordDecision(s, { clientId: a, periodId: '2026-10', run, input: { findingKey: k(0), action: 'accept', reason: 'invoice matches', by: 'J. Perez' }, at: NOW(1) });
    s = recordDecision(s, { clientId: a, periodId: '2026-10', run, input: { findingKey: k(1), action: 'defer', reason: 'waiting', by: 'J. Perez' }, at: NOW(2) });
    s = recordDecision(s, { clientId: b, periodId: '2026-10', run, input: { findingKey: k(0), action: 'dismiss', reason: 'other client', by: 'M. Lopez' }, at: NOW(3) });
    s = recordSignoff(s, { clientId: a, periodId: '2026-10', run, action: 'request_review', by: 'J. Perez', note: 'ready', at: NOW(4) });
    saveOffice(ws, s);
  }
  return { ws, a, b, s };
}
const exportOf = (ws) => buildAuditTrailFromWorkspace(ws, { generatedAt: GEN, buildSeal, checkSealSelf });
const rewriteWithManifest = async (bytes, name, fn) => {
  const es = readZip(bytes); const hit = es.find((e) => e.name === name); const nb = new TextEncoder().encode(fn(new TextDecoder().decode(hit.bytes)));
  const man = JSON.parse(new TextDecoder().decode(es.find((e) => e.name === 'MANIFEST.json').bytes)); man.entries[name] = { sha256: await sha256Hex(nb), bytes: nb.length };
  return rezip(bytes, (x) => x.map((e) => (e.name === name ? { name, bytes: nb } : e.name === 'MANIFEST.json' ? { name: e.name, bytes: new TextEncoder().encode(JSON.stringify(man) + '\n') } : e)));
};

test('W1 a workspace with decisions, a sign-off and two periods exports, with one seal per period, and re-reads clean', async () => {
  const { ws } = await world(); const out = await exportOf(ws);
  assert.equal(out.chain.status, 'passed'); assert.equal(out.summary.entries, 4); assert.deepEqual(out.records, { checked: 4, matched: 4, mismatched: 0, withoutRecord: 0, unreadable: [], problems: [] });
  assert.equal(verifyAuditTrail(out.text).ok, true);
  const cover = out.text.split(BEGIN)[0]; assert.equal((cover.match(/Audit seal \(sfa-audit-seal\.v1\)/g) ?? []).length, 2); assert.match(cover, /seal hash matches/i);
  assert.match(cover, /S-1/); assert.match(cover, /ready_for_review/); assert.match(cover, /not the seal shown on the day/);
});
test('W2 save, open, export: the same chain comes out, and the export wrote nothing into the workspace', async () => {
  const { ws } = await world(); const bytes = (await ws.save()).bytes; const w2 = await openWorkspace(bytes);
  const before = await w2.officeEntries(); const dirty = w2.status().dirty; const out = await exportOf(w2);
  assert.deepEqual(await w2.officeEntries(), before); assert.equal(w2.status().dirty, dirty);
  assert.equal(out.chain.status, 'passed'); const a = (await exportOf(ws)).text.split(BEGIN)[1]; assert.equal(out.text.split(BEGIN)[1], a);
  assert.deepEqual(new Uint8Array((await w2.save()).bytes).length > 0, true);
});
test('W3 a saved log edited with its manifest repaired still opens as a workspace, exports, and the cover states the break', async () => {
  const { ws } = await world(); const bytes = (await ws.save()).bytes;
  const evil = await rewriteWithManifest(bytes, 'log.jsonl', (t) => t.replace('invoice matches', 'invoice matchez'));
  const w2 = await openWorkspace(evil); await assert.rejects(loadOffice(w2), /chain/i, 'the office store itself refuses this log');
  const out = await exportOf(w2); assert.equal(out.chain.ok, false); assert.equal(out.chain.brokenAt, 0); assert.match(out.text, /chain_check_at_export: FAILED/);
  const r = verifyAuditTrail(out.text); assert.equal(r.ok, false); assert.equal(r.coverAgrees, true);
  const ts = await rewriteWithManifest(bytes, 'log.jsonl', (t) => t.replace(NOW(2), NOW(9))); assert.equal((await exportOf(await openWorkspace(ts))).chain.brokenAt, 1);
});
test('W4 a workspace with periods but no office data exports an honest empty trail, still listing seals', async () => {
  const { ws } = await world({ office: false }); const out = await exportOf(ws);
  assert.equal(out.chain.status, 'empty'); assert.match(out.text, /chain_entries: 0/); assert.equal(verifyAuditTrail(out.text).ok, true);
  assert.equal((out.text.split(BEGIN)[0].match(/Audit seal \(/g) ?? []).length, 2);
});
test('W5 a workspace with no clients at all exports an empty trail with no seals', async () => {
  const out = await exportOf(newWs()); assert.equal(out.chain.status, 'empty'); assert.match(out.text, /None were supplied/); assert.equal(verifyAuditTrail(out.text).ok, true);
});
test('W6 the export carries no client label, no uploaded file name and no finding text (seal lines use the neutral file names): only ids the log holds', async () => {
  const { ws, a } = await world(); const out = await exportOf(ws);
  for (const w of ['Acme', 'Bolt', 'AAA-row', 'BBB-row']) assert.ok(!out.text.includes(w), 'leaked: ' + w);
  assert.ok(out.text.includes(a), 'the client id the log already holds is present');
});
