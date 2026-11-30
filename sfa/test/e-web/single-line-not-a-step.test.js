// QA: a single outlier fee line (one line at 56% above the rest) flags no rule. That is by design, and the audit has to say so
// where it explains what it did not check, not leave the reader to guess. D1 is a per-unit step: it needs an earlier level to
// compare against, so one line is never a step, however far it sits from the rest.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SINGLE_LINE_NOT_A_STEP } from '../../src/report/blindspots.js';

test('the statement says why a single line is not checked as a step', () => {
  assert.match(SINGLE_LINE_NOT_A_STEP, /single fee line is never a step/i);
  assert.match(SINGLE_LINE_NOT_A_STEP, /earlier level to compare with/i);
  assert.doesNotMatch(SINGLE_LINE_NOT_A_STEP, /error|fraud|overcharge|claim/i, 'no verdict and no claim word in a scope statement');
});

test('the page prints it in the text that says what the audit did not check', () => {
  const page = readFileSync(new URL('../../web/ui/claim.js', import.meta.url), 'utf8');
  const line = page.split('\n').find((l) => l.includes('Not checked: whether the fees match'));
  assert.ok(line, 'the clean-scope paragraph must still exist');
  assert.match(line, /SINGLE_LINE_NOT_A_STEP/, 'the statement must be printed there, from the one constant');
});
