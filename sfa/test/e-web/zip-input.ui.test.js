// The zip seam through the page, in real Chrome. SYNTHETIC files only. A missing Chrome fails the run.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { readFileSync, writeFileSync, mkdtempSync, existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { extname } from 'node:path';
import { generate } from '../../gen/generate.js';
import { SCENARIOS } from '../g-quality/harness/scenarios.js';
import { unpackChosen } from '../../web/ui/zip-input.js';

// Test-only zip writer. o: { method 0|8, flags, lieUsize, lieCsize, lieCrc, localName, version } per entry; z: { comment, disk, count }.
function zip(entries, z = {}) {
  const parts = []; const cd = []; let off = 0;
  for (const e of entries) {
    const name = Buffer.from(e.name, 'utf8'); const data = Buffer.from(e.data ?? '');
    const method = e.method ?? 8; const comp = e.rawComp ?? (method === 8 ? zlib.deflateRawSync(data) : data);
    const crc = e.lieCrc ?? zlib.crc32(data); const usize = e.lieUsize ?? data.length; const csize = e.lieCsize ?? comp.length; const flags = e.flags ?? 0;
    const lname = Buffer.from(e.localName ?? e.name, 'utf8');
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034B50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(flags, 6); lh.writeUInt16LE(method, 8); lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(csize, 18); lh.writeUInt32LE(usize, 22); lh.writeUInt16LE(lname.length, 26);
    parts.push(lh, lname, comp);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014B50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(flags, 8); ch.writeUInt16LE(method, 10); ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(csize, 20); ch.writeUInt32LE(usize, 24); ch.writeUInt16LE(name.length, 28); ch.writeUInt32LE(off, 42);
    cd.push(ch, name); off += 30 + lname.length + comp.length;
  }
  const cdb = Buffer.concat(cd); const comment = Buffer.from(z.comment ?? '');
  const eo = Buffer.alloc(22); eo.writeUInt32LE(0x06054B50, 0); eo.writeUInt16LE(z.disk ?? 0, 4); eo.writeUInt16LE(z.cdDisk ?? 0, 6); eo.writeUInt16LE(z.thisCount ?? entries.length, 8); eo.writeUInt16LE(z.count ?? entries.length, 10); eo.writeUInt32LE(cdb.length, 12); eo.writeUInt32LE(off, 16); eo.writeUInt16LE(comment.length, 20);
  return new Uint8Array(Buffer.concat([...parts, cdb, eo, comment]));
}
const TXT = 'settlement-id\tamount\nS1\t1.00\n';
const refused = async (bytes, code, opts) => { const r = await readZip(bytes, opts); assert.equal(r.ok, false, 'should be refused'); assert.equal(r.error, code, r.message); return r; };
const CHROME = process.env.CHROME_BIN || ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(existsSync) || '/usr/bin/google-chrome';
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let server, base, browser, dir; const to = { timeout: 120000 };
before(async () => {
  const puppeteer = (await import('puppeteer-core')).default; dir = mkdtempSync(tmpdir() + '/sfa-zip-');
  server = createServer((req, res) => { const p = decodeURIComponent(new URL(req.url, 'http://x').pathname); const f = p === '/' ? 'web/index.html' : p.slice(1);
    if (f.includes('..') || /^(test|node_modules|\.git|docs)\//.test(f)) { res.writeHead(404); return res.end(); }
    try { const b = readFileSync(ROOT + f); res.writeHead(200, { 'content-type': MIME[extname(f)] ?? 'application/octet-stream' }); res.end(b); } catch { res.writeHead(404); res.end(); } });
  await new Promise((r) => server.listen(0, '127.0.0.1', r)); base = `http://127.0.0.1:${server.address().port}`;
  browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox'] });
});
after(async () => { await browser?.close(); server?.close(); });
async function open() { const page = await browser.newPage(); page.on('pageerror', (e) => (page.__errs ??= []).push(String(e))); await page.goto(base + '/web/index.html', { waitUntil: 'networkidle0' }); return page; }
async function choose(page, name, bytes) { const list = Array.isArray(bytes) ? bytes : [bytes]; const ps = list.map((b, i) => { const p = `${dir}/${i}-${name}`; writeFileSync(p, b); return p; }); await (await page.$('#settle')).uploadFile(...ps); await sleep(2000); }
const text = (page, sel) => page.$eval(sel, (e) => e.textContent);
const g = generate({ seed: 3 }); const S4 = SCENARIOS.find((x) => x.id === 's01-fee-step-one-sku').build().input.settlements; // four files, produces findings

test('the settlement box accepts a .zip and says so in plain words', async () => {
  const html = readFileSync(ROOT + 'web/index.html', 'utf8'); assert.match(html, /id="settle"[^>]*accept="[^"]*\.zip/); assert.match(html, /A zip file of report files works too\./);
});
test('unpackChosen: a plain file passes through untouched; a zip becomes its report files', async () => {
  const plain = new File(['a\tb\n'], 'p.txt'); const z = new File([zip([{ name: 's.txt', data: g.files[0] }])], 'z.zip');
  const { files: r, skipped } = await unpackChosen([plain, z]); assert.equal(r[0], plain); assert.equal(r.length, 2); assert.equal(await r[1].text(), g.files[0]); assert.equal(r[1].name, 'z.zip / s.txt'); assert.deepEqual(skipped, []);
});
test('in the page: four zipped settlements give the same result page as the four plain files, and that page has findings', to, async () => {
  const run = async (name, bytes) => { const pg = await open(); await choose(pg, name, bytes); await pg.click('#run'); await pg.waitForSelector('#out .money', { timeout: 40000 }); const t = await text(pg, '#out'); assert.deepEqual(pg.__errs ?? [], []); await pg.close(); return t; };
  const a = await run('plain.txt', S4); const b = await run('report.zip', zip(S4.map((d, i) => ({ name: `settlement-${i + 1}.txt`, data: d }))));
  assert.match(a, /\d+\.\d\d EUR/); assert.equal(b, a);
});
test('in the page: a tiny zip holding 62 MB is refused in the same words as the 62 MB file itself', to, async () => {
  const big = Buffer.alloc(62e6, 65);
  const p1 = await open(); await choose(p1, 'big.zip', zip([{ name: 'r.txt', data: big }]));
  const viaZip = await text(p1, '#inputerr'); await p1.close();
  const p2 = await open(); await choose(p2, 'big.zip.txt', big); const direct = await text(p2, '#inputerr'); await p2.close();
  assert.match(viaZip, /over the size limit/); assert.match(viaZip, /Nothing was checked/);
  assert.equal(viaZip.replace('big.zip', 'X'), direct.replace('big.zip.txt', 'X'));
});

test('files in a zip that are not reports are named on the page with a reason, never dropped silently', to, async () => {
  const pg = await open();
  await choose(pg, 'mixed.zip', zip([{ name: 'settlement.txt', data: S4[0] }, { name: 'notes.pdf', data: 'x' }, { name: 'photo.png', data: 'y' }]));
  const t = await text(pg, '#list-settle'); assert.match(t, /notes\.pdf/); assert.match(t, /photo\.png/); assert.match(t, /Not read as a report/); assert.match(t, /left out: not a report file we read/); assert.match(t, /settlement\.txt/);
  assert.deepEqual(pg.__errs ?? [], []); await pg.close();
});
test('dropping a zip on the settlement box works the same as choosing it', to, async () => {
  const pg = await open(); const b64 = Buffer.from(zip([{ name: 'settlement.txt', data: S4[0] }, { name: 'notes.pdf', data: 'x' }])).toString('base64');
  await pg.evaluate((b64) => { const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)); const dt = new DataTransfer(); dt.items.add(new File([bin], 'dropped.zip')); document.querySelector('#drop-settle').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true })); }, b64);
  await sleep(2000); const t = await text(pg, '#list-settle'); assert.match(t, /dropped\.zip \/ settlement\.txt/); assert.match(t, /notes\.pdf/); await pg.close();
});
