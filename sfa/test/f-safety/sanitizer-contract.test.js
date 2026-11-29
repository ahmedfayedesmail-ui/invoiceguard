// F: contract for the one sanitiser used by every export (CSV cell, plain text clean, markdown text). Runs against src/report/text.js when it exists
// (workstream D), else the v1 src/export.js. One implementation only: a failure here is fixed in that one place.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { ROOT } from './helpers.js';
import { defer } from '../g-quality/harness/defer.mjs';
const mod = await import(existsSync(ROOT + 'src/report/text.js') ? '../../src/report/text.js' : '../../src/export.js');
const { csvCell, clean, mdText } = mod;
// R1-R4 are fixed in workstream D's src/report/text.js. Until that file is merged here they stay todo; once it exists they are real tests.
const WAIT = existsSync(ROOT + 'src/report/text.js') ? false : 'waits for src/report/text.js (workstream D)';
const INVIS = ['\u061c', '\u2060', '\u00ad', '\u180e', '\u3164', '\u034f', '\ufe0f', '\u200b', '\u200e', '\u202e', '\u2066', '\ufeff', '\u00a0', '\u2028'];
const cp = (c) => 'U+' + c.codePointAt(0).toString(16).padStart(4, '0');

test('R1 a formula hidden behind any invisible, joiner, bidi or separator character is still neutralised in a CSV cell', { todo: WAIT }, () => {
  const live = [];
  for (const c of INVIS) for (const f of ['=1+1', '+1+1', '-1+1', '@A1']) { const o = csvCell(c + f).replace(/^"/, ''); if (/^[\s\u00a0\u2028\u2029\ufeff\u200b-\u200f\u061c\u2060-\u2064\u00ad\u180e\u3164\u034f\ufe0f]*[=+\-@]/.test(o) && !/^-?\d/.test(o)) live.push(cp(c) + f); }
  assert.deepEqual(live, []);
});
test('R2 a number written with a decimal comma stays one CSV cell (a comma-decimal settlement file must not shift evidence columns)', { todo: WAIT }, () => {
  const row = ['a', csvCell('-11,00'), 'b'].join(','); const n = (row.match(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/g) || []).length;
  assert.equal(n, 2, 'row split into ' + (n + 1) + ' cells: ' + row);
});
test('R3 a settlement amount with thousands separators ("-1.234,56", "1,234.56") is not altered in the evidence CSV (apart from quoting)', { todo: WAIT }, () => {
  for (const v of ['-1.234,56', '-1,234.56', '(12.50)', '12.50-']) assert.ok(!csvCell(v).replace(/^"|"$/g, '').startsWith("'") || !/^[(\d]/.test(v) && v.startsWith('-') === false, v + ' -> ' + csvCell(v));
});
test('R4 clean() removes line and paragraph separators and NEL, which some CSV and text readers treat as a row break', { todo: WAIT }, () => {
  for (const c of ['\u0085', '\u2028', '\u2029']) assert.ok(!clean('a' + c + 'b').includes(c), cp(c) + ' kept');
});
test('R5 mdText turns every HTML and Markdown construct from file data into plain text (no tag, image, link, reference, code span, entity decoding)', () => {
  if (!mdText) defer('waits for the report text module (workstream D)'); // v1 export.js has no markdown escaper (that is hole S-2)
  const evil = ['<img src=http://x/p.png>', '![i](http://x/q.png)', '[a](javascript:alert(1))', '[ref]: http://x/r.png', '`x`', '<http://x>', '&lt;img src=x&gt;', '&#60;img src=x&#62;', '\\<img src=x>', '<!-- c -->', '![x][y]', '<a href="http://x">y</a>', '<script>alert(1)</script>', '<svg onload=alert(1)>'];
  // The property that matters is "no live link, image, reference or tag in a Markdown renderer". Parentheses, the bang and # are deliberately NOT escaped: they cannot start a link or image
  // without a bracket, and every bracket is escaped, so they stay readable. A bare URL that a GFM renderer would make clickable is a different threat, covered by S6.1 (dataText strips file URLs before they reach report.md).
  // This repo has no Markdown renderer (no new dependencies), so the test asserts the escape set; the renderer check itself is docs/ws/f/md-render-check.py, run by hand: 22 hostile inputs through markdown-it (CommonMark), 0 live constructs.
  for (const e of evil) { const o = mdText(e, 400);
    assert.ok(!/(^|[^\\])[<>]/.test(o.replace(/&[lg]t;/g, '')), 'raw angle bracket: ' + o);
    assert.ok(!/(^|[^\\])[\[\]`*_|~]/.test(o), 'unescaped markdown character: ' + o);
    assert.ok(!/(^|[^&])&(?!amp;|lt;|gt;)/.test(o), 'entity can decode: ' + o); }
  for (const c of '[]`*_|~\\') assert.equal(mdText('a' + c + 'b', 40), 'a\\' + c + 'b', 'the character ' + c + ' must be escaped');
  for (const c of '()!#') assert.equal(mdText('a' + c + 'b', 40), 'a' + c + 'b', 'the character ' + c + ' is deliberately left readable');
});
test('R6 mdText and clean keep the visible text readable (only meaning is removed): letters, digits, spaces and common punctuation pass through', () => {
  if (!mdText) defer('waits for the report text module (workstream D)'); assert.equal(mdText('SYN-SKU-002 per unit 3.95'), 'SYN-SKU-002 per unit 3.95'.replace(/[\\`*_{}[\]()#+!|~]/g, '\\$&'));
});
