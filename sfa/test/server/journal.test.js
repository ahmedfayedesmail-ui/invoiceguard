// Round 4 H1/H4: one commit unit for the server's state. The design is in docs/wave5.1/CONTRACT-DECISIONS.md.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, readdirSync, mkdirSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createJournal } from '../../src/server/journal.js';
import { ensureDataDir } from '../../src/server/storage.js';

const fresh = () => { const d = mkdtempSync(join(tmpdir(), 'sfa-journal-')); ensureDataDir(d); return d; };

test('J-1 a commit is one rename: the state file holds the whole new state and the journal is cleared', () => {
  const dir = fresh();
  const j = createJournal({ dir });
  j.commit({ registry: { users: ['a'] }, credentials: {}, invites: [], audit: { entries: [], head: null } });
  const state = j.load();
  assert.equal(state.format, 'sfa-state.v1');
  assert.deepEqual(state.registry.users, ['a']);
  assert.deepEqual(readdirSync(j.journalDir).filter((n) => n.includes('.json') || n.includes('.commit')), []);
});

test('J-2 a crash after the entry and before the marker discards the change: nothing was ever told about it', async () => {
  const dir = fresh();
  const j = createJournal({ dir });
  j.commit({ registry: { users: ['a'] } });
  // Simulate the crash: an entry written, no marker.
  const seq = '00000000000001-torn01';
  writeFileSync(join(j.journalDir, seq + '.json'), JSON.stringify({ format: 'sfa-state.v1', registry: { users: ['b'] } }));
  const out = j.replay();
  assert.deepEqual(out.applied, []);
  assert.deepEqual(out.discarded, [seq]);
  assert.deepEqual(j.load().registry.users, ['a'], 'a change that was never committed was applied');
});

test('J-3 a crash after the marker applies the change, once, and the replay is idempotent', async () => {
  const dir = fresh();
  const j = createJournal({ dir });
  j.commit({ registry: { users: ['a'] } });
  // The entry a crash leaves is NEWER than the state on disk, so its sequence is derived from the state's own (a prefix sorts after
  // it). A made-up low sequence would be an entry the fence rightly discards.
  const seq = String(j.load().seq) + '-torn02';
  const payload = JSON.stringify({ format: 'sfa-state.v1', registry: { users: ['a', 'b'] } });
  writeFileSync(join(j.journalDir, seq + '.json'), payload);
  const { createHash } = await import('node:crypto');
  writeFileSync(join(j.journalDir, seq + '.commit'), JSON.stringify({ seq, digest: createHash('sha256').update(payload).digest('hex') }));
  const out = j.replay();
  assert.deepEqual(out.applied, [seq]);
  assert.deepEqual(j.load().registry.users, ['a', 'b']);
  assert.deepEqual(j.replay().applied, [], 'the second replay applied the same change again');
});

test('J-4 a torn journal is never applied and never silently dropped: every byte cut is either discarded or refused', async () => {
  // The acceptance test the round-4 report asks for: a commit cut at every byte boundary.
  const dir = fresh();
  const j = createJournal({ dir });
  const before = { format: 'sfa-state.v1', registry: { users: ['a'] }, audit: { entries: [{ seq: 1 }], head: { seq: 1 } } };
  const after = { format: 'sfa-state.v1', registry: { users: ['a', 'b'] }, audit: { entries: [{ seq: 1 }, { seq: 2 }], head: { seq: 2 } } };
  j.commit(before);
  const payload = JSON.stringify(after, null, 1);
  const { createHash } = await import('node:crypto');
  const good = createHash('sha256').update(payload).digest('hex');
  for (let cut = 0; cut <= payload.length; cut += 1) {
    const seq = String(j.load().seq) + '-cut' + String(cut).padStart(6, '0');
    writeFileSync(join(j.journalDir, seq + '.json'), payload.slice(0, cut));
    writeFileSync(join(j.journalDir, seq + '.commit'), JSON.stringify({ seq, digest: good }));
    const state = j.load();
    if (cut === payload.length) {
      assert.deepEqual(j.replay().applied, [seq], 'a complete entry was not applied');
      assert.deepEqual(j.load().registry.users, ['a', 'b']);
    } else {
      assert.throws(() => j.replay(), (e) => e.name === 'JournalError', 'a torn entry at byte ' + cut + ' was accepted');
      assert.deepEqual(j.load(), state, 'a refused replay changed the state');
      rmSync(join(j.journalDir, seq + '.json'), { force: true });
      rmSync(join(j.journalDir, seq + '.commit'), { force: true });
    }
  }
});

test('J-5 an edited payload with a valid marker refuses to start instead of applying it', async () => {
  const dir = fresh();
  const j = createJournal({ dir });
  j.commit({ registry: { users: ['a'] } });
  const seq = '00000000000004-edit01';
  const payload = JSON.stringify({ format: 'sfa-state.v1', registry: { users: ['attacker'] } });
  const { createHash } = await import('node:crypto');
  writeFileSync(join(j.journalDir, seq + '.json'), payload);
  writeFileSync(join(j.journalDir, seq + '.commit'), JSON.stringify({ seq, digest: createHash('sha256').update('something else').digest('hex') }));
  assert.throws(() => j.replay(), (e) => e.code === 'MARKER_MISMATCH');
  assert.deepEqual(j.load().registry.users, ['a']);
});

test('J-6 a commit that fails at the state write leaves nothing a restart could apply', () => {
  // Round 5 security HIGH: a commit whose state write failed left its entry and marker on disk. A later commit succeeded, and on the
  // next start the leftover entry was replayed over the newer state, so a write the caller had been told succeeded was gone.
  const dir = fresh();
  let t = 1_000_000;
  const j = createJournal({ dir, now: () => t });
  // The rename onto a directory cannot land, so the commit fails at exactly the step the reviewer's 503 came from.
  mkdirSync(join(dir, 'state.json'));
  assert.throws(() => j.commit({ registry: { mark: 'failed' } }), 'the commit was expected to fail');
  rmSync(join(dir, 'state.json'), { recursive: true, force: true });
  t += 1000;
  j.commit({ registry: { mark: 'ok' } });
  // A restart: whatever is on disk is replayed and then read.
  const j2 = createJournal({ dir, now: () => t });
  const out = j2.replay();
  assert.equal(j2.load().registry.mark, 'ok', 'the failed commit came back over a newer one');
  assert.deepEqual(out.applied, [], 'an entry was applied on top of a newer state');
});

test('R5-LOW1 a hand-edited state file is refused, and an unedited one still loads', () => {
  // Round 5 LOW 1: state.json had no integrity check outside the journal, so a hand-edited state (an added client) was accepted on the
  // next start. The state is signed with the audit key; a signature that does not match refuses the start. The limit is stated in the
  // contract: a key stored beside the data detects accidental corruption and a partial edit, it does not stop someone who holds both.
  const dir = fresh();
  const key = 'k'.repeat(64);
  const j = createJournal({ dir, key });
  j.commit({ registry: { users: ['a'] } });
  assert.deepEqual(j.load().registry.users, ['a'], 'a signed state did not load');
  const path = join(dir, 'state.json');
  const saved = JSON.parse(readFileSync(path, 'utf8'));
  writeFileSync(path, JSON.stringify({ ...saved, registry: { users: ['a', 'evil'] } }));
  const j2 = createJournal({ dir, key });
  assert.throws(() => j2.load(), (e) => e.code === 'STATE_SIGNATURE', 'an edited state was accepted');
  // A state written before signing (no signature at all) is still readable, so an existing installation is not locked out; it is signed
  // on its next commit.
  // Round 6 M5 narrowed this: an unsigned state is read only where no commit has ever happened (no layout marker). Here the marker
  // exists, so an unsigned state is a state whose signature was removed and the start refuses.
  const unsigned = { format: 'sfa-state.v1', registry: { users: ['old'] } };
  writeFileSync(path, JSON.stringify(unsigned));
  assert.throws(() => createJournal({ dir, key }).load(), (e) => e.code === 'UNSIGNED_STATE', 'a stripped signature was accepted on a committed installation');
  // A fresh directory that has never committed still reads a pre-signing state, so an old installation is not locked out.
  const oldDir = fresh();
  writeFileSync(join(oldDir, 'state.json'), JSON.stringify({ format: 'sfa-state.v1', registry: { users: ['old'] } }));
  assert.deepEqual(createJournal({ dir: oldDir, key }).load().registry.users, ['old']);
});

test('J-R6-M3 an empty or torn commit marker means the commit never happened, not a corrupt installation', () => {
  const dir = fresh();
  const j = createJournal({ dir });
  j.commit({ registry: { users: ['a'] } });
  // Round 6 M3: killing between creating the marker and writing it left an empty file, and the server refused to start although
  // nothing had been acknowledged and state.json was intact. The marker is written last, so an unreadable one proves nothing.
  const seq = '99999999999999-torn02';
  writeFileSync(join(j.journalDir, seq + '.json'), JSON.stringify({ format: 'sfa-state.v1', registry: { users: ['b'] } }));
  writeFileSync(join(j.journalDir, seq + '.commit'), '');
  const out = j.replay();
  assert.deepEqual(out.applied, []);
  assert.deepEqual(j.load().registry.users, ['a'], 'an entry whose marker is empty was applied');
});

test('J-R6-L2 a marker with no entry beside it is swept, not left for ever', () => {
  const dir = fresh();
  const j = createJournal({ dir });
  j.commit({ registry: { users: ['a'] } });
  writeFileSync(join(j.journalDir, '99999999999998-orphan.commit'), JSON.stringify({ digest: 'x' }));
  j.replay();
  assert.deepEqual(readdirSync(j.journalDir).filter((n) => n.endsWith('.commit')), [], 'an orphan marker survived replay');
});

test('J-R6-M5a a state file with its signature stripped is refused, not accepted as unsigned', () => {
  const dir = fresh();
  const j = createJournal({ dir, key: 'k'.repeat(40) });
  j.commit({ registry: { users: ['a'] } });
  const file = join(dir, 'state.json');
  const saved = JSON.parse(readFileSync(file, 'utf8'));
  delete saved.sig;
  writeFileSync(file, JSON.stringify(saved));
  assert.throws(() => createJournal({ dir, key: 'k'.repeat(40) }).load(), (e) => e.name === 'JournalError' && /signature|signed/i.test(e.message));
});

test('J-R6-M5b a journal marker carrying a plain digest instead of the keyed one is refused', async () => {
  const dir = fresh();
  const key = 'k'.repeat(40);
  const j = createJournal({ dir, key });
  j.commit({ registry: { users: ['a'] } });
  const { createHash } = await import('node:crypto');
  const payload = JSON.stringify({ format: 'sfa-state.v1', seq: '99999999999999-forged', registry: { users: ['forged'] } });
  writeFileSync(join(j.journalDir, '99999999999999-forged.json'), payload);
  writeFileSync(join(j.journalDir, '99999999999999-forged.commit'), JSON.stringify({ seq: '99999999999999-forged', digest: createHash('sha256').update(payload).digest('hex') }));
  assert.throws(() => j.replay(), (e) => e.name === 'JournalError' && /marker/i.test(e.message), 'a forged entry with an unkeyed digest was applied');
});

test('J-R7-F1 deleting the layout marker does not make an unsigned state acceptable', () => {
  // Round 7 F1: strip the signature from state.json, delete layout.json, and the start used to adopt the edited state and re-sign it on
  // the next write. The marker is one proof of a past commit among several now, so the caller passes the others it can see.
  const dir = fresh();
  const key = 'k'.repeat(40);
  const j = createJournal({ dir, key });
  j.commit({ registry: { users: ['a'] }, credentials: {}, invites: {}, audit: { entries: [], head: null } });
  const saved = JSON.parse(readFileSync(join(dir, 'state.json'), 'utf8'));
  const { sig: _sig, ...unsigned } = saved;
  writeFileSync(join(dir, 'state.json'), JSON.stringify(unsigned));
  rmSync(join(dir, 'layout.json'), { force: true });
  // Without the other proofs this is indistinguishable from a pre-signing installation, which is exactly what the old rule assumed.
  assert.deepEqual(createJournal({ dir, key }).load().registry.users, ['a']);
  // With the proof the caller can see (the committed sequence kept beside the key), the same directory refuses.
  assert.throws(() => createJournal({ dir, key, evidence: () => true }).load(), (e) => e.code === 'UNSIGNED_STATE', 'a stripped signature was accepted once the layout marker was deleted');
});
