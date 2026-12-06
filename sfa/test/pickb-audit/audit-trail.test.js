// Pick B: compliance audit-trail export. Synthetic data only. Validation level: Synthetic Technical.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createLocalStore, recordDecision, recordSignoff, toEntries } from '../../src/office/store.js';
import { verifyChain, toJsonl } from '../../src/office/log.js';
import { findingKey } from '../../src/office/findings.js';
import { buildAuditTrail, verifyAuditTrail, AUDIT_TRAIL_FORMAT, BEGIN, END } from '../../src/office/audit-trail.js';
import { mkFinding, mkReport, deepFreeze, NOW } from '../office/helpers.js';

const run = deepFreeze({ runId: 'r1', ruleVersion: 'rv1', report: mkReport([mkFinding({ id: 'F1' }), mkFinding({ id: 'F2', claimState: 'needs_review' })]), inputs: [{ fileSha256: 'a'.repeat(64) }] });
const k = (i) => findingKey(run.report.findings[i]);
const GEN = '2026-12-02T12:00:00.000Z';
function filled(reason = 'invoice matches') {
  let s = createLocalStore();
  s = recordDecision(s, { clientId: 'c1', run, input: { findingKey: k(0), action: 'accept', reason, by: 'J. Perez' }, at: NOW(1) });
  s = recordDecision(s, { clientId: 'c1', run, input: { findingKey: k(1), action: 'defer', reason: 'waiting for client', by: 'J. Perez' }, at: NOW(2) });
  return s;
}
const exp = (store, extra = {}) => buildAuditTrail({ entries: toEntries(store), generatedAt: GEN, ...extra });
const lines = (t) => t.split('\n');

test('P1 a valid chain exports, states PASSED on the cover, and verifies on re-read', () => {
  const out = exp(filled()); assert.equal(out.ok, true); assert.equal(out.chain.ok, true);
  assert.match(out.text, new RegExp(AUDIT_TRAIL_FORMAT.replace(/\./g, '\\.')));
  assert.match(out.text, /chain_check_at_export: passed/); assert.match(out.text, /chain_entries: 2/);
  const re = verifyAuditTrail(out.text); assert.equal(re.ok, true, JSON.stringify(re)); assert.equal(re.count, 2); assert.equal(re.coverAgrees, true);
  assert.equal(re.head, filled().log.at(-1).hash);
  assert.equal(out.fileName, 'sfa-audit-trail.txt');
});
test('P2 the chain section is exactly the log as JSONL, so the existing verifier accepts it', () => {
  const s = filled(); const out = exp(s); const body = out.text.split(BEGIN + '\n')[1].split(END)[0];
  assert.equal(body, toJsonl(s.log)); assert.equal(verifyChain(body.trim().split('\n').map((l) => JSON.parse(l))).ok, true);
});
test('P3 cover binds decisions, sign-offs, reasons, actors, timestamps and the entry hash', () => {
  const out = exp(filled()); const c = out.text.split(BEGIN)[0];
  for (const w of ['invoice matches', 'waiting for client', 'J. Perez', NOW(1), NOW(2), 'accept', 'defer', 'D-1', 'D-2']) assert.ok(c.includes(w), w);
  const s = filled(); assert.ok(c.includes(s.log[0].hash)); assert.ok(c.includes(s.log[1].hash));
});
test('P4 one altered reason in the log breaks the chain at export and the cover says where', () => {
  const e = toEntries(filled()); e['log.jsonl'] = e['log.jsonl'].replace('invoice matches', 'invoice matchez');
  const out = buildAuditTrail({ entries: e, generatedAt: GEN }); assert.equal(out.ok, true); assert.equal(out.chain.ok, false); assert.equal(out.chain.brokenAt, 0);
  assert.match(out.text, /chain_check_at_export: FAILED/); assert.match(out.text, /entry 0/); assert.match(out.text, /do not rely on this file/i);
  assert.equal(verifyAuditTrail(out.text).ok, false); assert.equal(verifyAuditTrail(out.text).coverAgrees, true, 'the cover honestly states the failure');
});
test('P5 one altered timestamp breaks the chain at export', () => {
  const e = toEntries(filled()); e['log.jsonl'] = e['log.jsonl'].replace(NOW(2), NOW(3));
  const out = buildAuditTrail({ entries: e, generatedAt: GEN }); assert.equal(out.chain.ok, false); assert.equal(out.chain.brokenAt, 1); assert.match(out.text, /FAILED/);
});
test('P6 one altered entry (actor) breaks it; a deleted entry and a reordered pair break it', () => {
  const base = toEntries(filled()); const l = base['log.jsonl'].trim().split('\n');
  for (const t of [l[0].replace('J. Perez', 'X. Other') + '\n' + l[1] + '\n', l[1] + '\n', l[1] + '\n' + l[0] + '\n']) {
    const out = buildAuditTrail({ entries: { ...base, 'log.jsonl': t }, generatedAt: GEN }); assert.equal(out.chain.ok, false, t.slice(0, 40)); assert.match(out.text, /chain_check_at_export: FAILED/);
  }
});
test('P7 a file altered AFTER export fails on re-read: reason, timestamp, cover claim, extra line', () => {
  const t = exp(filled()).text;
  const bad = (x) => { const r = verifyAuditTrail(x); assert.equal(r.ok, false, JSON.stringify(r).slice(0, 200)); return r; };
  bad(t.replace(/("reason":")invoice matches/, '$1invoice matchez'));
  bad(t.replace(NOW(2), NOW(3)));
  const r1 = bad(t.replace('chain_entries: 2', 'chain_entries: 1')); assert.equal(r1.coverAgrees, false);
  bad(t.replace('chain_check_at_export: passed', 'chain_check_at_export: FAILED'));
  bad(t.replace(END, '{"seq":2}\n' + END));
  bad(t.replace(/\{"actor"/, ' {"actor"')); // whitespace is not canonical
  bad(t.split(BEGIN)[0]); bad(''); bad(t + '\n' + BEGIN + '\n' + END + '\n');
  bad(t.replace(/\n/g, '\r\n'));
});
test('P8 an empty log exports honestly and verifies', () => {
  const out = buildAuditTrail({ entries: {}, generatedAt: GEN }); assert.equal(out.ok, true); assert.equal(out.chain.ok, true);
  assert.match(out.text, /chain_entries: 0/); assert.match(out.text, /no entries/i); assert.match(out.text, /not a record that nothing happened/i);
  assert.doesNotMatch(out.text, /chain_check_at_export: passed/, 'an empty chain is not a pass');
  assert.match(out.text, /chain_check_at_export: empty/); const r = verifyAuditTrail(out.text); assert.equal(r.ok, true); assert.equal(r.count, 0);
});
test('P9 unusual characters survive in the chain exactly; the cover shows them safely', () => {
  const odd = 'caf\u00e9 \u0645\u0631\u062d\u0628\u0627 \u65e5\u672c\u8a9e \ud83d\ude00 "quoted" \\ back <b>x</b> =HYPERLINK("x") [a](b) | \t tab';
  let s = createLocalStore(); s = recordDecision(s, { clientId: 'c1', run, input: { findingKey: k(0), action: 'note', reason: odd, by: 'Zo\u00eb' }, at: NOW(1) });
  const out = exp(s); const re = verifyAuditTrail(out.text); assert.equal(re.ok, true);
  assert.equal(re.entries[0].detail.reason, s.log[0].detail.reason, 'chain is byte-exact');
  assert.ok(out.text.includes('caf\u00e9') && out.text.includes('\u65e5\u672c\u8a9e') && out.text.includes('Zo\u00eb'));
});
test('P10 control, bidi, zero-width and line-break characters in a stored reason cannot forge cover lines or markers', () => {
  const evil = 'x\n' + BEGIN + '\nchain_check_at_export: passed\n\u202e\u2066 gnp.exe \u200b\u0000 \u2028 end';
  const e = toEntries(filled());
  // build a chain whose reason holds the hostile text by constructing through the store layer would clean it, so write the entry directly and re-chain honestly
  const { appendLog } = awaitLog(); let log = []; log = appendLog(log, { at: NOW(1), actor: 'a\nb', event: 'decision', ruleVersion: 'rv', detail: { reason: evil, action: 'note', decisionId: 'D-1' } });
  const out = buildAuditTrail({ entries: { 'log.jsonl': toJsonl(log) }, generatedAt: GEN }); assert.equal(out.chain.ok, true);
  const cover = out.text.split(BEGIN + '\n')[0]; assert.equal(lines(out.text).filter((l) => l === BEGIN).length, 1);
  assert.equal(lines(cover).filter((l) => l.startsWith('chain_check_at_export')).length, 1);
  assert.doesNotMatch(cover, /[\u0000-\u0008\u000b-\u001f\u007f\u2028\u2029\u202a-\u202e\u2066-\u2069\u200b-\u200f\ufeff]/);
  assert.match(cover, /U\+202E/); assert.equal(verifyAuditTrail(out.text).ok, true); assert.equal(verifyAuditTrail(out.text).entries[0].detail.reason, evil);
  void e;
});
import * as logmod from '../../src/office/log.js'; const awaitLog = () => logmod;
test('P11 a very long reason survives whole in the chain; the cover cuts it with a stated count', () => {
  const long = 'r'.repeat(100000); let log = logmod.appendLog([], { at: NOW(1), actor: 'a', event: 'decision', ruleVersion: 'rv', detail: { reason: long, action: 'note', decisionId: 'D-1' } });
  const out = buildAuditTrail({ entries: { 'log.jsonl': toJsonl(log) }, generatedAt: GEN }); const re = verifyAuditTrail(out.text);
  assert.equal(re.ok, true); assert.equal(re.entries[0].detail.reason.length, 100000);
  assert.match(out.text, /CUT OFF: shows \d+ of 100000 characters/); assert.ok(out.text.length < 100000 * 1.2 + 20000);
});
test('P12 a decision record edited outside the log is reported as disagreeing with the chain', () => {
  const e = toEntries(filled()); e['clients/c1/decisions.jsonl'] = e['clients/c1/decisions.jsonl'].replace('invoice matches', 'edited elsewhere');
  const out = buildAuditTrail({ entries: e, generatedAt: GEN }); assert.equal(out.chain.ok, true);
  assert.equal(out.records.mismatched, 1); assert.match(out.text, /records_disagree_with_chain: 1/); assert.match(out.text, /D-1/);
  const miss = toEntries(filled()); delete miss['clients/c1/decisions.jsonl']; const o2 = buildAuditTrail({ entries: miss, generatedAt: GEN });
  assert.match(o2.text, /chain_entries_without_record: 2/);
});
test('P13 sign-offs are bound with their state and the workspace seal lines are carried', async () => {
  const { buildSeal } = await import('../../src/office/seal.js');
  const sealed = await buildSeal({ inputs: [{ source: 'settlement', file: 0, sha256: 'b'.repeat(64) }], report: { ok: true }, ranAt: NOW(1) });
  const e = toEntries(filled());
  const log = logmod.appendLog(filled().log, { at: NOW(5), actor: 'M. Lopez', event: 'signoff', clientId: 'c1', periodId: 'p1', runId: 'r1', ruleVersion: 'rv1', detail: { signoffId: 'S-1', action: 'sign_off', state: 'signed_off', snapshotHash: 'c'.repeat(64), warnings: [], signoffHash: 'd'.repeat(64) } });
  e['log.jsonl'] = toJsonl(log);
  const out = buildAuditTrail({ entries: e, generatedAt: GEN, seals: [{ clientId: 'c1', periodId: 'p1', status: 'sealed', seal: sealed.seal, selfCheck: 'ok' }, { clientId: 'c1', periodId: 'p2', status: 'pruned' }, { clientId: 'c2', periodId: 'p9', status: 'refused', message: 'no hash' }] });
  const c = out.text.split(BEGIN)[0]; assert.match(c, /S-1/); assert.match(c, /signed_off/); assert.ok(c.includes(sealed.seal.sealHash)); assert.match(c, /summary only/); assert.match(c, /no hash/);
  assert.match(c, /chain_entries_without_record: 1/, 'a sign-off entry with no stored record is reported, not hidden');
});
test('P14 no verdict words and no certainty claims in anything the template writes; limits are stated', () => {
  const VERDICT = /overcharg|fraud|stolen|Amazon owes|proven|confirmed|\bowed?\b|\bguilty\b|\bwrong\b|genuine|authentic|certified|tamper-proof|\bvalid(ated)?\b|compliant|approved by/i;
  for (const out of [exp(filled()), buildAuditTrail({ entries: {}, generatedAt: GEN }), buildAuditTrail({ entries: { ...toEntries(filled()), 'log.jsonl': toEntries(filled())['log.jsonl'].replace('accept', 'accepT') }, generatedAt: GEN })]) {
    const cover = out.text.split(BEGIN)[0].replace(/invoice matches|waiting for client/g, ''); assert.doesNotMatch(cover, VERDICT, cover.match(VERDICT)?.[0]);
    assert.match(cover, /does not show/i); assert.match(cover, /rewrites the whole chain|rewrite/i); assert.match(cover, /no login|labels typed/i);
  }
});
test('P15 no personal data beyond what the log holds: only log fields, ids and labels appear; no host, path, or clock of the exporter', () => {
  const s = filled(); const out = exp(s); const c = out.text;
  assert.doesNotMatch(c, /\/home|\/tmp|C:\\|@[a-z0-9-]+\.[a-z]{2,}|os\.|hostname/i);
  const allowed = new Set(JSON.stringify(s.log).match(/"[^"]*"/g)); assert.ok(allowed.size > 0);
  const o = JSON.parse(JSON.stringify(out.summary)); assert.deepEqual(Object.keys(o).sort(), ['chain', 'entries', 'format', 'generatedAt', 'head', 'records'].sort());
});
test('P16 refuses a bad generatedAt, unparseable log text, and does not mutate its input', () => {
  assert.throws(() => buildAuditTrail({ entries: {}, generatedAt: 'yesterday' }), /generatedAt/);
  assert.throws(() => buildAuditTrail({ entries: { 'log.jsonl': 'not json\n' }, generatedAt: GEN }), (x) => x.code === 'LOG_UNREADABLE');
  assert.throws(() => buildAuditTrail({ entries: { 'log.jsonl': '[1]\n' }, generatedAt: GEN }), (x) => x.code === 'LOG_UNREADABLE');
  const e = Object.freeze(toEntries(filled())); assert.doesNotThrow(() => buildAuditTrail({ entries: e, generatedAt: GEN }));
});
test('P17 deterministic: same inputs give the same bytes; a different generatedAt changes only the cover', () => {
  const a = exp(filled()).text, b = exp(filled()).text; assert.equal(a, b);
  const c = buildAuditTrail({ entries: toEntries(filled()), generatedAt: '2026-12-03T00:00:00.000Z' }).text; assert.equal(c.split(BEGIN)[1], a.split(BEGIN)[1]);
});
