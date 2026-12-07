// The corpus run is a measurement, so what is locked here is the shape of the measurement: every duplicate per-unit charge
// in a file that states quantities is caught, nothing else is claimed, and the two ways into the engine agree.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generate } from '../../../gen/generate.js';
import { sellerCase } from '../../../sim/fleet.mjs';
import { runSimBenchmark, CHECKED_BY, OUTSIDE, PLANTED_KINDS } from '../../../tools/finance-sim-benchmark.mjs';

test('B10 the simulation corpus: a duplicate per-unit charge is caught where the file states quantities, and nothing is invented', () => {
  const { totals } = runSimBenchmark({ from: 1, to: 12, direct: true });
  assert.equal(totals.cases, 12);
  assert.ok(totals.files > 0 && totals.planted > 0, JSON.stringify({ files: totals.files, planted: totals.planted }));
  let expected = 0;
  for (let id = 1; id <= 12; id++) {
    const c = sellerCase(id); const g = generate(c.config);
    const dups = g.ledger.filter((l) => l.kind === 'dup_line').length;
    expected += c.config.feeRowQty ? dups : 0;
  }
  assert.equal(totals.byKind.dup_line.found, expected, 'every duplicate charge in a file that states quantities is caught');
  assert.equal(totals.byKind.dup_line.missed, totals.byKind.dup_line.planted - expected);
  assert.equal(totals.falseAlarms, 0, 'no finding without a planted defect behind it: ' + JSON.stringify(totals.falseAlarms));
  assert.deepEqual(totals.mismatches, [], 'runFinancePipeline and the same functions called directly agree on every file');
  assert.ok(totals.abstainingFiles > 0 && totals.abstainingMinor !== 0, 'the files that abstain are counted with the money they leave open');
});

test('B11 every planted kind either has a check or a sentence about why this source cannot show it', () => {
  for (const kind of PLANTED_KINDS) {
    const codes = CHECKED_BY[kind] || [];
    if (!codes.length) assert.equal(typeof OUTSIDE[kind], 'string', kind + ' has neither a check nor a sentence');
  }
  assert.deepEqual(CHECKED_BY.dup_line, ['SETTLEMENT_UNITS_CHARGED_EXCEED_ORDER']);
});
