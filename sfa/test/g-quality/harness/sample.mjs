// A property test that did not run enough cases must say so. Asserting a sample-size floor with a plain assertion reports
// "expected true, actual false" - indistinguishable from a property that is false - and that ambiguity once sent two agents
// after a product defect that did not exist. requireSample throws a distinguishable error; run.mjs counts it as its own
// condition (reported, not a pass, not a failure) so a reader can tell "not enough cases" from "the property is broken".
export const INSUFFICIENT_SAMPLE = 'INSUFFICIENT SAMPLE:';
export function requireSample(n, floor, what) {
  if (!(n >= floor)) throw new Error(`${INSUFFICIENT_SAMPLE} ${what} reached ${n} of the ${floor} cases it needs, so the property was not exercised enough to be believed. Raise the sample size (SFA_PROP_RUNS / SFA_FUZZ_RUNS) rather than lowering the floor.`);
  return n;
}
