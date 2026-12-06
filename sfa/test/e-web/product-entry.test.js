// The product's entry point is web/app/. web/index.html is legacy: kept because existing tests load it, never shipped,
// never linked. This test enforces the first part rather than noting it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { observed } from '../../tools/lib/observed.mjs';

const ROOT = new URL('../../', import.meta.url).pathname;

test('the server sends /app to the new surface and marks the old one legacy', () => {
  const src = readFileSync(join(ROOT, 'src/server/http.js'), 'utf8');
  assert.match(src, /'\/app', '\/app\/'/, 'the server has no /app entry point');
  // The server root is web/, so the page is at /app/index.html. The old assertion required '/web/app/index.html', which is a path that 404s there (see app-real-server.ui.test.js).
  assert.match(src, /'\/app\/index\.html'/, 'the /app entry does not resolve to the new surface');
  assert.doesNotMatch(src, /: '\/web\/app\/index\.html'/, 'the /app entry points at a path that does not exist under the web root');
  const legacyLine = src.split('\n').find((l) => l.includes('/auditor'));
  assert.ok(legacyLine, 'the legacy address is not declared');
  assert.match(src, /\/auditor is LEGACY/, 'the old surface is not declared legacy where it is served');
});

test('the new surface is a shell: no styles and no page logic in its html', () => {
  const html = readFileSync(join(ROOT, 'web/app/index.html'), 'utf8');
  assert.ok(html.length < 2000, `the shell is ${html.length} bytes: it is becoming a page`);
  assert.ok(!/<style/i.test(html), 'the shell carries inline styles');
  assert.match(html, /styles\/tokens\.css/);
  assert.match(html, /type="module"/);
});

test('no shipped file names the legacy page', () => {
  const dirs = ['src'];
  let scanned = 0; const hits = [];
  const walk = (dir) => {
    for (const name of readdirSync(join(ROOT, dir))) {
      const rel = join(dir, name);
      if (statSync(join(ROOT, rel)).isDirectory()) { walk(rel); continue; }
      if (!rel.endsWith('.js')) continue;
      scanned++;
      const src = readFileSync(join(ROOT, rel), 'utf8');
      for (const line of src.split('\n')) if (line.includes('web/index.html') && !line.includes('LEGACY')) hits.push(`${rel}: ${line.trim().slice(0, 100)}`);
    }
  };
  walk('src');
  assert.equal(observed(scanned, 'source files scanned for the legacy page'), scanned);
  assert.deepEqual(hits, [], 'a shipped file still names the legacy page');
});
