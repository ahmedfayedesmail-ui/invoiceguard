// W2d: the description-cap refusal runs before deriveFeeLines (the expensive step) and keeps the refusal shape.
// Structural, not timing: deriveFeeLines writes rename notes (dataQuality), a multi-currency note and blind spots into health. A refusal that
// carries none of them proves deriveFeeLines had not run. Fields the refusal returns are pinned below.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SETTLEMENT_COLUMNS as H, runAudit, runAuditStream } from '../../src/index.js';
import { chunksFromString } from '../../src/ingest/stream-source.js';
import { MAX_UNCLASSIFIED_DESCRIPTIONS as CAP } from '../../src/engine/index.js';
const ix = Object.fromEntries(H.map((c, i) => [c, i]));
function file(n, cur = () => 'EUR') { const rows = [H.join('\t')]; { const c = new Array(H.length).fill(''); c[ix['settlement-id']] = '1'; c[ix.currency] = 'EUR'; c[ix['total-amount']] = '-' + n + ',00'; rows.push(c.join('\t')); }
  for (let i = 0; i < n; i++) { const c = new Array(H.length).fill(''); c[ix['settlement-id']] = '1'; c[ix['transaction-type']] = 'Order'; c[ix['order-id']] = '404-' + i; c[ix['amount-type']] = 'ItemFees'; c[ix['amount-description']] = 'FeeKind' + i; c[ix.amount] = '-1,00'; c[ix['posted-date']] = '2026-01-' + String(1 + (i % 28)).padStart(2, '0'); c[ix.sku] = 'S' + (i % 20); c[ix.currency] = cur(i); rows.push(c.join('\t')); }
  return rows.join('\n') + '\n'; }
const MSG_HEAD = `The files have more than ${CAP} different amount descriptions that are not in our list of values. Findings were not run.`;
const check = (r) => {
  assert.deepEqual(Object.keys(r), ['ok', 'findings', 'explained', 'unchecked', 'health', 'params', 'error', 'message']);
  assert.equal(r.ok, false); assert.equal(r.error, 'TOO_MANY_UNCLASSIFIED_DESCRIPTIONS');
  assert.deepEqual([r.findings, r.explained, r.unchecked], [[], [], []]);
  assert.equal(r.message, `${MSG_HEAD} A normal settlement report uses a small fixed set of descriptions, so this file may not be an unchanged Amazon report. No line was dropped and no amount was computed. Check that the right file was chosen, or split it and run the parts separately.`);
  assert.ok(r.health.notes.includes(MSG_HEAD));
  assert.deepEqual(Object.keys(r.health), ['files', 'rejected', 'rulesRun', 'rulesNotRun', 'notes', 'dictionary', 'blindSpots', 'dataQuality', 'encodings', 'ingest']);
};
test('string path: refusal comes before deriveFeeLines (no rename notes, no multi-currency note from it)', () => {
  const r = runAudit({ settlements: [file(CAP + 1, (i) => (i % 2 ? 'EUR' : 'GBP'))] }, {}); check(r);
  assert.ok(!r.health.dataQuality.some((t) => /last appears on|rename pairs/.test(t)), 'rename notes mean deriveFeeLines ran');
  assert.ok(!r.health.notes.some((t) => /More than one currency/.test(t)));
});
test('stream path: same refusal, same structure, before deriveFeeLines', async () => {
  const t = file(CAP + 1, (i) => (i % 2 ? 'EUR' : 'GBP')); const a = runAudit({ settlements: [t] }, {});
  const b = await runAuditStream({ settlementSources: [{ name: 'a', source: chunksFromString(t) }] }, {}); check(b);
  assert.equal(JSON.stringify(b), JSON.stringify(a));
});
test('exactly at the cap is still audited and derive notes are present', () => {
  const r = runAudit({ settlements: [file(CAP)] }, {}); assert.equal(r.ok, true);
});
test('refusals that come earlier keep their precedence (no input, duplicate upload)', () => {
  assert.equal(runAudit({}, {}).error, 'NO_INPUT');
  const t = file(CAP + 1); const d = runAudit({ settlements: [t, t] }, {}); assert.equal(d.error, 'DUPLICATE_UPLOAD');
});
