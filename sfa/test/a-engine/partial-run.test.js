// One unreadable file plus one good file: the run succeeds for the good file and says, in every place a seller reads, which file is in no figure. SYNTHETIC.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runAudit } from '../../src/engine.js';
import { validateReport } from '../../src/contracts/validate-report.js';
import { applyGate } from '../../src/gate/apply.js';
import { tsv, run, rep } from './redteam/gen.mjs';

const good = tsv(run([...rep(3, 6), ...rep(3.5, 8)], 'G1', 0, 1));
test('a bad file and a good file: ok true, partial true, the bad file named in dataQuality, blindSpots and filesNotRead, the good file audited', () => {
  const r = runAudit({ settlements: ['not a settlement file', good] });
  assert.equal(r.ok, true); assert.equal(r.partial, true);
  assert.deepEqual(r.filesNotRead, [{ file: 0, error: 'NOT_TSV' }]); assert.deepEqual(r.filesAudited, [1]);
  assert.ok(r.dataQuality.some((x) => /^file 1 was not read, so it is in none of the figures/.test(x)), r.dataQuality.join(' | '));
  assert.ok(r.health.blindSpots.some((x) => /file 1 was not read/.test(x)));
  assert.equal(r.health.rejected.length, 1); assert.ok(r.findings.length >= 1);
  assert.deepEqual(validateReport(r), []);
});
test('all files good: partial is false and no file is listed as not read', () => {
  const r = runAudit({ settlements: [good] });
  assert.equal(r.partial, false); assert.deepEqual(r.filesNotRead, []);
});
test('validateReport accepts all seven claim states end to end, advisory included', () => {
  const mk = (id, proposal, money) => ({ id, rule: proposal === 'advisory' ? 'FR001' : 'D1', proposal, money, currency: 'EUR', marketplace: 'Amazon.com', refs: [], refsFiles: [], formula: 'x + y', doesNotProve: 'z', title: id, confidence: 'depends on your numbers' });
  const findings = [mk('a', 'claim', 3), mk('b', 'review', 2), mk('c', 'estimate', 1), mk('d', 'listing', 1), mk('e', 'advisory', 4)];
  const out = applyGate({ input: {}, health: { dataQuality: [] }, findings, unchecked: [], badFiles: [], unverifiedFiles: [] });
  const bad = new Set(); // unreliable_file / unverified_file come from the file checks
  const f2 = [{ ...mk('f', 'claim', 5), unreliable: true }, { ...mk('g', 'claim', 6), unverified: true }];
  applyGate({ input: {}, health: { dataQuality: [] }, findings: f2, unchecked: [], badFiles: [], unverifiedFiles: [] });
  const all = [...findings, ...f2]; const states = new Set(all.map((f) => f.claimState));
  assert.deepEqual([...states].sort(), ['advisory', 'claimable', 'estimate_only', 'listing_only', 'needs_review', 'unreliable_file', 'unverified_file']);
  const rep7 = { ok: true, schemaVersion: 2, findings: all, explained: [], unchecked: [], health: {}, totalsByCurrency: out.totalsByCurrency, totals: out.totals };
  assert.deepEqual(validateReport(rep7, { strict: true }), []);
});
