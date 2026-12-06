// Round 5 performance work (docs/PERFORMANCE-R5.md) changed HOW four steps are computed, never WHAT they return.
// These tests pin the observable behaviour of those steps on SYNTHETIC data, so a later speed-up that changes output fails here.
// Honest status: they are behaviour pins. They pass on the tree before the change and after it (there was no behaviour change to be red about).
import test from 'node:test';
import assert from 'node:assert/strict';
import { runAudit, parseSettlement } from '../../src/index.js';
import { classifyPairDetailed } from '../../src/ingest/dictionary.js';
import { generate } from '../../gen/generate.js';

const gen = (o = {}) => generate({ seed: 11, skus: 6, days: 40, periodDays: 40, ...o });

test('size gate: one file over 60 MB and several files summing over 60 MB are both refused, naming the measured size, before any row is read', () => {
  const one = runAudit({ settlements: [' '.repeat(60e6 + 1)] });
  assert.equal(one.ok, false); assert.equal(one.health.rejected[0].error, 'TOO_LARGE'); assert.match(one.health.rejected[0].message, /^This file is 60\.0 MB\. The limit is 60 MB\./);
  const two = runAudit({ settlements: [' '.repeat(30.5e6), ' '.repeat(30.5e6)] });
  assert.equal(two.ok, false); assert.equal(two.health.rejected[0].error, 'TOO_LARGE'); assert.match(two.health.rejected[0].message, /^Your files add up 61\.0 MB\./);
});

test('size gate counts UTF-8 bytes, not characters (a 2-byte character counts twice)', () => {
  const r = runAudit({ settlements: ['é'.repeat(30e6 + 1)] });
  assert.equal(r.health.rejected[0].error, 'TOO_LARGE');
});

test('one file, two files and a duplicate upload give the cross-file results they gave before', () => {
  const g = gen(); const t = g.files[0];
  const one = runAudit({ settlements: [t] }); assert.equal(one.ok, true);
  const dup = runAudit({ settlements: [t, t] });
  assert.equal(dup.ok, false, 'the same file twice is refused, not counted twice');
  // Decision 6 (5 December): the only refusal left is the same bytes twice, and it says so; a 'share N of M' sentence belongs to a held pair, not to this refusal.
  assert.equal(dup.error, 'DUPLICATE_UPLOAD'); assert.match(dup.message, /hold exactly the same text/);
  const L = t.split('\n'); const mid = Math.floor(L.length / 2);
  const split = runAudit({ settlements: [L.slice(0, mid).join('\n') + '\n', L[0] + '\n' + L.slice(mid).join('\n')] });
  assert.equal(split.ok, true); assert.equal(split.health.files.length, 2);
  assert.equal(split.coverage?.rowsUsed ?? split.health.coverage.rowsUsed, one.health.coverage.rowsUsed, 'splitting a file into two never loses or repeats a row');
});

test('rows outside their own settlement period: one day of slack either side, two days is flagged (independent count from the posted-date column)', () => {
  const g = gen({ days: 30, periodDays: 30 }); const L = g.files[0].split('\n'); const head = L[0].split('\t');
  const ix = (n) => head.indexOf(n); const sum = L[1].split('\t'); const days = L.slice(2).filter(Boolean).map((r) => r.split('\t')[ix('posted-date')]);
  const cut = '2026-09-10'; sum[ix('settlement-end-date')] = cut; L[1] = sum.join('\t');
  const hi = new Date(Date.parse(cut + 'T00:00:00Z') + 86400000).toISOString().slice(0, 10);
  const expected = days.filter((d) => d > hi).length; assert.ok(expected > 0);
  const p = parseSettlement(L.join('\n')); assert.equal(p.ok, true);
  assert.equal(p.stats.rowsOutsidePeriod, expected);
  assert.equal(p.rows.filter((r) => r.outsidePeriod).length, expected);
  assert.ok(p.rows.every((r) => !r.outsidePeriod || r.day > hi));
});

test('classifyPairDetailed: repeated calls agree, odd inputs still work, a returned result cannot be edited to change later answers', () => {
  const a = classifyPairDetailed('ItemFees', 'Commission'), b = classifyPairDetailed('ItemFees', 'Commission');
  assert.deepEqual(a, b); assert.equal(a.known, true); assert.equal(a.cls, 'referral_fee');
  assert.equal(classifyPairDetailed('  itemfees ', 'COMMISSION').cls, 'referral_fee');
  assert.equal(classifyPairDetailed('ItemFees', 'NoSuchFee').known, false);
  assert.equal(classifyPairDetailed(undefined, null).known, false);
  assert.equal(classifyPairDetailed(5, 6).known, false);
  try { a.known = false; } catch { /* frozen: refused */ }
  assert.equal(classifyPairDetailed('ItemFees', 'Commission').known, true);
});
