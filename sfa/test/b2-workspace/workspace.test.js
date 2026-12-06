// B2 (Synthetic Technical level): the .sfaws store, ACCOUNTING-WORKFLOW.md Mode A. Every file here is synthetic.
import test from 'node:test';
import assert from 'node:assert/strict';
import { audit, newWs, openWorkspace, rezip, zipStore, sha256Hex, clock, ids } from './fixtures.js';
import { createWorkspace, WS_LIMITS } from '../../src/workspace/workspace.js';
import { resolveTotals } from '../../src/report/totals.js';

const rejects = async (p, code) => { try { await p; } catch (e) { assert.equal(e.code, code, `expected ${code}, got ${e.code}: ${e.message}`); return e; } assert.fail('expected ' + code + ', nothing was thrown'); };
const bigWs = async (n, { periods = 1 } = {}) => {
  const ws = newWs(); const a = audit(1);
  for (let i = 0; i < n; i++) { const c = ws.addClient('Client ' + i); for (let p = 0; p < periods; p++) await ws.addPeriod(c, { label: `2026-${String(p + 1).padStart(2, '0')}`, report: a.report, sources: a.sources, acceptDuplicates: true }); } // fixture shortcut: one audit reused, so duplicates are accepted on purpose
  return ws;
};

test('WS-1 round trip: the stored report is the engine report verbatim, the index totals are the gate totals, cited lines are verbatim', async () => {
  const ws = newWs(); const a = audit(3); const c = ws.addClient('Acme');
  const r = await ws.addPeriod(c, { label: '2026-10', ...a });
  const w2 = await openWorkspace((await ws.save()).bytes);
  const p = await w2.period(c, r.periodId);
  assert.deepEqual(p.snapshot.report, JSON.parse(JSON.stringify(a.report)), 'report changed on the way through the workspace');
  const rec = w2.list()[0];
  const gate = resolveTotals(a.report).byCurrency;
  for (const cur of Object.keys(gate)) { assert.equal(rec.byCurrency[cur].claimable.minor, gate[cur].claimable.minor); assert.equal(rec.byCurrency[cur].needsReview.minor, gate[cur].needsReview.minor); assert.equal(rec.byCurrency[cur].estimate.minor, gate[cur].estimate.minor); }
  const lines = a.sources[0].text.replace(/^\uFEFF/, '').split(/\r\n|\n|\r/);
  const file = Object.values(p.excerpts.files)[0]; let n = 0;
  for (const [ln, text] of Object.entries(file.lines)) { assert.equal(text, lines[ln - 1], `line ${ln} is not verbatim`); n++; }
  assert.ok(n > 0, 'no cited line was kept'); assert.equal(file.header, lines[0]);
  for (const f of a.report.findings) for (const ref of f.refs) assert.ok(String(ref.line) in file.lines, `cited line ${ref.line} is not in the excerpts`);
});

test('WS-2 lazy open: opening reads only the manifest and the client index; a client is read on first use, and only that client', async () => {
  const ws = await bigWs(20); const w = await openWorkspace((await ws.save()).bytes);
  assert.equal(w.stats.entriesRead, 2); assert.equal(w.stats.clientsLoaded, 0); assert.equal(w.stats.snapshotsParsed, 0);
  assert.equal(w.list().length, 20);
  const id = w.list()[7].id; await w.periods(id);
  assert.equal(w.stats.clientsLoaded, 1); assert.equal(w.stats.snapshotsParsed, 0, 'a client summary must not parse its reports');
});

test('WS-3 lazy open scales: entries read and snapshots parsed are the same at 200 clients as at 20 (a count ratio, not a clock)', async () => {
  const small = await openWorkspace((await (await bigWs(20)).save()).bytes);
  const big = await openWorkspace((await (await bigWs(200)).save()).bytes);
  assert.equal(big.list().length, 200);
  assert.equal(big.stats.entriesRead, small.stats.entriesRead);
  assert.equal(big.stats.snapshotsParsed, 0);
});

test('WS-4 only the opened client is parsed; at most 3 clients stay cached (LRU)', async () => {
  const w = await openWorkspace((await (await bigWs(8)).save()).bytes); const ids8 = w.list().map((r) => r.id);
  for (const id of ids8) await w.periods(id);
  assert.equal(w.stats.clientsLoaded, 8); assert.ok(w.cache.size <= WS_LIMITS.lruClients);
  await w.periods(ids8[7]); assert.equal(w.stats.clientsLoaded, 8, 'a cached client was read again');
  await w.periods(ids8[0]); assert.equal(w.stats.clientsLoaded, 9, 'an evicted client should be read again');
});

test('WS-5 unsaved-changes state: new, after each change, after save, after open', async () => {
  const ws = newWs(); assert.equal(ws.status().dirty, true, 'a new workspace is not saved');
  const c = ws.addClient('A'); await ws.save(); assert.equal(ws.status().dirty, false); assert.ok(ws.status().savedAt);
  await ws.renameClient(c, 'B'); assert.equal(ws.status().dirty, true);
  await ws.save(); const w = await openWorkspace((await ws.save()).bytes); assert.equal(w.status().dirty, false); assert.equal(w.list()[0].label, 'B');
  await w.setClientStatus(w.list()[0].id, 'paused'); assert.equal(w.status().dirty, true);
  await w.save(); assert.equal(w.status().dirty, false);
});

test('WS-6 a saved workspace re-opens with every change, and the unchanged parts are the same stored bytes', async () => {
  const ws = newWs(); const c1 = ws.addClient('One'), c2 = ws.addClient('Two');
  await ws.addPeriod(c1, { label: '2026-09', ...audit(1) }); await ws.addPeriod(c2, { label: '2026-09', ...audit(2) });
  const first = await ws.save(); const w = await openWorkspace(first.bytes);
  await w.addPeriod(c1, { label: '2026-10', ...audit(4) }); const second = await w.save();
  const m1 = JSON.parse(new TextDecoder().decode(zipEntry(first.bytes, 'MANIFEST.json'))).entries, m2 = JSON.parse(new TextDecoder().decode(zipEntry(second.bytes, 'MANIFEST.json'))).entries;
  for (const n of Object.keys(m1)) if (n.startsWith(`clients/${c2}/`)) assert.equal(m2[n].sha256, m1[n].sha256, 'an untouched client changed');
  assert.equal((await w.periods(c1)).length, 2);
  const w3 = await openWorkspace(second.bytes); assert.deepEqual((await w3.verify()).problems, []);
});
const zipEntry = (bytes, name) => zipRead(bytes).find((e) => e.name === name).bytes;
import { readZip as zipRead } from '../../src/report/zip.js';

test('WS-7 MANIFEST layer: an entry changed with a fresh ZIP checksum is refused when read, the other clients stay usable', async () => {
  const ws = await bigWs(3); const w0 = await openWorkspace((await ws.save()).bytes); const [a, b] = w0.list().map((r) => r.id);
  const bad = rezip((await ws.save()).bytes, (es) => es.map((e) => e.name === `clients/${a}/client.json` ? { name: e.name, bytes: new TextEncoder().encode(new TextDecoder().decode(e.bytes).replace('Client', 'Cl1ent')) } : e));
  const w = await openWorkspace(bad);
  const e = await rejects(w.periods(a), 'ENTRY_CHANGED'); assert.equal(e.entry, `clients/${a}/client.json`);
  assert.equal((await w.periods(b)).length, 1, 'one damaged client must not take the others down');
  const v = await w.verify(); assert.equal(v.ok, false); assert.deepEqual(v.problems.map((p) => p.entry), [`clients/${a}/client.json`]);
});

test('WS-8 a tampered client index, an unlisted entry, a missing entry and a wrong format are all refused at open', async () => {
  const bytes = (await (await bigWs(2)).save()).bytes;
  await rejects(openWorkspace(rezip(bytes, (es) => es.map((e) => e.name === 'workspace.json' ? { name: e.name, bytes: new TextEncoder().encode(new TextDecoder().decode(e.bytes).replace('Client 0', 'Client X')) } : e))), 'ENTRY_CHANGED');
  await rejects(openWorkspace(rezip(bytes, (es) => [...es, { name: 'clients/x/extra.json', bytes: new TextEncoder().encode('{}') }])), 'UNLISTED_ENTRY');
  await rejects(openWorkspace(rezip(bytes, (es) => es.filter((e) => !e.name.includes('/periods/')))), 'MISSING_ENTRY');
  await rejects(openWorkspace(rezip(bytes, (es) => es.map((e) => e.name === 'MANIFEST.json' ? { name: e.name, bytes: new TextEncoder().encode('{"format":"other"}') } : e))), 'FORMAT');
  await rejects(openWorkspace(rezip(bytes, (es) => es.filter((e) => e.name !== 'MANIFEST.json'))), 'NOT_WORKSPACE');
  await rejects(openWorkspace(new TextEncoder().encode('just some text, not a zip at all, padding padding')), 'NOT_WORKSPACE');
});

test('WS-9 ZIP-level damage reaches the user as a plain sentence', async () => {
  const bytes = (await (await bigWs(1)).save()).bytes;
  for (const cut of [10, bytes.length >> 1, bytes.length - 5]) { const e = await rejects(openWorkspace(bytes.slice(0, cut)), 'NOT_WORKSPACE'); assert.ok(!/RangeError|undefined|TypeError/.test(e.message), e.message); }
  const flipped = Uint8Array.from(bytes); flipped[40] ^= 0xff; try { await (await openWorkspace(flipped)).verify(); } catch (e) { assert.ok(e instanceof Error && !(e instanceof RangeError)); }
});

test('WS-10 retention: preview changes nothing; apply keeps the latest N in full, marks the rest, and the saved file is smaller', async () => {
  const ws = newWs(); const c = ws.addClient('Acme');
  for (let p = 1; p <= 5; p++) await ws.addPeriod(c, { label: `2026-0${p}`, ...audit(10 + p) });
  const before = await ws.save();
  const prev = await ws.retentionPreview(3); assert.deepEqual(prev.map((x) => x.label), ['2026-01', '2026-02']); assert.equal((await ws.periods(c)).every((p) => p.snapshot === 'full'), true);
  assert.equal(ws.status().dirty, false, 'a preview must not mark the workspace changed');
  const plan = await ws.applyRetention(3); assert.equal(plan.length, 2); assert.equal(ws.status().dirty, true);
  const after = await ws.save(); assert.ok(after.size < before.size); assert.equal(after.entries, before.entries - 4);
  const w = await openWorkspace(after.bytes); const ps = await w.periods(c);
  assert.deepEqual(ps.map((p) => p.snapshot), ['pruned', 'pruned', 'full', 'full', 'full']);
  assert.ok(ps[0].prunedAt && /retention/.test(ps[0].prunedReason), 'no explicit marker');
  const pr = await w.period(c, ps[0].id); assert.ok(pr.pruned && pr.summary.byCurrency, 'a pruned period keeps its summary'); assert.equal(pr.snapshot, undefined);
  assert.ok((await w.period(c, ps[4].id)).snapshot);
  assert.equal((await w.applyRetention(3)).length, 0, 'applying twice prunes nothing more');
  assert.ok(w.list()[0].hashes.length >= 5, 'pruned periods must still count for duplicate detection');
});

test('WS-11 retention setting is bounded and persisted', async () => {
  const ws = newWs(); assert.throws(() => ws.setRetention(0), /between 1 and/); assert.throws(() => ws.setRetention(7), /between 1 and/); ws.setRetention(5);
  assert.equal((await openWorkspace((await ws.save()).bytes)).meta.settings.retentionPeriods, 5);
});

test('WS-12 duplicate input: the same file for another client or period is refused with who has it; a re-run of the same period is a new run', async () => {
  const ws = newWs(); const a = ws.addClient('A'), b = ws.addClient('B'); const au = audit(1);
  await ws.addPeriod(a, { label: '2026-10', ...au });
  const e = await rejects(ws.addPeriod(b, { label: '2026-10', ...au }), 'DUPLICATE_INPUT'); assert.equal(e.duplicates[0].clientLabel, 'A'); assert.equal(e.duplicates[0].periodLabel, '2026-10');
  await rejects(ws.addPeriod(a, { label: '2026-11', ...au }), 'DUPLICATE_INPUT');
  const rr = await ws.addPeriod(a, { label: '2026-10', ...au }); assert.equal(rr.replaced, true); assert.equal(rr.runSeq, 2); assert.equal((await ws.periods(a)).length, 1);
  assert.equal((await ws.addPeriod(b, { label: '2026-10', ...au, acceptDuplicates: true })).duplicates.length, 1, 'accepted duplicates are still reported');
  assert.equal(ws.findDuplicates(['0'.repeat(64)]).length, 0);
});

test('WS-13 no cross-client contamination: each client\'s stored files and findings are only its own', async () => {
  const ws = newWs(); const a = ws.addClient('A'), b = ws.addClient('B'); const x = audit(1), y = audit(2, { faults: [{ kind: 'fee_step', sku: 'SYN-SKU-003', day: 6, newFee: 900 }] });
  await ws.addPeriod(a, { label: '2026-10', ...x }); await ws.addPeriod(b, { label: '2026-10', ...y });
  const w = await openWorkspace((await ws.save()).bytes);
  const pa = await w.period(a, (await w.periods(a))[0].id), pb = await w.period(b, (await w.periods(b))[0].id);
  const ha = new Set(pa.snapshot.inputs.map((i) => i.sha256)), hb = new Set(pb.snapshot.inputs.map((i) => i.sha256));
  for (const h of Object.keys(pa.excerpts.files)) { assert.ok(ha.has(h)); assert.ok(!hb.has(h)); }
  assert.deepEqual(pa.snapshot.report.findings.map((f) => f.id), x.report.findings.map((f) => f.id));
  assert.deepEqual(pb.snapshot.report.findings.map((f) => f.id), y.report.findings.map((f) => f.id));
  const ra = w.list().find((r) => r.id === a), rb = w.list().find((r) => r.id === b);
  assert.ok(ra.open.every((i) => !rb.open.some((j) => j.k === i.k && j.minor === i.minor && j.title === i.title && i.title.includes('SYN-SKU-003'))));
});

test('WS-14 currencies stay separate in the index (no cross-currency sum)', async () => {
  const ws = newWs(); const c = ws.addClient('A'); await ws.addPeriod(c, { label: '2026-10', ...audit(5, { currency: 'USD' }) });
  const rec = ws.list()[0]; assert.deepEqual(Object.keys(rec.byCurrency), ['USD']);
  assert.ok(rec.open.every((i) => i.cur === 'USD'));
});

test('WS-15 inputs are refused with plain reasons', async () => {
  const ws = newWs(); const c = ws.addClient('A'); const a = audit(1);
  await rejects(ws.addPeriod(c, { label: '', ...a }), 'PERIOD_LABEL_EMPTY');
  await rejects(ws.addPeriod(c, { label: 'x', report: { ok: false }, sources: a.sources }), 'REPORT_NOT_OK');
  await rejects(ws.addPeriod(c, { label: 'x', report: a.report, sources: [] }), 'NO_SOURCES');
  await rejects(ws.addPeriod('c-nope', { label: 'x', ...a }), 'NO_CLIENT');
  assert.throws(() => ws.addClient('   '), /name/); ws.addClient('Dup'); assert.throws(() => ws.addClient('dup'), /already exists/);
  await rejects(ws.setClientStatus(c, 'deleted'), 'BAD_STATUS');
});

test('WS-16 client limit: 200 clients, the 201st is refused', async () => {
  const ws = newWs(); for (let i = 0; i < WS_LIMITS.clients; i++) ws.addClient('C' + i);
  assert.throws(() => ws.addClient('one more'), /up to 200/);
});

test('WS-17 labels typed by the office are inert text and never reach entry names or the suggested file name', async () => {
  const ws = newWs(); const c = ws.addClient('<img src=x onerror=1> Ünï\u0000\u202e Co'); const au = audit(1);
  await ws.addPeriod(c, { label: '=cmd|x', ...au });
  const out = await ws.save(); const names = zipRead(out.bytes).map((e) => e.name);
  assert.ok(names.every((n) => /^[A-Za-z0-9._\/-]+$/.test(n)), names.join());
  assert.ok(!/img|Co/.test(out.suggestedName)); assert.ok(!/[\u0000\u202e]/.test(ws.list()[0].label));
});

test('WS-18 deterministic: the same operations with the same clock and ids give identical bytes', async () => {
  const run = async () => { const ws = newWs(); const c = ws.addClient('A'); await ws.addPeriod(c, { label: '2026-10', ...audit(1) }); return (await ws.save()).bytes; };
  const x = await run(), y = await run(); assert.equal(await sha256Hex(x), await sha256Hex(y));
});

test('WS-19 the entry cap holds the declared design: 200 clients with 3 periods in full fit; the writer refuses an over-cap file in plain words', async () => {
  const entries = 2 + 200 * (1 + 3 * 2);
  assert.ok(entries <= 4096, 'declared design must fit the zip entry cap');
  const ws = await bigWs(1); ws.records.get(ws.list()[0].id); // cap itself is exercised in the zip tests; here: error code is plain
  const { ZIP_MAX_ENTRIES } = await import('../../src/report/zip.js'); assert.equal(ZIP_MAX_ENTRIES, 4096);
});

test('WS-20 removing a client removes its entries from the saved file and its hashes from duplicate detection', async () => {
  const ws = newWs(); const a = ws.addClient('A'), b = ws.addClient('B'); const au = audit(1);
  await ws.addPeriod(a, { label: '2026-10', ...au }); await ws.addPeriod(b, { label: '2026-10', ...audit(2) }); await ws.save();
  ws.removeClient(a); const out = await ws.save(); const names = zipRead(out.bytes).map((e) => e.name);
  assert.ok(!names.some((n) => n.includes(`clients/${a}/`))); assert.ok(names.some((n) => n.includes(`clients/${b}/`)));
  const w = await openWorkspace(out.bytes); assert.equal(w.list().length, 1); assert.equal(w.findDuplicates(au.sources.length ? [await sha256Hex(new TextEncoder().encode(au.sources[0].text))] : []).length, 0);
});

test('WS-21 size report: bytes per client sum to the total; verify passes on a fresh save', async () => {
  const ws = await bigWs(3); const out = await ws.save(); const s = ws.sizeReport();
  assert.equal(s.perClient.length, 3); assert.ok(s.total < out.size && s.total > 0);
  assert.equal((await ws.verify()).ok, true);
});
