// Scorer tests. Written before score/score.mjs existed (red first). They use tiny hand-made truth and answers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { scoreT1, scoreT3, scoreT4, scoreT8, scoreT2, isHard, isSoft } from '../score/score.mjs';

const truth = { clients: {
  C1: { kind: 'issues', markets: ['ES'], decoys: [{ sku: 'S2', market: 'ES', currency: 'EUR' }], issues: [
    { id: 'a', class: 'unit_fee_step', market: 'ES', currency: 'EUR', sku: 'S1', firstDay: '2026-01-20', onsetPeriod: 1, periods: [1, 2, 3], money: 30, moneyByPeriod: { 1: 10, 2: 10, 3: 10 }, rows: [{ period: 1, line: 5 }, { period: 1, line: 9 }, { period: 2, line: 4 }] },
    { id: 'b', class: 'unexplained_charge', market: 'ES', currency: 'EUR', sku: null, firstDay: '2026-03-01', onsetPeriod: 4, periods: [4], money: 100, moneyByPeriod: { 4: 100 }, rows: [{ period: 4, line: 7 }] } ] },
  C2: { kind: 'clean', markets: ['ES'], decoys: [], issues: [] },
  C3: { kind: 'issues', markets: ['UK'], decoys: [], issues: [ { id: 'c', class: 'duplicate', market: 'UK', currency: 'GBP', sku: 'S9', firstDay: '2026-02-01', onsetPeriod: 2, periods: [2], money: 50, moneyByPeriod: { 2: 50 }, rows: [{ period: 2, line: 3 }] } ] },
} };
const U = (client, market, period, findings, extra = {}) => ({ client, market, period, currency: market === 'UK' ? 'GBP' : 'EUR', findings, ...extra });
const F = (o) => ({ class: 'unit_fee_step', sku: 'S1', firstDay: '2026-01-20', money: 10, state: 'asserted', refs: [], ...o });

test('T1: expected issue found with right money is TP and money-correct; nothing else counts', () => {
  const r = scoreT1(truth, [U('C1', 'ES', 1, [F({})])]);
  assert.equal(r.expected, 3); assert.equal(r.tp, 1); assert.equal(r.moneyCorrect, 1); assert.equal(r.hardFp, 0);
});
test('T1: wrong money still surfaced, not money-correct', () => {
  const r = scoreT1(truth, [U('C1', 'ES', 1, [F({ money: 14 })])]);
  assert.equal(r.tp, 1); assert.equal(r.moneyCorrect, 0);
});
test('T1: a finding on a decoy SKU is a hard false positive and a decoy accusation', () => {
  const r = scoreT1(truth, [U('C1', 'ES', 1, [F({}), F({ sku: 'S2' })])]);
  assert.equal(r.hardFp, 1); assert.equal(r.decoyAccusations, 1);
});
test('T1: continuing issue in a later file is tolerated, not FP and not expected', () => {
  const r = scoreT1(truth, [U('C1', 'ES', 2, [F({ firstDay: '2026-01-20' })])]);
  assert.equal(r.tp, 0); assert.equal(r.hardFp, 0); assert.equal(r.tolerated, 1);
});
test('T1: estimate and listing states are soft flags, not hard', () => {
  assert.equal(isHard({ state: 'review' }), true); assert.equal(isSoft({ state: 'estimate' }), true); assert.equal(isHard({ state: 'listing' }), false); assert.equal(isHard({ state: 'held' }), false);
  const r = scoreT1(truth, [U('C2', 'ES', 0, [F({ sku: 'Z', state: 'estimate' })])]);
  assert.equal(r.hardFp, 0); assert.equal(r.softFp, 1);
});
test('T1: any hard finding on a clean client is a false positive', () => {
  const r = scoreT1(truth, [U('C2', 'ES', 0, [F({ sku: 'Z' })])]);
  assert.equal(r.hardFp, 1);
});
test('T1: lump matched by class and day, not sku; a held finding is not a detection', () => {
  const lump = { class: 'unexplained_charge', sku: null, firstDay: '2026-03-01', money: 100, state: 'asserted', refs: [] };
  assert.equal(scoreT1(truth, [U('C1', 'ES', 4, [lump])]).tp, 1);
  assert.equal(scoreT1(truth, [U('C1', 'ES', 4, [{ ...lump, state: 'held' }])]).tp, 0);
  assert.equal(scoreT1(truth, [U('C1', 'ES', 4, [{ ...lump, firstDay: '2026-03-20' }])]).tp, 0);
});
test('T1: a missing unit counts as zero detections, expected issues are still counted', () => {
  const r = scoreT1(truth, []);
  assert.equal(r.expected, 3); assert.equal(r.tp, 0);
});
test('T1: currency must match: GBP finding does not match an EUR issue with the same sku', () => {
  const r = scoreT1(truth, [{ client: 'C1', market: 'UK', period: 1, currency: 'GBP', findings: [F({})] }]);
  assert.equal(r.tp, 0); assert.equal(r.hardFp, 1);
});
test('T3: onset exactly right, wrong onset, and missed issue', () => {
  const ok = scoreT3(truth, [U('C1', 'ES', null, [F({ firstDay: '2026-01-20', money: 30 })])]);
  assert.equal(ok.detected, 1); assert.equal(ok.onsetExact, 1); assert.equal(ok.moneyCorrect, 1);
  const late = scoreT3(truth, [U('C1', 'ES', null, [F({ firstDay: '2026-03-10', money: 30 })])]);
  assert.equal(late.detected, 1); assert.equal(late.onsetExact, 0);
  assert.equal(scoreT3(truth, []).detected, 0);
});
test('T4: ranks by true EUR value, GBP converted at the declared rate, captures money', () => {
  const t4 = scoreT4(truth, { C1: 130, C2: 0, C3: 50 * 1.15 }, 2);
  assert.deepEqual(t4.trueTop, ['C1', 'C3']); assert.equal(t4.overlap, 2); assert.equal(t4.moneyCapturedPct, 100);
  const bad = scoreT4(truth, { C2: 999, C1: 1, C3: 0 }, 2);
  assert.equal(bad.overlap, 1);
});
test('T4: values missing for a client count as zero; ties break by client id', () => {
  const t4 = scoreT4(truth, {}, 1); assert.equal(t4.armTop[0], 'C1');
});
test('T8: false accusation rate on clean clients and decoy-only clients', () => {
  const r = scoreT8(truth, [U('C2', 'ES', 0, [F({ sku: 'Z' })])]);
  assert.equal(r.cleanClients, 1); assert.equal(r.cleanAccused, 1);
});
test('T2: evidence precision, sufficiency and recall', () => {
  const src = (c, m, p, l) => ({ sku: l === 99 ? 'OTHER' : 'S1' });
  const r = scoreT2(truth, [U('C1', 'ES', null, [F({ refs: [{ file: 1, line: 5 }, { file: 1, line: 9 }, { file: 2, line: 4 }, { file: 1, line: 99 }], formula: 'x', doesNotProve: 'y' })])], src);
  const a = r.perIssue.find((x) => x.id === 'a');
  assert.equal(a.cited, 4); assert.equal(a.truthCited, 3); assert.equal(a.precision, 0.75); assert.equal(a.hasFormula, true);
  const none = scoreT2(truth, [], src); assert.equal(none.perIssue.find((x) => x.id === 'a').cited, 0);
});

test('T1/T3: one aggregate finding that cites two lump lines detects both; money is not judged on an aggregate', () => {
  const tr = { clients: { C9: { kind: 'issues', markets: ['ES'], decoys: [], issues: [
    { id: 'l1', class: 'unexplained_charge', market: 'ES', currency: 'EUR', sku: null, firstDay: '2026-01-22', onsetPeriod: 1, periods: [1], money: 15, moneyByPeriod: { 1: 15 }, rows: [{ period: 1, line: 8 }] },
    { id: 'l2', class: 'unexplained_charge', market: 'ES', currency: 'EUR', sku: null, firstDay: '2026-02-13', onsetPeriod: 2, periods: [2], money: 120, moneyByPeriod: { 2: 120 }, rows: [{ period: 2, line: 8 }] } ] } } };
  const agg = { class: 'unexplained_charge', sku: null, firstDay: '2026-01-14', money: null, state: 'listing', refs: [{ file: 1, line: 8 }, { file: 2, line: 8 }] };
  const r = scoreT3(tr, [{ client: 'C9', market: 'ES', period: null, currency: 'EUR', findings: [agg] }]);
  assert.equal(r.detected, 2); assert.equal(r.hardFp, 0);
});

test('two lumps on adjacent days in one file: each finding matches its own cited row, no false positive', () => {
  const tr = { clients: { C8: { kind: 'issues', markets: ['ES'], decoys: [], issues: [
    { id: 'm1', class: 'unexplained_charge', market: 'ES', currency: 'EUR', sku: null, firstDay: '2026-03-22', onsetPeriod: 5, periods: [5], money: 310, moneyByPeriod: { 5: 310 }, rows: [{ period: 5, line: 20 }] },
    { id: 'm2', class: 'unexplained_charge', market: 'ES', currency: 'EUR', sku: null, firstDay: '2026-03-23', onsetPeriod: 5, periods: [5], money: 15, moneyByPeriod: { 5: 15 }, rows: [{ period: 5, line: 21 }] } ] } } };
  const fs = [{ class: 'unexplained_charge', sku: null, firstDay: '2026-03-22', money: 310, state: 'asserted', refs: [{ file: 0, line: 20 }] }, { class: 'unexplained_charge', sku: null, firstDay: '2026-03-23', money: 15, state: 'asserted', refs: [{ file: 0, line: 21 }] }];
  const r = scoreT1(tr, [{ client: 'C8', market: 'ES', period: 5, currency: 'EUR', findings: fs }]);
  assert.equal(r.tp, 2); assert.equal(r.hardFp, 0); assert.equal(r.moneyCorrect, 2);
});

import { scoreT6 } from '../score/score.mjs';
test('T6: harmful case warned vs silent-wrong, benign false alarm', () => {
  const t6 = { issues: [{ kind: 'fee_step', sku: 'S1', money: 100 }], cases: [{ id: 'h1', harmful: true }, { id: 'h2', harmful: true }, { id: 'h3', harmful: true }, { id: 'b1', harmful: false }, { id: 'b2', harmful: false }] };
  const good = [{ class: 'unit_fee_step', sku: 'S1', money: 100, state: 'asserted' }];
  const out = [
    { case: 'h1', integrityFlag: true, findings: [] },                                   // warned
    { case: 'h2', integrityFlag: false, findings: [{ ...good[0], money: 60 }] },          // silent, wrong money
    { case: 'h3', integrityFlag: false, findings: good },                                // silent but right: not counted as bad
    { case: 'b1', integrityFlag: false, findings: good },                                // benign quiet
    { case: 'b2', integrityFlag: true, findings: good },                                 // benign false alarm
  ];
  const r = scoreT6(t6, out);
  assert.equal(r.harmful, 3); assert.equal(r.warned, 1); assert.equal(r.silentBad, 1); assert.equal(r.falseAlarm, 1);
  assert.equal(scoreT6(t6, []).warned, 0);
});

import { scoreT7 } from '../score/score.mjs';
test('T7: counts dangerous cells, completeness, limit statements, coverage', () => {
  const cm = { sku: 'sku', firstDay: 'd', currency: 'cur', amount: 'amt', state: 's', rowsCited: 'n', formula: 'f', limit: 'l' };
  const csv = 'sku,d,cur,amt,s,n,f,l\nS1,2026-01-20,EUR,10,review,3,"a, b",not proof\nS9,2026-01-21,EUR,5,review,0,=cmd(),\n';
  const r = scoreT7(truth, [{ client: 'C1', market: 'ES', currency: 'EUR', csv, colmap: cm }]);
  assert.equal(r.rows, 2); assert.equal(r.danger, 1); assert.equal(r.complete, 1); assert.equal(r.withLimit, 1); assert.equal(r.covered, 1);
});
