// Runs the repository's own settlement reader, then the object-centric engine, on one settlement file.
// Usage: node tools/ocel-from-settlement.mjs <file> [--origin synthetic|uploaded] [--out DIR] [--json] [--no-settlement-objects]
//   --no-settlement-objects  keep the orders only. The settlement object is every row of the file in posting order, so a
//                            wait between two of its events is a gap between two unrelated orders; both shapes are printed.
//   --out DIR  write DIR/<name>.ocel.json (the engine input) and DIR/<name>.result.json (the engine output)
//   --json     print the whole engine result as JSON after the summary
// Before/after on waiting time is printed on purpose: 'before' is what subtracting every consecutive pair gives, which
// treats a day as a moment; 'after' is what the engine reports, with mixed precision refused instead of guessed.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { basename, join } from 'node:path';
import { logFromSettlementText } from '../src/process/index.js';
import { logToOCEL } from '../src/process/ocel/from-log.js';
import { analyzeOCEL } from '../src/process/ocel/index.js';

const argv = process.argv.slice(2);
const file = argv.find((a) => !a.startsWith('--'));
const opt = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : null; };
const origin = opt('--origin') || 'synthetic';
const outDir = opt('--out');
const asJson = argv.includes('--json');
const withSettlement = !argv.includes('--no-settlement-objects');
const shortKey = (v) => (v.activities.length > 8 ? v.activities.slice(0, 8).join(' > ') + ' > ... (+' + (v.activities.length - 8) + ' more)' : v.key);
if (!file) {
  console.error('usage: node tools/ocel-from-settlement.mjs <file> [--origin synthetic|uploaded] [--out DIR] [--json]');
  process.exit(2);
}

const hours = (ms) => (ms === null || ms === undefined ? 'n/a' : (ms / 3600000).toFixed(2) + 'h');
const text = readFileSync(file, 'utf8');
const read = logFromSettlementText(text, { origin });
if (!read.ok) {
  console.error(`reader refused the file: ${read.error}: ${read.message}`);
  process.exit(1);
}
const adapted = logToOCEL(read.log, { settlementObjects: withSettlement });
if (!adapted.ok) {
  console.error('the log did not validate: ' + adapted.problems.join('; '));
  process.exit(1);
}
const result = analyzeOCEL(adapted.input);
const c = read.counts;
const m = adapted.mapping;
const precision = { time: 0, day: 0 };
for (const e of read.log.events) precision[e.precision] = (precision[e.precision] || 0) + 1;

/* what the old arithmetic did: subtract every consecutive pair, precision ignored */
const byCase = new Map();
for (const e of read.log.events) {
  if (!byCase.has(e.caseId)) byCase.set(e.caseId, []);
  byCase.get(e.caseId).push(e);
}
let naiveWaits = 0;
let naiveTotal = 0;
for (const list of byCase.values()) {
  list.sort((a, b) => a.timestamp - b.timestamp);
  for (let i = 1; i < list.length; i++) {
    const d = list[i].timestamp - list[i - 1].timestamp;
    if (d >= 0) { naiveWaits += 1; naiveTotal += d; }
  }
}

console.log(`file: ${basename(file)} (origin ${origin}${m.synthetic ? ', labelled synthetic by the reader' : ''})`);
console.log(`shape: ${withSettlement ? 'orders + settlements' : 'orders only'}`);
console.log(`reader: ${c.dataLines} data lines, ${c.events} events, ${c.noOrderNumber} without an order number, ${c.noReadableDate} without a readable date, ${c.duplicatesCollapsed} duplicate rows collapsed`);
console.log(`log: ${read.log.events.length} events, ${byCase.size} cases, precision time ${precision.time ?? 0} / day ${precision.day ?? 0}`);
console.log(`ocel: ${m.orders} Order + ${m.settlements} Settlement = ${adapted.input.objects.length} objects, ${m.events} events, ${m.relations} relations (${m.eventsWithoutSettlement} events without a settlement)`);
console.log(`waiting time before (every consecutive pair subtracted, precision ignored): ${naiveWaits} waits, total ${hours(naiveTotal)}, mean ${hours(naiveWaits ? naiveTotal / naiveWaits : null)}`);
const w = result.metrics.waitingTime;
console.log(`waiting time after (same precision only): time ${w.byPrecision.time.samples} waits, mean ${hours(w.byPrecision.time.meanMs)}, max ${hours(w.byPrecision.time.maxMs)}; day ${w.byPrecision.day.samples} waits, total ${hours(w.byPrecision.day.totalMs)}, max ${hours(w.byPrecision.day.maxMs)}`);
console.log(`waits refused: ${w.refusedWaits.count} (mixed precision ${w.refusedWaits.mixedPrecision}, unknown precision ${w.refusedWaits.unknownPrecision})`);
console.log(`objects ${result.metrics.objectCount}, events ${result.metrics.eventCount}, activities ${result.metrics.activityCount}, variants ${result.metrics.variantCount}, shared events ${result.eventCoverage.sharedEvents}`);
for (const v of result.variants.slice(0, 4)) console.log(`  variant x${v.objectCount} [${v.objectTypes.join(',')}] ${shortKey(v)}`);
if (result.diagnostics.length) console.log('diagnostics: ' + result.diagnostics.map((d) => `${d.code}x${d.count}`).join(' '));
if (result.refusals.length) console.log('refusals: ' + result.refusals.map((d) => `${d.code}x${d.count}`).join(' '));

if (outDir) {
  mkdirSync(outDir, { recursive: true });
  const name = basename(file).replace(/\.[^.]+$/, '');
  writeFileSync(join(outDir, name + '.ocel.json'), JSON.stringify(adapted.input, null, 2) + '\n');
  writeFileSync(join(outDir, name + '.result.json'), JSON.stringify(result, null, 2) + '\n');
  console.log(`wrote ${join(outDir, name + '.ocel.json')} and ${join(outDir, name + '.result.json')}`);
}
if (asJson) console.log(JSON.stringify(result, null, 2));
