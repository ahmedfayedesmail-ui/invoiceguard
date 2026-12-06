// Measures what the process view actually does with events that share one moment. Prints facts only; exits 1 if it examined nothing.
// Run: node tools/process-ordering-probe.mjs
import { discoverVariants, analyzeProcess, describeVariants } from '../src/process/index.js';
const ev = (caseId, activity, timestamp, line) => ({ caseId, activity, timestamp, precision: 'time', actor: null, amountCents: 1, currency: 'EUR', source: { file: 0, line, settlementId: 'S' }, synthetic: false });
const log = (events) => ({ meta: { origin: 'uploaded' }, events });
const pair = (a, b) => log([ev('X', 'Sale', 1000, 2), ev('X', a, 1000, 3), ev('X', b, 5000, 4)]);
const repSame = log([ev('X', 'Sale', 1000, 2), ev('X', 'Sale', 1000, 3), ev('X', 'Ship', 5000, 4)]);
const repLater = log([ev('X', 'Sale', 1000, 2), ev('X', 'Sale', 2000, 3), ev('X', 'Ship', 5000, 4)]);
let checked = 0;
const say = (k, v) => { checked++; console.log(`${k}: ${v}`); };
const r1 = discoverVariants(pair('Fee', 'Ship')), r2 = discoverVariants(pair('Ship', 'Fee'));
const a1 = analyzeProcess(pair('Fee', 'Ship')), a2 = analyzeProcess(pair('Ship', 'Fee'));
say('1a same-moment pair, lines in order Fee,Ship -> variants', r1.variants.length);
say('1b same-moment pair, lines in order Ship,Fee -> variants', r2.variants.length);
say('1c steps are one group in both orders', JSON.stringify([r1.variants[0].steps, r2.variants[0].steps]));
say('1d wait to the later step, order Fee,Ship (ms)', a1.transitions.map((t) => t.medianMs).join(','));
say('1e wait to the later step, order Ship,Fee (ms)', a2.transitions.map((t) => t.medianMs).join(','));
say('2a same activity twice at one moment -> rework entries', analyzeProcess(repSame).rework.length);
say('2b same activity twice at one moment -> variant path', JSON.stringify(discoverVariants(repSame).variants[0].path));
say('2c same activity twice at one moment -> any repeat count in the variant', String('repeats' in discoverVariants(repSame).variants[0]));
say('3a same activity at two moments -> rework entries', JSON.stringify(analyzeProcess(repLater).rework.map((r) => [r.activity, r.repeats])));
say('4 words for a same-moment pair', JSON.stringify(describeVariants(r1).find((s) => s.startsWith('Most common')) ?? describeVariants(r1)[1]));
if (checked === 0) { console.error('examined nothing'); process.exit(1); }
console.log(`checked ${checked} facts`);
