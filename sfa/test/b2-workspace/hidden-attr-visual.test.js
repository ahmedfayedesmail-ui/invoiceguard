// VIS-1: the `hidden` attribute must hide an element VISUALLY, not only in the DOM. Found in the
// 390/1280 accountant walk-through: `button{display:inline-flex}` in the page's style block overrode the
// UA `[hidden]{display:none}` rule, so "Save status file" and the "Client" nav button were on screen even
// while their `hidden` property was true (DOM-only assertions in SB-X1 could not see this). Real Chrome via page.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { withWorkspacePage, skip } from './page.js';
import { audit, newWs } from './fixtures.js';

const wsFile = async (dir) => {
  const ws = newWs('Office (synthetic)');
  const c = ws.addClient('Acme');
  await ws.addPeriod(c, { label: '2026-10', ...audit(3) });
  const p = `${dir}/office.sfaws`;
  writeFileSync(p, Buffer.from((await ws.save()).bytes));
  return p;
};
const disp = (page, sel) => page.$eval(sel, (n) => getComputedStyle(n).display);

test('VIS-1 elements with the hidden attribute are display:none: Save status file, Client nav, paired-status offer', { skip, timeout: 180_000 }, async () => {
  await withWorkspacePage(async ({ page, dir, errors }) => {
    assert.equal(await disp(page, '#ws-save-status'), 'none', 'status save offer visually hidden before anything happens');
    assert.equal(await disp(page, '#nav-client'), 'none', 'Client nav visually hidden until a client is open');
    assert.equal(await disp(page, '#ws-status-open'), 'none', 'paired-status offer visually hidden before a workspace opens');
    await (await page.$('#ws-open')).uploadFile(await wsFile(dir));
    await page.waitForSelector('tr[data-client] button', { timeout: 15000 });
    assert.equal(await disp(page, '#ws-save-status'), 'none', 'status save offer still visually hidden after a clean open (nothing to save yet)');
    assert.notEqual(await disp(page, '#ws-status-open'), 'none', 'paired-status offer appears once a workspace is open');
    assert.equal(await disp(page, '#nav-client'), 'none', 'Client nav still hidden on the clients list');
    await page.click('tr[data-client] button');
    await page.waitForSelector('#check-cards .check-card', { timeout: 15000 });
    assert.notEqual(await disp(page, '#nav-client'), 'none', 'Client nav shows once a client is open');
    assert.deepEqual(errors, []);
  });
});
