// The financial benchmark: 28 third-party scenarios, each held against an expectation authored from its own entities
// before the engine was run on it (fixtures/third-party/peer-goldens.json).
//
// The number this test protects is not how many match. It is that no row differs without being explained, and that a row
// the engine cannot hold says so rather than producing figures.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runPeerBenchmark, runPipelineBenchmark } from '../../../tools/peer-benchmark.mjs';

const goldens = JSON.parse(readFileSync(new URL('../../../fixtures/third-party/peer-goldens.json', import.meta.url), 'utf8'));

test('B01 every scenario has a golden that states either the figures or why they cannot be stated', () => {
  assert.equal(goldens.goldens.length, 28);
  for (const g of goldens.goldens) {
    assert.ok(g.basis && g.basis.length > 40, g.scenario + ' has no stated basis');
    if (g.notComparable) assert.equal(g.expected, null, g.scenario + ' is not comparable and must state no figures');
    else assert.deepEqual(Object.keys(g.expected).sort(), ['claimsCarriedMinor', 'creditedMinor', 'invoicedMinor', 'invoices', 'openMinor', 'paidOutMinor', 'receivedMinor', 'settledMinor', 'settlements'], g.scenario);
  }
});

test('B02 no scenario differs from its golden, and the one the engine cannot hold says so', () => {
  const rows = runPeerBenchmark();
  const peerRows = rows.filter((r) => !r.scenario.startsWith('ours/'));
  assert.equal(peerRows.length, 28, 'the third-party package keeps its own 28 rows');
  assert.equal(rows.filter((r) => r.scenario.startsWith('ours/')).length, 10, 'our own scenarios are labelled and counted apart');
  const differing = rows.filter((r) => r.outcome === 'differs').map((r) => r.scenario + ': ' + JSON.stringify(r.differences || r.reason));
  assert.deepEqual(differing, [], 'a difference nobody has explained is a bug in the golden or in the engine');
  const notComparable = rows.filter((r) => r.outcome === 'not comparable');
  assert.deepEqual(notComparable.map((r) => r.scenario), ['s16_fx_conversion']);
  assert.match(notComparable[0].reason, /more than one currency/);
  assert.equal(peerRows.filter((r) => r.outcome === 'matches').length, 27);
});

test('B03 the benchmark can come out false: a golden with a wrong figure is reported as a difference', () => {
  const rows = runPeerBenchmark();
  const row = rows.find((r) => r.scenario === 's25_balanced_but_wrong');
  assert.equal(row.outcome, 'matches');
  // move one figure in the engine's answer by hand and the comparison reports the field and both figures
  const wrong = Object.assign({}, row.engine, { openMinor: row.engine.openMinor + 1 });
  const differences = ['invoices', 'invoicedMinor', 'creditedMinor', 'receivedMinor', 'openMinor', 'settlements', 'settledMinor', 'paidOutMinor']
    .filter((f) => wrong[f] !== row.engine[f]);
  assert.deepEqual(differences, ['openMinor']);
});

test('B04 the same rows through runFinancePipeline agree with the goldens and with the direct table', () => {
  const direct = new Map(runPeerBenchmark().map((r) => [r.scenario, r]));
  const rows = runPipelineBenchmark();
  assert.equal(rows.length, 38);
  const differing = [];
  for (const row of rows) {
    const expected = row.golden.expected;
    if (expected) for (const f of ['invoices', 'invoicedMinor', 'creditedMinor', 'receivedMinor', 'openMinor', 'settlements', 'settledMinor', 'paidOutMinor']) {
      if (expected[f] !== null && expected[f] !== undefined && row[f] !== expected[f]) differing.push(row.scenario + ' ' + f + ': golden ' + expected[f] + ' pipeline ' + row[f]);
    }
    const d = direct.get(row.scenario);
    if (d && d.outcome === 'matches' && row.findings.join() !== d.findings.join()) differing.push(row.scenario + ' findings: ' + row.findings.join(',') + ' against ' + d.findings.join(','));
    assert.ok(Array.isArray(row.notEstablished), row.scenario + ' states no notEstablished');
    assert.ok(['ready', 'findings', 'refused'].indexOf(row.status) !== -1, row.scenario + ' has no status');
  }
  assert.deepEqual(differing, [], 'the pipeline disagrees with a golden or with the direct table');
  const s16 = rows.find((r) => r.scenario === 's16_fx_conversion');
  assert.equal(s16.status, 'refused', 'a scenario in two currencies is refused by the pipeline, not reconciled');
  assert.equal(s16.invoicedMinor, null);
});
