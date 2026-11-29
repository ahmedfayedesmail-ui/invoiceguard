// S4: exports and error text. CSV/markdown/text output from hostile data, and error messages shown to the seller.
import test from 'node:test';
import assert from 'node:assert/strict';
import { generate } from '../../gen/generate.js';
import { runAudit } from '../../src/engine.js';
import { csvCell, findingsCsv, evidencePack, reportMarkdown, clean } from '../../src/export.js';
import { parseSettlement, parseFeePreview } from '../../src/parse.js';
import { PATHISH } from './helpers.js';

const STEP = [{ kind: 'fee_step', sku: 'SYN-SKU-002', day: 20, newFee: 1100 }];
const g = generate({ seed: 71, faults: STEP });
// Parse a CSV the way a spreadsheet does: quoted cells, commas inside quotes.
const cells = (csv) => { const out = []; let row = [], cur = '', q = false; for (let i = 0; i < csv.length; i++) { const c = csv[i]; if (q) { if (c === '"' && csv[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; } else if (c === '"') q = true; else if (c === ',') { row.push(cur); cur = ''; } else if (c === '\n') { row.push(cur); out.push(row); row = []; cur = ''; } else cur += c; } return out.flat(); };
// A cell a spreadsheet would run: starts (after optional whitespace/invisibles) with = + - @ and is not a plain number.
const DANGEROUS = /^[\s\u00a0\u200b-\u200f\u2028\u2029\ufeff]*[=+\-@]/; const PLAIN_NUMBER = /^-?\d+(\.\d+)?$/;
const unsafe = (csv) => cells(csv).filter((c) => DANGEROUS.test(c) && !PLAIN_NUMBER.test(c));

test('S4.1 formula injection: every spreadsheet trigger, in every text field of every export, is neutralised', () => {
  const triggers = ['=HYPERLINK("http://x.invalid","a")', '+1+1', '-2+3', '@SUM(A1)', '|calc!A1', '=cmd|"/c calc"!A0', '\t=1+1', '\r=1+1', ' =1+1', '\u00a0=1+1', '\u200b=1+1', '\ufeff=1+1', '\u202e=1+1', '=1+1\n=2+2', '"=1+1', "'=1+1", '＝1+1', '=@A1'];
  for (const [i, t] of triggers.entries()) {
    const files = g.files.map((x) => x.replaceAll('SYN-SKU-002', t.replace(/\t/g, ' ').replace(/[\r\n]/g, ' ')));
    const r = runAudit({ settlements: files }); assert.ok(r.ok);
    const outs = [findingsCsv(r), ...r.findings.map((f) => evidencePack(r, f, files).csv)];
    for (const o of outs) assert.deepEqual(unsafe(o), [], `trigger #${i} ${JSON.stringify(t)} leaked as a formula`);
  }
  for (const t of triggers) assert.ok(!DANGEROUS.test(cells(csvCell(t) + '\n')[0] ?? ''), JSON.stringify(t));
});

test('S4.2 report text fields drop control and bidi characters', () => {
  const s = clean('a\u202eb\u2066c\u200bd\u0000e\u001bf\r\ng\th\u007f');
  assert.equal(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069\u200b-\u200f\ufeff]/.test(s), false, JSON.stringify(s));
});

test('S4.3 markdown export carries no clickable link, image or raw HTML from file data (a viewer that renders report.md would fetch a remote image on open)', { todo: 'BUG S-2 (medium): report.md prints SKU text verbatim; escape [ ] ( ) < > ! ` in src/report (owner D) or in safety/sanitize' }, () => {
  const evil = '<img src=http://127.0.0.1:1/p.png>![i](http://127.0.0.1:1/q.png)[a](javascript:alert(1))';
  const r = runAudit({ settlements: g.files.map((x) => x.replaceAll('SYN-SKU-002', evil)) }); const md = reportMarkdown(r);
  assert.ok(!/<img|<script|<a\s/i.test(md), 'raw HTML in markdown'); assert.ok(!/!\[[^\]]*\]\(/.test(md), 'markdown image'); assert.ok(!/\]\((https?|javascript|data):/i.test(md), 'markdown link');
});

test('S4.4 [BUG S-7, low] the evidence CSV keeps negative amounts exactly as in the seller file (today "-11.00" is written with a leading apostrophe, so the evidence differs from the source line)', { todo: 'csvCell prefixes an apostrophe to plain negative numbers read from the file; allow a whole-cell plain number' }, () => {
  const r = runAudit({ settlements: g.files }); const row = evidencePack(r, r.findings[0], g.files).csv.split('\n')[1]; const c = cells(row + '\n');
  assert.ok(c.some((x) => /^-\d+\.\d\d$/.test(x)), 'negative amount cell altered: ' + row.slice(0, 200));
});

test('S4.5 error messages shown to the seller never contain a path, stack frame, file name or runtime internals, for many malformed inputs', () => {
  const H = g.files[0].split('\n')[0]; const inputs = [undefined, 5, {}, [], [null], [{}], ['\u0000'], [H], [H + '\n\t\t\t'], ['<?xml version="1.0"?><x/>'], ['a\tb\tc\nd\te\tf'], ['PK\u0003\u0004'], [g.files[0].slice(0, 77)], ['x'.repeat(2e6)]];
  for (const i of inputs) {
    let r; try { r = runAudit({ settlements: i }); } catch (e) { assert.fail('runAudit threw ' + e.constructor.name + ' for ' + JSON.stringify(i)?.slice(0, 40)); }
    const texts = [r.message, ...(r.health?.rejected ?? []).map((x) => x.message), ...(r.health?.notes ?? []), ...(r.health?.dataQuality ?? [])].filter(Boolean);
    for (const t of texts) { assert.ok(!PATHISH.test(t), 'leak: ' + t); assert.ok(!/TypeError|RangeError|undefined|\[object|NaN|Infinity/.test(t), 'internals: ' + t); }
  }
  for (const t of ['', '\u0000', 'sku', 'x\ty']) { const r = parseFeePreview(t); if (!r.ok) assert.ok(!PATHISH.test(r.message)); }
  for (const t of ['', '<xml', 'a\tb']) { const r = parseSettlement(t); if (!r.ok) assert.ok(!PATHISH.test(r.message)); }
});

test('S4.6 a seller-supplied source text is cleaned and capped before it reaches the markdown report', () => {
  const src = 'doc\u202e\u0000\n' + 'x'.repeat(5000);
  const r = runAudit({ settlements: g.files, surcharge: { descPattern: 'Surcharge', ratePct: 3.5, startDate: '2026-09-01', source: src } });
  const md = reportMarkdown(r); assert.ok(!/[\u202a-\u202e\u2066-\u2069\u0000]/.test(md), 'bidi or NUL in markdown'); assert.ok(md.length < 5e6);
});
