// THE RULES AS DATA. The method section renders from this array, so the page cannot describe a rule the engine no longer
// runs and cannot print a threshold that has moved. Every value here is imported from the engine, never typed twice.
import { sentenceForRule, sentenceRule } from './sentences.js';
import { SEPARATION_G, SEPARATION_K, MIN_BODY, MIN_ABOVE, OBSERVATION_MULTIPLE, DEFAULT_MULTIPLE, GROUP_MIN_CASES } from './finding.js';

/**
 * findingSentence(ruleId, ctx) -> the one sentence a finding prints, built by the registry that defines the rule.
 * The context is the finding's own figures: from, to, cases, of, usual, multiple, count, below, boundary, highest. A surface prints
 * this and composes nothing, and a merged finding keeps the sentence of the rule that made the claim (a group at one step).
 * The sentence names the connection it is about: a row is one connection, and a sentence that does not say which is a
 * sentence a reader has to finish for themselves.
 */
export function findingSentence(ruleId, ctx = {}) {
  const built = sentenceForRule(ruleId, ctx);
  if (built) return built;
  const r = RULES.find((x) => x.id === sentenceRule(ruleId));
  return r ? r.simpleSentence : null;
}

export const RULES = [
  {
    id: 'median',
    simpleName: 'A step that is slow for everyone',
    advancedName: 'Usual-wait rule',
    threshold: { value: DEFAULT_MULTIPLE, unit: 'times the usual wait between steps' },
    simpleSentence: 'One step takes ' + DEFAULT_MULTIPLE + ' times as long as steps usually take in this process, and it takes that long for almost every case that passes through it.',
    tests: 'whether a step\u2019s usual wait is at least three times the usual wait between steps in this process',
    population: 'every connection drawn in the process that has a measured wait, is not rework and touches no merged step',
    limit: 'It needs about half the cases: a group smaller than half of them does not move a median, so this rule is not a minority detector. The share at which it stops seeing a group was measured by the peer\u2019s grid, not in this archive, and no number from that sweep is printed here until the sweep is in the repository.',
    state: 'shipped',
  },
  {
    id: 'separation',
    simpleName: 'Two groups at one step',
    advancedName: 'Separation rule',
    threshold: { value: SEPARATION_G, unit: 'times the highest wait below the boundary (G); ' + SEPARATION_K + ' times the median below it (k)' },
    simpleSentence: 'Some cases wait far longer than every other case at the same step, and the lowest wait among those slow cases is separated from the highest among the rest by a gap too wide for one group.',
    tests: 'whether a step\u2019s waits split into two groups with a gap between them, the lowest above the boundary against the highest and the median below it',
    population: 'the measurable waits of one step, at least ' + MIN_BODY + ' at or below the boundary and ' + MIN_ABOVE + ' above it, pooled across every variant that passes through the step',
    limit: 'An extreme-mode detector only. It compares the lowest wait above a boundary with the highest wait below it, so a larger body can raise the reference and hide a slow group. A modest difference need not pass either ratio. It is not the main path. Per-variant separation is not built; the current test pools variants, so a difference between paths can look like a group.',
    state: 'shipped',
  },
  {
    id: 'repeat',
    simpleName: 'A case that went back',
    advancedName: 'Rework rule',
    threshold: { value: GROUP_MIN_CASES, unit: 'cases going back to a step they already passed' },
    simpleSentence: 'Cases come back to a step they had already passed, and ' + GROUP_MIN_CASES + ' or more of them doing it is a pattern rather than an accident.',
    tests: 'whether a case passed a step it had already passed; one case is a case fact, two or more is a finding',
    population: 'every case in the log, by presence',
    limit: 'It records that a step happened twice, not who caused it or why.',
    state: 'shipped',
  },
  {
    id: 'tail',
    simpleName: 'The slowest cases at a step',
    advancedName: 'Tail observation',
    threshold: { value: OBSERVATION_MULTIPLE, unit: OBSERVATION_MULTIPLE + ' times the step\u2019s own median' },
    simpleSentence: 'A few cases at one step wait much longer than the rest, which is shown as a fact about that step and not as a problem, because a long tail is normal.',
    tests: 'how many cases sit at or above ' + OBSERVATION_MULTIPLE + ' times the step\u2019s median, and what they are worth',
    population: 'the measurable waits of one step',
    limit: 'An observation, never a finding: a tail is the shape of a distribution, and on real data a heavy tail contains plenty of cases there with nothing wrong.',
    state: 'shipped',
  },
  {
    id: 'concentration',
    simpleName: 'Slow cases that share something',
    advancedName: 'Concentration rule',
    threshold: { value: 0.01, unit: 'Benjamini-Hochberg false discovery rate, one family per file' },
    simpleSentence: 'The cases that wait longest at a step share something in common, such as one supplier or one approver, more often than their share of the cases would explain.',
    tests: 'whether one attribute value is over-represented among the slowest decile of a step against its share of the population, by one-sided exact hypergeometric test',
    population: 'Not built. The design is each stratum of each step, one family across the whole file; a value would need 10 cases to be tested',
    limit: 'Not built. It is the intended main detector and it must not be described as running until it does.',
    state: 'hidden',
  },
];

export const shippedRules = () => RULES.filter((r) => r.state === 'shipped');
