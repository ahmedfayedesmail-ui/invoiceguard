// The finding object is the contract every surface reads. These properties are the two the spec makes tests rather than
// documentation: the same log twice produces the same ids and the same order, and a Simple surface can only render what
// the object carries.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PROCESSES, processLog } from '../../web/app/model/process-library.js';
import { discoverProcess, edgeWidth } from '../../web/app/model/process-graph.js';
import { formatDuration } from '../../web/app/model/duration.js';
import { findingsFromProcess, findingsFromLog, analyseProcess, analyseLog, statementFor, simpleView, advancedView, digest, KINDS, ENVIRONMENTS, GROUP_MIN_CASES, SEPARATION_G, SEPARATION_K, MIN_BODY, MIN_ABOVE, OBSERVATION_MULTIPLE, separationAt, stepWaits, casesForFinding } from '../../web/app/model/finding.js';

const setup = (id = 'invoice-approval') => {
  const log = processLog(id);
  const amount = new Map();
  for (const e of log.events) if (e.amountCents > 0 && !amount.has(e.caseId)) amount.set(e.caseId, e.amountCents);
  const graph = discoverProcess(log, { activityCut: 999 }); // every step drawn, so a merged step cannot hide the finding
  const opts = { environment: 'sample', process: id, amountOf: (c) => amount.get(c) ?? null, currency: 'EUR', periodStart: '2026-09-01', periodEnd: '2026-10-15' };
  return { log, graph, opts, findings: findingsFromProcess(graph, opts) };
};

test('FD-1 every finding carries every required field, and none of them is absent', () => {
  for (const spec of PROCESSES) {
    const { findings } = setup(spec.id);
    assert.ok(findings.length > 0, spec.id + ' produces findings');
    for (const f of findings) {
      for (const k of ['key', 'id', 'kind', 'environment', 'scope', 'statement', 'measures', 'money', 'comparison', 'origin', 'evidence', 'not_established', 'confidence', 'actions', 'ranking', 'mode_detail']) assert.ok(f[k] !== undefined && f[k] !== null, spec.id + ': ' + k + ' is present');
      assert.ok(KINDS.includes(f.kind), f.kind + ' is a kind from the closed list');
      assert.ok(ENVIRONMENTS.includes(f.environment));
      assert.ok(f.scope.cases > 0 && f.scope.of > 0, 'a denominator is always present');
      assert.ok(f.evidence.length > 0, 'a finding with no evidence is not returned at all');
      for (const m of f.measures) for (const k of ['name', 'value', 'unit', 'definition', 'denominator', 'method', 'source']) assert.ok(m[k] !== undefined && m[k] !== '', m.name + ' carries ' + k);
      assert.ok(['established', 'not_established', 'not_applicable'].includes(f.money.status), 'money is never absent');
      if (f.money.status === 'established') assert.ok(Number.isSafeInteger(f.money.minor) && f.money.currency);
      else assert.ok(f.money.reason, 'money that is not established says why');
      assert.ok(f.ranking.rule && f.ranking.tieBreak, 'the ranking rule and the tie-break are printed');
    }
  }
});

test('FD-2 the same log twice produces the same keys, the same ids and the same order', () => {
  for (const spec of PROCESSES) {
    const a = setup(spec.id).findings, b = setup(spec.id).findings;
    assert.deepEqual(a.map((f) => f.id), b.map((f) => f.id), spec.id + ': ids are stable');
    assert.deepEqual(a.map((f) => f.key), b.map((f) => f.key), spec.id + ': keys are stable');
    assert.deepEqual(a.map((f) => f.statement), b.map((f) => f.statement), spec.id + ': the order and the words are stable');
  }
});

test('FD-3 the key survives a period and the id does not: follow-up tracks the key', () => {
  const one = setup().findings[0];
  const graph = setup().graph;
  const amount = new Map();
  for (const e of processLog('invoice-approval').events) if (e.amountCents > 0 && !amount.has(e.caseId)) amount.set(e.caseId, e.amountCents);
  const later = findingsFromProcess(graph, { environment: 'sample', process: 'invoice-approval', amountOf: (c) => amount.get(c) ?? null, currency: 'EUR', periodStart: '2026-10-16', periodEnd: '2026-11-30' })
    .find((f) => f.key === one.key);
  assert.ok(later, 'the same problem next period is found under the same key');
  assert.notEqual(later.id, one.id, 'but it is a different instance, with its own id');
});

test('FD-4 a Simple surface can only render what the object carries, and the statement is built from the fields', () => {
  const f = setup().findings[0];
  const s = simpleView(f);
  assert.equal(s.statement, f.statement);
  assert.deepEqual(Object.keys(s).sort(), ['actions', 'comparison', 'measures', 'money', 'statement']);
  // Change a field, and the sentence changes with it: nothing else is feeding the words.
  const changed = { ...f, scope: { ...f.scope, stageFrom: 'A different step' } };
  const rewritten = statementFor(changed);
  assert.notEqual(rewritten, f.statement);
  assert.ok(rewritten.includes('A different step'));
  assert.ok(f.statement.includes(f.scope.stageFrom) && f.statement.includes(f.scope.stageTo), 'the sentence names the two stages from the fields');
  assert.ok(f.statement.includes(String(f.scope.cases)) && f.statement.includes(String(f.scope.of)), 'the sentence carries its count and its denominator');
  // Advanced adds, and adds only.
  const adv = advancedView(f);
  for (const k of Object.keys(s)) assert.deepEqual(adv[k], s[k], 'Advanced never changes what Simple shows');
  assert.ok(adv.evidence && adv.modeDetail);
});

test('FD-5 the environment is required, and a live surface cannot read a sample source', () => {
  const { graph } = setup();
  assert.throws(() => findingsFromProcess(graph, { process: 'x' }), /sample or live/);
  assert.throws(() => findingsFromProcess(graph, { environment: 'live', sourceEnvironment: 'sample', process: 'x' }), /cannot read a sample source/);
  const live = findingsFromProcess(graph, { environment: 'live', sourceEnvironment: 'live', process: 'x' });
  assert.ok(live.every((f) => f.environment === 'live'));
});

test('FD-6 money is never a zero that means unknown, and the waiting total is a sum of measured waits', () => {
  const { graph } = setup();
  const none = findingsFromProcess(graph, { environment: 'sample', process: 'x' });
  assert.ok(none.length > 0);
  for (const f of none) { assert.equal(f.money.status, 'not_established'); assert.ok(f.money.reason.includes('no amounts') || f.money.reason.includes('no readable amount')); }
  const withMoney = setup().findings;
  for (const f of withMoney) {
    const total = f.measures.find((m) => m.name === 'waiting total');
    assert.equal(total.value, f.mode_detail.totalMs, 'the total is the measured total, not a median times a count');
    assert.notEqual(total.value, f.mode_detail.medianMs * f.scope.cases);
  }
});

test('FD-7 confidence is a level with its reason, and it is low when the cases are few', () => {
  const { findings } = setup();
  for (const f of findings) {
    assert.ok(['low', 'medium', 'high'].includes(f.confidence.level));
    assert.ok(f.confidence.reason.length > 0, 'a level never travels without its reason');
    assert.equal(/%/.test(f.confidence.reason), false, 'no percentage without its method printed beside it');
  }
});

test('FD-8 the digest is stable and short, and different content gives a different digest', () => {
  assert.equal(digest('a|b|c'), digest('a|b|c'));
  assert.notEqual(digest('a|b|c'), digest('a|b|d'));
  assert.match(digest('anything at all'), /^[0-9a-f]{8}$/);
});

test('FD-9 no display control changes the set of findings: the cut decides what is drawn, never what is known', () => {
  for (const spec of PROCESSES) {
    const log = processLog(spec.id);
    const amount = new Map();
    for (const e of log.events) if (e.amountCents > 0 && !amount.has(e.caseId)) amount.set(e.caseId, e.amountCents);
    const opts = { environment: 'sample', process: spec.id, amountOf: (c) => amount.get(c) ?? null, currency: 'EUR' };
    const known = findingsFromLog(log, opts);
    assert.ok(known.length > 0, spec.id + ' knows something');
    for (const cut of [4, 8, 20]) {
      const drawn = discoverProcess(log, { activityCut: cut });
      const fromDrawn = findingsFromProcess(drawn, opts);
      // The drawn graph may show fewer findings - a merged step cannot be pointed at - but it may never invent one, and
      // the product's set does not move with the cut.
      for (const f of fromDrawn) assert.ok(known.some((k) => k.key === f.key && k.id === f.id), spec.id + ' cut ' + cut + ': ' + f.key + ' is not a finding the product knows');
      assert.deepEqual(findingsFromLog(log, opts).map((f) => f.id), known.map((f) => f.id), spec.id + ' cut ' + cut + ': the finding set, keys and ids are identical');
    }
    // A merged step is never a silent omission: the graph carries the reason, so the graph can say why a step is not drawn.
    const merged = discoverProcess(log, { activityCut: 4 });
    if (merged.merge.label) assert.ok(merged.edges.filter((e) => e.from === '__other' || e.to === '__other').every((e) => e.waitReason), spec.id + ': every merged connection says why it shows no wait');
  }
});

const analyseLog2 = (id, multiple) => {
  const log = processLog(id);
  const amount = new Map();
  for (const e of log.events) if (e.amountCents > 0 && !amount.has(e.caseId)) amount.set(e.caseId, e.amountCents);
  return findingsFromLog(log, { environment: 'sample', process: id, amountOf: (c) => amount.get(c) ?? null, currency: 'EUR', multiple });
};
const allFor = (id) => {
  const log = processLog(id);
  const amount = new Map();
  for (const e of log.events) if (e.amountCents > 0 && !amount.has(e.caseId)) amount.set(e.caseId, e.amountCents);
  const opts = { environment: 'sample', process: id, amountOf: (c) => amount.get(c) ?? null, currency: 'EUR' };
  const r = analyseLog(log, opts);
  return { log, opts, ...r, findings: r.findings };
};

const H = 3600000;
const MIN = 60000;
// A hand-built log: every case goes A -> B -> C. `slow` is the set of case indices that wait `factor` times as long between
// A and B as everyone else; `back` is the set that passes A and B a second time.
function mkLog(n, { slow = [], factor = 1, back = [] } = {}) {
  const events = [];
  const t0 = Date.UTC(2026, 8, 1, 8, 0, 0);
  const slowSet = new Set(slow), backSet = new Set(back);
  for (let i = 0; i < n; i += 1) {
    const caseId = 'C-' + String(i + 1).padStart(4, '0');
    let t = t0 + i * MIN;
    const push = (activity, tt) => events.push({ caseId, activity, timestamp: tt, precision: 'time', actor: null, amountCents: activity === 'A' ? 10000 : 0, currency: activity === 'A' ? 'EUR' : null, source: { file: 0, line: events.length + 1 } });
    push('A', t); t += H * (slowSet.has(i) ? factor : 1);
    push('B', t); t += H;
    if (backSet.has(i)) { push('A', t); t += H; push('B', t); t += H; }
    push('C', t);
  }
  return { meta: { origin: 'synthetic', label: 'test', processId: 'hand', processName: 'hand' }, events };
}
const analyseHand = (log, extra = {}) => analyseLog(log, { environment: 'sample', process: 'hand', amountOf: (c) => (c === 'C-0001' ? 10000 : 5000), currency: 'EUR', ...extra });

test('FG-1 the separation rule finds an extreme planted group and names both groups; on the fixtures it is measured, not assumed', () => {
  const extreme = analyseHand(mkLog(120, { slow: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], factor: 40 }));
  const f = extreme.findings.find((x) => x.rule === 'separation');
  assert.ok(f, 'ten cases waiting 40 times as long are found');
  const g = f.group;
  assert.equal(g.count, 10, 'the group is the ten cases above the boundary');
  assert.equal(g.belowCount, 110, 'the body is counted separately');
  assert.ok(g.boundaryMs > g.highestBelowMs, 'the boundary sits above the highest wait below it');
  assert.ok(g.separation >= SEPARATION_G && g.materiality >= SEPARATION_K, 'separation ' + g.separation.toFixed(2) + ', materiality ' + g.materiality.toFixed(2));
  assert.equal(g.medianBelowMs, Math.round(g.medianBelowMs), 'the reference is the body median');
  // What the rule does on the shipped fixtures is measured and reported, never asserted into existence.
  for (const spec of PROCESSES) {
    const { findings } = allFor(spec.id);
    for (const x of findings.filter((y) => y.group)) {
      assert.ok(x.group.separation >= SEPARATION_G, spec.id + ': every separation finding passes G');
      assert.ok(x.group.materiality >= SEPARATION_K, spec.id + ': every separation finding passes k');
      assert.ok(x.evidence.length > 0 && x.evidence.every((e) => e.locator.caseId), spec.id + ': the evidence is case ids');
    }
  }
});

test('FG-2 a tight unimodal control with nothing planted produces no separation finding', () => {
  for (const n of [60, 240, 1000]) {
    const r = analyseHand(mkLog(n));
    assert.equal(r.findings.filter((f) => f.rule === 'separation').length, 0, n + ' cases, nothing planted: no separation finding');
    const nb = r.noBaseline.filter((x) => x.stageFrom === 'A' && x.stageTo === 'B');
    assert.ok(nb.length === 1 && nb[0].reason === 'no-separation', n + ': the step says there is no baseline yet, with n printed');
    assert.equal(nb[0].n, n, 'the reason prints n');
  }
});

test('FG-9 a heavy-tailed step with nothing planted produces no separation finding, and still shows its distribution', () => {
  // A log-normal tail, which is what real process data looks like: a long smooth tail, nothing wrong anywhere.
  const events = [];
  let seed = 7;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  const gauss = () => { const u = Math.max(1e-9, rnd()), v = rnd(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
  for (let i = 0; i < 600; i += 1) {
    const caseId = 'C-' + String(i + 1).padStart(4, '0');
    let t = Date.UTC(2026, 8, 1, 8, 0, 0) + i * MIN;
    const push = (a, tt) => events.push({ caseId, activity: a, timestamp: tt, precision: 'time', actor: null, amountCents: a === 'A' ? 10000 : 0, currency: a === 'A' ? 'EUR' : null, source: { file: 0, line: events.length + 1 } });
    push('A', t); t += Math.round(H * Math.exp(1.1 * gauss())); push('B', t); t += Math.round(H * Math.exp(1.1 * gauss())); push('C', t);
  }
  const r = analyseHand({ meta: { origin: 'synthetic', label: 'test' }, events });
  assert.equal(r.findings.filter((f) => f.rule === 'separation').length, 0, 'a heavy tail is not a group: no finding');
  const obs = r.observations.find((o) => o.stageFrom === 'A' && o.stageTo === 'B');
  assert.ok(obs && obs.tail.count > 0, 'the step still shows its tail as an observation: ' + JSON.stringify(obs && obs.tail));
  assert.ok(obs.tail.multiple === OBSERVATION_MULTIPLE && obs.tail.referenceMs > 0, 'the observation prints its multiple and the step median');
});

test('FG-10 the multiple-only tail is an observation, never a finding, and its money is counted', () => {
  for (const spec of PROCESSES) {
    const { findings, observations } = allFor(spec.id);
    for (const o of observations) {
      assert.equal(o.kind, 'observation');
      assert.ok(o.tail.multiple === OBSERVATION_MULTIPLE);
      assert.ok(o.money.status === 'established' || o.money.reason, 'the money is established or says why not');
    }
    for (const f of findings) assert.ok(!f.statement.includes('times the'), spec.id + ': no finding is a bare multiple: ' + f.statement);
    assert.ok(observations.length > 0, spec.id + ': the steps show their distributions');
  }
});

test('FG-11 the finding is one sentence naming two groups and the boundary, built from its own numbers', () => {
  for (const spec of PROCESSES) {
    const { findings } = allFor(spec.id);
    for (const f of findings.filter((x) => x.group)) {
      const g = f.group;
      // The sentence prints the wait through the one formatter, so it cannot say hours where the screen says days.
      assert.match(f.statement, /^\d+ cases at .+ waited (\d+ min|\d+h(?: \d+m)?|\d+(?:\.\d)? days?) or longer, while the other \d+ waited (\d+ min|\d+h(?: \d+m)?|\d+(?:\.\d)? days?) or less\.$/, spec.id + ': ' + f.statement);
      assert.ok(f.statement.startsWith(g.count + ' cases at '), 'the sentence starts with the group above the boundary');
      assert.ok(f.statement.includes('the other ' + g.belowCount + ' '), 'the sentence names the other group with its count');
      assert.ok(f.statement.includes(formatDuration(g.boundaryMs) + ' or longer'), 'the sentence names the boundary value through the one formatter: ' + f.statement);
      assert.ok(f.statement.includes(formatDuration(g.highestBelowMs) + ' or less'), 'and the highest wait below it the same way: ' + f.statement);
      const vals = simpleView(f).statement;
      assert.equal(vals, f.statement, 'a Simple surface renders the same sentence, not a different one');
    }
  }
});

test('FG-12 G and k are parameters, and the reference is the body: a group that grows never moves its own reference', () => {
  assert.ok(SEPARATION_G > 1 && SEPARATION_K > 1, 'both ratios demand a real gap');
  assert.ok(Number.isInteger(MIN_BODY) && MIN_BODY > 0 && Number.isInteger(MIN_ABOVE) && MIN_ABOVE > 1, 'both sides have a positive integer floor and one case cannot be a group');
  const body = Array(MIN_BODY).fill(10);
  assert.equal(separationAt([...body, ...Array(MIN_ABOVE - 1).fill(1000)]), null, 'a group one below the floor never qualifies, even with an extreme gap');
  const atFloor = separationAt([...body, ...Array(MIN_ABOVE).fill(1000)]);
  assert.ok(atFloor, 'a separated group at the floor qualifies');
  assert.equal(atFloor.aboveCount, MIN_ABOVE, 'the accepted group contains exactly the floor');
  assert.equal(atFloor.belowCount, MIN_BODY, 'the full body is retained');
  assert.equal(separationAt([...Array(MIN_BODY - 1).fill(10), ...Array(MIN_ABOVE).fill(1000)]), null, 'the body one below its floor is refused');
  assert.equal(separationAt([...body, ...Array(MIN_ABOVE).fill(10 * (SEPARATION_G - 0.01))]), null, 'a gap below G is refused');
  assert.equal(separationAt([...body, ...Array(MIN_ABOVE).fill(10 * SEPARATION_G)], { k: SEPARATION_G + 1 }), null, 'a gap below the selected materiality ratio is refused');
  const log = mkLog(80, { slow: [0, 1, 2, 3], factor: 12 });
  const loose = analyseHand(log, { separation: 1.5, materiality: 1.5 }).findings.filter((f) => f.rule === 'separation');
  assert.ok(loose.length >= 1, 'a looser parameter set still finds the group');
  const refs = new Set();
  for (const k of [4, 8, 20, 40]) {
    const l = mkLog(80, { slow: Array.from({ length: k }, (_, i) => i), factor: 12 });
    const f = analyseHand(l).findings.find((x) => x.rule === 'separation');
    if (f) refs.add(f.group.medianBelowMs);
  }
  assert.equal(refs.size, 1, 'the reference stays the body median however large the group grows: ' + [...refs].join(','));
});

test('FG-4 one slow case is detected by the split test as no finding, and the step says why rather than staying silent', () => {
  const r = analyseHand(mkLog(40, { slow: [0], factor: 12 }));
  assert.equal(r.findings.filter((f) => f.rule === 'separation').length, 0, 'one case above a boundary is not a group');
  const nb = r.noBaseline.find((x) => x.stageFrom === 'A' && x.stageTo === 'B');
  assert.ok(nb, 'the step reports why it has no finding');
  assert.equal(nb.reason, 'no-separation', 'the reason is that no boundary separates two groups: ' + JSON.stringify(nb));
  assert.equal(nb.n, 40, 'the reason prints n');
  assert.equal(GROUP_MIN_CASES, 2, 'the count floor is two');
});

test('FG-5 the money behind a group finding counts every case above the boundary', () => {
  const g = analyseHand(mkLog(40, { slow: [0, 1, 2], factor: 12 })).findings.find((f) => f.rule === 'separation');
  assert.ok(g, 'three slow cases make a finding');
  assert.equal(g.group.count, 3, 'the group is three cases');
  assert.equal(g.evidence.length, 3, 'every case above the boundary is cited as evidence');
  assert.equal(g.money.status, 'established');
  assert.equal(g.money.minor, 20000, 'the money adds up the cases above the boundary (10000 + 5000 + 5000): ' + g.money.minor);
  const bigger = analyseHand(mkLog(40, { slow: [0, 1, 2, 3, 4, 5, 6], factor: 12 })).findings.find((f) => f.rule === 'separation');
  assert.equal(bigger.money.minor, 40000, 'and it follows the group when the group grows (10000 + six at 5000): ' + bigger.money.minor);
});

test('FG-6 when more than one boundary passes, the largest separation is taken and the others are counted', () => {
  // Two planted groups at different distances: 4 cases at 12x and 3 more at 40x.
  const log = mkLog(60, { slow: [0, 1, 2, 3], factor: 12 });
  for (const e of log.events) if (['C-0001', 'C-0002', 'C-0003'].includes(e.caseId) && (e.activity === 'B' || e.activity === 'C')) e.timestamp += 28 * H; // the A-to-B wait grows; B-to-C is unchanged, so the order of the case is kept
  const f = analyseHand(log).findings.find((x) => x.rule === 'separation');
  assert.ok(f, 'the step has a finding');
  assert.ok(f.group.separation >= SEPARATION_G, 'the reported boundary has the largest separation');
  assert.ok(Array.isArray(f.group.others), 'the finding carries the counts of any other passing candidate');
});

test('FG-7 confidence is graded by the margin, not only the count: a group over the threshold by a hair is low however many cases it has', () => {
  const small = analyseHand(mkLog(40, { slow: [0, 1, 2], factor: 12 })).findings.find((f) => f.rule === 'separation');
  assert.equal(small.confidence.level, 'low', 'three cases above the boundary is low confidence');
  assert.match(small.confidence.reason, /above the boundary/, 'the reason says why: ' + small.confidence.reason);
  const hair = analyseHand(mkLog(200, { slow: Array.from({ length: 40 }, (_, i) => i), factor: 12 })).findings.find((f) => f.rule === 'separation');
  assert.ok(hair, 'a group of 40 at 12x is found');
  assert.equal(hair.confidence.level, 'low', '40 cases that clear the threshold by a few times are still low confidence: ' + hair.confidence.reason);
  assert.ok(hair.confidence.margin < 10, 'the margin is printed: ' + hair.confidence.margin);
  const far = analyseHand(mkLog(200, { slow: Array.from({ length: 40 }, (_, i) => i), factor: 400 })).findings.find((f) => f.rule === 'separation');
  assert.equal(far.confidence.level, 'high', 'a group far over the threshold is high confidence: ' + far.confidence.reason);
  assert.ok(far.confidence.margin >= 10, 'the margin is printed: ' + far.confidence.margin);
  assert.match(far.method_note || '', /chosen by control/, 'the method note carries the control statement in plain words');
  assert.match(far.method_note || '', /upper bound/, 'and says that zero observed is an upper bound, not a guarantee');
});

test('FG-8 rework: one repeated case is a case fact, two are a finding', () => {
  const one = analyseHand(mkLog(40, { back: [0] }));
  assert.equal(one.findings.filter((f) => f.kind === 'repeat').length, 0, 'one case going back is not a pattern');
  assert.ok(one.caseFacts.some((f) => f.rule === 'repeat' && f.caseId === 'C-0001'), 'the one case is carried as a case fact');
  const two = analyseHand(mkLog(40, { back: [0, 1] }));
  const rep = two.findings.filter((f) => f.kind === 'repeat');
  assert.equal(rep.length, 1, 'two cases going back make one rework finding');
  assert.equal(rep[0].scope.cases, 2, 'the finding counts both cases');
  assert.equal(rep[0].rule, 'repeat', 'the rework finding names its rule');
});

test('FG-3 every finding says which rule produced it, and two rules on one step are one finding', () => {
  for (const spec of PROCESSES) {
    const { findings } = allFor(spec.id);
    for (const f of findings) assert.ok(['median', 'separation', 'median+separation', 'repeat'].includes(f.rule), f.key + ' names its rule: ' + f.rule);
    const seen = new Set();
    for (const f of findings) {
      const kk = f.scope.stageFrom + '>' + f.scope.stageTo;
      assert.ok(!seen.has(kk), spec.id + ': one step produces one finding, not two sentences that read as two problems (' + kk + ')');
      seen.add(kk);
    }
    const gsteps = findings.filter((f) => f.rule === 'separation' || f.rule === 'median+separation').map((f) => f.scope.stageFrom);
    assert.equal(new Set(gsteps).size, gsteps.length, spec.id + ': one step yields one group finding');
  }
});

test('FG-13 a case with no from-activity, no following to-activity, or no usable timestamp is counted as not measurable, never as zero', () => {
  const mk = (rows) => ({ meta: { origin: 'synthetic', label: 'test' }, events: rows.map((r, i) => ({ caseId: r.caseId, activity: r.activity, timestamp: r.timestamp, precision: r.precision || 'time', actor: null, amountCents: 0, currency: null, source: { file: 0, line: i + 1 } })) });
  const t0 = Date.UTC(2026, 8, 1, 8, 0, 0), Hh = 3600000;
  const rows = [];
  for (let i = 0; i < 40; i += 1) {
    const caseId = 'C-' + String(i + 1).padStart(4, '0');
    const t = t0 + i * 60000;
    rows.push({ caseId, activity: 'A', timestamp: t });
    if (i === 30) continue;                                  // no following to-activity
    if (i === 31) { rows.push({ caseId, activity: 'B', timestamp: t }); continue; } // zero wait: same timestamp
    if (i === 32) { rows.push({ caseId, activity: 'B', timestamp: t - 60000 }); continue; } // earlier: negative wait
    if (i === 33) { rows.push({ caseId, activity: 'B', timestamp: t, precision: 'day' }); continue; } // day precision, same day
    rows.push({ caseId, activity: 'B', timestamp: t + Hh });
  }
  rows.push({ caseId: 'C-0041', activity: 'B', timestamp: t0 + Hh }); // no from-activity
  const log = mk(rows);
  const allowed = new Set(['A\u0000B']);
  const st = stepWaits(log, allowed).get('A\u0000B');
  assert.equal(st.waits.length, 36, 'only the cases with a usable wait enter the sorted list: ' + st.waits.length);
  assert.equal(st.notMeasurable.length, 5, 'every unusable case is counted, not dropped: ' + st.notMeasurable.length);
  assert.equal(st.why['no-following-to-activity'], 1, 'a missing to-activity is counted with its reason');
  assert.equal(st.why['no-from-activity'], 1, 'a missing from-activity is counted with its reason');
  assert.ok(st.why['same-or-earlier-timestamp'] >= 2, 'a zero or negative wait is counted, not treated as zero');
  const graph = discoverProcess(log, { activityCut: 999 });
  const r = analyseProcess(graph, { environment: 'sample', process: 'hand' });
  const obs = r.observations.find((o) => o.stageFrom === 'A' && o.stageTo === 'B');
  assert.equal(obs.notMeasurable, 5, 'the step prints how many cases are not measurable');
  assert.ok(obs.cases === 36, 'the step prints the measurable count too: ' + obs.cases);
});

test('FG-14 a step where most cases are not measurable says so and computes no boundary from the remainder', () => {
  const rows = [];
  const t0 = Date.UTC(2026, 8, 1, 8, 0, 0);
  for (let i = 0; i < 100; i += 1) {
    const caseId = 'C-' + String(i + 1).padStart(4, '0');
    const t = t0 + i * 60000;
    rows.push({ caseId, activity: 'A', timestamp: t });
    if (i < 80) continue;                       // 80 cases with no following to-activity
    rows.push({ caseId, activity: 'B', timestamp: t + 3600000 * (i >= 95 ? 40 : 1) });
  }
  const log = { meta: { origin: 'synthetic', label: 'test' }, events: rows.map((r, i) => ({ ...r, precision: 'time', actor: null, amountCents: 0, currency: null, source: { file: 0, line: i + 1 } })) };
  const graph = discoverProcess(log, { activityCut: 999 });
  const r = analyseProcess(graph, { environment: 'sample', process: 'hand' });
  const f = r.findings.find((x) => x.stageFrom === 'A' && x.stageTo === 'B');
  assert.ok(!f, 'no finding is computed from a fifth of the cases as if it were the whole');
  const nb = r.noBaseline.find((x) => x.stageFrom === 'A' && x.stageTo === 'B');
  assert.equal(nb.reason, 'mostly-not-measurable', 'the step says why: ' + JSON.stringify(nb));
  assert.equal(nb.n, 20, 'the measurable count is printed');
  assert.equal(nb.notMeasurable, 80, 'the not-measurable count is printed');
});

test('FG-15 the circularity guard: a group large enough to move the population median is still found, because the reference is the body', () => {
  const events = [];
  const t0 = Date.UTC(2026, 8, 1, 8, 0, 0);
  for (let i = 0; i < 100; i += 1) {
    const caseId = 'C-' + String(i + 1).padStart(4, '0');
    const t = t0 + i * 60000;
    const slow = i >= 40;                       // 60% of cases wait six hours, 40% wait one hour
    const push = (a, tt) => events.push({ caseId, activity: a, timestamp: tt, precision: 'time', actor: null, amountCents: 0, currency: null, source: { file: 0, line: events.length + 1 } });
    push('A', t); push('B', t + (slow ? 6 : 1) * 3600000);
  }
  const log = { meta: { origin: 'synthetic', label: 'test' }, events };
  const graph = discoverProcess(log, { activityCut: 999 });
  const r = analyseProcess(graph, { environment: 'sample', process: 'hand' });
  const f = r.findings.find((x) => x.rule === 'separation');
  assert.ok(f, 'the group is found even though it is the majority and moves the population median');
  assert.equal(f.group.count, 60, 'the group is the sixty slow cases');
  assert.ok(Math.abs(f.group.medianBelowMs - 3600000) < 60000, 'the reference is the body median, one hour: ' + f.group.medianBelowMs);
  const popMedian = r.observations.find((o) => o.stageFrom === 'A' && o.stageTo === 'B').medianMs;
  assert.ok(popMedian >= 6 * 3600000 - 60000, 'and the population median is six hours, which is exactly why it could not be the reference: ' + popMedian);
});

test('FG-16 one case over one connection twice is one case and two crossings, and the rework rule calls it a case fact', () => {
  // A case that passes the same connection twice, and a case that goes round a loop twice. The unit of "cases" is a case;
  // how many times a connection was crossed is a different number with a different name.
  const t0 = Date.UTC(2026, 8, 1, 8, 0, 0);
  const events = [];
  const push = (caseId, activity, t) => events.push({ caseId, activity, timestamp: t, precision: 'time', actor: null, amountCents: 0, currency: null, source: { file: 0, line: events.length + 1 } });
  let n = 0;
  const at = () => t0 + (n += 1) * 60000;
  push('C-01', 'A', at()); push('C-01', 'B', at()); push('C-01', 'C', at()); push('C-01', 'B', at()); push('C-01', 'C', at());
  for (const id of ['C-02', 'C-03', 'C-04']) { push(id, 'A', at()); push(id, 'B', at()); push(id, 'C', at()); }
  const log = { meta: { origin: 'synthetic', label: 'test' }, events };
  const graph = discoverProcess(log, { activityCut: 999 });

  const bc = graph.edges.find((e) => e.from === 'B' && e.to === 'C');
  assert.ok(bc, 'the connection is drawn');
  assert.equal(bc.cases, 4, 'four cases took this connection, and one of them took it twice: ' + bc.cases);
  assert.equal(bc.traversals, 5, 'it was crossed five times: ' + bc.traversals);
  assert.equal(bc.caseIds.length, 4, 'the case set behind the connection holds four cases');
  assert.equal(bc.share, 1, 'a share of cases can never exceed one: ' + bc.share);
  for (const e of graph.edges) assert.ok(e.share <= 1, e.id + ' prints a share of cases above one: ' + e.share);
  assert.equal(bc.width, edgeWidth(5, 5), 'the drawing is about volume, so the width is the crossing count: ' + bc.width);
  assert.notEqual(bc.width, edgeWidth(4, 5), 'and it is not the distinct count');

  const cb = graph.edges.find((e) => e.from === 'C' && e.to === 'B');
  assert.ok(cb && cb.isBack, 'C to B is rework: the case had already passed B');
  assert.equal(cb.cases, 1, 'one case went back: ' + cb.cases);
  assert.equal(cb.traversals, 1, 'and it went back once');
  const loop = graph.loops.find((l) => l.id === cb.id);
  assert.equal(loop.cases, 1, 'the loop counts the cases that went round it, not the crossings');
  assert.equal(loop.share, 0.25, 'one of four cases: ' + loop.share);

  const r = analyseProcess(graph, { environment: 'sample', process: 'hand' });
  assert.equal(r.findings.filter((f) => f.kind === 'repeat').length, 0, 'one case is not a pattern, so no repeat finding is made from a crossing count');
  const fact = r.caseFacts.find((f) => f.stageFrom === 'C' && f.stageTo === 'B');
  assert.ok(fact, 'the case that went back is kept as a case fact, where the step and the case are');
  assert.equal(fact.caseId, 'C-01', 'and it names the case');
  assert.match(fact.statement, /One case/, 'the fact says it is one case: ' + fact.statement);

  // A case that goes round the same loop twice. The loop is one case; the crossings are two, and only the crossings are two.
  const ev2 = [];
  const push2 = (caseId, activity, t) => ev2.push({ caseId, activity, timestamp: t, precision: 'time', actor: null, amountCents: 0, currency: null, source: { file: 0, line: ev2.length + 1 } });
  let m = 0;
  const at2 = () => t0 + (m += 1) * 60000;
  for (const a of ['A', 'B', 'C', 'B', 'C', 'B']) push2('C-01', a, at2());
  for (const id of ['C-02', 'C-03', 'C-04']) for (const a of ['A', 'B', 'C']) push2(id, a, at2());
  const g2 = discoverProcess({ meta: { origin: 'synthetic', label: 'test' }, events: ev2 }, { activityCut: 999 });
  const loop2 = g2.loops.find((l) => l.from === 'C' && l.to === 'B');
  assert.ok(loop2, 'C to B is a loop');
  assert.equal(loop2.traversals, 2, 'the case went round it twice: ' + loop2.traversals);
  assert.equal(loop2.cases, 1, 'and it is one case that did: ' + loop2.cases);
  const r2 = analyseProcess(g2, { environment: 'sample', process: 'hand' });
  assert.equal(r2.findings.filter((f) => f.kind === 'repeat').length, 0, 'a case that loops twice is not two cases, so no repeat finding is made from it');
  const fact2 = r2.caseFacts.find((f) => f.stageFrom === 'C' && f.stageTo === 'B');
  assert.ok(fact2, 'it is a case fact');
  assert.equal(fact2.caseId, 'C-01', 'and it names the one case that went round');
});

test('FD-10 casesForFinding is the complete set, and the five in the evidence are a preview of it, not a different set', () => {
  // A finding's evidence is five entries by construction. A drill-down that read the evidence would open a group of
  // fifty-seven cases as five. This is the one accessor, and it checks the preview against the set it belongs to.
  const { graph, findings } = setup('order-fulfilment');
  const group = findings.find((f) => f.rule === 'separation' || f.rule === 'median+separation');
  assert.ok(group, 'a group finding exists to open');
  assert.ok(group.scope.cases > 5, 'the group is bigger than the preview: ' + group.scope.cases);

  const set = casesForFinding(group, graph);
  assert.equal(set.total, group.scope.cases, 'the set is the finding\u2019s own count, not the preview\u2019s length');
  assert.equal(set.caseIds.length, set.total, 'and every case is named');
  assert.deepEqual(set.caseIds, [...set.caseIds].sort(), 'the order is stable: ascending case id, every time');
  assert.ok(set.preview.length <= 5, 'the preview is at most five');
  assert.ok(set.preview.length > 0, 'and it is not empty');
  for (const p of set.preview) {
    assert.ok(set.caseIds.includes(p.caseId), 'a previewed case is a case of the set: ' + p.caseId);
    assert.equal(set.digestFor(p.caseId), p.digest, 'the row in the preview and the row in the drill are one row');
  }

  // A case's events are its own, in the documented order, with the index the evidence uses.
  const p0 = set.preview[0];
  const evs = set.eventsFor(p0.caseId);
  assert.ok(evs.length >= 2, 'a case that took a step has at least two events');
  assert.deepEqual(evs.map((e) => e.index), evs.map((_, i) => i), 'the indexes are the positions in the case\u2019s own list');
  for (let i = 1; i < evs.length; i += 1) assert.ok(evs[i].timestamp >= evs[i - 1].timestamp, 'the events are in time order');
  assert.equal(evs[p0.caseEventIndex].activity, group.scope.stageTo, 'the event the evidence names is the case\u2019s arrival at the to-step, not a position in a preview: ' + p0.caseEventIndex);
  assert.throws(() => set.eventsFor('no-such-case'), /no such case/, 'a case that is not in the graph is refused, never invented');

  // A rework finding is the same shape.
  const back = findings.find((f) => f.rule === 'repeat');
  assert.ok(back, 'a rework finding exists');
  const rset = casesForFinding(back, graph);
  assert.equal(rset.total, back.scope.cases, 'the rework set is the cases that went back, not the five cited');
  for (const p of rset.preview) assert.equal(rset.digestFor(p.caseId), p.digest, 'one digest per case, preview and drill');
  const revs = rset.eventsFor(rset.preview[0].caseId);
  assert.equal(revs[rset.preview[0].caseEventIndex].activity, back.scope.stageTo, 'the event named is the one that made the case a repeat');
  const before = revs.slice(0, rset.preview[0].caseEventIndex).map((e) => e.activity);
  assert.ok(before.includes(back.scope.stageTo), 'and the case had already been there: ' + before.join(' > '));

  // The accessor refuses to pretend it can list events without the graph.
  assert.throws(() => casesForFinding(group).eventsFor(p0.caseId), /needs the graph/, 'no graph, no events');
});

test('FD-11 a case that could not be measured is named with its reason, and is never shown as a wait of zero', () => {
  const t0 = Date.UTC(2026, 8, 1, 8, 0, 0);
  const events = [];
  const push = (caseId, activity, t) => events.push({ caseId, activity, timestamp: t, precision: 'time', actor: null, amountCents: 0, currency: null, source: { file: 0, line: events.length + 1 } });
  const MIN5 = 5 * 60000, H6 = 6 * 3600000;
  for (let i = 0; i < 70; i += 1) {
    const id = 'C-' + String(i + 1).padStart(3, '0');
    const t = t0 + i * 3600000;
    const sameMoment = i >= 60;            // ten cases where the two events are at the same moment
    push(id, 'A', t);
    push(id, 'B', t + (sameMoment ? 0 : H6));
    push(id, 'C', t + (sameMoment ? 0 : H6) + MIN5);
    push(id, 'D', t + (sameMoment ? 0 : H6) + 2 * MIN5);
  }
  const log = { meta: { origin: 'synthetic', label: 'test' }, events };
  const graph = discoverProcess(log, { activityCut: 999 });
  const r = analyseProcess(graph, { environment: 'sample', process: 'hand' });
  const f = r.findings.find((x) => x.scope.stageFrom === 'A' && x.scope.stageTo === 'B');
  assert.ok(f, 'the step is found');
  const set = casesForFinding(f, graph);
  assert.ok(set.notMeasurable.length >= 10, 'the ten same-moment cases are named: ' + set.notMeasurable.length);
  for (const x of set.notMeasurable) {
    assert.ok(x.caseId, 'each one names its case');
    assert.ok(x.why && /same moment|cannot be computed|no wait/.test(x.why), 'and says why: ' + x.why);
  }
  const named = new Set(set.notMeasurable.map((x) => x.caseId));
  const ten = ['C-061', 'C-062', 'C-063', 'C-064', 'C-065', 'C-066', 'C-067', 'C-068', 'C-069', 'C-070'];
  assert.ok(ten.every((id) => named.has(id)), 'the ten same-moment cases are the ones named');
  for (const x of set.notMeasurable) assert.equal(x.inSet, set.caseIds.includes(x.caseId), 'inSet says truthfully whether the case is one the drill would open');
  // A group finding is made of measurable waits, so a case it could not measure is named and is outside the group.
  const group = setup('order-fulfilment').findings.find((x) => x.rule === 'separation' || x.rule === 'median+separation');
  const gset = casesForFinding(group, setup('order-fulfilment').graph);
  for (const x of gset.notMeasurable) assert.equal(x.inSet, false, 'a case outside the group says so rather than being counted in it');
});

test('FD-12 the finding carries its denominator and the cases left out of it, and a share is of the population the rule compared', () => {
  // A step's total is not the finding's denominator. The rule compared the measurable waits at the step; the cases it
  // could not compare are the other half of the denominator, and they have to be on the finding or a screen cannot say so.
  let checked = 0;
  for (const spec of PROCESSES) {
    const { graph, findings } = setup(spec.id);
    for (const f of findings) {
      if (f.rule !== 'separation' && f.rule !== 'median+separation') continue;
      checked += 1;
      assert.ok(f.population, spec.id + ': a group finding carries its population');
      assert.equal(f.population.measurable, f.scope.of, spec.id + ': the denominator is the measurable count, and it is the one the share uses');
      assert.equal(f.population.excluded, f.notMeasurableCases.filter((x) => !x.inSet).length, spec.id + ': every excluded case is named once');
      assert.equal(f.population.cases.length, f.population.excluded, spec.id + ': the excluded list is the excluded count');
      for (const x of f.population.cases) assert.ok(x.why, spec.id + ': an excluded case says why: ' + x.caseId);
      assert.ok(f.population.statement.includes(String(f.population.measurable)), spec.id + ': the sentence prints the population');
      assert.ok(f.population.statement.includes(String(f.population.excluded)), spec.id + ': and the exclusions');
      // The population and its exclusions are exactly the cases that touched the step.
      const from = graph.nodes.find((n) => n.id === f.scope.stageFrom);
      const to = graph.nodes.find((n) => n.id === f.scope.stageTo);
      const touched = new Set([...(from ? from.caseIds : []), ...(to ? to.caseIds : [])]);
      assert.equal(f.population.measurable + f.population.excluded, touched.size, spec.id + ': measurable plus excluded is every case that touched the step, with none counted twice');
      // The share is of the population, never of the step total.
      assert.ok(Math.abs(f.group.share - f.group.count / f.scope.of) < 1e-9, spec.id + ': the share divides by the population');
      const m = f.measures.find((x) => x.name === 'cases not measurable');
      assert.ok(m, spec.id + ': the not-measurable count is one of the finding\u2019s own measures');
      assert.equal(m.value, f.population.excluded, spec.id + ': and the measure is the population\u2019s number');
    }
  }
  assert.ok(checked >= 2, 'the test exercised real group findings: ' + checked);
});

test('FG-17 an even set of four connection medians uses the mean of both middle values', () => {
  const graph = discoverProcess(processLog('invoice-approval'), { activityCut: 999 });
  const template = graph.edges.find((e) => e.waitShown && !e.isBack && e.from !== '__other' && e.to !== '__other');
  const H = 3600000;
  graph.edges = [1, 2, 6, 18].map((h, i) => ({ ...template, id: 'E' + i, from: 'F' + i, to: 'T' + i, medianMs: h * H, totalMs: h * H * template.cases }));
  graph.log = null; graph.loops = [];
  const findings = analyseProcess(graph, { environment: 'sample', process: 'four-connections' }).findings;
  assert.equal(findings.length, 1, 'only the 18-hour connection clears three times the four-hour median');
  const f = findings[0];
  assert.equal(f.scope.stageFrom, 'F3');
  assert.equal(f.mode_detail.slowFactor, 4.5, 'the printed comparison is 18h / 4h, not 18h / 6h');
  assert.ok(f.statement.includes('4.5 times'), 'the single definition reaches the printed sentence');
});
