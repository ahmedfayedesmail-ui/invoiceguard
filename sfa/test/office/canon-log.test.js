import test from 'node:test';
import assert from 'node:assert/strict';
import { canonical, hashText, GENESIS } from '../../src/office/canon.js';
import { appendLog, verifyChain, toJsonl, parseJsonl } from '../../src/office/log.js';
import { NOW } from './helpers.js';

test('canonical JSON is key-order independent and refuses values that cannot round-trip', () => {
  assert.equal(canonical({ b: 1, a: [2, { d: 1, c: 2 }] }), canonical({ a: [2, { c: 2, d: 1 }], b: 1 }));
  assert.throws(() => canonical({ a: undefined }), /undefined/);
  assert.throws(() => canonical({ a: NaN }), /finite/);
  assert.throws(() => canonical({ a: () => 1 }), /unsupported/);
  const c = {}; c.c = c; assert.throws(() => canonical(c), /cycle/);
});
test('hashText is SHA-256 hex (known vector)', () => {
  assert.equal(hashText('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  assert.equal(GENESIS, '0'.repeat(64));
});
function build(k = 5) {
  let log = [];
  for (let i = 0; i < k; i++) log = appendLog(log, { at: NOW(i), actor: 'J. Perez', event: 'decision', clientId: 'c1', findingKey: 'k' + i, ruleVersion: 'rv1', detail: { i } });
  return log;
}
test('chain: seq is 0..n-1, each entry links to the previous hash, verify passes', () => {
  const log = build(); assert.deepEqual(log.map((e) => e.seq), [0, 1, 2, 3, 4]);
  assert.equal(log[0].prevHash, GENESIS); assert.equal(log[3].prevHash, log[2].hash);
  assert.deepEqual(verifyChain(log), { ok: true, length: 5 });
});
test('appendLog is pure: the input array and its entries are not changed', () => {
  const log = Object.freeze(build(2).map((e) => Object.freeze(e))); const next = appendLog(log, { at: NOW(9), actor: 'a', event: 'run', ruleVersion: 'rv1', detail: {} });
  assert.equal(log.length, 2); assert.equal(next.length, 3);
});
test('chain: editing, deleting, reordering or inserting an entry names the first broken seq', () => {
  const base = build();
  const edit = structuredClone(base); edit[2].detail.i = 99; assert.equal(verifyChain(edit).brokenAt, 2);
  const del = structuredClone(base); del.splice(1, 1); assert.equal(verifyChain(del).brokenAt, 1);
  const swap = structuredClone(base); [swap[1], swap[2]] = [swap[2], swap[1]]; assert.equal(verifyChain(swap).brokenAt, 1);
  const trunc = structuredClone(base).slice(0, 3); assert.equal(verifyChain(trunc).ok, true, 'a clean truncation at the tail is not detectable by the chain alone; the store cross-check catches it');
  const rehash = structuredClone(base); rehash[4].actor = 'x'; assert.equal(verifyChain(rehash).brokenAt, 4);
});
test('chain: a rewrite of the whole chain verifies (documented limit: tamper-evident against accidents, not tamper-proof)', () => {
  const a = build(3); let b = []; for (const e of a) { const { seq, prevHash, hash, ...rest } = e; b = appendLog(b, { ...rest, actor: 'someone else' }); }
  assert.equal(verifyChain(b).ok, true);
});
test('log entries accept only known events and refuse unknown fields', () => {
  assert.throws(() => appendLog([], { at: NOW(), actor: 'a', event: 'nonsense', ruleVersion: 'r', detail: {} }), /event/);
  assert.throws(() => appendLog([], { at: NOW(), actor: 'a', event: 'run', ruleVersion: 'r', detail: {}, claimState: 'claimable' }), /unknown field/);
  assert.throws(() => appendLog([], { at: NOW(), actor: '', event: 'run', ruleVersion: 'r', detail: {} }), /actor/);
});
test('JSONL round trip, and a bad line is refused with its line number', () => {
  const log = build(3); assert.deepEqual(parseJsonl(toJsonl(log)), log);
  const bad = toJsonl(log).split('\n'); bad[1] = '{not json'; assert.throws(() => parseJsonl(bad.join('\n')), /line 2/);
  assert.deepEqual(parseJsonl(''), []);
});
