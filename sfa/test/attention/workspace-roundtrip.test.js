// The Attention Inbox opens a REAL workspace file: the exact bytes ws.save() writes, through worldFromWorkspace
// (the module the page's file picker calls). Synthetic audits only (gen/generate.js), nothing real.
// Covers: full cards reach the adapter (not the compact index roll-up), findings become items, pruned periods and
// unreadable entries are listed with a reason, clean clients give coverage, and a tampered file is refused whole.
import test from 'node:test';
import assert from 'node:assert/strict';
import { audit, newWs } from '../b2-workspace/fixtures.js';
import { worldFromWorkspace, worldFromOpenWorkspace, isFindingDerivedCheckItem } from '../../web/office/attention-workspace.js';

const store = async (ws, label, seed, who) => { const a = audit(seed); const c = ws.list().find((r) => r.label === who)?.id ?? ws.addClient(who); const r = await ws.addPeriod(c, { label, ...a }); return { a, c, r }; };

test('WS-OPEN-1 a saved workspace opens into items, coverage and a named source; every item validates and names its client and period', async () => {
  const ws = newWs('Office (synthetic)');
  const { c } = await store(ws, '2026-10', 3, 'Acme');
  await store(ws, '2026-11', 5, 'Acme');
  const w = await worldFromWorkspace((await ws.save()).bytes);
  assert.equal(w.workspaceLabel, 'Office (synthetic)');
  assert.equal(w.clients, 1); assert.equal(w.periods, 2);
  assert.deepEqual(w.events, []);
  assert.ok(w.items.length > 0, 'the synthetic audits carry faults, so the inbox must not be empty');
  for (const i of w.items) { assert.equal(i.clientId, c); assert.ok(['2026-10', '2026-11'].includes(i.periodLabel)); assert.ok(i.title.length > 0); assert.ok(i.nextStep); }
  assert.equal(w.coverage.length, 2);
  for (const cov of w.coverage) { assert.equal(cov.clientLabel, 'Acme'); assert.ok(cov.settlementsChecked >= 0); }
});

// CHANGED 2026-12-03 (wave-3 de-duplication): the fixture is now a file whose stated total disagrees with its rows, so the
// card carries a REAL check failure (ties_to_stated_total) next to a finding restatement (finding_other). The real failure
// must surface with the check text; the restatement must NOT appear as a second item for the same finding.
test('WS-OPEN-2 check-card items come from the FULL snapshot cards: a real check failure yields a needs_review item with the check text', async () => {
  const ws = newWs();
  const c = ws.addClient('Bolt');
  const tsv = ['settlement-id\tsettlement-start-date\tsettlement-end-date\tdeposit-date\ttotal-amount\tcurrency\ttransaction-type\torder-id\tamount-type\tamount-description\tamount\tposted-date\tsku',
    'S-1\t2026-09-01\t2026-09-28\t2026-09-29\t99.00\tEUR\t\t\t\t\t\t\t',
    'S-1\t\t\t\t\tEUR\tOrder\tO1\tItemPrice\tPrincipal\t10.00\t2026-09-03\tSKU-1',
    'S-1\t\t\t\t\tEUR\tOrder\tO1\tItemFees\tFBAPerUnitFulfillmentFee\t-1.00\t2026-09-03\tSKU-1'].join('\n') + '\n';
  const { runAudit } = await import('../../src/index.js');
  const r = await ws.addPeriod(c, { label: '2026-09', report: runAudit({ settlements: [tsv] }), sources: [{ source: 'settlement', text: tsv }] });
  const p = await ws.period(c, r.periodId);
  assert.ok(p.snapshot.checks.some((k) => k.status === 'needs_review'), 'fixture premise: the file that does not add up has a needs_review card');
  const w = await worldFromWorkspace((await ws.save()).bytes);
  const cardItems = w.items.filter((i) => i.source === 'check_card');
  assert.ok(cardItems.length > 0, 'a real check failure produces a check-card item');
  assert.ok(cardItems.every((i) => i.clientLabel === 'Bolt' && i.checkedOn && /^\d{4}-\d{2}-\d{2}$/.test(i.checkedOn)), 'the day the check ran is a plain date from the period');
  const needsHuman = p.snapshot.checks.flatMap((k) => k.checks).filter((k) => k.status === 'needs_human');
  assert.ok(needsHuman.some((k) => !isFindingDerivedCheckItem(`check:${k.id}:needs_human`)), 'fixture premise: a non-finding check needs a human');
  for (const k of needsHuman) {
    const id = `check:${k.id}:needs_human`;
    if (isFindingDerivedCheckItem(id)) assert.ok(!w.items.some((i) => i.itemId === id), `finding restatement ${k.id} is de-duplicated; the finding lane lists the finding itself once`);
    else assert.ok(w.items.some((i) => i.title === k.text), `item titled with the check text: ${k.text.slice(0, 60)}`);
  }
});

test('WS-OPEN-3 finding items carry amounts only when safe; a workspace with findings yields finding-source items', async () => {
  const ws = newWs();
  await store(ws, '2026-10', 7, 'Cato');
  const w = await worldFromWorkspace((await ws.save()).bytes);
  const fin = w.items.filter((i) => i.source === 'finding');
  assert.ok(fin.length > 0, 'stored report findings become inbox items');
  for (const i of fin) if (i.amount) assert.ok(i.amount.minor === null || Number.isSafeInteger(i.amount.minor), 'amounts are safe integers or explicitly unsafe, never rounded');
});

test('WS-OPEN-4 a pruned period is listed with its reason, and its findings are absent; the other period still reads', async () => {
  const ws = newWs();
  await store(ws, '2026-09', 3, 'Dune');
  await store(ws, '2026-10', 5, 'Dune');
  await ws.applyRetention(1);
  const w = await worldFromWorkspace((await ws.save()).bytes);
  assert.ok(w.rejected.some((r) => r.periodId && /retention|summary only|pruned/i.test(r.reason)), `pruned period named with a reason: ${JSON.stringify(w.rejected)}`);
  assert.ok(w.items.every((i) => i.periodLabel !== '2026-09'), 'no items from the pruned period');
  assert.ok(w.items.some((i) => i.periodLabel === '2026-10'), 'the kept period still reads');
});

test('WS-OPEN-5 a file that is not a workspace is refused whole, with a plain message', async () => {
  await assert.rejects(() => worldFromWorkspace(new TextEncoder().encode('not a zip at all')), /workspace|read|zip/i);
});

// WS-OPEN-6 CHANGED 2026-12-03 (wave-3 inbox de-duplication, user mandate: one underlying finding = one inbox item,
// never hide a finding to lower the number). Before, listing_only findings were only counted in the skip tally; once the
// check card's finding restatements were de-duplicated out of the inbox, that tally would have been the ONLY place a
// listed finding appeared, so listing_only now surfaces exactly once as a needs_review item with no amount. Advisory
// findings still carry no action and stay a counted skip.
test('WS-OPEN-6 a listing-only finding appears exactly once (needs_review, no amount); advisory stays a counted skip', async () => {
  const ws = newWs();
  const c = ws.addClient('Echo');
  // A settlement that ties, with one fee line the engine cannot classify: a listing_only finding on a reliable file.
  // The settlement states its marketplace, so nothing is held for a missing key: the one fee line the engine cannot classify is a listing.
  const tsv = ['settlement-id\tsettlement-start-date\tsettlement-end-date\tdeposit-date\ttotal-amount\tcurrency\ttransaction-type\torder-id\tamount-type\tamount-description\tamount\tposted-date\tsku\tmarketplace-name',
    'S-9\t2026-10-01\t2026-10-31\t2026-11-02\t17.00\tEUR\t\t\t\t\t\t\t\t',
    'S-9\t\t\t\t\tEUR\tOrder\tG1\tItemPrice\tPrincipal\t20.00\t2026-10-04\tSKU-9\tAmazon.es',
    'S-9\t\t\t\t\tEUR\tOrder\tG1\tItemFees\tFBAPerUnitFulfillmentFee\t-3.00\t2026-10-04\tSKU-9\tAmazon.es'].join('\n') + '\n';
  const { runAudit } = await import('../../src/index.js');
  await ws.addPeriod(c, { label: '2026-10', report: runAudit({ settlements: [tsv] }), sources: [{ source: 'settlement', text: tsv }] });
  const w = await worldFromWorkspace((await ws.save()).bytes);
  const listed = w.items.filter((i) => i.source === 'finding' && i.periodLabel === '2026-10');
  assert.equal(listed.length, 1, 'the one listing-only finding is one item, not zero and not two');
  assert.equal(listed[0].evidence, 'needs_review');
  assert.equal(listed[0].amount, null, 'a listing has no figure, ever');
  assert.equal(w.skipped.byState.listing_only ?? 0, 0, 'listing_only is no longer in the skip tally');
  assert.ok(!w.items.some((i) => i.evidence === 'confirmed' && /listing.?only|advisory/i.test(i.title)), 'no advisory or listing ever leaks in as confirmed');
  assert.ok(!w.items.some((i) => /^check:(findings:|finding_)/.test(i.itemId)), 'the check card restatement of the same finding is de-duplicated away');
});

test('WS-OPEN-6b a held_missing_key finding is listed as held: no amount, evidence not_checked, one sentence naming what is missing, no bucket', async () => {
  const ws = newWs();
  const c = ws.addClient('Foxtrot');
  // Same settlement with NO marketplace column: the file does not state a key these lines need, so the gate holds the line instead of reading it.
  const tsv = ['settlement-id\tsettlement-start-date\tsettlement-end-date\tdeposit-date\ttotal-amount\tcurrency\ttransaction-type\torder-id\tamount-type\tamount-description\tamount\tposted-date\tsku',
    'S-8\t2026-10-01\t2026-10-31\t2026-11-02\t17.00\tEUR\t\t\t\t\t\t\t',
    'S-8\t\t\t\t\tEUR\tOrder\tG2\tItemPrice\tPrincipal\t20.00\t2026-10-04\tSKU-8',
    'S-8\t\t\t\t\tEUR\tOrder\tG2\tItemFees\tFBAPerUnitFulfillmentFee\t-3.00\t2026-10-04\tSKU-8'].join('\n') + '\n';
  const { runAudit } = await import('../../src/index.js');
  const report = runAudit({ settlements: [tsv] });
  const heldFindings = (report.findings ?? []).filter((f) => f.claimState === 'held_missing_key');
  assert.ok(heldFindings.length >= 1, 'the fixture no longer produces a held_missing_key finding: ' + JSON.stringify((report.findings ?? []).map((f) => f.claimState)));
  await ws.addPeriod(c, { label: '2026-10', report, sources: [{ source: 'settlement', text: tsv }] });
  const w = await worldFromWorkspace((await ws.save()).bytes);
  const listed = w.items.filter((i) => i.source === 'finding' && i.periodLabel === '2026-10');
  assert.equal(listed.length, heldFindings.length, 'each held line is one item');
  for (const i of listed) {
    assert.equal(i.evidence, 'not_checked', 'held reads as not checked');
    assert.equal(i.amount, null, 'a held line carries no amount of its own into the inbox');
    assert.match(i.title, /does not carry what the fee checks need|does not state a key|cannot be read/i, 'the item names what is missing: ' + i.title);
  }
  assert.equal(w.skipped.byState.held_missing_key ?? 0, 0, 'held is an item, not a skip');
  assert.ok(!w.items.some((i) => i.evidence === 'confirmed'), 'nothing held is ever confirmed');
});

test('WS-OPEN-7 the workspace page host reads the SAME world from the workspace in memory: no file round-trip, no drift between hosts', async () => {
  const ws = newWs('Office (synthetic)');
  await store(ws, '2026-10', 3, 'Acme');
  await store(ws, '2026-11', 5, 'Acme');
  const fromFile = await worldFromWorkspace((await ws.save()).bytes);
  const fromMemory = await worldFromOpenWorkspace(ws);
  assert.deepEqual(fromMemory, fromFile);
});
