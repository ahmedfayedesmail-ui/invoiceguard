// Workstream D: the claim checklist layer. A claim is opened per charge, so every case has to stand
// on its own: the claim type, the identifiers the form asks for, what the seller must supply, and
// the stated reasons claims get rejected. Synthetic data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  nextStep, reasonCodesOf, caseText, reportMarkdown, resolveTotals, claimChecklist, attachFor, windowConflict, statedWindow, RULE_TO_CHECKLIST,
} from '../../src/report/index.js';
import { CLAIM_CHECKLISTS } from '../../src/report/claim-data.js';

const finding = (over = {}) => ({
  id: 't1', rule: 'D1', marketplace: 'Amazon.com', title: 'Fulfilment fee step on SYN-SKU-002', formula: 'quantity x (charged per unit - earlier per unit)',
  doesNotProve: 'This does not prove Amazon owes you money.', money: 11, currency: 'EUR', claimable: true,
  confidence: 'high', refs: [], refsTotal: 0, assumptions: ['the earlier per-unit fee is the one before the change'],
  ...over,
});

test('a US weight and dimensions case is held for the fee report it needs, in words, and for no ID', () => {
  for (const rule of ['D1', 'D3']) { // D9 is an estimate (not claimable), so it is never held for filing
    const f = finding({ rule });
    assert.ok(claimChecklist(f, { marketplace: 'Amazon.com' }).loaded, `vacuous: ${rule} on US has no checklist`);
    const hold = reasonCodesOf(f).find((r) => r.code === 'HELD_CLAIM_REPORT_MISSING');
    assert.ok(hold, `${rule}: a claimable case that needs the fee report's weight and dimensions is held`);
    assert.match(hold.text, /^To move this out of needs review, add your FBA Fee Preview report for the same store\. Amazon asks for the weight and dimension data used in the fee, and your settlement file does not have it\.$/);
    const next = nextStep(f, { rank: 1 });
    assert.ok(next.blockers.some((b) => /HELD_CLAIM_REPORT_MISSING/.test(b) || /add your FBA Fee Preview report/.test(b)), 'the blocker is stated');
    assert.ok(!('missingIds' in next), 'there is no ID path');
  }
});

test('a rule with no stated claim requirement is not held and says the requirements are not stated', () => {
  for (const rule of ['D2', 'D4', 'D6', 'D8', 'D4', 'D5']) {
    const f = finding({ rule, marketplace: rule === 'D4' || rule === 'D5' ? 'ES' : 'Amazon.com' });
    assert.ok(!claimChecklist(f).loaded, `${rule} unexpectedly has a checklist`);
    assert.ok(!reasonCodesOf(f).some((r) => /^HELD_CLAIM_(REPORT|ID)/.test(r.code)), `${rule} is held`);
    const n = nextStep(f, { rank: 1, marketplace: f.marketplace });
    assert.ok(!n.blockers.some((b) => /HELD_CLAIM_CHECKLIST_MISSING/.test(b)), `${rule}: a limit on what we know is not a block`);
    if (rule === 'D4') assert.equal(claimChecklist(f).windowOnly ?? null, null, `${rule} ${f.marketplace}: no window or document list is borrowed where none is published`);
    if (rule !== 'D5') {
      if (f.marketplace === 'ES') assert.match(n.checklist.note, /We have not verified how to file this on the ES marketplace/);
      else {
        assert.match(n.checklist.note, /The claim requirements for this finding are not stated here: we could not find a documented way to claim it\./);
        assert.match(n.checklist.note, /a limit on what we know, not a finding that the charge is fine/);
      }
    } else assert.match(n.checklist.note, /We have not verified how to file this on the ES marketplace/);
  }
});

test('the live-page statements: 90 days from the earliest charge, the three checks left to the seller, and what Amazon reimburses', () => {
  const f = finding({ rule: 'D3', checklistId: 'us-fba-fee-weight-dimensions', firstDay: '2026-08-01' });
  const n = nextStep(f, { rank: 1, asOf: '2026-10-20' });
  const text = caseText({ ok: true, findings: [f] }, f, null, { rank: 1, nextStep: n, asOf: '2026-10-20' });
  assert.ok(!/ends on 2026-10-30|counted from it/.test(n.deadlineText), 'no end date is computed from a window read from an unquoted excerpt');
  assert.match(text, /Open a research request with Selling Partner Support, type "remeasure"/);
  assert.match(text, /Amazon reimburses only fees it confirms were charged on inaccurate weight or dimensions/);
  assert.match(text, /Confirm the current rules in Seller Central/);
  for (const c of ['monthly remeasurement request limit has not been exceeded', 'at least one unit is in a fulfilment centre', 'not already been remeasured twice in the past 60 days']) assert.ok(text.includes(c), `the case does not tell the seller to check: ${c}`);
  assert.match(text, /this report does not say the product is eligible/);
  // what the forum posts said is not stated as what the form asks for
  assert.ok(!/ASIN|FNSKU|Shipment ID|photo|which value you believe/i.test(text), 'a forum-sourced item is presented as a form requirement');
});

test('no D1 to D9 output names an ID to obtain, in any marketplace', () => {
  const banned = /Transaction Item ID|Order ID|Shipment ID|Removal Order ID|RMA ID|Tracking ID|FNSKU|ASIN|Customer Order ID/i;
  for (const marketplace of ['US', 'DE', 'ES', undefined]) {
    for (const rule of ['D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'D8', 'D9']) {
      const f = finding({ rule, marketplace, category: 'Home' });
      const n = nextStep(f, { rank: 1 });
      const text = caseText({ ok: true, findings: [f] }, f, null, { rank: 1, nextStep: n, asOf: '2026-10-20' });
      const md = reportMarkdown({ ok: true, findings: [f], totals: undefined }, {});
      assert.ok(!banned.test(text), `${rule} ${marketplace}: case text names an ID: ${(banned.exec(text) ?? [])[0]}`);
      assert.ok(!banned.test(md.split('## Findings')[1] ?? md), `${rule} ${marketplace}: report.md names an ID: ${(banned.exec(md) ?? [])[0]}`);
      assert.ok(!banned.test(JSON.stringify(n.blockers)), `${rule} ${marketplace}: a blocker names an ID`);
    }
  }
});

test('ES and DE: no route, document list, action or attach list for the whole finding; one line says we have not verified how to file it', () => {
  const textOf = (rule, marketplace) => {
    const f = finding({ rule, marketplace });
    const n = nextStep(f, { rank: 1 });
    return { f, text: caseText({ ok: true, findings: [f] }, f, null, { rank: 1, nextStep: n, asOf: '2026-10-20' }), n };
  };
  for (const marketplace of ['DE', 'ES']) {
    for (const rule of ['D1', 'D3', 'D9']) {
      const { f, text, n } = textOf(rule, marketplace);
      assert.ok(!/90 days|Monthly Storage Fees|GL7U4JFSDXUTQAJ|sellercentral\.amazon\.com|Selling Partner Support|matching fee report|Aged Inventory/i.test(text), `${rule} ${marketplace} carries US claim-form text`);
      assert.ok(!reasonCodesOf(f).some((r) => r.code === 'HELD_CLAIM_REPORT_MISSING'), `${rule} ${marketplace} is held for a US report`);
      assert.equal(n.statedWindow, null, `${rule} ${marketplace}: a deadline was computed`);
      assert.ok(text.includes(`We have not verified how to file this on the ${marketplace} marketplace`), `${rule} ${marketplace}: the honest line is missing`);
      const routeText = rule === 'D1' ? text.split('\n').filter((l) => !/^Next step:/.test(l)).join('\n') : text; // D1 on an EU store carries the approved hedged next-step sentence (test/final-review/d1-eu-wording.test.js); the rest of the text must still print no route
      assert.ok(!/remeasure|erneut messen|Where to open this claim|What to ask for|Attach from this bundle|The form asks for|Documents:|appeal/i.test(routeText), `${rule} ${marketplace}: a route, action or list is printed`);
      assert.equal(n.claimType, null); assert.deepEqual(n.attach, []); assert.deepEqual(n.attachBySeller, []);
      assert.match(text, /We have not confirmed a deadline for this claim/, `${rule} ${marketplace}: the unconfirmed-deadline sentence is missing`);
    }
  }
});

test('what the seller must attach comes from the researched checklist, and it is never our data dressed as evidence', () => {
  const d3 = attachFor(finding({ rule: 'D3' }));
  assert.ok(d3.some((a) => /weight and dimension data/i.test(a)), 'the fee report the page names is carried');
  assert.ok(!d3.some((a) => /^Review the dimensions/.test(a)), 'a step the seller does is not an attachment');
  assert.ok(!d3.some((a) => /evidence-\d\.csv/.test(a)), 'our own evidence file is never listed as the proof the seller supplies');
  const next = nextStep(finding({ rule: 'D3' }), { rank: 2 });
  assert.ok(next.attachBySeller.length, 'the case separates what the seller supplies');
  assert.ok(next.attach.some((a) => a.startsWith('evidence-2.csv')), 'our evidence file stays first');
  assert.ok(reasonCodesOf(finding({ rule: 'D3' })).some((r) => r.code === 'HELD_CLAIM_REPORT_MISSING'));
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
  const f = finding({ rule: 'D3', checklistId: 'us-fba-fee-weight-dimensions' });
  const c = claimChecklist(f);
  assert.equal(c.loaded, true, 'the research covers a fee correction');
  assert.equal(c.id, 'us-fba-weight-dimensions-page');
  assert.ok(/Selling Partner Support/.test(c.route), 'the case names the route the page names');
  assert.ok(/90 days/.test(c.window));
  assert.ok(c.required.some((r) => /weight and dimension data/i.test(r)));
  assert.ok(c.rejections.some((r) => r.tag === 'duplicate_fee_claim' && r.text.length > 10 && r.amazonDecides === false), 'the tagged rejection reason is carried as R\'s entry');
  assert.ok(c.sources.length >= 1);
  const text = caseText({ ok: true, findings: [f] }, f, null, { rank: 1, nextStep: nextStep(f, { rank: 1 }) });
  assert.ok(/Selling Partner Support/.test(text), 'the route reaches the case text');
  assert.ok(/Stated reasons claims get rejected/.test(text));
  assert.ok(/sellercentral\.amazon\.com\/help/.test(text), 'and the source url');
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
  assert.ok(!next.blockers.some((b) => b.startsWith('HELD_CLAIM_CHECKLIST_MISSING')), 'not stated is a limit, not a block');
  assert.match(next.checklist.note, /not stated here/);
});

test('every case carries the not-already-reimbursed pre-check', () => {
  for (const rule of ['D1', 'D5', 'D7', 'D9']) {
    const f = finding({ rule });
    const text = caseText({ ok: true, findings: [f] }, f, null, { rank: 1, nextStep: nextStep(f, { rank: 1 }) });
    assert.ok(/Reimbursements/.test(text), `no pre-check in the ${rule} case`);
  }
});

test('a window read from an undated search excerpt is stated with how it was read, and no end date is computed from it', () => {
  const f = finding({ rule: 'D3', checklistId: 'us-fba-fee-weight-dimensions', firstDay: '2026-08-01' });
  const w = statedWindow(f, { asOf: '2026-10-20' });
  assert.equal(w.id, 'us-fba-weight-dimensions-page');
  assert.ok(/90 days/.test(w.text) && /search excerpt of the Amazon help page, undated, and not confirmed by a quoted sentence/.test(w.text));
  assert.equal(w.chargeDate, '2026-08-01'); assert.equal(w.latestDate, null); assert.equal(w.earliestDate, null);
  for (const k of ['ageDays', 'daysLeft', 'passed', 'asOf']) assert.ok(!(k in w), `no ${k}: a day count is never produced`);
  const text = caseText({ ok: true, findings: [f] }, f, null, { rank: 1, asOf: '2026-10-20' });
  assert.ok(/Amazon's stated window: 90 days/.test(text) && /not confirmed by a quoted sentence/.test(text), 'the window is stated with how it was read');
  assert.ok(!/2026-10-30|\bremain\b/i.test(text), 'no computed end date, no countdown');
  assert.ok(/No end date is calculated for it here; confirm the window in Seller Central/.test(text));
});

test('with or without a reference date the case states the window and the charge date, and prints no day count', () => {
  const f = finding({ rule: 'D3', checklistId: 'us-fba-fee-weight-dimensions', firstDay: '2026-08-01' });
  const w = statedWindow(f, {});
  assert.ok(!('daysLeft' in w));
  const text = caseText({ ok: true, findings: [f] }, f, null, { rank: 1 });
  assert.ok(!/days? (left|remain)/.test(text));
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
  const f = finding({ rule: 'D2', checklistId: 'us-fba-fee-weight-dimensions' }); // the shipped data pack, read as R wrote it
  const next = nextStep(f, { rank: 1 });
  assert.equal(next.duplicateWarning?.tag, 'duplicate_fee_claim', 'the warning is chosen by R\'s tag');
  const text = caseText({ ok: true, findings: [f] }, f, null, { rank: 1, nextStep: next });
  assert.ok(text.includes('Amazon states a claim like this is declined: ' + next.duplicateWarning.text), 'R\'s sentence is printed as it is');
});

test('S-11: a crafted SKU or title cannot carry a link, an address or a URL into the case', () => {
  const evil = 'SYN[click](https://x.invalid/a) mail@x.invalid https://y.invalid';
  const f = finding({ sku: evil, title: `Fee step on ${evil}` });
  const text = caseText({ ok: true, findings: [f] }, f, null, { rank: 3 });
  assert.ok(!/x\.invalid|y\.invalid/.test(text), 'no link from the file survives');
  assert.ok(!/mail@x\.invalid/.test(text), 'no e-mail address survives');
  assert.ok(!/\]\(/.test(text), 'no markdown link survives');
  const skuLine = text.split('\n').find((l) => l.startsWith('SKU: '));
  assert.ok(/^SKU: ([A-Za-z0-9][A-Za-z0-9._:-]*|SKU 3)$/.test(skuLine), 'the SKU line is either a plain SKU or a positional SKU: ' + skuLine);
  const odd = finding({ sku: 'SKU<script>alert(1)</script>' });
  const oddText = caseText({ ok: true, findings: [odd] }, odd, null, { rank: 4 });
  assert.ok(oddText.includes('SKU 4'), 'a SKU that stays odd becomes a positional SKU');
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
  const f = finding({ rule: 'D3', checklistId: 'us-fba-fee-weight-dimensions', firstDay: '2026-08-01' });
  const text = caseText({ ok: true, findings: [f] }, f, null, { rank: 1, asOf: '2026-10-20' });
  const holds = text.split('\n').filter((l) => l.includes('Held: ')); // a held code is never printed; the line starts "Held:" and carries the hold's own sentence
  assert.ok(!text.includes('HELD_CLAIM_'), 'no raw held code in the case text');
  assert.ok(holds.length >= 2, 'the case carries its holds');
  for (const h of holds) assert.ok(/cannot be submitted|cannot be dated|cannot file this yet|needs review/.test(h), 'a hold must say the case is not submittable: ' + h.slice(0, 120));
});

test('(marketplace, rule) picks the pack: a fee step, a pattern, a listing and a duplicate get no wrong-weight checklist', () => {
  for (const rule of ['D2', 'D4', 'D7', 'D8']) {
    const c = claimChecklist(finding({ rule }));
    assert.equal(c.loaded, false, `${rule} must not borrow the weight-and-dimensions pack`);
    assert.deepEqual(c.required, []);
    // Decision 2 (parent, 22:38): the note names the check in words from RULE_LABELS, not by its code. The old assertion pinned the
    // words "covers rule"; it still checks the same thing (a note that says so rather than an invented checklist) and now also checks
    // that the code is gone from the client text.
    assert.match(c.note, /No researched claim checklist covers .+ yet/i, c.note);
    assert.ok(!/covers rule/i.test(c.note), `the client text still carries the code: ${c.note}`);
    const next = nextStep(finding({ rule }), { rank: 1 });
    assert.deepEqual(next.attachBySeller, [], `${rule}: nothing is asked of the seller from a pack that does not apply`);
    assert.ok(!next.blockers.some((b) => b.startsWith('HELD_CLAIM_CHECKLIST_MISSING')), 'not stated is a limit, not a block');
  }
  for (const rule of ['D1', 'D3', 'D9']) assert.equal(claimChecklist(finding({ rule })).id, 'us-fba-weight-dimensions-page');
  assert.equal(claimChecklist(finding({ rule: 'D5', category: 'Home' })).id, 'us-referral-fee-overcharge');
  assert.equal(claimChecklist(finding({ rule: 'D5' })).loaded, false, 'no category, no referral pack');
  assert.equal(claimChecklist(finding({ rule: 'D5' })).id, null);
});

test('D6 shows the researched surcharge schedule for its store and is not a claim', () => {
  const us = claimChecklist(finding({ rule: 'D6', marketplace: 'Amazon.com' }));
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
      assert.equal(c.id, null, `${rule} on ${marketplace} got a pack`);
      assert.deepEqual(c.required, []);
      const next = nextStep(f, { rank: 1 });
      const text = caseText({ ok: true, findings: [f] }, f, null, { rank: 1, nextStep: next });
      assert.ok(!/tape measure|scale|Shipment IDs and FNSKUs|Custom Unified Transaction/i.test(text + JSON.stringify(next.attachBySeller)), `${rule} ${marketplace} shows a US document`);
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
    assert.ok(/sources disagree/.test(text) && /forum post/.test(text));
    assert.ok(!/Amazon (says|requires)/i.test(text));
    assert.deepEqual(c.required, []);
    assert.equal(statedWindow(f, { asOf: '2026-10-20' }), null, 'no deadline is computed from it');
  }
  const st = claimChecklist(finding({ rule: 'D3', checklistId: 'us-safet-seller-fulfilled', marketplace: 'ES' })).windowOnly;
  assert.ok(st.windows.some((w) => w.maxDays === 60) && st.windows.some((w) => w.maxDays === 7), 'the 60 vs 7 conflict is shown as both');
  assert.ok(!st.lines.some((l) => /^(Documents|Actions|Route|Not eligible):/.test(l)), 'no document list, action or route for ES');
  const none = claimChecklist(finding({ rule: 'D3', checklistId: 'us-safet-seller-fulfilled', marketplace: 'XX' }));
  assert.equal(none.windowOnly, null);
});

test('a ready figure in a store with no confirmed deadline says so in the same block; the US one does not', () => {
  const sent = /The amount is in your file\. We found no deadline in Amazon's published policy for your store, though one may exist\. Act promptly if you pursue it\./;
  for (const m of ['ES', 'DE']) {
    const f = finding({ marketplace: m });
    const md = reportMarkdown({ ok: true, findings: [f], claimable: { money: 11, minor: 1100, count: 1 }, totalsByCurrency: { EUR: 11 } }, {});
    assert.ok(!md.split('\n').some((l) => /^- EUR: .*you can ask Amazon about/.test(l)), `${m}: a store with no verified route shows money as something to ask about`);
    assert.match(caseText({ ok: true, findings: [f] }, { ...f, filingState: 'ready', deadlineUnconfirmed: true }, null, { rank: 1 }), sent);
  }
  const us = finding({ marketplace: 'Amazon.com', reasons: [] });
  assert.ok(!sent.test(reportMarkdown({ ok: true, findings: [us], claimable: { money: 11, minor: 1100, count: 1 }, totalsByCurrency: { EUR: 11 } }, {})), 'a US finding carries the 90-day window, not this sentence');
});

test('window status: only agreed and single_source are settled; conflict, unassessed and no_window state no deadline, each in its own words', () => {
  const base = { checklists: [{ id: 'x1', title: 'T', marketplace: 'US (test)', claimType: 'route', window: 'whatever the text says', required: [], recommended: [], rejection: [], sources: ['https://s.invalid'] }] };
  const run = (windowStatus, window) => { const checklists = [{ ...base.checklists[0], windowStatus, window: window ?? base.checklists[0].window }]; const f = finding({ rule: 'D1', checklistId: 'x1', firstDay: '2026-08-01', marketplace: 'Amazon.com' }); return { c: claimChecklist(f, { checklists, marketplace: 'Amazon.com' }), conflict: windowConflict(f, { checklists, marketplace: 'Amazon.com' }) }; };
  assert.equal(run('agreed').conflict, null);
  assert.equal(run('single_source').conflict, null);
  const texts = new Set();
  for (const st of ['conflict', 'unassessed', 'no_window']) { const r = run(st, 'CONFLICT but this word must not matter'); assert.equal(r.conflict.status, st); texts.add(r.conflict.text); assert.equal(r.conflict.holds, st !== 'no_window'); assert.ok(r.conflict.options[0].window.includes('must not matter')); }
  assert.equal(texts.size, 3, 'three distinct wordings');
  // the word CONFLICT in the text of a settled window does not make it a conflict
  assert.equal(run('agreed', 'CONFLICT in the text only').conflict, null);
  // a missing or unknown status is unassessed, never settled
  assert.equal(run(undefined).conflict.status, 'unassessed');
  assert.equal(run('banana').conflict.status, 'unassessed');
  assert.ok(!/no deadline applies|is safe/i.test(run('unassessed').conflict.text.replace(/not a sign that there is none|not a statement that no deadline applies/g, '')));
});

test('a UK inbound finding never carries the US 9-month window, in the checklist, the next step or the case text', () => {
  const f = finding({ rule: 'D1', checklistId: 'us-inbound-shipment-discrepancy', marketplace: 'UK', money: 10, currency: 'GBP', firstDay: '2026-03-01' });
  assert.equal(claimChecklist(f).loaded, false);
  const next = nextStep(f, { rank: 1, asOf: '2026-10-01' });
  assert.equal(next.statedWindow, null);
  const text = caseText({ ok: true, findings: [f] }, f, null, { rank: 1, nextStep: next });
  assert.ok(!/9 months|nine months|\b274\b/i.test(JSON.stringify(next) + text), 'no US inbound figure on a UK finding');
});

import { EU_CHECKLISTS as _EUC } from '../../src/report/eu-data.js';
import { CLAIM_CHECKLISTS as _USC } from '../../src/report/claim-data.js';
test('R\'s windowStatusReason is shown whole beside an unsettled window, in the case text; a missing reason is said, not skipped', () => {
  const f = finding({ rule: 'D1', checklistId: 'us-fba-warehouse-lost-damaged', marketplace: 'Amazon.com', firstDay: '2026-08-01' });
  const reason = _USC.find((c) => c.id === 'us-fba-warehouse-lost-damaged').windowStatusReason;
  assert.ok(reason && reason.length > 40, 'R supplies a reason');
  const next = nextStep(f, { rank: 1 });
  const text = caseText({ ok: true, findings: [f] }, f, null, { rank: 1, nextStep: next });
  assert.ok(text.includes(reason), 'the reason is printed as R wrote it');
  const none = [{ id: 'x1', title: 'T', marketplace: 'US (test)', claimType: 'r', window: 'w', windowStatus: 'conflict', required: [], recommended: [], rejection: [], sources: ['https://s.invalid'] }];
  const g = finding({ rule: 'D1', checklistId: 'x1', marketplace: 'Amazon.com', firstDay: '2026-08-01' });
  const n2 = nextStep(g, { rank: 1, checklists: none });
  const t2 = caseText({ ok: true, findings: [g] }, g, null, { rank: 1, nextStep: n2 });
  assert.match(t2, /We hold no explanation for this window status/);
});
test('the ES and UK window lines carry R\'s reason for the entry, and say so when there is none', () => {
  const es = claimChecklist(finding({ rule: 'D3', checklistId: 'us-fba-warehouse-lost-damaged', marketplace: 'ES' })).windowOnly.lines.join('\n');
  const esReason = _EUC.checklists.find((c) => c.claimType === 'fba-warehouse-lost-damaged' && c.marketplace === 'ES').windowStatusReason;
  assert.ok(es.includes(esReason));
  const uk = claimChecklist(finding({ rule: 'D3', checklistId: 'us-inbound-shipment-discrepancy', marketplace: 'UK' })).windowOnly.lines.join('\n');
  assert.ok(uk.includes(_EUC.checklists.find((c) => c.claimType === 'us-inbound-shipment-discrepancy (EU)' && c.marketplace === 'UK').windowStatusReason));
  const it = claimChecklist(finding({ rule: 'D3', checklistId: 'us-fba-warehouse-lost-damaged', marketplace: 'IT' })).windowOnly?.lines.join('\n') ?? '';
  assert.ok(!it || /We hold no explanation|Why these windows/.test(it));
});

import { FORM_PACK as _FP } from '../../src/report/claim-form.js';
test('the weight and dimensions pack takes its rejection entry and window status from R\'s checklist by tag and id, so it cannot become a second source of truth', () => {
  const r = _USC.find((c) => c.id === 'us-fba-fee-weight-dimensions');
  assert.deepEqual(_FP.rejection, r.rejection.filter((x) => x.tag === 'duplicate_fee_claim'));
  assert.ok(_FP.rejection.length === 1, 'R tags exactly one entry for this claim');
  assert.equal(_FP.windowStatus, r.windowStatus);
});

test('D1, D3 and D9 chosen by the rule have no window of their own: no stated window, no computed date, no deadline sentence; the pack window shows only inside the conditional sentence, with how it was read', () => {
  for (const rule of ['D1', 'D3', 'D9']) {
    const f = finding({ rule, firstDay: '2026-08-01' });
    const c = claimChecklist(f);
    assert.ok(c.loaded && c.conditional, `vacuous: ${rule} has no conditional`);
    assert.equal(c.window, '', `${rule}: the window is a field of its own`); assert.equal(c.windowReason, '');
    assert.equal(statedWindow(f, { asOf: '2026-10-20' }), null, `${rule}: a stated window`);
    const n = nextStep(f, { rank: 1, asOf: '2026-10-20' });
    assert.ok(!/90|2026-10-30|Amazon's page for this claim gives/.test(n.deadlineText), `${rule}: ${n.deadlineText}`);
    assert.equal(n.statedWindow, null);
    assert.ok(c.conditional.includes('If that route applies, the window the research recorded for it is:'), `${rule}: window not in the conditional sentence`);
    assert.ok(c.conditional.includes('read from a search excerpt of the Amazon help page, undated, and not confirmed by a quoted sentence'), `${rule}: how it was read`);
  }
  // an explicit pack (not chosen by the rule) keeps its own window
  assert.ok(statedWindow(finding({ rule: 'D3', checklistId: 'us-fba-fee-weight-dimensions', firstDay: '2026-08-01' }), {}));
});

test('excerpt_unquoted: no hold, no computed date, a visible "deadline not confirmed" line where a window would print, in the next step and the case text', () => {
  const pack = { id: 'x1', title: 'T', marketplace: 'US (test)', claimType: 'route', window: 'Within 90 days (excerpt)', required: [], recommended: [], rejection: [], sources: ['https://s.invalid'] };
  const run = (windowStatus) => { const checklists = [{ ...pack, windowStatus }]; const f = finding({ rule: 'D2', checklistId: 'x1', firstDay: '2026-08-01', marketplace: 'Amazon.com' }); return { f, checklists, c: claimChecklist(f, { checklists, marketplace: 'Amazon.com' }), n: nextStep(f, { rank: 1, asOf: '2026-10-20', checklists, marketplace: 'Amazon.com' }) }; };
  const r = run('excerpt_unquoted');
  assert.equal(windowConflict(r.f, { checklist: r.c }), null, 'a hold was made');
  assert.equal(statedWindow(r.f, { checklist: r.c }), null, 'a date was computed');
  assert.ok(!r.n.blockers.some((b) => /HELD_CLAIM_WINDOW_CONFLICT/.test(b)), 'a blocker was added');
  assert.match(r.n.deadlineText, /Deadline not confirmed: the window for this claim was read from a search excerpt of the Amazon help page, undated, and is not confirmed by a quoted sentence/);
  const text = caseText({ ok: true, findings: [r.f] }, r.f, null, { rank: 1, nextStep: r.n, asOf: '2026-10-20' });
  assert.match(text, /Deadline not confirmed: the window for this claim was read from a search excerpt/);
  // the other statuses never print that line
  for (const st of ['agreed', 'single_source', 'conflict', 'unassessed', 'no_window', 'banana', undefined]) assert.ok(!/Deadline not confirmed/.test(run(st).n.deadlineText), String(st));
  assert.equal(run('unassessed').n.blockers.some((b) => /HELD_CLAIM_WINDOW_CONFLICT/.test(b)), true, 'unassessed still holds');
});

test('the no-deadline sentence does not lean toward an Amazon error: it says the amount is in the file and never says it looks wrong', async () => {
  const { READY_NO_DEADLINE } = await import('../../src/report/claim-form.js');
  assert.ok(!/looks wrong/i.test(READY_NO_DEADLINE));
  assert.match(READY_NO_DEADLINE, /^The amount is in your file\. We found no deadline/);
});
