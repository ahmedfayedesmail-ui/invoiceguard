// The finding reference: "finding N", a position in this report (owner-approved format, 5 December). Unit level only; the round trip through
// the four exports is tested against the real exporters in reference-roundtrip.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { referenceOf, referencesOf, positionOf, resolveReference, referencesText, REFERENCE_NOTE } from '../../src/report/reference.js';

test('REF-1 a reference is "finding N" for a whole position, and nothing at all for anything else', () => {
  assert.equal(referenceOf(1), 'finding 1');
  assert.equal(referenceOf(12), 'finding 12');
  for (const bad of [0, -1, 1.5, '1', null, undefined, NaN, Infinity]) assert.equal(referenceOf(bad), '', `a reference was made from ${String(bad)}`);
  assert.deepEqual(referencesOf([{}, {}, {}]), ['finding 1', 'finding 2', 'finding 3']);
  assert.deepEqual(referencesOf(null), []);
});

test('REF-2 a reference reads back to its position, and only in the exact form it is written', () => {
  assert.equal(positionOf('finding 1'), 1);
  assert.equal(positionOf('finding 12'), 12);
  for (const bad of ['finding 0', 'finding 01', 'Finding 1', 'finding 1 ', ' 1', '1', 'finding', 'finding -1', 'finding 1.0', '']) assert.equal(positionOf(bad), null, `${JSON.stringify(bad)} was read as a reference`);
  const findings = [{ id: 'a' }, { id: 'b' }];
  assert.equal(resolveReference(findings, 'finding 2'), findings[1]);
  assert.equal(resolveReference(findings, 'finding 3'), null, 'a reference past the end resolves to nothing, never to the last finding');
  assert.equal(resolveReference(findings, 'b'), null, 'an internal id is not a reference');
});

test('REF-3 references in prose: singular at 1, plural at 2, nothing at 0, never "finding 0"', () => {
  assert.equal(referencesText([]), '');
  assert.equal(referencesText([0]), '');
  assert.equal(referencesText([1]), 'finding 1');
  assert.equal(referencesText([1, 2]), 'findings 1 and 2');
  assert.equal(referencesText([1, 2, 3]), 'findings 1, 2 and 3');
  assert.ok(!/finding 0/.test(referencesText([1, 2]) + referencesText([])));
});

test('REF-4 the note says a reference is a position, not an identity, and carries no internal word', () => {
  assert.match(REFERENCE_NOTE, /position in this report, not an identity/);
  assert.match(REFERENCE_NOTE, /adding or removing a finding can change/);
  for (const w of ['id', 'rule', 'key', 'field', 'money', 'claimState', 'needs_review']) assert.ok(!new RegExp(`\\b${w}\\b`, 'i').test(REFERENCE_NOTE), `the note carries the internal word ${w}`);
});
