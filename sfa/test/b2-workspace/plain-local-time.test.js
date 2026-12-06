// TIM-1: timestamps render in plain local form for people; ISO stays in the files. Found in the 390/1280
// accountant walk-through (2026-12-03): the workspace page showed "Saved 2026-12-03T02:34:42.653Z." and
// "stored 2026-12-03T02:34:42.651Z" — machine form, milliseconds and all. Pins the saved line, the footer
// and the findings line. Real Chrome via page.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { withWorkspacePage, skip } from './page.js';
import { audit, newWs } from './fixtures.js';

const PLAIN = /\d{1,2} \w{3} \d{4}, \d{2}:\d{2} local/;
const MACHINE = /T\d{2}:\d{2}:\d{2}(\.\d+)?Z/;

test('TIM-1 saved line, footer and findings line show plain local time, never raw ISO', { skip }, async () => {
  await withWorkspacePage(async ({ page, dir, errors }) => {
    const ws = newWs('Office (synthetic)');
    const c = ws.addClient('Acme');
    await ws.addPeriod(c, { label: '2026-10', ...audit(3) });
    const p = `${dir}/office.sfaws`;
    writeFileSync(p, Buffer.from((await ws.save()).bytes));
    await (await page.$('#ws-open')).uploadFile(p);
    await page.waitForSelector('tr[data-client] button', { timeout: 15000 });
    const savedLine = await page.$eval('#saved-line', (n) => n.textContent);
    assert.match(savedLine, PLAIN, 'the saved line is plain local time');
    assert.doesNotMatch(savedLine, MACHINE, 'no raw ISO with milliseconds on the saved line');
    const foot = await page.$eval('#foot-saved', (n) => n.textContent);
    assert.match(foot, PLAIN, 'the footer is plain local time');
    assert.doesNotMatch(foot, MACHINE);
    await page.click('tr[data-client] button');
    await page.waitForSelector('#check-cards .check-card', { timeout: 15000 });
    const findings = await page.$eval('#view', (n) => n.textContent);
    const stored = findings.match(/stored [^.]+\./);
    assert.ok(stored, 'the findings line names when the run was stored');
    assert.match(stored[0], PLAIN, 'the stored time is plain local time');
    assert.doesNotMatch(stored[0], MACHINE);
    assert.deepEqual(errors, []);
  });
});
