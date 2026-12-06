// The one way for a test to say "this cannot run yet".
//
// Why it exists: a deferral written as `if (WAIT) return;` falls through to a PASS, and a pass that asserts nothing is worse than a failure - it reports
// coverage the suite does not have. Seven tests in test/f-safety/gate-invariants.test.js were doing exactly that and the runner counted them as passing.
// A test that cannot run calls defer('waits for X') instead. That throws a marked error, so the test can never be a pass, and the runner reports it as
// DEFERRED (counted, named, held out of the pass count) rather than as a failure.
export class Deferred extends Error {}
export const DEFERRED_PREFIX = 'DEFERRED: ';
export function defer(reason) { throw new Deferred(DEFERRED_PREFIX + String(reason || 'no reason given')); }
