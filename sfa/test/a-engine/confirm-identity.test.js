// Decision 6, the identity half, at the engine: a confirmation records the account id plus the display name as it was at that moment,
// and an identity that names no account is refused rather than recorded against nobody.
import test from 'node:test';
import assert from 'node:assert/strict';
import { generate } from '../../gen/generate.js';
import { runCheck } from '../../src/server/check-run.js';
import { decodeBytes } from '../../src/ingest/decode.js';
import { createHash } from 'node:crypto';
const shaOf = (t) => createHash('sha256').update(t).digest('hex');

const faults = [{ kind: 'fee_step', sku: 'SYN-SKU-002', day: 30, newFee: 800 }, { kind: 'referral_step', sku: 'SYN-SKU-004', day: 31, newRate: 0.17 }];
const usd = generate({ seed: 77, skus: 6, days: 56, currency: 'USD', marketplace: 'Amazon.com (SYNTHETIC)', faults });
const text = usd.files[0].split('\n'); const header = text[0]; const summary = text[1].split('\t');
const rows = text.slice(2).filter((l) => l.trim()); const half = Math.ceil(rows.length / 2);
const sumOf = (rs) => rs.reduce((a, l) => a + Math.round(Number(l.split('\t')[14] || 0) * 100), 0) / 100;
const whole = sumOf(rows);
// Each file states the WHOLE settlement total, with half its rows: the F12a shape, where nothing in either file says it is one of N parts.
const part = (rs) => { const s = summary.slice(); s[4] = whole.toFixed(2); return [header, s.join('\t'), ...rs].join('\n'); };
const files = [part(rows.slice(0, half)), part(rows.slice(half))];
// The engine hashes the text it decoded from the bytes, which is what a confirmation names.
const sha = async (t) => { const { createHash } = await import('node:crypto'); return createHash('sha256').update(decodeBytes(Buffer.from(t)).text).digest('hex'); };
const confirmOn = async (identity) => ({
  type: 'confirm',
  settlementId: 'SYN-SET-100000',
  files: [{ index: 0, sha256: await sha(files[0]) }, { index: 1, sha256: await sha(files[1]) }],
  identity, at: '2001-01-01T00:00:00.000Z', reason: 'Both files came from the same download session.', mayConfirm: true,
});
const run = (event) => runCheck({ settlements: files.map((f) => ({ bytes: Buffer.from(f) })), events: event ? [event] : [], feePreview: null, generatedAt: '2026-12-05T00:00:00.000Z' });

test('CI-E1 a confirmation from a session records the account id and the name as it was at the time', async () => {
  const out = await run(await confirmOn({ accountId: 'uk-1', displayName: 'Nour Haddad' }));
  for (const f of out.report.health.files) {
    const rec = f.reconcile.find((r) => r.settlementId === 'SYN-SET-100000');
    assert.equal(rec.status, 'split_confirmed', 'the confirmed set was not recorded as confirmed: ' + JSON.stringify(rec));
    assert.equal(rec.by, 'uk-1', 'the record does not carry the account id: ' + JSON.stringify(rec));
    assert.equal(rec.byName, 'Nour Haddad', 'the record does not carry the name it had at the time: ' + JSON.stringify(rec));
    // The record's time is the product's clock, never the supplied one.
    assert.equal(rec.at, '2026-12-05T00:00:00.000Z', 'the record took the supplied time: ' + JSON.stringify(rec));
  }
});

test('CI-E2 an identity object that names no account is refused, not recorded against nobody', async () => {
  const out = await run(await confirmOn({ accountId: '   ', displayName: 'Nour Haddad' }));
  const said = JSON.stringify(out.report.dataQuality ?? []);
  assert.match(said, /signed-in account/i, 'the refusal does not say what an identity needs: ' + said.slice(0, 400));
  for (const f of out.report.health.files) {
    const rec = f.reconcile.find((r) => r.settlementId === 'SYN-SET-100000');
    assert.notEqual(rec.status, 'split_confirmed', 'a name with no account confirmed the set: ' + JSON.stringify(rec));
  }
});

test('CI-E3 a bare string identity confirms nothing: there is no string form any more', async () => {
  const out = await run(await confirmOn('reviewer-1'));
  const rec = out.report.health.files[0].reconcile.find((r) => r.settlementId === 'SYN-SET-100000');
  assert.notEqual(rec.status, 'split_confirmed', 'a bare string confirmed the set: ' + JSON.stringify(rec));
  assert.match(JSON.stringify(out.report.dataQuality ?? []), /signed-in account/i, 'the refusal does not say an identity needs an account');
});

test('CI-E4 a confirmation cannot cure a value no part of the settlement states', async () => {
  const stripped = files.map((f) => f.split('\n').map((l, i) => { if (i < 2) return l; const c = l.split('\t'); c[11] = ''; return c.join('\t'); }).join('\n'));
  const named = [];
  for (const [i, f] of stripped.entries()) named.push({ index: i, sha256: shaOf(decodeBytes(Buffer.from(f)).text) });
  const ev = { type: 'confirm', settlementId: 'SYN-SET-100000', files: named, identity: { accountId: 'uk-1', displayName: 'Nour Haddad' }, reason: 'Same download session.', mayConfirm: true };
  const out = await runCheck({ settlements: stripped.map((f) => ({ bytes: Buffer.from(f) })), events: [ev], feePreview: null, generatedAt: '2026-12-05T00:00:00.000Z' });
  for (const f of out.report.health.files) {
    const rec = f.reconcile.find((r) => r.settlementId === 'SYN-SET-100000');
    assert.notEqual(rec.status, 'split_confirmed', 'a set that states no marketplace was confirmed: ' + JSON.stringify(rec));
  }
  const said = JSON.stringify(out.report.dataQuality ?? []);
  assert.match(said, /no marketplace in any of its files/, 'the refusal does not name the unstated value: ' + said.slice(0, 400));
});

test('CI-E5 a run cannot exist without its own stamp, and an event at never dates the record', async () => {
  const ev = await confirmOn({ accountId: 'uk-1', displayName: 'Nour Haddad' });
  assert.equal(ev.at, '2001-01-01T00:00:00.000Z', 'the fixture stopped carrying a decoy time');
  // The boundary is mandatory: there is no path where a run falls back to a clock of its own or to a time an event carries.
  await assert.rejects(() => runCheck({ settlements: files.map((f) => ({ bytes: Buffer.from(f) })), events: [ev], feePreview: null }),
    /runCheck needs generatedAt: a run never reads the clock/, 'a run without a stamp was allowed');
  // With a stamp, the record takes it and nothing else, whatever the event says.
  const out = await run(ev);
  for (const f of out.report.health.files) {
    const rec = f.reconcile.find((r) => r.settlementId === 'SYN-SET-100000');
    assert.equal(rec.status, 'split_confirmed', 'the set was not confirmed: ' + JSON.stringify(rec));
    assert.equal(rec.at, '2026-12-05T00:00:00.000Z', 'the record took the time the event carried: ' + JSON.stringify(rec.at));
  }
});
