// Security-approved design (round 2): inside report.md text, a run that looks like a host gets its dots
// escaped, so a viewer that fuzzy-links bare text cannot turn a seller's description into a link. One
// choke point (mdText in src/report/text.js); ids, CSV, report.json and the page are unchanged.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fuzzyLinks } from './fuzzy-link-model.mjs';
import { mdText } from '../../src/report/text.js';
import { runAudit } from '../../src/engine.js';
import { reportMarkdown } from '../../src/export.js';
import { tsv, run, rep } from '../a-engine/redteam/gen.mjs';
import * as goldenCases from '../integration/golden-cases.js';

// The viewer that matters is the one that turns bare text into a link; the model in fuzzy-link-model.mjs is
// deliberately stricter than the real thing, and it exists as a model because S6.1 allows no new devDependency.
const hrefs = fuzzyLinks;
const HOSTS = ['www.evil-example.com', 'evil-example.com', 'sub.evil-example.co.uk', 'evil-example.com/path', 'D7:evil-example.com:2026-10-10',
  // .md, .ht and .zip are real top-level domains, so a description of one of these would link if it were exempt
  'evil.md', 'evil.ht', 'evil.zip', 'EVIL.MD'];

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
  assert.deepEqual(hrefs('evil-example.com'), ['evil-example.com']);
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
    assert.deepEqual(hrefs(md), [], 'report.md carries a link for ' + evil + ': ' + hrefs(md).join(', '));
  }
});

test('every file-controlled value printed in report-md.js goes through mdText or a wrapper that uses it', () => {
  const src = readFileSync(new URL('../../src/report/report-md.js', import.meta.url), 'utf8');
  const FIELD = /\.(title|sku|formula|desc|description|feeLine|reason|message|why|note|text|confidence|doesNotProve|action|claimType|attach|deadlineText|windowNote|sourceNote|sentence)\b/;
  const WRAP = /\bmdText\s*\(/; // only mdText counts: skuText, titleText, dataText and the rest clean a value but leave a bare host linkable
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
  // Our own file names are escaped too (.txt and .md are not TLDs, but .md is, and one rule is safer than a list):
  // the visible text is identical, and no viewer links a line reference.
  assert.equal(mdText('settlement-1.txt:14'), 'settlement-1\\.txt:14');
  assert.equal(mdText('settlement-2.tx'), 'settlement-2\\.tx');
  assert.equal(mdText('evil-example.com.txt'), 'evil-example\\.com\\.txt');
});

test('the link model is strict: it links a host-like run in every shape a crafted file can use', () => {
  for (const v of ['evil-example.com', 'WWW.EVIL-EXAMPLE.COM', 'sub.evil-example.co.uk', 'evil-example.com/path', 'evil\uff0eexample.com', 'a.b.c.evil-example.com']) assert.ok(fuzzyLinks(v).length >= 1, v);
  assert.deepEqual(fuzzyLinks('evil\\.example\\.com'), [], 'an escaped dot is not a link');
});

test('no golden report.md carries a link: every case, scanned with the strict model', () => {
  const bad = [];
  for (const c of goldenCases.cases()) {
    const md = reportMarkdown(runAudit(c.input));
    const links = fuzzyLinks(md);
    if (links.length) bad.push(c.name + ': ' + links.slice(0, 4).join(' | '));
  }
  assert.deepEqual(bad, [], 'a golden report.md still carries a link:\n' + bad.join('\n'));
});

test('the model finds a host even when punctuation sits against it, and mdText escapes that same run', () => {
  const pins = ['x,evil.com', 'evil.com,next.com', '*evil.com*', 'x;evil.md', 'evil.com:8080', '[x](http://evil.com)'];
  for (const v of pins) {
    assert.ok(fuzzyLinks(v).length >= 1, 'the model must find the host in ' + v);
    assert.deepEqual(fuzzyLinks(mdText(v)), [], 'mdText must neutralise ' + v + ': ' + mdText(v));
  }
  for (const v of ['evil\u3002com', 'evil\uff0ecom', 'evil\uff61com', 'EVIL\uff0eMD']) {
    assert.ok(fuzzyLinks(v).length >= 1, v);
    assert.deepEqual(fuzzyLinks(mdText(v)), [], v + ' -> ' + mdText(v));
  }
});

test('end to end: an unchecked D10 entry with a host-shaped SKU carries no link in report.md', () => {
  const P = { 'order-id': '402-0000000-0000001', 'order-item-code': '1', 'amount-type': 'ItemPrice', 'amount-description': 'Principal', amount: '20.00', 'posted-date': '2026-10-05', quantity: 1 };
  for (const sku of ['evil.md', 'www.evil.invalid']) {
    const F = { ...P, sku, 'amount-type': 'ItemFees', 'amount-description': 'FBAPerUnitFulfillmentFee', amount: '-3.00' };
    const rows = [{ ...P, sku }, F, { ...P, sku, 'transaction-type': 'Refund', amount: '-20.00' }, { ...F, 'transaction-type': 'Refund', 'amount-description': 'SomeNewFeeName', amount: '3.00' }];
    const r = runAudit({ settlements: [tsv(rows)] });
    assert.ok(r.unchecked.some((u) => u.rule === 'D10' && u.sku === sku), 'the D10 unchecked entry carries the SKU: ' + sku);
    const md = reportMarkdown(r, {});
    assert.ok(md.includes(sku.replace(/\./g, '\\.')) || !md.includes(sku), 'the SKU is escaped or replaced by a placeholder, never raw: ' + sku);
    assert.deepEqual(fuzzyLinks(md), [], 'report.md carries a link for SKU ' + sku + ': ' + fuzzyLinks(md).join(', '));
  }
});
