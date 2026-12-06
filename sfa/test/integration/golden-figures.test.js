// Money and claim states per golden case, recorded from the original tarball (a01f98d4). Wording may change on purpose; these figures may not.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cases, figures } from './golden-cases.js';
const rec = JSON.parse(readFileSync(new URL('./golden-figures.json', import.meta.url), 'utf8'));
test('GF-0 the figures record covers every golden case and holds real money', () => {
  assert.deepEqual(cases().map((c) => c.name).sort(), Object.keys(rec).sort());
  assert.ok(Object.values(rec).filter((x) => x.findings?.some((f) => f.money != null || f.extra != null)).length >= 15);
});
for (const c of cases()) test(`GF figures: ${c.name}`, () => { assert.deepEqual(JSON.parse(JSON.stringify(figures(c))), rec[c.name]); });
