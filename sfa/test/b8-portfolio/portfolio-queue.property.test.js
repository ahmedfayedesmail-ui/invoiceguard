// B8 portfolio queue: property tests over seeded random synthetic workspaces. Red-first.
// Properties: (1) the ranking is stable under input order; (2) totals equal an independent sum of rows by state and
// currency; (3) nothing is silently dropped; (4) an estimate never sits in the ranked queue or in a claimable total;
// (5) an unverified clock never carries a date or a day count.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPortfolioQueue } from '../../src/office/portfolio-queue.js';
import { makeDecision, appendDecision } from '../../src/office/decisions.js';
import { findingKey } from '../../src/office/findings.js';
import { toMinor } from '../../src/report/money.js';
import { mkFinding, mkReport, deepFreeze, NOW } from '../office/helpers.js';

const STATES = ['claimable', 'claimable', 'claimable', 'needs_review', 'needs_review', 'estimate_only', 'listing_only', 'advisory', 'unreliable_file', 'unverified_file'];
const CURS = ['EUR', 'EUR', 'EUR', 'GBP', 'USD'];
const ACTIONS = ['accept', 'dismiss', 'mark_filed_outside', 'defer'];
function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; }; }
const pick = (r, a) => a[Math.floor(r() * a.length)];

function randomWorld(seed, { clients = 6, maxPeriods = 3, maxFindings = 8 } = {}) {
  const r = rng(seed); const out = []; const all = [];
  for (let c = 0; c < clients; c++) {
    const periods = []; const nP = 1 + Math.floor(r() * maxPeriods);
    for (let p = 0; p < nP; p++) {
      const pruned = p < nP - 1 && r() < 0.15;
      const findings = [];
      if (!pruned) {
        const nF = Math.floor(r() * maxFindings);
        for (let i = 0; i < nF; i++) {
          const state = pick(r, STATES); const currency = state === 'listing_only' && r() < 0.5 ? null : pick(r, CURS);
          const money = state === 'estimate_only' || state === 'listing_only' ? null : Math.round(r() * 500000) / 100;
          const f = mkFinding({ id: `S${seed}-C${c}-P${p}-F${i}`, sku: `SYN-${seed}-${c}-${p}-${i}`, claimState: state, currency, money, extraMoney: state === 'estimate_only' || (state === 'needs_review' && r() < 0.3) ? Math.round(r() * 200000) / 100 : undefined });
          findings.push(f); all.push({ clientIdx: c, periodIdx: p, f });
        }
      }
      periods.push({ periodId: `2026-0${p + 1}`, label: `2026-0${p + 1}`, runId: `run-${c}-${p}`, ruleVersion: 'rv1', snapshot: pruned ? 'pruned' : 'full', prunedReason: pruned ? 'retention: kept as summary only' : undefined, report: pruned ? null : mkReport(findings) });
    }
    out.push({ clientId: `C-${String(c).padStart(3, '0')}`, label: `Synthetic ${c}`, periods });
  }
  return { clients: deepFreeze(out), all };
}

function shuffled(world, seed) {
  const r = rng(seed);
  const sh = (a) => { const x = [...a]; for (let i = x.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [x[i], x[j]] = [x[j], x[i]]; } return x; };
  return sh(world.clients).map((c) => ({ ...c, periods: sh(c.periods).map((p) => (p.report ? { ...p, report: { ...p.report, findings: sh(p.report.findings) } } : p)) }));
}

function decisionsFor(world, seed) {
  const r = rng(seed); const decisions = {};
  for (const { clientIdx, periodIdx, f } of world.all) {
    if (r() < 0.7) continue;
    const action = pick(r, ACTIONS);
    const c = world.clients[clientIdx]; const p = c.periods[periodIdx];
    const run = { runId: p.runId, ruleVersion: p.ruleVersion, report: p.report };
    const list = decisions[c.clientId] ?? [];
    try { decisions[c.clientId] = appendDecision(list, makeDecision({ decisions: list, clientId: c.clientId, run, input: { findingKey: findingKey(f), action, reason: 'synthetic', by: 'J' }, at: NOW(list.length) })); } catch { /* a duplicate key on a re-picked finding: skip */ }
  }
  return decisions;
}

test('property: ranking is stable under any shuffle of clients, periods and findings', () => {
  for (const seed of [11, 22, 33, 44]) {
    const w = randomWorld(seed); const d = decisionsFor(w, seed);
    const base = buildPortfolioQueue({ clients: w.clients, decisions: d }, { currency: 'EUR' });
    for (const s2 of [seed + 100, seed + 200, seed + 300]) {
      const again = buildPortfolioQueue({ clients: shuffled(w, s2), decisions: d }, { currency: 'EUR' });
      assert.deepEqual(again.ranked.map((x) => x.key), base.ranked.map((x) => x.key), `ranked order stable (seed ${seed}, shuffle ${s2})`);
      assert.deepEqual(again.estimates.map((x) => x.key), base.estimates.map((x) => x.key));
      assert.deepEqual(again.held.map((x) => x.key), base.held.map((x) => x.key));
    }
  }
});

test('property: ranked is sorted by the stated key (claimable group, value desc, then client, period, item id)', () => {
  for (const seed of [5, 6, 7, 8, 9]) {
    const w = randomWorld(seed);
    const q = buildPortfolioQueue({ clients: w.clients, decisions: {} }, { currency: 'EUR' });
    const group = (s) => (s === 'claimable' ? 0 : s === 'needs_review' ? 1 : 2);
    for (let i = 1; i < q.ranked.length; i++) {
      const a = q.ranked[i - 1], b = q.ranked[i];
      const ga = group(a.state), gb = group(b.state);
      assert.ok(ga <= gb, `group order broken at ${i}: ${a.state} before ${b.state}`);
      if (ga === gb) {
        if (a.valueMinor == null || b.valueMinor == null) assert.ok(a.valueMinor != null || b.valueMinor == null, 'a row with an amount never sorts after a row without one');
        else assert.ok(a.valueMinor >= b.valueMinor, `value order broken at ${i}`);
        if (a.valueMinor === b.valueMinor) {
          const t = (x) => `${x.clientId}|${x.periodId}|${x.findingKey}`;
          assert.ok(t(a) <= t(b), 'tie order is client, period, item id');
        }
      }
    }
  }
});

test('property: totals equal an independent sum of the queue rows by state and currency', () => {
  for (const seed of [21, 22, 23, 24, 25, 26]) {
    const w = randomWorld(seed); const d = decisionsFor(w, seed);
    const q = buildPortfolioQueue({ clients: w.clients, decisions: d }, { currency: 'EUR' });
    // independent sum over the ORIGINAL findings of open items (no decision in force), per currency
    const ind = {};
    for (const { clientIdx, f } of w.all) {
      const c = w.clients[clientIdx]; const list = d[c.clientId] ?? [];
      const eff = [...list].reverse().find((x) => x.findingKey === findingKey(f) && x.action !== 'note');
      if (eff && eff.action !== 'defer') continue; // decided items left the queue (the generator never re-runs a period, so nothing is stale)
      if (!f.currency || f.money == null) continue;
      // REVERSED (parent ruling, 06:08). This oracle was changed at 2510976 to ask figure.js, because production refused two EUR
      // needs-review rows whose extraMoney disagreed with their money and the oracle counted them. That correction was wrong: figure.js
      // was refusing a readable money figure because an unread field disagreed with it. The rule now is that the state chooses the field
      // and only that field is judged, so money ?? extraMoney is what the product does, and this raw-field sum is right as written.
      // Reverted rather than deleted: the history has to show the correction and the reversal.
      const b = (ind[f.currency] ??= { claimable: 0, needs_review: 0, estimate: 0 });
      if (f.claimState === 'claimable') b.claimable += toMinor(f.money, f.currency);
      else if (f.claimState === 'needs_review') b.needs_review += toMinor(f.money ?? f.extraMoney, f.currency);
    }
    for (const [cur, b] of Object.entries(ind)) {
      assert.equal(q.totalsByCurrency[cur]?.claimable.minor ?? 0, b.claimable, `claimable total ${cur} (seed ${seed})`);
      assert.equal(q.totalsByCurrency[cur]?.needsReview.minor ?? 0, b.needs_review, `needs-review total ${cur} (seed ${seed})`);
    }
    // estimate totals equal the independent extraMoney sum of open estimate findings
    const estInd = {};
    for (const { clientIdx, f } of w.all) {
      if (f.claimState !== 'estimate_only' || !f.currency || f.extraMoney == null) continue;
      const c = w.clients[clientIdx]; const list = d[c.clientId] ?? [];
      const eff = [...list].reverse().find((x) => x.findingKey === findingKey(f) && x.action !== 'note');
      if (eff && eff.action !== 'defer') continue;
      estInd[f.currency] = (estInd[f.currency] ?? 0) + toMinor(f.extraMoney, f.currency);
    }
    for (const [cur, v] of Object.entries(estInd)) assert.equal(q.totalsByCurrency[cur]?.estimate.minor ?? 0, v, `estimate total ${cur} (seed ${seed})`);
    // no currency bucket ever contains a summed-across-currencies figure
    for (const [cur, t] of Object.entries(q.totalsByCurrency)) for (const k of ['claimable', 'needsReview', 'estimate']) assert.equal(typeof t[k].minor, 'number', `${cur}.${k}`);
  }
});

test('property: nothing is silently dropped — every finding lands in exactly one bucket, per seed', () => {
  for (const seed of [41, 42, 43, 44, 45]) {
    const w = randomWorld(seed); const d = decisionsFor(w, seed);
    const q = buildPortfolioQueue({ clients: w.clients, decisions: d }, { currency: 'EUR' });
    const c = q.completeness;
    assert.equal(c.ranked + c.estimates + c.heldFindings + c.decided, c.findings, `completeness (seed ${seed})`);
    assert.equal(c.findings, w.all.length);
    // no finding twice inside any one list
    for (const list of [q.ranked, q.estimates, q.held]) {
      const seen = new Set();
      for (const r of list) { if (r.kind === 'period') continue; const k = r.clientId + '|' + r.periodId + '|' + r.findingKey; assert.ok(!seen.has(k), `listed twice: ${k}`); seen.add(k); }
    }
    // the lists are disjoint: a ranked or estimate row is never also held
    const open = new Set([...q.ranked, ...q.estimates].map((r) => r.clientId + '|' + r.periodId + '|' + r.findingKey));
    for (const r of q.held) { if (r.kind === 'period') continue; assert.ok(!open.has(r.clientId + '|' + r.periodId + '|' + r.findingKey), 'a finding is never in two buckets'); }
  }
});

test('property: an estimate never appears in the ranked queue and never above a claimable item; claimable totals carry no estimate', () => {
  for (const seed of [61, 62, 63]) {
    const w = randomWorld(seed);
    const q = buildPortfolioQueue({ clients: w.clients, decisions: {} }, { currency: 'EUR' });
    assert.ok(q.ranked.every((r) => r.state !== 'estimate_only'), 'no estimate in the ranked queue');
    for (const t of Object.values(q.totalsByCurrency)) {
      const keys = Object.keys(t.claimable).sort(); assert.deepEqual(keys, ['count', 'minor'], 'claimable bucket has no estimate component');
    }
  }
});

test('property: with no clock supplied no row anywhere shows a date or a day count', () => {
  for (const seed of [71, 72]) {
    const w = randomWorld(seed);
    const q = buildPortfolioQueue({ clients: w.clients, decisions: {} }, { currency: 'EUR' });
    for (const list of [q.ranked, q.estimates, q.held]) for (const r of list) {
      if (!r.clock) continue;
      assert.equal(r.clock.verified, false); assert.equal(r.clock.deadlineDay, undefined); assert.equal(r.clock.daysLeft, undefined);
      assert.ok(!/\d{4}-\d{2}-\d{2}/.test(r.clock.text), 'no date text without a verified window');
    }
  }
});
