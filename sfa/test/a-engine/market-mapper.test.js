import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { marketCode, STORE_CODES } from '../../src/engine/market.js';
test('A marketCode: known stores, synthetic suffix, unknown and blank answer null, prototype keys never match', () => {
  assert.equal(marketCode('Amazon.com'), 'US'); assert.equal(marketCode('Amazon.co.uk'), 'UK'); assert.equal(marketCode('Amazon.es (SYNTHETIC)'), 'ES');
  assert.equal(marketCode('amazon.de'), 'DE'); assert.equal(marketCode('Amazon.fr'), 'FR'); assert.equal(marketCode('Amazon.it'), 'IT');
  for (const v of ['', null, undefined, '   ', 'Etsy.com', 'Amazon.xx', 'Amazon.constructor', 'Amazon.__proto__', 'US']) assert.equal(marketCode(v), null, String(v));
  assert.equal(marketCode('Amazon.ie'), 'IE'); assert.equal(marketCode('Amazon.com.be'), 'BE'); assert.equal(marketCode('Amazon.eg'), null, 'no repo source names this store, so it is not guessed');
  assert.ok(Object.isFrozen(STORE_CODES));
});
// One mapper only: no other source file carries a store-name table or defines its own marketCode/storeCode.
// PENDING lists the existing duplicates the import swap removes (D edits src/report, the deadlines owner edits derive/windows.js). They are tolerated by name
// and nothing else is: a new second mapper fails the first test. The TODO test stays visible until the list is empty, and the first test also fails
// when a listed file no longer has its own mapper, so the list cannot go stale.
const PENDING = ['src/report/marketplace.js', 'src/engine/derive/windows.js'];
const scan = () => {
  const walk = (d) => readdirSync(d).flatMap((n) => { const p = d + '/' + n; return statSync(p).isDirectory() ? (n === 'packs' ? [] : walk(p)) : p.endsWith('.js') ? [p] : []; });
  const root = new URL('../../src', import.meta.url).pathname; const found = [];
  for (const f of walk(root)) { if (f.endsWith('/engine/market.js') || /eu-data\.js$|fee-calendar-data/.test(f)) continue;
    const s = readFileSync(f, 'utf8');
    if (/['"]amazon\.(com|co\.uk|de|fr|it|es)['"]\s*:/i.test(s) || /'co\.uk'\s*:\s*'UK'/.test(s) || /(function|const|let)\s+(marketCode|storeCode)\b/.test(s)) found.push(f.replace(root, 'src')); }
  return found;
};
test('A no new second marketplace-name mapper appears in src, and the pending list is not stale', () => {
  const found = scan();
  assert.deepEqual(found.filter((f) => !PENDING.includes(f)), []);
  assert.deepEqual(PENDING.filter((f) => !found.includes(f) && statSync(new URL('../../' + f, import.meta.url).pathname, { throwIfNoEntry: false })), [], 'listed file no longer has its own mapper: remove it from PENDING');
});
test('A every marketplace-name mapper is the one in src/engine/market.js', { todo: 'D and the deadlines owner swap their imports to src/engine/market.js' }, () => { assert.deepEqual(scan(), []); });
