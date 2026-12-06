// CR6: hostile client names render inert. Bidi/control characters, markup, and a 5000-char
// name must survive the export as inert text (stripped, escaped or truncated), in both the
// document text and the zip entry names. Contract point 6. RED until the adapter is wired.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildClientReport, allTextOf, entryNames, entryTexts } from './adapter.js';
import { canonicalInput } from './fixture.js';
import { CONTROL_RE } from './helpers.js';

const BIDI_NAME = 'Acme \u202e\u202d\u202c Trading \u2066\u2069 Supplies';
const MARKUP_NAME = '<script>alert(1)</script><img src=x onerror="alert(2)"> [click](javascript:alert(3))';
const LONG_NAME = 'X'.repeat(5000);

const HOSTILE = [
  ['bidi/control characters', BIDI_NAME],
  ['markup injection', MARKUP_NAME],
  ['5000-character name', LONG_NAME],
];

test('CR6 no control or bidi character survives into the document text', async () => {
  for (const [label, name] of HOSTILE) {
    const doc = await buildClientReport(canonicalInput({ clientName: name }));
    assert.ok(!CONTROL_RE.test(allTextOf(doc)), `${label}: a control/bidi character survived into the document`);
  }
});

test('CR6 markup in a client name is inert: no raw script, image or javascript: link survives', async () => {
  const doc = await buildClientReport(canonicalInput({ clientName: MARKUP_NAME }));
  const text = allTextOf(doc);
  assert.ok(!/<script/i.test(text), 'raw <script> markup survived');
  assert.ok(!/<img/i.test(text), 'raw <img> markup survived');
  // Inert = no ACTIVE construction where the entry's format could execute it: an href or tag in
  // HTML, an unescaped markdown link or autolink in markdown/text. The bare word 'javascript:' as
  // plain visible text (angle brackets escaped, markdown brackets backslash-escaped) is inert and
  // allowed; banning the word itself would mangle legitimate text.
  for (const { name, text } of entryTexts(doc)) {
    if (/\.html?$/i.test(name)) {
      assert.ok(!/href\s*=\s*["']?\s*javascript:/i.test(text), name + ': a live javascript: href survived');
    } else {
      assert.ok(!/\]\s*\(\s*javascript:/i.test(text), name + ': a live javascript: markdown link survived');
      assert.ok(!/<javascript:/i.test(text), name + ': a javascript: autolink survived');
    }
  }
});

test('CR6 a 5000-character client name is truncated to a sane length', async () => {
  const doc = await buildClientReport(canonicalInput({ clientName: LONG_NAME }));
  const text = allTextOf(doc);
  assert.ok(!text.includes(LONG_NAME), 'the full 5000-char name survived into the document');
  assert.ok(!text.includes(LONG_NAME.slice(0, 301)), 'more than 300 characters of the hostile name survived');
});

test('CR6 zip entry names stay safe: no controls, no traversal, safe charset, capped length', async () => {
  for (const [label, name] of HOSTILE) {
    const doc = await buildClientReport(canonicalInput({ clientName: name }));
    const names = entryNames(doc);
    if (names == null) continue; // single-file document: nothing to check here
    for (const n of names) {
      assert.ok(!CONTROL_RE.test(n), `${label}: control/bidi character in entry name ${JSON.stringify(n.slice(0, 80))}`);
      assert.ok(!n.includes('..') && !n.startsWith('/') && !/^[A-Za-z]:/.test(n), `${label}: path traversal in entry name ${JSON.stringify(n.slice(0, 80))}`);
      assert.ok(n.length <= 120, `${label}: entry name longer than 120 chars (${n.length})`);
    }
  }
});

test('CR6 a normal client name still appears (hostile handling did not eat the feature)', async () => {
  const doc = await buildClientReport(canonicalInput());
  assert.ok(allTextOf(doc).includes('SYNTHETIC CLIENT'), 'the client name is missing from the document');
});
