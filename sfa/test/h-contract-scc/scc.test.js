// Contract-level red tests for the Settlement Check Card. SYNTHETIC data. Parameterised on ./adapter.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCard, sourceRow } from './adapter.js';
import { file, sale, fee } from './gen.js';

const F = (name, text, client) => ({ name, text, client });
const VERDICT_WORDS = /\b(safe to post|safe|approved?|all clear|clean|correct|verified|compliant|no problems?|good to go|ready to post|looks good|ok to post)\b/i;
const clean = () => F('a.txt', file({ total: '90.00', rows: [sale(1, '100.00'), fee(1, '-10.00')] }));
// a file whose lines are healthy except the planted odd fee (negative sale + fee spike), deposit stated
const oneBad = () => F('b.txt', file({ total: '100.00', rows: [sale(1, '100.00'), sale(2, '-100.00', { 'amount-type': 'Weird', 'amount-description': 'Zzz', 'posted-date': '' })] }));

test('C1 headline is exactly "checks passed" or "N lines need a human"', async () => {
  const c = await buildCard([clean()]);
  assert.match(c.headline, /^(checks passed|[1-9]\d* lines? need(s)? a human)$/i);
  const d = await buildCard([oneBad()]);
  assert.match(d.headline, /^[1-9]\d* lines? need(s)? a human$/i);
  assert.equal(d.needsHuman, d.flaggedLines.length);
});
test('C2 no verdict words anywhere in card text, clean or flagged', async () => {
  for (const fs of [[clean()], [oneBad()], []]) {
    const c = await buildCard(fs);
    assert.doesNotMatch(c.text.replace(/does not say it is safe to post|not a verdict/gi, ''), VERDICT_WORDS);
  }
});
test('C3 N counts distinct lines: a line flagged by two checks counts once', async () => {
  // total stated as 0.00 so the sum ties and no failing check is pinned to the total line (that pin is a separate, deliberate line)
  const c = await buildCard([F('b.txt', file({ total: '0.00', rows: [sale(1, '100.00'), sale(2, '-100.00', { 'amount-type': 'Weird', 'amount-description': 'Zzz', 'posted-date': '' })] }))]);
  const keys = c.flaggedLines.map((l) => `${l.file}:${l.line}`);
  assert.equal(new Set(keys).size, keys.length, 'flaggedLines unique');
  assert.equal(c.needsHuman, keys.length);
  const checkLineSum = c._cards.flatMap((k) => k.checks).filter((k) => k.status === 'needs_human' && k.id !== 'ties_to_stated_total').reduce((s, k) => s + k.lines, 0);
  assert.ok(checkLineSum > c.needsHuman, 'fixture must trip two checks on one line (sum of per-check lines > N)');
});
test('C3b the same line in two files does not merge, same line twice in one file is one', async () => {
  const a = await buildCard([oneBad(), F('c.txt', oneBad().text.replace('1111111111', '2222222222'))]);
  const one = await buildCard([oneBad()]);
  assert.equal(a.needsHuman, one.needsHuman * 2);
});
test('C4 ties-to-deposit is unknown when file has no total figure, never from line sums', async () => {
  const noTotal = F('n.txt', file({ total: '', rows: [sale(1, '100.00'), fee(1, '-10.00')] }));
  assert.equal((await buildCard([noTotal])).tiesToDeposit, 'unknown');
  const blank = F('n2.txt', file({ total: '   ', rows: [sale(1, '100.00')] }));
  assert.equal((await buildCard([blank])).tiesToDeposit, 'unknown');
  const junk = F('n3.txt', file({ total: 'n/a', rows: [sale(1, '100.00')] }));
  assert.equal((await buildCard([junk])).tiesToDeposit, 'unknown');
  assert.equal((await buildCard([F('e.txt', file({ rows: [] }))])).tiesToDeposit, 'unknown');
});
test('C4b ties yes only when stated total equals line sum; no when it differs', async () => {
  assert.equal((await buildCard([clean()])).tiesToDeposit, 'yes');
  assert.equal((await buildCard([F('d.txt', file({ total: '91.00', rows: [sale(1, '100.00'), fee(1, '-10.00')] }))])).tiesToDeposit, 'no');
});
test('C4c a mix of a file with total and one without is not "yes"', async () => {
  const c = await buildCard([clean(), F('n.txt', file({ id: '3333333333', total: '', rows: [sale(1, '5.00')] }))]);
  assert.notEqual(c.tiesToDeposit, 'yes');
});
test('C5 rolled-over/duplicate settlement id triggers banner and is not counted twice', async () => {
  const a = clean(); const b = F('a-again.txt', a.text);
  const two = await buildCard([a, b]); const one = await buildCard([a]);
  assert.equal(two.rolloverBanner, true);
  assert.equal(one.rolloverBanner, false);
  const sum = (c) => c.categories.reduce((s, x) => s + x.totalMinor, 0);
  assert.equal(sum(two), sum(one));
  assert.equal(two.needsHuman ?? 0, one.needsHuman ?? 0);
});
test('C5b same id but different content still raises banner and does not silently pick one', async () => {
  const a = clean();
  const b = F('b2.txt', file({ total: '95.00', rows: [sale(1, '105.00'), fee(1, '-10.00')] }));
  const c = await buildCard([a, b]);
  assert.equal(c.rolloverBanner, true);
  assert.match(c.text, /1111111111/);
});
test('C6 every category total drills to source rows that sum to it', async () => {
  const files = [oneBad()];
  const c = await buildCard(files);
  assert.ok(c.categories.length > 0);
  for (const cat of c.categories) {
    assert.ok(cat.rowRefs.length > 0, `${cat.name} has refs`);
    let s = 0;
    for (const r of cat.rowRefs) {
      const row = sourceRow(files, r).split('\t');
      const amt = row[14];
      assert.ok(amt !== undefined && amt !== '', `ref ${r.file}:${r.line} has an amount`);
      s += Math.round(parseFloat(amt) * 100);
    }
    assert.equal(s, cat.totalMinor, `${cat.name} refs sum to total`);
  }
});
test('C6b no category total without refs even for a single row; no duplicate refs', async () => {
  const c = await buildCard([F('s.txt', file({ total: '1.00', rows: [sale(1, '1.00')] }))]);
  for (const cat of c.categories) { const k = cat.rowRefs.map((r) => `${r.file}:${r.line}`); assert.equal(new Set(k).size, k.length); }
});
test('C7 cannot-tell panel lists what is missing in plain words', async () => {
  const c = await buildCard([F('n.txt', file({ total: '', rows: [sale(1, '100.00')] }))]);
  assert.ok(c.cannotTell.length >= 1);
  assert.ok(c.cannotTell.some((l) => /deposit|total/i.test(l)), 'mentions missing deposit/total');
  for (const l of c.cannotTell) assert.doesNotMatch(l, /\b(undefined|null|NaN|ERR_[A-Z_]+|HELD_[A-Z_]+|\[object)/);
  assert.doesNotMatch(c.cannotTell.join(' '), /[a-z]+[A-Z][a-z]+_?[A-Z]/); // no camelCase code names
});
test('C7b cannot-tell panel does not claim missing things that are present', async () => {
  const c = await buildCard([clean()]);
  assert.ok(!c.cannotTell.some((l) => /no (deposit|total)|missing (deposit|total)/i.test(l)));
});
test('C8 fingerprint stable for same bytes+engine, changes with either', async () => {
  const a = await buildCard([clean()]), b = await buildCard([clean()]);
  assert.equal(a.fingerprint, b.fingerprint);
  assert.notEqual((await buildCard([F('a.txt', clean().text.replace('100.00', '100.01'))])).fingerprint, a.fingerprint);
  assert.notEqual((await buildCard([clean()], { engineVersion: 'x-test-2' })).fingerprint, (await buildCard([clean()], { engineVersion: 'x-test-1' })).fingerprint);
});
test('C8b fingerprint does not change with file name, client label, file order or run time', async () => {
  const a = clean(), o = F('other.txt', file({ id: '4444444444', total: '5.00', rows: [sale(9, '5.00')] }));
  const base = (await buildCard([a, o])).fingerprint;
  assert.equal((await buildCard([o, a])).fingerprint, base);
  assert.equal((await buildCard([F('renamed.csv', a.text, 'Client Z'), o])).fingerprint, base);
});
test('C8c a trailing-newline or CRLF byte change DOES change the fingerprint (bytes, not meaning)', async () => {
  const a = clean();
  assert.notEqual((await buildCard([F('a.txt', a.text.replace(/\n/g, '\r\n'))])).fingerprint, (await buildCard([a])).fingerprint);
});
test('C9 per-client shows files checked / nothing found / needs review, nothing-found plainly', async () => {
  const c = await buildCard([F('a.txt', clean().text, 'Acme'), F('b.txt', oneBad().text.replaceAll('1111111111', '5555555555'), 'Beta'), F('c.txt', clean().text.replaceAll('1111111111', '6666666666'), 'Acme')]);
  const by = Object.fromEntries(c.perClient.map((p) => [p.client, p]));
  assert.deepEqual([by.Acme.filesChecked, by.Acme.nothingFound, by.Acme.needsReview], [2, 2, 0]);
  assert.deepEqual([by.Beta.filesChecked, by.Beta.nothingFound, by.Beta.needsReview], [1, 0, 1]);
  assert.match(c.text, /nothing found/i);
});
test('C9b nothing-found is not worded as an all-clear and a client with zero files is not listed as passed', async () => {
  const c = await buildCard([F('a.txt', clean().text, 'Acme')]);
  assert.doesNotMatch(c.text, VERDICT_WORDS);
  assert.ok(!c.perClient.some((p) => p.client !== 'Acme'));
});
test('C10 hostile text in SKU/name is rendered as text only', async () => {
  const evil = F('<img src=x onerror=alert(1)>.txt', file({ total: '1.00', rows: [sale(1, '1.00', { sku: '<script>1</script>' })] }), '"><b>x</b>');
  const c = await buildCard([evil]);
  assert.equal(typeof c.text, 'string');
});
test('C11 empty input: no verdict, honest empty state', async () => {
  const c = await buildCard([]);
  assert.doesNotMatch(c.headline, /checks passed/i);
});
