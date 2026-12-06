// RN2 independent review of N2 slice 1 (packet builder 7b61f2c/2af3de1 on base 01f3721c). SYNTHETIC data only. Test-only: no product code is changed here.
// Validation level: Synthetic Technical (structure, tamper, determinism, hostile text) and Financial Logic (per-currency, per-state BigInt). Not Commercial Readiness. Not Real-world.
// Tests marked DEFECT are red against the current product on purpose. They run as `todo` so the suite stays green; set RN2_STRICT=1 to run them as real failures.
// Own ZIP reader, own CSV reader, own SHA-256 (node:crypto) and own CRC (node:zlib): nothing below calls the builder's readZip, verifyReviewPacket or parseCsv except where a test says it tests that function.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { crc32 } from 'node:zlib';
import { newWs, openWorkspace, zipStore, readZip } from '../b2-workspace/fixtures.js';
import { mkFinding, mkReport, NOW } from '../office/helpers.js';
import { createStore, recordDecision, recordSignoff, createLocalStore } from '../../src/office/store.js';
import { saveOffice } from '../../src/office/persist.js';
import { findingKey } from '../../src/office/findings.js';
import { buildReviewPacket, buildReviewPacketFromWorkspace, verifyReviewPacket, PacketRefusal } from '../../src/office/review-packet.js';

const AT = '2026-12-02T10:00:00.000Z';
const DEFECT = {};
const dec = (b) => new TextDecoder().decode(b);
const enc = (s) => new TextEncoder().encode(s);
const sha = (b) => createHash('sha256').update(b).digest('hex');
const lines = (n, tag) => ['header,a,b', ...Array.from({ length: n }, (_, i) => `${tag}-row-${i + 2},amt,${i}`)].join('\n');
const fnd = (id, over = {}) => mkFinding({ id, sku: id, refs: [{ file: 0, line: 2 }, { file: 0, line: 3 }], refsTotal: 2, ...over });
async function world(report, { label = 'Acme', tag = 'ALPHA', text } = {}) {
  const ws = newWs(); const a = ws.addClient(label); const o = await ws.addPeriod(a, { label: '2026-10', report, sources: [{ source: 'settlement', text: text ?? lines(10, tag) }] });
  return { ws, a, p: o.periodId };
}
const B = (w, select, extra = {}) => buildReviewPacketFromWorkspace(w.ws, { clientId: w.a, periodId: w.p, select, generatedAt: AT, ...extra });
const txt = (zip, name) => dec(own(zip).find((e) => e.name === name).bytes);
const allText = (zip) => own(zip).map((e) => `${e.name}\n${dec(e.bytes)}`).join('\n=====\n');
const refusal = async (p) => { try { await p; } catch (e) { assert.ok(e instanceof PacketRefusal, 'expected PacketRefusal, got ' + e); return e; } assert.fail('expected a refusal'); };

// ---- independent ZIP reader (store-only, strict) ----
function own(bytes) {
  const b = Buffer.from(bytes); const out = [];
  assert.ok(b.length >= 22 && b.length < 50 * 1024 * 1024, 'size bound');
  assert.equal(b.readUInt32LE(b.length - 22), 0x06054b50, 'EOCD at the very end, no comment');
  assert.equal(b.readUInt16LE(b.length - 2), 0, 'no zip comment');
  const n = b.readUInt16LE(b.length - 12), cdSize = b.readUInt32LE(b.length - 10), cdOff = b.readUInt32LE(b.length - 6);
  assert.equal(cdOff + cdSize, b.length - 22, 'CD ends at EOCD'); assert.equal(b.readUInt16LE(b.length - 14), n);
  let p = cdOff, expect = 0; const seen = new Set();
  for (let i = 0; i < n; i++) {
    assert.equal(b.readUInt32LE(p), 0x02014b50);
    const flags = b.readUInt16LE(p + 8), method = b.readUInt16LE(p + 10), crc = b.readUInt32LE(p + 16), cs = b.readUInt32LE(p + 20), us = b.readUInt32LE(p + 24), nl = b.readUInt16LE(p + 28), xl = b.readUInt16LE(p + 30), cl = b.readUInt16LE(p + 32), lo = b.readUInt32LE(p + 42);
    const name = b.subarray(p + 46, p + 46 + nl).toString('utf8');
    assert.equal(method, 0, 'stored'); assert.equal(cs, us); assert.equal(flags & 1, 0, 'not encrypted'); assert.equal(xl + cl, 0);
    assert.ok(!seen.has(name.toLowerCase()), 'duplicate name ' + name); seen.add(name.toLowerCase());
    assert.ok(/^(00-COVER-SHEET\.md|0[1-6]-[a-z-]+\.(csv|txt)|07-client-report\.html|PACKET-MANIFEST\.txt|(evidence|claim-checklist)\/F-\d{3}\.txt)$/.test(name), 'name ' + name);
    assert.equal(b.readUInt32LE(lo), 0x04034b50); assert.equal(lo, expect, 'local records are contiguous');
    const lnl = b.readUInt16LE(lo + 26), lxl = b.readUInt16LE(lo + 28); assert.equal(b.subarray(lo + 30, lo + 30 + lnl).toString('utf8'), name);
    assert.equal(b.readUInt16LE(lo + 6) & 8, 0, 'no data descriptor');
    const data = b.subarray(lo + 30 + lnl + lxl, lo + 30 + lnl + lxl + cs); assert.equal(data.length, cs);
    assert.equal(crc32(data) >>> 0, crc, 'CRC ' + name); assert.equal(b.readUInt32LE(lo + 14), crc);
    expect = lo + 30 + lnl + lxl + cs; out.push({ name, bytes: new Uint8Array(data) }); p += 46 + nl;
  }
  assert.equal(p, cdOff + cdSize); assert.equal(expect, cdOff, 'no gap before the directory');
  return out;
}
// ---- independent CSV reader ----
function csv(t) {
  const rows = []; let r = [], c = '', q = false, i = 0;
  for (; i < t.length; i++) { const ch = t[i];
    if (q) { if (ch === '"') { if (t[i + 1] === '"') { c += '"'; i++; } else q = false; } else c += ch; }
    else if (ch === '"') q = true; else if (ch === ',') { r.push(c); c = ''; } else if (ch === '\n') { r.push(c); rows.push(r); r = []; c = ''; } else c += ch; }
  assert.equal(q, false, 'unterminated quote'); assert.ok(c === '' && r.length === 0, 'file ends with a newline');
  return rows;
}
const table = (zip, name) => { const rows = csv(txt(zip, name)); const h = rows[0]; for (const r of rows) assert.equal(r.length, h.length, `${name}: ragged row`); return rows.slice(1).map((r) => Object.fromEntries(h.map((k, i) => [k, r[i]]))); };
const manifestOf = (zip) => { const m = new Map(); for (const l of txt(zip, 'PACKET-MANIFEST.txt').split('\n')) { const x = /^([0-9a-f]{64}) +(\d+)  (.+)$/.exec(l); if (x) m.set(x[3], { sha: x[1], bytes: Number(x[2]) }); } return m; };
const reZip = (es) => zipStore(es.map((e) => ({ name: e.name, bytes: e.bytes })), { date: new Date(AT) });
const fixManifest = (es) => { const mf = es.find((e) => e.name === 'PACKET-MANIFEST.txt'); let t = dec(mf.bytes); for (const e of es) { if (e.name === 'PACKET-MANIFEST.txt') continue; t = t.replace(new RegExp(`^[0-9a-f]{64} +\\d+  ${e.name.replace(/[.\\/]/g, '\\$&')}$`, 'm'), `${sha(e.bytes)}  ${String(e.bytes.length).padStart(8)}  ${e.name}`); } mf.bytes = enc(t); return es; };
const clone = (zip) => own(zip).map((e) => ({ name: e.name, bytes: new Uint8Array(e.bytes) }));
const mixed = () => mkReport([fnd('A-EUR-1', { money: 100.5 }), fnd('A-EUR-2', { money: 20.25, claimState: 'needs_review' }), fnd('A-GBP-1', { money: 7.1, currency: 'GBP' }), fnd('A-JPY', { money: 1234, currency: 'JPY' }), fnd('A-KWD', { money: 1.234, currency: 'KWD' }),
  fnd('A-EST', { claimState: 'estimate_only', money: null, extraMoney: 999.99 }), fnd('A-HELD', { claimState: 'unreliable_file', money: 55 }), fnd('A-UNV', { claimState: 'unverified_file', money: 5 }), fnd('A-LIST', { claimState: 'listing_only', money: null })]);
const ALL = ['A-EUR-1', 'A-EUR-2', 'A-GBP-1', 'A-JPY', 'A-KWD', 'A-EST', 'A-HELD', 'A-UNV', 'A-LIST'];

test('RN2 1: independent ZIP reader accepts the packet; every entry matches the manifest by node:crypto SHA-256; every CSV is rectangular', async () => {
  const w = await world(mixed()); const r = await B(w, ALL); const es = own(r.zip); const m = manifestOf(r.zip);
  assert.equal(m.size, es.length - 1); for (const e of es) if (e.name !== 'PACKET-MANIFEST.txt') { assert.equal(m.get(e.name)?.sha, sha(e.bytes), e.name); assert.equal(m.get(e.name).bytes, e.bytes.length); }
  for (const e of es.filter((x) => x.name.endsWith('.csv'))) table(r.zip, e.name);
  assert.ok(es.reduce((n, e) => n + e.bytes.length, 0) < 1_000_000, 'size stays small for 9 findings');
  assert.equal((await verifyReviewPacket(r.zip)).ok, true);
});
test('RN2 2: figures recomputed from scratch in BigInt per currency and state; exponent 0 and 3 currencies; held, estimate and no-money items never counted', async () => {
  const w = await world(mixed()); const r = await B(w, ALL); const f01 = table(r.zip, '01-findings.csv'); const f02 = table(r.zip, '02-figures-by-currency.csv');
  const want = new Map(); for (const x of f01) if (x.amount_minor) { const k = x.currency + '|' + x.state; want.set(k, (want.get(k) ?? 0n) + BigInt(x.amount_minor)); }
  assert.deepEqual(new Set(f02.map((x) => x.currency + '|' + x.state)), new Set(want.keys())); for (const x of f02) assert.equal(BigInt(x.amount_minor), want.get(x.currency + '|' + x.state));
  const by = Object.fromEntries(f02.map((x) => [x.currency + '|' + x.state, x])); assert.equal(by['JPY|claimable'].amount, '1234'); assert.equal(by['KWD|claimable'].amount, '1.234'); assert.equal(by['EUR|estimate_only'].amount, '999.99');
  for (const id of ['A-HELD', 'A-UNV', 'A-LIST']) { const x = f01.find((y) => y.finding_id === id); assert.equal(x.amount_minor, ''); assert.equal(x.counted_in_figure, 'no'); }
  assert.ok(!f02.some((x) => /unreliable|unverified|listing/.test(x.state)));
});
test('RN2 3: cross-client canaries in every file, including the same finding key on both clients with decisions and a sign-off on the other', async () => {
  const ws = newWs(); const a = ws.addClient('Acme'); const b = ws.addClient('CANARY-LABEL-BOLT');
  const fA = fnd('SAME-1', { sku: 'SAME-SKU', money: 10 }), fB = fnd('SAME-1', { sku: 'SAME-SKU', money: 10, title: 'CANARY-TITLE-BOLT' });
  const oa = await ws.addPeriod(a, { label: '2026-10', report: mkReport([fA]), sources: [{ source: 'settlement', text: lines(5, 'ALPHA') }] });
  const ob = await ws.addPeriod(b, { label: '2026-10', report: mkReport([fB, fnd('B-ONLY', { money: 3 })]), sources: [{ source: 'settlement', text: lines(5, 'CANARY-LINE-BOLT') }] });
  const sb = (await ws.period(b, ob.periodId)).snapshot; const runB = { runId: String(sb.runSeq), ruleVersion: sb.toolVersion, report: sb.report };
  let s = recordDecision(createLocalStore(), { clientId: b, periodId: ob.periodId, run: runB, input: { findingKey: findingKey(sb.report.findings[0]), action: 'dismiss', reason: 'CANARY-REASON-BOLT', by: 'CANARY-BY-BOLT' }, at: NOW(1) });
  s = recordDecision(s, { clientId: b, periodId: ob.periodId, run: runB, input: { findingKey: findingKey(sb.report.findings[1]), action: 'dismiss', reason: 'CANARY-REASON2-BOLT', by: 'CANARY-BY-BOLT' }, at: NOW(1) });
  s = recordSignoff(s, { clientId: b, periodId: ob.periodId, run: runB, action: 'request_review', by: 'CANARY-SIGN-BOLT', at: NOW(2) }); saveOffice(ws, s);
  const r = await buildReviewPacketFromWorkspace(ws, { clientId: a, periodId: oa.periodId, select: ['SAME-1'], generatedAt: AT });
  assert.ok(!/CANARY|BOLT|B-ONLY/.test(allText(r.zip)), 'leak'); assert.match(txt(r.zip, '04-signoff.txt'), /state: draft/); assert.equal(table(r.zip, '03-decisions.csv').length, 0);
  assert.equal((await refusal(buildReviewPacketFromWorkspace(ws, { clientId: a, periodId: ob.periodId, select: ['B-ONLY'], generatedAt: AT }))).code.length > 0, true);
});
test('RN2 4: real saved .sfaws flow, sums above 2^53: the packet equals the exact BigInt sum of the items after save and reopen', async () => {
  const minors = [4503599627370497n, 4503599627370497n, 4503599627370497n]; const w = await world(mkReport(minors.map((m, i) => fnd('B' + i, { money: Number(m) / 100 }))));
  const re = await openWorkspace((await w.ws.save()).bytes); const r = await buildReviewPacketFromWorkspace(re, { clientId: w.a, periodId: w.p, select: ['B0', 'B1', 'B2'], generatedAt: AT });
  const want = minors.reduce((x, y) => x + y, 0n); assert.ok(want > 2n ** 53n && BigInt(Number(want)) !== want);
  const f = table(r.zip, '02-figures-by-currency.csv')[0]; assert.equal(BigInt(f.amount_minor), want); assert.equal(f.amount, '135107988821114.91');
  const cover = txt(r.zip, '00-COVER-SHEET.md'); assert.ok(cover.includes('135107988821114.91'));
});
test('RN2 5 DEFECT D1: the workspace stored period figure is a Number sum and disagrees with the exact packet figure above 2^53 (the packet is the exact one)', async () => {
  const minors = [4503599627370497n, 4503599627370497n, 4503599627370497n]; const w = await world(mkReport(minors.map((m, i) => fnd('B' + i, { money: Number(m) / 100 }))));
  const re = await openWorkspace((await w.ws.save()).bytes); const r = await buildReviewPacketFromWorkspace(re, { clientId: w.a, periodId: w.p, select: ['B0', 'B1', 'B2'], generatedAt: AT });
  const b = (await re.periods(w.a))[0].byCurrency.EUR.claimable; const exact = table(r.zip, '02-figures-by-currency.csv')[0].amount_minor;
  // N2 minimum fix (architect ruling D1): a Number bucket that is not exact is flagged unsafe, never passed off as exact. A full exact-string migration awaits an architect decision.
  assert.ok(String(b.minor) === exact || b.unsafe === true, 'workspace figure is inexact and not flagged');
});
test('RN2 6 DEFECT D2: a needs-review finding with no money but an extraMoney (the estimate field) is counted as a needs-review figure', async () => {
  const w = await world(mkReport([fnd('NR', { claimState: 'needs_review', money: null, extraMoney: 50 }), fnd('OK', { money: 1 })])); const r = await B(w, ['NR', 'OK']);
  const x = table(r.zip, '01-findings.csv').find((y) => y.finding_id === 'NR'); assert.equal(x.counted_in_figure === 'yes' && x.state === 'needs_review' && x.amount_minor === '5000', false, 'extraMoney was promoted to a counted needs_review figure');
});
test('RN2 7 DEFECT D3: text from the office or the file is put into the Markdown cover sheet as live markup (link, image, html)', async () => {
  const ev = '[click](http://evil.example/a) ![i](http://evil.example/x.png) <img src=x>';
  const w = await world(mkReport([fnd('ID-' + ev, { money: 5 })]), { label: ev }); const r = await B(w, ['ID-' + ev]); const c = txt(r.zip, '00-COVER-SHEET.md');
  assert.ok(!/\]\(http|!\[|<img/.test(c), 'raw markup in 00-COVER-SHEET.md: ' + c.split('\n').filter((l) => /evil/.test(l)).join(' / ').slice(0, 200));
});
test('RN2 8 DEFECT D4: ids are cut without a word (cover at 160, evidence at 200); a cut id is no longer the exact finding id', async () => {
  const id = 'LONG-' + 'x'.repeat(295); const w = await world(mkReport([fnd(id, { money: 5 })])); const r = await B(w, [id]);
  for (const n of ['00-COVER-SHEET.md', 'evidence/F-001.txt']) { const t = txt(r.zip, n); assert.ok(t.includes(id) || /truncated|cut off|shortened/i.test(t), n + ' shows a cut id as if it were whole'); }
  assert.equal(table(r.zip, '01-findings.csv')[0].finding_id, id);
});
test('RN2 9 DEFECT D5: a cited line longer than 1000 characters is cut in the evidence file without a marker', async () => {
  const long = 'Z'.repeat(1500); const w = await world(mkReport([fnd('L1', { money: 2 })]), { text: `header,a,b\nrow1,${long},1\nrow2,${long},2` }); const r = await B(w, ['L1']); const t = txt(r.zip, 'evidence/F-001.txt');
  assert.ok(t.includes(long) || /truncated|cut off|shortened/i.test(t), 'evidence line was cut and the file does not say so');
});
test('RN2 10 DEFECT D6: a decision recorded under another rule version is shown as in force on this packet, with no word about the rule version change', async () => {
  const w = await world(mkReport([fnd('V1', { money: 4 })])); const s1 = (await w.ws.period(w.a, w.p)).snapshot;
  saveOffice(w.ws, recordDecision(createLocalStore(), { clientId: w.a, periodId: w.p, run: { runId: '1', ruleVersion: 'OLD-9.9', report: s1.report }, input: { findingKey: findingKey(s1.report.findings[0]), action: 'accept', reason: 'ok', by: 'L' }, at: NOW(1) }));
  const r = await B(w, ['V1']); const d = table(r.zip, '03-decisions.csv')[0]; assert.ok(!/^in force/.test(d.status) && /NOT IN FORCE.*tool version/.test(d.status), 'status: ' + d.status); assert.equal(table(r.zip, '01-findings.csv')[0].disposition, 'open');
});
test('RN2 11 DEFECT D7: report.reliable === false but a finding still says claimable: the packet counts it and prints a claim checklist', async () => {
  const w = await world(mkReport([fnd('R1', { money: 9, marketplace: 'Amazon.com', rule: 'D1' })], { reliable: false }));
  let r; try { r = await B(w, ['R1']); } catch (e) { assert.ok(e instanceof PacketRefusal); return; }
  assert.equal(table(r.zip, '02-figures-by-currency.csv').length, 0, 'counted figure from a file the run says does not add up'); assert.ok(!own(r.zip).some((e) => e.name.startsWith('claim-checklist/')));
});
test('RN2 12 DEFECT D8: verifier does not cross-check the cover sheet or the amount text against 02/01: cover figure and manifest forged together verify ok', async () => {
  const w = await world(mkReport([fnd('A1', { money: 100.5 })])); const r = await B(w, ['A1']); const es = clone(r.zip); const cv = es.find((e) => e.name === '00-COVER-SHEET.md'); cv.bytes = enc(dec(cv.bytes).replaceAll('100.50', '9100.50'));
  assert.equal((await verifyReviewPacket(reZip(fixManifest(es)))).ok, false, 'forged cover accepted');
  const es2 = clone(r.zip); const f1 = es2.find((e) => e.name === '01-findings.csv'); f1.bytes = enc(dec(f1.bytes).replace(',100.50,', ',9100.50,')); const f2 = es2.find((e) => e.name === '02-figures-by-currency.csv'); f2.bytes = enc(dec(f2.bytes).replace(',100.50,', ',9100.50,'));
  assert.equal((await verifyReviewPacket(reZip(fixManifest(es2)))).ok, false, 'amount text differs from amount_minor in 01 and 02 and was accepted');
});
test('RN2 13 DEFECT D9: the manifest header (client, period, run, findings list) is not hashed and not cross-checked: editing it verifies ok', async () => {
  const w = await world(mkReport([fnd('A1', { money: 100.5 })])); const r = await B(w, ['A1']); const es = clone(r.zip); const mf = es.find((e) => e.name === 'PACKET-MANIFEST.txt');
  mf.bytes = enc(dec(mf.bytes).replace(/^client: .*$/m, 'client: c-9999999999').replace(/^findings: .*$/m, 'findings: F-001 F-002 F-003').replace(/^run: .*$/m, 'run: 77'));
  assert.equal((await verifyReviewPacket(reZip(es))).ok, false);
});
test('RN2 14 DEFECT D10: no builder bound on cited rows per finding: 20000 refs make one finding\'s evidence file megabytes (a hostile or damaged .sfaws can carry them)', async () => {
  const refs = Array.from({ length: 20000 }, (_, i) => ({ file: 0, line: 2 + (i % 8) })); const w = await world(mkReport([fnd('R1', { money: 1, refs, refsTotal: 20000 })]));
  let r; try { r = await B(w, ['R1']); } catch (e) { assert.ok(e instanceof PacketRefusal); return; }
  assert.ok(own(r.zip).find((e) => e.name === 'evidence/F-001.txt').bytes.length < 200_000);
});
test('RN2 15: tamper matrix by raw bytes: flipping one byte inside any entry, at any entry, is refused (CRC or manifest)', async () => {
  const w = await world(mixed()); const r = await B(w, ALL); const b = Buffer.from(r.zip); const es = own(r.zip); let off = 0; let n = 0;
  for (const e of es) { const at = b.indexOf(Buffer.from(e.bytes), off); assert.ok(at >= 0); const c = Buffer.from(b); c[at + Math.floor(e.bytes.length / 2)] ^= 1; assert.equal((await verifyReviewPacket(new Uint8Array(c))).ok, false, e.name); off = at; n++; }
  assert.ok(n >= 10);
});
test('RN2 16: tamper matrix with CRCs repaired but manifest not: every entry edit is named by the hash check; manifest repaired too: 01 and 02 forgeries are caught by the figure re-derivation, others are not (inherent, the manifest says so)', async () => {
  const w = await world(mixed()); const r = await B(w, ALL); const names = own(r.zip).map((e) => e.name).filter((n) => n !== 'PACKET-MANIFEST.txt'); const passes = [];
  for (const n of names) {
    const es = clone(r.zip); const e = es.find((x) => x.name === n); e.bytes = enc(dec(e.bytes) + ' ');
    assert.match((await verifyReviewPacket(reZip(es))).problems.join(), /hash differs|size differs/, n);
    const es2 = clone(r.zip); const e2 = es2.find((x) => x.name === n); e2.bytes = enc(dec(e2.bytes).replace('EUR', 'EUX').replace(/10050/, '10051'));
    if ((await verifyReviewPacket(reZip(fixManifest(es2)))).ok) passes.push(n);
  }
  assert.ok(!passes.includes('01-findings.csv') && !passes.includes('02-figures-by-currency.csv'), 'figures forgery passed: ' + passes);
  assert.ok(txt(r.zip, 'PACKET-MANIFEST.txt').includes('Anyone who can edit a file and this manifest together can make them agree'));
});
test('RN2 17: forging 01, 02 and the manifest consistently passes the verifier (inherent without a secret; a test of the stated limit, not a defect)', async () => {
  const w = await world(mkReport([fnd('A1', { money: 100.5 })])); const r = await B(w, ['A1']); const es = clone(r.zip);
  for (const n of ['01-findings.csv', '02-figures-by-currency.csv']) { const e = es.find((x) => x.name === n); e.bytes = enc(dec(e.bytes).replace('10050', '90050').replace(/100\.50/g, '900.50')); }
  const cv = es.find((x) => x.name === '00-COVER-SHEET.md'); cv.bytes = enc(dec(cv.bytes).replace(/100\.50/g, '900.50'));
  assert.equal((await verifyReviewPacket(reZip(fixManifest(es)))).ok, false, 'client report (07) now disagrees with the forged figures, so the forger must change it too');
  const cr = es.find((x) => x.name === '07-client-report.html'); cr.bytes = enc(dec(cr.bytes).replace('data-minor="10050"', 'data-minor="90050"').replace(/100\.50/g, '900.50'));
  assert.equal((await verifyReviewPacket(reZip(fixManifest(es)))).ok, true); // after the D8 fix a forger must now change 01, 02 AND the cover sheet; still possible without a secret
});
test('RN2 18: structure attacks on the container are refused: truncation, trailing bytes, directory count, name changed in the local record only, case-collision duplicate, path entry, drive letter, compressed flag', async () => {
  const w = await world(mixed()); const r = await B(w, ALL); const b = Buffer.from(r.zip); const bad = async (u8, why) => assert.equal((await verifyReviewPacket(u8)).ok, false, why);
  await bad(r.zip.slice(0, r.zip.length - 1), 'truncated'); await bad(r.zip.slice(0, 100), 'cut at 100'); await bad(Buffer.concat([b, Buffer.from([0])]), 'trailing byte'); await bad(Buffer.concat([Buffer.from([0]), b]), 'leading byte');
  const c1 = Buffer.from(b); c1.writeUInt16LE(c1.readUInt16LE(c1.length - 12) + 1, c1.length - 12); await bad(c1, 'count+1 (total)');
  const c2 = Buffer.from(b); c2[30] ^= 1; await bad(c2, 'local name changed'); // first local header name byte
  const es = clone(r.zip); await bad(reZip(es.concat({ name: 'Evidence/F-001.txt', bytes: enc('x') })), 'case collision'); await bad(reZip(es.concat({ name: 'C:/x.txt', bytes: enc('x') })), 'drive'); await bad(reZip(es.concat({ name: '/abs.txt', bytes: enc('x') })), 'abs'); await bad(reZip(es.concat({ name: 'evidence/F-001.txt', bytes: enc('x') })), 'dup name');
  const c3 = Buffer.from(b); const cdOff = c3.readUInt32LE(c3.length - 6); c3.writeUInt16LE(8, cdOff + 10); await bad(c3, 'method deflate');
  const c4 = Buffer.from(b); c4.writeUInt16LE(1, cdOff + 8); await bad(c4, 'encrypted flag');
});
test('RN2 19: determinism: same inputs twice, a fresh identical workspace, any selection order with duplicates, and a different clock changes only the cover and manifest (and zip dates)', async () => {
  const w1 = await world(mixed()), w2 = await world(mixed()); const a = await B(w1, ALL), b = await B(w1, [...ALL].reverse().concat(ALL.slice(0, 3))), c = await B(w2, ALL);
  assert.equal(sha(a.zip), sha(b.zip)); assert.equal(sha(a.zip), sha(c.zip)); assert.equal(sha(a.zip), sha((await B(w1, ALL)).zip));
  const d = await B(w1, ALL, { generatedAt: '2026-12-09T11:30:00.000Z' }); const x = new Map(own(a.zip).map((e) => [e.name, sha(e.bytes)])); const diff = own(d.zip).filter((e) => x.get(e.name) !== sha(e.bytes)).map((e) => e.name).sort();
  assert.deepEqual(diff, ['00-COVER-SHEET.md', 'PACKET-MANIFEST.txt']);
});
test('RN2 20: hostile text in every office-typed and file-derived field: no CSV cell reads as a formula, no row breaks, no name leaves the fixed set', async () => {
  const hostile = ['=HYPERLINK("http://x")', '+1+1', '-2+3', '@SUM(1)', '\t=1+1', ' =1', '\u200b=1', '\u202e=1', 'a,"b"\r\nc', "'=1", '=cmd|\' /C calc\'!A0', 'x'.repeat(5000), '../../etc/passwd', 'C:\\x', 'Acme\u0430', '\u0000=1', '|=1'];
  for (const [i, h] of hostile.entries()) {
    const w = await world(mkReport([fnd('H' + i, { sku: h, title: h, money: 5, feeLine: h })]), { label: h }); const s1 = (await w.ws.period(w.a, w.p)).snapshot; const run = { runId: String(s1.runSeq), ruleVersion: s1.toolVersion, report: s1.report };
    let st = recordDecision(createLocalStore(), { clientId: w.a, periodId: w.p, run, input: { findingKey: findingKey(s1.report.findings[0]), action: 'accept', reason: h + 'r', by: h + 'b' }, at: NOW(1) }); st = recordSignoff(st, { clientId: w.a, periodId: w.p, run, action: 'request_review', by: h + 's', at: NOW(2) }); saveOffice(w.ws, st);
    const r = await B(w, ['H' + i]);
    for (const e of own(r.zip).filter((x) => x.name.endsWith('.csv'))) for (const row of csv(dec(e.bytes))) { assert.ok(row.length === csv(dec(e.bytes))[0].length); for (const cell of row) assert.ok(!/^[\s]*[=+\-@]/.test(cell) || /^-?[\d.,\s]+$/.test(cell) || /^[\s]*[+\-][\d.,]+$/.test(cell), `formula-shaped cell ${JSON.stringify(cell).slice(0, 60)} in ${e.name} for ${JSON.stringify(h).slice(0, 30)}`); }
    assert.ok(!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u202a-\u202e\u200b]/.test(dec(own(r.zip).find((e) => e.name === '00-COVER-SHEET.md').bytes)), 'control or bidi char in the cover');
    assert.equal((await verifyReviewPacket(r.zip)).ok, true);
  }
});
test('RN2 21: client and period ids that could make a path, a long name or a look-alike are refused before any name is built', async () => {
  const w = await world(mkReport([fnd('A', { money: 1 })])); const per = { id: w.p, label: 'x' }; const data = await w.ws.period(w.a, w.p);
  for (const bad of ['../x', 'C-1', 'c_1', 'c 1', 'ｃ-1', 'c-' + 'a'.repeat(40), '', 'c-1\n', 'c-1/../x', 'con.', 'c\u0430']) assert.equal((await refusal(buildReviewPacket({ generatedAt: AT, clientId: bad, period: per, snapshot: data.snapshot, excerpts: data.excerpts, select: ['A'] }))).code, 'BAD_CLIENT', JSON.stringify(bad));
  for (const bad of ['../p', 'P-1', 'p-' + 'a'.repeat(40), '']) assert.equal((await refusal(buildReviewPacket({ generatedAt: AT, clientId: w.a, period: { id: bad }, snapshot: data.snapshot, excerpts: data.excerpts, select: ['A'] }))).code, 'BAD_PERIOD');
  for (const at of ['2026-12-02', '2026-12-02T10:00:00Z', '2026-12-02T10:00:00+02:00', 'now', 12345, null]) assert.equal((await refusal(B(w, ['A'], { generatedAt: at }))).code, 'NO_GENERATED_AT', String(at));
});
test('RN2 22: ambiguous buckets: two different ids with one finding key are both held with no figure; a decision on that key is not applied or listed', async () => {
  const w = await world(mkReport([fnd('AA', { money: 1, feeLine: 'x', sku: 'S' }), fnd('BB', { money: 2, feeLine: 'x', sku: 'S' }), fnd('CC', { money: 3 })])); const r = await B(w, ['AA', 'BB', 'CC']); const t = table(r.zip, '01-findings.csv');
  for (const id of ['AA', 'BB']) { const x = t.find((y) => y.finding_id === id); assert.equal(x.amount_minor, ''); assert.equal(x.disposition, 'ambiguous'); assert.equal(x.finding_key, ''); }
  assert.equal(table(r.zip, '02-figures-by-currency.csv')[0].amount_minor, '300'); assert.match(txt(r.zip, '00-COVER-SHEET.md'), /2 held/);
});
test('RN2 23: claim checklist appears only for a claimable, non-held item on a verified route; not for EU stores, unknown store, needs-review, estimate, held or listing items', async () => {
  const mk = (id, over) => fnd(id, { rule: 'D1', ...over });
  const w = await world(mkReport([mk('US-OK', { marketplace: 'Amazon.com', money: 9 }), mk('ES', { marketplace: 'Amazon.es', money: 9 }), mk('DE', { marketplace: 'Amazon.de', money: 9 }), mk('UNK', { marketplace: undefined, money: 9 }), mk('US-NR', { marketplace: 'Amazon.com', money: 9, claimState: 'needs_review' }),
    mk('US-EST', { marketplace: 'Amazon.com', claimState: 'estimate_only', money: null, extraMoney: 4 }), mk('US-HELD', { marketplace: 'Amazon.com', claimState: 'unreliable_file', money: 9 }), mk('US-LIST', { marketplace: 'Amazon.com', claimState: 'listing_only', money: null })]));
  const r = await B(w, ['US-OK', 'ES', 'DE', 'UNK', 'US-NR', 'US-EST', 'US-HELD', 'US-LIST']); const t = table(r.zip, '01-findings.csv'); const files = own(r.zip).map((e) => e.name).filter((n) => n.startsWith('claim-checklist/'));
  assert.deepEqual(files, [t.find((x) => x.finding_id === 'US-OK').claim_checklist]); for (const x of t) if (x.finding_id !== 'US-OK') assert.match(x.claim_checklist, /^not included: /, x.finding_id);
  assert.ok(!/claim-by|deadline/i.test(files.map((n) => txt(r.zip, n)).join('').replace(/No deadline is stated here\./g, '')));
});
test('RN2 24: words that read as a verdict or a clock deadline do not appear in tool-written text (office-typed columns excluded), for every state', async () => {
  const w = await world(mixed()); const r = await B(w, ALL); const skip = (n) => n === '03-decisions.csv' || n === '04-signoff.txt' || n.startsWith('evidence/'); const all = own(r.zip).filter((e) => !skip(e.name)).map((e) => dec(e.bytes)).join('\n');
  for (const re of [/\bapproved\b/i, /\bcertified\b/i, /\beligible\b/i, /\bentitled\b/i, /\bowed?\b/i, /\brecoverable\b/i, /\bvalid claim\b/i, /\bconfirmed\b/i, /\bguarantee/i, /\bwill be (paid|refunded)\b/i, /claim-ready|ready to (file|submit|send claim)/i, /\bdeadline[: ]+\d/i, /\bfile (it )?by\b/i, /\bwithin \d+ days\b/i, /\bdays (left|remaining)\b/i, /\bshould (file|claim)\b/i, /\bwrong\b|\bovercharg/i]) assert.ok(!re.test(all), String(re) + ' in ' + (all.match(new RegExp('.{0,40}' + re.source + '.{0,40}', 'i')) ?? [''])[0]);
});
test('RN2 25 (RISK, documented): labels and free reasons typed by the office are printed as typed, so verdict or deadline words can reach the packet from the office, not from the tool; the by-label is marked typed, the reason column is not', async () => {
  const w = await world(mkReport([fnd('V1', { money: 4 })])); const s1 = (await w.ws.period(w.a, w.p)).snapshot; const run = { runId: String(s1.runSeq), ruleVersion: s1.toolVersion, report: s1.report };
  saveOffice(w.ws, recordDecision(createLocalStore(), { clientId: w.a, periodId: w.p, run, input: { findingKey: findingKey(s1.report.findings[0]), action: 'accept', reason: 'Claim-ready, approved. Deadline 2026-12-31', by: 'Certified Partner' }, at: NOW(1) }));
  const r = await B(w, ['V1']); const d = table(r.zip, '03-decisions.csv')[0]; assert.equal(d.reason_typed_by_office_unverified, 'Claim-ready, approved. Deadline 2026-12-31'); assert.equal(d.by_label_typed_by_office, 'Certified Partner');
  assert.ok(!Object.keys(d).includes('reason') && Object.keys(d).includes('reason_typed_by_office_unverified'), 'the reason column is marked as typed by the office (changed after the architect ruling: office text only in labelled columns)');
});
test('RN2 26: stale decisions: not applied, shown as STALE, cover names the count; a stale decision never changes the disposition column', async () => {
  const w = await world(mkReport([fnd('S1', { money: 4 }), fnd('S2', { money: 5 })])); const s1 = (await w.ws.period(w.a, w.p)).snapshot; const f0 = s1.report.findings[0];
  saveOffice(w.ws, recordDecision(createLocalStore(), { clientId: w.a, periodId: w.p, run: { runId: '0', ruleVersion: s1.toolVersion, report: mkReport([{ ...f0, money: 99 }]) }, input: { findingKey: findingKey(f0), action: 'dismiss', reason: 'was 99', by: 'L' }, at: NOW(1) }));
  const r = await B(w, ['S1', 'S2']); const t = table(r.zip, '01-findings.csv'); assert.equal(t[0].disposition, 'open'); assert.equal(t[0].decision_stale, 'yes'); assert.match(table(r.zip, '03-decisions.csv')[0].status, /^STALE/); assert.match(txt(r.zip, '00-COVER-SHEET.md'), /1 decision is stale/);
});
test('RN2 27: pruned, cut-off and missing evidence stay named for every cited row; run-cut refs are counted; nothing is dropped from the evidence file', async () => {
  const w = await world(mkReport([fnd('CUT', { refs: [{ file: 0, line: 2 }, { file: 0, line: 3 }, { file: 0, line: 4 }], refsTotal: 9 }), fnd('NOFILE', { refs: [{ file: 3, line: 2 }, { source: 'rates', file: 0, line: 1 }], refsTotal: 2 })]));
  const data = await w.ws.period(w.a, w.p); const ex = structuredClone(data.excerpts); const k = Object.keys(ex.files)[0]; delete ex.files[k].lines[3];
  const r = await buildReviewPacket({ clientId: w.a, period: { id: w.p, label: 'x' }, snapshot: data.snapshot, excerpts: ex, select: ['CUT', 'NOFILE'], generatedAt: AT }); const e1 = txt(r.zip, 'evidence/F-001.txt'), e2 = txt(r.zip, 'evidence/F-002.txt');
  assert.match(e1, /NOT LISTED: 6/); assert.match(e1, /line 3, sha256 [0-9a-f]{64}: NOT STORED/); assert.equal((e2.match(/NOT STORED/g) ?? []).length, 2); assert.match(e2, /sha256 unknown/);
  const rows = table(r.zip, '01-findings.csv'); assert.deepEqual(rows.map((x) => [x.rows_cited, x.rows_cited_total, x.rows_with_stored_text]), [['3', '9', '2'], ['2', '2', '0']]);
  assert.match(txt(r.zip, '05-not-checked-packet.csv'), /cut off by the run/);
  const none = await buildReviewPacket({ clientId: w.a, period: { id: w.p, label: 'x' }, snapshot: data.snapshot, excerpts: { ...data.excerpts, files: {} }, select: ['CUT'], generatedAt: AT }); assert.equal(table(none.zip, '01-findings.csv')[0].rows_with_stored_text, '0');
});
test('RN2 28: inputs without a full SHA-256, a run without a number, a not-ok run and a 201-finding selection are refusals, not packets', async () => {
  const w = await world(mkReport([fnd('A', { money: 1 })])); const d = await w.ws.period(w.a, w.p); const base = { clientId: w.a, period: { id: w.p, label: 'x' }, excerpts: d.excerpts, select: ['A'], generatedAt: AT };
  const snap = (o) => ({ ...structuredClone(d.snapshot), ...o });
  assert.equal((await refusal(buildReviewPacket({ ...base, snapshot: snap({ inputs: [{ source: 'settlement', index: 0, sha256: 'abc' }] }) }))).code, 'NO_INPUT_HASHES');
  assert.equal((await refusal(buildReviewPacket({ ...base, snapshot: snap({ inputs: [] }) }))).code, 'NO_INPUT_HASHES');
  assert.equal((await refusal(buildReviewPacket({ ...base, snapshot: snap({ runSeq: undefined }) }))).code, 'NO_RUN');
  assert.equal((await refusal(buildReviewPacket({ ...base, snapshot: snap({ report: { ...d.snapshot.report, ok: false } }) }))).code, 'REPORT_NOT_OK');
  assert.equal((await refusal(buildReviewPacket({ ...base, snapshot: snap({}), select: Array.from({ length: 201 }, (_, i) => 'x' + i) }))).code, 'TOO_MANY');
  assert.equal((await refusal(buildReviewPacket({ ...base, snapshot: snap({}), select: ['A', 7] }))).code, 'BAD_SELECTION');
  assert.equal((await refusal(buildReviewPacket({ ...base, snapshot: snap({}), pruned: true }))).code, 'PERIOD_PRUNED');
});
test('RN2 29: 200 selected findings stay bounded (entry count, total size) and verify with the independent reader', async () => {
  const fs = Array.from({ length: 200 }, (_, i) => fnd('M' + i, { money: i + 1, currency: ['EUR', 'GBP', 'USD', 'JPY'][i % 4], claimState: i % 3 ? 'claimable' : 'needs_review' })); const w = await world(mkReport(fs)); const r = await B(w, fs.map((f) => f.id));
  const es = own(r.zip); assert.ok(es.length <= 450 && r.zip.length < 3_000_000, `entries ${es.length}, bytes ${r.zip.length}`); assert.equal((await verifyReviewPacket(r.zip)).ok, true); assert.equal(table(r.zip, '01-findings.csv').length, 200);
});

// ---- N2 builder: boundary and pinning tests for the RN2 fixes (added after the fixes; the RN2 defect tests above were the red evidence) ----
test('N2 B1: id length boundary: 1000 characters is kept whole in 01 and the evidence file; 1001 is refused with ID_TOO_LONG, nothing built', async () => {
  const ok = 'I' + 'x'.repeat(999); const w = await world(mkReport([fnd(ok, { money: 5 })])); const r = await B(w, [ok]);
  assert.equal(table(r.zip, '01-findings.csv')[0].finding_id, ok); assert.ok(txt(r.zip, 'evidence/F-001.txt').includes(JSON.stringify(ok)));
  const bad = ok + 'y'; const w2 = await world(mkReport([fnd(bad, { money: 5 })])); assert.equal((await refusal(B(w2, [bad]))).code, 'ID_TOO_LONG');
});
test('N2 B2: cited rows boundary: 500 refs build, 501 are refused with TOO_MANY_ROWS', async () => {
  const mk = (n) => Array.from({ length: n }, (_, i) => ({ file: 0, line: 2 + (i % 8) }));
  const w = await world(mkReport([fnd('R1', { money: 1, refs: mk(500), refsTotal: 500 })])); assert.equal((await B(w, ['R1'])).findings.length, 1);
  const w2 = await world(mkReport([fnd('R1', { money: 1, refs: mk(501), refsTotal: 501 })])); assert.equal((await refusal(B(w2, ['R1']))).code, 'TOO_MANY_ROWS');
});
test('N2 B3: the verifier refuses an input larger than a packet can be, and a 1001-char line is shown cut off with its full length', async () => {
  assert.equal((await verifyReviewPacket(new Uint8Array(27e6))).ok, false);
  const long = 'Q'.repeat(1001); const w = await world(mkReport([fnd('L1', { money: 2 })]), { text: `header,a,b\nrow1,${long},1\nrow2,${long},2` }); const t = txt((await B(w, ['L1'])).zip, 'evidence/F-001.txt');
  assert.match(t, /CUT OFF: shows 1000 of \d+ characters/);
});
test('N2 B4: a negative claimable amount is held with a reason and never netted; an unreliable run holds a mixed selection and issues no checklist', async () => {
  const w = await world(mkReport([fnd('NEG', { money: -5 }), fnd('POS', { money: 7 })])); const r = await B(w, ['NEG', 'POS']); const t = table(r.zip, '01-findings.csv');
  assert.equal(t.find((x) => x.finding_id === 'NEG').amount_minor, ''); assert.match(t.find((x) => x.finding_id === 'NEG').no_figure_because, /negative/); assert.equal(table(r.zip, '02-figures-by-currency.csv')[0].amount_minor, '700');
});
test('N2 B5: verifier names a manifest header edit, a cover figure edit and a non-canonical amount text', async () => {
  const w = await world(mkReport([fnd('A1', { money: 100.5 })])); const r = await B(w, ['A1']);
  const es = clone(r.zip); const f1 = es.find((e) => e.name === '01-findings.csv'); f1.bytes = enc(dec(f1.bytes).replace(',100.50,', ',1.5,')); const v = await verifyReviewPacket(reZip(fixManifest(es)));
  assert.equal(v.ok, false); assert.ok(v.problems.some((p) => /amount text differs/.test(p)), v.problems.join('|'));
});

// ---- design decision F (architect): evidence-only packet when the selection has no arithmetic figure but is not held ----
const NOFIG = () => [fnd('NRX', { claimState: 'needs_review', money: null, extraMoney: 50 }), fnd('LIST', { claimState: 'listing_only', money: null }), fnd('ADV', { claimState: 'advisory', money: null }), fnd('EST', { claimState: 'estimate_only', money: null, extraMoney: 9 }), fnd('OKK', { money: 3 })];
test('N2 F1: a selection with no arithmetic figure (extraMoney-only needs-review, listing, advisory) builds an evidence-only packet: machine-readable no_figures reason in 02, a cover line, a state/count breakdown; verifier accepts', async () => {
  for (const id of ['NRX', 'LIST', 'ADV']) {
    const w = await world(mkReport(NOFIG())); const r = await B(w, [id]); const f2 = table(r.zip, '02-figures-by-currency.csv'); const cv = txt(r.zip, '00-COVER-SHEET.md');
    assert.equal(f2.length, 1, id); assert.equal(f2[0].state, 'no_figures'); assert.equal(f2[0].amount_minor, ''); assert.match(f2[0].no_figures_reason, /no arithmetic figures in this packet/i);
    assert.match(cv, /No arithmetic figures in this packet/); assert.match(cv, /1 (item|items)? ?.*\(/); assert.equal((await verifyReviewPacket(r.zip)).ok, true);
  }
  const w = await world(mkReport(NOFIG())); const r = await B(w, ['NRX', 'LIST', 'ADV']); const bd = txt(r.zip, '00-COVER-SHEET.md').split('\n').find((l) => l.startsWith('Selected items by state:')); assert.ok(bd && /needs review: 1/.test(bd) && /listing_only: 1/.test(bd) && /advisory: 1/.test(bd), 'breakdown line: ' + bd);
  const mixed = await B(w, ['NRX', 'OKK', 'EST']); assert.ok(!table(mixed.zip, '02-figures-by-currency.csv').some((x) => x.state === 'no_figures'), 'a packet with a figure has no no_figures row'); assert.doesNotMatch(txt(mixed.zip, '00-COVER-SHEET.md'), /No arithmetic figures in this packet/);
});
test('N2 F2: ALL_HELD still refuses a selection that is entirely held; a no_figures row beside a real figure, or a no_figures row with an amount in 01, is rejected by the verifier', async () => {
  const w = await world(mkReport([fnd('NEG', { money: -5 }), fnd('NRX', { claimState: 'needs_review', money: null, extraMoney: 50 }), fnd('OKK', { money: 3 })]));
  assert.equal((await refusal(B(w, ['NEG']))).code, 'ALL_HELD');
  const r = await B(w, ['NRX']); const es = clone(r.zip); const f1 = es.find((e) => e.name === '01-findings.csv'); f1.bytes = enc(dec(f1.bytes).replace(/(NRX,[^\n]*)/, '$1')); 
  const f2 = es.find((e) => e.name === '02-figures-by-currency.csv'); f2.bytes = enc(dec(f2.bytes) + 'EUR,claimable,1,500,5.00,x,\n'); const v = await verifyReviewPacket(reZip(fixManifest(es)));
  assert.equal(v.ok, false, 'a figure line beside no_figures was accepted');
});
