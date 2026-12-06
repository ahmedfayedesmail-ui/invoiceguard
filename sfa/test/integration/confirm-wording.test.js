// Decision 6, the surfaces: a set a person confirmed is not described as unverified anywhere, and the record says who confirmed it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { generate } from '../../gen/generate.js';
import { runCheck } from '../../src/server/check-run.js';
import { decodeBytes } from '../../src/ingest/decode.js';

const faults = [{ kind: 'fee_step', sku: 'SYN-SKU-002', day: 30, newFee: 800 }];
const usd = generate({ seed: 77, skus: 6, days: 56, currency: 'USD', marketplace: 'Amazon.com (SYNTHETIC)', faults });
const text = usd.files[0].split('\n'); const header = text[0]; const summary = text[1].split('\t');
const rows = text.slice(2).filter((l) => l.trim()); const half = Math.ceil(rows.length / 2);
const sumOf = (rs) => rs.reduce((a, l) => a + Math.round(Number(l.split('\t')[14] || 0) * 100), 0) / 100;
const whole = sumOf(rows);
const part = (rs) => { const s = summary.slice(); s[4] = whole.toFixed(2); return [header, s.join('\t'), ...rs].join('\n'); };
const files = [part(rows.slice(0, half)), part(rows.slice(half))];
const sha = (t) => createHash('sha256').update(decodeBytes(Buffer.from(t)).text).digest('hex');
const run = (events) => runCheck({ settlements: files.map((f) => ({ bytes: Buffer.from(f) })), events, feePreview: null, generatedAt: '2026-12-05T00:00:00.000Z' });
const confirmation = (identity) => ({ type: 'confirm', settlementId: 'SYN-SET-100000', files: files.map((f, i) => ({ index: i, sha256: sha(f) })), identity, at: '2001-01-01T00:00:00.000Z', reason: 'Both files came from the same download session.', mayConfirm: true });

test('CW-1 a confirmed set is never described as unverified, and the sentence names the person and the day', async () => {
  const out = await run([confirmation({ accountId: 'uk-1', displayName: 'Nour Haddad' })]);
  const said = [...(out.report.dataQuality ?? []), ...(out.report.blindSpots ?? []).map((b) => `${b.what} ${b.why}`)].join(' | ');
  assert.match(said, /the confirmation of settlement [^ ]+ stands/i, 'the run does not say the confirmation stands: ' + said.slice(0, 400));
  assert.match(said, /Nour Haddad/, 'the sentence does not name the person who confirmed: ' + said.slice(0, 400));
  assert.match(said, /2026-12-05/, 'the sentence does not carry the day it was confirmed');
  assert.equal(/nothing in the files says they are all of it/i.test(said), false, 'a confirmed set is still described as unverified: ' + said.slice(0, 500));
  assert.equal(/someone has to confirm/i.test(said), false, 'a confirmed set still asks for a confirmation');
});
