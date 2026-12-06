// The D1 finding carries the marketplace its own rows name, read from the settlement file's marketplace-name column.
// It is never inferred: a file with no marketplace column stays null and the report says it could not tell. And because the
// finding now carries it, a render with no source book prints the same next step as one with the book (the export path).
import test from 'node:test';
import assert from 'node:assert/strict';
import { runAudit } from '../../src/engine.js';
import { reportMarkdown } from '../../src/export.js';
import { SourceBook } from '../../src/report/sources.js';
import { tsv, run, rep } from '../a-engine/redteam/gen.mjs';

const stepFile = (mk, extra = {}) => tsv([...run(rep(6.2, 5), 'S1', extra.start ?? 0, 1), ...run(rep(9, 5), 'S1', (extra.start ?? 0) + 100, 10)], { mk, ...extra });
const d1 = (report) => report.findings.filter((f) => f.rule === 'D1');
const nextLine = (md) => (md.split('\n').find((l) => l.startsWith('- Next step: ')) ?? '').slice('- Next step: '.length);

test('a US D1 finding carries the marketplace its rows name, and prints the same next step with or without the book', () => {
  const text = stepFile('Amazon.com');
  const report = runAudit({ settlements: [text] });
  const f = d1(report);
  assert.equal(f.length, 1, 'one D1 finding');
  assert.equal(f[0].marketplace, 'Amazon.com', 'the field is the file\'s own marketplace-name value, not a guess');
  const book = new SourceBook([{ fileName: 'settlement.txt', source: 'settlement', text }]);
  const withBook = nextLine(reportMarkdown(report, { book }));
  const noBook = nextLine(reportMarkdown(report));
  assert.match(withBook, /Not ready to file/, withBook); // with no Fee Preview the US step is the review-only sentence, not the ask
  assert.equal(noBook, withBook, 'the book path and the no-book path must print the same sentence');
  assert.doesNotMatch(noBook, /could not tell which marketplace/, 'the marketplace is known from the file, so it is not "could not tell"');
});

test('a file with no marketplace-name column leaves the finding null, and the report says it could not tell', () => {
  const text = stepFile('', { dropCols: ['marketplace-name'] });
  const report = runAudit({ settlements: [text] });
  const f = d1(report);
  assert.equal(f.length, 1, 'one D1 finding');
  assert.equal(f[0].marketplace ?? null, null, 'no marketplace column: null, never a guessed store');
  const md = reportMarkdown(report);
  assert.match(nextLine(md), /could not (?:tell which marketplace|read which Amazon store)/, 'and the report says so');
});

test('a file mixing two stores gives each finding its own marketplace, and never merges or picks one', () => {
  const us = stepFile('Amazon.com');
  const es = stepFile('Amazon.es', { sid: '9002', start: 50 });
  const report = runAudit({ settlements: [us, es] });
  const f = d1(report);
  assert.equal(f.length, 2, 'one finding per store, not one merged finding');
  assert.deepEqual(f.map((x) => x.marketplace).sort(), ['Amazon.com', 'Amazon.es']);
  const md = reportMarkdown(report);
  assert.match(md, /Not ready to file/, 'the US finding gets the US step (review-only without a Fee Preview)');
  assert.match(md, /We have not verified how to file this on the ES marketplace/, 'the ES finding gets the ES step');
  assert.doesNotMatch(md, /could not tell which marketplace/, 'neither finding is unknown');
});

// The marketplace is the file's own value, so a long or hostile one must not carry into the finding id: the id is repeated
// in report.json and in every evidence row. It is capped, and two long values that share a prefix still get different ids.
test('a very long marketplace value does not lengthen the finding id, and two long values stay distinct', () => {
  const long = 'Amazon.' + 'x'.repeat(2000);
  const other = 'Amazon.' + 'x'.repeat(60) + 'A';
  const third = 'Amazon.' + 'x'.repeat(60) + 'B';
  const a = d1(runAudit({ settlements: [stepFile(long)] }));
  const b = d1(runAudit({ settlements: [stepFile(other)] }));
  const c = d1(runAudit({ settlements: [stepFile(third)] }));
  assert.equal(a.length, 1); assert.equal(b.length, 1); assert.equal(c.length, 1);
  assert.ok(a[0].id.length <= 120, 'id is ' + a[0].id.length + ' chars');
  assert.ok(b[0].id.length <= 120, 'id is ' + b[0].id.length + ' chars');
  assert.notEqual(b[0].id, c[0].id, 'two marketplaces that differ past the cap must not share an id');
  assert.match(String(a[0].marketplace), /^Amazon\.x+$/, 'the finding still carries the marketplace the file named, not a code');
});
