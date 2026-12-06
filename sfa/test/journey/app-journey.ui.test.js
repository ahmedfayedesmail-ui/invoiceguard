// One journey, clicked, through the real app: sign in, add a client, upload the seller's files, run the check, read the findings and
// the money, record a decision on every finding, send the period for review, try to approve your own work and be refused, invite a
// second person, have them sign in and sign the period off, and take the client record out.
// Every step is a real form in Chrome against the real server, not a call to the route table.
// The settlement confirmation is the last step the app gained a surface for: JOURNEY-2 walks it by clicking, both sides of it, and fails if
// the surface goes away again.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { generate } from '../../gen/generate.js';
import { CHROME, ROOT } from '../f-safety/helpers.js';

const CLIENT = 'c1';
const REVIEWER = 'omar';
const REVIEWER_PASSWORD = 'a-long-enough-password-1';
const FAULTS = [{ kind: 'fee_step', sku: 'SYN-SKU-002', day: 30, newFee: 800 }];
// The generator keeps its own ledger, worked out from the rows it wrote and not by the engine. It is the outside number this test holds
// the app's money against: one fee step on SYN-SKU-002, 125.55 USD over 16 rows.
const GEN = generate({ seed: 77, skus: 6, days: 56, currency: 'USD', marketplace: 'Amazon.com (SYNTHETIC)', faults: FAULTS });

const S = {};
const submit = async (page, selector) => { await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle0' }), page.click(selector)]); };
const bodyText = (page) => page.evaluate(() => document.body.innerText);

const bootServer = async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sfa-journey-'));
  const b = spawnSync(process.execPath, [join(ROOT, 'src/server/bootstrap.mjs'), '--dir', dir, '--org', 'Haddad Trading', '--display', 'owner'], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(b.status, 0, 'bootstrap failed: ' + b.stderr);
  const password = /one-time password[^:]*:\s*(\S+)/.exec(b.stdout)?.[1];
  assert.ok(password, 'bootstrap printed no one-time password: ' + b.stdout);
  const proc = spawn(process.execPath, [join(ROOT, 'src/server/serve.mjs'), '--dir', dir, '--port', '0'], { cwd: ROOT, encoding: 'utf8' });
  let out = '';
  const url = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('serve did not print a URL: ' + out)), 30000);
    proc.stdout.on('data', (d) => { out += d; const m = /running at (http:\/\/\S+)/.exec(out); if (m) { clearTimeout(timer); resolve(m[1]); } });
    proc.stderr.on('data', (d) => { out += d; });
    proc.on('exit', (code) => { clearTimeout(timer); reject(new Error('serve exited ' + code + ': ' + out)); });
  });
  return { dir, proc, url, password };
};

const signIn = async (page, displayId, password) => {
  await page.goto(S.url + '/login', { waitUntil: 'networkidle0' });
  await page.type('#displayId', displayId); await page.type('#password', password);
  await submit(page, 'button[type=submit]');
  const home = await bodyText(page);
  assert.match(home, /InvoiceGuard/, `sign-in as ${displayId} did not reach the admin page: ` + home.slice(0, 200));
  assert.match(home, new RegExp('Signed in as ' + displayId, 'i'), `the page does not name ${displayId} as the person signed in`);
};

test.before(async () => {
  Object.assign(S, await bootServer());
  const puppeteer = (await import('puppeteer-core')).default;
  S.browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox'] });
  S.page = await S.browser.newPage();
  S.errors = []; S.page.on('pageerror', (e) => S.errors.push(e.message));
  await signIn(S.page, 'owner', S.password);
});

test.after(async () => { try { await S.browser?.close(); } finally { S.proc?.kill('SIGTERM'); } });

test('JOURNEY-1 one click path: client, files, check, findings, decision, review, refusal, sign-off, record', { timeout: 240000 }, async () => {
  const page = S.page;

  // 1. Add a client through the form.
  await page.goto(S.url + '/admin/clients', { waitUntil: 'networkidle0' });
  await page.type('#client-id', CLIENT); await page.type('#client-name', 'Alpha');
  await submit(page, 'form[action="/admin/clients"] button[type=submit]');
  assert.match(await bodyText(page), /Saved: Alpha\./, 'the client was not added');

  // 2. Upload the seller's files on the client's own page and run the check there.
  await page.goto(S.url + '/admin/clients/' + CLIENT, { waitUntil: 'networkidle0' });
  assert.match(await bodyText(page), /No check has been run for this client yet/, 'a fresh client page does not say there is no check yet');
  const settlementPaths = GEN.files.map((t, i) => { const f = join(S.dir, `settlement-${i + 1}.csv`); writeFileSync(f, t); return f; });
  const previewPath = join(S.dir, 'fee-preview.csv'); writeFileSync(previewPath, GEN.feePreview);
  await (await page.$('#settlement-files')).uploadFile(...settlementPaths);
  await (await page.$('#preview-file')).uploadFile(previewPath);
  await submit(page, 'form[action="/admin/clients/' + CLIENT + '/check"] button[type=submit]');

  const afterCheck = await bodyText(page);
  const m = /Check finished: (\d+) findings? from (\d+) files?\./.exec(afterCheck);
  assert.ok(m, 'the page did not report a finished check: ' + afterCheck.slice(0, 400));
  const findings = Number(m[1]); const filesUsed = Number(m[2]);
  assert.equal(filesUsed, GEN.files.length, 'the check did not read every settlement file that was uploaded');
  assert.ok(findings > 0, 'the check produced no findings, so the rest of the journey would prove nothing');

  // 3. The money the check found, on the page: one column per bucket, each currency on its own, against the generator's own ledger.
  const ledgerMoney = GEN.ledger.filter((l) => l.kind === 'fee_step').reduce((a, l) => a + l.money, 0);
  assert.ok(ledgerMoney > 0, 'the generator ledger holds no money, so the money check would prove nothing');
  assert.match(afterCheck, /The money this check found/, 'the page does not show what the check found in money');
  assert.ok(afterCheck.includes('USD ' + ledgerMoney.toFixed(2)), `the page's money table does not show the ledger's ${ledgerMoney.toFixed(2)} USD`);

  // 4. Read the findings: one row per finding, each with a rule in words, a state, and an amount or the reason there is none.
  const rows = await page.$$eval('table', (ts) => { const t = ts.find((x) => x.innerText.includes('Amount')); return t ? [...t.querySelectorAll('tbody tr')].map((tr) => tr.innerText) : []; });
  assert.equal(rows.length, findings, `the page shows ${rows.length} rows for ${findings} findings`);
  for (const row of rows) assert.match(row, /(USD [\d,]+\.\d\d|no amount \(the check recorded none\))/, 'a finding row shows neither an amount nor the reason there is none: ' + row);

  // 5. Record a decision on every finding through the form.
  const keys = await page.$$eval('#decide-findingKey option', (os) => os.map((o) => o.value));
  assert.ok(keys.length >= findings, 'the decision form does not offer every finding');
  for (const key of keys) {
    await page.select('#decide-findingKey', key);
    await page.select('#decide-action', 'accept');
    await page.type('#decide-reason', 'Read the lines behind this finding and checked them against the settlement file.');
    await submit(page, 'form[action="/admin/clients/' + CLIENT + '/decisions"] button[type=submit]');
    assert.match(await bodyText(page), /Recorded\. The decision is in the record\./, 'the decision for ' + key + ' was not recorded');
  }

  // 6. Send the period for review.
  assert.match(await bodyText(page), /Ready to send for review\./, 'the page does not say the period is ready to send for review');
  await page.select('#signoff-action', 'request_review');
  await submit(page, 'form[action="/admin/clients/' + CLIENT + '/signoff"] button[type=submit]');
  assert.match(await bodyText(page), /Sign-off recorded: request review\./, 'the request for review was not recorded');
  assert.match(await bodyText(page), /Ready for review\./, 'the page does not say the period is ready for review');

  // 7. The same person who prepared it tries to approve it, and the app refuses: approving your own work needs the explicit switch.
  await page.goto(S.url + '/admin/clients/' + CLIENT, { waitUntil: 'networkidle0' });
  await page.select('#signoff-action', 'sign_off');
  await submit(page, 'form[action="/admin/clients/' + CLIENT + '/signoff"] button[type=submit]');
  const refused = await bodyText(page);
  assert.match(refused, /Approving your own work needs an explicit self-approval permission/, 'the app did not refuse a self-approval: ' + refused.slice(0, 400));
  assert.match(refused, /Nothing was recorded/, 'the refusal does not say that nothing was recorded');

  // 8. Invite a second person who may approve, through the form, and take the one-time link the page shows.
  await page.goto(S.url + '/admin/users/new', { waitUntil: 'networkidle0' });
  await page.type('#displayId', REVIEWER);
  await page.select('#roleId', 'reviewer');
  await page.type('#scopeId', CLIENT);
  await submit(page, 'form[action="/admin/invites"] button[type=submit]');
  const inviteText = await bodyText(page);
  assert.match(inviteText, /Give this link to the person once/, 'the invitation page did not show a one-time link: ' + inviteText.slice(0, 300));
  const invitePath = await page.$eval('a[href^="/invite?token="]', (a) => a.getAttribute('href'));

  // 9. The invited person sets their own password in their own browser, then signs in.
  const ctx = await S.browser.createBrowserContext();
  const p2 = await ctx.newPage();
  S.errors2 = []; p2.on('pageerror', (e) => S.errors2.push(e.message));
  await p2.goto(S.url + invitePath, { waitUntil: 'networkidle0' });
  await p2.type('#password', REVIEWER_PASSWORD); await p2.type('#confirm', REVIEWER_PASSWORD);
  await submit(p2, 'form[action="/invite"] button[type=submit]');
  assert.match(await bodyText(p2), /Your password is set/, 'the invited person could not set a password');
  await signIn(p2, REVIEWER, REVIEWER_PASSWORD);

  // 10. The reviewer opens the same client and signs the period off.
  await p2.goto(S.url + '/admin/clients/' + CLIENT, { waitUntil: 'networkidle0' });
  assert.match(await bodyText(p2), /Ready for review\./, 'the reviewer does not see the period as ready for review');
  await p2.select('#signoff-action', 'sign_off');
  await submit(p2, 'form[action="/admin/clients/' + CLIENT + '/signoff"] button[type=submit]');
  const signedText = await bodyText(p2);
  assert.match(signedText, /Sign-off recorded: sign off\./, 'the reviewer could not sign the period off: ' + signedText.slice(0, 400));
  assert.match(signedText, /Signed off\./, 'the page does not show the period as signed off');
  await ctx.close();

  // 11. Take the client record out by clicking the link a person clicks, and hold it against the page and the ledger.
  await page.goto(S.url + '/admin/clients/' + CLIENT, { waitUntil: 'networkidle0' });
  await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle0' }), page.click('a[href="/api/clients/' + CLIENT + '/export"]')]);
  const rec = JSON.parse(await bodyText(page));
  assert.equal(rec.format, 'sfa-client-record.v1');
  assert.equal(rec.findings.length, findings, 'the record holds a different number of findings from the page');
  assert.equal(rec.decisions.length, keys.length, 'the record does not hold every decision that was recorded');
  assert.ok(rec.decisions.every((d) => /Read the lines behind this finding/.test(String(d.reason))), 'a decision lost the reason that was typed');
  assert.ok(rec.signoff.events.some((e) => e.action === 'request_review'), 'the record does not hold the request for review');
  const signEvent = rec.signoff.events.find((e) => e.action === 'sign_off');
  assert.ok(signEvent, 'the record does not hold the sign-off');
  assert.equal(signEvent.state, 'signed_off', 'the sign-off in the record is not the signed-off state');
  // Money truth, two sides: every figure the check recorded is in the record as its own number, and the record carries no total at all.
  const withMoney = rec.findings.filter((f) => f.money != null);
  const without = rec.findings.filter((f) => f.money == null);
  assert.ok(withMoney.length > 0, 'the record carries no figure, so the money half of this journey would prove nothing');
  assert.ok(without.length > 0, 'every finding carries a figure, so the missing-amount half of this journey would prove nothing');
  for (const f of withMoney) assert.equal(typeof f.money, 'number', 'a finding figure is not a number: ' + JSON.stringify(f));
  const noAmountCells = (afterCheck.match(/no amount \(the check recorded none\)/g) ?? []).length;
  assert.equal(noAmountCells, without.length, `the page names a missing amount on ${noAmountCells} findings where the record holds ${without.length}`);
  for (const f of withMoney) assert.ok(afterCheck.includes(f.currency + ' ' + Number(f.money).toFixed(2)), `the page does not show ${f.currency} ${f.money}, which the record holds`);
  const claimable = withMoney.filter((f) => f.state === 'claimable').reduce((a, f) => a + f.money, 0);
  assert.equal(Math.round(claimable * 100), Math.round(ledgerMoney * 100), 'the claimable money in the record does not equal the ledger');
  assert.equal('totals' in rec, false, 'the record carries a total');
  assert.equal(JSON.stringify(rec).includes('"total'), false, 'the record carries something called a total');
  assert.deepEqual(S.errors, [], 'the admin pages threw while the journey ran');
  assert.deepEqual(S.errors2, [], 'the reviewer pages threw while the journey ran');
});

test('JOURNEY-2 the settlement confirmation has a surface: a held settlement is confirmed by clicking, the figures follow, and a withdrawal puts them back', { timeout: 180000 }, async () => {
  const page = S.page;
  // A settlement carried by more than one file is held, and only a person can say those files are all of it. The surface exists on the
  // client's page, reached by clicking, and the figures the page shows after a confirmation are the engine's, over the same files.
  await page.goto(S.url + '/admin/clients', { waitUntil: 'networkidle0' });
  await page.type('#client-id', 'c-split'); await page.type('#client-name', 'Split Ltd');
  await submit(page, 'form[action="/admin/clients"] button[type=submit]');
  await page.goto(S.url + '/admin/clients/c-split', { waitUntil: 'networkidle0' });
  const box = await page.$('#settlement-files');
  assert.ok(box, 'the client page offers no settlement file box');
  await box.uploadFile(join(ROOT, 'test/b-ingest/corpus/uk-gbp-split-a.tsv'), join(ROOT, 'test/b-ingest/corpus/uk-gbp-split-b.tsv'));
  await submit(page, 'form[action="/admin/clients/c-split/check"] button[type=submit]');
  const held = await bodyText(page);
  assert.match(held, /Confirm the file set for a settlement/, 'a held settlement has no confirmation surface on the page');
  assert.match(held, /Settlement 10000011/, 'the surface does not name the settlement');
  assert.match(held, /unverified file/, 'the figure is not held before the confirmation');
  await page.type('#confirm-reason', 'These two files are the whole settlement for this period.');
  await submit(page, 'form[action="/admin/clients/c-split/confirm"] button[type=submit]');
  const confirmed = await bodyText(page);
  assert.match(confirmed, /Confirmation recorded/, 'the confirmation was not recorded by clicking');
  assert.match(confirmed, /Confirmed by owner on/, 'the surface does not say who confirmed and when');
  assert.match(confirmed, /listing only/, 'the figure the engine reports after the confirmation is not on the page');
  await page.type('#withdraw-reason', 'I confirmed the wrong pair of files.');
  await submit(page, 'form[action="/admin/clients/c-split/confirm"] button[type=submit]');
  const withdrawn = await bodyText(page);
  assert.match(withdrawn, /Withdrawal recorded/, 'the withdrawal was not recorded by clicking');
  assert.match(withdrawn, /unverified file/, 'the figure is not held again after the withdrawal');
  assert.match(withdrawn, /Confirm these files are the whole settlement/, 'the surface does not offer the confirmation again after a withdrawal');
});

// JOURNEY-3 is appended to the journey file by the build that added the client report page.
test('JOURNEY-3 the client report page is reached by clicking, and carries the figure the client page shows', { timeout: 120000 }, async () => {
  const page = S.page;
  await page.goto(S.url + '/admin/clients/' + CLIENT, { waitUntil: 'networkidle0' });
  const client = await bodyText(page);
  const money = /(\d[\d,]*\.\d\d) USD/.exec(client)?.[1];
  assert.ok(money, 'the client page shows no USD figure to hold the report against: ' + client.slice(0, 300));
  const link = await page.$('a[href="/admin/clients/' + CLIENT + '/report"]');
  assert.ok(link, 'the client page offers no way to reach the client report');
  await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle0' }), link.click()]);
  const report = await bodyText(page);
  assert.match(report, /Client report/, 'the link did not reach the client report page');
  assert.match(report, /Alpha/, 'the report does not name the client');
  assert.ok(report.includes(money + ' USD'), 'the report does not carry the figure the client page shows (' + money + ' USD)');
  assert.match(report, /did not check/i, 'the report does not say what was not checked');
  assert.equal(await page.evaluate(() => document.querySelectorAll('script').length), 0, 'the report page carries a script');
});
