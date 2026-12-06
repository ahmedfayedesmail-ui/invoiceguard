// Every HTML page the product ships must carry its own meta Content-Security-Policy that is at least as strict as the header the server sends
// (BASE_HEADERS in src/server/http.js), so a page opened any other way than through that server is not left with no policy.
// "At least as strict": for every fetch directive the header sets, the page's effective source list (its own, else its default-src) must be a
// subset of the header's. frame-ancestors is ignored in a meta policy by browsers, so it is not compared.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const parse = (s) => { const m = new Map(); for (const part of String(s).split(';')) { const t = part.trim().split(/\s+/).filter(Boolean); if (t.length) m.set(t[0].toLowerCase(), t.slice(1)); } return m; };
const headerCsp = (() => { const src = readFileSync(join(ROOT, 'src/server/http.js'), 'utf8'); const m = src.match(/BASE_HEADERS = Object\.freeze\(\{[^}]*'Content-Security-Policy': "([^"]+)"/); assert.ok(m, 'BASE_HEADERS CSP not found in http.js'); return m[1]; })();
const htmlFiles = (dir) => readdirSync(dir).flatMap((n) => { const p = join(dir, n); return statSync(p).isDirectory() ? htmlFiles(p) : p.endsWith('.html') ? [p] : []; });
const pages = htmlFiles(join(ROOT, 'web'));
const effective = (pol, d) => pol.get(d) ?? pol.get('default-src') ?? null; // null = unrestricted
const NONE = ["'none'"];
const subsetOf = (a, b) => (a === null ? b === null : (b === null ? true : (a.length === 1 && a[0] === "'none'") || a.every((x) => b.includes(x))));

export function metaOf(html) { const m = html.match(/<meta[^>]+http-equiv=["']Content-Security-Policy["'][^>]*content="([^"]*)"/i); return m ? m[1] : null; }

test('CSP-1 the shipped page list is not empty and includes the product entry point', () => {
  assert.ok(pages.length >= 8, String(pages.length));
  assert.ok(pages.some((p) => relative(ROOT, p) === 'web/app/index.html'));
});

for (const p of pages) {
  const name = relative(ROOT, p);
  test(`CSP-2 ${name} has a meta policy at least as strict as the server header`, () => {
    const meta = metaOf(readFileSync(p, 'utf8'));
    assert.ok(meta, `${name} has no meta Content-Security-Policy`);
    const pol = parse(meta), base = parse(headerCsp);
    assert.deepEqual(pol.get('default-src'), NONE, 'default-src must be none');
    assert.deepEqual(pol.get('base-uri'), NONE, 'base-uri must be none');
    assert.deepEqual(pol.get('form-action'), NONE, 'form-action must be none');
    const conn = effective(pol, 'connect-src'); assert.ok(conn && conn.length === 1 && ["'self'", "'none'"].includes(conn[0]), `connect-src is ${conn}`);
    for (const [d, srcs] of base) { if (d === 'frame-ancestors') continue; assert.ok(subsetOf(effective(pol, d), srcs), `${name}: ${d} is wider than the header (${effective(pol, d)} vs ${srcs})`); }
    for (const d of pol.keys()) if (!base.has(d)) assert.ok(d === 'default-src' || base.has('default-src'), `${name}: ${d} not in header`);
    assert.ok(!(pol.get('script-src') ?? []).some((x) => /unsafe-eval|unsafe-inline|\*|^https?:/.test(x)), 'script-src is loosened');
  });
}

test('CSP-4 a page that loads fonts says font-src \'self\' in its meta policy, and the header says it too; nothing wider', () => {
  const base = parse(headerCsp); assert.deepEqual(base.get('font-src'), ["'self'"], 'the header needs font-src self');
  let using = 0;
  for (const p of pages) {
    const html = readFileSync(p, 'utf8'); if (!/fonts\.css/.test(html)) continue; using += 1;
    assert.deepEqual(parse(metaOf(html)).get('font-src'), ["'self'"], relative(ROOT, p));
  }
  assert.ok(using >= 1);
  const css = readFileSync(join(ROOT, 'web/app/styles/fonts.css'), 'utf8'); assert.ok(!/url\(\s*['"]?data:/.test(css), 'fonts.css embeds a data: font, which font-src self refuses');
});

test('CSP-3 the comparison itself bites: a page with no meta, a wider connect-src, and a wider script-src each fail it', () => {
  const base = parse(headerCsp);
  const wider = (policy) => { const pol = parse(policy); for (const [d, srcs] of base) { if (d === 'frame-ancestors') continue; if (!subsetOf(effective(pol, d), srcs)) return true; } return false; };
  assert.equal(metaOf('<html><head></head></html>'), null);
  assert.ok(wider("default-src 'none'; connect-src *"));
  assert.ok(wider("default-src 'none'; script-src 'self' https://x.example"));
  assert.ok(!wider("default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; img-src data:; connect-src 'none'"));
});
