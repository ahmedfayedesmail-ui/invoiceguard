// DECISION 6, the words the office reads. A settlement carried by more than one file is held, not called wrong, and none of the three
// surfaces that tell a person about it may put the engine's status code in the sentence, or send someone to re-download a summary row
// that is not what is missing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { blindSpotsOf } from '../../src/report/blindspots.js';
import { monthCloseReadiness } from '../../src/office/month-close.js';
import { notCheckedLedger } from '../../src/office/not-checked.js';

const SPLIT = { settlementId: '10000011', status: 'split_unverified', splitAcrossFiles: '1 and 2', line: 2, stated: ['68.94'], statedBy: [{ file: 0, stated: '68.94' }] };
const report = { ok: true, reliable: false, completenessChecked: false, health: { files: [{ file: 0, reconcile: [SPLIT] }] } };
const book = { resolve: () => null };

test('blind spot: a held split part names the real next step, not a re-download, and carries no code', () => {
  const spots = blindSpotsOf(report);
  const s = spots.find((x) => JSON.stringify(x).includes('more than one file'));
  assert.ok(s, JSON.stringify(spots));
  const all = JSON.stringify(s);
  assert.ok(!all.includes('split_unverified'), all);
  assert.match(all, /carried by more than one file, and nothing in the files says they are all of it/);
  assert.match(all, /Bring the rest of the settlement, or confirm that these files are all of it\./);
  assert.ok(!/Download the settlement report again/.test(all), all);
});

test('month close: a held split settlement says why it cannot be tied out, without the code', () => {
  const r = monthCloseReadiness({ settlements: [{ id: 'S-1', startDay: '2024-10-01', endDay: '2024-10-15', marketplace: 'UK', reconcile: 'split_unverified' }] });
  const issue = (r.issues ?? []).find((x) => x.type === 'reconcile');
  assert.ok(issue, JSON.stringify(r));
  assert.equal(issue.reason, 'the month cannot be tied out from this settlement as read: more than one file carries part of it, and nothing in the files says they are all of it.');
});

test('month close: a file that does not add up still says so, and still without the code', () => {
  const r = monthCloseReadiness({ settlements: [{ id: 'S-2', startDay: '2024-10-01', endDay: '2024-10-15', marketplace: 'UK', reconcile: 'mismatch' }] });
  const issue = (r.issues ?? []).find((x) => x.type === 'reconcile');
  assert.ok(issue);
  assert.equal(issue.reason, 'the month cannot be tied out from this settlement as read: its lines do not add up to the total it states.');
  assert.ok(!/mismatch/.test(issue.reason));
});

test('not-checked list: a held split settlement is carried by more than one file, and no code is shown', () => {
  const ledger = notCheckedLedger(report, book);
  const e = ledger.entries.find((x) => /carried by more than one file/.test(x.reason));
  assert.ok(e, JSON.stringify(ledger.entries));
  assert.equal(e.reason, 'Whether any rows are missing was not checked: a settlement is carried by more than one file, and nothing in the files says they are all of it. Bring the rest of the settlement, or confirm that these files are all of it.');
});
