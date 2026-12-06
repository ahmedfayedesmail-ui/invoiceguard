// Money and claim states per golden case, recorded from the original tarball (a01f98d4). Wording may change on purpose; these figures may not.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cases, figures } from './golden-cases.js';
const rec = JSON.parse(readFileSync(new URL('./golden-figures.json', import.meta.url), 'utf8'));
const prov = JSON.parse(readFileSync(new URL('./golden-figures.provenance.json', import.meta.url), 'utf8'));
test('GF-0 the figures record covers every golden case and holds real money', () => {
  assert.deepEqual(cases().map((c) => c.name).sort(), Object.keys(rec).sort());
  assert.ok(Object.values(rec).filter((x) => x.findings?.some((f) => f.money != null || f.extra != null)).length >= 15);
});
for (const c of cases()) test(`GF figures: ${c.name}`, () => { assert.deepEqual(JSON.parse(JSON.stringify(figures(c))), rec[c.name]); });

// The fixture was regenerated once, for the D7 id form change. That is the one kind of regeneration this fixture must never
// accept silently, so the provenance records a hash over every finding field EXCEPT the id, plus the totals. This test
// recomputes that hash from the fixture: if a future regeneration moves money, the hash stops matching and the run says so
// instead of quietly recording a new number.
const moneyProjection = (r) => JSON.stringify(Object.fromEntries(Object.entries(r).map(([k, v]) => [k, {
  ok: v.ok, n: v.n, totalsByCurrency: v.totalsByCurrency, byCurrency: v.byCurrency,
  findings: (v.findings ?? []).map((f) => ({ rule: f.rule, state: f.state, claimable: f.claimable, money: f.money, extra: f.extra, cur: f.cur })).sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1)),
}])));
test('GF-P the fixture carries provenance, and its money-only hash still matches the fixture', async () => {
  const { createHash } = await import('node:crypto');
  assert.match(String(prov.generatedOnTopOf), /^[0-9a-f]{40}$/, 'no parent commit recorded for the regeneration');
  assert.ok(String(prov.carryingCommit).includes('Regenerate golden-figures.json'), 'the provenance does not say how to find the commit that carries the fixture');
  assert.equal(prov.command, 'node tools/regen-golden-figures.mjs', 'the generating command is not recorded');
  assert.ok(String(prov.reason).includes('only id strings differ'), 'the regeneration does not state what it proved');
  assert.equal(prov.moneyHashBefore, prov.moneyHashAfter, 'money moved during the recorded regeneration: that is not an id change and must be explained before the fixture is trusted');
  const now = createHash('sha256').update(moneyProjection(rec)).digest('hex');
  assert.equal(now, prov.moneyHashAfter, 'the fixture no longer matches its money-only hash: a regeneration moved a money field');
});
