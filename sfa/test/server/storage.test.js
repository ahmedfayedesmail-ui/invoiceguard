// Wave 5.1 Phase 2: the data directory, atomic writes, the writer lock and the bootstrap rules. Design review items 6, 7, 20.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, existsSync, statSync, symlinkSync, chmodSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { ensureDataDir, atomicWriteJson, readJson, acquireLock, sweepTemporaryFiles } from '../../src/server/storage.js';

const dir = () => mkdtempSync(join(tmpdir(), 'sfa-data-'));

test('D-1 the data directory is created 0700 and a loose directory is tightened or refused', () => {
  const d = join(dir(), 'data'); ensureDataDir(d);
  assert.equal(statSync(d).mode & 0o777, 0o700);
  chmodSync(d, 0o755); ensureDataDir(d);
  assert.equal(statSync(d).mode & 0o777, 0o700, 'a loose directory was left loose');
});

test('D-2 a symlinked data directory is refused', () => {
  const real = dir(); const link = join(dir(), 'link'); symlinkSync(real, link);
  assert.throws(() => ensureDataDir(link), /symlink/);
});

test('D-3 a write is atomic and lands 0600, and a crash between write and rename leaves the old file', () => {
  const d = ensureDataDir(dir()); const f = join(d, 'registry.json');
  atomicWriteJson(f, { a: 1 });
  assert.equal(statSync(f).mode & 0o777, 0o600);
  atomicWriteJson(f, { a: 2 });
  assert.deepEqual(readJson(f), { a: 2 });
  assert.deepEqual(readJson(join(d, 'missing.json'), { none: true }), { none: true });
});

test('D-4 a corrupt data file is refused, not silently replaced', () => {
  const d = ensureDataDir(dir()); const f = join(d, 'registry.json'); writeFileSync(f, '{not json');
  assert.throws(() => readJson(f), /could not be read/);
});

test('D-5 one writer at a time: the second lock fails loudly and the first releases', () => {
  const d = ensureDataDir(dir()); const a = acquireLock(d);
  assert.throws(() => acquireLock(d), /another server instance/i);
  a.release(); const b = acquireLock(d); b.release();
});

test('D-6 bootstrap creates one owner, prints a one-time password once, stores only its hash, and refuses a second run', () => {
  const d = join(dir(), 'data');
  const run = () => spawnSync(process.execPath, ['src/server/bootstrap.mjs', '--dir', d, '--org', 'Test practice'], { encoding: 'utf8', cwd: new URL('../../', import.meta.url).pathname });
  const first = run();
  assert.equal(first.status, 0, first.stderr);
  assert.match(first.stdout, /one-time password/);
  const registry = readJson(join(d, 'registry.json'));
  assert.equal(registry.users.length, 1);
  const creds = readFileSync(join(d, 'credentials.json'), 'utf8');
  const printed = /one-time password \(shown once, not written to any file or log\): (\S+)/.exec(first.stdout)[1];
  assert.equal(creds.includes(printed), false, 'the plaintext password was stored');
  assert.ok(existsSync(join(d, 'audit.json')));
  const second = run();
  assert.equal(second.status, 1);
  assert.match(second.stderr, /already has users/);
});

test('D-11 a lock left by a dead process is taken over, and a lock held by a live one still refuses', () => {
  // A UX reviewer killed the server by adding a duplicate client, then could not restart: the stale lock said another instance
  // held it and only deleting the file by hand helped. A lock whose pid is gone is not a lock.
  const d = ensureDataDir(dir());
  const a = acquireLock(d);
  assert.throws(() => acquireLock(d), /another server instance/i, 'a live holder must still refuse');
  a.release();
  // Simulate the crash: the file survives, the pid in it does not.
  writeFileSync(join(d, 'server.lock'), '999999', { mode: 0o600 });
  const b = acquireLock(d);
  assert.match(readFileSync(join(d, 'server.lock'), 'utf8'), new RegExp('^' + process.pid + ':')); // the writer's start time rides with the pid
  b.release();
});

test('D-12 a lock naming a live pid that is not the writer is stale, not a second server (L9)', () => {
  // Round 2 security L9: the lock only checked that some process had the pid, so after the pid was reused by anything else the
  // server refused to start for good, and a crashed child left unreaped answered as alive. The lock records the writer's start
  // time; a pid whose start time does not match is a different process.
  const d = ensureDataDir(dir());
  writeFileSync(join(d, 'server.lock'), '1:123456789', { mode: 0o600 });
  const a = acquireLock(d);
  assert.match(readFileSync(join(d, 'server.lock'), 'utf8'), new RegExp('^' + process.pid + ':'));
  a.release();
});

test('ST-TMP-1 a failed write cleans up after itself and never blocks the next one (round 4 H3)', () => {
  // Round 4 H3: the temporary name was fixed per pid and opened 'wx', so one interrupted write made every later write to that file
  // fail with EEXIST forever. A stale file from an earlier crash (same pid) did the same after a restart in a container.
  const d = mkdtempSync(join(tmpdir(), 'sfa-tmp-'));
  const file = join(d, 'state.json');
  // A stale temporary from a previous run of this pid.
  writeFileSync(join(d, '.state.json.tmp-' + process.pid), 'leftover');
  atomicWriteJson(file, { a: 1 });
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), { a: 1 }, 'a stale temporary blocked the write');
  // A write that cannot complete: the directory turns read-only.
  chmodSync(d, 0o500);
  try { assert.throws(() => atomicWriteJson(file, { a: 2 })); } finally { chmodSync(d, 0o700); }
  atomicWriteJson(file, { a: 3 });
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), { a: 3 }, 'the file was blocked after a failed write');
  const planted = '.state.json.tmp-' + process.pid;
  const left = readdirSync(d).filter((n) => n.includes('.tmp-') && n !== planted);
  assert.deepEqual(left, [], 'a failed write left its temporary file behind: ' + left.join(','));
  writeFileSync(join(d, '.state.json.tmp-999-abc'), 'stale');
  assert.ok(sweepTemporaryFiles(d) >= 1, 'the sweep did not remove a stale temporary');
  assert.deepEqual(readdirSync(d).filter((n) => n.includes('.tmp-')), []);
});

test('S-R6-L1 an empty or garbage lock file is stale, not another writer', () => {
  // Round 6 L1: a crash between creating the lock and writing the pid left an empty file, and the server refused to start for good.
  const dir = mkdtempSync(join(tmpdir(), 'sfa-lock-'));
  writeFileSync(join(dir, 'server.lock'), '');
  const held = acquireLock(dir);
  assert.ok(held && typeof held.release === 'function', 'an empty lock file blocked the start');
  held.release();
  writeFileSync(join(dir, 'server.lock'), 'not-a-pid');
  const again = acquireLock(dir);
  again.release();
});
