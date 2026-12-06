// The guard for the class, not for the three cases (NS-A23, NS-A29, RNS-D1). A total that cannot be held exactly is unavailable, never a rounded
// Number. Two halves:
//   1. static: no source file may accumulate minor-unit money with a bare Number reduce, and no file may treat a missing minor as zero (`?? 0`).
//      This half fails on the next surface someone adds, which is the point.
//   2. runtime: every money-summing surface we know is called with figures whose sum crosses the safe range, and no minor field anywhere in its
//      output may come back as a Number that is not a safe integer.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { repeatProblems, clientTrend } from '../../src/office/portfolio.js';
import { proposeClosings } from '../../src/office/closing.js';

const ROOT = new URL('../../src/', import.meta.url).pathname;
function walk(dir, out = []) {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) walk(p, out); else if (p.endsWith('.js')) out.push(p);
  }
  return out;
}

test('static: no file accumulates minor-unit money in a bare Number reduce, and none counts a missing minor as zero', () => {
  const bad = [];
  for (const file of walk(ROOT)) {
    const lines = readFileSync(file, 'utf8').split('\n');
    lines.forEach((line, i) => {
      // a reduce that adds a *minor field, or that adds a money value with `?? 0` (the shape that hides an unavailable figure as zero)
      if (/\.reduce\(/.test(line) && /minor/i.test(line) && /\+\s*\(?[^)]*minor/i.test(line)) bad.push(`${file.replace(ROOT, 'src/')}:${i + 1} reduce over minor units: ${line.trim().slice(0, 120)}`);
      if (/Minor\s*\?\?\s*0|money\s*\?\?\s*0/.test(line) && !/^\s*(\/\/|\*)/.test(line)) bad.push(`${file.replace(ROOT, 'src/')}:${i + 1} missing money counted as zero: ${line.trim().slice(0, 120)}`);
    });
  }
  assert.deepEqual(bad, [], 'a money total is being accumulated outside the one summing helper:\n' + bad.join('\n'));
});

// Every number under a key that names minor units must be an exact safe integer, or null when the total is unavailable. A float or a rounded
// Number above 2^53 fails here, wherever in the shape it appears.
function badMinorFields(value, path = '', out = []) {
  if (value == null || typeof value !== 'object') return out;
  for (const [k, v] of Object.entries(value)) {
    const p = path ? path + '.' + k : k;
    if (typeof v === 'number' && /minor/i.test(k) && !Number.isSafeInteger(v)) out.push(`${p} = ${v}`);
    else if (v && typeof v === 'object') badMinorFields(v, p, out);
  }
  return out;
}

const MAXS = Number.MAX_SAFE_INTEGER;
const finding = (money, over = {}) => ({ id: 'f' + Math.random().toString(36).slice(2), rule: 'D1', marketplace: 'm', currency: 'JPY', feeLine: 'FBA', money, claimState: 'claimable', confidence: 'consistent', sku: 's', newPerUnit: 5, ...over });
const client = (id, findings, periodId = 'p1') => ({ clientId: id, periods: [{ periodId, order: 1, state: 'clean', findings }] });

test('runtime: every money-summing surface reports an unrepresentable total as unavailable, never as a rounded Number', () => {
  const surfaces = [
    ['repeatProblems', () => repeatProblems([client('A', [finding(MAXS - 10), finding(MAXS - 10)])])],
    ['repeatProblems above 2^53 in one figure', () => repeatProblems([client('A', [finding(2 ** 60)]), client('B', [finding(1)])])],
    ['clientTrend', () => clientTrend(client('A', [finding(MAXS - 10), finding(40)]))],
    ['clientTrend above 2^53 in one figure', () => clientTrend(client('A', [finding(2 ** 60), finding(5)]))],
    ['proposeClosings', () => proposeClosings({
      run: { report: { findings: [{ rule: 'D1', currency: 'JPY', orderId: 'O1', sku: 's', money: 10, claimState: 'claimable', marketplace: 'm', confidence: 'consistent', refs: [{ file: 'a', line: 1 }] }] } },
      reimbursements: { ok: true, rows: [1, 2].map((i) => ({ file: 'r', line: i, reimbursementId: 'R' + i, orderId: 'O1', sku: 's', currency: 'JPY', approvalDay: '2026-02-01', amountTotal: 4.6e15 })) },
      afterDay: '2026-01-01',
    })],
  ];
  for (const [name, run] of surfaces) {
    const out = run();
    const bad = badMinorFields(out);
    assert.deepEqual(bad, [], `${name} returned a minor total that is not an exact safe integer: ${bad.join(', ')}`);
  }
});

test('runtime: the unavailable total is flagged, not silently absent', () => {
  const r = repeatProblems([client('A', [finding(MAXS - 10)]), client('B', [finding(MAXS - 10)])]);
  const g = r[0];
  assert.equal(g.totalMinor, null);
  assert.equal(g.totalUnsafe, true);
  const t = clientTrend(client('A', [finding(MAXS - 10), finding(40)]));
  assert.ok(t.rows[0].unsafeCells.some((u) => u.currency === 'JPY' && u.rule === 'D1'));
  assert.equal(t.rows[0].byCurrency.JPY?.D1, undefined, 'a partly summed cell was left behind');
});
