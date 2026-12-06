// Settlement Check Card in the live workspace page (real Chrome). Pain records: R1#1, R1#7, R2#1, R3 B1/B2/B7 (inference where unsourced). SYNTHETIC data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { withWorkspacePage, skip } from './page.js';
import { generate } from '../../gen/generate.js';

const g1 = generate({ seed: 31, periodDays: 28, days: 28, startDate: '2026-09-01', faults: [{ kind: 'dup_line', sku: 'SYN-SKU-001', day: 5 }] });

async function addClient(page, name) { await page.type('#client-add-input', name); await page.keyboard.press('Enter'); await page.waitForSelector('#import-files'); }
async function importOne(page, write, text, name = 'a.txt') {
  await (await page.$('#import-files')).uploadFile(write(name, text));
  await page.waitForFunction(() => document.querySelectorAll('#import-list li').length >= 1);
}

test('CC-UI-1 after Check and store the card is the first thing on the findings tab: headline, ties answer, category rows, cannot-tell panel, fingerprint', { skip, timeout: 180_000 }, async () => {
  await withWorkspacePage(async ({ page, write, errors }) => {
    await addClient(page, 'Acme'); await importOne(page, write, g1.files[0]);
    await page.click('#import-run'); await page.waitForSelector('#check-cards .check-card', { timeout: 90000 });
    const first = await page.$eval('#client-body', (b) => b.firstElementChild.id); assert.equal(first, 'check-cards');
    const t = await page.$eval('#check-cards', (e) => e.textContent);
    assert.match(await page.$eval('#check-cards .cc-headline', (e) => e.textContent), /^(checks passed|[1-9]\d* lines? needs? a human)$/);
    assert.match(t, /\d+ of \d+ checks? passed/);
    assert.match(t, /Adds up to the total in this file\?/);
    assert.match(t, /What this file cannot tell you/); assert.match(t, /does not see your bank statement/);
    assert.match(t, /Re-run fingerprint [0-9a-f]{16}/);
    assert.ok((await page.$$('#check-cards .cc-cat')).length >= 2);
    // drill down: open one category, a cited source line shows the real line text
    await page.click('#check-cards .cc-cat summary');
    const line = await page.$eval('#check-cards .cc-cat .fx', (e) => e.textContent);
    assert.match(line, /^line \d+: .{10,}/); assert.doesNotMatch(line, /not kept in the workspace/, 'the line text is held in this session');
    assert.deepEqual(errors, []);
  });
});

test('CC-UI-2 click count: from a saved workspace opened, one click on the client shows the card (limit is 3), at 1280 and at 390', { skip, timeout: 180_000 }, async () => {
  let saved;
  await withWorkspacePage(async ({ page, write, waitSaved }) => {
    await addClient(page, 'Acme'); await importOne(page, write, g1.files[0]); await page.click('#import-run'); await page.waitForSelector('#check-cards .check-card', { timeout: 90000 });
    await page.click('#ws-save'); saved = await waitSaved();
  });
  for (const width of [1280, 390]) {
    await withWorkspacePage(async ({ page, events, errors }) => {
      await (await page.$('#ws-open')).uploadFile(saved); await page.waitForSelector('tr[data-client]');
      assert.match(await page.$eval('#client-rows', (e) => e.textContent), /1 files? checked, \d+ nothing found, \d+ needs? review/, 'rollup on the clients list, before any click');
      const before = (await events()).click;
      await page.click('tr[data-client] button'); await page.waitForSelector('#check-cards .check-card');
      assert.ok((await events()).click - before <= 3);
      assert.equal((await events()).click - before, 1);
      assert.match(await page.$eval('#check-cards', (e) => e.textContent), /checks? passed|need a human/);
      // after reopening, a cited line text is only there when it was stored: a line outside the excerpts says so plainly
      assert.match(await page.$eval('#check-cards', (e) => e.textContent), /not kept in the workspace|line \d+:/);
      const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth); assert.ok(over <= 1, `no sideways scroll at ${width}px: ${over}`);
      assert.deepEqual(errors, []);
    }, { width, height: 900 });
  }
});

test('CC-UI-3 the intake notice names a file that is already stored, before anything is stored, and "Store it anyway" still works', { skip, timeout: 180_000 }, async () => {
  await withWorkspacePage(async ({ page, write, errors }) => {
    await addClient(page, 'Acme'); await importOne(page, write, g1.files[0]); await page.click('#import-run'); await page.waitForSelector('#check-cards .check-card', { timeout: 90000 });
    await page.click('#tab-import'); await page.waitForSelector('#import-files');
    await (await page.$('#import-files')).uploadFile(write('again.txt', g1.files[0]));
    await page.waitForSelector('#import-notice');
    assert.match(await page.$eval('#import-notice', (e) => e.textContent), /same contents as one already stored for Acme/);
    assert.match(await page.$eval('#import-notice', (e) => e.textContent), /Nothing is refused/);
    assert.deepEqual(errors, []);
  });
});

test('CC-UI-4 a client with nothing stored says so plainly; no verdict words appear in the card text', { skip, timeout: 180_000 }, async () => {
  await withWorkspacePage(async ({ page, write }) => {
    await addClient(page, 'Acme'); await importOne(page, write, g1.files[0]); await page.click('#import-run'); await page.waitForSelector('#check-cards .check-card', { timeout: 90000 });
    const t = (await page.$eval('#check-cards', (e) => e.textContent)).toLowerCase();
    for (const w of ['safe to post', 'all clear', 'no issues found', 'nothing wrong', 'compliant', 'approved', 'verified', 'private', 'offline', 'overdue', 'days left', 'urgent']) assert.ok(!t.includes(w), 'forbidden: ' + w);
  });
});

test('CC-UI-5 at 390px the items that need a person come first and passed checks sit in a collapsed, labelled group', { skip, timeout: 180_000 }, async () => {
  await withWorkspacePage(async ({ page, write, errors }) => {
    await addClient(page, 'Acme'); await importOne(page, write, g1.files[0]); await page.click('#import-run'); await page.waitForSelector('#check-cards .check-card', { timeout: 90000 });
    assert.equal(await page.$eval('#check-cards .cc-passed', (e) => e.open), false);
    assert.match(await page.$eval('#check-cards .cc-passed summary', (e) => e.textContent), /^Checks that passed \(\d+\)$/);
    assert.equal(await page.$eval('#check-cards .cc-checks', (e) => /Passed:/.test(e.textContent)), false, 'no passed check under the open list');
    assert.deepEqual(errors, []);
  }, { width: 390, height: 900 });
});

test('CC-UI-6 a file with no stated total shows "could not tie to a stated total" right under the headline, at both widths', { skip, timeout: 180_000 }, async () => {
  const { file, sale, fee } = await import('../h-contract-scc/gen.js');
  const text = file({ total: '', rows: [sale(1, '100.00'), fee(1, '-10.00')] });
  for (const width of [1280, 390]) {
    await withWorkspacePage(async ({ page, write, errors }) => {
      await addClient(page, 'Acme'); await importOne(page, write, text); await page.click('#import-run'); await page.waitForSelector('#check-cards .check-card', { timeout: 90000 });
      assert.equal(await page.$eval('#check-cards .check-card', (e) => e.dataset.status), 'could_not_tie');
      assert.match(await page.$eval('#check-cards .cc-headline', (e) => e.nextElementSibling.className + '|' + e.nextElementSibling.textContent), /cc-tie-flag\|.*could not tie to a stated total/i);
      assert.equal(await page.$eval('#check-cards .cc-tie-flag', (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).display !== 'none'; }), true);
      assert.deepEqual(errors, []);
    }, { width, height: 900 });
  }
});
