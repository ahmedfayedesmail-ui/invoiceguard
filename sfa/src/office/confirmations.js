// Confirmations of a file set, as office state: an ordered, append-only list of what a person confirmed and what a person withdrew.
//
// A confirmation is a statement about completeness, never about a value: "these files are the whole settlement". It is what lets the
// office count a figure that a settlement split across files otherwise holds. So the record of it has to say who said it, when, why,
// and exactly which files it covered, and it has to be impossible for a request to say who said it.
//
// A withdrawal is a new fact appended after it, never an erasure: the confirmation stays in the list with what it said, and the
// withdrawal names what it withdraws. The live state is folded from the list in order.
const refuse = (code, message) => ({ ok: false, code, message });
const ACTIONS = Object.freeze(['confirm', 'withdraw']);

export const filesKey = (files) => [...new Set((Array.isArray(files) ? files : []).map((f) => String(f?.sha256 ?? '').trim().toLowerCase()).filter(Boolean))].sort().join(':');

/** What stands now for one settlement, folded from the list in order. */
export function stateOf(list, settlementId) {
  let live = null;
  for (const e of Array.isArray(list) ? list : []) {
    if (String(e?.settlementId) !== String(settlementId)) continue;
    if (e.action === 'confirm') live = e;
    if (e.action === 'withdraw') live = null;
  }
  return live;
}

/** Every settlement with a live confirmation, as a list, in the order they were confirmed. */
export function liveOnes(list) {
  const ids = [...new Set((Array.isArray(list) ? list : []).map((e) => String(e?.settlementId ?? '')).filter(Boolean))];
  return ids.map((id) => stateOf(list, id)).filter(Boolean);
}

/** The whole list for one settlement, oldest first. */
export function historyOf(list, settlementId) {
  return (Array.isArray(list) ? list : []).filter((e) => String(e?.settlementId) === String(settlementId));
}

/** Append one confirmation or withdrawal. Returns the new list, or a refusal; it never edits or removes an entry. */
export const REASON_CAP = 280;

export function append(list, { settlementId, action, files = [], reason = '', by, at } = {}) {
  const current = Array.isArray(list) ? list : [];
  const id = String(settlementId ?? '').trim();
  if (!id) return refuse('NO_SETTLEMENT', 'A confirmation has to name the settlement it is about.');
  if (!ACTIONS.includes(action)) return refuse('UNKNOWN_ACTION', `"${String(action).slice(0, 20)}" is not something this record has. It has ${ACTIONS.join(' and ')}.`);
  const accountId = typeof by?.accountId === 'string' ? by.accountId.trim() : '';
  const displayName = typeof by?.displayName === 'string' ? by.displayName.trim() : '';
  if (!accountId || !displayName) return refuse('NO_IDENTITY', 'A confirmation has to say who made it, from a signed-in account: an account id and the name it had at that moment.');
  if (!at || Number.isNaN(Date.parse(String(at)))) return refuse('NO_TIME', 'A confirmation has to carry the time it was recorded.');
  if (!String(reason).trim()) return refuse('NO_REASON', 'A confirmation needs a typed reason, and this one is empty.');
  // The reason is a person's own words, and it is echoed where a client can read it: on the settlement card and in the packet. It is capped so a
  // pasted file cannot flood those pages, and it is stored as plain text, so every renderer escapes it rather than trusting it. 280 characters is
  // about three lines of prose: long enough for "what I checked and why", short enough to stay a reason rather than a document.
  const live = stateOf(current, id);
  if (action === 'confirm') {
    if (live) return refuse('ALREADY_CONFIRMED', 'This settlement is already confirmed. Withdraw that confirmation first if it was wrong.');
    const named = (Array.isArray(files) ? files : []).map((f) => ({ index: Number(f?.index), sha256: String(f?.sha256 ?? '').trim().toLowerCase() })).filter((f) => f.sha256);
    if (!named.length) return refuse('NO_FILES', 'A confirmation has to name the files it covers, and this one names none.');
    return { ok: true, list: [...current, { settlementId: id, action, files: named.sort((a, b) => a.index - b.index), reason: String(reason).trim().slice(0, REASON_CAP), by: { accountId, displayName }, at: String(at) }] };
  }
  if (!live) return refuse('NOTHING_TO_WITHDRAW', 'There is no confirmation of this settlement to withdraw.');
  return { ok: true, list: [...current, { settlementId: id, action, files: [], reason: String(reason).trim().slice(0, REASON_CAP), by: { accountId, displayName }, at: String(at), withdraws: { by: live.by, at: live.at, files: live.files } }] };
}
