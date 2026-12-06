// Process lens: what actually happened to each case, computed from the case events the workspace already holds.
// Answers the Process Intelligence question in the product's own terms: where the time went, what came back,
// and what could not be computed. It never invents a stage, never shows a median the data does not support,
// never carries money, and never reads a clock (the caller supplies generatedAt).
//
// INVARIANTS (pinned by test/office/process-lens.test.js PL-1..PL-9, test/office/adv-lens.test.js and test/office/adv2-lens.test.js):
// - Pure and deterministic: the same events give the same answer, whatever their order.
// - A stage count is a count of CASES that reached it, never a count of events. One case asked three times is one case.
// - The minimum counts DISTINCT CASES with a finished wait. A number below it is withheld, and the page says why.
// - A wait is one per case: it starts at the first ask and ends at the first decision. A repeated ask is not a finished wait,
//   a case decided before it was asked is not waiting, and a case asked and decided at the same instant is a zero-day wait.
// - Replays are deduplicated by content (case, action, instant) AFTER the event is accepted, so a replayed event can neither
//   create a wait nor erase another case's event, and a future-dated event cannot consume an id.
// - Only a strict ISO-8601 time naming a real calendar date is a time. 2026-02-30 is refused, never rolled into March.
// - Case ids are compared trimmed and case-folded, so "item", "Item" and " item" are one case and cannot unlock a median.
// - A receipt needs an observed known event; a note, a reopen or an unknown action name is not a receipt.
// - No money field anywhere; no clock; one linear pass; bounded output.

export const PROCESS_LENS_FORMAT = 'sfa-process-lens.v1';
/** Below this many distinct cases with a finished wait, no median is shown. */
export const MIN_CASES = 5;

const DAY_MS = 86400000;
const ISO = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(\.\d{1,3})?(Z|[+-]\d{2}:\d{2})$/;
const ASK = 'ask_client';
const DECIDED = new Set(['resolve', 'accept_as_is']);
const REOPEN = 'reopen';
const NOTE = 'note';
const RECEIPT = new Set([ASK, 'resolve', 'accept_as_is']);
const CASE_ACTIONS = new Set([ASK, 'resolve', 'accept_as_is', REOPEN]);
export const STAGE_DEFS = [
  { id: 'received', label: 'Received' },
  { id: 'asked_client', label: 'Waiting on the client' },
  { id: 'decided', label: 'Decided' },
  { id: 'reopened', label: 'Came back' },
];
const MAX_REOPENED_PER_CASE = 20;
const MAX_REOPENED = 200;
// The actions that identify a step in this process. A note is a remark on a case, not a step; an action name outside this list
// (from a newer writer, a typo, or a hostile file) does not identify a step either. Neither can say what happened to a case, so
// neither may create one: counting them as cases would inflate every stage, every open count and the case total with rows nobody
// can explain. They are not dropped either - they are counted and named in `unrecognized`, which is reported, so the page can say
// "these events were here and this lens could not read them" instead of quietly losing them.
const STEP_ACTIONS = new Set([ASK, 'resolve', 'accept_as_is', REOPEN]);
const MAX_UNRECOGNIZED_ACTIONS = 20;

const refuse = (code, message) => { const e = new Error(message); e.code = code; throw e; };
const isId = (v) => typeof v === 'string' && v.trim().length > 0;
/** Ids are compared trimmed and case-folded: two spellings of one case are one case. */
// Confusable characters that render like a Latin letter. Without this, "itеm" with a Cyrillic е is a different case from "item",
// and one real case spelled several ways unlocks a median built on one case.
const CONFUSABLES = { '\u0430': 'a', '\u0435': 'e', '\u043e': 'o', '\u0440': 'p', '\u0441': 'c', '\u0443': 'y', '\u0445': 'x', '\u0456': 'i', '\u0455': 's', '\u0458': 'j', '\u04bb': 'h', '\u0501': 'd', '\u04cf': 'l', '\u03b1': 'a', '\u03bf': 'o', '\u03c1': 'p', '\u03bd': 'v', '\u03b9': 'i', '\u03ba': 'k' };
const norm = (v) => String(v)
  .normalize('NFKC')                                   // one canonical form for accented letters
  .replace(/[\u00ad\u200b-\u200d\u2060\ufeff]/g, '') // zero-width and soft-hyphen characters carry no identity
  .replace(/[\u0430\u0435\u043e\u0440\u0441\u0443\u0445\u0456\u0455\u0458\u04bb\u0501\u04cf\u03b1\u03bf\u03c1\u03bd\u03b9\u03ba]/g, (c) => CONFUSABLES[c] ?? c)
  .trim().toLowerCase();
const keyOf = (e) => JSON.stringify([norm(e.clientId), norm(e.itemId), norm(e.periodId)]);
const daysIn = (y, m) => [31, (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0 ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1];
/** A strict ISO instant on a real calendar date. Anything else is not a time. */
const timeOf = (v) => {
  if (typeof v !== 'string') return null;
  const m = ISO.exec(v); if (!m) return null;
  const [y, mo, d, h, mi, s] = [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6])];
  if (mo < 1 || mo > 12 || d < 1 || d > daysIn(y, mo) || h > 23 || mi > 59 || s > 59) return null;
  const zone = m[8];
  if (zone !== 'Z') { const [oh, om] = zone.slice(1).split(':').map(Number); if (oh > 23 || om > 59) return null; }
  const t = Date.parse(v);
  return Number.isNaN(t) ? null : t;
};
const days = (ms) => Math.round((ms / DAY_MS) * 10000) / 10000;

/** The median of a list of numbers; null for an empty list. Even counts average the two middle values. */
export function median(xs) {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b), m = s.length >> 1;
  const v = s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  return Math.round(v * 10000) / 10000; // never more precision than the stored waits carry
}

/**
 * events: case events in the shape case-state.js writes (clientId, itemId, periodId, action, at, reason, ...).
 * generatedAt: ISO string supplied by the caller. This module has no clock.
 */
export function buildProcessLens({ events = [], generatedAt } = {}) {
  const genT = timeOf(generatedAt);
  if (genT === null) refuse('NO_GENERATED_AT', 'The process lens needs a real ISO generatedAt supplied by the caller. This module has no clock.');
  if (!Array.isArray(events)) refuse('NOT_AN_ARRAY', 'events must be an array of case events.');

  const rows = new Map(); // JSON key -> { ids, seen: Set, firstAsk, firstDecision, stages: Set, reopens: Map }
  let skipped = 0, ignored = 0, future = 0, duplicates = 0, reopenedDropped = 0, reopenedTotal = 0, outOfOrder = 0;
  const unrecognized = new Map(); // action name -> count of events carrying it
  let unrecognizedTotal = 0, unrecognizedActionsDropped = 0;

  for (const e of events) {
    if (!e || typeof e !== 'object' || typeof e.action !== 'string' || !isId(e.clientId) || !isId(e.itemId) || !isId(e.periodId)) { ignored += 1; continue; }
    const t = timeOf(e.at);
    if (t === null) { skipped += 1; continue; }
    if (t > genT) { future += 1; continue; } // not observed yet: it cannot consume anything, not even a dedupe slot
    // An event whose action is not a step of this process cannot say what happened to a case, so it does not make one. It is
    // counted under its own action name and reported; the count is what keeps this honest, not silence.
    if (!STEP_ACTIONS.has(e.action)) {
      unrecognizedTotal += 1;
      const name = e.action.slice(0, 40);
      if (unrecognized.has(name)) unrecognized.set(name, unrecognized.get(name) + 1);
      else if (unrecognized.size < MAX_UNRECOGNIZED_ACTIONS) unrecognized.set(name, 1);
      else unrecognizedActionsDropped += 1;
      continue;
    }
    const k = keyOf(e);
    if (!rows.has(k)) rows.set(k, { ids: { clientId: e.clientId, itemId: e.itemId, periodId: e.periodId }, seen: new Set(), stages: new Set(), reopens: new Map(), firstAsk: null, firstDecision: null });
    const row = rows.get(k);
    // Dedupe by content inside the case: a replay (same action at the same instant) is one event, whatever id it carries.
    const shape = e.action + '@' + t;
    if (row.seen.has(shape)) { duplicates += 1; continue; }
    row.seen.add(shape);

    if (e.action === ASK) { row.stages.add('asked_client'); if (row.firstAsk === null) row.firstAsk = t; }
    else if (DECIDED.has(e.action)) { row.stages.add('decided'); if (row.firstDecision === null) row.firstDecision = t; }
    else if (e.action === REOPEN) {
      row.stages.add('reopened');
      if (!row.reopens.has(t)) { if (row.reopens.size < MAX_REOPENED_PER_CASE && reopenedTotal < MAX_REOPENED) { row.reopens.set(t, typeof e.reason === 'string' ? e.reason.trim() : ''); reopenedTotal += 1; } else reopenedDropped += 1; }
    }
    if (RECEIPT.has(e.action)) row.stages.add('received');
  }

  const stageCount = new Map(STAGE_DEFS.map((s) => [s.id, 0]));
  const waits = [];
  const reopened = [];
  let openWaits = 0, undecided = 0;
  for (const row of rows.values()) {
    for (const id of row.stages) stageCount.set(id, stageCount.get(id) + 1);
    for (const [t, reason] of row.reopens) reopened.push({ ...row.ids, at: new Date(t).toISOString(), reason });
    const { firstAsk: ask, firstDecision: dec } = row;
    if (dec !== null && ask !== null) { if (dec >= ask) waits.push(days(dec - ask)); else outOfOrder += 1; }
    else if (ask !== null) openWaits += 1;
    if (dec === null && (row.stages.has('asked_client') || row.stages.has('received') || row.stages.has('reopened'))) undecided += 1;
  }
  reopened.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));

  const onClient = { n: waits.length, medianDays: null, minMet: false };
  if (waits.length >= MIN_CASES) { onClient.medianDays = median(waits); onClient.minMet = true; }

  const couldNotCompute = [];
  if (skipped) couldNotCompute.push(`${skipped} case event${skipped === 1 ? '' : 's'} could not be read (the time was missing or was not a real ISO date), so they are not counted anywhere.`);
  if (ignored) couldNotCompute.push(`${ignored} event${ignored === 1 ? '' : 's'} did not name a case and a period with readable ids, so they are not counted anywhere.`);
  if (future) couldNotCompute.push(`${future} event${future === 1 ? ' is' : 's are'} dated after the moment this page was built, so ${future === 1 ? 'it is' : 'they are'} not counted as observed.`);
  if (outOfOrder) couldNotCompute.push(`${outOfOrder} case${outOfOrder === 1 ? ' has' : 's have'} a decision recorded BEFORE the request that should come before it. That order cannot be true, so ${outOfOrder === 1 ? 'it is' : 'they are'} left out of every wait count rather than guessed at.`);
  if (unrecognizedTotal) {
    const named = [...unrecognized].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([action, n]) => `${action} ${n}`).join(', ');
    couldNotCompute.push(`${unrecognizedTotal} event${unrecognizedTotal === 1 ? ' carries' : 's carry'} an action that is not a step of this process (${named}${unrecognizedActionsDropped ? `, and ${unrecognizedActionsDropped} more under other names` : ''}), so ${unrecognizedTotal === 1 ? 'it is' : 'they are'} not counted as cases and no stage includes ${unrecognizedTotal === 1 ? 'it' : 'them'}. ${unrecognizedTotal === 1 ? 'It is' : 'They are'} listed here rather than dropped.`);
  }
  if (undecided) couldNotCompute.push(`${undecided} case${undecided === 1 ? ' has' : 's have'} no decision recorded yet.`);

  const limits = [];
  if (!rows.size) limits.push('No case events in this workspace yet, so there is nothing to measure.');
  if (!onClient.minMet && waits.length) limits.push(`Only ${waits.length} ${waits.length === 1 ? 'case has' : 'cases have'} finished a wait so far; a median needs at least ${MIN_CASES}. No average is shown because a number built on ${waits.length} case${waits.length === 1 ? '' : 's'} would look firmer than it is.`);
  if (openWaits) limits.push(`${openWaits} case${openWaits === 1 ? ' is' : 's are'} still waiting on the client; they are counted as open and are not part of any average.`);
  if (duplicates) limits.push(`${duplicates} repeated (identical) event${duplicates === 1 ? ' was' : 's were'} counted once.`);
  if (reopenedDropped) limits.push(`${reopenedDropped} further reopening${reopenedDropped === 1 ? '' : 's'} of one case ${reopenedDropped === 1 ? 'is' : 'are'} counted in the stage total but not listed.`);

  return {
    format: PROCESS_LENS_FORMAT,
    generatedAt,
    rows: rows.size,
    minCases: MIN_CASES,
    unrecognized: {
      events: unrecognizedTotal,
      actions: [...unrecognized].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([action, n]) => ({ action, count: n })),
      ...(unrecognizedActionsDropped ? { otherActions: unrecognizedActionsDropped } : {}),
    },
    stages: STAGE_DEFS.map((s) => ({ ...s, cases: stageCount.get(s.id) })),
    waits: { onClient },
    openWaits,
    reopened,
    skipped: skipped + ignored + future,
    couldNotCompute,
    limits,
  };
}
