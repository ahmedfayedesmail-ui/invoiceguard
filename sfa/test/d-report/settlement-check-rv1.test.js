// Reviewer RV1 follow-ups (C1 headline, C5 duplicates, unknown ties, unread lines). SYNTHETIC data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { settlementChecks, checkRollup } from '../../src/report/settlement-check.js';
import { file, sale, fee } from '../h-contract-scc/gen.js';

const clean = (id = '1111111111') => file({ id, total: '90.00', rows: [sale(1, '100.00'), fee(1, '-10.00')] });
const cardsOf = (...texts) => settlementChecks({ files: texts.map((text, index) => ({ index, text })) });
const sum = (cs) => cs.filter((c) => c.countInTotals !== false).flatMap((c) => c.categories).reduce((s, k) => s + (k.minor ?? 0), 0);

test('RV1-C1 the headline is exactly "checks passed" or "N lines need a human"; M-of-checks sits in a separate field', async () => {
  const [ok] = await cardsOf(clean());
  assert.equal(ok.headline.text, 'checks passed'); assert.equal(ok.headline.linesNeedingHuman, 0);
  assert.match(ok.headline.detail, /^\d+ of \d+ checks passed/);
  const bad = file({ total: '100.00', rows: [sale(1, '100.00'), sale(2, '-100.00', { 'amount-type': 'Weird', 'amount-description': 'Zzz', 'posted-date': '' })] });
  const [b] = await cardsOf(bad);
  assert.match(b.headline.text, /^[1-9]\d* lines? needs? a human$/);
  assert.equal(b.headline.linesNeedingHuman, b.needsHumanLinesTotal + b.fileLevel.linesNotRead);
});
test('RV1-C1b a failing check that cites no line (ties "no") still gives N>=1 and never "checks passed"', async () => {
  const [c] = await cardsOf(file({ total: '91.00', rows: [sale(1, '100.00'), fee(1, '-10.00')] }));
  assert.equal(c.ties.status, 'no');
  assert.ok(c.headline.linesNeedingHuman >= 1); assert.match(c.headline.text, /^[1-9]\d* lines? needs? a human$/);
});
test('RV1-C5 the same file twice: the later copy is left out of totals and says so; totals do not double', async () => {
  const one = await cardsOf(clean()); const two = await cardsOf(clean(), clean());
  assert.equal(sum(two), sum(one)); assert.equal(sum(one), 9000);
  assert.equal(two.length, 2); assert.equal(two[1].countInTotals, false); assert.equal(two[1].status, 'duplicate_file');
  assert.match(two[1].headline.text, /same (file|contents)/i);
  assert.equal(two[1].categories.length, 0); assert.equal(two[1].headline.linesNeedingHuman, 0);
  assert.equal(two[0].headline.linesNeedingHuman, one[0].headline.linesNeedingHuman);
  const r = checkRollup([two]); assert.equal(r.files, 1);
});
test('RV1-C5b the same settlement id with different content: neither counts as "checks passed", both need a human, nothing is picked', async () => {
  const b = file({ total: '95.00', rows: [sale(1, '105.00'), fee(1, '-10.00')] });
  const cs = await cardsOf(clean(), b);
  assert.equal(cs.length, 2);
  for (const c of cs) {
    assert.equal(c.status, 'needs_review'); assert.equal(c.countInTotals, false);
    assert.notEqual(c.headline.text, 'checks passed'); assert.ok(c.headline.linesNeedingHuman >= 1);
    assert.ok(c.checks.some((k) => k.id === 'duplicate_settlement_id' && k.status === 'needs_human'));
  }
  assert.equal(sum(cs), 0, 'neither copy is added to totals');
  assert.equal(checkRollup([cs]).nothingFound, 0);
});
test('RV1-3 ties unknown (no stated total) is not "nothing found": own status, own rollup bucket', async () => {
  const [c] = await cardsOf(file({ total: '', rows: [sale(1, '100.00')] }));
  assert.equal(c.ties.status, 'unknown'); assert.equal(c.status, 'could_not_tie');
  const r = checkRollup([[c]]); assert.equal(r.nothingFound, 0); assert.equal(r.couldNotTie, 1); assert.equal(r.files, 1);
  const [ok] = await cardsOf(clean()); assert.equal(ok.status, 'nothing_found');
});
test('RV1-4 a line that could not be read makes ties unknown (the sum may miss an amount), never "yes"', async () => {
  const row = clean().split('\n')[2].split('\t'); row[14] = 'abc';
  const bad = clean().trimEnd() + '\n' + row.join('\t') + '\n';
  const [c] = await cardsOf(bad);
  assert.ok(c.fileLevel.linesNotRead >= 1);
  assert.equal(c.ties.status, 'unknown'); assert.match(c.ties.reason, /not read/);
  assert.match(c.headline.text, /^[1-9]\d* lines? needs? a human$/);
});

test('RV1-standing every cannotTell entry says whether it is a standing caveat (always present) or specific to this card', async () => {
  const STANDING = ['NOT_COMPARED_TO_BANK', 'RATES_NOT_JUDGED', 'OTHER_SETTLEMENTS_NOT_SEEN', 'NAMES_LIST_INCOMPLETE', 'FILE_AS_GIVEN'];
  const cs = [...await cardsOf(clean()), ...await cardsOf(file({ total: '', rows: [sale(1, '100.00')] })), ...await cardsOf(clean(), clean()), ...await cardsOf('not a settlement file')];
  assert.ok(cs.length >= 4);
  for (const c of cs) for (const x of c.cannotTell) { assert.equal(typeof x.standing, 'boolean', x.code); assert.equal(x.standing, STANDING.includes(x.code), x.code); }
  const nt = cs.find((c) => c.status === 'could_not_tie');
  assert.ok(nt.cannotTell.some((x) => x.code === 'NO_STATED_TOTAL' && x.standing === false));
  const ok = cs.find((c) => c.status === 'nothing_found');
  assert.deepEqual(ok.cannotTell.filter((x) => !x.standing), [], 'a clean card has only standing caveats');
});
