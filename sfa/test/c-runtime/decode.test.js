// The runtime must hand the parser the whole decode result, and must never audit a file the decoder suspects is Shift_JIS / mojibake.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as api from '../../src/index.js';
import { runJob } from '../../src/runtime/worker-core.js';
const collect = async (input, opts) => { const m = []; await runJob(1, input, (x) => m.push(x), opts); return m; };
const SJIS = Buffer.concat([Buffer.from('sku\tamount\n'), Buffer.from([0x82, 0xA0, 0x82, 0xA2, 0x82, 0xA4]), Buffer.from('\t-1.00\n')]); // hiragana in Shift_JIS, built by hand
const stubAudit = (seen) => (input) => { seen.push(input); return { ok: true, findings: [], dataQuality: [], health: { notes: [] } }; };

test('a decoder warning of Shift_JIS or mojibake refuses the file with a named reason, runs nothing, in worker and main-thread modes', async () => {
  const deps = { ...api, decodeBytes: () => ({ text: 'x', encoding: 'windows-1252', guessed: true, issues: [{ code: 'ENCODING_MAYBE_SHIFT_JIS' }] }), runAudit: () => { throw new Error('must not run'); } };
  for (const inline of [false, true]) { const m = await collect({ settlements: [{ name: 'jp.txt', bytes: SJIS }] }, { inline, deps }); const e = m.at(-1);
    assert.equal(e.type, 'error'); assert.equal(e.code, 'ENCODING'); assert.match(e.message, /Shift_JIS/); assert.match(e.message, /Save it as UTF-8/); assert.match(e.message, /jp\.txt/); assert.ok(!m.some((x) => x.type === 'result')); }
});
test('when the engine accepts decoded inputs it receives the whole decode result per file (name, text, decode), not bare text', async () => {
  const seen = []; const dec = { text: 'T', encoding: 'utf-8', guessed: false, issues: [] };
  const deps = { ...api, SETTLEMENT_INPUT_OBJECTS: true, decodeBytes: () => dec, runAudit: stubAudit(seen) };
  const m = await collect({ settlements: [{ name: 'a.txt', bytes: Buffer.from('zzz') }] }, { deps }); assert.equal(m.at(-1).type, 'result');
  assert.deepEqual(seen[0].settlements, [{ name: 'a.txt', text: 'T', decode: dec }]);
});
test('plain UTF-8 still reaches the engine as before (no warning, no refusal)', async () => {
  const seen = []; const deps = { ...api, decodeBytes: () => ({ text: 'T', encoding: 'utf-8', guessed: false, issues: [] }), runAudit: stubAudit(seen) };
  const m = await collect({ settlements: [{ name: 'a', bytes: Buffer.from('q') }] }, { deps }); assert.equal(m.at(-1).type, 'result'); assert.deepEqual(seen[0].settlements, ['T']);
});
