// Workstream D: every guard that decides whether something is shown to a seller, with its input deleted. An absent field must take
// the restrictive branch, never the permissive one. Each case names the guard and the input it loses.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture, GEN_AT } from './d-helpers.js';
import { buildBundle, bundleNames, readZip, nextStep, claimChecklist, claimStateOf, claimLanguageAllowed } from '../../src/report/index.js';
import { hasRouteFiles, marketOf } from '../../src/report/claim-checklist.js';
import { hasVerifiedRoute } from '../../src/report/routes.js';
import { exportView } from '../../src/report/view.js';

const base = fixture({});
const D1 = base.report.findings.find((f) => f.rule === 'D1');
const bare = (f) => { const { marketplace: _m, ...rest } = f; return rest; };
const GUARDS = [
  ['routes.hasVerifiedRoute: market missing', () => [undefined, null, '', 'ZZ', 42, {}].every((m) => hasVerifiedRoute(m) === false)],
  ['claim-checklist.marketOf: finding with no marketplace', () => marketOf(bare(D1)) === null && marketOf({}) === null && marketOf(null) === null],
  ['claim-checklist.hasRouteFiles: finding with no marketplace', () => hasRouteFiles(bare(D1)) === false && hasRouteFiles(undefined) === false],
  ['claim-checklist.claimChecklist: marketplace missing gives no route', () => { const c = claimChecklist(bare(D1)); return c.loaded === false && c.routeStatus === 'unstated' && c.route === '' && c.required.length === 0; }],
  ['next-step.nextStep: marketplace missing gives no action, claim type, attach, needs or paste, for every rule', () => ['D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'D8', 'D9', 'XX'].every((rule) => {
    const n = nextStep({ rule, money: 5, currency: 'EUR', sku: 'A', claimState: 'claimable' }, { rank: 1 });
    return n.claimType === null && n.needs === null && n.paste === '' && n.attachBySeller.length === 0 && n.attach.length === 0 && n.hasRoute === false;
  })],
  ['view.withFilingAxis: no marketplace is never ready', () => { const v = exportView({ findings: [bare({ ...D1, claimState: 'claimable', reasons: [] })] }, null, { generatedAt: GEN_AT }).findings[0]; return v.filingState !== 'ready' && v.routeStatus !== 'loaded'; }],
  ['claim language: no state and no rule is not claim language', () => claimLanguageAllowed({}, undefined) === false && claimLanguageAllowed(undefined, undefined) === false],
  ['state.claimStateOf: a finding the gate did not mark is not claimable', () => claimStateOf({}) !== 'claimable' && claimStateOf(undefined) !== 'claimable'],
];
for (const [name, check] of GUARDS) test(`fail closed: ${name}`, () => assert.ok(check(), `${name} took the permissive branch`));

test('fail closed: a run with no marketplace column anywhere writes no case text, no submission, and no route in any file', async () => {
  const noMk = fixture({ marketplace: '' });
  const report = { ...noMk.report, findings: noMk.report.findings.map(bare) };
  const ents = readZip((await buildBundle(report, { generatedAt: GEN_AT, sources: noMk.sources })).zip);
  assert.deepEqual(ents.map((e) => e.name).filter((n) => /^(case-text|submission)-/.test(n)), []);
  assert.deepEqual(ents.map((e) => e.name), bundleNames(report, { book: noMk.book }));
});

test('fail closed: the bundle refuses to build without a report date instead of guessing one', async () => {
  await assert.rejects(() => buildBundle(base.report, { sources: base.sources }), /generatedAt/);
});

test('the sweep bites: a guard that opens on a missing input is caught', () => {
  const open = (m) => m === undefined || hasVerifiedRoute(m); // a planted fail-open guard
  assert.equal(open(undefined), true, 'the planted guard must open on a missing input, or this check proves nothing');
  assert.notEqual([undefined, null, ''].every((m) => open(m) === false), true);
});

test('fail closed: a window date with no readable report date is held, never ready or open', () => {
  const f = { ...D1, claimState: 'claimable', reasons: [], deadline: { date: '2026-12-31', windowPassed: false, basis: 'x' } };
  for (const gen of [undefined, '', 'not a date']) {
    const v = exportView({ findings: [f] }, base.book, { generatedAt: gen }).findings[0];
    assert.notEqual(v.filingState, 'ready', `generatedAt ${JSON.stringify(gen)}`);
    assert.equal(v.filingState, 'held');
    assert.ok(v.filingBlockers.some((b) => b.code === 'HELD_REPORT_DATE_UNREADABLE'));
  }
  assert.ok(!exportView({ findings: [f] }, base.book, { generatedAt: GEN_AT }).findings[0].filingBlockers.some((b) => b.code === 'HELD_REPORT_DATE_UNREADABLE'), 'with a readable date the date hold is not applied: it is not blanket');
});
