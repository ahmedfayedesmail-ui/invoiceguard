// Runs the object-centric engine on every input the sfa side already produces or consumes in this tree.
// Nothing is generated here and nothing is invented: each source is a file or a module that already exists.
//
//   node tools/ocel-from-sources.mjs                  # read every source, run the engine, print what it found
//   node tools/ocel-from-sources.mjs --write-expected # also write fixtures/ocel/expected/sources/<id>.{ocel,result}.json
//   node tools/ocel-from-sources.mjs --json           # print the whole result of each run as JSON
//
// Every source in this tree is synthetic, and every line says so.
import { writeFileSync, mkdirSync } from 'node:fs';
import { analyzeOCEL } from '../src/process/ocel/engine.js';
import { REPO_SOURCES, ocelFromRepoSource } from '../src/process/ocel/from-sources.js';

const argv = process.argv.slice(2);
const write = argv.includes('--write-expected');
const asJson = argv.includes('--json');
const OUT = new URL('../fixtures/ocel/expected/sources/', import.meta.url);
if (write) mkdirSync(OUT, { recursive: true });

let failed = 0;
console.log(`sources wired: ${REPO_SOURCES.length} (all synthetic; this tree holds no real seller data)`);
for (const source of REPO_SOURCES) {
  const a = ocelFromRepoSource(source.id);
  if (!a.ok) {
    failed += 1;
    console.log(`\n${source.id}: REFUSED ${a.reason}`);
    continue;
  }
  const r = analyzeOCEL(a.input);
  const rep = r.metrics.repetition;
  const repText = rep.byActivity.length
    ? rep.byActivity.map((x) => `${x.activity} x${x.repeatCount} in ${x.objects.length} object(s)`).join('; ')
    : 'none';
  console.log(`\n${source.id}  [${a.source.kind}]  synthetic=${a.source.synthetic}  ${a.source.path}`);
  const c = a.read || {};
  const rowsRead = c.rowsRead ?? c.cases ?? null;
  const rowsRefused = c.rowsRefused ?? c.linesNotRead ?? 0;
  console.log(`  read: rows read ${rowsRead}, refused ${rowsRefused}; log events ${a.log.events.length}`);
  console.log(`  adapted: ${a.mapping.orders} Order(s), ${a.mapping.settlements} Settlement(s), ${a.mapping.events} event(s), ${a.mapping.relations} invented relation(s)`);
  console.log(`  engine: ${r.metrics.objectCount} objects, ${r.metrics.eventCount} events, ${r.metrics.variantCount} variant(s), shared events ${r.eventCoverage.sharedEvents}`);
  console.log(`  repetition: ${rep.repeatCount} repeat(s) in ${rep.objectsWithRepeatedActivity} object(s): ${repText}`);
  console.log(`  rework: classified=${r.metrics.rework.classified}${r.metrics.rework.classified ? ' rule=' + JSON.stringify(r.metrics.rework.rule.name) : ' reason=' + r.metrics.rework.reason.slice(0, 60) + '...'}`);
  console.log(`  order dependence: late-arrival detection ${r.metrics.orderDependence.lateArrivalDetection}, order-dependent findings ${r.metrics.orderDependence.orderDependentFindings.length}`);
  if (r.metrics.waitingTime.refusedWaits.count) {
    console.log(`  waits refused rather than coarsened: ${r.metrics.waitingTime.refusedWaits.count} (mixed precision ${r.metrics.waitingTime.refusedWaits.mixedPrecision})`);
  }
  if (write) {
    writeFileSync(new URL(source.id + '.ocel.json', OUT), JSON.stringify(a.input, null, 2) + '\n');
    writeFileSync(new URL(source.id + '.result.json', OUT), JSON.stringify(r, null, 2) + '\n');
  }
  if (asJson) console.log(JSON.stringify({ source: a.source, read: a.read, mapping: a.mapping, result: r }, null, 2));
}
console.log(`\nsources run: ${REPO_SOURCES.length - failed}, refused: ${failed}`);
if (write) console.log('wrote ' + OUT.pathname);
process.exit(failed ? 1 : 0);
