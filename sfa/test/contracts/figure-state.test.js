import test from 'node:test';
import assert from 'node:assert/strict';
import { figureState } from '../../src/report/figure-state.js';

test('a figure made only of exactly read rows is verified', () => {
  const s = figureState({ contributed: 4, currency: 'EUR' });
  assert.equal(s.state, 'verified');
  assert.match(s.reason, /sum of the rows listed/);
});
test('a figure is unverified when a row in its currency was refused, and says so', () => {
  const s = figureState({ contributed: 4, refused: [5], currency: 'EUR' });
  assert.equal(s.state, 'unverified');
  assert.match(s.reason, /1 row was refused, so this is the total of what could be read/);
  assert.match(s.reason, /not of the file/);
});
test('a figure is unverified when a row was read with no amount', () => {
  const s = figureState({ contributed: 4, silent: [7] });
  assert.equal(s.state, 'unverified');
  assert.match(s.reason, /1 row was read with no amount/);
});
test('an unassigned currency makes the figure unverified, never verified by default', () => {
  const s = figureState({ contributed: 2, currencyAssigned: false });
  assert.equal(s.state, 'unverified');
  assert.match(s.reason, /not an assigned code/);
});
test('nothing contributed means no figure, and the state says refused rather than zero', () => {
  const s = figureState({ contributed: 0, silent: [7, 8] });
  assert.equal(s.state, 'refused');
  assert.match(s.reason, /no figure here to trust/);
});
