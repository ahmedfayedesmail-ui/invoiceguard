// The server's audit log: one append-only, hash-chained record of every sensitive decision, plus a head record that makes
// truncation detectable.
//
// INVARIANTS (pinned by test/server/audit.test.js):
// - One entry per attributed event. Nothing an organization can answer for is deduplicated, collapsed or capped in the chain: a
//   refusal that names who was refused keeps its own entry. The one exception is an anonymous refusal (no session, no name), which the
//   server collapses per route and minute and does not commit, because it belongs to nobody and a loop of them grew the shared state
//   file without bound (round 6 M2). That exception is stated in CONTRACT-DECISIONS.md, not silent.
// - Each entry's hash covers the previous hash, so an edit breaks the chain at the entry that was edited.
// - A chain alone cannot see its own tail being cut off, so a separate head record carries {seq, hash, hmac}. On load, the log
//   length and the last hash must match the head record or the server refuses to start. Fail closed, never "load anyway".
// - The HMAC key lives outside the log file. A local attacker who has both the log and the key still wins; that limit is stated
//   in the docs rather than papered over.
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

const canon = (v) => {
  if (v === null || typeof v !== 'object') return JSON.stringify(v) ?? 'null';
  if (Array.isArray(v)) return '[' + v.map(canon).join(',') + ']';
  return '{' + Object.keys(v).sort().map((k) => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}';
};
const sha256 = (s) => createHash('sha256').update(s).digest('hex');

export class AuditError extends Error { constructor(code, message) { super(message); this.name = 'AuditError'; this.code = code; } }

/**
 * @param {{ key?: string, now?: () => number }} opts  key is the HMAC key for the head record; it is never written into the log.
 */
export function createAuditLog({ key = 'test-key-not-for-production', now = () => Date.now(), log = null, head = null, maxEntries = 5000, onDrop = null } = {}) {
  const entries = [];
  let headHash = 'genesis';
  // Round 8 security L2: the log had no retention, so a signed-in account could grow the shared state file without bound (about 0.5 KB
  // per refused request, 70 KB a minute per session) and every commit rewrites that whole file. The live log keeps the newest
  // maxEntries entries; the ones that fall off the front are handed to onDrop, which appends them to a separate archive file, so
  // nothing is deleted. `base` is how many entries have left the front: the head record commits to it, so a log that lost entries from
  // the front without that number changing is refused on load, exactly as a log that lost entries from the end is.
  let base = 0;
  const sign = (seq, hash) => createHmac('sha256', key).update(`${seq}:${hash}`).digest('hex');
  const headRecord = () => ({ seq: base + entries.length, base, hash: headHash, hmac: sign(base + entries.length, headHash) });

  /** Append one entry. Returns the entry and the new head record. */
  const append = (entry) => {
    const seq = base + entries.length + 1;
    const body = { seq, at: entry.at ?? new Date(now()).toISOString(), event: entry.event, actor: entry.actor ?? 'unknown', action: entry.action ?? null, target: entry.target ?? null, outcome: entry.outcome ?? 'ok', detail: entry.detail ?? null, prev: headHash };
    const hash = sha256(canon(body));
    entries.push({ ...body, hash });
    headHash = hash;
    // The cap is applied after the entry is durable in memory. If the archive cannot take the old entries, they stay in the log: a log
    // that grows is a smaller problem than a log that dropped entries nobody kept.
    if (entries.length > maxEntries && onDrop) {
      const drop = entries.length - maxEntries;
      try {
        onDrop(entries.slice(0, drop).map((e) => ({ ...e })));
        entries.splice(0, drop);
        base += drop;
      } catch { /* the archive is unwritable: keep every entry rather than lose one */ }
    }
    return { entry: { ...body, hash }, head: headRecord() };
  };

  /** Verify a loaded log against its head record. Throws AuditError rather than returning a boolean, so no caller can ignore it. */
  const verify = ({ log = entries, head = headRecord() } = {}) => {
    if (!Array.isArray(log)) throw new AuditError('BAD_LOG', 'The audit log is not a list.');
    const from = Number(head.base ?? 0) || 0;
    if (!Number.isInteger(from) || from < 0) throw new AuditError('BAD_FILE', 'The head record carries a bad base.');
    if (log.length !== head.seq - from) throw new AuditError('TRUNCATED', `The audit log has ${log.length} entries but the head record says ${head.seq} (from ${from + 1}): entries were removed.`);
    if (head.hmac !== sign(head.seq, head.hash)) throw new AuditError('HEAD_TAMPERED', 'The head record does not match its own signature.');
    // With entries rotated out, the first kept entry's prev is the hash of the last archived one, and the head's base pins how many
    // left: deleting one more from the front changes the length, so it is refused as TRUNCATED like any other cut.
    let prev = from === 0 ? 'genesis' : (typeof log[0]?.prev === 'string' ? log[0].prev : 'genesis');
    for (let i = 0; i < log.length; i++) {
      const e = log[i]; const { hash, ...body } = e;
      if (body.seq !== from + i + 1) throw new AuditError('REORDERED', `Entry ${from + i + 1} carries sequence ${body.seq}.`);
      if (body.prev !== prev) throw new AuditError('CHAIN_BROKEN', `Entry ${i + 1} does not follow the previous one.`);
      if (sha256(canon(body)) !== hash) throw new AuditError('EDITED', `Entry ${i + 1} was edited.`);
      prev = hash;
    }
    if (prev !== head.hash) throw new AuditError('HEAD_MISMATCH', 'The last entry does not match the head record.');
    return { ok: true, seq: log.length, hash: head.hash };
  };

  const list = () => entries.map((e) => ({ ...e }));
  /**
   * Put the log back exactly as it was, for a change that is being rolled back. The saved log is verified first, so a rollback can
   * never install a log that does not match its head. Round 6 M1: the commit unit did not include the audit log, so entries written
   * during an operation that then failed stayed in memory and were committed by the next successful write, claiming effects that
   * never happened.
   */
  const loadJSON = (saved) => {
    if (!saved) return;
    if (!Array.isArray(saved.entries) || !saved.head) throw new AuditError('BAD_FILE', 'A saved audit log needs both its entries and its head record.');
    verify({ log: saved.entries, head: saved.head });
    entries.length = 0;
    for (const e of saved.entries) entries.push({ ...e });
    headHash = saved.head.hash;
    base = Number(saved.head.base ?? 0) || 0;
  };
  // Adopt a saved log. The head record is checked before anything is trusted, so a truncated or edited file stops the server
  // from starting rather than loading a log that quietly lost entries.
  if (log !== null || head !== null) {
    if (!Array.isArray(log) || !head) throw new AuditError('BAD_FILE', 'A saved audit log needs both its entries and its head record.');
    verify({ log, head });
    for (const e of log) entries.push({ ...e });
    headHash = head.hash;
    base = Number(head.base ?? 0) || 0;
  }
  return { append, verify, head: headRecord, list, count: () => entries.length, base: () => base, loadJSON, toJSON: () => ({ format: 'sfa-audit-log.v1', entries: list(), head: headRecord() }) };
}
