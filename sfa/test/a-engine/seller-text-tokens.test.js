import test from 'node:test';
import assert from 'node:assert/strict';
import { plainToken } from '../../src/engine/shared.js';
import { readFileSync, readdirSync } from 'node:fs';
// Engine-composed sentences never embed a seller-supplied value that is not a plain token. Checked on the source: every
// interpolation of sku, fee description, store, marketplace, order id or tier name inside title, text or reason goes through plainToken.
test('A seller text in engine sentences goes through plainToken', () => {
  const dirs = ['rules/', 'derive/'].map((d) => new URL('../../src/engine/' + d, import.meta.url));
  const bad = [];
  for (const dir of dirs) for (const f of readdirSync(dir).filter((x) => x.endsWith('.js'))) {
    const src = readFileSync(new URL(f, dir), 'utf8');
    for (const [i, line] of src.split('\n').entries()) {
      if (!/(title|text|reason): `/.test(line)) continue;
      for (const m of line.matchAll(/(title|text|reason): `((?:[^`\\]|\\.)*)`/g)) {
        for (const e of m[2].matchAll(/\$\{([^}]*)\}/g)) if (/\b(sku|desc|store|mkt|orderId|\.name)\b/.test(e[1]) && !/plainToken|sayD|sayA/.test(e[1])) bad.push(`${f}:${i + 1} ${e[1]}`);
      }
    }
  }
  assert.deepEqual(bad, []);
  assert.equal(plainToken('SKU-1', 'x'), 'SKU-1'); assert.equal(plainToken('a b', 'x'), 'x');
});
