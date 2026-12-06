// ready / held / no-route totals: report.json, findings.csv and report.md must agree with each other (minor units).
import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture, GEN_AT } from './d-helpers.js';
import { claimStateOf, buildBundle, readZip, parseCsv, deriveTotals, formatMinor } from '../../src/report/index.js';
import { exportView } from '../../src/report/view.js';
import { heldUntilText } from '../../src/report/state.js';

const dec = (ents, n) => new TextDecoder().decode(ents.find((e) => e.name === n).bytes);
test('ready and blocked totals agree across report.json, findings.csv and report.md', async () => {
  const base = fixture({}); const sources = base.sources;
  // The report sets the submit axis itself from the holds it knows. Make one claimable finding held (a gate reason in the HELD_ family) and the rest ready, so the blocked checks really run.
  let done = false;
  // The fixture's seller-entered window ended before GEN_AT; this test is about ready and held, so drop it. d-past-window covers the expired state.
  const report = { ...base.report, findings: base.report.findings.map(({ deadline: _d, ...f }) => {
    if (claimStateOf(f) !== 'claimable' || typeof f.money !== 'number') return f;
    if (!done) { done = true; return { ...f, reasons: [...(f.reasons ?? []), { code: 'HELD_CLAIM_ATTACH', text: 'attach the invoice' }] }; }
    return f;
  }) };
  assert.ok(done, 'vacuous: the fixture has no claimable finding with money');
  // The engine's synthetic run can have a single claimable finding. Add a copy of it with no hold, so one is held and one is ready.
  const held = report.findings.find((f) => claimStateOf(f) === 'claimable' && typeof f.money === 'number');
  report.totalsByCurrency = { ...report.totalsByCurrency, [held.currency]: Math.round(((report.totalsByCurrency?.[held.currency] ?? 0) + held.money) * 100) / 100 };
  report.findings.push({ ...held, id: `${held.id}:copy`, reasons: (held.reasons ?? []).filter((r) => !/^HELD_/.test(r.code)) });
  const d = deriveTotals(exportView(report, base.book)); // the report sets the submit axis in the export view
  const ents = readZip((await buildBundle(report, { generatedAt: GEN_AT, sources })).zip);
  const json = JSON.parse(dec(ents, 'report.json'));
  const csv = parseCsv(dec(ents, 'findings.csv')); const h = csv[0];
  const md = dec(ents, 'report.md');
  let checked = 0;
  for (const [cur, b] of Object.entries(d.byCurrency)) {
    const jt = json.totals.byCurrency[cur].filing;
    for (const part of ['ready', 'held', 'noRoute']) {
      const want = b.filing[part].minor;
      assert.equal(jt[part].minor, want, `${cur} ${part}: report.json says ${jt[part].minor}, findings say ${want}`);
      const row = csv.find((r) => r[h.indexOf('finding_id')] === `TOTAL_${part === 'noRoute' ? 'NO_ROUTE' : part.toUpperCase()}` && r[h.indexOf('currency')] === cur);
      if (!want && !b.filing[part].count) { assert.equal(row, undefined, `${cur} ${part}: an empty state gets no row`); checked++; continue; }
      assert.ok(row, `findings.csv has no total row for ${part} for ${cur}`);
      assert.equal(row[h.indexOf('total_claimable')], '', `${cur} ${part}: a part never sits in total_claimable`);
      assert.equal(row[h.indexOf('part_of_claimable')], formatMinor(want, cur), `${cur} ${part}: findings.csv disagrees with report.json (${want} minor)`);
      checked++;
    }
    const line = md.split('\n').find((l) => l.startsWith(`- ${cur}: `) && /found in|you can ask Amazon about/.test(l));
    assert.ok(line, `${cur}: no headline line`);
    for (const [part, words] of [['ready', 'you can ask Amazon about'], ['held', 'that you cannot file yet, held until'], ['noRoute', 'with no claim route stated']]) {
      if (b.filing[part].minor) assert.ok(line.includes(`${formatMinor(b.filing[part].minor, cur)} ${words}`) || line.includes(`${formatMinor(b.filing[part].minor, cur)} found in`), `${cur}: the headline does not state the ${part} figure ${formatMinor(b.filing[part].minor, cur)} beside its words: ${line}`);
    }
  }
  // the case text of each claimable finding states the same submit state as report.json and findings.csv
  let cases = 0;
  for (const f of json.findings) {
    if (f.claimState !== 'claimable') continue;
    if (f.caseTextFile === null) { assert.ok(!ents.some((e) => e.name === `case-text-${f.rank}.txt`), `case-text-${f.rank}.txt exists for a store with no verified route`); continue; }
const ct = dec(ents, `case-text-${f.rank}.txt`);
    const want = f.filingState === 'held' ? `Filing state: held until ${heldUntilText(f.filingBlockers.map((b) => b.code))}` : f.filingState === 'ready' ? 'Filing state: a claim route is stated and nothing is held' : 'Filing state: money found, but no claim route is stated for it';
    assert.ok(ct.includes(want), `rank ${f.rank}: report.json says ${f.filingState}, the case text does not say "${want}"`);
    const row = csv.slice(1).find((r) => Number(r[h.indexOf('rank')]) === f.rank);
    assert.equal(row[h.indexOf('filing_state')], f.filingState, `rank ${f.rank}: findings.csv filing_state differs from report.json`);
    cases++;
  }
  assert.ok(cases >= 2, 'vacuous: fewer than two claimable findings were compared');
  assert.ok(checked > 0, 'vacuous: no currency was checked');
  assert.ok(Object.values(d.byCurrency).some((b) => b.filing.held.minor > 0), 'vacuous: the fixture has no held money, so the held checks never ran');
});

test('when every claimable amount is blocked, the headline says none of it can be submitted and never says you can ask Amazon about', async () => {
  const { reportMarkdown } = await import('../../src/report/index.js');
  const base = fixture({});
  const report = { ...base.report, findings: base.report.findings.map((f) => (claimStateOf(f) === 'claimable' ? { ...f, reasons: [...(f.reasons ?? []), { code: 'HELD_CLAIM_ATTACH', text: 'attach the invoice' }] } : f)) };
  assert.ok(report.findings.some((f) => claimStateOf(f) === 'claimable' && f.reasons.some((r) => r.code === 'HELD_CLAIM_ATTACH')), 'vacuous: nothing blocked');
  const md = reportMarkdown(report, {});
  const line = md.split('\n').find((l) => /^- EUR: .*found in/.test(l));
  assert.ok(line, 'no all-blocked headline line');
  assert.match(line, /none of it can be filed yet: it is held until you attach what the claim needs/);
  assert.ok(!/- EUR: [^\n]*you can ask Amazon about/.test(md), 'an all-blocked currency still says you can ask Amazon about');
});

import { reportMarkdown } from '../../src/report/index.js';
const _ev = exportView;
test('routeStatus is on every finding, comes from the same checklist call as the filing state, and cannot disagree with it', () => {
  const mk = (o) => ({ id: 'x', rule: 'D1', kind: 'sku_fee_step', title: 't', money: 5, currency: 'EUR', claimState: 'claimable', claimable: true, refs: [], refsTotal: 0, assumptions: [], marketplace: 'Amazon.com', checklistId: 'us-fba-fee-weight-dimensions', ...o });
  const out = _ev({ ok: true, findings: [mk({}), mk({ id: 'es', marketplace: 'ES' }), mk({ id: 'nr', rule: 'D2', checklistId: null }), mk({ id: 'lo', money: null, claimState: 'listing_only', claimable: false, marketplace: 'Amazon.com', rule: 'D7', checklistId: null }), mk({ id: 'bogus', routeStatus: 'loaded', rule: 'ZZ', checklistId: null })] }).findings;
  const by = Object.fromEntries(out.map((f) => [f.id, f.routeStatus]));
  assert.deepEqual(by, { x: 'loaded', es: 'unstated', nr: 'not_found', lo: 'unstated', bogus: 'not_found' }, 'a routeStatus sent in is replaced, never passed through');
  for (const f of out) { assert.ok(['loaded', 'not_found', 'unstated'].includes(f.routeStatus)); if (f.filingState === 'ready') assert.equal(f.routeStatus, 'loaded'); if (f.filingState === 'no_route_stated') assert.notEqual(f.routeStatus, 'loaded'); }
});

import { nounFor as _nf } from '../../src/report/text.js';
test('counts are real plurals in composed text: one finding, two findings, no "(s)"', () => {
  assert.equal(_nf(1, 'finding'), 'finding'); assert.equal(_nf(2, 'finding'), 'findings'); assert.equal(_nf(0, 'row'), 'rows');
  const md = (n) => reportMarkdown({ ok: true, findings: Array.from({ length: n }, (_, i) => ({ id: `d${i}`, rule: 'D1', kind: 'sku_fee_step', title: 't', money: 5, currency: 'EUR', claimState: 'claimable', claimable: true, refs: [], refsTotal: 0, assumptions: [], marketplace: 'Amazon.com' })), claimable: { money: 5 * n, minor: 500 * n, count: n }, totalsByCurrency: { EUR: 5 * n } }, {});
  assert.ok(!/\(s\)/.test(md(1)) && !/\(s\)/.test(md(3)), 'no "(s)" in report.md');
  assert.match(md(1), /\b1 finding\b/); assert.ok(!/\b1 findings\b/.test(md(1)));
});

test('routeLabel is the fixed wording for routeStatus and cannot contradict the filing state', async () => {
  const { ROUTE_LABELS } = await import('../../src/report/view.js');
  assert.deepEqual({ ...ROUTE_LABELS }, { loaded: 'Route stated in the Amazon pages we hold', not_found: 'No route found in the Amazon pages we hold', unstated: 'Route not checked for this store', held: 'No route is shown while this is in needs review' });
  for (const l of Object.values(ROUTE_LABELS)) assert.ok(!/claimable|ready|will pay|owes/i.test(l), l);
  const mk = (o) => ({ id: 'x', rule: 'D1', kind: 'sku_fee_step', title: 't', money: 5, currency: 'EUR', claimState: 'claimable', claimable: true, refs: [], refsTotal: 0, assumptions: [], marketplace: 'Amazon.com', checklistId: 'us-fba-fee-weight-dimensions', ...o });
  const out = _ev({ ok: true, findings: [mk({}), mk({ id: 'es', marketplace: 'ES' }), mk({ id: 'nr', rule: 'D2', checklistId: null }), mk({ id: 'lo', money: null, claimState: 'listing_only', claimable: false, rule: 'D7', checklistId: null }), mk({ id: 'nc', claimState: 'not_claimable', claimable: false }), mk({ id: 'bogus', routeLabel: 'Route stated in the Amazon pages we hold', rule: 'D2', checklistId: null })] }).findings;
  const seen = new Set();
  for (const f of out) {
    seen.add(f.routeStatus);
    assert.equal(f.routeLabel, ROUTE_LABELS[f.routeStatus], `${f.id}: the label follows its status`);
    if (f.filingState === 'ready') assert.equal(f.routeLabel, ROUTE_LABELS.loaded, `${f.id}: a ready finding states a route`);
    if (f.filingState === 'no_route_stated') assert.notEqual(f.routeLabel, ROUTE_LABELS.loaded, `${f.id}: no route stated must not carry the loaded label`);
    if (f.routeLabel === ROUTE_LABELS.not_found) assert.notEqual(f.filingState, 'ready', `${f.id}: not_found label on a ready finding`);
  }
  assert.ok(seen.has('loaded') && seen.has('not_found') && seen.has('unstated'), 'all three labels were exercised');
  assert.equal(out.find((f) => f.id === 'bogus').routeLabel, ROUTE_LABELS.not_found, 'a label sent in is replaced');
});
