// Re-run fingerprint on exports (Settlement Check Card). R2#1 / R3 B7 (inference): "same file, same engine" must be checkable later. SYNTHETIC data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture, GEN_AT } from './d-helpers.js';
import { buildBundle, readZip, sha256Hex, TOOL } from '../../src/report/index.js';
import { rerunFingerprint, settlementChecks } from '../../src/report/settlement-check.js';

const { report, sources } = fixture();
const manifestOf = async (rep, src) => new TextDecoder().decode(readZip((await buildBundle(rep, { generatedAt: GEN_AT, sources: src })).zip).find((e) => e.name === 'MANIFEST.txt').bytes);

test('MANIFEST.txt carries one re-run fingerprint per settlement file: engine version + file hash', async () => {
  const m = await manifestOf(report, sources);
  assert.match(m, /RE-RUN FINGERPRINT/);
  for (const s of sources.filter((x) => (x.source ?? 'settlement') === 'settlement')) {
    const sha = await sha256Hex(new TextEncoder().encode(String(s.text).replace(/^\uFEFF/, '')));
    assert.ok(m.includes(`${rerunFingerprint(sha, TOOL.version)}  engine ${TOOL.version}  file ${sha}`), 'fingerprint line for ' + sha.slice(0, 8));
  }
});

test('the fingerprint says what it covers and what it does not', async () => {
  const m = await manifestOf(report, sources);
  assert.match(m, /same file bytes and the same engine version/i);
  assert.match(m, /does not cover the settings/i);
});

test('the same inputs give the same fingerprint line; a changed file changes it; it equals the check card fingerprint', async () => {
  const a = await manifestOf(report, sources), b = await manifestOf(report, sources);
  assert.equal(a, b);
  const changed = sources.map((s, i) => (i === 0 ? { ...s, text: String(s.text).replace('\n', '\n ') } : s));
  const c = await manifestOf(report, changed);
  const fp = (t) => t.split('\n').filter((l) => /^\s+[0-9a-f]{16}  engine /.test(l));
  assert.notDeepEqual(fp(a), fp(c));
  const cards = await settlementChecks({ files: sources.filter((s) => (s.source ?? 'settlement') === 'settlement').map((s, index) => ({ index, text: String(s.text).replace(/^\uFEFF/, '') })) });
  assert.ok(fp(a).some((l) => l.includes(cards[0].fingerprint.id)));
});

test('rerunFingerprint is 16 hex, deterministic, and depends on both inputs', () => {
  const h = 'a'.repeat(64);
  assert.match(rerunFingerprint(h, '0.0.1'), /^[0-9a-f]{16}$/);
  assert.equal(rerunFingerprint(h, '0.0.1'), rerunFingerprint(h, '0.0.1'));
  assert.notEqual(rerunFingerprint(h, '0.0.1'), rerunFingerprint(h, '0.0.2'));
  assert.notEqual(rerunFingerprint(h, '0.0.1'), rerunFingerprint('b'.repeat(64), '0.0.1'));
});
