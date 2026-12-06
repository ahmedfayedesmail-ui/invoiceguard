// Every refusal the settlement validator can receive needs its own next step. A code with no line in the map falls to the generic
// "download the report again" sentence, which tells the person nothing about the file in front of them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { SETTLEMENT_NEXT_STEP, validateSettlement } from '../../web/ui/validate.js';

// The codes parseSettlement can return to validateSettlement. It passes no decode report, so ENCODING_JAPANESE is not reachable here.
const REACHABLE = ['EMPTY', 'TOO_LARGE', 'ENCODING', 'OLD_FORMAT_XML', 'OLD_FORMAT_V1', 'NOT_TSV', 'MISSING_COLUMNS', 'DUPLICATE_COLUMN', 'BLANK_HEADER', 'MISSING_CONTEXT_COLUMNS', 'TOO_MANY_ROWS', 'MEMORY_ESTIMATE_TOO_HIGH', 'NO_ROWS'];

test('every settlement refusal code has its own next step', () => {
  for (const code of REACHABLE) {
    assert.equal(typeof SETTLEMENT_NEXT_STEP[code], 'string', `no next step for ${code}`);
    assert.ok(SETTLEMENT_NEXT_STEP[code].length > 20, `the next step for ${code} is too thin to act on`);
  }
});

// This reads the source with a regex, so it sees a literal `error: 'CODE'`. A code emitted through a helper or a variable would slip past it.
// Settlement refusals are all literals today; if one ever moves behind a helper, check it here by hand.
test('the reachable list is what settlement.js actually emits, so a new code cannot slip past', async () => {
  const src = await readFile(new URL('../../src/ingest/settlement.js', import.meta.url), 'utf8');
  const emitted = new Set([...src.matchAll(/error: '([A-Z0-9_]+)'/g)].map((m) => m[1]));
  emitted.delete('ENCODING_JAPANESE'); // only when the caller passes a decode report, which validateSettlement does not
  assert.deepEqual([...emitted].sort(), [...REACHABLE].sort(), 'a refusal code changed: update REACHABLE and SETTLEMENT_NEXT_STEP together');
});

test('a repeated column and an empty header label reach the user with their own next step', () => {
  const dup = validateSettlement('settlement-id\tamount-type\tamount-description\tamount\tamount\nS\ta\tb\t1\t2\n');
  assert.equal(dup.ok, false); assert.equal(dup.why.includes('repeats the column'), true); assert.match(dup.next, /If you edited the file/);
  const blank = validateSettlement('settlement-id\t\tamount-description\tamount\nS\ta\tb\t1\n');
  assert.equal(blank.ok, false); assert.equal(blank.why.includes('empty column label'), true); assert.match(blank.next, /header row/);
});
