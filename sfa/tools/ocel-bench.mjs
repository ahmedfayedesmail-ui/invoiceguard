// Measures the object-centric path at scale: reader, adapter, engine, each in its own process so a stage's peak memory
// is that stage's own. Nothing here is optimised; the numbers come first.
//
//   node tools/ocel-bench.mjs                       # 5k, 20k and 50k data rows, both adapter shapes
//   node tools/ocel-bench.mjs --sizes 1000,5000     # other targets
//   node tools/ocel-bench.mjs --work /tmp/ocel-bench
//
// Child modes (the parent spawns these):
//   --stage generate --rows N --file F      write a synthetic settlement file of about N data rows
//   --stage read --file F --out L           reader + logFromSettlementText, writes the log
//   --stage adapt --file L --out O [--settlements]   logToOCEL, writes the OCEL input
//   --stage analyze --file O                analyzeOCEL
//   --stage engine --events N [--container] build the input in memory and time analyzeOCEL alone (no file, no JSON parse)
import { readFileSync, writeFileSync, mkdirSync, statSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { generate } from '../gen/generate.js';
import { logFromSettlementText } from '../src/process/index.js';
import { logToOCEL } from '../src/process/ocel/from-log.js';
import { analyzeOCEL } from '../src/process/ocel/index.js';

const argv = process.argv.slice(2);
const opt = (k, d = null) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const has = (k) => argv.includes(k);
const now = () => process.hrtime.bigint();
const ms = (a, b) => Number(b - a) / 1e6;
const rssMb = () => Math.round(process.resourceUsage().maxRSS / 1024);
const stage = opt('--stage');

/* ---------------- child stages ---------------- */
if (stage) {
  const t0 = now();
  const out = { stage, ms: 0, maxRssMb: 0 };
  if (stage === 'generate') {
    const target = Number(opt('--rows', 5000));
    const orders = Math.ceil(target / 3);
    let days = Math.max(1, Math.ceil(orders / 48));
    let text = '';
    for (let attempt = 0; attempt < 3; attempt++) {
      const g = generate({ seed: 7, days, periodDays: days, skus: 6, ordersPerDay: 8, startDate: '2026-01-05', currency: 'EUR' });
      text = g.files.join('');
      const rows = text.split('\n').length - 2;
      out.rows = rows;
      if (rows >= target * 0.9 && rows <= target * 1.1) break;
      days = Math.max(1, Math.round(days * (target / rows)));
    }
    writeFileSync(opt('--file'), text);
    out.bytes = Buffer.byteLength(text);
  } else if (stage === 'read') {
    const text = readFileSync(opt('--file'), 'utf8');
    const r = logFromSettlementText(text, { origin: 'synthetic' });
    if (!r.ok) { out.refused = r.error + ': ' + r.message; }
    else {
      writeFileSync(opt('--out'), JSON.stringify(r.log));
      out.events = r.log.events.length;
      out.cases = new Set(r.log.events.map((e) => e.caseId)).size;
      out.rows = r.counts.events;
    }
  } else if (stage === 'adapt') {
    const log = JSON.parse(readFileSync(opt('--file'), 'utf8'));
    const a = logToOCEL(log, { settlementObjects: has('--settlements') });
    if (!a.ok) out.refused = a.problems.join('; ');
    else {
      writeFileSync(opt('--out'), JSON.stringify(a.input));
      out.objects = a.input.objects.length;
      out.events = a.input.events.length;
    }
  } else if (stage === 'analyze') {
    const input = JSON.parse(readFileSync(opt('--file'), 'utf8'));
    const r = analyzeOCEL(input);
    out.objects = r.metrics.objectCount;
    out.events = r.metrics.eventCount;
    out.variants = r.metrics.variantCount;
    out.diagnostics = r.diagnostics.length;
    out.resultBytes = JSON.stringify(r).length;
  } else if (stage === 'engine') {
    const n = Number(opt('--events', 5000));
    const objects = [];
    const events = [];
    const container = has('--container');
    for (let i = 0; i < n; i++) {
      const orderId = 'O-' + Math.floor(i / 3);
      if (i % 3 === 0) objects.push({ id: orderId, type: 'Order' });
      const links = [{ id: orderId, type: 'Order', role: 'subject' }];
      if (container) links.push({ id: 'SET-1', type: 'Settlement', role: 'source_settlement' });
      events.push({ id: 'E' + i, activity: ['Sale', 'Selling fee', 'Fulfilment fee'][i % 3], timestamp: new Date(Date.UTC(2026, 0, 1) + i * 60000).toISOString(), objects: links });
    }
    if (container) objects.push({ id: 'SET-1', type: 'Settlement' });
    const t1 = now();
    const r = analyzeOCEL({ objects, events, relations: [] });
    out.ms = ms(t1, now());
    out.maxRssMb = rssMb();
    out.objects = r.metrics.objectCount;
    out.events = r.metrics.eventCount;
    out.variants = r.metrics.variantCount;
    out.resultBytes = JSON.stringify(r).length;
    console.log(JSON.stringify(out));
    process.exit(0);
  } else {
    console.error('unknown stage ' + stage);
    process.exit(2);
  }
  out.ms = ms(t0, now());
  out.maxRssMb = rssMb();
  console.log(JSON.stringify(out));
  process.exit(0);
}

/* ---------------- parent ---------------- */
const work = opt('--work', '/tmp/ocel-bench');
mkdirSync(work, { recursive: true });
const sizes = (opt('--sizes', '5000,20000,50000')).split(',').map(Number);
const child = (args) => {
  const r = spawnSync(process.execPath, [import.meta.filename, ...args], { encoding: 'utf8', maxBuffer: 1 << 28 });
  const line = (r.stdout || '').trim().split('\n').pop();
  try { return JSON.parse(line); } catch { return { stage: args[0], error: (r.stderr || r.stdout || '').slice(0, 300) }; }
};
const mb = (b) => (b / 1048576).toFixed(1);

const base = child(['--stage', 'engine', '--events', '10']);
console.log(`node ${process.version}, baseline process peak ${base.maxRssMb} MB`);
console.log('');
const rowsOut = [];
for (const target of sizes) {
  const file = join(work, 'settlement-' + target + '.txt');
  const gen = child(['--stage', 'generate', '--rows', String(target), '--file', file]);
  const read = child(['--stage', 'read', '--file', file, '--out', join(work, 'log-' + target + '.json')]);
  const aOrders = child(['--stage', 'adapt', '--file', join(work, 'log-' + target + '.json'), '--out', join(work, 'ocel-orders-' + target + '.json')]);
  const anOrders = child(['--stage', 'analyze', '--file', join(work, 'ocel-orders-' + target + '.json')]);
  const aSettl = child(['--stage', 'adapt', '--file', join(work, 'log-' + target + '.json'), '--out', join(work, 'ocel-settlements-' + target + '.json'), '--settlements']);
  const anSettl = child(['--stage', 'analyze', '--file', join(work, 'ocel-settlements-' + target + '.json')]);
  const engineOrders = child(['--stage', 'engine', '--events', String(anOrders.events)]);
  const engineSettl = child(['--stage', 'engine', '--events', String(anOrders.events), '--container']);
  rowsOut.push({ target, gen, read, aOrders, anOrders, aSettl, anSettl, engineOrders, engineSettl, bytes: statSync(file).size });
  console.log(`--- ${target} rows targeted: ${gen.rows} data rows, ${mb(statSync(file).size)} MB file`);
  console.log(`  reader            ${read.ms.toFixed(0).padStart(6)} ms  peak ${String(read.maxRssMb).padStart(4)} MB   ${read.events} events, ${read.cases} cases${read.refused ? '  REFUSED ' + read.refused : ''}`);
  console.log(`  adapter orders    ${aOrders.ms.toFixed(0).padStart(6)} ms  peak ${String(aOrders.maxRssMb).padStart(4)} MB   ${aOrders.objects} objects`);
  console.log(`  analyze orders    ${anOrders.ms.toFixed(0).padStart(6)} ms  peak ${String(anOrders.maxRssMb).padStart(4)} MB   ${anOrders.variants} variants, result ${mb(anOrders.resultBytes)} MB`);
  console.log(`  adapter +settl.   ${aSettl.ms.toFixed(0).padStart(6)} ms  peak ${String(aSettl.maxRssMb).padStart(4)} MB   ${aSettl.objects} objects`);
  console.log(`  analyze +settl.   ${anSettl.ms.toFixed(0).padStart(6)} ms  peak ${String(anSettl.maxRssMb).padStart(4)} MB   ${anSettl.variants} variants, result ${mb(anSettl.resultBytes)} MB`);
  console.log(`  engine only, orders    ${engineOrders.ms.toFixed(0).padStart(6)} ms  peak ${String(engineOrders.maxRssMb).padStart(4)} MB`);
  console.log(`  engine only, container ${engineSettl.ms.toFixed(0).padStart(6)} ms  peak ${String(engineSettl.maxRssMb).padStart(4)} MB`);
  console.log('');
}
writeFileSync(join(work, 'bench.json'), JSON.stringify(rowsOut, null, 2) + '\n');
console.log('raw numbers: ' + join(work, 'bench.json'));
