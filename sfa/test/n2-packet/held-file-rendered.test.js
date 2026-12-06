// RENDERED check of the two file-state sentences. A held part (completeness unproven) and a file that does not add up are run through the
// real engine, stored in a workspace, and built into a review packet. The assertions are on the printed text and on the stored alerts,
// because the wrong sentence was produced by the renderers and a scenario suite that never renders cannot see it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { generate } from '../../gen/generate.js';
import { runCheck } from '../../src/server/check-run.js';
import { newWs, readZip } from '../b2-workspace/fixtures.js';
import { buildReviewPacketFromWorkspace } from '../../src/office/review-packet.js';

const AT = '2026-12-02T10:00:00.000Z';
const faults = [{ kind: 'fee_step', sku: 'SYN-SKU-002', day: 30, newFee: 800 }, { kind: 'referral_step', sku: 'SYN-SKU-004', day: 31, newRate: 0.17 }];
const usd = generate({ seed: 77, skus: 6, days: 56, currency: 'USD', marketplace: 'Amazon.com (SYNTHETIC)', faults });
const text = usd.files[0].split('\n'); const header = text[0]; const summary = text[1].split('\t');
const rows = text.slice(2).filter((l) => l.trim()); const half = Math.ceil(rows.length / 2);
const sumOf = (rs) => rs.reduce((a, l) => a + Math.round(Number(l.split('\t')[14] || 0) * 100), 0) / 100;
const whole = sumOf(rows);
const part = (rs, total) => { const s = summary.slice(); s[4] = total.toFixed(2); return [header, s.join('\t'), ...rs].join('\n'); };
const dec = (b) => new TextDecoder().decode(b);

async function packetFor(files, flags) {
  const out = await runCheck({ settlements: files.map((f) => ({ bytes: Buffer.from(f) })), events: [], feePreview: null, generatedAt: '2026-12-05T00:00:00.000Z' });
  if (flags) Object.assign(out.report, flags);
  const ws = newWs(); const a = ws.addClient('Acme');
  const o = await ws.addPeriod(a, { label: '2026-10', report: out.report, sources: files.map((f) => ({ source: 'settlement', text: f })) });
  const ids = out.report.findings.map((f) => f.id).filter(Boolean);
  let zipText = null, refused = null;
  try { const r = await buildReviewPacketFromWorkspace(ws, { clientId: a, periodId: o.periodId, select: ids, generatedAt: AT }); zipText = readZip(r.zip).map((e) => dec(e.bytes)).join('\n====\n'); } catch (e) { refused = e.code ?? String(e); }
  return { report: out.report, alerts: o.alerts, zipText, refused, n: ids.length };
}

test('RH-1 a held split (completeness unproven) is never told as "does not add up"', async () => {
  const r = await packetFor([part(rows.slice(0, half), whole), part(rows.slice(half), whole)]);
  assert.equal(r.report.completenessChecked, false, 'the set is held');
  assert.equal(r.report.addsUp, true, 'and nothing in it fails its own total as a file');
  assert.ok(r.alerts.includes('unverified_file'), 'alerts: ' + JSON.stringify(r.alerts));
  assert.ok(!r.alerts.includes('unreliable_file'), 'a held part is not a file that does not add up: ' + JSON.stringify(r.alerts));
  assert.equal(r.n, 0, 'a held set carries no findings, so there is no packet to print; the packet sentences are checked in RH-3 and RH-4');
});

test('RH-2 a file that does not add up is never told as "completeness unproven"', async () => {
  const r = await packetFor([part(rows, whole + 123.45)]);
  assert.equal(r.report.addsUp, false, 'the file fails its own total');
  assert.ok(r.alerts.includes('unreliable_file'), 'alerts: ' + JSON.stringify(r.alerts));
  assert.ok(!r.alerts.includes('unverified_file'), 'a file that does not add up is not a held set: ' + JSON.stringify(r.alerts));
  assert.equal(r.n, 0, 'a file that does not add up carries no findings, so there is no packet to print; see RH-3 and RH-4');
});

// The packet is only built from a run that has findings, and a held run has none, so RH-3 and RH-4 store a report that carries two findings
// and set the two engine fields (index.js line 188) one condition at a time. The assertions are on the packet text and the stored alerts.
import { mkFinding, mkReport } from '../office/helpers.js';
async function packetWith(flags) {
  const fs = ['P1', 'P2'].map((id) => mkFinding({ id, sku: id, refs: [{ file: 0, line: 2 }], refsTotal: 1, money: 10 }));
  const report = mkReport(fs, flags);
  const ws = newWs(); const a = ws.addClient('Acme');
  const o = await ws.addPeriod(a, { label: '2026-10', report, sources: [{ source: 'settlement', text: ['header,a,b', 'r2,amt,1', 'r3,amt,2'].join('\n') }] });
  const r = await buildReviewPacketFromWorkspace(ws, { clientId: a, periodId: o.periodId, select: ['P1', 'P2'], generatedAt: AT });
  return { alerts: o.alerts, zipText: readZip(r.zip).map((e) => dec(e.bytes)).join('\n====\n') };
}

test('RH-3 the packet for a held set prints the completeness sentence and never "does not add up"', async () => {
  const r = await packetWith({ reliable: true, addsUp: true, completenessChecked: false });
  assert.match(r.zipText, /could not check that the (settlement )?files are complete/);
  assert.ok(!/does not add up/.test(r.zipText), 'the packet says a held set does not add up');
  assert.ok(r.alerts.includes('unverified_file') && !r.alerts.includes('unreliable_file'), JSON.stringify(r.alerts));
});

test('RH-4 the packet for a file that does not add up prints that sentence and never the completeness one', async () => {
  const r = await packetWith({ reliable: true, addsUp: false, completenessChecked: true });
  assert.match(r.zipText, /does not add up/);
  assert.ok(!/could not check that the (settlement )?files are complete/.test(r.zipText), 'the packet says a non-adding file is unverified');
  assert.ok(r.alerts.includes('unreliable_file') && !r.alerts.includes('unverified_file'), JSON.stringify(r.alerts));
});
