// The two ported foundation screens, checked in a browser against the rules they must hold: no formatter-failure string is
// ever painted, every money figure is a figure, the two copies of the edge legend agree entry for entry, and the narrow
// state of the explorer reads the same population as the graph.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const CHROME = process.env.CHROME_BIN || '/usr/bin/google-chrome';
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const FAILURE = ['an amount that could not be read', 'Total unavailable', 'NaN', 'Infinity'];
const MONEY = /^€-?[\d,]+(\.\d+)?(M|k)?$/;

const serve = async () => {
  const port = 8900 + Math.floor(Math.random() * 90);
  const child = spawn(process.execPath, ['tools/serve-app.mjs', '--port', String(port)], { cwd: ROOT, stdio: 'ignore' });
  for (let i = 0; i < 60; i += 1) {
    try { const r = await fetch(`http://127.0.0.1:${port}/web/app/index.html`); if (r.ok) return { child, base: `http://127.0.0.1:${port}` }; } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  child.kill(); throw new Error('the app server did not start');
};

test('the ported screens paint no formatter failure, agree on the legend and read one population', { timeout: 180000, skip: process.env.SFA_SKIP_UI === '1' && 'SFA_SKIP_UI=1' }, async () => {
  const puppeteer = (await import('puppeteer-core')).default;
  const { child, base } = await serve();
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const load = async (hash, width) => {
    const page = await browser.newPage();
    await page.setViewport({ width, height: 900 });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${base}/web/app/index.html#${hash}`, { waitUntil: 'networkidle2' });
    await page.waitForSelector('h1', { timeout: 20000 });
    await new Promise((r) => setTimeout(r, 600));
    return { page, errors };
  };
  try {
    for (const [hash, width] of [['/', 1440], ['/', 390], ['/process', 1440], ['/process', 390]]) {
      const { page, errors } = await load(hash, width);
      const text = await page.evaluate(() => document.body.innerText);
      for (const s of FAILURE) assert.ok(!text.includes(s), `${hash} at ${width} paints "${s}"`);
      const money = await page.evaluate(() => [...document.querySelectorAll('.metric-figure, .hm-v, .hm-mv, .stat-n')].map((e) => e.textContent.trim()).filter((t) => t.includes('€')));
      for (const t of money) assert.match(t, MONEY, `${hash} at ${width}: a money figure reads "${t}"`);
      assert.deepEqual(errors, [], `${hash} at ${width} threw`);
      await page.close();
    }

    // The legend names both encodings, every connection state carries a word beside its colour and its dash, and no entry
    // is collapsed to nothing. A colour without a word is not allowed to be the only carrier of a state.
    const wide = await load('/process', 1440);
    const legend = await wide.page.evaluate(() => {
      const rows = [...document.querySelectorAll('.pg-legend .lg-row')].map((r) => [...r.querySelectorAll('.lg')].map((l) => ({ text: l.textContent.trim(), w: l.getBoundingClientRect().width, h: l.getBoundingClientRect().height })));
      const kpis = [...document.querySelectorAll('.pg-kpi')].map((k) => ({ label: k.querySelector('.k-lab').textContent.trim(), rows: k.querySelectorAll('.k-row').length }));
      const labs = [...document.querySelectorAll('.pg-legend .lg-row')].map((r) => ({ lab: r.querySelector('.lg-lab')?.textContent.trim(), sentence: r.querySelector('.lg-src')?.textContent.trim() ?? '' }));
      return { rows, labs, kpis, states: [...document.querySelectorAll('.lg-line')].map((l) => l.dataset.state), text: document.body.innerText };
    });
    // Three rows (Dec 6): Connection and Step carry swatches; Line weight has no swatch and is deliberate because it carries its own sentence saying what the weight counts and its source.
    assert.equal(legend.rows.length, 3, 'three encodings are named: the connection, the line weight and the step');
    assert.deepEqual(legend.labs.map((l) => l.lab), ['Connection', 'Line weight', 'Step'], 'the legend names each encoding');
    assert.match(legend.labs[1].sentence, /crossed.*Source: the loaded event log/, 'the line-weight row says what the weight counts and where it comes from');
    assert.deepEqual(legend.states, ['faster', 'slower-1', 'slower-2', 'rework', 'unknown'], 'five connection states, each with its own dash');
    for (const word of ['Fine', 'Watch', 'Attention', 'Rework', 'Not comparable']) assert.ok(legend.text.includes(word), 'the state ' + word + ' is written, not only coloured');
    for (const row of legend.rows) for (const entry of row) assert.ok(entry.w > 0 && entry.h > 0, 'a legend entry is visible: ' + entry.text);
    assert.equal(legend.kpis.length, 4, 'four figures on the strip');
    for (const k of legend.kpis) assert.equal(k.rows, 6, 'the figure "' + k.label + '" carries definition, denominator, calculation, source, exclusions and what is not provable');
    const wideCounts = await wide.page.evaluate(() => ({
      cases: Number(document.querySelectorAll('.pg-kpi .k-val')[0].textContent.replace(/[^\d]/g, '')),
      steps: Number(document.querySelectorAll('.pg-kpi .k-val')[1].textContent.replace(/[^\d]/g, '')),
      connections: Number(document.querySelectorAll('.pg-kpi .k-val')[2].textContent.replace(/[^\d]/g, '')),
      nodes: document.querySelectorAll('.gnode').length,
      edges: document.querySelectorAll('.gedge').length,
      scope: document.querySelector('.screen-scope').innerText.replace(/\s+/g, ' '),
    }));
    await wide.page.close();
    assert.equal(wideCounts.steps, wideCounts.nodes, 'the step figure counts the steps that are drawn');
    assert.equal(wideCounts.connections, wideCounts.edges, 'the connection figure counts the connections that are drawn');
    assert.ok(wideCounts.scope.includes(String(wideCounts.cases)) || wideCounts.scope.includes(wideCounts.cases.toLocaleString('en-GB')), 'the scope line names the case count the strip prints');

    // The narrow state carries the same population and the same figures as the graph, and nothing is drawn outside the viewport.
    const narrow = await load('/process', 390);
    const narrowSeen = await narrow.page.evaluate(() => {
      const over = [];
      document.querySelectorAll('body *').forEach((e) => { const r = e.getBoundingClientRect(); if (r.width && e.offsetParent && (r.right > window.innerWidth + 1 || r.left < -1) && !e.closest('.table-wrap')) over.push(e.tagName.toLowerCase() + '.' + String(e.className).slice(0, 30)); });
      return {
        cases: Number(document.querySelectorAll('.pg-kpi .k-val')[0].textContent.replace(/[^\d]/g, '')),
        steps: Number(document.querySelectorAll('.pg-kpi .k-val')[1].textContent.replace(/[^\d]/g, '')),
        connections: Number(document.querySelectorAll('.pg-kpi .k-val')[2].textContent.replace(/[^\d]/g, '')),
        rows: document.querySelectorAll('.pg-narrow tbody tr').length,
        over,
      };
    });
    await narrow.page.close();
    assert.equal(narrowSeen.cases, wideCounts.cases, 'the narrow state reads the same population');
    assert.equal(narrowSeen.steps, wideCounts.steps, 'the narrow state counts the same steps');
    assert.equal(narrowSeen.connections, wideCounts.connections, 'the narrow state counts the same connections');
    assert.ok(narrowSeen.rows > 0, 'the narrow state lists the steps');
    assert.deepEqual(narrowSeen.over, [], 'nothing is drawn past the viewport in the narrow state');
  } finally {
    await browser.close();
    child.kill();
  }
});

// Dec 6 diagnosis: the Overview (head count, entry box, empty-row record) is at /home; '/' is now the findings page (src: web/app/main.js ROUTES). The test read '/', so it found no .head-count.
test('the home derives both states from one import record', { timeout: 180000, skip: process.env.SFA_SKIP_UI === '1' && 'SFA_SKIP_UI=1' }, async () => {
  const puppeteer = (await import('puppeteer-core')).default;
  const { child, base } = await serve();
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 1440, height: 900 });
    await page.goto(`${base}/web/app/index.html#/data`, { waitUntil: 'networkidle2' });
    await page.waitForSelector('h1');
    await page.evaluate(() => { location.hash = '/home'; });
    await new Promise((r) => setTimeout(r, 600));
    const empty = await page.evaluate(() => ({ head: document.querySelector('.head-count').textContent, entry: document.querySelector('.entry').textContent.replace(/\s+/g, ' '), row: document.querySelector('.empty-row')?.textContent.replace(/\s+/g, ' ') ?? '' }));
    assert.match(empty.head, /^0 cases$/, 'the empty home counts no cases');
    assert.match(empty.entry, /Nothing to look at yet/, 'the empty state says there is nothing to look at');
    assert.match(empty.entry, /Choose a file/, 'the empty state carries the action that ends it');
    assert.ok(empty.row.includes('No imports yet'), 'the record shows its own shape before the record exists');

    await page.evaluate(() => { location.hash = '/data'; });
    await new Promise((r) => setTimeout(r, 600));
    await page.evaluate(() => { [...document.querySelectorAll('button')].find((x) => /load a sample/i.test(x.textContent)).click(); });
    await new Promise((r) => setTimeout(r, 400));
    await page.evaluate(() => {
      const sels = [...document.querySelectorAll('select.select')];
      const pick = (sel, re) => { if (!sel) return; const o = [...sel.options].find((x) => re.test(x.value)); if (o) { sel.value = o.value; sel.dispatchEvent(new Event('change', { bubbles: true })); } };
      pick(sels[0], /date/i); pick(sels[1], /amount/i); pick(sels[2], /currency/i); pick(sels[3], /invoice/i);
    });
    await page.evaluate(() => { [...document.querySelectorAll('button')].find((x) => /read this file/i.test(x.textContent)).click(); });
    await new Promise((r) => setTimeout(r, 1500));
    await page.evaluate(() => { location.hash = '/home'; });
    await new Promise((r) => setTimeout(r, 800));
    const live = await page.evaluate(() => {
      const n = (t) => Number(String(t).replace(/[^\d]/g, ''));
      const figs = [...document.querySelectorAll('.hm')].map((e) => e.textContent.replace(/\s+/g, ' ').trim());
      return {
        head: n(document.querySelector('.head-count').textContent),
        title: document.querySelector('.section-title').textContent,
        footerRows: n(document.querySelector('.home tfoot td.r').textContent),
        footerCases: n([...document.querySelectorAll('.home tfoot td.r')].pop().textContent),
        casesFigure: parseInt(figs[0].replace(/^Cases\s*/, ''), 10),
        refused: parseInt(figs[1].replace(/^Rows refused\s*/, ''), 10),
        steps: [...document.querySelectorAll('.step')].map((e) => e.textContent.replace(/\s+/g, ' ').trim()),
        reqs: [...document.querySelectorAll('.req')].map((e) => e.textContent.replace(/\s+/g, ' ').trim()),
        dashRate: figs.slice(2).every((t) => t.includes('—') && !t.includes('%')),
      };
    });
    assert.equal(live.head, live.casesFigure, 'the head count and the Cases figure are the same number');
    assert.equal(live.casesFigure, live.footerCases, 'the Cases figure and the table footer are the same number');
    assert.equal(live.footerRows, live.casesFigure + live.refused, 'the ROWS total in the same footer counts every row the file carries');
    assert.equal(live.casesFigure + live.refused, 7, 'cases plus refused rows account for every row the sample carries');
    assert.ok(live.title.includes(`${live.casesFigure} cases built`), 'the section title carries the same count');
    assert.ok(live.dashRate, 'a rate with no cases behind it is a dash, never 0%');
    assert.ok(live.steps[2].includes('—'), 'decisions to make is a dash until a rule has run');
    assert.ok(live.reqs[1].includes('missing'), 'the unmet precondition says so');
    await page.close();
  } finally {
    await browser.close();
    child.kill();
  }
});
