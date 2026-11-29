// Workstream D: the submission pack. Every requirement comes from R's researched packs, every one is
// classified against what a settlement-file bundle can hold, and nothing claims a case will be
// accepted. Synthetic data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  submissionChecklist, submissionCsv, submissionSummary, classifyRequirement, STATUS,
  buildBundle, readZip,
} from '../../src/report/index.js';
import { fixture, GEN_AT } from './d-helpers.js';

const { report, sources } = fixture();
const finding = (over = {}) => ({
  id: 's1', rule: 'D1', title: 'Fee step on SYN-SKU-002', formula: 'quantity x (charged - earlier)',
  doesNotProve: 'This does not prove Amazon owes you money.', money: 11, currency: 'EUR', claimable: true,
  confidence: 'high', refs: [], refsTotal: 0, assumptions: [], firstDay: '2026-08-01', ...over,
});

test('every researched requirement is classified, cited, and never promises acceptance', () => {
  const sub = submissionChecklist(finding(), { rank: 2 });
  assert.equal(sub.loaded, true);
  assert.equal(sub.packId, 'us-fba-fee-weight-dimensions');
  assert.ok(sub.requirements.length >= 5, 'required and recommended requirements are both carried');
  assert.ok(sub.requirements.every((r) => r.source.startsWith('https://')), 'each requirement cites its source');
  assert.ok(sub.requirements.every((r) => [STATUS.PRESENT, STATUS.MISSING, STATUS.CANNOT_SUPPLY].includes(r.status)));
  assert.ok(sub.counts.present >= 1, 'the bundle does supply something');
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

test('the classifier separates what the rows hold, what the seller supplies, and what no file can produce', () => {
  assert.equal(classifyRequirement('The fee charge identified by date, ASIN/FNSKU, fee type and amount', finding()).status, STATUS.PRESENT);
  assert.equal(classifyRequirement('Photos of the item on a scale', finding()).status, STATUS.MISSING);
  assert.equal(classifyRequirement('Amazon verified measurement of the unit', finding()).status, STATUS.CANNOT_SUPPLY);
  assert.equal(classifyRequirement('Transaction Item ID', finding()).status, STATUS.MISSING);
});

test('a rule the research does not cover produces a checklist that says so, not an invented one', () => {
  const sub = submissionChecklist(finding({ rule: 'ZZ' }));
  assert.equal(sub.loaded, false);
  assert.deepEqual(sub.requirements, []);
  assert.ok(/No researched claim pack covers this case/.test(sub.note));
});

test('the bundle carries a submission CSV per finding, and its header is stable', async () => {
  const b = await buildBundle(report, { generatedAt: GEN_AT, sources });
  const entries = readZip(b.zip).map((e) => e.name);
  assert.ok(entries.includes('submission-1.csv'), entries.join(','));
  const csv = new TextDecoder().decode(readZip(b.zip).find((e) => e.name === 'submission-1.csv').bytes);
  assert.ok(csv.startsWith('rank,pack_id,claim_type,requirement,kind,status,what_this_bundle_has,what_to_do,evidence_file,source_url'));
  assert.ok(csv.split('\n').length > 2);
});
