// One commit unit for the server's state (round 4 H1/H4, design in docs/wave5.1/CONTRACT-DECISIONS.md).
//
// A change used to be four separate writes (registry, credentials, invites, audit) plus a per-organization store file, each its own
// temporary file and rename. A hard kill between any two left the files disagreeing: the audit trail claimed an effect the state did
// not have, or the state had an effect nobody was told about, and users.add could leave a user who held a sign-in name with no way in.
//
// INVARIANTS (pinned by test/server/journal.test.js):
// - A commit writes the whole new state to .journal/<seq>.json, fsyncs it, writes .journal/<seq>.commit with the digest of that
//   payload, fsyncs it, then replaces state.json and only then removes the two journal files.
// - Startup replays a journal entry that has a matching marker (the change happened, so it is applied) and discards an entry without
//   one (the change did not happen, so nothing was ever told about it). Nothing is applied partially: the state file is replaced by
//   one rename, so a reader sees the old state or the new one.
// - A journal entry that cannot be read or whose marker does not match its payload is a torn or edited commit. Replay refuses with
//   the file name and the reason; it never silently drops it and never starts on a guess.
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync, openSync, fsyncSync, closeSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { atomicWriteJson, readJson } from './storage.js';

export class JournalError extends Error { constructor(code, message) { super(message); this.name = 'JournalError'; this.code = code; } }

const digest = (text) => createHash('sha256').update(text).digest('hex');

export function createJournal({ dir, stateFile = 'state.json', now = () => Date.now(), key = null, evidence = () => false }) {
  const journalDir = join(dir, '.journal');
  const statePath = join(dir, stateFile);
  // A marker written by the first successful commit. It is what makes a missing state file a refusal rather than a silent fall back to
  // the older per-file layout: with the marker present, this installation HAS committed state, and a missing state.json means it was
  // deleted (round 5 MEDIUM).
  const layoutPath = join(dir, 'layout.json');
  // Round 5 LOW 1: the committed state had no integrity check outside the journal, so a hand-edited state.json (an added client) was
  // accepted on the next start. With a key it is signed, and a signature that does not match refuses the start. The limit is stated in
  // the contract: a key stored beside the data detects accidental corruption and a partial edit, it does not stop someone who holds
  // both the data directory and the key.
  const signOf = (obj) => (key ? createHmac('sha256', key).update(JSON.stringify(obj)).digest('hex') : null);
  const writeState = (obj) => { const sig = signOf(obj); atomicWriteJson(statePath, sig ? { ...obj, sig } : obj); };
  const ensureDir = () => { mkdirSync(journalDir, { recursive: true, mode: 0o700 }); };
  const entries = () => {
    try { return readdirSync(journalDir).filter((n) => /^\d+-.*\.json$/.test(n)).sort(); } catch { return []; }
  };
  // Round 6 M5: the marker's digest was a plain SHA-256, so anyone who could write the journal could forge an entry that this server
  // then applied and signed. The digest is keyed when there is a key; a marker that carries an unkeyed digest is refused as a forgery.
  const markerDigest = (text) => (key ? createHmac('sha256', key).update(text).digest('hex') : digest(text));
  const writeAndSync = (file, text) => {
    const fd = openSync(file, 'wx', 0o600);
    try { writeFileSync(fd, text); fsyncSync(fd); } finally { closeSync(fd); }
  };

  /** Write the new state as one commit. Returns the sequence number. Throws if the commit could not be completed. */
  const commit = (state) => {
    ensureDir();
    const seq = String(now()).padStart(14, '0') + '-' + Math.random().toString(36).slice(2, 8);
    // The state carries the sequence it was committed at, so a later start can tell an entry that is already in the state from one
    // that is newer than it.
    const payload = JSON.stringify({ format: 'sfa-state.v1', seq, at: new Date(now()).toISOString(), ...state }, null, 1);
    const entry = join(journalDir, seq + '.json');
    const marker = join(journalDir, seq + '.commit');
    writeAndSync(entry, payload);
    writeAndSync(marker, JSON.stringify({ seq, digest: markerDigest(payload), at: new Date(now()).toISOString() }));
    // The state file is replaced by one rename, so no reader can see a half-written state.
    try { writeState(JSON.parse(payload)); }
    catch (e) {
      // Round 5 security HIGH: this used to leave the entry and its marker behind. A later commit succeeded, and the next start
      // replayed the leftover entry over the newer state, so a write the caller was told had succeeded was lost. A commit that fails
      // takes its own journal files with it before the error goes out; the fence in replay() covers a cleanup that itself fails.
      try { rmSync(entry, { force: true }); rmSync(marker, { force: true }); } catch { /* the fence below is the second line */ }
      throw e;
    }
    rmSync(entry, { force: true }); rmSync(marker, { force: true });
    if (!existsSync(layoutPath)) atomicWriteJson(layoutPath, { format: 'sfa-layout.v1', state: stateFile, since: seq, at: new Date(now()).toISOString() });
    return seq;
  };

  /**
   * Apply whatever a crash left behind. An entry with a matching marker is applied (the change happened); an entry without one is
   * discarded (the change did not happen). A damaged entry or a marker that does not match its payload refuses the start.
   */
  const replay = ({ floor = null } = {}) => {
    ensureDir();
    const applied = []; const discarded = [];
    // The fence: an entry is applied only if it is newer than the state already on disk. An entry left behind by a commit that failed
    // (or by a cleanup that failed) is older than the state a later commit wrote, so it is discarded instead of rolling the state back
    // over a change the caller was told had succeeded. Integrity is checked before the fence: a damaged entry still refuses the start
    // rather than being quietly thrown away.
    const current = readJson(statePath, null);
    const currentSeq = typeof current?.seq === 'string' ? current.seq : null;
    // Round 6 M5: the fence compared only with the state file on disk, so after an older state was restored over a newer one a leftover
    // journal entry could roll the state back further. `floor` is the newest sequence this installation is known to have committed,
    // kept outside the state file; the fence uses the newer of the two.
    const fence = [currentSeq, typeof floor === 'string' ? floor : null].filter(Boolean).sort().pop() ?? null;
    for (const name of entries()) {
      const seq = name.replace(/\.json$/, '');
      const entry = join(journalDir, name);
      const marker = join(journalDir, seq + '.commit');
      const text = readFileSync(entry, 'utf8');
      if (!existsSync(marker)) { rmSync(entry, { force: true }); discarded.push(seq); continue; }
      let said;
      // Round 6 M3: killing between creating the marker and writing it (or a half write) left an empty or torn marker, and the server
      // refused to start although nothing had been acknowledged and state.json was intact. The marker is written last, so a marker
      // that cannot be read proves only that this commit never finished: the entry and the marker are discarded, like a missing marker.
      try { said = JSON.parse(readFileSync(marker, 'utf8')); }
      catch { rmSync(entry, { force: true }); rmSync(marker, { force: true }); discarded.push(seq); continue; }
      if (!said || said.digest !== markerDigest(text)) throw new JournalError('MARKER_MISMATCH', `The commit marker for ${name} does not match its contents. Refusing to start: the last change cannot be trusted. Restore ${statePath} from a backup.`);
      let state;
      try { state = JSON.parse(text); } catch { throw new JournalError('ENTRY_CORRUPT', `${name} is not readable JSON. Refusing to start: the state of the last change is unknown. Restore ${statePath} from a backup.`); }
      if (state.format !== 'sfa-state.v1') throw new JournalError('ENTRY_FORMAT', `${name} is not a state this server can read. Refusing to start.`);
      if (fence && seq <= fence) { rmSync(entry, { force: true }); rmSync(marker, { force: true }); discarded.push(seq); continue; }
      // A journal entry is not signed; its integrity is the marker's digest. Any signature field a caller left in the payload is dropped
      // and the state is signed here, with this server's key.
      const { sig: _unsigned, ...body } = state;
      writeState(body);
      rmSync(entry, { force: true }); rmSync(marker, { force: true });
      applied.push(seq);
    }
    // Round 6 L2: killing between removing the entry and removing its marker left the marker behind for ever, because the loop above
    // lists entries, not markers. Nothing will ever apply it, so it is swept here.
    for (const name of readdirSync(journalDir)) {
      if (!name.endsWith('.commit')) continue;
      const base = name.replace(/\.commit$/, '');
      if (!existsSync(join(journalDir, base + '.json'))) rmSync(join(journalDir, name), { force: true });
    }
    return { applied, discarded };
  };

  /** The committed state, or null when this data directory has never committed one. */
  const load = () => {
    const saved = readJson(statePath, null);
    if (!saved) return null;
    // Round 6 M5: deleting the sig field made the state unsigned, and load() handed it back as if it were trusted. With a key in play,
    // a committed state that carries no signature is a state someone edited: refuse rather than adopt.
    if (!key) return saved;
    // An installation that has never committed (no layout marker) may hold a state written by a build before signing; that one is read
    // and signed on its next commit. Once the marker exists, "no signature" can only mean the signature was removed.
    if (typeof saved.sig !== 'string') {
      if (!hasCommitted()) return saved;
      throw new JournalError('UNSIGNED_STATE', 'The committed state carries no signature. Refusing to start: restore ' + statePath + ' from a backup.');
    }
    const { sig, ...rest } = saved;
    const expected = signOf(rest);
    const a = Buffer.from(String(sig)); const b = Buffer.from(String(expected));
    if (a.length !== b.length || !timingSafeEqual(a, b)) throw new JournalError('STATE_SIGNATURE', `state.json does not match its signature: the file was edited or damaged outside the server. Refusing to start on a state that cannot be trusted. Restore it from a backup (the audit key beside it is what signs it).`);
    return rest;
  };

  /**
   * Whether this data directory has ever committed a state.
   *
   * Round 7 F1: this used to be "the layout marker exists", and the marker sits in the same directory as everything else, so whoever
   * can strip the signature from state.json can also delete the marker, and the stripped state was then read as if it had never been
   * signed. The marker is now one of several proofs, and the caller passes the others it can see (the committed sequence kept with the
   * audit key, the tombstones written when the state was first committed). A missing marker no longer means "never committed".
   */
  const hasCommitted = () => existsSync(layoutPath) || Boolean(evidence());

  return { commit, replay, load, hasCommitted, path: statePath, journalDir };
}
