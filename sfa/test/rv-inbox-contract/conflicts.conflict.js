// CONTRACT CONFLICTS between RV1's contract points and the builder's design. NOT run by the gate runner (no .test.js suffix).
// Run by hand: node --test test/rv-inbox-contract/conflicts.conflict.js   (expected red on the builder's tree; the owner decides whether the contract or the design gives way)
import test from 'node:test';
import assert from 'node:assert/strict';
import { A, T0, T1, T2, seeded, byKey, rejects } from './adapter.js';
const one = async (extra = {}) => { const a = await A(); const s = await seeded(a, [{ key: 'k1', ...extra }]); const it = (await a.list(s.inbox))[0]; return { a, ...s, it }; };
test('C3a a recurring issue reopens the SAME item (resolved and accepted-as-is), history keeps the old reason', async () => {
  for (const st of ['resolved', 'accepted-as-is']) {
    const a = await A(); const { inbox } = await seeded(a, [{ key: 'k1' }]);
    const id = (await a.list(inbox))[0].id;
    await a.transition(inbox, id, st, { reason: 'first reason', now: T1 });
    await a.ingest(inbox, [a.makeResult({ key: 'k1', client: 'Client A', period: '2026-03', confirmed: true, currency: 'EUR', amount: '10.00' })], { now: T2 });
    const l = await a.list(inbox);
    assert.equal(l.length, 1, 'no duplicate item');
    assert.equal(l[0].id, id); assert.equal(l[0].state, 'open');
    assert.ok(l[0].history.some((h) => h.reason === 'first reason'), 'earlier reason kept');
  }
});
test('C1e the inbox state lives IN the workspace file (contract: workspace file round-trip)', async () => {
  const a = await A(); assert.equal(a.capabilities?.workspaceFile, true, 'inbox state is not stored in the .sfaws workspace file');
});
test('C2z a punctuation-only reason ("." or "--") is refused (soft: the contract says "a reason"; a bare dot records nothing)', { todo: 'soft finding' }, async () => {
  for (const reason of ['.', '--', '...', '-']) { const { a, inbox, it } = await one(); assert.ok(await rejects(() => a.transition(inbox, it.id, 'resolved', { reason, now: T1 })), JSON.stringify(reason)); }
});
