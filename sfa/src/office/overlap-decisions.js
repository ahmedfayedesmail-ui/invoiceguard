// The overlap decision, as office state: an ordered, append-only list of what a person decided about a pair of uploaded files that may repeat
// each other, and what a person withdrew. It is the act the owner ruling requires: the tool never decides identity alone, and a person is never
// hard-blocked, so the pair stays held until one of these exists, and the record says who, when, why and what evidence they saw.
//
// A decision is about identity, never about a figure: "these two files are one settlement, checked together" or "they are different files, and
// this one is checked". Nothing here says an amount is right. A withdrawal is a new fact appended after it, never an erasure.
const refuse = (code, message) => ({ ok: false, code, message });
export const CHOICES = Object.freeze(['one_settlement', 'different_files', 'withdraw']);
export const REASON_CAP = 280;
// The record is the last line, not the page: every field a person or a request supplies is bounded here and refused over the bound, never truncated
// into a different statement. A reason cut short is a changed statement in a money record; an unbounded key, label or identity is a way to make the
// record itself enormous.
export const BOUNDS = Object.freeze({ reason: REASON_CAP, key: 200, label: 80, settlementId: 64, settlementIds: 50, identity: 200, files: 64, hash: 128 });

const pairKey = (files) => [Number(files?.[0]), Number(files?.[1])].join(':');
const samePair = (e, files) => Array.isArray(e?.files) && (pairKey(e.files) === pairKey(files) || pairKey(e.files) === pairKey([files?.[1], files?.[0]]));

/** The decision in force for one pair, folded from the list in order. `null` means the pair is still held. */
export function stateOf(list, files) {
  let live = null;
  for (const e of Array.isArray(list) ? list : []) {
    if (!samePair(e, files)) continue;
    if (e.choice === 'withdraw') live = null;
    else if (CHOICES.includes(e.choice)) live = e;
  }
  return live;
}

/** Append one decision or withdrawal. Returns the new list, or a refusal; it never edits or removes an entry. */
export function append(list, { files, choice, keep, evidence, filesSha = null, reason = '', by, at } = {}) {
  const current = Array.isArray(list) ? list : [];
  const f = Array.isArray(files) ? files.map(Number) : [];
  if (f.length !== 2 || !Number.isInteger(f[0]) || !Number.isInteger(f[1]) || f[0] === f[1]) return refuse('NO_PAIR', 'A decision has to name the two files it is about, and this one does not name two different files.');
  if (f.some((n) => n < 0 || n >= BOUNDS.files)) return refuse('BAD_PAIR', 'A decision names a file number that cannot exist, so it was not recorded.');
  if (!CHOICES.includes(choice)) return refuse('UNKNOWN_CHOICE', `"${String(choice).slice(0, 20)}" is not something this record has. It has ${CHOICES.join(', ')}.`);
  const accountId = typeof by?.accountId === 'string' ? by.accountId.trim() : '';
  const displayName = typeof by?.displayName === 'string' ? by.displayName.trim() : '';
  if (!accountId || !displayName) return refuse('NO_IDENTITY', 'A decision has to say who made it, from a signed-in account: an account id and the name it had at that moment.');
  if (accountId.length > BOUNDS.identity || displayName.length > BOUNDS.identity) return refuse('IDENTITY_TOO_LONG', `An account id or display name over ${BOUNDS.identity} characters is not a name this record will store.`);
  if (!at || Number.isNaN(Date.parse(String(at)))) return refuse('NO_TIME', 'A decision has to carry the time it was recorded.');
  if (!String(reason).trim()) return refuse('NO_REASON', 'A decision needs a typed reason, and this one is empty.');
  if (String(reason).trim().length > BOUNDS.reason) return refuse('REASON_TOO_LONG', `A reason over ${BOUNDS.reason} characters is refused, not cut: a shortened reason is a different statement in a money record.`);
  // The hashes of the two files the person had in front of them. A decision binds to the bytes it was made about, so a decision made about one
  // pair can never be applied to a different pair uploaded later under the same file numbers.
  const fsha = filesSha == null ? null : (Array.isArray(filesSha) ? filesSha.map((x) => String(x ?? '').trim()) : []);
  if (fsha && (fsha.length !== 2 || fsha.some((x) => !x || x.length > BOUNDS.hash))) return refuse('BAD_FILE_HASH', 'A decision has to name the two files it was made about by their hash, and this one does not name two.');
  const live = stateOf(current, f);
  if (choice === 'withdraw') {
    if (!live) return refuse('NOTHING_TO_WITHDRAW', 'There is no decision about these two files to withdraw.');
    return { ok: true, list: [...current, { files: [f[0], f[1]], choice, keep: null, evidence: live.evidence ?? null, files_sha: live.files_sha ?? fsha, reason: String(reason).trim(), by: { accountId, displayName }, at: String(at), withdraws: { by: live.by, at: live.at, choice: live.choice } }] };
  }
  if (live) return refuse('ALREADY_DECIDED', 'These two files already have a decision in force. Withdraw it first if it was wrong.');
  if (choice === 'different_files') {
    if (!Number.isInteger(Number(keep)) || !f.includes(Number(keep))) return refuse('NO_FILE_KEPT', 'Choosing different files has to say which one is checked, and this one does not name one of the two.');
  }
  // The evidence is stored as the person saw it: the key, the counts and the columns that differed. A record that keeps only the choice cannot be
  // read later to tell whether the evidence in front of them was right.
  const ev = evidence && typeof evidence === 'object' ? { key: String(evidence.key ?? ''), shared: Number(evidence.shared ?? 0), of: Number(evidence.of ?? 0), differing: (Array.isArray(evidence.differing) ? evidence.differing : []).map((d) => ({ label: String(d.label ?? ''), rows: Number(d.rows ?? 0) })), settlementIds: Array.isArray(evidence.settlementIds) ? evidence.settlementIds.map((x) => (Array.isArray(x) ? x.map(String) : [String(x)])) : [] } : null;
  if (!ev || !ev.key) return refuse('NO_EVIDENCE', 'A decision has to carry the evidence the person saw: the key that matched and how many lines it matched, so the record can be read later.');
  if (ev.key.length > BOUNDS.key) return refuse('EVIDENCE_TOO_LONG', `The evidence key is over ${BOUNDS.key} characters, which is not a key this record will store.`);
  if (ev.differing.length > 32 || ev.differing.some((d) => d.label.length > BOUNDS.label)) return refuse('EVIDENCE_TOO_LONG', `A differing column name is over ${BOUNDS.label} characters, or there are more than 32 of them, so the evidence was not stored.`);
  if (ev.settlementIds.length > 2 || ev.settlementIds.some((x) => x.length > BOUNDS.settlementIds || x.some((v) => v.length > BOUNDS.settlementId))) return refuse('EVIDENCE_TOO_LONG', 'The settlement ids in the evidence are more, or longer, than this record stores.');
  return { ok: true, list: [...current, { files: [f[0], f[1]], choice, keep: choice === 'different_files' ? Number(keep) : null, evidence: ev, files_sha: fsha, reason: String(reason).trim(), by: { accountId, displayName }, at: String(at) }] };
}
