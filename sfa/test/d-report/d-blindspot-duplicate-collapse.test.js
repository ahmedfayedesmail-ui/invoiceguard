// Red team B1 (53b7278, high). One file, ten lines adding to 85.00, one exact duplicate of a line, and a summary row
// stating 85.00. The reader collapses the duplicate and the settlement ties: reconcile status ok_after_duplicate_collapse,
// expected 85, actual 85, collapsed 1, and the run reports ok=true addsUp=true reliable=true completenessChecked=true.
// report/blindspots.js excluded only ok and split_confirmed, so this healthy file fell into the else and was told it
// "could not be checked against a stated total", that "There is no readable summary row", and to "Download the settlement
// report again with its summary row" - three false sentences - while office/not-checked.js treated the same status as
// silent. The two surfaces contradicted each other and the user-facing one was wrong.
import test from 'node:test';
import assert from 'node:assert/strict';
import { tsv, rep, run } from '../a-engine/redteam/gen.mjs';
import { runAudit } from '../../src/index.js';
import { blindSpotsOf } from '../../src/report/blindspots.js';
import { notCheckedLedger } from '../../src/office/not-checked.js';
import { settlementChecks } from '../../src/report/settlement-check.js';

const sumC = (ls) => ls.reduce((s, r) => s + Math.round(parseFloat(r.amount) * 100), 0) / 100;

test('B1 a settlement that ties after one exact duplicate row is collapsed is not described as having no summary row', async () => {
  const ten = run([...rep(3, 5), ...rep(3.5, 5)], 'AAA', 0, 1).slice(0, 10);
  const stated = sumC(ten);
  const text = tsv([...ten, ten[0]], { total: stated });
  const r = runAudit({ settlements: [text] });

  // The record this test is about: the row exists, it was compared, and it tied.
  const recs = r.health?.files?.[0]?.reconcile ?? [];
  assert.equal(recs.length, 1);
  assert.equal(recs[0].status, 'ok_after_duplicate_collapse');
  assert.equal(recs[0].expected, 85);
  assert.equal(recs[0].actual, 85);
  assert.equal(recs[0].collapsed, 1);
  assert.equal(r.ok, true);
  assert.equal(r.addsUp, true);
  assert.equal(r.reliable, true);
  assert.equal(r.completenessChecked, true);

  const spots = blindSpotsOf(r);
  const said = spots.map((s) => `${s.what} ${s.why} ${s.whatWouldUnlockIt}`).join('\n');

  // (1) No reconcile blind spot at all: there is nothing unverified about this file.
  assert.deepEqual(spots.filter((s) => s.code === 'FILE_RECONCILE'), [], 'a settlement that tied has no reconcile blind spot');
  // (2) The three false clauses are gone from everything the blind spots say about this file.
  assert.doesNotMatch(said, /could not be checked against a stated total/);
  assert.doesNotMatch(said, /no readable summary row/i);
  assert.doesNotMatch(said, /download the settlement report again with its summary row/i);
  // (3) The office ledger agrees with the blind spots, so the two surfaces cannot contradict each other.
  const fileEntries = notCheckedLedger(r, null).entries.filter((e) => e.scope === 'file');
  assert.deepEqual(fileEntries.filter((e) => /stated total|summary row/i.test(e.reason)), []);
  // (4) Nothing was dropped silently: the collapsed duplicate is still reported, in both surfaces.
  assert.ok(spots.some((s) => s.code.startsWith('DATA_QUALITY:')), 'the data quality note is still a blind spot');
  assert.ok(spots.some((s) => s.code === 'ROWS_COLLAPSED:file 1'), 'the collapsed row is still a blind spot');
  // (5) The surface that was right still says the same thing: the lines tie to the total the file states.
  const cards = await settlementChecks({ files: [{ index: 0, text }], report: r });
  assert.equal(cards.length, 1);
  assert.equal(cards[0].ties.status, 'yes');
  assert.equal(cards[0].ties.reason, null);
  assert.equal(cards[0].checks.find((c) => c.id === 'ties_to_stated_total').text, 'The lines add up to the total this file states for the settlement.');
});
