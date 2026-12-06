// Scripted accountant tasks on the real workspace page, counting REAL input events (recorder injected by the harness, not shipped code).
// Usage: node tools/b2/usability.mjs <workspace.sfaws> [label]   Output: JSON lines. Counts are a perfect, error-free actor (lower bounds); times are machine time, not human time.
// A file dialog counts as 3 clicks (open, pick, confirm), the same rule as ACCOUNTING-TASK-SCRIPT.md section 3.
import { readFileSync } from 'node:fs';
import { withWorkspacePage } from '../../test/b2-workspace/page.js';
import { openWorkspace } from '../../src/workspace/workspace.js';
import { generate } from '../../gen/generate.js';
const file = process.argv[2]; const label = process.argv[3] ?? file;
const truth = await openWorkspace(new Uint8Array(readFileSync(file)));
const recs = truth.list(); const n = recs.length;
const top3 = recs.flatMap((r) => r.open.filter((i) => i.cur === 'EUR' && (i.st === 'claimable' || i.st === 'needs_review')).map((i) => ({ client: r.label, minor: i.minor, k: i.k, id: r.id }))).sort((a, b) => b.minor - a.minor || a.id.localeCompare(b.id) || a.k.localeCompare(b.k)).slice(0, 3);
const target = recs[Math.floor(n * 0.73)];
const out = []; const rec = (task, ev0, ev1, ms, extra = {}) => { const d = (k) => ev1[k] - ev0[k]; const r = { workspace: label, clients: n, task, clicks: d('click') + (extra.dialogs ?? 0) * 3, keys: d('key'), typedFields: d('input') ? 1 : 0, inputEvents: d('input'), changes: d('change'), fileDialogs: extra.dialogs ?? 0, machineMs: Math.round(ms), ok: extra.ok, note: extra.note }; out.push(r); console.log(JSON.stringify(r)); };
await withWorkspacePage(async ({ page, write, events, errors }) => {
  const timed = async (task, fn) => { const e0 = await events(); const t = performance.now(); const extra = await fn(); const t1 = performance.now() - t; rec(task, e0, await events(), t1, extra); };
  await timed('T0 open the workspace file', async () => { await (await page.$('#ws-open')).uploadFile(file); await page.waitForSelector('tr[data-client]'); const cnt = await page.$$eval('tr[data-client]', (r) => r.length); return { dialogs: 1, ok: cnt === recs.filter((r) => r.officeStatus === 'active').length, note: `${cnt} rows` }; });
  await timed('T1 queue: the three biggest open items across all clients', async () => {
    await page.click('#nav-queue'); await page.waitForSelector('#queue-table tbody tr');
    const rows = await page.$$eval('#queue-table tbody tr', (r) => r.slice(0, 3).map((x) => ({ id: x.dataset.client, v: x.children[1].textContent })));
    const ok = rows.every((r, i) => r.id === top3[i].id && r.v.startsWith((top3[i].minor / 100).toFixed(2))); return { ok, note: ok ? 'rows match the index ground truth' : JSON.stringify(rows) };
  });
  await timed('T2 switch to one named client (type name, Enter) and read its latest period', async () => {
    await page.focus('#quick'); await page.keyboard.type(target.label); await page.keyboard.press('Enter'); await page.waitForSelector('#client-h');
    await page.waitForFunction((t) => document.querySelector('#client-h')?.textContent === t, {}, target.label); await page.waitForSelector('#period-select');
    const sel = await page.$eval('#period-select', (e) => e.selectedOptions[0].textContent); return { ok: sel === target.latest.label, note: 'selected period ' + sel };
  });
  await timed('T3 switch that client to an earlier period', async () => {
    const opts = await page.$$eval('#period-select option', (o) => o.map((x) => ({ v: x.value, t: x.textContent }))); await page.select('#period-select', opts[opts.length - 1].v);
    await page.waitForFunction((t) => /Findings: /.test(document.querySelector('#client-body')?.innerText ?? '') && document.querySelector('#client-body').innerText.includes(t), {}, opts[opts.length - 1].t);
    return { ok: true, note: 'period ' + opts[opts.length - 1].t };
  });
  await timed('T4 add a new client and import 2 files at once (settlement + Fee Preview), store', async () => {
    await page.click('#nav-clients'); await page.waitForSelector('#client-add-input'); await page.type('#client-add-input', 'Zeta Nueva S.L.'); await page.keyboard.press('Enter'); await page.waitForSelector('#import-files');
    const g = generate({ seed: 9100 + n, periodDays: 28, days: 28, faults: [{ kind: 'fee_step', sku: 'SYN-SKU-002', day: 8, newFee: 1100 }] });
    await (await page.$('#import-files')).uploadFile(write('a.txt', g.files[0]), write('b.txt', g.feePreview)); await page.waitForFunction(() => document.querySelectorAll('#import-list li.ok').length === 2);
    await page.click('#import-run'); await page.waitForFunction(() => /Findings: 2026/.test(document.querySelector('#client-body')?.innerText ?? ''), { timeout: 90000 });
    return { dialogs: 1, ok: true, note: 'stored; period label was suggested, not typed' };
  });
  await timed('T5 save the workspace', async () => { await page.click('#ws-save'); await page.waitForFunction(() => document.querySelector('#notes')?.innerText.includes('Saved') || document.querySelector('#retention-card')); const ret = await page.$('#retention-card'); if (ret) await page.click('#ret-keep'); await page.waitForSelector('#saved-line'); return { ok: true, note: ret ? 'retention prompt appeared, chose keep' : 'no prompt' }; });
  await timed('T6 error path: a wrong file is dropped for a client', async () => {
    await page.click('#nav-clients'); await page.waitForSelector('tr[data-client] button'); await page.click('tr[data-client] button'); await page.click('#tab-import'); await page.waitForSelector('#import-files');
    await (await page.$('#import-files')).uploadFile(write('c.txt', 'not a report\nat all\n')); await page.waitForSelector('#import-list li.bad'); const t = await page.$eval('#import-list', (e) => e.textContent); return { dialogs: 1, ok: /Cannot use/.test(t), note: 'refused with a reason before anything ran' };
  });
  const bad = errors.filter((e) => !/favicon/.test(e)); console.log(JSON.stringify({ workspace: label, clients: n, pageErrors: bad.length, detail: bad.slice(0, 3) }));
});
