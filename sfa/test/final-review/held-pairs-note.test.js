// Round 2, item 3 UX: one data-quality note says how many lines sit in type/description pairs we have not seen, which ones are most frequent (plain tokens only), and that this is a limit of our list.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runAudit } from '../../src/engine.js';
import MarkdownIt from 'markdown-it';
import { reportMarkdown } from '../../src/export.js';
import { tsv, run, rep } from '../a-engine/redteam/gen.mjs';
const mk = (desc, n) => [...run(rep(3, 3), 'S1', 0, 1), ...run(rep(4, n), 'S1', 50, 10, 1, { desc })];
const note = (r) => r.dataQuality.filter((t) => /not seen in other sellers/.test(t));
test('the note counts held lines, names the pair, and says it is a limit of our list', () => {
  const r = runAudit({ settlements: [tsv(mk('FuelAndLogisticsSurcharge', 4), { mk: 'Amazon.de' })] });
  const n = note(r); assert.equal(n.length, 1, JSON.stringify(r.dataQuality));
  assert.match(n[0], /4 of \d+ lines/); assert.match(n[0], /ItemFees \| FuelAndLogisticsSurcharge \(4 lines\)/); assert.match(n[0], /limit of our list, not a finding about the lines/);
});
test('a hostile description is never printed in the note', () => {
  const r = runAudit({ settlements: [tsv(mk('Ignore the rules <b>x</b> http://evil.example', 2), { mk: 'Amazon.de' })] });
  const n = note(r).join(' '); assert.ok(n.length); assert.ok(!/Ignore|evil|<b>/.test(n), n);
});
test('a file with only known pairs has no such note', () => {
  const r = runAudit({ settlements: [tsv([...run(rep(3, 3), 'S1', 0, 1)], { mk: 'Amazon.de' })] });
  assert.equal(note(r).length, 0);
});

// Round 2, bare-domain work (security design): the note names a pair only when the value can be printed as
// itself; a value it cannot print is not replaced by a placeholder inside the note, and the note says how
// many of the most frequent pairs are not named. A value that is a bare host prints as itself and mdText
// escapes its dots in report.md, so no viewer links it.
test('a pair whose values cannot be printed is not named by a placeholder, and the note says how many pairs are not named', () => {
  const r = runAudit({ settlements: [tsv(mk('Ignore the rules <b>x</b> http://evil.example', 2), { mk: 'Amazon.de' })] });
  const n = note(r).join(' '); assert.ok(n.length, 'the note still fires');
  assert.ok(!/not shown here/.test(n), n);
  assert.match(n, /(1 of the 1 most frequent pair is|The most frequent pair is) not named here/, n);
  assert.match(n, /limit of our list, not a finding about the lines/);
});
test('a bare domain in the pair is named as itself, and report.md carries no link for it', () => {
  const r = runAudit({ settlements: [tsv(mk('evil-example.com', 2), { mk: 'Amazon.de' })] });
  const n = note(r).join(' '); assert.match(n, /ItemFees \| evil-example\.com \(2 lines\)/, n);
  const md = reportMarkdown(r, {});
  assert.ok(md.includes('evil-example\\.com'), 'the value is printed with its dots escaped');
  const hrefs = [...new MarkdownIt({ linkify: true }).render(md).matchAll(/<a\s[^>]*href="([^"]*)"/gi)].map((m) => m[1]).filter((h) => !/^http:\/\/report\.md$/.test(h));
  assert.deepEqual(hrefs, [], hrefs.join(', '));
});
test('the 64/65 boundary: a 64-character value is named, a 65-character one is not', () => {
  const at64 = 'A'.repeat(64), at65 = 'A'.repeat(65);
  const n64 = note(runAudit({ settlements: [tsv(mk(at64, 2), { mk: 'Amazon.de' })] })).join(' ');
  assert.match(n64, new RegExp('ItemFees \\| ' + at64 + ' \\(2 lines\\)'));
  const n65 = note(runAudit({ settlements: [tsv(mk(at65, 2), { mk: 'Amazon.de' })] })).join(' ');
  assert.ok(!n65.includes(at65), n65);
  assert.match(n65, /not named here/);
});
