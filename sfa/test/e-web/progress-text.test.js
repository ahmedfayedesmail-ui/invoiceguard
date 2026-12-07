import test from 'node:test';
import assert from 'node:assert/strict';
import { progressText } from '../../web/ui/progress.js';
test('progress text: rule x of y only when both numbers are present, never a percentage', () => {
  assert.equal(progressText({ stage: 'rules', rule: 'D3', rulesDone: 2, rulesTotal: 9 }, 'fb'), 'rule 2 of 9 (D3)');
  assert.equal(progressText({ stage: 'rules', rulesDone: 2 }, 'fb'), 'fb');
  assert.equal(progressText({ stage: 'rules', rulesTotal: 9 }, 'fb'), 'fb');
  assert.equal(progressText({ stage: 'parse' }, 'fb'), 'fb');
  assert.equal(progressText({ rulesDone: 'x', rulesTotal: 9 }, 'fb'), 'fb');
  assert.equal(progressText({ rulesDone: 10, rulesTotal: 9 }, 'fb'), 'fb');
  assert.equal(progressText({ rulesDone: 1, rulesTotal: 9, rule: '<b>' }, 'fb'), 'rule 1 of 9');
  assert.equal(progressText(undefined, 'fb'), 'fb');
  for (const d of [{ rulesDone: 3, rulesTotal: 9 }, { rows: 5, rowsTotal: 10 }, { stage: 'parse', done: 1, total: 4 }]) assert.doesNotMatch(progressText(d, 'x'), /%/);
});
