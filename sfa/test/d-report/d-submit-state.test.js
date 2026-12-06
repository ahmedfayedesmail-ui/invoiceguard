// Workstream D: the filing axis (filingState, filingBlockers): whether a seller can file a claimable finding, set by the
// export view from the checklist. Held money and money with no stated route stay inside the claimable total. Synthetic data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  resolveTotals, findingsCsv, reportMarkdown, filingStateOf, filingBlockersOf, parseCsv,
} from '../../src/report/index.js';

const f = (over = {}) => ({
  id: 'x', rule: 'D1', title: 'Fee step', formula: 'quantity x (charged - earlier)', doesNotProve: 'This does not prove Amazon owes you money.',
  money: 10, currency: 'EUR', claimable: true, claimState: 'claimable', refs: [], refsTotal: 0, assumptions: [], ...over,
});

test('the filing axis is a report fact, named apart from the engine claimability', () => {
  const held = f({ filingState: 'held', filingBlockers: [{ code: 'HELD_CLAIM_REPORT_MISSING', text: 'needs the fee report' }] });
  assert.equal(filingStateOf(held), 'held');
  assert.equal(filingBlockersOf(held)[0].code, 'HELD_CLAIM_REPORT_MISSING');
  assert.equal(filingStateOf(f()), null, 'a finding that has not been through the export view yields null, never a guess');
});

test('held and no-route money stay inside claimable, three figures that add to it, with a breakdown by hold code', () => {
  const held = (id, money) => f({ id, money, filingState: 'held', filingBlockers: [{ code: 'HELD_CLAIM_REPORT_MISSING', text: 'x' }] });
  const report = { findings: [
    f({ id: 'a', money: 10, filingState: 'ready' }),
    held('b', 5), held('c', 2.5),
    f({ id: 'd', money: 1.25, filingState: 'no_route_stated' }),
    f({ id: 'e', money: 4 }), // no filing state: nothing says it can be filed, so it is never counted ready
  ] };
  const t = resolveTotals(report).byCurrency.EUR;
  assert.equal(t.claimable.minor, 2275);
  assert.equal(t.filing.ready.minor, 1000);
  assert.equal(t.filing.held.minor, 750);
  assert.equal(t.filing.noRoute.minor, 525);
  assert.equal(t.filing.ready.minor + t.filing.held.minor + t.filing.noRoute.minor, t.claimable.minor);
  assert.equal(t.filing.heldBy.HELD_CLAIM_REPORT_MISSING.minor, 750);
  assert.equal(t.filing.heldBy.HELD_CLAIM_REPORT_MISSING.count, 2);
});

test('the export view sets the filing state from the checklist: ready, held, no route stated, not claimable; and no engine submit field survives', () => {
  const ready = f({ id: 'r', money: 10, marketplace: 'Amazon.com', checklistId: 'us-fba-fee-weight-dimensions', rule: 'D2', submitState: 'ready', submitBlockers: [] });
  const heldF = f({ id: 'h', money: 5, marketplace: 'Amazon.com', rule: 'D3' });
  const noRoute = f({ id: 'n', money: 1.5, marketplace: 'ES', rule: 'D4' });
  const none = f({ id: 'x', money: 2, claimState: 'needs_review', claimable: false });
  const rows = parseCsv(findingsCsv({ findings: [ready, heldF, noRoute, none] }));
  const head = rows[0];
  for (const col of ['claim_state', 'filing_state', 'filing_blockers']) assert.ok(head.includes(col), `missing ${col}`);
  assert.ok(!head.includes('submit_state') && !head.includes('submit_blockers'), 'the old names must not come back');
  // The finding_id cell is the client reference now ('finding N'), so a row is found by its position in this report.
  const refOf = (id) => `finding ${[ready, heldF, noRoute, none].findIndex((x) => x.id === id) + 1}`;
  const at = (id, col) => rows.find((r) => r[head.indexOf('finding_id')] === refOf(id))[head.indexOf(col)];
  assert.equal(at('r', 'filing_state'), 'ready');
  assert.equal(at('h', 'filing_state'), 'held');
  assert.equal(at('h', 'filing_blockers'), 'HELD_CLAIM_REPORT_MISSING');
  assert.equal(at('n', 'filing_state'), 'no_route_stated');
  assert.equal(at('x', 'filing_state'), 'not_claimable');
});

test('the headline keeps each figure beside what can be said about it: ready, held, and no stated route are never one number', () => {
  const md = reportMarkdown({ findings: [
    f({ id: 'r', money: 10, marketplace: 'Amazon.com', checklistId: 'us-fba-fee-weight-dimensions', rule: 'D2' }),
    f({ id: 'h', money: 5, marketplace: 'Amazon.com', rule: 'D3' }),
    f({ id: 'n', money: 1.5, marketplace: 'ES', rule: 'D4' }),
  ] }, {});
  assert.match(md, /- EUR: 16\.50 found in 3 findings\. Of that: 10\.00 you can ask Amazon about \(1\); 5\.00 that you cannot file yet, held until you add the claim report \(1\); 1\.50 with no claim route stated, so the claim requirements are not stated here \(1\)\./);
  const only = reportMarkdown({ findings: [f({ id: 'n', money: 1.5, marketplace: 'ES', rule: 'D4' })] }, {});
  assert.match(only, /- EUR: 1\.50 found in 1 finding\. No claim route is stated for any of it/);
  assert.ok(!/- EUR: [^\n]*you can ask Amazon about/.test(only), 'money with no stated route is never labelled ready');
});

// ---- finding.reasons contract (docs/ws/d/REASONS-CONTRACT.md): every code reaches all four outputs, none vanishes.
import { buildBundle as _bb, readZip as _rz, parseCsv as _pc } from '../../src/report/index.js';
import { fixture as _fx, GEN_AT as _GEN } from './d-helpers.js';
test('reasons reach report.json, findings.csv, report.md and the case text; an unknown code is not silent; an amount move shows both ends', async () => {
  const { report, sources } = _fx();
  const f0 = report.findings[0];
  const reasons = [
    { code: 'HELD_CLAIM_ATTACH', text: 'Gate says: attach the carrier proof.' },
    { code: 'NETTED_AGAINST_CREDIT', text: 'A later credit was netted against this charge.', beforeMinor: 46530, afterMinor: 41595 },
    { code: 'TOTALLY_NEW_CODE_X' },
  ];
  const doctored = { ...report, findings: [{ ...f0, reasons }, ...report.findings.slice(1)] };
  const ents = _rz((await _bb(doctored, { generatedAt: _GEN, sources })).zip);
  const dec = (n) => new TextDecoder().decode(ents.find((e) => e.name === n).bytes);
  const json = JSON.parse(dec('report.json')).findings[0].reasons;
  assert.deepEqual(json.map((r) => r.code).slice(0, 3), ['HELD_CLAIM_ATTACH', 'NETTED_AGAINST_CREDIT', 'TOTALLY_NEW_CODE_X']); // the report may add its own held reason after the three it was given
  assert.equal(json[1].beforeMinor, 46530); assert.equal(json[1].afterMinor, 41595);
  const csv = _pc(dec('findings.csv')); const cell = csv[1][csv[0].indexOf('reason_codes')];
  const md = dec('report.md'); const ct = dec('case-text-1.txt');
  for (const [name, text] of [['findings.csv', cell], ['report.md', md], ['case text', ct]]) {
    for (const code of ['HELD_CLAIM_ATTACH', 'NETTED_AGAINST_CREDIT', 'TOTALLY_NEW_CODE_X']) {
      const has = text.includes(code.replaceAll('_', name === 'report.md' ? '\\_' : '_'));
      // findings.csv is data and keeps every code. The seller's prose (report.md, case text) names a held code in words and never prints it.
      if (name === 'findings.csv' || !code.startsWith('HELD_')) assert.ok(has, `${name} lost ${code}`); else assert.ok(!has, `${name} prints the held code ${code}`);
    }
    assert.ok(/no wording for/.test(text), `${name}: the unknown code has no generic sentence`);
    assert.ok(/from 465\.30 EUR to 415\.95 EUR/.test(text), `${name}: the amount move must show before 465.30 EUR and after 415.95 EUR`);
    assert.ok(/attach the carrier proof/.test(text), `${name}: the gate's own wording was changed or dropped`);
  }
});
