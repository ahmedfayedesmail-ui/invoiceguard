// The client report prints a SHA-256 over the rows it prints, with the rule beside it. These tests read the RENDERED page, pull the printed rows
// back out of it, recompute the digest with node:crypto (not the module under test), and fail on any difference.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { renderClientReport } from '../../src/office/client-report.js';

const row = (no, cited, over = {}) => ({ no, title: 't', cur: 'EUR', state: 'claimable', held: false, figText: '1.00', rule: 'D1', sku: 'S' + no, confidence: 'consistent', formula: 'f', doesNotProve: 'd', cited, total: cited.length, stored: cited.filter((c) => c.text !== null).length, ...over });
const c = (line, text) => ({ where: `settlement file 1, line ${line}, sha256 ${'ab'.repeat(32)}`, text });
const model = (rows) => ({ clientId: 'C', periodId: '2026-10', periodLabel: '2026-10', runId: 'r1', identity: 'C/2026-10/run-r1/report-0123456789abcdef/sources-fedcba9876543210', generatedAt: '2026-12-02T08:00:00.000Z', signState: 'open', lanes: [], rows });
const unesc = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
const printedFrom = (html) => [...html.matchAll(/<article class="finding[^"]*"[^>]*>([\s\S]*?)<\/article>/g)].flatMap((a) => [...a[1].matchAll(/<pre>([\s\S]*?)<\/pre>/g)].flatMap((p) => unesc(p[1]).split('\n')));
const digestShown = (html) => /SHA-256 of the printed source rows \(\d+ rows?\):<\/b><\/p><div class="hv">([0-9a-f]{64})<\/div>/.exec(html)?.[1];

test('RD-1 the digest on the page equals SHA-256 of the printed rows recomputed from the page text', () => {
  const html = renderClientReport(model([row('F-001', [c(2, 'a,b & <c>'), c(3, "x \"q\" 'y'")]), row('F-002', [c(9, 'later row'), c(11, null)])]));
  const shown = digestShown(html); assert.ok(shown, 'no digest on the page');
  const rows = printedFrom(html); assert.equal(rows.length, 4);
  assert.equal(shown, createHash('sha256').update(rows.join('\n'), 'utf8').digest('hex'));
});

test('RD-2 the rule is printed beside it: which rows, which text, order and separator, the hash, and what it proves and does not prove', () => {
  const html = renderClientReport(model([row('F-001', [c(2, 'r')])]));
  for (const re of [/Which rows: every source row line printed/, /Which text: each row line exactly as printed/, /removed control and invisible characters/, /joined with one line feed character and no line feed at the end/, /UTF-8 bytes/, /64 lowercase hexadecimal/, /printed rows are the rows the run cited/, /does not show: that Amazon made an error/, /that the cited rows are all the rows that matter/, /06-source-manifest\.csv/]) assert.match(html, re);
});

test('RD-3 changing one printed character, or the order of two rows, makes the recomputed digest differ from the printed one', () => {
  const html = renderClientReport(model([row('F-001', [c(2, 'alpha'), c(3, 'beta')])]));
  const shown = digestShown(html); const rows = printedFrom(html);
  const h = (r) => createHash('sha256').update(r.join('\n'), 'utf8').digest('hex');
  assert.equal(h(rows), shown);
  assert.notEqual(h([rows[0].replace('alpha', 'alphb'), rows[1]]), shown);
  assert.notEqual(h([rows[1], rows[0]]), shown);
  assert.notEqual(h(rows.slice(0, 1)), shown);
});

test('RD-4 a report with no printed source row says so and prints no digest', () => {
  const html = renderClientReport(model([row('F-001', [])]));
  assert.equal(digestShown(html), undefined); assert.match(html, /No source row is printed in this report, so there is no row digest/);
});

test('RD-5 the rule says the rows are printed above the digest, and that is where they are; the hash is monospace and wraps anywhere', () => {
  const html = renderClientReport(model([row('F-001', [c(2, 'r')])]));
  assert.match(html, /printed in the evidence appendix above,/); assert.doesNotMatch(html, /appendix below/);
  assert.ok(html.indexOf('<pre>') < html.indexOf('id="row-digest"'), 'row lines must come before the digest section');
  assert.match(html, /\.hv\{[^}]*monospace[^}]*overflow-wrap:anywhere/); assert.doesNotMatch(html, /\.hv\{[^}]*nowrap/);
});
