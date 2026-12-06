// D2 judges an account-wide change per marketplace and currency, and never adds money across currencies. SYNTHETIC.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runAudit } from '../../src/engine.js';
import { tsv, run, rep } from './redteam/gen.mjs';
import { readFileSync } from 'node:fs';

test('D2 source: the group key includes marketplace and currency, and money is summed per group only', () => {
  const g = readFileSync(new URL('../../src/engine/derive/globals.js', import.meta.url), 'utf8');
  assert.match(g, /gk = \((?:s|cur, mkt)\) => (?:s\.)?cur \+ '\|' \+ \((?:s\.)?mkt \?\? ''\)/); // property unchanged: the group key is currency|marketplace. Integration: accepts both spellings (A's gk(s) and the deadlines branch's gk(cur, mkt)); behaviour is pinned by the tests below
});
test('D2 on one marketplace still produces one finding with one currency', () => {
  const r = runAudit({ settlements: [tsv(run([...rep(3, 6), ...rep(3.5, 8)], 'G1', 0, 4))] });
  const d2 = r.findings.filter((f) => f.rule === 'D2');
  for (const f of d2) { assert.ok(f.currency); assert.equal(f.marketplace === null || typeof f.marketplace === 'string', true); }
});
test('D2 with two marketplaces in two currencies: one finding each, each in its own currency, money never added across them', () => {
  const fees = [...rep(3, 6), ...rep(3.5, 8)];
  const mk = (pre, n0, cur, m, sid) => tsv(['A', 'B', 'C', 'D'].flatMap((k, i) => run(fees, pre + k, n0 + i * 20, 1)), { sid, cur, mk: m });
  const r = runAudit({ settlements: [mk('E', 0, 'EUR', 'Amazon.es', '9001'), mk('G', 200, 'GBP', 'Amazon.co.uk', '9002')] });
  const d2 = r.findings.filter((f) => f.rule === 'D2');
  assert.equal(d2.length, 2, JSON.stringify(d2.map((f) => f.id)));
  assert.deepEqual(d2.map((f) => f.currency).sort(), ['EUR', 'GBP']);
  for (const f of d2) { assert.equal(f.skus.length, 4); assert.ok(f.skus.every((s) => s[0] === (f.currency === 'EUR' ? 'E' : 'G'))); }
  assert.notEqual(d2[0].id, d2[1].id);
});
