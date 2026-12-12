// Golden master: the full AuditReport, findings CSV, markdown and evidence packs must stay byte-identical through refactors.
// A mismatch is a behavior change. Fix the code, or (reviewed, on purpose) regenerate with `node tools/golden.mjs`.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cases, digest } from './golden-cases.js';
const golden = JSON.parse(readFileSync(new URL('./golden.json', import.meta.url), 'utf8'));
test('golden master covers every case', () => { assert.deepEqual(cases().map((c) => c.name).sort(), Object.keys(golden).sort()); });
for (const c of cases()) test(`golden: ${c.name}`, () => { assert.deepEqual(digest(c), golden[c.name]); });
test('golden set exercises findings and holds', () => { const n = Object.values(golden); assert.ok(n.length >= 20); assert.ok(n.filter((x) => x.findings > 0).length >= 10); });
