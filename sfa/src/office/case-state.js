// Attention Inbox case state: new / asked_client / resolved / accepted_as_is, with a reason, notes and recurrence.
// Pain records answered: R3#1 and R3#2 (a case keeps its state, reason and notes), R2#7 narrowed (an issue that comes back
// is not lost), R4#1 (frequency "each session during close", an inference, not a measurement).
//
// INVARIANTS (pinned by test/attention/):
// - An event has a fixed field set and none of them is money, a claim state or a total. This file never reads or writes either.
// - Append-only: a change is a new event. Nothing is edited or deleted. The state is always derived from the events.
// - Single-user, local. `by` is a typed label, not a login. Nothing here is a team control.
// - Dates are days the person typed (askedOn, followUpOn). This file never reads a clock; the caller supplies `at`.
// - Recurrence is derived, not stored: a case whose decision was made on another period, or on different evidence, comes back as
//   new with the earlier decision attached. It never changes an amount and never hides the earlier decision.
import { clean } from '../report/text.js';
import { canonical, hashValue } from './canon.js';
import { dayNumber } from './claim-clock.js';

export const CASE_STATES = ['new', 'asked_client', 'resolved', 'accepted_as_is'];
export const CASE_ACTIONS = ['ask_client', 'resolve', 'accept_as_is', 'reopen', 'note'];
const STATE_OF = { ask_client: 'asked_client', resolve: 'resolved', accept_as_is: 'accepted_as_is' };
const REASON_REQUIRED = ['ask_client', 'resolve', 'accept_as_is', 'reopen'];
export const MAX_REASON = 500, MAX_LABEL = 80, MAX_NOTE = 1000, MAX_BULK = 500, MAX_FILE_CHARS = 5e6, MAX_FILE_EVENTS = 100000;
export const STATUS_FORMAT = 'sfa-inbox-status.v1';
const INPUT_FIELDS = ['action', 'by', 'reason', 'note', 'askedOn', 'followUpOn'];
const EVENT_FIELDS = ['id', 'clientId', 'itemId', 'periodId', 'runId', 'fingerprint', 'action', 'by', 'at', 'reason', 'note', 'askedOn', 'followUpOn'];
const AT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;

export class StatusFileError extends Error { constructor(m) { super('status file: ' + m); this.name = 'StatusFileError'; } }
/** One issue of one client (all periods): where notes and earlier decisions are found. */
// '|' and '%' inside an id are escaped, so two different (client, issue) pairs can never join to the same key; ordinary ids keep the plain a|b|c form.
const esc = (v) => String(v).replace(/%/g, '%25').replace(/\|/g, '%7C');
export const caseKey = (x) => esc(x.clientId) + '|' + esc(x.itemId);
/** One occurrence: the issue in one period. This is a row of the inbox and the key a decision attaches to. */
export const rowKey = (x) => caseKey(x) + '|' + esc(x.periodId);
const bad = (m) => new TypeError('case: ' + m);
const idOf = (e) => { const { id, ...rest } = e; return 'E-' + hashValue(rest).slice(0, 20); };

function checkDay(v, name) { if (v === undefined) return undefined; if (typeof v !== 'string' || dayNumber(v) === null) throw bad(name + ' must be a real day written YYYY-MM-DD'); return v; }

/** Build one event for an item. The caller supplies the clock (`at`, ISO UTC). */
export function makeCaseEvent({ item, input, at }) {
  for (const k of Object.keys(input ?? {})) if (!INPUT_FIELDS.includes(k)) throw bad('unknown field ' + k);
  if (!CASE_ACTIONS.includes(input.action)) throw bad('action must be one of ' + CASE_ACTIONS.join(', '));
  if (!item?.clientId || !item?.itemId || !item?.periodId || !item?.runId || !item?.fingerprint) throw bad('item needs clientId, itemId, periodId, runId and fingerprint');
  if (typeof at !== 'string' || !AT.test(at)) throw bad('at is required (ISO time, the caller supplies the clock)');
  const reason = clean(input.reason, MAX_REASON).trim(); if (REASON_REQUIRED.includes(input.action) && !reason) throw bad('a reason is required for ' + input.action);
  const by = clean(input.by, MAX_LABEL).trim(); if (!by) throw bad('by (who) is required');
  const e = { clientId: item.clientId, itemId: item.itemId, periodId: item.periodId, runId: item.runId, fingerprint: item.fingerprint, action: input.action, by, at, reason };
  if (input.action === 'note') { const note = clean(input.note, MAX_NOTE).trim(); if (!note) throw bad('note text is required'); e.note = note; }
  else if (input.note !== undefined) throw bad('note text is only for the note action');
  if (input.action === 'ask_client') { const a = checkDay(input.askedOn, 'askedOn'); if (a) e.askedOn = a; const f = checkDay(input.followUpOn, 'followUpOn'); if (f) e.followUpOn = f; }
  else if (input.askedOn !== undefined || input.followUpOn !== undefined) throw bad('askedOn and followUpOn are only for ask_client');
  e.id = idOf(e);
  return e;
}

function validateEvent(e) {
  if (!e || typeof e !== 'object' || Array.isArray(e)) throw new StatusFileError('an event is not an object');
  for (const k of Object.keys(e)) if (!EVENT_FIELDS.includes(k)) throw new StatusFileError('unknown field ' + k + ' in an event');
  for (const k of ['id', 'clientId', 'itemId', 'periodId', 'runId', 'fingerprint', 'action', 'by', 'at', 'reason']) if (typeof e[k] !== 'string') throw new StatusFileError('event field ' + k + ' is missing');
  for (const k of ['clientId', 'itemId', 'periodId', 'runId', 'fingerprint']) if (!e[k] || e[k].length > 300 || clean(e[k], 300) !== e[k]) throw new StatusFileError('event field ' + k + ' is not usable');
  if (!CASE_ACTIONS.includes(e.action)) throw new StatusFileError('event action is not recognised');
  if (!e.by.trim() || e.by.length > MAX_LABEL || clean(e.by, MAX_LABEL) !== e.by) throw new StatusFileError('event label is not usable');
  if (!AT.test(e.at)) throw new StatusFileError('event time is not usable');
  if (e.reason.length > MAX_REASON || clean(e.reason, MAX_REASON) !== e.reason || (REASON_REQUIRED.includes(e.action) && !e.reason.trim())) throw new StatusFileError('event reason is not usable');
  if (e.action === 'note') { if (typeof e.note !== 'string' || !e.note.trim() || e.note.length > MAX_NOTE || clean(e.note, MAX_NOTE) !== e.note) throw new StatusFileError('event note is not usable'); } else if (e.note !== undefined) throw new StatusFileError('a note on a non-note event');
  for (const k of ['askedOn', 'followUpOn']) if (e[k] !== undefined && (e.action !== 'ask_client' || typeof e[k] !== 'string' || dayNumber(e[k]) === null)) throw new StatusFileError('event ' + k + ' is not usable');
  if (e.id !== idOf(e)) throw new StatusFileError('an event id does not match its content');
  return e;
}

/** The case for an item: state, the decision in force, notes, and why it reopened if it did. Pure.
 *  A decision belongs to one occurrence (client, issue, period). An occurrence with no decision of its own whose issue was
 *  decided in another period comes back as new with that decision attached; deciding it never moves the other occurrence. */
export function caseOf(events, item) {
  const key = caseKey(item); const all = events.filter((e) => caseKey(e) === key); const notes = all.filter((e) => e.action === 'note');
  const lastOf = (list) => { for (let i = list.length - 1; i >= 0; i--) if (list[i].action !== 'note') return list[i]; return null; };
  const own = all.filter((e) => e.periodId === item.periodId); const last = lastOf(own);
  const base = { notes, history: all, askedOn: null, followUpOn: null, decision: null, reopened: null };
  const prev = (e, why) => ({ why, previous: { state: STATE_OF[e.action], reason: e.reason, by: e.by, at: e.at, periodId: e.periodId, askedOn: e.askedOn ?? null } });
  if (!last) {
    const other = lastOf(all.filter((e) => e.periodId !== item.periodId && e.action !== 'reopen'));
    return other ? { ...base, state: 'new', reopened: prev(other, 'new_period') } : { ...base, state: 'new' };
  }
  if (last.action === 'reopen') return { ...base, state: 'new' };
  if (last.fingerprint !== item.fingerprint) return { ...base, state: 'new', reopened: prev(last, 'evidence_changed') };
  return { ...base, state: STATE_OF[last.action], decision: last, askedOn: last.askedOn ?? null, followUpOn: last.followUpOn ?? null };
}

/** Ask the client about several items at once. Only items whose case is new are touched; every other key is returned with its reason. */
export function bulkAskClient({ events, items, keys, by, reason, askedOn, followUpOn, at }) {
  if (!Array.isArray(keys) || keys.length > MAX_BULK) throw bad('bulk is limited to ' + MAX_BULK + ' items');
  const byKey = new Map(items.map((i) => [rowKey(i), i])); const out = [...events]; const skipped = []; let applied = 0;
  for (const k of new Set(keys)) {
    const item = byKey.get(k); if (!item) { skipped.push({ key: k, why: 'not_found' }); continue; }
    if (caseOf(out, item).state !== 'new') { skipped.push({ key: k, why: 'not_new' }); continue; }
    const input = { action: 'ask_client', by, reason }; if (askedOn) input.askedOn = askedOn; if (followUpOn) input.followUpOn = followUpOn;
    out.push(makeCaseEvent({ item, input, at })); applied += 1;
  }
  return { events: out, applied, skipped };
}

// Time order only. Array.sort is stable, so events with the same `at` keep the order they were made or written in (a tie-break on the id hash could flip resolve and reopen).
const order = (a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0);
/** The status file: one JSON text, deterministic. It detects damage (a hash over the events), not tampering: there is no signing key. */
export function exportStatus(events, { skipValidate = false } = {}) {
  const list = [...events].sort(order); if (!skipValidate) list.forEach(validateEvent);
  return canonical({ format: STATUS_FORMAT, count: list.length, eventsHash: hashValue(list), events: list });
}
/** Merge a status file into the current events. The whole file is refused on any problem. -> { events, added, duplicates } */
export function importStatus(current, text) {
  if (typeof text !== 'string') throw new StatusFileError('not text');
  if (text.length > MAX_FILE_CHARS) throw new StatusFileError('file is too large');
  let j; try { j = JSON.parse(text); } catch { throw new StatusFileError('not valid JSON'); }
  if (!j || typeof j !== 'object' || Array.isArray(j)) throw new StatusFileError('format is not recognised');
  for (const k of Object.keys(j)) if (!['format', 'count', 'eventsHash', 'events'].includes(k)) throw new StatusFileError('unknown field ' + k);
  if (j.format !== STATUS_FORMAT) throw new StatusFileError('format is not ' + STATUS_FORMAT);
  if (!Array.isArray(j.events) || j.events.length > MAX_FILE_EVENTS || j.count !== j.events.length) throw new StatusFileError('event list is not usable');
  let h; try { h = hashValue(j.events); } catch { throw new StatusFileError('event list is not usable'); }
  if (h !== j.eventsHash) throw new StatusFileError('file is damaged (hash does not match the events)');
  const seen = new Set(); for (const e of j.events) { validateEvent(e); if (seen.has(e.id)) throw new StatusFileError('an event id appears twice'); seen.add(e.id); }
  const have = new Set(current.map((e) => e.id)); const fresh = j.events.filter((e) => !have.has(e.id));
  return { events: [...current, ...fresh].sort(order), added: fresh.length, duplicates: j.events.length - fresh.length };
}
