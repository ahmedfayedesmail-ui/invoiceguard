// Red-team items on 2634e5d. The gate used to overwrite extraMoney with money for estimate, listing and advisory records, and its totals read raw money,
// so a record carrying two different numbers was counted as one of them. Now: refused, no bucket gets a number, and the gate and totals.js answer alike.
import test from 'node:test';
import assert from 'node:assert/strict';
import { figureFor } from '../../src/report/figure.js';
import { applyGate } from '../../src/gate/apply.js';
import { resolveTotals } from '../../src/report/totals.js';
import { RECONCILE_SILENT, RECONCILE_TEXT } from '../../src/office/not-checked.js';
import { readFileSync } from 'node:fs';

const F = (o) => ({ currency: 'EUR', id: 'x', ...o });
test('GT-1 NaN, Infinity, -Infinity, a string, a bigint and an array in either money field are refused, never the other field counted', () => {
  for (const bad of [NaN, Infinity, -Infinity, '5', '', 5n, [5]]) for (const state of ['claimable', 'needs_review', 'estimate_only']) {
    assert.equal(figureFor(F({ money: 5, extraMoney: bad }), state).status, 'refused', `${bad} extra ${state}`);
    assert.equal(figureFor(F({ money: bad, extraMoney: 5 }), state).status, 'refused', `${bad} money ${state}`);
  }
  assert.equal(figureFor(F({ money: 5, extraMoney: 5 }), 'claimable').minor, 500);
});

const mk = (o) => ({ id: 'a', rule: 'D1', proposal: 'claim', currency: 'EUR', marketplace: 'Amazon.com', refs: [], refsFiles: [], confidence: 'depends on your numbers', ...o });
const gate = (findings) => applyGate({ input: {}, health: { dataQuality: [] }, findings, unchecked: [], badFiles: [], unverifiedFiles: [] });
test('GT-2 money 5 with extraMoney 6, fed through applyGate as claim, estimate and listing: neither number is counted in any bucket, both fields stay, the bucket is unavailable', () => {
  for (const proposal of ['claim', 'estimate', 'listing', 'advisory']) {
    const f = mk({ proposal, money: 5, extraMoney: 6 });
    const r = gate([f]); const e = r.totals.byCurrency.EUR;
    assert.equal(f.money, 5, proposal); assert.equal(f.extraMoney, 6, proposal);
    assert.equal(figureFor(f, f.claimState).status, 'refused', `${proposal} -> ${f.claimState}`);
    for (const b of ['claimable', 'needsReview', 'estimate']) if (e?.[b]?.count) { assert.equal(e[b].minor, null, `${proposal} ${b}`); assert.equal(e[b].unsafe, true); }
    if (f.claimState === 'claimable' || f.claimState === 'estimate_only') assert.ok(['claimable', 'needsReview', 'estimate'].some((b) => e?.[b]?.count === 1), `${proposal}: the refused record is counted as unavailable`);
    else for (const b of ['claimable', 'needsReview', 'estimate']) assert.ok(!(e?.[b]?.minor > 0), `${proposal}: a listing or advisory record is in no bucket as a number`);
    assert.equal(r.totalsByCurrency.EUR ?? null, null, `${proposal}: no legacy number`);
  }
});
test('GT-2b equal values still move: money 5 and extraMoney 5 on an estimate counts 5.00 as an estimate, and the gate and resolveTotals agree', () => {
  const f = mk({ proposal: 'estimate', money: 5, extraMoney: 5 }); const r = gate([f]);
  assert.equal(r.totals.byCurrency.EUR.estimate.minor, 500); assert.equal(f.money, null);
  const t = resolveTotals({ findings: [f], totals: r.totals }); assert.equal(t.byCurrency.EUR.estimate.minor, 500);
});
test('GT-2c the gate totals read figureFor: a finding whose money is NaN beside 5 makes its bucket unavailable in the gate too', () => {
  const r = gate([mk({ money: 5, extraMoney: NaN })]); assert.equal(r.totals.byCurrency.EUR.claimable.minor, null); assert.equal(r.totals.byCurrency.EUR.claimable.unsafe, true);
});
test('GT-3 reconcile statuses: every status the engine writes is either silent or has its own sentence', () => {
  const src = readFileSync(new URL('../../src/engine/derive/load.js', import.meta.url), 'utf8');
  const written = new Set([...src.matchAll(/status: '([a-z_]+)'/g)].map((m) => m[1]).filter((x) => !['held', 'confirmed', 'voided', 'refused', 'none', 'unknown'].includes(x)));
  for (const s of written) assert.ok(RECONCILE_SILENT.has(s) || RECONCILE_TEXT[s], `reconcile status ${s} has no explicit handling`);
  assert.ok(written.has('split_unverified') && written.has('split_confirmed'), 'the scan found the statuses it is meant to scan');
});

// Red-team re-attack on cf95a19 (a) currency, (b) strings (GT-1 above), (c) zero.
test('GT-4 currency: lower, mixed case and padded (surrounding whitespace trimmed) fold and count; inner space, too long and absent are held with the sentence that is true for each', () => {
  for (const c of ['eur', 'Eur', 'eUR']) { const f = mk({ money: 5, currency: c }); const r = gate([f]);
    assert.equal(f.currency, 'EUR', c); assert.equal(f.claimState, 'claimable', c); assert.equal(r.totals.byCurrency.EUR.claimable.minor, 500, c);
    assert.ok(!(f.reasons ?? []).some((x) => x.code === 'HELD_CURRENCY_UNKNOWN'), `${c}: no false "no currency" sentence`); }
  for (const [c, want] of [[' EUR ', /spaces or other blank characters around it/], ['EUR\n', /spaces or other blank characters around it/], ['E UR', /not a three-letter code/], ['EURO', /not a three-letter code/], ['E1', /not a three-letter code/], [null, /has no currency/], ['', /has no currency/], ['  ', /has no currency/]]) {
    const f = mk({ money: 5, currency: c }); const r = gate([f]); const h = (f.reasons ?? []).find((x) => x.code === 'HELD_CURRENCY_UNKNOWN');
    assert.ok(h, JSON.stringify(c)); assert.match(h.text, want, JSON.stringify(c)); assert.equal(f.claimState, 'needs_review'); assert.equal(r.totals.heldNoCurrency.count, 1); assert.deepEqual(Object.keys(r.totals.byCurrency), []);
  }
});
test('GT-5 a zero figure is counted by the gate as deriveTotals counts it; unknown (null) is not counted', () => {
  const f = mk({ proposal: 'estimate', money: 0 }); const r = gate([f]);
  assert.equal(r.totals.byCurrency.EUR.estimate.count, 1); assert.equal(r.totals.byCurrency.EUR.estimate.minor, 0);
  const t = resolveTotals({ findings: [f], totals: r.totals }); assert.deepEqual(t.mismatches, []);
  const n = gate([mk({ proposal: 'estimate' })]); assert.equal(n.totals.byCurrency.EUR?.estimate?.count ?? 0, 0);
});

test('GT-6 listing and advisory records with a figure are in no bucket and no total (kills "totals include non-claimable money", id 113, re-anchored after the totals loop moved to figureFor)', () => {
  for (const proposal of ['listing', 'advisory']) {
    const f = mk({ proposal, money: 5 }); const r = gate([f]);
    assert.ok(['listing_only', 'advisory'].includes(f.claimState), f.claimState);
    const e = r.totals.byCurrency.EUR; for (const b of ['claimable', 'needsReview', 'estimate']) assert.ok(!e || (e[b].count === 0 && !(e[b].minor > 0)), `${proposal} counted in ${b}`);
    assert.equal(r.totalsByCurrency.EUR ?? null, null);
  }
});
