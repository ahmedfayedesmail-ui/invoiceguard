// B4 cross-period intelligence. SYNTHETIC data only (gen/generate.js, independent fault ledger). Level 1 unit + Level 2 synthetic.
import test from 'node:test';
import assert from 'node:assert/strict';
import { generate } from '../../gen/generate.js';
import { parseSettlement } from '../../src/parse.js';
import { runAudit } from '../../src/engine.js';
import { findingKey, sha256Text, KEY_VALIDATION } from '../../src/office/finding-key.js';
import { feeLevelDigest, feeTimeline } from '../../src/office/fee-history.js';
import { compare } from '../../src/office/compare.js';
import { clientTrend, repeatProblems, marketWideSteps, stepEvents, persistence } from '../../src/office/portfolio.js';

const mk = (seed, faults, extra = {}) => generate({ seed, skus: 4, days: 56, periodDays: 14, ordersPerDay: 1.5, faults, ...extra });
const period = (g, idx, id) => { const rows = idx.flatMap((i, pos) => parseSettlement(g.files[i]).rows.map((r) => ({ ...r, file: pos }))); return { periodId: id, order: Number.isFinite(id) ? id : (typeof id === 'string' && /\d+$/.test(id) ? Number(id.match(/\d+$/)[0]) : 0), findings: runAudit({ settlements: idx.map((i) => g.files[i]), feePreview: g.feePreview }).findings, digest: feeLevelDigest(rows, { fileSha256: idx.map((i) => 'sha' + i) }) }; };

test('sha256Text is the real SHA-256', () => { assert.equal(sha256Text('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'); });

test('RED reason: the engine id moves with the audited window for D4, the findingKey does not', () => {
  const g = mk(5, [{ kind: 'fee_step', sku: 'SYN-SKU-001', day: 10, newFee: 500 }]);
  const a = period(g, [0, 1], 'A'), b = period(g, [1, 2], 'B'), c = period(g, [2, 3], 'C');
  const d4 = (p) => p.findings.find((f) => f.rule === 'D4' && f.sku === 'SYN-SKU-001');
  assert.ok(d4(a) && d4(b) && d4(c));
  assert.notEqual(d4(a).id, d4(b).id, 'engine id embeds a window-dependent day');
  assert.equal(findingKey(d4(a)).key, findingKey(d4(b)).key);
  assert.equal(findingKey(d4(b)).key, findingKey(d4(c)).key);
});

test('key differs for different SKU, currency, level and rule', () => {
  const base = { rule: 'D1', sku: 'A', currency: 'EUR', marketplace: 'm', feeLine: 'X', newPerUnit: 5 };
  const k = (o) => findingKey({ ...base, ...o }).key;
  for (const o of [{ sku: 'B' }, { currency: 'GBP' }, { newPerUnit: 5.01 }, { rule: 'D4' }, { marketplace: 'n' }, { feeLine: 'Y' }]) assert.notEqual(k(o), k({}), JSON.stringify(o));
  assert.equal(k({ firstDay: '2026-01-01' }), k({ firstDay: '2026-02-02' }), 'a date never enters the key');
});

test('key is stable for hostile characters and never collides through separators', () => {
  const a = findingKey({ rule: 'D7', sku: null, currency: 'EUR', descriptionLabel: 'a\u001fb' }).key, b = findingKey({ rule: 'D7', sku: null, currency: 'EUR', descriptionLabel: 'a' }).key;
  assert.notEqual(a, b);
  assert.equal(findingKey({ rule: 'D1', sku: 'é', currency: 'EUR', feeLine: 'X', newPerUnit: 1 }).key, findingKey({ rule: 'D1', sku: 'e\u0301', currency: 'EUR', feeLine: 'X', newPerUnit: 1 }).key, 'NFC-normalised');
});

test('validation table: only rules the simulation exercised are marked validated', () => {
  assert.deepEqual(Object.entries(KEY_VALIDATION).filter(([, v]) => v.status === 'validated').map(([k]) => k).sort(), ['D1', 'D4', 'D5', 'D8']);
});

test('compare: same data, wider window -> changed money, same key; never added+removed', () => {
  const g = mk(4, [{ kind: 'fee_step', sku: 'SYN-SKU-001', day: 5, newFee: 600 }]);
  const r = compare(period(g, [0, 1], 'A'), period(g, [0, 1, 2], 'B'));
  assert.equal(r.added.length + r.removed.length, 0);
  assert.ok(r.changed.some((c) => c.a.rule === 'D1' && c.fields.includes('money') && c.moneyDeltaMinorByCurrency === undefined && c.moneyDeltaMinor > 0));
  assert.ok(r.moneyDeltaMinorByCurrency.EUR > 0);
});

test('compare: finding that disappears only because the later window lacks the baseline is "continuing", not "removed"', () => {
  const g = mk(4, [{ kind: 'fee_step', sku: 'SYN-SKU-001', day: 5, newFee: 600 }]);
  const r = compare(period(g, [0, 1], 'A'), period(g, [1, 2], 'B'));
  assert.ok(r.continuing.some((c) => c.rule === 'D1' && c.sku === 'SYN-SKU-001'));
  assert.ok(!r.removed.some((c) => c.rule === 'D1' && c.sku === 'SYN-SKU-001'));
  assert.match(r.continuing[0].text, /not a resolution/);
});

test('compare: a really absent issue with no digest evidence is removed; without a digest nothing is claimed continuing', () => {
  const g = mk(4, [{ kind: 'fee_step', sku: 'SYN-SKU-001', day: 5, newFee: 600 }]);
  const a = period(g, [0, 1], 'A'), b = period(g, [1, 2], 'B'); delete b.digest;
  const r = compare(a, b);
  assert.equal(r.continuing.length, 0);
  assert.ok(r.removed.some((x) => x.rule === 'D1'));
});

test('compare: different level on same SKU -> possibleSame, never changed', () => {
  const f = (lvl, day) => ({ id: 'x' + lvl, rule: 'D1', sku: 'S', currency: 'EUR', marketplace: 'm', feeLine: 'F', baselinePerUnit: 3, newPerUnit: lvl, money: 10, firstDay: day, refsTotal: 3 });
  const r = compare({ periodId: 'A', findings: [f(5, '2026-01-05')] }, { periodId: 'B', findings: [f(6.5, '2026-02-05')] });
  assert.equal(r.possibleSame.length, 1); assert.equal(r.changed.length, 0); assert.equal(r.added.length + r.removed.length, 0);
});

test('compare: same level but first day 40 days apart -> possibleSame', () => {
  const f = (day) => ({ id: day, rule: 'D1', sku: 'S', currency: 'EUR', marketplace: 'm', feeLine: 'F', newPerUnit: 5, money: 10, firstDay: day, refsTotal: 3 });
  const r = compare({ periodId: 'A', findings: [f('2026-01-05')] }, { periodId: 'B', findings: [f('2026-02-20')] });
  assert.equal(r.possibleSame.length, 1); assert.equal(r.unchanged.length + r.changed.length, 0);
});

test('compare: two findings sharing a key inside one period are never paired silently', () => {
  const f = { rule: 'D3', sku: 'S', currency: null, marketplace: 'm', id: 'D3:S' };
  const r = compare({ periodId: 'A', findings: [f, { ...f, id: 'D3:S2' }] }, { periodId: 'B', findings: [f] });
  assert.equal(r.possibleSame.length, 1); assert.equal(r.unchanged.length, 0);
});

test('compare: money never mixed across currencies; claimState move reported with from/to', () => {
  const f = (cur, m, st) => ({ id: cur, rule: 'D1', sku: 'S' + cur, currency: cur, marketplace: 'm', feeLine: 'F', newPerUnit: 5, money: m, firstDay: '2026-01-05', refsTotal: 2, claimState: st });
  const r = compare({ periodId: 'A', findings: [f('EUR', 10, 'needs_review'), f('GBP', 4, 'needs_review')] }, { periodId: 'B', findings: [f('EUR', 10, 'claimable'), f('GBP', 4, 'needs_review')] });
  assert.deepEqual(Object.keys(r.moneyDeltaMinorByCurrency).sort(), ['EUR', 'GBP']);
  assert.equal(r.moneyDeltaMinorByCurrency.EUR, 0);
  assert.deepEqual(r.changed[0].stateMove, { from: 'needs_review', to: 'claimable', reason: null });
});

test('compare: hold first, totals not comparable, rule/pack change banner', () => {
  const r = compare({ periodId: 'A', findings: [], state: 'unreliable_file', ruleVersion: '1', packVersions: [{ id: 'p', reviewedOn: '2026-01-01', expiresOn: '2027-01-01' }] }, { periodId: 'B', findings: [], ruleVersion: '2' });
  assert.equal(r.hold.first, true); assert.equal(r.totalsComparable, false); assert.equal(r.ruleVersionChanged, true); assert.equal(r.packChanged, true);
  assert.ok(r.notes.some((n) => /rules or packs differ/i.test(n)));
});

test('compare: pruned period compares at summary level only and says so', () => {
  const r = compare({ periodId: 'A', findings: [], pruned: true }, { periodId: 'B', findings: [{ id: 'x', rule: 'D3', sku: 'S' }] });
  assert.equal(r.summaryOnly, true); assert.equal(r.added.length, 0); assert.ok(r.notes.some((n) => /pruned/.test(n)));
});

test('compare: currency present in the data of one period only is a currency change', () => {
  const eur = generate({ seed: 1, skus: 2, days: 14, periodDays: 14, currency: 'EUR' }), gbp = generate({ seed: 2, skus: 2, days: 14, periodDays: 14, currency: 'GBP' });
  const r = compare(period(eur, [0], 'A'), period(gbp, [0], 'B'));
  assert.deepEqual(r.currencyChanges.map((c) => c.currency).sort(), ['EUR', 'GBP']);
});

test('fee history: a step on a period boundary is invisible to per-period audits and found by the timeline, with rows on both sides', () => {
  const g = mk(4, [{ kind: 'fee_step', sku: 'SYN-SKU-002', day: 14, newFee: 640 }]);
  const ps = [0, 1, 2, 3].map((i) => period(g, [i], 'p' + i));
  assert.ok(!ps.some((p) => p.findings.some((f) => f.rule === 'D1' && f.sku === 'SYN-SKU-002')), 'no per-period D1 step finding (D4 against the Fee Preview may still fire)');
  const t = feeTimeline(ps); const b = t.boundaryChanges.filter((x) => x.sku === 'SYN-SKU-002');
  assert.equal(b.length, 1);
  assert.equal(b[0].fromPerUnitMinor, 395); assert.equal(b[0].toPerUnitMinor, 640); assert.equal(b[0].adjacentPeriods, true);
  assert.ok(b[0].lastSeenAtOld.length === 3 && b[0].firstSeenAtNew.length === 3);
  assert.ok(b[0].lastSeenAtOld.every((r) => r.fileSha256 === 'sha0' && r.line > 1) && b[0].firstSeenAtNew.every((r) => r.fileSha256 === 'sha1'));
  assert.equal(b[0].estimate.class, 'estimate_only');
  assert.equal(t.boundaryChanges.filter((x) => x.sku !== 'SYN-SKU-002').length, 0, 'no change reported for unchanged SKUs');
});

test('fee history: non-adjacent periods are labelled, and no estimate is produced', () => {
  const g = mk(4, [{ kind: 'fee_step', sku: 'SYN-SKU-002', day: 14, newFee: 640 }]);
  const t = feeTimeline([period(g, [0], 'p0'), period(g, [3], 'p3')]);
  const b = t.boundaryChanges.find((x) => x.sku === 'SYN-SKU-002');
  assert.equal(b.adjacentPeriods, false); assert.equal(b.estimate, null); assert.match(b.gapNote, /not consecutive/);
});

test('fee history: single blip rows and fee reversals do not create a level', () => {
  const g = mk(9, [], { noise: { alt: 0.05 }, refundRate: 0.2 });
  const t = feeTimeline([0, 1, 2, 3].map((i) => period(g, [i], 'p' + i)));
  assert.equal(t.boundaryChanges.length, 0);
});

test('fee history: rows without sku, quantity or date are counted as unusable, never guessed', () => {
  const d = feeLevelDigest([{ amountType: 'ItemFees', desc: 'FBAPerUnitFulfillmentFee', amount: -3, type: 'Order', currency: 'EUR', day: '2026-01-01', line: 2 }]);
  assert.equal(d.groups.length, 0); assert.equal(d.unusableRows, 1);
});

test('trend: flags a period far above the client\'s own history, only with >=4 clean earlier periods', () => {
  const F = (m) => [{ rule: 'D1', currency: 'EUR', money: m, claimState: 'claimable' }];
  const mkc = (vals, states = []) => ({ clientId: 'C', periods: vals.map((m, i) => ({ periodId: 'p' + i, order: i, findings: F(m), state: states[i] })) });
  const t1 = clientTrend(mkc([10, 12, 11, 9, 13, 400]));
  assert.equal(t1.abnormal.length, 1); assert.equal(t1.abnormal[0].rule, 'D1');
  assert.equal(clientTrend(mkc([10, 12, 11, 400])).abnormal.length, 0, 'three earlier periods are not enough');
  assert.equal(clientTrend(mkc([10, 12, 11, 9, 13, 14])).abnormal.length, 0);
  assert.equal(clientTrend(mkc([10, 12, 11, 9, 13, 400], [, , , , , 'unreliable_file'])).abnormal.length, 0, 'a held latest period is not scored');
  const held = clientTrend(mkc([400, 400, 400, 400, 10, 12, 11, 9, 13, 400], ['unreliable_file', 'unreliable_file', 'unreliable_file', 'unreliable_file']));
  assert.equal(held.abnormal.length, 1, 'held periods do not enter the baseline');
});

test('repeatProblems: same fee line at 2+ clients, ordinal strength, money per client kept', () => {
  const f = (m, conf = 'consistent') => ({ rule: 'D1', marketplace: 'm', currency: 'EUR', feeLine: 'FBA', money: m, confidence: conf, sku: 's', newPerUnit: 5, claimState: 'claimable' });
  const cl = (id, fs) => ({ clientId: id, periods: [{ periodId: 'p', order: 1, findings: fs }] });
  const r = repeatProblems([cl('A', [f(10)]), cl('B', [f(5)]), cl('C', [f(1)]), cl('D', [])]);
  assert.equal(r.length, 1); assert.equal(r[0].clientCount, 3); assert.equal(r[0].strength, 'strong'); assert.equal(r[0].totalMinor, 1600);
  assert.equal(repeatProblems([cl('A', [f(10)])]).length, 0);
});

test('marketWide: clients with independent random steps do not cluster; a shared step does (chance check)', () => {
  const ev = (c, day, ratio, fl = 'FBA') => ({ clientId: c, sku: 's', marketplace: 'm', currency: 'EUR', feeLine: fl, from: Date.parse(day), to: Date.parse(day), ratio, source: 'engine_D1' });
  const shared = ['A', 'B', 'C', 'D', 'E'].map((c, i) => ev(c, '2026-03-1' + (i % 2), 1.08));
  const noise = Array.from({ length: 20 }, (_, i) => ev('N' + i, new Date(Date.parse('2026-01-01') + ((i * 37) % 80) * 86400000).toISOString().slice(0, 10), 1.2 + (i % 7) * 0.09));
  const r = marketWideSteps([...shared, ...noise]);
  assert.equal(r.length, 1); assert.deepEqual(r[0].clients, ['A', 'B', 'C', 'D', 'E']); assert.ok(r[0].chanceP <= 0.05);
  assert.equal(marketWideSteps(noise).length, 0);
  assert.equal(marketWideSteps(shared.slice(0, 2)).length, 0, 'two clients are not enough');
  assert.deepEqual(marketWideSteps([...shared, ...noise]), marketWideSteps([...shared, ...noise]), 'deterministic');
});

test('marketWide text carries no verdict wording', () => {
  const ev = (c) => ({ clientId: c, sku: 's', marketplace: 'm', currency: 'EUR', feeLine: 'F', from: Date.parse('2026-03-10'), to: Date.parse('2026-03-10'), ratio: 1.08, source: 'engine_D1' });
  const r = marketWideSteps(['A', 'B', 'C', 'D', 'E'].map(ev));
  assert.equal(r.length, 1);
  assert.doesNotMatch(JSON.stringify(r), /overcharg|wrong|incorrect|error|violat|illegal|proven/i);
});

test('persistence: a finding chain across consecutive periods, counting continuing evidence', () => {
  const g = mk(4, [{ kind: 'fee_step', sku: 'SYN-SKU-001', day: 5, newFee: 600 }]);
  const client = { clientId: 'C', periods: [period(g, [0, 1], 0), period(g, [1, 2], 1), period(g, [0, 1, 2], 2)] };
  const ch = persistence(client, compare).find((c) => c.rule === 'D1' && c.sku === 'SYN-SKU-001');
  assert.ok(ch && ch.periodsPresent === 3 && ch.longestConsecutive === 3);
});
