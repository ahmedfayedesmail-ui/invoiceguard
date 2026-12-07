// The declared-limit case (a real file just under 60 MB) in its own process, because it needs more heap than a default Node
// process has. It prints ONE JSON line; the assertions live in job.test.js. Nothing here asserts.
// Why a child at all: on a default ~950 MB heap the engine's pre-flight estimate (about 1,179 MB for 420,000 rows of 59.5 MB)
// refuses the file before reading it, so the old in-process test measured the runner's heap, not the promise. Declared
// requirement: 1,300 MB (parent ruling, 02:37); the estimate for this shape is 420,000 x 400 B + 59.5 MB x 17 B.
import { runJob } from '../../src/runtime/worker-core.js';
import { synth } from '../../tools/bench/synth.js';
import { BUDGET } from '../../src/runtime/budget.js';

const say = (o) => process.stdout.write(JSON.stringify(o) + '\n');
const collect = async (input, opts) => { const m = []; await runJob(1, input, (x) => m.push(x), opts); return m; };
try {
  const bytes = Buffer.from(synth(420_000, 'mixed'));
  const m = await collect({ settlements: [{ name: 'at-limit.txt', bytes }] });
  const last = m.at(-1) ?? {};
  say({
    ok: true,
    bytes: bytes.length,
    heapLimitMb: Math.round((await import('node:v8')).default.getHeapStatistics().heap_size_limit / 1e6),
    lastType: last.type ?? null,
    reportOk: last.report?.ok ?? null,
    code: last.code ?? null,
    notice: m.some((x) => x.type === 'notice' && /run out of memory/.test(String(x.message ?? ''))),
    stages: [...new Set(m.filter((x) => x.type === 'progress').map((x) => x.stage))],
    withinLimit: bytes.length <= BUDGET.maxTotalBytes && bytes.length > 0.95 * BUDGET.maxTotalBytes,
  });
} catch (e) {
  say({ ok: false, name: e?.name, message: String(e?.message ?? e).slice(0, 300) });
}
