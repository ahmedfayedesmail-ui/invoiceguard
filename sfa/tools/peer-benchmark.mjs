// The financial benchmark: what each third-party scenario should reconcile to, against what the engine reconciles it to.
//
//   node tools/peer-benchmark.mjs
//
// The expectations live in fixtures/third-party/peer-goldens.json and were authored from each scenario's own entities by
// plain arithmetic, before the engine was run on it. This tool runs the engine and prints one row per scenario with three
// outcomes only: matches, differs (with the field and both figures), or not comparable (with the reason). It exits 1 if
// any row differs and is not listed in the goldens' `explainedDifferences`, because a difference nobody has explained is a
// bug in one of the two.
import { readFileSync, readdirSync } from 'node:fs';
import { datasetFromPeerEntities, reconcile, runFinancePipeline } from '../src/process/finance/index.js';

/* The codes where the engine declines to decide rather than reporting that something is wrong: it says what it cannot
   establish, and states no figure for it. Counted and printed apart from the findings that are disagreements. */
const ABSTENTION_CODES = ['ALLOCATION_SPLIT_NOT_STATED', 'PAYMENT_WITHOUT_ALLOCATION', 'ALLOCATION_TARGET_UNKNOWN', 'BANK_TRANSACTION_AMBIGUOUS_REFERENCE', 'SETTLEMENT_RELATION_NOT_CHECKABLE', 'PAYOUT_WITHOUT_BACKING'];
const FIELDS = ['invoices', 'invoicedMinor', 'creditedMinor', 'receivedMinor', 'openMinor', 'settlements', 'settledMinor', 'paidOutMinor'];
const goldens = JSON.parse(readFileSync(new URL('../fixtures/third-party/peer-goldens.json', import.meta.url), 'utf8'));
const entitiesOf = (name) => JSON.parse(readFileSync(new URL('../fixtures/third-party/peer-fixtures/' + name + '/entities.json', import.meta.url), 'utf8'));


/* The same rows through the product's own interface. The pipeline is where a source says what it could not settle, so each
   row carries status and notEstablished as well as the figures, and a row that abstains through the pipeline has to abstain
   for the same reason it does through reconcile. A difference here is a defect in the pipeline, not a rounding difference. */
export function runPipelineBenchmark() {
  const rows = [];
  const figuresOf = (result) => {
    const r = result.reconcile;
    return {
      status: result.status,
      invoices: r ? r.invoices.length : null,
      invoicedMinor: r && r.totals ? r.totals.invoicedMinor : null,
      creditedMinor: r && r.totals ? r.totals.creditedMinor : null,
      receivedMinor: r && r.totals ? r.totals.allocatedMinor : null,
      openMinor: r && r.totals ? r.totals.openMinor : null,
      settlements: r ? r.settlements.length : null,
      settledMinor: r && r.totals ? r.totals.settledMinor : null,
      paidOutMinor: r && r.totals ? r.totals.paidOutMinor : null,
      findings: r ? r.findings.map((f) => f.code) : result.findings.map((f) => f.code),
      notEstablished: result.notEstablished
    };
  };
  for (const g of goldens.goldens) {
    const result = runFinancePipeline({ kind: 'peer-entities', label: g.scenario, entities: entitiesOf(g.scenario) });
    rows.push(Object.assign({ scenario: g.scenario, golden: g }, figuresOf(result)));
  }
  const dir = new URL('../fixtures/finance/scenarios/', import.meta.url);
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.json')).sort()) {
    const spec = JSON.parse(readFileSync(new URL(file, dir), 'utf8'));
    const result = runFinancePipeline({ kind: 'dataset', label: spec.id, dataset: spec.dataset });
    rows.push(Object.assign({ scenario: 'ours/' + spec.id, golden: spec }, figuresOf(result)));
  }
  return rows;
}

/* Our own scenarios: the conditions the third-party package does not carry, each with its expected answer written in the
   file itself and labelled ours. They exist because a mutation the package cannot catch is a hole in the benchmark. */
export function runOwnScenarios(reconcileWith) {
  const dir = new URL('../fixtures/finance/scenarios/', import.meta.url);
  const rows = [];
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.json')).sort()) {
    const spec = JSON.parse(readFileSync(new URL(file, dir), 'utf8'));
    const r = reconcileWith(spec.dataset);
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
    const differences = FIELDS.filter((f) => spec.expected[f] !== null && engine[f] !== spec.expected[f]).map((f) => ({ field: f, golden: spec.expected[f], engine: engine[f] }));
    for (const [id, want] of Object.entries(spec.invoiceOpenMinor || {})) {
      const inv = r.invoices.find((i) => i.id === id);
      const got = inv ? inv.openMinor : null;
      if (got !== want) differences.push({ field: 'openMinor[' + id + ']', golden: want, engine: got });
    }
    const want = (spec.mustFind || []).map((m) => (typeof m === 'string' ? { code: m, amountMinor: null } : m));
    const missingFindings = want.filter((m) => !r.findings.some((f) => f.code === m.code && (m.amountMinor === null || f.differenceMinor === m.amountMinor)))
      .map((m) => m.code + (m.amountMinor === null ? '' : ' ' + (m.amountMinor / 100).toFixed(2)));
    const forbiddenFindings = (spec.mustNotFind || []).filter((c) => r.findings.some((f) => f.code === c));
    if (!differences.length && !missingFindings.length && !forbiddenFindings.length) rows.push({ scenario: 'ours/' + spec.id, outcome: 'matches', engine: engine, findings: r.findings.map((f) => f.code), findingsDetail: r.findings.map((f) => ({ code: f.code, amountMinor: f.differenceMinor === undefined ? null : f.differenceMinor })) });
    else rows.push({ scenario: 'ours/' + spec.id, outcome: 'differs', differences: differences, missingFindings: missingFindings, forbiddenFindings: forbiddenFindings, engine: engine, findings: r.findings.map((f) => f.code), findingsDetail: r.findings.map((f) => ({ code: f.code, amountMinor: f.differenceMinor === undefined ? null : f.differenceMinor })) });
  }
  return rows;
}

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
    if (!differences.length && !missingFindings.length && !forbiddenFindings.length) rows.push({ scenario: g.scenario, outcome: 'matches', engine: engine, findings: codes, findingsDetail: r.findings.map((f) => ({ code: f.code, amountMinor: f.differenceMinor === undefined ? null : f.differenceMinor })) });
    else rows.push({ scenario: g.scenario, outcome: 'differs', differences: differences, missingFindings: missingFindings, forbiddenFindings: forbiddenFindings, engine: engine, findings: codes, findingsDetail: r.findings.map((f) => ({ code: f.code, amountMinor: f.differenceMinor === undefined ? null : f.differenceMinor })) });
  }
  rows.push(...runOwnScenarios(overrides.reconcile || reconcile));
  return rows;
}

if (process.argv[1] && process.argv[1].endsWith('peer-benchmark.mjs') && process.argv[2] === '--pipeline') {
  const direct = new Map(runPeerBenchmark().map((r) => [r.scenario, r]));
  const rows = runPipelineBenchmark();
  const money = (m) => (m === null ? 'null' : (m / 100).toFixed(2));
  let differing = 0;
  for (const row of rows) {
    const g = row.golden;
    const peer = !row.scenario.startsWith('ours/');
    const expected = peer ? g.expected : g.expected;
    const diffs = [];
    if (expected) for (const f of FIELDS) if (expected[f] !== null && expected[f] !== undefined && row[f] !== expected[f]) diffs.push(f + ' golden ' + money(expected[f]) + ' pipeline ' + money(row[f]));
    const directRow = direct.get(row.scenario);
    if (directRow && directRow.outcome === 'matches' && (row.findings || []).join() !== (directRow.findings || []).join()) diffs.push('findings differ from the direct table: ' + (row.findings || []).join(',') + ' against ' + (directRow.findings || []).join(','));
    if (diffs.length) differing++;
    console.log(row.scenario.padEnd(42) + ' ' + row.status.padEnd(9) + (expected ? '' : 'not comparable  ') + 'notEstablished ' + row.notEstablished.length + (diffs.length ? '  DIFFERS: ' + diffs.join('; ') : ''));
  }
  console.log('');
  console.log('pipeline rows ' + rows.length + ': ' + (rows.length - differing) + ' agree with their golden and the direct table, ' + differing + ' differ');
  process.exit(differing ? 1 : 0);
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
  const peer = rows.filter((r) => !r.scenario.startsWith('ours/'));
  const ours = rows.filter((r) => r.scenario.startsWith('ours/'));
  const tally = (list) => list.filter((r) => r.outcome === 'matches').length + ' match, ' + list.filter((r) => r.outcome === 'differs').length + ' differ, ' + list.filter((r) => r.outcome === 'not comparable').length + ' not comparable';
  console.log('');
  console.log('third-party package (28 scenarios, their data): ' + tally(peer));
  console.log('our own scenarios (conditions the package does not carry): ' + tally(ours));
  console.log('all rows ' + rows.length + ': ' + counts.matches + ' match, ' + counts.differs + ' differ, ' + counts['not comparable'] + ' not comparable');
  console.log('');
  const abstentions = [];
  for (const row of rows) for (const f of row.findingsDetail || []) if (ABSTENTION_CODES.indexOf(f.code) !== -1) abstentions.push({ scenario: row.scenario, code: f.code, amountMinor: f.amountMinor });
  const abstaining = new Set(abstentions.map((a) => a.scenario));
  const noFigures = rows.filter((r) => r.outcome === 'not comparable').map((r) => r.scenario);
  console.log('ABSTENTIONS: ' + abstentions.length + ' across ' + abstaining.size + ' rows (' + [...abstaining].sort().join(', ') + ')');
  for (const a of abstentions.sort((x, y) => (x.scenario + x.code < y.scenario + y.code ? -1 : 1))) console.log('  ' + a.scenario + ': ' + a.code + (a.amountMinor === null ? '' : ' ' + money(a.amountMinor)));
  console.log('rows that state no figures at all: ' + noFigures.length + (noFigures.length ? ' (' + noFigures.join(', ') + ')' : ''));
  process.exit(counts.differs ? 1 : 0);
}
