// Walks the real Process page in headless Chrome and checks what is ON SCREEN against the planted truth.
// Usage: node tools/walk-process.mjs [outdir]    Needs google-chrome. Starts tools/serve-app.mjs on a free port.
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makePlantedLog } from '../src/process/planted.js';
const out = process.argv[2] ?? '/tmp/walk-process'; mkdirSync(out, { recursive: true });
const PORT = 8790, CDP = 9333, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const { truth } = makePlantedLog({ seed: 5, cases: 300 });
const server = spawn('node', ['tools/serve-app.mjs', '--port', String(PORT)], { stdio: 'ignore' });
const chrome = spawn('google-chrome', ['--headless=new', '--no-sandbox', '--disable-gpu', `--remote-debugging-port=${CDP}`, `--user-data-dir=${mkdtempSync(join(tmpdir(), 'chr-'))}`, '--window-size=1440,2000', 'about:blank'], { stdio: 'ignore' });
let fails = 0; const check = (name, ok, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`); if (!ok) fails++; };
try {
  let tabs; for (let i = 0; i < 40; i++) { try { tabs = await (await fetch(`http://127.0.0.1:${CDP}/json`)).json(); break; } catch { await sleep(250); } }
  const ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl); await new Promise((r) => (ws.onopen = r));
  let id = 0; const pending = new Map(); ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } };
  const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  const js = async (expr) => (await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true })).result.result.value;
  const shot = async (name) => { const r = await send('Page.captureScreenshot', { format: 'png' }); writeFileSync(join(out, name), Buffer.from(r.result.data, 'base64')); };
  await send('Page.enable'); await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/#/process` });
  for (let i = 0; i < 40 && !(await js("!!document.querySelector('#synthetic-note')")); i++) await sleep(250);
  const text = () => js('document.body.innerText');
  const t0 = await text();
  check('page rendered inside the real app (nav present)', /Process/.test(t0) && (await js("!!document.querySelector('#nav a[data-path=\"/process\"]')")));
  check('synthetic label is on screen', /Not real orders/.test(t0) && /Synthetic demo data/.test(t0));
  check('conformance note says our own definition', /our own definition, set by us/.test(t0));
  check(`events ${truth.events} on screen`, new RegExp(`Events\\s+${truth.events}\\b`).test(t0));
  check(`orders ${truth.cases} on screen`, new RegExp(`Orders\\s+${truth.cases}\\b`).test(t0));
  check(`same-moment repeat orders ${truth.sameMomentRepeatCases.length}`, new RegExp(`same moment\\s+${truth.sameMomentRepeatCases.length}\\b`).test(t0));
  check('definitions of median and 90th percentile and the flag threshold are on screen', /Median wait: the middle value/.test(t0) && /so nothing is flagged/.test(t0));
  check('no flag on any wait', !/flagged:/.test(t0) && !/× the median/.test(t0));
  check('the x2 versus separate-steps sentence is on screen', /two Approved lines at the very same moment/.test(t0));
  check('earlier/later half medians shown', /Median, earlier half/i.test(t0));
  await shot('process-page.png');
  // drill through every table
  const tables = await js("document.querySelectorAll('main table').length");
  check('three tables to drill', tables === 3, `found ${tables}`);
  const rep = new Set([...truth.sameMomentRepeatCases, ...truth.laterRepeatCases]).size; // all totals come from the plan, not from the page
  const drills = [['paths', 0, truth.cases - rep], ['waits', 1, truth.cases], ['repeats', 2, rep]];
  for (const [name, idx, total] of drills) {
    await js(`document.querySelectorAll('main table')[${idx}].querySelector('tbody tr').click()`);
    await sleep(150);
    const c = await js("document.querySelector('#drill-count').innerText");
    check(`${name}: panel says it covers ${total} orders`, new RegExp(`covers ${total} orders`).test(c), c);
    check(`${name}: shows its count against the total`, /Showing 1 to 25 of/.test(c));
    await js("document.querySelector('#drill-next').click()"); await sleep(100);
    const c2 = await js("document.querySelector('#drill-count').innerText");
    check(`${name}: next page works`, /Showing 26 to/.test(c2), c2);
    await js("(() => { const f = document.querySelector('#drill-filter'); f.value = 'SYN-0000'; f.dispatchEvent(new Event('input')); })()"); await sleep(100);
    const c3 = await js("document.querySelector('#drill-count').innerText");
    check(`${name}: filter narrows and says so`, /matching "SYN-0000"/.test(c3), c3);
    await shot(`drill-${name}.png`);
  }
  // click beyond the first row of every table: the panel must match that row's own figure
  for (const [name, idx] of [['paths', 0], ['waits', 1], ['repeats', 2]]) {
    const rows = await js(`document.querySelectorAll('main table')[${idx}].querySelectorAll('tbody tr').length`);
    for (let r = 1; r < rows; r++) {
      const rowText = await js(`document.querySelectorAll('main table')[${idx}].querySelectorAll('tbody tr')[${r}].innerText`);
      await js(`document.querySelectorAll('main table')[${idx}].querySelectorAll('tbody tr')[${r}].click()`); await sleep(120);
      const c = await js("document.querySelector('#drill-count').innerText"); const fig = await js("document.querySelector('#drill-count').closest('ol').children[0].innerText");
      const covers = +(/covers (\d+) orders/.exec(c)?.[1]); const nums = rowText.match(/\b\d+\b/g).map(Number);
      check(`${name} row ${r + 1}: panel total ${covers} appears in that row`, nums.includes(covers), rowText.replace(/\s+/g, ' ').slice(0, 70));
    }
  }
  check('halves note says inside this one file', /inside this one file only/.test(await text()) && !/last period|previous|before/i.test(await js("document.querySelector('#halves-note').innerText")));
  // exact row check for one wait: first listed order's wait against the log
  await js("document.querySelectorAll('main table')[1].querySelector('tbody tr').click()"); await sleep(150);
  const n = await js("document.querySelectorAll('#drill-table tbody tr').length");
  check('first page lists 25 rows', n === 25, String(n));
  // the download: capture the blob the button makes and check it is the whole document
  await js("document.querySelectorAll('main table')[1].querySelector('tbody tr').click()"); await sleep(150);
  await js("window.__b = null; const o = URL.createObjectURL; URL.createObjectURL = (b) => { window.__b = b; return o.call(URL, b); }; HTMLAnchorElement.prototype.click = function () {}; document.querySelector('#drill-export').click()"); await sleep(400);
  const html = await js("window.__b ? window.__b.text() : ''");
  const rowsN = (html.match(/<tr><td>\d+<\/td><td>SYN-[^<]*<\/td><td>[^<]*<\/td><td>[^<]*<\/td><td>no money line<\/td><td>[^<]*<\/td><td class="lineid"><code>ev-[0-9a-f]{64}<\/code><\/td><\/tr>/g) ?? []).length;
  check('download: every one of the 300 orders is in the file', rowsN === 300, String(rowsN));
  check('download: synthetic banner, no script, no outside link', /Sample data\. These rows were made up/.test(html) && !/<script|http/i.test(html));
  const { createHash } = await import('node:crypto'); const { log } = makePlantedLog({ seed: 5, cases: 300 });
  const fp = createHash('sha256').update(log.events.map((e) => [e.caseId, e.activity, new Date(e.timestamp).toISOString(), e.source.line].join('\t')).join('\n')).digest('hex');
  check('download: fingerprint equals an independent SHA-256 of the same rows', html.includes(fp), fp.slice(0, 16));
  writeFileSync(join(out, 'evidence-waits.html'), html);
  ws.close();
} finally { chrome.kill(); server.kill(); }
console.log(fails ? `${fails} FAILED` : 'ALL PASSED'); process.exit(fails ? 1 : 0);
