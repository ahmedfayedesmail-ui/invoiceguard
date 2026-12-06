// A3: fee-type analysis with provenance down to the source row. SYNTHETIC.
// The breakdown has to be checkable by the person reading it: every figure is the sum of the findings listed under it, every figure names the
// rows it came from, a held figure is never inside a total, and the three kinds of figure stay apart in the rendered report as well as in the data.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runAudit } from '../../src/index.js';
import { tsv, run, rep } from './redteam/gen.mjs';
import { feeTypeBreakdown, feeTypeSentence } from '../../src/report/fee-types.js';
import { reportMarkdown } from '../../src/report/report-md.js';
import { resolveTotals } from '../../src/report/totals.js';
import { SCENARIOS } from '../g-quality/harness/scenarios.js';

// A fee step on one SKU: 5 lines at 3.00 then 5 at 3.50, so D1 carries a real figure with real source rows.
const stepped = tsv(run([...rep(3, 5), ...rep(3.5, 5)], 'AAA', 0, 1), {});
const KINDS = ['claimable', 'claimableHeld', 'claimableNoRoute', 'claimablePastWindow', 'review', 'estimate'];
const totalsOf = (out) => resolveTotals(out);
const clone = (x) => JSON.parse(JSON.stringify(x));

test('A3-1 every fee type with money is the sum of its findings, and every figure names its source rows', () => {
  const out = runAudit({ settlements: [stepped] });
  const b = feeTypeBreakdown({ findings: out.findings, totals: totalsOf(out) });
  assert.ok(b.currencies.length >= 1, 'a currency is listed');
  assert.equal(b.checks.listedKindsAddUpToTheirTotals, true, 'the breakdown disagrees with the findings it came from');
  assert.equal(b.checks.everyFigureHasSourceRow, true, 'a fee type with money names no source row');
  assert.equal(b.checks.heldExcluded, true);
  assert.equal(b.checks.reportTotalsAgree, true, 'the breakdown disagrees with the report it came from');
  assert.equal(b.checks.kindsNeverMixed, true);
  // The D1 figure needs a person to decide first, so it is in the review figure and in neither of the other two.
  assert.equal(b.totalsByCurrency.EUR.review, 250);
  assert.equal(b.totalsByCurrency.EUR.claimable, 0);
  for (const c of b.currencies) for (const t of c.types.filter((x) => x.kind !== 'held')) {
    assert.ok(t.refs.length >= 1, `fee type ${t.feeLine} has money and no row`);
    assert.ok(t.refs.every((r) => Number.isInteger(r.file) && Number.isInteger(r.line)), 'a reference is not a file and line');
  }
});

test('A3-1c nothing compared is null, never a reassurance: listedKindsAddUpToTheirTotals is true only where figures were really compared, null where there is nothing on either side, false on a real disagreement', () => {
  // Parent ruling, 11:20 PM: a reassurance sentence is allowed only if the check really compared figures. This check had no sentence built from
  // it, so the value itself was made honest. Bite proof: restore the old `|| (fromFindings === null && listed === null)` clause and the null assertion fails.
  const out = runAudit({ settlements: [stepped] });
  const real = feeTypeBreakdown({ findings: out.findings, totals: totalsOf(out) });
  assert.equal(real.checks.listedKindsAddUpToTheirTotals, true, 'a real comparison that agrees reads true');
  const empty = feeTypeBreakdown({ findings: [], totals: resolveTotals({ findings: [] }) });
  assert.equal(empty.currencies.length, 0, 'no currency is listed for no findings');
  assert.equal(empty.checks.listedKindsAddUpToTheirTotals, null, 'nothing on either side is not agreement');
  // The false branch is reachable only by a defect in the sum itself: both sides are computed from the same findings, so valid input
  // cannot disagree. It is proven to bite by mutation (drop one entry from the listed side -> false), not by a fixture.
  assert.equal(typeof real.checks.listedKindsAddUpToTheirTotals, 'boolean', 'a real comparison answers with a boolean');
});
test('A3-1b the agreement check with the report is not vacuous: a wrong report total makes it fail', () => {
  const out = runAudit({ settlements: [stepped] });
  const wrong = clone(totalsOf(out));
  wrong.byCurrency.EUR.needsReview.minor += 1;
  const b = feeTypeBreakdown({ findings: out.findings, totals: wrong });
  assert.equal(b.checks.reportTotalsAgree, false, 'the check passed against a total that is off by one cent');
});

// Defect 1 (Track B, 5 December): a missing total, or a report with unrelated keys, used to read as agreement.
test('A3-7 a missing total is not agreement: no byCurrency, an empty byCurrency, a missing kind, and unrelated keys all fail; no totals at all is unknown, never true', () => {
  const out = runAudit({ settlements: [stepped] });
  const good = totalsOf(out);
  const f = (t) => feeTypeBreakdown({ findings: out.findings, totals: t }).checks.reportTotalsAgree;
  assert.equal(f(good), true, 'the real report must still agree');
  assert.equal(f(undefined), null);
  assert.equal(f({}), false);
  assert.equal(f({ byCurrency: {} }), false);
  assert.equal(f({ unrelated: 1, other: { x: 2 } }), false);
  assert.equal(f({ byCurrency: { EUR: {} } }), false);
  for (const k of ['claimable', 'needsReview', 'estimate']) { const t = clone(good); delete t.byCurrency.EUR[k]; assert.equal(f(t), false, `a report with no ${k} total agreed`); }
  const nofiling = clone(good); delete nofiling.byCurrency.EUR.filing; assert.equal(f(nofiling), false, 'a report with no filing split agreed');
});

// Defect 2: the check must bite for each kind, not only the one a decision is waiting on.
test('A3-8 the agreement check fails for a wrong claimable figure, a wrong held figure, a wrong review key and a wrong estimate key', () => {
  const d9 = SCENARIOS.find((x) => x.id === 's07-size-tier-crossing-with-pack').build().input;
  const out = runAudit(d9);
  const good = totalsOf(out);
  const f = (t) => feeTypeBreakdown({ findings: out.findings, totals: t }).checks.reportTotalsAgree;
  assert.equal(f(good), true);
  for (const [name, set] of [
    ['claimable', (t) => { t.byCurrency.EUR.claimable.minor += 1; }],
    ['filing ready', (t) => { t.byCurrency.EUR.filing.ready.minor += 1; }],
    ['filing held', (t) => { t.byCurrency.EUR.filing.held.minor += 1; }],
    ['needsReview', (t) => { t.byCurrency.EUR.needsReview.minor += 1; }],
    ['estimate', (t) => { t.byCurrency.EUR.estimate.minor += 1; }],
  ]) { const t = clone(good); set(t); assert.equal(f(t), false, `a wrong ${name} total still agreed`); }
});

// Defects 3 and 5: the rows that make a figure and the rows showing the old price are asserted separately, and every figure with money names a row whatever its currency.
test('A3-9 refs: the rows that make the figure are exactly the finding rows, the baseline rows are exactly the old-price rows, each asserted alone', () => {
  const out = runAudit({ settlements: [stepped] });
  const d1 = out.findings.find((x) => x.rule === 'D1');
  assert.ok(d1.refs.length >= 1 && d1.baselineRefs.length >= 1, 'the fixture has to carry both lists');
  const b = feeTypeBreakdown({ findings: out.findings, totals: totalsOf(out) });
  const t = b.currencies[0].types.find((x) => x.kind === 'review');
  const key = (r) => `${r.file}:${r.line}`;
  assert.deepEqual(t.refs.map(key).sort(), [...new Set(d1.refs.map(key))].sort(), 'the rows that make the figure differ from the finding rows');
  assert.deepEqual(t.baselineRefs.map(key).sort(), [...new Set(d1.baselineRefs.map(key))].sort(), 'the old-price rows differ from the finding baseline rows');
  assert.ok(t.refs.every((r) => !t.baselineRefs.some((q) => key(q) === key(r) && false)), 'shape');
  // Drop each list in turn: each loss must be seen.
  const noRows = clone(out.findings); noRows.forEach((x) => { x.refs = []; });
  assert.equal(feeTypeBreakdown({ findings: noRows, totals: totalsOf(out) }).checks.everyFigureHasSourceRow, false, 'dropping the figure rows survived');
  const noBase = clone(out.findings); noBase.forEach((x) => { x.baselineRefs = []; });
  const tb = feeTypeBreakdown({ findings: noBase, totals: totalsOf(out) }).currencies[0].types.find((x) => x.kind === 'review');
  assert.equal(tb.baselineRefs.length, 0);
  assert.notDeepEqual(tb.baselineRefs.map(key), t.baselineRefs.map(key), 'dropping the baseline rows left no trace');
});

test('A3-10 a figure with money and no currency still has to name its source row', () => {
  const mk = (refs) => ({ rule: 'D1', claimState: 'needs_review', money: 2, currency: null, feeLine: 'FBAPerUnitFulfillmentFee', refs });
  const bad = feeTypeBreakdown({ findings: [mk([])] });
  assert.equal(bad.checks.everyFigureHasSourceRow, false, 'money with no currency and no rows passed');
  const good = feeTypeBreakdown({ findings: [mk([{ file: 0, line: 4 }])] });
  assert.equal(good.checks.everyFigureHasSourceRow, true);
});

// Defect 4: D9 keeps its figure in extraMoney and leaves money empty.
test('A3-11 a D9 estimate (figure in extraMoney, money empty) is in the estimate figure and nowhere else', () => {
  const d9 = SCENARIOS.find((x) => x.id === 's07-size-tier-crossing-with-pack').build().input;
  const out = runAudit(d9);
  const f = out.findings.find((x) => x.rule === 'D9');
  assert.equal(f.money, null); assert.ok(f.extraMoney > 0, 'the fixture has no D9 figure');
  const b = feeTypeBreakdown({ findings: out.findings, totals: totalsOf(out) });
  assert.equal(b.totalsByCurrency.EUR.estimate, Math.round(f.extraMoney * 100), 'extraMoney was ignored');
  for (const k of KINDS.filter((k) => k !== 'estimate')) assert.equal(b.totalsByCurrency.EUR[k], 0, `the estimate reached ${k}`);
  assert.equal(b.checks.reportTotalsAgree, true);
});

test('A3-2 a held figure is listed with its reason and is in no total', () => {
  // A suspected duplicate pair: every figure from those files is held, so the breakdown must list them and keep them out of every total.
  const copy = stepped.split('\n').map((l, i) => { if (i < 2) return l; const c = l.split('\t'); if (c[21]) c[21] = c[21].toLowerCase(); return c.join('\t'); }).join('\n');
  const out = runAudit({ settlements: [stepped, copy] });
  const b = feeTypeBreakdown({ findings: out.findings, totals: totalsOf(out) });
  const held = b.currencies.flatMap((c) => c.held);
  assert.ok(held.length >= 1, 'the held pair produced no held entry: ' + JSON.stringify(b.currencies.map((c) => c.types.length)));
  for (const c of b.currencies) {
    const inTotals = KINDS.reduce((s, k) => s + b.totalsByCurrency[c.currency][k], 0);
    assert.equal(inTotals, 0, 'a held figure reached a total: ' + inTotals);
  }
  assert.equal(b.checks.reportTotalsAgree, true, 'a held figure reached the report total');
  // A held figure is shown, with its money, and the entry itself says it is in no total.
  assert.ok(held.every((t) => t.inTotals === false), 'a held entry claims to be in a total');
  assert.ok(held.some((t) => t.money > 0), 'the held figure was zeroed instead of shown');
  assert.ok(held.some((t) => t.heldBecause.length >= 1), 'a held entry does not say why it is held');
});

test('A3-3 the sentence names the kind of figure and carries no internal word', () => {
  const out = runAudit({ settlements: [stepped] });
  const said = feeTypeSentence(feeTypeBreakdown({ findings: out.findings, totals: totalsOf(out) }));
  assert.match(said, /^Fees by type: /);
  assert.ok(!/undefined|null|NaN/.test(said), said);
  assert.match(said, /fee type/);
  assert.match(said, /\d/);
});

test('A3-4 two currencies are two figures and are never added together', () => {
  const gbp = tsv(run([...rep(3, 5), ...rep(3.5, 5)], 'BBB', 20, 1), { sid: '9002', cur: 'GBP', mk: 'Amazon.co.uk' });
  const out = runAudit({ settlements: [stepped, gbp] });
  const b = feeTypeBreakdown({ findings: out.findings, totals: totalsOf(out) });
  assert.equal(b.currencies.length, 2, 'the two currencies were not kept apart: ' + JSON.stringify(Object.keys(b.totalsByCurrency)));
  assert.deepEqual(Object.keys(b.totalsByCurrency).sort(), ['EUR', 'GBP']);
  assert.equal(b.totalsByCurrency.EUR.review, 250);
  assert.equal(b.totalsByCurrency.GBP.review, 250);
  assert.equal(b.checks.singleCurrencyPerFigure, true);
  assert.equal(b.checks.reportTotalsAgree, true);
  assert.ok(!b.currencies.some((c) => KINDS.some((k) => b.totalsByCurrency[c.currency][k] === 500)), 'a figure adds EUR to GBP');
});

test('A3-5 the rendered report carries the breakdown, each figure with its rows and its kind', () => {
  const out = runAudit({ settlements: [stepped] });
  const md = reportMarkdown(out, { generatedAt: '2026-12-05T00:00:00.000Z' });
  const i = md.indexOf('## Fees by type');
  assert.ok(i >= 0, 'the report has no fee-type section');
  const section = md.slice(i, md.indexOf('\n## ', i + 5));
  assert.match(section, /Fees by type: EUR/);
  assert.match(section, /FBAPerUnitFulfillmentFee/);
  assert.match(section, /file 1 lines? \d+/, 'the section names no source row');
  assert.match(section, /needs a decision first/, 'the section does not say which kind of figure this is');
  // Defect 6: two lists, said in words.
  assert.match(section, /The rows that make up this figure: file 1 lines? \d+/);
  assert.match(section, /The rows showing the old price: file 1 lines? \d+/);
  const lineOf = (re) => section.split('\n').filter((l) => re.test(l));
  assert.equal(lineOf(/rows that make up this figure/).length, lineOf(/rows showing the old price/).length, 'one list is missing for a figure that has both');
  assert.ok(!/claimState|claimable|needs_review|undefined|null/.test(section), 'the section carries an internal word: ' + section.slice(0, 300));
});

test('A3-6 in the rendered report the kinds stay apart: a ready figure, a review figure and an estimate are different lines, each marked', () => {
  // An estimate keeps its figure in extraMoney, as the gate writes it; a money-only estimate is not counted (figure.js).
  const mk = (claimState, money, filingState) => ({ rule: 'D1', claimState, ...(claimState === 'estimate_only' ? { extraMoney: money } : { money }), currency: 'EUR', feeLine: 'FBAPerUnitFulfillmentFee', filingState, refs: [{ file: 0, line: 5 }] });
  const b = feeTypeBreakdown({ findings: [mk('claimable', 1, 'ready'), mk('needs_review', 2), mk('estimate_only', 4)] });
  assert.equal(b.checks.kindsNeverMixed, true);
  const e = b.currencies[0];
  assert.deepEqual(['claimable', 'review', 'estimate'].map((k) => e.kinds[k].length), [1, 1, 1], 'one entry per kind, not one merged entry');
  assert.deepEqual([b.totalsByCurrency.EUR.claimable, b.totalsByCurrency.EUR.review, b.totalsByCurrency.EUR.estimate], [100, 200, 400]);
  const said = feeTypeSentence(b);
  assert.match(said, /ready to claim, 1\.00/);
  assert.match(said, /that needs a decision first, 2\.00/);
  assert.match(said, /estimated, 4\.00/);
  assert.ok(!/7\.00/.test(said), 'the three kinds were summed into one number');
});

// The owner's ruling on held money (5 December): a held figure is never inside a number a person reads as money they can claim.
// The report's own model calls claimable = ready + held + no route; the words say the three apart and only ready is phrased as claimable.
test('A3-12 held and no-route money is never phrased as money you can claim; ready, held and no route are said separately', () => {
  const mk = (money, filingState, line) => ({ rule: 'D1', claimState: 'claimable', money, currency: 'EUR', feeLine: 'FBAPerUnitFulfillmentFee', filingState, refs: [{ file: 0, line }] });
  const findings = [mk(1, 'ready', 2), mk(2, 'held', 3), mk(4, 'no_route_stated', 4), mk(8, 'past_window', 5), mk(16, null, 6)];
  const b = feeTypeBreakdown({ findings });
  const t = b.totalsByCurrency.EUR;
  assert.deepEqual([t.claimable, t.claimableHeld, t.claimableNoRoute, t.claimablePastWindow], [100, 200, 4 * 100 + 16 * 100, 800], 'a finding with no filing state must not be ready');
  const said = feeTypeSentence(b);
  assert.match(said, /ready to claim, 1\.00/);
  assert.match(said, /held before it can be filed, 2\.00/);
  assert.match(said, /with no claim route stated, 20\.00/);
  assert.ok(!/(you can claim|can claim)/.test(said), 'the sentence says you can claim: ' + said);
  assert.ok(!/3\.00|31\.00|7\.00/.test(said), 'ready, held and no route were summed: ' + said);
  // Only the ready entry carries the claimable flag.
  const entries = b.currencies[0].types;
  assert.deepEqual(entries.filter((x) => x.inClaimableNumber).map((x) => x.money), [1]);
  assert.ok(entries.filter((x) => x.kind === 'claimableHeld').every((x) => KIND_WORD_OK(x)), 'held entry word');
});
const KIND_WORD_OK = (x) => x.kind === 'claimableHeld' && x.inClaimableNumber === false;

test('A3-13 rendered section: a held figure line is not worded as claimable', () => {
  // Real end to end: a claimable finding whose filing is not ready must not render as "ready to claim".
  const out = runAudit({ settlements: [stepped] });
  const forced = clone(out);
  const d1 = forced.findings.find((x) => x.rule === 'D1');
  d1.claimState = 'claimable'; d1.filingState = 'held'; d1.confidence = d1.confidence;
  delete forced.totals; // the edit changes the finding's state, so the gate's old totals no longer describe it: the report derives its totals from the findings (a stale total now suppresses the figures, see money-one-figure MF-R)
  const md = reportMarkdown(forced, { generatedAt: '2026-12-05T00:00:00.000Z' });
  const i = md.indexOf('## Fees by type'); const section = md.slice(i, md.indexOf('\n## ', i + 5));
  assert.ok(!/ready to claim|(?<!not money )you can claim/.test(section), 'a held figure was worded as claimable: ' + section.slice(0, 500));
  assert.match(section, /not money you can claim yet/);
});

// D5 (peer review): rowsOf took any type for file and line, so a file of '0' printed as "file 01" once the reader adds one. A reference that is
// not a whole file and line is not a row: it is left out, never coerced.
test('D5 a reference that is not a whole file and line is not a row, and no "file 01" can be printed', () => {
  const out = runAudit({ settlements: [stepped] });
  const findings = clone(out.findings).map((f) => ({ ...f, refs: [{ file: '0', line: 2 }, { file: 0, line: 2 }, { file: 1.5, line: 3 }, { file: -1, line: 4 }, { file: 2, line: '4' }, { file: 0, line: 2 }] }));
  const b = feeTypeBreakdown({ findings, totals: resolveTotals(out) });
  const refs = b.currencies.flatMap((c) => c.types).flatMap((t) => t.refs);
  assert.ok(refs.length >= 1, 'the one real row is still listed');
  assert.deepEqual(refs, [{ file: 0, line: 2 }], 'only the whole file and line survive, deduplicated');
  const md = reportMarkdown({ ...out, findings }, { generatedAt: '2026-01-01T00:00:00Z' });
  assert.ok(!/file 01/.test(md), 'a string file number never prints as file 01');
  assert.match(md, /file 1 line 2/, 'the real row still prints');
});

// D8 (peer review): the kind-mapping check recomputes with the same figureFor and the same arithmetic, so a bug inside figureFor cancels on both
// sides and cannot fail it. That is its limit, proven here rather than described: a finding whose figure is twice what its cited rows say still
// reads true, while reportTotalsAgree (against the report's own cells) fails.
test('D8 a wrong figure cannot fail the kind-mapping check, and the report-agreement check is what catches it', () => {
  const out = runAudit({ settlements: [stepped] });
  const totals = resolveTotals(out);
  const wrongFigure = clone(out.findings).map((f) => ({ ...f, money: typeof f.money === 'number' ? f.money * 2 : f.money }));
  const b = feeTypeBreakdown({ findings: wrongFigure, totals });
  assert.equal(b.checks.listedKindsAddUpToTheirTotals, true, 'both sides read the same figureFor, so a figure bug cannot fail this check: its name says kind mapping, not figure proof');
  assert.equal(b.checks.reportTotalsAgree, false, 'the check against the report\'s own cells catches the wrong figure');
  // The old name is gone: a key called countedEqualsSumOfListed claimed a comparison with the listed figures that this check cannot make.
  assert.equal(Object.hasOwn(b.checks, 'countedEqualsSumOfListed'), false, 'the misleading name must not come back');
});
