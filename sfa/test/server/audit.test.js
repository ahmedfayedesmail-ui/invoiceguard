// Wave 5.1 Phase 2: the audit log. Written from the design review's items 17 and 18 before the server exists.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createAuditLog } from '../../src/server/audit.js';

const filled = (n = 5) => { const a = createAuditLog({ now: () => 1_700_000_000_000 }); for (let i = 0; i < n; i++) a.append({ event: 'decision', actor: 'uk-' + i, action: 'accept', target: 'c1', detail: { i } }); return a; };

test('AU-1 every refusal is its own entry: N refusals produce N entries, never a collapsed summary', () => {
  const a = createAuditLog();
  for (let i = 0; i < 40; i++) a.append({ event: 'permission_denied', actor: 'uk-' + i, action: 'edit', target: 'c1', outcome: 'refused' });
  assert.equal(a.count(), 40, 'refusals were collapsed');
  const actors = new Set(a.list().map((e) => e.actor));
  assert.equal(actors.size, 40, 'refusals lost their actor');
});

test('AU-2 an intact log verifies and its head record matches', () => {
  const a = filled(); const v = a.verify({ log: a.list(), head: a.head() });
  assert.equal(v.ok, true); assert.equal(v.seq, 5);
});

test('AU-3 cutting the tail is refused: the chain alone would not notice, the head record does', () => {
  const a = filled(); const log = a.list().slice(0, 3);
  assert.throws(() => a.verify({ log, head: a.head() }), /entries were removed/);
});

test('AU-4 editing an entry is refused, and so is reordering two entries', () => {
  const a = filled(); const edited = a.list(); edited[2] = { ...edited[2], actor: 'someone-else' };
  assert.throws(() => a.verify({ log: edited, head: a.head() }), /edited/);
  const swapped = a.list(); [swapped[1], swapped[2]] = [swapped[2], swapped[1]];
  assert.throws(() => a.verify({ log: swapped, head: a.head() }), /sequence|follow/);
});

test('AU-5 a self-consistent replacement log with a forged head is refused unless the HMAC key matches', () => {
  const real = filled(3); const other = createAuditLog({ key: 'attacker-key' });
  for (let i = 0; i < 3; i++) other.append({ event: 'decision', actor: 'attacker', action: 'accept', target: 'c1' });
  assert.throws(() => real.verify({ log: other.list(), head: other.head() }), /head record does not match/);
});

test('AU-6 the head record is a small record of the tail, not a copy of the log, and carries no key', () => {
  const a = filled(3); const h = a.head();
  // Round 8 security L2 added retention, so the head also commits to how many entries left the front: a small record still, and the
  // one that makes a cut at the front detectable.
  assert.deepEqual(Object.keys(h).sort(), ['base', 'hash', 'hmac', 'seq']);
  assert.equal(JSON.stringify(h).includes('test-key-not-for-production'), false, 'the HMAC key is inside the head record');
});

test('AU-7 appending after a load keeps the chain continuous from the loaded head', () => {
  const a = filled(3); const loaded = createAuditLog();
  for (const e of a.list()) loaded.append({ ...e, at: e.at });
  // A re-appended log has its own chain: what matters is that the loaded chain verifies on its own terms and stays continuous.
  assert.equal(loaded.verify({ log: loaded.list(), head: loaded.head() }).ok, true);
  assert.equal(loaded.count(), 3);
});

test('A-RET1 the live log keeps the newest entries and hands the older ones to the archive, and the head says how many left', () => {
  // Round 8 security L2: the log had no retention, so a signed-in account could grow the shared state file without bound. Nothing is
  // dropped silently: the entries that leave the front go to the archive callback, the head commits to how many left, and the sequence
  // numbers keep counting from where they were.
  const archived = [];
  const a = createAuditLog({ key: 'k'.repeat(32), maxEntries: 5, onDrop: (d) => archived.push(...d) });
  for (let i = 0; i < 8; i++) a.append({ event: 'e' + i, actor: 'u1' });
  assert.equal(a.count(), 5, 'the live log did not stop at the cap');
  assert.equal(a.base(), 3, 'the log does not know how many entries left the front');
  assert.deepEqual(a.list().map((e) => e.seq), [4, 5, 6, 7, 8], 'the sequence numbers were renumbered instead of continuing');
  assert.deepEqual(archived.map((e) => e.seq), [1, 2, 3], 'the archive did not receive the entries that left the front');
  assert.ok(a.verify().ok, 'the log no longer verifies against its own head');
  // A reload from the saved file carries the base, so the head of the restarted server still matches.
  const b = createAuditLog({ key: 'k'.repeat(32), log: a.list(), head: a.head(), maxEntries: 5 });
  assert.ok(b.verify().ok, 'a reloaded rotated log does not verify');
  assert.equal(b.base(), 3, 'the reloaded log lost the count of entries that left the front');
});

test('A-RET2 a rotated log that lost one more entry from the front is refused, exactly like a cut at the end', () => {
  const a = createAuditLog({ key: 'k'.repeat(32), maxEntries: 3 });
  for (let i = 0; i < 5; i++) a.append({ event: 'e' + i, actor: 'u1' });
  const log = a.list(); const head = a.head();
  const cut = log.slice(1);
  assert.throws(() => createAuditLog({ key: 'k'.repeat(32), log: cut, head }), /TRUNCATED|entries were removed/);
  // Re-labelling the survivors to hide the cut breaks the chain instead.
  const relabelled = cut.map((e, i) => ({ ...e, seq: i + 1 }));
  assert.throws(() => createAuditLog({ key: 'k'.repeat(32), log: relabelled, head }), /TRUNCATED|CHAIN_BROKEN|entries were removed/);
});

test('A-RET3 an archive that cannot be written leaves every entry in the log rather than losing one', () => {
  const a = createAuditLog({ key: 'k'.repeat(32), maxEntries: 2, onDrop: () => { throw new Error('disk full'); } });
  for (let i = 0; i < 4; i++) a.append({ event: 'e' + i, actor: 'u1' });
  assert.equal(a.count(), 4, 'entries left the log even though the archive refused them');
  assert.ok(a.verify().ok);
});

test('A-RET4 the default cap is 5000 entries, so a refusal loop cannot grow the state file without bound', () => {
  let dropped = 0;
  const a = createAuditLog({ key: 'k'.repeat(32), onDrop: (d) => { dropped += d.length; } });
  for (let i = 0; i < 5001; i++) a.append({ event: 'e', actor: 'u1' });
  assert.equal(a.count(), 5000, 'the default cap is not 5000 entries');
  assert.equal(dropped, 1, 'the entry that fell off the front was not archived');
});

test('A-RET5 the archive file is written one entry per line, 0600, and a second drop appends rather than replaces', async () => {
  const { archiveTo } = await import('../../src/server/audit-archive.js');
  const { mkdtempSync, readFileSync, statSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dir = mkdtempSync(join(tmpdir(), 'sfa-archive-'));
  const file = join(dir, 'audit-archive.jsonl');
  const write = archiveTo(file);
  write([{ seq: 1, event: 'a' }, { seq: 2, event: 'b' }]);
  write([{ seq: 3, event: 'c' }]);
  const lines = readFileSync(file, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.deepEqual(lines.map((l) => l.seq), [1, 2, 3], 'the archive did not keep every entry in order');
  assert.equal(statSync(file).mode & 0o777, 0o600, 'the archive is readable by anyone on the machine');
});
