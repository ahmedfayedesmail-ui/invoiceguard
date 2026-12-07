// Workstream D: a blind spot for a rule whose cause we know never ends on the generic "fix the cause" line.
import test from 'node:test';
import assert from 'node:assert/strict';
import { blindSpotsOf } from '../../src/report/blindspots.js';
import { GENERIC_UNLOCK } from '../../src/report/blindspots.js';

const run = (rules, extra = {}) => blindSpotsOf({ health: { rulesNotRun: [{ rules, reason: 'No Fee Preview file was loaded.', ...extra }] }, findings: [] });
test('D3 and D4 did-not-run blind spots carry their own unlock line, not the generic fallback', () => {
  for (const rules of [['D3', 'D4'], ['D3'], ['D4']]) {
    const spots = run(rules).filter((x) => x.code.startsWith('RULE_NOT_RUN'));
    assert.equal(spots.length, 1, 'vacuous: no blind spot built');
    assert.notEqual(spots[0].whatWouldUnlockIt, GENERIC_UNLOCK, `${rules} reached the generic fallback`);
    assert.match(spots[0].whatWouldUnlockIt, /Fee Preview file for the same period/);
  }
});
test('the engine\'s own unlock field wins; a rule we know nothing about still gets the generic line', () => {
  assert.equal(run(['D3'], { whatWouldUnlockIt: 'Engine sentence.' })[0].whatWouldUnlockIt, 'Engine sentence.');
  assert.equal(run(['D3', 'D6'])[0].whatWouldUnlockIt, GENERIC_UNLOCK);
  assert.equal(run(['D99'])[0].whatWouldUnlockIt, GENERIC_UNLOCK);
});
