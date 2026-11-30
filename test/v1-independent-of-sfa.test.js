// Round 2, claims audit C: the v1 production parser must not import from sfa/ (Dockerfile COPY . . and src/app.js make that a production dependency).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
test('src/vidr.js and src/txid.js do not import from sfa/', () => {
  for (const f of ['src/vidr.js', 'src/txid.js']) assert.ok(!/from\s+['"][^'"]*sfa\//.test(readFileSync(new URL('../' + f, import.meta.url), 'utf8')), f + ' re-exports from sfa/');
});
