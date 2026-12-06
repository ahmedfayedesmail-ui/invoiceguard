// The method page renders from this array. These properties are what stop it describing a rule the engine does not run.
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { RULES, findingSentence, shippedRules } from '../../web/app/model/rules.js';
import { timesText } from '../../web/app/model/sentences.js';
import { SEPARATION_G, SEPARATION_K, MIN_BODY, MIN_ABOVE, OBSERVATION_MULTIPLE, DEFAULT_MULTIPLE, GROUP_MIN_CASES, CONFIDENCE_MARGIN } from '../../web/app/model/finding.js';

test('RU-1 every rule carries the seven fields the method section renders', () => {
  for (const r of RULES) {
    for (const k of ['id', 'simpleName', 'advancedName', 'threshold', 'tests', 'population', 'limit', 'state']) assert.ok(r[k] !== undefined && r[k] !== null && r[k] !== '', r.id + ': ' + k + ' is present');
    assert.ok(r.threshold && typeof r.threshold.value === 'number' && r.threshold.unit, r.id + ': the threshold is a value with a unit');
    assert.ok(['shipped', 'hidden'].includes(r.state), r.id + ': the state is shipped or hidden');
    assert.ok(r.tests.length > 20 && r.limit.length > 20, r.id + ': the sentence and the limit say something');
  }
});

test('RU-2 every shipped rule\u2019s threshold is the engine constant it runs on, and a new rule cannot slip in a typed number', () => {
  // The map is the contract: a shipped rule that is not named here fails the test, so the registry cannot grow a number
  // that was typed rather than imported.
  const ENGINE = {
    median: { value: DEFAULT_MULTIPLE },
    separation: { value: SEPARATION_G, unit: [String(SEPARATION_K)], population: [String(MIN_BODY), String(MIN_ABOVE)] },
    repeat: { value: GROUP_MIN_CASES },
    tail: { value: OBSERVATION_MULTIPLE, unit: [String(OBSERVATION_MULTIPLE)] },
  };
  for (const r of shippedRules()) {
    const want = ENGINE[r.id];
    assert.ok(want, r.id + ' is shipped but has no engine constant mapped for its threshold: add it to the map, never a typed number');
    assert.equal(r.threshold.value, want.value, r.id + ': the threshold value is the engine constant');
    for (const part of want.unit || []) assert.ok(r.threshold.unit.includes(part), r.id + ': the unit reads from the constant, missing ' + part);
    for (const part of want.population || []) assert.ok(r.population.includes(part), r.id + ': the population reads from the constant, missing ' + part);
  }
  assert.deepEqual(Object.keys(ENGINE).sort(), shippedRules().map((r) => r.id).sort(), 'the map and the shipped set are the same rules');
  // The tail's sentence must carry the same number as its threshold, from the same constant.
  const tail = RULES.find((r) => r.id === 'tail');
  assert.ok(tail.tests.includes(String(OBSERVATION_MULTIPLE) + ' times'), 'the tail sentence reads its number from the constant: ' + tail.tests);
});

test('RU-3 a rule that is not running is not shipped, and nothing in the shipped set claims to be the minority detector', () => {
  assert.equal(RULES.find((r) => r.id === 'concentration').state, 'hidden');
  assert.ok(!shippedRules().some((r) => r.id === 'concentration'), 'the concentration rule is not shipped');
  const median = shippedRules().find((r) => r.id === 'median');
  assert.match(median.limit, /not a minority detector/i, 'the median rule says in words that it is not a minority detector');
});

test('RU-4 the Simple sentence stands on its own, and it cannot grow a typed number', () => {
  for (const r of RULES) {
    const t = r.simpleSentence;
    assert.ok(typeof t === 'string' && t.length >= 40 && t.length <= 220, r.id + ': the sentence is present and between 40 and 220 characters (' + (t ? t.length : 0) + ')');
    assert.match(t, /^[A-Z]/, r.id + ': it starts with a capital');
    assert.match(t, /\.$/, r.id + ': it ends with a full stop');
    const allowed = String(r.threshold.value) + ' ' + r.threshold.unit;
    const digits = t.match(/\d+(?:\.\d+)?/g) || [];
    for (const d of digits) assert.ok(allowed.includes(d), r.id + ': the number ' + d + ' in the Simple sentence does not come from the threshold (' + allowed + ')');
    assert.ok(!/\b(boundary|decile|population|stratum|percentile|p-value)\b/i.test(t), r.id + ': no jargon in the Simple sentence');
  }
});

test('RU-5 the sentence a finding prints is the registry\u2019s, with the step named, and no page composes one', () => {
  // Two products describing one rule in two ways is the defect this closes. The registry owns the sentence; the finding
  // record owns the figures; a page prints and composes nothing.
  const ctx = { from: 'From step', to: 'To step', cases: 12, of: 40, usual: '6h 24m', count: 9, below: 31, boundary: '1.5 days', highest: '2h' };
  for (const r of RULES.filter((x) => x.state === 'shipped')) {
    const s = findingSentence(r.id, ctx);
    assert.ok(typeof s === 'string' && s.length > 20, r.id + ': the registry builds a sentence for a finding');
    if (r.id === 'tail') continue; // an observation is not a finding row
    assert.ok(s.includes('From step') && s.includes('To step'), r.id + ': the sentence names the connection it is about: ' + s);
    assert.ok(!/\b(the two|both of them)\b/.test(s), r.id + ': no pronoun standing in for something the sentence never introduced');
  }
  // The rework sentence names the connection and the count, and carries no threshold in prose.
  const rep = findingSentence('repeat', ctx);
  assert.match(rep, /12 cases went back from From step to To step/, 'the rework sentence names the count and the connection: ' + rep);
  assert.ok(!/2 or more|two or more/.test(rep), 'and does not interpolate the rule threshold into prose: ' + rep);
  assert.equal(findingSentence('median+separation', ctx), findingSentence('separation', ctx), 'a merged finding keeps the sentence of the rule that made the claim');
  assert.equal(findingSentence('no-such-rule', ctx), null, 'an unknown rule has no sentence rather than an invented one');

  // And the page that renders findings contains no sentence composer of its own.
  const src = fs.readFileSync(path.resolve(import.meta.dirname, '../../web/app/pages/findings.js'), 'utf8');
  assert.ok(!/This step takes|the usual wait is|Cases pass .* twice/.test(src), 'the findings page composes no sentence for a finding');
  assert.match(src, /findingSentence\(f\.rule, \{/, 'it prints the registry sentence for the rule, built from the finding\u2019s figures');
});

test('RU-6 a rule sentence names what it compares, so it cannot lean on a pronoun with nothing behind it', () => {
  // "the gap between the two" had no antecedent: the clause before it introduced a set and a comparison, not a pair.
  const sep = RULES.find((r) => r.id === 'separation');
  assert.match(sep.simpleSentence, /lowest wait among those slow cases/, 'the sentence names the first quantity: the lowest wait among the slow cases');
  assert.match(sep.simpleSentence, /highest among the rest/, 'and the second: the highest wait among the rest');
  assert.ok(!/\bthe two\b|\bthese two\b|\bboth of them\b/.test(sep.simpleSentence), 'no pronoun standing in for a pair the sentence never introduced');
  for (const r of RULES) {
    if (r.id !== 'separation') continue;
    assert.match(findingSentence(r.id, { from: 'A', to: 'B', count: 3, below: 7, boundary: '1 day', highest: '2h' }), /^3 cases at A \u2192 B waited/, 'and it is what the finding prints');
  }
});

test('RU-7 one sentence per finding: the record\u2019s statement is the registry\u2019s sentence, and no file composes a second', async () => {
  const { PROCESSES, processLog } = await import('../../web/app/model/process-library.js');
  const { discoverProcess } = await import('../../web/app/model/process-graph.js');
  const { analyseProcess } = await import('../../web/app/model/finding.js');
  const { formatDuration } = await import('../../web/app/model/duration.js');
  let n = 0;
  for (const spec of PROCESSES) {
    const graph = discoverProcess(processLog(spec.id), { activityCut: 999 });
    for (const f of analyseProcess(graph, { environment: 'sample', process: spec.id }).findings) {
      const expected = findingSentence(f.rule, {
        from: f.scope.stageFrom, to: f.scope.stageTo, cases: f.scope.cases, of: f.scope.of,
        usual: formatDuration(f.mode_detail.medianMs),
        multiple: f.mode_detail.slowFactor,
        count: f.group ? f.group.count : null, below: f.group ? f.group.belowCount : null,
        boundary: f.group ? formatDuration(f.group.boundaryMs) : null, highest: f.group ? formatDuration(f.group.highestBelowMs) : null,
      });
      assert.equal(f.statement, expected, spec.id + ': the record carries the registry\u2019s sentence, not one of its own');
      n += 1;
    }
  }
  assert.ok(n >= 5, 'the test exercised real findings: ' + n);
  // And no file builds a sentence for a finding outside the sentences module.
  for (const rel of ['web/app/model/finding.js', 'web/app/pages/findings.js', 'web/app/pages/process.js']) {
    const src = fs.readFileSync(path.resolve(import.meta.dirname, '../../' + rel), 'utf8');
    assert.ok(!/Cases wait longer than usual between|Cases pass ' \\+ from|waited ' \\+ .*or longer, while the other/.test(src), rel + ' composes a sentence for a finding');
  }
});

test('RU-9 the median sentence states its claim: the multiple, the step, this step\u2019s wait and the population, and one meaning for "usual"', async () => {
  // "Cases wait longer than usual between X and Y: 900 of 900 cases, the usual wait is 1 day." said neither what it
  // compared against nor how far out the step was, and used "usual" for two different quantities: the process's usual
  // wait between steps and this step's own wait. A sentence for this rule carries the multiple, and one "usual".
  const { PROCESSES, processLog } = await import('../../web/app/model/process-library.js');
  const { discoverProcess } = await import('../../web/app/model/process-graph.js');
  const { analyseProcess } = await import('../../web/app/model/finding.js');
  const { formatDuration } = await import('../../web/app/model/duration.js');
  let checked = 0;
  for (const spec of PROCESSES) {
    const graph = discoverProcess(processLog(spec.id), { activityCut: 999 });
    const { findings } = analyseProcess(graph, { environment: 'sample', process: spec.id });
    for (const f of findings.filter((x) => x.rule === 'median')) {
      checked += 1;
      const t = f.statement;
      const m = f.mode_detail.slowFactor;
      assert.ok(m != null, spec.id + ': the median finding carries the comparison it was made on');
      assert.ok(t.includes('about ' + timesText(m) + ' times as long as a step usually takes in this process'), spec.id + ': the sentence prints the multiple: ' + t);
      assert.ok((t.match(/usual/gi) || []).length <= 1, spec.id + ': "usual" is one word for one quantity: ' + t);
      assert.ok(!/\b(\d[\d,]*) of \1 cases\b/.test(t), spec.id + ': the population is not printed as a count of itself: ' + t);
      assert.ok(t.includes(f.scope.stageFrom) && t.includes(f.scope.stageTo), spec.id + ': the sentence names the step it is about: ' + t);
      assert.ok(t.includes(formatDuration(f.mode_detail.medianMs)), spec.id + ': the sentence prints this step\u2019s wait through the one formatter: ' + t);
    }
  }
  assert.ok(checked >= 5, 'the test exercised real median sentences: ' + checked);
});

test('RU-10 a rule that is not built says so in every line the method page renders', () => {
  // The owner's rule, 2026-12-06: a registry line describing something unbuilt says "Not built" the way the
  // concentration rule already did in its limit. A hidden rule's population described a test that does not run, in the
  // present tense, which is the same defect one line to the left.
  for (const r of RULES.filter((x) => x.state !== 'shipped')) {
    assert.match(r.limit, /not built/i, r.id + ': the limit says it is not built: ' + r.limit);
    assert.match(r.population, /not built/i, r.id + ': the population says it is not built: ' + r.population);
  }
});

test('RU-12 the rules document describes the code and cites it: every constant row points at the line that defines it', () => {
  // A constant cited to file and line is only worth citing if the citation is checked. This reads the table in
  // docs/product/RULES.md, opens the cited line and compares it with the constant the engine exports.
  const ENGINE = { GROUP_MIN_CASES, DEFAULT_MULTIPLE, SEPARATION_G, SEPARATION_K, MIN_BODY, MIN_ABOVE, OBSERVATION_MULTIPLE, CONFIDENCE_MARGIN };
  const doc = fs.readFileSync(new URL('../../docs/product/RULES.md', import.meta.url), 'utf8');
  const rows = [...doc.matchAll(/^\|\s*`([A-Z_]+)`\s*\|\s*(-?[\d.]+)\s*\|\s*`([^`:]+):(\d+)`\s*\|$/gm)];
  assert.deepEqual(rows.map((m) => m[1]).sort(), Object.keys(ENGINE).sort(), 'the table names every engine constant, and nothing that is not one');
  for (const [, name, value, file, line] of rows) {
    assert.equal(Number(value), ENGINE[name], name + ': the table value is the value the engine exports');
    const src = fs.readFileSync(new URL('../../' + file, import.meta.url), 'utf8').split('\n');
    const at = src[Number(line) - 1];
    assert.ok(at !== undefined, name + ': ' + file + ':' + line + ' is past the end of the file');
    assert.ok(at.includes('const ' + name + ' ='), name + ': ' + file + ':' + line + ' does not define it: ' + at);
    assert.ok(new RegExp('const ' + name + ' = ' + value + '\\b').test(at), name + ': ' + file + ':' + line + ' defines it as something other than ' + value + ': ' + at);
  }
});

test('RU-13 the unbuilt design stays out of the rules document and out of the registry\u2019s shipped set', () => {
  const doc = fs.readFileSync(new URL('../../docs/product/RULES.md', import.meta.url), 'utf8');
  const unbuilt = fs.readFileSync(new URL('../../docs/product/RULES-UNBUILT.md', import.meta.url), 'utf8');
  assert.ok(doc.includes('RULES-UNBUILT.md'), 'the rules document points at the unbuilt design instead of repeating it');
  assert.ok(!/concentration|stratification|stratum|decile/i.test(doc), 'the rules document describes only what runs: it names no unbuilt rule');
  const head = unbuilt.split('\n').filter((l) => l.trim()).slice(0, 3).join(' ');
  assert.match(head, /not built/i, 'the unbuilt document says so at the top: ' + head);
  for (const r of RULES.filter((x) => x.state !== 'shipped')) {
    assert.ok(unbuilt.includes(r.id), 'the unbuilt document carries the design of the hidden rule ' + r.id);
    assert.ok(!doc.includes(r.id), 'the rules document does not describe the hidden rule ' + r.id);
  }
});

test('RU-11 every population and limit is asserted per rule and the matching engine behaviour is exercised', async () => {
  // Exact per-rule text is intentional: changing a claim requires reviewing this assertion and its behaviour together.
  const expected = {
    median: [
      'every connection drawn in the process that has a measured wait, is not rework and touches no merged step',
      'It needs about half the cases: a group smaller than half of them does not move a median, so this rule is not a minority detector. The share at which it stops seeing a group was measured by the peer\u2019s grid, not in this archive, and no number from that sweep is printed here until the sweep is in the repository.',
    ],
    separation: [
      'the measurable waits of one step, at least ' + MIN_BODY + ' at or below the boundary and ' + MIN_ABOVE + ' above it, pooled across every variant that passes through the step',
      'An extreme-mode detector only. It compares the lowest wait above a boundary with the highest wait below it, so a larger body can raise the reference and hide a slow group. A modest difference need not pass either ratio. It is not the main path. Per-variant separation is not built; the current test pools variants, so a difference between paths can look like a group.',
    ],
    repeat: ['every case in the log, by presence', 'It records that a step happened twice, not who caused it or why.'],
    tail: ['the measurable waits of one step', 'An observation, never a finding: a tail is the shape of a distribution, and on real data a heavy tail contains plenty of cases there with nothing wrong.'],
    concentration: ['Not built. The design is each stratum of each step, one family across the whole file; a value would need 10 cases to be tested', 'Not built. It is the intended main detector and it must not be described as running until it does.'],
  };
  assert.deepEqual(Object.keys(expected).sort(), RULES.map((r) => r.id).sort(), 'no population or limit bypasses review');
  for (const r of RULES) {
    assert.equal(r.population, expected[r.id][0], r.id + ': population differs from the reviewed implementation contract');
    assert.equal(r.limit, expected[r.id][1], r.id + ': limit differs from the reviewed implementation contract');
  }
  const { separationAt, stepWaits, analyseProcess } = await import('../../web/app/model/finding.js');
  const body = Array(MIN_BODY).fill(100);
  assert.equal(separationAt([...body, ...Array(MIN_ABOVE - 1).fill(10000)]), null, 'the count floor is enforced');
  assert.ok(separationAt([...body, ...Array(MIN_ABOVE).fill(10000)]), 'an extreme mode at the floor qualifies');
  assert.equal(separationAt([...body, ...Array(MIN_ABOVE).fill(110)]), null, 'a modest shift is not an extreme mode');
  assert.equal(separationAt([...body.slice(1), 5000, ...Array(MIN_ABOVE).fill(10000)]), null, 'one high body maximum can hide the slow group');
  const events = [];
  for (let i = 0; i < MIN_BODY + MIN_ABOVE; i++) {
    const wait = i < MIN_BODY ? 100 : 10000;
    for (const [activity, timestamp] of [['A', 0], ['B', wait], [i < MIN_BODY ? 'X' : 'Y', wait + 10]]) events.push({ caseId: 'C' + i, activity, timestamp, precision: 'time' });
  }
  const st = stepWaits({ events }, new Set(['A\u0000B'])).get('A\u0000B');
  assert.equal(st.waits.length, MIN_BODY + MIN_ABOVE, 'different paths are pooled at the same step, not stratified');
  const { PROCESSES, processLog } = await import('../../web/app/model/process-library.js');
  const { discoverProcess } = await import('../../web/app/model/process-graph.js');
  let repeat = 0, tail = 0, median = 0;
  for (const p of PROCESSES) {
    const graph = discoverProcess(processLog(p.id), { activityCut: 999 });
    const r = analyseProcess(graph, { environment: 'sample', process: p.id });
    assert.ok(r.observations.every((o) => o.rule === 'tail'), 'tails remain observations');
    assert.ok(!r.findings.some((f) => ['tail', 'concentration', 'variant-difference'].includes(f.rule)), 'unbuilt rules and tails never become findings');
    tail += r.observations.length;
    for (const f of r.findings) {
      if (f.rule === 'repeat') { repeat++; assert.ok(f.scope.cases >= GROUP_MIN_CASES); }
      if (f.rule === 'median') {
        median++;
        const edge = graph.edges.find((e) => e.from === f.scope.stageFrom && e.to === f.scope.stageTo);
        assert.ok(edge.waitShown && !edge.isBack && edge.from !== '__other' && edge.to !== '__other');
      }
    }
  }
  assert.ok(repeat && tail && median, 'all shipped populations exercised');
});

test('RU-14 a superseded behaviour named in RULES.md appears only on a line that says it was superseded', () => {
  const doc = fs.readFileSync(new URL('../../docs/product/RULES.md', import.meta.url), 'utf8').split('\n');
  const SUPERSEDED = ['upper middle', 'upper of the two'];
  const MARK = /correction|earlier|replaced|superseded|changed in code/i;
  let seen = 0;
  for (const [i, line] of doc.entries()) for (const p of SUPERSEDED) if (line.toLowerCase().includes(p)) {
    seen += 1;
    assert.match(line, MARK, 'line ' + (i + 1) + ' names the superseded behaviour "' + p + '" without saying it was superseded: ' + line);
  }
  assert.ok(seen >= 1, 'the correction itself is recorded');
});
