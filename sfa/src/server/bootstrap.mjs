#!/usr/bin/env node
// First-run bootstrap: a CLI command, never an HTTP route.
//
// Usage: node src/server/bootstrap.mjs --dir <data dir> --org <org name> [--display <owner display id>]
//
// - Refuses to run if the data directory already holds a registry with any user: there is no re-bootstrap and no reset over HTTP.
// - Creates the organization, one owner, and a one-time password printed to this terminal only. Only its scrypt hash is stored.
// - Writes the registry and the credentials atomically with 0600 permissions, under the same lock the server uses.
// - Records a bootstrap entry in the audit log.
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { ensureDataDir, atomicWriteJson, readJson, acquireLock } from './storage.js';
import { createRegistry } from './registry.js';
import { createCredentialStore } from './login.js';
import { homedir } from 'node:os';
import { resolve, sep } from 'node:path';
import { grantRole } from '../office/permissions.js';
import { createAuditLog } from './audit.js';

const arg = (name, fallback = null) => { const i = process.argv.indexOf('--' + name); return i >= 0 ? process.argv[i + 1] : fallback; };
// UX round 6 H1: this wrote ./data inside the repository while the server defaults to ~/.sfa/data, so following the printed
// instructions produced a data folder the server refused to read (it is inside the served tree) and a password attached to it.
// The default is the server's default, and the start command printed below says which directory to use.
const dir = arg('dir', join(homedir(), '.sfa', 'data'));
const orgName = arg('org', 'My practice');
const displayId = arg('display', 'owner');

try {
  // The server refuses a data directory inside the tree it serves, so the bootstrap refuses the same thing with the same words. A
  // bootstrap that writes where the server will not read is how H1 happened.
  const repoRoot = resolve(process.cwd());
  const target = resolve(dir);
  if (target === repoRoot || target.startsWith(repoRoot + sep)) {
    throw new Error('the data directory ' + dir + ' is inside ' + repoRoot + ', which the server serves. Put it outside the repository: --dir ~/.sfa/data');
  }
  ensureDataDir(dir);
  const lock = acquireLock(dir);
  try {
    const existing = readJson(join(dir, 'registry.json'), null);
    if (existing && Array.isArray(existing.users) && existing.users.length) {
      console.error('bootstrap: this data directory already has users. There is no re-bootstrap. Delete the data directory deliberately if you mean to start over.');
      process.exit(1);
    }
    const registry = createRegistry();
    const orgId = 'org-' + randomBytes(6).toString('hex');
    registry.addOrg({ id: orgId, name: orgName });
    const owner = registry.addUser({ orgId, displayId });
    grantRole(registry.orgFor({ orgId }), owner.userKey, 'super_admin', { level: 'org' });
    const password = randomBytes(18).toString('base64url');
    const credentials = createCredentialStore(); credentials.set(owner.userKey, password);
    // The audit head's HMAC key lives beside the data, 0600, and never inside the log: without a stable key the head record cannot
    // be checked on the next start, and a check that cannot run is a check that does not exist.
    const auditKey = randomBytes(32).toString('hex');
    atomicWriteJson(join(dir, 'audit.key'), { format: 'sfa-audit-key.v1', key: auditKey });
    const audit = createAuditLog({ key: auditKey });
    audit.append({ event: 'bootstrap', actor: owner.userKey, action: 'bootstrap', target: orgId, outcome: 'ok', detail: { displayId } });
    atomicWriteJson(join(dir, 'registry.json'), registry.toJSON());
    atomicWriteJson(join(dir, 'credentials.json'), credentials.toJSON());
    // The server refuses to start without an invitations file, because a missing one means invitations were lost. The bootstrap
    // writes the empty one that is true at this moment.
    atomicWriteJson(join(dir, 'invites.json'), { format: 'sfa-invites.v1', invites: [] });
    atomicWriteJson(join(dir, 'audit.json'), { format: 'sfa-audit-log.v1', entries: audit.list(), head: audit.head() });
    console.log('Bootstrap complete.');
    console.log('  organization: ' + orgName + ' (' + orgId + ')');
    console.log('  display id:   ' + displayId);
    console.log('  one-time password (shown once, not written to any file or log): ' + password);
    // The command names the directory, so a person who bootstrapped somewhere else is not left guessing why the start cannot find it.
    console.log('Change it after the first sign-in (the admin area has a Change password page).');
    console.log('Start the app with: npm start -- --dir ' + dir);
  } finally { lock.release(); }
} catch (e) {
  console.error('bootstrap: ' + e.message);
  process.exit(1);
}
