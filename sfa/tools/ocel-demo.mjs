// Runs the experimental object-centric engine over the sample datasets and prints what it found.
// Usage: node tools/ocel-demo.mjs [--write-expected] [--full]
//   --write-expected  write fixtures/ocel/expected/<dataset>.json, byte-identical to analyzeOCEL's output
//   --full            print the whole result JSON for each dataset
import { readFileSync, writeFileSync, readdirSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { analyzeOCEL, createOCELGraph, VERSION, OUTPUT_KEYS } from '../src/process/ocel/index.js';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const DATA = ROOT + 'fixtures/ocel/';
const OUT = DATA + 'expected/';
const argv = process.argv.slice(2);
const write = argv.includes('--write-expected');
const full = argv.includes('--full');
if (write) mkdirSync(OUT, { recursive: true });

const hours = (ms) => (ms === null || ms === undefined ? 'n/a' : (ms / 3600000).toFixed(2) + 'h');
const files = readdirSync(DATA).filter((f) => f.endsWith('.json')).sort();
console.log(`object-centric engine ${VERSION}`);
console.log(`contract keys: ${OUTPUT_KEYS.join(', ')}`);
console.log(`datasets: ${files.join(', ')}`);
console.log('');

for (const f of files) {
  const input = JSON.parse(readFileSync(DATA + f, 'utf8'));
  const r = analyzeOCEL(input);
  const json = JSON.stringify(r, null, 2) + '\n';
  if (write) writeFileSync(OUT + f, json);
  const m = r.metrics;
  const c = r.eventCoverage;
  console.log(f);
  console.log(`  objects ${m.objectCount}  events ${m.eventCount}  relations ${m.relationCount} (broken ${m.brokenRelationCount})  activities ${m.activityCount}  variants ${m.variantCount}`);
  console.log(`  references: ${c.resolvedReferences}/${c.objectReferences} resolved, unknown ${c.unknownReferences}, ambiguous ${c.ambiguousReferences}, type mismatch ${c.typeMismatchReferences}; shared events ${c.sharedEvents}; objects without events ${c.objectsWithoutEvents}`);
  console.log(`  waiting time: ${m.waitingTime.sampleCount} sample(s), mean ${hours(m.waitingTime.meanMs)}, max ${hours(m.waitingTime.maxMs)}`);
  console.log(`  repetition: ${m.repetition.repeatCount} repeat(s) in ${m.repetition.objectsWithRepeatedActivity} object(s) ${JSON.stringify(m.repetition.byActivity.map((x) => [x.activity, x.repeatCount, x.objects.length]))}`);
  console.log(`  rework: ${m.rework.classified ? 'classified by rule ' + JSON.stringify(m.rework.rule.name) + ' in ' + m.rework.objectCount + ' object(s)' : 'not classified (' + m.rework.reason.slice(0, 52) + '...)'}`);
  console.log(`  late-arrival detection ${m.orderDependence.lateArrivalDetection}, order-dependent findings ${m.orderDependence.orderDependentFindings.length}  diagnostics ${r.diagnostics.length}  refusals ${r.refusals.length}`);
  for (const v of r.variants.slice(0, 3)) console.log(`  variant x${v.objectCount} [${v.objectTypes.join(',')}] ${v.key}`);
  if (r.diagnostics.length) console.log('  diagnostics: ' + r.diagnostics.map((d) => `${d.code}x${d.count}`).join(' '));
  if (r.refusals.length) console.log('  refusals: ' + r.refusals.map((d) => `${d.code}x${d.count}`).join(' '));
  if (f === 'invoice-lifecycle.json') {
    const g = createOCELGraph(input);
    const h = g.getObjectHistory('Invoice:INV-2001');
    console.log(`  query history Invoice:INV-2001: ${h.events.map((e) => `${e.activity}(${e.role})`).join(' > ')}`);
    const t = g.traverseRelations('Payment:PAY-3004', { types: ['settles'], direction: 'out' });
    console.log(`  query Payment:PAY-3004 -settles-> ${t.visited.map((v) => v.objectKey).join(', ')}`);
    const paths = g.findIncompletePaths();
    console.log(`  query incomplete paths: ${paths.length ? paths.map((x) => `${x.objectKey}[${x.reasons.join('|')}]`).join(' ') : 'none'}`);
  }
  if (full) console.log(json);
  console.log('');
}
if (write) console.log('wrote ' + OUT);
