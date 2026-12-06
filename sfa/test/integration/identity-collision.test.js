// The identity has one definition, and two different findings never share an id.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { identity, identityId } from '../../src/engine/identity.js';
import { observed } from '../../tools/lib/observed.mjs';

const RULES = ['D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'D8', 'D9', 'D10'];

// The fields each rule groups by, as the rule files pass them. One entry per rule: a different value in any
// position is a different finding.
const SAMPLE = {
  D1: ['SKU-1', 'fee step', 'EUR', 'amazon.es', '2026-09-01'],
  D2: ['*', '2026-09-01', 'gkey1'],
  D3: ['SKU-1'],
  D4: ['SKU-1', '2026-09-02'],
  D5: ['SKU-1', '2026-09-03'],
  D6: ['SKU-1', '2026-09-04', 'EUR', 'amazon.es'],
  D7: ['Fuel', 'ItemFees', 'EUR', 'no_sku', '2026-09-05'],
  D8: ['ORDER-1', 'ITEM-1', 'fee', '2026-09-06', '1234'],
  D9: ['SKU-1'],
  D10: ['ORDER-1|ITEM-1', '2026-09-07'],
};

test('every rule in the table has a sample, and every sample is ten rules', () => {
  assert.equal(observed(RULES.length, 'rules in the identity table'), 10);
  for (const r of RULES) assert.ok(SAMPLE[r], `no sample for ${r}`);
});

test('per rule: a different value in any position gives a different id', () => {
  let checked = 0;
  for (const r of RULES) {
    const base = SAMPLE[r];
    const baseId = identityId(r, base);
    for (let i = 0; i < base.length; i++) {
      const other = base.slice(); other[i] = other[i] + 'X';
      assert.notEqual(identityId(r, other), baseId, `${r}: position ${i} does not distinguish`);
      checked++;
    }
    // an extra part is a different finding too
    assert.notEqual(identityId(r, [...base, 'extra']), baseId, `${r}: an extra part does not distinguish`);
    checked++;
  }
  assert.equal(observed(checked, 'distinctness checks'), checked);
});

test('cross rule: the same parts under two rules never share an id', () => {
  const parts = ['A', 'B', 'C'];
  const ids = RULES.map((r) => identityId(r, parts));
  assert.equal(observed(ids.length, 'ids compared across rules'), 10);
  assert.equal(new Set(ids).size, ids.length, 'two rules produced the same id from the same parts');
});

test('the value is structured, and the canonical string is built only here', () => {
  const v = identity('D7', ['Fuel', 'ItemFees', null, undefined, '2026-09-05']);
  assert.deepEqual(v.parts, ['Fuel', 'ItemFees', '', '', '2026-09-05']);
  assert.equal(v.canonical, 'D7:Fuel:ItemFees:::2026-09-05');
  assert.ok(Object.isFrozen(v));
});

test('no rule file formats an id of its own', () => {
  const dir = new URL('../../src/engine/rules/', import.meta.url);
  const files = readdirSync(dir).filter((f) => f.endsWith('.js'));
  assert.ok(files.length > 0);
  let scanned = 0; const offenders = [];
  for (const f of files) {
    const src = readFileSync(new URL(f, dir), 'utf8');
    scanned++;
    if (/id:\s*`D\d/.test(src)) offenders.push(f);
  }
  assert.equal(observed(scanned, 'rule files scanned for a hand-built id'), files.length);
  assert.deepEqual(offenders, [], 'these rule files still build an id themselves');
});

// The formatter escapes ':' and '%' inside every part, so no two different field sets can produce one id, and
// no part can contain a raw colon. A seller SKU with a colon in it is the client's data: it is escaped, never
// refused, and never allowed to change how the parts split.
test('a part containing a colon or a percent sign is escaped, never refused, never ambiguous', () => {
  assert.notEqual(identityId('D7', ['a:b', 'c']), identityId('D7', ['a', 'b:c']));
  assert.notEqual(identityId('D7', ['100%', 'c']), identityId('D7', ['100', '%', 'c']));
  const v = identity('D1', ['SKU:1', 'fee%step', 'EUR', 'amazon.es', '2026-09-01']);
  assert.equal(v.parts[0], 'SKU:1', 'the structured value keeps the client\'s own text');
  assert.equal(v.canonical, 'D1:SKU%3A1:fee%25step:EUR:amazon.es:2026-09-01');
  assert.ok(!/[^%]%[^23]/.test(v.canonical.split(':').slice(1).join(':')), 'a raw percent sign survived');
});

test('every rule: an escaped part still separates from its neighbour', () => {
  let checked = 0;
  for (const r of RULES) {
    assert.notEqual(identityId(r, ['a:b', 'c']), identityId(r, ['a', 'b:c']), r);
    checked++;
  }
  assert.equal(observed(checked, 'rules checked for colon ambiguity'), 10);
});
