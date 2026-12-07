// The financial benchmark: what each third-party scenario should reconcile to, against what the engine reconciles it to.
//
//   node tools/peer-benchmark.mjs
//
// The expectations live in fixtures/third-party/peer-goldens.json and were authored from each scenario's own entities by
// plain arithmetic, before the engine was run on it. This tool runs the engine and prints one row per scenario with three
// outcomes only: matches, differs (with the field and both figures), or not comparable (with the reason). It exits 1 if
// any row differs and is not listed in the goldens' `explainedDifferences`, because a difference nobody has explained is a
// bug in one of the two.
import { readFileSync } from 'node:fs';
import { datasetFromPeerEntities, reconcile } from '../src/process/finance/index.js';

const FIELDS = ['invoices', 'invoicedMinor', 'creditedMinor', 'receivedMinor', 'openMinor', 'settlements', 'settledMinor', 'paidOutMinor'];
const goldens = JSON.parse(readFileSync(new URL('../fixtures/third-party/peer-goldens.json', import.meta.url), 'utf8'));
const entitiesOf = (name) => JSON.parse(readFileSync(new URL('../fixtures/third-party/peer-fixtures/' + name + '/entities.json', import.meta.url), 'utf8'));

export function runPeerBenchmark(overrides = {}) {
  const reconcileWith = overrides.reconcile || reconcile;
  const entitiesWith = overrides.datasetFromPeerEntities || datasetFromPeerEntities;
  const rows = [];
  for (const g of goldens.goldens) {
    const built = entitiesWith(entitiesOf(g.scenario));
    if (!built.dataset) {
      rows.push({ scenario: g.scenario, outcome: g.notComparable ? 'not comparable' : 'differs', reason: g.notComparable || ('the engine cannot hold it: ' + built.notes.join('; ')), engine: null });
      continue;
    }
    const r = reconcileWith(built.dataset);
    const engine = {
      invoices: r.invoices.length,
      invoicedMinor: r.totals ? r.totals.invoicedMinor : null,
      creditedMinor: r.totals ? r.totals.creditedMinor : null,
      receivedMinor: r.totals ? r.totals.allocatedMinor : null,
      openMinor: r.totals ? r.totals.openMinor : null,
      settlements: r.settlements.length,
      settledMinor: r.totals ? r.totals.settledMinor : null,
      paidOutMinor: r.totals ? r.totals.paidOutMinor : null
    };
    if (g.notComparable) {
      // a scenario the golden says cannot be stated must produce no figures: an engine that states them has invented an answer
      const stated = engine.invoicedMinor !== null && engine.invoicedMinor !== 0;
      rows.push({ scenario: g.scenario, outcome: stated ? 'differs' : 'not comparable', reason: g.notComparable, engine: engine, differences: stated ? [{ field: 'invoicedMinor', golden: null, engine: engine.invoicedMinor }] : [] });
      continue;
    }
    const differences = FIELDS.filter((f) => engine[f] !== g.expected[f]).map((f) => ({ field: f, golden: g.expected[f], engine: engine[f] }));
    const codes = r.findings.map((f) => f.code);
    const want = (g.mustFind || []).map((m) => (typeof m === 'string' ? { code: m, amountMinor: null } : m));
    const missingFindings = want.filter((m) => !r.findings.some((f) => f.code === m.code && (m.amountMinor === null || f.differenceMinor === m.amountMinor)))
      .map((m) => m.code + (m.amountMinor === null ? '' : ' ' + (m.amountMinor / 100).toFixed(2)));
    const forbiddenFindings = (g.mustNotFind || []).filter((c) => codes.indexOf(c) !== -1);
    if (!differences.length && !missingFindings.length && !forbiddenFindings.length) rows.push({ scenario: g.scenario, outcome: 'matches', engine: engine, findings: codes });
    else rows.push({ scenario: g.scenario, outcome: 'differs', differences: differences, missingFindings: missingFindings, forbiddenFindings: forbiddenFindings, engine: engine, findings: codes });
  }
  return rows;
}

if (process.argv[1] && process.argv[1].endsWith('peer-benchmark.mjs')) {
  const rows = runPeerBenchmark();
  const money = (m) => (m === null ? 'null' : (m / 100).toFixed(2));
  console.log('independence limit: the figures are recomputed from the same stated fields by the same rule, so a match shows the');
  console.log('engine follows the stated rule and does not show the rule is right. The findings (mustFind, mustNotFind) and the');
  console.log('mutation harness in tools/peer-mutations.mjs are what test behaviour.');
  console.log('');
  for (const row of rows) {
    if (row.outcome === 'matches') { console.log(row.scenario.padEnd(30) + ' matches' + (row.findings.length ? '  (findings ' + row.findings.join(',') + ')' : '')); continue; }
    if (row.outcome === 'not comparable') { console.log(row.scenario.padEnd(30) + ' not comparable: ' + row.reason); continue; }
    const parts = [];
    for (const d of row.differences || []) parts.push(d.field + ' golden ' + (d.field.endsWith('Minor') ? money(d.golden) : d.golden) + ' engine ' + (d.field.endsWith('Minor') ? money(d.engine) : d.engine));
    if ((row.missingFindings || []).length) parts.push('finding missing ' + row.missingFindings.join(','));
    if ((row.forbiddenFindings || []).length) parts.push('finding the golden forbids ' + row.forbiddenFindings.join(','));
    console.log(row.scenario.padEnd(30) + ' differs: ' + (parts.length ? parts.join('; ') : row.reason));
  }
  const counts = { matches: 0, differs: 0, 'not comparable': 0 };
  for (const row of rows) counts[row.outcome]++;
  console.log('');
  console.log('rows ' + rows.length + ': ' + counts.matches + ' match, ' + counts.differs + ' differ, ' + counts['not comparable'] + ' not comparable');
  process.exit(counts.differs ? 1 : 0);
}
