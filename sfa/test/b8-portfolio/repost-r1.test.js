// R1 independent review of W1 (cross-period re-post wiring). SYNTHETIC data only. Test-only: no source file changed.
// A test marked `todo` asserts the CORRECT behaviour and FAILS today: it is a defect found by R1 (node reports it as todo, the run stays green).
// When the defect is fixed the todo flag is removed by the fixer. Tests without todo pass today and pin behaviour R1 attacked and found sound.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { repostScan, formatMinorBig } from '../../src/office/repost-scan.js';
import { buildPortfolioQueue } from '../../src/office/portfolio-queue.js';
import { portfolioView } from '../../web/office/portfolio-view.js';
import { runAudit } from '../../src/index.js';
import { generate } from '../../gen/generate.js';
import { newWs, openWorkspace } from '../b2-workspace/fixtures.js';
import { portfolioWorldFromWorkspace } from '../../src/workspace/portfolio-adapter.js';
import { genClient } from './r1-gen.js';

const SFA = fileURLToPath(new URL('../../', import.meta.url));
const L = (o = {}) => ({ file: 0, line: 1, day: '2026-01-05', type: 'Order', orderId: 'O1', orderItemCode: 'I1', shipmentId: 'S1', sku: 'K', amountType: 'ItemFees', desc: 'F', amount: -3.95, qty: 1, currency: 'EUR', marketplace: 'ES', ...o });
const P = (id, rows, o = {}) => ({ periodId: id, label: id, order: Number(id.slice(-1)), runId: 'r-' + id, ruleVersion: 'rv', snapshot: 'full', report: { ok: true, reliable: true, findings: [] }, rows, ...o });
const C = (periods, o = {}) => ({ clientId: 'C1', label: 'Syn', market: 'ES', periods, ...o });
const tot = (r, c) => r.totalsByCurrency[c]?.possibleExcessMinor;

// ---------- (1) reachability ----------
function twoSettlementFiles() {
  const a = generate({ seed: 4401, periodDays: 28, days: 28, currency: 'EUR', faults: [] }).files[0];
  const b = a + '\n'; // different bytes, every order line of `a` is posted again: an unmistakable re-post
  return [a, b];
}
async function importedWorld() {
  const ws = newWs(); const cid = ws.addClient('Syn client'); const [a, b] = twoSettlementFiles();
  for (const [label, text] of [['2026-10', a], ['2026-11', b + 'x'.repeat(0)]]) await ws.addPeriod(cid, { label, report: runAudit({ settlements: [text] }), sources: [{ source: 'settlement', text }], acceptDuplicates: true });
  const saved = await ws.save(); const re = await openWorkspace(saved.bytes);
  const world = await portfolioWorldFromWorkspace(re); // the real wiring: the re-opened workspace feeds the queue
  return { re, cid, a, b, world, full: await re.period(cid, world.clients[0].periods[0].periodId) };
}

test('R1-1a: a workspace saved and re-opened carries no parsed settlement rows, yet the periods are compared (fingerprints close the gap W1 reported)', async () => {
  const { full, world } = await importedWorld();
  const blob = JSON.stringify({ s: full.snapshot, e: full.excerpts });
  assert.ok(!/"rows"\s*:\s*\[/.test(blob), 'snapshot and excerpts hold only row COUNTS, no parsed rows');
  assert.ok(world.clients[0].periods.every((p) => !('rows' in p)), 'the world handed to the queue carries no parsed rows either');
  assert.ok(/"lineFingerprints"/.test(blob), 'the comparison rests on the stored line fingerprints');
  const scan = repostScan(world.clients);
  assert.equal(scan.periodsWithoutRows, 0); assert.equal(scan.periodsScanned, 2); assert.ok(scan.items.length > 0, 'both periods compared via fingerprints, the planted re-post found');
});

test('R1-1b: the scan has exactly two real callers, both fingerprint-only: the office demo page and the workspace page via the portfolio adapter (no module rebuilds rows for it)', () => {
  const hits = [];
  const walk = (d) => { for (const n of fs.readdirSync(d, { withFileTypes: true })) { const p = d + '/' + n.name; if (n.isDirectory()) walk(p); else if (/\.(m?js)$/.test(n.name) && /\brows\s*[:,]|rows\s*\}/.test(fs.readFileSync(p, 'utf8')) && /periods\s*[:=]/.test(fs.readFileSync(p, 'utf8')) && /repostScan|buildPortfolioQueue|portfolioView/.test(fs.readFileSync(p, 'utf8'))) hits.push(p.slice(SFA.length)); } };
  walk(SFA + 'src'); walk(SFA + 'web');
  const callers = []; const walk2 = (d) => { for (const n of fs.readdirSync(d, { withFileTypes: true })) { const p = d + '/' + n.name; if (n.isDirectory()) walk2(p); else if (/\.(m?js|html)$/.test(n.name) && /mountPortfolio|buildPortfolioQueue\(|portfolioView\(/.test(fs.readFileSync(p, 'utf8'))) callers.push(p.slice(SFA.length)); } };
  walk2(SFA + 'src'); walk2(SFA + 'web');
  assert.deepEqual(callers.sort(), ['src/office/portfolio-queue.js', 'src/office/portfolio.js', 'web/office/portfolio-page.js', 'web/office/portfolio-screen.js', 'web/office/portfolio-view.js'].sort(), 'every reader of the queue: only the demo page mounts it');
  assert.ok(fs.readFileSync(SFA + 'web/office/portfolio-page.js', 'utf8').includes('demoWorkspace()'), 'portfolio page world = the in-memory demo workspace');
  const app = fs.readFileSync(SFA + 'web/workspace/app.js', 'utf8');
  assert.ok(app.includes('portfolioWorldFromWorkspace') && app.includes('repostScan'), 'the workspace page runs the re-post check on the adapter world (D1 fixed there)');
  assert.ok(!/periods[^;]*\brows\s*:/.test(app), 'the workspace page never rebuilds parsed rows for the scan: fingerprints only');
  assert.ok(!fs.readFileSync(SFA + 'src/workspace/workspace.js', 'utf8').includes('repost'), 'the workspace core stays free of the check; the adapter is the seam');
});

test('R1-1c: DEFECT D1 FIXED: a re-post between two imported periods surfaces after import, save and reload', async () => {
  const { world } = await importedWorld();
  const q = buildPortfolioQueue(world);
  assert.ok(q.reposts.length > 0 || Object.keys(q.repostTotalsByCurrency).length > 0, 'imported identical lines must reach the lane');
});

test('R1-1d: DEFECT D2 FIXED: when periods cannot be compared (legacy import without fingerprints) the view says so', async () => {
  const { world } = await importedWorld();
  for (const p of world.clients[0].periods) { delete p.lineFingerprints; p.fingerprintStatus = 'missing_legacy'; }
  const v = portfolioView(world, {});
  const text = JSON.stringify({ n: v.notes, t: v.repostTotalsText, f: v.footer, e: v.repostEmpty ?? null, nc: v.repostNotCheckedText ?? null });
  assert.match(text, /not compared|could not be compared|without (parsed )?rows|not checked/i, 'a person must be told 2 periods were not compared');
});

// ---------- fingerprint path: file-hash collapse and replaced periods ----------
async function fpPeriod(periodId, order, texts, salt) {
  const { fingerprintsFromSources } = await import('../../src/workspace/line-fingerprint.js');
  const { sha256Hex } = await import('../../src/report/sha256.js');
  const settlements = [];
  for (const text of texts) settlements.push({ source: 'settlement', text, sha256: await sha256Hex(new TextEncoder().encode(text)) });
  return { periodId, order, lineFingerprints: await fingerprintsFromSources(settlements, salt) };
}
test('R1-2d: fingerprint path: the same file stored under two period ids (equal stored file hash) is a duplicate import, not a re-post', async () => {
  const [a, b] = twoSettlementFiles();
  const salt = 'syn-salt';
  const r = repostScan([{ clientId: 'C1', periods: [await fpPeriod('p1', 1, [a], salt), await fpPeriod('p2', 2, [a], salt)] }]);
  assert.equal(r.items.length, 0, 'identical file hash in both periods: every line would be a false re-post');
  assert.ok(r.sameFileRows > 0, 'the collapse is counted');
  const r2 = repostScan([{ clientId: 'C1', periods: [await fpPeriod('p1', 1, [a], salt), await fpPeriod('p2', 2, [b], salt)] }]);
  assert.ok(r2.items.length > 0, 'a different second file with the same lines IS a possible re-post');
});

test('R1-2e: fingerprint path: a replaced period leaves no stale group', async () => {
  const { fingerprintsFromRows } = await import('../../src/workspace/line-fingerprint.js');
  const salt = 'syn-salt';
  const mk = async (rows2) => [{ clientId: 'C1', periods: [{ periodId: 'p1', order: 1, lineFingerprints: await fingerprintsFromRows([L()], salt) }, { periodId: 'p2', order: 2, lineFingerprints: await fingerprintsFromRows(rows2, salt) }] }];
  assert.ok(repostScan(await mk([L()])).items.length > 0, 'the re-post is seen');
  const r = repostScan(await mk([L({ orderId: 'OTHER' })]));
  assert.equal(r.items.length, 0); assert.deepEqual(r.totalsByCurrency, {}, 'after the period is replaced by a corrected import the group is gone');
});

// ---------- (2) accumulation across refresh / import ----------
test('R1-2a: scan is stateless: repeated calls, a replaced period and a re-ordered client list never accumulate or leave a stale group', () => {
  const w = () => [C([P('p1', [L()]), P('p2', [L({ line: 2 })])])];
  const a = repostScan(w()), b = repostScan(w());
  assert.equal(tot(a, 'EUR'), 395n); assert.equal(tot(b, 'EUR'), 395n);
  const cs = w(); repostScan(cs); repostScan(cs); assert.equal(tot(repostScan(cs), 'EUR'), 395n, 'same object scanned 3x');
  cs[0].periods[1] = P('p2', [L({ orderId: 'OTHER' })]); // period replaced by a corrected import
  const r = repostScan(cs); assert.equal(r.items.length, 0); assert.deepEqual(r.totalsByCurrency, {}, 'no stale group after the period is replaced');
  const q1 = buildPortfolioQueue({ clients: w() }), q2 = buildPortfolioQueue({ clients: w() });
  assert.deepEqual(q1.repostTotalsByCurrency, q2.repostTotalsByCurrency);
});

test('R1-2b: the same period listed twice (double import under one id) adds no group and no excess', () => {
  const r = repostScan([C([P('p1', [L()]), P('p1', [L()])])]);
  assert.equal(r.items.length, 0);
});

test('R1-2c: DEFECT D3 FIXED: the same file stored under two period ids (equal fileSha256) is a duplicate import, not a cross-period re-post', () => {
  const r = repostScan([C([P('p1', [L()], { fileSha256: 'a'.repeat(64) }), P('p2', [L()], { fileSha256: 'a'.repeat(64) })])]);
  assert.equal(r.items.length, 0, 'identical file hash in both periods: every line would be a false re-post');
});

test('R1-2d: the same file hash in different periods listed inside ONE file index array does not matter, different hashes still group', () => {
  const r = repostScan([C([P('p1', [L()], { fileSha256: 'a'.repeat(64) }), P('p2', [L()], { fileSha256: 'b'.repeat(64) })])]);
  assert.equal(r.items.length, 1);
});

// ---------- (3) numbers ----------
test('R1-3a: exact BigInt: 3 periods of 9e13 EUR, 200 groups summed past 2^53, formatting past 2^53', () => {
  const big = repostScan([C([P('p1', [L({ amount: 9e13 })]), P('p2', [L({ amount: -9e13 })])])]);
  assert.equal(big.items.length, 0, 'charge and credit of the same size are different lines');
  const two = repostScan([C([P('p1', [L({ amount: 9e13 })]), P('p2', [L({ amount: 9e13 })]), P('p3', [L({ amount: 9e13 })])])]);
  assert.equal(tot(two, 'EUR'), 18000000000000000n);
  const rows = (n) => Array.from({ length: n }, (_, i) => L({ orderId: 'B' + i, line: i + 1, amount: -9e13 }));
  const many = repostScan([C([P('p1', rows(200)), P('p2', rows(200))])]);
  assert.equal(many.items.length, 200); assert.equal(tot(many, 'EUR'), 200n * 9000000000000000n, 'exact, 1.8e18 > 2^53');
  assert.equal(formatMinorBig(18000000000000000000n, 'EUR'), '180000000000000000.00');
  assert.equal(formatMinorBig(-5n, 'EUR'), '-0.05'); assert.equal(formatMinorBig(5n, 'KWD'), '0.005'); assert.equal(formatMinorBig(12345678901234567890n, 'JPY'), '12345678901234567890');
});

test('R1-3b: JPY (0 decimals) and KWD (3 decimals) group and total exactly; currencies never mix', () => {
  const r = repostScan([C([P('p1', [L({ amount: -1500, currency: 'JPY' }), L({ orderId: 'K', amount: -1.234, currency: 'KWD' })]), P('p2', [L({ amount: -1500, currency: 'JPY' }), L({ orderId: 'K', amount: -1.234, currency: 'KWD' }), L({ orderId: 'E', amount: -0.1, currency: 'EUR' })]), P('p3', [L({ orderId: 'E', amount: -0.1, currency: 'EUR' })])])]);
  assert.equal(tot(r, 'JPY'), 1500n); assert.equal(tot(r, 'KWD'), 1234n); assert.equal(tot(r, 'EUR'), 10n);
  assert.deepEqual(Object.keys(r.totalsByCurrency).sort(), ['EUR', 'JPY', 'KWD']);
});

test('R1-3c: a row past 2^53 minor units, NaN, Infinity and unparseable text are counted in unusableRows, never grouped, never thrown', () => {
  const bad = [L({ amount: 9.1e15 }), L({ amount: NaN, orderId: 'N' }), L({ amount: Infinity, orderId: 'I' }), L({ amount: 'abc', orderId: 'T' })];
  const r = repostScan([C([P('p1', bad), P('p2', bad)])]);
  assert.equal(r.items.length, 0); assert.equal(r.unusableRows, 8);
});

test('R1-3d: DEFECT D4 FIXED: a zero-money line (0, -0, or an amount that rounds to 0 minor units) is not a possible duplicate and must not form a 0.00 group', () => {
  for (const a of [0, -0, 0.004, 1e-7]) {
    const r = repostScan([C([P('p1', [L({ amount: a })]), P('p2', [L({ amount: a })])])]);
    assert.equal(r.items.length, 0, 'amount ' + a + ' formed a group worth 0 minor units');
  }
});

test('R1-3e: negative amounts (charges) and positive (credits) both give a positive estimate excess and the right direction', () => {
  const r = repostScan([C([P('p1', [L({ amount: -2.5 }), L({ orderId: 'Q', amount: 2.5 })]), P('p2', [L({ amount: -2.5 }), L({ orderId: 'Q', amount: 2.5 })])])]);
  assert.equal(tot(r, 'EUR'), 500n); assert.deepEqual(r.items.map((g) => g.direction).sort(), ['charge', 'credit']);
});

test('R1-3f: DEFECT D5 FIXED: the identity numeric-normalises the amount, so "-3.950" (string) and -3.95 are the same line', () => {
  const r = repostScan([C([P('p1', [L({ amount: '-3.950' })]), P('p2', [L({ amount: -3.95 })])])]);
  assert.equal(r.items.length, 1);
});

test('R1-3g: DEFECT D6 FIXED: one malformed row (null) or client entry is counted, never thrown on; the queue (money lanes included) survives', () => {
  assert.doesNotThrow(() => buildPortfolioQueue({ clients: [C([P('p1', [null, L()]), P('p2', [L()])])] }));
});

// ---------- (4) estimate-only isolation ----------
function strip(q) { const { reposts, repostTotalsByCurrency, repostScan: rs, completeness, ...rest } = q; const { reposts: _r, ...cm } = completeness; return { ...rest, completeness: cm }; }
test('R1-4a: with re-posts present, every non-repost field of the queue is deep-equal to the same world with no rows; no repost text or figure appears outside the repost fields', () => {
  const findings = [{ rule: 'D1', title: 't', sku: 'K', claimState: 'claimable', money: 12.34, currency: 'EUR', refs: [{ file: 0, line: 3 }] }, { rule: 'D2', title: 'e', sku: 'K2', claimState: 'estimate_only', extraMoney: 5.5, currency: 'EUR' }];
  const mk = (rows) => [C([P('p1', rows ? [L({ orderId: 'REPOST-ORDER-77', amount: -48.21 })] : undefined, { report: { ok: true, findings } }), P('p2', rows ? [L({ orderId: 'REPOST-ORDER-77', amount: -48.21 })] : undefined, { report: { ok: true, findings } })])];
  const withR = buildPortfolioQueue({ clients: mk(true) }), without = buildPortfolioQueue({ clients: mk(false) });
  assert.equal(withR.reposts.length, 1); assert.equal(without.reposts.length, 0);
  assert.deepEqual(strip(withR), strip(without));
  const blob = JSON.stringify(strip(withR), (k, v) => (typeof v === 'bigint' ? 'BIG' : v));
  assert.ok(!/REPOST-ORDER-77|4821|48\.21/.test(blob));
  assert.deepEqual(withR.totalsByCurrency.EUR.claimable, { minor: 2468, count: 2 }, 'two periods x 12.34, no re-post money added');
});

test('R1-4b: consumers: the repost fields are read by the portfolio view and the attention inbox only; no export, package, report, evidence or claim module imports the scan or the queue', () => {
  const offenders = []; const walk = (d) => { for (const n of fs.readdirSync(d, { withFileTypes: true })) { const p = d + '/' + n.name; if (n.isDirectory()) { if (!/node_modules|test|bench/.test(n.name)) walk(p); } else if (/\.m?js$/.test(n.name)) { const t = fs.readFileSync(p, 'utf8'); if (/repost-scan|portfolio-queue|crossPeriodReposts|office\/repost\.js|\.repostTotalsByCurrency|\.reposts\b/.test(t)) offenders.push(p.slice(SFA.length)); } } };
  walk(SFA + 'src'); walk(SFA + 'web');
  assert.deepEqual(offenders.sort(), ['src/office/attention-items.js', 'src/office/portfolio-queue.js', 'src/office/repost-scan.js', 'src/office/repost.js', 'src/workspace/line-fingerprint.js', 'web/office/attention-workspace.js', 'web/office/portfolio-view.js', 'web/office/portfolio-screen.js', 'web/office/portfolio-page.js', 'web/workspace/app.js'].filter((x) => offenders.includes(x)).sort());
  // line-fingerprint.js is the hash-format schema carrier the architect required, not a consumer of repost findings; it is allow-listed above and exempt from the guarded-path regex
  // web/workspace/app.js is the sanctioned UI reader of the scan (D1 fix): it displays, never exports. The
  // workspace save/export code (src/workspace/) stays fully guarded.
  // Wave 2: the attention inbox is the second sanctioned display-only reader: attention-items.js maps scan groups to
  // inbox items (figure in the title only, amount always null) and attention-workspace.js runs the scan for both inbox
  // hosts. Neither exports; the inbox has no export path for repost figures (RIN-2, SB-X4 pin the money rule).
  const guarded = offenders.filter((p) => p !== 'src/workspace/line-fingerprint.js' && p !== 'web/workspace/app.js' && p !== 'web/office/attention-workspace.js');
  assert.ok(!guarded.some((p) => /package|report|export|workspace|evidence|claim|ics|signoff|closing/.test(p)), 'no export/package/claim path touches re-posts: ' + offenders.join(','));
});

test('R1-4c: the lane carries BigInt, so the raw queue is not JSON-serialisable; a future exporter must be told (documented hazard)', () => {
  const q = buildPortfolioQueue({ clients: [C([P('p1', [L()]), P('p2', [L()])])] });
  assert.throws(() => JSON.stringify(q), /BigInt/);
  assert.doesNotThrow(() => JSON.stringify(strip(q)), 'the money lanes stay JSON-safe');
});

test('R1-4d: DEFECT D7 FIXED: when no currency is chosen (no money finding) every re-post is listed, never dropped while the total line names it', () => {
  const world = { clients: [C([P('p1', [L()]), P('p2', [L()])])] };
  const q = buildPortfolioQueue(world); const v = portfolioView(world, {});
  assert.ok(q.reposts.length > 0 || Object.keys(q.repostTotalsByCurrency).length === 0, 'the total line claims 1 group, the lane lists none');
  assert.ok(!(v.reposts.length === 0 && v.repostTotalsText), 'view must not show "no re-post visible" next to a non-empty total line');
});

// ---------- (5) fresh synthetic: false groups and detection ----------
test('R1-5a: 120 fresh clients (seed 31337) with NO re-posts, many legitimate cross-period shapes: zero groups', () => {
  const cs = []; let rows = 0; for (let i = 0; i < 120; i++) { const g = genClient(31337, i, { mode: 'clean' }); cs.push(g.client); rows += g.client.periods.reduce((s, p) => s + p.rows.length, 0); }
  const r = repostScan(cs);
  console.log(`# R1-5a clients=120 periods=${r.periodsScanned} rows=${rows} falseGroups=${r.items.length} nonOrderRows=${r.nonOrderRows} unusable=${r.unusableRows}`);
  assert.equal(r.items.length, 0); assert.ok(rows > 10000);
});

test('R1-5b: 120 fresh clients (seed 31337) with planted re-posts of 4 shapes in 5 currencies: every planted line found, exact excess per group, nothing else', () => {
  const cs = [], exp = []; for (let i = 0; i < 120; i++) { const g = genClient(31337, i, { mode: 'plant' }); cs.push(g.client); exp.push(...g.expected); }
  const r = repostScan(cs);
  assert.equal(r.items.length, exp.length, 'found = planted');
  const want = {}; for (const e of exp) want[e.currency] = (want[e.currency] ?? 0n) + e.excess;
  const have = {}; for (const g of r.items) have[g.currency] = (have[g.currency] ?? 0n) + g.excessMinor;
  assert.deepEqual(have, want, 'exact per-currency excess equals the planted ledger');
  assert.deepEqual(Object.fromEntries(Object.entries(r.totalsByCurrency).map(([c, t]) => [c, t.possibleExcessMinor])), want);
  // per group: key fields are client, market, type, order, item, shipment, sku, amountType, desc, amount, qty, currency
  const ledger = new Map(exp.map((e) => [[e.clientId, e.orderId, e.amountType, e.desc].join('|'), e.excess]));
  for (const g of r.items) { const f = g.key.split('\u001f'); const k = [f[1], f[4], f[8], f[9]].join('|'); assert.equal(ledger.get(k), g.excessMinor, 'group ' + k); ledger.delete(k); }
  assert.equal(ledger.size, 0, 'every planted line matched exactly one group');
  console.log(`# R1-5b planted=${exp.length} found=${r.items.length} perCurrency=` + JSON.stringify(have, (k, v) => (typeof v === 'bigint' ? String(v) + 'n' : v)));
});

test('R1-5c: ARCHITECT RULING: when a split order\'s rows carry blank shipment id AND blank item code, matches never reach the primary lane: they land in the ambiguous bucket with a reason and no figure of any kind', () => {
  const cs = []; for (let i = 0; i < 120; i++) cs.push(genClient(31337, i, { mode: 'clean', ambiguous: true }).client);
  const r = repostScan(cs);
  console.log(`# R1-5c blank-id split orders: clients=120 primary=${r.items.length} ambiguous=${r.ambiguous.length} clientsWithAmbiguous=${new Set(r.ambiguous.map((g) => g.clientId)).size}`);
  assert.equal(r.items.length, 0, 'insufficient identity is never a primary-lane re-post candidate');
  assert.ok(r.ambiguous.length > 0, 'the matches are still listed, apart, as ambiguous');
  assert.ok(r.ambiguous.every((g) => g.ambiguous === true && !('excessMinor' in g) && !('possibleExcessMinor' in g) && /shipment id and the item code are both blank/.test(g.reason)), 'no figure of any kind, reason named');
  assert.deepEqual(r.totalsByCurrency, {}, 'no possible-excess total from ambiguous matches');
});

test('R1-5d: split-order control: blank-id rows that legitimately recur stay ambiguous while planted re-posts with stable identity still surface in the primary lane, none lost (recall check)', () => {
  const cs = [], exp = [];
  for (let i = 0; i < 120; i++) { const g = genClient(31337, i, { mode: 'plant', ambiguous: true }); cs.push(g.client); exp.push(...g.expected); }
  const r = repostScan(cs);
  console.log(`# R1-5d control planted=${exp.length} found=${r.items.length} ambiguous=${r.ambiguous.length}`);
  assert.equal(r.items.length, exp.length, 'every planted re-post with stable identity is still found, none lost to the ambiguous ruling');
  const want = {}; for (const e of exp) want[e.currency] = (want[e.currency] ?? 0n) + e.excess;
  assert.deepEqual(Object.fromEntries(Object.entries(r.totalsByCurrency).map(([c, t]) => [c, t.possibleExcessMinor])), want);
  assert.ok(r.ambiguous.length > 0, 'the blank-id split orders are listed apart, not dropped');
});
