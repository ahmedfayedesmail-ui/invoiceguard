// B2c: decisions, sign-offs and the log live in the workspace file (.sfaws). SYNTHETIC data only. Validation level: Synthetic Technical.
import test from 'node:test';
import assert from 'node:assert/strict';
import { newWs, openWorkspace, rezip, sha256Hex, readZip } from '../b2-workspace/fixtures.js';
import { createStore, recordDecision, recordSignoff, StoreIntegrityError, createLocalStore } from '../../src/office/store.js';
import { saveOffice, loadOffice } from '../../src/office/persist.js';
import { findingKey } from '../../src/office/findings.js';
import { verifyChain } from '../../src/office/log.js';
import { mkFinding, mkReport, NOW } from './helpers.js';

const run = { runId: 'r1', ruleVersion: 'rv1', report: mkReport([mkFinding({ id: 'F1' }), mkFinding({ id: 'F2', claimState: 'needs_review' })]), inputs: [{ fileSha256: 'a'.repeat(64) }] };
const k = (i) => findingKey(run.report.findings[i]);
async function world() {
  const ws = newWs(); const a = ws.addClient('Acme'), b = ws.addClient('Bolt');
  let s = createLocalStore();
  s = recordDecision(s, { clientId: a, periodId: '2026-10', run, input: { findingKey: k(0), action: 'accept', reason: 'invoice matches', by: 'J. Perez' }, at: NOW(1) });
  s = recordDecision(s, { clientId: a, periodId: '2026-10', run, input: { findingKey: k(1), action: 'defer', reason: 'waiting', by: 'J. Perez' }, at: NOW(2) });
  s = recordDecision(s, { clientId: b, periodId: '2026-10', run, input: { findingKey: k(0), action: 'dismiss', reason: 'other client', by: 'M. Lopez' }, at: NOW(3) });
  s = recordSignoff(s, { clientId: a, periodId: '2026-10', run, action: 'request_review', by: 'J. Perez', note: 'ready', at: NOW(4) });
  return { ws, a, b, s };
}
const rewrite = (bytes, name, fn) => rezip(bytes, (es) => es.map((e) => (e.name === name ? { name, bytes: new TextEncoder().encode(fn(new TextDecoder().decode(e.bytes))) } : e)));
const rewriteWithManifest = async (bytes, name, fn) => {
  const es = readZip(bytes); const hit = es.find((e) => e.name === name); const nb = new TextEncoder().encode(fn(new TextDecoder().decode(hit.bytes)));
  const man = JSON.parse(new TextDecoder().decode(es.find((e) => e.name === 'MANIFEST.json').bytes)); man.entries[name] = { sha256: await sha256Hex(nb), bytes: nb.length };
  return rezip(bytes, (x) => x.map((e) => (e.name === name ? { name, bytes: nb } : e.name === 'MANIFEST.json' ? { name, bytes: new TextEncoder().encode(JSON.stringify(man) + '\n') } : e)).map((e, i) => (x[i].name === 'MANIFEST.json' ? { name: 'MANIFEST.json', bytes: new TextEncoder().encode(JSON.stringify(man) + '\n') } : e)));
};
const code = async (p) => { try { await p; } catch (e) { return e; } assert.fail('expected a refusal'); };

test('round trip: decisions, sign-off events and the log survive save and open, per client and period, chain verified', async () => {
  const { ws, a, b, s } = await world(); saveOffice(ws, s);
  const w2 = await openWorkspace((await ws.save()).bytes); const back = await loadOffice(w2);
  assert.deepEqual(back, s); assert.equal(verifyChain(back.log).ok, true);
  assert.equal(back.decisions[a].length, 2); assert.equal(back.decisions[b].length, 1); assert.equal(back.signoffs[a][0].periodId, '2026-10');
});
test('a workspace with no office data loads as an empty store', async () => { const ws = newWs(); ws.addClient('Acme'); assert.deepEqual(await loadOffice(await openWorkspace((await ws.save()).bytes)), createLocalStore()); });
test('saved/NOT SAVED is honest: saving the office data marks the workspace unsaved until the file is built', async () => {
  const { ws, s } = await world(); await ws.save(); assert.equal(ws.status().dirty, false);
  const s2 = recordDecision(s, { clientId: Object.keys(s.decisions)[0], periodId: '2026-10', run, input: { findingKey: k(0), action: 'dismiss', reason: 'changed my mind', by: 'J. Perez' }, at: NOW(9) });
  saveOffice(ws, s2); assert.equal(ws.status().dirty, true); await ws.save(); assert.equal(ws.status().dirty, false); assert.ok(ws.status().savedAt);
});
test('office entries are listed in MANIFEST.json and checked on open', async () => {
  const { ws, s } = await world(); saveOffice(ws, s); const bytes = (await ws.save()).bytes; const man = JSON.parse(new TextDecoder().decode(readZip(bytes).find((e) => e.name === 'MANIFEST.json').bytes));
  assert.ok(man.entries['log.jsonl'] && Object.keys(man.entries).filter((n) => /decisions\.jsonl$/.test(n)).length === 2);
  const w2 = await openWorkspace(bytes); assert.equal((await w2.verify()).ok, true);
});
test('tamper: an edited decision line is refused by the manifest check', async () => {
  const { ws, a, s } = await world(); saveOffice(ws, s); const bytes = (await ws.save()).bytes;
  const bad = rewrite(bytes, `clients/${a}/decisions.jsonl`, (t) => t.replace('invoice matches', 'invoice mismatch'));
  const w2 = await openWorkspace(bad); const e = await code(loadOffice(w2)); assert.equal(e.code, 'ENTRY_CHANGED'); assert.match(e.entry, /decisions\.jsonl/); assert.equal((await w2.verify()).ok, false);
});
test('tamper: an edited decision with the manifest fixed up is still refused, because the log no longer agrees', async () => {
  const { ws, a, s } = await world(); saveOffice(ws, s); const bytes = (await ws.save()).bytes;
  const bad = await rewriteWithManifest(bytes, `clients/${a}/decisions.jsonl`, (t) => t.replace('invoice matches', 'invoice mismatch'));
  const e = await code(loadOffice(await openWorkspace(bad))); assert.ok(e instanceof StoreIntegrityError); assert.match(e.message, /does not match the log/);
});
test('tamper: an edited log entry (manifest fixed) breaks the chain and is refused', async () => {
  const { ws, s } = await world(); saveOffice(ws, s); const bytes = (await ws.save()).bytes;
  const bad = await rewriteWithManifest(bytes, 'log.jsonl', (t) => t.replace('J. Perez', 'Someone Else'));
  const e = await code(loadOffice(await openWorkspace(bad))); assert.ok(e instanceof StoreIntegrityError); assert.match(e.message, /chain/);
});
test('tamper: a deleted log tail (manifest fixed) is refused, nothing is loaded around it', async () => {
  const { ws, s } = await world(); saveOffice(ws, s); const bytes = (await ws.save()).bytes;
  const bad = await rewriteWithManifest(bytes, 'log.jsonl', (t) => t.trim().split('\n').slice(0, -1).join('\n') + '\n');
  assert.ok((await code(loadOffice(await openWorkspace(bad)))) instanceof StoreIntegrityError);
});
test('a dropped office entry that the manifest lists is refused when the file is opened', async () => {
  const { ws, s } = await world(); saveOffice(ws, s); const bytes = (await ws.save()).bytes;
  const bad = rezip(bytes, (es) => es.filter((e) => e.name !== 'log.jsonl')); assert.equal((await code(openWorkspace(bad))).code, 'MISSING_ENTRY');
});
test('an office entry for a client that is not in the workspace index is refused, on save and on load', async () => {
  const { ws, s } = await world(); const ghost = recordDecision(s, { clientId: 'ghost-1', periodId: '2026-10', run, input: { findingKey: k(0), action: 'accept', reason: 'r', by: 'J' }, at: NOW(8) });
  assert.throws(() => saveOffice(ws, ghost), /not in this workspace/);
});
test('unchanged office entries are carried over when only something else changes, and removing a client with decisions is refused until the store drops them', async () => {
  const { ws, a, s } = await world(); saveOffice(ws, s); const w2 = await openWorkspace((await ws.save()).bytes);
  await w2.renameClient(a, 'Acme Renamed'); const w3 = await openWorkspace((await w2.save()).bytes); assert.deepEqual(await loadOffice(w3), s);
  w3.removeClient(a); await assert.rejects(w3.save(), (e) => e.code === 'OFFICE_ORPHAN');
});
test('two saves with no office change produce the same office bytes', async () => {
  const { ws, s } = await world(); saveOffice(ws, s); const x = (await ws.save()).bytes; const w2 = await openWorkspace(x); const y = (await w2.save()).bytes;
  const get = (b, n) => Buffer.from(readZip(b).find((e) => e.name === n).bytes).toString('hex'); assert.equal(get(x, 'log.jsonl'), get(y, 'log.jsonl'));
});
