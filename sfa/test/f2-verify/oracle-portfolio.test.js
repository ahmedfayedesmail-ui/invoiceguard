// F2 independent oracle for B8 buildPortfolioQueue. Oracle uses BigInt and decimal strings only; no src money helpers.
// Validation level: Financial Logic, synthetic data only.
// Named integration contract update: N2/RN2 D2 removes extraMoney fallback from needs_review arithmetic.
// The estimate field cannot become needs-review money; all other oracle arithmetic and controls stay independent.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPortfolioQueue } from '../../src/office/portfolio-queue.js';
import { mkFinding, mkReport } from '../office/helpers.js';

const EXP = { JPY: 0, KWD: 3 };
const exp = (c) => EXP[c] ?? 2;
// exact minor from (minor integer) -> major number; oracle keeps the minor it generated
const major = (m, c) => m / 10 ** exp(c);
function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; }; }
const pick = (r, a) => a[Math.floor(r() * a.length)];
const STATES = ['claimable', 'claimable', 'needs_review', 'needs_review', 'estimate_only', 'listing_only', 'advisory', 'unreliable_file', 'unverified_file', 'weird_state'];
const CURS = ['EUR', 'EUR', 'GBP', 'JPY', 'KWD'];
const AMTS = [0, 1, 5, 99, 100, 101, 12345, 999999, 123456789, -250, -1];

function build(seed) {
  const r = rng(seed); const clients = []; const truth = [];
  const nC = 1 + Math.floor(r() * 5);
  for (let c = 0; c < nC; c++) {
    const periods = []; const nP = 1 + Math.floor(r() * 3);
    for (let p = 0; p < nP; p++) {
      const pruned = r() < 0.1; const fs = [];
      if (!pruned) for (let i = 0; i < Math.floor(r() * 8); i++) {
        const state = pick(r, STATES); const cur = pick(r, CURS);
        const mm = pick(r, AMTS), em = pick(r, AMTS);
        const hasMoney = (state === 'claimable' || state === 'needs_review') && r() < 0.85;
        const hasExtra = (state === 'estimate_only' || state === 'needs_review') && r() < 0.6;
        const f = mkFinding({ id: `S${seed}-${c}-${p}-${i}`, sku: `K${seed}-${c}-${p}-${i}`, claimState: state, currency: cur, money: hasMoney ? major(mm, cur) : null, extraMoney: hasExtra ? major(em, cur) : undefined });
        fs.push(f);
        truth.push({ client: `C${c}`, period: `P${p}`, state, cur, money: hasMoney ? BigInt(mm) : null, extra: hasExtra ? BigInt(em) : null, key: f.sku });
      }
      periods.push({ periodId: `P${p}`, runId: `r${c}${p}`, ruleVersion: 'rv1', snapshot: pruned ? 'pruned' : 'full', report: pruned ? null : mkReport(fs) });
    }
    clients.push({ clientId: `C${c}`, periods });
  }
  return { clients, truth };
}

function oracle(truth) {
  const known = new Set(['claimable', 'needs_review', 'estimate_only', 'listing_only', 'advisory', 'unreliable_file', 'unverified_file']);
  const val = (t) => t.state === 'claimable' ? t.money : t.state === 'needs_review' ? t.money : t.state === 'estimate_only' ? t.extra : null;
  const tot = {}; const held = []; const open = [];
  for (const t of truth) {
    if (!known.has(t.state) || t.state === 'unreliable_file' || t.state === 'unverified_file') { held.push(t); continue; }
    if (val(t) != null && val(t) < 0n) { held.push(t); continue; } // negative amounts are held, never counted
    if (t.money != null && t.extra != null && t.money !== t.extra) { held.push(t); continue; } // two different figures on one record: refused, held with no number (parent ruling 12:15, Dec 6)
    open.push({ ...t, v: val(t) });
    const v = val(t); if (v == null) continue;
    const b = (tot[t.cur] ??= { claimable: [0n, 0], needsReview: [0n, 0], estimate: [0n, 0] });
    const k = t.state === 'claimable' ? 'claimable' : t.state === 'needs_review' ? 'needsReview' : t.state === 'estimate_only' ? 'estimate' : null;
    if (k) { b[k][0] += v; b[k][1]++; }
  }
  return { tot, held, open };
}
const grp = (s) => (s === 'claimable' ? 0 : s === 'needs_review' ? 1 : 2);
function cmp(a, b) {
  if (grp(a.state) !== grp(b.state)) return grp(a.state) - grp(b.state);
  if ((a.v == null) !== (b.v == null)) return a.v == null ? 1 : -1;
  if (a.v != null && a.v !== b.v) return a.v > b.v ? -1 : 1;
  return a.client < b.client ? -1 : a.client > b.client ? 1 : a.period < b.period ? -1 : a.period > b.period ? 1 : 0;
}

test('F2 portfolio: fuzz 300 workspaces: totals by state and currency equal exact oracle; nothing dropped', () => {
  const bad = [];
  for (let seed = 1; seed <= 300; seed++) {
    const { clients, truth } = build(seed); const o = oracle(truth);
    for (const currency of [undefined, 'GBP']) {
      const q = buildPortfolioQueue({ clients }, { currency });
      try {
        const got = {}; for (const [c, t] of Object.entries(q.totalsByCurrency)) got[c] = { claimable: [String(t.claimable.minor), t.claimable.count], needsReview: [String(t.needsReview.minor), t.needsReview.count], estimate: [String(t.estimate.minor), t.estimate.count] };
        const want = {}; for (const [c, t] of Object.entries(o.tot)) want[c] = Object.fromEntries(Object.entries(t).map(([k, [m, n]]) => [k, [String(m), n]]));
        assert.deepEqual(got, want);
        const nFind = truth.length;
        assert.equal(q.completeness.findings, nFind);
        assert.equal(q.completeness.ranked + q.completeness.estimates + q.completeness.heldFindings + q.completeness.decided, nFind);
        assert.equal(q.held.filter((h) => h.kind === 'finding').length, o.held.length);
        // every open item appears in ranked/estimates for its own currency, or is accounted for in otherCurrencies
        const shown = q.ranked.length + q.estimates.length;
        const inCur = o.open.filter((t) => t.state !== 'estimate_only' ? true : true).filter((t) => t.cur === q.currency).length;
        assert.equal(shown, inCur);
        const wantRanked = o.open.filter((t) => t.state !== 'estimate_only' && t.cur === q.currency).sort(cmp).map((t) => `${t.client}|${t.period}|${t.key}`);
        const gotRanked = q.ranked.map((r) => r.sku);
        assert.equal(gotRanked.length, wantRanked.length);
        // order equality up to full ties (ties are by key; compare group+value sequence)
        const sig = (a) => a.map((t) => [grp(t.state ?? t.stateKey), t.v == null ? 'n' : String(t.v)].join(':'));
        const gotSig = q.ranked.map((r) => [grp(r.state), r.valueMinor == null ? 'n' : String(r.valueMinor)].join(':'));
        const wantSig = sig(o.open.filter((t) => t.state !== 'estimate_only' && t.cur === q.currency).sort(cmp));
        assert.deepEqual(gotSig, wantSig);
        assert.ok(!q.ranked.some((r) => r.state === 'estimate_only'));
        // no value-bearing row may be shown without its number
        for (const r of [...q.ranked, ...q.estimates]) { const t = o.open.find((x) => x.key === r.sku); const v = t.v; assert.equal(r.valueMinor == null ? null : BigInt(r.valueMinor), v == null ? null : v); }
      } catch (e) { bad.push([seed, currency, String(e.message).split('\n')[0]]); break; }
    }
  }
  assert.deepEqual(bad, []);
});

test('F2 portfolio: negative claimable amount is not silently netted into the claimable total', () => {
  const f = [mkFinding({ id: 'A', sku: 'A', claimState: 'claimable', money: 10 }), mkFinding({ id: 'B', sku: 'B', claimState: 'claimable', money: -4 })];
  const q = buildPortfolioQueue({ clients: [{ clientId: 'C', periods: [{ periodId: 'P', runId: 'r', ruleVersion: 'v', snapshot: 'full', report: mkReport(f) }] }] });
  // a negative "claimable" is not money a seller can claim; it must not reduce the claimable total
  assert.equal(q.totalsByCurrency.EUR.claimable.minor, 1000);
});

test('F2 portfolio: unsafe-size amount is held with a reason, not left as a ranked row with no amount', () => {
  const f = [mkFinding({ id: 'A', sku: 'A', claimState: 'claimable', money: 1e17 })];
  const q = buildPortfolioQueue({ clients: [{ clientId: 'C', periods: [{ periodId: 'P', runId: 'r', ruleVersion: 'v', snapshot: 'full', report: mkReport(f) }] }] });
  assert.equal(q.ranked.length, 0);
  assert.equal(q.completeness.heldFindings, 1);
});

test('F2 portfolio: claimable finding with money but no currency is not silently left out of every total', () => {
  const f = [mkFinding({ id: 'A', sku: 'A', claimState: 'claimable', money: 10, currency: null })];
  const q = buildPortfolioQueue({ clients: [{ clientId: 'C', periods: [{ periodId: 'P', runId: 'r', ruleVersion: 'v', snapshot: 'full', report: mkReport(f) }] }] });
  assert.equal(q.ranked.length + q.completeness.heldFindings, 1);
  assert.equal(q.ranked.length, 0);
});

test('F2 portfolio: two client entries with the same clientId do not merge silently', () => {
  const mk = (id) => ({ clientId: 'C', periods: [{ periodId: 'P', runId: 'r', ruleVersion: 'v', snapshot: 'full', report: mkReport([mkFinding({ id, sku: id, claimState: 'claimable', money: 1 })]) }] });
  const q = buildPortfolioQueue({ clients: [mk('A'), mk('B')] });
  assert.equal(q.completeness.ranked + q.completeness.heldFindings, 2);
  assert.equal(q.totalsByCurrency.EUR.claimable.minor, 200);
});

test('F2 portfolio: identical finding twice in one run is held both times and counted nowhere', () => {
  const a = mkFinding({ id: 'DUP', sku: 'X', claimState: 'claimable', money: 5 });
  const q = buildPortfolioQueue({ clients: [{ clientId: 'C', periods: [{ periodId: 'P', runId: 'r', ruleVersion: 'v', snapshot: 'full', report: mkReport([a, { ...a }]) }] }] });
  assert.equal(q.completeness.heldFindings, 2);
  assert.ok(typeof q.totalsByCurrency === 'object' && q.totalsByCurrency !== null, 'shape: q.totalsByCurrency is a real object, so a missing key is a missing key'); assert.equal(q.totalsByCurrency.EUR, undefined);
});
