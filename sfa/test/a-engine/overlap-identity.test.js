// Decision 6, applied rather than extended (red team pass 3). The tool never decides identity alone and never hard-blocks a person: the only
// refusal is the same bytes twice. Every other suspected duplicate is a HOLD with the evidence in front of a person, nothing is counted until
// that person records which of the two things it is, and a pair resolved as one settlement must not count a shared line twice.
import test from 'node:test';
import assert from 'node:assert/strict';
import { generate } from '../../gen/generate.js';
import { runCheck } from '../../src/server/check-run.js';
import { decodeBytes } from '../../src/ingest/decode.js';
import { createHash } from 'node:crypto';

const faults = [{ kind: 'fee_step', sku: 'SYN-SKU-002', day: 30, newFee: 800 }];
const base = generate({ seed: 11, skus: 6, days: 56, currency: 'GBP', marketplace: 'Amazon.co.uk (SYNTHETIC)', faults });
const original = base.files[0].split('\n');
const edit = (lines, col, fn) => lines.map((l, i) => { if (i < 2) return l; const c = l.split('\t'); if (c[col]) c[col] = fn(c[col]); return c.join('\t'); });
const run = (texts, events = []) => runCheck({ settlements: texts.map((t) => ({ bytes: Buffer.from(t) })), events, feePreview: null, generatedAt: '2026-12-05T00:00:00.000Z' });
const counted = (out) => Object.values(out.report?.totals?.byCurrency ?? {}).reduce((s, v) => s + Math.round(Number(v) * 100), 0);
const sha = (t) => createHash('sha256').update(decodeBytes(Buffer.from(t)).text).digest('hex');
// The record is keyed to the file content and to the evidence the person saw: the page shows the evidence, the record carries it, and the engine
// compares both with the files in front of it before applying anything. This helper does what the page does - reads the evidence from the hold, then
// records the decision against those bytes - so a test can never pass with a decision the real page could not have produced.
const decision = async (files, choice, keep, texts) => {
  const probe = await run(texts);
  const ov = (probe.report?.health?.overlaps ?? [])[0];
  const evidence = ov ? { key: ov.key, shared: ov.keyShared ?? ov.shared, of: ov.keyOf ?? ov.of } : undefined;
  return { type: 'overlap_decision', files, choice, keep, files_sha: files.map((i) => sha(texts[i])), evidence, identity: { accountId: 'uk-1', displayName: 'Nour Haddad' }, reason: 'Looked at the rows.', at: '2026-12-05T00:00:00.000Z' };
};

const VARIANTS = {
  'amount description upper-cased': (l) => edit(l, 13, (v) => v.toUpperCase()),
  'amount type lower-cased': (l) => edit(l, 12, (v) => v.toLowerCase()),
  'transaction type lower-cased': (l) => edit(l, 6, (v) => v.toLowerCase()),
  'order item code with a zero': (l) => edit(l, 18, (v) => v + '0'),
  'SKU lower-cased': (l) => edit(l, 21, (v) => v.toLowerCase()),
  'SKU with a suffix': (l) => edit(l, 21, (v) => v + '-X'),
  'order id prefixed': (l) => edit(l, 7, (v) => 'X' + v),
};

test('OVL-1 every edited copy is held with evidence, and none of them counts money', async () => {
  for (const [name, mut] of Object.entries(VARIANTS)) {
    const out = await run([original.join('\n'), mut([...original]).join('\n')]);
    assert.equal(out.ok, true, name + ' was refused outright, which a person cannot lift');
    assert.equal(counted(out), 0, name + ' produced counted money');
    const ov = out.report.health?.overlaps ?? [];
    assert.equal(ov.length, 1, name + ' was not held as a suspected duplicate: ' + JSON.stringify(ov));
    assert.ok(ov[0].shared === ov[0].of || ov[0].weakShared === ov[0].weakOf, name + ' does not report that every line is shared: ' + JSON.stringify(ov[0]).slice(0, 200));
    assert.ok(Array.isArray(ov[0].differing) && ov[0].differing.length >= 1, name + ' reports no differing column');
    const said = (out.report.health?.dataQuality ?? []).join(' ');
    // Delivery 10: the sentence names the strongest key and its own count, and every key's count rides along in perKey.
    assert.equal(ov[0].perKey?.length, 3, name + ' does not carry all three key counts: ' + JSON.stringify(ov[0].perKey));
    assert.match(said, new RegExp(`share ${ov[0].keyShared} of ${ov[0].keyOf} lines on the strongest key`), name + ' does not say which key matched and how many lines are shared on it');
    assert.match(said, /cannot tell a copy from a legitimate repeat/, name + ' does not say what the tool cannot tell');
  }
});

test('OVL-2 the same bytes twice is the one refusal left, and it says why', async () => {
  const out = await run([original.join('\n'), original.join('\n')]);
  assert.equal(out.ok, false);
  assert.equal(out.code, 'DUPLICATE_UPLOAD');
  assert.match(out.message, /the same text/);
});

test('OVL-3 a confirmation cannot unlock a suspected duplicate', async () => {
  const texts = [original.join('\n'), edit([...original], 13, (v) => v.toUpperCase()).join('\n')];
  const ev = { type: 'confirm', settlementId: 'SYN-SET-100000', files: texts.map((t, i) => ({ index: i, sha256: sha(t) })), identity: { accountId: 'uk-1', displayName: 'Nour Haddad' }, at: '2026-12-05T00:00:00.000Z', reason: 'Same download session.', mayConfirm: true };
  const out = await run(texts, [ev]);
  assert.equal(counted(out), 0, 'a confirmation unlocked a suspected duplicate');
});

test('OVL-4 a person can resolve the pair as different files and see one file checked', async () => {
  const copy = edit([...original], 13, (v) => v.toUpperCase());
  const texts = [original.join('\n'), copy.join('\n')];
  const out = await run(texts, [await decision([0, 1], 'different_files', 0, texts)]);
  const alone = await run([original.join('\n')]);
  assert.equal(out.ok, true);
  assert.equal((out.report.health?.overlaps ?? []).length, 0, 'the pair is still held after a person resolved it');
  assert.equal(counted(out), counted(alone), 'the file the person kept is not checked on its own: ' + counted(out) + ' against ' + counted(alone));
});

test('OVL-5 a pair resolved as one settlement counts a shared line once', async () => {
  const copy = edit([...original], 13, (v) => v.toUpperCase());
  const texts = [original.join('\n'), copy.join('\n')];
  const alone = await run([original.join('\n')]);
  const together = await run(texts, [await decision([0, 1], 'one_settlement', null, texts)]);
  assert.equal(together.ok, true);
  assert.equal(counted(together), counted(alone), 'the shared lines were counted twice: ' + counted(together) + ' against ' + counted(alone));
});

test('OVL-6 two genuinely different parts of one settlement are not called a copy', async () => {
  const rows = original.slice(2).filter((l) => l.trim());
  const half = Math.ceil(rows.length / 2);
  const header = original[0]; const summary = original[1].split('\t');
  const sumOf = (rs) => rs.reduce((s, l) => s + Math.round(Number(l.split('\t')[14] || 0) * 100), 0) / 100;
  const part = (rs) => { const s = summary.slice(); s[4] = sumOf(rs).toFixed(2); return [header, s.join('\t'), ...rs].join('\n'); };
  const out = await run([part(rows.slice(0, half)), part(rows.slice(half))]);
  assert.equal((out.report.health?.overlaps ?? []).length, 0, 'two disjoint parts were called a copy');
});

test('OVL-7 a decision that cannot be checked is refused visibly, and the pair stays held', async () => {
  // Owner ruling: an absent evidence snapshot is refused, and the refusal is never silent. The person sees that their decision could not be applied and
  // that they need to record it again; the pair stays held; nothing is counted.
  const texts = [original.join('\n'), edit([...original], 21, (v) => v.toLowerCase()).join('\n')];
  const d = await decision([0, 1], 'different_files', 0, texts);
  delete d.evidence;
  const out = await run(texts, [d]);
  const said = (out.report.health?.dataQuality ?? []).join(' ');
  assert.equal((out.report.health?.overlaps ?? []).length, 1, 'the pair is still held');
  assert.equal(counted(out), 0, 'nothing was counted');
  const ref = out.report.health?.overlapRefusals ?? [];
  assert.equal(ref.length, 1, 'the refusal is recorded: ' + JSON.stringify(ref));
  assert.equal(ref[0].needsConfirmation, true);
  assert.match(said, /We could not apply the choice you made earlier about files 1 and 2/, 'the person is told their choice did not apply, in plain words: ' + said.slice(0, 300));
  assert.match(said, /until you make the choice again/, 'the person is told what to do next');
  for (const term of ['evidence', 'snapshot', 'this run', 'decision log', 'overlap', 'record layer']) {
    assert.ok(!said.includes(term), 'the client-facing sentence carries the internal term "' + term + '": ' + said.slice(0, 300));
  }
});
