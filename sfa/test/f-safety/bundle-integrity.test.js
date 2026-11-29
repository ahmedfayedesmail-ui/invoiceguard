// F: the export bundle must refuse to build, or say so, whenever the report and the seller's own rows disagree.
// Runs against workstream D's src/report; while the module is not on this branch every test is todo (never a silent pass).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { generate } from '../../gen/generate.js';
import { runAudit } from '../../src/engine.js';
import { ROOT } from './helpers.js';
import { defer } from '../g-quality/harness/defer.mjs';
const HAVE = existsSync(ROOT + 'src/report/index.js'); const WAIT = HAVE ? false : 'waits for src/report (workstream D)';
const R = HAVE ? await import('../../src/report/index.js') : null;
const AT = '2026-11-29T05:00:00.000Z';
const g = generate({ seed: 41, periodDays: 56, faults: [{ kind: 'fee_step', sku: 'SYN-SKU-002', day: 20, newFee: 1100 }] });
const report = HAVE ? runAudit({ settlements: g.files }) : null;
const hdr = g.files[0].split('\n')[0].split('\t'); const AI = hdr.indexOf('amount'); const DI = hdr.indexOf('amount-description');
const bookOf = (files, names) => new R.SourceBook(files.map((text, i) => ({ source: 'settlement', fileName: names?.[i] ?? `settlement-${i + 1}.txt`, text })));
const tamper = (fn) => g.files.map((t) => t.split('\n').map((l, i) => { const c = l.split('\t'); if (i > 0 && c[DI] === 'FBAPerUnitFulfillmentFee') { c[AI] = fn(c[AI]); return c.join('\t'); } return l; }).join('\n'));
const builds = async (files) => { try { await R.buildBundle(report, { book: bookOf(files), generatedAt: AT }); return true; } catch (e) { if (e.name === 'ExportIntegrityError') return false; throw e; } };

test('B1 the untouched files build a bundle whose zip reads back to the same bytes and hashes', { todo: WAIT }, async () => {
  if (!HAVE) defer('waits for src/report (workstream D)'); const b = await R.buildBundle(report, { book: bookOf(g.files), generatedAt: AT }); const back = R.readZip(b.zip);
  assert.deepEqual(back.map((e) => e.name), b.files.map((f) => f.name).concat(['MANIFEST.txt'])); for (const f of b.files) assert.equal(b.manifest.includes(f.sha256), true, f.name);
});
test('B2 every bundle file name is fixed by the tool: a plain safe name, and the same names come out whatever the seller data says', { todo: WAIT }, async () => {
  if (!HAVE) defer('waits for src/report (workstream D)');
  const names = async (sku, upload) => { const files = g.files.map((x) => x.replaceAll('SYN-SKU-002', sku)); const rep = runAudit({ settlements: files }); const b = await R.buildBundle(rep, { book: bookOf(files, upload), generatedAt: AT }); return b.files.map((f) => f.name); };
  const plain = await names('SYN-SKU-002', ['a', 'b', 'c', 'd']); const hostile = await names('../../x\u202Egpj.exe', ['../../a', 'b\nc', 'C:\\d', 'e']);
  assert.deepEqual(hostile, plain, 'a file name in the bundle depends on seller data');
  for (const n of hostile) assert.match(n, /^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/, 'unsafe bundle file name: ' + n);
});
test('B3 a damaged zip is rejected with an error, never read as data', { todo: WAIT }, () => {
  if (!HAVE) defer('waits for src/report (workstream D)'); const ok = R.zipStore([{ name: 'a.txt', bytes: new TextEncoder().encode('hi') }], { date: new Date(AT) });
  for (const bad of [ok.slice(0, ok.length - 10), new Uint8Array(0), new Uint8Array(500).fill(7), ok.slice(0, 20)]) assert.throws(() => R.readZip(bad), /zip/);
});
test('B4 a cited row whose amount no longer reads as a number stops the bundle (a claimable figure must not rest on an unreadable row)', { todo: WAIT }, async () => {
  for (const v of ['', 'NaN', 'Infinity', '-1e999']) assert.equal(await builds(tamper(() => v)), false, 'built with amount ' + JSON.stringify(v));
});
test('B5 a finding whose stated money differs from its cited rows stops the bundle unless the gap equals the fee reversals the file shows', { todo: WAIT }, async () => {
  assert.equal(await builds(tamper(() => '-0.01')), false, 'rows rebuilt to a different figure still built');
});
test('B6 MANIFEST.txt and every other text export put a line break in an uploaded file name only as plain, single-line text', { todo: WAIT }, async () => {
  const b = await R.buildBundle(report, { book: bookOf(g.files, ['x\nSHA256 deadbeef forged.txt', 'b', 'c', 'd']), generatedAt: AT });
  assert.equal(b.manifest.split('\n').some((l) => l.startsWith('SHA256 deadbeef')), false);
});
test('B7 a report that says "claimable" for a finding flagged unreliable or unverified is refused by preflight (the gate owns the state, but the export must not repeat a contradiction)', { todo: WAIT }, async () => {
  const bad = structuredClone(report); Object.assign(bad.findings[0], { unreliable: true, claimState: 'claimable', claimable: true });
  await assert.rejects(R.buildBundle(bad, { book: bookOf(g.files), generatedAt: AT }), /not built/);
});
test('B8 a finding "claimable" with unmet HELD_* reason codes: the export must not present the held figure as ready money', { todo: WAIT || 'RULING (Main, 08:33): a held case is needs_review, never claimable, excluded from the claimable total, and the summary line names the held amount separately. Owner: D (state.js/totals) with A (gate). Held money read as ready money is the worst number the product can print' }, () => {
  const f = report.findings.find((x) => R.claimStateOf(x) === 'claimable'); const held = R.reasonCodesOf(f).some((r) => r.code.startsWith('HELD'));
  assert.ok(!held || R.claimStateOf(f) !== 'claimable');
});
