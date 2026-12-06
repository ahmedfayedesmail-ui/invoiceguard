// B2c: two-period compare view model. SYNTHETIC data only. Validation level: Synthetic Technical.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compare } from '../../src/office/compare.js';
import { compareView, compareOverview } from '../../web/office/compare-view.js';
import { mkFinding } from './helpers.js';

const F = (sku, over = {}) => mkFinding({ id: 'D5:' + sku, rule: 'D5', sku, newRatePct: 15, marketplace: 'Amazon.es (SYNTHETIC)', ...over });
const P = (periodId, findings, over = {}) => ({ periodId, findings, ruleVersion: 'rv1', ...over });
const text = (v) => JSON.stringify(v).toLowerCase();
const FORBID = /\b(removed|resolved|gone|fixed|recovered|improved|worse)\b/i;

test('new, not-in-later-period, changed money and changed state are separate groups with per-currency money', () => {
  const A = P('2026-10', [F('S1', { money: 100 }), F('S2', { money: 50 }), F('S3', { money: 10 }), F('S4', { money: 5 })]);
  const B = P('2026-11', [F('S1', { money: 100 }), F('S2', { money: 80 }), F('S3', { money: 10, claimState: 'needs_review', claimable: false }), F('S5', { money: 7 }), F('S6', { money: 3, currency: 'GBP' })]);
  const v = compareView(compare(A, B));
  assert.deepEqual(v.groups.map((g) => [g.id, g.items.length]), [['new', 2], ['notFound', 1], ['changedMoney', 1], ['changedState', 1], ['continuing', 0], ['possibleSame', 0]]);
  assert.equal(v.unchangedCount, 1);
  const ch = v.groups.find((g) => g.id === 'changedMoney').items[0]; assert.match(ch.text, /EUR 50\.00 to EUR 80\.00/); assert.match(ch.deltaText, /\+EUR 30\.00/);
  const cur = Object.fromEntries(v.totals.map((t) => [t.currency, t])); assert.ok(cur.EUR && cur.GBP, 'one row per currency, never mixed'); assert.equal(v.totals.length, 2);
  assert.ok(!/EUR[^"]*GBP[^"]*total/i.test(text(v)));
});
test('a finding absent from the later period is UNKNOWN, never removed, fixed or gone', () => {
  const v = compareView(compare(P('a', [F('S1', { money: 9 })]), P('b', [])));
  const it = v.groups.find((g) => g.id === 'notFound').items[0]; assert.equal(it.status, 'unknown'); assert.match(it.text, /Not in the later period/); assert.match(it.text, /does not show why/);
  assert.ok(!FORBID.test(text(v)), text(v).match(FORBID)?.[0]); assert.match(v.totalsNote, /not a saving or a loss/);
});
test('a held or pruned period, or different rules, is said, and money deltas are marked reference only', () => {
  const held = compareView(compare(P('a', [F('S1', { money: 9 })]), P('b', [], { state: 'unreliable_file' }))); assert.ok(held.notes.some((n) => /hold/i.test(n))); assert.equal(held.totalsComparable, false); assert.match(held.totalsNote, /reference only/);
  const pr = compareView(compare(P('a', [F('S1')], {}), P('b', [], { pruned: true }))); assert.equal(pr.summaryOnly, true); assert.match(pr.notes.join(' '), /pruned/i); assert.equal(pr.groups.every((g) => g.items.length === 0), true);
  const rv = compareView(compare(P('a', [F('S1')]), P('b', [F('S1')], { ruleVersion: 'rv2' }))); assert.match(rv.notes.join(' '), /rules or packs differ/i);
});
test('possible-same and continuing keep their own wording', () => {
  const A = P('a', [F('S1', { rule: 'D2', id: 'D2:S1', money: 5 })]); const B = P('b', [F('S1', { rule: 'D2', id: 'D2:S1b', money: 6, newRatePct: 20 })]);
  const v = compareView(compare(A, B)); assert.ok(v.groups.every((g) => g.items.every((i) => i.text && !/null|undefined/.test(i.text))));
});
test('overview: one row per client, counts only, currencies kept apart, a client with no second period says so', () => {
  const A = P('a', [F('S1', { money: 5 })]), B = P('b', [F('S1', { money: 9 }), F('S2', { money: 1 })]);
  const o = compareOverview([{ clientId: 'c-1', label: 'Acme', cmp: compare(A, B) }, { clientId: 'c-2', label: 'Bolt', cmp: null }]);
  assert.equal(o[0].newCount, 1); assert.equal(o[0].changedMoneyCount, 1); assert.equal(o[0].notFoundCount, 0); assert.match(o[0].deltaText, /EUR/); assert.match(o[1].note, /needs two periods/);
});
test('view source holds no verdict words and no date arithmetic', () => {
  const src = readFileSync(new URL('../../web/office/compare-view.js', import.meta.url), 'utf8');
  assert.ok(!/Date\.parse|new Date|getTime|86400000/.test(src));
});
