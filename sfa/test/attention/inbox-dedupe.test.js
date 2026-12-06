// DD-1/DD-2: one underlying finding = one inbox item. Found in the 390/1280 accountant walk-through
// (2026-12-03): a single unclassified fee line surfaced THREE times — a check:finding_other item, a
// check:findings:other item, and the finding item itself — so "Needs review 7" really meant 4 distinct
// issues. The check lane is the FALLBACK for periods whose report is pruned or whose findings could not
// all be indexed; when the finding lane covers the period, its finding-derived groups are duplicates.
// No finding is ever dropped to lower the number: listing-only/advisory findings stay openly counted in
// the world's skipped tally, and an uncovered period keeps every check item.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorkspace } from '../../src/workspace/workspace.js';
import { runAudit } from '../../src/index.js';
import { worldFromOpenWorkspace, isFindingDerivedCheckItem } from '../../web/office/attention-workspace.js';

const HDR = 'settlement-id\tsettlement-start-date\tsettlement-end-date\tdeposit-date\ttotal-amount\tcurrency\ttransaction-type\torder-id\tamount-type\tamount-description\tamount\tposted-date\tsku';
// Stated total 99.00 disagrees with the rows (10.00 - 1.00): the ties check needs a person. The fee line
// carries no quantity, so it is also listed as a finding. TWO distinct issues in one file.
const TSV_BAD = [HDR,
  'S-1\t2026-09-01\t2026-09-28\t2026-09-29\t99.00\tEUR\t\t\t\t\t\t\t',
  'S-1\t\t\t\t\tEUR\tOrder\tO1\tItemPrice\tPrincipal\t10.00\t2026-09-03\tSKU-1',
  'S-1\t\t\t\t\tEUR\tOrder\tO1\tItemFees\tFBAPerUnitFulfillmentFee\t-1.00\t2026-09-03\tSKU-1'].join('\n') + '\n';
// Adds up (27.00). The O1 line is a re-post of the 2026-09 line; the O2 fee line is unclassifiable.
const TSV_GOOD = [HDR,
  'S-2\t2026-10-01\t2026-10-31\t2026-11-02\t27.00\tEUR\t\t\t\t\t\t\t',
  'S-2\t\t\t\t\tEUR\tOrder\tO1\tItemPrice\tPrincipal\t10.00\t2026-10-02\tSKU-1',
  'S-2\t\t\t\t\tEUR\tOrder\tO2\tItemPrice\tPrincipal\t20.00\t2026-10-05\tSKU-2',
  'S-2\t\t\t\t\tEUR\tOrder\tO2\tItemFees\tFBAPerUnitFulfillmentFee\t-3.00\t2026-10-05\tSKU-2'].join('\n') + '\n';

async function walkthroughWorld() {
  const ws = createWorkspace({ label: 'Dedupe test (synthetic)' });
  const c = ws.addClient('Widget Co (synthetic)');
  await ws.addPeriod(c, { label: '2026-09', report: runAudit({ settlements: [TSV_BAD] }), sources: [{ source: 'settlement', text: TSV_BAD }] });
  await ws.addPeriod(c, { label: '2026-10', report: runAudit({ settlements: [TSV_GOOD] }), sources: [{ source: 'settlement', text: TSV_GOOD }] });
  return worldFromOpenWorkspace(ws);
}

test('DD-1 the walk-through scenario counts distinct issues: 4 items, one per issue, no finding counted twice', async () => {
  const w = await walkthroughWorld();
  const bySource = (s) => w.items.filter((i) => i.source === s);
  assert.equal(w.items.length, 4, 'four distinct issues: S-1 total mismatch, S-1 fee line, S-2 fee line, the cross-period re-post');
  assert.equal(bySource('finding').length, 2, 'each fee-line finding appears exactly once, from the finding lane');
  assert.equal(bySource('repost_scan').length, 1, 'the re-post lane item stays');
  const checks = bySource('check_card');
  assert.equal(checks.length, 1, 'the only check-lane item left is the total mismatch, which has no finding behind it');
  assert.match(checks[0].itemId, /ties_to_stated_total/);
  assert.ok(!w.items.some((i) => isFindingDerivedCheckItem(i.itemId)), 'no finding-derived check group survives when the finding lane covers the period');
  const titles = w.items.map((i) => i.title);
  assert.ok(titles.some((t) => /fee line type we know/.test(t)), 'the real finding titles are what the person reads');
});

test('DD-2 the check lane stays whole for a period the finding lane cannot cover (fallback, nothing hidden)', () => {
  assert.ok(isFindingDerivedCheckItem('check:findings:other'));
  assert.ok(isFindingDerivedCheckItem('check:findings:claimable'));
  assert.ok(isFindingDerivedCheckItem('check:findings:needs_review'));
  assert.ok(isFindingDerivedCheckItem('check:findings:estimate'));
  assert.ok(isFindingDerivedCheckItem('check:finding_other:needs_human'));
  assert.ok(isFindingDerivedCheckItem('check:finding_needs_review:needs_human'));
  assert.ok(isFindingDerivedCheckItem('check:finding_arithmetic:needs_human'));
  assert.ok(isFindingDerivedCheckItem('check:finding_estimate:needs_human'));
  assert.ok(!isFindingDerivedCheckItem('check:ties_to_stated_total:needs_human'), 'a real check failure is never finding-derived');
  assert.ok(!isFindingDerivedCheckItem('check:not_read'));
  assert.ok(!isFindingDerivedCheckItem('check:could_not_tie'));
  assert.ok(!isFindingDerivedCheckItem('check:cannot_tell:NO_STATED_TOTAL'));
  assert.ok(!isFindingDerivedCheckItem('check:needs_review:unlisted'));
  assert.ok(!isFindingDerivedCheckItem('repost:abc123'));
});
