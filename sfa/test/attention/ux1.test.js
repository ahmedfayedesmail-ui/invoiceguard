// UX1 D1-D5. Meaning must stay exact: checked against rows in the file; no client date recorded.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EVIDENCE_LABEL } from '../../web/office/attention-view.js';

test('D1 plain evidence label, not an accusation', () => { assert.equal(EVIDENCE_LABEL.confirmed, 'Checked against the rows in your file'); });
test('D4 no vague "No date recorded"', async () => {
  const { buildInbox } = await import('../../src/office/attention-inbox.js'); const { mkItem } = await import('./helpers.js');
  assert.equal(buildInbox({ items: [mkItem()], events: [], coverage: [] }).needsYou[0].age.text, 'No client date recorded');
});
