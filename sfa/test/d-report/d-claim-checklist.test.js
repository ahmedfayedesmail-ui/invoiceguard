// Workstream D: the claim checklist layer. A claim is opened per charge, so every case has to stand
// on its own: the claim type, the identifiers the form asks for, what the seller must supply, and
// the stated reasons claims get rejected. Synthetic data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  nextStep, reasonCodesOf, caseText, reportMarkdown, resolveTotals, claimChecklist, missingClaimIds, attachFor, windowConflict, statedWindow, CLAIM_IDS, RULE_TO_CHECKLIST,
} from '../../src/report/index.js';
import { CLAIM_CHECKLISTS } from '../../src/report/claim-data.js';

const finding = (over = {}) => ({
  id: 't1', rule: 'D1', marketplace: 'US', title: 'Fulfilment fee step on SYN-SKU-002', formula: 'quantity x (charged per unit - earlier per unit)',
  doesNotProve: 'This does not prove Amazon owes you money.', money: 11, currency: 'EUR', claimable: true,
  confidence: 'high', refs: [], refsTotal: 0, assumptions: ['the earlier per-unit fee is the one before the change'],
  ...over,
});

test('a case with no Amazon ID is held with a reason and says where to get the ID (a rule a researched checklist covers)', () => {
  const f = finding({ rule: 'D3' });
  assert.ok(claimChecklist(f, { marketplace: 'US' }).loaded, 'vacuous: D3 on US has no researched checklist');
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

test('a fee rule with no researched checklist asks for no identifiers and says what that means', () => {
  for (const rule of ['D1', 'D2', 'D4', 'D8']) {
    const f = finding({ rule });
    assert.ok(!claimChecklist(f, { marketplace: 'US' }).loaded, `${rule} unexpectedly has a checklist`);
    assert.ok(!reasonCodesOf(f).some((r) => r.code === 'HELD_CLAIM_ID_MISSING'), `${rule} carries the ID hold`);
    const n = nextStep(f, { rank: 1, marketplace: 'US' });
    assert.equal(n.missingIds.length, 0);
    assert.ok(!n.blockers.some((b) => /Removal order ID|RMA ID|Tracking ID/.test(b)), `${rule} lists reimbursement IDs`);
    assert.ok(n.blockers.some((b) => /you will have to identify the supporting rows yourself/.test(b)), `${rule} does not say what the missing checklist means`);
  }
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
  const f = finding({ rule: 'D3' });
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
  const c = claimChecklist(finding({ rule: 'D5', category: 'Home' }));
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

test('the researched window is a stated basis with the days left, never a deadline we invented', () => {
  const f = finding({ rule: 'D3', firstDay: '2026-08-01' });
  const w = statedWindow(f, { asOf: '2026-10-20' });
  assert.equal(w.id, 'us-fba-fee-weight-dimensions');
  assert.ok(/90 days/.test(w.text));
  assert.equal(w.chargeDate, '2026-08-01');
  assert.equal(w.ageDays, 80);
  assert.equal(w.daysLeft, 10);
  assert.equal(w.latestDate, '2026-10-30');
  assert.equal(w.passed, false);
  const text = caseText({ ok: true, findings: [f] }, f, null, { rank: 1, asOf: '2026-10-20' });
  assert.ok(/Amazon's stated window: 90 days/.test(text), 'the window is quoted with its source');
  assert.ok(/10 day\(s\) remain/.test(text), 'the days left are stated');
  assert.ok(/Calculated from Amazon's stated window, not a deadline Amazon confirmed/.test(text), 'and labelled as calculated');
  assert.ok(/Confirm in Seller Central before relying on this date/.test(text), 'and the seller is told to confirm it');
});

test('without a reference date the case states the window and the charge date, and computes no deadline', () => {
  const f = finding({ rule: 'D3', firstDay: '2026-08-01' });
  const w = statedWindow(f, {});
  assert.equal(w.daysLeft, null);
  assert.equal(w.asOf, null);
  const text = caseText({ ok: true, findings: [f] }, f, null, { rank: 1 });
  assert.ok(/Days remaining need a reference date/.test(text));
  assert.ok(!/day\(s\) remain/.test(text));
});

test('a conflicted window type never becomes a stated basis', () => {
  for (const id of ['us-safet-seller-fulfilled', 'us-fba-warehouse-lost-damaged', 'us-removal-order-discrepancy']) {
    const f = finding({ rule: 'D1', checklistId: id, firstDay: '2026-08-01' });
    assert.equal(statedWindow(f, { asOf: '2026-10-20' }), null, `${id} must not produce a deadline`);
    const next = nextStep(f, { rank: 1, asOf: '2026-10-20' });
    assert.ok(next.conflict, `${id} shows the conflict instead`);
    assert.equal(next.statedWindow, null);
  }
});

test('a duplicate-charge case carries the researched rejection reason verbatim', () => {
  const f = finding({ rule: 'D3', checklistId: 'us-fba-fee-weight-dimensions' });
  const next = nextStep(f, { rank: 1 });
  assert.ok(/second claim for the same fee charge/i.test(next.duplicateWarning ?? ''), 'the reason is carried verbatim');
  const text = caseText({ ok: true, findings: [f] }, f, null, { rank: 1, nextStep: next });
  assert.ok(/Amazon states a claim like this is declined: .*second claim for the same fee charge/i.test(text));
});

test('S-11: a crafted SKU or title cannot carry a link, an address or a URL into the case', () => {
  const evil = 'SYN[click](https://x.invalid/a) mail@x.invalid https://y.invalid';
  const f = finding({ sku: evil, title: `Fee step on ${evil}` });
  const text = caseText({ ok: true, findings: [f] }, f, null, { rank: 3 });
  assert.ok(!/x\.invalid|y\.invalid/.test(text), 'no link from the file survives');
  assert.ok(!/mail@x\.invalid/.test(text), 'no e-mail address survives');
  assert.ok(!/\]\(/.test(text), 'no markdown link survives');
  const skuLine = text.split('\n').find((l) => l.startsWith('SKU: '));
  assert.ok(/^SKU: ([A-Za-z0-9][A-Za-z0-9._:-]*|\[SKU with unusual characters, see evidence-3\.csv\])$/.test(skuLine), 'the SKU line is either a plain SKU or a pointer to the rows: ' + skuLine);
  const odd = finding({ sku: 'SKU<script>alert(1)</script>' });
  const oddText = caseText({ ok: true, findings: [odd] }, odd, null, { rank: 4 });
  assert.ok(oddText.includes('[SKU with unusual characters, see evidence-4.csv]'), 'a SKU that stays odd becomes a pointer to the rows');
  const paste = nextStep(f, { rank: 3 }).paste;
  assert.ok(!/x\.invalid|y\.invalid/.test(paste) && !/mail@x\.invalid/.test(paste) && !/\]\(/.test(paste), 'the paste text is clean too');
  const md = reportMarkdown({ ok: true, findings: [f], health: {} }, { totals: resolveTotals({ findings: [f] }) });
  assert.ok(!/x\.invalid|y\.invalid/.test(md) && !/mail@x\.invalid/.test(md), 'report.md carries no live link from a file field');
});

test('a case never names the seller own file; the real name stays in the manifest and the evidence CSV', () => {
  const f = finding({ rule: 'D1' });
  const next = nextStep(f, { rank: 1, fileNames: ['acme-llc-q3-settlement.txt'] });
  assert.ok(next.attach.some((a) => /your uploaded file 1 \(listed in MANIFEST\.txt with its SHA-256\)/.test(a)), 'the case refers to the file neutrally');
  assert.ok(!next.attach.some((a) => a.includes('acme-llc-q3')), 'the seller file name is not in the case');
  const text = caseText({ ok: true, findings: [f] }, f, null, { rank: 1, nextStep: next });
  assert.ok(!text.includes('acme-llc-q3'));
});

test('a held case never reads as claimable: every hold says the case cannot be submitted yet', () => {
  const f = finding({ rule: 'D3', firstDay: '2026-08-01' });
  const text = caseText({ ok: true, findings: [f] }, f, null, { rank: 1, asOf: '2026-10-20' });
  const holds = text.split('\n').filter((l) => l.includes('HELD_CLAIM_'));
  assert.ok(holds.length >= 2, 'the case carries its holds');
  for (const h of holds) assert.ok(/cannot be submitted|cannot be dated/.test(h), 'a hold must say the case is not submittable: ' + h.slice(0, 120));
});

test('(marketplace, rule) picks the pack: a fee step, a pattern, a listing and a duplicate get no wrong-weight checklist', () => {
  for (const rule of ['D1', 'D2', 'D4', 'D7', 'D8']) {
    const c = claimChecklist(finding({ rule }));
    assert.equal(c.loaded, false, `${rule} must not borrow the weight-and-dimensions pack`);
    assert.deepEqual(c.required, []);
    assert.ok(/No researched claim checklist covers rule/i.test(c.note), c.note);
    const next = nextStep(finding({ rule }), { rank: 1 });
    assert.deepEqual(next.attachBySeller, [], `${rule}: nothing is asked of the seller from a pack that does not apply`);
    assert.ok(next.blockers.some((b) => b.startsWith('HELD_CLAIM_CHECKLIST_MISSING')));
  }
  assert.equal(claimChecklist(finding({ rule: 'D3' })).id, 'us-fba-fee-weight-dimensions');
  assert.equal(claimChecklist(finding({ rule: 'D9' })).id, 'us-fba-fee-weight-dimensions');
  assert.equal(claimChecklist(finding({ rule: 'D5', category: 'Home' })).id, 'us-referral-fee-overcharge');
  assert.equal(claimChecklist(finding({ rule: 'D5' })).loaded, false, 'no category, no referral pack');
  assert.equal(claimChecklist(finding({ rule: 'D5' })).id, null);
});

test('D6 shows the researched surcharge schedule for its store and is not a claim', () => {
  const us = claimChecklist(finding({ rule: 'D6', marketplace: 'US' }));
  assert.equal(us.loaded, false);
  assert.ok(us.windowOnly.lines.some((l) => /3\.5%/.test(l)), us.windowOnly.lines.join('|'));
  const es = claimChecklist(finding({ rule: 'D6', marketplace: 'ES' }));
  assert.ok(es.windowOnly.lines.some((l) => /2026-11-02/.test(l)) && !es.windowOnly.lines.some((l) => /3\.5%/.test(l)));
});

test('a Spanish or German finding never gets a US checklist, and a tape-measure photo is never asked of them', () => {
  for (const marketplace of ['ES', 'DE']) {
    for (const rule of ['D1', 'D3', 'D5', 'D9']) {
      const f = finding({ rule, marketplace, category: 'Home' });
      const c = claimChecklist(f);
      assert.equal(c.loaded, false, `${rule} on ${marketplace}`);
      assert.deepEqual(c.required, []);
      const next = nextStep(f, { rank: 1 });
      const text = caseText({ ok: true, findings: [f] }, f, null, { rank: 1, nextStep: next });
      const deTape = marketplace === 'DE' && (rule === 'D3' || rule === 'D9'); // R: certified dimensions policy applies to .de only
      assert.ok(deTape || !/tape measure|scale|Shipment IDs and FNSKUs|Custom Unified Transaction/i.test(text + JSON.stringify(next.attachBySeller)), `${rule} ${marketplace} shows a US document`);
      assert.ok(/not researched|No researched claim checklist covers|come only from what was found/i.test(c.note), c.note);
    }
  }
  assert.equal(claimChecklist(finding({ rule: 'D3', marketplace: undefined })).loaded, false, 'an unknown marketplace is not guessed');
});

test('EU windows come from R\'s candidates: every candidate listed, none chosen, no US window, no document list', () => {
  for (const id of ['us-fba-warehouse-lost-damaged', 'us-fba-customer-return-not-received', 'us-removal-order-discrepancy']) {
    const f = finding({ rule: 'D3', checklistId: id, marketplace: 'ES' });
    const c = claimChecklist(f);
    assert.equal(c.loaded, false);
    assert.ok(c.windowOnly.windows.length >= 1 && c.windowOnly.windows.every((w) => w.source.startsWith('https://')), id);
    const text = c.windowOnly.lines.join('\n');
    assert.ok(/sources disagree/.test(text) && /seller forum post/.test(text));
    assert.ok(!/Amazon (says|requires)/i.test(text));
    assert.deepEqual(c.required, []);
    assert.equal(statedWindow(f, { asOf: '2026-10-20' }), null, 'no deadline is computed from it');
  }
  const st = claimChecklist(finding({ rule: 'D3', checklistId: 'us-safet-seller-fulfilled', marketplace: 'ES' })).windowOnly;
  assert.ok(st.windows.some((w) => w.maxDays === 60) && st.windows.some((w) => w.maxDays === 7), 'the 60 vs 7 conflict is shown as both');
  assert.ok(st.lines.some((l) => /do not guarantee approval/.test(l)));
  const none = claimChecklist(finding({ rule: 'D3', checklistId: 'us-safet-seller-fulfilled', marketplace: 'XX' }));
  assert.equal(none.windowOnly, null);
});
