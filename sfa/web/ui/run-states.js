// Every code the runtime can return for a run, and the page state each one gets. An unknown code is still a defined state
// (held, nothing shown), never a generic crash. test/e-web/run-codes.test.js lists the codes in src/runtime and fails when one is missing here.
const SPLIT = 'To check it, split the report by month or by marketplace and check each part. The same rows give the same results however they are split, and a file over the limit is refused whole, never checked in part. Limits are listed under step 1.';
const HELD = 'Nothing was checked, and nothing was cut off silently.';
export const RUN_STATES = {
  CANCELLED: { id: 'cancelled', cls: 't-held', title: 'Cancelled', note: 'Nothing was checked and no result is shown. Your files are still loaded.', again: 'Press "Check my fees" to run again.' },
  OVER_BUDGET: { id: 'overbudget', cls: 't-held', title: 'Held: over the size limit', held: true, again: SPLIT },
  TOO_LARGE: { id: 'overbudget', cls: 't-held', title: 'Held: over the size limit', held: true, again: SPLIT },
  ENCODING: { id: 'encoding', cls: 't-held', title: 'Held: this file may be garbled', held: true, again: 'Download the report again, or save it as UTF-8 text, then add it.' },
  DECLARED_HELD: { id: 'declaredheld', cls: 't-held', title: 'Held: your dimensions file could not be used', again: 'Fix the file or remove it to run the other checks.' },
  WORKER_DIED: { id: 'workerdied', cls: 't-held', title: 'The check stopped before it finished', note: 'No report was produced, and no findings or totals are shown.' },
  WORKER_FAILED: { id: 'workerfailed', cls: 't-held', title: 'The check could not start', note: 'Nothing was checked and no result is shown.', again: 'Reload the page and try again.' },
  FAILED: { id: 'runerr', cls: 't-held', title: 'The check did not run', note: 'Nothing was checked, and no result is shown.' },
};
export const UNKNOWN_RUN_STATE = { id: 'runerr', cls: 't-held', title: 'The check did not run', note: 'The check stopped for a reason this page does not recognise. Nothing was checked, and no result is shown.' };
export const stateForCode = (code) => RUN_STATES[code] ?? UNKNOWN_RUN_STATE;
export const HELD_TEXT = HELD;
