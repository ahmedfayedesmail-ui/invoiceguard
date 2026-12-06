// (D) Audit seal: ties a run to the exact input bytes, tool version and rule-pack versions,
// verifiable by a re-run. Synthetic data only. The seal never reads the clock: the timestamp is
// supplied by the caller and is never part of the hash. No verdict words: the seal says "same" or
// "different", never that a run is genuine, certified or proven.
import test from 'node:test';
import assert from 'node:assert/strict';
import { generate } from '../../gen/generate.js';
import { runAudit } from '../../src/engine.js';
import { sha256Hex } from '../../src/report/sha256.js';
import { buildSeal, verifySeal, sealText, canonicalJson, SEAL_FORMAT } from '../../src/office/seal.js';

const enc = new TextEncoder();

async function hashedInputs(g) {
  const out = [];
  for (let i = 0; i < g.files.length; i++) out.push({ source: 'settlement', file: i, sha256: await sha256Hex(enc.encode(g.files[i])), bytes: enc.encode(g.files[i]).length, lines: g.files[i].split('\n').length });
  if (g.feePreview) out.push({ source: 'fee_preview', file: 0, sha256: await sha256Hex(enc.encode(g.feePreview)), bytes: enc.encode(g.feePreview).length, lines: g.feePreview.split('\n').length });
  return out;
}

function makeRun() {
  const g = generate({ seed: 41, periodDays: 56, faults: [{ kind: 'fee_step', sku: 'SYN-SKU-002', day: 20, newFee: 1100 }], marketplace: 'Amazon.com (SYNTHETIC)' });
  const report = runAudit({ settlements: g.files, feePreview: g.feePreview, declared: g.declared });
  return { g, report };
}

const PACKS = [
  { id: 'es-fba-2026', reviewedOn: '2026-10-01', expiresOn: '2027-01-01' },
  { id: 'de-fba-2026', reviewedOn: '2026-09-15', expiresOn: '2026-12-31' },
];

test('canonicalJson is key-order independent and stable', () => {
  assert.equal(canonicalJson({ b: 1, a: { d: [3, 2], c: 'x' } }), canonicalJson({ a: { c: 'x', d: [3, 2] }, b: 1 }));
  assert.equal(canonicalJson({ a: 1 }), '{"a":1}');
  assert.notEqual(canonicalJson([2, 1]), canonicalJson([1, 2]), 'array order is significant');
});

test('buildSeal ties inputs, tool version and packs; ranAt is carried but never hashed', async () => {
  const { g, report } = makeRun();
  const inputs = await hashedInputs(g);
  const a = await buildSeal({ inputs, rulePacks: PACKS, report, ranAt: '2026-12-02T07:00:00.000Z' });
  assert.equal(a.ok, true);
  assert.equal(a.seal.format, SEAL_FORMAT);
  assert.match(a.seal.sealHash, /^[0-9a-f]{64}$/);
  assert.match(a.seal.reportHash, /^[0-9a-f]{64}$/);
  assert.equal(a.seal.ranAt.supplied, '2026-12-02T07:00:00.000Z');
  // packs sorted by id, inputs sorted by source then file
  assert.deepEqual(a.seal.rulePacks.map((p) => p.id), ['de-fba-2026', 'es-fba-2026']);
  assert.deepEqual(a.seal.inputs.map((i) => i.source), [...inputs.map((i) => i.source)].sort());
  // same everything except the clock: identical seal hash (no hidden time or random input)
  const b = await buildSeal({ inputs, rulePacks: PACKS, report, ranAt: '2027-01-01T00:00:00.000Z' });
  assert.equal(b.seal.sealHash, a.seal.sealHash, 'a different clock reading changed the seal hash');
  assert.equal(b.seal.ranAt.supplied, '2027-01-01T00:00:00.000Z');
});

test('a re-run of the same files verifies as same; changed bytes or a changed report verify as different', async () => {
  const { g, report } = makeRun();
  const inputs = await hashedInputs(g);
  const first = await buildSeal({ inputs, rulePacks: PACKS, report, ranAt: '2026-12-02T07:00:00.000Z' });
  // honest re-run: fresh audit of the same bytes
  const rerun = makeRun();
  assert.equal(rerun.report.findings.length, report.findings.length);
  const second = await buildSeal({ inputs: await hashedInputs(rerun.g), rulePacks: PACKS, report: rerun.report, ranAt: '2026-12-02T09:30:00.000Z' });
  const v = verifySeal(first.seal, second.seal);
  assert.equal(v.ok, true);
  assert.equal(v.allSame, true, JSON.stringify(v.parts));
  // a different clock reading is expected and never a difference
  assert.ok(!v.parts.some((p) => p.part === 'ranAt' && p.state === 'different'));
  // tampered input bytes
  const tampered = await hashedInputs(g);
  tampered[0] = { ...tampered[0], sha256: await sha256Hex(enc.encode(g.files[0] + '\n')) };
  const third = await buildSeal({ inputs: tampered, rulePacks: PACKS, report, ranAt: '2026-12-02T10:00:00.000Z' });
  const v2 = verifySeal(first.seal, third.seal);
  assert.equal(v2.allSame, false);
  assert.equal(v2.parts.find((p) => p.part === 'inputs').state, 'different');
  assert.equal(v2.parts.find((p) => p.part === 'seal').state, 'different');
  // changed report (one finding removed) -> report part differs
  const cut = { ...report, findings: report.findings.slice(1) };
  const fourth = await buildSeal({ inputs, rulePacks: PACKS, report: cut, ranAt: '2026-12-02T10:00:00.000Z' });
  const v3 = verifySeal(first.seal, fourth.seal);
  assert.equal(v3.parts.find((p) => p.part === 'report').state, 'different');
  // changed pack version -> packs part differs
  const fifth = await buildSeal({ inputs, rulePacks: [{ ...PACKS[0], reviewedOn: '2026-11-01' }, PACKS[1]], report, ranAt: '2026-12-02T10:00:00.000Z' });
  assert.equal(verifySeal(first.seal, fifth.seal).parts.find((p) => p.part === 'rulePacks').state, 'different');
  // different tool version -> tool part differs
  const sixth = await buildSeal({ inputs, rulePacks: PACKS, report, ranAt: '2026-12-02T10:00:00.000Z', toolVersion: '9.9.9' });
  assert.equal(verifySeal(first.seal, sixth.seal).parts.find((p) => p.part === 'tool').state, 'different');
});

test('an input without a SHA-256 cannot be sealed; no hash is invented', async () => {
  const r = await buildSeal({ inputs: [{ source: 'settlement', file: 0 }], report: null, ranAt: '2026-12-02T07:00:00.000Z' });
  assert.equal(r.ok, false);
  assert.match(r.message, /settlement-1/);
  assert.equal('seal' in r, false);
  const bad = await buildSeal({ inputs: [{ source: 'settlement', file: 0, sha256: 'xyz' }], report: null, ranAt: 't' });
  assert.equal(bad.ok, false);
});

test('a seal without a report says it ties inputs and versions only', async () => {
  const { g } = makeRun();
  const r = await buildSeal({ inputs: await hashedInputs(g), rulePacks: [], report: null, ranAt: '2026-12-02T07:00:00.000Z' });
  assert.equal(r.ok, true);
  assert.equal(r.seal.reportHash, null);
  assert.match(sealText(r.seal).join('\n'), /no audit report was sealed|inputs and versions only/i);
});

test('sealText states what the seal ties and what it does not show, with neutral file names and no verdict words', async () => {
  const { g, report } = makeRun();
  const inputs = await hashedInputs(g);
  inputs[0].fileName = 'AmazonSettlementReport-PRIVATE-NAME.csv'; // upload names must not survive
  const r = await buildSeal({ inputs, rulePacks: PACKS, report, ranAt: '2026-12-02T07:00:00.000Z' });
  const text = sealText(r.seal).join('\n');
  assert.match(text, /sfa-audit-seal\.v1/);
  assert.match(text, /InvoiceGuard Core/, 'the seal names the engine');
  assert.match(text, /2026-12-02T07:00:00\.000Z/);
  assert.match(text, /clock/i, 'the clock caveat is stated');
  assert.match(text, /settlement-1\.txt/);
  assert.ok(!/PRIVATE-NAME/.test(text), 'an upload file name leaked into the seal text');
  assert.match(text, /does not show/i);
  for (const bad of ['genuine', 'certified', 'guarantee', 'proves that', 'Amazon owes']) assert.ok(!new RegExp(bad, 'i').test(text), `verdict word in seal text: ${bad}`);
  // machine-readable side never carries the upload name either
  assert.ok(!JSON.stringify(r.seal).includes('PRIVATE-NAME'));
});

test('verifySeal treats a missing part as not_stated, never as same', async () => {
  const { g, report } = makeRun();
  const inputs = await hashedInputs(g);
  const full = await buildSeal({ inputs, rulePacks: PACKS, report, ranAt: 't1' });
  const bare = await buildSeal({ inputs, rulePacks: PACKS, report: null, ranAt: 't2' });
  const v = verifySeal(full.seal, bare.seal);
  assert.equal(v.parts.find((p) => p.part === 'report').state, 'not_stated');
  assert.equal(v.allSame, false);
});
