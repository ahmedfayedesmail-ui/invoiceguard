// B5 packages: excerpt-grade sources and re-drop verification. Synthetic data only (gen/generate.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture, GEN_AT } from '../d-report/d-helpers.js';
import { buildBundle, sha256Hex, SourceBook } from '../../src/report/index.js';
import { makeExcerpt, excerptBook, verifyRedrop, validateExcerpt, ExcerptError } from '../../src/package/excerpt.js';

const { report, sources, book } = fixture();
const utf8 = (s) => new TextEncoder().encode(s);
const ex = await makeExcerpt(report, book, { generatedAt: GEN_AT });

test('an excerpt keeps hashes, sizes and line counts of the whole files and far fewer lines than the files have', async () => {
  assert.equal(ex.files.length, sources.length);
  for (let i = 0; i < sources.length; i++) {
    assert.equal(ex.files[i].sha256, await sha256Hex(utf8(sources[i].text)));
    assert.equal(ex.files[i].lineCount, sources[i].text.split(/\r\n|\n|\r/).length);
    assert.equal(ex.files[i].lines['1'], sources[i].text.split('\n')[0], 'header line kept');
  }
  const kept = ex.files[0].lines; assert.ok(Object.keys(kept).length < ex.files[0].lineCount / 4);
  for (const [n, t] of Object.entries(kept)) assert.equal(t, sources[0].text.split(/\r\n|\n|\r/)[n - 1], `line ${n} is verbatim`);
});

test('a bundle built from the excerpt is byte-identical to the one built from the whole files (every file and the manifest)', async () => {
  const full = await buildBundle(report, { generatedAt: GEN_AT, sources });
  const part = await buildBundle(report, { generatedAt: GEN_AT, book: excerptBook(ex), excerptReproduction: ex.reproduction });
  assert.deepEqual(part.files.map((f) => [f.name, f.sha256]), full.files.map((f) => [f.name, f.sha256]));
  assert.equal(part.manifest, full.manifest);
});

test('an excerpt book never uses a reproduction it was not given: no record means the build is refused', async () => {
  await assert.rejects(() => buildBundle(report, { generatedAt: GEN_AT, book: excerptBook(ex) }), /excerpt has no reproduction record|not built/);
});

test('a whole-file book ignores any supplied reproduction record (it is recomputed)', async () => {
  const lie = Object.fromEntries(Object.keys(ex.reproduction).map((k) => [k, { status: 'exact', declared: 1, recomputed: 1, note: 'lie' }]));
  const a = await buildBundle(report, { generatedAt: GEN_AT, sources });
  const b = await buildBundle(report, { generatedAt: GEN_AT, sources, excerptReproduction: lie });
  assert.equal(a.manifest, b.manifest);
});

test('re-drop: the same files, in any order and under any name, give a whole-file book', async () => {
  const dropped = sources.map((s, i) => ({ fileName: `renamed-${i}.bin`, text: s.text })).reverse();
  const r = await verifyRedrop(ex, dropped);
  assert.equal(r.ok, true, JSON.stringify(r.issues));
  assert.ok(r.book.entries.every((e) => !e.excerpt));
  const full = await buildBundle(report, { generatedAt: GEN_AT, sources });
  const again = await buildBundle(report, { generatedAt: GEN_AT, book: r.book });
  assert.equal(again.manifest, full.manifest);
});

test('re-drop refuses a file changed by one character, and names which file', async () => {
  const dropped = sources.map((s) => ({ text: s.text }));
  dropped[0] = { text: dropped[0].text.replace('SYN-SKU-002', 'SYN-SKU-0O2') };
  const r = await verifyRedrop(ex, dropped);
  assert.equal(r.ok, false); assert.equal(r.book, null);
  assert.ok(r.issues.some((i) => i.code === 'FILE_MISSING_OR_CHANGED' && i.source === 'settlement'));
  assert.ok(r.issues.some((i) => i.code === 'FILE_NOT_IN_EXCERPT'));
});

test('re-drop refuses a re-saved file (line endings changed) even though it reads the same', async () => {
  const dropped = sources.map((s) => ({ text: s.text }));
  dropped[0] = { text: dropped[0].text.replace(/\n/g, '\r\n') };
  assert.equal((await verifyRedrop(ex, dropped)).ok, false);
});

test('re-drop refuses a missing file, and an extra file is refused too, never silently used', async () => {
  const missing = await verifyRedrop(ex, [{ text: sources[0].text }]);
  assert.equal(missing.ok, false);
  const extra = await verifyRedrop(ex, [...sources.map((s) => ({ text: s.text })), { text: 'something else' }]);
  assert.equal(extra.ok, false); assert.ok(extra.issues.some((i) => i.code === 'FILE_NOT_IN_EXCERPT'));
});

test('re-drop never matches the same dropped file twice', async () => {
  const two = JSON.parse(JSON.stringify(ex)); two.files = [two.files[0], { ...two.files[0], index: 1 }];
  const r = await verifyRedrop(two, [{ text: sources[0].text }]);
  assert.equal(r.ok, false);
});

test('a stored line edited inside the excerpt is caught on re-drop (hash matches, line differs)', async () => {
  const bad = JSON.parse(JSON.stringify(ex)); const k = Object.keys(bad.files[0].lines)[3]; bad.files[0].lines[k] += 'x';
  const r = await verifyRedrop(bad, sources.map((s) => ({ text: s.text })));
  assert.equal(r.ok, false); assert.ok(r.issues.some((i) => i.code === 'STORED_LINE_DIFFERS'));
});

test('validateExcerpt refuses malformed excerpts, including line keys outside the file', () => {
  const clone = () => JSON.parse(JSON.stringify(ex));
  assert.throws(() => validateExcerpt(null), ExcerptError);
  assert.throws(() => validateExcerpt({ ...clone(), format: 'x' }), ExcerptError);
  const a = clone(); a.files[0].lines['999999'] = 'x'; assert.throws(() => validateExcerpt(a), ExcerptError);
  const b = clone(); b.files[0].sha256 = 'zz'; assert.throws(() => validateExcerpt(b), ExcerptError);
  const c = clone(); c.files[0].lines['__proto__x'] = 'x'; assert.throws(() => validateExcerpt(c), ExcerptError);
});

test('an excerpt is refused when the whole files do not pass the export checks, and cannot be made from an excerpt', async () => {
  await assert.rejects(() => makeExcerpt(report, new SourceBook([{ text: 'a\tb\n1\t2' }]), { generatedAt: GEN_AT }), ExcerptError);
  await assert.rejects(() => makeExcerpt(report, excerptBook(ex), { generatedAt: GEN_AT }), /excerpt/);
  await assert.rejects(() => makeExcerpt(report, book, {}), ExcerptError);
});
