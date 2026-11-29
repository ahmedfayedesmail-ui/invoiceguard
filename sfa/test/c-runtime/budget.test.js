import test from 'node:test';
import assert from 'node:assert/strict';
import { BUDGET, countLines, preflight } from '../../src/runtime/budget.js';
import { synth } from '../../tools/bench/synth.js';

test('countLines counts data lines in UTF-8 and UTF-16 without decoding', () => {
  assert.equal(countLines(Buffer.from('a\nb\nc\n')), 3); assert.equal(countLines(Buffer.from('a\nb\nc')), 3);
  const u16 = Buffer.concat([Buffer.from([0xFF, 0xFE]), Buffer.from('a\nb\nc\n', 'utf16le')]); assert.equal(countLines(u16), 4); // header-less count is an upper bound
  assert.equal(countLines(Buffer.alloc(0)), 0);
});
test('a run inside the budget passes preflight', () => { const r = preflight([{ name: 'a', bytes: Buffer.from(synth(2000, 'mixed')) }]); assert.equal(r.ok, true); assert.ok(r.rows >= 2000); });
test('over the row cap: refused before decoding, with a sentence that names the limit and says nothing was cut off silently', () => {
  const b = { rows: 10 }; const big = Buffer.alloc(BUDGET.maxRows + 5, 10); // one newline per byte: cheap way to exceed the row cap
  const r = preflight([{ name: 'big.txt', bytes: big }]); assert.equal(r.ok, false);
  assert.match(r.reason, /500,000 rows/); assert.match(r.reason, /Nothing was checked/); assert.match(r.reason, /nothing was cut off silently/); void b;
});
test('over the byte cap, in total across files, is refused', () => {
  const half = Buffer.alloc(60e6, 97); const r = preflight([{ name: 'a', bytes: half }, { name: 'b', bytes: half }]); assert.equal(r.ok, false); assert.match(r.reason, /100 MB/);
});
test('one file over the per-file cap is refused by name', () => { const r = preflight([{ name: 'huge.txt', bytes: Buffer.alloc(101e6, 97) }]); assert.equal(r.ok, false); assert.match(r.reason, /huge\.txt/); });
test('the main-thread fallback has a smaller declared budget and says why', () => {
  const t = Buffer.from(synth(60000, 'mixed')); assert.equal(preflight([{ name: 'a', bytes: t }]).ok, true);
  const r = preflight([{ name: 'a', bytes: t }], { inline: true }); assert.equal(r.ok, false); assert.match(r.reason, /cannot run the check in the background/);
});

test('aggregate cap: several files each under the per-file cap but over the total are refused as a whole', () => {
  const f = (n) => ({ name: 'f' + n, bytes: Buffer.alloc(30e6, 97) }); // 4 x 30 MB = 120 MB, each file allowed alone
  const r = preflight([f(1), f(2), f(3), f(4)]); assert.equal(r.ok, false); assert.match(r.reason, /100 MB/);
  assert.equal(preflight([f(1), f(2), f(3)]).ok, true, '90 MB total is inside the cap');
});
test('the aggregate cap counts the optional inputs too', () => {
  const s = [{ name: 'a', bytes: Buffer.alloc(80e6, 97) }]; assert.equal(preflight(s).ok, true);
  const r = preflight(s, { extras: { feePreview: { name: 'p', bytes: Buffer.alloc(25e6, 97) } } }); assert.equal(r.ok, false); assert.match(r.reason, /across all files together/);
});
test('Fee Preview has its own byte and row caps', () => {
  const s = [{ name: 'a', bytes: Buffer.from('h\n') }];
  assert.equal(preflight(s, { extras: { feePreview: { bytes: Buffer.alloc(31e6, 97) } } }).ok, false);
  const rows = preflight(s, { extras: { feePreview: { bytes: Buffer.alloc(100_010, 10) } } }); assert.equal(rows.ok, false); assert.match(rows.reason, /Fee Preview file has about/);
  assert.equal(preflight(s, { extras: { feePreview: { bytes: Buffer.alloc(99_000, 10) } } }).ok, true);
  assert.equal(preflight(s, { extras: { rulePack: { bytes: Buffer.alloc(2e6, 97) } } }).ok, false);
});

test('above the size proven on a simulated phone (100k rows) the run is allowed but carries an advisory; at or below it does not', () => {
  const f = (n) => [{ name: 'a', bytes: Buffer.alloc(n + 1, 10) }]; // n data lines
  assert.equal(preflight(f(100_000)).advisory, undefined);
  const r = preflight(f(150_000)); assert.equal(r.ok, true); assert.match(r.advisory, /only verified on a desktop/); assert.match(r.advisory, /it may be slow or run out of memory/);
  assert.equal(BUDGET.provenSlowDeviceRows, 100_000);
});
