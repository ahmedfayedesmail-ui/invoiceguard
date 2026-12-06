// The file-identity digest is a real SHA-256 over the text as UTF-8, whatever the chunking.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { sha256Init, sha256Add, sha256Hex, sha256Text } from '../../src/ingest/sha256.js';
const ref = (t) => createHash('sha256').update(t, 'utf8').digest('hex');
const cases = ['', 'abc', 'a'.repeat(55), 'a'.repeat(56), 'a'.repeat(63), 'a'.repeat(64), 'a'.repeat(65), 'a'.repeat(1000), 'caf\u00e9 \u20ac \u{1F600} ok', 'line1\r\nline2\n'.repeat(500)];
test('SH-1 matches node:crypto on edge lengths and non-ASCII text', () => { for (const c of cases) assert.equal(sha256Text(c), ref(c)); });
test('SH-2 does not depend on where the text is cut, even inside an emoji', () => {
  const t = 'x\u{1F600}y'.repeat(200); const want = ref(t);
  for (const n of [1, 2, 3, 7, 64, 101]) { const s = sha256Init(); for (let i = 0; i < t.length; i += n) sha256Add(s, t.slice(i, i + n)); assert.equal(sha256Hex(s), want); }
});
test('SH-3 reading the digest twice gives the same answer and keeps the state usable', () => {
  const s = sha256Init(); sha256Add(s, 'abc'); const a = sha256Hex(s); assert.equal(sha256Hex(s), a); sha256Add(s, 'def'); assert.equal(sha256Hex(s), ref('abcdef'));
});
test('SH-4 two texts of the same length have different digests', () => assert.notEqual(sha256Text('same size A'), sha256Text('same size B')));
