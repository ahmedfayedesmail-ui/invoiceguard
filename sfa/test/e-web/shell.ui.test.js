// The shell spec, section 6, asserted in a real browser at three widths. Every assertion here fails if the behaviour is
// removed: each one was run against a mutation of the code it protects, and the mutation output is in
// docs/verification/shell-contract/. SYNTHETIC data only.
//
// The six properties:
// SH-1 no element, attribute or text node in the rendered frame says "soon" (the registry has no such state).
// SH-2 every rail item's route resolves to a screen, and the breadcrumb names that screen from the registry.
// SH-3 every destination reachable at 1440 is reachable at 390 through the tab bar or the More sheet.
// SH-4 exactly one mode control is visible at every width, and the top bar shows the mode as a word when the switch is in the sheet.
// SH-5 the mode survives a route change.
// SH-6 a capability the registry marks hidden renders nothing anywhere.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { CAPABILITIES, forRoute, groupsFor } from '../../web/app/model/capabilities.js';

const CHROME = process.env.CHROME_BIN || '/usr/bin/google-chrome';
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const skip = process.env.SFA_SKIP_UI === '1' && 'SFA_SKIP_UI=1';

const PORT = 9300 + Math.floor(Math.random() * 500);
const BASE = `http://127.0.0.1:${PORT}`;
let proc = null;
let browser = null;

test.before(async () => {
  proc = spawn(process.execPath, ['tools/serve-app.mjs', '--port', String(PORT)], { cwd: ROOT, stdio: 'ignore' });
  for (let i = 0; i < 120; i += 1) {
    try { const r = await fetch(`${BASE}/web/app/index.html`); if (r.ok) break; } catch {}
    await new Promise((r) => setTimeout(r, 100));
  }
  const puppeteer = (await import('puppeteer-core')).default;
  browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
});

test.after(async () => { if (browser) await browser.close(); if (proc) proc.kill(); });

/** Open the app at a width and a hash route, and wait until the screen behind the route has drawn something. */
async function open(width, hash = '/') {
  const page = await browser.newPage();
  await page.setViewport({ width, height: width < 600 ? 844 : 900 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.evaluateOnNewDocument(() => { try { localStorage.removeItem('ig.mode'); } catch {} });
  await page.goto(`${BASE}/web/app/index.html#${hash}`, { waitUntil: 'networkidle2' });
  await drawn(page);
  return { page, errors };
}

const drawn = (page) => page.waitForFunction(() => {
  const v = document.querySelector('#view');
  return !!v && v.innerText.trim().length > 20;
}, { timeout: 15000 });

/** Visible means laid out and not display:none, not hidden, and not inside a [hidden] ancestor. */
const countVisible = (page, sel) => page.evaluate((s) => [...document.querySelectorAll(s)].filter((e) => {
  const r = e.getBoundingClientRect();
  if (!(r.width > 0 && r.height > 0)) return false;
  if (e.closest('[hidden]')) return false;
  for (let n = e; n && n.nodeType === 1; n = n.parentElement) { const cs = getComputedStyle(n); if (cs.display === 'none' || cs.visibility === 'hidden') return false; }
  return true;
}).length, sel);

const openSheet = async (page) => {
  const expanded = await page.$eval('.tab-more', (e) => e.getAttribute('aria-expanded'));
  if (expanded !== 'true') await page.click('.tab-more');
  await page.waitForFunction(() => !document.getElementById('more-sheet').hasAttribute('hidden'));
};

const gotoRoute = async (page, route) => {
  await page.evaluate((r) => { location.hash = r; }, route);
  await page.waitForFunction((r) => location.hash.replace(/^#/, '') === r, {}, route);
  await drawn(page);
};

test('SH-1 nothing in the rendered frame says "soon", at 1440 and at 390 with the sheet open', { skip }, async () => {
  for (const width of [1440, 390]) {
    const { page, errors } = await open(width);
    try {
      if (width < 768) await openSheet(page);
      const hits = await page.evaluate(() => {
        const out = [];
        const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        for (let n = w.nextNode(); n; n = w.nextNode()) {
          const t = n.textContent || '';
          if (/\bsoon\b/i.test(t)) out.push({ where: 'text', t: t.trim().slice(0, 80) });
        }
        for (const e of document.querySelectorAll('*')) {
          for (const a of ['title', 'aria-label', 'placeholder', 'alt']) {
            const v = e.getAttribute(a);
            if (v && /\bsoon\b/i.test(v)) out.push({ where: a, t: v.slice(0, 80) });
          }
        }
        return out;
      });
      assert.deepEqual(hits, [], width + ': the frame must not promise anything later: ' + JSON.stringify(hits));
      assert.deepEqual(errors, [], width + ': the page logged errors: ' + errors.join(' | '));
    } finally { await page.close(); }
  }
  // And the registry has no state that could render such a thing: the only states are shipped and hidden.
  for (const c of CAPABILITIES) assert.ok(['shipped', 'hidden'].includes(c.state), c.id + ': the state is shipped or hidden, nothing else');
});

test('SH-2 every rail item\u2019s route resolves to a screen named from the registry', { skip }, async () => {
  const { page } = await open(1440);
  try {
    const items = await page.$$eval('#rail button.nav-item', (els) => els.map((e) => ({ id: e.dataset.navId, route: e.dataset.route, label: e.innerText.trim() })));
    const expected = groupsFor('simple').flatMap((g) => g.items).map((c) => c.id);
    assert.ok(expected.length >= 2, 'the registry ships items in Simple mode');
    assert.deepEqual(items.map((i) => i.id), expected, 'the rail is the registry, in the registry order: ' + JSON.stringify(items));
    for (const item of items) {
      assert.ok(item.route, item.id + ': a shipped rail item carries a route');
      await gotoRoute(page, item.route);
      const state = await page.evaluate(() => ({
        crumb: document.querySelector('#topbar .crumb b')?.innerText.trim() || '',
        text: document.querySelector('#view').innerText,
        current: [...document.querySelectorAll('#rail button.nav-item')].filter((e) => e.getAttribute('aria-current') === 'page').map((e) => e.dataset.navId),
      }));
      assert.ok(!/did not load|Not found/i.test(state.text), item.route + ' did not resolve to a screen: ' + state.text.slice(0, 160));
      const entry = forRoute(item.route);
      assert.ok(entry, item.route + ': the route is in the registry');
      assert.equal(state.crumb, entry.label, item.route + ': the breadcrumb names the screen from the registry');
      assert.deepEqual(state.current, [item.id], item.route + ': the item that was navigated to is the one marked current');
    }
  } finally { await page.close(); }
});

test('SH-3 every destination reachable at 1440 is reachable at 390 through the bar or the sheet', { skip }, async () => {
  const wide = await open(1440);
  const wideRoutes = await wide.page.$$eval('#rail button.nav-item', (els) => els.map((e) => e.dataset.route));
  await wide.page.close();

  const { page } = await open(390);
  try {
    const barRoutes = await page.$$eval('.tab-slot[data-route]', (els) => els.map((e) => e.dataset.route));
    assert.equal(await countVisible(page, '#rail'), 0, 'the rail is not rendered below 768');
    await openSheet(page);
    const sheetRoutes = await page.$$eval('#more-sheet .sheet-item[data-route]', (els) => els.map((e) => e.dataset.route));
    const smallRoutes = new Set([...barRoutes, ...sheetRoutes]);
    for (const r of wideRoutes) assert.ok(smallRoutes.has(r), 'a destination reachable at 1440 is not reachable at 390: ' + r);

    // Reachable means navigable: each one is activated through the bar or the sheet and draws its screen.
    for (const r of wideRoutes) {
      if (barRoutes.includes(r)) {
        await page.click(`.tab-slot[data-route="${r}"]`);
        await page.waitForFunction((x) => location.hash.replace(/^#/, '') === x, {}, r);
      } else {
        await openSheet(page);
        await page.click(`#more-sheet .sheet-item[data-route="${r}"]`);
        await page.waitForFunction((x) => location.hash.replace(/^#/, '') === x, {}, r);
      }
      await drawn(page);
      const text = await page.$eval('#view', (e) => e.innerText);
      assert.ok(text.trim().length > 20 && !/did not load/i.test(text), r + ' did not draw from the bar or the sheet');
    }
  } finally { await page.close(); }
});

test('SH-4 exactly one mode control is visible at every width, and the top bar names the mode when the switch is in the sheet', { skip }, async () => {
  // 1440: the switch, in the top bar, and no word.
  {
    const { page } = await open(1440);
    try {
      assert.equal(await countVisible(page, '#topbar .mode-switch'), 1, '1440: one visible switch in the top bar');
      assert.equal(await countVisible(page, '#topbar .mode-word'), 0, '1440: the word is not shown beside the switch');
      assert.equal(await countVisible(page, '.mode-switch'), 1, '1440: no second mode control anywhere');
    } finally { await page.close(); }
  }
  // 820: the sheet does not exist here (the tab bar is below 768), so the switch stays in the top bar.
  {
    const { page } = await open(820);
    try {
      assert.equal(await countVisible(page, '.tabbar'), 0, '820: no tab bar at this width');
      assert.equal(await countVisible(page, '#topbar .mode-switch'), 1, '820: the mode is still changeable at this width');
      assert.equal(await countVisible(page, '.mode-switch'), 1, '820: one mode control, not two');
    } finally { await page.close(); }
  }
  // 390: the word in the top bar, the switch in the sheet, never both switches visible at once.
  {
    const { page } = await open(390);
    try {
      assert.equal(await countVisible(page, '#topbar .mode-switch'), 0, '390: the switch is not in the top bar');
      assert.equal(await countVisible(page, '#topbar .mode-word'), 1, '390: the top bar names the current mode');
      assert.equal((await page.$eval('#topbar .mode-word', (e) => e.innerText.trim())), 'Simple', '390: the word is the current mode');
      await openSheet(page);
      assert.equal(await countVisible(page, '#more-sheet .mode-switch'), 1, '390: the sheet carries one switch');
      assert.equal(await countVisible(page, '.mode-switch'), 1, '390: exactly one mode control is visible at a time');
    } finally { await page.close(); }
  }
});

test('SH-5 the mode survives a route change', { skip }, async () => {
  const { page } = await open(390);
  try {
    await openSheet(page);
    await page.click('#more-sheet .mode-btn[data-mode="advanced"]');
    await page.waitForFunction(() => document.documentElement.dataset.mode === 'advanced');
    assert.equal(await page.evaluate(() => localStorage.getItem('ig.mode')), 'advanced', 'the mode is stored, so it survives a reload too');
    assert.equal(await page.$eval('#topbar .mode-word', (e) => e.innerText.trim()), 'Advanced', 'the word follows the mode');

    const route = await page.$eval('.tab-slot[data-route]:not(.tab-more)', (e) => e.dataset.route);
    await page.click(`.tab-slot[data-route="${route}"]`);
    await page.waitForFunction((r) => location.hash.replace(/^#/, '') === r, {}, route);
    await drawn(page);
    assert.equal(await page.evaluate(() => document.documentElement.dataset.mode), 'advanced', 'the mode survives the route change');
    assert.equal(await page.$eval('#topbar .mode-word', (e) => e.innerText.trim()), 'Advanced', 'and the top bar still names it');
    await openSheet(page);
    assert.equal(await page.$eval('#more-sheet .mode-btn[data-mode="advanced"]', (e) => e.getAttribute('aria-pressed')), 'true', 'the switch still shows the mode after navigating');
  } finally { await page.close(); }
});

test('SH-6 a capability the registry marks hidden renders nothing anywhere', { skip }, async () => {
  const hidden = CAPABILITIES.filter((c) => c.state === 'hidden');
  assert.ok(hidden.length >= 2, 'the registry carries hidden capabilities for this to test');
  for (const width of [1440, 390]) {
    const { page } = await open(width);
    try {
      if (width < 768) await openSheet(page);
      for (const c of hidden) {
        assert.equal(await page.$(`[data-nav-id="${c.id}"]`), null, width + ': a hidden capability renders no nav item: ' + c.id);
        if (c.route) assert.equal(await page.$(`[data-route="${c.route}"]`), null, width + ': a hidden capability renders no route control: ' + c.id);
        const text = await page.$eval('body', (e) => e.innerText);
        assert.ok(!text.includes(c.label), width + ': a hidden capability is not named anywhere in the frame: ' + c.id + ' (' + c.label + ')');
        if (c.tabLabel) assert.ok(!text.split('\n').map((s) => s.trim()).includes(c.tabLabel), width + ': a hidden capability does not hold a tab: ' + c.tabLabel);
      }
      // Control: the shipped items in this mode are all present, so the test above is not passing because nothing rendered.
      const mode = await page.evaluate(() => document.documentElement.dataset.mode === 'advanced' ? 'advanced' : 'simple');
      const expected = groupsFor(mode).flatMap((g) => g.items).map((c) => c.id);
      assert.ok(expected.length >= 2, 'the registry ships items in ' + mode + ' mode');
      for (const id of expected) assert.ok(await page.$(`[data-nav-id="${id}"]`), width + ': a shipped capability renders: ' + id);
    } finally { await page.close(); }
  }
});
