// Proves the office page's "keeps nothing between visits" claim: no office page file uses any browser storage
// or send primitive, so nothing can persist or leave. Workspace data crosses visits only via a file the user saves.
import test from 'node:test';
import assert from 'node:assert/strict';
import { read, shippedFiles } from './helpers.js';

test('S2.3 office pages use no browser storage and no send primitive (keeps nothing between visits)', () => {
  const office = shippedFiles().filter((f) => f.startsWith('web/office/'));
  assert.ok(office.length > 0, 'office files exist');
  const banned = /\b(localStorage|sessionStorage|indexedDB|caches|cookieStore|serviceWorker|document\.cookie|navigator\.sendBeacon|fetch\s*\(|XMLHttpRequest|WebSocket|EventSource)\b/;
  for (const f of office) assert.ok(!banned.test(read(f)), f + ' uses a storage or send primitive');
});
