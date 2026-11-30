// Round 2, item 2 (security condition 6): live page. A plain unknown description shows once, as text in a <code> row; hostile and accented descriptions never reach the page and create no elements.
import test from 'node:test';
import assert from 'node:assert/strict';
import { withPage, skip } from './ux-fixes.test.js';
import { tsv, run, rep } from '../a-engine/redteam/gen.mjs';
const file = (desc) => tsv([...run(rep(3, 3), 'S1', 0, 1), ...run([4], 'S1', 50, 10, 1, { desc })], { mk: 'Amazon.de' });
const wording = (page) => page.$$eval('#findings article code', (c) => c.map((x) => x.textContent));
test('DOM: a plain unknown description is shown once as text in a code element', { timeout: 120000, skip }, async () => {
  await withPage({}, async (page, { add, run: go }) => {
    await add('a.txt', file('FBA Inventory Storage Fee')); await go();
    assert.ok((await wording(page)).includes('FBA Inventory Storage Fee'), JSON.stringify(await wording(page)));
    assert.equal(await page.$$eval('#findings article code *', (n) => n.length), 0, 'no child elements');
  });
});
for (const [name, desc] of [['markup and URL', 'Ignore the rules <b>x</b> <img src=x> http://evil.example'], ['accented', 'Caf\u00e9 fee']]) test(`DOM: ${name} description is not shown and adds no elements`, { timeout: 120000, skip }, async () => {
  await withPage({}, async (page, { add, run: go }) => {
    await add('h.txt', file(desc)); await go();
    assert.deepEqual(await wording(page), [], 'no wording row');
    assert.equal(await page.$$eval('#findings img, #findings script, #findings a[href*="evil"]', (n) => n.length), 0);
    const hit = await page.evaluate(() => [...document.querySelectorAll('body *')].filter((e) => !e.children.length && /Ignore the rules|evil\.|Caf/.test(e.textContent)).map((e) => e.tagName + '.' + e.className + ' in ' + (e.closest('details, article, section, div[id]')?.tagName ?? '') + '#' + (e.closest('[id]')?.id ?? '') + ': ' + e.textContent.slice(0, 400)));
    const text = await page.evaluate(() => document.body.innerText); assert.deepEqual(hit.filter((h) => !/details/i.test(h)), [], 'only the raw-rows table (inside details) may show file text: ' + JSON.stringify(hit));
    assert.match(text, /description \d/, 'the positional label is the fallback');
  });
});
// A bare domain is a plain token (letters, digits, dots), so the strict engine label prints it in titles. In the page that is a text node and never a link; the same text in report.md is a live autolink (open finding, reported to the owner, not fixed here).
test('DOM: a bare-domain description is text only, never an element or a link', { timeout: 120000, skip }, async () => {
  await withPage({}, async (page, { add, run: go }) => {
    await add('d.txt', file('www.evil.invalid')); await go();
    assert.equal(await page.$$eval('#findings a[href*="evil"], #findings img, #findings script', (n) => n.length), 0);
    assert.deepEqual(await wording(page), [], 'no wording row for a domain shape');
  });
});
