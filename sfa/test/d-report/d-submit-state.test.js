// Workstream D: the submit axis (ARCHITECTURE-V2 2.13). submitState and submitBlockers are read from
// the report, never derived from the claim state, and blocked money stays inside the claimable total
// with a parallel breakdown by blocker code. Synthetic data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  resolveTotals, findingsCsv, reportMarkdown, submitStateOf, submitBlockersOf, parseCsv,
} from '../../src/report/index.js';

const f = (over = {}) => ({
  id: 'x', rule: 'D1', title: 'Fee step', formula: 'quantity x (charged - earlier)', doesNotProve: 'This does not prove Amazon owes you money.',
  money: 10, currency: 'EUR', claimable: true, claimState: 'claimable', refs: [], refsTotal: 0, assumptions: [], ...over,
});

test('the submit axis is read, not derived: a claimable finding can be submit-blocked', () => {
  const blocked = f({ submitState: 'blocked', submitBlockers: [{ code: 'HELD_CLAIM_ID_MISSING', text: 'needs the Transaction Item ID' }] });
  assert.equal(submitStateOf(blocked), 'blocked');
  assert.equal(submitBlockersOf(blocked)[0].code, 'HELD_CLAIM_ID_MISSING');
  assert.equal(submitStateOf(f()), null, 'a report that says nothing yields null, never a guess');
});

test('blocked money stays inside claimable, with ready + blocked = claimable and a breakdown by code', () => {
  const report = { findings: [
    f({ id: 'a', money: 10, submitState: 'ready' }),
    f({ id: 'b', money: 5, submitState: 'blocked', submitBlockers: [{ code: 'HELD_CLAIM_ATTACH', text: 'attach the invoice' }] }),
    f({ id: 'c', money: 2.5, submitState: 'blocked', submitBlockers: [{ code: 'HELD_CLAIM_ATTACH', text: 'attach the invoice' }] }),
  ] };
  const t = resolveTotals(report).byCurrency.EUR;
  assert.equal(t.claimable.minor, 1750);
  assert.equal(t.claimable.ready.minor, 1000);
  assert.equal(t.claimable.blocked.minor, 750);
  assert.equal(t.claimable.ready.minor + t.claimable.blocked.minor, t.claimable.minor);
  assert.equal(t.claimable.blockedBy.HELD_CLAIM_ATTACH.minor, 750);
  assert.equal(t.claimable.blockedBy.HELD_CLAIM_ATTACH.count, 2);
});

test('the CSV carries claim_state, submit_state and submit_blockers, and report.md prints both figures', () => {
  const report = { findings: [
    f({ id: 'a', money: 10, submitState: 'ready' }),
    f({ id: 'b', money: 5, submitState: 'blocked', submitBlockers: [{ code: 'HELD_CLAIM_ID_MISSING', text: 'needs the id' }] }),
  ] };
  const rows = parseCsv(findingsCsv(report));
  const head = rows[0];
  for (const col of ['claim_state', 'submit_state', 'submit_blockers']) assert.ok(head.includes(col), `missing ${col}`);
  const b = rows.find((r) => r[head.indexOf('finding_id')] === 'b');
  assert.equal(b[head.indexOf('submit_state')], 'blocked');
  assert.equal(b[head.indexOf('submit_blockers')], 'HELD_CLAIM_ID_MISSING');
  const md = reportMarkdown(report, { totals: resolveTotals(report) });
  assert.match(md, /claimable 15\.00 .*of which 5\.00 is blocked until HELD_CLAIM_ID_MISSING/);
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
  assert.deepEqual(json.map((r) => r.code), ['HELD_CLAIM_ATTACH', 'NETTED_AGAINST_CREDIT', 'TOTALLY_NEW_CODE_X']);
  assert.equal(json[1].beforeMinor, 46530); assert.equal(json[1].afterMinor, 41595);
  const csv = _pc(dec('findings.csv')); const cell = csv[1][csv[0].indexOf('reason_codes')];
  const md = dec('report.md'); const ct = dec('case-text-1.txt');
  for (const [name, text] of [['findings.csv', cell], ['report.md', md], ['case text', ct]]) {
    for (const code of ['HELD_CLAIM_ATTACH', 'NETTED_AGAINST_CREDIT', 'TOTALLY_NEW_CODE_X']) assert.ok(text.includes(code.replaceAll('_', name === 'report.md' ? '\\_' : '_')), `${name} lost ${code}`);
    assert.ok(/no wording for/.test(text), `${name}: the unknown code has no generic sentence`);
    assert.ok(/from 465\.30 EUR to 415\.95 EUR/.test(text), `${name}: the amount move must show before 465.30 EUR and after 415.95 EUR`);
    assert.ok(/attach the carrier proof/.test(text), `${name}: the gate's own wording was changed or dropped`);
  }
});
