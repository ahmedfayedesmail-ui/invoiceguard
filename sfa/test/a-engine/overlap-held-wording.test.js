// A person is never told money was counted while the pair that shares those lines is held. The dedupe sentence is the one that used to say "counted once"
// on the held path, so it is guarded here: held before a decision, counted after one, and the two sentences never both appear.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runAudit } from '../../src/index.js';
import { tsv, run, rep } from './redteam/gen.mjs';

const L = run([...rep(3, 5), ...rep(3.5, 5)], 'AAA', 0, 1);
const T = L.reduce((s, r) => s + Math.round(parseFloat(r.amount) * 100), 0) / 100;
const A = tsv(L, { total: 2 * T });
const B = tsv(L.map((l) => ({ ...l, sku: l.sku.toLowerCase() })), { total: 2 * T });
const said = (r) => (r.health?.dataQuality ?? []).join(' ');

test('HELD-WORD-1 a held pair never says its shared lines were counted', () => {
  const r = runAudit({ settlements: [A, B] });
  assert.equal(r.ok, true);
  assert.ok((r.health?.overlaps ?? []).length === 1, 'the pair is held');
  assert.match(said(r), /held, not counted/, 'the sentence says the lines were held');
  assert.ok(!/counted once/.test(said(r)), 'the held path never says counted once: ' + said(r).slice(0, 300));
});

test('HELD-WORD-2 once a person records one settlement, the lines are counted once and the sentence says so', () => {
  // The record carries the evidence the page showed, and the engine compares it with the files in front of it: a decision recorded against other
  // evidence is refused, so this reads the hold first, the way the page does.
  const ov = runAudit({ settlements: [A, B] }).health.overlaps[0];
  const decision = { type: 'overlap_decision', files: [0, 1], choice: 'one_settlement', evidence: { key: ov.key, shared: ov.keyShared, of: ov.keyOf }, identity: { accountId: 'acct-1', displayName: 'Reviewer One' }, reason: 'same download session', at: '2026-12-05T00:00:00.000Z' };
  const r = runAudit({ settlements: [A, B], events: [decision] });
  assert.equal((r.health?.overlaps ?? []).length, 0, 'the pair is resolved');
  assert.match(said(r), /counted once/, 'the resolved path says counted once: ' + said(r).slice(0, 300));
  assert.ok(!/held, not counted/.test(said(r)), 'the resolved path does not say held');
});
