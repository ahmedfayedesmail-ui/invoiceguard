// Office store: decisions, sign-offs and the audit log as one consistent value, serialised to the workspace entries the architect's format names:
//   clients/<cid>/decisions.jsonl, clients/<cid>/signoffs.jsonl, log.jsonl
// Every write adds the event and its log entry in one step. Loading re-checks the chain AND that the three files agree with each other.
// Limit, stated: if all three files are cut back consistently, or the whole chain is rewritten, this cannot tell. It is tamper-evident against accidents, not tamper-proof.
import { hashValue } from './canon.js';
import { appendLog, resealLast, verifyChain, toJsonl, parseJsonl } from './log.js';
import { makeDecision, appendDecision, validateEvent } from './decisions.js';
import { makeSignoff, appendSignoff, signoffState } from './signoff.js';
import { guard, PermissionDenied } from './permissions.js';
import { append as appendInvoice } from '../einvoice/ledger.js';
import { append as appendConfirmation } from './confirmations.js';
import { append as appendOverlap } from './overlap-decisions.js';

export class StoreIntegrityError extends Error { constructor(m) { super(m); this.name = 'StoreIntegrityError'; } }
const CID = /^[A-Za-z0-9_-]{1,64}$/;
const checkClient = (c) => { if (typeof c !== 'string' || !CID.test(c)) throw new TypeError('store: clientId must be 1-64 letters, digits, - or _'); };
// Two deployment modes, and the mode is a property of the store, not of the caller's luck.
//
// `session` (the default, and the only mode the server runs): every write needs a signed-in session. A write with no session is
// REFUSED and the refusal is recorded - it is never a way to skip the permission check. This is the mode Wave 5.1's A3-S12 is
// about: a handler that forwards `req.session?.auth` from an empty session must not write.
//
// `local`: an explicitly declared single-user workspace - one person, no accounts, no organization, no shared data. It has no
// identity claims to check, so a write without a session records the operator label the person typed. It is constructed only by
// the named factory below, never by passing a flag through the server, and the server never calls it. It grants no permissions
// and cannot reach organization data: an organization write still passes an auth context and still goes through the engine.
// The mode is deployment state, not data: it is a NON-ENUMERABLE property, so it never reaches a saved file, never changes a
// serialised value, and never appears in a comparison of what was stored with what was loaded. Every mutation below carries it
// forward explicitly, so a store cannot lose its mode by being rebuilt.
const withMode = (store, mode) => Object.defineProperty(store, 'mode', { value: mode, enumerable: false, writable: false, configurable: false });
const keepMode = (next, prev) => (next && next !== prev && typeof prev?.mode === 'string' ? withMode(next, prev.mode) : next);
export const createStore = () => withMode({ decisions: {}, signoffs: {}, invoices: {}, confirmations: {}, overlaps: {}, log: [] }, 'session');
/** The single-user local workspace, declared out loud. Not reachable from the server. */
export const createLocalStore = () => withMode({ decisions: {}, signoffs: {}, invoices: {}, confirmations: {}, overlaps: {}, log: [] }, 'local');
// The permission choke point for writes. `auth` is { org, userId, createdBy? }: when it is supplied the write must be
// allowed by the permission engine first, and a refusal is recorded in the audit log (with its rule) and thrown.
// When it is absent the store behaves as the single-user local workspace it always was; callers that enforce permissions
// always pass it, and the page passes it whenever an organization is loaded.
const isObj = (v) => Boolean(v) && typeof v === 'object';
// A refusal must be recordable even when the caller's clock or session user is unreadable: the entry then says so in words
// rather than inventing a time or dropping the refusal.
const stamp = (at) => (typeof at === 'string' && at.trim() ? at : 'unknown (no readable time was supplied)');
const label = (v) => { const t = typeof v === 'string' ? v.trim() : ''; return t ? t.slice(0, 80) : 'unknown'; };
/** One refusal key: the same user, record, action, rule and reason. Keyed on the RAW id, so two actors whose labels truncate alike stay distinct. */
const refusalKey = (raw, clientId, action, rule, reason) => [raw, clientId ?? '', action ?? '', rule ?? '', reason ?? ''].join('\u0000');
const ISO_AT = /^\d{4}-\d{2}-\d{2}T/;
/** The later of two timestamps, and never a time that is not a readable ISO instant. */
const laterOf = (prev, next) => {
  if (!ISO_AT.test(String(next))) return prev ?? 'unknown (no readable time was supplied)';
  if (!prev || !ISO_AT.test(String(prev))) return next;
  return next > prev ? next : prev;
};
/**
 * Append one refusal. Every distinct refusal keeps its own entry with its actor, action, rule and reason: a refusal nobody can
 * read is a refusal nobody can answer for, and a cap lets whoever is refused first silence whoever is refused later.
 *
 * Wave 5 round 3 had this log capped (10 distinct refusals in detail, 3 per actor, the rest folded into one "refusal-flood"
 * summary). That cap was the silencing it claimed to prevent, and it is gone. What stays is the fold of an IMMEDIATE identical
 * repeat - same actor, client, action, rule and reason as the entry before it - into one entry carrying a count and the last time
 * it happened, so a loop of one refusal cannot grow the log without bound. Two different refusals are always two entries.
 *
 * The limit that remains, stated: a client that alternates many DIFFERENT refusals grows the log by one entry each. Volume is
 * controlled before the log (rate limiting at the request layer), never by dropping the record of a refusal.
 */
const deny = (store, { at, actor, clientId, ruleVersion, action, rule, reason }) => {
  const raw = (typeof actor === 'string' ? actor : '').trim() || 'unknown';
  const key = refusalKey(raw, clientId, String(action ?? 'unknown'), String(rule ?? 'unknown'), String(reason ?? ''));
  const stampAt = stamp(at);
  const entry = { at: stampAt, actor: label(raw), event: 'permission_denied', clientId, ruleVersion: (typeof ruleVersion === 'string' && ruleVersion) || 'unknown', detail: { action: String(action ?? 'unknown'), rule: String(rule ?? 'unknown'), reason: String(reason ?? '') } };
  const log = store.log;
  const last = log[log.length - 1];
  const bump = (e) => ({ ...store, log: resealLast(log, { detail: { ...e.detail, repeats: Number(e.detail?.repeats ?? 1) + 1, lastAt: laterOf(laterOf(e.detail?.lastAt, e.at), stampAt) } }) });
  if (last && last.event === 'permission_denied' && refusalKey(String(last.actor), last.clientId, last.detail?.action, last.detail?.rule, last.detail?.reason) === key) return bump(last);
  return { ...store, log: appendLog(log, entry) };
};
// The permission choke point for writes. `auth` is { org, userId }: when it is supplied the write must be allowed by the
// permission engine first, and a refusal is recorded in the audit log (with its rule) and thrown. When `auth` is absent the
// store behaves as the single-user local workspace it always was. Any other value for `auth` - 0, '', false, null, a string -
// is a programming error, never a way to skip the check: the write is refused and the refusal is recorded.
const authorize = (store, auth, action, clientId, at, ruleVersion, extra = {}) => {
  if (auth === undefined) {
    if (store.mode === 'local') return { store, refused: false }; // the declared single-user workspace: no session exists to check
    return { store: deny(store, { at, actor: 'unknown', clientId, ruleVersion, action, rule: 'no-session', reason: 'The write arrived with no signed-in session, so it is refused. Every write in this workspace needs a session; a missing or expired session is a refusal, never a bypass.' }), refused: true };
  }
  if (!isObj(auth)) return { store: deny(store, { at, actor: 'unknown', clientId, ruleVersion, action, rule: 'invalid-auth', reason: 'The permission check was given something that is not a session object, so the write is refused.' }), refused: true };
  // Defence in depth behind the server's own check: a session context that can report its own liveness is asked, and an expired or
  // revoked session is a refusal even if it reached the store.
  if (typeof auth.assertLive === 'function') {
    try { auth.assertLive(); }
    catch (e) { return { store: deny(store, { at, actor: typeof auth.userId === 'string' ? auth.userId : 'unknown', clientId, ruleVersion, action, rule: 'session-not-live', reason: 'The session behind this write is expired or was revoked, so the write is refused. ' + (e?.message ?? '') }), refused: true }; }
  }
  const resource = { orgId: auth.org?.id, clientId, ...(extra.createdBy ? { createdBy: extra.createdBy } : {}) };
  try { guard(auth.org, auth.userId, action, resource); return { store, refused: false }; }
  catch (e) {
    // Every refusal is recorded, including one the engine reaches by failing: an engine error never becomes a silent 500 with no
    // audit entry, and never looks like a success.
    const pd = e instanceof PermissionDenied ? e : new PermissionDenied({ rule: 'engine-error', reason: 'The permission engine could not reach a decision, so the write is refused. ' + (e?.message ?? '') });
    pd.store = deny(store, { at, actor: auth.userId, clientId, ruleVersion, action, rule: pd.rule, reason: pd.reason });
    throw pd;
  }
};
/** A write is recorded in the name of the signed-in user. A payload that names someone else is refused, never relabelled. */
const cleanId = (v) => String(v).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 80);
const attribution = (store, auth, claimed, { at, clientId, ruleVersion, action, strict = false }) => {
  if (!isObj(auth) || typeof auth.userId !== 'string') return { by: claimed };
  const user = auth.userId;
  const refuse = (rule, reason) => { const e = new PermissionDenied({ rule, reason }); e.store = deny(store, { at, actor: user, clientId, ruleVersion, action, rule, reason }); throw e; };
  // An id that does not survive cleaning would be recorded under a name other than the one it authenticated as.
  if (strict && cleanId(user) !== user) refuse('unclean-user-id', 'The signed-in user id has surrounding whitespace, control characters, or is longer than 80 characters, so it cannot be recorded as itself. Writes are refused until the id is a plain id.');
  if (claimed !== undefined && claimed !== null && typeof claimed !== 'string') refuse('attribution-mismatch', 'The payload names its author with something that is not a user id. A write is recorded in the name of the signed-in user.');
  const claim = typeof claimed === 'string' ? claimed.trim().slice(0, 80) : '';
  // Compared after trimming, case-sensitively: "ACC" is a different identity from "acc", and only an exact id may claim the write.
  if (claim && cleanId(claim) !== cleanId(user)) {
    const reason = `The payload names "${claim}" as its author while the signed-in user is "${user.trim()}". A write is recorded in the name of the signed-in user.`;
    const e = new PermissionDenied({ rule: 'attribution-mismatch', reason });
    e.store = deny(store, { at, actor: user, clientId, ruleVersion, action, rule: 'attribution-mismatch', reason });
    throw e;
  }
  return { by: user };
};
const MAX_LOG_REFS = 50;
const withSha = (run, refs) => refs.slice(0, MAX_LOG_REFS).map((r) => { const o = { file: r.file, line: r.line }; const s = run.inputs?.[r.file]?.fileSha256; if (s) o.fileSha256 = s; return o; });

export function recordDecision(store, { clientId, periodId, run, input, at, auth }) {
  checkClient(clientId);
  const rv = run?.ruleVersion ?? 'unknown';
  const a = authorize(store, auth, 'create', clientId, at, rv); store = a.store; if (a.refused) return store;
  const who = attribution(store, auth, input?.by, { at, clientId, ruleVersion: rv, action: 'create', strict: true });
  if (isObj(auth)) input = { ...input, by: who.by };
  const list = store.decisions[clientId] ?? [];
  const d = makeDecision({ decisions: list, clientId, run, input, at }); const next = appendDecision(list, d);
  const entry = { at, actor: d.by, event: 'decision', clientId, findingKey: d.findingKey, runId: d.runId, ruleVersion: d.ruleVersion, sourceRefs: withSha(run, d.sourceRows.refs), detail: { decisionId: d.id, action: d.action, reason: d.reason, by: d.by, fingerprint: d.fingerprint, refsTotal: d.sourceRows.refsTotal, decisionHash: hashValue(d) } };
  if (d.matchedRows) entry.detail.matchedRows = d.matchedRows;
  if (periodId) entry.periodId = periodId;
  return keepMode({ ...store, decisions: { ...store.decisions, [clientId]: next }, log: appendLog(store.log, entry) }, store);
}
// Sign-off is a write path too: the same choke point and the same attribution rule. The action it needs depends on what is
// being asked: signing off is an approval, requesting review only needs to see the period, and reopening or invalidating is an edit.
// `invalidate` records that a sign-off no longer covers the period, which is the approval side: the page and the API route both need
// `approve` for it, and this table said `edit`, so the same action was answered differently depending on which door it came through.
const SIGNOFF_NEEDS = Object.freeze({ request_review: 'edit', sign_off: 'approve', request_changes: 'edit', reopen: 'edit', invalidate: 'approve' });
// Own-property lookup: an action name like "__proto__" must not read a value off the prototype chain.
const needFor = (action) => (Object.prototype.hasOwnProperty.call(SIGNOFF_NEEDS, action) ? SIGNOFF_NEEDS[action] : 'approve');
export function recordSignoff(store, { clientId, periodId, run, action, by, note, at, clocks, auth }) {
  checkClient(clientId);
  const rv = run?.ruleVersion ?? 'unknown';
  const need = needFor(action);
  // Separation of duties reaches this path too: whoever prepared the package is its creator, so signing off your own work is
  // refused by the engine unless a role of yours carries self_approve.
  // The creator of THIS period's package, not whoever last touched the client: the client's last sign-off may belong to another
  // period, which both blocks the wrong person and lets a preparer approve their own work.
  const prepared = [...(store.signoffs[clientId] ?? [])].reverse().find((x) => x.periodId === periodId)?.preparedBy;
  // Separation of duties is about approving the period, so it is applied to `sign_off` and not to `invalidate`: invalidating records that
  // a sign-off no longer covers the record, and the person who prepared the package is exactly the person who can see that it changed.
  // Both need the `approve` right (INFO 5 of the c90be08c diff review); only signing off carries the self-approval rule.
  const a = authorize(store, auth, need, clientId, at, rv, action === 'sign_off' && prepared ? { createdBy: prepared } : {}); store = a.store; if (a.refused) return store;
  if (isObj(auth) && action !== 'invalidate') by = attribution(store, auth, by, { at, clientId, ruleVersion: rv, action: String(action) }).by;
  const decisions = store.decisions[clientId] ?? []; const list = store.signoffs[clientId] ?? [];
  const s = makeSignoff({ signoffs: list, clientId, periodId, action, by, note, run, decisions, at }); const next = appendSignoff(list, s);
  const entry = { at, actor: s.reviewedBy && action !== 'request_review' ? s.reviewedBy : (s.preparedBy ?? by), event: 'signoff', clientId, periodId, runId: s.runId, ruleVersion: s.ruleVersion, detail: { signoffId: s.id, action, state: s.state, snapshotHash: s.snapshotHash, warnings: s.warnings, signoffHash: hashValue(s) } };
  if (action === 'reopen' || action === 'invalidate') entry.actor = action === 'invalidate' ? 'system' : String(by).trim();
  return keepMode({ ...store, signoffs: { ...store.signoffs, [clientId]: next }, log: appendLog(store.log, entry) }, store);
}
/** Persist an automatic invalidation: if the latest sign-off no longer matches the period, record it. Returns the same store when nothing changed. */
// The e-invoice tracking ledger is office state too, so it goes through the same choke point and the same chain. A state change is a
// write: it needs a session, it is recorded in the name of the signed-in user, and the hash of the line it added goes into the log, so a
// tampered ledger line fails the load instead of loading quietly. The identity is the session's account id plus the display name it has
// at that moment, which is the same shape the settlement confirmation uses.
export function recordInvoice(store, { clientId, invoiceId = null, attemptId = null, to, at, reason = '', code = null, auth }) {
  checkClient(clientId);
  const a = authorize(store, auth, 'create', clientId, at, 'einvoice'); store = a.store; if (a.refused) return store;
  if (!isObj(auth) || typeof auth.userId !== 'string' || !auth.userId) throw new TypeError('store: an invoice entry needs a session-derived auth context');
  const person = (auth.org?.users ?? []).find((u) => u && u.id === auth.userId);
  const displayName = typeof person?.name === 'string' && person.name.trim() ? person.name.trim() : auth.userId;
  const list = store.invoices?.[clientId] ?? [];
  const r = appendInvoice(list, { invoiceId, attemptId, to, by: { accountId: auth.userId, displayName }, at, reason, code });
  if (!r.ok) throw new TypeError('invoice ledger: ' + r.message);
  const added = r.entries[r.entries.length - 1];
  const entry = { at, actor: auth.userId, event: 'invoice', clientId, ruleVersion: 'einvoice', detail: { invoiceId: added.invoiceId, attemptId: added.attemptId, from: added.from, to: added.to, code: added.code ?? null, entryHash: hashValue(added) } };
  return keepMode({ ...store, invoices: { ...(store.invoices ?? {}), [clientId]: r.entries }, log: appendLog(store.log, entry) }, store);
}
// A settlement confirmation is office state too: the statement that a set of files is the whole settlement, which is what lets the
// office count figures a split otherwise holds. It goes through the same choke point as every other write, it is recorded in the name of
// the signed-in person with the display name they had at that moment, and the hash of the line it added goes into the log, so a tampered
// confirmation fails the load instead of loading quietly. A withdrawal is a new line, never an erasure.
export function recordConfirmation(store, { clientId, settlementId, action, files = [], reason = '', at, auth }) {
  checkClient(clientId);
  // Confirming a set unlocks figures that were held, and withdrawing moves them back to held: both are the approval side, so both need
  // the same right, and this function is where that right is checked - against the session, at the moment the line is written.
  // The engine's mayConfirm/mayWithdraw flag is not a second rights check and must not be described as one: the caller that replays stored
  // lines (src/server/admin-ui.js) sets it true because the store already refused every line whose author lacked the right, and the engine
  // then re-checks the facts it can check itself (the hash, that every part is named, the settlement's marketplace and period). A right
  // removed after the fact does not rewrite the record of an act that was allowed when it was taken; taking it back is a withdrawal, and
  // that withdrawal needs the right at the time it is made.
  const a = authorize(store, auth, 'approve', clientId, at, 'settlement-confirmation'); store = a.store; if (a.refused) return store;
  if (!isObj(auth) || typeof auth.userId !== 'string' || !auth.userId) throw new TypeError('store: a confirmation needs a session-derived auth context');
  const person = (auth.org?.users ?? []).find((u) => u && u.id === auth.userId);
  const displayName = typeof person?.name === 'string' && person.name.trim() ? person.name.trim() : auth.userId;
  const list = store.confirmations?.[clientId] ?? [];
  const r = appendConfirmation(list, { settlementId, action, files, reason, by: { accountId: auth.userId, displayName }, at });
  if (!r.ok) throw new TypeError('confirmation record: ' + r.message);
  const added = r.list[r.list.length - 1];
  const entry = { at, actor: auth.userId, event: 'confirmation', clientId, ruleVersion: 'settlement-confirmation', detail: { settlementId: added.settlementId, action: added.action, files: added.files, entryHash: hashValue(added) } };
  return keepMode({ ...store, confirmations: { ...(store.confirmations ?? {}), [clientId]: r.list }, log: appendLog(store.log, entry) }, store);
}
// A person's decision about a suspected pair is office state too, in the same shape as a confirmation: appended, named, timed, withdrawable and
// covered by the log's hash chain. It records the evidence the person had in front of them, taken from the stored report and never from the request,
// so a later reader can tell whether the numbers they decided on were the numbers the engine found.
export function recordOverlapDecision(store, { clientId, files, choice, keep = null, evidence, reason = '', at, auth }) {
  checkClient(clientId);
  const a = authorize(store, auth, 'approve', clientId, at, 'overlap-decision'); store = a.store; if (a.refused) return store;
  if (!isObj(auth) || typeof auth.userId !== 'string' || !auth.userId) throw new TypeError('store: an overlap decision needs a session-derived auth context');
  const person = (auth.org?.users ?? []).find((u) => u && u.id === auth.userId);
  const displayName = typeof person?.name === 'string' && person.name.trim() ? person.name.trim() : auth.userId;
  const list = store.overlaps?.[clientId] ?? [];
  const r = appendOverlap(list, { files, choice, keep, evidence, reason, by: { accountId: auth.userId, displayName }, at });
  if (!r.ok) throw new TypeError('overlap decision record: ' + r.message);
  const added = r.list[r.list.length - 1];
  const entry = { at, actor: auth.userId, event: 'overlap_decision', clientId, ruleVersion: 'overlap-decision', detail: { files: added.files, choice: added.choice, entryHash: hashValue(added) } };
  return keepMode({ ...store, overlaps: { ...(store.overlaps ?? {}), [clientId]: r.list }, log: appendLog(store.log, entry) }, store);
}
export function refreshSignoff(store, { clientId, periodId, run, at }) {
  const decisions = store.decisions[clientId] ?? []; const list = store.signoffs[clientId] ?? [];
  const cur = signoffState(list, { periodId, run, decisions });
  if (cur.state === 'invalidated' && cur.event?.state === 'signed_off') return recordSignoff(store, { clientId, periodId, run, action: 'invalidate', by: 'system', at });
  return store;
}
export function isOfficeEntry(path) { return path === 'log.jsonl' || /^clients\/[A-Za-z0-9_-]{1,64}\/(decisions|signoffs|invoices|confirmations|overlaps)\.jsonl$/.test(path); }
export function toEntries(store) {
  const out = {};
  for (const [c, l] of Object.entries(store.decisions)) if (l.length) out[`clients/${c}/decisions.jsonl`] = toJsonl(l);
  for (const [c, l] of Object.entries(store.signoffs)) if (l.length) out[`clients/${c}/signoffs.jsonl`] = toJsonl(l);
  for (const [c, l] of Object.entries(store.invoices ?? {})) if (l.length) out[`clients/${c}/invoices.jsonl`] = toJsonl(l);
  for (const [c, l] of Object.entries(store.confirmations ?? {})) if (l.length) out[`clients/${c}/confirmations.jsonl`] = toJsonl(l);
  for (const [c, l] of Object.entries(store.overlaps ?? {})) if (l.length) out[`clients/${c}/overlaps.jsonl`] = toJsonl(l);
  if (store.log.length) out['log.jsonl'] = toJsonl(store.log);
  return out;
}
const SIGNOFF_KEYS = ['id', 'clientId', 'periodId', 'at', 'state', 'action', 'runId', 'ruleVersion', 'snapshotHash', 'checklist', 'warnings'];
export function fromEntries(entries, { mode = 'session' } = {}) {
  const fail = (m) => { throw new StoreIntegrityError(m); };
  const store = mode === 'local' ? createLocalStore() : createStore(); let logText = null;
  for (const [path, text] of Object.entries(entries ?? {})) {
    if (!isOfficeEntry(path)) fail('unexpected entry ' + JSON.stringify(String(path).slice(0, 80)));
    let rows; try { rows = parseJsonl(text); } catch (e) { fail(`${path}: ${e.message}`); }
    if (path === 'log.jsonl') {
      // A refusal entry must carry the action it refused and the rule that refused it. A row without that shape was not written
      // by this store, so it is not loaded as an audit record. A forged row between real ones still breaks the chain and fails the load.
      store.log = rows.filter((r) => r?.event !== 'permission_denied' || (typeof r.detail?.action === 'string' && typeof r.detail?.rule === 'string'));
      logText = true; continue;
    }
    const [, cid, kind] = path.match(/^clients\/([^/]+)\/(decisions|signoffs|invoices|confirmations|overlaps)\.jsonl$/);
    try {
      if (kind === 'decisions') { let l = []; for (const r of rows) { validateEvent(r); if (r.clientId !== cid) throw new TypeError('clientId does not match its folder'); l = appendDecision(l, r); } store.decisions[cid] = l; }
      else if (kind === 'invoices') {
        let l = [];
        for (const r of rows) {
          if (!r) throw new TypeError('invoice: missing line');
          if (r.attemptId !== undefined && (typeof r.attemptId !== 'string' || !r.attemptId)) throw new TypeError('invoice: attemptId must be a non-empty string');
          if (r.invoiceId !== null && typeof r.invoiceId !== 'string') throw new TypeError('invoice: invoiceId must be a string or null');
          if (!r.attemptId && !r.invoiceId) throw new TypeError('invoice: missing attemptId');
          if (typeof r.at !== 'string' || !r.at) throw new TypeError('invoice: missing at');
          if (!r.by || typeof r.by.accountId !== 'string' || !r.by.accountId || typeof r.by.displayName !== 'string' || !r.by.displayName) throw new TypeError('invoice: missing by');
          const step = appendInvoice(l, { invoiceId: r.invoiceId, attemptId: r.attemptId ?? r.invoiceId, to: r.to, by: r.by, at: r.at, reason: r.reason, code: r.code });
          if (!step.ok) throw new TypeError('invoice: ' + step.message);
          let added = step.entries[step.entries.length - 1];
          // A line written before the attempt and the invoice were separated carries no attemptId of its own. It keeps the exact shape
          // it was written in, so the hash the log holds for it still matches; the ledger reads it by the invoice number it names.
          if (r.attemptId === undefined) { const { attemptId, ...rest } = added; added = rest; }
          l = [...l, added];
        }
        store.invoices[cid] = l;
      }
      else if (kind === 'overlaps') {
        let l = [];
        for (const r of rows) {
          if (!r || !Array.isArray(r.files) || r.files.length !== 2) throw new TypeError('overlap decision: missing files');
          if (!r.by || typeof r.by.accountId !== 'string' || !r.by.accountId || typeof r.by.displayName !== 'string' || !r.by.displayName) throw new TypeError('overlap decision: missing by');
          const step = appendOverlap(l, { files: r.files, choice: r.choice, keep: r.keep, evidence: r.evidence, reason: r.reason, by: r.by, at: r.at });
          if (!step.ok) throw new TypeError('overlap decision: ' + step.message);
          l = step.list;
        }
        store.overlaps[cid] = l;
      }
      else if (kind === 'confirmations') {
        let l = [];
        for (const r of rows) {
          if (!r || typeof r.settlementId !== 'string' || !r.settlementId) throw new TypeError('confirmation: missing settlementId');
          if (!r.by || typeof r.by.accountId !== 'string' || !r.by.accountId || typeof r.by.displayName !== 'string' || !r.by.displayName) throw new TypeError('confirmation: missing by');
          const step = appendConfirmation(l, { settlementId: r.settlementId, action: r.action, files: r.files, reason: r.reason, by: r.by, at: r.at });
          if (!step.ok) throw new TypeError('confirmation: ' + step.message);
          l = step.list;
        }
        store.confirmations[cid] = l;
      }
      else { let l = []; for (const r of rows) { for (const k of SIGNOFF_KEYS) if (r[k] === undefined) throw new TypeError('signoff: missing ' + k); if (r.clientId !== cid) throw new TypeError('clientId does not match its folder'); l = appendSignoff(l, r); } store.signoffs[cid] = l; }
    } catch (e) { fail(`${path}: ${e.message}`); }
  }
  const v = verifyChain(store.log); if (!v.ok) fail(`log chain broken at seq ${v.brokenAt} (${v.reason})`);
  // The three files must agree: every decision and sign-off has exactly one log entry carrying its hash, in order, and the log names nothing that has no line.
  for (const [kind, ev, idKey, hashKey, src] of [['decision', 'decision', 'decisionId', 'decisionHash', store.decisions], ['signoff', 'signoff', 'signoffId', 'signoffHash', store.signoffs]]) {
    const logged = {}; for (const e of store.log) if (e.event === ev) { if (!e.clientId || !e.detail?.[idKey]) fail(`log entry ${e.seq} is missing its ${kind} reference`); (logged[e.clientId] ??= []).push(e.detail); }
    for (const cid of new Set([...Object.keys(logged), ...Object.keys(src)])) {
      const a = src[cid] ?? [], b = logged[cid] ?? [];
      for (let i = 0; i < Math.max(a.length, b.length); i++) {
        if (!b[i]) fail(`${kind} ${a[i].id} for ${cid} has no log entry`);
        if (!a[i]) fail(`log entry for ${kind} ${b[i][idKey]} has no ${kind} line (missing)`);
        if (a[i].id !== b[i][idKey] || hashValue(a[i]) !== b[i][hashKey]) fail(`${kind} ${a[i].id} for ${cid} does not match the log (expected ${b[i][idKey]})`);
      }
    }
  }
  // The invoice ledger is held to the same rule: every line has exactly one log entry carrying its hash, in order. A ledger line with no
  // entry, an entry with no line, or a line whose hash does not match is a broken record and the load fails.
  const loggedInv = {};
  for (const e of store.log) if (e.event === 'invoice') { if (!e.clientId || !e.detail?.invoiceId) fail(`log entry ${e.seq} is missing its invoice reference`); (loggedInv[e.clientId] ??= []).push(e.detail); }
  for (const cid of new Set([...Object.keys(loggedInv), ...Object.keys(store.invoices ?? {})])) {
    const a = store.invoices?.[cid] ?? [], b = loggedInv[cid] ?? [];
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
      if (!b[i]) fail(`invoice entry ${a[i].invoiceId} for ${cid} has no log entry`);
      if (!a[i]) fail(`log entry for invoice ${b[i].invoiceId} has no invoice line (missing)`);
      if (a[i].invoiceId !== b[i].invoiceId || hashValue(a[i]) !== b[i].entryHash) fail(`invoice entry ${a[i].invoiceId} for ${cid} does not match the log`);
    }
  }
  // The confirmation record is held to the same rule: every line has exactly one log entry carrying its hash, in order.
  const loggedConf = {};
  for (const e of store.log) if (e.event === 'confirmation') { if (!e.clientId || !e.detail?.settlementId) fail(`log entry ${e.seq} is missing its confirmation reference`); (loggedConf[e.clientId] ??= []).push(e.detail); }
  for (const cid of new Set([...Object.keys(loggedConf), ...Object.keys(store.confirmations ?? {})])) {
    const a = store.confirmations?.[cid] ?? [], b = loggedConf[cid] ?? [];
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
      if (!b[i]) fail(`confirmation of ${a[i].settlementId} for ${cid} has no log entry`);
      if (!a[i]) fail(`log entry for confirmation ${b[i].settlementId} has no confirmation line (missing)`);
      if (a[i].settlementId !== b[i].settlementId || a[i].action !== b[i].action || hashValue(a[i]) !== b[i].entryHash) fail(`confirmation of ${a[i].settlementId} for ${cid} does not match the log`);
    }
  }
  // The overlap decisions are held to the same rule: every line has exactly one log entry carrying its hash, in order.
  const loggedOv = {};
  for (const e of store.log) if (e.event === 'overlap_decision') { if (!e.clientId || !Array.isArray(e.detail?.files)) fail(`log entry ${e.seq} is missing its overlap reference`); (loggedOv[e.clientId] ??= []).push(e.detail); }
  for (const cid of new Set([...Object.keys(loggedOv), ...Object.keys(store.overlaps ?? {})])) {
    const a = store.overlaps?.[cid] ?? [], b = loggedOv[cid] ?? [];
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
      if (!b[i]) fail(`overlap decision on files ${a[i].files.join(' and ')} for ${cid} has no log entry`);
      if (!a[i]) fail(`log entry for an overlap decision for ${cid} has no line (missing)`);
      if (String(a[i].files.join(',')) !== String(b[i].files.join(',')) || a[i].choice !== b[i].choice || hashValue(a[i]) !== b[i].entryHash) fail(`overlap decision on files ${a[i].files.join(' and ')} for ${cid} does not match the log`);
    }
  }
  return store;
}
