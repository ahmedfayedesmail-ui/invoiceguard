// Wave-2 cross-page status bridge: the workspace page hosts the Attention Inbox on the workspace IN MEMORY,
// offers "Save status file" beside "Save workspace" only when the inbox has unsaved changes, and offers
// "Open paired status file (optional)" after a workspace file is opened. The two files pair by the person's
// choice only; the page stores nothing. Synthetic workspaces only (fixtures.js). Real Chrome via page.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, readFileSync } from 'node:fs';
import { withWorkspacePage, skip } from './page.js';
import { audit, newWs } from './fixtures.js';
import { settlementText, repostLine } from './r1-fp-helper.js';
import { makeCaseEvent, exportStatus, importStatus } from '../../src/office/case-state.js';
import { mkItem, T } from '../attention/helpers.js';

const wsFile = async (dir, label = 'Office (synthetic)') => {
  const ws = newWs(label);
  const c = ws.addClient('Acme');
  await ws.addPeriod(c, { label: '2026-10', ...audit(3) });
  const p = `${dir}/office.sfaws`;
  writeFileSync(p, Buffer.from((await ws.save()).bytes));
  return p;
};
const statusFile = (dir) => {
  const text = exportStatus([makeCaseEvent({ item: mkItem(), input: { action: 'note', by: 'me', note: 'paired note' }, at: T(1) })]);
  const p = `${dir}/sfa-inbox-status.json`; writeFileSync(p, text); return p;
};
const visible = (page, sel) => page.$eval(sel, (n) => !n.hidden && getComputedStyle(n).display !== 'none');
const recordOne = async (page) => {
  await page.waitForSelector('#a-needs li', { timeout: 15000 });
  await page.click('#a-needs li .a-title'); // select the first item (card body, not a control)
  await page.waitForSelector('button[data-action="resolve"]');
  await page.click('button[data-action="resolve"]');
  await page.waitForSelector('#a-reason');
  await page.type('#a-reason', 'checked against the rows in the file');
  await page.type('#a-by', 'me');
  await page.click('#a-save');
  await page.waitForFunction(() => document.querySelector('#a-status')?.textContent.includes('Recorded'), { timeout: 15000 });
};

test('SB-X1 after a workspace opens, the paired-status offer appears; the inbox reads the workspace in memory; recording one case makes Save status file appear beside Save workspace, and saving hides it again', { skip }, async () => {
  await withWorkspacePage(async ({ page, dir, waitSaved, errors }) => {
    assert.equal(await visible(page, '#ws-save-status').catch(() => false), false, 'no status save offer before anything happened');
    assert.equal(await page.$eval('#ws-status-open', (n) => n.hidden).catch(() => true), true, 'no open offer before a workspace is opened');
    await (await page.$('#ws-open')).uploadFile(await wsFile(dir));
    await page.waitForFunction(() => document.querySelector('#ws-status-open') && !document.querySelector('#ws-status-open').hidden, { timeout: 15000 });
    const offer = await page.$eval('#ws-status-open', (n) => n.textContent);
    assert.match(offer, /Open paired status file \(optional\)/);
    assert.match(offer, /status file/i, 'the offer says what the second file is');
    assert.equal(await page.$eval('#ws-save-status', (n) => n.hidden), true, 'nothing to save yet: the offer stays hidden');

    await page.click('#nav-inbox');
    await page.waitForSelector('#inbox-source', { timeout: 15000 });
    const src = await page.$eval('#inbox-source', (n) => n.textContent);
    assert.match(src, /in memory/i, 'the source line says the data never leaves the page');
    assert.match(src, /1 client, 1 period/);
    assert.match(src, /status file/i, 'the source line says where notes live');
    const ownPage = await page.$eval('#inbox-own-page', (n) => n.getAttribute('href'));
    assert.equal(ownPage, 'office/attention.html', 'the stand-alone inbox page stays one click away');

    await recordOne(page);
    await page.waitForFunction(() => !document.querySelector('#ws-save-status').hidden, { timeout: 15000 });
    await page.click('#ws-save-status');
    const got = await waitSaved();
    assert.ok(got.endsWith('sfa-inbox-status.json'), 'the download is the status file, named plainly');
    const savedText = readFileSync(got, 'utf8');
    assert.equal(importStatus([], savedText).added, 1, 'the saved file holds the one recorded case event');
    await page.waitForFunction(() => document.querySelector('#ws-save-status').hidden, { timeout: 15000 });
    const note = await page.$eval('#notes', (n) => n.textContent);
    assert.match(note, /handed to your browser's downloads/i);
    assert.match(note, /cannot see where it went/i, 'honest: a built file is not a proven save');
    assert.deepEqual(errors, []);
  });
});

test('SB-X2 the paired-status offer imports a status file whole and refuses a bad one without touching anything', { skip }, async () => {
  await withWorkspacePage(async ({ page, dir, errors }) => {
    await (await page.$('#ws-open')).uploadFile(await wsFile(dir));
    await page.waitForFunction(() => !document.querySelector('#ws-status-open').hidden, { timeout: 15000 });
    const bad = `${dir}/bad.json`; writeFileSync(bad, '{bad');
    await (await page.$('#ws-open-status')).uploadFile(bad);
    await page.waitForFunction(() => /refused/.test(document.querySelector('#notes')?.textContent ?? ''), { timeout: 15000 });
    assert.equal(await page.$eval('#ws-status-open', (n) => n.hidden), false, 'the offer stays up after a refused file');
    await (await page.$('#ws-open-status')).uploadFile(statusFile(dir));
    await page.waitForFunction(() => /1 added, 0 already here/.test(document.querySelector('#notes')?.textContent ?? ''), { timeout: 15000 });
    assert.equal(await page.$eval('#ws-status-open', (n) => n.hidden), true, 'the offer steps back once a file is in');
    assert.equal(await page.$eval('#ws-save-status', (n) => n.hidden), true, 'an imported file is already saved state, not an unsaved change');
    assert.deepEqual(errors, []);
  });
});

test('SB-X4 a cross-period re-post appears in the hosted inbox as an estimate-only item with its figure in the card text, and no money total anywhere on the page', { skip }, async () => {
  await withWorkspacePage(async ({ page, dir, errors }) => {
    const ws = newWs('Office (synthetic)');
    const c = ws.addClient('Acme');
    const okReport = { ok: true, reliable: true, findings: [] };
    await ws.addPeriod(c, { label: '2026-01', report: structuredClone(okReport), sources: [{ source: 'settlement', text: settlementText({ id: 'A', rows: [repostLine('2026-01-05')] }) }], acceptDuplicates: true });
    await ws.addPeriod(c, { label: '2026-02', report: structuredClone(okReport), sources: [{ source: 'settlement', text: settlementText({ id: 'B', rows: [repostLine('2026-02-07')], start: '2026-01-15', end: '2026-01-28' }) }], acceptDuplicates: true });
    const p = `${dir}/repost.sfaws`; writeFileSync(p, Buffer.from((await ws.save()).bytes));
    await (await page.$('#ws-open')).uploadFile(p);
    await page.waitForFunction(() => !document.querySelector('#ws-status-open').hidden, { timeout: 15000 });
    await page.click('#nav-inbox');
    await page.waitForSelector('#a-needs li', { timeout: 15000 });
    const titles = await page.$$eval('#a-needs li .a-title', (ns) => ns.map((n) => n.textContent));
    const card = titles.find((t) => t.includes('Possible re-post'));
    assert.ok(card, 'the re-post is an inbox item: ' + JSON.stringify(titles));
    assert.match(card, /48\.21 EUR/, 'the figure is on the card itself');
    assert.match(card, /never added to any total/i);
    assert.match(card, /2026-01/); assert.match(card, /2026-02/);
    assert.equal(await page.$('ul.a-cur'), null, 'no per-currency totals line at all: the re-post figure is aggregated nowhere');
    const tag = await page.$eval('#a-needs li[data-evidence="estimate"] .a-tag', (n) => n.textContent);
    assert.ok(tag.length > 0, 'the estimate tag is visible');
    assert.deepEqual(errors, []);
  });
});

test('SB-X3 replacing the workspace never discards unsaved inbox notes silently: it warns once and only the second choice discards', { skip }, async () => {
  await withWorkspacePage(async ({ page, dir, errors }) => {
    await (await page.$('#ws-open')).uploadFile(await wsFile(dir));
    await page.waitForFunction(() => !document.querySelector('#ws-status-open').hidden, { timeout: 15000 });
    await page.click('#nav-inbox');
    await recordOne(page);
    await page.waitForFunction(() => !document.querySelector('#ws-save-status').hidden);
    await page.click('#ws-new');
    await page.waitForFunction(() => /unsaved status/i.test(document.querySelector('#notes')?.textContent ?? ''), { timeout: 15000 });
    assert.equal(await page.$eval('#ws-save-status', (n) => n.hidden), false, 'first choice only warns: the unsaved status is still there');
    await page.click('#ws-new');
    await page.waitForFunction(() => document.querySelector('#ws-save-status').hidden, { timeout: 15000 });
    assert.equal(await page.$eval('#ws-status-open', (n) => n.hidden), true, 'a fresh workspace carries no open offer');
    assert.deepEqual(errors, []);
  });
});
