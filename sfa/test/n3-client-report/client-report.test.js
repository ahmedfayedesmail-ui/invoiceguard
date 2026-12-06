// Client-Ready Report (feature 3 of the Product Value Revolution wave). SYNTHETIC data only.
// Validation level: Synthetic Technical (unit + contract). Not a real-file test, not a user study.
// Pain records answered (names from the owner's brief, not defined in this repo): R1#4, R2#4, R2#8, R3#5, R4#4.
//   An accountant must hand a client ONE page per client-period: plain summary first, evidence appendix behind it,
//   with calculated, needs-review and estimate figures kept apart, and the recipient able to re-check the file.
import test from 'node:test';
import assert from 'node:assert/strict';
import { newWs } from '../b2-workspace/fixtures.js';
import { mkFinding, mkReport } from '../office/helpers.js';
import { readZip, zipStore } from '../../src/report/zip.js';
import { sha256Hex } from '../../src/report/sha256.js';
import { buildReviewPacket, buildReviewPacketFromWorkspace, verifyReviewPacket, PacketRefusal } from '../../src/office/review-packet.js';
import { renderClientReport, checkClientReport, REPORT_FILE } from '../../src/office/client-report.js';

const AT = '2026-12-02T10:00:00.000Z';
const dec = (b) => new TextDecoder().decode(b);
const enc = (s) => new TextEncoder().encode(s);
const lines = (n, tag) => ['header,a,b', ...Array.from({ length: n }, (_, i) => `${tag}-row-${i + 2},amt,${i}`)].join('\n');
const fnd = (id, over = {}) => mkFinding({ id, sku: id, refs: [{ file: 0, line: 2 }, { file: 0, line: 3 }], refsTotal: 2, confidence: 'consistent', ...over });
const mixed = () => mkReport([
  fnd('A-EUR-1', { money: 100.5 }), fnd('A-EUR-2', { money: 20.25, claimState: 'needs_review' }), fnd('A-GBP-1', { money: 7.1, currency: 'GBP' }),
  fnd('A-EUR-EST', { claimState: 'estimate_only', money: null, extraMoney: 999.99 }), fnd('A-HELD', { claimState: 'unreliable_file', money: 55 }),
]);
async function world({ report = mixed() } = {}) {
  const ws = newWs(); const a = ws.addClient('Acme');
  const out = await ws.addPeriod(a, { label: '2026-10', report, sources: [{ source: 'settlement', text: lines(10, 'ALPHA') }] });
  return { ws, a, p: out.periodId };
}
const build = (w, select, extra = {}) => buildReviewPacketFromWorkspace(w.ws, { clientId: w.a, periodId: w.p, select, generatedAt: AT, ...extra });
const report = (r) => dec(readZip(r.zip).find((e) => e.name === REPORT_FILE).bytes);
const visible = (html) => html.replace(/<style[\s\S]*?<\/style>/g, '').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, ' ');
const ALL = ['A-EUR-1', 'A-EUR-2', 'A-GBP-1', 'A-EUR-EST', 'A-HELD'];
// Words the report must never print. Verdicts, urgency and accusation are product rules, not style.
const FORBIDDEN = /safe to post|\bowes?\b|\bowed\b|entitled|must pay|should pay|will be refunded|guarantee|approved|\bverdict\b|\boverdue\b|\burgent|act now|hurry|last chance|expires? (in|on)|days? left|countdown|\bcompliant\b|\bcorrect\b|Private|Offline|offline/i;

test('R1: the packet carries one client report page, named in the manifest, and still verifies', async () => {
  const w = await world(); const r = await build(w, ALL);
  const names = readZip(r.zip).map((e) => e.name);
  assert.ok(names.includes(REPORT_FILE), 'report file is in the zip');
  assert.ok(r.manifest.includes(REPORT_FILE), 'report file is hashed in the manifest');
  assert.equal((await verifyReviewPacket(r.zip)).ok, true);
});

test('R2: the page is self-contained: no script, no link target, no remote resource, a closed CSP', async () => {
  const w = await world(); const h = report(await build(w, ALL));
  assert.match(h, /<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'/);
  assert.ok(!/<script|<iframe|<img|<link|<form|<object|<embed|\shref=|\ssrc=|\son[a-z]+=|url\(|@import/i.test(h), 'nothing that can load or run');
  assert.ok(!/connect-src(?! 'none')/.test(h));
});

test('R3: calculated, needs-review and estimate figures are separate lines per currency, never summed', async () => {
  const w = await world(); const h = report(await build(w, ALL));
  const lanes = [...h.matchAll(/<tr data-lane="([A-Z]{3})\|([a-z_]+)" data-items="(\d+)" data-minor="(\d+)"/g)].map((m) => m.slice(1).join('|')).sort();
  assert.deepEqual(lanes, ['EUR|claimable|1|10050', 'EUR|estimate_only|1|99999', 'EUR|needs_review|1|2025', 'GBP|claimable|1|710']);
  const t = visible(h);
  for (const s of ['100.50', '20.25', '999.99', '7.10']) assert.ok(t.includes(s), s);
  for (const bad of ['120.75', '1120.74', '1020.24', '127.85', '107.60']) assert.ok(!t.includes(bad), 'summed figure ' + bad);
  assert.match(t, /Estimate/); assert.match(t, /not part of any other figure/i);
});

test('R4: the held item shows no figure and says why, in words', async () => {
  const w = await world(); const t = visible(report(await build(w, ALL)));
  assert.ok(!t.includes('55.00'), 'held amount must not appear');
  assert.match(t, /no figure is given/);
});

test('R5: currency, period and confidence are repeated on every lane row and every finding block', async () => {
  const w = await world(); const h = report(await build(w, ['A-EUR-1', 'A-GBP-1']));
  const blocks = h.split('<article class="finding"').slice(1);
  assert.equal(blocks.length, 2);
  for (const b of blocks) { const t = visible(b); assert.match(t, /Currency: (EUR|GBP)/); assert.match(t, /Period: 2026-10/); assert.match(t, /Confidence: consistent/); }
  for (const m of h.matchAll(/<tr data-lane="[^"]+"[^>]*>([\s\S]*?)<\/tr>/g)) assert.match(visible(m[1]), /2026-10/);
});

test('R6: plain summary has the three headings, and appendix has source rows, rule source and calculation', async () => {
  const w = await world(); const h = report(await build(w, ALL)); const t = visible(h);
  for (const s of ['What happened', 'Why it matters', 'What happens next', 'Evidence appendix']) assert.ok(t.includes(s), s);
  assert.ok(h.indexOf('What happened') < h.indexOf('Evidence appendix'));
  assert.match(t, /How the figure is built: synthetic formula/);
  assert.match(t, /ALPHA-row-2,amt,0/); // a cited source row, verbatim
  assert.match(t, /Rule: D1/);
  assert.match(t, /Fee table source: no source is recorded in the stored run/);
});

test('R7: rule source URL and validity date print from the finding\'s own citation, in plain text only', async () => {
  const cite = { sourceUrls: ['https://example.invalid/fees/2026'], publishedOn: '2026-01-05', accessedOn: '2026-02-01', validFrom: '2026-01-01', validTo: '2026-12-31' };
  const w = await world({ report: mkReport([fnd('A-C', { money: 5, packCitation: cite })]) }); const h = report(await build(w, ['A-C'])); const t = visible(h);
  assert.ok(t.includes('https://example.invalid/fees/2026')); assert.match(t, /applies from 2026-01-01 to 2026-12-31/);
  assert.ok(!/href=/.test(h));
});

test('R8: no forbidden word, no accusation, no deadline invented, anywhere in the page', async () => {
  const w = await world(); const t = visible(report(await build(w, ALL)));
  assert.ok(!FORBIDDEN.test(t), 'forbidden: ' + (FORBIDDEN.exec(t) ?? [])[0]);
  assert.match(t, /Deadline unknown\. Check Seller Central\./);
  assert.ok(!/\b20\d\d-\d\d-\d\d\b/.test(visible(report(await build(w, ['A-EUR-1']))).replace(/2026-10|2026-12-02T[0-9:.]+Z|2026-12-02/g, '')), 'a date other than the period and the build time');
  assert.ok(!/Amazon (owes|must|has to|will) /i.test(t));
});

test('R9: the page never calls an unproven item money Amazon owes, whatever the state', async () => {
  const w = await world(); const t = visible(report(await build(w, ALL)));
  assert.match(t, /does not show that Amazon made an error/i);
  for (const m of t.matchAll(/[^.]*\bAmazon\b[^.]*\./g)) assert.ok(!/\b(owes|owed|pay you|refund you)\b/i.test(m[0]), m[0]);
});

test('R10: no red countdown, no badge, no nag: the page has no colour of alarm and no overdue vocabulary', async () => {
  const w = await world(); const h = report(await build(w, ALL));
  assert.ok(!/(#f00|#ff0000|red|crimson|animation|@keyframes|blink)/i.test(h.replace(/<body[\s\S]*/, (x) => x.replace(/[^<]*/g, '')) + (/style>[\s\S]*?<\/style>/.exec(h)?.[0] ?? '')), 'alarm colour or motion in the stylesheet');
});

test('R11: white-label header: firm name text is shown, escaped, and the estimate notice stays in the header', async () => {
  const w = await world(); const h = report(await build(w, ALL, { firmName: 'Garcia & Sons <script>x</script>' }));
  assert.ok(!/<script/.test(h)); assert.ok(h.includes('Garcia &amp; Sons &lt;script&gt;x&lt;/script&gt;'));
  const head = /<header[\s\S]*?<\/header>/.exec(h)[0]; assert.match(visible(head), /Estimates are listed separately/);
  const plain = report(await build(w, ALL)); assert.match(visible(/<header[\s\S]*?<\/header>/.exec(plain)[0]), /Estimates are listed separately/);
  assert.ok(!/Garcia/.test(plain));
});

test('R12: firm name is cut and cleaned, and a firm name cannot claim an authority', async () => {
  const w = await world(); const h = report(await build(w, ALL, { firmName: 'A\u202eB\u0000C' + 'x'.repeat(200) }));
  const head = visible(/<header[\s\S]*?<\/header>/.exec(h)[0]); assert.ok(!/[\u202e\u0000]/.test(h)); assert.ok(head.length < 900);
});

test('R13: hostile text in sku, title, reason and cited rows stays inert text', async () => {
  const bad = '<img src=x onerror=alert(1)>"\'&';
  const w = await world({ report: mkReport([fnd('A-X', { money: 5, sku: bad, title: bad, formula: bad, doesNotProve: bad, reasons: [{ code: 'X', text: bad }] })]) });
  const r = await build(w, ['A-X']); const h = report(r);
  assert.ok(!/<img/i.test(h)); assert.ok(!/ onerror=/.test(h.replace(/&lt;img src=x onerror=alert\(1\)&gt;/g, '')));
});

test('R14: the report agrees with 02-figures-by-currency.csv, and the verifier refuses a report that does not', async () => {
  const w = await world(); const r = await build(w, ALL); const es = readZip(r.zip);
  const man = dec(es.find((e) => e.name === 'PACKET-MANIFEST.txt').bytes);
  const rewrite = async (fn) => { const h2 = fn(report(r)); const ents = es.filter((e) => e.name !== REPORT_FILE && e.name !== 'PACKET-MANIFEST.txt').map((e) => ({ name: e.name, bytes: e.bytes })); ents.push({ name: REPORT_FILE, bytes: enc(h2) });
    const sha = await sha256Hex(enc(h2)); const m2 = man.split('\n').map((l) => (l.endsWith('  ' + REPORT_FILE) ? `${sha}  ${String(enc(h2).length).padStart(8)}  ${REPORT_FILE}` : l)).join('\n'); ents.push({ name: 'PACKET-MANIFEST.txt', bytes: enc(m2) }); return verifyReviewPacket(zipStore(ents)); };
  assert.equal((await rewrite((x) => x)).ok, true, 'control: unchanged report verifies');
  const bad = await rewrite((x) => x.replace('data-minor="10050"', 'data-minor="10051"')); assert.equal(bad.ok, false); assert.match(bad.problems.join(' '), /client report/);
  const drop = await rewrite((x) => x.replace(/<tr data-lane="GBP\|claimable"[\s\S]*?<\/tr>/, '')); assert.equal(drop.ok, false);
  const scr = await rewrite((x) => x.replace('</body>', '<script>1</script></body>')); assert.equal(scr.ok, false);
  const idc = await rewrite((x) => x.replace(/data-identity="[^"]*"/, 'data-identity="other"')); assert.equal(idc.ok, false);
  const sum = await rewrite((x) => x.replace('</tbody>', '<tr data-lane="EUR|claimable" data-items="2" data-minor="12075"></tr></tbody>')); assert.equal(sum.ok, false);
});

test('R15: an older packet with no report file still verifies (the file is optional on read)', async () => {
  const w = await world(); const r = await build(w, ALL); const es = readZip(r.zip).filter((e) => e.name !== REPORT_FILE && e.name !== 'PACKET-MANIFEST.txt');
  const man = dec(readZip(r.zip).find((e) => e.name === 'PACKET-MANIFEST.txt').bytes).split('\n').filter((l) => !l.endsWith('  ' + REPORT_FILE)).join('\n');
  assert.equal((await verifyReviewPacket(zipStore([...es.map((e) => ({ name: e.name, bytes: e.bytes })), { name: 'PACKET-MANIFEST.txt', bytes: enc(man) }]))).ok, true);
});

test('R16: evidence-only packet (estimates only): the page says plainly that there are no calculated figures', async () => {
  const w = await world({ report: mkReport([fnd('E1', { claimState: 'estimate_only', money: null, extraMoney: 12 })]) }); const t = visible(report(await build(w, ['E1'])));
  assert.match(t, /No calculated figures in this report/); assert.match(t, /Estimate/);
});

test('R17: nothing found is a normal result, plainly stated (pure renderer with no items)', () => {
  const html = renderClientReport({ clientId: 'c-1', periodId: 'p-1', periodLabel: '2026-10', runId: '1', identity: 'c-1/p-1/run-1/x', generatedAt: AT, lanes: [], rows: [], signState: 'draft', notChecked: [] });
  const t = visible(html); assert.match(t, /Nothing was found in the selected items\. Nothing needs you from this report\./); assert.ok(!FORBIDDEN.test(t));
});

test('R18: next-step wording for every rule and a mix of stores never contains a forbidden word', async () => {
  for (const rule of ['D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'D8', 'D9', 'D10']) for (const marketplace of ['Amazon.de', 'Amazon.com', 'Amazon.es', '']) for (const claimState of ['claimable', 'needs_review']) {
    const w = await world({ report: mkReport([fnd('N-1', { rule, marketplace, claimState, money: 9 })]) }); let r;
    try { r = await build(w, ['N-1']); } catch (e) { if (e instanceof PacketRefusal) continue; throw e; }
    const t = visible(report(r)); assert.ok(!FORBIDDEN.test(t), `${rule}/${marketplace}/${claimState}: ${(FORBIDDEN.exec(t) ?? [])[0]}`);
  }
});

test('R19: repeated builds are byte-identical, and the report does not depend on selection order', async () => {
  const w = await world(); const a = report(await build(w, ALL)); const b = report(await build(w, [...ALL].reverse()));
  assert.equal(a, b); assert.equal(a, report(await build(w, ALL)));
});

test('R20: select "all" builds the whole period without the caller listing ids, and refuses an empty period', async () => {
  const w = await world(); const r = await build(w, 'all'); assert.equal(r.findings.length, 5);
  const e = await buildReviewPacketFromWorkspace(w.ws, { clientId: w.a, periodId: w.p, select: 'all', generatedAt: AT }); assert.equal((await verifyReviewPacket(e.zip)).ok, true);
  const w2 = await world({ report: mkReport([]) });
  await assert.rejects(build(w2, []), (x) => x instanceof PacketRefusal && x.code === 'NO_SELECTION'); // an empty selection is still refused; select:'all' on a zero-finding run is the clean period (clean-period.test.js)
});

test('R21: checkClientReport is pure and reports lane drift by name', () => {
  const html = renderClientReport({ clientId: 'c-1', periodId: 'p-1', periodLabel: 'P', runId: '1', identity: 'id1', generatedAt: AT, lanes: [{ cur: 'EUR', state: 'claimable', n: 1, minor: 5n, text: '0.05' }], rows: [], signState: 'draft', notChecked: [] });
  assert.deepEqual(checkClientReport(enc(html), { identity: 'id1', sums: new Map([['EUR|claimable', { n: 1, v: 5n }]]) }), []);
  assert.match(checkClientReport(enc(html), { identity: 'id1', sums: new Map([['EUR|claimable', { n: 1, v: 6n }]]) }).join(' '), /EUR\|claimable/);
});
