// R1 breaker tests for W1b (line fingerprints in .sfaws, ambiguous bucket, adapter). SYNTHETIC only. Test-only.
// Tests marked todo assert correct behaviour and fail at the reviewed head: they are defects/limits found by R1.
import test from 'node:test';
import assert from 'node:assert/strict';
import { newWs, openWorkspace, rezip, readZip, clock } from './fixtures.js';
import { createWorkspace } from '../../src/workspace/workspace.js';
import { portfolioWorldFromWorkspace } from '../../src/workspace/portfolio-adapter.js';
import { buildPortfolioQueue } from '../../src/office/portfolio-queue.js';
import { repostScan, formatMinorBig } from '../../src/office/repost-scan.js';
import { lineHash, fingerprintsFromRows, FP_ALGO } from '../../src/workspace/line-fingerprint.js';
import { parseSettlement } from '../../src/parse.js';
import { settlementText, repostLine } from './r1-fp-helper.js';

const okReport = { ok: true, reliable: true, findings: [] };
const imp = (ws, cid, label, text, extra = {}) => ws.addPeriod(cid, { label, report: structuredClone(okReport), sources: [{ source: 'settlement', text }], acceptDuplicates: true, ...extra });
const R = (n, day, over = {}) => ({ orderId: `111-${String(n).padStart(7, '0')}-7654321`, orderItemCode: `OI${n}`, shipmentId: `SH${n}`, sku: `SKU${n}`, amountType: 'ItemFees', desc: 'FBAPerUnitFulfillmentFee', amount: -(1 + n / 100), qty: 1, day, ...over });
const reopen = async (ws) => openWorkspace((await ws.save()).bytes);
const dec = (b) => new TextDecoder().decode(b);

test('FPR1-1 BigInt exact through the REAL flow (import, save, reopen, adapter, queue, view text): 3 lines of 90,000,000,000,000.00 EUR re-posted = 27,000,000,000,000,000 minor, past 2^53', async () => {
  const ws = newWs(); const cid = ws.addClient('Big');
  const rows = [1, 2, 3].map((n) => R(n, '2026-01-05', { amount: -90000000000000 }));
  await imp(ws, cid, '2026-01', settlementText({ id: 'A', rows }));
  await imp(ws, cid, '2026-02', settlementText({ id: 'B', rows: rows.map((r) => ({ ...r, day: '2026-02-07' })), start: '2026-01-15', end: '2026-01-28' }));
  const world = await portfolioWorldFromWorkspace(await reopen(ws));
  const q = buildPortfolioQueue(world, {});
  const t = q.repostTotalsByCurrency.EUR;
  assert.equal(t.possibleExcessMinor, 27000000000000000n); assert.equal(t.groups, 3);
  assert.ok(27000000000000000n > BigInt(Number.MAX_SAFE_INTEGER));
  assert.equal(formatMinorBig(t.possibleExcessMinor, 'EUR'), '270000000000000.00');
  assert.ok(q.reposts.every((g) => g.excessMinor === 9000000000000000n && g.state === 'estimate_only'));
});

test('FPR1-2 privacy: the stored snapshot entry holds no order id, SKU or description; fingerprints are 64 hex; salt is 128 bit random, per client, different in two workspaces; two clients never match', async () => {
  const mk = () => createWorkspace({ label: 'Office', now: clock() }); // default (crypto) randomness
  const ws = mk(); const a = ws.addClient('A'), b = ws.addClient('B');
  const text = settlementText({ rows: [repostLine('2026-01-05')] });
  await imp(ws, a, '2026-01', text); await imp(ws, a, '2026-02', text + ' ', {});
  await imp(ws, b, '2026-01', text); await imp(ws, b, '2026-02', text + '  ');
  const saved = await ws.save(); const entries = readZip(saved.bytes);
  const snap = entries.filter((e) => /\/periods\/.*\.json$/.test(e.name)).map((e) => dec(e.bytes));
  assert.ok(snap.length >= 4);
  // N1 (design decision recorded in docs/N1-FEE-TIMELINE-NOTES.md): feeDigest may hold SKU and fee-line labels in plain text. Narrow rule: order ids are forbidden everywhere; lineFingerprints hold no raw identifier; only the label fields of feeDigest groups are blanked before the canary check, so nothing else in the entry may carry a canary.
  for (const s of snap) {
    const j0 = JSON.parse(s); assert.ok(!/305-1234567-8901234/.test(s), 'no order id anywhere in a snapshot entry');
    const fp = j0.lineFingerprints; assert.equal(fp.algo, FP_ALGO); assert.ok(fp.lines.every((l) => /^[0-9a-f]{64}$/.test(l[0])));
    assert.ok(!/305-1234567-8901234|SKU-REPOST-9|FBAPerUnitFulfillmentFee/.test(JSON.stringify(fp)), 'lineFingerprints hold no raw identifier');
    for (const g of j0.feeDigest?.groups ?? []) { g.sku = ''; g.feeLine = ''; }
    assert.ok(!/SKU-REPOST-9|FBAPerUnitFulfillmentFee/.test(JSON.stringify(j0)), 'no plaintext identity in a snapshot entry outside the feeDigest label fields');
  }
  const salts = entries.filter((e) => /\/client\.json$/.test(e.name)).map((e) => JSON.parse(dec(e.bytes)).fingerprintSalt);
  assert.equal(salts.length, 2); assert.ok(salts.every((s) => /^[0-9a-f]{32}$/.test(s))); assert.notEqual(salts[0], salts[1]);
  const other = mk(); const c = other.addClient('A'); await imp(other, c, '2026-01', text);
  const s2 = JSON.parse(dec(readZip((await other.save()).bytes).find((e) => /\/client\.json$/.test(e.name)).bytes)).fingerprintSalt;
  assert.ok(!salts.includes(s2), 'a second workspace gets a different salt');
  const world = await portfolioWorldFromWorkspace(await openWorkspace(saved.bytes));
  const hashesOf = (cl) => new Set(cl.periods.flatMap((p) => p.lineFingerprints.lines.map((l) => l[0])));
  const [ha, hb] = world.clients.map(hashesOf); assert.ok([...ha].every((h) => !hb.has(h)), 'identical lines of two clients share no hash');
});

test('FPR1-3 canonical preimage: field shifts, quote/bracket injection, salt/algo confusion and missing-vs-empty never alias; known recall limits are measured', async () => {
  const L = (o = {}) => ({ type: 'Order', orderId: 'O1', orderItemCode: 'I1', shipmentId: 'S1', sku: 'K', amountType: 'ItemFees', desc: 'F', amount: -3.95, qty: 1, currency: 'EUR', marketplace: 'ES', ...o });
  const h = (o, salt = 's') => lineHash(L(o), salt); const base = await h({});
  assert.notEqual(await h({ orderItemCode: 'A', shipmentId: '' }), await h({ orderItemCode: '', shipmentId: 'A' }), 'field shift');
  assert.notEqual(await h({ orderId: 'O1","I1', orderItemCode: '' }), base, 'quote injection');
  assert.notEqual(await h({}, 'a'), await h({}, 'b'));
  assert.notEqual(await h({}, 's","x'), await h({ type: 'x","Order' }, 's'));
  assert.equal(await h({ shipmentId: null, orderItemCode: undefined }), await h({ shipmentId: '', orderItemCode: '' }), 'missing and empty are one value');
  assert.equal(await h({ amount: '-3.950' }), base, 'amount string forms are one value');
  assert.notEqual(await h({ currency: 'EUR' }), await h({ currency: 'GBP' }));
  assert.notEqual(await h({ marketplace: 'ES' }), await h({ marketplace: 'FR' }));
  assert.equal(base.length, 64);
});

test('FPR1-4 canonicalization recall limits, measured with the real parser: padding, quoting, amount decimals and posting day are ignored; quantity "1.0", description case and Unicode normal form change the identity', async () => {
  const text = settlementText({ rows: [repostLine('2026-01-05'), R(1, '2026-01-05'), R(2, '2026-01-05')] });
  const lines = text.split('\n'); const head = lines[0].split('\t'); const ix = Object.fromEntries(head.map((c, i) => [c, i]));
  const pick = lines.findIndex((l) => l.split('\t')[ix['order-id']] === '305-1234567-8901234');
  const fpHashes = async (mut) => { const r = lines[pick].split('\t'); mut(r); const L2 = [...lines]; L2[pick] = r.join('\t'); const rows = parseSettlement(L2.join('\n')).rows; return new Set((await fingerprintsFromRows(rows, 's')).lines.map((l) => l[0])); };
  const base = await fpHashes(() => {});
  const same = async (mut) => { const v = await fpHashes(mut); return [...v].every((x) => base.has(x)); };
  assert.ok(await same((r) => { r[ix.sku] = ' ' + r[ix.sku] + ' '; }), 'sku padding');
  assert.ok(await same((r) => { r[ix['order-id']] += ' '; }), 'order id padding');
  assert.ok(await same((r) => { r[ix.amount] += '0'; }), 'amount 3 decimals');
  assert.ok(await same((r) => { r[ix['posted-date']] = '2026-03-30'; }), 'posting day');
  assert.ok(await same((r) => { r[ix.sku] = '"' + r[ix.sku] + '"'; }), 'quoted field');
  assert.ok(!(await same((r) => { r[ix['quantity-purchased']] = '1.0'; })), 'MEASURED LIMIT: quantity "1.0" is a different identity from "1" (same limit in the rows path)');
  assert.ok(!(await same((r) => { r[ix['amount-description']] = r[ix['amount-description']].toUpperCase(); })), 'MEASURED LIMIT: description case is identity');
  assert.ok(!(await same((r) => { r[ix.sku] = 'e\u0301'; })), 'MEASURED LIMIT: no Unicode normalisation (sanity: a changed sku differs)');
});

test('FPR1-5 .sfaws tamper through open and Verify: a changed lineFingerprints entry (ZIP checksums recomputed) is refused or caught, never silently compared', async () => {
  const ws = newWs(); const cid = ws.addClient('T'); const rows = [R(1, '2026-01-05')];
  await imp(ws, cid, '2026-01', settlementText({ id: 'A', rows })); await imp(ws, cid, '2026-02', settlementText({ id: 'B', rows, start: '2026-01-15', end: '2026-01-28' }));
  const bytes = (await ws.save()).bytes;
  const forged = rezip(bytes, (es) => es.map((e) => { if (!/\/periods\/.*\.json$/.test(e.name)) return e; const j = JSON.parse(dec(e.bytes)); if (j.lineFingerprints) j.lineFingerprints.lines = []; return { name: e.name, bytes: new TextEncoder().encode(JSON.stringify(j)) }; }));
  let caught = false;
  try { const re = await openWorkspace(forged); const v = await re.verify(); caught = (v.problems ?? v ?? []).length > 0 || v.ok === false; if (!caught) { const w = await portfolioWorldFromWorkspace(re); caught = false; void w; } } catch { caught = true; }
  assert.ok(caught, 'an edited fingerprint entry must be refused at open, at read, or reported by Verify');
  // the adapter must not turn a tampered period into "no duplicates visible"
  let silent = false;
  try { const re = await openWorkspace(forged); const w = await portfolioWorldFromWorkspace(re); const s = repostScan(w.clients); silent = s.items.length === 0 && s.notCheckable.length === 0 && s.periodsWithoutRows === 0 && s.periodsScanned > 0; } catch { silent = false; }
  assert.equal(silent, false, 'tampered fingerprints must not give a clean-looking empty result');
});

test('FPR1-6 replace, double import, prune and legacy, through the real workspace: no stale group, no accumulation, prune and legacy are reported not-checkable with a reason', async () => {
  const ws = newWs(); const cid = ws.addClient('Flow'); const rows = [R(1, '2026-01-05'), R(2, '2026-01-05')];
  await imp(ws, cid, '2026-01', settlementText({ id: 'A', rows }));
  await imp(ws, cid, '2026-02', settlementText({ id: 'B', rows, start: '2026-01-15', end: '2026-01-28' }));
  const run = async (w) => repostScan((await portfolioWorldFromWorkspace(await reopen(w))).clients);
  let s = await run(ws); assert.equal(s.items.length, 2);
  await imp(ws, cid, '2026-02', settlementText({ id: 'B', rows, start: '2026-01-15', end: '2026-01-28' })); // same label twice: replace
  s = await run(ws); assert.equal(s.items.length, 2, 'double import under one label does not double the groups'); assert.equal(s.totalsByCurrency.EUR.groups, 2);
  assert.equal((await ws.periods(cid)).length, 2);
  const salt1 = JSON.parse(dec(readZip((await ws.save()).bytes).find((e) => /\/client\.json$/.test(e.name)).bytes)).fingerprintSalt;
  await imp(ws, cid, '2026-02', settlementText({ id: 'B2', rows: [R(9, '2026-02-02')], start: '2026-01-15', end: '2026-01-28' })); // corrected period replaces
  s = await run(ws); assert.equal(s.items.length, 0, 'no stale group after the period is replaced'); assert.equal(s.periodsScanned, 2);
  const salt2 = JSON.parse(dec(readZip((await ws.save()).bytes).find((e) => /\/client\.json$/.test(e.name)).bytes)).fingerprintSalt; assert.equal(salt1, salt2, 'salt never changes on replace');
  // prune: three more periods, keep 1
  await imp(ws, cid, '2026-03', settlementText({ id: 'C', rows: [R(9, '2026-03-02')], start: '2026-02-01', end: '2026-02-14' }));
  ws.setRetention(1); await ws.applyRetention(1);
  s = await run(ws); assert.ok(s.notCheckable.some((x) => /retention/.test(x.reason)), 'pruned periods are listed, with the reason');
  assert.equal(s.items.length, 0);
  // legacy: a period saved before fingerprints existed
  const legacy = { list: () => [{ id: 'c1', label: 'Old' }], client: async () => ({ client: { fingerprintSalt: null } }), periods: async () => [{ id: 'p1', label: '2025-12', seq: 1, snapshot: 'full' }, { id: 'p2', label: '2026-01', seq: 2, snapshot: 'full' }], period: async () => ({ snapshot: { report: okReport, runSeq: 1 } }) };
  const lw = await portfolioWorldFromWorkspace(legacy); const ls = repostScan(lw.clients);
  assert.equal(ls.notCheckable.length, 2); assert.ok(ls.notCheckable.every((x) => /saved before line fingerprints existed/.test(x.reason))); assert.equal(ls.items.length, 0);
  // legacy + new mixed in one client: the new period alone cannot form a group, and is not reported as clean
  const mixed = structuredClone(lw); mixed.clients[0].periods[1] = { ...mixed.clients[0].periods[1], fingerprintStatus: undefined, lineFingerprints: await fingerprintsFromRows([{ type: 'Order', orderId: 'O', orderItemCode: 'I', shipmentId: 'S', amount: -2, currency: 'EUR', marketplace: 'ES', file: 0, line: 2 }], 's') };
  const ms = repostScan(mixed.clients); assert.equal(ms.notCheckable.length, 1); assert.equal(ms.items.length, 0);
});

test('FPR1-7 ambiguous bucket: blank shipment id AND blank item code never reach the primary lane or any total; one blank id alone still does; recall loss measured on a planted blank-id re-post', async () => {
  const ws = newWs(); const cid = ws.addClient('Amb');
  const both = R(1, '2026-01-05', { shipmentId: '', orderItemCode: '' }), onlyShip = R(2, '2026-01-05', { shipmentId: '' }), onlyItem = R(3, '2026-01-05', { orderItemCode: '' }), strong = R(4, '2026-01-05');
  const rows = [both, onlyShip, onlyItem, strong];
  await imp(ws, cid, '2026-01', settlementText({ id: 'A', rows }));
  await imp(ws, cid, '2026-02', settlementText({ id: 'B', rows: rows.map((r) => ({ ...r, day: '2026-02-07' })), start: '2026-01-15', end: '2026-01-28' }));
  const world = await portfolioWorldFromWorkspace(await reopen(ws));
  const s = repostScan(world.clients); const q = buildPortfolioQueue(world, {});
  assert.equal(s.items.length, 3, 'strong, only-shipment-blank, only-item-blank all stay primary'); assert.equal(s.ambiguous.length, 1);
  const a = s.ambiguous[0]; assert.ok(!('excessMinor' in a) && !('possibleExcessMinor' in a) && !('amountMinor' in a) && !('minor' in a));
  assert.ok(!/\d+\.\d\d\s?EUR/.test(a.text), 'no money figure in the ambiguous text');
  assert.equal(s.totalsByCurrency.EUR.groups, 3);
  const want = rows.slice(1).reduce((t, r) => t + BigInt(Math.round(Math.abs(r.amount) * 100)), 0n);
  assert.equal(s.totalsByCurrency.EUR.possibleExcessMinor, want, 'the ambiguous line adds nothing to the total');
  assert.equal(q.repostAmbiguous.length, 1);
  console.log(`# FPR1-7 recall: planted blank-id re-post groups=1 primary=0 ambiguous=1 (a genuine re-post with both ids blank is not counted: recall loss on that shape is 100%, by ruling)`);
});

test('FPR1-8 scan-level hardening on stored fingerprints: unreadable minor strings, a flipped weak flag, an unknown schema', async () => {
  const L = (o = {}) => ({ type: 'Order', orderId: 'O1', orderItemCode: 'I1', shipmentId: 'S1', amount: -3.95, qty: 1, currency: 'EUR', marketplace: 'ES', file: 0, line: 1, day: '2026-01-05', ...o });
  const cs = (a, b) => repostScan([{ clientId: 'C', periods: [{ periodId: 'p1', order: 1, lineFingerprints: a }, { periodId: 'p2', order: 2, lineFingerprints: b }] }]);
  const g = () => fingerprintsFromRows([L()], 's');
  { const b = await g(); b.lines[0][3] = 'abc'; const r = await cs(await g(), b); assert.ok(r.notCheckable.length > 0 || r.hashCollisions > 0, 'a non-numeric minor string must be reported somewhere, not vanish'); }
  { const b = await g(); b.algo = 'other'; const r = await cs(await g(), b); assert.equal(r.notCheckable.length, 1); assert.equal(r.items.length, 0); }
});

test('FPR1-8b', async () => {
  const L = (o = {}) => ({ type: 'Order', orderId: 'O1', orderItemCode: 'I1', shipmentId: 'S1', amount: -3.95, qty: 1, currency: 'EUR', marketplace: 'ES', file: 0, line: 1, day: '2026-01-05', ...o });
  const w = () => fingerprintsFromRows([L({ shipmentId: '', orderItemCode: '' })], 's');
  const a = await w(); a.lines[0][7] = 0;
  const r = repostScan([{ clientId: 'C', periods: [{ periodId: 'p1', order: 1, lineFingerprints: a }, { periodId: 'p2', order: 2, lineFingerprints: await w() }] }]);
  assert.equal(r.items.length, 0, 'if any occurrence is weak the match is ambiguous, never a primary figure');
});

test('FPR1-9', async () => {
  const ws = newWs(); const cid = ws.addClient('X'); const rows = [R(1, '2026-01-05')];
  await imp(ws, cid, '2026-01', settlementText({ id: 'A', rows }));
  const bytes = (await ws.save()).bytes;
  const forged = rezip(bytes, (es) => es.map((e) => (/\/client\.json$/.test(e.name) ? { name: e.name, bytes: new TextEncoder().encode(dec(e.bytes).replace('"X"', '"Y"')) } : e)));
  let w = null, threw = false; try { w = await portfolioWorldFromWorkspace(await openWorkspace(forged)); } catch { threw = true; }
  assert.ok(threw || (w.skippedClients ?? 0) > 0 || w.clients.length === 1, 'a client the adapter could not read must be counted or raised, not dropped from the world');
});
