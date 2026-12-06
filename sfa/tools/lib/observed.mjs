// Standing rule: no measurement may report a zero, an empty list or a clean result without proving it observed
// its input. A filter that matched nothing because the harness never ran must be indistinguishable from a crash.
//
//   import { observed } from './lib/observed.mjs';
//   observed(scenarios.length, 'scenarios compared');   // throws ObservedNothing when the count is zero
//
// Every counting, filtering, diffing or asserting script calls this with the number of items it actually
// examined before it prints a verdict. Nothing else in the script may decide that zero is a pass.
export class ObservedNothing extends Error {}

export function observed(n, what) {
  if (!Number.isInteger(n) || n <= 0) throw new ObservedNothing(`${what}: examined ${n} item(s). Zero is not a result: the input, the filter or the loader is broken.`);
  return n;
}

/** For scripts whose contract is to print a machine-readable line: report the failure as that line and exit 3. */
export function guard(fn) {
  try { return fn(); } catch (e) {
    if (e instanceof ObservedNothing) { console.error(JSON.stringify({ error: 'observed_nothing', detail: e.message })); process.exit(3); }
    throw e;
  }
}
