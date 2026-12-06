// The central safety claim of the office layer: a decision can never change claimState or money.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createStore, recordDecision, recordSignoff, refreshSignoff, toEntries, fromEntries, createLocalStore } from '../../src/office/store.js';
import { ACTIONS } from '../../src/office/decisions.js';
import { allItems, buildQueue, queueTotals } from '../../src/office/queue.js';
import { packagePlan } from '../../src/office/signoff.js';
import { findingKey } from '../../src/office/findings.js';
import { toMinor } from '../../src/report/money.js';
import { mkFinding, mkReport, deepFreeze, NOW } from './helpers.js';

const SRC = fileURLToPath(new URL('../../src/office/', import.meta.url));
const STATES = ['claimable', 'needs_review', 'estimate_only', 'unreliable_file', 'unverified_file', 'listing_only', 'advisory'];
function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; }; }
const pick = (r, a) => a[Math.floor(r() * a.length)];

test('static: no file in src/office assigns claimState, claimable, money, extraMoney or totals on anything', () => {
  const bad = []; for (const n of readdirSync(SRC)) readFileSync(SRC + n, 'utf8').split('\n').forEach((l, i) => { if (/\.(claimState|claimable|money|extraMoney|totals|totalsByCurrency)\s*(=[^=>]|\+=|-=)/.test(l) || /Object\.assign\(\s*(f|finding|report)\b/.test(l)) bad.push(`${n}:${i + 1}: ${l.trim()}`); });
  assert.deepEqual(bad, []);
});
test('static check bites: a line that writes claimState is caught by the same pattern', () => {
  assert.ok(/\.(claimState|claimable|money)\s*(=[^=>]|\+=)/.test('f.claimState = state;')); assert.ok(/\.(claimState|claimable|money)\s*(=[^=>]|\+=)/.test('x.money += 5'));
});
function snapshot(clients) { return clients.map((c) => JSON.stringify(c.report)).join('|'); }
function expectedItems(clients) { // independent of the office code: straight from the report
  const out = new Map(); for (const c of clients) for (const f of c.report.findings) out.set(c.clientId + '|' + f.id, { state: f.claimState, money: f.money, extraMoney: f.extraMoney, currency: f.currency }); return out;
}
for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) test(`property (seed ${seed}): 40 random decisions and sign-off attempts never change any claim state, amount or total`, () => {
  const r = rng(seed); const fs = []; for (let i = 0; i < 25; i++) { const st = pick(r, STATES); fs.push(mkFinding({ id: `S${seed}-${i}`, claimState: st, money: ['listing_only', 'advisory'].includes(st) ? null : Math.round(r() * 1e5) / 100, extraMoney: st === 'estimate_only' ? Math.round(r() * 1e4) / 100 : undefined, currency: pick(r, ['EUR', 'EUR', 'GBP']) })); }
  const clients = deepFreeze(['c1', 'c2'].map((cid, ci) => ({ clientId: cid, periodId: 'p1', runId: 'r' + ci, ruleVersion: 'rv1', report: mkReport(fs.filter((_, i) => i % 2 === ci)) })));
  const before = snapshot(clients); const exp = expectedItems(clients); const totalsBefore = JSON.stringify(['review', 'estimates', 'held'].map((lane) => ['EUR', 'GBP'].map((currency) => queueTotals(buildQueue({ clients, decisions: {} }, { currency, lane, disposition: 'all' }).items))));
  let s = createLocalStore(); let t = 0;
  for (let n = 0; n < 40; n++) {
    const c = pick(r, clients); const f = pick(r, c.report.findings); const run = { runId: c.runId, ruleVersion: c.ruleVersion, report: c.report };
    try { s = recordDecision(s, { clientId: c.clientId, run, input: { findingKey: findingKey(f), action: pick(r, ACTIONS), reason: 'because ' + n, by: 'T' }, at: NOW(t++) }); } catch { /* refused decisions are fine */ }
    for (const act of ['request_review', 'sign_off', 'request_changes', 'reopen']) { try { s = recordSignoff(s, { clientId: c.clientId, periodId: 'p1', run, action: act, by: 'P' + act, note: 'n', at: NOW(t++) }); } catch { /* illegal moves are refused */ } }
    s = refreshSignoff(s, { clientId: c.clientId, periodId: 'p1', run, at: NOW(t++) });
    assert.equal(snapshot(clients), before);
    const world = { clients, decisions: s.decisions };
    for (const i of allItems(world)) { const e = exp.get(i.clientId + '|' + clients.find((x) => x.clientId === i.clientId).report.findings.find((f2) => findingKey(f2) === i.findingKey).id); assert.equal(i.state, e.state); if (i.valueMinor != null) assert.ok([toMinor(e.money, e.currency), toMinor(e.extraMoney, e.currency), toMinor(e.money ?? e.extraMoney, e.currency)].includes(i.valueMinor)); if (['unreliable_file', 'unverified_file', 'listing_only', 'advisory'].includes(e.state)) assert.equal(i.valueMinor, null); }
    const totalsNow = JSON.stringify(['review', 'estimates', 'held'].map((lane) => ['EUR', 'GBP'].map((currency) => queueTotals(buildQueue({ clients, decisions: s.decisions }, { currency, lane, disposition: 'all' }).items))));
    assert.equal(totalsNow, totalsBefore, 'totals over all dispositions are the same whatever was decided');
    for (const c2 of clients) { const p = packagePlan({ run: { runId: c2.runId, ruleVersion: c2.ruleVersion, report: c2.report }, decisions: s.decisions[c2.clientId] ?? [] }); for (const x of p.included) assert.ok(['claimable', 'needs_review'].includes(x.state)); }
  }
  for (const list of Object.values(s.decisions)) for (const d of list) for (const k of Object.keys(d)) assert.ok(!/state|money|claim|total|currency/i.test(k.replace('ruleVersion', '')), 'decision event field ' + k);
  const back = fromEntries(toEntries(s)); assert.deepEqual(back.decisions, s.decisions);
});
test('accepting an estimate, a held item or a listing item changes nothing about its state or its number', () => {
  // One money figure per finding: an estimate states its estimate figure and no charge figure. A finding carrying two different amounts is refused by
  // figure.js (owner ruling: if both are present and differ, neither is used), so such a fixture would assert a number the report itself refuses.
  const fs = ['estimate_only', 'unreliable_file', 'listing_only'].map((st, i) => mkFinding({ id: 'X' + i, claimState: st, money: ['listing_only', 'estimate_only'].includes(st) ? null : 10, extraMoney: st === 'estimate_only' ? 50 : undefined }));
  const c = deepFreeze({ clientId: 'c1', periodId: 'p', runId: 'r', ruleVersion: 'v', report: mkReport(fs) }); let s = createLocalStore();
  for (const f of fs) s = recordDecision(s, { clientId: 'c1', run: c, input: { findingKey: findingKey(f), action: 'accept', reason: 'looked at it', by: 'A' }, at: NOW() });
  const items = allItems({ clients: [c], decisions: s.decisions }); assert.deepEqual(items.map((i) => i.state), ['estimate_only', 'unreliable_file', 'listing_only']); assert.deepEqual(items.map((i) => i.disposition), ['accepted', 'accepted', 'accepted']);
  assert.deepEqual(queueTotals(items), { EUR: { estimate_only: 5000 } }); assert.deepEqual(packagePlan({ run: c, decisions: s.decisions.c1 }).totals, {});
});
test('an overlay that does write state would be caught: the state check fails on a mutating stand-in', () => {
  const c = { clientId: 'c1', periodId: 'p', runId: 'r', ruleVersion: 'v', report: mkReport([mkFinding({ id: 'M', claimState: 'estimate_only', money: null, extraMoney: 5 })]) };
  const before = snapshot([c]); c.report.findings[0].claimState = 'claimable'; assert.notEqual(snapshot([c]), before);
});
