import test from 'node:test';
import assert from 'node:assert/strict';
import { newWs, openWorkspace, store, SEP, OCT, NOV, readZip, sha256Hex } from './fixtures.js';
import { loadClientTimeline, filterTimeline } from '../../src/office/fee-timeline.js';
import { buildDossierZip, verifyDossierZip, DOSSIER_LIMITS } from '../../src/office/fee-dossier.js';

async function t3() { const ws = newWs(); const c = ws.addClient('Acme <b>'); await store(ws, c, '2026-09', SEP()); await store(ws, c, '2026-10', OCT()); await store(ws, c, '2026-11', NOV()); const w = await openWorkspace((await ws.save()).bytes); return loadClientTimeline(w, c); }
const dec = new TextDecoder();
test('D1 dossier ZIP: MANIFEST hashes match, JSON parses, Markdown names files, lines and limitations', async () => {
  const t = filterTimeline(await t3(), { sku: 'SYN-SKU-002' });
  const z = await buildDossierZip(t, { clientLabel: 'Acme <b>', workspaceLabel: 'Office' });
  const es = Object.fromEntries(readZip(z.bytes).map((e) => [e.name, e.bytes]));
  assert.deepEqual(Object.keys(es).sort(), ['MANIFEST.json', 'fee-timeline.json', 'fee-timeline.md']);
  const man = JSON.parse(dec.decode(es['MANIFEST.json']));
  for (const n of ['fee-timeline.json', 'fee-timeline.md']) assert.equal(man.entries[n].sha256, await sha256Hex(es[n]));
  const j = JSON.parse(dec.decode(es['fee-timeline.json'])); assert.equal(j.kind, 'observation-only'); assert.equal(j.boundaryChanges.length, 1); assert.ok(j.boundaryChanges.every((b) => b.sku === 'SYN-SKU-002'));
  const m = dec.decode(es['fee-timeline.md']);
  assert.match(m, /## Limitations/); assert.match(m, /line \d+/); assert.ok(m.includes(j.boundaryChanges[0].firstSeenAtNew[0].fileSha256.slice(0, 12)));
  assert.ok(!/<b>/.test(m), 'markup in a client label is neutralised'); assert.match(m, /Estimate only, not a claim/);
});
test('D2 dossier holds no verdict wording and no summed money', async () => {
  const z = await buildDossierZip(await t3(), { clientLabel: 'A', workspaceLabel: 'W' });
  const m = dec.decode(readZip(z.bytes).find((e) => e.name === 'fee-timeline.md').bytes);
  assert.ok(!/\b(overcharg\w*|wrongly|violat\w*|breach\w*|fraud\w*|owed|owes|recover(able)?|refund due|error by amazon|amazon is wrong)\b/i.test(m), m.match(/\b(overcharg\w*|wrongly|violat\w*|breach\w*|owed|owes|recover\w*)\b/i)?.[0]);
  assert.ok(!/total/i.test(m.replace(/not added to any total|No total/gi, '')));
});
test('D3 the dossier states line text only where stored: absent lines say so', async () => {
  const z = await buildDossierZip(await t3(), {}); const m = dec.decode(readZip(z.bytes).find((e) => e.name === 'fee-timeline.md').bytes);
  assert.match(m, /line text not included/);
});
test('D4 hostile SKU / marketplace text cannot break the Markdown structure or inject markup', async () => {
  const t = await t3(); const evil = '](http://x.test)\n# H1 `<img src=x onerror=1>` | a |';
  const hostile = { ...t, filter: {}, timelines: t.timelines.map((s) => ({ ...s, sku: evil })), boundaryChanges: t.boundaryChanges.map((b) => ({ ...b, sku: evil, marketplace: evil })), insufficient: [] };
  const z = await buildDossierZip(hostile, { clientLabel: evil, workspaceLabel: evil });
  const m = dec.decode(readZip(z.bytes).find((e) => e.name === 'fee-timeline.md').bytes);
  assert.ok(!/<img|(^|[^\\])`|\n# H1/.test(m), 'no raw backtick, tag or injected heading line'); assert.ok(!/\n\]\(/.test(m)); // N1 named test change: mdText escapes a backtick with a backslash instead of dropping it, so only an unescaped one fails
});
test('D5 excerpts are off by default (refs only, said so) and labelled when switched on; unsafe-total and refused-estimate reasons print, never a blank amount', async () => {
  const t = await t3();
  const j0 = JSON.parse(dec.decode(readZip((await buildDossierZip(t, {})).bytes).find((e) => e.name === 'fee-timeline.json').bytes));
  assert.equal(j0.excerptsIncluded, false); assert.match(j0.excerptNote, /no line text is included/);
  const ex = structuredClone(t); ex.boundaryChanges[0].firstSeenAtNew[0].lineText = 'SYN-ORDER-LINE text';
  const on = dec.decode(readZip((await buildDossierZip(ex, { includeExcerpts: true })).bytes).find((e) => e.name === 'fee-timeline.md').bytes);
  assert.match(on, /verbatim source excerpt, may contain order IDs and client data\): SYN\\-ORDER\\-LINE|verbatim source excerpt, may contain order IDs and client data\): SYN-ORDER/);
  const off = dec.decode(readZip((await buildDossierZip(ex, {})).bytes).find((e) => e.name === 'fee-timeline.md').bytes); assert.ok(!/SYN.ORDER.LINE/.test(off));
  const u = structuredClone(t); u.boundaryChanges[0].estimate = null; u.boundaryChanges[0].estimateUnavailable = 'Total unavailable: exceeds exact numeric range';
  const m = dec.decode(readZip((await buildDossierZip(u, {})).bytes).find((e) => e.name === 'fee-timeline.md').bytes); assert.match(m, /Total unavailable: exceeds exact numeric range/); assert.doesNotMatch(m, /about\s+EUR/);
});
test('D6 a selection over the bound is refused with a named reason, before any output', async () => {
  const t = await t3(); const big = structuredClone(t); big.timelines = Array.from({ length: 8000 }, (_, i) => ({ ...t.timelines[0], sku: 'S' + i }));
  await assert.rejects(buildDossierZip(big, {}), (e) => e.code === 'DOSSIER_TOO_BIG' && /Narrow the selection/.test(e.message));
});

test('D7 reader bound: a good dossier verifies; oversize input, extra entries and edited entries are refused with a named reason', async () => {
  const z = await buildDossierZip(await t3(), { clientLabel: 'A', workspaceLabel: 'W' });
  const ok = await verifyDossierZip(z.bytes); assert.equal(ok.timeline.kind, 'observation-only');
  await assert.rejects(() => verifyDossierZip(new Uint8Array(DOSSIER_LIMITS.bytes + 65537)), (e) => e.code === 'DOSSIER_TOO_BIG' && /was not read/.test(e.message));
  await assert.rejects(() => verifyDossierZip(new Uint8Array(DOSSIER_LIMITS.bytes + 65536)), (e) => e.code !== 'DOSSIER_TOO_BIG'); // boundary: at the limit it is not "too big", it fails as not-a-zip
  const { zipStore } = await import('../../src/report/zip.js');
  const es = readZip(z.bytes);
  await assert.rejects(() => verifyDossierZip(zipStore([...es.map((e) => ({ name: e.name, bytes: e.bytes })), { name: 'extra.txt', bytes: new Uint8Array([1]) }])), (e) => e.code === 'DOSSIER_BAD');
  const edited = es.map((e) => e.name === 'fee-timeline.md' ? { name: e.name, bytes: new TextEncoder().encode('edited') } : { name: e.name, bytes: e.bytes });
  await assert.rejects(() => verifyDossierZip(zipStore(edited)), (e) => e.code === 'DOSSIER_BAD' && /fee-timeline.md/.test(e.message));
});
