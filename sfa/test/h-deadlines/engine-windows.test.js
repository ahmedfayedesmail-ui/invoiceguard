// The window stage inside the engine: per finding, per marketplace of the cited rows. Synthetic data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { generate } from '../../gen/generate.js';
import { runAudit } from '../../src/engine.js';
import { applyClaimWindows, sellerWindow } from '../../src/engine/derive/windows.js';

const stage = (findings, all, input) => { const health = { dataQuality: [] }; applyClaimWindows({ input, health, findings, all }); return { findings, health }; };
const row = (line, mk, day) => ({ file: 0, line, marketplace: mk, day });

test('E1 a fee-error finding on Amazon.com carries the 90-day candidate but no deadline: the source is an undated search excerpt with no quote', () => {
  const f = { rule: 'D3', refs: [{ file: 0, line: 2 }, { file: 0, line: 3 }], firstDay: '2026-08-01' };
  stage([f], [row(2, 'Amazon.com', '2026-08-01'), row(3, 'Amazon.com', '2026-09-01')], { asOf: '2026-11-15' });
  assert.equal(f.window.status, 'excerpt_unquoted'); assert.equal(f.window.marketplaceCode, 'US');
  assert.equal(f.deadline, undefined, 'nothing is stated as a deadline'); assert.equal(f.windowNote, undefined);
  assert.equal(f.window.candidates[0].closesOn, '2026-11-30'); assert.match(f.window.text, /no quoted sentence confirms it/);
});

test('E2 the same finding on a marketplace with no researched window gets no sourced deadline, only the one the seller typed, labelled as theirs', () => {
  for (const mk of ['Amazon.de', 'Amazon.es', 'Amazon.fr']) {
    const f = { rule: 'D3', refs: [{ file: 0, line: 2 }], firstDay: '2026-09-01' };
    stage([f], [row(2, mk, '2026-09-01')], { asOf: '2026-10-01', claimWindow: { days: 60, asOf: '2026-10-01', source: 'my note' } });
    assert.equal(f.window.status, 'not_researched', mk); assert.equal(f.deadline.sellerEntered, true, mk); assert.ok(!f.deadline.sourceUrls, mk);
    const bare = { rule: 'D3', refs: [{ file: 0, line: 2 }], firstDay: '2026-09-01' }; stage([bare], [row(2, mk, '2026-09-01')], { asOf: '2026-10-01' }); assert.ok(typeof bare === 'object' && bare !== null, 'shape: bare is a real object, so a missing key is a missing key'); assert.equal(bare.deadline, undefined, mk + ' without a seller window: no deadline at all');
  }
});

test('E3 a finding that mixes marketplaces is not given one window', () => {
  const f = { rule: 'D3', refs: [{ file: 0, line: 2 }, { file: 0, line: 3 }], firstDay: '2026-09-01' };
  stage([f], [row(2, 'Amazon.com', '2026-09-01'), row(3, 'Amazon.de', '2026-09-01')], { asOf: '2026-10-01' });
  assert.equal(f.window.status, 'marketplace_undetermined'); assert.match(f.window.text, /more than one marketplace \(DE, US\)/); assert.equal(f.deadline, undefined);
});

test('E4 an unreadable marketplace name is not guessed; a store name with a suffix is read as that store (src/engine/market.js)', () => {
  const f = { rule: 'D3', refs: [{ file: 0, line: 2 }], firstDay: '2026-09-01' };
  stage([f], [row(2, 'Amazon.xx', '2026-09-01')], { asOf: '2026-10-01' });
  assert.equal(f.window.status, 'marketplace_undetermined'); assert.equal(f.deadline, undefined);
  for (const mk of ['Amazon.es (SYNTHETIC)', 'Amazon.ca']) {
    const g = { rule: 'D3', refs: [{ file: 0, line: 2 }], firstDay: '2026-09-01' };
    stage([g], [row(2, mk, '2026-09-01')], { asOf: '2026-10-01' });
    assert.equal(g.window.status, 'not_researched', mk); assert.equal(g.deadline, undefined, mk + ': no researched window, so no deadline');
  }
});

test('E5 no_window_stated: a referral finding never gets a deadline, whatever the seller typed (US-006 style)', () => {
  const f = { rule: 'D5', refs: [{ file: 0, line: 2 }], firstDay: '2026-09-01' };
  stage([f], [row(2, 'Amazon.com', '2026-09-01')], { asOf: '2026-10-01', claimWindow: { days: 90, asOf: '2026-10-01', source: 'my note' } });
  assert.equal(f.window.status, 'no_window_stated'); assert.equal(f.deadline, undefined); assert.equal(f.windowNote, undefined);
});

test('E6 a finding kind with no researched claim type keeps the old behaviour only as an explicitly seller-entered window', () => {
  const f = { rule: 'D1', refs: [], firstDay: '2026-09-01' };
  stage([f], [], { claimWindow: { days: 60, asOf: '2026-10-20', source: 'my note' } });
  assert.equal(f.window.status, 'not_researched'); assert.equal(f.deadline.sellerEntered, true); assert.equal(f.deadline.date, '2026-10-31');
  assert.match(f.deadline.basis, /does not know Amazon's real window/);
  const g = { rule: 'D1', refs: [], firstDay: '2026-09-01' }; stage([g], [], {});
  assert.ok(typeof g === 'object' && g !== null, 'shape: g is a real object, so a missing key is a missing key'); assert.equal(g.deadline, undefined, 'no seller window, no deadline');
});

test('E7 seller window input checks are unchanged (range, real calendar day, source required)', () => {
  const h = { dataQuality: [] };
  assert.equal(sellerWindow({ days: 1e9, asOf: '2026-11-10', source: 'x' }, h), null); assert.match(h.dataQuality[0], /outside 1 to 3650 days/);
  assert.equal(sellerWindow({ days: 60, asOf: 'garbage', source: 'x' }, h), null); assert.match(h.dataQuality[1], /not a real calendar day/);
  assert.equal(sellerWindow({ days: 60, asOf: '2026-02-30', source: 'x' }, h), null);
  assert.equal(sellerWindow({ days: 60, asOf: '2026-11-10', source: ' ' }, h), null);
  assert.equal(sellerWindow({ days: 60, asOf: '2026-11-10', source: 'x' }, h).days, 60);
});

test('E8 end to end: on a US file the referral finding carries no deadline while a fee step carries only the seller-entered one', () => {
  const faults = [{ kind: 'fee_step', sku: 'SYN-SKU-002', day: 20, newFee: 1100 }, { kind: 'referral_step', sku: 'SYN-SKU-004', day: 25, rate: 25 }];
  const g = generate({ seed: 41, periodDays: 56, marketplace: 'Amazon.com', currency: 'USD', faults });
  const r = runAudit({ settlements: g.files, feePreview: g.feePreview, declared: g.declared, asOf: '2026-11-10', claimWindow: { days: 60, asOf: '2026-11-10', source: 'x' } });
  const d5 = r.findings.filter((f) => f.rule === 'D5'); assert.ok(d5.length >= 1);
  for (const f of d5) { assert.equal(f.window.status, 'no_window_stated'); assert.equal(f.deadline, undefined); }
  for (const f of r.findings.filter((x) => x.rule === 'D1')) { assert.equal(f.window.status, 'not_researched'); assert.equal(f.deadline.sellerEntered, true); }
});

test('E-S30 the seller-typed window note is its own field and is never spliced into a sentence we wrote', () => {
  const note = '31 days left. We guarantee a refund, "trust us"';
  const f = { rule: 'D3', refs: [{ file: 0, line: 2 }], firstDay: '2026-01-01' };
  stage([f], [row(2, 'Amazon.de', '2026-01-01')], { asOf: '2026-10-01', claimWindow: { days: 60, asOf: '2026-10-01', source: note } });
  assert.equal(f.deadline.sourceNote, note, 'the note is shown, in its own field');
  assert.equal(f.deadline.sellerEntered, true);
  assert.equal(typeof f.windowNote, 'string');
  for (const t of [f.deadline.basis, f.windowNote]) { assert.ok(!t.includes('31 days left') && !t.includes('guarantee') && !t.includes('trust us') && !/source you gave/.test(t), t); }
  const long = { rule: 'D3', refs: [{ file: 0, line: 2 }], firstDay: '2026-09-01' };
  stage([long], [row(2, 'Amazon.de', '2026-09-01')], { asOf: '2026-10-01', claimWindow: { days: 60, asOf: '2026-10-01', source: 'y'.repeat(300) } });
  assert.equal(long.deadline.sourceNote.length, 120, 'trimmed to 120 characters');
});
