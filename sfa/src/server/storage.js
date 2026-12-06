// Where the server keeps its data: one directory, created 0700, files 0600, written atomically, with a lock so two servers cannot
// both write.
//
// INVARIANTS (pinned by test/server/storage.test.js):
// - The data directory must not be a symlink and must not be group- or world-writable; the server refuses to start otherwise.
// - A write goes to a temporary file in the same directory, is fsynced, then renamed. A crash leaves the previous file intact.
// - A lock file taken with 'wx' means one writer. A second instance fails loudly instead of racing.
import { randomBytes } from 'node:crypto';
import { mkdirSync, readdirSync, openSync, writeSync, fsyncSync, closeSync, renameSync, readFileSync, existsSync, lstatSync, statSync, unlinkSync, chmodSync } from 'node:fs';
import { join, dirname } from 'node:path';

export class StorageError extends Error { constructor(code, message) { super(message); this.name = 'StorageError'; this.code = code; } }

export function ensureDataDir(dir) {
  if (!existsSync(dir)) { mkdirSync(dir, { recursive: true, mode: 0o700 }); }
  const st = lstatSync(dir);
  if (st.isSymbolicLink()) throw new StorageError('SYMLINK', 'The data directory is a symlink. Refusing to use it.');
  if (!st.isDirectory()) throw new StorageError('NOT_DIR', 'The data path is not a directory.');
  if ((st.mode & 0o077) !== 0) { try { chmodSync(dir, 0o700); } catch { /* reported below if it still fails */ } }
  const after = statSync(dir);
  if ((after.mode & 0o077) !== 0) throw new StorageError('PERMISSIONS', 'The data directory is readable or writable by other users. Refusing to start.');
  return dir;
}

export function atomicWriteJson(file, value) {
  const dir = dirname(file);
  // Round 4 H3: the temporary name carried only the pid and was opened with 'wx', so one interrupted write (a kill, ENOSPC, EIO)
  // left a file that made every later write to the same file fail with EEXIST forever, even after the disk recovered, and a restart
  // in a container (pid 1 again) inherited the block. The name is now unique per write, a failure unlinks it, and the directory is
  // fsynced so the rename itself is durable.
  const base = file.split('/').pop();
  const tmp = join(dir, '.' + base + '.tmp-' + process.pid + '-' + randomBytes(6).toString('hex'));
  const text = JSON.stringify(value, null, 1);
  let fd;
  try {
    fd = openSync(tmp, 'wx', 0o600);
    try { writeSync(fd, text); fsyncSync(fd); } finally { closeSync(fd); }
    renameSync(tmp, file);
  } catch (e) {
    try { unlinkSync(tmp); } catch { /* nothing to clean */ }
    throw e;
  }
  try { const dfd = openSync(dir, 'r'); try { fsyncSync(dfd); } finally { closeSync(dfd); } } catch { /* the rename is already durable on most filesystems */ }
  return file;
}

/** Remove temporary files a crash left behind. Called once at start, so a stale file can never block a write. */
export function sweepTemporaryFiles(dir) {
  let removed = 0;
  try {
    for (const name of readdirSync(dir)) {
      if (!name.startsWith('.') || !name.includes('.tmp-')) continue;
      try { unlinkSync(join(dir, name)); removed += 1; } catch { /* another writer owns it */ }
    }
  } catch { /* no directory yet */ }
  return removed;
}

export function readJson(file, fallback = null) {
  if (!existsSync(file)) return fallback;
  try { return JSON.parse(readFileSync(file, 'utf8')); } catch (e) { throw new StorageError('CORRUPT', 'A data file could not be read: ' + file + ' (' + e.message + ')'); }
}

/** Take the writer lock, or fail loudly. Released on process exit by the caller or by deleting the file. */
/** The state and start time of a pid from /proc, or null where /proc is not readable. Field 3 is the state, field 22 the start. */
function procStat(pid) {
  try {
    const raw = readFileSync('/proc/' + pid + '/stat', 'utf8');
    const rest = raw.slice(raw.lastIndexOf(')') + 2).split(' ');
    return { state: rest[0], startTime: rest[19] };
  } catch { return null; }
}

/**
 * Is the process that wrote this lock still running?
 *
 * A pid alone is not enough: after a crash the number can be reused by an unrelated process, and a child left unreaped by its
 * parent still answers a signal while being dead. The lock records the writer's start time next to its pid, so a pid whose start
 * time does not match is a different process and the lock is stale. A lock that cannot be read, or that carries no start time
 * (written by an older build), is treated as alive: refusing is the safe answer.
 */
function holderIsAlive(file) {
  let raw;
  try { raw = readFileSync(file, 'utf8').trim(); } catch { return true; }
  const [pidText, startText] = raw.split(':');
  const pid = Number(pidText);
  // Round 6 L1: a lock file that is empty or holds no pid is what a crash between creating it and writing the pid leaves behind. It is
  // not a second writer, and treating it as one made the server refuse to start until someone deleted the file by hand. A lock that
  // says nothing about a holder holds nobody: the file is removed and taken again below.
  if (!Number.isInteger(pid) || pid <= 0) return false;
  if (pid === process.pid) return true;
  let running;
  try { process.kill(pid, 0); running = true; }
  catch (e) { running = e.code === 'EPERM'; } // EPERM: it exists, it is just not ours
  const stat = procStat(pid);
  if (stat && stat.state === 'Z') return false; // a process that has exited and not been reaped holds nothing
  if (stat && startText && stat.startTime && stat.startTime !== startText) return false; // the pid now belongs to another process
  return running;
}

export function acquireLock(dir) {
  const file = join(dir, 'server.lock');
  const take = () => { const fd = openSync(file, 'wx', 0o600); writeSync(fd, process.pid + ':' + (procStat(process.pid)?.startTime ?? '')); closeSync(fd); };
  try { take(); }
  catch (e) {
    if (e.code !== 'EEXIST') throw e;
    // A crash leaves the file behind with a pid that no longer exists. That is not a second writer, and refusing to start until
    // someone deletes it by hand turns one bad request into a server nobody can restart.
    if (holderIsAlive(file)) throw new StorageError('LOCKED', 'Another server instance holds the lock at ' + file + '. Refusing to start a second writer.');
    try { unlinkSync(file); } catch { /* someone else got there first */ }
    try { take(); } catch (e2) { if (e2.code === 'EEXIST') throw new StorageError('LOCKED', 'Another server instance holds the lock at ' + file + '. Refusing to start a second writer.'); throw e2; }
  }
  return { file, release: () => { try { unlinkSync(file); } catch { /* already gone */ } } };
}
