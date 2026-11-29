// Regression: the runtime once passed the dimensions file to runAudit as raw text, so D3 and D9 silently did not run.
// The worker path and the main-thread path must give identical findings with a dimensions file present, and an unreadable file must hold the run with a reason.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as api from '../../src/index.js';
import { runJob } from '../../src/runtime/worker-core.js';
import { generate } from '../../gen/generate.js';
const collect = async (input, opts) => { const m = []; await runJob(1, input, (x) => m.push(x), opts); return m; };
const g = generate({ seed: 7, faults: [{ kind: 'dim_inflate', sku: 'SYN-SKU-005', factor: 1.5 }] });
const tsv = ['sku\tlongest\tmedian\tshortest\tdimUnit\tweight\tweightUnit', ...g.declared.map((d) => [d.sku, d.longest, d.median, d.shortest, d.dimUnit, d.weight, d.weightUnit].join('\t'))].join('\n') + '\n';
const mk = (declared) => ({ settlements: g.files.map((t, i) => ({ name: 's' + i, bytes: Buffer.from(t) })), feePreview: { name: 'p', bytes: Buffer.from(g.feePreview) }, declared: declared === undefined ? undefined : { name: 'd.tsv', bytes: Buffer.from(declared) } });
const ids = (r) => r.findings.map((f) => [f.id, f.rule, f.money]);

if (typeof api.validateDeclared === 'function') {
  test('declared file present: worker path and main-thread path give identical findings, and a declared-dependent rule really ran', async () => {
    const w = (await collect(mk(tsv))).at(-1), i = (await collect(mk(tsv), { inline: true })).at(-1);
    assert.equal(w.type, 'result'); assert.equal(i.type, 'result'); assert.deepEqual(ids(w.report), ids(i.report));
    const without = (await collect(mk(undefined))).at(-1); assert.ok(ids(w.report).length > ids(without.report).length, 'the declared file must add findings (a silent non-run would not)');
    assert.ok(w.report.findings.some((f) => f.rule === 'D3'), 'D3 ran');
    assert.deepEqual(ids(w.report), ids(api.runAudit({ settlements: g.files, feePreview: g.feePreview, declared: api.parseDeclared(tsv) })));
  });
  test('an unreadable declared file holds the run with the parser reason; nothing is silently skipped', async () => {
    const m = await collect(mk('not a table at all\n')); assert.equal(m.at(-1).type, 'error'); assert.equal(m.at(-1).code, 'DECLARED_HELD'); assert.match(m.at(-1).message, /Nothing was checked/); assert.ok(!m.some((x) => x.type === 'result'));
  });
} else {
  test('declared parser not on the facade yet (REQUESTS R10): a declared file holds the run with a visible reason instead of skipping D3/D9', async () => {
    for (const opts of [{}, { inline: true }]) { const m = await collect(mk(tsv), opts); assert.equal(m.at(-1).code, 'DECLARED_HELD'); assert.match(m.at(-1).message, /Nothing was checked/); assert.ok(!m.some((x) => x.type === 'result')); }
  });
}
test('declared-dimensions cap matches the parser: 50,000 lines and 5 MB, one refusal sentence', async () => {
  const { preflight, BUDGET } = await import('../../src/runtime/budget.js'); assert.equal(BUDGET.maxDeclaredRows, 50_000); assert.equal(BUDGET.maxDeclaredBytes, 5e6);
  const s = [{ name: 'a', bytes: Buffer.from('h\n') }];
  assert.equal(preflight(s, { extras: { declared: { bytes: Buffer.alloc(50_010, 10) } } }).ok, false);
  assert.equal(preflight(s, { extras: { declared: { bytes: Buffer.alloc(49_000, 10) } } }).ok, true);
  assert.equal(preflight(s, { extras: { declared: { bytes: Buffer.alloc(5.1e6, 97) } } }).ok, false);
});
