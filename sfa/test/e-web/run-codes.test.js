// Every run code the runtime can produce has a defined page state. A code added later fails here until the page handles it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { RUN_STATES, stateForCode, UNKNOWN_RUN_STATE } from '../../web/ui/run-states.js';
const RT = fileURLToPath(new URL('../../src/runtime/', import.meta.url));
const found = new Set();
for (const f of readdirSync(RT).filter((x) => x.endsWith('.js'))) {
  const t = readFileSync(RT + f, 'utf8');
  for (const m of t.matchAll(/\bcode: *'([A-Z][A-Z_]+)'/g)) found.add(m[1]);
  for (const m of t.matchAll(/refuse\('([A-Z][A-Z_]+)'/g)) found.add(m[1]);
  for (const m of t.matchAll(/\?\? '([A-Z][A-Z_]+)'/g)) found.add(m[1]);
}
// codes that are page-internal diagnostics of the decoder, not run results
const NOT_RUN_CODES = new Set(['WORKER_URL_REFUSED']);
test('run codes: the scan finds the known codes', () => { for (const c of ['CANCELLED', 'OVER_BUDGET', 'TOO_LARGE', 'FAILED', 'WORKER_FAILED']) assert.ok(found.has(c), c + ' not found by the scan'); });
test('run codes: every code has a defined state with a title, and none is silent', () => {
  for (const c of found) { if (NOT_RUN_CODES.has(c)) continue; assert.ok(RUN_STATES[c], `run code ${c} has no page state in web/ui/run-states.js`); assert.ok(RUN_STATES[c].title && RUN_STATES[c].cls); }
  assert.equal(stateForCode('SOMETHING_NEW'), UNKNOWN_RUN_STATE); assert.match(UNKNOWN_RUN_STATE.note, /Nothing was checked/);
});
