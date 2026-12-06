// Run the process lens against the independent validator's gold dataset and compare, field by field, with its reference answers.
// Usage: node tools/gold-compare.mjs <dataset.json> <reference.json>
// Rules: the dataset and the reference are read-only. Every disagreement is printed and never averaged. A reference value the
// engine cannot be compared with (free text, an explicitly ambiguous field) is reported as NOT COMPARABLE, not as agreement.
import { readFileSync } from 'node:fs';
import { buildProcessLens } from '../src/office/process-lens.js';
import { guard, observed } from './lib/observed.mjs';

const [datasetPath, referencePath] = process.argv.slice(2);
if (!datasetPath || !referencePath) { console.error('usage: node tools/gold-compare.mjs <dataset.json> <reference.json>'); process.exit(2); }
const dataset = JSON.parse(readFileSync(datasetPath, 'utf8'));
const reference = JSON.parse(readFileSync(referencePath, 'utf8'));
const refScenarios = reference.scenarios ?? {};

let disagreements = 0, agreements = 0, notComparable = 0;
const say = (s) => console.log(s);

guard(() => observed((dataset.scenarios ?? []).length, 'scenarios in the dataset'));
for (const scenario of dataset.scenarios ?? []) {
  const id = scenario.scenarioId;
  const ref = refScenarios[id];
  const out = buildProcessLens({ events: scenario.events ?? [], generatedAt: scenario.generatedAt });
  say(`\n=== ${id} (${(scenario.events ?? []).length} events)`);
  const cmp = (field, actual, expected) => {
    if (expected === undefined) { notComparable += 1; say(`  ${field}: NOT COMPARABLE (no reference value)`); return; }
    const same = JSON.stringify(actual) === JSON.stringify(expected);
    if (same) agreements += 1; else disagreements += 1;
    say(`  ${same ? 'agree ' : 'DIFFER'} ${field}: engine=${JSON.stringify(actual)} reference=${JSON.stringify(expected)}`);
  };
  if (!ref) { say('  no reference for this scenario'); continue; }
  cmp('rows', out.rows, ref.rows);
  for (const st of out.stages) {
    const expected = ref.stages?.[st.id];
    if (typeof expected === 'number') cmp('stage ' + st.id, st.cases, expected);
    else { notComparable += 1; say(`  stage ${st.id}: engine=${st.cases} reference=${JSON.stringify(expected)} (not a single number: ambiguity recorded, not averaged)`); }
  }
  const refWaits = ref['waits.onClient'] ?? ref.waits?.onClient ?? {};
  cmp('waits.n', out.waits.onClient.n, refWaits.n);
  cmp('waits.medianDays', out.waits.onClient.medianDays, refWaits.medianDays);
  cmp('waits.minMet', out.waits.onClient.minMet, refWaits.minMet);
  cmp('openWaits', out.openWaits, ref.openWaits);
  if (ref.minCases !== undefined) cmp('minCases', out.minCases, ref.minCases);
  say(`  reference sortedWaits=${JSON.stringify(refWaits.sortedWaits ?? null)}`);
  say(`  engine couldNotCompute=${JSON.stringify(out.couldNotCompute)}`);
  say(`  engine limits=${JSON.stringify(out.limits)}`);
  say(`  engine unrecognized=${JSON.stringify(out.unrecognized)} skipped=${out.skipped} reopened=${out.reopened.length}`);
  if (ref.hidden !== undefined) say(`  reference hidden value that must never appear: ${JSON.stringify(ref.hidden)}`);
}
say(`\nTOTALS agree=${agreements} differ=${disagreements} notComparable=${notComparable}`);
process.exit(disagreements ? 1 : 0);
