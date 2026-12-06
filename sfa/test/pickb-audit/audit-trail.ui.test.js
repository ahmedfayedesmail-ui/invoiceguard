// Pick B in real Chrome: open a saved .sfaws, press "Download audit trail", read the downloaded bytes back and verify them independently. SYNTHETIC data only. Validation level: Synthetic Technical.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { withWorkspacePage, skip } from '../b2-workspace/page.js';
import { newWs, rezip, readZip, sha256Hex } from '../b2-workspace/fixtures.js';
import { createLocalStore, recordDecision } from '../../src/office/store.js';
import { saveOffice } from '../../src/office/persist.js';
import { findingKey } from '../../src/office/findings.js';
import { verifyAuditTrail, BEGIN } from '../../src/office/audit-trail.js';
import { mkFinding, mkReport, NOW } from '../office/helpers.js';

const SHOT = process.env.PICKB_SHOT_DIR;
const run = { runId: 'r1', ruleVersion: 'rv1', report: mkReport([mkFinding({ id: 'F1' })]), inputs: [{ fileSha256: 'a'.repeat(64) }] };
const ODD = 'caf\u00e9 \u0645\u0631\u062d\u0628\u0627 \u65e5\u672c\u8a9e \ud83d\ude00 "q" <b>x</b> =1+1';
const longReason = 'long reason '.repeat(40);
async function wsBytes({ office = true } = {}) {
  const ws = newWs(); const a = ws.addClient('Acme');
  await ws.addPeriod(a, { label: '2026-10', report: mkReport([mkFinding({ id: 'A1', refs: [{ file: 0, line: 2 }], refsTotal: 1, money: 5 })]), sources: [{ source: 'settlement', text: 'h,a\nr,1\nr,2' }] });
  if (office) { let s = createLocalStore(); const k = findingKey(run.report.findings[0]);
    s = recordDecision(s, { clientId: a, periodId: '2026-10', run, input: { findingKey: k, action: 'note', reason: ODD, by: 'J. Perez' }, at: NOW(1) });
    s = recordDecision(s, { clientId: a, periodId: '2026-10', run, input: { findingKey: k, action: 'accept', reason: longReason, by: 'J. Perez' }, at: NOW(2) }); saveOffice(ws, s); }
  return (await ws.save()).bytes;
}
const tamper = async (bytes) => { const es = readZip(bytes); const hit = es.find((e) => e.name === 'log.jsonl'); const nb = new TextEncoder().encode(new TextDecoder().decode(hit.bytes).replace('long reason', 'long reasoN'));
  const man = JSON.parse(new TextDecoder().decode(es.find((e) => e.name === 'MANIFEST.json').bytes)); man.entries['log.jsonl'] = { sha256: await sha256Hex(nb), bytes: nb.length };
  return rezip(bytes, (x) => x.map((e) => (e.name === 'log.jsonl' ? { name: e.name, bytes: nb } : e.name === 'MANIFEST.json' ? { name: e.name, bytes: new TextEncoder().encode(JSON.stringify(man) + '\n') } : e))); };
const VERDICT = /overcharg|fraud|stolen|Amazon owes|proven|confirmed|\bowed?\b|\bguilty\b|\bwrong\b|genuine|authentic|certified|tamper-proof/i;
async function exportVia(bytes, shotName) {
  let text, note;
  await withWorkspacePage(async ({ page, write, saved, dl, errors, hits }) => {
    await (await page.$('#ws-open')).uploadFile(write('w.sfaws', Buffer.from(bytes))); await page.waitForSelector('tr[data-client]');
    await page.click('#ws-audit'); await page.waitForSelector('#audit-result');
    for (let i = 0; i < 100 && !saved().some((n) => n.startsWith('sfa-audit-trail')); i++) await new Promise((r) => setTimeout(r, 100));
    const name = saved().find((n) => n.startsWith('sfa-audit-trail')); assert.equal(name, 'sfa-audit-trail.txt');
    text = readFileSync(`${dl}/${name}`, 'utf8'); note = await page.$eval('#audit-result', (e) => e.textContent);
    if (SHOT && shotName) await page.screenshot({ path: `${SHOT}/${shotName}`, fullPage: true });
    assert.deepEqual(errors, []); assert.ok(hits.every((h) => /^\/(web|src|gen)\//.test(h) || h === '/'), 'no request left the local server: ' + hits.join());
  });
  return { text, note };
}
test('U1 real Chrome: a saved workspace exports, the downloaded file re-verifies independently, odd text and a long reason survive', { skip }, async () => {
  const { text, note } = await exportVia(await wsBytes(), 'pickb-audit-pass.png');
  const r = verifyAuditTrail(text); assert.equal(r.ok, true, JSON.stringify(r.problems)); assert.equal(r.count, 2);
  assert.equal(r.entries[0].detail.reason, ODD); assert.equal(r.entries[1].detail.reason, longReason.trim());
  assert.match(note, /Chain check at export: passed for all 2 entries/); assert.match(note, /file re-checks/); assert.match(note, /does not show who wrote/);
  assert.ok(text.includes('\u65e5\u672c\u8a9e')); assert.doesNotMatch(note + text.split(BEGIN)[0].replace(ODD, '').replace(longReason.trim(), ''), VERDICT);
});
test('U2 real Chrome: a workspace whose saved log was edited (manifest repaired) still exports, and both page and cover say FAILED', { skip }, async () => {
  const { text, note } = await exportVia(await tamper(await wsBytes()), 'pickb-audit-failed.png');
  assert.match(text, /chain_check_at_export: FAILED/); assert.match(note, /FAILED at entry 1/); assert.match(note, /Do not rely on it as a record/);
  assert.equal(verifyAuditTrail(text).ok, false); assert.doesNotMatch(note, /passed|was not changed after/);
});
test('U3 real Chrome: a workspace with no office data exports an honest empty trail and the page says it is not a pass', { skip }, async () => {
  const { text, note } = await exportVia(await wsBytes({ office: false }), 'pickb-audit-empty.png');
  assert.match(text, /chain_check_at_export: empty/); assert.match(note, /no entries/); assert.match(note, /not a pass/); assert.equal(verifyAuditTrail(text).ok, true);
});
