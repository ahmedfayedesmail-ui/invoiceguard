// S3.17 root cause: the worker handed the engine bare text, so a GUESSED encoding (UTF-16 without BOM, Windows-1252) was decoded, noted by the decoder, and the note was dropped before the report.
// Property: through the real worker path, a guessed encoding is named in the report by code, and a clean UTF-8 file is unchanged (no note).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as api from '../../src/index.js';
import { runJob } from '../../src/runtime/worker-core.js';
import { cases } from '../integration/golden-cases.js';
const base = cases()[0].input; const s0 = base.settlements[0]; const text = typeof s0 === 'string' ? s0 : s0.text;
const run = async (bytes) => { const m = []; await runJob(1, { settlements: [{ name: 'a.txt', bytes }] }, (x) => m.push(x), { deps: api }); return m.at(-1); };
const utf16nobom = () => { const b = new Uint8Array(text.length * 2); for (let i = 0; i < text.length; i++) b[2 * i] = text.charCodeAt(i); return b; };
const latin1 = () => Uint8Array.from(Buffer.from(text.replace('SYN-SKU-002', 'SKU-\u00e9\u00fc'), 'latin1'));
const codes = (m) => (m.report?.ingestSummary ?? []).flatMap((f) => (f.items ?? []).map((x) => x.code));
test('S3.17 BOM-less UTF-16 through the worker: report names ENCODING_DETECTED_UTF16', async () => {
  const m = await run(utf16nobom()); assert.equal(m.type, 'result', JSON.stringify(m).slice(0, 200));
  assert.ok(codes(m).includes('ENCODING_DETECTED_UTF16'), 'codes: ' + codes(m));
});
test('S3.17 Windows-1252 fallback through the worker: dataQuality carries the guess and the encodings list says guessed', async () => {
  const m = await run(latin1()); assert.equal(m.type, 'result');
  const r = m.report; assert.ok(r.encodings.some((e) => e.guessed === true && e.encoding === 'windows-1252'), JSON.stringify(r.encodings));
  assert.ok(JSON.stringify(r.dataQuality ?? r.health?.dataQuality).includes('Windows-1252'));
});
test('S3.17 clean UTF-8 file: no encoding note', async () => {
  const m = await run(Uint8Array.from(Buffer.from(text, 'utf8'))); assert.equal(m.type, 'result');
  assert.ok(!codes(m).some((c) => /ENCODING/.test(c)));
  const r = m.report; assert.ok(!JSON.stringify(r.dataQuality ?? []).includes('Windows-1252'));
});
