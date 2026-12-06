// The tracking ledger: an ordered list of what happened to each invoice file that came in, append-only, with who and when on every
// entry.
//
// TWO IDENTITIES, kept apart on purpose:
//   - An ATTEMPT is one file that was sent, identified by the hash of its bytes. It is what a state change happens to, and it is
//     where a refusal is recorded. A refused attempt never consumes the invoice number, so a corrected file with the same number
//     can still be received, validated and tracked.
//   - An INVOICE is what the file says it is: its number, from its issuer. It is what the tracking list shows, one row per number,
//     with the attempts recorded against it kept in its steps. Two different files that claim one number are both recorded and the
//     list says so; it never blocks the second and never merges the two.
// A file that states no readable number has no invoice identity, so it is listed by the hash of its bytes.
//
// It tracks four states and nothing more. "received" is a file that came in. "validated" is one whose structure and own arithmetic
// held. "refused" is one that did not, with the reason the reader gave. "tracked" is one the office has entered in its list. There is
// no state after that, because this tool does not sign, certify or send anything: a state for "sent to the tax authority" would be a
// claim the tool cannot make.
//
// Every entry carries the identity of the person whose session recorded it and the time it was recorded. Neither is taken from a
// request body: the caller builds the entry from the session and the product clock, as the confirmation does.
export const STATES = Object.freeze(['received', 'validated', 'refused', 'tracked']);
const NEXT = Object.freeze({ received: ['validated', 'refused'], validated: ['tracked', 'refused'], refused: [], tracked: [] });
// What an invoice number has reached, best first: an invoice with one tracked file stays tracked when a later file for the same
// number is refused. The later refusal is still in the steps, where a person reads it.
const RANK = Object.freeze({ received: 1, validated: 2, tracked: 3 });

const refuse = (code, message, detail = null) => ({ ok: false, code, message, detail });

/** Who recorded it: an account id and the display name as it was at that moment. A bare string is refused, because a typed name is not
 *  an identity and this log is the thing an office is asked to rely on. */
function identity(by) {
  const accountId = typeof by?.accountId === 'string' ? by.accountId.trim() : '';
  const displayName = typeof by?.displayName === 'string' ? by.displayName.trim() : '';
  if (!accountId || !displayName) return null;
  return { accountId, displayName };
}

const attemptKey = (e) => String(e?.attemptId ?? e?.invoiceId ?? '');
const invoiceKey = (e) => (e?.invoiceId == null ? null : String(e.invoiceId));

/** The entries for one attempt, oldest first. */
const forAttempt = (entries, attemptId) => (Array.isArray(entries) ? entries : []).filter((e) => attemptKey(e) === String(attemptId));

/** The state an ATTEMPT is in, from the last entry recorded for it. An attempt nobody has recorded is not in the ledger at all. */
export function stateOf(entries, attemptId) {
  const mine = forAttempt(entries, attemptId);
  return mine.length ? mine[mine.length - 1].to : null;
}

/** The entries for one invoice number, oldest first, across every attempt that claimed it. */
export function historyOf(entries, invoiceId) {
  return (Array.isArray(entries) ? entries : []).filter((e) => invoiceKey(e) === String(invoiceId));
}

/** The attempts recorded against one invoice number, oldest first: [{ attemptId, entries, state }]. */
export function attemptsOf(entries, invoiceId) {
  const mine = historyOf(entries, invoiceId);
  const order = [];
  const by = new Map();
  for (const e of mine) { const k = attemptKey(e); if (!by.has(k)) { by.set(k, []); order.push(k); } by.get(k).push(e); }
  return order.map((attemptId) => ({ attemptId, entries: by.get(attemptId), state: by.get(attemptId).at(-1).to }));
}

/**
 * An invoice's standing: the best a file claiming this number has reached (tracked, then validated), and only when nothing was
 * accepted, the last attempt's state (refused, or received). Null when no entry names the number.
 */
export function standingOf(entries, invoiceId) {
  const mine = historyOf(entries, invoiceId);
  if (!mine.length) return null;
  let best = null;
  for (const e of mine) if (RANK[e.to] && (!best || RANK[e.to] > RANK[best])) best = e.to;
  return best ?? mine[mine.length - 1].to;
}

/**
 * The attempts that were accepted for this number, oldest first. More than one means the same number arrived twice in files whose
 * bytes differ: something the office has to see, never something the tool blocks or merges.
 */
export function acceptedAttemptsOf(entries, invoiceId) {
  return attemptsOf(entries, invoiceId).filter((a) => a.state === 'validated' || a.state === 'tracked').map((a) => a.attemptId);
}

/** Append one change to the ledger. Returns the new list, or a refusal; it never edits or removes an entry. */
export function append(entries, { invoiceId = null, attemptId = null, to, by, at, reason = '', code = null } = {}) {
  const list = Array.isArray(entries) ? entries : [];
  const inv = invoiceId == null ? '' : String(invoiceId).trim();
  // An entry with no attempt named is the attempt itself named by the invoice number, which is what every entry written before the
  // two identities were separated means.
  const attempt = String(attemptId ?? '').trim() || inv;
  if (!attempt) return refuse('NO_ATTEMPT_ID', 'An entry has to name the file it is about: the hash of the bytes that were sent.');
  if (!STATES.includes(to)) return refuse('UNKNOWN_STATE', `"${String(to).slice(0, 20)}" is not a state this ledger has. It has ${STATES.join(', ')}.`);
  const who = identity(by);
  if (!who) return refuse('NO_IDENTITY', 'An entry has to say who recorded it, from a signed-in account: an account id and the name it had at that moment.');
  if (!at || Number.isNaN(Date.parse(String(at)))) return refuse('NO_TIME', 'An entry has to carry the time it was recorded.');
  const from = stateOf(list, attempt);
  if (from === null && to !== 'received') return refuse('NOT_RECEIVED', 'A file has to be received before anything else can be recorded about it.');
  if (from !== null && !(NEXT[from] ?? []).includes(to)) return refuse('TRANSITION_REFUSED', `A file that is ${from} cannot become ${to}.`, { from, to });
  if (to === 'refused' && !String(reason).trim()) return refuse('NO_REASON', 'A refusal has to carry the reason the reader gave, so the person can act on it.');
  return { ok: true, entries: [...list, { invoiceId: inv || null, attemptId: attempt, from, to, by: who, at: String(at), reason: String(reason).slice(0, 500), ...(code ? { code: String(code).slice(0, 40) } : {}) }] };
}
