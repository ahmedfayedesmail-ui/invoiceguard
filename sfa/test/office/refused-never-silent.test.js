// A figure that is not exact in minor units is refused AND said so on every surface. SYNTHETIC.
import test from 'node:test';
import assert from 'node:assert/strict';
import { proposeClosings, confirmClosing } from '../../src/office/closing.js';
import { findingsCsv } from '../../src/report/findings-csv.js';
import { caseText } from '../../src/report/evidence.js';
import { mkFinding, mkReport } from './helpers.js';
const reimb = { ok: true, rows: [
  { file: 0, line: 2, reimbursementId: 'R1', approvalDay: '2026-11-10', currency: 'EUR', sku: 'SYN-A', amountTotal: 12.5 },
  { file: 0, line: 3, reimbursementId: 'R2', approvalDay: '2026-11-11', currency: 'EUR', sku: 'SYN-A', amountTotal: 1.005 } ] };
test('NS-1 closing: a refused reimbursement row is listed in refusedRows, never counted, never silent', () => {
  const f = mkFinding({ id: 'A1', rule: 'D1', sku: 'SYN-A', currency: 'EUR', money: 12.5 });
  const p = proposeClosings({ run: { runId: 'r', report: mkReport([f]), inputs: {} }, decisions: [], reimbursements: reimb, afterDay: '2026-11-01' });
  assert.equal(p.length, 1); assert.equal(p[0].matchedTotal, 1); assert.deepEqual(p[0].refusedRows, [{ file: 0, line: 3 }]);
});
test('NS-2 findings csv: a refused amount reads "not exact", not a blank', () => {
  const f = mkFinding({ id: 'A1', rule: 'D1', currency: 'EUR', money: 1.005 });
  const csv = findingsCsv(mkReport([f]), {});
  assert.match(csv, /not exact in whole minor units/); assert.doesNotMatch(csv, /,not exact,/);
});
test('NS-3 case text: a refused amount is said to be refused, never omitted', () => {
  const f = mkFinding({ id: 'A1', rule: 'D1', currency: 'EUR', money: 1.005 });
  const t = caseText(mkReport([f]), f, null, {});
  assert.match(String(t.text ?? t), /not exact in whole minor units/);
});
import { accountingFindingsCsv } from '../../src/package/accounting-csv.js';
test('NS-4 accounting csv: a refused amount reads "not exact", not a blank', () => {
  const f = mkFinding({ id: 'A1', rule: 'D1', currency: 'EUR', money: 1.005 });
  assert.match(accountingFindingsCsv(mkReport([f]), { generatedAt: '2026-11-20T00:00:00Z', meta: { clientRef: 'c', period: 'p' } }), /not_exact/);
});
test('NS-5 closing: only refused rows gives a words-only proposal that cannot be confirmed', () => {
  const only = { ok: true, rows: [reimb.rows[1]] };
  const f = mkFinding({ id: 'A1', rule: 'D1', sku: 'SYN-A', currency: 'EUR', money: 12.5 });
  const run = { runId: 'r', report: mkReport([f]), inputs: {} };
  const p = proposeClosings({ run, decisions: [], reimbursements: only, afterDay: '2026-11-01' });
  assert.equal(p.length, 1); assert.equal(p[0].refusedOnly, true); assert.equal(p[0].matchedRows.length, 0); assert.match(p[0].text, /not exact in whole minor units/);
  assert.throws(() => confirmClosing({ decisions: {} }, { clientId: 'c', periodId: 'p', run, reimbursements: only, afterDay: '2026-11-01', findingKey: p[0].findingKey, reason: 'x', by: 'y' }), /nothing to confirm/);
});
// Estimate columns (gap c). A tiny RFC-4180 reader so the assertions read cells, not substrings.
const cells = (text) => { const rows = []; let row = [], cur = '', q = false; const t = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < t.length; i++) { const c = t[i];
    if (q) { if (c === '"') { if (t[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
    else if (c === '"') q = true; else if (c === ',') { row.push(cur); cur = ''; } else if (c === '\n') { row.push(cur); rows.push(row); row = []; cur = ''; } else if (c !== '\r') cur += c; }
  if (cur || row.length) { row.push(cur); rows.push(row); } const [h, ...b] = rows; return b.map((r) => Object.fromEntries(h.map((k, i) => [k, r[i]]))); };
const est = (extraMoney) => mkFinding({ id: 'E1', rule: 'D9', currency: 'EUR', money: null, extraMoney, claimState: 'estimate_only' });
test('NS-6 findings csv: a refused ESTIMATE leaves both estimate cells empty and says so in words; an exact one prints', () => {
  const bad = cells(findingsCsv(mkReport([est(1.005)]), {}))[0];
  assert.equal(bad.extra_money, ''); assert.equal(bad.extra_money_minor, ''); assert.match(bad.state_meaning, /The figure is not shown: an estimate figure that is not exact in whole minor units/);
  const ok = cells(findingsCsv(mkReport([est(2.5)]), {}))[0];
  assert.equal(ok.extra_money_minor, '250'); assert.doesNotMatch(ok.state_meaning, /not exact/);
});
test('NS-7 accounting csv: a refused ESTIMATE leaves the uncounted cells empty and uncounted_kind says not_exact; an exact one prints', () => {
  const o = { generatedAt: '2026-11-20T00:00:00Z', meta: { clientRef: 'c', period: 'p' } };
  const bad = cells(accountingFindingsCsv(mkReport([est(1.005)]), o))[0];
  assert.equal(bad.uncounted_amount, ''); assert.equal(bad.uncounted_amount_minor, ''); assert.equal(bad.uncounted_kind, 'not_exact');
  const ok = cells(accountingFindingsCsv(mkReport([est(2.5)]), o))[0];
  assert.equal(ok.uncounted_amount_minor, '250'); assert.notEqual(ok.uncounted_kind, 'not_exact');
});
