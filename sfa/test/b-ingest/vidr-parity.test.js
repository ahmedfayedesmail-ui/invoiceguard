// Two VIdR parsers exist on purpose and must not drift apart where they overlap.
// src/vidr.js is the v1 production parser the root app still runs. sfa/src/ingest/vidr.js is the round-2 copy, which adds the
// optional invoice-channel columns (recommended-invoice-format, buyer-e-invoice-account-id) and vidrChannelStats. The added
// fields are deliberate; the shared fields are not allowed to differ, so this test pins them on every VIdR fixture in the repo.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseVidr as v1 } from '../../../src/vidr.js';
import { parseVidr as sfa } from '../../src/ingest/vidr.js';

const REPO = fileURLToPath(new URL('../../../', import.meta.url));
function fixtures(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = dir + '/' + name;
    const st = statSync(p);
    if (st.isDirectory()) { if (name !== 'node_modules') fixtures(p, out); } else if (/vidr.*\.tsv$|\.tsv$/.test(name) && /vidr/i.test(p)) out.push(p);
  }
  return out;
}
const files = fixtures(REPO).filter((p) => !p.includes('node_modules'));
// The fields the two parsers share. The SFA copy adds fields; nothing may be removed or changed.
const SHARED = ['invoiceId', 'invoiceDate', 'sku', 'quantity', 'itemPrice', 'itemTax', 'shipPrice', 'shipTax', 'giftPrice', 'giftTax', 'buyerTaxType', 'buyerCompany'];
const pick = (rows) => rows.map((r) => Object.fromEntries(SHARED.filter((k) => k in r).map((k) => [k, r[k]])));

test('the two VIdR parsers agree on every shared field for every fixture in the repo', () => {
  assert.ok(files.length >= 3, 'expected at least three VIdR fixtures, found ' + files.length + ': ' + files.join(', '));
  for (const f of files) {
    const text = readFileSync(f, 'utf8');
    const a = v1(text), b = sfa(text);
    assert.equal(b.length, a.length, f + ': row count differs');
    assert.deepEqual(pick(b), pick(a), f + ': the shared fields differ between src/vidr.js and sfa/src/ingest/vidr.js');
  }
});

test('the SFA copy is the one that adds fields, never the reverse', () => {
  const f = files[0];
  const text = readFileSync(f, 'utf8');
  const a = v1(text)[0] ?? {};
  const b = sfa(text)[0] ?? {};
  for (const k of Object.keys(a)) assert.ok(k in b, `sfa/src/ingest/vidr.js dropped a field src/vidr.js has: ${k}`);
  assert.ok('recommendedInvoiceFormat' in b, 'the invoice-channel columns are the reason the two files differ; if they are gone, delete this test');
});
