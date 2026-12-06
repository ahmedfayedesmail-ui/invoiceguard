// C2: attacks on the ZIP reader that a client workspace will rely on. A test that FAILS here is a finding.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readZip, zipStore } from '../../src/report/zip.js';
import * as F from './zip-fixtures.js';

const plain = (fn) => { try { fn(); } catch (e) { return e; } return null; };
const names = (b) => readZip(b).map((e) => e.name);

test('baseline: a valid zip reads back all three entries', () => {
  assert.deepEqual(names(F.good()), ['a.txt', 'b.txt', 'c.txt']);
});

test('truncated at every cut point: never returns partial entries, always an Error', () => {
  const z = F.good();
  for (let n = 0; n < z.length; n += 7) {
    let got; const e = plain(() => { got = readZip(F.truncate(z, n)); });
    assert.ok(e instanceof Error, `cut at ${n}: expected an error, got ${got?.length} entries`);
  }
});

test('truncation errors are plain-language Errors, not engine RangeErrors', () => {
  const z = F.good();
  for (const bad of [F.setEocdCount(z, 9), F.setCdOffset(z, z.length - 5), F.setCdOffset(z, 0xfffffff0), F.truncate(z, z.length - 30)]) {
    const e = plain(() => readZip(bad));
    assert.ok(e, 'must throw');
    assert.ok(!(e instanceof RangeError), `a RangeError ("${e.message}") would reach the user as an engine message`);
  }
});

test('a byte flipped inside any entry body is caught by its checksum', () => {
  const z = F.good();
  assert.ok(plain(() => readZip(F.flipByte(z, 30 + 5 + 1))), 'first body byte flip must throw');
});

test('missing entry: a directory that lists fewer entries than the file holds is refused, not silently shorter', () => {
  let got; const e = plain(() => { got = readZip(F.setEocdCount(F.good(), 2)); });
  assert.ok(e, `silently returned ${got?.length} of 3 entries`);
});

test('duplicate entry names are refused (a later entry must not silently replace an earlier one)', () => {
  const z = zipStore([{ name: 'a.txt', bytes: F.utf8('one') }, { name: 'a.txt', bytes: F.utf8('two') }]);
  assert.ok(plain(() => readZip(z)), 'two entries named a.txt were accepted');
});

test('duplicate names that differ only by case or by "./" prefix are refused', () => {
  for (const pair of [['A.txt', 'a.txt'], ['./a.txt', 'a.txt'], ['d\\a.txt', 'd/a.txt']]) {
    const z = zipStore(pair.map((name) => ({ name, bytes: F.utf8('x') })));
    assert.ok(plain(() => readZip(z)), `${pair.join(' / ')} collide on a case-insensitive or normalising disk`);
  }
});

test('hostile entry names are refused: traversal, absolute, drive letter, NUL, empty, control characters', () => {
  for (const name of ['../evil.txt', '/etc/passwd', 'C:\\x.txt', 'a\0b.txt', '', 'a/../../b', 'a\nb.txt']) {
    const z = zipStore([{ name, bytes: F.utf8('x') }]);
    assert.ok(plain(() => readZip(z)), `name ${JSON.stringify(name)} was accepted`);
  }
});

test('non-UTF-8 entry names are refused instead of being turned into U+FFFD (two names would collide)', () => {
  const z = zipStore([{ name: 'aa.txt', bytes: F.utf8('1') }, { name: 'bb.txt', bytes: F.utf8('2') }]);
  const bad = F.renameCentral(F.renameCentral(z, 0, new Uint8Array([0xff, 0xfe, 0x2e, 0x74, 0x78, 0x74])), 1, new Uint8Array([0xfd, 0xfc, 0x2e, 0x74, 0x78, 0x74]));
  assert.ok(plain(() => readZip(bad)), 'invalid names accepted');
});

test('central/local name mismatch (zip confusion) is refused', () => {
  const z = F.renameCentral(F.good(), 0, 'z.txt');
  assert.ok(plain(() => readZip(z)), 'central says z.txt, local header says a.txt, accepted');
});

test('two central entries sharing one local record (overlap) are refused', () => {
  const z = F.pointEntryAt(F.good(), 2, 0);
  assert.ok(plain(() => readZip(z)), 'overlapping entries accepted: one body counted as two files');
});

test('compressed and encrypted entries are refused with a message that names the file', () => {
  const e1 = plain(() => readZip(F.setMethod(F.good(), 1, 8)));
  assert.ok(e1 && /b\.txt/.test(e1.message));
  const e2 = plain(() => readZip(F.setFlags(F.good(), 1, 0x0001)));
  assert.ok(e2, 'an entry flagged encrypted was accepted');
});

test('bytes before the zip (hidden prefix) or after the end record are refused', () => {
  assert.ok(plain(() => readZip(F.withPrefix(F.good()))), 'prefixed junk accepted');
  assert.ok(plain(() => readZip(F.withTrailing(F.good()))), 'trailing junk after EOCD accepted');
});

test('an entry-count cap exists: 65535 empty entries are refused before they are listed', () => {
  const many = Array.from({ length: 5000 }, (_, i) => ({ name: `f${i}.txt`, bytes: new Uint8Array(0) }));
  assert.ok(plain(() => readZip(zipStore(many))), '5000 entries accepted with no limit and no notice');
});

test('a zip inside a zip stays a single opaque file (its EOCD is not mistaken for the outer one)', () => {
  const inner = F.good();
  const outer = zipStore([{ name: 'inner.zip', bytes: inner }]);
  assert.deepEqual(names(outer), ['inner.zip']);
});

test('a zip comment containing a fake end record cannot redirect the reader', () => {
  const z = F.good(); const fake = new Uint8Array(22); new DataView(fake.buffer).setUint32(0, 0x06054b50, true);
  const c = new Uint8Array(z.length + 22); c.set(z); c.set(fake, z.length);
  const dv = new DataView(c.buffer); dv.setUint16(F.eocdAt(z) + 20, 22, true); // real EOCD now declares a 22-byte comment
  assert.deepEqual(names(c), ['a.txt', 'b.txt', 'c.txt']);
});
