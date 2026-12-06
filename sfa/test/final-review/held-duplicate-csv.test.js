// Round 2, claims audit B: a figure held because the lines may be repeats must not print a bare amount in findings.csv.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runAudit } from '../../src/engine.js';
import { findingsCsv } from '../../src/report/findings-csv.js';
import { tsv, run, rep } from '../a-engine/redteam/gen.mjs';
const base = () => run(rep(6.2, 5), 'S1', 0, 1);
for (const [name, extra] of [['near-duplicate', run(rep(9, 5), 'S1', 100, 11)], ['identical', run(rep(9, 5), 'S1', 100, 10)]]) test(`${name} hold: money cells are empty in findings.csv`, () => {
  const r = runAudit({ settlements: [tsv([...base(), ...run(rep(9, 5), 'S1', 100, 10), ...extra])] });
  const f = r.findings.find((x) => x.rule === 'D1');
  assert.ok((f.holds ?? []).some((h) => h.dupLines || h.nearDupLines));
  const csv = findingsCsv(r, {});
  const [head, ...rows] = csv.trim().split('\n'); const cols = head.split(',');
  const row = rows.find((l) => l.split(',')[cols.indexOf('rule')] === 'D1') ?? rows[0];
  assert.ok(!/(^|,)28\.00(,|$)|(^|,)2800(,|$)/.test(row), row.slice(0, 300));
});
