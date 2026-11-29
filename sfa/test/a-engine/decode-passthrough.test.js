// runAudit takes { name, text, decode } inputs; the detected encoding reaches the report per file; the upload name reaches nothing. SYNTHETIC.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runAudit } from '../../src/engine.js';
import { decodeBytes } from '../../src/ingest/decode.js';
import { tsv, run, rep } from './redteam/gen.mjs';

const text = tsv(run([...rep(3, 6), ...rep(3.5, 8)], 'G1', 0, 1));
const u16 = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, 'utf16le')]);

test('a UTF-16 file with a byte order mark: the report says how it was read, per file, and names the decoder issue in dataQuality', () => {
  const d = decodeBytes(u16);
  const r = runAudit({ settlements: [{ name: 'a.txt', text: d.text, decode: d }] });
  assert.equal(r.ok, true);
  assert.equal(r.encodings.length, 1); assert.equal(r.encodings[0].file, 0); assert.equal(r.encodings[0].encoding, 'utf-16le'); assert.equal(r.encodings[0].bom, true);
  assert.ok(r.dataQuality.some((x) => /^file 1 was read as utf-16le/.test(x)), r.dataQuality.join(' | '));
  assert.ok(r.dataQuality.some((x) => /byte order mark was removed/.test(x)));
  assert.ok(Array.isArray(r.ingestSummary) && r.ingestSummary[0].items.length > 0);
  assert.ok(Array.isArray(r.blindSpots));
});
test('a plain string input still works and reports encoding null (not stated), never invented', () => {
  const r = runAudit({ settlements: [text] });
  assert.equal(r.encodings[0].encoding, null); assert.equal(r.encodings[0].guessed, null);
  assert.ok(!r.dataQuality.some((x) => /was read as/.test(x)));
});
test('the upload name appears nowhere in the report, even a hostile one', () => {
  const d = decodeBytes(u16);
  const r = runAudit({ settlements: [{ name: 'EVIL<script>NAME.txt', text: d.text, decode: d }, { name: 'SECOND_NAME', text: 'not a settlement' }] });
  assert.ok(!JSON.stringify(r).includes('EVIL')); assert.ok(!JSON.stringify(r).includes('SECOND_NAME'));
  assert.equal(r.partial, true);
});

test('the decoder facts reach the parser: a guessed Shift_JIS-looking file is refused with the parser\'s own error, not audited as Windows-1252', () => {
  const decode = { text, encoding: 'windows-1252', guessed: true, bom: null, issues: [{ code: 'ENCODING_MAYBE_SHIFT_JIS', message: 'maybe Shift_JIS' }] };
  const r = runAudit({ settlements: [{ text, decode }] });
  assert.equal(r.ok, false); assert.equal(r.error, 'ENCODING_JAPANESE');
});
