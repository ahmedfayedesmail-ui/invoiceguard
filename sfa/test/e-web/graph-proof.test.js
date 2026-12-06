// The proof the directive asks for: the same page rendered for five synthetic processes of different sizes and shapes, and
// asserted in a real browser - no two step boxes overlap, no two edge labels overlap, every connection terminates on a step,
// and every count on screen equals the engine's own. A screenshot cannot show any of that; this can.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { PROCESSES, processLog } from '../../web/app/model/process-library.js';

const CHROME = process.env.CHROME_BIN || '/usr/bin/google-chrome';
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const FAILURE = ['an amount that could not be read', 'Total unavailable', 'NaN', 'Infinity'];

const serve = async () => {
  const port = 8990 + Math.floor(Math.random() * 60);
  const child = spawn(process.execPath, ['tools/serve-app.mjs', '--port', String(port)], { cwd: ROOT, stdio: 'ignore' });
  for (let i = 0; i < 80; i += 1) {
    try { const r = await fetch(`http://127.0.0.1:${port}/web/app/index.html`); if (r.ok) return { child, base: `http://127.0.0.1:${port}` }; } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  child.kill(); throw new Error('the app server did not start');
};

const truth = (id) => {
  const log = processLog(id);
  const seen = new Map();
  for (const e of log.events) { if (!seen.has(e.caseId)) seen.set(e.caseId, new Set()); seen.get(e.caseId).add(e.activity); }
  const sets = [...seen.values()];
  const count = (names) => sets.filter((s) => [...names].some((n) => s.has(n))).length;
  return { cases: sets.length, count, activities: [...new Set(log.events.map((e) => e.activity))] };
};

test('GRAPH PROOF: five processes, no overlap, every edge lands on a step, every count is the engine\u2019s', { timeout: 300000, skip: process.env.SFA_SKIP_UI === '1' && 'SFA_SKIP_UI=1' }, async () => {
  const puppeteer = (await import('puppeteer-core')).default;
  const { child, base } = await serve();
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  try {
    for (const spec of PROCESSES) {
      const page = await browser.newPage();
      await page.setViewport({ width: 1600, height: 1000 });
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await page.goto(`${base}/web/app/index.html#/process`, { waitUntil: 'networkidle2' });
      await page.waitForSelector('.gnode', { timeout: 20000 });
      await page.select('[data-act="pick-process"]', spec.id);
      await wait(400);
      await page.select('[data-act="pick-cut"]', '999');
      await wait(700);
      // Selecting a step is what puts the wait on every connection, so the label check below is not vacuous.
      await page.evaluate(() => document.querySelector('.gnode').dispatchEvent(new MouseEvent('click', { bubbles: true })));
      await wait(600);
      const seen = await page.evaluate(() => {
        const rect = (el) => { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; };
        const overlap = (a, b) => !(a.x + a.w <= b.x + 0.5 || b.x + b.w <= a.x + 0.5 || a.y + a.h <= b.y + 0.5 || b.y + b.h <= a.y + 0.5);
        const nodes = [...document.querySelectorAll('.gnode')].map((g) => ({ id: g.dataset.node, box: rect(g.querySelector('rect')), count: g.querySelector('.nc').textContent, label: g.querySelector('.nl').textContent }));
        const labels = [...document.querySelectorAll('.elab')].map((g) => ({ id: g.dataset.elab, box: rect(g.querySelector('rect')), text: g.textContent }));
        const boxes = nodes.map((n) => n.box);
        const ends = [...document.querySelectorAll('.gedge')].map((p) => {
          const len = p.getTotalLength(); const pt = p.getPointAtLength(len);
          const m = p.getScreenCTM();
          const x = m.a * pt.x + m.c * pt.y + m.e, y = m.b * pt.x + m.d * pt.y + m.f;
          return { id: p.dataset.edge, x, y };
        });
        return { nodes, labels, ends, text: document.body.innerText, scope: document.querySelector('.screen-scope').innerText };
      });
      const t = truth(spec.id);
      assert.equal(errors.length, 0, spec.id + ': no page error (' + errors.join(' | ') + ')');
      assert.equal(seen.nodes.length, t.activities.length, spec.id + ': every activity is drawn');
      assert.ok(seen.scope.includes(String(t.cases)) || seen.scope.includes(t.cases.toLocaleString('en-GB')), spec.id + ': the scope names the case count ' + t.cases);
      // 1. no two step boxes overlap
      for (let i = 0; i < seen.nodes.length; i += 1) for (let j = i + 1; j < seen.nodes.length; j += 1) {
        const a = seen.nodes[i].box, b = seen.nodes[j].box;
        assert.ok(a.x + a.w <= b.x + 0.5 || b.x + b.w <= a.x + 0.5 || a.y + a.h <= b.y + 0.5 || b.y + b.h <= a.y + 0.5, spec.id + ': ' + seen.nodes[i].id + ' ' + JSON.stringify(a) + ' and ' + seen.nodes[j].id + ' ' + JSON.stringify(b) + ' overlap');
      }
      assert.ok(seen.labels.length >= 2, spec.id + ': connections carry their wait label (' + seen.labels.length + ' shown)');
      // 2. no two edge labels overlap
      for (let i = 0; i < seen.labels.length; i += 1) for (let j = i + 1; j < seen.labels.length; j += 1) {
        const a = seen.labels[i].box, b = seen.labels[j].box;
        assert.ok(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y, spec.id + ': labels ' + seen.labels[i].id + ' and ' + seen.labels[j].id + ' overlap');
      }
      // 3. every connection terminates on a step
      for (const end of seen.ends) {
        const hit = seen.nodes.some((n) => end.x >= n.box.x - 3 && end.x <= n.box.x + n.box.w + 3 && end.y >= n.box.y - 3 && end.y <= n.box.y + n.box.h + 3);
        assert.ok(hit, spec.id + ': ' + end.id + ' ends at ' + Math.round(end.x) + ',' + Math.round(end.y) + ' which is not on a step');
      }
      // 4. every count on screen is the engine's own count of the cases that recorded that step
      for (const n of seen.nodes) {
        const printed = Number(n.count.replace(/[^\d]/g, ''));
        if (n.id === '__other') continue;
        assert.equal(printed, t.count([n.id]), spec.id + ': the count on ' + n.id);
      }
      // 5. the drill's own count equals the figure that opened it, and its rows are that set
      const opened = await page.evaluate(() => {
        const b = document.querySelector('[data-act="open-cases"]');
        if (!b) return null;
        const printed = Number(b.textContent.replace(/[^\d]/g, ''));
        b.click();
        return { printed };
      });
      if (opened) {
        await wait(500);
        const drill = await page.evaluate(() => {
          const d = document.querySelector('.pg-drill');
          if (!d) return null;
          const head = Number((d.querySelector('.dh-sub').textContent.match(/[\d,]+/) || ['0'])[0].replace(/,/g, ''));
          return { head, rows: d.querySelectorAll('tbody tr').length, sub: d.querySelector('.dh-sub').textContent.replace(/\s+/g, ' ') };
        });
        assert.ok(drill, spec.id + ': the drill opened');
        assert.equal(drill.head, opened.printed, spec.id + ': the drill carries the count that opened it');
        assert.ok(drill.rows > 0, spec.id + ': the drill has rows');
        assert.ok(drill.rows <= opened.printed, spec.id + ': the drill never shows more rows than its count');
        // A truncated drill says so, in the same words everywhere: showing N of M.
        if (drill.rows < opened.printed) assert.match(drill.sub, new RegExp('showing ' + drill.rows + ' of ' + opened.printed), spec.id + ': the drill says it is showing a part of its set');
        else assert.ok(!/showing/.test(drill.sub), spec.id + ': a complete drill does not claim to be partial');
      }
      // 6. nothing on the page is a failure string
      for (const bad of FAILURE) assert.ok(!seen.text.includes(bad), spec.id + ': the page painted "' + bad + '"');
      await page.close();
    }
  } finally {
    await browser.close();
    child.kill();
  }
});
