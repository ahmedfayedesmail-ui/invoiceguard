// (C) Month-close readiness: settlement gaps, overlaps, month-end spanning and unusable periods,
// per client (one call = one client's settlement list). Pure module: days in, issues out; no
// cadence is invented (a gap is days with no settlement, not a missed schedule). Synthetic only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { monthCloseReadiness, monthCloseLines, settlementsFromParse, MONTH_CLOSE_FORMAT } from '../../src/office/month-close.js';

const s = (id, startDay, endDay, extra = {}) => ({ id, startDay, endDay, ...extra });

test('back-to-back settlements: full coverage, no gap, no overlap', () => {
  const r = monthCloseReadiness({ settlements: [s('B', '2026-10-16', '2026-10-31'), s('A', '2026-10-01', '2026-10-15')] }); // shuffled on purpose
  assert.equal(r.format, MONTH_CLOSE_FORMAT);
  assert.equal(r.settlementsTotal, 2);
  assert.equal(r.usable, 2);
  assert.equal(r.issues.filter((i) => i.type === 'gap').length, 0);
  assert.equal(r.issues.filter((i) => i.type === 'overlap').length, 0);
  assert.deepEqual(r.uncovered, []);
  assert.equal(r.completeCoverage, true);
  // deterministic under input order
  const r2 = monthCloseReadiness({ settlements: [s('A', '2026-10-01', '2026-10-15'), s('B', '2026-10-16', '2026-10-31')] });
  assert.equal(JSON.stringify(r2), JSON.stringify(r));
});

test('a hole between settlements is a gap with exact days and dates', () => {
  const r = monthCloseReadiness({ settlements: [s('A', '2026-10-01', '2026-10-15'), s('B', '2026-10-20', '2026-10-31')] });
  const g = r.issues.find((i) => i.type === 'gap');
  assert.ok(g, 'no gap issue');
  assert.equal(g.from, '2026-10-16');
  assert.equal(g.to, '2026-10-19');
  assert.equal(g.days, 4);
  assert.deepEqual(g.between, ['A', 'B']);
  assert.equal(r.completeCoverage, false);
  assert.deepEqual(r.uncovered, [{ month: '2026-10', ranges: [{ from: '2026-10-16', to: '2026-10-19', days: 4 }] }]);
});

test('overlapping settlements are named with the overlap length; a month end inside a period is listed', () => {
  const r = monthCloseReadiness({ settlements: [s('A', '2026-09-25', '2026-10-20'), s('B', '2026-10-15', '2026-11-02')] });
  const o = r.issues.find((i) => i.type === 'overlap');
  assert.ok(o, 'no overlap issue');
  assert.deepEqual(o.pair, ['A', 'B']);
  assert.equal(o.days, 6); // Oct 15..20 inclusive
  const spans = r.issues.filter((i) => i.type === 'spans_month_end').map((i) => i.id).sort();
  assert.deepEqual(spans, ['A', 'B']);
  assert.equal(r.completeCoverage, false, 'an overlap means the month cannot be closed from these files alone');
});

test('settlements with no dates or an impossible period are unusable and excluded from gap math', () => {
  const r = monthCloseReadiness({ settlements: [s('A', '2026-10-01', '2026-10-15'), s('X', null, null), s('Y', '2026-10-20', '2026-10-18')] });
  assert.equal(r.usable, 1);
  const un = r.issues.filter((i) => i.type === 'unusable_period').map((i) => i.id).sort();
  assert.deepEqual(un, ['X', 'Y']);
  assert.equal(r.issues.filter((i) => i.type === 'gap').length, 0, 'an unusable settlement must not fake a gap');
});

test('the same settlement id split across files is one settlement; contradictory periods for one id are unusable', () => {
  const r = monthCloseReadiness({ settlements: [s('A', '2026-10-01', '2026-10-15', { file: 0 }), s('A', '2026-10-01', '2026-10-15', { file: 1 })] });
  assert.equal(r.usable, 1, 'a split settlement counted twice');
  assert.equal(r.issues.length, 0);
  const bad = monthCloseReadiness({ settlements: [s('A', '2026-10-01', '2026-10-15'), s('A', '2026-10-02', '2026-10-16')] });
  assert.equal(bad.usable, 0);
  assert.equal(bad.issues.find((i) => i.type === 'unusable_period').id, 'A');
});

test('two marketplaces are separate streams: interleaved periods of another store are not gaps here', () => {
  const r = monthCloseReadiness({
    settlements: [
      s('ES1', '2026-10-01', '2026-10-15', { marketplace: 'Amazon.es' }),
      s('ES2', '2026-10-16', '2026-10-31', { marketplace: 'Amazon.es' }),
      s('DE1', '2026-10-01', '2026-10-31', { marketplace: 'Amazon.de' }),
    ],
  });
  assert.equal(r.issues.filter((i) => i.type === 'gap').length, 0, JSON.stringify(r.issues));
  assert.equal(r.completeCoverage, true);
  // a real hole in one stream is attributed to that stream
  const r2 = monthCloseReadiness({
    settlements: [
      s('ES1', '2026-10-01', '2026-10-10', { marketplace: 'Amazon.es' }),
      s('ES2', '2026-10-20', '2026-10-31', { marketplace: 'Amazon.es' }),
      s('DE1', '2026-10-01', '2026-10-31', { marketplace: 'Amazon.de' }),
    ],
  });
  const g = r2.issues.find((i) => i.type === 'gap');
  assert.equal(g.marketplace, 'Amazon.es');
});

test('an empty list says so; the rendered lines carry counts and no verdict words', () => {
  const r = monthCloseReadiness({ settlements: [] });
  assert.equal(r.settlementsTotal, 0);
  const text = monthCloseLines(r).join('\n');
  assert.match(text, /no settlements/i);
  const r2 = monthCloseReadiness({ settlements: [s('A', '2026-10-01', '2026-10-15'), s('B', '2026-10-20', '2026-10-31')] });
  const t2 = monthCloseLines(r2).join('\n');
  assert.match(t2, /gap of 4 days/i);
  assert.match(t2, /2026-10-16/);
  for (const bad of ['Amazon owes', 'guarantee', 'certified', 'fraud']) assert.ok(!new RegExp(bad, 'i').test(t2), `verdict word: ${bad}`);
});

test('settlementsFromParse adapts parser summaries, keeping reconcile status; no summary row means no period', () => {
  const parsed = {
    ok: true,
    summaries: [
      { file: 0, line: 2, settlementId: '1001', startDay: '2026-10-01', endDay: '2026-10-15', currency: 'EUR' },
      { file: 0, line: 3, settlementId: '1002', startDay: '2026-10-16', endDay: '2026-10-31', currency: 'EUR' },
    ],
    reconcile: [
      { settlementId: '1001', status: 'ok' },
      { settlementId: '1002', status: 'mismatch' },
      { settlementId: '1003', status: 'no_summary' },
    ],
  };
  const list = settlementsFromParse(parsed);
  assert.equal(list.length, 3);
  assert.deepEqual(list.find((x) => x.id === '1001'), { id: '1001', startDay: '2026-10-01', endDay: '2026-10-15', currency: 'EUR', file: 0, reconcile: 'ok' });
  assert.equal(list.find((x) => x.id === '1002').reconcile, 'mismatch');
  const noSum = list.find((x) => x.id === '1003');
  assert.equal(noSum.startDay, null);
  assert.equal(noSum.reconcile, 'no_summary');
  const r = monthCloseReadiness({ settlements: list });
  assert.equal(r.usable, 2);
  assert.ok(r.issues.some((i) => i.type === 'unusable_period' && i.id === '1003'));
});

test('a settlement that reconciles badly still counts as coverage but is flagged for the office', () => {
  const r = monthCloseReadiness({ settlements: [s('A', '2026-10-01', '2026-10-15', { reconcile: 'mismatch' }), s('B', '2026-10-16', '2026-10-31', { reconcile: 'ok' })] });
  assert.equal(r.completeCoverage, true, 'coverage is about dates');
  assert.ok(r.issues.some((i) => i.type === 'reconcile' && i.id === 'A'), 'a settlement whose lines do not add up must be visible at month close');
});
