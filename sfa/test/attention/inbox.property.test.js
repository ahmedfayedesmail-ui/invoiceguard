// Seeded random inboxes: order stable under shuffle and amount permutation, totals equal an independent BigInt sum,
// every item lands in exactly one list, no estimate or not-checked item enters a proven total.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildInbox } from '../../src/office/attention-inbox.js';
import { normalizeItems } from '../../src/office/attention-items.js';
import { makeCaseEvent } from '../../src/office/case-state.js';
import { T } from './helpers.js';

const rng = (seed) => { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; }; };
const pick = (r, a) => a[Math.floor(r() * a.length)];
function world(seed) {
  const r = rng(seed); const n = 5 + Math.floor(r() * 60); const items = [];
  for (let i = 0; i < n; i++) {
    const evidence = pick(r, ['confirmed', 'needs_review', 'not_checked', 'estimate']); const cur = pick(r, ['EUR', 'GBP', 'JPY']);
    items.push({ itemId: 'i' + i, source: 'finding', clientId: 'C-' + Math.floor(r() * 6), periodId: pick(r, ['2026-09', '2026-10', '2026-11']), runId: 'r', title: 't' + i, evidence, confidence: pick(r, ['high', 'medium', 'low', 'unknown']),
      amount: evidence === 'not_checked' || r() < 0.2 ? null : { minor: Math.floor(r() * 1e7), currency: cur }, rowsTotal: Math.floor(r() * 9), fingerprint: 'f' + i });
  }
  const { items: ok } = normalizeItems(items); const events = [];
  ok.forEach((it, i) => { const x = r(); if (x < 0.15) events.push(makeCaseEvent({ item: it, input: { action: 'ask_client', by: 'A', reason: 'r' }, at: T(i) })); else if (x < 0.25) events.push(makeCaseEvent({ item: it, input: { action: 'resolve', by: 'A', reason: 'r' }, at: T(i) })); });
  return { items: ok, events, r };
}
for (let seed = 1; seed <= 25; seed++) test(`property seed ${seed}`, () => {
  const { items, events, r } = world(seed); const b = buildInbox({ items, events });
  const ids = (x) => x.needsYou.map((q) => q.key);
  const shuffled = [...items].sort(() => r() - 0.5); assert.deepEqual(ids(buildInbox({ items: shuffled, events })), ids(b));
  const permuted = items.map((x, i) => (x.amount ? { ...x, amount: { ...x.amount, minor: (i * 104729) % 100000 } } : x)); assert.deepEqual(ids(buildInbox({ items: permuted, events })), ids(b));
  assert.equal(b.needsYou.length + b.waiting.length + b.closed.length, items.length, 'every item is in exactly one list');
  const keys = [...b.needsYou, ...b.waiting, ...b.closed].map((q) => q.key); assert.equal(new Set(keys).size, keys.length);
  const exp = {}; for (const q of b.needsYou) { const a = q.item.amount; if (!a) continue; const k = { confirmed: 'confirmed', needs_review: 'needsReview', estimate: 'estimate' }[q.item.evidence]; if (!k) continue; ((exp[a.currency] ??= {})[k] ??= { s: 0n, c: 0 }); exp[a.currency][k].s += BigInt(a.minor); exp[a.currency][k].c += 1; }
  for (const [cur, o] of Object.entries(exp)) for (const [k, v] of Object.entries(o)) { assert.equal(BigInt(b.totalsByCurrency[cur][k].minor), v.s); assert.equal(b.totalsByCurrency[cur][k].count, v.c); }
  const RANK = { confirmed: 0, needs_review: 1, not_checked: 2, estimate: 3 }; for (let i = 1; i < b.needsYou.length; i++) assert.ok(RANK[b.needsYou[i - 1].item.evidence] <= RANK[b.needsYou[i].item.evidence]);
});
