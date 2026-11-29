// Workstream D: the claim checklist layer. A claim is opened per charge, so every case has to stand
// on its own: the claim type, the identifiers the form asks for, what the seller must supply, and
// the stated reasons claims get rejected. Synthetic data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  nextStep, reasonCodesOf, caseText, claimChecklist, missingClaimIds, attachFor, windowConflict, CLAIM_IDS, RULE_TO_CHECKLIST,
} from '../../src/report/index.js';

const finding = (over = {}) => ({
  id: 't1', rule: 'D1', title: 'Fulfilment fee step on SYN-SKU-002', formula: 'quantity x (charged per unit - earlier per unit)',
  doesNotProve: 'This does not prove Amazon owes you money.', money: 11, currency: 'EUR', claimable: true,
  confidence: 'high', refs: [], refsTotal: 0, assumptions: ['the earlier per-unit fee is the one before the change'],
  ...over,
});

test('a case with no Amazon ID is held with a reason and says where to get the ID', () => {
  const f = finding();
  const codes = reasonCodesOf(f).map((r) => r.code);
  assert.ok(codes.includes('HELD_CLAIM_ID_MISSING'), 'a claimable case with no Transaction Item ID is held');
  const next = nextStep(f, { rank: 1 });
  assert.ok(next.missingIds.some((m) => m.label === 'Transaction Item ID'));
  const blockers = next.blockers.filter((b) => b.startsWith('HELD_CLAIM_ID_MISSING'));
  assert.ok(blockers.length, 'the blocker is stated');
  assert.ok(blockers.some((b) => /Seller Central/.test(b)), 'it says where to get it');
  const text = caseText({ ok: true, findings: [f] }, f, null, { rank: 1, nextStep: next });
  assert.ok(text.includes('Transaction Item ID'), 'the case text names the missing ID');
  assert.ok(/Seller Central/.test(text), 'and where to find it');
});

test('a case that carries its IDs is not held for them', () => {
  const f = finding({ claimIds: { transactionItemId: 'TXN-1', orderId: 'ORD-1' } });
  const labels = missingClaimIds(f).map((m) => m.label);
  assert.ok(!labels.includes('Transaction Item ID'), 'the ID the case carries is not asked for again');
  assert.ok(!labels.includes('Customer Order ID'), 'nor the order id');
  assert.ok(labels.includes('Shipment ID'));
});

test('what the seller must attach comes from the researched checklist, and it is never our data dressed as evidence', () => {
  const d3 = attachFor(finding({ rule: 'D3' }));
  assert.ok(d3.some((a) => /weight and dimensions/i.test(a)), 'the researched requirement is carried');
  assert.ok(!d3.some((a) => /evidence-\d\.csv/.test(a)), 'our own evidence file is never listed as the proof the seller supplies');
  const next = nextStep(finding({ rule: 'D3' }), { rank: 2 });
  assert.ok(next.attachBySeller.length, 'the case separates what the seller supplies');
  assert.ok(next.attach.some((a) => a.startsWith('evidence-2.csv')), 'our evidence file stays first');
  assert.ok(reasonCodesOf(finding({ rule: 'D3' })).some((r) => r.code === 'HELD_CLAIM_ATTACH'));
});

test('a window conflict shows both figures and both sources and never picks one', () => {
  const f = finding({ deadline: { date: '2026-10-01', daysLeft: 4, basis: 'window you entered', conflict: { a: { window: '90 days from the charge', source: 'claim research doc, section 2' }, b: { window: '60 days from the charge', source: 'the window you entered in the audit' } } } });
  const c = windowConflict(f);
  assert.equal(c.options.length, 2);
  const next = nextStep(f, { rank: 1 });
  assert.ok(next.blockers.some((b) => b.startsWith('HELD_CLAIM_WINDOW_CONFLICT')));
  const text = caseText({ ok: true, findings: [f] }, f, null, { rank: 1, nextStep: next });
  assert.ok(text.includes('90 days from the charge') && text.includes('60 days from the charge'), 'both windows are shown');
  assert.ok(text.includes('claim research doc, section 2') && text.includes('the window you entered in the audit'), 'both sources are shown');
  assert.ok(!/we picked|we chose|use the .* window instead/i.test(text), 'the tool does not choose between them');
});

test('the researched checklist governs the case: route, window, what the form asks for, and why claims get rejected', () => {
  const f = finding({ rule: 'D1' });
  const c = claimChecklist(f);
  assert.equal(c.loaded, true, 'the research covers a fee correction');
  assert.equal(c.id, 'us-fba-fee-weight-dimensions');
  assert.ok(/Fees Charged in Error/.test(c.route), 'the case names the route Amazon help names');
  assert.ok(/90 days/.test(c.window));
  assert.ok(c.required.some((r) => /weight and dimensions/i.test(r)));
  assert.ok(c.rejections.length >= 3, 'the stated rejection reasons are carried');
  assert.ok(c.sources.length >= 1);
  const text = caseText({ ok: true, findings: [f] }, f, null, { rank: 1, nextStep: nextStep(f, { rank: 1 }) });
  assert.ok(/Fees Charged in Error/.test(text), 'the route reaches the case text');
  assert.ok(/Stated reasons claims get rejected/.test(text));
  assert.ok(/amazon\.com\/help/.test(text), 'and the source url');
  assert.ok(!/no researched claim checklist covers this case/i.test(text));
});

test('the referral rule uses the referral research, not the fee-correction one', () => {
  const c = claimChecklist(finding({ rule: 'D5' }));
  assert.equal(c.id, 'us-referral-fee-overcharge');
  assert.ok(/research request/i.test(c.route));
  assert.ok(c.required.some((r) => /Custom Unified Transaction report/i.test(r)));
});

test('a rule the research does not cover says so instead of inventing a requirement', () => {
  const c = claimChecklist(finding({ rule: 'ZZ' }));
  assert.equal(c.loaded, false);
  assert.deepEqual(c.required, []);
  assert.ok(/no researched claim checklist covers/i.test(c.note));
  const next = nextStep(finding({ rule: 'ZZ' }), { rank: 1 });
  assert.ok(next.blockers.some((b) => b.startsWith('HELD_CLAIM_CHECKLIST_MISSING')));
});

test('every case carries the not-already-reimbursed pre-check', () => {
  for (const rule of ['D1', 'D5', 'D7', 'D9']) {
    const f = finding({ rule });
    const text = caseText({ ok: true, findings: [f] }, f, null, { rank: 1, nextStep: nextStep(f, { rank: 1 }) });
    assert.ok(/Reimbursements/.test(text), `no pre-check in the ${rule} case`);
  }
});
