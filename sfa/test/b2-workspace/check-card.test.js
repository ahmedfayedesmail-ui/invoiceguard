// Settlement Check Card in the workspace: stored with each period, rolled up per client, noticed at intake, and old files still open.
// Pain records: R1#1, R1#7, R2#1, R3 B1/B2/B7 (inference where not sourced). SYNTHETIC files only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { audit, newWs, openWorkspace, rezip, readZip, sha256Hex } from './fixtures.js';
import { settlementChecks, checkRollup } from '../../src/report/settlement-check.js';
import { checkRollupOf } from '../../src/workspace/workspace.js';

const dec = (b) => new TextDecoder().decode(b); const enc = (s) => new TextEncoder().encode(s);
const store = async (ws, label, seed, who = 'Acme') => { const a = audit(seed); const c = ws.list().find((r) => r.label === who)?.id ?? ws.addClient(who); const r = await ws.addPeriod(c, { label, ...a }); return { a, c, r }; };

test('CC-WS-1 addPeriod stores the check result with the period, equal to a fresh settlementChecks run on the same sources and report', async () => {
  const ws = newWs(); const { a, c, r } = await store(ws, '2026-10', 3);
  const p = await ws.period(c, r.periodId);
  const fresh = await settlementChecks({ files: a.sources.map((s, index) => ({ index, text: s.text })), report: a.report });
  assert.deepEqual(p.snapshot.checks, JSON.parse(JSON.stringify(fresh)));
  assert.ok(p.snapshot.checks.length >= 1);
  assert.equal(p.snapshot.checks[0].fileSha256, p.snapshot.inputs[0].sha256, 'the card hashes the same bytes the workspace stores');
  assert.equal(r.checks.length, p.snapshot.checks.length, 'addPeriod reports the checks it stored');
});

test('CC-WS-2 the per-client rollup is files checked / nothing found / needs review, and survives save and open', async () => {
  const ws = newWs(); await store(ws, '2026-10', 3); await store(ws, '2026-11', 5);
  const rec = ws.list()[0];
  assert.equal(rec.checkRollup.files, 2); assert.equal(rec.checkRollup.recorded, 2);
  assert.equal(rec.checkRollup.nothingFound + rec.checkRollup.needsReview + rec.checkRollup.notRead, 2);
  const w2 = await openWorkspace((await ws.save()).bytes);
  assert.deepEqual(w2.list()[0].checkRollup, rec.checkRollup);
  assert.equal((await w2.verify()).ok, true);
});

test('CC-WS-3 nothing found is a plain count, not a missing row: a clean file rolls up as nothingFound', async () => {
  const ws = newWs(); const c = ws.addClient('Clean Co');
  const f = (id, total) => ['settlement-id\tsettlement-start-date\tsettlement-end-date\tdeposit-date\ttotal-amount\tcurrency\ttransaction-type\torder-id\tamount-type\tamount-description\tamount\tposted-date\tsku', `${id}\t2026-09-01\t2026-09-28\t2026-09-29\t${total}\tEUR\t\t\t\t\t\t\t`, `${id}\t\t\t\t\tEUR\tOrder\tO1\tItemPrice\tPrincipal\t10.00\t2026-09-03\tSKU-1`].join('\n') + '\n';
  const { runAudit } = await import('../../src/index.js'); const text = f('S-55', '10.00');
  const rep = runAudit({ settlements: [text] });
  await ws.addPeriod(c, { label: '2026-09', report: rep, sources: [{ source: 'settlement', text }] });
  assert.equal(ws.list()[0].checkRollup.nothingFound, 1); assert.equal(ws.list()[0].checkRollup.needsReview, 0);
});

test('CC-WS-4 intake notice: the same file, or the same settlement id in another file, is named before anything is stored; nothing is refused', async () => {
  const ws = newWs(); const { a } = await store(ws, '2026-10', 3);
  const loaded = ws.stats.clientsLoaded;
  const same = await ws.intakeNotice(a.sources.map((s) => ({ text: s.text })));
  assert.equal(same[0].kind, 'same_file'); assert.equal(same[0].clientLabel, 'Acme'); assert.equal(same[0].periodLabel, '2026-10');
  const crlf = await ws.intakeNotice(a.sources.map((s) => ({ text: '\uFEFF' + s.text.replace(/\n/g, '\r\n') })));
  assert.equal(crlf[0].kind, 'same_file', 'BOM and CRLF do not make a different file');
  const edited = await ws.intakeNotice(a.sources.map((s) => ({ text: s.text.replace('SYN-000-0000001', 'SYN-000-0000009') })));
  assert.ok(edited.some((n) => n.kind === 'same_settlement_id'));
  assert.equal(ws.stats.clientsLoaded, loaded, 'intake notice reads the index only, it loads no client');
  assert.deepEqual(await ws.intakeNotice([{ text: audit(8).sources[0].text.replaceAll('SYN-SET-100000', 'SYN-SET-100777') }]), []);
});

test('CC-WS-5 the existing duplicate refusal is unchanged', async () => {
  const ws = newWs(); const { a } = await store(ws, '2026-10', 3); const c2 = ws.addClient('Other');
  await assert.rejects(ws.addPeriod(c2, { label: '2026-10', ...a }), (e) => e.code === 'DUPLICATE_INPUT');
});

test('CC-WS-6 a workspace saved before the check card existed opens, verifies, and says "not recorded" instead of inventing a result', async () => {
  const bytes = new Uint8Array(readFileSync(new URL('./fixtures/ws-before-check-card.sfaws', import.meta.url)));
  const ws = await openWorkspace(bytes);
  assert.equal((await ws.verify()).ok, true);
  const rec = ws.list()[0];
  assert.equal(rec.checkRollup ?? null, null);
  const ps = await ws.periods(rec.id); assert.ok(typeof ps[0] === 'object' && ps[0] !== null, 'shape: ps[0] is a real object, so a missing key is a missing key'); assert.equal(ps[0].checks, undefined);
  assert.deepEqual(checkRollupOf(ps), { files: 0, nothingFound: 0, couldNotTie: 0, needsReview: 0, notRead: 0, recorded: 0 });
  const p = await ws.period(rec.id, ps[0].id); assert.ok(typeof p.snapshot === 'object' && p.snapshot !== null, 'shape: p.snapshot is a real object, so a missing key is a missing key'); assert.equal(p.snapshot.checks, undefined);
});

test('CC-WS-7 a stored rollup that disagrees with the client record is caught as an index mismatch, even when the MANIFEST is made to agree', async () => {
  const ws = newWs(); await store(ws, '2026-10', 3);
  const bytes = (await ws.save()).bytes;
  const idxEntry = readZip(bytes).find((e) => e.name === 'workspace.json'); const j = JSON.parse(dec(idxEntry.bytes));
  j.clients[0].checkRollup = { files: 9, nothingFound: 9, needsReview: 0, notRead: 0, recorded: 1 };
  const nb = enc(JSON.stringify(j)); const nsha = await sha256Hex(nb);
  const forged = rezip(bytes, (es) => es.map((e) => {
    if (e.name === 'workspace.json') return { name: e.name, bytes: nb };
    if (e.name === 'MANIFEST.json') { const m = JSON.parse(dec(e.bytes)); m.entries['workspace.json'] = { sha256: nsha, bytes: nb.length }; return { name: e.name, bytes: enc(JSON.stringify(m)) }; }
    return e;
  }));
  const w2 = await openWorkspace(forged);
  await assert.rejects(w2.periods(w2.list()[0].id), (e) => e.code === 'INDEX_MISMATCH');
});
