// C2 attacks on B2's workspace (src/workspace/workspace.js). Synthetic data only. A red test is a finding.
// Level: Synthetic Technical. rezip() recomputes ZIP checksums, so only the MANIFEST layer can notice tampering.
import test from 'node:test';
import assert from 'node:assert/strict';
import { audit, newWs, openWorkspace, rezip, sha256Hex } from '../b2-workspace/fixtures.js';
import { readZip, zipStore } from '../../src/report/zip.js';

const utf8 = (s) => new TextEncoder().encode(s);
const tryP = async (p) => { try { return { v: await p }; } catch (e) { return { e }; } };
const lab = (i) => `2026-${String(i).padStart(2, '0')}`;
const entry = (z, name) => readZip(z).find((e) => e.name === name).bytes;
const readJson = (z, name) => JSON.parse(new TextDecoder().decode(entry(z, name)));
/** Replace entries and fix their hashes in MANIFEST.json: a self-consistent file made by an attacker or a buggy writer. */
async function rewrite(zip, changes) {
  const m = readJson(zip, 'MANIFEST.json');
  for (const [n, b] of Object.entries(changes)) m.entries[n] = { sha256: await sha256Hex(b), bytes: b.length };
  const all = { ...changes, 'MANIFEST.json': utf8(JSON.stringify(m) + '\n') };
  return rezip(zip, (es) => es.map((e) => (all[e.name] ? { name: e.name, bytes: all[e.name] } : e)));
}
async function twoClients() {
  const ws = newWs(); const A = ws.addClient('Alpha'), B = ws.addClient('Bravo');
  const a = await ws.addPeriod(A, { label: lab(10), ...audit(11) });
  const b = await ws.addPeriod(B, { label: lab(10), ...audit(12) });
  return { ws, A, B, pa: a.periodId, pb: b.periodId, bytes: (await ws.save()).bytes };
}

test('C2-W1 a snapshot of client B placed under client A (manifest consistent) is refused, never shown as A\'s', async () => {
  const { A, B, pa, pb, bytes } = await twoClients();
  const z = await rewrite(bytes, { [`clients/${A}/periods/${pa}.json`]: entry(bytes, `clients/${B}/periods/${pb}.json`) });
  const r = await tryP((await openWorkspace(z)).period(A, pa));
  assert.ok(r.e, `Alpha's period shows a report whose snapshot says clientId=${r.v?.snapshot?.clientId}`);
});

test('C2-W2 excerpts of client B placed under client A are refused (cited lines of another client\'s files)', async () => {
  const { A, B, pa, pb, bytes } = await twoClients();
  const z = await rewrite(bytes, { [`clients/${A}/excerpts/${pa}.json`]: entry(bytes, `clients/${B}/excerpts/${pb}.json`) });
  const r = await tryP((await openWorkspace(z)).period(A, pa));
  assert.ok(r.e, 'excerpts of Bravo\'s files are shown for Alpha\'s findings');
});

test('C2-W3 an index that disagrees with the client record is noticed (periodCount and hashes edited in workspace.json)', async () => {
  const { A, bytes } = await twoClients();
  const idx = readJson(bytes, 'workspace.json'); const rec = idx.clients.find((c) => c.id === A);
  rec.periodCount = 9; rec.hashes = [];
  const w = await openWorkspace(await rewrite(bytes, { 'workspace.json': utf8(JSON.stringify(idx) + '\n') }));
  const v = await w.verify(); const r = await tryP(w.periods(A)); const shown = w.list().find((c) => c.id === A);
  assert.ok(!v.ok || r.e || shown.periodCount === r.v.length, `queue says ${shown.periodCount} periods, client record has ${r.v?.length}, and duplicate protection holds ${shown.hashes.length} hashes`);
});

test('C2-W4 duplicate protection is not bypassed by a CRLF, BOM or extra-newline copy of a stored file', async () => {
  const a = audit(21);
  const variants = { crlf: (t) => t.replace(/\r?\n/g, '\r\n'), bom: (t) => '\uFEFF' + t.replace(/^\uFEFF/, ''), trailing: (t) => t.replace(/\n*$/, '\n\n') };
  const missed = [];
  for (const [name, fn] of Object.entries(variants)) {
    const ws = newWs(); const A = ws.addClient('Alpha'), B = ws.addClient('Bravo');
    await ws.addPeriod(A, { label: lab(1), ...a });
    const r = await tryP(ws.addPeriod(B, { label: lab(2), report: a.report, sources: a.sources.map((s) => ({ ...s, text: fn(s.text) })) }));
    if (r.e?.code !== 'DUPLICATE_INPUT') missed.push(name);
  }
  assert.deepEqual(missed, [], `copies of a stored file stored again as new data: ${missed}`);
});

test('C2-W5 the same file twice inside ONE import is refused, or every input keeps its cited lines', async () => {
  const ws = newWs(); const A = ws.addClient('Alpha'); const a = audit(31);
  const r = await tryP(ws.addPeriod(A, { label: lab(1), report: a.report, sources: [a.sources[0], { ...a.sources[0] }] }));
  if (r.e) return;
  const p = await ws.period(A, r.v.periodId);
  assert.equal(Object.keys(p.excerpts.files).length, p.snapshot.inputs.length, `${p.snapshot.inputs.length} inputs listed, ${Object.keys(p.excerpts.files).length} excerpt file(s)`);
});

test('C2-W6 the stored report is a copy: editing the object the caller passed in does not change the stored period', async () => {
  const ws = newWs(); const A = ws.addClient('Alpha'); const a = audit(41);
  const n = a.report.findings.length; const keep = a.report.findings.slice();
  const r = await ws.addPeriod(A, { label: lab(1), report: a.report, sources: a.sources });
  a.report.findings.length = 0;
  try { assert.equal((await ws.period(A, r.periodId)).snapshot.report.findings.length, n, 'stored snapshot aliases the caller\'s report object'); }
  finally { a.report.findings.push(...keep); }
});

test('C2-W7 values handed out by period() are copies: editing them does not edit the workspace', async () => {
  const ws = newWs(); const A = ws.addClient('Alpha'); const r = await ws.addPeriod(A, { label: lab(1), ...audit(42) });
  const p1 = await ws.period(A, r.periodId); const n = p1.snapshot.report.findings.length; const keep = p1.snapshot.report.findings.slice();
  p1.snapshot.report.findings.length = 0;
  const after = (await ws.period(A, r.periodId)).snapshot.report.findings.length;
  p1.snapshot.report.findings.push(...keep);
  assert.equal(after, n, 'a caller can change stored findings in memory, and save() would write the change');
});

test('C2-W8 a change made while save() is running is either in the saved file or still marked unsaved', async () => {
  const ws = newWs(); const A = ws.addClient('Alpha'); await ws.addPeriod(A, { label: lab(1), ...audit(51) });
  const saving = ws.save();
  const late = ws.addClient('Late-client'); const lp = ws.addPeriod(late, { label: lab(2), ...audit(52) });
  const out = await saving; await lp;
  const w = await openWorkspace(out.bytes);
  const inFile = w.list().some((c) => c.id === late && c.periodCount === 1);
  assert.ok(inFile || ws.status().dirty, 'the late client and period are neither in the saved file nor flagged unsaved');
});

test('C2-W9 two imports into one client with the same label at the same time leave one period with that label', async () => {
  const ws = newWs(); const A = ws.addClient('Alpha');
  await Promise.all([ws.addPeriod(A, { label: lab(1), ...audit(61) }), ws.addPeriod(A, { label: lab(1), ...audit(62) })]);
  const ps = await ws.periods(A);
  assert.equal(ps.filter((p) => p.label === lab(1)).length, 1, `${ps.length} periods labelled ${lab(1)}`);
});

test('C2-W10 the same file imported at the same time for two clients is stored once (double click)', async () => {
  const ws = newWs(); const A = ws.addClient('Alpha'), B = ws.addClient('Bravo'); const a = audit(71);
  const rs = await Promise.all([tryP(ws.addPeriod(A, { label: lab(1), ...a })), tryP(ws.addPeriod(B, { label: lab(1), ...a }))]);
  assert.equal(rs.filter((r) => r.v).length, 1, 'both imports succeeded: one settlement file is stored under two clients');
});

test('C2-W11 "latest period" is the newest even when labels are not ISO (Oct 2026 .. Jan 2027)', async () => {
  const ws = newWs(); const A = ws.addClient('Alpha'); let s = 80;
  for (const l of ['Oct 2026', 'Nov 2026', 'Dec 2026', 'Jan 2027']) await ws.addPeriod(A, { label: l, ...audit(++s) });
  assert.equal(ws.list()[0].latest.label, 'Jan 2027', `queue treats "${ws.list()[0].latest.label}" as the latest period`);
});

test('C2-W12 retention reduces only the oldest period to a summary, whatever the labels look like', async () => {
  const ws = newWs(); const A = ws.addClient('Alpha'); let s = 90;
  for (const l of ['Oct 2026', 'Nov 2026', 'Dec 2026', 'Jan 2027']) await ws.addPeriod(A, { label: l, ...audit(++s) });
  const plan = await ws.retentionPreview(3);
  assert.deepEqual(plan.map((p) => p.label), ['Oct 2026'], 'retention should reduce only the oldest period to a summary');
});

test('C2-W13 retention keeps duplicate protection, marks pruned periods, and the saved file verifies', async () => {
  const ws = newWs(); const A = ws.addClient('Alpha'); const first = audit(101);
  await ws.addPeriod(A, { label: lab(1), ...first });
  for (let i = 2; i <= 5; i++) await ws.addPeriod(A, { label: lab(i), ...audit(100 + i) });
  await ws.applyRetention(3);
  const w = await openWorkspace((await ws.save()).bytes);
  assert.equal((await w.verify()).ok, true);
  const ps = await w.periods(A); assert.equal(ps.filter((p) => p.snapshot === 'pruned').length, 2);
  const r = await tryP(w.addPeriod(w.addClient('Other'), { label: lab(9), ...first }));
  assert.equal(r.e?.code, 'DUPLICATE_INPUT', 'a file of a pruned period can be imported again as new');
  const pr = await w.period(A, ps[0].id); assert.ok(pr.pruned?.reason, 'pruned period has no explicit marker');
});

test('C2-W14 replacing a period is reported, and the replaced files stop blocking other clients', async () => {
  const ws = newWs(); const A = ws.addClient('Alpha'); const o = audit(111), n = audit(112);
  await ws.addPeriod(A, { label: lab(1), ...o });
  const r = await ws.addPeriod(A, { label: lab(1), ...n });
  assert.equal(r.replaced, true); assert.equal(r.runSeq, 2);
  const again = await tryP(ws.addPeriod(ws.addClient('Bravo'), { label: lab(1), ...o }));
  assert.ok(again.v, 'a replaced file still blocks other clients (stale hash)');
});

test('C2-W15 a save stamped with an invalid time is refused and leaves the workspace unsaved', async () => {
  const ws = newWs(); const A = ws.addClient('Alpha'); await ws.addPeriod(A, { label: lab(1), ...audit(121) });
  ws.now = () => 'not-a-date';
  const r = await tryP(ws.save());
  assert.ok(r.e, 'a file stamped ' + JSON.stringify(r.v?.savedAt) + ' was produced');
  assert.equal(ws.status().dirty, true); assert.equal(ws.archive, null);
});

test('C2-W16 hostile files at open: every refusal is a WorkspaceError with a plain sentence', async () => {
  const { bytes } = await twoClients();
  const patch = (name, b) => rezip(bytes, (es) => es.map((e) => (e.name === name ? { name, bytes: b } : e)));
  const bad = {
    empty: new Uint8Array(0), text: utf8('hello'), json: utf8('{"format":"sfa-workspace.v1"}'),
    truncated: bytes.slice(0, bytes.length >> 1), junkTail: (() => { const c = new Uint8Array(bytes.length + 9); c.set(bytes); return c; })(),
    manifestNotJson: patch('MANIFEST.json', utf8('{{')), manifestEntriesArray: patch('MANIFEST.json', utf8('{"format":"sfa-workspace.v1","entries":[]}')),
    manifestNull: patch('MANIFEST.json', utf8('null')),
    noIndex: rezip(bytes, (es) => es.filter((e) => e.name !== 'workspace.json')),
  };
  for (const [k, b] of Object.entries(bad)) {
    const r = await tryP(openWorkspace(b));
    assert.ok(r.e, `${k}: opened`);
    assert.equal(r.e.name, 'WorkspaceError', `${k}: ${r.e.name} "${r.e.message}" is not a plain refusal`);
    assert.ok(r.e.message.length > 20 && !/DataView|undefined|Unexpected token|Cannot read/.test(r.e.message), `${k}: engine text reached the user: ${r.e.message}`);
  }
});

test('C2-W17 a report bundle (not a workspace) is refused with a sentence that says so', async () => {
  const z = zipStore([{ name: 'MANIFEST.txt', bytes: utf8('x') }, { name: 'report.json', bytes: utf8('{}') }]);
  const r = await tryP(openWorkspace(z));
  assert.equal(r.e?.name, 'WorkspaceError'); assert.match(r.e.message, /workspace/i);
});

test('C2-W18 a snapshot changed by one byte (ZIP checksum fixed, manifest not) is refused for that client only', async () => {
  const { A, B, pa, pb, bytes } = await twoClients();
  const nm = `clients/${A}/periods/${pa}.json`;
  const z = rezip(bytes, (es) => es.map((e) => (e.name === nm ? { name: nm, bytes: (() => { const c = Uint8Array.from(e.bytes); c[c.length - 3] ^= 1; return c; })() } : e)));
  const w = await openWorkspace(z);
  assert.equal(w.list().length, 2);
  const ra = await tryP(w.period(A, pa)); assert.equal(ra.e?.code, 'ENTRY_CHANGED'); assert.equal(ra.e.entry, nm);
  assert.ok((await tryP(w.period(B, pb))).v, 'Bravo broke because Alpha was damaged');
  const v = await w.verify(); assert.equal(v.ok, false); assert.equal(v.problems.length, 1);
});

test('C2-W19 a failed import leaves no trace: no client data, no hashes, no change count', async () => {
  const ws = newWs(); const A = ws.addClient('Alpha'); await ws.save();
  const before = ws.status().changes; const a = audit(131);
  for (const bad of [{ label: '', ...a }, { label: lab(1), report: { ok: false }, sources: a.sources }, { label: lab(1), report: a.report, sources: [] }]) assert.ok((await tryP(ws.addPeriod(A, bad))).e);
  assert.equal(ws.status().changes, before); assert.equal((await ws.periods(A)).length, 0); assert.equal(ws.list()[0].hashes.length, 0);
});

test('C2-W20 a client removed while its import runs does not come back, and leaves no orphan entries in the saved file', async () => {
  const ws = newWs(); const A = ws.addClient('Alpha'); const a = audit(141);
  const p = ws.addPeriod(A, { label: lab(1), ...a }); ws.removeClient(A);
  await tryP(p);
  const bytes = (await ws.save()).bytes;
  assert.equal((await openWorkspace(bytes)).list().some((c) => c.id === A), false, 'removed client came back');
  assert.ok(!readZip(bytes).some((e) => e.name.startsWith(`clients/${A}/`)), 'orphan entries of the removed client were saved');
});

test('C2-W21 the 200-client limit holds after removals; labels differing only by case or spacing collide', async () => {
  const ws = newWs();
  for (let i = 0; i < 200; i++) ws.addClient('C' + i);
  assert.throws(() => ws.addClient('one more'), { code: 'CLIENT_LIMIT' });
  ws.removeClient(ws.list()[0].id); ws.addClient('fresh'); assert.equal(ws.list().length, 200);
  const w2 = newWs(); w2.addClient('Acme Ltd'); const accepted = [];
  for (const l of ['acme ltd', ' ACME LTD ', 'Acme  Ltd', 'Acme\u00A0Ltd']) { try { w2.addClient(l); accepted.push(l); } catch { /* refused */ } }
  assert.deepEqual(accepted, [], `accepted as a second client: ${JSON.stringify(accepted)}`);
});
