// F: contract for the one sanitiser used by every export (CSV cell, plain text clean, markdown text). Runs against src/report/text.js when it exists
// (workstream D), else the v1 src/export.js. One implementation only: a failure here is fixed in that one place.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { ROOT } from './helpers.js';
const mod = await import(existsSync(ROOT + 'src/report/text.js') ? '../../src/report/text.js' : '../../src/export.js');
const { csvCell, clean, mdText } = mod;
const INVIS = ['\u061c', '\u2060', '\u00ad', '\u180e', '\u3164', '\u034f', '\ufe0f', '\u200b', '\u200e', '\u202e', '\u2066', '\ufeff', '\u00a0', '\u2028'];
const cp = (c) => 'U+' + c.codePointAt(0).toString(16).padStart(4, '0');

test('R1 a formula hidden behind any invisible, joiner, bidi or separator character is still neutralised in a CSV cell', { todo: 'src/report/text.js: CTRL misses U+061C, U+2060-2064, U+00AD, U+180E, U+3164, U+034F, U+FE0F; strip them in clean() or test the lead after removing all Cf/Mn-invisible characters' }, () => {
  const live = [];
  for (const c of INVIS) for (const f of ['=1+1', '+1+1', '-1+1', '@A1']) { const o = csvCell(c + f).replace(/^"/, ''); if (/^[\s\u00a0\u2028\u2029\ufeff\u200b-\u200f\u061c\u2060-\u2064\u00ad\u180e\u3164\u034f\ufe0f]*[=+\-@]/.test(o) && !/^-?\d/.test(o)) live.push(cp(c) + f); }
  assert.deepEqual(live, []);
});
test('R2 a number written with a decimal comma stays one CSV cell (a comma-decimal settlement file must not shift evidence columns)', { todo: 'src/report/text.js csvCell: the numeric branch returns the raw text unquoted; quote it when it contains a comma (CSV structure bug, not only security)' }, () => {
  const row = ['a', csvCell('-11,00'), 'b'].join(','); const n = (row.match(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/g) || []).length;
  assert.equal(n, 2, 'row split into ' + (n + 1) + ' cells: ' + row);
});
test('R3 a settlement amount with thousands separators ("-1.234,56", "1,234.56") is not altered in the evidence CSV (apart from quoting)', { todo: 'src/report/text.js NUMERIC does not accept thousands separators, so "-1.234,56" gets a leading apostrophe; accept the same shapes parseAmount accepts' }, () => {
  for (const v of ['-1.234,56', '-1,234.56', '(12.50)', '12.50-']) assert.ok(!csvCell(v).replace(/^"|"$/g, '').startsWith("'") || !/^[(\d]/.test(v) && v.startsWith('-') === false, v + ' -> ' + csvCell(v));
});
test('R4 clean() removes line and paragraph separators and NEL, which some CSV and text readers treat as a row break', { todo: 'src/report/text.js CTRL: add U+0085, U+2028, U+2029' }, () => {
  for (const c of ['\u0085', '\u2028', '\u2029']) assert.ok(!clean('a' + c + 'b').includes(c), cp(c) + ' kept');
});
test('R5 mdText turns every HTML and Markdown construct from file data into plain text (no tag, image, link, reference, code span, entity decoding)', () => {
  if (!mdText) return; // v1 export.js has no markdown escaper (that is hole S-2)
  const evil = ['<img src=http://x/p.png>', '![i](http://x/q.png)', '[a](javascript:alert(1))', '[ref]: http://x/r.png', '`x`', '<http://x>', '&lt;img src=x&gt;', '&#60;img src=x&#62;', '\\<img src=x>', '<!-- c -->', '![x][y]', '<a href="http://x">y</a>', '<script>alert(1)</script>', '<svg onload=alert(1)>'];
  for (const e of evil) { const o = mdText(e, 400); assert.ok(!/(^|[^\\])[<>]/.test(o.replace(/&[lg]t;/g, '')), 'raw angle bracket: ' + o); assert.ok(!/(^|[^\\])[\[\]()!`]/.test(o), 'unescaped markdown: ' + o); assert.ok(!/(^|[^&])&(?!amp;|lt;|gt;)/.test(o), 'entity can decode: ' + o); }
});
test('R6 mdText and clean keep the visible text readable (only meaning is removed): letters, digits, spaces and common punctuation pass through', () => {
  if (!mdText) return; assert.equal(mdText('SYN-SKU-002 per unit 3.95'), 'SYN-SKU-002 per unit 3.95'.replace(/[\\`*_{}[\]()#+!|~]/g, '\\$&'));
});
