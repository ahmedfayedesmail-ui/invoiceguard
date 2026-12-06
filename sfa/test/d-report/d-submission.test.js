// Workstream D: the submission pack. Every requirement comes from R's researched packs, every one is
// classified against what a settlement-file bundle can hold, and nothing claims a case will be
// accepted. Synthetic data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  submissionChecklist, submissionCsv, submissionSummary, classifyRequirement, STATUS,
  buildBundle, bundleNames, readZip,
} from '../../src/report/index.js';
import { fixture, GEN_AT } from './d-helpers.js';
import { CLAIM_CHECKLISTS } from '../../src/report/claim-data.js';

const { report, sources } = fixture();
const finding = (over = {}) => ({
  id: 's1', rule: 'D3', marketplace: 'Amazon.com', title: 'Fee step on SYN-SKU-002', formula: 'quantity x (charged - earlier)',
  doesNotProve: 'This does not prove Amazon owes you money.', money: 11, currency: 'EUR', claimable: true,
  confidence: 'high', refs: [], refsTotal: 0, assumptions: [], firstDay: '2026-08-01', ...over,
});

test('every researched requirement is classified, cited, and never promises acceptance', () => {
  const sub = submissionChecklist(finding(), { rank: 2 });
  assert.equal(sub.loaded, true);
  assert.equal(sub.packId, 'us-fba-weight-dimensions-page', 'D3 on US uses what the live page says, not the forum-sourced pack');
  assert.ok(sub.requirements.length >= 2, 'the page-level steps are carried');
  assert.ok(sub.requirements.every((r) => r.source.startsWith('https://')), 'each requirement cites its source');
  assert.ok(sub.requirements.every((r) => [STATUS.MISSING, STATUS.ACTION_REQUIRED].includes(r.status)));
    assert.ok(sub.counts.missing >= 1, 'and it is honest about what it does not');
  assert.ok(/Nothing here says a claim will be accepted/.test(sub.note));
  assert.ok(!/will be accepted|guarantee/i.test(submissionSummary(finding(), { rank: 2 }).join(' ')));
});

test('a missing requirement names the exact document or field, not "more evidence"', () => {
  const sub = submissionChecklist(finding(), { rank: 1 });
  for (const r of sub.requirements.filter((x) => x.status === STATUS.MISSING)) {
    assert.ok(r.action.length > 20, `no action for ${r.requirement}`);
    assert.ok(!/^more evidence$/i.test(r.action));
  }
  const id = sub.requirements.find((r) => /Transaction Item ID/i.test(r.requirement));
  if (id) assert.match(id.action, /Seller Central|Inventory Ledger/);
});

test('the classifier reads producedBy and never the words of a requirement', () => {
  const rowsFinding = finding({ money: 11, baselinePerUnit: 3.95 });
  const whole = { evidence: { cited: 5, complete: true, gaps: [], previewRows: 0 } };
  const withPreview = { evidence: { cited: 5, complete: true, gaps: [], previewRows: 1 } };
  const cls = (pb, f = rowsFinding, ctx = whole) => classifyRequirement(pb, f, ctx);
  // No status says present: nothing a real finding reaches is confirmed from the seller's file. These kinds are the seller's to check.
  assert.ok(!('PRESENT' in STATUS), 'a present status exists again: add a test that reaches it');
  for (const pb of ['rows', 'rows_partial', 'fee_preview', 'rows_check']) for (const [f, c] of [[rowsFinding, whole], [rowsFinding, withPreview]]) assert.equal(cls({ producedBy: pb }, f, c).status, STATUS.ACTION_REQUIRED, `${pb} must never read as done`);
  assert.equal(cls({ producedBy: 'rows_computed' }, finding({ money: 5 })).status, STATUS.ACTION_REQUIRED, 'the seller writes the amount and reason even with no engine figure');
  assert.equal(cls({ producedBy: 'rows_computed' }, finding({ money: 5 })).prefilled, false);
  assert.equal(cls({ producedBy: 'rows_computed' }, finding({ rule: 'D5', money: 5, baselineRatePct: 15 })).status, STATUS.ACTION_REQUIRED, 'a belief and a rationale are the seller\'s: never present');
  const pre = cls({ producedBy: 'rows_computed' }, finding({ rule: 'D5', money: 5, baselineRatePct: 15 }));
  assert.equal(pre.prefilled, true); assert.match(pre.detail, /starting figure/); assert.match(pre.action, /one-sentence reason/);
  assert.match(cls({ producedBy: 'rows_check' }).action, /Reimbursements/, 'a check action');
  for (const k of ['engine_date', 'seller_report', 'seller_document', 'seller_record']) assert.equal(cls({ producedBy: k }).status, STATUS.MISSING, k);
  assert.equal(cls({ producedBy: 'seller_statement' }).status, STATUS.ACTION_REQUIRED, 'words only the seller can write');
  assert.equal(cls({ producedBy: 'seller_action' }).status, STATUS.ACTION_REQUIRED);
  assert.equal(cls({ producedBy: 'advice' }), null, 'advice has no status row');
  assert.equal(cls({ producedBy: 'amazon_record' }), null, 'what Amazon decides is its own section');
  assert.equal(cls(undefined).status, STATUS.MISSING, 'no entry is missing');
  // Rows evidence that is not whole never reads present: half a step proves half a claim.
  const half = { evidence: { cited: 5, complete: false, gaps: ['no earlier row reproduces the stated earlier level'], previewRows: 0 } };
  assert.equal(cls({ producedBy: 'rows' }, rowsFinding, half).status, STATUS.ACTION_REQUIRED);
  assert.equal(cls({ producedBy: 'rows' }, finding({ refs: [] }), { evidence: { cited: 0, complete: true, gaps: [], previewRows: 0 } }).status, STATUS.ACTION_REQUIRED);
});

test('no requirement is classified by its prose: the same entry gives the same status under any wording', () => {
  const sub = (title) => {
    const pack = { ...CLAIM_CHECKLISTS.find((c) => c.id === 'us-fba-fee-weight-dimensions') };
    pack.required = pack.required.map(() => title);
    pack.recommended = pack.recommended.map(() => title);
    return submissionChecklist(finding({ checklistId: pack.id }), { rank: 1, checklist: { loaded: true, id: pack.id, title: pack.title, route: '', window: '', windowConflict: false, required: pack.required, recommended: pack.recommended, requiredProducedBy: pack.requiredProducedBy, recommendedProducedBy: pack.recommendedProducedBy, rejections: [], sources: pack.sources, amazonDecides: [] } }).requirements.map((r) => r.status);
  };
  const words = ['date amount surcharge fee type SKU', 'photo invoice scale', 'Amazon verified measurement', 'Custom Unified Transaction report', 'zzzz'];
  const first = sub(words[0]);
  for (const w of words) assert.deepEqual(sub(w), first, `wording "${w}" changed a status`);
});

test('the four misclassifications the red team found stay missing', () => {
  const byId = Object.fromEntries(CLAIM_CHECKLISTS.map((c) => [c.id, c]));
  const status = (id, text, f = finding({ rule: 'D5', checklistId: id })) => {
    const sub = submissionChecklist(f, { rank: 1, evidence: { cited: 5, complete: true, gaps: [], previewRows: 0 } });
    return sub.requirements.find((r) => r.requirement.startsWith(text.slice(0, 40)))?.status;
  };
  const dim = byId['us-fba-fee-weight-dimensions'].required[0];
  assert.match(dim, /weight and dimensions/i);
  const notDone = (v) => [STATUS.MISSING, STATUS.ACTION_REQUIRED].includes(v);
  assert.ok(notDone(status('us-fba-fee-weight-dimensions', dim)), 'weight and dimensions from a fee report with "surcharge" in its name');
  const loss = byId['us-fba-warehouse-lost-damaged'].required.find((r) => /date and location/i.test(r));
  assert.ok(loss);
  assert.ok(notDone(status('us-fba-warehouse-lost-damaged', loss)), 'date and location of the loss comes from the Inventory Ledger');
  const cut = byId['us-referral-fee-overcharge'].required.find((r) => /Custom Unified Transaction/i.test(r));
  assert.ok(notDone(status('us-referral-fee-overcharge', cut)));
  const safet = byId['us-safet-seller-fulfilled'].required[0];
  assert.equal(status('us-safet-seller-fulfilled', safet), STATUS.ACTION_REQUIRED, 'not confirmed from the file even though SAFE-T takes an order id, RMA id or tracking id; the settlement has order-id');
});

test('seller_action is its own status and advice has no row at all', () => {
  const sub = submissionChecklist(finding({ checklistId: 'us-safet-seller-fulfilled' }), { rank: 1, evidence: { cited: 3, complete: true, gaps: [], previewRows: 0 } });
  assert.ok(sub.requirements.some((r) => r.status === STATUS.ACTION_REQUIRED));
  const ref = submissionChecklist(finding({ rule: 'D5', category: 'Home', marketplace: 'Amazon.com' }), { rank: 1, evidence: { cited: 3, complete: true, gaps: [], previewRows: 0 } });
  const pack = CLAIM_CHECKLISTS.find((c) => c.id === 'us-referral-fee-overcharge');
  const advice = pack.requiredProducedBy.filter((p) => p.producedBy === 'advice').length;
  assert.equal(ref.requirements.filter((r) => r.kind === 'required').length, pack.required.length - advice);
});

test('a Spanish seller gets no route and one honest row saying filing is not verified, not a US document list', () => {
  const f = finding({ rule: 'D3', marketplace: 'ES' });
  const sub = submissionChecklist(f, { rank: 1 });
  assert.equal(sub.packId ?? null, null, 'no verified route for ES: no pack');
  assert.deepEqual(sub.requirements, []);
  const csv = submissionCsv(f, { rank: 1 });
  const lines = csv.trim().split('\n');
  assert.equal(lines.length, 2);
  assert.match(lines[1], /have not verified how to file this on the ES marketplace/);
  assert.ok(!/tape|scale|FNSKU|90 days/i.test(csv));
  const d4 = submissionCsv(finding({ rule: 'D4', marketplace: 'ES' }), { rank: 1 });
  assert.match(d4, /have not verified how to file this on the ES marketplace/);
});

test('a rule the research does not cover produces a checklist that says so, not an invented one', () => {
  const sub = submissionChecklist(finding({ rule: 'ZZ' }));
  assert.equal(sub.loaded, false);
  assert.deepEqual(sub.requirements, []);
  // Decision 2 (parent, 22:38): words, not the code. The old assertion pinned "covers rule"; the intent is unchanged and the code is
  // now asserted absent.
  assert.match(sub.note, /No researched claim checklist covers .+/);
  assert.ok(!/covers rule/.test(sub.note), `the client text still carries the code: ${sub.note}`);
});

test('the bundle carries a submission CSV for a finding with a route, its header is stable, and a finding with no route gets none', async () => {
  const us = { ...report, findings: report.findings.map((f) => ({ ...f, marketplace: 'Amazon.com' })) };
  const b = await buildBundle(us, { generatedAt: GEN_AT, sources });
  const entries = readZip(b.zip).map((e) => e.name);
  assert.ok(entries.includes('submission-1.csv'), entries.join(','));
  assert.deepEqual(entries, bundleNames(us), 'the file list and bundleNames disagree');
  const csv = new TextDecoder().decode(readZip(b.zip).find((e) => e.name === 'submission-1.csv').bytes);
  assert.ok(csv.startsWith('rank,pack_id,claim_type,requirement,kind,status,what_this_bundle_has,what_to_do,evidence_file,source_url'));
  assert.ok(csv.split('\n').length > 2);
  // ES: no verified route, so no file. A one-row file of blank columns is not written.
  const es = { ...report, findings: report.findings.map((f) => ({ ...f, marketplace: 'ES' })) };
  const names = readZip((await buildBundle(es, { generatedAt: GEN_AT, sources })).zip).map((e) => e.name);
  assert.ok(!names.some((n) => /^submission-/.test(n)), `a submission file for a store with no verified route: ${names.join(',')}`);
  assert.deepEqual(names, bundleNames(es));
});
test('every required requirement of all seven researched packs produces a row, with a status and an action', () => {
  let required = 0; let recommended = 0;
  for (const pack of CLAIM_CHECKLISTS) {
    const sub = submissionChecklist(finding({ rule: 'D2', checklistId: pack.id }), { rank: 1 }); // D2 is not a form rule: the shipped data pack itself is read
    assert.equal(sub.loaded, true, `pack ${pack.id} did not load`);
    assert.equal(sub.packId, pack.id);
    const rows = sub.requirements;
    const hidden = [...pack.requiredProducedBy, ...pack.recommendedProducedBy].filter((p) => ['advice', 'amazon_record'].includes(p.producedBy)).length;
    assert.equal(rows.length + sub.amazonDecides.length, (pack.required ?? []).length + (pack.recommended ?? []).length - (hidden - sub.amazonDecides.length), `pack ${pack.id} lost a requirement`);
    for (const req of pack.required ?? []) {
      required++;
      const pbk = pack.requiredProducedBy[pack.required.indexOf(req)].producedBy;
      if (pbk === 'advice' || pbk === 'amazon_record') continue;
      const row = rows.find((r) => r.requirement.startsWith(req.slice(0, 40)));
      assert.ok(row, `pack ${pack.id} has no row for required requirement: ${req.slice(0, 60)}`);
      assert.equal(row.kind, 'required');
      assert.ok([STATUS.MISSING, STATUS.ACTION_REQUIRED].includes(row.status), `pack ${pack.id}: bad status`);
      assert.ok(row.action.length > 15, `pack ${pack.id}: no action for ${req.slice(0, 40)}`);
      assert.ok(row.source.startsWith('https://'), `pack ${pack.id}: no source on ${req.slice(0, 40)}`);
    }
    for (const req of pack.recommended ?? []) { recommended++; const pbk = pack.recommendedProducedBy[pack.recommended.indexOf(req)].producedBy; if (pbk === 'advice' || pbk === 'amazon_record') continue; assert.ok(rows.some((r) => r.requirement.startsWith(req.slice(0, 40))), `pack ${pack.id} lost a recommended requirement`); }
  }
  assert.ok(required >= 20 && recommended >= 5, `coverage too small: ${required} required, ${recommended} recommended`);
});

test('a required requirement that is absent from the output fails the build, not the seller', () => {
  // The guarantee above is only worth having if a dropped row is loud: simulate a pack whose required
  // list is long, and assert the CSV row count matches it exactly.
  const pack = CLAIM_CHECKLISTS.find((c) => c.id === 'us-safet-seller-fulfilled');
  const sub = submissionChecklist(finding({ rule: 'D3', checklistId: pack.id }), { rank: 3 });
  const csv = submissionCsv(finding({ rule: 'D3', checklistId: pack.id }), { rank: 3 });
  const lines = csv.trim().split('\n');
  assert.equal(lines.length, sub.requirements.length + 1, 'one header plus one row per requirement');
});

test('R\'s row dependency, both directions: a row that applies only if another is absent', () => {
  const pack = (guide) => ({ id: 'x', title: 't', claimType: 'route route route route', window: 'w w w w w', sources: ['https://example.invalid/s'],
    required: ['guideline entry', 'category belief and rationale', 'plain row'],
    requiredProducedBy: [{ id: 'g', producedBy: guide }, { id: 'b', producedBy: 'seller_statement', appliesOnlyIfAbsent: 'g' }, { producedBy: 'seller_record' }], recommended: [], amazonDecides: [] });
  const ev = { cited: 3, complete: true, gaps: [], previewRows: 0 };
  const texts = (guide) => submissionChecklist(finding({ rule: 'D5', marketplace: 'Amazon.com' }), { rank: 1, evidence: ev, checklist: { loaded: true, ...pack(guide), marketplace: 'Amazon.com', sources: ['https://example.invalid/s'], requiredProducedBy: pack(guide).requiredProducedBy, required: pack(guide).required, recommended: [], recommendedProducedBy: [], amazonDecides: [], route: 'r', windowConflict: false, rejections: [] } }).requirements.map((r) => `${r.requirement}=${r.status}`);
  // With no present status the dependency can never be satisfied, so the dependent row is always shown. If present returns, restore the both-directions test.
  const unconfirmed = texts('rows');
  assert.ok(unconfirmed.includes('guideline entry=action_required'), unconfirmed.join('|'));
  assert.ok(unconfirmed.includes('category belief and rationale=action_required'), 'the belief row is shown while the guideline row is unconfirmed: ' + unconfirmed.join('|'));
  const absent = texts('seller_record');
  assert.ok(absent.includes('guideline entry=missing'), absent.join('|'));
  assert.ok(absent.includes('category belief and rationale=action_required'), 'the belief row must be required when the guideline row is absent: ' + absent.join('|'));
});

test('the shipped referral pack carries the split and, with no way to prove the guideline entry, always asks for the belief', () => {
  const sub = submissionChecklist(finding({ rule: 'D5', category: 'Home', marketplace: 'Amazon.com' }), { rank: 1, evidence: { cited: 3, complete: true, gaps: [], previewRows: 0 } });
  const rows = sub.requirements.filter((r) => /category/.test(r.requirement));
  assert.equal(rows.length, 2, rows.map((r) => r.requirement).join('|'));
  assert.ok(rows.every((r) => r.status === STATUS.MISSING || r.status === STATUS.ACTION_REQUIRED));
});

test('situations the seller must tell apart never print the same sentence: missing, seller action, own words, not confirmed', () => {
  const ev = { evidence: { cited: 5, complete: true, gaps: [], previewRows: 1 } };
  const f = finding({ money: 11, baselinePerUnit: 3.95 });
  const kinds = ['seller_report', 'seller_document', 'seller_action', 'seller_statement', 'rows', 'rows_check', 'fee_preview', 'rows_partial', 'rows_computed'];
  const out = kinds.map((k) => { const c = classifyRequirement({ producedBy: k }, f, ev); return { k, key: `${c.status}|${c.detail}|${String(c.action).replace(/: .*/, "")}` }; });
  // the three file-check kinds share one status and one detail on purpose: the seller's check is the same. Everything else differs.
  const groups = new Map();
  for (const o of out) { const g = ['rows', 'fee_preview', 'rows_partial'].includes(o.k) ? 'unconfirmed' : o.k; (groups.get(g) ?? groups.set(g, new Set()).get(g)).add(o.key); }
  assert.equal(groups.get('unconfirmed').size, 1, 'the three file-check kinds do not read the same');
  const keys = [...groups.values()].map((s) => [...s][0]);
  assert.equal(new Set(keys).size, keys.length, 'two different situations print the same status and detail: ' + keys.join(' // '));
  assert.match(out.find((o) => o.k === 'rows').key, /does not confirm it from your file/); // key = status, detail, action up to the first colon
  assert.match(out.find((o) => o.k === 'seller_report').key, /^missing\|/);
});
