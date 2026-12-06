#!/usr/bin/env node
// Start the app: load the data directory, refuse to start if anything fails closed, and serve the app and the admin pages on
// 127.0.0.1. This is what `npm start` runs.
//
// Usage: npm start -- [--dir data] [--port 8787] [--host 127.0.0.1]
//
// - Nothing is served until the registry, the credentials and the audit log all load and the audit head verifies. A truncated log,
//   a damaged file or a loose data directory stops the start with the reason; the server never starts "anyway".
// - The office store is loaded from data/office-entries.json when it exists, and every write goes through the single writer, which
//   persists atomically after each commit.
// - The audit head's HMAC key is read from data/audit.key, written once at bootstrap with 0600 and never inside the log, so the
//   head record can be checked on every start. A missing key is a refusal to start, not a load without a check. The CSRF key for
//   the admin forms is generated per start, which is correct for it: a token only has to be valid within one run.
import { randomBytes, createHash } from 'node:crypto';
import { join } from 'node:path';
import { readJson, atomicWriteJson, ensureDataDir, acquireLock, sweepTemporaryFiles } from './storage.js';
import { createRegistry } from './registry.js';
import { createSessionStore } from './sessions.js';
import { createAuditLog } from './audit.js';
import { archiveTo } from './audit-archive.js';
import { createCredentialStore, createAuthHandlers } from './login.js';
import { createThrottle } from './credentials.js';
import { createAdmin } from './admin.js';
import { createInvites } from './invites.js';
import { checkStartupConsistency } from './consistency.js';
import { createJournal } from './journal.js';
import { createStoreService } from './store-service.js';
import { createAuthz } from './authz.js';
import { buildHandlers } from './api.js';
import { createImportExport } from './import-export.js';
import { importInvoice, stateOf } from '../einvoice/index.js';
import { createAdminUi } from './admin-ui.js';
import { runCheck } from './check-run.js';
import { keepRunFiles, readRunFiles } from './run-files.js';
import { createRateLimiter } from './ratelimit.js';
import { homedir } from 'node:os';
import { realpathSync, existsSync, mkdirSync, writeFileSync, renameSync, readFileSync } from 'node:fs';
import { resolve, sep, dirname } from 'node:path';
import { startServer } from './http.js';
import { fromWorkspaceEntries, toWorkspaceEntries, newStore } from './store-facade.js';
import { count } from '../contracts/plural.js';

const arg = (name, fallback = null) => { const i = process.argv.indexOf('--' + name); return i >= 0 ? process.argv[i + 1] : fallback; };
// The data directory holds credential hashes, the registry, invitations and the audit log, so it must not sit inside anything the
// server serves. It used to default to ./data inside the repository, which the shared /src/ and /gen/ route could walk into (round 4
// C1); the default is now outside the repository, and a --dir inside it refuses to start.
const dir = arg('dir', join(homedir(), '.sfa', 'data'));
const port = Number(arg('port', '8787'));
const host = arg('host', '127.0.0.1');
const webRoot = join(process.cwd(), 'web');

const fail = (m) => { console.error('start: ' + m); process.exit(1); };

try {
  // Refuse a data directory inside the repository (or the web root): a path that is inside a served tree is one traversal away from
  // being served, and the guard belongs here rather than only in the path resolver.
  const repoRoot = realpathSync(process.cwd());
  const dataReal = (() => { try { return realpathSync(dir); } catch { return resolve(dir); } })();
  const insideTree = (base, candidate) => candidate === base || candidate.startsWith(base + sep);
  for (const base of [repoRoot, resolve(process.cwd(), 'web')]) {
    if (insideTree(realpathSync(base), dataReal)) fail(`the data directory ${dir} is inside ${base}, which the server serves. Put it outside the repository: --dir ~/.sfa/data`);
  }
  ensureDataDir(dir);
  // Temporary files a crash left behind are removed before anything writes: one stale file used to block its file forever.
  sweepTemporaryFiles(dir);
  // The state is one commit unit (round 4 H1/H4). A journal entry a crash left behind is applied or discarded here, before anything
  // is loaded: an entry with a commit marker happened, one without it did not, and a damaged one refuses the start.
  // The audit key signs the committed state as well as the audit head, so it is read before anything is loaded (round 5 LOW 1).
  const auditKeyFile = readJson(join(dir, 'audit.key'), null);
  const auditKey = auditKeyFile?.key;
  // Round 6 M5: the newest sequence this installation is known to have committed is kept beside the key, outside state.json, so
  // restoring an older signed state over the newer one is detectable and the replay fence cannot be walked backwards.
  const knownSeq = typeof auditKeyFile?.lastSeq === 'string' ? auditKeyFile.lastSeq : null;
  // Round 7 F1/F2: "has this installation ever committed" was decided by files the same actor can delete (layout.json, and the
  // tombstones), so deleting them turned a forged state into a first start. It is one rule now: the layout marker, the committed
  // sequence kept beside the audit key, or a tombstone is proof of a past commit, and any one of them refuses a missing or unsigned
  // state. An actor who deletes the audit key as well is the stated limit in CONTRACT-DECISIONS: this detects accidents and partial
  // edits, it does not stop someone who holds the directory.
  const BOOTSTRAP_FILES = ['registry.json', 'credentials.json', 'audit.json', 'invites.json'];
  const isTombstone = (name) => readJson(join(dir, name), null)?.format === 'sfa-superseded.v1';
  const committedProof = () => (typeof knownSeq === 'string' && knownSeq !== '' && knownSeq !== '0') || BOOTSTRAP_FILES.some(isTombstone);
  const journal = createJournal({ dir, key: typeof auditKey === 'string' && auditKey.length >= 32 ? auditKey : null, evidence: committedProof });
  journal.replay({ floor: knownSeq });
  const committed = journal.load();
  // Round 5 MEDIUM: state.json is the committed state. With it deleted, the server used to fall back to registry.json and start on the
  // bootstrap state, so every person added since disappeared and the start looked healthy. The layout marker says this installation has
  // committed state, so a missing state file is a refusal that names it.
  if (committed && knownSeq && String(committed.seq ?? '') < knownSeq) fail('state.json in ' + dir + ' is older than the last change this installation committed (' + String(committed.seq ?? 'none') + ' < ' + knownSeq + '). Refusing to start: an older state was put back. Restore the newest state.json from a backup.');
  if (!committed && journal.hasCommitted()) fail('state.json is missing from ' + dir + ', but this installation has committed state before. Restore it from a backup: the registry, credentials, invitations and audit files beside it are older and starting on them would silently drop every change made since.');
  // Round 6 M5: deleting state.json AND layout.json skipped the refusal above and started on the bootstrap files, so every person,
  // password change, grant and audit entry made since the first commit disappeared and the start looked healthy. After the first
  // commit the bootstrap files are replaced by a tombstone, and a tombstone is proof that committed state existed.
  const tombstoned = BOOTSTRAP_FILES.filter(isTombstone);
  // One refusal for every way the proof can survive while state.json does not: a tombstone, the committed sequence beside the audit
  // key, or the layout marker the journal already knows about.
  if (!committed && journal.hasCommitted()) fail('state.json is missing from ' + dir + ', and this installation has committed state before' + (tombstoned.length ? ' (' + tombstoned.join(', ') + ' are tombstones written when the state was first committed)' : ' (the audit key beside it records the last change it committed)') + '. Restore state.json from a backup rather than starting on the bootstrap files.');
  // Write the tombstones once, after a commit exists. They are what makes "state.json was deleted" detectable when the layout marker
  // was deleted with it.
  const ensureTombstones = () => {
    for (const name of BOOTSTRAP_FILES) {
      const current = readJson(join(dir, name), null);
      if (current && current.format !== 'sfa-superseded.v1') {
        try { atomicWriteJson(join(dir, name), { format: 'sfa-superseded.v1', supersededBy: 'state.json', at: new Date().toISOString() }); } catch { /* the start must not fail on a tombstone that cannot be written */ }
      }
    }
  };
  if (committed) ensureTombstones();
  const lock = acquireLock(dir);
  const registry = createRegistry();
  const saved = committed?.registry ?? readJson(join(dir, 'registry.json'), null);
  if (!saved) fail(`no registry in ${dir}. Run the bootstrap once: node src/server/bootstrap.mjs --dir ${dir} --org "Your practice"`);
  registry.loadJSON(saved);
  const credentials = createCredentialStore();
  const creds = committed?.credentials ?? readJson(join(dir, 'credentials.json'), null);
  if (!creds) fail('no credentials file: run the bootstrap first'); credentials.loadJSON(creds);
  const auditFile = committed?.audit ?? readJson(join(dir, 'audit.json'), null);
  if (!auditFile) fail('no audit log in the data directory: run the bootstrap first');
  if (typeof auditKey !== 'string' || auditKey.length < 32) fail('no audit key: the head record cannot be checked without it. Run the bootstrap again in a fresh directory.');
  // Every file the server owns is written after every change that touches it, atomically, in the same step as the change. Before
  // this, only the office store was written: a restart silently erased the people, the grants, the clients and the audit trail.
  const persistJson = (name, value) => atomicWriteJson(join(dir, name), value);
  // Round 8 security L2: the live log keeps the newest AUDIT_MAX_ENTRIES entries and hands the older ones to a separate archive file
  // beside the state, one JSON object per line, appended and never rewritten. The state file therefore stops growing with the log, and
  // no entry is lost: the archive is the record of what left the front, and the head's base says how many left.
  const AUDIT_MAX_ENTRIES = 5000;
  const auditArchive = join(dir, 'audit-archive.jsonl');
  const archiveDropped = archiveTo(auditArchive);
  const rawAudit = createAuditLog({ key: auditKey, log: auditFile.entries ?? [], head: auditFile.head ?? null, maxEntries: AUDIT_MAX_ENTRIES, onDrop: archiveDropped });
  // An audit entry is durable before the answer that depends on it: if the write fails, the append throws and the request fails.
  // One commit per operation, not one per audit entry. A nested append used to commit in the middle of an operation: adding a person
  // wrote the user (from the add's own audit entry) before the invitation existed, so a kill in that window left an orphan. Every
  // change now marks the state dirty and the outermost guarded call commits once, at the end.
  let commitDepth = 0; let pending = false;
  // Round 6 M4: decisions lived only in their own file and the audit entry that records them was committed afterwards, so a kill
  // between the two left a durable decision with no record of who made it. Every organization's office entries are part of the state
  // now: one commit carries the decision, its audit entry and everything else.
  const officeSnapshot = () => Object.fromEntries([...services].map(([id, svc]) => [id, toWorkspaceEntries(svc.read())]));
  const commitNow = () => {
    const seq = journal.commit({ registry: registry.toJSON(), credentials: credentials.toJSON(), invites: invites.dump(), audit: rawAudit.toJSON(), office: officeSnapshot() });
    // The tombstones are written with the commit that first makes the state authoritative, so deleting state.json and layout.json
    // together still leaves proof that committed state existed (round 6 M5).
    ensureTombstones();
    // The committed sequence is recorded outside the state file, with the key, so a rollback to an older state is visible.
    try { atomicWriteJson(join(dir, 'audit.key'), { format: 'sfa-audit-key.v1', key: auditKey, lastSeq: seq }); } catch { /* the commit already landed; a stale anchor is caught by the next one */ }
    return seq;
  };
  const flush = () => { pending = false; commitNow(); };
  const markDirty = () => { pending = true; if (commitDepth === 0) flush(); };
  // The entry and the state it describes are one commit: an audit trail can never claim an effect the state does not have.
  // Round 6 M2: every unauthenticated 401 appended an entry and committed the whole state, so 2,280 refusals grew the shared state
  // file to 1.16 MB and slowed every write for every organization. An anonymous refusal changes no state, so it is not a commit; and
  // repeats of the same refusal from the same route within a minute are counted rather than appended. Attributed refusals keep one
  // entry each, as they always did: that is the record an organization can answer for.
  const anonymousSeen = new Map();
  const audit = {
    ...rawAudit,
    append: (e) => {
      const anonymous = e?.actor === 'anonymous' || e?.actor === 'unknown' || e?.actor == null;
      if (!anonymous) { const out = rawAudit.append(e); markDirty(); return out; }
      const key = String(e?.event ?? '') + '|' + String(e?.target ?? '') + '|' + String(e?.detail?.rule ?? '');
      const at = Date.now();
      const last = anonymousSeen.get(key);
      if (last && at - last < 60_000) return { entry: null, head: rawAudit.head() };
      if (anonymousSeen.size > 500) anonymousSeen.clear();
      anonymousSeen.set(key, at);
      return rawAudit.append(e);
    },
  };
  // One office store per organization, each in its own file. The store keys decisions by client id alone, so a shared store let two
  // organizations with the same client code read and overwrite each other's decisions and findings. The old single file is loaded
  // for the organization that was bootstrapped first, so an existing data directory keeps its decisions.
  const entriesFile = readJson(join(dir, 'office-entries.json'), null);
  const legacyStore = entriesFile ? fromWorkspaceEntries(entriesFile.entries ?? {}, { mode: 'session' }) : null;
  const firstOrgId = registry.orgIds()[0] ?? null;
  const services = new Map();
  const serviceFor = (orgId) => {
    if (services.has(orgId)) return services.get(orgId);
    const file = join(dir, 'office-entries.' + String(orgId) + '.json');
    // Round 5 MEDIUM 2: a deleted decision record started as an empty one, with only a line in the log, so every decision the
    // organization had recorded was gone and the start looked healthy. The marker written with the first decision is what tells "has
    // never recorded one" from "has, and the file is missing"; the second is a refusal that names the file.
    const marker = file + '.marker';
    // Round 8 security L7: a missing mirror file refused the start even when the signed state already held that organization's
    // decisions, which turned a lost readable copy into an outage. The state is the authority (the commit is what makes a decision
    // durable), so the refusal is for the case where the state has nothing either: a marker without a record and without state means
    // decisions existed and neither copy is here.
    const inState = committed?.office?.[orgId];
    if (existsSync(marker) && !existsSync(file) && !inState) fail('the decision record for organization ' + orgId + ' is missing (' + file + ') and the signed state holds no decisions for it either. Restore it from a backup: starting empty would silently drop every decision it holds.');
    const saved = readJson(file, null);
    // An organization that has never recorded a decision legitimately has no file, and one whose file was deleted looks identical.
    // The difference is said out loud at startup instead of guessed: an empty decision record is a load decision, not a fact.
    // Round 7 M6: this sentence was printed on the first start of a brand-new installation, where there is nothing to restore, and it
    // read like data loss. The alarming wording belongs to an installation that has committed state before; a fresh one gets a plain
    // line.
    if (!saved && !inState && registry.listUsers(orgId).length) {
      if (committed || journal.hasCommitted()) console.log(`[sfa] organization ${orgId} has no decision record at ${file}: starting with an empty one. If it had decisions, restore the file from a backup.`);
      else console.log(`[sfa] organization ${orgId}: starting a new decision record.`);
    }
    // The committed state is the authority: a decision is in the same commit as its audit entry, so a copy on disk that disagrees
    // with it is the older one. The file beside it is kept as a readable mirror, not as the record.
    const initial = inState ? fromWorkspaceEntries(inState, { mode: 'session' }) : (saved ? fromWorkspaceEntries(saved.entries ?? {}, { mode: 'session' }) : (legacyStore && orgId === firstOrgId ? legacyStore : newStore()));
    // No try/catch here on purpose: a write that fails must fail the request, not be reported as success. The store service keeps
    // its old state when persist throws, so memory and disk agree.
    const svc = createStoreService({ initial, persist: (store) => {
      atomicWriteJson(file, { format: 'sfa-office-entries.v1', entries: toWorkspaceEntries(store) });
      // Written after the record itself, so a crash between the two leaves a record with no marker (harmless) rather than a marker for a
      // record that never landed (a refusal on a fresh installation).
      if (!existsSync(marker)) atomicWriteJson(marker, { format: 'sfa-office-marker.v1', orgId: String(orgId), at: new Date().toISOString() });
      // The commit is what makes the decision durable, and it carries the audit entry the handler appends straight after this write.
      pending = true;
    } });
    services.set(orgId, svc);
    return svc;
  };
  const service = serviceFor(firstOrgId);
  // Stage 8: the record import/export door, per organization, so an export is the session's own organization's record.
  const workspace = createImportExport({ registry, audit, service, serviceFor });
  const sessions = createSessionStore();
  const auth = createAuthHandlers({ registry, sessions, audit, credentials, throttle: createThrottle() });
  const rawAdmin = createAdmin({ registry, audit });
  const invites = createInvites({ registry, audit, credentials, sessions });
  // Every administrative change writes registry, credentials and invites together, so an installation whose registry exists has an
  // invitations file. Missing means it was deleted or lost, and starting from an empty set would silently invalidate every
  // invitation an admin handed out and hide that they ever existed (M4). Refuse to start and say what is wrong.
  const inviteFile = committed ? { invites: committed.invites ?? null } : readJson(join(dir, 'invites.json'), null);
  if (!inviteFile) fail(`no invitations file in ${dir}. It is written with every administrative change, so its absence means it was removed: restore it from a backup rather than starting with none.`);
  invites.load(inviteFile.invites ?? []);
  // Round 4 M5: the files have to describe one installation before anything is served (consistency.js). A registry whose people were
  // removed, an emptied credentials file and an organization whose owner grant is gone each started without complaint, and each one is
  // a running server nobody can use, announced as healthy.
  const consistency = checkStartupConsistency({ registry, credentials, invites });
  for (const w of consistency.warnings) console.log('[sfa] ' + w.message);
  if (consistency.problems.length) {
    for (const p of consistency.problems) console.error('[sfa] ' + p.code + ': ' + p.message);
    fail(count(consistency.problems.length, 'problem') + ' above: this data directory does not describe one consistent installation, so nothing was started.');
  }
  // Round 4 M5: every organization's decision record is read here, not on its first request. A corrupt file used to answer 500 for
  // every page and every decision of that organization until someone happened to read the log; now the start names the file and stops.
  for (const orgId of registry.orgIds()) {
    try { serviceFor(orgId); } catch (e) { fail('the decision record for organization ' + orgId + ' cannot be read (' + join(dir, 'office-entries.' + String(orgId) + '.json') + '): ' + e.message + '. Restore it from a backup.'); }
  }
  // One guarded path for every administrative change: take a snapshot, run the change, write every file the change touched, and if
  // a write fails put memory back as the snapshot has it and fail the request. What the snapshot covers is the registry, the sessions,
  // the audit log and every organization's office entries, and those are what a failed write puts back. It does not reach outside this
  // process: a file the operating system already flushed, or a request already answered, is not undone. The office entry and the audit
  // row of one decision are committed together; the crash window between the in-memory commit and the flush is recorded as a known
  // limit in docs/platform/STATE.md. A refusal still writes, so a partial change (an added
  // person whose grant was refused) is on disk rather than only in memory.
  // Round 4 H2: registry.toJSON() hands back the live org objects, so restore() put the same mutated objects back and a change
  // answered 500 stayed live in memory (and was written by the next successful write, never reported as made). A snapshot is a copy.
  // Round 6 M1: the audit log was outside the commit unit, so entries written during an operation that then failed stayed in memory and
  // were committed by the next successful write, claiming a person added and a sign-in that never happened. It is in the snapshot now.
  const snapshot = () => structuredClone({ registry: registry.toJSON(), credentials: credentials.toJSON(), invites: invites.dump(), audit: rawAudit.toJSON() });
  const restore = (before) => { registry.loadJSON(before.registry); credentials.loadJSON(before.credentials); invites.load(before.invites); rawAudit.loadJSON(before.audit); };
  // One commit, not three writes: registry, credentials, invitations and the audit log (with its head) are replaced by a single
  // rename of state.json through the journal, so a kill can no longer leave them disagreeing (round 4 H1/H4).
  const persistAdmin = () => { pending = true; if (commitDepth === 0) flush(); };
  // A change that returns a promise mutates AFTER the call returns, so persisting straight away writes the state from before it. That
  // is how a redeemed invitation was lost on restart while its token stayed usable: the write happened, the change had not. An async
  // change is persisted when it settles, success or refusal, and memory is put back if the write itself fails.
  const persistAfter = (before, value) => { try { persistAdmin(); } catch (e) { restore(before); throw e; } return value; };
  const guarded = (fn) => (...args) => {
    const before = snapshot();
    commitDepth += 1;
    let out;
    try { out = fn(...args); }
    catch (e) {
      commitDepth -= 1;
      try { flush(); } catch { restore(before); }
      throw e;
    }
    if (out && typeof out.then === 'function') {
      return out.then((value) => { commitDepth -= 1; return persistAfter(before, value); }, (e) => { commitDepth -= 1; try { flush(); } catch { restore(before); } throw e; });
    }
    commitDepth -= 1;
    return persistAfter(before, out);
  };
  const admin = Object.fromEntries(Object.entries(rawAdmin).map(([k, fn]) => [k, typeof fn === 'function' ? guarded(fn) : fn]));
  // Adding a person is one operation: the user, their invitation and the state that records both are one commit. It used to be two
  // guarded calls, so a kill between them left a user who held the sign-in name with no credential and no token, and could not be
  // added again (round 4 H4).
  admin.addUserWithInvite = guarded((session, { displayId, name, roleId, scope }) => {
    const made = rawAdmin.addUser(session, { displayId, name, roleId, scope });
    const invite = invites.createForExisting(session, { userKey: made.userKey });
    return { ...made, inviteToken: invite.token, expiresAt: invite.expiresAt };
  });
  const invitesGuarded = Object.fromEntries(Object.entries(invites).map(([k, fn]) => [k, typeof fn === 'function' && k !== 'dump' && k !== 'load' ? guarded(fn) : fn]));
  // The reports the client pages read. They were read below this line before, and the handlers were given a function that always
  // returned null, so /findings and /decisions answered 404 for every client in the shipped wiring.
  // Reports are per organization too: {orgId: {clientId: report}}. A file written before this change holds {clientId: report} and is
  // read as the first organization's, so an existing data directory still works.
  const reports = readJson(join(dir, 'reports.json'), null)?.reports ?? {};
  const data = (orgId, clientId) => reports?.[orgId]?.[clientId] ?? (orgId === firstOrgId ? (reports?.[clientId] ?? null) : null);
  const rawHandlers = buildHandlers({ registry, sessions, audit, credentials, admin, invites: invitesGuarded, service, serviceFor, data, workspace });
  // Round 6 M4: these two write an office entry and then the audit entry that records it. Wrapping them in the same guarded path means
  // the office mirror, the state commit and the audit entry are one operation, not three.
  // Re-review finding 6: signoff.request writes the office entry and then its audit row like the other two, so it is wrapped the same way.
  for (const name of ['decisions.write', 'signoff.write', 'signoff.request']) if (typeof rawHandlers[name] === 'function') rawHandlers[name] = guarded(rawHandlers[name]);
  const handlers = { ...rawHandlers, login: auth.login, logout: auth.logout };
  const authz = createAuthz({ registry, sessions, audit, handlers, limiter: createRateLimiter({ limit: 120, windowMs: 60_000 }) });
  // The client page shows the decisions already recorded, read through the single writer, so a decision made a minute ago is
  // visible rather than only announced once.
  // Round 8 UX H1: a check report can be imported for a client, from a file the person picks. It is read on this machine, written to
  // reports.json beside the rest of the data, and nothing is sent anywhere. The write goes through an atomic replace of the same file
  // the server read at start, and the audit entry is written after it, so a crash between them leaves a report with no entry rather
  // than an entry for a report that never landed.
  const importReport = (orgId, clientId, report) => {
    const next = { ...(reports ?? {}) };
    next[orgId] = { ...(next[orgId] ?? {}), [clientId]: report };
    atomicWriteJson(join(dir, 'reports.json'), { format: 'sfa-reports.v1', reports: next });
    for (const k of Object.keys(next)) reports[k] = next[k];
    return true;
  };
  // The evidence packs: one zip per check run, kept beside the record it belongs to. A run id is content-derived and the caller
  // matches it against a fixed shape before it reaches this store, so no request can name a file of its own. Each write is a temporary
  // file renamed into place, so a kill mid-write leaves the old pack or none, never half a zip.
  const evidenceDir = join(dir, 'evidence');
  const packPath = (orgId, clientId, runId) => join(evidenceDir, String(orgId).replace(/[^A-Za-z0-9_-]/g, '_'), String(clientId).replace(/[^A-Za-z0-9_-]/g, '_'), runId + '.zip');
  const evidence = {
    put(orgId, clientId, runId, bytes) {
      const p = packPath(orgId, clientId, runId);
      mkdirSync(dirname(p), { recursive: true });
      const tmp = p + '.tmp-' + randomBytes(6).toString('hex');
      writeFileSync(tmp, bytes, { mode: 0o600 });
      renameSync(tmp, p);
      return { fileName: runId + '.zip', bytes: bytes.length };
    },
    get(orgId, clientId, runId) { try { return readFileSync(packPath(orgId, clientId, runId)); } catch { return null; } },
  };
  // E-invoices: one Spanish market's reader, and the tracking ledger held in the office store. The identity and the time come from the
  // session and the product clock, never from the upload, and every state change is a store write that needs that session.
  const invoices = {
    list: (orgId, clientId) => serviceFor(orgId).read().invoices?.[clientId] ?? [],
    record: async ({ session, clientId, bytes, at }) => {
      const org = registry.orgFor(session);
      const auth = { org, userId: session.userKey };
      const text = Buffer.from(bytes).toString('utf8');
      const read = importInvoice({ bytesOrText: text, market: 'ES' });
      // TWO IDENTITIES. The ATTEMPT is the file that was sent, named by the hash of its bytes: every state change happens to it, and a
      // refusal is recorded against it, so a refusal never consumes the invoice number and a corrected file with the same number can
      // still be received, validated and tracked. The INVOICE is what the file says it is, its number: the tracking list shows one row
      // per number. A file that states no readable number has no invoice identity, so it is listed by the hash of its bytes.
      const attemptId = 'file:' + createHash('sha256').update(Buffer.from(bytes)).digest('hex').slice(0, 16);
      const stated = read.ok ? read.invoice.number : read.number;
      const invoiceId = stated ? String(stated) : null;
      const svc = serviceFor(org.id);
      // The same bytes are the same attempt. Sending a file again does not change what was recorded about it, and it is not a new
      // attempt: the page says so instead of adding a second entry the ledger cannot make.
      const already = stateOf(svc.read().invoices?.[clientId] ?? [], attemptId);
      if (already) return { ok: false, code: 'ALREADY_RECORDED', message: `This exact file is already in the record as ${already}. Nothing was added: the same bytes are the same file, and its state does not change by being sent again.` };
      await svc.invoice(auth, { clientId, invoiceId, attemptId, to: 'received', at });
      if (read.ok) {
        await svc.invoice(auth, { clientId, invoiceId, attemptId, to: 'validated', at });
        await svc.invoice(auth, { clientId, invoiceId, attemptId, to: 'tracked', at });
      } else {
        await svc.invoice(auth, { clientId, invoiceId, attemptId, to: 'refused', at, reason: String(read.message ?? 'The file was refused.'), code: String(read.code ?? 'REFUSED') });
      }
      return read;
    },
  };
  // The files a run checked: kept beside its report and never served, and read back only through the hash check in run-files.js.
  const runs = {
    keep: (orgId, clientId, runId, inputs, bytes) => keepRunFiles(dir, orgId, clientId, runId, inputs, bytes),
    read: (orgId, clientId, runId, inputs) => readRunFiles(dir, orgId, clientId, runId, inputs),
    // Re-run a stored run over the files it kept, with the office's recorded confirmations as events, so the figures a confirmation
    // unlocks are the engine's and never the page's. The files are read back only through the hash check: a missing file or one changed
    // byte and this returns the refusal instead of running, and the caller shows the figure still held.
    async rerun(orgId, clientId, kept, events, at) {
      const back = readRunFiles(dir, orgId, clientId, kept.runId, kept.inputs ?? []);
      if (!back.ok) return back;
      const settlements = back.files.filter((f) => f.source === 'settlement').map((f) => ({ bytes: f.bytes }));
      const preview = back.files.find((f) => f.source === 'feePreview') ?? null;
      const out = await runCheck({ settlements, feePreview: preview ? { bytes: preview.bytes } : null, events, generatedAt: at });
      if (!out?.ok) return out;
      try { keepRunFiles(dir, orgId, clientId, out.runId, out.inputs, [...settlements.map((f) => f.bytes), ...(preview ? [preview.bytes] : [])]); } catch { /* the new run still has its report */ }
      return out;
    },
  };
  // The office's recorded confirmations: what a person confirmed or withdrew, from the store, and the way the page records one.
  const confirmations = {
    list: (orgId, clientId) => serviceFor(orgId).read().confirmations?.[clientId] ?? [],
    record: async ({ session, clientId, settlementId, action, files, reason, at }) => {
      const org = registry.orgFor(session);
      const svc = serviceFor(org.id);
      await svc.confirmation({ org, userId: session.userKey }, { clientId, settlementId, action, files, reason, at });
      return svc.read().confirmations?.[clientId] ?? [];
    },
  };
  // The office's recorded overlap decisions, in the same shape: what a person decided about a suspected pair, and the way the page records one.
  const overlaps = {
    list: (orgId, clientId) => serviceFor(orgId).read().overlaps?.[clientId] ?? [],
    record: async ({ session, clientId, files, choice, keep, evidence, reason, at }) => {
      const org = registry.orgFor(session);
      const svc = serviceFor(org.id);
      await svc.overlap({ org, userId: session.userKey }, { clientId, files, choice, keep, evidence, reason, at });
      return svc.read().overlaps?.[clientId] ?? [];
    },
  };
  const adminUi = createAdminUi({ authz, sessions, audit, registry, data, importReport, checkRun: runCheck, evidence, runs, rerun: runs.rerun, confirmations, overlaps, invoices, signoffs: (orgId, clientId) => serviceFor(orgId).read().signoffs?.[clientId] ?? [], decisions: (orgId, clientId) => serviceFor(orgId).read().decisions?.[clientId] ?? [], key: randomBytes(32).toString('hex') });
  const { url } = await startServer({ webRoot, port, authz, adminUi, host, log: (l) => { if (l.event !== 'api') console.log(JSON.stringify(l)); } });
  console.log('InvoiceGuard is running at ' + url);
  console.log('  admin: ' + url + '/admin   sign in: ' + url + '/login');
  console.log('  data:  ' + dir + '   (loopback only: nothing is reachable from another machine)');
  const stop = () => { try { lock.release(); } catch {} process.exit(0); };
  process.on('SIGINT', stop); process.on('SIGTERM', stop);
  // Last resort. The request handler catches its own errors, so reaching here means a bug outside a request. The lock is released
  // and the process exits non-zero with the reason on stderr: a crash a person can restart from, not a stale lock and a zombie.
  const crash = (label) => (e) => { try { lock.release(); } catch {} console.error('start: ' + label + ': ' + (e?.stack ?? e)); process.exit(1); };
  process.on('uncaughtException', crash('uncaught exception'));
  process.on('unhandledRejection', crash('unhandled rejection'));
} catch (e) {
  console.error('start: ' + e.message);
  process.exit(1);
}
