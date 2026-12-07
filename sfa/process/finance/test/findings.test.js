// A finding is the product. These tests hold it to the contract and to the rule that a seller must be
// able to read it: what happened, the amount, the rows, what to do, and no jargon anywhere.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createFinding, validateFinding, explainFinding, renderFinding, sortFindings, integrityIssue, jargonIn } from '../findings.js';

const base = (over = {}) => ({
  rule: { id: 'FIN-TEST-01', version: '1', source: 'test' },
  kind: 'test_finding',
  title: 'An invoice has been paid in part.',
  action: 'Check whether another payment is on its way, then ask the buyer for what is still open.',
  status: 'needs_review',
  currency: 'EUR',
  amountMinor: 3500,
  direction: 'owed_to_seller',
  basis: 'observed',
  objects: [{ type: 'order', id: 'ORD-1' }],
  events: [{ eventId: 'PAY-1', type: 'payment', time: '2026-11-11', objectIds: ['INV-1'], amountMinor: 2500 }],
  rows: [{ file: 'invoices', line: 5, excerpt: 'INV-1 | due 2026-11-18 | 60.00 EUR' }],
  calculation: 'invoice 60.00 - payments 25.00 = 35.00 still open',
  confidence: 'high',
  limits: ['Counts the payments in this dataset only.'],
  ...over,
});

test('a finding carries the contract shape, with money as a decimal string', () => {
  const f = createFinding(base());
  assert.equal(f.money.amount, '35.00');
  assert.equal(f.money.currency, 'EUR');
  assert.equal(f.money.direction, 'owed_to_seller');
  assert.equal(f.money.basis, 'observed');
  assert.equal(f.status, 'needs_review');
  assert.equal(f.evidence.rows.length, 1);
  assert.equal(f.evidence.rule.id, 'FIN-TEST-01');
  assert.equal(f.evidence.confidence, 'high');
  assert.ok(Array.isArray(f.evidence.limits) && f.evidence.limits.length === 1);
  assert.match(f.id, /^fin-test-01-[0-9a-f]{8}$/);
});

test('the id is stable for the same records and different for different ones', () => {
  const a = createFinding(base());
  const b = createFinding(base());
  const c = createFinding(base({ objects: [{ type: 'order', id: 'ORD-2' }] }));
  assert.equal(a.id, b.id);
  assert.notEqual(a.id, c.id);
});

test('the four parts are rendered in the order a seller needs them', () => {
  const text = renderFinding(createFinding(base()));
  const lines = text.split('\n');
  assert.match(lines[0], /^What happened: An invoice has been paid in part\.$/);
  assert.equal(lines[1], 'Amount: 35.00 EUR');
  assert.match(lines[2], /^Document: invoices, row 5: INV-1/);
  assert.match(lines[3], /^What to do: Check whether another payment/);
  const e = explainFinding(createFinding(base()));
  assert.deepEqual(Object.keys(e), ['whatHappened', 'amount', 'documents', 'whatToDo']);
});

test('no finding without evidence rows and a calculation', () => {
  assert.throws(() => createFinding(base({ rows: [] })), (e) => e.code === 'NO_EVIDENCE_ROWS');
  assert.throws(() => createFinding(base({ calculation: '' })), (e) => e.code === 'NO_CALCULATION');
  assert.throws(() => createFinding(base({ rows: [{ file: '', line: 1, excerpt: 'x' }] })), (e) => e.code === 'EVIDENCE_ROW_NO_FILE');
  assert.throws(() => createFinding(base({ rows: [{ file: 'f', line: 1, excerpt: '' }] })), (e) => e.code === 'EVIDENCE_ROW_NO_TEXT');
});

test('money from a rate pack or an estimate can never be claimable', () => {
  assert.throws(() => createFinding(base({ basis: 'estimate', status: 'claimable' })), (e) => e.code === 'CLAIM_FROM_ESTIMATE');
  assert.throws(() => createFinding(base({ basis: 'computed_from_rate_pack', status: 'claimable' })), (e) => e.code === 'CLAIM_FROM_ESTIMATE');
  const ok = createFinding(base({ basis: 'estimate', status: 'estimate_only' }));
  assert.equal(ok.status, 'estimate_only');
  assert.throws(() => createFinding(base({ status: 'claimable', direction: 'unknown' })), (e) => e.code === 'CLAIM_NO_DIRECTION');
});

test('a finding a seller cannot act on is refused', () => {
  assert.throws(() => createFinding(base({ action: '' })), (e) => e.code === 'ACTION_MISSING');
  assert.throws(() => createFinding(base({ action: 'Review the ledger entry and fix the discrepancy.' })), (e) => e.code === 'JARGON');
  assert.throws(() => createFinding(base({ action: 'Ask the buyer for the rest within 5 days.' })), (e) => e.code === 'ACTION_HAS_NUMBER');
  assert.throws(() => createFinding(base({ title: 'A DUPLICATE_EVENT appears.' })), (e) => e.code === 'TITLE_HAS_CODE');
  assert.throws(() => createFinding(base({ title: 'One thing. Another thing.' })), (e) => e.code === 'TITLE_MORE_THAN_ONE_SENTENCE');
});

test('jargon is found by word, not by substring', () => {
  assert.deepEqual(jargonIn('The allocation was reconciled.'), ['allocation', 'reconciled']);
  assert.deepEqual(jargonIn('Allocated capital is not an allocation.'), ['allocated', 'allocation']);
  assert.deepEqual(jargonIn('The invoice was paid.'), []);
});

test('an object type the contract does not name is refused, not quietly widened', () => {
  assert.throws(() => createFinding(base({ objects: [{ type: 'payment', id: 'PAY-1' }] })), (e) => e.code === 'OBJECT_TYPE_UNKNOWN');
  const ok = createFinding(base({ objects: [], events: [{ eventId: 'PAY-1', type: 'payment', time: '', objectIds: [] }] }));
  assert.equal(ok.objects.length, 0);
});

test('a finding must name at least one record it is about', () => {
  assert.throws(() => createFinding(base({ objects: [], events: [] })), (e) => e.code === 'NOTHING_INVOLVED');
});

test('validateFinding checks a hand-built finding as strictly as one it built', () => {
  const f = createFinding(base());
  assert.equal(validateFinding(f), true);
  const broken = { ...f, evidence: { ...f.evidence, rows: [] } };
  assert.throws(() => validateFinding(broken), (e) => e.code === 'NO_EVIDENCE_ROWS');
  const badMoney = { ...f, money: { ...f.money, amount: '35.555' } };
  assert.throws(() => validateFinding(badMoney), (e) => e.code === 'MONEY_NOT_DECIMAL_STRING');
});

test('findings sort by what can be claimed first, then by money', () => {
  const big = createFinding(base({ amountMinor: 100000, status: 'needs_review', objects: [{ type: 'order', id: 'A' }] }));
  const small = createFinding(base({ amountMinor: 100, status: 'needs_review', objects: [{ type: 'order', id: 'B' }] }));
  const claim = createFinding(base({ amountMinor: 500, status: 'claimable', objects: [{ type: 'order', id: 'C' }] }));
  const info = createFinding(base({ amountMinor: 0, status: 'info', objects: [{ type: 'order', id: 'D' }] }));
  assert.deepEqual(sortFindings([small, info, big, claim]).map((f) => f.status), ['claimable', 'needs_review', 'needs_review', 'info']);
  assert.equal(sortFindings([small, big])[0].money.amount, '1000.00');
});

test('an integrity issue says what happened in plain words', () => {
  const i = integrityIssue({ code: 'DUPLICATE_EVENT_ID', message: 'Rows 4 and 9 share one record id. Both were kept.', ids: ['PAY-7'], handling: 'flagged_and_kept' });
  assert.equal(i.severity, 'warning');
  assert.equal(i.handling, 'flagged_and_kept');
  assert.throws(() => integrityIssue({ code: 'X', message: 'The ledger entry was deduplicated.' }), (e) => e.code === 'JARGON');
});
