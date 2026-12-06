// Wave 5.1 round 4, M5 (rest): the files in a data directory have to agree with each other, and every organization's decision record
// is read at startup rather than on its first request.
//
// The reviewer's script 05 started the server against a data directory whose files contradicted each other and it started without
// complaint: a registry with its people removed, an empty credentials file, owner grants removed. Each of those is a running server
// nobody can use, announced as a healthy start. A corrupt per-organization decision file was worse than that: the start looked fine
// and every page and decision for that organization answered 500 until someone happened to read the log.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const ROOT = new URL('../../', import.meta.url).pathname;
const boot = (dir) => spawnSync(process.execPath, [join(ROOT, 'src/server/bootstrap.mjs'), '--dir', dir, '--org', 'Haddad Trading', '--display', 'owner'], { cwd: ROOT, encoding: 'utf8' });
const fresh = () => { const dir = mkdtempSync(join(tmpdir(), 'sfa-consistency-')); const b = boot(dir); assert.equal(b.status, 0, b.stderr); return dir; };
const run = (dir) => spawnSync(process.execPath, [join(ROOT, 'src/server/serve.mjs'), '--dir', dir, '--port', '0'], { cwd: ROOT, encoding: 'utf8', timeout: 6000 });
const edit = (dir, name, fn) => { const p = join(dir, name); writeFileSync(p, JSON.stringify(fn(JSON.parse(readFileSync(p, 'utf8'))))); };
const start = (dir) => new Promise((resolve, reject) => {
  const p = spawn(process.execPath, [join(ROOT, 'src/server/serve.mjs'), '--dir', dir, '--port', '0'], { cwd: ROOT, encoding: 'utf8' });
  let out = '';
  const timer = setTimeout(() => { p.kill('SIGKILL'); reject(new Error('serve did not print a URL: ' + out)); }, 20000);
  p.stdout.on('data', (d) => { out += d; if (/running at http/.test(out)) { clearTimeout(timer); resolve({ p, out }); } });
  p.stderr.on('data', (d) => { out += d; });
  p.on('exit', (code) => { clearTimeout(timer); reject(new Error('serve exited ' + code + ': ' + out)); });
});

test('M5-A a registry whose people were removed refuses the start instead of running with nobody able to sign in', () => {
  const dir = fresh();
  edit(dir, 'registry.json', (r) => ({ ...r, users: [] }));
  const r = run(dir);
  assert.equal(r.status, 1, 'the server started on a registry with no people: ' + r.stdout);
  assert.match(r.stderr, /registry/i);
  assert.match(r.stderr, /people/i);
});

test('M5-B an emptied credentials file refuses the start instead of running with nobody able to sign in', () => {
  const dir = fresh();
  edit(dir, 'credentials.json', (c) => ({ ...c, users: [] }));
  const r = run(dir);
  assert.equal(r.status, 1, 'the server started on an empty credentials file: ' + r.stdout);
  assert.match(r.stderr, /credentials/i);
  assert.match(r.stderr, /sign in/i);
});

test('M5-C an organization with no organization owner refuses the start instead of answering 403 everywhere', () => {
  const dir = fresh();
  edit(dir, 'registry.json', (r) => ({ ...r, orgs: r.orgs.map((o) => ({ ...o, grants: [] })) }));
  const r = run(dir);
  assert.equal(r.status, 1, 'the server started on an organization with no owner: ' + r.stdout);
  assert.match(r.stderr, /owner/i);
});

test('M5-D a grant that names a person the registry does not hold refuses the start', () => {
  const dir = fresh();
  edit(dir, 'registry.json', (r) => ({ ...r, orgs: r.orgs.map((o) => ({ ...o, grants: o.grants.map((g) => ({ ...g, userId: 'uk-nobody' })) })) }));
  const r = run(dir);
  assert.equal(r.status, 1, 'the server started with a grant for a person who does not exist: ' + r.stdout);
  assert.match(r.stderr, /grant/i);
});

test('M5-E a second organization whose decision record is corrupt refuses the start, not its first request', () => {
  const dir = fresh();
  // A second organization, with its own owner, its own person and its own decision file. The server has no route that creates an
  // organization, so the fixture writes one: this is the shape two practices on one installation have.
  const reg = JSON.parse(readFileSync(join(dir, 'registry.json'), 'utf8'));
  const creds = JSON.parse(readFileSync(join(dir, 'credentials.json'), 'utf8'));
  const owner = reg.users[0];
  reg.orgs.push({
    id: 'org-second', name: 'Nour & Co', grantSeq: 1, users: [{ id: 'uk-second', name: 'second' }], teams: [], clients: [],
    grants: [{ id: 'g-1', userId: 'uk-second', roleId: 'super_admin', scope: { level: 'org' }, deny: [] }],
    roles: reg.orgs[0].roles,
  });
  reg.users.push({ userKey: 'uk-second', orgId: 'org-second', displayId: 'second' });
  creds.users.push({ userKey: 'uk-second', rec: creds.users.find((u) => u.userKey === owner.userKey).rec });
  writeFileSync(join(dir, 'registry.json'), JSON.stringify(reg));
  writeFileSync(join(dir, 'credentials.json'), JSON.stringify(creds));
  // A file that exists and cannot be parsed: what a half-written or edited decision record looks like on disk.
  writeFileSync(join(dir, 'office-entries.org-second.json'), '{"format":"sfa-office-entries.v1","entries":{');
  const r = run(dir);
  assert.equal(r.status, 1, 'the server started with a corrupt decision record for its second organization: ' + r.stdout);
  assert.match(r.stderr, /office-entries\.org-second\.json/);
});

test('M5-F a consistent installation still starts (the checks do not refuse a healthy data directory)', async () => {
  const dir = fresh();
  const { p, out } = await start(dir);
  try { assert.match(out, /running at http/); } finally { p.kill('SIGTERM'); }
});

test('M5-G a person with no credential and no live invitation is reported at start but does not stop the server', async () => {
  // A stuck person is a real problem, and it is one an admin can fix from inside the app by inviting them again. Refusing the whole
  // start would take the fix away, so this one is said out loud and the server runs.
  const dir = fresh();
  const reg = JSON.parse(readFileSync(join(dir, 'registry.json'), 'utf8'));
  reg.orgs[0].users.push({ id: 'uk-stuck', name: 'stuck' });
  reg.users.push({ userKey: 'uk-stuck', orgId: reg.orgs[0].id, displayId: 'stuck' });
  writeFileSync(join(dir, 'registry.json'), JSON.stringify(reg));
  const { p, out } = await start(dir);
  try {
    assert.match(out, /running at http/);
    assert.match(out, /uk-stuck|stuck/);
  } finally { p.kill('SIGTERM'); }
});
