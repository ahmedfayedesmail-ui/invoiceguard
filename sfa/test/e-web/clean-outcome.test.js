// Round 2, item 7: a file with no findings gets an honest scope: what ran, and what was not and cannot be checked. Never a verdict. Live, at phone width.
import test from 'node:test';
import assert from 'node:assert/strict';
import { withPage, skip, CLEAN } from './ux-fixes.test.js';
test('zero findings (live, 360px): a scope block follows the one sentence, says what ran and what was not checked, and does not scroll sideways', { timeout: 120000, skip }, async () => {
  await withPage({ width: 360, height: 800 }, async (page, { add, run }) => {
    await add('clean.txt', CLEAN); await run();
    const t = await page.$eval('#clean-scope', (e) => e.textContent);
    assert.match(t, /Checked: \d+ rules? ran/); assert.match(t, /Not checked/i);
    assert.match(t, /published rates/i); assert.match(t, /not a verdict|does not mean/i);
    assert.doesNotMatch(t.replace(/does not mean there are no errors/i, ''), /\b(clean|correct|fine|no errors|all good)\b/i, 'no verdict words: ' + t);
    assert.equal(await page.$eval('#readout > :nth-child(3)', (e) => e.id), 'clean-scope', 'directly after the one sentence');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1), 'no sideways scroll');
    await (await page.$('#readout')).screenshot({ path: '/downloads/clean-outcome-360.png' });
  });
});
test('a file with findings has no scope block', { timeout: 120000, skip }, async () => {
  await withPage({ width: 360, height: 800 }, async (page) => { await page.click('#demo'); await page.waitForSelector('#results-title', { timeout: 90000 }); assert.equal(await page.$('#clean-scope'), null); });
});
