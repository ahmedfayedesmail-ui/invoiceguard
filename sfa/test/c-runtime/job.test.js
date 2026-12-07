import test from 'node:test';
import assert from 'node:assert/strict';
import { runJob } from '../../src/runtime/worker-core.js';
import { runAudit } from '../../src/index.js';
import { synth } from '../../tools/bench/synth.js';
import { generate } from '../../gen/generate.js';
import { transferList } from '../../src/runtime/protocol.js';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { BUDGET } from '../../src/runtime/budget.js';

const collect = async (input, opts) => { const m = []; await runJob(1, input, (x) => m.push(x), opts); return m; };
test('bytes in, report out: identical to calling runAudit on the text, with progress stages in order', async () => {
  const g = generate({ seed: 3 }); const m = await collect({ settlements: g.files.map((t, i) => ({ name: 's' + i, bytes: Buffer.from(t) })), feePreview: { name: 'p', bytes: Buffer.from(g.feePreview) } });
  const res = m.at(-1); assert.equal(res.type, 'result');
  assert.deepEqual(res.report, runAudit({ settlements: g.files, feePreview: g.feePreview }));
  const stages = [...new Set(m.filter((x) => x.type === 'progress').map((x) => x.stage))]; assert.deepEqual(stages, ['read', 'decode', 'rules', 'gate']);
});
test('over budget: an error message with code OVER_BUDGET and no report', async () => {
  const m = await collect({ settlements: [{ name: 'x', bytes: Buffer.alloc(500_010, 10) }, { name: 'y', bytes: Buffer.alloc(1, 10) }] }, { inline: true, });
  assert.equal(m.at(-1).type, 'error'); assert.equal(m.at(-1).code, 'OVER_BUDGET'); assert.ok(!m.some((x) => x.type === 'result'));
});
test('inline fallback yields between steps and honors cancel', async () => {
  let yields = 0, c = false; const t = Buffer.from(synth(3000, 'mixed'));
  const m = await collect({ settlements: [{ name: 'a', bytes: t }, { name: 'b', bytes: t }] }, { inline: true, yieldFn: async () => { yields++; c = true; }, isCancelled: () => c });
  assert.ok(yields >= 1); assert.equal(m.at(-1).code, 'CANCELLED');
});
test('a hostile file never throws out of the job: it becomes a result or an error message', async () => {
  const m = await collect({ settlements: [{ name: 'x', bytes: Buffer.from('\u0000\u0001garbage\n'.repeat(50)) }] }); assert.ok(['result', 'error'].includes(m.at(-1).type));
});
test('transferList moves each buffer once (no copies of 70 MB files across the boundary)', () => {
  const a = new ArrayBuffer(8); const l = transferList({ settlements: [{ bytes: a }, { bytes: a }], feePreview: { bytes: new ArrayBuffer(4) } }); assert.equal(l.length, 2);
});

test('multi-file upload over the aggregate limit: one TOO_LARGE error, no result, no file decoded or half-processed', async () => {
  const files = [1, 2, 3, 4].map((i) => ({ name: 'f' + i, bytes: Buffer.alloc(15e6 + 1, 97) }));
  const m = await collect({ settlements: files });
  assert.equal(m.at(-1).code, 'TOO_LARGE'); assert.match(m.at(-1).message, /up to 60 MB/); assert.ok(!m.some((x) => x.type === 'result' || (x.type === 'progress' && x.stage === 'decode')));
  assert.ok(files.every((f) => f.bytes.length === 15e6 + 1), 'inputs untouched');
});

test('an oversize-for-phones run sends a notice message before the audit, then still runs', async () => {
  const stub = { ...(await import('../../src/index.js')), decodeBytes: () => ({ text: 'T', issues: [] }), runAudit: () => ({ ok: true, findings: [], dataQuality: [], health: { notes: [] } }) };
  const m = await collect({ settlements: [{ name: 'big', bytes: Buffer.alloc(150_001, 10) }] }, { deps: stub });
  const types = m.map((x) => x.type); assert.ok(types.indexOf('notice') >= 0 && types.indexOf('notice') < types.indexOf('result')); assert.match(m.find((x) => x.type === 'notice').message, /desktop/);
});

test('engine progress (stage, rule id, rules done/total, rows) is forwarded clone-safe; the report stays clean', async () => {
  const seen = []; const stub = { ...(await import('../../src/index.js')), decodeBytes: () => ({ text: 'T', issues: [] }),
    runAudit: (run, params, hooks) => { seen.push({ params, hasHook: typeof hooks?.onProgress === 'function' });
      hooks.onProgress({ stage: 'rules', rule: 'D3', rulesDone: 2, rulesTotal: 9, rows: 1000 }); hooks.onProgress({ stage: 'rules', rule: 'D4', rulesDone: 3, rulesTotal: 9, rows: 1200, evil: () => 1 });
      return { ok: true, findings: [], dataQuality: [], health: { notes: [] }, params }; } };
  const m = await collect({ settlements: [{ name: 'a', bytes: Buffer.from('q') }] }, { deps: stub });
  assert.equal(seen[0].hasHook, true); assert.equal(typeof seen[0].params.onProgress, 'undefined', 'no function inside params');
  const rp = m.filter((x) => x.type === 'progress' && x.rule); assert.deepEqual(rp.map((x) => [x.rule, x.rulesDone, x.rulesTotal]), [['D3', 2, 9], ['D4', 3, 9]]);
  for (const x of m) structuredClone(x); assert.ok(!('evil' in rp[1]));
});
test('missing, partial, malformed or throwing progress never fails the run and degrades to stage-only', async () => {
  const { normalizeProgress } = await import('../../src/runtime/protocol.js');
  assert.deepEqual(normalizeProgress('rules', 1, 2), { stage: 'rules', done: 1, total: 2 }); assert.deepEqual(normalizeProgress({ rule: 7, rulesDone: -1, rulesTotal: NaN, stage: 'bogus' }), {}); assert.deepEqual(normalizeProgress(null), {}); assert.doesNotThrow(() => normalizeProgress(undefined, {}, []));
  const stub = { ...(await import('../../src/index.js')), decodeBytes: () => ({ text: 'T', issues: [] }), runAudit: (r, p, h) => { h.onProgress(); h.onProgress(5); h.onProgress({ rule: 'D1' }); return { ok: true, findings: [], dataQuality: [], health: { notes: [] } }; } };
  const m = await collect({ settlements: [{ name: 'a', bytes: Buffer.from('q') }] }, { deps: stub }); assert.equal(m.at(-1).type, 'result');
  const old = { ...(await import('../../src/index.js')), decodeBytes: () => ({ text: 'T', issues: [] }), runAudit: () => ({ ok: true, findings: [], dataQuality: [], health: { notes: [] } }) }; // an engine with no hook at all
  assert.equal((await collect({ settlements: [{ name: 'a', bytes: Buffer.from('q') }] }, { deps: old })).at(-1).type, 'result');
});

test('createRunner refuses a worker URL that is not same-origin http(s): remote, protocol-relative, blob, data, javascript, file, credentials', async () => {
  const { createRunner, assertSameOriginWorkerUrl } = await import('../../src/runtime/client.js'); const ctx = { base: 'https://seller.example/web/index.html', origin: 'https://seller.example' };
  for (const bad of ['https://evil.example/w.js', '//evil.example/w.js', 'http://seller.example/w.js', 'https://seller.example:8443/w.js', 'blob:https://seller.example/abc', 'data:text/javascript,1', 'javascript:1', 'file:///w.js', 'https://u:p@seller.example/w.js', 'https://seller.example.evil.example/w.js'])
    assert.throws(() => assertSameOriginWorkerUrl(bad, ctx), (e) => e.code === 'WORKER_URL_REFUSED', bad);
  assert.equal(assertSameOriginWorkerUrl('worker/audit.worker.js', ctx), 'https://seller.example/web/worker/audit.worker.js');
  assert.equal(assertSameOriginWorkerUrl(new URL('https://seller.example/web/worker/audit.worker.js'), ctx), 'https://seller.example/web/worker/audit.worker.js');
  assert.throws(() => createRunner({ workerUrl: 'https://evil.example/w.js', WorkerCtor: class { constructor() { throw new Error('must never be constructed'); } }, originOverride: ctx }), /WORKER_URL_REFUSED/);
  assert.doesNotThrow(() => createRunner({ workerUrl: 'worker/audit.worker.js', WorkerCtor: null, originOverride: ctx }));
});

test('AT the declared limit (a real file just under 60 MB) the whole job completes and returns a report; one byte-padded file over it is refused without decoding', { timeout: 180000 }, async (t) => {
  // The at-limit half runs in a child with a declared heap (parent ruling, 02:37). Old shape: built and run inside the runner's
  // process, so on a default ~950 MB heap the engine's pre-flight estimate (about 1,179 MB for 420,000 rows of 59.5 MB) refused
  // the file and the test failed on "false !== true" - it measured the runner's heap, not the promise. What the old shape still
  // covers: nothing is lost, because the child runs the same runJob/collect path on the same 420,000-row fixture, and the
  // over-limit half below still runs in this process. Kill-check: the same child at --max-old-space-size=950 reports the
  // refusal (code MEMORY_ESTIMATE_TOO_HIGH, reportOk null), so the declared heap is what makes it pass.
  const child = spawnSync(process.execPath, ['--max-old-space-size=1300', fileURLToPath(new URL('./at-limit-child.mjs', import.meta.url))], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
  const lastLine = String(child.stdout ?? '').trim().split('\n').pop() ?? '';
  let out = null; try { out = JSON.parse(lastLine); } catch { /* reported below */ }
  assert.ok(out, `the at-limit child printed no result (exit ${child.status}). stderr: ${String(child.stderr ?? '').slice(-400)}`);
  assert.ok(out.ok, `the at-limit child failed: ${out.name}: ${out.message}`);
  assert.ok(out.withinLimit, 'the fixture is not at the declared limit: ' + out.bytes);
  assert.equal(out.lastType, 'result', JSON.stringify(out).slice(0, 300));
  assert.equal(out.reportOk, true, 'the run at the declared limit did not produce a good report: ' + JSON.stringify(out).slice(0, 300));
  assert.ok(out.notice, 'above 100k rows the memory advisory is shown');
  assert.ok(out.stages.includes('rules') && out.stages.includes('gate'), 'the run did not reach the rules and gate stages: ' + out.stages.join(','));
  const bytes = Buffer.from(synth(420_000, 'mixed'));
  const over = Buffer.concat([bytes, Buffer.alloc(BUDGET.maxTotalBytes - bytes.length + 1, 32)]);
  const m2 = await collect({ settlements: [{ name: 'over.txt', bytes: over }] }); assert.equal(m2.at(-1).code, 'TOO_LARGE'); assert.ok(!m2.some((x) => x.type === 'progress' && x.stage === 'decode'));
});

test('a worker that dies mid-run (out of memory) gives a loud WORKER_DIED refusal and never a report; one that never started says so', async () => {
  const { createRunner } = await import('../../src/runtime/client.js'); const ctx = { base: 'https://seller.example/web/index.html', origin: 'https://seller.example' };
  const mk = (script) => class { constructor() { setTimeout(() => script(this), 0); } postMessage() {} terminate() {} };
  const run = async (script) => { const r = createRunner({ workerUrl: 'worker/audit.worker.js', WorkerCtor: mk(script), originOverride: ctx }); return r.start({ settlements: [{ name: 'a', bytes: Buffer.from('x') }] }).promise; };
  const died = await run((w) => { w.onmessage({ data: { type: 'progress', stage: 'rules' } }); w.onerror(new Event('error')); });
  assert.equal(died.ok, false); assert.equal(died.code, 'WORKER_DIED'); assert.match(died.message, /ran out of memory/); assert.match(died.message, /no report was produced/); assert.equal(died.report, undefined);
  const failed = await run((w) => w.onerror(new Event('error'))); assert.equal(failed.code, 'WORKER_FAILED'); assert.match(failed.message, /could not start/);
  const bad = await run((w) => { w.onmessage({ data: { type: 'progress', stage: 'decode' } }); w.onmessageerror(new Event('messageerror')); }); assert.equal(bad.code, 'WORKER_DIED');
});

test('watchdog: 5 minutes without progress is the declared bound; a quiet run gets a status (no cause, no time, no stop), progress re-arms it, and cancel still works', async () => {
  const { createRunner } = await import('../../src/runtime/client.js'); const { STALL_MS, STALL_STATUS } = await import('../../src/runtime/budget.js');
  assert.equal(STALL_MS, 300000);
  assert.doesNotMatch(STALL_STATUS, /memory|crash|slow device|seconds|minutes|\d/i); assert.match(STALL_STATUS, /taking longer than usual/); assert.match(STALL_STATUS, /cancel/);
  const ctx = { base: 'https://seller.example/web/index.html', origin: 'https://seller.example' }; let worker;
  const W = class { constructor() { worker = this; } postMessage() {} terminate() { this.ended = true; } };
  const r = createRunner({ workerUrl: 'worker/audit.worker.js', WorkerCtor: W, originOverride: ctx, stallMs: 60 }); const status = [];
  const { promise, cancel } = r.start({ settlements: [{ name: 'a', bytes: Buffer.from('x') }] }, { onStatus: (m) => status.push(m) });
  await new Promise((x) => setTimeout(x, 40)); worker.onmessage({ data: { type: 'progress', stage: 'rules' } }); // progress re-arms
  await new Promise((x) => setTimeout(x, 40)); assert.equal(status.length, 0, 'progress re-armed the timer');
  await new Promise((x) => setTimeout(x, 60)); assert.deepEqual(status, [STALL_STATUS], 'quiet for the bound: one status');
  cancel(); const res = await promise; assert.equal(res.code, 'CANCELLED'); assert.ok(worker.ended, 'cancel still ends the worker after the status');
  await new Promise((x) => setTimeout(x, 100)); assert.equal(status.length, 1, 'no status after the run ended');
});
