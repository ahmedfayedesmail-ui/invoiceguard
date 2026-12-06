// F1 (report contract, section F1): the engine id must not reach a client surface (src/engine/identity.js:8-9, src/report/reference.js:5-6,
// docs/PRODUCT-COMPLETION-MAP.md section 3.2). Scans report.md and findings.csv of every golden case for the engine-id grammar.
// Expected to FAIL today: report-md.js:118 and findings-csv.js:140 print idToken(x.id), which passes a plain engine id through unchanged.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cases } from '../integration/golden-cases.js';
import { runAudit } from '../../src/engine.js';
import { findingsCsv, reportMarkdown } from '../../src/export.js';
const ID = /\bD[1-9]:[A-Za-z0-9][^\s"',;)]*/g;
test('F1: no engine id in report.md or findings.csv, any golden case', () => {
  let scanned = 0; const leaks = [];
  for (const c of cases()) {
    const r = runAudit(c.input); if (!r.ok) continue;
    scanned++;
    for (const [k, v] of [['md', reportMarkdown(r)], ['csv', findingsCsv(r)]]) for (const m of v.match(ID) ?? []) leaks.push(`${c.name} ${k} ${m.slice(0, 70)}`);
  }
  assert.ok(scanned >= 20, 'scanned ' + scanned);
  assert.deepEqual(leaks, []);
});
