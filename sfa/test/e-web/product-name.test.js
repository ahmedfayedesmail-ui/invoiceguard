import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Round 8 UX H2: the server serves these pages without sign-in, and they said "Settlement Fee Auditor" with a different name from
// the admin product a person signs in to. One product, one name in everything a person reads. The engine's own name inside a report
// header is a separate, owner-decided matter and is not touched here.
const PAGES = ['web/index.html', 'web/workspace.html', 'web/methodology.html', 'web/office/index.html', 'web/office/queue.html', 'web/office/portfolio.html', 'web/office/office.html'];

test('UXR8-H2 every served page names the product InvoiceGuard, not the engine', () => {
  for (const p of PAGES) {
    const html = readFileSync(new URL('../../' + p, import.meta.url), 'utf8');
    assert.equal(/Settlement Fee Auditor/.test(html), false, p + ' still says "Settlement Fee Auditor" to a person who opens it');
    assert.match(html, /InvoiceGuard/, p + ' never names the product');
  }
});
