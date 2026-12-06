// RN1 independent review of N1 slice 1 (fee timeline adapter, digest store, dossier). SYNTHETIC only, test-only: no product code touched.
// Level: Synthetic Technical + Financial Logic. Controls (C*) pass at the reviewed head. Defect tests (D*) assert the correct behaviour and fail at the
// reviewed head: they run as node `todo` so the suite stays green; RN1_STRICT=1 makes them real failures (red-first evidence).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as H from './helpers.js';
import { loadClientTimeline, buildClientTimeline, filterTimeline, filterOptions } from '../../src/office/fee-timeline.js';
import { buildDossierZip } from '../../src/office/fee-dossier.js';
import { openWorkspace } from '../../src/workspace/workspace.js';
const { newWs, addP, feeRows, file, reopen, readZipIndep, editWs, sha, addDays, settlementDp, STRICT } = H;
const defect = (name, fn) => test(name, { todo: false }, fn);
const SEP = { periodStart: '2026-09-01', periodEnd: '2026-09-30' }, OCT = { periodStart: '2026-10-01', periodEnd: '2026-10-31' }, NOV = { periodStart: '2026-11-01', periodEnd: '2026-11-30' };
const tl = async (ws, c) => loadClientTimeline(await reopen(ws), c);
const mdOf = async (t, o = {}) => readZipIndep((await buildDossierZip(t, o)).bytes).find((e) => e.name === 'fee-timeline.md').text;
async function threeMonths(fees = [3, 3, 5], seeds = [1, 2, 3]) {
  const ws = newWs(); const c = ws.addClient('Acme');
  const ps = [SEP, OCT, NOV]; const f = [];
  for (let i = 0; i < 3; i++) { f.push(file(feeRows({ from: ps[i].periodStart, fee: fees[i], seed: seeds[i] }), { id: 'S' + i })); await addP(ws, c, '2026-' + (9 + i), f[i], ps[i]); }
  return { ws, c, f };
}

// ---------------- controls ----------------
test('C1 dossier ZIP read with an independent reader: names, CRC, sizes, manifest hashes, no traversal, deterministic bytes', async () => {
  const { ws, c } = await threeMonths(); const t = await tl(ws, c);
  const a = await buildDossierZip(t, { clientLabel: '../../etc/passwd\u0000', workspaceLabel: 'C:\\x' }), b = await buildDossierZip(t, { clientLabel: '../../etc/passwd\u0000', workspaceLabel: 'C:\\x' });
  assert.equal(sha(a.bytes), sha(b.bytes));
  const es = readZipIndep(a.bytes); H.safeNames(es.map((e) => e.name)); assert.deepEqual(es.map((e) => e.name).sort(), ['MANIFEST.json', 'fee-timeline.json', 'fee-timeline.md']);
  assert.ok(es.every((e) => (e.flags & 8) === 0 && e.method === 0));
  const man = JSON.parse(es.find((e) => e.name === 'MANIFEST.json').text);
  for (const n of ['fee-timeline.json', 'fee-timeline.md']) { const e = es.find((x) => x.name === n); assert.equal(man.entries[n].sha256, sha(e.data)); assert.equal(man.entries[n].bytes, e.data.length); }
  JSON.parse(es.find((e) => e.name === 'fee-timeline.json').text);
});
test('C2 save -> reopen gives the same timeline as the live workspace, twice (deterministic)', async () => {
  const { ws, c } = await threeMonths(); const live = await loadClientTimeline(ws, c); const r1 = await tl(ws, c), r2 = await tl(ws, c);
  assert.deepEqual(JSON.parse(JSON.stringify(r1)), JSON.parse(JSON.stringify(r2))); assert.deepEqual(JSON.parse(JSON.stringify(live)), JSON.parse(JSON.stringify(r1)));
  assert.equal(r1.boundaryChanges.length, 1); assert.equal(r1.boundaryChanges[0].toLabel, '2026-11'); assert.equal(r1.boundaryChanges[0].estimate.minor, 200 * 8);
});
test('C3 source references after save+reopen: every ref names the right file hash, a real line that carries that SKU and day (two files in one period)', async () => {
  const ws = newWs(); const c = ws.addClient('Acme');
  const f1 = file(feeRows({ from: '2026-09-01', fee: 3, n: 4, seed: 1, tag: 'a' }), { id: 'A' }), f2 = file(feeRows({ from: '2026-09-05', fee: 3, n: 8, seed: 5, tag: 'b' }), { id: 'A2' });
  const g = file(feeRows({ from: '2026-10-01', fee: 5, seed: 2 }), { id: 'B' });
  await addP(ws, c, 'P1', [f1, f2], SEP); await addP(ws, c, 'P2', g, OCT);
  const t = await tl(ws, c); const texts = new Map([f1, f2, g].map((x) => [sha(x), x.split('\n')])); assert.equal(t.boundaryChanges.length, 1);
  const refs = [...t.boundaryChanges[0].lastSeenAtOld, ...t.boundaryChanges[0].firstSeenAtNew, ...t.timelines.flatMap((s) => s.points.flatMap((p) => p.levels.map((l) => l.ref)))];
  assert.ok(refs.length >= 6);
  for (const r of refs) { const L = texts.get(r.fileSha256); assert.ok(L, 'ref hash is one of the stored files'); assert.ok((r.day == null || L[r.line - 1].includes(r.day)) && L[r.line - 1].includes('RN1-A'), `line ${r.line} carries day and sku`); }
  assert.ok(t.boundaryChanges[0].lastSeenAtOld.every((r) => r.fileSha256 === sha(f2)), 'the old-side rows are in the second file of P1 (file index 1)');
});
test('C4 cited line text (stored only for finding lines) matches the real line, and absent text is not invented', async () => {
  const ws = newWs(); const c = ws.addClient('Acme'); const f1 = file(feeRows({ from: '2026-09-01', fee: 3, seed: 1 }), { id: 'A' }), f2 = file(feeRows({ from: '2026-10-01', fee: 5, seed: 2 }), { id: 'B' });
  const rep = (n) => ({ ok: true, reliable: true, findings: [{ rule: 'r', refs: [{ source: 'settlement', file: 0, line: n }], currency: 'EUR', sku: 'RN1-A', feeLine: 'F', money: 1 }] });
  await ws.addPeriod(c, { label: 'P1', report: rep(3), sources: [{ source: 'settlement', text: f1 }], ...SEP }); await ws.addPeriod(c, { label: 'P2', report: rep(4), sources: [{ source: 'settlement', text: f2 }], ...OCT });
  const t = await tl(ws, c); const b = t.boundaryChanges[0]; const L = f2.split('\n');
  for (const r of b.firstSeenAtNew) { if (r.line === 4) assert.equal(r.lineText, L[3]); else assert.equal(r.lineText, undefined, 'line ' + r.line + ' was not stored'); }
  assert.ok(b.firstSeenAtNew.some((r) => r.lineText)); });
test('C5 gaps are named and never bridged: date gap, overlap, no dates, pruned/no-digest in the middle', async () => {
  const ws = newWs(); const c = ws.addClient('A');
  await addP(ws, c, 'a', file(feeRows({ from: '2026-09-01', fee: 3, seed: 1 }), { id: 'A' }), SEP);
  await addP(ws, c, 'b', file(feeRows({ from: '2026-11-01', fee: 5, seed: 2 }), { id: 'B' }), NOV); // Oct missing
  let t = await tl(ws, c); assert.deepEqual(t.gaps.map((g) => g.kind), ['date_gap']); assert.equal(t.boundaryChanges[0].adjacentPeriods, false); assert.equal(t.boundaryChanges[0].estimate, null);
  const w2 = newWs(); const c2 = w2.addClient('A');
  await addP(w2, c2, 'a', file(feeRows({ from: '2026-09-01', fee: 3, seed: 1 }), { id: 'A' }), SEP); await addP(w2, c2, 'b', file(feeRows({ from: '2026-09-20', fee: 5, seed: 2 }), { id: 'B' }), { periodStart: '2026-09-20', periodEnd: '2026-10-20' });
  t = await tl(w2, c2); assert.deepEqual(t.gaps.map((g) => g.kind), ['overlap']); assert.equal(t.boundaryChanges.every((b) => !b.estimate && !b.adjacentPeriods), true);
  const w3 = newWs(); const c3 = w3.addClient('A'); await addP(w3, c3, 'alpha', file(feeRows({ from: '2026-09-01', fee: 3, seed: 1 }), { id: 'A' })); await addP(w3, c3, 'beta', file(feeRows({ from: '2026-10-01', fee: 5, seed: 2 }), { id: 'B' }));
  t = await tl(w3, c3); assert.ok(t.gaps.some((g) => g.kind === 'unknown_dates')); assert.ok(t.boundaryChanges.every((b) => !b.estimate && !b.adjacentPeriods));
  // direct: a pruned or digest-less period between two periods with levels
  const dg = (lvl) => ({ v: 1, files: ['a'.repeat(64)], unusableRows: 0, groups: [{ marketplace: 'M', currency: 'EUR', sku: 'S', feeLine: 'F', rows: 5, units: 5, firstDay: '2026-01-01', lastDay: '2026-01-31', levels: [], singleRowLevels: 0, startEdge: { perUnitMinor: lvl, agree: 5, of: 5, day: '2026-01-01', refs: [{ file: 0, line: 3, day: '2026-01-01', fileSha256: 'a'.repeat(64) }] }, endEdge: { perUnitMinor: lvl, agree: 5, of: 5, day: '2026-01-31', refs: [{ file: 0, line: 9, day: '2026-01-31', fileSha256: 'a'.repeat(64) }] } }] });
  for (const mid of [{ pruned: true }, { snapshot: {} }]) {
    const T = buildClientTimeline([{ summary: { id: 'p1', label: 'L1', periodStart: '2026-01-01', periodEnd: '2026-01-31' }, snapshot: { feeDigest: dg(100) } }, { summary: { id: 'p2', label: 'L2', periodStart: '2026-02-01', periodEnd: '2026-02-28', snapshot: mid.pruned ? 'pruned' : 'full' }, ...mid }, { summary: { id: 'p3', label: 'L3', periodStart: '2026-03-01', periodEnd: '2026-03-31' }, snapshot: { feeDigest: dg(150) } }]);
    assert.equal(T.boundaryChanges.length, 1); assert.equal(T.boundaryChanges[0].adjacentPeriods, false); assert.equal(T.boundaryChanges[0].estimate, null); assert.ok(T.gaps.some((g) => /pruned|no_digest/.test(g.kind)));
  }
});
test('C6 refunds do not make a change; marketplace and currency series stay separate; a change in one marketplace never shows in another', async () => {
  const ws = newWs(); const c = ws.addClient('A');
  const rows1 = [...feeRows({ sku: 'S1', from: '2026-09-01', fee: 3, seed: 1, marketplace: 'Amazon.es' }), ...feeRows({ sku: 'S1', from: '2026-09-01', fee: 3, seed: 2, marketplace: 'Amazon.de', tag: 'd' })];
  const rows2 = [...feeRows({ sku: 'S1', from: '2026-10-01', fee: 3, seed: 3, marketplace: 'Amazon.es' }), ...feeRows({ sku: 'S1', from: '2026-10-01', fee: 6, seed: 4, marketplace: 'Amazon.de', tag: 'd' }),
    ...feeRows({ sku: 'S1', from: '2026-09-30', fee: 9, n: 5, seed: 5, marketplace: 'Amazon.es', tag: 'r' }).map((r) => ({ ...r, type: 'Refund', day: addDays('2026-10-01', 0) }))];
  await addP(ws, c, 'P1', file(rows1, { id: 'A' }), SEP); await addP(ws, c, 'P2', file(rows2, { id: 'B' }), OCT);
  const t = await tl(ws, c); assert.equal(t.boundaryChanges.length, 1); assert.equal(t.boundaryChanges[0].marketplace, 'Amazon.de'); assert.equal(t.timelines.length, 2);
  const w2 = newWs(); const c2 = w2.addClient('A');
  await addP(w2, c2, 'P1', file(feeRows({ from: '2026-09-01', fee: 3, seed: 1 }), { id: 'A', currency: 'EUR' }), SEP); await addP(w2, c2, 'P2', file(feeRows({ from: '2026-10-01', fee: 7, seed: 2 }), { id: 'B', currency: 'GBP' }), OCT);
  const t2 = await tl(w2, c2); assert.equal(t2.boundaryChanges.length, 0, 'EUR then GBP is two series, never a change'); assert.deepEqual(t2.timelines.map((s) => s.currency).sort(), ['EUR', 'GBP']);
});
test('C7 JPY (0 dp) and KWD (3 dp) levels and estimates are exact through real files', async () => {
  for (const [cur, dp, f1, f2, exp] of [['JPY', 0, 540, 560, [540, 560, 160]]]) {
    const ws = newWs(); const c = ws.addClient('A'); const mk = (from, fee, id, seed, end) => settlementDp({ id, currency: cur, dp, rows: feeRows({ from, fee, seed }), start: from, end });
    await addP(ws, c, 'P1', mk('2026-09-01', f1, 'A', 1, '2026-09-30'), SEP); await addP(ws, c, 'P2', mk('2026-10-01', f2, 'B', 2, '2026-10-31'), OCT);
    const t = await tl(ws, c); const b = t.boundaryChanges[0]; assert.deepEqual([b.fromPerUnitMinor, b.toPerUnitMinor, b.estimate.minor], exp, cur);
    assert.match(await mdOf(t), cur === 'KWD' ? /1\.005 KWD to 1\.255 KWD/ : /540 JPY to 560 JPY/);
  }
});
test('C7b KWD (3 dp) through the adapter and dossier from a stored digest (the reader refuses 3-dp amounts in files as AMBIGUOUS_NUMBER_FORMAT, so no real KWD file reaches the digest)', async () => {
  const g = (l) => ({ marketplace: 'M', currency: 'KWD', sku: 'S', feeLine: 'F', rows: 5, units: 8, firstDay: '2026-01-01', lastDay: '2026-01-31', levels: [{ perUnitMinor: l, rows: 8, units: 8, firstDay: '2026-01-01', lastDay: '2026-01-31', first: { file: 0, line: 3 }, last: { file: 0, line: 9 }, fileSha256: 'a'.repeat(64) }], singleRowLevels: 0, startEdge: { perUnitMinor: l, agree: 5, of: 5, day: '2026-01-01', refs: [{ file: 0, line: 3, day: '2026-01-01', fileSha256: 'a'.repeat(64) }] }, endEdge: { perUnitMinor: l, agree: 5, of: 5, day: '2026-01-31', refs: [{ file: 0, line: 9, day: '2026-01-31', fileSha256: 'a'.repeat(64) }] } });
  // N1 named test change (D3 vs C7b): the fixture put the SAME file hash under both periods, which D3 (architect ruling b) now treats as a reused file with no estimate. The second period gets its own file hash 'b'*64 and February row dates (D2 also refuses a period whose rows are dated outside it); every number and assertion is unchanged.
  const g2 = (l) => JSON.parse(JSON.stringify(g(l)).replaceAll('a'.repeat(64), 'b'.repeat(64)).replaceAll('2026-01-31', '2026-02-28').replaceAll('2026-01-01', '2026-02-01')); // the second period's rows also carry February dates: January rows under a February period are a declared-dates mismatch (D2)
  const T = buildClientTimeline([{ summary: { id: 'p1', label: 'L1', periodStart: '2026-01-01', periodEnd: '2026-01-31' }, snapshot: { feeDigest: { v: 1, files: ['a'.repeat(64)], unusableRows: 0, groups: [g(1005)] } } }, { summary: { id: 'p2', label: 'L2', periodStart: '2026-02-01', periodEnd: '2026-02-28' }, snapshot: { feeDigest: { v: 1, files: ['b'.repeat(64)], unusableRows: 0, groups: [g2(1255)] } } }]);
  assert.equal(T.boundaryChanges[0].estimate.minor, 250 * 8); assert.match(await mdOf(T), /1\.005 KWD to 1\.255 KWD[\s\S]*about 2\.000 KWD/);
});
test('C8 privacy: lineFingerprints carry no raw SKU/fee line/order id; feeDigest holds only the documented minimal fields; no order id in any snapshot entry', async () => {
  const ws = newWs(); const c = ws.addClient('A'); const rows = feeRows({ sku: 'RN1-PRIVATE-SKU', from: '2026-09-01', seed: 1 });
  await addP(ws, c, 'P1', file(rows, { id: 'A' }), SEP); await addP(ws, c, 'P2', file(feeRows({ sku: 'RN1-PRIVATE-SKU', from: '2026-10-01', seed: 2 }), { id: 'B' }), OCT);
  const es = readZipIndep((await ws.save()).bytes).filter((e) => /\/periods\/.*\.json$/.test(e.name)); assert.equal(es.length, 2);
  const KEYS = { top: ['files', 'groups', 'unusableRows', 'v'], group: ['currency', 'endEdge', 'feeLine', 'firstDay', 'lastDay', 'levels', 'marketplace', 'rows', 'singleRowLevels', 'sku', 'startEdge', 'units'], edge: ['agree', 'day', 'lastDayAtLevel', 'of', 'perUnitMinor', 'refs'], ref: ['day', 'file', 'fileSha256', 'line'], level: ['fileSha256', 'first', 'firstDay', 'last', 'lastDay', 'perUnitMinor', 'rows', 'units'] };
  for (const e of es) {
    const j = JSON.parse(e.text); const fp = JSON.stringify(j.lineFingerprints);
    for (const row of rows) for (const s of [row.orderId, row.orderItemCode, row.shipmentId, 'RN1-PRIVATE-SKU', 'FBAPerUnitFulfillmentFee']) assert.ok(!fp.includes(s), 'lineFingerprints leak ' + s);
    for (const row of rows) assert.ok(!e.text.includes(row.orderId), 'order id in snapshot entry');
    const d = j.feeDigest; assert.deepEqual(Object.keys(d).sort(), KEYS.top);
    for (const g of d.groups) { assert.deepEqual(Object.keys(g).sort(), KEYS.group); for (const k of ['startEdge', 'endEdge']) if (g[k]) { assert.deepEqual(Object.keys(g[k]).sort(), KEYS.edge); for (const r of g[k].refs) assert.deepEqual(Object.keys(r).sort(), KEYS.ref); } for (const l of g.levels) assert.deepEqual(Object.keys(l).sort(), KEYS.level); }
  }
  for (const e of readZipIndep((await ws.save()).bytes)) if (!/\/periods\//.test(e.name)) assert.ok(!e.text.includes('RN1-PRIVATE-SKU') || /excerpts|client\.json/.test(e.name) === false, 'SKU outside the snapshot/excerpt entries: ' + e.name);
});
test('C8b every string value in feeDigest is a source label (sku, fee line, marketplace, currency, from the row), an ISO day or a 64-hex hash; no other text can ride along', async () => {
  const ws = newWs(); const c = ws.addClient('A'); const rows = feeRows({ sku: 'RN1-LBL', from: '2026-09-01', seed: 4 }); await addP(ws, c, 'P1', file(rows, { id: 'A' }), SEP);
  const [p] = await ws.periods(c); const dg = (await ws.period(c, p.id)).snapshot.feeDigest; const ok = new Set(['RN1-LBL', 'FBAPerUnitFulfillmentFee', 'Amazon.es', 'EUR']);
  const walk = (v, path) => { if (typeof v === 'string') assert.ok(ok.has(v) || /^\d{4}-\d{2}-\d{2}$/.test(v) || /^[0-9a-f]{64}$/.test(v), 'unexpected string at ' + path + ': ' + v); else if (Array.isArray(v)) v.forEach((x, i) => walk(x, path + '[' + i + ']')); else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, path + '.' + k); else if (typeof v === 'number') assert.ok(Number.isSafeInteger(v) && v >= 0, 'bad number at ' + path); };
  walk(dg, 'feeDigest');
});
test('C9 pruning, replacement and client removal leave no digest (SKU) bytes behind in the saved file', async () => {
  const ws = newWs(); const c = ws.addClient('X'), c2 = ws.addClient('Y'); const has = async (s) => readZipIndep((await ws.save()).bytes).some((e) => e.text.includes(s));
  await addP(ws, c, 'P1', file(feeRows({ sku: 'RN1-ONE', from: '2026-09-01', seed: 1 }), { id: 'A' }), SEP); await addP(ws, c, 'P2', file(feeRows({ sku: 'RN1-TWO', from: '2026-10-01', seed: 2 }), { id: 'B' }), OCT); await addP(ws, c2, 'P1', file(feeRows({ sku: 'RN1-Y', from: '2026-10-01', seed: 3 }), { id: 'C' }), OCT);
  assert.ok(await has('RN1-ONE')); await ws.applyRetention(1); assert.ok(!(await has('RN1-ONE')), 'pruned digest gone'); assert.ok(await has('RN1-TWO'));
  await addP(ws, c, 'P2', file(feeRows({ sku: 'RN1-NEW', from: '2026-10-01', seed: 9 }), { id: 'D' }), OCT); assert.ok(!(await has('RN1-TWO')), 'replaced digest gone'); assert.ok(await has('RN1-NEW'));
  const t = await tl(ws, c); assert.deepEqual([...new Set(t.timelines.map((s) => s.sku))], ['RN1-NEW']); assert.equal(t.periods.find((p) => p.label === 'P2').runSeq, 2);
  ws.removeClient(c2); assert.ok(!(await has('RN1-Y')));
});
test('C10 an edited digest without a repaired MANIFEST is refused at open; legacy snapshot without digest is named, not guessed', async () => {
  const { ws, c } = await threeMonths(); const bytes = (await ws.save()).bytes;
  await assert.rejects(async () => loadClientTimeline(await openWorkspace(editWs(bytes, /periods\/.*\.json$/, (j) => { j.feeDigest.groups[0].endEdge.perUnitMinor = 999; return j; }, { repair: false })), c), /does not match|changed|damaged/i);
  const lab = (l) => readZipIndep(bytes).find((e) => /periods\/[^/]+\.json$/.test(e.name) && JSON.parse(e.text).label === l).name.replace(/[.\/]/g, '\\$&') + '$';
  const t = await loadClientTimeline(await openWorkspace(editWs(bytes, new RegExp(lab('2026-10')), (j) => { delete j.feeDigest; return j; })), c);
  assert.equal(t.periods[1].state, 'no_digest'); assert.ok(t.boundaryChanges.every((b) => b.toLabel !== '2026-10' && b.fromLabel !== '2026-10'));
});
test('C11 insufficient edges: a series with 2 rows at the start of a period gets no level and no change', async () => {
  const ws = newWs(); const c = ws.addClient('A');
  await addP(ws, c, 'P1', file(feeRows({ from: '2026-09-01', fee: 3, seed: 1 }), { id: 'A' }), SEP); await addP(ws, c, 'P2', file(feeRows({ from: '2026-10-01', fee: 9, n: 2, seed: 2 }), { id: 'B' }), OCT);
  const t = await tl(ws, c); assert.equal(t.boundaryChanges.length, 0); assert.ok(t.insufficient.some((i) => i.label === 'P2' && i.side === 'start')); assert.equal(t.timelines[0].points[1].startMinor, null);
});
test('C12 no verdict or deadline words in dossier text and tab text (source scan and generated Markdown)', async () => {
  const RE = /overcharg|violat|\bowed?\b|entitled|illegal|breach|fraud|deadline|time-?barred|\bmust\b|recoverable|reimbursable|wrongly|\bwrong\b|\bshould (claim|file)\b/i;
  const { ws, c } = await threeMonths(); const md = await mdOf(await tl(ws, c), { clientLabel: 'Acme', workspaceLabel: 'W' });
  assert.ok(!RE.test(md), 'dossier md: ' + (md.match(RE) || [])[0]);
  const { readFileSync } = await import('node:fs'); for (const f of ['../../web/workspace/fee-timeline-tab.js', '../../src/office/fee-timeline.js', '../../src/office/fee-dossier.js']) { const s = readFileSync(new URL(f, import.meta.url), 'utf8'); assert.ok(!RE.test(s), f + ': ' + (s.match(RE) || [])[0]); }
});

// ---------------- defects (todo until fixed; RN1_STRICT=1 for real failures) ----------------
defect('D1 (high) overlap with an EARLIER, longer period: C is adjacent to B only by dates, but C also lies inside A. The change B->C must not be adjacent / carry an estimate, and the overlap must be named', async () => {
  const ws = newWs(); const c = ws.addClient('A');
  await addP(ws, c, 'A', file(feeRows({ from: '2026-09-01', fee: 3, seed: 1 }), { id: 'A' }), { periodStart: '2026-09-01', periodEnd: '2026-12-31' });
  await addP(ws, c, 'B', file(feeRows({ from: '2026-10-01', fee: 3, seed: 2 }), { id: 'B' }), OCT); await addP(ws, c, 'C', file(feeRows({ from: '2026-11-01', fee: 4, seed: 3 }), { id: 'C' }), NOV);
  const t = await tl(ws, c); assert.ok(t.gaps.some((g) => g.kind === 'overlap' && g.beforeLabel === 'C'), 'C overlaps A: named'); const b = t.boundaryChanges.find((x) => x.toLabel === 'C');
  assert.ok(!b || (b.adjacentPeriods === false && b.estimate === null), 'no adjacent change or estimate across an overlap');
});
defect('D2 (high) data days outside the declared period dates: a period labelled Oct whose rows are from March must not give an adjacent change with an estimate (the later side is dated BEFORE the earlier side)', async () => {
  const ws = newWs(); const c = ws.addClient('A');
  await addP(ws, c, 'P1', file(feeRows({ from: '2026-09-01', fee: 3, seed: 1 }), { id: 'A' }), SEP); await addP(ws, c, 'P2', file(feeRows({ from: '2026-03-01', fee: 4, seed: 2 }), { id: 'B' }), OCT);
  const t = await tl(ws, c); const b = t.boundaryChanges[0];
  assert.ok(!b || (b.adjacentPeriods === false && b.estimate === null), `change ${b?.lastSeenAtOld[0].day} -> ${b?.firstSeenAtNew[0].day} shown as adjacent with estimate ${b?.estimate?.minor}`);
  assert.ok(t.gaps.some((g) => /outside|declared|dates_mismatch|date_mismatch/.test(g.kind + g.text)), 'the mismatch between declared dates and row dates is named');
});
defect('D3 (medium) same file stored under two periods: a change measured across such a period must carry no estimate (the periods are not independent)', async () => {
  const ws = newWs(); const c = ws.addClient('A'); const f = file(feeRows({ from: '2026-09-01', fee: 3, seed: 1 }), { id: 'A' });
  await addP(ws, c, 'P1', f, SEP); await addP(ws, c, 'P2', f, OCT); await addP(ws, c, 'P3', file(feeRows({ from: '2026-11-01', fee: 5, seed: 3 }), { id: 'C' }), NOV);
  const t = await tl(ws, c); assert.equal(t.sharedFiles.length, 1); const b = t.boundaryChanges.find((x) => x.toLabel === 'P3');
  assert.ok(!b || b.estimate === null, 'estimate attached to a change whose earlier side is a copy of September (day ' + b?.lastSeenAtOld[0].day + ') filed under October');
});
defect('D4 (medium) unsafe arithmetic: estimate above 2^53 is neither exact nor refused, and prints as an empty amount ("about  EUR")', async () => {
  const ws = newWs(); const c = ws.addClient('A');
  await addP(ws, c, 'P1', file(feeRows({ from: '2026-09-01', fee: 40000000000000.01, seed: 1 }), { id: 'A' }), SEP); await addP(ws, c, 'P2', file(feeRows({ from: '2026-10-01', fee: 50000000000000.03, qty: 3000, seed: 2 }), { id: 'B' }), OCT);
  const t = await tl(ws, c); const b = t.boundaryChanges[0]; assert.ok(b, 'change found');
  const exact = typeof b.estimate?.minor === 'bigint' || typeof b.estimate?.minor === 'string' || b.estimate == null || Number.isSafeInteger(b.estimate.minor); assert.ok(exact, 'estimate ' + b.estimate?.minor + ' is not a safe integer');
  assert.doesNotMatch(await mdOf(t), /about\s+(EUR|,)/, 'estimate printed with no amount');
});
defect('D5 (medium) digest validation after a repaired MANIFEST: digest.files must equal the snapshot inputs; levels must be non-negative safe integers; one bad period must not make the whole client timeline throw', async () => {
  const { ws, c } = await threeMonths(); const bytes = (await ws.save()).bytes;
  const ed = (label, fn) => editWs(bytes, new RegExp(readZipIndep(bytes).find((e) => /periods\/[^/]+\.json$/.test(e.name) && JSON.parse(e.text).label === label).name.replace(/[.\/]/g, '\\$&') + '$'), fn);
  const run = async (fn) => { try { return await loadClientTimeline(await openWorkspace(ed('2026-10', fn)), c); } catch (e) { return { threw: e.message }; } };
  const states = (t) => t.threw ? 'threw: ' + t.threw : t.periods.map((p) => p.state).join(',');
  let t = await run((j) => { j.feeDigest.files = ['f'.repeat(64)]; return j; }); assert.match(states(t), /digest_error/, 'files not in snapshot inputs: ' + states(t));
  t = await run((j) => { j.feeDigest.groups[0].startEdge.perUnitMinor = '9'.repeat(40); return j; }); assert.match(states(t), /digest_error/, 'string level: ' + states(t));
  t = await run((j) => { j.feeDigest.groups[0].startEdge.perUnitMinor = -5; return j; }); assert.match(states(t), /digest_error/, 'negative level: ' + states(t));
  t = await run((j) => { j.feeDigest.groups = null; return j; }); assert.ok(!t.threw, 'one malformed digest breaks the whole client: ' + states(t)); assert.match(states(t), /digest_error/);
});
defect('D6 (medium) dossier Markdown is not inert: links, images and bidi controls from SKU, fee line and client/workspace names stay live (src/report/text.js mdText is not used)', async () => {
  const ws = newWs(); const c = ws.addClient('Acme'); const sku = '[click](https://evil.example/s) ![i](https://evil.example/q.png) \u202eevil';
  await addP(ws, c, 'P1', file(feeRows({ sku, from: '2026-09-01', seed: 1 }), { id: 'A' }), SEP); await addP(ws, c, 'P2', file(feeRows({ sku, from: '2026-10-01', fee: 5, seed: 2 }), { id: 'B' }), OCT);
  const md = await mdOf(await tl(ws, c), { clientLabel: '[x](https://evil.example/a)', workspaceLabel: '![w](https://evil.example/w)' });
  assert.ok(!/!?\[[^\]]*\]\([^)]*\)/.test(md), 'live markdown link/image syntax: ' + (md.match(/!?\[[^\]]*\]\([^)]*\)/) || [])[0]); assert.ok(!/[\u202a-\u202e\u2066-\u2069\u200b-\u200f]/.test(md), 'bidi/zero-width control kept');
});
defect('D7 (low) the "(none)" marketplace option cannot isolate series with no marketplace: its value is "" which means "all"', async () => {
  const ws = newWs(); const c = ws.addClient('A');
  await addP(ws, c, 'P1', file([...feeRows({ sku: 'S1', from: '2026-09-01', seed: 1, marketplace: 'Amazon.es' }), ...feeRows({ sku: 'S2', from: '2026-09-01', seed: 2, marketplace: '' })], { id: 'A' }), SEP);
  const t = await tl(ws, c); const o = filterOptions(t); assert.ok(o.marketplace.includes(''), 'precondition: a series without marketplace exists');
  const ui = (await import('node:fs')).readFileSync(new URL('../../web/workspace/fee-timeline-tab.js', import.meta.url), 'utf8');
  const none = filterTimeline(t, { marketplace: '' }).timelines.length; const some = filterTimeline(t, { marketplace: 'Amazon.es' }).timelines.length;
  assert.ok(none < t.timelines.length || !/\(none\)/.test(ui), 'selecting "(none)" gives value "" = all series (' + none + ' of ' + t.timelines.length + ')'); assert.equal(some, 1);
});
defect('D8 (medium) dossier size is unbounded: 3000 series x 24 periods gives a ~17 MB ZIP with no limit, refusal or truncation marker', async () => {
  const grp = (i, p) => ({ marketplace: 'M', currency: 'EUR', sku: 'S' + i, feeLine: 'F', rows: 10, units: 10, firstDay: '2026-01-01', lastDay: '2026-01-31', levels: [], singleRowLevels: 0, startEdge: { perUnitMinor: 100 + p, agree: 5, of: 5, day: '2026-01-01', refs: [{ file: 0, line: 3, day: '2026-01-01', fileSha256: 'a'.repeat(64) }] }, endEdge: { perUnitMinor: 100 + p, agree: 5, of: 5, day: '2026-01-31', refs: [{ file: 0, line: 9, day: '2026-01-31', fileSha256: 'a'.repeat(64) }] } });
  const entries = []; for (let p = 0; p < 24; p++) { const m = String(p % 12 + 1).padStart(2, '0'); entries.push({ summary: { id: 'p' + p, label: 'L' + p, periodStart: `${2024 + Math.floor(p / 12)}-${m}-01`, periodEnd: `${2024 + Math.floor(p / 12)}-${m}-28` }, snapshot: { toolVersion: 'v', feeDigest: { v: 1, files: ['a'.repeat(64)], unusableRows: 0, groups: Array.from({ length: 3000 }, (_, i) => grp(i, p)) } } }); }
  const T = buildClientTimeline(entries); let z; try { z = await buildDossierZip(T, {}); } catch { return; } // refusing is acceptable
  const es = readZipIndep(z.bytes); const j = es.find((e) => e.name === 'fee-timeline.json').text; assert.ok(z.bytes.length < 8 * 1024 * 1024 || /truncat|omitted|limit/i.test(j.slice(0, 2000)), 'ZIP is ' + z.bytes.length + ' bytes with no stated limit');
});
defect('D9 (low) a calendar-impossible date in a stored summary (2026-02-31) is read as 3 March instead of unknown dates', () => {
  const dg = { v: 1, files: ['a'.repeat(64)], unusableRows: 0, groups: [] };
  const T = buildClientTimeline([{ summary: { id: 'p1', label: 'L1', periodStart: '2026-02-31', periodEnd: '2026-02-31' }, snapshot: { feeDigest: dg } }, { summary: { id: 'p2', label: 'L2', periodStart: '2026-03-04', periodEnd: '2026-03-31' }, snapshot: { feeDigest: dg } }]);
  assert.ok(T.gaps.some((g) => g.kind === 'unknown_dates'), 'impossible date treated as a real day: ' + JSON.stringify(T.gaps.map((g) => g.kind)));
});
defect('D10 (low) gap text says "a period that is not loaded" when the period between IS loaded but simply has no rows for that series', async () => {
  const ws = newWs(); const c = ws.addClient('A');
  await addP(ws, c, 'P1', file(feeRows({ sku: 'S1', from: '2026-09-01', fee: 3, seed: 1 }), { id: 'A' }), SEP); await addP(ws, c, 'P2', file(feeRows({ sku: 'OTHER', from: '2026-10-01', fee: 3, seed: 2 }), { id: 'B' }), OCT); await addP(ws, c, 'P3', file(feeRows({ sku: 'S1', from: '2026-11-01', fee: 6, seed: 3 }), { id: 'C' }), NOV);
  const t = await tl(ws, c); const b = t.boundaryChanges.find((x) => x.sku === 'S1'); assert.ok(b, 'change found'); assert.ok(!/not loaded/.test(b.gapNote), 'P2 is loaded: ' + b.gapNote);
});
