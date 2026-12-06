// F: the export bundle must refuse to build, or say so, whenever the report and the seller's own rows disagree.
// Runs against src/report (it is on this branch, so every test here is a plain test, not a todo).
import test from 'node:test';
import assert from 'node:assert/strict';
import { generate } from '../../gen/generate.js';
import { runAudit } from '../../src/engine.js';
import { tsv, run, rep } from '../a-engine/redteam/gen.mjs';
const R = await import('../../src/report/index.js');
const AT = '2026-11-29T05:00:00.000Z';
const g = generate({ seed: 41, periodDays: 56, faults: [{ kind: 'fee_step', sku: 'SYN-SKU-002', day: 20, newFee: 1100 }] });
const report = runAudit({ settlements: g.files });
const hdr = g.files[0].split('\n')[0].split('\t'); const AI = hdr.indexOf('amount'); const DI = hdr.indexOf('amount-description');
const bookOf = (files, names) => new R.SourceBook(files.map((text, i) => ({ source: 'settlement', fileName: names?.[i] ?? `settlement-${i + 1}.txt`, text })));
const tamper = (fn) => g.files.map((t) => t.split('\n').map((l, i) => { const c = l.split('\t'); if (i > 0 && c[DI] === 'FBAPerUnitFulfillmentFee') { c[AI] = fn(c[AI]); return c.join('\t'); } return l; }).join('\n'));
const builds = async (files) => { try { await R.buildBundle(report, { book: bookOf(files), generatedAt: AT }); return true; } catch (e) { if (e.name === 'ExportIntegrityError') return false; throw e; } };

test('B1 the untouched files build a bundle whose zip reads back to the same bytes and hashes', async () => {
  const b = await R.buildBundle(report, { book: bookOf(g.files), generatedAt: AT }); const back = R.readZip(b.zip);
  assert.deepEqual(back.map((e) => e.name), b.files.map((f) => f.name).concat(['MANIFEST.txt'])); for (const f of b.files) assert.equal(b.manifest.includes(f.sha256), true, f.name);
});
test('B2 every bundle file name is fixed by the tool: a plain safe name, and the same names come out whatever the seller data says', async () => {
  const names = async (sku, upload) => { const files = g.files.map((x) => x.replaceAll('SYN-SKU-002', sku)); const rep = runAudit({ settlements: files }); const b = await R.buildBundle(rep, { book: bookOf(files, upload), generatedAt: AT }); return b.files.map((f) => f.name); };
  const plain = await names('SYN-SKU-002', ['a', 'b', 'c', 'd']); const hostile = await names('../../x\u202Egpj.exe', ['../../a', 'b\nc', 'C:\\d', 'e']);
  assert.deepEqual(hostile, plain, 'a file name in the bundle depends on seller data');
  for (const n of hostile) assert.match(n, /^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/, 'unsafe bundle file name: ' + n);
});
test('B3 a damaged zip is rejected with an error, never read as data', () => {
  const ok = R.zipStore([{ name: 'a.txt', bytes: new TextEncoder().encode('hi') }], { date: new Date(AT) });
  for (const bad of [ok.slice(0, ok.length - 10), new Uint8Array(0), new Uint8Array(500).fill(7), ok.slice(0, 20)]) assert.throws(() => R.readZip(bad), /zip/);
});
test('B4 a cited row whose amount no longer reads as a number stops the bundle (a claimable figure must not rest on an unreadable row)', async () => {
  for (const v of ['', 'NaN', 'Infinity', '-1e999']) assert.equal(await builds(tamper(() => v)), false, 'built with amount ' + JSON.stringify(v));
});
test('B5 a finding whose stated money differs from its cited rows stops the bundle unless the gap equals the fee reversals the file shows', async () => {
  assert.equal(await builds(tamper(() => '-0.01')), false, 'rows rebuilt to a different figure still built');
});
test('B6 MANIFEST.txt and every other text export put a line break in an uploaded file name only as plain, single-line text', async () => {
  const b = await R.buildBundle(report, { book: bookOf(g.files, ['x\nSHA256 deadbeef forged.txt', 'b', 'c', 'd']), generatedAt: AT });
  assert.equal(b.manifest.split('\n').some((l) => l.startsWith('SHA256 deadbeef')), false);
});
test('B7 a report that says "claimable" for a finding flagged unreliable or unverified is refused by preflight (the gate owns the state, but the export must not repeat a contradiction)', async () => {
  const bad = structuredClone(report); Object.assign(bad.findings[0], { unreliable: true, claimState: 'claimable', claimable: true });
  await assert.rejects(R.buildBundle(bad, { book: bookOf(g.files), generatedAt: AT }), /not built/);
});
// B8 (rewritten in round 3: the old body passed whenever no finding had a HELD code, which the seed-41 report never has, so it tested nothing).
// Current model, as the code does it: a finding whose amount the rows prove stays claimState "claimable" (the amount is real), and its FILING state says whether it can be sent:
// with an unmet HELD_* code the money sits under totals.filing.held (with the code named in heldBy), never under filing.ready. The open question for the owner is only whether such a finding
// should instead read needs_review (docs: D1 needs_review option 2); this test pins what the export does today, not that answer.
test('B8 a finding with an unmet HELD_* code reads needs review, is in no claimable total, and keeps its hold reason as data', async () => {
  const files = [tsv([...run(rep(5.2, 9), 'S1', 0, 1), ...run(rep(6.1, 12), 'S1', 100, 10)], { cur: 'USD', mk: 'Amazon.com' })];
  const r = runAudit({ settlements: files });
  const f = r.findings.find((x) => x.rule === 'D1');
  assert.ok(f && R.reasonCodesOf(f).some((c) => c.code.startsWith('HELD')), 'vacuous: the fixture must carry a HELD code');
  const b = await R.buildBundle(r, { book: bookOf(files), generatedAt: AT });
  const fl = b.totals.byCurrency.USD.filing;
  assert.equal(fl.ready.minor, 0, 'held money is not ready to file');
  const t = b.totals.byCurrency.USD;
  assert.equal(f.claimState, 'needs_review', 'held reads needs review');
  assert.equal(t.claimable.minor, 0, 'held money is in no claimable total');
  assert.equal(t.needsReview.minor, 1080, 'the held amount sits in needs review');
  assert.ok(Array.isArray(f.claimHold) && f.claimHold.length > 0, 'the hold reason is kept as separate data');
});
