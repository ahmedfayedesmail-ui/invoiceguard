// The confirmation surface, clicked: a person runs the check on two files that carry one settlement, the page says the settlement is
// held and shows which files carry it and what the split is, the person confirms the set with a typed reason, the check runs again over
// the same kept files with that confirmation applied, and the figures the page shows are the engine's. Then the person withdraws it and
// the figures are held again. Both sides of the same human act, on the page.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CHROME, ROOT } from '../f-safety/helpers.js';

const A = join(ROOT, 'test/b-ingest/corpus/uk-gbp-split-a.tsv');
const B = join(ROOT, 'test/b-ingest/corpus/uk-gbp-split-b.tsv');

test('CONFIRM-UI-1 confirm a held settlement on the page, see the engine\'s figures, then withdraw and see them held again', { timeout: 180000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sfa-confirm-'));
  const b = spawnSync(process.execPath, [join(ROOT, 'src/server/bootstrap.mjs'), '--dir', dir, '--org', 'Haddad Trading', '--display', 'owner'], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(b.status, 0, b.stderr);
  const password = /one-time password[^:]*:\s*(\S+)/.exec(b.stdout)?.[1];
  assert.ok(password, 'no one-time password: ' + b.stdout);
  const proc = spawn(process.execPath, [join(ROOT, 'src/server/serve.mjs'), '--dir', dir, '--port', '0'], { cwd: ROOT, encoding: 'utf8' });
  let out = '';
  const url = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('no URL: ' + out)), 30000);
    proc.stdout.on('data', (d) => { out += d; const m = /running at (http:\/\/\S+)/.exec(out); if (m) { clearTimeout(timer); resolve(m[1]); } });
    proc.stderr.on('data', (d) => { out += d; });
    proc.on('exit', (code) => { clearTimeout(timer); reject(new Error('serve exited ' + code + ': ' + out)); });
  });
  const puppeteer = (await import('puppeteer-core')).default;
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox'] });
  const page = await browser.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  const text = () => page.evaluate(() => document.body.innerText);
  const submit = async (sel) => { await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle0' }), page.click(sel)]); };
  try {
    await page.goto(url + '/login', { waitUntil: 'networkidle0' });
    await page.type('#displayId', 'owner'); await page.type('#password', password);
    await submit('button[type=submit]');
    await page.goto(url + '/admin/clients', { waitUntil: 'networkidle0' });
    await page.type('#client-id', 'c1'); await page.type('#client-name', 'Alpha'); await submit('form[action="/admin/clients"] button[type=submit]');

    // The check, over the two files that carry one settlement.
    await page.goto(url + '/admin/clients/c1', { waitUntil: 'networkidle0' });
    const box = await page.$('#settlement-files');
    assert.ok(box, 'the client page offers no settlement file box');
    await box.uploadFile(A, B);
    await submit('form[action="/admin/clients/c1/check"] button[type=submit]');

    const held = await text();
    assert.match(held, /Confirm the file set for a settlement/, 'the page offers no way to confirm a held settlement');
    assert.match(held, /Settlement 10000011/, 'the page does not name the settlement that is held');
    assert.match(held, /settlement-1\.txt/, 'the page does not name the files that carry the settlement');
    assert.match(held, /settlement-2\.txt/, 'the page does not name the second file');
    assert.match(held, /What the split is/, 'the page does not say what the split is');
    assert.match(held, /1 and 2/, 'the page does not say which files carry the settlement');
    assert.match(held, /unverified file/, 'the findings do not show the figure as held before the confirmation');
    assert.match(held, /Confirming says these files are all of this settlement/, 'the page does not say what confirming means');
    assert.match(held, /It confirms no figure/, 'the page does not say a confirmation confirms no figure');

    // The confirmation, with a typed reason.
    await page.type('#confirm-reason', 'These two files are the whole settlement for this period.');
    await submit('form[action="/admin/clients/c1/confirm"] button[type=submit]');
    const confirmed = await text();
    assert.match(confirmed, /Confirmation recorded/, 'the page does not confirm that the confirmation was recorded');
    assert.match(confirmed, /the figures below are what the engine returned/, 'the page does not say the figures came from the engine');
    assert.match(confirmed, /Confirmed by owner on/, 'the page does not show who confirmed and when');
    assert.match(confirmed, /Withdraw this confirmation/, 'the page offers no way to withdraw a confirmation');
    assert.match(confirmed, /listing only/, 'the figure the engine reports after the confirmation is not on the page');
    assert.match(confirmed, /with the recorded confirmation applied/, 'the note on the record does not say the re-run had the confirmation applied');
    assert.doesNotMatch(confirmed, /unverified file/, 'the figure is still held after a confirmation');

    // The withdrawal: a new line in the record, and the figures held again.
    await page.type('#withdraw-reason', 'I confirmed the wrong pair of files.');
    await submit('form[action="/admin/clients/c1/confirm"] button[type=submit]');
    const withdrawn = await text();
    assert.match(withdrawn, /Withdrawal recorded/, 'the page does not confirm that the withdrawal was recorded');
    assert.match(withdrawn, /unverified file/, 'the figure is not held again after the withdrawal');
    assert.doesNotMatch(withdrawn, /listing only/, 'the figure stayed unlocked after the withdrawal');
    assert.match(withdrawn, /Confirm these files are the whole settlement/, 'the page does not offer the confirmation again after a withdrawal');
    // The note on the record has to follow the re-run that actually happened: after a withdrawal the confirmation is not applied, so the
    // record cannot keep saying it was. Two sentences on one page disagreeing about how the figures were produced is a wrong statement.
    assert.match(withdrawn, /with the withdrawal applied/, 'the note on the record does not say the re-run ran without the confirmation');
    assert.doesNotMatch(withdrawn, /with the recorded confirmation applied/, 'the note on the record still says the confirmation was applied after it was withdrawn');
    assert.deepEqual(errors, [], 'the page threw');
  } finally { await browser.close(); proc.kill('SIGTERM'); }
});
