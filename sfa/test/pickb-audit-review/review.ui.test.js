// Independent reviewer UI check (real Chrome): the empty-log state must not render as a green pass card. Synthetic data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { withWorkspacePage, skip } from '../b2-workspace/page.js';
import { newWs } from '../b2-workspace/fixtures.js';
import { mkFinding, mkReport } from '../office/helpers.js';

test('R24 real Chrome: an empty audit trail is not styled as a pass', { skip }, async () => {
  const ws = newWs(); const a = ws.addClient('Acme');
  await ws.addPeriod(a, { label: '2026-10', report: mkReport([mkFinding({ id: 'A1', refs: [{ file: 0, line: 2 }], refsTotal: 1, money: 5 })]), sources: [{ source: 'settlement', text: 'h,a\nr,1\nr,2' }] });
  const bytes = (await ws.save()).bytes;
  await withWorkspacePage(async ({ page, write }) => {
    await (await page.$('#ws-open')).uploadFile(write('w.sfaws', Buffer.from(bytes))); await page.waitForSelector('tr[data-client]');
    await page.click('#ws-audit'); await page.waitForSelector('#audit-result');
    const cls = await page.$eval('#audit-result', (e) => e.className);
    const note = await page.$eval('#audit-result', (e) => e.textContent);
    assert.match(note, /not a pass/);
    assert.ok(!/\bb-ok\b/.test(cls), 'a state that says "not a pass" must not carry the green pass styling: ' + cls);
  });
});
