// A published fee change the engine matched (or could not match) to a step. The engine owns the sentence, one per code
// (CALENDAR_CODES in the engine). The report prints that sentence and nothing of its own. A code with no sentence is printed as
// a code with "description unavailable". This module never decides a state and never writes a reason.
import { clean } from './text.js';
import { claimStateOf } from './state.js';

const CODE = /^[A-Z][A-Z0-9_]{2,60}$/;

/** The one line to print for f.calendar, or null when the finding carries none. */
export function calendarLine(f) {
  const c = f?.calendar;
  if (!c || typeof c !== 'object') return null;
  const code = typeof c.code === 'string' && CODE.test(c.code) ? c.code : null;
  const text = typeof c.text === 'string' ? clean(c.text, 600) : '';
  if (text) return code ? `${text} (${code})` : text;
  if (code) return `Fee calendar code ${code}: the description is unavailable.`;
  return null;
}

/** A calendar finding rests on a rate pack the tool holds, which is not proven complete: it is never claimable. */
export const calendarClaimable = (f) => !!f?.calendar && claimStateOf(f) === 'claimable';
