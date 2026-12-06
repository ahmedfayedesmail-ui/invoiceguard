// THE SENTENCES. One sentence per rule, built from the figures a finding already carries, owned here so that the finding
// record and every surface print the same words. This module imports nothing from the engine, so the engine can use it
// without a cycle, and a page never composes a sentence for a finding.
// A multiple as a reader says it: 3, not 3.00, and 3.1 where the step is 3.1 times the process. The sentence states the
// number that makes it a finding; a number that is not a number is not printed as one.
export const timesText = (m) => String(Math.round(Number(m) * 10) / 10);

export const SENTENCES = {
  // The population, then the step, then this step's wait, then the comparison: four things, four phrases. "Usual" is used
  // once, for the wait between steps in this process; this step's own wait is called its wait. Two quantities under one
  // word was the defect, and the multiple is the number the old sentence never printed.
  median: (c) => (c.cases === c.of
    ? 'All ' + c.cases + ' cases that pass between ' + c.from + ' and ' + c.to + ' wait ' + c.usual
    : 'Of the ' + c.of + ' cases, ' + c.cases + ' pass between ' + c.from + ' and ' + c.to + ' and wait ' + c.usual)
    + (c.multiple == null ? '.' : ', about ' + timesText(c.multiple) + ' times as long as a step usually takes in this process.'),
  separation: (c) => c.count + ' cases at ' + c.from + ' \u2192 ' + c.to + ' waited ' + c.boundary + ' or longer, while the other ' + c.below + ' waited ' + c.highest + ' or less.',
  repeat: (c) => 'Cases come back to a step they had already passed: ' + c.cases + ' cases went back from ' + c.from + ' to ' + c.to + '.',
};

/** The rule that made the claim: a merged finding is a group at one step, so it speaks with the separation sentence. */
export const sentenceRule = (ruleId) => (ruleId === 'median+separation' ? 'separation' : ruleId);

export function sentenceForRule(ruleId, ctx) {
  const s = SENTENCES[sentenceRule(ruleId)];
  return s ? s(ctx) : null;
}
