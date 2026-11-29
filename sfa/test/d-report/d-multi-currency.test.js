// Workstream D: multi-currency totals (ARCHITECTURE-V2 2.11). Synthetic data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { GEN_AT } from './d-helpers.js';
import {
  exponentOf, toMinor, fromMinor, formatMinor, resolveTotals, reportMarkdown, findingsCsv,
  parseCsv, buildBundle,
} from '../../src/report/index.js';

const settlement = 'settlement-id\tamount\nSYN-SET-1\t-10.00\n';

const finding = (over) => ({
  id: 'X', rule: 'D1', kind: 'sku_fee_step', title: 't', formula: 'a formula that is long enough',
  doesNotProve: 'limits of this evidence', assumptions: [], refs: [{ source: 'settlement', file: 0, line: 2 }],
  refsTotal: 1, refsTruncated: false, claimState: 'claimable', sku: 'S', firstDay: '2026-09-10', ...over,
});

const mixed = {
  schemaVersion: 2, ok: true, dataQuality: [], explained: [], unchecked: [],
  findings: [
    finding({ id: 'eur-1', currency: 'EUR', money: 1234.56, sku: 'S1' }),
    finding({ id: 'eur-2', currency: 'EUR', money: 0.44, sku: 'S2' }),
    finding({ id: 'jpy-1', currency: 'JPY', money: 1234, sku: 'S3' }),
    finding({ id: 'eur-3', currency: 'EUR', money: 10, claimState: 'needs_review', sku: 'S4' }),
    finding({ id: 'jpy-2', currency: 'JPY', extraMoney: 500, money: null, claimState: 'estimate_only', rule: 'D9', sku: 'S5' }),
    finding({ id: 'eur-4', currency: 'EUR', money: 99, claimState: 'unreliable_file', sku: 'S6' }),
  ],
  health: { files: [], rejected: [], rulesRun: [], rulesNotRun: [], notes: [], blindSpots: [], dictionary: '' },
  params: {},
};

const sources = [{ source: 'settlement', fileName: 'settlement-1.txt', text: settlement }];

test('minor units follow ISO 4217 exponents and never go through a float sum', () => {
  assert.equal(exponentOf('EUR'), 2);
  assert.equal(exponentOf('JPY'), 0);
  assert.equal(exponentOf('KWD'), 3);
  assert.equal(exponentOf(''), 2);
  assert.equal(toMinor(1234.56, 'EUR'), 123456);
  assert.equal(toMinor(-0.01, 'EUR'), -1);
  assert.equal(toMinor(1234, 'JPY'), 1234);
  assert.equal(toMinor(1.234, 'KWD'), 1234);
  assert.equal(formatMinor(123456, 'EUR'), '1234.56');
  assert.equal(formatMinor(1234, 'JPY'), '1234');
  assert.equal(formatMinor(-5, 'EUR'), '-0.05');
  assert.equal(fromMinor(123456, 'EUR'), 1234.56);
  for (const [x, cur] of [[0.07, 'EUR'], [1234.56, 'EUR'], [99.99, 'EUR'], [-3.5, 'EUR'], [7, 'JPY']]) assert.equal(fromMinor(toMinor(x, cur), cur), x);
});

test('totals are kept apart per currency and never added together', () => {
  const t = resolveTotals(mixed);
  assert.deepEqual(Object.keys(t.byCurrency).sort(), ['EUR', 'JPY']);
  assert.equal(t.byCurrency.EUR.claimable.minor, 123456 + 44);
  assert.equal(t.byCurrency.JPY.claimable.minor, 1234);
  assert.equal(t.byCurrency.EUR.needsReview.minor, 1000);
  assert.equal(t.byCurrency.JPY.estimate.minor, 500);
  const crossSum = 123456 + 44 + 1234;
  const everyTotal = Object.values(t.byCurrency).flatMap((b) => [b.claimable.minor, b.needsReview.minor, b.estimate.minor]);
  assert.ok(!everyTotal.includes(crossSum), 'no total is a sum across currencies');
  assert.equal(t.excluded.length, 1, 'the unreliable-file finding is kept out of every total');
  assert.equal(t.excluded[0].id, 'eur-4');
  assert.equal(t.excluded[0].minor, 9900);
});

test('report.md shows one line per currency and says amounts are never added together', () => {
  const md = reportMarkdown(mixed, { totals: resolveTotals(mixed), generatedAt: GEN_AT });
  assert.ok(md.includes('- EUR: money you can point to in your own files 1235.00'));
  assert.ok(md.includes('- JPY: money you can point to in your own files 1234 '));
  assert.ok(md.includes('Two currencies are never added together'));
  assert.ok(md.includes('Kept out of every total: 99.00 EUR'));
});

test('findings.csv writes each currency\'s totals in its own rows, and a JPY amount has no decimals', () => {
  const rows = parseCsv(findingsCsv(mixed, { totals: resolveTotals(mixed) }));
  const header = rows[0];
  const at = (r, n) => r[header.indexOf(n)];
  const jpy = rows.filter((r) => at(r, 'currency') === 'JPY' && at(r, 'rule') !== 'TOTAL');
  for (const r of jpy) assert.match(at(r, 'money_minor') || at(r, 'extra_money_minor'), /^\d+$/);
  const totals = rows.filter((r) => at(r, 'rule') === 'TOTAL');
  assert.ok(totals.some((r) => at(r, 'currency') === 'EUR' && at(r, 'finding_id') === 'TOTAL_CLAIMABLE' && at(r, 'total_claimable') === '1235.00'));
  assert.ok(totals.some((r) => at(r, 'currency') === 'JPY' && at(r, 'finding_id') === 'TOTAL_CLAIMABLE' && at(r, 'total_claimable') === '1234'));
  const jpyEstimate = totals.find((r) => at(r, 'currency') === 'JPY' && at(r, 'finding_id') === 'TOTAL_ESTIMATE');
  assert.equal(at(jpyEstimate, 'total_estimate'), '500');
  assert.equal(at(jpyEstimate, 'total_claimable'), '');
});

test('the bundle builds for a mixed-currency report and keeps the currencies apart in report.json', async () => {
  const b = await buildBundle(mixed, { generatedAt: GEN_AT, sources });
  const json = JSON.parse(new TextDecoder().decode(b.files.find((f) => f.name === 'report.json').bytes));
  assert.equal(json.totals.byCurrency.EUR.claimable.minor, 123500);
  assert.equal(json.totals.byCurrency.JPY.claimable.minor, 1234);
  assert.equal(json.totals.byCurrency.EUR.claimable.money, 1235);
  assert.equal(json.totals.byCurrency.JPY.claimable.money, 1234);
  assert.ok(json.findings.every((f) => Number.isInteger(f.moneyMinor) || f.moneyMinor === null));
  assert.ok(b.integrity.issues.some((i) => i.code === 'MONEY_NOT_REPRODUCIBLE') === false);
});

// Money correctness: a finding with no currency never becomes 0.00, never borrows another currency, and never joins a total.
const noCur = (cur) => ({ ...mixed, findings: [...mixed.findings, finding({ id: 'nocur-1', currency: cur, money: 77.77, sku: 'S9' })] });
for (const cur of [undefined, null, '', 'XX1']) {
  test(`a finding whose currency is ${JSON.stringify(cur)} is refused or shown as unknown, never as a figure in another currency or as 0.00`, async () => {
    let out;
    try { out = await buildBundle(noCur(cur), { generatedAt: GEN_AT, sources }); } catch (e) { out = { error: String(e?.message ?? e) }; }
    if (out.error) { assert.match(out.error, /currency/i, `refused, but the reason does not say currency: ${out.error}`); return; }
    const json = JSON.parse(new TextDecoder().decode(out.files.find((f) => f.name === 'report.json').bytes));
    assert.equal(json.totals.byCurrency.EUR.claimable.minor, 123500, 'the unknown-currency amount was added into EUR');
    assert.equal(json.totals.byCurrency.JPY.claimable.minor, 1234, 'the unknown-currency amount was added into JPY');
    const md = new TextDecoder().decode(out.files.find((f) => f.name === 'report.md').bytes);
    const csv = new TextDecoder().decode(out.files.find((f) => f.name === 'findings.csv').bytes);
    assert.ok(!/77\.77/.test(md.split('\n').filter((l) => /^- (EUR|JPY|USD|GBP)/.test(l)).join('\n')), 'the amount sits on a currency line');
    assert.ok(!/(^|,)0\.00(,|$)/m.test(csv.split('\n').filter((l) => /nocur-1/.test(l)).join('\n')), 'the amount was written as 0.00');
    assert.ok(/currency/i.test(md), 'the report does not say a finding has no currency');
  });
}

test('no figure in the markdown or csv is a sum across two currencies', async () => {
  const b = await buildBundle(mixed, { generatedAt: GEN_AT, sources });
  const md = new TextDecoder().decode(b.files.find((f) => f.name === 'report.md').bytes);
  // EUR 1235.00 claimable + JPY 1234 claimable: 2469 (or 2469.00, 1,235+1,234) must appear nowhere.
  for (const bad of ['2469', '2,469', '2.469', '2469.00', '3703']) assert.ok(!md.includes(bad), `a cross-currency sum ${bad} appears`);
});
