import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BUDGET, countLines, preflight, limitSentence } from '../../src/runtime/budget.js';
import { synth } from '../../tools/bench/synth.js';
const A = (n, ch = 97) => Buffer.alloc(n, ch);

test('countLines counts data lines in UTF-8 and UTF-16 without decoding', () => {
  assert.equal(countLines(Buffer.from('a\nb\nc\n')), 3); assert.equal(countLines(Buffer.from('a\nb\nc')), 3);
  const u16 = Buffer.concat([Buffer.from([0xFF, 0xFE]), Buffer.from('a\nb\nc\n', 'utf16le')]); assert.equal(countLines(u16), 3); // was 4: the old UTF-16 path counted a phantom line after the final newline; UTF-8 and UTF-16 now agree (security review S10)
  assert.equal(countLines(Buffer.alloc(0)), 0);
});
test('a run inside the budget passes preflight', () => { const r = preflight([{ name: 'a', bytes: Buffer.from(synth(2000, 'mixed')) }]); assert.equal(r.ok, true); assert.ok(r.rows >= 2000); });

// ---- the declared limit: 60 MB summed over all inputs, one number in one place
test('the declared limit is 60 MB and every size cap derives from it', () => {
  assert.equal(BUDGET.maxTotalBytes, 60e6); assert.equal(BUDGET.maxBytes, 60e6); assert.equal(BUDGET.maxFileBytes, 60e6);
});
test('boundary: exactly 60 MB (one file, or many files summing to it) passes; one byte over is refused as TOO_LARGE before any decoding', () => {
  assert.equal(preflight([{ name: 'a', bytes: A(60e6) }]).ok, true);
  assert.equal(preflight([{ name: 'a', bytes: A(30e6) }, { name: 'b', bytes: A(30e6) }]).ok, true);
  for (const files of [[{ name: 'a', bytes: A(60e6 + 1) }], [{ name: 'a', bytes: A(30e6) }, { name: 'b', bytes: A(30e6 + 1) }], [1, 2, 3, 4].map((i) => ({ name: 'f' + i, bytes: A(15e6 + 1) }))]) {
    const r = preflight(files); assert.equal(r.ok, false); assert.equal(r.code, 'TOO_LARGE'); assert.match(r.reason, /up to 60 MB/); assert.match(r.reason, /Nothing was checked/);
  }
});
test('the optional inputs count toward the same 60 MB', () => {
  const s = [{ name: 'a', bytes: A(50e6) }]; assert.equal(preflight(s).ok, true);
  const r = preflight(s, { extras: { feePreview: { name: 'p', bytes: A(10e6 + 1) } } }); assert.equal(r.ok, false); assert.equal(r.code, 'TOO_LARGE'); assert.match(r.reason, /add up to/);
  assert.equal(preflight(s, { extras: { feePreview: { name: 'p', bytes: A(10e6) } } }).ok, true);
});
test('one file over the cap is refused by name', () => { const r = preflight([{ name: 'huge.txt', bytes: A(61e6) }]); assert.equal(r.ok, false); assert.match(r.reason, /huge\.txt/); });
test('the seller sentence carries the limit, the row estimate and the memory figure together, built from BUDGET', () => {
  // The published memory figure was 470 MB at the limit on a "7 to 8 times" ratio, measured on narrower files. The widest
  // shape we test needs 650 MB for 54.7 MB (11.9x) and the enforced pre-flight estimate asks about 19x, so 470 MB was a promise
  // the product refused below (parent ruling, 02:33). Old ratio and old figure are withdrawn, not quietly dropped.
  const t = limitSentence(); assert.match(t, /60 MB/); assert.match(t, /330,000/); assert.match(t, /19 times/); assert.match(t, /1,150 MB/); assert.match(t, /date ranges/);
  assert.doesNotMatch(t, /7 to 8 times/); assert.doesNotMatch(t, /470 MB/);
  assert.match(limitSentence({ ...BUDGET, maxTotalBytes: 40e6 }), /40 MB/);
});
test('the docs state the same sentence: BUDGET.md and the code cannot disagree', () => {
  const doc = readFileSync(new URL('../../docs/ws/c/BUDGET.md', import.meta.url), 'utf8'); assert.ok(doc.includes(limitSentence()), 'docs/ws/c/BUDGET.md must contain the exact limitSentence()');
});
test('the row backstop catches files of unusually short lines under 60 MB', () => {
  const r = preflight([{ name: 'big.txt', bytes: Buffer.alloc(BUDGET.maxRows + 5, 10) }]); assert.equal(r.ok, false); assert.equal(r.code, 'OVER_BUDGET'); assert.match(r.reason, /500,000/); assert.match(r.reason, /nothing was cut off silently/);
});
test('the main-thread fallback has a smaller declared budget and says why', () => {
  const t = Buffer.from(synth(60000, 'mixed')); assert.equal(preflight([{ name: 'a', bytes: t }]).ok, true);
  const r = preflight([{ name: 'a', bytes: t }], { inline: true }); assert.equal(r.ok, false); assert.match(r.reason, /cannot run the check in the background/);
});
test('Fee Preview has its own byte and row caps', () => {
  const s = [{ name: 'a', bytes: Buffer.from('h\n') }];
  assert.equal(preflight(s, { extras: { feePreview: { bytes: A(31e6) } } }).ok, false);
  const rows = preflight(s, { extras: { feePreview: { bytes: Buffer.alloc(100_010, 10) } } }); assert.equal(rows.ok, false); assert.match(rows.reason, /Fee Preview file has about/);
  assert.equal(preflight(s, { extras: { feePreview: { bytes: Buffer.alloc(99_000, 10) } } }).ok, true);
  assert.equal(preflight(s, { extras: { rulePack: { bytes: A(2e6) } } }).ok, false);
});
test('above the size proven on a simulated phone (100k rows) the run is allowed with an advisory that names memory and the size; at or below it does not', () => {
  const f = (n) => [{ name: 'a', bytes: Buffer.alloc(n + 1, 10) }];
  assert.equal(preflight(f(100_000)).advisory, undefined);
  const r = preflight(f(150_000)); assert.equal(r.ok, true); assert.match(r.advisory, /only verified on a desktop/); assert.match(r.advisory, /slow or run out of memory/); assert.match(r.advisory, /19 times/); assert.doesNotMatch(r.advisory, /7 to 8 times/);
  assert.equal(BUDGET.provenSlowDeviceRows, 100_000);
});
