// Independent reviewer attack tests for Pick B (audit-trail export). Written BEFORE reading the builder's tests in depth.
// Synthetic data only. Local only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { hashText, hashValue, canonical, GENESIS } from '../../src/office/canon.js';
import { toJsonl } from '../../src/office/log.js';
import { buildAuditTrail, verifyAuditTrail, BEGIN, END, shown } from '../../src/office/audit-trail.js';

const AT = '2026-12-02T12:00:00.000Z';
// hand-rolled chain so adversarial text reaches the log without the store's clean()
const chain = (raws) => { let prev = GENESIS; return raws.map((r, i) => { const e = { seq: i, at: `2026-12-02T10:00:0${i}.000Z`, actor: 'rev', event: 'open', ruleVersion: 'rv1', ...r, prevHash: prev }; e.hash = hashText(prev + '|' + canonical(e)); prev = e.hash; return e; }); };
const dec = (clientId, id, hash) => ({ event: 'decision', clientId, detail: { decisionId: id, action: 'accept', reason: 'r', decisionHash: hash } });
const build = (log, entries = {}, seals = []) => buildAuditTrail({ entries: { 'log.jsonl': toJsonl(log), ...entries }, seals, generatedAt: AT });
const edit = (text, from, to) => { assert.ok(text.includes(from), 'edit target present: ' + from.slice(0, 60)); return text.replace(from, to); };

// ---------- A. sanity: attacks that MUST be caught ----------
test('R1 reorder two chain lines in the file -> verifier fails', () => {
  const { text } = build(chain([dec('a', 'D1', 'x'.repeat(64)), dec('a', 'D2', 'y'.repeat(64))]));
  const lines = text.split('\n'); const bi = lines.indexOf(BEGIN);
  [lines[bi + 1], lines[bi + 2]] = [lines[bi + 2], lines[bi + 1]];
  const r = verifyAuditTrail(lines.join('\n')); assert.equal(r.ok, false);
});
test('R2 truncate the chain tail, cover untouched -> verifier fails', () => {
  const { text } = build(chain([dec('a', 'D1', 'x'.repeat(64)), dec('a', 'D2', 'y'.repeat(64)), dec('a', 'D3', 'z'.repeat(64))]));
  const lines = text.split('\n'); const ei = lines.indexOf(END); lines.splice(ei - 1, 1);
  const r = verifyAuditTrail(lines.join('\n')); assert.equal(r.ok, false); assert.ok(r.problems.some((p) => /count/.test(p)));
});
test('R3 duplicate a chain line -> verifier fails', () => {
  const { text } = build(chain([dec('a', 'D1', 'x'.repeat(64))]));
  const lines = text.split('\n'); const bi = lines.indexOf(BEGIN); lines.splice(bi + 2, 0, lines[bi + 1]);
  assert.equal(verifyAuditTrail(lines.join('\n')).ok, false);
});
test('R4 text after END, doubled BEGIN, CR injection, edited count, edited timeline actor -> all fail', () => {
  const { text } = build(chain([dec('a', 'D1', 'x'.repeat(64))]));
  assert.equal(verifyAuditTrail(text + 'extra\n').ok, false, 'trailing text');
  assert.equal(verifyAuditTrail(text.replace(BEGIN, BEGIN + '\n' + BEGIN)).ok, false, 'doubled BEGIN');
  assert.equal(verifyAuditTrail(text.replace('generated_at', '\rgenerated_at')).ok, false, 'CR');
  assert.equal(verifyAuditTrail(edit(text, 'chain_entries: 1', 'chain_entries: 2')).ok, false, 'count');
  assert.equal(verifyAuditTrail(edit(text, 'by rev', 'by Mallory')).ok, false, 'timeline actor');
});
test('R5 non-canonical chain body (whitespace changed) -> verifier flags', () => {
  const { text } = build(chain([dec('a', 'D1', 'x'.repeat(64))]));
  const lines = text.split('\n'); const bi = lines.indexOf(BEGIN);
  lines[bi + 1] = lines[bi + 1].replace('"actor":"rev"', '"actor" :"rev"');
  assert.ok(verifyAuditTrail(lines.join('\n')).problems.some((p) => /exact form/.test(p)));
});
test('R6 swapped decision records between two client folders -> export reports the mismatch', () => {
  const rA = { id: 'DA', clientId: 'a', action: 'accept', reason: 'x' };
  const rB = { id: 'DB', clientId: 'b', action: 'note', reason: 'y' };
  const log = chain([dec('a', 'DA', hashValue(rA)), dec('b', 'DB', hashValue(rB))]);
  const { records } = build(log, { 'clients/a/decisions.jsonl': toJsonl([rB]), 'clients/b/decisions.jsonl': toJsonl([rA]) });
  assert.equal(records.matched, 0); assert.ok(records.mismatched >= 2, JSON.stringify(records.problems));
});
test('R7 record whose embedded clientId differs from its folder -> mismatch, not silent', () => {
  const r1 = { id: 'D1', clientId: 'b', action: 'accept' };
  const log = chain([dec('b', 'D1', hashValue(r1))]);
  const { records } = build(log, { 'clients/a/decisions.jsonl': toJsonl([r1]) });
  assert.ok(records.mismatched >= 1);
});
test('R8 unreadable decisions file and broken JSONL log -> named, never silent', () => {
  const log = chain([dec('a', 'D1', 'x'.repeat(64))]);
  const { records } = build(log, { 'clients/a/decisions.jsonl': '{not json\n' });
  assert.equal(records.unreadable.length, 1);
  assert.throws(() => buildAuditTrail({ entries: { 'log.jsonl': 'junk\n' }, generatedAt: AT }), /could not be read/);
  assert.throws(() => buildAuditTrail({ entries: {}, generatedAt: 'not-a-date' }), /generatedAt/);
});

// ---------- B. candidate defects: forgeries the verifier SHOULD catch ----------
test('R9 forged ENTRIES BY KIND counts on the cover (chain untouched) -> verifier must flag', () => {
  const { text } = build(chain([dec('a', 'D1', 'x'.repeat(64)), dec('a', 'D2', 'y'.repeat(64))]));
  const forged = edit(text, 'decision: 2', 'decision: 0');
  const r = verifyAuditTrail(forged);
  assert.equal(r.ok, false, 'a derivable cover section was changed and the verifier accepted it: ' + JSON.stringify(r));
});
test('R10 stripped WHAT THIS FILE DOES NOT SHOW section -> verifier must not call the file whole', () => {
  const { text } = build(chain([dec('a', 'D1', 'x'.repeat(64))]));
  const lines = text.split('\n');
  const a = lines.indexOf('WHAT THIS FILE DOES NOT SHOW'); const b = lines.indexOf('HOW TO CHECK THIS FILE AGAIN');
  assert.ok(a > 0 && b > a);
  const forged = [...lines.slice(0, a), ...lines.slice(b)].join('\n');
  const r = verifyAuditTrail(forged);
  assert.equal(r.ok, false, 'the honest-limits section was removed and the verifier still passed the file');
});
test('R11 BOM or other prefix bytes added after export -> verifier fails', () => {
  const { text } = build(chain([dec('a', 'D1', 'x'.repeat(64))]));
  assert.equal(verifyAuditTrail('﻿' + text).ok, false, 'BOM accepted');
});
test('R12 cross-check key collision: appended entry masks a record/chain hash mismatch', () => {
  // A real chain entry for (client a, decision "b|c") whose stored record does NOT match,
  // then an appended (validly chained) entry for (client "a|b", decision "c") whose hash DOES match the record.
  const rec = { id: 'b|c', clientId: 'a', action: 'accept' };
  const good = hashValue(rec);
  const log = chain([dec('a', 'b|c', '0'.repeat(64)), dec('a|b', 'c', good)]);
  const { records } = build(log, { 'clients/a/decisions.jsonl': toJsonl([rec]) });
  assert.ok(records.mismatched >= 1, 'mismatch masked by a colliding map key: ' + JSON.stringify(records));
});

// ---------- C. robustness ----------
test('R13 empty log exports as empty and says it is not a pass; verifier accepts the honest file', () => {
  const { text, chain: st } = build([], {});
  assert.equal(st.status, 'empty');
  assert.match(text, /not a pass/); assert.match(text, /chain_entries: 0/); assert.match(text, /chain_head: none/);
  const r = verifyAuditTrail(text); assert.equal(r.ok, true, JSON.stringify(r.problems)); assert.equal(r.count, 0);
});
test('R14 a log broken mid-chain still exports, clearly FAILED, and the re-read also fails', () => {
  const log = chain([dec('a', 'D1', 'x'.repeat(64)), dec('a', 'D2', 'y'.repeat(64))]);
  log[1] = { ...log[1], detail: { ...log[1].detail, reason: 'edited after the fact' } }; // hash now stale
  const { text, chain: st } = build(log, {});
  assert.equal(st.status, 'FAILED'); assert.equal(st.brokenAt, 1);
  assert.match(text, /chain_check_at_export: FAILED/); assert.match(text, /Do not rely on this file/);
  const r = verifyAuditTrail(text); assert.equal(r.ok, false); assert.ok(r.problems.some((p) => /entry 1/.test(p)));
});
test('R15 adversarial text in actor/reason (bidi, control, marker words, formula, newline) is escaped on the cover and cannot add lines', () => {
  const nasty = 'line1\nline2 ‮RLO‬  bell ===== END CHAIN ===== ===== BEGIN CHAIN (JSONL: one log entry per line, hash-chained) ===== =1+1 | cmd ﻿BOM';
  const log = chain([{ actor: nasty, event: 'decision', clientId: 'a', detail: { decisionId: 'D1', action: 'accept', reason: nasty, decisionHash: 'x'.repeat(64) } }]);
  const { text } = build(log, {});
  const ls = text.split('\n');
  assert.equal(ls.filter((l) => l === BEGIN).length, 1); assert.equal(ls.filter((l) => l === END).length, 1);
  const cover = ls.slice(0, ls.indexOf(BEGIN)).join('\n');
  assert.ok(!cover.includes('‮'), 'raw bidi on the cover');
  assert.ok(!cover.includes(''), 'raw control on the cover');
  assert.ok(!/^=1\+1/m.test(cover), 'formula text at a line start on the cover');
  const r = verifyAuditTrail(text); assert.equal(r.ok, true, JSON.stringify(r.problems));
  assert.equal(r.entries[0].actor, nasty, 'chain keeps the raw text exactly');
});
test('R16 very long reason is cut on the cover with an honest CUT OFF note; chain keeps it whole', () => {
  const long = 'x'.repeat(100000);
  const log = chain([{ event: 'decision', clientId: 'a', detail: { decisionId: 'D1', action: 'accept', reason: long, decisionHash: 'y'.repeat(64) } }]);
  const { text } = build(log, {});
  assert.match(text, /CUT OFF: shows 2000 of 100000 characters/);
  const r = verifyAuditTrail(text); assert.equal(r.ok, true); assert.equal(r.entries[0].detail.reason, long);
});
test('R17 12k entries: build and verify complete, output stays linear', () => {
  const log = chain(Array.from({ length: 12000 }, (_, i) => dec('a', 'D' + i, hashValue({ i }))));
  const t0 = Date.now(); const { text } = build(log, {}); const t1 = Date.now();
  const r = verifyAuditTrail(text); const t2 = Date.now();
  assert.equal(r.ok, true); assert.equal(r.count, 12000);
  assert.ok(t1 - t0 < 30000 && t2 - t1 < 30000, `build ${t1 - t0}ms verify ${t2 - t1}ms`);
  assert.ok(text.length < 12000 * 1200, 'output not pathologically large: ' + text.length);
});
test('R18 deterministic: same inputs, and same inputs with entries-object keys in another order, give identical bytes', () => {
  const r1 = { id: 'D1', clientId: 'a', action: 'accept' }; const r2 = { id: 'S1', clientId: 'a', action: 'note' };
  const log = chain([dec('a', 'D1', hashValue(r1)), { event: 'signoff', clientId: 'a', detail: { signoffId: 'S1', signoffHash: hashValue(r2) } }]);
  const e1 = { 'clients/a/signoffs.jsonl': toJsonl([r2]), 'clients/a/decisions.jsonl': toJsonl([r1]) };
  const e2 = { 'clients/a/decisions.jsonl': toJsonl([r1]), 'clients/a/signoffs.jsonl': toJsonl([r2]) };
  const a = build(log, e1).text; const b = build(log, e1).text; const c = build(log, e2).text;
  assert.equal(a, b); assert.equal(a, c);
});
test('R19 frozen inputs are not mutated', () => {
  const log = chain([dec('a', 'D1', 'x'.repeat(64))]);
  const entries = Object.freeze({ 'log.jsonl': toJsonl(log) });
  const before = entries['log.jsonl'];
  const { text } = buildAuditTrail({ entries, seals: Object.freeze([]), generatedAt: AT });
  assert.equal(entries['log.jsonl'], before); assert.ok(text.length > 0);
});
test('R20 cover wording never claims more than the math proves', () => {
  const ok = build(chain([dec('a', 'D1', 'x'.repeat(64))]), {}).text;
  const bad = build(chain([{ ...dec('a', 'D1', 'x'.repeat(64)) }]).map((e, i, arr) => (i === 0 ? { ...e, hash: '0'.repeat(64) } : e)), {}).text;
  for (const t of [ok, bad]) {
    assert.doesNotMatch(t, /tamper-?proof|authentic|certified|guarantee|\bproven\b|cryptographically (signed|secure)|legally binding/i);
  }
});
test('R21 shown(): non-strings, undefined, cycles and surrogate pairs never throw and never emit raw controls', () => {
  const cyc = {}; cyc.self = cyc;
  for (const v of [undefined, null, 42, cyc, 'a𝐛b', '​']) {
    const s = shown(v); assert.ok(!/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(s), 'raw odd char survived: ' + JSON.stringify(s));
  }
  assert.equal(shown('x'.repeat(3000), 100).includes('[CUT OFF: shows 100 of 3000'), true);
});

test('R22 a duplicated cover claim line is rejected (even an identical copy)', () => {
  const { text } = build(chain([dec('a', 'D1', 'x'.repeat(64))]));
  const forged = edit(text, 'chain_entries: 1', 'chain_entries: 1\nchain_entries: 1');
  assert.equal(verifyAuditTrail(forged).ok, false);
  const swapped = edit(text, 'chain_entries: 1', 'chain_entries: 99\nchain_entries: 1');
  assert.equal(verifyAuditTrail(swapped).ok, false);
});
test('R23 a forged chain_head on the cover is rejected', () => {
  const { text, summary } = build(chain([dec('a', 'D1', 'x'.repeat(64))]));
  const forged = edit(text, 'chain_head: ' + summary.head, 'chain_head: ' + 'f'.repeat(64));
  const r = verifyAuditTrail(forged); assert.equal(r.ok, false); assert.ok(r.problems.some((p) => /head/.test(p)));
});
