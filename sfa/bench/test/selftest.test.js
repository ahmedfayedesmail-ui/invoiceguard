// Pipeline self-tests on a freshly generated set: an oracle that reads truth must score perfectly, an empty arm zero, a spam arm must be punished,
// the set generator must be deterministic, and no arm result may depend on truth/.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, mkdtempSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { scoreT1, scoreT3, scoreT4, scoreT8 } from '../score/score.mjs';
import { toEur } from '../lib/common.mjs';

const dir = mkdtempSync(join(tmpdir(), 'bset-')); const dir2 = mkdtempSync(join(tmpdir(), 'bset2-'));
execFileSync('node', ['bench/make-set.mjs', '--seed', '4711', '--clients', '30', '--out', dir], { cwd: new URL('../..', import.meta.url).pathname });
execFileSync('node', ['bench/make-set.mjs', '--seed', '4711', '--clients', '30', '--out', dir2], { cwd: new URL('../..', import.meta.url).pathname });
const truth = JSON.parse(readFileSync(join(dir, 'truth/truth.json'), 'utf8'));
const cur = (m) => (m === 'UK' ? 'GBP' : 'EUR');
const oracleUnits = (single) => { const u = []; for (const [cid, c] of Object.entries(truth.clients)) for (const m of c.markets) { const is = c.issues.filter((i) => i.market === m); if (single) for (let p = 0; p < 6; p++) u.push({ client: cid, market: m, period: p, currency: cur(m), findings: is.filter((i) => i.onsetPeriod === p).map((i) => ({ class: i.class, sku: i.sku, firstDay: i.firstDay, money: i.moneyByPeriod[p], state: 'asserted', refs: i.rows.filter((r) => r.period === p).map((r) => ({ file: 0, line: r.line })) })) }); else u.push({ client: cid, market: m, period: null, currency: cur(m), findings: is.map((i) => ({ class: i.class, sku: i.sku, firstDay: i.firstDay, money: i.money, state: 'asserted', refs: i.rows.map((r) => ({ file: r.period, line: r.line })) })) }); } return u; };

test('generator is deterministic for a seed and writes no truth into inputs/', () => {
  assert.equal(readFileSync(join(dir, 'truth/truth.json'), 'utf8'), readFileSync(join(dir2, 'truth/truth.json'), 'utf8'));
  assert.equal(readFileSync(join(dir, 'inputs/manifest.json'), 'utf8').includes('moneyByPeriod'), false);
  assert.equal(existsSync(join(dir, 'inputs/truth')), false);
});
test('oracle arm scores perfectly on T1, T3, T4, T8', () => {
  const t1 = scoreT1(truth, oracleUnits(true)); assert.equal(t1.tp, t1.expected); assert.equal(t1.moneyCorrect, t1.expected); assert.equal(t1.hardFp, 0);
  const t3 = scoreT3(truth, oracleUnits(false)); assert.equal(t3.detected, t3.expected); assert.equal(t3.onsetExact, t3.expected); assert.equal(t3.hardFp, 0);
  const vals = {}; for (const [cid, c] of Object.entries(truth.clients)) vals[cid] = c.issues.reduce((a, i) => a + toEur(i.money, i.currency), 0);
  assert.equal(scoreT4(truth, vals, 10).overlap, 10); assert.equal(scoreT8(truth, oracleUnits(false)).cleanAccused, 0);
});
test('spam arm (flags a finding on every SKU of every file) is punished: false positives on clean and decoy clients', () => {
  const units = oracleUnits(false).map((u) => ({ ...u, findings: [...u.findings, ...[1, 2, 3, 4, 5, 6].map((n) => ({ class: 'unit_fee_step', sku: 'SYN-SKU-00' + n, firstDay: '2026-02-01', money: 5, state: 'review', refs: [] }))] }));
  const t8 = scoreT8(truth, units); assert.equal(t8.cleanAccused, t8.cleanClients); assert.ok(t8.decoyAccused > 0);
  assert.ok(scoreT3(truth, units).hardFp > 0);
});
test('empty arm scores zero detections and is not rewarded for silence: expected counts stay', () => {
  const t3 = scoreT3(truth, []); assert.equal(t3.detected, 0); assert.ok(t3.expected > 0);
});
test('every seeded issue has rows, a first day and money that agrees with the sum of its per-period money', () => {
  for (const c of Object.values(truth.clients)) for (const i of c.issues) { assert.ok(i.rows.length > 0); assert.ok(i.firstDay); const s = Object.values(i.moneyByPeriod).reduce((a, b) => a + b, 0); assert.ok(Math.abs(s - i.money) < 0.011, i.id); }
});
