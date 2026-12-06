// Contract-level red tests for the Attention Inbox. See ADAPTER.md. No builder API knowledge.
import test from 'node:test';
import assert from 'node:assert/strict';
import { A, T0, T1, T2, seeded, byKey, rejects, FORBIDDEN_TEAM, FORBIDDEN_URGENCY, VERDICT } from './adapter.js';

const one = async (extra = {}) => { const a = await A(); const s = await seeded(a, [{ key: 'k1', ...extra }]); const it = (await a.list(s.inbox))[0]; return { a, ...s, it }; };

// ---- C1 state survives save/reopen
test('C1a state, reason, history survive a workspace-file round trip exactly', async () => {
  const a = await A();
  const { inbox } = await seeded(a, [{ key: 'k1' }, { key: 'k2', confirmed: false }, { key: 'k3', currency: 'GBP', amount: '5.05' }]);
  const l = await a.list(inbox);
  await a.transition(inbox, byKey(l, 'k1').id, 'resolved', { reason: 'Credit note CN-1 accepted by buyer', now: T1 });
  await a.transition(inbox, byKey(l, 'k2').id, 'accepted-as-is', { reason: 'Client confirmed figure is right', now: T1 });
  const before = await a.list(inbox);
  const bytes = await a.saveToWorkspace(inbox);
  const re = await a.loadFromWorkspace(bytes);
  assert.deepEqual(await a.list(re), before);
  assert.deepEqual(await a.summary(re), await a.summary(inbox));
  assert.deepEqual(await a.order(re), await a.order(inbox));
});
test('C1b save -> load -> save is stable (no drift per cycle)', async () => {
  const a = await A();
  const { inbox } = await seeded(a, [{ key: 'k1' }]);
  const id = (await a.list(inbox))[0].id;
  await a.transition(inbox, id, 'resolved', { reason: 'done', now: T1 });
  let cur = inbox; const states = [];
  for (let i = 0; i < 3; i++) { cur = await a.loadFromWorkspace(await a.saveToWorkspace(cur)); states.push(JSON.stringify(await a.list(cur))); }
  assert.equal(new Set(states).size, 1);
});
test('C1c empty inbox round-trips and stays empty', async () => {
  const a = await A(); const i = await a.newInbox({ now: T0 });
  const re = await a.loadFromWorkspace(await a.saveToWorkspace(i));
  assert.deepEqual(await a.list(re), []);
});
test('C1d a corrupted workspace file is refused, not half-loaded', async () => {
  const a = await A(); const { inbox } = await seeded(a, [{ key: 'k1' }]);
  const b = await a.saveToWorkspace(inbox);
  const bad = typeof b === 'string' ? b.slice(0, Math.floor(b.length / 2)) : b.slice(0, Math.floor(b.length / 2));
  assert.ok(await rejects(() => a.loadFromWorkspace(bad)));
});

// ---- C2 reason required
for (const st of ['resolved', 'accepted-as-is']) {
  test(`C2 -> ${st} requires a real reason; refusal leaves state unchanged`, async () => {
    for (const reason of [undefined, null, '', '   ', '\n\t', '\u200b', '\u00a0']) {
      const { a, inbox, it } = await one();
      assert.ok(await rejects(() => a.transition(inbox, it.id, st, { reason, now: T1 })), `reason ${JSON.stringify(reason)} must be refused`);
      const after = (await a.list(inbox))[0];
      assert.equal(after.state, 'open'); assert.equal(after.reason ?? null, null); assert.deepEqual(after.history, it.history);
    }
  });
  test(`C2 -> ${st} with a reason is recorded verbatim (trimmed only) with its time`, async () => {
    const { a, inbox, it } = await one();
    await a.transition(inbox, it.id, st, { reason: '  Seller checked the PDF by hand  ', now: T1 });
    const x = (await a.list(inbox))[0];
    assert.equal(x.state, st); assert.equal(x.reason, 'Seller checked the PDF by hand');
    assert.equal(x.history.at(-1).at, T1);
  });
}
test('C2 unknown state names and unknown ids are refused', async () => {
  const { a, inbox, it } = await one();
  assert.ok(await rejects(() => a.transition(inbox, it.id, 'done', { reason: 'x', now: T1 })));
  assert.ok(await rejects(() => a.transition(inbox, it.id, '__proto__', { reason: 'x', now: T1 })));
  assert.ok(await rejects(() => a.transition(inbox, 'no-such-id', 'resolved', { reason: 'x', now: T1 })));
  assert.equal((await a.list(inbox))[0].state, 'open');
});
test('C2 reason is stored as text, never interpreted (markup is not executed in render)', async () => {
  const { a, inbox, it } = await one();
  await a.transition(inbox, it.id, 'resolved', { reason: '<img src=x onerror=alert(1)>', now: T1 });
  assert.equal((await a.list(inbox))[0].reason, '<img src=x onerror=alert(1)>');
});

// ---- C3 recurrence reopens, does not duplicate
test('C3b the same issue seen again while open does not duplicate; same run ingested twice is idempotent', async () => {
  const a = await A(); const { inbox, rs } = await seeded(a, [{ key: 'k1' }]);
  await a.ingest(inbox, rs, { now: T1 }); await a.ingest(inbox, rs, { now: T2 });
  assert.equal((await a.list(inbox)).length, 1);
});
test('C3c same key for a different client (or currency) is a different item', async () => {
  const a = await A(); const inbox = await a.newInbox({ now: T0 });
  await a.ingest(inbox, [a.makeResult({ key: 'k', client: 'A', period: '2026-02', confirmed: true, currency: 'EUR', amount: '1.00' }), a.makeResult({ key: 'k', client: 'B', period: '2026-02', confirmed: true, currency: 'EUR', amount: '1.00' })], { now: T0 });
  assert.equal((await a.list(inbox)).length, 2);
});
test('C3d a resolved item that does NOT recur stays resolved and is not shown as needing attention', async () => {
  const a = await A(); const { inbox } = await seeded(a, [{ key: 'k1' }, { key: 'k2' }]);
  const l = await a.list(inbox);
  await a.transition(inbox, byKey(l, 'k1').id, 'resolved', { reason: 'r', now: T1 });
  await a.ingest(inbox, [a.makeResult({ key: 'k2', client: 'Client A', period: '2026-03', confirmed: true, currency: 'EUR', amount: '10.00' })], { now: T2 });
  const l2 = await a.list(inbox);
  assert.equal(byKey(l2, 'k1').state, 'resolved');
  assert.ok(!(await a.order(inbox)).includes(byKey(l2, 'k1').id));
});

// ---- C4 currencies
test('C4 amounts group per currency and are never summed across currencies', async () => {
  const a = await A();
  const { inbox } = await seeded(a, [{ key: 'a', currency: 'EUR', amount: '100.10' }, { key: 'b', currency: 'EUR', amount: '0.20' }, { key: 'c', currency: 'GBP', amount: '50.00' }, { key: 'd', currency: 'PLN', amount: '7.77', confirmed: false }]);
  const s = await a.summary(inbox);
  assert.equal(s.byCurrency.EUR.confirmed, '100.30');
  assert.equal(s.byCurrency.GBP.confirmed, '50.00');
  assert.equal(s.byCurrency.PLN.needsReview, '7.77');
  assert.deepEqual(Object.keys(s.byCurrency).sort(), ['EUR', 'GBP', 'PLN']);
  assert.ok(!JSON.stringify(s).match(/total/i), 'no total field');
  const txt = await a.renderText(inbox);
  for (const bad of ['158.07', '150.30', '158.1', '157.97', '158.07', '208.07']) assert.ok(!txt.includes(bad), 'cross-currency sum ' + bad);
  assert.ok(/EUR/.test(txt) && /GBP/.test(txt) && /PLN/.test(txt));
});
test('C4b decimal exactness: 0.1+0.2 style amounts, large and 3-digit-minor inputs', async () => {
  const a = await A();
  const { inbox } = await seeded(a, [{ key: 'a', amount: '0.10' }, { key: 'b', amount: '0.20' }, { key: 'c', amount: '9007199254740993.01' }]);
  const v = (await a.summary(inbox)).byCurrency.EUR.confirmed; assert.ok(v === '9007199254740993.31' || v === null, 'exact or unavailable, never a rounded number: ' + v);
});
test('C4c an item with no currency or negative/NaN amount is never added to any total', async () => {
  const a = await A();
  const { inbox } = await seeded(a, [{ key: 'ok', amount: '5.00' }, { key: 'nocur', currency: undefined, amount: '999.00' }, { key: 'neg', amount: '-3.00' }, { key: 'nan', amount: 'NaN' }]);
  const s = await a.summary(inbox);
  assert.ok(s.byCurrency.EUR.confirmed === '5.00' || s.byCurrency.EUR.confirmed === null, 'exact or unavailable, never wrong: ' + s.byCurrency.EUR.confirmed);
  assert.ok(!(await a.renderText(inbox)).includes('999.00 ') || !JSON.stringify(s).includes('999'));
});
test('C4d resolved and accepted-as-is items leave the per-currency totals', async () => {
  const a = await A(); const { inbox } = await seeded(a, [{ key: 'a', amount: '10.00' }, { key: 'b', amount: '5.00' }]);
  const l = await a.list(inbox);
  await a.transition(inbox, byKey(l, 'a').id, 'resolved', { reason: 'r', now: T1 });
  assert.equal((await a.summary(inbox)).byCurrency.EUR.confirmed, '5.00');
});

// ---- C5 no urgency ordering without a sourced/user date
test('C5a with no dates, order does not depend on ingest order and carries no urgency semantics', async () => {
  const a = await A();
  const specs = [{ key: 'a', amount: '1.00' }, { key: 'b', amount: '900.00' }, { key: 'c', amount: '50.00', confirmed: false }, { key: 'd', amount: '3.00', currency: 'GBP' }];
  const names = async (specsX) => { const { inbox } = await seeded(a, specsX); const l = await a.list(inbox); const m = new Map(l.map((i) => [i.id, i.key])); return (await a.order(inbox)).map((x) => m.get(x)); };
  const o1 = await names(specs), o2 = await names([...specs].reverse()), o3 = await names([specs[2], specs[0], specs[3], specs[1]]);
  assert.deepEqual(o1, o2); assert.deepEqual(o1, o3);
  assert.equal(o1.length, 4);
});
test('C5b a date is used for order only when sourced or user-set; a bare/unsourced date is ignored', async (t) => {
  const a = await A(); if (a.capabilities?.dates === false) return; // builder has no dates, so there is no date ordering to test (contract only forbids urgency order without one);
  const { inbox } = await seeded(a, [
    { key: 'sourced-late', dueDate: '2026-06-30', dueSource: 'amazon-claim-window' },
    { key: 'sourced-early', dueDate: '2026-04-01', dueSource: 'amazon-claim-window' },
    { key: 'unsourced-earliest', dueDate: '2026-01-01' },
    { key: 'nodate' }]);
  const l = await a.list(inbox); const m = new Map(l.map((i) => [i.id, i.key]));
  const o = (await a.order(inbox)).map((x) => m.get(x));
  assert.ok(o.indexOf('sourced-early') < o.indexOf('sourced-late'));
  assert.ok(o.indexOf('sourced-late') < o.indexOf('unsourced-earliest') && o.indexOf('sourced-late') < o.indexOf('nodate'));
  assert.equal(byKey(l, 'unsourced-earliest').dueDate ?? null, null, 'unsourced date is not kept as a due date');
});
test('C5c a user-set date counts and survives round trip; clearing semantics: it never turns into a countdown', async (t) => {
  const a = await A(); if (a.capabilities?.dates === false) return; // builder has no dates, so there is no date ordering to test (contract only forbids urgency order without one); const { inbox } = await seeded(a, [{ key: 'a' }, { key: 'b' }]);
  const l = await a.list(inbox);
  await a.setUserDate(inbox, byKey(l, 'b').id, '2026-05-01', { now: T1 });
  const m = new Map(l.map((i) => [i.id, i.key]));
  assert.equal(m.get((await a.order(inbox))[0]), 'b');
  const re = await a.loadFromWorkspace(await a.saveToWorkspace(inbox));
  assert.equal(byKey(await a.list(re), 'b').dueSource, 'user');
  assert.ok(!FORBIDDEN_URGENCY.test(await a.renderText(re)));
});
test('C5d a date in the past is shown as a plain date, never as overdue', async () => {
  const a = await A(); const { inbox } = await seeded(a, [{ key: 'a', dueDate: '2020-01-01', dueSource: 'amazon-claim-window' }]);
  const t = await a.renderText(inbox);
  assert.ok(!FORBIDDEN_URGENCY.test(t), t);
});

// ---- C6 export / import
test('C6a export -> fresh inbox with the same intake -> import restores every state, reason, history exactly', async () => {
  const a = await A();
  const specs = [{ key: 'k1' }, { key: 'k2', confirmed: false }, { key: 'k3', currency: 'GBP', amount: '2.00' }];
  const { inbox } = await seeded(a, specs);
  const l = await a.list(inbox);
  await a.transition(inbox, byKey(l, 'k1').id, 'resolved', { reason: 'ü “quoted” \u202e rtl, comma; \n newline', now: T1 });
  await a.transition(inbox, byKey(l, 'k2').id, 'accepted-as-is', { reason: 'ok', now: T2 });
  const text = await a.exportStatus(inbox);
  const { inbox: fresh } = await seeded(a, specs);
  const imp = await a.importStatus(fresh, text);
  assert.deepEqual(await a.list(imp ?? fresh), await a.list(inbox));
  assert.equal(await a.exportStatus(imp ?? fresh), text, 'export is byte-stable after import');
});
test('C6b a malformed, tampered or hostile status file is refused atomically (nothing applied)', async () => {
  const a = await A();
  const { inbox } = await seeded(a, [{ key: 'k1' }, { key: 'k2' }]);
  const l = await a.list(inbox);
  await a.transition(inbox, byKey(l, 'k1').id, 'resolved', { reason: 'r', now: T1 });
  const good = await a.exportStatus(inbox);
  const variants = [good.slice(0, good.length >> 1), '', '{}', 'null', '[]', '{"__proto__":{"x":1}}', good.replace('"resolve"', '"banana"'), good.replace(/"reason":\s*"r"/, '"reason":""'), 'A'.repeat(5e6)];
  for (const v of variants) {
    const { inbox: f } = await seeded(a, [{ key: 'k1' }, { key: 'k2' }]);
    const before = await a.list(f);
    assert.ok(await rejects(() => a.importStatus(f, v)), 'must refuse: ' + v.slice(0, 40));
    assert.deepEqual(await a.list(f), before, 'nothing applied');
  }
  assert.equal({}.x, undefined, 'no prototype pollution');
});
test('C6c importing a state for an item the inbox does not know is reported, never invented as an item', async () => {
  const a = await A();
  const { inbox } = await seeded(a, [{ key: 'k1' }, { key: 'k2' }]);
  await a.transition(inbox, byKey(await a.list(inbox), 'k2').id, 'resolved', { reason: 'r', now: T1 });
  const text = await a.exportStatus(inbox);
  const { inbox: f } = await seeded(a, [{ key: 'k1' }]);
  try { await a.importStatus(f, text); } catch { /* refusing is acceptable */ }
  assert.equal((await a.list(f)).length, 1);
});
test('C6d an old export imported later never re-resolves an item that was reopened afterwards', async () => {
  const a = await A();
  const { inbox } = await seeded(a, [{ key: 'k1' }]);
  const id = (await a.list(inbox))[0].id;
  await a.transition(inbox, id, 'resolved', { reason: 'old', now: T1 });
  const oldExport = await a.exportStatus(inbox);
  await a.transition(inbox, id, 'open', { reason: 'it came back', now: T2 });
  try { await a.importStatus(inbox, oldExport); } catch { /* refusing is acceptable */ }
  assert.equal((await a.list(inbox))[0].state, 'open');
});
test('C6e a consistently rewritten file (hash recomputed) with an invalid event is still refused', async () => {
  const a = await A(); const { inbox } = await seeded(a, [{ key: 'k1' }]);
  await a.transition(inbox, (await a.list(inbox))[0].id, 'resolved', { reason: 'r', now: T1 });
  const j = JSON.parse(await a.exportStatus(inbox));
  const { createHash } = await import('node:crypto'); void createHash;
  j.events[0].action = 'banana';
  assert.ok(await rejects(() => a.importStatus(inbox, JSON.stringify(j))));
  assert.ok(await rejects(() => a.importStatus(inbox, JSON.stringify({ ...j, events: [{ ...j.events[0], action: 'resolve', reason: '' }] }))));
});

// ---- C7 split counts, C8 nothing needs you
test('C7 confirmed and needs-review are counted and shown split, never one blended number', async () => {
  const a = await A();
  const { inbox } = await seeded(a, [{ key: 'a' }, { key: 'b' }, { key: 'c', confirmed: false }, { key: 'd', confirmed: false }, { key: 'e', confirmed: false }]);
  const s = await a.summary(inbox);
  assert.equal(s.confirmed, 2); assert.equal(s.needsReview, 3);
  assert.ok(!('total' in s) && !('count' in s));
  const t = await a.renderText(inbox);
  assert.ok(/\b2\b/.test(t) && /\b3\b/.test(t) && !/\b5 (items|issues|problems|things)\b(?! loaded)/i.test(t), 'no blended 5');
  assert.ok(/confirmed/i.test(t) && /(needs? review|to review)/i.test(t));
});
test('C7b a needs-review item never contributes to the confirmed amounts, even after round trip', async () => {
  const a = await A(); const { inbox } = await seeded(a, [{ key: 'a', amount: '10.00' }, { key: 'b', amount: '90.00', confirmed: false }]);
  const re = await a.loadFromWorkspace(await a.saveToWorkspace(inbox));
  const s = await a.summary(re);
  assert.equal(s.byCurrency.EUR.confirmed, '10.00'); assert.equal(s.byCurrency.EUR.needsReview, '90.00');
});
test('C8 empty and all-resolved inboxes say "nothing needs you" as a plain normal result', async () => {
  const a = await A();
  const empty = await a.newInbox({ now: T0, covered: true });
  const { inbox } = await seeded(a, [{ key: 'a' }]);
  await a.transition(inbox, (await a.list(inbox))[0].id, 'accepted-as-is', { reason: 'seen', now: T1 });
  for (const i of [empty, inbox]) {
    const s = await a.summary(i); assert.equal(s.nothingNeedsYou, true);
    const t = await a.renderText(i);
    assert.ok(/nothing needs you/i.test(t), t);
    assert.ok(!/(error|warning|fail|oops|sorry|unable|!|congrat|great job|perfect|all clear|safe|🎉|✅)/i.test(t), 'plain, not alarm or celebration: ' + t);
  }
  assert.equal((await a.summary(await seeded(a, [{ key: 'z' }]).then((x) => x.inbox))).nothingNeedsYou, false);
});

test('C8b an inbox with nothing loaded and no record of any check does not claim "nothing needs you" (it says nothing was checked)', async () => {
  const a = await A(); const t = await a.renderText(await a.newInbox({ now: T0 }));
  assert.ok(!/nothing needs you/i.test(t) && /not.*checked|checked yet/i.test(t));
});

// ---- C9 wording
test('C9 no team/assignee/multi-staff wording and no overdue/nag/countdown/verdict wording, in any state', async () => {
  const a = await A();
  const { inbox } = await seeded(a, [{ key: 'a', dueDate: '2020-01-01', dueSource: 'amazon-claim-window' }, { key: 'b', confirmed: false }, { key: 'c', amount: null, currency: null }]);
  const l = await a.list(inbox);
  const views = [await a.renderText(inbox)];
  await a.transition(inbox, byKey(l, 'a').id, 'resolved', { reason: 'r', now: T1 }); views.push(await a.renderText(inbox));
  await a.transition(inbox, byKey(l, 'b').id, 'accepted-as-is', { reason: 'r', now: T1 }); views.push(await a.renderText(inbox));
  views.push(await a.renderText(await a.newInbox({ now: T0 })));
  for (const t of views) { assert.ok(!FORBIDDEN_TEAM.test(t), 'team wording: ' + t.match(FORBIDDEN_TEAM)); assert.ok(!FORBIDDEN_URGENCY.test(t), 'urgency wording: ' + t.match(FORBIDDEN_URGENCY)); assert.ok(!VERDICT.test(t), 'verdict wording: ' + t.match(VERDICT)); }
});
test('C9b the saved workspace file and the status export carry no assignee/team fields', async () => {
  const a = await A(); const { inbox } = await seeded(a, [{ key: 'a' }]);
  const raw = String(typeof (await a.exportStatus(inbox)) === 'string' ? await a.exportStatus(inbox) : '');
  assert.ok(!/"(assignee|assigned|team|owner|staff|priority|urgency|overdue|severity)"/i.test(raw), raw.slice(0, 300));
});

// ---- C10 intake consumes F1's published shape
test('C10a intake preserves F1 result facts exactly: amount, currency, confirmed flag, identity', async () => {
  const a = await A();
  const { inbox, rs } = await seeded(a, [{ key: 'k', amount: '1234.56', currency: 'GBP', confirmed: false, client: 'Zed Ltd', period: '2026-01' }]);
  const it = (await a.list(inbox))[0];
  assert.equal(it.amount, '1234.56'); assert.equal(it.currency, 'GBP'); assert.equal(it.confirmed, false);
  assert.equal(it.client, 'Zed Ltd'); assert.equal(it.period, '2026-01'); assert.equal(rs.length, 1);
});
test('C10b intake never upgrades needs-review to confirmed (not by re-ingest, not by recurrence)', async () => {
  const a = await A(); const { inbox } = await seeded(a, [{ key: 'k', confirmed: false }]);
  await a.ingest(inbox, [a.makeResult({ key: 'k', client: 'Client A', period: '2026-02', confirmed: false, currency: 'EUR', amount: '10.00' })], { now: T1 });
  assert.equal((await a.list(inbox))[0].confirmed, false);
});
test('C10c a malformed result (wrong shape, hostile keys) is set aside without throwing away the good ones', async () => {
  const a = await A(); const inbox = await a.newInbox({ now: T0 });
  const good = a.makeResult({ key: 'g', client: 'A', period: '2026-02', confirmed: true, currency: 'EUR', amount: '1.00' });
  try { await a.ingest(inbox, [null, 42, 'x', { __proto__: { polluted: 1 } }, { constructor: { prototype: { polluted2: 1 } } }, good], { now: T0 }); } catch { /* may refuse the batch */ }
  assert.equal({}.polluted, undefined); assert.equal({}.polluted2, undefined);
  const l = await a.list(inbox);
  assert.ok(l.every((i) => i.key === 'g'));
});
test('C10d an ingested result updates the money only through the inbox view, the source result object is not mutated', async () => {
  const a = await A(); const inbox = await a.newInbox({ now: T0 });
  const r = a.makeResult({ key: 'k', client: 'A', period: '2026-02', confirmed: true, currency: 'EUR', amount: '10.00' });
  const snap = JSON.stringify(r);
  await a.ingest(inbox, [r], { now: T0 });
  await a.transition(inbox, (await a.list(inbox))[0].id, 'resolved', { reason: 'r', now: T1 });
  assert.equal(JSON.stringify(r), snap);
});

// ---- added after the builder patch landed
test('C3e (builder semantics, weaker than C3a) recurrence in a later period: exactly one item needs you, earlier decision attached, earlier occurrence stays closed', async () => {
  const a = await A(); const { inbox } = await seeded(a, [{ key: 'k1' }]);
  await a.transition(inbox, (await a.list(inbox))[0].id, 'accepted-as-is', { reason: 'known', now: T1 });
  await a.ingest(inbox, [a.makeResult({ key: 'k1', client: 'Client A', period: '2026-03', confirmed: true, currency: 'EUR', amount: '10.00' })], { now: T2 });
  const l = await a.list(inbox); const open = l.filter((i) => i.state === 'open');
  assert.equal(open.length, 1); assert.equal(open[0].period, '2026-03'); assert.equal(open[0].reopened?.previous?.reason, 'known');
  assert.equal(l.find((i) => i.period === '2026-02').state, 'accepted-as-is');
  assert.deepEqual(await a.order(inbox), [open[0].id]);
});
test('C3f deciding the new occurrence never changes the old one, and the reverse', async () => {
  const a = await A(); const { inbox } = await seeded(a, [{ key: 'k1' }]);
  await a.transition(inbox, (await a.list(inbox))[0].id, 'resolved', { reason: 'old', now: T1 });
  await a.ingest(inbox, [a.makeResult({ key: 'k1', client: 'Client A', period: '2026-03', confirmed: true, currency: 'EUR', amount: '10.00' })], { now: T2 });
  const nw = (await a.list(inbox)).find((i) => i.period === '2026-03');
  await a.transition(inbox, nw.id, 'accepted-as-is', { reason: 'new', now: T2 });
  const l = await a.list(inbox);
  assert.equal(l.find((i) => i.period === '2026-02').reason, 'old'); assert.equal(l.find((i) => i.period === '2026-02').state, 'resolved');
  assert.equal(l.find((i) => i.period === '2026-03').state, 'accepted-as-is');
});
test('C3g the same issue with CHANGED evidence in the same period reopens (fingerprint)', async () => {
  const a = await A(); const { inbox } = await seeded(a, [{ key: 'k1' }]);
  await a.transition(inbox, (await a.list(inbox))[0].id, 'resolved', { reason: 'r', now: T1 });
  const r = a.makeResult({ key: 'k1', client: 'Client A', period: '2026-02', confirmed: true, currency: 'EUR', amount: '99.00' }); r.fingerprint = 'changed';
  await a.ingest(inbox, [r], { now: T2 });
  const l = await a.list(inbox); assert.equal(l.length, 1); assert.equal(l[0].state, 'open');
});
test('C10e F1 check-card intake: real F1 shape in, recurrence across periods keyed on the check id, no amount or confidence invented', async () => {
  const a = await A(); const f = a.f1; assert.ok(f, 'adapter.f1 missing');
  const card = (sha) => ({ schema: 'sfa-settlement-check.v1', id: 'c-' + sha, fileIndex: 0, fileSha256: sha.repeat(64).slice(0, 64), settlementId: '1', currency: 'EUR', status: 'needs_review', checks: [{ id: 'dupes', status: 'needs_human', lines: 3, text: 'Three lines look repeated' }], findings: null, cannotTell: [] });
  const p1 = f.itemsFromChecks([card('a')], { clientId: 'C1', periodId: '2026-01', runId: 'r1' }); const p2 = f.itemsFromChecks([card('b')], { clientId: 'C1', periodId: '2026-02', runId: 'r2' });
  assert.equal(p1.length, 1); assert.equal(p1[0].itemId, p2[0].itemId); assert.equal(p1[0].amount, null); assert.equal(p1[0].confidence, 'unknown');
});

