// Wave-2 item 4 (multi-company exception monitoring): the cross-period re-post scan flows into the Attention
// Inbox as items, for every client, on BOTH hosts (worldFromOpenWorkspace and the file path worldFromWorkspace).
// Money rule pinned here: a re-post figure appears in the item's own title only; it is never an amount field and
// never enters any inbox total. Ambiguous groups carry no figure of any kind. Unreadable/uncomparable periods are
// listed with a reason, never dropped silently. Synthetic workspaces only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { newWs, openWorkspace } from '../b2-workspace/fixtures.js';
import { settlementText, repostLine } from '../b2-workspace/r1-fp-helper.js';
import { worldFromOpenWorkspace, worldFromWorkspace } from '../../web/office/attention-workspace.js';
import { buildInbox } from '../../src/office/attention-inbox.js';

const okReport = { ok: true, reliable: true, findings: [] };
const imp = (ws, cid, label, text, extra = {}) => ws.addPeriod(cid, { label, report: structuredClone(okReport), sources: [{ source: 'settlement', text }], acceptDuplicates: true, ...extra });

const repostWs = async () => {
  const ws = newWs('Office (synthetic)');
  const a = ws.addClient('Acme');
  await imp(ws, a, '2026-01', settlementText({ id: 'A', rows: [repostLine('2026-01-05')] }));
  await imp(ws, a, '2026-02', settlementText({ id: 'B', rows: [repostLine('2026-02-07')], start: '2026-01-15', end: '2026-01-28' }));
  return ws;
};

test('RIN-1 a line re-posted across two stored periods becomes an estimate-only inbox item that names both periods and carries the figure in its title only', async () => {
  const w = await worldFromOpenWorkspace(await repostWs());
  const reposts = w.items.filter((i) => i.source === 'repost_scan');
  assert.equal(reposts.length, 1, 'one cross-period group, one item');
  const r = reposts[0];
  assert.equal(r.evidence, 'estimate');
  assert.equal(r.amount, null, 'the figure is never an amount field: no aggregate may pick it up');
  assert.match(r.title, /Possible re-post/);
  assert.match(r.title, /2026-01/); assert.match(r.title, /2026-02/);
  assert.match(r.title, /48\.21 EUR/, 'the exact repeated amount is stated on the item itself');
  assert.match(r.title, /never added to any total/i);
  assert.equal(r.clientLabel, 'Acme');
  assert.ok(!w.rejected.some((x) => /repost|duplicate/i.test(x.reason)), 'a clean scan adds no rejection');
});

test('RIN-2 the re-post figure never enters an inbox total: the estimate bucket stays empty when the only estimate item is a re-post', async () => {
  const w = await worldFromOpenWorkspace(await repostWs());
  const inbox = buildInbox({ items: w.items, events: [], coverage: w.coverage, asOf: '2026-12-03' });
  assert.equal(Object.keys(inbox.totalsByCurrency).length, 0, 'no currency bucket at all: re-post money is added nowhere');
});

test('RIN-3 ambiguous matches (no shipment id, no item code) are listed with their reason and no figure of any kind', async () => {
  const ws = newWs();
  const a = ws.addClient('Acme');
  const bare = (day) => repostLine(day, { shipmentId: '', orderItemCode: '' });
  await imp(ws, a, '2026-01', settlementText({ id: 'A', rows: [bare('2026-01-05')] }));
  await imp(ws, a, '2026-02', settlementText({ id: 'B', rows: [bare('2026-02-07')], start: '2026-01-15', end: '2026-01-28' }));
  const w = await worldFromOpenWorkspace(ws);
  const amb = w.items.filter((i) => i.source === 'repost_scan');
  assert.equal(amb.length, 1);
  assert.equal(amb[0].evidence, 'not_checked');
  assert.equal(amb[0].amount, null);
  assert.doesNotMatch(amb[0].title, /48\.21/, 'no figure anywhere on an ambiguous match');
  assert.match(amb[0].title, /shipment id|item code|cannot be told apart/i, 'the reason a person must look is stated');
});

test('RIN-4 a period pruned to a summary by retention cannot be compared, and the inbox says so with the reason instead of skipping it', async () => {
  const ws = newWs();
  const a = ws.addClient('Acme');
  await imp(ws, a, '2026-01', settlementText({ id: 'A', rows: [repostLine('2026-01-05')] }));
  await imp(ws, a, '2026-02', settlementText({ id: 'B', rows: [repostLine('2026-02-07')], start: '2026-01-15', end: '2026-01-28' }));
  ws.setRetention(1); await ws.applyRetention(1);
  const w = await worldFromOpenWorkspace(ws);
  assert.ok(w.rejected.some((x) => /retention|summary only/i.test(x.reason)), JSON.stringify(w.rejected));
  assert.equal(w.items.filter((i) => i.source === 'repost_scan').length, 0, 'one full period alone forms no group, and none is claimed');
});

test('RIN-5 the file path and the in-memory path carry the same re-post items (one adapter, two hosts)', async () => {
  const ws = await repostWs();
  const fromFile = await worldFromWorkspace((await ws.save()).bytes);
  const fromMemory = await worldFromOpenWorkspace(await openWorkspace((await ws.save()).bytes));
  const keys = (w) => w.items.filter((i) => i.source === 'repost_scan').map((i) => i.itemId);
  assert.deepEqual(keys(fromMemory), keys(fromFile));
  assert.equal(keys(fromFile).length, 1);
});
