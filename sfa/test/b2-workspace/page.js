// Live-page harness for the workspace page (puppeteer-core, real Chrome). Synthetic files only. Counts real input events with a recorder injected by the harness, never by shipped code.
import { readFileSync, writeFileSync, mkdtempSync, readdirSync, existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
export const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const CHROME = process.env.CHROME_BIN || '/usr/bin/google-chrome';
/**
 * The browser these live-page tests need, checked BEFORE a launch is attempted.
 *
 * A puppeteer launch with a path that does not exist used to surface as a test that printed nothing and never returned, which removes the
 * file from every later count without anyone noticing (a red line is worth more than a silence). This throws one sentence naming the path
 * it looked for, so a machine without Chrome answers with a reason, and SFA_SKIP_UI=1 remains the deliberate way to skip these files.
 */
export function chromePath() {
  if (!existsSync(CHROME)) throw new Error('live-page tests need a Chrome binary and there is none at ' + CHROME + '. Set CHROME_BIN to a Chrome or Chromium binary, or run with SFA_SKIP_UI=1 to skip these files on purpose.');
  return CHROME;
}
const MIME = { html: 'text/html', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css' };
export const skip = process.env.SFA_SKIP_UI === '1' && 'SFA_SKIP_UI=1';

export async function withWorkspacePage(fn, { width = 1280, height = 900 } = {}) {
  // Checked before anything is started: a throw after the local server is listening leaves a handle open and the run never ends, which is
  // the same silence as a hang with a different cause. Nothing is created until the browser is known to exist.
  const browserPath = chromePath();
  const puppeteer = (await import('puppeteer-core')).default;
  const hits = [];
  const server = createServer((req, res) => { const p = new URL(req.url, 'http://x').pathname; const f = p === '/' ? 'web/workspace.html' : p.slice(1); hits.push(p); if (!/^(web|src|gen)\//.test(f)) { res.writeHead(404); return res.end(); } try { res.writeHead(200, { 'content-type': MIME[f.split('.').pop()] ?? 'text/plain' }); res.end(readFileSync(ROOT + f)); } catch { res.writeHead(404); res.end(); } });
  await new Promise((r) => server.listen(0, r));
  // A launch that cannot start, or a page that never answers, must end as a failure with a reason rather than as silence.
  const browser = await puppeteer.launch({ executablePath: browserPath, headless: 'new', args: ['--no-sandbox'], timeout: 30_000, protocolTimeout: 60_000 });
  const dir = mkdtempSync(tmpdir() + '/sfa-ws-'); const dl = mkdtempSync(tmpdir() + '/sfa-wsdl-');
  try {
    const page = await browser.newPage(); await page.setViewport({ width, height });
    const cdp = await page.createCDPSession(); await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: dl });
    const errors = []; page.on('pageerror', (e) => errors.push(String(e))); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    // recorder: real events, counted per kind
    await page.evaluateOnNewDocument(() => { window.__ev = { click: 0, key: 0, input: 0, change: 0 }; addEventListener('click', (e) => { if (e.isTrusted) window.__ev.click++; }, true); addEventListener('keydown', (e) => { if (e.isTrusted) window.__ev.key++; }, true); addEventListener('input', (e) => { if (e.isTrusted) window.__ev.input++; }, true); addEventListener('change', (e) => { if (e.isTrusted) window.__ev.change++; }, true); });
    await page.goto(`http://127.0.0.1:${server.address().port}/web/workspace.html`, { waitUntil: 'networkidle0' });
    const write = (name, text) => { const p = `${dir}/${name}`; writeFileSync(p, text); return p; };
    const events = () => page.evaluate(() => ({ ...window.__ev }));
    const saved = () => readdirSync(dl).filter((n) => !n.endsWith('.crdownload'));
    const waitSaved = async (n = 1) => { for (let i = 0; i < 100; i++) { if (saved().length >= n) return `${dl}/${saved().sort().pop()}`; await new Promise((r) => setTimeout(r, 100)); } throw new Error('no download'); };
    return await fn({ page, write, events, errors, hits, dir, dl, waitSaved, saved });
  } finally { await browser.close(); server.close(); }
}
