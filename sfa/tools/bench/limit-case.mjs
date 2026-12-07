// One declared-limit case in its own process (clean memory). Usage: node limit-case.mjs <case>
// cases: at (one clean file just under the limit), split-at (two files summing to just under it),
//        over (one file 1 byte over), split-over (two files each under the limit, together over it).
// Runs through runJob, the same path the Worker uses, on whatever tree it is run in. Prints one JSON line (a measurement, not a pass).
import os from 'node:os';
import { runJob } from '../../src/runtime/worker-core.js';
import { BUDGET, preflight as preflightFn } from '../../src/runtime/budget.js';
import { synth } from './synth.js';
import { countLines } from '../../src/runtime/budget.js';
const LIM = BUDGET.maxTotalBytes, name = process.argv[2];
const text = (rows) => Buffer.from(synth(rows, 'mixed'));
const pad = (b, n) => Buffer.concat([b, Buffer.alloc(Math.max(0, n - b.length), 32)]);
const fit = (target) => { let rows = Math.floor(target / 143), b = text(rows); while (b.length > target) { rows -= 200; b = text(rows); } return b; }; // synth is about 143 bytes/row
let files, label;
if (name === 'at') { files = [fit(LIM * 0.998)]; label = 'one clean file just under the limit'; }
else if (name === 'split-at') { files = [fit(LIM * 0.499), fit(LIM * 0.499)]; label = 'two files, together just under the limit'; }
else if (name === 'over') { files = [pad(fit(LIM * 0.99), LIM + 1)]; label = 'one file 1 byte over'; }
else if (name === 'split-over') { files = [pad(fit(LIM * 0.5), LIM / 2 + 1), pad(fit(LIM * 0.5), LIM / 2 + 1)]; label = 'two files, each under the limit, together over'; }
else if (name === 'exact') { files = [pad(fit(LIM * 0.99), LIM)]; label = 'one file of exactly 60,000,000 bytes (must complete)'; }
else if (name === 'exact-plus1') { files = [pad(fit(LIM * 0.99), LIM + 1)]; label = 'one file of exactly 60,000,001 bytes (must be refused)'; }
else if (name === 'engine-boundary') { // page and engine refusal at the same byte? Cheap probe: blank text of N bytes, only the size gate matters.
  const { runAudit } = await import('../../src/index.js'); const probe = (n) => { const r = runAudit({ settlements: [' '.repeat(n)] }); return { ok: r.ok, code: r.health?.rejected?.[0]?.error ?? r.code ?? (typeof r.error === 'string' ? r.error : r.error?.code) ?? r.errors?.[0]?.code ?? r.errors?.[0]?.error ?? null, msg: String(r.health?.rejected?.[0]?.message ?? r.message ?? r.error?.message ?? '').slice(0, 90) }; };
  const pre = (n) => { const r = preflightFn([{ name: 'a', bytes: Buffer.alloc(n, 32) }]); return { ok: r.ok, code: r.code ?? null }; };
  const engine = { at: probe(LIM), over: probe(LIM + 1) }, page = { at: pre(LIM), over: pre(LIM + 1) };
  const engineRefusesOver = engine.over.code === 'TOO_LARGE', engineRefusesAt = engine.at.code === 'TOO_LARGE';
  // multibyte: every 'é' is 2 UTF-8 bytes, so 30,000,000 of them are exactly 60,000,000 bytes and 30,000,001 are 60,000,002 bytes. Engine counts characters.
  const mb = (chars) => ({ chars, bytes: chars * 2 }); const mAt = mb(LIM / 2), mOver = mb(LIM / 2 + 1);
  const mpage = (m) => { const r = preflightFn([{ name: 'a', bytes: Buffer.from('é'.repeat(m.chars)) }]); return { ok: r.ok, code: r.code ?? null }; };
  const mprobe = (m) => { const r = runAudit({ settlements: ['é'.repeat(m.chars)] }); return { code: r.health?.rejected?.[0]?.error ?? null }; };
  const multibyte = { at: { ...mAt, page: mpage(mAt), engine: mprobe(mAt) }, over: { ...mOver, page: mpage(mOver), engine: mprobe(mOver) } };
  const mAgree = multibyte.at.engine.code === 'TOO_LARGE' === !multibyte.at.page.ok && multibyte.over.engine.code === 'TOO_LARGE' === !multibyte.over.page.ok;
  // the case with no boundary subtlety: under the limit in characters, far over it in bytes (45,000,000 'é' = 90,000,000 bytes). Page must refuse; an engine counting characters accepts it.
  const big = mb(LIM * 0.75); const charsUnderBytesOver = { chars: big.chars, bytes: big.bytes, page: mpage(big), engine: mprobe(big) };
  const cobAgree = (charsUnderBytesOver.engine.code === 'TOO_LARGE') === !charsUnderBytesOver.page.ok;
  console.log(JSON.stringify({ case: name, limit: LIM, charsUnderBytesOver, agreeCharsUnderBytesOver: cobAgree, multibyte, agreeMultibyte: mAgree, page, engine, agreeAscii: engineRefusesAt === !page.at.ok && engineRefusesOver === !page.over.ok, tree: process.env.TREE ?? null })); process.exit(0);
}
else { console.error('unknown case'); process.exit(2); }
const bytes = files.reduce((a, f) => a + f.length, 0), msgs = []; let lagMax = 0, last = performance.now();
const mon = setInterval(() => { const n = performance.now(); lagMax = Math.max(lagMax, n - last - 10); last = n; }, 10);
const t0 = performance.now(); let firstProgressMs = null;
await runJob(1, { settlements: files.map((bytes, i) => ({ name: `f${i}.txt`, bytes })) }, (m) => { if (m.type === 'progress' && firstProgressMs == null) firstProgressMs = Math.round(performance.now() - t0); msgs.push(m); }, { yieldFn: () => new Promise((r) => setImmediate(r)) });
const ms = Math.round(performance.now() - t0); clearInterval(mon);
const end = msgs.at(-1), ru = process.resourceUsage();
console.log(JSON.stringify({ case: name, label, files: files.length, totalBytes: bytes, rows: files.reduce((a, f) => a + countLines(f), 0), limit: LIM, outcome: end.type, code: end.code ?? null, ms, firstProgressMs, decodedBeforeRefusal: end.type === 'error' && msgs.some((m) => m.type === 'progress' && m.stage === 'decode'),
  findings: end.report?.findings?.length ?? null, notice: msgs.some((m) => m.type === 'notice'), peakRssMb: Math.round(ru.maxRSS / 1024), peakRssNote: 'includes building the inputs, so it overstates the product by about the input size x2', lagMs: Math.round(lagMax),
  machine: { cpus: os.cpus().length, model: os.cpus()[0].model, totalMemMb: Math.round(os.totalmem() / 1048576), node: process.version }, tree: process.env.TREE ?? null }));
