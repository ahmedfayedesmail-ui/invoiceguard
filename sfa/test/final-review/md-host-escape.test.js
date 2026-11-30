// Security-approved design (round 2): inside report.md text, a run that looks like a host gets its dots
// escaped, so a viewer that fuzzy-links bare text cannot turn a seller's description into a link. One
// choke point (mdText in src/report/text.js); ids, CSV, report.json and the page are unchanged.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import MarkdownIt from 'markdown-it';
import { mdText } from '../../src/report/text.js';
import { runAudit } from '../../src/engine.js';
import { reportMarkdown } from '../../src/export.js';
import { tsv, run, rep } from '../a-engine/redteam/gen.mjs';

// linkify on: the viewer that matters, the one that turns bare text into a link.
const linky = new MarkdownIt({ html: true, linkify: true, typographer: false });
const hrefs = (s) => [...linky.render(s).matchAll(/<a\s[^>]*href="([^"]*)"/gi)].map((m) => m[1]);
const HOSTS = ['www.evil-example.com', 'evil-example.com', 'sub.evil-example.co.uk', 'evil-example.com/path', 'D7:evil-example.com:2026-10-10'];

test('mdText escapes the dots of every host shape, and what it returns links nowhere', () => {
  const want = {
    'www.evil-example.com': 'www\\.evil-example\\.com',
    'evil-example.com': 'evil-example\\.com',
    'sub.evil-example.co.uk': 'sub\\.evil-example\\.co\\.uk',
    'D7:evil-example.com:2026-10-10': 'D7:evil-example\\.com:2026-10-10', // the id keeps its colons and its date
  };
  for (const h of HOSTS) {
    const got = mdText(h);
    if (want[h]) assert.equal(got, want[h], h);
    assert.match(got, /\\\./, 'no dot escaped for ' + h);
    assert.deepEqual(hrefs(got), [], 'a link survived for ' + h + ': ' + got);
  }
  assert.match(mdText('evil-example.com/path'), /^evil-example\\\.com\/path/);
  // The control: the same words without the escape are exactly what a fuzzy-linkify viewer links, so the
  // assertion above is testing something real.
  assert.deepEqual(hrefs('evil-example.com'), ['http://evil-example.com']);
});

test('one pass never produces a double escape, and the visible characters stay', () => {
  const once = mdText('see www.evil-example.com now');
  assert.ok(!/\\\\\./.test(once), once);
  assert.equal(once.match(/\\\./g).length, 2, once);
  assert.equal(once.replace(/\\/g, ''), 'see www.evil-example.com now');
});

test('report.md from a file-controlled description has no autolink, with and without www', () => {
  for (const evil of ['www.evil.invalid', 'evil.invalid']) {
    const r = runAudit({ settlements: [tsv([...run(rep(3, 3), 'S1', 0, 1), ...run([4, 4], 'S1', 50, 10, 1, { desc: evil })], { mk: 'Amazon.de' })] });
    const md = reportMarkdown(r, {});
    assert.ok(md.includes('evil\\.invalid'), 'the text is still there, escaped: ' + evil);
    // The only link report.md may carry is our own word "report.md", which no viewer resolves to anything real.
    const bad = hrefs(md).filter((h) => !/^http:\/\/report\.md$/.test(h));
    assert.deepEqual(bad, [], 'report.md carries a link for ' + evil + ': ' + bad.join(', '));
  }
});

test('every file-controlled value printed in report-md.js goes through mdText or a wrapper that uses it', () => {
  const src = readFileSync(new URL('../../src/report/report-md.js', import.meta.url), 'utf8');
  const FIELD = /\.(title|sku|formula|desc|description|feeLine|reason|message|why|note|text|confidence|doesNotProve|action|claimType|attach|deadlineText|windowNote|sourceNote|sentence)\b/;
  const WRAP = /\b(mdText|skuText|titleText|idToken|dataText|quotedNote)\s*\(/;
  const bad = []; let wrapped = 0;
  for (const [i, line] of src.split('\n').entries()) {
    for (const m of line.matchAll(/\$\{([^}]*)\}/g)) {
      if (!FIELD.test(m[1])) continue;
      if (WRAP.test(m[1])) { wrapped++; continue; }
      bad.push(`${i + 1}: ${m[1].trim().slice(0, 140)}`);
    }
  }
  assert.ok(wrapped >= 15, 'the guard read only ' + wrapped + ' wrapped values, so it is no longer reading the file');
  assert.deepEqual(bad, [], 'file-controlled values printed without mdText:\n' + bad.join('\n'));
});

test('dotted SKUs, versions and order refs stay readable', () => {
  for (const v of ['AB.CD-123', '402-1000001-1234567', 'Fee v1.5', 'ABC.123', 'SKU-1.2.3']) assert.equal(mdText(v), v, v);
  // Our own file names are not hosts: a line reference keeps its full name.
  assert.equal(mdText('settlement-1.txt:14'), 'settlement-1.txt:14');
  assert.equal(mdText('settlement-2.tx'), 'settlement-2.tx'); // a list of refs can end mid-name
  assert.equal(mdText('evil-example.com.txt'), 'evil-example\\.com.txt'); // but a host in front of one is still escaped
});
